import { Mail, ShieldCheck, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function EmailLeadPopup() {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleDismiss = useCallback(() => {
    setIsOpen(false);
    try {
      localStorage.setItem('kms_lead_popup_dismissed', 'true');
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    let dismissed = false;
    let submitted = false;
    try {
      dismissed = localStorage.getItem('kms_lead_popup_dismissed') === 'true';
      submitted = localStorage.getItem('kms_lead_popup_submitted') === 'true';
    } catch {
      return;
    }
    if (dismissed || submitted) return;

    let triggered = false;
    const openOnce = () => {
      if (triggered) return;
      triggered = true;
      setIsOpen(true);
    };

    const timer = window.setTimeout(openOnce, 10000);

    const handleMouseLeave = (e: MouseEvent) => {
      if (e.clientY <= 10) {
        openOnce();
        document.removeEventListener('mouseleave', handleMouseLeave);
      }
    };
    document.addEventListener('mouseleave', handleMouseLeave);

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('mouseleave', handleMouseLeave);
    };
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleDismiss();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, handleDismiss]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanName = name.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobile.trim();

    if (cleanName.length < 2) {
      setErrorMsg('Please enter your name.');
      return;
    }
    if (!EMAIL_RE.test(cleanEmail)) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (cleanMobile && cleanMobile.replace(/\D/g, '').length < 7) {
      setErrorMsg('Please enter a valid mobile number or leave it blank.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/public/leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: cleanName,
          email: cleanEmail,
          mobile: cleanMobile,
          marketingConsent: consent,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to submit details.');
      }
      if (data.duplicate) {
        setSuccessMsg(
          data.message ||
            'This email address is already registered. Existing preferences were preserved and can only be updated by the subscriber through a verified link.'
        );
      } else {
        setSuccessMsg(
          data.message ||
            (consent
              ? 'Thank you! You are subscribed to spare parts updates from KMS Auto Traders.'
              : 'Thank you! Your contact details have been saved without marketing emails.')
        );
      }
      try {
        localStorage.setItem('kms_lead_popup_submitted', 'true');
      } catch {
        // Ignore storage errors
      }
      window.setTimeout(() => {
        setIsOpen(false);
      }, 4500);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="kms-lead-popup-title"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-md w-full p-6 relative space-y-5">
        <button
          type="button"
          onClick={handleDismiss}
          aria-label="Close popup"
          className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1 rounded-lg cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="space-y-2 text-center pt-2">
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <Mail className="w-6 h-6" />
          </div>
          <h3 id="kms-lead-popup-title" className="text-lg font-bold text-slate-900 dark:text-white">
            Get Spare Parts Updates from KMS AUTO TRADERS
          </h3>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Receive updates on new two-wheeler spare parts arrivals, stock alerts, and trade offers.
          </p>
        </div>

        {successMsg ? (
          <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold text-center">
            {successMsg}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {errorMsg && (
              <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs">
                {errorMsg}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Email Address <span className="text-red-500">*</span>
              </label>
              <input
                type="email"
                required
                maxLength={160}
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="your.email@example.com"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Mobile Number (Optional)
              </label>
              <input
                type="tel"
                maxLength={24}
                value={mobile}
                onChange={(e) => setMobile(e.target.value)}
                placeholder="10-digit mobile number"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-start gap-2 pt-1">
              <input
                type="checkbox"
                id="marketingConsent"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
              />
              <label htmlFor="marketingConsent" className="text-[11px] text-slate-600 dark:text-zinc-400 leading-snug cursor-pointer">
                I agree to receive marketing emails and spare parts price alerts from KMS Auto Traders. You can opt out at any time.
              </label>
            </div>

            <div className="flex items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={handleDismiss}
                className="flex-1 min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Maybe Later
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                {submitting ? 'Submitting...' : 'Submit'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
