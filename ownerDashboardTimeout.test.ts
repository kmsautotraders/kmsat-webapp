import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  isAppsScriptTimeoutError,
  paginateOwnerProducts,
  shouldFallbackToPublicAppsScriptProducts,
  type OwnerProductLike,
} from './ownerDashboardHelpers.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n  Expected: ${String(expected)}\n  Actual:   ${String(actual)}`);
  }
}

type CellValue = string | number | boolean;

class SpyRange {
  private grid: CellValue[][];
  private startRow: number;
  private startCol: number;
  private numRows: number;
  private numCols: number;
  private onRead: () => void;
  private onWrite: () => void;

  constructor(
    grid: CellValue[][],
    row: number,
    col: number,
    numRows: number,
    numCols: number,
    onRead: () => void,
    onWrite: () => void
  ) {
    this.grid = grid;
    this.startRow = row;
    this.startCol = col;
    this.numRows = numRows;
    this.numCols = numCols;
    this.onRead = onRead;
    this.onWrite = onWrite;
  }

  getValues(): CellValue[][] {
    this.onRead();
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
    this.onWrite();
    for (let r = 0; r < values.length; r++) {
      const targetRowIdx = this.startRow - 1 + r;
      while (this.grid.length <= targetRowIdx) {
        this.grid.push([]);
      }
      for (let c = 0; c < values[r].length; c++) {
        this.grid[targetRowIdx][this.startCol - 1 + c] = values[r][c];
      }
    }
    return this;
  }

  setValue(value: CellValue): this {
    return this.setValues([[value]]);
  }

  setBackground(): this {
    return this;
  }

  setFontColor(): this {
    return this;
  }

  setFontWeight(): this {
    return this;
  }
}

class SpySheet {
  private name: string;
  public grid: CellValue[][];
  public reads = 0;
  public writes = 0;

  constructor(name: string, initialGrid: CellValue[][] = []) {
    this.name = name;
    this.grid = initialGrid.map((r) => r.slice());
  }

  getName(): string {
    return this.name;
  }

  getLastRow(): number {
    return this.grid.length;
  }

  getLastColumn(): number {
    return this.grid[0] ? this.grid[0].length : 0;
  }

  getDataRange(): SpyRange {
    return new SpyRange(
      this.grid,
      1,
      1,
      Math.max(1, this.getLastRow()),
      Math.max(1, this.getLastColumn()),
      () => {
        this.reads += 1;
      },
      () => {
        this.writes += 1;
      }
    );
  }

  getRange(row: number, col: number, numRows = 1, numCols = 1): SpyRange {
    return new SpyRange(
      this.grid,
      row,
      col,
      numRows,
      numCols,
      () => {
        this.reads += 1;
      },
      () => {
        this.writes += 1;
      }
    );
  }

  appendRow(row: CellValue[]): void {
    this.writes += 1;
    this.grid.push(row.slice());
  }

  setFrozenRows(): void {}
}

class SpySpreadsheet {
  public sheets = new Map<string, SpySheet>();
  public openCount = 0;

  setSheet(s: SpySheet): void {
    this.sheets.set(s.getName(), s);
  }

  getSheetByName(name: string): SpySheet | null {
    return this.sheets.get(name) || null;
  }

  insertSheet(name: string): SpySheet {
    const s = new SpySheet(name);
    this.sheets.set(name, s);
    return s;
  }
}

function gasHashPassword(password: string, salt: string): string {
  let digest = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('base64');
}

