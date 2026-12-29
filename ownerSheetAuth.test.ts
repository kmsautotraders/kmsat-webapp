import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import vm from 'vm';
import {
  clearPersistedAppsScriptTokens,
  extractAppsScriptTokenExpiry,
  getPersistedAppsScriptSessionStatus,
  markPersistedAppsScriptSessionExpired,
  persistAppsScriptSessionToken,
  readPersistedAppsScriptToken,
  type PersistedAppsScriptSession,
} from './appsScriptAuthStore.ts';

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

function gasHashPassword(password: string, salt: string): string {
  let digest = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('base64');
}

function create531OwnerSheetSandbox() {
  type CellValue = string | number | boolean;
  const header = [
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
  ];
  const productRows: CellValue[][] = [header];
  for (let i = 1; i <= 531; i++) {
    productRows.push([
      `PRD-${String(i).padStart(4, '0')}`,
      `KMS Original Part ${i}`,
      `SKU-${String(i).padStart(4, '0')}`,
      i % 2 === 0 ? 'Brakes' : 'Engine',
      1600,
      1450,
      1260,
      990,
      15,
      4,
      'ACTIVE',
      `https://drive.google.com/thumbnail?id=kmsimg${i}&sz=w800`,
    ]);
  }

  const ownerSalt = 'owner-salt-e2e';
  const inactiveOwnerSalt = 'inactive-owner-salt-e2e';
  const mechSalt = 'mech-salt-e2e';
  const custSalt = 'cust-salt-e2e';

  const usersRows: CellValue[][] = [
    ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
    [
      'USR-OWN-1',
      'kmsautotraders',
      'KMS Store Owner',
      '9876543210',
      'OWNER',
      gasHashPassword('owner-pass-2026', ownerSalt),
      ownerSalt,
      'TRUE',
      '2026-01-01T00:00:00Z',
    ],
    [
      'USR-OWN-2',
      'inactive_owner',
      'Disabled Owner',
      '9876500000',
      'OWNER',
      gasHashPassword('disabled-pass-2026', inactiveOwnerSalt),
      inactiveOwnerSalt,
      'FALSE',
      '2026-01-01T00:00:00Z',
    ],
    [
      'USR-MECH-1',
      'rselviraj',
      'R Selviraj',
      '9094877833',
      'MECHANIC',
      gasHashPassword('mech-pass-2026', mechSalt),
      mechSalt,
      'TRUE',
      '2026-01-01T00:00:00Z',
    ],
    [
      'USR-CUST-1',
      'customer_one',
      'Customer One',
      '9111122222',
      'CUSTOMER',
      gasHashPassword('cust-pass-2026', custSalt),
      custSalt,
      'TRUE',
      '2026-01-01T00:00:00Z',
    ],
  ];

  const sheets = new Map<string, CellValue[][]>([
    ['PRODUCTS', productRows],
    ['USERS', usersRows],
  ]);
  const cacheMap = new Map<string, string>();
  const propsMap = new Map<string, string>([['TOKEN_SECRET', 'owner-e2e-hmac-secret']]);

  const wrapSheet = (name: string) => ({
    getName: () => name,
    getLastRow: () => (sheets.get(name) || []).length,
    getLastColumn: () => ((sheets.get(name) || [[]])[0] || []).length,
    getDataRange: () => ({
      getValues: () => (sheets.get(name) || []).map((r) => r.slice()),
    }),
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => {
        const grid = sheets.get(name) || [];
        return Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numCols }, (__, c) => grid[row - 1 + r]?.[col - 1 + c] ?? '')
        );
      },
      setValues: () => {},
      setValue: () => {},
    }),
  });

  const sandbox: Record<string, unknown> = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    isFinite,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getName: () => 'KMS_MASTER_TEST',
        getSheets: () => [wrapSheet('PRODUCTS'), wrapSheet('USERS')],
        getSheetByName: (n: string) => (sheets.has(n) ? wrapSheet(n) : null),
        insertSheet: () => wrapSheet('USERS'),
      }),
      flush: () => {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cacheMap.get(k) ?? null,
        put: (k: string, v: string) => cacheMap.set(k, v),
        putAll: (m: Record<string, string>) => {
          for (const [k, v] of Object.entries(m)) cacheMap.set(k, v);
        },
        getAll: (keys: string[]) => {
          const out: Record<string, string> = {};
          for (const k of keys) if (cacheMap.has(k)) out[k] = cacheMap.get(k)!;
          return out;
        },
        remove: (k: string) => cacheMap.delete(k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propsMap.get(k) ?? null,
        setProperty: (k: string, v: string) => propsMap.set(k, v),
      }),
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, releaseLock: () => {} }),
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (txt: string) => ({
        _content: txt,
        setMimeType() {
          return this;
        },
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      getUuid: () => crypto.randomUUID(),
      computeDigest: (_alg: string, input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return Array.from(crypto.createHash('sha256').update(buf).digest()).map((b) =>
          b > 127 ? b - 256 : b
        );
      },
      computeHmacSha256Signature: (msg: string, secret: string) => {
        const sig = crypto.createHmac('sha256', secret).update(msg, 'utf8').digest();
        return Array.from(sig).map((b) => (b > 127 ? b - 256 : b));
      },
      base64Encode: (bytes: number[]) => Buffer.from(bytes.map((b) => b & 0xff)).toString('base64'),
      base64EncodeWebSafe: (input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => b & 0xff))
          : Buffer.from(String(input), 'utf8');
        return buf.toString('base64url');
      },
      base64DecodeWebSafe: (input: string) => Array.from(Buffer.from(input, 'base64url')),
      newBlob: (bytes: number[]) => ({
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      }),
    },
  };

  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.resolve(process.cwd(), 'google-apps-script/Code.gs'), 'utf8'), sandbox);

  const post = (payload: Record<string, unknown>) =>
    JSON.parse(
      (sandbox.doPost as (e: unknown) => { _content: string })({
        postData: { contents: JSON.stringify(payload) },
      })._content
    );
  const get = (parameter: Record<string, string>) =>
    JSON.parse((sandbox.doGet as (e: unknown) => { _content: string })({ parameter })._content);

  return { sheets, post, get };
}

