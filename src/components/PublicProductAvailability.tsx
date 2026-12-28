import {
  AlertTriangle,
  BatteryCharging,
  CheckCircle2,
  CircleDot,
  Droplets,
  MessageSquare,
  Search,
  XCircle,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  PublicAvailabilityProduct,
  PublicHomeAvailabilityGroup,
  PublicHomeAvailabilityResponse,
  PublicHomeGroupKey,
} from '../types';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { ProductThumb } from './ProductThumb';

interface PublicProductAvailabilityProps {
  onEnquireClick: () => void;
}

const GROUP_ICONS: Record<PublicHomeGroupKey, typeof BatteryCharging> = {
  amaron_batteries: BatteryCharging,
  engine_oils: Droplets,
  two_wheeler_tyres: CircleDot,
};

export function PublicProductAvailability({ onEnquireClick }: PublicProductAvailabilityProps) {
  const { lang } = usePortalLanguage('home');
  const t = PORTAL_TEXT[lang];

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [enabled, setEnabled] = useState(true);
  const [groups, setGroups] = useState<PublicHomeAvailabilityGroup[]>([]);
  const [products, setProducts] = useState<PublicAvailabilityProduct[]>([]);
  const [selectedGroup, setSelectedGroup] = useState<'all' | PublicHomeGroupKey>('all');
  const [query, setQuery] = useState('');

  const groupLabel = (key: PublicHomeGroupKey): string => {
    if (key === 'amaron_batteries') return t.groupAmaronBatteries;
    if (key === 'engine_oils') return t.groupEngineOils;
    return t.groupTwoWheelerTyres;
  };

  const statusBadge = (status: PublicAvailabilityProduct['availabilityStatus']) => {
    if (status === 'In Stock') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900 text-[11px] font-bold">
          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
          {t.statusInStock}
        </span>
      );
    }
    if (status === 'Low Stock') {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-900 text-[11px] font-bold">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
          {t.statusLowStock}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900 text-[11px] font-bold">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        {t.statusOutOfStock}
      </span>
    );
  };

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(false);
      try {
        const params = new URLSearchParams();
        if (selectedGroup !== 'all') params.set('group', selectedGroup);
        if (query.trim()) params.set('q', query.trim());
        const res = await fetch(`/api/public/home-availability?${params.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error('Failed');
        const data = (await res.json()) as PublicHomeAvailabilityResponse;
        if (!active) return;
        setEnabled(data.enabled !== false);
        const allowedKeys = new Set<PublicHomeGroupKey>([
          'amaron_batteries',
          'engine_oils',
          'two_wheeler_tyres',
        ]);
        setGroups(
          (Array.isArray(data.groups) ? data.groups : []).filter((g) => allowedKeys.has(g.key))
        );
        setProducts(
          (Array.isArray(data.products) ? data.products : []).filter((p) =>
            allowedKeys.has(p.displayGroup)
          )
        );
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;
        if (active) setError(true);
      } finally {
        if (active) setLoading(false);
      }
    }, 180);

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [selectedGroup, query]);

  if (!enabled || (!loading && !error && groups.length === 0)) {
    return null;
  }

  const visibleSections = groups
    .filter((g) => selectedGroup === 'all' || g.key === selectedGroup)
    .map((g) => ({
      group: g,
      items: products.filter((p) => p.displayGroup === g.key),
    }))
    .filter((sec) => sec.items.length > 0);

  return (
    <section
      aria-labelledby="public-availability-heading"
      className="max-w-6xl w-full mx-auto px-4 sm:px-6 pb-14 space-y-6"
    >
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 sm:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h2
              id="public-availability-heading"
              className="text-xl sm:text-2xl font-extrabold tracking-tight text-[#065295] dark:text-[#5EA8EC]"
            >
              {t.availabilityHeading}
            </h2>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-zinc-400 mt-1">
              {t.availabilitySub}
            </p>
          </div>
          <div className="relative w-full md:w-80">
            <Search
              className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={t.availabilitySearchPlaceholder}
              aria-label={t.availabilitySearchPlaceholder}
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>
        </div>

        {/* Public Home Page displays ONLY: Amaron Batteries, Engine Oils, Two-Wheeler Tyres */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {groups.map((g) => {
            const Icon = GROUP_ICONS[g.key];
            const isSelected = selectedGroup === g.key;
            return (
              <button
                key={g.key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setSelectedGroup((prev) => (prev === g.key ? 'all' : g.key))}
                className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer flex items-start gap-2.5 ${
                  isSelected
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-800 hover:border-emerald-600'
                }`}
              >
                <Icon
                  className={`w-4 h-4 mt-0.5 shrink-0 ${
                    isSelected ? 'text-emerald-100' : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                />
                <div className="min-w-0">
                  <div className="text-xs font-extrabold truncate">{groupLabel(g.key)}</div>
                  <div
                    className={`text-[11px] mt-0.5 ${
                      isSelected ? 'text-emerald-100' : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    {g.productCount} {t.availabilityItemsSuffix}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {/* Product Availability Sections — strictly NO price, SKU, ID, or exact stock count shown */}
        {loading ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-zinc-400">
            {t.availabilityLoading}
          </div>
        ) : error ? (
          <div className="py-10 text-center text-sm text-red-600 dark:text-red-400">
            {t.availabilityError}
          </div>
        ) : visibleSections.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-zinc-400">
            {t.availabilityEmpty}
          </div>
        ) : (
          <div className="space-y-8">
            {visibleSections.map(({ group, items }) => {
              const Icon = GROUP_ICONS[group.key];
              return (
                <div key={group.key} className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-zinc-800">
                    <div className="flex items-center gap-2">
                      <Icon className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <h3 className="text-sm sm:text-base font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                        {groupLabel(group.key)}
                      </h3>
                    </div>
                    <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                      {group.productCount} {t.availabilityItemsSuffix}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                    {items.map((item, idx) => (
                      <article
                        key={`${item.displayGroup}-${item.productName}-${idx}`}
                        className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-4 flex flex-col gap-3"
                      >
                        <ProductThumb
                          src={item.imageUrl}
                          alt={item.productName}
                          sizeClass="w-full h-36"
                          fit="contain"
                        />
                        <div className="flex-1 space-y-1.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            <span className="truncate">{item.category}</span>
                            {item.brand && (
                              <>
                                <span>·</span>
                                <span className="text-[#065295] dark:text-[#5EA8EC] truncate">
                                  {t.availabilityBrandLabel}: {item.brand}
                                </span>
                              </>
                            )}
                          </div>
                          <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-snug line-clamp-2">
                            {item.productName}
                          </h4>
                        </div>
                        <div className="pt-2 border-t border-slate-200/70 dark:border-zinc-800 flex items-center justify-between gap-2">
                          {statusBadge(item.availabilityStatus)}
                          <button
                            type="button"
                            onClick={onEnquireClick}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer shrink-0"
                          >
                            <MessageSquare className="w-3.5 h-3.5" />
                            {t.availabilityEnquireBtn}
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
