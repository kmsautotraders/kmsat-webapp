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

runTest('doPost products and updateProduct support role pricing, INR headers, and legacy Product_ID rows', () => {
  const grid: CellValue[][] = [
    ['SKU', 'Purchase Price (INR)', 'Product_ID', 'Mechanic Price (INR)', 'Retail Price (INR)', 'MRP (INR)', 'Current_Stock', 'Status'],
    ['SKB0366', 96, 'BAJAJ CT-100 / PLTN Throttle Cable', 157, 161, 174, 4, 'ACTIVE'],
  ];
  const { ss, sandbox } = createCodeGsSandbox(grid);
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech1', Role: 'MECHANIC' }) as string;

  const postOwnerOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'products', token: ownerToken }) },
  }) as { getContent(): string };
  const postOwner = JSON.parse(postOwnerOut.getContent()) as { ok: boolean; products: Array<Record<string, unknown>> };
  assertEqual(postOwner.ok, true, 'doPost products with OWNER token succeeds');
  assertEqual(postOwner.products[0].purchasePrice, 96, 'doPost OWNER products reads Purchase Price (INR)');
  assertEqual(postOwner.products[0].mechanicPrice, 157, 'doPost OWNER products reads Mechanic Price (INR)');

  const postMechOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'products', token: mechToken }) },
  }) as { getContent(): string };
  const postMech = JSON.parse(postMechOut.getContent()) as { ok: boolean; products: Array<Record<string, unknown>> };
  assertEqual(postMech.ok, true, 'doPost products with MECHANIC token succeeds');
  assertEqual(postMech.products[0].mechanicPrice, 157, 'doPost MECHANIC products exposes mechanicPrice');
  assert(!('purchasePrice' in postMech.products[0]) && !('Purchase_Price' in postMech.products[0]), 'doPost MECHANIC omits Purchase Price');

  const postPublicOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'products' }) },
  }) as { getContent(): string };
  const postPublic = JSON.parse(postPublicOut.getContent()) as { ok: boolean; products: Array<Record<string, unknown>> };
  assertEqual(postPublic.ok, true, 'doPost public products succeeds');
  assert(!('purchasePrice' in postPublic.products[0]) && !('mechanicPrice' in postPublic.products[0]), 'doPost public omits Purchase and Mechanic prices');

  const updateOut = sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'updateProduct',
        token: ownerToken,
        product: {
          Product_ID: 'BAJAJ CT-100 / PLTN Throttle Cable',
          SKU: 'SKB0366',
          Purchase_Price: 102,
          Mechanic_Price: 160,
        },
      }),
    },
  }) as { getContent(): string };
  const updated = JSON.parse(updateOut.getContent()) as { ok: boolean; product: Record<string, unknown> };
  assertEqual(updated.ok, true, 'doPost updateProduct succeeds');
  assertEqual(updated.product.purchasePrice, 102, 'updateProduct updates purchasePrice');
  assertEqual(updated.product.mechanicPrice, 160, 'updateProduct updates mechanicPrice');
  assertEqual(updated.product.retailPrice, 161, 'updateProduct preserves existing retailPrice');
  assertEqual(updated.product.mrp, 174, 'updateProduct preserves existing mrp');
  assertEqual(ss.getSheetByName('PRODUCTS')!.grid[1][1], 102, 'Sheet Purchase Price (INR) cell updated in column 2');
  assertEqual(ss.getSheetByName('PRODUCTS')!.grid[1][3], 160, 'Sheet Mechanic Price (INR) cell updated in column 4');
});

runTest('Android proguard-rules.pro preserves Gson data models', () => {
  const proguardPath = path.resolve(process.cwd(), 'android-kotlin/app/proguard-rules.pro');
  assert(fs.existsSync(proguardPath), 'proguard-rules.pro exists');
  const content = fs.readFileSync(proguardPath, 'utf8');
  assert(content.includes('com.kmsautotraders.app.data.**'), 'proguard-rules.pro keeps app data models');
});

