import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  DEFAULT_PRICING_SETTINGS,
  buildOldStockPreview,
  calculateProductPricing,
  normalizePricingSettings,
  resolveEffectiveMargins,
  isSyntheticProductId,
  validateProductPricing,
  verifyPriceBatchReadback,
  type PricingProductInput,
  type PricingSettingsConfig,
  type SheetPricingSnapshot,
} from './automaticPricing.ts';
import { normalizeSheetProductSnapshot } from './mechanicPriceImport.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n  Expected: ${String(expected)}\n  Actual:   ${String(actual)}`);
  }
}

type CellValue = string | number | boolean;

class MockRange {
  constructor(
    private grid: CellValue[][],
    private startRow: number,
    private startCol: number,
    private numRows = 1,
    private numCols = 1,
    private onWrite?: (startCol: number, numCols: number, startRow: number, numRows: number) => void
  ) {}

  getValues(): CellValue[][] {
    const out: CellValue[][] = [];
    for (let r = 0; r < this.numRows; r++) {
      const srcRow = this.grid[this.startRow - 1 + r] || [];
      const rowCopy: CellValue[] = [];
      for (let c = 0; c < this.numCols; c++) {
        const val = srcRow[this.startCol - 1 + c];
        rowCopy.push(val !== undefined ? val : '');
      }
      out.push(rowCopy);
    }
    return out;
  }

  setValues(values: CellValue[][]): this {
    this.onWrite?.(this.startCol, this.numCols, this.startRow, this.numRows);
    for (let r = 0; r < values.length; r++) {
      const targetRowIdx = this.startRow - 1 + r;
      while (this.grid.length <= targetRowIdx) this.grid.push([]);
      for (let c = 0; c < values[r].length; c++) {
        this.grid[targetRowIdx][this.startCol - 1 + c] = values[r][c];
      }
    }
    return this;
  }

  setValue(value: CellValue): this {
    return this.setValues([[value]]);
  }

  setBackground(): this { return this; }
  setFontColor(): this { return this; }
  setFontWeight(): this { return this; }
}

class MockSheet {
  public grid: CellValue[][];
  public writeLog: Array<{ col: number; numCols: number; row: number; numRows: number }> = [];

  constructor(private name: string, initialGrid: CellValue[][] = []) {
    this.grid = initialGrid.map((r) => r.slice());
  }

  getName(): string { return this.name; }
  getLastRow(): number { return this.grid.length; }
  getLastColumn(): number { return this.grid[0] ? this.grid[0].length : 0; }
  getDataRange(): MockRange {
    return new MockRange(this.grid, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }
  getRange(row: number, col: number, numRows = 1, numCols = 1): MockRange {
    return new MockRange(this.grid, row, col, numRows, numCols, (c, nc, r, nr) => {
      this.writeLog.push({ col: c, numCols: nc, row: r, numRows: nr });
    });
  }
  appendRow(row: CellValue[]): void { this.grid.push(row.slice()); }
  clearContents(): void { this.grid = []; }
  setFrozenRows(): void {}
}

class MockSpreadsheet {
  private sheets = new Map<string, MockSheet>();
  setSheet(sheet: MockSheet): void { this.sheets.set(sheet.getName(), sheet); }
  getSheetByName(name: string): MockSheet | null { return this.sheets.get(name) || null; }
  insertSheet(name: string): MockSheet {
    const s = new MockSheet(name);
    this.sheets.set(name, s);
    return s;
  }
}

function createCodeGsSandbox(productsGrid: CellValue[][]) {
  const ss = new MockSpreadsheet();
  const productsSheet = new MockSheet('PRODUCTS', productsGrid);
  ss.setSheet(productsSheet);
  ss.setSheet(
    new MockSheet('STOCK_MOVEMENTS', [
      ['Movement_ID', 'Date', 'Product_ID', 'Product_Name', 'SKU', 'Movement_Type', 'Reference_ID', 'Qty_Change', 'Stock_Before', 'Stock_After', 'Notes', 'Performed_By'],
    ])
  );
  const props = new Map<string, string>([['TOKEN_SECRET', 'test-secret-key']]);

  const sandbox: Record<string, unknown> = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    isFinite,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      flush: () => {},
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) || null,
        setProperty: (k: string, v: string) => props.set(k, v),
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt: string) => ({
        _content: txt,
        setMimeType() { return this; },
        getContent() { return this._content; },
      }),
    },
    Utilities: {
      getUuid: () => 'uuid-test',
      base64EncodeWebSafe: (input: string | Buffer) => Buffer.from(input).toString('base64url'),
      base64DecodeWebSafe: (b64: string) => Buffer.from(b64, 'base64url'),
      computeHmacSha256Signature: (data: string, secret: string) =>
        Buffer.from(`${secret}:${data}`.slice(0, 32)),
      newBlob: (buf: Buffer) => ({ getDataAsString: () => buf.toString('utf8') }),
    },
  };

  vm.createContext(sandbox);
  const code = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8');
  vm.runInContext(code, sandbox);

  return {
    ss,
    productsSheet,
    sandbox: sandbox as Record<string, (...args: unknown[]) => unknown>,
  };
}

function makeBaseSettings(): PricingSettingsConfig {
  return normalizePricingSettings({
    ...DEFAULT_PRICING_SETTINGS,
    defaultRetailMarginPct: 25,
    defaultMechanicMarginPct: 15,
    brandMargins: [
      { brand: 'Bosch', retailMarginPct: 30, mechanicMarginPct: 18, updatedAt: '2026-01-01T00:00:00Z' },
    ],
    productMargins: [
      {
        productId: 'PRD-CUSTOM',
        sku: 'CUST-1',
        productName: 'Custom Product',
        retailMarginPct: 40,
        mechanicMarginPct: 20,
        updatedAt: '2026-01-01T00:00:00Z',
      },
    ],
  });
}

