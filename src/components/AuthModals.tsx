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
/* 3. Strict Master Admin (+923008006322 SMS OTP Only) & Manager Portal Gate  */
/* -------------------------------------------------------------------------- */
export const AdminGateModal: React.FC<{
  open: boolean;
  onClose: () => void;
  onSuccess: () => void;
  onManagerSuccess: () => void;
  initialPortal?: 'master' | 'manager';
}> = ({open, onClose, onSuccess, onManagerSuccess, initialPortal = 'master'}) => {
  const {setAdminBearerToken, setManagerSession, redirectAuthError, clearRedirectStatus} = useAuth();
  const [portal, setPortal] = useState<'master' | 'manager'>(initialPortal);

  // Master Admin SMS OTP states
  const [masterMode, setMasterMode] = useState<'login' | 'recover'>('login');
  const [masterPhone, setMasterPhone] = useState('');
  const [masterOtpSent, setMasterOtpSent] = useState(false);
  const [masterOtp, setMasterOtp] = useState('');
  const [masterPreviewOtp, setMasterPreviewOtp] = useState<string | null>(null);
  const [revokeAllManagers, setRevokeAllManagers] = useState(false);

  // Society Manager states
  const [managerMode, setManagerMode] = useState<'password' | 'otp' | 'setup'>('password');
  const [mgrUsername, setMgrUsername] = useState('');
  const [mgrPassword, setMgrPassword] = useState('');
  const [mgrConfirmPassword, setMgrConfirmPassword] = useState('');
  const [mgrPhone, setMgrPhone] = useState('');
  const [mgrOtpSent, setMgrOtpSent] = useState(false);
  const [mgrOtp, setMgrOtp] = useState('');
  const [mgrPreviewOtp, setMgrPreviewOtp] = useState<string | null>(null);
  const [mgrMatchedInfo, setMgrMatchedInfo] = useState<{fullName: string; societyName: string} | null>(null);

  const [smsConfigured, setSmsConfigured] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!open) return;
    setPortal(initialPortal);
    setError('');
    setNotice('');
    setMasterOtpSent(false);
    setMasterOtp('');
    setMasterPreviewOtp(null);
    setMgrOtpSent(false);
    setMgrOtp('');
    setMgrPreviewOtp(null);
    setMgrMatchedInfo(null);
    fetch('/api/admin/status')
      .then(parseApiJson)
      .then((d) => {
        setSmsConfigured(Boolean(d.smsGatewayConfigured));
      })
      .catch(() => {});
  }, [open, initialPortal]);

  useEffect(() => {
    if (!open || !redirectAuthError) return;
    setError(redirectAuthError);
    setNotice('');
    clearRedirectStatus();
  }, [open, redirectAuthError, clearRedirectStatus]);

  if (!open) return null;

  // --- Master Admin Login via +923008006322 SMS OTP ONLY ---
  const handleMasterSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const normalized = normalizePkPhone(masterPhone);
    if (!normalized) {
      setError('Enter the authorized Pakistani Master Admin mobile number (+923008006322).');
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        masterMode === 'recover'
          ? '/api/admin/master/recover-send-otp'
          : '/api/admin/master/send-otp';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Number rejected.'));
      setMasterOtpSent(true);
      setMasterPreviewOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
      setNotice(
        masterMode === 'recover'
          ? `Emergency recovery SMS OTP issued to ${OFFICIAL_ADMIN_RESET_PHONE}.`
          : `6-digit Master Admin SMS OTP issued to ${OFFICIAL_ADMIN_RESET_PHONE}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send Master Admin OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleMasterVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const normalized = normalizePkPhone(masterPhone);
    if (!normalized) {
      setError('Invalid Master Admin mobile number.');
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        masterMode === 'recover'
          ? '/api/admin/master/recover-confirm'
          : '/api/admin/master/verify-otp';
      const payload =
        masterMode === 'recover'
          ? {phoneNumber: normalized, otp: masterOtp, revokeAllManagers}
          : {phoneNumber: normalized, otp: masterOtp};
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(payload),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Verification failed.'));
      setAdminBearerToken(typeof data.adminToken === 'string' ? data.adminToken : null);
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Master Admin OTP.');
    } finally {
      setLoading(false);
    }
  };

  // --- Society Manager Password Login ---
  const handleManagerPasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const res = await fetch('/api/manager/login-password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({username: mgrUsername, password: mgrPassword}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Invalid manager credentials.'));
      setManagerSession(
        typeof data.managerToken === 'string' ? data.managerToken : null,
        (data.manager as Parameters<typeof setManagerSession>[1]) || null
      );
      onManagerSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Manager login failed.');
    } finally {
      setLoading(false);
    }
  };

  // --- Society Manager Send OTP (Direct Login or Setup/Reset Credentials) ---
  const handleManagerSendOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    const normalized = normalizePkPhone(mgrPhone);
    if (!normalized) {
      setError('Enter your registered Pakistani mobile number (+923XXXXXXXXX or 03XXXXXXXXX).');
      return;
    }
    setLoading(true);
    try {
      const endpoint =
        managerMode === 'setup' ? '/api/manager/setup/send-otp' : '/api/manager/login/send-otp';
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Number not registered.'));
      setMgrOtpSent(true);
      setMgrPreviewOtp(typeof data.previewCode === 'string' ? data.previewCode : null);
      if (typeof data.fullName === 'string' && typeof data.societyName === 'string') {
        setMgrMatchedInfo({fullName: data.fullName, societyName: data.societyName});
      }
      setNotice(`6-digit SMS OTP issued for ${normalized}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to send Manager OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleManagerOtpLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const normalized = normalizePkPhone(mgrPhone);
      const res = await fetch('/api/manager/login/verify-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({phoneNumber: normalized, otp: mgrOtp}),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'OTP verification failed.'));
      setManagerSession(
        typeof data.managerToken === 'string' ? data.managerToken : null,
        (data.manager as Parameters<typeof setManagerSession>[1]) || null
      );
      onManagerSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid Manager OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleManagerSetupConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (mgrPassword.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (mgrPassword !== mgrConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const normalized = normalizePkPhone(mgrPhone);
      const res = await fetch('/api/manager/setup/confirm', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          phoneNumber: normalized,
          otp: mgrOtp,
          username: mgrUsername,
          password: mgrPassword,
        }),
      });
      const data = await parseApiJson(res);
      if (!res.ok) throw new Error(String(data.error || 'Account setup failed.'));
      setManagerSession(
        typeof data.managerToken === 'string' ? data.managerToken : null,
        (data.manager as Parameters<typeof setManagerSession>[1]) || null
      );
      onManagerSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create manager credentials.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-[2px] p-4 overflow-y-auto">
      <div className="w-full max-w-lg bg-white rounded-2xl border border-[#1F3B08]/20 shadow-2xl overflow-hidden my-auto">
        <div className="px-6 py-4 bg-[#0F3A1A] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-white p-0.5 flex items-center justify-center shrink-0 overflow-hidden">
              <img src={EMBLEM_SRC} alt="GREEN PROPERTIES" className="w-full h-full object-contain" />
            </div>
            <div>
              <h2 className="text-base font-bold">
                {portal === 'master' ? 'Master Admin SMS OTP Gate' : 'Housing Society Manager Portal'}
              </h2>
              <p className="text-xs text-white/80">
                {portal === 'master'
                  ? `Exclusive Master Access via ${OFFICIAL_ADMIN_RESET_PHONE} SMS OTP`
                  : 'Assigned Society Access via Registered Phone Number'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label="Close access gate"
            className="p-1.5 rounded-lg text-white/80 hover:text-white hover:bg-white/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          {/* Primary Role Switcher: Master Admin vs Society Manager */}
          <div className="grid grid-cols-2 gap-1.5 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10">
            <button
              type="button"
              onClick={() => {
                setPortal('master');
                setError('');
                setNotice('');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
                portal === 'master' ? 'bg-[#1F3B08] text-white shadow-sm' : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Master Admin (OTP Only)
            </button>
            <button
              type="button"
              onClick={() => {
                setPortal('manager');
                setError('');
                setNotice('');
              }}
              className={`py-2 px-3 rounded-lg text-xs font-bold transition-colors ${
                portal === 'manager' ? 'bg-[#1F3B08] text-white shadow-sm' : 'text-[#5A6558] hover:text-[#111111]'
              }`}
            >
              Society Manager
            </button>
          </div>

          {!smsConfigured && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900 leading-relaxed">
              <strong>Preview SMS Mode:</strong> Connect <code>SMS_WEBHOOK_URL</code> in server secrets for live carrier SMS delivery. In preview, generated OTP codes appear on-screen after requesting.
            </div>
          )}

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

          {portal === 'master' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setMasterMode('login');
                    setMasterOtpSent(false);
                    setMasterOtp('');
                    setMasterPreviewOtp(null);
                    setError('');
                    setNotice('');
                  }}
                  className={`py-2 px-3 rounded-lg border font-semibold ${
                    masterMode === 'login'
                      ? 'border-[#1F3B08] bg-[#1F3B08]/5 text-[#1F3B08]'
                      : 'border-[#1F3B08]/15 text-[#5A6558]'
                  }`}
                >
                  SMS OTP Sign-In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMasterMode('recover');
                    setMasterOtpSent(false);
                    setMasterOtp('');
                    setMasterPreviewOtp(null);
                    setError('');
                    setNotice('');
                  }}
                  className={`py-2 px-3 rounded-lg border font-semibold ${
                    masterMode === 'recover'
                      ? 'border-red-600 bg-red-50 text-red-700'
                      : 'border-[#1F3B08]/15 text-[#5A6558]'
                  }`}
                >
                  Emergency Takeover
                </button>
              </div>

              <div className="p-3.5 rounded-xl bg-[#F5F7F4] border border-[#1F3B08]/12 text-xs text-[#5A6558] leading-relaxed">
                {masterMode === 'recover' ? (
                  <>
                    <strong className="text-red-700">Emergency Hack Recovery:</strong> Verify SMS OTP on{' '}
                    <strong className="text-[#111111] font-mono">+923008006322</strong> to immediately revoke every active Master Admin session and reclaim exclusive control.
                  </>
                ) : (
                  <>
                    Master Admin panel access is strictly locked to SMS OTP verification on{' '}
                    <strong className="text-[#111111] font-mono">+923008006322 (03008006322)</strong>. No email, password, or other phone number can bypass this gate.
                  </>
                )}
              </div>

              {!masterOtpSent ? (
                <form onSubmit={handleMasterSendOtp} className="space-y-3">
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Master Admin Mobile Number
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        required
                        value={masterPhone}
                        onChange={(e) => setMasterPhone(e.target.value)}
                        placeholder="+923008006322 or 03008006322"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className={`w-full py-2.5 px-4 rounded-xl text-white font-semibold text-sm transition-colors disabled:opacity-60 ${
                      masterMode === 'recover'
                        ? 'bg-red-700 hover:bg-red-800'
                        : 'bg-[#1F3B08] hover:bg-[#0F3A1A]'
                    }`}
                  >
                    {loading
                      ? 'Sending SMS OTP...'
                      : masterMode === 'recover'
                      ? 'Send Emergency Recovery OTP'
                      : 'Send Master Admin SMS OTP'}
                  </button>
                </form>
              ) : (
                <form onSubmit={handleMasterVerifyOtp} className="space-y-3">
                  {masterPreviewOtp && (
                    <div className="p-2.5 rounded-lg bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                      SMS Preview Code: <strong className="font-mono text-sm">{masterPreviewOtp}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      6-Digit SMS OTP sent to {OFFICIAL_ADMIN_RESET_PHONE}
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={masterOtp}
                      onChange={(e) => setMasterOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-center font-mono text-lg tracking-widest focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                    />
                  </div>
                  {masterMode === 'recover' && (
                    <label className="flex items-start gap-2 p-2.5 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={revokeAllManagers}
                        onChange={(e) => setRevokeAllManagers(e.target.checked)}
                        className="mt-0.5 accent-red-700"
                      />
                      <span>
                        Also force-logout all active Housing Society Manager sessions immediately
                      </span>
                    </label>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMasterOtpSent(false);
                        setMasterOtp('');
                      }}
                      className="px-4 py-2.5 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold text-[#5A6558]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className={`flex-1 py-2.5 px-4 rounded-xl text-white font-semibold text-sm transition-colors disabled:opacity-60 ${
                        masterMode === 'recover'
                          ? 'bg-red-700 hover:bg-red-800'
                          : 'bg-[#1F3B08] hover:bg-[#0F3A1A]'
                      }`}
                    >
                      {loading
                        ? 'Verifying...'
                        : masterMode === 'recover'
                        ? 'Reclaim Master Access Now'
                        : 'Verify OTP & Enter Master Panel'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}

          {portal === 'manager' && (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1 p-1 bg-[#F5F7F4] rounded-xl border border-[#1F3B08]/10 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setManagerMode('password');
                    setError('');
                    setNotice('');
                  }}
                  className={`py-1.5 px-2 rounded-lg ${
                    managerMode === 'password' ? 'bg-white text-[#1F3B08] shadow-sm' : 'text-[#5A6558]'
                  }`}
                >
                  User / Pass
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManagerMode('otp');
                    setMgrOtpSent(false);
                    setMgrOtp('');
                    setMgrPreviewOtp(null);
                    setMgrMatchedInfo(null);
                    setError('');
                    setNotice('');
                  }}
                  className={`py-1.5 px-2 rounded-lg ${
                    managerMode === 'otp' ? 'bg-white text-[#1F3B08] shadow-sm' : 'text-[#5A6558]'
                  }`}
                >
                  SMS OTP Login
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setManagerMode('setup');
                    setMgrOtpSent(false);
                    setMgrOtp('');
                    setMgrPreviewOtp(null);
                    setMgrMatchedInfo(null);
                    setError('');
                    setNotice('');
                  }}
                  className={`py-1.5 px-2 rounded-lg ${
                    managerMode === 'setup' ? 'bg-white text-[#1F3B08] shadow-sm' : 'text-[#5A6558]'
                  }`}
                >
                  Setup / Reset
                </button>
              </div>

              {managerMode === 'password' && (
                <form onSubmit={handleManagerPasswordLogin} className="space-y-3">
                  <p className="text-xs text-[#5A6558]">
                    Sign in with your self-created username and password. First time here? Switch to <strong>Setup / Reset</strong> to create credentials using SMS OTP on your registered number.
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Manager Username
                    </label>
                    <input
                      type="text"
                      required
                      value={mgrUsername}
                      onChange={(e) => setMgrUsername(e.target.value)}
                      placeholder="e.g. usman.dha"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <KeyRound className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                      <input
                        type="password"
                        required
                        value={mgrPassword}
                        onChange={(e) => setMgrPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm disabled:opacity-60"
                  >
                    {loading ? 'Signing In...' : 'Open Assigned Society Panel'}
                  </button>
                </form>
              )}

              {(managerMode === 'otp' || managerMode === 'setup') && !mgrOtpSent && (
                <form onSubmit={handleManagerSendOtp} className="space-y-3">
                  <p className="text-xs text-[#5A6558] leading-relaxed">
                    {managerMode === 'setup'
                      ? 'Enter the mobile number registered earlier by the Master Admin. After SMS OTP verification, you will privately create your own username and password (never visible to Master Admin).'
                      : 'Enter your registered Housing Society Manager mobile number to receive a 6-digit login OTP.'}
                  </p>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Registered Manager Mobile Number (+92 / 03XX)
                    </label>
                    <div className="relative">
                      <Phone className="w-4 h-4 text-[#5A6558] absolute left-3.5 top-3" />
                      <input
                        type="tel"
                        required
                        value={mgrPhone}
                        onChange={(e) => setMgrPhone(e.target.value)}
                        placeholder="03001234567 or +923001234567"
                        className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-[#6BB11E]"
                      />
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm disabled:opacity-60"
                  >
                    {loading ? 'Verifying Number...' : 'Send 6-Digit SMS OTP'}
                  </button>
                </form>
              )}

              {managerMode === 'otp' && mgrOtpSent && (
                <form onSubmit={handleManagerOtpLogin} className="space-y-3">
                  {mgrMatchedInfo && (
                    <div className="p-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs text-[#111111]">
                      Manager: <strong>{mgrMatchedInfo.fullName}</strong> · Society:{' '}
                      <strong className="text-[#1F3B08]">{mgrMatchedInfo.societyName}</strong>
                    </div>
                  )}
                  {mgrPreviewOtp && (
                    <div className="p-2.5 rounded-lg bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                      SMS Preview Code: <strong className="font-mono text-sm">{mgrPreviewOtp}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      6-Digit SMS OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={mgrOtp}
                      onChange={(e) => setMgrOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-[#1F3B08]/20 text-center font-mono text-lg tracking-widest"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMgrOtpSent(false)}
                      className="px-4 py-2.5 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold text-[#5A6558]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm disabled:opacity-60"
                    >
                      {loading ? 'Verifying...' : 'Verify & Open Society Panel'}
                    </button>
                  </div>
                </form>
              )}

              {managerMode === 'setup' && mgrOtpSent && (
                <form onSubmit={handleManagerSetupConfirm} className="space-y-3">
                  {mgrMatchedInfo && (
                    <div className="p-2.5 rounded-lg bg-[#F5F7F4] border border-[#1F3B08]/15 text-xs text-[#111111]">
                      Welcome <strong>{mgrMatchedInfo.fullName}</strong> · Assigned Society:{' '}
                      <strong className="text-[#1F3B08]">{mgrMatchedInfo.societyName}</strong>
                    </div>
                  )}
                  {mgrPreviewOtp && (
                    <div className="p-2.5 rounded-lg bg-[#6BB11E]/10 border border-[#6BB11E]/30 text-xs text-[#1F3B08]">
                      SMS Preview Code: <strong className="font-mono text-sm">{mgrPreviewOtp}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      6-Digit SMS OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={mgrOtp}
                      onChange={(e) => setMgrOtp(e.target.value.replace(/\D/g, ''))}
                      placeholder="000000"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#1F3B08]/20 text-center font-mono text-base tracking-widest"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#111111] mb-1">
                      Create Private Username (4–32 chars)
                    </label>
                    <input
                      type="text"
                      required
                      value={mgrUsername}
                      onChange={(e) => setMgrUsername(e.target.value)}
                      placeholder="e.g. tariq.bahria"
                      className="w-full px-3.5 py-2 rounded-xl border border-[#1F3B08]/20 text-sm"
                    />
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-xs font-semibold text-[#111111] mb-1">
                        New Password (min 8)
                      </label>
                      <input
                        type="password"
                        required
                        value={mgrPassword}
                        onChange={(e) => setMgrPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#1F3B08]/20 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#111111] mb-1">
                        Confirm Password
                      </label>
                      <input
                        type="password"
                        required
                        value={mgrConfirmPassword}
                        onChange={(e) => setMgrConfirmPassword(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-[#1F3B08]/20 text-sm"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-[#5A6558]">
                    Your username and password are stored hashed on the server and are <strong>never</strong> shown to the Master Admin.
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setMgrOtpSent(false)}
                      className="px-4 py-2.5 rounded-xl border border-[#1F3B08]/20 text-xs font-semibold text-[#5A6558]"
                    >
                      Back
                    </button>
                    <button
                      type="submit"
                      disabled={loading}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-[#1F3B08] hover:bg-[#0F3A1A] text-white font-semibold text-sm disabled:opacity-60"
                    >
                      {loading ? 'Saving...' : 'Create Credentials & Enter Panel'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