function createGasSandbox() {
  const ss = new SpySpreadsheet();
  const productHeader = [
    'Product_ID',
    'Product_Name',
    'SKU',
    'Category',
    'MRP',
    'Retail_Price',
    'Mechanic_Price',
    'Purchase_Price',
    'Current_Stock',
    'Minimum_Stock',
    'Status',
    'Image_URL',
  ];
  const productRows: CellValue[][] = [productHeader];
  for (let i = 1; i <= 448; i++) {
    const sku = `SKB${String(i).padStart(4, '0')}`;
    const stock = i <= 15 ? 2 : 12;
    productRows.push([
      `PRD-${i}`,
      `Spare Part ${i}`,
      sku,
      i % 2 === 0 ? 'Brakes' : 'Engine',
      200 + i,
      180 + i,
      155 + i,
      110 + i,
      stock,
      5,
      'ACTIVE',
      `https://cdn.example.com/parts/${sku}.jpg`,
    ]);
  }
  ss.setSheet(new SpySheet('PRODUCTS', productRows));

  const salt = 'test-salt-1234';
  const hash = gasHashPassword('owner1234', salt);
  ss.setSheet(
    new SpySheet('USERS', [
      ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
      ['USR-1', 'owner', 'KMS Owner', '9876543210', 'OWNER', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
      ['USR-2', 'mech1', 'Raju Mech', '9876500001', 'MECHANIC', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
    ])
  );

  const todayIso = new Date().toISOString();
  ss.setSheet(
    new SpySheet('SALES', [
      ['Sale_ID', 'Date', 'Invoice_No', 'Buyer_Type', 'Buyer_Name', 'Buyer_User_ID', 'Subtotal', 'Total_Amount', 'Points_Earned', 'Payment_Mode', 'Entered_By'],
      ['SAL-1', todayIso, 'INV-1001', 'CUSTOMER', 'Walk-in', '', 450, 450, 4, 'CASH', 'owner'],
    ])
  );
  ss.setSheet(
    new SpySheet('PURCHASES', [
      ['Purchase_ID', 'Date', 'Supplier_Name', 'Invoice_No', 'Product_ID', 'Product_Name', 'SKU', 'Quantity', 'Purchase_Price', 'Total_Amount', 'Notes', 'Entered_By'],
      ['PUR-1', todayIso, 'Vendor A', 'PINV-1', 'PRD-1', 'Spare Part 1', 'SKB0001', 10, 111, 1110, '', 'owner'],
    ])
  );
  ss.setSheet(
    new SpySheet('STOCK_MOVEMENTS', [
      ['Movement_ID', 'Date', 'Product_ID', 'Product_Name', 'SKU', 'Movement_Type', 'Reference_ID', 'Qty_Change', 'Stock_Before', 'Stock_After', 'Notes', 'Performed_By'],
    ])
  );

  const props = new Map<string, string>([['TOKEN_SECRET', 'unit-test-secret']]);
  const cacheStore = new Map<string, string>();
  let openCalls = 0;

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
      getActiveSpreadsheet: () => {
        openCalls += 1;
        return ss;
      },
      flush: () => {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cacheStore.get(k) ?? null,
        put: (k: string, v: string) => {
          cacheStore.set(k, v);
        },
        putAll: (map: Record<string, string>) => {
          for (const [k, v] of Object.entries(map)) cacheStore.set(k, v);
        },
        getAll: (keys: string[]) => {
          const res: Record<string, string> = {};
          for (const k of keys) {
            const v = cacheStore.get(k);
            if (v !== undefined) res[k] = v;
          }
          return res;
        },
        remove: (k: string) => {
          cacheStore.delete(k);
        },
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) || null,
        setProperty: (k: string, v: string) => props.set(k, v),
      }),
    },
    LockService: {
      getScriptLock: () => ({
        waitLock: () => {},
        releaseLock: () => {},
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt: string) => ({
        _content: txt,
        setMimeType() {
          return this;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg: string, input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return Array.from(crypto.createHash('sha256').update(buf).digest()).map((b) =>
          b > 127 ? b - 256 : b
        );
      },
      computeHmacSha256Signature: (msg: string, secret: string) => {
        const sig = crypto.createHmac('sha256', secret).update(msg, 'utf8').digest();
        return Array.from(sig).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Encode: (bytes: number[]) => Buffer.from(bytes.map((b) => b & 0xff)).toString('base64'),
      base64EncodeWebSafe: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64url');
      },
      base64DecodeWebSafe: (input: string) => Array.from(Buffer.from(input, 'base64url')),
      newBlob: (bytes: number[]) => ({
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      }),
    },
  };

  vm.createContext(sandbox);
  const code = fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8');
  vm.runInContext(code, sandbox);

  const post = (payload: Record<string, unknown>) => {
    const out = (sandbox.doPost as (e: unknown) => { _content: string })({
      postData: { contents: JSON.stringify(payload) },
    });
    return JSON.parse(out._content);
  };

  return {
    ss,
    post,
    getOpenCount: () => openCalls,
    resetOpenCount: () => {
      openCalls = 0;
    },
  };
}

function runAppsScriptOwnerTimeoutTests(): void {
  const { ss, post, getOpenCount, resetOpenCount } = createGasSandbox();
  const productsSheet = ss.getSheetByName('PRODUCTS')!;
  const usersSheet = ss.getSheetByName('USERS')!;

  // 1. Owner login MUST NOT read PRODUCTS, SALES, or PURCHASES
  resetOpenCount();
  const loginResp = post({
    action: 'login',
    username: 'owner',
    password: 'owner1234',
    expectedRole: 'OWNER',
  });
  assertEqual(loginResp.ok, true, 'Owner login should succeed');
  assert(Boolean(loginResp.token), 'Owner login must return HMAC token');
  assertEqual(productsSheet.reads, 0, 'Owner login must NEVER read PRODUCTS sheet');
  assertEqual(usersSheet.reads, 1, 'Owner login should batch-read USERS sheet exactly once');
  assert(getOpenCount() <= 1, 'Owner login must open spreadsheet at most once');

  const ownerToken = String(loginResp.token);

  // 2. Owner Dashboard summaryOnly=true skips serializing lowStockProducts & images while preserving exact summary
  productsSheet.reads = 0;
  resetOpenCount();
  const dashSummaryResp = post({
    action: 'getOwnerDashboard',
    token: ownerToken,
    summaryOnly: true,
  });
  assertEqual(dashSummaryResp.ok, true, 'Owner dashboard summaryOnly should succeed');
  assertEqual(dashSummaryResp.summary.totalProducts, 448, 'Dashboard preserves all 448 products');
  assertEqual(dashSummaryResp.summary.lowStockCount, 15, 'Dashboard reports exact 15 low stock items');
  assertEqual(dashSummaryResp.summary.dailySales, 450, 'Dashboard reports daily sales');
  assertEqual(dashSummaryResp.lowStockProducts.length, 0, 'summaryOnly omits lowStockProducts array');
  assertEqual(productsSheet.reads, 1, 'Products read happens in a single batch getValues()');
  assertEqual(getOpenCount(), 1, 'Spreadsheet opened once for dashboard');

  // 3. Owner Dashboard omitImages=true returns lowStockProducts with Purchase/Mechanic/Retail/Stock and empty images
  const dashOmitImagesResp = post({
    action: 'getOwnerDashboard',
    token: ownerToken,
    omitImages: true,
  });
  assertEqual(dashOmitImagesResp.ok, true, 'Owner dashboard omitImages should succeed');
  assertEqual(dashOmitImagesResp.lowStockProducts.length, 15, 'Low stock products count matches');
  assertEqual(dashOmitImagesResp.lowStockProducts[0].Image_URL, '', 'Low stock omits Image_URL when requested');
  assert(dashOmitImagesResp.lowStockProducts[0].Purchase_Price > 0, 'Purchase Price preserved on dashboard');
  assert(dashOmitImagesResp.lowStockProducts[0].Mechanic_Price > 0, 'Mechanic Price preserved on dashboard');

  // 4. Paginated getOwnerProducts serves 50 items cleanly + reads from CacheService on page 2 (0 sheet reads!)
  productsSheet.reads = 0;
  const page2Resp = post({
    action: 'getOwnerProducts',
    token: ownerToken,
    page: 2,
    limit: 50,
  });
  assertEqual(page2Resp.ok, true, 'Paginated getOwnerProducts should succeed');
  assertEqual(page2Resp.total, 448, 'Total count remains 448');
  assertEqual(page2Resp.products.length, 50, 'Page 2 returns 50 products');
  assertEqual(page2Resp.pagination.page, 2, 'Pagination page number is 2');
  assertEqual(page2Resp.pagination.totalPages, 9, 'Total pages is 9 for 448/50');
  assertEqual(productsSheet.reads, 0, 'Second read hits CacheService with 0 extra sheet RPCs');

  const firstItem = page2Resp.products[0];
  assertEqual(firstItem.SKU, 'SKB0051', 'Page 2 starts at product 51');
  assertEqual(firstItem.Purchase_Price, 161, 'Purchase Price intact');
  assertEqual(firstItem.Mechanic_Price, 206, 'Mechanic Price intact');
  assertEqual(firstItem.Retail_Price, 231, 'Retail Price intact');
  assertEqual(firstItem.MRP, 251, 'MRP intact');
  assertEqual(firstItem.Current_Stock, 12, 'Current Stock intact');
  assertEqual(firstItem.Image_URL, 'https://cdn.example.com/parts/SKB0051.jpg', 'Image URL preserved');

  // 5. Editing a product saves Purchase Price & Mechanic Price and invalidates cache
  const editResp = post({
    action: 'saveProduct',
    token: ownerToken,
    product: {
      Product_ID: 'PRD-51',
      Product_Name: 'Spare Part 51',
      SKU: 'SKB0051',
      Category: 'Engine',
      MRP: 251,
      Retail_Price: 235,
      Mechanic_Price: 210,
      Purchase_Price: 165,
      Current_Stock: 18,
      Minimum_Stock: 5,
      Status: 'ACTIVE',
      Image_URL: 'https://cdn.example.com/parts/SKB0051.jpg',
    },
  });
  assertEqual(editResp.ok, true, 'Owner edit saveProduct should succeed');
  const page2AfterEdit = post({
    action: 'getOwnerProducts',
    token: ownerToken,
    page: 2,
    limit: 50,
  });
  assertEqual(page2AfterEdit.products[0].Purchase_Price, 165, 'Updated Purchase Price reflected after cache invalidation');
  assertEqual(page2AfterEdit.products[0].Mechanic_Price, 210, 'Updated Mechanic Price reflected after cache invalidation');
  assertEqual(page2AfterEdit.products[0].Current_Stock, 18, 'Updated Current Stock reflected');
  assertEqual(page2AfterEdit.total, 448, 'All 448 products preserved');
  console.log('PASS: Apps Script Owner Login, Dashboard summaryOnly/omitImages, Cache, Pagination & Edit verified');
}

function runBackendHelperTests(): void {
  const sample: OwnerProductLike[] = Array.from({ length: 120 }, (_, i) => ({
    Product_ID: `PRD-${i + 1}`,
    Product_Name: `Brake Pad ${i + 1}`,
    SKU: `SKB${String(i + 1).padStart(4, '0')}`,
    Category: i % 3 === 0 ? 'Brakes' : 'Engine',
    MRP: 200 + i,
    Retail_Price: 180 + i,
    Mechanic_Price: 160 + i,
    Purchase_Price: 120 + i,
    Current_Stock: 10,
    Minimum_Stock: 5,
    Status: 'ACTIVE',
    Image_URL: i % 2 === 0 ? `https://img.example.com/${i + 1}.jpg` : '',
  }));

  // Pagination test
  const paged = paginateOwnerProducts(sample, { page: 2, limit: 25 });
  assertEqual(paged.products.length, 25, 'Page 2 returns 25 items');
  assertEqual(paged.products[0].Product_ID, 'PRD-26', 'Page 2 starts at PRD-26');
  assertEqual(paged.pagination?.total, 120, 'Total filtered count is 120');
  assertEqual(paged.pagination?.totalPages, 5, 'Total pages is 5');
  assertEqual(paged.pagination?.hasMore, true, 'hasMore is true on page 2');
  assertEqual(paged.counts.withPhoto, 60, 'Exact photo count');
  assertEqual(paged.counts.missingPhoto, 60, 'Exact missing photo count');

  // omitImages option
  const noImgs = paginateOwnerProducts(sample, { page: 1, limit: 10, omitImages: true });
  assertEqual(noImgs.products[0].Image_URL, '', 'omitImages clears Image_URL cleanly when requested');
  assertEqual(noImgs.products[0].Purchase_Price, 120, 'omitImages keeps Purchase_Price');
  assertEqual(noImgs.products[0].Mechanic_Price, 160, 'omitImages keeps Mechanic_Price');

  // Timeout vs fallback classification (never stack 25s + 20s = 45s timeout)
  assertEqual(
    isAppsScriptTimeoutError(new Error('Google Apps Script request timed out after 15 seconds.')),
    true,
    'Detects timeout errors cleanly'
  );
  assertEqual(
    shouldFallbackToPublicAppsScriptProducts({
      hasOwnerToken: true,
      ownerAuthError: 'Google Apps Script request timed out after 15 seconds.',
      timedOut: true,
    }),
    false,
    'Must NOT fall back to a second 20s Apps Script call when getOwnerProducts timed out'
  );
  assertEqual(
    shouldFallbackToPublicAppsScriptProducts({
      hasOwnerToken: false,
      ownerAuthError: 'Google Sheets Owner session is not active on this server.',
      timedOut: false,
    }),
    false,
    'Must NOT silently fall back to public feed when Owner token is missing'
  );
  assertEqual(
    shouldFallbackToPublicAppsScriptProducts({
      hasOwnerToken: true,
      ownerAuthError: 'Invalid session token.',
      timedOut: false,
    }),
    false,
    'Must NOT silently fall back to public feed when Owner token is invalid or expired'
  );
  assertEqual(
    shouldFallbackToPublicAppsScriptProducts({
      hasOwnerToken: true,
      ownerAuthError: 'Apps Script returned "Invalid action".',
      timedOut: false,
    }),
    true,
    'Allows fallback only when authenticated getOwnerProducts action is unsupported'
  );
  console.log('PASS: Backend pagination, omitImages, and non-stacking timeout guard verified');
}

function runFrontendAndAndroidStructuralTests(): void {
  const ownerViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OwnerView.tsx'), 'utf8');
  assert(
    ownerViewSrc.includes("fetchJson('/api/owner/dashboard?omitImages=1')"),
    'OwnerView initial dashboard load uses lightweight dashboard?omitImages=1'
  );
  assert(
    ownerViewSrc.includes('dashboardInflightRef') && ownerViewSrc.includes('productsInflightRef'),
    'OwnerView prevents duplicate concurrent dashboard/product requests'
  );
  assert(
    ownerViewSrc.includes('paginatedProducts.map'),
    'OwnerView renders paginated product slice instead of full catalog DOM at once'
  );
  assert(
    !ownerViewSrc.includes('Zoho Books Product Sync Error'),
    'OwnerView does not block Overview or conflate Zoho diagnostics as a product sync blocker'
  );

  const appSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  assert(
    appSrc.includes('lastVerifiedOwnerKeyRef') && appSrc.includes('inflightVerifyOwnerRef'),
    'App.tsx deduplicates verify-owner requests across login, session restore, and effect re-runs'
  );

  const androidDashboardSrc = fs.readFileSync(
    path.resolve(
      process.cwd(),
      'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/OwnerDashboardScreen.kt'
    ),
    'utf8'
  );
  assert(
    androidDashboardSrc.includes('LaunchedEffect(Unit) { loadDashboardSummary() }'),
    'Android OwnerDashboardScreen loads summary first instead of blocking on getOwnerProducts()'
  );
  assert(
    androidDashboardSrc.includes('pagedProducts') && androidDashboardSrc.includes('p.mechanicPrice'),
    'Android OwnerDashboardScreen paginates products while preserving Mechanic/Purchase prices'
  );

  console.log('PASS: Frontend (Web + Android) decoupled load, request deduplication, and pagination verified');
}

runAppsScriptOwnerTimeoutTests();
runBackendHelperTests();
runFrontendAndAndroidStructuralTests();
console.log('All Owner Login / Dashboard timeout tests passed!');
