import {
  BatteryCharging,
  CalendarClock,
  CheckCircle2,
  Clock,
  History,
  RefreshCw,
  ScanLine,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  BatterySerialAuditRecord,
  BatterySerialRecord,
} from '../types';
import {
  formatWarrantyMonthsLabel,
  normalizeSerialNumber,
  type WarrantyHealthStatus,
} from '../utils/batterySerials';
import { BarcodeScannerModal } from './BarcodeScannerModal';

interface EnrichedBatterySerial extends BatterySerialRecord {
  warrantyHealth: WarrantyHealthStatus;
  daysRemaining: number | null;
}

interface BatteryProductOption {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand: string;
  Current_Stock: number;
  inStockSerialCount: number;
}

interface BatterySerialSummary {
  total: number;
  inStock: number;
  sold: number;
  activeWarranty: number;
  expiringSoon: number;
  expired: number;
}

interface BatterySerialsPanelProps {
  authHeaders: () => Record<string, string>;
  onUnauthorized: () => void;
  onJumpToPurchase?: (productId: string) => void;
}

type RegisterSubTab = 'ALL' | 'IN_STOCK' | 'SOLD' | 'WARRANTY' | 'AUDIT';

export function BatterySerialsPanel({
  authHeaders,
  onUnauthorized,
  onJumpToPurchase,
}: BatterySerialsPanelProps) {
  const [subTab, setSubTab] = useState<RegisterSubTab>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [productFilter, setProductFilter] = useState('');
  const [warrantySubFilter, setWarrantySubFilter] = useState<
    'WITH_WARRANTY' | 'EXPIRING_SOON' | 'EXPIRED' | 'ACTIVE'
  >('WITH_WARRANTY');
  const [auditActionFilter, setAuditActionFilter] = useState('ALL');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [serials, setSerials] = useState<EnrichedBatterySerial[]>([]);
  const [auditLogs, setAuditLogs] = useState<BatterySerialAuditRecord[]>([]);
  const [batteryProducts, setBatteryProducts] = useState<BatteryProductOption[]>([]);
  const [summary, setSummary] = useState<BatterySerialSummary>({
    total: 0,
    inStock: 0,
    sold: 0,
    activeWarranty: 0,
    expiringSoon: 0,
    expired: 0,
  });

  const [scannerOpen, setScannerOpen] = useState(false);

  // Selected serial inspector & warranty edit modal
  const [selectedSerial, setSelectedSerial] = useState<EnrichedBatterySerial | null>(null);
  const [selectedSerialAudit, setSelectedSerialAudit] = useState<BatterySerialAuditRecord[]>([]);
  const [editWarrantyMonths, setEditWarrantyMonths] = useState('24');
  const [editWarrantyStartDate, setEditWarrantyStartDate] = useState('');
  const [savingWarranty, setSavingWarranty] = useState(false);
  const [warrantyFeedback, setWarrantyFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const loadRegisterData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [regRes, audRes] = await Promise.all([
        fetch('/api/owner/battery-serials', {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
        fetch('/api/owner/battery-serials/audit', {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        }),
      ]);
      if (regRes.status === 401 || regRes.status === 403 || audRes.status === 401 || audRes.status === 403) {
        onUnauthorized();
        return;
      }
      const regJson = await regRes.json();
      const audJson = await audRes.json();
      if (!regRes.ok || !regJson.ok) {
        throw new Error(regJson.error || 'Failed to load Battery Serial Register.');
      }
      setSerials(Array.isArray(regJson.serials) ? regJson.serials : []);
      if (regJson.summary) setSummary(regJson.summary);
      setBatteryProducts(Array.isArray(regJson.batteryProducts) ? regJson.batteryProducts : []);
      if (audRes.ok && audJson.ok) {
        setAuditLogs(Array.isArray(audJson.audit) ? audJson.audit : []);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load battery serial data.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onUnauthorized]);

  useEffect(() => {
    void loadRegisterData();
  }, [loadRegisterData]);

  const filteredSerials = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = serials.filter((rec) => {
      if (subTab === 'IN_STOCK' && rec.Stock_Status !== 'IN_STOCK') return false;
      if (subTab === 'SOLD' && rec.Stock_Status !== 'SOLD') return false;
      if (subTab === 'WARRANTY') {
        if (rec.Stock_Status !== 'SOLD') return false;
        if (warrantySubFilter === 'EXPIRING_SOON' && rec.warrantyHealth !== 'EXPIRING_SOON') return false;
        if (warrantySubFilter === 'EXPIRED' && rec.warrantyHealth !== 'EXPIRED') return false;
        if (warrantySubFilter === 'ACTIVE' && rec.warrantyHealth !== 'ACTIVE') return false;
      }
      if (productFilter && rec.Product_ID !== productFilter) return false;
      if (!q) return true;
      const hay = [
        rec.Serial_Number,
        rec.Product_Name,
        rec.SKU,
        rec.Brand,
        rec.Purchase_Invoice_Number,
        rec.Supplier,
        rec.Sale_Invoice_Number || '',
        rec.Customer_Name || '',
        rec.Customer_Mobile || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });

    if (subTab === 'WARRANTY') {
      return [...list].sort((a, b) => {
        const aDays = a.daysRemaining ?? 999999;
        const bDays = b.daysRemaining ?? 999999;
        return aDays - bDays;
      });
    }
    return list;
  }, [serials, subTab, warrantySubFilter, productFilter, searchQuery]);

  const filteredAuditLogs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return auditLogs.filter((entry) => {
      if (auditActionFilter !== 'ALL' && entry.Action !== auditActionFilter) return false;
      if (productFilter && entry.Product_ID !== productFilter) return false;
      if (!q) return true;
      const hay = [
        entry.Serial_Number,
        entry.SKU,
        entry.Invoice_No || '',
        entry.Party_Name || '',
        entry.Party_Mobile || '',
        entry.Details,
        entry.Performed_By,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [auditLogs, auditActionFilter, productFilter, searchQuery]);

  async function openSerialInspector(rec: EnrichedBatterySerial) {
    setSelectedSerial(rec);
    setEditWarrantyMonths(rec.Warranty_Months ? String(rec.Warranty_Months) : '0');
    setEditWarrantyStartDate(rec.Warranty_Start_Date || rec.Sale_Date || '');
    setWarrantyFeedback(null);
    setSelectedSerialAudit(auditLogs.filter((a) => a.Serial_ID === rec.Serial_ID));
    try {
      const res = await fetch(
        `/api/owner/battery-serials/audit?serialId=${encodeURIComponent(rec.Serial_ID)}`,
        {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      const data = await res.json();
      if (res.ok && data.ok && Array.isArray(data.audit)) {
        setSelectedSerialAudit(data.audit);
      }
    } catch {
      // Fallback to already-loaded audit logs
    }
  }

  async function handleSaveWarranty(e: FormEvent) {
    e.preventDefault();
    if (!selectedSerial) return;
    setSavingWarranty(true);
    setWarrantyFeedback(null);
    try {
      const res = await fetch(
        `/api/owner/battery-serials/${encodeURIComponent(selectedSerial.Serial_ID)}/warranty`,
        {
          method: 'PATCH',
          headers: authHeaders(),
          credentials: 'same-origin',
          body: JSON.stringify({
            warrantyMonths: Number(editWarrantyMonths || 0),
            warrantyStartDate: editWarrantyStartDate.trim() || undefined,
          }),
        }
      );
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update warranty details.');
      }
      setSelectedSerial(data.serial);
      setWarrantyFeedback({ type: 'ok', text: 'Warranty coverage and expiry date updated.' });
      await loadRegisterData();
      const audRes = await fetch(
        `/api/owner/battery-serials/audit?serialId=${encodeURIComponent(selectedSerial.Serial_ID)}`,
        {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );
      const audJson = await audRes.json();
      if (audRes.ok && audJson.ok && Array.isArray(audJson.audit)) {
        setSelectedSerialAudit(audJson.audit);
      }
    } catch (err) {
      setWarrantyFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save warranty update.',
      });
    } finally {
      setSavingWarranty(false);
    }
  }

  function renderWarrantyLabel(rec: EnrichedBatterySerial) {
    if (rec.Stock_Status !== 'SOLD') {
      return (
        <span className="text-xs text-slate-500 dark:text-zinc-400">
          {rec.Warranty_Months ? `Default ${rec.Warranty_Months}m · Starts on sale` : 'Starts on sale'}
        </span>
      );
    }
    if (!rec.Warranty_Expiry_Date) {
      return <span className="text-xs text-slate-500 dark:text-zinc-400">No Warranty</span>;
    }
    if (rec.warrantyHealth === 'EXPIRED') {
      return (
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-red-700 dark:text-red-400 flex items-center gap-1">
            <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            Expired ({Math.abs(rec.daysRemaining ?? 0)}d ago)
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
            {formatWarrantyMonthsLabel(rec.Warranty_Months)} · Exp {rec.Warranty_Expiry_Date}
          </div>
        </div>
      );
    }
    if (rec.warrantyHealth === 'EXPIRING_SOON') {
      return (
        <div className="space-y-0.5">
          <div className="text-xs font-bold text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <CalendarClock className="w-3.5 h-3.5 shrink-0" />
            Expiring in {rec.daysRemaining}d
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
            {formatWarrantyMonthsLabel(rec.Warranty_Months)} · Exp {rec.Warranty_Expiry_Date}
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-0.5">
        <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
          Active ({rec.daysRemaining}d left)
        </div>
        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
          {formatWarrantyMonthsLabel(rec.Warranty_Months)} · Exp {rec.Warranty_Expiry_Date}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
            Total Tracked Batteries
          </div>
          <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{summary.total}</div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">In Stock</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {summary.inStock}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">Sold</div>
          <div className="text-2xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white mt-1">
            {summary.sold}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
            Warranty Expiring (≤30d)
          </div>
          <div
            className={`text-2xl font-extrabold font-mono tabular-nums mt-1 ${
              summary.expiringSoon > 0 ? 'text-amber-700 dark:text-amber-400' : ''
            }`}
          >
            {summary.expiringSoon}
          </div>
        </div>
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 col-span-2 lg:col-span-1">
          <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
            Warranty Expired
          </div>
          <div
            className={`text-2xl font-extrabold font-mono tabular-nums mt-1 ${
              summary.expired > 0 ? 'text-red-700 dark:text-red-400' : ''
            }`}
          >
            {summary.expired}
          </div>
        </div>
      </div>

      {/* Main Register Card */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold flex items-center gap-2">
              <BatteryCharging className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Battery Serial Number Register &amp; Warranty Tracking
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Tracks serialized battery units only. Oils, tyres, and general spare parts remain untracked.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadRegisterData()}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {/* Sub-view Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-zinc-800 pb-3">
          {(
            [
              { id: 'ALL', label: `All Register (${summary.total})` },
              { id: 'IN_STOCK', label: `In Stock (${summary.inStock})` },
              { id: 'SOLD', label: `Sold (${summary.sold})` },
              {
                id: 'WARRANTY',
                label:
                  summary.expiringSoon > 0
                    ? `Warranty Expiry (${summary.expiringSoon} soon)`
                    : 'Warranty Expiry',
              },
              { id: 'AUDIT', label: `Audit History (${auditLogs.length})` },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold transition-colors cursor-pointer ${
                subTab === item.id
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* Search & Filters */}
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-6 relative flex gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search serial number, SKU, brand, invoice no, customer name or mobile..."
                className="w-full min-h-[42px] pl-10 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  aria-label="Clear battery serial search"
                  className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="min-h-[42px] px-3.5 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <ScanLine className="w-4 h-4" />
              Scan
            </button>
          </div>

          <div className="md:col-span-3">
            <select
              value={productFilter}
              onChange={(e) => setProductFilter(e.target.value)}
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            >
              <option value="">All Battery Models ({batteryProducts.length})</option>
              {batteryProducts.map((bp) => (
                <option key={bp.Product_ID} value={bp.Product_ID}>
                  {bp.Product_Name} ({bp.SKU}) · {bp.inStockSerialCount} IN STOCK
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            {subTab === 'WARRANTY' ? (
              <select
                value={warrantySubFilter}
                onChange={(e) =>
                  setWarrantySubFilter(
                    e.target.value as 'WITH_WARRANTY' | 'EXPIRING_SOON' | 'EXPIRED' | 'ACTIVE'
                  )
                }
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="WITH_WARRANTY">All Sold Units</option>
                <option value="EXPIRING_SOON">Expiring Soon (≤ 30 days)</option>
                <option value="EXPIRED">Expired</option>
                <option value="ACTIVE">Active (&gt; 30 days)</option>
              </select>
            ) : subTab === 'AUDIT' ? (
              <select
                value={auditActionFilter}
                onChange={(e) => setAuditActionFilter(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="ALL">All Audit Actions</option>
                <option value="PURCHASE_ADDED">Purchase Added</option>
                <option value="SOLD">Sold</option>
                <option value="SALE_CANCELLED_RESTORED">Sale Cancelled / Restored</option>
                <option value="WARRANTY_UPDATED">Warranty Updated</option>
                <option value="PURCHASE_DELETED">Purchase Deleted</option>
              </select>
            ) : (
              <div className="min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex items-center text-xs text-slate-600 dark:text-zinc-300 font-mono tabular-nums">
                Showing {filteredSerials.length} unit{filteredSerials.length === 1 ? '' : 's'}
              </div>
            )}
          </div>
        </div>

        {error && (
          <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {/* Register / Warranty Views */}
        {subTab !== 'AUDIT' ? (
          filteredSerials.length === 0 ? (
            <div className="py-10 text-center space-y-2">
              <BatteryCharging className="w-8 h-8 text-slate-300 dark:text-zinc-700 mx-auto" />
              <div className="text-sm font-semibold text-slate-700 dark:text-zinc-300">
                No battery serial records match the current filter.
              </div>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Record a Purchase Entry for a battery product to add serialized units to stock.
              </p>
              {batteryProducts.length > 0 && onJumpToPurchase && (
                <button
                  type="button"
                  onClick={() => onJumpToPurchase(batteryProducts[0].Product_ID)}
                  className="mt-2 min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  Record Battery Purchase
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400 font-bold">
                    <th className="py-3 px-3.5">Serial Number &amp; Brand</th>
                    <th className="py-3 px-3.5">Battery Product</th>
                    <th className="py-3 px-3.5">Status</th>
                    <th className="py-3 px-3.5">Purchase Details</th>
                    <th className="py-3 px-3.5">Sale &amp; Customer</th>
                    <th className="py-3 px-3.5">Warranty</th>
                    <th className="py-3 px-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {filteredSerials.map((rec) => (
                    <tr
                      key={rec.Serial_ID}
                      className="hover:bg-slate-50/70 dark:hover:bg-zinc-800/40 transition-colors"
                    >
                      <td className="py-3 px-3.5 align-top">
                        <div className="font-mono font-extrabold text-sm text-slate-900 dark:text-white">
                          {rec.Serial_Number}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          Brand: {rec.Brand}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 align-top">
                        <div className="font-bold text-slate-900 dark:text-white">{rec.Product_Name}</div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 mt-0.5">
                          {rec.SKU} · {rec.Product_ID}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 align-top">
                        <span
                          className={`font-mono font-bold text-[11px] ${
                            rec.Stock_Status === 'IN_STOCK'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-800 dark:text-zinc-200'
                          }`}
                        >
                          {rec.Stock_Status}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 align-top">
                        <div className="font-mono font-semibold">{rec.Purchase_Invoice_Number}</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                          {rec.Supplier} · {rec.Purchase_Date} · ₹{Number(rec.Purchase_Price || 0).toFixed(2)}
                        </div>
                      </td>
                      <td className="py-3 px-3.5 align-top">
                        {rec.Stock_Status === 'SOLD' ? (
                          <div>
                            <div className="font-mono font-semibold">{rec.Sale_Invoice_Number}</div>
                            <div className="text-[11px] text-slate-700 dark:text-zinc-300 mt-0.5">
                              {rec.Customer_Name}
                              {rec.Customer_Mobile ? ` · ${rec.Customer_Mobile}` : ''}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                              {rec.Sale_Date}
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 dark:text-zinc-500">—</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 align-top">{renderWarrantyLabel(rec)}</td>
                      <td className="py-3 px-3.5 align-top text-right">
                        <button
                          type="button"
                          onClick={() => void openSerialInspector(rec)}
                          className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <History className="w-3.5 h-3.5" />
                          Inspect &amp; Warranty
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : /* AUDIT HISTORY VIEW */
        filteredAuditLogs.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-zinc-400">
            No battery serial audit history entries recorded yet.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
            {filteredAuditLogs.map((entry) => (
              <div key={entry.Audit_ID} className="p-3.5 flex flex-wrap items-start justify-between gap-3 text-xs">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-extrabold text-slate-900 dark:text-white">
                      {entry.Serial_Number}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-bold text-emerald-700 dark:text-emerald-400">
                      {entry.Action}
                    </span>
                    {entry.Invoice_No && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-slate-600 dark:text-zinc-300">
                          {entry.Invoice_No}
                        </span>
                      </>
                    )}
                    {entry.Status_Before && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                          {entry.Status_Before} → {entry.Status_After}
                        </span>
                      </>
                    )}
                  </div>
                  <div className="text-slate-700 dark:text-zinc-300">{entry.Details}</div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    SKU: {entry.SKU} · By: {entry.Performed_By}
                    {entry.Party_Name ? ` · Party: ${entry.Party_Name}` : ''}
                    {entry.Party_Mobile ? ` (${entry.Party_Mobile})` : ''}
                  </div>
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                  {new Date(entry.Created_At).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Serial Inspector & Warranty Editor Modal */}
      {selectedSerial && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs overflow-y-auto p-4 flex items-center justify-center">
          <div className="w-full max-w-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-6">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                  Battery Serial Record · {selectedSerial.Brand}
                </div>
                <h3 className="text-base font-extrabold font-mono text-slate-900 dark:text-white mt-0.5">
                  {selectedSerial.Serial_Number}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedSerial(null)}
                aria-label="Close serial inspector"
                className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-700 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    Purchase Provenance
                  </div>
                  <div className="font-bold text-slate-900 dark:text-white">
                    {selectedSerial.Product_Name}
                  </div>
                  <div className="font-mono text-slate-600 dark:text-zinc-300">
                    SKU: {selectedSerial.SKU} · ID: {selectedSerial.Product_ID}
                  </div>
                  <div>Supplier: {selectedSerial.Supplier}</div>
                  <div className="font-mono">
                    Invoice: {selectedSerial.Purchase_Invoice_Number} · {selectedSerial.Purchase_Date}
                  </div>
                  <div className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                    Cost: ₹{Number(selectedSerial.Purchase_Price || 0).toFixed(2)}
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                    Current Lifecycle Status
                  </div>
                  <div className="text-sm font-extrabold font-mono text-slate-900 dark:text-white">
                    {selectedSerial.Stock_Status}
                  </div>
                  {selectedSerial.Stock_Status === 'SOLD' ? (
                    <>
                      <div>Customer: {selectedSerial.Customer_Name}</div>
                      {selectedSerial.Customer_Mobile && (
                        <div className="font-mono">Mobile: {selectedSerial.Customer_Mobile}</div>
                      )}
                      <div className="font-mono">
                        Sale Invoice: {selectedSerial.Sale_Invoice_Number} ({selectedSerial.Sale_Date})
                      </div>
                    </>
                  ) : (
                    <div className="text-slate-500 dark:text-zinc-400">
                      Unit is currently in stock and available for sale billing.
                    </div>
                  )}
                  <div className="pt-1">{renderWarrantyLabel(selectedSerial)}</div>
                </div>
              </div>

              {/* Warranty Update Form */}
              <form
                onSubmit={handleSaveWarranty}
                className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 space-y-3"
              >
                <div className="font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  Warranty Coverage Settings
                </div>
                {warrantyFeedback && (
                  <div
                    className={`p-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 ${
                      warrantyFeedback.type === 'ok'
                        ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-900'
                        : 'bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 border border-red-200 dark:border-red-900'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    {warrantyFeedback.text}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      Warranty Duration (Months)
                    </label>
                    <select
                      value={editWarrantyMonths}
                      onChange={(e) => setEditWarrantyMonths(e.target.value)}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    >
                      <option value="0">No Warranty (0 Months)</option>
                      <option value="6">6 Months</option>
                      <option value="12">12 Months (1 Year)</option>
                      <option value="18">18 Months</option>
                      <option value="24">24 Months (2 Years)</option>
                      <option value="30">30 Months</option>
                      <option value="36">36 Months (3 Years)</option>
                      <option value="48">48 Months (4 Years)</option>
                      <option value="60">60 Months (5 Years)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      Warranty Start Date (YYYY-MM-DD)
                    </label>
                    <input
                      type="date"
                      value={editWarrantyStartDate}
                      onChange={(e) => setEditWarrantyStartDate(e.target.value)}
                      disabled={selectedSerial.Stock_Status !== 'SOLD' || editWarrantyMonths === '0'}
                      className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono disabled:opacity-50"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={savingWarranty}
                    className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {savingWarranty ? 'Saving...' : 'Update Warranty'}
                  </button>
                </div>
              </form>

              {/* Complete Per-Serial Audit History */}
              <div className="space-y-2">
                <div className="font-bold text-slate-900 dark:text-white">
                  Audit History ({selectedSerialAudit.length})
                </div>
                {selectedSerialAudit.length === 0 ? (
                  <div className="text-slate-500 dark:text-zinc-400">No audit entries found.</div>
                ) : (
                  <div className="max-h-52 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl">
                    {selectedSerialAudit.map((entry) => (
                      <div key={entry.Audit_ID} className="p-3 space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">
                            {entry.Action}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                            {new Date(entry.Created_At).toLocaleString()}
                          </span>
                        </div>
                        <div className="text-slate-700 dark:text-zinc-300">{entry.Details}</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Actor: {entry.Performed_By}
                          {entry.Status_Before ? ` · ${entry.Status_Before} → ${entry.Status_After}` : ''}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      <BarcodeScannerModal
        open={scannerOpen}
        title="Scan Battery Serial to Search"
        subtitle="Scan any battery barcode or QR code to look up stock status, invoice, or warranty."
        onDetected={(code) => {
          setSearchQuery(normalizeSerialNumber(code));
          setScannerOpen(false);
        }}
        onClose={() => setScannerOpen(false)}
      />
    </div>
  );
}
