import {
  Award,
  Boxes,
  Calendar,
  ClipboardList,
  Eye,
  FilePlus2,
  History,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageSearch,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  ShoppingCart,
  Trash2,
  TrendingUp,
  User,
  UserPlus,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  OrderRequestRecord,
  OrderStatus,
  SaleItemRecord,
  SaleRecord,
  StaffCustomerOption,
  StaffDashboardKpis,
  StaffIncentivePayoutRecord,
  StaffProduct,
  StaffProfile,
  UserSession,
} from '../types';
import { formatInr } from '../utils/currency';
import { extractOrderPayload, normalizeOrderList } from '../utils/orderUtils';

interface StaffDashboardViewProps {
  session: UserSession;
  onLogout: () => void;
}

type StaffMenuId =
  | 'dashboard'
  | 'products'
  | 'stock'
  | 'customer-register'
  | 'order-create'
  | 'sales-entry'
  | 'invoice-create'
  | 'my-orders'
  | 'my-sales'
  | 'daily-sales'
  | 'monthly-sales'
  | 'profile';

interface DraftLine {
  product: StaffProduct;
  quantity: number;
  unitPrice: number;
}

const ORDER_STATUSES: OrderStatus[] = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'READY_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
];

const MENU_ITEMS: Array<{ id: StaffMenuId; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'products', label: 'Product Search', icon: PackageSearch },
  { id: 'stock', label: 'Stock Availability', icon: Boxes },
  { id: 'customer-register', label: 'Customer Registration', icon: UserPlus },
  { id: 'order-create', label: 'Customer Order Creation', icon: ShoppingCart },
  { id: 'sales-entry', label: 'Sales Entry', icon: Receipt },
  { id: 'invoice-create', label: 'Create Sales Invoice', icon: FilePlus2 },
  { id: 'my-orders', label: 'My Orders', icon: ClipboardList },
  { id: 'my-sales', label: 'My Sales History', icon: History },
  { id: 'daily-sales', label: 'My Daily Sales', icon: Calendar },
  { id: 'monthly-sales', label: 'My Monthly Sales', icon: TrendingUp },
  { id: 'profile', label: 'My Profile', icon: User },
];

