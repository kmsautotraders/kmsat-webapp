import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  resolveBatchProductsPayload,
  resolveProductIdsBatchPayload,
} from './productBatchPayload.ts';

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

interface SampleProduct {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
}

const EXISTING_PRODUCTS: SampleProduct[] = [
  {
    Product_ID: 'KMS-1001',
    Product_Name: 'Clutch Plate Set Pulsar 150',
    SKU: 'CL-PUL-150',
    Category: 'Clutch',
    MRP: 480,
    Retail_Price: 450,
    Mechanic_Price: 410,
    Purchase_Price: 340,
    Current_Stock: 12,
    Minimum_Stock: 4,
    Status: 'ACTIVE',
    Image_URL: '',
  },
  {
    Product_ID: 'KMS-1002',
    Product_Name: 'Brake Shoe Activa Rear',
    SKU: 'BS-ACT-RR',
    Category: 'Brakes',
    MRP: 240,
    Retail_Price: 220,
    Mechanic_Price: 195,
    Purchase_Price: 150,
    Current_Stock: 25,
    Minimum_Stock: 5,
    Status: 'ACTIVE',
    Image_URL: '',
  },
];

let passedTests = 0;
function runTest(name: string, fn: () => void): void {
  fn();
  passedTests++;
  console.log(`PASS: ${name}`);
}

// --- 1. resolveBatchProductsPayload tests ---

runTest('accepts valid products array without modifying fields', () => {
  const res = resolveBatchProductsPayload(
    { products: [{ Product_ID: 'KMS-1001', SKU: 'CL-PUL-150', MRP: 480 }] },
    EXISTING_PRODUCTS,
    { allowStoreFallback: true }
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.source, 'products', 'source should be products');
    assertEqual(res.products.length, 1, 'length should be 1');
    assertEqual(res.products[0].Product_ID, 'KMS-1001', 'Product_ID preserved');
    assertEqual(res.products[0].MRP, 480, 'MRP preserved');
  }
});

runTest('normalizes valid items array', () => {
  const res = resolveBatchProductsPayload(
    { items: [{ Product_ID: 'KMS-1002', SKU: 'BS-ACT-RR' }] },
    EXISTING_PRODUCTS
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.source, 'items', 'source should be items');
    assertEqual(res.products.length, 1, 'length should be 1');
    assertEqual(res.products[0].SKU, 'BS-ACT-RR', 'SKU preserved');
  }
});

runTest('normalizes single product object into 1-item array', () => {
  const res = resolveBatchProductsPayload(
    { product: { Product_ID: 'KMS-1001', SKU: 'CL-PUL-150' } },
    EXISTING_PRODUCTS
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.source, 'product', 'source should be product');
    assertEqual(res.products.length, 1, 'length should be 1');
  }
});

runTest('resolves exact productIds against existing products and deduplicates', () => {
  const res = resolveBatchProductsPayload(
    { productIds: ['KMS-1002', 'KMS-1001', 'KMS-1002'] },
    EXISTING_PRODUCTS
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.source, 'productIds', 'source should be productIds');
    assertEqual(res.products.length, 2, 'deduplicated length should be 2');
    assertEqual(res.products[0].Product_ID, 'KMS-1002', 'first ID exact');
    assertEqual(res.products[1].Product_ID, 'KMS-1001', 'second ID exact');
  }
});

runTest('permits store fallback ONLY when none of the supported keys are provided', () => {
  const res = resolveBatchProductsPayload(
    { appsScriptUrl: 'https://script.google.com/macros/s/abc/exec', stream: true },
    EXISTING_PRODUCTS,
    { allowStoreFallback: true }
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.source, 'store_fallback', 'source should be store_fallback');
    assertEqual(res.products.length, 2, 'all existing products returned');
  }
});

runTest('rejects store fallback when local inventory is empty', () => {
  const res = resolveBatchProductsPayload({}, [], { allowStoreFallback: true });
  assert(!res.ok, 'expected ok=false');
  if (!res.ok) {
    assertEqual(res.errorCode, 'NO_LOCAL_PRODUCTS', 'errorCode should be NO_LOCAL_PRODUCTS');
  }
});

runTest('rejects missing payload when fallback is disabled', () => {
  const res = resolveBatchProductsPayload({}, EXISTING_PRODUCTS, { allowStoreFallback: false });
  assert(!res.ok, 'expected ok=false');
  if (!res.ok) {
    assertEqual(res.errorCode, 'MISSING_PRODUCTS_PAYLOAD', 'errorCode should be MISSING_PRODUCTS_PAYLOAD');
  }
});

