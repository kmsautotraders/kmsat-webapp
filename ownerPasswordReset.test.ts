import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import vm from 'vm';

function assert(cond: unknown, msg: string): void {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

function assertEqual<T>(actual: T, expected: T, msg: string): void {
  if (actual !== expected) {
    throw new Error(`${msg}\n  Expected: ${String(expected)}\n  Actual:   ${String(actual)}`);
  }
}

function gasHash(password: string, salt: string): string {
  let d = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) d = crypto.createHash('sha256').update(d).digest();
  return d.toString('base64');
}

function createSandbox(initialResetSecret = '') {
  const originalSalt = 'orig-owner-salt-uuid';
  const originalPass = 'OldUnknownPass#99';
  const originalHash = gasHash(originalPass, originalSalt);

  const sheets = new Map<string, (string | number | boolean)[][]>([
    [
      'USERS',
      [
        ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
        [
          'USERS1',
          'kmsautotraders',
          'KMS Auto Traders Owner',
          '9876543210',
          'OWNER',
          originalHash,
          originalSalt,
          'TRUE',
          '2026-01-01T00:00:00Z',
        ],
        [
          'KMS-ST-001',
          'staff_one',
          'Staff One',
          '9000011111',
          'STAFF',
          gasHash('StaffPass#1', 'staff-salt-1'),
          'staff-salt-1',
          'TRUE',
          '2026-01-02T00:00:00Z',
        ],
      ],
    ],
    [
      'PRODUCTS',
      [
        [
          'Product_ID',
          'Product_Name',
          'SKU',
          'Category',
          'MRP',
          'Retail_Price',
          'Mechanic_Price',
          'Purchase_Price',
          'Current_Stock',
          'Minimum_Stock',
          'Status',
          'Image_URL',
        ],
        ['PRD-1', 'Motul Oil', 'MOT-1', 'Oil', 950, 880, 790, 680, 12, 3, 'ACTIVE', ''],
      ],
    ],
  ]);

  const props = new Map<string, string>([['SPREADSHEET_ID', '1ulwRESETTESTAPAzUU']]);
  if (initialResetSecret) props.set('OWNER_RESET_SECRET', initialResetSecret);
  const cache = new Map<string, string>();
  const logs: string[] = [];

  function makeSheet(name: string) {
    const grid = () => {
      if (!sheets.has(name)) sheets.set(name, []);
      return sheets.get(name)!;
    };
    const ensure = (r: number, c: number) => {
      const g = grid();
      while (g.length < r) g.push([]);
      while (g[r - 1].length < c) g[r - 1].push('');
      return g;
    };
    return {
      getName: () => name,
      getLastRow: () => grid().length,
      getLastColumn: () => grid().reduce((m, r) => Math.max(m, r.length), 0),
      getMaxRows: () => 1000,
      getMaxColumns: () => 30,
      getFrozenRows: () => 1,
      setFrozenRows: () => {},
      insertColumnsAfter: () => {},
      insertRowsAfter: () => {},
      getDataRange: () => ({ getValues: () => grid().map((r) => r.slice()) }),
      getRange: (row: number, col: number, nr = 1, nc = 1) => {
        const rng = {
          getValues: () => {
            const g = grid();
            const out: (string | number | boolean)[][] = [];
            for (let r = 0; r < nr; r++) {
              const line: (string | number | boolean)[] = [];
              const src = g[row - 1 + r] || [];
              for (let c = 0; c < nc; c++) line.push(src[col - 1 + c] ?? '');
              out.push(line);
            }
            return out;
          },
          setValue: (v: string | number | boolean) => {
            ensure(row, col)[row - 1][col - 1] = v;
            return rng;
          },
          setValues: (vals: (string | number | boolean)[][]) => {
            vals.forEach((line, r) => line.forEach((v, c) => (ensure(row + r, col + c)[row - 1 + r][col - 1 + c] = v)));
            return rng;
          },
          setFontWeight: () => rng,
          setBackground: () => rng,
          setFontColor: () => rng,
          setNumberFormat: () => rng,
        };
        return rng;
      },
    };
  }

  const ss = {
    getId: () => '1ulwRESETTESTAPAzUU',
    getName: () => 'KMS DB',
    getSheetByName: (n: string) => (sheets.has(n) ? makeSheet(n) : null),
    getSheets: () => Array.from(sheets.keys()).map((n) => makeSheet(n)),
    insertSheet: (n: string) => {
      if (!sheets.has(n)) sheets.set(n, []);
      return makeSheet(n);
    },
  };

  const sandbox: Record<string, unknown> = {
    console: {
      log: (...a: unknown[]) => logs.push(a.join(' ')),
      warn: (...a: unknown[]) => logs.push(a.join(' ')),
      error: (...a: unknown[]) => logs.push(a.join(' ')),
    },
    Date,
    Math,
    JSON,
    Object,
    Array,
    String,
    Number,
    Boolean,
    RegExp,
    Error,
    parseInt,
    parseFloat,
    isFinite,
    isNaN,
    encodeURIComponent,
    decodeURIComponent,
    SpreadsheetApp: { openById: () => ss, getActiveSpreadsheet: () => ss, flush: () => {} },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => props.get(k) ?? null,
        setProperty: (k: string, v: string) => props.set(k, String(v)),
        deleteProperty: (k: string) => props.delete(k),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cache.get(k) ?? null,
        put: (k: string, v: string) => cache.set(k, String(v)),
        remove: (k: string) => cache.delete(k),
      }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s: string) => ({
        _content: s,
        setMimeType() {
          return this;
        },
        getContent() {
          return this._content;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_a: string, input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return Array.from(crypto.createHash('sha256').update(buf).digest()).map((b) => (b > 127 ? b - 256 : b));
      },
      computeHmacSha256Signature: (m: string, s: string) =>
        Array.from(crypto.createHmac('sha256', s).update(m, 'utf8').digest()).map((b) => (b > 127 ? b - 256 : b)),
      base64Encode: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64');
      },
      base64EncodeWebSafe: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64url');
      },
      base64DecodeWebSafe: (s: string) => Array.from(Buffer.from(s, 'base64url')),
      base64Decode: (s: string) => Array.from(Buffer.from(s, 'base64')).map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes: number[]) => ({
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      }),
    },
    Logger: { log: (m: string) => logs.push(String(m)) },
    Session: { getScriptTimeZone: () => 'Asia/Kolkata' },
  };

  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8'), sandbox);

  const post = (body: Record<string, unknown>) =>
    JSON.parse((sandbox.doPost as (e: unknown) => { getContent: () => string })({ postData: { contents: JSON.stringify(body) } }).getContent());
  const get = (params: Record<string, string>) =>
    JSON.parse((sandbox.doGet as (e: unknown) => { getContent: () => string })({ parameter: params }).getContent());

  let lockTimeout = false;
  sandbox.LockService = {
    getScriptLock: () => ({
      tryLock: () => !lockTimeout,
      waitLock: () => {
        if (lockTimeout) throw new Error('Lock timeout');
      },
      releaseLock: () => {},
    }),
  };

  return {
    sandbox,
    sheets,
    props,
    logs,
    post,
    get,
    setLockTimeout: (v: boolean) => {
      lockTimeout = v;
    },
    originalSalt,
    originalPass,
    originalHash,
  };
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(typeof addr === 'object' && addr ? addr.port : 0));
    });
    srv.on('error', reject);
  });
}

