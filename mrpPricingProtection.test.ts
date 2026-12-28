import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  calculateMrpBasedPricing,
  NO_PROFIT_WARNING_MESSAGE,
} from './automaticPricing.ts';

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // Wait for startup
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

async function runUnitTests() {
  // Case 1: MRP ₹1,000 / Purchase ₹700 → Mechanic ₹850 / Retail ₹920
  const c1 = calculateMrpBasedPricing({ mrp: 1000, purchasePrice: 700 });
  assert.equal(c1.purchasePrice, 700);
  assert.equal(c1.mechanicPrice, 850);
  assert.equal(c1.retailPrice, 920);
  assert.equal(c1.mechanicDiscountPctFromMrp, 15);
  assert.equal(c1.retailDiscountPctFromMrp, 8);
  assert.equal(c1.mechanicProfit, 150);
  assert.equal(c1.retailProfit, 220);
  assert.equal(c1.flaggedForOwnerReview, false);
  assert.equal(c1.isValidForSync, true);
  assert.equal(c1.warnings.length, 0);
  console.log('PASS [Case 1]: MRP ₹1,000 / Purchase ₹700 -> Mechanic ₹850.00 / Retail ₹920.00 (Purchase ₹700.00 preserved)');

  // Case 2: MRP ₹1,000 / Purchase ₹900 → Mechanic ₹900 / Retail ₹920
  const c2 = calculateMrpBasedPricing({ mrp: 1000, purchasePrice: 900 });
  assert.equal(c2.purchasePrice, 900);
  assert.equal(c2.mechanicPrice, 900);
  assert.equal(c2.retailPrice, 920);
  assert.equal(c2.mechanicFloorAdjusted, true);
  assert.equal(c2.retailFloorAdjusted, false);
  assert.equal(c2.mechanicAtCostFloor, true);
  assert.equal(c2.mechanicProfit, 0);
  assert.equal(c2.retailProfit, 20);
  assert.equal(c2.isValidForSync, true);
  assert.ok(c2.warnings.includes(NO_PROFIT_WARNING_MESSAGE));
  console.log('PASS [Case 2]: MRP ₹1,000 / Purchase ₹900 -> Mechanic ₹900.00 / Retail ₹920.00 + no-profit warning');

  // Case 3: MRP ₹1,000 / Purchase ₹950 → Mechanic ₹950 / Retail ₹950
  const c3 = calculateMrpBasedPricing({ mrp: 1000, purchasePrice: 950 });
  assert.equal(c3.purchasePrice, 950);
  assert.equal(c3.mechanicPrice, 950);
  assert.equal(c3.retailPrice, 950);
  assert.equal(c3.mechanicFloorAdjusted, true);
  assert.equal(c3.retailFloorAdjusted, true);
  assert.equal(c3.mechanicProfit, 0);
  assert.equal(c3.retailProfit, 0);
  assert.equal(c3.isValidForSync, true);
  assert.ok(c3.warnings.includes(NO_PROFIT_WARNING_MESSAGE));
  console.log('PASS [Case 3]: MRP ₹1,000 / Purchase ₹950 -> Mechanic ₹950.00 / Retail ₹950.00 + no-profit warning');

  // Case 4: MRP ₹1,000 / Purchase ₹1,100 → Flag for Owner review; preserve Purchase ₹1,100
  const c4 = calculateMrpBasedPricing({ mrp: 1000, purchasePrice: 1100 });
  assert.equal(c4.purchasePrice, 1100);
  assert.equal(c4.flaggedForOwnerReview, true);
  assert.equal(c4.isValidForSync, false);
  assert.ok(c4.issues.some((i) => i.code === 'PURCHASE_EXCEEDS_MRP'));
  console.log('PASS [Case 4]: MRP ₹1,000 / Purchase ₹1,100 -> Flagged for Owner review; Purchase ₹1,100.00 preserved');

  // Case 5: Changing MRP preserves Purchase Price
  const c5Before = calculateMrpBasedPricing({ mrp: 1000, purchasePrice: 700 });
  const c5After = calculateMrpBasedPricing({ mrp: 1200, purchasePrice: c5Before.purchasePrice });
  assert.equal(c5After.purchasePrice, 700);
  assert.equal(c5After.mechanicPrice, 1020);
  assert.equal(c5After.retailPrice, 1104);
  console.log('PASS [Case 5]: Changing MRP ₹1,000 -> ₹1,200 keeps Purchase ₹700.00, Mechanic ₹1,020.00, Retail ₹1,104.00');

  // Decimal precision check (no hidden rounding)
  const cDec = calculateMrpBasedPricing({ mrp: 999.5, purchasePrice: 700.25 });
  assert.equal(cDec.purchasePrice, 700.25);
  assert.equal(cDec.mechanicPrice, 849.58); // 999.5 * 0.85 = 849.575 -> 849.58
  assert.equal(cDec.retailPrice, 919.54);   // 999.5 * 0.92 = 919.54
  console.log('PASS [Decimals]: Exact 2-decimal precision preserved without integer rounding');

  // Validation rejects manual selling price below purchase price
  const cBadManual = calculateMrpBasedPricing({
    mrp: 1000,
    purchasePrice: 700,
    manualMechanicPrice: 650,
  });
  assert.equal(cBadManual.isValidForSync, false);
  assert.ok(cBadManual.issues.some((i) => i.code === 'SELLING_BELOW_PURCHASE'));
  console.log('PASS [Manual Floor]: Manual selling price below Purchase Price is blocked');
}

