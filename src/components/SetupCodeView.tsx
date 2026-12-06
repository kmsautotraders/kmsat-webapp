import { ArrowLeft, Check, Copy, Database, FileCode2, Smartphone } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { CodeBundleFile } from '../types';

interface SetupCodeViewProps {
  isOwnerAuthenticated?: boolean;
  onBack: () => void;
}

export function SetupCodeView({ isOwnerAuthenticated = false, onBack }: SetupCodeViewProps) {
  const [files, setFiles] = useState<CodeBundleFile[]>([]);
  const [selectedId, setSelectedId] = useState('apps-script');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOwnerAuthenticated) {
      setAuthError('Owner authentication is required to view backend and Android source files.');
      setLoading(false);
      return;
    }
    setAuthError(null);
    setLoading(true);
    fetch('/api/code-bundle', {
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((r) => r.json())
      .then((data) => {
        if (data.ok && Array.isArray(data.files)) {
          setFiles(data.files);
          if (data.files.length > 0) setSelectedId(data.files[0].id);
        } else {
          setAuthError(data.error || 'Owner authentication required.');
        }
      })
      .catch(() => {
        setAuthError('Unable to load source code bundle.');
      })
      .finally(() => setLoading(false));
  }, [isOwnerAuthenticated]);

  const activeFile = files.find((f) => f.id === selectedId) || files[0];

  async function copyContent(file: CodeBundleFile) {
    await navigator.clipboard.writeText(file.content);
    setCopiedId(file.id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3 -ml-3 rounded-lg flex items-center gap-2 text-sm font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Home
          </button>
          <h1 className="text-sm sm:text-base font-extrabold truncate">
            Kotlin Android Source, Google Sheets &amp; APK Guide
          </h1>
          <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap shrink-0">
            ₹0 Free Stack
          </span>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Free Limits & Architecture Summary */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
              <Database className="w-4 h-4" />
              Google Sheets (7 Sheets)
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              Free up to 10M cells. Keep your Sheet Private—never share publicly. Apps Script runs as you and validates all roles on the server.
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
              <FileCode2 className="w-4 h-4" />
              Apps Script Quotas (₹0/mo)
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              Free personal Gmail quota: 20,000 URL calls/day, 30 concurrent calls, 6 min/run. Zero monthly subscription required.
            </p>
          </div>
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-1.5">
            <div className="flex items-center gap-2 text-sm font-bold text-emerald-700 dark:text-emerald-400">
              <Smartphone className="w-4 h-4" />
              Android Kotlin APK
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
              Open <span className="font-mono">/android-kotlin</span> in Android Studio, set <span className="font-mono">APPS_SCRIPT_URL</span> in <span className="font-mono">local.properties</span>, and run Build APK(s) to install on your phone for free.
            </p>
          </div>
        </div>

        {/* Code Explorer */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden grid grid-cols-1 lg:grid-cols-12">
          <aside className="lg:col-span-4 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-zinc-800 p-3 space-y-1 max-h-[600px] overflow-y-auto">
            <div className="px-2 py-1.5 text-xs font-bold text-slate-500 dark:text-zinc-400">
              Project Source Files ({files.length})
            </div>
            {files.map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedId(f.id)}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-xs transition-colors cursor-pointer ${
                  selectedId === f.id
                    ? 'bg-emerald-700 text-white font-semibold'
                    : 'hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                }`}
              >
                <div className="truncate">{f.label}</div>
                <div
                  className={`text-[11px] font-mono truncate ${
                    selectedId === f.id ? 'text-emerald-100' : 'text-slate-400'
                  }`}
                >
                  {f.relPath}
                </div>
              </button>
            ))}
          </aside>

          <section className="lg:col-span-8 flex flex-col min-w-0">
            {authError ? (
              <div className="p-8 text-sm font-semibold text-amber-700 dark:text-amber-400">
                {authError}
              </div>
            ) : loading || !activeFile ? (
              <div className="p-8 text-sm text-slate-500">Loading source files...</div>
            ) : (
              <>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-bold truncate">{activeFile.label}</div>
                    <div className="text-xs font-mono text-slate-500 truncate">{activeFile.relPath}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyContent(activeFile)}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {copiedId === activeFile.id ? (
                      <>
                        <Check className="w-4 h-4" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="w-4 h-4" />
                        Copy Code
                      </>
                    )}
                  </button>
                </div>
                <pre className="p-4 text-xs font-mono overflow-auto max-h-[540px] bg-slate-950 text-slate-100 leading-relaxed">
                  <code>{activeFile.content}</code>
                </pre>
              </>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
