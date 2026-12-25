import { Loader2 } from 'lucide-react';

export interface LoadingStateProps {
  label?: string;
  rows?: number;
}

export function LoadingState({ label = 'Loading module data...', rows = 4 }: LoadingStateProps) {
  return (
    <div className="space-y-4" aria-busy="true" aria-label={label}>
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs flex items-center gap-3 text-sm font-semibold text-slate-600 dark:text-zinc-300">
        <Loader2 className="w-4 h-4 animate-spin text-[#2563EB] shrink-0" />
        <span>{label}</span>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        {Array.from({ length: rows }).map((_, i) => (
          <div
            key={i}
            className="h-24 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
          />
        ))}
      </div>
    </div>
  );
}
