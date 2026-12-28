import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function makeUser(opts: {
  id: string;
  username: string;
  fullName: string;
  phone: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  password: string;
  customerCode?: string;
}) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    User_ID: opts.id,
    Username: opts.username,
    Full_Name: opts.fullName,
    Phone: opts.phone,
    Role: opts.role,
    ...(opts.customerCode ? { Customer_Code: opts.customerCode } : {}),
    Password_Hash: hashPassword(opts.password, salt),
    Salt: salt,
    Active: true,
    Created_At: '2026-12-25T00:00:00.000Z',
  };
}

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

async function run() {
  // 1. Verify public home page exposes ONLY Mechanic Login and Customer Login (never Owner/Admin/Staff links)
  const homeSrc = fs.readFileSync(path.resolve('src/components/HomeView.tsx'), 'utf8');
  assert(homeSrc.includes('/mechanic-login') && homeSrc.includes('/customer-login'), 'HomeView must include Mechanic Login and Customer Login buttons');
  assert(!/OWNER LOGIN|ADMIN LOGIN|STAFF LOGIN|\/management-login|\/kms-owner-access|Select Portal/i.test(homeSrc), 'HomeView must not expose Owner/Admin/Staff login buttons or portal selector');
  assert(!/onOwnerLoginClick/.test(homeSrc), 'HomeView must not receive Owner login click handlers');
  console.log('PASS [Home Page]: Shows ONLY Mechanic & Customer login links; zero Owner/Admin/Staff links');

  // 2. Verify independent language storage keys
  const i18nSrc = fs.readFileSync(path.resolve('src/utils/i18n.ts'), 'utf8');
  assert(i18nSrc.includes("management: 'kms_lang_management'"), 'Management portal language key missing');
  assert(i18nSrc.includes("mechanic: 'kms_lang_mechanic'"), 'Mechanic portal language key missing');
  assert(i18nSrc.includes("customer: 'kms_lang_customer'"), 'Customer portal language key missing');
  console.log('PASS [Language Keys]: Independent Tamil/English keys configured per portal');

  // 3. Verify separate routes exist in App.tsx
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  for (const p of [
    '/management-login',
    '/owner-dashboard',
    '/admin-dashboard',
    '/staff-dashboard',
    '/mechanic-login',
    '/mechanic-dashboard',
    '/customer-login',
    '/customer-portal',
  ]) {
    assert(appSrc.includes(`'${p}'`), `Missing route constant ${p} in App.tsx`);
  }
  console.log('PASS [Routes]: All separate login and dashboard URLs configured');

  // 4. Spin up isolated test server with temporary store
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-sep-login-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const testPort = 3297;
  const baseUrl = `http://127.0.0.1:${testPort}`;

  const seedStore = {
    PRODUCTS: [
      {
        Product_ID: 'PRD-TEST-1',
        Product_Name: 'Test Brake Pad',
        SKU: 'TB-001',
        Category: 'Brakes',
        Brand: 'KMS',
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
    USERS: [
      makeUser({ id: 'U-OWN', username: 'owner_test', fullName: 'Test Owner', phone: '9000000001', role: 'OWNER', password: 'OwnerPass!1' }),
      makeUser({ id: 'U-ADM', username: 'admin_test', fullName: 'Test Admin', phone: '9000000002', role: 'ADMIN', password: 'AdminPass!1' }),
      makeUser({ id: 'U-STF', username: 'staff_test', fullName: 'Test Staff', phone: '9000000003', role: 'STAFF', password: 'StaffPass!1' }),
      makeUser({ id: 'U-MCH', username: 'mech_test', fullName: 'Test Mech', phone: '9000000004', role: 'MECHANIC', password: 'MechPass!1' }),
      makeUser({ id: 'U-CST', username: 'cust_test', fullName: 'Test Customer', phone: '9000000005', role: 'CUSTOMER', password: 'CustPass!1', customerCode: 'KMS-C-9001' }),
    ],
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
    CUSTOMER_ENQUIRIES: [
      {
        Enquiry_ID: 'ENQ-1',
        Customer_Name: 'Test Buyer',
        Email: 'buyer@example.com',
        Mobile: '9876543210',
        Requirement: 'Brake Pad',
        Message: 'Need pricing',
        Status: 'NEW',
        Date: '2026-12-25T00:00:00.000Z',
      },
    ],
    SETTINGS: {
      appsScriptUrl: '',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
    },
  };
  fs.writeFileSync(storePath, JSON.stringify(seedStore, null, 2));

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(testPort),
      NODE_ENV: 'production',
      KMS_DATA_DIR: tmpDir,
      SESSION_SECRET: 'test-separate-login-secret-value-123456',
      OWNER_PASSCODE: '',
      SKIP_DB_SYNC: '1',
      AUTH_RATE_LIMIT_MAX: '200',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl);

    const postJson = async (urlPath: string, body: unknown, token?: string) => {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: await res.json() };
    };
    const getJson = async (urlPath: string, token?: string) => {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      });
      return { status: res.status, data: await res.json() };
    };

    // Unified Management login auto-detects OWNER, ADMIN, STAFF
    const ownerLogin = await postJson('/api/auth/login', { username: 'owner_test', password: 'OwnerPass!1', expectedRole: 'MANAGEMENT' });
    assert.equal(ownerLogin.status, 200);
    assert.equal(ownerLogin.data.user.role, 'OWNER');

    const adminLogin = await postJson('/api/auth/login', { username: 'admin_test', password: 'AdminPass!1', expectedRole: 'MANAGEMENT' });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'ADMIN');

    const staffLogin = await postJson('/api/auth/login', { username: 'staff_test', password: 'StaffPass!1', expectedRole: 'MANAGEMENT' });
    assert.equal(staffLogin.status, 200);
    assert.equal(staffLogin.data.user.role, 'STAFF');

    // Cross-portal rejection on Management login
    const mechOnMgmt = await postJson('/api/auth/login', { username: 'mech_test', password: 'MechPass!1', expectedRole: 'MANAGEMENT' });
    assert.equal(mechOnMgmt.status, 403);
    const custOnMgmt = await postJson('/api/auth/login', { username: 'cust_test', password: 'CustPass!1', expectedRole: 'MANAGEMENT' });
    assert.equal(custOnMgmt.status, 403);
    const badPwOnMgmt = await postJson('/api/auth/login', { username: 'mech_test', password: 'WrongPassword!', expectedRole: 'MANAGEMENT' });
    assert.equal(badPwOnMgmt.status, 401);
    console.log('PASS [Management Login]: Auto-detects OWNER/ADMIN/STAFF; blocks MECHANIC & CUSTOMER; no role leak on wrong password');

    // Separate Mechanic login
    const mechLogin = await postJson('/api/mechanic/login', { username: 'mech_test', password: 'MechPass!1' });
    assert.equal(mechLogin.status, 200);
    assert.equal(mechLogin.data.user.role, 'MECHANIC');
    for (const [u, p] of [['owner_test', 'OwnerPass!1'], ['admin_test', 'AdminPass!1'], ['staff_test', 'StaffPass!1'], ['cust_test', 'CustPass!1']]) {
      const denied = await postJson('/api/mechanic/login', { username: u, password: p });
      assert.equal(denied.status, 403, `Expected 403 for ${u} on mechanic login`);
    }
    console.log('PASS [Mechanic Login]: Allows MECHANIC only; blocks OWNER/ADMIN/STAFF/CUSTOMER');

    // Separate Customer login (by username and Customer_Code)
    const custLogin = await postJson('/api/auth/login', { username: 'cust_test', password: 'CustPass!1', expectedRole: 'CUSTOMER' });
    assert.equal(custLogin.status, 200);
    assert.equal(custLogin.data.user.role, 'CUSTOMER');
    const custByCode = await postJson('/api/auth/login', { username: 'KMS-C-9001', password: 'CustPass!1', expectedRole: 'CUSTOMER' });
    assert.equal(custByCode.status, 200);
    assert.equal(custByCode.data.user.role, 'CUSTOMER');
    for (const [u, p] of [['owner_test', 'OwnerPass!1'], ['admin_test', 'AdminPass!1'], ['staff_test', 'StaffPass!1'], ['mech_test', 'MechPass!1']]) {
      const denied = await postJson('/api/auth/login', { username: u, password: p, expectedRole: 'CUSTOMER' });
      assert.equal(denied.status, 403, `Expected 403 for ${u} on customer login`);
    }
    console.log('PASS [Customer Login]: Allows CUSTOMER only (username & Customer ID); blocks all other roles');

    const tokens = {
      OWNER: ownerLogin.data.token as string,
      ADMIN: adminLogin.data.token as string,
      STAFF: staffLogin.data.token as string,
      MECHANIC: mechLogin.data.token as string,
      CUSTOMER: custLogin.data.token as string,
    };

    // Strict verify endpoints
    const verifyMap: Array<[string, keyof typeof tokens]> = [
      ['/api/auth/verify-owner', 'OWNER'],
      ['/api/auth/verify-admin', 'ADMIN'],
      ['/api/auth/verify-staff', 'STAFF'],
      ['/api/auth/verify-mechanic', 'MECHANIC'],
      ['/api/auth/verify-customer', 'CUSTOMER'],
    ];
    for (const [endpoint, allowedRole] of verifyMap) {
      const unauth = await getJson(endpoint);
      assert.equal(unauth.status, 401, `Expected 401 unauthenticated for ${endpoint}`);
      for (const role of Object.keys(tokens) as Array<keyof typeof tokens>) {
        const res = await getJson(endpoint, tokens[role]);
        const expected = role === allowedRole ? 200 : 403;
        assert.equal(res.status, expected, `Expected ${expected} for ${role} on ${endpoint}`);
      }
    }
    console.log('PASS [RBAC Verify Endpoints]: Strict role isolation across all 5 roles and unauthenticated requests');

    // Owner-only sensitive routes blocked for Admin/Staff/Mechanic/Customer
    for (const ownerOnly of ['/api/owner/users', '/api/owner/backups', '/api/owner/security-logs']) {
      assert.equal((await getJson(ownerOnly)).status, 401);
      for (const role of ['ADMIN', 'STAFF', 'MECHANIC', 'CUSTOMER'] as const) {
        assert.equal((await getJson(ownerOnly, tokens[role])).status, 403, `${role} must be blocked from ${ownerOnly}`);
      }
      assert.equal((await getJson(ownerOnly, tokens.OWNER)).status, 200, `OWNER must access ${ownerOnly}`);
    }
    console.log('PASS [Owner-Only Routes]: Backups, security logs, and users blocked for all non-OWNER roles');

    // Management data field isolation: STAFF must not receive Purchase_Price or Mechanic_Price
    const adminProducts = await getJson('/api/management/products', tokens.ADMIN);
    assert.equal(adminProducts.status, 200);
    assert.equal(adminProducts.data.products[0].Purchase_Price, 700);
    assert.equal(adminProducts.data.products[0].Mechanic_Price, 850);

    const staffProducts = await getJson('/api/management/products', tokens.STAFF);
    assert.equal(staffProducts.status, 200);
    assert.equal('Purchase_Price' in staffProducts.data.products[0], false, 'STAFF must not receive Purchase_Price');
    assert.equal('Mechanic_Price' in staffProducts.data.products[0], false, 'STAFF must not receive Mechanic_Price');
    assert.equal(staffProducts.data.products[0].MRP, 1000);
    assert.equal(staffProducts.data.products[0].Retail_Price, 920);

    assert.equal((await getJson('/api/management/products', tokens.MECHANIC)).status, 403);
    assert.equal((await getJson('/api/management/products', tokens.CUSTOMER)).status, 403);
    assert.equal((await getJson('/api/management/enquiries', tokens.ADMIN)).status, 200);
    assert.equal((await getJson('/api/management/enquiries', tokens.STAFF)).status, 403);
    console.log('PASS [Data Protection]: STAFF sees MRP/Retail/Stock only; Purchase/Mechanic hidden; enquiries ADMIN/OWNER only');

    // Ensure pricing data completely untouched
    const saved = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assert.equal(saved.PRODUCTS[0].MRP, 1000);
    assert.equal(saved.PRODUCTS[0].Purchase_Price, 700);
    assert.equal(saved.PRODUCTS[0].Retail_Price, 920);
    assert.equal(saved.PRODUCTS[0].Mechanic_Price, 850);
    assert.equal(saved.PRODUCTS[0].Current_Stock, 10);
    console.log('PASS [Pricing Integrity]: Zero changes to MRP, Purchase Price, Retail, Mechanic, or Stock');

    console.log('\nALL SEPARATE LOGIN SYSTEM TESTS PASSED.');
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 300));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAILED:', err);
  process.exit(1);
});
