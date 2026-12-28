import {
  AlertTriangle,
  ArrowRight,
  Calculator,
  CheckCircle2,
  Download,
  History,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Trash2,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  OldStockPreviewResponse,
  OldStockPreviewRow,
  OwnerProduct,
  PriceBatchVerifiedRow,
  PriceHistoryAuditRecord,
  PriceRoundOffMode,
  PriceUpdateBatchRecord,
  PricingSettingsConfig,
} from '../types';
import { broadcastPriceApproval } from '../utils/pricingSync';

type PricingSubTab = 'old-stock' | 'mrp-rules' | 'settings' | 'history' | 'rollback';

type OldStockFilter =
  | 'all'
  | 'eligible'
  | 'with-stock'
  | 'zero-stock'
  | 'missing-purchase'
  | 'missing-mrp'
  | 'purchase-gt-mrp'
  | 'retail-failed'
  | 'mechanic-failed';

interface AutomaticPricingPanelProps {
  authHeaders: () => Record<string, string>;
  products: OwnerProduct[];
  onRefreshParentProducts: () => void;
  onLogout: () => void;
}

const FILTER_OPTIONS: Array<{ id: OldStockFilter; label: string }> = [
  { id: 'all', label: 'All Products' },
  { id: 'eligible', label: 'Eligible Products' },
  { id: 'with-stock', label: 'Products with Stock' },
  { id: 'zero-stock', label: 'Zero Stock Products' },
  { id: 'missing-purchase', label: 'Missing Purchase Price' },
  { id: 'missing-mrp', label: 'Missing MRP' },
  { id: 'purchase-gt-mrp', label: 'Purchase Price Greater than MRP' },
  { id: 'retail-failed', label: 'Retail Price Validation Failed' },
  { id: 'mechanic-failed', label: 'Mechanic Price Validation Failed' },
];

