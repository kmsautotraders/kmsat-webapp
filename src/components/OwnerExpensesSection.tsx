import { Ban, Loader2, Pencil, Plus, RefreshCw, Search, Trash2, Wallet, X } from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { formatInr } from '../utils/currency';
import { ConfirmDialog } from './erp/ConfirmDialog';
import { EmptyState } from './erp/EmptyState';
import { StatusBadge } from './erp/StatusBadge';

export interface OwnerExpenseRecord {
  expenseId: string;
  idempotencyKey?: string;
  expenseDate: string;
  category: string;
  paymentMode: 'CASH' | 'UPI' | 'BANK' | 'CARD';
  amount: number;
  vendorName?: string;
  referenceNo?: string;
  notes?: string;
  status: 'RECORDED' | 'VOIDED';
  createdBy?: string;
  createdAt: string;
}

interface OwnerExpensesSectionProps {
  authHeaders: () => Record<string, string>;
  onBanner: (banner: { type: 'ok' | 'err'; text: string } | null) => void;
  onExpensesChanged: () => void;
}

const EXPENSE_CATEGORIES = [
  'RENT',
  'ELECTRICITY',
  'SALARY',
  'STAFF_INCENTIVE',
  'TRANSPORT',
  'PACKAGING',
  'MAINTENANCE',
  'OFFICE',
  'MISC',
] as const;

const PAYMENT_MODES = ['CASH', 'UPI', 'BANK', 'CARD'] as const;