runTest('does NOT fall back to store when products is empty array []', () => {
  const res = resolveBatchProductsPayload(
    { products: [] },
    EXISTING_PRODUCTS,
    { allowStoreFallback: true }
  );
  assert(!res.ok, 'empty products array must fail');
  if (!res.ok) {
    assertEqual(res.errorCode, 'EMPTY_PRODUCTS_ARRAY', 'errorCode should be EMPTY_PRODUCTS_ARRAY');
  }
});

runTest('does NOT fall back to store when items is empty array []', () => {
  const res = resolveBatchProductsPayload(
    { items: [] },
    EXISTING_PRODUCTS,
    { allowStoreFallback: true }
  );
  assert(!res.ok, 'empty items array must fail');
  if (!res.ok) {
    assertEqual(res.errorCode, 'EMPTY_ITEMS_ARRAY', 'errorCode should be EMPTY_ITEMS_ARRAY');
  }
});

runTest('rejects invalid non-array types for products and items', () => {
  for (const badVal of ['not-an-array', 123, null, { Product_ID: 'KMS-1001' }]) {
    const r1 = resolveBatchProductsPayload({ products: badVal }, EXISTING_PRODUCTS, {
      allowStoreFallback: true,
    });
    assert(!r1.ok, `products=${String(badVal)} must fail`);
    if (!r1.ok) assertEqual(r1.errorCode, 'INVALID_PRODUCTS_TYPE', 'expected INVALID_PRODUCTS_TYPE');

    const r2 = resolveBatchProductsPayload({ items: badVal }, EXISTING_PRODUCTS, {
      allowStoreFallback: true,
    });
    assert(!r2.ok, `items=${String(badVal)} must fail`);
    if (!r2.ok) assertEqual(r2.errorCode, 'INVALID_ITEMS_TYPE', 'expected INVALID_ITEMS_TYPE');
  }
});

runTest('rejects non-object items inside products array', () => {
  const res = resolveBatchProductsPayload({ products: ['bad-item'] }, EXISTING_PRODUCTS);
  assert(!res.ok, 'non-object array entry must fail');
  if (!res.ok) {
    assertEqual(res.errorCode, 'INVALID_PRODUCT_ITEM', 'expected INVALID_PRODUCT_ITEM');
  }
});

runTest('rejects invalid single product values (array, primitive, empty object)', () => {
  for (const bad of [[{ Product_ID: 'KMS-1001' }], 'KMS-1001', null, 42]) {
    const r = resolveBatchProductsPayload({ product: bad }, EXISTING_PRODUCTS);
    assert(!r.ok, 'invalid single product must fail');
    if (!r.ok) assertEqual(r.errorCode, 'INVALID_SINGLE_PRODUCT', 'expected INVALID_SINGLE_PRODUCT');
  }
  const emptyObj = resolveBatchProductsPayload({ product: {} }, EXISTING_PRODUCTS);
  assert(!emptyObj.ok, 'empty single product object must fail');
  if (!emptyObj.ok) assertEqual(emptyObj.errorCode, 'EMPTY_SINGLE_PRODUCT', 'expected EMPTY_SINGLE_PRODUCT');
});

runTest('rejects unknown productIds and never invents matches', () => {
  const res = resolveBatchProductsPayload(
    { productIds: ['KMS-1001', 'KMS-UNKNOWN-999'] },
    EXISTING_PRODUCTS,
    { allowStoreFallback: true }
  );
  assert(!res.ok, 'unknown productIds must fail');
  if (!res.ok) {
    assertEqual(res.errorCode, 'UNKNOWN_PRODUCT_IDS', 'expected UNKNOWN_PRODUCT_IDS');
    assert(res.error.includes('KMS-UNKNOWN-999'), 'error message should identify unknown ID');
  }
});

runTest('rejects non-object top-level request body', () => {
  const res = resolveBatchProductsPayload(['KMS-1001'], EXISTING_PRODUCTS, {
    allowStoreFallback: true,
  });
  assert(!res.ok, 'array top-level body must fail');
  if (!res.ok) {
    assertEqual(res.errorCode, 'INVALID_REQUEST_BODY', 'expected INVALID_REQUEST_BODY');
  }
});

// --- 2. resolveProductIdsBatchPayload tests ---

runTest('resolveProductIdsBatchPayload validates exact productIds', () => {
  const res = resolveProductIdsBatchPayload(
    { productIds: ['KMS-1001', 'KMS-1002'] },
    EXISTING_PRODUCTS
  );
  assert(res.ok, 'expected ok=true');
  if (res.ok) {
    assertEqual(res.productIds.length, 2, '2 valid IDs');
    assertEqual(res.source, 'productIds', 'source should be productIds');
  }
});

