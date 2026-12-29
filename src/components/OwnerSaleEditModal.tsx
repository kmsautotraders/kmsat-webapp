import { Loader2, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import type { OwnerProduct, SafeUser, SaleItemRecord, SaleRecord } from '../types';
import { formatInr } from '../utils/currency';

interface OwnerSaleEditModalProps {
  sale: SaleRecord | null;
  initialItems: SaleItemRecord[];
  products: OwnerProduct[];
  customers: SafeUser[];
  mechanics: SafeUser[];
  authHeaders: () => Record<string, string>;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
}

interface EditableSaleLine {
  key: string;
  productId: string;
  quantity: number;
  unitPrice: number;
  serialNumbers: string[];
  warrantyMonths?: number;
}

export function OwnerSaleEditModal({
  sale,
  initialItems,
  products,
  customers,
  mechanics,
  authHeaders,
  onClose,
  onSaved,
  onError,
}: OwnerSaleEditModalProps) {
  const [invoiceNo, setInvoiceNo] = useState(sale?.Invoice_No || '');
  const [saleDate, setSaleDate] = useState((sale?.Date || '').slice(0, 10));
  const [buyerType, setBuyerType] = useState<'CUSTOMER' | 'MECHANIC'>(sale?.Buyer_Type || 'CUSTOMER');
  const [buyerUserId, setBuyerUserId] = useState(sale?.Buyer_User_ID || '');
  const [buyerName, setBuyerName] = useState(sale?.Buyer_Name || '');
  const [buyerPhone, setBuyerPhone] = useState(sale?.Buyer_Phone || '');
  const [paymentMode, setPaymentMode] = useState(sale?.Payment_Mode || 'CASH');
  const [creditStatus, setCreditStatus] = useState<'PENDING' | 'PAID'>(sale?.Credit_Status || 'PENDING');
  const [manualDiscount, setManualDiscount] = useState(String(sale?.Manual_Discount_Amount ?? 0));
  const [gstEnabled, setGstEnabled] = useState(Boolean(sale?.Gst_Enabled && (sale?.Gst_Rate || 0) > 0));
  const [gstRate, setGstRate] = useState(String(sale?.Gst_Rate && sale.Gst_Rate > 0 ? sale.Gst_Rate : 18));
  const [lines, setLines] = useState<EditableSaleLine[]>(() =>
    initialItems.map((it, idx) => ({
      key: `${it.Item_ID}-${idx}`,
      productId: it.Product_ID,
      quantity: it.Quantity,
      unitPrice: it.Unit_Price,
      serialNumbers: Array.isArray(it.Serial_Numbers) ? [...it.Serial_Numbers] : [],
      warrantyMonths: it.Warranty_Months,
    }))
  );
  const [addPid, setAddPid] = useState(products[0]?.Product_ID || '');
  const [addQty, setAddQty] = useState('1');
  const [saving, setSaving] = useState(false);

  if (!sale) return null;

  const grossSubtotal = Math.round(
    lines.reduce((sum, l) => sum + Math.max(0, Number(l.quantity || 0)) * Math.max(0, Number(l.unitPrice || 0)), 0) * 100
  ) / 100;
  const discNum = Math.min(grossSubtotal, Math.max(0, Number(manualDiscount || 0)));
  const taxable = Math.round(Math.max(0, grossSubtotal - discNum) * 100) / 100;
  const effectiveGstRate = gstEnabled ? Math.max(0, Math.min(28, Number(gstRate || 0))) : 0;
  const gstAmount = gstEnabled ? Math.round(((taxable * effectiveGstRate) / 100) * 100) / 100 : 0;
  const grandTotal = Math.round((taxable + gstAmount) * 100) / 100;

  function handleAddLine() {
    const prod = products.find((p) => p.Product_ID === addPid);
    const qty = Math.max(1, Math.floor(Number(addQty || 1)));
    if (!prod) return;
    const price = buyerType === 'MECHANIC' ? prod.Mechanic_Price : prod.Retail_Price;
    setLines((prev) => [
      ...prev,
      {
        key: `${prod.Product_ID}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
        productId: prod.Product_ID,
        quantity: qty,
        unitPrice: price,
        serialNumbers: [],
      },
    ]);
    setAddQty('1');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!sale) return;
    if (lines.length === 0) {
      onError('Keep at least one line item on the invoice.');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch(`/api/owner/sales/${encodeURIComponent(sale.Sale_ID)}`, {
        method: 'PUT',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          invoiceNo: invoiceNo.trim(),
          saleDate,
          buyerType,
          buyerUserId,
          buyerName: buyerName.trim(),
          buyerPhone: buyerPhone.trim(),
          paymentMode,
          creditStatus: paymentMode === 'CREDIT' ? creditStatus : undefined,
          manualDiscountAmount: discNum,
          gstEnabled,
          gstRate: effectiveGstRate,
          items: lines.map((l) => ({
            productId: l.productId,
            quantity: Math.max(1, Math.floor(Number(l.quantity || 1))),
            unitPrice: Math.max(0.01, Number(l.unitPrice || 0)),
            ...(l.serialNumbers.length > 0 ? { serialNumbers: l.serialNumbers } : {}),
            ...(l.warrantyMonths ? { warrantyMonths: l.warrantyMonths } : {}),
          })),
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || 'Could not update invoice.');
      onSaved(`Invoice ${data.sale.Invoice_No} updated & stock movements recalculated.`);
      onClose();
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Unable to update invoice.');
    } finally {
      setSaving(false);
    }
  }

  const accountOptions = buyerType === 'MECHANIC' ? mechanics : customers;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Sales Invoice"
      className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-3xl max-h-[92vh] overflow-y-auto bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-start justify-between gap-2 border-b border-slate-200 dark:border-zinc-800 pb-3">
          <div>
            <h3 className="text-base font-extrabold">Edit Invoice · {sale.Invoice_No}</h3>
            <p className="text-xs text-slate-500">
              Previous stock deductions are reversed automatically and reapplied for the edited items.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close invoice editor"
            className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="block font-semibold mb-1">Invoice No</label>
            <input
              type="text"
              required
              value={invoiceNo}
              onChange={(e) => setInvoiceNo(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Invoice Date</label>
            <input
              type="date"
              required
              value={saleDate}
              onChange={(e) => setSaleDate(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Buyer Type</label>
            <select
              value={buyerType}
              onChange={(e) => {
                setBuyerType(e.target.value as 'CUSTOMER' | 'MECHANIC');
                setBuyerUserId('');
              }}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            >
              <option value="CUSTOMER">Customer (Retail)</option>
              <option value="MECHANIC">Mechanic (Trade)</option>
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Linked Account (Optional)</label>
            <select
              value={buyerUserId}
              onChange={(e) => {
                const id = e.target.value;
                setBuyerUserId(id);
                const found = accountOptions.find((u) => u.User_ID === id);
                if (found) {
                  setBuyerName(found.Full_Name);
                  setBuyerPhone(found.Phone || '');
                }
              }}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            >
              <option value="">Walk-in / Unlinked</option>
              {accountOptions.map((u) => (
                <option key={u.User_ID} value={u.User_ID}>
                  {u.Customer_Code || `@${u.Username}`} · {u.Full_Name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block font-semibold mb-1">Buyer Name</label>
            <input
              type="text"
              required
              value={buyerName}
              onChange={(e) => setBuyerName(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Mobile No</label>
            <input
              type="tel"
              value={buyerPhone}
              onChange={(e) => setBuyerPhone(e.target.value)}
              placeholder="10-digit mobile"
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">Payment Method</label>
            <select
              value={paymentMode}
              onChange={(e) => setPaymentMode(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
            >
              <option value="CASH">CASH</option>
              <option value="UPI">UPI</option>
              <option value="CARD">CARD</option>
              <option value="BANK">BANK</option>
              <option value="CREDIT">CREDIT</option>
            </select>
          </div>
          {paymentMode === 'CREDIT' && (
            <div>
              <label className="block font-semibold mb-1">Payment Status</label>
              <select
                value={creditStatus}
                onChange={(e) => setCreditStatus(e.target.value as 'PENDING' | 'PAID')}
                className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
              >
                <option value="PENDING">PENDING DUE</option>
                <option value="PAID">PAID</option>
              </select>
            </div>
          )}
          <div>
            <label className="block font-semibold mb-1">Manual Discount (₹)</label>
            <input
              type="number"
              step="0.01"
              min="0"
              value={manualDiscount}
              onChange={(e) => setManualDiscount(e.target.value)}
              className="w-full min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
            />
          </div>
        </div>

        {/* GST Controls */}
        <div className="flex flex-wrap items-center gap-3 p-3 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 text-xs">
          <label className="flex items-center gap-2 font-bold cursor-pointer">
            <input
              type="checkbox"
              checked={gstEnabled}
              onChange={(e) => setGstEnabled(e.target.checked)}
              className="w-4 h-4 accent-emerald-700"
            />
            Apply GST
          </label>
          {gstEnabled && (
            <div className="flex items-center gap-2">
              <span className="text-slate-500">GST %</span>
              <input
                type="number"
                step="0.01"
                min="0"
                max="28"
                value={gstRate}
                onChange={(e) => setGstRate(e.target.value)}
                className="w-20 min-h-[34px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 font-mono"
              />
            </div>
          )}
        </div>

        {/* Line Items */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between">
            <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
              Invoice Line Items ({lines.length})
            </h4>
          </div>
          <div className="border border-slate-200 dark:border-zinc-800 rounded-xl divide-y divide-slate-100 dark:divide-zinc-800">
            {lines.map((line) => {
              const prod = products.find((p) => p.Product_ID === line.productId);
              return (
                <div key={line.key} className="p-3 grid grid-cols-12 gap-2 items-center text-xs">
                  <div className="col-span-12 sm:col-span-5">
                    <select
                      value={line.productId}
                      onChange={(e) => {
                        const nextPid = e.target.value;
                        const nextProd = products.find((p) => p.Product_ID === nextPid);
                        setLines((prev) =>
                          prev.map((x) =>
                            x.key === line.key
                              ? {
                                  ...x,
                                  productId: nextPid,
                                  unitPrice: nextProd
                                    ? buyerType === 'MECHANIC'
                                      ? nextProd.Mechanic_Price
                                      : nextProd.Retail_Price
                                    : x.unitPrice,
                                  serialNumbers: [],
                                }
                              : x
                          )
                        );
                      }}
                      className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950"
                    >
                      {products.map((p) => (
                        <option key={p.Product_ID} value={p.Product_ID}>
                          {p.Product_Name} (Stock: {p.Current_Stock})
                        </option>
                      ))}
                    </select>
                    {line.serialNumbers.length > 0 && (
                      <div className="text-[10px] font-mono text-emerald-700 dark:text-emerald-400 mt-1">
                        SN: {line.serialNumbers.join(', ')}
                      </div>
                    )}
                    {prod && <div className="text-[10px] font-mono text-slate-400">SKU: {prod.SKU}</div>}
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      min="1"
                      value={line.quantity}
                      onChange={(e) => {
                        const q = Math.max(1, Math.floor(Number(e.target.value || 1)));
                        setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, quantity: q } : x)));
                      }}
                      aria-label="Quantity"
                      className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                    />
                  </div>
                  <div className="col-span-4 sm:col-span-2">
                    <input
                      type="number"
                      step="0.01"
                      min="0.01"
                      value={line.unitPrice}
                      onChange={(e) => {
                        const up = Math.max(0, Number(e.target.value || 0));
                        setLines((prev) => prev.map((x) => (x.key === line.key ? { ...x, unitPrice: up } : x)));
                      }}
                      aria-label="Unit price"
                      className="w-full min-h-[36px] px-2 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 font-mono"
                    />
                  </div>
                  <div className="col-span-3 sm:col-span-2 text-right font-mono font-bold tabular-nums">
                    {formatInr(line.quantity * line.unitPrice)}
                  </div>
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((x) => x.key !== line.key))}
                      aria-label="Remove item"
                      className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap gap-2 items-center">
            <select
              value={addPid}
              onChange={(e) => setAddPid(e.target.value)}
              className="flex-1 min-w-[200px] min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
            >
              {products.map((p) => (
                <option key={p.Product_ID} value={p.Product_ID}>
                  {p.Product_Name} (Stock: {p.Current_Stock} · ₹
                  {buyerType === 'MECHANIC' ? p.Mechanic_Price : p.Retail_Price})
                </option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              value={addQty}
              onChange={(e) => setAddQty(e.target.value)}
              className="w-20 min-h-[38px] px-2.5 rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
            />
            <button
              type="button"
              onClick={handleAddLine}
              className="min-h-[38px] px-3.5 rounded-lg border border-emerald-700 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Item
            </button>
          </div>
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-zinc-950 border border-slate-200 dark:border-zinc-800 space-y-1 text-xs font-mono tabular-nums">
          <div className="flex justify-between">
            <span className="text-slate-500">Gross Subtotal</span>
            <span>{formatInr(grossSubtotal)}</span>
          </div>
          {discNum > 0 && (
            <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
              <span>Discount</span>
              <span>-{formatInr(discNum)}</span>
            </div>
          )}
          {gstEnabled && (
            <div className="flex justify-between">
              <span className="text-slate-500">GST ({effectiveGstRate}%)</span>
              <span>{formatInr(gstAmount)}</span>
            </div>
          )}
          <div className="flex justify-between text-sm font-extrabold text-emerald-700 dark:text-emerald-400 pt-1 border-t border-slate-200 dark:border-zinc-800">
            <span>Grand Total</span>
            <span>{formatInr(grandTotal)}</span>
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
            disabled={saving || lines.length === 0}
            className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            Save Invoice Changes
          </button>
        </div>
      </form>
    </div>
  );
}
