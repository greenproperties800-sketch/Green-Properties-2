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
  facebookProvider,
  googleProvider,
  handleFirestoreError,
} from '../lib/firebase';
import {AuthProviderType, SocietyManager, UserProfile, UserRole} from '../types/realestate';

export type GoogleAuthIntent = 'user' | 'admin' | 'admin-link';
export type RedirectAdminStatus = 'authorized' | 'denied' | null;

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
    if (val === 'user' || val === 'admin' || val === 'admin-link') return val;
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
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in popup was closed before completing login. Please try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Another sign-in window is already open. Please finish or close it and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized in Firebase Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Redirecting to Google Sign-In...';
  }
  return err instanceof Error ? err.message : fallback;
}

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  needsPhoneCapture: boolean;
  isAdminFirebase: boolean;
  adminBearerToken: string | null;
  isAdminAuthorized: boolean;
  managerBearerToken: string | null;
  activeManager: SocietyManager | null;
  isManagerAuthorized: boolean;
  redirectAdminStatus: RedirectAdminStatus;
  redirectAuthError: string | null;
  clearRedirectStatus: () => void;
  signInWithGoogle: (
    preferredRole?: Exclude<UserRole, 'ADMIN'>,
    intent?: GoogleAuthIntent
  ) => Promise<{isAdminEmail: boolean; redirected: boolean}>;
  signInWithFacebook: (preferredRole?: Exclude<UserRole, 'ADMIN'>) => Promise<void>;
  completePhoneSignIn: (
    phoneNumber: string,
    displayName: string,
    role: Exclude<UserRole, 'ADMIN'>
  ) => void;
  completeMandatoryPhoneVerification: (phoneNumber: string) => Promise<void>;
  setAdminBearerToken: (token: string | null) => void;
  setManagerSession: (token: string | null, manager: SocietyManager | null) => void;
  clearAdminSession: () => void;
  clearManagerSession: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [phoneSessionProfile, setPhoneSessionProfile] = useState<UserProfile | null>(null);
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);
  const [managerBearerToken, setManagerBearerToken] = useState<string | null>(null);
  const [activeManager, setActiveManager] = useState<SocietyManager | null>(null);
  const [redirectAdminStatus, setRedirectAdminStatus] = useState<RedirectAdminStatus>(null);
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);

  const pendingRoleRef = useRef<Exclude<UserRole, 'ADMIN'>>('BUYER');

  const clearRedirectStatus = useCallback(() => {
    setRedirectAdminStatus(null);
    setRedirectAuthError(null);
  }, []);

  const loadOrCreateProfile = useCallback(
    async (user: User, roleChoice: Exclude<UserRole, 'ADMIN'>) => {
      const userPath = `users/${user.uid}`;
      const userRef = doc(db, 'users', user.uid);
      const isOfficialAdmin =
        user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL && user.emailVerified === true;

      let provider: AuthProviderType = 'google';
      const pid = user.providerData?.[0]?.providerId || '';
      if (pid.includes('facebook')) provider = 'facebook';
      else if (pid.includes('phone')) provider = 'phone';

      try {
        const snap = await getDoc(userRef);
        if (snap.exists()) {
          const existing = snap.data() as UserProfile;
          setProfile(existing);
          return;
        }

        const newProfile: UserProfile = {
          uid: user.uid,
          displayName: (user.displayName || user.email?.split('@')[0] || 'Green Properties Member').slice(0, 100),
          email: (user.email || '').slice(0, 160),
          phoneNumber: (user.phoneNumber || '').slice(0, 20),
          phoneVerified: Boolean(user.phoneNumber),
          role: isOfficialAdmin ? 'ADMIN' : roleChoice,
          authProvider: provider,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };

        await setDoc(userRef, newProfile);
        setProfile({
          ...newProfile,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, userPath);
      }
    },
    []
  );

  // Process any pending signInWithRedirect result on initial page load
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

        setPhoneSessionProfile(null);
        await loadOrCreateProfile(result.user, roleToUse);

        if (savedIntent === 'admin' || savedIntent === 'admin-link') {
          if (isOfficialAdmin) {
            setRedirectAdminStatus('authorized');
            setRedirectAuthError(null);
          } else {
            setRedirectAdminStatus('denied');
            setRedirectAuthError(
              `Access Denied: Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}. Please sign in with that official Google account.`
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
  }, [loadOrCreateProfile]);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        const storedRole = getStoredRole();
        const roleToUse = storedRole || pendingRoleRef.current;
        setPhoneSessionProfile(null);
        void loadOrCreateProfile(user, roleToUse).finally(() => setAuthReady(true));
      } else {
        setProfile(null);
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
  ): Promise<{isAdminEmail: boolean; redirected: boolean}> => {
    pendingRoleRef.current = preferredRole;
    saveRedirectMeta(preferredRole, intent);

    return signInWithPopup(auth, googleProvider)
      .then(async (result) => {
        clearRedirectMeta();
        const isOfficialAdmin =
          result.user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
          result.user.emailVerified === true;
        await loadOrCreateProfile(result.user, preferredRole);
        return {isAdminEmail: isOfficialAdmin, redirected: false};
      })
      .catch(async (err) => {
        if (getAuthErrorCode(err) === 'auth/popup-blocked') {
          await signInWithRedirect(auth, googleProvider);
          return {isAdminEmail: false, redirected: true};
        }
        clearRedirectMeta();
        throw err;
      });
  };

  const signInWithFacebook = (
    preferredRole: Exclude<UserRole, 'ADMIN'> = 'BUYER'
  ): Promise<void> => {
    pendingRoleRef.current = preferredRole;
    return signInWithPopup(auth, facebookProvider).then(async (result) => {
      await loadOrCreateProfile(result.user, preferredRole);
    });
  };

  const completePhoneSignIn = (
    phoneNumber: string,
    displayName: string,
    role: Exclude<UserRole, 'ADMIN'>
  ) => {
    const cleanUid = `phone_${phoneNumber.replace(/[^0-9]/g, '')}`;
    setPhoneSessionProfile({
      uid: cleanUid,
      displayName: displayName.trim() || 'Verified Member',
      email: '',
      phoneNumber,
      phoneVerified: true,
      role,
      authProvider: 'phone',
    });
  };

  const completeMandatoryPhoneVerification = async (phoneNumber: string) => {
    if (!firebaseUser) {
      throw new Error('No active user session found.');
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

  const setManagerSession = useCallback((token: string | null, manager: SocietyManager | null) => {
    setManagerBearerToken(token);
    setActiveManager(manager);
  }, []);

  const clearAdminSession = useCallback(() => {
    setAdminBearerToken(null);
  }, []);

  const clearManagerSession = useCallback(() => {
    setManagerBearerToken(null);
    setActiveManager(null);
  }, []);

  const logout = async () => {
    clearRedirectMeta();
    clearRedirectStatus();
    setPhoneSessionProfile(null);
    setAdminBearerToken(null);
    setManagerBearerToken(null);
    setActiveManager(null);
    if (firebaseUser) {
      await signOut(auth);
    }
    setProfile(null);
  };

  const activeProfile = profile || phoneSessionProfile;
  const isAdminFirebase =
    Boolean(firebaseUser) &&
    firebaseUser?.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
    firebaseUser?.emailVerified === true;
  // Strictly require server-verified SMS OTP token from +923008006322 to access Master Admin Panel
  const isAdminAuthorized = Boolean(adminBearerToken);
  const isManagerAuthorized = Boolean(managerBearerToken && activeManager);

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
        profile: activeProfile,
        needsPhoneCapture,
        isAdminFirebase,
        adminBearerToken,
        isAdminAuthorized,
        managerBearerToken,
        activeManager,
        isManagerAuthorized,
        redirectAdminStatus,
        redirectAuthError,
        clearRedirectStatus,
        signInWithGoogle,
        signInWithFacebook,
        completePhoneSignIn,
        completeMandatoryPhoneVerification,
        setAdminBearerToken,
        setManagerSession,
        clearAdminSession,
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