function runTest(id: number, name: string, fn: () => void): void {
  try {
    fn();
    console.log(`PASS [${id}]: ${name}`);
  } catch (err) {
    console.error(`FAIL [${id}]: ${name}`);
    throw err;
  }
}

const settings = makeBaseSettings();

// 1. Normal Purchase Price (100 -> Retail 125, Mechanic 115, MRP 150)
runTest(1, 'Normal purchase price auto-calculates Retail 125 & Mechanic 115', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-1', Brand: 'Generic', MRP: 150, Purchase_Price: 100 },
    settings,
  });
  assertEqual(res.retailPrice, 125, 'Retail = 100 + 25%');
  assertEqual(res.mechanicPrice, 115, 'Mechanic = 100 + 15%');
  assertEqual(res.marginSource, 'GLOBAL', 'Uses global margin');
  assertEqual(res.isValidForSync, true, 'Valid for sync');
  assertEqual(res.issues.length, 0, 'No validation issues');
});

// 2. Purchase Price > MRP flagged & blocked
runTest(2, 'Purchase Price > MRP flagged and blocked', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-2', Brand: 'Generic', MRP: 90, Purchase_Price: 100 },
    settings,
  });
  assertEqual(res.isValidForSync, false, 'Blocked from sync');
  assert(res.issues.some((i) => i.code === 'PURCHASE_EXCEEDS_MRP'), 'Flags PURCHASE_EXCEEDS_MRP');
  assertEqual(res.retailPrice, 125, 'Does NOT silently clamp retail price');
  assertEqual(res.mechanicPrice, 115, 'Does NOT silently clamp mechanic price');
});

// 3. Retail Price > MRP flagged & blocked (no silent clamp)
runTest(3, 'Retail Price > MRP flagged and blocked without silent clamp', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-3', Brand: 'Generic', MRP: 120, Purchase_Price: 100 },
    settings,
  });
  assertEqual(res.isValidForSync, false, 'Blocked from sync');
  assertEqual(res.retailPrice, 125, 'Keeps exact calculated Retail 125 (no clamp)');
  assert(res.issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP'), 'Flags RETAIL_EXCEEDS_MRP');
  assert(!res.issues.some((i) => i.code === 'MECHANIC_EXCEEDS_MRP'), 'Mechanic 115 <= MRP 120');
});

// 4. Mechanic Price > MRP flagged & blocked (no silent clamp)
runTest(4, 'Mechanic Price > MRP flagged and blocked without silent clamp', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-4', Brand: 'Generic', MRP: 112, Purchase_Price: 100 },
    settings,
  });
  assertEqual(res.isValidForSync, false, 'Blocked from sync');
  assertEqual(res.mechanicPrice, 115, 'Keeps exact calculated Mechanic 115 (no clamp)');
  assert(res.issues.some((i) => i.code === 'MECHANIC_EXCEEDS_MRP'), 'Flags MECHANIC_EXCEEDS_MRP');
});

// 5. Missing Purchase Price flagged & blocked
runTest(5, 'Missing Purchase Price flagged and blocked', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-5', Brand: 'Generic', MRP: 150, Purchase_Price: 0 },
    settings,
  });
  assertEqual(res.isValidForSync, false, 'Blocked');
  assert(res.issues.some((i) => i.code === 'MISSING_PURCHASE_PRICE'), 'Flags MISSING_PURCHASE_PRICE');
});

// 6. Missing MRP flagged & blocked
runTest(6, 'Missing MRP flagged and blocked', () => {
  const res = calculateProductPricing({
    product: { Product_ID: 'PRD-6', Brand: 'Generic', MRP: 0, Purchase_Price: 100 },
    settings,
  });
  assertEqual(res.isValidForSync, false, 'Blocked');
  assert(res.issues.some((i) => i.code === 'MISSING_MRP'), 'Flags MISSING_MRP');
});

// 7. Zero stock product categorized properly
runTest(7, 'Zero stock products counted accurately in Old Stock preview', () => {
  const products: PricingProductInput[] = [
    { Product_ID: 'P-STOCK', Product_Name: 'In Stock', SKU: 'S1', MRP: 150, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 5, Status: 'ACTIVE' },
    { Product_ID: 'P-ZERO', Product_Name: 'Zero Stock', SKU: 'S2', MRP: 150, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 0, Status: 'ACTIVE' },
    { Product_ID: 'P-INACT', Product_Name: 'Inactive', SKU: 'S3', MRP: 150, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 2, Status: 'INACTIVE' },
  ];
  const prev = buildOldStockPreview(products, settings);
  assertEqual(prev.summary.totalScanned, 2, 'Scans only Active products');
  assertEqual(prev.summary.withStockCount, 1, '1 with stock');
  assertEqual(prev.summary.zeroStockCount, 1, '1 zero stock');
  assertEqual(prev.summary.eligibleCount, 2, 'Both active products eligible');
});

// 8. Brand-wise margin overrides Global Default
runTest(8, 'Brand-wise margin overrides Global Default (case-insensitive)', () => {
  const m = resolveEffectiveMargins({ Product_ID: 'PRD-B1', Brand: '  bosch ' }, settings);
  assertEqual(m.marginSource, 'BRAND', 'Source = BRAND');
  assertEqual(m.retailMarginPct, 30, 'Brand retail margin 30%');
  assertEqual(m.mechanicMarginPct, 18, 'Brand mechanic margin 18%');
});

