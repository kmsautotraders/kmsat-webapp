import assert from 'node:assert/strict';
import {
  calculateWarrantyExpiry,
  isBatteryProduct,
  normalizeSerialNumber,
  parseBatchSerialInput,
  resolveWarrantyStatus,
} from './batterySerials.ts';
import {
  TransactionError,
  executeCancelSaleTransaction,
  executeDeletePurchaseTransaction,
  executeDeleteSaleTransaction,
  executeFinalizeDraftSaleTransaction,
  executePurchaseTransaction,
  executeSaleTransaction,
  executeUpdateBatteryWarrantyTransaction,
  type BatteryTxStoreShape,
} from './batterySerialTransactions.ts';

function createFixtureStore(): BatteryTxStoreShape {
  return {
    PRODUCTS: [
      {
        Product_ID: 'PRD-BAT-1',
        Product_Name: 'Amaron Pro Bike Rider 12V 4Ah Battery',
        SKU: 'AMR-PR-APBTZ4L',
        Category: 'Batteries',
        Brand: 'Amaron',
        MRP: 1350,
        Retail_Price: 1200,
        Mechanic_Price: 1050,
        Purchase_Price: 880,
        Current_Stock: 0,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '/uploads/amaron-4ah.jpg',
      },
      {
        Product_ID: 'PRD-OIL-1',
        Product_Name: 'Castrol Activ 4T 20W40 Engine Oil 1L',
        SKU: 'CST-ACT-1L',
        Category: 'Engine Oils',
        Brand: 'Castrol',
        MRP: 420,
        Retail_Price: 380,
        Mechanic_Price: 340,
        Purchase_Price: 295,
        Current_Stock: 10,
        Minimum_Stock: 3,
        Status: 'ACTIVE',
      },
      {
        Product_ID: 'PRD-TYRE-1',
        Product_Name: 'MRF Nylogrip Zapper 90/90-12 Tyre',
        SKU: 'MRF-ZAP-90',
        Category: 'Tyres',
        Brand: 'MRF',
        MRP: 1650,
        Retail_Price: 1500,
        Mechanic_Price: 1350,
        Purchase_Price: 1180,
        Current_Stock: 6,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
      },
      {
        Product_ID: 'PRD-ACC-1',
        Product_Name: 'Heavy Brass Battery Terminal Clamp Set',
        SKU: 'ACC-CLAMP-01',
        Category: 'Electricals',
        Brand: 'Uno Minda',
        MRP: 140,
        Retail_Price: 120,
        Mechanic_Price: 95,
        Purchase_Price: 65,
        Current_Stock: 15,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
      },
    ],
    USERS: [
      {
        User_ID: 'USR-CUST-1',
        Username: 'ramesh',
        Full_Name: 'Ramesh Kumar',
        Phone: '9876543210',
        Role: 'CUSTOMER',
        Customer_Code: 'KMS-C-1001',
        Active: true,
      },
    ],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    BATTERY_SERIALS: [],
    BATTERY_SERIAL_AUDIT: [],
    SETTINGS: {
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
    },
  };
}

let passed = 0;
function test(name: string, fn: () => void) {
  try {
    fn();
    passed += 1;
    console.log(`PASS: ${name}`);
  } catch (err) {
    console.error(`FAIL: ${name}`);
    throw err;
  }
}

test('1. Battery detection tracks batteries only and excludes oils, tyres, and battery accessories', () => {
  assert.equal(isBatteryProduct({ Product_Name: 'Amaron 12V 4Ah Battery', Category: 'Batteries' }), true);
  assert.equal(isBatteryProduct({ Product_Name: 'Exide Xplore 12XL5L-B', Category: 'Battery' }), true);
  assert.equal(isBatteryProduct({ Product_Name: 'Castrol Activ 20W40', Category: 'Engine Oils' }), false);
  assert.equal(isBatteryProduct({ Product_Name: 'MRF Zapper 90/90-12', Category: 'Tyres' }), false);
  assert.equal(isBatteryProduct({ Product_Name: 'Brass Battery Terminal Clamp', Category: 'Electricals' }), false);
  assert.equal(isBatteryProduct({ Product_Name: 'Battery Charger 12V', Category: 'Tools' }), false);
  assert.equal(isBatteryProduct({ Product_Name: 'Distilled Battery Water 1L', Category: 'Consumables' }), false);
});

