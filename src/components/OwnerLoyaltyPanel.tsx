import {
  Award,
  CheckCircle2,
  Download,
  FileText,
  Gift,
  History,
  Loader2,
  Plus,
  RefreshCw,
  Save,
  Search,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  X,
  XCircle,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import type {
  LoyaltySettlementMethod,
  MechanicLoyaltyConfig,
  MechanicLoyaltySlab,
  OwnerLoyaltyDashboardResponse,
  OwnerLoyaltyMonthlyRow,
} from '../types';
import { DataTable, FilterPanel, KPIStatCard, PageHeader, StatusBadge, type DataTableColumn } from './erp';

interface OwnerLoyaltyPanelProps {
  authHeaders: () => Record<string, string>;
  onLogout: () => void;
}

type LoyaltySubTab = 'overview' | 'settings' | 'history';

function fmtInr(value: number | null | undefined): string {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n)) return '₹0.00';
  return `₹${n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function OwnerLoyaltyPanel({ authHeaders, onLogout }: OwnerLoyaltyPanelProps) {
  const [subTab, setSubTab] = useState<LoyaltySubTab>('overview');
  const [monthKey, setMonthKey] = useState(() => new Date().toISOString().slice(0, 7));
  const [dashboard, setDashboard] = useState<OwnerLoyaltyDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [banner, setBanner] = useState<{ type: 'ok' | 'err' | 'warn'; text: string } | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'PENDING' | 'SETTLED' | 'REJECTED'>('ALL');
  const [historyView, setHistoryView] = useState<'discounts' | 'ledger' | 'settlements'>('discounts');

  // Modals
  const [approvalRow, setApprovalRow] = useState<OwnerLoyaltyMonthlyRow | null>(null);
  const [approvalDecision, setApprovalDecision] = useState<'APPROVE' | 'REJECT'>('APPROVE');
  const [settlementMethod, setSettlementMethod] = useState<LoyaltySettlementMethod>('WALLET_CREDIT');
  const [overrideAmountInput, setOverrideAmountInput] = useState('');
  const [approvalNotes, setApprovalNotes] = useState('');
  const [approvalBusy, setApprovalBusy] = useState(false);

  const [adjustRow, setAdjustRow] = useState<OwnerLoyaltyMonthlyRow | null>(null);
  const [adjustDirection, setAdjustDirection] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [adjustAmount, setAdjustAmount] = useState('');
  const [adjustNotes, setAdjustNotes] = useState('');
  const [adjustBusy, setAdjustBusy] = useState(false);

  const [redemptionBusyId, setRedemptionBusyId] = useState<string | null>(null);

  // Settings draft
  const [configDraft, setConfigDraft] = useState<MechanicLoyaltyConfig | null>(null);
  const [savingSettings, setSavingSettings] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/owner/loyalty/dashboard?month=${encodeURIComponent(monthKey)}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      const data = (await res.json()) as OwnerLoyaltyDashboardResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load Mechanic Loyalty dashboard.');
      }
      setDashboard(data);
      setConfigDraft(data.config);
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to load Mechanic Loyalty data.',
      });
    } finally {
      setLoading(false);
    }
  }, [monthKey, authHeaders, onLogout]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  const filteredRows = useMemo(() => {
    const rows = dashboard?.rows || [];
    const q = searchQuery.trim().toLowerCase();
    return rows.filter((r) => {
      if (statusFilter !== 'ALL' && r.approvalStatus !== statusFilter) return false;
      if (!q) return true;
      return `${r.mechanicName} ${r.username} ${r.phone} ${r.slabLabel}`.toLowerCase().includes(q);
    });
  }, [dashboard, searchQuery, statusFilter]);

  function openApprovalModal(row: OwnerLoyaltyMonthlyRow) {
    setApprovalRow(row);
    setApprovalDecision('APPROVE');
    setSettlementMethod(row.settlementMethod || 'WALLET_CREDIT');
    setOverrideAmountInput(String(row.monthEndRewardAmount.toFixed(2)));
    setApprovalNotes('');
  }

  async function handleSubmitRewardApproval(e: FormEvent) {
    e.preventDefault();
    if (!approvalRow) return;
    setApprovalBusy(true);
    setBanner(null);
    try {
      const overrideVal = overrideAmountInput.trim() !== '' ? Number(overrideAmountInput) : undefined;
      const res = await fetch('/api/owner/loyalty/approve-reward', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mechanicUserId: approvalRow.mechanicUserId,
          monthKey: approvalRow.monthKey,
          decision: approvalDecision,
          settlementMethod,
          ...(approvalDecision === 'APPROVE' && overrideVal !== undefined && Number.isFinite(overrideVal)
            ? { overrideAmount: overrideVal }
            : {}),
          notes: approvalNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not process reward approval.');
      }
      setBanner({
        type: 'ok',
        text:
          approvalDecision === 'REJECT'
            ? `Monthly reward for ${approvalRow.mechanicName} (${approvalRow.monthKey}) marked REJECTED.`
            : `Settled ${fmtInr(data.settlement?.amount)} for ${approvalRow.mechanicName} via ${
                settlementMethod === 'CREDIT_NOTE'
                  ? `Credit Note (${data.settlement?.creditNoteNumber || 'Issued'})`
                  : 'Reward Wallet Credit'
              }.`,
      });
      setApprovalRow(null);
      void loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Reward approval failed.',
      });
    } finally {
      setApprovalBusy(false);
    }
  }

  async function handleSubmitWalletAdjust(e: FormEvent) {
    e.preventDefault();
    if (!adjustRow) return;
    const amt = Number(adjustAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setBanner({ type: 'err', text: 'Enter a valid adjustment amount greater than ₹0.' });
      return;
    }
    setAdjustBusy(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/loyalty/adjust-wallet', {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          mechanicUserId: adjustRow.mechanicUserId,
          direction: adjustDirection,
          amount: amt,
          notes: adjustNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Wallet adjustment failed.');
      }
      setBanner({
        type: 'ok',
        text: `Wallet ${adjustDirection.toLowerCase()} of ${fmtInr(amt)} applied for ${adjustRow.mechanicName}.`,
      });
      setAdjustRow(null);
      setAdjustAmount('');
      setAdjustNotes('');
      void loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to adjust wallet.',
      });
    } finally {
      setAdjustBusy(false);
    }
  }

  async function handleRedemptionDecision(ledgerId: string, decision: 'APPROVE' | 'REJECT') {
    setRedemptionBusyId(ledgerId);
    setBanner(null);
    try {
      const res = await fetch(`/api/owner/loyalty/redemptions/${encodeURIComponent(ledgerId)}/decision`, {
        method: 'POST',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update redemption request.');
      }
      setBanner({
        type: 'ok',
        text: `Wallet redemption request ${decision === 'APPROVE' ? 'approved & debited' : 'rejected'}.`,
      });
      void loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update redemption request.',
      });
    } finally {
      setRedemptionBusyId(null);
    }
  }

  async function handleSaveSettings(e: FormEvent) {
    e.preventDefault();
    if (!configDraft) return;
    setSavingSettings(true);
    setBanner(null);
    try {
      const res = await fetch('/api/owner/loyalty/settings', {
        method: 'PUT',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify(configDraft),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to save loyalty settings.');
      }
      setConfigDraft(data.config);
      setBanner({
        type: 'ok',
        text: 'Mechanic Loyalty slab tiers and margin protection rules saved.',
      });
      void loadDashboard();
    } catch (err) {
      setBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to save loyalty settings.',
      });
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleExportExcel() {
    try {
      const res = await fetch(`/api/owner/loyalty/export?month=${encodeURIComponent(monthKey)}`, {
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401 || res.status === 403) {
        onLogout();
        return;
      }
      if (!res.ok) throw new Error('Export failed.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kms-mechanic-loyalty-${monthKey}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setBanner({ type: 'err', text: 'Unable to download Excel report.' });
    }
  }

  function updateSlabField(idx: number, patch: Partial<MechanicLoyaltySlab>) {
    setConfigDraft((prev) => {
      if (!prev) return prev;
      const nextSlabs = prev.slabs.map((s, i) => (i === idx ? { ...s, ...patch } : s));
      return { ...prev, slabs: nextSlabs };
    });
  }

  function addNewSlab() {
    setConfigDraft((prev) => {
      if (!prev) return prev;
      const idx = prev.slabs.length + 1;
      return {
        ...prev,
        slabs: [
          ...prev.slabs,
          {
            slabId: `SLAB-${idx}`,
            label: `Tier ${idx}`,
            minPurchase: 100000,
            maxPurchase: null,
            invoiceDiscountPct: 5,
            monthEndRewardPct: 3,
            effectiveDate: new Date().toISOString().slice(0, 10),
            rewardExpiryDays: prev.defaultRewardExpiryDays || 90,
            enabled: true,
          },
        ],
      };
    });
  }

  const columns: Array<DataTableColumn<OwnerLoyaltyMonthlyRow>> = [
    {
      key: 'mechanic',
      header: 'Mechanic',
      sortValue: (r) => r.mechanicName,
      render: (r) => (
        <div>
          <div className="font-bold text-[#1E293B] dark:text-white">{r.mechanicName}</div>
          <div className="text-[11px] font-mono text-slate-500">
            @{r.username} {r.phone ? `· ${r.phone}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'purchases',
      header: 'Monthly Purchases',
      align: 'right',
      sortValue: (r) => r.monthlyPurchases,
      render: (r) => (
        <div className="font-mono tabular-nums">
          <div className="font-bold">{fmtInr(r.monthlyPurchases)}</div>
          <div className="text-[10px] text-slate-500">{r.invoiceCount} inv</div>
        </div>
      ),
    },
    {
      key: 'slab',
      header: 'Slab',
      sortValue: (r) => r.slabLabel,
      render: (r) => <span className="font-semibold text-[#12345A] dark:text-blue-300">{r.slabLabel}</span>,
    },
    {
      key: 'invPct',
      header: 'Inv Disc %',
      align: 'right',
      sortValue: (r) => r.invoiceDiscountPct,
      render: (r) => <span className="font-mono">{r.invoiceDiscountPct}%</span>,
    },
    {
      key: 'invGiven',
      header: 'Inv Disc Given',
      align: 'right',
      sortValue: (r) => r.invoiceDiscountGiven,
      render: (r) => <span className="font-mono text-emerald-700 dark:text-emerald-400">{fmtInr(r.invoiceDiscountGiven)}</span>,
    },
    {
      key: 'rewPct',
      header: 'Reward %',
      align: 'right',
      sortValue: (r) => r.monthEndRewardPct,
      render: (r) => <span className="font-mono">{r.monthEndRewardPct}%</span>,
    },
    {
      key: 'rewAmt',
      header: 'Est. Reward',
      align: 'right',
      sortValue: (r) => r.monthEndRewardAmount,
      render: (r) => (
        <div className="font-mono tabular-nums">
          <div className="font-bold text-[#2563EB] dark:text-blue-400">{fmtInr(r.monthEndRewardAmount)}</div>
          {r.creditNoteNumber && <div className="text-[10px] text-slate-500">{r.creditNoteNumber}</div>}
        </div>
      ),
    },
    {
      key: 'wallet',
      header: 'Wallet Balance',
      align: 'right',
      sortValue: (r) => r.walletBalance,
      render: (r) => <span className="font-mono font-bold">{fmtInr(r.walletBalance)}</span>,
    },
    {
      key: 'status',
      header: 'Status & Actions',
      render: (r) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge
            label={r.approvalStatus}
            tone={
              r.approvalStatus === 'SETTLED' || r.approvalStatus === 'APPROVED'
                ? 'success'
                : r.approvalStatus === 'REJECTED'
                  ? 'error'
                  : 'warning'
            }
          />
          {r.approvalStatus === 'PENDING' && r.monthEndRewardAmount > 0 && (
            <button
              type="button"
              onClick={() => openApprovalModal(r)}
              className="min-h-[28px] px-2.5 rounded-lg bg-[#2563EB] hover:bg-blue-700 text-white text-[11px] font-bold cursor-pointer"
            >
              Approve / Settle
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setAdjustRow(r);
              setAdjustDirection('CREDIT');
              setAdjustAmount('');
              setAdjustNotes('');
            }}
            className="min-h-[28px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-semibold cursor-pointer"
          >
            Adjust Wallet
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Mechanic Loyalty & Rewards"
        subtitle="Part A: Automatic Slab Invoice Discounts · Part B: Month-End Reward Approvals, Wallet Ledger & Credit Notes"
        icon={<Award className="w-5 h-5" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={monthKey}
              onChange={(e) => setMonthKey(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
            />
            <button
              type="button"
              onClick={() => void handleExportExcel()}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => void loadDashboard()}
              className="min-h-[38px] px-3.5 rounded-xl bg-[#12345A] hover:bg-[#0f2b4a] disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        }
      />

      {/* Sub-navigation */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            { id: 'overview', label: 'Monthly Performance & Approvals', icon: Users },
            { id: 'settings', label: 'Loyalty Slabs & Policies', icon: Settings },
            { id: 'history', label: 'Discounts, Wallet & Credit Notes', icon: History },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`min-h-[38px] px-4 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition cursor-pointer ${
                active
                  ? 'bg-[#12345A] border-[#12345A] text-white'
                  : 'bg-white dark:bg-zinc-900 border-slate-200 dark:border-zinc-800 text-[#1E293B] dark:text-zinc-200 hover:bg-slate-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {tab.label}
            </button>
          );
        })}
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-start justify-between gap-3 ${
            banner.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-950/30 dark:border-emerald-900 dark:text-emerald-200'
              : banner.type === 'warn'
                ? 'bg-amber-50 border-amber-200 text-amber-800 dark:bg-amber-950/30 dark:border-amber-900 dark:text-amber-200'
                : 'bg-red-50 border-red-200 text-red-800 dark:bg-red-950/30 dark:border-red-900 dark:text-red-200'
          }`}
        >
          <span>{banner.text}</span>
          <button type="button" onClick={() => setBanner(null)} className="shrink-0 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ---------- SUB-TAB 1: MONTHLY PERFORMANCE & APPROVALS ---------- */}
      {subTab === 'overview' && dashboard && (
        <div className="space-y-5">
          {/* 7 KPI Cards */}
          <div className="grid grid-cols-2 md:grid-cols-4 xl:grid-cols-7 gap-3">
            <KPIStatCard
              label="Total Mechanics"
              value={String(dashboard.summary.totalMechanics)}
              icon={Users}
              tone="primary"
            />
            <KPIStatCard
              label="Qualified Mechanics"
              value={String(dashboard.summary.qualifiedMechanics)}
              icon={Award}
              tone="success"
            />
            <KPIStatCard
              label="Monthly Net Purchases"
              value={fmtInr(dashboard.summary.totalMonthlyPurchases)}
              icon={FileText}
              tone="primary"
            />
            <KPIStatCard
              label="Auto Invoice Discounts"
              value={fmtInr(dashboard.summary.totalInvoiceDiscounts)}
              icon={Gift}
              tone="success"
            />
            <KPIStatCard
              label="Pending Rewards"
              value={fmtInr(dashboard.summary.totalPendingRewards)}
              icon={ShieldCheck}
              tone="warning"
            />
            <KPIStatCard
              label="Approved & Settled"
              value={fmtInr(dashboard.summary.totalApprovedAndSettledRewards)}
              icon={CheckCircle2}
              tone="success"
            />
            <KPIStatCard
              label="Wallet Liability"
              value={fmtInr(dashboard.summary.totalActiveWalletLiability)}
              subtitle={
                dashboard.summary.pendingRedemptionRequests > 0
                  ? `${dashboard.summary.pendingRedemptionRequests} redemption req pending`
                  : 'All settled'
              }
              icon={Wallet}
              tone={dashboard.summary.pendingRedemptionRequests > 0 ? 'warning' : 'default'}
            />
          </div>

          {/* Pending Redemption Requests */}
          {dashboard.pendingRedemptions.length > 0 && (
            <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900 rounded-xl p-4 space-y-3">
              <div className="text-xs font-extrabold text-amber-900 dark:text-amber-200 flex items-center gap-2">
                <Wallet className="w-4 h-4 text-amber-700" />
                Pending Mechanic Wallet Redemption Requests ({dashboard.pendingRedemptions.length})
              </div>
              <div className="space-y-2">
                {dashboard.pendingRedemptions.map((reqItem) => (
                  <div
                    key={reqItem.ledgerId}
                    className="bg-white dark:bg-zinc-900 border border-amber-200/80 dark:border-zinc-800 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <div className="font-bold">
                        {reqItem.mechanicName} ·{' '}
                        <span className="font-mono text-amber-800 dark:text-amber-300">
                          {fmtInr(reqItem.amount)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {new Date(reqItem.createdAt).toLocaleString()} · {reqItem.notes}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={redemptionBusyId === reqItem.ledgerId}
                        onClick={() => void handleRedemptionDecision(reqItem.ledgerId, 'APPROVE')}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-bold cursor-pointer"
                      >
                        Approve Debit
                      </button>
                      <button
                        type="button"
                        disabled={redemptionBusyId === reqItem.ledgerId}
                        onClick={() => void handleRedemptionDecision(reqItem.ledgerId, 'REJECT')}
                        className="min-h-[34px] px-3 rounded-lg border border-red-300 text-red-700 hover:bg-red-50 font-bold cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Filter Panel */}
          <FilterPanel>
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search mechanic name, username, phone, or slab..."
                className="w-full min-h-[38px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="flex items-center gap-1.5">
              {(['ALL', 'PENDING', 'SETTLED', 'REJECTED'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setStatusFilter(st)}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-bold cursor-pointer ${
                    statusFilter === st
                      ? 'bg-[#2563EB] text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </FilterPanel>

          {/* 9-Column Mechanic Performance DataTable */}
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-4 shadow-xs">
            <DataTable
              rows={filteredRows}
              columns={columns}
              rowKey={(r) => `${r.mechanicUserId}:${r.monthKey}`}
              initialSortKey="purchases"
              initialSortDir="desc"
              emptyTitle="No mechanic loyalty records found"
              emptyDescription="Registered mechanic accounts and their monthly net purchases appear here."
            />
          </div>
        </div>
      )}

      {/* ---------- SUB-TAB 2: LOYALTY SLABS & POLICY SETTINGS ---------- */}
      {subTab === 'settings' && configDraft && (
        <form onSubmit={handleSaveSettings} className="space-y-5">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <h3 className="text-sm font-extrabold text-[#12345A] dark:text-blue-300">
              Program Policies &amp; Margin Protection
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 cursor-pointer">
                <div>
                  <div className="text-xs font-bold">Loyalty Program Enabled</div>
                  <div className="text-[11px] text-slate-500">Auto-apply slab discounts on mechanic invoices.</div>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.enabled}
                  onChange={(e) => setConfigDraft({ ...configDraft, enabled: e.target.checked })}
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 cursor-pointer">
                <div>
                  <div className="text-xs font-bold">Allow Wallet + Invoice Discount</div>
                  <div className="text-[11px] text-slate-500">Stack wallet balance when instant slab discount applies.</div>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.allowWalletWithInvoiceDiscount}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, allowWalletWithInvoiceDiscount: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>

              <label className="flex items-center justify-between gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950 cursor-pointer">
                <div>
                  <div className="text-xs font-bold">Enforce Minimum Margin Floor</div>
                  <div className="text-[11px] text-slate-500">Block discounts that cut below Cost + Floor %.</div>
                </div>
                <input
                  type="checkbox"
                  checked={configDraft.requireMinMarginProtection}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, requireMinMarginProtection: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#2563EB]"
                />
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 max-w-xl">
              <div>
                <label className="block text-xs font-semibold mb-1">Minimum Margin Floor (%)</label>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  max="80"
                  value={configDraft.minMarginFloorPct}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, minMarginFloorPct: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold mb-1">Default Reward Expiry (Days)</label>
                <input
                  type="number"
                  min="1"
                  max="1825"
                  value={configDraft.defaultRewardExpiryDays}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, defaultRewardExpiryDays: Number(e.target.value) })
                  }
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                />
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-[#12345A] dark:text-blue-300">
                Monthly Purchase Slab Tiers
              </h3>
              <button
                type="button"
                onClick={addNewSlab}
                className="min-h-[34px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold flex items-center gap-1 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" /> Add Slab Tier
              </button>
            </div>

            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-zinc-950 font-bold text-slate-600 dark:text-zinc-300 border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-2.5">Enabled</th>
                    <th className="p-2.5">Label</th>
                    <th className="p-2.5">Min Purchase (₹)</th>
                    <th className="p-2.5">Max Purchase (₹)</th>
                    <th className="p-2.5">Inv Disc %</th>
                    <th className="p-2.5">Month-End Reward %</th>
                    <th className="p-2.5">Expiry Days</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {configDraft.slabs.map((slab, idx) => (
                    <tr key={slab.slabId}>
                      <td className="p-2.5">
                        <input
                          type="checkbox"
                          checked={slab.enabled}
                          onChange={(e) => updateSlabField(idx, { enabled: e.target.checked })}
                          className="w-4 h-4 accent-[#2563EB]"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="text"
                          value={slab.label}
                          onChange={(e) => updateSlabField(idx, { label: e.target.value })}
                          className="w-44 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min="0"
                          value={slab.minPurchase}
                          onChange={(e) => updateSlabField(idx, { minPurchase: Number(e.target.value) })}
                          className="w-28 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min="0"
                          placeholder="No cap"
                          value={slab.maxPurchase === null ? '' : slab.maxPurchase}
                          onChange={(e) =>
                            updateSlabField(idx, {
                              maxPurchase: e.target.value.trim() === '' ? null : Number(e.target.value),
                            })
                          }
                          className="w-28 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={slab.invoiceDiscountPct}
                          onChange={(e) =>
                            updateSlabField(idx, { invoiceDiscountPct: Number(e.target.value) })
                          }
                          className="w-20 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          step="0.1"
                          min="0"
                          max="50"
                          value={slab.monthEndRewardPct}
                          onChange={(e) =>
                            updateSlabField(idx, { monthEndRewardPct: Number(e.target.value) })
                          }
                          className="w-20 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min="1"
                          max="1825"
                          value={slab.rewardExpiryDays}
                          onChange={(e) =>
                            updateSlabField(idx, { rewardExpiryDays: Number(e.target.value) })
                          }
                          className="w-20 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={savingSettings}
                className="min-h-[42px] px-5 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-2 cursor-pointer"
              >
                {savingSettings ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Save Loyalty Slabs &amp; Policy
              </button>
            </div>
          </div>
        </form>
      )}

      {/* ---------- SUB-TAB 3: HISTORY & AUDIT ---------- */}
      {subTab === 'history' && dashboard && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-xl p-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            {(
              [
                { id: 'discounts', label: `Invoice Discounts (${dashboard.recentDiscounts.length})` },
                { id: 'ledger', label: `Wallet Ledger (${dashboard.recentLedger.length})` },
                { id: 'settlements', label: `Settlements & Credit Notes (${dashboard.settlements.length})` },
              ] as const
            ).map((hTab) => (
              <button
                key={hTab.id}
                type="button"
                onClick={() => setHistoryView(hTab.id)}
                className={`min-h-[34px] px-3.5 rounded-lg text-xs font-bold cursor-pointer ${
                  historyView === hTab.id
                    ? 'bg-[#12345A] text-white'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                }`}
              >
                {hTab.label}
              </button>
            ))}
          </div>

          {historyView === 'discounts' && (
            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-zinc-950 font-bold border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-2.5">Invoice</th>
                    <th className="p-2.5">Mechanic</th>
                    <th className="p-2.5">Slab</th>
                    <th className="p-2.5 text-right">Gross</th>
                    <th className="p-2.5 text-right">Inv Disc</th>
                    <th className="p-2.5 text-right">Wallet Used</th>
                    <th className="p-2.5 text-right">Net Payable</th>
                    <th className="p-2.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {dashboard.recentDiscounts.map((d) => (
                    <tr key={d.discountId}>
                      <td className="p-2.5 font-mono font-bold">{d.invoiceNo}</td>
                      <td className="p-2.5">{d.mechanicName}</td>
                      <td className="p-2.5">{d.slabLabel} ({d.discountPct}%)</td>
                      <td className="p-2.5 text-right font-mono">{fmtInr(d.grossAmount)}</td>
                      <td className="p-2.5 text-right font-mono text-emerald-700">-{fmtInr(d.discountAmount)}</td>
                      <td className="p-2.5 text-right font-mono">{fmtInr(d.walletRedeemedAmount)}</td>
                      <td className="p-2.5 text-right font-mono font-bold">{fmtInr(d.netAmount)}</td>
                      <td className="p-2.5">
                        <StatusBadge label={d.status} tone={d.status === 'APPLIED' ? 'success' : 'error'} />
                      </td>
                    </tr>
                  ))}
                  {dashboard.recentDiscounts.length === 0 && (
                    <tr>
                      <td colSpan={8} className="p-6 text-center text-slate-500">
                        No invoice discount records yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {historyView === 'ledger' && (
            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-zinc-950 font-bold border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Mechanic</th>
                    <th className="p-2.5">Entry Type</th>
                    <th className="p-2.5 text-right">Amount</th>
                    <th className="p-2.5 text-right">Balance After</th>
                    <th className="p-2.5">Status</th>
                    <th className="p-2.5">Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {dashboard.recentLedger.map((l) => (
                    <tr key={l.ledgerId}>
                      <td className="p-2.5 font-mono whitespace-nowrap">{new Date(l.createdAt).toLocaleString()}</td>
                      <td className="p-2.5 font-semibold">{l.mechanicName || l.mechanicUserId}</td>
                      <td className="p-2.5">{l.entryType.replace(/_/g, ' ')}</td>
                      <td className={`p-2.5 text-right font-mono font-bold ${l.direction === 'CREDIT' ? 'text-emerald-700' : 'text-red-600'}`}>
                        {l.direction === 'CREDIT' ? '+' : '-'}{fmtInr(l.amount)}
                      </td>
                      <td className="p-2.5 text-right font-mono">{fmtInr(l.balanceAfter)}</td>
                      <td className="p-2.5">
                        <StatusBadge
                          label={l.status}
                          tone={l.status === 'COMPLETED' ? 'success' : l.status === 'REJECTED' ? 'error' : 'warning'}
                        />
                      </td>
                      <td className="p-2.5 text-slate-500">{l.notes || '—'}</td>
                    </tr>
                  ))}
                  {dashboard.recentLedger.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        No wallet ledger entries recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {historyView === 'settlements' && (
            <div className="overflow-x-auto border border-slate-200 dark:border-zinc-800 rounded-xl">
              <table className="w-full text-xs text-left border-collapse">
                <thead className="bg-slate-50 dark:bg-zinc-950 font-bold border-b border-slate-200 dark:border-zinc-800">
                  <tr>
                    <th className="p-2.5">Date</th>
                    <th className="p-2.5">Month</th>
                    <th className="p-2.5">Mechanic</th>
                    <th className="p-2.5">Method</th>
                    <th className="p-2.5">Credit Note #</th>
                    <th className="p-2.5 text-right">Amount</th>
                    <th className="p-2.5">Tax Treatment &amp; Notes</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {dashboard.settlements.map((s) => (
                    <tr key={s.settlementId}>
                      <td className="p-2.5 font-mono whitespace-nowrap">{new Date(s.approvedAt).toLocaleString()}</td>
                      <td className="p-2.5 font-mono">{s.monthKey}</td>
                      <td className="p-2.5 font-semibold">{s.mechanicName}</td>
                      <td className="p-2.5 font-bold">{s.settlementMethod.replace(/_/g, ' ')}</td>
                      <td className="p-2.5 font-mono">{s.creditNoteNumber || '—'}</td>
                      <td className="p-2.5 text-right font-mono font-bold text-[#2563EB]">{fmtInr(s.amount)}</td>
                      <td className="p-2.5 text-slate-500">
                        {s.gstTaxTreatment}
                        {s.notes ? ` · ${s.notes}` : ''}
                      </td>
                    </tr>
                  ))}
                  {dashboard.settlements.length === 0 && (
                    <tr>
                      <td colSpan={7} className="p-6 text-center text-slate-500">
                        No month-end settlements recorded yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* ---------- REWARD APPROVAL & SETTLEMENT MODAL ---------- */}
      {approvalRow && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRewardApproval}
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#12345A] dark:text-white">
                Approve &amp; Settle Monthly Reward
              </h3>
              <button type="button" onClick={() => setApprovalRow(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs space-y-1">
              <div className="font-bold text-sm">{approvalRow.mechanicName} ({approvalRow.monthKey})</div>
              <div>
                Net Purchases: <span className="font-mono font-bold">{fmtInr(approvalRow.monthlyPurchases)}</span> · Slab:{' '}
                <span className="font-bold">{approvalRow.slabLabel}</span> ({approvalRow.monthEndRewardPct}%)
              </div>
              <div>
                Calculated Est. Reward:{' '}
                <span className="font-mono font-extrabold text-[#2563EB]">{fmtInr(approvalRow.monthEndRewardAmount)}</span>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setApprovalDecision('APPROVE')}
                className={`min-h-[38px] rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                  approvalDecision === 'APPROVE'
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'border-slate-200 dark:border-zinc-700'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" /> Approve &amp; Settle
              </button>
              <button
                type="button"
                onClick={() => setApprovalDecision('REJECT')}
                className={`min-h-[38px] rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5 cursor-pointer ${
                  approvalDecision === 'REJECT'
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'border-slate-200 dark:border-zinc-700'
                }`}
              >
                <XCircle className="w-3.5 h-3.5" /> Reject Reward
              </button>
            </div>

            {approvalDecision === 'APPROVE' && (
              <>
                <div>
                  <label className="block text-xs font-semibold mb-1">Settlement Method</label>
                  <select
                    value={settlementMethod}
                    onChange={(e) => setSettlementMethod(e.target.value as LoyaltySettlementMethod)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
                  >
                    <option value="WALLET_CREDIT">Credit to Mechanic Reward Wallet</option>
                    <option value="CREDIT_NOTE">Issue Accounting Credit Note (Post-Supply Rebate)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Approved Reward Amount (₹)</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0.01"
                    required
                    value={overrideAmountInput}
                    onChange={(e) => setOverrideAmountInput(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
                  />
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-semibold mb-1">Notes</label>
              <input
                type="text"
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                placeholder="Optional approval / credit note remarks"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setApprovalRow(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={approvalBusy}
                className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {approvalBusy ? 'Processing...' : approvalDecision === 'REJECT' ? 'Confirm Reject' : 'Confirm & Settle'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* ---------- MANUAL WALLET ADJUSTMENT MODAL ---------- */}
      {adjustRow && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitWalletAdjust}
            className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-md w-full p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-[#12345A] dark:text-white">
                Manual Reward Wallet Adjustment
              </h3>
              <button type="button" onClick={() => setAdjustRow(null)} className="cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs">
              <div className="font-bold">{adjustRow.mechanicName}</div>
              <div>Current Wallet Balance: <span className="font-mono font-bold">{fmtInr(adjustRow.walletBalance)}</span></div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setAdjustDirection('CREDIT')}
                className={`min-h-[36px] rounded-xl text-xs font-bold border cursor-pointer ${
                  adjustDirection === 'CREDIT'
                    ? 'bg-emerald-700 border-emerald-700 text-white'
                    : 'border-slate-200 dark:border-zinc-700'
                }`}
              >
                + Credit Bonus
              </button>
              <button
                type="button"
                onClick={() => setAdjustDirection('DEBIT')}
                className={`min-h-[36px] rounded-xl text-xs font-bold border cursor-pointer ${
                  adjustDirection === 'DEBIT'
                    ? 'bg-red-600 border-red-600 text-white'
                    : 'border-slate-200 dark:border-zinc-700'
                }`}
              >
                - Debit Correction
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Amount (₹)</label>
              <input
                type="number"
                step="0.01"
                min="0.01"
                required
                value={adjustAmount}
                onChange={(e) => setAdjustAmount(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1">Adjustment Reason</label>
              <input
                type="text"
                required
                value={adjustNotes}
                onChange={(e) => setAdjustNotes(e.target.value)}
                placeholder="e.g. Promotional adjustment or manual correction"
                className="w-full min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAdjustRow(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={adjustBusy}
                className="min-h-[38px] px-4 rounded-xl bg-[#2563EB] hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
              >
                {adjustBusy ? 'Saving...' : 'Apply Adjustment'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