// 9. Product-wise custom margin overrides Brand-wise and Global Default
runTest(9, 'Product-wise custom margin beats Brand and Global Default', () => {
  const m = resolveEffectiveMargins({ Product_ID: 'PRD-CUSTOM', Brand: 'Bosch' }, settings);
  assertEqual(m.marginSource, 'PRODUCT', 'Source = PRODUCT');
  assertEqual(m.retailMarginPct, 40, 'Product retail margin 40%');
  assertEqual(m.mechanicMarginPct, 20, 'Product mechanic margin 20%');
});

// 10. Manual Owner price override (valid & MRP-blocked)
runTest(10, 'Manual Owner price override validates against MRP', () => {
  const valid = calculateProductPricing({
    product: { Product_ID: 'PRD-M1', Brand: 'Generic', MRP: 150, Purchase_Price: 100 },
    settings,
    manualRetailPrice: 145,
    manualMechanicPrice: 130,
  });
  assertEqual(valid.isValidForSync, true, 'Manual valid override allowed');
  assertEqual(valid.retailPrice, 145, 'Uses manual retail 145');
  assertEqual(valid.mechanicPrice, 130, 'Uses manual mechanic 130');

  const blocked = calculateProductPricing({
    product: { Product_ID: 'PRD-M2', Brand: 'Generic', MRP: 150, Purchase_Price: 100 },
    settings,
    manualRetailPrice: 155,
    manualMechanicPrice: 130,
  });
  assertEqual(blocked.isValidForSync, false, 'Manual override > MRP blocked');
  assert(blocked.issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP'), 'Flags RETAIL_EXCEEDS_MRP');
});

// 11. Old Stock bulk preview summary + filter classifications
runTest(11, 'Old Stock preview counts all validation buckets accurately', () => {
  const products: PricingProductInput[] = [
    { Product_ID: 'OK-1', Product_Name: 'OK', SKU: 'SKU-OK', MRP: 150, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 10, Status: 'ACTIVE' },
    { Product_ID: 'SAME-1', Product_Name: 'Same', SKU: 'SKU-SAME', MRP: 150, Purchase_Price: 100, Retail_Price: 125, Mechanic_Price: 115, Current_Stock: 0, Status: 'ACTIVE' },
    { Product_ID: 'NOPUR', Product_Name: 'No Pur', SKU: 'SKU-NP', MRP: 150, Purchase_Price: 0, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 2, Status: 'ACTIVE' },
    { Product_ID: 'NOMRP', Product_Name: 'No MRP', SKU: 'SKU-NM', MRP: 0, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 2, Status: 'ACTIVE' },
    { Product_ID: 'PGT', Product_Name: 'Pur>MRP', SKU: 'SKU-PG', MRP: 90, Purchase_Price: 100, Retail_Price: 120, Mechanic_Price: 110, Current_Stock: 2, Status: 'ACTIVE' },
    { Product_ID: 'RGT', Product_Name: 'Ret>MRP', SKU: 'SKU-RG', MRP: 120, Purchase_Price: 100, Retail_Price: 110, Mechanic_Price: 105, Current_Stock: 2, Status: 'ACTIVE' },
    { Product_ID: 'MGT', Product_Name: 'Mech>MRP', SKU: 'SKU-MG', MRP: 112, Purchase_Price: 100, Retail_Price: 110, Mechanic_Price: 105, Current_Stock: 2, Status: 'ACTIVE' },
  ];
  const prev = buildOldStockPreview(products, settings);
  assertEqual(prev.summary.totalScanned, 7, '7 active scanned');
  assertEqual(prev.summary.eligibleCount, 2, '2 eligible');
  assertEqual(prev.summary.changedCount, 1, '1 changed');
  assertEqual(prev.summary.noChangeCount, 1, '1 no change');
  assertEqual(prev.summary.missingPurchaseCount, 1, '1 missing purchase');
  assertEqual(prev.summary.missingMrpCount, 1, '1 missing MRP');
  assertEqual(prev.summary.purchaseExceedsMrpCount, 1, '1 purchase > MRP');
  assertEqual(prev.summary.retailValidationFailedCount, 3, '3 retail > MRP (PGT, RGT, MGT)');
  assertEqual(prev.summary.mechanicValidationFailedCount, 2, '2 mechanic > MRP (PGT, MGT)');
});

// 12. Currency precision rounding
runTest(12, 'Currency precision rounding obeys configured decimal precision', () => {
  const s0 = normalizePricingSettings({ defaultRetailMarginPct: 25, defaultMechanicMarginPct: 15, currencyPrecision: 0 });
  const r0 = calculateProductPricing({ product: { Product_ID: 'P0', Brand: '', MRP: 200, Purchase_Price: 99 }, settings: s0 });
  assertEqual(r0.retailPrice, 124, '99 * 1.25 rounded to 0 decimals = 124');
  assertEqual(r0.mechanicPrice, 114, '99 * 1.15 rounded to 0 decimals = 114');

  const s2 = normalizePricingSettings({ defaultRetailMarginPct: 25, defaultMechanicMarginPct: 15, currencyPrecision: 2 });
  const r2 = calculateProductPricing({ product: { Product_ID: 'P2', Brand: '', MRP: 200, Purchase_Price: 99 }, settings: s2 });
  assertEqual(r2.retailPrice, 123.75, '99 * 1.25 = 123.75');
  assertEqual(r2.mechanicPrice, 113.85, '99 * 1.15 = 113.85');
});

// 13. Owner approval lock cannot be bypassed for bulk pricing
runTest(13, 'normalizePricingSettings locks ownerApprovalRequired = true', () => {
  const s = normalizePricingSettings({ ownerApprovalRequired: false });
  assertEqual(s.ownerApprovalRequired, true, 'Owner approval always enforced');
});

// 14. Code.gs handleUpdatePricesBatch updates ONLY Retail_Price & Mechanic_Price columns
const baseGrid: CellValue[][] = [
  ['Product_ID', 'Product_Name', 'SKU', 'Category', 'MRP', 'Retail_Price', 'Mechanic_Price', 'Purchase_Price', 'Current_Stock', 'Minimum_Stock', 'Status', 'Image_URL'],
  ['PRD-001', 'Brake Pad A', 'DUP-SKU', 'Brakes', 150, 120, 110, 100, 12, 2, 'ACTIVE', 'https://example.com/1.jpg'],
  ['PRD-002', 'Brake Pad B', 'DUP-SKU', 'Brakes', 250, 210, 195, 160, 8, 2, 'ACTIVE', 'https://example.com/2.jpg'],
  ['PRD-003', 'Chain Kit', 'CHN-003', 'Chain', 120, 110, 105, 100, 5, 1, 'ACTIVE', 'https://example.com/3.jpg'],
  ['PRD-004', 'Oil Filter', 'OIL-004', 'Engine', 300, 240, 220, 180, 0, 2, 'ACTIVE', 'https://example.com/4.jpg'],
];

runTest(14, 'Code.gs handleUpdatePricesBatch updates ONLY Retail_Price (col 6) & Mechanic_Price (col 7)', () => {
  const { productsSheet, sandbox } = createCodeGsSandbox(baseGrid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  const res = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: [
      { productId: 'PRD-001', sku: 'DUP-SKU', retailPrice: 125, mechanicPrice: 115 },
      { productId: 'PRD-004', sku: 'OIL-004', retailPrice: 225, mechanicPrice: 207 },
    ],
    enforceMrp: true,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number; failed: number; backups: Array<Record<string, unknown>> };

  assertEqual(res.ok, true, 'Batch succeeded');
  assertEqual(res.updated, 2, '2 updated');
  assertEqual(res.failed, 0, '0 failed');

  // Verify ONLY column 6 and column 7 were written
  assert(productsSheet.writeLog.length === 2, `Expected exactly 2 column writes, got ${productsSheet.writeLog.length}`);
  const writtenCols = productsSheet.writeLog.map((w) => `${w.col}x${w.numCols}`).sort();
  assertEqual(writtenCols.join(','), '6x1,7x1', 'Only Retail_Price (col 6) & Mechanic_Price (col 7) written');

  // Verify PRD-001 updated and untouched columns preserved
  const r1 = productsSheet.grid[1];
  assertEqual(r1[5], 125, 'PRD-001 Retail updated to 125');
  assertEqual(r1[6], 115, 'PRD-001 Mechanic updated to 115');
  assertEqual(r1[4], 150, 'MRP untouched');
  assertEqual(r1[7], 100, 'Purchase_Price untouched');
  assertEqual(r1[8], 12, 'Current_Stock untouched');
  assertEqual(r1[11], 'https://example.com/1.jpg', 'Image_URL untouched');

  // Verify intervening untouched rows preserved (PRD-002 & PRD-003)
  assertEqual(productsSheet.grid[2][5], 210, 'Intervening PRD-002 Retail preserved');
  assertEqual(productsSheet.grid[2][6], 195, 'Intervening PRD-002 Mechanic preserved');
  assertEqual(productsSheet.grid[3][5], 110, 'Intervening PRD-003 Retail preserved');
});

// 15. Duplicate SKU protection matched strictly by Product_ID
runTest(15, 'Duplicate SKU updates strictly by Product_ID with zero cross-contamination', () => {
  const { productsSheet, sandbox } = createCodeGsSandbox(baseGrid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  // Both PRD-001 and PRD-002 share SKU "DUP-SKU"
  const res = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: [{ productId: 'PRD-002', sku: 'DUP-SKU', retailPrice: 200, mechanicPrice: 184 }],
    enforceMrp: true,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number };

  assertEqual(res.ok, true, 'Update succeeded');
  assertEqual(res.updated, 1, 'Only 1 row updated');
  assertEqual(productsSheet.grid[1][5], 120, 'PRD-001 Retail untouched despite same SKU');
  assertEqual(productsSheet.grid[1][6], 110, 'PRD-001 Mechanic untouched despite same SKU');
  assertEqual(productsSheet.grid[2][5], 200, 'PRD-002 Retail updated to 200');
  assertEqual(productsSheet.grid[2][6], 184, 'PRD-002 Mechanic updated to 184');

  // Missing Product_ID with valid SKU must be REJECTED (no SKU fallback)
  const noPidRes = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: [{ productId: '', sku: 'DUP-SKU', retailPrice: 130, mechanicPrice: 118 }],
    enforceMrp: true,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number; failed: number };
  assertEqual(noPidRes.updated, 0, 'Zero updates without Product_ID');
  assertEqual(noPidRes.failed, 1, 'Missing Product_ID rejected');
});