async function runApiTests() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-mrp-test-'));
  const port = 34992;
  const baseUrl = `http://127.0.0.1:${port}`;
  const ownerUser = 'mrp_test_owner';
  const ownerPass = 'MrpOwnerPass#42';

  const storeSeed = {
    PRODUCTS: [
      {
        Product_ID: 'MRP-TEST-01',
        SKU: 'SKU-MRP-01',
        Product_Name: 'Brake Shoe Test',
        Category: 'Brakes',
        MRP: 1000,
        Retail_Price: 920,
        Mechanic_Price: 850,
        Purchase_Price: 700,
        Current_Stock: 10,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
    ],
    USERS: [],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    CUSTOMER_SEARCHES: [],
    BATTERY_SERIALS: [],
    BATTERY_SERIAL_AUDIT: [],
    VISITOR_EVENTS: [],
    VISITOR_LEADS: [],
    LEAD_CONSENT_AUDIT: [],
    CUSTOMER_ENQUIRIES: [],
    SETTINGS: {
      appsScriptUrl: '',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
      settingsVersion: 1,
    },
    EXPENSES: [],
    REVOKED_TOKENS: [],
    APPS_SCRIPT_SESSIONS: [],
  };
  fs.writeFileSync(path.join(tmpDir, 'kms_store.json'), JSON.stringify(storeSeed, null, 2));

  const child = spawn('npx', ['tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      KMS_DATA_DIR: tmpDir,
      OWNER_USERNAME: ownerUser,
      OWNER_PASSCODE: ownerPass,
      SQL_HOST: '',
      SQL_USER: '',
      SQL_PASSWORD: '',
      SQL_DB_NAME: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl);

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ownerUser, password: ownerPass, expectedRole: 'OWNER' }),
    });
    assert.equal(loginRes.status, 200);
    const { token } = (await loginRes.json()) as { token: string };
    const auth = { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` };

    // 1. Accidental Purchase Price modification without allowPurchasePriceEdit is BLOCKED
    const blockPurch = await fetch(`${baseUrl}/api/owner/products/MRP-TEST-01`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ Purchase_Price: 600 }),
    });
    assert.equal(blockPurch.status, 400);
    const bpJson = (await blockPurch.json()) as { code: string; existingPurchasePrice: number };
    assert.equal(bpJson.code, 'PURCHASE_PRICE_PROTECTED');
    assert.equal(bpJson.existingPurchasePrice, 700);

    // 2. Changing MRP ₹1,000 -> ₹1,200 auto-recalculates Retail ₹1,104 & Mechanic ₹1,020, keeps Purchase ₹700
    const mrpUpd = await fetch(`${baseUrl}/api/owner/products/MRP-TEST-01`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ MRP: 1200 }),
    });
    assert.equal(mrpUpd.status, 200);
    const muJson = (await mrpUpd.json()) as { product: { MRP: number; Purchase_Price: number; Retail_Price: number; Mechanic_Price: number } };
    assert.equal(muJson.product.MRP, 1200);
    assert.equal(muJson.product.Purchase_Price, 700, 'Purchase Price must NEVER change when MRP changes');
    assert.equal(muJson.product.Mechanic_Price, 1020);
    assert.equal(muJson.product.Retail_Price, 1104);

    // 3. Lowering MRP below Purchase Price (₹650 < ₹700) is flagged & blocked, Purchase ₹700 untouched
    const mrpLow = await fetch(`${baseUrl}/api/owner/products/MRP-TEST-01`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ MRP: 650 }),
    });
    assert.equal(mrpLow.status, 400);
    const mlJson = (await mrpLow.json()) as { flaggedForOwnerReview: boolean; purchasePricePreserved: number };
    assert.equal(mlJson.flaggedForOwnerReview, true);
    assert.equal(mlJson.purchasePricePreserved, 700);

    // 4. Lowering selling price below Purchase Price is blocked
    const belowFloor = await fetch(`${baseUrl}/api/owner/products/MRP-TEST-01`, {
      method: 'PUT',
      headers: auth,
      body: JSON.stringify({ Mechanic_Price: 680 }),
    });
    assert.equal(belowFloor.status, 400);
    const bfJson = (await belowFloor.json()) as { code: string };
    assert.equal(bfJson.code, 'SELLING_BELOW_PURCHASE');

    // 5. Read-only /api/owner/pricing/mrp-preview simulator returns exact Case 1..4 results
    const prevRes = await fetch(`${baseUrl}/api/owner/pricing/mrp-preview`, {
      method: 'POST',
      headers: auth,
      body: JSON.stringify({ mrp: 1000, purchasePrice: 900 }),
    });
    assert.equal(prevRes.status, 200);
    const pj = (await prevRes.json()) as { result: { mechanicPrice: number; retailPrice: number; purchasePrice: number; warnings: string[] } };
    assert.equal(pj.result.mechanicPrice, 900);
    assert.equal(pj.result.retailPrice, 920);
    assert.equal(pj.result.purchasePrice, 900);
    assert.ok(pj.result.warnings.includes(NO_PROFIT_WARNING_MESSAGE));

    // 6. Portal isolation: Public sees NO Spare Parts and NO prices; Authenticated Customer sees Retail ₹1,104 only; Mechanic sees Retail ₹1,104 & Mechanic ₹1,020 (never Purchase)
    const pubRes = await fetch(`${baseUrl}/api/public/products`);
    const pubJson = (await pubRes.json()) as { products: Array<Record<string, unknown>> };
    assert.equal(pubJson.products.length, 0, 'Unauthenticated public feed excludes Brakes (Spare Parts) and all prices');

    const custRes = await fetch(`${baseUrl}/api/customer/products`, { headers: auth });
    const custJson = (await custRes.json()) as { products: Array<Record<string, unknown>> };
    assert.equal(custJson.products[0].retailPrice, 1104);
    assert.equal('mechanicPrice' in custJson.products[0], false);
    assert.equal('purchasePrice' in custJson.products[0], false);

    const mechRes = await fetch(`${baseUrl}/api/mechanic/products`, { headers: auth });
    const mechJson = (await mechRes.json()) as { products: Array<Record<string, unknown>> };
    assert.equal(mechJson.products[0].retailPrice, 1104);
    assert.equal(mechJson.products[0].mechanicPrice, 1020);
    assert.equal('purchasePrice' in mechJson.products[0], false);

    console.log('PASS [API]: Purchase protection, MRP auto-recalc, review flag, floor guard, preview API & portal isolation passed');
  } finally {
    child.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  await runUnitTests();
  await runApiTests();
  console.log('ALL MRP PRICING & PURCHASE PRICE PROTECTION TESTS PASSED!');
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
