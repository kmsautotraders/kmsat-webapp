import { AlertTriangle, ArrowLeft, CheckCircle2, Loader2, MailX } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

interface UnsubscribePageProps {
  token: string;
  onBackHome: () => void;
}

type UnsubState =
  | { kind: 'loading' }
  | { kind: 'confirm'; maskedEmail: string }
  | { kind: 'submitting'; maskedEmail: string }
  | { kind: 'success'; alreadyUnsubscribed: boolean; maskedEmail: string; unsubscribeDate?: string | null; message: string }
  | { kind: 'error'; status: 'INVALID' | 'EXPIRED' | 'ERROR'; message: string };

function formatDateTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function UnsubscribePage({ token, onBackHome }: UnsubscribePageProps) {
  const [state, setState] = useState<UnsubState>({ kind: 'loading' });

  useEffect(() => {
    const cleaned = (token || '').trim();
    if (!cleaned) {
      setState({
        kind: 'error',
        status: 'INVALID',
        message: 'No unsubscribe token was provided. Please use the unsubscribe link from your email.',
      });
      return;
    }

    let active = true;
    fetch(`/api/public/leads/unsubscribe?token=${encodeURIComponent(cleaned)}&preview=1`, {
      cache: 'no-store',
    })
      .then(async (res) => {
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          status?: string;
          alreadyUnsubscribed?: boolean;
          maskedEmail?: string;
          unsubscribeDate?: string | null;
          error?: string;
        };
        if (!active) return;

        if (!res.ok || !data.ok) {
          setState({
            kind: 'error',
            status: data.status === 'EXPIRED' ? 'EXPIRED' : 'INVALID',
            message: data.error || 'This unsubscribe link is invalid or has expired.',
          });
          return;
        }

        if (data.alreadyUnsubscribed) {
          setState({
            kind: 'success',
            alreadyUnsubscribed: true,
            maskedEmail: data.maskedEmail || 'your email',
            unsubscribeDate: data.unsubscribeDate || null,
            message: 'You are already unsubscribed from KMS Auto Traders marketing emails.',
          });
          return;
        }

        setState({
          kind: 'confirm',
          maskedEmail: data.maskedEmail || 'your email',
        });
      })
      .catch(() => {
        if (!active) return;
        setState({
          kind: 'error',
          status: 'ERROR',
          message: 'Unable to verify your unsubscribe link right now. Please try again later.',
        });
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleConfirmUnsubscribe = useCallback(async () => {
    if (state.kind !== 'confirm') return;
    const maskedEmail = state.maskedEmail;
    setState({ kind: 'submitting', maskedEmail });

    try {
      const res = await fetch('/api/public/leads/unsubscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: string;
        alreadyUnsubscribed?: boolean;
        maskedEmail?: string;
        unsubscribeDate?: string | null;
        message?: string;
        error?: string;
      };

      if (!res.ok || !data.ok) {
        setState({
          kind: 'error',
          status: data.status === 'EXPIRED' ? 'EXPIRED' : 'INVALID',
          message: data.error || 'Could not complete your unsubscribe request.',
        });
        return;
      }

      setState({
        kind: 'success',
        alreadyUnsubscribed: Boolean(data.alreadyUnsubscribed),
        maskedEmail: data.maskedEmail || maskedEmail,
        unsubscribeDate: data.unsubscribeDate || null,
        message:
          data.message ||
          'You have been unsubscribed from KMS Auto Traders marketing emails.',
      });
    } catch {
      setState({
        kind: 'error',
        status: 'ERROR',
        message: 'Network error while processing your unsubscribe request. Please try again.',
      });
    }
  }, [state, token]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex items-center justify-center p-4">
      <div className="max-w-md w-full bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-lg p-6 sm:p-8 space-y-5 text-center">
        <div className="text-xs font-extrabold tracking-widest text-emerald-700 dark:text-emerald-400 uppercase">
          KMS Auto Traders
        </div>

        {state.kind === 'loading' && (
          <div className="py-6 flex flex-col items-center gap-3 text-slate-500 dark:text-zinc-400">
            <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
            <p className="text-sm font-medium">Verifying your unsubscribe link...</p>
          </div>
        )}

        {(state.kind === 'confirm' || state.kind === 'submitting') && (
          <div className="space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto">
              <MailX className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold">Confirm Unsubscribe</h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              Stop receiving marketing emails and spare parts update alerts for{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-white">
                {state.maskedEmail}
              </span>
              ? No login is required.
            </p>
            <button
              type="button"
              disabled={state.kind === 'submitting'}
              onClick={() => void handleConfirmUnsubscribe()}
              className="w-full min-h-[44px] rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {state.kind === 'submitting' ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  Unsubscribing...
                </>
              ) : (
                'Unsubscribe from Marketing Emails'
              )}
            </button>
          </div>
        )}

        {state.kind === 'success' && (
          <div className="space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold">
              {state.alreadyUnsubscribed ? 'Already Unsubscribed' : 'Unsubscribed Successfully'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              {state.message}
            </p>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs space-y-1">
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Account: </span>
                <span className="font-mono font-semibold">{state.maskedEmail}</span>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Status: </span>
                <span className="font-bold text-red-600 dark:text-red-400">UNSUBSCRIBED</span>
              </div>
              {state.unsubscribeDate && (
                <div>
                  <span className="text-slate-500 dark:text-zinc-400">Recorded: </span>
                  <span className="font-mono">{formatDateTime(state.unsubscribeDate)}</span>
                </div>
              )}
            </div>
          </div>
        )}

        {state.kind === 'error' && (
          <div className="space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center mx-auto">
              <AlertTriangle className="w-7 h-7" />
            </div>
            <h1 className="text-xl font-bold">
              {state.status === 'EXPIRED' ? 'Link Expired' : 'Invalid Unsubscribe Link'}
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 leading-relaxed">
              {state.message} No subscription records were modified.
            </p>
          </div>
        )}

        <div className="pt-2 border-t border-slate-100 dark:border-zinc-800">
          <button
            type="button"
            onClick={onBackHome}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to KMS Auto Traders
          </button>
        </div>
      </div>
    </div>
  );
}
