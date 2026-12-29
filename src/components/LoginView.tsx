import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  IdCard,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  Settings,
  ShieldCheck,
  UserPlus,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { UserSession, WhatsAppManualVerificationPayload } from '../types';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { LanguageToggle } from './LanguageToggle';
import { PWAInstallBanner, PWAInstallButton } from './PWAInstallButton';

export type LoginPortalMode = 'management' | 'staff' | 'mechanic' | 'customer';

interface LoginViewProps {
  portalMode: LoginPortalMode;
  initialUsername?: string;
  onBack: () => void;
  onAuthenticated: (session: UserSession) => void;
}

export function LoginView({
  portalMode,
  initialUsername = '',
  onBack,
  onAuthenticated,
}: LoginViewProps) {
  const { lang } = usePortalLanguage(portalMode);
  const t = PORTAL_TEXT[lang];

  const [ownerConfigured, setOwnerConfigured] = useState(true);
  const [hasMechanics, setHasMechanics] = useState(true);
  const [checking, setChecking] = useState(true);

  const [username, setUsername] = useState(initialUsername);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Customer Mode: 'signin' | 'register'
  const [customerMode, setCustomerMode] = useState<'signin' | 'register'>('signin');
  const [regFullName, setRegFullName] = useState('');
  const [regMobile, setRegMobile] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [regDoneSession, setRegDoneSession] = useState<UserSession | null>(null);
  const [regDoneMobile, setRegDoneMobile] = useState('');
  const [regWaInfo, setRegWaInfo] = useState<WhatsAppManualVerificationPayload | null>(null);
  const [copiedWaMsg, setCopiedWaMsg] = useState(false);

  // Customer Forgot Password state
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [recoveryIdentifier, setRecoveryIdentifier] = useState('');
  const [recoveryStep, setRecoveryStep] = useState<'REQUEST' | 'VERIFY' | 'RESET'>('REQUEST');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [recoveryAuthToken, setRecoveryAuthToken] = useState('');
  const [recoveryNewPass, setRecoveryNewPass] = useState('');
  const [recoveryConfirmPass, setRecoveryConfirmPass] = useState('');
  const [showRecoveryPassword, setShowRecoveryPassword] = useState(false);
  const [recoveryNotice, setRecoveryNotice] = useState<string | null>(null);
  const [recoveryError, setRecoveryError] = useState<string | null>(null);
  const [recoveryBusy, setRecoveryBusy] = useState(false);
  const [recoveryRequiresAssisted, setRecoveryRequiresAssisted] = useState(false);
  const [loginSuccessBanner, setLoginSuccessBanner] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setChecking(true);
    setError(null);
    fetch('/api/auth/status')
      .then((res) => res.json())
      .then((data) => {
        if (!active) return;
        setOwnerConfigured(Boolean(data.ownerConfigured));
        setHasMechanics(Boolean(data.hasMechanics));
      })
      .catch(() => {
        if (!active) return;
      })
      .finally(() => {
        if (active) setChecking(false);
      });
    return () => {
      active = false;
    };
  }, [portalMode]);

  const isFirstOwnerSetup = portalMode === 'management' && !checking && !ownerConfigured;

  async function handleCustomerRegister(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      if (regPassword !== regConfirmPassword) {
        throw new Error(t.customerConfirmPasswordLabel + ' does not match.');
      }
      const res = await fetch('/api/customer/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: regFullName.trim(),
          mobile: regMobile.trim(),
          email: regEmail.trim(),
          address: regAddress.trim(),
          password: regPassword,
          confirmPassword: regConfirmPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.user) {
        throw new Error(data.error || 'Registration failed.');
      }
      const nextSession: UserSession = {
        token: data.token,
        csrfToken: data.csrfToken,
        userId: data.user.userId,
        username: data.user.username,
        fullName: data.user.fullName,
        role: 'CUSTOMER',
        customerCode: data.user.customerCode,
      };
      const code = String(data.user.customerCode || data.user.username || '').toUpperCase();
      const waPayload: WhatsAppManualVerificationPayload =
        data.whatsappVerification ||
        data.user.whatsappVerification || {
          businessNumber: '916374381183',
          message: `VERIFY ${code}`,
          whatsappUrl: `https://wa.me/916374381183?text=${encodeURIComponent(`VERIFY ${code}`)}`,
          status: 'UNVERIFIED',
        };
      setRegDoneSession(nextSession);
      setRegDoneMobile(String(data.user.phone || regMobile.trim()));
      setRegWaInfo(waPayload);
      setCopiedWaMsg(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleCopyWaMessage(msg: string) {
    try {
      await navigator.clipboard.writeText(msg);
      setCopiedWaMsg(true);
      window.setTimeout(() => setCopiedWaMsg(false), 2000);
    } catch {
      // Ignore clipboard permission errors
    }
  }

  async function handleRequestRecovery(e: FormEvent) {
    e.preventDefault();
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryNotice(null);
    setRecoveryRequiresAssisted(false);
    try {
      const res = await fetch('/api/customer/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ identifier: recoveryIdentifier.trim() }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (data.requiresAssistedReset) {
          setRecoveryRequiresAssisted(true);
        }
        throw new Error(data.error || 'Unable to request password recovery.');
      }
      setRecoveryCode('');
      setRecoveryAuthToken('');
      setRecoveryStep('VERIFY');
      setRecoveryNotice(data.message || 'Recovery code sent. Enter the 6-digit code below to verify.');
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Recovery request failed.');
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleVerifyRecoveryCode(e: FormEvent) {
    e.preventDefault();
    setRecoveryBusy(true);
    setRecoveryError(null);
    setRecoveryNotice(null);
    try {
      const cleanId = recoveryIdentifier.trim();
      const cleanCode = recoveryCode.replace(/\D/g, '').slice(0, 6);
      if (!cleanId) {
        throw new Error('Customer ID, Username, or 10-digit Mobile number is required.');
      }
      if (!/^\d{6}$/.test(cleanCode)) {
        throw new Error('Please enter the 6-digit recovery code.');
      }
      const res = await fetch('/api/customer/auth/verify-reset-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          identifier: cleanId,
          recoveryCode: cleanCode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.resetAuthToken) {
        throw new Error(data.error || 'Invalid recovery code.');
      }
      setRecoveryAuthToken(String(data.resetAuthToken));
      setRecoveryCode('');
      setRecoveryStep('RESET');
      setRecoveryNotice(data.message || 'Recovery code verified. Please set your new password.');
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setRecoveryBusy(true);
    setRecoveryError(null);
    try {
      if (recoveryNewPass.length < 6) {
        throw new Error('New password must be at least 6 characters.');
      }
      if (recoveryNewPass !== recoveryConfirmPass) {
        throw new Error('New passwords do not match.');
      }
      const res = await fetch('/api/customer/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          identifier: recoveryIdentifier.trim(),
          resetAuthToken: recoveryAuthToken,
          newPassword: recoveryNewPass,
          confirmNewPassword: recoveryConfirmPass,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Password reset failed.');
      }
      setShowForgotPassword(false);
      setUsername(recoveryIdentifier.trim());
      setPassword('');
      setError(null);
      setLoginSuccessBanner(
        data.message || 'Password reset successfully. Please sign in with your new password.'
      );
      setRecoveryNotice(null);
      setRecoveryStep('REQUEST');
      setRecoveryCode('');
      setRecoveryAuthToken('');
      setRecoveryNewPass('');
      setRecoveryConfirmPass('');
      setRecoveryRequiresAssisted(false);
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setRecoveryBusy(false);
    }
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setLoginSuccessBanner(null);
    try {
      const cleanUsername = username.replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim();
      const endpoint = isFirstOwnerSetup
        ? '/api/auth/claim-owner'
        : portalMode === 'staff'
          ? '/api/staff/login'
          : portalMode === 'mechanic'
            ? '/api/mechanic/login'
            : '/api/auth/login';
      const body = isFirstOwnerSetup
        ? { username: cleanUsername, fullName: fullName.trim() || 'Owner', phone: phone.trim(), password }
        : portalMode === 'staff'
          ? { username: cleanUsername, password }
          : portalMode === 'mechanic'
            ? { username: cleanUsername, password }
            : portalMode === 'customer'
              ? { username: cleanUsername, password, expectedRole: 'CUSTOMER' }
              : { username: cleanUsername, password, expectedRole: 'MANAGEMENT' };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text();
      if (!contentType.includes('application/json')) {
        if (res.status === 404) {
          throw new Error('Authentication API endpoint not found. Please refresh the app or contact the Owner.');
        }
        throw new Error(t.unexpectedResponse);
      }
      const data = JSON.parse(rawText) as {
        ok?: boolean;
        error?: string;
        token?: string;
        csrfToken?: string;
        user?: {
          userId: string;
          username: string;
          fullName: string;
          role: UserSession['role'];
          customerCode?: string;
          staffCode?: string;
        };
      };
      if (!res.ok || !data.ok || !data.user) {
        if (res.status === 404) {
          throw new Error(data.error || 'Authentication API endpoint not found.');
        }
        throw new Error(data.error || t.authFailed);
      }
      onAuthenticated({
        token: data.token,
        csrfToken: data.csrfToken,
        userId: data.user.userId,
        username: data.user.username,
        fullName: data.user.fullName,
        role: data.user.role,
        customerCode: data.user.customerCode,
        staffCode: data.user.staffCode,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t.unableToSignIn);
    } finally {
      setSubmitting(false);
    }
  }

  const portalBadge =
    portalMode === 'management'
      ? t.managementPortalBadge
      : portalMode === 'staff'
        ? t.staffPortalBadge
        : portalMode === 'mechanic'
          ? t.mechanicPortalBadge
          : t.customerPortalBadge;

  const heading = isFirstOwnerSetup
    ? t.firstOwnerSetupTitle
    : portalMode === 'management'
      ? t.managementPortalTitle
      : portalMode === 'staff'
        ? t.staffPortalTitle
        : portalMode === 'mechanic'
          ? t.mechanicPortalTitle
          : t.customerPortalTitle;

  const subtitle = isFirstOwnerSetup
    ? t.firstOwnerSetupSubtitle
    : portalMode === 'management'
      ? t.managementPortalSubtitle
      : portalMode === 'staff'
        ? t.staffPortalSubtitle
        : portalMode === 'mechanic'
          ? t.mechanicPortalSubtitle
          : t.customerPortalSubtitle;

  const submitLabel = submitting
    ? t.verifying
    : isFirstOwnerSetup
      ? t.firstOwnerSubmit
      : portalMode === 'management'
        ? t.managementSubmit
        : portalMode === 'staff'
          ? t.staffSubmit
          : portalMode === 'mechanic'
            ? t.mechanicSubmit
            : t.customerSubmit;

  const identifierLabel = portalMode === 'customer' ? t.customerIdLabel : t.usernameLabel;
  const identifierPlaceholder =
    portalMode === 'management'
      ? t.managementPlaceholder
      : portalMode === 'staff'
        ? t.staffPlaceholder
        : portalMode === 'mechanic'
          ? t.mechanicPlaceholder
          : t.customerPlaceholder;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex flex-col">
      <header className="border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3 -ml-3 rounded-lg flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            {t.home}
          </button>
          <div className="flex items-center gap-2.5 shrink-0">
            <span className="hidden sm:inline text-sm font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC]">
              KMS AUTO TRADERS
            </span>
            <LanguageToggle portal={portalMode} compact />
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 gap-4">
        <div className="w-full max-w-md">
          <PWAInstallBanner
            portalLabel={
              portalMode === 'mechanic'
                ? 'Mechanic App'
                : portalMode === 'customer'
                  ? 'Customer App'
                  : 'KMS Management App'
            }
          />
        </div>
        <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
          <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-zinc-800">
            <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 dark:border-zinc-700 p-1 flex items-center justify-center overflow-hidden shrink-0">
              {logoError ? (
                <div className="w-full h-full rounded-lg bg-emerald-50 flex items-center justify-center text-emerald-700">
                  <Settings className="w-6 h-6" />
                </div>
              ) : (
                <img
                  src="/src/assets/images/kms_auto_logo_1796019998166.jpg"
                  alt="KMS Auto Traders logo"
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="w-full h-full object-contain rounded-lg"
                />
              )}
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC] truncate">
                KMS AUTO TRADERS
              </div>
              <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                {portalBadge}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                portalMode === 'management'
                  ? 'bg-[#12345A]/10 dark:bg-blue-950/60'
                  : 'bg-emerald-100 dark:bg-emerald-950'
              }`}
            >
              {portalMode === 'management' ? (
                isFirstOwnerSetup ? (
                  <ShieldCheck className="w-5 h-5 text-[#12345A] dark:text-blue-400" />
                ) : (
                  <Lock className="w-5 h-5 text-[#12345A] dark:text-blue-400" />
                )
              ) : portalMode === 'mechanic' ? (
                <Wrench className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              ) : (
                <IdCard className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-extrabold">{heading}</h1>
              <p className="text-xs text-slate-500 dark:text-zinc-400">{subtitle}</p>
            </div>
          </div>

          {portalMode === 'customer' && (
            <div className="grid grid-cols-2 gap-1.5 p-1 bg-slate-100 dark:bg-zinc-950 rounded-xl border border-slate-200 dark:border-zinc-800">
              <button
                type="button"
                onClick={() => {
                  setCustomerMode('signin');
                  setError(null);
                }}
                className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  customerMode === 'signin'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <KeyRound className="w-3.5 h-3.5" />
                {t.customerSignInTab}
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerMode('register');
                  setError(null);
                }}
                className={`min-h-[38px] rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                  customerMode === 'register'
                    ? 'bg-emerald-700 text-white shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                {t.customerRegisterTab}
              </button>
            </div>
          )}

          {portalMode === 'mechanic' && !checking && !hasMechanics && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              {t.mechanicSheetNotice}
            </div>
          )}

          {portalMode === 'customer' && customerMode === 'register' && regDoneSession && regWaInfo ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 space-y-2">
                <div className="flex items-center gap-2 text-emerald-800 dark:text-emerald-300 font-extrabold text-sm">
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                  <span>Registration Complete</span>
                </div>
                <div className="grid grid-cols-2 gap-2 text-xs pt-1">
                  <div>
                    <div className="text-slate-500 dark:text-zinc-400">Customer ID</div>
                    <div className="font-mono font-extrabold text-slate-900 dark:text-zinc-100">
                      {regDoneSession.customerCode}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-zinc-400">Status</div>
                    <div className="inline-flex items-center gap-1 font-bold text-amber-700 dark:text-amber-300">
                      <AlertCircle className="w-3.5 h-3.5" />
                      {t.customerPendingVerification}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-zinc-400">Name</div>
                    <div className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                      {regDoneSession.fullName}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500 dark:text-zinc-400">Mobile</div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                      +91 {regDoneMobile}
                    </div>
                  </div>
                </div>
              </div>

              <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 space-y-3">
                <div className="flex items-center gap-2 text-xs font-extrabold text-slate-900 dark:text-zinc-100">
                  <MessageCircle className="w-4 h-4 text-emerald-600" />
                  <span>{t.customerManualWaTitle}</span>
                </div>
                <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                  {t.customerManualWaDesc}
                </p>
                <div className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-700">
                  <code className="text-sm font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tracking-wide">
                    {regWaInfo.message}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyWaMessage(regWaInfo.message)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                  >
                    {copiedWaMsg ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                        {t.customerCopied}
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5" />
                        {t.customerCopyMessage}
                      </>
                    )}
                  </button>
                </div>

                <a
                  href={regWaInfo.whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full min-h-[48px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
                >
                  <MessageCircle className="w-4 h-4" />
                  {t.customerVerifyViaWhatsApp}
                </a>

                <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg p-2.5 leading-relaxed">
                  {t.customerManualWaNoAutoNotice}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onAuthenticated(regDoneSession)}
                className="w-full min-h-[46px] rounded-xl bg-[#12345A] hover:bg-[#0D2847] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {t.customerContinueToPortal}
              </button>
            </div>
          ) : portalMode === 'customer' && customerMode === 'register' ? (
            <form onSubmit={handleCustomerRegister} className="space-y-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  {t.customerFullNameLabel} <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  value={regFullName}
                  onChange={(e) => setRegFullName(e.target.value)}
                  placeholder={t.customerFullNamePlaceholder}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  {t.customerMobileLabel} <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-xs font-bold font-mono text-slate-500">
                    +91
                  </span>
                  <input
                    type="tel"
                    required
                    inputMode="numeric"
                    maxLength={14}
                    value={regMobile}
                    onChange={(e) => setRegMobile(e.target.value)}
                    placeholder={t.customerMobilePlaceholder}
                    className="w-full min-h-[44px] pl-12 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    {t.customerEmailOptional}
                  </label>
                  <input
                    type="email"
                    value={regEmail}
                    onChange={(e) => setRegEmail(e.target.value)}
                    placeholder="name@example.com"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    {t.customerAddressOptional}
                  </label>
                  <input
                    type="text"
                    value={regAddress}
                    onChange={(e) => setRegAddress(e.target.value)}
                    placeholder="Town / Area"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  {t.customerPasswordLabel} <span className="text-red-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={6}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder="Min 6 characters"
                    className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  {t.customerConfirmPasswordLabel} <span className="text-red-500">*</span>
                </label>
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={regConfirmPassword}
                  onChange={(e) => setRegConfirmPassword(e.target.value)}
                  placeholder="Re-enter password"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitting ? t.customerRegistering : t.customerRegisterBtn}
              </button>

              <div className="text-center text-xs text-slate-500 dark:text-zinc-400">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => {
                    setCustomerMode('signin');
                    setError(null);
                  }}
                  className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                >
                  {t.customerSignInTab}
                </button>
              </div>
            </form>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                  {identifierLabel}
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={identifierPlaceholder}
                  className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600 font-mono"
                />
              </div>

              {isFirstOwnerSetup && (
                <>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                      {t.ownerFullName}
                    </label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Karthik M"
                      className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                      {t.mobileOptional}
                    </label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                </>
              )}

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300">
                    {t.passwordLabel}
                  </label>
                  {portalMode === 'customer' && (
                    <button
                      type="button"
                      onClick={() => {
                        setRecoveryIdentifier(username.trim());
                        setRecoveryError(null);
                        setRecoveryNotice(null);
                        setRecoveryCode('');
                        setRecoveryAuthToken('');
                        setRecoveryNewPass('');
                        setRecoveryConfirmPass('');
                        setRecoveryStep('REQUEST');
                        setRecoveryRequiresAssisted(false);
                        setShowForgotPassword(true);
                      }}
                      className="text-xs text-emerald-700 dark:text-emerald-400 hover:underline font-semibold cursor-pointer"
                    >
                      {t.customerForgotPassword}
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    type={showPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    autoComplete="current-password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={t.passwordPlaceholder}
                    className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    aria-label={showPassword ? t.hidePassword : t.showPassword}
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {loginSuccessBanner && (
                <div
                  role="status"
                  className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300 flex items-start gap-2"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{loginSuccessBanner}</span>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
                >
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={submitting || checking}
                className={`w-full min-h-[48px] rounded-xl disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                  portalMode === 'management'
                    ? 'bg-[#12345A] hover:bg-[#0D2847]'
                    : 'bg-emerald-700 hover:bg-emerald-800'
                }`}
              >
                {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
                {submitLabel}
              </button>

              {portalMode === 'customer' && (
                <div className="text-center text-xs text-slate-500 dark:text-zinc-400 pt-1">
                  New Customer?{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setCustomerMode('register');
                      setError(null);
                    }}
                    className="text-emerald-700 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                  >
                    {t.customerRegisterTab}
                  </button>
                </div>
              )}
            </form>
          )}

          {/* Secure Forgot Password Modal */}
          {showForgotPassword && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4">
              <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 shadow-2xl space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    <h2 className="text-base font-extrabold">{t.customerResetPasswordTitle}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForgotPassword(false);
                      setRecoveryError(null);
                      setRecoveryNotice(null);
                      setRecoveryCode('');
                      setRecoveryAuthToken('');
                      setRecoveryNewPass('');
                      setRecoveryConfirmPass('');
                      setRecoveryStep('REQUEST');
                      setRecoveryRequiresAssisted(false);
                    }}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                {recoveryNotice && (
                  <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs text-emerald-800 dark:text-emerald-300">
                    {recoveryNotice}
                  </div>
                )}

                {recoveryError && (
                  <div
                    role="alert"
                    className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300"
                  >
                    {recoveryError}
                  </div>
                )}

                {recoveryRequiresAssisted && (
                  <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 leading-relaxed space-y-1.5">
                    <p className="font-semibold">
                      Store-Assisted Recovery Available
                    </p>
                    <p>
                      Visit the KMS Auto Traders counter or contact Owner support with your Customer ID/Mobile to receive a 6-digit recovery code. Any existing store-provided code remains valid.
                    </p>
                  </div>
                )}

                {recoveryStep === 'REQUEST' ? (
                  <form onSubmit={handleRequestRecovery} className="space-y-4">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                        {t.customerIdLabel}
                      </label>
                      <input
                        type="text"
                        required
                        value={recoveryIdentifier}
                        onChange={(e) => setRecoveryIdentifier(e.target.value)}
                        placeholder="e.g. KMS-C-1001 or 9876543210"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <button
                      type="submit"
                      disabled={recoveryBusy}
                      className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      {recoveryBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                      Check Verification &amp; Request Code
                    </button>

                    <div className="pt-1 border-t border-slate-100 dark:border-zinc-800 text-center">
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryError(null);
                          setRecoveryNotice(null);
                          setRecoveryRequiresAssisted(false);
                          setRecoveryCode('');
                          setRecoveryAuthToken('');
                          setRecoveryStep('VERIFY');
                        }}
                        className="text-xs font-bold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                      >
                        I already have a store-provided recovery code →
                      </button>
                    </div>
                  </form>
                ) : recoveryStep === 'VERIFY' ? (
                  <form onSubmit={handleVerifyRecoveryCode} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        {t.customerIdLabel}
                      </label>
                      <input
                        type="text"
                        required
                        value={recoveryIdentifier}
                        onChange={(e) => setRecoveryIdentifier(e.target.value)}
                        placeholder="e.g. KMS-C-1001 or 9876543210"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        {t.customerRecoveryCodeLabel} (6 Digits)
                      </label>
                      <input
                        type="text"
                        required
                        maxLength={6}
                        pattern="\d{6}"
                        inputMode="numeric"
                        autoFocus
                        value={recoveryCode}
                        onChange={(e) => setRecoveryCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                        placeholder="Enter 6-digit code"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-base font-mono tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryError(null);
                          setRecoveryStep('REQUEST');
                        }}
                        className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Back
                      </button>
                      <button
                        type="submit"
                        disabled={recoveryBusy}
                        className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {recoveryBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        {recoveryBusy ? 'Verifying...' : 'Verify Recovery Code'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleResetPassword} className="space-y-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        New Password
                      </label>
                      <div className="relative">
                        <input
                          type={showRecoveryPassword ? 'text' : 'password'}
                          required
                          minLength={6}
                          autoFocus
                          value={recoveryNewPass}
                          onChange={(e) => setRecoveryNewPass(e.target.value)}
                          placeholder="Min 6 characters"
                          className="w-full min-h-[44px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                        />
                        <button
                          type="button"
                          onClick={() => setShowRecoveryPassword((prev) => !prev)}
                          aria-label={showRecoveryPassword ? t.hidePassword : t.showPassword}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {showRecoveryPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                        Confirm New Password
                      </label>
                      <input
                        type={showRecoveryPassword ? 'text' : 'password'}
                        required
                        minLength={6}
                        value={recoveryConfirmPass}
                        onChange={(e) => setRecoveryConfirmPass(e.target.value)}
                        placeholder="Re-enter new password"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                      />
                    </div>

                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setRecoveryError(null);
                          setRecoveryNotice(null);
                          setRecoveryAuthToken('');
                          setRecoveryNewPass('');
                          setRecoveryConfirmPass('');
                          setRecoveryStep('REQUEST');
                        }}
                        className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={recoveryBusy}
                        className="flex-1 min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {recoveryBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                        {recoveryBusy ? t.customerResetting : t.customerResetPasswordBtn}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
