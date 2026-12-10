import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import {
  clearPersistedAppsScriptTokens,
  extractAppsScriptTokenExpiry,
  getPersistedAppsScriptSessionStatus,
  persistAppsScriptSessionToken,
  readPersistedAppsScriptToken,
  type PersistedAppsScriptSession,
} from './appsScriptAuthStore.ts';
import { shouldFallbackToPublicAppsScriptProducts } from './ownerDashboardHelpers.ts';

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

function makeSignedMockToken(payloadObj: Record<string, unknown>): string {
  const payload = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  return `${payload}.mock-signature`;
}

function runPersistentTokenStoreTests(): void {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-auth-store-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const scriptUrl =
    'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';
  const secret = 'test-session-secret-0123456789abcdef';

  const loadTestStore = (): {
    PRODUCTS: Array<{ SKU: string }>;
    APPS_SCRIPT_SESSIONS?: PersistedAppsScriptSession[];
  } => {
    if (!fs.existsSync(storePath)) {
      return { PRODUCTS: [{ SKU: 'EXISTING-KEEP-445' }], APPS_SCRIPT_SESSIONS: [] };
    }
    return JSON.parse(fs.readFileSync(storePath, 'utf8'));
  };

  try {
    const ownerToken = makeSignedMockToken({
      uid: 'USR-OWNER',
      u: 'kmsautotraders',
      r: 'OWNER',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });
    const mechToken = makeSignedMockToken({
      uid: 'USR-MECH',
      u: 'rselviraj',
      r: 'MECHANIC',
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    });

    const parsedExp = extractAppsScriptTokenExpiry(ownerToken);
    assert(parsedExp > Date.now() + 6 * 24 * 60 * 60 * 1000, 'Extracts 7-day expiry from signed Apps Script token');

    persistAppsScriptSessionToken({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      username: 'kmsautotraders',
      role: 'OWNER',
      token: ownerToken,
      encryptionSecret: secret,
    });

    persistAppsScriptSessionToken({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      username: 'rselviraj',
      role: 'MECHANIC',
      token: mechToken,
      encryptionSecret: secret,
    });

    // Simulate server restart: re-read store fresh from disk
    const rawOnDisk = fs.readFileSync(storePath, 'utf8');
    assert(!rawOnDisk.includes(ownerToken), 'Persisted Owner token must be encrypted on disk when SESSION_SECRET is set');
    assert(!rawOnDisk.includes(mechToken), 'Persisted Mechanic token must be encrypted on disk when SESSION_SECRET is set');
    const diskStore = loadTestStore();
    assertEqual(diskStore.PRODUCTS[0].SKU, 'EXISTING-KEEP-445', 'Persisting auth session preserves existing products');

    const readOwner = readPersistedAppsScriptToken({
      store: diskStore,
      rawUrl: scriptUrl,
      role: 'OWNER',
      encryptionSecret: secret,
    });
    assertEqual(readOwner?.token, ownerToken, 'Owner token survives simulated server restart');

    // Mechanic WITHOUT allowOwnerFallback cannot read Owner token when another username is requested
    const deniedFallback = readPersistedAppsScriptToken({
      store: diskStore,
      rawUrl: scriptUrl,
      role: 'MECHANIC',
      username: 'othermech',
      encryptionSecret: secret,
      allowOwnerFallback: false,
    });
    assertEqual(deniedFallback, null, 'MECHANIC session with allowOwnerFallback=false must not silently use OWNER token');

    const allowedOwnerActingAsMech = readPersistedAppsScriptToken({
      store: diskStore,
      rawUrl: scriptUrl,
      role: 'MECHANIC',
      username: 'kmsautotraders',
      encryptionSecret: secret,
      allowOwnerFallback: true,
    });
    assertEqual(allowedOwnerActingAsMech?.token, ownerToken, 'OWNER viewing Mechanic tab may use OWNER token when allowOwnerFallback=true');

    const status = getPersistedAppsScriptSessionStatus({
      store: diskStore,
      rawUrl: scriptUrl,
      role: 'OWNER',
      encryptionSecret: secret,
    });
    assertEqual(status.active, true, 'Owner persisted session status is active');
    assertEqual(status.username, 'kmsautotraders', 'Owner persisted username matches');
    assert(!JSON.stringify(status).includes(ownerToken), 'Non-secret session status must never expose token');

    clearPersistedAppsScriptTokens({
      storePath,
      loadLatestStore: loadTestStore,
      rawUrl: scriptUrl,
      role: 'MECHANIC',
    });
    const afterMechClear = loadTestStore();
    assert(
      readPersistedAppsScriptToken({
        store: afterMechClear,
        rawUrl: scriptUrl,
        role: 'OWNER',
        encryptionSecret: secret,
      })?.token === ownerToken,
      'Clearing MECHANIC session leaves OWNER session intact'
    );
    assertEqual(
      readPersistedAppsScriptToken({
        store: afterMechClear,
        rawUrl: scriptUrl,
        role: 'MECHANIC',
        encryptionSecret: secret,
        allowOwnerFallback: false,
      }),
      null,
      'Cleared MECHANIC session is gone from disk'
    );

    console.log('PASS: Persistent AES-256-GCM Apps Script session store & strict role isolation verified');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

function gasHashPassword(password: string, salt: string): string {
  let digest = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('base64');
}

function runAppsScriptRoleFeedTests(): void {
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
  const rows: CellValue[][] = [header];
  for (let i = 1; i <= 445; i++) {
    rows.push([
      `PRD-${i}`,
      `KMS Part ${i}`,
      `KMS${String(i).padStart(4, '0')}`,
      i % 2 === 0 ? 'Brakes' : 'Engine',
      1400,
      1320,
      1190,
      1001,
      10,
      3,
      'ACTIVE',
      `https://cdn.example.com/kms-${i}.jpg`,
    ]);
  }
  const salt = 'salt-445';
  const hash = gasHashPassword('secret-pass', salt);
  const sheets = new Map<string, CellValue[][]>([
    ['PRODUCTS', rows],
    [
      'USERS',
      [
        ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
        ['USR-1', 'kmsautotraders', 'Owner', '9999999999', 'OWNER', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
        ['USR-2', 'rselviraj', 'R Selviraj', '8888888888', 'MECHANIC', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
      ],
    ],
  ]);
  const cacheMap = new Map<string, string>();
  const propsMap = new Map<string, string>([['TOKEN_SECRET', 'unit-test-hmac-secret']]);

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

  // 1. Public Customer Feed: 445 products, Retail_Price + MRP only, NO Purchase_Price / Mechanic_Price / GST / HSN
  const publicFeed = get({ page: 'api', action: 'products' });
  assertEqual(publicFeed.ok, true, 'Public feed succeeds');
  assertEqual(publicFeed.products.length, 445, 'Public feed loads all 445 products');
  assertEqual(publicFeed.products[0].MRP, 1400, 'Public feed returns MRP');
  assertEqual(publicFeed.products[0].Retail_Price, 1320, 'Public feed returns Retail_Price');
  assert(!('Purchase_Price' in publicFeed.products[0]), 'Public feed must NEVER expose Purchase_Price');
  assert(!('Mechanic_Price' in publicFeed.products[0]), 'Public feed must NEVER expose Mechanic_Price');
  assert(!('GST' in publicFeed.products[0]) && !('HSN' in publicFeed.products[0]), 'No GST/HSN fields in Public feed');

  // 2. Unauthenticated getOwnerProducts fails cleanly
  const unauthOwner = post({ action: 'getOwnerProducts' });
  assertEqual(unauthOwner.ok, false, 'Unauthenticated getOwnerProducts must fail');

  // 3. authStatus exposes ownerConfigured & ownerExists consistently
  const authStat = get({ page: 'api', action: 'authStatus' });
  assertEqual(authStat.ownerConfigured, true, 'authStatus returns ownerConfigured=true');
  assertEqual(authStat.ownerExists, true, 'authStatus returns ownerExists=true');

  // 4. Mechanic login -> Mechanic_Price visible, Purchase_Price STRIPPED
  const mechLogin = post({ action: 'login', username: 'rselviraj', password: 'secret-pass' });
  assertEqual(mechLogin.ok, true, 'Mechanic login succeeds');
  const mechFeed = post({ action: 'getMechanicProducts', token: mechLogin.token });
  assertEqual(mechFeed.ok, true, 'Mechanic getMechanicProducts succeeds');
  assertEqual(mechFeed.products.length, 445, 'Mechanic feed returns all 445 products');
  assertEqual(mechFeed.products[0].Mechanic_Price, 1190, 'Mechanic feed exposes Mechanic_Price');
  assertEqual(mechFeed.products[0].Retail_Price, 1320, 'Mechanic feed exposes Retail_Price');
  assertEqual(mechFeed.products[0].MRP, 1400, 'Mechanic feed exposes MRP');
  assert(!('Purchase_Price' in mechFeed.products[0]), 'Mechanic feed must NEVER expose Purchase_Price');

  // 5. Mechanic POST action=products (v4.0 compat) ALSO exposes Mechanic_Price without Purchase_Price
  const mechV4Compat = post({ action: 'products', token: mechLogin.token });
  assertEqual(mechV4Compat.products.length, 445, 'v4.0 POST products returns 445 products');
  assertEqual(mechV4Compat.products[0].Mechanic_Price, 1190, 'v4.0 POST products returns Mechanic_Price');
  assert(!('Purchase_Price' in mechV4Compat.products[0]), 'v4.0 POST products never exposes Purchase_Price to Mechanic');

  // 6. Owner login -> Both Purchase_Price and Mechanic_Price returned for all 445 products
  const ownerLogin = post({ action: 'login', username: 'kmsautotraders', password: 'secret-pass' });
  assertEqual(ownerLogin.ok, true, 'Owner login succeeds');
  const ownerFeed = post({ action: 'getOwnerProducts', token: ownerLogin.token });
  assertEqual(ownerFeed.ok, true, 'Owner getOwnerProducts succeeds');
  assertEqual(ownerFeed.products.length, 445, 'Owner feed loads all 445 products');
  assertEqual(ownerFeed.products[0].Product_Name, 'KMS Part 1', 'Owner feed preserves Product_Name');
  assertEqual(ownerFeed.products[0].MRP, 1400, 'Owner feed preserves MRP');
  assertEqual(ownerFeed.products[0].Retail_Price, 1320, 'Owner feed preserves Retail_Price');
  assertEqual(ownerFeed.products[0].Mechanic_Price, 1190, 'Owner feed preserves Mechanic_Price');
  assertEqual(ownerFeed.products[0].Purchase_Price, 1001, 'Owner feed preserves Purchase_Price');
  assertEqual(ownerFeed.products[0].Current_Stock, 10, 'Owner feed preserves Current_Stock');
  assertEqual(ownerFeed.products[0].Image_URL, 'https://cdn.example.com/kms-1.jpg', 'Owner feed preserves Image_URL');
  assert(!('GST' in ownerFeed.products[0]) && !('HSN' in ownerFeed.products[0]), 'No GST/HSN fields in Owner feed');

  console.log('PASS: Code.gs 445-product Owner / Mechanic / Public role price filtering verified');
}

function runServerAndFrontendStructureTests(): void {
  const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
  assert(serverSrc.includes("app.post('/api/owner/sheets-auth'"), 'server.ts defines Owner Sheet auth endpoint');
  assert(serverSrc.includes("app.get('/api/owner/sheets-auth/status'"), 'server.ts defines Owner Sheet auth status endpoint');
  assert(serverSrc.includes("app.post('/api/mechanic/sheets-auth'"), 'server.ts defines Mechanic Sheet auth endpoint');
  assert(
    serverSrc.includes('res.status(428)') && serverSrc.includes('sheetsAuthRequired: true'),
    'server.ts returns explicit HTTP 428 sheetsAuthRequired instead of silent public fallback'
  );
  assert(
    serverSrc.includes("action: 'products'") && serverSrc.includes("action: 'getMechanicProducts'"),
    'server.ts supports both v4.1 getMechanicProducts and v4.0 authenticated POST products'
  );

  const ownerViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/OwnerView.tsx'), 'utf8');
  assert(
    ownerViewSrc.includes('handleAuthenticateSheetsOwner') && ownerViewSrc.includes('sheetsAuthRequired'),
    'OwnerView handles sheetsAuthRequired and provides inline Sheet Owner authentication'
  );

  const mechanicViewSrc = fs.readFileSync(path.resolve(process.cwd(), 'src/components/MechanicView.tsx'), 'utf8');
  assert(
    mechanicViewSrc.includes('handleMechanicSheetsAuth') && mechanicViewSrc.includes('sheetsAuthRequired'),
    'MechanicView handles 428 sheetsAuthRequired without forced logout and renders Sheet Mechanic auth form'
  );

  assertEqual(
    shouldFallbackToPublicAppsScriptProducts({
      hasOwnerToken: false,
      ownerAuthError: 'Google Sheets Owner session is not active on this server.',
      timedOut: false,
    }),
    false,
    'Public fallback disabled when Owner token missing'
  );

  console.log('PASS: server.ts + OwnerView + MechanicView private price feed structural checks passed');
}

runPersistentTokenStoreTests();
runAppsScriptRoleFeedTests();
runServerAndFrontendStructureTests();
console.log('All Private Price Feed tests passed!');
