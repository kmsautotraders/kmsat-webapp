import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Loader2,
  ShieldCheck,
  Upload,
  X,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import type { ChangeEvent } from 'react';
import type {
  MechanicPriceImportPreviewResponse,
  MechanicPriceImportResultResponse,
} from '../types';

interface MechanicPriceImportModalProps {
  open: boolean;
  appsScriptUrl: string;
  initialSheetUsername: string;
  authHeaders: () => Record<string, string>;
  onClose: () => void;
  onSuccess: () => void;
  onUnauthorized: () => void;
}

export function MechanicPriceImportModal({
  open,
  appsScriptUrl,
  initialSheetUsername,
  authHeaders,
  onClose,
  onSuccess,
  onUnauthorized,
}: MechanicPriceImportModalProps) {
  const [fileName, setFileName] = useState('');
  const [fileBase64, setFileBase64] = useState('');
  const [sheetUsername, setSheetUsername] = useState(initialSheetUsername);
  const [sheetPassword, setSheetPassword] = useState('');
  const [manualConfirmations, setManualConfirmations] = useState<Record<string, string>>({});
  const [previewLoading, setPreviewLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<MechanicPriceImportPreviewResponse | null>(null);
  const [result, setResult] = useState<MechanicPriceImportResultResponse | null>(null);
  const [activeSection, setActiveSection] = useState<'matched' | 'conflicts' | 'unmatched' | 'missing'>('matched');
  const [downloadingKey, setDownloadingKey] = useState<string | null>(null);

  if (!open) return null;

  function resetState() {
    setFileName('');
    setFileBase64('');
    setManualConfirmations({});
    setConfirmChecked(false);
    setError(null);
    setPreview(null);
    setResult(null);
    setActiveSection('matched');
  }

  async function runPreview(
    nextFileName: string,
    nextBase64: string,
    nextManualConfirmations: Record<string, string>
  ) {
    setPreviewLoading(true);
    setError(null);
    setResult(null);
    setConfirmChecked(false);
    try {
      const res = await fetch('/api/owner/products/import-mechanic-price-excel', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          fileName: nextFileName,
          fileBase64: nextBase64,
          confirmed: false,
          manualConfirmations: nextManualConfirmations,
          sheetCredentials: {
            appsScriptUrl: appsScriptUrl.trim(),
            ...(sheetUsername.trim() && sheetPassword
              ? { username: sheetUsername.trim(), password: sheetPassword }
              : {}),
          },
        }),
      });
      if (res.status === 401 && !res.url.includes('login')) {
        const maybeJson = await res.json().catch(() => null);
        if (maybeJson?.error && /session|unauthorized|expired/i.test(String(maybeJson.error))) {
          // Only trigger logout if KMS session failed, not Sheet Owner auth mismatch
        }
        throw new Error(maybeJson?.error || 'Authentication required.');
      }
      if (res.status === 403) {
        onUnauthorized();
        throw new Error('Unauthorized Owner session');
      }
      const data = (await res.json()) as MechanicPriceImportPreviewResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Could not generate Mechanic Price preview.');
      }
      setPreview(data);
      if (data.duplicateSkuConflicts > 0 && data.itemsToUpdateCount === 0) {
        setActiveSection('conflicts');
      } else if (data.unmatchedCount > 0 && data.itemsToUpdateCount === 0) {
        setActiveSection('unmatched');
      } else {
        setActiveSection('matched');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleFileSelect(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    try {
      if (file.size > 6 * 1024 * 1024) {
        throw new Error('Excel file must be smaller than 6 MB.');
      }
      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
        throw new Error('Only .xlsx, .xls, or .csv files are supported.');
      }
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read spreadsheet file.'));
        reader.readAsDataURL(file);
      });
      const base64 = dataUrl.includes(',') ? dataUrl.split(',').pop() || '' : dataUrl;
      setFileName(file.name);
      setFileBase64(base64);
      setManualConfirmations({});
      await runPreview(file.name, base64, {});
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not read Excel file.');
    } finally {
      e.target.value = '';
    }
  }

  async function handleConfirmManualMatch(rowNum: number, productId: string) {
    const next = { ...manualConfirmations };
    if (productId) {
      next[String(rowNum)] = productId;
    } else {
      delete next[String(rowNum)];
    }
    setManualConfirmations(next);
    if (fileName && fileBase64) {
      await runPreview(fileName, fileBase64, next);
    }
  }

  async function handleConfirmApply() {
    if (!preview || !fileBase64 || !confirmChecked) return;
    setApplying(true);
    setError(null);
    try {
      const res = await fetch('/api/owner/products/import-mechanic-price-excel', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          fileName,
          fileBase64,
          confirmed: true,
          manualConfirmations,
          sheetCredentials: {
            appsScriptUrl: appsScriptUrl.trim(),
            ...(sheetUsername.trim() && sheetPassword
              ? { username: sheetUsername.trim(), password: sheetPassword }
              : {}),
          },
        }),
      });
      if (res.status === 403) {
        onUnauthorized();
        throw new Error('Unauthorized Owner session');
      }
      const data = (await res.json()) as MechanicPriceImportResultResponse & { error?: string };
      if (!res.ok || !data.ok) {
        throw new Error(data.error || 'Failed to update Mechanic Price in Google Sheets.');
      }
      setResult(data);
      setSheetPassword('');
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setApplying(false);
    }
  }

  async function handleDownloadArtifact(
    importId: string,
    kind: 'result' | 'backup',
    format: 'xlsx' | 'csv' | 'json',
    downloadName: string
  ) {
    const key = `${kind}-${format}`;
    setDownloadingKey(key);
    setError(null);
    try {
      const query = kind === 'backup' ? 'kind=backup' : `kind=result&format=${format}`;
      const res = await fetch(`/api/owner/products/mechanic-price-import/${encodeURIComponent(importId)}/export?${query}`, {
        credentials: 'same-origin',
        headers: authHeaders(),
      });
      if (!res.ok) {
        const errJson = await res.json().catch(() => null);
        throw new Error(errJson?.error || 'Download failed.');
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download report.');
    } finally {
      setDownloadingKey(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl max-w-5xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-zinc-800 flex items-center justify-between gap-3">
          <div>
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <FileSpreadsheet className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
              Import Mechanic Price Excel
            </h3>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Safe Mechanic_Price-only update to Google Sheets PRODUCTS with pre-update backup and read-back verification.
            </p>
          </div>
          <button
            type="button"
            disabled={applying || previewLoading}
            onClick={onClose}
            aria-label="Close Import Mechanic Price Excel"
            className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 disabled:opacity-40 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <div className="p-3.5 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/25 text-xs text-emerald-900 dark:text-emerald-200 flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
            <div className="space-y-1">
              <div className="font-bold">Strict Data-Safety Protections Active</div>
              <p>
                Matches by <span className="font-mono font-semibold">Product_ID</span> first, then unique{' '}
                <span className="font-mono font-semibold">SKU</span> only. Duplicate SKUs are never merged and
                Product_Name-only rows require manual confirmation. Updates <span className="font-bold">ONLY Mechanic_Price</span>{' '}
                while preserving Product_ID, SKU, MRP, Retail_Price, Purchase_Price, stock, categories, and images. Zoho Books sync is not triggered.
              </p>
            </div>
          </div>

          {error && (
            <div className="p-3.5 rounded-xl border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-xs font-semibold text-red-800 dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!result && (
            <div className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/50 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="text-xs space-y-1">
                  <div className="font-bold text-slate-900 dark:text-white">
                    Step 1: Select Mechanic Price Spreadsheet (.xlsx, .xls, or .csv)
                  </div>
                  <div className="text-slate-500 dark:text-zinc-400 font-mono">
                    Columns: Product_ID, Product_Name, SKU, Mechanic_Price
                    {fileName ? ` · Loaded: ${fileName}` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {preview && (
                    <button
                      type="button"
                      disabled={previewLoading || applying}
                      onClick={() => resetState()}
                      className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                    >
                      Clear File
                    </button>
                  )}
                  <label className="min-h-[42px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
                    {previewLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                    {previewLoading ? 'Analyzing Excel...' : fileName ? 'Choose Another File' : 'Upload Excel (.xlsx / .xls)'}
                    <input
                      type="file"
                      accept=".xlsx,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
                      onChange={handleFileSelect}
                      disabled={previewLoading || applying}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-200/80 dark:border-zinc-800">
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400 mb-1">
                    Google Sheet Owner Username {preview?.hasCachedOwnerAuth ? '(Optional — session active)' : '(Required for Google Sheets Write)'}
                  </label>
                  <input
                    type="text"
                    value={sheetUsername}
                    onChange={(e) => setSheetUsername(e.target.value)}
                    placeholder="Owner username in USERS tab"
                    className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-600 dark:text-zinc-400 mb-1">
                    Google Sheet Owner Password {preview?.hasCachedOwnerAuth ? '(Optional — session active)' : ''}
                  </label>
                  <input
                    type="password"
                    value={sheetPassword}
                    onChange={(e) => setSheetPassword(e.target.value)}
                    placeholder={preview?.hasCachedOwnerAuth ? 'Cached owner token ready' : 'Enter Sheet Owner password'}
                    className="w-full min-h-[38px] px-3 rounded-lg border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-600"
                  />
                </div>
              </div>
            </div>
          )}

          {preview && !result && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Excel Rows</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">{preview.totalExcelRows}</div>
                </div>
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30">
                  <div className="text-[11px] text-emerald-800 dark:text-emerald-300">Matched</div>
                  <div className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {preview.matchedCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Will Update</div>
                  <div className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {preview.itemsToUpdateCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">Unmatched</div>
                  <div className="text-lg font-extrabold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                    {preview.unmatchedCount}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20">
                  <div className="text-[11px] text-red-800 dark:text-red-300">Duplicate SKUs</div>
                  <div className="text-lg font-extrabold font-mono text-red-700 dark:text-red-400 mt-0.5">
                    {preview.duplicateSkuConflicts}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Missing Price</div>
                  <div className="text-lg font-extrabold font-mono mt-0.5">{preview.missingPricesCount}</div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 dark:border-zinc-800 pb-2 text-xs">
                {(
                  [
                    { key: 'matched', label: `Matched Updates (${preview.itemsToUpdate.length})` },
                    { key: 'conflicts', label: `Duplicate Conflicts (${preview.duplicateSkuItems.length})` },
                    { key: 'unmatched', label: `Unmatched (${preview.unmatchedItems.length})` },
                    { key: 'missing', label: `Missing Price (${preview.missingPriceItems.length})` },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setActiveSection(t.key)}
                    className={`min-h-[34px] px-3 rounded-lg font-semibold cursor-pointer ${
                      activeSection === t.key
                        ? 'bg-emerald-700 text-white'
                        : 'bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-300'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              {activeSection === 'matched' && (
                <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Match</th>
                          <th className="py-2 px-3">Product_ID / SKU</th>
                          <th className="py-2 px-3">Product Name</th>
                          <th className="py-2 px-3 text-right">Current Mech</th>
                          <th className="py-2 px-3 text-right">New Mech</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                        {preview.itemsToUpdate.length === 0 ? (
                          <tr>
                            <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                              No matched products with valid prices ready for update.
                            </td>
                          </tr>
                        ) : (
                          preview.itemsToUpdate.map((item) => (
                            <tr key={`${item.row}-${item.productId}`}>
                              <td className="py-2 px-3 font-mono text-slate-500">#{item.row}</td>
                              <td className="py-2 px-3 font-mono font-semibold text-emerald-700 dark:text-emerald-400">
                                {item.matchMethod}
                              </td>
                              <td className="py-2 px-3 font-mono">
                                <div className="font-bold">{item.productId}</div>
                                <div className="text-[11px] text-slate-500">{item.sku || '—'}</div>
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold">{item.productName}</div>
                                {item.excelProductName && item.excelProductName !== item.productName && (
                                  <div className="text-[11px] text-slate-400">Excel: {item.excelProductName}</div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right font-mono text-slate-500">
                                {item.currentMechanicPrice === null ? 'Empty' : `₹${item.currentMechanicPrice.toFixed(2)}`}
                              </td>
                              <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                                ₹{item.newMechanicPrice.toFixed(2)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeSection === 'conflicts' && (
                <div className="border border-red-200 dark:border-red-900 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-red-50 dark:bg-red-950/40 border-b border-red-200 dark:border-red-900 text-red-800 dark:text-red-300">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">SKU</th>
                          <th className="py-2 px-3">Excel Product</th>
                          <th className="py-2 px-3">Conflict Reason (Never Merged)</th>
                          <th className="py-2 px-3">Manual Product_ID Pick</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-red-100 dark:divide-red-900/40">
                        {preview.duplicateSkuItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                              No duplicate SKU conflicts detected.
                            </td>
                          </tr>
                        ) : (
                          preview.duplicateSkuItems.map((d) => (
                            <tr key={`dup-${d.row}-${d.sku}`}>
                              <td className="py-2 px-3 font-mono">#{d.row}</td>
                              <td className="py-2 px-3 font-mono font-bold">{d.sku || d.productId || '—'}</td>
                              <td className="py-2 px-3">
                                <div className="font-semibold">{d.productName}</div>
                                {d.mechanicPrice !== null && (
                                  <div className="text-[11px] font-mono text-slate-500">
                                    Price: ₹{d.mechanicPrice.toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-red-700 dark:text-red-300">{d.reason}</td>
                              <td className="py-2 px-3">
                                {d.matchingProducts.length > 0 ? (
                                  <select
                                    value={manualConfirmations[String(d.row)] || ''}
                                    onChange={(e) => handleConfirmManualMatch(d.row, e.target.value)}
                                    className="min-h-[34px] max-w-[220px] px-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                                  >
                                    <option value="">Skip / Do not merge</option>
                                    {d.matchingProducts.map((c) => (
                                      <option key={c.productId} value={c.productId}>
                                        {c.productId} — {c.productName}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-slate-400">Skipped</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeSection === 'unmatched' && (
                <div className="border border-amber-200 dark:border-amber-900 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900 text-amber-900 dark:text-amber-300">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Excel ID / SKU</th>
                          <th className="py-2 px-3">Excel Name</th>
                          <th className="py-2 px-3">Reason</th>
                          <th className="py-2 px-3">Manual Confirmation</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-amber-100 dark:divide-amber-900/40">
                        {preview.unmatchedItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                              All priced Excel rows matched cleanly.
                            </td>
                          </tr>
                        ) : (
                          preview.unmatchedItems.map((u) => (
                            <tr key={`unm-${u.row}`}>
                              <td className="py-2 px-3 font-mono">#{u.row}</td>
                              <td className="py-2 px-3 font-mono">
                                <div>{u.productId || '—'}</div>
                                <div className="text-[11px] text-slate-500">{u.sku || '—'}</div>
                              </td>
                              <td className="py-2 px-3">
                                <div className="font-semibold">{u.productName}</div>
                                {u.mechanicPrice !== null && (
                                  <div className="text-[11px] font-mono text-slate-500">
                                    Price: ₹{u.mechanicPrice.toFixed(2)}
                                  </div>
                                )}
                              </td>
                              <td className="py-2 px-3 text-amber-800 dark:text-amber-300">{u.reason}</td>
                              <td className="py-2 px-3">
                                {u.candidateMatches.length > 0 ? (
                                  <select
                                    value={manualConfirmations[String(u.row)] || ''}
                                    onChange={(e) => handleConfirmManualMatch(u.row, e.target.value)}
                                    className="min-h-[34px] max-w-[220px] px-2 rounded-lg border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-[11px]"
                                  >
                                    <option value="">Leave Unmatched (Skip)</option>
                                    {u.candidateMatches.map((c) => (
                                      <option key={c.productId} value={c.productId}>
                                        {c.productId} ({c.sku}) — {c.productName}
                                      </option>
                                    ))}
                                  </select>
                                ) : (
                                  <span className="text-slate-400">No close match</span>
                                )}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {activeSection === 'missing' && (
                <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500">
                        <tr>
                          <th className="py-2 px-3">Row</th>
                          <th className="py-2 px-3">Product_ID / SKU</th>
                          <th className="py-2 px-3">Product Name</th>
                          <th className="py-2 px-3">Raw Cell Value</th>
                          <th className="py-2 px-3">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                        {preview.missingPriceItems.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                              All Excel rows have valid Mechanic_Price numbers.
                            </td>
                          </tr>
                        ) : (
                          preview.missingPriceItems.map((m) => (
                            <tr key={`miss-${m.row}`}>
                              <td className="py-2 px-3 font-mono">#{m.row}</td>
                              <td className="py-2 px-3 font-mono">{m.productId || m.sku || '—'}</td>
                              <td className="py-2 px-3 font-semibold">{m.productName}</td>
                              <td className="py-2 px-3 font-mono">{m.rawValue || '(blank)'}</td>
                              <td className="py-2 px-3 text-slate-500">{m.reason}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {preview.itemsToUpdateCount > 0 && (
                <label className="flex items-start gap-2.5 p-3.5 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 text-xs font-semibold text-amber-900 dark:text-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={confirmChecked}
                    onChange={(e) => setConfirmChecked(e.target.checked)}
                    className="w-4 h-4 mt-0.5 rounded accent-emerald-700"
                  />
                  <span>
                    I confirm creating a backup and updating ONLY the <span className="font-mono">Mechanic_Price</span>{' '}
                    column in Google Sheets PRODUCTS for all {preview.itemsToUpdateCount} matched product(s), followed by live read-back verification.
                  </span>
                </label>
              )}
            </div>
          )}

          {result && (
            <div className="space-y-4">
              <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 space-y-2">
                <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-800 dark:text-emerald-300">
                  <CheckCircle2 className="w-5 h-5" />
                  Google Sheets Read-Back Verification Complete ({result.importId})
                </div>
                <div className="text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center gap-x-4 gap-y-1">
                  <span>Source: {result.fileName}</span>
                  <span>Verified Sheet Rows: {result.totalVerified}</span>
                  {result.localBackupFileName && <span>Local Backup: {result.localBackupFileName}</span>}
                  {result.backupFileUrl && (
                    <a
                      href={result.backupFileUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 underline font-bold"
                    >
                      Google Drive Backup <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                <div className="p-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30">
                  <div className="text-[11px] text-emerald-800 dark:text-emerald-300">Updated &amp; Verified</div>
                  <div className="text-xl font-extrabold font-mono text-emerald-700 dark:text-emerald-400 mt-0.5">
                    {result.updated}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950/60">
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">Skipped (No Price)</div>
                  <div className="text-xl font-extrabold font-mono mt-0.5">{result.skipped}</div>
                </div>
                <div className="p-3 rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/20">
                  <div className="text-[11px] text-amber-800 dark:text-amber-300">Unmatched</div>
                  <div className="text-xl font-extrabold font-mono text-amber-700 dark:text-amber-400 mt-0.5">
                    {result.unmatched}
                  </div>
                </div>
                <div className="p-3 rounded-xl border border-red-200 dark:border-red-900 bg-red-50/60 dark:bg-red-950/20">
                  <div className="text-[11px] text-red-800 dark:text-red-300">Failed / Conflict</div>
                  <div className="text-xl font-extrabold font-mono text-red-700 dark:text-red-400 mt-0.5">
                    {result.failed}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingKey !== null}
                  onClick={() =>
                    handleDownloadArtifact(
                      result.importId,
                      'result',
                      'xlsx',
                      `mechanic-price-import-${result.importId}.xlsx`
                    )
                  }
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                >
                  {downloadingKey === 'result-xlsx' ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  Download Import Result (.xlsx)
                </button>
                <button
                  type="button"
                  disabled={downloadingKey !== null}
                  onClick={() =>
                    handleDownloadArtifact(
                      result.importId,
                      'result',
                      'csv',
                      `mechanic-price-import-${result.importId}.csv`
                    )
                  }
                  className="min-h-[40px] px-3.5 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Result (.csv)
                </button>
                <button
                  type="button"
                  disabled={downloadingKey !== null}
                  onClick={() =>
                    handleDownloadArtifact(
                      result.importId,
                      'backup',
                      'json',
                      `mechanic-price-backup-${result.importId}.json`
                    )
                  }
                  className="min-h-[40px] px-3.5 rounded-xl border border-amber-300 dark:border-amber-800 text-amber-800 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-950/30 text-xs font-semibold inline-flex items-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  Download Pre-Update Backup (.json)
                </button>
              </div>

              <div className="border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                <div className="max-h-72 overflow-y-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-zinc-950 border-b border-slate-200 dark:border-zinc-800 text-slate-500">
                      <tr>
                        <th className="py-2 px-3">Status</th>
                        <th className="py-2 px-3">Product_ID / SKU</th>
                        <th className="py-2 px-3">Product Name</th>
                        <th className="py-2 px-3 text-right">Previous</th>
                        <th className="py-2 px-3 text-right">Verified Sheet</th>
                        <th className="py-2 px-3">Columns Preserved</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                      {result.results.map((r) => (
                        <tr key={`${r.row}-${r.productId}`}>
                          <td className="py-2 px-3">
                            {r.status === 'UPDATED' ? (
                              <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-bold">
                                <CheckCircle2 className="w-3.5 h-3.5" /> UPDATED
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-bold">
                                <XCircle className="w-3.5 h-3.5" /> FAILED
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 font-mono">
                            <div>{r.productId}</div>
                            <div className="text-[11px] text-slate-500">{r.sku}</div>
                          </td>
                          <td className="py-2 px-3">
                            <div className="font-semibold">{r.productName}</div>
                            <div className="text-[11px] text-slate-500">{r.message}</div>
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-slate-500">
                            {r.previousMechanicPrice === null ? 'Empty' : `₹${r.previousMechanicPrice.toFixed(2)}`}
                          </td>
                          <td className="py-2 px-3 text-right font-mono font-bold text-emerald-700 dark:text-emerald-400">
                            {r.verifiedSheetMechanicPrice === null
                              ? 'Empty'
                              : `₹${r.verifiedSheetMechanicPrice.toFixed(2)}`}
                          </td>
                          <td className="py-2 px-3 font-mono text-[11px]">
                            {r.otherColumnsPreserved ? 'YES' : 'NO (Drift)'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 dark:border-zinc-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-zinc-950/60">
          <div className="text-[11px] text-slate-500 dark:text-zinc-400">
            {result
              ? 'Read-back verification complete. Inventory view refreshed.'
              : preview
                ? `${preview.itemsToUpdateCount} ready to update out of ${preview.totalExcelRows} Excel row(s).`
                : 'Upload an Excel file to preview matching before any Google Sheets write.'}
          </div>
          <div className="flex items-center gap-2">
            {result ? (
              <>
                <button
                  type="button"
                  onClick={() => resetState()}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Import Another File
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer"
                >
                  Done
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={applying || previewLoading}
                  onClick={onClose}
                  className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 hover:bg-white dark:hover:bg-zinc-800 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                {preview && preview.itemsToUpdateCount > 0 && (
                  <button
                    type="button"
                    disabled={
                      applying ||
                      previewLoading ||
                      !confirmChecked ||
                      (!preview.hasCachedOwnerAuth && (!sheetUsername.trim() || !sheetPassword))
                    }
                    onClick={handleConfirmApply}
                    className="min-h-[40px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    {applying && <Loader2 className="w-4 h-4 animate-spin" />}
                    {applying
                      ? 'Backing Up & Updating Google Sheets...'
                      : `Confirm & Update ${preview.itemsToUpdateCount} Mechanic Price(s)`}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