runTest('resolveProductIdsBatchPayload normalizes products, items, and single product payloads', () => {
  const fromProducts = resolveProductIdsBatchPayload(
    { products: [{ product_id: 'KMS-1001' }] },
    EXISTING_PRODUCTS
  );
  assert(fromProducts.ok && fromProducts.productIds[0] === 'KMS-1001', 'products normalization');

  const fromItems = resolveProductIdsBatchPayload(
    { items: [{ productId: 'KMS-1002' }] },
    EXISTING_PRODUCTS
  );
  assert(fromItems.ok && fromItems.productIds[0] === 'KMS-1002', 'items normalization');

  const fromSingle = resolveProductIdsBatchPayload(
    { product: { Product_ID: 'KMS-1001' } },
    EXISTING_PRODUCTS
  );
  assert(fromSingle.ok && fromSingle.productIds[0] === 'KMS-1001', 'single product normalization');
});

runTest('resolveProductIdsBatchPayload rejects unknown IDs, empty arrays, and wrong types', () => {
  const unknown = resolveProductIdsBatchPayload({ productIds: ['NOPE'] }, EXISTING_PRODUCTS);
  assert(!unknown.ok && unknown.errorCode === 'UNKNOWN_PRODUCT_IDS', 'unknown ID rejected');

  const empty = resolveProductIdsBatchPayload({ productIds: [] }, EXISTING_PRODUCTS);
  assert(!empty.ok && empty.errorCode === 'EMPTY_PRODUCT_IDS_ARRAY', 'empty productIds rejected');

  const wrongType = resolveProductIdsBatchPayload({ productIds: 'KMS-1001' }, EXISTING_PRODUCTS);
  assert(!wrongType.ok && wrongType.errorCode === 'INVALID_PRODUCT_IDS_TYPE', 'non-array rejected');

  const missingKey = resolveProductIdsBatchPayload({ confirmed: true }, EXISTING_PRODUCTS);
  assert(!missingKey.ok && missingKey.errorCode === 'MISSING_PRODUCT_IDS', 'missing payload rejected');

  const badElement = resolveProductIdsBatchPayload({ productIds: [1234] }, EXISTING_PRODUCTS);
  assert(!badElement.ok && badElement.errorCode === 'INVALID_PRODUCT_ID_ELEMENT', 'numeric ID element rejected');
});

// --- 3. Google Apps Script Code.gs VM tests ---

function loadAppsScriptSandbox() {
  const headers = [
    'Product_ID',
    'Product_Name',
    'SKU',
    'Category',
    'Brand',
    'MRP',
    'Retail_Price',
    'Mechanic_Price',
    'Purchase_Price',
    'Current_Stock',
    'Minimum_Stock',
    'Status',
    'Image_URL',
    'Zoho_Item_ID',
  ];
  const rows: unknown[][] = [
    [...headers],
    [
      'KMS-1001',
      'Clutch Plate Set Pulsar 150',
      'CL-PUL-150',
      'Clutch',
      'Bajaj',
      480,
      450,
      410,
      340,
      12,
      4,
      'ACTIVE',
      '',
      '',
    ],
    [
      'KMS-1002',
      'Brake Shoe Activa Rear',
      'BS-ACT-RR',
      'Brakes',
      'Honda',
      240,
      220,
      195,
      150,
      25,
      5,
      'ACTIVE',
      '',
      '',
    ],
  ];

  const makeRange = (r: number, c: number, numRows = 1, numCols = 1) => ({
    getValues() {
      const out: unknown[][] = [];
      for (let rr = 0; rr < numRows; rr++) {
        const line: unknown[] = [];
        for (let cc = 0; cc < numCols; cc++) {
          line.push(rows[r - 1 + rr]?.[c - 1 + cc] ?? '');
        }
        out.push(line);
      }
      return out;
    },
    setValue(v: unknown) {
      rows[r - 1][c - 1] = v;
      return this;
    },
    setValues(vals: unknown[][]) {
      for (let rr = 0; rr < vals.length; rr++) {
        for (let cc = 0; cc < vals[rr].length; cc++) {
          rows[r - 1 + rr][c - 1 + cc] = vals[rr][cc];
        }
      }
      return this;
    },
    setBackground() {
      return this;
    },
    setFontColor() {
      return this;
    },
    setFontWeight() {
      return this;
    },
  });

  const sheetMock = {
    getLastRow: () => rows.length,
    getLastColumn: () => rows[0].length,
    getDataRange: () => makeRange(1, 1, rows.length, rows[0].length),
    getRange: (r: number, c: number, nr?: number, nc?: number) => makeRange(r, c, nr ?? 1, nc ?? 1),
    appendRow: (arr: unknown[]) => rows.push([...arr]),
    setFrozenRows: () => undefined,
  };

  const sandbox: Record<string, unknown> = {
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (name: string) => (name === 'PRODUCTS' ? sheetMock : null),
        insertSheet: () => sheetMock,
      }),
      flush: () => undefined,
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: () => 'test-secret',
        setProperty: () => undefined,
      }),
    },
    DriveApp: {
      getFoldersByName: () => ({ hasNext: () => false }),
      createFolder: () => ({ createFile: () => ({ getUrl: () => 'https://drive.example/backup.json' }) }),
    },
    MimeType: { PLAIN_TEXT: 'text/plain' },
    console,
  };

  const codePath = path.resolve(process.cwd(), 'google-apps-script/Code.gs');
  const code = fs.readFileSync(codePath, 'utf8');
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox);
  // Override verifyToken in sandbox for isolated unit testing of batch handlers
  vm.runInContext(
    "verifyToken = function() { return { userId: 'U-1', username: 'owner', role: 'OWNER' }; };",
    sandbox
  );

  return { sandbox, rows };
}

