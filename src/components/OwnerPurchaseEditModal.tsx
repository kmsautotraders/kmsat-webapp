import { Loader2, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { OwnerProduct, PurchaseRecord } from '../types';
import { formatInr } from '../utils/currency';

interface OwnerPurchaseEditModalProps {
  purchase: PurchaseRecord | null;
  products: OwnerProduct[];
  authHeaders: () => Record<string, string>;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

export function OwnerPurchaseEditModal({
  purchase,
  products,
  authHeaders,
  onClose,
  onSaved,
  onError,
}: OwnerPurchaseEditModalProps) {
  const [productId, setProductId] = useState(purchase?.Product_ID || '');
  const [quantity, setQuantity] = useState(String(purchase?.Quantity ?? 1));
  const [purchasePrice, setPurchasePrice] = useState(String(purchase?.Purchase_Price ?? 0));
  const [gstRate, setGstRate] = useState(String(purchase?.Gst_Rate ?? 0));
  const [supplierName, setSupplierName] = useState(purchase?.Supplier_Name || '');
  const [invoiceNo, setInvoiceNo] = useState(purchase?.Invoice_No || '');
  const [purchaseDate, setPurchaseDate] = useState((purchase?.Date || '').slice(0, 10));
  const [notes, setNotes] = useState(purchase?.Notes || '');
  const [saving, setSaving] = useState(false);

  if (!purchase) return null;

  const hasSerials = Array.isArray(purchase.Serial_Numbers) && purchase.Serial_Numbers.length > 0;
  const qtyNum = Math.max(0, Math.floor(Number(quantity || 0)));
  const priceNum = Math.max(0, Number(purchasePrice || 0));
  const gstNum = Math.max(0, Math.min(28, Number(gstRate || 0)));
  const taxable = Math.round(qtyNum * priceNum * 100) / 100;
  const gstAmt = Math.round(((taxable * gstNum) / 100) * 100) / 100;
  const total = Math.round((taxable + gstAmt) * 100) / 100;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!purchase) return;
    if (qtyNum <= 0 || priceNum <= 0) {
      onError('Quantity and Purchase Rate must be greater than zero.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/owner/purchases/${encodeURIComponent(purchase.Purchase_ID)}`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          productId,
          quantity: qtyNum,
          purchasePrice: priceNum,
          gstRate: gstNum,
          supplierName: supplierName.trim(),
          invoiceNo: invoiceNo.trim(),
          purchaseDate,
          notes: notes.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update purchase entry.');
      }
      onSaved(`Purchase ${data.purchase.Invoice_No} updated. Current stock: ${data.currentStock}.`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update purchase entry.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Purchase Entry"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-xl max-h-[90vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div>
            <h3 className="text-base font-extrabold">View / Edit Purchase Entry</h3>
            <p className="text-xs font-mono text-slate-500">
              {purchase.Purchase_ID} · Entered by {purchase.Entered_By}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close purchase editor"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {hasSerials && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900 text-[11px] text-amber-800 dark:text-amber-300 space-y-1">
            <div className="font-bold">Battery Serial Tracking Locked</div>
            <div className="font-mono break-all">SN: {purchase.Serial_Numbers?.join(', ')}</div>
            <div>Supplier, invoice no, date, rate, GST, and notes can be edited. Product and quantity stay locked to preserve serial integrity.</div>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">Product</label>
            <select
              value={productId}
              disabled={hasSerials}
              onChange={(e) => setProductId(e.target.value)}
              className="w-full min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 disabled:opacity-60"
            >
              {products.map((p) => (
                <option key={p.Product_ID} value={p.Product_ID}>
                  {p.Product_Name} · {p.SKU} (Stock: {p.Current_Stock})
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold mb-1">Supplier Name</label>
            <input
              type="text"
              required
              value={supplierName}
              onChange={(e) => setSupplierName(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Supplier Invoice No</label>
            <input
              type="text"
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Purchase Date</label>
            <input
              type="date"
              required
              value={purchaseDate}
              onChange={(e) => setPurchaseDate(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Quantity</label>
            <input
              type="number"
              min="1"
              required
              disabled={hasSerials}
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono disabled:opacity-60"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Purchase Rate / Unit (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0.01"
              required
              value={purchasePrice}
              onChange={(e) => setPurchasePrice(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">GST Rate (%)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              max="28"
              value={gstRate}
              onChange={(e) => setGstRate(e.target.value)}
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block font-semibold mb-1">Notes</label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional purchase notes"
              className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            />
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1 text-xs font-mono tabular-nums">
          <div className="flex justify-between">
            <span className="text-slate-500">Taxable Subtotal</span>
            <span>{formatInr(taxable)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">GST ({gstNum}%)</span>
            <span>{formatInr(gstAmt)}</span>
          </div>
          <div className="flex justify-between text-sm font-extrabold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-slate-200 dark:border-zinc-800">
            <span>Grand Total</span>
            <span>{formatInr(total)}</span>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Purchase Changes
          </button>
        </div>
      </form>
    </div>
  );
}