function runSessionExpirationStoreUnitTests(): void {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-owner-expiry-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const scriptUrl =
    'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';
  const secret = 'unit-secret-owner-session-lifecycle';

  const loadTestStore = (): {
    PRODUCTS: Array<{ SKU: string }>;
    APPS_SCRIPT_SESSIONS?: PersistedAppsScriptSession[];
  } => (fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, 'utf8')) : { PRODUCTS: [], APPS_SCRIPT_SESSIONS: [] });

  try {
    const now = Date.now();
    const expiredJwtPayload = Buffer.from(
      JSON.stringify({ r: 'OWNER', exp: now - 5_000 }),
      'utf8'
    ).toString('base64url');
    assertEqual(
      extractAppsScriptTokenExpiry(`${expiredJwtPayload}.sig`, now),
      now - 5_000,
      'extractAppsScriptTokenExpiry respects already-expired timestamps instead of extending 6 days'
    );

    const shortTtlPayload = Buffer.from(
      JSON.stringify({ role: 'OWNER', exp: now + 30_000 }),
      'utf8'
    ).toString('base64url');
    const shortToken = `${shortTtlPayload}.sig`;

    persistAppsScriptSessionToken({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      username: 'kmsautotraders',
      role: 'OWNER',
      token: shortToken,
      encryptionSecret: secret,
      now,
    });

    const activeStatus = getPersistedAppsScriptSessionStatus({
      store: loadTestStore(),
      rawUrl: scriptUrl,
      role: 'OWNER',
      encryptionSecret: secret,
      now: now + 5_000,
    });
    assertEqual(activeStatus.status, 'AUTHENTICATED', 'Session active before expiry');
    assertEqual(activeStatus.active, true, 'active=true before expiry');
    assertEqual(activeStatus.expired, false, 'expired=false before expiry');

    // Time passes beyond token exp -> Session Expired!
    const expiredStatus = getPersistedAppsScriptSessionStatus({
      store: loadTestStore(),
      rawUrl: scriptUrl,
      role: 'OWNER',
      encryptionSecret: secret,
      now: now + 35_000,
    });
    assertEqual(expiredStatus.status, 'EXPIRED', 'Session transitions cleanly to EXPIRED after expiry time');
    assertEqual(expiredStatus.active, false, 'active=false after expiry');
    assertEqual(expiredStatus.expired, true, 'expired=true after expiry');
    assertEqual(
      readPersistedAppsScriptToken({
        store: loadTestStore(),
        rawUrl: scriptUrl,
        role: 'OWNER',
        encryptionSecret: secret,
        now: now + 35_000,
      }),
      null,
      'Expired token cannot be read back'
    );

    // Explicitly marking expired wipes encrypted token cipher while preserving EXPIRED state
    markPersistedAppsScriptSessionExpired({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      role: 'OWNER',
      username: 'kmsautotraders',
      now: now + 36_000,
    });
    const afterMark = loadTestStore();
    assertEqual(afterMark.APPS_SCRIPT_SESSIONS?.[0]?.tokenCipher, '', 'markPersistedAppsScriptSessionExpired wipes cipher text');

    // Logout removes entry -> NOT_AUTHENTICATED
    clearPersistedAppsScriptTokens({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      role: 'OWNER',
    });
    const loggedOutStatus = getPersistedAppsScriptSessionStatus({
      store: loadTestStore(),
      rawUrl: scriptUrl,
      role: 'OWNER',
      encryptionSecret: secret,
      now: now + 37_000,
    });
    assertEqual(loggedOutStatus.status, 'NOT_AUTHENTICATED', 'Explicit logout resets state to NOT_AUTHENTICATED');
    assertEqual(loggedOutStatus.expired, false, 'Explicit logout clears expired flag');

    console.log('PASS: appsScriptAuthStore AUTHENTICATED -> EXPIRED -> NOT_AUTHENTICATED lifecycle verified');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close();
        reject(new Error('Could not bind free port'));
        return;
      }
      const p = addr.port;
      srv.close(() => resolve(p));
    });
    srv.on('error', reject);
  });
}

