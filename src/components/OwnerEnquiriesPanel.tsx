import {
  Check,
  Copy,
  Download,
  Edit3,
  Eye,
  Loader2,
  Mail,
  MessageSquare,
  Phone,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import type { CustomerEnquiryRecord, EnquiryStatus } from '../types';
import {
  ENQUIRY_STATUSES,
  normalizeEnquiryList,
  normalizeEnquiryRecord,
} from '../utils/enquiryUtils';
import { PageHeader, EmptyState } from './erp';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

interface OwnerEnquiriesPanelProps {
  authHeaders: () => Record<string, string>;
  onUnauthorized?: () => void;
  onBanner?: (b: { type: 'ok' | 'err'; text: string } | null) => void;
  onEnquiriesChange?: (enquiries: CustomerEnquiryRecord[]) => void;
  initialQuery?: string;
  embedded?: boolean;
}

function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function downloadEnquiriesCsv(rows: CustomerEnquiryRecord[]): void {
  const headers = [
    'Enquiry ID',
    'Date',
    'Customer Name',
    'Business Name',
    'Mobile',
    'Email',
    'Product / Requirement',
    'Message',
    'Status',
    'Last Updated',
  ];
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((e) =>
      [
        e.Enquiry_ID,
        e.Date,
        e.Customer_Name,
        e.Business_Name || '',
        e.Mobile,
        e.Email || '',
        e.Requirement,
        e.Message || '',
        e.Status,
        e.Updated_At || '',
      ]
        .map(escapeCsvCell)
        .join(',')
    ),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `KMS_Customer_Enquiries_${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatDateTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function getStatusBadgeClass(status: EnquiryStatus): string {
  switch (status) {
    case 'NEW':
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900';
    case 'CONTACTED':
      return 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-900';
    case 'FOLLOW-UP':
      return 'bg-purple-50 dark:bg-purple-950/40 text-purple-800 dark:text-purple-300 border-purple-200 dark:border-purple-900';
    case 'CONVERTED':
      return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900';
    case 'CLOSED':
    default:
      return 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-zinc-700';
  }
}

export function OwnerEnquiriesPanel({
  authHeaders,
  onUnauthorized,
  onBanner,
  onEnquiriesChange,
  initialQuery = '',
  embedded = false,
}: OwnerEnquiriesPanelProps) {
  const [enquiries, setEnquiries] = useState<CustomerEnquiryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [statusFilter, setStatusFilter] = useState<'ALL' | EnquiryStatus>('ALL');

  const [updatingStatusId, setUpdatingStatusId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [viewingEnquiry, setViewingEnquiry] = useState<CustomerEnquiryRecord | null>(null);
  const [editingEnquiry, setEditingEnquiry] = useState<CustomerEnquiryRecord | null>(null);

  // Edit form state
  const [editName, setEditName] = useState('');
  const [editBusiness, setEditBusiness] = useState('');
  const [editMobile, setEditMobile] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editRequirement, setEditRequirement] = useState('');
  const [editMessage, setEditMessage] = useState('');
  const [editStatus, setEditStatus] = useState<EnquiryStatus>('NEW');
  const [editError, setEditError] = useState<string | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  useEffect(() => {
    if (initialQuery) setQuery(initialQuery);
  }, [initialQuery]);

  const applyEnquiriesList = useCallback(
    (rawList: unknown[]) => {
      const normalized = normalizeEnquiryList(rawList);
      setEnquiries(normalized);
      onEnquiriesChange?.(normalized);
      return normalized;
    },
    [onEnquiriesChange]
  );

  const loadEnquiries = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/enquiries', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not load customer enquiries.');
      }
      applyEnquiriesList(Array.isArray(data.enquiries) ? data.enquiries : []);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load enquiries.';
      setError(msg);
      onBanner?.({ type: 'err', text: msg });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onUnauthorized, onBanner, applyEnquiriesList]);

  useEffect(() => {
    void loadEnquiries();
  }, [loadEnquiries]);

  const statusCounts = useMemo(() => {
    const counts: Record<'ALL' | EnquiryStatus, number> = {
      ALL: enquiries.length,
      NEW: 0,
      CONTACTED: 0,
      'FOLLOW-UP': 0,
      CONVERTED: 0,
      CLOSED: 0,
    };
    for (const enq of enquiries) {
      counts[enq.Status] = (counts[enq.Status] || 0) + 1;
    }
    return counts;
  }, [enquiries]);

  const filteredEnquiries = useMemo(() => {
    const q = query.trim().toLowerCase();
    return enquiries.filter((e) => {
      if (statusFilter !== 'ALL' && e.Status !== statusFilter) return false;
      if (!q) return true;
      return `${e.Enquiry_ID} ${e.Customer_Name} ${e.Business_Name || ''} ${e.Mobile} ${e.Email || ''} ${e.Requirement} ${e.Message || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [enquiries, query, statusFilter]);

  const openEditModal = (enq: CustomerEnquiryRecord) => {
    setViewingEnquiry(null);
    setEditingEnquiry(enq);
    setEditName(enq.Customer_Name);
    setEditBusiness(enq.Business_Name || '');
    setEditMobile(enq.Mobile);
    setEditEmail(enq.Email || '');
    setEditRequirement(enq.Requirement);
    setEditMessage(enq.Message || '');
    setEditStatus(enq.Status);
    setEditError(null);
  };

  const handleStatusChange = async (enquiryId: string, nextStatus: EnquiryStatus) => {
    setUpdatingStatusId(enquiryId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/enquiries/${encodeURIComponent(enquiryId)}/status`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update enquiry status.');
      }
      const updatedItem = normalizeEnquiryRecord(data.enquiry);
      setEnquiries((prev) => {
        const next = normalizeEnquiryList(
          prev.map((item) =>
            item.Enquiry_ID === enquiryId
              ? updatedItem || { ...item, Status: nextStatus, Updated_At: new Date().toISOString() }
              : item
          )
        );
        onEnquiriesChange?.(next);
        return next;
      });
      if (viewingEnquiry?.Enquiry_ID === enquiryId) {
        setViewingEnquiry(updatedItem || { ...viewingEnquiry, Status: nextStatus });
      }
      onBanner?.({ type: 'ok', text: `Enquiry status updated to ${nextStatus}.` });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Status update failed.';
      setError(msg);
      onBanner?.({ type: 'err', text: msg });
    } finally {
      setUpdatingStatusId(null);
    }
  };

  const handleSaveEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editingEnquiry) return;

    const cleanName = editName.trim();
    const cleanBusiness = editBusiness.trim();
    const cleanMobile = editMobile.trim();
    const mobileDigits = cleanMobile.replace(/\D/g, '');
    const cleanEmail = editEmail.trim().toLowerCase();
    const cleanReq = editRequirement.trim();
    const cleanMsg = editMessage.trim();

    if (cleanName.length < 2) {
      setEditError('Customer name must be at least 2 characters.');
      return;
    }
    if (mobileDigits.length < 10 || mobileDigits.length > 15) {
      setEditError('Please enter a valid 10-digit mobile number.');
      return;
    }
    if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
      setEditError('Please enter a valid email address.');
      return;
    }
    if (cleanReq.length < 2) {
      setEditError('Product / spare parts requirement is required.');
      return;
    }
    if (cleanMsg.length < 3) {
      setEditError('Enquiry message must be at least 3 characters.');
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      const res = await fetch(`/api/owner/enquiries/${encodeURIComponent(editingEnquiry.Enquiry_ID)}`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({
          customerName: cleanName,
          businessName: cleanBusiness,
          mobile: cleanMobile,
          email: cleanEmail,
          requirement: cleanReq,
          message: cleanMsg,
          status: editStatus,
        }),
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not update enquiry.');
      }
      const saved = normalizeEnquiryRecord(data.enquiry) || {
        ...editingEnquiry,
        Customer_Name: cleanName,
        Business_Name: cleanBusiness,
        Mobile: cleanMobile,
        Email: cleanEmail,
        Requirement: cleanReq,
        Message: cleanMsg,
        Status: editStatus,
        Updated_At: new Date().toISOString(),
      };
      setEnquiries((prev) => {
        const next = normalizeEnquiryList(
          prev.map((item) => (item.Enquiry_ID === editingEnquiry.Enquiry_ID ? saved : item))
        );
        onEnquiriesChange?.(next);
        return next;
      });
      setEditingEnquiry(null);
      onBanner?.({ type: 'ok', text: `Enquiry ${saved.Enquiry_ID} updated.` });
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Failed to save enquiry changes.');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDelete = async (enquiryId: string) => {
    setDeletingId(enquiryId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/enquiries/${encodeURIComponent(enquiryId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401 || res.status === 403) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not delete enquiry.');
      }
      setEnquiries((prev) => {
        const next = prev.filter((e) => e.Enquiry_ID !== enquiryId);
        onEnquiriesChange?.(next);
        return next;
      });
      if (viewingEnquiry?.Enquiry_ID === enquiryId) setViewingEnquiry(null);
      setConfirmDeleteId(null);
      onBanner?.({ type: 'ok', text: 'Enquiry deleted permanently.' });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Delete failed.';
      setError(msg);
      onBanner?.({ type: 'err', text: msg });
    } finally {
      setDeletingId(null);
    }
  };

  const handleCopyMobile = async (enquiryId: string, mobile: string) => {
    try {
      await navigator.clipboard.writeText(mobile);
      setCopiedId(enquiryId);
      window.setTimeout(() => setCopiedId((prev) => (prev === enquiryId ? null : prev)), 1800);
    } catch {
      // Clipboard may be unavailable in restricted contexts
    }
  };

  return (
    <div className="space-y-5">
      {!embedded && (
        <PageHeader
          title={`Enquiries & Leads (${enquiries.length})`}
          subtitle="Review public customer enquiries, track follow-ups, update details, and convert leads into orders."
          icon={<MessageSquare className="w-5 h-5" />}
          actions={
            <>
              <button
                type="button"
                onClick={() => downloadEnquiriesCsv(filteredEnquiries)}
                disabled={filteredEnquiries.length === 0}
                className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => void loadEnquiries()}
                disabled={loading}
                className="min-h-[40px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </>
          }
        />
      )}

      {error && (
        <div
          role="alert"
          className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-medium flex items-center justify-between gap-3"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            className="underline font-semibold cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 space-y-4">
        {embedded && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Customer Enquiries ({filteredEnquiries.length})</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Newest enquiries first. View details, edit, update status, or delete records.
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => downloadEnquiriesCsv(filteredEnquiries)}
                disabled={filteredEnquiries.length === 0}
                className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export CSV
              </button>
              <button
                type="button"
                onClick={() => void loadEnquiries()}
                disabled={loading}
                className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                Refresh
              </button>
            </div>
          </div>
        )}

        {/* Search & Status Filters */}
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search by customer name, mobile, or product details..."
              className="w-full min-h-[42px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear enquiry search"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(['ALL', ...ENQUIRY_STATUSES] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap transition-colors ${
                  statusFilter === st
                    ? 'bg-emerald-700 text-white'
                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
                }`}
              >
                {st} ({statusCounts[st] ?? 0})
              </button>
            ))}
          </div>
        </div>

        {/* Content */}
        {loading && enquiries.length === 0 ? (
          <div className="py-12 flex items-center justify-center gap-3 text-xs text-slate-500 dark:text-zinc-400">
            <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
            <span>Loading customer enquiries from database...</span>
          </div>
        ) : filteredEnquiries.length === 0 ? (
          <EmptyState
            title={enquiries.length === 0 ? 'No customer enquiries yet' : 'No matching enquiries'}
            description={
              enquiries.length === 0
                ? 'Enquiries submitted through the public home page form will appear here automatically.'
                : 'Try clearing your search term or switching the status filter.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                  <th className="py-2.5 px-3 font-semibold">Date</th>
                  <th className="py-2.5 px-3 font-semibold">Customer</th>
                  <th className="py-2.5 px-3 font-semibold">Mobile</th>
                  <th className="py-2.5 px-3 font-semibold">Product</th>
                  <th className="py-2.5 px-3 font-semibold">Message</th>
                  <th className="py-2.5 px-3 font-semibold">Status</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                {filteredEnquiries.map((enq) => (
                  <tr
                    key={enq.Enquiry_ID}
                    className="hover:bg-slate-50/80 dark:hover:bg-zinc-800/40 align-top"
                  >
                    <td className="py-3 px-3 font-mono text-[11px] text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                      <div>{formatDateTime(enq.Date)}</div>
                      <div className="text-[10px] text-slate-400">{enq.Enquiry_ID}</div>
                    </td>
                    <td className="py-3 px-3 min-w-[150px]">
                      <div className="font-bold text-slate-900 dark:text-white">{enq.Customer_Name}</div>
                      {enq.Business_Name && (
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {enq.Business_Name}
                        </div>
                      )}
                      {enq.Email && (
                        <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400 truncate max-w-[190px]">
                          {enq.Email}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono whitespace-nowrap">
                      <div className="flex items-center gap-1.5">
                        <a
                          href={`tel:${enq.Mobile}`}
                          className="font-semibold text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3" />
                          {enq.Mobile}
                        </a>
                        <button
                          type="button"
                          onClick={() => void handleCopyMobile(enq.Enquiry_ID, enq.Mobile)}
                          title="Copy mobile number"
                          aria-label={`Copy mobile for ${enq.Customer_Name}`}
                          className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                        >
                          {copiedId === enq.Enquiry_ID ? (
                            <Check className="w-3 h-3 text-emerald-600" />
                          ) : (
                            <Copy className="w-3 h-3" />
                          )}
                        </button>
                      </div>
                    </td>
                    <td className="py-3 px-3 min-w-[160px] max-w-[220px]">
                      <div className="font-semibold text-slate-900 dark:text-zinc-100 break-words">
                        {enq.Requirement}
                      </div>
                    </td>
                    <td className="py-3 px-3 min-w-[180px] max-w-[280px]">
                      <div className="text-slate-600 dark:text-zinc-300 line-clamp-2 break-words">
                        {enq.Message || '—'}
                      </div>
                    </td>
                    <td className="py-3 px-3 whitespace-nowrap">
                      <div className="flex flex-col gap-1.5">
                        <span
                          className={`inline-block w-fit px-2 py-0.5 rounded-md border text-[10px] font-bold ${getStatusBadgeClass(
                            enq.Status
                          )}`}
                        >
                          {enq.Status}
                        </span>
                        <select
                          aria-label={`Status for enquiry ${enq.Customer_Name}`}
                          value={enq.Status}
                          disabled={updatingStatusId === enq.Enquiry_ID}
                          onChange={(e) =>
                            void handleStatusChange(enq.Enquiry_ID, e.target.value as EnquiryStatus)
                          }
                          className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px] font-semibold cursor-pointer"
                        >
                          {ENQUIRY_STATUSES.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setViewingEnquiry(enq)}
                          title="View enquiry details"
                          aria-label={`View enquiry ${enq.Customer_Name}`}
                          className="min-h-[34px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(enq)}
                          title="Edit enquiry"
                          aria-label={`Edit enquiry ${enq.Customer_Name}`}
                          className="min-h-[34px] px-2.5 rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/30 text-blue-700 dark:text-blue-300 hover:bg-blue-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Edit
                        </button>

                        {confirmDeleteId === enq.Enquiry_ID ? (
                          <span className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              disabled={deletingId === enq.Enquiry_ID}
                              onClick={() => void handleDelete(enq.Enquiry_ID)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-red-600 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="min-h-[34px] px-2 rounded-lg border border-slate-300 dark:border-zinc-700 text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(enq.Enquiry_ID)}
                            aria-label={`Delete enquiry from ${enq.Customer_Name}`}
                            className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* VIEW ENQUIRY DETAILS MODAL */}
      {viewingEnquiry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-lg w-full p-6 relative space-y-4 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setViewingEnquiry(null)}
              aria-label="Close enquiry details"
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="space-y-1 pr-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-bold text-slate-500">
                  {viewingEnquiry.Enquiry_ID}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${getStatusBadgeClass(
                    viewingEnquiry.Status
                  )}`}
                >
                  {viewingEnquiry.Status}
                </span>
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                {viewingEnquiry.Customer_Name}
              </h3>
              {viewingEnquiry.Business_Name && (
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {viewingEnquiry.Business_Name}
                </p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs">
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Mobile</div>
                <div className="font-mono font-bold mt-0.5 flex items-center gap-2">
                  <a
                    href={`tel:${viewingEnquiry.Mobile}`}
                    className="text-emerald-700 dark:text-emerald-400 hover:underline inline-flex items-center gap-1"
                  >
                    <Phone className="w-3.5 h-3.5" />
                    {viewingEnquiry.Mobile}
                  </a>
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Email</div>
                <div className="font-mono mt-0.5 break-all flex items-center gap-1">
                  {viewingEnquiry.Email ? (
                    <>
                      <Mail className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      <span>{viewingEnquiry.Email}</span>
                    </>
                  ) : (
                    '—'
                  )}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Submitted Date</div>
                <div className="font-mono mt-0.5">{formatDateTime(viewingEnquiry.Date)}</div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500">Last Updated</div>
                <div className="font-mono mt-0.5">
                  {viewingEnquiry.Updated_At ? formatDateTime(viewingEnquiry.Updated_At) : '—'}
                </div>
              </div>
            </div>

            <div className="space-y-2 text-xs">
              <div>
                <div className="text-[11px] font-semibold text-slate-500 mb-1">
                  Product / Spare Parts Requirement
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 font-semibold text-slate-900 dark:text-white">
                  {viewingEnquiry.Requirement}
                </div>
              </div>
              <div>
                <div className="text-[11px] font-semibold text-slate-500 mb-1">Enquiry Message</div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 whitespace-pre-wrap text-slate-700 dark:text-zinc-300">
                  {viewingEnquiry.Message || '—'}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <label className="text-xs font-semibold text-slate-600 dark:text-zinc-400">
                  Status:
                </label>
                <select
                  value={viewingEnquiry.Status}
                  disabled={updatingStatusId === viewingEnquiry.Enquiry_ID}
                  onChange={(e) =>
                    void handleStatusChange(
                      viewingEnquiry.Enquiry_ID,
                      e.target.value as EnquiryStatus
                    )
                  }
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold cursor-pointer"
                >
                  {ENQUIRY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => openEditModal(viewingEnquiry)}
                  className="min-h-[38px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  Edit Enquiry
                </button>
                <button
                  type="button"
                  onClick={() => setViewingEnquiry(null)}
                  className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* EDIT ENQUIRY MODAL */}
      {editingEnquiry && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl max-w-lg w-full p-6 relative space-y-4 max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setEditingEnquiry(null)}
              aria-label="Close edit enquiry modal"
              className="absolute right-4 top-4 text-slate-400 hover:text-slate-700 dark:hover:text-zinc-200 p-1 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>

            <div>
              <span className="font-mono text-[11px] font-bold text-slate-500">
                {editingEnquiry.Enquiry_ID}
              </span>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Edit Customer Enquiry
              </h3>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-3.5" noValidate>
              {editError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-700 dark:text-red-300 text-xs"
                >
                  {editError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Customer Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={editName}
                    onChange={(e) => setEditName(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Business / Garage Name
                  </label>
                  <input
                    type="text"
                    maxLength={160}
                    value={editBusiness}
                    onChange={(e) => setEditBusiness(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Mobile Number <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="tel"
                    required
                    maxLength={24}
                    value={editMobile}
                    onChange={(e) => setEditMobile(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Email Address
                  </label>
                  <input
                    type="email"
                    maxLength={160}
                    value={editEmail}
                    onChange={(e) => setEditEmail(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Product / Spare Parts Requirement <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  maxLength={300}
                  value={editRequirement}
                  onChange={(e) => setEditRequirement(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Enquiry Message <span className="text-red-500">*</span>
                </label>
                <textarea
                  rows={3}
                  required
                  maxLength={1500}
                  value={editMessage}
                  onChange={(e) => setEditMessage(e.target.value)}
                  className="w-full p-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                  Status
                </label>
                <select
                  value={editStatus}
                  onChange={(e) => setEditStatus(e.target.value as EnquiryStatus)}
                  className="w-full min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600 cursor-pointer"
                >
                  {ENQUIRY_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingEnquiry(null)}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold cursor-pointer"
                >
                  {savingEdit ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
