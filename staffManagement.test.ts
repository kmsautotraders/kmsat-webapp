import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { extractOrderPayload, normalizeOrderList, normalizeOrderRecord } from './src/utils/orderUtils';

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

function hashScryptPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not allocate free port')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // keep polling
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy at ${baseUrl} within ${timeoutMs}ms`);
}

async function stopChild(child: ChildProcess | null): Promise<void> {
  if (!child || child.exitCode !== null) return;
  child.kill('SIGTERM');
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

function assertNoSensitiveKeys(obj: unknown, pathLabel: string): void {
  const forbiddenKeys = new Set([
    'purchase_price',
    'purchaseprice',
    'mechanic_price',
    'mechanicprice',
    'cost',
    'cost_price',
    'costprice',
    'margin',
    'profit',
    'password_hash',
    'passwordhash',
    'salt',
  ]);
  const walk = (node: unknown, currentPath: string) => {
    if (node === null || node === undefined) return;
    if (Array.isArray(node)) {
      node.forEach((item, idx) => walk(item, `${currentPath}[${idx}]`));
      return;
    }
    if (typeof node === 'object') {
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        assert(
          !forbiddenKeys.has(k.toLowerCase()),
          `Sensitive key "${k}" leaked at ${currentPath}.${k} (${pathLabel})`
        );
        walk(v, `${currentPath}.${k}`);
      }
    }
  };
  walk(obj, 'root');
}

async function runTests(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-staff-e2e-'));
  const dataDir = path.join(tmpDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });

  const ownerSalt = 'owner-test-salt-1';
  const mechSalt = 'mech-test-salt-1';
  const nowIso = new Date().toISOString();

  const seedStore = {
    PRODUCTS: [
      {
        Product_ID: 'PRD-BAT-01',
        Product_Name: 'Amaron 4Ah Bike Battery',
        SKU: 'AMR-4AH-01',
        Brand: 'Amaron',
        Category: 'Batteries',
        MRP: 1500,
        Retail_Price: 1350,
        Mechanic_Price: 1180,
        Purchase_Price: 950,
        Current_Stock: 10,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
        Track_Serials: false,
      },
      {
        Product_ID: 'PRD-OIL-01',
        Product_Name: 'Castrol Power1 1L',
        SKU: 'CST-P1-1L',
        Brand: 'Castrol',
        Category: 'Oils',
        MRP: 550,
        Retail_Price: 500,
        Mechanic_Price: 430,
        Purchase_Price: 360,
        Current_Stock: 20,
        Minimum_Stock: 5,
        Status: 'ACTIVE',
        Image_URL: '',
        Track_Serials: false,
      },
      {
        Product_ID: 'PRD-LOW-01',
        Product_Name: 'Brake Shoe Low Stock',
        SKU: 'BRK-LOW-01',
        Brand: 'TVS',
        Category: 'Brakes',
        MRP: 300,
        Retail_Price: 260,
        Mechanic_Price: 220,
        Purchase_Price: 170,
        Current_Stock: 2,
        Minimum_Stock: 1,
        Status: 'ACTIVE',
        Image_URL: '',
        Track_Serials: false,
      },
    ],
    USERS: [
      {
        User_ID: 'USR-OWNER-1',
        Username: 'kmsowner',
        Full_Name: 'KMS Owner',
        Phone: '9876543210',
        Role: 'OWNER',
        Password_Hash: hashScryptPassword('owner-pass-2026', ownerSalt),
        Salt: ownerSalt,
        Active: true,
        Created_At: nowIso,
      },
      {
        User_ID: 'USR-MECH-1',
        Username: 'mechone',
        Full_Name: 'Mechanic One',
        Phone: '9000011111',
        Role: 'MECHANIC',
        Password_Hash: hashScryptPassword('mech-pass-2026', mechSalt),
        Salt: mechSalt,
        Active: true,
        Created_At: nowIso,
      },
    ],
    PURCHASES: [],
    PURCHASE_ITEMS: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    NOTIFICATIONS: [],
    OWNER_NOTIFICATIONS: [],
    LOYALTY_LEDGER: [],
    VERIFICATION_AUDIT_LOGS: [],
    PRODUCT_SERIALS: [],
    OFFERS: [],
    SETTINGS: {
      businessName: 'KMS AUTO TRADERS',
      currency: 'INR',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
      updatedAt: nowIso,
      settingsVersion: 1,
    },
  };

  fs.writeFileSync(path.join(dataDir, 'kms_store.json'), JSON.stringify(seedStore, null, 2), 'utf8');

  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const env = { ...process.env };
  delete env.SESSION_SECRET;
  delete env.DATABASE_URL;
  delete env.SQL_HOST;
  delete env.SQL_DB_NAME;
  delete env.SQL_USER;
  delete env.SQL_PASSWORD;
  delete env.PGHOST;
  delete env.PGDATABASE;
  delete env.PGUSER;
  delete env.PGPASSWORD;
  env.NODE_ENV = 'production';
  env.PORT = String(port);
  env.KMS_DATA_DIR = dataDir;
  env.SKIP_DB_SYNC = '1';

  let proc: ChildProcess | null = null;
  let logs = '';

  try {
    proc = spawn(tsxBin, ['server.ts'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    proc.stdout?.on('data', (d) => (logs += d.toString()));
    proc.stderr?.on('data', (d) => (logs += d.toString()));
    await waitForHealth(baseUrl);

    // 1. Owner login
    const ownerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsowner', password: 'owner-pass-2026', expectedRole: 'OWNER' }),
    });
    assertEqual(ownerLoginRes.status, 200, 'Owner login succeeds');
    const ownerLoginJson = (await ownerLoginRes.json()) as { token: string };
    const ownerHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ownerLoginJson.token}`,
    };

    // 2. Owner verifies initial Staff incentive system is disabled by default
    const initIncRes = await fetch(`${baseUrl}/api/owner/staff-incentives/config`, { headers: ownerHeaders });
    assertEqual(initIncRes.status, 200, 'Get incentive config');
    const initIncJson = (await initIncRes.json()) as { ok: boolean; config: { enabled: boolean } };
    assertEqual(initIncJson.config.enabled, false, 'Staff incentive system MUST be disabled by default');

    // 3. Owner creates Raj (KMS-ST-001) and Kumar (KMS-ST-002)
    const rajCreateRes = await fetch(`${baseUrl}/api/owner/staff`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Raj Kumar',
        phone: '9884000001',
        username: 'rajstaff',
        password: 'raj-password-1',
        confirmPassword: 'raj-password-1',
        email: 'raj@example.com',
        designation: 'Counter Sales Executive',
        role: 'OWNER', // Attempt privilege escalation — MUST be forced to STAFF
      }),
    });
    assertEqual(rajCreateRes.status, 201, 'Create Raj succeeds');
    const rajCreateJson = (await rajCreateRes.json()) as {
      ok: boolean;
      staff: { User_ID: string; Staff_Code: string; Role: string; Username: string };
      nextStaffCode: string;
    };
    assertEqual(rajCreateJson.staff.Staff_Code, 'KMS-ST-001', 'First Staff ID is KMS-ST-001');
    assertEqual(rajCreateJson.staff.Role, 'STAFF', 'Role forced to STAFF even if OWNER sent');
    assertEqual(rajCreateJson.nextStaffCode, 'KMS-ST-002', 'Next Staff ID preview is KMS-ST-002');
    assertNoSensitiveKeys(rajCreateJson, 'POST /api/owner/staff Raj');
    const rajId = rajCreateJson.staff.User_ID;

    const kumarCreateRes = await fetch(`${baseUrl}/api/owner/staff`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Kumaravel S',
        phone: '9884000002',
        username: 'kumarstaff',
        password: 'kumar-password-1',
        confirmPassword: 'kumar-password-1',
      }),
    });
    assertEqual(kumarCreateRes.status, 201, 'Create Kumar succeeds');
    const kumarCreateJson = (await kumarCreateRes.json()) as {
      staff: { User_ID: string; Staff_Code: string };
    };
    assertEqual(kumarCreateJson.staff.Staff_Code, 'KMS-ST-002', 'Second Staff ID is KMS-ST-002');
    const kumarId = kumarCreateJson.staff.User_ID;

    // 4. Duplicate username & mobile rejected (409)
    const dupUserRes = await fetch(`${baseUrl}/api/owner/staff`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Dup Username',
        phone: '9884000099',
        username: 'RAJSTAFF',
        password: 'password-123',
        confirmPassword: 'password-123',
      }),
    });
    assertEqual(dupUserRes.status, 409, 'Duplicate username rejected with 409');

    const dupPhoneRes = await fetch(`${baseUrl}/api/owner/staff`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Dup Phone',
        phone: '9884000001',
        username: 'unique_dup_phone',
        password: 'password-123',
        confirmPassword: 'password-123',
      }),
    });
    assertEqual(dupPhoneRes.status, 409, 'Duplicate mobile rejected with 409');

    // 5. Concurrent Staff creation produces unique sequential IDs
    const [c1, c2] = await Promise.all([
      fetch(`${baseUrl}/api/owner/staff`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          fullName: 'Concurrent One',
          phone: '9884000011',
          username: 'conc_one',
          password: 'password-123',
          confirmPassword: 'password-123',
        }),
      }),
      fetch(`${baseUrl}/api/owner/staff`, {
        method: 'POST',
        headers: ownerHeaders,
        body: JSON.stringify({
          fullName: 'Concurrent Two',
          phone: '9884000012',
          username: 'conc_two',
          password: 'password-123',
          confirmPassword: 'password-123',
        }),
      }),
    ]);
    assertEqual(c1.status, 201, 'Concurrent 1 created');
    assertEqual(c2.status, 201, 'Concurrent 2 created');
    const c1Json = (await c1.json()) as { staff: { Staff_Code: string } };
    const c2Json = (await c2.json()) as { staff: { Staff_Code: string } };
    const concCodes = [c1Json.staff.Staff_Code, c2Json.staff.Staff_Code].sort();
    assertEqual(concCodes[0], 'KMS-ST-003', 'Concurrent ID 1 is KMS-ST-003');
    assertEqual(concCodes[1], 'KMS-ST-004', 'Concurrent ID 2 is KMS-ST-004');

    // 6. Edit Raj keeps Staff_Code KMS-ST-001 immutable
    const editRajRes = await fetch(`${baseUrl}/api/owner/staff/${rajId}`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Raj Kumar V',
        phone: '9884000009',
        staffCode: 'KMS-ST-999', // must be ignored
        role: 'OWNER', // must be ignored
      }),
    });
    assertEqual(editRajRes.status, 200, 'Edit Raj succeeds');
    const editRajJson = (await editRajRes.json()) as { staff: { Staff_Code: string; Role: string; Full_Name: string } };
    assertEqual(editRajJson.staff.Staff_Code, 'KMS-ST-001', 'Staff ID immutable on edit');
    assertEqual(editRajJson.staff.Role, 'STAFF', 'Role immutable on edit');
    assertEqual(editRajJson.staff.Full_Name, 'Raj Kumar V', 'Full name updated');

    // 7. Dedicated /api/staff/login checks
    const ownerOnStaffLogin = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsowner', password: 'owner-pass-2026' }),
    });
    assertEqual(ownerOnStaffLogin.status, 401, 'Owner credentials rejected on /api/staff/login');

    const badStaffPass = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rajstaff', password: 'wrong-password' }),
    });
    assertEqual(badStaffPass.status, 401, 'Wrong Staff password rejected on /api/staff/login');

    // Login by username
    const rajLoginUserRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rajstaff', password: 'raj-password-1' }),
    });
    assertEqual(rajLoginUserRes.status, 200, 'Raj login by username succeeds');
    const rajLoginUserJson = (await rajLoginUserRes.json()) as {
      token: string;
      user: { role: string; staffCode: string };
    };
    assertEqual(rajLoginUserJson.user.role, 'STAFF', 'Raj session role is STAFF');
    assertEqual(rajLoginUserJson.user.staffCode, 'KMS-ST-001', 'Raj session staffCode is KMS-ST-001');

    // Login by Staff ID (KMS-ST-001, case-insensitive) & verify /api/auth/session preserves staffCode
    const rajLoginStaffIdRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'kms-st-001', password: 'raj-password-1' }),
    });
    assertEqual(rajLoginStaffIdRes.status, 200, 'Raj login by Staff ID (KMS-ST-001) succeeds');
    const rajLoginStaffIdJson = (await rajLoginStaffIdRes.json()) as {
      token: string;
      user: { role: string; staffCode: string };
    };
    assertEqual(rajLoginStaffIdJson.user.staffCode, 'KMS-ST-001', 'Staff ID login returns staffCode KMS-ST-001');

    const staffSessionRes = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${rajLoginStaffIdJson.token}` },
    });
    assertEqual(staffSessionRes.status, 200, 'GET /api/auth/session succeeds for Staff');
    const staffSessionJson = (await staffSessionRes.json()) as {
      authenticated: boolean;
      user: { role: string; staffCode?: string };
    };
    assertEqual(staffSessionJson.authenticated, true, 'Staff session authenticated');
    assertEqual(staffSessionJson.user.staffCode, 'KMS-ST-001', 'Session hydration preserves staffCode');

    // Login by updated 10-digit mobile
    const rajLoginMobileRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9884000009', password: 'raj-password-1' }),
    });
    assertEqual(rajLoginMobileRes.status, 200, 'Raj login by 10-digit mobile succeeds');
    const rajLoginMobileJson = (await rajLoginMobileRes.json()) as { token: string };
    const rajHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${rajLoginMobileJson.token}`,
    };

    // Kumar login
    const kumarLoginRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kumarstaff', password: 'kumar-password-1' }),
    });
    assertEqual(kumarLoginRes.status, 200, 'Kumar login succeeds');
    const kumarLoginJson = (await kumarLoginRes.json()) as { token: string };
    const kumarHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${kumarLoginJson.token}`,
    };

    // 8. Raj checks /me, /dashboard, /products, /orders with 0 orders — ZERO sensitive keys leaked
    for (const ep of ['/api/staff/me', '/api/staff/dashboard', '/api/staff/products', '/api/staff/orders']) {
      const r = await fetch(`${baseUrl}${ep}`, { headers: rajHeaders });
      assertEqual(r.status, 200, `GET ${ep} succeeds`);
      const json = await r.json();
      assertNoSensitiveKeys(json, `GET ${ep}`);
      if (ep === '/api/staff/orders') {
        assertEqual((json as { orders: unknown[] }).orders.length, 0, 'Initial 0 orders handled cleanly');
      }
      if (ep === '/api/staff/dashboard') {
        assertEqual((json as { kpis: { todayOrders: number } }).kpis.todayOrders, 0, '0 todayOrders initially');
      }
    }

    // 9. Raj registers a new customer (UNVERIFIED, auto KMS-C-xxxx, duplicate rejected)
    const custRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        fullName: 'Arun Customer',
        mobile: '9777700001',
        email: 'arun@example.com',
      }),
    });
    assertEqual(custRes.status, 201, 'Staff customer registration succeeds');
    const custJson = (await custRes.json()) as {
      customer: { User_ID: string; Customer_Code: string; Verification_Status: string };
    };
    assert(/^KMS-C-\d+$/.test(custJson.customer.Customer_Code), 'Auto Customer ID format KMS-C-xxxx');
    assertEqual(custJson.customer.Verification_Status, 'UNVERIFIED', 'Customer starts UNVERIFIED');
    const arunId = custJson.customer.User_ID;

    const dupCustRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({ fullName: 'Arun Dup', mobile: '9777700001' }),
    });
    assertEqual(dupCustRes.status, 409, 'Duplicate customer mobile rejected with 409');

    // No delete customer endpoint for Staff
    const delCustRes = await fetch(`${baseUrl}/api/staff/customers/${arunId}`, {
      method: 'DELETE',
      headers: rajHeaders,
    });
    assert(delCustRes.status === 404 || delCustRes.status === 403, 'Staff cannot delete customers');

    // 10. Raj creates Customer Order (KMS-ORD-000001) — stock NOT reduced
    const orderPayload = {
      customerId: arunId,
      items: [{ productId: 'PRD-BAT-01', quantity: 2 }],
      gstEnabled: true,
      gstRatePct: 18,
      notes: 'Evening pickup',
      idempotencyKey: 'ord-idem-raj-1',
    };
    const ordRes = await fetch(`${baseUrl}/api/staff/orders`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify(orderPayload),
    });
    assertEqual(ordRes.status, 201, 'Raj creates order');
    const ordJson = (await ordRes.json()) as {
      order: { Order_No: string; Order_ID: string; Subtotal: number; Gst_Amount: number; Total_Amount: number; Staff_Code: string; Status: string };
    };
    assertEqual(ordJson.order.Order_No, 'KMS-ORD-000001', 'First Order ID is KMS-ORD-000001');
    assertEqual(ordJson.order.Staff_Code, 'KMS-ST-001', 'Order stamped with Raj Staff ID');
    assertEqual(ordJson.order.Subtotal, 2700, 'Order subtotal uses server-derived Retail_Price (1350*2)');
    assertEqual(ordJson.order.Gst_Amount, 486, 'Order GST 18% computed');
    assertEqual(ordJson.order.Total_Amount, 3186, 'Order total includes GST');
    assertEqual(ordJson.order.Status, 'PENDING', 'Order starts PENDING');
    assertNoSensitiveKeys(ordJson, 'POST /api/staff/orders');
    const rajOrderId = ordJson.order.Order_ID;

    // Duplicate idempotencyKey blocked
    const dupOrdRes = await fetch(`${baseUrl}/api/staff/orders`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify(orderPayload),
    });
    assertEqual(dupOrdRes.status, 409, 'Duplicate order idempotencyKey rejected');

    // Insufficient stock order blocked
    const overOrdRes = await fetch(`${baseUrl}/api/staff/orders`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        customerId: arunId,
        items: [{ productId: 'PRD-LOW-01', quantity: 5 }],
      }),
    });
    assertEqual(overOrdRes.status, 400, 'Insufficient stock order blocked');

    // Confirm physical stock NOT reduced on order creation
    const prodsAfterOrder = (await (await fetch(`${baseUrl}/api/staff/products`, { headers: rajHeaders })).json()) as {
      products: Array<{ Product_ID: string; Current_Stock: number }>;
    };
    const batAfterOrder = prodsAfterOrder.products.find((p) => p.Product_ID === 'PRD-BAT-01');
    assertEqual(batAfterOrder?.Current_Stock, 10, 'Order creation MUST NOT reduce physical stock');

    // Order status lifecycle — verify response ALWAYS has canonical order.Order_No
    for (const nextStatus of ['CONFIRMED', 'PROCESSING', 'READY_FOR_DELIVERY', 'COMPLETED']) {
      const stRes = await fetch(`${baseUrl}/api/staff/orders/${rajOrderId}`, {
        method: 'PATCH',
        headers: rajHeaders,
        body: JSON.stringify({ status: nextStatus }),
      });
      assertEqual(stRes.status, 200, `Raj updates own order to ${nextStatus}`);
      const stJson = (await stRes.json()) as { ok: boolean; order: { Order_No: string; Status: string } };
      assertEqual(stJson.order.Order_No, 'KMS-ORD-000001', `PATCH returns Order_No for ${nextStatus}`);
      assertEqual(stJson.order.Status, nextStatus, `PATCH returns updated Status ${nextStatus}`);
      assertNoSensitiveKeys(stJson, `PATCH /api/staff/orders (${nextStatus})`);
    }

    // Create a second order and cancel it (must stay in history & excluded from sales)
    const cancelOrdRes = await fetch(`${baseUrl}/api/staff/orders`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        customerId: arunId,
        items: [{ productId: 'PRD-OIL-01', quantity: 1 }],
      }),
    });
    assertEqual(cancelOrdRes.status, 201, 'Second order created');
    const cancelOrdJson = (await cancelOrdRes.json()) as { order: { Order_ID: string; Order_No: string } };
    assertEqual(cancelOrdJson.order.Order_No, 'KMS-ORD-000002', 'Second Order ID is KMS-ORD-000002');
    const cancelPatchRes = await fetch(`${baseUrl}/api/staff/orders/${cancelOrdJson.order.Order_ID}`, {
      method: 'PATCH',
      headers: rajHeaders,
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    assertEqual(cancelPatchRes.status, 200, 'Raj cancels own second order');

    // Create a third order and convert it directly to a Sales Invoice
    const convOrdRes = await fetch(`${baseUrl}/api/staff/orders`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        customerId: arunId,
        items: [{ productId: 'PRD-OIL-01', quantity: 1 }],
      }),
    });
    assertEqual(convOrdRes.status, 201, 'Third order created for invoice conversion');
    const convOrdJson = (await convOrdRes.json()) as { order: { Order_ID: string; Order_No: string } };
    assertEqual(convOrdJson.order.Order_No, 'KMS-ORD-000003', 'Third Order ID is KMS-ORD-000003');
    const convSaleRes = await fetch(`${baseUrl}/api/staff/sales`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        buyerUserId: arunId,
        orderId: convOrdJson.order.Order_ID,
        items: [{ productId: 'PRD-OIL-01', quantity: 1, unitPrice: 500 }],
        paymentMode: 'CASH',
      }),
    });
    assertEqual(convSaleRes.status, 201, 'Convert order to Sales Invoice succeeds');
    const convSaleJson = (await convSaleRes.json()) as {
      sale: { Invoice_No: string; Total_Amount: number };
      convertedOrder?: { Order_No: string; Status: string };
    };
    assertEqual(convSaleJson.convertedOrder?.Order_No, 'KMS-ORD-000003', 'Converted order retains Order_No');
    assertEqual(convSaleJson.convertedOrder?.Status, 'COMPLETED', 'Converted order becomes COMPLETED');
    assertNoSensitiveKeys(convSaleJson, 'POST /api/staff/sales conversion');

    // Owner GET /api/owner/orders & PATCH /api/owner/orders/:id canonical Order_No checks
    const ownerOrdersRes = await fetch(`${baseUrl}/api/owner/orders`, { headers: ownerHeaders });
    assertEqual(ownerOrdersRes.status, 200, 'Owner GET /api/owner/orders succeeds');
    const ownerOrdersJson = (await ownerOrdersRes.json()) as { orders: Array<{ Order_No?: string }> };
    assert(ownerOrdersJson.orders.length >= 3, 'Owner sees created orders');
    assert(ownerOrdersJson.orders.every((o) => Boolean(o && o.Order_No)), 'Every order has Order_No');

    const ownerPatchRes = await fetch(`${baseUrl}/api/owner/orders/${convOrdJson.order.Order_ID}`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ status: 'COMPLETED' }),
    });
    assertEqual(ownerPatchRes.status, 200, 'Owner PATCH /api/owner/orders/:id succeeds');
    const ownerPatchJson = (await ownerPatchRes.json()) as { order?: { Order_No?: string } };
    assertEqual(ownerPatchJson.order?.Order_No, 'KMS-ORD-000003', 'Owner PATCH returns canonical Order_No');

    // Client-side orderUtils normalization checks (null/undefined/camelCase safety)
    assertEqual(normalizeOrderRecord(undefined), null, 'normalizeOrderRecord rejects undefined');
    assertEqual(normalizeOrderRecord(null), null, 'normalizeOrderRecord rejects null');
    assertEqual(extractOrderPayload({ ok: true }), null, 'extractOrderPayload safely returns null if order omitted');
    const mixedNormalized = normalizeOrderList([
      undefined,
      null,
      {},
      { orderId: 'ORD-LEGACY-1', orderNo: 'KMS-ORD-LEGACY-1', buyerName: 'Test Buyer', totalAmount: 450, items: [{ productId: 'P1', quantity: 2, unitPrice: 225 }] },
    ]);
    assertEqual(mixedNormalized.length, 1, 'normalizeOrderList drops undefined/null/malformed records');
    assertEqual(mixedNormalized[0].Order_No, 'KMS-ORD-LEGACY-1', 'normalizeOrderList maps camelCase orderNo to Order_No');
    assertEqual(mixedNormalized[0].Total_Amount, 450, 'normalizeOrderList maps camelCase totalAmount');
    assertEqual(mixedNormalized[0].Items.length, 1, 'normalizeOrderList maps camelCase items');

    // 11. Raj creates Sales Invoice — deducts stock, blocks below Purchase_Price WITHOUT leaking it
    const batteryNoSerialRes = await fetch(`${baseUrl}/api/staff/sales`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        buyerUserId: arunId,
        items: [{ productId: 'PRD-BAT-01', quantity: 1, unitPrice: 1350 }],
      }),
    });
    assertEqual(batteryNoSerialRes.status, 400, 'Battery sale without serial numbers properly blocked (400)');

    const belowCostRes = await fetch(`${baseUrl}/api/staff/sales`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify({
        buyerUserId: arunId,
        items: [{ productId: 'PRD-OIL-01', quantity: 1, unitPrice: 300 }], // Purchase_Price is 360
      }),
    });
    assertEqual(belowCostRes.status, 400, 'Below Purchase_Price sale blocked with 400');
    const belowCostText = await belowCostRes.text();
    assert(!belowCostText.includes('360'), 'Error message MUST NEVER leak actual Purchase_Price (360)');
    assert(!/purchase/i.test(belowCostText), 'Error message MUST NOT expose Purchase_Price terminology');

    const salePayload = {
      buyerUserId: arunId,
      items: [{ productId: 'PRD-OIL-01', quantity: 3, unitPrice: 500 }],
      gstEnabled: true,
      gstRatePct: 18,
      paymentMode: 'UPI',
      idempotencyKey: 'sale-idem-raj-1',
    };
    const saleRes = await fetch(`${baseUrl}/api/staff/sales`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify(salePayload),
    });
    const saleBodyText = await saleRes.text();
    assertEqual(saleRes.status, 201, `Raj creates sales invoice (got ${saleRes.status}: ${saleBodyText})`);
    const saleJson = JSON.parse(saleBodyText) as {
      sale: { Sale_ID: string; Invoice_No: string; Subtotal: number; Gst_Amount: number; Total_Amount: number; Staff_Code: string };
      saleItems: Array<Record<string, unknown>>;
    };
    assertEqual(saleJson.sale.Subtotal, 1500, 'Sale subtotal 500*3');
    assertEqual(saleJson.sale.Gst_Amount, 270, 'Sale GST 18%');
    assertEqual(saleJson.sale.Total_Amount, 1770, 'Sale total 1770');
    assertEqual(saleJson.sale.Staff_Code, 'KMS-ST-001', 'Sale stamped with Raj Staff ID');
    assertNoSensitiveKeys(saleJson, 'POST /api/staff/sales');

    // Duplicate sale idempotencyKey blocked
    const dupSaleRes = await fetch(`${baseUrl}/api/staff/sales`, {
      method: 'POST',
      headers: rajHeaders,
      body: JSON.stringify(salePayload),
    });
    assertEqual(dupSaleRes.status, 409, 'Duplicate sale idempotencyKey rejected');

    // Confirm physical stock IS reduced on finalized sales (20 - 3 - 1 = 16)
    const prodsAfterSale = (await (await fetch(`${baseUrl}/api/staff/products`, { headers: rajHeaders })).json()) as {
      products: Array<{ Product_ID: string; Current_Stock: number }>;
    };
    const oilAfterSale = prodsAfterSale.products.find((p) => p.Product_ID === 'PRD-OIL-01');
    assertEqual(oilAfterSale?.Current_Stock, 16, 'Finalized sales deduct physical stock (20 - 3 - 1 = 16)');

    // 12. Cross-Staff isolation: Kumar cannot view or edit Raj's orders or sales
    const kumarOrders = (await (await fetch(`${baseUrl}/api/staff/orders`, { headers: kumarHeaders })).json()) as { orders: Array<unknown> };
    assertEqual(kumarOrders.orders.length, 0, 'Kumar sees 0 of Raj orders on /api/staff/orders');

    const kumarSales = (await (await fetch(`${baseUrl}/api/staff/sales`, { headers: kumarHeaders })).json()) as { sales: Array<unknown> };
    assertEqual(kumarSales.sales.length, 0, 'Kumar sees 0 of Raj sales on /api/staff/sales');

    const kumarMgmtOrders = (await (await fetch(`${baseUrl}/api/management/orders`, { headers: kumarHeaders })).json()) as { orders: Array<unknown> };
    assertEqual(kumarMgmtOrders.orders.length, 0, 'Kumar sees 0 of Raj orders on /api/management/orders');

    const kumarMgmtSales = (await (await fetch(`${baseUrl}/api/management/sales`, { headers: kumarHeaders })).json()) as { sales: Array<unknown> };
    assertEqual(kumarMgmtSales.sales.length, 0, 'Kumar sees 0 of Raj sales on /api/management/sales');

    const kumarPatchRajOrder = await fetch(`${baseUrl}/api/staff/orders/${rajOrderId}`, {
      method: 'PATCH',
      headers: kumarHeaders,
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    assertEqual(kumarPatchRajOrder.status, 403, 'Kumar blocked (403) editing Raj order via /api/staff/orders');

    const kumarPatchRajMgmtOrder = await fetch(`${baseUrl}/api/management/orders/${rajOrderId}`, {
      method: 'PATCH',
      headers: kumarHeaders,
      body: JSON.stringify({ status: 'CANCELLED' }),
    });
    assertEqual(kumarPatchRajMgmtOrder.status, 403, 'Kumar blocked (403) editing Raj order via /api/management/orders');

    // 13. Strict Owner-only HTTP 403 enforcement for Staff
    const forbiddenChecks: Array<[string, string, unknown?]> = [
      ['GET', '/api/owner/purchases'],
      ['POST', '/api/owner/purchases', { items: [] }],
      ['GET', '/api/owner/sales'],
      ['POST', '/api/owner/sales', { items: [] }],
      ['GET', '/api/owner/users'],
      ['POST', '/api/owner/users', { username: 'hack' }],
      ['GET', '/api/owner/staff'],
      ['GET', '/api/owner/products'],
      ['GET', '/api/owner/pricing/settings'],
      ['GET', '/api/owner/accounting'],
      ['POST', '/api/owner/sheets-auth', { username: 'x', password: 'y' }],
    ];
    for (const [method, endpoint, body] of forbiddenChecks) {
      const r = await fetch(`${baseUrl}${endpoint}`, {
        method,
        headers: rajHeaders,
        ...(body ? { body: JSON.stringify(body) } : {}),
      });
      assertEqual(r.status, 403, `Staff MUST get 403 on ${method} ${endpoint} (got ${r.status})`);
    }

    // 14. Owner Profile, Performance Reports & CSV export
    const rajProfileRes = await fetch(`${baseUrl}/api/owner/staff/${rajId}`, { headers: ownerHeaders });
    assertEqual(rajProfileRes.status, 200, 'Owner fetches Raj profile');
    const rajProfileJson = (await rajProfileRes.json()) as {
      staff: { invoicesCount: number; totalSales: number; ordersCount: number };
    };
    assertEqual(rajProfileJson.staff.invoicesCount, 2, 'Raj has 2 finalized invoices');
    assertEqual(rajProfileJson.staff.totalSales, 2270, 'Raj total sales is 2270 (1770 + 500)');

    const reportRes = await fetch(`${baseUrl}/api/owner/staff-reports?preset=today`, { headers: ownerHeaders });
    assertEqual(reportRes.status, 200, 'Owner fetches daily staff report');
    const reportJson = (await reportRes.json()) as {
      rows: Array<{ staffCode: string; invoicesCount: number; totalSales: number; cancelledOrdersCount: number }>;
    };
    const rajReport = reportJson.rows.find((r) => r.staffCode === 'KMS-ST-001');
    assertEqual(rajReport?.invoicesCount, 2, 'Report shows 2 invoices for Raj');
    assertEqual(rajReport?.totalSales, 2270, 'Report shows 2270 sales for Raj');
    assertEqual(rajReport?.cancelledOrdersCount, 1, 'Report tracks 1 cancelled order separately');

    const csvRes = await fetch(`${baseUrl}/api/owner/staff-reports/export?preset=today`, { headers: ownerHeaders });
    assertEqual(csvRes.status, 200, 'Owner exports staff report CSV');
    const csvText = await csvRes.text();
    assert(csvText.includes('KMS-ST-001') && csvText.includes('2270'), 'CSV export includes Raj sales data');

    // 15. Optional Staff Incentive System
    const monthKey = new Date().toISOString().slice(0, 7);
    const approveWhileDisabled = await fetch(`${baseUrl}/api/owner/staff-incentives/approve`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ staffUserId: rajId, monthKey, action: 'APPROVE' }),
    });
    assertEqual(approveWhileDisabled.status, 400, 'Cannot approve incentive while system is disabled');

    const enableIncRes = await fetch(`${baseUrl}/api/owner/staff-incentives/config`, {
      method: 'PUT',
      headers: ownerHeaders,
      body: JSON.stringify({
        enabled: true,
        fixedPerInvoice: 50,
        salesPercent: 2,
        monthlySalesTarget: 1500,
        targetAchievementBonus: 250,
      }),
    });
    assertEqual(enableIncRes.status, 200, 'Owner enables incentive system');

    // Raj sees 0 incentives BEFORE approval
    const rajIncBefore = (await (await fetch(`${baseUrl}/api/staff/incentives`, { headers: rajHeaders })).json()) as {
      enabled: boolean;
      incentives: Array<unknown>;
    };
    assertEqual(rajIncBefore.enabled, true, 'Raj sees incentives enabled');
    assertEqual(rajIncBefore.incentives.length, 0, 'Unapproved incentives hidden from Staff');

    // Owner approves Raj incentive: 50*2 + 2%*2270 (45.40) + 250 bonus = 395.40
    const approveRes = await fetch(`${baseUrl}/api/owner/staff-incentives/approve`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ staffUserId: rajId, monthKey, action: 'APPROVE' }),
    });
    assertEqual(approveRes.status, 200, 'Owner approves Raj incentive');
    const approveJson = (await approveRes.json()) as { payout: { totalIncentiveAmount: number; status: string } };
    assertEqual(approveJson.payout.status, 'APPROVED', 'Incentive status APPROVED');
    assertEqual(approveJson.payout.totalIncentiveAmount, 395.4, 'Incentive formula accurate (100 + 45.40 + 250)');

    // Raj sees approved incentive; Kumar sees 0
    const rajIncAfter = (await (await fetch(`${baseUrl}/api/staff/incentives`, { headers: rajHeaders })).json()) as {
      incentives: Array<{ totalIncentiveAmount: number }>;
    };
    assertEqual(rajIncAfter.incentives.length, 1, 'Raj sees own approved incentive');
    assertEqual(rajIncAfter.incentives[0].totalIncentiveAmount, 395.4, 'Approved amount matches');

    const kumarIncAfter = (await (await fetch(`${baseUrl}/api/staff/incentives`, { headers: kumarHeaders })).json()) as {
      incentives: Array<unknown>;
    };
    assertEqual(kumarIncAfter.incentives.length, 0, 'Kumar cannot see Raj incentive');

    // 16. Password reset by Owner — invalidates stale token, bumps Session_Version, and persists new login on /api/auth/verify-staff
    const resetRes = await fetch(`${baseUrl}/api/owner/staff/${rajId}/reset-password`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ newPassword: 'raj-new-password-2', confirmPassword: 'raj-new-password-2' }),
    });
    assertEqual(resetRes.status, 200, 'Owner resets Raj password');

    const staleResetCheck = await fetch(`${baseUrl}/api/auth/verify-staff`, { headers: rajHeaders });
    assertEqual(staleResetCheck.status, 401, 'Old Staff token invalidated immediately after password reset');

    const oldPassRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rajstaff', password: 'raj-password-1' }),
    });
    assertEqual(oldPassRes.status, 401, 'Old password fails after reset');

    const newPassRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rajstaff', password: 'raj-new-password-2' }),
    });
    assertEqual(newPassRes.status, 200, 'New password succeeds after reset');
    const newPassJson = (await newPassRes.json()) as { token: string; csrfToken: string };
    const rajRefreshedHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${newPassJson.token}`,
      'X-CSRF-Token': newPassJson.csrfToken,
    };

    const verifyAfterReset = await fetch(`${baseUrl}/api/auth/verify-staff`, { headers: rajRefreshedHeaders });
    assertEqual(verifyAfterReset.status, 200, 'Staff verify-staff persists after password reset (Session_Version >= 2)');

    const sessionAfterReset = (await (
      await fetch(`${baseUrl}/api/auth/session`, { headers: rajRefreshedHeaders })
    ).json()) as { authenticated: boolean; user?: { role: string } };
    assertEqual(sessionAfterReset.authenticated, true, 'Staff /api/auth/session persists across refresh after reset');
    assertEqual(sessionAfterReset.user?.role, 'STAFF', 'Staff session preserves STAFF role');

    // Alternate Staff login endpoints & Staff logout revocation
    for (const aliasPath of ['/api/staff/auth/login', '/api/auth/staff/login', '/api/auth/staff-login']) {
      const aliasRes = await fetch(`${baseUrl}${aliasPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: 'KMS-ST-001', password: 'raj-new-password-2' }),
      });
      assertEqual(aliasRes.status, 200, `Staff login alias ${aliasPath} succeeds with Staff ID`);
    }

    const staffLogoutRes = await fetch(`${baseUrl}/api/staff/logout`, {
      method: 'POST',
      headers: rajRefreshedHeaders,
    });
    assertEqual(staffLogoutRes.status, 200, 'POST /api/staff/logout succeeds');

    const postLogoutVerify = await fetch(`${baseUrl}/api/auth/verify-staff`, { headers: rajRefreshedHeaders });
    assertEqual(postLogoutVerify.status, 401, 'Staff token rejected after /api/staff/logout');

    // 17. Deactivate Raj -> existing session rejected (401), new login blocked (403), ID never reused, history kept
    const deactRes = await fetch(`${baseUrl}/api/owner/staff/${rajId}/status`, {
      method: 'PATCH',
      headers: ownerHeaders,
      body: JSON.stringify({ active: false }),
    });
    assertEqual(deactRes.status, 200, 'Owner deactivates Raj');

    const staleSessionRes = await fetch(`${baseUrl}/api/staff/me`, { headers: rajHeaders });
    assertEqual(staleSessionRes.status, 401, 'Deactivated Staff existing session rejected (401)');

    const deactLoginRes = await fetch(`${baseUrl}/api/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rajstaff', password: 'raj-new-password-2' }),
    });
    assertEqual(deactLoginRes.status, 403, 'Deactivated Staff login blocked (403)');

    // Create Suresh — must receive KMS-ST-005 (never reuse KMS-ST-001!)
    const sureshRes = await fetch(`${baseUrl}/api/owner/staff`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({
        fullName: 'Suresh Babu',
        phone: '9884000055',
        username: 'sureshstaff',
        password: 'suresh-password-1',
        confirmPassword: 'suresh-password-1',
      }),
    });
    assertEqual(sureshRes.status, 201, 'Create Suresh succeeds');
    const sureshJson = (await sureshRes.json()) as { staff: { Staff_Code: string } };
    assertEqual(sureshJson.staff.Staff_Code, 'KMS-ST-005', 'Deactivated Staff ID KMS-ST-001 NEVER reused');

    // Raj history remains intact in Owner reports
    const reportAfterDeact = (await (await fetch(`${baseUrl}/api/owner/staff-reports?preset=today`, { headers: ownerHeaders })).json()) as {
      rows: Array<{ staffCode: string; active: boolean; totalSales: number; invoicesCount: number }>;
    };
    const rajStillThere = reportAfterDeact.rows.find((r) => r.staffCode === 'KMS-ST-001');
    assert(Boolean(rajStillThere), 'Deactivated Raj remains in historical Owner reports');
    assertEqual(rajStillThere?.active, false, 'Raj marked inactive in reports');
    assertEqual(rajStillThere?.totalSales, 2270, 'Raj historical sales preserved');
    assertEqual(kumarId !== rajId, true, 'Distinct Staff User_IDs');

    console.log('ALL STAFF MANAGEMENT E2E TESTS PASSED!');
  } catch (err) {
    console.error('TEST FAILURE:', err);
    console.error('SERVER LOGS:\n', logs);
    process.exitCode = 1;
  } finally {
    await stopChild(proc);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

void runTests();
