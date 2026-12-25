import { ArrowLeft, Eye, EyeOff, Loader2, Lock, Settings, ShieldCheck, Wrench } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { UserSession } from '../types';
import { PWAInstallBanner, PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  expectedRole: 'MECHANIC' | 'STAFF' | 'OWNER';
  initialUsername?: string;
  onBack: () => void;
  onAuthenticated: (session: UserSession) => void;
}

export function LoginView({
  expectedRole,
  initialUsername = '',
  onBack,
  onAuthenticated,
}: LoginViewProps) {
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

  useEffect(() => {
    let active = true;
    setChecking(true);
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
  }, [expectedRole]);

  const isFirstOwnerSetup = expectedRole === 'OWNER' && !checking && !ownerConfigured;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const cleanUsername = username.replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim();
      const endpoint = isFirstOwnerSetup
        ? '/api/auth/claim-owner'
        : expectedRole === 'MECHANIC'
          ? '/api/mechanic/login'
          : '/api/auth/login';
      const body = isFirstOwnerSetup
        ? { username: cleanUsername, fullName: fullName.trim() || 'Owner', phone: phone.trim(), password }
        : expectedRole === 'MECHANIC'
          ? { username: cleanUsername, password }
          : { username: cleanUsername, password, expectedRole };

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(body),
      });
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const rawText = await res.text();
      if (!contentType.includes('application/json')) {
        throw new Error('Authentication server returned an unexpected response. Please try again.');
      }
      const data = JSON.parse(rawText) as {
        ok?: boolean;
        error?: string;
        token?: string;
        csrfToken?: string;
        user?: { userId: string; username: string; fullName: string; role: 'OWNER' | 'STAFF' | 'MECHANIC' | 'CUSTOMER' };
      };
      if (!res.ok || !data.ok || !data.user) {
        throw new Error(data.error || 'Authentication failed');
      }
      onAuthenticated({
        token: data.token,
        csrfToken: data.csrfToken,
        userId: data.user.userId,
        username: data.user.username,
        fullName: data.user.fullName,
        role: data.user.role,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex flex-col">
      <header className="border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
        <div className="max-w-3xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3 -ml-3 rounded-lg flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Home
          </button>
          <div className="flex items-center gap-2.5">
            <span className="text-sm font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC]">
              KMS AUTO TRADERS
            </span>
            <PWAInstallButton compact />
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col items-center justify-center p-4 sm:p-6 gap-4">
        <div className="w-full max-w-md">
          <PWAInstallBanner portalLabel={expectedRole === 'MECHANIC' ? 'Mechanic App' : 'Owner App'} />
        </div>
        <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-6 sm:p-8 space-y-6 shadow-sm">
          {expectedRole === 'OWNER' && (
            <div className="flex items-center gap-3.5 pb-4 border-b border-slate-100 dark:border-zinc-800">
              <div className="w-14 h-14 rounded-xl bg-white border border-slate-200 dark:border-zinc-700 p-1 flex items-center justify-center overflow-hidden shrink-0">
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
                  Private Owner Portal
                </div>
              </div>
            </div>
          )}

          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950 flex items-center justify-center shrink-0">
              {expectedRole === 'OWNER' ? (
                isFirstOwnerSetup ? (
                  <ShieldCheck className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                ) : (
                  <Lock className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                )
              ) : (
                <Wrench className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              )}
            </div>
            <div>
              <h1 className="text-xl font-extrabold">
                {isFirstOwnerSetup
                  ? 'First-Time Owner Setup'
                  : expectedRole === 'OWNER'
                    ? 'Private Owner Login'
                    : expectedRole === 'STAFF'
                      ? 'Staff Login'
                      : 'Mechanic Login'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                {isFirstOwnerSetup
                  ? 'Claim and secure your business Owner account'
                  : expectedRole === 'OWNER'
                    ? 'Sign in with your Owner username or 10-digit mobile'
                    : expectedRole === 'STAFF'
                      ? 'Sign in with your active USERS sheet Staff account'
                      : 'Access special mechanic trade rates'}
              </p>
            </div>
          </div>

          {expectedRole === 'MECHANIC' && !checking && !hasMechanics && (
            <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-800 dark:text-amber-300 leading-relaxed">
              Sign in with your active Google Sheets USERS Mechanic username or 10-digit mobile number and password (not your Google Account password).
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                {expectedRole === 'OWNER' ? 'Owner Username or 10-digit Mobile No.' : 'Username or 10-digit Mobile No.'}
              </label>
              <input
                type="text"
                required
                minLength={3}
                autoComplete="username"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder={
                  expectedRole === 'OWNER'
                    ? 'Enter owner username or 10-digit mobile'
                    : expectedRole === 'STAFF'
                      ? 'e.g. staff_user or 9876543210'
                      : 'e.g. suresh_mech or 9876500001'
                }
                className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            {isFirstOwnerSetup && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                    Owner Full Name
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
                    Mobile Number (Optional)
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
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                Password
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={4}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter password"
                  className="w-full min-h-[46px] pl-3.5 pr-11 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-800 dark:text-zinc-400 dark:hover:text-zinc-200 cursor-pointer"
                >
                  {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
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
              disabled={submitting || checking}
              className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              {submitting && <Loader2 className="w-4 h-4 animate-spin" />}
              {submitting
                ? 'Verifying credentials...'
                : isFirstOwnerSetup
                  ? 'Create Owner Account & Enter'
                  : expectedRole === 'OWNER'
                    ? 'Sign In to Owner Dashboard'
                    : 'Sign In'}
            </button>
          </form>
        </div>
      </main>
    </div>
  );
}