runTest('Android ApiClient & OwnerDashboardScreen support snake_case and camelCase Owner pricing keys', () => {
  const apiClientPath = path.resolve(
    process.cwd(),
    'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ApiClient.kt'
  );
  const modelsPath = path.resolve(
    process.cwd(),
    'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/Models.kt'
  );
  const ownerScreenPath = path.resolve(
    process.cwd(),
    'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/OwnerDashboardScreen.kt'
  );

  const apiSrc = fs.readFileSync(apiClientPath, 'utf8');
  const modelsSrc = fs.readFileSync(modelsPath, 'utf8');
  const ownerSrc = fs.readFileSync(ownerScreenPath, 'utf8');

  assert(apiSrc.includes('ownerProductDeserializer'), 'ApiClient registers explicit OwnerProduct JsonDeserializer');
  assert(apiSrc.includes('"mechanic_price"') && apiSrc.includes('"mechanicPrice"'), 'ApiClient parses mechanic_price and mechanicPrice');
  assert(apiSrc.includes('"purchase_price"') && apiSrc.includes('"purchasePrice"'), 'ApiClient parses purchase_price and purchasePrice');
  assert(apiSrc.includes('"retail_price"') && apiSrc.includes('"retailPrice"'), 'ApiClient parses retail_price and retailPrice');
  assert(apiSrc.includes('if (parsed > 0.0) return parsed'), 'ApiClient preserves valid positive price over zero/blank aliases');
  assert(apiSrc.includes('"purchase_price" to product.Purchase_Price') && apiSrc.includes('"mechanic_price" to product.Mechanic_Price'), 'ApiClient saveProduct sends snake_case and camelCase prices');

  assert(modelsSrc.includes('val mechanicPrice: Double get() = Mechanic_Price'), 'OwnerProduct exposes mechanicPrice accessor');
  assert(modelsSrc.includes('val purchasePrice: Double get() = Purchase_Price'), 'OwnerProduct exposes purchasePrice accessor');
  assert(ownerSrc.includes('Purchase: ₹${formatInr(p.purchasePrice)}') && ownerSrc.includes('Mechanic: ₹${formatInr(p.mechanicPrice)}'), 'OwnerDashboardScreen displays Purchase and Mechanic prices in list');
  assert(ownerSrc.includes('Purchase Price (₹)') && ownerSrc.includes('Mechanic Price (₹)'), 'OwnerProductEditDialog edits Purchase and Mechanic prices');
});