// 16. Partial batch failure reporting (MRP blocked row fails, valid row succeeds)
runTest(16, 'Partial batch failure reports MRP-blocked row separately while syncing valid rows', () => {
  const { productsSheet, sandbox } = createCodeGsSandbox(baseGrid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  const res = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: [
      { productId: 'PRD-001', sku: 'DUP-SKU', retailPrice: 125, mechanicPrice: 115 },
      { productId: 'PRD-003', sku: 'CHN-003', retailPrice: 125, mechanicPrice: 115 }, // > MRP 120
      { productId: 'PRD-999', sku: 'MISSING', retailPrice: 100, mechanicPrice: 90 },
    ],
    enforceMrp: true,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number; failed: number; results: Array<{ productId: string; ok: boolean; error?: string }> };

  assertEqual(res.updated, 1, 'Valid PRD-001 updated');
  assertEqual(res.failed, 2, 'MRP-blocked PRD-003 and missing PRD-999 failed');
  assertEqual(productsSheet.grid[1][5], 125, 'PRD-001 updated');
  assertEqual(productsSheet.grid[3][5], 110, 'PRD-003 untouched');
  const mrpErr = res.results.find((r) => r.productId === 'PRD-003');
  assert(Boolean(mrpErr && !mrpErr.ok && mrpErr.error?.includes('MRP')), 'PRD-003 error mentions MRP');
});

