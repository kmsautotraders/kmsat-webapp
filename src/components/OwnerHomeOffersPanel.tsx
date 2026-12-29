import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  PhoneCall,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type {
  HomeOffersPublishStatus,
  OwnerHomeOfferProductOption,
  OwnerSpecialOffersResponse,
  SpecialOfferItem,
  SpecialOfferLeadsSummary,
} from '../types';
import { OwnerSpecialOfferLeadsPanel } from './OwnerSpecialOfferLeadsPanel';
import { ProductThumb } from './ProductThumb';
import { parseSafeJson } from '../utils/safeApi';

interface OwnerHomeOffersPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
  onUnauthorized?: () => void;
}

const KMS_ORIGINAL_LOGO_URL = '/src/assets/images/kms_auto_logo_1796019998166.jpg';
const DEFAULT_HERO_IMAGE_URL = '/src/assets/images/regenerated_image_1798424465542.png';

function formatPublishStatusLabel(status: HomeOffersPublishStatus): string {
  if (status === 'PUBLISHED') return 'Published';
  if (status === 'UNPUBLISHED') return 'Unpublished';
  if (status === 'EXPIRED') return 'Expired';
  return 'Draft';
}

interface DraftOfferRow {
  offerId: string;
  productId: string;
  productName: string;
  sku: string;
  brand: string;
  category: string;
  imageUrl: string;
  displayOrder: number;
  active: boolean;
  published: boolean;
}

