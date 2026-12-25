import type { LucideIcon } from 'lucide-react';

export type KPITone = 'default' | 'primary' | 'success' | 'warning' | 'error';

export interface KPIStatCardProps {
  label: string;
  value: string;
  subtitle?: string;
  icon?: LucideIcon;
  tone?: KPITone;
  onClick?: () => void;
}

const VALUE_TONE_CLASSES: Record<KPITone, string> = {
  default: 'text-[#1E293B] dark:text-white',
  primary: 'text-[#12345A] dark:text-blue-300',
  success: 'text-emerald-700 dark:text-emerald-400',
  warning: 'text-amber-700 dark:text-amber-400',
  error: 'text-red-600 dark:text-red-400',
};

const ICON_WRAPPER_CLASSES: Record<KPITone, string> = {
  default: 'bg-slate-100 text-slate-600 dark:bg-zinc-800 dark:text-zinc-300',
  primary: 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/50 dark:text-blue-400',
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-400',
  warning: 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-400',
  error: 'bg-red-50 text-red-600 dark:bg-red-950/50 dark:text-red-400',
};

export function KPIStatCard({
  label,
  value,
  subtitle,
  icon: Icon,
  tone = 'default',
  onClick,
}: KPIStatCardProps) {
  const baseClass =
    'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs text-left transition-colors';
  const interactiveClass = onClick
    ? 'hover:border-[#2563EB]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] cursor-pointer w-full'
    : '';

  const content = (
    <>
      <div className="flex items-start justify-between gap-2.5">
        <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400 leading-snug">
          {label}
        </span>
        {Icon && (
          <span
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${ICON_WRAPPER_CLASSES[tone]}`}
            aria-hidden="true"
          >
            <Icon className="w-4 h-4" />
          </span>
        )}
      </div>
      <div
        className={`mt-2 text-xl sm:text-2xl font-extrabold font-mono tabular-nums tracking-tight ${VALUE_TONE_CLASSES[tone]}`}
      >
        {value}
      </div>
      {subtitle && (
        <div className="mt-1 text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate">
          {subtitle}
        </div>
      )}
    </>
  );

  if (onClick) {
    return (
      <button type="button" onClick={onClick} className={`${baseClass} ${interactiveClass}`}>
        {content}
      </button>
    );
  }

  return <div className={baseClass}>{content}</div>;
}
