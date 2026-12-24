import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {
  User,
  getRedirectResult,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  OFFICIAL_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import {SocietyManager, UserProfile, UserRole} from '../types/realestate';

export type GoogleAuthIntent = 'user' | 'admin' | 'manager';
export type RedirectStatus = 'authorized' | 'denied' | null;

const REDIRECT_ROLE_KEY = 'gp_auth_redirect_role';
const REDIRECT_INTENT_KEY = 'gp_auth_redirect_intent';

function getStoredRole(): Exclude<UserRole, 'ADMIN'> | null {
  try {
    const val = window.sessionStorage.getItem(REDIRECT_ROLE_KEY);
    if (val === 'BUYER' || val === 'SELLER') return val;
  } catch {
    // ignore storage errors
  }
  return null;
}

function getStoredIntent(): GoogleAuthIntent | null {
  try {
    const val = window.sessionStorage.getItem(REDIRECT_INTENT_KEY);
    if (val === 'user' || val === 'admin' || val === 'manager') return val;
  } catch {
    // ignore storage errors
  }
  return null;
}

function saveRedirectMeta(role: Exclude<UserRole, 'ADMIN'>, intent: GoogleAuthIntent) {
  try {
    window.sessionStorage.setItem(REDIRECT_ROLE_KEY, role);
    window.sessionStorage.setItem(REDIRECT_INTENT_KEY, intent);
  } catch {
    // ignore storage errors
  }
}

function clearRedirectMeta() {
  try {
    window.sessionStorage.removeItem(REDIRECT_ROLE_KEY);
    window.sessionStorage.removeItem(REDIRECT_INTENT_KEY);
  } catch {
    // ignore storage errors
  }
}

function getAuthErrorCode(err: unknown): string {
  if (err && typeof err === 'object' && 'code' in err) {
    return String((err as {code: unknown}).code || '');
  }
  return '';
}

export function formatAuthError(err: unknown, fallback: string): string {
  const code = getAuthErrorCode(err);
  const rawMessage = err instanceof Error ? err.message : '';
  const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';

  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed before completing login. Please try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in window is already open. Please finish or close it and try again.';
  }
  if (
    code === 'auth/unauthorized-domain' ||
    code === 'auth/invalid-continue-uri' ||
    code === 'auth/unauthorized-continue-uri' ||
    rawMessage.includes('INVALID_CONTINUE_URI')
  ) {
    return `Domain "${host}" is not authorized on Firebase project "silken-cursor-r6t0w" (or is attached to a different Firebase Hosting project). Add "${host}" in Firebase Console → Authentication → Settings → Authorized domains and ensure Hosting points to project "silken-cursor-r6t0w".`;
  }
  if (code === 'auth/operation-not-allowed') {
    return 'Google Sign-In is disabled in Firebase Console. Enable Google under Authentication → Sign-in method in project "silken-cursor-r6t0w".';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Redirecting to Google Sign-In...';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google Sign-In. Check your internet connection or ad-blocker and try again.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account already exists with this email using a different sign-in method.';
  }
  if (code === 'auth/web-storage-unsupported') {
    return 'Browser storage/cookies are blocked. Enable cookies or open the site directly in a normal browser tab to sign in with Google.';
  }
  if (code === 'auth/internal-error') {
    return `Google Sign-In failed inside Firebase Auth. Check that popups and cookies are allowed and that "${host}" is authorized in Firebase project "silken-cursor-r6t0w".`;
  }
  return rawMessage || fallback;
}

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  needsPhoneCapture: boolean;
  isAdminFirebase: boolean;
  isAdminAuthorized: boolean;
  activeManager: SocietyManager | null;
  isManagerAuthorized: boolean;
  redirectAdminStatus: RedirectStatus;
  redirectManagerStatus: RedirectStatus;
  redirectAuthError: string | null;
  clearRedirectStatus: () => void;
  getIdToken: () => Promise<string | null>;
  signInWithGoogle: (
    preferredRole?: Exclude<UserRole, 'ADMIN'>,
    intent?: GoogleAuthIntent
  ) => Promise<{isAdminEmail: boolean; redirected: boolean; user: User | null}>;
  verifyManagerAccess: (userOverride?: User | null) => Promise<{
    authorized: boolean;
    manager: SocietyManager | null;
    error?: string;
  }>;
  completeMandatoryPhoneCapture: (phoneNumber: string) => Promise<void>;
  clearManagerSession: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeManager, setActiveManager] = useState<SocietyManager | null>(null);
  const [redirectAdminStatus, setRedirectAdminStatus] = useState<RedirectStatus>(null);
  const [redirectManagerStatus, setRedirectManagerStatus] = useState<RedirectStatus>(null);
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);

  const pendingRoleRef = useRef<Exclude<UserRole, 'ADMIN'>>('BUYER');
  const profileLoadInFlightRef = useRef<Map<string, Promise<void>>>(new Map());

  const clearRedirectStatus = useCallback(() => {
    setRedirectAdminStatus(null);
    setRedirectManagerStatus(null);
    setRedirectAuthError(null);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    try {
      return await current.getIdToken();
    } catch {
      return null;
    }
  }, []);

  const verifyManagerAccess = useCallback(
    async (
      userOverride?: User | null
    ): Promise<{authorized: boolean; manager: SocietyManager | null; error?: string}> => {
      const targetUser = userOverride || auth.currentUser;
      if (!targetUser) {
        return {
          authorized: false,
          manager: null,
          error: 'Please sign in with your registered Google / Gmail account first.',
        };
      }
      try {
        const token = await targetUser.getIdToken();
        const res = await fetch('/api/manager/verify-access', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
        });
        const ct = res.headers.get('content-type') || '';
        if (!ct.includes('application/json')) {
          return {
            authorized: false,
            manager: null,
            error: 'Manager Portal backend is unavailable on static-only hosting.',
          };
        }
        const data = (await res.json()) as {
          authorized?: boolean;
          manager?: SocietyManager;
          error?: string;
        };
        if (!res.ok || !data.authorized || !data.manager) {
          setActiveManager(null);
          return {
            authorized: false,
            manager: null,
            error:
              data.error ||
              'This Gmail account is not registered as an active Housing Society Manager.',
          };
        }
        setActiveManager(data.manager);
        return {authorized: true, manager: data.manager};
      } catch (err) {
        setActiveManager(null);
        return {
          authorized: false,
          manager: null,
          error: err instanceof Error ? err.message : 'Could not verify manager access.',
        };
      }
    },
    []
  );

  const loadOrCreateProfile = useCallback(
    (user: User, roleChoice: Exclude<UserRole, 'ADMIN'>): Promise<void> => {
      const existingFlight = profileLoadInFlightRef.current.get(user.uid);
      if (existingFlight) {
        return existingFlight;
      }

      const task = (async () => {
        const userPath = `users/${user.uid}`;
        const userRef = doc(db, 'users', user.uid);
        const isOfficialAdmin =
          user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL && user.emailVerified === true;

        try {
          const snap = await getDoc(userRef);
          if (snap.exists()) {
            setProfile(snap.data() as UserProfile);
            return;
          }

          const newProfile: UserProfile = {
            uid: user.uid,
            displayName: (
              user.displayName ||
              user.email?.split('@')[0] ||
              'Green Properties Member'
            ).slice(0, 100),
            email: (user.email || '').slice(0, 160),
            phoneNumber: (user.phoneNumber || '').slice(0, 20),
            phoneVerified: Boolean(user.phoneNumber),
            role: isOfficialAdmin ? 'ADMIN' : roleChoice,
            authProvider: 'google',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          };

          try {
            await setDoc(userRef, newProfile);
            setProfile({
              ...newProfile,
              createdAt: new Date(),
              updatedAt: new Date(),
            });
          } catch (writeErr) {
            const retrySnap = await getDoc(userRef).catch(() => null);
            if (retrySnap?.exists()) {
              setProfile(retrySnap.data() as UserProfile);
              return;
            }
            throw writeErr;
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, userPath);
        }
      })().finally(() => {
        profileLoadInFlightRef.current.delete(user.uid);
      });

      profileLoadInFlightRef.current.set(user.uid, task);
      return task;
    },
    []
  );

  // Process any pending signInWithRedirect result on page load
  useEffect(() => {
    let active = true;
    const savedRole = getStoredRole();
    const savedIntent = getStoredIntent();
    if (savedRole) {
      pendingRoleRef.current = savedRole;
    }

    getRedirectResult(auth)
      .then(async (result) => {
        if (!active || !result?.user) return;
        const roleToUse = savedRole || pendingRoleRef.current;
        const isOfficialAdmin =
          result.user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
          result.user.emailVerified === true;

        await loadOrCreateProfile(result.user, roleToUse);

        if (savedIntent === 'admin') {
          if (isOfficialAdmin) {
            setRedirectAdminStatus('authorized');
            setRedirectAuthError(null);
          } else {
            setRedirectAdminStatus('denied');
            setRedirectAuthError(
              `Access Denied: Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`
            );
          }
        } else if (savedIntent === 'manager') {
          const check = await verifyManagerAccess(result.user);
          if (check.authorized) {
            setRedirectManagerStatus('authorized');
            setRedirectAuthError(null);
          } else {
            setRedirectManagerStatus('denied');
            setRedirectAuthError(
              check.error || 'This Gmail account is not registered as a Society Manager.'
            );
          }
        }
      })
      .catch((err) => {
        if (!active) return;
        setRedirectAuthError(formatAuthError(err, 'Google Sign-In redirect failed.'));
      })
      .finally(() => {
        clearRedirectMeta();
      });

    return () => {
      active = false;
    };
  }, [loadOrCreateProfile, verifyManagerAccess]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        const storedRole = getStoredRole();
        const roleToUse = storedRole || pendingRoleRef.current;
        void loadOrCreateProfile(user, roleToUse)
          .catch(() => {
            // Logged by handleFirestoreError; avoid unhandled rejection in background listener
          })
          .finally(() => setAuthReady(true));
      } else {
        setProfile(null);
        setActiveManager(null);
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [loadOrCreateProfile]);

  // Call signInWithPopup synchronously with zero await calls before it;
  // fall back to signInWithRedirect only if the browser blocks the popup.
  const signInWithGoogle = (
    preferredRole: Exclude<UserRole, 'ADMIN'> = 'BUYER',
    intent: GoogleAuthIntent = 'user'
  ): Promise<{isAdminEmail: boolean; redirected: boolean; user: User | null}> => {
    pendingRoleRef.current = preferredRole;
    saveRedirectMeta(preferredRole, intent);

    return signInWithPopup(auth, googleProvider)
      .then(async (result) => {
        clearRedirectMeta();
        const isOfficialAdmin =
          result.user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
          result.user.emailVerified === true;
        await loadOrCreateProfile(result.user, preferredRole);
        return {isAdminEmail: isOfficialAdmin, redirected: false, user: result.user};
      })
      .catch(async (err) => {
        if (getAuthErrorCode(err) === 'auth/popup-blocked') {
          await signInWithRedirect(auth, googleProvider);
          return {isAdminEmail: false, redirected: true, user: null};
        }
        clearRedirectMeta();
        throw err;
      });
  };

  const completeMandatoryPhoneCapture = async (phoneNumber: string) => {
    if (!firebaseUser) {
      throw new Error('No active Google session found.');
    }
    const userPath = `users/${firebaseUser.uid}`;
    const userRef = doc(db, 'users', firebaseUser.uid);
    try {
      await updateDoc(userRef, {
        phoneNumber,
        phoneVerified: true,
        updatedAt: serverTimestamp(),
      });
      setProfile((prev) =>
        prev
          ? {
              ...prev,
              phoneNumber,
              phoneVerified: true,
            }
          : prev
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
  };

  const clearManagerSession = useCallback(() => {
    setActiveManager(null);
  }, []);

  const logout = async () => {
    clearRedirectMeta();
    clearRedirectStatus();
    profileLoadInFlightRef.current.clear();
    setActiveManager(null);
    if (firebaseUser) {
      await signOut(auth);
    }
    setProfile(null);
  };

  const isAdminFirebase =
    Boolean(firebaseUser) &&
    firebaseUser?.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
    firebaseUser?.emailVerified === true;
  const isAdminAuthorized = isAdminFirebase;
  const isManagerAuthorized = Boolean(firebaseUser && activeManager && activeManager.isActive);

  const needsPhoneCapture = Boolean(
    firebaseUser &&
      profile &&
      !profile.phoneVerified &&
      !isAdminFirebase
  );

  return (
    <AuthContext.Provider
      value={{
        authReady,
        firebaseUser,
        profile,
        needsPhoneCapture,
        isAdminFirebase,
        isAdminAuthorized,
        activeManager,
        isManagerAuthorized,
        redirectAdminStatus,
        redirectManagerStatus,
        redirectAuthError,
        clearRedirectStatus,
        getIdToken,
        signInWithGoogle,
        verifyManagerAccess,
        completeMandatoryPhoneCapture,
        clearManagerSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
