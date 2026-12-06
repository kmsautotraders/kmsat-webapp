import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildMrpRecoveryPlan,
  createMrpRecoveryBackup,
  applyMrpRecovery,
  rollbackMrpRecovery,
  parseSheetMrp,
  type ProductRecord,
  type SheetProductRow,
} from './mrpRecovery.ts';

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

function generateMock448Products(): { kmsProducts: ProductRecord[]; sheetRows: SheetProductRow[] } {
  const kmsProducts: ProductRecord[] = [];
  const sheetRows: SheetProductRow[] = [];

  for (let i = 1; i <= 448; i++) {
    const pad = String(i).padStart(4, '0');
    const pid = `PRD-${pad}`;
    const sku = `SKU-${pad}`;
    const name = `Spare Part Item ${i}`;
    const kmsMrp = 100 + i * 5;
    // Every odd item has an updated sheet MRP, every even item remains unchanged
    const sheetMrp = i % 2 === 1 ? kmsMrp + 25 : kmsMrp;

    kmsProducts.push({
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: i % 3 === 0 ? 'Engine' : i % 3 === 1 ? 'Brakes' : 'Electrical',
      Brand: 'Bajaj Genuine',
      MRP: kmsMrp,
      Retail_Price: kmsMrp - 20,
      Mechanic_Price: kmsMrp - 40,
      Purchase_Price: kmsMrp - 70,
      Current_Stock: 10 + (i % 50),
      Minimum_Stock: 5,
      Status: 'ACTIVE',
      Image_URL: `https://drive.google.com/thumbnail?id=file_${i}`,
    });

    sheetRows.push({
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: i % 3 === 0 ? 'Engine' : i % 3 === 1 ? 'Brakes' : 'Electrical',
      Brand: 'Bajaj Genuine',
      MRP: sheetMrp,
      Retail_Price: kmsMrp - 20,
      Mechanic_Price: kmsMrp - 40,
      Purchase_Price: kmsMrp - 70,
      Current_Stock: 10 + (i % 50),
      Minimum_Stock: 5,
      Status: 'ACTIVE',
      Image_URL: `https://drive.google.com/thumbnail?id=file_${i}`,
    });
  }

  return { kmsProducts, sheetRows };
}

let passedTests = 0;
function runTest(name: string, fn: () => void): void {
  fn();
  passedTests++;
  console.log(`PASS: ${name}`);
}

const testTmpDir = path.resolve(os.tmpdir(), `kms-mrp-tests-${Date.now()}`);
if (!fs.existsSync(testTmpDir)) {
  fs.mkdirSync(testTmpDir, { recursive: true });
}

// 1. parseSheetMrp tests
runTest('parseSheetMrp accepts valid numbers, strings, currency symbols and rounds to 2 decimals', () => {
  const p1 = parseSheetMrp(450);
  assert(p1.ok && p1.mrp === 450, 'plain number 450');

  const p2 = parseSheetMrp(' ₹ 450.50 ');
  assert(p2.ok && p2.mrp === 450.5, 'currency string with symbol');

  const p3 = parseSheetMrp('Rs. 1,200.75');
  assert(p3.ok && p3.mrp === 1200.75, 'Rs. with comma');

  // Rejections
  assert(!parseSheetMrp(0).ok, 'zero must be rejected');
  assert(!parseSheetMrp(-25).ok, 'negative must be rejected');
  assert(!parseSheetMrp('abc').ok, 'non-numeric string rejected');
  assert(!parseSheetMrp(null).ok, 'null rejected');
  assert(!parseSheetMrp(undefined).ok, 'undefined rejected');
  assert(!parseSheetMrp('').ok, 'empty string rejected');
  assert(!parseSheetMrp(NaN).ok, 'NaN rejected');
});

