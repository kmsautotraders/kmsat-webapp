import { Languages } from 'lucide-react';
import type { LanguagePortal } from '../utils/i18n';
import { usePortalLanguage } from '../utils/i18n';

interface LanguageToggleProps {
  portal: LanguagePortal;
  compact?: boolean;
}

export function LanguageToggle({ portal, compact = false }: LanguageToggleProps) {
  const { lang, setLang } = usePortalLanguage(portal);

  return (
    <div
      role="group"
      aria-label="Language selector"
      className="inline-flex items-center rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 p-0.5 shrink-0"
    >
      {!compact && <Languages className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-1 shrink-0" aria-hidden="true" />}
      <button
        type="button"
        onClick={() => setLang('en')}
        aria-pressed={lang === 'en'}
        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
          lang === 'en'
            ? 'bg-[#065295] text-white'
            : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLang('ta')}
        aria-pressed={lang === 'ta'}
        className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
          lang === 'ta'
            ? 'bg-[#065295] text-white'
            : 'text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
        }`}
      >
        தமிழ்
      </button>
    </div>
  );
}
