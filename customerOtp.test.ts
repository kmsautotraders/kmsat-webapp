import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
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
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

function readCapturedOtp(captureFile: string, phoneNormalized: string, challengeId: string): string {
  const raw = fs.readFileSync(captureFile, 'utf8');
  const lines = raw.trim().split('\n').filter(Boolean);
  for (let i = lines.length - 1; i >= 0; i--) {
    const parsed = JSON.parse(lines[i]) as {
      challengeId: string;
      phoneNormalized: string;
      otp: string;
    };
    if (parsed.challengeId === challengeId && parsed.phoneNormalized === phoneNormalized) {
      return parsed.otp;
    }
  }
  throw new Error(`OTP not captured for ${phoneNormalized} (${challengeId})`);
}

async function run() {
  // 1. Static isolation & UI wiring checks
  const loginSrc = fs.readFileSync(path.resolve('src/components/LoginView.tsx'), 'utf8');
  assert(loginSrc.includes('/api/customer/auth/register'), 'LoginView must support customer registration');
  assert(loginSrc.includes('/api/mechanic/login'), 'LoginView must preserve Mechanic login');
  assert(loginSrc.includes('/api/auth/login'), 'LoginView must preserve Customer ID / Management login');

  const customerSrc = fs.readFileSync(path.resolve('src/components/CustomerView.tsx'), 'utf8');
  assert(customerSrc.includes('/api/customer/profile'), 'CustomerView must support progressive profile updates');

  const ownerSrc = fs.readFileSync(path.resolve('src/components/OwnerView.tsx'), 'utf8');
  assert(ownerSrc.includes("id: 'customers'"), 'OwnerView must include Customers & Alerts sidebar item');
  assert(ownerSrc.includes('<OwnerCustomersPanel'), 'OwnerView must render OwnerCustomersPanel');
  assert(ownerSrc.includes('/api/owner/notifications'), 'OwnerView must poll Owner notifications');

  const mgmtSrc = fs.readFileSync(path.resolve('src/components/ManagementDashboardView.tsx'), 'utf8');
  const mechSrc = fs.readFileSync(path.resolve('src/components/MechanicView.tsx'), 'utf8');
  assert(!mgmtSrc.includes('OwnerCustomersPanel'), 'ManagementDashboardView must NOT include OwnerCustomersPanel');
  assert(!mechSrc.includes('OwnerCustomersPanel'), 'MechanicView must NOT include OwnerCustomersPanel');

  // 2. Start local mock WhatsApp Cloud API + Twilio SMS HTTP server
  const providerCalls: Array<{ type: 'WHATSAPP' | 'TWILIO'; body: string; path: string }> = [];
  let mockFailExternal = false;
  const mockProviderServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', () => {
      if (req.url?.includes('/Messages.json')) {
        providerCalls.push({ type: 'TWILIO', body, path: req.url });
        if (mockFailExternal) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Simulated Twilio outage' }));
          return;
        }
        res.writeHead(201, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ sid: `SM_MOCK_${providerCalls.length}` }));
        return;
      }
      if (req.url?.includes('/messages')) {
        providerCalls.push({ type: 'WHATSAPP', body, path: req.url });
        if (mockFailExternal) {
          res.writeHead(500, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Simulated WhatsApp outage' } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messages: [{ id: `wamid.mock.${providerCalls.length}` }] }));
        return;
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((resolve) => mockProviderServer.listen(0, '127.0.0.1', () => resolve()));
  const mockAddr = mockProviderServer.address();
  const mockBaseUrl = `http://127.0.0.1:${typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0}`;

  // Helper to boot isolated server instance
  async function bootServer(opts: {
    port: number;
    storeDir: string;
    captureFile: string;
    withProviders: boolean;
    otpExpiryMs?: number;
    otpMaxAttempts?: number;
  }) {
    const baseUrl = `http://127.0.0.1:${opts.port}`;
    const tsxBin = path.resolve('node_modules/.bin/tsx');
    const child = spawn(tsxBin, ['server.ts'], {
      detached: true,
      env: {
        ...process.env,
        PORT: String(opts.port),
        KMS_DATA_DIR: opts.storeDir,
        NODE_ENV: 'test',
        SESSION_SECRET: 'test-session-secret-0123456789abcdef',
        OTP_SECRET: 'test-otp-secret-0123456789abcdef',
        OTP_RESEND_COOLDOWN_MS: '0',
        OTP_EXPIRY_MS: String(opts.otpExpiryMs ?? 60_000),
        OTP_MAX_ATTEMPTS: String(opts.otpMaxAttempts ?? 3),
        KMS_TEST_OTP_CAPTURE_FILE: opts.captureFile,
        ...(opts.withProviders
          ? {
              WHATSAPP_ACCESS_TOKEN: 'wa-test-token',
              WHATSAPP_PHONE_NUMBER_ID: '1234567890',
              WHATSAPP_API_BASE_URL: mockBaseUrl,
              SMS_PROVIDER: 'TWILIO',
              TWILIO_ACCOUNT_SID: 'AC_TEST_SID',
              TWILIO_AUTH_TOKEN: 'twilio-test-token',
              TWILIO_FROM_NUMBER: '+15005550006',
              TWILIO_API_BASE_URL: mockBaseUrl,
            }
          : {
              WHATSAPP_ACCESS_TOKEN: '',
              WHATSAPP_PHONE_NUMBER_ID: '',
              TWILIO_ACCOUNT_SID: '',
              TWILIO_AUTH_TOKEN: '',
              TWILIO_FROM_NUMBER: '',
              SMS_WEBHOOK_URL: '',
            }),
      },
      stdio: 'ignore',
    });
    await waitForHealth(baseUrl);
    return { child, baseUrl };
  }

  function createSeedStore(dir: string) {
    fs.writeFileSync(
      path.join(dir, 'kms_store.json'),
      JSON.stringify(
        {
          PRODUCTS: [
            {
              Product_ID: 'PRD-1',
              Product_Name: 'Amaron Battery',
              SKU: 'AMR-01',
              Category: 'BATTERY',
              Brand: 'Amaron',
              MRP: 1800,
              Retail_Price: 1650,
              Mechanic_Price: 1500,
              Purchase_Price: 1200,
              Current_Stock: 10,
              Minimum_Stock: 2,
              Status: 'ACTIVE',
              Image_URL: '',
            },
          ],
          USERS: [
            makeUser({ id: 'U-OWN', username: 'owner_t', fullName: 'Owner', phone: '9000000001', role: 'OWNER', password: 'OwnerPass!1' }),
            makeUser({ id: 'U-ADM', username: 'admin_t', fullName: 'Admin', phone: '9000000002', role: 'ADMIN', password: 'AdminPass!1' }),
            makeUser({ id: 'U-STF', username: 'staff_t', fullName: 'Staff', phone: '9000000003', role: 'STAFF', password: 'StaffPass!1' }),
            makeUser({ id: 'U-MEC', username: 'mech_t', fullName: 'Mech', phone: '9000000004', role: 'MECHANIC', password: 'MechPass!1' }),
            makeUser({ id: 'U-EXIST', username: 'kms-c-1001', fullName: 'Existing Ravi', phone: '9876500111', role: 'CUSTOMER', password: 'CustPass!1', customerCode: 'KMS-C-1001' }),
          ],
          PURCHASES: [],
          SALES: [
            {
              Sale_ID: 'SAL-100',
              Date: '2026-12-24T10:00:00.000Z',
              Invoice_No: 'INV-100',
              Status: 'FINALIZED',
              Buyer_Type: 'CUSTOMER',
              Buyer_Name: 'Existing Ravi',
              Buyer_User_ID: 'U-EXIST',
              Buyer_Phone: '9876500111',
              Subtotal: 1650,
              Total_Amount: 1650,
              Points_Earned: 16,
              Payment_Mode: 'CASH',
              Entered_By: 'owner_t',
            },
          ],
          SALE_ITEMS: [
            {
              Item_ID: 'SI-100',
              Sale_ID: 'SAL-100',
              Product_ID: 'PRD-1',
              Product_Name: 'Amaron Battery',
              SKU: 'AMR-01',
              Quantity: 1,
              Unit_Price: 1650,
              Line_Total: 1650,
            },
          ],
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
            businessName: 'KMS AUTO TRADERS',
            subtitle: 'TEST',
            currency: 'INR',
            appsScriptUrl: '',
            customerPointsPer100: 1,
            mechanicPointsPer100: 2,
            pointValueInr: 1,
            settingsVersion: 1,
          },
        },
        null,
        2
      ),
      'utf8'
    );
  }

  const tmpDir1 = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-otp-1-'));
  const capture1 = path.join(tmpDir1, 'otps.jsonl');
  createSeedStore(tmpDir1);
  const srv1 = await bootServer({
    port: 3308,
    storeDir: tmpDir1,
    captureFile: capture1,
    withProviders: false,
  });

  const tmpDir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-otp-2-'));
  const capture2 = path.join(tmpDir2, 'otps.jsonl');
  createSeedStore(tmpDir2);
  const srv2 = await bootServer({
    port: 3309,
    storeDir: tmpDir2,
    captureFile: capture2,
    withProviders: true,
    otpExpiryMs: 1100,
    otpMaxAttempts: 3,
  });

  try {
    const login = async (baseUrl: string, username: string, password: string, expectedRole: string) => {
      const r = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, expectedRole }),
      });
      const j = (await r.json()) as { ok: boolean; token?: string };
      assert.equal(j.ok, true, `Login failed for ${username}`);
      return { Authorization: `Bearer ${j.token}` };
    };

    const ownerHdr1 = await login(srv1.baseUrl, 'owner_t', 'OwnerPass!1', 'OWNER');
    const adminHdr1 = await login(srv1.baseUrl, 'admin_t', 'AdminPass!1', 'MANAGEMENT');
    const staffHdr1 = await login(srv1.baseUrl, 'staff_t', 'StaffPass!1', 'MANAGEMENT');
    const mechHdr1 = await login(srv1.baseUrl, 'mech_t', 'MechPass!1', 'MECHANIC');

    // A. Unconfigured provider honesty & OTP never leaked in HTTP response or store JSON
    const req1 = await fetch(`${srv1.baseUrl}/api/customer/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '+91 98765 11223' }),
    });
    const req1Json = (await req1.json()) as Record<string, unknown>;
    assert.equal(req1.status, 200);
    assert.equal(req1Json.ok, true);
    assert.equal(req1Json.isNewCustomer, true);
    assert.equal(req1Json.deliveryStatus, 'NOT_CONFIGURED');
    assert.equal(req1Json.otp, undefined, 'OTP must never be returned in HTTP response');
    const session1Id = String(req1Json.otpSessionId);
    const otp1 = readCapturedOtp(capture1, '9876511223', session1Id);

    const storeText = fs.readFileSync(path.join(tmpDir1, 'kms_store.json'), 'utf8');
    assert(!storeText.includes(otp1), 'Plaintext OTP must never be persisted to kms_store.json');

    // B. Verify missing Full Name does not consume OTP, then valid registration succeeds
    const missingNameRes = await fetch(`${srv1.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876511223', otp: otp1, otpSessionId: session1Id }),
    });
    const missingNameJson = (await missingNameRes.json()) as { ok: boolean; requiresName?: boolean };
    assert.equal(missingNameRes.status, 400);
    assert.equal(missingNameJson.requiresName, true);

    const regRes = await fetch(`${srv1.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876511223',
        otp: otp1,
        otpSessionId: session1Id,
        fullName: 'Arun Kumar',
        email: 'arun@example.com',
        address: 'Erode, TN',
      }),
    });
    const regJson = (await regRes.json()) as {
      ok: boolean;
      isNewCustomer: boolean;
      token: string;
      user: { userId: string; customerCode: string; fullName: string; phone: string };
    };
    assert.equal(regRes.status, 200);
    assert.equal(regJson.ok, true);
    assert.equal(regJson.isNewCustomer, true);
    assert.equal(regJson.user.fullName, 'Arun Kumar');
    assert.equal(regJson.user.phone, '9876511223');
    assert(regJson.user.customerCode.startsWith('KMS-C-'));

    // Customer profile & progressive edit work with token
    const arunHdr = { Authorization: `Bearer ${regJson.token}` };
    const meRes = await fetch(`${srv1.baseUrl}/api/customer/me`, { headers: arunHdr });
    const meJson = (await meRes.json()) as { ok: boolean; customer: { email: string; phoneVerified: boolean } };
    assert.equal(meJson.ok, true);
    assert.equal(meJson.customer.email, 'arun@example.com');
    assert.equal(meJson.customer.phoneVerified, true);

    const patchProf = await fetch(`${srv1.baseUrl}/api/customer/profile`, {
      method: 'PATCH',
      headers: { ...arunHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ address: 'Perundurai Road, Erode', vehicleModel: 'Honda Activa' }),
    });
    assert.equal(patchProf.status, 200);

    // Owner notification generated with honest NOT_CONFIGURED delivery
    const notifRes = await fetch(`${srv1.baseUrl}/api/owner/notifications`, { headers: ownerHdr1 });
    const notifJson = (await notifRes.json()) as {
      ok: boolean;
      unreadCount: number;
      notifications: Array<{
        notificationId: string;
        customerName: string;
        customerPhone: string;
        read: boolean;
        externalDelivery: {
          whatsapp: { status: string };
          sms: { status: string };
        };
      }>;
    };
    assert.equal(notifJson.ok, true);
    assert.equal(notifJson.unreadCount, 1);
    assert.equal(notifJson.notifications.length, 1);
    assert.equal(notifJson.notifications[0].customerName, 'Arun Kumar');
    assert.equal(notifJson.notifications[0].customerPhone, '9876511223');
    assert.equal(notifJson.notifications[0].read, false);
    assert.equal(notifJson.notifications[0].externalDelivery.whatsapp.status, 'NOT_CONFIGURED');
    assert.equal(notifJson.notifications[0].externalDelivery.sms.status, 'NOT_CONFIGURED');

    // Replay same OTP must fail
    const replayRes = await fetch(`${srv1.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876511223', otp: otp1, otpSessionId: session1Id }),
    });
    assert.equal(replayRes.status, 400);

    // D. Returning customer login (both newly registered Arun AND seeded Existing Ravi) -> NO duplicate account, NO new notification
    const retReq = await fetch(`${srv1.baseUrl}/api/customer/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876511223' }),
    });
    const retReqJson = (await retReq.json()) as { ok: boolean; isNewCustomer: boolean; otpSessionId: string };
    assert.equal(retReqJson.isNewCustomer, false);
    const retOtp = readCapturedOtp(capture1, '9876511223', retReqJson.otpSessionId);
    const retVerify = await fetch(`${srv1.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876511223', otp: retOtp, otpSessionId: retReqJson.otpSessionId }),
    });
    const retVerifyJson = (await retVerify.json()) as { ok: boolean; isNewCustomer: boolean; user: { userId: string } };
    assert.equal(retVerify.status, 200);
    assert.equal(retVerifyJson.isNewCustomer, false);
    assert.equal(retVerifyJson.user.userId, regJson.user.userId);

    // Check notifications count stayed 1 and customers count is 2 (Ravi + Arun)
    const notifAfterReturn = await (await fetch(`${srv1.baseUrl}/api/owner/notifications`, { headers: ownerHdr1 })).json();
    assert.equal(notifAfterReturn.notifications.length, 1, 'Returning login must NOT fire new-registration alert');
    const custListAfterReturn = await (await fetch(`${srv1.baseUrl}/api/owner/customers`, { headers: ownerHdr1 })).json();
    assert.equal(custListAfterReturn.total, 2, 'No duplicate customer account may be created');

    // F. RBAC Protection checks on Owner endpoints
    for (const [label, hdr] of [
      ['Public', {}],
      ['Customer', arunHdr],
      ['Mechanic', mechHdr1],
      ['Staff', staffHdr1],
      ['Admin', adminHdr1],
    ] as const) {
      const r1 = await fetch(`${srv1.baseUrl}/api/owner/customers`, { headers: hdr });
      const r2 = await fetch(`${srv1.baseUrl}/api/owner/notifications`, { headers: hdr });
      assert(r1.status === 401 || r1.status === 403, `${label} must be denied /api/owner/customers`);
      assert(r2.status === 401 || r2.status === 403, `${label} must be denied /api/owner/notifications`);
    }

    // Search + Purchase History + Deactivate + CSV Export
    const searchRes = await (await fetch(`${srv1.baseUrl}/api/owner/customers?q=9876500111`, { headers: ownerHdr1 })).json();
    assert.equal(searchRes.customers.length, 1);
    assert.equal(searchRes.customers[0].User_ID, 'U-EXIST');
    assert.equal(searchRes.customers[0].ordersCount, 1);

    const detailRes = await (await fetch(`${srv1.baseUrl}/api/owner/customers/U-EXIST`, { headers: ownerHdr1 })).json();
    assert.equal(detailRes.ok, true);
    assert.equal(detailRes.invoices.length, 1);
    assert.equal(detailRes.invoices[0].invoiceNo, 'INV-100');

    // Deactivate Arun -> immediate session block + future OTP block
    const deactRes = await fetch(`${srv1.baseUrl}/api/owner/customers/${regJson.user.userId}/status`, {
      method: 'PATCH',
      headers: { ...ownerHdr1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false }),
    });
    assert.equal(deactRes.status, 200);
    const blockedSession = await fetch(`${srv1.baseUrl}/api/customer/me`, { headers: arunHdr });
    assert.equal(blockedSession.status, 401);
    const blockedOtpReq = await fetch(`${srv1.baseUrl}/api/customer/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876511223' }),
    });
    assert.equal(blockedOtpReq.status, 403);

    // Mark notification read
    const markRes = await fetch(`${srv1.baseUrl}/api/owner/notifications/mark-read`, {
      method: 'POST',
      headers: { ...ownerHdr1, 'Content-Type': 'application/json' },
      body: JSON.stringify({ all: true }),
    });
    const markJson = (await markRes.json()) as { ok: boolean; unreadCount: number };
    assert.equal(markJson.unreadCount, 0);

    // CSV Export
    const csvRes = await fetch(`${srv1.baseUrl}/api/owner/customers/export`, { headers: ownerHdr1 });
    assert.equal(csvRes.status, 200);
    const csvText = await csvRes.text();
    assert(csvText.includes('Customer_ID,Customer_Name,Verified_Mobile'));
    assert(csvText.includes('Arun Kumar'));
    assert(csvText.includes('Existing Ravi'));

    // C & E. Live Configured Provider Delivery + Retry Lock + Expiry on srv2
    const ownerHdr2 = await login(srv2.baseUrl, 'owner_t', 'OwnerPass!1', 'OWNER');
    const prefsRes = await fetch(`${srv2.baseUrl}/api/owner/notifications/settings`, {
      method: 'PUT',
      headers: { ...ownerHdr2, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        whatsappEnabled: true,
        smsEnabled: true,
        ownerMobileNumber: '9876509999',
      }),
    });
    assert.equal(prefsRes.status, 200);

    providerCalls.length = 0;
    const req2 = await fetch(`${srv2.baseUrl}/api/customer/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876522334' }),
    });
    const req2Json = (await req2.json()) as {
      ok: boolean;
      otpSessionId: string;
      deliveryStatus: string;
      deliveryChannel: string;
      providerMessageId: string;
    };
    assert.equal(req2.status, 200);
    assert.equal(req2Json.deliveryStatus, 'SENT');
    assert.equal(req2Json.deliveryChannel, 'SMS');
    assert(req2Json.providerMessageId.startsWith('SM_MOCK_'));

    const otp2 = readCapturedOtp(capture2, '9876522334', req2Json.otpSessionId);
    const ver2 = await fetch(`${srv2.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876522334',
        otp: otp2,
        otpSessionId: req2Json.otpSessionId,
        fullName: 'Deepa S',
      }),
    });
    assert.equal(ver2.status, 200);

    // Check real HTTP calls reached mock WhatsApp + Twilio for Owner 9876509999
    assert(providerCalls.some((c) => c.type === 'WHATSAPP' && c.body.includes('919876509999')));
    assert(providerCalls.some((c) => c.type === 'TWILIO' && c.body.includes('%2B919876509999')));
    const srv2Notif = await (await fetch(`${srv2.baseUrl}/api/owner/notifications`, { headers: ownerHdr2 })).json();
    assert.equal(srv2Notif.notifications[0].externalDelivery.whatsapp.status, 'SENT');
    assert.equal(srv2Notif.notifications[0].externalDelivery.sms.status, 'SENT');

    // Retry lock test (OTP_MAX_ATTEMPTS = 3)
    const lockReq = await (
      await fetch(`${srv2.baseUrl}/api/customer/auth/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '9876533445' }),
      })
    ).json();
    const realLockOtp = readCapturedOtp(capture2, '9876533445', lockReq.otpSessionId);
    const wrongOtp = realLockOtp === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 3; i++) {
      const bad = await fetch(`${srv2.baseUrl}/api/customer/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '9876533445', otp: wrongOtp, otpSessionId: lockReq.otpSessionId, fullName: 'Lock User' }),
      });
      assert.equal(bad.status, i === 3 ? 429 : 401);
    }
    const afterLock = await fetch(`${srv2.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876533445', otp: realLockOtp, otpSessionId: lockReq.otpSessionId, fullName: 'Lock User' }),
    });
    assert.equal(afterLock.status, 429, 'Locked challenge must reject even correct OTP');

    // Expiry test (OTP_EXPIRY_MS = 1100)
    const expReq = await (
      await fetch(`${srv2.baseUrl}/api/customer/auth/request-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '9876544556' }),
      })
    ).json();
    const expOtp = readCapturedOtp(capture2, '9876544556', expReq.otpSessionId);
    await new Promise((r) => setTimeout(r, 1250));
    const expRes = await fetch(`${srv2.baseUrl}/api/customer/auth/verify-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876544556', otp: expOtp, otpSessionId: expReq.otpSessionId, fullName: 'Exp User' }),
    });
    assert.equal(expRes.status, 400, 'Expired OTP must be rejected');

    // External failure test -> honest FAILED status instead of fake delivery
    mockFailExternal = true;
    const failOtpReq = await fetch(`${srv2.baseUrl}/api/customer/auth/request-otp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876555667' }),
    });
    assert.equal(failOtpReq.status, 502, 'Provider outage must return honest 502 FAILED status');

    console.log('ALL CUSTOMER OTP & OWNER NOTIFICATION E2E TESTS PASSED');
  } finally {
    for (const srv of [srv1, srv2]) {
      try {
        if (srv.child.pid) process.kill(-srv.child.pid, 'SIGTERM');
      } catch {
        try {
          srv.child.kill('SIGKILL');
        } catch {
          // Ignore
        }
      }
    }
    mockProviderServer.close();
    fs.rmSync(tmpDir1, { recursive: true, force: true });
    fs.rmSync(tmpDir2, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
