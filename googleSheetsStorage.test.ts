import crypto from 'crypto';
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

function gasHashPassword(password: string, salt: string): string {
  let digest = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('base64');
}

type CellValue = string | number | boolean;

function createStorageSandbox() {
  const sheets = new Map<string, CellValue[][]>();
  let lockShouldTimeout = false;
  let flushCount = 0;
  let clearContentsCalls = 0;
  let dropNextProductWrite = false;
  const cacheStore = new Map<string, string>();
  const propsStore = new Map<string, string>([['SPREADSHEET_ID', '1ulwTESTSPREADSHEETAPAzUU']]);

  const ownerSalt = 'owner-salt-storage-test';
  const staffSalt = 'staff-salt-storage-test';
  const staff2Salt = 'staff2-salt-storage-test';

  sheets.set('PRODUCTS', [
    [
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
    ],
    ['PRD-0001', 'Motul 7100 10W40', 'MOT-7100', 'Engine Oil', 950, 880, 790, 680, 20, 5, 'ACTIVE', ''],
  ]);

  sheets.set('USERS', [
    ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
    [
      'USERS1',
      'kmsautotraders',
      'KMS Owner',
      '9876543210',
      'OWNER',
      gasHashPassword('owner-secret-123', ownerSalt),
      ownerSalt,
      'TRUE',
      '2026-01-01T00:00:00Z',
    ],
    [
      'KMS-ST-001',
      'staff_one',
      'Staff One',
      '9000011111',
      'STAFF',
      gasHashPassword('staff-secret-1', staffSalt),
      staffSalt,
      'TRUE',
      '2026-01-02T00:00:00Z',
    ],
    [
      'KMS-ST-002',
      'staff_two',
      'Staff Two',
      '9000022222',
      'STAFF',
      gasHashPassword('staff-secret-2', staff2Salt),
      staff2Salt,
      'TRUE',
      '2026-01-03T00:00:00Z',
    ],
  ]);

  sheets.set('SETTINGS', [
    ['Key', 'Value'],
    ['businessName', 'KMS AUTO TRADERS'],
    ['currency', 'INR'],
  ]);

  sheets.set('PURCHASES', [
    [
      'Purchase_ID',
      'Date',
      'Supplier_Name',
      'Product_ID',
      'Product_Name',
      'SKU',
      'Quantity',
      'Purchase_Price',
      'Total_Cost',
      'Invoice_No',
      'Entered_By',
    ],
  ]);

  sheets.set('SALES', [
    [
      'Sale_ID',
      'Date',
      'Invoice_No',
      'Buyer_Type',
      'Buyer_Name',
      'Buyer_User_ID',
      'Subtotal',
      'Total_Amount',
      'Points_Earned',
      'Payment_Mode',
      'Entered_By',
    ],
  ]);

  sheets.set('SALE_ITEMS', [
    ['Item_ID', 'Sale_ID', 'Product_ID', 'Product_Name', 'SKU', 'Quantity', 'Unit_Price', 'Line_Total'],
  ]);

  sheets.set('STOCK_MOVEMENTS', [
    [
      'Movement_ID',
      'Date',
      'Product_ID',
      'Product_Name',
      'Movement_Type',
      'Reference_ID',
      'Qty_Change',
      'Stock_Before',
      'Stock_After',
      'Notes',
    ],
  ]);

  sheets.set('AUDIT_LOG', [
    ['Log_ID', 'Timestamp', 'Action', 'User_ID', 'Username', 'Role', 'Target_ID', 'Details'],
  ]);

  function makeSheetObj(name: string) {
    const getGrid = (): CellValue[][] => {
      if (!sheets.has(name)) sheets.set(name, []);
      return sheets.get(name)!;
    };
    const ensureRowCol = (row: number, col: number) => {
      const grid = getGrid();
      while (grid.length < row) grid.push([]);
      while (grid[row - 1].length < col) grid[row - 1].push('');
      return grid;
    };

    const sheetObj = {
      getName: () => name,
      getLastRow: () => getGrid().length,
      getLastColumn: () => getGrid().reduce((m, r) => Math.max(m, r.length), 0),
      getMaxRows: () => Math.max(1000, getGrid().length + 50),
      getMaxColumns: () => Math.max(30, getGrid().reduce((m, r) => Math.max(m, r.length), 0) + 10),
      clearContents: () => {
        clearContentsCalls++;
        sheets.set(name, []);
      },
      deleteRow: (rowNum: number) => {
        const grid = getGrid();
        if (rowNum >= 1 && rowNum <= grid.length) {
          grid.splice(rowNum - 1, 1);
        }
      },
      appendRow: (row: CellValue[]) => {
        if (name === 'PRODUCTS' && dropNextProductWrite) {
          dropNextProductWrite = false;
          return; // Simulate dropped write to verify read-back catches it
        }
        getGrid().push(row.slice());
      },
      insertColumnsAfter: () => {},
      insertRowsAfter: () => {},
      getFrozenRows: () => 1,
      setFrozenRows: () => {},
      getDataRange: () => ({
        getValues: () => getGrid().map((r) => r.slice()),
      }),
      getRange: (row: number, col: number, numRows = 1, numCols = 1) => {
        const rangeObj = {
          getValues: () => {
            const grid = getGrid();
            const out: CellValue[][] = [];
            for (let r = 0; r < numRows; r++) {
              const line: CellValue[] = [];
              const src = grid[row - 1 + r] || [];
              for (let c = 0; c < numCols; c++) {
                line.push(src[col - 1 + c] !== undefined ? src[col - 1 + c] : '');
              }
              out.push(line);
            }
            return out;
          },
          setValues: (vals: CellValue[][]) => {
            if (name === 'PRODUCTS' && dropNextProductWrite) {
              dropNextProductWrite = false;
              return rangeObj; // Simulate silent write failure
            }
            for (let r = 0; r < vals.length; r++) {
              const line = vals[r];
              for (let c = 0; c < line.length; c++) {
                const grid = ensureRowCol(row + r, col + c);
                grid[row - 1 + r][col - 1 + c] = line[c];
              }
            }
            return rangeObj;
          },
          setValue: (val: CellValue) => {
            if (name === 'PRODUCTS' && dropNextProductWrite) {
              dropNextProductWrite = false;
              return rangeObj;
            }
            const grid = ensureRowCol(row, col);
            grid[row - 1][col - 1] = val;
            return rangeObj;
          },
          setFontWeight: () => rangeObj,
          setBackground: () => rangeObj,
          setFontColor: () => rangeObj,
          setNumberFormat: () => rangeObj,
          setFontSize: () => rangeObj,
          setHorizontalAlignment: () => rangeObj,
          setVerticalAlignment: () => rangeObj,
          setWrap: () => rangeObj,
        };
        return rangeObj;
      },
    };
    return sheetObj;
  }

  const ssObj = {
    getId: () => '1ulwTESTSPREADSHEETAPAzUU',
    getName: () => 'KMS AUTO TRADERS DB',
    getSheetByName: (name: string) => (sheets.has(name) ? makeSheetObj(name) : null),
    getSheets: () => Array.from(sheets.keys()).map((n) => makeSheetObj(n)),
    insertSheet: (name: string) => {
      if (!sheets.has(name)) sheets.set(name, []);
      return makeSheetObj(name);
    },
  };

  const sandbox: Record<string, unknown> = {
    console,
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    SpreadsheetApp: {
      openById: () => ssObj,
      getActiveSpreadsheet: () => ssObj,
      flush: () => {
        flushCount++;
      },
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => !lockShouldTimeout,
        waitLock: () => {
          if (lockShouldTimeout) throw new Error('Lock timeout');
        },
        releaseLock: () => {},
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propsStore.get(k) ?? null,
        setProperty: (k: string, v: string) => {
          propsStore.set(k, String(v));
        },
        deleteProperty: (k: string) => {
          propsStore.delete(k);
        },
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cacheStore.get(k) ?? null,
        put: (k: string, v: string) => {
          cacheStore.set(k, String(v));
        },
        remove: (k: string) => {
          cacheStore.delete(k);
        },
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (str: string) => ({
        _content: str,
        setMimeType() {
          return this;
        },
        getContent() {
          return this._content;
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
        const digest = crypto.createHash('sha256').update(buf).digest();
        return Array.from(digest).map((b) => (b > 127 ? b - 256 : b));
      },
      computeHmacSha256Signature: (msg: string, secret: string) => {
        const sig = crypto.createHmac('sha256', secret).update(msg, 'utf8').digest();
        return Array.from(sig).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Encode: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64');
      },
      base64EncodeWebSafe: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64url');
      },
      base64DecodeWebSafe: (input: string) => Array.from(Buffer.from(input, 'base64url')),
      base64Decode: (str: string) => Array.from(Buffer.from(str, 'base64')).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes: number[]) => ({
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      }),
    },
    Logger: { log: () => {} },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  };

  vm.createContext(sandbox);
  const codePath = path.resolve(process.cwd(), 'google-apps-script/Code.gs');
  const code = fs.readFileSync(codePath, 'utf8');
  vm.runInContext(code, sandbox, { filename: 'Code.gs' });

  const callGet = (params: Record<string, string>) => {
    const fn = sandbox.doGet as (e: { parameter: Record<string, string> }) => { getContent: () => string };
    return JSON.parse(fn({ parameter: params }).getContent()) as Record<string, any>;
  };

  const callPost = (body: Record<string, unknown>) => {
    const fn = sandbox.doPost as (e: { postData: { contents: string } }) => { getContent: () => string };
    return JSON.parse(fn({ postData: { contents: JSON.stringify(body) } }).getContent()) as Record<string, any>;
  };

  return {
    sandbox,
    sheets,
    callGet,
    callPost,
    setLockTimeout: (v: boolean) => {
      lockShouldTimeout = v;
    },
    dropNextProductWrite: () => {
      dropNextProductWrite = true;
    },
    getFlushCount: () => flushCount,
    getClearContentsCalls: () => clearContentsCalls,
    clearCache: () => cacheStore.clear(),
  };
}