// 17. Read-back verification detects altered protected column
runTest(17, 'verifyPriceBatchReadback verifies prices AND detects any altered protected column', () => {
  const pre: SheetPricingSnapshot = {
    Product_ID: 'PRD-001', Product_Name: 'Brake Pad A', SKU: 'BP-1', Category: 'Brakes',
    MRP: 150, Retail_Price: 120, Mechanic_Price: 110, Purchase_Price: 100,
    Current_Stock: 12, Minimum_Stock: 2, Status: 'ACTIVE', Image_URL: 'https://example.com/1.jpg',
  };
  const preMap = new Map([[pre.Product_ID, pre]]);

  const cleanPost: SheetPricingSnapshot = { ...pre, Retail_Price: 125, Mechanic_Price: 115 };
  const okCheck = verifyPriceBatchReadback(
    [{ productId: 'PRD-001', sku: 'BP-1', productName: 'Brake Pad A', previousRetailPrice: 120, newRetailPrice: 125, previousMechanicPrice: 110, newMechanicPrice: 115 }],
    preMap,
    [cleanPost],
    new Map()
  );
  assertEqual(okCheck.verifiedUpdatedCount, 1, 'Clean read-back verified');
  assertEqual(okCheck.verifiedFailedCount, 0, 'Zero failures');

  const tamperedPost: SheetPricingSnapshot = { ...pre, Retail_Price: 125, Mechanic_Price: 115, MRP: 155 };
  const badCheck = verifyPriceBatchReadback(
    [{ productId: 'PRD-001', sku: 'BP-1', productName: 'Brake Pad A', previousRetailPrice: 120, newRetailPrice: 125, previousMechanicPrice: 110, newMechanicPrice: 115 }],
    preMap,
    [tamperedPost],
    new Map()
  );
  assertEqual(badCheck.verifiedFailedCount, 1, 'Tampered MRP caught as FAILED');
  assertEqual(badCheck.results[0].otherColumnsPreserved, false, 'otherColumnsPreserved = false');
  assert(badCheck.results[0].message.includes('MRP'), 'Mentions MRP altered');
});

// 18. Rollback restores previous Retail_Price & Mechanic_Price without altering MRP/Purchase/Stock
runTest(18, 'Rollback via Code.gs restores ONLY previous Retail_Price & Mechanic_Price', () => {
  const { productsSheet, sandbox } = createCodeGsSandbox(baseGrid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  const applyRes = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: [{ productId: 'PRD-001', sku: 'DUP-SKU', retailPrice: 135, mechanicPrice: 125 }],
    enforceMrp: true,
    createDriveBackup: false,
  }) as { ok: boolean; backups: Array<{ productId: string; sku: string; previousRetailPrice: number; previousMechanicPrice: number }> };
  assertEqual(applyRes.ok, true, 'Initial apply ok');
  assertEqual(productsSheet.grid[1][5], 135, 'Retail changed to 135');
  assertEqual(productsSheet.grid[1][6], 125, 'Mechanic changed to 125');

  const rbRes = sandbox.handleUpdatePricesBatch(ownerToken, {
    items: applyRes.backups.map((b) => ({
      productId: b.productId,
      sku: b.sku,
      retailPrice: b.previousRetailPrice,
      mechanicPrice: b.previousMechanicPrice,
    })),
    enforceMrp: false,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number };
  assertEqual(rbRes.ok, true, 'Rollback ok');
  assertEqual(rbRes.updated, 1, '1 row restored');
  assertEqual(productsSheet.grid[1][5], 120, 'Retail restored to 120');
  assertEqual(productsSheet.grid[1][6], 110, 'Mechanic restored to 110');
  assertEqual(productsSheet.grid[1][4], 150, 'MRP unchanged');
  assertEqual(productsSheet.grid[1][7], 100, 'Purchase Price unchanged');
  assertEqual(productsSheet.grid[1][8], 12, 'Current Stock unchanged');
});

// 19. Non-Owner token denied on Code.gs handleUpdatePricesBatch
runTest(19, 'Non-Owner roles cannot invoke Code.gs handleUpdatePricesBatch', () => {
  const { sandbox } = createCodeGsSandbox(baseGrid);
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech', Role: 'MECHANIC' }) as string;
  let threw = false;
  try {
    sandbox.handleUpdatePricesBatch(mechToken, {
      items: [{ productId: 'PRD-001', retailPrice: 125, mechanicPrice: 115 }],
    });
  } catch {
    threw = true;
  }
  assert(threw, 'Mechanic token rejected by handleUpdatePricesBatch');
});

