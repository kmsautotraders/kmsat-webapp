import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface ProductRecord {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
  Zoho_Item_ID?: string;
}

export interface SheetProductRow {
  Product_ID?: unknown;
  product_id?: unknown;
  productId?: unknown;
  Product_Name?: unknown;
  product_name?: unknown;
  productName?: unknown;
  Name?: unknown;
  SKU?: unknown;
  sku?: unknown;
  Category?: unknown;
  category?: unknown;
  Brand?: unknown;
  brand?: unknown;
  MRP?: unknown;
  mrp?: unknown;
  Retail_Price?: unknown;
  Mechanic_Price?: unknown;
  Purchase_Price?: unknown;
  Current_Stock?: unknown;
  Minimum_Stock?: unknown;
  Status?: unknown;
  Image_URL?: unknown;
  [key: string]: unknown;
}

export type MrpItemStatus =
  | 'MATCHED_CHANGE'
  | 'MATCHED_UNCHANGED'
  | 'REJECTED'
  | 'UNMATCHED_SHEET'
  | 'UNMATCHED_KMS';

export interface MrpPreviewItem {
  productId: string;
  sku: string;
  productName: string;
  currentKmsMrp: number;
  sheetMrp: number | null;
  proposedChange: number;
  status: MrpItemStatus;
  rejectionReason?: string;
}

export interface MrpRejectedItem {
  rowNumber?: number;
  productId: string;
  sku: string;
  productName: string;
  rawMrp?: unknown;
  reason: string;
}

export interface MrpPreviewSummary {
  totalKmsProducts: number;
  totalSheetProducts: number;
  matched: number;
  toUpdate: number;
  unchanged: number;
  rejected: number;
  unmatchedKms: number;
  unmatchedSheet: number;
}

export interface MrpRecoveryPlan {
  ok: boolean;
  previewId: string;
  generatedAt: string;
  sourceMethod: string;
  expectedCount?: number;
  summary: MrpPreviewSummary;
  items: MrpPreviewItem[];
  itemsToUpdate: Array<{
    productId: string;
    sku: string;
    productName: string;
    currentKmsMrp: number;
    sheetMrp: number;
    proposedChange: number;
  }>;
  rejectedItems: MrpRejectedItem[];
  canApply: boolean;
  blockingReasons: string[];
}

export interface MrpBackupRecord {
  backupId: string;
  createdAt: string;
  performedBy: string;
  source: 'mrp_recovery';
  totalProducts: number;
  productsSnapshot: ProductRecord[];
  mrpChanges: Array<{
    productId: string;
    sku: string;
    productName: string;
    previousMrp: number;
    newMrp: number;
  }>;
}

export interface MrpApplyItemResult {
  productId: string;
  sku: string;
  previousMrp: number;
  verifiedMrp: number;
  ok: boolean;
  error?: string;
}

export interface MrpApplyResult {
  ok: boolean;
  backupId: string;
  backupFileName: string;
  backupPath: string;
  updated: number;
  unchanged: number;
  failed: number;
  totalVerified: number;
  verificationPassed: boolean;
  results: MrpApplyItemResult[];
  error?: string;
}

export interface MrpRollbackItemResult {
  productId: string;
  sku: string;
  restoredMrp: number;
  ok: boolean;
  error?: string;
}

export interface MrpRollbackResult {
  ok: boolean;
  backupId: string;
  restored: number;
  totalVerified: number;
  verificationPassed: boolean;
  results: MrpRollbackItemResult[];
  error?: string;
}

export function parseSheetMrp(val: unknown): { ok: true; mrp: number } | { ok: false; error: string } {
  if (val === null || val === undefined || val === '') {
    return { ok: false, error: 'MRP is missing or empty' };
  }
  let num: number;
  if (typeof val === 'number') {
    num = val;
  } else if (typeof val === 'string') {
    const cleaned = val.replace(/(?:rs\.?|inr)/gi, '').replace(/[₹,\s]/g, '').trim();
    if (!cleaned) return { ok: false, error: 'MRP is empty after removing currency symbols' };
    num = Number(cleaned);
  } else {
    return { ok: false, error: `Invalid MRP data type: ${typeof val}` };
  }
  if (!Number.isFinite(num)) {
    return { ok: false, error: 'MRP is not a finite number' };
  }
  if (num <= 0) {
    return { ok: false, error: `MRP must be greater than zero (received ${num})` };
  }
  return { ok: true, mrp: Math.round(num * 100) / 100 };
}

