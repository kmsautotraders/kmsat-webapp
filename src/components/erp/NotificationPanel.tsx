import { AlertTriangle, Bell, CheckCircle2, CreditCard, Inbox, KeyRound, UserPlus, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

export interface NotificationItem {
  id: string;
  title: string;
  detail: string;
  tone: 'info' | 'warning' | 'error' | 'success';
  actionLabel?: string;
  onAction?: () => void;
}

export interface NotificationPanelProps {
  items: NotificationItem[];
}

export function NotificationPanel({ items }: NotificationPanelProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    function onDocClick(e: MouseEvent) {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const count = items.length;

  function renderIcon(item: NotificationItem) {
    if (item.id.includes('customer')) return <UserPlus className="w-4 h-4 shrink-0" />;
    if (item.id.includes('order')) return <Inbox className="w-4 h-4 shrink-0" />;
    if (item.id.includes('credit')) return <CreditCard className="w-4 h-4 shrink-0" />;
    if (item.id.includes('sheets')) return <KeyRound className="w-4 h-4 shrink-0" />;
    if (item.tone === 'success') return <CheckCircle2 className="w-4 h-4 shrink-0" />;
    return <AlertTriangle className="w-4 h-4 shrink-0" />;
  }

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={`Notifications (${count})`}
        aria-expanded={open}
        className="relative min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-600 dark:text-zinc-300 cursor-pointer transition-colors"
        title="Notifications"
      >
        <Bell className="w-4 h-4" />
        {count > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-600 text-white text-[10px] font-bold font-mono tabular-nums flex items-center justify-center">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="ERP Notifications"
          className="fixed sm:absolute right-3 sm:right-0 top-16 sm:top-full sm:mt-2 w-[calc(100vw-24px)] sm:w-88 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl z-50 overflow-hidden"
        >
          <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-extrabold text-[#1E293B] dark:text-white uppercase tracking-wider">
                Operational Alerts ({count})
              </h3>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close notifications"
              className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800">
            {count === 0 ? (
              <div className="p-6 text-center space-y-1.5">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                <div className="text-xs font-bold text-[#1E293B] dark:text-white">All clear</div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  No pending operational alerts right now.
                </p>
              </div>
            ) : (
              items.map((item) => {
                const iconStyle =
                  item.tone === 'error'
                    ? 'bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400'
                    : item.tone === 'warning'
                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400'
                      : item.tone === 'success'
                        ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                        : 'bg-blue-50 text-[#2563EB] dark:bg-blue-950/40 dark:text-blue-400';

                return (
                  <div key={item.id} className="p-3.5 flex items-start gap-3">
                    <span
                      className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${iconStyle}`}
                    >
                      {renderIcon(item)}
                    </span>
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="text-xs font-bold text-[#1E293B] dark:text-white">
                        {item.title}
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                        {item.detail}
                      </p>
                      {item.onAction && (
                        <button
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            item.onAction?.();
                          }}
                          className="text-[11px] font-bold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                        >
                          {item.actionLabel || 'Open'} →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}
    </div>
  );
}
