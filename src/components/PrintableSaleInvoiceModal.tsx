import { Printer, ShieldCheck, X } from 'lucide-react';
import type { SaleItemRecord, SaleRecord } from '../types';
import { formatWarrantyMonthsLabel } from '../utils/batterySerials';
import { formatInr, formatInrNumber } from '../utils/currency';

interface PrintableSaleInvoiceModalProps {
  sale: SaleRecord | null;
  items: SaleItemRecord[];
  buyerPhone?: string;
  onClose: () => void;
}

export function PrintableSaleInvoiceModal({
  sale,
  items,
  buyerPhone,
  onClose,
}: PrintableSaleInvoiceModalProps) {
  if (!sale) return null;

  const invoiceStatus = sale.Status || 'FINALIZED';
  const batteryItems = items.filter(
    (it) => Array.isArray(it.Serial_Numbers) && it.Serial_Numbers.length > 0
  );
  const resolvedPhone = buyerPhone || sale.Buyer_Phone || '';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs overflow-y-auto p-4 sm:p-6 flex items-start justify-center">
      <div className="w-full max-w-3xl bg-white text-slate-900 rounded-2xl shadow-2xl border border-slate-200 overflow-hidden my-4">
        {/* Top Modal Controls (hidden on print) */}
        <div className="px-5 py-3.5 bg-slate-900 text-white flex items-center justify-between gap-3 no-print">
          <div className="text-xs font-semibold">
            Sales Invoice Preview · {sale.Invoice_No}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[38px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Invoice
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close invoice preview"
              className="min-h-[38px] min-w-[38px] rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div id="kms-printable-invoice" className="p-6 sm:p-8 space-y-6 bg-white text-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-slate-900 pb-4">
            <div>
              <h1 className="text-xl font-extrabold tracking-tight text-slate-900">
                KMS AUTO TRADERS
              </h1>
              <p className="text-xs text-slate-600 mt-0.5">
                Two Wheeler Spare Parts &amp; Batteries
              </p>
            </div>
            <div className="text-right">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Sales Invoice {invoiceStatus !== 'FINALIZED' ? `(${invoiceStatus})` : ''}
              </div>
              <div className="text-base font-extrabold font-mono text-slate-900 mt-0.5">
                {sale.Invoice_No}
              </div>
              <div className="text-xs text-slate-600 font-mono">
                {new Date(sale.Date).toLocaleString()}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-slate-50 border border-slate-200 rounded-xl p-4">
            <div className="space-y-1">
              <div className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                Billed To
              </div>
              <div className="text-sm font-bold text-slate-900">{sale.Buyer_Name}</div>
              {resolvedPhone && (
                <div className="font-mono text-slate-700">Mobile: {resolvedPhone}</div>
              )}
              <div className="text-slate-600">Account Type: {sale.Buyer_Type}</div>
            </div>
            <div className="space-y-1 sm:text-right">
              <div className="font-bold uppercase tracking-wider text-slate-500 text-[11px]">
                Invoice Details
              </div>
              <div className="font-semibold text-slate-800">
                Payment Mode: {sale.Payment_Mode}
                {sale.Payment_Mode.toUpperCase() === 'CREDIT' && invoiceStatus === 'FINALIZED'
                  ? ` (${sale.Credit_Status || 'PENDING'})`
                  : ''}
              </div>
              <div className="text-slate-600">
                Status: <span className="font-bold text-slate-900">{invoiceStatus}</span>
              </div>
              {invoiceStatus === 'FINALIZED' && (sale.Points_Earned || 0) > 0 && (
                <div className="font-mono text-emerald-700 font-semibold">
                  Loyalty Points Credited: +{sale.Points_Earned} pts
                </div>
              )}
            </div>
          </div>

          <div className="overflow-x-auto border border-slate-200 rounded-xl">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100 border-b border-slate-200 text-slate-700 font-bold">
                  <th className="py-2.5 px-3">#</th>
                  <th className="py-2.5 px-3">Item Description &amp; Serial Numbers</th>
                  <th className="py-2.5 px-3 text-right">Qty</th>
                  <th className="py-2.5 px-3 text-right">Rate (₹)</th>
                  <th className="py-2.5 px-3 text-right">Amount (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {items.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-6 px-3 text-center text-slate-500">
                      No line items recorded for this invoice.
                    </td>
                  </tr>
                ) : (
                  items.map((it, idx) => {
                    const hasSerials = Array.isArray(it.Serial_Numbers) && it.Serial_Numbers.length > 0;
                    return (
                      <tr key={it.Item_ID} className="align-top">
                        <td className="py-3 px-3 font-mono text-slate-500">{idx + 1}</td>
                        <td className="py-3 px-3 space-y-1">
                          <div className="font-bold text-slate-900">{it.Product_Name}</div>
                          <div className="text-[11px] font-mono text-slate-500">SKU: {it.SKU}</div>
                          {hasSerials && (
                            <div className="mt-1.5 pt-1.5 border-t border-dashed border-slate-200 space-y-1">
                              <div className="text-[11px] font-bold text-slate-800">
                                Battery Serial Number{(it.Serial_Numbers?.length || 0) > 1 ? 's' : ''}:
                              </div>
                              <div className="font-mono text-[11px] text-slate-900 font-semibold break-all">
                                {it.Serial_Numbers?.join(', ')}
                              </div>
                              {it.Warranty_Months && it.Warranty_Months > 0 ? (
                                <div className="text-[11px] text-emerald-800 font-semibold">
                                  Warranty: {formatWarrantyMonthsLabel(it.Warranty_Months)}
                                  {it.Warranty_Start_Date ? ` · Start: ${it.Warranty_Start_Date}` : ''}
                                  {it.Warranty_Expiry_Date ? ` · Valid Until: ${it.Warranty_Expiry_Date}` : ''}
                                </div>
                              ) : null}
                            </div>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">{it.Quantity}</td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums">
                          {formatInrNumber(it.Unit_Price)}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums">
                          {formatInrNumber(it.Line_Total)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {batteryItems.length > 0 && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-1.5 text-xs">
              <div className="font-bold text-emerald-900 flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-emerald-700" />
                Battery Warranty Reference
              </div>
              <p className="text-[11px] text-emerald-900/80">
                Keep this invoice for battery warranty claims. Serial number and expiry dates above are registered in KMS Auto Traders.
              </p>
            </div>
          )}

          <div className="flex flex-wrap items-end justify-between gap-4 pt-3 border-t border-slate-200">
            <div className="text-[11px] text-slate-500 space-y-0.5">
              <div>
                Entered by: <span className="font-semibold text-slate-700">{sale.Entered_By}</span>
              </div>
              {sale.Updated_At && (
                <div>
                  Edited: <span className="font-mono text-slate-700">{new Date(sale.Updated_At).toLocaleString()}</span>
                  {sale.Updated_By ? ` by ${sale.Updated_By}` : ''}
                </div>
              )}
              {sale.Applied_Slab_Label && (
                <div className="text-emerald-700 font-semibold">
                  Loyalty Tier: {sale.Applied_Slab_Label}
                </div>
              )}
            </div>
            <div className="text-right space-y-1">
              {((sale.Invoice_Discount_Amount || 0) > 0 ||
                (sale.Manual_Discount_Amount || 0) > 0 ||
                (sale.Wallet_Redeemed_Amount || 0) > 0 ||
                (sale.Gst_Amount || 0) > 0) && (
                <div className="space-y-0.5 text-xs font-mono tabular-nums text-slate-600">
                  <div>
                    Gross Subtotal:{' '}
                    {formatInr(
                      sale.Gross_Amount ||
                        items.reduce((sum, it) => sum + Number(it.Line_Total || 0), 0) ||
                        Number(sale.Total_Amount || 0)
                    )}
                  </div>
                  {(sale.Invoice_Discount_Amount || 0) > 0 && (
                    <div className="text-emerald-700 font-semibold">
                      Auto Slab Discount ({sale.Invoice_Discount_Pct || 0}%):{' '}
                      {formatInr(-Math.abs(Number(sale.Invoice_Discount_Amount || 0)))}
                    </div>
                  )}
                  {(sale.Manual_Discount_Amount || 0) > 0 && (
                    <div className="text-emerald-700 font-semibold">
                      Discount: {formatInr(-Math.abs(Number(sale.Manual_Discount_Amount || 0)))}
                    </div>
                  )}
                  {(sale.Gst_Amount || 0) > 0 && (
                    <>
                      <div>
                        Taxable Value: {formatInr(sale.Taxable_Amount ?? sale.Subtotal)}
                      </div>
                      <div className="text-slate-700 font-semibold">
                        GST ({sale.Gst_Rate || 0}%): {formatInr(Number(sale.Gst_Amount || 0))}
                      </div>
                    </>
                  )}
                  {(sale.Wallet_Redeemed_Amount || 0) > 0 && (
                    <div className="text-blue-700 font-semibold">
                      Reward Wallet Redeemed: {formatInr(-Math.abs(Number(sale.Wallet_Redeemed_Amount || 0)))}
                    </div>
                  )}
                </div>
              )}
              <div className="text-xs text-slate-500">
                {(sale.Invoice_Discount_Amount || 0) > 0 ||
                (sale.Manual_Discount_Amount || 0) > 0 ||
                (sale.Wallet_Redeemed_Amount || 0) > 0 ||
                (sale.Gst_Amount || 0) > 0
                  ? 'Final Net Payable'
                  : 'Grand Total'}
              </div>
              <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900">
                {formatInr(sale.Total_Amount)}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