runTest('Timeout fix: batch handlers use single-pass setValues() rather than row-by-row Sheet RPCs across 448 products', () => {
  const { ss, sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const productsSheet = ss.getSheetByName('PRODUCTS')!;

  let setValueCalls = 0;
  let setValuesCalls = 0;
  let getValuesCalls = 0;
  let appendRowCalls = 0;

  const origGetRange = productsSheet.getRange.bind(productsSheet);
  const origGetDataRange = productsSheet.getDataRange.bind(productsSheet);
  const origAppendRow = productsSheet.appendRow.bind(productsSheet);

  const wrapRange = (rng: ReturnType<MockSheet['getRange']>) => ({
    ...rng,
    getValues() {
      getValuesCalls++;
      return rng.getValues();
    },
    setValue(v: CellValue) {
      setValueCalls++;
      rng.setValue(v);
      return this;
    },
    setValues(vals: CellValue[][]) {
      setValuesCalls++;
      rng.setValues(vals);
      return this;
    },
    setBackground: () => wrapRange(rng),
    setFontColor: () => wrapRange(rng),
    setFontWeight: () => wrapRange(rng),
  });

  productsSheet.getRange = ((r: number, c: number, nr?: number, nc?: number) =>
    wrapRange(origGetRange(r, c, nr, nc))) as MockSheet['getRange'];
  productsSheet.getDataRange = (() => wrapRange(origGetDataRange())) as MockSheet['getDataRange'];
  productsSheet.appendRow = ((row: CellValue[]) => {
    appendRowCalls++;
    origAppendRow(row);
  }) as MockSheet['appendRow'];

  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  // 1. Batch mechanic price update of 250 products: must do 1 batch setValues(), NOT 250 setValue() calls
  const mechItems = [];
  for (let i = 1; i <= 250; i++) {
    mechItems.push({ productId: `PRD-${String(i).padStart(4, '0')}`, mechanicPrice: 500 + i });
  }
  const mechResp = sandbox.handleUpdateMechanicPricesBatch(ownerToken, {
    items: mechItems,
    createDriveBackup: false,
  }) as { ok: boolean; updated: number; executionMs: number };

  assertEqual(mechResp.ok, true, 'Batch mechanic price update ok');
  assertEqual(mechResp.updated, 250, 'All 250 mechanic prices updated');
  assert(typeof mechResp.executionMs === 'number', 'Response includes executionMs');
  assertEqual(setValueCalls, 0, 'Zero row-by-row setValue() calls in updateMechanicPricesBatch');
  assertEqual(setValuesCalls, 1, 'Exactly ONE batch setValues() call in updateMechanicPricesBatch');
  assert(getValuesCalls <= 2, `At most 2 getValues() calls (read + read-back), got ${getValuesCalls}`);

  // Verify untouched rows outside/inside batch kept exact original values (PRD-0260 = 125 + 260 = 385)
  assertEqual(productsSheet.grid[260][3], 385, 'Untouched row Mechanic Price preserved');
  assertEqual(productsSheet.grid[10][3], 510, 'Updated row 10 Mechanic Price = 510');
  assertEqual(productsSheet.grid[10][1], 110, 'Updated row 10 Purchase Price preserved');

  // 2. Batch category update of 120 products: 1 batch setValues(), 0 setValue() calls
  setValueCalls = 0;
  setValuesCalls = 0;
  getValuesCalls = 0;
  const catIds = [];
  for (let i = 1; i <= 120; i++) {
    catIds.push(`PRD-${String(i).padStart(4, '0')}`);
  }
  const catResp = sandbox.handleUpdateProductsCategoryBatch(ownerToken, {
    targetCategory: 'Transmission',
    productIds: catIds,
  }) as { ok: boolean; updated: number };
  assertEqual(catResp.ok, true, 'Batch category update ok');
  assertEqual(catResp.updated, 120, 'All 120 categories updated');
  assertEqual(setValueCalls, 0, 'Zero row-by-row setValue() calls in updateProductsCategoryBatch');
  assertEqual(setValuesCalls, 1, 'Exactly ONE batch setValues() call in updateProductsCategoryBatch');

  // 3. Batch full sync (preserveExistingFields: false) of 448 existing products + 2 new products
  setValueCalls = 0;
  setValuesCalls = 0;
  getValuesCalls = 0;
  appendRowCalls = 0;

  const syncProducts: Array<Record<string, unknown>> = [];
  for (let i = 1; i <= 448; i++) {
    syncProducts.push({
      Product_ID: `PRD-${String(i).padStart(4, '0')}`,
      Product_Name: `Spare Part ${i}`,
      SKU: `KMS-SKU-${String(i).padStart(4, '0')}`,
      Category: 'Brakes',
      MRP: 200 + i,
      Retail_Price: 170 + i,
      Mechanic_Price: 140 + i,
      Purchase_Price: 110 + i,
      Current_Stock: 10,
      Minimum_Stock: 3,
      Status: 'ACTIVE',
    });
  }
  syncProducts.push(
    {
      Product_ID: 'PRD-0449',
      Product_Name: 'New Part 449',
      SKU: 'KMS-SKU-0449',
      MRP: 300,
      Retail_Price: 250,
      Mechanic_Price: 220,
      Purchase_Price: 180,
      Current_Stock: 5,
    },
    {
      Product_ID: 'PRD-0450',
      Product_Name: 'New Part 450',
      SKU: 'KMS-SKU-0450',
      MRP: 320,
      Retail_Price: 270,
      Mechanic_Price: 240,
      Purchase_Price: 190,
      Current_Stock: 6,
    }
  );

  const syncResp = sandbox.handleSyncProductsBatch(ownerToken, {
    products: syncProducts,
    preserveExistingFields: false,
  }) as { ok: boolean; updated: number; added: number; totalVerified: number };

  assertEqual(syncResp.ok, true, 'Full batch sync ok');
  assertEqual(syncResp.updated, 448, '448 existing rows updated');
  assertEqual(syncResp.added, 2, '2 new rows added');
  assertEqual(syncResp.totalVerified, 450, 'Total verified rows = 450');
  assertEqual(setValueCalls, 0, 'Zero row-by-row setValue() calls in syncProductsBatch');
  assertEqual(appendRowCalls, 0, 'Zero row-by-row appendRow() calls for multi-row insert');
  assert(setValuesCalls <= 3, `Expected <= 3 batch setValues() calls for 450 products, got ${setValuesCalls}`);
  assertEqual(getValuesCalls, 1, `Expected single getValues() read in syncProductsBatch, got ${getValuesCalls}`);
});

runTest('Timeout fix: pagination works on product APIs while preserving full output when omitted', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech1', Role: 'MECHANIC' }) as string;

  // Paginated Owner GET
  const page1Out = sandbox.doGet({
    parameter: { page: '2', limit: '50', action: 'getOwnerProducts', token: ownerToken },
  }) as { getContent(): string };
  const page1Json = JSON.parse(page1Out.getContent()) as {
    ok: boolean;
    total: number;
    products: Array<Record<string, unknown>>;
    pagination: { page: number; limit: number; total: number; totalPages: number; hasMore: boolean; returned: number };
    executionMs: number;
  };
  assertEqual(page1Json.ok, true, 'Paginated getOwnerProducts ok');
  assertEqual(page1Json.total, 448, 'Total remains 448');
  assertEqual(page1Json.products.length, 50, 'Page 2 returns 50 products');
  assertEqual(page1Json.products[0].Product_ID, 'PRD-0051', 'Page 2 starts at 51st product');
  assertEqual(page1Json.pagination.page, 2, 'Pagination page = 2');
  assertEqual(page1Json.pagination.totalPages, 9, 'Total pages = ceil(448/50) = 9');
  assertEqual(page1Json.pagination.hasMore, true, 'hasMore = true');

  // Paginated Mechanic POST
  const mechPageOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'getMechanicProducts', token: mechToken, page: 1, limit: 25 }) },
  }) as { getContent(): string };
  const mechPageJson = JSON.parse(mechPageOut.getContent()) as {
    ok: boolean;
    products: Array<Record<string, unknown>>;
    pagination: { returned: number; total: number };
  };
  assertEqual(mechPageJson.ok, true, 'Paginated getMechanicProducts ok');
  assertEqual(mechPageJson.products.length, 25, 'Mechanic page 1 returns 25 items');
  assert(!('purchasePrice' in mechPageJson.products[0]), 'Paginated Mechanic still hides Purchase Price');

  // Default (no pagination params) preserves full 448 array
  const fullOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'getCustomerProducts' }) },
  }) as { getContent(): string };
  const fullJson = JSON.parse(fullOut.getContent()) as {
    ok: boolean;
    products: unknown[];
    pagination?: unknown;
  };
  assertEqual(fullJson.products.length, 448, 'Omitted pagination returns full 448 products');
  assertEqual(fullJson.pagination, undefined, 'No pagination block when unrequested');
});

