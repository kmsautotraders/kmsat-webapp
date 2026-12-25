import {
  DEFAULT_PRICING_SETTINGS,
  calculateProductPricing,
  isSyntheticProductId,
  validateProductPricing,
  type PricingProductInput,
  type PricingSettingsConfig,
} from './automaticPricing.ts';
import {
  executeCancelSaleTransaction,
  executeDeleteSaleTransaction,
  executeSaleTransaction,
  type BatteryTxStoreShape,
} from './batterySerialTransactions.ts';
import {
  DEFAULT_LOYALTY_CONFIG,
  DEFAULT_LOYALTY_SLABS,
  buildOwnerMonthlyLoyaltyTable,
  computeMechanicWalletSnapshot,
  getMechanicMonthlyEligibleStats,
  previewMechanicInvoiceLoyalty,
  resolveQualifyingSlab,
} from './mechanicLoyalty.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) throw new Error(`Assertion failed: ${message}`);
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n  Expected: ${String(expected)}\n  Actual:   ${String(actual)}`);
  }
}

function assertClose(actual: number, expected: number, message: string): void {
  if (Math.abs(actual - expected) > 0.01) {
    throw new Error(`${message}\n  Expected: ${expected}\n  Actual:   ${actual}`);
  }
}

function buildTestStore(): BatteryTxStoreShape {
  return {
    PRODUCTS: [
      {
        Product_ID: 'PRD-OIL-01',
        Product_Name: 'Premium Engine Oil 1L',
        SKU: 'OIL-1L-01',
        Category: 'Engine Oil',
        MRP: 500,
        Purchase_Price: 300,
        Retail_Price: 450,
        Mechanic_Price: 400,
        Current_Stock: 50,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
      },
      {
        Product_ID: 'PRD-PAD-02',
        Product_Name: 'Front Brake Pad Set',
        SKU: 'PAD-02',
        Category: 'Brake Shoe',
        MRP: 2000,
        Purchase_Price: 1200,
        Retail_Price: 1850,
        Mechanic_Price: 1600,
        Current_Stock: 40,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
      },
      {
        Product_ID: 'PRD-LOW-03',
        Product_Name: 'Low Margin Filter',
        SKU: 'FLT-03',
        Category: 'Filter',
        MRP: 150,
        Purchase_Price: 100,
        Retail_Price: 130,
        Mechanic_Price: 104,
        Current_Stock: 25,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
      },
    ],
    USERS: [
      {
        User_ID: 'USR-MECH-1',
        Username: 'ramesh_mech',
        Full_Name: 'Ramesh Auto Works',
        Role: 'MECHANIC',
        Phone: '9876543210',
        Active: true,
      },
      {
        User_ID: 'USR-MECH-2',
        Username: 'suresh_mech',
        Full_Name: 'Suresh Garage',
        Role: 'MECHANIC',
        Phone: '9876500000',
        Active: true,
      },
      {
        User_ID: 'USR-CUST-1',
        Username: 'walkin_cust',
        Full_Name: 'Walk-in Customer',
        Role: 'CUSTOMER',
        Phone: '9999999999',
        Active: true,
      },
    ],
    BATTERY_SERIALS: [],
    BATTERY_SERIAL_AUDIT: [],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    SETTINGS: {
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
    },
    MECHANIC_LOYALTY_CONFIG: {
      ...DEFAULT_LOYALTY_CONFIG,
      enabled: true,
      allowWalletWithInvoiceDiscount: true,
      requireMinMarginProtection: true,
      minMarginFloorPct: 5,
      slabs: DEFAULT_LOYALTY_SLABS.map((s) => ({ ...s })),
    },
    MECHANIC_INVOICE_DISCOUNTS: [],
    MECHANIC_REWARD_LEDGER: [],
    MECHANIC_REWARD_APPROVALS: [],
    MECHANIC_REWARD_SETTLEMENTS: [],
  };
}

// ---------------------------------------------------------------------------
// 1. Automatic Pricing: Round Off ₹0.00 default, Min Margin Floor & Synthetic Block
// ---------------------------------------------------------------------------
{
  const settings: PricingSettingsConfig = {
    ...DEFAULT_PRICING_SETTINGS,
    minMarginFloorPct: 8,
    roundOffMode: 'NONE',
    categoryMargins: [
      {
        category: 'Engine Oil',
        retailMarginPct: 12.25,
        mechanicMarginPct: 4.0,
        calculationMode: 'PERCENTAGE_MARGIN',
        enabled: true,
        updatedAt: '2026-04-01T00:00:00.000Z',
      },
    ],
  };
  const product: PricingProductInput = {
    Product_ID: 'PRD-100',
    Product_Name: 'Synthetic Oil',
    SKU: 'SYN-100',
    Category: 'Engine Oil',
    MRP: 500,
    Purchase_Price: 250.5,
    Retail_Price: 290,
    Mechanic_Price: 260,
    Current_Stock: 10,
  };
  const calc = calculateProductPricing({ product, settings });
  assertClose(calc.retailPrice, 281.19, 'Retail calculation keeps 2-decimal precision');
  assertClose(calc.mechanicPrice, 260.52, 'Mechanic calculation keeps 2-decimal precision');
  assertEqual(calc.retailRoundOff, 0, 'Retail Round Off must remain 0.00 by default');
  assertEqual(calc.mechanicRoundOff, 0, 'Mechanic Round Off must remain 0.00 by default');

  const issues = validateProductPricing({
    mrp: product.MRP,
    purchasePrice: product.Purchase_Price,
    retailPrice: calc.retailPrice,
    mechanicPrice: calc.mechanicPrice,
    minMarginFloorPct: settings.minMarginFloorPct,
  });
  assert(issues.some((i) => i.code === 'BELOW_MIN_MARGIN' && i.severity === 'error'), 'Must emit BELOW_MIN_MARGIN error when 4% < 8% floor');
  assertEqual(isSyntheticProductId('PRD-ROW-447'), true, 'PRD-ROW-* must be flagged as synthetic');
}

// ---------------------------------------------------------------------------
// 2. Slab Tier Matching & Eligible Purchases Scoping
// ---------------------------------------------------------------------------
{
  const cfg = { ...DEFAULT_LOYALTY_CONFIG, slabs: DEFAULT_LOYALTY_SLABS };
  assertEqual(resolveQualifyingSlab(4999, cfg, '2026-04-10').currentSlab, null, '4999 is below SLAB-1');
  assertEqual(resolveQualifyingSlab(5000, cfg, '2026-04-10').currentSlab?.slabId, 'SLAB-1', '5000 hits SLAB-1');
  assertEqual(resolveQualifyingSlab(10000, cfg, '2026-04-10').currentSlab?.slabId, 'SLAB-2', '10000 hits SLAB-2');
  assertEqual(resolveQualifyingSlab(65000, cfg, '2026-04-10').currentSlab?.slabId, 'SLAB-5', '65000 hits SLAB-5');

  const store = buildTestStore();
  // Finalized valid sale in 2026-04 (net ex-GST = 6000)
  store.SALES.push(
    {
      Sale_ID: 'SAL-1',
      Date: '2026-04-02T10:00:00.000Z',
      Invoice_No: 'KMS-001',
      Status: 'FINALIZED',
      Buyer_Type: 'MECHANIC',
      Buyer_Name: 'Ramesh Auto Works',
      Buyer_User_ID: 'USR-MECH-1',
      Gross_Amount: 6500,
      Gst_Amount: 500,
      Subtotal: 6500,
      Total_Amount: 6500,
      Points_Earned: 0,
      Payment_Mode: 'CASH',
      Entered_By: 'owner',
    },
    // Excluded: DRAFT
    {
      Sale_ID: 'SAL-DRAFT',
      Date: '2026-04-03T10:00:00.000Z',
      Invoice_No: 'KMS-DRF',
      Status: 'DRAFT',
      Buyer_Type: 'MECHANIC',
      Buyer_Name: 'Ramesh Auto Works',
      Buyer_User_ID: 'USR-MECH-1',
      Subtotal: 10000,
      Total_Amount: 10000,
      Points_Earned: 0,
      Payment_Mode: 'CASH',
      Entered_By: 'owner',
    },
    // Excluded: CANCELLED
    {
      Sale_ID: 'SAL-CANC',
      Date: '2026-04-04T10:00:00.000Z',
      Invoice_No: 'KMS-CANC',
      Status: 'CANCELLED',
      Buyer_Type: 'MECHANIC',
      Buyer_Name: 'Ramesh Auto Works',
      Buyer_User_ID: 'USR-MECH-1',
      Subtotal: 10000,
      Total_Amount: 10000,
      Points_Earned: 0,
      Payment_Mode: 'CASH',
      Entered_By: 'owner',
    },
    // Excluded: Is_Test_Invoice
    {
      Sale_ID: 'SAL-TEST',
      Date: '2026-04-04T12:00:00.000Z',
      Invoice_No: 'KMS-TEST',
      Status: 'FINALIZED',
      Buyer_Type: 'MECHANIC',
      Buyer_Name: 'Ramesh Auto Works',
      Buyer_User_ID: 'USR-MECH-1',
      Is_Test_Invoice: true,
      Subtotal: 25000,
      Total_Amount: 25000,
      Points_Earned: 0,
      Payment_Mode: 'CASH',
      Entered_By: 'owner',
    },
    // Excluded: Prior month 2026-03
    {
      Sale_ID: 'SAL-MAR',
      Date: '2026-03-31T10:00:00.000Z',
      Invoice_No: 'KMS-MAR',
      Status: 'FINALIZED',
      Buyer_Type: 'MECHANIC',
      Buyer_Name: 'Ramesh Auto Works',
      Buyer_User_ID: 'USR-MECH-1',
      Subtotal: 30000,
      Total_Amount: 30000,
      Points_Earned: 0,
      Payment_Mode: 'CASH',
      Entered_By: 'owner',
    }
  );

  const stats = getMechanicMonthlyEligibleStats(store, 'USR-MECH-1', '2026-04');
  assertEqual(stats.invoiceCount, 1, 'Only 1 finalized non-test April sale qualifies');
  assertClose(stats.eligiblePurchaseTotal, 6000, 'Excludes GST (6500 - 500 = 6000)');
  assertEqual(stats.currentSlab?.slabId, 'SLAB-1', 'Qualified for SLAB-1');
}

// ---------------------------------------------------------------------------
// 3. Automatic Invoice Discount + Crossed Higher Slab + Master Price Safety
// ---------------------------------------------------------------------------
{
  const store = buildTestStore();
  // Seed prior April finalized sale for ₹6,000 so USR-MECH-1 starts at SLAB-1 (1% invoice discount)
  store.SALES.push({
    Sale_ID: 'SAL-PRIOR',
    Date: '2026-04-05T10:00:00.000Z',
    Invoice_No: 'KMS-PRIOR',
    Status: 'FINALIZED',
    Buyer_Type: 'MECHANIC',
    Buyer_Name: 'Ramesh Auto Works',
    Buyer_User_ID: 'USR-MECH-1',
    Subtotal: 6000,
    Total_Amount: 6000,
    Points_Earned: 0,
    Payment_Mode: 'UPI',
    Entered_By: 'owner',
  });

  // New invoice: 3 qty of PRD-PAD-02 @ ₹1600 Mechanic_Price = ₹4,800 gross
  // 1% invoice discount = ₹48.00 -> net ₹4,752.00
  // Cumulative becomes 6000 + 4752 = 10752 -> crosses SLAB-2 (Gold Trade)!
  const res = executeSaleTransaction(store, {
    buyerType: 'MECHANIC',
    buyerUserId: 'USR-MECH-1',
    saleDate: '2026-04-06T12:00:00.000Z',
    paymentMode: 'UPI',
    performedBy: 'owner',
    items: [{ productId: 'PRD-PAD-02', quantity: 3 }],
  });

  assertClose(Number(res.sale.Gross_Amount), 4800, 'Gross amount preserves 3 x 1600');
  assertEqual(res.sale.Invoice_Discount_Pct, 1, 'Applies SLAB-1 1% automatic discount');
  assertClose(Number(res.sale.Invoice_Discount_Amount), 48, 'Discount amount is ₹48.00');
  assertClose(Number(res.sale.Total_Amount), 4752, 'Net total is ₹4,752.00');
  assertEqual(res.loyaltySummary?.crossedHigherSlab, true, 'Detects upgrade from SLAB-1 to SLAB-2');
  assertEqual(res.loyaltySummary?.projectedSlab?.slabId, 'SLAB-2', 'Projected slab is SLAB-2');
  assertEqual(store.PRODUCTS[1].Mechanic_Price, 1600, 'Product master Mechanic_Price must NEVER mutate');
  assertEqual(store.PRODUCTS[1].Current_Stock, 37, 'Stock deducted cleanly (40 -> 37)');

  // Next invoice immediately gets 2% SLAB-2 discount!
  const previewNext = previewMechanicInvoiceLoyalty(store, {
    mechanicUserId: 'USR-MECH-1',
    saleDate: '2026-04-07T10:00:00.000Z',
    lines: [{ productId: 'PRD-OIL-01', quantity: 2 }], // 2 x 400 = 800
  });
  assertEqual(previewNext.invoiceDiscountPct, 2, 'Next invoice automatically qualifies for 2% SLAB-2');
  assertClose(previewNext.invoiceDiscountAmount, 16, '2% of 800 = ₹16.00');
}

// ---------------------------------------------------------------------------
// 4. Wallet Redemption, Policy Checks, Margin Protection & Cancel Reversal
// ---------------------------------------------------------------------------
{
  const store = buildTestStore();
  // Credit ₹500 to USR-MECH-1 wallet
  store.MECHANIC_REWARD_LEDGER!.push({
    ledgerId: 'MRL-INIT',
    idempotencyKey: 'MREW:USR-MECH-1:2026-03',
    mechanicUserId: 'USR-MECH-1',
    mechanicName: 'Ramesh Auto Works',
    monthKey: '2026-03',
    entryType: 'MONTHLY_REWARD_CREDIT',
    direction: 'CREDIT',
    amount: 500,
    balanceBefore: 0,
    balanceAfter: 500,
    status: 'COMPLETED',
    createdBy: 'owner',
    createdAt: '2026-04-01T00:00:00.000Z',
  });

  // Policy: disallow combining wallet redemption with invoice discount
  store.SALES.push({
    Sale_ID: 'SAL-SLAB1',
    Date: '2026-04-02T10:00:00.000Z',
    Invoice_No: 'KMS-S1',
    Status: 'FINALIZED',
    Buyer_Type: 'MECHANIC',
    Buyer_Name: 'Ramesh Auto Works',
    Buyer_User_ID: 'USR-MECH-1',
    Subtotal: 6000,
    Total_Amount: 6000,
    Points_Earned: 0,
    Payment_Mode: 'CASH',
    Entered_By: 'owner',
  });

  store.MECHANIC_LOYALTY_CONFIG!.allowWalletWithInvoiceDiscount = false;
  let blockedCombo = false;
  try {
    executeSaleTransaction(store, {
      buyerType: 'MECHANIC',
      buyerUserId: 'USR-MECH-1',
      saleDate: '2026-04-05T10:00:00.000Z',
      paymentMode: 'CASH',
      walletRedeemAmount: 100,
      performedBy: 'owner',
      items: [{ productId: 'PRD-PAD-02', quantity: 2 }],
    });
  } catch {
    blockedCombo = true;
  }
  assert(blockedCombo, 'Must reject wallet redemption when allowWalletWithInvoiceDiscount = false and discount > 0');

  // Re-enable combining, test negative/over-balance rejection & valid redemption + cancel reversal
  store.MECHANIC_LOYALTY_CONFIG!.allowWalletWithInvoiceDiscount = true;

  let overBalanceBlocked = false;
  try {
    executeSaleTransaction(store, {
      buyerType: 'MECHANIC',
      buyerUserId: 'USR-MECH-1',
      saleDate: '2026-04-05T10:00:00.000Z',
      paymentMode: 'CASH',
      walletRedeemAmount: 900,
      performedBy: 'owner',
      items: [{ productId: 'PRD-PAD-02', quantity: 2 }],
    });
  } catch {
    overBalanceBlocked = true;
  }
  assert(overBalanceBlocked, 'Must reject redemption exceeding wallet balance');

  // Minimum margin floor check: PRD-LOW-03 has Purchase_Price=100, Mechanic_Price=104, floor=5% (minRevenue=105)
  const lowMarginPreview = previewMechanicInvoiceLoyalty(store, {
    mechanicUserId: 'USR-MECH-1',
    saleDate: '2026-04-05T10:00:00.000Z',
    lines: [{ productId: 'PRD-LOW-03', quantity: 2 }],
    requestedWalletRedeem: 50,
  });
  assertEqual(lowMarginPreview.invoiceDiscountAmount, 0, 'Margin floor blocks discount when rate already below cost+floor');
  assertEqual(lowMarginPreview.maxAllowedWalletRedeem, 0, 'Margin floor caps wallet redeem to ₹0 on below-floor items');

  // Execute valid sale redeeming ₹200 wallet balance on PRD-PAD-02 (2 x 1600 = 3200 gross; 1% = 32; after = 3168; wallet = 200; net = 2968)
  const initialStock = store.PRODUCTS[1].Current_Stock;
  const tx = executeSaleTransaction(store, {
    buyerType: 'MECHANIC',
    buyerUserId: 'USR-MECH-1',
    saleDate: '2026-04-05T11:00:00.000Z',
    paymentMode: 'CASH',
    walletRedeemAmount: 200,
    performedBy: 'owner',
    items: [{ productId: 'PRD-PAD-02', quantity: 2 }],
  });
  assertClose(Number(tx.sale.Total_Amount), 2968, 'Final net payable deducts both 1% discount and ₹200 wallet');
  assertClose(computeMechanicWalletSnapshot(store, 'USR-MECH-1').availableBalance, 300, 'Wallet debited ₹200 -> ₹300');
  assertEqual(store.PRODUCTS[1].Current_Stock, initialStock - 2, 'Stock decremented');

  // Cancel sale and confirm full reversal (stock, invoice discount record, wallet credit)
  executeCancelSaleTransaction(store, tx.sale.Sale_ID, 'owner');
  assertEqual(store.PRODUCTS[1].Current_Stock, initialStock, 'Cancel restores stock');
  assertEqual(tx.discountRecord?.status, 'REVERSED', 'Cancel marks invoice discount REVERSED');
  assertClose(computeMechanicWalletSnapshot(store, 'USR-MECH-1').availableBalance, 500, 'Cancel restores ₹200 wallet balance -> ₹500');

  // Also verify delete reversal restores debited wallet & stock cleanly
  const tx2 = executeSaleTransaction(store, {
    buyerType: 'MECHANIC',
    buyerUserId: 'USR-MECH-1',
    saleDate: '2026-04-06T11:00:00.000Z',
    paymentMode: 'CASH',
    walletRedeemAmount: 150,
    performedBy: 'owner',
    items: [{ productId: 'PRD-OIL-01', quantity: 5 }],
  });
  assertClose(computeMechanicWalletSnapshot(store, 'USR-MECH-1').availableBalance, 350, 'Wallet debited ₹150 -> ₹350');
  executeDeleteSaleTransaction(store, tx2.sale.Sale_ID, 'owner');
  assertClose(computeMechanicWalletSnapshot(store, 'USR-MECH-1').availableBalance, 500, 'Delete finalized sale restores ₹150 -> ₹500');
  assertEqual(store.PRODUCTS[0].Current_Stock, 50, 'Delete restores Engine Oil stock to 50');
}

// ---------------------------------------------------------------------------
// 5. Owner Monthly Table Aggregation & Pending Redemption Count
// ---------------------------------------------------------------------------
{
  const store = buildTestStore();
  store.SALES.push({
    Sale_ID: 'SAL-M2',
    Date: '2026-04-12T10:00:00.000Z',
    Invoice_No: 'KMS-M2',
    Status: 'FINALIZED',
    Buyer_Type: 'MECHANIC',
    Buyer_Name: 'Suresh Garage',
    Buyer_User_ID: 'USR-MECH-2',
    Subtotal: 20000,
    Total_Amount: 20000,
    Points_Earned: 0,
    Payment_Mode: 'CASH',
    Entered_By: 'owner',
  });
  store.MECHANIC_REWARD_LEDGER!.push({
    ledgerId: 'MRL-PEND',
    idempotencyKey: 'WREQ-TEST-1',
    mechanicUserId: 'USR-MECH-2',
    entryType: 'WALLET_REDEMPTION',
    direction: 'DEBIT',
    amount: 100,
    balanceBefore: 200,
    balanceAfter: 100,
    status: 'PENDING_APPROVAL',
    createdBy: 'suresh_mech',
    createdAt: '2026-04-12T11:00:00.000Z',
  });

  const table = buildOwnerMonthlyLoyaltyTable(store, '2026-04');
  assertEqual(table.summary.qualifiedMechanics, 1, '1 mechanic qualified in 2026-04');
  assertEqual(table.summary.pendingRedemptionRequests, 1, 'Detects 1 pending wallet redemption request');
  const sureshRow = table.rows.find((r) => r.mechanicUserId === 'USR-MECH-2');
  assert(sureshRow !== undefined, 'Suresh Garage present in monthly performance table');
  assertEqual(sureshRow!.slabId, 'SLAB-3', '20000 qualifies for SLAB-3 (1.5% month-end reward)');
  assertClose(sureshRow!.monthEndRewardAmount, 300, '1.5% of 20000 = ₹300 month-end reward');
}

// ---------------------------------------------------------------------------
// 6. Indian Rupee 2-Decimal Price Display Formatting (No Integer Rounding)
// ---------------------------------------------------------------------------
{
  const { formatInr, formatInrNumber } = await import('./src/utils/currency.ts');
  assertEqual(formatInr(926.25), '₹926.25', 'Preserves exact 2 decimals without rounding to ₹926 or ₹927');
  assertEqual(formatInr(926), '₹926.00', 'Always renders 2 decimal places');
  assertEqual(formatInr(926.5), '₹926.50', 'Pads single decimal to 2 decimal places');
  assertEqual(formatInr(926.250000000001), '₹926.25', 'Eliminates floating-point noise without unnecessary digits');
  assertEqual(formatInr(125926.25), '₹1,25,926.25', 'Applies Indian Rupee comma grouping');
  assertEqual(formatInr(-926.25), '-₹926.25', 'Places negative sign before ₹ symbol');
  assertEqual(formatInrNumber(1926.25), '1,926.25', 'Formats numeric invoice table columns cleanly');
}

console.log('ALL LOYALTY AND PRICING SYNC TESTS PASSED');