// 20. Portal price visibility (Customer, Mechanic, Owner)
runTest(20, 'Code.gs portal visibility strictly separates Customer, Mechanic, and Owner prices', () => {
  const { sandbox } = createCodeGsSandbox(baseGrid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech', Role: 'MECHANIC' }) as string;

  const cust = sandbox.handleCustomerProducts({ query: '' }) as { products: Array<Record<string, unknown>> };
  const mech = sandbox.handleMechanicProducts(mechToken, { query: '' }) as { products: Array<Record<string, unknown>> };
  const own = sandbox.handleOwnerProducts(ownerToken) as { products: Array<Record<string, unknown>> };

  assert(cust.products.length === 4 && cust.products.every((p) => !('mechanicPrice' in p) && !('Mechanic_Price' in p) && !('purchasePrice' in p) && !('Purchase_Price' in p)), 'Customer sees MRP + Retail ONLY');
  assert(mech.products.length === 4 && mech.products.every((p) => Number(p.mechanicPrice) > 0 && Number(p.retailPrice) > 0 && !('purchasePrice' in p) && !('Purchase_Price' in p)), 'Mechanic sees MRP + Retail + Mechanic ONLY');
  assert(own.products.length === 4 && own.products.every((p) => Number(p.Purchase_Price) > 0 && Number(p.Mechanic_Price) > 0 && Number(p.Retail_Price) > 0 && Number(p.MRP) > 0), 'Owner sees all prices');

  const valDup = validateProductPricing({
    productId: 'PRD-001', mrp: 150, purchasePrice: 100, retailPrice: 125, mechanicPrice: 115, duplicateSku: true,
  });
  assert(valDup.some((i) => i.code === 'DUPLICATE_SKU_WARNING' && i.severity === 'warning'), 'Duplicate SKU produces non-blocking warning');
});

// 21. normalizeSheetProductSnapshot recognizes snake_case fields and does NOT generate synthetic PRD-ROW-* IDs
runTest(21, 'normalizeSheetProductSnapshot parses snake_case keys and never generates synthetic PRD-ROW IDs', () => {
  const rawSnake = {
    product_id: 'PRD-1796378175588-16',
    product_name: '12APBTX25',
    sku: '12APBTX25',
    category: 'BATTERY',
    mrp: 1000,
    retail_price: 950,
    mechanic_price: 880,
    purchase_price: 750,
    current_stock: 4,
    minimum_stock: 1,
    status: 'ACTIVE',
    image_url: 'https://example.com/battery.jpg',
  };
  const snap = normalizeSheetProductSnapshot(rawSnake, 0);
  assert(snap !== null, 'Snapshot parsed');
  assertEqual(snap?.Product_ID, 'PRD-1796378175588-16', 'Product_ID parsed from product_id');
  assertEqual(snap?.Product_Name, '12APBTX25', 'Product_Name parsed from product_name');
  assertEqual(snap?.SKU, '12APBTX25', 'SKU parsed from sku');
  assertEqual(snap?.Category, 'BATTERY', 'Category parsed from category');
  assertEqual(snap?.MRP, 1000, 'MRP parsed from mrp');
  assertEqual(snap?.Retail_Price, 950, 'Retail_Price parsed from retail_price');
  assertEqual(snap?.Mechanic_Price, 880, 'Mechanic_Price parsed from mechanic_price');
  assertEqual(snap?.Purchase_Price, 750, 'Purchase_Price parsed from purchase_price');
  assertEqual(snap?.Current_Stock, 4, 'Current_Stock parsed from current_stock');
  assertEqual(snap?.Minimum_Stock, 1, 'Minimum_Stock parsed from minimum_stock');
  assertEqual(snap?.Status, 'ACTIVE', 'Status parsed from status');
  assertEqual(snap?.Image_URL, 'https://example.com/battery.jpg', 'Image_URL parsed from image_url');

  // Verify missing Product_ID never generates synthetic PRD-ROW-1
  const rawMissingPid = {
    product_name: 'Part Without ID',
    sku: 'SKU-NO-ID',
    mrp: 100,
  };
  const snapMissing = normalizeSheetProductSnapshot(rawMissingPid, 0);
  assert(snapMissing !== null, 'Snapshot parsed without pid');
  assertEqual(snapMissing?.Product_ID, '', 'Product_ID remains empty; never synthetic PRD-ROW-1');
});

// 22. isSyntheticProductId blocks PRD-ROW-* and ROW-* from updates
runTest(22, 'isSyntheticProductId flags synthetic IDs and validateProductPricing marks them as INVALID_PRODUCT_ID', () => {
  assertEqual(isSyntheticProductId('PRD-ROW-1'), true, 'PRD-ROW-1 is synthetic');
  assertEqual(isSyntheticProductId('PRD-ROW-447'), true, 'PRD-ROW-447 is synthetic');
  assertEqual(isSyntheticProductId('ROW-10'), true, 'ROW-10 is synthetic');
  assertEqual(isSyntheticProductId(''), true, 'Empty string is synthetic');
  assertEqual(isSyntheticProductId('PRD-1796378175588-16'), false, 'PRD-1796378175588-16 is real');
  assertEqual(isSyntheticProductId('ZOHO-3258100000001966258-878'), false, 'ZOHO ID is real');

  const valSynthetic = validateProductPricing({
    productId: 'PRD-ROW-447',
    mrp: 150,
    purchasePrice: 100,
    retailPrice: 125,
    mechanicPrice: 115,
  });
  assert(valSynthetic.some((i) => i.code === 'INVALID_PRODUCT_ID' && i.severity === 'error'), 'Synthetic ID produces INVALID_PRODUCT_ID error');
});

// 23. buildOldStockPreview blocks synthetic IDs and ZOHO products with missing MRP/Purchase Price
runTest(23, 'buildOldStockPreview marks synthetic IDs and incomplete ZOHO rows as ineligible', () => {
  const testProducts: PricingProductInput[] = [
    {
      Product_ID: 'PRD-REAL-1',
      Product_Name: 'Valid PRD Part',
      SKU: 'SKU-REAL-1',
      Brand: 'Amaron',
      MRP: 200,
      Purchase_Price: 120,
      Retail_Price: 150,
      Mechanic_Price: 138,
      Current_Stock: 5,
      Status: 'ACTIVE',
    },
    {
      Product_ID: 'PRD-ROW-447',
      Product_Name: 'Synthetic Part',
      SKU: 'SKU-SYN',
      MRP: 200,
      Purchase_Price: 120,
      Retail_Price: 150,
      Mechanic_Price: 138,
      Current_Stock: 2,
      Status: 'ACTIVE',
    },
    {
      Product_ID: 'ZOHO-3258100000001966258-878',
      Product_Name: 'Incomplete ZOHO Part',
      SKU: 'AMARAN-7283',
      MRP: 0,
      Purchase_Price: 0,
      Retail_Price: 0,
      Mechanic_Price: 0,
      Current_Stock: 0,
      Status: 'ACTIVE',
    },
  ];

  const preview = buildOldStockPreview(testProducts, DEFAULT_PRICING_SETTINGS);
  assertEqual(preview.summary.totalScanned, 3, '3 products scanned');
  assertEqual(preview.summary.invalidProductIdCount, 1, '1 synthetic Product_ID detected');
  assertEqual(preview.summary.missingMrpCount, 1, '1 missing MRP detected');
  assertEqual(preview.summary.missingPurchaseCount, 1, '1 missing Purchase Price detected');
  assertEqual(preview.summary.eligibleCount, 1, 'Only the 1 valid PRD part is eligible');

  const rowPrd = preview.rows.find((r) => r.productId === 'PRD-REAL-1');
  assert(rowPrd?.isEligible === true, 'PRD-REAL-1 is eligible');

  const rowSynthetic = preview.rows.find((r) => r.productId === 'PRD-ROW-447');
  assert(rowSynthetic?.isEligible === false, 'Synthetic PRD-ROW-447 is blocked');
  assertEqual(rowSynthetic?.statusLabel, 'INVALID_PRODUCT_ID', 'Synthetic statusLabel is INVALID_PRODUCT_ID');

  const rowZoho = preview.rows.find((r) => r.productId === 'ZOHO-3258100000001966258-878');
  assert(rowZoho?.isEligible === false, 'ZOHO part is blocked');
  assertEqual(rowZoho?.statusLabel, 'MISSING_PURCHASE_PRICE', 'ZOHO statusLabel is MISSING_PURCHASE_PRICE');
});

// 24. Category-wise pricing priority (Product > Category > Brand > Global) & Fixed Markup
runTest(24, 'Category-wise pricing priority and fixed markup calculation mode work correctly', () => {
  const settings: PricingSettingsConfig = {
    ...DEFAULT_PRICING_SETTINGS,
    defaultRetailMarginPct: 20,
    defaultMechanicMarginPct: 10,
    categoryMargins: [
      {
        category: 'Engine Oil',
        retailMarginPct: 30,
        mechanicMarginPct: 25,
        calculationMode: 'PERCENTAGE_MARGIN',
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
      {
        category: 'Battery',
        retailMarginPct: 50, // Fixed ₹50 markup
        mechanicMarginPct: 35, // Fixed ₹35 markup
        calculationMode: 'FIXED_MARKUP',
        enabled: true,
        updatedAt: new Date().toISOString(),
      },
      {
        category: 'Disabled Cat',
        retailMarginPct: 80,
        mechanicMarginPct: 70,
        calculationMode: 'PERCENTAGE_MARGIN',
        enabled: false,
        updatedAt: new Date().toISOString(),
      },
    ],
    brandMargins: [
      {
        brand: 'Castrol',
        retailMarginPct: 25,
        mechanicMarginPct: 15,
        updatedAt: new Date().toISOString(),
      },
    ],
    productMargins: [
      {
        productId: 'PRD-SPECIFIC',
        retailMarginPct: 40,
        mechanicMarginPct: 30,
        updatedAt: new Date().toISOString(),
      },
    ],
  };

  // 1. Category margin (Engine Oil) -> 30% retail, 25% mechanic
  const calcCat = calculateProductPricing({
    product: { Product_ID: 'PRD-OIL', Brand: 'Castrol', Category: 'Engine Oil', MRP: 500, Purchase_Price: 200 },
    settings,
  });
  assertEqual(calcCat.marginSource, 'CATEGORY', 'Category margin selected');
  assertEqual(calcCat.retailMarginPct, 30, 'Category retail margin 30%');
  assertEqual(calcCat.retailPrice, 260, 'Retail = 200 + 60 = 260');

  // 2. Fixed markup category (Battery) -> Purchase 1000 + 50 = 1050 retail, 1035 mechanic
  const calcFixed = calculateProductPricing({
    product: { Product_ID: 'PRD-BAT', Brand: 'Amaron', Category: 'Battery', MRP: 2000, Purchase_Price: 1000 },
    settings,
  });
  assertEqual(calcFixed.marginSource, 'CATEGORY', 'Battery category selected');
  assertEqual(calcFixed.retailPrice, 1050, 'Fixed markup retail = 1000 + 50 = 1050');
  assertEqual(calcFixed.mechanicPrice, 1035, 'Fixed markup mechanic = 1000 + 35 = 1035');

  // 3. Disabled category falls back to Brand margin (Castrol -> 25% / 15%)
  const calcDisabled = calculateProductPricing({
    product: { Product_ID: 'PRD-DIS', Brand: 'Castrol', Category: 'Disabled Cat', MRP: 500, Purchase_Price: 200 },
    settings,
  });
  assertEqual(calcDisabled.marginSource, 'BRAND', 'Falls back to brand margin');
  assertEqual(calcDisabled.retailMarginPct, 25, 'Brand retail margin 25%');

  // 4. Product override beats Category (PRD-SPECIFIC has Category Engine Oil but Product rule takes priority)
  const calcProd = calculateProductPricing({
    product: { Product_ID: 'PRD-SPECIFIC', Brand: 'Castrol', Category: 'Engine Oil', MRP: 500, Purchase_Price: 200 },
    settings,
  });
  assertEqual(calcProd.marginSource, 'PRODUCT', 'Product rule takes highest priority');
  assertEqual(calcProd.retailMarginPct, 40, 'Product retail margin 40%');
});

// 25. Round Off defaults to ₹0.00, disables auto-rounding, and preserves exact 2-decimal prices
runTest(25, 'Round Off defaults to NONE (₹0.00) and preserves exact decimal values unless explicitly configured', () => {
  const defaultCfg = normalizePricingSettings({
    defaultRetailMarginPct: 25.25,
    defaultMechanicMarginPct: 17.88,
  });
  assertEqual(defaultCfg.roundOffMode, 'NONE', 'Default roundOffMode is NONE');
  assertEqual(defaultCfg.currencyPrecision, 2, 'Default precision is 2 decimal places');

  const exactCalc = calculateProductPricing({
    product: { Product_ID: 'PRD-DEC-1', Brand: 'Generic', MRP: 300, Purchase_Price: 200 },
    settings: defaultCfg,
  });
  assertEqual(exactCalc.retailPrice, 250.5, 'Retail preserves exact 250.50');
  assertEqual(exactCalc.mechanicPrice, 235.76, 'Mechanic preserves exact 235.76');
  assertEqual(exactCalc.roundOff, 0, 'Round Off is ₹0.00 by default');
  assertEqual(exactCalc.retailRoundOff, 0, 'Retail roundOff is 0');
  assertEqual(exactCalc.mechanicRoundOff, 0, 'Mechanic roundOff is 0');
  assertEqual(exactCalc.isValidForSync, true, 'Within MRP 300');

  // buildOldStockPreview also returns roundOff: 0 on rows
  const preview = buildOldStockPreview(
    [
      {
        Product_ID: 'PRD-DEC-1',
        Product_Name: 'Decimal Part',
        SKU: 'DEC-1',
        MRP: 300,
        Purchase_Price: 200,
        Retail_Price: 240,
        Mechanic_Price: 230.25,
        Current_Stock: 5,
        Status: 'ACTIVE',
      },
    ],
    defaultCfg
  );
  assertEqual(preview.rows.length, 1, '1 row in preview');
  assertEqual(preview.rows[0].roundOff, 0, 'Preview row roundOff is 0.00');
  assertEqual(preview.rows[0].newRetailPrice, 250.5, 'Preview row newRetailPrice is 250.50');
  assertEqual(preview.rows[0].oldMechanicPrice, 230.25, 'Preview row oldMechanicPrice is 230.25');
  assertEqual(preview.rows[0].newMechanicPrice, 235.76, 'Preview row newMechanicPrice is 235.76');

  // Explicit NEAREST_5 round-off computes non-zero roundOff delta & respects MRP enforcement
  const roundedCfg = normalizePricingSettings({
    defaultRetailMarginPct: 25.25,
    defaultMechanicMarginPct: 17.88,
    roundOffMode: 'NEAREST_5',
  });
  const roundedCalc = calculateProductPricing({
    product: { Product_ID: 'PRD-DEC-2', Brand: 'Generic', MRP: 300, Purchase_Price: 200 },
    settings: roundedCfg,
  });
  assertEqual(roundedCalc.retailPrice, 250, 'Nearest ₹5 rounds 250.50 to 250.00');
  assertEqual(roundedCalc.roundOff, -0.5, 'Retail roundOff delta is -0.50');

  // If nearest ₹10 rounds above MRP (e.g. 246 -> 250 > MRP 248), MRP protection blocks it
  const mrpBlockedCfg = normalizePricingSettings({
    defaultRetailMarginPct: 23,
    defaultMechanicMarginPct: 15,
    roundOffMode: 'NEAREST_10',
  });
  const mrpBlocked = calculateProductPricing({
    product: { Product_ID: 'PRD-DEC-3', Brand: 'Generic', MRP: 248, Purchase_Price: 200 },
    settings: mrpBlockedCfg,
  });
  assertEqual(mrpBlocked.retailPrice, 250, 'Nearest ₹10 rounds 246 to 250');
  assertEqual(mrpBlocked.isValidForSync, false, 'Blocked because 250 > MRP 248');
  assert(mrpBlocked.issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP'), 'Flags RETAIL_EXCEEDS_MRP');
});

console.log('\nAll 25 Automatic Pricing & Google Sheets Sync tests passed!');