runTest('Timeout fix: doPost skips LockService on read actions and invalidates CacheService on writes', () => {
  const { ss, sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const cacheStore = new Map<string, string>();
  let waitLockCount = 0;
  let sheetDataRangeReads = 0;

  const productsSheet = ss.getSheetByName('PRODUCTS')!;
  const origGetDataRange = productsSheet.getDataRange.bind(productsSheet);
  productsSheet.getDataRange = (() => {
    sheetDataRangeReads++;
    return origGetDataRange();
  }) as MockSheet['getDataRange'];

  (sandbox as Record<string, unknown>).LockService = {
    getScriptLock: () => ({
      waitLock: () => { waitLockCount++; },
      releaseLock: () => {},
    }),
  };
  (sandbox as Record<string, unknown>).CacheService = {
    getScriptCache: () => ({
      get: (k: string) => cacheStore.get(k) ?? null,
      put: (k: string, v: string) => { cacheStore.set(k, v); },
      putAll: (obj: Record<string, string>) => {
        for (const [k, v] of Object.entries(obj)) cacheStore.set(k, v);
      },
      getAll: (keys: string[]) => {
        const res: Record<string, string> = {};
        for (const k of keys) {
          const val = cacheStore.get(k);
          if (val !== undefined) res[k] = val;
        }
        return res;
      },
      remove: (k: string) => { cacheStore.delete(k); },
    }),
  };

  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;

  // Read-only POST should NOT acquire ScriptLock and populates chunked cache
  sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'getOwnerProducts', token: ownerToken }) } });
  assertEqual(waitLockCount, 0, 'Read-only doPost skips LockService.waitLock');
  assertEqual(sheetDataRangeReads, 1, 'First read queries sheet once');

  // Second read hits CacheService with zero sheet reads
  sandbox.doPost({ postData: { contents: JSON.stringify({ action: 'getCustomerProducts' }) } });
  assertEqual(waitLockCount, 0, 'Second read skips lock');
  assertEqual(sheetDataRangeReads, 1, 'Second read hits ScriptCache (0 additional sheet reads)');

  // Mutating POST acquires lock and invalidates cache
  sandbox.doPost({
    postData: {
      contents: JSON.stringify({
        action: 'saveProduct',
        token: ownerToken,
        product: {
          Product_ID: 'PRD-0001',
          Product_Name: 'Spare Part 1',
          SKU: 'KMS-SKU-0001',
          Purchase_Price: 777,
          Mechanic_Price: 888,
        },
      }),
    },
  });
  assertEqual(waitLockCount, 1, 'Write action acquires ScriptLock once');

  // Subsequent read must bypass invalidated cache and return fresh updated prices
  const postAfterWriteOut = sandbox.doPost({
    postData: { contents: JSON.stringify({ action: 'getOwnerProducts', token: ownerToken, page: 1, limit: 5 }) },
  }) as { getContent(): string };
  const postAfterWrite = JSON.parse(postAfterWriteOut.getContent()) as { products: Array<Record<string, unknown>> };
  assertEqual(postAfterWrite.products[0].Purchase_Price, 777, 'Cache invalidated cleanly after saveProduct');
  assertEqual(postAfterWrite.products[0].Mechanic_Price, 888, 'Updated Mechanic_Price visible immediately after write');
});

