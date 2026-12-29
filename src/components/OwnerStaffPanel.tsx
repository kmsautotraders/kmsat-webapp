import {
  Award,
  BarChart3,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Edit3,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  UserCheck,
  UserPlus,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type {
  OrderRequestRecord,
  SaleRecord,
  StaffIncentiveConfig,
  StaffIncentivePayoutRecord,
  StaffIncentiveSummaryRow,
  StaffPerformanceRow,
  StaffProfile,
} from '../types';
import { formatInr } from '../utils/currency';
import { normalizeOrderList } from '../utils/orderUtils';

interface OwnerStaffPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
}

type SubTab = 'directory' | 'create' | 'reports' | 'incentives';

interface CreatedStaffReceipt {
  staff: StaffProfile;
  password: string;
}

export function OwnerStaffPanel({ authHeaders, onBanner }: OwnerStaffPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('directory');
  const [staffList, setStaffList] = useState<StaffProfile[]>([]);
  const [nextStaffCode, setNextStaffCode] = useState('KMS-ST-001');
  const [loadingList, setLoadingList] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');

  // Create form state
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [joiningDate, setJoiningDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [designation, setDesignation] = useState('Sales Executive');
  const [creating, setCreating] = useState(false);
  const [createdReceipt, setCreatedReceipt] = useState<CreatedStaffReceipt | null>(null);
  const [copiedField, setCopiedField] = useState<string | null>(null);

  // Profile modal state
  const [selectedStaffId, setSelectedStaffId] = useState<string | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileDetail, setProfileDetail] = useState<{
    staff: StaffProfile;
    orders: OrderRequestRecord[];
    sales: SaleRecord[];
    incentives: StaffIncentivePayoutRecord[];
  } | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [editForm, setEditForm] = useState({
    fullName: '',
    phone: '',
    email: '',
    address: '',
    joiningDate: '',
    designation: '',
  });
  const [resetPwd, setResetPwd] = useState('');
  const [resetConfirm, setResetConfirm] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Reports state
  const [reportRows, setReportRows] = useState<StaffPerformanceRow[]>([]);
  const [reportTotals, setReportTotals] = useState({
    ordersCount: 0,
    pendingOrdersCount: 0,
    completedOrdersCount: 0,
    cancelledOrdersCount: 0,
    invoicesCount: 0,
    totalSales: 0,
  });
  const [reportPreset, setReportPreset] = useState('month');
  const [reportStaffId, setReportStaffId] = useState('');
  const [reportMonth, setReportMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [reportFrom, setReportFrom] = useState('');
  const [reportTo, setReportTo] = useState('');
  const [loadingReports, setLoadingReports] = useState(false);

  // Incentives state
  const [incentiveMonth, setIncentiveMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [incentiveConfig, setIncentiveConfig] = useState<StaffIncentiveConfig>({
    enabled: false,
    fixedPerInvoice: 0,
    salesPercent: 0,
    monthlySalesTarget: 0,
    targetAchievementBonus: 0,
  });
  const [incentiveSummary, setIncentiveSummary] = useState<StaffIncentiveSummaryRow[]>([]);
  const [savingIncentive, setSavingIncentive] = useState(false);

  const loadStaffList = useCallback(async () => {
    setLoadingList(true);
    try {
      const params = new URLSearchParams();
      if (searchQ.trim()) params.set('q', searchQ.trim());
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      const res = await fetch(`/api/owner/staff?${params.toString()}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load staff list');
      }
      setStaffList(Array.isArray(data.staff) ? data.staff : []);
      if (data.nextStaffCode) setNextStaffCode(String(data.nextStaffCode));
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load staff.' });
    } finally {
      setLoadingList(false);
    }
  }, [authHeaders, searchQ, statusFilter, onBanner]);

  const loadReports = useCallback(async () => {
    setLoadingReports(true);
    try {
      const params = new URLSearchParams();
      if (reportStaffId) params.set('staffId', reportStaffId);
      if (reportFrom && reportTo) {
        params.set('from', reportFrom);
        params.set('to', reportTo);
      } else if (reportPreset === 'month_pick' && reportMonth) {
        params.set('month', reportMonth);
      } else if (reportPreset && reportPreset !== 'all') {
        params.set('preset', reportPreset);
      }
      const res = await fetch(`/api/owner/staff-reports?${params.toString()}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load staff reports.');
      setReportRows(Array.isArray(data.rows) ? data.rows : []);
      if (data.totals) setReportTotals(data.totals);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load staff reports.' });
    } finally {
      setLoadingReports(false);
    }
  }, [authHeaders, reportStaffId, reportPreset, reportMonth, reportFrom, reportTo, onBanner]);

  const loadIncentives = useCallback(async () => {
    try {
      const res = await fetch(`/api/owner/staff-incentives/summary?month=${encodeURIComponent(incentiveMonth)}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to load incentives.');
      if (data.config) setIncentiveConfig(data.config);
      setIncentiveSummary(Array.isArray(data.summary) ? data.summary : []);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load incentives.' });
    }
  }, [authHeaders, incentiveMonth, onBanner]);

  useEffect(() => {
    void loadStaffList();
  }, [loadStaffList]);

  useEffect(() => {
    if (subTab === 'reports') void loadReports();
    if (subTab === 'incentives') void loadIncentives();
  }, [subTab, loadReports, loadIncentives]);

  async function openStaffProfile(userId: string) {
    setSelectedStaffId(userId);
    setProfileLoading(true);
    setEditingProfile(false);
    setResetPwd('');
    setResetConfirm('');
    try {
      const res = await fetch(`/api/owner/staff/${encodeURIComponent(userId)}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Unable to load staff profile.');
      setProfileDetail({
        staff: data.staff,
        orders: normalizeOrderList(data.orders),
        sales: Array.isArray(data.sales) ? data.sales : [],
        incentives: Array.isArray(data.incentives) ? data.incentives : [],
      });
      setEditForm({
        fullName: data.staff.Full_Name || '',
        phone: data.staff.Phone || '',
        email: data.staff.Email || '',
        address: data.staff.Address || '',
        joiningDate: data.staff.Joining_Date || '',
        designation: data.staff.Designation || '',
      });
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to open profile.' });
      setSelectedStaffId(null);
    } finally {
      setProfileLoading(false);
    }
  }

  async function handleCopy(text: string, label: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedField(label);
      setTimeout(() => setCopiedField(null), 2000);
    } catch {
      onBanner({ type: 'err', text: 'Clipboard copy not permitted in this browser.' });
    }
  }

  async function handleCreateStaff(e: FormEvent) {
    e.preventDefault();
    onBanner(null);
    if (password !== confirmPassword) {
      onBanner({ type: 'err', text: 'Password and Confirm Password do not match.' });
      return;
    }
    setCreating(true);
    try {
      const rawPassword = password;
      const res = await fetch('/api/owner/staff', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          fullName: fullName.trim(),
          phone: phone.trim(),
          username: username.trim().toLowerCase(),
          password: rawPassword,
          confirmPassword,
          email: email.trim(),
          address: address.trim(),
          joiningDate,
          designation: designation.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not create Staff account.');
      }
      setCreatedReceipt({ staff: data.staff, password: rawPassword });
      if (data.nextStaffCode) setNextStaffCode(String(data.nextStaffCode));
      setFullName('');
      setPhone('');
      setUsername('');
      setPassword('');
      setConfirmPassword('');
      setEmail('');
      setAddress('');
      onBanner({
        type: 'ok',
        text: `Staff account created: ${data.staff.Staff_Code} (${data.staff.Full_Name}).`,
      });
      void loadStaffList();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to create Staff account.' });
    } finally {
      setCreating(false);
    }
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!profileDetail) return;
    setBusyAction(true);
    try {
      const res = await fetch(`/api/owner/staff/${encodeURIComponent(profileDetail.staff.User_ID)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify(editForm),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update Staff details.');
      setProfileDetail((prev) => (prev ? { ...prev, staff: { ...prev.staff, ...data.staff } } : null));
      setEditingProfile(false);
      onBanner({ type: 'ok', text: `${data.staff.Staff_Code} updated. Staff ID remains unchanged.` });
      void loadStaffList();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleToggleStatus(staff: StaffProfile) {
    setBusyAction(true);
    try {
      const res = await fetch(`/api/owner/staff/${encodeURIComponent(staff.User_ID)}/status`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ active: !staff.Active }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update Staff status.');
      onBanner({
        type: 'ok',
        text: `${staff.Staff_Code} ${!staff.Active ? 'activated' : 'deactivated'}. History preserved.`,
      });
      void loadStaffList();
      if (profileDetail && profileDetail.staff.User_ID === staff.User_ID) {
        setProfileDetail({ ...profileDetail, staff: { ...profileDetail.staff, Active: !staff.Active } });
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Status change failed.' });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    if (!profileDetail) return;
    if (resetPwd !== resetConfirm) {
      onBanner({ type: 'err', text: 'New passwords do not match.' });
      return;
    }
    setBusyAction(true);
    try {
      const res = await fetch(
        `/api/owner/staff/${encodeURIComponent(profileDetail.staff.User_ID)}/reset-password`,
        {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'same-origin',
          body: JSON.stringify({ newPassword: resetPwd, confirmPassword: resetConfirm }),
        }
      );
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to reset password.');
      setResetPwd('');
      setResetConfirm('');
      onBanner({ type: 'ok', text: `Password reset for ${profileDetail.staff.Staff_Code}.` });
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Reset failed.' });
    } finally {
      setBusyAction(false);
    }
  }

  async function handleExportCsv() {
    try {
      const params = new URLSearchParams();
      if (reportStaffId) params.set('staffId', reportStaffId);
      if (reportFrom && reportTo) {
        params.set('from', reportFrom);
        params.set('to', reportTo);
      } else if (reportPreset === 'month_pick' && reportMonth) {
        params.set('month', reportMonth);
      } else if (reportPreset && reportPreset !== 'all') {
        params.set('preset', reportPreset);
      }
      const res = await fetch(`/api/owner/staff-reports/export?${params.toString()}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (!res.ok) throw new Error('Unable to export CSV report.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kms-staff-report-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Export failed.' });
    }
  }

  async function handleSaveIncentiveConfig(e: FormEvent) {
    e.preventDefault();
    setSavingIncentive(true);
    try {
      const res = await fetch('/api/owner/staff-incentives/config', {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify(incentiveConfig),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not save incentive settings.');
      setIncentiveConfig(data.config);
      onBanner({ type: 'ok', text: 'Staff incentive settings saved.' });
      void loadIncentives();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setSavingIncentive(false);
    }
  }

  async function handleIncentiveAction(staffUserId: string, action: 'APPROVE' | 'REJECT' | 'PAID') {
    setBusyAction(true);
    try {
      const res = await fetch('/api/owner/staff-incentives/approve', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ staffUserId, monthKey: incentiveMonth, action }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update incentive status.');
      onBanner({ type: 'ok', text: `Staff incentive marked ${action}.` });
      void loadIncentives();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusyAction(false);
    }
  }

  const loginUrl =
    typeof window !== 'undefined' ? `${window.location.origin}/staff-login` : '/staff-login';
  const publishedLoginUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin.replace('https://ais-dev-', 'https://ais-pre-')}/staff-login`
      : '/staff-login';
  const showPublishedLoginUrl = publishedLoginUrl !== loginUrl;

  return (
    <div className="space-y-5">
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-4 h-4 text-[#065295] dark:text-[#5EA8EC]" />
            Staff Management &amp; Login
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
            Staff accounts have Sales Entry &amp; Customer Order Creation access only. Purchase Entry, Purchase Price, Cost, and Profit remain Owner-only.
          </p>
        </div>
        <div className="text-xs font-mono font-bold text-[#065295] dark:text-[#5EA8EC] whitespace-nowrap shrink-0">
          Next ID: {nextStaffCode}
        </div>
      </div>

      {/* Sub-navigation */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'directory', label: 'All Staff', icon: Users },
            { id: 'create', label: 'Create Staff', icon: UserPlus },
            { id: 'reports', label: 'Performance Reports', icon: BarChart3 },
            { id: 'incentives', label: 'Incentives (Optional)', icon: Award },
          ] as Array<{ id: SubTab; label: string; icon: typeof Users }>
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setSubTab(item.id)}
              className={`min-h-[40px] px-3.5 rounded-lg text-xs font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer border transition-colors ${
                active
                  ? 'bg-[#12345A] text-white border-[#12345A]'
                  : 'bg-white dark:bg-zinc-900 text-slate-600 dark:text-zinc-300 border-slate-200 dark:border-zinc-800 hover:bg-slate-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* DIRECTORY TAB */}
      {subTab === 'directory' && (
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
          <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex flex-col sm:flex-row gap-3 sm:items-center sm:justify-between">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={searchQ}
                onChange={(e) => setSearchQ(e.target.value)}
                placeholder="Search by Staff ID, name, username, or mobile..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE')}
                className="min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
              >
                <option value="ALL">All Status</option>
                <option value="ACTIVE">Active Only</option>
                <option value="INACTIVE">Inactive Only</option>
              </select>
              <button
                type="button"
                onClick={() => void loadStaffList()}
                aria-label="Refresh staff list"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <RefreshCw className={`w-4 h-4 ${loadingList ? 'animate-spin' : ''}`} />
              </button>
              <button
                type="button"
                onClick={() => setSubTab('create')}
                className="min-h-[40px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Staff
              </button>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">Staff ID</th>
                  <th className="px-4 py-3 font-bold">Name &amp; Role</th>
                  <th className="px-4 py-3 font-bold">Login / Mobile</th>
                  <th className="px-4 py-3 font-bold text-right">Orders</th>
                  <th className="px-4 py-3 font-bold text-right">Invoices</th>
                  <th className="px-4 py-3 font-bold text-right">Finalized Sales</th>
                  <th className="px-4 py-3 font-bold">Status</th>
                  <th className="px-4 py-3 font-bold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {staffList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                      {loadingList ? 'Loading Staff accounts...' : 'No Staff accounts created yet. Click "Add Staff" to create KMS-ST-001.'}
                    </td>
                  </tr>
                ) : (
                  staffList.map((s) => (
                    <tr key={s.User_ID} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                      <td className="px-4 py-3 font-mono font-bold text-[#065295] dark:text-[#5EA8EC] whitespace-nowrap">
                        {s.Staff_Code}
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-white">{s.Full_Name}</div>
                        <div className="text-[11px] text-slate-500">{s.Designation || 'Sales Executive'}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-mono">@{s.Username}</div>
                        <div className="text-[11px] text-slate-500 font-mono">{s.Phone || '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{s.ordersCount ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{s.invoicesCount ?? 0}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {formatInr(s.totalSales ?? 0)}
                      </td>
                      <td className="px-4 py-3 font-semibold">
                        <span className={s.Active ? 'text-emerald-700 dark:text-emerald-400' : 'text-slate-400'}>
                          {s.Active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => void openStaffProfile(s.User_ID)}
                            className="min-h-[32px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            Profile
                          </button>
                          <button
                            type="button"
                            disabled={busyAction}
                            onClick={() => void handleToggleStatus(s)}
                            className={`min-h-[32px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                              s.Active
                                ? 'border-red-200 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30'
                                : 'border-emerald-200 dark:border-emerald-900 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30'
                            }`}
                          >
                            {s.Active ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                            {s.Active ? 'Deactivate' : 'Activate'}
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

      {/* CREATE STAFF TAB */}
      {subTab === 'create' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <form
            onSubmit={handleCreateStaff}
            className="lg:col-span-7 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">Create New Staff Account</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Staff ID is automatically assigned in strict sequence and cannot be edited manually.
                </p>
              </div>
              <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs font-mono font-bold text-[#065295] dark:text-[#5EA8EC] shrink-0">
                Auto ID: {nextStaffCode}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Full Name *</span>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="e.g. Raj Kumar"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Mobile Number (10-digit) *</span>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="e.g. 9876543210"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Username *</span>
                <input
                  type="text"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g. raj_sales"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Designation</span>
                <input
                  type="text"
                  value={designation}
                  onChange={(e) => setDesignation(e.target.value)}
                  placeholder="e.g. Sales Executive"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Password (min 6 chars) *</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Confirm Password *</span>
                <input
                  type="password"
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Email (Optional)</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
              <label className="block space-y-1 text-xs">
                <span className="font-semibold text-slate-700 dark:text-zinc-300">Joining Date</span>
                <input
                  type="date"
                  value={joiningDate}
                  onChange={(e) => setJoiningDate(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
            </div>
            <label className="block space-y-1 text-xs">
              <span className="font-semibold text-slate-700 dark:text-zinc-300">Address (Optional)</span>
              <input
                type="text"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                placeholder="Street, City"
                className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </label>

            <button
              type="submit"
              disabled={creating}
              className="w-full min-h-[44px] rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
            >
              {creating ? <Loader2 className="w-4 h-4 animate-spin" /> : <UserPlus className="w-4 h-4" />}
              {creating ? 'Creating Staff Account...' : 'Create Staff Account'}
            </button>
          </form>

          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-3">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Dedicated Staff Login URL</h3>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Share this link with Staff members so they sign in directly to their restricted Sales &amp; Orders portal.
              </p>
              <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-mono text-[11px] break-all">
                {loginUrl}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void handleCopy(loginUrl, 'login-url')}
                  className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedField === 'login-url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedField === 'login-url' ? 'Copied!' : 'Copy Staff Login Link'}
                </button>
                {showPublishedLoginUrl && (
                  <button
                    type="button"
                    onClick={() => void handleCopy(publishedLoginUrl, 'published-login-url')}
                    className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedField === 'published-login-url' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedField === 'published-login-url' ? 'Copied!' : 'Copy Published Link'}
                  </button>
                )}
              </div>
            </div>

            {createdReceipt && (
              <div className="bg-white dark:bg-zinc-900 border border-emerald-300 dark:border-emerald-800 rounded-xl p-5 space-y-3">
                <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-400 font-extrabold text-sm">
                  <CheckCircle2 className="w-4 h-4" />
                  Staff Created: {createdReceipt.staff.Staff_Code}
                </div>
                <div className="text-xs space-y-1 font-mono bg-slate-50 dark:bg-zinc-950 p-3 rounded-lg border border-slate-200 dark:border-zinc-800">
                  <div>Staff ID: <strong>{createdReceipt.staff.Staff_Code}</strong></div>
                  <div>Name: {createdReceipt.staff.Full_Name}</div>
                  <div>Username: {createdReceipt.staff.Username}</div>
                  <div>Mobile: {createdReceipt.staff.Phone}</div>
                  <div>Password: {createdReceipt.password}</div>
                  <div>Portal: {loginUrl}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopy(createdReceipt.staff.Staff_Code, 'staff-id')}
                    className="min-h-[36px] px-3 rounded-lg border border-emerald-700 text-emerald-700 dark:text-emerald-400 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedField === 'staff-id' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Staff ID
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleCopy(
                        `KMS AUTO TRADERS — Staff Portal\nLogin Link: ${loginUrl}\nStaff ID: ${createdReceipt.staff.Staff_Code}\nUsername: ${createdReceipt.staff.Username} (or Mobile ${createdReceipt.staff.Phone})\nPassword: ${createdReceipt.password}`,
                        'staff-details'
                      )
                    }
                    className="min-h-[36px] px-3 rounded-lg bg-[#12345A] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {copiedField === 'staff-details' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Copy Login Details
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PERFORMANCE REPORTS TAB */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 flex flex-wrap items-end gap-3">
            <label className="text-xs space-y-1">
              <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Staff Member</span>
              <select
                value={reportStaffId}
                onChange={(e) => setReportStaffId(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="">All Staff</option>
                {staffList.map((s) => (
                  <option key={s.User_ID} value={s.User_ID}>
                    {s.Staff_Code} · {s.Full_Name}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Period</span>
              <select
                value={reportPreset}
                onChange={(e) => {
                  setReportPreset(e.target.value);
                  setReportFrom('');
                  setReportTo('');
                }}
                className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              >
                <option value="today">Today</option>
                <option value="yesterday">Yesterday</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="month_pick">Select Month</option>
                <option value="all">All Time</option>
              </select>
            </label>
            {reportPreset === 'month_pick' && (
              <label className="text-xs space-y-1">
                <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Month</span>
                <input
                  type="month"
                  value={reportMonth}
                  onChange={(e) => setReportMonth(e.target.value)}
                  className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                />
              </label>
            )}
            <label className="text-xs space-y-1">
              <span className="font-semibold text-slate-600 dark:text-zinc-400 block">From</span>
              <input
                type="date"
                value={reportFrom}
                onChange={(e) => setReportFrom(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </label>
            <label className="text-xs space-y-1">
              <span className="font-semibold text-slate-600 dark:text-zinc-400 block">To</span>
              <input
                type="date"
                value={reportTo}
                onChange={(e) => setReportTo(e.target.value)}
                className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </label>
            <button
              type="button"
              onClick={() => void loadReports()}
              className="min-h-[38px] px-3.5 rounded-lg bg-[#12345A] text-white text-xs font-bold cursor-pointer"
            >
              {loadingReports ? 'Loading...' : 'Apply'}
            </button>
            <button
              type="button"
              onClick={() => void handleExportCsv()}
              className="min-h-[38px] px-3.5 rounded-lg border border-emerald-700 text-emerald-700 dark:text-emerald-400 text-xs font-bold flex items-center gap-1.5 cursor-pointer ml-auto"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            {[
              { label: 'Active Orders', val: reportTotals.ordersCount },
              { label: 'Pending Orders', val: reportTotals.pendingOrdersCount },
              { label: 'Completed Orders', val: reportTotals.completedOrdersCount },
              { label: 'Finalized Invoices', val: reportTotals.invoicesCount },
              { label: 'Finalized Sales', val: formatInr(reportTotals.totalSales) },
            ].map((k) => (
              <div
                key={k.label}
                className="p-4 rounded-xl bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800"
              >
                <div className="text-[11px] text-slate-500 dark:text-zinc-400">{k.label}</div>
                <div className="text-xl font-extrabold font-mono tabular-nums mt-1">{k.val}</div>
              </div>
            ))}
          </div>

          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                <tr>
                  <th className="px-4 py-3 font-bold">Staff ID</th>
                  <th className="px-4 py-3 font-bold">Name</th>
                  <th className="px-4 py-3 font-bold text-right">Orders</th>
                  <th className="px-4 py-3 font-bold text-right">Pending</th>
                  <th className="px-4 py-3 font-bold text-right">Completed</th>
                  <th className="px-4 py-3 font-bold text-right">Invoices</th>
                  <th className="px-4 py-3 font-bold text-right">Total Sales</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {reportRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                      No staff performance rows found for this filter.
                    </td>
                  </tr>
                ) : (
                  reportRows.map((r) => (
                    <tr key={r.staffUserId}>
                      <td className="px-4 py-3 font-mono font-bold">{r.staffCode}</td>
                      <td className="px-4 py-3 font-semibold">{r.staffName}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.ordersCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.pendingOrdersCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.completedOrdersCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums">{r.invoicesCount}</td>
                      <td className="px-4 py-3 text-right font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                        {formatInr(r.totalSales)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <div className="px-4 py-2.5 text-[11px] text-slate-500 border-t border-slate-100 dark:border-zinc-800">
              Cancelled orders and cancelled invoices are excluded. Orders created are tracked separately from finalized sales invoices.
            </div>
          </section>
        </div>
      )}

      {/* INCENTIVES TAB */}
      {subTab === 'incentives' && (
        <div className="space-y-5">
          <form
            onSubmit={handleSaveIncentiveConfig}
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Optional Staff Incentive Configuration
                </h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Disabled by default. Separate from Customer &amp; Mechanic loyalty points. Owner approval is required before payout.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={incentiveConfig.enabled}
                  onChange={(e) => setIncentiveConfig((c) => ({ ...c, enabled: e.target.checked }))}
                  className="w-4 h-4 accent-[#16A34A]"
                />
                {incentiveConfig.enabled ? 'Incentives Enabled' : 'Incentives Disabled'}
              </label>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <label className="text-xs space-y-1">
                <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Fixed ₹ / Finalized Invoice</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={incentiveConfig.fixedPerInvoice}
                  onChange={(e) =>
                    setIncentiveConfig((c) => ({ ...c, fixedPerInvoice: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-semibold text-slate-600 dark:text-zinc-400 block">% of Eligible Sales</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  step="0.01"
                  value={incentiveConfig.salesPercent}
                  onChange={(e) =>
                    setIncentiveConfig((c) => ({ ...c, salesPercent: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Monthly Sales Target (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={incentiveConfig.monthlySalesTarget}
                  onChange={(e) =>
                    setIncentiveConfig((c) => ({ ...c, monthlySalesTarget: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="font-semibold text-slate-600 dark:text-zinc-400 block">Target Achievement Bonus (₹)</span>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={incentiveConfig.targetAchievementBonus}
                  onChange={(e) =>
                    setIncentiveConfig((c) => ({ ...c, targetAchievementBonus: Number(e.target.value) || 0 }))
                  }
                  className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono text-xs"
                />
              </label>
            </div>
            <button
              type="submit"
              disabled={savingIncentive}
              className="min-h-[40px] px-4 rounded-lg bg-[#12345A] text-white text-xs font-bold cursor-pointer disabled:opacity-60"
            >
              {savingIncentive ? 'Saving...' : 'Save Incentive Rules'}
            </button>
          </form>

          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
            <div className="p-4 border-b border-slate-100 dark:border-zinc-800 flex items-center justify-between gap-3">
              <div className="text-xs font-bold">Monthly Incentive Approvals</div>
              <input
                type="month"
                value={incentiveMonth}
                onChange={(e) => setIncentiveMonth(e.target.value)}
                className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 dark:bg-zinc-950 text-slate-500 uppercase tracking-wider">
                  <tr>
                    <th className="px-4 py-3 font-bold">Staff</th>
                    <th className="px-4 py-3 font-bold text-right">Invoices</th>
                    <th className="px-4 py-3 font-bold text-right">Eligible Sales</th>
                    <th className="px-4 py-3 font-bold text-right">Calculated Total</th>
                    <th className="px-4 py-3 font-bold">Status</th>
                    <th className="px-4 py-3 font-bold text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {incentiveSummary.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                        No Staff accounts available.
                      </td>
                    </tr>
                  ) : (
                    incentiveSummary.map((row) => (
                      <tr key={row.staffUserId}>
                        <td className="px-4 py-3">
                          <div className="font-mono font-bold text-[11px] text-[#065295]">{row.staffCode}</div>
                          <div className="font-semibold">{row.staffName}</div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{row.invoiceCount}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums">{formatInr(row.totalSales)}</td>
                        <td className="px-4 py-3 text-right font-mono tabular-nums font-bold">
                          {formatInr(row.totalIncentiveAmount)}
                        </td>
                        <td className="px-4 py-3 font-semibold">{row.approvalStatus}</td>
                        <td className="px-4 py-3 text-right whitespace-nowrap space-x-1.5">
                          <button
                            type="button"
                            disabled={busyAction || !incentiveConfig.enabled}
                            onClick={() => void handleIncentiveAction(row.staffUserId, 'APPROVE')}
                            className="min-h-[30px] px-2.5 rounded-lg bg-[#16A34A] text-white text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={busyAction || row.approvalStatus !== 'APPROVED'}
                            onClick={() => void handleIncentiveAction(row.staffUserId, 'PAID')}
                            className="min-h-[30px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 text-[11px] font-bold disabled:opacity-40 cursor-pointer"
                          >
                            Mark Paid
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* STAFF PROFILE MODAL */}
      {selectedStaffId && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-4xl max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  {profileDetail ? `${profileDetail.staff.Full_Name} · ${profileDetail.staff.Staff_Code}` : 'Staff Profile'}
                </h3>
                {profileDetail && (
                  <p className="text-xs text-slate-500 font-mono">
                    @{profileDetail.staff.Username} · {profileDetail.staff.Phone} ·{' '}
                    {profileDetail.staff.Active ? 'Active' : 'Inactive'}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedStaffId(null);
                  setProfileDetail(null);
                }}
                aria-label="Close staff profile"
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {profileLoading || !profileDetail ? (
              <div className="py-12 text-center text-xs text-slate-500">Loading Staff profile...</div>
            ) : (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Orders</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums">{profileDetail.staff.ordersCount ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Pending</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums">{profileDetail.staff.pendingOrdersCount ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Invoices</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums">{profileDetail.staff.invoicesCount ?? 0}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    <div className="text-[11px] text-slate-500">Finalized Sales</div>
                    <div className="text-lg font-extrabold font-mono tabular-nums text-emerald-700 dark:text-emerald-400">
                      {formatInr(profileDetail.staff.totalSales ?? 0)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setEditingProfile((v) => !v)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    {editingProfile ? 'Cancel Edit' : 'Edit Details'}
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => void handleToggleStatus(profileDetail.staff)}
                    className="min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    {profileDetail.staff.Active ? 'Deactivate Account' : 'Activate Account'}
                  </button>
                </div>

                {editingProfile && (
                  <form onSubmit={handleSaveEdit} className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                    <input
                      value={editForm.fullName}
                      onChange={(e) => setEditForm((f) => ({ ...f, fullName: e.target.value }))}
                      placeholder="Full Name"
                      required
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <input
                      value={editForm.phone}
                      onChange={(e) => setEditForm((f) => ({ ...f, phone: e.target.value }))}
                      placeholder="Mobile"
                      required
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                    />
                    <input
                      value={editForm.email}
                      onChange={(e) => setEditForm((f) => ({ ...f, email: e.target.value }))}
                      placeholder="Email"
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <input
                      value={editForm.designation}
                      onChange={(e) => setEditForm((f) => ({ ...f, designation: e.target.value }))}
                      placeholder="Designation"
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <input
                      type="date"
                      value={editForm.joiningDate}
                      onChange={(e) => setEditForm((f) => ({ ...f, joiningDate: e.target.value }))}
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <input
                      value={editForm.address}
                      onChange={(e) => setEditForm((f) => ({ ...f, address: e.target.value }))}
                      placeholder="Address"
                      className="min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                    />
                    <button
                      type="submit"
                      disabled={busyAction}
                      className="sm:col-span-2 min-h-[38px] rounded-lg bg-[#12345A] text-white text-xs font-bold cursor-pointer"
                    >
                      Save Staff Details (ID remains {profileDetail.staff.Staff_Code})
                    </button>
                  </form>
                )}

                {/* Reset password */}
                <form
                  onSubmit={handleResetPassword}
                  className="p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 flex flex-col sm:flex-row gap-2.5 sm:items-center"
                >
                  <KeyRound className="w-4 h-4 text-slate-500 shrink-0" />
                  <input
                    type="password"
                    minLength={6}
                    value={resetPwd}
                    onChange={(e) => setResetPwd(e.target.value)}
                    placeholder="New password (min 6 chars)"
                    required
                    className="flex-1 min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                  />
                  <input
                    type="password"
                    minLength={6}
                    value={resetConfirm}
                    onChange={(e) => setResetConfirm(e.target.value)}
                    placeholder="Confirm new password"
                    required
                    className="flex-1 min-h-[36px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={busyAction}
                    className="min-h-[36px] px-3.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold whitespace-nowrap cursor-pointer"
                  >
                    Reset Password
                  </button>
                </form>

                {/* Order & Sales history */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-zinc-950 text-xs font-bold">
                      Orders Created ({profileDetail.orders.length})
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
                      {profileDetail.orders.length === 0 ? (
                        <div className="p-4 text-center text-slate-500">No orders yet.</div>
                      ) : (
                        profileDetail.orders.map((o) => (
                          <div key={o.Order_ID} className="px-3.5 py-2.5 flex justify-between gap-2">
                            <div>
                              <div className="font-mono font-bold">{o.Order_No}</div>
                              <div className="text-[11px] text-slate-500">{o.Buyer_Name} · {o.Status}</div>
                            </div>
                            <div className="font-mono tabular-nums font-semibold">{formatInr(o.Total_Amount)}</div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                  <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                    <div className="px-3.5 py-2.5 bg-slate-50 dark:bg-zinc-950 text-xs font-bold">
                      Sales Invoices ({profileDetail.sales.length})
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-zinc-800 text-xs">
                      {profileDetail.sales.length === 0 ? (
                        <div className="p-4 text-center text-slate-500">No sales invoices yet.</div>
                      ) : (
                        profileDetail.sales.map((s) => (
                          <div key={s.Sale_ID} className="px-3.5 py-2.5 flex justify-between gap-2">
                            <div>
                              <div className="font-mono font-bold">{s.Invoice_No}</div>
                              <div className="text-[11px] text-slate-500">{s.Buyer_Name} · {s.Payment_Mode}</div>
                            </div>
                            <div className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400">
                              {formatInr(s.Total_Amount)}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