async function testAppsScriptReset() {
  const secret = 'test-reset-secret-99887766';
  const unconfigured = createSandbox('');
  const lockedNoSecret = unconfigured.post({
    action: 'resetOwnerPassword',
    username: 'kmsautotraders',
    newPassword: 'BrandNewPassword#2026',
    confirmAuthorized: true,
    resetSecret: secret,
  });
  assertEqual(lockedNoSecret.ok, false, 'Must fail closed when OWNER_RESET_SECRET is unset');
  assertEqual(lockedNoSecret.errorCode, 'RESET_SECRET_NOT_CONFIGURED', 'Must report RESET_SECRET_NOT_CONFIGURED');

  const ctx = createSandbox(secret);

  // 1. One-time setup MUST stay locked when Salt and Password_Hash are populated
  const status = ctx.post({ action: 'checkOwnerPasswordStatus', username: 'kmsautotraders' });
  assertEqual(status.setupEligible, false, 'One-time setup MUST remain locked when populated');
  const blockedSetup = ctx.post({
    action: 'setupMissingOwnerPassword',
    username: 'kmsautotraders',
    newPassword: 'AttemptBypassPassword#1',
    confirmAuthorized: true,
  });
  assertEqual(blockedSetup.ok, false, 'setupMissingOwnerPassword MUST stay locked');

  // 2. Old Owner token before reset works
  const oldLogin = ctx.post({ action: 'login', username: 'kmsautotraders', password: ctx.originalPass, expectedRole: 'OWNER' });
  assertEqual(oldLogin.ok, true, 'Initial Owner login must succeed');
  const oldToken = String(oldLogin.token);
  const staffLogin = ctx.post({ action: 'login', username: 'staff_one', password: 'StaffPass#1', expectedRole: 'STAFF' });
  assertEqual(staffLogin.ok, true, 'Staff login must succeed');
  const staffToken = String(staffLogin.token);

  // 3. Unauthorized reset requests fail
  const noConfirm = ctx.post({ action: 'resetOwnerPassword', username: 'kmsautotraders', newPassword: 'NewOwnerPass#2026', resetSecret: secret });
  assertEqual(noConfirm.ok, false, 'Missing confirmAuthorized must fail');
  const badSecret = ctx.post({ action: 'resetOwnerPassword', username: 'kmsautotraders', newPassword: 'NewOwnerPass#2026', confirmAuthorized: true, resetSecret: 'wrong-secret' });
  assertEqual(badSecret.ok, false, 'Invalid resetSecret must fail');
  const staffTryReset = ctx.post({ action: 'resetOwnerPassword', username: 'kmsautotraders', newPassword: 'NewOwnerPass#2026', confirmAuthorized: true, token: staffToken });
  assertEqual(staffTryReset.ok, false, 'STAFF token must NOT reset OWNER password');
  const nonOwnerTarget = ctx.post({ action: 'resetOwnerPassword', username: 'staff_one', newPassword: 'NewOwnerPass#2026', confirmAuthorized: true, resetSecret: secret });
  assertEqual(nonOwnerTarget.ok, false, 'Cannot reset non-OWNER row');
  const missingTarget = ctx.post({ action: 'resetOwnerPassword', username: 'does_not_exist', newPassword: 'NewOwnerPass#2026', confirmAuthorized: true, resetSecret: secret });
  assertEqual(missingTarget.ok, false, 'Cannot create duplicate OWNER for missing row');
  assertEqual(ctx.sheets.get('USERS')!.length, 3, 'USERS row count must stay 3 (no duplicates)');

  // 4. Perform authorized reset via server resetSecret
  const newPass = 'BrandNewOwnerPass#2026';
  const resetResp = ctx.post({
    action: 'resetOwnerPassword',
    username: 'kmsautotraders',
    newPassword: newPass,
    confirmAuthorized: true,
    resetSecret: secret,
  });
  assertEqual(resetResp.ok, true, `resetOwnerPassword failed: ${JSON.stringify(resetResp)}`);
  assertEqual(resetResp.verified, true, 'resetOwnerPassword must verify read-back');
  assertEqual(resetResp.oldSessionsInvalidated, true, 'resetOwnerPassword must report oldSessionsInvalidated');
  assertEqual(resetResp.requiresRelogin, true, 'resetOwnerPassword must require relogin');
  assert(resetResp.token === undefined, 'resetOwnerPassword must NOT silently issue a login token');

  // Verify ONLY Salt and Password_Hash changed; User_ID, Username, Role, Active, Phone preserved
  const usersAfter = ctx.sheets.get('USERS')!;
  assertEqual(usersAfter.length, 3, 'No duplicate OWNER row created');
  const ownerRow = usersAfter[1];
  assertEqual(ownerRow[0], 'USERS1', 'User_ID preserved');
  assertEqual(ownerRow[1], 'kmsautotraders', 'Username preserved');
  assertEqual(ownerRow[3], '9876543210', 'Phone preserved');
  assertEqual(ownerRow[4], 'OWNER', 'Role preserved');
  assertEqual(ownerRow[7], 'TRUE', 'Active preserved');
  const newHash = String(ownerRow[5]);
  const newSalt = String(ownerRow[6]);
  assert(newSalt !== ctx.originalSalt && newSalt.length > 0, 'Salt must rotate to a new random value');
  assert(newHash !== ctx.originalHash && newHash.length === 44 && newHash.endsWith('='), 'Hash must be 44-char SHA-256 Base64');

  // Zero secret leaks in responses or logs
  const joinedLogs = ctx.logs.join('\n') + JSON.stringify(resetResp);
  assert(!joinedLogs.includes(newPass), 'New password must never appear in logs or response');
  assert(!joinedLogs.includes(newSalt), 'New Salt must never appear in logs or response');
  assert(!joinedLogs.includes(newHash), 'New Password_Hash must never appear in logs or response');

  // 5. Old Owner token MUST now be rejected immediately
  const oldTokCheck = ctx.get({ action: 'getOwnerProducts', token: oldToken });
  assertEqual(oldTokCheck.ok, false, 'Old OWNER session token must be invalidated immediately');

  // 6. Old password rejected; new password succeeds and retrieves Purchase_Price & Mechanic_Price
  const oldPwLogin = ctx.post({ action: 'login', username: 'kmsautotraders', password: ctx.originalPass, expectedRole: 'OWNER' });
  assertEqual(oldPwLogin.ok, false, 'Old password must fail after reset');

  const newLogin = ctx.post({ action: 'login', username: 'kmsautotraders', password: newPass, expectedRole: 'OWNER' });
  assertEqual(newLogin.ok, true, 'New password login must succeed');
  const freshToken = String(newLogin.token);

  const ownerProds = ctx.get({ action: 'getOwnerProducts', token: freshToken });
  assertEqual(ownerProds.ok, true, 'getOwnerProducts must succeed with new Owner token');
  assertEqual(ownerProds.products[0].Purchase_Price, 680, 'Owner must receive Purchase_Price');
  assertEqual(ownerProds.products[0].Mechanic_Price, 790, 'Owner must receive Mechanic_Price');

  // Public products MUST never expose private prices
  const pubProds = ctx.get({ action: 'getProducts' });
  assertEqual(pubProds.ok, true, 'Public getProducts must succeed');
  assert(pubProds.products[0].Purchase_Price === undefined, 'Public API must never expose Purchase_Price');
  assert(pubProds.products[0].Mechanic_Price === undefined, 'Public API must never expose Mechanic_Price');

  console.log('✓ Code.gs Owner Password Reset, One-Time Lock, OWNER_TOKEN_VERSION invalidation, zero-leak & private price isolation passed');
}

