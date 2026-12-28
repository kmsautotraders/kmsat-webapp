import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Eye,
  EyeOff,
  Image as ImageIcon,
  MessageSquare,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Tag,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type ChangeEvent } from 'react';
import type {
  HomeOffersConfig,
  HomeOffersPublishStatus,
  HomeOfferSlotItem,
  OwnerHomeOfferProductOption,
  OwnerHomeOffersResponse,
} from '../types';
import { ProductThumb } from './ProductThumb';

interface OwnerHomeOffersPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
  onUnauthorized?: () => void;
}

const DEFAULT_CONFIG: HomeOffersConfig = {
  enabled: false,
  publishStatus: 'DRAFT',
  offers: [
    {
      slot: 1,
      productId: '',
      active: true,
      offerTitle: '',
      offerDescription: '',
      offerBadge: 'Special Offer',
      offerPrice: null,
      discountText: '',
      startDate: '',
      expiryDate: '',
    },
    {
      slot: 2,
      productId: '',
      active: true,
      offerTitle: '',
      offerDescription: '',
      offerBadge: 'Special Offer',
      offerPrice: null,
      discountText: '',
      startDate: '',
      expiryDate: '',
    },
  ],
};

function getTodayIstFallback(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function formatPublishStatusLabel(status: HomeOffersPublishStatus): string {
  if (status === 'PUBLISHED') return 'Published';
  if (status === 'UNPUBLISHED') return 'Unpublished';
  if (status === 'EXPIRED') return 'Expired';
  return 'Draft';
}

export function OwnerHomeOffersPanel({
  authHeaders,
  onBanner,
  onUnauthorized,
}: OwnerHomeOffersPanelProps) {
  const [loading, setLoading] = useState(true);
  const [savingDraft, setSavingDraft] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionConfirmation, setActionConfirmation] = useState<string | null>(null);
  const [todayIst, setTodayIst] = useState<string>(getTodayIstFallback);
  const [config, setConfig] = useState<HomeOffersConfig>(DEFAULT_CONFIG);
  const [savedSnapshot, setSavedSnapshot] = useState<string>(() => JSON.stringify(DEFAULT_CONFIG.offers));
  const [products, setProducts] = useState<OwnerHomeOfferProductOption[]>([]);
  const [pickerSlot, setPickerSlot] = useState<1 | 2 | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [heroImageUrl, setHeroImageUrl] = useState<string>('/src/assets/images/regenerated_image_1798424465542.png');
  const [heroIsCustom, setHeroIsCustom] = useState(false);
  const [heroUploading, setHeroUploading] = useState(false);

  const busy = savingDraft || publishing || unpublishing;
  const persistedStatus: HomeOffersPublishStatus =
    config.publishStatus || (config.enabled ? 'PUBLISHED' : 'DRAFT');
  const hasUnsavedChanges = useMemo(
    () => JSON.stringify(config.offers) !== savedSnapshot,
    [config.offers, savedSnapshot]
  );

  const loadOffers = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/home-offers', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required to manage Home Page Offers.');
      }
      const data = (await res.json()) as OwnerHomeOffersResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load Home Page Offers configuration.');
      }
      const loadedConfig: HomeOffersConfig = {
        ...DEFAULT_CONFIG,
        ...(data.config || {}),
        publishStatus: data.status || data.config?.publishStatus || 'DRAFT',
      };
      setConfig(loadedConfig);
      setSavedSnapshot(JSON.stringify(loadedConfig.offers));
      setProducts(Array.isArray(data.products) ? data.products : []);
      if (data.todayIst) setTodayIst(data.todayIst);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load offers.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onUnauthorized]);

  const loadHeroImage = useCallback(async () => {
    try {
      const res = await fetch('/api/public/hero-image', { cache: 'no-store' });
      const data = (await res.json()) as { ok?: boolean; imageUrl?: string; isCustom?: boolean };
      if (res.ok && data.ok && data.imageUrl) {
        setHeroImageUrl(data.imageUrl);
        setHeroIsCustom(Boolean(data.isCustom));
      }
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadOffers();
    void loadHeroImage();
  }, [loadOffers, loadHeroImage]);

  const productsById = useMemo(() => {
    const map = new Map<string, OwnerHomeOfferProductOption>();
    for (const p of products) map.set(p.Product_ID, p);
    return map;
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = !q
      ? products
      : products.filter(
          (p) =>
            p.Product_Name.toLowerCase().includes(q) ||
            p.Brand.toLowerCase().includes(q) ||
            p.Category.toLowerCase().includes(q) ||
            p.SKU.toLowerCase().includes(q)
        );
    return list.slice(0, 60);
  }, [products, searchQuery]);

  const updateSlot = (slotNum: 1 | 2, patch: Partial<HomeOfferSlotItem>) => {
    setError(null);
    setActionConfirmation(null);
    setConfig((prev) => {
      const nextOffers = prev.offers.map((item) =>
        item.slot === slotNum ? { ...item, ...patch } : item
      ) as [HomeOfferSlotItem, HomeOfferSlotItem];
      return { ...prev, offers: nextOffers };
    });
  };

  const getSlotPreviewStatus = (slotItem: HomeOfferSlotItem): {
    isLivePublic: boolean;
    label: string;
    tone: 'emerald' | 'amber' | 'slate' | 'red';
  } => {
    const prod = slotItem.productId ? productsById.get(slotItem.productId) : undefined;
    if (!slotItem.productId || !prod) {
      return { isLivePublic: false, label: 'No product selected', tone: 'slate' };
    }
    if (slotItem.expiryDate && todayIst > slotItem.expiryDate) {
      return { isLivePublic: false, label: `Expired (${slotItem.expiryDate})`, tone: 'red' };
    }
    if (slotItem.startDate && todayIst < slotItem.startDate) {
      return { isLivePublic: false, label: `Scheduled (${slotItem.startDate})`, tone: 'amber' };
    }
    if (!slotItem.active) {
      return { isLivePublic: false, label: 'Inactive', tone: 'slate' };
    }
    if (persistedStatus === 'PUBLISHED' && config.enabled && !hasUnsavedChanges) {
      return { isLivePublic: true, label: 'Published · Live on Home Page', tone: 'emerald' };
    }
    if (persistedStatus === 'UNPUBLISHED') {
      return { isLivePublic: false, label: 'Unpublished · Hidden Publicly', tone: 'amber' };
    }
    if (persistedStatus === 'EXPIRED') {
      return { isLivePublic: false, label: 'Expired · Hidden Publicly', tone: 'red' };
    }
    return { isLivePublic: false, label: 'Draft · Not Published Yet', tone: 'slate' };
  };

  const previewOffers = useMemo(() => {
    return config.offers
      .map((slotItem) => {
        const product = slotItem.productId ? productsById.get(slotItem.productId) : undefined;
        const status = getSlotPreviewStatus(slotItem);
        return { slotItem, product, status };
      })
      .filter((entry) => Boolean(entry.product));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, productsById, todayIst, persistedStatus, hasUnsavedChanges]);

  const validateDraftLocally = (): string | null => {
    const [s1, s2] = config.offers;
    if (s1.productId && s2.productId && s1.productId === s2.productId) {
      return 'Select 2 different inventory products for Offer Slot 1 and Offer Slot 2.';
    }
    for (const s of [s1, s2]) {
      if (s.startDate && s.expiryDate && s.startDate > s.expiryDate) {
        return `Offer Slot ${s.slot}: expiry date cannot be earlier than start date.`;
      }
      if (s.offerPrice !== null && (!Number.isFinite(s.offerPrice) || s.offerPrice <= 0)) {
        return `Offer Slot ${s.slot}: offer price must be greater than ₹0, or leave blank to hide price.`;
      }
    }
    return null;
  };

  const validatePublishLocally = (): string | null => {
    const draftErr = validateDraftLocally();
    if (draftErr) return draftErr;
    const [s1, s2] = config.offers;
    if (!s1.productId || !s2.productId) {
      return 'Select exactly 2 active inventory products before publishing offers.';
    }
    for (const s of [s1, s2]) {
      if (!s.active) {
        return `Offer Slot ${s.slot}: both selected offers must be marked Active before publishing.`;
      }
      if (s.startDate && todayIst < s.startDate) {
        return `Offer Slot ${s.slot}: start date (${s.startDate}) has not started yet (today IST: ${todayIst}).`;
      }
      if (s.expiryDate && todayIst > s.expiryDate) {
        return `Offer Slot ${s.slot}: expiry date (${s.expiryDate}) has expired. Update dates before publishing.`;
      }
    }
    return null;
  };

  const handleSaveDraft = async () => {
    setError(null);
    setActionConfirmation(null);
    const localErr = validateDraftLocally();
    if (localErr) {
      setError(localErr);
      onBanner({ type: 'err', text: localErr });
      return;
    }

    setSavingDraft(true);
    try {
      const res = await fetch('/api/owner/home-offers', {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mode: 'draft',
          enabled: false,
          offers: config.offers,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required.');
      }
      const data = (await res.json()) as {
        ok: boolean;
        todayIst?: string;
        status?: HomeOffersPublishStatus;
        config?: HomeOffersConfig;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.config) {
        throw new Error(data.error || 'Failed to save draft.');
      }
      const nextCfg: HomeOffersConfig = {
        ...data.config,
        publishStatus: data.status || data.config.publishStatus || 'DRAFT',
      };
      setConfig(nextCfg);
      setSavedSnapshot(JSON.stringify(nextCfg.offers));
      if (data.todayIst) setTodayIst(data.todayIst);
      const msg = 'Offer draft saved. Click "Publish Offers" below the preview when ready to go live.';
      setActionConfirmation(msg);
      onBanner({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to save draft.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setSavingDraft(false);
    }
  };

  const handlePublish = async () => {
    setError(null);
    setActionConfirmation(null);
    const localErr = validatePublishLocally();
    if (localErr) {
      setError(localErr);
      onBanner({ type: 'err', text: localErr });
      return;
    }

    setPublishing(true);
    try {
      const res = await fetch('/api/owner/home-offers/publish', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ offers: config.offers }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required to publish offers.');
      }
      const data = (await res.json()) as {
        ok: boolean;
        todayIst?: string;
        status?: HomeOffersPublishStatus;
        config?: HomeOffersConfig;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.config) {
        throw new Error(data.error || 'Failed to publish Home Page Offers.');
      }
      const nextCfg: HomeOffersConfig = {
        ...data.config,
        publishStatus: data.status || 'PUBLISHED',
      };
      setConfig(nextCfg);
      setSavedSnapshot(JSON.stringify(nextCfg.offers));
      if (data.todayIst) setTodayIst(data.todayIst);
      const confirmMsg = data.message || 'Special Offers published and live on the Public Home Page.';
      setActionConfirmation(confirmMsg);
      onBanner({ type: 'ok', text: confirmMsg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to publish Home Page Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setPublishing(false);
    }
  };

  const handleUnpublish = async () => {
    setError(null);
    setActionConfirmation(null);
    setUnpublishing(true);
    try {
      const res = await fetch('/api/owner/home-offers/unpublish', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ offers: config.offers }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required to unpublish offers.');
      }
      const data = (await res.json()) as {
        ok: boolean;
        todayIst?: string;
        status?: HomeOffersPublishStatus;
        config?: HomeOffersConfig;
        message?: string;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.config) {
        throw new Error(data.error || 'Failed to unpublish Home Page Offers.');
      }
      const nextCfg: HomeOffersConfig = {
        ...data.config,
        publishStatus: data.status || 'UNPUBLISHED',
      };
      setConfig(nextCfg);
      setSavedSnapshot(JSON.stringify(nextCfg.offers));
      if (data.todayIst) setTodayIst(data.todayIst);
      const confirmMsg =
        data.message || 'Special Offers unpublished. Both offers were removed from the Public Home Page.';
      setActionConfirmation(confirmMsg);
      onBanner({ type: 'ok', text: confirmMsg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to unpublish Home Page Offers.';
      setError(msg);
      onBanner({ type: 'err', text: msg });
    } finally {
      setUnpublishing(false);
    }
  };

  const handleHeroFileSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!/^image\/(jpeg|jpg|png|webp)$/i.test(file.type)) {
      onBanner({ type: 'err', text: 'Please select a valid JPG, JPEG, PNG, or WEBP image file.' });
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      onBanner({ type: 'err', text: 'Hero banner image must be under 8 MB.' });
      return;
    }
    setHeroUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read selected image file.'));
        reader.readAsDataURL(file);
      });
      const res = await fetch('/api/owner/hero-image', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ dataUrl }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authentication required to update the Home Page hero image.');
      }
      const data = (await res.json()) as { ok?: boolean; imageUrl?: string; error?: string };
      if (!res.ok || !data.ok || !data.imageUrl) {
        throw new Error(data.error || 'Failed to upload Home Page hero image.');
      }
      setHeroImageUrl(data.imageUrl);
      setHeroIsCustom(true);
      onBanner({ type: 'ok', text: 'Public Home Page hero image updated without altering original image quality.' });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to upload Home Page hero image.',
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
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      const data = (await res.json()) as { ok?: boolean; imageUrl?: string; error?: string };
      if (!res.ok || !data.ok || !data.imageUrl) {
        throw new Error(data.error || 'Failed to reset hero image.');
      }
      setHeroImageUrl(data.imageUrl);
      setHeroIsCustom(false);
      onBanner({ type: 'ok', text: 'Restored default Public Home Page hero image.' });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset Home Page hero image.',
      });
    } finally {
      setHeroUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-8 text-center text-sm text-slate-500 dark:text-zinc-400">
        Loading Home Page Offer controls and active inventory catalog...
      </div>
    );
  }

  const otherSlotProductId =
    pickerSlot === 1 ? config.offers[1].productId : pickerSlot === 2 ? config.offers[0].productId : '';

  const headerStatusBadgeClass =
    persistedStatus === 'PUBLISHED'
      ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
      : persistedStatus === 'EXPIRED'
      ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
      : persistedStatus === 'UNPUBLISHED'
      ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900'
      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700';

  return (
    <div className="space-y-6">
      {/* Header & Status Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Sparkles className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              <h2 className="text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                Home Page Offers
              </h2>
              <span
                data-testid="offers-publish-status"
                className={`text-[11px] font-extrabold uppercase tracking-wide px-2.5 py-0.5 rounded-full border ${headerStatusBadgeClass}`}
              >
                Status: {formatPublishStatusLabel(persistedStatus)}
              </span>
              {hasUnsavedChanges && (
                <span className="text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-blue-50 dark:bg-blue-950/40 text-[#065295] dark:text-[#5EA8EC] border border-blue-200 dark:border-blue-900">
                  Unsaved changes
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400 max-w-2xl">
              Select exactly 2 active inventory products for Special Offers on the Public Home Page, review the preview below, and click{' '}
              <strong className="text-slate-900 dark:text-white">Publish Offers</strong> to make them live.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => void loadOffers()}
              disabled={busy}
              className="min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => void handleSaveDraft()}
              disabled={busy}
              className="min-h-[42px] px-4 rounded-xl border border-[#065295] dark:border-[#5EA8EC] bg-white dark:bg-zinc-950 hover:bg-blue-50 dark:hover:bg-zinc-800 text-[#065295] dark:text-[#5EA8EC] disabled:opacity-60 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              {savingDraft ? 'Saving Draft...' : 'Save Draft'}
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-200 dark:border-zinc-800 text-[11px] text-slate-500 dark:text-zinc-400">
          <span>
            {persistedStatus === 'PUBLISHED'
              ? `Currently live on the Public Home Page${config.publishedAt ? ` (published ${new Date(config.publishedAt).toLocaleString('en-IN')})` : ''}.`
              : persistedStatus === 'UNPUBLISHED'
              ? 'Offers are unpublished and hidden from the Public Home Page. Your selected products are preserved.'
              : persistedStatus === 'EXPIRED'
              ? 'Published offer dates have expired and are automatically hidden on the Public Home Page.'
              : 'Draft configuration is hidden from the Public Home Page until you click Publish Offers.'}
          </span>
          <span className="font-mono shrink-0">
            Today (IST): <strong className="text-slate-800 dark:text-zinc-200">{todayIst}</strong>
          </span>
        </div>

        {error && (
          <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {actionConfirmation && !error && (
          <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-semibold flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{actionConfirmation}</span>
          </div>
        )}
      </div>

      {/* Inventory Product Picker Modal */}
      {pickerSlot !== null && (
        <div className="bg-white dark:bg-zinc-900 border-2 border-[#065295] dark:border-[#5EA8EC] rounded-2xl p-5 space-y-4 shadow-lg">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                Select Inventory Product for Offer Slot {pickerSlot}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Searching {products.length} active products. The product selected in Offer Slot {pickerSlot === 1 ? 2 : 1} cannot be reused.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setPickerSlot(null);
                setSearchQuery('');
              }}
              className="self-start sm:self-auto min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Close Picker
            </button>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search active inventory by product name, brand, category, or SKU..."
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              autoFocus
            />
          </div>

          <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
            {filteredProducts.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                No active inventory products match &ldquo;{searchQuery}&rdquo;.
              </div>
            ) : (
              filteredProducts.map((p) => {
                const isUsedInOtherSlot = p.Product_ID === otherSlotProductId;
                const isCurrentlySelectedHere =
                  p.Product_ID === config.offers[pickerSlot - 1].productId;
                return (
                  <div
                    key={p.Product_ID}
                    className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <ProductThumb
                        src={p.Image_URL}
                        alt={p.Product_Name}
                        sizeClass="w-11 h-11"
                        fit="contain"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {p.Product_Name}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-x-2">
                          <span>{p.Brand || 'Unbranded'}</span>
                          <span>·</span>
                          <span>{p.Category}</span>
                          <span>·</span>
                          <span className="font-mono">SKU: {p.SKU}</span>
                          <span>·</span>
                          <span>MRP ₹{Number(p.MRP || 0).toLocaleString('en-IN')}</span>
                          <span>·</span>
                          <span>Stock: {p.Current_Stock}</span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={isUsedInOtherSlot}
                      onClick={() => {
                        updateSlot(pickerSlot, { productId: p.Product_ID });
                        setPickerSlot(null);
                        setSearchQuery('');
                      }}
                      className={`shrink-0 min-h-[36px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                        isUsedInOtherSlot
                          ? 'bg-slate-100 dark:bg-zinc-800 text-slate-400 cursor-not-allowed'
                          : isCurrentlySelectedHere
                          ? 'bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                          : 'bg-[#065295] hover:bg-[#05447c] text-white'
                      }`}
                    >
                      {isUsedInOtherSlot
                        ? `Used in Slot ${pickerSlot === 1 ? 2 : 1}`
                        : isCurrentlySelectedHere
                        ? 'Selected'
                        : `Select for Slot ${pickerSlot}`}
                    </button>
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* Two Offer Slot Cards */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
        {config.offers.map((slotItem) => {
          const selectedProduct = slotItem.productId
            ? productsById.get(slotItem.productId)
            : undefined;
          const slotStatus = getSlotPreviewStatus(slotItem);
          const statusClasses =
            slotStatus.tone === 'emerald'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
              : slotStatus.tone === 'amber'
              ? 'bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-900'
              : slotStatus.tone === 'red'
              ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
              : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-700';

          return (
            <div
              key={slotItem.slot}
              className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-zinc-800">
                <div className="flex items-center gap-2">
                  <span className="w-7 h-7 rounded-lg bg-[#065295]/10 text-[#065295] dark:text-[#5EA8EC] text-xs font-black flex items-center justify-center">
                    {slotItem.slot}
                  </span>
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    Offer Product {slotItem.slot}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${statusClasses}`}>
                    {slotStatus.label}
                  </span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={slotItem.active}
                      onChange={(e) => updateSlot(slotItem.slot, { active: e.target.checked })}
                      className="w-4 h-4 accent-emerald-700 cursor-pointer"
                    />
                    Active
                  </label>
                </div>
              </div>

              {/* Selected Inventory Product Box */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                {selectedProduct ? (
                  <div className="flex items-center gap-3 min-w-0">
                    <ProductThumb
                      src={selectedProduct.Image_URL}
                      alt={selectedProduct.Product_Name}
                      sizeClass="w-14 h-14"
                      fit="contain"
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                        {selectedProduct.Product_Name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {selectedProduct.Brand || 'Unbranded'} · {selectedProduct.Category}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono">
                        SKU {selectedProduct.SKU} · MRP ₹{Number(selectedProduct.MRP || 0).toLocaleString('en-IN')} · Retail ₹{Number(selectedProduct.Retail_Price || 0).toLocaleString('en-IN')}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="text-xs text-slate-500 dark:text-zinc-400">
                    No inventory product assigned to Offer Slot {slotItem.slot}.
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setPickerSlot(slotItem.slot);
                    setSearchQuery('');
                  }}
                  className="shrink-0 min-h-[38px] px-3.5 rounded-xl bg-[#065295] hover:bg-[#05447c] text-white text-xs font-bold cursor-pointer"
                >
                  {selectedProduct ? 'Replace Product' : 'Select Product'}
                </button>
              </div>

              {/* Offer Fields */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Offer Badge
                  </label>
                  <input
                    type="text"
                    maxLength={48}
                    value={slotItem.offerBadge}
                    onChange={(e) => updateSlot(slotItem.slot, { offerBadge: e.target.value })}
                    placeholder="e.g. Special Offer"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Optional Discount Label
                  </label>
                  <input
                    type="text"
                    maxLength={40}
                    value={slotItem.discountText}
                    onChange={(e) => updateSlot(slotItem.slot, { discountText: e.target.value })}
                    placeholder="e.g. 15% OFF or Save ₹200"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Offer Title
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={slotItem.offerTitle}
                  onChange={(e) => updateSlot(slotItem.slot, { offerTitle: e.target.value })}
                  placeholder="e.g. Weekend Battery Combo Deal"
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Offer Description
                </label>
                <textarea
                  rows={2}
                  maxLength={360}
                  value={slotItem.offerDescription}
                  onChange={(e) => updateSlot(slotItem.slot, { offerDescription: e.target.value })}
                  placeholder="Describe offer highlights for public visitors..."
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Optional Offer Price (₹)
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="0.01"
                    value={slotItem.offerPrice ?? ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        updateSlot(slotItem.slot, { offerPrice: null });
                      } else {
                        const n = Number(raw);
                        updateSlot(slotItem.slot, { offerPrice: Number.isFinite(n) ? n : null });
                      }
                    }}
                    placeholder="Leave blank to hide"
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Start Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={slotItem.startDate}
                    onChange={(e) => updateSlot(slotItem.slot, { startDate: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Expiry Date (Optional)
                  </label>
                  <input
                    type="date"
                    value={slotItem.expiryDate}
                    onChange={(e) => updateSlot(slotItem.slot, { expiryDate: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </div>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                Leave Optional Offer Price blank if you only want to show the offer badge &amp; Enquiry button without displaying any price publicly.
              </p>
            </div>
          );
        })}
      </div>

      {/* Public Home Page Preview Section + Publish / Unpublish Action Bar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-[#065295] dark:text-[#5EA8EC] flex items-center gap-2">
              <Eye className="w-4 h-4" />
              Public Home Page Preview
            </h3>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Review both selected offers below before publishing. Unpublished, Draft, and Expired offers stay hidden from public visitors.
            </p>
          </div>
          <span className={`self-start sm:self-auto text-[11px] font-extrabold uppercase px-2.5 py-1 rounded-full border ${headerStatusBadgeClass}`}>
            {formatPublishStatusLabel(persistedStatus)}
          </span>
        </div>

        {previewOffers.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 text-center text-xs text-slate-500 dark:text-zinc-400">
            Select 2 inventory products above to preview the Special Offers cards.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {previewOffers.map(({ slotItem, product, status }) => {
              if (!product) return null;
              return (
                <article
                  key={slotItem.slot}
                  className={`rounded-2xl border p-4 sm:p-5 flex flex-col sm:flex-row gap-4 transition-all ${
                    status.isLivePublic
                      ? 'border-emerald-300 dark:border-emerald-800 bg-emerald-50/30 dark:bg-zinc-950 shadow-sm'
                      : 'border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50/60 dark:bg-zinc-950/60 opacity-85'
                  }`}
                >
                  <ProductThumb
                    src={product.Image_URL}
                    alt={product.Product_Name}
                    sizeClass="w-full sm:w-32 h-36 sm:h-32 shrink-0"
                    fit="contain"
                  />
                  <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-700 text-white text-[10px] font-extrabold uppercase tracking-wide">
                          <Tag className="w-3 h-3" />
                          {slotItem.offerBadge || 'Special Offer'}
                        </span>
                        {slotItem.discountText && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-800 text-[10px] font-extrabold">
                            {slotItem.discountText}
                          </span>
                        )}
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-extrabold uppercase ${
                            status.isLivePublic
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-800 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800'
                              : status.tone === 'red'
                              ? 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                              : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-900'
                          }`}
                        >
                          {status.label}
                        </span>
                      </div>
                      <h4 className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                        {product.Product_Name}
                      </h4>
                      <div className="text-[11px] font-semibold text-[#065295] dark:text-[#5EA8EC]">
                        {product.Brand || product.Category}
                      </div>
                      {slotItem.offerTitle && (
                        <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          {slotItem.offerTitle}
                        </div>
                      )}
                      {slotItem.offerDescription && (
                        <p className="text-xs text-slate-600 dark:text-zinc-400 line-clamp-2">
                          {slotItem.offerDescription}
                        </p>
                      )}
                      {slotItem.expiryDate && (
                        <div className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                          <Calendar className="w-3 h-3" />
                          Valid till {slotItem.expiryDate}
                        </div>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-2">
                      {slotItem.offerPrice !== null && slotItem.offerPrice > 0 ? (
                        <div>
                          <span className="text-[10px] uppercase font-bold text-slate-500 dark:text-zinc-400 block">
                            Offer Price
                          </span>
                          <span className="text-base font-black text-emerald-700 dark:text-emerald-400">
                            ₹{Number(slotItem.offerPrice).toLocaleString('en-IN')}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                          Price hidden publicly
                        </span>
                      )}
                      <span className="min-h-[34px] px-3.5 rounded-lg bg-[#065295] text-white text-xs font-bold inline-flex items-center gap-1.5">
                        <MessageSquare className="w-3.5 h-3.5" />
                        Enquire
                      </span>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}

        {/* Publish / Unpublish Action Footer directly below the 2 previews */}
        <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="text-xs text-slate-600 dark:text-zinc-400">
            {persistedStatus === 'PUBLISHED' && !hasUnsavedChanges ? (
              <span>
                <strong className="text-emerald-700 dark:text-emerald-400">Published:</strong> Both offers are currently live on the Public Home Page.
              </span>
            ) : persistedStatus === 'PUBLISHED' && hasUnsavedChanges ? (
              <span>
                <strong className="text-[#065295] dark:text-[#5EA8EC]">Edited while Published:</strong> Click <strong>Publish Offers</strong> to push your updated preview live, or <strong>Unpublish Offers</strong> to remove them from Home Page.
              </span>
            ) : (
              <span>
                Clicking <strong>Publish Offers</strong> validates both selected offers and updates the Public Home Page immediately.
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {(persistedStatus !== 'PUBLISHED' || hasUnsavedChanges) && (
              <button
                type="button"
                onClick={() => void handlePublish()}
                disabled={busy}
                className="min-h-[46px] px-6 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-sm font-extrabold inline-flex items-center gap-2.5 shadow-sm cursor-pointer"
              >
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-300 shrink-0" aria-hidden="true" />
                {publishing ? 'Publishing Offers...' : 'Publish Offers'}
              </button>
            )}

            {persistedStatus === 'PUBLISHED' && (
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
              Upload your original Amaron, Motul, Castrol, Shell, CEAT, MRF &amp; NGK banner image (JPG/PNG/WEBP, up to 8 MB). Displayed untouched and responsive without cropping.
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
            className="max-h-60 w-auto object-contain rounded-lg"
          />
        </div>
      </div>
    </div>
  );
}
