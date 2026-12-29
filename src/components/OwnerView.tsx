import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  BatteryCharging,
  Boxes,
  Calculator,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Edit3,
  FileSpreadsheet,
  FolderKanban,
  Gift,
  History,
  IdCard,
  Inbox,
  IndianRupee,
  Link2,
  Loader2,
  MessageSquare,
  Package,
  Phone,
  Plus,
  Printer,
  QrCode,
  Receipt,
  RefreshCw,
  Scale,
  ScanLine,
  Search,
  ShieldCheck,
  ShoppingCart,
  Tag,
  Trash2,
  TrendingUp,
  Truck,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import type {
  AccountingSummaryResponse,
  BatterySerialRecord,
  BulkCategoryItemResult,
  CustomerSearchLeadRecord,
  DashboardSummary,
  InvoiceLoyaltyPreview,
  MasterSyncAuditResponse,
  MechanicWalletSnapshot,
  OrderRequestRecord,
  OverviewChartsResponse,
  OwnerNotificationsResponse,
  OwnerProduct,
  PointsRules,
  PointsSummary,
  PricingSettingsConfig,
  PurchaseRecord,
  SafeUser,
  SaleItemRecord,
  SaleRecord,
  StockMovementRecord,
  UserSession,
} from '../types';
import {
  isBatteryProduct,
  normalizeSerialNumber,
  parseBatchSerialInput,
} from '../utils/batterySerials';
import { buildInventoryCsv, formatInventoryCsvFilename } from '../utils/inventoryCsv';
import { AutomaticPricingPanel } from './AutomaticPricingPanel';
import { BarcodeScannerModal } from './BarcodeScannerModal';
import { BatterySerialsPanel } from './BatterySerialsPanel';
import {
  ConfirmDialog,
  DashboardLayout,
  DataTable,
  EmptyState,
  FilterPanel,
  KPIStatCard,
  LoadingState,
  OverviewCharts,
  PageHeader,
  SearchBar,
  StatusBadge,
  type GlobalSearchMatch,
  type NotificationItem,
  type SidebarNavItem,
} from './erp';
import { broadcastPriceApproval } from '../utils/pricingSync';
import { extractOrderPayload, normalizeOrderList } from '../utils/orderUtils';
import { MechanicPriceImportModal } from './MechanicPriceImportModal';
import { OwnerCustomersPanel } from './OwnerCustomersPanel';
import { OwnerDataSafetyPanel } from './OwnerDataSafetyPanel';
import { OwnerEnquiriesPanel } from './OwnerEnquiriesPanel';
import { OwnerExpensesSection } from './OwnerExpensesSection';
import { OwnerHomeOffersPanel } from './OwnerHomeOffersPanel';
import { OwnerLoyaltyPanel } from './OwnerLoyaltyPanel';
import { OwnerPurchaseEditModal } from './OwnerPurchaseEditModal';
import { OwnerSaleEditModal } from './OwnerSaleEditModal';
import { OwnerStaffPanel } from './OwnerStaffPanel';
import { OwnerUserEditModal, OwnerUserHistoryModal } from './OwnerUserEditModals';
import { PrintableSaleInvoiceModal } from './PrintableSaleInvoiceModal';
import { ProductThumb } from './ProductThumb';
import { PublicHomeVisibilityPanel } from './PublicHomeVisibilityPanel';
import { PWAInstallBanner } from './PWAInstallButton';
import { VisitorAnalyticsPanel } from './VisitorAnalyticsPanel';

interface OwnerViewProps {
  session: UserSession;
  onLogout: () => void;
}

type OwnerTab =
  | 'overview'
  | 'orders'
  | 'enquiries'
  | 'products'
  | 'batteries'
  | 'purchases'
  | 'pricing'
  | 'sales'
  | 'loyalty'
  | 'reports'
  | 'accounting'
  | 'analytics'
  | 'home-offers'
  | 'customers'
  | 'staff'
  | 'users'
  | 'data-safety';

export function OwnerView({ session, onLogout }: OwnerViewProps) {
  const [tab, setTab] = useState<OwnerTab>('overview');
  const [ownerNotificationsData, setOwnerNotificationsData] = useState<OwnerNotificationsResponse | null>(null);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [globalSearchQuery, setGlobalSearchQuery] = useState('');
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [overviewCharts, setOverviewCharts] = useState<OverviewChartsResponse | null>(null);
  const [lowStock, setLowStock] = useState<OwnerProduct[]>([]);
  const [products, setProducts] = useState<OwnerProduct[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [purchaseQuery, setPurchaseQuery] = useState('');
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [saleItems, setSaleItems] = useState<SaleItemRecord[]>([]);
  const [availableBatterySerials, setAvailableBatterySerials] = useState<BatterySerialRecord[]>([]);
  const [movements, setMovements] = useState<StockMovementRecord[]>([]);
  const [movementQuery, setMovementQuery] = useState('');
  const [movementTypeFilter, setMovementTypeFilter] = useState<'ALL' | 'PURCHASE' | 'SALE' | 'ADJUSTMENT'>('ALL');
  const [users, setUsers] = useState<SafeUser[]>([]);
  const [userQuery, setUserQuery] = useState('');
  const [orders, setOrders] = useState<OrderRequestRecord[]>([]);
  const [newEnquiriesCount, setNewEnquiriesCount] = useState(0);
  const [customerSearches, setCustomerSearches] = useState<CustomerSearchLeadRecord[]>([]);
  const [orderFilter, setOrderFilter] = useState<'ALL' | 'NEW' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED'>('ALL');
  const [orderBuyerFilter, setOrderBuyerFilter] = useState<'ALL' | 'MECHANIC' | 'CUSTOMER'>('ALL');
  const [orderQuery, setOrderQuery] = useState('');
  const [activeBillingOrderId, setActiveBillingOrderId] = useState<string | null>(null);
  const [appsScriptUrl, setAppsScriptUrl] = useState('');
  const [savedAppsScriptUrl, setSavedAppsScriptUrl] = useState('');
  const [savingAppsScriptUrl, setSavingAppsScriptUrl] = useState(false);
  const [pointsSummary, setPointsSummary] = useState<PointsSummary | null>(null);
  const [pointsRules, setPointsRules] = useState<PointsRules>({
    customerPointsPer100: 1,
    mechanicPointsPer100: 2,
    pointValueInr: 1,
  });
  const [custPtsRateInput, setCustPtsRateInput] = useState('1');
  const [mechPtsRateInput, setMechPtsRateInput] = useState('2');
  const [pointValInput, setPointValInput] = useState('1');

  const [loading, setLoading] = useState(true);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [productsLoading, setProductsLoading] = useState(false);
  const [secondaryLoading, setSecondaryLoading] = useState(false);
  const [csvDownloading, setCsvDownloading] = useState(false);
  const [productsPage, setProductsPage] = useState(1);
  const [productsPageSize, setProductsPageSize] = useState<25 | 50 | 100>(50);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeletePurchase, setConfirmDeletePurchase] = useState<{ id: string; invoiceNo: string } | null>(null);
  const [deletingPurchase, setDeletingPurchase] = useState(false);
  const [confirmDeleteSale, setConfirmDeleteSale] = useState<{ id: string; invoiceNo: string } | null>(null);
  const [deletingSale, setDeletingSale] = useState(false);
  const [confirmClearLeads, setConfirmClearLeads] = useState(false);
  const [clearingLeads, setClearingLeads] = useState(false);
  const [productsError, setProductsError] = useState<string | null>(null);
  const [pricingNotice, setPricingNotice] = useState<string | null>(null);
  const [sheetsAuthRequired, setSheetsAuthRequired] = useState(false);
  const [sheetsAuthStatus, setSheetsAuthStatus] = useState<{
    status: 'AUTHENTICATED' | 'EXPIRED' | 'NOT_AUTHENTICATED';
    connected: boolean;
    expired: boolean;
    username: string;
    expiresAt: number;
    expiredAt?: number;
  } | null>(null);
  const [sheetsAuthLoading, setSheetsAuthLoading] = useState(false);

  const dashboardInflightRef = useRef<Promise<void> | null>(null);
  const productsInflightRef = useRef<Promise<OwnerProduct[]> | null>(null);
  const hasLoadedProductsRef = useRef(false);
  const loadedSecondaryTabsRef = useRef<Set<string>>(new Set());
  const activeTabRef = useRef<OwnerTab>('overview');
  activeTabRef.current = tab;
  const productsRef = useRef<OwnerProduct[]>([]);
  productsRef.current = products;

  const [accountingData, setAccountingData] = useState<AccountingSummaryResponse | null>(null);
  const [dayBookFilter, setDayBookFilter] = useState<
    | 'ALL'
    | 'SALE'
    | 'PURCHASE'
    | 'CREDIT_SETTLEMENT'
    | 'INVOICE_DISCOUNT'
    | 'WALLET_CREDIT'
    | 'WALLET_REDEMPTION'
    | 'CREDIT_NOTE'
    | 'WALLET_ADJUSTMENT'
  >('ALL');
  const [dayBookDate, setDayBookDate] = useState('');
  const [showCategoryPanel, setShowCategoryPanel] = useState(false);
  const [renameFromCat, setRenameFromCat] = useState('');
  const [renameToCat, setRenameToCat] = useState('');
  const [renamingCategory, setRenamingCategory] = useState(false);

  /* ---- MASTER PRODUCT SYNC AUDIT STATE (12 FIELDS ONLY, NO GST/HSN) ---- */
  const [showAuditPanel, setShowAuditPanel] = useState(false);
  const [auditLoading, setAuditLoading] = useState(false);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [auditData, setAuditData] = useState<MasterSyncAuditResponse | null>(null);
  const [auditFilter, setAuditFilter] = useState<'ALL' | 'ISSUES' | 'MATCHED'>('ALL');
  const [auditQuery, setAuditQuery] = useState('');

  /* ---- BULK CATEGORY UPDATE STATE (UNLIMITED SELECTION) ---- */
  const [selectedProductIds, setSelectedProductIds] = useState<Set<string>>(() => new Set());
  const [bulkTargetCategory, setBulkTargetCategory] = useState('Engine Oils');
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkSyncGoogleSheets, setBulkSyncGoogleSheets] = useState(false);
  const [bulkConfirmChecked, setBulkConfirmChecked] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);
  const [bulkCompleted, setBulkCompleted] = useState(false);
  const [bulkBatchProgress, setBulkBatchProgress] = useState<{
    processed: number;
    total: number;
    currentBatch: number;
    totalBatches: number;
  }>({ processed: 0, total: 0, currentBatch: 0, totalBatches: 0 });
  const [bulkResults, setBulkResults] = useState<BulkCategoryItemResult[]>([]);
  const [bulkFatalError, setBulkFatalError] = useState<string | null>(null);

  const authHeaders = useCallback(
    () => ({
      'Content-Type': 'application/json',
      'X-Requested-With': 'KMSAutoClient',
      ...(session.csrfToken ? { 'X-CSRF-Token': session.csrfToken } : {}),
      ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
    }),
    [session.csrfToken, session.token]
  );

  async function safeJson<T = any>(res: Response): Promise<T> {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const raw = await res.text();
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new Error(`Empty response from server (HTTP ${res.status}).`);
    }
    const isJsonContentType =
      contentType.includes('application/json') || contentType.includes('+json');
    if (!isJsonContentType) {
      let urlLabel = '';
      if (res.url) {
        try {
          urlLabel = ` [${new URL(res.url).pathname}]`;
        } catch {
          urlLabel = '';
        }
      }
      if (contentType.includes('text/html') || trimmed.startsWith('<')) {
        throw new Error(
          `Server returned HTML${urlLabel} (${contentType || 'text/html'}, HTTP ${res.status}) instead of JSON. Please refresh the page and try again.`
        );
      }
      throw new Error(
        `Expected JSON response${urlLabel}, got "${contentType || 'unknown'}" (HTTP ${res.status}).`
      );
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      throw new Error(`Invalid JSON response from server (HTTP ${res.status}).`);
    }
  }

  const fetchJson = useCallback(
    async (url: string) => {
      const res = await fetch(url, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (ct.includes('text/html')) {
        await new Promise((r) => setTimeout(r, 400));
        const retry = await fetch(url, {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (retry.status === 401 || retry.status === 403) {
          onLogout();
          throw new Error('Unauthorized Owner session');
        }
        return safeJson(retry);
      }
      return safeJson(res);
    },
    [authHeaders, onLogout]
  );

  // Phase 1: Lightweight initial Owner Dashboard summary (zero product catalog, zero product images, zero Zoho blocking)
  const loadDashboardSummary = useCallback(async () => {
    if (dashboardInflightRef.current) {
      return dashboardInflightRef.current;
    }
    const promise = (async () => {
      setLoading(true);
      setDashboardError(null);
      try {
        const [dashRes, setRes, ordRes, chartsRes, enqRes] = await Promise.all([
          fetchJson('/api/owner/dashboard?omitImages=1'),
          fetchJson('/api/owner/settings'),
          fetchJson('/api/owner/orders'),
          fetchJson('/api/owner/overview-charts').catch(() => ({ ok: false })),
          fetchJson('/api/owner/enquiries').catch(() => ({ ok: false })),
        ]);
        if (dashRes.ok) {
          setSummary(dashRes.summary);
          setLowStock(dashRes.lowStockProducts || []);
          setPointsSummary(dashRes.pointsSummary || null);
        } else {
          setDashboardError(dashRes.error || 'Unable to load dashboard summary.');
        }
        if (chartsRes && chartsRes.ok) {
          setOverviewCharts(chartsRes as OverviewChartsResponse);
        }
        if (enqRes && enqRes.ok && Array.isArray(enqRes.enquiries)) {
          setNewEnquiriesCount(
            enqRes.enquiries.filter(
              (item: { Status?: unknown }) => String(item?.Status || '').toUpperCase() === 'NEW'
            ).length
          );
        }
        if (setRes.ok) {
          const authoritativeUrl = String(setRes.settings?.appsScriptUrl || '').trim();
          setSavedAppsScriptUrl(authoritativeUrl);
          setAppsScriptUrl(authoritativeUrl);
          const cRate = Number(setRes.settings?.customerPointsPer100 ?? 1);
          const mRate = Number(setRes.settings?.mechanicPointsPer100 ?? 2);
          const pVal = Number(setRes.settings?.pointValueInr ?? 1);
          setPointsRules({
            customerPointsPer100: cRate,
            mechanicPointsPer100: mRate,
            pointValueInr: pVal,
          });
          setCustPtsRateInput(String(cRate));
          setMechPtsRateInput(String(mRate));
          setPointValInput(String(pVal));
        }
        if (ordRes.ok) {
          setOrders(normalizeOrderList(ordRes.orders));
          setCustomerSearches(Array.isArray(ordRes.customerSearches) ? ordRes.customerSearches : []);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to load owner dashboard.';
        setDashboardError(msg);
        setBanner({ type: 'err', text: msg });
      } finally {
        setLoading(false);
        dashboardInflightRef.current = null;
      }
    })();
    dashboardInflightRef.current = promise;
    return promise;
  }, [fetchJson]);

  const loadSheetsAuthStatus = useCallback(async () => {
    try {
      const stRes = await fetchJson('/api/owner/sheets-auth/status');
      if (stRes.ok) {
        const connected = Boolean(stRes.connected);
        const expired = Boolean(stRes.expired) && !connected;
        const status: 'AUTHENTICATED' | 'EXPIRED' | 'NOT_AUTHENTICATED' =
          stRes.status === 'AUTHENTICATED' || stRes.status === 'EXPIRED' || stRes.status === 'NOT_AUTHENTICATED'
            ? stRes.status
            : connected
              ? 'AUTHENTICATED'
              : expired
                ? 'EXPIRED'
                : 'NOT_AUTHENTICATED';
        setSheetsAuthStatus({
          status,
          connected,
          expired,
          username: String(stRes.username || ''),
          expiresAt: Number(stRes.expiresAt || 0),
          expiredAt: Number(stRes.expiredAt || 0),
        });
        if (expired) {
          setSheetsAuthRequired(true);
        } else if (connected) {
          setSheetsAuthRequired(false);
        }
      }
    } catch {
      // Non-blocking status check
    }
  }, [fetchJson]);

  // Phase 2: On-demand products loading (deduplicated single-flight, never blocks initial login or overview)
  const loadProducts = useCallback(
    async (opts?: { refresh?: boolean }): Promise<OwnerProduct[]> => {
      const refresh = Boolean(opts?.refresh);
      if (productsInflightRef.current && !refresh) {
        return productsInflightRef.current;
      }
      const promise = (async () => {
        setProductsLoading(true);
        if (refresh) setProductsError(null);
        try {
          const prodRes = await fetchJson(`/api/owner/products${refresh ? '?refresh=1' : ''}`);
          if (prodRes.ok) {
            const list = Array.isArray(prodRes.products) ? (prodRes.products as OwnerProduct[]) : [];
            setProducts(list);
            hasLoadedProductsRef.current = true;
            setSheetsAuthRequired(false);
            setPricingNotice(prodRes.pricingNotice ? String(prodRes.pricingNotice) : null);
            setProductsError(prodRes.sheetsWarning ? String(prodRes.sheetsWarning) : null);
            return list;
          }
          setPricingNotice(null);
          setSheetsAuthRequired(Boolean(prodRes.sheetsAuthRequired));
          if (prodRes.sheetsAuthStatus === 'EXPIRED' || prodRes.sheetsAuthExpired) {
            setSheetsAuthStatus((prev) => ({
              status: 'EXPIRED',
              connected: false,
              expired: true,
              username: prev?.username || '',
              expiresAt: prev?.expiresAt || 0,
              expiredAt: Date.now(),
            }));
          } else if (prodRes.sheetsAuthRequired) {
            void loadSheetsAuthStatus();
          }
          setProductsError(prodRes.error || 'Unable to load products from Google Sheets.');
          return productsRef.current;
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to load products.';
          setProductsError(msg);
          return productsRef.current;
        } finally {
          setProductsLoading(false);
        }
      })();
      productsInflightRef.current = promise;
      void promise.finally(() => {
        if (productsInflightRef.current === promise) {
          productsInflightRef.current = null;
        }
      });
      return promise;
    },
    [fetchJson, loadSheetsAuthStatus]
  );

  const loadTabSecondaryData = useCallback(
    async (targetTab: OwnerTab, force = false) => {
      if (!force && loadedSecondaryTabsRef.current.has(targetTab)) {
        return;
      }
      setSecondaryLoading(true);
      try {
        if (targetTab === 'products') {
          await Promise.all([loadProducts({ refresh: force }), loadSheetsAuthStatus()]);
          loadedSecondaryTabsRef.current.add('products');
        } else if (targetTab === 'purchases') {
          const [, purRes] = await Promise.all([
            hasLoadedProductsRef.current && !force ? Promise.resolve(productsRef.current) : loadProducts({ refresh: force }),
            fetchJson('/api/owner/purchases'),
          ]);
          if (purRes.ok) setPurchases(purRes.purchases || []);
          loadedSecondaryTabsRef.current.add('purchases');
        } else if (targetTab === 'sales') {
          const [, salRes, usrRes, batRes] = await Promise.all([
            hasLoadedProductsRef.current && !force ? Promise.resolve(productsRef.current) : loadProducts({ refresh: force }),
            fetchJson('/api/owner/sales'),
            fetchJson('/api/owner/users'),
            fetchJson('/api/owner/battery-serials?status=IN_STOCK'),
          ]);
          if (salRes.ok) {
            setSales(salRes.sales || []);
            setSaleItems(salRes.saleItems || []);
          }
          if (usrRes.ok) {
            setUsers(usrRes.users || []);
            if (usrRes.nextCustomerCode) setNextCustomerCode(String(usrRes.nextCustomerCode));
          }
          if (batRes.ok) {
            setAvailableBatterySerials(Array.isArray(batRes.serials) ? batRes.serials : []);
          }
          loadedSecondaryTabsRef.current.add('sales');
        } else if (targetTab === 'batteries') {
          if (!hasLoadedProductsRef.current || force) {
            await loadProducts({ refresh: force });
          }
          loadedSecondaryTabsRef.current.add('batteries');
        } else if (targetTab === 'accounting') {
          const acctJson = (await fetchJson('/api/owner/accounting')) as AccountingSummaryResponse;
          if (acctJson.ok) setAccountingData(acctJson);
          loadedSecondaryTabsRef.current.add('accounting');
        } else if (targetTab === 'reports') {
          const [salRes, movRes, usrRes] = await Promise.all([
            fetchJson('/api/owner/sales'),
            fetchJson('/api/owner/movements'),
            fetchJson('/api/owner/users'),
          ]);
          if (salRes.ok) {
            setSales(salRes.sales || []);
            setSaleItems(salRes.saleItems || []);
          }
          if (movRes.ok) setMovements(movRes.movements || []);
          if (usrRes.ok) {
            setUsers(usrRes.users || []);
            if (usrRes.nextCustomerCode) setNextCustomerCode(String(usrRes.nextCustomerCode));
          }
          loadedSecondaryTabsRef.current.add('reports');
        } else if (targetTab === 'staff') {
          const [usrRes] = await Promise.all([
            fetchJson('/api/owner/users'),
          ]);
          if (usrRes.ok) {
            setUsers(usrRes.users || []);
          }
          loadedSecondaryTabsRef.current.add('staff');
        } else if (targetTab === 'users') {
          const [usrRes] = await Promise.all([
            fetchJson('/api/owner/users'),
            loadSheetsAuthStatus(),
          ]);
          if (usrRes.ok) {
            setUsers(usrRes.users || []);
            if (usrRes.nextCustomerCode) setNextCustomerCode(String(usrRes.nextCustomerCode));
          }
          loadedSecondaryTabsRef.current.add('users');
        }
      } catch {
        // Section-level errors handled individually
      } finally {
        setSecondaryLoading(false);
      }
    },
    [fetchJson, loadProducts, loadSheetsAuthStatus]
  );

  const refreshNotificationsOnly = useCallback(async () => {
    try {
      const res = await fetch('/api/owner/notifications?limit=200', {
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        return;
      }
      const data = (await res.json()) as OwnerNotificationsResponse;
      if (data?.ok) {
        setOwnerNotificationsData(data);
      }
    } catch {
      // Silent background poll
    }
  }, [authHeaders]);

  const loadAll = useCallback(async () => {
    loadedSecondaryTabsRef.current.clear();
    const currentTab = activeTabRef.current;
    await Promise.all([loadDashboardSummary(), refreshNotificationsOnly()]);
    if (currentTab !== 'overview' && currentTab !== 'orders' && currentTab !== 'enquiries' && currentTab !== 'analytics' && currentTab !== 'customers') {
      await loadTabSecondaryData(currentTab, true);
    } else if (hasLoadedProductsRef.current) {
      void loadProducts({ refresh: true });
    }
  }, [loadDashboardSummary, refreshNotificationsOnly, loadTabSecondaryData, loadProducts]);

  const refreshOrdersOnly = useCallback(async () => {
    try {
      const [res, enqRes] = await Promise.all([
        fetch('/api/owner/orders', { headers: authHeaders(), cache: 'no-store' }),
        fetch('/api/owner/enquiries', { headers: authHeaders(), cache: 'no-store' }).catch(() => null),
      ]);
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const ordRes = await safeJson<{ ok?: boolean; orders?: any[]; customerSearches?: any[] }>(res).catch(() => null);
      if (ordRes?.ok) {
        setOrders(normalizeOrderList(ordRes.orders));
        setCustomerSearches(Array.isArray(ordRes.customerSearches) ? ordRes.customerSearches : []);
      }
      if (enqRes && enqRes.ok) {
        const enqJson = await safeJson<{ ok?: boolean; enquiries?: any[] }>(enqRes).catch(() => null);
        if (enqJson?.ok && Array.isArray(enqJson.enquiries)) {
          setNewEnquiriesCount(
            enqJson.enquiries.filter(
              (item: { Status?: unknown }) => String(item?.Status || '').toUpperCase() === 'NEW'
            ).length
          );
        }
      }
    } catch {
      // Silent background poll
    }
  }, [authHeaders, onLogout]);

  useEffect(() => {
    void Promise.all([loadDashboardSummary(), loadSheetsAuthStatus(), refreshNotificationsOnly()]);
  }, [loadDashboardSummary, loadSheetsAuthStatus, refreshNotificationsOnly]);

  useEffect(() => {
    if (tab !== 'overview' && tab !== 'orders' && tab !== 'enquiries' && tab !== 'analytics' && tab !== 'customers') {
      void loadTabSecondaryData(tab);
    }
  }, [tab, loadTabSecondaryData]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshOrdersOnly();
        void refreshNotificationsOnly();
      }
    }, 10000);
    const onFocus = () => {
      void refreshOrdersOnly();
      void refreshNotificationsOnly();
    };
    window.addEventListener('focus', onFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [refreshOrdersOnly, refreshNotificationsOnly]);

  const refreshSettingsFromServer = useCallback(async () => {
    try {
      const setRes = await fetchJson('/api/owner/settings');
      if (setRes.ok && setRes.settings) {
        const authoritativeUrl = String(setRes.settings.appsScriptUrl || '').trim();
        setSavedAppsScriptUrl(authoritativeUrl);
        setAppsScriptUrl(authoritativeUrl);
        const cRate = Number(setRes.settings.customerPointsPer100 ?? 1);
        const mRate = Number(setRes.settings.mechanicPointsPer100 ?? 2);
        const pVal = Number(setRes.settings.pointValueInr ?? 1);
        setPointsRules({
          customerPointsPer100: cRate,
          mechanicPointsPer100: mRate,
          pointValueInr: pVal,
        });
        setCustPtsRateInput(String(cRate));
        setMechPtsRateInput(String(mRate));
        setPointValInput(String(pVal));
        return authoritativeUrl;
      }
    } catch {
      // Errors handled via fetchJson / logout if unauthorized
    }
    return null;
  }, [fetchJson]);

  useEffect(() => {
    if (tab === 'orders') {
      refreshOrdersOnly();
    } else if (tab === 'users' || tab === 'data-safety') {
      void refreshSettingsFromServer();
    }
  }, [tab, refreshOrdersOnly, refreshSettingsFromServer]);

  /* ---- PRODUCT FORM STATE ---- */
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftProductId, setDraftProductId] = useState<string>(() => `PRD-${Date.now()}`);
  const [pName, setPName] = useState('');
  const [pSku, setPSku] = useState('');
  const [pCat, setPCat] = useState('Brakes');
  const [pBrand, setPBrand] = useState('');
  const [pMrp, setPMrp] = useState('');
  const [pRetail, setPRetail] = useState('');
  const [pMech, setPMech] = useState('');
  const [pPurchase, setPPurchase] = useState('');
  const [pCurrentStock, setPCurrentStock] = useState('10');
  const [pMin, setPMin] = useState('5');
  const [pImageUrl, setPImageUrl] = useState('');
  const [uploadingImage, setUploadingImage] = useState(false);
  const [uploadingRowProductId, setUploadingRowProductId] = useState<string | null>(null);
  const [photoModalTarget, setPhotoModalTarget] = useState<{
    productId: string;
    productName: string;
    sku: string;
    currentImageUrl: string;
    updateSheet: boolean;
  } | null>(null);
  const [photoPreviewData, setPhotoPreviewData] = useState<{
    dataUrl: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    ext: 'jpg' | 'png' | 'webp';
    originalBytes: number;
    compressedBytes: number;
    width: number;
    height: number;
    sourceName: string;
  } | null>(null);
  const [photoUploadProgress, setPhotoUploadProgress] = useState(0);
  const [photoUploadStage, setPhotoUploadStage] = useState<
    'idle' | 'compressing' | 'uploading' | 'saving' | 'success' | 'error'
  >('idle');
  const [photoUploadFeedback, setPhotoUploadFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
    sheetsAuthRequired?: boolean;
  } | null>(null);
  const [savingProduct, setSavingProduct] = useState(false);
  const [productFormFeedback, setProductFormFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [showProductForm, setShowProductForm] = useState(false);
  const [showExcelPanel, setShowExcelPanel] = useState(false);
  const [showMechanicImportModal, setShowMechanicImportModal] = useState(false);
  const [importingExcel, setImportingExcel] = useState(false);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [excelErrors, setExcelErrors] = useState<string[]>([]);
  const [excelFeedback, setExcelFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [productQuery, setProductQuery] = useState('');
  const [productCategoryFilter, setProductCategoryFilter] = useState('ALL');
  const [productPhotoFilter, setProductPhotoFilter] = useState<'ALL' | 'NO_PHOTO' | 'HAS_PHOTO'>('ALL');
  const [previewPhoto, setPreviewPhoto] = useState<{ url: string; title: string; sku: string } | null>(null);
  const [confirmRemoveAllProducts, setConfirmRemoveAllProducts] = useState(false);
  const [removingAllProducts, setRemovingAllProducts] = useState(false);

  const [sheetUsername, setSheetUsername] = useState(session.username || '');
  const [sheetPassword, setSheetPassword] = useState('');
  const [syncingSheets, setSyncingSheets] = useState(false);
  const [testingSheets, setTestingSheets] = useState(false);
  const [pullingSheets, setPullingSheets] = useState(false);
  const [copyingCodeGs, setCopyingCodeGs] = useState(false);
  const [downloadingCodeGs, setDownloadingCodeGs] = useState(false);
  const [sheetsConnectionFeedback, setSheetsConnectionFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [recoveryOpen, setRecoveryOpen] = useState(false);
  const [recoveryUsername, setRecoveryUsername] = useState(session.username || '');
  const [recoveryChecking, setRecoveryChecking] = useState(false);
  const [recoveryStatus, setRecoveryStatus] = useState<{
    found: boolean;
    username?: string;
    role?: string;
    active?: boolean;
    saltPopulated: boolean;
    hashPopulated: boolean;
    hashFormatValid?: boolean;
    setupEligible: boolean;
    duplicateOwnerCount?: number;
    message?: string;
  } | null>(null);
  const [recoveryNewPassword, setRecoveryNewPassword] = useState('');
  const [recoveryConfirmPassword, setRecoveryConfirmPassword] = useState('');
  const [recoveryAuthorized, setRecoveryAuthorized] = useState(false);
  const [recoverySubmitting, setRecoverySubmitting] = useState(false);
  const [recoveryFeedback, setRecoveryFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [ownerResetOpen, setOwnerResetOpen] = useState(false);
  const [ownerResetUsername, setOwnerResetUsername] = useState(session.username || 'kmsautotraders');
  const [ownerResetCurrentPortalPw, setOwnerResetCurrentPortalPw] = useState('');
  const [ownerResetNewPw, setOwnerResetNewPw] = useState('');
  const [ownerResetConfirmPw, setOwnerResetConfirmPw] = useState('');
  const [ownerResetPhrase, setOwnerResetPhrase] = useState('');
  const [ownerResetAuthorized, setOwnerResetAuthorized] = useState(false);
  const [ownerResetSubmitting, setOwnerResetSubmitting] = useState(false);
  const [ownerResetFeedback, setOwnerResetFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [sheetsSyncFeedback, setSheetsSyncFeedback] = useState<{
    type: 'ok' | 'err';
    text: string;
  } | null>(null);
  const [syncProgress, setSyncProgress] = useState<{
    step: 'auth' | 'images' | 'sheets' | 'done';
    percent: number;
    message: string;
    current?: number;
    total?: number;
  } | null>(null);

  function startEditProduct(p: OwnerProduct) {
    setEditingId(p.Product_ID);
    setPName(p.Product_Name);
    setPSku(p.SKU);
    setPCat(p.Category);
    setPBrand(p.Brand || '');
    setPMrp(p.MRP > 0 ? String(p.MRP) : '');
    setPRetail(p.Retail_Price > 0 ? String(p.Retail_Price) : '');
    setPMech(p.Mechanic_Price > 0 ? String(p.Mechanic_Price) : '');
    setPPurchase(p.Purchase_Price > 0 ? String(p.Purchase_Price) : '');
    setPCurrentStock(String(p.Current_Stock));
    setPMin(String(p.Minimum_Stock));
    setPImageUrl(p.Image_URL || '');
    setShowProductForm(true);
  }

  function resetProductForm() {
    setEditingId(null);
    setDraftProductId(`PRD-${Date.now()}`);
    setPName('');
    setPSku('');
    setPCat('Brakes');
    setPBrand('');
    setPMrp('');
    setPRetail('');
    setPMech('');
    setPPurchase('');
    setPCurrentStock('10');
    setPMin('5');
    setPImageUrl('');
    setProductFormFeedback(null);
    setShowProductForm(false);
  }

  function estimateDataUrlBytes(dataUrl: string): number {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) return 0;
    const base64 = dataUrl.slice(commaIdx + 1);
    return Math.floor((base64.length * 3) / 4);
  }

  async function compressImageFileForPreview(file: File): Promise<{
    dataUrl: string;
    mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
    ext: 'jpg' | 'png' | 'webp';
    originalBytes: number;
    compressedBytes: number;
    width: number;
    height: number;
    sourceName: string;
  }> {
    const fileNameLower = String(file.name || '').toLowerCase();
    const mimeLower = String(file.type || '').toLowerCase();
    const isJpeg = mimeLower === 'image/jpeg' || mimeLower === 'image/jpg' || /\.jpe?g$/i.test(fileNameLower);
    const isPng = mimeLower === 'image/png' || /\.png$/i.test(fileNameLower);
    const isWebp = mimeLower === 'image/webp' || /\.webp$/i.test(fileNameLower);

    if (!isJpeg && !isPng && !isWebp) {
      throw new Error(
        `Unsupported image format (${file.type || file.name}). Please select a JPG, JPEG, PNG, or WEBP photo.`
      );
    }

    const rawDataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('Failed to read selected image file.'));
      reader.readAsDataURL(file);
    });

    const preferredMime: 'image/jpeg' | 'image/png' | 'image/webp' = isPng
      ? 'image/png'
      : isWebp
        ? 'image/webp'
        : 'image/jpeg';

    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const origW = Math.max(1, img.naturalWidth || img.width || 800);
        const origH = Math.max(1, img.naturalHeight || img.height || 800);
        const maxDim = 1080;
        let width = origW;
        let height = origH;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.max(1, Math.round((height * maxDim) / width));
            width = maxDim;
          } else {
            width = Math.max(1, Math.round((width * maxDim) / height));
            height = maxDim;
          }
        }

        // If already small & within target dimensions and matching MIME, keep directly
        if (
          width === origW &&
          height === origH &&
          file.size <= 900 * 1024 &&
          rawDataUrl.startsWith(`data:${preferredMime};base64,`)
        ) {
          const ext = preferredMime === 'image/png' ? 'png' : preferredMime === 'image/webp' ? 'webp' : 'jpg';
          resolve({
            dataUrl: rawDataUrl,
            mimeType: preferredMime,
            ext,
            originalBytes: file.size,
            compressedBytes: estimateDataUrlBytes(rawDataUrl),
            width,
            height,
            sourceName: file.name || `photo.${ext}`,
          });
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          if (file.size <= 4 * 1024 * 1024) {
            const ext = preferredMime === 'image/png' ? 'png' : preferredMime === 'image/webp' ? 'webp' : 'jpg';
            resolve({
              dataUrl: rawDataUrl,
              mimeType: preferredMime,
              ext,
              originalBytes: file.size,
              compressedBytes: estimateDataUrlBytes(rawDataUrl),
              width,
              height,
              sourceName: file.name || `photo.${ext}`,
            });
            return;
          }
          reject(new Error('Image compression unavailable in this browser. Please select an image under 4 MB.'));
          return;
        }

        if (preferredMime === 'image/jpeg') {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

        let outMime: 'image/jpeg' | 'image/png' | 'image/webp' = preferredMime;
        let outUrl = '';
        if (preferredMime === 'image/png') {
          outUrl = canvas.toDataURL('image/png');
          // Large opaque PNGs compress much better as WEBP/JPEG
          if (estimateDataUrlBytes(outUrl) > 1.8 * 1024 * 1024) {
            outMime = 'image/webp';
            outUrl = canvas.toDataURL('image/webp', 0.86);
            if (!outUrl.startsWith('data:image/webp;base64,')) {
              outMime = 'image/jpeg';
              ctx.fillStyle = '#ffffff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
              outUrl = canvas.toDataURL('image/jpeg', 0.85);
            }
          }
        } else if (preferredMime === 'image/webp') {
          outUrl = canvas.toDataURL('image/webp', 0.86);
          if (!outUrl.startsWith('data:image/webp;base64,')) {
            outMime = 'image/jpeg';
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            outUrl = canvas.toDataURL('image/jpeg', 0.85);
          } else if (estimateDataUrlBytes(outUrl) > 1.8 * 1024 * 1024) {
            outUrl = canvas.toDataURL('image/webp', 0.72);
          }
        } else {
          outUrl = canvas.toDataURL('image/jpeg', 0.85);
          if (estimateDataUrlBytes(outUrl) > 1.8 * 1024 * 1024) {
            outUrl = canvas.toDataURL('image/jpeg', 0.7);
          }
        }

        const outExt: 'jpg' | 'png' | 'webp' =
          outMime === 'image/png' ? 'png' : outMime === 'image/webp' ? 'webp' : 'jpg';

        resolve({
          dataUrl: outUrl,
          mimeType: outMime,
          ext: outExt,
          originalBytes: file.size,
          compressedBytes: estimateDataUrlBytes(outUrl),
          width,
          height,
          sourceName: file.name || `photo.${outExt}`,
        });
      };
      img.onerror = () => {
        reject(new Error('Could not decode selected image. Please choose a valid JPG, JPEG, PNG, or WEBP photo.'));
      };
      img.src = rawDataUrl;
    });
  }

  function openPhotoUploadModal(
    target: {
      productId: string;
      productName: string;
      sku: string;
      currentImageUrl: string;
      updateSheet: boolean;
    },
    preselectedFile?: File
  ) {
    setPhotoModalTarget(target);
    setPhotoPreviewData(null);
    setPhotoUploadProgress(0);
    setPhotoUploadStage('idle');
    setPhotoUploadFeedback(null);

    if (preselectedFile) {
      void handleSelectPhotoForModal(preselectedFile);
    }
  }

  function closePhotoUploadModal() {
    if (photoUploadStage === 'uploading' || photoUploadStage === 'saving' || photoUploadStage === 'compressing') {
      return;
    }
    setPhotoModalTarget(null);
    setPhotoPreviewData(null);
    setPhotoUploadProgress(0);
    setPhotoUploadStage('idle');
    setPhotoUploadFeedback(null);
  }

  async function handleSelectPhotoForModal(file: File) {
    setPhotoUploadStage('compressing');
    setPhotoUploadProgress(10);
    setPhotoUploadFeedback(null);
    try {
      const prepared = await compressImageFileForPreview(file);
      setPhotoPreviewData(prepared);
      setPhotoUploadStage('idle');
      setPhotoUploadProgress(0);
    } catch (err) {
      setPhotoPreviewData(null);
      setPhotoUploadStage('error');
      setPhotoUploadProgress(0);
      setPhotoUploadFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to prepare image preview.',
      });
    }
  }

  async function handleFormPhotoSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const targetPid = editingId || draftProductId;
    openPhotoUploadModal(
      {
        productId: targetPid,
        productName: pName.trim() || 'New Spare Part',
        sku: pSku.trim() || 'NEW',
        currentImageUrl: pImageUrl.trim(),
        updateSheet: Boolean(editingId),
      },
      file
    );
  }

  function uploadProductPhotoWithProgress(payload: {
    dataUrl: string;
    productId: string;
    sku: string;
    updateSheet: boolean;
  }): Promise<{
    ok: true;
    imageUrl: string;
    fileName?: string;
    folderName?: string;
    storage?: string;
    product?: OwnerProduct;
  }> {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/owner/upload-image', true);
      xhr.withCredentials = true;

      const hdrs = authHeaders();
      for (const [k, v] of Object.entries(hdrs)) {
        xhr.setRequestHeader(k, v);
      }

      xhr.upload.onprogress = (ev) => {
        if (ev.lengthComputable && ev.total > 0) {
          const pct = Math.min(80, Math.max(15, Math.round((ev.loaded / ev.total) * 75) + 10));
          setPhotoUploadProgress(pct);
          if (ev.loaded >= ev.total) {
            setPhotoUploadStage('saving');
            setPhotoUploadProgress(88);
          }
        }
      };

      xhr.upload.onload = () => {
        setPhotoUploadStage('saving');
        setPhotoUploadProgress(90);
      };

      xhr.onerror = () => {
        reject(new Error('Network error while uploading image to server.'));
      };

      xhr.onload = () => {
        let parsed: {
          ok?: boolean;
          imageUrl?: string;
          fileName?: string;
          folderName?: string;
          storage?: string;
          product?: OwnerProduct;
          error?: string;
          sheetsAuthRequired?: boolean;
        } = {};
        try {
          parsed = JSON.parse(xhr.responseText || '{}');
        } catch {
          reject(new Error(`Invalid server response (HTTP ${xhr.status}).`));
          return;
        }

        if (xhr.status >= 200 && xhr.status < 300 && parsed.ok && parsed.imageUrl) {
          resolve(
            parsed as {
              ok: true;
              imageUrl: string;
              fileName?: string;
              folderName?: string;
              storage?: string;
              product?: OwnerProduct;
            }
          );
          return;
        }

        const err = new Error(parsed.error || `Image upload failed (HTTP ${xhr.status}).`) as Error & {
          sheetsAuthRequired?: boolean;
        };
        if (parsed.sheetsAuthRequired || xhr.status === 428) {
          err.sheetsAuthRequired = true;
        }
        reject(err);
      };

      xhr.send(JSON.stringify(payload));
    });
  }

  async function handleConfirmPhotoModalUpload() {
    if (!photoModalTarget || !photoPreviewData) return;

    setUploadingImage(true);
    if (photoModalTarget.updateSheet) {
      setUploadingRowProductId(photoModalTarget.productId);
    }
    setPhotoUploadStage('uploading');
    setPhotoUploadProgress(15);
    setPhotoUploadFeedback(null);
    setBanner(null);

    try {
      const data = await uploadProductPhotoWithProgress({
        dataUrl: photoPreviewData.dataUrl,
        productId: photoModalTarget.productId,
        sku: photoModalTarget.sku,
        updateSheet: photoModalTarget.updateSheet,
      });

      setPhotoUploadProgress(100);
      setPhotoUploadStage('success');

      const nextUrl = data.imageUrl;
      if (photoModalTarget.updateSheet) {
        setProducts((prev) =>
          prev.map((item) =>
            item.Product_ID === photoModalTarget.productId
              ? data.product || { ...item, Image_URL: nextUrl }
              : item
          )
        );
      }

      if (editingId === photoModalTarget.productId || !photoModalTarget.updateSheet) {
        setPImageUrl(nextUrl);
      }

      const storageNote =
        data.storage === 'google_drive'
          ? `Saved permanently to Google Drive (${data.folderName || 'KMS_PRODUCT_IMAGES'}/${data.fileName || ''}) and updated Image_URL.`
          : 'Photo uploaded and updated.';

      setPhotoModalTarget((prev) => (prev ? { ...prev, currentImageUrl: nextUrl } : prev));
      setPhotoUploadFeedback({
        type: 'ok',
        text: photoModalTarget.updateSheet
          ? `${storageNote}`
          : `${storageNote} Click "Create Product" to save this new spare part.`,
      });
      setBanner({
        type: 'ok',
        text: `Photo updated for ${photoModalTarget.productName} (${photoModalTarget.sku}).`,
      });
      if (!photoModalTarget.updateSheet) {
        setProductFormFeedback({
          type: 'ok',
          text: 'Photo uploaded to Google Drive — click "Create Product" below to finish saving.',
        });
      } else {
        void loadAll();
      }
    } catch (err) {
      const typedErr = err as Error & { sheetsAuthRequired?: boolean };
      const msg = typedErr?.message || 'Image upload failed.';
      setPhotoUploadStage('error');
      setPhotoUploadProgress(0);
      setPhotoUploadFeedback({
        type: 'err',
        text: msg,
        sheetsAuthRequired: Boolean(typedErr?.sheetsAuthRequired),
      });
      setBanner({ type: 'err', text: `${photoModalTarget.sku}: ${msg}` });
    } finally {
      setUploadingImage(false);
      setUploadingRowProductId(null);
    }
  }

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    setProductFormFeedback(null);
    setSavingProduct(true);
    try {
      const parseOptionalPrice = (raw: string): number | undefined => {
        const trimmed = raw.trim();
        if (!trimmed) return editingId ? undefined : 0;
        const parsed = Number(trimmed);
        return Number.isFinite(parsed) && parsed > 0 ? parsed : editingId ? undefined : 0;
      };
      const payload = {
        Product_ID: editingId || draftProductId,
        Product_Name: pName,
        SKU: pSku,
        Category: pCat,
        Brand: pBrand.trim(),
        MRP: parseOptionalPrice(pMrp),
        Retail_Price: parseOptionalPrice(pRetail),
        Mechanic_Price: parseOptionalPrice(pMech),
        Purchase_Price: parseOptionalPrice(pPurchase),
        Current_Stock: Number(pCurrentStock || 0),
        Minimum_Stock: Number(pMin || 5),
        Status: 'ACTIVE',
        Image_URL: pImageUrl.trim(),
      };
      const url = editingId ? `/api/owner/products/${editingId}` : '/api/owner/products';
      const method = editingId ? 'PUT' : 'POST';
      const res = await fetch(url, {
        method,
        headers: authHeaders(),
        body: JSON.stringify(payload),
      });
      const text = await res.text();
      let data: {
        ok?: boolean;
        error?: string;
        pricingVersion?: number;
        lastPriceUpdatedAt?: string;
        pricingWarnings?: string[];
      };
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Could not save product (HTTP ${res.status}).`);
      }
      if (!data.ok) {
        throw new Error(data.error || 'Could not save product');
      }
      if (data.pricingVersion) {
        broadcastPriceApproval(
          Number(data.pricingVersion),
          String(data.lastPriceUpdatedAt || new Date().toISOString()),
          'owner_product_edit'
        );
      }
      if (Array.isArray(data.pricingWarnings) && data.pricingWarnings.length > 0) {
        setBanner({ type: 'ok', text: `Product updated. Warning: ${data.pricingWarnings.join(' ')}` });
      } else {
        setBanner({ type: 'ok', text: editingId ? 'Product updated.' : 'New spare part added.' });
      }
      resetProductForm();
      loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save product';
      setProductFormFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setSavingProduct(false);
    }
  }

  async function runSyncToGoogleSheets(testLimit = 0) {
    setBanner(null);
    setSheetsSyncFeedback(null);

    const trimmedUrl = appsScriptUrl.trim();
    if (!trimmedUrl) {
      const msg = 'Save your Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec) in the card above first.';
      setSheetsSyncFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
      return;
    }

    if (!sheetUsername.trim() || !sheetPassword) {
      const msg = 'Enter your Google Sheet Owner username and password before syncing.';
      setSheetsSyncFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
      return;
    }

    setSyncingSheets(true);
    setSyncProgress({
      step: 'auth',
      percent: 5,
      message:
        testLimit > 0
          ? `Connecting to Google Apps Script for ${testLimit}-product test sync...`
          : 'Connecting to Google Apps Script...',
    });

    try {
      const res = await fetch('/api/owner/sync-sheets', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          appsScriptUrl: trimmedUrl,
          sheetUsername: sheetUsername.trim(),
          sheetPassword,
          testLimit,
          stream: true,
        }),
      });

      const contentType = res.headers.get('content-type') || '';
      if (contentType.includes('application/x-ndjson') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let completedData: {
          added?: number;
          updated?: number;
          inserted?: number;
          unchanged?: number;
          skipped?: number;
          failed?: number;
          errors?: string[];
          uploadedImages?: number;
          imageErrors?: string[];
          syncedSales?: number;
          ownerAutoClaimed?: boolean;
          testLimit?: number;
        } | null = null;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() ?? '';

          for (const rawLine of lines) {
            const line = rawLine.trim();
            if (!line) continue;
            const evt = JSON.parse(line) as {
              type?: 'progress' | 'complete' | 'error';
              ok?: boolean;
              step?: 'auth' | 'images' | 'sheets' | 'done';
              percent?: number;
              message?: string;
              current?: number;
              total?: number;
              added?: number;
              updated?: number;
              inserted?: number;
              unchanged?: number;
              skipped?: number;
              failed?: number;
              errors?: string[];
              uploadedImages?: number;
              imageErrors?: string[];
              syncedSales?: number;
              ownerAutoClaimed?: boolean;
              testLimit?: number;
              error?: string;
            };

            if (evt.type === 'progress') {
              setSyncProgress({
                step: evt.step || 'auth',
                percent: Math.min(99, Math.max(0, Number(evt.percent ?? 10))),
                message: evt.message || 'Synchronizing with Google Sheets...',
                current: evt.current,
                total: evt.total,
              });
            } else if (evt.type === 'complete') {
              setSyncProgress({
                step: 'done',
                percent: 100,
                message: evt.message || 'Google Sheet synchronization complete.',
                current: evt.total,
                total: evt.total,
              });
              completedData = {
                added: evt.added ?? evt.inserted ?? 0,
                updated: evt.updated || 0,
                inserted: evt.inserted ?? evt.added ?? 0,
                unchanged: evt.unchanged || 0,
                skipped: evt.skipped || 0,
                failed: evt.failed || 0,
                errors: Array.isArray(evt.errors) ? evt.errors : [],
                uploadedImages: evt.uploadedImages || 0,
                imageErrors: evt.imageErrors || [],
                syncedSales: evt.syncedSales || 0,
                ownerAutoClaimed: Boolean(evt.ownerAutoClaimed),
                testLimit: evt.testLimit || 0,
              };
            } else if (evt.type === 'error' || evt.ok === false) {
              throw new Error(evt.error || 'Google Sheets sync failed');
            }
          }
        }

        if (!completedData) {
          throw new Error('Google Sheets sync did not finish cleanly.');
        }

        const warnNote =
          completedData.imageErrors && completedData.imageErrors.length > 0
            ? ` (${completedData.imageErrors.length} photo warning: ${completedData.imageErrors[0]})`
            : '';
        const errNote =
          completedData.errors && completedData.errors.length > 0
            ? ` Row errors: ${completedData.errors.slice(0, 3).join(' | ')}`
            : '';
        const claimNote = completedData.ownerAutoClaimed
          ? ' Owner account initialized in Google Sheet.'
          : '';
        const prefix = completedData.testLimit && completedData.testLimit > 0
          ? `Test Sync (${completedData.testLimit} products): `
          : 'Google Sheet updated: ';
        const successMsg = `${prefix}${completedData.added ?? completedData.inserted ?? 0} added, ${completedData.updated ?? 0} updated, ${completedData.unchanged ?? 0} unchanged, ${completedData.skipped ?? 0} skipped, ${completedData.failed ?? 0} failed, ${completedData.uploadedImages ?? 0} images uploaded to Drive.${claimNote}${warnNote}${errNote}`;
        const hasFailures = (completedData.failed ?? 0) > 0;
        setSheetsSyncFeedback({ type: hasFailures ? 'err' : 'ok', text: successMsg });
        setBanner({ type: hasFailures ? 'err' : 'ok', text: successMsg });
        if (testLimit === 0 && !hasFailures) {
          setSheetPassword('');
        }
        loadAll();
      } else {
        const data = await safeJson<{
          ok?: boolean;
          added?: number;
          inserted?: number;
          updated?: number;
          unchanged?: number;
          skipped?: number;
          failed?: number;
          errors?: string[];
          uploadedImages?: number;
          error?: string;
        }>(res);
        if (!res.ok || !data.ok) {
          throw new Error(data.error || `Google Sheets sync failed (HTTP ${res.status}).`);
        }
        setSyncProgress({
          step: 'done',
          percent: 100,
          message: 'Google Sheet synchronization complete.',
        });
        const errNote = data.errors && data.errors.length > 0 ? ` Row errors: ${data.errors.slice(0, 3).join(' | ')}` : '';
        const successMsg = `Google Sheet updated: ${data.added ?? data.inserted ?? 0} added, ${data.updated ?? 0} updated, ${data.unchanged ?? 0} unchanged, ${data.skipped ?? 0} skipped, ${data.failed ?? 0} failed, ${data.uploadedImages ?? 0} images uploaded to Drive.${errNote}`;
        setSheetsSyncFeedback({ type: (data.failed ?? 0) > 0 ? 'err' : 'ok', text: successMsg });
        setBanner({ type: (data.failed ?? 0) > 0 ? 'err' : 'ok', text: successMsg });
        if (testLimit === 0 && (data.failed ?? 0) === 0) {
          setSheetPassword('');
        }
        loadAll();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Sync failed';
      setSyncProgress(null);
      setSheetsSyncFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setSyncingSheets(false);
    }
  }

  async function handleSyncToGoogleSheets(e: FormEvent) {
    e.preventDefault();
    await runSyncToGoogleSheets(0);
  }

  async function handleDownloadExcel(endpoint: string, filename: string) {
    setDownloadingExcel(true);
    setBanner(null);
    try {
      const res = await fetch(endpoint, {
        credentials: 'same-origin',
        headers: {
          'X-Requested-With': 'KMSAutoClient',
          ...(session.token ? { Authorization: `Bearer ${session.token}` } : {}),
        },
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      if (!res.ok) {
        throw new Error('Failed to generate Excel file.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Download failed' });
    } finally {
      setDownloadingExcel(false);
    }
  }

  async function handleDownloadInventoryCsv() {
    setCsvDownloading(true);
    try {
      const exportList =
        hasLoadedProductsRef.current && products.length > 0
          ? products
          : await loadProducts();
      if (exportList.length === 0) {
        setBanner({ type: 'err', text: 'No inventory products available to export yet.' });
        return;
      }
      const csvContent = buildInventoryCsv(exportList);
      const filename = formatInventoryCsvFilename();
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      setBanner({
        type: 'ok',
        text: `Downloaded CSV for ${exportList.length} inventory item${exportList.length === 1 ? '' : 's'} (${filename}).`,
      });
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to generate inventory CSV.',
      });
    } finally {
      setCsvDownloading(false);
    }
  }

  async function handleExcelFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportingExcel(true);
    setBanner(null);
    setExcelFeedback(null);
    setExcelErrors([]);
    try {
      if (file.size > 6 * 1024 * 1024) {
        throw new Error('Excel file must be smaller than 6 MB.');
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read spreadsheet file.'));
        reader.readAsDataURL(file);
      });
      const fileBase64 = dataUrl.includes(',') ? dataUrl.split(',').pop() || '' : dataUrl;
      const res = await fetch('/api/owner/products/import-excel', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({ fileName: file.name, fileBase64 }),
      });
      const text = await res.text();
      let data: {
        ok?: boolean;
        inserted?: number;
        updated?: number;
        skipped?: number;
        errors?: string[];
        error?: string;
      };
      try {
        data = JSON.parse(text);
      } catch {
        throw new Error(`Excel upload failed (HTTP ${res.status}). Check file size and format (.xlsx or .csv).`);
      }
      if (!data.ok) throw new Error(data.error || 'Excel upload failed');

      const inserted = Number(data.inserted || 0);
      const updated = Number(data.updated || 0);
      const skipped = Number(data.skipped || 0);
      if (Array.isArray(data.errors) && data.errors.length > 0) {
        setExcelErrors(data.errors);
      }

      if (inserted === 0 && updated === 0) {
        const noSaveMsg =
          skipped > 0
            ? `No products saved (${skipped} row${skipped === 1 ? '' : 's'} skipped). Check the skipped row details below.`
            : 'No product rows were found to save in this file.';
        setExcelFeedback({ type: 'err', text: noSaveMsg });
        setBanner({ type: 'err', text: noSaveMsg });
        return;
      }

      const skippedText = skipped > 0 ? `, ${skipped} skipped` : '';
      const okMsg = `Excel upload saved: ${inserted} added, ${updated} updated${skippedText}.`;
      setExcelFeedback({ type: 'ok', text: okMsg });
      setBanner({ type: 'ok', text: okMsg });
      loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel upload failed';
      setExcelFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setImportingExcel(false);
      e.target.value = '';
    }
  }

  async function handleDeleteProduct(id: string) {
    try {
      const res = await fetch(`/api/owner/products/${id}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await safeJson<{ ok?: boolean; error?: string }>(res);
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Delete failed' });
        return;
      }
      setBanner({ type: 'ok', text: 'Product removed from catalog.' });
      loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed' });
    }
  }

  async function handleDeleteAllProducts() {
    setRemovingAllProducts(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/products', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await safeJson<{ ok?: boolean; removedCount?: number; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not remove all products.');
      }
      setConfirmRemoveAllProducts(false);
      resetProductForm();
      setProducts([]);
      setLowStock([]);
      setProductQuery('');
      setProductPhotoFilter('ALL');
      setBanner({
        type: 'ok',
        text: `Removed all ${data.removedCount ?? 0} products from inventory catalog.`,
      });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not remove all products.',
      });
    } finally {
      setRemovingAllProducts(false);
    }
  }

  /* ---- PURCHASE ENTRY STATE ---- */
  const [purProductId, setPurProductId] = useState('');
  const [purQty, setPurQty] = useState('10');
  const [purPrice, setPurPrice] = useState('');
  const [purSupplier, setPurSupplier] = useState('');
  const [purInvoice, setPurInvoice] = useState('');
  const [purNotes, setPurNotes] = useState('');
  const [purBrand, setPurBrand] = useState('');
  const [purDate, setPurDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [purWarrantyMonths, setPurWarrantyMonths] = useState('24');
  const [purSerialNumbers, setPurSerialNumbers] = useState<string[]>([]);
  const [purBatchPasteText, setPurBatchPasteText] = useState('');
  const [purScannerTargetIdx, setPurScannerTargetIdx] = useState<number | null>(null);
  const purSerialInputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const [purMode, setPurMode] = useState<'existing' | 'new'>('existing');
  const [purProductSearch, setPurProductSearch] = useState('');
  const [purPricingSettings, setPurPricingSettings] = useState<PricingSettingsConfig>({
    defaultRetailMarginPct: 25,
    defaultMechanicMarginPct: 15,
    autoCalcEnabled: true,
    ownerApprovalRequired: true,
    currencyPrecision: 2,
    roundOffMode: 'NONE',
    categoryMargins: [],
    brandMargins: [],
    productMargins: [],
  });
  const [purRetailPrice, setPurRetailPrice] = useState('');
  const [purMechanicPrice, setPurMechanicPrice] = useState('');
  const [purManualPriceOverride, setPurManualPriceOverride] = useState(false);
  const [purApprovePriceUpdate, setPurApprovePriceUpdate] = useState(false);
  const [purNewName, setPurNewName] = useState('');
  const [purNewSku, setPurNewSku] = useState('');
  const [purNewCategory, setPurNewCategory] = useState('General');
  const [purNewMrp, setPurNewMrp] = useState('');

  useEffect(() => {
    if (tab !== 'purchases') return;
    fetch('/api/owner/pricing/settings', { headers: authHeaders() })
      .then((r) => r.json())
      .then((d) => {
        if (d?.ok && d.settings) setPurPricingSettings(d.settings);
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  useEffect(() => {
    if (!purProductId && products.length > 0) {
      const first = products[0];
      setPurProductId(first.Product_ID);
      setPurPrice(String(first.Purchase_Price));
      setPurBrand(first.Brand || first.Product_Name.split(/\s+/)[0] || '');
    }
  }, [products, purProductId]);

  const selectedPurchaseProduct = useMemo(
    () => products.find((p) => p.Product_ID === purProductId),
    [products, purProductId]
  );
  const isPurchaseBattery = useMemo(
    () => purMode === 'existing' && Boolean(selectedPurchaseProduct && isBatteryProduct(selectedPurchaseProduct)),
    [purMode, selectedPurchaseProduct]
  );

  const purEffectiveMargins = useMemo(() => {
    const pid = purMode === 'existing' ? purProductId : '';
    const catNorm = (
      purMode === 'existing' ? selectedPurchaseProduct?.Category || '' : purNewCategory
    )
      .trim()
      .toLowerCase();
    const brandNorm = (purMode === 'existing' ? selectedPurchaseProduct?.Brand || purBrand : purBrand)
      .trim()
      .toLowerCase();
    if (pid) {
      const pRule = purPricingSettings.productMargins.find((pm) => pm.productId === pid);
      if (pRule) {
        return {
          retailMarginPct: pRule.retailMarginPct,
          mechanicMarginPct: pRule.mechanicMarginPct,
          calculationMode: 'PERCENTAGE_MARGIN' as const,
          source: 'PRODUCT' as const,
        };
      }
    }
    if (catNorm && Array.isArray(purPricingSettings.categoryMargins)) {
      const cRule = purPricingSettings.categoryMargins.find(
        (cm) => cm.enabled !== false && cm.category.trim().toLowerCase() === catNorm
      );
      if (cRule) {
        return {
          retailMarginPct: cRule.retailMarginPct,
          mechanicMarginPct: cRule.mechanicMarginPct,
          calculationMode: cRule.calculationMode || ('PERCENTAGE_MARGIN' as const),
          source: 'CATEGORY' as const,
        };
      }
    }
    if (brandNorm) {
      const bRule = purPricingSettings.brandMargins.find(
        (bm) => bm.brand.trim().toLowerCase() === brandNorm
      );
      if (bRule) {
        return {
          retailMarginPct: bRule.retailMarginPct,
          mechanicMarginPct: bRule.mechanicMarginPct,
          calculationMode: 'PERCENTAGE_MARGIN' as const,
          source: 'BRAND' as const,
        };
      }
    }
    return {
      retailMarginPct: purPricingSettings.defaultRetailMarginPct,
      mechanicMarginPct: purPricingSettings.defaultMechanicMarginPct,
      calculationMode: 'PERCENTAGE_MARGIN' as const,
      source: 'GLOBAL' as const,
    };
  }, [purMode, purProductId, selectedPurchaseProduct, purNewCategory, purBrand, purPricingSettings]);

  const purCurrentMrp = useMemo(() => {
    if (purMode === 'new') return Number(purNewMrp || 0);
    return Number(selectedPurchaseProduct?.MRP || 0);
  }, [purMode, purNewMrp, selectedPurchaseProduct]);

  useEffect(() => {
    if (!purPricingSettings.autoCalcEnabled || purManualPriceOverride) return;
    const cost = Number(purPrice || 0);
    if (!Number.isFinite(cost) || cost <= 0) return;
    const prec = purPricingSettings.currencyPrecision ?? 2;
    const factor = Math.pow(10, prec);
    const rawR =
      purEffectiveMargins.calculationMode === 'FIXED_MARKUP'
        ? cost + purEffectiveMargins.retailMarginPct
        : cost + (cost * purEffectiveMargins.retailMarginPct) / 100;
    const rawM =
      purEffectiveMargins.calculationMode === 'FIXED_MARKUP'
        ? cost + purEffectiveMargins.mechanicMarginPct
        : cost + (cost * purEffectiveMargins.mechanicMarginPct) / 100;
    const exactR = Math.round((rawR + Number.EPSILON) * factor) / factor;
    const exactM = Math.round((rawM + Number.EPSILON) * factor) / factor;
    const rMode = purPricingSettings.roundOffMode || 'NONE';
    const step = rMode === 'NEAREST_10' ? 10 : rMode === 'NEAREST_5' ? 5 : rMode === 'NEAREST_1' ? 1 : 0;
    const calcR = step > 0 ? Math.round(exactR / step) * step : exactR;
    const calcM = step > 0 ? Math.round(exactM / step) * step : exactM;
    setPurRetailPrice(calcR.toFixed(prec));
    setPurMechanicPrice(calcM.toFixed(prec));
  }, [
    purPrice,
    purEffectiveMargins,
    purPricingSettings.autoCalcEnabled,
    purPricingSettings.currencyPrecision,
    purPricingSettings.roundOffMode,
    purManualPriceOverride,
  ]);

  const purValidationWarnings = useMemo(() => {
    const warnings: string[] = [];
    const cost = Number(purPrice || 0);
    const ret = Number(purRetailPrice || 0);
    const mech = Number(purMechanicPrice || 0);
    const mrp = purCurrentMrp;
    if (!Number.isFinite(cost) || cost <= 0) warnings.push('Purchase Price missing.');
    if (!Number.isFinite(mrp) || mrp <= 0) warnings.push('MRP missing.');
    if (cost > 0 && mrp > 0 && cost > mrp + 0.0001) warnings.push('Purchase Price exceeds MRP.');
    if (ret > 0 && mrp > 0 && ret > mrp + 0.0001) warnings.push('Retail Price exceeds MRP.');
    if (mech > 0 && mrp > 0 && mech > mrp + 0.0001) warnings.push('Mechanic Price exceeds MRP.');
    return warnings;
  }, [purPrice, purRetailPrice, purMechanicPrice, purCurrentMrp]);

  const purFilteredProducts = useMemo(() => {
    const q = purProductSearch.trim().toLowerCase();
    if (!q) return products;
    return products.filter((p) =>
      `${p.Product_ID} ${p.Product_Name} ${p.SKU} ${p.Category}`.toLowerCase().includes(q)
    );
  }, [products, purProductSearch]);

  useEffect(() => {
    if (!isPurchaseBattery) {
      setPurSerialNumbers([]);
      return;
    }
    const count = Math.max(0, Math.min(200, Math.floor(Number(purQty || 0))));
    setPurSerialNumbers((prev) => {
      if (prev.length === count) return prev;
      const next = prev.slice(0, count);
      while (next.length < count) next.push('');
      return next;
    });
  }, [isPurchaseBattery, purQty]);

  const purchaseSerialDiagnostics = useMemo(() => {
    const counts = new Map<string, number>();
    let filledCount = 0;
    for (const raw of purSerialNumbers) {
      const norm = normalizeSerialNumber(raw);
      if (norm) {
        filledCount += 1;
        counts.set(norm, (counts.get(norm) || 0) + 1);
      }
    }
    const duplicates = new Set<string>();
    for (const [key, count] of counts.entries()) {
      if (count > 1) duplicates.add(key);
    }
    return { filledCount, duplicates };
  }, [purSerialNumbers]);

  function applyBatchSerialPaste() {
    const parsed = parseBatchSerialInput(purBatchPasteText);
    if (parsed.length === 0) return;
    const count = Math.max(1, Math.min(200, Math.floor(Number(purQty || parsed.length))));
    setPurSerialNumbers((prev) => {
      const next = [...prev];
      while (next.length < count) next.push('');
      let cursor = 0;
      for (const serial of parsed) {
        while (cursor < count && next[cursor].trim() !== '') {
          cursor += 1;
        }
        if (cursor >= count) break;
        next[cursor] = serial;
        cursor += 1;
      }
      return next.slice(0, count);
    });
    setPurBatchPasteText('');
  }

  async function handleRecordPurchase(e: FormEvent) {
    e.preventDefault();
    setBanner(null);

    if (isPurchaseBattery) {
      const expectedQty = Math.floor(Number(purQty || 0));
      const normalized = purSerialNumbers.map((s) => normalizeSerialNumber(s));
      if (normalized.length !== expectedQty || normalized.some((s) => !s)) {
        setBanner({
          type: 'err',
          text: `Enter all ${expectedQty} battery serial number(s) before saving this purchase.`,
        });
        return;
      }
      if (purchaseSerialDiagnostics.duplicates.size > 0) {
        setBanner({
          type: 'err',
          text: `Duplicate serial number detected (${Array.from(purchaseSerialDiagnostics.duplicates).join(', ')}). Each battery unit requires a unique serial.`,
        });
        return;
      }
    }

    if (purMode === 'new') {
      if (!purNewName.trim() || !purNewSku.trim()) {
        setBanner({ type: 'err', text: 'Product Name and SKU are required for a new product.' });
        return;
      }
      if (purValidationWarnings.length > 0) {
        setBanner({
          type: 'err',
          text: `MRP validation blocked save: ${purValidationWarnings.join(' ')}`,
        });
        return;
      }
      if (!purApprovePriceUpdate) {
        setBanner({
          type: 'err',
          text: 'Please check the Owner approval box before saving the new product and purchase.',
        });
        return;
      }
      const createRes = await fetch('/api/owner/products', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          Product_Name: purNewName.trim(),
          SKU: purNewSku.trim().toUpperCase(),
          Category: purNewCategory.trim() || 'General',
          Brand: purBrand.trim(),
          MRP: Number(purNewMrp || 0),
          Purchase_Price: Number(purPrice || 0),
          Retail_Price: Number(purRetailPrice || 0),
          Mechanic_Price: Number(purMechanicPrice || 0),
          Current_Stock: 0,
          Status: 'ACTIVE',
        }),
      });
      const createData = await createRes.json();
      if (!createData.ok || !createData.product?.Product_ID) {
        setBanner({ type: 'err', text: createData.error || 'Could not create new product.' });
        return;
      }
      const newPid = String(createData.product.Product_ID);
      const res = await fetch('/api/owner/purchases', {
        method: 'POST',
        headers: authHeaders(),
        body: JSON.stringify({
          productId: newPid,
          quantity: Number(purQty),
          purchasePrice: Number(purPrice),
          supplierName: purSupplier || 'General Supplier',
          invoiceNo: purInvoice,
          purchaseDate: purDate || undefined,
          brand: purBrand.trim() || undefined,
          notes: purNotes,
          pricingUpdate: {
            approved: true,
            retailPrice: Number(purRetailPrice),
            mechanicPrice: Number(purMechanicPrice),
            retailMarginPct: purEffectiveMargins.retailMarginPct,
            mechanicMarginPct: purEffectiveMargins.mechanicMarginPct,
            marginSource: purEffectiveMargins.source,
          },
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Purchase entry failed' });
        return;
      }
      setBanner({
        type: 'ok',
        text: `New product created & purchase saved. Current stock: ${data.currentStock}. Price sync: ${data.priceSyncStatus || 'APPROVED'}.`,
      });
      setPurNewName('');
      setPurNewSku('');
      setPurNewMrp('');
      setPurApprovePriceUpdate(false);
      setPurManualPriceOverride(false);
      setPurSupplier('');
      setPurInvoice('');
      setPurNotes('');
      loadAll();
      return;
    }

    if (purApprovePriceUpdate && purValidationWarnings.length > 0) {
      setBanner({
        type: 'err',
        text: `MRP validation blocked approved price update: ${purValidationWarnings.join(' ')}`,
      });
      return;
    }

    const res = await fetch('/api/owner/purchases', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        productId: purProductId,
        quantity: Number(purQty),
        purchasePrice: Number(purPrice),
        supplierName: purSupplier || 'General Supplier',
        invoiceNo: purInvoice,
        purchaseDate: purDate || undefined,
        brand: isPurchaseBattery ? purBrand.trim() : undefined,
        warrantyMonths: isPurchaseBattery ? Number(purWarrantyMonths || 0) : undefined,
        serialNumbers: isPurchaseBattery
          ? purSerialNumbers.map((s) => normalizeSerialNumber(s))
          : undefined,
        notes: purNotes,
        ...(purApprovePriceUpdate
          ? {
              pricingUpdate: {
                approved: true,
                retailPrice: Number(purRetailPrice),
                mechanicPrice: Number(purMechanicPrice),
                retailMarginPct: purEffectiveMargins.retailMarginPct,
                mechanicMarginPct: purEffectiveMargins.mechanicMarginPct,
                marginSource: purEffectiveMargins.source,
              },
            }
          : {}),
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      setBanner({ type: 'err', text: data.error || 'Purchase entry failed' });
      return;
    }
    const syncNote = purApprovePriceUpdate
      ? data.priceSyncStatus === 'SYNCED'
        ? ' Retail & Mechanic prices synced to Google Sheets.'
        : data.priceSyncError
          ? ` Price sync note: ${data.priceSyncError}`
          : ` Price sync status: ${data.priceSyncStatus}.`
      : '';
    setBanner({
      type: data.priceSyncStatus === 'FAILED' ? 'err' : 'ok',
      text: (isPurchaseBattery
        ? `Battery purchase saved with ${purSerialNumbers.length} serial number(s). Current stock is now ${data.currentStock}.`
        : `Purchase saved. Current stock is now ${data.currentStock}.`) + syncNote,
    });
    setPurSupplier('');
    setPurInvoice('');
    setPurNotes('');
    setPurSerialNumbers([]);
    setPurBatchPasteText('');
    setPurApprovePriceUpdate(false);
    setPurManualPriceOverride(false);
    loadAll();
  }

  /* ---- SALES ENTRY STATE (MULTI-ITEM) ---- */
  const [saleBuyerType, setSaleBuyerType] = useState<'CUSTOMER' | 'MECHANIC'>('CUSTOMER');
  const [saleBuyerUserId, setSaleBuyerUserId] = useState('');
  const [saleBuyerName, setSaleBuyerName] = useState('');
  const [saleBuyerPhone, setSaleBuyerPhone] = useState('');
  const [salePaymentMode, setSalePaymentMode] = useState('CASH');
  const [saleDraftPid, setSaleDraftPid] = useState('');
  const [saleDraftQty, setSaleDraftQty] = useState('1');
  const [saleCart, setSaleCart] = useState<
    Array<{
      productId: string;
      quantity: number;
      serialNumbers?: string[];
      warrantyMonths?: number;
    }>
  >([]);
  const [saleScannerProductId, setSaleScannerProductId] = useState<string | null>(null);
  const [saleSerialSearchByPid, setSaleSerialSearchByPid] = useState<Record<string, string>>({});
  const [saleWalletRedeemInput, setSaleWalletRedeemInput] = useState('');
  const [saleLoyaltyPreview, setSaleLoyaltyPreview] = useState<InvoiceLoyaltyPreview | null>(null);
  const [saleLoyaltyWallet, setSaleLoyaltyWallet] = useState<MechanicWalletSnapshot | null>(null);
  const [saleLoyaltyLoading, setSaleLoyaltyLoading] = useState(false);

  useEffect(() => {
    if (tab !== 'sales' || saleBuyerType !== 'MECHANIC' || !saleBuyerUserId) {
      setSaleLoyaltyPreview(null);
      setSaleLoyaltyWallet(null);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setSaleLoyaltyLoading(true);
      try {
        const res = await fetch('/api/owner/sales/preview-loyalty', {
          method: 'POST',
          headers: authHeaders(),
          signal: controller.signal,
          body: JSON.stringify({
            buyerType: 'MECHANIC',
            buyerUserId: saleBuyerUserId,
            walletRedeemAmount: Number(saleWalletRedeemInput || 0),
            items: saleCart.map((l) => ({ productId: l.productId, quantity: l.quantity })),
          }),
        });
        if (!res.ok) return;
        const data = await res.json();
        if (data.ok) {
          setSaleLoyaltyPreview(data.preview || null);
          setSaleLoyaltyWallet(data.wallet || null);
        }
      } catch {
        // Ignore aborted or transient preview requests
      } finally {
        setSaleLoyaltyLoading(false);
      }
    }, 180);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [tab, saleBuyerType, saleBuyerUserId, saleCart, saleWalletRedeemInput, authHeaders]);

  const [salesPaymentFilter, setSalesPaymentFilter] = useState<
    'ALL' | 'FINALIZED' | 'DRAFT' | 'CANCELLED' | 'CASH' | 'UPI' | 'CREDIT_PENDING' | 'CREDIT_PAID'
  >('ALL');
  const [salesQuery, setSalesQuery] = useState('');
  const [settlingSaleId, setSettlingSaleId] = useState<string | null>(null);
  const [printingSale, setPrintingSale] = useState<SaleRecord | null>(null);
  const [editingPurchase, setEditingPurchase] = useState<PurchaseRecord | null>(null);
  const [editingSale, setEditingSale] = useState<SaleRecord | null>(null);
  const [editingUser, setEditingUser] = useState<SafeUser | null>(null);
  const [historyUser, setHistoryUser] = useState<SafeUser | null>(null);
  const [cancelConfirmSaleId, setCancelConfirmSaleId] = useState<string | null>(null);
  const [cancellingSale, setCancellingSale] = useState(false);

  // Draft finalization modal state
  const [finalizingDraftSale, setFinalizingDraftSale] = useState<SaleRecord | null>(null);
  const [draftFinalizeLines, setDraftFinalizeLines] = useState<
    Array<{
      productId: string;
      productName: string;
      sku: string;
      quantity: number;
      unitPrice: number;
      isBattery: boolean;
      serialNumbers: string[];
      warrantyMonths: number;
    }>
  >([]);
  const [draftFinalizePaymentMode, setDraftFinalizePaymentMode] = useState('CASH');
  const [draftFinalizePhone, setDraftFinalizePhone] = useState('');
  const [draftFinalizeBusy, setDraftFinalizeBusy] = useState(false);
  const [draftFinalizeError, setDraftFinalizeError] = useState<string | null>(null);

  useEffect(() => {
    if (!saleDraftPid && products.length > 0) {
      setSaleDraftPid(products[0].Product_ID);
    }
  }, [products, saleDraftPid]);

  function addToSaleCart() {
    const qty = Math.floor(Number(saleDraftQty || 0));
    if (!saleDraftPid || qty <= 0) return;
    const prod = products.find((p) => p.Product_ID === saleDraftPid);
    const isBattery = Boolean(prod && isBatteryProduct(prod));
    setSaleCart((prev) => {
      const existing = prev.find((i) => i.productId === saleDraftPid);
      if (existing) {
        return prev.map((i) =>
          i.productId === saleDraftPid ? { ...i, quantity: i.quantity + qty } : i
        );
      }
      return [
        ...prev,
        {
          productId: saleDraftPid,
          quantity: qty,
          ...(isBattery ? { serialNumbers: [], warrantyMonths: 24 } : {}),
        },
      ];
    });
  }

  function toggleCartBatterySerial(productId: string, serialNumber: string, maxQty: number) {
    const norm = normalizeSerialNumber(serialNumber);
    setSaleCart((prev) =>
      prev.map((line) => {
        if (line.productId !== productId) return line;
        const current = line.serialNumbers || [];
        const existsIdx = current.findIndex((s) => normalizeSerialNumber(s) === norm);
        if (existsIdx !== -1) {
          return {
            ...line,
            serialNumbers: current.filter((_, idx) => idx !== existsIdx),
          };
        }
        if (current.length >= maxQty) {
          if (maxQty === 1) {
            return { ...line, serialNumbers: [serialNumber] };
          }
          setBanner({
            type: 'err',
            text: `Already selected ${maxQty} serial number(s) for this line. Increase quantity or deselect one first.`,
          });
          return line;
        }
        return {
          ...line,
          serialNumbers: [...current, serialNumber],
        };
      })
    );
  }

  async function submitSaleInvoice(status: 'FINALIZED' | 'DRAFT') {
    setBanner(null);

    if (status === 'FINALIZED') {
      for (const line of saleCart) {
        const prod = products.find((p) => p.Product_ID === line.productId);
        if (prod && isBatteryProduct(prod)) {
          const picked = line.serialNumbers || [];
          if (picked.length !== line.quantity) {
            setBanner({
              type: 'err',
              text: `Select ${line.quantity} available serial number(s) for battery "${prod.Product_Name}" before finalizing, or save as Draft.`,
            });
            return;
          }
        }
      }
    }

    const res = await fetch('/api/owner/sales', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        status,
        buyerType: saleBuyerType,
        buyerUserId: saleBuyerUserId,
        buyerName: saleBuyerName || (saleBuyerType === 'MECHANIC' ? 'Mechanic Buyer' : 'Walk-in Customer'),
        buyerPhone: saleBuyerPhone.trim(),
        paymentMode: salePaymentMode,
        walletRedeemAmount:
          saleBuyerType === 'MECHANIC' && saleBuyerUserId
            ? Math.max(0, Number(saleWalletRedeemInput || 0))
            : 0,
        orderId: status === 'FINALIZED' ? activeBillingOrderId || '' : '',
        items: saleCart.map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          serialNumbers: status === 'FINALIZED' ? line.serialNumbers : undefined,
          warrantyMonths: line.warrantyMonths,
        })),
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      setBanner({ type: 'err', text: data.error || 'Sale entry failed' });
      return;
    }
    if (status === 'DRAFT') {
      setBanner({
        type: 'ok',
        text: `Draft invoice ${data.sale.Invoice_No} saved without reserving battery serials or deducting stock.`,
      });
    } else {
      const ptsText = Number(data.sale.Points_Earned || 0) > 0 ? ` · +${data.sale.Points_Earned} pts credited` : '';
      const discText =
        Number(data.sale.Invoice_Discount_Amount || 0) > 0
          ? ` · Slab Discount -₹${Number(data.sale.Invoice_Discount_Amount).toFixed(2)}`
          : '';
      const walText =
        Number(data.sale.Wallet_Redeemed_Amount || 0) > 0
          ? ` · Wallet -₹${Number(data.sale.Wallet_Redeemed_Amount).toFixed(2)}`
          : '';
      const upgradeText = data.loyaltySummary?.crossedHigherSlab
        ? ` 🎉 Unlocked ${data.loyaltySummary.projectedSlab?.label || 'higher loyalty slab'}!`
        : '';
      setBanner({
        type: 'ok',
        text: `Sale ${data.sale.Invoice_No} finalized (Net ₹${data.sale.Total_Amount.toFixed(2)}${discText}${walText}${ptsText}).${upgradeText}`,
      });
    }
    setSaleCart([]);
    setSaleBuyerUserId('');
    setSaleBuyerName('');
    setSaleBuyerPhone('');
    setSaleWalletRedeemInput('');
    setSaleLoyaltyPreview(null);
    setSaleLoyaltyWallet(null);
    setActiveBillingOrderId(null);
    loadAll();
  }

  async function handleRecordSale(e: FormEvent) {
    e.preventDefault();
    await submitSaleInvoice('FINALIZED');
  }

  async function handleOpenFinalizeDraft(sale: SaleRecord) {
    setDraftFinalizeError(null);
    const items = saleItems.filter((it) => it.Sale_ID === sale.Sale_ID);
    const freshBatRes = await fetchJson('/api/owner/battery-serials?status=IN_STOCK');
    if (freshBatRes.ok) {
      setAvailableBatterySerials(Array.isArray(freshBatRes.serials) ? freshBatRes.serials : []);
    }
    setDraftFinalizeLines(
      items.map((it) => {
        const prod = products.find((p) => p.Product_ID === it.Product_ID);
        const isBat = Boolean(prod && isBatteryProduct(prod));
        return {
          productId: it.Product_ID,
          productName: it.Product_Name,
          sku: it.SKU,
          quantity: it.Quantity,
          unitPrice: it.Unit_Price,
          isBattery: isBat,
          serialNumbers: [],
          warrantyMonths: it.Warranty_Months ?? 24,
        };
      })
    );
    setDraftFinalizePaymentMode(sale.Payment_Mode || 'CASH');
    setDraftFinalizePhone(sale.Buyer_Phone || '');
    setFinalizingDraftSale(sale);
  }

  async function handleConfirmFinalizeDraft(e: FormEvent) {
    e.preventDefault();
    if (!finalizingDraftSale) return;
    setDraftFinalizeError(null);

    for (const line of draftFinalizeLines) {
      if (line.isBattery && line.serialNumbers.length !== line.quantity) {
        setDraftFinalizeError(
          `Select ${line.quantity} available IN_STOCK serial number(s) for ${line.productName}.`
        );
        return;
      }
    }

    setDraftFinalizeBusy(true);
    try {
      const res = await fetch(
        `/api/owner/sales/${encodeURIComponent(finalizingDraftSale.Sale_ID)}/finalize`,
        {
          method: 'POST',
          headers: authHeaders(),
          body: JSON.stringify({
            paymentMode: draftFinalizePaymentMode,
            buyerPhone: draftFinalizePhone.trim(),
            items: draftFinalizeLines.map((l) => ({
              productId: l.productId,
              quantity: l.quantity,
              unitPrice: l.unitPrice,
              serialNumbers: l.isBattery ? l.serialNumbers : undefined,
              warrantyMonths: l.isBattery ? l.warrantyMonths : undefined,
            })),
          }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not finalize draft invoice.');
      }
      setBanner({
        type: 'ok',
        text: `Invoice ${data.sale.Invoice_No} finalized! Stock deducted & battery serials marked SOLD.`,
      });
      setFinalizingDraftSale(null);
      loadAll();
    } catch (err) {
      setDraftFinalizeError(err instanceof Error ? err.message : 'Unable to finalize draft.');
    } finally {
      setDraftFinalizeBusy(false);
    }
  }

  async function handleCancelSale(saleId: string, invoiceNo: string) {
    setBanner(null);
    setCancellingSale(true);
    try {
      const res = await fetch(`/api/owner/sales/${encodeURIComponent(saleId)}/cancel`, {
        method: 'POST',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to cancel sale invoice.');
      }
      const serialMsg =
        Number(data.restoredSerialCount || 0) > 0
          ? ` ${data.restoredSerialCount} battery serial(s) restored to IN_STOCK.`
          : '';
      setBanner({
        type: 'ok',
        text: `Invoice ${invoiceNo} cancelled and stock restored.${serialMsg}`,
      });
      setCancelConfirmSaleId(null);
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to cancel sale invoice.',
      });
    } finally {
      setCancellingSale(false);
    }
  }

  async function handleSettleCredit(
    saleId: string,
    status: 'PAID' | 'PENDING',
    settledMode: 'CASH' | 'UPI' = 'CASH'
  ) {
    setBanner(null);
    setSettlingSaleId(saleId);
    try {
      const res = await fetch(`/api/owner/sales/${saleId}/settle`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ status, settledMode }),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Could not update credit status.');
      setBanner({
        type: 'ok',
        text:
          status === 'PAID'
            ? `Credit invoice ${data.sale.Invoice_No} marked Paid (${settledMode}).`
            : `Credit invoice ${data.sale.Invoice_No} reopened as Pending Due.`,
      });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update credit payment status.',
      });
    } finally {
      setSettlingSaleId(null);
    }
  }

  async function handleSettleAccountCredit(
    buyerName: string,
    invoices: SaleRecord[],
    settledMode: 'CASH' | 'UPI'
  ) {
    if (invoices.length === 0) return;
    setBanner(null);
    setSettlingSaleId(invoices[0].Sale_ID);
    try {
      for (const inv of invoices) {
        const res = await fetch(`/api/owner/sales/${inv.Sale_ID}/settle`, {
          method: 'PATCH',
          headers: authHeaders(),
          body: JSON.stringify({ status: 'PAID', settledMode }),
        });
        const data = await res.json();
        if (!data.ok) throw new Error(data.error || `Could not settle ${inv.Invoice_No}.`);
      }
      setBanner({
        type: 'ok',
        text: `Closed ${invoices.length} credit due invoice${invoices.length === 1 ? '' : 's'} for ${buyerName} (${settledMode}).`,
      });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to close credit account due.',
      });
    } finally {
      setSettlingSaleId(null);
    }
  }

  async function handleDeletePurchase(purId: string, invoiceNo: string) {
    setBanner(null);
    setDeletingPurchase(true);
    try {
      const res = await fetch(`/api/owner/purchases/${purId}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Failed to delete purchase.');
      setBanner({ type: 'ok', text: `Purchase ${invoiceNo} deleted and stock adjusted.` });
      setConfirmDeletePurchase(null);
      loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete purchase.' });
    } finally {
      setDeletingPurchase(false);
    }
  }

  async function handleDeleteSale(saleId: string, invoiceNo: string) {
    setBanner(null);
    setDeletingSale(true);
    try {
      const res = await fetch(`/api/owner/sales/${saleId}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'Failed to delete sale invoice.');
      setBanner({ type: 'ok', text: `Sale invoice ${invoiceNo} deleted and stock restored.` });
      setConfirmDeleteSale(null);
      loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete sale invoice.' });
    } finally {
      setDeletingSale(false);
    }
  }

  async function handleUpdateOrderStatus(orderId: string, status: OrderRequestRecord['Status']) {
    setBanner(null);
    try {
      const res = await fetch(`/api/owner/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({ status }),
      });
      const data = await res.json();
      if (!res.ok || !data?.ok) {
        setBanner({ type: 'err', text: data?.error || 'Failed to update order status' });
        return;
      }
      const updated = extractOrderPayload(data);
      const displayNo = updated?.Order_No || orderId;
      setBanner({ type: 'ok', text: `Order ${displayNo} marked as ${updated?.Status || status}.` });
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update order status',
      });
    }
  }

  async function handleClearSearchLeads() {
    setBanner(null);
    setClearingLeads(true);
    try {
      const res = await fetch('/api/owner/search-leads', {
        method: 'DELETE',
        headers: authHeaders(),
      });
      const data = await res.json();
      if (!data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to clear customer search log' });
        return;
      }
      setBanner({ type: 'ok', text: 'Customer search history cleared.' });
      setConfirmClearLeads(false);
      loadAll();
    } finally {
      setClearingLeads(false);
    }
  }

  function handleBillOrderInSales(order: OrderRequestRecord) {
    if (!order || !order.Order_ID) return;
    setSaleBuyerType(order.Buyer_Type);
    setSaleBuyerUserId(order.Buyer_User_ID || '');
    setSaleBuyerName(
      order.Contact_Phone ? `${order.Buyer_Name} (${order.Contact_Phone})` : order.Buyer_Name
    );
    setSaleBuyerPhone(order.Contact_Phone || '');
    const orderItems = Array.isArray(order.Items) ? order.Items : [];
    setSaleCart(
      orderItems.map((it) => {
        const prod = products.find((p) => p.Product_ID === it.Product_ID);
        const isBattery = Boolean(prod && isBatteryProduct(prod));
        return {
          productId: it.Product_ID,
          quantity: it.Quantity,
          ...(isBattery ? { serialNumbers: [], warrantyMonths: 24 } : {}),
        };
      })
    );
    setActiveBillingOrderId(order.Order_ID);
    setTab('sales');
    setBanner({
      type: 'ok',
      text: `Loaded Order ${order.Order_No || order.Order_ID} into Sales billing. Review items and click Complete Sale.`,
    });
  }

  async function copyPhoneNumber(phone: string) {
    try {
      await navigator.clipboard.writeText(phone);
      setBanner({ type: 'ok', text: `Copied ${phone} to clipboard.` });
    } catch {
      setBanner({ type: 'err', text: 'Could not copy phone number automatically.' });
    }
  }

  const shareBaseUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return window.location.origin.replace('https://ais-dev-', 'https://ais-pre-');
  }, []);

  async function copyShareText(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setBanner({ type: 'ok', text: `${label} copied to clipboard.` });
    } catch {
      setBanner({ type: 'err', text: `Could not copy ${label.toLowerCase()}.` });
    }
  }

  /* ---- CUSTOMER, MECHANIC & STAFF USER FORM ---- */
  const [uRole, setURole] = useState<'CUSTOMER' | 'MECHANIC' | 'STAFF'>('CUSTOMER');
  const [uCustomerCode, setUCustomerCode] = useState('');
  const [nextCustomerCode, setNextCustomerCode] = useState('KMS-C-1001');
  const [uUsername, setUUsername] = useState('');
  const [uFullName, setUFullName] = useState('');
  const [uPhone, setUPhone] = useState('');
  const [uVehicleModel, setUVehicleModel] = useState('');
  const [uPassword, setUPassword] = useState('');
  const [userListFilter, setUserListFilter] = useState<'ALL' | 'CUSTOMER' | 'MECHANIC'>('ALL');
  const [showPortalQr, setShowPortalQr] = useState(true);
  const [lastCreatedInvite, setLastCreatedInvite] = useState<{
    fullName: string;
    role: 'CUSTOMER' | 'MECHANIC';
    message: string;
    link: string;
  } | null>(null);

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    const chosenCode =
      uRole === 'CUSTOMER' ? (uCustomerCode.trim() || nextCustomerCode).toUpperCase() : undefined;
    const rawPassword = uPassword;
    const res = await fetch('/api/owner/users', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        role: uRole,
        customerCode: chosenCode,
        username: uRole === 'CUSTOMER' ? (uUsername.trim() || chosenCode) : uUsername.trim(),
        fullName: uFullName,
        phone: uPhone,
        vehicleModel: uRole === 'CUSTOMER' ? uVehicleModel : '',
        password: rawPassword,
      }),
    });
    const data = await res.json();
    if (!data.ok) {
      setBanner({ type: 'err', text: data.error || 'Could not create account' });
      return;
    }
    const createdLabel =
      data.user?.Role === 'CUSTOMER'
        ? `Regular Customer ID ${data.user.Customer_Code} (${data.user.Full_Name}) created.`
        : `Mechanic @${data.user?.Username || uUsername} created.`;
    setBanner({ type: 'ok', text: createdLabel });

    if (data.user?.Role === 'CUSTOMER') {
      const cid = data.user.Customer_Code || chosenCode || '';
      const link = `${shareBaseUrl}/?portal=customer&cid=${encodeURIComponent(cid)}`;
      setLastCreatedInvite({
        fullName: data.user.Full_Name || uFullName,
        role: 'CUSTOMER',
        link,
        message: `KMS Auto Traders — Customer App\nLink: ${link}\nCustomer ID: ${cid}\nPIN: ${rawPassword}\nInstall as Phone App: Open link in Chrome/Safari -> tap "Install App" (Add to Home Screen).`,
      });
    } else {
      const uname = data.user?.Username || uUsername.trim();
      const link = `${shareBaseUrl}/?portal=mechanic&user=${encodeURIComponent(uname)}`;
      setLastCreatedInvite({
        fullName: data.user?.Full_Name || uFullName,
        role: 'MECHANIC',
        link,
        message: `KMS Auto Traders — Mechanic App\nLink: ${link}\nLogin: ${uname}${uPhone.trim() ? ` (or Mobile ${uPhone.trim()})` : ''}\nPassword: ${rawPassword}\nInstall as Phone App: Open link in Chrome/Safari -> tap "Install App" (Add to Home Screen).`,
      });
    }

    setUCustomerCode('');
    setUUsername('');
    setUFullName('');
    setUPhone('');
    setUVehicleModel('');
    setUPassword('');
    loadAll();
  }

  async function toggleUserActive(u: SafeUser) {
    await fetch(`/api/owner/users/${u.User_ID}`, {
      method: 'PATCH',
      headers: authHeaders(),
      body: JSON.stringify({ active: !u.Active }),
    });
    loadAll();
  }

  async function persistAppsScriptUrlToServer(candidateUrl: string): Promise<string> {
    const trimmedUrl = candidateUrl.trim();
    const res = await fetch('/api/owner/settings', {
      method: 'PUT',
      headers: authHeaders(),
      credentials: 'same-origin',
      cache: 'no-store',
      body: JSON.stringify({ appsScriptUrl: trimmedUrl }),
    });
    if (res.status === 401 || res.status === 403) {
      onLogout();
      throw new Error('Unauthorized Owner session');
    }
    const data = await safeJson<{
      ok?: boolean;
      error?: string;
      urlChanged?: boolean;
      settings?: { appsScriptUrl?: string };
    }>(res);
    if (!res.ok || !data.ok) {
      throw new Error(data.error || `Failed to save settings (HTTP ${res.status})`);
    }
    const verifyRes = await fetchJson('/api/owner/settings');
    const persistedUrl = String(
      verifyRes?.settings?.appsScriptUrl ?? data.settings?.appsScriptUrl ?? ''
    ).trim();
    if (trimmedUrl && !persistedUrl) {
      throw new Error('Apps Script URL did not persist on the server. Please try again.');
    }
    setSavedAppsScriptUrl(persistedUrl);
    setAppsScriptUrl(persistedUrl);
    if (data.urlChanged) {
      hasLoadedProductsRef.current = false;
      loadedSecondaryTabsRef.current.delete('products');
      setSheetsAuthStatus({
        status: 'NOT_AUTHENTICATED',
        connected: false,
        expired: false,
        username: '',
        expiresAt: 0,
        expiredAt: 0,
      });
      void loadSheetsAuthStatus();
    }
    return persistedUrl;
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    setSheetsConnectionFeedback(null);
    setSavingAppsScriptUrl(true);
    try {
      const persistedUrl = await persistAppsScriptUrlToServer(appsScriptUrl);
      const okMsg = persistedUrl
        ? `Google Apps Script URL saved: ${persistedUrl}`
        : 'Google Apps Script URL cleared.';
      setSheetsConnectionFeedback({ type: 'ok', text: okMsg });
      setBanner({ type: 'ok', text: okMsg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to save settings';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setSavingAppsScriptUrl(false);
    }
  }

  async function handleTestSheetsConnection() {
    setBanner(null);
    setSheetsConnectionFeedback(null);
    setTestingSheets(true);
    try {
      const enteredUrl = appsScriptUrl.trim();
      const targetUrl =
        enteredUrl && enteredUrl !== savedAppsScriptUrl.trim()
          ? await persistAppsScriptUrlToServer(enteredUrl)
          : savedAppsScriptUrl.trim() || enteredUrl;
      const res = await fetch('/api/owner/test-sheets', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(targetUrl ? { appsScriptUrl: targetUrl } : {}),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      const data = await safeJson<{
        ok?: boolean;
        error?: string;
        appsScriptUrl?: string;
        savedAppsScriptUrl?: string;
        ownerConfigured?: boolean;
        authSupported?: boolean;
        authNote?: string;
        mode?: string;
        message?: string;
        version?: string;
        totalProducts?: number;
      }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not connect to Google Apps Script.');
      }
      const authoritativeUrl = String(
        data.savedAppsScriptUrl || data.appsScriptUrl || targetUrl || ''
      ).trim();
      if (authoritativeUrl) {
        setSavedAppsScriptUrl(authoritativeUrl);
        setAppsScriptUrl(authoritativeUrl);
      }
      let msg: string;
      if (data.mode === 'api_v3') {
        const ver = data.version ? ` (v${data.version})` : '';
        const count =
          typeof data.totalProducts === 'number'
            ? ` — ${data.totalProducts} products available in Google Sheet.`
            : '.';
        const authStatusText = data.authSupported
          ? data.ownerConfigured
            ? ' Owner authentication supported and configured.'
            : ' Owner authentication supported (claim Owner in Sheet on first sync).'
          : ' Read-only deployment: Owner auth & write sync require deploying Code.gs v4.1.';
        msg = `${data.message || 'KMS AUTO TRADERS API connected'}${ver}${count}${authStatusText}`;
      } else {
        msg = data.ownerConfigured
          ? 'Connected to Google Apps Script Web App. Sheet owner is configured and ready to sync.'
          : 'Connected to Google Apps Script Web App. Your Owner account will be initialized automatically on first sync.';
      }
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
      setBanner({ type: 'ok', text: msg });
      void loadSheetsAuthStatus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Test connection failed.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setTestingSheets(false);
    }
  }

  async function handlePullSheetsProducts() {
    setBanner(null);
    setSheetsConnectionFeedback(null);
    setPullingSheets(true);
    try {
      const enteredUrl = appsScriptUrl.trim();
      const targetUrl =
        enteredUrl && enteredUrl !== savedAppsScriptUrl.trim()
          ? await persistAppsScriptUrlToServer(enteredUrl)
          : savedAppsScriptUrl.trim() || enteredUrl;
      const res = await fetch('/api/owner/pull-sheets', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify(targetUrl ? { appsScriptUrl: targetUrl } : {}),
      });
      if (res.status === 401 || res.status === 403) {
        let authErrData: { sheetsCredentialError?: boolean; error?: string } = {};
        try {
          authErrData = await safeJson<{ sheetsCredentialError?: boolean; error?: string }>(res);
        } catch {
          // Non-JSON 401/403 triggers portal logout
        }
        if (!authErrData.sheetsCredentialError) {
          onLogout();
          throw new Error('Unauthorized Owner session');
        }
        throw new Error(authErrData.error || 'Google Sheet Owner access denied.');
      }
      const data = await safeJson<{
        ok?: boolean;
        sheetsAuthRequired?: boolean;
        sheetsAuthExpired?: boolean;
        sheetsAuthStatus?: 'AUTHENTICATED' | 'EXPIRED' | 'NOT_AUTHENTICATED';
        username?: string;
        error?: string;
        imported?: number;
        updated?: number;
        skipped?: number;
        total?: number;
        appsScriptUrl?: string;
        savedAppsScriptUrl?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        if (data.sheetsAuthRequired || res.status === 428) {
          const isExpired = Boolean(data.sheetsAuthExpired || data.sheetsAuthStatus === 'EXPIRED');
          setSheetsAuthRequired(true);
          setSheetsAuthStatus((prev) => ({
            status: isExpired ? 'EXPIRED' : 'NOT_AUTHENTICATED',
            connected: false,
            expired: isExpired,
            username: String(data.username ?? prev?.username ?? ''),
            expiresAt: isExpired ? Number(prev?.expiresAt ?? 0) : 0,
            expiredAt: isExpired ? Date.now() : 0,
          }));
          void loadSheetsAuthStatus();
        }
        throw new Error(data.error || 'Could not pull products from Google Sheet.');
      }
      setSheetsAuthRequired(false);
      const authoritativeUrl = String(
        data.savedAppsScriptUrl || data.appsScriptUrl || targetUrl || ''
      ).trim();
      if (authoritativeUrl) {
        setSavedAppsScriptUrl(authoritativeUrl);
        setAppsScriptUrl(authoritativeUrl);
      }
      const msg = `Pulled from Google Sheet: ${data.imported || 0} added, ${data.updated || 0} updated${
        data.skipped ? `, ${data.skipped} blank rows skipped` : ''
      }.`;
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
      setBanner({ type: 'ok', text: msg });
      void loadSheetsAuthStatus();
      loadAll();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Pull from Google Sheet failed.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setPullingSheets(false);
    }
  }

  async function handleAuthenticateSheetsOwner(e?: FormEvent) {
    if (e) e.preventDefault();
    setBanner(null);
    setSheetsConnectionFeedback(null);
    const trimmedUser = sheetUsername.trim();
    if (!trimmedUser || !sheetPassword) {
      const msg = 'Enter your Google Sheet Owner username and password (from the Sheet USERS tab).';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setProductsError(msg);
      return;
    }
    setSheetsAuthLoading(true);
    try {
      const enteredUrl = appsScriptUrl.trim();
      const targetUrl =
        enteredUrl && enteredUrl !== savedAppsScriptUrl.trim()
          ? await persistAppsScriptUrlToServer(enteredUrl)
          : savedAppsScriptUrl.trim() || enteredUrl;

      const res = await fetch('/api/owner/sheets-auth', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          ...(targetUrl ? { appsScriptUrl: targetUrl } : {}),
          username: trimmedUser,
          password: sheetPassword,
        }),
      });
      const data = await safeJson<{
        ok?: boolean;
        error?: string;
        sheetsCredentialError?: boolean;
        status?: 'AUTHENTICATED' | 'EXPIRED' | 'NOT_AUTHENTICATED';
        connected?: boolean;
        expired?: boolean;
        username?: string;
        expiresAt?: number;
        totalProducts?: number;
        withPurchasePrice?: number;
        withMechanicPrice?: number;
      }>(res);
      if ((res.status === 401 || res.status === 403) && !data.sheetsCredentialError) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Google Sheet Owner authentication failed.');
      }

      setSheetPassword('');
      setSheetsAuthRequired(false);
      setProductsError(null);
      setPricingNotice(null);
      setSheetsAuthStatus({
        status: 'AUTHENTICATED',
        connected: Boolean(data.connected ?? true),
        expired: false,
        username: String(data.username || trimmedUser),
        expiresAt: Number(data.expiresAt || 0),
        expiredAt: 0,
      });
      const okMsg = `Google Sheet Owner Authenticated (@${data.username || trimmedUser}). Loaded ${data.totalProducts ?? 0} products (${data.withPurchasePrice ?? 0} Purchase_Price, ${data.withMechanicPrice ?? 0} Mechanic_Price) with persisted encrypted session.`;
      setSheetsConnectionFeedback({ type: 'ok', text: okMsg });
      setBanner({ type: 'ok', text: okMsg });
      await Promise.all([loadProducts({ refresh: true }), loadDashboardSummary()]);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google Sheet Owner authentication failed.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setProductsError(msg);
      setBanner({ type: 'err', text: msg });
      void loadSheetsAuthStatus();
    } finally {
      setSheetsAuthLoading(false);
    }
  }

  async function handleDisconnectSheetsAuth() {
    setBanner(null);
    setSheetsConnectionFeedback(null);
    setSheetsAuthLoading(true);
    try {
      const res = await fetch('/api/owner/sheets-auth', {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      const data = await safeJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not clear Google Sheet Owner session.');
      }
      setSheetPassword('');
      setSheetsAuthStatus({
        status: 'NOT_AUTHENTICATED',
        connected: false,
        expired: false,
        username: '',
        expiresAt: 0,
        expiredAt: 0,
      });
      setSheetsAuthRequired(true);
      const msg = 'Google Sheet Owner session signed out and cleared from this server.';
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
      setBanner({ type: 'ok', text: msg });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to disconnect Sheet session.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
    } finally {
      setSheetsAuthLoading(false);
    }
  }

  async function handleCopyAppsScriptCode() {
    setBanner(null);
    setSheetsConnectionFeedback(null);
    setCopyingCodeGs(true);
    try {
      let codeText = '';
      try {
        const res = await fetch('/api/owner/apps-script-code', {
          headers: authHeaders(),
        });
        const data = await safeJson<{ ok?: boolean; code?: string; error?: string }>(res);
        if (data.ok && data.code) {
          codeText = String(data.code);
        }
      } catch {
        // Fall through to authenticated /api/code-bundle
      }

      if (!codeText) {
        const bundleRes = await fetch('/api/code-bundle', {
          headers: authHeaders(),
        });
        const bundleData = await safeJson<{
          ok?: boolean;
          files?: Array<{ id: string; content: string }>;
          error?: string;
        }>(bundleRes);
        const gsFile = bundleData.files?.find((f) => f.id === 'apps-script');
        if (!bundleData.ok || !gsFile?.content) {
          throw new Error(bundleData.error || 'Could not load Code.gs');
        }
        codeText = gsFile.content;
      }

      await navigator.clipboard.writeText(codeText);
      const msg =
        'Copied latest Code.gs! Paste it in Google Sheet -> Extensions -> Apps Script, click Save, then Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.';
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
      setBanner({ type: 'ok', text: 'Copied latest Code.gs to clipboard.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not copy Code.gs.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setCopyingCodeGs(false);
    }
  }

  async function handleDownloadAppsScriptCode() {
    setBanner(null);
    setSheetsConnectionFeedback(null);
    setDownloadingCodeGs(true);
    try {
      const res = await fetch('/api/owner/apps-script-code/download', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Unauthorized Owner session');
      }
      if (!res.ok) {
        throw new Error('Could not download google-apps-script/Code.gs.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'Code.gs';
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      const msg = `Downloaded exact Code.gs (${blob.size.toLocaleString('en-IN')} bytes). Open Google Sheet -> Extensions -> Apps Script, replace Code.gs, save, and deploy a New version.`;
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
      setBanner({ type: 'ok', text: `Downloaded Code.gs (${blob.size.toLocaleString('en-IN')} bytes).` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not download Code.gs.';
      setSheetsConnectionFeedback({ type: 'err', text: msg });
      setBanner({ type: 'err', text: msg });
    } finally {
      setDownloadingCodeGs(false);
    }
  }

  async function handleCheckOwnerPasswordStatus() {
    const trimmedUser = recoveryUsername.trim();
    if (!trimmedUser) {
      setRecoveryFeedback({
        type: 'err',
        text: 'Enter the existing Owner Username (or 10-digit Phone) from the Google Sheet USERS tab.',
      });
      return;
    }
    setRecoveryChecking(true);
    setRecoveryFeedback(null);
    setRecoveryStatus(null);
    setRecoveryAuthorized(false);
    try {
      const res = await fetch('/api/owner/sheets-auth/password-status', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          appsScriptUrl: appsScriptUrl.trim() || undefined,
          username: trimmedUser,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await safeJson<{
        ok?: boolean;
        found?: boolean;
        username?: string;
        role?: string;
        active?: boolean;
        saltPopulated?: boolean;
        hashPopulated?: boolean;
        hashFormatValid?: boolean;
        setupEligible?: boolean;
        duplicateOwnerCount?: number;
        message?: string;
        error?: string;
      }>(res);
      if (!res.ok || !data.ok) {
        setRecoveryFeedback({
          type: 'err',
          text: data.error || 'Failed to check Owner account status in Google Sheet.',
        });
        return;
      }
      setRecoveryStatus({
        found: Boolean(data.found),
        username: data.username,
        role: data.role,
        active: data.active,
        saltPopulated: Boolean(data.saltPopulated),
        hashPopulated: Boolean(data.hashPopulated),
        hashFormatValid: data.hashFormatValid,
        setupEligible: Boolean(data.setupEligible),
        duplicateOwnerCount: data.duplicateOwnerCount,
        message: data.message,
      });
    } catch (err) {
      setRecoveryFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to check Owner account status.',
      });
    } finally {
      setRecoveryChecking(false);
    }
  }

  async function handleSetupMissingOwnerPassword() {
    if (!recoveryStatus?.setupEligible) return;
    if (!recoveryAuthorized) {
      setRecoveryFeedback({
        type: 'err',
        text: 'Please check the authorization box before setting the missing Owner password.',
      });
      return;
    }
    if (recoveryNewPassword.length < 8) {
      setRecoveryFeedback({
        type: 'err',
        text: 'New password must be at least 8 characters long.',
      });
      return;
    }
    if (recoveryConfirmPassword !== recoveryNewPassword) {
      setRecoveryFeedback({
        type: 'err',
        text: 'New password and confirmation password do not match.',
      });
      return;
    }
    setRecoverySubmitting(true);
    setRecoveryFeedback(null);
    const targetUser = recoveryStatus.username || recoveryUsername.trim();
    const submittedPassword = recoveryNewPassword;
    const submittedConfirm = recoveryConfirmPassword;
    try {
      const res = await fetch('/api/owner/sheets-auth/setup-password', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          appsScriptUrl: appsScriptUrl.trim() || undefined,
          username: targetUser,
          newPassword: submittedPassword,
          confirmPassword: submittedConfirm,
          confirmAuthorized: true,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await safeJson<{
        ok?: boolean;
        verified?: boolean;
        saltPopulated?: boolean;
        hashPopulated?: boolean;
        username?: string;
        message?: string;
        error?: string;
      }>(res);
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryAuthorized(false);
      if (!res.ok || !data.ok || !data.verified) {
        setRecoveryFeedback({
          type: 'err',
          text: data.error || 'One-time Owner password setup failed verification.',
        });
        return;
      }
      setRecoveryStatus((prev) =>
        prev
          ? {
              ...prev,
              saltPopulated: Boolean(data.saltPopulated),
              hashPopulated: Boolean(data.hashPopulated),
              hashFormatValid: true,
              setupEligible: false,
              message: data.message,
            }
          : null
      );
      if (data.username) {
        setSheetUsername(data.username);
      }
      const msg =
        data.message ||
        'Owner Salt and Password_Hash initialized and read-back verified. Sign in above with your new password to load Private Prices.';
      setRecoveryFeedback({ type: 'ok', text: msg });
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
    } catch (err) {
      setRecoveryNewPassword('');
      setRecoveryConfirmPassword('');
      setRecoveryAuthorized(false);
      setRecoveryFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save missing Owner password.',
      });
    } finally {
      setRecoverySubmitting(false);
    }
  }

  async function handleResetOwnerSheetPassword() {
    if (!ownerResetUsername.trim()) {
      setOwnerResetFeedback({
        type: 'err',
        text: 'Enter the existing OWNER Username (or 10-digit Phone) from the Google Sheet USERS tab.',
      });
      return;
    }
    if (!ownerResetCurrentPortalPw) {
      setOwnerResetFeedback({
        type: 'err',
        text: 'Enter your current KMS app Owner/Admin password to authorize the reset.',
      });
      return;
    }
    if (ownerResetNewPw.length < 8) {
      setOwnerResetFeedback({
        type: 'err',
        text: 'New password must be at least 8 characters long.',
      });
      return;
    }
    if (ownerResetConfirmPw !== ownerResetNewPw) {
      setOwnerResetFeedback({
        type: 'err',
        text: 'New password and confirmation password do not match.',
      });
      return;
    }
    if (!ownerResetAuthorized || ownerResetPhrase.trim() !== 'RESET OWNER PASSWORD') {
      setOwnerResetFeedback({
        type: 'err',
        text: 'Check the authorization box and type RESET OWNER PASSWORD to confirm.',
      });
      return;
    }
    setOwnerResetSubmitting(true);
    setOwnerResetFeedback(null);
    const targetUser = ownerResetUsername.trim();
    const currentPw = ownerResetCurrentPortalPw;
    const newPw = ownerResetNewPw;
    const confirmPw = ownerResetConfirmPw;
    const phrase = ownerResetPhrase.trim();
    try {
      const res = await fetch('/api/owner/sheets-auth/reset-password', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          appsScriptUrl: appsScriptUrl.trim() || undefined,
          username: targetUser,
          currentPortalPassword: currentPw,
          newPassword: newPw,
          confirmPassword: confirmPw,
          confirmAuthorized: true,
          confirmResetPhrase: phrase,
        }),
      });
      const data = await safeJson<{
        ok?: boolean;
        verified?: boolean;
        passwordReset?: boolean;
        oldSessionsInvalidated?: boolean;
        requiresRelogin?: boolean;
        username?: string;
        message?: string;
        error?: string;
      }>(res);
      // Immediately clear all password inputs from memory
      setOwnerResetCurrentPortalPw('');
      setOwnerResetNewPw('');
      setOwnerResetConfirmPw('');
      setOwnerResetPhrase('');
      setOwnerResetAuthorized(false);
      if (res.status === 401) {
        onLogout();
        return;
      }
      if (!res.ok || !data.ok || !data.verified) {
        setOwnerResetFeedback({
          type: 'err',
          text: data.error || 'Owner password reset failed verification.',
        });
        return;
      }
      // Require fresh Google Sheets login with the new password
      setSheetPassword('');
      if (data.username) {
        setSheetUsername(data.username);
      }
      setSheetsAuthRequired(true);
      setSheetsAuthStatus({
        status: 'NOT_AUTHENTICATED',
        connected: false,
        expired: false,
        username: '',
        expiresAt: 0,
        expiredAt: 0,
      });
      const msg =
        data.message ||
        'Owner password reset verified. All prior Google Sheets Owner sessions have been invalidated. Sign in above with your new password.';
      setOwnerResetFeedback({ type: 'ok', text: msg });
      setSheetsConnectionFeedback({ type: 'ok', text: msg });
    } catch (err) {
      setOwnerResetCurrentPortalPw('');
      setOwnerResetNewPw('');
      setOwnerResetConfirmPw('');
      setOwnerResetPhrase('');
      setOwnerResetAuthorized(false);
      setOwnerResetFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to reset Google Sheet Owner password.',
      });
    } finally {
      setOwnerResetSubmitting(false);
    }
  }

  async function handleSavePointsRules(e: FormEvent) {
    e.preventDefault();
    setBanner(null);
    try {
      const res = await fetch('/api/owner/settings', {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({
          customerPointsPer100: Number(custPtsRateInput || 0),
          mechanicPointsPer100: Number(mechPtsRateInput || 0),
          pointValueInr: Number(pointValInput || 0),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await safeJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        setBanner({ type: 'err', text: data.error || 'Failed to save points rules' });
        return;
      }
      setBanner({ type: 'ok', text: 'Customer & Mechanic points rules updated.' });
      loadAll();
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save points rules' });
    }
  }

  async function handleRunSyncAudit() {
    setShowAuditPanel(true);
    setAuditLoading(true);
    setAuditError(null);
    try {
      const res = await fetch('/api/owner/products/sync-audit', {
        credentials: 'same-origin',
        headers: authHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await safeJson<MasterSyncAuditResponse & { error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to run Master Product Synchronization Audit.');
      }
      setAuditData(data);
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Master Product Synchronization Audit failed.');
    } finally {
      setAuditLoading(false);
    }
  }

  const filteredAuditRows = useMemo(() => {
    if (!auditData) return [];
    const q = auditQuery.trim().toLowerCase();
    return auditData.rows.filter((r) => {
      if (auditFilter === 'ISSUES' && r.auditStatus === 'MATCHED') return false;
      if (auditFilter === 'MATCHED' && r.auditStatus !== 'MATCHED') return false;
      if (q) {
        const hay = `${r.sku} ${r.productName} ${r.productId}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [auditData, auditFilter, auditQuery]);

  const newOrdersCount = orders.filter((o) => o.Status === 'NEW').length;
  const unreadCustomerCount = ownerNotificationsData?.unreadCount ?? 0;

  const tabs: Array<SidebarNavItem<OwnerTab>> = useMemo(
    () => [
      { id: 'overview', label: 'Overview', icon: BarChart3 },
      {
        id: 'orders',
        label: 'Orders & Leads',
        icon: Inbox,
        badgeCount: newOrdersCount,
      },
      {
        id: 'enquiries',
        label: 'Enquiries & Leads',
        icon: MessageSquare,
        badgeCount: newEnquiriesCount,
      },
      { id: 'products', label: 'Products & Categories', icon: Package },
      { id: 'batteries', label: 'Battery Serials', icon: BatteryCharging },
      { id: 'purchases', label: 'Purchases', icon: Truck },
      { id: 'pricing', label: 'Auto Pricing', icon: Calculator },
      { id: 'sales', label: 'Sales & Invoices', icon: ShoppingCart },
      { id: 'loyalty', label: 'Mechanic Loyalty & Rewards', icon: Gift },
      { id: 'accounting', label: 'Day Book, P&L & Balance Sheet', icon: Scale },
      { id: 'reports', label: 'Reports & Stock', icon: History },
      { id: 'analytics', label: 'Visitor Analytics & Leads', icon: Activity },
      { id: 'home-offers', label: 'Home Page Offers', icon: Tag },
      {
        id: 'customers',
        label: 'Customer Management',
        icon: UserPlus,
        badgeCount: unreadCustomerCount,
      },
      { id: 'staff', label: 'Staff & Incentives', icon: Award },
      { id: 'users', label: 'Users & Settings', icon: Users },
      { id: 'data-safety', label: 'Data Safety & Backups', icon: ShieldCheck },
    ],
    [newOrdersCount, newEnquiriesCount, unreadCustomerCount]
  );

  const notifications = useMemo<NotificationItem[]>(() => {
    const list: NotificationItem[] = [];
    const unreadCustomerAlerts = (ownerNotificationsData?.notifications || []).filter((n) => !n.read);
    for (const n of unreadCustomerAlerts.slice(0, 8)) {
      const regWhen = (() => {
        const d = new Date(n.registeredAt);
        return Number.isNaN(d.getTime())
          ? n.registeredAt
          : d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
      })();
      list.push({
        id: `new-customer-${n.notificationId}`,
        title: `New Customer: ${n.customerName}`,
        detail: `${n.customerPhone} · ${n.customerCode} · Registered ${regWhen}`,
        tone: 'success',
        actionLabel: 'View Customer Profile',
        onAction: () => {
          setSelectedCustomerId(n.customerId);
          setTab('customers');
          fetch('/api/owner/notifications/mark-read', {
            method: 'POST',
            headers: { ...authHeaders(), 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ notificationId: n.notificationId }),
          })
            .then(() => refreshNotificationsOnly())
            .catch(() => {});
        },
      });
    }
    if (newOrdersCount > 0) {
      list.push({
        id: 'new-orders',
        title: `${newOrdersCount} New Order Request${newOrdersCount === 1 ? '' : 's'}`,
        detail: 'Incoming spare part requests awaiting review or sales billing.',
        tone: 'info',
        actionLabel: 'Review Orders',
        onAction: () => setTab('orders'),
      });
    }
    if (newEnquiriesCount > 0) {
      list.push({
        id: 'new-enquiries',
        title: `${newEnquiriesCount} New Customer Enquir${newEnquiriesCount === 1 ? 'y' : 'ies'}`,
        detail: 'Public spare part & business enquiries awaiting response.',
        tone: 'info',
        actionLabel: 'View Enquiries',
        onAction: () => setTab('enquiries'),
      });
    }
    if ((summary?.lowStockCount ?? 0) > 0) {
      list.push({
        id: 'low-stock',
        title: `${summary?.lowStockCount} Low-Stock Alert${summary?.lowStockCount === 1 ? '' : 's'}`,
        detail: 'Active parts have fallen at or below minimum stock threshold.',
        tone: 'warning',
        actionLabel: 'View Catalog',
        onAction: () => setTab('products'),
      });
    }
    if ((overviewCharts?.kpis.pendingCreditCount ?? 0) > 0) {
      list.push({
        id: 'pending-credit',
        title: `${overviewCharts?.kpis.pendingCreditCount} Pending Credit Bill${overviewCharts?.kpis.pendingCreditCount === 1 ? '' : 's'}`,
        detail: `₹${Number(overviewCharts?.kpis.pendingCreditTotal || 0).toFixed(2)} receivable awaiting collection.`,
        tone: 'warning',
        actionLabel: 'Open Credit Bills',
        onAction: () => {
          setSalesPaymentFilter('CREDIT_PENDING');
          setTab('sales');
        },
      });
    }
    if (sheetsAuthStatus?.expired || sheetsAuthRequired) {
      list.push({
        id: 'sheets-auth',
        title: 'Google Sheets Private Feed Auth Required',
        detail: 'Sign in with your Sheet Owner credentials to load Purchase & Mechanic prices.',
        tone: 'error',
        actionLabel: 'Authenticate',
        onAction: () => setTab('users'),
      });
    }
    return list;
  }, [
    ownerNotificationsData,
    authHeaders,
    refreshNotificationsOnly,
    newOrdersCount,
    newEnquiriesCount,
    summary?.lowStockCount,
    overviewCharts,
    sheetsAuthStatus?.expired,
    sheetsAuthRequired,
  ]);

  const globalSearchMatches = useMemo<GlobalSearchMatch[]>(() => {
    const q = globalSearchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: GlobalSearchMatch[] = [];

    for (const item of tabs) {
      if (item.label.toLowerCase().includes(q) || item.id.toLowerCase().includes(q)) {
        results.push({
          id: `nav-${item.id}`,
          label: item.label,
          meta: 'Navigate to ERP module',
          group: 'Module',
          onSelect: () => setTab(item.id),
        });
      }
    }
    for (const p of products) {
      if (
        p.Product_Name.toLowerCase().includes(q) ||
        p.SKU.toLowerCase().includes(q) ||
        p.Category.toLowerCase().includes(q)
      ) {
        results.push({
          id: `prd-${p.Product_ID}`,
          label: p.Product_Name,
          meta: `${p.SKU} · Stock ${p.Current_Stock} · ₹${p.Retail_Price}`,
          group: 'Product',
          onSelect: () => {
            setProductQuery(p.SKU || p.Product_Name);
            setTab('products');
          },
        });
        if (results.length >= 12) break;
      }
    }
    for (const ord of orders) {
      if (!ord || !ord.Order_No) continue;
      if (
        ord.Order_No.toLowerCase().includes(q) ||
        (ord.Buyer_Name || '').toLowerCase().includes(q) ||
        (ord.Contact_Phone || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: `ord-${ord.Order_ID}`,
          label: `${ord.Order_No} · ${ord.Buyer_Name || 'Customer'}`,
          meta: `${ord.Status} · ₹${Number(ord.Total_Amount || 0).toFixed(2)}`,
          group: 'Order',
          onSelect: () => {
            setOrderQuery(ord.Order_No);
            setTab('orders');
          },
        });
        if (results.length >= 16) break;
      }
    }
    for (const sal of sales) {
      if (
        sal.Invoice_No.toLowerCase().includes(q) ||
        sal.Buyer_Name.toLowerCase().includes(q)
      ) {
        results.push({
          id: `sal-${sal.Sale_ID}`,
          label: `${sal.Invoice_No} · ${sal.Buyer_Name}`,
          meta: `${sal.Payment_Mode} · ₹${sal.Total_Amount.toFixed(2)}`,
          group: 'Invoice',
          onSelect: () => {
            setSalesQuery(sal.Invoice_No);
            setTab('sales');
          },
        });
        if (results.length >= 20) break;
      }
    }
    for (const usr of users) {
      if (
        usr.Full_Name.toLowerCase().includes(q) ||
        usr.Username.toLowerCase().includes(q) ||
        (usr.Customer_Code || '').toLowerCase().includes(q) ||
        (usr.Phone || '').toLowerCase().includes(q)
      ) {
        results.push({
          id: `usr-${usr.User_ID}`,
          label: usr.Full_Name,
          meta: `${usr.Role} · ${usr.Customer_Code || `@${usr.Username}`}`,
          group: 'Account',
          onSelect: () => {
            setUserQuery(usr.Customer_Code || usr.Username);
            setTab('users');
          },
        });
        if (results.length >= 24) break;
      }
    }
    return results.slice(0, 12);
  }, [globalSearchQuery, tabs, products, orders, sales, users]);

  const categoryBreakdown = useMemo(() => {
    const map = new Map<
      string,
      { name: string; count: number; totalUnits: number; costValue: number; retailValue: number }
    >();
    for (const p of products) {
      const cat = (p.Category || 'General').trim() || 'General';
      const existing = map.get(cat) || { name: cat, count: 0, totalUnits: 0, costValue: 0, retailValue: 0 };
      existing.count += 1;
      existing.totalUnits += Number(p.Current_Stock || 0);
      existing.costValue += Number(p.Current_Stock || 0) * Number(p.Purchase_Price || 0);
      existing.retailValue += Number(p.Current_Stock || 0) * Number(p.Retail_Price || 0);
      map.set(cat, existing);
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  }, [products]);

  async function handleRenameCategory(e: FormEvent) {
    e.preventDefault();
    if (!renameFromCat.trim() || !renameToCat.trim()) return;
    setRenamingCategory(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/categories/rename', {
        method: 'PATCH',
        headers: authHeaders(),
        body: JSON.stringify({
          fromCategory: renameFromCat.trim(),
          toCategory: renameToCat.trim(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = await safeJson<{ ok?: boolean; updatedCount?: number; error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to rename category.');
      }
      setBanner({
        type: 'ok',
        text: `Updated ${data.updatedCount || 0} product(s) from "${renameFromCat}" to "${renameToCat}".`,
      });
      setRenameFromCat('');
      setRenameToCat('');
      loadAll();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to rename category.',
      });
    } finally {
      setRenamingCategory(false);
    }
  }

  const cartTotal = saleCart.reduce((sum, item) => {
    const prod = products.find((p) => p.Product_ID === item.productId);
    if (!prod) return sum;
    const price = saleBuyerType === 'MECHANIC' ? prod.Mechanic_Price : prod.Retail_Price;
    return sum + price * item.quantity;
  }, 0);

  const activeCartPointsRate =
    saleBuyerType === 'MECHANIC' ? pointsRules.mechanicPointsPer100 : pointsRules.customerPointsPer100;
  const cartPointsEarned = Math.floor((cartTotal * activeCartPointsRate) / 100);
  const activeMechanics = users.filter((u) => u.Role === 'MECHANIC' && u.Active);
  const activeCustomers = users.filter((u) => u.Role === 'CUSTOMER' && u.Active);
  const filteredAccounts = useMemo(() => {
    const q = userQuery.trim().toLowerCase();
    return users.filter((u) => {
      if (userListFilter !== 'ALL' && u.Role !== userListFilter) return false;
      if (!q) return true;
      return (
        u.Full_Name.toLowerCase().includes(q) ||
        u.Username.toLowerCase().includes(q) ||
        (u.Customer_Code || '').toLowerCase().includes(q) ||
        (u.Phone || '').toLowerCase().includes(q)
      );
    });
  }, [users, userListFilter, userQuery]);

  const filteredPurchases = useMemo(() => {
    const q = purchaseQuery.trim().toLowerCase();
    if (!q) return purchases;
    return purchases.filter(
      (p) =>
        p.Product_Name.toLowerCase().includes(q) ||
        p.Supplier_Name.toLowerCase().includes(q) ||
        p.Invoice_No.toLowerCase().includes(q) ||
        (p.Brand || '').toLowerCase().includes(q) ||
        (Array.isArray(p.Serial_Numbers) && p.Serial_Numbers.some((s) => s.toLowerCase().includes(q)))
    );
  }, [purchases, purchaseQuery]);

  const filteredMovements = useMemo(() => {
    const q = movementQuery.trim().toLowerCase();
    return movements.filter((m) => {
      if (movementTypeFilter !== 'ALL' && !m.Movement_Type.toUpperCase().includes(movementTypeFilter)) {
        return false;
      }
      if (!q) return true;
      return (
        m.Product_Name.toLowerCase().includes(q) ||
        m.SKU.toLowerCase().includes(q) ||
        m.Movement_Type.toLowerCase().includes(q) ||
        (m.Notes || '').toLowerCase().includes(q)
      );
    });
  }, [movements, movementQuery, movementTypeFilter]);

  const withPhotoCount = useMemo(
    () => products.filter((p) => Boolean(p.Image_URL && p.Image_URL.trim())).length,
    [products]
  );
  const missingPhotoCount = products.length - withPhotoCount;

  const destinationCategoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const addOpt = (raw: string) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      const key = cleaned.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      out.push(cleaned);
    };
    addOpt('Engine Oils');
    for (const c of categoryBreakdown) {
      addOpt(c.name);
    }
    addOpt('General');
    return out;
  }, [categoryBreakdown]);

  const selectedProductsList = useMemo(
    () => products.filter((p) => selectedProductIds.has(p.Product_ID)),
    [products, selectedProductIds]
  );

  function toggleProductSelection(productId: string) {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      if (next.has(productId)) next.delete(productId);
      else next.add(productId);
      return next;
    });
  }

  function selectAllFilteredProducts() {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredProducts) {
        next.add(p.Product_ID);
      }
      return next;
    });
  }

  function deselectAllFilteredProducts() {
    setSelectedProductIds((prev) => {
      const next = new Set(prev);
      for (const p of filteredProducts) {
        next.delete(p.Product_ID);
      }
      return next;
    });
  }

  function selectAllProducts() {
    setSelectedProductIds(new Set(products.map((p) => p.Product_ID)));
  }

  function clearProductSelection() {
    setSelectedProductIds(new Set());
  }

  function openBulkCategoryModal() {
    if (selectedProductsList.length === 0 || !bulkTargetCategory.trim()) return;
    setBulkSyncGoogleSheets(Boolean(appsScriptUrl.trim()));
    setBulkConfirmChecked(false);
    setBulkCompleted(false);
    setBulkRunning(false);
    setBulkFatalError(null);
    setBulkBatchProgress({ processed: 0, total: selectedProductsList.length, currentBatch: 0, totalBatches: 0 });
    setBulkResults([]);
    setBulkModalOpen(true);
  }

  async function executeBulkCategoryBatches(
    itemsToProcess: OwnerProduct[],
    targetCat: string,
    targets: { kms: boolean; googleSheets: boolean },
    isRetry = false
  ) {
    const cleanTargetCat = targetCat.trim();
    if (!cleanTargetCat) {
      const msg = 'Destination category is required.';
      setBulkFatalError(msg);
      setBanner({ type: 'err', text: msg });
      return;
    }
    if (!Array.isArray(itemsToProcess) || itemsToProcess.length === 0) {
      const msg = 'Select at least one product to update.';
      setBulkFatalError(msg);
      setBanner({ type: 'err', text: msg });
      return;
    }
    const missingIdItem = itemsToProcess.find(
      (item) => typeof item?.Product_ID !== 'string' || !item.Product_ID.trim()
    );
    if (missingIdItem) {
      const msg = `Cannot update "${missingIdItem.Product_Name || 'selected product'}": Product_ID is missing.`;
      setBulkFatalError(msg);
      setBanner({ type: 'err', text: msg });
      return;
    }
    const BATCH_SIZE = 20;
    const totalBatches = Math.ceil(itemsToProcess.length / BATCH_SIZE);

    setBulkRunning(true);
    setBulkFatalError(null);
    setBulkBatchProgress({
      processed: 0,
      total: itemsToProcess.length,
      currentBatch: 1,
      totalBatches,
    });

    const resultMap = new Map<string, BulkCategoryItemResult>();
    if (isRetry && bulkResults.length > 0) {
      for (const existing of bulkResults) {
        resultMap.set(existing.productId, { ...existing });
      }
      for (const item of itemsToProcess) {
        const prev = resultMap.get(item.Product_ID);
        if (prev) {
          resultMap.set(item.Product_ID, {
            ...prev,
            kms: targets.kms && prev.kms.status !== 'success' ? { status: 'pending', message: 'Retrying...' } : prev.kms,
            googleSheets:
              targets.googleSheets && prev.googleSheets.status !== 'success'
                ? { status: 'pending', message: 'Retrying...' }
                : prev.googleSheets,
          });
        }
      }
    } else {
      for (const item of itemsToProcess) {
        resultMap.set(item.Product_ID, {
          productId: item.Product_ID,
          productName: item.Product_Name,
          sku: item.SKU,
          previousCategory: item.Category,
          targetCategory: targetCat,
          kms: { status: 'pending', message: 'Queued...' },
          googleSheets: targets.googleSheets
            ? { status: 'pending', message: 'Queued...' }
            : { status: 'pending', message: 'Google Sheets sync not selected.' },
        });
      }
    }
    setBulkResults(Array.from(resultMap.values()));

    let processedSoFar = 0;
    try {
      for (let b = 0; b < totalBatches; b++) {
        const slice = itemsToProcess.slice(b * BATCH_SIZE, (b + 1) * BATCH_SIZE);
        setBulkBatchProgress({
          processed: processedSoFar,
          total: itemsToProcess.length,
          currentBatch: b + 1,
          totalBatches,
        });

        try {
          const res = await fetch('/api/owner/products/bulk-category', {
            method: 'POST',
            headers: authHeaders(),
            body: JSON.stringify({
              productIds: slice.map((p) => p.Product_ID),
              targetCategory: targetCat,
              confirmed: true,
              targets,
              sheetCredentials: targets.googleSheets
                ? {
                    appsScriptUrl: appsScriptUrl.trim(),
                    username: sheetUsername.trim(),
                    password: sheetPassword,
                  }
                : undefined,
            }),
          });
          if (res.status === 401 || res.status === 403) {
            onLogout();
            return;
          }
          const data = await safeJson<{
            ok?: boolean;
            error?: string;
            results?: BulkCategoryItemResult[];
          }>(res);

          if (!res.ok || !data.ok || !Array.isArray(data.results)) {
            const errMsg = data.error || `Batch ${b + 1} failed (HTTP ${res.status}).`;
            setBulkFatalError(errMsg);
            for (const item of slice) {
              const prev = resultMap.get(item.Product_ID);
              if (!prev) continue;
              resultMap.set(item.Product_ID, {
                ...prev,
                kms: targets.kms && prev.kms.status !== 'success' ? { status: 'failed', message: errMsg } : prev.kms,
                googleSheets:
                  targets.googleSheets && prev.googleSheets.status !== 'success'
                    ? { status: 'failed', message: errMsg }
                    : prev.googleSheets,
              });
            }
          } else {
            for (const itemRes of data.results) {
              const prev = resultMap.get(itemRes.productId);
              if (isRetry && prev) {
                resultMap.set(itemRes.productId, {
                  ...itemRes,
                  kms: prev.kms.status === 'success' ? prev.kms : itemRes.kms,
                  googleSheets: prev.googleSheets.status === 'success' ? prev.googleSheets : itemRes.googleSheets,
                });
              } else {
                resultMap.set(itemRes.productId, itemRes);
              }
            }
          }
        } catch (batchErr) {
          const msg = batchErr instanceof Error ? batchErr.message : `Batch ${b + 1} request failed.`;
          for (const item of slice) {
            const prev = resultMap.get(item.Product_ID);
            if (!prev) continue;
            resultMap.set(item.Product_ID, {
              ...prev,
              kms: targets.kms && prev.kms.status !== 'success' ? { status: 'failed', message: msg } : prev.kms,
              googleSheets:
                targets.googleSheets && prev.googleSheets.status !== 'success'
                  ? { status: 'failed', message: msg }
                  : prev.googleSheets,
            });
          }
        }

        processedSoFar += slice.length;
        setBulkResults(Array.from(resultMap.values()));
        setBulkBatchProgress({
          processed: processedSoFar,
          total: itemsToProcess.length,
          currentBatch: b + 1,
          totalBatches,
        });
      }

      setBulkCompleted(true);
      loadAll();
    } catch (err) {
      setBulkFatalError(err instanceof Error ? err.message : 'Bulk category update failed.');
    } finally {
      setBulkRunning(false);
    }
  }

  async function handleRetryFailedBulkUpdates() {
    const targetCat = bulkTargetCategory.trim();
    if (!targetCat) return;
    const failedRows = bulkResults.filter(
      (r) =>
        r.kms.status === 'failed' ||
        (bulkSyncGoogleSheets && r.googleSheets.status !== 'success')
    );
    const failedIds = new Set(failedRows.map((r) => r.productId));
    const itemsToRetry = products.filter((p) => failedIds.has(p.Product_ID));
    if (itemsToRetry.length === 0) return;

    const retryKms = failedRows.some((r) => r.kms.status !== 'success');
    const retrySheets = bulkSyncGoogleSheets && failedRows.some((r) => r.googleSheets.status !== 'success');

    await executeBulkCategoryBatches(
      itemsToRetry,
      targetCat,
      { kms: retryKms, googleSheets: retrySheets },
      true
    );
  }

  const bulkSummaryStats = useMemo(() => {
    const countChannel = (pick: (r: BulkCategoryItemResult) => BulkCategoryItemResult['kms']) => {
      let success = 0;
      let failed = 0;
      let pending = 0;
      for (const r of bulkResults) {
        const st = pick(r).status;
        if (st === 'success') success++;
        else if (st === 'failed') failed++;
        else pending++;
      }
      return { success, failed, pending };
    };
    return {
      kms: countChannel((r) => r.kms),
      googleSheets: countChannel((r) => r.googleSheets),
    };
  }, [bulkResults]);

  const filteredProducts = useMemo(() => {
    const q = productQuery.trim().toLowerCase();
    return products.filter((p) => {
      if (
        productCategoryFilter !== 'ALL' &&
        (p.Category || 'General').trim().toLowerCase() !== productCategoryFilter.toLowerCase()
      ) {
        return false;
      }
      const hasPhoto = Boolean(p.Image_URL && p.Image_URL.trim());
      if (productPhotoFilter === 'NO_PHOTO' && hasPhoto) return false;
      if (productPhotoFilter === 'HAS_PHOTO' && !hasPhoto) return false;
      if (!q) return true;
      return (
        p.Product_Name.toLowerCase().includes(q) ||
        p.SKU.toLowerCase().includes(q) ||
        p.Product_ID.toLowerCase().includes(q) ||
        p.Category.toLowerCase().includes(q)
      );
    });
  }, [products, productQuery, productCategoryFilter, productPhotoFilter]);

  useEffect(() => {
    setProductsPage(1);
  }, [productQuery, productCategoryFilter, productPhotoFilter, productsPageSize]);

  const productsTotalPages = Math.max(1, Math.ceil(filteredProducts.length / productsPageSize));
  const safeProductsPage = Math.min(productsPage, productsTotalPages);
  const paginatedProducts = useMemo(() => {
    const start = (safeProductsPage - 1) * productsPageSize;
    return filteredProducts.slice(start, start + productsPageSize);
  }, [filteredProducts, safeProductsPage, productsPageSize]);

  const allFilteredSelected =
    filteredProducts.length > 0 && filteredProducts.every((p) => selectedProductIds.has(p.Product_ID));
  const someFilteredSelected =
    !allFilteredSelected && filteredProducts.some((p) => selectedProductIds.has(p.Product_ID));

  const resolveSaleBuyerPhone = useCallback(
    (s: SaleRecord): string => {
      if (s.Buyer_Phone && s.Buyer_Phone.trim()) return s.Buyer_Phone.trim();
      if (s.Buyer_User_ID) {
        const matchedUser = users.find((u) => u.User_ID === s.Buyer_User_ID);
        if (matchedUser?.Phone) return matchedUser.Phone;
      }
      const digitsMatch = s.Buyer_Name.match(/\d{7,12}/);
      return digitsMatch ? digitsMatch[0] : '';
    },
    [users]
  );

  const paymentSummary = useMemo(() => {
    let cashTotal = 0;
    let cashCount = 0;
    let upiTotal = 0;
    let upiCount = 0;
    let creditPendingTotal = 0;
    let creditPendingCount = 0;
    let creditPaidTotal = 0;
    let creditPaidCount = 0;
    let draftCount = 0;
    let cancelledCount = 0;

    for (const s of sales) {
      if (s.Status === 'DRAFT') {
        draftCount++;
        continue;
      }
      if (s.Status === 'CANCELLED') {
        cancelledCount++;
        continue;
      }
      const mode = s.Payment_Mode.toUpperCase();
      if (mode === 'CASH') {
        cashTotal += s.Total_Amount;
        cashCount++;
      } else if (mode === 'UPI') {
        upiTotal += s.Total_Amount;
        upiCount++;
      } else if (mode === 'CREDIT') {
        if ((s.Credit_Status || 'PENDING') === 'PAID') {
          creditPaidTotal += s.Total_Amount;
          creditPaidCount++;
        } else {
          creditPendingTotal += s.Total_Amount;
          creditPendingCount++;
        }
      }
    }

    return {
      cashTotal,
      cashCount,
      upiTotal,
      upiCount,
      creditPendingTotal,
      creditPendingCount,
      creditPaidTotal,
      creditPaidCount,
      draftCount,
      cancelledCount,
    };
  }, [sales]);

  const filteredSales = useMemo(() => {
    const q = salesQuery.trim().toLowerCase();
    return sales.filter((s) => {
      const invStatus = s.Status || 'FINALIZED';
      const mode = s.Payment_Mode.toUpperCase();
      const creditStatus = s.Credit_Status || 'PENDING';
      if (salesPaymentFilter === 'FINALIZED' && invStatus !== 'FINALIZED') return false;
      if (salesPaymentFilter === 'DRAFT' && invStatus !== 'DRAFT') return false;
      if (salesPaymentFilter === 'CANCELLED' && invStatus !== 'CANCELLED') return false;
      if (salesPaymentFilter === 'CASH' && (invStatus !== 'FINALIZED' || mode !== 'CASH')) return false;
      if (salesPaymentFilter === 'UPI' && (invStatus !== 'FINALIZED' || mode !== 'UPI')) return false;
      if (
        salesPaymentFilter === 'CREDIT_PENDING' &&
        (invStatus !== 'FINALIZED' || mode !== 'CREDIT' || creditStatus !== 'PENDING')
      ) {
        return false;
      }
      if (
        salesPaymentFilter === 'CREDIT_PAID' &&
        (invStatus !== 'FINALIZED' || mode !== 'CREDIT' || creditStatus !== 'PAID')
      ) {
        return false;
      }
      if (!q) return true;
      const phone = resolveSaleBuyerPhone(s).toLowerCase();
      const lineSerials = saleItems
        .filter((it) => it.Sale_ID === s.Sale_ID)
        .flatMap((it) => it.Serial_Numbers || [])
        .join(' ')
        .toLowerCase();
      return (
        s.Invoice_No.toLowerCase().includes(q) ||
        s.Buyer_Name.toLowerCase().includes(q) ||
        phone.includes(q) ||
        lineSerials.includes(q)
      );
    });
  }, [sales, saleItems, salesPaymentFilter, salesQuery, resolveSaleBuyerPhone]);

  const pendingCreditByBuyer = useMemo(() => {
    const map = new Map<
      string,
      {
        key: string;
        buyerName: string;
        buyerType: 'CUSTOMER' | 'MECHANIC';
        phone: string;
        totalDue: number;
        invoices: SaleRecord[];
        oldestDate: string;
      }
    >();

    for (const s of sales) {
      if (s.Status === 'DRAFT' || s.Status === 'CANCELLED') continue;
      if (s.Payment_Mode.toUpperCase() !== 'CREDIT') continue;
      if ((s.Credit_Status || 'PENDING') === 'PAID') continue;

      const key = `${s.Buyer_Type}::${s.Buyer_User_ID || s.Buyer_Name.trim().toLowerCase()}`;
      const phone = resolveSaleBuyerPhone(s);
      const existing = map.get(key);
      if (existing) {
        existing.totalDue += s.Total_Amount;
        existing.invoices.push(s);
        if (!existing.phone && phone) existing.phone = phone;
        if (new Date(s.Date).getTime() < new Date(existing.oldestDate).getTime()) {
          existing.oldestDate = s.Date;
        }
      } else {
        map.set(key, {
          key,
          buyerName: s.Buyer_Name,
          buyerType: s.Buyer_Type,
          phone,
          totalDue: s.Total_Amount,
          invoices: [s],
          oldestDate: s.Date,
        });
      }
    }

    return Array.from(map.values()).sort((a, b) => b.totalDue - a.totalDue);
  }, [sales, resolveSaleBuyerPhone]);

  const filteredOrders = useMemo(() => {
    const q = orderQuery.trim().toLowerCase();
    return orders.filter((o) => {
      if (!o || !o.Order_No) return false;
      if (orderFilter !== 'ALL' && o.Status !== orderFilter) return false;
      if (orderBuyerFilter !== 'ALL' && o.Buyer_Type !== orderBuyerFilter) return false;
      if (!q) return true;
      const items = Array.isArray(o.Items) ? o.Items : [];
      return (
        o.Order_No.toLowerCase().includes(q) ||
        (o.Buyer_Name || '').toLowerCase().includes(q) ||
        (o.Contact_Phone || '').toLowerCase().includes(q) ||
        (o.Search_Query || '').toLowerCase().includes(q) ||
        (o.Notes || '').toLowerCase().includes(q) ||
        items.some(
          (it) =>
            (it.Product_Name || '').toLowerCase().includes(q) || (it.SKU || '').toLowerCase().includes(q)
        )
      );
    });
  }, [orders, orderFilter, orderBuyerFilter, orderQuery]);

  const activeTabLabel = tabs.find((t) => t.id === tab)?.label || 'Overview';
  const kpiData = overviewCharts?.kpis;

  return (
    <DashboardLayout<OwnerTab>
      navItems={tabs}
      activeId={tab}
      sidebarCollapsed={sidebarCollapsed}
      mobileMenuOpen={mobileMenuOpen}
      pageTitle={activeTabLabel}
      breadcrumbLabel={activeTabLabel}
      session={session}
      refreshing={loading || secondaryLoading}
      notifications={notifications}
      searchMatches={globalSearchMatches}
      searchQuery={globalSearchQuery}
      onSearchQueryChange={setGlobalSearchQuery}
      onSelectNav={(id) => setTab(id)}
      onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
      onOpenMobileMenu={() => setMobileMenuOpen(true)}
      onCloseMobileMenu={() => setMobileMenuOpen(false)}
      onRefresh={loadAll}
      onOpenSettings={() => setTab('users')}
      onLogout={onLogout}
      mobileQuickNavIds={['overview', 'orders', 'products', 'sales', 'purchases']}
    >
      {banner && (
        <div
          role="status"
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between shadow-xs ${
            banner.type === 'ok'
              ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
              : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="underline ml-4 cursor-pointer shrink-0">
            Dismiss
          </button>
        </div>
      )}

      {/* 1. OVERVIEW TAB */}
      {tab === 'overview' && loading && !summary && (
        <LoadingState label="Loading KMS Auto Traders ERP overview..." rows={5} />
      )}

      {tab === 'overview' && !loading && dashboardError && !summary && (
        <div className="p-5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
            <div>
              <div className="text-sm font-bold text-red-800 dark:text-red-200">
                Unable to load Owner Dashboard Summary
              </div>
              <div className="text-xs text-red-700 dark:text-red-300 mt-0.5">{dashboardError}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadDashboardSummary()}
            className="min-h-[40px] px-4 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Retry
          </button>
        </div>
      )}

      {tab === 'overview' && summary && (
        <div className="space-y-6">
          <PWAInstallBanner portalLabel="Owner App" />

          <PageHeader
            title="Executive ERP Overview"
            subtitle="Real-time daily trading, inventory valuation, profitability, and order pipeline."
            icon={<BarChart3 className="w-5 h-5" />}
            actions={
              <>
                <button
                  type="button"
                  disabled={csvDownloading || summary.totalProducts === 0}
                  onClick={handleDownloadInventoryCsv}
                  className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold text-[#1E293B] dark:text-zinc-200 inline-flex items-center gap-2 cursor-pointer"
                >
                  {csvDownloading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-[#2563EB]" />}
                  {csvDownloading ? 'Preparing CSV...' : 'Export Inventory CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('sales')}
                  className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  New Sale Invoice
                </button>
              </>
            }
          />

          {/* 10 Real KPI Stat Cards */}
          <div className="space-y-3.5">
            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
              <KPIStatCard
                label="Today's Sales"
                value={`₹${(kpiData?.todaySales ?? summary.dailySales).toFixed(2)}`}
                subtitle={`${kpiData?.todaySalesCount ?? 0} finalized invoice(s) · Mo ₹${summary.monthlySales.toFixed(0)}`}
                icon={IndianRupee}
                tone="primary"
                onClick={() => setTab('sales')}
              />
              <KPIStatCard
                label="Today's Purchase"
                value={`₹${(kpiData?.todayPurchase ?? 0).toFixed(2)}`}
                subtitle={`${kpiData?.todayPurchaseCount ?? 0} stock inflow bill(s) today`}
                icon={Truck}
                tone="default"
                onClick={() => setTab('purchases')}
              />
              <KPIStatCard
                label="Today's Gross Profit"
                value={`₹${(kpiData?.todayGrossProfit ?? 0).toFixed(2)}`}
                subtitle="Today sales minus COGS"
                icon={TrendingUp}
                tone={(kpiData?.todayGrossProfit ?? 0) >= 0 ? 'success' : 'error'}
                onClick={() => setTab('accounting')}
              />
              <KPIStatCard
                label="Today's Expenses"
                value={`₹${(kpiData?.todayExpenses ?? 0).toFixed(2)}`}
                subtitle="Loyalty rewards & outflows"
                icon={Receipt}
                tone="warning"
                onClick={() => setTab('accounting')}
              />
              <KPIStatCard
                label="Today's Net Profit"
                value={`₹${(kpiData?.todayNetProfit ?? 0).toFixed(2)}`}
                subtitle={`Overall net ₹${(kpiData?.overallNetOperatingProfit ?? 0).toFixed(0)}`}
                icon={Wallet}
                tone={(kpiData?.todayNetProfit ?? 0) >= 0 ? 'success' : 'error'}
                onClick={() => setTab('accounting')}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
              <KPIStatCard
                label="Total Products"
                value={String(kpiData?.totalProducts ?? summary.totalProducts)}
                subtitle={`${kpiData?.totalUnits ?? summary.totalUnits} total units in stock`}
                icon={Package}
                tone="primary"
                onClick={() => setTab('products')}
              />
              <KPIStatCard
                label="Total Stock Value"
                value={`₹${(kpiData?.stockCostValue ?? summary.stockCostValue).toFixed(0)}`}
                subtitle={`Retail value ₹${(kpiData?.stockRetailValue ?? summary.stockRetailValue).toFixed(0)}`}
                icon={Boxes}
                tone="default"
                onClick={() => setTab('products')}
              />
              <KPIStatCard
                label="Low Stock Products"
                value={String(kpiData?.lowStockCount ?? summary.lowStockCount)}
                subtitle="At or below minimum stock"
                icon={AlertTriangle}
                tone={(kpiData?.lowStockCount ?? summary.lowStockCount) > 0 ? 'error' : 'success'}
                onClick={() => setTab('products')}
              />
              <KPIStatCard
                label="Total Customers"
                value={String(kpiData?.totalCustomers ?? activeCustomers.length)}
                subtitle={`${kpiData?.totalMechanics ?? activeMechanics.length} active mechanics`}
                icon={UserCheck}
                tone="default"
                onClick={() => setTab('users')}
              />
              <KPIStatCard
                label="Pending Orders"
                value={String(kpiData?.pendingOrdersCount ?? newOrdersCount)}
                subtitle={`${newOrdersCount} new incoming request(s)`}
                icon={Clock}
                tone={(kpiData?.pendingOrdersCount ?? newOrdersCount) > 0 ? 'warning' : 'success'}
                onClick={() => setTab('orders')}
              />
            </div>
          </div>

          {/* 6 Real Database-Backed Business Charts */}
          <OverviewCharts data={overviewCharts} loading={loading} onNavigateTab={(next) => setTab(next)} />

          {newOrdersCount > 0 && (
            <div className="bg-white dark:bg-zinc-900 border border-blue-200 dark:border-blue-900/60 rounded-xl p-5 shadow-xs space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <span className="w-9 h-9 rounded-lg bg-blue-50 dark:bg-blue-950/50 text-[#2563EB] dark:text-blue-400 flex items-center justify-center shrink-0">
                    <Inbox className="w-4 h-4" />
                  </span>
                  <div>
                    <h3 className="text-sm font-extrabold text-[#1E293B] dark:text-white flex items-center gap-2">
                      New Incoming Orders ({newOrdersCount})
                      <StatusBadge label="Action Needed" tone="info" />
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Recent mechanic and customer orders waiting to be reviewed or billed in Sales.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('orders')}
                  className="min-h-[40px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                >
                  Open Orders &amp; Leads →
                </button>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {orders
                  .filter((o) => o && o.Order_No && o.Status === 'NEW')
                  .slice(0, 4)
                  .map((ord) => (
                    <div key={ord.Order_ID} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0 flex items-center gap-2 truncate">
                        <span className="font-mono font-bold text-[#1E293B] dark:text-white">{ord.Order_No}</span>
                        <StatusBadge label={ord.Buyer_Type} tone="neutral" />
                        <span className="font-semibold text-slate-700 dark:text-zinc-200 truncate">{ord.Buyer_Name}</span>
                      </div>
                      <span className="font-mono font-bold tabular-nums shrink-0 text-[#12345A] dark:text-blue-300">
                        ₹{Number(ord.Total_Amount || 0).toFixed(2)}
                      </span>
                    </div>
                  ))}
              </div>
            </div>
          )}

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h3 className="text-sm sm:text-base font-extrabold text-[#1E293B] dark:text-white flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600" />
                Low-Stock &amp; Out-of-Stock Products ({lowStock.length})
              </h3>
              {lowStock.length > 0 && (
                <button
                  type="button"
                  onClick={() => setTab('products')}
                  className="text-xs font-bold text-[#2563EB] dark:text-blue-400 hover:underline cursor-pointer"
                >
                  Open Catalog →
                </button>
              )}
            </div>
            {lowStock.length === 0 ? (
              <EmptyState
                title="All inventory levels are healthy"
                description="No active products are at or below their minimum stock threshold."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {lowStock.slice(0, 12).map((p) => (
                  <div key={p.Product_ID} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <div className="text-sm font-bold text-[#1E293B] dark:text-white truncate">{p.Product_Name}</div>
                      <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono">
                        {p.SKU} · Min Stock {p.Minimum_Stock}
                      </div>
                    </div>
                    <div className="text-right shrink-0 flex items-center gap-3">
                      <StatusBadge
                        label={`${p.Current_Stock} left`}
                        tone={p.Current_Stock <= 0 ? 'error' : 'warning'}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setPurProductId(p.Product_ID);
                          setPurPrice(String(p.Purchase_Price));
                          setTab('purchases');
                        }}
                        className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold text-[#2563EB] dark:text-blue-400 cursor-pointer"
                      >
                        Restock
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* 1B. ORDERS & CUSTOMER SEARCH LEADS TAB */}
      {tab === 'orders' && (
        <div className="space-y-6">
          <PageHeader
            title={`Orders & Customer Leads (${filteredOrders.length})`}
            subtitle="Review customer and mechanic part requests, call directly, or bill in Sales to deduct stock."
            icon={<Inbox className="w-5 h-5" />}
            actions={
              <button
                type="button"
                onClick={() => refreshOrdersOnly()}
                className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                Refresh Orders
              </button>
            }
          />

          <FilterPanel>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'MECHANIC', 'CUSTOMER'] as const).map((buyerKey) => (
                <button
                  key={buyerKey}
                  type="button"
                  onClick={() => setOrderBuyerFilter(buyerKey)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    orderBuyerFilter === buyerKey
                      ? 'bg-[#12345A] text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                  }`}
                >
                  {buyerKey === 'ALL' ? 'All Buyers' : buyerKey === 'MECHANIC' ? 'Mechanics' : 'Customers'}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'NEW', 'CONFIRMED', 'COMPLETED', 'CANCELLED'] as const).map((statusKey) => (
                <button
                  key={statusKey}
                  type="button"
                  onClick={() => setOrderFilter(statusKey)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    orderFilter === statusKey
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                  }`}
                >
                  {statusKey}
                </button>
              ))}
            </div>
          </FilterPanel>

          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
            <SearchBar
              value={orderQuery}
              onChange={setOrderQuery}
              placeholder="Search orders by customer/mechanic name, phone number, order no., or part..."
              ariaLabel="Search incoming orders"
            />

            {filteredOrders.length === 0 ? (
              <EmptyState
                title="No incoming orders match your filters"
                description="Try clearing your search or switching status filters."
              />
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                {filteredOrders.map((ord) => (
                  <div key={ord.Order_ID} className="py-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2 text-sm font-bold">
                          <span className="font-mono tabular-nums">{ord.Order_No}</span>
                          <span>{ord.Buyer_Name}</span>
                          {ord.Customer_Code && (
                            <span className="font-mono text-xs text-[#2563EB] dark:text-blue-400">
                              {ord.Customer_Code}
                            </span>
                          )}
                          <StatusBadge label={ord.Buyer_Type} tone="neutral" />
                          <StatusBadge
                            label={ord.Status}
                            tone={
                              ord.Status === 'NEW'
                                ? 'warning'
                                : ord.Status === 'CONFIRMED'
                                  ? 'info'
                                  : ord.Status === 'COMPLETED'
                                    ? 'success'
                                    : 'neutral'
                            }
                          />
                        </div>
                          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-600 dark:text-zinc-300">
                            {ord.Contact_Phone ? (
                              <div className="flex items-center gap-2">
                                <a
                                  href={`tel:${ord.Contact_Phone}`}
                                  className="inline-flex items-center gap-1.5 font-mono font-semibold text-emerald-700 dark:text-emerald-400 hover:underline"
                                >
                                  <Phone className="w-3.5 h-3.5" />
                                  {ord.Contact_Phone}
                                </a>
                                <button
                                  type="button"
                                  onClick={() => copyPhoneNumber(ord.Contact_Phone)}
                                  className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">No phone provided</span>
                            )}
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                              {new Date(ord.Date).toLocaleString()}
                            </span>
                          </div>
                        </div>

                        <div className="text-left sm:text-right shrink-0 font-mono tabular-nums">
                          <div className="text-base font-extrabold text-emerald-700 dark:text-emerald-400">
                            ₹{Number(ord.Total_Amount || 0).toFixed(2)}
                          </div>
                          <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                            Est. +{Number(ord.Estimated_Points || 0)} pts
                          </div>
                        </div>
                      </div>

                      {Array.isArray(ord.Items) && ord.Items.length > 0 && (
                        <div className="text-xs text-slate-700 dark:text-zinc-300 space-y-1 pl-3 border-l border-slate-200 dark:border-zinc-700">
                          {ord.Items.map((it, idx) => (
                            <div key={`${it.Product_ID || idx}`} className="flex items-center justify-between gap-2">
                              <span className="truncate">
                                <span className="font-semibold">{it.Product_Name}</span>{' '}
                                <span className="font-mono text-slate-500 dark:text-zinc-400">({it.SKU})</span>
                              </span>
                              <span className="font-mono tabular-nums shrink-0">
                                {it.Quantity} × ₹{Number(it.Unit_Price || 0).toFixed(2)} = ₹{Number(it.Line_Total || 0).toFixed(2)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      {(ord.Search_Query || ord.Notes) && (
                        <div className="text-xs text-slate-600 dark:text-zinc-400 space-y-0.5">
                          {ord.Search_Query && (
                            <div>
                              <span className="font-semibold">Searched Part:</span> {ord.Search_Query}
                            </div>
                          )}
                          {ord.Notes && (
                            <div>
                              <span className="font-semibold">Message / Note:</span> {ord.Notes}
                            </div>
                          )}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {Array.isArray(ord.Items) && ord.Items.length > 0 && ord.Status !== 'COMPLETED' && ord.Status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => handleBillOrderInSales(ord)}
                            className="min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                          >
                            <ShoppingCart className="w-3.5 h-3.5" />
                            Bill in Sales (-Stock)
                          </button>
                        )}
                        {ord.Status === 'NEW' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(ord.Order_ID, 'CONFIRMED')}
                            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                          >
                            Mark Confirmed
                          </button>
                        )}
                        {ord.Status !== 'COMPLETED' && ord.Status !== 'CANCELLED' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(ord.Order_ID, 'COMPLETED')}
                            className="min-h-[44px] px-4 rounded-xl border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-semibold cursor-pointer"
                          >
                            Mark Completed
                          </button>
                        )}
                        {ord.Status !== 'CANCELLED' && ord.Status !== 'COMPLETED' && (
                          <button
                            type="button"
                            onClick={() => handleUpdateOrderStatus(ord.Order_ID, 'CANCELLED')}
                            className="min-h-[44px] px-4 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                          >
                            Cancel Order
                          </button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Customer Search Log */}
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">
                    Customer Search Log ({customerSearches.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Shows Customer Name, Contact No., and spare part keywords searched in the Customer portal.
                  </p>
                </div>
                {customerSearches.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearLeads(true)}
                    className="min-h-[44px] px-4 rounded-xl border border-red-200 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear Search Log
                  </button>
                )}
              </div>

              {customerSearches.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-zinc-400 py-4">
                  No customer searches logged yet. When a customer enters their Name &amp; Mobile No. and searches for a part, it appears here automatically.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                      <tr>
                        <th className="py-2.5 px-3">Date &amp; Time</th>
                        <th className="py-2.5 px-3">Customer Name</th>
                        <th className="py-2.5 px-3">Contact No.</th>
                        <th className="py-2.5 px-3">Searched Part / Code</th>
                        <th className="py-2.5 px-3">Category</th>
                        <th className="py-2.5 px-3 text-right">Matches</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {customerSearches.map((lead) => (
                        <tr key={lead.Lead_ID}>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap text-slate-500 dark:text-zinc-400">
                            {new Date(lead.Date).toLocaleString()}
                          </td>
                          <td className="py-2.5 px-3 font-bold">{lead.Customer_Name}</td>
                          <td className="py-2.5 px-3 font-mono tabular-nums whitespace-nowrap">
                            <a
                              href={`tel:${lead.Contact_Phone}`}
                              className="text-emerald-700 dark:text-emerald-400 font-semibold hover:underline"
                            >
                              {lead.Contact_Phone}
                            </a>
                          </td>
                          <td className="py-2.5 px-3 font-semibold">{lead.Search_Query}</td>
                          <td className="py-2.5 px-3 text-slate-500 dark:text-zinc-400">
                            {lead.Category === 'all' ? 'All Categories' : lead.Category}
                          </td>
                          <td
                            className={`py-2.5 px-3 text-right font-mono tabular-nums font-bold ${
                              lead.Match_Count === 0
                                ? 'text-amber-700 dark:text-amber-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {lead.Match_Count}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* 2. PRODUCTS & CATEGORIES TAB */}
        {tab === 'products' && (
          <div className="space-y-4">
            {productsError && (
              <div className="p-4 rounded-2xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <AlertTriangle className="w-5 h-5 text-red-600 dark:text-red-400 shrink-0 mt-0.5" />
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-red-800 dark:text-red-200">
                        {sheetsAuthStatus?.expired || sheetsAuthStatus?.status === 'EXPIRED'
                          ? 'Session Expired — Re-authenticate Google Sheet Owner (Private Price Feed)'
                          : sheetsAuthRequired
                            ? 'Google Sheets Owner Authentication Required (Private Price Feed)'
                            : 'Google Sheets Product API Connection Error'}
                      </div>
                      <div className="text-xs text-red-700 dark:text-red-300">{productsError}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => loadAll()}
                      className="min-h-[38px] px-3 rounded-xl bg-red-700 hover:bg-red-800 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Retry Sync
                    </button>
                    <button
                      type="button"
                      onClick={() => setTab('users')}
                      className="min-h-[38px] px-3 rounded-xl border border-red-300 dark:border-red-800 bg-white dark:bg-zinc-900 text-red-700 dark:text-red-300 text-xs font-bold cursor-pointer"
                    >
                      Google Sheets Settings →
                    </button>
                  </div>
                </div>
                {sheetsAuthRequired && (
                  <form
                    onSubmit={handleAuthenticateSheetsOwner}
                    className="pt-3 border-t border-red-200 dark:border-red-900/70 grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
                  >
                    <div className="sm:col-span-4">
                      <InputField
                        label="Sheet Owner Username / Mobile"
                        value={sheetUsername}
                        onChange={setSheetUsername}
                        placeholder="Owner username or mobile in USERS sheet"
                        required
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <InputField
                        label="Sheet Owner Password"
                        type="password"
                        value={sheetPassword}
                        onChange={setSheetPassword}
                        placeholder="Password in USERS sheet"
                        required
                      />
                    </div>
                    <div className="sm:col-span-4">
                      <button
                        type="submit"
                        disabled={sheetsAuthLoading || !sheetUsername.trim() || !sheetPassword}
                        className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                      >
                        {sheetsAuthLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                        {sheetsAuthLoading ? 'Authenticating...' : 'Authenticate & Load Private Prices'}
                      </button>
                    </div>
                  </form>
                )}
              </div>
            )}

            {pricingNotice && !productsError && (
              <div className="p-4 rounded-2xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                      Purchase &amp; Mechanic Prices Not Loaded from Public Feed
                    </div>
                    <div className="text-xs text-amber-800 dark:text-amber-300">{pricingNotice}</div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className="min-h-[38px] px-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-white dark:bg-zinc-900 text-amber-800 dark:text-amber-300 text-xs font-bold cursor-pointer"
                >
                  Google Sheets Settings →
                </button>
              </div>
            )}

            <PageHeader
              title={`Spare Parts Inventory (${products.length})`}
              subtitle="Manage catalogue SKUs, category stock levels, retail & mechanic rates, and Google Sheets sync."
              icon={<Package className="w-5 h-5" />}
              actions={
                <div className="flex flex-wrap items-center gap-2">
                  {products.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setConfirmRemoveAllProducts(true)}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                      Remove All
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      if (showAuditPanel) {
                        setShowAuditPanel(false);
                      } else {
                        handleRunSyncAudit();
                      }
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Scale className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                    {showAuditPanel ? 'Hide Sync Audit' : 'Master Sync Audit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowCategoryPanel((v) => !v)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FolderKanban className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                    {showCategoryPanel ? 'Hide Categories' : `Categories (${categoryBreakdown.length})`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowMechanicImportModal(true)}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-amber-500/50 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/40 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    Import Mechanic Price Excel
                  </button>
                  <button
                    type="button"
                    disabled={csvDownloading || productsLoading || products.length === 0}
                    onClick={handleDownloadInventoryCsv}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    {csvDownloading ? (
                      <Loader2 className="w-4 h-4 animate-spin text-[#2563EB] dark:text-blue-400" />
                    ) : (
                      <Download className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                    )}
                    Download Inventory CSV
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowExcelPanel((v) => !v);
                      setExcelErrors([]);
                    }}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl border border-[#2563EB] text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <FileSpreadsheet className="w-4 h-4" />
                    {showExcelPanel ? 'Close Excel Upload' : 'Excel Upload / Export'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (showProductForm) resetProductForm();
                      else setShowProductForm(true);
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <Plus className="w-4 h-4" />
                    {showProductForm ? 'Close Form' : 'Add Spare Part'}
                  </button>
                </div>
              }
            />

            {showAuditPanel && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold flex items-center gap-2">
                      <Scale className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Master Product Synchronization Audit (12-Field Read-Only Comparison)
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Compares KMS Local Storage and Google Sheets across ONLY the 12 core product fields without altering any records or financial values.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={auditLoading}
                      onClick={handleRunSyncAudit}
                      className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {auditLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                      {auditLoading ? 'Auditing...' : 'Run Audit'}
                    </button>
                    <button
                      type="button"
                      disabled={downloadingExcel}
                      onClick={() =>
                        handleDownloadExcel(
                          '/api/owner/products/sync-audit/excel',
                          'KMS_Master_Sync_Audit.xlsx'
                        )
                      }
                      className="min-h-[38px] px-3.5 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Export Audit Excel (.xlsx)
                    </button>
                  </div>
                </div>

                {auditError && (
                  <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-800 dark:text-red-300">
                    {auditError}
                  </div>
                )}

                {auditData && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                        <div className="font-bold text-slate-900 dark:text-white">KMS Local Storage</div>
                        <div className="font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                          Active · {auditData.sources.kmsLocal.count} products
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                        <div className="font-bold text-slate-900 dark:text-white">Google Sheets</div>
                        <div
                          className={`font-mono mt-1 ${
                            auditData.sources.googleSheets.reachable
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-amber-700 dark:text-amber-400'
                          }`}
                        >
                          {auditData.sources.googleSheets.reachable
                            ? `Connected · ${auditData.sources.googleSheets.count} products`
                            : auditData.sources.googleSheets.error || 'Not configured'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                        <div className="text-slate-500 dark:text-zinc-400">Unique SKUs</div>
                        <div className="text-lg font-extrabold font-mono mt-0.5">{auditData.summary.totalUniqueProducts}</div>
                      </div>
                      <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20">
                        <div className="text-emerald-800 dark:text-emerald-300">Matched</div>
                        <div className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                          {auditData.summary.matchedCount}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
                        <div className="text-amber-800 dark:text-amber-300">Mismatches / Missing</div>
                        <div className="text-lg font-extrabold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                          {auditData.summary.mismatchCount}
                        </div>
                      </div>
                      <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                        <div className="text-slate-500 dark:text-zinc-400">Fields Compared</div>
                        <div className="text-lg font-extrabold font-mono mt-0.5">{auditData.auditFields.length} / 12</div>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5 text-[11px]">
                      {auditData.auditFields.map((f) => {
                        const count = auditData.summary.fieldMismatchCounts[f.key] || 0;
                        return (
                          <span
                            key={f.key}
                            className={`px-2.5 py-1 rounded-lg border font-mono ${
                              count > 0
                                ? 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 font-bold'
                                : 'border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            {f.label}: {count}
                          </span>
                        );
                      })}
                    </div>

                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="relative flex-1 max-w-sm">
                        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={auditQuery}
                          onChange={(e) => setAuditQuery(e.target.value)}
                          placeholder="Filter audit by SKU, Product ID, or Name..."
                          className="w-full min-h-[38px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                        />
                      </div>
                      <div className="flex items-center gap-1.5 text-xs">
                        {(
                          [
                            { id: 'ALL', label: `All (${auditData.rows.length})` },
                            { id: 'ISSUES', label: `Issues (${auditData.summary.mismatchCount})` },
                            { id: 'MATCHED', label: `Matched (${auditData.summary.matchedCount})` },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setAuditFilter(opt.id)}
                            className={`min-h-[34px] px-3 rounded-lg font-semibold cursor-pointer ${
                              auditFilter === opt.id
                                ? 'bg-emerald-700 text-white'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto max-h-[440px] overflow-y-auto">
                      <table className="w-full text-left text-[11px]">
                        <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-600 dark:text-zinc-400">
                          <tr>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Product ID / SKU</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Audit Status</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">System</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Product Name</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Category</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Brand</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">MRP</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Retail Price</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Mechanic Price</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Purchase Cost</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Stock Quantity</th>
                            <th className="py-2.5 px-3 font-semibold text-right whitespace-nowrap">Minimum Stock</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Product Status</th>
                            <th className="py-2.5 px-3 font-semibold whitespace-nowrap">Product Image</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {filteredAuditRows.length === 0 ? (
                            <tr>
                              <td colSpan={14} className="py-6 px-4 text-center text-slate-500 dark:text-zinc-400">
                                No products match the active audit filter.
                              </td>
                            </tr>
                          ) : (
                            filteredAuditRows.flatMap((row) => {
                              const systems = [
                                { key: 'KMS Local', snap: row.kms },
                                { key: 'Google Sheets', snap: row.googleSheets },
                              ] as const;
                              const isMismatch = (fieldKey: typeof auditData.auditFields[number]['key']) =>
                                row.mismatchFields.includes(fieldKey);

                              return systems.map((sys, sysIdx) => (
                                <tr
                                  key={`${row.sku}-${sys.key}`}
                                  className={sysIdx === 0 ? 'border-t-2 border-slate-200 dark:border-zinc-700' : ''}
                                >
                                  {sysIdx === 0 && (
                                    <td rowSpan={2} className="py-2 px-3 align-top font-mono font-bold whitespace-nowrap">
                                      <div>{row.sku}</div>
                                      <div className="text-[10px] text-slate-400 font-normal">{row.productId}</div>
                                    </td>
                                  )}
                                  {sysIdx === 0 && (
                                    <td rowSpan={2} className="py-2 px-3 align-top whitespace-nowrap">
                                      <div
                                        className={`font-bold ${
                                          row.auditStatus === 'MATCHED'
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : row.auditStatus === 'MISSING'
                                              ? 'text-amber-700 dark:text-amber-400'
                                              : 'text-red-600 dark:text-red-400'
                                        }`}
                                      >
                                        {row.auditStatus}
                                      </div>
                                      {row.mismatchFields.length > 0 && (
                                        <div className="text-[10px] text-red-600 dark:text-red-400 mt-0.5 max-w-[160px] whitespace-normal">
                                          {row.mismatchFields.join(', ')}
                                        </div>
                                      )}
                                      {row.missingIn.length > 0 && (
                                        <div className="text-[10px] text-amber-700 dark:text-amber-400 mt-0.5 max-w-[160px] whitespace-normal">
                                          Missing: {row.missingIn.join(', ')}
                                        </div>
                                      )}
                                    </td>
                                  )}
                                  <td className="py-1.5 px-3 font-semibold whitespace-nowrap text-slate-700 dark:text-zinc-300">
                                    {sys.key}
                                  </td>
                                  <td className={`py-1.5 px-3 ${isMismatch('productName') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap ? sys.snap.productName : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 ${isMismatch('category') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap ? sys.snap.category : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 ${isMismatch('brand') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap ? sys.snap.brand || '—' : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('mrp') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.mrp !== null ? `₹${sys.snap.mrp}` : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('retailPrice') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.retailPrice !== null ? `₹${sys.snap.retailPrice}` : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('mechanicPrice') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.mechanicPrice !== null ? `₹${sys.snap.mechanicPrice}` : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('purchaseCost') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.purchaseCost !== null ? `₹${sys.snap.purchaseCost}` : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('stockQuantity') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.stockQuantity !== null ? sys.snap.stockQuantity : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 text-right font-mono ${isMismatch('minimumStock') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap && sys.snap.minimumStock !== null ? sys.snap.minimumStock : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 font-mono ${isMismatch('status') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap ? sys.snap.status : '—'}
                                  </td>
                                  <td className={`py-1.5 px-3 font-mono ${isMismatch('image') ? 'text-red-600 dark:text-red-400 font-bold' : ''}`}>
                                    {sys.snap ? (sys.snap.image ? 'Present' : 'Missing') : '—'}
                                  </td>
                                </tr>
                              ));
                            })
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            )}

            {showCategoryPanel && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold flex items-center gap-2">
                      <FolderKanban className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Category Management ({categoryBreakdown.length})
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Click any category to filter spare parts, or rename/merge categories across inventory.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
                  {categoryBreakdown.map((cat) => (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => setProductCategoryFilter(cat.name)}
                      className="text-left p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 hover:border-emerald-600 dark:hover:border-emerald-500 transition-colors cursor-pointer"
                    >
                      <div className="text-xs font-bold text-slate-900 dark:text-white truncate">{cat.name}</div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono mt-1">
                        {cat.count} SKUs · {cat.totalUnits} units
                      </div>
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-mono mt-0.5">
                        Cost: ₹{cat.costValue.toFixed(0)}
                      </div>
                    </button>
                  ))}
                </div>

                {categoryBreakdown.length > 0 && (
                  <form onSubmit={handleRenameCategory} className="pt-3 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-semibold mb-1.5">Current Category</label>
                      <select
                        value={renameFromCat}
                        onChange={(e) => setRenameFromCat(e.target.value)}
                        required
                        className="w-full min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                      >
                        <option value="">Select category...</option>
                        {categoryBreakdown.map((c) => (
                          <option key={c.name} value={c.name}>
                            {c.name} ({c.count})
                          </option>
                        ))}
                      </select>
                    </div>
                    <InputField
                      label="New Category Name"
                      value={renameToCat}
                      onChange={setRenameToCat}
                      placeholder="e.g. Engine Oil & Lubricants"
                      required
                    />
                    <button
                      type="submit"
                      disabled={renamingCategory || !renameFromCat || !renameToCat.trim()}
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                    >
                      {renamingCategory ? 'Updating...' : 'Rename Category'}
                    </button>
                  </form>
                )}
              </div>
            )}

            {showExcelPanel && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <FileSpreadsheet className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Bulk Product Upload (Excel .xlsx / .csv)
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                    Add new spare parts in bulk or update prices and details by matching SKU. Existing live stock counts are preserved when updating.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={downloadingExcel}
                    onClick={() => handleDownloadExcel('/api/owner/products/excel-template', 'KMS_Products_Template.xlsx')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    Download Template (.xlsx)
                  </button>
                  <button
                    type="button"
                    disabled={downloadingExcel}
                    onClick={() => handleDownloadExcel('/api/owner/products/export-excel', 'KMS_Inventory_Export.xlsx')}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    Export Current Stock (.xlsx)
                  </button>
                  <button
                    type="button"
                    disabled={loading || products.length === 0}
                    onClick={handleDownloadInventoryCsv}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-2 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-4 h-4" />
                    Export Current Inventory (.csv)
                  </button>
                  <label className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer">
                    <Upload className="w-4 h-4" />
                    {importingExcel ? 'Uploading Excel...' : 'Choose Excel / CSV File'}
                    <input
                      type="file"
                      accept=".xlsx,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,text/csv"
                      onChange={handleExcelFileChange}
                      disabled={importingExcel}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono bg-slate-50 dark:bg-zinc-950/60 border border-slate-200 dark:border-zinc-800 rounded-xl px-3.5 py-2.5 overflow-x-auto">
                  Required: Product_Name, SKU · Optional: Category, Brand, MRP, Retail_Price, Mechanic_Price, Purchase_Price, Current_Stock, Minimum_Stock, Status, Image_URL
                </div>

                {excelFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold ${
                      excelFeedback.type === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {excelFeedback.text}
                  </div>
                )}

                {excelErrors.length > 0 && (
                  <div className="bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 rounded-xl p-3 text-xs text-amber-900 dark:text-amber-300 space-y-1">
                    <div className="font-bold">Skipped Rows:</div>
                    {excelErrors.map((err, i) => (
                      <div key={i}>{err}</div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {showProductForm && (
              <form
                onSubmit={handleSaveProduct}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4"
              >
                <InputField label="Product Name" value={pName} onChange={setPName} required />
                <InputField label="SKU" value={pSku} onChange={setPSku} required />
                <InputField label="Category" value={pCat} onChange={setPCat} required />
                <InputField label="Brand (Optional)" value={pBrand} onChange={setPBrand} placeholder="e.g. Castrol / Honda" />
                <InputField label="MRP (₹)" type="number" value={pMrp} onChange={setPMrp} required={!editingId} />
                <InputField label="Retail Price (₹)" type="number" value={pRetail} onChange={setPRetail} required={!editingId} />
                <InputField label="Mechanic Price (₹)" type="number" value={pMech} onChange={setPMech} placeholder={editingId ? 'Leave blank to keep existing' : undefined} required={!editingId} />
                <InputField label="Purchase Price (₹)" type="number" value={pPurchase} onChange={setPPurchase} placeholder={editingId ? 'Leave blank to keep existing' : undefined} required={!editingId} />
                <InputField label="Current Stock" type="number" value={pCurrentStock} onChange={setPCurrentStock} />
                <InputField label="Minimum Stock Alert" type="number" value={pMin} onChange={setPMin} />
                <div className="sm:col-span-2 lg:col-span-4 pt-2 border-t border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row sm:items-end gap-4">
                  <ProductThumb src={pImageUrl} alt={pName || 'Product photo'} sizeClass="w-16 h-16" />
                  <div className="flex-1">
                    <InputField
                      label="Product Image URL (or upload a photo)"
                      value={pImageUrl}
                      onChange={setPImageUrl}
                      placeholder="https://... or upload photo"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="min-h-[44px] px-4 py-2 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold flex items-center gap-2 whitespace-nowrap cursor-pointer">
                      {uploadingImage ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      {uploadingImage ? 'Uploading...' : pImageUrl ? 'Change Photo' : 'Upload Photo'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        onChange={handleFormPhotoSelect}
                        disabled={uploadingImage}
                        className="hidden"
                      />
                    </label>
                    <label className="min-h-[44px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5 whitespace-nowrap cursor-pointer">
                      <Camera className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Camera
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleFormPhotoSelect}
                        disabled={uploadingImage}
                        className="hidden"
                      />
                    </label>
                    {pImageUrl && (
                      <button
                        type="button"
                        onClick={() => {
                          setPImageUrl('');
                          setProductFormFeedback(null);
                        }}
                        className="min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-600 dark:text-zinc-300 cursor-pointer"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>

                {productFormFeedback && (
                  <div
                    className={`sm:col-span-2 lg:col-span-4 p-3 rounded-xl border text-xs font-semibold ${
                      productFormFeedback.type === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {productFormFeedback.text}
                  </div>
                )}

                <div className="sm:col-span-2 lg:col-span-4 flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={resetProductForm}
                    className="min-h-[44px] px-4 py-2 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingProduct || uploadingImage}
                    className="min-h-[44px] px-5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {savingProduct && <Loader2 className="w-4 h-4 animate-spin" />}
                    {savingProduct ? 'Saving...' : editingId ? 'Save Changes' : 'Create Product'}
                  </button>
                </div>
              </form>
            )}

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row flex-1 gap-2.5">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={productQuery}
                      onChange={(e) => setProductQuery(e.target.value)}
                      placeholder="Filter by product name, SKU / ID, or category..."
                      className="w-full min-h-[44px] pl-10 pr-10 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                    {productQuery && (
                      <button
                        type="button"
                        onClick={() => setProductQuery('')}
                        aria-label="Clear product search"
                        className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  <select
                    aria-label="Filter by category"
                    value={productCategoryFilter}
                    onChange={(e) => setProductCategoryFilter(e.target.value)}
                    className="min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold sm:w-52 focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  >
                    <option value="ALL">All Categories ({products.length})</option>
                    {categoryBreakdown.map((c) => (
                      <option key={c.name} value={c.name}>
                        {c.name} ({c.count})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-wrap items-center justify-between lg:justify-end gap-2">
                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { key: 'ALL', label: `All (${products.length})` },
                        { key: 'NO_PHOTO', label: `Missing Photo (${missingPhotoCount})` },
                        { key: 'HAS_PHOTO', label: `With Photo (${withPhotoCount})` },
                      ] as const
                    ).map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setProductPhotoFilter(item.key)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                          productPhotoFilter === item.key
                            ? 'bg-emerald-700 text-white'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                        }`}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400 whitespace-nowrap shrink-0 pl-1 flex items-center gap-2">
                    {productsLoading && <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />}
                    <span>
                      {filteredProducts.length === 0
                        ? 'Showing 0'
                        : `Showing ${(safeProductsPage - 1) * productsPageSize + 1}–${Math.min(
                            safeProductsPage * productsPageSize,
                            filteredProducts.length
                          )} of ${filteredProducts.length}`}
                    </span>
                  </div>
                </div>
              </div>

              {/* Bulk Selection & Category Update Toolbar (Unlimited Product Selection) */}
              <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 text-xs font-bold font-mono tabular-nums">
                    {selectedProductIds.size} selected
                  </span>
                  <button
                    type="button"
                    disabled={filteredProducts.length === 0}
                    onClick={selectAllFilteredProducts}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold cursor-pointer"
                  >
                    Select Filtered ({filteredProducts.length})
                  </button>
                  <button
                    type="button"
                    disabled={products.length === 0}
                    onClick={selectAllProducts}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold cursor-pointer"
                  >
                    Select All ({products.length})
                  </button>
                  {selectedProductIds.size > 0 && (
                    <button
                      type="button"
                      onClick={clearProductSelection}
                      className="min-h-[36px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold cursor-pointer"
                    >
                      Clear Selection
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-slate-600 dark:text-zinc-300 whitespace-nowrap">
                    Destination Category:
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      aria-label="Select preset destination category"
                      value={
                        destinationCategoryOptions.some(
                          (o) => o.toLowerCase() === bulkTargetCategory.trim().toLowerCase()
                        )
                          ? destinationCategoryOptions.find(
                              (o) => o.toLowerCase() === bulkTargetCategory.trim().toLowerCase()
                            )
                          : '__CUSTOM__'
                      }
                      onChange={(e) => {
                        if (e.target.value !== '__CUSTOM__') {
                          setBulkTargetCategory(e.target.value);
                        }
                      }}
                      className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                    >
                      {destinationCategoryOptions.map((opt) => (
                        <option key={opt} value={opt}>
                          {opt}
                        </option>
                      ))}
                      <option value="__CUSTOM__">Custom...</option>
                    </select>
                    <input
                      type="text"
                      aria-label="Editable destination category"
                      value={bulkTargetCategory}
                      onChange={(e) => setBulkTargetCategory(e.target.value)}
                      placeholder="Type destination category..."
                      className="min-h-[38px] w-44 px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={selectedProductIds.size === 0 || !bulkTargetCategory.trim()}
                    onClick={openBulkCategoryModal}
                    className="min-h-[38px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    Bulk Update Category ({selectedProductIds.size})
                  </button>
                </div>
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                  <tr>
                    <th className="py-3.5 pl-4 pr-2 w-10">
                      <input
                        type="checkbox"
                        aria-label="Select all filtered products"
                        checked={allFilteredSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someFilteredSelected;
                        }}
                        onChange={() => {
                          if (allFilteredSelected) deselectAllFilteredProducts();
                          else selectAllFilteredProducts();
                        }}
                        className="w-4 h-4 rounded accent-emerald-700 cursor-pointer"
                      />
                    </th>
                    <th className="py-3.5 px-4 font-semibold">Part / SKU</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Purchase</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Mechanic</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Retail</th>
                    <th className="py-3.5 px-4 font-semibold text-right">MRP</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Stock</th>
                    <th className="py-3.5 px-4 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {productsLoading && products.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-zinc-400">
                        <div className="inline-flex items-center gap-2 font-semibold text-xs">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-700" />
                          Loading spare parts catalog...
                        </div>
                      </td>
                    </tr>
                  ) : filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-10 px-4 text-center text-slate-500 dark:text-zinc-400 space-y-2">
                        <div>
                          {productsError
                            ? 'Unable to load products from Google Sheets.'
                            : products.length === 0
                              ? 'No products returned by Google Sheets.'
                              : productQuery.trim() || productCategoryFilter !== 'ALL'
                                ? 'No spare parts match the active category/search filters.'
                                : 'No spare parts match this photo filter.'}
                        </div>
                        {(productQuery || productCategoryFilter !== 'ALL' || productPhotoFilter !== 'ALL') && (
                          <button
                            type="button"
                            onClick={() => {
                              setProductQuery('');
                              setProductCategoryFilter('ALL');
                              setProductPhotoFilter('ALL');
                            }}
                            className="min-h-[36px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer"
                          >
                            Reset Filters
                          </button>
                        )}
                      </td>
                    </tr>
                  ) : (
                    paginatedProducts.map((p) => {
                      const isRowUploading = uploadingRowProductId === p.Product_ID;
                      const hasPhoto = Boolean(p.Image_URL && p.Image_URL.trim());
                      const isSelected = selectedProductIds.has(p.Product_ID);
                      return (
                        <tr
                          key={p.Product_ID}
                          className={`hover:bg-slate-50 dark:hover:bg-zinc-800/50 ${
                            isSelected ? 'bg-emerald-50/60 dark:bg-emerald-950/20' : ''
                          }`}
                        >
                          <td className="py-3 pl-4 pr-2">
                            <input
                              type="checkbox"
                              aria-label={`Select ${p.Product_Name}`}
                              checked={isSelected}
                              onChange={() => toggleProductSelection(p.Product_ID)}
                              className="w-4 h-4 rounded accent-emerald-700 cursor-pointer"
                            />
                          </td>
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-3">
                              {hasPhoto ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPreviewPhoto({
                                      url: p.Image_URL!,
                                      title: p.Product_Name,
                                      sku: p.SKU,
                                    })
                                  }
                                  title="View product photo"
                                  className="shrink-0 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
                                >
                                  <ProductThumb src={p.Image_URL} alt={p.Product_Name} sizeClass="w-11 h-11" />
                                </button>
                              ) : (
                                <ProductThumb src={p.Image_URL} alt={p.Product_Name} sizeClass="w-11 h-11" />
                              )}
                              <div>
                                <div className="font-bold text-sm text-slate-900 dark:text-white">{p.Product_Name}</div>
                                <div className="font-mono text-slate-500 dark:text-zinc-400">
                                  {p.SKU} · {p.Category}
                                  {p.Brand ? ` · ${p.Brand}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold">
                            {p.Purchase_Price > 0 ? (
                              <span>₹{p.Purchase_Price.toFixed(2)}</span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 text-xs">Not Set</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold">
                            {p.Mechanic_Price > 0 ? (
                              <span className="text-emerald-700 dark:text-emerald-400">
                                ₹{p.Mechanic_Price.toFixed(2)}
                              </span>
                            ) : (
                              <span className="text-amber-600 dark:text-amber-400 text-xs">Not Set</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono">₹{p.Retail_Price.toFixed(2)}</td>
                          <td className="py-3 px-4 text-right font-mono text-slate-600 dark:text-zinc-300">
                            ₹{p.MRP.toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-bold">
                            <span
                              className={
                                p.Current_Stock <= p.Minimum_Stock
                                  ? 'text-red-600 dark:text-red-400'
                                  : 'text-slate-900 dark:text-white'
                              }
                            >
                              {p.Current_Stock}
                            </span>
                            <span className="text-slate-400 font-normal"> / {p.Minimum_Stock}</span>
                          </td>
                          <td className="py-3 px-4 text-right">
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={Boolean(uploadingRowProductId)}
                                onClick={() =>
                                  openPhotoUploadModal({
                                    productId: p.Product_ID,
                                    productName: p.Product_Name,
                                    sku: p.SKU,
                                    currentImageUrl: p.Image_URL || '',
                                    updateSheet: true,
                                  })
                                }
                                title={hasPhoto ? `Change photo for ${p.Product_Name}` : `Upload photo for ${p.Product_Name}`}
                                aria-label={hasPhoto ? `Change photo for ${p.Product_Name}` : `Upload photo for ${p.Product_Name}`}
                                className={`min-h-[36px] px-2.5 inline-flex items-center gap-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                                  hasPhoto
                                    ? 'border-slate-200 dark:border-zinc-700 text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
                                    : 'border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                                } ${isRowUploading ? 'opacity-60 pointer-events-none' : ''}`}
                              >
                                {isRowUploading ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Camera className="w-3.5 h-3.5" />
                                )}
                                <span className="hidden sm:inline whitespace-nowrap">
                                  {isRowUploading ? 'Uploading...' : hasPhoto ? 'Change Photo' : 'Upload Photo'}
                                </span>
                              </button>
                              <button
                                type="button"
                                onClick={() => startEditProduct(p)}
                                aria-label="Edit product"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg hover:bg-slate-200 dark:hover:bg-zinc-700 cursor-pointer"
                              >
                                <Edit3 className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteProduct(p.Product_ID)}
                                aria-label="Delete product"
                                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredProducts.length > 0 && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-3 text-slate-600 dark:text-zinc-300 font-medium">
                  <span>
                    Showing {(safeProductsPage - 1) * productsPageSize + 1}–
                    {Math.min(safeProductsPage * productsPageSize, filteredProducts.length)} of{' '}
                    {filteredProducts.length} spare parts
                  </span>
                  <select
                    aria-label="Products per page"
                    value={productsPageSize}
                    onChange={(e) => setProductsPageSize(Number(e.target.value) as 25 | 50 | 100)}
                    className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                  >
                    <option value={25}>25 / page</option>
                    <option value={50}>50 / page</option>
                    <option value={100}>100 / page</option>
                  </select>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safeProductsPage <= 1}
                    onClick={() => setProductsPage((p) => Math.max(1, p - 1))}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 font-semibold cursor-pointer"
                  >
                    Previous
                  </button>
                  <span className="font-mono font-semibold text-slate-700 dark:text-zinc-200 px-2">
                    Page {safeProductsPage} / {productsTotalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safeProductsPage >= productsTotalPages}
                    onClick={() => setProductsPage((p) => Math.min(productsTotalPages, p + 1))}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 font-semibold cursor-pointer"
                  >
                    Next
                  </button>
                </div>
              </div>
            )}

            {bulkModalOpen && (
              <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-4xl w-full max-h-[90vh] flex flex-col overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
                    <div>
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        Bulk Category Update → &ldquo;{bulkTargetCategory.trim()}&rdquo;
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                        {bulkResults.length > 0
                          ? `Verified results for ${bulkResults.length} product(s)`
                          : `Review all ${selectedProductsList.length} selected product(s) before confirming`}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={bulkRunning}
                      onClick={() => setBulkModalOpen(false)}
                      aria-label="Close bulk category modal"
                      className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="p-5 overflow-y-auto space-y-4 flex-1">
                    {!bulkCompleted && !bulkRunning && bulkResults.length === 0 && (
                      <>
                        {/* Complete Preview of EVERY Selected Product (No 10-item cap) */}
                        <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                          <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between text-xs font-bold">
                            <span>Complete Preview ({selectedProductsList.length} selected products)</span>
                            <span className="text-emerald-700 dark:text-emerald-400">
                              Prices, stock &amp; images stay preserved
                            </span>
                          </div>
                          <div className="max-h-64 overflow-y-auto">
                            <table className="w-full text-left text-xs">
                              <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                                <tr>
                                  <th className="py-2 px-3 font-semibold w-12">#</th>
                                  <th className="py-2 px-3 font-semibold">Product</th>
                                  <th className="py-2 px-3 font-semibold">SKU</th>
                                  <th className="py-2 px-3 font-semibold">Current → New Category</th>
                                  <th className="py-2 px-3 font-semibold text-right">Stock</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                                {selectedProductsList.map((item, idx) => (
                                  <tr key={item.Product_ID}>
                                    <td className="py-2 px-3 font-mono text-slate-400">{idx + 1}</td>
                                    <td className="py-2 px-3 font-semibold">
                                      <div>{item.Product_Name}</div>
                                    </td>
                                    <td className="py-2 px-3 font-mono">{item.SKU}</td>
                                    <td className="py-2 px-3">
                                      <span className="text-slate-500 line-through mr-1.5">{item.Category}</span>
                                      <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                        {bulkTargetCategory.trim()}
                                      </span>
                                    </td>
                                    <td className="py-2 px-3 text-right font-mono">{item.Current_Stock}</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        </div>

                        {/* Sync Targets */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/60 dark:bg-emerald-950/20">
                            <div className="font-bold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                              <CheckCircle2 className="w-4 h-4" />
                              KMS App Inventory
                            </div>
                            <p className="text-[11px] text-slate-600 dark:text-zinc-400 mt-1">
                              Always updates and read-back verifies all {selectedProductsList.length} product(s).
                            </p>
                          </div>

                          <label className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 cursor-pointer flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={bulkSyncGoogleSheets}
                              onChange={(e) => setBulkSyncGoogleSheets(e.target.checked)}
                              className="w-4 h-4 mt-0.5 rounded accent-emerald-700"
                            />
                            <div>
                              <div className="font-bold">Google Sheets</div>
                              <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                                {appsScriptUrl.trim()
                                  ? 'Updates only Category cell on matching rows (requires Code.gs auth).'
                                  : 'No Apps Script URL configured yet.'}
                              </p>
                            </div>
                          </label>
                        </div>

                        {bulkSyncGoogleSheets && (
                          <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/50 grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <InputField
                              label="Google Sheet Owner Username"
                              value={sheetUsername}
                              onChange={setSheetUsername}
                              placeholder="Owner username in USERS tab"
                              required
                            />
                            <InputField
                              label="Google Sheet Owner Password"
                              type="password"
                              value={sheetPassword}
                              onChange={setSheetPassword}
                              placeholder="Owner password"
                              required
                            />
                          </div>
                        )}

                        <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={bulkConfirmChecked}
                            onChange={(e) => setBulkConfirmChecked(e.target.checked)}
                            className="w-4 h-4 mt-0.5 rounded accent-emerald-700"
                          />
                          <span>
                            I confirm updating ONLY the category of all {selectedProductsList.length} selected
                            product(s) to &ldquo;{bulkTargetCategory.trim()}&rdquo; while preserving prices,
                            stock, and images.
                          </span>
                        </label>
                      </>
                    )}

                    {(bulkRunning || bulkResults.length > 0) && (
                      <div className="space-y-4">
                        <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/50 space-y-2">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="flex items-center gap-2">
                              {bulkRunning ? (
                                <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400" />
                              ) : (
                                <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                              )}
                              {bulkRunning
                                ? `Processing Batch ${bulkBatchProgress.currentBatch} of ${bulkBatchProgress.totalBatches} (${bulkBatchProgress.processed} / ${bulkBatchProgress.total})...`
                                : `Processed ${bulkBatchProgress.processed} of ${bulkBatchProgress.total} product(s)`}
                            </span>
                            <span className="font-mono text-emerald-700 dark:text-emerald-400">
                              {bulkBatchProgress.total > 0
                                ? Math.round((bulkBatchProgress.processed / bulkBatchProgress.total) * 100)
                                : 0}
                              %
                            </span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                            <svg className="w-full h-full block" preserveAspectRatio="none">
                              <rect
                                x="0"
                                y="0"
                                width={`${
                                  bulkBatchProgress.total > 0
                                    ? Math.round((bulkBatchProgress.processed / bulkBatchProgress.total) * 100)
                                    : 0
                                }%`}
                                height="100%"
                                className="fill-emerald-700 dark:fill-emerald-500 transition-all duration-200"
                              />
                            </svg>
                          </div>
                        </div>

                        {bulkFatalError && (
                          <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-700 dark:text-red-300">
                            {bulkFatalError}
                          </div>
                        )}

                        {/* Separate Verified Results Summary per System */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          {(
                            [
                              { label: 'KMS App', stats: bulkSummaryStats.kms },
                              { label: 'Google Sheets', stats: bulkSummaryStats.googleSheets },
                            ] as const
                          ).map((ch) => (
                            <div
                              key={ch.label}
                              className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 space-y-1.5"
                            >
                              <div className="font-bold text-slate-900 dark:text-white">{ch.label}</div>
                              <div className="flex items-center gap-3 font-mono text-[11px]">
                                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                  Success: {ch.stats.success}
                                </span>
                                <span className="text-red-600 dark:text-red-400 font-bold">
                                  Failed: {ch.stats.failed}
                                </span>
                                <span className="text-slate-500 dark:text-zinc-400">
                                  Pending: {ch.stats.pending}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        {/* Per-Product Results Table */}
                        <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden max-h-64 overflow-y-auto">
                          <table className="w-full text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                              <tr>
                                <th className="py-2 px-3 font-semibold">SKU / Product</th>
                                <th className="py-2 px-3 font-semibold">KMS App</th>
                                <th className="py-2 px-3 font-semibold">Google Sheets</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                              {bulkResults.map((r) => (
                                <tr key={r.productId}>
                                  <td className="py-2 px-3">
                                    <div className="font-bold">{r.productName}</div>
                                    <div className="font-mono text-[11px] text-slate-500">{r.sku}</div>
                                  </td>
                                  {([r.kms, r.googleSheets] as const).map((col, idx) => (
                                    <td key={idx} className="py-2 px-3 align-top">
                                      <div
                                        className={`font-bold uppercase text-[11px] ${
                                          col.status === 'success'
                                            ? 'text-emerald-700 dark:text-emerald-400'
                                            : col.status === 'failed'
                                              ? 'text-red-600 dark:text-red-400'
                                              : 'text-slate-500 dark:text-zinc-400'
                                        }`}
                                      >
                                        {col.status}
                                      </div>
                                      {col.message && (
                                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 leading-snug">
                                          {col.message}
                                        </div>
                                      )}
                                    </td>
                                  ))}
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-end gap-2.5 bg-slate-50 dark:bg-zinc-950">
                    {!bulkRunning && bulkResults.length === 0 ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setBulkModalOpen(false)}
                          className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={!bulkConfirmChecked || selectedProductsList.length === 0 || !bulkTargetCategory.trim()}
                          onClick={() =>
                            executeBulkCategoryBatches(
                              selectedProductsList,
                              bulkTargetCategory.trim(),
                              {
                                kms: true,
                                googleSheets: bulkSyncGoogleSheets,
                              },
                              false
                            )
                          }
                          className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                        >
                          Confirm &amp; Update {selectedProductsList.length} Products
                        </button>
                      </>
                    ) : (
                      <>
                        {!bulkRunning &&
                          (bulkSummaryStats.kms.failed > 0 ||
                            (bulkSyncGoogleSheets && bulkSummaryStats.googleSheets.failed > 0)) && (
                            <button
                              type="button"
                              onClick={handleRetryFailedBulkUpdates}
                              className="min-h-[40px] px-4 rounded-xl border border-amber-600 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <RefreshCw className="w-3.5 h-3.5" />
                              Retry Failed Updates
                            </button>
                          )}
                        <button
                          type="button"
                          disabled={bulkRunning}
                          onClick={() => setBulkModalOpen(false)}
                          className="min-h-[40px] px-5 rounded-xl bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                        >
                          Done
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            )}

            {photoModalTarget && (
              <div
                onClick={closePhotoUploadModal}
                className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-5 space-y-4 max-h-[92vh] overflow-y-auto"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                        {photoModalTarget.currentImageUrl ? 'Change Product Photo' : 'Upload Product Photo'}
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-zinc-300 truncate mt-0.5">
                        {photoModalTarget.productName} · <span className="font-mono">{photoModalTarget.sku}</span>
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 mt-0.5">
                        Google Drive: KMS_PRODUCT_IMAGES/{photoModalTarget.productId.replace(/[^a-zA-Z0-9_-]/g, '_')}.
                        {photoPreviewData?.ext || 'jpg'}
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={
                        photoUploadStage === 'uploading' ||
                        photoUploadStage === 'saving' ||
                        photoUploadStage === 'compressing'
                      }
                      onClick={closePhotoUploadModal}
                      aria-label="Close photo upload modal"
                      className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* Camera Capture & File/Gallery Pickers (JPG, JPEG, PNG, WEBP) */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label
                      className={`min-h-[44px] px-4 py-2.5 rounded-xl border border-emerald-700 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                        photoUploadStage === 'uploading' || photoUploadStage === 'saving'
                          ? 'opacity-50 pointer-events-none'
                          : ''
                      }`}
                    >
                      <Camera className="w-4 h-4" />
                      Take Camera Photo
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        disabled={photoUploadStage === 'uploading' || photoUploadStage === 'saving'}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleSelectPhotoForModal(f);
                        }}
                        className="hidden"
                      />
                    </label>
                    <label
                      className={`min-h-[44px] px-4 py-2.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-slate-800 dark:text-zinc-200 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer ${
                        photoUploadStage === 'uploading' || photoUploadStage === 'saving'
                          ? 'opacity-50 pointer-events-none'
                          : ''
                      }`}
                    >
                      <Upload className="w-4 h-4" />
                      {photoPreviewData ? 'Choose Another File' : 'Select JPG / PNG / WEBP'}
                      <input
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        disabled={photoUploadStage === 'uploading' || photoUploadStage === 'saving'}
                        onChange={(e) => {
                          const f = e.target.files?.[0];
                          e.target.value = '';
                          if (f) void handleSelectPhotoForModal(f);
                        }}
                        className="hidden"
                      />
                    </label>
                  </div>

                  {/* Image Preview Before Saving */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    {photoModalTarget.currentImageUrl && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                          Current Product Photo
                        </div>
                        <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white overflow-hidden aspect-square flex items-center justify-center p-2">
                          <ProductThumb
                            src={photoModalTarget.currentImageUrl}
                            alt={photoModalTarget.productName}
                            sizeClass="w-full h-full"
                            fit="contain"
                          />
                        </div>
                      </div>
                    )}

                    <div className={`space-y-1.5 ${photoModalTarget.currentImageUrl ? '' : 'sm:col-span-2'}`}>
                      <div className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2">
                        <span>Preview Before Saving</span>
                        {photoPreviewData && (
                          <span className="font-mono text-[10px] text-slate-500 dark:text-zinc-400">
                            {photoPreviewData.width}×{photoPreviewData.height} ·{' '}
                            {Math.max(1, Math.round(photoPreviewData.compressedBytes / 1024))} KB
                          </span>
                        )}
                      </div>
                      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 overflow-hidden aspect-square max-h-64 w-full flex items-center justify-center p-2">
                        {photoUploadStage === 'compressing' ? (
                          <div className="flex flex-col items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                            <Loader2 className="w-6 h-6 animate-spin text-emerald-700" />
                            Optimizing image for fast upload...
                          </div>
                        ) : photoPreviewData ? (
                          <img
                            src={photoPreviewData.dataUrl}
                            alt={`Preview for ${photoModalTarget.productName}`}
                            className="w-full h-full object-contain"
                          />
                        ) : (
                          <div className="text-center px-4 space-y-1.5 text-slate-500 dark:text-zinc-400">
                            <Camera className="w-7 h-7 mx-auto opacity-60" />
                            <div className="text-xs font-medium">
                              Capture or select a JPG, PNG, or WEBP photo to preview before saving.
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Upload Progress Bar */}
                  {(photoUploadStage === 'compressing' ||
                    photoUploadStage === 'uploading' ||
                    photoUploadStage === 'saving' ||
                    photoUploadStage === 'success') && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between text-[11px] font-semibold">
                        <span className="text-slate-700 dark:text-zinc-300">
                          {photoUploadStage === 'compressing'
                            ? 'Compressing image...'
                            : photoUploadStage === 'uploading'
                              ? 'Uploading photo...'
                              : photoUploadStage === 'saving'
                                ? 'Saving permanently in Google Drive (KMS_PRODUCT_IMAGES) & updating PRODUCTS sheet...'
                                : 'Upload Complete'}
                        </span>
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {photoUploadProgress}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-700 transition-all duration-200"
                          style={{ width: `${Math.min(100, Math.max(0, photoUploadProgress))}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {photoUploadFeedback && (
                    <div
                      className={`p-3 rounded-xl border text-xs font-semibold space-y-2 ${
                        photoUploadFeedback.type === 'ok'
                          ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                          : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                      }`}
                    >
                      <div>{photoUploadFeedback.text}</div>
                      {photoUploadFeedback.sheetsAuthRequired && (
                        <button
                          type="button"
                          onClick={() => {
                            setPhotoModalTarget(null);
                            setTab('users');
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-red-700 hover:bg-red-800 text-white text-xs font-bold cursor-pointer"
                        >
                          Authenticate Google Sheet Owner →
                        </button>
                      )}
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-1 border-t border-slate-100 dark:border-zinc-800">
                    <button
                      type="button"
                      disabled={
                        photoUploadStage === 'uploading' ||
                        photoUploadStage === 'saving' ||
                        photoUploadStage === 'compressing'
                      }
                      onClick={closePhotoUploadModal}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-semibold cursor-pointer"
                    >
                      {photoUploadStage === 'success' ? 'Done' : 'Cancel'}
                    </button>
                    <button
                      type="button"
                      disabled={
                        !photoPreviewData ||
                        photoUploadStage === 'compressing' ||
                        photoUploadStage === 'uploading' ||
                        photoUploadStage === 'saving' ||
                        photoUploadStage === 'success'
                      }
                      onClick={() => void handleConfirmPhotoModalUpload()}
                      className="min-h-[42px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      {photoUploadStage === 'uploading' || photoUploadStage === 'saving' ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-4 h-4" />
                      )}
                      {photoUploadStage === 'uploading' || photoUploadStage === 'saving'
                        ? 'Saving Photo...'
                        : photoUploadStage === 'success'
                          ? 'Saved Permanently'
                          : 'Save & Upload Photo'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {previewPhoto && (
              <div
                onClick={() => setPreviewPhoto(null)}
                className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-bold text-sm text-slate-900 dark:text-white truncate">
                        {previewPhoto.title}
                      </div>
                      <div className="text-xs font-mono text-slate-500 dark:text-zinc-400">
                        {previewPhoto.sku}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPreviewPhoto(null)}
                      aria-label="Close photo preview"
                      className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white overflow-hidden aspect-square flex items-center justify-center">
                    <ProductThumb
                      src={previewPhoto.url}
                      alt={previewPhoto.title}
                      sizeClass="w-full h-full"
                      fit="contain"
                    />
                  </div>
                </div>
              </div>
            )}

            {confirmRemoveAllProducts && (
              <div
                onClick={() => !removingAllProducts && setConfirmRemoveAllProducts(false)}
                className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-5 space-y-4"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-10 h-10 rounded-xl bg-red-50 dark:bg-red-950/40 text-red-600 dark:text-red-400 flex items-center justify-center shrink-0">
                      <AlertTriangle className="w-5 h-5" />
                    </div>
                    <div className="space-y-1">
                      <h3 className="text-base font-bold text-slate-900 dark:text-white">
                        Remove All Products?
                      </h3>
                      <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                        This will remove all <span className="font-bold">{products.length}</span> spare part{products.length === 1 ? '' : 's'} from your app inventory catalog. Past sales invoices and purchase records remain safe.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      disabled={removingAllProducts}
                      onClick={() => setConfirmRemoveAllProducts(false)}
                      className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={removingAllProducts}
                      onClick={handleDeleteAllProducts}
                      className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                    >
                      {removingAllProducts && <Loader2 className="w-4 h-4 animate-spin" />}
                      {removingAllProducts ? 'Removing...' : `Remove All (${products.length})`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* 2B. BATTERY SERIAL NUMBERS & WARRANTY REGISTER TAB */}
        {tab === 'batteries' && (
          <BatterySerialsPanel
            authHeaders={authHeaders}
            onUnauthorized={onLogout}
            onJumpToPurchase={(pid) => {
              const found = products.find((p) => p.Product_ID === pid);
              setPurProductId(pid);
              if (found) {
                setPurPrice(String(found.Purchase_Price));
                setPurBrand(found.Brand || found.Product_Name.split(/\s+/)[0] || '');
              }
              setTab('purchases');
            }}
          />
        )}

        {/* 2B-2. CUSTOMER ENQUIRIES & LEADS TAB */}
        {tab === 'enquiries' && (
          <OwnerEnquiriesPanel
            authHeaders={authHeaders}
            onUnauthorized={onLogout}
            onBanner={setBanner}
            onEnquiriesChange={(list) =>
              setNewEnquiriesCount(list.filter((e) => e.Status === 'NEW').length)
            }
          />
        )}

        {/* 2C. WEBSITE VISITOR ANALYTICS, EMAIL LEADS & CUSTOMER ENQUIRIES TAB */}
        {tab === 'analytics' && (
          <VisitorAnalyticsPanel
            authHeaders={authHeaders}
            onUnauthorized={onLogout}
          />
        )}

        {/* 2D. AUTOMATIC PRICING & GOOGLE SHEETS SYNCHRONIZATION */}
        {tab === 'pricing' && (
          <AutomaticPricingPanel
            authHeaders={authHeaders}
            products={products}
            onRefreshParentProducts={() => loadAll()}
            onLogout={onLogout}
          />
        )}

        {/* 2E. MECHANIC LOYALTY & REWARDS */}
        {tab === 'loyalty' && (
          <OwnerLoyaltyPanel
            authHeaders={authHeaders}
            onLogout={onLogout}
          />
        )}

        {/* 2F. OWNER CONTROLLED HOME PAGE SPECIAL OFFERS */}
        {tab === 'home-offers' && (
          <OwnerHomeOffersPanel
            authHeaders={authHeaders}
            onBanner={setBanner}
            onUnauthorized={onLogout}
          />
        )}

        {/* 2G. CUSTOMERS & REGISTRATION ALERTS */}
        {tab === 'customers' && (
          <OwnerCustomersPanel
            authHeaders={authHeaders}
            onBanner={setBanner}
            onUnauthorized={onLogout}
            selectedCustomerId={selectedCustomerId}
            onSelectCustomerId={setSelectedCustomerId}
            notificationsData={ownerNotificationsData}
            onRefreshNotifications={refreshNotificationsOnly}
          />
        )}

        {/* 3. PURCHASES TAB */}
        {tab === 'purchases' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleRecordPurchase}
              className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4 h-fit"
            >
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold">Record Purchase Entry (+Stock)</h2>
                {isPurchaseBattery && (
                  <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                    <BatteryCharging className="w-3.5 h-3.5" />
                    Battery Serial Mode
                  </span>
                )}
              </div>
              <div className="flex gap-2 p-1 rounded-xl bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                <button
                  type="button"
                  onClick={() => {
                    setPurMode('existing');
                    setPurManualPriceOverride(false);
                    setPurApprovePriceUpdate(false);
                  }}
                  className={`flex-1 min-h-[34px] rounded-lg text-xs font-bold cursor-pointer ${
                    purMode === 'existing'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  Existing Product
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPurMode('new');
                    setPurManualPriceOverride(false);
                    setPurApprovePriceUpdate(false);
                  }}
                  className={`flex-1 min-h-[34px] rounded-lg text-xs font-bold cursor-pointer ${
                    purMode === 'new'
                      ? 'bg-white dark:bg-zinc-800 text-emerald-700 dark:text-emerald-400 shadow-sm'
                      : 'text-slate-500'
                  }`}
                >
                  + New Product
                </button>
              </div>

              {purMode === 'existing' ? (
                <div className="space-y-2">
                  <label className="block text-xs font-semibold">Spare Part (Search by Product ID, SKU, or Name)</label>
                  <input
                    type="text"
                    value={purProductSearch}
                    onChange={(e) => setPurProductSearch(e.target.value)}
                    placeholder="Search SKU or Product ID..."
                    className="w-full min-h-[36px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <select
                    value={purProductId}
                    onChange={(e) => {
                      const pid = e.target.value;
                      setPurProductId(pid);
                      const found = products.find((p) => p.Product_ID === pid);
                      if (found) {
                        setPurPrice(String(found.Purchase_Price));
                        setPurBrand(found.Brand || found.Product_Name.split(/\s+/)[0] || '');
                        setPurManualPriceOverride(false);
                        setPurApprovePriceUpdate(false);
                      }
                      setPurSerialNumbers([]);
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
                  >
                    {purFilteredProducts.slice(0, 200).map((p) => (
                      <option key={p.Product_ID} value={p.Product_ID}>
                        {p.Product_Name} · {p.SKU} (Stock: {p.Current_Stock})
                      </option>
                    ))}
                  </select>
                </div>
              ) : (
                <div className="space-y-3">
                  <InputField label="Product Name" value={purNewName} onChange={setPurNewName} required placeholder="e.g. Amaron Pro Bike Battery" />
                  <div className="grid grid-cols-2 gap-3">
                    <InputField label="SKU" value={purNewSku} onChange={setPurNewSku} required placeholder="e.g. AMR-4LB" />
                    <InputField label="Category" value={purNewCategory} onChange={setPurNewCategory} placeholder="e.g. Battery" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <InputField label="Brand" value={purBrand} onChange={setPurBrand} placeholder="e.g. Amaron" />
                    <InputField label="MRP (₹)" type="number" value={purNewMrp} onChange={setPurNewMrp} required />
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <InputField label="Quantity Purchased" type="number" value={purQty} onChange={setPurQty} required />
                <InputField
                  label="Purchase Rate / Unit (₹)"
                  type="number"
                  value={purPrice}
                  onChange={(v) => {
                    setPurPrice(v);
                    setPurManualPriceOverride(false);
                  }}
                  required
                />
              </div>

              {/* Automatic Pricing & MRP Validation Card */}
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-extrabold flex items-center gap-1.5 text-slate-800 dark:text-zinc-100">
                    <Calculator className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                    Automatic Pricing ({purEffectiveMargins.source}: {purEffectiveMargins.retailMarginPct}% / {purEffectiveMargins.mechanicMarginPct}%)
                  </div>
                  <span className="text-[11px] font-mono font-bold text-slate-600 dark:text-zinc-300">
                    MRP: {purCurrentMrp > 0 ? `₹${purCurrentMrp.toFixed(2)}` : 'Missing'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      Retail Price (₹) {purManualPriceOverride ? '· Manual' : '· Auto'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={purRetailPrice}
                      onChange={(e) => {
                        setPurRetailPrice(e.target.value);
                        setPurManualPriceOverride(true);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">
                      Mechanic Price (₹) {purManualPriceOverride ? '· Manual' : '· Auto'}
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={purMechanicPrice}
                      onChange={(e) => {
                        setPurMechanicPrice(e.target.value);
                        setPurManualPriceOverride(true);
                      }}
                      className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                  </div>
                </div>

                {purValidationWarnings.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] font-bold text-red-700 dark:text-red-300 space-y-0.5">
                    {purValidationWarnings.map((w, i) => (
                      <div key={i} className="flex items-center gap-1.5">
                        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                        {w}
                      </div>
                    ))}
                  </div>
                )}

                <div className="text-[11px] text-slate-600 dark:text-zinc-400 font-mono">
                  Total Purchase: ₹{((Number(purQty) || 0) * (Number(purPrice) || 0)).toFixed(2)}
                  {purMode === 'existing' && selectedPurchaseProduct && (
                    <span> · Current Retail: ₹{selectedPurchaseProduct.Retail_Price.toFixed(2)} · Current Mech: ₹{selectedPurchaseProduct.Mechanic_Price.toFixed(2)}</span>
                  )}
                </div>

                <label className="flex items-start gap-2 text-[11px] font-semibold text-slate-700 dark:text-zinc-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={purApprovePriceUpdate}
                    disabled={purValidationWarnings.length > 0}
                    onChange={(e) => setPurApprovePriceUpdate(e.target.checked)}
                    className="mt-0.5 w-4 h-4 accent-emerald-700 disabled:cursor-not-allowed"
                  />
                  <span>
                    Approve updating Retail_Price &amp; Mechanic_Price in Google Sheets (MRP is preserved and never overwritten).
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <InputField label="Supplier Name" value={purSupplier} onChange={setPurSupplier} placeholder="e.g. Sri Balaji Auto" />
                <InputField label="Supplier Invoice No" value={purInvoice} onChange={setPurInvoice} placeholder="e.g. INV-2026-01" />
              </div>

              {isPurchaseBattery && (
                <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-bold text-emerald-900 dark:text-emerald-200">
                      Battery Serial Tracking ({purchaseSerialDiagnostics.filledCount}/{purSerialNumbers.length} entered)
                    </div>
                    <button
                      type="button"
                      onClick={() => setPurScannerTargetIdx(-1)}
                      className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <ScanLine className="w-3.5 h-3.5" />
                      Scan Barcode / QR
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-1">
                      <label className="block text-[11px] font-semibold mb-1">Brand</label>
                      <input
                        type="text"
                        value={purBrand}
                        onChange={(e) => setPurBrand(e.target.value)}
                        placeholder="e.g. Amaron"
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                      />
                    </div>
                    <div className="col-span-1">
                      <label className="block text-[11px] font-semibold mb-1">Purchase Date</label>
                      <input
                        type="date"
                        value={purDate}
                        onChange={(e) => setPurDate(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono"
                      />
                    </div>
                    <div className="col-span-1">
                      <label className="block text-[11px] font-semibold mb-1">Warranty</label>
                      <select
                        value={purWarrantyMonths}
                        onChange={(e) => setPurWarrantyMonths(e.target.value)}
                        className="w-full min-h-[38px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs"
                      >
                        <option value="0">None</option>
                        <option value="12">12 Mo</option>
                        <option value="18">18 Mo</option>
                        <option value="24">24 Mo</option>
                        <option value="30">30 Mo</option>
                        <option value="36">36 Mo</option>
                        <option value="48">48 Mo</option>
                      </select>
                    </div>
                  </div>

                  {/* Quick Paste / Multi-line Barcode Gun Box */}
                  <div className="space-y-1.5">
                    <label className="block text-[11px] font-semibold text-slate-700 dark:text-zinc-300">
                      Paste or Batch-Scan Serials (comma or newline separated)
                    </label>
                    <div className="flex gap-2">
                      <textarea
                        rows={2}
                        value={purBatchPasteText}
                        onChange={(e) => setPurBatchPasteText(e.target.value)}
                        placeholder="AMR-001&#10;AMR-002"
                        className="flex-1 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 text-xs font-mono uppercase"
                      />
                      <button
                        type="button"
                        onClick={applyBatchSerialPaste}
                        disabled={!purBatchPasteText.trim()}
                        className="px-3 rounded-lg border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-40 text-[11px] font-bold cursor-pointer"
                      >
                        Fill List
                      </button>
                    </div>
                  </div>

                  {purchaseSerialDiagnostics.duplicates.size > 0 && (
                    <div className="p-2 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-[11px] font-semibold text-red-700 dark:text-red-300">
                      Duplicate serial number(s): {Array.from(purchaseSerialDiagnostics.duplicates).join(', ')}
                    </div>
                  )}

                  {/* Per-unit individual serial inputs (1 per unit) */}
                  <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                    {purSerialNumbers.map((val, idx) => {
                      const norm = normalizeSerialNumber(val);
                      const isDup = Boolean(norm && purchaseSerialDiagnostics.duplicates.has(norm));
                      return (
                        <div key={idx} className="flex items-center gap-1.5">
                          <span className="w-7 text-[11px] font-mono text-slate-500 dark:text-zinc-400 shrink-0">
                            #{idx + 1}
                          </span>
                          <input
                            ref={(el) => {
                              purSerialInputRefs.current[idx] = el;
                            }}
                            type="text"
                            value={val}
                            onChange={(e) => {
                              const nextVal = e.target.value;
                              setPurSerialNumbers((prev) =>
                                prev.map((item, i) => (i === idx ? nextVal : item))
                              );
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                const nextEl = purSerialInputRefs.current[idx + 1];
                                if (nextEl) nextEl.focus();
                              }
                            }}
                            placeholder={`Serial #${idx + 1} (scan or type)`}
                            className={`flex-1 min-h-[36px] px-2.5 rounded-lg border bg-white dark:bg-zinc-950 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-emerald-600 ${
                              isDup
                                ? 'border-red-500 text-red-700 dark:text-red-300'
                                : 'border-slate-200 dark:border-zinc-700'
                            }`}
                          />
                          <button
                            type="button"
                            onClick={() => setPurScannerTargetIdx(idx)}
                            aria-label={`Scan barcode for unit ${idx + 1}`}
                            className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-950 flex items-center justify-center text-slate-600 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <InputField label="Notes" value={purNotes} onChange={setPurNotes} placeholder="Optional batch notes" />

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer"
              >
                Save Purchase &amp; Increase Stock
              </button>
            </form>

            <div className="lg:col-span-7 space-y-4">
              <PageHeader
                title={`Purchase History (${filteredPurchases.length})`}
                subtitle="Stock inward bills, batch serial intake, and supplier invoices."
                icon={<Truck className="w-5 h-5" />}
                actions={
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => void loadAll()}
                      className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                      Refresh
                    </button>
                    <div className="text-right font-mono">
                      <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                        Total Recorded Inflow
                      </div>
                      <div className="text-sm font-extrabold text-[#12345A] dark:text-blue-300 tabular-nums">
                        ₹{purchases.reduce((sum, p) => sum + Number(p.Total_Amount || 0), 0).toFixed(2)}
                      </div>
                    </div>
                  </div>
                }
              />

              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
                <SearchBar
                  value={purchaseQuery}
                  onChange={setPurchaseQuery}
                  placeholder="Search purchases by part name, supplier, invoice no., brand, or battery serial..."
                  ariaLabel="Search purchases"
                />

                {filteredPurchases.length === 0 ? (
                  <EmptyState
                    title="No purchase records found"
                    description="Record a new stock inward bill on the left or adjust your search."
                  />
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredPurchases.map((pur) => (
                      <div key={pur.Purchase_ID} className="py-3.5 flex items-start justify-between gap-4">
                        <div className="min-w-0 space-y-1">
                          <div className="text-sm font-bold text-[#1E293B] dark:text-white">{pur.Product_Name}</div>
                          <div className="text-xs text-slate-500 dark:text-zinc-400">
                            {pur.Supplier_Name} · <span className="font-mono">{pur.Invoice_No}</span> · {new Date(pur.Date).toLocaleDateString()}
                            {pur.Brand ? ` · ${pur.Brand}` : ''}
                          </div>
                          {Array.isArray(pur.Serial_Numbers) && pur.Serial_Numbers.length > 0 && (
                            <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 break-all">
                              SN: {pur.Serial_Numbers.join(', ')}
                            </div>
                          )}
                        </div>
                        <div className="flex items-center gap-3 shrink-0">
                          <div className="text-right font-mono tabular-nums">
                            <div className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                              +{pur.Quantity} units
                            </div>
                            <div className="text-xs text-slate-500">₹{pur.Total_Amount.toFixed(2)}</div>
                            {(pur.Gst_Amount || 0) > 0 && (
                              <div className="text-[10px] text-slate-400">incl. {pur.Gst_Rate}% GST</div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setEditingPurchase(pur)}
                            className="min-h-[38px] px-3 rounded-lg border border-blue-200 dark:border-blue-900 text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeletePurchase({ id: pur.Purchase_ID, invoiceNo: pur.Invoice_No })}
                            className="min-h-[38px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-xs font-semibold flex items-center gap-1 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            Delete
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* 4. SALES TAB */}
        {tab === 'sales' && (
          <div className="space-y-6">
            <PageHeader
              title="Sales & Invoices"
              subtitle="Create retail and mechanic trade invoices, edit items/GST/discounts, manage battery warranty serials, drafts, and credit settlements."
              icon={<ShoppingCart className="w-5 h-5" />}
              actions={
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                  Refresh Invoices
                </button>
              }
            />
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleRecordSale}
                className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4 h-fit"
              >
                <h2 className="text-base font-extrabold text-[#1E293B] dark:text-white">New Sale Invoice (-Stock)</h2>

                {activeBillingOrderId && (
                  <div className="p-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-xs font-semibold text-[#12345A] dark:text-blue-200 flex items-center justify-between gap-2">
                    <span>Billing incoming order request (auto-marks Completed on finalize)</span>
                    <button
                      type="button"
                      onClick={() => setActiveBillingOrderId(null)}
                      className="underline shrink-0 cursor-pointer"
                    >
                      Unlink
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 dark:bg-zinc-950 rounded-xl">
                  <button
                    type="button"
                    onClick={() => {
                      setSaleBuyerType('CUSTOMER');
                      setSaleBuyerUserId('');
                    }}
                    className={`min-h-[40px] rounded-lg text-xs font-bold cursor-pointer ${
                      saleBuyerType === 'CUSTOMER' ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    Customer (Retail)
                  </button>
                  <button
                    type="button"
                    onClick={() => setSaleBuyerType('MECHANIC')}
                    className={`min-h-[40px] rounded-lg text-xs font-bold cursor-pointer ${
                      saleBuyerType === 'MECHANIC' ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-zinc-400'
                    }`}
                  >
                    Mechanic (Trade)
                  </button>
                </div>

              {saleBuyerType === 'CUSTOMER' && activeCustomers.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                    Credit Points to Regular Customer ID (Optional)
                  </label>
                  <select
                    value={saleBuyerUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setSaleBuyerUserId(uid);
                      const cust = activeCustomers.find((c) => c.User_ID === uid);
                      if (cust) {
                        setSaleBuyerName(
                          cust.Phone ? `${cust.Full_Name} (${cust.Phone})` : cust.Full_Name
                        );
                        setSaleBuyerPhone(cust.Phone || '');
                      } else {
                        setSaleBuyerPhone('');
                      }
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
                  >
                    <option value="">Walk-in Customer (No ID)</option>
                    {activeCustomers.map((c) => (
                      <option key={c.User_ID} value={c.User_ID}>
                        {c.Customer_Code || c.Username.toUpperCase()} · {c.Full_Name} ({c.Phone})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {saleBuyerType === 'MECHANIC' && activeMechanics.length > 0 && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                    Credit Points to Registered Mechanic (Optional)
                  </label>
                  <select
                    value={saleBuyerUserId}
                    onChange={(e) => {
                      const uid = e.target.value;
                      setSaleBuyerUserId(uid);
                      const mech = activeMechanics.find((m) => m.User_ID === uid);
                      if (mech) {
                        setSaleBuyerName(mech.Full_Name);
                        setSaleBuyerPhone(mech.Phone || '');
                      } else {
                        setSaleBuyerPhone('');
                      }
                    }}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
                  >
                    <option value="">Walk-in Garage / Unlinked Mechanic</option>
                    {activeMechanics.map((m) => (
                      <option key={m.User_ID} value={m.User_ID}>
                        {m.Full_Name} (@{m.Username})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <InputField
                  label="Buyer Name"
                  value={saleBuyerName}
                  onChange={setSaleBuyerName}
                  placeholder={saleBuyerType === 'MECHANIC' ? 'Garage / Mechanic' : 'Walk-in Customer'}
                />
                <div>
                  <label className="block text-xs font-semibold mb-1.5">Payment</label>
                  <select
                    value={salePaymentMode}
                    onChange={(e) => setSalePaymentMode(e.target.value)}
                    className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
                  >
                    <option value="CASH">CASH</option>
                    <option value="UPI">UPI</option>
                    <option value="CREDIT">CREDIT</option>
                  </select>
                </div>
              </div>

              <InputField
                label="Customer Mobile (Warranty & Credit)"
                type="tel"
                value={saleBuyerPhone}
                onChange={setSaleBuyerPhone}
                placeholder="e.g. 9876543210"
              />

              <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-3">
                <label className="block text-xs font-semibold">Add Spare Part Line</label>
                <select
                  value={saleDraftPid}
                  onChange={(e) => setSaleDraftPid(e.target.value)}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm"
                >
                  {products.map((p) => (
                    <option key={p.Product_ID} value={p.Product_ID}>
                      {p.Product_Name} (Stock: {p.Current_Stock} · ₹
                      {saleBuyerType === 'MECHANIC' ? p.Mechanic_Price : p.Retail_Price})
                    </option>
                  ))}
                </select>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    value={saleDraftQty}
                    onChange={(e) => setSaleDraftQty(e.target.value)}
                    className="w-24 min-h-[44px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono"
                  />
                  <button
                    type="button"
                    onClick={addToSaleCart}
                    className="flex-1 min-h-[44px] rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 font-bold text-xs hover:bg-emerald-50 dark:hover:bg-emerald-950/30 cursor-pointer"
                  >
                    + Add Line Item
                  </button>
                </div>
              </div>

              {saleCart.length > 0 && (
                <div className="border border-slate-200 dark:border-zinc-800 rounded-xl p-3 space-y-3">
                  {saleCart.map((line) => {
                    const prod = products.find((p) => p.Product_ID === line.productId);
                    if (!prod) return null;
                    const price = saleBuyerType === 'MECHANIC' ? prod.Mechanic_Price : prod.Retail_Price;
                    const exceeds = line.quantity > prod.Current_Stock;
                    const isBat = isBatteryProduct(prod);
                    const inStockSerials = isBat
                      ? availableBatterySerials.filter((s) => s.Product_ID === prod.Product_ID)
                      : [];
                    const selectedSerials = line.serialNumbers || [];
                    const serialSearch = (saleSerialSearchByPid[prod.Product_ID] || '').trim().toLowerCase();
                    const visibleSerials = serialSearch
                      ? inStockSerials.filter(
                          (s) =>
                            s.Serial_Number.toLowerCase().includes(serialSearch) ||
                            s.Brand.toLowerCase().includes(serialSearch)
                        )
                      : inStockSerials;

                    return (
                      <div key={line.productId} className="space-y-2 pb-2.5 border-b border-slate-100 dark:border-zinc-800 last:border-b-0 last:pb-0">
                        <div className="flex items-center justify-between text-xs gap-2">
                          <div className="min-w-0">
                            <div className="font-semibold truncate">{prod.Product_Name}</div>
                            <div className={`font-mono ${exceeds ? 'text-red-600 font-bold' : 'text-slate-500'}`}>
                              {line.quantity} x ₹{price} {exceeds ? `(Only ${prod.Current_Stock} in stock!)` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setSaleCart((c) => c.filter((x) => x.productId !== line.productId))}
                            className="text-red-600 font-semibold cursor-pointer shrink-0"
                          >
                            Remove
                          </button>
                        </div>

                        {isBat && (
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span
                                className={`font-bold text-[11px] ${
                                  selectedSerials.length === line.quantity
                                    ? 'text-emerald-700 dark:text-emerald-400'
                                    : 'text-amber-700 dark:text-amber-400'
                                }`}
                              >
                                Select {line.quantity} Serial(s) ({selectedSerials.length}/{line.quantity})
                              </span>
                              <div className="flex items-center gap-1.5">
                                <select
                                  value={String(line.warrantyMonths ?? 24)}
                                  onChange={(e) => {
                                    const wm = Number(e.target.value || 0);
                                    setSaleCart((prev) =>
                                      prev.map((x) =>
                                        x.productId === line.productId ? { ...x, warrantyMonths: wm } : x
                                      )
                                    );
                                  }}
                                  className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                                  aria-label={`Warranty duration for ${prod.Product_Name}`}
                                >
                                  <option value="0">No Warranty</option>
                                  <option value="6">6m Warranty</option>
                                  <option value="12">12m Warranty</option>
                                  <option value="18">18m Warranty</option>
                                  <option value="24">24m Warranty</option>
                                  <option value="30">30m Warranty</option>
                                  <option value="36">36m Warranty</option>
                                  <option value="48">48m Warranty</option>
                                </select>
                                <button
                                  type="button"
                                  onClick={() => setSaleScannerProductId(prod.Product_ID)}
                                  className="min-h-[30px] px-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <ScanLine className="w-3 h-3" />
                                  Scan
                                </button>
                              </div>
                            </div>

                            {inStockSerials.length === 0 ? (
                              <div className="text-[11px] text-amber-700 dark:text-amber-400">
                                No IN_STOCK serials registered for this battery. Record Purchase or Save as Draft.
                              </div>
                            ) : (
                              <>
                                <input
                                  type="text"
                                  value={saleSerialSearchByPid[prod.Product_ID] || ''}
                                  onChange={(e) =>
                                    setSaleSerialSearchByPid((prev) => ({
                                      ...prev,
                                      [prod.Product_ID]: e.target.value,
                                    }))
                                  }
                                  placeholder="Filter available serials..."
                                  className="w-full min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-mono"
                                />
                                <div className="max-h-36 overflow-y-auto divide-y divide-slate-200/70 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-900">
                                  {visibleSerials.map((s) => {
                                    const checked = selectedSerials.some(
                                      (sel) => normalizeSerialNumber(sel) === normalizeSerialNumber(s.Serial_Number)
                                    );
                                    return (
                                      <label
                                        key={s.Serial_ID}
                                        className="flex items-center justify-between gap-2 px-2.5 py-1.5 text-[11px] cursor-pointer hover:bg-slate-50 dark:hover:bg-zinc-800"
                                      >
                                        <span className="flex items-center gap-2 min-w-0">
                                          <input
                                            type="checkbox"
                                            checked={checked}
                                            onChange={() =>
                                              toggleCartBatterySerial(
                                                prod.Product_ID,
                                                s.Serial_Number,
                                                line.quantity
                                              )
                                            }
                                            className="rounded accent-emerald-700"
                                          />
                                          <span className="font-mono font-bold truncate">{s.Serial_Number}</span>
                                        </span>
                                        <span className="text-[10px] text-slate-500 dark:text-zinc-400 shrink-0 font-mono">
                                          {s.Brand} · {s.Purchase_Date}
                                        </span>
                                      </label>
                                    );
                                  })}
                                </div>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  {saleBuyerType === 'MECHANIC' && saleBuyerUserId && saleLoyaltyPreview && (
                    <div className="p-3 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/25 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[#12345A] dark:text-blue-300 flex items-center gap-1.5">
                          <Gift className="w-3.5 h-3.5" />
                          Mechanic Loyalty &amp; Wallet Preview
                          {saleLoyaltyLoading && <Loader2 className="w-3 h-3 animate-spin" />}
                        </span>
                        <span className="font-mono text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          {saleLoyaltyPreview.appliedSlabLabel || 'Qualifying Pending'}
                          {saleLoyaltyPreview.invoiceDiscountPct > 0
                            ? ` (${saleLoyaltyPreview.invoiceDiscountPct}% Auto Disc)`
                            : ''}
                        </span>
                      </div>

                      {saleLoyaltyWallet && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 items-center">
                          <div className="text-[11px] text-slate-600 dark:text-zinc-300">
                            Spendable Reward Wallet:{' '}
                            <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                              ₹{saleLoyaltyWallet.spendableBalance.toFixed(2)}
                            </span>
                            {saleLoyaltyPreview.maxAllowedWalletRedeem > 0 && (
                              <span className="block text-[10px] text-slate-500">
                                Max allowed on bill: ₹{saleLoyaltyPreview.maxAllowedWalletRedeem.toFixed(2)}
                              </span>
                            )}
                          </div>
                          <div>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              max={Math.max(0, saleLoyaltyPreview.maxAllowedWalletRedeem)}
                              disabled={saleLoyaltyWallet.spendableBalance <= 0}
                              value={saleWalletRedeemInput}
                              onChange={(e) => setSaleWalletRedeemInput(e.target.value)}
                              placeholder="Redeem Wallet ₹ (optional)"
                              className="w-full min-h-[34px] px-2.5 rounded-lg border border-blue-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                            />
                          </div>
                        </div>
                      )}

                      {saleLoyaltyPreview.walletRejectedReason && (
                        <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                          Notice: {saleLoyaltyPreview.walletRejectedReason}
                        </div>
                      )}

                      {saleLoyaltyPreview.crossedHigherSlab && saleLoyaltyPreview.projectedSlab && (
                        <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          Finalizing this invoice unlocks {saleLoyaltyPreview.projectedSlab.label}!
                        </div>
                      )}
                    </div>
                  )}

                  <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 space-y-1">
                    {saleLoyaltyPreview &&
                    saleBuyerType === 'MECHANIC' &&
                    saleBuyerUserId &&
                    (saleLoyaltyPreview.invoiceDiscountAmount > 0 || saleLoyaltyPreview.appliedWalletRedeem > 0) ? (
                      <>
                        <div className="flex justify-between text-xs text-slate-600 dark:text-zinc-300">
                          <span>Gross Subtotal</span>
                          <span className="font-mono tabular-nums">₹{cartTotal.toFixed(2)}</span>
                        </div>
                        {saleLoyaltyPreview.invoiceDiscountAmount > 0 && (
                          <div className="flex justify-between text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                            <span>Auto Slab Discount ({saleLoyaltyPreview.invoiceDiscountPct}%)</span>
                            <span className="font-mono tabular-nums">
                              -₹{saleLoyaltyPreview.invoiceDiscountAmount.toFixed(2)}
                            </span>
                          </div>
                        )}
                        {saleLoyaltyPreview.appliedWalletRedeem > 0 && (
                          <div className="flex justify-between text-xs font-semibold text-blue-700 dark:text-blue-400">
                            <span>Reward Wallet Redeemed</span>
                            <span className="font-mono tabular-nums">
                              -₹{saleLoyaltyPreview.appliedWalletRedeem.toFixed(2)}
                            </span>
                          </div>
                        )}
                        <div className="flex justify-between font-bold text-sm pt-1 border-t border-slate-100 dark:border-zinc-800">
                          <span>Final Net Payable</span>
                          <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                            ₹{saleLoyaltyPreview.finalNetPayable.toFixed(2)}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div className="flex justify-between font-bold text-sm">
                        <span>Invoice Total</span>
                        <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                          ₹{cartTotal.toFixed(2)}
                        </span>
                      </div>
                    )}
                    <div className="flex justify-between text-xs font-semibold text-slate-600 dark:text-zinc-300">
                      <span>{saleBuyerType === 'MECHANIC' ? 'Mechanic' : 'Customer'} Points to Credit</span>
                      <span className="font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                        +{cartPointsEarned} pts (₹{(cartPointsEarned * pointsRules.pointValueInr).toFixed(0)})
                      </span>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={saleCart.length === 0}
                  onClick={() => void submitSaleInvoice('DRAFT')}
                  className="min-h-[46px] rounded-xl border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-40 text-xs font-bold cursor-pointer"
                >
                  Save as Draft (No Reserve)
                </button>
                <button
                  type="submit"
                  disabled={saleCart.length === 0}
                  className="min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold cursor-pointer"
                >
                  Complete Sale &amp; Deduct Stock
                </button>
              </div>
            </form>

            <div className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-base font-extrabold text-[#1E293B] dark:text-white">
                  Sales History ({filteredSales.length})
                </h2>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'ALL', label: 'All' },
                      { id: 'FINALIZED', label: 'Finalized' },
                      {
                        id: 'DRAFT',
                        label:
                          paymentSummary.draftCount > 0
                            ? `Drafts (${paymentSummary.draftCount})`
                            : 'Drafts',
                      },
                      {
                        id: 'CANCELLED',
                        label:
                          paymentSummary.cancelledCount > 0
                            ? `Cancelled (${paymentSummary.cancelledCount})`
                            : 'Cancelled',
                      },
                      { id: 'CASH', label: 'Cash' },
                      { id: 'UPI', label: 'UPI' },
                      {
                        id: 'CREDIT_PENDING',
                        label:
                          paymentSummary.creditPendingCount > 0
                            ? `Credit Due (${paymentSummary.creditPendingCount})`
                            : 'Credit Due',
                      },
                      { id: 'CREDIT_PAID', label: 'Credit Paid' },
                    ] as const
                  ).map((f) => (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSalesPaymentFilter(f.id)}
                      className={`min-h-[34px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap cursor-pointer ${
                        salesPaymentFilter === f.id
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {f.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5 border-y border-slate-100 dark:border-zinc-800 py-3">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Cash ({paymentSummary.cashCount})</div>
                  <div className="text-sm font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    ₹{paymentSummary.cashTotal.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">UPI ({paymentSummary.upiCount})</div>
                  <div className="text-sm font-extrabold font-mono tabular-nums">
                    ₹{paymentSummary.upiTotal.toFixed(2)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Credit Pending ({paymentSummary.creditPendingCount})
                  </div>
                  <div
                    className={`text-sm font-extrabold font-mono tabular-nums ${
                      paymentSummary.creditPendingTotal > 0
                        ? 'text-amber-700 dark:text-amber-400'
                        : 'text-slate-900 dark:text-white'
                    }`}
                  >
                    ₹{paymentSummary.creditPendingTotal.toFixed(2)}
                  </div>
                </div>
              </div>

              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={salesQuery}
                  onChange={(e) => setSalesQuery(e.target.value)}
                  placeholder="Search sales by invoice no., buyer name, mobile, or battery serial..."
                  className="w-full min-h-[40px] pl-10 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {salesQuery && (
                  <button
                    type="button"
                    onClick={() => setSalesQuery('')}
                    aria-label="Clear sales search"
                    className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {filteredSales.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-8 text-center">
                  No transactions matched this filter.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {filteredSales.map((s) => {
                    const invStatus = s.Status || 'FINALIZED';
                    const isDraft = invStatus === 'DRAFT';
                    const isCancelled = invStatus === 'CANCELLED';
                    const isCredit = s.Payment_Mode.toUpperCase() === 'CREDIT';
                    const isPaid = isCredit && s.Credit_Status === 'PAID';
                    const buyerPhone = resolveSaleBuyerPhone(s);
                    const thisSaleItems = saleItems.filter((it) => it.Sale_ID === s.Sale_ID);
                    const reminderMsg = `KMS Auto Traders — Credit Payment Reminder\nHello ${s.Buyer_Name},\nPending Invoice: ${s.Invoice_No}\nDate: ${new Date(
                      s.Date
                    ).toLocaleDateString()}\nAmount Due: ₹${s.Total_Amount.toFixed(
                      2
                    )}\nPlease settle via Cash or UPI at your earliest convenience. Thank you!`;

                    return (
                      <div key={s.Sale_ID} className="py-3.5 space-y-2">
                        <div className="flex items-start justify-between gap-4">
                          <div className="min-w-0">
                            <div className="text-sm font-bold truncate flex items-center gap-2">
                              <span>{s.Invoice_No} · {s.Buyer_Name}</span>
                              {isDraft && (
                                <span className="text-[11px] font-mono font-extrabold text-amber-700 dark:text-amber-400">
                                  [DRAFT]
                                </span>
                              )}
                              {isCancelled && (
                                <span className="text-[11px] font-mono font-extrabold text-red-600 dark:text-red-400">
                                  [CANCELLED]
                                </span>
                              )}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-1.5">
                              <span>{s.Buyer_Type}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`font-semibold ${
                                  isCancelled
                                    ? 'line-through text-slate-400'
                                    : isCredit
                                      ? isPaid
                                        ? 'text-emerald-700 dark:text-emerald-400'
                                        : 'text-amber-700 dark:text-amber-400'
                                      : ''
                                }`}
                              >
                                {isDraft
                                  ? `DRAFT (${s.Payment_Mode})`
                                  : isCancelled
                                    ? `CANCELLED (${s.Payment_Mode})`
                                    : isCredit
                                      ? isPaid
                                        ? `CREDIT · Paid (${s.Credit_Settled_Mode || 'CASH'})`
                                        : 'CREDIT · Pending Due'
                                      : s.Payment_Mode}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">{new Date(s.Date).toLocaleString()}</span>
                            </div>

                            {thisSaleItems.length > 0 && (
                              <div className="mt-1.5 space-y-0.5 text-[11px] text-slate-600 dark:text-zinc-300">
                                {thisSaleItems.map((it) => (
                                  <div key={it.Item_ID} className="flex flex-wrap items-center gap-x-2">
                                    <span>
                                      {it.Product_Name} × {it.Quantity}
                                    </span>
                                    {Array.isArray(it.Serial_Numbers) && it.Serial_Numbers.length > 0 && (
                                      <span className="font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                        SN: {it.Serial_Numbers.join(', ')}
                                        {it.Warranty_Expiry_Date ? ` (Warranty exp: ${it.Warranty_Expiry_Date})` : ''}
                                      </span>
                                    )}
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="text-right font-mono tabular-nums shrink-0">
                            <div
                              className={`text-sm font-extrabold ${
                                isCancelled
                                  ? 'line-through text-slate-400'
                                  : isDraft
                                    ? 'text-amber-700 dark:text-amber-400'
                                    : isCredit && !isPaid
                                      ? 'text-amber-700 dark:text-amber-400'
                                      : 'text-emerald-700 dark:text-emerald-400'
                              }`}
                            >
                              ₹{s.Total_Amount.toFixed(2)}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                              +{s.Points_Earned ?? 0} pts
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-slate-100 dark:border-zinc-800">
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPrintingSale(s)}
                              className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Printer className="w-3 h-3" />
                              View / Print
                            </button>

                            {!isCancelled && (
                              <button
                                type="button"
                                onClick={() => setEditingSale(s)}
                                className="min-h-[32px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-900 text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Edit3 className="w-3 h-3" />
                                Edit
                              </button>
                            )}

                            {isDraft && (
                              <button
                                type="button"
                                onClick={() => void handleOpenFinalizeDraft(s)}
                                className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Finalize Draft
                              </button>
                            )}

                            {!isDraft && !isCancelled && isCredit && (
                              <div className="flex flex-wrap items-center gap-2">
                                {!isPaid ? (
                                  <>
                                    <button
                                      type="button"
                                      onClick={() => copyShareText(reminderMsg, `Credit reminder for ${s.Invoice_No}`)}
                                      className="min-h-[32px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                                    >
                                      <Copy className="w-3 h-3" />
                                      Copy Reminder
                                    </button>
                                    {buyerPhone && (
                                      <a
                                        href={`tel:${buyerPhone}`}
                                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-[11px] font-semibold inline-flex items-center gap-1"
                                      >
                                        <Phone className="w-3 h-3" />
                                        {buyerPhone}
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      disabled={settlingSaleId === s.Sale_ID}
                                      onClick={() => handleSettleCredit(s.Sale_ID, 'PAID', 'CASH')}
                                      className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Close · Cash
                                    </button>
                                    <button
                                      type="button"
                                      disabled={settlingSaleId === s.Sale_ID}
                                      onClick={() => handleSettleCredit(s.Sale_ID, 'PAID', 'UPI')}
                                      className="min-h-[32px] px-2.5 rounded-lg bg-slate-900 dark:bg-zinc-700 hover:bg-slate-800 disabled:opacity-50 text-white text-[11px] font-bold cursor-pointer"
                                    >
                                      Close · UPI
                                    </button>
                                  </>
                                ) : (
                                  <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-zinc-400">
                                    {s.Credit_Paid_At && (
                                      <span>Settled on {new Date(s.Credit_Paid_At).toLocaleDateString()}</span>
                                    )}
                                    <button
                                      type="button"
                                      disabled={settlingSaleId === s.Sale_ID}
                                      onClick={() => handleSettleCredit(s.Sale_ID, 'PENDING')}
                                      className="underline hover:text-slate-800 dark:hover:text-zinc-200 cursor-pointer"
                                    >
                                      Reopen Pending
                                    </button>
                                  </div>
                                )}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5">
                            {!isCancelled && (
                              cancelConfirmSaleId === s.Sale_ID ? (
                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={cancellingSale}
                                    onClick={() => void handleCancelSale(s.Sale_ID, s.Invoice_No)}
                                    className="min-h-[32px] px-2.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-[11px] font-bold cursor-pointer"
                                  >
                                    {cancellingSale ? 'Cancelling...' : 'Confirm Cancel'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setCancelConfirmSaleId(null)}
                                    className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 text-[11px] cursor-pointer"
                                  >
                                    Keep
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => setCancelConfirmSaleId(s.Sale_ID)}
                                  className="min-h-[32px] px-2.5 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-semibold cursor-pointer"
                                >
                                  Cancel Invoice
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteSale({ id: s.Sale_ID, invoiceNo: s.Invoice_No })}
                              className="min-h-[34px] px-2.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" />
                              Delete
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
          </div>
        )}

        {/* 5. REPORTS TAB */}
        {tab === 'reports' && summary && (
          <div className="space-y-6">
            <PageHeader
              title="Reports & Stock Ledger"
              subtitle="Daily/monthly/yearly revenue performance, cash/UPI/credit breakdown, and chronological stock audit trail."
              icon={<BarChart3 className="w-5 h-5" />}
            />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <KPIStatCard
                label="Daily Sales (Today)"
                value={`₹${summary.dailySales.toFixed(2)}`}
                subtitle="Current calendar day"
                icon={IndianRupee}
                tone="primary"
              />
              <KPIStatCard
                label="Monthly Sales"
                value={`₹${summary.monthlySales.toFixed(2)}`}
                subtitle="Current month"
                icon={TrendingUp}
                tone="default"
              />
              <KPIStatCard
                label="Yearly Sales"
                value={`₹${summary.yearlySales.toFixed(2)}`}
                subtitle="Current year"
                icon={BarChart3}
                tone="success"
              />
            </div>

            {/* Cash, UPI & Credit Reminder Ledger */}
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-bold">Cash, UPI &amp; Credit Payment Summary</h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Track collected Cash/UPI vs outstanding Credit dues and copy reminders for pending accounts.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setSalesPaymentFilter('CREDIT_PENDING');
                    setTab('sales');
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Open Credit Bills in Sales
                </button>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    Cash Sales ({paymentSummary.cashCount})
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    ₹{paymentSummary.cashTotal.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    UPI Sales ({paymentSummary.upiCount})
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums mt-1">
                    ₹{paymentSummary.upiTotal.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/20 p-4">
                  <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
                    Credit Pending Due ({paymentSummary.creditPendingCount})
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
                    ₹{paymentSummary.creditPendingTotal.toFixed(2)}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4">
                  <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                    Credit Settled ({paymentSummary.creditPaidCount})
                  </div>
                  <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                    ₹{paymentSummary.creditPaidTotal.toFixed(2)}
                  </div>
                </div>
              </div>

              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-3">
                  Pending Credit Reminders ({pendingCreditByBuyer.length})
                </h3>
                {pendingCreditByBuyer.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    No pending credit balances right now. All credit invoices are settled.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {pendingCreditByBuyer.map((acct) => {
                      const daysDue = Math.max(
                        0,
                        Math.floor((Date.now() - new Date(acct.oldestDate).getTime()) / (1000 * 60 * 60 * 24))
                      );
                      const invList = acct.invoices.map((i) => `${i.Invoice_No} (₹${i.Total_Amount.toFixed(2)})`).join(', ');
                      const groupedReminder = `KMS Auto Traders — Credit Payment Reminder\nHello ${acct.buyerName},\nPending Credit Invoices: ${invList}\nTotal Balance Due: ₹${acct.totalDue.toFixed(
                        2
                      )}\nPlease settle via Cash or UPI at your earliest convenience. Thank you!`;

                      return (
                        <div key={acct.key} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                          <div className="min-w-0">
                            <div className="text-sm font-bold flex flex-wrap items-center gap-2">
                              <span>{acct.buyerName}</span>
                              <span aria-hidden="true">·</span>
                              <span className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                                {acct.buyerType}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span className="text-xs font-mono text-amber-700 dark:text-amber-400">
                                {acct.invoices.length} due invoice{acct.invoices.length === 1 ? '' : 's'} · {daysDue}d old
                              </span>
                            </div>
                            <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono truncate mt-0.5">
                              {invList}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <span className="text-base font-extrabold font-mono tabular-nums text-amber-700 dark:text-amber-400 mr-1">
                              ₹{acct.totalDue.toFixed(2)}
                            </span>
                            {acct.phone && (
                              <a
                                href={`tel:${acct.phone}`}
                                className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1"
                              >
                                <Phone className="w-3.5 h-3.5" />
                                Call
                              </a>
                            )}
                            <button
                              type="button"
                              onClick={() => copyShareText(groupedReminder, `Credit reminder for ${acct.buyerName}`)}
                              className="min-h-[36px] px-3 rounded-lg border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <Copy className="w-3.5 h-3.5" />
                              Copy Reminder
                            </button>
                            <button
                              type="button"
                              disabled={settlingSaleId !== null}
                              onClick={() => handleSettleAccountCredit(acct.buyerName, acct.invoices, 'CASH')}
                              className="min-h-[36px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                              Close · Cash
                            </button>
                            <button
                              type="button"
                              disabled={settlingSaleId !== null}
                              onClick={() => handleSettleAccountCredit(acct.buyerName, acct.invoices, 'UPI')}
                              className="min-h-[36px] px-3 rounded-lg bg-slate-900 dark:bg-zinc-700 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                            >
                              Close · UPI
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>

            {pointsSummary && (
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Award className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Customer &amp; Mechanic Points Summary
                  </h2>
                  <div className="text-xs font-mono text-slate-500 dark:text-zinc-400">
                    Rates: Customer {pointsRules.customerPointsPer100}/₹100 · Mechanic {pointsRules.mechanicPointsPer100}/₹100 · 1 pt = ₹{pointsRules.pointValueInr}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4">
                    <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                      Customer Points Awarded ({pointsSummary.totalCustomerOrders} sales)
                    </div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {pointsSummary.totalCustomerPoints} pts
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono mt-1">
                      Retail Value: ₹{pointsSummary.totalCustomerSpend.toFixed(2)} · Reward: ₹
                      {(pointsSummary.totalCustomerPoints * pointsRules.pointValueInr).toFixed(0)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4">
                    <div className="text-xs font-semibold text-slate-500 dark:text-zinc-400">
                      Mechanic Points Awarded ({pointsSummary.totalMechanicOrders} sales)
                    </div>
                    <div className="text-2xl font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
                      {pointsSummary.totalMechanicPoints} pts
                    </div>
                    <div className="text-xs text-slate-500 dark:text-zinc-400 font-mono mt-1">
                      Trade Value: ₹{pointsSummary.totalMechanicSpend.toFixed(2)} · Reward: ₹
                      {(pointsSummary.totalMechanicPoints * pointsRules.pointValueInr).toFixed(0)}
                    </div>
                  </div>
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-3">
                    Mechanic Points Ledger
                  </h3>
                  {pointsSummary.mechanicBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      No mechanic sales or mechanic accounts recorded yet.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                          <tr>
                            <th className="py-2.5 px-3">Mechanic / Garage</th>
                            <th className="py-2.5 px-3 text-right">Invoices</th>
                            <th className="py-2.5 px-3 text-right">Trade Spend</th>
                            <th className="py-2.5 px-3 text-right">Points Earned</th>
                            <th className="py-2.5 px-3 text-right">Reward Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {pointsSummary.mechanicBreakdown.map((m, idx) => (
                            <tr key={m.buyerUserId || `${m.buyerName}-${idx}`}>
                              <td className="py-2.5 px-3 font-semibold">
                                {m.buyerName}
                                {m.username && (
                                  <span className="font-mono text-slate-400 ml-1.5">@{m.username}</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{m.ordersCount}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                ₹{m.totalSpend.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                                {m.pointsEarned} pts
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                ₹{m.rewardValueInr.toFixed(0)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>

                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-3">
                    Regular Customer Points Ledger
                  </h3>
                  {!pointsSummary.customerBreakdown || pointsSummary.customerBreakdown.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-zinc-400">
                      No Regular Customer IDs created yet. Create one under Users &amp; Sync to track repeat customer points.
                    </p>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-xs">
                        <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                          <tr>
                            <th className="py-2.5 px-3">Customer Name &amp; ID</th>
                            <th className="py-2.5 px-3 text-right">Invoices</th>
                            <th className="py-2.5 px-3 text-right">Retail Spend</th>
                            <th className="py-2.5 px-3 text-right">Points Earned</th>
                            <th className="py-2.5 px-3 text-right">Reward Value</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                          {pointsSummary.customerBreakdown.map((c, idx) => (
                            <tr key={c.buyerUserId || `${c.buyerName}-${idx}`}>
                              <td className="py-2.5 px-3 font-semibold">
                                {c.buyerName}
                                <span className="font-mono text-emerald-700 dark:text-emerald-400 ml-1.5">
                                  {c.customerCode || c.username}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">{c.ordersCount}</td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                ₹{c.totalSpend.toFixed(2)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                                {c.pointsEarned} pts
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                ₹{c.rewardValueInr.toFixed(0)}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold text-[#1E293B] dark:text-white">
                    Stock Movement Ledger ({filteredMovements.length})
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Chronological inventory audit trail for purchases, sales, and adjustments.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {(['ALL', 'PURCHASE', 'SALE', 'ADJUSTMENT'] as const).map((mt) => (
                    <button
                      key={mt}
                      type="button"
                      onClick={() => setMovementTypeFilter(mt)}
                      className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                        movementTypeFilter === mt
                          ? 'bg-[#2563EB] text-white'
                          : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                      }`}
                    >
                      {mt === 'ALL' ? 'All Types' : mt}
                    </button>
                  ))}
                </div>
              </div>

              <SearchBar
                value={movementQuery}
                onChange={setMovementQuery}
                placeholder="Filter stock movements by product, SKU, type, or notes..."
                ariaLabel="Filter stock movements"
              />

              <DataTable
                rows={filteredMovements}
                rowKey={(m) => m.Movement_ID}
                pageSize={15}
                emptyTitle="No stock movements match"
                emptyDescription="Adjust your search filter or movement type to view entries."
                columns={[
                  {
                    key: 'date',
                    header: 'Date',
                    sortValue: (m) => new Date(m.Date).getTime(),
                    render: (m) => (
                      <span className="font-mono whitespace-nowrap text-slate-600 dark:text-zinc-300">
                        {new Date(m.Date).toLocaleDateString()}
                      </span>
                    ),
                  },
                  {
                    key: 'product',
                    header: 'Part / SKU',
                    sortValue: (m) => m.Product_Name,
                    render: (m) => (
                      <div>
                        <span className="font-semibold text-[#1E293B] dark:text-white">{m.Product_Name}</span>
                        <span className="text-slate-400 ml-1.5 font-mono">{m.SKU}</span>
                      </div>
                    ),
                  },
                  {
                    key: 'type',
                    header: 'Type',
                    sortValue: (m) => m.Movement_Type,
                    render: (m) => (
                      <StatusBadge
                        label={m.Movement_Type}
                        tone={
                          m.Movement_Type.includes('PURCHASE')
                            ? 'success'
                            : m.Movement_Type.includes('SALE')
                              ? 'info'
                              : 'neutral'
                        }
                      />
                    ),
                  },
                  {
                    key: 'change',
                    header: 'Change',
                    align: 'right',
                    sortValue: (m) => m.Qty_Change,
                    render: (m) => (
                      <span
                        className={`font-mono font-bold tabular-nums ${
                          m.Qty_Change >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'
                        }`}
                      >
                        {m.Qty_Change >= 0 ? `+${m.Qty_Change}` : m.Qty_Change}
                      </span>
                    ),
                  },
                  {
                    key: 'stock',
                    header: 'Before → After',
                    align: 'right',
                    render: (m) => (
                      <span className="font-mono tabular-nums text-slate-600 dark:text-zinc-300">
                        {m.Stock_Before} → {m.Stock_After}
                      </span>
                    ),
                  },
                  {
                    key: 'notes',
                    header: 'Notes',
                    render: (m) => <span className="text-slate-500 dark:text-zinc-400">{m.Notes}</span>,
                  },
                ]}
              />
            </div>
          </div>
        )}

        {/* 5B. ACCOUNTING TAB (DAY BOOK, PROFIT & LOSS, BALANCE SHEET) */}
        {tab === 'accounting' && (
          <div className="space-y-6">
            <PageHeader
              title="Day Book, P&L & Balance Sheet"
              subtitle="Server-verified financial statements, inventory asset valuation, and chronological voucher ledger."
              icon={<Scale className="w-5 h-5" />}
              actions={
                <button
                  type="button"
                  onClick={loadAll}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5 text-[#2563EB]" />
                  Refresh Ledger
                </button>
              }
            />
            {!accountingData ? (
              <LoadingState label="Loading server-verified Day Book, Profit & Loss, and Balance Sheet..." rows={4} />
            ) : (
              <>
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Profit & Loss Statement */}
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold">Profit &amp; Loss Statement</h2>
                      <span className="text-xs font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                        Gross Margin: {accountingData.profitAndLoss.grossMarginPct}%
                      </span>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Gross Sales (Before Slab Discount)</span>
                        <span className="font-mono font-semibold tabular-nums">
                          ₹{Number(accountingData.profitAndLoss.grossSalesBeforeDiscount ?? accountingData.profitAndLoss.totalRevenue).toFixed(2)}
                        </span>
                      </div>
                      {(accountingData.profitAndLoss.invoiceDiscountsAllowed ?? 0) > 0 && (
                        <div className="py-2.5 flex justify-between gap-4">
                          <span className="text-slate-600 dark:text-zinc-400">Auto Slab Invoice Discounts Allowed</span>
                          <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                            -₹{Number(accountingData.profitAndLoss.invoiceDiscountsAllowed || 0).toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Net Sales Revenue</span>
                        <span className="font-mono font-bold tabular-nums">
                          ₹{accountingData.profitAndLoss.totalRevenue.toFixed(2)}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Cost of Goods Sold (COGS)</span>
                        <span className="font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                          -₹{accountingData.profitAndLoss.cogs.toFixed(2)}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="font-semibold">Gross Profit</span>
                        <span className="font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                          ₹{accountingData.profitAndLoss.grossProfit.toFixed(2)}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Points Loyalty Liability</span>
                        <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                          -₹{Number(accountingData.profitAndLoss.loyaltyPointsLiability ?? accountingData.profitAndLoss.loyaltyLiability).toFixed(2)}
                        </span>
                      </div>
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Mechanic Month-End Reward Expense</span>
                        <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                          -₹{Number(accountingData.profitAndLoss.mechanicMonthEndRewardExpense ?? 0).toFixed(2)}
                        </span>
                      </div>
                      {(accountingData.profitAndLoss.pendingMonthEndRewardEstimate ?? 0) > 0 && (
                        <div className="py-2.5 flex justify-between gap-4">
                          <span className="text-slate-600 dark:text-zinc-400">Accrued Pending Month-End Rewards</span>
                          <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                            -₹{Number(accountingData.profitAndLoss.pendingMonthEndRewardEstimate || 0).toFixed(2)}
                          </span>
                        </div>
                      )}
                      {(accountingData.profitAndLoss.manualWalletAdjustmentExpense ?? 0) > 0 && (
                        <div className="py-2.5 flex justify-between gap-4">
                          <span className="text-slate-600 dark:text-zinc-400">Manual Wallet Adjustment Expense</span>
                          <span className="font-mono font-semibold tabular-nums text-amber-700 dark:text-amber-400">
                            -₹{Number(accountingData.profitAndLoss.manualWalletAdjustmentExpense || 0).toFixed(2)}
                          </span>
                        </div>
                      )}
                      <div className="py-2.5 flex justify-between gap-4">
                        <span className="text-slate-600 dark:text-zinc-400">Total Stock Purchases Recorded</span>
                        <span className="font-mono font-semibold tabular-nums">
                          ₹{accountingData.profitAndLoss.totalPurchasesSpend.toFixed(2)}
                        </span>
                      </div>
                      <div className="pt-3 flex justify-between gap-4 text-sm font-extrabold">
                        <span>Net Operating Profit</span>
                        <span
                          className={`font-mono tabular-nums ${
                            accountingData.profitAndLoss.netOperatingProfit >= 0
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-red-600 dark:text-red-400'
                          }`}
                        >
                          ₹{accountingData.profitAndLoss.netOperatingProfit.toFixed(2)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Balance Sheet */}
                  <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-base font-bold">Balance Sheet</h2>
                      <span className="text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-400">
                        {Math.abs(
                          accountingData.balanceSheet.assets.totalAssets -
                            accountingData.balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity
                        ) < 0.02
                          ? 'Balanced (Assets = L + E)'
                          : 'Reconciling'}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4 space-y-2.5">
                        <div className="font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                          Assets
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Cash &amp; UPI Receipts</span>
                          <span className="font-mono font-semibold">
                            ₹{accountingData.balanceSheet.assets.cashAndBankReceipts.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Credit Receivable</span>
                          <span className="font-mono font-semibold">
                            ₹{accountingData.balanceSheet.assets.accountsReceivable.toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Inventory (at Cost)</span>
                          <span className="font-mono font-semibold">
                            ₹{accountingData.balanceSheet.assets.closingInventoryCost.toFixed(2)}
                          </span>
                        </div>
                        <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 flex justify-between gap-2 font-extrabold text-emerald-700 dark:text-emerald-400">
                          <span>Total Assets</span>
                          <span className="font-mono">
                            ₹{accountingData.balanceSheet.assets.totalAssets.toFixed(2)}
                          </span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60 p-4 space-y-2.5">
                        <div className="font-bold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                          Liabilities &amp; Equity
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Points Loyalty Liability</span>
                          <span className="font-mono font-semibold">
                            ₹{Number(accountingData.balanceSheet.liabilitiesAndEquity.pointsLiability ?? accountingData.balanceSheet.liabilitiesAndEquity.loyaltyLiability).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Reward Wallet Liability</span>
                          <span className="font-mono font-semibold">
                            ₹{Number(accountingData.balanceSheet.liabilitiesAndEquity.rewardWalletLiability ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Pending Reward Accrual</span>
                          <span className="font-mono font-semibold">
                            ₹{Number(accountingData.balanceSheet.liabilitiesAndEquity.pendingRewardLiability ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Credit Note Liability</span>
                          <span className="font-mono font-semibold">
                            ₹{Number(accountingData.balanceSheet.liabilitiesAndEquity.creditNoteLiability ?? 0).toFixed(2)}
                          </span>
                        </div>
                        <div className="flex justify-between gap-2">
                          <span>Owner Equity &amp; Retained</span>
                          <span className="font-mono font-semibold">
                            ₹{accountingData.balanceSheet.liabilitiesAndEquity.ownerCapitalAndRetained.toFixed(2)}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Retail stock value: ₹{accountingData.balanceSheet.assets.closingInventoryRetail.toFixed(0)}
                        </div>
                        <div className="pt-2 border-t border-slate-200 dark:border-zinc-800 flex justify-between gap-2 font-extrabold text-slate-900 dark:text-white">
                          <span>Total Liabilities + Equity</span>
                          <span className="font-mono">
                            ₹{accountingData.balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity.toFixed(2)}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Operating Expenses Management */}
                <OwnerExpensesSection
                  authHeaders={authHeaders}
                  onBanner={setBanner}
                  onExpensesChanged={() => void loadAll()}
                />

                {/* Day Book */}
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h2 className="text-base font-bold">Day Book (Chronological Vouchers)</h2>
                      <p className="text-xs text-slate-500 dark:text-zinc-400">
                        Sales, purchases, credit settlements, automatic slab discounts, reward wallet credits/redemptions, and credit notes.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <input
                        type="date"
                        value={dayBookDate}
                        onChange={(e) => setDayBookDate(e.target.value)}
                        aria-label="Filter Day Book by date"
                        className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                      />
                      {dayBookDate && (
                        <button
                          type="button"
                          onClick={() => setDayBookDate('')}
                          className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:underline cursor-pointer"
                        >
                          Clear date
                        </button>
                      )}
                      {(
                        [
                          { id: 'ALL', label: 'All' },
                          { id: 'SALE', label: 'Sales' },
                          { id: 'PURCHASE', label: 'Purchases' },
                          { id: 'CREDIT_SETTLEMENT', label: 'Credit Settled' },
                          { id: 'INVOICE_DISCOUNT', label: 'Inv Discounts' },
                          { id: 'WALLET_CREDIT', label: 'Wallet Credits' },
                          { id: 'WALLET_REDEMPTION', label: 'Redemptions' },
                          { id: 'CREDIT_NOTE', label: 'Credit Notes' },
                          { id: 'WALLET_ADJUSTMENT', label: 'Adjustments' },
                        ] as const
                      ).map((vt) => (
                        <button
                          key={vt.id}
                          type="button"
                          onClick={() => setDayBookFilter(vt.id)}
                          className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                            dayBookFilter === vt.id
                              ? 'bg-[#2563EB] text-white'
                              : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                          }`}
                        >
                          {vt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                        <tr>
                          <th className="py-2.5 px-3">Date</th>
                          <th className="py-2.5 px-3">Voucher</th>
                          <th className="py-2.5 px-3">Ref / Invoice</th>
                          <th className="py-2.5 px-3">Party</th>
                          <th className="py-2.5 px-3">Notes</th>
                          <th className="py-2.5 px-3 text-right">Credit (In)</th>
                          <th className="py-2.5 px-3 text-right">Debit (Out)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                        {accountingData.dayBook
                          .filter((entry) => {
                            if (dayBookFilter !== 'ALL' && entry.voucherType !== dayBookFilter) return false;
                            if (dayBookDate && !entry.date.startsWith(dayBookDate)) return false;
                            return true;
                          })
                          .map((entry) => (
                            <tr key={entry.id}>
                              <td className="py-2.5 px-3 font-mono whitespace-nowrap">
                                {new Date(entry.date).toLocaleDateString()}
                              </td>
                              <td className="py-2.5 px-3 font-semibold">{entry.voucherType}</td>
                              <td className="py-2.5 px-3 font-mono">{entry.reference}</td>
                              <td className="py-2.5 px-3">{entry.partyName}</td>
                              <td className="py-2.5 px-3 text-slate-500 dark:text-zinc-400">{entry.notes}</td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                {entry.creditAmount > 0 ? `₹${entry.creditAmount.toFixed(2)}` : '—'}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono font-bold text-red-600 dark:text-red-400">
                                {entry.debitAmount > 0 ? `₹${entry.debitAmount.toFixed(2)}` : '—'}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </>
            )}
          </div>
        )}

        {/* STAFF & INCENTIVES TAB */}
        {tab === 'staff' && (
          <div className="space-y-6">
            <PageHeader
              title="Staff & Trade Incentives"
              subtitle="Track mechanic and regular customer loyalty points, trade spend, and reward liabilities."
              icon={<Award className="w-5 h-5" />}
              actions={
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className="min-h-[42px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                >
                  Configure Points Rules →
                </button>
              }
            />

            {!pointsSummary ? (
              <LoadingState label="Loading staff and trade incentives summary..." rows={3} />
            ) : (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <KPIStatCard
                    label="Mechanic Points Awarded"
                    value={`${pointsSummary.totalMechanicPoints} pts`}
                    subtitle={`${pointsSummary.totalMechanicOrders} invoices · ₹${pointsSummary.totalMechanicSpend.toFixed(0)} spend`}
                    icon={Award}
                    tone="primary"
                  />
                  <KPIStatCard
                    label="Customer Points Awarded"
                    value={`${pointsSummary.totalCustomerPoints} pts`}
                    subtitle={`${pointsSummary.totalCustomerOrders} invoices · ₹${pointsSummary.totalCustomerSpend.toFixed(0)} spend`}
                    icon={UserCheck}
                    tone="success"
                  />
                  <KPIStatCard
                    label="Total Reward Liability"
                    value={`₹${((pointsSummary.totalMechanicPoints + pointsSummary.totalCustomerPoints) * pointsRules.pointValueInr).toFixed(0)}`}
                    subtitle={`Rates: Cust ${pointsRules.customerPointsPer100}/₹100 · Mech ${pointsRules.mechanicPointsPer100}/₹100 · 1 pt = ₹${pointsRules.pointValueInr}`}
                    icon={Wallet}
                    tone="warning"
                  />
                </div>

                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
                  <h3 className="text-sm font-extrabold text-[#1E293B] dark:text-white">
                    Mechanic Trade Points Leaderboard ({pointsSummary.mechanicBreakdown.length})
                  </h3>
                  <DataTable
                    rows={pointsSummary.mechanicBreakdown}
                    rowKey={(m, i) => m.buyerUserId || `${m.buyerName}-${i}`}
                    pageSize={10}
                    initialSortKey="points"
                    emptyTitle="No mechanic sales recorded yet"
                    emptyDescription="Mechanic loyalty points appear automatically when trade invoices are finalized."
                    columns={[
                      {
                        key: 'name',
                        header: 'Mechanic / Garage',
                        sortValue: (m) => m.buyerName,
                        render: (m) => (
                          <div>
                            <span className="font-bold text-[#1E293B] dark:text-white">{m.buyerName}</span>
                            {m.username && (
                              <span className="font-mono text-slate-400 ml-1.5">@{m.username}</span>
                            )}
                          </div>
                        ),
                      },
                      {
                        key: 'orders',
                        header: 'Invoices',
                        align: 'right',
                        sortValue: (m) => m.ordersCount,
                        render: (m) => <span className="font-mono tabular-nums">{m.ordersCount}</span>,
                      },
                      {
                        key: 'spend',
                        header: 'Trade Spend',
                        align: 'right',
                        sortValue: (m) => m.totalSpend,
                        render: (m) => <span className="font-mono tabular-nums">₹{m.totalSpend.toFixed(2)}</span>,
                      },
                      {
                        key: 'points',
                        header: 'Points Earned',
                        align: 'right',
                        sortValue: (m) => m.pointsEarned,
                        render: (m) => (
                          <span className="font-mono tabular-nums font-bold text-[#2563EB] dark:text-blue-400">
                            {m.pointsEarned} pts
                          </span>
                        ),
                      },
                      {
                        key: 'value',
                        header: 'Reward Value',
                        align: 'right',
                        sortValue: (m) => m.rewardValueInr,
                        render: (m) => <span className="font-mono tabular-nums">₹{m.rewardValueInr.toFixed(0)}</span>,
                      },
                    ]}
                  />
                </div>

                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
                  <h3 className="text-sm font-extrabold text-[#1E293B] dark:text-white">
                    Regular Customer Incentives ({pointsSummary.customerBreakdown?.length || 0})
                  </h3>
                  <DataTable
                    rows={pointsSummary.customerBreakdown || []}
                    rowKey={(c, i) => c.buyerUserId || `${c.buyerName}-${i}`}
                    pageSize={10}
                    initialSortKey="points"
                    emptyTitle="No regular customer incentive records yet"
                    emptyDescription="Create Regular Customer IDs under Users & Settings to track repeat buyer points."
                    columns={[
                      {
                        key: 'name',
                        header: 'Customer Name & ID',
                        sortValue: (c) => c.buyerName,
                        render: (c) => (
                          <div>
                            <span className="font-bold text-[#1E293B] dark:text-white">{c.buyerName}</span>
                            <span className="font-mono text-[#2563EB] dark:text-blue-400 ml-1.5">
                              {c.customerCode || c.username}
                            </span>
                          </div>
                        ),
                      },
                      {
                        key: 'orders',
                        header: 'Invoices',
                        align: 'right',
                        sortValue: (c) => c.ordersCount,
                        render: (c) => <span className="font-mono tabular-nums">{c.ordersCount}</span>,
                      },
                      {
                        key: 'spend',
                        header: 'Retail Spend',
                        align: 'right',
                        sortValue: (c) => c.totalSpend,
                        render: (c) => <span className="font-mono tabular-nums">₹{c.totalSpend.toFixed(2)}</span>,
                      },
                      {
                        key: 'points',
                        header: 'Points Earned',
                        align: 'right',
                        sortValue: (c) => c.pointsEarned,
                        render: (c) => (
                          <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                            {c.pointsEarned} pts
                          </span>
                        ),
                      },
                      {
                        key: 'value',
                        header: 'Reward Value',
                        align: 'right',
                        sortValue: (c) => c.rewardValueInr,
                        render: (c) => <span className="font-mono tabular-nums">₹{c.rewardValueInr.toFixed(0)}</span>,
                      },
                    ]}
                  />
                </div>
              </>
            )}
          </div>
        )}

        {/* 6. USERS & SETTINGS TAB */}
        {tab === 'users' && (
          <div className="space-y-6">
            <PageHeader
              title="Users & Settings"
              subtitle="Manage Regular Customer IDs, Mechanic logins, loyalty rules, and Google Sheets owner authentication."
              icon={<Users className="w-5 h-5" />}
            />
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-1.5 inline-grid grid-cols-3 gap-1.5 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => setURole('CUSTOMER')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  uRole === 'CUSTOMER' ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                Regular Customer ID
              </button>
              <button
                type="button"
                onClick={() => setURole('MECHANIC')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  uRole === 'MECHANIC' ? 'bg-[#2563EB] text-white' : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                Mechanic Login
              </button>
              <button
                type="button"
                onClick={() => setURole('STAFF')}
                className={`min-h-[40px] px-4 rounded-lg text-xs font-bold whitespace-nowrap cursor-pointer transition-colors ${
                  uRole === 'STAFF' ? 'bg-[#16A34A] text-white' : 'text-slate-600 dark:text-zinc-400 hover:bg-slate-50 dark:hover:bg-zinc-800'
                }`}
              >
                Staff Login
              </button>
            </div>

            {uRole === 'STAFF' ? (
              <OwnerStaffPanel authHeaders={authHeaders} onBanner={setBanner} />
            ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <form
                onSubmit={handleCreateUser}
                className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4 h-fit"
              >
                <div>
                  <h2 className="text-base font-extrabold text-[#1E293B] dark:text-white flex items-center gap-2">
                    <IdCard className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
                    {uRole === 'CUSTOMER' ? 'Create Regular Customer ID' : 'Create Mechanic Login'}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Issue a Regular Customer ID for repeat buyers or a Trade login for mechanics.
                  </p>
                </div>

              {uRole === 'CUSTOMER' ? (
                <>
                  <InputField
                    label={`Regular Customer ID (Suggested: ${nextCustomerCode})`}
                    value={uCustomerCode}
                    onChange={setUCustomerCode}
                    placeholder={nextCustomerCode}
                  />
                  <InputField
                    label="Customer Full Name"
                    value={uFullName}
                    onChange={setUFullName}
                    placeholder="e.g. Karthik S"
                    required
                  />
                  <InputField
                    label="Mobile / WhatsApp No."
                    type="tel"
                    value={uPhone}
                    onChange={setUPhone}
                    placeholder="e.g. 9876543210"
                    required
                  />
                  <InputField
                    label="Bike / Vehicle Model (Optional)"
                    value={uVehicleModel}
                    onChange={setUVehicleModel}
                    placeholder="e.g. Honda Activa 6G / Splendor"
                  />
                  <InputField
                    label="Customer PIN / Password (min 4 chars)"
                    type="password"
                    value={uPassword}
                    onChange={setUPassword}
                    placeholder="e.g. last 4 digits of phone"
                    required
                  />
                </>
              ) : (
                <>
                  <InputField label="Username" value={uUsername} onChange={setUUsername} placeholder="e.g. suresh_mech" required />
                  <InputField label="Mechanic Full Name" value={uFullName} onChange={setUFullName} placeholder="e.g. Suresh Auto Works" required />
                  <InputField label="Phone" value={uPhone} onChange={setUPhone} placeholder="e.g. 9876500001" />
                  <InputField label="Password (min 4 chars)" type="password" value={uPassword} onChange={setUPassword} required />
                </>
              )}

              <button
                type="submit"
                className="w-full min-h-[46px] rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-bold cursor-pointer"
              >
                {uRole === 'CUSTOMER' ? 'Create Regular Customer ID' : 'Create Mechanic Account'}
              </button>

              {lastCreatedInvite && (
                <div className="pt-4 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      Ready to Share: {lastCreatedInvite.fullName}
                    </span>
                    <button
                      type="button"
                      onClick={() => setLastCreatedInvite(null)}
                      className="text-[11px] font-semibold text-slate-500 hover:underline cursor-pointer"
                    >
                      Dismiss
                    </button>
                  </div>
                  <pre className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-[11px] font-mono whitespace-pre-wrap break-all text-slate-700 dark:text-zinc-300">
                    {lastCreatedInvite.message}
                  </pre>
                  <button
                    type="button"
                    onClick={() => copyShareText(lastCreatedInvite.message, `${lastCreatedInvite.fullName} WhatsApp invite`)}
                    className="w-full min-h-[40px] rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Invite Message for WhatsApp
                  </button>
                </div>
              )}
            </form>

            <div className="lg:col-span-7 space-y-6">
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold flex items-center gap-2">
                      <Link2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                      Easy Share: Phone App Links &amp; Counter QR Codes
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                      Send these links on WhatsApp or scan QR at counter. Opening in Chrome/Safari shows an <strong>Install App</strong> button to save <strong>KMS Auto</strong> directly onto their phone Home Screen (no Play Store needed).
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPortalQr((v) => !v)}
                    className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    {showPortalQr ? 'Hide QR Codes' : 'Show QR Codes'}
                  </button>
                </div>

                {showPortalQr && shareBaseUrl && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-100 dark:border-zinc-800">
                    <div className="flex items-center gap-4">
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200 shrink-0">
                        <QRCodeSVG value={`${shareBaseUrl}/?portal=customer`} size={96} />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">Customer Portal QR</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Scan to check parts, prices, send orders &amp; view ledger.
                        </div>
                        <button
                          type="button"
                          onClick={() => copyShareText(`${shareBaseUrl}/?portal=customer`, 'Customer Portal Link')}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copy Link
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="p-2.5 rounded-xl bg-white border border-slate-200 shrink-0">
                        <QRCodeSVG value={`${shareBaseUrl}/?portal=mechanic`} size={96} />
                      </div>
                      <div className="space-y-1 min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">Mechanic Portal QR</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Scan to sign in with username or mobile no. + trade ledger.
                        </div>
                        <button
                          type="button"
                          onClick={() => copyShareText(`${shareBaseUrl}/?portal=mechanic`, 'Mechanic Portal Link')}
                          className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Copy className="w-3 h-3" />
                          Copy Link
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                <div className="divide-y divide-slate-100 dark:divide-zinc-800 border-t border-slate-100 dark:border-zinc-800">
                  {[
                    {
                      label: 'Customer Catalog & Order Link',
                      hint: 'Opens spare parts search, retail prices & order form',
                      url: `${shareBaseUrl}/?portal=customer`,
                    },
                    {
                      label: 'Customer Ledger Link',
                      hint: 'Opens customer invoice & points ledger directly',
                      url: `${shareBaseUrl}/?portal=customer&tab=ledger`,
                    },
                    {
                      label: 'Mechanic Portal & Ledger Link',
                      hint: 'Opens mechanic trade rate login, calculator & trade ledger',
                      url: `${shareBaseUrl}/?portal=mechanic`,
                    },
                  ].map((item) => (
                    <div key={item.label} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="min-w-0">
                        <div className="text-xs font-bold text-slate-900 dark:text-white">{item.label}</div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">{item.hint}</div>
                        <div className="text-[11px] font-mono text-emerald-700 dark:text-emerald-400 truncate mt-0.5">
                          {item.url}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyShareText(item.url, item.label)}
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy Link
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-bold">Registered Accounts ({filteredAccounts.length})</h2>
                  <div className="flex items-center gap-1.5">
                    {(['ALL', 'CUSTOMER', 'MECHANIC'] as const).map((filterRole) => (
                      <button
                        key={filterRole}
                        type="button"
                        onClick={() => setUserListFilter(filterRole)}
                        className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                          userListFilter === filterRole
                            ? 'bg-[#2563EB] text-white'
                            : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {filterRole === 'ALL' ? 'All' : filterRole === 'CUSTOMER' ? 'Customers' : 'Mechanics'}
                      </button>
                    ))}
                  </div>
                </div>
                <SearchBar
                  value={userQuery}
                  onChange={setUserQuery}
                  placeholder="Search registered accounts by name, ID, username, or phone..."
                  ariaLabel="Search registered accounts"
                />
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {filteredAccounts.map((u) => (
                    <div key={u.User_ID} className="py-3 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <div className="text-sm font-bold flex flex-wrap items-center gap-2">
                          <span>{u.Full_Name}</span>
                          {u.Customer_Code ? (
                            <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                              {u.Customer_Code}
                            </span>
                          ) : (
                            <span className="font-mono text-xs text-slate-500">@{u.Username}</span>
                          )}
                          {u.Customer_Code && (
                            <button
                              type="button"
                              onClick={() => copyPhoneNumber(u.Customer_Code!)}
                              className="text-[11px] font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-zinc-200 inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Copy className="w-3 h-3" />
                              Copy ID
                            </button>
                          )}
                          {u.Role !== 'OWNER' && (
                            <button
                              type="button"
                              onClick={() => {
                                const msg =
                                  u.Role === 'CUSTOMER'
                                    ? `KMS Auto Traders — Customer App\nLink: ${shareBaseUrl}/?portal=customer${
                                        u.Customer_Code ? `&cid=${encodeURIComponent(u.Customer_Code)}` : ''
                                      }\nCustomer ID: ${u.Customer_Code || u.Username}\nInstall as Phone App: Open in Chrome/Safari -> tap "Install App".`
                                    : `KMS Auto Traders — Mechanic App\nLink: ${shareBaseUrl}/?portal=mechanic&user=${encodeURIComponent(
                                        u.Username
                                      )}\nLogin: ${u.Username}${u.Phone ? ` or Mobile ${u.Phone}` : ''}\nInstall as Phone App: Open in Chrome/Safari -> tap "Install App".`;
                                copyShareText(msg, `${u.Full_Name} invite link`);
                              }}
                              className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                            >
                              <Link2 className="w-3 h-3" />
                              Copy Invite
                            </button>
                          )}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-zinc-400 flex flex-wrap items-center gap-2">
                          <span>{u.Role === 'CUSTOMER' ? 'Regular Customer' : u.Role}</span>
                          <span aria-hidden="true">·</span>
                          {u.Phone ? (
                            <a href={`tel:${u.Phone}`} className="font-mono hover:underline">
                              {u.Phone}
                            </a>
                          ) : (
                            <span>No phone</span>
                          )}
                          {u.Vehicle_Model && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>{u.Vehicle_Model}</span>
                            </>
                          )}
                        </div>
                      </div>
                      {u.Role !== 'OWNER' ? (
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setHistoryUser(u)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <History className="w-3 h-3" />
                            History
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingUser(u)}
                            className="min-h-[34px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-900 text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Edit3 className="w-3 h-3" />
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => toggleUserActive(u)}
                            className={`min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold cursor-pointer ${
                              u.Active
                                ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400'
                                : 'bg-slate-100 dark:bg-zinc-800 text-slate-500'
                            }`}
                          >
                            {u.Active ? 'Active' : 'Disabled'}
                          </button>
                        </div>
                      ) : (
                        <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1 shrink-0">
                          <Check className="w-3.5 h-3.5" /> Owner
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>

              <form
                onSubmit={handleSavePointsRules}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
              >
                <div>
                  <h2 className="text-base font-bold flex items-center gap-2">
                    <Award className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Customer &amp; Mechanic Points Calculation Rules
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                    Configure how many loyalty points are awarded per ₹100 spent in Customer and Mechanic billing and calculators.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <InputField
                    label="Customer Points / ₹100"
                    type="number"
                    value={custPtsRateInput}
                    onChange={setCustPtsRateInput}
                    required
                  />
                  <InputField
                    label="Mechanic Points / ₹100"
                    type="number"
                    value={mechPtsRateInput}
                    onChange={setMechPtsRateInput}
                    required
                  />
                  <InputField
                    label="1 Point Value (₹)"
                    type="number"
                    value={pointValInput}
                    onChange={setPointValInput}
                    required
                  />
                </div>
                <button
                  type="submit"
                  className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  Save Points Rules
                </button>
              </form>

              <PublicHomeVisibilityPanel authHeaders={authHeaders} onBanner={setBanner} />

              <form
                onSubmit={handleSaveSettings}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3"
              >
                <h2 className="text-base font-bold">Google Apps Script Web App Connection</h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Save your deployed <span className="font-mono">https://script.google.com/macros/s/.../exec</span> URL to sync products and product images with your private Google Sheet.
                </p>
                <input
                  type="url"
                  value={appsScriptUrl}
                  onChange={(e) => {
                    setAppsScriptUrl(e.target.value);
                    if (sheetsConnectionFeedback) setSheetsConnectionFeedback(null);
                  }}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
                <div className="text-[11px] text-slate-600 dark:text-zinc-400 break-all">
                  <span className="font-semibold">Persisted URL:</span>{' '}
                  <span className="font-mono text-slate-800 dark:text-zinc-200">
                    {savedAppsScriptUrl || 'Not saved yet'}
                  </span>
                  {appsScriptUrl.trim() !== savedAppsScriptUrl.trim() && (
                    <span className="ml-2 text-amber-700 dark:text-amber-400 font-semibold">
                      (Unsaved edit — click Save Connection URL)
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="submit"
                    disabled={savingAppsScriptUrl}
                    className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {savingAppsScriptUrl && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    {savingAppsScriptUrl ? 'Saving...' : 'Save Connection URL'}
                  </button>
                  <button
                    type="button"
                    disabled={testingSheets || !appsScriptUrl.trim()}
                    onClick={handleTestSheetsConnection}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-slate-800 dark:text-zinc-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {testingSheets ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <RefreshCw className="w-3.5 h-3.5" />
                    )}
                    {testingSheets ? 'Testing...' : 'Test Connection'}
                  </button>
                  <button
                    type="button"
                    disabled={pullingSheets || !appsScriptUrl.trim()}
                    onClick={handlePullSheetsProducts}
                    className="min-h-[42px] px-4 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 hover:bg-emerald-100 dark:hover:bg-emerald-950/50 disabled:opacity-50 text-emerald-800 dark:text-emerald-300 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {pullingSheets ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {pullingSheets ? 'Pulling...' : 'Pull Products from Sheet'}
                  </button>
                  <button
                    type="button"
                    disabled={copyingCodeGs}
                    onClick={handleCopyAppsScriptCode}
                    className="min-h-[42px] px-4 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-slate-800 dark:text-zinc-200 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Copy className="w-3.5 h-3.5" />
                    {copyingCodeGs ? 'Copying...' : 'Copy Code.gs'}
                  </button>
                  <button
                    type="button"
                    disabled={downloadingCodeGs}
                    onClick={() => void handleDownloadAppsScriptCode()}
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {downloadingCodeGs ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    {downloadingCodeGs ? 'Downloading...' : 'Download Apps Script v4.2'}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400 leading-relaxed">
                  In your Google Sheet: open <span className="font-semibold">Extensions → Apps Script</span>, paste <span className="font-mono">Code.gs</span>, save, then click <span className="font-semibold">Deploy → Manage deployments → Edit → Version: New version → Deploy</span> (Execute as: Me, Who has access: Anyone).
                </p>
                {sheetsConnectionFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold ${
                      sheetsConnectionFeedback.type === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {sheetsConnectionFeedback.text}
                  </div>
                )}

                <div className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white">
                        Google Sheet Owner Authentication (Private Price Feed)
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Persisted encrypted server session for authenticated <span className="font-mono">getOwnerProducts</span> (<span className="font-mono">Purchase_Price</span> &amp; <span className="font-mono">Mechanic_Price</span>).
                      </p>
                    </div>
                    {sheetsAuthStatus?.connected ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs font-bold text-emerald-700 dark:text-emerald-400">
                          Authenticated (@{sheetsAuthStatus.username || 'owner'})
                        </span>
                        {sheetsAuthStatus.expiresAt > 0 && (
                          <span className="text-[11px] text-slate-500 dark:text-zinc-400">
                            Expires {new Date(sheetsAuthStatus.expiresAt).toLocaleDateString('en-IN')}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={sheetsAuthLoading}
                          onClick={handleDisconnectSheetsAuth}
                          className="min-h-[34px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-bold cursor-pointer"
                        >
                          Logout Session
                        </button>
                      </div>
                    ) : sheetsAuthStatus?.expired || sheetsAuthStatus?.status === 'EXPIRED' ? (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs font-bold text-red-700 dark:text-red-400">
                        Session Expired{sheetsAuthStatus.username ? ` (@${sheetsAuthStatus.username})` : ''}
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-bold text-amber-700 dark:text-amber-400">
                        Not Authenticated
                      </span>
                    )}
                  </div>

                  {!sheetsAuthStatus?.connected && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                        <div className="sm:col-span-4">
                          <InputField
                            label="Sheet Owner Username"
                            value={sheetUsername}
                            onChange={setSheetUsername}
                            placeholder="Owner username or mobile in USERS sheet"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <InputField
                            label="Sheet Owner Password"
                            type="password"
                            value={sheetPassword}
                            onChange={setSheetPassword}
                            placeholder="Password in USERS sheet"
                          />
                        </div>
                        <div className="sm:col-span-4">
                          <button
                            type="button"
                            disabled={sheetsAuthLoading || !sheetUsername.trim() || !sheetPassword}
                            onClick={() => void handleAuthenticateSheetsOwner()}
                            className="w-full min-h-[44px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                          >
                            {sheetsAuthLoading && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            {sheetsAuthLoading ? 'Authenticating...' : 'Authenticate'}
                          </button>
                        </div>
                      </div>

                      <div className="pt-2 border-t border-dashed border-slate-200 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setRecoveryOpen((prev) => !prev);
                            if (!recoveryUsername && sheetUsername) setRecoveryUsername(sheetUsername);
                          }}
                          className="text-[11px] font-bold text-amber-700 dark:text-amber-400 hover:underline cursor-pointer"
                        >
                          {recoveryOpen
                            ? 'Hide One-Time Sheet Owner Password Setup / Recovery'
                            : 'Empty Password_Hash or Salt? Open One-Time Sheet Owner Password Setup / Recovery'}
                        </button>

                        {recoveryOpen && (
                          <div className="mt-2.5 p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20 space-y-3">
                            <p className="text-[11px] text-slate-700 dark:text-zinc-300 leading-relaxed">
                              One-time recovery for an existing active <span className="font-mono font-bold">OWNER</span> row in the <span className="font-mono">USERS</span> tab whose <span className="font-mono">Salt</span> or <span className="font-mono">Password_Hash</span> is empty. Never creates a duplicate account, locks automatically once both fields are populated, and never displays or logs passwords, salts, or hashes.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                              <div className="sm:col-span-8">
                                <InputField
                                  label="Existing OWNER Username / 10-digit Phone"
                                  value={recoveryUsername}
                                  onChange={(val) => {
                                    setRecoveryUsername(val);
                                    setRecoveryStatus(null);
                                    setRecoveryAuthorized(false);
                                  }}
                                  placeholder="Exact Username or 10-digit Phone in USERS tab"
                                />
                              </div>
                              <div className="sm:col-span-4">
                                <button
                                  type="button"
                                  disabled={recoveryChecking || !recoveryUsername.trim()}
                                  onClick={() => void handleCheckOwnerPasswordStatus()}
                                  className="w-full min-h-[44px] px-4 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-60 text-slate-900 dark:text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  {recoveryChecking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                  {recoveryChecking ? 'Checking...' : 'Check Account Status'}
                                </button>
                              </div>
                            </div>

                            {recoveryStatus && (
                              <div className="p-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-[11px] space-y-1.5">
                                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                                  <div>
                                    <div className="text-slate-500 dark:text-zinc-400">Found</div>
                                    <div className="font-bold">{recoveryStatus.found ? 'Yes' : 'No'}</div>
                                  </div>
                                  <div>
                                    <div className="text-slate-500 dark:text-zinc-400">Role</div>
                                    <div className="font-bold">{recoveryStatus.role || '—'}</div>
                                  </div>
                                  <div>
                                    <div className="text-slate-500 dark:text-zinc-400">Active</div>
                                    <div className="font-bold">
                                      {typeof recoveryStatus.active === 'boolean'
                                        ? recoveryStatus.active
                                          ? 'TRUE'
                                          : 'FALSE'
                                        : '—'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-slate-500 dark:text-zinc-400">Salt Populated</div>
                                    <div className="font-bold">
                                      {recoveryStatus.saltPopulated ? 'Yes' : 'Empty'}
                                    </div>
                                  </div>
                                  <div>
                                    <div className="text-slate-500 dark:text-zinc-400">Hash Populated</div>
                                    <div className="font-bold">
                                      {recoveryStatus.hashPopulated ? 'Yes' : 'Empty'}
                                    </div>
                                  </div>
                                </div>
                                {recoveryStatus.message && (
                                  <div className="text-slate-600 dark:text-zinc-300 pt-1">
                                    {recoveryStatus.message}
                                  </div>
                                )}
                              </div>
                            )}

                            {recoveryStatus?.setupEligible && (
                              <div className="space-y-2.5 pt-1">
                                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                  <InputField
                                    label="New Owner Password (min 8 chars)"
                                    type="password"
                                    value={recoveryNewPassword}
                                    onChange={setRecoveryNewPassword}
                                    placeholder="Minimum 8 characters"
                                  />
                                  <InputField
                                    label="Confirm New Owner Password"
                                    type="password"
                                    value={recoveryConfirmPassword}
                                    onChange={setRecoveryConfirmPassword}
                                    placeholder="Re-enter new password"
                                  />
                                </div>
                                <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-zinc-300 cursor-pointer">
                                  <input
                                    type="checkbox"
                                    checked={recoveryAuthorized}
                                    onChange={(e) => setRecoveryAuthorized(e.target.checked)}
                                    className="mt-0.5 rounded border-slate-300"
                                  />
                                  <span>
                                    I authorize setting <span className="font-bold">ONLY</span> the empty <span className="font-mono">Salt</span> and <span className="font-mono">Password_Hash</span> cells on existing <span className="font-mono">OWNER</span> row <span className="font-mono font-bold">@{recoveryStatus.username || recoveryUsername.trim()}</span>.
                                  </span>
                                </label>
                                <button
                                  type="button"
                                  disabled={
                                    recoverySubmitting ||
                                    !recoveryAuthorized ||
                                    recoveryNewPassword.length < 8 ||
                                    recoveryConfirmPassword !== recoveryNewPassword
                                  }
                                  onClick={() => void handleSetupMissingOwnerPassword()}
                                  className="min-h-[42px] px-4 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                                >
                                  {recoverySubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                                  {recoverySubmitting ? 'Saving & Verifying...' : 'Set Missing Owner Password'}
                                </button>
                              </div>
                            )}

                            {recoveryFeedback && (
                              <div
                                className={`p-2.5 rounded-lg border text-[11px] font-semibold ${
                                  recoveryFeedback.type === 'ok'
                                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                                    : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                                }`}
                              >
                                {recoveryFeedback.text}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-dashed border-slate-200 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => {
                            setOwnerResetOpen((prev) => !prev);
                            if (!ownerResetUsername && sheetUsername) setOwnerResetUsername(sheetUsername);
                          }}
                          className="text-[11px] font-bold text-red-700 dark:text-red-400 hover:underline cursor-pointer"
                        >
                          {ownerResetOpen
                            ? 'Hide Reset Google Sheet Owner Password (Lost / Forgotten)'
                            : 'Forgot Existing Google Sheet Owner Password? Open Separate Owner Password Reset'}
                        </button>

                        {ownerResetOpen && (
                          <div className="mt-2.5 p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/50 dark:bg-red-950/20 space-y-3">
                            <p className="text-[11px] text-slate-700 dark:text-zinc-300 leading-relaxed">
                              Separate authorized reset for an existing active <span className="font-mono font-bold">OWNER</span> row whose <span className="font-mono">Salt</span> and <span className="font-mono">Password_Hash</span> are already populated (One-Time Setup stays locked). Updates <span className="font-bold">only</span> those two cells, preserves <span className="font-mono">User_ID</span>, <span className="font-mono">Username</span>, <span className="font-mono">Role</span>, and <span className="font-mono">Active</span>, invalidates all old Google Sheets Owner sessions, and requires signing in again with the new password.
                            </p>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                              <InputField
                                label="Existing OWNER Username / 10-digit Phone"
                                value={ownerResetUsername}
                                onChange={setOwnerResetUsername}
                                placeholder="kmsautotraders"
                              />
                              <InputField
                                label="Current App Owner/Admin Password (Re-auth)"
                                type="password"
                                value={ownerResetCurrentPortalPw}
                                onChange={setOwnerResetCurrentPortalPw}
                                placeholder="Verify your current ERP login"
                              />
                              <InputField
                                label="New Google Sheet Owner Password (min 8 chars)"
                                type="password"
                                value={ownerResetNewPw}
                                onChange={setOwnerResetNewPw}
                                placeholder="Minimum 8 characters"
                              />
                              <InputField
                                label="Confirm New Password"
                                type="password"
                                value={ownerResetConfirmPw}
                                onChange={setOwnerResetConfirmPw}
                                placeholder="Re-enter new password"
                              />
                            </div>

                            <InputField
                              label="Type RESET OWNER PASSWORD to confirm"
                              value={ownerResetPhrase}
                              onChange={setOwnerResetPhrase}
                              placeholder="RESET OWNER PASSWORD"
                            />

                            <label className="flex items-start gap-2 text-[11px] text-slate-700 dark:text-zinc-300 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={ownerResetAuthorized}
                                onChange={(e) => setOwnerResetAuthorized(e.target.checked)}
                                className="mt-0.5 rounded border-slate-300"
                              />
                              <span>
                                I explicitly authorize rotating <span className="font-bold">only</span> <span className="font-mono">Salt</span> and <span className="font-mono">Password_Hash</span> on existing <span className="font-mono">OWNER</span> row <span className="font-mono font-bold">@{ownerResetUsername.trim() || 'kmsautotraders'}</span> and invalidating all old Google Sheets Owner sessions.
                              </span>
                            </label>

                            <button
                              type="button"
                              disabled={
                                ownerResetSubmitting ||
                                !ownerResetAuthorized ||
                                ownerResetPhrase.trim() !== 'RESET OWNER PASSWORD' ||
                                !ownerResetUsername.trim() ||
                                !ownerResetCurrentPortalPw ||
                                ownerResetNewPw.length < 8 ||
                                ownerResetConfirmPw !== ownerResetNewPw
                              }
                              onClick={() => void handleResetOwnerSheetPassword()}
                              className="min-h-[42px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                            >
                              {ownerResetSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              {ownerResetSubmitting ? 'Resetting & Invalidating Sessions...' : 'Reset Owner Password'}
                            </button>

                            {ownerResetFeedback && (
                              <div
                                className={`p-2.5 rounded-lg border text-[11px] font-semibold ${
                                  ownerResetFeedback.type === 'ok'
                                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                                    : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                                }`}
                              >
                                {ownerResetFeedback.text}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </>
                  )}
                </div>
              </form>

              <form

                onSubmit={handleSyncToGoogleSheets}
                className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4"
              >
                <div>
                  <h2 className="text-base font-bold">Push Products &amp; Images to Google Sheet</h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">
                    Uploads any local product photos to your Google Drive (<span className="font-mono">KMS_PRODUCT_IMAGES</span>) and updates the <span className="font-mono">PRODUCTS</span> sheet including <span className="font-mono">Image_URL</span>.
                  </p>
                </div>

                {!appsScriptUrl.trim() && (
                  <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    Paste your deployed Apps Script <span className="font-mono">/exec</span> URL in the Connection box above first, then enter your Owner username and password below to push products &amp; images.
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <InputField
                    label="Google Sheet Owner Username"
                    value={sheetUsername}
                    onChange={setSheetUsername}
                    placeholder="Owner username in USERS sheet"
                    required
                  />
                  <InputField
                    label="Google Sheet Owner Password"
                    type="password"
                    value={sheetPassword}
                    onChange={setSheetPassword}
                    placeholder="Owner password"
                    required
                  />
                </div>
                <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                  Uses the Owner account in your Google Sheet <span className="font-mono">USERS</span> tab (automatically created on first sync if <span className="font-mono">USERS</span> has no Owner yet when running <span className="font-mono">Code.gs v4.1</span>).
                </p>

                {(syncingSheets || syncProgress?.step === 'done') && syncProgress && (
                  <div
                    aria-live="polite"
                    className="pt-3 border-t border-slate-200 dark:border-zinc-800 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 font-semibold text-slate-800 dark:text-zinc-200 min-w-0">
                        {syncProgress.step === 'done' ? (
                          <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-700 dark:text-emerald-400 shrink-0" />
                        )}
                        <span className="truncate">{syncProgress.message}</span>
                      </div>
                      <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                        {syncProgress.percent}%
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-valuenow={syncProgress.percent}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label="Google Sheets synchronization progress"
                      className="w-full h-2 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden"
                    >
                      <svg className="w-full h-full block" preserveAspectRatio="none">
                        <rect
                          x="0"
                          y="0"
                          width={`${syncProgress.percent}%`}
                          height="100%"
                          className="fill-emerald-700 dark:fill-emerald-500 transition-all duration-200"
                        />
                      </svg>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-[11px] font-medium">
                      <div
                        className={`flex items-center gap-1.5 ${
                          syncProgress.step === 'auth'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : 'text-slate-600 dark:text-zinc-300'
                        }`}
                      >
                        {syncProgress.step === 'auth' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        )}
                        <span className="truncate">1. Authorize Owner</span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 ${
                          syncProgress.step === 'images'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : syncProgress.step === 'sheets' || syncProgress.step === 'done'
                              ? 'text-slate-600 dark:text-zinc-300'
                              : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      >
                        {syncProgress.step === 'images' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : syncProgress.step === 'sheets' || syncProgress.step === 'done' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <span className="w-3.5 h-3.5 inline-flex items-center justify-center font-mono text-[10px] shrink-0">
                            ·
                          </span>
                        )}
                        <span className="truncate">
                          2. Upload Photos
                          {typeof syncProgress.total === 'number' && syncProgress.total > 0
                            ? ` (${syncProgress.current ?? 0}/${syncProgress.total})`
                            : ''}
                        </span>
                      </div>
                      <div
                        className={`flex items-center gap-1.5 ${
                          syncProgress.step === 'sheets'
                            ? 'text-emerald-700 dark:text-emerald-400 font-semibold'
                            : syncProgress.step === 'done'
                              ? 'text-slate-600 dark:text-zinc-300'
                              : 'text-slate-400 dark:text-zinc-500'
                        }`}
                      >
                        {syncProgress.step === 'sheets' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />
                        ) : syncProgress.step === 'done' ? (
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                        ) : (
                          <span className="w-3.5 h-3.5 inline-flex items-center justify-center font-mono text-[10px] shrink-0">
                            ·
                          </span>
                        )}
                        <span className="truncate">3. Update Sheet</span>
                      </div>
                    </div>
                  </div>
                )}

                {sheetsSyncFeedback && (
                  <div
                    className={`p-3 rounded-xl border text-xs font-semibold ${
                      sheetsSyncFeedback.type === 'ok'
                        ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                        : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-800 dark:text-red-300'
                    }`}
                  >
                    {sheetsSyncFeedback.text}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={syncingSheets}
                    onClick={() => runSyncToGoogleSheets(2)}
                    className="min-h-[44px] px-4 rounded-xl border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 disabled:opacity-40 text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    Test Sync (2 Products)
                  </button>
                  <button
                    type="submit"
                    disabled={syncingSheets}
                    className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-2 whitespace-nowrap cursor-pointer"
                  >
                    {syncingSheets && <Loader2 className="w-4 h-4 animate-spin" />}
                    {syncingSheets ? 'Syncing to Google Sheet...' : 'Sync Products & Images to Google Sheet'}
                  </button>
                </div>
              </form>
            </div>
          </div>
          )}
          </div>
        )}

        {tab === 'data-safety' && (
          <OwnerDataSafetyPanel
            authHeaders={authHeaders}
            appsScriptUrl={appsScriptUrl}
            onRestoredOrImported={() => {
              void loadAll();
            }}
            onBanner={setBanner}
          />
        )}
        <MechanicPriceImportModal
          open={showMechanicImportModal}
          appsScriptUrl={appsScriptUrl}
          initialSheetUsername={sheetUsername}
          authHeaders={authHeaders}
          onClose={() => setShowMechanicImportModal(false)}
          onSuccess={() => {
            loadAll();
          }}
          onUnauthorized={onLogout}
        />

        {/* Purchase Serial Barcode/QR Scanner */}
        <BarcodeScannerModal
          open={purScannerTargetIdx !== null}
          title="Scan Battery Serial (Purchase Entry)"
          subtitle={
            purScannerTargetIdx === -1
              ? 'Scanned serial fills the next empty unit slot automatically.'
              : `Scanning serial for Unit #${(purScannerTargetIdx ?? 0) + 1}`
          }
          onDetected={(code) => {
            const clean = normalizeSerialNumber(code);
            if (!clean) return;
            const target = purScannerTargetIdx;
            setPurSerialNumbers((prev) => {
              if (target !== null && target >= 0 && target < prev.length) {
                return prev.map((s, i) => (i === target ? clean : s));
              }
              const emptyIdx = prev.findIndex((s) => !s.trim());
              if (emptyIdx !== -1) {
                return prev.map((s, i) => (i === emptyIdx ? clean : s));
              }
              return prev;
            });
            setPurScannerTargetIdx(null);
          }}
          onClose={() => setPurScannerTargetIdx(null)}
        />

        {/* Sale Serial Barcode/QR Scanner */}
        <BarcodeScannerModal
          open={saleScannerProductId !== null}
          title="Scan Battery Serial for Sale"
          subtitle="Scan barcode/QR to select matching available IN_STOCK battery unit."
          onDetected={(code) => {
            const clean = normalizeSerialNumber(code);
            const pid = saleScannerProductId;
            if (!clean || !pid) return;
            const match = availableBatterySerials.find(
              (s) => s.Product_ID === pid && normalizeSerialNumber(s.Serial_Number) === clean
            );
            const cartLine = saleCart.find((l) => l.productId === pid);
            if (!match) {
              setBanner({
                type: 'err',
                text: `Scanned serial "${clean}" is not IN_STOCK for this battery model.`,
              });
            } else if (cartLine) {
              const already = (cartLine.serialNumbers || []).some(
                (sel) => normalizeSerialNumber(sel) === clean
              );
              if (!already) {
                toggleCartBatterySerial(pid, match.Serial_Number, cartLine.quantity);
              }
              setBanner({
                type: 'ok',
                text: `Selected battery serial ${match.Serial_Number} for sale.`,
              });
            }
            setSaleScannerProductId(null);
          }}
          onClose={() => setSaleScannerProductId(null)}
        />

        {/* Finalize Draft Invoice Modal */}
        {finalizingDraftSale && (
          <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs overflow-y-auto p-4 flex items-center justify-center no-print">
            <form
              onSubmit={handleConfirmFinalizeDraft}
              className="w-full max-w-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl overflow-hidden my-6"
            >
              <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Finalize Draft Invoice · {finalizingDraftSale.Invoice_No}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    Buyer: {finalizingDraftSale.Buyer_Name} · Total: ₹
                    {Number(finalizingDraftSale.Total_Amount || 0).toFixed(2)}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setFinalizingDraftSale(null)}
                  className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-zinc-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-5 space-y-4 text-xs max-h-[75vh] overflow-y-auto">
                {draftFinalizeError && (
                  <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 font-semibold">
                    {draftFinalizeError}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Payment Mode</label>
                    <select
                      value={draftFinalizePaymentMode}
                      onChange={(e) => setDraftFinalizePaymentMode(e.target.value)}
                      className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    >
                      <option value="CASH">CASH</option>
                      <option value="UPI">UPI</option>
                      <option value="CREDIT">CREDIT</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold mb-1">Customer Mobile</label>
                    <input
                      type="tel"
                      value={draftFinalizePhone}
                      onChange={(e) => setDraftFinalizePhone(e.target.value)}
                      placeholder="e.g. 9876543210"
                      className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    />
                  </div>
                </div>

                {draftFinalizeLines.map((line, lineIdx) => {
                  const stockSerials = line.isBattery
                    ? availableBatterySerials.filter((s) => s.Product_ID === line.productId)
                    : [];
                  return (
                    <div
                      key={`${line.productId}-${lineIdx}`}
                      className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div>
                          <div className="font-bold">{line.productName}</div>
                          <div className="font-mono text-[11px] text-slate-500">
                            {line.quantity} × ₹{line.unitPrice}
                          </div>
                        </div>
                        {line.isBattery && (
                          <select
                            value={String(line.warrantyMonths)}
                            onChange={(e) => {
                              const wm = Number(e.target.value || 0);
                              setDraftFinalizeLines((prev) =>
                                prev.map((it, i) => (i === lineIdx ? { ...it, warrantyMonths: wm } : it))
                              );
                            }}
                            className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                          >
                            <option value="0">No Warranty</option>
                            <option value="12">12m Warranty</option>
                            <option value="18">18m Warranty</option>
                            <option value="24">24m Warranty</option>
                            <option value="30">30m Warranty</option>
                            <option value="36">36m Warranty</option>
                            <option value="48">48m Warranty</option>
                          </select>
                        )}
                      </div>

                      {line.isBattery && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            Pick {line.quantity} IN_STOCK Serial(s) ({line.serialNumbers.length}/{line.quantity})
                          </div>
                          {stockSerials.length === 0 ? (
                            <div className="text-[11px] text-red-600 dark:text-red-400">
                              No IN_STOCK serials available for this battery. Purchase stock first.
                            </div>
                          ) : (
                            <div className="max-h-36 overflow-y-auto divide-y divide-slate-200 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-lg bg-white dark:bg-zinc-900">
                              {stockSerials.map((s) => {
                                const checked = line.serialNumbers.includes(s.Serial_Number);
                                return (
                                  <label
                                    key={s.Serial_ID}
                                    className="flex items-center justify-between px-2.5 py-1.5 text-[11px] cursor-pointer"
                                  >
                                    <span className="flex items-center gap-2 font-mono font-bold">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={() => {
                                          setDraftFinalizeLines((prev) =>
                                            prev.map((it, i) => {
                                              if (i !== lineIdx) return it;
                                              if (it.serialNumbers.includes(s.Serial_Number)) {
                                                return {
                                                  ...it,
                                                  serialNumbers: it.serialNumbers.filter(
                                                    (x) => x !== s.Serial_Number
                                                  ),
                                                };
                                              }
                                              if (it.serialNumbers.length >= it.quantity) {
                                                return it.quantity === 1
                                                  ? { ...it, serialNumbers: [s.Serial_Number] }
                                                  : it;
                                              }
                                              return {
                                                ...it,
                                                serialNumbers: [...it.serialNumbers, s.Serial_Number],
                                              };
                                            })
                                          );
                                        }}
                                        className="rounded accent-emerald-700"
                                      />
                                      {s.Serial_Number}
                                    </span>
                                    <span className="text-[10px] text-slate-500 font-mono">
                                      {s.Brand} · {s.Purchase_Date}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>

              <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setFinalizingDraftSale(null)}
                  className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={draftFinalizeBusy}
                  className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {draftFinalizeBusy ? 'Finalizing...' : 'Confirm Finalize & Deduct Stock'}
                </button>
              </div>
            </form>
          </div>
        )}

      {/* Printable Sales Invoice Modal */}
      <PrintableSaleInvoiceModal
        sale={printingSale}
        items={printingSale ? saleItems.filter((it) => it.Sale_ID === printingSale.Sale_ID) : []}
        buyerPhone={printingSale ? resolveSaleBuyerPhone(printingSale) : ''}
        onClose={() => setPrintingSale(null)}
      />

      {/* Confirmation Dialogs for Destructive Actions */}
      <ConfirmDialog
        open={confirmDeletePurchase !== null}
        title="Delete Purchase Record?"
        description={
          confirmDeletePurchase
            ? `Delete purchase invoice ${confirmDeletePurchase.invoiceNo}? Stock quantities will be adjusted back accordingly.`
            : ''
        }
        confirmLabel="Delete Purchase"
        busy={deletingPurchase}
        onCancel={() => !deletingPurchase && setConfirmDeletePurchase(null)}
        onConfirm={() => {
          if (confirmDeletePurchase) {
            void handleDeletePurchase(confirmDeletePurchase.id, confirmDeletePurchase.invoiceNo);
          }
        }}
      />

      <ConfirmDialog
        open={confirmDeleteSale !== null}
        title="Delete Sale Invoice?"
        description={
          confirmDeleteSale
            ? `Delete sale invoice ${confirmDeleteSale.invoiceNo}? Inventory stock and battery serial statuses will be restored.`
            : ''
        }
        confirmLabel="Delete Sale Invoice"
        busy={deletingSale}
        onCancel={() => !deletingSale && setConfirmDeleteSale(null)}
        onConfirm={() => {
          if (confirmDeleteSale) {
            void handleDeleteSale(confirmDeleteSale.id, confirmDeleteSale.invoiceNo);
          }
        }}
      />

      <ConfirmDialog
        open={confirmClearLeads}
        title="Clear Customer Search Log?"
        description={`Remove all ${customerSearches.length} logged customer search queries from the lead history?`}
        confirmLabel="Clear Search Log"
        busy={clearingLeads}
        onCancel={() => !clearingLeads && setConfirmClearLeads(false)}
        onConfirm={() => void handleClearSearchLeads()}
      />

      {editingPurchase && (
        <OwnerPurchaseEditModal
          key={editingPurchase.Purchase_ID}
          purchase={editingPurchase}
          products={products}
          authHeaders={authHeaders}
          onClose={() => setEditingPurchase(null)}
          onSaved={(msg) => {
            setBanner({ type: 'ok', text: msg });
            void loadAll();
          }}
          onError={(msg) => setBanner({ type: 'err', text: msg })}
        />
      )}

      {editingSale && (
        <OwnerSaleEditModal
          key={editingSale.Sale_ID}
          sale={editingSale}
          initialItems={saleItems.filter((it) => it.Sale_ID === editingSale.Sale_ID)}
          products={products}
          customers={activeCustomers}
          mechanics={activeMechanics}
          authHeaders={authHeaders}
          onClose={() => setEditingSale(null)}
          onSaved={(msg) => {
            setBanner({ type: 'ok', text: msg });
            void loadAll();
          }}
          onError={(msg) => setBanner({ type: 'err', text: msg })}
        />
      )}

      {editingUser && (
        <OwnerUserEditModal
          key={editingUser.User_ID}
          user={editingUser}
          authHeaders={authHeaders}
          onClose={() => setEditingUser(null)}
          onSaved={(msg) => {
            setBanner({ type: 'ok', text: msg });
            void loadAll();
          }}
          onError={(msg) => setBanner({ type: 'err', text: msg })}
        />
      )}

      {historyUser && (
        <OwnerUserHistoryModal
          key={historyUser.User_ID}
          user={historyUser}
          authHeaders={authHeaders}
          onClose={() => setHistoryUser(null)}
        />
      )}
    </DashboardLayout>
  );
}

function InputField({
  label,
  value,
  onChange,
  type = 'text',
  placeholder,
  required = false,
}: {
  label: string;
  value: string;
  onChange: (val: string) => void;
  type?: string;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <div>
      <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
        {label}
      </label>
      <input
        type={type}
        step={type === 'number' ? 'any' : undefined}
        min={type === 'number' ? '0' : undefined}
        required={required}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
      />
    </div>
  );
}
