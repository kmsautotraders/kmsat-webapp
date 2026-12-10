import {
  AlertTriangle,
  ArrowLeft,
  Award,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  FileSpreadsheet,
  History,
  IdCard,
  LogOut,
  Minus,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  User,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { CustomerLedgerResponse, CustomerProduct, UserSession } from '../types';
import { ProductThumb } from './ProductThumb';
import { PWAInstallBanner, PWAInstallButton } from './PWAInstallButton';

interface CustomerViewProps {
  onBack: () => void;
  initialTab?: 'catalog' | 'ledger';
  initialCustomerCode?: string;
  session?: UserSession | null;
  onAuthenticated?: (session: UserSession) => void;
  onLogout?: () => void;
}

export function CustomerView({
  onBack,
  initialTab = 'catalog',
  initialCustomerCode = '',
  session: externalSession = null,
  onAuthenticated,
  onLogout,
}: CustomerViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [categories, setCategories] = useState<string[]>([]);
  const [products, setProducts] = useState<CustomerProduct[]>([]);
  const [catalogMap, setCatalogMap] = useState<Record<string, CustomerProduct>>({});
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [pointsRules, setPointsRules] = useState({ customerPointsPer100: 1, pointValueInr: 1 });
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [customerName, setCustomerName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderResult, setOrderResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showIdLogin, setShowIdLogin] = useState(Boolean(initialCustomerCode));
  const [loginIdInput, setLoginIdInput] = useState(initialCustomerCode);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [localSession, setLocalSession] = useState<UserSession | null>(externalSession);
  const customerSession = externalSession ?? localSession;
  const [customerProfile, setCustomerProfile] = useState<{
    customerCode: string;
    fullName: string;
    phone: string;
    vehicleModel: string;
    earnedPoints: number;
    rewardValueInr: number;
    ordersCount: number;
    totalSpend: number;
  } | null>(null);
  const [activeTab, setActiveTab] = useState<'catalog' | 'ledger'>(initialTab);
  const [ledgerCodeInput, setLedgerCodeInput] = useState(initialCustomerCode);
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [ledgerPaymentFilter, setLedgerPaymentFilter] = useState<'ALL' | 'CASH' | 'UPI' | 'CREDIT'>('ALL');
  const [expandedSaleIds, setExpandedSaleIds] = useState<Record<string, boolean>>({});
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerData, setLedgerData] = useState<CustomerLedgerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryTick, setRetryTick] = useState(0);
  const forceRefreshRef = useRef(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (category !== 'all') params.set('category', category);
    if (forceRefreshRef.current) {
      params.set('refresh', '1');
      forceRefreshRef.current = false;
    }

    fetch(`/api/public/products?${params.toString()}`, { cache: 'no-store' })
      .then(async (res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) {
          throw new Error('Unable to reach Google Sheets product API (invalid server response).');
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to load products from Google Sheets.');
        }
        return data;
      })
      .then((data) => {
        if (!active) return;
        const list: CustomerProduct[] = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
        if (data.pointsRules) {
          setPointsRules({
            customerPointsPer100: Number(data.pointsRules.customerPointsPer100 ?? 1),
            pointValueInr: Number(data.pointsRules.pointValueInr ?? 1),
          });
        }
        setCatalogMap(() => {
          const next: Record<string, CustomerProduct> = {};
          for (const p of list) {
            next[p.productId] = p;
          }
          return next;
        });
      })
      .catch((err) => {
        if (!active) return;
        setProducts([]);
        setCategories([]);
        setCatalogMap({});
        setError(err instanceof Error ? err.message : 'Unable to connect to Google Sheets product API.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [query, category, retryTick]);

  useEffect(() => {
    const trimmedQ = query.trim();
    const trimmedName = customerName.trim();
    const digits = contactPhone.replace(/\D/g, '');
    if (loading || trimmedQ.length < 2 || !trimmedName || digits.length < 7) {
      return;
    }

    const timer = window.setTimeout(() => {
      fetch('/api/public/search-leads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: trimmedName,
          contactPhone: contactPhone.trim(),
          searchQuery: trimmedQ,
          category,
          matchCount: products.length,
        }),
      }).catch(() => {
        // Silent background logging for shop follow-up
      });
    }, 1200);

    return () => window.clearTimeout(timer);
  }, [query, category, customerName, contactPhone, products.length, loading]);

  useEffect(() => {
    if (!customerSession || customerSession.role !== 'CUSTOMER') {
      return;
    }
    let active = true;
    const headers: Record<string, string> = {};
    if (customerSession.csrfToken) headers['X-CSRF-Token'] = customerSession.csrfToken;
    if (customerSession.token) headers.Authorization = `Bearer ${customerSession.token}`;
    fetch('/api/customer/me', {
      headers,
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((meData) => {
        if (!active || !meData?.ok || !meData.customer) return;
        setCustomerProfile({
          customerCode: meData.customer.customerCode,
          fullName: meData.customer.fullName,
          phone: meData.customer.phone,
          vehicleModel: meData.customer.vehicleModel || '',
          earnedPoints: Number(meData.myPointsSummary?.earnedPoints || 0),
          rewardValueInr: Number(meData.myPointsSummary?.rewardValueInr || 0),
          ordersCount: Number(meData.myPointsSummary?.ordersCount || 0),
          totalSpend: Number(meData.myPointsSummary?.totalSpend || 0),
        });
        setCustomerName((prev) => prev || meData.customer.fullName || '');
        setContactPhone((prev) => prev || meData.customer.phone || '');
      })
      .catch(() => {
        // Ignore transient profile hydration failure
      });
    return () => {
      active = false;
    };
  }, [customerSession]);

  async function handleCustomerIdLogin(e: FormEvent) {
    e.preventDefault();
    setLoginBusy(true);
    setLoginError(null);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          username: loginIdInput.trim(),
          password: loginPassword,
          expectedRole: 'CUSTOMER',
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Invalid Regular Customer ID or PIN/Password.');
      }
      const nextSession: UserSession = {
        csrfToken: data.csrfToken,
        userId: data.user.userId,
        username: data.user.username,
        fullName: data.user.fullName,
        role: data.user.role,
        customerCode: data.user.customerCode,
      };
      const meHeaders: Record<string, string> = {};
      if (nextSession.csrfToken) meHeaders['X-CSRF-Token'] = nextSession.csrfToken;
      const meRes = await fetch('/api/customer/me', {
        headers: meHeaders,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const meData = await meRes.json();
      if (!meRes.ok || !meData.ok) {
        throw new Error(meData.error || 'Could not load customer profile.');
      }
      setLocalSession(nextSession);
      if (onAuthenticated) {
        onAuthenticated(nextSession);
      }
      setCustomerProfile({
        customerCode: meData.customer.customerCode,
        fullName: meData.customer.fullName,
        phone: meData.customer.phone,
        vehicleModel: meData.customer.vehicleModel || '',
        earnedPoints: Number(meData.myPointsSummary?.earnedPoints || 0),
        rewardValueInr: Number(meData.myPointsSummary?.rewardValueInr || 0),
        ordersCount: Number(meData.myPointsSummary?.ordersCount || 0),
        totalSpend: Number(meData.myPointsSummary?.totalSpend || 0),
      });
      setCustomerName(meData.customer.fullName || '');
      setContactPhone(meData.customer.phone || '');
      setLoginPassword('');
      setShowIdLogin(false);
    } catch (err) {
      setLoginError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setLoginBusy(false);
    }
  }

  function handleCustomerLogout() {
    setLocalSession(null);
    setCustomerProfile(null);
    setLoginIdInput('');
    setLoginPassword('');
    setLedgerData(null);
    if (onLogout) {
      onLogout();
    } else {
      const headers: Record<string, string> = {};
      if (customerSession?.csrfToken) headers['X-CSRF-Token'] = customerSession.csrfToken;
      fetch('/api/auth/logout', { method: 'POST', headers, credentials: 'same-origin' }).catch(() => {});
    }
  }

  const fetchCustomerLedger = useCallback(
    async (opts?: { code?: string; name?: string; phone?: string; silent?: boolean }) => {
      const code = (opts?.code ?? ledgerCodeInput).trim();
      const name = (opts?.name ?? customerName).trim();
      const phone = (opts?.phone ?? contactPhone).trim();
      const digits = phone.replace(/\D/g, '');

      if (!customerSession && (digits.length < 7 || (!code && name.length < 2))) {
        if (!opts?.silent) {
          setLedgerError('Enter your Mobile No. along with your Customer ID or Name to view your ledger.');
        }
        return;
      }

      setLedgerLoading(true);
      setLedgerError(null);
      try {
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (customerSession?.csrfToken) {
          headers['X-CSRF-Token'] = customerSession.csrfToken;
        }
        if (customerSession?.token) {
          headers.Authorization = `Bearer ${customerSession.token}`;
        }
        const res = await fetch('/api/customer/ledger', {
          method: 'POST',
          headers,
          credentials: 'same-origin',
          body: JSON.stringify({
            customerCode: code,
            customerName: name,
            contactPhone: phone,
          }),
        });
        const data = (await res.json()) as CustomerLedgerResponse & { error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Could not load customer transaction ledger.');
        }
        setLedgerData(data);
      } catch (err) {
        setLedgerError(err instanceof Error ? err.message : 'Unable to fetch transaction ledger.');
      } finally {
        setLedgerLoading(false);
      }
    },
    [customerSession, ledgerCodeInput, customerName, contactPhone]
  );

  useEffect(() => {
    if (activeTab !== 'ledger') return;
    if (customerSession) {
      fetchCustomerLedger({ silent: true });
      return;
    }
    const digits = contactPhone.replace(/\D/g, '');
    if (digits.length >= 7 && (ledgerCodeInput.trim().length >= 3 || customerName.trim().length >= 2)) {
      fetchCustomerLedger({ silent: true });
    }
  }, [activeTab, customerSession, fetchCustomerLedger, contactPhone, ledgerCodeInput, customerName]);

  async function handleSendOrder(overrideNotes?: string) {
    const trimmedName = customerName.trim();
    const digits = contactPhone.replace(/\D/g, '');
    if (!trimmedName || digits.length < 7) {
      setOrderResult({
        type: 'err',
        text: 'Please enter your Name and valid Mobile No. below before sending an order message.',
      });
      return;
    }

    const notesText = (overrideNotes ?? orderNotes).trim();
    const items = selection.lines.map((l) => ({
      productId: l.product.productId,
      quantity: l.qty,
    }));

    if (items.length === 0 && !notesText && !query.trim()) {
      setOrderResult({
        type: 'err',
        text: 'Please select spare parts or type a part enquiry note first.',
      });
      return;
    }

    setSubmittingOrder(true);
    setOrderResult(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (customerSession?.csrfToken) {
        headers['X-CSRF-Token'] = customerSession.csrfToken;
      }
      if (customerSession?.token) {
        headers.Authorization = `Bearer ${customerSession.token}`;
      }
      const res = await fetch('/api/public/orders', {
        method: 'POST',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          customerName: trimmedName,
          contactPhone: contactPhone.trim(),
          searchQuery: query.trim(),
          notes: notesText,
          items,
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not send order message');

      const o = data.order;
      const summaryText =
        o.totalAmount > 0
          ? `Order ${o.orderNo} sent to KMS Auto Traders (₹${Number(o.totalAmount).toFixed(2)} · +${o.estimatedPoints} pts). We will call ${contactPhone.trim()} shortly.`
          : `Part enquiry ${o.orderNo} sent to KMS Auto Traders. We will contact ${contactPhone.trim()} shortly.`;

      setOrderResult({ type: 'ok', text: summaryText });
      if (items.length > 0) {
        setSelectedQty({});
        setShowBreakdown(false);
      }
      if (!overrideNotes) setOrderNotes('');
    } catch (err) {
      setOrderResult({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send order message.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  }

  function updateQty(item: CustomerProduct, nextRaw: number) {
    const clamped = Math.max(0, Math.min(item.availableQty, Math.floor(Number.isFinite(nextRaw) ? nextRaw : 0)));
    setCatalogMap((prev) => ({ ...prev, [item.productId]: item }));
    setSelectedQty((prev) => {
      if (clamped <= 0) {
        const copy = { ...prev };
        delete copy[item.productId];
        return copy;
      }
      return { ...prev, [item.productId]: clamped };
    });
  }

  const selection = useMemo(() => {
    const lines: Array<{ product: CustomerProduct; qty: number; lineTotal: number }> = [];
    let totalUnits = 0;
    let totalValue = 0;
    let totalMrp = 0;

    for (const [productId, qty] of Object.entries(selectedQty)) {
      const product = catalogMap[productId];
      if (!product || qty <= 0) continue;
      const lineTotal = product.retailPrice * qty;
      lines.push({ product, qty, lineTotal });
      totalUnits += qty;
      totalValue += lineTotal;
      totalMrp += product.mrp * qty;
    }

    const estimatedPoints = Math.floor((totalValue * pointsRules.customerPointsPer100) / 100);
    const rewardValueInr = Number((estimatedPoints * pointsRules.pointValueInr).toFixed(2));
    const mrpSavings = Math.max(0, totalMrp - totalValue);

    return {
      lines,
      itemCount: lines.length,
      totalUnits,
      totalValue,
      estimatedPoints,
      rewardValueInr,
      mrpSavings,
    };
  }, [selectedQty, catalogMap, pointsRules]);

  const filteredLedgerTxs = useMemo(() => {
    const txs = ledgerData?.transactions || [];
    const q = ledgerQuery.trim().toLowerCase();
    return txs.filter((tx) => {
      if (ledgerPaymentFilter !== 'ALL' && tx.paymentMode.toUpperCase() !== ledgerPaymentFilter) {
        return false;
      }
      if (!q) return true;
      return (
        tx.invoiceNo.toLowerCase().includes(q) ||
        tx.buyerName.toLowerCase().includes(q) ||
        tx.items.some(
          (it) => it.productName.toLowerCase().includes(q) || it.sku.toLowerCase().includes(q)
        )
      );
    });
  }, [ledgerData, ledgerQuery, ledgerPaymentFilter]);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100">
      <header className="sticky top-0 z-20 border-b border-slate-200 dark:border-zinc-800 bg-white/95 dark:bg-zinc-900/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={onBack}
            className="min-h-[44px] px-3 -ml-3 rounded-lg flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            Home
          </button>
          <h1 className="text-base font-bold truncate">Customer Portal · KMS Auto Traders</h1>
          <div className="flex items-center gap-2 shrink-0">
            <PWAInstallButton compact />
            <div className="hidden sm:block text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              Retail &amp; Ledger
            </div>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 border-t border-slate-100 dark:border-zinc-800 flex items-center gap-1.5 py-2">
          <button
            type="button"
            onClick={() => setActiveTab('catalog')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'catalog'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Package className="w-4 h-4" />
            Spare Parts Catalog
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ledger')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'ledger'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <History className="w-4 h-4" />
            Ledger
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <PWAInstallBanner portalLabel="Customer App" />
        {/* Regular Customer ID Banner / Sign-In */}
        {customerProfile ? (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center shrink-0">
                  <IdCard className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
                    <span>{customerProfile.fullName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono text-emerald-700 dark:text-emerald-400">
                      {customerProfile.customerCode}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Regular Customer ID active
                    {customerProfile.vehicleModel ? ` · Bike: ${customerProfile.vehicleModel}` : ''} · Auto-linked on orders &amp; billing.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-5 shrink-0">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Earned Points</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {customerProfile.earnedPoints} pts
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Reward Value</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums">
                    ₹{customerProfile.rewardValueInr.toFixed(0)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">My Invoices</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums">
                    {customerProfile.ordersCount}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleCustomerLogout}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign Out
                </button>
              </div>
            </div>
          </section>
        ) : (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <IdCard className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    Regular Customer ID Login (Optional)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Sign in with your KMS Regular Customer ID (e.g. KMS-C-1001) to view your earned points and auto-fill orders.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowIdLogin((v) => !v)}
                className="min-h-[40px] px-4 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold cursor-pointer"
              >
                {showIdLogin ? 'Close Sign In' : 'Sign In with Customer ID'}
              </button>
            </div>

            {showIdLogin && (
              <form onSubmit={handleCustomerIdLogin} className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    value={loginIdInput}
                    onChange={(e) => setLoginIdInput(e.target.value)}
                    placeholder="Customer ID (e.g. KMS-C-1001)"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <input
                    type="password"
                    required
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Password / PIN"
                    className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={loginBusy}
                    className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                  >
                    {loginBusy ? 'Checking...' : 'Check Points & Sign In'}
                  </button>
                </div>
                {loginError && (
                  <p className="text-xs font-semibold text-red-600 dark:text-red-400">{loginError}</p>
                )}
              </form>
            )}
          </section>
        )}

        {activeTab === 'ledger' ? (
          <div className="space-y-6">
            {/* Customer Identification & Google Sheet Ledger Fetch */}
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Customer Transaction Ledger (Google Sheet Sync)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {customerProfile
                      ? `Viewing verified transactions for ${customerProfile.fullName} (${customerProfile.customerCode}).`
                      : 'Enter your Mobile No. with your Regular Customer ID or Name (or sign in above) to pull your billing ledger.'}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={ledgerLoading}
                  onClick={() => fetchCustomerLedger()}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${ledgerLoading ? 'animate-spin' : ''}`} />
                  {ledgerLoading ? 'Fetching Ledger...' : 'Refresh from Google Sheet'}
                </button>
              </div>

              {!customerProfile && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    fetchCustomerLedger();
                  }}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 pt-2 border-t border-slate-100 dark:border-zinc-800"
                >
                  <div className="sm:col-span-3">
                    <input
                      type="text"
                      value={ledgerCodeInput}
                      onChange={(e) => setLedgerCodeInput(e.target.value)}
                      placeholder="Customer ID (optional)"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <input
                      type="text"
                      value={customerName}
                      onChange={(e) => setCustomerName(e.target.value)}
                      placeholder="Customer Name"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(e) => setContactPhone(e.target.value)}
                      placeholder="Mobile No. (min 7 digits)"
                      className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <button
                      type="submit"
                      disabled={ledgerLoading}
                      className="w-full min-h-[44px] px-3 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold cursor-pointer"
                    >
                      Load Ledger
                    </button>
                  </div>
                </form>
              )}

              {ledgerError && (
                <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
                  {ledgerError}
                </div>
              )}

              {ledgerData && (
                <div className="pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 font-semibold text-slate-700 dark:text-zinc-300">
                    <CheckCircle2
                      className={`w-4 h-4 ${
                        ledgerData.source === 'google_sheet'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                    <span>
                      {ledgerData.source === 'google_sheet'
                        ? 'Live transactions pulled from linked Google Sheet'
                        : ledgerData.sheetNotice || 'Showing synced store transaction ledger'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-500 dark:text-zinc-400">
                    {ledgerData.customer.customerCode
                      ? `${ledgerData.customer.customerCode} · `
                      : ''}
                    {ledgerData.customer.fullName || 'Customer'}
                    {ledgerData.customer.phone ? ` · ${ledgerData.customer.phone}` : ''}
                  </div>
                </div>
              )}
            </section>

            {ledgerData && (
              <>
                {/* Ledger Summary Strip */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      Total Invoices
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                      {ledgerData.summary.transactionCount}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      Total Retail Spend
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      ₹{ledgerData.summary.totalSpend.toFixed(2)}
                    </div>
                  </div>
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      Points Earned
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      +{ledgerData.summary.totalPointsEarned} pts
                    </div>
                  </div>
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
                    <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                      Points Reward Value
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                      ₹{ledgerData.summary.rewardValueInr.toFixed(0)}
                    </div>
                  </div>
                </div>

                {/* Transaction History List */}
                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-base font-bold">
                      Transaction History ({filteredLedgerTxs.length})
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['ALL', 'CASH', 'UPI', 'CREDIT'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setLedgerPaymentFilter(mode)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                            ledgerPaymentFilter === mode
                              ? 'bg-emerald-700 text-white'
                              : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                          }`}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={ledgerQuery}
                      onChange={(e) => setLedgerQuery(e.target.value)}
                      placeholder="Filter ledger by invoice number, spare part name, or SKU..."
                      className="w-full min-h-[44px] pl-10 pr-10 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    {ledgerQuery && (
                      <button
                        type="button"
                        onClick={() => setLedgerQuery('')}
                        aria-label="Clear ledger search"
                        className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>

                  {filteredLedgerTxs.length === 0 ? (
                    <p className="text-sm text-slate-500 dark:text-zinc-400 py-8 text-center">
                      No billed invoices found for this customer yet.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {filteredLedgerTxs.map((tx) => {
                        const isExpanded = Boolean(expandedSaleIds[tx.saleId]);
                        return (
                          <div key={tx.saleId || tx.invoiceNo} className="py-4 space-y-2.5">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                              <div className="space-y-0.5 min-w-0">
                                <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                                  <span className="font-mono tabular-nums">{tx.invoiceNo}</span>
                                  <span aria-hidden="true">·</span>
                                  <span>{tx.paymentMode}</span>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                                    {tx.source === 'GOOGLE_SHEET' ? 'Google Sheet' : 'Store Ledger'}
                                  </span>
                                </div>
                                <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                                  {new Date(tx.date).toLocaleString()} · {tx.buyerName}
                                </div>
                              </div>

                              <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                                <div className="text-left sm:text-right font-mono tabular-nums">
                                  <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                                    ₹{tx.totalAmount.toFixed(2)}
                                  </div>
                                  <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                                    +{tx.pointsEarned} pts
                                  </div>
                                </div>
                                {tx.items.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSaleIds((prev) => ({
                                        ...prev,
                                        [tx.saleId]: !prev[tx.saleId],
                                      }))
                                    }
                                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                                  >
                                    {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                                    {isExpanded ? 'Hide' : `${tx.items.length} part${tx.items.length === 1 ? '' : 's'}`}
                                  </button>
                                )}
                              </div>
                            </div>

                            {isExpanded && tx.items.length > 0 && (
                              <div className="pl-3 border-l border-slate-200 dark:border-zinc-700 space-y-1 text-xs">
                                {tx.items.map((it, idx) => (
                                  <div key={`${tx.saleId}-${it.sku}-${idx}`} className="flex items-center justify-between gap-2">
                                    <span className="truncate">
                                      <span className="font-semibold">{it.productName}</span>{' '}
                                      <span className="font-mono text-slate-500 dark:text-zinc-400">({it.sku})</span>
                                    </span>
                                    <span className="font-mono tabular-nums shrink-0 text-slate-700 dark:text-zinc-300">
                                      {it.quantity} × ₹{it.unitPrice.toFixed(2)} = ₹{it.lineTotal.toFixed(2)}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {ledgerData.orders.length > 0 && (
                  <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-base font-bold">
                      Recent Order &amp; Enquiry Requests ({ledgerData.orders.length})
                    </h3>
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {ledgerData.orders.map((ord) => (
                        <div key={ord.orderId} className="py-3 flex items-center justify-between gap-4 text-xs">
                          <div>
                            <div className="font-bold">
                              <span className="font-mono">{ord.orderNo}</span>
                              <span className="mx-1.5" aria-hidden="true">·</span>
                              <span className="text-emerald-700 dark:text-emerald-400">{ord.status}</span>
                            </div>
                            <div className="text-slate-500 dark:text-zinc-400 mt-0.5">
                              {new Date(ord.date).toLocaleString()}
                              {ord.notes ? ` · ${ord.notes}` : ''}
                            </div>
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div className="font-bold">
                              {ord.totalAmount > 0 ? `₹${ord.totalAmount.toFixed(2)}` : 'Enquiry'}
                            </div>
                            <div className="text-slate-500 dark:text-zinc-400">
                              {ord.itemsCount} item{ord.itemsCount === 1 ? '' : 's'}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        ) : (
        <>
        {/* Product Value & Customer Points Calculator */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Calculator className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Product Select Value &amp; Customer Points Calculator
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Select spare parts below to calculate total retail value and customer points ({pointsRules.customerPointsPer100} pts per ₹100 · 1 pt = ₹{pointsRules.pointValueInr}).
                </p>
              </div>
            </div>
            {selection.itemCount > 0 && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowBreakdown((v) => !v)}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  {showBreakdown ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                  {showBreakdown ? 'Hide Items' : `View Selected (${selection.itemCount})`}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSelectedQty({});
                    setShowBreakdown(false);
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Selected Parts</div>
              <div className="text-xl font-extrabold font-mono tabular-nums mt-0.5">
                {selection.itemCount} <span className="text-xs font-semibold text-slate-500">({selection.totalUnits} qty)</span>
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Selected Value</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                ₹{selection.totalValue.toFixed(2)}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 p-3.5">
              <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                Customer Points
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                +{selection.estimatedPoints} pts
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Points Reward / Savings</div>
              <div className="text-xl font-extrabold font-mono tabular-nums mt-0.5">
                ₹{selection.rewardValueInr.toFixed(0)}
                {selection.mrpSavings > 0 && (
                  <span className="text-[11px] font-normal text-slate-500 ml-1.5">
                    (+₹{selection.mrpSavings.toFixed(0)} off MRP)
                  </span>
                )}
              </div>
            </div>
          </div>

          {showBreakdown && selection.lines.length > 0 && (
            <div className="border-t border-slate-200 dark:border-zinc-800 pt-3 space-y-2">
              {selection.lines.map(({ product, qty, lineTotal }) => (
                <div key={product.productId} className="flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">{product.productName}</span>
                    <span className="text-slate-500 dark:text-zinc-400 font-mono ml-2">
                      {qty} × ₹{product.retailPrice.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums font-bold">
                    <span>₹{lineTotal.toFixed(2)}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(product, 0)}
                      className="text-red-600 dark:text-red-400 hover:underline font-sans font-semibold cursor-pointer"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
          {orderResult && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
                orderResult.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{orderResult.text}</span>
              <button
                type="button"
                onClick={() => setOrderResult(null)}
                className="underline shrink-0 cursor-pointer"
              >
                Dismiss
              </button>
            </div>
          )}

          {selection.itemCount > 0 && (
            <div className="border-t border-slate-200 dark:border-zinc-800 pt-4 space-y-3">
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Optional bike model or pickup note (e.g. Splendor Plus, evening pickup)..."
                  className="flex-1 min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <button
                  type="button"
                  disabled={submittingOrder}
                  onClick={() => handleSendOrder()}
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingOrder ? 'Sending...' : 'Send Order Message to Owner'}
                </button>
              </div>
              {(!customerName.trim() || contactPhone.replace(/\D/g, '').length < 7) && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium">
                  Enter your Name &amp; Mobile No. in the contact row below so KMS Auto Traders can receive your order.
                </p>
              )}
            </div>
          )}
        </section>

        {/* Customer Contact & Search Controls */}
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                Your Name (for Order &amp; Part Search Callback)
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                Mobile / WhatsApp No.
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Enter 10-digit mobile number"
                  className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search spare parts by product name, SKU, or category..."
                className="w-full min-h-[46px] pl-10 pr-10 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="Clear search"
                  className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                forceRefreshRef.current = true;
                setRetryTick((t) => t + 1);
              }}
              className="min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Photos &amp; Stock
            </button>
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === 'all'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
              }`}
            >
              All Categories
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setCategory(cat)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  category === cat
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Product List */}
        {loading ? (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-32 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
              />
            ))}
          </div>
        ) : error ? (
          <div className="p-6 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-3">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-red-800 dark:text-red-200">
                  Unable to Load Products from Google Sheets
                </h3>
                <p className="text-xs text-red-700 dark:text-red-300">{error}</p>
              </div>
            </div>
            <div>
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="min-h-[40px] px-4 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry Connection
              </button>
            </div>
          </div>
        ) : products.length === 0 ? (
          <div className="p-8 text-center bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-3">
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-400">
              {query.trim() || category !== 'all'
                ? 'No spare parts matched your search in Google Sheets.'
                : 'No products returned by Google Sheets.'}
            </p>
            {query.trim() ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  disabled={submittingOrder}
                  onClick={() => handleSendOrder(`Customer requested part: ${query.trim()}`)}
                  className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send Enquiry for &ldquo;{query.trim()}&rdquo; to Owner
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setCategory('all');
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Reset Search
                </button>
              </div>
            ) : category !== 'all' ? (
              <button
                type="button"
                onClick={() => setCategory('all')}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
              >
                Show All Categories
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setRetryTick((t) => t + 1)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Refresh from Google Sheets
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {products.map((item) => {
              const isOut = item.availabilityStatus === 'Out of Stock' || item.availableQty <= 0;
              const isLow = item.availabilityStatus === 'Low Stock';
              const qty = selectedQty[item.productId] || 0;
              const lineValue = qty * item.retailPrice;
              return (
                <article
                  key={item.productId}
                  className={`bg-white dark:bg-zinc-900 border rounded-2xl p-5 space-y-4 transition-colors ${
                    qty > 0
                      ? 'border-emerald-600 dark:border-emerald-500'
                      : 'border-slate-200 dark:border-zinc-800'
                  }`}
                >
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex items-start gap-4 min-w-0">
                      <ProductThumb src={item.imageUrl} alt={item.productName} />
                      <div className="space-y-1.5 min-w-0">
                        <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                          {item.productName}
                        </h2>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                          <span className="font-mono">{item.sku}</span>
                          <span aria-hidden="true">·</span>
                          <span>{item.category}</span>
                        </div>
                        <div className="pt-1 flex items-center gap-1.5 text-xs font-semibold">
                          {isOut ? (
                            <span className="text-red-600 dark:text-red-400 flex items-center gap-1.5">
                              <XCircle className="w-3.5 h-3.5" />
                              Out of Stock
                            </span>
                          ) : isLow ? (
                            <span className="text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
                              <AlertTriangle className="w-3.5 h-3.5" />
                              Low Stock · {item.availableQty} available
                            </span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              In Stock · {item.availableQty} available
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        ₹{item.retailPrice.toFixed(2)}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        MRP ₹{item.mrp.toFixed(2)}
                      </div>
                    </div>
                  </div>

                  {/* Quantity Select & Value Row */}
                  <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isOut || qty <= 0}
                        onClick={() => updateQty(item, qty - 1)}
                        aria-label={`Decrease quantity for ${item.productName}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-zinc-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={item.availableQty}
                        disabled={isOut}
                        value={qty}
                        onChange={(e) => updateQty(item, Number(e.target.value))}
                        aria-label={`Quantity for ${item.productName}`}
                        className="w-14 min-h-[40px] text-center rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-40"
                      />
                      <button
                        type="button"
                        disabled={isOut || qty >= item.availableQty}
                        onClick={() => updateQty(item, qty + 1)}
                        aria-label={`Increase quantity for ${item.productName}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white flex items-center justify-center disabled:opacity-40 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="text-right text-xs font-mono tabular-nums">
                      {qty > 0 ? (
                        <div className="font-bold text-slate-900 dark:text-white">
                          Value: <span className="text-emerald-700 dark:text-emerald-400">₹{lineValue.toFixed(2)}</span>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-zinc-500 font-sans">
                          {isOut ? 'Unavailable' : 'Select qty to calculate'}
                        </span>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
        </>
        )}
      </main>
    </div>
  );
}