test('2. Purchase requires exact 1 unique serial per battery unit, rejects duplicates, and stores all required fields + audit', () => {
  const store = createFixtureStore();

  // Missing serials rejected
  assert.throws(
    () =>
      executePurchaseTransaction(store, {
        productId: 'PRD-BAT-1',
        quantity: 2,
        purchasePrice: 880,
        supplierName: 'Amaron Distributors',
        invoiceNo: 'PUR-BAT-01',
        serialNumbers: ['AMR-001'],
        performedBy: 'owner',
      }),
    TransactionError
  );
  assert.equal(store.PRODUCTS[0].Current_Stock, 0);
  assert.equal(store.BATTERY_SERIALS.length, 0);

  // Duplicate inside same purchase rejected
  assert.throws(
    () =>
      executePurchaseTransaction(store, {
        productId: 'PRD-BAT-1',
        quantity: 2,
        purchasePrice: 880,
        supplierName: 'Amaron Distributors',
        invoiceNo: 'PUR-BAT-01',
        serialNumbers: ['amr-001', 'AMR-001'],
        performedBy: 'owner',
      }),
    (err: unknown) => err instanceof TransactionError && err.status === 409
  );
  assert.equal(store.PRODUCTS[0].Current_Stock, 0);

  // Valid battery purchase succeeds
  const res = executePurchaseTransaction(store, {
    productId: 'PRD-BAT-1',
    quantity: 2,
    purchasePrice: 890,
    supplierName: 'Sri Balaji Batteries',
    invoiceNo: 'PUR-BAT-01',
    purchaseDate: '2026-03-10',
    brand: 'Amaron',
    warrantyMonths: 24,
    serialNumbers: ['amr-2026-001', 'AMR-2026-002'],
    performedBy: 'owner',
  });
  assert.equal(res.currentStock, 2);
  assert.equal(res.serialsCreated.length, 2);
  assert.equal(store.BATTERY_SERIALS.length, 2);

  const rec = store.BATTERY_SERIALS.find((s) => s.Serial_Number === 'AMR-2026-001')!;
  assert.equal(rec.Product_ID, 'PRD-BAT-1');
  assert.equal(rec.SKU, 'AMR-PR-APBTZ4L');
  assert.equal(rec.Brand, 'Amaron');
  assert.equal(rec.Purchase_Invoice_Number, 'PUR-BAT-01');
  assert.equal(rec.Purchase_Date, '2026-03-10');
  assert.equal(rec.Supplier, 'Sri Balaji Batteries');
  assert.equal(rec.Purchase_Price, 890);
  assert.equal(rec.Stock_Status, 'IN_STOCK');
  assert.equal(rec.Warranty_Months, 24);
  assert.equal(store.BATTERY_SERIAL_AUDIT.length, 2);
  assert.equal(store.BATTERY_SERIAL_AUDIT[0].Action, 'PURCHASE_ADDED');

  // Re-using an existing serial in another purchase is rejected
  assert.throws(
    () =>
      executePurchaseTransaction(store, {
        productId: 'PRD-BAT-1',
        quantity: 1,
        purchasePrice: 890,
        supplierName: 'Another Supplier',
        invoiceNo: 'PUR-BAT-02',
        serialNumbers: ['AMR-2026-001'],
        performedBy: 'owner',
      }),
    (err: unknown) => err instanceof TransactionError && err.status === 409
  );
  assert.equal(store.PRODUCTS[0].Current_Stock, 2);
});

