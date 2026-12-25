import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import vm from 'vm';
import {
  extractAppsScriptTokenRole,
  persistAppsScriptSessionToken,
  readPersistedAppsScriptToken,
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

function create445SheetSandbox() {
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
  for (let i = 1; i <= 445; i++) {
    productRows.push([
      `PRD-${String(i).padStart(4, '0')}`,
      `KMS Spare ${i}`,
      `SKU-${String(i).padStart(4, '0')}`,
      i % 2 === 0 ? 'Brakes' : 'Engine',
      1500,
      1380,
      1210,
      980,
      12,
      3,
      'ACTIVE',
      `https://drive.google.com/thumbnail?id=img${i}&sz=w800`,
    ]);
  }

  const ownerSalt = 'owner-salt-1';
  const mechSalt = 'mech-salt-1';
  const inactiveSalt = 'inactive-salt-1';
  const ownerHash = gasHashPassword('owner-secret', ownerSalt);
  const mechHash = gasHashPassword('mech-secret', mechSalt);
  const inactiveHash = gasHashPassword('inactive-secret', inactiveSalt);

  const usersRows: CellValue[][] = [
    ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
    ['USR-OWNER-1', 'kmsautotraders', 'KMS Owner', '9000000001', 'OWNER', ownerHash, ownerSalt, 'TRUE', '2026-01-01T00:00:00Z'],
    ['USR-MECH-1', 'rselviraj', 'RAJ', '9094877833', 'MECHANIC', mechHash, mechSalt, 'TRUE', '2026-01-01T00:00:00Z'],
    ['USR-MECH-2', 'inactive_mech', 'Inactive Mech', '9094877834', 'MECHANIC', inactiveHash, inactiveSalt, 'FALSE', '2026-01-01T00:00:00Z'],
  ];

  const sheets = new Map<string, CellValue[][]>([
    ['PRODUCTS', productRows],
    ['USERS', usersRows],
  ]);
  const cacheMap = new Map<string, string>();
  const propsMap = new Map<string, string>([['TOKEN_SECRET', 'e2e-gas-hmac-secret']]);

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

function runCodeGsAndStoreIsolationTests(): void {
  const { sheets, post } = create445SheetSandbox();

  // 1. Mechanic login via Code.gs mechanicLogin validates username/phone, hash, salt, Role=MECHANIC, Active=TRUE
  const byPhone = post({ action: 'mechanicLogin', username: '9094877833', password: 'mech-secret' });
  assertEqual(byPhone.ok, true, 'mechanicLogin accepts 10-digit mobile number from USERS');
  assertEqual(byPhone.user.username, 'rselviraj', 'mechanicLogin normalizes username');
  assertEqual(byPhone.user.role, 'MECHANIC', 'mechanicLogin returns role=MECHANIC');
  assert(typeof byPhone.sessionToken === 'string' && byPhone.sessionToken.length > 10, 'Returns sessionToken alias too');

  // 2. Owner account cannot authenticate through mechanicLogin
  const ownerAsMech = post({ action: 'mechanicLogin', username: 'kmsautotraders', password: 'owner-secret' });
  assertEqual(ownerAsMech.ok, false, 'mechanicLogin rejects OWNER credentials');
  assert(/MECHANIC/i.test(ownerAsMech.error), 'Meaningful role error returned for OWNER in mechanicLogin');

  // 3. Inactive Mechanic rejected clearly
  const inactiveLogin = post({ action: 'mechanicLogin', username: 'inactive_mech', password: 'inactive-secret' });
  assertEqual(inactiveLogin.ok, false, 'mechanicLogin rejects Active=FALSE Mechanic');
  assert(/inactive/i.test(inactiveLogin.error), 'Meaningful inactive error returned');

  // 4. verifySession validates active Mechanic and rejects Owner token when expectedRole=MECHANIC
  const vOk = post({ action: 'verifySession', token: byPhone.token, expectedRole: 'MECHANIC' });
  assertEqual(vOk.ok, true, 'verifySession validates active MECHANIC token');
  assertEqual(vOk.valid, true, 'verifySession returns valid=true');

  const ownerLogin = post({ action: 'login', username: 'kmsautotraders', password: 'owner-secret', expectedRole: 'OWNER' });
  assertEqual(ownerLogin.ok, true, 'Owner login succeeds');
  const vOwnerAsMech = post({ action: 'verifySession', token: ownerLogin.token, expectedRole: 'MECHANIC' });
  assertEqual(vOwnerAsMech.ok, false, 'verifySession rejects OWNER token for expectedRole=MECHANIC');

  // 5. Deactivate mechanic in sheet -> verifySession immediately detects Active=FALSE
  const users = sheets.get('USERS')!;
  users[2][7] = 'FALSE';
  const vAfterDisable = post({ action: 'verifySession', token: byPhone.token, expectedRole: 'MECHANIC' });
  assertEqual(vAfterDisable.ok, false, 'verifySession rejects Mechanic after Active becomes FALSE');
  users[2][7] = 'TRUE';

  // 6. Token store strict Mechanic/Owner isolation + AES-256-GCM verification
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-iso-store-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const rawUrl =
    'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';
  try {
    const loadTestStore = () =>
      fs.existsSync(storePath) ? JSON.parse(fs.readFileSync(storePath, 'utf8')) : { PRODUCTS: [], APPS_SCRIPT_SESSIONS: [] };
    let threwOnOwnerInMech = false;
    try {
      persistAppsScriptSessionToken({
        storePath,
        loadLatestStore: loadTestStore,
        rawUrl,
        username: 'rselviraj',
        role: 'MECHANIC',
        token: ownerLogin.token,
        encryptionSecret: 'aes-256-gcm-secret-key-0123456789',
      });
    } catch {
      threwOnOwnerInMech = true;
    }
    assert(threwOnOwnerInMech, 'persistAppsScriptSessionToken throws if storing OWNER token under MECHANIC role');

    persistAppsScriptSessionToken({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl,
      username: 'kmsautotraders',
      role: 'OWNER',
      token: ownerLogin.token,
      encryptionSecret: 'aes-256-gcm-secret-key-0123456789',
    });
    assertEqual(
      readPersistedAppsScriptToken({
        store: loadTestStore(),
        rawUrl,
        role: 'MECHANIC',
        username: 'rselviraj',
        encryptionSecret: 'aes-256-gcm-secret-key-0123456789',
        allowOwnerFallback: false,
      }),
      null,
      'Mechanic never reads Owner persisted token when allowOwnerFallback=false'
    );
    assertEqual(extractAppsScriptTokenRole(ownerLogin.token), 'OWNER', 'extracts OWNER role');
    assertEqual(extractAppsScriptTokenRole(byPhone.token), 'MECHANIC', 'extracts MECHANIC role');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  console.log('PASS: Code.gs mechanicLogin/verifySession + AES-256-GCM role isolation verified');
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

async function runFullEndToEndServerRestartTest(): Promise<void> {
  const { post, get } = create445SheetSandbox();
  let transientFailureMode = false;

  const mockGasPort = await getFreePort();
  const mockGasServer = http.createServer((req, res) => {
    if (transientFailureMode) {
      res.writeHead(500, { 'Content-Type': 'text/html' });
      res.end('<html><body>Application error: DEADLINE_EXCEEDED</body></html>');
      return;
    }
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => chunks.push(c));
    req.on('end', () => {
      const urlObj = new URL(req.url || '/', `http://127.0.0.1:${mockGasPort}`);
      if (req.method === 'POST') {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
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

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-e2e-srv-'));
  const dataDir = path.join(tmpDir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const appsScriptUrl =
    'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';

  fs.writeFileSync(
    path.join(dataDir, 'kms_store.json'),
    JSON.stringify(
      {
        PRODUCTS: [],
        PURCHASES: [],
        SALES: [],
        STOCK_MOVEMENTS: [],
        USERS: [],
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
    delete env.SESSION_SECRET; // Verify .kms_session_key persists automatically across restarts!
    env.NODE_ENV = 'production';
    env.PORT = String(port);
    env.KMS_DATA_DIR = dataDir;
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
      throw new Error(`${err instanceof Error ? err.message : String(err)}\nServer logs:\n${logs}`);
    }
    return child;
  };

  let proc1: ChildProcess | null = null;
  let proc2: ChildProcess | null = null;

  try {
    const port1 = await getFreePort();
    proc1 = await spawnServer(port1);
    const base1 = `http://127.0.0.1:${port1}`;

    // 1. Inactive Mechanic rejected meaningfully
    const inactiveRes = await fetch(`${base1}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'inactive_mech', password: 'inactive-secret' }),
    });
    assertEqual(inactiveRes.status, 403, 'Inactive Mechanic rejected with 403');
    const inactiveJson = (await inactiveRes.json()) as { error: string };
    assert(/inactive/i.test(inactiveJson.error), 'Meaningful inactive error surfaced from Google Sheets USERS');

    // 2. Owner account rejected by dedicated Mechanic Login API
    const ownerWrongPortal = await fetch(`${base1}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'kmsautotraders', password: 'owner-secret' }),
    });
    assertEqual(ownerWrongPortal.status, 403, 'OWNER rejected from /api/mechanic/login');

    // 3. Active Mechanic login against Google Sheets USERS
    const loginRes = await fetch(`${base1}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'rselviraj', password: 'mech-secret' }),
    });
    assertEqual(loginRes.status, 200, 'Dedicated /api/mechanic/login succeeds');
    const loginJson = (await loginRes.json()) as {
      ok: boolean;
      csrfToken: string;
      sheetsAuthenticated: boolean;
      user: { role: string; username: string };
    };
    assertEqual(loginJson.ok, true, 'Login ok=true');
    assertEqual(loginJson.sheetsAuthenticated, true, 'Google Sheets Mechanic session immediately active');
    assertEqual(loginJson.user.role, 'MECHANIC', 'User role is MECHANIC');

    const rawSetCookie = loginRes.headers.get('set-cookie') || '';
    const sessionCookie = rawSetCookie.split(';')[0];
    assert(sessionCookie.includes('kms_session='), 'HttpOnly kms_session cookie issued');

    // Verify disk storage uses AES-256-GCM (enc:v1:) and persistent key file
    assert(fs.existsSync(path.join(dataDir, '.kms_session_key')), '.kms_session_key created for persistent encryption');
    const diskAfterLogin = JSON.parse(fs.readFileSync(path.join(dataDir, 'kms_store.json'), 'utf8')) as {
      APPS_SCRIPT_SESSIONS: Array<{ role: string; tokenCipher: string }>;
    };
    const mechSessionRecord = diskAfterLogin.APPS_SCRIPT_SESSIONS.find((s) => s.role === 'MECHANIC');
    assert(Boolean(mechSessionRecord), 'Persisted MECHANIC session stored');
    assert(
      mechSessionRecord!.tokenCipher.startsWith('enc:v1:'),
      'Token encrypted with AES-256-GCM (enc:v1:) on disk'
    );

    // 4. Load 445 Mechanic products (with Mechanic_Price, Purchase_Price stripped)
    const prodRes1 = await fetch(`${base1}/api/mechanic/products`, {
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': loginJson.csrfToken },
    });
    assertEqual(prodRes1.status, 200, 'GET /api/mechanic/products succeeds');
    const prodJson1 = (await prodRes1.json()) as {
      ok: boolean;
      products: Array<Record<string, unknown>>;
    };
    assertEqual(prodJson1.products.length, 445, 'All 445 products loaded for Mechanic');
    assertEqual(prodJson1.products[0].mechanicPrice, 1210, 'Mechanic_Price loaded');
    assertEqual(prodJson1.products[0].retailPrice, 1380, 'Retail_Price loaded');
    assert(!('purchasePrice' in prodJson1.products[0]) && !('Purchase_Price' in prodJson1.products[0]), 'Purchase_Price never exposed');

    // 5. Mechanic session CANNOT switch to Owner token via /api/mechanic/sheets-auth
    const crossRoleAttempt = await fetch(`${base1}/api/mechanic/sheets-auth`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
        'X-CSRF-Token': loginJson.csrfToken,
      },
      body: JSON.stringify({ username: 'kmsautotraders', password: 'owner-secret' }),
    });
    assertEqual(crossRoleAttempt.status, 403, 'Mechanic session attempting Owner Sheets login rejected with 403');
    const crossJson = (await crossRoleAttempt.json()) as { sheetsAuthError?: boolean };
    assertEqual(crossJson.sheetsAuthError, true, 'Returns sheetsAuthError=true so UI keeps user on form with clear message');

    // 6. Restart server completely -> valid session & encrypted token must restore WITHOUT re-login!
    await stopChild(proc1);
    proc1 = null;
    const port2 = await getFreePort();
    proc2 = await spawnServer(port2);
    const base2 = `http://127.0.0.1:${port2}`;

    const restoredStatusRes = await fetch(`${base2}/api/mechanic/sheets-auth/status?verify=1`, {
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': loginJson.csrfToken },
    });
    assertEqual(restoredStatusRes.status, 200, 'After server restart, session & CSRF still valid');
    const restoredStatus = (await restoredStatusRes.json()) as {
      ok: boolean;
      connected: boolean;
      verifiedRemotely: boolean;
    };
    assertEqual(restoredStatus.connected, true, 'Encrypted AES-256-GCM Mechanic session restored after restart');
    assertEqual(restoredStatus.verifiedRemotely, true, 'Remote verifySession passes after restart');

    const restoredProdsRes = await fetch(`${base2}/api/mechanic/products`, {
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': loginJson.csrfToken },
    });
    assertEqual(restoredProdsRes.status, 200, 'Mechanic rates load cleanly after server restart with zero credential prompt');

    // 7. Transient Apps Script outage preserves active session (HTTP 502 sheetsAuthRequired=false), then Retry Connection recovers!
    transientFailureMode = true;
    const outageRes = await fetch(`${base2}/api/mechanic/products?refresh=1`, {
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': loginJson.csrfToken },
    });
    assertEqual(outageRes.status, 502, 'Transient Apps Script failure returns 502, not 428 credential prompt');
    const outageJson = (await outageRes.json()) as {
      sheetsAuthRequired: boolean;
      hasActiveSheetSession: boolean;
    };
    assertEqual(outageJson.sheetsAuthRequired, false, 'Does NOT re-request credentials during transient outage');
    assertEqual(outageJson.hasActiveSheetSession, true, 'Preserves active Mechanic session during outage');

    transientFailureMode = false;
    const recoveredRes = await fetch(`${base2}/api/mechanic/products?refresh=1`, {
      headers: { Cookie: sessionCookie, 'X-CSRF-Token': loginJson.csrfToken },
    });
    assertEqual(recoveredRes.status, 200, 'Retry Connection (?refresh=1) recovers seamlessly without re-entering credentials');

    // 8. Phone-number login + Bearer token works cleanly without cookies
    const phoneLoginRes = await fetch(`${base2}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: '9094877833', password: 'mech-secret' }),
    });
    assertEqual(phoneLoginRes.status, 200, 'Phone-number login on /api/mechanic/login succeeds');
    const phoneLoginJson = (await phoneLoginRes.json()) as {
      ok: boolean;
      token?: string;
      sheetsAuthenticated: boolean;
      user: { username: string; role: string };
    };
    assert(typeof phoneLoginJson.token === 'string' && phoneLoginJson.token.length > 10, 'Returns Bearer token for client fallback');
    assertEqual(phoneLoginJson.sheetsAuthenticated, true, 'Phone-number login authenticates against Google Sheets');
    assertEqual(phoneLoginJson.user.username, 'rselviraj', 'Resolves normalized username from phone number');

    const bearerOrdersRes = await fetch(`${base2}/api/mechanic/orders`, {
      headers: { Authorization: `Bearer ${phoneLoginJson.token}` },
    });
    assertEqual(bearerOrdersRes.status, 200, 'Mechanic Bearer token works on /api/mechanic/orders without cookies');

    // 9. Local-only active MECHANIC (e.g. created in Owner Console before Google Sheets sync) can sign in even when Sheets USERS returns 401
    const storeFile = path.join(dataDir, 'kms_store.json');
    const currentStore = JSON.parse(fs.readFileSync(storeFile, 'utf8')) as {
      USERS: Array<Record<string, unknown>>;
    };
    const localSalt = crypto.randomBytes(16).toString('hex');
    const localHash = crypto.scryptSync('local-mech-pass', localSalt, 64).toString('hex');
    currentStore.USERS.push(
      {
        User_ID: 'USR-LOCAL-MECH-1',
        Username: 'local_only_mech',
        Full_Name: 'Local Mechanic',
        Phone: '9876543210',
        Role: 'MECHANIC',
        Password_Hash: localHash,
        Salt: localSalt,
        Active: true,
        Created_At: new Date().toISOString(),
      },
      {
        User_ID: 'USR-LOCAL-MECH-2',
        Username: 'local_disabled_mech',
        Full_Name: 'Disabled Local Mechanic',
        Phone: '9876543211',
        Role: 'MECHANIC',
        Password_Hash: localHash,
        Salt: localSalt,
        Active: false,
        Created_At: new Date().toISOString(),
      }
    );
    fs.writeFileSync(storeFile, JSON.stringify(currentStore, null, 2), 'utf8');

    const localLoginRes = await fetch(`${base2}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'local_only_mech', password: 'local-mech-pass' }),
    });
    assertEqual(localLoginRes.status, 200, 'Active local MECHANIC signs in cleanly even when absent from Google Sheets USERS');
    const localLoginJson = (await localLoginRes.json()) as {
      ok: boolean;
      token?: string;
      sheetsAuthenticated: boolean;
      user: { role: string };
    };
    assertEqual(localLoginJson.ok, true, 'Local MECHANIC login ok=true');
    assertEqual(localLoginJson.sheetsAuthenticated, false, 'Marks sheetsAuthenticated=false when absent from Google Sheets USERS');
    assertEqual(localLoginJson.user.role, 'MECHANIC', 'Local MECHANIC role preserved');

    const localDisabledRes = await fetch(`${base2}/api/mechanic/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'local_disabled_mech', password: 'local-mech-pass' }),
    });
    assertEqual(localDisabledRes.status, 403, 'Inactive local MECHANIC rejected with 403');

    console.log('PASS: End-to-end Google Sheets -> Code.gs -> server.ts -> AES-256-GCM restart -> Mechanic Rates flow verified');
  } finally {
    if (proc1) await stopChild(proc1);
    if (proc2) await stopChild(proc2);
    await new Promise<void>((resolve) => mockGasServer.close(() => resolve()));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function runUiAndAndroidChecks(): void {
  const loginViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/LoginView.tsx'), 'utf8');
  assert(
    loginViewSrc.includes("'/api/mechanic/login'") && loginViewSrc.includes('token: data.token'),
    'LoginView routes Mechanic sign-in through /api/mechanic/login and forwards data.token'
  );

  const mechViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MechanicView.tsx'), 'utf8');
  assert(
    mechViewSrc.includes('handleMechanicSheetsAuth') &&
      mechViewSrc.includes('handleRetryConnection') &&
      mechViewSrc.includes('!data.sheetsAuthError'),
    'MechanicView surfaces Sheets auth errors cleanly and wires Authenticate & Load Rates + Retry Connection'
  );

  const apiClientSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ApiClient.kt'),
    'utf8'
  );
  assert(
    apiClientSrc.includes('"mechanicLogin"') &&
      apiClientSrc.includes('"verifySession"') &&
      apiClientSrc.includes('extractTokenRole') &&
      apiClientSrc.includes('Mechanic sessions cannot use Owner accounts or Owner tokens'),
    'Android ApiClient.kt uses mechanicLogin, verifySession, and blocks Owner tokens in Mechanic sessions'
  );

  const mechScreenSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/MechanicCatalogScreen.kt'),
    'utf8'
  );
  assert(
    mechScreenSrc.includes('Retry Connection') && mechScreenSrc.includes('Sign In Again'),
    'Android MechanicCatalogScreen offers Retry Connection and Sign In Again for session recovery'
  );

  console.log('PASS: Web & Android Mechanic authentication UI/client checks passed');
}

async function main() {
  runCodeGsAndStoreIsolationTests();
  await runFullEndToEndServerRestartTest();
  runUiAndAndroidChecks();
  console.log('All Mechanic Authentication E2E tests passed!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
