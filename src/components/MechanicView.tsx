import {
  AlertTriangle,
  Award,
  Calculator,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  Gift,
  History,
  LogOut,
  Minus,
  Package,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  Trash2,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type {
  MechanicLedgerOrder,
  MechanicLedgerResponse,
  MechanicPortalLoyaltyResponse,
  MechanicProduct,
  UserSession,
} from '../types';
import { subscribePriceApproval } from '../utils/pricingSync';
import { formatInr } from '../utils/currency';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { LanguageToggle } from './LanguageToggle';
import { MechanicProductDetailModal } from './MechanicProductDetailModal';
import { ProductThumb } from './ProductThumb';
import { PWAInstallBanner, PWAInstallButton } from './PWAInstallButton';

interface MechanicViewProps {
  session: UserSession;
  onLogout: () => void;
}

export function MechanicView({ session, onLogout }: MechanicViewProps) {
  const { lang } = usePortalLanguage('mechanic');
  const mt = PORTAL_TEXT[lang];
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [categories, setCategories] = useState<string[]>([]);
  const [products, setProducts] = useState<MechanicProduct[]>([]);
  const [detailProduct, setDetailProduct] = useState<MechanicProduct | null>(null);
  const [catalogMap, setCatalogMap] = useState<Record<string, MechanicProduct>>({});
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
  const [pointsRules, setPointsRules] = useState({ mechanicPointsPer100: 2, pointValueInr: 1 });
  const [myPoints, setMyPoints] = useState({
    earnedPoints: 0,
    rewardValueInr: 0,
    ordersCount: 0,
    totalSpend: 0,
  });
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [contactPhone, setContactPhone] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [submittingOrder, setSubmittingOrder] = useState(false);
  const [orderResult, setOrderResult] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [activeTab, setActiveTab] = useState<'catalog' | 'orders' | 'ledger' | 'loyalty'>('catalog');
  const [myOrders, setMyOrders] = useState<MechanicLedgerOrder[]>([]);
  const [ordersLoading, setOrdersLoading] = useState(false);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [ledgerQuery, setLedgerQuery] = useState('');
  const [ledgerPaymentFilter, setLedgerPaymentFilter] = useState<'ALL' | 'CASH' | 'UPI' | 'CREDIT'>('ALL');
  const [expandedSaleIds, setExpandedSaleIds] = useState<Record<string, boolean>>({});
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [ledgerData, setLedgerData] = useState<MechanicLedgerResponse | null>(null);
  const [loyaltyData, setLoyaltyData] = useState<MechanicPortalLoyaltyResponse | null>(null);
  const [loyaltyLoading, setLoyaltyLoading] = useState(false);
  const [loyaltyError, setLoyaltyError] = useState<string | null>(null);
  const [loyaltyMonth, setLoyaltyMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [redeemAmountInput, setRedeemAmountInput] = useState('');
  const [redeemNotesInput, setRedeemNotesInput] = useState('');
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemNotice, setRedeemNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  const [pricingVersion, setPricingVersion] = useState(1);
  const [lastPriceUpdatedAt, setLastPriceUpdatedAt] = useState('');
  const [priceSyncNotice, setPriceSyncNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sheetsAuthRequired, setSheetsAuthRequired] = useState(false);
  const [hasActiveSheetSession, setHasActiveSheetSession] = useState(false);
  const [sheetAuthUsername, setSheetAuthUsername] = useState(session.username || '');
  const [sheetAuthPassword, setSheetAuthPassword] = useState('');
  const [sheetAuthBusy, setSheetAuthBusy] = useState(false);
  const [sheetAuthError, setSheetAuthError] = useState<string | null>(null);
  const [retryingConnection, setRetryingConnection] = useState(false);
  const [retryTick, setRetryTick] = useState(0);
  const forceRefreshRef = useRef(false);
  const silentRefreshRef = useRef(false);
  const lastPricingVersionRef = useRef(0);

  const mechanicAuthHeaders = useCallback(
    (includeJsonContentType = false): Record<string, string> => {
      const headers: Record<string, string> = {};
      if (includeJsonContentType) headers['Content-Type'] = 'application/json';
      if (session.csrfToken) headers['X-CSRF-Token'] = session.csrfToken;
      if (session.token) headers.Authorization = `Bearer ${session.token}`;
      return headers;
    },
    [session.csrfToken, session.token]
  );

  useEffect(() => {
    let active = true;
    const isSilent = silentRefreshRef.current;
    silentRefreshRef.current = false;
    if (!isSilent) {
      setLoading(true);
    } else {
      setIsRefreshingPrices(true);
    }
    setError(null);

    const params = new URLSearchParams();
    if (query.trim()) params.set('q', query.trim());
    if (category !== 'all') params.set('category', category);
    if (forceRefreshRef.current) {
      params.set('refresh', '1');
      forceRefreshRef.current = false;
    }

    fetch(`/api/mechanic/products?${params.toString()}`, {
      headers: mechanicAuthHeaders(),
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then(async (res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        const data = ct.includes('application/json') ? await res.json().catch(() => null) : null;

        if (res.status === 401 || (res.status === 403 && !data?.sheetsAuthRequired)) {
          onLogout();
          throw new Error(data?.error || 'Mechanic session expired. Please sign in again.');
        }
        if (!data) {
          throw new Error('Unable to reach product API (invalid server response).');
        }
        if (!res.ok || !data.ok) {
          if (active) {
            const needsAuth = Boolean(res.status === 428 || data.sheetsAuthRequired);
            setSheetsAuthRequired(needsAuth);
            setHasActiveSheetSession(Boolean(data.hasActiveSheetSession) && !needsAuth);
          }
          throw new Error(data.error || 'Failed to load mechanic catalog.');
        }
        if (active) {
          setSheetsAuthRequired(Boolean(data.sheetsAuthRequired));
          setHasActiveSheetSession(Boolean(data.hasActiveSheetSession ?? true));
          setSheetAuthError(null);
        }
        return data;
      })
      .then((data) => {
        if (!active) return;
        const incomingVersion = Number(data.pricingVersion || 0);
        if (incomingVersion > 0 && incomingVersion < lastPricingVersionRef.current) {
          return;
        }
        if (incomingVersion > 0) {
          if (lastPricingVersionRef.current > 0 && incomingVersion > lastPricingVersionRef.current) {
            setPriceSyncNotice(`Latest approved Mechanic trade rates synced (v${incomingVersion}).`);
          }
          lastPricingVersionRef.current = incomingVersion;
          setPricingVersion(incomingVersion);
        }
        if (data.lastPriceUpdatedAt) {
          setLastPriceUpdatedAt(String(data.lastPriceUpdatedAt));
        }

        const list: MechanicProduct[] = Array.isArray(data.products) ? data.products : [];
        setProducts(list);
        setCategories(Array.isArray(data.categories) ? data.categories : []);
        if (data.pointsRules) {
          setPointsRules({
            mechanicPointsPer100: Number(data.pointsRules.mechanicPointsPer100 ?? 2),
            pointValueInr: Number(data.pointsRules.pointValueInr ?? 1),
          });
        }
        if (data.myPointsSummary) {
          setMyPoints({
            earnedPoints: Number(data.myPointsSummary.earnedPoints || 0),
            rewardValueInr: Number(data.myPointsSummary.rewardValueInr || 0),
            ordersCount: Number(data.myPointsSummary.ordersCount || 0),
            totalSpend: Number(data.myPointsSummary.totalSpend || 0),
          });
        }
        if (data.myPhone) {
          setContactPhone((prev) => prev || String(data.myPhone));
        }
        setCatalogMap((prev) => {
          const next: Record<string, MechanicProduct> = { ...prev };
          for (const p of list) {
            next[p.productId] = p;
          }
          return next;
        });
      })
      .catch((err) => {
        if (!active) return;
        if (!isSilent) {
          setProducts([]);
          setCategories([]);
          setCatalogMap({});
          setError(err instanceof Error ? err.message : 'Unable to connect to product API.');
        }
      })
      .finally(() => {
        if (active) {
          setLoading(false);
          setIsRefreshingPrices(false);
        }
      });

    return () => {
      active = false;
    };
  }, [query, category, mechanicAuthHeaders, retryTick, onLogout]);

  const checkForNewerPrices = useCallback(async () => {
    try {
      const res = await fetch('/api/pricing/version', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      const serverVersion = Number(data?.pricingVersion || 0);
      if (serverVersion > lastPricingVersionRef.current) {
        silentRefreshRef.current = true;
        setRetryTick((t) => t + 1);
      }
    } catch {
      // Ignore transient version check failure
    }
  }, []);

  useEffect(() => {
    const interval = window.setInterval(() => {
      void checkForNewerPrices();
    }, 30000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkForNewerPrices();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    const unsubscribe = subscribePriceApproval((payload) => {
      if (payload.pricingVersion > lastPricingVersionRef.current) {
        silentRefreshRef.current = true;
        setRetryTick((t) => t + 1);
      }
    });

    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
    };
  }, [checkForNewerPrices]);

  const fetchMechanicOrders = useCallback(async () => {
    setOrdersLoading(true);
    setOrdersError(null);
    try {
      const res = await fetch('/api/mechanic/orders', {
        headers: mechanicAuthHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load your orders.');
      }
      setMyOrders(data.orders || []);
    } catch (err) {
      setOrdersError(err instanceof Error ? err.message : 'Unable to load mechanic orders.');
    } finally {
      setOrdersLoading(false);
    }
  }, [mechanicAuthHeaders]);

  useEffect(() => {
    fetchMechanicOrders();
  }, [fetchMechanicOrders]);

  useEffect(() => {
    if (activeTab === 'orders') {
      fetchMechanicOrders();
    }
  }, [activeTab, fetchMechanicOrders]);

  const fetchMechanicLedger = useCallback(async () => {
    setLedgerLoading(true);
    setLedgerError(null);
    try {
      const res = await fetch('/api/mechanic/ledger', {
        headers: mechanicAuthHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = (await res.json()) as MechanicLedgerResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load mechanic ledger.');
      }
      setLedgerData(data);
    } catch (err) {
      setLedgerError(err instanceof Error ? err.message : 'Unable to fetch mechanic ledger.');
    } finally {
      setLedgerLoading(false);
    }
  }, [mechanicAuthHeaders]);

  useEffect(() => {
    if (activeTab !== 'ledger') return;
    fetchMechanicLedger();
  }, [activeTab, fetchMechanicLedger]);

  const fetchMechanicLoyalty = useCallback(async () => {
    setLoyaltyLoading(true);
    setLoyaltyError(null);
    try {
      const res = await fetch(`/api/mechanic/loyalty?month=${encodeURIComponent(loyaltyMonth)}`, {
        headers: mechanicAuthHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = (await res.json()) as MechanicPortalLoyaltyResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load loyalty & reward summary.');
      }
      setLoyaltyData(data);
    } catch (err) {
      setLoyaltyError(err instanceof Error ? err.message : 'Unable to load loyalty benefits.');
    } finally {
      setLoyaltyLoading(false);
    }
  }, [loyaltyMonth, mechanicAuthHeaders, onLogout]);

  useEffect(() => {
    void fetchMechanicLoyalty();
  }, [fetchMechanicLoyalty]);

  async function handleSubmitRedeemRequest(e: FormEvent) {
    e.preventDefault();
    const amount = Number(redeemAmountInput);
    if (!Number.isFinite(amount) || amount <= 0) {
      setRedeemNotice({ type: 'err', text: 'Enter a valid wallet amount greater than ₹0.' });
      return;
    }
    setRedeemBusy(true);
    setRedeemNotice(null);
    try {
      const res = await fetch('/api/mechanic/wallet/redeem-request', {
        method: 'POST',
        headers: mechanicAuthHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          amount,
          notes: redeemNotesInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not submit wallet redemption request.');
      }
      setRedeemNotice({
        type: 'ok',
        text: `Redemption request for ${formatInr(amount)} submitted for Owner approval.`,
      });
      setRedeemAmountInput('');
      setRedeemNotesInput('');
      void fetchMechanicLoyalty();
    } catch (err) {
      setRedeemNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to submit redemption request.',
      });
    } finally {
      setRedeemBusy(false);
    }
  }

  async function handleSendMechanicOrder() {
    if (selection.itemCount === 0 && !orderNotes.trim()) {
      setOrderResult({ type: 'err', text: 'Please select spare parts or enter order notes first.' });
      return;
    }

    setSubmittingOrder(true);
    setOrderResult(null);
    try {
      const res = await fetch('/api/mechanic/orders', {
        method: 'POST',
        headers: mechanicAuthHeaders(true),
        credentials: 'same-origin',
        body: JSON.stringify({
          contactPhone: contactPhone.trim(),
          notes: orderNotes.trim(),
          items: selection.lines.map((l) => ({
            productId: l.product.productId,
            quantity: l.qty,
          })),
        }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not send mechanic order request');

      const o = data.order;
      setOrderResult({
        type: 'ok',
        text: `Mechanic Order ${o.orderNo} sent to Owner (Trade Total ${formatInr(Number(o.totalAmount))} · +${o.estimatedPoints} pts on billing).`,
      });
      setSelectedQty({});
      setShowBreakdown(false);
      setOrderNotes('');
      fetchMechanicOrders();
      if (ledgerData) {
        fetchMechanicLedger();
      }
    } catch (err) {
      setOrderResult({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to send mechanic order.',
      });
    } finally {
      setSubmittingOrder(false);
    }
  }

  async function authenticateMechanicSheets(trimmedUser: string, passwordValue: string) {
    setSheetAuthBusy(true);
    setSheetAuthError(null);
    try {
      const res = await fetch('/api/mechanic/sheets-auth', {
        method: 'POST',
        headers: mechanicAuthHeaders(true),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          username: trimmedUser,
          password: passwordValue,
        }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      const data = ct.includes('application/json')
        ? ((await res.json().catch(() => ({}))) as {
            ok?: boolean;
            connected?: boolean;
            sheetsAuthError?: boolean;
            error?: string;
          })
        : {};

      if ((res.status === 401 || res.status === 403) && !data.sheetsAuthError) {
        onLogout();
        throw new Error(data.error || 'Mechanic portal session expired. Please sign in again.');
      }

      if (!res.ok || !data.ok) {
        // Login succeeded & session persisted, but product fetch hit a transient Apps Script error:
        if (data.connected) {
          setSheetAuthPassword('');
          setSheetsAuthRequired(false);
          setHasActiveSheetSession(true);
          setSheetAuthError(null);
          setError(
            data.error ||
              'Google Sheets Mechanic session is active, but loading Mechanic Rates failed. Click Retry Connection.'
          );
          return;
        }
        throw new Error(data.error || 'Google Sheet authentication failed.');
      }

      setSheetAuthPassword('');
      setSheetAuthError(null);
      setSheetsAuthRequired(false);
      setHasActiveSheetSession(true);
      setError(null);
      forceRefreshRef.current = true;
      setRetryTick((t) => t + 1);
    } catch (err) {
      setSheetAuthError(
        err instanceof Error ? err.message : 'Unable to authenticate with Google Sheets.'
      );
    } finally {
      setSheetAuthBusy(false);
    }
  }

  async function handleMechanicSheetsAuth(e: FormEvent) {
    e.preventDefault();
    const trimmedUser = sheetAuthUsername.trim();
    if (!trimmedUser || !sheetAuthPassword) {
      setSheetAuthError('Enter your Google Sheet Mechanic username and password.');
      return;
    }
    await authenticateMechanicSheets(trimmedUser, sheetAuthPassword);
  }

  async function handleRetryConnection() {
    setSheetAuthError(null);
    const trimmedUser = sheetAuthUsername.trim();
    if (sheetsAuthRequired && trimmedUser && sheetAuthPassword) {
      await authenticateMechanicSheets(trimmedUser, sheetAuthPassword);
      return;
    }

    setRetryingConnection(true);
    try {
      const statusRes = await fetch('/api/mechanic/sheets-auth/status?verify=1', {
        headers: mechanicAuthHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (statusRes.status === 401 || statusRes.status === 403) {
        onLogout();
        return;
      }
      const ct = (statusRes.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('application/json')) {
        const statusData = (await statusRes.json().catch(() => null)) as {
          ok?: boolean;
          connected?: boolean;
          error?: string;
        } | null;
        if (statusData?.ok) {
          setHasActiveSheetSession(Boolean(statusData.connected));
          if (statusData.connected) {
            setSheetsAuthRequired(false);
          } else {
            setSheetsAuthRequired(true);
            if (statusData.error) {
              setSheetAuthError(statusData.error);
            }
          }
        }
      }
    } catch {
      // Proceed to retry catalog fetch directly
    } finally {
      setRetryingConnection(false);
      forceRefreshRef.current = true;
      setRetryTick((t) => t + 1);
    }
  }

  function updateQty(item: MechanicProduct, nextRaw: number) {
    if (item.mechanicPriceMissing || item.mechanicPrice <= 0) {
      return;
    }
    const clamped = Math.max(0, Math.min(item.currentStock, Math.floor(Number.isFinite(nextRaw) ? nextRaw : 0)));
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
    const lines: Array<{ product: MechanicProduct; qty: number; lineTotal: number }> = [];
    let totalUnits = 0;
    let totalValue = 0;
    let totalMrp = 0;

    for (const [productId, qty] of Object.entries(selectedQty)) {
      const product = catalogMap[productId];
      if (!product || qty <= 0) continue;
      const lineTotal = product.mechanicPrice * qty;
      lines.push({ product, qty, lineTotal });
      totalUnits += qty;
      totalValue += lineTotal;
      totalMrp += product.mrp * qty;
    }

    const estimatedPoints = Math.floor((totalValue * pointsRules.mechanicPointsPer100) / 100);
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
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-base font-extrabold truncate">{mt.mechanicHeaderTitle}</h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
              {mt.signedInAs} {session.fullName} (@{session.username})
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle portal="mechanic" compact />
            <PWAInstallButton compact />
            <button
              type="button"
              onClick={onLogout}
              className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              {mt.logout}
            </button>
          </div>
        </div>
        <div className="max-w-6xl mx-auto px-4 sm:px-6 border-t border-slate-100 dark:border-zinc-800 flex items-center gap-1.5 overflow-x-auto py-2">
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
            Trade Catalog
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('orders')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'orders'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <ClipboardList className="w-4 h-4" />
            {myOrders.length > 0 ? `My Orders (${myOrders.length})` : 'My Orders'}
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
          <button
            type="button"
            onClick={() => setActiveTab('loyalty')}
            className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              activeTab === 'loyalty'
                ? 'bg-emerald-700 text-white'
                : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Gift className="w-4 h-4" />
            Monthly Rewards &amp; Loyalty Benefits
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        <PWAInstallBanner portalLabel="Mechanic App" />
        {activeTab === 'orders' ? (
          <div className="space-y-6">
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <ClipboardList className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    My Submitted Orders ({myOrders.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Track every spare parts order you sent to KMS Auto Traders and see live approval / billing status.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={ordersLoading}
                  onClick={() => fetchMechanicOrders()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${ordersLoading ? 'animate-spin' : ''}`} />
                  {ordersLoading ? 'Refreshing...' : 'Refresh Orders'}
                </button>
              </div>

              {ordersError && (
                <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
                  {ordersError}
                </div>
              )}

              {ordersLoading && myOrders.length === 0 ? (
                <div className="space-y-3">
                  {[1, 2].map((n) => (
                    <div
                      key={n}
                      className="h-24 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 animate-pulse"
                    />
                  ))}
                </div>
              ) : myOrders.length === 0 ? (
                <div className="py-10 text-center space-y-3">
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    You have not sent any mechanic orders yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setActiveTab('catalog')}
                    className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                  >
                    Select Parts &amp; Send Order
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {myOrders.map((ord) => (
                    <div key={ord.orderId} className="py-4 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                            <span className="font-mono tabular-nums">{ord.orderNo}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={`text-xs font-bold ${
                                ord.status === 'NEW'
                                  ? 'text-amber-700 dark:text-amber-400'
                                  : ord.status === 'CONFIRMED'
                                  ? 'text-blue-700 dark:text-blue-400'
                                  : ord.status === 'COMPLETED'
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-zinc-400'
                              }`}
                            >
                              {ord.status === 'NEW'
                                ? 'NEW (Sent to Owner)'
                                : ord.status === 'CONFIRMED'
                                ? 'CONFIRMED by Owner'
                                : ord.status === 'COMPLETED'
                                ? 'BILLED & COMPLETED'
                                : 'CANCELLED'}
                            </span>
                          </div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono tabular-nums">
                            {new Date(ord.date).toLocaleString()}
                            {ord.contactPhone ? ` · ${ord.contactPhone}` : ''}
                          </div>
                        </div>

                        <div className="text-left sm:text-right font-mono tabular-nums shrink-0">
                          <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                            {ord.totalAmount > 0 ? formatInr(ord.totalAmount) : 'Enquiry Note'}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            {ord.itemsCount} item{ord.itemsCount === 1 ? '' : 's'}
                            {ord.estimatedPoints > 0 ? ` · +${ord.estimatedPoints} pts` : ''}
                          </div>
                        </div>
                      </div>

                      {ord.items && ord.items.length > 0 && (
                        <div className="pl-3 border-l border-slate-200 dark:border-zinc-700 space-y-1 text-xs">
                          {ord.items.map((it, idx) => (
                            <div
                              key={`${ord.orderId}-${it.productId}-${idx}`}
                              className="flex items-center justify-between gap-2"
                            >
                              <span className="truncate">
                                <span className="font-semibold">{it.productName}</span>{' '}
                                <span className="font-mono text-slate-500 dark:text-zinc-400">({it.sku})</span>
                              </span>
                              <span className="font-mono tabular-nums shrink-0 text-slate-700 dark:text-zinc-300">
                                {it.quantity} × {formatInr(it.unitPrice)} = {formatInr(it.lineTotal)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {ord.notes && (
                        <div className="text-xs text-slate-600 dark:text-zinc-400">
                          <span className="font-semibold">Note:</span> {ord.notes}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        ) : activeTab === 'ledger' ? (
          <div className="space-y-6">
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Mechanic Trade Ledger (Google Sheet Sync)
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Billed mechanic invoices, credit balance, and loyalty points for {session.fullName} (@{session.username}).
                  </p>
                </div>

                <button
                  type="button"
                  disabled={ledgerLoading}
                  onClick={() => fetchMechanicLedger()}
                  className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${ledgerLoading ? 'animate-spin' : ''}`} />
                  {ledgerLoading ? 'Fetching Ledger...' : 'Refresh from Google Sheet'}
                </button>
              </div>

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
                        ? 'Live mechanic invoices pulled from linked Google Sheet'
                        : ledgerData.sheetNotice || 'Showing synced store mechanic ledger'}
                    </span>
                  </div>
                  <div className="font-mono text-slate-500 dark:text-zinc-400">
                    {ledgerData.mechanic.fullName}
                    {ledgerData.mechanic.username ? ` · @${ledgerData.mechanic.username}` : ''}
                    {ledgerData.mechanic.phone ? ` · ${ledgerData.mechanic.phone}` : ''}
                  </div>
                </div>
              )}
            </section>

            {ledgerLoading && !ledgerData ? (
              <div className="space-y-4">
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                  {[1, 2, 3, 4].map((n) => (
                    <div
                      key={n}
                      className="h-24 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse"
                    />
                  ))}
                </div>
                <div className="h-52 rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 animate-pulse" />
              </div>
            ) : ledgerData ? (
              <>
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
                      Total Trade Spend
                    </div>
                    <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {formatInr(ledgerData.summary.totalSpend)}
                    </div>
                    {ledgerData.summary.creditSpend > 0 && (
                      <div className="text-[11px] font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
                        Credit: {formatInr(ledgerData.summary.creditSpend)}
                      </div>
                    )}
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
                      {formatInr(ledgerData.summary.rewardValueInr)}
                    </div>
                  </div>
                </div>

                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="text-base font-bold">
                      Trade Invoice History ({filteredLedgerTxs.length})
                    </h3>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['ALL', 'CASH', 'UPI', 'CREDIT'] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => setLedgerPaymentFilter(mode)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer ${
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
                    <div className="py-10 text-center space-y-3">
                      <p className="text-sm text-slate-500 dark:text-zinc-400">
                        {ledgerData.transactions.length === 0
                          ? 'No billed mechanic invoices found for your account yet.'
                          : 'No mechanic invoices matched your current search or payment filter.'}
                      </p>
                      {ledgerData.transactions.length === 0 ? (
                        <button
                          type="button"
                          onClick={() => setActiveTab('catalog')}
                          className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                        >
                          Browse Trade Catalog
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            setLedgerQuery('');
                            setLedgerPaymentFilter('ALL');
                          }}
                          className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                        >
                          Reset Filters
                        </button>
                      )}
                    </div>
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
                                    {formatInr(tx.totalAmount)}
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
                                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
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
                                      {it.quantity} × {formatInr(it.unitPrice)} = {formatInr(it.lineTotal)}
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
                      Sent Mechanic Order Requests ({ledgerData.orders.length})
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
                              {ord.totalAmount > 0 ? formatInr(ord.totalAmount) : 'Order Note'}
                            </div>
                            <div className="text-slate-500 dark:text-zinc-400">
                              {ord.itemsCount} item{ord.itemsCount === 1 ? '' : 's'}
                              {ord.estimatedPoints > 0 ? ` · +${ord.estimatedPoints} pts` : ''}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                )}
              </>
            ) : null}
          </div>
        ) : (
        <>
        {/* Accumulated Earned Mechanic Points Banner */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  My Mechanic Loyalty Points
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Earned from billed KMS Auto Traders mechanic invoices ({pointsRules.mechanicPointsPer100} pts per ₹100.00 · 1 pt = {formatInr(pointsRules.pointValueInr)}).
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 sm:gap-5 shrink-0">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">Earned Points</div>
                <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                  {myPoints.earnedPoints} pts
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">Reward Value</div>
                <div className="text-lg font-extrabold font-mono tabular-nums">
                  {formatInr(myPoints.rewardValueInr)}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">My Invoices</div>
                <div className="text-lg font-extrabold font-mono tabular-nums">
                  {myPoints.ordersCount}
                </div>
              </div>
              {loyaltyData && (
                <div className="col-span-3 pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-700 dark:text-zinc-200">
                      {loyaltyData.summary.currentSlab
                        ? `${loyaltyData.summary.currentSlab.label} (${loyaltyData.summary.currentDiscountPct}% Auto Inv. Disc)`
                        : 'Loyalty Slab: Qualification Pending'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                      Wallet: {formatInr(loyaltyData.summary.approvedWalletBalance)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('loyalty')}
                    className="text-emerald-700 dark:text-emerald-400 font-bold underline cursor-pointer"
                  >
                    View Rewards &amp; Slabs →
                  </button>
                </div>
              )}
            </div>
          </div>
        </section>

        {/* Trade Value & Mechanic Points Calculator */}
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Calculator className="w-5 h-5 text-emerald-700 dark:text-emerald-400 shrink-0" />
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Product Select Trade Value &amp; Points Calculator
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Select parts and quantities to calculate total mechanic trade value and points earned on this order.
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
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Trade Value Total</div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                {formatInr(selection.totalValue)}
              </div>
            </div>
            <div className="rounded-xl bg-emerald-50/70 dark:bg-emerald-950/25 border border-emerald-200/80 dark:border-emerald-900/60 p-3.5">
              <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1">
                <Award className="w-3.5 h-3.5" />
                Order Points
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
                +{selection.estimatedPoints} pts
              </div>
            </div>
            <div className="rounded-xl bg-slate-50 dark:bg-zinc-950/70 border border-slate-200/80 dark:border-zinc-800 p-3.5">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Trade Margin vs MRP</div>
              <div className="text-xl font-extrabold font-mono tabular-nums mt-0.5">
                {formatInr(selection.mrpSavings)}
                {selection.rewardValueInr > 0 && (
                  <span className="text-[11px] font-normal text-emerald-700 dark:text-emerald-400 ml-1.5">
                    (+{formatInr(selection.rewardValueInr)} pts)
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
                      {qty} × Mech {formatInr(product.mechanicPrice)} (Retail {formatInr(product.retailPrice)} · MRP {formatInr(product.mrp)})
                    </span>
                  </div>
                  <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums font-bold">
                    <span>{formatInr(lineTotal)}</span>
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
              className={`p-3.5 rounded-xl border text-xs font-semibold flex flex-wrap items-center justify-between gap-3 ${
                orderResult.type === 'ok'
                  ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                  : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
              }`}
            >
              <span>{orderResult.text}</span>
              <div className="flex items-center gap-3 shrink-0">
                {orderResult.type === 'ok' && (
                  <>
                    <a
                      href={`https://wa.me/916374381183?text=${encodeURIComponent(
                        `*KMS Auto Traders Mechanic Order*\nGarage Phone: ${contactPhone}\nNotes: ${orderNotes || 'None'}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                    >
                      Send on WhatsApp →
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        setActiveTab('orders');
                        fetchMechanicOrders();
                      }}
                      className="underline font-bold cursor-pointer"
                    >
                      View My Orders →
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setOrderResult(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            </div>
          )}

          <div className="border-t border-slate-200 dark:border-zinc-800 pt-4 space-y-2.5">
            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
              <div className="sm:col-span-4 relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  value={contactPhone}
                  onChange={(e) => setContactPhone(e.target.value)}
                  placeholder="Garage Mobile No."
                  className="w-full min-h-[44px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="sm:col-span-5">
                <input
                  type="text"
                  value={orderNotes}
                  onChange={(e) => setOrderNotes(e.target.value)}
                  placeholder="Order / Part request note (e.g. urgent pickup, bike model)..."
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="button"
                  disabled={submittingOrder || (selection.itemCount === 0 && !orderNotes.trim())}
                  onClick={handleSendMechanicOrder}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" />
                  {submittingOrder ? 'Sending...' : 'Send Order'}
                </button>
              </div>
            </div>
          </div>
        </section>

        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search spare parts by name, part code (SKU), or category..."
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
              disabled={loading || isRefreshingPrices}
              onClick={() => {
                forceRefreshRef.current = true;
                setRetryTick((t) => t + 1);
              }}
              className="min-h-[46px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center justify-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${(loading || isRefreshingPrices) ? 'animate-spin' : ''}`} />
              Refresh Prices
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-zinc-400">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Current Pricing Version: v{pricingVersion}
              </span>
              {lastPriceUpdatedAt && (
                <span>· Last Price Updated: {new Date(lastPriceUpdatedAt).toLocaleString()}</span>
              )}
            </div>
            {priceSyncNotice && (
              <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold">
                <span>{priceSyncNotice}</span>
                <button
                  type="button"
                  onClick={() => setPriceSyncNotice(null)}
                  className="underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setCategory('all')}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === 'all'
                  ? 'bg-emerald-700 text-white'
                  : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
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
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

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
          <div className="p-6 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-red-800 dark:text-red-200">
                  {sheetsAuthRequired
                    ? 'Google Sheets Mechanic Authentication Required'
                    : hasActiveSheetSession
                      ? 'Mechanic Session Active — Unable to Load Trade Catalog'
                      : 'Unable to Load Trade Catalog from Google Sheets'}
                </h3>
                <p className="text-xs text-red-700 dark:text-red-300">{error}</p>
              </div>
            </div>

            {sheetsAuthRequired && (
              <form
                onSubmit={handleMechanicSheetsAuth}
                className="p-4 rounded-xl border border-red-200 dark:border-red-900/70 bg-white dark:bg-zinc-900 space-y-3"
              >
                <div className="text-xs font-bold text-slate-900 dark:text-white">
                  Verify Google Sheet Credentials to Load Mechanic Rates
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Authenticates against the Google Sheets USERS tab (Role = MECHANIC, Active = TRUE) and restores across restarts.
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-4 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                      Google Sheet Username
                    </label>
                    <input
                      type="text"
                      value={sheetAuthUsername}
                      onChange={(e) => setSheetAuthUsername(e.target.value)}
                      placeholder="Username in USERS sheet"
                      required
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-4 space-y-1">
                    <label className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400">
                      Google Sheet Password
                    </label>
                    <input
                      type="password"
                      value={sheetAuthPassword}
                      onChange={(e) => setSheetAuthPassword(e.target.value)}
                      placeholder="Password in USERS sheet"
                      required
                      className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <div className="sm:col-span-4">
                    <button
                      type="submit"
                      disabled={sheetAuthBusy || retryingConnection || !sheetAuthUsername.trim() || !sheetAuthPassword}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                    >
                      {sheetAuthBusy ? 'Verifying...' : 'Authenticate & Load Rates'}
                    </button>
                  </div>
                </div>
                {sheetAuthError && (
                  <p role="alert" className="text-xs font-semibold text-red-700 dark:text-red-400">
                    {sheetAuthError}
                  </p>
                )}
              </form>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                disabled={loading || sheetAuthBusy || retryingConnection}
                onClick={handleRetryConnection}
                className="min-h-[40px] px-4 rounded-xl bg-red-700 hover:bg-red-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${(loading || retryingConnection) ? 'animate-spin' : ''}`} />
                {retryingConnection ? 'Retrying Connection...' : 'Retry Connection'}
              </button>
            </div>
          </div>
        ) : products.length === 0 ? (
          <div className="p-10 text-center bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl space-y-3">
            <p className="text-sm font-medium text-slate-600 dark:text-zinc-400">
              {query || category !== 'all'
                ? 'No spare parts matched your search in Google Sheets.'
                : 'No products returned by Google Sheets.'}
            </p>
            {query || category !== 'all' ? (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  setCategory('all');
                }}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
              >
                Reset Search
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
              const isOut = item.availabilityStatus === 'Out of Stock' || item.currentStock <= 0;
              const isLow = item.availabilityStatus === 'Low Stock';
              const isUnpriced = Boolean(item.mechanicPriceMissing) || item.mechanicPrice <= 0;
              const qty = selectedQty[item.productId] || 0;
              const lineValue = qty * item.mechanicPrice;
              return (
                <article
                  key={item.productId}
                  role="button"
                  tabIndex={0}
                  aria-label={`View details for ${item.productName}`}
                  onClick={() => setDetailProduct(item)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setDetailProduct(item);
                    }
                  }}
                  className={`bg-white dark:bg-zinc-900 border rounded-2xl p-5 space-y-4 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-md cursor-pointer focus:outline-none focus:ring-2 focus:ring-[#065295] ${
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
                              Low Stock · {item.currentStock} units
                            </span>
                          ) : (
                            <span className="text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              In Stock · {item.currentStock} units
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      {isUnpriced ? (
                        <>
                          <div className="text-sm font-extrabold text-amber-700 dark:text-amber-400">
                            Price Not Set
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            Mechanic Rate Pending
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            {formatInr(item.mechanicPrice)}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                            Mechanic Price
                          </div>
                        </>
                      )}
                      <div className="text-xs font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                        Retail {formatInr(item.retailPrice)}
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-400 dark:text-zinc-500">
                        MRP {formatInr(item.mrp)}
                      </div>
                    </div>
                  </div>

                  {/* Quantity Select & Trade Value Row */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isOut || isUnpriced || qty <= 0}
                        onClick={() => updateQty(item, qty - 1)}
                        aria-label={`Decrease quantity for ${item.productName}`}
                        className="min-h-[40px] min-w-[40px] rounded-xl border border-slate-200 dark:border-zinc-700 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                      >
                        <Minus className="w-4 h-4" />
                      </button>
                      <input
                        type="number"
                        min={0}
                        max={item.currentStock}
                        disabled={isOut || isUnpriced}
                        value={qty}
                        onChange={(e) => updateQty(item, Number(e.target.value))}
                        aria-label={`Quantity for ${item.productName}`}
                        className="w-14 min-h-[40px] text-center rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono font-bold tabular-nums focus:outline-none focus:ring-2 focus:ring-emerald-600 disabled:opacity-40"
                      />
                      <button
                        type="button"
                        disabled={isOut || isUnpriced || qty >= item.currentStock}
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
                          Trade Value: <span className="text-emerald-700 dark:text-emerald-400">{formatInr(lineValue)}</span>
                        </div>
                      ) : (
                        <span className="text-slate-400 dark:text-zinc-500 font-sans">
                          {isOut ? 'Unavailable' : isUnpriced ? 'Mechanic price pending' : 'Select qty to calculate'}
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
        {activeTab === 'loyalty' && (
          <div className="space-y-6">
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Gift className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Monthly Rewards &amp; Loyalty Benefits
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Part A: Automatic Slab Discount on Invoices · Part B: Month-End Reward Wallet &amp; Credit Notes
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <input
                    type="month"
                    value={loyaltyMonth}
                    onChange={(e) => setLoyaltyMonth(e.target.value)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                  />
                  <button
                    type="button"
                    disabled={loyaltyLoading}
                    onClick={() => void fetchMechanicLoyalty()}
                    className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loyaltyLoading ? 'animate-spin' : ''}`} />
                    Refresh
                  </button>
                </div>
              </div>

              {loyaltyError && (
                <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
                  {loyaltyError}
                </div>
              )}

              {loyaltyData && (
                <>
                  {loyaltyData.summary.nextExpiringAmount > 0 && loyaltyData.summary.nextExpiringAt && (
                    <div className="p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-center gap-2.5">
                      <Clock className="w-4 h-4 shrink-0 text-amber-600" />
                      <span>
                        <span className="font-bold">Reward Expiry Alert:</span> {formatInr(loyaltyData.summary.nextExpiringAmount)} in your wallet expires on{' '}
                        <span className="font-mono font-bold">{new Date(loyaltyData.summary.nextExpiringAt).toLocaleDateString()}</span>. Redeem against your upcoming invoices before expiry.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-2 lg:grid-cols-3 gap-3">
                    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-4">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        Current Month Net Purchases
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                        {formatInr(loyaltyData.summary.monthlyPurchaseTotal)}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {loyaltyData.summary.invoiceCount} finalized invoice{loyaltyData.summary.invoiceCount === 1 ? '' : 's'}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-4">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        Qualifying Slab &amp; Invoice Discount
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                        {loyaltyData.summary.currentSlab ? loyaltyData.summary.currentSlab.label : 'No Slab Yet'} ({loyaltyData.summary.currentDiscountPct}%)
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Saved this month: {formatInr(loyaltyData.summary.invoiceDiscountSavedThisMonth)}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-4">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        Next Slab Target
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                        {loyaltyData.summary.nextSlab
                          ? formatInr(loyaltyData.summary.nextSlab.minPurchase)
                          : 'Top Tier Unlocked'}
                      </div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        {loyaltyData.summary.nextSlab
                          ? `${formatInr(loyaltyData.summary.amountNeededForNextSlab)} more needed for ${loyaltyData.summary.nextSlab.label}`
                          : 'Maximum slab benefits active'}
                      </div>
                    </div>

                    <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 p-4">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        Pending Month-End Reward ({loyaltyData.summary.monthEndRewardPct}%)
                      </div>
                      <div className="text-xl font-extrabold font-mono tabular-nums text-blue-700 dark:text-blue-400 mt-1">
                        {formatInr(loyaltyData.summary.pendingMonthEndReward)}
                      </div>
                      <div className="text-[11px] font-semibold mt-0.5">
                        Status: {loyaltyData.summary.monthApprovalStatus}
                        {loyaltyData.summary.creditNoteNumber ? ` · CN ${loyaltyData.summary.creditNoteNumber}` : ''}
                      </div>
                    </div>

                    <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/25 p-4 col-span-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <div className="text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                            <Wallet className="w-3.5 h-3.5" />
                            Approved Reward Wallet Balance
                          </div>
                          <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                            {formatInr(loyaltyData.summary.approvedWalletBalance)}
                          </div>
                          <div className="text-[11px] text-emerald-800/80 dark:text-emerald-300/80 mt-0.5 font-mono">
                            Spendable: {formatInr(loyaltyData.summary.spendableWalletBalance)}
                            {loyaltyData.summary.pendingRedemptionAmount > 0
                              ? ` · Pending Approval: ${formatInr(loyaltyData.summary.pendingRedemptionAmount)}`
                              : ''}
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-600 dark:text-zinc-400 max-w-xs">
                          {loyaltyData.allowWalletWithInvoiceDiscount
                            ? 'Wallet balance can be combined with automatic invoice slab discounts.'
                            : 'Policy: Wallet redemption applies on invoices where instant slab discount is not stacked.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Slab Progress Bar */}
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 p-4 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold">
                      <span>Monthly Slab Progress</span>
                      <span className="font-mono text-emerald-700 dark:text-emerald-400">
                        {loyaltyData.summary.progressPct.toFixed(1)}%
                      </span>
                    </div>
                    <div className="h-3 w-full rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all duration-300"
                        style={{ width: `${Math.min(100, Math.max(0, loyaltyData.summary.progressPct))}%` }}
                      />
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                      {loyaltyData.summary.nextSlab
                        ? `Purchase ${formatInr(loyaltyData.summary.amountNeededForNextSlab)} more this month to unlock ${loyaltyData.summary.nextSlab.label} (${loyaltyData.summary.nextSlab.invoiceDiscountPct}% Invoice Discount + ${loyaltyData.summary.nextSlab.monthEndRewardPct}% Month-End Reward).`
                        : 'You have achieved the highest monthly slab tier for this month!'}
                    </div>
                  </div>
                </>
              )}
            </section>

            {loyaltyData && (
              <>
                {/* Slab Tiers Reference + Redemption Form */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                  <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-extrabold">Monthly Loyalty Slab Tiers</h3>
                    <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 dark:bg-zinc-950 font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                          <tr>
                            <th className="p-2.5">Tier</th>
                            <th className="p-2.5">Monthly Purchase Range</th>
                            <th className="p-2.5 text-right">Auto Inv. Disc %</th>
                            <th className="p-2.5 text-right">Month-End Reward %</th>
                            <th className="p-2.5 text-right">Validity</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {loyaltyData.slabs.map((slab) => {
                            const isCurrent = loyaltyData.summary.currentSlab?.slabId === slab.slabId;
                            return (
                              <tr
                                key={slab.slabId}
                                className={isCurrent ? 'bg-emerald-50/70 dark:bg-emerald-950/25 font-bold' : ''}
                              >
                                <td className="p-2.5">
                                  {slab.label}
                                  {isCurrent && (
                                    <span className="ml-1.5 text-[10px] font-extrabold text-emerald-700 dark:text-emerald-400">
                                      (Active)
                                    </span>
                                  )}
                                </td>
                                <td className="p-2.5 font-mono">
                                  {formatInr(slab.minPurchase)} –{' '}
                                  {slab.maxPurchase !== null ? formatInr(slab.maxPurchase) : 'Above'}
                                </td>
                                <td className="p-2.5 text-right font-mono">{slab.invoiceDiscountPct}%</td>
                                <td className="p-2.5 text-right font-mono">{slab.monthEndRewardPct}%</td>
                                <td className="p-2.5 text-right font-mono">{slab.rewardExpiryDays}d</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </section>

                  <section className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                    <h3 className="text-sm font-extrabold flex items-center gap-2">
                      <Wallet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Request Wallet Redemption
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      Submit a redemption request for Owner approval (or ask the Owner to apply your wallet directly at billing).
                    </p>
                    <form onSubmit={handleSubmitRedeemRequest} className="space-y-3">
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">
                          Amount to Redeem (Max {formatInr(loyaltyData.summary.spendableWalletBalance)})
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          min="1"
                          max={Math.max(1, loyaltyData.summary.spendableWalletBalance)}
                          disabled={loyaltyData.summary.spendableWalletBalance <= 0 || redeemBusy}
                          value={redeemAmountInput}
                          onChange={(e) => setRedeemAmountInput(e.target.value)}
                          placeholder="0.00"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] font-semibold mb-1">Note (optional)</label>
                        <input
                          type="text"
                          value={redeemNotesInput}
                          onChange={(e) => setRedeemNotesInput(e.target.value)}
                          placeholder="e.g. Apply to next spare parts invoice"
                          className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                        />
                      </div>
                      {redeemNotice && (
                        <div
                          className={`p-2.5 rounded-xl border text-xs font-semibold ${
                            redeemNotice.type === 'ok'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                              : 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-300'
                          }`}
                        >
                          {redeemNotice.text}
                        </div>
                      )}
                      <button
                        type="submit"
                        disabled={
                          redeemBusy ||
                          loyaltyData.summary.spendableWalletBalance <= 0 ||
                          loyaltyData.summary.pendingRedemptionAmount > 0
                        }
                        className="w-full min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-45 text-white text-xs font-bold cursor-pointer"
                      >
                        {loyaltyData.summary.pendingRedemptionAmount > 0
                          ? 'Pending Request Already Active'
                          : redeemBusy
                            ? 'Submitting...'
                            : 'Submit Redemption Request'}
                      </button>
                    </form>
                  </section>
                </div>

                {/* Recent Invoice Discounts */}
                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-extrabold">
                    Invoice Discounts Applied ({loyaltyMonth})
                  </h3>
                  {loyaltyData.invoiceDiscounts.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      No automatic invoice slab discounts recorded for {loyaltyMonth} yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 dark:bg-zinc-950 font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                          <tr>
                            <th className="p-2.5">Invoice</th>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Slab</th>
                            <th className="p-2.5 text-right">Gross</th>
                            <th className="p-2.5 text-right">Inv Disc</th>
                            <th className="p-2.5 text-right">Wallet Used</th>
                            <th className="p-2.5 text-right">Net Final</th>
                            <th className="p-2.5">Status</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {loyaltyData.invoiceDiscounts.map((d) => (
                            <tr key={d.discountId}>
                              <td className="p-2.5 font-mono font-bold">{d.invoiceNo}</td>
                              <td className="p-2.5 font-mono whitespace-nowrap">
                                {new Date(d.createdAt).toLocaleDateString()}
                              </td>
                              <td className="p-2.5">{d.slabLabel} ({d.discountPct}%)</td>
                              <td className="p-2.5 text-right font-mono">{formatInr(d.grossAmount)}</td>
                              <td className="p-2.5 text-right font-mono text-emerald-700 dark:text-emerald-400">
                                {formatInr(-Math.abs(d.discountAmount))}
                              </td>
                              <td className="p-2.5 text-right font-mono">
                                {d.walletRedeemedAmount > 0 ? formatInr(-Math.abs(d.walletRedeemedAmount)) : '—'}
                              </td>
                              <td className="p-2.5 text-right font-mono font-bold">{formatInr(d.netAmount)}</td>
                              <td className="p-2.5 font-bold">{d.status}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>

                {/* Reward Wallet Ledger History */}
                <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
                  <h3 className="text-sm font-extrabold">Reward Wallet Ledger History</h3>
                  {loyaltyData.wallet.history.length === 0 ? (
                    <p className="text-xs text-slate-500 py-4 text-center">
                      No wallet credits or redemptions recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                      <table className="w-full text-xs text-left border-collapse">
                        <thead className="bg-slate-50 dark:bg-zinc-950 font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                          <tr>
                            <th className="p-2.5">Date</th>
                            <th className="p-2.5">Type</th>
                            <th className="p-2.5 text-right">Amount</th>
                            <th className="p-2.5 text-right">Balance</th>
                            <th className="p-2.5">Status</th>
                            <th className="p-2.5">Notes / Expiry</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {loyaltyData.wallet.history.map((h) => (
                            <tr key={h.ledgerId}>
                              <td className="p-2.5 font-mono whitespace-nowrap">
                                {new Date(h.createdAt).toLocaleString()}
                              </td>
                              <td className="p-2.5 font-semibold">{h.entryType.replace(/_/g, ' ')}</td>
                              <td
                                className={`p-2.5 text-right font-mono font-bold ${
                                  h.direction === 'CREDIT'
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-red-700 dark:text-red-400'
                                }`}
                              >
                                {h.direction === 'CREDIT' ? `+${formatInr(h.amount)}` : formatInr(-Math.abs(h.amount))}
                              </td>
                              <td className="p-2.5 text-right font-mono">{formatInr(h.balanceAfter)}</td>
                              <td className="p-2.5 font-bold">{h.status}</td>
                              <td className="p-2.5 text-slate-500">
                                {h.notes || '—'}
                                {h.expiresAt && ` · Exp: ${new Date(h.expiresAt).toLocaleDateString()}`}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </section>
              </>
            )}
          </div>
        )}
      </main>

      <MechanicProductDetailModal
        product={detailProduct}
        qty={detailProduct ? selectedQty[detailProduct.productId] || 0 : 0}
        onUpdateQty={updateQty}
        onClose={() => setDetailProduct(null)}
      />
    </div>
  );
}