test('3. Oils, tyres, and battery clamps purchase & sell normally without serial numbers', () => {
  const store = createFixtureStore();
  const oilPur = executePurchaseTransaction(store, {
    productId: 'PRD-OIL-1',
    quantity: 5,
    purchasePrice: 295,
    supplierName: 'Castrol Depot',
    invoiceNo: 'PUR-OIL-01',
    performedBy: 'owner',
  });
  assert.equal(oilPur.currentStock, 15);
  assert.equal(store.BATTERY_SERIALS.length, 0);

  const nonBatSale = executeSaleTransaction(store, {
    items: [
      { productId: 'PRD-OIL-1', quantity: 2 },
      { productId: 'PRD-TYRE-1', quantity: 1 },
      { productId: 'PRD-ACC-1', quantity: 2 },
    ],
    buyerType: 'CUSTOMER',
    buyerName: 'Walk-in',
    paymentMode: 'CASH',
    performedBy: 'owner',
  });
  assert.equal(nonBatSale.sale.Status, 'FINALIZED');
  assert.equal(store.BATTERY_SERIALS.length, 0);
  assert.equal(store.PRODUCTS.find((p) => p.Product_ID === 'PRD-OIL-1')!.Current_Stock, 13);
  assert.equal(store.PRODUCTS.find((p) => p.Product_ID === 'PRD-TYRE-1')!.Current_Stock, 5);
  assert.equal(store.PRODUCTS.find((p) => p.Product_ID === 'PRD-ACC-1')!.Current_Stock, 13);
});

test('4. Draft invoices do NOT reserve or sell serials; Finalize transitions IN_STOCK -> SOLD with warranty and customer details', () => {
  const store = createFixtureStore();
  executePurchaseTransaction(store, {
    productId: 'PRD-BAT-1',
    quantity: 2,
    purchasePrice: 880,
    supplierName: 'Sri Balaji Batteries',
    invoiceNo: 'PUR-B-10',
    brand: 'Amaron',
    warrantyMonths: 24,
    serialNumbers: ['BAT-SN-101', 'BAT-SN-102'],
    performedBy: 'owner',
  });

  // Create DRAFT invoice
  const draft = executeSaleTransaction(store, {
    status: 'DRAFT',
    items: [{ productId: 'PRD-BAT-1', quantity: 1, warrantyMonths: 36 }],
    buyerType: 'CUSTOMER',
    buyerName: 'Ramesh Kumar',
    buyerPhone: '9876543210',
    paymentMode: 'UPI',
    invoiceNo: 'KMS-DRF-9001',
    performedBy: 'owner',
  });

  assert.equal(draft.sale.Status, 'DRAFT');
  assert.equal(draft.sale.Points_Earned, 0);
  assert.equal(store.PRODUCTS[0].Current_Stock, 2); // Unchanged by draft
  assert.equal(store.BATTERY_SERIALS.every((s) => s.Stock_Status === 'IN_STOCK'), true);

  // Another finalized sale can still sell BAT-SN-101 because Draft did NOT reserve it!
  const directSale = executeSaleTransaction(store, {
    status: 'FINALIZED',
    items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['BAT-SN-101'], warrantyMonths: 24 }],
    buyerType: 'CUSTOMER',
    buyerName: 'Suresh',
    buyerPhone: '9123456789',
    paymentMode: 'CASH',
    invoiceNo: 'KMS-INV-5001',
    saleDate: '2026-04-01',
    performedBy: 'owner',
  });
  assert.equal(directSale.sale.Status, 'FINALIZED');
  assert.equal(store.PRODUCTS[0].Current_Stock, 1);

  // Attempting to finalize draft with already-sold BAT-SN-101 is blocked cleanly!
  assert.throws(
    () =>
      executeFinalizeDraftSaleTransaction(store, draft.sale.Sale_ID, {
        items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['BAT-SN-101'], warrantyMonths: 36 }],
        performedBy: 'owner',
      }),
    (err: unknown) => err instanceof TransactionError && err.status === 409
  );
  // Draft still untouched after failed finalize rollback
  assert.equal(store.SALES.find((s) => s.Sale_ID === draft.sale.Sale_ID)!.Status, 'DRAFT');

  // Finalize draft with available BAT-SN-102 + 36m warranty
  const finalized = executeFinalizeDraftSaleTransaction(store, draft.sale.Sale_ID, {
    items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['BAT-SN-102'], warrantyMonths: 36 }],
    saleDate: '2026-04-05',
    performedBy: 'owner',
  });
  assert.equal(finalized.sale.Status, 'FINALIZED');
  assert.equal(store.PRODUCTS[0].Current_Stock, 0);

  const sn102 = store.BATTERY_SERIALS.find((s) => s.Serial_Number === 'BAT-SN-102')!;
  assert.equal(sn102.Stock_Status, 'SOLD');
  assert.equal(sn102.Sale_Invoice_Number, finalized.sale.Invoice_No);
  assert.equal(sn102.Sale_Date, '2026-04-05');
  assert.equal(sn102.Customer_Name, 'Ramesh Kumar');
  assert.equal(sn102.Customer_Mobile, '9876543210');
  assert.equal(sn102.Warranty_Months, 36);
  assert.equal(sn102.Warranty_Expiry_Date, '2029-04-05');

  // Printable/stored SaleItem carries serial numbers & warranty details
  assert.deepEqual(finalized.saleItems[0].Serial_Numbers, ['BAT-SN-102']);
  assert.equal(finalized.saleItems[0].Warranty_Months, 36);
  assert.equal(finalized.saleItems[0].Warranty_Expiry_Date, '2029-04-05');
});

