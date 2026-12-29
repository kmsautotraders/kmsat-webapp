import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // Retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Timed out waiting for server at ${baseUrl}`);
}

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-hardening-test-'));
  const port = 34991;
  const baseUrl = `http://127.0.0.1:${port}`;
  const ownerUser = 'test_owner';
  const ownerPass = 'TestOwnerPass#99';

  // Seed isolated local store with edge-case products (never touches production DB or store)
  const storeSeed = {
    PRODUCTS: [
      {
        Product_ID: 'T-MIN0-IN',
        SKU: 'SKU-MIN0-IN',
        Product_Name: 'Test Part MinZero InStock',
        Category: 'Engine',
        MRP: 500,
        Retail_Price: 425.5,
        Mechanic_Price: 380.25,
        Purchase_Price: 300,
        Current_Stock: 2,
        Minimum_Stock: 0,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'T-MIN5-LOW',
        SKU: 'SKU-MIN5-LOW',
        Product_Name: 'Test Part LowStock',
        Category: 'Brakes',
        MRP: 300,
        Retail_Price: 250.75,
        Mechanic_Price: 220.5,
        Purchase_Price: 180,
        Current_Stock: 3,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'T-ZERO-OUT',
        SKU: 'SKU-ZERO-OUT',
        Product_Name: 'Test Part OutOfStock',
        Category: 'Filters',
        MRP: 200,
        Retail_Price: 150,
        Mechanic_Price: 130,
        Purchase_Price: 100,
        Current_Stock: 0,
        Minimum_Stock: 0,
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

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      KMS_DATA_DIR: tmpDir,
      OWNER_USERNAME: ownerUser,
      OWNER_PASSCODE: ownerPass,
      AUTH_RATE_LIMIT_MAX: '6',
      SQL_HOST: '',
      SQL_USER: '',
      SQL_PASSWORD: '',
      SQL_DB_NAME: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  child.stderr.on('data', (d) => {
    stderrBuf += d.toString();
  });

  try {
    await waitForHealth(baseUrl);

    // 1. Security headers & x-powered-by disabled
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert.equal(healthRes.headers.get('x-content-type-options'), 'nosniff', 'nosniff header required');
    assert.equal(healthRes.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(healthRes.headers.get('content-security-policy'), 'CSP header required');
    assert.ok(healthRes.headers.get('permissions-policy'), 'Permissions-Policy header required');
    assert.equal(healthRes.headers.get('x-powered-by'), null, 'x-powered-by must be disabled');

    // 2. Unauthenticated public catalog: ZERO price or private inventory leaks; Spare Parts excluded from Home Page public view
    const pubRes = await fetch(`${baseUrl}/api/public/products`);
    assert.equal(pubRes.status, 200);
    assert.match(String(pubRes.headers.get('cache-control')), /no-store/i);
    const pubJson = (await pubRes.json()) as { products: Array<Record<string, unknown>> };
    assert.equal(pubJson.products.length, 0, 'Spare Parts / General items are excluded from unauthenticated public catalog');

    const unauthCust = await fetch(`${baseUrl}/api/customer/products`);
    assert.equal(unauthCust.status, 401, '/api/customer/products must reject unauthenticated requests');

    // 3. Unauthenticated RBAC blocks
    for (const p of ['/api/owner/expenses', '/api/owner/security-logs', '/api/owner/backups']) {
      const r = await fetch(`${baseUrl}${p}`);
      assert.equal(r.status, 401, `${p} must reject unauthenticated requests`);
    }

    // 4. Owner login succeeds
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ownerUser, password: ownerPass, expectedRole: 'OWNER' }),
    });
    assert.equal(loginRes.status, 200, `Owner login failed: ${stderrBuf}`);
    const loginJson = (await loginRes.json()) as { token: string };
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginJson.token}`,
    };

    // 4b. Authenticated Customer catalog: exact 2-decimal prices, zero leaks, accurate Low Stock / In Stock / Out of Stock
    const custRes = await fetch(`${baseUrl}/api/customer/products`, { headers: authHeaders });
    assert.equal(custRes.status, 200);
    const custJson = (await custRes.json()) as { products: Array<Record<string, unknown>> };
    const byId = new Map(custJson.products.map((p) => [String(p.productId), p]));
    assert.equal(byId.get('T-MIN0-IN')?.availabilityStatus, 'In Stock', 'Minimum_Stock=0 must NOT show Low Stock');
    assert.equal(byId.get('T-MIN5-LOW')?.availabilityStatus, 'Low Stock', 'Stock 3 <= Min 5 must show Low Stock');
    assert.equal(byId.get('T-ZERO-OUT')?.availabilityStatus, 'Out of Stock', 'Stock 0 must show Out of Stock');
    assert.equal(byId.get('T-MIN0-IN')?.retailPrice, 425.5);
    assert.equal('mechanicPrice' in (byId.get('T-MIN0-IN') || {}), false, 'Customer must NOT receive mechanicPrice');
    assert.equal('purchasePrice' in (byId.get('T-MIN0-IN') || {}), false, 'Customer must NOT receive purchasePrice');

    // 5. Mechanic view via owner token: no purchasePrice leak
    const mechRes = await fetch(`${baseUrl}/api/mechanic/products`, { headers: authHeaders });
    assert.equal(mechRes.status, 200);
    const mechJson = (await mechRes.json()) as { products: Array<Record<string, unknown>> };
    const mechItem = mechJson.products.find((p) => p.productId === 'T-MIN0-IN');
    assert.equal(mechItem?.availabilityStatus, 'In Stock');
    assert.equal(mechItem?.mechanicPrice, 380.25);
    assert.equal('purchasePrice' in (mechItem || {}), false, 'Mechanic must NOT receive purchasePrice');

    // 6. Expense validation, creation, duplicate idempotency, accounting integration, and voiding
    const badCat = await fetch(`${baseUrl}/api/owner/expenses`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ category: 'PURCHASE', paymentMode: 'CASH', amount: 100 }),
    });
    assert.equal(badCat.status, 400, 'Stock purchases must be rejected from operating expenses');

    const expKey = 'test-exp-rent-001';
    const createExp = await fetch(`${baseUrl}/api/owner/expenses`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        category: 'RENT',
        paymentMode: 'BANK',
        amount: 1250.5,
        vendorName: 'Test Landlord',
        idempotencyKey: expKey,
      }),
    });
    assert.equal(createExp.status, 201);
    const createdExp = (await createExp.json()) as { expense: { expenseId: string; amount: number } };
    assert.equal(createdExp.expense.amount, 1250.5);

    const dupExp = await fetch(`${baseUrl}/api/owner/expenses`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        category: 'RENT',
        paymentMode: 'BANK',
        amount: 1250.5,
        idempotencyKey: expKey,
      }),
    });
    assert.equal(dupExp.status, 409, 'Duplicate expense idempotency key must return 409');

    const acctRes = await fetch(`${baseUrl}/api/owner/accounting`, { headers: authHeaders });
    assert.equal(acctRes.status, 200);
    const acctJson = (await acctRes.json()) as {
      dayBook: Array<{ voucherType: string; debitAmount: number }>;
      profitAndLoss: { totalOperatingExpenses: number; grossProfit: number; loyaltyLiability: number; netOperatingProfit: number };
      balanceSheet: { assets: { totalAssets: number }; liabilitiesAndEquity: { totalLiabilitiesAndEquity: number } };
    };
    assert.equal(acctJson.profitAndLoss.totalOperatingExpenses, 1250.5);
    assert.equal(
      acctJson.profitAndLoss.netOperatingProfit,
      Number((acctJson.profitAndLoss.grossProfit - acctJson.profitAndLoss.loyaltyLiability - 1250.5).toFixed(2))
    );
    assert.equal(
      acctJson.balanceSheet.assets.totalAssets,
      acctJson.balanceSheet.liabilitiesAndEquity.totalLiabilitiesAndEquity,
      'Balance sheet must remain balanced'
    );
    assert.ok(acctJson.dayBook.some((d) => d.voucherType === 'EXPENSE' && d.debitAmount === 1250.5));

    const voidRes = await fetch(`${baseUrl}/api/owner/expenses/${createdExp.expense.expenseId}/void`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ reason: 'Test cleanup' }),
    });
    assert.equal(voidRes.status, 200);

    // 7. Backups list endpoint works and exposes manifest metadata only
    const bkRes = await fetch(`${baseUrl}/api/owner/backups`, { headers: authHeaders });
    assert.equal(bkRes.status, 200);
    const bkJson = (await bkRes.json()) as { ok: boolean; manifests: unknown[] };
    assert.equal(bkJson.ok, true);
    assert.ok(Array.isArray(bkJson.manifests));

    // 8. Rate limiter returns 429 + Retry-After after AUTH_RATE_LIMIT_MAX=6 attempts
    let hit429 = false;
    for (let i = 0; i < 8; i++) {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'nobody', password: 'wrong' }),
      });
      if (r.status === 429) {
        hit429 = true;
        assert.ok(r.headers.get('retry-after'), '429 must include Retry-After header');
        break;
      }
    }
    assert.equal(hit429, true, 'Auth rate limiter must return HTTP 429 after threshold');

    console.log('PASS: masterHardening.test.ts (all 8 verification suites passed)');
  } finally {
    child.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
  process.exit(0);
}

main().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