async function testExpressEndToEnd() {
  const sharedResetSecret = 'e2e-reset-secret-11223344';
  const appsScriptUrl =
    'https://script.google.com/macros/s/AKfycbwsQkyKX2mInzvfCCvvo0VDLWfzHRjfEnQwbZrvnqcbPpY-vPH7Sv2bnEPsomMNFLpB/exec';
  const ctx = createSandbox(sharedResetSecret);
  const mockGasPort = await getFreePort();
  const mockGas = http.createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'GET') {
        const u = new URL(req.url || '/', 'http://127.0.0.1');
        const params = Object.fromEntries(u.searchParams.entries());
        res.end(JSON.stringify(ctx.get(params)));
      } else {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        res.end(JSON.stringify(ctx.post(body)));
      }
    });
  });
  await new Promise<void>((r) => mockGas.listen(mockGasPort, '127.0.0.1', r));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-reset-e2e-'));
  const dataDir = path.join(tmpDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const port = await getFreePort();
  const ownerSalt = 'erp-owner-salt';
  const ownerPass = 'ErpOwnerPass#1';
  const storePath = path.join(dataDir, 'kms_store.json');
  fs.writeFileSync(
    storePath,
    JSON.stringify({
      SETTINGS: {
        businessName: 'KMS AUTO TRADERS',
        currency: 'INR',
        appsScriptUrl,
        customerPointsPer100: 1,
        mechanicPointsPer100: 2,
        pointValueInr: 1,
        updatedAt: new Date().toISOString(),
        settingsVersion: 1,
      },
      PRODUCTS: [],
      USERS: [
        {
          User_ID: 'USR-ERP-1',
          Username: 'kmsautotraders',
          Full_Name: 'ERP Owner',
          Phone: '9876543210',
          Role: 'OWNER',
          Password_Hash: crypto.scryptSync(ownerPass, ownerSalt, 64).toString('hex'),
          Salt: ownerSalt,
          Active: true,
          Created_At: new Date().toISOString(),
        },
      ],
      PURCHASES: [],
      SALES: [],
      SALE_ITEMS: [],
      STOCK_MOVEMENTS: [],
      CUSTOMER_SEARCHES: [],
      ORDERS: [],
      REVOKED_TOKENS: [],
      APPS_SCRIPT_SESSIONS: [],
    })
  );

  const preloadFile = path.join(tmpDir, 'mock-gas-fetch.mjs');
  fs.writeFileSync(
    preloadFile,
    `const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
  if (urlStr.startsWith('https://script.google.com/macros/s/')) {
    const parsed = new URL(urlStr);
    return origFetch('http://127.0.0.1:${mockGasPort}' + parsed.pathname + parsed.search, init);
  }
  return origFetch(input, init);
};
`,
    'utf8'
  );

  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  let child: ChildProcess | null = null;
  try {
    child = spawn(tsxBin, ['--import', preloadFile, 'server.ts'], {
      cwd: process.cwd(),
      env: {
        ...process.env,
        PORT: String(port),
        SKIP_DB_SYNC: '1',
        KMS_DATA_DIR: dataDir,
        SESSION_SECRET: 'test-session-secret-reset-e2e',
        APPS_SCRIPT_OWNER_RESET_SECRET: sharedResetSecret,
      },
      stdio: 'pipe',
    });
    const base = `http://127.0.0.1:${port}`;
    let ready = false;
    for (let i = 0; i < 40; i++) {
      try {
        const h = await fetch(`${base}/api/health`);
        if (h.ok) {
          ready = true;
          break;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    assert(ready, 'Express server did not start for reset test');

    const unauth = await fetch(`${base}/api/owner/sheets-auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'kmsautotraders',
        newPassword: 'NewPassword#2026',
        confirmPassword: 'NewPassword#2026',
        confirmAuthorized: true,
        confirmResetPhrase: 'RESET OWNER PASSWORD',
      }),
    });
    assertEqual(unauth.status, 401, 'Unauthenticated reset request must return 401');

    // ERP Owner login
    const loginRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsautotraders', password: ownerPass, expectedRole: 'OWNER' }),
    });
    const loginJson = (await loginRes.json()) as { ok: boolean; token: string };
    assertEqual(loginJson.ok, true, `ERP Owner login must succeed: ${JSON.stringify(loginJson)}`);
    const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${loginJson.token}` };

    // Initial Google Sheets Owner login (encrypted persisted session)
    const initialSheetAuth = await fetch(`${base}/api/owner/sheets-auth`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ appsScriptUrl, username: 'kmsautotraders', password: ctx.originalPass }),
    });
    const initialSheetJson = (await initialSheetAuth.json()) as { ok: boolean; connected: boolean };
    assertEqual(initialSheetJson.ok, true, `Initial sheet auth failed: ${JSON.stringify(initialSheetJson)}`);

    // Rejection gates: wrong phrase & wrong re-auth password
    const badPhrase = await fetch(`${base}/api/owner/sheets-auth/reset-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        appsScriptUrl,
        username: 'kmsautotraders',
        currentPortalPassword: ownerPass,
        newPassword: 'NewPassword#2026',
        confirmPassword: 'NewPassword#2026',
        confirmAuthorized: true,
        confirmResetPhrase: 'WRONG',
      }),
    });
    assertEqual(badPhrase.status, 400, 'Wrong confirmation phrase must return 400');

    const badReauth = await fetch(`${base}/api/owner/sheets-auth/reset-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        appsScriptUrl,
        username: 'kmsautotraders',
        currentPortalPassword: 'WrongErpPassword',
        newPassword: 'NewPassword#2026',
        confirmPassword: 'NewPassword#2026',
        confirmAuthorized: true,
        confirmResetPhrase: 'RESET OWNER PASSWORD',
      }),
    });
    assertEqual(badReauth.status, 403, 'Wrong current app password re-auth must return 403');

    // Authorized reset succeeds & invalidates old persisted sessions
    const nextSheetPass = 'ExpressNewOwner#2026';
    const resetRes = await fetch(`${base}/api/owner/sheets-auth/reset-password`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        appsScriptUrl,
        username: 'kmsautotraders',
        currentPortalPassword: ownerPass,
        newPassword: nextSheetPass,
        confirmPassword: nextSheetPass,
        confirmAuthorized: true,
        confirmResetPhrase: 'RESET OWNER PASSWORD',
      }),
    });
    const resetJson = (await resetRes.json()) as {
      ok: boolean;
      verified: boolean;
      oldSessionsInvalidated: boolean;
      requiresRelogin: boolean;
    };
    assertEqual(resetRes.status, 200, `Authorized reset failed: ${JSON.stringify(resetJson)}`);
    assertEqual(resetJson.verified, true, 'Reset must be read-back verified');
    assertEqual(resetJson.oldSessionsInvalidated, true, 'Reset must invalidate old sessions');
    assertEqual(resetJson.requiresRelogin, true, 'Reset must require relogin');

    // Verify persisted session cleared & status is NOT_AUTHENTICATED
    const statusRes = await fetch(`${base}/api/owner/sheets-auth/status`, { headers });
    const statusJson = (await statusRes.json()) as { status: string; connected: boolean };
    assertEqual(statusJson.status, 'NOT_AUTHENTICATED', 'Old Sheet session must be cleared after reset');
    assertEqual(statusJson.connected, false, 'Must not remain connected after reset');

    // Old Sheet password fails
    const oldSheetAuth = await fetch(`${base}/api/owner/sheets-auth`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ appsScriptUrl, username: 'kmsautotraders', password: ctx.originalPass }),
    });
    assertEqual(oldSheetAuth.status, 401, 'Old Sheet password must be rejected after reset');

    // New Sheet password succeeds, persists encrypted session, and retrieves Purchase_Price & Mechanic_Price
    const newSheetAuth = await fetch(`${base}/api/owner/sheets-auth`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ appsScriptUrl, username: 'kmsautotraders', password: nextSheetPass }),
    });
    const newSheetJson = (await newSheetAuth.json()) as {
      ok: boolean;
      connected: boolean;
      withPurchasePrice: number;
      withMechanicPrice: number;
    };
    assertEqual(newSheetJson.ok, true, `New Sheet login failed: ${JSON.stringify(newSheetJson)}`);
    assertEqual(newSheetJson.connected, true, 'New Sheet login must connect');
    assertEqual(newSheetJson.withPurchasePrice, 1, 'getOwnerProducts must return Purchase_Price');
    assertEqual(newSheetJson.withMechanicPrice, 1, 'getOwnerProducts must return Mechanic_Price');

    // Verify persisted token is encrypted (enc:v1:...)
    const savedStore = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assertEqual(savedStore.APPS_SCRIPT_SESSIONS.length, 1, 'Encrypted session persisted');
    assert(
      String(savedStore.APPS_SCRIPT_SESSIONS[0].tokenCipher || '').startsWith('enc:v1:'),
      'Persisted session token must be encrypted'
    );

    // Public products endpoint MUST never expose private prices
    const pubRes = await fetch(`${base}/api/public/products`);
    const pubText = await pubRes.text();
    assertEqual(pubRes.status, 200, 'Public products endpoint must return 200');
    assert(!/Purchase_Price|Mechanic_Price/.test(pubText), 'Public API must never expose Purchase_Price or Mechanic_Price');

    console.log('✓ Express E2E Owner Password Reset, session invalidation, encrypted persistence, relogin & private price isolation passed');
  } finally {
    if (child) child.kill('SIGTERM');
    mockGas.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function testEditorResetWithoutUi() {
  const ctx = createSandbox('');
  // Note: SpreadsheetApp.getUi is intentionally undefined in this sandbox to match Apps Script Editor Run context
  const runEditor = () => (ctx.sandbox.resetOwnerPasswordFromEditor as () => Record<string, any>)();

  // 1. Missing Script Properties fails safely without mutating the sheet
  const missing = runEditor();
  assertEqual(missing.ok, false, 'Missing editor properties must fail');
  assertEqual(missing.errorCode, 'MISSING_EDITOR_INPUTS', 'Must return MISSING_EDITOR_INPUTS');
  assertEqual(ctx.sheets.get('USERS')![1][5], ctx.originalHash, 'Hash unchanged on missing inputs');

  // 2. Capture pre-reset Owner token
  const oldLogin = ctx.post({ action: 'login', username: 'kmsautotraders', password: ctx.originalPass, expectedRole: 'OWNER' });
  assertEqual(oldLogin.ok, true, 'Pre-reset Owner login must succeed');
  const oldToken = String(oldLogin.token);

  // 3. Wrong confirmation phrase scrubs temp secret props and leaves sheet untouched
  ctx.props.set('OWNER_RESET_USERNAME', 'kmsautotraders');
  ctx.props.set('OWNER_RESET_NEW_PASSWORD', 'EditorNewPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM_PASSWORD', 'EditorNewPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM', 'NOPE');
  const badConfirm = runEditor();
  assertEqual(badConfirm.ok, false, 'Bad confirmation phrase must fail');
  assertEqual(badConfirm.errorCode, 'CONFIRMATION_REQUIRED', 'Must report CONFIRMATION_REQUIRED');
  assertEqual(ctx.props.get('OWNER_RESET_NEW_PASSWORD'), undefined, 'Password prop must be scrubbed');
  assertEqual(ctx.props.get('OWNER_RESET_CONFIRM_PASSWORD'), undefined, 'Confirm password prop must be scrubbed');
  assertEqual(ctx.sheets.get('USERS')![1][5], ctx.originalHash, 'Hash unchanged on bad confirm');

  // 4. Mismatched confirm password scrubs temp secret props and leaves sheet untouched
  ctx.props.set('OWNER_RESET_USERNAME', 'kmsautotraders');
  ctx.props.set('OWNER_RESET_NEW_PASSWORD', 'EditorNewPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM_PASSWORD', 'DifferentPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM', 'RESET OWNER PASSWORD');
  const mismatch = runEditor();
  assertEqual(mismatch.ok, false, 'Mismatched password confirmation must fail');
  assertEqual(mismatch.errorCode, 'PASSWORD_MISMATCH', 'Must report PASSWORD_MISMATCH');
  assertEqual(ctx.props.get('OWNER_RESET_NEW_PASSWORD'), undefined, 'Password prop must be scrubbed on mismatch');
  assertEqual(ctx.sheets.get('USERS')![1][5], ctx.originalHash, 'Hash unchanged on mismatch');

  // 5. LockService timeout returns LOCK_TIMEOUT safely and scrubs temp secret props
  ctx.props.set('OWNER_RESET_USERNAME', 'kmsautotraders');
  ctx.props.set('OWNER_RESET_NEW_PASSWORD', 'EditorNewPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM_PASSWORD', 'EditorNewPass#2026');
  ctx.props.set('OWNER_RESET_CONFIRM', 'RESET OWNER PASSWORD');
  ctx.setLockTimeout(true);
  const locked = runEditor();
  ctx.setLockTimeout(false);
  assertEqual(locked.ok, false, 'Lock timeout must fail safely');
  assertEqual(locked.errorCode, 'LOCK_TIMEOUT', 'Must report LOCK_TIMEOUT');
  assertEqual(ctx.props.get('OWNER_RESET_NEW_PASSWORD'), undefined, 'Password prop must be scrubbed after timeout');
  assertEqual(ctx.sheets.get('USERS')![1][5], ctx.originalHash, 'Hash unchanged on lock timeout');

  // 6. Valid Script Properties execute cleanly with zero SpreadsheetApp.getUi()
  const editorNewPw = 'EditorResetVerified#2026';
  ctx.props.set('OWNER_RESET_USERNAME', 'kmsautotraders');
  ctx.props.set('OWNER_RESET_NEW_PASSWORD', editorNewPw);
  ctx.props.set('OWNER_RESET_CONFIRM_PASSWORD', editorNewPw);
  ctx.props.set('OWNER_RESET_CONFIRM', 'RESET OWNER PASSWORD');
  const okRes = runEditor();
  assertEqual(okRes.ok, true, `UI-free editor reset failed: ${JSON.stringify(okRes)}`);
  assertEqual(okRes.verified, true, 'Editor reset must verify read-back');
  assertEqual(okRes.oldSessionsInvalidated, true, 'Editor reset must invalidate old OWNER tokens');
  assertEqual(okRes.requiresRelogin, true, 'Editor reset must require relogin');

  // All 4 temp Script Properties scrubbed immediately
  for (const k of [
    'OWNER_RESET_USERNAME',
    'OWNER_RESET_NEW_PASSWORD',
    'OWNER_RESET_CONFIRM_PASSWORD',
    'OWNER_RESET_CONFIRM',
  ]) {
    assertEqual(ctx.props.get(k), undefined, `Temp Script Property ${k} must be deleted`);
  }

  // Only Salt & Password_Hash changed; other columns and STAFF row untouched
  const usersAfter = ctx.sheets.get('USERS')!;
  assertEqual(usersAfter.length, 3, 'No duplicate OWNER row created');
  assertEqual(usersAfter[1][0], 'USERS1', 'User_ID preserved');
  assertEqual(usersAfter[1][1], 'kmsautotraders', 'Username preserved');
  assertEqual(usersAfter[1][3], '9876543210', 'Phone preserved');
  assertEqual(usersAfter[1][4], 'OWNER', 'Role preserved');
  assertEqual(usersAfter[1][7], 'TRUE', 'Active preserved');
  assertEqual(usersAfter[2][1], 'staff_one', 'STAFF row preserved');
  const newHash = String(usersAfter[1][5]);
  const newSalt = String(usersAfter[1][6]);
  assert(newSalt !== ctx.originalSalt && newSalt.length > 0, 'New Salt generated');
  assert(newHash !== ctx.originalHash && newHash.length === 44 && newHash.endsWith('='), 'New hash uses exact SHA-256 Base64 format');

  // Zero secret leaks in logs or return value
  const allOut = ctx.logs.join('\n') + JSON.stringify(okRes);
  assert(!allOut.includes(editorNewPw), 'New password must never appear in logs or return value');
  assert(!allOut.includes(newSalt), 'New Salt must never appear in logs or return value');
  assert(!allOut.includes(newHash), 'New Password_Hash must never appear in logs or return value');

  // Old token invalidated immediately; old password fails; new password logs in & reads Purchase_Price/Mechanic_Price
  assertEqual(ctx.get({ action: 'getOwnerProducts', token: oldToken }).ok, false, 'Old OWNER token invalidated');
  assertEqual(ctx.post({ action: 'login', username: 'kmsautotraders', password: ctx.originalPass, expectedRole: 'OWNER' }).ok, false, 'Old password rejected');
  const newLogin = ctx.post({ action: 'login', username: 'kmsautotraders', password: editorNewPw, expectedRole: 'OWNER' });
  assertEqual(newLogin.ok, true, 'New password login must succeed');
  const ownerProds = ctx.get({ action: 'getOwnerProducts', token: String(newLogin.token) });
  assertEqual(ownerProds.ok, true, 'getOwnerProducts must succeed');
  assertEqual(ownerProds.products[0].Purchase_Price, 680, 'Owner receives Purchase_Price');
  assertEqual(ownerProds.products[0].Mechanic_Price, 790, 'Owner receives Mechanic_Price');

  console.log('✓ UI-free resetOwnerPasswordFromEditor() (no getUi, LockService, auto-scrub, zero leaks, token invalidation) passed');
}

(async () => {
  await testAppsScriptReset();
  await testEditorResetWithoutUi();
  await testExpressEndToEnd();
  console.log('All Owner Password Reset tests passed!');
})();
