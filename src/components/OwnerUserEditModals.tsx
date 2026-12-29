import { History, Loader2, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { SafeUser } from '../types';
import { formatInr } from '../utils/currency';
import { StatusBadge } from './erp/StatusBadge';

interface OwnerUserEditModalProps {
  user: SafeUser | null;
  authHeaders: () => Record<string, string>;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

export function OwnerUserEditModal({
  user,
  authHeaders,
  onClose,
  onSaved,
  onError,
}: OwnerUserEditModalProps) {
  const [fullName, setFullName] = useState(user?.Full_Name || '');
  const [phone, setPhone] = useState(user?.Phone || '');
  const [vehicleModel, setVehicleModel] = useState(user?.Vehicle_Model || '');
  const [active, setActive] = useState(Boolean(user?.Active));
  const [newPassword, setNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  if (!user) return null;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!user) return;
    if (newPassword && newPassword.length < 4) {
      onError('New password must be at least 4 characters.');
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        fullName: fullName.trim(),
        phone: phone.trim(),
        vehicleModel: vehicleModel.trim(),
        active,
      };
      if (newPassword) payload.password = newPassword;

      const res = await fetch(`/api/owner/users/${encodeURIComponent(user.User_ID)}`, {
        method: 'PATCH',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Failed to update account.');
      onSaved(
        data.passwordReset
          ? `Updated ${fullName.trim()} and securely reset password.`
          : `Updated ${fullName.trim()} account details.`
      );
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update account.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Account"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div>
            <h3 className="text-base font-extrabold">
              Edit {user.Role === 'MECHANIC' ? 'Mechanic' : 'Customer'} Account
            </h3>
            <p className="text-xs font-mono text-slate-500">
              {user.Customer_Code || `@${user.Username}`}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close edit account"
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
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Mobile Number</label>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="10-digit mobile"
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          {user.Role === 'CUSTOMER' && (
            <div>
              <label className="block font-semibold mb-1">Vehicle Model</label>
              <input
                type="text"
                value={vehicleModel}
                onChange={(e) => setVehicleModel(e.target.value)}
                placeholder="e.g. Honda Activa 6G"
                className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
              />
            </div>
          )}
          <div>
            <label className="block font-semibold mb-1">Reset Password (Optional, min 4 chars)</label>
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Leave blank to keep existing password"
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            />
          </div>
          <label className="flex items-center gap-2 font-semibold cursor-pointer pt-1">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
              className="w-4 h-4 accent-emerald-700"
            />
            Account Active (allowed to sign in)
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Changes
          </button>
        </div>
      </form>
    </div>
  );
}

interface UserHistoryResponse {
  ok: boolean;
  user: {
    User_ID: string;
    Username: string;
    Full_Name: string;
    Phone: string;
    Role: string;
    Customer_Code?: string;
    Active: boolean;
  };
  summary: {
    invoicesCount: number;
    totalSpend: number;
    totalPoints: number;
    rewardValueInr: number;
  };
  wallet: {
    availableBalance: number;
    spendableBalance: number;
  } | null;
  invoices: Array<{
    saleId: string;
    invoiceNo: string;
    date: string;
    paymentMode: string;
    creditStatus?: string;
    totalAmount: number;
    pointsEarned: number;
    items: Array<{
      productName: string;
      quantity: number;
      unitPrice: number;
      lineTotal: number;
    }>;
  }>;
}

interface OwnerUserHistoryModalProps {
  user: SafeUser | null;
  authHeaders: () => Record<string, string>;
  onClose: () => void;
}

export function OwnerUserHistoryModal({
  user,
  authHeaders,
  onClose,
}: OwnerUserHistoryModalProps) {
  const [data, setData] = useState<UserHistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    fetch(`/api/owner/users/${encodeURIComponent(user.User_ID)}/history`, {
      headers: authHeaders(),
      credentials: 'same-origin',
      cache: 'no-store',
    })
      .then((res) => res.json())
      .then((json) => {
        if (cancelled) return;
        if (!json.ok) throw new Error(json.error || 'Could not load account history.');
        setData(json as UserHistoryResponse);
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'Unable to load history.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, authHeaders]);

  if (!user) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Account History and Incentives"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl max-h-[88vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4">
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div>
            <h3 className="text-base font-extrabold flex items-center gap-2">
              <History className="w-4 h-4 text-[#2563EB]" />
              {user.Full_Name} · Purchase History &amp; Incentives
            </h3>
            <p className="text-xs font-mono text-slate-500">
              {user.Customer_Code || `@${user.Username}`} {user.Phone ? `· ${user.Phone}` : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close history modal"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="py-8 flex items-center justify-center gap-2 text-xs text-slate-500">
            <Loader2 className="w-4 h-4 animate-spin" /> Loading purchase history...
          </div>
        ) : error || !data ? (
          <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-900 text-xs font-semibold text-red-700 dark:text-red-300">
            {error || 'No history available.'}
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="text-slate-500">Invoices</div>
                <div className="text-lg font-extrabold font-mono mt-0.5">{data.summary.invoicesCount}</div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="text-slate-500">Total Spend</div>
                <div className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                  {formatInr(data.summary.totalSpend)}
                </div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="text-slate-500">Points Earned</div>
                <div className="text-lg font-extrabold font-mono mt-0.5">{data.summary.totalPoints}</div>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800">
                <div className="text-slate-500">{data.wallet ? 'Wallet Balance' : 'Reward Value'}</div>
                <div className="text-lg font-extrabold font-mono text-[#2563EB] mt-0.5">
                  {formatInr(data.wallet ? data.wallet.spendableBalance : data.summary.rewardValueInr)}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                Finalized Invoices ({data.invoices.length})
              </h4>
              {data.invoices.length === 0 ? (
                <p className="text-xs text-slate-500 p-4 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800">
                  No finalized invoices linked to this account yet.
                </p>
              ) : (
                <div className="space-y-2">
                  {data.invoices.map((inv) => (
                    <div
                      key={inv.saleId}
                      className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 text-xs space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 font-bold">
                        <span className="font-mono text-[#2563EB]">{inv.invoiceNo}</span>
                        <span className="text-slate-500 font-mono">{new Date(inv.date).toLocaleDateString()}</span>
                        <StatusBadge
                          label={inv.creditStatus ? `${inv.paymentMode} · ${inv.creditStatus}` : inv.paymentMode}
                          tone={inv.creditStatus === 'PENDING' ? 'warning' : 'info'}
                        />
                        <span className="font-mono text-emerald-700 dark:text-emerald-400">
                          {formatInr(inv.totalAmount)}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {inv.items.map((it) => `${it.productName} × ${it.quantity}`).join(' · ')}
                        {inv.pointsEarned > 0 ? ` · +${inv.pointsEarned} pts` : ''}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
