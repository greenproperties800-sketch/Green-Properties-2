import React, {useEffect, useState} from 'react';
import {
  Mail,
  ShieldCheck,
  UserCog,
  X,
} from 'lucide-react';
import {formatAuthError, useAuth} from '../contexts/AuthContext';
import {OFFICIAL_ADMIN_EMAIL} from '../lib/supabase';
import {isValidPkPhone, normalizePkPhone} from '../lib/formatters';
import {UserRole} from '../types/realestate';

const EMBLEM_SRC = '/assets/aistudio/logo_be58a49a.jpg';

/* -------------------------------------------------------------------------- */
/* 1. User Sign-In Modal (Supabase Google / Gmail OAuth ONLY)                 */
/* -------------------------------------------------------------------------- */
export const UserAuthModal: React.FC<{
  open: boolean;
  onClose: () => void;
  initialRole?: Exclude<UserRole, 'ADMIN'>;
}> = ({open, onClose, initialRole = 'BUYER'}) => {
  const {signInWithGoogle, supabaseConfigured} = useAuth();
  const [role, setRole] = useState<Exclude<UserRole, 'ADMIN'>>(initialRole);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setRole(initialRole);
      setError('');
      setLoading(false);
    }
  }, [open, initialRole]);

  if (!open) return null;

  const handleGoogle = () => {
    setError('');
    setLoading(true);
    signInWithGoogle(role, 'user')
      .then(({redirected}) => {
        if (redirected) return;
        setLoading(false);
        onClose();
      })
      .catch((err) => {
        setError(formatAuthError(err, 'Google Sign-In failed.'));
        setLoading(false);
      });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/15 shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 bg-[#1F3B08] text-white">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img src={EMBLEM_SRC} alt="GREEN PROPERTIES" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">Sign In to GREEN Properties</h2>
              <p className="text-xs text-white/80">Google / Gmail Account Sign-In (Supabase)</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Role Selection (Strictly BUYER or SELLER — never ADMIN) */}
          <div>
            <label className="block text-xs font-semibold text-[#5A6558] mb-2">
              Account Purpose
            </label>
            <div className="grid grid-cols-2 gap-2 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
              <button
                type="button"
                onClick={() => setRole('BUYER')}
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  role === 'BUYER'
                    ? 'bg-[#1F3B08] text-white shadow-sm'
                    : 'text-[#5A6558] hover:text-[#111111]'
                }`}
              >
                Buyer / Investor
              </button>
              <button
                type="button"
                onClick={() => setRole('SELLER')}
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  role === 'SELLER'
                    ? 'bg-[#1F3B08] text-white shadow-sm'
                    : 'text-[#5A6558] hover:text-[#111111]'
                }`}
              >
                Property Seller
              </button>
            </div>
          </div>

          {!supabaseConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
              Supabase Publishable Key is not set yet. Add <strong className="font-mono">SUPABASE_PUBLISHABLE_KEY</strong> in <strong>Settings &gt; Secrets</strong> and restart the server to activate Google Sign-In.
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              {error}
            </div>
          )}

          <button
            type="button"
            disabled={loading}
            onClick={handleGoogle}
            className="w-full py-3 px-4 rounded-xl border border-[#1F3B08]/20 bg-white hover:bg-[#F5F7F4] text-[#111111] font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60 cursor-pointer shadow-xs"
          >
            <span className="w-5 h-5 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center">
              G
            </span>
            {loading ? 'Redirecting to Google Sign-In...' : 'Continue with Google / Gmail'}
          </button>

          <p className="text-[11px] text-[#5A6558] leading-relaxed text-center">
            Only verified Google / Gmail accounts are accepted via Supabase Auth. After signing in, you&apos;ll add your mobile number once so GREEN Properties Escrow can coordinate viewings and transfers.
          </p>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Mandatory +92 Escrow Contact Number Modal (No OTP — Google Auth Only)   */