// 2. All 448 products clean match
runTest('All 448 products match cleanly with exact Product_ID and verified SKUs', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(plan.ok, 'plan must be ok');
  assert(plan.canApply, 'plan canApply must be true');
  assertEqual(plan.summary.totalKmsProducts, 448, '448 KMS products');
  assertEqual(plan.summary.totalSheetProducts, 448, '448 Sheet products');
  assertEqual(plan.summary.matched, 448, '448 matched');
  assertEqual(plan.summary.rejected, 0, '0 rejected');
  assertEqual(plan.summary.unmatchedKms, 0, '0 unmatched KMS');
  assertEqual(plan.summary.unmatchedSheet, 0, '0 unmatched Sheet');
  assertEqual(plan.summary.toUpdate, 224, '224 odd items to update');
  assertEqual(plan.summary.unchanged, 224, '224 even items unchanged');
  assertEqual(plan.rejectedItems.length, 0, '0 rejected items');
  assertEqual(plan.blockingReasons.length, 0, '0 blocking reasons');
});

// 3. Duplicate Product_ID in Google Sheets rejected
runTest('Duplicate Product_ID in Google Sheets rows is rejected and halts apply', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  // Duplicate PRD-0005 at row 10
  sheetRows[9] = { ...sheetRows[4] };

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok, 'plan must not be ok');
  assert(!plan.canApply, 'canApply must be false');
  assert(plan.summary.rejected > 0, 'must have rejected items');
  assert(
    plan.blockingReasons.some((r) => r.includes('Duplicate Product_ID "PRD-0005" in Google Sheets')),
    'must state duplicate Product_ID'
  );
});

// 4. Duplicate Product_ID in KMS inventory rejected
runTest('Duplicate Product_ID in KMS products is rejected', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  kmsProducts[1] = { ...kmsProducts[0] };

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'cannot apply on local duplicate ID');
  assert(
    plan.blockingReasons.some((r) => r.includes('Duplicate Product_ID "PRD-0001" in KMS inventory')),
    'states duplicate KMS ID'
  );
});

// 5. Missing Product_ID in Sheet rejected (never invented)
runTest('Missing Product_ID in Google Sheet row is strictly rejected and never invented', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  delete sheetRows[2].Product_ID;

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'cannot apply on missing Sheet Product_ID');
  assert(
    plan.rejectedItems.some((it) => it.reason.includes('Missing Product_ID in Google Sheets')),
    'rejects with missing Product_ID message'
  );
});

// 6. Duplicate SKUs in Sheet rejected
runTest('Duplicate SKUs in Google Sheet rows are rejected', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  sheetRows[10].SKU = sheetRows[5].SKU;

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'cannot apply with duplicate SKUs in Sheet');
  assert(
    plan.blockingReasons.some((r) => r.includes('Duplicate SKU') && r.includes('detected 2 times in Google Sheets')),
    'states duplicate SKU'
  );
});

// 7. Invalid MRP in Sheet rejected
runTest('Invalid MRP values (negative, zero, NaN, empty) are rejected', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  sheetRows[10].MRP = -50;
  sheetRows[11].MRP = 0;
  sheetRows[12].MRP = 'not-a-number';

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'cannot apply with invalid MRPs');
  assert(plan.rejectedItems.length >= 3, 'at least 3 rejected items');
});

// 8. SKU mismatch between Sheet and KMS rejected
runTest('SKU mismatch between Google Sheets and KMS product is rejected', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  sheetRows[0].SKU = 'SKU-TAMPERED-001';

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'cannot apply with SKU mismatch');
  assert(
    plan.rejectedItems.some((it) => it.reason.includes('SKU mismatch for Product_ID "PRD-0001"')),
    'reports exact SKU mismatch'
  );
});

// 9. Partial Sheet responses (< 448 products) stopped with clear error
runTest('Partial Sheet responses (e.g. 165 rows instead of 448) are stopped immediately', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const partialSheet = sheetRows.slice(0, 165);

  const plan = buildMrpRecoveryPlan(kmsProducts, partialSheet, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'partial Sheet response cannot apply');
  assert(
    plan.blockingReasons.some((r) => r.includes('Incomplete Google Sheets response: expected at least 448 products, but received 165')),
    'reports incomplete count error'
  );
});