runTest('v4.1 upgrade: API_VERSION, role pricing isolation, image normalization, and Android/Web UI alignment', () => {
  const { sandbox } = createCodeGsSandbox(buildReordered448ProductsGrid());
  const ownerToken = sandbox.signToken({ User_ID: 'USR-OWN', Username: 'owner', Role: 'OWNER' }) as string;
  const mechToken = sandbox.signToken({ User_ID: 'USR-MECH', Username: 'mech1', Role: 'MECHANIC' }) as string;

  const healthOut = sandbox.doGet({ parameter: { page: 'api', action: 'health' } }) as { getContent(): string };
  const healthJson = JSON.parse(healthOut.getContent()) as { ok: boolean; version: string };
  assertEqual(healthJson.ok, true, 'Health endpoint ok');
  assertEqual(healthJson.version, '4.1', 'Apps Script API version updated to 4.1');

  const ownerResp = sandbox.handleOwnerProducts(ownerToken) as { version: string; products: Array<Record<string, unknown>> };
  assertEqual(ownerResp.version, '4.1', 'Owner products response version 4.1');
  assertEqual(ownerResp.products[0].purchase_price, 101, 'Owner emits snake_case purchase_price');
  assertEqual(ownerResp.products[0].mechanic_price, 126, 'Owner emits snake_case mechanic_price');
  assertEqual(ownerResp.products[0].retail_price, 156, 'Owner emits snake_case retail_price');

  const mechResp = sandbox.handleMechanicProducts(mechToken, { query: '' }) as { version: string; products: Array<Record<string, unknown>> };
  assertEqual(mechResp.version, '4.1', 'Mechanic products response version 4.1');
  assertEqual(mechResp.products[0].retailPrice, 156, 'Mechanic includes retailPrice');
  assertEqual(mechResp.products[0].retail_price, 156, 'Mechanic includes snake_case retail_price');
  assert(!('purchase_price' in mechResp.products[0]) && !('Purchase_Price' in mechResp.products[0]) && !('purchasePrice' in mechResp.products[0]), 'Mechanic omits Purchase Price');

  const custResp = sandbox.handleCustomerProducts({ query: '' }) as { version: string; products: Array<Record<string, unknown>> };
  assertEqual(custResp.version, '4.1', 'Customer products response version 4.1');
  assertEqual(custResp.products[0].retail_price, 156, 'Customer emits snake_case retail_price');
  assert(!('mechanic_price' in custResp.products[0]) && !('purchase_price' in custResp.products[0]), 'Customer strictly excludes mechanic_price & purchase_price');

  assertEqual(
    sandbox.sanitizeImageUrl('https://drive.google.com/file/d/1AbCDefGhiJkLmN/view?usp=sharing'),
    'https://drive.google.com/thumbnail?id=1AbCDefGhiJkLmN&sz=w800',
    'Code.gs converts Google Drive share URL to thumbnail URL'
  );
  assertEqual(
    sandbox.sanitizeImageUrl('/uploads/sample-part.jpg'),
    '/uploads/sample-part.jpg',
    'Code.gs preserves /uploads/ relative image URL'
  );

  const apiClientSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ApiClient.kt'),
    'utf8'
  );
  assert(!apiClientSrc.includes('android.util.Log.d'), 'ApiClient.kt does not contain stray Log.d in isOwnerConfigured()');
  assert(apiClientSrc.includes('normalizeProductImageUrl'), 'ApiClient.kt normalizes Drive & relative image URLs');

  const mechScreenSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/MechanicCatalogScreen.kt'),
    'utf8'
  );
  assert(mechScreenSrc.includes('Retail ₹') && mechScreenSrc.includes('MRP ₹') && mechScreenSrc.includes('Mechanic Rate'), 'MechanicCatalogScreen renders Mechanic Rate, Retail Price, and MRP');

  const webMechSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MechanicView.tsx'), 'utf8');
  assert(webMechSrc.includes('Retail ₹') && webMechSrc.includes('Special Mechanic Rate'), 'Web MechanicView renders Retail Price alongside Special Mechanic Rate');

  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert(serverSrc.includes('retailPrice: parsePriceNum'), 'server.ts /api/mechanic/products emits retailPrice');
});

console.log('All Apps Script & Android pricing model tests passed!');

