import React, {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {Session, User as SupabaseUser} from '@supabase/supabase-js';
import {
  GOOGLE_OAUTH_REDIRECT_URL,
  OFFICIAL_ADMIN_EMAIL,
  ensureSupabaseClient,
  getSupabaseClientSync,
  isMasterAdminUser,
  isVerifiedGoogleUser,
} from '../lib/supabase';
import {SocietyManager, UserProfile, UserRole} from '../types/realestate';

export type GoogleAuthIntent = 'user' | 'admin' | 'manager';
export type RedirectStatus = 'authorized' | 'denied' | null;

export interface AuthUser {
  uid: string;
  id: string;
  email: string | null;
  emailVerified: boolean;
  displayName: string | null;
  phoneNumber: string | null;
}

const REDIRECT_ROLE_KEY = 'gp_auth_redirect_role';
const REDIRECT_INTENT_KEY = 'gp_auth_redirect_intent';

function mapSupabaseUser(raw: SupabaseUser | null): AuthUser | null {
  if (!raw) return null;
  const displayName =
    (typeof raw.user_metadata?.full_name === 'string' && raw.user_metadata.full_name) ||
    (typeof raw.user_metadata?.name === 'string' && raw.user_metadata.name) ||
    (raw.email ? raw.email.split('@')[0] : null);
  return {
    uid: raw.id,
    id: raw.id,
    email: raw.email || null,
    emailVerified: isVerifiedGoogleUser(raw),
    displayName,
    phoneNumber: raw.phone || null,
  };
}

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

export function formatAuthError(err: unknown, fallback: string): string {
  const rawMessage = err instanceof Error ? err.message : String(err || '');
  const lower = rawMessage.toLowerCase();

  if (lower.includes('not configured') || lower.includes('publishable key')) {
    return 'Supabase Authentication is not configured yet. Add your real sb_publishable_... key as SUPABASE_PUBLISHABLE_KEY in Settings > Secrets and restart the server.';
  }
  if (lower.includes('provider is not enabled') || lower.includes('unsupported provider')) {
    return 'Google Sign-In is disabled in your Supabase project. Enable Google under Supabase Dashboard → Authentication → Providers.';
  }
  if (lower.includes('redirect') && lower.includes('not allowed')) {
    return 'Redirect URL "https://greenproperties.pk" is not allowlisted in Supabase Dashboard → Authentication → URL Configuration.';
  }
  if (lower.includes('network') || lower.includes('failed to fetch')) {
    return 'Network error while contacting Supabase Google Sign-In. Check your internet connection and try again.';
  }
  return rawMessage || fallback;
}

interface AuthContextValue {
  authReady: boolean;
  supabaseConfigured: boolean;
  user: AuthUser | null;
  profile: UserProfile | null;
  needsPhoneCapture: boolean;
  isAdmin: boolean;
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
  ) => Promise<{isAdminEmail: boolean; redirected: boolean; user: AuthUser | null}>;
  verifyManagerAccess: (tokenOverride?: string | null) => Promise<{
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
  const [supabaseConfigured, setSupabaseConfigured] = useState(
    Boolean(getSupabaseClientSync())
  );
  const [rawUser, setRawUser] = useState<SupabaseUser | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeManager, setActiveManager] = useState<SocietyManager | null>(null);
  const [redirectAdminStatus, setRedirectAdminStatus] = useState<RedirectStatus>(null);
  const [redirectManagerStatus, setRedirectManagerStatus] = useState<RedirectStatus>(null);
  const [redirectAuthError, setRedirectAuthError] = useState<string | null>(null);

  const pendingRoleRef = useRef<Exclude<UserRole, 'ADMIN'>>('BUYER');

  const clearRedirectStatus = useCallback(() => {
    setRedirectAdminStatus(null);
    setRedirectManagerStatus(null);
    setRedirectAuthError(null);
  }, []);

  const getIdToken = useCallback(async (): Promise<string | null> => {
    if (session?.access_token) return session.access_token;
    const supabase = await ensureSupabaseClient();
    if (!supabase) return null;
    try {
      const {data} = await supabase.auth.getSession();
      return data.session?.access_token || null;
    } catch {
      return null;
    }
  }, [session]);

  const verifyManagerAccess = useCallback(
    async (
      tokenOverride?: string | null
    ): Promise<{authorized: boolean; manager: SocietyManager | null; error?: string}> => {
      const token = tokenOverride || (await getIdToken());
      if (!token) {
        return {
          authorized: false,
          manager: null,
          error: 'Please sign in with your registered Google / Gmail account first.',
        };
      }
      try {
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
    [getIdToken]
  );

  const loadOrCreateProfile = useCallback(
    async (
      sbUser: SupabaseUser,
      accessToken: string | null,
      roleChoice: Exclude<UserRole, 'ADMIN'>
    ): Promise<void> => {
      const adminOk = isMasterAdminUser(sbUser);
      const displayName =
        (typeof sbUser.user_metadata?.full_name === 'string' &&
          sbUser.user_metadata.full_name) ||
        (typeof sbUser.user_metadata?.name === 'string' && sbUser.user_metadata.name) ||
        sbUser.email?.split('@')[0] ||
        'Green Properties Member';

      if (accessToken) {
        try {
          const res = await fetch('/api/profile/me', {
            headers: {Authorization: `Bearer ${accessToken}`},
          });
          const ct = res.headers.get('content-type') || '';
          if (res.ok && ct.includes('application/json')) {
            const data = (await res.json()) as {profile?: UserProfile};
            if (data.profile) {
              setProfile(data.profile);
              return;
            }
          }
        } catch {
          // Fall back to in-memory session profile when offline/static
        }
      }

      setProfile({
        uid: sbUser.id,
        displayName: displayName.slice(0, 100),
        email: (sbUser.email || '').slice(0, 160),
        phoneNumber: (sbUser.phone || '').slice(0, 20),
        phoneVerified: Boolean(sbUser.phone) || adminOk,
        role: adminOk ? 'ADMIN' : roleChoice,
        authProvider: 'google',
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    },
    []
  );

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const handleSession = async (nextSession: Session | null, processIntent: boolean) => {
      if (!active) return;
      setSession(nextSession);
      const sbUser = nextSession?.user || null;
      setRawUser(sbUser);

      if (!sbUser) {
        setProfile(null);
        setActiveManager(null);
        setAuthReady(true);
        return;
      }

      const savedRole = getStoredRole();
      const savedIntent = getStoredIntent();
      const roleToUse = savedRole || pendingRoleRef.current;

      await loadOrCreateProfile(sbUser, nextSession?.access_token || null, roleToUse);

      if (processIntent && savedIntent) {
        if (savedIntent === 'admin') {
          if (isMasterAdminUser(sbUser)) {
            setRedirectAdminStatus('authorized');
            setRedirectAuthError(null);
          } else {
            setRedirectAdminStatus('denied');
            setRedirectAuthError(
              `Access Denied: Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`
            );
          }
        } else if (savedIntent === 'manager') {
          const check = await verifyManagerAccess(nextSession?.access_token || null);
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
        clearRedirectMeta();
      }

      if (active) {
        setAuthReady(true);
      }
    };

    ensureSupabaseClient()
      .then(async (supabase) => {
        if (!active) return;
        if (!supabase) {
          setSupabaseConfigured(false);
          setAuthReady(true);
          return;
        }
        setSupabaseConfigured(true);

        const {data: sessionData} = await supabase.auth.getSession();
        await handleSession(sessionData.session || null, true);

        const {data: authListener} = supabase.auth.onAuthStateChange((_event, nextSession) => {
          void handleSession(nextSession || null, true);
        });
        unsubscribe = () => authListener.subscription.unsubscribe();
      })
      .catch(() => {
        if (active) {
          setAuthReady(true);
        }
      });

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, [loadOrCreateProfile, verifyManagerAccess]);

  const signInWithGoogle = async (
    preferredRole: Exclude<UserRole, 'ADMIN'> = 'BUYER',
    intent: GoogleAuthIntent = 'user'
  ): Promise<{isAdminEmail: boolean; redirected: boolean; user: AuthUser | null}> => {
    pendingRoleRef.current = preferredRole;
    saveRedirectMeta(preferredRole, intent);

    const supabase = await ensureSupabaseClient();
    if (!supabase) {
      clearRedirectMeta();
      throw new Error(
        'Supabase Authentication is not configured yet. Add your real sb_publishable_... key as SUPABASE_PUBLISHABLE_KEY in Settings > Secrets and restart the server.'
      );
    }

    const {error} = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: GOOGLE_OAUTH_REDIRECT_URL,
      },
    });

    if (error) {
      clearRedirectMeta();
      throw error;
    }

    return {isAdminEmail: false, redirected: true, user: null};
  };

  const completeMandatoryPhoneCapture = async (phoneNumber: string) => {
    if (!rawUser) {
      throw new Error('No active Google session found.');
    }
    const token = await getIdToken();
    if (!token) {
      throw new Error('Session expired. Please sign in with Google again.');
    }
    const res = await fetch('/api/profile/phone', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({
        phoneNumber,
        role: profile?.role === 'SELLER' ? 'SELLER' : pendingRoleRef.current,
      }),
    });
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      const data = (await res.json()) as {profile?: UserProfile};
      if (data.profile) {
        setProfile(data.profile);
        return;
      }
    }
    const errBody = ct.includes('application/json')
      ? ((await res.json().catch(() => null)) as {error?: string} | null)
      : null;
    throw new Error(errBody?.error || 'Could not save mobile number. Please try again.');
  };

  const clearManagerSession = useCallback(() => {
    setActiveManager(null);
  }, []);

  const logout = async () => {
    clearRedirectMeta();
    clearRedirectStatus();
    setActiveManager(null);
    const supabase = await ensureSupabaseClient();
    if (supabase) {
      await supabase.auth.signOut();
    }
    setSession(null);
    setRawUser(null);
    setProfile(null);
  };

  const user = mapSupabaseUser(rawUser);
  const isAdmin = isMasterAdminUser(rawUser);
  const isAdminAuthorized = isAdmin;
  const isManagerAuthorized = Boolean(user && activeManager && activeManager.isActive);
  const needsPhoneCapture = Boolean(user && profile && !profile.phoneVerified && !isAdmin);

  return (
    <AuthContext.Provider
      value={{
        authReady,
        supabaseConfigured,
        user,
        profile,
        needsPhoneCapture,
        isAdmin,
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