function readStringField(obj: SheetProductRow, keys: string[]): string {
  for (const k of keys) {
    const v = obj[k];
    if (v !== undefined && v !== null) {
      const s = String(v).trim();
      if (s !== '') return s;
    }
  }
  return '';
}

export interface BuildMrpPlanOptions {
  sourceMethod?: 'getOwnerProducts' | string;
  expectedCount?: number;
}

export function buildMrpRecoveryPlan(
  kmsProducts: readonly ProductRecord[],
  sheetRows: readonly SheetProductRow[],
  options: BuildMrpPlanOptions = {}
): MrpRecoveryPlan {
  const previewId = `PREV-MRP-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
  const generatedAt = new Date().toISOString();
  const sourceMethod = options.sourceMethod || 'getOwnerProducts';
  const expectedCount = options.expectedCount;
  const blockingReasons: string[] = [];

  // 1. Mandatory source verification: must be authenticated getOwnerProducts
  if (sourceMethod !== 'getOwnerProducts') {
    blockingReasons.push(
      `Authoritative MRP recovery strictly requires the authenticated "getOwnerProducts" action. Received "${sourceMethod}". The public read endpoint cannot be used.`
    );
  }

  // 2. Completeness verification: must return expected count (default 448)
  if (typeof expectedCount === 'number' && expectedCount > 0 && sheetRows.length < expectedCount) {
    blockingReasons.push(
      `Incomplete Google Sheets response: expected at least ${expectedCount} products, but received ${sheetRows.length}. Stopping recovery to prevent partial data corruption.`
    );
  }

  if (kmsProducts.length === 0) {
    blockingReasons.push('KMS local inventory contains 0 products. No products available to update.');
  }

  const rejectedItems: MrpRejectedItem[] = [];
  const rejectedProductIds = new Set<string>();

  // 3. Validate KMS products integrity (detect local duplicates / missing IDs)
  const kmsByPid = new Map<string, ProductRecord>();
  const kmsSkuCounts = new Map<string, number>();
  for (let i = 0; i < kmsProducts.length; i++) {
    const p = kmsProducts[i];
    const pid = String(p.Product_ID || '').trim();
    const sku = String(p.SKU || '').trim().toUpperCase();
    if (!pid) {
      const rItem: MrpRejectedItem = {
        rowNumber: i + 1,
        productId: '',
        sku,
        productName: p.Product_Name || '(Unnamed Product)',
        reason: 'KMS product record is missing Product_ID.',
      };
      rejectedItems.push(rItem);
      blockingReasons.push(`KMS inventory row ${i + 1} is missing Product_ID.`);
      continue;
    }
    if (kmsByPid.has(pid)) {
      const rItem: MrpRejectedItem = {
        productId: pid,
        sku,
        productName: p.Product_Name || pid,
        reason: `Duplicate Product_ID "${pid}" found in KMS inventory.`,
      };
      rejectedItems.push(rItem);
      rejectedProductIds.add(pid);
      blockingReasons.push(`Duplicate Product_ID "${pid}" in KMS inventory.`);
    } else {
      kmsByPid.set(pid, p);
    }
    if (sku) {
      kmsSkuCounts.set(sku, (kmsSkuCounts.get(sku) || 0) + 1);
    }
  }

  for (const [sku, count] of kmsSkuCounts.entries()) {
    if (count > 1) {
      blockingReasons.push(`Duplicate SKU "${sku}" detected ${count} times in KMS inventory.`);
    }
  }

  // 4. Validate Google Sheets rows integrity (detect Sheet duplicates, missing IDs, invalid MRPs)
  const sheetByPid = new Map<
    string,
    { row: SheetProductRow; rowNumber: number; parsedMrp: number; name: string; sku: string }
  >();
  const sheetSeenPids = new Set<string>();
  const sheetSkuCounts = new Map<string, number>();

  for (let j = 0; j < sheetRows.length; j++) {
    const row = sheetRows[j] || {};
    const rowNumber = j + 1;
    const pid = readStringField(row, ['Product_ID', 'product_id', 'productId']);
    const sku = readStringField(row, ['SKU', 'sku', 'Sku']);
    const name = readStringField(row, ['Product_Name', 'product_name', 'productName', 'Name', 'name']) || pid || sku;
    const rawMrp = row.MRP !== undefined ? row.MRP : row.mrp;

    if (!pid) {
      rejectedItems.push({
        rowNumber,
        productId: '',
        sku,
        productName: name || '(Unnamed Sheet Row)',
        rawMrp,
        reason: `Row ${rowNumber}: Missing Product_ID in Google Sheets. Product_ID must never be generated.`,
      });
      blockingReasons.push(`Row ${rowNumber} in Google Sheets is missing Product_ID.`);
      continue;
    }

    if (sheetSeenPids.has(pid)) {
      rejectedItems.push({
        rowNumber,
        productId: pid,
        sku,
        productName: name,
        rawMrp,
        reason: `Row ${rowNumber}: Duplicate Product_ID "${pid}" in Google Sheets.`,
      });
      rejectedProductIds.add(pid);
      blockingReasons.push(`Duplicate Product_ID "${pid}" in Google Sheets (Row ${rowNumber}).`);
      continue;
    }
    sheetSeenPids.add(pid);

    if (sku) {
      const uSku = sku.toUpperCase();
      sheetSkuCounts.set(uSku, (sheetSkuCounts.get(uSku) || 0) + 1);
    }

    const mrpRes = parseSheetMrp(rawMrp);
    if (!mrpRes.ok) {
      rejectedItems.push({
        rowNumber,
        productId: pid,
        sku,
        productName: name,
        rawMrp,
        reason: `Row ${rowNumber} (${name}): Invalid MRP in Google Sheets: ${mrpRes.error}.`,
      });
      rejectedProductIds.add(pid);
      blockingReasons.push(`Row ${rowNumber} (${pid}): Invalid MRP (${mrpRes.error}).`);
      continue;
    }

    sheetByPid.set(pid, {
      row,
      rowNumber,
      parsedMrp: mrpRes.mrp,
      name,
      sku,
    });
  }

  for (const [sku, count] of sheetSkuCounts.entries()) {
    if (count > 1) {
      blockingReasons.push(`Duplicate SKU "${sku}" detected ${count} times in Google Sheets.`);
    }
  }

  // 5. Match by exact Product_ID and cross-check SKU
  const previewItems: MrpPreviewItem[] = [];
  const itemsToUpdate: MrpRecoveryPlan['itemsToUpdate'] = [];
  const matchedPids = new Set<string>();

  for (const [pid, sheetEntry] of sheetByPid.entries()) {
    if (rejectedProductIds.has(pid)) {
      continue;
    }

    const kmsProduct = kmsByPid.get(pid);
    if (!kmsProduct) {
      // In Sheet, but not in KMS
      previewItems.push({
        productId: pid,
        sku: sheetEntry.sku,
        productName: sheetEntry.name,
        currentKmsMrp: 0,
        sheetMrp: sheetEntry.parsedMrp,
        proposedChange: sheetEntry.parsedMrp,
        status: 'UNMATCHED_SHEET',
        rejectionReason: `Product_ID "${pid}" exists in Google Sheets but not found in KMS inventory.`,
      });
      blockingReasons.push(`Product_ID "${pid}" exists in Google Sheets but not in KMS inventory.`);
      continue;
    }

    // Additional cross-check: verify SKU when present in both
    const sheetSkuNorm = sheetEntry.sku.trim().toUpperCase();
    const kmsSkuNorm = String(kmsProduct.SKU || '').trim().toUpperCase();
    if (sheetSkuNorm && kmsSkuNorm && sheetSkuNorm !== kmsSkuNorm) {
      const reason = `SKU mismatch for Product_ID "${pid}": Google Sheets has "${sheetSkuNorm}" but KMS inventory has "${kmsSkuNorm}".`;
      rejectedItems.push({
        rowNumber: sheetEntry.rowNumber,
        productId: pid,
        sku: sheetEntry.sku,
        productName: kmsProduct.Product_Name || sheetEntry.name,
        rawMrp: sheetEntry.parsedMrp,
        reason,
      });
      rejectedProductIds.add(pid);
      blockingReasons.push(reason);
      previewItems.push({
        productId: pid,
        sku: sheetEntry.sku,
        productName: kmsProduct.Product_Name || sheetEntry.name,
        currentKmsMrp: Number(kmsProduct.MRP || 0),
        sheetMrp: sheetEntry.parsedMrp,
        proposedChange: 0,
        status: 'REJECTED',
        rejectionReason: reason,
      });
      continue;
    }

    matchedPids.add(pid);
    const currentKmsMrp = Number(kmsProduct.MRP || 0);
    const sheetMrp = sheetEntry.parsedMrp;
    const proposedChange = Math.round((sheetMrp - currentKmsMrp) * 100) / 100;
    const status: MrpItemStatus = proposedChange !== 0 ? 'MATCHED_CHANGE' : 'MATCHED_UNCHANGED';

    const item: MrpPreviewItem = {
      productId: pid,
      sku: kmsProduct.SKU || sheetEntry.sku,
      productName: kmsProduct.Product_Name || sheetEntry.name,
      currentKmsMrp,
      sheetMrp,
      proposedChange,
      status,
    };
    previewItems.push(item);

    if (proposedChange !== 0) {
      itemsToUpdate.push({
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        currentKmsMrp,
        sheetMrp,
        proposedChange,
      });
    }
  }

  // 6. Check for KMS products missing in Sheet
  let unmatchedKmsCount = 0;
  for (const [pid, kmsProduct] of kmsByPid.entries()) {
    if (!sheetSeenPids.has(pid)) {
      unmatchedKmsCount++;
      const reason = `Product_ID "${pid}" exists in KMS inventory but was not returned by Google Sheets.`;
      blockingReasons.push(reason);
      previewItems.push({
        productId: pid,
        sku: kmsProduct.SKU,
        productName: kmsProduct.Product_Name,
        currentKmsMrp: Number(kmsProduct.MRP || 0),
        sheetMrp: null,
        proposedChange: 0,
        status: 'UNMATCHED_KMS',
        rejectionReason: reason,
      });
    }
  }

  // 7. Calculate summary counts
  const matched = matchedPids.size;
  const toUpdate = itemsToUpdate.length;
  const unchanged = matched - toUpdate;
  const rejected = rejectedItems.length;
  const unmatchedSheetCount = sheetRows.length - sheetSeenPids.size + previewItems.filter((i) => i.status === 'UNMATCHED_SHEET').length;

  const canApply =
    blockingReasons.length === 0 &&
    rejected === 0 &&
    unmatchedKmsCount === 0 &&
    unmatchedSheetCount === 0 &&
    matched === kmsProducts.length;

  return {
    ok: canApply,
    previewId,
    generatedAt,
    sourceMethod,
    expectedCount,
    summary: {
      totalKmsProducts: kmsProducts.length,
      totalSheetProducts: sheetRows.length,
      matched,
      toUpdate,
      unchanged,
      rejected,
      unmatchedKms: unmatchedKmsCount,
      unmatchedSheet: unmatchedSheetCount,
    },
    items: previewItems,
    itemsToUpdate,
    rejectedItems,
    canApply,
    blockingReasons,
  };
}

export interface CreateBackupOptions {
  products: readonly ProductRecord[];
  plan: MrpRecoveryPlan;
  backupsDir: string;
  performedBy?: string;
}

export function createMrpRecoveryBackup(options: CreateBackupOptions): {
  ok: true;
  backupId: string;
  backupFileName: string;
  backupPath: string;
  totalProducts: number;
} | {
  ok: false;
  error: string;
} {
  try {
    const { products, plan, backupsDir, performedBy = 'owner' } = options;
    if (!fs.existsSync(backupsDir)) {
      fs.mkdirSync(backupsDir, { recursive: true });
    }

    const backupId = `mrp-backup-${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;
    const backupFileName = `${backupId}.json`;
    const backupPath = path.resolve(backupsDir, backupFileName);

    if (!backupPath.startsWith(backupsDir + path.sep)) {
      return { ok: false, error: 'Invalid backup directory path resolution.' };
    }

    // Deep copy full PRODUCTS snapshot for complete and safe rollback capability
    const productsSnapshot: ProductRecord[] = JSON.parse(JSON.stringify(products));
    const mrpChanges = plan.itemsToUpdate.map((it) => ({
      productId: it.productId,
      sku: it.sku,
      productName: it.productName,
      previousMrp: it.currentKmsMrp,
      newMrp: it.sheetMrp,
    }));

    const record: MrpBackupRecord = {
      backupId,
      createdAt: new Date().toISOString(),
      performedBy,
      source: 'mrp_recovery',
      totalProducts: productsSnapshot.length,
      productsSnapshot,
      mrpChanges,
    };

    fs.writeFileSync(backupPath, JSON.stringify(record, null, 2), 'utf8');

    // Verification check: ensure file was written and can be read back
    const written = fs.readFileSync(backupPath, 'utf8');
    const parsed = JSON.parse(written) as MrpBackupRecord;
    if (parsed.backupId !== backupId || !Array.isArray(parsed.productsSnapshot)) {
      return { ok: false, error: 'Backup file write verification failed.' };
    }

    return {
      ok: true,
      backupId,
      backupFileName,
      backupPath,
      totalProducts: productsSnapshot.length,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unknown error creating MRP recovery backup.',
    };
  }
}

