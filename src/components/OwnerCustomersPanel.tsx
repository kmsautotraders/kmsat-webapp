import {
  Bell,
  Check,
  CheckCheck,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  History,
  KeyRound,
  Mail,
  MapPin,
  MessageSquare,
  Pencil,
  Phone,
  RefreshCw,
  Settings,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  UserX,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  CustomerVerificationStatus,
  OwnerCustomerDetailResponse,
  OwnerCustomerSummary,
  OwnerNotificationsResponse,
} from '../types';
import { formatInr } from '../utils/currency';
import { normalizeOrderList } from '../utils/orderUtils';
import { EmptyState, LoadingState, PageHeader, SearchBar, StatusBadge } from './erp';

interface OwnerCustomersPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
  onUnauthorized: () => void;
  selectedCustomerId: string | null;
  onSelectCustomerId: (id: string | null) => void;
  notificationsData: OwnerNotificationsResponse | null;
  onRefreshNotifications: () => Promise<void>;
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

export function OwnerCustomersPanel({
  authHeaders,
  onBanner,
  onUnauthorized,
  selectedCustomerId,
  onSelectCustomerId,
  notificationsData,
  onRefreshNotifications,
}: OwnerCustomersPanelProps) {
  const [customers, setCustomers] = useState<OwnerCustomerSummary[]>([]);
  const [totalAll, setTotalAll] = useState<number | null>(null);
  const [totalActiveAll, setTotalActiveAll] = useState<number | null>(null);
  const [pendingCustomers, setPendingCustomers] = useState<OwnerCustomerSummary[]>([]);
  const [pendingLoading, setPendingLoading] = useState(true);
  const [whatsappBusinessNumber, setWhatsappBusinessNumber] = useState('916374381183');
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [verificationFilter, setVerificationFilter] = useState<'ALL' | CustomerVerificationStatus>('ALL');
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [rejectTarget, setRejectTarget] = useState<OwnerCustomerSummary | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [exporting, setExporting] = useState(false);

  const [detail, setDetail] = useState<OwnerCustomerDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [generatingResetCode, setGeneratingResetCode] = useState(false);
  const [generatedResetCode, setGeneratedResetCode] = useState<{
    customerId: string;
    code: string;
    expiresAt: string;
  } | null>(null);

  const [ownerMobileInput, setOwnerMobileInput] = useState('');
  const [waEnabled, setWaEnabled] = useState(true);
  const [smsEnabled, setSmsEnabled] = useState(true);
  const [savingPrefs, setSavingPrefs] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const [editingCustomer, setEditingCustomer] = useState<OwnerCustomerSummary | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editVehicleModel, setEditVehicleModel] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  function openEditCustomer(c: OwnerCustomerSummary) {
    setEditingCustomer(c);
    setEditFullName(c.Full_Name || '');
    setEditPhone(c.Phone || '');
    setEditEmail(c.Email || '');
    setEditAddress(c.Address || '');
    setEditVehicleModel((c as OwnerCustomerSummary & { Vehicle_Model?: string }).Vehicle_Model || '');
  }

  async function handleSaveCustomerEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingCustomer) return;
    setSavingEdit(true);
    try {
      const res = await fetch(`/api/owner/customers/${encodeURIComponent(editingCustomer.User_ID)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: editFullName.trim(),
          phone: editPhone.trim(),
          email: editEmail.trim(),
          address: editAddress.trim(),
          vehicleModel: editVehicleModel.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update customer.');
      onBanner({ type: 'ok', text: `Customer ${editingCustomer.Customer_Code} updated permanently.` });
      const editedId = editingCustomer.User_ID;
      setEditingCustomer(null);
      await loadCustomers();
      if (selectedCustomerId === editedId) {
        await loadCustomerDetail(editedId);
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update customer.' });
    } finally {
      setSavingEdit(false);
    }
  }

  useEffect(() => {
    if (!notificationsData?.prefs) return;
    setOwnerMobileInput(notificationsData.prefs.ownerMobileNumber || '');
    setWaEnabled(notificationsData.prefs.whatsappEnabled !== false);
    setSmsEnabled(notificationsData.prefs.smsEnabled !== false);
  }, [notificationsData?.prefs]);

  const loadPendingVerifications = useCallback(async () => {
    setPendingLoading(true);
    try {
      const res = await fetch('/api/owner/customer-verifications/pending', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (res.ok && data.ok) {
        setPendingCustomers(Array.isArray(data.pending) ? data.pending : []);
        if (typeof data.whatsappBusinessNumber === 'string' && data.whatsappBusinessNumber) {
          setWhatsappBusinessNumber(data.whatsappBusinessNumber);
        }
      }
    } catch {
      // Non-fatal: directory refresh will still report errors
    } finally {
      setPendingLoading(false);
    }
  }, [authHeaders, onUnauthorized]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (verificationFilter !== 'ALL') params.set('verification', verificationFilter);
      const res = await fetch(`/api/owner/customers?${params.toString()}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load customers.');
      }
      setCustomers(Array.isArray(data.customers) ? data.customers : []);
      if (typeof data.totalAll === 'number') setTotalAll(data.totalAll);
      if (typeof data.activeCount === 'number') setTotalActiveAll(data.activeCount);
      if (typeof data.whatsappBusinessNumber === 'string' && data.whatsappBusinessNumber) {
        setWhatsappBusinessNumber(data.whatsappBusinessNumber);
      }
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load customers.',
      });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onUnauthorized, onBanner, query, statusFilter, verificationFilter]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers]);

  useEffect(() => {
    void loadPendingVerifications();
  }, [loadPendingVerifications]);

  async function handleVerificationAction(
    customer: OwnerCustomerSummary,
    action: 'VERIFY' | 'REJECT',
    reason?: string
  ) {
    setVerifyingId(customer.User_ID);
    try {
      const res = await fetch(`/api/owner/customers/${encodeURIComponent(customer.User_ID)}/verification`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          action,
          ...(reason ? { reason: reason.trim() } : {}),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Failed to ${action.toLowerCase()} customer verification.`);
      }
      onBanner({
        type: 'ok',
        text:
          action === 'VERIFY'
            ? `${customer.Full_Name} (${customer.Customer_Code}) marked as Verified.`
            : `${customer.Full_Name} (${customer.Customer_Code}) verification rejected.`,
      });
      setRejectTarget(null);
      setRejectReason('');
      await Promise.all([loadCustomers(), loadPendingVerifications()]);
      if (selectedCustomerId === customer.User_ID) {
        await loadCustomerDetail(customer.User_ID);
      }
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update verification status.',
      });
    } finally {
      setVerifyingId(null);
    }
  }

  const loadCustomerDetail = useCallback(
    async (customerId: string) => {
      setDetailLoading(true);
      setDetailError(null);
      try {
        const res = await fetch(`/api/owner/customers/${encodeURIComponent(customerId)}`, {
          headers: authHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        });
        if (res.status === 401 || res.status === 403) {
          onUnauthorized();
          return;
        }
        const data = (await res.json()) as OwnerCustomerDetailResponse & { error?: string };
        if (!res.ok || !data.ok) {
          throw new Error(data.error || 'Failed to load customer profile.');
        }
        setDetail({
          ...data,
          orderRequests: normalizeOrderList(data.orderRequests),
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to load customer profile.';
        setDetail(null);
        setDetailError(msg);
        onBanner({
          type: 'err',
          text: msg,
        });
      } finally {
        setDetailLoading(false);
      }
    },
    [authHeaders, onUnauthorized, onBanner]
  );

  useEffect(() => {
    if (!selectedCustomerId) {
      setDetail(null);
      setDetailError(null);
      return;
    }
    void loadCustomerDetail(selectedCustomerId);
  }, [selectedCustomerId, loadCustomerDetail]);

  async function handleToggleStatus(c: OwnerCustomerSummary) {
    setTogglingId(c.User_ID);
    try {
      const res = await fetch(`/api/owner/customers/${encodeURIComponent(c.User_ID)}/status`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ active: !c.Active }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Unable to update customer status.');
      }
      onBanner({
        type: 'ok',
        text: `${c.Full_Name} (${c.Customer_Code}) ${data.active ? 'activated' : 'deactivated'}.`,
      });
      await loadCustomers();
      if (selectedCustomerId === c.User_ID) {
        await loadCustomerDetail(c.User_ID);
      }
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update customer status.',
      });
    } finally {
      setTogglingId(null);
    }
  }

  async function handleMarkNotificationsRead(notificationId?: string) {
    setMarkingRead(true);
    try {
      const res = await fetch('/api/owner/notifications/mark-read', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(notificationId ? { notificationId } : { all: true }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update notifications.');
      }
      await onRefreshNotifications();
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to update notification status.',
      });
    } finally {
      setMarkingRead(false);
    }
  }

  async function handleSaveNotificationSettings(e: FormEvent) {
    e.preventDefault();
    setSavingPrefs(true);
    try {
      const res = await fetch('/api/owner/notifications/settings', {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          whatsappEnabled: waEnabled,
          smsEnabled: smsEnabled,
          ownerMobileNumber: ownerMobileInput.trim(),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save notification settings.');
      }
      await onRefreshNotifications();
      onBanner({ type: 'ok', text: 'Owner notification alert settings saved.' });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save notification settings.',
      });
    } finally {
      setSavingPrefs(false);
    }
  }

  async function handleGenerateResetCode(customerId: string) {
    setGeneratingResetCode(true);
    try {
      const res = await fetch(`/api/owner/customers/${customerId}/reset-code`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to generate recovery code.');
      }
      setGeneratedResetCode({
        customerId,
        code: data.recoveryCode,
        expiresAt: data.expiresAt,
      });
      onBanner({
        type: 'ok',
        text: `Temporary 6-digit recovery code generated for ${data.customerName}: ${data.recoveryCode}`,
      });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to generate reset code.',
      });
    } finally {
      setGeneratingResetCode(false);
    }
  }

  async function handleExportCsv() {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (query.trim()) params.set('q', query.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await fetch(`/api/owner/customers/export?${params.toString()}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized();
        return;
      }
      if (!res.ok) {
        throw new Error('Failed to export customer records.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kms-customers-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to export customer CSV.',
      });
    } finally {
      setExporting(false);
    }
  }

  const notifications = notificationsData?.notifications || [];
  const unreadCount = notificationsData?.unreadCount || 0;
  const activeCount = customers.filter((c) => c.Active).length;
  const shownTotal = totalAll ?? customers.length;
  const shownActive = totalActiveAll ?? activeCount;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Management"
        subtitle="Manage registered customers, view complete profiles and purchase history, toggle account status, and export Excel records."
        icon={<Users className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void loadCustomers();
                void loadPendingVerifications();
                void onRefreshNotifications();
              }}
              className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
            <button
              type="button"
              disabled={exporting || customers.length === 0}
              onClick={handleExportCsv}
              className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              {exporting ? 'Exporting...' : 'Export CSV'}
            </button>
          </div>
        }
      />

      {/* Notifications & Alert Settings Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-[#2563EB] dark:text-blue-400" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                New Customer Notifications
              </h2>
              {unreadCount > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-red-600 text-white text-[11px] font-bold font-mono">
                  {unreadCount} New
                </span>
              )}
            </div>
            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markingRead}
                onClick={() => void handleMarkNotificationsRead()}
                className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <CheckCheck className="w-3.5 h-3.5" />
                Mark All Read
              </button>
            )}
          </div>

          {notifications.length === 0 ? (
            <div className="p-6 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-center text-xs text-slate-500 dark:text-zinc-400">
              No new customer registration alerts yet. Alerts appear immediately when a new customer registers.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800 max-h-[360px] overflow-y-auto pr-1">
              {notifications.map((n) => (
                <div
                  key={n.notificationId}
                  className={`py-3 px-3 rounded-xl transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    !n.read ? 'bg-blue-50/70 dark:bg-blue-950/20' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {!n.read && <span className="w-2 h-2 rounded-full bg-red-600 shrink-0" />}
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {n.customerName}
                      </span>
                      <span className="font-mono text-xs text-emerald-700 dark:text-emerald-400">
                        {n.customerCode}
                      </span>
                    </div>
                    <div className="text-xs text-slate-600 dark:text-zinc-300 flex flex-wrap items-center gap-2 font-mono">
                      <span>{n.customerPhone}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans text-slate-500 dark:text-zinc-400">
                        {formatDateTime(n.registeredAt)}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        onSelectCustomerId(n.customerId || n.customerCode || n.customerPhone);
                        if (!n.read) {
                          void handleMarkNotificationsRead(n.notificationId);
                        }
                      }}
                      className="min-h-[36px] px-3 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      View Profile
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <form
          onSubmit={handleSaveNotificationSettings}
          className="lg:col-span-5 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4 h-fit"
        >
          <div className="flex items-center gap-2">
            <Settings className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Owner Notification Settings
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Optional alerts sent to your mobile when new customers register. Customer accounts use 100% free registration with manual WhatsApp verification (no paid OTP API required).
          </p>

          <div>
            <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
              Owner Notification Mobile (10 digits, Optional)
            </label>
            <input
              type="tel"
              value={ownerMobileInput}
              onChange={(e) => setOwnerMobileInput(e.target.value)}
              placeholder="e.g. 9876543210"
              className="w-full min-h-[42px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 cursor-pointer">
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <MessageSquare className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                  WhatsApp Registration Alerts
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Optional external alert when business messaging is configured
                </div>
              </div>
              <input
                type="checkbox"
                checked={waEnabled}
                onChange={(e) => setWaEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-slate-200 dark:border-zinc-800 cursor-pointer">
              <div>
                <div className="text-xs font-bold flex items-center gap-1.5">
                  <Phone className="w-3.5 h-3.5 text-[#2563EB] dark:text-blue-400" />
                  SMS Registration Alerts
                </div>
                <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                  Optional external alert when SMS messaging is configured
                </div>
              </div>
              <input
                type="checkbox"
                checked={smsEnabled}
                onChange={(e) => setSmsEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-700"
              />
            </label>
          </div>

          <button
            type="submit"
            disabled={savingPrefs}
            className="w-full min-h-[42px] rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
          >
            {savingPrefs ? 'Saving...' : 'Save Notification Settings'}
          </button>
        </form>
      </div>

      {/* Pending Customer Verification Queue */}
      <section className="bg-white dark:bg-zinc-900 border border-amber-200 dark:border-amber-900/60 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400" />
              <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                Pending Customer Verification ({pendingCustomers.length})
              </h2>
              {pendingCustomers.length > 0 && (
                <span className="px-2 py-0.5 rounded-md bg-amber-500 text-white text-[11px] font-bold font-mono">
                  Action Needed
                </span>
              )}
            </div>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Confirm the WhatsApp sender number matches the registered mobile number for each <code className="font-mono font-bold">VERIFY KMS-C-XXXX</code> message sent to{' '}
              <span className="font-mono font-semibold">+{whatsappBusinessNumber}</span>.
            </p>
          </div>
        </div>

        {pendingLoading ? (
          <LoadingState label="Checking pending customer verifications..." rows={2} />
        ) : pendingCustomers.length === 0 ? (
          <div className="p-4 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 text-xs text-emerald-800 dark:text-emerald-300 flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            All registered customers have been reviewed. No pending WhatsApp verifications right now.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 pr-3 font-bold">Customer ID</th>
                  <th className="py-2.5 pr-3 font-bold">Name</th>
                  <th className="py-2.5 pr-3 font-bold">Mobile Number</th>
                  <th className="py-2.5 pr-3 font-bold">Registration Date</th>
                  <th className="py-2.5 pr-3 font-bold">Expected Message</th>
                  <th className="py-2.5 pr-3 font-bold">Status</th>
                  <th className="py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {pendingCustomers.map((pc) => (
                  <tr key={pc.User_ID} className="hover:bg-amber-50/40 dark:hover:bg-amber-950/10">
                    <td className="py-3 pr-3 font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {pc.Customer_Code}
                    </td>
                    <td className="py-3 pr-3 font-bold text-slate-900 dark:text-white">{pc.Full_Name}</td>
                    <td className="py-3 pr-3 font-mono whitespace-nowrap">+91 {pc.Phone}</td>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-600 dark:text-zinc-400">
                      {formatDateTime(pc.Created_At)}
                    </td>
                    <td className="py-3 pr-3 font-mono font-semibold text-slate-700 dark:text-zinc-200 whitespace-nowrap">
                      VERIFY {pc.Customer_Code}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                        <Clock className="w-3 h-3" />
                        Unverified
                      </span>
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={verifyingId === pc.User_ID}
                          onClick={() => void handleVerificationAction(pc, 'VERIFY')}
                          className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verify
                        </button>
                        <button
                          type="button"
                          disabled={verifyingId === pc.User_ID}
                          onClick={() => {
                            setRejectTarget(pc);
                            setRejectReason('');
                          }}
                          className="min-h-[32px] px-3 rounded-lg border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                        <button
                          type="button"
                          onClick={() => onSelectCustomerId(pc.User_ID)}
                          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-bold cursor-pointer"
                        >
                          Profile
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Customer Directory */}
      <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
              Registered Customers ({shownTotal}) · {shownActive} Active
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Search by customer name, Customer ID, mobile number, or email.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              {(['ALL', 'ACTIVE', 'INACTIVE'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  {st === 'ALL' ? 'All' : st === 'ACTIVE' ? 'Active' : 'Inactive'}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-1 border-l border-slate-200 dark:border-zinc-700 pl-2">
              {(['ALL', 'UNVERIFIED', 'VERIFIED', 'REJECTED'] as const).map((vf) => (
                <button
                  key={vf}
                  type="button"
                  onClick={() => setVerificationFilter(vf)}
                  className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold cursor-pointer ${
                    verificationFilter === vf
                      ? vf === 'UNVERIFIED'
                        ? 'bg-amber-600 text-white'
                        : vf === 'VERIFIED'
                          ? 'bg-emerald-700 text-white'
                          : vf === 'REJECTED'
                            ? 'bg-red-600 text-white'
                            : 'bg-slate-800 dark:bg-zinc-100 text-white dark:text-zinc-900'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  {vf === 'ALL'
                    ? 'All Status'
                    : vf === 'UNVERIFIED'
                      ? 'Pending'
                      : vf === 'VERIFIED'
                        ? 'Verified'
                        : 'Rejected'}
                </button>
              ))}
            </div>
          </div>
        </div>

        <SearchBar
          value={query}
          onChange={setQuery}
          placeholder="Search customer by name, ID (KMS-C-...), or 10-digit mobile..."
          ariaLabel="Search customers"
        />

        {loading ? (
          <LoadingState label="Loading registered customers..." rows={4} />
        ) : customers.length === 0 ? (
          <EmptyState
            icon={<Users className="w-7 h-7 text-slate-400" />}
            title="No matching customers"
            description="Registered customers appear here automatically."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400 uppercase tracking-wider text-[11px]">
                  <th className="py-2.5 pr-3 font-bold">Customer ID</th>
                  <th className="py-2.5 pr-3 font-bold">Customer Name</th>
                  <th className="py-2.5 pr-3 font-bold">Mobile Number</th>
                  <th className="py-2.5 pr-3 font-bold">Email</th>
                  <th className="py-2.5 pr-3 font-bold">Registration Date</th>
                  <th className="py-2.5 pr-3 font-bold">Last Login</th>
                  <th className="py-2.5 pr-3 font-bold text-right">Total Orders</th>
                  <th className="py-2.5 pr-3 font-bold">Account Status</th>
                  <th className="py-2.5 text-right font-bold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {customers.map((c) => (
                  <tr
                    key={c.User_ID}
                    className={`hover:bg-slate-50 dark:hover:bg-zinc-950/60 ${
                      selectedCustomerId === c.User_ID ? 'bg-blue-50/50 dark:bg-blue-950/20' : ''
                    }`}
                  >
                    <td className="py-3 pr-3 font-mono font-bold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
                      {c.Customer_Code}
                    </td>
                    <td className="py-3 pr-3 font-bold text-slate-900 dark:text-white">
                      {c.Full_Name}
                    </td>
                    <td className="py-3 pr-3 font-mono whitespace-nowrap">
                      <span className="inline-flex items-center gap-1.5">
                        {c.Phone || '—'}
                        {c.Verification_Status === 'VERIFIED' || (!c.Verification_Status && c.Phone_Verified) ? (
                          <span title="Verified Mobile" className="inline-flex items-center gap-0.5 text-[10px] font-sans font-bold text-emerald-700 dark:text-emerald-400">
                            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            Verified
                          </span>
                        ) : c.Verification_Status === 'REJECTED' ? (
                          <span
                            title={c.Rejected_Reason || 'Verification rejected'}
                            className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-[10px] font-sans font-bold text-red-700 dark:text-red-300"
                          >
                            Rejected
                          </span>
                        ) : (
                          <span
                            title="Pending manual WhatsApp verification"
                            className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-[10px] font-sans font-bold text-amber-800 dark:text-amber-300"
                          >
                            Unverified
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="py-3 pr-3 text-slate-600 dark:text-zinc-300 max-w-[200px] truncate">
                      {c.Email || c.Address ? (
                        <>
                          {c.Email && <div>{c.Email}</div>}
                          {c.Address && <div className="text-[11px] text-slate-400 truncate">{c.Address}</div>}
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-600 dark:text-zinc-400">
                      {formatDateTime(c.Created_At)}
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap text-slate-600 dark:text-zinc-400">
                      {formatDateTime(c.Last_Login_At)}
                    </td>
                    <td className="py-3 pr-3 text-right font-mono whitespace-nowrap">
                      <div>{c.ordersCount} bills</div>
                      <div className="text-[11px] text-slate-500">{formatInr(c.totalSpend)}</div>
                    </td>
                    <td className="py-3 pr-3 whitespace-nowrap">
                      <StatusBadge
                        label={c.Active ? 'Active' : 'Inactive'}
                        tone={c.Active ? 'success' : 'neutral'}
                      />
                    </td>
                    <td className="py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onSelectCustomerId(c.User_ID)}
                          className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-bold cursor-pointer"
                        >
                          Profile
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditCustomer(c)}
                          className="min-h-[32px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-900 text-[#2563EB] dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={togglingId === c.User_ID}
                          onClick={() => void handleToggleStatus(c)}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold cursor-pointer disabled:opacity-50 ${
                            c.Active
                              ? 'border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
                              : 'border border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                          }`}
                        >
                          {c.Active ? 'Deactivate' : 'Activate'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Complete Customer Profile & Purchase History Modal */}
      {selectedCustomerId && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Customer Profile Details"
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div className="w-full max-w-3xl max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-6 space-y-5">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-4">
              <div>
                <div className="text-xs font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">
                  Customer Profile &amp; Activity
                </div>
                <h3 className="text-lg font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {detail?.customer.Full_Name || 'Loading customer...'}
                  {detail?.customer.Customer_Code ? ` · ${detail.customer.Customer_Code}` : ''}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onSelectCustomerId(null)}
                aria-label="Close customer profile"
                className="min-h-[36px] min-w-[36px] rounded-xl flex items-center justify-center border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading ? (
              <LoadingState label="Loading complete customer profile..." rows={4} />
            ) : detailError || !detail ? (
              <div className="p-6 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900/60 text-center space-y-3">
                <p className="text-sm font-bold text-red-700 dark:text-red-300">
                  {detailError || 'Customer profile could not be loaded.'}
                </p>
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => void loadCustomerDetail(selectedCustomerId)}
                    className="min-h-[36px] px-3.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={() => onSelectCustomerId(null)}
                    className="min-h-[36px] px-3.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs">
                  <div className="space-y-1.5">
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Phone className="w-3.5 h-3.5 text-emerald-600" />
                      <span className="font-mono">{detail.customer.Phone || '—'}</span>
                      {detail.customer.Verification_Status === 'VERIFIED' ||
                      (!detail.customer.Verification_Status && detail.customer.Phone_Verified) ? (
                        <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          (Verified)
                        </span>
                      ) : detail.customer.Verification_Status === 'REJECTED' ? (
                        <span className="px-1.5 py-0.5 rounded bg-red-100 dark:bg-red-950/50 border border-red-200 dark:border-red-900/60 text-[10px] font-bold text-red-700 dark:text-red-300">
                          Rejected
                        </span>
                      ) : (
                        <span className="px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-900/60 text-[10px] font-bold text-amber-800 dark:text-amber-300">
                          Unverified
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-600 dark:text-zinc-300">
                      <Mail className="w-3.5 h-3.5 text-slate-400" />
                      <span>{detail.customer.Email || 'No email recorded'}</span>
                    </div>
                    <div className="flex items-center gap-1.5 text-slate-600 dark:text-zinc-300">
                      <MapPin className="w-3.5 h-3.5 text-slate-400" />
                      <span>{detail.customer.Address || 'No address recorded'}</span>
                    </div>
                    {detail.customer.Verified_At && (
                      <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
                        Verified on {formatDateTime(detail.customer.Verified_At)}
                        {detail.customer.Verified_By ? ` by ${detail.customer.Verified_By}` : ''}
                      </div>
                    )}
                    {detail.customer.Verification_Status === 'REJECTED' && detail.customer.Rejected_At && (
                      <div className="text-[11px] text-red-700 dark:text-red-300">
                        Rejected on {formatDateTime(detail.customer.Rejected_At)}
                        {detail.customer.Rejected_Reason ? ` · Reason: ${detail.customer.Rejected_Reason}` : ''}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <div>
                      <span className="text-slate-500">Registered:</span>{' '}
                      <span className="font-semibold">{formatDateTime(detail.customer.Created_At)}</span>
                    </div>
                    <div>
                      <span className="text-slate-500">Last Login:</span>{' '}
                      <span className="font-semibold">{formatDateTime(detail.customer.Last_Login_At)}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {detail.customer.Verification_Status !== 'VERIFIED' && (
                        <button
                          type="button"
                          disabled={verifyingId === detail.customer.User_ID}
                          onClick={() => void handleVerificationAction(detail.customer, 'VERIFY')}
                          className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3 h-3" /> Verify Customer
                        </button>
                      )}
                      {detail.customer.Verification_Status !== 'REJECTED' && (
                        <button
                          type="button"
                          disabled={verifyingId === detail.customer.User_ID}
                          onClick={() => {
                            setRejectTarget(detail.customer);
                            setRejectReason('');
                          }}
                          className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-50"
                        >
                          <XCircle className="w-3 h-3" /> Reject Verification
                        </button>
                      )}
                      <StatusBadge
                        label={detail.customer.Active ? 'Active Account' : 'Deactivated'}
                        tone={detail.customer.Active ? 'success' : 'error'}
                      />
                      <button
                        type="button"
                        disabled={togglingId === detail.customer.User_ID}
                        onClick={() => void handleToggleStatus(detail.customer)}
                        className={`min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer ${
                          detail.customer.Active
                            ? 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300'
                            : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300'
                        }`}
                      >
                        {detail.customer.Active ? (
                          <>
                            <UserX className="w-3 h-3" /> Deactivate Account
                          </>
                        ) : (
                          <>
                            <UserCheck className="w-3 h-3" /> Activate Account
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditCustomer(detail.customer)}
                        className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer border border-blue-200 dark:border-blue-900 text-[#2563EB] dark:text-blue-300 hover:bg-blue-50 dark:hover:bg-blue-950/40"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit Details
                      </button>

                      <button
                        type="button"
                        disabled={generatingResetCode}
                        onClick={() => void handleGenerateResetCode(detail.customer.User_ID)}
                        className="min-h-[30px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer bg-blue-50 text-[#2563EB] dark:bg-blue-950/40 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/50"
                        title="Generate temporary 6-digit recovery code for customer in-store assistance"
                      >
                        <KeyRound className="w-3 h-3" />
                        {generatingResetCode ? 'Generating Code...' : 'Password Reset Code'}
                      </button>
                    </div>

                    {generatedResetCode?.customerId === detail.customer.User_ID && (
                      <div className="p-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 text-xs text-blue-900 dark:text-blue-100 space-y-1">
                        <div className="font-bold flex items-center justify-between">
                          <span className="flex items-center gap-1.5">
                            <KeyRound className="w-3.5 h-3.5 text-[#2563EB]" />
                            Temporary Customer Recovery Code
                          </span>
                          <span className="font-mono text-base font-extrabold tracking-widest text-[#2563EB] dark:text-blue-300 bg-white dark:bg-zinc-900 px-2.5 py-0.5 rounded border border-blue-200 dark:border-blue-800">
                            {generatedResetCode.code}
                          </span>
                        </div>
                        <p className="text-[11px] text-blue-700 dark:text-blue-300">
                          Provide this 6-digit code to the customer. Valid until {formatDateTime(generatedResetCode.expiresAt)}. Customer clicks <strong>Forgot Password? → &quot;I already have a store-provided recovery code →&quot;</strong> to verify and set a new password.
                        </p>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-3">
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Finalized Invoices</div>
                    <div className="text-lg font-extrabold font-mono mt-0.5">{detail.invoices.length}</div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Total Purchase Value</div>
                    <div className="text-lg font-extrabold font-mono mt-0.5 text-emerald-700 dark:text-emerald-400">
                      {formatInr(detail.customer.totalSpend)}
                    </div>
                  </div>
                  <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Order Requests</div>
                    <div className="text-lg font-extrabold font-mono mt-0.5">
                      {detail.orderRequests.length}
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                    Purchase History ({detail.invoices.length})
                  </h4>
                  {detail.invoices.length === 0 ? (
                    <p className="text-xs text-slate-500 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                      No finalized sales invoices linked to this customer yet.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {detail.invoices.map((inv) => (
                        <div
                          key={inv.saleId}
                          className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                            <span className="font-mono text-[#2563EB] dark:text-blue-400">
                              {inv.invoiceNo}
                            </span>
                            <span>{formatDateTime(inv.date)}</span>
                            <span>{inv.paymentMode}</span>
                            <span className="font-mono text-emerald-700 dark:text-emerald-400">
                              {formatInr(inv.totalAmount)}
                            </span>
                          </div>
                          {inv.items.length > 0 && (
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                              {inv.items
                                .map((it) => `${it.productName} × ${it.quantity} (${formatInr(it.lineTotal)})`)
                                .join(' · ')}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {detail.orderRequests.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                      Portal Order &amp; Enquiry Activity ({detail.orderRequests.length})
                    </h4>
                    <div className="space-y-2">
                      {detail.orderRequests.map((ord) => (
                        <div
                          key={ord.Order_ID}
                          className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs flex flex-wrap items-center justify-between gap-2"
                        >
                          <div>
                            <span className="font-mono font-bold">{ord.Order_No}</span>
                            <span className="text-slate-500 ml-2">{formatDateTime(ord.Date)}</span>
                            {ord.Notes && <div className="text-[11px] text-slate-500 mt-0.5">{ord.Notes}</div>}
                          </div>
                          <div className="flex items-center gap-2">
                            <StatusBadge label={ord.Status} tone="info" />
                            <span className="font-mono font-bold">{formatInr(ord.Total_Amount)}</span>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detail.verificationAudit && detail.verificationAudit.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <History className="w-3.5 h-3.5" />
                      Verification Audit History ({detail.verificationAudit.length})
                    </h4>
                    <div className="space-y-2">
                      {detail.verificationAudit.map((entry) => (
                        <div
                          key={entry.auditId}
                          className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs flex flex-wrap items-start justify-between gap-2"
                        >
                          <div className="space-y-0.5">
                            <div className="font-bold text-slate-900 dark:text-white flex items-center gap-2">
                              <span>{entry.action.replace(/_/g, ' ')}</span>
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                  entry.newStatus === 'VERIFIED'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                                    : entry.newStatus === 'REJECTED'
                                      ? 'bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300'
                                      : 'bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                                }`}
                              >
                                {entry.newStatus}
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                              By {entry.actorUsername} ({entry.actorRole})
                              {entry.note ? ` · ${entry.note}` : ''}
                            </div>
                          </div>
                          <span className="text-[11px] text-slate-500 whitespace-nowrap">
                            {formatDateTime(entry.createdAt)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {detail.notifications.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                      <ShieldAlert className="w-3.5 h-3.5" />
                      Registration Alert History
                    </h4>
                    {detail.notifications.map((n) => (
                      <div
                        key={n.notificationId}
                        className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs flex flex-wrap items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2">
                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                          <span>Registered {formatDateTime(n.registeredAt)}</span>
                        </div>
                        <span className="font-mono text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                          {n.customerCode || detail.customer.Customer_Code}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Reject Verification Modal */}
      {rejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Reject Customer Verification"
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void handleVerificationAction(rejectTarget, 'REJECT', rejectReason);
            }}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <XCircle className="w-4 h-4 text-red-600" />
                Reject Verification
              </h3>
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-zinc-400">
              Reject manual WhatsApp verification for{' '}
              <span className="font-bold text-slate-900 dark:text-white">
                {rejectTarget.Full_Name} ({rejectTarget.Customer_Code})
              </span>{' '}
              · +91 <span className="font-mono">{rejectTarget.Phone}</span>.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                Reason (Optional — visible to customer)
              </label>
              <input
                type="text"
                maxLength={200}
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
                placeholder="e.g. WhatsApp sender number did not match registered mobile"
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-red-500"
              />
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setRejectTarget(null)}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={verifyingId === rejectTarget.User_ID}
                className="min-h-[38px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {verifyingId === rejectTarget.User_ID ? 'Rejecting...' : 'Confirm Reject'}
              </button>
            </div>
          </form>
        </div>
      )}

      {editingCustomer && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Customer Profile"
          className="fixed inset-0 z-[60] bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveCustomerEdit}
            className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Edit Customer Details
                </h3>
                <p className="text-xs font-mono text-emerald-700 dark:text-emerald-400">
                  {editingCustomer.Customer_Code} (ID preserved)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                aria-label="Close edit customer modal"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Full Name</label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Mobile Number (10-digit)</label>
                <input
                  type="tel"
                  required
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Email (Optional)</label>
                <input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Address (Optional)</label>
                <input
                  type="text"
                  value={editAddress}
                  onChange={(e) => setEditAddress(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Vehicle Model (Optional)</label>
                <input
                  type="text"
                  value={editVehicleModel}
                  onChange={(e) => setEditVehicleModel(e.target.value)}
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setEditingCustomer(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingEdit}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {savingEdit ? 'Saving...' : 'Save Customer'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
