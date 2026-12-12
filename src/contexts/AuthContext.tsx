import React, {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {
  User,
  onAuthStateChanged,
  signInWithPopup,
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
import {AuthProviderType, UserProfile, UserRole} from '../types/realestate';

interface AuthContextValue {
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  needsPhoneCapture: boolean;
  isAdminFirebase: boolean;
  adminBearerToken: string | null;
  isAdminAuthorized: boolean;
  signInWithGoogle: (preferredRole?: Exclude<UserRole, 'ADMIN'>) => Promise<{isAdminEmail: boolean}>;
  signInWithFacebook: (preferredRole?: Exclude<UserRole, 'ADMIN'>) => Promise<void>;
  completePhoneSignIn: (
    phoneNumber: string,
    displayName: string,
    role: Exclude<UserRole, 'ADMIN'>
  ) => void;
  completeMandatoryPhoneVerification: (phoneNumber: string) => Promise<void>;
  setAdminBearerToken: (token: string | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{children: React.ReactNode}> = ({children}) => {
  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [phoneSessionProfile, setPhoneSessionProfile] = useState<UserProfile | null>(null);
  const [adminBearerToken, setAdminBearerToken] = useState<string | null>(null);
  const [pendingRole, setPendingRole] = useState<Exclude<UserRole, 'ADMIN'>>('BUYER');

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

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      if (user) {
        setPhoneSessionProfile(null);
        void loadOrCreateProfile(user, pendingRole).finally(() => setAuthReady(true));
      } else {
        setProfile(null);
        setAuthReady(true);
      }
    });
    return unsubscribe;
  }, [loadOrCreateProfile, pendingRole]);

  const signInWithGoogle = async (preferredRole: Exclude<UserRole, 'ADMIN'> = 'BUYER') => {
    setPendingRole(preferredRole);
    const result = await signInWithPopup(auth, googleProvider);
    const isOfficialAdmin =
      result.user.email?.toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
      result.user.emailVerified === true;
    await loadOrCreateProfile(result.user, preferredRole);
    return {isAdminEmail: isOfficialAdmin};
  };

  const signInWithFacebook = async (preferredRole: Exclude<UserRole, 'ADMIN'> = 'BUYER') => {
    setPendingRole(preferredRole);
    const result = await signInWithPopup(auth, facebookProvider);
    await loadOrCreateProfile(result.user, preferredRole);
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

  const logout = async () => {
    setPhoneSessionProfile(null);
    setAdminBearerToken(null);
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
  const isAdminAuthorized = isAdminFirebase || Boolean(adminBearerToken);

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
        signInWithGoogle,
        signInWithFacebook,
        completePhoneSignIn,
        completeMandatoryPhoneVerification,
        setAdminBearerToken,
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
