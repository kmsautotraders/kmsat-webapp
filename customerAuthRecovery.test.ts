import assert from 'assert';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';

function hashScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

async function waitForServer(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/auth/status`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server at ${baseUrl} did not become ready within ${timeoutMs}ms`);
}

function stopChild(proc: ChildProcess | null): Promise<void> {
  if (!proc || proc.killed) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      try {
        proc.kill('SIGKILL');
      } catch {
        // ignore
      }
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      proc.kill('SIGTERM');
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

async function startTempServer(opts: {
  dataDir: string;
  port: number;
  smsWebhookUrl?: string;
  smsFail?: boolean;
}): Promise<{ proc: ChildProcess; baseUrl: string }> {
  const baseUrl = `http://127.0.0.1:${opts.port}`;
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    PORT: String(opts.port),
    NODE_ENV: 'test',
    SKIP_DB_SYNC: '1',
    KMS_DATA_DIR: opts.dataDir,
    SESSION_SECRET: 'test-session-secret-customer-auth-recovery-0123456789',
    OTP_RATE_LIMIT_MAX: '200',
  };
  delete env.DATABASE_URL;
  delete env.SQL_HOST;
  delete env.SQL_DB_NAME;
  delete env.SQL_USER;
  delete env.SQL_PASSWORD;
  delete env.PGHOST;
  delete env.PGDATABASE;
  delete env.PGUSER;
  delete env.PGPASSWORD;
  delete env.TWILIO_ACCOUNT_SID;
  delete env.TWILIO_AUTH_TOKEN;
  delete env.TWILIO_FROM_NUMBER;
  delete env.WHATSAPP_ACCESS_TOKEN;
  delete env.WHATSAPP_PHONE_NUMBER_ID;
  delete env.SMS_PROVIDER;
  delete env.SMS_WEBHOOK_URL;
  if (opts.smsWebhookUrl) {
    env.SMS_PROVIDER = 'WEBHOOK';
    env.SMS_WEBHOOK_URL = opts.smsWebhookUrl;
  }

  const proc = spawn('npx', ['tsx', 'server.ts'], {
    cwd: process.cwd(),
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  proc.stderr?.on('data', (chunk) => {
    logs += chunk.toString();
  });
  try {
    await waitForServer(baseUrl, 20000);
  } catch (err) {
    await stopChild(proc);
    throw new Error(`${err instanceof Error ? err.message : err}\nServer logs:\n${logs.slice(-2000)}`);
  }
  return { proc, baseUrl };
}

function seedStore(dataDir: string): {
  ownerPass: string;
  cust1Pass: string;
  cust2Pass: string;
  inactivePass: string;
} {
  fs.mkdirSync(dataDir, { recursive: true });
  const ownerPass = 'OwnerPass!123';
  const cust1Pass = 'CustOnePass!123';
  const cust2Pass = 'CustTwoPass!456';
  const inactivePass = 'InactivePass!789';

  const ownerSalt = crypto.randomBytes(16).toString('hex');
  const cust1Salt = crypto.randomBytes(16).toString('hex');
  const cust2Salt = crypto.randomBytes(16).toString('hex');
  const inactiveSalt = crypto.randomBytes(16).toString('hex');
  const nowIso = new Date().toISOString();

  const store = {
    USERS: [
      {
        User_ID: 'USR-OWNER-1',
        Username: 'kmsowner',
        Full_Name: 'KMS Owner',
        Phone: '9000000001',
        Role: 'OWNER',
        Password_Hash: hashScrypt(ownerPass, ownerSalt),
        Salt: ownerSalt,
        Active: true,
        Created_At: nowIso,
      },
      {
        User_ID: 'USR-CUST-1',
        Username: 'arunkumar',
        Full_Name: 'Arun Kumar',
        Phone: '9876501111',
        Role: 'CUSTOMER',
        Customer_Code: 'KMS-C-1001',
        Phone_Verified: true,
        Verification_Status: 'VERIFIED',
        Password_Hash: hashScrypt(cust1Pass, cust1Salt),
        Salt: cust1Salt,
        Active: true,
        Created_At: nowIso,
      },
      {
        User_ID: 'USR-CUST-2',
        Username: '9876502222',
        Full_Name: 'Priya S',
        Phone: '9876502222',
        Role: 'CUSTOMER',
        Customer_Code: 'KMS-C-1002',
        Phone_Verified: true,
        Verification_Status: 'VERIFIED',
        Password_Hash: hashScrypt(cust2Pass, cust2Salt),
        Salt: cust2Salt,
        Active: true,
        Created_At: nowIso,
      },
      {
        User_ID: 'USR-CUST-3',
        Username: 'inactivecust',
        Full_Name: 'Disabled Customer',
        Phone: '9876503333',
        Role: 'CUSTOMER',
        Customer_Code: 'KMS-C-1003',
        Phone_Verified: true,
        Verification_Status: 'VERIFIED',
        Password_Hash: hashScrypt(inactivePass, inactiveSalt),
        Salt: inactiveSalt,
        Active: false,
        Created_At: nowIso,
      },
    ],
    PRODUCTS: [],
    PURCHASES: [],
    SALES: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    SETTINGS: {
      businessName: 'KMS AUTO TRADERS',
      subtitle: 'Test',
      currency: 'INR',
      appsScriptUrl: '',
    },
    VISITOR_EVENTS: [],
    VISITOR_LEADS: [],
    LEAD_CONSENT_AUDIT: [],
    CUSTOMER_ENQUIRIES: [],
  };
  fs.writeFileSync(path.join(dataDir, 'kms_store.json'), JSON.stringify(store, null, 2), 'utf8');
  return { ownerPass, cust1Pass, cust2Pass, inactivePass };
}

async function run() {
  const sentSms: Array<{ mobile: string; message: string }> = [];
  let failNextSms = false;
  const webhookServer = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => {
      body += c.toString();
    });
    req.on('end', () => {
      if (failNextSms) {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: false, error: 'Simulated SMS outage' }));
        return;
      }
      const parsed = JSON.parse(body || '{}') as { mobile?: string; message?: string };
      sentSms.push({ mobile: String(parsed.mobile || ''), message: String(parsed.message || '') });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, messageId: `SMS-MSG-${sentSms.length}` }));
    });
  });
  await new Promise<void>((resolve) => webhookServer.listen(0, '127.0.0.1', resolve));
  const whPort = (webhookServer.address() as { port: number }).port;
  const webhookUrl = `http://127.0.0.1:${whPort}/send`;

  const tmpNoProvider = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-cust-noprov-'));
  const tmpWithProvider = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-cust-sms-'));

  let srvNoProv: ChildProcess | null = null;
  let srvSms: ChildProcess | null = null;

  try {
    // --- PART 1: NO SMS/WA PROVIDER CONFIGURED ---
    const creds1 = seedStore(tmpNoProvider);
    const p1 = await startTempServer({ dataDir: tmpNoProvider, port: 34511 });
    srvNoProv = p1.proc;

    // 1. Login as Owner to generate assisted recovery code
    const ownerLoginRes = await fetch(`${p1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsowner', password: creds1.ownerPass, expectedRole: 'OWNER' }),
    });
    assert.equal(ownerLoginRes.status, 200);
    const ownerToken = ((await ownerLoginRes.json()) as { token: string }).token;

    // 2. Owner account must NOT authenticate through Customer Portal
    const ownerOnCust = await fetch(`${p1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsowner', password: creds1.ownerPass, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(ownerOnCust.status, 403, 'Owner login must be denied on Customer Portal');

    // 3. Inactive customer returns 403 only when password matches; wrong password returns 401
    const inactiveBad = await fetch(`${p1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KMS-C-1003', password: 'WrongPassword!', expectedRole: 'CUSTOMER' }),
    });
    assert.equal(inactiveBad.status, 401);
    const inactiveGood = await fetch(`${p1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KMS-C-1003', password: creds1.inactivePass, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(inactiveGood.status, 403);
    assert(/deactivated/i.test(((await inactiveGood.json()) as { error: string }).error));

    // 4. Customer login by Customer ID, Username, and 10-digit Mobile (with formatting)
    for (const id of ['KMS-C-1001', 'kms-c-1001', 'arunkumar', 'ArunKumar', '9876501111', '+91 98765 01111', '09876501111']) {
      const r = await fetch(`${p1.baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: id, password: creds1.cust1Pass, expectedRole: 'CUSTOMER' }),
      });
      assert.equal(r.status, 200, `Customer login failed for identifier "${id}"`);
      const body = (await r.json()) as { ok: boolean; user: { role: string; customerCode: string } };
      assert.equal(body.ok, true);
      assert.equal(body.user.role, 'CUSTOMER');
      assert.equal(body.user.customerCode, 'KMS-C-1001');
    }

    // Wrong password error must be Customer-specific (no Google Sheets Owner message)
    const wrongCust = await fetch(`${p1.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KMS-C-1001', password: 'WrongPassword!', expectedRole: 'CUSTOMER' }),
    });
    assert.equal(wrongCust.status, 401);
    const wrongCustBody = (await wrongCust.json()) as { error: string };
    assert(!/Google Sheets/i.test(wrongCustBody.error), 'Customer login error must not mention Google Sheets USERS');

    // 5. Owner generates assisted recovery code, then Customer hits forgot-password with NO provider configured
    const genRes = await fetch(`${p1.baseUrl}/api/owner/customers/USR-CUST-1/reset-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(genRes.status, 200);
    const genBody = (await genRes.json()) as { ok: boolean; recoveryCode: string };
    assert(/^\d{6}$/.test(genBody.recoveryCode));

    const forgotNoProv = await fetch(`${p1.baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001' }),
    });
    assert.equal(forgotNoProv.status, 503, 'Unconfigured provider must return 503, never fake success');
    const forgotNoProvBody = (await forgotNoProv.json()) as {
      ok: boolean;
      deliveryStatus: string;
      requiresAssistedReset: boolean;
      hasActiveRecoveryCode: boolean;
    };
    assert.equal(forgotNoProvBody.ok, false);
    assert.equal(forgotNoProvBody.deliveryStatus, 'NOT_CONFIGURED');
    assert.equal(forgotNoProvBody.requiresAssistedReset, true);
    assert.equal(forgotNoProvBody.hasActiveRecoveryCode, true);

    // Owner-issued recovery code MUST STILL WORK after failed forgot-password!
    const verifyOwnerCode = await fetch(`${p1.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: genBody.recoveryCode }),
    });
    assert.equal(verifyOwnerCode.status, 200, 'Owner recovery code must NOT be overwritten when provider is unconfigured');
    const verifyOwnerBody = (await verifyOwnerCode.json()) as { ok: boolean; resetAuthToken: string };
    assert.equal(verifyOwnerBody.ok, true);
    assert(verifyOwnerBody.resetAuthToken.length >= 20);

    // Replaying the consumed 6-digit recovery code must fail
    const replayCode = await fetch(`${p1.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: genBody.recoveryCode }),
    });
    assert.equal(replayCode.status, 400, 'Consumed recovery code must not be replayable');

    console.log('✓ Part 1 passed: Login IDs, role isolation, inactive check, unconfigured provider 503 & preserved Owner code');

    // --- PART 2: REAL SMS WEBHOOK PROVIDER ---
    const creds2 = seedStore(tmpWithProvider);
    const p2 = await startTempServer({ dataDir: tmpWithProvider, port: 34512, smsWebhookUrl: webhookUrl });
    srvSms = p2.proc;

    // Login as Arun to hold a pre-reset active session token
    const preResetLogin = await fetch(`${p2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'arunkumar', password: creds2.cust1Pass, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(preResetLogin.status, 200);
    const preResetToken = ((await preResetLogin.json()) as { token: string }).token;

    // Pre-reset token works
    const meBefore = await fetch(`${p2.baseUrl}/api/customer/me`, {
      headers: { Authorization: `Bearer ${preResetToken}` },
    });
    assert.equal(meBefore.status, 200);

    // Delivery failure must return 502 and never claim SENT
    failNextSms = true;
    const forgotFail = await fetch(`${p2.baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876501111' }),
    });
    assert.equal(forgotFail.status, 502);
    assert.equal(((await forgotFail.json()) as { ok: boolean }).ok, false);
    failNextSms = false;

    // Successful SMS OTP request
    const forgotOk = await fetch(`${p2.baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876501111' }),
    });
    assert.equal(forgotOk.status, 200);
    const forgotOkBody = (await forgotOk.json()) as {
      ok: boolean;
      deliveryStatus: string;
      otp?: string;
      resetCode?: string;
    };
    assert.equal(forgotOkBody.ok, true);
    assert.equal(forgotOkBody.deliveryStatus, 'SENT');
    assert.equal(forgotOkBody.otp, undefined, 'OTP must never be returned in API response');
    assert.equal(forgotOkBody.resetCode, undefined, 'Reset code must never be returned in API response');
    assert.equal(sentSms.length, 1);
    const otpMatch = sentSms[0].message.match(/\b(\d{6})\b/);
    assert(otpMatch, 'SMS webhook must receive a 6-digit OTP');
    const deliveredOtp = otpMatch[1];

    // Confirm plaintext OTP is never stored in kms_store.json
    const diskText1 = fs.readFileSync(path.join(tmpWithProvider, 'kms_store.json'), 'utf8');
    assert(!diskText1.includes(deliveredOtp), 'Plaintext OTP must never be persisted in kms_store.json');

    // Attempt counter persistence across 5 wrong codes (4 -> 3 -> 2 -> 1 -> 429 revoked)
    const wrongOtp = deliveredOtp === '123456' ? '654321' : '123456';
    for (let expectedRemaining = 4; expectedRemaining >= 1; expectedRemaining--) {
      const bad = await fetch(`${p2.baseUrl}/api/customer/auth/verify-reset-code`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: wrongOtp }),
      });
      assert.equal(bad.status, 401);
      const badBody = (await bad.json()) as { error: string; remainingAttempts: number };
      assert.equal(badBody.remainingAttempts, expectedRemaining, `Expected ${expectedRemaining} remaining attempts`);
      assert(badBody.error.includes(`${expectedRemaining} attempt`), `Unexpected error: ${badBody.error}`);
      const snap = JSON.parse(fs.readFileSync(path.join(tmpWithProvider, 'kms_store.json'), 'utf8')) as {
        USERS: Array<{ User_ID: string; Password_Reset_Attempts?: number }>;
      };
      const uSnap = snap.USERS.find((u) => u.User_ID === 'USR-CUST-1')!;
      assert.equal(uSnap.Password_Reset_Attempts, 5 - expectedRemaining, 'Attempt count must persist to disk on failure');
    }

    // 5th wrong attempt revokes the code (429)
    const bad5 = await fetch(`${p2.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: wrongOtp }),
    });
    assert.equal(bad5.status, 429);

    // Even the correct old OTP must fail now because it was revoked
    const afterRevoke = await fetch(`${p2.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: deliveredOtp }),
    });
    assert.equal(afterRevoke.status, 400);

    // Request a fresh OTP and test EXPIRY
    const forgotExp = await fetch(`${p2.baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001' }),
    });
    assert.equal(forgotExp.status, 200);
    const expOtp = sentSms[1].message.match(/\b(\d{6})\b/)![1];

    // Force-expire on disk to verify expiry check cleanly
    const storePath2 = path.join(tmpWithProvider, 'kms_store.json');
    const disk2 = JSON.parse(fs.readFileSync(storePath2, 'utf8')) as {
      USERS: Array<{ User_ID: string; Password_Reset_Expires?: number }>;
    };
    disk2.USERS.find((u) => u.User_ID === 'USR-CUST-1')!.Password_Reset_Expires = Date.now() - 1000;
    fs.writeFileSync(storePath2, JSON.stringify(disk2, null, 2), 'utf8');

    const expRes = await fetch(`${p2.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001', recoveryCode: expOtp }),
    });
    assert.equal(expRes.status, 400);
    assert(/expired/i.test(((await expRes.json()) as { error: string }).error));

    // Request fresh OTP -> Verify -> Reset Password -> Old session invalidated -> New login works -> Old password rejected -> Logout -> Re-login
    const forgotFinal = await fetch(`${p2.baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'KMS-C-1001' }),
    });
    assert.equal(forgotFinal.status, 200);
    const finalOtp = sentSms[2].message.match(/\b(\d{6})\b/)![1];

    const verifyOk = await fetch(`${p2.baseUrl}/api/customer/auth/verify-reset-code`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876501111', recoveryCode: finalOtp }),
    });
    assert.equal(verifyOk.status, 200);
    const { resetAuthToken } = (await verifyOk.json()) as { resetAuthToken: string };

    const newPassword = 'BrandNewCustomerPass!999';
    const resetOk = await fetch(`${p2.baseUrl}/api/customer/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'KMS-C-1001',
        resetAuthToken,
        newPassword,
        confirmNewPassword: newPassword,
      }),
    });
    assert.equal(resetOk.status, 200);
    assert.equal(((await resetOk.json()) as { sessionsInvalidated: boolean }).sessionsInvalidated, true);

    // Pre-reset session MUST be invalidated!
    const meAfter = await fetch(`${p2.baseUrl}/api/customer/me`, {
      headers: { Authorization: `Bearer ${preResetToken}` },
    });
    assert.equal(meAfter.status, 401, 'Old customer session must be rejected after password reset');

    // Old password rejected
    const oldLogin = await fetch(`${p2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KMS-C-1001', password: creds2.cust1Pass, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(oldLogin.status, 401, 'Old password must be rejected');

    // Reusing resetAuthToken must fail
    const reuseToken = await fetch(`${p2.baseUrl}/api/customer/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: 'KMS-C-1001',
        resetAuthToken,
        newPassword: 'AnotherPassword!111',
        confirmNewPassword: 'AnotherPassword!111',
      }),
    });
    assert.equal(reuseToken.status, 400, 'Consumed resetAuthToken must be rejected');

    // New password login works via Customer ID, Username, and 10-digit mobile
    const newLogin1 = await fetch(`${p2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'KMS-C-1001', password: newPassword, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(newLogin1.status, 200);
    const { token: newToken } = (await newLogin1.json()) as { token: string };

    // Logout invalidates the new session
    const logoutRes = await fetch(`${p2.baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${newToken}` },
    });
    assert.equal(logoutRes.status, 200);
    const afterLogoutMe = await fetch(`${p2.baseUrl}/api/customer/me`, {
      headers: { Authorization: `Bearer ${newToken}` },
    });
    assert.equal(afterLogoutMe.status, 401, 'Logged-out token must be rejected');

    // Re-login succeeds
    const relogin = await fetch(`${p2.baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '+91 98765 01111', password: newPassword, expectedRole: 'CUSTOMER' }),
    });
    assert.equal(relogin.status, 200);

    console.log('✓ Part 2 passed: SMS delivery, persisted attempt lockout, expiry, verify->reset, session invalidation, logout & re-login');
    console.log('All Customer Login & Forgot Password OTP tests passed!');
  } finally {
    await stopChild(srvNoProv);
    await stopChild(srvSms);
    webhookServer.close();
    fs.rmSync(tmpNoProvider, { recursive: true, force: true });
    fs.rmSync(tmpWithProvider, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
