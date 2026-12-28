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
  phoneVerified?: boolean;
}) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    User_ID: opts.id,
    Username: opts.username,
    Full_Name: opts.fullName,
    Phone: opts.phone,
    Role: opts.role,
    ...(opts.customerCode ? { Customer_Code: opts.customerCode } : {}),
    ...(opts.phoneVerified !== undefined ? { Phone_Verified: opts.phoneVerified } : {}),
    Password_Hash: hashPassword(opts.password, salt),
    Salt: salt,
    Active: true,
    Created_At: '2026-12-26T00:00:00.000Z',
  };
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // Wait for server boot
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
  // 1. Static UI & confidentiality checks
  const loginSrc = fs.readFileSync(path.resolve('src/components/LoginView.tsx'), 'utf8');
  assert(loginSrc.includes('/api/customer/auth/whatsapp-otp/request'), 'LoginView must request WhatsApp OTP');
  assert(loginSrc.includes('/api/customer/auth/whatsapp-otp/verify'), 'LoginView must verify WhatsApp OTP');
  assert(!loginSrc.includes('DEV OTP PREVIEW') && !loginSrc.includes('testOtp'), 'Frontend must never include fake OTP shortcuts');

  const customerSrc = fs.readFileSync(path.resolve('src/components/CustomerView.tsx'), 'utf8');
  assert(customerSrc.includes('/api/customer/auth/whatsapp-otp/request'), 'CustomerView must support WhatsApp OTP request');
  assert(customerSrc.includes('/api/customer/auth/whatsapp-otp/verify'), 'CustomerView must support WhatsApp OTP verify');

  const statusCardSrc = fs.readFileSync(path.resolve('src/components/WhatsAppOtpStatusCard.tsx'), 'utf8');
  assert(statusCardSrc.includes('/api/owner/whatsapp-otp/status'), 'WhatsAppOtpStatusCard must load provider status');
  assert(statusCardSrc.includes('/api/owner/whatsapp-otp/test'), 'WhatsAppOtpStatusCard must run live connection test');

  const ownerCustSrc = fs.readFileSync(path.resolve('src/components/OwnerCustomersPanel.tsx'), 'utf8');
  const mgmtSrc = fs.readFileSync(path.resolve('src/components/ManagementDashboardView.tsx'), 'utf8');
  assert(ownerCustSrc.includes('WhatsAppOtpStatusCard'), 'OwnerCustomersPanel must render WhatsAppOtpStatusCard');
  assert(mgmtSrc.includes('WhatsAppOtpStatusCard'), 'ManagementDashboardView must render WhatsAppOtpStatusCard for Admin');
  assert(!mgmtSrc.includes('OwnerCustomersPanel'), 'ManagementDashboardView must NOT include OwnerCustomersPanel');

  const homeSrc = fs.readFileSync(path.resolve('src/components/HomeView.tsx'), 'utf8');
  assert(homeSrc.includes('/api/public/hero-image'), 'HomeView must load configurable public hero image');
  assert(homeSrc.includes('object-contain'), 'HomeView hero image must render without cropping or stretching');

  const offersPanelSrc = fs.readFileSync(path.resolve('src/components/OwnerHomeOffersPanel.tsx'), 'utf8');
  assert(offersPanelSrc.includes('/api/owner/hero-image'), 'OwnerHomeOffersPanel must allow Owner hero image upload/reset');

  // 2. Mock WhatsApp Cloud API + Webhook HTTP server
  const waCloudCalls: Array<{ path: string; body: Record<string, unknown>; auth: string }> = [];
  const webhookCalls: Array<{ body: Record<string, unknown>; auth: string }> = [];
  let failProvider = false;

  const mockProvider = http.createServer((req, res) => {
    let rawBody = '';
    req.on('data', (chunk) => {
      rawBody += chunk;
    });
    req.on('end', () => {
      const parsed = rawBody ? (JSON.parse(rawBody) as Record<string, unknown>) : {};
      if (req.url === '/wa-webhook') {
        webhookCalls.push({ body: parsed, auth: String(req.headers.authorization || '') });
        if (failProvider) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Mock webhook failure' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messageId: `wh_msg_${webhookCalls.length}` }));
        return;
      }

      if (req.url?.includes('/messages')) {
        waCloudCalls.push({ path: req.url, body: parsed, auth: String(req.headers.authorization || '') });
        if (failProvider) {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: { message: 'Error validating access token', code: 190 } }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ messages: [{ id: `wamid.test.${waCloudCalls.length}` }] }));
        return;
      }

      res.writeHead(404).end();
    });
  });

  await new Promise<void>((resolve) => mockProvider.listen(0, '127.0.0.1', () => resolve()));
  const mockAddr = mockProvider.address();
  const mockBaseUrl = `http://127.0.0.1:${typeof mockAddr === 'object' && mockAddr ? mockAddr.port : 0}`;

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
            makeUser({ id: 'U-OWN', username: 'owner_wa', fullName: 'Owner', phone: '9000000001', role: 'OWNER', password: 'OwnerPass!1' }),
            makeUser({ id: 'U-ADM', username: 'admin_wa', fullName: 'Admin', phone: '9000000002', role: 'ADMIN', password: 'AdminPass!1' }),
            makeUser({ id: 'U-STF', username: 'staff_wa', fullName: 'Staff', phone: '9000000003', role: 'STAFF', password: 'StaffPass!1' }),
            makeUser({ id: 'U-MEC', username: 'mech_wa', fullName: 'Mechanic', phone: '9000000004', role: 'MECHANIC', password: 'MechPass!1' }),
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
          CUSTOMER_ENQUIRIES: [],
          OWNER_NOTIFICATIONS: [],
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

  async function bootServer(opts: {
    port: number;
    storeDir: string;
    captureFile: string;
    envOverrides: Record<string, string>;
  }) {
    const baseUrl = `http://127.0.0.1:${opts.port}`;
    const tsxBin = path.resolve('node_modules/.bin/tsx');
    let serverLogs = '';
    const child = spawn(tsxBin, ['server.ts'], {
      detached: true,
      env: {
        ...process.env,
        PORT: String(opts.port),
        KMS_DATA_DIR: opts.storeDir,
        NODE_ENV: 'test',
        SESSION_SECRET: 'test-session-secret-0123456789abcdef',
        OTP_SECRET: 'test-otp-secret-0123456789abcdef',
        KMS_TEST_OTP_CAPTURE_FILE: opts.captureFile,
        SQL_HOST: '',
        SQL_USER: '',
        SQL_PASSWORD: '',
        SQL_DB_NAME: '',
        ...opts.envOverrides,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    child.stdout?.on('data', (chunk) => {
      serverLogs += chunk.toString();
    });
    child.stderr?.on('data', (chunk) => {
      serverLogs += chunk.toString();
    });
    await waitForHealth(baseUrl);
    return { child, baseUrl, getLogs: () => serverLogs };
  }

  const dirUnconf = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-wa-unconf-'));
  const dirCloud = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-wa-cloud-'));
  const dirWebhook = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-wa-hook-'));
  const captureCloud = path.join(dirCloud, 'otp.jsonl');
  const captureWebhook = path.join(dirWebhook, 'otp.jsonl');

  createSeedStore(dirUnconf);
  createSeedStore(dirCloud);
  createSeedStore(dirWebhook);

  const srvUnconf = await bootServer({
    port: 3321,
    storeDir: dirUnconf,
    captureFile: path.join(dirUnconf, 'otp.jsonl'),
    envOverrides: {
      WHATSAPP_ACCESS_TOKEN: '',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_OTP_TEMPLATE_NAME: '',
      WHATSAPP_OTP_WEBHOOK_URL: '',
    },
  });

  // Cloud API server with real 60s default cooldown and 1400ms expiry test on second pass? Wait: let's test default 60s cooldown here!
  const srvCloud = await bootServer({
    port: 3322,
    storeDir: dirCloud,
    captureFile: captureCloud,
    envOverrides: {
      WHATSAPP_ACCESS_TOKEN: 'wa-secret-token',
      WHATSAPP_PHONE_NUMBER_ID: '9988776655',
      WHATSAPP_OTP_TEMPLATE_NAME: 'kms_auth_otp',
      WHATSAPP_OTP_AUTH_BUTTON: 'true',
      WHATSAPP_TEMPLATE_LANG: 'en_US',
      WHATSAPP_API_BASE_URL: mockBaseUrl,
      OTP_EXPIRY_MS: '300000',
      OTP_MAX_ATTEMPTS: '3',
    },
  });

  // Short-expiry + zero-cooldown Webhook server
  const srvWebhook = await bootServer({
    port: 3323,
    storeDir: dirWebhook,
    captureFile: captureWebhook,
    envOverrides: {
      WHATSAPP_ACCESS_TOKEN: '',
      WHATSAPP_PHONE_NUMBER_ID: '',
      WHATSAPP_OTP_TEMPLATE_NAME: '',
      WHATSAPP_OTP_WEBHOOK_URL: `${mockBaseUrl}/wa-webhook`,
      WHATSAPP_OTP_WEBHOOK_TOKEN: 'hook-secret-123',
      OTP_RESEND_COOLDOWN_MS: '0',
      OTP_EXPIRY_MS: '1100',
      OTP_MAX_ATTEMPTS: '3',
    },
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

    // --- PART 1: Unconfigured WhatsApp OTP Server MUST reject honestly (503, NO fake OTP) ---
    const ownerUnconfHdr = await login(srvUnconf.baseUrl, 'owner_wa', 'OwnerPass!1', 'OWNER');
    const unconfStatus = await (await fetch(`${srvUnconf.baseUrl}/api/owner/whatsapp-otp/status`, { headers: ownerUnconfHdr })).json();
    assert.equal(unconfStatus.ok, true);
    assert.equal(unconfStatus.configured, false);
    assert.equal(unconfStatus.provider, null);
    assert.deepEqual(unconfStatus.missingVariables, [
      'WHATSAPP_ACCESS_TOKEN',
      'WHATSAPP_PHONE_NUMBER_ID',
      'WHATSAPP_OTP_TEMPLATE_NAME',
    ]);
    assert.equal(unconfStatus.lastLiveTest.status, 'NOT_TESTED');

    const unconfReq = await fetch(`${srvUnconf.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876500001' }),
    });
    const unconfReqJson = (await unconfReq.json()) as {
      ok: boolean;
      deliveryStatus: string;
      missingVariables?: string[];
    };
    assert.equal(unconfReq.status, 503);
    assert.equal(unconfReqJson.deliveryStatus, 'NOT_CONFIGURED');
    assert.equal(unconfReqJson.missingVariables?.length, 3);

    const unconfTest = await fetch(`${srvUnconf.baseUrl}/api/owner/whatsapp-otp/test`, {
      method: 'POST',
      headers: { ...ownerUnconfHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876500001' }),
    });
    assert.equal(unconfTest.status, 503);

    // --- PART 2: Meta Cloud API Full Flow + Cooldown + Security + Owner Notification/Directory Flip + Hero Image ---
    const ownerHdr = await login(srvCloud.baseUrl, 'owner_wa', 'OwnerPass!1', 'OWNER');
    const adminHdr = await login(srvCloud.baseUrl, 'admin_wa', 'AdminPass!1', 'MANAGEMENT');
    const staffHdr = await login(srvCloud.baseUrl, 'staff_wa', 'StaffPass!1', 'MANAGEMENT');
    const mechHdr = await login(srvCloud.baseUrl, 'mech_wa', 'MechPass!1', 'MECHANIC');

    // RBAC on /api/owner/whatsapp-otp/status and /test (OWNER + ADMIN allowed; STAFF + MECHANIC + Public denied)
    for (const [label, hdr] of [
      ['Public', {}],
      ['Staff', staffHdr],
      ['Mechanic', mechHdr],
    ] as const) {
      const rStatus = await fetch(`${srvCloud.baseUrl}/api/owner/whatsapp-otp/status`, { headers: hdr });
      const rTest = await fetch(`${srvCloud.baseUrl}/api/owner/whatsapp-otp/test`, {
        method: 'POST',
        headers: { ...hdr, 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '9876500002' }),
      });
      assert(rStatus.status === 401 || rStatus.status === 403, `${label} must be denied WhatsApp status`);
      assert(rTest.status === 401 || rTest.status === 403, `${label} must be denied WhatsApp test`);
    }

    // Admin status + live test
    const adminStatus = await (await fetch(`${srvCloud.baseUrl}/api/owner/whatsapp-otp/status`, { headers: adminHdr })).json();
    assert.equal(adminStatus.configured, true);
    assert.equal(adminStatus.provider, 'META_CLOUD_API');

    const adminLiveTest = await fetch(`${srvCloud.baseUrl}/api/owner/whatsapp-otp/test`, {
      method: 'POST',
      headers: { ...adminHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876501111' }),
    });
    const adminLiveTestJson = (await adminLiveTest.json()) as {
      ok: boolean;
      deliveryStatus: string;
      otp?: string;
      lastLiveTest: { status: string; provider: string; mobileMasked: string };
    };
    assert.equal(adminLiveTest.status, 200);
    assert.equal(adminLiveTestJson.deliveryStatus, 'SENT');
    assert.equal(adminLiveTestJson.otp, undefined, 'Live test response must NEVER include OTP');
    assert.equal(adminLiveTestJson.lastLiveTest.status, 'PASSED');
    assert.equal(adminLiveTestJson.lastLiveTest.mobileMasked, '98******11');

    // Verify Meta Cloud API call included auth copy-code button parameter
    assert.equal(waCloudCalls.length, 1);
    assert.equal(waCloudCalls[0].auth, 'Bearer wa-secret-token');
    const waTemplate = waCloudCalls[0].body.template as {
      name: string;
      components: Array<{ type: string; sub_type?: string }>;
    };
    assert.equal(waTemplate.name, 'kms_auth_otp');
    assert(waTemplate.components.some((c) => c.type === 'body'));
    assert(waTemplate.components.some((c) => c.type === 'button' && c.sub_type === 'url'));

    // Register customer via /api/customer/auth/register -> must start UNVERIFIED
    const regRes = await fetch(`${srvCloud.baseUrl}/api/customer/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Karthik Rajan',
        mobile: '+91 98765 22110',
        email: 'karthik@example.com',
        address: 'Erode, TN',
        password: 'CustomerPass!1',
        confirmPassword: 'CustomerPass!1',
      }),
    });
    const regJson = (await regRes.json()) as {
      ok: boolean;
      token: string;
      user: { userId: string; customerCode: string; phoneVerified: boolean };
    };
    assert.equal(regRes.status, 201);
    assert.equal(regJson.user.phoneVerified, false, 'New registration must NOT mark mobile Verified before OTP confirmation');
    const custHdr = { Authorization: `Bearer ${regJson.token}` };

    // Duplicate registration must be rejected (409)
    const dupReg = await fetch(`${srvCloud.baseUrl}/api/customer/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Karthik Duplicate',
        mobile: '9876522110',
        password: 'CustomerPass!1',
        confirmPassword: 'CustomerPass!1',
      }),
    });
    assert.equal(dupReg.status, 409, 'Duplicate mobile registration must be rejected');

    // Also duplicate check when calling whatsapp-otp/request with purpose: new_registration
    const dupOtpReq = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876522110', purpose: 'new_registration' }),
    });
    assert.equal(dupOtpReq.status, 409);

    // Owner directory & CSV should currently show UNVERIFIED
    const beforeDir = await (await fetch(`${srvCloud.baseUrl}/api/owner/customers`, { headers: ownerHdr })).json();
    assert.equal(beforeDir.customers[0].Phone_Verified, false);

    const beforeCsv = await (await fetch(`${srvCloud.baseUrl}/api/owner/customers/export`, { headers: ownerHdr })).text();
    assert(beforeCsv.includes('Mobile_Verification_Status'));
    assert(beforeCsv.includes(',UNVERIFIED'));

    // Request WhatsApp OTP for Karthik's account
    waCloudCalls.length = 0;
    const otpReq1 = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { ...custHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876522110', purpose: 'verify_account' }),
    });
    const otpReq1Json = (await otpReq1.json()) as {
      ok: boolean;
      otpSessionId: string;
      expiresInSeconds: number;
      retryAfterSeconds: number;
      deliveryStatus: string;
      deliveryChannel: string;
      otp?: string;
    };
    assert.equal(otpReq1.status, 200);
    assert.equal(otpReq1Json.expiresInSeconds, 300, 'OTP expiry must default to 5 minutes (300s)');
    assert.equal(otpReq1Json.retryAfterSeconds, 60, 'Resend cooldown must default to 60 seconds');
    assert.equal(otpReq1Json.deliveryStatus, 'SENT');
    assert.equal(otpReq1Json.deliveryChannel, 'WHATSAPP');
    assert.equal(otpReq1Json.otp, undefined, 'OTP must never appear in HTTP response');

    const realOtp = readCapturedOtp(captureCloud, '9876522110', otpReq1Json.otpSessionId);

    // 60-second cooldown MUST block immediate resend with 429 + Retry-After
    const cooldownRes = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { ...custHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876522110', purpose: 'verify_account' }),
    });
    const cooldownJson = (await cooldownRes.json()) as { ok: boolean; retryAfterSeconds: number };
    assert.equal(cooldownRes.status, 429, 'Immediate resend within 60s must be rate-limited');
    assert(cooldownJson.retryAfterSeconds >= 50 && cooldownJson.retryAfterSeconds <= 60);
    assert(Number(cooldownRes.headers.get('retry-after')) >= 50);

    // Wrong OTP attempt decrements attemptsRemaining, then verify correct OTP succeeds
    const wrongOtp = realOtp === '000000' ? '111111' : '000000';
    const wrongRes = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
      method: 'POST',
      headers: { ...custHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876522110',
        otp: wrongOtp,
        otpSessionId: otpReq1Json.otpSessionId,
      }),
    });
    const wrongJson = (await wrongRes.json()) as { ok: boolean; attemptsRemaining: number; locked: boolean };
    assert.equal(wrongRes.status, 401);
    assert.equal(wrongJson.attemptsRemaining, 2);
    assert.equal(wrongJson.locked, false);

    const verifyOk = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
      method: 'POST',
      headers: { ...custHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876522110',
        otp: realOtp,
        otpSessionId: otpReq1Json.otpSessionId,
      }),
    });
    const verifyOkJson = (await verifyOk.json()) as {
      ok: boolean;
      phoneVerified: boolean;
      user: { phoneVerified: boolean };
    };
    assert.equal(verifyOk.status, 200);
    assert.equal(verifyOkJson.phoneVerified, true);
    assert.equal(verifyOkJson.user.phoneVerified, true);

    // Replay of same OTP must be rejected (400)
    const replayRes = await fetch(`${srvCloud.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
      method: 'POST',
      headers: { ...custHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876522110',
        otp: realOtp,
        otpSessionId: otpReq1Json.otpSessionId,
      }),
    });
    assert.equal(replayRes.status, 400, 'Reused OTP must be rejected');

    // Verify customer status flipped to Verified across /api/customer/me, Owner Customers, Profile, CSV, and NO duplicate notifications!
    const meJson = await (await fetch(`${srvCloud.baseUrl}/api/customer/me`, { headers: custHdr })).json();
    assert.equal(meJson.customer.phoneVerified, true);

    const afterDir = await (await fetch(`${srvCloud.baseUrl}/api/owner/customers`, { headers: ownerHdr })).json();
    assert.equal(afterDir.total, 1);
    assert.equal(afterDir.customers[0].Phone_Verified, true);

    const afterDetail = await (await fetch(`${srvCloud.baseUrl}/api/owner/customers/${regJson.user.userId}`, { headers: ownerHdr })).json();
    assert.equal(afterDetail.customer.Phone_Verified, true);

    const afterCsv = await (await fetch(`${srvCloud.baseUrl}/api/owner/customers/export`, { headers: ownerHdr })).text();
    assert(afterCsv.includes(',VERIFIED'));
    assert(!afterCsv.includes(',UNVERIFIED'));

    const notifList = await (await fetch(`${srvCloud.baseUrl}/api/owner/notifications`, { headers: ownerHdr })).json();
    assert.equal(notifList.notifications.length, 1, 'OTP verification of registered customer must NOT create duplicate Owner notification');

    // Confidentiality audit: OTP must NEVER appear in kms_store.json or server stdout/stderr logs
    const storeRaw = fs.readFileSync(path.join(dirCloud, 'kms_store.json'), 'utf8');
    assert(!storeRaw.includes(realOtp), 'OTP must never be stored in kms_store.json');
    assert(!srvCloud.getLogs().includes(realOtp), 'OTP must never be logged to stdout/stderr');

    // --- Hero Image Upload & Public Endpoint Checks ---
    const heroDefault = await (await fetch(`${srvCloud.baseUrl}/api/public/hero-image`)).json();
    assert.equal(heroDefault.ok, true);
    assert.equal(heroDefault.isCustom, false);

    // Non-owner/non-admin blocked from hero image upload
    const mechHeroUpload = await fetch(`${srvCloud.baseUrl}/api/owner/hero-image`, {
      method: 'POST',
      headers: { ...mechHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=' }),
    });
    assert.equal(mechHeroUpload.status, 403);

    // Valid PNG magic-bytes upload by Owner
    const samplePng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2ZkAAAAASUVORK5CYII=';
    const uploadRes = await fetch(`${srvCloud.baseUrl}/api/owner/hero-image`, {
      method: 'POST',
      headers: { ...ownerHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ dataUrl: samplePng }),
    });
    const uploadJson = (await uploadRes.json()) as { ok: boolean; imageUrl: string; isCustom: boolean };
    assert.equal(uploadRes.status, 200);
    assert.equal(uploadJson.isCustom, true);
    assert(uploadJson.imageUrl.startsWith('/uploads/home-hero-'));

    const heroCustom = await (await fetch(`${srvCloud.baseUrl}/api/public/hero-image`)).json();
    assert.equal(heroCustom.isCustom, true);
    assert.equal(heroCustom.imageUrl, uploadJson.imageUrl);

    const imgFetch = await fetch(`${srvCloud.baseUrl}${uploadJson.imageUrl}`);
    assert.equal(imgFetch.status, 200);

    const resetHero = await fetch(`${srvCloud.baseUrl}/api/owner/hero-image`, {
      method: 'DELETE',
      headers: ownerHdr,
    });
    assert.equal(resetHero.status, 200);
    const heroAfterReset = await (await fetch(`${srvCloud.baseUrl}/api/public/hero-image`)).json();
    assert.equal(heroAfterReset.isCustom, false);

    // --- PART 3: Webhook Provider + Lockout (3 attempts) + Expiry (1.1s) + Provider Outage (502) ---
    // Direct new customer registration via OTP verification
    const whReq = await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876544001', purpose: 'new_registration' }),
    });
    const whReqJson = (await whReq.json()) as { ok: boolean; otpSessionId: string; provider: string };
    assert.equal(whReq.status, 200);
    assert.equal(whReqJson.provider, 'WHATSAPP_WEBHOOK');
    assert.equal(webhookCalls.length, 1);
    assert.equal(webhookCalls[0].auth, 'Bearer hook-secret-123');
    const whOtp = readCapturedOtp(captureWebhook, '9876544001', whReqJson.otpSessionId);

    // Lockout test after 3 wrong attempts (even correct OTP rejected afterwards)
    const wrongWhOtp = whOtp === '000000' ? '111111' : '000000';
    for (let i = 1; i <= 3; i++) {
      const r = await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mobile: '9876544001',
          otp: wrongWhOtp,
          otpSessionId: whReqJson.otpSessionId,
          fullName: 'Locked Tester',
        }),
      });
      assert.equal(r.status, i === 3 ? 429 : 401);
    }
    const lockedCorrectTry = await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876544001',
        otp: whOtp,
        otpSessionId: whReqJson.otpSessionId,
        fullName: 'Locked Tester',
      }),
    });
    assert.equal(lockedCorrectTry.status, 429, 'Locked challenge must reject even correct OTP');

    // Expiry test (1100ms)
    const expReq = await (
      await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile: '9876544002' }),
      })
    ).json();
    const expOtp = readCapturedOtp(captureWebhook, '9876544002', expReq.otpSessionId);
    await new Promise((r) => setTimeout(r, 1250));
    const expVerify = await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9876544002',
        otp: expOtp,
        otpSessionId: expReq.otpSessionId,
        fullName: 'Expired Tester',
      }),
    });
    assert.equal(expVerify.status, 400, 'Expired OTP must be rejected');

    // Provider outage must return 502 FAILED honestly
    failProvider = true;
    const outageReq = await fetch(`${srvWebhook.baseUrl}/api/customer/auth/whatsapp-otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876544003' }),
    });
    assert.equal(outageReq.status, 502, 'Provider failure must return 502 FAILED');

    // Meta 401/190 invalid token returns clear message without exposing token
    const invalidTokenTest = await fetch(`${srvCloud.baseUrl}/api/owner/whatsapp-otp/test`, {
      method: 'POST',
      headers: { ...ownerHdr, 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9876501112' }),
    });
    const invalidTokenJson = (await invalidTokenTest.json()) as { error: string };
    assert.equal(invalidTokenTest.status, 502);
    assert(invalidTokenJson.error.includes('Meta code 190'));
    assert(!invalidTokenJson.error.includes('wa-secret-token'));

    console.log('ALL WHATSAPP OTP & HERO IMAGE E2E TESTS PASSED');
  } finally {
    for (const srv of [srvUnconf, srvCloud, srvWebhook]) {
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
    mockProvider.close();
    fs.rmSync(dirUnconf, { recursive: true, force: true });
    fs.rmSync(dirCloud, { recursive: true, force: true });
    fs.rmSync(dirWebhook, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
