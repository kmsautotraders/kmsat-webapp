import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  FileSpreadsheet,
  History,
  IdCard,
  LogOut,
  MessageCircle,
  MessageSquare,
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
import type {
  CustomerLedgerResponse,
  CustomerProduct,
  CustomerVerificationStatus,
  UserSession,
  WhatsAppManualVerificationPayload,
} from '../types';
import { trackVisitorEvent, useVisitorTracker } from '../utils/useVisitorTracker';
import { subscribePriceApproval } from '../utils/pricingSync';
import { formatInr } from '../utils/currency';
import { PORTAL_TEXT, usePortalLanguage } from '../utils/i18n';
import { CustomerEnquiryModal } from './CustomerEnquiryModal';
import { CustomerProductDetailModal } from './CustomerProductDetailModal';
import { EmailLeadPopup } from './EmailLeadPopup';
import { LanguageToggle } from './LanguageToggle';
import { ProductThumb } from './ProductThumb';
import { PWAInstallButton } from './PWAInstallButton';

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
  const { lang } = usePortalLanguage('customer');
  const ct = PORTAL_TEXT[lang];
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [categories, setCategories] = useState<string[]>([]);
  const [products, setProducts] = useState<CustomerProduct[]>([]);
  const [catalogMap, setCatalogMap] = useState<Record<string, CustomerProduct>>({});
  const [selectedQty, setSelectedQty] = useState<Record<string, number>>({});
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
    email: string;
    address: string;
    vehicleModel: string;
    phoneVerified: boolean;
    verificationStatus: CustomerVerificationStatus;
    verifiedAt?: string;
    rejectedAt?: string;
    rejectedReason?: string;
    whatsappVerification?: WhatsAppManualVerificationPayload;
    earnedPoints: number;
    rewardValueInr: number;
    ordersCount: number;
    totalSpend: number;
  } | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [profileNameInput, setProfileNameInput] = useState('');
  const [profileEmailInput, setProfileEmailInput] = useState('');
  const [profileAddressInput, setProfileAddressInput] = useState('');
  const [profileVehicleInput, setProfileVehicleInput] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileMessage, setProfileMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [showWaVerifyBox, setShowWaVerifyBox] = useState(false);
  const [waVerifyRefreshing, setWaVerifyRefreshing] = useState(false);
  const [waCopied, setWaCopied] = useState(false);
  const [waVerifyNotice, setWaVerifyNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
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
  const [detailProduct, setDetailProduct] = useState<CustomerProduct | null>(null);
  const [showEnquiryModal, setShowEnquiryModal] = useState(false);
  const [lastPriceUpdatedAt, setLastPriceUpdatedAt] = useState<string>('');
  const [pricingVersion, setPricingVersion] = useState<number>(1);
  const [isRefreshingPrices, setIsRefreshingPrices] = useState(false);
  const [priceSyncNotice, setPriceSyncNotice] = useState<string | null>(null);
  const forceRefreshRef = useRef(false);
  const silentRefreshRef = useRef(false);
  const lastPricingVersionRef = useRef(0);

  useVisitorTracker(activeTab === 'ledger' ? '/customer/ledger' : '/customer');

  useEffect(() => {
    if (!detailProduct) return;
    trackVisitorEvent({
      path: `/customer/product/${encodeURIComponent(detailProduct.sku || detailProduct.productId)}`,
      productId: detailProduct.productId,
      productName: detailProduct.productName,
    });
  }, [detailProduct]);

  const skipFetchForCatRef = useRef<string | null>(null);

  useEffect(() => {
    if (category && skipFetchForCatRef.current === category) {
      skipFetchForCatRef.current = null;
      return;
    }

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
    if (category) params.set('category', category);
    if (forceRefreshRef.current) {
      params.set('refresh', '1');
      forceRefreshRef.current = false;
    }

    const authHeaders: Record<string, string> = {};
    if (customerSession?.csrfToken) authHeaders['X-CSRF-Token'] = customerSession.csrfToken;
    if (customerSession?.token) authHeaders.Authorization = `Bearer ${customerSession.token}`;

    fetch(`/api/customer/products?${params.toString()}`, {
      cache: 'no-store',
      credentials: 'same-origin',
      headers: authHeaders,
    })
      .then(async (res) => {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (!ct.includes('application/json')) {
          throw new Error('Unable to reach product API (invalid server response).');
        }
        const data = await res.json();
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to load approved product catalog.');
        }
        return data;
      })
      .then((data) => {
        if (!active) return;
        const incomingVersion = Number(data.pricingVersion || 0);
        if (incomingVersion > 0 && incomingVersion < lastPricingVersionRef.current) {
          // Monotonic guard: ignore older pricing snapshot
          return;
        }
        if (incomingVersion > 0) {
          if (lastPricingVersionRef.current > 0 && incomingVersion > lastPricingVersionRef.current) {
            setPriceSyncNotice(`Latest approved prices synced (v${incomingVersion}).`);
          }
          lastPricingVersionRef.current = incomingVersion;
          setPricingVersion(incomingVersion);
        }
        if (data.lastPriceUpdatedAt) {
          setLastPriceUpdatedAt(String(data.lastPriceUpdatedAt));
        }

        const list: CustomerProduct[] = Array.isArray(data.products) ? data.products : [];
        const rawCategories: unknown[] = Array.isArray(data.categories) ? data.categories : [];
        const seen = new Set<string>();
        const uniqueCategories: string[] = [];
        for (const raw of rawCategories) {
          const cleaned = String(raw ?? '').trim();
          const key = cleaned.toLowerCase();
          if (cleaned && !seen.has(key)) {
            seen.add(key);
            uniqueCategories.push(cleaned);
          }
        }
        setCategories(uniqueCategories);

        const matchedSelected = category
          ? uniqueCategories.find((c) => c.toLowerCase() === category.toLowerCase()) || ''
          : '';
        const effectiveCategory = matchedSelected || uniqueCategories[0] || '';

        if (effectiveCategory !== category) {
          skipFetchForCatRef.current = effectiveCategory || null;
          setCategory(effectiveCategory);
        }

        const filteredList = effectiveCategory
          ? list.filter((p) => (p.category || '').trim().toLowerCase() === effectiveCategory.toLowerCase())
          : list;

        setProducts(filteredList);
        setCatalogMap((prev) => {
          const next: Record<string, CustomerProduct> = { ...prev };
          for (const p of filteredList) {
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
  }, [query, category, retryTick, customerSession?.csrfToken, customerSession?.token]);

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
      // Ignore transient version check errors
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

  useEffect(() => {
    if (customerSession) {
      void checkForNewerPrices();
    }
  }, [customerSession, checkForNewerPrices]);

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
        const vStatus: CustomerVerificationStatus =
          meData.customer.verificationStatus ||
          (meData.customer.phoneVerified ? 'VERIFIED' : 'UNVERIFIED');
        setCustomerProfile({
          customerCode: meData.customer.customerCode,
          fullName: meData.customer.fullName,
          phone: meData.customer.phone,
          email: meData.customer.email || '',
          address: meData.customer.address || '',
          vehicleModel: meData.customer.vehicleModel || '',
          phoneVerified: vStatus === 'VERIFIED',
          verificationStatus: vStatus,
          verifiedAt: meData.customer.verifiedAt || '',
          rejectedAt: meData.customer.rejectedAt || '',
          rejectedReason: meData.customer.rejectedReason || '',
          whatsappVerification: meData.customer.whatsappVerification,
          earnedPoints: Number(meData.myPointsSummary?.earnedPoints || 0),
          rewardValueInr: Number(meData.myPointsSummary?.rewardValueInr || 0),
          ordersCount: Number(meData.myPointsSummary?.ordersCount || 0),
          totalSpend: Number(meData.myPointsSummary?.totalSpend || 0),
        });
        setProfileNameInput(meData.customer.fullName || '');
        setProfileEmailInput(meData.customer.email || '');
        setProfileAddressInput(meData.customer.address || '');
        setProfileVehicleInput(meData.customer.vehicleModel || '');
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
      const vStatus: CustomerVerificationStatus =
        meData.customer.verificationStatus ||
        (meData.customer.phoneVerified ? 'VERIFIED' : 'UNVERIFIED');
      setCustomerProfile({
        customerCode: meData.customer.customerCode,
        fullName: meData.customer.fullName,
        phone: meData.customer.phone,
        email: meData.customer.email || '',
        address: meData.customer.address || '',
        vehicleModel: meData.customer.vehicleModel || '',
        phoneVerified: vStatus === 'VERIFIED',
        verificationStatus: vStatus,
        verifiedAt: meData.customer.verifiedAt || '',
        rejectedAt: meData.customer.rejectedAt || '',
        rejectedReason: meData.customer.rejectedReason || '',
        whatsappVerification: meData.customer.whatsappVerification,
        earnedPoints: Number(meData.myPointsSummary?.earnedPoints || 0),
        rewardValueInr: Number(meData.myPointsSummary?.rewardValueInr || 0),
        ordersCount: Number(meData.myPointsSummary?.ordersCount || 0),
        totalSpend: Number(meData.myPointsSummary?.totalSpend || 0),
      });
      setProfileNameInput(meData.customer.fullName || '');
      setProfileEmailInput(meData.customer.email || '');
      setProfileAddressInput(meData.customer.address || '');
      setProfileVehicleInput(meData.customer.vehicleModel || '');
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

  async function handleSaveCustomerProfile(e: FormEvent) {
    e.preventDefault();
    if (!customerSession) return;
    setProfileSaving(true);
    setProfileMessage(null);
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (customerSession.csrfToken) headers['X-CSRF-Token'] = customerSession.csrfToken;
      if (customerSession.token) headers.Authorization = `Bearer ${customerSession.token}`;
      const res = await fetch('/api/customer/profile', {
        method: 'PATCH',
        headers,
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: profileNameInput.trim(),
          email: profileEmailInput.trim(),
          address: profileAddressInput.trim(),
          vehicleModel: profileVehicleInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok || !data.customer) {
        throw new Error(data.error || 'Could not update profile.');
      }
      setCustomerProfile((prev) =>
        prev
          ? {
              ...prev,
              fullName: data.customer.fullName,
              email: data.customer.email || '',
              address: data.customer.address || '',
              vehicleModel: data.customer.vehicleModel || '',
            }
          : prev
      );
      setCustomerName(data.customer.fullName || '');
      setEditingProfile(false);
      setProfileMessage({ type: 'ok', text: 'Profile updated successfully.' });
    } catch (err) {
      setProfileMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not update profile.',
      });
    } finally {
      setProfileSaving(false);
    }
  }

  async function handleRefreshVerificationStatus() {
    if (!customerSession) return;
    setWaVerifyRefreshing(true);
    setWaVerifyNotice(null);
    try {
      const headers: Record<string, string> = {};
      if (customerSession.csrfToken) headers['X-CSRF-Token'] = customerSession.csrfToken;
      if (customerSession.token) headers.Authorization = `Bearer ${customerSession.token}`;
      const res = await fetch('/api/customer/me', {
        headers,
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const meData = await res.json();
      if (!res.ok || !meData?.ok || !meData.customer) {
        throw new Error(meData?.error || 'Could not refresh verification status.');
      }
      const vStatus: CustomerVerificationStatus =
        meData.customer.verificationStatus ||
        (meData.customer.phoneVerified ? 'VERIFIED' : 'UNVERIFIED');
      setCustomerProfile((prev) =>
        prev
          ? {
              ...prev,
              phoneVerified: vStatus === 'VERIFIED',
              verificationStatus: vStatus,
              verifiedAt: meData.customer.verifiedAt || '',
              rejectedAt: meData.customer.rejectedAt || '',
              rejectedReason: meData.customer.rejectedReason || '',
              whatsappVerification: meData.customer.whatsappVerification,
            }
          : prev
      );
      if (vStatus === 'VERIFIED') {
        setShowWaVerifyBox(false);
        setProfileMessage({ type: 'ok', text: 'Your account has been verified by KMS Auto Traders!' });
      } else if (vStatus === 'REJECTED') {
        setWaVerifyNotice({
          type: 'err',
          text: meData.customer.rejectedReason
            ? `Verification rejected: ${meData.customer.rejectedReason}`
            : 'Verification was rejected. Please send VERIFY message from your registered WhatsApp number.',
        });
      } else {
        setWaVerifyNotice({
          type: 'ok',
          text: 'Still pending manual review by Owner/Admin. Make sure you sent the exact message from your registered WhatsApp number.',
        });
      }
    } catch (err) {
      setWaVerifyNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to refresh verification status.',
      });
    } finally {
      setWaVerifyRefreshing(false);
    }
  }

  async function handleCopyManualWaMsg(msg: string) {
    try {
      await navigator.clipboard.writeText(msg);
      setWaCopied(true);
      window.setTimeout(() => setWaCopied(false), 2000);
    } catch {
      // Ignore clipboard access error
    }
  }

  function handleCustomerLogout() {
    setLocalSession(null);
    setCustomerProfile(null);
    setEditingProfile(false);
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
        o.itemsCount > 0 || items.length > 0
          ? `Order ${o.orderNo} sent to KMS Auto Traders. We will call ${contactPhone.trim()} shortly.`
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

    return {
      lines,
      itemCount: lines.length,
      totalUnits,
      totalValue,
      totalMrp,
    };
  }, [selectedQty, catalogMap]);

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
            {ct.home}
          </button>
          <h1 className="text-base font-bold truncate">{ct.customerHeaderTitle}</h1>
          <div className="flex items-center gap-2 shrink-0">
            <LanguageToggle portal="customer" compact />
            <PWAInstallButton compact />
            <div className="hidden sm:block text-xs font-medium text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              {ct.customerHeaderSubtitle}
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
            {ct.catalogTab}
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
            {ct.ledgerTab}
          </button>
          <button
            type="button"
            onClick={() => setShowEnquiryModal(true)}
            className="ml-auto min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold flex items-center gap-2 border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <MessageSquare className="w-4 h-4" />
            <span className="hidden sm:inline">{ct.enquiryBtn}</span>
            <span className="sm:hidden">{ct.enquiryBtn}</span>
          </button>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {/* Regular Customer ID Banner / Sign-In */}
        {customerProfile ? (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-3">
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
                    {customerProfile.verificationStatus === 'VERIFIED' || customerProfile.phoneVerified ? (
                      <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {ct.customerVerifiedMobile}
                      </span>
                    ) : customerProfile.verificationStatus === 'REJECTED' ? (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 dark:text-red-400">
                          <XCircle className="w-3.5 h-3.5" />
                          {ct.customerRejectedVerification}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowWaVerifyBox((v) => !v);
                            setWaVerifyNotice(null);
                          }}
                          className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageCircle className="w-3 h-3" />
                          {ct.customerVerifyViaWhatsApp}
                        </button>
                      </span>
                    ) : (
                      <span className="inline-flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {ct.customerPendingVerification}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setShowWaVerifyBox((v) => !v);
                            setWaVerifyNotice(null);
                          }}
                          className="px-2 py-0.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <MessageCircle className="w-3 h-3" />
                          {ct.customerVerifyViaWhatsApp}
                        </button>
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                    {customerProfile.phone}
                    {customerProfile.email ? ` · ${customerProfile.email}` : ''}
                    {customerProfile.address ? ` · ${customerProfile.address}` : ''}
                    {customerProfile.vehicleModel ? ` · ${customerProfile.vehicleModel}` : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4 shrink-0">
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Earned Points</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                    {customerProfile.earnedPoints} pts
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Reward Value</div>
                  <div className="text-lg font-extrabold font-mono tabular-nums">
                    {formatInr(customerProfile.rewardValueInr)}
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
                  onClick={() => {
                    setEditingProfile((v) => !v);
                    setProfileMessage(null);
                  }}
                  className="min-h-[40px] px-3 rounded-xl border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-semibold cursor-pointer"
                >
                  {editingProfile ? ct.customerCancelEdit : ct.customerEditProfile}
                </button>
                <button
                  type="button"
                  onClick={handleCustomerLogout}
                  className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {ct.signOut}
                </button>
              </div>
            </div>

            {profileMessage && (
              <div
                className={`p-2.5 rounded-xl border text-xs font-semibold ${
                  profileMessage.type === 'ok'
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                    : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                }`}
              >
                {profileMessage.text}
              </div>
            )}

            {showWaVerifyBox && customerProfile.verificationStatus !== 'VERIFIED' && (() => {
              const verifyMsg =
                customerProfile.whatsappVerification?.message || `VERIFY ${customerProfile.customerCode}`;
              const verifyUrl =
                customerProfile.whatsappVerification?.whatsappUrl ||
                `https://wa.me/916374381183?text=${encodeURIComponent(verifyMsg)}`;
              return (
                <div className="pt-3 border-t border-slate-100 dark:border-zinc-800 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs font-extrabold text-slate-800 dark:text-zinc-200 flex items-center gap-1.5">
                      <MessageCircle className="w-4 h-4 text-emerald-600" />
                      {ct.customerManualWaTitle} (+91 <span className="font-mono">{customerProfile.phone}</span>)
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={waVerifyRefreshing}
                        onClick={() => void handleRefreshVerificationStatus()}
                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                      >
                        <RefreshCw className={`w-3.5 h-3.5 ${waVerifyRefreshing ? 'animate-spin' : ''}`} />
                        {ct.customerManualWaRefreshStatus}
                      </button>
                      <button
                        type="button"
                        onClick={() => setShowWaVerifyBox(false)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                      >
                        Close
                      </button>
                    </div>
                  </div>

                  {customerProfile.verificationStatus === 'REJECTED' && customerProfile.rejectedReason && (
                    <div className="p-2.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs text-red-700 dark:text-red-300 font-semibold">
                      Rejection reason: {customerProfile.rejectedReason}
                    </div>
                  )}

                  <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                    {ct.customerManualWaDesc}
                  </p>

                  <div className="flex flex-wrap items-center gap-2">
                    <div className="flex-1 min-w-[200px] flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-700">
                      <code className="text-sm font-mono font-extrabold text-emerald-700 dark:text-emerald-400 tracking-wide">
                        {verifyMsg}
                      </code>
                      <button
                        type="button"
                        onClick={() => void handleCopyManualWaMsg(verifyMsg)}
                        className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold flex items-center gap-1 hover:bg-white dark:hover:bg-zinc-800 cursor-pointer shrink-0"
                      >
                        {waCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-600" />
                            {ct.customerCopied}
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            {ct.customerCopyMessage}
                          </>
                        )}
                      </button>
                    </div>
                    <a
                      href={verifyUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-[42px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                    >
                      <MessageCircle className="w-4 h-4" />
                      {ct.customerVerifyViaWhatsApp}
                    </a>
                  </div>

                  <p className="text-[11px] text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 rounded-lg p-2 leading-relaxed">
                    {ct.customerManualWaNoAutoNotice}
                  </p>

                  {waVerifyNotice && (
                    <div
                      className={`p-2.5 rounded-xl border text-xs font-semibold ${
                        waVerifyNotice.type === 'ok'
                          ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'
                          : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300'
                      }`}
                    >
                      {waVerifyNotice.text}
                    </div>
                  )}
                </div>
              );
            })()}

            {editingProfile && (
              <form
                onSubmit={handleSaveCustomerProfile}
                className="pt-3 border-t border-slate-100 dark:border-zinc-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
              >
                <input
                  type="text"
                  required
                  minLength={2}
                  value={profileNameInput}
                  onChange={(e) => setProfileNameInput(e.target.value)}
                  placeholder={ct.customerFullNameLabel}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <input
                  type="email"
                  value={profileEmailInput}
                  onChange={(e) => setProfileEmailInput(e.target.value)}
                  placeholder={ct.customerEmailOptional}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <input
                  type="text"
                  value={profileAddressInput}
                  onChange={(e) => setProfileAddressInput(e.target.value)}
                  placeholder={ct.customerAddressOptional}
                  className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={profileVehicleInput}
                    onChange={(e) => setProfileVehicleInput(e.target.value)}
                    placeholder="Bike Model (Optional)"
                    className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                  <button
                    type="submit"
                    disabled={profileSaving}
                    className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    {profileSaving ? '...' : ct.customerSaveProfile}
                  </button>
                </div>
              </form>
            )}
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
                      {formatInr(ledgerData.summary.totalSpend)}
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
                      {formatInr(ledgerData.summary.rewardValueInr)}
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
                              {ord.totalAmount > 0 ? formatInr(ord.totalAmount) : 'Enquiry'}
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
        {(orderResult || selection.itemCount > 0) && (
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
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
                    <a
                      href={`https://wa.me/916374381183?text=${encodeURIComponent(
                        `*KMS Auto Traders Order*\nName: ${customerName}\nPhone: ${contactPhone}\nNotes: ${orderNotes || 'None'}`
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline font-bold text-emerald-800 dark:text-emerald-200 cursor-pointer"
                    >
                      Send on WhatsApp →
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setOrderResult(null)}
                    className="underline shrink-0 cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            {selection.itemCount > 0 && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-sm font-bold text-slate-900 dark:text-white">
                      Selected Parts: {selection.itemCount} ({selection.totalUnits} qty)
                    </div>
                    <div className="text-xs font-mono tabular-nums text-emerald-700 dark:text-emerald-400 font-bold">
                      Retail Total: {formatInr(selection.totalValue)}
                      {selection.totalMrp > selection.totalValue && (
                        <span className="ml-2 font-normal text-slate-500 dark:text-zinc-400">
                          (MRP {formatInr(selection.totalMrp)})
                        </span>
                      )}
                    </div>
                  </div>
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
                </div>

                {showBreakdown && selection.lines.length > 0 && (
                  <div className="border-t border-slate-200 dark:border-zinc-800 pt-3 space-y-2">
                    {selection.lines.map(({ product, qty, lineTotal }) => (
                      <div key={product.productId} className="flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <span className="font-bold text-slate-900 dark:text-white">{product.productName}</span>
                          <span className="text-slate-500 dark:text-zinc-400 font-mono ml-2">
                            {qty} × {formatInr(product.retailPrice)} · MRP {formatInr(product.mrp)}
                          </span>
                        </div>
                        <div className="flex items-center gap-3 shrink-0 font-mono tabular-nums font-bold">
                          <span className="text-emerald-700 dark:text-emerald-400">{formatInr(lineTotal)}</span>
                          <button
                            type="button"
                            onClick={() => updateQty(product, 0)}
                            className="text-red-600 dark:text-red-400 hover:underline font-sans font-semibold shrink-0 cursor-pointer"
                          >
                            Remove
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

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
              </div>
            )}
          </section>
        )}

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
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="w-3.5 h-3.5" />
                Approved Retail Prices (v{pricingVersion})
              </span>
              {lastPriceUpdatedAt && (
                <span>· Price Updated: {new Date(lastPriceUpdatedAt).toLocaleString()}</span>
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

          <div
            className="flex items-center gap-2 overflow-x-auto pb-1"
            role="tablist"
            aria-label="Product categories"
          >
            {categories.length > 0 ? (
              categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  role="tab"
                  aria-selected={category === cat}
                  onClick={() => setCategory(cat)}
                  className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    category === cat
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                  }`}
                >
                  {cat}
                </button>
              ))
            ) : loading ? (
              <div className="flex items-center gap-2" aria-label="Loading categories">
                {[1, 2, 3, 4].map((n) => (
                  <div
                    key={n}
                    className="h-[40px] w-24 rounded-lg bg-slate-100 dark:bg-zinc-800 animate-pulse shrink-0"
                  />
                ))}
              </div>
            ) : !error ? (
              <span className="text-xs text-slate-500 dark:text-zinc-400 py-2">
                No active product categories available.
              </span>
            ) : null}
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
              {query.trim()
                ? category
                  ? `No spare parts matched your search in ${category}.`
                  : 'No spare parts matched your search in Google Sheets.'
                : category
                  ? `No active products found in ${category}.`
                  : 'No active products returned by Google Sheets.'}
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
                  }}
                  className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Reset Search
                </button>
              </div>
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
                        {formatInr(item.retailPrice)}
                      </div>
                      <div className="text-[11px] font-semibold text-slate-600 dark:text-zinc-300">
                        Retail Price
                      </div>
                      <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                        MRP {formatInr(item.mrp)}
                      </div>
                    </div>
                  </div>

                  {/* Quantity Select Row */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="pt-3 border-t border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3"
                  >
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
                        <span className="font-bold text-emerald-700 dark:text-emerald-400">
                          Selected: {qty} · {formatInr(qty * item.retailPrice)}
                        </span>
                      ) : isOut ? (
                        <span className="text-slate-400 dark:text-zinc-500 font-sans">
                          Unavailable
                        </span>
                      ) : null}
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

      <CustomerProductDetailModal
        product={detailProduct}
        qty={detailProduct ? selectedQty[detailProduct.productId] || 0 : 0}
        onUpdateQty={updateQty}
        onClose={() => setDetailProduct(null)}
      />
      <EmailLeadPopup />
      <CustomerEnquiryModal isOpen={showEnquiryModal} onClose={() => setShowEnquiryModal(false)} />
    </div>
  );
}
