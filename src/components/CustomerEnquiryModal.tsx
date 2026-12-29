import { HelpCircle, Send, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function createEnquiryIdempotencyKey(): string {
  return `ENQ-IDEM-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

interface CustomerEnquiryModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialRequirement?: string;
}

export function CustomerEnquiryModal({ isOpen, onClose, initialRequirement }: CustomerEnquiryModalProps) {
  const [customerName, setCustomerName] = useState('');
  const [businessName, setBusinessName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [requirement, setRequirement] = useState(initialRequirement || '');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [success, setSuccess] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const submittingRef = useRef(false);
  const idempotencyKeyRef = useRef<string>(createEnquiryIdempotencyKey());
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSuccess(null);
    idempotencyKeyRef.current = createEnquiryIdempotencyKey();
    if (initialRequirement) {
      setRequirement(initialRequirement);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (closeTimerRef.current !== null) {
        window.clearTimeout(closeTimerRef.current);
        closeTimerRef.current = null;
      }
    };
  }, [isOpen, onClose, initialRequirement]);

  if (!isOpen) return null;

  const resetFormFields = () => {
    setCustomerName('');
    setBusinessName('');
    setEmail('');
    setMobile('');
    setRequirement('');
    setMessage('');
    idempotencyKeyRef.current = createEnquiryIdempotencyKey();
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    setError(null);
    const cleanName = customerName.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanMobile = mobile.trim();
    const mobileDigits = cleanMobile.replace(/\D/g, '');
    const cleanReq = requirement.trim();
    const cleanMsg = message.trim();

    if (cleanName.length < 2) {
      setError('Please enter your name (minimum 2 characters).');
      return;
    }
    if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (mobileDigits.length < 10 || mobileDigits.length > 15) {
      setError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanReq.length < 2) {
      setError('Please enter the product or spare parts details.');
      return;
    }
    if (cleanMsg.length < 3) {
      setError('Please enter your enquiry message (minimum 3 characters).');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await fetch('/api/public/enquiries', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: cleanName,
          businessName: businessName.trim(),
          email: cleanEmail,
          mobile: cleanMobile,
          requirement: cleanReq,
          message: cleanMsg,
          idempotencyKey: idempotencyKeyRef.current,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        if (res.status >= 400 && res.status < 500 && res.status !== 409) {
          // Allow user to fix bad input and re-submit cleanly with a fresh idempotency key
          idempotencyKeyRef.current = createEnquiryIdempotencyKey();
        }
        throw new Error(data.error || 'Failed to submit enquiry.');
      }
      setSuccess('Your enquiry has been saved and sent to KMS Auto Traders. Our team will contact you shortly.');
      resetFormFields();
      closeTimerRef.current = window.setTimeout(() => {
        closeTimerRef.current = null;
        onClose();
        setSuccess(null);
      }, 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Submission failed. Please try again.');
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm animate-fade-in">
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-lg w-full p-6 relative space-y-4 max-h-[90vh] overflow-y-auto">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close enquiry modal"
          className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1 rounded-lg cursor-pointer"
        >
          <X className="w-5 h-5" />
        </button>

        <div className="flex items-center gap-3 pt-1">
          <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <HelpCircle className="w-5 h-5" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              Customer Enquiry &amp; Spare Parts Request
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Submit your required spare parts or business enquiry directly to KMS Auto Traders.
            </p>
          </div>
        </div>

        {success ? (
          <div className="space-y-3">
            <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold text-center">
              {success}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => {
                  if (closeTimerRef.current !== null) {
                    window.clearTimeout(closeTimerRef.current);
                    closeTimerRef.current = null;
                  }
                  setSuccess(null);
                  onClose();
                }}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5" noValidate>
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs"
              >
                {error}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Customer Name <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={120}
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Your full name"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Business / Garage Name (Optional)
                </label>
                <input
                  type="text"
                  maxLength={160}
                  value={businessName}
                  onChange={(e) => setBusinessName(e.target.value)}
                  placeholder="Garage or shop name"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Mobile Number <span className="text-red-500">*</span>
                </label>
                <input
                  type="tel"
                  required
                  maxLength={24}
                  value={mobile}
                  onChange={(e) => setMobile(e.target.value)}
                  placeholder="10-digit mobile number"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Email Address (Optional)
                </label>
                <input
                  type="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="your.email@example.com"
                  className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Product / Spare Parts Requirement <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                maxLength={300}
                value={requirement}
                onChange={(e) => setRequirement(e.target.value)}
                placeholder="e.g. Splendor Chain Sprocket, Activa Brake Shoe"
                className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Enquiry Message <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={3}
                required
                maxLength={1500}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Specify quantity, vehicle model year, or enquiry details..."
                className="w-full p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-300 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="min-h-[42px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? 'Submitting...' : 'Submit Enquiry'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