export interface ApplyMrpOptions {
  products: ProductRecord[];
  plan: MrpRecoveryPlan;
  backupsDir: string;
  performedBy?: string;
  confirmed: boolean;
  saveStoreFn?: (updatedProducts: ProductRecord[]) => void;
  loadStoreFn?: () => ProductRecord[];
}

export function applyMrpRecovery(options: ApplyMrpOptions): MrpApplyResult {
  const { products, plan, backupsDir, performedBy = 'owner', confirmed, saveStoreFn, loadStoreFn } = options;

  if (!confirmed) {
    return {
      ok: false,
      backupId: '',
      backupFileName: '',
      backupPath: '',
      updated: 0,
      unchanged: 0,
      failed: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: 'Explicit Owner confirmation (confirmed: true) is required before applying MRP recovery.',
    };
  }

  if (!plan.canApply) {
    return {
      ok: false,
      backupId: '',
      backupFileName: '',
      backupPath: '',
      updated: 0,
      unchanged: 0,
      failed: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: `Cannot apply MRP recovery because validation failed: ${plan.blockingReasons.join(' ')}`,
    };
  }

  // 1. Mandatory full PRODUCTS backup before any modification. If backup fails, abort immediately!
  const backupRes = createMrpRecoveryBackup({
    products,
    plan,
    backupsDir,
    performedBy,
  });
  if (!backupRes.ok) {
    return {
      ok: false,
      backupId: '',
      backupFileName: '',
      backupPath: '',
      updated: 0,
      unchanged: 0,
      failed: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: `Aborting MRP recovery because backup creation failed: ${backupRes.error}`,
    };
  }

  const plannedUpdates = new Map<string, number>();
  for (const it of plan.itemsToUpdate) {
    plannedUpdates.set(it.productId, it.sheetMrp);
  }

  const results: MrpApplyItemResult[] = [];
  let updatedCount = 0;
  let unchangedCount = 0;

  // 2. Update ONLY the MRP field of matched products in-place.
  // Never insert, delete, or replace complete product records.
  // Never touch Retail_Price, Mechanic_Price, Purchase_Price, stock, category, brand, status, or image.
  for (const p of products) {
    const pid = String(p.Product_ID || '').trim();
    if (plannedUpdates.has(pid)) {
      const newMrp = plannedUpdates.get(pid)!;
      const prevMrp = p.MRP;
      p.MRP = newMrp;
      updatedCount++;
      results.push({
        productId: pid,
        sku: p.SKU,
        previousMrp: prevMrp,
        verifiedMrp: newMrp,
        ok: true,
      });
    } else {
      unchangedCount++;
    }
  }

  // 3. Save store to disk
  if (saveStoreFn) {
    saveStoreFn(products);
  }

  // 4. Verification read-back: verify every changed MRP against the preview
  let verificationPassed = true;
  let failedCount = 0;
  const verifiedProducts = loadStoreFn ? loadStoreFn() : products;
  const verifiedByPid = new Map<string, ProductRecord>();
  for (const vp of verifiedProducts) {
    verifiedByPid.set(String(vp.Product_ID || '').trim(), vp);
  }

  for (const r of results) {
    const verifiedProd = verifiedByPid.get(r.productId);
    if (!verifiedProd || Math.abs(verifiedProd.MRP - r.verifiedMrp) > 0.001) {
      r.ok = false;
      r.error = `Read-back verification mismatch: expected MRP ${r.verifiedMrp}, got ${verifiedProd?.MRP}`;
      verificationPassed = false;
      failedCount++;
    }
  }

  return {
    ok: verificationPassed && failedCount === 0,
    backupId: backupRes.backupId,
    backupFileName: backupRes.backupFileName,
    backupPath: backupRes.backupPath,
    updated: updatedCount,
    unchanged: unchangedCount,
    failed: failedCount,
    totalVerified: verifiedProducts.length,
    verificationPassed,
    results,
    error: verificationPassed ? undefined : 'Post-apply verification failed for one or more product records.',
  };
}

