import { Eye, EyeOff, Loader2, Save } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { PublicHomeGroupKey, PublicHomeVisibilityConfig } from '../types';

interface PublicHomeVisibilityPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner?: (banner: { type: 'ok' | 'err'; text: string }) => void;
}

const GROUP_LABELS: Record<PublicHomeGroupKey, string> = {
  amaron_batteries: 'Amaron Batteries',
  engine_oils: 'Engine Oils',
  two_wheeler_tyres: 'Two-Wheeler Tyres',
};

export function PublicHomeVisibilityPanel({
  authHeaders,
  onBanner,
}: PublicHomeVisibilityPanelProps) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [config, setConfig] = useState<PublicHomeVisibilityConfig>({
    enabled: true,
    hiddenGroups: [],
    hiddenCategories: [],
    hiddenBrands: [],
    maxItemsPerGroup: 12,
  });
  const [groups, setGroups] = useState<Array<{ key: PublicHomeGroupKey; productCount: number }>>([]);
  const [categories, setCategories] = useState<Array<{ name: string; productCount: number }>>([]);
  const [brands, setBrands] = useState<Array<{ name: string; productCount: number }>>([]);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/owner/public-visibility', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load public visibility settings');
      }
      setConfig(data.config);
      setGroups(
        (Array.isArray(data.groups) ? data.groups : []).filter(
          (g: { key: string }) =>
            g.key === 'amaron_batteries' ||
            g.key === 'engine_oils' ||
            g.key === 'two_wheeler_tyres'
        )
      );
      setCategories(Array.isArray(data.categories) ? data.categories : []);
      setBrands(Array.isArray(data.brands) ? data.brands : []);
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load public visibility settings',
      });
    } finally {
      setLoading(false);
    }
  }, [authHeaders]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const toggleGroup = (key: PublicHomeGroupKey) => {
    setConfig((prev) => ({
      ...prev,
      hiddenGroups: prev.hiddenGroups.includes(key)
        ? prev.hiddenGroups.filter((k) => k !== key)
        : [...prev.hiddenGroups, key],
    }));
  };

  const toggleCategory = (name: string) => {
    setConfig((prev) => ({
      ...prev,
      hiddenCategories: prev.hiddenCategories.includes(name)
        ? prev.hiddenCategories.filter((c) => c !== name)
        : [...prev.hiddenCategories, name],
    }));
  };

  const toggleBrand = (name: string) => {
    setConfig((prev) => ({
      ...prev,
      hiddenBrands: prev.hiddenBrands.includes(name)
        ? prev.hiddenBrands.filter((b) => b !== name)
        : [...prev.hiddenBrands, name],
    }));
  };

  async function handleSave() {
    setSaving(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/owner/public-visibility', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...authHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify(config),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save public visibility settings');
      }
      setConfig(data.config);
      const msg = 'Public Home Page visibility settings saved.';
      setFeedback({ type: 'ok', text: msg });
      onBanner?.({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings';
      setFeedback({ type: 'err', text: msg });
      onBanner?.({ type: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold">Public Home Page Product Visibility</h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Control which active categories and brands appear on the public Home Page. Prices and exact stock counts are always hidden from public visitors.
          </p>
        </div>
        <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer select-none">
          <input
            type="checkbox"
            checked={config.enabled}
            onChange={(e) => setConfig((prev) => ({ ...prev, enabled: e.target.checked }))}
            className="w-4 h-4 accent-emerald-700"
          />
          Show Section on Home Page
        </label>
      </div>

      {loading ? (
        <div className="py-6 text-xs text-slate-500 flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          Loading active categories and brands...
        </div>
      ) : (
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-zinc-300">
              Home Page Category Sections
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              {groups.map((g) => {
                const visible = !config.hiddenGroups.includes(g.key);
                return (
                  <button
                    key={g.key}
                    type="button"
                    onClick={() => toggleGroup(g.key)}
                    className={`min-h-[44px] px-3.5 py-2.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-2 cursor-pointer transition-colors ${
                      visible
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                        : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 text-slate-500 line-through'
                    }`}
                  >
                    <span className="truncate">
                      {GROUP_LABELS[g.key]} ({g.productCount})
                    </span>
                    {visible ? <Eye className="w-3.5 h-3.5 shrink-0" /> : <EyeOff className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-zinc-300">
              Active Product Categories (click to hide or show)
            </div>
            <div className="flex flex-wrap gap-2 max-h-48 overflow-y-auto p-2 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950">
              {categories.length === 0 ? (
                <span className="text-xs text-slate-500 p-1">No active categories found.</span>
              ) : (
                categories.map((cat) => {
                  const visible = !config.hiddenCategories.includes(cat.name);
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => toggleCategory(cat.name)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        visible
                          ? 'bg-white dark:bg-zinc-900 border-emerald-300 dark:border-emerald-800 text-slate-800 dark:text-zinc-100'
                          : 'bg-slate-200/70 dark:bg-zinc-800/60 border-slate-300 dark:border-zinc-700 text-slate-500 line-through'
                      }`}
                    >
                      {visible ? (
                        <Eye className="w-3 h-3 text-emerald-700 dark:text-emerald-400" />
                      ) : (
                        <EyeOff className="w-3 h-3 text-slate-400" />
                      )}
                      {cat.name} ({cat.productCount})
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-xs font-bold text-slate-700 dark:text-zinc-300">
              Active Brands
            </div>
            {brands.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                No Brand values are currently set on active products. Once you populate the Brand field on products, brand visibility toggles will appear here automatically.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {brands.map((brand) => {
                  const visible = !config.hiddenBrands.includes(brand.name);
                  return (
                    <button
                      key={brand.name}
                      type="button"
                      onClick={() => toggleBrand(brand.name)}
                      className={`px-3 py-1.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors ${
                        visible
                          ? 'bg-white dark:bg-zinc-900 border-blue-300 dark:border-blue-800 text-slate-800 dark:text-zinc-100'
                          : 'bg-slate-200/70 dark:bg-zinc-800/60 border-slate-300 dark:border-zinc-700 text-slate-500 line-through'
                      }`}
                    >
                      {visible ? <Eye className="w-3 h-3 text-blue-700" /> : <EyeOff className="w-3 h-3 text-slate-400" />}
                      {brand.name} ({brand.productCount})
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-slate-100 dark:border-zinc-800">
            <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-zinc-300">
              Max items per section:
              <input
                type="number"
                min={1}
                max={48}
                value={config.maxItemsPerGroup}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    maxItemsPerGroup: Math.min(48, Math.max(1, Number(e.target.value) || 12)),
                  }))
                }
                className="w-20 min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              />
            </label>
            <button
              type="button"
              onClick={() => void handleSave()}
              disabled={saving}
              className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? 'Saving...' : 'Save Public Visibility'}
            </button>
          </div>

          {feedback && (
            <div
              role="status"
              className={`p-3 rounded-xl border text-xs font-semibold ${
                feedback.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              {feedback.text}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