test('5. Cancelled sales restore serial numbers to IN_STOCK, restore stock, log audit, and allow resale', () => {
  const store = createFixtureStore();
  executePurchaseTransaction(store, {
    productId: 'PRD-BAT-1',
    quantity: 1,
    purchasePrice: 880,
    supplierName: 'Exide',
    invoiceNo: 'PUR-X-1',
    serialNumbers: ['SN-RESTORE-1'],
    warrantyMonths: 18,
    performedBy: 'owner',
  });

  const sold = executeSaleTransaction(store, {
    items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['SN-RESTORE-1'], warrantyMonths: 18 }],
    buyerType: 'CUSTOMER',
    buyerName: 'Anil',
    buyerPhone: '9000011111',
    paymentMode: 'CASH',
    invoiceNo: 'KMS-INV-77',
    saleDate: '2026-01-31',
    performedBy: 'owner',
  });
  assert.equal(store.PRODUCTS[0].Current_Stock, 0);
  assert.equal(store.BATTERY_SERIALS[0].Stock_Status, 'SOLD');
  assert.equal(store.BATTERY_SERIALS[0].Warranty_Expiry_Date, '2027-07-31');

  // Cancel the invoice
  const cancelled = executeCancelSaleTransaction(store, sold.sale.Sale_ID, 'owner');
  assert.equal(cancelled.sale.Status, 'CANCELLED');
  assert.equal(cancelled.restoredSerialCount, 1);
  assert.equal(store.PRODUCTS[0].Current_Stock, 1);

  const restored = store.BATTERY_SERIALS[0];
  assert.equal(restored.Stock_Status, 'IN_STOCK');
  assert.equal(restored.Sale_Invoice_Number, undefined);
  assert.equal(restored.Customer_Name, undefined);
  assert.equal(restored.Warranty_Expiry_Date, undefined);
  assert.equal(store.BATTERY_SERIAL_AUDIT[0].Action, 'SALE_CANCELLED_RESTORED');

  // Delete purchase is blocked while sold, allowed once cancelled/IN_STOCK
  const resold = executeSaleTransaction(store, {
    items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['SN-RESTORE-1'], warrantyMonths: 24 }],
    buyerType: 'CUSTOMER',
    buyerName: 'Karthik',
    buyerPhone: '9888877777',
    paymentMode: 'UPI',
    invoiceNo: 'KMS-INV-78',
    saleDate: '2026-02-01',
    performedBy: 'owner',
  });
  assert.throws(
    () => executeDeletePurchaseTransaction(store, store.PURCHASES[0].Purchase_ID, 'owner'),
    (err: unknown) => err instanceof TransactionError && err.status === 409
  );

  // Deleting finalized sale also restores serial
  const delSale = executeDeleteSaleTransaction(store, resold.sale.Sale_ID, 'owner');
  assert.equal(delSale.restoredSerialCount, 1);
  assert.equal(store.BATTERY_SERIALS[0].Stock_Status, 'IN_STOCK');

  // Now purchase deletion cleanly removes unsold serial
  const delPur = executeDeletePurchaseTransaction(store, store.PURCHASES[0].Purchase_ID, 'owner');
  assert.equal(delPur.removedSerialCount, 1);
  assert.equal(store.BATTERY_SERIALS.length, 0);
});