function fmtInr(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function AutomaticPricingPanel({
  authHeaders,
  products,
  onRefreshParentProducts,
  onLogout,
}: AutomaticPricingPanelProps) {
  const [subTab, setSubTab] = useState<PricingSubTab>('old-stock');
  const [banner, setBanner] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  // Settings state
  const [settings, setSettings] = useState<PricingSettingsConfig>({
    defaultRetailMarginPct: 25,
    defaultMechanicMarginPct: 15,
    minMarginFloorPct: 5,
    autoCalcEnabled: true,
    ownerApprovalRequired: true,
    currencyPrecision: 2,
    roundOffMode: 'NONE',
    categoryMargins: [],
    brandMargins: [],
    productMargins: [],
  });
  const [availableBrands, setAvailableBrands] = useState<string[]>([]);
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [globalRetailInput, setGlobalRetailInput] = useState('25');
  const [globalMechInput, setGlobalMechInput] = useState('15');
  const [minMarginFloorInput, setMinMarginFloorInput] = useState('5');
  const [autoCalcInput, setAutoCalcInput] = useState(true);
  const [precisionInput, setPrecisionInput] = useState('2');
  const [roundOffModeInput, setRoundOffModeInput] = useState<PriceRoundOffMode>('NONE');
  const [savingSettings, setSavingSettings] = useState(false);

  // Category margin form
  const [newCategoryName, setNewCategoryName] = useState('');
  const [newCategoryRetail, setNewCategoryRetail] = useState('25');
  const [newCategoryMech, setNewCategoryMech] = useState('15');
  const [newCategoryMode, setNewCategoryMode] = useState<'PERCENTAGE_MARGIN' | 'FIXED_MARKUP'>('PERCENTAGE_MARGIN');
  const [savingCategory, setSavingCategory] = useState(false);

  // Brand margin form
  const [newBrandName, setNewBrandName] = useState('');
  const [newBrandRetail, setNewBrandRetail] = useState('25');
  const [newBrandMech, setNewBrandMech] = useState('15');
  const [savingBrand, setSavingBrand] = useState(false);

  // Product margin form
  const [prodMarginQuery, setProdMarginQuery] = useState('');
  const [newProdMarginId, setNewProdMarginId] = useState('');
  const [newProdRetail, setNewProdRetail] = useState('25');
  const [newProdMech, setNewProdMech] = useState('15');
  const [savingProdMargin, setSavingProdMargin] = useState(false);

  // Old Stock preview state
  const [preview, setPreview] = useState<OldStockPreviewResponse | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);
  const [overrideRetailPct, setOverrideRetailPct] = useState('');
  const [overrideMechPct, setOverrideMechPct] = useState('');
  const [manualOverrides, setManualOverrides] = useState<
    Record<string, { retailPrice?: string; mechanicPrice?: string }>
  >({});
  const [selectedPids, setSelectedPids] = useState<Set<string>>(new Set());
  const [oldStockFilter, setOldStockFilter] = useState<OldStockFilter>('all');
  const [oldStockSearch, setOldStockSearch] = useState('');
  const [confirmModalOpen, setConfirmModalOpen] = useState(false);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [applyingBulk, setApplyingBulk] = useState(false);
  const [lastApplyResult, setLastApplyResult] = useState<{
    batch?: PriceUpdateBatchRecord;
    validationErrors?: Array<{ productId: string; sku: string; message: string }>;
    results?: PriceBatchVerifiedRow[];
    error?: string;
  } | null>(null);

  // History state
  const [history, setHistory] = useState<PriceHistoryAuditRecord[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [histQuery, setHistQuery] = useState('');
  const [histBrand, setHistBrand] = useState('');
  const [histType, setHistType] = useState('');
  const [histStatus, setHistStatus] = useState('');
  const [histFrom, setHistFrom] = useState('');
  const [histTo, setHistTo] = useState('');

  // Batches / Rollback state
  const [batches, setBatches] = useState<PriceUpdateBatchRecord[]>([]);
  const [loadingBatches, setLoadingBatches] = useState(false);
  const [rollingBackId, setRollingBackId] = useState<string | null>(null);
  const [retryingSyncId, setRetryingSyncId] = useState<string | null>(null);
  const [confirmRollbackBatch, setConfirmRollbackBatch] = useState<PriceUpdateBatchRecord | null>(null);

  // MRP-Based Automatic Pricing (8% Retail / 15% Mechanic) read-only preview state
  type MrpPreviewRow = {
    productId: string;
    sku: string;
    productName: string;
    category: string;
    mrp: number;
    purchasePrice: number;
    currentRetailPrice: number;
    currentMechanicPrice: number;
    retailPrice: number;
    mechanicPrice: number;
    retailDiscountPctFromMrp: number;
    mechanicDiscountPctFromMrp: number;
    retailProfit: number;
    retailProfitPct: number;
    mechanicProfit: number;
    mechanicProfitPct: number;
    retailFloorAdjusted: boolean;
    mechanicFloorAdjusted: boolean;
    retailAtCostFloor: boolean;
    mechanicAtCostFloor: boolean;
    flaggedForOwnerReview: boolean;
    isValidForSync: boolean;
    warnings: string[];
    issues: Array<{ code: string; severity: string; message: string }>;
  };
  const [mrpRetailDisc, setMrpRetailDisc] = useState('8');
  const [mrpMechDisc, setMrpMechDisc] = useState('15');
  const [mrpLoading, setMrpLoading] = useState(false);
  const [mrpFilter, setMrpFilter] = useState<'all' | 'floor' | 'review'>('all');
  const [mrpPreviewData, setMrpPreviewData] = useState<{
    summary: {
      totalProducts: number;
      validCount: number;
      floorAdjustedCount: number;
      flaggedForReviewCount: number;
    };
    rows: MrpPreviewRow[];
  } | null>(null);

  const loadMrpPreview = useCallback(async () => {
    setMrpLoading(true);
    try {
      const res = await fetch('/api/owner/pricing/mrp-preview', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          retailDiscountPct: Number(mrpRetailDisc || 8),
          mechanicDiscountPct: Number(mrpMechDisc || 15),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (data.ok && Array.isArray(data.rows)) {
        setMrpPreviewData({ summary: data.summary, rows: data.rows });
      }
    } catch {
      setBanner({ type: 'err', text: 'Failed to load MRP-based pricing preview.' });
    } finally {
      setMrpLoading(false);
    }
  }, [authHeaders, mrpMechDisc, mrpRetailDisc, onLogout]);

  const loadSettings = useCallback(async () => {
    try {
      const res = await fetch('/api/owner/pricing/settings', { headers: authHeaders() });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (data.ok && data.settings) {
        setSettings(data.settings);
        setGlobalRetailInput(String(data.settings.defaultRetailMarginPct));
        setGlobalMechInput(String(data.settings.defaultMechanicMarginPct));
        setMinMarginFloorInput(String(data.settings.minMarginFloorPct ?? 5));
        setAutoCalcInput(Boolean(data.settings.autoCalcEnabled));
        setPrecisionInput(String(data.settings.currencyPrecision ?? 2));
        const rMode = String(data.settings.roundOffMode || 'NONE').toUpperCase();
        setRoundOffModeInput(
          rMode === 'NEAREST_1' || rMode === 'NEAREST_5' || rMode === 'NEAREST_10' ? rMode : 'NONE'
        );
        setAvailableBrands(Array.isArray(data.brands) ? data.brands : []);
        setAvailableCategories(Array.isArray(data.categories) ? data.categories : []);
      }
    } catch {
      // Non-fatal
    }
  }, [authHeaders, onLogout]);

  const loadOldStockPreview = useCallback(
    async (overrides?: {
      retailMarginPct?: string;
      mechanicMarginPct?: string;
      manualMap?: Record<string, { retailPrice?: string; mechanicPrice?: string }>;
    }) => {
      setLoadingPreview(true);
      setBanner(null);
      try {
        const retRaw = overrides?.retailMarginPct ?? overrideRetailPct;
        const mechRaw = overrides?.mechanicMarginPct ?? overrideMechPct;
        const mapToUse = overrides?.manualMap ?? manualOverrides;

        const manualOverridesByPid: Record<string, { retailPrice?: number; mechanicPrice?: number }> = {};
        for (const [pid, val] of Object.entries(mapToUse)) {
          const entry: { retailPrice?: number; mechanicPrice?: number } = {};
          if (val.retailPrice !== undefined && val.retailPrice.trim() !== '') {
            const n = Number(val.retailPrice);
            if (Number.isFinite(n)) entry.retailPrice = n;
          }
          if (val.mechanicPrice !== undefined && val.mechanicPrice.trim() !== '') {
            const n = Number(val.mechanicPrice);
            if (Number.isFinite(n)) entry.mechanicPrice = n;
          }
          if (entry.retailPrice !== undefined || entry.mechanicPrice !== undefined) {
            manualOverridesByPid[pid] = entry;
          }
        }

        const res = await fetch('/api/owner/pricing/old-stock/preview', {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            ...(retRaw.trim() !== '' ? { retailMarginPct: Number(retRaw) } : {}),
            ...(mechRaw.trim() !== '' ? { mechanicMarginPct: Number(mechRaw) } : {}),
            manualOverridesByPid,
          }),
        });
        if (res.status === 401 || res.status === 403) {
          onLogout();
          return;
        }
        const data = (await res.json()) as OldStockPreviewResponse;
        if (!data.ok) {
          setBanner({ type: 'err', text: data.error || 'Failed to load Old Stock pricing preview.' });
          return;
        }
        setPreview(data);
        if (data.settings) setSettings(data.settings);
        // Never auto-select invalid rows; leave selection controlled by Owner
        setSelectedPids((prev) => {
          const validIds = new Set(data.rows.filter((r) => r.isEligible).map((r) => r.productId));
          const kept = new Set<string>();
          for (const id of prev) {
            if (validIds.has(id)) kept.add(id);
          }
          return kept;
        });
      } catch (err) {
        setBanner({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to load Old Stock preview.',
        });
      } finally {
        setLoadingPreview(false);
      }
    },
    [authHeaders, onLogout, overrideRetailPct, overrideMechPct, manualOverrides]
  );

  const loadHistory = useCallback(async () => {
    setLoadingHistory(true);
    try {
      const params = new URLSearchParams();
      if (histQuery.trim()) params.set('q', histQuery.trim());
      if (histBrand) params.set('brand', histBrand);
      if (histType) params.set('updateType', histType);
      if (histStatus) params.set('approvalStatus', histStatus);
      if (histFrom) params.set('dateFrom', histFrom);
      if (histTo) params.set('dateTo', histTo);
      const res = await fetch(`/api/owner/pricing/history?${params.toString()}`, {
        headers: authHeaders(),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (data.ok) {
        setHistory(Array.isArray(data.history) ? data.history : []);
      }
    } catch {
      // Ignore transient error
    } finally {
      setLoadingHistory(false);
    }
  }, [authHeaders, onLogout, histQuery, histBrand, histType, histStatus, histFrom, histTo]);

  const loadBatches = useCallback(async () => {
    setLoadingBatches(true);
    try {
      const res = await fetch('/api/owner/pricing/batches', { headers: authHeaders() });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await res.json();
      if (data.ok) {
        setBatches(Array.isArray(data.batches) ? data.batches : []);
      }
    } catch {
      // Ignore transient error
    } finally {
      setLoadingBatches(false);
    }
  }, [authHeaders, onLogout]);

  useEffect(() => {
    void loadSettings();
    void loadOldStockPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (subTab === 'history') void loadHistory();
    if (subTab === 'rollback') void loadBatches();
  }, [subTab, loadHistory, loadBatches]);

  const filteredRows = useMemo(() => {
    if (!preview) return [];
    const q = oldStockSearch.trim().toLowerCase();
    return preview.rows.filter((row) => {
      if (oldStockFilter === 'eligible' && !row.isEligible) return false;
      if (oldStockFilter === 'with-stock' && row.currentStock <= 0) return false;
      if (oldStockFilter === 'zero-stock' && row.currentStock > 0) return false;
      if (
        oldStockFilter === 'missing-purchase' &&
        !row.issues.some((i) => i.code === 'MISSING_PURCHASE_PRICE')
      )
        return false;
      if (oldStockFilter === 'missing-mrp' && !row.issues.some((i) => i.code === 'MISSING_MRP'))
        return false;
      if (
        oldStockFilter === 'purchase-gt-mrp' &&
        !row.issues.some((i) => i.code === 'PURCHASE_EXCEEDS_MRP')
      )
        return false;
      if (
        oldStockFilter === 'retail-failed' &&
        !row.issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP')
      )
        return false;
      if (
        oldStockFilter === 'mechanic-failed' &&
        !row.issues.some((i) => i.code === 'MECHANIC_EXCEEDS_MRP')
      )
        return false;
      if (q) {
        const hay = `${row.productId} ${row.productName} ${row.sku} ${row.category} ${row.brand}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [preview, oldStockFilter, oldStockSearch]);

  const selectedRows = useMemo(() => {
    if (!preview) return [];
    return preview.rows.filter((r) => selectedPids.has(r.productId) && r.isEligible);
  }, [preview, selectedPids]);

  function toggleSelectRow(row: OldStockPreviewRow) {
    if (!row.isEligible) return;
    setSelectedPids((prev) => {
      const next = new Set(prev);
      if (next.has(row.productId)) next.delete(row.productId);
      else next.add(row.productId);
      return next;
    });
  }

  function selectAllEligible() {
    if (!preview) return;
    setSelectedPids(new Set(preview.rows.filter((r) => r.isEligible).map((r) => r.productId)));
  }

  function selectChangedEligible() {
    if (!preview) return;
    setSelectedPids(
      new Set(preview.rows.filter((r) => r.isEligible && r.hasChange).map((r) => r.productId))
    );
  }

  function clearSelection() {
    setSelectedPids(new Set());
  }

  function handleInlineOverride(pid: string, field: 'retailPrice' | 'mechanicPrice', value: string) {
    setManualOverrides((prev) => ({
      ...prev,
      [pid]: {
        ...prev[pid],
        [field]: value,
      },
    }));
  }

  async function handleApproveAndSync(retryItems?: PriceBatchVerifiedRow[]) {
    const itemsToSend = retryItems
      ? retryItems.map((r) => ({
          productId: r.productId,
          sku: r.sku,
          newRetailPrice: r.newRetailPrice,
          newMechanicPrice: r.newMechanicPrice,
          retailMarginPct: 0,
          mechanicMarginPct: 0,
          marginSource: 'GLOBAL',
        }))
      : selectedRows.map((r) => ({
          productId: r.productId,
          sku: r.sku,
          newRetailPrice: r.newRetailPrice,
          newMechanicPrice: r.newMechanicPrice,
          retailMarginPct: r.retailMarginPct,
          mechanicMarginPct: r.mechanicMarginPct,
          marginSource: r.marginSource,
        }));

    if (itemsToSend.length === 0) return;

    setApplyingBulk(true);
    setBanner(null);
    setConfirmModalOpen(false);
    try {
      const res = await fetch('/api/owner/pricing/old-stock/apply', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          approved: true,
          notes: approvalNotes.trim(),
          items: itemsToSend,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        const data = await res.json().catch(() => ({}));
        setBanner({
          type: 'err',
          text: data.error || 'Google Sheets Owner authentication is required before syncing.',
        });
        return;
      }
      const data = await res.json();
      setLastApplyResult(data);
      if (!data.ok) {
        setBanner({
          type: 'err',
          text: data.error || 'Price approval failed. Previous valid prices preserved.',
        });
        return;
      }
      if (data.pricingVersion) {
        broadcastPriceApproval(
          Number(data.pricingVersion),
          String(data.lastPriceUpdatedAt || new Date().toISOString()),
          'owner_bulk_apply'
        );
      }
      const sheetsStatus = data.batch?.sheetsSyncStatus || (data.batch?.failedCount > 0 ? 'PARTIAL' : 'SYNCED');
      setBanner({
        type: sheetsStatus !== 'SYNCED' ? 'warn' : 'ok',
        text:
          sheetsStatus === 'SYNCED'
            ? `Batch ${data.batch?.batchId} (v${data.pricingVersion ?? '?'}): Published to PostgreSQL & Customer/Mechanic portals, and verified in Google Sheets (${data.batch?.updatedCount} updated).`
            : `Batch ${data.batch?.batchId} (v${data.pricingVersion ?? '?'}): Published live to PostgreSQL & Customer/Mechanic portals! Google Sheets sync status is ${sheetsStatus} (${data.batch?.failedCount || 0} pending) — use Retry Google Sheets Sync when ready.`,
      });
      setApprovalNotes('');
      setSelectedPids(new Set());
      onRefreshParentProducts();
      void loadOldStockPreview();
      void loadBatches();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Sync request failed.',
      });
    } finally {
      setApplyingBulk(false);
    }
  }

  async function handleSaveGlobalSettings(e: FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/pricing/settings', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          defaultRetailMarginPct: Number(globalRetailInput),
          defaultMechanicMarginPct: Number(globalMechInput),
          minMarginFloorPct: Number(minMarginFloorInput),
          autoCalcEnabled: autoCalcInput,
          ownerApprovalRequired: true,
          currencyPrecision: Number(precisionInput),
          roundOffMode: roundOffModeInput,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to save pricing settings.' });
        return;
      }
      setSettings(data.settings);
      setBanner({
        type: 'ok',
        text: data.notice || 'Pricing settings saved. Existing prices were NOT modified.',
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleAddCategoryMargin(e: FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;
    setSavingCategory(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/pricing/margins/category', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          category: newCategoryName.trim(),
          retailMarginPct: Number(newCategoryRetail),
          mechanicMarginPct: Number(newCategoryMech),
          calculationMode: newCategoryMode,
          enabled: true,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to save category margin.' });
        return;
      }
      setSettings(data.settings);
      setNewCategoryName('');
      setBanner({
        type: 'ok',
        text: 'Category margin saved. Run Old Stock Preview to recalculate and approve price changes.',
      });
    } finally {
      setSavingCategory(false);
    }
  }

  async function handleDeleteCategoryMargin(category: string) {
    const res = await fetch(`/api/owner/pricing/margins/category/${encodeURIComponent(category)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (data.ok) setSettings(data.settings);
  }

  async function handleAddBrandMargin(e: FormEvent) {
    e.preventDefault();
    if (!newBrandName.trim()) return;
    setSavingBrand(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/pricing/margins/brand', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          brand: newBrandName.trim(),
          retailMarginPct: Number(newBrandRetail),
          mechanicMarginPct: Number(newBrandMech),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to save brand margin.' });
        return;
      }
      setSettings(data.settings);
      setNewBrandName('');
      setBanner({
        type: 'ok',
        text: 'Brand margin saved. Run Old Stock Preview to recalculate and approve price changes.',
      });
    } finally {
      setSavingBrand(false);
    }
  }

  async function handleDeleteBrandMargin(brand: string) {
    const res = await fetch(`/api/owner/pricing/margins/brand/${encodeURIComponent(brand)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (data.ok) setSettings(data.settings);
  }

  async function handleAddProductMargin(e: FormEvent) {
    e.preventDefault();
    if (!newProdMarginId) return;
    setSavingProdMargin(true);
    setBanner(null);
    const matched = products.find((p) => p.Product_ID === newProdMarginId);
    try {
      const res = await fetch('/api/owner/pricing/margins/product', {
        method: 'PUT',
        headers: authHeaders(),
        body: JSON.stringify({
          productId: newProdMarginId,
          sku: matched?.SKU || '',
          productName: matched?.Product_Name || '',
          retailMarginPct: Number(newProdRetail),
          mechanicMarginPct: Number(newProdMech),
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to save product margin.' });
        return;
      }
      setSettings(data.settings);
      setNewProdMarginId('');
      setBanner({
        type: 'ok',
        text: 'Product custom margin saved. Run Old Stock Preview to recalculate and approve changes.',
      });
    } finally {
      setSavingProdMargin(false);
    }
  }

  async function handleDeleteProductMargin(productId: string) {
    const res = await fetch(`/api/owner/pricing/margins/product/${encodeURIComponent(productId)}`, {
      method: 'DELETE',
      headers: authHeaders(),
    });
    const data = await res.json();
    if (data.ok) setSettings(data.settings);
  }

  async function handleConfirmRollback() {
    if (!confirmRollbackBatch) return;
    const batchId = confirmRollbackBatch.batchId;
    setRollingBackId(batchId);
    setConfirmRollbackBatch(null);
    setBanner(null);
    try {
      const res = await fetch(`/api/owner/pricing/batches/${encodeURIComponent(batchId)}/rollback`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Rollback failed.' });
        return;
      }
      if (data.pricingVersion) {
        broadcastPriceApproval(
          Number(data.pricingVersion),
          String(data.lastPriceUpdatedAt || new Date().toISOString()),
          'owner_rollback'
        );
      }
      setBanner({
        type: 'ok',
        text: `Rollback complete for ${batchId}: restored ${data.restoredCount} product(s) to previous Retail & Mechanic prices across PostgreSQL & Google Sheets.`,
      });
      onRefreshParentProducts();
      void loadBatches();
      void loadOldStockPreview();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Rollback error.' });
    } finally {
      setRollingBackId(null);
    }
  }

  async function handleRetryBatchSheetsSync(batchId: string) {
    setRetryingSyncId(batchId);
    setBanner(null);
    try {
      const res = await fetch(`/api/owner/pricing/batches/${encodeURIComponent(batchId)}/retry-sheets-sync`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setBanner({
          type: 'err',
          text: data.error || `Retry Google Sheets sync failed for batch ${batchId}.`,
        });
        return;
      }
      if (data.batch) {
        setLastApplyResult((prev) => (prev && prev.batch?.batchId === batchId ? { ...prev, batch: data.batch, results: data.results } : prev));
      }
      setBanner({
        type: data.batch?.sheetsSyncStatus === 'SYNCED' ? 'ok' : 'warn',
        text: `Retry Sync for ${batchId}: Sheets status is now ${data.batch?.sheetsSyncStatus || 'UPDATED'} (${data.batch?.updatedCount ?? 0} synced, ${data.batch?.failedCount ?? 0} failed).`,
      });
      void loadBatches();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to retry Google Sheets sync.',
      });
    } finally {
      setRetryingSyncId(null);
    }
  }

  const productMarginCandidates = useMemo(() => {
    const q = prodMarginQuery.trim().toLowerCase();
    const list = q
      ? products.filter((p) =>
          `${p.Product_ID} ${p.Product_Name} ${p.SKU}`.toLowerCase().includes(q)
        )
      : products;
    return list.slice(0, 60);
  }, [products, prodMarginQuery]);

  const exampleRetailRaw = 100 + (100 * (Number(globalRetailInput) || 0)) / 100;
  const exampleMechRaw = 100 + (100 * (Number(globalMechInput) || 0)) / 100;
  const exStep =
    roundOffModeInput === 'NEAREST_10'
      ? 10
      : roundOffModeInput === 'NEAREST_5'
        ? 5
        : roundOffModeInput === 'NEAREST_1'
          ? 1
          : 0;
  const exampleRetail = exStep > 0 ? Math.round(exampleRetailRaw / exStep) * exStep : exampleRetailRaw;
  const exampleMech = exStep > 0 ? Math.round(exampleMechRaw / exStep) * exStep : exampleMechRaw;
  const exampleRoundOff = exStep > 0 ? Math.round((exampleRetail - exampleRetailRaw) * 100) / 100 : 0;

  return (
    <div className="space-y-5">
      {/* Header & Sub-navigation */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 flex flex-col gap-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight flex items-center gap-2">
              <Calculator className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Automatic Pricing &amp; Google Sheets Sync
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
              Priority: <span className="font-semibold text-slate-700 dark:text-zinc-200">Product Margin</span>{' '}
              &gt; <span className="font-semibold text-slate-700 dark:text-zinc-200">Category Margin</span>{' '}
              &gt; <span className="font-semibold text-slate-700 dark:text-zinc-200">Brand Margin</span> &gt;{' '}
              <span className="font-semibold text-slate-700 dark:text-zinc-200">Global Default</span>. PostgreSQL is the single source of truth; Google Sheets syncs automatically upon approval.
              {preview?.pricingVersion ? (
                <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-mono font-bold">
                  Active Version: v{preview.pricingVersion}
                </span>
              ) : null}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'old-stock', label: 'Old Stock Price Update', icon: ShieldCheck },
                { id: 'mrp-rules', label: 'MRP Rules (8% / 15%)', icon: Lock },
                { id: 'settings', label: 'Pricing Settings', icon: Settings },
                { id: 'history', label: 'Price History', icon: History },
                { id: 'rollback', label: 'Batches & Rollback', icon: RotateCcw },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              const active = subTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setSubTab(item.id);
                    if (item.id === 'mrp-rules' && !mrpPreviewData) {
                      void loadMrpPreview();
                    }
                  }}
                  className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                    active
                      ? 'bg-emerald-700 border-emerald-700 text-white shadow-sm'
                      : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        {banner && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold flex items-start justify-between gap-3 ${
              banner.type === 'ok'
                ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-200'
                : banner.type === 'warn'
                  ? 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-200'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-800 dark:text-red-200'
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="shrink-0 cursor-pointer">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>

      {/* ---------- SUB-TAB: MRP RULES (8% RETAIL / 15% MECHANIC, PURCHASE PROTECTED) ---------- */}
      {subTab === 'mrp-rules' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#12345A] dark:text-white flex items-center gap-2">
                  <Lock className="w-4 h-4 text-emerald-700" />
                  MRP-Based Automatic Pricing &amp; Purchase Price Protection (Read-Only Preview)
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Mechanic = MAX(MRP × {(1 - Number(mrpMechDisc || 15) / 100).toFixed(2)}, Purchase Price) · Retail = MAX(MRP × {(1 - Number(mrpRetailDisc || 8) / 100).toFixed(2)}, Purchase Price). Purchase Price is strictly locked and never altered.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                  Retail Disc %
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="99"
                    value={mrpRetailDisc}
                    onChange={(e) => setMrpRetailDisc(e.target.value)}
                    className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono text-xs"
                  />
                </label>
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300 flex items-center gap-1.5">
                  Mechanic Disc %
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="99"
                    value={mrpMechDisc}
                    onChange={(e) => setMrpMechDisc(e.target.value)}
                    className="w-16 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-950 font-mono text-xs"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => void loadMrpPreview()}
                  disabled={mrpLoading}
                  className="px-3.5 py-1.5 rounded-lg bg-[#12345A] hover:bg-[#0D2847] text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {mrpLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                  Refresh Preview
                </button>
              </div>
            </div>

            {mrpPreviewData && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <button
                    type="button"
                    onClick={() => setMrpFilter('all')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${mrpFilter === 'all' ? 'border-[#12345A] bg-slate-50 dark:bg-zinc-800' : 'border-slate-200 dark:border-zinc-800'}`}
                  >
                    <div className="text-[11px] font-semibold text-slate-500">Total Products</div>
                    <div className="text-lg font-extrabold text-slate-900 dark:text-white">{mrpPreviewData.summary.totalProducts}</div>
                  </button>
                  <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50 dark:bg-emerald-950/20">
                    <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Valid &amp; Protected</div>
                    <div className="text-lg font-extrabold text-emerald-800 dark:text-emerald-300">{mrpPreviewData.summary.validCount}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMrpFilter('floor')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${mrpFilter === 'floor' ? 'border-amber-600 bg-amber-50 dark:bg-amber-950/30' : 'border-amber-200 bg-amber-50/50 dark:bg-amber-950/15'}`}
                  >
                    <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">At Cost Floor (No Profit)</div>
                    <div className="text-lg font-extrabold text-amber-800 dark:text-amber-300">{mrpPreviewData.summary.floorAdjustedCount}</div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMrpFilter('review')}
                    className={`p-3 rounded-xl border text-left cursor-pointer ${mrpFilter === 'review' ? 'border-red-600 bg-red-50 dark:bg-red-950/30' : 'border-red-200 bg-red-50/50 dark:bg-red-950/15'}`}
                  >
                    <div className="text-[11px] font-semibold text-red-700 dark:text-red-400">Owner Review (MRP &lt; Cost)</div>
                    <div className="text-lg font-extrabold text-red-800 dark:text-red-300">{mrpPreviewData.summary.flaggedForReviewCount}</div>
                  </button>
                </div>

                <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400 uppercase text-[11px]">
                      <tr>
                        <th className="py-2.5 px-3">Product</th>
                        <th className="py-2.5 px-3 text-right">MRP</th>
                        <th className="py-2.5 px-3 text-right">Purchase (Locked)</th>
                        <th className="py-2.5 px-3 text-right">Retail (Disc / Profit)</th>
                        <th className="py-2.5 px-3 text-right">Mechanic (Disc / Profit)</th>
                        <th className="py-2.5 px-3">Safeguard Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {mrpPreviewData.rows
                        .filter((r) =>
                          mrpFilter === 'floor'
                            ? r.retailFloorAdjusted || r.mechanicFloorAdjusted
                            : mrpFilter === 'review'
                              ? r.flaggedForOwnerReview
                              : true
                        )
                        .slice(0, 100)
                        .map((r) => (
                          <tr key={r.productId} className="hover:bg-slate-50 dark:hover:bg-zinc-800/50">
                            <td className="py-2.5 px-3">
                              <div className="font-bold text-slate-900 dark:text-white">{r.productName}</div>
                              <div className="text-[11px] font-mono text-slate-500">{r.sku} · {r.productId}</div>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">{fmtInr(r.mrp)}</td>
                            <td className="py-2.5 px-3 text-right font-mono font-bold text-[#12345A] dark:text-blue-300">
                              <span className="inline-flex items-center gap-1">
                                <Lock className="w-3 h-3" />
                                {fmtInr(r.purchasePrice)}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {r.flaggedForOwnerReview ? (
                                <span className="text-red-600 font-semibold">Blocked</span>
                              ) : (
                                <>
                                  <div className="font-bold">{fmtInr(r.retailPrice)}</div>
                                  <div className="text-[10px] text-slate-500">
                                    -{r.retailDiscountPctFromMrp}% · +{fmtInr(r.retailProfit)} ({r.retailProfitPct}%)
                                  </div>
                                </>
                              )}
                            </td>
                            <td className="py-2.5 px-3 text-right font-mono">
                              {r.flaggedForOwnerReview ? (
                                <span className="text-red-600 font-semibold">Blocked</span>
                              ) : (
                                <>
                                  <div className="font-bold">{fmtInr(r.mechanicPrice)}</div>
                                  <div className="text-[10px] text-slate-500">
                                    -{r.mechanicDiscountPctFromMrp}% · +{fmtInr(r.mechanicProfit)} ({r.mechanicProfitPct}%)
                                  </div>
                                </>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              {r.flaggedForOwnerReview ? (
                                <span className="text-red-700 dark:text-red-400 font-semibold flex items-center gap-1">
                                  <XCircle className="w-3.5 h-3.5 shrink-0" />
                                  Owner Review Required (Purchase preserved)
                                </span>
                              ) : r.mechanicFloorAdjusted || r.retailFloorAdjusted ? (
                                <span className="text-amber-700 dark:text-amber-400 font-semibold flex items-center gap-1">
                                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                                  Selling price adjusted to Purchase Price. No profit available.
                                </span>
                              ) : (
                                <span className="text-emerald-700 dark:text-emerald-400 font-semibold flex items-center gap-1">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  Protected Margin OK
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ---------- SUB-TAB 1: OLD STOCK PRICE UPDATE ---------- */}
      {subTab === 'old-stock' && (
        <div className="space-y-4">
          {preview?.sheetWarning && (
            <div className="p-3.5 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600" />
              <div className="space-y-1">
                <div className="font-bold">Google Sheets Preview Notice</div>
                <div>{preview.sheetWarning}</div>
              </div>
            </div>
          )}

          {/* Recalculate Controls */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 flex flex-wrap items-end gap-3 justify-between">
            <div className="flex flex-wrap items-end gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1">
                  Override Retail % (Preview)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={overrideRetailPct}
                  onChange={(e) => setOverrideRetailPct(e.target.value)}
                  placeholder={`Default ${settings.defaultRetailMarginPct}%`}
                  className="w-36 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-slate-600 dark:text-zinc-400 mb-1">
                  Override Mechanic % (Preview)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={overrideMechPct}
                  onChange={(e) => setOverrideMechPct(e.target.value)}
                  placeholder={`Default ${settings.defaultMechanicMarginPct}%`}
                  className="w-36 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </div>
              <button
                type="button"
                onClick={() => void loadOldStockPreview()}
                disabled={loadingPreview}
                className="min-h-[38px] px-4 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {loadingPreview ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Recalculate Preview
              </button>
              {Object.keys(manualOverrides).length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setManualOverrides({});
                    void loadOldStockPreview({ manualMap: {} });
                  }}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                >
                  Reset Overrides
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="px-2.5 py-1 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-[11px] font-bold font-mono text-slate-700 dark:text-zinc-200">
                {settings.roundOffMode === 'NEAREST_1'
                  ? 'Round Off: Nearest ₹1'
                  : settings.roundOffMode === 'NEAREST_5'
                    ? 'Round Off: Nearest ₹5'
                    : settings.roundOffMode === 'NEAREST_10'
                      ? 'Round Off: Nearest ₹10'
                      : 'Round Off: ₹0.00'}
              </span>
              <span className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                Source:{' '}
                <span className="font-bold text-slate-800 dark:text-zinc-200">
                  {preview?.source === 'google_sheets_owner'
                    ? 'Google Sheets (Authenticated)'
                    : preview?.source === 'google_sheets_merged_local'
                      ? 'Google Sheets + Local Mirror'
                      : 'Local Mirror (Preview Only)'}
                </span>
              </span>
            </div>
          </div>

          {/* KPI Summary Strip */}
          {preview && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { label: 'Active Scanned', val: preview.summary.totalScanned, cls: 'text-slate-900 dark:text-zinc-100' },
                { label: 'Eligible Products', val: preview.summary.eligibleCount, cls: 'text-emerald-700 dark:text-emerald-400' },
                { label: 'Price Changes', val: preview.summary.changedCount, cls: 'text-blue-700 dark:text-blue-400' },
                {
                  label: 'MRP Warnings',
                  val:
                    preview.summary.purchaseExceedsMrpCount +
                    preview.summary.retailValidationFailedCount +
                    preview.summary.mechanicValidationFailedCount,
                  cls: 'text-red-700 dark:text-red-400',
                },
                {
                  label: 'Missing Cost / MRP',
                  val: preview.summary.missingPurchaseCount + preview.summary.missingMrpCount,
                  cls: 'text-amber-700 dark:text-amber-400',
                },
                { label: 'Selected to Sync', val: selectedRows.length, cls: 'text-emerald-700 dark:text-emerald-400' },
              ].map((kpi) => (
                <div
                  key={kpi.label}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-3"
                >
                  <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">{kpi.label}</div>
                  <div className={`text-xl font-extrabold font-mono mt-0.5 ${kpi.cls}`}>{kpi.val}</div>
                </div>
              ))}
            </div>
          )}

          {/* Post-Sync Result Card */}
          {lastApplyResult && lastApplyResult.batch && (
            <div className="bg-white dark:bg-zinc-900 border border-emerald-200 dark:border-emerald-900 rounded-2xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-bold text-sm flex flex-wrap items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  <span>Sync Report — {lastApplyResult.batch.batchId}</span>
                  <span
                    className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                      lastApplyResult.batch.sheetsSyncStatus === 'SYNCED'
                        ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                        : lastApplyResult.batch.sheetsSyncStatus === 'FAILED'
                          ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                          : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                    }`}
                  >
                    Sheets: {lastApplyResult.batch.sheetsSyncStatus || (lastApplyResult.batch.failedCount > 0 ? 'PARTIAL' : 'SYNCED')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {(lastApplyResult.batch.sheetsSyncStatus === 'FAILED' ||
                    lastApplyResult.batch.sheetsSyncStatus === 'PARTIAL' ||
                    lastApplyResult.batch.failedCount > 0) && (
                    <button
                      type="button"
                      disabled={retryingSyncId === lastApplyResult.batch.batchId}
                      onClick={() => void handleRetryBatchSheetsSync(lastApplyResult.batch!.batchId)}
                      className="min-h-[34px] px-3 rounded-lg bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${retryingSyncId === lastApplyResult.batch.batchId ? 'animate-spin' : ''}`} />
                      Retry Google Sheets Sync
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setConfirmRollbackBatch(lastApplyResult.batch!)}
                    className="min-h-[34px] px-3 rounded-lg border border-red-300 text-red-700 dark:text-red-400 text-xs font-bold flex items-center gap-1 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Rollback Batch
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950">
                  <div className="text-slate-500">Total Selected</div>
                  <div className="font-mono font-bold text-base">{lastApplyResult.batch.totalSelected}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/30">
                  <div className="text-emerald-700 dark:text-emerald-300">Successfully Updated</div>
                  <div className="font-mono font-bold text-base text-emerald-700 dark:text-emerald-300">
                    {lastApplyResult.batch.updatedCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/30">
                  <div className="text-red-700 dark:text-red-300">Failed Updates</div>
                  <div className="font-mono font-bold text-base text-red-700 dark:text-red-300">
                    {lastApplyResult.batch.failedCount}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950">
                  <div className="text-slate-500">Skipped Products</div>
                  <div className="font-mono font-bold text-base">{lastApplyResult.batch.skippedCount}</div>
                </div>
                <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30">
                  <div className="text-amber-700 dark:text-amber-300">Validation Errors</div>
                  <div className="font-mono font-bold text-base text-amber-700 dark:text-amber-300">
                    {lastApplyResult.batch.validationErrorCount}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Filter Chips & Bulk Action Bar */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {FILTER_OPTIONS.map((opt) => {
                const active = oldStockFilter === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setOldStockFilter(opt.id)}
                    className={`min-h-[32px] px-3 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                      active
                        ? 'bg-emerald-700 border-emerald-700 text-white'
                        : 'bg-slate-50 dark:bg-zinc-950 border-slate-200 dark:border-zinc-700 text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                    }`}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={oldStockSearch}
                  onChange={(e) => setOldStockSearch(e.target.value)}
                  placeholder="Search Product ID, name, SKU, brand..."
                  className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={selectAllEligible}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Select All Eligible
                </button>
                <button
                  type="button"
                  onClick={selectChangedEligible}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Select Changed Only
                </button>
                <button
                  type="button"
                  onClick={clearSelection}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  Clear
                </button>
                <button
                  type="button"
                  disabled={selectedRows.length === 0 || applyingBulk}
                  onClick={() => setConfirmModalOpen(true)}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {applyingBulk ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                  Approve &amp; Sync ({selectedRows.length})
                </button>
              </div>
            </div>

            {/* Preview Table */}
            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-zinc-950 text-[11px] font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-2.5 w-9">Sel</th>
                    <th className="p-2.5">Product ID</th>
                    <th className="p-2.5">Product Name</th>
                    <th className="p-2.5">SKU</th>
                    <th className="p-2.5 text-right">MRP</th>
                    <th className="p-2.5 text-right">Purchase Price</th>
                    <th className="p-2.5 text-right">Old Retail</th>
                    <th className="p-2.5 text-right">New Retail</th>
                    <th className="p-2.5 text-right">Old Mechanic</th>
                    <th className="p-2.5 text-right">New Mechanic</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5 text-right">Round Off</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {loadingPreview && (
                    <tr>
                      <td colSpan={12} className="p-8 text-center text-slate-500">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2" />
                        Reading active products from Google Sheets...
                      </td>
                    </tr>
                  )}
                  {!loadingPreview && filteredRows.length === 0 && (
                    <tr>
                      <td colSpan={12} className="p-8 text-center text-slate-500">
                        No products match the current filter.
                      </td>
                    </tr>
                  )}
                  {!loadingPreview &&
                    filteredRows.slice(0, 300).map((row) => {
                      const checked = selectedPids.has(row.productId);
                      const overrideVal = manualOverrides[row.productId];
                      const errors = row.issues.filter((i) => i.severity === 'error');
                      const warnings = row.issues.filter((i) => i.severity === 'warning');
                      return (
                        <tr
                          key={row.productId || row.sku}
                          className={`hover:bg-slate-50 dark:hover:bg-zinc-800/40 ${
                            errors.length > 0 ? 'bg-red-50/40 dark:bg-red-950/15' : ''
                          }`}
                        >
                          <td className="p-2.5">
                            <input
                              type="checkbox"
                              disabled={!row.isEligible}
                              checked={checked}
                              onChange={() => toggleSelectRow(row)}
                              className="w-4 h-4 accent-emerald-700 cursor-pointer disabled:cursor-not-allowed"
                            />
                          </td>
                          <td className="p-2.5 font-mono text-[11px]">{row.productId || '—'}</td>
                          <td className="p-2.5">
                            <div className="font-semibold text-slate-900 dark:text-zinc-100 max-w-[220px] truncate">
                              {row.productName}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-zinc-400">
                              {row.brand ? `${row.brand} · ` : ''}Stock: {row.currentStock} · {row.marginSource} ({row.retailMarginPct}% / {row.mechanicMarginPct}%)
                            </div>
                          </td>
                          <td className="p-2.5 font-mono text-[11px]">{row.sku || '—'}</td>
                          <td className="p-2.5 text-right font-mono">{row.mrp > 0 ? fmtInr(row.mrp) : 'Missing'}</td>
                          <td className="p-2.5 text-right font-mono">
                            {row.purchasePrice > 0 ? fmtInr(row.purchasePrice) : 'Missing'}
                          </td>
                          <td className="p-2.5 text-right font-mono text-slate-500">{fmtInr(row.oldRetailPrice)}</td>
                          <td className="p-2.5 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={overrideVal?.retailPrice ?? (row.newRetailPrice > 0 ? row.newRetailPrice.toFixed(2) : '')}
                              onChange={(e) => handleInlineOverride(row.productId, 'retailPrice', e.target.value)}
                              className={`w-24 text-right font-mono px-1.5 py-1 rounded border text-[11px] ${
                                row.issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP')
                                  ? 'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                  : row.retailChanged
                                    ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 font-bold'
                                    : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950'
                              }`}
                            />
                          </td>
                          <td className="p-2.5 text-right font-mono text-slate-500">{fmtInr(row.oldMechanicPrice)}</td>
                          <td className="p-2.5 text-right">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={overrideVal?.mechanicPrice ?? (row.newMechanicPrice > 0 ? row.newMechanicPrice.toFixed(2) : '')}
                              onChange={(e) => handleInlineOverride(row.productId, 'mechanicPrice', e.target.value)}
                              className={`w-24 text-right font-mono px-1.5 py-1 rounded border text-[11px] ${
                                row.issues.some((i) => i.code === 'MECHANIC_EXCEEDS_MRP')
                                  ? 'border-red-500 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                                  : row.mechanicChanged
                                    ? 'border-emerald-400 bg-emerald-50/40 dark:bg-emerald-950/20 font-bold'
                                    : 'border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950'
                              }`}
                            />
                          </td>
                          <td className="p-2.5">
                            {errors.length > 0 ? (
                              <div className="space-y-0.5 text-[10px] font-bold text-red-700 dark:text-red-400">
                                {errors.map((err, i) => (
                                  <div key={i} className="flex items-center gap-1">
                                    <XCircle className="w-3 h-3 shrink-0" />
                                    {err.message}
                                  </div>
                                ))}
                              </div>
                            ) : row.hasChange ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="w-3 h-3" /> Ready
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500 font-semibold">No Change</span>
                            )}
                            {warnings.map((w, i) => (
                              <div key={i} className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5">
                                {w.message}
                              </div>
                            ))}
                          </td>
                          <td className="p-2.5 text-right font-mono whitespace-nowrap">
                            <span
                              className={
                                (row.roundOff ?? 0) !== 0
                                  ? 'font-bold text-amber-700 dark:text-amber-400'
                                  : 'text-slate-600 dark:text-zinc-300'
                              }
                            >
                              {fmtInr(row.roundOff ?? 0)}
                            </span>
                            {row.mechanicRoundOff !== undefined && row.mechanicRoundOff !== (row.roundOff ?? 0) && (
                              <div className="text-[10px] text-slate-400">
                                Mech: {fmtInr(row.mechanicRoundOff)}
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
              {filteredRows.length > 300 && (
                <div className="p-2.5 text-center text-[11px] text-slate-500 bg-slate-50 dark:bg-zinc-950 border-t border-slate-200 dark:border-zinc-800">
                  Showing first 300 of {filteredRows.length} rows. Narrow your search or filter to inspect specific items.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ---------- SUB-TAB 2: PRICING SETTINGS ---------- */}
      {subTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleSaveGlobalSettings}
            className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4 h-fit"
          >
            <h3 className="text-sm font-extrabold">Global Default Margin Rules</h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold mb-1">Default Retail Margin (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={globalRetailInput}
                  onChange={(e) => setGlobalRetailInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Default Mechanic Margin (%)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  required
                  value={globalMechInput}
                  onChange={(e) => setGlobalMechInput(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-900 text-xs">
              <div className="font-bold text-emerald-900 dark:text-emerald-200 mb-1">Live Example (Purchase ₹100.00)</div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-emerald-800 dark:text-emerald-300">
                <span>Cost ₹100.00</span>
                <ArrowRight className="w-3 h-3" />
                <span>Retail {fmtInr(exampleRetail)}</span>
                <span>·</span>
                <span>Mechanic {fmtInr(exampleMech)}</span>
                <span>·</span>
                <span>Round Off: {fmtInr(exampleRoundOff)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">
                Minimum Margin Protection Floor (%)
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                max="80"
                value={minMarginFloorInput}
                onChange={(e) => setMinMarginFloorInput(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Prevents Mechanic or Retail rates from dropping below Cost + {minMarginFloorInput || 0}% margin during pricing updates and loyalty wallet redemptions.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Currency Precision</label>
              <select
                value={precisionInput}
                onChange={(e) => setPrecisionInput(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="2">2 Decimal Places (₹125.50)</option>
                <option value="0">Whole Rupees (₹126)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold mb-1">Round Off Rule</label>
              <select
                value={roundOffModeInput}
                onChange={(e) => setRoundOffModeInput(e.target.value as PriceRoundOffMode)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="NONE">Disabled — Round Off: ₹0.00 (Default, exact 2 decimals)</option>
                <option value="NEAREST_1">Nearest ₹1 (Explicit Owner opt-in)</option>
                <option value="NEAREST_5">Nearest ₹5 (Explicit Owner opt-in)</option>
                <option value="NEAREST_10">Nearest ₹10 (Explicit Owner opt-in)</option>
              </select>
            </div>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 cursor-pointer">
              <div>
                <div className="text-xs font-bold">Automatic Price Calculation</div>
                <div className="text-[11px] text-slate-500">Auto-compute Retail &amp; Mechanic prices on purchase entry.</div>
              </div>
              <input
                type="checkbox"
                checked={autoCalcInput}
                onChange={(e) => setAutoCalcInput(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
            </label>

            <div className="flex items-center justify-between gap-3 p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20">
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Lock className="w-3.5 h-3.5 text-emerald-700" />
                  Owner Approval Required (Bulk)
                </div>
                <div className="text-[11px] text-slate-600 dark:text-zinc-400">
                  Always enabled for safety. Margin edits never auto-update existing prices.
                </div>
              </div>
              <span className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-400">LOCKED ON</span>
            </div>

            <button
              type="submit"
              disabled={savingSettings}
              className="w-full min-h-[44px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              Save Global Pricing Settings
            </button>
          </form>

          <div className="lg:col-span-7 space-y-5">
            {/* Category-wise Margins */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold">Category-wise Margin Rules (Priority #2)</h3>
              <form onSubmit={handleAddCategoryMargin} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  list="kms-known-categories"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  placeholder="Category (e.g. Engine Oil)"
                  className="sm:col-span-4 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
                <datalist id="kms-known-categories">
                  {availableCategories.map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newCategoryRetail}
                  onChange={(e) => setNewCategoryRetail(e.target.value)}
                  placeholder="Retail"
                  className="sm:col-span-2 min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newCategoryMech}
                  onChange={(e) => setNewCategoryMech(e.target.value)}
                  placeholder="Mech"
                  className="sm:col-span-2 min-h-[38px] px-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <select
                  value={newCategoryMode}
                  onChange={(e) => setNewCategoryMode(e.target.value as any)}
                  className="sm:col-span-2 min-h-[38px] px-1.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-[10px]"
                >
                  <option value="PERCENTAGE_MARGIN">Percentage %</option>
                  <option value="FIXED_MARKUP">Fixed ₹</option>
                </select>
                <button
                  type="submit"
                  disabled={savingCategory || !newCategoryName.trim()}
                  className="sm:col-span-2 min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Save
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {(settings.categoryMargins || []).length === 0 && (
                  <div className="text-xs text-slate-500 py-3">No category-wise overrides configured.</div>
                )}
                {(settings.categoryMargins || []).map((cm) => (
                  <div key={cm.category} className="py-2 flex items-center justify-between text-xs">
                    <div className="flex items-center gap-2">
                      <span className="font-bold">{cm.category}</span>
                      <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300">
                        {cm.calculationMode === 'FIXED_MARKUP' ? 'Fixed Markup' : 'Percentage'}
                      </span>
                    </div>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-slate-600 dark:text-zinc-300">
                        Retail {cm.retailMarginPct}{cm.calculationMode === 'FIXED_MARKUP' ? '₹' : '%'} · Mech {cm.mechanicMarginPct}{cm.calculationMode === 'FIXED_MARKUP' ? '₹' : '%'}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteCategoryMargin(cm.category)}
                        className="text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Brand-wise Margins */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold">Brand-wise Margin Rules (Priority #3)</h3>
              <form onSubmit={handleAddBrandMargin} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  list="kms-known-brands"
                  value={newBrandName}
                  onChange={(e) => setNewBrandName(e.target.value)}
                  placeholder="Brand name (e.g. Amaron)"
                  className="sm:col-span-5 min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
                <datalist id="kms-known-brands">
                  {availableBrands.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newBrandRetail}
                  onChange={(e) => setNewBrandRetail(e.target.value)}
                  placeholder="Retail %"
                  className="sm:col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newBrandMech}
                  onChange={(e) => setNewBrandMech(e.target.value)}
                  placeholder="Mech %"
                  className="sm:col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={savingBrand || !newBrandName.trim()}
                  className="sm:col-span-3 min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Save Brand
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {settings.brandMargins.length === 0 && (
                  <div className="text-xs text-slate-500 py-3">No brand-wise overrides configured.</div>
                )}
                {settings.brandMargins.map((bm) => (
                  <div key={bm.brand} className="py-2 flex items-center justify-between text-xs">
                    <span className="font-bold">{bm.brand}</span>
                    <div className="flex items-center gap-4">
                      <span className="font-mono text-slate-600 dark:text-zinc-300">
                        Retail {bm.retailMarginPct}% · Mechanic {bm.mechanicMarginPct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteBrandMargin(bm.brand)}
                        className="text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Product-wise Margins */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-extrabold">Product-wise Custom Margin Rules (Priority #1)</h3>
              <input
                type="text"
                value={prodMarginQuery}
                onChange={(e) => setProdMarginQuery(e.target.value)}
                placeholder="Filter product list by Product ID, Name, or SKU..."
                className="w-full min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
              <form onSubmit={handleAddProductMargin} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <select
                  value={newProdMarginId}
                  onChange={(e) => setNewProdMarginId(e.target.value)}
                  className="sm:col-span-5 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                >
                  <option value="">Select Product...</option>
                  {productMarginCandidates.map((p) => (
                    <option key={p.Product_ID} value={p.Product_ID}>
                      {p.Product_Name} ({p.SKU})
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newProdRetail}
                  onChange={(e) => setNewProdRetail(e.target.value)}
                  placeholder="Retail %"
                  className="sm:col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={newProdMech}
                  onChange={(e) => setNewProdMech(e.target.value)}
                  placeholder="Mech %"
                  className="sm:col-span-2 min-h-[38px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <button
                  type="submit"
                  disabled={savingProdMargin || !newProdMarginId}
                  className="sm:col-span-3 min-h-[38px] px-3 rounded-xl bg-slate-900 dark:bg-zinc-100 text-white dark:text-zinc-900 text-xs font-bold flex items-center justify-center gap-1 cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" /> Save Product
                </button>
              </form>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-60 overflow-y-auto">
                {settings.productMargins.length === 0 && (
                  <div className="text-xs text-slate-500 py-3">No product-specific overrides configured.</div>
                )}
                {settings.productMargins.map((pm) => (
                  <div key={pm.productId} className="py-2 flex items-center justify-between text-xs gap-2">
                    <div className="min-w-0">
                      <div className="font-bold truncate">{pm.productName || pm.productId}</div>
                      <div className="font-mono text-[10px] text-slate-500">{pm.productId} · {pm.sku}</div>
                    </div>
                    <div className="flex items-center gap-4 shrink-0">
                      <span className="font-mono text-slate-600 dark:text-zinc-300">
                        Retail {pm.retailMarginPct}% · Mechanic {pm.mechanicMarginPct}%
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleDeleteProductMargin(pm.productId)}
                        className="text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------- SUB-TAB 3: PRICE HISTORY & AUDIT LOG ---------- */}
      {subTab === 'history' && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-sm font-extrabold">Price History &amp; Audit Log</h3>
            <button
              type="button"
              onClick={async () => {
                try {
                  const params = new URLSearchParams();
                  if (histQuery.trim()) params.set('q', histQuery.trim());
                  if (histBrand) params.set('brand', histBrand);
                  if (histType) params.set('updateType', histType);
                  if (histStatus) params.set('approvalStatus', histStatus);
                  if (histFrom) params.set('dateFrom', histFrom);
                  if (histTo) params.set('dateTo', histTo);
                  const qs = params.toString();
                  const res = await fetch(
                    `/api/owner/pricing/history/export${qs ? `?${qs}` : ''}`,
                    { headers: authHeaders() }
                  );
                  if (res.status === 401 || res.status === 403) {
                    onLogout();
                    return;
                  }
                  if (!res.ok) {
                    setBanner({ type: 'err', text: 'Failed to export price history CSV.' });
                    return;
                  }
                  const blob = await res.blob();
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement('a');
                  a.href = url;
                  a.download = `kms-price-history-${new Date().toISOString().slice(0, 10)}.csv`;
                  document.body.appendChild(a);
                  a.click();
                  a.remove();
                  URL.revokeObjectURL(url);
                } catch {
                  setBanner({ type: 'err', text: 'Unable to export price history CSV.' });
                }
              }}
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold flex items-center gap-1.5 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" /> Export CSV
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2">
            <input
              type="text"
              value={histQuery}
              onChange={(e) => setHistQuery(e.target.value)}
              placeholder="Product / SKU / Batch ID"
              className="min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            />
            <select
              value={histBrand}
              onChange={(e) => setHistBrand(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            >
              <option value="">All Brands</option>
              {availableBrands.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
            <select
              value={histType}
              onChange={(e) => setHistType(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            >
              <option value="">All Update Types</option>
              <option value="Old Stock Bulk Price Update">Old Stock Bulk Price Update</option>
              <option value="New Purchase Entry">New Purchase Entry</option>
              <option value="Manual Owner Price Adjustment">Manual Owner Price Adjustment</option>
              <option value="Price Rollback">Price Rollback</option>
            </select>
            <select
              value={histStatus}
              onChange={(e) => setHistStatus(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            >
              <option value="">All Statuses</option>
              <option value="APPROVED">Approved</option>
              <option value="ROLLED_BACK">Rolled Back</option>
              <option value="FAILED">Failed</option>
            </select>
            <input
              type="date"
              value={histFrom}
              onChange={(e) => setHistFrom(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            />
            <input
              type="date"
              value={histTo}
              onChange={(e) => setHistTo(e.target.value)}
              className="min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            />
          </div>

          <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
            <table className="w-full text-[11px] text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-zinc-950 font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                <tr>
                  <th className="p-2.5">Date</th>
                  <th className="p-2.5">Product / SKU</th>
                  <th className="p-2.5 text-right">Purchase Used</th>
                  <th className="p-2.5 text-right">MRP</th>
                  <th className="p-2.5 text-right">Retail (Old → New)</th>
                  <th className="p-2.5 text-right">Mechanic (Old → New)</th>
                  <th className="p-2.5">Type / By</th>
                  <th className="p-2.5">Approval / Sync</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {loadingHistory && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">Loading history...</td>
                  </tr>
                )}
                {!loadingHistory && history.length === 0 && (
                  <tr>
                    <td colSpan={8} className="p-6 text-center text-slate-500">No price history records yet.</td>
                  </tr>
                )}
                {!loadingHistory &&
                  history.map((h) => (
                    <tr key={h.historyId}>
                      <td className="p-2.5 font-mono whitespace-nowrap">
                        {new Date(h.approvalDate).toLocaleString()}
                      </td>
                      <td className="p-2.5">
                        <div className="font-bold">{h.productName}</div>
                        <div className="font-mono text-[10px] text-slate-500">{h.productId} · {h.sku}</div>
                      </td>
                      <td className="p-2.5 text-right font-mono">{fmtInr(h.purchasePriceUsed)}</td>
                      <td className="p-2.5 text-right font-mono">{fmtInr(h.mrp)}</td>
                      <td className="p-2.5 text-right font-mono">
                        {fmtInr(h.previousRetailPrice)} → <span className="font-bold">{fmtInr(h.newRetailPrice)}</span>
                      </td>
                      <td className="p-2.5 text-right font-mono">
                        {fmtInr(h.previousMechanicPrice)} → <span className="font-bold">{fmtInr(h.newMechanicPrice)}</span>
                      </td>
                      <td className="p-2.5">
                        <div className="font-semibold">{h.updateType}</div>
                        <div className="text-[10px] text-slate-500">by {h.updatedBy} ({h.retailMarginPct}% / {h.mechanicMarginPct}%)</div>
                      </td>
                      <td className="p-2.5">
                        <div className="font-bold">{h.approvalStatus}</div>
                        <div className="text-[10px] text-slate-500">Sheets: {h.sheetsSyncStatus}</div>
                        {h.errorDetails && (
                          <div className="text-[10px] text-red-600 max-w-[200px]">{h.errorDetails}</div>
                        )}
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ---------- SUB-TAB 4: BATCHES & ROLLBACK ---------- */}
      {subTab === 'rollback' && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-extrabold">Bulk Update Batches &amp; Rollback</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Rollback restores previous Retail_Price and Mechanic_Price by Product_ID. MRP, Purchase Price &amp; Stock are never touched.
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadBatches()}
              className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>

          {loadingBatches && <div className="text-xs text-slate-500 py-4">Loading batches...</div>}
          {!loadingBatches && batches.length === 0 && (
            <div className="text-xs text-slate-500 py-6 text-center">No bulk price update batches recorded yet.</div>
          )}
          <div className="space-y-3">
            {batches.map((b) => (
              <div
                key={b.batchId}
                className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950 flex flex-wrap items-center justify-between gap-4"
              >
                <div className="space-y-1 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-sm">{b.batchId}</span>
                    {b.pricingVersion ? (
                      <span className="px-1.5 py-0.5 rounded bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 font-mono text-[10px] font-bold">
                        v{b.pricingVersion}
                      </span>
                    ) : null}
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-extrabold ${
                        b.sheetsSyncStatus === 'SYNCED'
                          ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                          : b.sheetsSyncStatus === 'FAILED'
                            ? 'bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300'
                            : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                      }`}
                    >
                      Sheets: {b.sheetsSyncStatus || (b.failedCount > 0 ? 'PARTIAL' : 'SYNCED')}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-zinc-400">
                    {new Date(b.createdAt).toLocaleString()} · Approved by <span className="font-semibold">{b.performedBy}</span> · Batch Status:{' '}
                    <span className="font-bold">{b.status}</span>
                  </div>
                  <div className="font-mono text-[11px] text-slate-600 dark:text-zinc-300">
                    Selected: {b.totalSelected} · Updated: {b.updatedCount} · Failed: {b.failedCount} · Skipped: {b.skippedCount} · Validation Errors: {b.validationErrorCount}
                  </div>
                  {b.rolledBackAt && (
                    <div className="text-[11px] text-amber-700 dark:text-amber-400 font-semibold">
                      Rolled back on {new Date(b.rolledBackAt).toLocaleString()} by {b.rolledBackBy}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {(b.sheetsSyncStatus === 'FAILED' || b.sheetsSyncStatus === 'PARTIAL' || b.failedCount > 0) &&
                    b.status !== 'ROLLED_BACK' && (
                      <button
                        type="button"
                        disabled={retryingSyncId === b.batchId}
                        onClick={() => void handleRetryBatchSheetsSync(b.batchId)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${retryingSyncId === b.batchId ? 'animate-spin' : ''}`} />
                        Retry Sheets Sync
                      </button>
                    )}
                  <button
                    type="button"
                    disabled={rollingBackId === b.batchId || b.status === 'ROLLED_BACK'}
                    onClick={() => setConfirmRollbackBatch(b)}
                    className="min-h-[38px] px-4 rounded-xl border border-red-300 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {rollingBackId === b.batchId ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                    {b.status === 'ROLLED_BACK' ? 'Rolled Back' : 'Rollback Prices'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ---------- APPROVAL CONFIRMATION MODAL ---------- */}
      {confirmModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-emerald-700" />
              Confirm Approved Google Sheets Price Sync
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              You are approving <span className="font-bold">{selectedRows.length}</span> product(s). ONLY{' '}
              <code className="font-mono font-bold">Retail_Price</code> and{' '}
              <code className="font-mono font-bold">Mechanic_Price</code> will be updated in Google Sheets PRODUCTS tab, matched strictly by <code className="font-mono font-bold">Product_ID</code>.
              MRP, Purchase Price, SKU, Stock, Category, and Images remain untouched. A full backup will be created before writing.
            </p>
            <div>
              <label className="block text-xs font-semibold mb-1">Approval Note (optional)</label>
              <input
                type="text"
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="e.g. Q4 margin refresh"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmModalOpen(false)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleApproveAndSync()}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
              >
                Approve &amp; Write to Google Sheets
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ---------- ROLLBACK CONFIRMATION MODAL ---------- */}
      {confirmRollbackBatch && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl">
            <h3 className="text-base font-extrabold flex items-center gap-2 text-red-700 dark:text-red-400">
              <RotateCcw className="w-5 h-5" />
              Confirm Price Rollback
            </h3>
            <p className="text-xs text-slate-600 dark:text-zinc-300">
              Restore previous Retail_Price and Mechanic_Price for{' '}
              <span className="font-bold">{confirmRollbackBatch.backupRecords?.length || 0}</span> product(s) from batch{' '}
              <code className="font-mono font-bold">{confirmRollbackBatch.batchId}</code>? MRP, Purchase Price, and Stock will NOT be modified.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmRollbackBatch(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => void handleConfirmRollback()}
                className="min-h-[38px] px-4 rounded-xl bg-red-600 hover:bg-red-700 text-white text-xs font-bold cursor-pointer"
              >
                Confirm Rollback
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
