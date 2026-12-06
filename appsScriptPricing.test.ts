import fs from 'fs';
import path from 'path';
import vm from 'vm';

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

class MockRange {
  private grid: CellValue[][];
  private startRow: number;
  private startCol: number;
  private numRows: number;
  private numCols: number;

  constructor(grid: CellValue[][], row: number, col: number, numRows = 1, numCols = 1) {
    this.grid = grid;
    this.startRow = row;
    this.startCol = col;
    this.numRows = numRows;
    this.numCols = numCols;
  }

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

class MockSheet {
  private name: string;
  public grid: CellValue[][];

  constructor(name: string, initialGrid: CellValue[][] = []) {
    this.name = name;
    this.grid = initialGrid.map((row) => row.slice());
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

  getDataRange(): MockRange {
    return new MockRange(this.grid, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn()));
  }

  getRange(row: number, col: number, numRows = 1, numCols = 1): MockRange {
    return new MockRange(this.grid, row, col, numRows, numCols);
  }

  appendRow(row: CellValue[]): void {
    this.grid.push(row.slice());
  }

  clearContents(): void {
    this.grid = [];
  }

  setFrozenRows(): void {}
}

class MockSpreadsheet {
  private sheets = new Map<string, MockSheet>();

  setSheet(sheet: MockSheet): void {
    this.sheets.set(sheet.getName(), sheet);
  }

  getSheetByName(name: string): MockSheet | null {
    return this.sheets.get(name) || null;
  }

  insertSheet(name: string): MockSheet {
    const s = new MockSheet(name);
    this.sheets.set(name, s);
    return s;
  }
}

function createCodeGsSandbox(productsGrid: CellValue[][]) {
  const ss = new MockSpreadsheet();
  ss.setSheet(new MockSheet('PRODUCTS', productsGrid));
  ss.setSheet(new MockSheet('STOCK_MOVEMENTS', [[
    'Movement_ID', 'Date', 'Product_ID', 'Product_Name', 'SKU',
    'Movement_Type', 'Reference_ID', 'Qty_Change', 'Stock_Before',
    'Stock_After', 'Notes', 'Performed_By',
  ]]));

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
        getContent() {
          return this._content;
        },
      }),
    },
    Utilities: {
      getUuid: () => 'uuid-1234',
      base64EncodeWebSafe: (input: string | Buffer) =>
        Buffer.from(input).toString('base64url'),
      base64DecodeWebSafe: (b64: string) => Buffer.from(b64, 'base64url'),
      computeHmacSha256Signature: (data: string, secret: string) => {
        // Deterministic test HMAC digest bytes
        const combined = `${secret}:${data}`;
        return Buffer.from(combined.slice(0, 32));
      },
      newBlob: (buf: Buffer) => ({
        getDataAsString: () => buf.toString('utf8'),
      }),
    },
  };

  vm.createContext(sandbox);
  const codeGsPath = path.resolve(process.cwd(), 'google-apps-script/Code.gs');
  const code = fs.readFileSync(codeGsPath, 'utf8');
  vm.runInContext(code, sandbox);

  return {
    ss,
    sandbox: sandbox as Record<string, (...args: unknown[]) => unknown>,
  };
}

function buildReordered448ProductsGrid(): CellValue[][] {
  // Deliberately reorder columns AND use space-separated header names like real Sheets edits
  const headers: CellValue[] = [
    'SKU',
    'Purchase Price',
    'Product_Name',
    'Mechanic Price',
    'Current_Stock',
    'Retail Price',
    'Product_ID',
    'MRP',
    'Category',
    'Minimum_Stock',
    'Status',
    'Image_URL',
  ];
  const rows: CellValue[][] = [headers];
  for (let i = 1; i <= 448; i++) {
    const sku = `KMS-SKU-${String(i).padStart(4, '0')}`;
    const pid = `PRD-${String(i).padStart(4, '0')}`;
    const pur = 100 + i;
    const mech = 125 + i;
    const ret = 155 + i;
    const mrp = 180 + i;
    rows.push([
      sku,
      i === 1 ? `₹ ${pur}.00` : pur,
      `Spare Part ${i}`,
      mech,
      10 + (i % 5),
      ret,
      pid,
      mrp,
      i % 2 === 0 ? 'Engine' : 'Brake',
      3,
      'ACTIVE',
      `https://example.com/parts/${i}.jpg`,
    ]);
  }
  return rows;
}