// 10. Public or unauthenticated source method rejected
runTest('Public or unauthenticated source method is rejected', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();

  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'public_products_endpoint',
    expectedCount: 448,
  });

  assert(!plan.ok && !plan.canApply, 'unauthenticated source method rejected');
  assert(
    plan.blockingReasons.some((r) => r.includes('strictly requires the authenticated "getOwnerProducts" action')),
    'reports getOwnerProducts requirement'
  );
});

// 11. Backup creation failure aborts apply without touching any product
runTest('Backup creation failure aborts apply without touching any product', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  const productsCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];
  const invalidBackupsDir = '/dev/null/not-a-directory';

  const result = applyMrpRecovery({
    products: productsCopy,
    plan,
    backupsDir: invalidBackupsDir,
    confirmed: true,
  });

  assert(!result.ok, 'must return ok=false');
  assert(result.error && result.error.includes('Aborting MRP recovery because backup creation failed'), 'aborts due to backup failure');
  assertEqual(productsCopy[0].MRP, kmsProducts[0].MRP, 'PRD-0001 MRP untouched');
  assertEqual(productsCopy[1].MRP, kmsProducts[1].MRP, 'PRD-0002 MRP untouched');
});

// 12. Apply updates ONLY MRP on all 448 products and leaves all other fields intact
runTest('Apply updates ONLY MRP on all 448 products and leaves all other fields strictly untouched', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  const productsCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];
  const initialDeepCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];

  let savedData: ProductRecord[] = [];
  const result = applyMrpRecovery({
    products: productsCopy,
    plan,
    backupsDir: testTmpDir,
    confirmed: true,
    saveStoreFn: (prods) => {
      savedData = JSON.parse(JSON.stringify(prods));
    },
    loadStoreFn: () => JSON.parse(JSON.stringify(savedData)),
  });

  assert(result.ok, 'apply result must be ok');
  assert(result.verificationPassed, 'verification passed must be true');
  assertEqual(result.updated, 224, '224 updated');
  assertEqual(result.unchanged, 224, '224 unchanged');
  assertEqual(result.failed, 0, '0 failed');
  assertEqual(result.totalVerified, 448, '448 total verified');
  assert(Boolean(result.backupFileName), 'backupFileName present');

  // Verify all 448 products in memory and saved store
  for (let i = 0; i < 448; i++) {
    const updatedProd = productsCopy[i];
    const initialProd = initialDeepCopy[i];
    const sheetRow = sheetRows[i];

    // MRP must match Sheet MRP exactly
    assertEqual(updatedProd.MRP, Number(sheetRow.MRP), `Item ${i + 1} MRP updated to Sheet MRP`);

    // EVERY OTHER FIELD must be strictly identical
    assertEqual(updatedProd.Product_ID, initialProd.Product_ID, `Item ${i + 1} Product_ID preserved`);
    assertEqual(updatedProd.Product_Name, initialProd.Product_Name, `Item ${i + 1} Product_Name preserved`);
    assertEqual(updatedProd.SKU, initialProd.SKU, `Item ${i + 1} SKU preserved`);
    assertEqual(updatedProd.Category, initialProd.Category, `Item ${i + 1} Category preserved`);
    assertEqual(updatedProd.Brand, initialProd.Brand, `Item ${i + 1} Brand preserved`);
    assertEqual(updatedProd.Retail_Price, initialProd.Retail_Price, `Item ${i + 1} Retail_Price preserved`);
    assertEqual(updatedProd.Mechanic_Price, initialProd.Mechanic_Price, `Item ${i + 1} Mechanic_Price preserved`);
    assertEqual(updatedProd.Purchase_Price, initialProd.Purchase_Price, `Item ${i + 1} Purchase_Price preserved`);
    assertEqual(updatedProd.Current_Stock, initialProd.Current_Stock, `Item ${i + 1} Current_Stock preserved`);
    assertEqual(updatedProd.Minimum_Stock, initialProd.Minimum_Stock, `Item ${i + 1} Minimum_Stock preserved`);
    assertEqual(updatedProd.Status, initialProd.Status, `Item ${i + 1} Status preserved`);
    assertEqual(updatedProd.Image_URL, initialProd.Image_URL, `Item ${i + 1} Image_URL preserved`);
  }
});