export interface RollbackMrpOptions {
  products: ProductRecord[];
  backupIdOrFile: string;
  backupsDir: string;
  confirmed: boolean;
  saveStoreFn?: (updatedProducts: ProductRecord[]) => void;
  loadStoreFn?: () => ProductRecord[];
}

export function rollbackMrpRecovery(options: RollbackMrpOptions): MrpRollbackResult {
  const { products, backupIdOrFile, backupsDir, confirmed, saveStoreFn, loadStoreFn } = options;

  if (!confirmed) {
    return {
      ok: false,
      backupId: '',
      restored: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: 'Explicit Owner confirmation (confirmed: true) is required before rolling back MRP recovery.',
    };
  }

  const cleanFile = backupIdOrFile.endsWith('.json') ? backupIdOrFile : `${backupIdOrFile}.json`;
  const backupPath = path.resolve(backupsDir, cleanFile);

  if (!backupPath.startsWith(backupsDir + path.sep) || !fs.existsSync(backupPath)) {
    return {
      ok: false,
      backupId: backupIdOrFile,
      restored: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: `Backup file "${cleanFile}" does not exist in backups directory.`,
    };
  }

  let backupRecord: MrpBackupRecord;
  try {
    const raw = fs.readFileSync(backupPath, 'utf8');
    backupRecord = JSON.parse(raw) as MrpBackupRecord;
  } catch (err) {
    return {
      ok: false,
      backupId: backupIdOrFile,
      restored: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: `Failed to read backup file: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (backupRecord.source !== 'mrp_recovery' || !Array.isArray(backupRecord.mrpChanges)) {
    return {
      ok: false,
      backupId: backupRecord.backupId || backupIdOrFile,
      restored: 0,
      totalVerified: 0,
      verificationPassed: false,
      results: [],
      error: 'Invalid backup file format: not an MRP recovery backup.',
    };
  }

  // Restore ONLY previous MRP values matched by exact Product_ID
  const restoreMap = new Map<string, number>();
  for (const ch of backupRecord.mrpChanges) {
    restoreMap.set(ch.productId, ch.previousMrp);
  }

  const results: MrpRollbackItemResult[] = [];
  let restoredCount = 0;

  for (const p of products) {
    const pid = String(p.Product_ID || '').trim();
    if (restoreMap.has(pid)) {
      const prevMrp = restoreMap.get(pid)!;
      p.MRP = prevMrp;
      restoredCount++;
      results.push({
        productId: pid,
        sku: p.SKU,
        restoredMrp: prevMrp,
        ok: true,
      });
    }
  }

  if (saveStoreFn) {
    saveStoreFn(products);
  }

  // Verification read-back of restored values
  let verificationPassed = true;
  const verifiedProducts = loadStoreFn ? loadStoreFn() : products;
  const verifiedByPid = new Map<string, ProductRecord>();
  for (const vp of verifiedProducts) {
    verifiedByPid.set(String(vp.Product_ID || '').trim(), vp);
  }

  for (const r of results) {
    const verifiedProd = verifiedByPid.get(r.productId);
    if (!verifiedProd || Math.abs(verifiedProd.MRP - r.restoredMrp) > 0.001) {
      r.ok = false;
      r.error = `Rollback verification mismatch: expected ${r.restoredMrp}, got ${verifiedProd?.MRP}`;
      verificationPassed = false;
    }
  }

  return {
    ok: verificationPassed,
    backupId: backupRecord.backupId,
    restored: restoredCount,
    totalVerified: verifiedProducts.length,
    verificationPassed,
    results,
    error: verificationPassed ? undefined : 'Rollback verification failed for one or more product records.',
  };
}