async function waitForHealth(baseUrl: string): Promise<void> {
  const deadline = Date.now() + 20000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Timed out waiting for ${baseUrl}/api/health`);
}

async function stopChild(proc: ChildProcess): Promise<void> {
  if (proc.exitCode !== null || proc.killed) return;
  await new Promise<void>((resolve) => {
    proc.once('exit', () => resolve());
    proc.kill('SIGTERM');
    setTimeout(() => {
      if (proc.exitCode === null) proc.kill('SIGKILL');
      resolve();
    }, 3000);
  });
}

async function runFullOwnerSheetAuthE2ETests(): Promise<void> {
  const { sheets, post, get } = create531OwnerSheetSandbox();
  let simulateConnectionFailure = false;
  let simulateRemoteTokenExpiry = false;
  let simulateV40IgnoreExpectedRole = false;

  const mockGasPort = await getFreePort();
  const mockGasServer = http.createServer((req, res) => {
    if (simulateConnectionFailure) {
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end('<html><body>Service temporarily unavailable</body></html>');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${mockGasPort}`);
      if (req.method === 'POST') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') as Record<string, unknown>;
        if (simulateRemoteTokenExpiry && body.action === 'getOwnerProducts') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, success: false, error: 'Session expired. Please login again.' }));
          return;
        }
        if (simulateRemoteTokenExpiry && body.action === 'verifySession') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ ok: false, valid: false, error: 'Session expired. Please login again.' }));
          return;
        }
        if (simulateV40IgnoreExpectedRole && body.action === 'login') {
          const stripped = { ...body };
          delete stripped.expectedRole;
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(post(stripped)));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(post(body)));
      } else {
        const params: Record<string, string> = {};
        urlObj.searchParams.forEach((v, k) => {
          params[k] = v;
        });
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(get(params)));
      }
    });
  });

  await new Promise<void>((resolve) => mockGasServer.listen(mockGasPort, '127.0.0.1', resolve));

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-owner-e2e-'));
  const dataDir = path.join(tmpDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const appsScriptUrl =
    'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';

  // Local KMS Portal credentials (for /api/auth/login)
  const portalOwnerSalt = crypto.randomBytes(16).toString('hex');
  const portalOwnerHash = crypto.scryptSync('portal-owner-pass', portalOwnerSalt, 64).toString('hex');
  const portalMechSalt = crypto.randomBytes(16).toString('hex');
  const portalMechHash = crypto.scryptSync('mech-pass-2026', portalMechSalt, 64).toString('hex');

  fs.writeFileSync(
    path.join(dataDir, 'kms_store.json'),
    JSON.stringify(
      {
        PRODUCTS: [],
        PURCHASES: [],
        SALES: [],
        STOCK_MOVEMENTS: [],
        USERS: [
          {
            User_ID: 'USR-PORTAL-OWNER',
            Username: 'kmsowner',
            Full_Name: 'KMS Portal Owner',
            Phone: '9876543210',
            Role: 'OWNER',
            Password_Hash: portalOwnerHash,
            Salt: portalOwnerSalt,
            Active: true,
            Created_At: new Date().toISOString(),
          },
          {
            User_ID: 'USR-PORTAL-MECH',
            Username: 'rselviraj',
            Full_Name: 'R Selviraj',
            Phone: '9094877833',
            Role: 'MECHANIC',
            Password_Hash: portalMechHash,
            Salt: portalMechSalt,
            Active: true,
            Created_At: new Date().toISOString(),
          },
        ],
        ORDERS: [],
        CUSTOMER_SEARCHES: [],
        REVOKED_TOKENS: [],
        APPS_SCRIPT_SESSIONS: [],
        SETTINGS: {
          businessName: 'KMS AUTO TRADERS',
          subtitle: 'TWO WHEELER SPARE PARTS',
          currency: 'INR',
          appsScriptUrl,
          customerPointsPer100: 1,
          mechanicPointsPer100: 2,
          pointValueInr: 1,
          updatedAt: new Date().toISOString(),
          settingsVersion: 1,
        },
      },
      null,
      2
    ),
    'utf8'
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
  const spawnServer = async (port: number): Promise<ChildProcess> => {
    const env = { ...process.env };
    delete env.SESSION_SECRET;
    env.NODE_ENV = 'production';
    env.PORT = String(port);
    env.KMS_DATA_DIR = dataDir;
    env.SKIP_DB_SYNC = '1';
    const child = spawn(tsxBin, ['--import', preloadFile, 'server.ts'], {
      cwd: process.cwd(),
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let logs = '';
    child.stdout?.on('data', (d) => {
      logs += d.toString();
    });
    child.stderr?.on('data', (d) => {
      logs += d.toString();
    });
    try {
      await waitForHealth(`http://127.0.0.1:${port}`);
    } catch (err) {
      await stopChild(child);
      throw new Error(`${err instanceof Error ? err.message : String(err)}\nLogs:\n${logs}`);
    }
    return child;
  };

  let proc1: ChildProcess | null = null;
  let proc2: ChildProcess | null = null;

  try {
    const port1 = await getFreePort();
    proc1 = await spawnServer(port1);
    const base1 = `http://127.0.0.1:${port1}`;

    // Sign into KMS Portal as Owner (uses separate portal credentials — never confused with Google account/Sheet credentials)
    const ownerPortalLogin = await fetch(`${base1}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsowner', password: 'portal-owner-pass', expectedRole: 'OWNER' }),
    });
    assertEqual(ownerPortalLogin.status, 200, 'KMS Owner portal login succeeds');
    const portalCookie = (ownerPortalLogin.headers.get('set-cookie') || '').split(';')[0];
    const portalJson = (await ownerPortalLogin.json()) as { token: string; csrfToken: string };
    const ownerHeaders = {
      'Content-Type': 'application/json',
      Cookie: portalCookie,
      'X-CSRF-Token': portalJson.csrfToken,
    };

    // Initial state must be NOT_AUTHENTICATED
    const initStatusRes = await fetch(`${base1}/api/owner/sheets-auth/status`, { headers: ownerHeaders });
    const initStatus = (await initStatusRes.json()) as { status: string; connected: boolean; expired: boolean };
    assertEqual(initStatus.status, 'NOT_AUTHENTICATED', 'Initial Sheet status is NOT_AUTHENTICATED');
    assertEqual(initStatus.connected, false, 'Initial connected=false');
    assertEqual(initStatus.expired, false, 'Initial expired=false');

    // Test 2: Incorrect password
    const badPassRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'kmsautotraders', password: 'wrong-password' }),
    });
    assertEqual(badPassRes.status, 401, 'Test 2: Incorrect Sheet Owner password returns 401');
    const badPassJson = (await badPassRes.json()) as { ok: boolean; sheetsCredentialError?: boolean; error?: string };
    assertEqual(badPassJson.ok, false, 'Incorrect password ok=false');
    assertEqual(badPassJson.sheetsCredentialError, true, 'Flags sheetsCredentialError=true so KMS Owner is not logged out');
    assert(/invalid username or password/i.test(badPassJson.error || ''), 'Clear wrong password error returned');

    // Test 3: Inactive Owner account
    const inactiveRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'inactive_owner', password: 'disabled-pass-2026' }),
    });
    assertEqual(inactiveRes.status, 403, 'Test 3: Inactive Owner account returns 403');
    const inactiveJson = (await inactiveRes.json()) as { sheetsCredentialError?: boolean; error?: string };
    assertEqual(inactiveJson.sheetsCredentialError, true, 'Inactive Owner flags sheetsCredentialError=true');
    assert(/inactive/i.test(inactiveJson.error || ''), 'Clear inactive account message returned');

    // Test 4: Mechanic account attempting Owner authentication (both Code.gs enforcement AND v4.0 server.ts fallback enforcement!)
    const mechAttemptRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'rselviraj', password: 'mech-pass-2026' }),
    });
    assertEqual(mechAttemptRes.status, 403, 'Test 4a: Mechanic attempting Owner auth rejected with 403 (Code.gs)');
    const mechAttemptJson = (await mechAttemptRes.json()) as { sheetsCredentialError?: boolean; error?: string };
    assertEqual(mechAttemptJson.sheetsCredentialError, true, 'Mechanic rejection flags sheetsCredentialError=true');

    simulateV40IgnoreExpectedRole = true;
    const mechV40Attempt = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'rselviraj', password: 'mech-pass-2026' }),
    });
    assertEqual(mechV40Attempt.status, 403, 'Test 4b: Server.ts blocks Mechanic even when GAS v4.0 omits expectedRole check');
    simulateV40IgnoreExpectedRole = false;

    // Test 5: Customer account attempting Owner authentication
    const custAttemptRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'customer_one', password: 'cust-pass-2026' }),
    });
    assertEqual(custAttemptRes.status, 403, 'Test 5: Customer attempting Owner auth rejected with 403');
    const custAttemptJson = (await custAttemptRes.json()) as { sheetsCredentialError?: boolean };
    assertEqual(custAttemptJson.sheetsCredentialError, true, 'Customer rejection flags sheetsCredentialError=true');

    // Confirm no failed attempts cached any session
    const stillUnauthRes = await fetch(`${base1}/api/owner/sheets-auth/status`, { headers: ownerHeaders });
    const stillUnauth = (await stillUnauthRes.json()) as { status: string; connected: boolean };
    assertEqual(stillUnauth.status, 'NOT_AUTHENTICATED', 'Failed attempts leave status NOT_AUTHENTICATED');

    // Test 10 (pre-auth): Connection failure handling
    simulateConnectionFailure = true;
    const connFailRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'kmsautotraders', password: 'owner-pass-2026' }),
    });
    assertEqual(connFailRes.status, 502, 'Test 10: Google Sheets HTML/500 failure returns clear 502 diagnostic error');
    simulateConnectionFailure = false;

    // Test 1a: Correct Owner login with mobile number
    const mobileAuthRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: '+91 98765 43210', password: 'owner-pass-2026' }),
    });
    assertEqual(mobileAuthRes.status, 200, 'Test 1a: Owner mobile number login succeeds');
    const mobileAuthJson = (await mobileAuthRes.json()) as {
      ok: boolean;
      status: string;
      connected: boolean;
      username: string;
      totalProducts: number;
      withPurchasePrice: number;
      withMechanicPrice: number;
    };
    assertEqual(mobileAuthJson.status, 'AUTHENTICATED', 'Mobile login sets status=AUTHENTICATED');
    assertEqual(mobileAuthJson.username, 'kmsautotraders', 'Resolves canonical Owner username from phone');
    assertEqual(mobileAuthJson.totalProducts, 531, 'All 531 products loaded');
    assertEqual(mobileAuthJson.withPurchasePrice, 531, 'All 531 Purchase_Price values loaded');
    assertEqual(mobileAuthJson.withMechanicPrice, 531, 'All 531 Mechanic_Price values loaded');

    // Ensure logout then Test 1b: Correct Owner username/password
    await fetch(`${base1}/api/owner/sheets-auth`, { method: 'DELETE', headers: ownerHeaders });
    const userAuthRes = await fetch(`${base1}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: ownerHeaders,
      body: JSON.stringify({ username: 'kmsautotraders', password: 'owner-pass-2026' }),
    });
    assertEqual(userAuthRes.status, 200, 'Test 1b: Owner username/password login succeeds');

    // Immediate sheets-auth/status -> POST /api/owner/pull-sheets check (including trailing-slash URL normalization)
    const immStatusRes = await fetch(`${base1}/api/owner/sheets-auth/status`, { headers: ownerHeaders });
    const immStatusJson = (await immStatusRes.json()) as {
      status: string;
      connected: boolean;
      username: string;
      portalUsername: string;
      role: string;
    };
    assertEqual(immStatusJson.status, 'AUTHENTICATED', 'Immediate status is AUTHENTICATED');
    assertEqual(immStatusJson.connected, true, 'Immediate connected=true');
    assertEqual(immStatusJson.username, 'kmsautotraders', 'Immediate status username matches');
    assertEqual(immStatusJson.portalUsername, 'kmsowner', 'Portal Owner username tracked consistently');
    assertEqual(immStatusJson.role, 'OWNER', 'Session role is OWNER');

    const immPullRes = await fetch(`${base1}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: { ...ownerHeaders, Origin: base1 },
      body: JSON.stringify({ appsScriptUrl: `${appsScriptUrl}/` }),
    });
    assertEqual(immPullRes.status, 200, 'POST /api/owner/pull-sheets succeeds immediately after authentication (even with trailing slash)');
    const immPullJson = (await immPullRes.json()) as {
      ok: boolean;
      total: number;
      imported: number;
      updated: number;
      username: string;
    };
    assertEqual(immPullJson.ok, true, 'Immediate pull-sheets ok=true');
    assertEqual(immPullJson.total, 531, 'Immediate pull-sheets retrieves all 531 products');
    assertEqual(immPullJson.username, 'kmsautotraders', 'pull-sheets uses exact same authenticated Owner username');

    // Simulate browser page refresh: re-hydrate CSRF token from /api/auth/session (cookie-only) and pull again
    const refreshedSessionRes = await fetch(`${base1}/api/auth/session`, {
      headers: { Cookie: portalCookie },
    });
    assertEqual(refreshedSessionRes.status, 200, 'Page refresh /api/auth/session succeeds');
    const refreshedSessionJson = (await refreshedSessionRes.json()) as {
      authenticated: boolean;
      csrfToken: string;
    };
    assertEqual(refreshedSessionJson.authenticated, true, 'Cookie session remains authenticated after page refresh');
    const refreshedHeaders = {
      'Content-Type': 'application/json',
      Cookie: portalCookie,
      'X-CSRF-Token': refreshedSessionJson.csrfToken,
      Origin: base1,
    };
    const postRefreshPullRes = await fetch(`${base1}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: refreshedHeaders,
      body: JSON.stringify({}),
    });
    assertEqual(postRefreshPullRes.status, 200, 'POST /api/owner/pull-sheets succeeds after simulated page refresh');

    // Test 6: Authenticated getOwnerProducts retrieves all 12 fields across all 531 products
    const ownerProdsRes = await fetch(`${base1}/api/owner/products?refresh=1`, { headers: refreshedHeaders });
    assertEqual(ownerProdsRes.status, 200, 'Test 6: /api/owner/products returns 200 when authenticated');
    const ownerProdsJson = (await ownerProdsRes.json()) as {
      ok: boolean;
      source: string;
      ownerAuthLoaded: boolean;
      products: Array<Record<string, unknown>>;
    };
    assertEqual(ownerProdsJson.source, 'google_sheets_owner', 'Source is google_sheets_owner');
    assertEqual(ownerProdsJson.ownerAuthLoaded, true, 'ownerAuthLoaded=true');
    assertEqual(ownerProdsJson.products.length, 531, 'Returns all 531 products intact');
    const p0 = ownerProdsJson.products[0];
    const required12 = [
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
    ];
    for (const k of required12) {
      assert(k in p0, `Owner product contains required field ${k}`);
    }
    assertEqual(p0.Product_ID, 'PRD-0001', 'Product_ID preserved');
    assertEqual(p0.SKU, 'SKU-0001', 'SKU preserved');
    assertEqual(p0.MRP, 1600, 'MRP preserved');
    assertEqual(p0.Retail_Price, 1450, 'Retail_Price preserved');
    assertEqual(p0.Mechanic_Price, 1260, 'Mechanic_Price preserved');
    assertEqual(p0.Purchase_Price, 990, 'Purchase_Price preserved');

    // Verify encrypted token on disk never leaks secret or plaintext token
    const rawDiskStore = fs.readFileSync(path.join(dataDir, 'kms_store.json'), 'utf8');
    assert(rawDiskStore.includes('"enc:v1:'), 'Sheet Owner token persisted encrypted with AES-256-GCM');
    assert(!rawDiskStore.includes('owner-pass-2026'), 'Plaintext Sheet Owner password never stored on disk');

    // Test 7: Full server restart / page refresh preserves encrypted Owner session, pull-sheets, and private prices!
    await stopChild(proc1);
    proc1 = null;
    const port2 = await getFreePort();
    proc2 = await spawnServer(port2);
    const base2 = `http://127.0.0.1:${port2}`;

    const restartedHeaders = {
      'Content-Type': 'application/json',
      Cookie: portalCookie,
      'X-CSRF-Token': refreshedSessionJson.csrfToken,
      Origin: base2,
    };

    const refreshedStatusRes = await fetch(`${base2}/api/owner/sheets-auth/status`, { headers: restartedHeaders });
    assertEqual(refreshedStatusRes.status, 200, 'Test 7: Owner status survives page refresh & server restart');
    const refreshedStatus = (await refreshedStatusRes.json()) as {
      status: string;
      connected: boolean;
      expired: boolean;
      username: string;
    };
    assertEqual(refreshedStatus.status, 'AUTHENTICATED', 'Restored status is AUTHENTICATED');
    assertEqual(refreshedStatus.connected, true, 'Restored connected=true');
    assertEqual(refreshedStatus.expired, false, 'Restored expired=false');
    assertEqual(refreshedStatus.username, 'kmsautotraders', 'Restored username preserved');
    assert(!('token' in refreshedStatus) && !('tokenCipher' in refreshedStatus), 'Status endpoint never leaks tokens');

    const restartPullRes = await fetch(`${base2}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: restartedHeaders,
      body: JSON.stringify({}),
    });
    assertEqual(restartPullRes.status, 200, 'POST /api/owner/pull-sheets succeeds immediately after full server restart');
    const restartPullJson = (await restartPullRes.json()) as { ok: boolean; total: number; updated: number };
    assertEqual(restartPullJson.ok, true, 'Post-restart pull-sheets ok=true');
    assertEqual(restartPullJson.total, 531, 'Post-restart pull-sheets retrieves all 531 products');

    const refreshedProdsRes = await fetch(`${base2}/api/owner/products`, { headers: restartedHeaders });
    assertEqual(refreshedProdsRes.status, 200, 'getOwnerProducts works immediately after server restart');
    const refreshedProds = (await refreshedProdsRes.json()) as { products: Array<{ Purchase_Price: number; Mechanic_Price: number; Image_URL: string }> };
    assertEqual(refreshedProds.products.length, 531, 'No duplicate products after repeated pulls & restart');
    assertEqual(refreshedProds.products[0].Purchase_Price, 990, 'Private Purchase_Price preserved across restart');
    assertEqual(refreshedProds.products[0].Mechanic_Price, 1260, 'Mechanic_Price preserved across restart');

    // Data preservation check: missing/null cells on pull must NOT overwrite existing prices, stock, status, or images, and duplicate rows must NOT create duplicates
    const prodGrid = sheets.get('PRODUCTS')!;
    const savedRow1 = prodGrid[1].slice();
    try {
      prodGrid[1] = [
        'PRD-0001',
        'KMS Original Part 1',
        'SKU-0001',
        'Engine',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
        '',
      ];
      // Push a duplicate row referencing PRD-0001
      prodGrid.push(['PRD-0001', 'KMS Original Part 1', 'SKU-0001', 'Engine', 1600, 1450, '', '', '', '', '', '']);

      const preservePullRes = await fetch(`${base2}/api/owner/pull-sheets`, {
        method: 'POST',
        headers: restartedHeaders,
        body: JSON.stringify({}),
      });
      assertEqual(preservePullRes.status, 200, 'Pull with missing/null fields and duplicate row succeeds cleanly');
      const afterPreserveProds = await fetch(`${base2}/api/owner/products?refresh=1`, { headers: restartedHeaders });
      const afterPreserveJson = (await afterPreserveProds.json()) as {
        products: Array<{
          Product_ID: string;
          Purchase_Price: number;
          Mechanic_Price: number;
          Retail_Price: number;
          MRP: number;
          Current_Stock: number;
          Status: string;
          Image_URL: string;
        }>;
      };
      assertEqual(afterPreserveJson.products.length, 531, 'Duplicate Sheet row never creates duplicate product');
      assertEqual(afterPreserveJson.products[0].Purchase_Price, 990, 'Blank Purchase_Price never overwrites existing value');
      assertEqual(afterPreserveJson.products[0].Mechanic_Price, 1260, 'Blank Mechanic_Price never overwrites existing value');
      assertEqual(afterPreserveJson.products[0].Image_URL, 'https://drive.google.com/thumbnail?id=kmsimg1&sz=w800', 'Blank Image_URL never overwrites existing URL');
    } finally {
      prodGrid[1] = savedRow1;
      while (prodGrid.length > 532) prodGrid.pop();
    }

    // Test 9: Public zero-price & spare-part exclusion + Customer & Mechanic price isolation while Owner session is active!
    const publicRes = await fetch(`${base2}/api/public/products`);
    assertEqual(publicRes.status, 200, 'Test 9a: Unauthenticated public feed succeeds');
    const publicJson = (await publicRes.json()) as { products: Array<Record<string, unknown>> };
    assertEqual(publicJson.products.length, 0, 'Unauthenticated public feed excludes Engine (Spare Parts) and prices');

    const customerRes = await fetch(`${base2}/api/customer/products`, { headers: restartedHeaders });
    assertEqual(customerRes.status, 200, 'Test 9b: Authenticated Customer catalog feed succeeds');
    const customerJson = (await customerRes.json()) as { products: Array<Record<string, unknown>> };
    assertEqual(customerJson.products.length, 531, 'Customer sees 531 active products');
    const c0 = customerJson.products[0];
    assertEqual(c0.mrp, 1600, 'Customer sees MRP');
    assertEqual(c0.retailPrice, 1450, 'Customer sees Retail_Price');
    assert(
      !('mechanicPrice' in c0) &&
        !('Mechanic_Price' in c0) &&
        !('purchasePrice' in c0) &&
        !('Purchase_Price' in c0),
      'Customer feed NEVER exposes Mechanic_Price or Purchase_Price even when Owner is signed in'
    );

    const mechPortalRes = await fetch(`${base2}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rselviraj', password: 'mech-pass-2026' }),
    });
    assertEqual(mechPortalRes.status, 200, 'Mechanic login succeeds');
    const mechJson = (await mechPortalRes.json()) as { token: string };
    const mechProdsRes = await fetch(`${base2}/api/mechanic/products`, {
      headers: { Authorization: `Bearer ${mechJson.token}` },
    });
    assertEqual(mechProdsRes.status, 200, 'Test 9b: Mechanic product feed succeeds');
    const mechProdsJson = (await mechProdsRes.json()) as { products: Array<Record<string, unknown>> };
    const m0 = mechProdsJson.products[0];
    assertEqual(m0.mrp, 1600, 'Mechanic sees MRP');
    assertEqual(m0.retailPrice, 1450, 'Mechanic sees Retail_Price');
    assertEqual(m0.mechanicPrice, 1260, 'Mechanic sees Mechanic_Price');
    assert(
      !('purchasePrice' in m0) && !('Purchase_Price' in m0),
      'Mechanic feed NEVER exposes Purchase_Price'
    );

    // Mechanic & Customer role rejection on Owner routes
    const mechOnOwnerStatus = await fetch(`${base2}/api/owner/sheets-auth/status`, {
      headers: { Authorization: `Bearer ${mechJson.token}` },
    });
    assertEqual(mechOnOwnerStatus.status, 403, 'Mechanic rejected (403) on /api/owner/sheets-auth/status');

    const mechOnOwnerPull = await fetch(`${base2}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${mechJson.token}` },
      body: JSON.stringify({}),
    });
    assertEqual(mechOnOwnerPull.status, 403, 'Mechanic rejected (403) on /api/owner/pull-sheets');

    const mechOnOwnerProds = await fetch(`${base2}/api/owner/products`, {
      headers: { Authorization: `Bearer ${mechJson.token}` },
    });
    assertEqual(mechOnOwnerProds.status, 403, 'Mechanic rejected (403) on /api/owner/products');

    // Test 10 (while authenticated): Outage handles gracefully without wiping persisted 531 products
    simulateConnectionFailure = true;
    const outageProdsRes = await fetch(`${base2}/api/owner/products?refresh=1`, { headers: restartedHeaders });
    const outageProdsJson = (await outageProdsRes.json()) as { products: Array<unknown>; sheetsWarning?: string };
    assertEqual(outageProdsJson.products.length, 531, 'Outage preserves cached 531 Owner products cleanly');
    assert(Boolean(outageProdsJson.sheetsWarning), 'Surfaces clear warning on Google Sheets failure');
    simulateConnectionFailure = false;

    // Test 8a: Session Expiration -> EXPIRED state & 428 sheetsAuthExpired across BOTH products AND pull-sheets!
    simulateRemoteTokenExpiry = true;
    const expiredPullRes = await fetch(`${base2}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: restartedHeaders,
      body: JSON.stringify({}),
    });
    assertEqual(expiredPullRes.status, 428, 'Test 8a: Expired Sheet token returns 428 on pull-sheets');
    const expiredPullJson = (await expiredPullRes.json()) as {
      sheetsAuthRequired: boolean;
      sheetsAuthExpired: boolean;
      sheetsAuthStatus: string;
    };
    assertEqual(expiredPullJson.sheetsAuthRequired, true, 'pull-sheets requires re-auth');
    assertEqual(expiredPullJson.sheetsAuthExpired, true, 'pull-sheets signals sheetsAuthExpired=true');
    assertEqual(expiredPullJson.sheetsAuthStatus, 'EXPIRED', 'pull-sheets signals EXPIRED state');

    const expStatusRes = await fetch(`${base2}/api/owner/sheets-auth/status`, { headers: restartedHeaders });
    const expStatus = (await expStatusRes.json()) as { status: string; connected: boolean; expired: boolean };
    assertEqual(expStatus.status, 'EXPIRED', 'Status endpoint reports EXPIRED after pull-sheets expiry');
    assertEqual(expStatus.connected, false, 'connected=false when expired');
    assertEqual(expStatus.expired, true, 'expired=true when expired');
    simulateRemoteTokenExpiry = false;

    // Re-authenticate cleanly then Test 8b: Explicit Logout -> NOT_AUTHENTICATED & immediate block of BOTH products & pull-sheets!
    const reAuthRes = await fetch(`${base2}/api/owner/sheets-auth`, {
      method: 'POST',
      headers: restartedHeaders,
      body: JSON.stringify({ username: 'kmsautotraders', password: 'owner-pass-2026' }),
    });
    assertEqual(reAuthRes.status, 200, 'Re-authentication after expiry succeeds');

    const postReAuthPullRes = await fetch(`${base2}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: restartedHeaders,
      body: JSON.stringify({}),
    });
    assertEqual(postReAuthPullRes.status, 200, 'pull-sheets works immediately after re-authentication');

    const logoutRes = await fetch(`${base2}/api/owner/sheets-auth`, {
      method: 'DELETE',
      headers: restartedHeaders,
    });
    assertEqual(logoutRes.status, 200, 'Test 8b: DELETE /api/owner/sheets-auth succeeds');
    const logoutJson = (await logoutRes.json()) as { status: string; connected: boolean; expired: boolean };
    assertEqual(logoutJson.status, 'NOT_AUTHENTICATED', 'Logout resets status to NOT_AUTHENTICATED');
    assertEqual(logoutJson.connected, false, 'Logout sets connected=false');
    assertEqual(logoutJson.expired, false, 'Logout clears expired flag');

    const afterLogoutProds = await fetch(`${base2}/api/owner/products`, { headers: restartedHeaders });
    assertEqual(afterLogoutProds.status, 428, 'After Logout, /api/owner/products immediately requires auth');

    const afterLogoutPull = await fetch(`${base2}/api/owner/pull-sheets`, {
      method: 'POST',
      headers: restartedHeaders,
      body: JSON.stringify({}),
    });
    assertEqual(afterLogoutPull.status, 428, 'After Logout, /api/owner/pull-sheets immediately requires auth');

    console.log('PASS: All Owner Sheet Auth, Status & Pull-Sheets E2E tests passed!');
  } finally {
    if (proc1) await stopChild(proc1);
    if (proc2) await stopChild(proc2);
    await new Promise<void>((resolve) => mockGasServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runFrontendUiStateChecks(): void {
  const ownerViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OwnerView.tsx'), 'utf8');
  assert(
    ownerViewSrc.includes('Authenticated (@{sheetsAuthStatus.username') &&
      ownerViewSrc.includes('Session Expired') &&
      ownerViewSrc.includes('Not Authenticated'),
    'OwnerView displays all three required states: Authenticated, Session Expired, Not Authenticated'
  );
  assert(
    ownerViewSrc.includes('!data.sheetsCredentialError') && ownerViewSrc.includes('!authErrData.sheetsCredentialError'),
    'OwnerView does not log out Owner portal when Google Sheet credentials fail'
  );
  assert(
    ownerViewSrc.includes('data.sheetsAuthRequired || res.status === 428') &&
      ownerViewSrc.includes('void loadSheetsAuthStatus()'),
    'OwnerView syncs sheetsAuthStatus immediately when pull-sheets rejects session (never leaves stale Authenticated badge)'
  );
  assert(
    !/console\.(log|info|debug)\([^)]*(sheetPassword|sheetToken|Purchase_Price|Mechanic_Price)/i.test(ownerViewSrc),
    'OwnerView never logs Sheet passwords, tokens, or private prices in browser console'
  );
  console.log('PASS: OwnerView UI state & secret hygiene checks passed');
}

async function main() {
  runSessionExpirationStoreUnitTests();
  await runFullOwnerSheetAuthE2ETests();
  runFrontendUiStateChecks();
  console.log('All Owner Sheet Auth & Private Price Feed checks passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