export function OwnerExpensesSection({
  authHeaders,
  onBanner,
  onExpensesChanged,
}: OwnerExpensesSectionProps) {
  const [expenses, setExpenses] = useState<OwnerExpenseRecord[]>([]);
  const [totalRecorded, setTotalRecorded] = useState(0);
  const [loading, setLoading] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'RECORDED' | 'VOIDED'>('ALL');

  // Create form
  const [showAdd, setShowAdd] = useState(false);
  const [formDate, setFormDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [formCategory, setFormCategory] = useState<string>('MISC');
  const [formMode, setFormMode] = useState<(typeof PAYMENT_MODES)[number]>('CASH');
  const [formAmount, setFormAmount] = useState('');
  const [formVendor, setFormVendor] = useState('');
  const [formRef, setFormRef] = useState('');
  const [formNotes, setFormNotes] = useState('');
  const [saving, setSaving] = useState(false);

  // Edit modal
  const [editingExpense, setEditingExpense] = useState<OwnerExpenseRecord | null>(null);
  const [editDate, setEditDate] = useState('');
  const [editCategory, setEditCategory] = useState('MISC');
  const [editMode, setEditMode] = useState<(typeof PAYMENT_MODES)[number]>('CASH');
  const [editAmount, setEditAmount] = useState('');
  const [editVendor, setEditVendor] = useState('');
  const [editRef, setEditRef] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSaving, setEditSaving] = useState(false);

  // Delete / Void confirmation
  const [confirmDelete, setConfirmDelete] = useState<OwnerExpenseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [voidingId, setVoidingId] = useState<string | null>(null);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/owner/expenses', {
        headers: authHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to load expenses.');
      }
      setExpenses(Array.isArray(data.expenses) ? data.expenses : []);
      setTotalRecorded(Number(data.totalRecorded || 0));
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to load expenses.' });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onBanner]);

  useEffect(() => {
    void loadExpenses();
  }, [loadExpenses]);

  const filtered = useMemo(() => {
    const q = searchQ.trim().toLowerCase();
    return expenses.filter((e) => {
      if (catFilter !== 'ALL' && e.category !== catFilter) return false;
      if (statusFilter !== 'ALL' && e.status !== statusFilter) return false;
      if (!q) return true;
      return (
        e.category.toLowerCase().includes(q) ||
        (e.vendorName || '').toLowerCase().includes(q) ||
        (e.referenceNo || '').toLowerCase().includes(q) ||
        (e.notes || '').toLowerCase().includes(q) ||
        e.expenseDate.toLowerCase().includes(q) ||
        e.expenseId.toLowerCase().includes(q)
      );
    });
  }, [expenses, catFilter, statusFilter, searchQ]);

  async function handleAddExpense(e: FormEvent) {
    e.preventDefault();
    const amt = Number(formAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onBanner({ type: 'err', text: 'Enter a valid expense amount greater than zero.' });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/owner/expenses', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          expenseDate: formDate,
          category: formCategory,
          paymentMode: formMode,
          amount: amt,
          vendorName: formVendor.trim(),
          referenceNo: formRef.trim(),
          notes: formNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not record expense.');
      onBanner({ type: 'ok', text: `Expense ${data.expense.expenseId} (${formatInr(amt)}) saved to database.` });
      setFormAmount('');
      setFormVendor('');
      setFormRef('');
      setFormNotes('');
      setShowAdd(false);
      await loadExpenses();
      onExpensesChanged();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to save expense.' });
    } finally {
      setSaving(false);
    }
  }

  function openEditModal(exp: OwnerExpenseRecord) {
    setEditingExpense(exp);
    setEditDate((exp.expenseDate || exp.createdAt || '').slice(0, 10));
    setEditCategory(exp.category);
    setEditMode(exp.paymentMode);
    setEditAmount(String(exp.amount));
    setEditVendor(exp.vendorName || '');
    setEditRef(exp.referenceNo || '');
    setEditNotes(exp.notes || '');
  }

  async function handleSaveEdit(e: FormEvent) {
    e.preventDefault();
    if (!editingExpense) return;
    const amt = Number(editAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      onBanner({ type: 'err', text: 'Expense amount must be greater than zero.' });
      return;
    }
    setEditSaving(true);
    try {
      const res = await fetch(`/api/owner/expenses/${encodeURIComponent(editingExpense.expenseId)}`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          expenseDate: editDate,
          category: editCategory,
          paymentMode: editMode,
          amount: amt,
          vendorName: editVendor.trim(),
          referenceNo: editRef.trim(),
          notes: editNotes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update expense.');
      onBanner({ type: 'ok', text: `Expense ${editingExpense.expenseId} updated and Day Book recalculated.` });
      setEditingExpense(null);
      await loadExpenses();
      onExpensesChanged();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to update expense.' });
    } finally {
      setEditSaving(false);
    }
  }

  async function handleVoidExpense(exp: OwnerExpenseRecord) {
    setVoidingId(exp.expenseId);
    try {
      const res = await fetch(`/api/owner/expenses/${encodeURIComponent(exp.expenseId)}/void`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ reason: 'Voided from Expense Management' }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to void expense.');
      onBanner({ type: 'ok', text: `Expense ${exp.expenseId} marked voided.` });
      await loadExpenses();
      onExpensesChanged();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to void expense.' });
    } finally {
      setVoidingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      const res = await fetch(`/api/owner/expenses/${encodeURIComponent(confirmDelete.expenseId)}`, {
        method: 'DELETE',
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to delete expense.');
      onBanner({ type: 'ok', text: `Expense ${confirmDelete.expenseId} permanently deleted.` });
      setConfirmDelete(null);
      await loadExpenses();
      onExpensesChanged();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Unable to delete expense.' });
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold flex items-center gap-2">
            <Wallet className="w-4 h-4 text-[#2563EB]" />
            Operating Expenses ({filtered.length})
          </h2>
          <p className="text-xs text-slate-500 dark:text-zinc-400">
            Add, edit, void, or delete shop expenses. Updates Day Book, P&amp;L Net Operating Profit, and Balance Sheet automatically.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="text-right font-mono pr-2">
            <div className="text-[10px] font-semibold uppercase text-slate-500">Total Active</div>
            <div className="text-sm font-extrabold text-red-600 dark:text-red-400 tabular-nums">
              {formatInr(totalRecorded)}
            </div>
          </div>
          <button
            type="button"
            onClick={() => void loadExpenses()}
            disabled={loading}
            className="min-h-[38px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowAdd((v) => !v)}
            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAdd ? 'Close Form' : 'Add Expense'}
          </button>
        </div>
      </div>

      {showAdd && (
        <form
          onSubmit={handleAddExpense}
          className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3"
        >
          <div>
            <label className="block text-[11px] font-semibold mb-1">Date</label>
            <input
              type="date"
              required
              value={formDate}
              onChange={(e) => setFormDate(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Category</label>
            <select
              value={formCategory}
              onChange={(e) => setFormCategory(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Amount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={formAmount}
              onChange={(e) => setFormAmount(e.target.value)}
              placeholder="e.g. 1500"
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Payment Method</label>
            <select
              value={formMode}
              onChange={(e) => setFormMode(e.target.value as (typeof PAYMENT_MODES)[number])}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            >
              {PAYMENT_MODES.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Vendor / Payee</label>
            <input
              type="text"
              value={formVendor}
              onChange={(e) => setFormVendor(e.target.value)}
              placeholder="Optional vendor name"
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
            />
          </div>
          <div>
            <label className="block text-[11px] font-semibold mb-1">Reference / Bill No</label>
            <input
              type="text"
              value={formRef}
              onChange={(e) => setFormRef(e.target.value)}
              placeholder="Optional receipt no."
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[11px] font-semibold mb-1">Notes</label>
            <div className="flex gap-2">
              <input
                type="text"
                value={formNotes}
                onChange={(e) => setFormNotes(e.target.value)}
                placeholder="Optional expense notes"
                className="flex-1 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
              />
              <button
                type="submit"
                disabled={saving}
                className="min-h-[38px] px-4 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save
              </button>
            </div>
          </div>
        </form>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            placeholder="Search expenses by category, vendor, ref, date, or notes..."
            className="w-full min-h-[36px] pl-9 pr-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
          />
        </div>
        <select
          value={catFilter}
          onChange={(e) => setCatFilter(e.target.value)}
          aria-label="Filter expenses by category"
          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
        >
          <option value="ALL">All Categories</option>
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c.replace(/_/g, ' ')}
            </option>
          ))}
        </select>
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | 'RECORDED' | 'VOIDED')}
          aria-label="Filter expenses by status"
          className="min-h-[36px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
        >
          <option value="ALL">All Statuses</option>
          <option value="RECORDED">Recorded</option>
          <option value="VOIDED">Voided</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No operating expenses recorded"
          description="Click Add Expense above to record rent, electricity, salary, transport, or other shop expenses."
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
              <tr>
                <th className="py-2 px-3">Date</th>
                <th className="py-2 px-3">Category</th>
                <th className="py-2 px-3">Vendor / Ref</th>
                <th className="py-2 px-3">Mode</th>
                <th className="py-2 px-3">Notes</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3 text-right">Amount</th>
                <th className="py-2 px-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
              {filtered.map((exp) => (
                <tr key={exp.expenseId} className="hover:bg-slate-50 dark:hover:bg-zinc-950/60">
                  <td className="py-2.5 px-3 font-mono whitespace-nowrap">{exp.expenseDate}</td>
                  <td className="py-2.5 px-3 font-semibold">{exp.category.replace(/_/g, ' ')}</td>
                  <td className="py-2.5 px-3">
                    <div>{exp.vendorName || '—'}</div>
                    {exp.referenceNo && <div className="text-[11px] font-mono text-slate-400">{exp.referenceNo}</div>}
                  </td>
                  <td className="py-2.5 px-3 font-mono">{exp.paymentMode}</td>
                  <td className="py-2.5 px-3 text-slate-500 dark:text-zinc-400 max-w-[200px] truncate">
                    {exp.notes || '—'}
                  </td>
                  <td className="py-2.5 px-3">
                    <StatusBadge
                      label={exp.status === 'VOIDED' ? 'Voided' : 'Recorded'}
                      tone={exp.status === 'VOIDED' ? 'neutral' : 'success'}
                    />
                  </td>
                  <td
                    className={`py-2.5 px-3 text-right font-mono font-bold tabular-nums whitespace-nowrap ${
                      exp.status === 'VOIDED'
                        ? 'line-through text-slate-400'
                        : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {formatInr(exp.amount)}
                  </td>
                  <td className="py-2.5 px-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openEditModal(exp)}
                        className="min-h-[30px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 hover:bg-slate-100 dark:hover:bg-zinc-800 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3 h-3" />
                        Edit
                      </button>
                      {exp.status === 'RECORDED' && (
                        <button
                          type="button"
                          disabled={voidingId === exp.expenseId}
                          onClick={() => void handleVoidExpense(exp)}
                          className="min-h-[30px] px-2 rounded-lg border border-amber-200 dark:border-amber-900 text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <Ban className="w-3 h-3" />
                          Void
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(exp)}
                        className="min-h-[30px] px-2 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        Delete
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editingExpense && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit Expense"
          className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <form
            onSubmit={handleSaveEdit}
            className="w-full max-w-lg bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold">Edit Expense</h3>
                <p className="text-xs font-mono text-slate-500">{editingExpense.expenseId}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                aria-label="Close edit expense"
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="block font-semibold mb-1">Date</label>
                <input
                  type="date"
                  required
                  value={editDate}
                  onChange={(e) => setEditDate(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Category</label>
                <select
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, ' ')}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Amount (₹)</label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  required
                  value={editAmount}
                  onChange={(e) => setEditAmount(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Payment Method</label>
                <select
                  value={editMode}
                  onChange={(e) => setEditMode(e.target.value as (typeof PAYMENT_MODES)[number])}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                >
                  {PAYMENT_MODES.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block font-semibold mb-1">Vendor / Payee</label>
                <input
                  type="text"
                  value={editVendor}
                  onChange={(e) => setEditVendor(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
              <div>
                <label className="block font-semibold mb-1">Reference No</label>
                <input
                  type="text"
                  value={editRef}
                  onChange={(e) => setEditRef(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold mb-1">Notes</label>
                <input
                  type="text"
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingExpense(null)}
                className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={editSaving}
                className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {editSaving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        title="Delete Operating Expense?"
        description={
          confirmDelete
            ? `Permanently delete ${confirmDelete.category.replace(/_/g, ' ')} expense (${formatInr(confirmDelete.amount)}) on ${confirmDelete.expenseDate}? This updates Day Book and Profit & Loss immediately.`
            : ''
        }
        confirmLabel={deleting ? 'Deleting...' : 'Delete Expense'}
        busy={deleting}
        onCancel={() => setConfirmDelete(null)}
        onConfirm={() => void handleConfirmDelete()}
      />
    </div>
  );
}
