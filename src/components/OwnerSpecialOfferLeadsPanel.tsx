import { Clock, History, PhoneCall, RefreshCw, Search, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  OwnerSpecialOfferLeadsResponse,
  SpecialOfferLeadRecord,
  SpecialOfferLeadsSummary,
  SpecialOfferLeadStatus,
} from '../types';
import { parseSafeJson } from '../utils/safeApi';

interface OwnerSpecialOfferLeadsPanelProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
  onUnauthorized?: () => void;
  onSummaryChange?: (summary: SpecialOfferLeadsSummary) => void;
}

const LEAD_STATUS_OPTIONS: SpecialOfferLeadStatus[] = ['New', 'Contacted', 'Completed'];

function formatIstDateTime(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d);
  } catch {
    return d.toLocaleString();
  }
}

function getStatusSelectTone(status: SpecialOfferLeadStatus): string {
  if (status === 'Completed') {
    return 'border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300';
  }
  if (status === 'Contacted') {
    return 'border-sky-300 dark:border-sky-800 bg-sky-50 dark:bg-sky-950/60 text-[#065295] dark:text-sky-300';
  }
  return 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300';
}

export function OwnerSpecialOfferLeadsPanel({
  authHeaders,
  onBanner,
  onUnauthorized,
  onSummaryChange,
}: OwnerSpecialOfferLeadsPanelProps) {
  const [loading, setLoading] = useState(true);
  const [leads, setLeads] = useState<SpecialOfferLeadRecord[]>([]);
  const [summary, setSummary] = useState<SpecialOfferLeadsSummary>({
    total: 0,
    newCount: 0,
    contactedCount: 0,
    completedCount: 0,
  });
  const [error, setError] = useState<string | null>(null);

  const [mobileSearch, setMobileSearch] = useState('');
  const [productFilter, setProductFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | SpecialOfferLeadStatus>('ALL');
  const [updatingLeadId, setUpdatingLeadId] = useState<string | null>(null);
  const [historyLead, setHistoryLead] = useState<SpecialOfferLeadRecord | null>(null);
  const [noteDraft, setNoteDraft] = useState('');
  const [pendingStatusDraft, setPendingStatusDraft] = useState<SpecialOfferLeadStatus>('New');

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/special-offer-leads', {
        headers: { Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authorization required to view Special Offer leads.');
      }
      const data = await parseSafeJson<OwnerSpecialOfferLeadsResponse & { error?: string }>(res);
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load Special Offer customer leads.');
      }
      const list = Array.isArray(data.leads) ? data.leads : [];
      setLeads(list);
      const nextSummary = data.summary || {
        total: list.length,
        newCount: list.filter((l) => l.leadStatus === 'New').length,
        contactedCount: list.filter((l) => l.leadStatus === 'Contacted').length,
        completedCount: list.filter((l) => l.leadStatus === 'Completed').length,
      };
      setSummary(nextSummary);
      if (onSummaryChange) onSummaryChange(nextSummary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load customer leads.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onSummaryChange, onUnauthorized]);

  useEffect(() => {
    void loadLeads();
  }, [loadLeads]);

  const distinctProducts = useMemo(() => {
    const map = new Map<string, string>();
    for (const l of leads) {
      if (l.productId && !map.has(l.productId)) {
        map.set(l.productId, l.productName || l.productId);
      }
    }
    return Array.from(map.entries())
      .map(([productId, productName]) => ({ productId, productName }))
      .sort((a, b) => a.productName.localeCompare(b.productName));
  }, [leads]);

  const filteredLeads = useMemo(() => {
    const mobileNeedle = mobileSearch.replace(/\D/g, '');
    return leads.filter((l) => {
      if (productFilter !== 'ALL' && l.productId !== productFilter) return false;
      if (statusFilter !== 'ALL' && l.leadStatus !== statusFilter) return false;
      if (mobileNeedle && !String(l.customerMobile || '').includes(mobileNeedle)) return false;
      return true;
    });
  }, [leads, mobileSearch, productFilter, statusFilter]);

  const handleUpdateStatus = async (
    lead: SpecialOfferLeadRecord,
    nextStatus: SpecialOfferLeadStatus,
    notes?: string
  ) => {
    setUpdatingLeadId(lead.leadId);
    onBanner(null);
    try {
      const res = await fetch(`/api/owner/special-offer-leads/${encodeURIComponent(lead.leadId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...authHeaders() },
        credentials: 'same-origin',
        body: JSON.stringify({
          leadStatus: nextStatus,
          ...(notes !== undefined ? { statusNotes: notes } : {}),
        }),
      });
      if (res.status === 401 || res.status === 403) {
        if (onUnauthorized) onUnauthorized();
        throw new Error('Owner authorization required.');
      }
      const data = await parseSafeJson<{ ok?: boolean; lead?: SpecialOfferLeadRecord; error?: string }>(res);
      if (!res.ok || !data.ok || !data.lead) {
        throw new Error(data.error || 'Failed to update enquiry status.');
      }
      const updatedLead = data.lead;
      setLeads((prev) => {
        const nextList = prev.map((row) => (row.leadId === updatedLead.leadId ? updatedLead : row));
        const nextSummary: SpecialOfferLeadsSummary = {
          total: nextList.length,
          newCount: nextList.filter((l) => l.leadStatus === 'New').length,
          contactedCount: nextList.filter((l) => l.leadStatus === 'Contacted').length,
          completedCount: nextList.filter((l) => l.leadStatus === 'Completed').length,
        };
        setSummary(nextSummary);
        if (onSummaryChange) onSummaryChange(nextSummary);
        return nextList;
      });
      if (historyLead && historyLead.leadId === updatedLead.leadId) {
        setHistoryLead(updatedLead);
        setPendingStatusDraft(updatedLead.leadStatus);
        setNoteDraft('');
      }
      onBanner({
        type: 'ok',
        text: `Lead ${updatedLead.customerMobile} marked as ${updatedLead.leadStatus}.`,
      });
    } catch (err) {
      onBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update lead status.',
      });
    } finally {
      setUpdatingLeadId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-zinc-400">
            Total Enquiries
          </div>
          <div className="text-2xl font-black text-[#065295] dark:text-[#5EA8EC] mt-1 tabular-nums">
            {summary.total}
          </div>
        </div>
        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/60 dark:bg-amber-950/20 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wide text-amber-800 dark:text-amber-300">
            New Callbacks
          </div>
          <div className="text-2xl font-black text-amber-700 dark:text-amber-400 mt-1 tabular-nums">
            {summary.newCount}
          </div>
        </div>
        <div className="rounded-2xl border border-sky-200 dark:border-sky-900/60 bg-sky-50/60 dark:bg-sky-950/20 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wide text-[#065295] dark:text-sky-300">
            Contacted
          </div>
          <div className="text-2xl font-black text-[#065295] dark:text-sky-400 mt-1 tabular-nums">
            {summary.contactedCount}
          </div>
        </div>
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/60 dark:bg-emerald-950/20 p-4">
          <div className="text-[11px] font-bold uppercase tracking-wide text-emerald-800 dark:text-emerald-300">
            Completed
          </div>
          <div className="text-2xl font-black text-[#16A34A] dark:text-emerald-400 mt-1 tabular-nums">
            {summary.completedCount}
          </div>
        </div>
      </div>

      {/* Filters Toolbar */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={mobileSearch}
              onChange={(e) => setMobileSearch(e.target.value)}
              placeholder="Search by customer mobile number..."
              className="w-full min-h-[42px] pl-10 pr-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-medium tabular-nums"
            />
          </div>

          <select
            value={productFilter}
            onChange={(e) => setProductFilter(e.target.value)}
            aria-label="Filter leads by product"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
          >
            <option value="ALL">All Products ({leads.length})</option>
            {distinctProducts.map((p) => (
              <option key={p.productId} value={p.productId}>
                {p.productName}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'ALL' | SpecialOfferLeadStatus)}
            aria-label="Filter leads by status"
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
          >
            <option value="ALL">All Statuses</option>
            {LEAD_STATUS_OPTIONS.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => void loadLeads()}
            disabled={loading}
            className="min-h-[42px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-4 py-3 text-xs font-semibold text-red-700 dark:text-red-300">
            {error}
          </div>
        )}

        {loading && leads.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
            Loading customer callback leads from PostgreSQL...
          </div>
        ) : filteredLeads.length === 0 ? (
          <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400 border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl">
            No matching Special Offer callback enquiries found.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-[11px] uppercase tracking-wide text-slate-500 dark:text-zinc-400">
                  <th className="py-2.5 px-3 font-bold">Mobile Number</th>
                  <th className="py-2.5 px-3 font-bold">Product Name</th>
                  <th className="py-2.5 px-3 font-bold">Enquiry Date &amp; Time</th>
                  <th className="py-2.5 px-3 font-bold">Source</th>
                  <th className="py-2.5 px-3 font-bold">Status</th>
                  <th className="py-2.5 px-3 font-bold text-right">History</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {filteredLeads.map((lead) => (
                  <tr key={lead.leadId} className="hover:bg-slate-50/80 dark:hover:bg-zinc-950/60">
                    <td className="py-3 px-3 font-bold text-[#065295] dark:text-[#5EA8EC] whitespace-nowrap tabular-nums">
                      <a
                        href={`tel:${lead.customerMobile}`}
                        className="inline-flex items-center gap-1.5 hover:underline"
                      >
                        <PhoneCall className="w-3.5 h-3.5 text-[#16A34A]" />
                        {lead.customerMobile}
                      </a>
                    </td>
                    <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white">
                      <div>{lead.productName}</div>
                      {lead.statusNotes && (
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 line-clamp-1">
                          {lead.statusNotes}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-zinc-300 whitespace-nowrap tabular-nums">
                      {formatIstDateTime(lead.enquiryAt)}
                    </td>
                    <td className="py-3 px-3 text-slate-600 dark:text-zinc-400 whitespace-nowrap">
                      {lead.source || 'Special Offers'}
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <select
                        value={lead.leadStatus}
                        disabled={updatingLeadId === lead.leadId}
                        onChange={(e) =>
                          void handleUpdateStatus(lead, e.target.value as SpecialOfferLeadStatus)
                        }
                        aria-label={`Lead status for ${lead.customerMobile}`}
                        className={`min-h-[34px] px-2.5 rounded-lg border text-xs font-bold cursor-pointer ${getStatusSelectTone(
                          lead.leadStatus
                        )}`}
                      >
                        {LEAD_STATUS_OPTIONS.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => {
                          setHistoryLead(lead);
                          setPendingStatusDraft(lead.leadStatus);
                          setNoteDraft('');
                        }}
                        className="min-h-[34px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <History className="w-3.5 h-3.5 text-[#065295] dark:text-[#5EA8EC]" />
                        History ({lead.statusHistory?.length || 1})
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Lead Details & Enquiry History Modal */}
      {historyLead && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="lead-history-modal-title"
        >
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-lg w-full shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between bg-[#065295] text-white">
              <div>
                <h3 id="lead-history-modal-title" className="text-sm font-extrabold">
                  Callback Enquiry History
                </h3>
                <p className="text-xs text-sky-100 tabular-nums mt-0.5">
                  {historyLead.customerMobile} · {historyLead.productName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryLead(null)}
                aria-label="Close history modal"
                className="w-9 h-9 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-5 overflow-y-auto">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-4 space-y-3">
                <div className="text-xs font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                  Update Status &amp; Add Note
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <select
                    value={pendingStatusDraft}
                    onChange={(e) => setPendingStatusDraft(e.target.value as SpecialOfferLeadStatus)}
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-bold"
                  >
                    {LEAD_STATUS_OPTIONS.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={noteDraft}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    placeholder="Call outcome / note (optional)"
                    className="sm:col-span-2 min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
                  />
                </div>
                <button
                  type="button"
                  disabled={updatingLeadId === historyLead.leadId}
                  onClick={() => void handleUpdateStatus(historyLead, pendingStatusDraft, noteDraft)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#16A34A] hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold cursor-pointer"
                >
                  {updatingLeadId === historyLead.leadId ? 'Saving...' : 'Save Status Update'}
                </button>
              </div>

              <div className="space-y-2.5">
                <div className="text-xs font-extrabold text-slate-700 dark:text-zinc-200 flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5 text-[#16A34A]" />
                  Chronological Activity Log
                </div>
                <div className="space-y-2">
                  {(historyLead.statusHistory || []).map((entry, idx) => (
                    <div
                      key={`${entry.changedAt}-${idx}`}
                      className="rounded-xl border border-slate-200 dark:border-zinc-800 p-3 bg-white dark:bg-zinc-950/60 space-y-1"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-extrabold text-[#065295] dark:text-[#5EA8EC]">
                          {entry.status}
                        </span>
                        <span className="text-slate-500 dark:text-zinc-400 tabular-nums">
                          {formatIstDateTime(entry.changedAt)}
                        </span>
                      </div>
                      <p className="text-xs text-slate-700 dark:text-zinc-300">
                        {entry.note || `Status set to ${entry.status}`}
                      </p>
                      <div className="text-[10px] text-slate-500 dark:text-zinc-500">
                        Updated by: {entry.changedBy || 'SYSTEM'}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