function runTest(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

runTest('Header-name mapping reads all 448 products regardless of column order or spaces', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const ownerToken = sandbox.signToken({
    User_ID: 'USR-OWN',
    Username: 'owner',
    Role: 'OWNER',
  }) as string;

  const resp = sandbox.handleOwnerProducts(ownerToken) as {
    ok: boolean;
    total: number;
    products: Array<Record<string, unknown>>;
  };

  assertEqual(resp.ok, true, 'Owner GET products ok');
  assertEqual(resp.total, 448, 'Preserves all 448 products');
  assertEqual(resp.products.length, 448, 'Products array has 448 items');

  const p1 = resp.products[0];
  assertEqual(p1.Product_ID, 'PRD-0001', 'Reads Product_ID from column 7');
  assertEqual(p1.SKU, 'KMS-SKU-0001', 'Reads SKU from column 1');
  assertEqual(p1.Purchase_Price, 101, 'Parses currency-formatted Purchase Price');
  assertEqual(p1.purchasePrice, 101, 'Includes camelCase purchasePrice');
  assertEqual(p1.Mechanic_Price, 126, 'Reads Mechanic Price');
  assertEqual(p1.mechanicPrice, 126, 'Includes camelCase mechanicPrice');
  assertEqual(p1.Retail_Price, 156, 'Reads Retail Price');
  assertEqual(p1.retailPrice, 156, 'Includes camelCase retailPrice');
  assertEqual(p1.MRP, 181, 'Reads MRP');
  assertEqual(p1.mrp, 181, 'Includes camelCase mrp');
});

runTest('doGet action=products with Owner token exposes owner prices; public omits Purchase and Mechanic prices', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const ownerToken = sandbox.signToken({
    User_ID: 'USR-OWN',
    Username: 'owner',
    Role: 'OWNER',
  }) as string;

  const ownerOut = sandbox.doGet({
    parameter: { page: 'api', action: 'products', token: ownerToken },
  }) as { getContent(): string };
  const ownerJson = JSON.parse(ownerOut.getContent()) as {
    ok: boolean;
    products: Array<Record<string, unknown>>;
  };
  assertEqual(ownerJson.ok, true, 'Authenticated GET products ok');
  assertEqual(ownerJson.products.length, 448, 'Owner GET products returns all 448');
  assertEqual(ownerJson.products[5].purchasePrice, 106, 'Owner GET includes purchasePrice');
  assertEqual(ownerJson.products[5].mechanicPrice, 131, 'Owner GET includes mechanicPrice');
  assertEqual(ownerJson.products[5].retailPrice, 161, 'Owner GET includes retailPrice');
  assertEqual(ownerJson.products[5].mrp, 186, 'Owner GET includes mrp');

  const publicOut = sandbox.doGet({
    parameter: { page: 'api', action: 'products' },
  }) as { getContent(): string };
  const publicJson = JSON.parse(publicOut.getContent()) as {
    ok: boolean;
    products: Array<Record<string, unknown>>;
  };
  assertEqual(publicJson.ok, true, 'Public GET products ok');
  assertEqual(publicJson.products.length, 448, 'Public active products count');
  for (const prod of publicJson.products) {
    assert(!('Purchase_Price' in prod) && !('purchasePrice' in prod), 'Public API MUST NOT expose Purchase Price');
    assert(!('Mechanic_Price' in prod) && !('mechanicPrice' in prod), 'Public API MUST NOT expose Mechanic Price');
    assert(typeof prod.retailPrice === 'number' && prod.retailPrice > 0, 'Public API includes retailPrice');
    assert(typeof prod.mrp === 'number' && prod.mrp > 0, 'Public API includes mrp');
  }
});

runTest('Mechanic endpoint exposes Mechanic Price and MRP, and NEVER exposes Purchase Price', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const mechToken = sandbox.signToken({
    User_ID: 'USR-MECH',
    Username: 'mech1',
    Role: 'MECHANIC',
  }) as string;

  const mechResp = sandbox.handleMechanicProducts(mechToken, { query: '' }) as {
    ok: boolean;
    products: Array<Record<string, unknown>>;
  };
  assertEqual(mechResp.ok, true, 'Mechanic endpoint ok');
  assertEqual(mechResp.products.length, 448, 'All 448 active mechanic items');
  assertEqual(mechResp.products[0].mechanicPrice, 126, 'Mechanic price matches sheet');
  assertEqual(mechResp.products[0].mrp, 181, 'MRP matches sheet');
  for (const prod of mechResp.products) {
    assert(!('Purchase_Price' in prod) && !('purchasePrice' in prod), 'Mechanic API MUST NOT expose Purchase Price');
  }
});

