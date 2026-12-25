import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import type { ReactNode } from 'react';

export type StatusTone = 'success' | 'warning' | 'error' | 'info' | 'neutral';

export interface StatusBadgeProps {
  label: string;
  tone?: StatusTone;
  icon?: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<StatusTone, string> = {
  success:
    'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900',
  warning:
    'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900',
  error:
    'bg-red-50 text-red-700 border-red-200 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900',
  info:
    'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900',
  neutral:
    'bg-slate-100 text-slate-700 border-slate-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700',
};

function DefaultToneIcon({ tone }: { tone: StatusTone }) {
  if (tone === 'success') return <CheckCircle2 className="w-3 h-3 shrink-0" aria-hidden="true" />;
  if (tone === 'warning') return <AlertTriangle className="w-3 h-3 shrink-0" aria-hidden="true" />;
  if (tone === 'error') return <XCircle className="w-3 h-3 shrink-0" aria-hidden="true" />;
  if (tone === 'info') return <Info className="w-3 h-3 shrink-0" aria-hidden="true" />;
  return null;
}

export function StatusBadge({
  label,
  tone = 'neutral',
  icon,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border text-[11px] font-semibold leading-tight whitespace-nowrap ${TONE_CLASSES[tone]} ${className}`}
    >
      {icon ?? <DefaultToneIcon tone={tone} />}
      <span>{label}</span>
    </span>
  );
}