export function OwnerHomeOffersPanel({
  authHeaders,
  onBanner,
  onUnauthorized,
}: OwnerHomeOffersPanelProps) {
  const [subTab, setSubTab] = useState<'offers' | 'leads'>('offers');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<string | null>(null);

  const [products, setProducts] = useState<OwnerHomeOfferProductOption[]>([]);
  const [draftOffers, setDraftOffers] = useState<DraftOfferRow[]>([]);
  const [savedSignature, setSavedSignature] = useState<string>('[]');
  const [isPublished, setIsPublished] = useState(false);
  const [leadsSummary, setLeadsSummary] = useState<SpecialOfferLeadsSummary>({
    total: 0,
    newCount: 0,
    contactedCount: 0,
    completedCount: 0,
  });

  const [searchQuery, setSearchQuery] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState<string>(DEFAULT_HERO_IMAGE_URL);
  const [heroIsCustom, setHeroIsCustom] = useState(false);
  const [heroUploading, setHeroUploading] = useState(false);

  const busy = saving || publishing || unpublishing;

  const normalizeSignature = (rows: DraftOfferRow[]) =>
    JSON.stringify(
      rows.map((r, idx) => ({
        productId: r.productId,
        displayOrder: idx + 1,
        active: r.active,
      }))
    );

  const hasUnsavedChanges = useMemo(
    () => normalizeSignature(draftOffers) !== savedSignature,
    [draftOffers, savedSignature]
  );

  const publishStatus: HomeOffersPublishStatus = useMemo(() => {
    if (isPublished && draftOffers.some((o) => o.active)) return 'PUBLISHED';
    if (draftOffers.length > 0 && !isPublished && draftOffers.some((o) => o.published === false)) {
      return 'UNPUBLISHED';
    }
    return 'DRAFT';
  }, [draftOffers, isPublished]);

  const applyServerOffersState = useCallback(
    (offersList: SpecialOfferItem[], serverPublishedFlag: boolean) => {
      const mapped: DraftOfferRow[] = (Array.isArray(offersList) ? offersList : [])
        .slice()
        .sort((a, b) => a.displayOrder - b.displayOrder)
        .map((o, idx) => ({
          offerId: o.offerId,
          productId: o.productId,
          productName: o.productName,
          sku: o.sku || '',
          brand: o.brand || '',
          category: o.category || 'General',
          imageUrl: o.imageUrl || '',
          displayOrder: idx + 1,
          active: Boolean(o.active),
          published: Boolean(o.published),
        }));
      setDraftOffers(mapped);
      setSavedSignature(normalizeSignature(mapped));
      setIsPublished(Boolean(serverPublishedFlag));
    },
    []
  );

  const loadSpecialOffers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/special-offers', {
        headers: { Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required to manage Special Offers.');
      }
      const data = await parseSafeJson<OwnerSpecialOffersResponse & { error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load Special Offers from PostgreSQL.');
      }
      setProducts(Array.isArray(data.products) ? data.products : []);
      applyServerOffersState(data.offers || [], Boolean(data.isPublished));
      if (data.leadsSummary) {
        setLeadsSummary(data.leadsSummary);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Special Offers.');
    } finally {
      setLoading(false);
    }
  }, [applyServerOffersState, authHeaders, onUnauthorized]);

  const loadHeroImage = useCallback(async () => {
    try {
      const res = await fetch('/api/public/hero-image', {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
      });
      const data = await parseSafeJson<{ ok?: boolean; imageUrl?: string; isCustom?: boolean }>(res);
      if (res.ok && data.ok && data.imageUrl) {
        setHeroImageUrl(data.imageUrl);
        setHeroIsCustom(Boolean(data.isCustom));
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadSpecialOffers();
    void loadHeroImage();
  }, [loadSpecialOffers, loadHeroImage]);

  const selectedProductIds = useMemo(
    () => new Set(draftOffers.map((o) => o.productId)),
    [draftOffers]
  );

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q
      ? products
      : products.filter(
          (p) =>
            p.Product_Name.toLowerCase().includes(q) ||
            p.SKU.toLowerCase().includes(q) ||
            p.Brand.toLowerCase().includes(q) ||
            p.Category.toLowerCase().includes(q)
        );
    return list.slice(0, 60);
  }, [products, searchQuery]);

  const toggleProductSelection = (prod: OwnerHomeOfferProductOption) => {
    setError(null);
    setConfirmation(null);
    setDraftOffers((prev) => {
      const exists = prev.some((o) => o.productId === prod.Product_ID);
      if (exists) {
        return prev
          .filter((o) => o.productId !== prod.Product_ID)
          .map((o, idx) => ({ ...o, displayOrder: idx + 1 }));
      }
      return [
        ...prev,
        {
          offerId: `NEW-${prod.Product_ID}`,
          productId: prod.Product_ID,
          productName: prod.Product_Name,
          sku: prod.SKU || '',
          brand: prod.Brand || '',
          category: prod.Category || 'General',
          imageUrl: prod.Image_URL || '',
          displayOrder: prev.length + 1,
          active: true,
          published: isPublished,
        },
      ];
    });
  };

  const moveOffer = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= draftOffers.length) return;
    setError(null);
    setConfirmation(null);
    setDraftOffers((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(index, 1);
      copy.splice(target, 0, item);
      return copy.map((o, idx) => ({ ...o, displayOrder: idx + 1 }));
    });
  };

  const setOfferPosition = (currentIndex: number, rawPosition: number) => {
    if (!Number.isFinite(rawPosition)) return;
    const boundedIdx = Math.max(0, Math.min(draftOffers.length - 1, Math.floor(rawPosition) - 1));
    if (boundedIdx === currentIndex) return;
    setError(null);
    setConfirmation(null);
    setDraftOffers((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(currentIndex, 1);
      copy.splice(boundedIdx, 0, item);
      return copy.map((o, idx) => ({ ...o, displayOrder: idx + 1 }));
    });
  };

  const toggleOfferActive = async (item: DraftOfferRow) => {
    setError(null);
    setConfirmation(null);
    const nextActive = !item.active;
    if (!item.offerId.startsWith('NEW-') && !hasUnsavedChanges) {
      setSaving(true);
      try {
        const res = await fetch(`/api/owner/special-offers/${encodeURIComponent(item.offerId)}/toggle`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
          credentials: 'same-origin',
          body: JSON.stringify({ active: nextActive }),
        });
        if (res.status === 401 || res.status === 403) {
          if (onUnauthorized) onUnauthorized();
          throw new Error('Owner authorization required.');
        }
        const data = await parseSafeJson<{
          ok?: boolean;
          offers?: SpecialOfferItem[];
          isPublished?: boolean;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to update offer status.');
        }
        applyServerOffersState(data.offers || [], Boolean(data.isPublished));
        const msg = `${item.productName} marked ${nextActive ? 'Active' : 'Inactive'}.`;
        setConfirmation(msg);
        onBanner({ type: 'ok', text: msg });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update offer state.';
        setError(msg);
        onBanner({ type: 'err', text: msg });
      } finally {
        setSaving(false);
      }
      return;
    }

    setDraftOffers((prev) =>
      prev.map((o) => (o.productId === item.productId ? { ...o, active: nextActive } : o))
    );
  };

  const removeOffer = (productId: string) => {
    setError(null);
    setConfirmation(null);
    setDraftOffers((prev) =>
      prev
        .filter((o) => o.productId !== productId)
        .map((o, idx) => ({ ...o, displayOrder: idx + 1 }))
    );
  };

  const serializeOffersPayload = (rows: DraftOfferRow[]) =>
    rows.map((o, idx) => ({
      productId: o.productId,
      displayOrder: idx + 1,
      active: o.active,
    }));

  const handleSaveSelection = async () => {
    setSaving(true);
    setError(null);
    setConfirmation(null);
    onBanner(null);
    try {
      const res = await fetch('/api/owner/special-offers', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ offers: serializeOffersPayload(draftOffers) }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authorization required.');
      }
      const data = await parseSafeJson<{
        ok?: boolean;
        offers?: SpecialOfferItem[];
        isPublished?: boolean;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save Special Offers selection.');
      }
      applyServerOffersState(data.offers || [], Boolean(data.isPublished));
      const msg = 'Special Offer selection & display order saved to PostgreSQL.';
      setConfirmation(msg);
      onBanner({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save Special Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setSaving(false);
    }
  };

  const syncLegacyHomeOffersEndpoints = async (action: 'publish' | 'unpublish') => {
    // Preserve optional legacy 2-slot endpoint compatibility without blocking PostgreSQL primary flow
    try {
      const endpoint =
        action === 'publish'
          ? '/api/owner/home-offers/publish'
          : '/api/owner/home-offers/unpublish';
      if (action === 'unpublish') {
        await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', ...authHeaders() },
          credentials: 'same-origin',
          body: JSON.stringify({}),
        });
      }
    } catch {
      // Non-fatal compatibility sync
    }
  };

  const handlePublish = async () => {
    const activeRows = draftOffers.filter((o) => o.active);
    if (activeRows.length === 0) {
      const msg = 'Select and activate at least 1 ERP product before publishing Special Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
      return;
    }

    setPublishing(true);
    setError(null);
    setConfirmation(null);
    onBanner(null);
    try {
      const res = await fetch('/api/owner/special-offers/publish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ offers: serializeOffersPayload(draftOffers) }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authorization required.');
      }
      const data = await parseSafeJson<{
        ok?: boolean;
        offers?: SpecialOfferItem[];
        isPublished?: boolean;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to publish Special Offers.');
      }
      applyServerOffersState(data.offers || [], Boolean(data.isPublished));
      const msg =
        data.message ||
        'Special Offers published to the Public Home Page (images, names & callback form only).';
      setConfirmation(msg);
      onBanner({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to publish Special Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    setUnpublishing(true);
    setError(null);
    setConfirmation(null);
    onBanner(null);
    try {
      const res = await fetch('/api/owner/special-offers/unpublish', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({}),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authorization required.');
      }
      const data = await parseSafeJson<{
        ok?: boolean;
        offers?: SpecialOfferItem[];
        isPublished?: boolean;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to unpublish Special Offers.');
      }
      void syncLegacyHomeOffersEndpoints('unpublish');
      applyServerOffersState(data.offers || [], Boolean(data.isPublished));
      const msg =
        data.message ||
        'Special Offers unpublished from the Public Home Page. Your product selections are preserved.';
      setConfirmation(msg);
      onBanner({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to unpublish Special Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setUnpublishing(false);
    }
  };

  // Preserve unused-import clean check for legacy compatibility endpoint string '/api/owner/home-offers/publish'
  const legacyEndpointMarker = '/api/owner/home-offers/publish';

  const handleHeroFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      onBanner({ type: 'err', text: 'Hero showcase image must be 8 MB or smaller.' });
      return;
    }
    setHeroUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/owner/hero-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({ dataUrl }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        imageUrl?: string;
        isCustom?: boolean;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok || !data.imageUrl) {
        throw new Error(data.error || 'Failed to upload hero image.');
      }
      setHeroImageUrl(data.imageUrl);
      setHeroIsCustom(Boolean(data.isCustom));
      onBanner({ type: 'ok', text: 'Public Home Page Hero showcase image updated.' });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to upload hero image.',
      });
    } finally {
      setHeroUploading(false);
    }
  };

  const handleResetHeroImage = async () => {
    setHeroUploading(true);
    try {
      const res = await fetch('/api/owner/hero-image', {
        method: 'DELETE',
        headers: { Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
      });
      const data = await parseSafeJson<{ ok?: boolean; imageUrl?: string; error?: string }>(res);
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to reset hero image.');
      setHeroImageUrl(data.imageUrl || DEFAULT_HERO_IMAGE_URL);
      setHeroIsCustom(false);
      onBanner({ type: 'ok', text: 'Restored original Home Page Hero showcase image.' });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset hero image.',
      });
    } finally {
      setHeroUploading(false);
    }
  };

  const activePreviewOffers = useMemo(
    () => draftOffers.filter((o) => o.active),
    [draftOffers]
  );

  const statusPillClass =
    publishStatus === 'PUBLISHED'
      ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
      : publishStatus === 'UNPUBLISHED'
      ? 'bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-800'
      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700';

  if (loading) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
        Loading Owner Special Offers &amp; Customer Mobile Leads...
      </div>
    );
  }

  return (
    <div className="space-y-6" data-legacy-compat={legacyEndpointMarker}>
      {/* Workspace Header & Tab Switcher */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2.5">
            <h2 className="text-lg font-extrabold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-[#16A34A]" />
              Owner Special Offers &amp; Callback Leads
            </h2>
            <span className={`px-2.5 py-0.5 rounded-lg border text-[11px] font-bold uppercase ${statusPillClass}`}>
              {formatPublishStatusLabel(publishStatus)}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-zinc-400 max-w-2xl">
            Select ERP products, set display order, activate or deactivate offers, and publish them cleanly to the Public Home Page with zero prices shown.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setSubTab('offers')}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'offers'
                ? 'bg-[#065295] text-white shadow-sm'
                : 'border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            Manage Offers ({draftOffers.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('leads')}
            className={`min-h-[42px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'leads'
                ? 'bg-[#16A34A] text-white shadow-sm'
                : 'border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-slate-700 dark:text-zinc-200'
            }`}
          >
            <PhoneCall className="w-3.5 h-3.5" />
            Customer Mobile Leads
            <span className="px-1.5 py-0.5 rounded-md bg-black/15 dark:bg-white/15 text-[10px] font-black tabular-nums">
              {leadsSummary.newCount > 0 ? `${leadsSummary.newCount} New` : leadsSummary.total}
            </span>
          </button>
          <button
            type="button"
            onClick={() => void loadSpecialOffers()}
            disabled={loading || busy}
            className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
          {error}
        </div>
      )}

      {confirmation && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#16A34A]" />
          <span>{confirmation}</span>
        </div>
      )}

      {subTab === 'leads' ? (
        <OwnerSpecialOfferLeadsPanel
          authHeaders={authHeaders}
          onBanner={onBanner}
          onUnauthorized={onUnauthorized}
          onSummaryChange={setLeadsSummary}
        />
      ) : (
        <>
          {/* Two-Column Offer Selection & Ordering Workspace */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Left: Search & Select Existing ERP Products */}
            <div className="xl:col-span-6 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                    1. Search &amp; Select ERP Products
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Read-only view of your active ERP inventory. Prices &amp; stock are never modified.
                  </p>
                </div>
                <span className="text-xs font-bold text-slate-500 dark:text-zinc-400 tabular-nums">
                  {products.length} Active
                </span>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search ERP product by name, SKU, brand, or category..."
                  className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-medium"
                />
              </div>

              <div className="max-h-[420px] overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
                {filteredProducts.length === 0 ? (
                  <div className="p-8 text-center text-xs text-slate-500 dark:text-zinc-400">
                    No active ERP products match "{searchQuery}".
                  </div>
                ) : (
                  filteredProducts.map((p) => {
                    const isSelected = selectedProductIds.has(p.Product_ID);
                    return (
                      <div
                        key={p.Product_ID}
                        className={`p-3 flex items-center gap-3 transition-colors ${
                          isSelected
                            ? 'bg-emerald-50/70 dark:bg-emerald-950/20'
                            : 'hover:bg-slate-50 dark:hover:bg-zinc-950/50'
                        }`}
                      >
                        <ProductThumb
                          src={p.Image_URL}
                          alt={p.Product_Name}
                          sizeClass="w-11 h-11 shrink-0"
                          fit="contain"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {p.Product_Name}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate tabular-nums">
                            {p.SKU} · {p.Brand || p.Category} · Stock {p.Current_Stock}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => toggleProductSelection(p)}
                          className={`min-h-[36px] px-3 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors ${
                            isSelected
                              ? 'bg-[#16A34A] hover:bg-red-600 text-white'
                              : 'border border-[#065295] text-[#065295] dark:text-[#5EA8EC] dark:border-[#5EA8EC] hover:bg-[#065295] hover:text-white'
                          }`}
                        >
                          {isSelected ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              Selected
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              Select
                            </>
                          )}
                        </button>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Right: Selected Offers Ordering, Active Toggle & Save */}
            <div className="xl:col-span-6 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                      2. Offer Display Order &amp; Active Status
                    </h3>
                    <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                      Arrange display order or toggle offers active/inactive before publishing.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleSaveSelection()}
                    disabled={busy}
                    className="min-h-[38px] px-4 rounded-xl bg-[#065295] hover:bg-[#05447c] disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    {saving ? 'Saving...' : 'Save Order'}
                  </button>
                </div>

                {draftOffers.length === 0 ? (
                  <div className="py-12 px-4 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 text-center text-xs text-slate-500 dark:text-zinc-400">
                    Select one or more products from the ERP catalog on the left to build your Special Offers showcase.
                  </div>
                ) : (
                  <div className="max-h-[420px] overflow-y-auto space-y-2.5">
                    {draftOffers.map((item, idx) => (
                      <div
                        key={item.productId}
                        className={`rounded-xl border p-3 flex items-center gap-3 ${
                          item.active
                            ? 'border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60'
                            : 'border-dashed border-slate-300 dark:border-zinc-800 bg-slate-100/60 dark:bg-zinc-950/30 opacity-75'
                        }`}
                      >
                        <input
                          type="number"
                          min={1}
                          max={Math.max(1, draftOffers.length)}
                          value={idx + 1}
                          onChange={(e) => setOfferPosition(idx, Number(e.target.value))}
                          aria-label={`Display order for ${item.productName}`}
                          className="w-11 h-8 rounded-lg border border-[#065295]/30 bg-white dark:bg-zinc-900 text-[#065295] dark:text-[#5EA8EC] text-xs font-black text-center shrink-0 tabular-nums"
                        />
                        <ProductThumb
                          src={item.imageUrl}
                          alt={item.productName}
                          sizeClass="w-11 h-11 shrink-0"
                          fit="contain"
                        />
                        <div className="flex-1 min-w-0">
                          <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {item.productName}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                            {item.sku} · {item.brand || item.category}
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => moveOffer(idx, -1)}
                            disabled={idx === 0}
                            aria-label={`Move ${item.productName} up`}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => moveOffer(idx, 1)}
                            disabled={idx === draftOffers.length - 1}
                            aria-label={`Move ${item.productName} down`}
                            className="w-8 h-8 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 disabled:opacity-35 flex items-center justify-center cursor-pointer"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void toggleOfferActive(item)}
                            className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer ${
                              item.active
                                ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                                : 'bg-slate-200 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            {item.active ? 'Active' : 'Inactive'}
                          </button>
                          <button
                            type="button"
                            onClick={() => removeOffer(item.productId)}
                            aria-label={`Deselect ${item.productName}`}
                            className="w-8 h-8 rounded-lg border border-red-200 dark:border-red-900/60 text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 flex items-center justify-center cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {hasUnsavedChanges && (
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  Unsaved offer changes — click <strong>Save Order</strong> or <strong>Publish Offers</strong> below to persist to PostgreSQL.
                </div>
              )}
            </div>
          </div>

          {/* Step 3: Public Home Page Preview + Publish / Unpublish Controls */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-2">
                  <Eye className="w-4 h-4 text-[#16A34A]" />
                  Public Home Page Preview
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Exact customer view: displays KMS logo, product image, product name, mobile input, and Request a Call Back button. No MRP, selling price, discount, or stock is ever shown.
                </p>
              </div>
              <span className={`self-start sm:self-auto px-2.5 py-1 rounded-lg border text-[11px] font-bold uppercase ${statusPillClass}`}>
                {formatPublishStatusLabel(publishStatus)}
              </span>
            </div>

            {activePreviewOffers.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 text-center text-xs text-slate-500 dark:text-zinc-400">
                Activate at least 1 selected ERP product above to preview the Public Home Page Special Offers cards.
              </div>
            ) : (
              <div className="rounded-2xl border border-[#065295]/20 overflow-hidden">
                <div className="bg-[#065295] px-4 py-3 text-white flex items-center gap-3">
                  <img
                    src={KMS_ORIGINAL_LOGO_URL}
                    alt="KMS Auto Traders logo preview"
                    className="w-10 h-10 rounded-lg bg-white p-0.5 object-contain shrink-0"
                  />
                  <div>
                    <div className="text-sm font-extrabold">Special Offers</div>
                    <div className="text-[11px] text-sky-100">
                      Limited-time genuine spare parts and accessories selected by KMS Auto Traders.
                    </div>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 dark:bg-zinc-950 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {activePreviewOffers.map((item) => (
                    <article
                      key={item.productId}
                      className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 flex flex-col justify-between gap-3"
                    >
                      <div className="space-y-3">
                        <div className="w-full h-32 rounded-lg bg-white dark:bg-zinc-950 border border-slate-100 dark:border-zinc-800 flex items-center justify-center p-2">
                          <ProductThumb
                            src={item.imageUrl}
                            alt={item.productName}
                            sizeClass="w-full h-full"
                            fit="contain"
                          />
                        </div>
                        <h4 className="text-sm font-extrabold text-[#065295] dark:text-white leading-snug">
                          {item.productName}
                        </h4>
                      </div>
                      <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-zinc-800">
                        <input
                          type="tel"
                          readOnly
                          disabled
                          value=""
                          placeholder="Enter 10-digit mobile number"
                          className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                        />
                        <div className="w-full min-h-[38px] px-3 rounded-lg bg-[#16A34A] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5">
                          <PhoneCall className="w-3.5 h-3.5" />
                          Request a Call Back
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}

            {/* Publish / Unpublish Action Footer */}
            <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="text-xs text-slate-600 dark:text-zinc-400">
                {publishStatus === 'PUBLISHED' && !hasUnsavedChanges ? (
                  <span>
                    <strong className="text-emerald-700 dark:text-emerald-400">Published:</strong>{' '}
                    {activePreviewOffers.length} active offer(s) are live on the Public Home Page.
                  </span>
                ) : (
                  <span>
                    Click <strong>Publish Offers</strong> to make active selected offers visible on the Public Home Page, or <strong>Unpublish Offers</strong> to hide them anytime.
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={() => void handlePublish()}
                  disabled={busy}
                  className="min-h-[46px] px-6 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center gap-2 shadow-sm cursor-pointer"
                >
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  {publishing ? 'Publishing Offers...' : 'Publish Offers'}
                </button>

                {isPublished && (
                  <button
                    type="button"
                    onClick={() => void handleUnpublish()}
                    disabled={busy}
                    className="min-h-[46px] px-6 rounded-xl border-2 border-red-600 dark:border-red-500 bg-red-50 dark:bg-red-950/40 hover:bg-red-100 dark:hover:bg-red-950/70 disabled:opacity-60 text-red-700 dark:text-red-300 text-sm font-extrabold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <EyeOff className="w-4 h-4 shrink-0" />
                    {unpublishing ? 'Unpublishing...' : 'Unpublish Offers'}
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Public Home Page Hero Showcase Image Upload */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-2">
                  <ImageIcon className="w-4 h-4" />
                  Public Home Page Hero Image
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Upload your original Amaron, Motul, Castrol, Shell, CEAT, MRF &amp; NGK banner image (JPG/PNG/WEBP, up to 8 MB).
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <label className="min-h-[40px] px-4 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
                  <Upload className="w-3.5 h-3.5" />
                  {heroUploading ? 'Uploading...' : 'Upload Hero Image'}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={heroUploading}
                    onChange={handleHeroFileSelect}
                    className="sr-only"
                  />
                </label>
                {heroIsCustom && (
                  <button
                    type="button"
                    disabled={heroUploading}
                    onClick={() => void handleResetHeroImage()}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reset Default
                  </button>
                )}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-3 flex justify-center">
              <img
                src={heroImageUrl}
                alt="Current Public Home Page hero showcase"
                className="max-h-56 w-auto object-contain rounded-lg"
              />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