runTest('Apps Script Code.gs rejects missing/empty/invalid batch payloads without silent [] conversion', () => {
  const { sandbox, rows } = loadAppsScriptSandbox();
  const handleSync = sandbox.handleSyncProductsBatch as (t: string, b: unknown) => Record<string, unknown>;
  const handleCat = sandbox.handleUpdateProductsCategoryBatch as (t: string, b: unknown) => Record<string, unknown>;
  const handleMech = sandbox.handleUpdateMechanicPricesBatch as (t: string, b: unknown) => Record<string, unknown>;

  for (const badBody of [{}, { products: [] }, { products: 'abc' }, { products: null }, { items: [] }, { product: [] }]) {
    const rSync = handleSync('tok', badBody);
    assert(rSync.ok === false, `handleSyncProductsBatch should fail for ${JSON.stringify(badBody)}`);

    const rCat = handleCat('tok', { targetCategory: 'Clutch', ...(badBody as object) });
    assert(rCat.ok === false, `handleUpdateProductsCategoryBatch should fail for ${JSON.stringify(badBody)}`);

    const rMech = handleMech('tok', badBody);
    assert(rMech.ok === false, `handleUpdateMechanicPricesBatch should fail for ${JSON.stringify(badBody)}`);
  }

  // Rejects unknown productIds in category batch & sync batch
  const badIdsSync = handleSync('tok', { productIds: ['KMS-1001', 'NO-SUCH-ID'] });
  assert(badIdsSync.ok === false && badIdsSync.errorCode === 'UNKNOWN_PRODUCT_IDS', 'sync rejects unknown productIds');

  const badIdsCat = handleCat('tok', { targetCategory: 'Clutch', productIds: ['NO-SUCH-ID'] });
  assert(badIdsCat.ok === false && badIdsCat.errorCode === 'UNKNOWN_PRODUCT_IDS', 'category rejects unknown productIds');

  // Rejects bare productIds for mechanic price batch (prices required)
  const badIdsMech = handleMech('tok', { productIds: ['KMS-1001'] });
  assert(badIdsMech.ok === false && badIdsMech.errorCode === 'PRODUCT_IDS_UNSUPPORTED', 'mechanic price rejects bare productIds');

  // Ensure existing row MRP & prices remained completely untouched
  assertEqual(rows[1][5], 480, 'row 1 MRP untouched');
  assertEqual(rows[2][5], 240, 'row 2 MRP untouched');
});

runTest('Apps Script Code.gs normalizes items and single product in handleSyncProductsBatch and preserves MRP', () => {
  const { sandbox, rows } = loadAppsScriptSandbox();
  const handleSync = sandbox.handleSyncProductsBatch as (t: string, b: unknown) => Record<string, unknown>;

  const fromItems = handleSync('tok', {
    items: [{ product_id: 'KMS-1001', sku: 'CL-PUL-150' }],
    preserveExistingFields: true,
  });
  assert(fromItems.ok === true, 'handleSyncProductsBatch accepts items array');
  assertEqual(fromItems.unchanged, 1, 'unchanged count should be 1');

  const fromSingle = handleSync('tok', {
    product: { Product_ID: 'KMS-1002', SKU: 'BS-ACT-RR' },
    preserveExistingFields: true,
  });
  assert(fromSingle.ok === true, 'handleSyncProductsBatch accepts single product');
  assertEqual(fromSingle.unchanged, 1, 'unchanged count should be 1');

  assertEqual(rows[1][5], 480, 'row 1 MRP preserved');
  assertEqual(rows[2][5], 240, 'row 2 MRP preserved');
  assertEqual(rows.length, 3, 'no extra rows added');
});

console.log(`\nAll ${passedTests} productBatchPayload & Code.gs tests passed.`);
