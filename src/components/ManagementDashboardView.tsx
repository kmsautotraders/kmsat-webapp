import {
  BatteryCharging,
  Boxes,
  CheckCircle2,
  ClipboardList,
  LogOut,
  MessageSquare,
  Package,
  Receipt,
  RefreshCw,
  Search,
  Shield,
  ShieldCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  BatterySerialRecord,
  CustomerEnquiryRecord,
  OrderRequestRecord,
  OwnerCustomerSummary,
  SaleRecord,
  UserSession,
} from '../types';
import { formatInr } from '../utils/currency';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { extractOrderPayload, normalizeOrderList } from '../utils/orderUtils';
import { LanguageToggle } from './LanguageToggle';
import { PWAInstallButton } from './PWAInstallButton';

interface ManagementDashboardViewProps {
  session: UserSession;
  roleScope: 'ADMIN' | 'STAFF';
  onLogout: () => void;
}

interface ManagementOverviewKpis {
  totalProducts: number;
  totalUnits: number;
  lowStockCount: number;
  pendingOrdersCount: number;
  todaySalesCount: number;
  todaySalesTotal: number;
  totalSalesCount: number;
  totalCustomers?: number;
  totalMechanics?: number;
  totalStaff?: number;
  openEnquiriesCount?: number;
}

interface ManagementProductRow {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price?: number;
  Purchase_Price?: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: string;
}

type ManagementTab = 'overview' | 'catalog' | 'orders' | 'sales' | 'batteries' | 'enquiries' | 'verifications';