runTest('Customer endpoint exposes Retail Price and MRP, and NEVER exposes Purchase or Mechanic prices', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const custResp = sandbox.handleCustomerProducts({ query: '' }) as {
    ok: boolean;
    products: Array<Record<string, unknown>>;
  };
  assertEqual(custResp.ok, true, 'Customer endpoint ok');
  assertEqual(custResp.products.length, 448, 'All 448 active customer items');
  assertEqual(custResp.products[0].retailPrice, 156, 'Retail price matches sheet');
  assertEqual(custResp.products[0].mrp, 181, 'MRP matches sheet');
  for (const prod of custResp.products) {
    assert(!('Purchase_Price' in prod) && !('purchasePrice' in prod), 'Customer API MUST NOT expose Purchase Price');
    assert(!('Mechanic_Price' in prod) && !('mechanicPrice' in prod), 'Customer API MUST NOT expose Mechanic Price');
  }
});

runTest('UPDATE PRODUCT saves edited Purchase Price and Mechanic Price back to exact reordered columns without corrupting unrelated fields', () => {
  const { ss, sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const ownerToken = sandbox.signToken({
    User_ID: 'USR-OWN',
    Username: 'owner',
    Role: 'OWNER',
  }) as string;

  const saveResp = sandbox.handleSaveProduct(ownerToken, {
    product: {
      Product_ID: 'PRD-0010',
      Product_Name: 'Spare Part 10',
      SKU: 'KMS-SKU-0010',
      Category: 'Engine',
      Purchase_Price: 199.5,
      Mechanic_Price: 239.25,
      Retail_Price: 165,
      MRP: 190,
      Current_Stock: 10,
      Minimum_Stock: 3,
      Image_URL: 'https://example.com/parts/10.jpg',
    },
  }) as {
    ok: boolean;
    action: string;
    product: Record<string, unknown>;
  };

  assertEqual(saveResp.ok, true, 'Update product succeeds');
  assertEqual(saveResp.action, 'updated', 'Updated existing row');
  assertEqual(saveResp.product.Purchase_Price, 199.5, 'Response has updated Purchase_Price');
  assertEqual(saveResp.product.purchasePrice, 199.5, 'Response has updated purchasePrice');
  assertEqual(saveResp.product.Mechanic_Price, 239.25, 'Response has updated Mechanic_Price');
  assertEqual(saveResp.product.mechanicPrice, 239.25, 'Response has updated mechanicPrice');

  const sheet = ss.getSheetByName('PRODUCTS')!;
  assertEqual(sheet.getLastRow(), 449, 'Total rows preserved (1 header + 448 products)');
  // Row 11 in 1-based sheet is PRD-0010 (index 10)
  const rawRow = sheet.grid[10];
  assertEqual(rawRow[1], 199.5, 'Column 2 ("Purchase Price") updated to 199.5');
  assertEqual(rawRow[3], 239.25, 'Column 4 ("Mechanic Price") updated to 239.25');
  assertEqual(rawRow[0], 'KMS-SKU-0010', 'SKU preserved in column 1');
  assertEqual(rawRow[6], 'PRD-0010', 'Product_ID preserved in column 7');

  // Verify zero and blank price protection
  const zeroAttemptResp = sandbox.handleSaveProduct(ownerToken, {
    product: {
      productId: 'PRD-0010',
      productName: 'Spare Part 10',
      sku: 'KMS-SKU-0010',
      purchasePrice: 0,
      mechanicPrice: '',
      retailPrice: 0,
      mrp: null,
    },
  }) as {
    ok: boolean;
    product: Record<string, unknown>;
  };

  assertEqual(zeroAttemptResp.ok, true, 'Zero/blank price safeguard update completes cleanly');
  assertEqual(zeroAttemptResp.product.Purchase_Price, 199.5, 'Purchase_Price NOT overwritten with 0');
  assertEqual(zeroAttemptResp.product.Mechanic_Price, 239.25, 'Mechanic_Price NOT overwritten with blank');
  assertEqual(zeroAttemptResp.product.Retail_Price, 165, 'Retail_Price NOT overwritten with 0');
  assertEqual(zeroAttemptResp.product.MRP, 190, 'MRP NOT overwritten with null');
});

runTest('Android Models.kt includes Gson SerializedName alternates for pricing fields', () => {
  const modelsPath = path.resolve(
    process.cwd(),
    'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/Models.kt'
  );
  const modelsSrc = fs.readFileSync(modelsPath, 'utf8');
  assert(
    modelsSrc.includes('@SerializedName("Purchase_Price", alternate = ["purchasePrice", "purchase_price", "Purchase Price"])'),
    'OwnerProduct has Purchase_Price @SerializedName alternates'
  );
  assert(
    modelsSrc.includes('@SerializedName("Mechanic_Price", alternate = ["mechanicPrice", "mechanic_price", "Mechanic Price"])'),
    'OwnerProduct has Mechanic_Price @SerializedName alternates'
  );
  assert(
    modelsSrc.includes('@SerializedName("mechanicPrice", alternate = ["Mechanic_Price", "mechanic_price", "Mechanic Price"])'),
    'MechanicProduct has mechanicPrice @SerializedName alternates'
  );
});

runTest('SKB0366 and 10-product catalog verify Owner, Mechanic, and Customer role pricing boundaries', () => {
  const grid = buildReordered448ProductsGrid();
  // Inject SKB0366 with exact user-specified values in row 1 (index 1) in reordered column layout:
  // [SKU, Purchase Price, Product_Name, Mechanic Price, Current_Stock, Retail Price, Product_ID, MRP, Category, Minimum_Stock, Status, Image_URL]
  grid[1] = [
    'SKB0366',
    96,
    'BAJAJ CT-100 / PLTN Throttle Cable',
    157,
    4,
    161,
    'PRD-SKB0366',
    174,
    'ACCELATER CABLE',
    1,
    'ACTIVE',
    '',
  ];
  const { sandbox } = createCodeGsSandbox(grid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech1', Role: 'MECHANIC' }) as string;

  const ownerRes = sandbox.handleOwnerProducts(ownerToken) as { ok: boolean; products: Array<Record<string, unknown>> };
  const mechRes = sandbox.handleMechanicProducts(mechToken, { query: '' }) as { ok: boolean; products: Array<Record<string, unknown>> };
  const custRes = sandbox.handleCustomerProducts({ query: '' }) as { ok: boolean; products: Array<Record<string, unknown>> };

  const ownerSkb = ownerRes.products.find((p) => p.SKU === 'SKB0366')!;
  assertEqual(ownerSkb.MRP, 174, 'Owner SKB0366 MRP');
  assertEqual(ownerSkb.Purchase_Price, 96, 'Owner SKB0366 Purchase_Price');
  assertEqual(ownerSkb.Retail_Price, 161, 'Owner SKB0366 Retail_Price');
  assertEqual(ownerSkb.Mechanic_Price, 157, 'Owner SKB0366 Mechanic_Price');
  assertEqual(ownerSkb.Current_Stock, 4, 'Owner SKB0366 Current_Stock');

  const mechSkb = mechRes.products.find((p) => p.sku === 'SKB0366')!;
  assertEqual(mechSkb.mrp, 174, 'Mechanic SKB0366 mrp');
  assertEqual(mechSkb.mechanicPrice, 157, 'Mechanic SKB0366 mechanicPrice');
  assertEqual(mechSkb.currentStock, 4, 'Mechanic SKB0366 currentStock');
  assert(!('Purchase_Price' in mechSkb) && !('purchasePrice' in mechSkb), 'Mechanic SKB0366 excludes Purchase Price');

  const custSkb = custRes.products.find((p) => p.sku === 'SKB0366')!;
  assertEqual(custSkb.mrp, 174, 'Customer SKB0366 mrp');
  assertEqual(custSkb.retailPrice, 161, 'Customer SKB0366 retailPrice');
  assertEqual(custSkb.availableQty, 4, 'Customer SKB0366 availableQty');
  assert(!('Purchase_Price' in custSkb) && !('purchasePrice' in custSkb), 'Customer SKB0366 excludes Purchase Price');
  assert(!('Mechanic_Price' in custSkb) && !('mechanicPrice' in custSkb), 'Customer SKB0366 excludes Mechanic Price');

  // Verify 10 products across all 3 roles
  assert(ownerRes.products.slice(0, 10).every((p) => Number(p.Purchase_Price) > 0 && Number(p.Mechanic_Price) > 0 && Number(p.Retail_Price) > 0), 'First 10 Owner products expose all prices');
  assert(mechRes.products.slice(0, 10).every((p) => Number(p.mechanicPrice) > 0 && !('Purchase_Price' in p) && !('purchasePrice' in p)), 'First 10 Mechanic products expose mechanicPrice only');
  assert(custRes.products.slice(0, 10).every((p) => Number(p.retailPrice) > 0 && !('Purchase_Price' in p) && !('Mechanic_Price' in p)), 'First 10 Customer products expose retailPrice only');
});

runTest('Android HomeScreen includes OWNER LOGIN action', () => {
  const homePath = path.resolve(
    process.cwd(),
    'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/HomeScreen.kt'
  );
  const homeSrc = fs.readFileSync(homePath, 'utf8');
  assert(homeSrc.includes('title = "OWNER LOGIN"') && homeSrc.includes('onClick = onOwnerLoginClick'), 'HomeScreen exposes OWNER LOGIN button wired to onOwnerLoginClick');
});

console.log('All Apps Script & Android pricing model tests passed!');