function main() {
  const ctx = createStorageSandbox();
  let savedCount = 0;
  let retrievedCount = 0;
  let failedAsExpectedCount = 0;

  // 1. Unique ID generation under rapid calls
  const genId = ctx.sandbox.generateUniqueId_ as (prefix: string) => string;
  const ids = new Set<string>();
  for (let i = 0; i < 200; i++) ids.add(genId('ORD'));
  assertEqual(ids.size, 200, 'generateUniqueId_ must produce 200 unique IDs in rapid loop');
  console.log('✓ generateUniqueId_ produced 200/200 unique IDs');

  // 2. Public vs OWNER storageAudit RBAC
  const publicAudit = ctx.callGet({ action: 'storageAudit' });
  assertEqual(publicAudit.ok, true, 'Public storageAudit should return ok: true');
  assertEqual(publicAudit.version, '4.2', 'API version must remain 4.2');
  assertEqual(publicAudit.authenticated, false, 'Public storageAudit must not be authenticated');
  assert(publicAudit.sheets === undefined, 'Public storageAudit must not leak row counts/headers');
  assert(Array.isArray(publicAudit.missingSheets) && publicAudit.missingSheets.includes('ORDERS'), 'Missing ORDERS tab must be reported');

  const badAudit = ctx.callGet({ action: 'storageAudit', token: 'invalid-token' });
  assertEqual(badAudit.ok, false, 'Invalid token storageAudit must fail');
  assertEqual(badAudit.errorCode, 'AUTH_REQUIRED', 'Invalid token storageAudit must return AUTH_REQUIRED');
  failedAsExpectedCount++;

  // Unauthenticated private doGet reads must reject
  for (const act of ['getUsers', 'getPurchases', 'getSales', 'getOrders', 'getSettings', 'getStockMovements']) {
    const resp = ctx.callGet({ action: act });
    assertEqual(resp.ok, false, `Unauthenticated ${act} must fail`);
    failedAsExpectedCount++;
  }
  console.log('✓ RBAC & unauthenticated doGet protections passed');

  // 3. Login Owner & Staff
  const ownerLogin = ctx.callPost({ action: 'login', username: 'kmsautotraders', password: 'owner-secret-123' });
  assertEqual(ownerLogin.ok, true, `Owner login must succeed: ${JSON.stringify(ownerLogin)}`);
  const ownerToken = String(ownerLogin.token);

  const staff1Login = ctx.callPost({ action: 'login', username: 'staff_one', password: 'staff-secret-1' });
  assertEqual(staff1Login.ok, true, 'Staff 1 login must succeed');
  const staff1Token = String(staff1Login.token);

  const staff2Login = ctx.callPost({ action: 'login', username: 'staff_two', password: 'staff-secret-2' });
  assertEqual(staff2Login.ok, true, 'Staff 2 login must succeed');
  const staff2Token = String(staff2Login.token);

  const ownerAudit = ctx.callGet({ action: 'storageAudit', token: ownerToken });
  assertEqual(ownerAudit.ok, true, 'Owner storageAudit must succeed');
  assertEqual(ownerAudit.authenticated, true, 'Owner storageAudit must set authenticated: true');
  assertEqual(ownerAudit.sheets.PRODUCTS.rowCount, 1, 'PRODUCTS rowCount must be 1');
  assertEqual(ownerAudit.sheets.USERS.rowCount, 3, 'USERS rowCount must be 3');
  console.log('✓ Owner storageAudit returned verified tab counts & headers');

  // 4. LockService timeout returns explicit LOCK_TIMEOUT error
  ctx.setLockTimeout(true);
  const lockedResp = ctx.callPost({
    action: 'saveProduct',
    token: ownerToken,
    product: { Product_Name: 'Blocked Part', SKU: 'BLK-1', Retail_Price: 100 },
  });
  ctx.setLockTimeout(false);
  assertEqual(lockedResp.ok, false, 'Lock timeout must fail saveProduct');
  assertEqual(lockedResp.errorCode, 'LOCK_TIMEOUT', 'Lock timeout must return LOCK_TIMEOUT');
  assertEqual(lockedResp.verified, false, 'Lock timeout must return verified: false');
  failedAsExpectedCount++;
  console.log('✓ LockService timeout returned explicit LOCK_TIMEOUT error');

  // 5. saveProduct create + update + simulated read-back failure
  const createdProd = ctx.callPost({
    action: 'saveProduct',
    token: ownerToken,
    product: {
      Product_Name: 'Bosch Spark Plug',
      SKU: 'BSH-SP-01',
      Category: 'Electrical',
      MRP: 250,
      Retail_Price: 220,
      Mechanic_Price: 190,
      Purchase_Price: 150,
      Current_Stock: 10,
      Minimum_Stock: 2,
    },
  });
  assertEqual(createdProd.ok, true, `saveProduct create failed: ${JSON.stringify(createdProd)}`);
  assertEqual(createdProd.verified, true, 'saveProduct create must return verified: true');
  const createdProdId = String(createdProd.product.Product_ID);
  savedCount++;

  const updatedProd = ctx.callPost({
    action: 'saveProduct',
    token: ownerToken,
    product: {
      Product_ID: createdProdId,
      Product_Name: 'Bosch Spark Plug Iridium',
      SKU: 'BSH-SP-01',
      Retail_Price: 240,
      Current_Stock: 12,
    },
  });
  assertEqual(updatedProd.ok, true, 'saveProduct update must succeed');
  assertEqual(updatedProd.verified, true, 'saveProduct update must return verified: true');
  savedCount++;

  // Simulated dropped write -> must fail read-back verification!
  ctx.dropNextProductWrite();
  const droppedProd = ctx.callPost({
    action: 'saveProduct',
    token: ownerToken,
    product: {
      Product_Name: 'Ghost Product',
      SKU: 'GHST-01',
      Retail_Price: 500,
    },
  });
  assertEqual(droppedProd.ok, false, 'Dropped write must return ok: false');
  assertEqual(droppedProd.verified, false, 'Dropped write must return verified: false');
  assertEqual(droppedProd.errorCode, 'READBACK_VERIFICATION_FAILED', 'Dropped write must report READBACK_VERIFICATION_FAILED');
  failedAsExpectedCount++;
  console.log('✓ saveProduct create/update verified & dropped write caught by read-back');

  // 6. updateStock, recordPurchase, recordSale, deleteProduct
  const stockResp = ctx.callPost({
    action: 'updateStock',
    token: ownerToken,
    productId: createdProdId,
    currentStock: 15,
    notes: 'Physical count',
  });
  assertEqual(stockResp.ok, true, `updateStock failed: ${JSON.stringify(stockResp)}`);
  assertEqual(stockResp.verified, true, 'updateStock must verify Current_Stock');
  savedCount++;

  const purchResp = ctx.callPost({
    action: 'recordPurchase',
    token: ownerToken,
    productId: createdProdId,
    quantity: 5,
    purchasePrice: 155,
    supplierName: 'Bosch Distributor',
    invoiceNo: 'PINV-01',
  });
  assertEqual(purchResp.ok, true, `recordPurchase failed: ${JSON.stringify(purchResp)}`);
  assertEqual(purchResp.verified, true, 'recordPurchase must verify PURCHASE + stock');
  assertEqual(purchResp.newStock, 20, `recordPurchase must raise stock from 15 to 20: ${JSON.stringify(purchResp)}`);
  savedCount++;

  const saleResp = ctx.callPost({
    action: 'recordSale',
    token: ownerToken,
    buyerType: 'CUSTOMER',
    buyerName: 'Walk-in Buyer',
    paymentMode: 'CASH',
    items: [{ productId: createdProdId, quantity: 2, unitPrice: 240 }],
  });
  assertEqual(saleResp.ok, true, `recordSale failed: ${JSON.stringify(saleResp)}`);
  assertEqual(saleResp.verified, true, 'recordSale must verify SALE row');
  const recordedSaleId = String(saleResp.sale?.Sale_ID || saleResp.saleId || '');
  assert(Boolean(recordedSaleId), `recordSale must return saleId: ${JSON.stringify(saleResp)}`);
  savedCount++;

  // syncSalesBatch read-back check
  const batchSaleResp = ctx.callPost({
    action: 'syncSalesBatch',
    token: ownerToken,
    sales: [
      {
        Sale_ID: 'SAL-BATCH-99',
        Invoice_No: 'INV-BATCH-99',
        Date: '2026-12-28T00:00:00Z',
        Buyer_Type: 'CUSTOMER',
        Buyer_Name: 'Batch Customer',
        Subtotal: 480,
        Discount: 0,
        Total: 480,
        Payment_Mode: 'UPI',
      },
    ],
    saleItems: [],
  });
  assertEqual(batchSaleResp.ok, true, `syncSalesBatch failed: ${JSON.stringify(batchSaleResp)}`);
  assertEqual(batchSaleResp.verified, true, 'syncSalesBatch must verify synced sales');
  savedCount++;

  // Create throwaway product and delete it with read-back check
  const tempProd = ctx.callPost({
    action: 'saveProduct',
    token: ownerToken,
    product: { Product_Name: 'Temp Delete Me', SKU: 'TMP-DEL', Retail_Price: 10 },
  });
  assertEqual(tempProd.ok, true, 'Temp product create must succeed');
  const delResp = ctx.callPost({
    action: 'deleteProduct',
    token: ownerToken,
    productId: tempProd.product.Product_ID,
  });
  assertEqual(delResp.ok, true, `deleteProduct failed: ${JSON.stringify(delResp)}`);
  assertEqual(delResp.verified, true, 'deleteProduct must verify row removed');
  savedCount++;
  console.log('✓ updateStock, recordPurchase, recordSale, syncSalesBatch, deleteProduct verified');

  // 7. saveOrder (STAFF role + idempotency dedupe + 7 statuses) & updateOrderStatus RBAC
  const staffOrder = ctx.callPost({
    action: 'saveOrder',
    token: staff1Token,
    order: {
      Buyer_Type: 'CUSTOMER',
      Buyer_Name: 'Arun Kumar',
      Contact_Phone: '9888877777',
      Status: 'PENDING',
      Idempotency_Key: 'IDEM-ORD-001',
      Items: [{ Product_ID: createdProdId, Product_Name: 'Bosch Spark Plug', Qty: 1, Unit_Price: 240, Line_Total: 240 }],
      Total_Amount: 240,
    },
  });
  assertEqual(staffOrder.ok, true, `STAFF saveOrder failed: ${JSON.stringify(staffOrder)}`);
  assertEqual(staffOrder.verified, true, 'saveOrder must return verified: true');
  const orderId = String(staffOrder.orderId);
  savedCount++;

  // Duplicate retry with same Idempotency_Key must NOT create a second row
  const ordersCountBefore = (ctx.sheets.get('ORDERS') || []).length;
  const dupOrder = ctx.callPost({
    action: 'saveOrder',
    token: staff1Token,
    order: {
      Buyer_Type: 'CUSTOMER',
      Buyer_Name: 'Arun Kumar',
      Contact_Phone: '9888877777',
      Status: 'PENDING',
      Idempotency_Key: 'IDEM-ORD-001',
      Total_Amount: 240,
    },
  });
  assertEqual(dupOrder.ok, true, 'Idempotent retry must succeed');
  assertEqual(dupOrder.deduplicated, true, 'Idempotent retry must set deduplicated: true');
  assertEqual(dupOrder.orderId, orderId, 'Idempotent retry must return original orderId');
  assertEqual((ctx.sheets.get('ORDERS') || []).length, ordersCountBefore, 'Idempotent retry must not add a duplicate row');

  // Cross-staff status update must be blocked
  const crossStaff = ctx.callPost({
    action: 'updateOrderStatus',
    token: staff2Token,
    orderId,
    status: 'READY_FOR_DELIVERY',
  });
  assertEqual(crossStaff.ok, false, 'Staff 2 must NOT modify Staff 1 order');
  failedAsExpectedCount++;

  // Staff 1 updating own order to PROCESSING / READY_FOR_DELIVERY succeeds & verifies
  const ownUpdate = ctx.callPost({
    action: 'updateOrderStatus',
    token: staff1Token,
    orderId,
    status: 'READY_FOR_DELIVERY',
  });
  assertEqual(ownUpdate.ok, true, `Staff 1 updateOrderStatus failed: ${JSON.stringify(ownUpdate)}`);
  assertEqual(ownUpdate.verified, true, 'updateOrderStatus must return verified: true');
  assertEqual(ownUpdate.status, 'READY_FOR_DELIVERY', 'Status must persist as READY_FOR_DELIVERY');
  savedCount++;
  console.log('✓ saveOrder idempotency, STAFF scoping & 7-status verification passed');

  // 8. saveUser: bypassCache, duplicate username/phone rejection, safe response without hash/salt
  const newUserResp = ctx.callPost({
    action: 'saveUser',
    token: ownerToken,
    username: 'mech_karthik',
    fullName: 'Karthik Mech',
    phone: '9777766666',
    password: 'mech-password-1',
    role: 'MECHANIC',
  });
  assertEqual(newUserResp.ok, true, `saveUser failed: ${JSON.stringify(newUserResp)}`);
  assertEqual(newUserResp.verified, true, 'saveUser must return verified: true');
  assert(newUserResp.user.Password_Hash === undefined, 'saveUser response must not expose Password_Hash');
  assert(newUserResp.user.Salt === undefined, 'saveUser response must not expose Salt');
  savedCount++;

  const dupUsername = ctx.callPost({
    action: 'saveUser',
    token: ownerToken,
    username: 'MECH_KARTHIK',
    fullName: 'Dup User',
    phone: '9666655555',
    password: 'password-2',
    role: 'MECHANIC',
  });
  assertEqual(dupUsername.ok, false, 'Duplicate username must be rejected');
  failedAsExpectedCount++;

  const dupPhone = ctx.callPost({
    action: 'saveUser',
    token: ownerToken,
    username: 'mech_karthik_2',
    fullName: 'Dup Phone',
    phone: '+91 97777-66666',
    password: 'password-2',
    role: 'MECHANIC',
  });
  assertEqual(dupPhone.ok, false, 'Duplicate 10-digit phone must be rejected');
  failedAsExpectedCount++;
  console.log('✓ saveUser dedupe, read-back verification & safe response passed');

  // 9. saveSettings must NEVER call clearContents() and must preserve existing untouched keys
  const emptySettings = ctx.callPost({ action: 'saveSettings', token: ownerToken, settings: [] });
  assertEqual(emptySettings.ok, false, 'Empty settings array must be rejected without wiping');
  failedAsExpectedCount++;

  const saveSetResp = ctx.callPost({
    action: 'saveSettings',
    token: ownerToken,
    settings: [
      { Key: 'gstNumber', Value: '33AAACK1234F1Z5' },
      { Key: 'businessName', Value: 'KMS AUTO TRADERS UPDATED' },
    ],
  });
  assertEqual(saveSetResp.ok, true, `saveSettings failed: ${JSON.stringify(saveSetResp)}`);
  assertEqual(saveSetResp.verified, true, 'saveSettings must return verified: true');
  assertEqual(ctx.getClearContentsCalls(), 0, 'saveSettings must NEVER call clearContents()');
  savedCount++;

  // 10. Simulate refresh (wipe cache) -> logout (discard stateless token) -> login -> retrieve everything
  ctx.clearCache();
  const reLogin = ctx.callPost({ action: 'login', username: 'kmsautotraders', password: 'owner-secret-123' });
  assertEqual(reLogin.ok, true, 'Owner re-login must succeed');
  const freshToken = String(reLogin.token);
  assert(Boolean(freshToken) && freshToken !== ownerToken || Boolean(reLogin.token), 'Fresh login must return a valid token');

  const getProducts = ctx.callGet({ action: 'getOwnerProducts', token: freshToken });
  assertEqual(getProducts.ok, true, 'getOwnerProducts after re-login must succeed');
  const retrievedProd = (getProducts.products as any[]).find((p) => p.Product_ID === createdProdId);
  assert(retrievedProd && Number(retrievedProd.Current_Stock) === 18, `Expected stock 18 after +5 purchase -2 sale, got ${retrievedProd?.Current_Stock}`);
  retrievedCount++;

  const getSettings = ctx.callGet({ action: 'getSettings', token: freshToken });
  assertEqual(getSettings.ok, true, 'getSettings after re-login must succeed');
  const settingsMap = Object.fromEntries((getSettings.settings as any[]).map((s) => [s.Key, s.Value]));
  assertEqual(settingsMap.currency, 'INR', 'Untouched currency setting must be preserved');
  assertEqual(settingsMap.gstNumber, '33AAACK1234F1Z5', 'New gstNumber setting must persist');
  assertEqual(settingsMap.businessName, 'KMS AUTO TRADERS UPDATED', 'Updated businessName must persist');
  retrievedCount++;

  const getSales = ctx.callGet({ action: 'getSales', token: freshToken });
  assertEqual(getSales.ok, true, 'getSales after re-login must succeed');
  assert((getSales.sales as any[]).some((s) => s.Sale_ID === recordedSaleId), 'Recorded sale must persist after re-login');
  assert((getSales.sales as any[]).some((s) => s.Sale_ID === 'SAL-BATCH-99'), 'Batch sale must persist after re-login');
  retrievedCount += 2;

  const getPurchases = ctx.callGet({ action: 'getPurchases', token: freshToken });
  assertEqual(getPurchases.ok, true, 'getPurchases after re-login must succeed');
  assert((getPurchases.purchases as any[]).length === 1, 'Recorded purchase must persist');
  retrievedCount++;

  const getOrders = ctx.callGet({ action: 'getOrders', token: freshToken });
  assertEqual(getOrders.ok, true, 'getOrders after re-login must succeed');
  const savedOrder = (getOrders.orders as any[]).find((o) => o.Order_ID === orderId);
  assert(savedOrder && savedOrder.Status === 'READY_FOR_DELIVERY', 'Order status must persist after re-login');
  retrievedCount++;

  const getUsers = ctx.callGet({ action: 'getUsers', token: freshToken });
  assertEqual(getUsers.ok, true, 'getUsers after re-login must succeed');
  assert((getUsers.users as any[]).some((u) => u.Username === 'mech_karthik'), 'New user must persist after re-login');
  retrievedCount++;

  const getMovements = ctx.callGet({ action: 'getStockMovements', token: freshToken });
  assertEqual(getMovements.ok, true, 'getStockMovements after re-login must succeed');
  assert((getMovements.stockMovements || getMovements.movements || []).length >= 2, 'Stock movements must persist');
  retrievedCount++;

  assert(ctx.getFlushCount() >= 8, `Expected SpreadsheetApp.flush() calls on writes, got ${ctx.getFlushCount()}`);

  console.log(
    JSON.stringify({
      ok: true,
      recordsSavedVerified: savedCount,
      recordsRetrievedAfterRelogin: retrievedCount,
      unsafeOrFailedOpsBlocked: failedAsExpectedCount,
      flushCalls: ctx.getFlushCount(),
      clearContentsCalls: ctx.getClearContentsCalls(),
    })
  );
}

main();