/* -------------------------------------------------------------------------- */
export const MandatoryPhoneModal: React.FC = () => {
  const {needsPhoneCapture, profile, completeMandatoryPhoneCapture, logout} = useAuth();
  const [phoneInput, setPhoneInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!needsPhoneCapture || !profile) return null;

  const handleSavePhone = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePkPhone(phoneInput);
    if (!normalized) {
      setError('Please enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).');
      return;
    }
    setLoading(true);
    try {
      await completeMandatoryPhoneCapture(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save mobile number.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#1F3B08] text-white flex items-center gap-3">
          <ShieldCheck className="w-6 h-6 text-[#6BB11E] shrink-0" />
          <div>
            <h2 className="text-base font-bold">Add Your Contact Number</h2>
            <p className="text-xs text-white/80">
              Escrow contact number for {profile.displayName}
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-[#5A6558] leading-relaxed">
            You&apos;re signed in with Google (<strong className="text-[#111111]">{profile.email}</strong>). Add your Pakistani mobile number (<strong className="text-[#111111]">+92 / 03XX</strong>) so GREEN Properties Escrow can coordinate property viewings and transfers safely.
          </p>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSavePhone} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                Pakistani Mobile Number (+92 / 03XX)
              </label>
              <input
                type="tel"
                required
                value={phoneInput}
                onChange={(e) => setPhoneInput(e.target.value)}
                placeholder="03001234567"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
              />
            </div>
            <button
              type="submit"
              disabled={loading || !isValidPkPhone(phoneInput)}
              className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors disabled:opacity-50 cursor-pointer"
            >
              {loading ? 'Saving...' : 'Save Contact Number & Continue'}
            </button>
          </form>

          <div className="pt-2 border-t border-[#1F3B08]/10 text-center">
            <button
              type="button"
              onClick={() => void logout()}
              className="text-xs font-medium text-[#5A6558] hover:text-[#111111] underline cursor-pointer"
            >
              Sign out and switch Google account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Admin Panel & Society Manager Gate (Supabase Google / Gmail OAuth ONLY) */
/* -------------------------------------------------------------------------- */
export const AdminGateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onManagerSuccess: () => void;
  initialPortal?: 'master' | 'manager';
}> = ({open, onClose, onSuccess, onManagerSuccess, initialPortal = 'master'}) => {
  const {
    user,
    isAdmin,
    supabaseConfigured,
    signInWithGoogle,
    verifyManagerAccess,
    redirectAuthError,
    clearRedirectStatus,
    logout,
  } = useAuth();
  const [portal, setPortal] = useState<'master' | 'manager'>(initialPortal);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setPortal(initialPortal);
    setError('');
    setNotice('');
    setLoading(false);
  }, [open, initialPortal]);

  useEffect(() => {
    if (!open || !redirectAuthError) return;
    setError(redirectAuthError);
    setNotice('');
    clearRedirectStatus();
  }, [open, redirectAuthError, clearRedirectStatus]);

  if (!open) return null;

  const handleMasterGoogleSignIn = () => {
    setError('');
    setNotice('');
    setLoading(true);
    signInWithGoogle('BUYER', 'admin')
      .then(({isAdminEmail, redirected, user: signedInUser}) => {
        if (redirected) {
          setNotice('Redirecting to Supabase Google Sign-In...');
          return;
        }
        setLoading(false);
        if (!isAdminEmail) {
          setError(
            `Access Denied: "${signedInUser?.email || 'This account'}" is not authorized. Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}.`
          );
          return;
        }
        onSuccess();
        onClose();
      })
      .catch((err) => {
        setError(formatAuthError(err, 'Google Sign-In failed.'));
        setLoading(false);
      });
  };

  const handleManagerGoogleSignIn = () => {
    setError('');
    setNotice('');
    setLoading(true);
    signInWithGoogle('BUYER', 'manager')
      .then(async ({redirected, user: signedInUser}) => {
        if (redirected) {
          setNotice('Redirecting to Supabase Google Sign-In...');
          return;
        }
        const check = await verifyManagerAccess();
        setLoading(false);
        if (!check.authorized) {
          setError(
            check.error ||
              `"${signedInUser?.email || 'This Gmail'}" is not registered as an active Housing Society Manager.`
          );
          return;
        }
        onManagerSuccess();
        onClose();
      })
      .catch((err) => {
        setError(formatAuthError(err, 'Google Sign-In failed.'));
        setLoading(false);
      });
  };

  const handleContinueExistingMaster = () => {
    onSuccess();
    onClose();
  };

  const handleContinueExistingManager = async () => {
    setError('');
    setLoading(true);
    const check = await verifyManagerAccess();
    setLoading(false);
    if (!check.authorized) {
      setError(
        check.error ||
          `"${user?.email || 'This Gmail'}" is not registered as an active Society Manager.`
      );
      return;
    }
    onManagerSuccess();
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-md bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#0F3A1A] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img src={EMBLEM_SRC} alt="GREEN PROPERTIES" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                {portal === 'master' ? 'Admin Panel Sign-In' : 'Society Manager Portal'}
              </h2>
              <p className="text-xs text-white/75">Supabase Google / Gmail Sign-In Only</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close portal dialog"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Portal Switcher */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
            <button
              type="button"
              onClick={() => {
                setPortal('master');
                setError('');
                setNotice('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                portal === 'master'
                  ? 'bg-[#1F3B08] text-white shadow-sm'
                  : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              <ShieldCheck className="w-3.5 h-3.5" />
              Master Admin
            </button>
            <button
              type="button"
              onClick={() => {
                setPortal('manager');
                setError('');
                setNotice('');
              }}
              className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                portal === 'manager'
                  ? 'bg-[#1F3B08] text-white shadow-sm'
                  : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              <UserCog className="w-3.5 h-3.5" />
              Society Manager
            </button>
          </div>

          {!supabaseConfigured && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed">
              Supabase Publishable Key is not set yet. Add <strong className="font-mono">SUPABASE_PUBLISHABLE_KEY</strong> in <strong>Settings &gt; Secrets</strong> and restart the server to enable Google Sign-In.
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-[#6BB11E]/15 border border-[#6BB11E]/35 text-xs text-[#1F3B08] leading-relaxed">
              {notice}
            </div>
          )}

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              {error}
            </div>
          )}

          {portal === 'master' ? (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex items-start gap-2.5 text-xs text-[#5A6558]">
                <Mail className="w-4 h-4 text-[#1F3B08] shrink-0 mt-0.5" />
                <div>
                  Master Admin access is strictly locked to the official Google / Gmail account:{' '}
                  <strong className="text-[#1F3B08] font-mono break-all">
                    {OFFICIAL_ADMIN_EMAIL}
                  </strong>
                </div>
              </div>

              {isAdmin && (
                <button
                  type="button"
                  onClick={handleContinueExistingMaster}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Open Admin Panel ({user?.email})
                </button>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={handleMasterGoogleSignIn}
                className="w-full py-3 px-4 rounded-xl border border-[#1F3B08]/25 bg-white hover:bg-[#F5F7F4] text-[#111111] font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <span className="w-5 h-5 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center">
                  G
                </span>
                {loading ? 'Redirecting...' : isAdmin ? 'Switch Google Account' : 'Sign in with Google / Gmail'}
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 flex items-start gap-2.5 text-xs text-[#5A6558]">
                <Mail className="w-4 h-4 text-[#1F3B08] shrink-0 mt-0.5" />
                <div>
                  Sign in with the <strong className="text-[#111111]">Gmail address</strong> registered for your housing society by the Master Admin.
                </div>
              </div>

              {user && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => void handleContinueExistingManager()}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white text-sm font-bold transition-colors disabled:opacity-60 cursor-pointer"
                >
                  {loading ? 'Checking access...' : `Continue as ${user.email}`}
                </button>
              )}

              <button
                type="button"
                disabled={loading}
                onClick={handleManagerGoogleSignIn}
                className="w-full py-3 px-4 rounded-xl border border-[#1F3B08]/25 bg-white hover:bg-[#F5F7F4] text-[#111111] font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60 cursor-pointer shadow-xs"
              >
                <span className="w-5 h-5 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center">
                  G
                </span>
                {loading ? 'Redirecting...' : user ? 'Switch Google Account' : 'Sign in with Google / Gmail'}
              </button>
            </div>
          )}

          {user && (
            <div className="pt-2 border-t border-[#1F3B08]/10 text-center">
              <button
                type="button"
                onClick={() => void logout()}
                className="text-xs font-medium text-[#5A6558] hover:text-[#111111] underline cursor-pointer"
              >
                Sign out ({user.email})
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
