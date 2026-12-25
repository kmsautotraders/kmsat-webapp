import type { ReactNode } from 'react';

export interface FilterPanelProps {
  children: ReactNode;
  className?: string;
}

export function FilterPanel({ children, className = '' }: FilterPanelProps) {
  return (
    <div
      className={`bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-3.5 sm:p-4 shadow-xs flex flex-wrap items-center justify-between gap-3 ${className}`}
    >
      {children}
    </div>
  );
}
