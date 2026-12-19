import React, {useEffect, useState} from 'react';
import {
  CheckCircle2,
  KeyRound,
  Lock,
  Mail,
  Phone,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {formatAuthError, useAuth} from '../contexts/AuthContext';
import {OFFICIAL_ADMIN_EMAIL, OFFICIAL_ADMIN_RESET_PHONE} from '../lib/firebase';
import {isValidPkPhone, normalizePkPhone} from '../lib/formatters';
import {UserRole} from '../types/realestate';

const EMBLEM_SRC = '/assets/aistudio/logo_be58a49a.jpg';

async function parseApiJson(res: Response): Promise<Record<string, unknown>> {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(
      'OTP server endpoint is unavailable in static-only hosting. Please sign in with Google or connect the backend server.'
    );
  }
  return (await res.json()) as Record<string, unknown>;
}

/* -------------------------------------------------------------------------- */
/* 1. User Sign-In Modal (+92 SMS OTP, Google Sign-In, Facebook Sign-In)      */
/* -------------------------------------------------------------------------- */
export const UserAuthModal: React.FC<{
  open: boolean;
  onClose: () => void;
  initialRole?: Exclude<UserRole, 'ADMIN'>;
}> = ({open, onClose, initialRole = 'BUYER'}) => {
  const {signInWithGoogle, signInWithFacebook, completePhoneSignIn} = useAuth();
  const [tab, setTab] = useState<'phone' | 'social'>('social');
  const [role, setRole] = useState<Exclude<UserRole, 'ADMIN'>>(initialRole);
  const [fullName, setFullName] = useState('');
  const [phoneInput, setPhoneInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (open) {
      setRole(initialRole);
      setError('');
    }
  }, [open, initialRole]);

  if (!open) return null;

  const handleSendPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePkPhone(phoneInput);
    if (!normalized) {
      setError('Enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/phone/send-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Could not send verification code.'));
      setOtpSent(true);
      setPreviewOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SMS OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyPhoneOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePkPhone(phoneInput);
    if (!normalized) {
      setError('Invalid phone number.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/phone/verify-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized, code: otpCode}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Verification failed.'));
      completePhoneSignIn(normalized, fullName.trim() || 'Verified Member', role);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'OTP verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = () => {
    const authPromise = signInWithGoogle(role, 'user');
    setError('');
    setLoading(true);
    authPromise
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

  const handleFacebook = async () => {
    setError('');
    setLoading(true);
    try {
      await signInWithFacebook(role);
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Facebook Sign-In failed.';
      if (msg.includes('operation-not-allowed') || msg.includes('auth/')) {
        setError(
          'Facebook Sign-In requires enabling Facebook App ID/Secret in your Firebase Authentication Console. Use Google Sign-In or +92 SMS OTP below.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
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
              <p className="text-xs text-white/80">Verified Buyer & Seller Escrow Access</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close sign in dialog"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10 transition-colors"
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
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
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
                className={`py-2 px-3 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap ${
                  role === 'SELLER'
                    ? 'bg-[#1F3B08] text-white shadow-sm'
                    : 'text-[#5A6558] hover:text-[#111111]'
                }`}
              >
                Property Seller
              </button>
            </div>
          </div>

          {/* Auth Method Tabs */}
          <div className="flex border-b border-[#1F3B08]/10">
            <button
              type="button"
              onClick={() => {
                setTab('social');
                setError('');
              }}
              className={`flex-1 pb-2.5 text-sm font-semibold border-b-2 transition-colors ${
                tab === 'social'
                  ? 'border-[#1F3B08] text-[#1F3B08]'
                  : 'border-transparent text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Google / Facebook
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('phone');
                setError('');
              }}
              className={`flex-1 pb-2.5 text-sm font-semibold border-b-2 transition-colors ${
                tab === 'phone'
                  ? 'border-[#1F3B08] text-[#1F3B08]'
                  : 'border-transparent text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              +92 SMS OTP
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 leading-relaxed">
              {error}
            </div>
          )}

          {tab === 'social' ? (
            <div className="space-y-3">
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogle}
                className="w-full py-2.5 px-4 rounded-xl border border-[#1F3B08]/20 bg-white hover:bg-[#F5F7F4] text-[#111111] font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <span className="w-5 h-5 rounded-full bg-[#1F3B08] text-white text-xs font-bold flex items-center justify-center">
                  G
                </span>
                Continue with Google
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={handleFacebook}
                className="w-full py-2.5 px-4 rounded-xl border border-[#1877F2]/30 bg-[#1877F2] hover:bg-[#166FE5] text-white font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <span className="w-5 h-5 rounded-full bg-white text-[#1877F2] text-xs font-bold flex items-center justify-center">
                  f
                </span>
                Continue with Facebook
              </button>
              <p className="text-xs text-[#5A6558] leading-relaxed pt-1">
                For escrow security, Google and Facebook accounts require one-time +92 mobile SMS verification before submitting listings or inquiries.
              </p>
            </div>
          ) : !otpSent ? (
            <form onSubmit={handleSendPhoneOtp} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  Full Name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Salman Ahmad"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  Pakistani Mobile Number (+92 / 03XX)
                </label>
                <div className="relative">
                  <Phone className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                  <input
                    type="tel"
                    required
                    value={phoneInput}
                    onChange={(e) => setPhoneInput(e.target.value)}
                    placeholder="03001234567 or +923001234567"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors disabled:opacity-60"
              >
                {loading ? 'Sending SMS OTP...' : 'Send 6-Digit SMS OTP'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyPhoneOtp} className="space-y-4">
              {previewOtp && (
                <div className="p-3 rounded-xl bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                  SMS Gateway Preview Code: <strong className="font-mono text-sm">{previewOtp}</strong>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  Enter 6-Digit OTP sent to {normalizePkPhone(phoneInput)}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="123456"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setOtpSent(false);
                    setOtpCode('');
                  }}
                  className="px-4 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm font-semibold text-[#5A6558] hover:text-[#111111]"
                >
                  Change Number
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors disabled:opacity-60"
                >
                  {loading ? 'Verifying...' : 'Verify & Sign In'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 2. Mandatory +92 Phone Capture Middleware Modal (Blocking)                 */
/* -------------------------------------------------------------------------- */
export const MandatoryPhoneModal: React.FC = () => {
  const {needsPhoneCapture, profile, completeMandatoryPhoneVerification, logout} = useAuth();
  const [phoneInput, setPhoneInput] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [otpCode, setOtpCode] = useState('');
  const [previewOtp, setPreviewOtp] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!needsPhoneCapture || !profile) return null;

  const handleSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePkPhone(phoneInput);
    if (!normalized) {
      setError('Please enter a valid Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/phone/send-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Could not send OTP.'));
      setOtpSent(true);
      setPreviewOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send SMS OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const normalized = normalizePkPhone(phoneInput);
    if (!normalized) {
      setError('Invalid phone number.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/auth/phone/verify-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized, code: otpCode}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Invalid OTP.'));
      await completeMandatoryPhoneVerification(normalized);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not verify mobile number.');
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
            <h2 className="text-base font-bold">Mobile Verification Required</h2>
            <p className="text-xs text-white/80">
              Mandatory +92 SMS verification for {profile.displayName}
            </p>
          </div>
        </div>

        <div className="p-6 space-y-4">
          <p className="text-sm text-[#5A6558] leading-relaxed">
            To protect buyers and sellers under GREEN Properties 100% Agency Escrow, please verify your Pakistani mobile number (<strong className="text-[#111111]">+92 / 03XX</strong>) before accessing listings or submitting a property.
          </p>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
              {error}
            </div>
          )}

          {!otpSent ? (
            <form onSubmit={handleSendOtp} className="space-y-4">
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
                className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors disabled:opacity-50"
              >
                {loading ? 'Sending SMS OTP...' : 'Send Verification Code'}
              </button>
            </form>
          ) : (
            <form onSubmit={handleVerifyOtp} className="space-y-4">
              {previewOtp && (
                <div className="p-3 rounded-xl bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                  SMS Gateway Preview Code: <strong className="font-mono text-sm">{previewOtp}</strong>
                </div>
              )}
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1.5">
                  6-Digit SMS Code sent to {normalizePkPhone(phoneInput)}
                </label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, ''))}
                  placeholder="000000"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOtpSent(false)}
                  className="px-4 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm font-semibold text-[#5A6558]"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="flex-1 py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors disabled:opacity-50"
                >
                  {loading ? 'Verifying...' : 'Verify Mobile & Continue'}
                </button>
              </div>
            </form>
          )}

          <div className="pt-2 border-t border-[#1F3B08]/10 text-center">
            <button
              type="button"
              onClick={() => void logout()}
              className="text-xs font-medium text-[#5A6558] hover:text-[#111111] underline"
            >
              Sign out and switch account
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/* 3. Strict Admin Security Gate Modal                                        */
/* -------------------------------------------------------------------------- */
export const AdminGateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
}> = ({open, onClose, onSuccess}) => {
  const {signInWithGoogle, setAdminBearerToken, redirectAuthError, clearRedirectStatus} = useAuth();
  const [mode, setMode] = useState<'google' | 'otp' | 'reset'>('google');
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  const [email, setEmail] = useState(OFFICIAL_ADMIN_EMAIL);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [emailOtpSent, setEmailOtpSent] = useState(false);
  const [emailOtp, setEmailOtp] = useState('');
  const [previewEmailOtp, setPreviewEmailOtp] = useState<string | null>(null);

  const [resetPhone, setResetPhone] = useState('');
  const [resetOtpSent, setResetOtpSent] = useState(false);
  const [resetOtp, setResetOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [previewResetOtp, setPreviewResetOtp] = useState<string | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setError('');
    setNotice('');
    fetch('/api/admin/status')
      .then(parseApiJson)
      .then((d) => {
        setNeedsBootstrap(Boolean(d.needsBootstrap));
      })
      .catch(() => {});
  }, [open]);

  useEffect(() => {
    if (!open || !redirectAuthError) return;
    setError(redirectAuthError);
    setNotice('');
    clearRedirectStatus();
  }, [open, redirectAuthError, clearRedirectStatus]);

  if (!open) return null;

  const handleGoogleAdmin = () => {
    const authPromise = signInWithGoogle('BUYER', 'admin');
    setError('');
    setNotice('');
    setLoading(true);
    authPromise
      .then(({isAdminEmail, redirected}) => {
        if (redirected) {
          setNotice('Popup was blocked by your browser — redirecting to Google Sign-In...');
          return;
        }
        setLoading(false);
        if (!isAdminEmail) {
          setError(
            `Access Denied: Admin Panel is strictly locked to ${OFFICIAL_ADMIN_EMAIL}. Please sign in with that official Google account.`
          );
          return;
        }
        onSuccess();
        onClose();
      })
      .catch((err) => {
        setError(formatAuthError(err, 'Google Admin sign-in failed.'));
        setLoading(false);
      });
  };

  const handleBootstrapPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (password.length < 8) {
      setError('Admin password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/admin/bootstrap', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, password}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Could not configure password.'));
      setNeedsBootstrap(false);
      setNotice('Initial Admin password configured. Request a 6-digit Email OTP below to sign in.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendEmailOtp = async () => {
    setError('');
    setNotice('');
    if (email.trim().toLowerCase() !== OFFICIAL_ADMIN_EMAIL) {
      setError(`Only ${OFFICIAL_ADMIN_EMAIL} is permitted.`);
      return;
    }
    setLoading(true);
    try {
      const res = await fetch('/api/admin/send-email-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Failed to send Email OTP.'));
      setEmailOtpSent(true);
      setPreviewEmailOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
      setNotice(`6-digit OTP issued for ${OFFICIAL_ADMIN_EMAIL}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send Email OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleEmailOtpLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/verify-login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({email, password, otp: emailOtp}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Admin login failed.'));
      setAdminBearerToken(typeof data.adminToken === 'string' ? data.adminToken : null);
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendResetOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/reset-send-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: resetPhone}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Reset verification rejected.'));
      setResetOtpSent(true);
      setPreviewResetOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
      setNotice(`SMS/WhatsApp verification OTP sent to ${OFFICIAL_ADMIN_RESET_PHONE}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Phone number rejected.');
    } finally {
      setLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/admin/reset-confirm', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          phoneNumber: resetPhone,
          otp: resetOtp,
          newPassword,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Password reset failed.'));
      setNotice('Admin password updated successfully. You may now sign in.');
      setMode('otp');
      setResetOtpSent(false);
      setResetOtp('');
      setNewPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden">
        <div className="px-6 py-4 bg-[#0F3A1A] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img src={EMBLEM_SRC} alt="GREEN PROPERTIES" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="text-base font-bold">GREEN Properties Admin Gate</h2>
              <p className="text-xs text-white/80">
                Restricted strictly to {OFFICIAL_ADMIN_EMAIL}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close admin login"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-5">
          {/* Mode Tabs */}
          <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
            <button
              type="button"
              onClick={() => {
                setMode('google');
                setError('');
              }}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'google' ? 'bg-[#1F3B08] text-white' : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Google Sign-In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('otp');
                setError('');
              }}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'otp' ? 'bg-[#1F3B08] text-white' : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Email OTP + Pass
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('reset');
                setError('');
              }}
              className={`py-2 px-2 rounded-lg text-xs font-semibold transition-colors ${
                mode === 'reset' ? 'bg-[#1F3B08] text-white' : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Reset Password
            </button>
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-xl bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08] flex items-start gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-[#6BB11E]" />
              <span>{notice}</span>
            </div>
          )}

          {mode === 'google' && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 text-xs text-[#5A6558] leading-relaxed">
                Sign in with the official Google workspace account{' '}
                <strong className="text-[#111111]">{OFFICIAL_ADMIN_EMAIL}</strong> to unlock full Firestore Admin privileges (Society Control, Listing Audits, Inventory CRUD, and Escrow Leads CRM).
              </div>
              <button
                type="button"
                disabled={loading}
                onClick={handleGoogleAdmin}
                className="w-full py-3 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm flex items-center justify-center gap-3 transition-colors disabled:opacity-60"
              >
                <ShieldCheck className="w-4 h-4 text-[#6BB11E]" />
                {loading ? 'Verifying Google Account...' : `Verify with Google (${OFFICIAL_ADMIN_EMAIL})`}
              </button>
            </div>
          )}

          {mode === 'otp' && needsBootstrap && (
            <form onSubmit={handleBootstrapPassword} className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/10 text-xs text-[#5A6558]">
                First-time setup: set the Admin access password for{' '}
                <strong className="text-[#111111]">{OFFICIAL_ADMIN_EMAIL}</strong>.
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  Official Admin Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm bg-[#F5F7F4]"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  Create Admin Password (min 8 chars)
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  Confirm Password
                </label>
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors"
              >
                {loading ? 'Saving Password...' : 'Save Initial Admin Password'}
              </button>
            </form>
          )}

          {mode === 'otp' && !needsBootstrap && (
            <form onSubmit={handleEmailOtpLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  Official Admin Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#111111] mb-1">
                  Admin Password
                </label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter Admin Password"
                    className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                  />
                </div>
              </div>
              <div className="flex items-end gap-2">
                <div className="flex-1">
                  <label className="block text-xs font-semibold text-[#111111] mb-1">
                    6-Digit Email OTP
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={6}
                    required
                    value={emailOtp}
                    onChange={(e) => setEmailOtp(e.target.value.replace(/\D/g, ''))}
                    placeholder="000000"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 font-mono text-sm tracking-widest"
                  />
                </div>
                <button
                  type="button"
                  disabled={loading}
                  onClick={handleSendEmailOtp}
                  className="px-4 py-2.5 rounded-xl border border-[#1F3B08] text-[#1F3B08] hover:bg-[#1F3B08]/5 text-xs font-semibold whitespace-nowrap"
                >
                  {emailOtpSent ? 'Resend OTP' : 'Send Email OTP'}
                </button>
              </div>
              {previewEmailOtp && (
                <div className="p-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs text-[#1F3B08]">
                  Email OTP Preview Code: <strong className="font-mono">{previewEmailOtp}</strong>
                </div>
              )}
              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors"
              >
                {loading ? 'Authenticating...' : 'Unlock Admin Panel'}
              </button>
            </form>
          )}

          {mode === 'reset' && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs text-[#5A6558] leading-relaxed">
                Admin password reset strictly requires SMS/WhatsApp OTP verification to the official owner number{' '}
                <strong className="text-[#111111] font-mono">+923008006322 (03008006322)</strong>. All other phone numbers are automatically rejected.
              </div>

              {!resetOtpSent ? (
                <form onSubmit={handleSendResetOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Authorized Admin Mobile Number
                    </label>
                    <input
                      type="tel"
                      required
                      value={resetPhone}
                      onChange={(e) => setResetPhone(e.target.value)}
                      placeholder="+923008006322 or 03008006322"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors"
                  >
                    {loading ? 'Verifying Number...' : 'Send SMS / WhatsApp Reset OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleConfirmReset} className="space-y-3">
                  {previewResetOtp && (
                    <div className="p-2.5 rounded-lg bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                      Reset OTP Preview Code: <strong className="font-mono">{previewResetOtp}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      6-Digit SMS / WhatsApp OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={resetOtp}
                      onChange={(e) => setResetOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 font-mono text-sm tracking-widest"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      New Admin Password (min 8 chars)
                    </label>
                    <input
                      type="password"
                      required
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm transition-colors"
                  >
                    {loading ? 'Updating Password...' : 'Confirm Password Reset'}
                  </button>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