// 13. Apply verification failure caught and reported
runTest('Apply verification failure is caught and reported when read-back does not match', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  const productsCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];

  const result = applyMrpRecovery({
    products: productsCopy,
    plan,
    backupsDir: testTmpDir,
    confirmed: true,
    // Simulate corrupted disk read-back where MRP reverted to 0
    loadStoreFn: () => productsCopy.map((p) => ({ ...p, MRP: 0 })),
  });

  assert(!result.ok, 'apply must fail when read-back verification fails');
  assert(!result.verificationPassed, 'verificationPassed must be false');
  assert(result.failed > 0, 'must report failed items');
});

// 14. Rollback restores previous MRP values using exact Product_ID
runTest('Rollback restores previous MRP values using exact Product_ID and leaves all other fields intact', () => {
  const { kmsProducts, sheetRows } = generateMock448Products();
  const plan = buildMrpRecoveryPlan(kmsProducts, sheetRows, {
    sourceMethod: 'getOwnerProducts',
    expectedCount: 448,
  });

  const productsCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];
  const initialDeepCopy = JSON.parse(JSON.stringify(kmsProducts)) as ProductRecord[];

  let savedData: ProductRecord[] = [];
  const applyRes = applyMrpRecovery({
    products: productsCopy,
    plan,
    backupsDir: testTmpDir,
    confirmed: true,
    saveStoreFn: (prods) => {
      savedData = JSON.parse(JSON.stringify(prods));
    },
    loadStoreFn: () => JSON.parse(JSON.stringify(savedData)),
  });

  assert(applyRes.ok, 'apply must succeed');
  assert(productsCopy[0].MRP !== initialDeepCopy[0].MRP, 'PRD-0001 MRP changed by apply');

  // Now execute Rollback
  const rollbackRes = rollbackMrpRecovery({
    products: productsCopy,
    backupIdOrFile: applyRes.backupFileName,
    backupsDir: testTmpDir,
    confirmed: true,
    saveStoreFn: (prods) => {
      savedData = JSON.parse(JSON.stringify(prods));
    },
    loadStoreFn: () => JSON.parse(JSON.stringify(savedData)),
  });

  assert(rollbackRes.ok, 'rollback must succeed');
  assert(rollbackRes.verificationPassed, 'rollback verification passed');
  assertEqual(rollbackRes.restored, 224, '224 restored items');

  // Verify all 448 products restored exactly to initial state
  for (let i = 0; i < 448; i++) {
    assertEqual(productsCopy[i].MRP, initialDeepCopy[i].MRP, `Item ${i + 1} MRP restored to pre-apply value`);
    assertEqual(productsCopy[i].Retail_Price, initialDeepCopy[i].Retail_Price, `Item ${i + 1} Retail_Price intact`);
    assertEqual(productsCopy[i].Mechanic_Price, initialDeepCopy[i].Mechanic_Price, `Item ${i + 1} Mechanic_Price intact`);
    assertEqual(productsCopy[i].Current_Stock, initialDeepCopy[i].Current_Stock, `Item ${i + 1} Current_Stock intact`);
  }
});

// Clean up temporary test files
try {
  fs.rmSync(testTmpDir, { recursive: true, force: true });
} catch {
  // Ignore cleanup failure in temp dir
}

console.log(`\nAll ${passedTests} mrpRecovery tests passed successfully.`);