export function StaffDashboardView({ session, onLogout }: StaffDashboardViewProps) {
  const [activeMenu, setActiveMenu] = useState<StaffMenuId>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [profile, setProfile] = useState<StaffProfile | null>(null);
  const [kpis, setKpis] = useState<StaffDashboardKpis | null>(null);
  const [products, setProducts] = useState<StaffProduct[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [customers, setCustomers] = useState<StaffCustomerOption[]>([]);
  const [orders, setOrders] = useState<OrderRequestRecord[]>([]);
  const [sales, setSales] = useState<SaleRecord[]>([]);
  const [saleItems, setSaleItems] = useState<SaleItemRecord[]>([]);
  const [incentives, setIncentives] = useState<StaffIncentivePayoutRecord[]>([]);
  const [incentivesEnabled, setIncentivesEnabled] = useState(false);

  const [loading, setLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [ordersError, setOrdersError] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Filters
  const [productQuery, setProductQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [stockFilter, setStockFilter] = useState<'ALL' | 'IN' | 'LOW' | 'OUT'>('ALL');
  const [orderDatePreset, setOrderDatePreset] = useState('all');
  const [orderStatusFilter, setOrderStatusFilter] = useState('ALL');
  const [salesDatePreset, setSalesDatePreset] = useState('all');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');

  // Customer Registration state
  const [custName, setCustName] = useState('');
  const [custMobile, setCustMobile] = useState('');
  const [custEmail, setCustEmail] = useState('');
  const [custAddress, setCustAddress] = useState('');
  const [registeringCust, setRegisteringCust] = useState(false);

  // Shared Order / Invoice composer state
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [walkInPhone, setWalkInPhone] = useState('');
  const [pickerSearch, setPickerSearch] = useState('');
  const [cartLines, setCartLines] = useState<DraftLine[]>([]);
  const [gstEnabled, setGstEnabled] = useState(false);
  const [gstRatePct, setGstRatePct] = useState(18);
  const [orderNotes, setOrderNotes] = useState('');
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'CARD' | 'CREDIT'>('CASH');
  const [submittingTx, setSubmittingTx] = useState(false);
  const [printableOrder, setPrintableOrder] = useState<OrderRequestRecord | null>(null);
  const [printableSale, setPrintableSale] = useState<{ sale: SaleRecord; items: SaleItemRecord[] } | null>(null);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [viewingOrder, setViewingOrder] = useState<OrderRequestRecord | null>(null);
  const [linkedOrderId, setLinkedOrderId] = useState<string | null>(null);
  const [linkedOrderNo, setLinkedOrderNo] = useState<string | null>(null);

  const authHeaders = useCallback((): Record<string, string> => {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (session.csrfToken) h['X-CSRF-Token'] = session.csrfToken;
    if (session.token) h.Authorization = `Bearer ${session.token}`;
    return h;
  }, [session.csrfToken, session.token]);

  const parseJsonResponse = useCallback(async <T,>(res: Response): Promise<T & { ok?: boolean; error?: string }> => {
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    const rawText = await res.text();
    if (!contentType.includes('application/json')) {
      if (res.status === 404) {
        throw new Error('Requested Staff API endpoint was not found.');
      }
      throw new Error('Unexpected server response. Please refresh and try again.');
    }
    try {
      return JSON.parse(rawText) as T & { ok?: boolean; error?: string };
    } catch {
      throw new Error('Invalid JSON response from server.');
    }
  }, []);

  const fetchJson = useCallback(
    async <T,>(url: string): Promise<T> => {
      const res = await fetch(url, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        throw new Error('Session expired. Please sign in again.');
      }
      const data = await parseJsonResponse<T>(res);
      if (!res.ok || data.ok === false) {
        throw new Error(data.error || 'Unable to load data.');
      }
      return data;
    },
    [authHeaders, onLogout, parseJsonResponse]
  );

  const loadDashboard = useCallback(async () => {
    setDashboardError(null);
    try {
      const data = await fetchJson<{ profile?: StaffProfile; kpis?: StaffDashboardKpis }>('/api/staff/dashboard');
      if (data.profile) setProfile(data.profile);
      if (data.kpis) setKpis(data.kpis);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load dashboard KPIs.';
      setDashboardError(msg);
      throw err;
    }
  }, [fetchJson]);

  const loadProducts = useCallback(async () => {
    const params = new URLSearchParams();
    if (productQuery.trim()) params.set('q', productQuery.trim());
    if (categoryFilter && categoryFilter !== 'all') params.set('category', categoryFilter);
    const data = await fetchJson<{ products: StaffProduct[]; categories: string[] }>(
      `/api/staff/products?${params.toString()}`
    );
    setProducts(Array.isArray(data.products) ? data.products : []);
    if (Array.isArray(data.categories)) setCategories(data.categories);
  }, [fetchJson, productQuery, categoryFilter]);

  const loadCustomers = useCallback(async () => {
    const data = await fetchJson<{ customers: StaffCustomerOption[] }>('/api/staff/customers');
    setCustomers(Array.isArray(data.customers) ? data.customers : []);
  }, [fetchJson]);

  const loadOrders = useCallback(async () => {
    setOrdersError(null);
    try {
      const params = new URLSearchParams();
      if (orderStatusFilter !== 'ALL') params.set('status', orderStatusFilter);
      if (orderDatePreset !== 'all') params.set('preset', orderDatePreset);
      const data = await fetchJson<{ orders?: unknown }>(`/api/staff/orders?${params.toString()}`);
      setOrders(normalizeOrderList(data.orders));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load orders.';
      setOrdersError(msg);
      setOrders([]);
      throw err;
    }
  }, [fetchJson, orderStatusFilter, orderDatePreset]);

  const loadSales = useCallback(
    async (presetOverride?: string) => {
      const params = new URLSearchParams();
      if (presetOverride) {
        params.set('preset', presetOverride);
      } else if (customFrom && customTo) {
        params.set('from', customFrom);
        params.set('to', customTo);
      } else if (salesDatePreset !== 'all') {
        params.set('preset', salesDatePreset);
      }
      const data = await fetchJson<{ sales: SaleRecord[]; saleItems: SaleItemRecord[] }>(
        `/api/staff/sales?${params.toString()}`
      );
      setSales(Array.isArray(data.sales) ? data.sales : []);
      setSaleItems(Array.isArray(data.saleItems) ? data.saleItems : []);
    },
    [fetchJson, salesDatePreset, customFrom, customTo]
  );

  const loadIncentives = useCallback(async () => {
    const data = await fetchJson<{ enabled: boolean; incentives: StaffIncentivePayoutRecord[] }>(
      '/api/staff/incentives'
    );
    setIncentivesEnabled(Boolean(data.enabled));
    setIncentives(Array.isArray(data.incentives) ? data.incentives : []);
  }, [fetchJson]);

  const refreshActive = useCallback(async () => {
    setLoading(true);
    setBanner(null);
    try {
      await loadDashboard();
      if (activeMenu === 'products' || activeMenu === 'stock') {
        await loadProducts();
      } else if (
        activeMenu === 'customer-register' ||
        activeMenu === 'order-create' ||
        activeMenu === 'sales-entry' ||
        activeMenu === 'invoice-create'
      ) {
        await Promise.all([loadCustomers(), loadProducts()]);
      } else if (activeMenu === 'my-orders') {
        await loadOrders();
      } else if (activeMenu === 'my-sales') {
        await loadSales();
      } else if (activeMenu === 'daily-sales') {
        await loadSales('today');
      } else if (activeMenu === 'monthly-sales') {
        await loadSales('month');
      } else if (activeMenu === 'profile') {
        await loadIncentives();
      }
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to refresh data.' });
    } finally {
      setLoading(false);
    }
  }, [activeMenu, loadDashboard, loadProducts, loadCustomers, loadOrders, loadSales, loadIncentives]);

  useEffect(() => {
    void refreshActive();
  }, [refreshActive]);

  const filteredStockProducts = useMemo(() => {
    return products.filter((p) => {
      const avail = String(p.Availability || '').toLowerCase();
      if (stockFilter === 'IN') return avail === 'in stock';
      if (stockFilter === 'LOW') return avail === 'low stock';
      if (stockFilter === 'OUT') return avail === 'out of stock';
      return true;
    });
  }, [products, stockFilter]);

  const pickerMatches = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return products
      .filter((p) => {
        if (!q) return true;
        return (
          p.Product_Name.toLowerCase().includes(q) ||
          p.SKU.toLowerCase().includes(q) ||
          p.Category.toLowerCase().includes(q)
        );
      })
      .slice(0, 12);
  }, [products, pickerSearch]);

  const cartSummary = useMemo(() => {
    const totalQty = cartLines.reduce((acc, l) => acc + l.quantity, 0);
    const subtotal = Number(
      cartLines.reduce((acc, l) => acc + l.quantity * l.unitPrice, 0).toFixed(2)
    );
    const gstAmount = gstEnabled ? Number(((subtotal * gstRatePct) / 100).toFixed(2)) : 0;
    const grandTotal = Number((subtotal + gstAmount).toFixed(2));
    return { totalQty, subtotal, gstAmount, grandTotal };
  }, [cartLines, gstEnabled, gstRatePct]);

  const salesSummary = useMemo(() => {
    const finalized = sales.filter((s) => !s.Status || s.Status === 'FINALIZED');
    return {
      count: finalized.length,
      total: Number(finalized.reduce((acc, s) => acc + Number(s.Total_Amount || 0), 0).toFixed(2)),
    };
  }, [sales]);

  function addProductToCart(p: StaffProduct) {
    if (p.Current_Stock <= 0) {
      setBanner({ type: 'err', text: `${p.Product_Name} is currently out of stock.` });
      return;
    }
    setCartLines((prev) => {
      const existing = prev.find((l) => l.product.Product_ID === p.Product_ID);
      if (existing) {
        if (existing.quantity + 1 > p.Current_Stock) return prev;
        return prev.map((l) =>
          l.product.Product_ID === p.Product_ID ? { ...l, quantity: l.quantity + 1 } : l
        );
      }
      return [
        ...prev,
        {
          product: p,
          quantity: 1,
          unitPrice: Number(p.Retail_Price || p.MRP || 0),
        },
      ];
    });
  }

  function updateCartQty(productId: string, nextQty: number) {
    setCartLines((prev) =>
      prev.map((l) => {
        if (l.product.Product_ID !== productId) return l;
        const clamped = Math.max(1, Math.min(l.product.Current_Stock || 1, Math.floor(nextQty || 1)));
        return { ...l, quantity: clamped };
      })
    );
  }

  function removeCartLine(productId: string) {
    setCartLines((prev) => prev.filter((l) => l.product.Product_ID !== productId));
  }

  async function handleRegisterCustomer(e: FormEvent) {
    e.preventDefault();
    setRegisteringCust(true);
    setBanner(null);
    try {
      const res = await fetch('/api/staff/customers', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: custName.trim(),
          mobile: custMobile.trim(),
          email: custEmail.trim(),
          address: custAddress.trim(),
        }),
      });
      const data = await parseJsonResponse<{ customer?: StaffCustomerOption }>(res);
      if (!res.ok || !data.ok || !data.customer) {
        throw new Error(data.error || 'Could not register customer.');
      }
      const created: StaffCustomerOption = data.customer;
      setCustomers((prev) => [created, ...prev]);
      setSelectedCustomerId(created.User_ID);
      setCustName('');
      setCustMobile('');
      setCustEmail('');
      setCustAddress('');
      setBanner({
        type: 'ok',
        text: `Customer registered: ${created.Customer_Code} (${created.Full_Name}). Ready to select in Orders & Sales.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Registration failed.' });
    } finally {
      setRegisteringCust(false);
    }
  }

  async function handleCreateOrder(e: FormEvent) {
    e.preventDefault();
    if (cartLines.length === 0) {
      setBanner({ type: 'err', text: 'Add at least one product to create an order.' });
      return;
    }
    setSubmittingTx(true);
    setBanner(null);
    try {
      const selectedCustomer = customers.find((c) => c.User_ID === selectedCustomerId);
      const idempotencyKey = `ORD-${session.userId}-${Date.now()}`;
      const res = await fetch('/api/staff/orders', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          customerId: selectedCustomer?.User_ID || undefined,
          customerName: selectedCustomer?.Full_Name || walkInName.trim() || 'Walk-in Customer',
          customerPhone: selectedCustomer?.Phone || walkInPhone.trim(),
          notes: orderNotes.trim(),
          gstEnabled,
          gstRatePct,
          idempotencyKey,
          items: cartLines.map((l) => ({
            productId: l.product.Product_ID,
            quantity: l.quantity,
          })),
        }),
      });
      const data = await parseJsonResponse<Record<string, unknown>>(res);
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Order creation failed.');
      const created = extractOrderPayload(data);
      if (!created) {
        throw new Error('Order was created, but the server returned an incomplete order record.');
      }
      setPrintableOrder(created);
      setOrders((prev) => [created, ...prev.filter((o) => o && o.Order_ID !== created.Order_ID)]);
      setCartLines([]);
      setOrderNotes('');
      setBanner({
        type: 'ok',
        text: `Order created: ${created.Order_No}. Stock is reserved only upon invoice finalization.`,
      });
      void loadDashboard().catch(() => undefined);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Order failed.' });
    } finally {
      setSubmittingTx(false);
    }
  }

  async function handleConvertOrderToSale(order: OrderRequestRecord) {
    setBanner(null);
    try {
      let currentProducts = products;
      let currentCustomers = customers;
      if (currentProducts.length === 0 || currentCustomers.length === 0) {
        const [prodData, custData] = await Promise.all([
          fetchJson<{ products: StaffProduct[]; categories?: string[] }>('/api/staff/products'),
          fetchJson<{ customers: StaffCustomerOption[] }>('/api/staff/customers'),
        ]);
        currentProducts = Array.isArray(prodData.products) ? prodData.products : [];
        currentCustomers = Array.isArray(custData.customers) ? custData.customers : [];
        setProducts(currentProducts);
        setCustomers(currentCustomers);
      }

      const items = Array.isArray(order.Items) ? order.Items : [];
      const nextCart: DraftLine[] = [];
      const skipped: string[] = [];

      for (const it of items) {
        const prod = currentProducts.find((p) => p.Product_ID === it.Product_ID);
        if (!prod || prod.Current_Stock <= 0) {
          skipped.push(it.Product_Name || it.Product_ID);
          continue;
        }
        const qty = Math.max(1, Math.min(prod.Current_Stock, Math.floor(it.Quantity || 1)));
        nextCart.push({
          product: prod,
          quantity: qty,
          unitPrice: Number(prod.Retail_Price || prod.MRP || it.Unit_Price || 0),
        });
      }

      if (order.Buyer_User_ID && currentCustomers.some((c) => c.User_ID === order.Buyer_User_ID)) {
        setSelectedCustomerId(order.Buyer_User_ID);
        setWalkInName('');
        setWalkInPhone('');
      } else {
        setSelectedCustomerId('');
        setWalkInName(order.Buyer_Name || '');
        setWalkInPhone(order.Contact_Phone || '');
      }

      setCartLines(nextCart);
      setGstEnabled(Boolean(order.Gst_Enabled));
      setLinkedOrderId(order.Order_ID);
      setLinkedOrderNo(order.Order_No);
      setViewingOrder(null);
      setPrintableOrder(null);
      setActiveMenu('invoice-create');
      setBanner({
        type: nextCart.length === 0 ? 'err' : 'ok',
        text:
          nextCart.length === 0
            ? `Order ${order.Order_No} items are currently out of stock. Add available products manually.`
            : skipped.length > 0
              ? `Loaded Order ${order.Order_No} for billing (${skipped.join(', ')} skipped due to zero stock).`
              : `Loaded Order ${order.Order_No} into Sales Invoice. Review and click Finalize Sales Invoice.`,
      });
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load order into billing.' });
    }
  }

  async function handleCreateSaleInvoice(e: FormEvent) {
    e.preventDefault();
    if (cartLines.length === 0) {
      setBanner({ type: 'err', text: 'Add at least one product to create a sales invoice.' });
      return;
    }
    setSubmittingTx(true);
    setBanner(null);
    try {
      const selectedCustomer = customers.find((c) => c.User_ID === selectedCustomerId);
      const idempotencyKey = `SAL-${session.userId}-${Date.now()}`;
      const res = await fetch('/api/staff/sales', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          buyerUserId: selectedCustomer?.User_ID || undefined,
          buyerName: selectedCustomer?.Full_Name || walkInName.trim() || 'Walk-in Customer',
          buyerPhone: selectedCustomer?.Phone || walkInPhone.trim(),
          paymentMode,
          gstEnabled,
          gstRatePct,
          idempotencyKey,
          ...(linkedOrderId ? { orderId: linkedOrderId } : {}),
          items: cartLines.map((l) => ({
            productId: l.product.Product_ID,
            quantity: l.quantity,
            unitPrice: l.unitPrice,
          })),
        }),
      });
      const data = await parseJsonResponse<{
        sale?: SaleRecord;
        saleItems?: SaleItemRecord[];
        convertedOrder?: unknown;
      }>(res);
      if (!res.ok || !data?.ok || !data?.sale) {
        throw new Error(data?.error || 'Unable to create sales invoice.');
      }
      setPrintableSale({
        sale: data.sale,
        items: Array.isArray(data.saleItems) ? data.saleItems : [],
      });
      const converted = extractOrderPayload(data.convertedOrder ? { order: data.convertedOrder } : null);
      if (converted) {
        setOrders((prev) =>
          prev.map((o) => (o && o.Order_ID === converted.Order_ID ? converted : o)).filter(Boolean)
        );
      }
      const wasOrderNo = linkedOrderNo;
      setLinkedOrderId(null);
      setLinkedOrderNo(null);
      setCartLines([]);
      setBanner({
        type: 'ok',
        text: wasOrderNo
          ? `Sales invoice finalized: ${data.sale.Invoice_No}. Order ${wasOrderNo} marked COMPLETED.`
          : `Sales invoice finalized: ${data.sale.Invoice_No}. Stock updated.`,
      });
      await Promise.all([loadDashboard(), loadProducts()]);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Sale entry failed.' });
    } finally {
      setSubmittingTx(false);
    }
  }

  async function handleUpdateOrderStatus(orderId: string, status: OrderStatus) {
    setBusyOrderId(orderId);
    setBanner(null);
    try {
      const res = await fetch(`/api/staff/orders/${encodeURIComponent(orderId)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ status }),
      });
      const data = await parseJsonResponse<Record<string, unknown>>(res);
      if (!res.ok || !data?.ok) throw new Error(data?.error || 'Failed to update order status.');
      const updated = extractOrderPayload(data);
      if (updated) {
        setOrders((prev) => prev.map((o) => (o && o.Order_ID === orderId ? updated : o)).filter(Boolean));
        if (viewingOrder && viewingOrder.Order_ID === orderId) {
          setViewingOrder(updated);
        }
        setBanner({ type: 'ok', text: `Order ${updated.Order_No} updated to ${updated.Status}.` });
      } else {
        await loadOrders();
        setBanner({ type: 'ok', text: `Order ${orderId} updated to ${status}.` });
      }
      void loadDashboard().catch(() => undefined);
    } catch (err) {
      setBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyOrderId(null);
    }
  }

  const staffCodeLabel = profile?.Staff_Code || session.staffCode || 'STAFF';
  const todayLabel = new Date().toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });

  const renderSidebarContent = () => (
    <nav className="p-3 space-y-1">
      {MENU_ITEMS.map((item) => {
        const Icon = item.icon;
        const active = activeMenu === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              setActiveMenu(item.id);
              setMobileMenuOpen(false);
              setBanner(null);
            }}
            className={`w-full min-h-[38px] px-3 rounded-lg text-xs font-semibold flex items-center gap-2.5 text-left transition-colors cursor-pointer ${
              active
                ? 'bg-[#12345A] text-white'
                : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-800'
            }`}
          >
            <Icon className="w-4 h-4 shrink-0" />
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const isOrderComposer = activeMenu === 'order-create';
  const isSaleComposer = activeMenu === 'sales-entry' || activeMenu === 'invoice-create';

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex flex-col">
      {/* Top Header */}
      <header className="sticky top-0 z-30 h-16 bg-white dark:bg-zinc-900 border-b border-slate-200 dark:border-zinc-800 px-4 flex items-center justify-between gap-3 print:hidden">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open menu"
            className="lg:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 cursor-pointer"
          >
            <Menu className="w-4 h-4" />
          </button>
          <img
            src="/src/assets/images/kms_auto_logo_1796019998166.jpg"
            alt="KMS AUTO TRADERS"
            className="h-9 w-9 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
          />
          <div className="min-w-0">
            <div className="text-sm font-extrabold truncate text-[#065295] dark:text-[#5EA8EC]">
              {session.fullName}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono truncate">
              {staffCodeLabel} · {todayLabel}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void refreshActive()}
            aria-label="Refresh"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={onLogout}
            className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span className="hidden sm:inline">Logout</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 min-h-0">
        {/* Desktop Sidebar */}
        <aside className="hidden lg:block w-60 shrink-0 bg-white dark:bg-zinc-900 border-r border-slate-200 dark:border-zinc-800 overflow-y-auto print:hidden">
          {renderSidebarContent()}
        </aside>

        {/* Mobile Drawer */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 lg:hidden flex print:hidden">
            <div
              className="fixed inset-0 bg-slate-950/50"
              onClick={() => setMobileMenuOpen(false)}
            />
            <div className="relative z-10 w-64 max-w-[82vw] bg-white dark:bg-zinc-900 h-full overflow-y-auto border-r border-slate-200 dark:border-zinc-800">
              <div className="h-14 px-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between">
                <span className="text-xs font-extrabold text-[#065295]">Staff Portal Menu</span>
                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  aria-label="Close menu"
                  className="p-1.5 rounded-lg cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              {renderSidebarContent()}
            </div>
          </div>
        )}

        {/* Main Content */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 space-y-5 overflow-y-auto">
          {banner && (
            <div
              role={banner.type === 'err' ? 'alert' : 'status'}
              className={`p-3.5 rounded-xl border text-xs font-semibold print:hidden ${
                banner.type === 'ok'
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900 text-red-700 dark:text-red-300'
              }`}
            >
              {banner.text}
            </div>
          )}

          {/* 1. DASHBOARD */}
          {activeMenu === 'dashboard' && (
            <div className="space-y-5">
              <div className="p-3.5 rounded-xl border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-xs text-[#12345A] dark:text-blue-200 font-medium">
                Sales Entry &amp; Customer Order Portal — Purchase pricing, supplier costs, and profit reports are restricted to the Owner Portal.
              </div>
              {dashboardError && (
                <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-red-700 dark:text-red-300">{dashboardError}</span>
                  <button
                    type="button"
                    onClick={() => void refreshActive()}
                    className="min-h-[32px] px-3 rounded-lg bg-red-600 text-white font-bold cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
              {loading && !kpis ? (
                <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                  {Array.from({ length: 6 }).map((_, idx) => (
                    <div
                      key={idx}
                      className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 animate-pulse space-y-2"
                    >
                      <div className="h-3 w-24 rounded bg-slate-200 dark:bg-zinc-800" />
                      <div className="h-7 w-20 rounded bg-slate-200 dark:bg-zinc-800" />
                    </div>
                  ))}
                </div>
              ) : (
              <div className="grid grid-cols-2 lg:grid-cols-3 gap-4">
                {[
                  { label: "Today's Sales", value: formatInr(kpis?.todaySales ?? 0), accent: 'text-emerald-700 dark:text-emerald-400' },
                  { label: "Today's Invoices", value: String(kpis?.todayInvoiceCount ?? 0), accent: '' },
                  { label: "Today's Orders", value: String(kpis?.todayOrders ?? 0), accent: 'text-[#065295] dark:text-[#5EA8EC]' },
                  { label: 'Pending Orders', value: String(kpis?.pendingOrders ?? 0), accent: 'text-amber-600 dark:text-amber-400' },
                  { label: 'Monthly Sales', value: formatInr(kpis?.monthlySales ?? 0), accent: 'text-emerald-700 dark:text-emerald-400' },
                  { label: 'Monthly Orders', value: String(kpis?.monthlyOrderCount ?? 0), accent: '' },
                ].map((card) => (
                  <div
                    key={card.label}
                    className="p-5 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800"
                  >
                    <div className="text-xs text-slate-500 dark:text-zinc-400">{card.label}</div>
                    <div className={`text-2xl font-extrabold font-mono tabular-nums mt-1 ${card.accent}`}>
                      {card.value}
                    </div>
                  </div>
                ))}
              </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setActiveMenu('order-create')}
                  className="p-4 rounded-xl bg-[#12345A] text-white text-left hover:opacity-95 cursor-pointer"
                >
                  <ShoppingCart className="w-5 h-5 mb-2" />
                  <div className="text-sm font-bold">New Customer Order</div>
                  <div className="text-[11px] opacity-80">Generate KMS-ORD receipt without deducting stock</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMenu('invoice-create')}
                  className="p-4 rounded-xl bg-[#16A34A] text-white text-left hover:opacity-95 cursor-pointer"
                >
                  <FilePlus2 className="w-5 h-5 mb-2" />
                  <div className="text-sm font-bold">Create Sales Invoice</div>
                  <div className="text-[11px] opacity-80">GST or Non-GST billing with live stock deduction</div>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveMenu('customer-register')}
                  className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-left hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
                >
                  <UserPlus className="w-5 h-5 mb-2 text-[#065295] dark:text-[#5EA8EC]" />
                  <div className="text-sm font-bold">Register Customer</div>
                  <div className="text-[11px] text-slate-500">Auto-assign KMS-C ID for orders &amp; sales</div>
                </button>
              </div>
            </div>
          )}

          {/* 2 & 3. PRODUCT SEARCH & STOCK AVAILABILITY */}
          {(activeMenu === 'products' || activeMenu === 'stock') && (
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="search"
                    value={productQuery}
                    onChange={(e) => setProductQuery(e.target.value)}
                    placeholder="Search by product name, SKU, brand, or category..."
                    className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </div>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                >
                  <option value="all">All Categories</option>
                  {categories.map((cat) => (
                    <option key={cat} value={cat}>{cat}</option>
                  ))}
                </select>
                {activeMenu === 'stock' && (
                  <select
                    value={stockFilter}
                    onChange={(e) => setStockFilter(e.target.value as 'ALL' | 'IN' | 'LOW' | 'OUT')}
                    className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                  >
                    <option value="ALL">All Stock Status</option>
                    <option value="IN">In Stock</option>
                    <option value="LOW">Low Stock</option>
                    <option value="OUT">Out of Stock</option>
                  </select>
                )}
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 font-bold">Product</th>
                      <th className="px-4 py-3 font-bold">SKU</th>
                      <th className="px-4 py-3 font-bold">Category</th>
                      <th className="px-4 py-3 font-bold text-right">MRP</th>
                      <th className="px-4 py-3 font-bold text-right">Retail Price</th>
                      <th className="px-4 py-3 font-bold text-right">Stock</th>
                      <th className="px-4 py-3 font-bold">Availability</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredStockProducts.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                          No matching products found.
                        </td>
                      </tr>
                    ) : (
                      filteredStockProducts.map((p) => (
                        <tr key={p.Product_ID} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                          <td className="px-4 py-3">
                            <div className="flex items-center gap-2.5">
                              {p.Image_URL ? (
                                <img
                                  src={p.Image_URL}
                                  alt={p.Product_Name}
                                  className="w-9 h-9 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-slate-100 dark:bg-zinc-800 shrink-0" />
                              )}
                              <div>
                                <div className="font-semibold">{p.Product_Name}</div>
                                <div className="text-[11px] text-slate-500">{p.Brand}</div>
                              </div>
                            </div>
                          </td>
                          <td className="px-4 py-3 font-mono text-slate-500">{p.SKU}</td>
                          <td className="px-4 py-3 text-slate-500">{p.Category}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums">{formatInr(p.MRP)}</td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                            {formatInr(p.Retail_Price)}
                          </td>
                          <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">{p.Current_Stock}</td>
                          <td className="px-4 py-3 font-semibold">{p.Availability}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 4. CUSTOMER REGISTRATION */}
          {activeMenu === 'customer-register' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              <form
                onSubmit={handleRegisterCustomer}
                className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 h-fit"
              >
                <div>
                  <h2 className="text-base font-extrabold">Register New Customer</h2>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Creates a customer account instantly with an auto-generated Customer ID (no OTP required). Account verification remains pending Owner approval.
                  </p>
                </div>
                <label className="block text-xs space-y-1">
                  <span className="font-semibold">Customer Name *</span>
                  <input
                    required
                    value={custName}
                    onChange={(e) => setCustName(e.target.value)}
                    placeholder="e.g. Karthik S"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-semibold">Mobile Number (10-digit) *</span>
                  <input
                    required
                    type="tel"
                    value={custMobile}
                    onChange={(e) => setCustMobile(e.target.value)}
                    placeholder="e.g. 9876543210"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-semibold">Email (Optional)</span>
                  <input
                    type="email"
                    value={custEmail}
                    onChange={(e) => setCustEmail(e.target.value)}
                    placeholder="customer@example.com"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </label>
                <label className="block text-xs space-y-1">
                  <span className="font-semibold">Address (Optional)</span>
                  <input
                    value={custAddress}
                    onChange={(e) => setCustAddress(e.target.value)}
                    placeholder="Street, Town"
                    className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                </label>
                <button
                  type="submit"
                  disabled={registeringCust}
                  className="w-full min-h-[42px] rounded-lg bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {registeringCust ? 'Registering...' : 'Register Customer'}
                </button>
              </form>

              <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <div className="p-4 border-b border-slate-100 dark:border-zinc-800 text-xs font-bold">
                  Registered Customers ({customers.length})
                </div>
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 font-bold">Customer ID</th>
                      <th className="px-4 py-3 font-bold">Name</th>
                      <th className="px-4 py-3 font-bold">Mobile</th>
                      <th className="px-4 py-3 font-bold">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {customers.slice(0, 50).map((c) => (
                      <tr key={c.User_ID}>
                        <td className="px-4 py-2.5 font-mono font-bold text-[#065295]">{c.Customer_Code}</td>
                        <td className="px-4 py-2.5 font-semibold">{c.Full_Name}</td>
                        <td className="px-4 py-2.5 font-mono">{c.Phone}</td>
                        <td className="px-4 py-2.5 text-[11px] font-semibold">{c.Verification_Status}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            </div>
          )}

          {/* 5, 6 & 7. ORDER CREATION & SALES INVOICE COMPOSER */}
          {(isOrderComposer || isSaleComposer) && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 print:hidden">
              <div className="lg:col-span-7 space-y-4">
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-sm font-extrabold">
                      {isOrderComposer ? 'Create Customer Order' : 'Create Sales Invoice'}
                    </h2>
                    {isSaleComposer && linkedOrderId && linkedOrderNo && (
                      <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        <span>Billing Order {linkedOrderNo}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setLinkedOrderId(null);
                            setLinkedOrderNo(null);
                          }}
                          aria-label="Detach linked order"
                          className="hover:opacity-75 cursor-pointer"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <select
                      value={selectedCustomerId}
                      onChange={(e) => setSelectedCustomerId(e.target.value)}
                      className="sm:col-span-3 min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    >
                      <option value="">Walk-in Customer (or select registered customer)</option>
                      {customers.map((c) => (
                        <option key={c.User_ID} value={c.User_ID}>
                          {c.Customer_Code} · {c.Full_Name} ({c.Phone})
                        </option>
                      ))}
                    </select>
                    {!selectedCustomerId && (
                      <>
                        <input
                          value={walkInName}
                          onChange={(e) => setWalkInName(e.target.value)}
                          placeholder="Customer Name"
                          className="sm:col-span-2 min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                        />
                        <input
                          value={walkInPhone}
                          onChange={(e) => setWalkInPhone(e.target.value)}
                          placeholder="Mobile (Optional)"
                          className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </>
                    )}
                  </div>
                </div>

                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 space-y-3">
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="search"
                      value={pickerSearch}
                      onChange={(e) => setPickerSearch(e.target.value)}
                      placeholder="Search product by name or SKU to add..."
                      className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    />
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-72 overflow-y-auto">
                    {pickerMatches.map((p) => (
                      <div key={p.Product_ID} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{p.Product_Name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {p.SKU} · Stock: {p.Current_Stock} · Retail: {formatInr(p.Retail_Price)}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={p.Current_Stock <= 0}
                          onClick={() => addProductToCart(p)}
                          className="min-h-[32px] px-3 rounded-lg bg-[#12345A] disabled:opacity-40 text-white text-[11px] font-bold inline-flex items-center gap-1 shrink-0 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          Add
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <form
                onSubmit={isOrderComposer ? handleCreateOrder : handleCreateSaleInvoice}
                className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4 h-fit"
              >
                <h3 className="text-sm font-extrabold">
                  {isOrderComposer ? 'Order Summary' : 'Invoice Summary'} ({cartSummary.totalQty} items)
                </h3>

                <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-64 overflow-y-auto text-xs">
                  {cartLines.length === 0 ? (
                    <div className="py-6 text-center text-slate-500">Add products from the left to begin.</div>
                  ) : (
                    cartLines.map((l) => (
                      <div key={l.product.Product_ID} className="py-2.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold truncate">{l.product.Product_Name}</div>
                          <div className="text-[11px] text-slate-500 font-mono">
                            {formatInr(l.unitPrice)} × {l.quantity} (Avail {l.product.Current_Stock})
                          </div>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min={1}
                            max={l.product.Current_Stock}
                            value={l.quantity}
                            onChange={(e) => updateCartQty(l.product.Product_ID, Number(e.target.value))}
                            className="w-16 min-h-[32px] px-2 rounded border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs text-right"
                          />
                          <button
                            type="button"
                            onClick={() => removeCartLine(l.product.Product_ID)}
                            aria-label="Remove item"
                            className="p-1.5 text-red-600 hover:bg-red-50 rounded cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="border-t border-slate-100 dark:border-zinc-800 pt-3 space-y-2.5 text-xs">
                  <div className="flex items-center justify-between">
                    <label className="inline-flex items-center gap-2 font-semibold cursor-pointer">
                      <input
                        type="checkbox"
                        checked={gstEnabled}
                        onChange={(e) => setGstEnabled(e.target.checked)}
                        className="accent-[#16A34A]"
                      />
                      Apply GST
                    </label>
                    {gstEnabled && (
                      <select
                        value={gstRatePct}
                        onChange={(e) => setGstRatePct(Number(e.target.value))}
                        className="min-h-[32px] px-2 rounded border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                      >
                        <option value={5}>5%</option>
                        <option value={12}>12%</option>
                        <option value={18}>18%</option>
                        <option value={28}>28%</option>
                      </select>
                    )}
                  </div>

                  {isSaleComposer && (
                    <label className="block space-y-1">
                      <span className="font-semibold">Payment Mode</span>
                      <select
                        value={paymentMode}
                        onChange={(e) => setPaymentMode(e.target.value as 'CASH' | 'UPI' | 'CARD' | 'CREDIT')}
                        className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                      >
                        <option value="CASH">Cash</option>
                        <option value="UPI">UPI</option>
                        <option value="CARD">Card</option>
                        <option value="CREDIT">Credit</option>
                      </select>
                    </label>
                  )}

                  {isOrderComposer && (
                    <input
                      value={orderNotes}
                      onChange={(e) => setOrderNotes(e.target.value)}
                      placeholder="Order notes (optional)"
                      className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                    />
                  )}

                  <div className="space-y-1 font-mono tabular-nums pt-2 border-t border-slate-100 dark:border-zinc-800">
                    <div className="flex justify-between">
                      <span className="text-slate-500">Subtotal</span>
                      <span>{formatInr(cartSummary.subtotal)}</span>
                    </div>
                    {gstEnabled && (
                      <div className="flex justify-between">
                        <span className="text-slate-500">GST ({gstRatePct}%)</span>
                        <span>{formatInr(cartSummary.gstAmount)}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-base font-extrabold pt-1">
                      <span>Grand Total</span>
                      <span className="text-emerald-700 dark:text-emerald-400">{formatInr(cartSummary.grandTotal)}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingTx || cartLines.length === 0}
                  className="w-full min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold cursor-pointer"
                >
                  {submittingTx
                    ? 'Submitting...'
                    : isOrderComposer
                      ? 'Submit Customer Order'
                      : 'Finalize Sales Invoice'}
                </button>
              </form>
            </div>
          )}

          {/* Printable Receipt / Invoice preview */}
          {(printableOrder || printableSale) && (isOrderComposer || isSaleComposer) && (
            <div className="bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2 print:hidden">
                <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
                  {printableOrder ? `Order Receipt Ready: ${printableOrder.Order_No}` : `Invoice Ready: ${printableSale?.sale.Invoice_No}`}
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[34px] px-3 rounded-lg bg-[#12345A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPrintableOrder(null);
                      setPrintableSale(null);
                    }}
                    className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
              <div className="text-xs font-mono space-y-1">
                <div className="font-extrabold text-sm">KMS AUTO TRADERS</div>
                <div>
                  {printableOrder ? `Order No: ${printableOrder.Order_No}` : `Invoice No: ${printableSale?.sale.Invoice_No}`}
                </div>
                <div>
                  Customer: {printableOrder ? printableOrder.Buyer_Name : printableSale?.sale.Buyer_Name}
                </div>
                <div>
                  Handled By: {session.fullName} ({staffCodeLabel})
                </div>
                <div className="font-extrabold pt-1">
                  Total: {formatInr(printableOrder ? printableOrder.Total_Amount : (printableSale?.sale.Total_Amount ?? 0))}
                </div>
              </div>
            </div>
          )}

          {/* 8. MY ORDERS */}
          {activeMenu === 'my-orders' && (
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden print:hidden">
              <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-wrap gap-2.5 items-center justify-between">
                <div className="flex flex-wrap gap-2.5 items-center">
                  <select
                    value={orderDatePreset}
                    onChange={(e) => setOrderDatePreset(e.target.value)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  >
                    <option value="all">All Dates</option>
                    <option value="today">Today</option>
                    <option value="yesterday">Yesterday</option>
                    <option value="week">This Week</option>
                    <option value="month">This Month</option>
                  </select>
                  <select
                    value={orderStatusFilter}
                    onChange={(e) => setOrderStatusFilter(e.target.value)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  >
                    <option value="ALL">All Status</option>
                    {ORDER_STATUSES.map((st) => (
                      <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                    ))}
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveMenu('order-create')}
                  className="min-h-[36px] px-3 rounded-lg bg-[#12345A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Order
                </button>
              </div>
              {ordersError && (
                <div className="m-4 p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 flex items-center justify-between gap-3 text-xs">
                  <span className="font-semibold text-red-700 dark:text-red-300">{ordersError}</span>
                  <button
                    type="button"
                    onClick={() => void loadOrders().catch(() => undefined)}
                    className="min-h-[30px] px-2.5 rounded-lg bg-red-600 text-white font-bold cursor-pointer shrink-0"
                  >
                    Retry
                  </button>
                </div>
              )}
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 font-bold">Order ID</th>
                      <th className="px-4 py-3 font-bold">Date</th>
                      <th className="px-4 py-3 font-bold">Customer</th>
                      <th className="px-4 py-3 font-bold text-right">Total</th>
                      <th className="px-4 py-3 font-bold">Status</th>
                      <th className="px-4 py-3 font-bold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {loading && orders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">Loading orders...</td>
                      </tr>
                    ) : orders.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                          {ordersError ? 'Unable to load orders.' : 'No orders found yet. Create a customer order to see it here.'}
                        </td>
                      </tr>
                    ) : (
                      orders.map((o) => {
                        if (!o || !o.Order_No) return null;
                        return (
                          <tr key={o.Order_ID || o.Order_No} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                            <td className="px-4 py-3 font-mono font-bold text-[#065295]">{o.Order_No}</td>
                            <td className="px-4 py-3 text-slate-500">{String(o.Date || '').slice(0, 10)}</td>
                            <td className="px-4 py-3">
                              <div className="font-semibold">{o.Buyer_Name || 'Walk-in Customer'}</div>
                              <div className="text-[11px] text-slate-500">{o.Contact_Phone || '—'}</div>
                            </td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-semibold">
                              {formatInr(Number(o.Total_Amount || 0))}
                            </td>
                            <td className="px-4 py-3">
                              <select
                                value={o.Status}
                                disabled={busyOrderId === o.Order_ID}
                                onChange={(e) => void handleUpdateOrderStatus(o.Order_ID, e.target.value as OrderStatus)}
                                className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-[11px] font-semibold"
                              >
                                {ORDER_STATUSES.map((st) => (
                                  <option key={st} value={st}>{st.replace(/_/g, ' ')}</option>
                                ))}
                              </select>
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setViewingOrder(o)}
                                  className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  View
                                </button>
                                {o.Status !== 'COMPLETED' && o.Status !== 'CANCELLED' && (
                                  <button
                                    type="button"
                                    onClick={() => void handleConvertOrderToSale(o)}
                                    className="min-h-[30px] px-2.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Receipt className="w-3.5 h-3.5" />
                                    Convert to Sale
                                  </button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* 9, 10 & 11. MY SALES HISTORY / DAILY / MONTHLY */}
          {(activeMenu === 'my-sales' || activeMenu === 'daily-sales' || activeMenu === 'monthly-sales') && (
            <div className="space-y-4">
              {activeMenu === 'my-sales' && (
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 flex flex-wrap gap-2.5 items-center">
                  <select
                    value={salesDatePreset}
                    onChange={(e) => {
                      setSalesDatePreset(e.target.value);
                      setCustomFrom('');
                      setCustomTo('');
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  >
                    <option value="all">All Time</option>
                    <option value="today">Today</option>
                    <option value="yesterday">Yesterday</option>
                    <option value="week">This Week</option>
                    <option value="month">This Month</option>
                  </select>
                  <input
                    type="date"
                    value={customFrom}
                    onChange={(e) => setCustomFrom(e.target.value)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <input
                    type="date"
                    value={customTo}
                    onChange={(e) => setCustomTo(e.target.value)}
                    className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                  />
                  <button
                    type="button"
                    onClick={() => void loadSales()}
                    className="min-h-[36px] px-3 rounded-lg bg-[#12345A] text-white text-xs font-bold cursor-pointer"
                  >
                    Filter
                  </button>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4">
                <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500">Invoices Count</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">{salesSummary.count}</div>
                </div>
                <div className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800">
                  <div className="text-xs text-slate-500">Total Sales</div>
                  <div className="text-2xl font-extrabold font-mono tabular-nums mt-1 text-emerald-700 dark:text-emerald-400">
                    {formatInr(salesSummary.total)}
                  </div>
                </div>
              </div>

              <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                    <tr>
                      <th className="px-4 py-3 font-bold">Invoice No</th>
                      <th className="px-4 py-3 font-bold">Date</th>
                      <th className="px-4 py-3 font-bold">Customer</th>
                      <th className="px-4 py-3 font-bold">Payment</th>
                      <th className="px-4 py-3 font-bold text-right">Total</th>
                      <th className="px-4 py-3 font-bold">Items</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {sales.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                          No sales invoices found for this period.
                        </td>
                      </tr>
                    ) : (
                      sales.map((s) => {
                        const count = saleItems.filter((it) => it.Sale_ID === s.Sale_ID).length;
                        return (
                          <tr key={s.Sale_ID}>
                            <td className="px-4 py-3 font-mono font-bold">{s.Invoice_No}</td>
                            <td className="px-4 py-3 text-slate-500">{String(s.Date || '').slice(0, 10)}</td>
                            <td className="px-4 py-3 font-semibold">{s.Buyer_Name}</td>
                            <td className="px-4 py-3">{s.Payment_Mode}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                              {formatInr(s.Total_Amount)}
                            </td>
                            <td className="px-4 py-3 font-mono">{count}</td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </section>
            </div>
          )}

          {/* 12. MY PROFILE */}
          {activeMenu === 'profile' && (
            <div className="space-y-5 max-w-2xl">
              <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
                <h2 className="text-base font-extrabold">My Staff Profile</h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <div className="text-slate-500">Staff ID</div>
                    <div className="font-mono font-bold text-[#065295]">{profile?.Staff_Code || session.staffCode || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Full Name</div>
                    <div className="font-semibold">{profile?.Full_Name || session.fullName}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Username</div>
                    <div className="font-mono">@{profile?.Username || session.username}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Mobile</div>
                    <div className="font-mono">{profile?.Phone || '—'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Designation</div>
                    <div>{profile?.Designation || 'Sales Executive'}</div>
                  </div>
                  <div>
                    <div className="text-slate-500">Joining Date</div>
                    <div className="font-mono">{profile?.Joining_Date || '—'}</div>
                  </div>
                </div>
              </div>

              {incentivesEnabled && (
                <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <div className="p-4 border-b border-slate-100 dark:border-zinc-800 text-xs font-extrabold flex items-center gap-2">
                    <Award className="w-4 h-4 text-[#16A34A]" />
                    My Approved Incentives
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
                    {incentives.length === 0 ? (
                      <div className="p-4 text-center text-slate-500">No approved incentives yet.</div>
                    ) : (
                      incentives.map((inc) => (
                        <div key={inc.approvalId} className="p-4 flex items-center justify-between">
                          <div>
                            <div className="font-mono font-bold">{inc.monthKey}</div>
                            <div className="text-[11px] text-slate-500">
                              {inc.invoiceCount} invoices · {inc.status}
                            </div>
                          </div>
                          <div className="font-mono tabular-nums font-extrabold text-emerald-700 dark:text-emerald-400">
                            {formatInr(inc.totalIncentiveAmount)}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* VIEW ORDER DETAILS MODAL */}
          {viewingOrder && (
            <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
              <div className="w-full max-w-2xl max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
                  <div>
                    <div className="text-xs text-slate-500 font-semibold">Customer Order Details</div>
                    <h3 className="text-lg font-extrabold font-mono text-[#065295] dark:text-[#5EA8EC]">
                      {viewingOrder.Order_No}
                    </h3>
                    <div className="text-[11px] text-slate-500">
                      {String(viewingOrder.Date || '').slice(0, 10)} · Status: <span className="font-bold">{viewingOrder.Status}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewingOrder(null)}
                    aria-label="Close order details"
                    className="p-2 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 print:hidden cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-slate-50 dark:bg-zinc-950 rounded-xl p-3.5">
                  <div>
                    <div className="text-slate-500">Customer</div>
                    <div className="font-bold">{viewingOrder.Buyer_Name || 'Walk-in Customer'}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {viewingOrder.Contact_Phone || 'No phone'}
                      {viewingOrder.Customer_Code ? ` · ${viewingOrder.Customer_Code}` : ''}
                    </div>
                  </div>
                  <div>
                    <div className="text-slate-500">Handled By</div>
                    <div className="font-bold">{viewingOrder.Staff_Name || session.fullName}</div>
                    <div className="font-mono text-[11px] text-slate-500">
                      {viewingOrder.Staff_Code || staffCodeLabel}
                    </div>
                  </div>
                </div>

                <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                      <tr>
                        <th className="px-3 py-2.5 font-bold">Product</th>
                        <th className="px-3 py-2.5 font-bold text-right">Qty</th>
                        <th className="px-3 py-2.5 font-bold text-right">Retail Price</th>
                        <th className="px-3 py-2.5 font-bold text-right">Line Total</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {(Array.isArray(viewingOrder.Items) ? viewingOrder.Items : []).length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-4 text-center text-slate-500">
                            No line items recorded on this order.
                          </td>
                        </tr>
                      ) : (
                        viewingOrder.Items.map((it, idx) => (
                          <tr key={`${it.Product_ID || idx}`}>
                            <td className="px-3 py-2.5">
                              <div className="font-semibold">{it.Product_Name}</div>
                              {it.SKU && <div className="text-[11px] font-mono text-slate-500">{it.SKU}</div>}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono">{it.Quantity}</td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                              {formatInr(Number(it.Unit_Price || 0))}
                            </td>
                            <td className="px-3 py-2.5 text-right font-mono tabular-nums font-bold">
                              {formatInr(Number(it.Line_Total || 0))}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {viewingOrder.Notes && (
                  <div className="text-xs bg-slate-50 dark:bg-zinc-950 rounded-xl p-3">
                    <span className="font-bold">Notes: </span>
                    {viewingOrder.Notes}
                  </div>
                )}

                <div className="text-xs font-mono tabular-nums space-y-1 border-t border-slate-100 dark:border-zinc-800 pt-3">
                  {viewingOrder.Subtotal !== undefined && (
                    <div className="flex justify-between text-slate-500">
                      <span>Subtotal</span>
                      <span>{formatInr(viewingOrder.Subtotal)}</span>
                    </div>
                  )}
                  {viewingOrder.Gst_Amount !== undefined && viewingOrder.Gst_Amount > 0 && (
                    <div className="flex justify-between text-slate-500">
                      <span>GST</span>
                      <span>{formatInr(viewingOrder.Gst_Amount)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-sm font-extrabold">
                    <span>Grand Total</span>
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {formatInr(Number(viewingOrder.Total_Amount || 0))}
                    </span>
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 pt-2 print:hidden">
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="min-h-[38px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Print Receipt
                  </button>
                  {viewingOrder.Status !== 'COMPLETED' && viewingOrder.Status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => void handleConvertOrderToSale(viewingOrder)}
                      className="min-h-[38px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Receipt className="w-3.5 h-3.5" />
                      Convert to Sales Invoice
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setViewingOrder(null)}
                    className="min-h-[38px] px-3.5 rounded-lg bg-[#12345A] text-white text-xs font-bold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
