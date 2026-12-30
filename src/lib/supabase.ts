import {createClient, SupabaseClient, User as SupabaseUser} from '@supabase/supabase-js';

export const OFFICIAL_ADMIN_EMAIL = 'greenproperties800@gmail.com';
export const OFFICIAL_ADMIN_RESET_PHONE = '+923008006322';
export const DEFAULT_SUPABASE_URL = 'https://axqhmfyjcmmzndlraprx.supabase.co';
export const GOOGLE_OAUTH_REDIRECT_URL = 'https://greenproperties.pk';

let cachedUrl = (import.meta.env.VITE_SUPABASE_URL || DEFAULT_SUPABASE_URL)
  .trim()
  .replace(/\/+$/, '');
let cachedKey = (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY || '').trim();
let clientInstance: SupabaseClient | null = null;
let initPromise: Promise<SupabaseClient | null> | null = null;

function buildClient(url: string, key: string): SupabaseClient | null {
  if (!url || !key) return null;
  if (key.includes('[paste your') || key.includes('YOUR_SUPABASE')) return null;
  return createClient(url, key, {
    auth: {
      autoRefreshToken: true,
      persistSession: true,
      detectSessionInUrl: true,
    },
  });
}

if (cachedUrl && cachedKey) {
  clientInstance = buildClient(cachedUrl, cachedKey);
}

export function getSupabaseClientSync(): SupabaseClient | null {
  if (!clientInstance && cachedUrl && cachedKey) {
    clientInstance = buildClient(cachedUrl, cachedKey);
  }
  return clientInstance;
}

export function getSupabaseConfigStatus(): {url: string; configured: boolean} {
  return {
    url: cachedUrl || DEFAULT_SUPABASE_URL,
    configured: Boolean(getSupabaseClientSync()),
  };
}

export async function ensureSupabaseClient(): Promise<SupabaseClient | null> {
  if (clientInstance) return clientInstance;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const res = await fetch('/api/auth/config');
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.includes('application/json')) {
        const data = (await res.json()) as {
          supabaseUrl?: string;
          supabasePublishableKey?: string;
        };
        if (typeof data.supabaseUrl === 'string' && data.supabaseUrl.trim()) {
          cachedUrl = data.supabaseUrl.trim().replace(/\/+$/, '');
        }
        if (
          typeof data.supabasePublishableKey === 'string' &&
          data.supabasePublishableKey.trim()
        ) {
          cachedKey = data.supabasePublishableKey.trim();
        }
      }
    } catch {
      // Static hosting without /api/auth/config uses VITE_ env vars only.
    }
    clientInstance = buildClient(cachedUrl, cachedKey);
    return clientInstance;
  })().finally(() => {
    initPromise = null;
  });

  return initPromise;
}

export function isVerifiedGoogleUser(user: SupabaseUser | null | undefined): boolean {
  if (!user || !user.email) return false;
  const emailVerified = Boolean(user.email_confirmed_at || user.confirmed_at);
  const provider =
    typeof user.app_metadata?.provider === 'string'
      ? user.app_metadata.provider.toLowerCase()
      : '';
  const providers = Array.isArray(user.app_metadata?.providers)
    ? user.app_metadata.providers.map((p) => String(p).toLowerCase())
    : [];
  const hasGoogleIdentity = Array.isArray(user.identities)
    ? user.identities.some((id) => id.provider?.toLowerCase() === 'google')
    : false;
  const isGoogle =
    provider === 'google' || providers.includes('google') || hasGoogleIdentity;
  return emailVerified && isGoogle;
}

export function isMasterAdminUser(user: SupabaseUser | null | undefined): boolean {
  if (!user || !user.email) return false;
  return (
    user.email.trim().toLowerCase() === OFFICIAL_ADMIN_EMAIL &&
    isVerifiedGoogleUser(user)
  );
}