test('6. Warranty date math & expiry status and warranty edit audit logging', () => {
  assert.equal(calculateWarrantyExpiry('2024-02-29', 12), '2025-02-28');
  assert.equal(calculateWarrantyExpiry('2026-01-31', 1), '2026-02-28');
  assert.equal(calculateWarrantyExpiry('2026-01-15', 24), '2028-01-15');

  const ref = new Date('2026-06-15T12:00:00Z');
  assert.equal(resolveWarrantyStatus('2026-06-14', 'SOLD', ref).status, 'EXPIRED');
  assert.equal(resolveWarrantyStatus('2026-07-05', 'SOLD', ref).status, 'EXPIRING_SOON');
  assert.equal(resolveWarrantyStatus('2026-09-01', 'SOLD', ref).status, 'ACTIVE');
  assert.equal(resolveWarrantyStatus('2026-09-01', 'IN_STOCK', ref).status, 'NOT_ACTIVATED');

  const store = createFixtureStore();
  const pur = executePurchaseTransaction(store, {
    productId: 'PRD-BAT-1',
    quantity: 1,
    purchasePrice: 880,
    supplierName: 'Amaron',
    invoiceNo: 'PUR-W-1',
    serialNumbers: ['WAR-SN-1'],
    warrantyMonths: 12,
    performedBy: 'owner',
  });
  executeSaleTransaction(store, {
    items: [{ productId: 'PRD-BAT-1', quantity: 1, serialNumbers: ['WAR-SN-1'], warrantyMonths: 12 }],
    buyerType: 'CUSTOMER',
    buyerName: 'Divya',
    paymentMode: 'CASH',
    saleDate: '2026-05-01',
    performedBy: 'owner',
  });
  const updated = executeUpdateBatteryWarrantyTransaction(store, {
    serialId: pur.serialsCreated[0].Serial_ID,
    warrantyMonths: 36,
    performedBy: 'owner',
  });
  assert.equal(updated.Warranty_Months, 36);
  assert.equal(updated.Warranty_Expiry_Date, '2029-05-01');
  assert.equal(store.BATTERY_SERIAL_AUDIT[0].Action, 'WARRANTY_UPDATED');
});

test('7. Serial parsing & normalization helpers handle scanner output and batch text cleanly', () => {
  assert.equal(normalizeSerialNumber('  amr-2026 \t 01 '), 'AMR-2026 01');
  assert.deepEqual(
    parseBatchSerialInput('sn-001\nsn-002, sn-003;  SN-004 '),
    ['SN-001', 'SN-002', 'SN-003', 'SN-004']
  );
});

console.log(`\nAll ${passed} battery serial tracking test suites passed!`);