export function ManagementDashboardView({
  session,
  roleScope,
  onLogout,
}: ManagementDashboardViewProps) {
  const { lang } = usePortalLanguage('management');
  const t = PORTAL_TEXT[lang];
  const isAdmin = roleScope === 'ADMIN';

  const [activeTab, setActiveTab] = useState<ManagementTab>('overview');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kpis, setKpis] = useState<ManagementOverviewKpis | null>(null);
  const [products, setProducts] = useState<ManagementProductRow[]>([]);
  const [orders, setOrders] = useState<OrderRequestRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [serials, setSerials] = useState<Array<Omit<BatterySerialRecord, 'Purchase_Price'> & { Purchase_Price?: number }>>([]);
  const [enquiries, setEnquiries] = useState<CustomerEnquiryRecord[]>([]);
  const [pendingVerifications, setPendingVerifications] = useState<OwnerCustomerSummary[]>([]);
  const [waBusinessNumber, setWaBusinessNumber] = useState('916374381183');
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [rejectReasons, setRejectReasons] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [catalogQuery, setCatalogQuery] = useState('');
  const [serialQuery, setSerialQuery] = useState('');
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);

  const buildHeaders = useCallback((): Record<string, string> => {
    const headers: Record<string, string> = {};
    if (session.csrfToken) headers['X-CSRF-Token'] = session.csrfToken;
    if (session.token) headers.Authorization = `Bearer ${session.token}`;
    return headers;
  }, [session.csrfToken, session.token]);

  const loadTabData = useCallback(
    async (tab: ManagementTab) => {
      setLoading(true);
      setError(null);
      try {
        const headers = buildHeaders();
        const fetchJson = async <T,>(url: string): Promise<T> => {
          const res = await fetch(url, {
            headers,
            credentials: 'same-origin',
            cache: 'no-store',
          });
          if (res.status === 401 || res.status === 403) {
            onLogout();
            throw new Error('Unauthorized session');
          }
          const data = (await res.json()) as T & { ok?: boolean; error?: string };
          if (!res.ok || data.ok === false) {
            throw new Error(data.error || 'Failed to load data');
          }
          return data;
        };

        if (tab === 'overview') {
          const data = await fetchJson<{ kpis: ManagementOverviewKpis }>('/api/management/overview');
          setKpis(data.kpis);
        } else if (tab === 'catalog') {
          const q = catalogQuery.trim();
          const url = q ? `/api/management/products?q=${encodeURIComponent(q)}` : '/api/management/products';
          const data = await fetchJson<{ products: ManagementProductRow[] }>(url);
          setProducts(data.products || []);
        } else if (tab === 'orders') {
          const data = await fetchJson<{ orders?: unknown }>('/api/management/orders');
          setOrders(normalizeOrderList(data.orders));
        } else if (tab === 'sales') {
          const data = await fetchJson<{ sales: SaleRecord[] }>('/api/management/sales');
          setSales(data.sales || []);
        } else if (tab === 'batteries') {
          const q = serialQuery.trim();
          const url = q ? `/api/management/battery-serials?q=${encodeURIComponent(q)}` : '/api/management/battery-serials';
          const data = await fetchJson<{ serials: Array<Omit<BatterySerialRecord, 'Purchase_Price'> & { Purchase_Price?: number }> }>(url);
          setSerials(data.serials || []);
        } else if (tab === 'enquiries' && isAdmin) {
          const data = await fetchJson<{ enquiries: CustomerEnquiryRecord[] }>('/api/management/enquiries');
          setEnquiries(data.enquiries || []);
        } else if (tab === 'verifications' && isAdmin) {
          const data = await fetchJson<{ pending: OwnerCustomerSummary[]; whatsappBusinessNumber?: string }>(
            '/api/owner/customer-verifications/pending'
          );
          setPendingVerifications(Array.isArray(data.pending) ? data.pending : []);
          if (data.whatsappBusinessNumber) setWaBusinessNumber(data.whatsappBusinessNumber);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load dashboard data');
      } finally {
        setLoading(false);
      }
    },
    [buildHeaders, catalogQuery, serialQuery, isAdmin, onLogout]
  );

  useEffect(() => {
    void loadTabData(activeTab);
  }, [activeTab, loadTabData]);

  async function updateOrderStatus(orderId: string, status: OrderRequestRecord['Status']) {
    setBusyOrderId(orderId);
    setError(null);
    try {
      const res = await fetch(`/api/management/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          ...buildHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ status }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string; order?: unknown };
      const updated = extractOrderPayload(data);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update order status');
      }
      if (updated) {
        setOrders((prev) => prev.map((o) => (o && o.Order_ID === orderId ? updated : o)).filter(Boolean));
      } else {
        await loadTabData('orders');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update order status');
    } finally {
      setBusyOrderId(null);
    }
  }

  async function handleVerificationDecision(customer: OwnerCustomerSummary, action: 'VERIFY' | 'REJECT') {
    setVerifyingId(customer.User_ID);
    setError(null);
    setNotice(null);
    try {
      const reason = (rejectReasons[customer.User_ID] || '').trim();
      const res = await fetch(`/api/owner/customers/${encodeURIComponent(customer.User_ID)}/verification`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...buildHeaders(),
        },
        credentials: 'same-origin',
        body: JSON.stringify({ action, ...(action === 'REJECT' && reason ? { reason } : {}) }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = (await res.json()) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to ${action.toLowerCase()} customer.`);
      }
      setPendingVerifications((prev) => prev.filter((c) => c.User_ID !== customer.User_ID));
      setNotice(
        action === 'VERIFY'
          ? `${customer.Full_Name} (${customer.Customer_Code}) marked as Verified.`
          : `${customer.Full_Name} (${customer.Customer_Code}) verification rejected.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update verification status');
    } finally {
      setVerifyingId(null);
    }
  }

  const tabs: Array<{ id: ManagementTab; label: string; icon: typeof Boxes }> = [
    { id: 'overview', label: t.overviewTab, icon: Shield },
    { id: 'catalog', label: t.inventoryTab, icon: Package },
    { id: 'orders', label: t.ordersQueueTab, icon: ClipboardList },
    { id: 'sales', label: t.salesTab, icon: Receipt },
    { id: 'batteries', label: t.batteriesTab, icon: BatteryCharging },
    ...(isAdmin
      ? [
          { id: 'verifications' as const, label: 'Customer Verifications', icon: ShieldCheck },
          { id: 'enquiries' as const, label: t.enquiriesTab, icon: MessageSquare },
        ]
      : []),
  ];

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold truncate text-[#065295] dark:text-[#5EA8EC]">
              {isAdmin ? t.adminDashboardTitle : t.staffDashboardTitle} · KMS Auto Traders
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {t.signedInAs} {session.fullName} (@{session.username}) · {roleScope}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle portal="management" compact />
            <button
              type="button"
              onClick={() => void loadTabData(activeTab)}
              aria-label={t.refresh}
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span className="hidden sm:inline">{t.logout}</span>
            </button>
          </div>
        </div>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 border-t border-slate-100 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto py-2">
          {tabs.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'bg-[#12345A] text-white'
                    : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                {tab.label}
              </button>
            );
          })}
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-5">
        <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-xs text-[#12345A] dark:text-blue-200 font-medium">
          {isAdmin ? t.ownerRestrictedNote : t.staffProtectedNote}
        </div>

        {notice && (
          <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300">
            {notice}
          </div>
        )}

        {error && (
          <div role="alert" className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {activeTab === 'overview' && kpis && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.totalProducts}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums">{kpis.totalProducts}</div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.totalUnits}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums">{kpis.totalUnits}</div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.lowStock}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums text-amber-600 dark:text-amber-400">
                {kpis.lowStockCount}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.pendingOrders}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums text-[#065295] dark:text-[#5EA8EC]">
                {kpis.pendingOrdersCount}
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.todaySales}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                {formatInr(kpis.todaySalesTotal)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                {kpis.todaySalesCount} invoices
              </div>
            </div>
            <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
              <div className="text-xs text-slate-500 dark:text-zinc-400">{t.totalInvoices}</div>
              <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums">{kpis.totalSalesCount}</div>
            </div>
            {isAdmin && (
              <>
                <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5" />
                    {t.customers} / {t.mechanics}
                  </div>
                  <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums">
                    {kpis.totalCustomers ?? 0} / {kpis.totalMechanics ?? 0}
                  </div>
                </div>
                <div className="p-5 rounded-2xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500 dark:text-zinc-400">{t.openEnquiries}</div>
                  <div className="text-2xl font-extrabold mt-1 font-mono tabular-nums">
                    {kpis.openEnquiriesCount ?? 0}
                  </div>
                </div>
              </>
            )}
          </div>
        )}


        {activeTab === 'catalog' && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-2.5">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="search"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder={t.searchCatalogPlaceholder}
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 font-bold">{t.product}</th>
                    <th className="px-4 py-3 font-bold">{t.sku}</th>
                    <th className="px-4 py-3 font-bold">{t.category}</th>
                    <th className="px-4 py-3 font-bold text-right">{t.mrp}</th>
                    <th className="px-4 py-3 font-bold text-right">{t.retail}</th>
                    {isAdmin && <th className="px-4 py-3 font-bold text-right">{t.mechanic}</th>}
                    {isAdmin && <th className="px-4 py-3 font-bold text-right">{t.purchase}</th>}
                    <th className="px-4 py-3 font-bold text-right">{t.stock}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {products.length === 0 ? (
                    <tr>
                      <td colSpan={isAdmin ? 8 : 6} className="px-4 py-8 text-center text-slate-500">
                        {t.noRecords}
                      </td>
                    </tr>
                  ) : (
                    products.map((p) => (
                      <tr key={p.Product_ID} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                        <td className="px-4 py-3 font-semibold">{p.Product_Name}</td>
                        <td className="px-4 py-3 font-mono text-slate-500">{p.SKU}</td>
                        <td className="px-4 py-3 text-slate-500">{p.Category}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatInr(p.MRP)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                          {formatInr(p.Retail_Price)}
                        </td>
                        {isAdmin && (
                          <td className="px-4 py-3 text-right font-mono tabular-nums">
                            {formatInr(p.Mechanic_Price ?? 0)}
                          </td>
                        )}
                        {isAdmin && (
                          <td className="px-4 py-3 text-right font-mono tabular-nums text-slate-500">
                            {formatInr(p.Purchase_Price ?? 0)}
                          </td>
                        )}
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                          {p.Current_Stock}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'orders' && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">{t.orderNo}</th>
                  <th className="px-4 py-3 font-bold">{t.date}</th>
                  <th className="px-4 py-3 font-bold">{t.customer}</th>
                  <th className="px-4 py-3 font-bold text-right">{t.amount}</th>
                  <th className="px-4 py-3 font-bold">{t.status}</th>
                  <th className="px-4 py-3 font-bold">{t.updateStatus}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {orders.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {t.noRecords}
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => (
                    <tr key={o.Order_ID}>
                      <td className="px-4 py-3 font-mono font-bold">{o.Order_No}</td>
                      <td className="px-4 py-3 text-slate-500">{String(o.Date || '').slice(0, 10)}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{o.Buyer_Name}</div>
                        <div className="text-[11px] text-slate-500">{o.Contact_Phone}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{formatInr(o.Total_Amount)}</td>
                      <td className="px-4 py-3 font-bold">{o.Status}</td>
                      <td className="px-4 py-3">
                        <select
                          aria-label={`${t.updateStatus} ${o.Order_No}`}
                          value={o.Status}
                          disabled={busyOrderId === o.Order_ID}
                          onChange={(e) =>
                            void updateOrderStatus(o.Order_ID, e.target.value as OrderRequestRecord['Status'])
                          }
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                        >
                          <option value="NEW">NEW</option>
                          <option value="CONFIRMED">CONFIRMED</option>
                          <option value="COMPLETED">COMPLETED</option>
                          <option value="CANCELLED">CANCELLED</option>
                        </select>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        {activeTab === 'sales' && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">{t.invoiceNo}</th>
                  <th className="px-4 py-3 font-bold">{t.date}</th>
                  <th className="px-4 py-3 font-bold">{t.buyer}</th>
                  <th className="px-4 py-3 font-bold">{t.payment}</th>
                  <th className="px-4 py-3 font-bold text-right">{t.total}</th>
                  <th className="px-4 py-3 font-bold">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {sales.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                      {t.noRecords}
                    </td>
                  </tr>
                ) : (
                  sales.map((s) => (
                    <tr key={s.Sale_ID}>
                      <td className="px-4 py-3 font-mono font-bold">{s.Invoice_No}</td>
                      <td className="px-4 py-3 text-slate-500">{String(s.Date || '').slice(0, 10)}</td>
                      <td className="px-4 py-3 font-semibold">{s.Buyer_Name}</td>
                      <td className="px-4 py-3">{s.Payment_Mode}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                        {formatInr(s.Total_Amount)}
                      </td>
                      <td className="px-4 py-3">{s.Status || 'FINALIZED'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        {activeTab === 'batteries' && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center gap-2.5">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="search"
                value={serialQuery}
                onChange={(e) => setSerialQuery(e.target.value)}
                placeholder={t.searchSerialPlaceholder}
                className="flex-1 bg-transparent text-sm focus:outline-none"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 font-bold">{t.serialNumber}</th>
                    <th className="px-4 py-3 font-bold">{t.product}</th>
                    <th className="px-4 py-3 font-bold">{t.status}</th>
                    <th className="px-4 py-3 font-bold">{t.customer}</th>
                    <th className="px-4 py-3 font-bold">{t.warrantyExpiry}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {serials.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                        {t.noRecords}
                      </td>
                    </tr>
                  ) : (
                    serials.map((rec) => (
                      <tr key={rec.Serial_ID}>
                        <td className="px-4 py-3 font-mono font-bold">{rec.Serial_Number}</td>
                        <td className="px-4 py-3">{rec.Product_Name}</td>
                        <td className="px-4 py-3 font-semibold">{rec.Stock_Status}</td>
                        <td className="px-4 py-3 text-slate-500">{rec.Customer_Name || '—'}</td>
                        <td className="px-4 py-3 font-mono">{rec.Warranty_Expiry_Date || '—'}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {activeTab === 'enquiries' && isAdmin && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">{t.date}</th>
                  <th className="px-4 py-3 font-bold">{t.customer}</th>
                  <th className="px-4 py-3 font-bold">Requirement</th>
                  <th className="px-4 py-3 font-bold">{t.status}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {enquiries.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-8 text-center text-slate-500">
                      {t.noRecords}
                    </td>
                  </tr>
                ) : (
                  enquiries.map((enq) => (
                    <tr key={enq.Enquiry_ID}>
                      <td className="px-4 py-3 text-slate-500">{String(enq.Date || '').slice(0, 10)}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold">{enq.Customer_Name}</div>
                        <div className="text-[11px] text-slate-500">{enq.Mobile}</div>
                      </td>
                      <td className="px-4 py-3">{enq.Requirement || enq.Message}</td>
                      <td className="px-4 py-3 font-bold">{enq.Status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>
        )}

        {activeTab === 'verifications' && isAdmin && (
          <section className="bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                Pending Customer Verification ({pendingVerifications.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Verify that the WhatsApp sender matches the registered mobile number for each{' '}
                <code className="font-mono font-bold">VERIFY KMS-C-XXXX</code> message sent to{' '}
                <span className="font-mono font-semibold">+{waBusinessNumber}</span>.
              </p>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 font-bold">Customer ID</th>
                    <th className="px-4 py-3 font-bold">Name</th>
                    <th className="px-4 py-3 font-bold">Mobile</th>
                    <th className="px-4 py-3 font-bold">Registered</th>
                    <th className="px-4 py-3 font-bold">Reason (if Rejecting)</th>
                    <th className="px-4 py-3 font-bold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {pendingVerifications.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-emerald-700 dark:text-emerald-400 font-semibold">
                        No pending customer verifications right now.
                      </td>
                    </tr>
                  ) : (
                    pendingVerifications.map((pc) => (
                      <tr key={pc.User_ID}>
                        <td className="px-4 py-3 font-mono font-bold text-emerald-700 dark:text-emerald-400">
                          {pc.Customer_Code}
                        </td>
                        <td className="px-4 py-3 font-semibold">{pc.Full_Name}</td>
                        <td className="px-4 py-3 font-mono">+91 {pc.Phone}</td>
                        <td className="px-4 py-3 text-slate-500">{String(pc.Created_At || '').slice(0, 10)}</td>
                        <td className="px-4 py-3">
                          <input
                            type="text"
                            maxLength={200}
                            value={rejectReasons[pc.User_ID] || ''}
                            onChange={(e) =>
                              setRejectReasons((prev) => ({ ...prev, [pc.User_ID]: e.target.value }))
                            }
                            placeholder="Optional rejection reason"
                            className="w-full min-w-[160px] min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                          />
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={verifyingId === pc.User_ID}
                              onClick={() => void handleVerificationDecision(pc, 'VERIFY')}
                              className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Verify
                            </button>
                            <button
                              type="button"
                              disabled={verifyingId === pc.User_ID}
                              onClick={() => void handleVerificationDecision(pc, 'REJECT')}
                              className="min-h-[32px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Reject
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        )}
      </main>
    </div>
  );
}
