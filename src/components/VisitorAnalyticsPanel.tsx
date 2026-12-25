import {
  Activity,
  Download,
  Eye,
  Globe,
  History,
  Loader2,
  Mail,
  MailX,
  MessageSquare,
  Monitor,
  RefreshCw,
  Search,
  Smartphone,
  Tablet,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type {
  CustomerEnquiryRecord,
  EnquiryStatus,
  LeadConsentAuditRecord,
  SubscriptionStatus,
  VisitorAnalyticsData,
  VisitorLeadRecord,
} from '../types';

interface VisitorAnalyticsPanelProps {
  authHeaders: () => Record<string, string>;
  onUnauthorized?: () => void;
}

type SubTab = 'analytics' | 'leads' | 'enquiries';

function escapeCsvCell(raw: unknown): string {
  const s = String(raw ?? '');
  const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${neutralized.replace(/"/g, '""')}"`;
}

function downloadCsvFile(filename: string, headers: string[], rows: unknown[][]): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function formatShortDate(isoDate: string): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return isoDate;
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString();
}

export function VisitorAnalyticsPanel({ authHeaders, onUnauthorized }: VisitorAnalyticsPanelProps) {
  const [subTab, setSubTab] = useState<SubTab>('analytics');
  const [analytics, setAnalytics] = useState<VisitorAnalyticsData | null>(null);
  const [leads, setLeads] = useState<VisitorLeadRecord[]>([]);
  const [consentAudit, setConsentAudit] = useState<LeadConsentAuditRecord[]>([]);
  const [showAuditLog, setShowAuditLog] = useState(false);
  const [enquiries, setEnquiries] = useState<CustomerEnquiryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [graphMetric, setGraphMetric] = useState<'count' | 'unique'>('count');

  // Leads filters & actions
  const [leadQuery, setLeadQuery] = useState('');
  const [consentFilter, setConsentFilter] = useState<'ALL' | 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'NO_CONSENT'>('ALL');
  const [confirmRevokeLeadId, setConfirmRevokeLeadId] = useState<string | null>(null);
  const [revokingLeadId, setRevokingLeadId] = useState<string | null>(null);
  const [confirmDeleteLeadId, setConfirmDeleteLeadId] = useState<string | null>(null);
  const [deletingLeadId, setDeletingLeadId] = useState<string | null>(null);

  // Enquiries filters & actions
  const [enqQuery, setEnqQuery] = useState('');
  const [enqStatusFilter, setEnqStatusFilter] = useState<'ALL' | EnquiryStatus>('ALL');
  const [updatingEnqId, setUpdatingEnqId] = useState<string | null>(null);
  const [confirmDeleteEnqId, setConfirmDeleteEnqId] = useState<string | null>(null);
  const [deletingEnqId, setDeletingEnqId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = authHeaders();
      const [aRes, lRes, eRes, auditRes] = await Promise.all([
        fetch('/api/owner/visitor-analytics', { headers, credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/owner/leads', { headers, credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/owner/enquiries', { headers, credentials: 'same-origin', cache: 'no-store' }),
        fetch('/api/owner/leads/audit', { headers, credentials: 'same-origin', cache: 'no-store' }),
      ]);

      if (aRes.status === 401 || lRes.status === 401 || eRes.status === 401 || auditRes.status === 401) {
        onUnauthorized?.();
        return;
      }

      const [aJson, lJson, eJson, auditJson] = await Promise.all([
        aRes.json(),
        lRes.json(),
        eRes.json(),
        auditRes.json(),
      ]);
      if (!aRes.ok || !aJson.ok) throw new Error(aJson.error || 'Could not load visitor analytics.');
      if (!lRes.ok || !lJson.ok) throw new Error(lJson.error || 'Could not load email leads.');
      if (!eRes.ok || !eJson.ok) throw new Error(eJson.error || 'Could not load enquiries.');

      setAnalytics(aJson.analytics);
      setLeads(Array.isArray(lJson.leads) ? lJson.leads : []);
      setEnquiries(Array.isArray(eJson.enquiries) ? eJson.enquiries : []);
      setConsentAudit(auditRes.ok && Array.isArray(auditJson.audit) ? auditJson.audit : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load analytics and leads.');
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onUnauthorized]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const getLeadStatus = (l: VisitorLeadRecord): SubscriptionStatus => {
    if (l.Unsubscribe_Date || l.Subscription_Status === 'UNSUBSCRIBED') return 'UNSUBSCRIBED';
    if (l.Marketing_Consent) return 'SUBSCRIBED';
    return 'NO_CONSENT';
  };

  const eligibleCampaignLeads = useMemo(
    () =>
      leads.filter(
        (l) => l.Marketing_Consent === true && getLeadStatus(l) === 'SUBSCRIBED' && !l.Unsubscribe_Date
      ),
    [leads]
  );

  const filteredLeads = useMemo(() => {
    const q = leadQuery.trim().toLowerCase();
    return leads.filter((l) => {
      const status = getLeadStatus(l);
      if (consentFilter !== 'ALL' && status !== consentFilter) return false;
      if (!q) return true;
      return `${l.Name} ${l.Email} ${l.Mobile || ''} ${status}`.toLowerCase().includes(q);
    });
  }, [leads, leadQuery, consentFilter]);

  const filteredEnquiries = useMemo(() => {
    const q = enqQuery.trim().toLowerCase();
    return enquiries.filter((e) => {
      if (enqStatusFilter !== 'ALL' && e.Status !== enqStatusFilter) return false;
      if (!q) return true;
      return `${e.Customer_Name} ${e.Business_Name || ''} ${e.Email} ${e.Mobile} ${e.Requirement} ${e.Message || ''}`
        .toLowerCase()
        .includes(q);
    });
  }, [enquiries, enqQuery, enqStatusFilter]);

  const newEnquiriesCount = useMemo(
    () => enquiries.filter((e) => e.Status === 'NEW').length,
    [enquiries]
  );

  const handleUpdateEnquiryStatus = async (enquiryId: string, nextStatus: EnquiryStatus) => {
    setUpdatingEnqId(enquiryId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/enquiries/${encodeURIComponent(enquiryId)}/status`, {
        method: 'PATCH',
        headers: { ...authHeaders(), 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update enquiry status.');
      setEnquiries((prev) =>
        prev.map((item) => (item.Enquiry_ID === enquiryId ? { ...item, Status: nextStatus } : item))
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Status update failed.');
    } finally {
      setUpdatingEnqId(null);
    }
  };

  const handleRevokeLeadConsent = async (leadId: string) => {
    setRevokingLeadId(leadId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/leads/${encodeURIComponent(leadId)}/unsubscribe`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not revoke marketing consent.');
      if (data.lead) {
        setLeads((prev) => prev.map((l) => (l.Lead_ID === leadId ? data.lead : l)));
      }
      setConfirmRevokeLeadId(null);
      // Refresh audit log so the Owner revocation entry is immediately visible
      const auditRes = await fetch('/api/owner/leads/audit', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      if (auditRes.ok) {
        const auditJson = await auditRes.json();
        if (Array.isArray(auditJson.audit)) setConsentAudit(auditJson.audit);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to revoke consent.');
    } finally {
      setRevokingLeadId(null);
    }
  };

  const handleDeleteLead = async (leadId: string) => {
    setDeletingLeadId(leadId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/leads/${encodeURIComponent(leadId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not delete lead.');
      setLeads((prev) => prev.filter((l) => l.Lead_ID !== leadId));
      setConfirmDeleteLeadId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete lead.');
    } finally {
      setDeletingLeadId(null);
    }
  };

  const handleDeleteEnquiry = async (enquiryId: string) => {
    setDeletingEnqId(enquiryId);
    setError(null);
    try {
      const res = await fetch(`/api/owner/enquiries/${encodeURIComponent(enquiryId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (res.status === 401) {
        onUnauthorized?.();
        return;
      }
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not delete enquiry.');
      setEnquiries((prev) => prev.filter((e) => e.Enquiry_ID !== enquiryId));
      setConfirmDeleteEnqId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete enquiry.');
    } finally {
      setDeletingEnqId(null);
    }
  };

  const handleExportLeadsCsv = () => {
    downloadCsvFile(
      `KMS_Email_Leads_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Name', 'Email', 'Mobile', 'Marketing Consent', 'Subscription Status', 'Date Registered', 'Unsubscribe Date'],
      filteredLeads.map((l) => [
        l.Name,
        l.Email,
        l.Mobile || '',
        l.Marketing_Consent ? 'Opted In' : 'No Consent',
        getLeadStatus(l),
        l.Date_Registered,
        l.Unsubscribe_Date || '',
      ])
    );
  };

  const handleExportCampaignCsv = () => {
    downloadCsvFile(
      `KMS_Campaign_Eligible_Subscribers_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Name', 'Email', 'Mobile', 'Subscription Status', 'Date Registered'],
      eligibleCampaignLeads.map((l) => [
        l.Name,
        l.Email,
        l.Mobile || '',
        'SUBSCRIBED',
        l.Date_Registered,
      ])
    );
  };

  const handleExportEnquiriesCsv = () => {
    downloadCsvFile(
      `KMS_Customer_Enquiries_${new Date().toISOString().slice(0, 10)}.csv`,
      ['Customer Name', 'Business Name', 'Email', 'Mobile', 'Requirement', 'Message', 'Status', 'Date'],
      filteredEnquiries.map((e) => [
        e.Customer_Name,
        e.Business_Name || '',
        e.Email,
        e.Mobile,
        e.Requirement,
        e.Message || '',
        e.Status,
        e.Date,
      ])
    );
  };

  const dailySeries = analytics?.dailyGraph || [];
  const maxDailyValue = Math.max(
    1,
    ...dailySeries.map((pt) => (graphMetric === 'count' ? pt.count : pt.unique))
  );

  const trafficEntries = Object.entries(analytics?.trafficSources || {}).sort((a, b) => b[1] - a[1]);
  const totalTraffic = trafficEntries.reduce((sum, [, c]) => sum + c, 0) || 1;

  const deviceEntries = Object.entries(analytics?.deviceTypes || {}).sort((a, b) => b[1] - a[1]);
  const totalDevices = deviceEntries.reduce((sum, [, c]) => sum + c, 0) || 1;

  const getDeviceIcon = (label: string) => {
    if (label === 'Mobile') return Smartphone;
    if (label === 'Tablet') return Tablet;
    return Monitor;
  };

  const getStatusBadgeClass = (status: EnquiryStatus) => {
    if (status === 'NEW') {
      return 'bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-300 border-amber-200 dark:border-amber-900';
    }
    if (status === 'CONTACTED') {
      return 'bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-300 border-blue-200 dark:border-blue-900';
    }
    return 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900';
  };

  return (
    <div className="space-y-6">
      {/* Header & Sub-Tabs */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('analytics')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'analytics'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
            }`}
          >
            <Activity className="w-4 h-4" />
            Visitor Analytics
          </button>
          <button
            type="button"
            onClick={() => setSubTab('leads')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'leads'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
            }`}
          >
            <Mail className="w-4 h-4" />
            Email Leads ({leads.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('enquiries')}
            className={`min-h-[40px] px-4 rounded-xl text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors ${
              subTab === 'enquiries'
                ? 'bg-emerald-700 text-white'
                : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-200 dark:hover:bg-zinc-700'
            }`}
          >
            <MessageSquare className="w-4 h-4" />
            Enquiries ({enquiries.length}
            {newEnquiriesCount > 0 ? ` · ${newEnquiriesCount} New` : ''})
          </button>
        </div>

        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300 text-xs font-medium flex items-center justify-between gap-3">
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

      {loading && !analytics ? (
        <div className="p-10 bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl flex items-center justify-center gap-3 text-sm text-slate-500 dark:text-zinc-400">
          <Loader2 className="w-5 h-5 animate-spin text-emerald-600" />
          <span>Loading visitor analytics, email leads, and enquiries...</span>
        </div>
      ) : subTab === 'analytics' && analytics ? (
        <div className="space-y-6">
          {/* Top KPI Summary Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Eye className="w-3.5 h-3.5 text-emerald-600" />
                Total Visits
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                {analytics.totalVisits.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                Today: {analytics.dailyVisits} · 7d: {analytics.weeklyVisits} · 30d: {analytics.monthlyVisits}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-blue-600" />
                Unique Visitors
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                {analytics.uniqueVisitors.toLocaleString()}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                Today: {analytics.dailyUnique} · 7d: {analytics.weeklyUnique} · 30d: {analytics.monthlyUnique}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">
                First-Time vs Returning
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                {analytics.firstTimeVisitors} / {analytics.returningVisitors}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                Unique: {analytics.uniqueFirstTimeVisitors} new · {analytics.uniqueReturningVisitors} returning
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400 flex items-center gap-1.5">
                <Mail className="w-3.5 h-3.5 text-amber-600" />
                Captured Leads &amp; Enquiries
              </div>
              <div className="text-2xl font-extrabold font-mono tabular-nums mt-1">
                {leads.length} / {enquiries.length}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1">
                {eligibleCampaignLeads.length} campaign-eligible · {leads.filter((l) => getLeadStatus(l) === 'UNSUBSCRIBED').length} unsubscribed · {newEnquiriesCount} new enquiries
              </div>
            </div>
          </div>

          {/* Daily Visitor Graph (Last 14 Days) */}
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Daily Visitor Graph (Last 14 Days)</h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Privacy-friendly page visits without IP tracking or browser fingerprinting.
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setGraphMetric('count')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    graphMetric === 'count'
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Total Visits
                </button>
                <button
                  type="button"
                  onClick={() => setGraphMetric('unique')}
                  className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                    graphMetric === 'unique'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-300'
                  }`}
                >
                  Unique Visitors
                </button>
              </div>
            </div>

            <div className="overflow-x-auto pb-2">
              <div className="min-w-[560px] h-52 flex items-end gap-2 pt-6 px-1 border-b border-slate-200 dark:border-zinc-800">
                {dailySeries.map((pt) => {
                  const val = graphMetric === 'count' ? pt.count : pt.unique;
                  const pct = val > 0 ? Math.max(8, Math.round((val / maxDailyValue) * 100)) : 0;
                  return (
                    <div
                      key={pt.date}
                      className="flex-1 flex flex-col items-center justify-end h-full group relative"
                      title={`${formatShortDate(pt.date)}: ${pt.count} visits, ${pt.unique} unique`}
                    >
                      <span className="text-[10px] font-mono tabular-nums text-slate-600 dark:text-zinc-400 mb-1">
                        {val > 0 ? val : ''}
                      </span>
                      <div className="w-full max-w-[32px] h-full flex items-end">
                        <div
                          className={`w-full rounded-t-md transition-all ${
                            graphMetric === 'count'
                              ? 'bg-emerald-600 group-hover:bg-emerald-500'
                              : 'bg-blue-600 group-hover:bg-blue-500'
                          }`}
                          style={{ height: val > 0 ? `${pct}%` : '2px', opacity: val > 0 ? 1 : 0.25 }}
                        />
                      </div>
                      <span className="text-[10px] text-slate-500 dark:text-zinc-400 mt-1.5 whitespace-nowrap">
                        {formatShortDate(pt.date)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </section>

          {/* Most Viewed Products & Top Page Views */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-bold">Most Viewed Products</h3>
              {analytics.mostViewedProducts.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-6 text-center">
                  No product views recorded yet. Views are tracked automatically when customers open product details.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {analytics.mostViewedProducts.map((p, idx) => {
                    const maxP = analytics.mostViewedProducts[0]?.count || 1;
                    const widthPct = Math.max(8, Math.round((p.count / maxP) * 100));
                    return (
                      <div key={p.id} className="py-2.5 space-y-1.5">
                        <div className="flex items-center justify-between gap-3 text-xs">
                          <div className="min-w-0 truncate">
                            <span className="font-mono text-slate-400 mr-2">#{idx + 1}</span>
                            <span className="font-semibold text-slate-900 dark:text-white">{p.name}</span>
                          </div>
                          <span className="font-mono tabular-nums font-bold text-emerald-700 dark:text-emerald-400 shrink-0">
                            {p.count} view{p.count === 1 ? '' : 's'}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-emerald-600"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <h3 className="text-sm font-bold">Page Views</h3>
              {analytics.pageViews.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-6 text-center">
                  No page views recorded yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {analytics.pageViews.map((pv) => (
                    <div key={pv.path} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                      <span className="font-mono text-slate-700 dark:text-zinc-300 truncate">{pv.path}</span>
                      <span className="font-mono tabular-nums font-bold shrink-0">{pv.count}</span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          {/* Traffic Sources, Devices & Locations */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold">Traffic Sources</h3>
              {trafficEntries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">No traffic data yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {trafficEntries.map(([source, count]) => {
                    const pct = Math.round((count / totalTraffic) * 100);
                    return (
                      <div key={source} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium truncate">{source}</span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div className="h-full rounded-full bg-blue-600" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold">Device Types</h3>
              {deviceEntries.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">No device data yet.</p>
              ) : (
                <div className="space-y-2.5">
                  {deviceEntries.map(([device, count]) => {
                    const pct = Math.round((count / totalDevices) * 100);
                    const Icon = getDeviceIcon(device);
                    return (
                      <div key={device} className="space-y-1 text-xs">
                        <div className="flex items-center justify-between">
                          <span className="font-medium flex items-center gap-1.5">
                            <Icon className="w-3.5 h-3.5 text-slate-500" />
                            {device}
                          </span>
                          <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                            {count} ({pct}%)
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-slate-100 dark:bg-zinc-800 overflow-hidden">
                          <div className="h-full rounded-full bg-emerald-600" style={{ width: `${Math.max(4, pct)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <h3 className="text-sm font-bold flex items-center gap-1.5">
                <Globe className="w-4 h-4 text-emerald-600" />
                Visitor Locations
              </h3>
              {analytics.locations.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-4">
                  Country/city data is only recorded when reliably provided by hosting proxy headers (no fake estimates or IP storage).
                </p>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {analytics.locations.map((loc) => (
                    <div key={loc.label} className="py-2 flex items-center justify-between gap-2 text-xs">
                      <span className="truncate font-medium">{loc.label}</span>
                      <span className="font-mono tabular-nums text-slate-500 dark:text-zinc-400 shrink-0">
                        {loc.count}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        </div>
      ) : subTab === 'leads' ? (
        <div className="space-y-6">
          <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold">Email Leads ({filteredLeads.length})</h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Original registration dates are preserved. Unsubscribed contacts are automatically excluded from marketing campaigns and cannot be silently reactivated.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowAuditLog((v) => !v)}
                  className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <History className="w-3.5 h-3.5" />
                  Audit Log ({consentAudit.length})
                </button>
                <button
                  type="button"
                  onClick={handleExportCampaignCsv}
                  disabled={eligibleCampaignLeads.length === 0}
                  className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Campaign List ({eligibleCampaignLeads.length})
                </button>
                <button
                  type="button"
                  onClick={handleExportLeadsCsv}
                  disabled={filteredLeads.length === 0}
                  className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export CSV
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row gap-2.5">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={leadQuery}
                  onChange={(e) => setLeadQuery(e.target.value)}
                  placeholder="Search leads by name, email, mobile, or status..."
                  className="w-full min-h-[40px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                />
                {leadQuery && (
                  <button
                    type="button"
                    onClick={() => setLeadQuery('')}
                    aria-label="Clear lead search"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {([
                  { id: 'ALL', label: 'All' },
                  { id: 'SUBSCRIBED', label: 'Subscribed' },
                  { id: 'UNSUBSCRIBED', label: 'Unsubscribed' },
                  { id: 'NO_CONSENT', label: 'No Consent' },
                ] as const).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setConsentFilter(f.id)}
                    className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
                      consentFilter === f.id
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            {filteredLeads.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-zinc-400 py-8 text-center">
                No email leads matched your filter.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                      <th className="py-2.5 px-3 font-semibold">Name</th>
                      <th className="py-2.5 px-3 font-semibold">Email</th>
                      <th className="py-2.5 px-3 font-semibold">Mobile</th>
                      <th className="py-2.5 px-3 font-semibold">Consent &amp; Status</th>
                      <th className="py-2.5 px-3 font-semibold">Date Registered</th>
                      <th className="py-2.5 px-3 font-semibold">Unsubscribe Date</th>
                      <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                    {filteredLeads.map((lead) => {
                      const status = getLeadStatus(lead);
                      return (
                        <tr key={lead.Lead_ID} className="hover:bg-slate-50 dark:hover:bg-zinc-800/40">
                          <td className="py-3 px-3 font-semibold text-slate-900 dark:text-white">{lead.Name}</td>
                          <td className="py-3 px-3 font-mono">{lead.Email}</td>
                          <td className="py-3 px-3 font-mono text-slate-600 dark:text-zinc-400">
                            {lead.Mobile || '—'}
                          </td>
                          <td className="py-3 px-3 whitespace-nowrap">
                            <span
                              className={`inline-block px-2 py-0.5 rounded-md border text-[11px] font-semibold ${
                                status === 'SUBSCRIBED'
                                  ? 'bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-900'
                                  : status === 'UNSUBSCRIBED'
                                    ? 'bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 border-red-200 dark:border-red-900'
                                    : 'bg-slate-100 dark:bg-zinc-800 text-slate-600 dark:text-zinc-400 border-slate-200 dark:border-zinc-700'
                              }`}
                            >
                              {status === 'SUBSCRIBED'
                                ? 'SUBSCRIBED (Opted In)'
                                : status === 'UNSUBSCRIBED'
                                  ? 'UNSUBSCRIBED'
                                  : 'NO CONSENT'}
                            </span>
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {formatDateTime(lead.Date_Registered)}
                          </td>
                          <td className="py-3 px-3 font-mono text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {lead.Unsubscribe_Date ? formatDateTime(lead.Unsubscribe_Date) : '—'}
                          </td>
                          <td className="py-3 px-3 text-right whitespace-nowrap">
                            <div className="inline-flex items-center gap-1.5">
                              {status !== 'UNSUBSCRIBED' && (
                                confirmRevokeLeadId === lead.Lead_ID ? (
                                  <span className="inline-flex items-center gap-1">
                                    <button
                                      type="button"
                                      disabled={revokingLeadId === lead.Lead_ID}
                                      onClick={() => void handleRevokeLeadConsent(lead.Lead_ID)}
                                      className="px-2 py-1 rounded bg-amber-600 text-white font-semibold cursor-pointer"
                                    >
                                      Revoke
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setConfirmRevokeLeadId(null)}
                                      className="px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 cursor-pointer"
                                    >
                                      Cancel
                                    </button>
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setConfirmDeleteLeadId(null);
                                      setConfirmRevokeLeadId(lead.Lead_ID);
                                    }}
                                    title="Revoke marketing consent and unsubscribe"
                                    className="px-2 py-1 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 hover:bg-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <MailX className="w-3.5 h-3.5" />
                                    Revoke Consent
                                  </button>
                                )
                              )}

                              {confirmDeleteLeadId === lead.Lead_ID ? (
                                <span className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={deletingLeadId === lead.Lead_ID}
                                    onClick={() => void handleDeleteLead(lead.Lead_ID)}
                                    className="px-2 py-1 rounded bg-red-600 text-white font-semibold cursor-pointer"
                                  >
                                    Delete
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setConfirmDeleteLeadId(null)}
                                    className="px-2 py-1 rounded border border-slate-300 dark:border-zinc-700 cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmRevokeLeadId(null);
                                    setConfirmDeleteLeadId(lead.Lead_ID);
                                  }}
                                  aria-label={`Delete lead ${lead.Email}`}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {showAuditLog && (
            <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold flex items-center gap-2">
                    <History className="w-4 h-4 text-emerald-600" />
                    Consent &amp; Unsubscribe Audit Log ({consentAudit.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    Tracks subscriptions, duplicate submissions ignored, subscriber token unsubscribes, and Owner consent revocations.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowAuditLog(false)}
                  className="text-xs font-semibold text-slate-500 hover:text-slate-700 cursor-pointer"
                >
                  Hide
                </button>
              </div>
              {consentAudit.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-zinc-400 py-4 text-center">
                  No consent audit events recorded yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                        <th className="py-2 px-3 font-semibold">Timestamp</th>
                        <th className="py-2 px-3 font-semibold">Action</th>
                        <th className="py-2 px-3 font-semibold">Email</th>
                        <th className="py-2 px-3 font-semibold">Status Change</th>
                        <th className="py-2 px-3 font-semibold">Actor</th>
                        <th className="py-2 px-3 font-semibold">Note</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {consentAudit.slice(0, 100).map((entry) => (
                        <tr key={entry.Audit_ID}>
                          <td className="py-2 px-3 font-mono text-slate-500 dark:text-zinc-400 whitespace-nowrap">
                            {formatDateTime(entry.Timestamp)}
                          </td>
                          <td className="py-2 px-3 font-mono font-semibold whitespace-nowrap">{entry.Action}</td>
                          <td className="py-2 px-3 font-mono">{entry.Email}</td>
                          <td className="py-2 px-3 whitespace-nowrap">
                            {entry.Previous_Status ?? 'NONE'} → <span className="font-semibold">{entry.New_Status}</span>
                          </td>
                          <td className="py-2 px-3 font-mono text-slate-600 dark:text-zinc-400 whitespace-nowrap">
                            {entry.Actor}
                          </td>
                          <td className="py-2 px-3 text-slate-600 dark:text-zinc-400">{entry.Note || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
        <section className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold">Customer Enquiries ({filteredEnquiries.length})</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Manage spare parts and business enquiries submitted from the homepage and customer portal.
              </p>
            </div>
            <button
              type="button"
              onClick={handleExportEnquiriesCsv}
              disabled={filteredEnquiries.length === 0}
              className="min-h-[38px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={enqQuery}
                onChange={(e) => setEnqQuery(e.target.value)}
                placeholder="Search enquiries by name, business, email, mobile, or part..."
                className="w-full min-h-[40px] pl-9 pr-9 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
              />
              {enqQuery && (
                <button
                  type="button"
                  onClick={() => setEnqQuery('')}
                  aria-label="Clear enquiry search"
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {(['ALL', 'NEW', 'CONTACTED', 'CLOSED'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setEnqStatusFilter(status)}
                  className={`min-h-[40px] px-3 rounded-xl text-xs font-semibold cursor-pointer whitespace-nowrap ${
                    enqStatusFilter === status
                      ? 'bg-emerald-700 text-white'
                      : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                  }`}
                >
                  {status}
                </button>
              ))}
            </div>
          </div>

          {filteredEnquiries.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400 py-8 text-center">
              No customer enquiries matched your filter.
            </p>
          ) : (
            <div className="space-y-3">
              {filteredEnquiries.map((enq) => (
                <div
                  key={enq.Enquiry_ID}
                  className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/60 dark:bg-zinc-950/50 space-y-2.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm text-slate-900 dark:text-white">
                          {enq.Customer_Name}
                        </span>
                        {enq.Business_Name && (
                          <span className="text-xs text-slate-500 dark:text-zinc-400">
                            ({enq.Business_Name})
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded-md border text-[11px] font-bold ${getStatusBadgeClass(
                            enq.Status
                          )}`}
                        >
                          {enq.Status}
                        </span>
                      </div>
                      <div className="text-xs text-slate-600 dark:text-zinc-400 font-mono">
                        {enq.Email} · {enq.Mobile} · {formatDateTime(enq.Date)}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <select
                        aria-label={`Status for enquiry ${enq.Customer_Name}`}
                        value={enq.Status}
                        disabled={updatingEnqId === enq.Enquiry_ID}
                        onChange={(e) =>
                          void handleUpdateEnquiryStatus(
                            enq.Enquiry_ID,
                            e.target.value as EnquiryStatus
                          )
                        }
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-semibold cursor-pointer"
                      >
                        <option value="NEW">New</option>
                        <option value="CONTACTED">Contacted</option>
                        <option value="CLOSED">Closed</option>
                      </select>

                      {confirmDeleteEnqId === enq.Enquiry_ID ? (
                        <span className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={deletingEnqId === enq.Enquiry_ID}
                            onClick={() => void handleDeleteEnquiry(enq.Enquiry_ID)}
                            className="px-2 py-1.5 rounded bg-red-600 text-white text-xs font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteEnqId(null)}
                            className="px-2 py-1.5 rounded border border-slate-300 dark:border-zinc-700 text-xs cursor-pointer"
                          >
                            Cancel
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteEnqId(enq.Enquiry_ID)}
                          aria-label={`Delete enquiry from ${enq.Customer_Name}`}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="text-xs">
                    <span className="font-semibold text-slate-700 dark:text-zinc-300">Requirement: </span>
                    <span className="text-slate-900 dark:text-zinc-100">{enq.Requirement}</span>
                  </div>
                  {enq.Message && (
                    <div className="text-xs text-slate-600 dark:text-zinc-400 whitespace-pre-wrap">
                      {enq.Message}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
