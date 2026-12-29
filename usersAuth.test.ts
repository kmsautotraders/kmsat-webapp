import { spawn, type ChildProcess } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import http from 'http';
import net from 'net';
import os from 'os';
import path from 'path';
import vm from 'vm';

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

function createUsersSandbox(opts?: { sheetName?: string; headers?: string[] }) {
  type CellValue = string | number | boolean;
  const tabName = opts?.sheetName || 'USERS';
  const headers = opts?.headers || [
    'User_ID',
    'Username',
    'Full_Name',
    'Phone',
    'Role',
    'Password_Hash',
    'Salt',
    'Active',
    'Created_At',
  ];

  const ownerSalt = 'salt-owner-secret-check';
  const staffSalt = 'salt-staff-secret-check';
  const mechSalt = 'salt-mech-secret-check';
  const inactiveSalt = 'salt-inactive-secret-check';

  const ownerPass = 'Owner@Pass#1';
  const staffPass = 'Staff@Pass#2';
  const mechPass = 'Mech@Pass#3';
  const inactivePass = 'Inactive@Pass#4';

  const ownerHash = gasHashPassword(ownerPass, ownerSalt);
  const staffHash = gasHashPassword(staffPass, staffSalt);
  const mechHash = gasHashPassword(mechPass, mechSalt);
  const inactiveHash = gasHashPassword(inactivePass, inactiveSalt);

  const usersRows: CellValue[][] = [
    headers.slice(),
    ['USR-1', '  kms_owner\u00A0', 'KMS Owner', ' +91 90000-00001 ', 'OWNER', ownerHash, ownerSalt, 'TRUE', '2026-01-01'],
    ['USR-2', '  front_staff ', 'Front Desk Staff', 9000000002, ' staff ', staffHash, staffSalt, true, '2026-01-01'],
    ['USR-3', '\u200Braj_mech  ', 'Raj Mechanic', '09094877833', 'MECHANIC', mechHash, mechSalt, 'yes', '2026-01-01'],
    ['USR-4', 'disabled_staff', 'Disabled Staff', '9000000004', 'STAFF', inactiveHash, inactiveSalt, 'FALSE', '2026-01-01'],
    ['USR-5', 'blank_hash_user', 'No Hash User', '9000000005', 'MECHANIC', '', '', 'TRUE', '2026-01-01'],
  ];

  const originalSnapshot = JSON.stringify(usersRows);
  const sheets = new Map<string, CellValue[][]>([
    [tabName, usersRows],
    ['PRODUCTS', [['Product_ID', 'Product_Name', 'SKU', 'Category', 'MRP', 'Retail_Price', 'Mechanic_Price', 'Purchase_Price', 'Current_Stock', 'Minimum_Stock', 'Status']]],
  ]);
  const propsMap = new Map<string, string>([['TOKEN_SECRET', 'users-auth-hmac-secret-never-log']]);
  const capturedLogs: string[] = [];

  const mockConsole = {
    log: (...args: unknown[]) => capturedLogs.push(args.map(String).join(' ')),
    warn: (...args: unknown[]) => capturedLogs.push(args.map(String).join(' ')),
    error: (...args: unknown[]) => capturedLogs.push(args.map(String).join(' ')),
  };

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
      setValues: () => {
        throw new Error('Authentication must never mutate sheet cells!');
      },
      setValue: () => {
        throw new Error('Authentication must never mutate sheet cells!');
      },
    }),
  });

  const sandbox: Record<string, unknown> = {
    console: mockConsole,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    RegExp,
    isFinite,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getId: () => '1AbCdEfGhIjKlMnOpQrStUvWxYz123456',
        getSheetByName: (n: string) => (sheets.has(n) ? wrapSheet(n) : null),
        getSheets: () => Array.from(sheets.keys()).map((k) => wrapSheet(k)),
        insertSheet: () => {
          throw new Error('Authentication must never insert duplicate sheets!');
        },
      }),
      flush: () => {},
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

  return {
    sheets,
    originalSnapshot,
    capturedLogs,
    secrets: [ownerPass, staffPass, mechPass, inactivePass, ownerSalt, staffSalt, mechSalt, inactiveSalt, ownerHash, staffHash, mechHash, inactiveHash, 'users-auth-hmac-secret-never-log'],
    creds: { ownerPass, staffPass, mechPass, inactivePass },
    post,
    get,
  };
}

function runCodeGsRoleAndNormalizationTests(): void {
  const ctx = createUsersSandbox({
    sheetName: 'Users ',
    headers: ['User ID', 'User Name', 'Name', 'Mobile Number', 'User Role', 'Password Hash', 'Salt', 'Status', 'Created_At'],
  });
  const { post, get, creds, capturedLogs, secrets, sheets, originalSnapshot } = ctx;

  // 1. Diagnostics reports Users sheet metadata safely without secrets or PII
  const diag = get({ page: 'api', action: 'diagnostics' });
  assertEqual(diag.ok, true, 'diagnostics succeeds');
  assertEqual(diag.version, '4.2', 'diagnostics reports v4.2');
  assertEqual(diag.usersSheet.found, true, 'diagnostics resolves case-insensitive Users tab with trailing space');
  assertEqual(diag.usersSheet.rowCount, 5, 'diagnostics counts 5 USERS rows');
  assertEqual(diag.usersSheet.activeByRole.OWNER, 1, '1 active OWNER');
  assertEqual(diag.usersSheet.activeByRole.STAFF, 1, '1 active STAFF');
  assertEqual(diag.usersSheet.activeByRole.MECHANIC, 2, '2 active MECHANIC rows (including blank hash row)');
  assertEqual(diag.usersSheet.missingAuthFieldsCount, 1, 'diagnostics detects 1 row missing Password_Hash/Salt');
  assert(diag.spreadsheetIdMasked && !diag.spreadsheetIdMasked.includes('EfGhIjKlMnOpQrStUvWx'), 'spreadsheet ID is masked');

  // 2. OWNER login by trimmed/case-insensitive username and formatted 10-digit phone
  const ownerByUser = post({ action: 'login', username: '  KMS_OWNER\u00A0 ', password: creds.ownerPass, expectedRole: 'OWNER' });
  assertEqual(ownerByUser.ok, true, 'OWNER login succeeds with accidental spaces + uppercase');
  assertEqual(ownerByUser.user.username, 'kms_owner', 'OWNER username normalized');
  assertEqual(ownerByUser.user.role, 'OWNER', 'OWNER role preserved');

  const ownerByPhone = post({ action: 'login', username: ' 9000000001 ', password: creds.ownerPass, expectedRole: 'OWNER' });
  assertEqual(ownerByPhone.ok, true, 'OWNER login succeeds with 10-digit phone matching "+91 90000-00001"');

  // 3. STAFF login via staffLogin, login with expectedRole=STAFF, numeric phone, and verifySession
  const staffByUser = post({ action: 'staffLogin', username: ' FRONT_STAFF ', password: creds.staffPass });
  assertEqual(staffByUser.ok, true, 'staffLogin succeeds with username');
  assertEqual(staffByUser.user.role, 'STAFF', 'STAFF role returned');

  const staffByPhone = post({ action: 'login', username: '+91 90000 00002', password: creds.staffPass, expectedRole: 'STAFF' });
  assertEqual(staffByPhone.ok, true, 'STAFF login succeeds with numeric sheet Phone cell');

  const staffVerified = post({ action: 'verifySession', token: staffByUser.token, expectedRole: 'STAFF' });
  assertEqual(staffVerified.ok, true, 'verifySession validates active STAFF token');

  const staffVerifiedDefault = post({ action: 'verifySession', token: staffByUser.token });
  assertEqual(staffVerifiedDefault.ok, true, 'verifySession default roles include STAFF');

  // 4. MECHANIC login with zero-width space in sheet username & leading 0 in phone
  const mechByUser = post({ action: 'mechanicLogin', username: ' raj_mech ', password: creds.mechPass });
  assertEqual(mechByUser.ok, true, 'mechanicLogin succeeds despite zero-width char in sheet');
  assertEqual(mechByUser.user.role, 'MECHANIC', 'MECHANIC role returned');

  const mechByPhone = post({ action: 'mechanicLogin', username: '9094877833', password: creds.mechPass });
  assertEqual(mechByPhone.ok, true, 'mechanicLogin succeeds with 10-digit phone matching leading-0 sheet phone');

  // 5. Role mismatch rejections across all 3 roles
  const staffAsOwner = post({ action: 'login', username: 'front_staff', password: creds.staffPass, expectedRole: 'OWNER' });
  assertEqual(staffAsOwner.ok, false, 'STAFF rejected from OWNER portal');
  assertEqual(staffAsOwner.reasonCode, 'ROLE_MISMATCH', 'reasonCode is ROLE_MISMATCH');

  const mechAsStaff = post({ action: 'staffLogin', username: 'raj_mech', password: creds.mechPass });
  assertEqual(mechAsStaff.ok, false, 'MECHANIC rejected from staffLogin');
  assertEqual(mechAsStaff.reasonCode, 'ROLE_MISMATCH', 'reasonCode is ROLE_MISMATCH');

  // 6. Inactive account blocked even with valid password
  const inactiveStaff = post({ action: 'staffLogin', username: 'disabled_staff', password: creds.inactivePass });
  assertEqual(inactiveStaff.ok, false, 'Active=FALSE STAFF account rejected');
  assertEqual(inactiveStaff.reasonCode, 'INACTIVE_ACCOUNT', 'reasonCode is INACTIVE_ACCOUNT');

  // 7. Missing Password_Hash/Salt fails safely with clear diagnostic code
  const missingHash = post({ action: 'mechanicLogin', username: 'blank_hash_user', password: 'any-password' });
  assertEqual(missingHash.ok, false, 'Row missing Password_Hash/Salt is rejected');
  assertEqual(missingHash.reasonCode, 'MISSING_PASSWORD_HASH', 'reasonCode reports MISSING_PASSWORD_HASH');

  // 8. Wrong password fails cleanly
  const badPass = post({ action: 'login', username: 'kms_owner', password: 'wrong-password', expectedRole: 'OWNER' });
  assertEqual(badPass.ok, false, 'Wrong password rejected');
  assertEqual(badPass.reasonCode, 'INVALID_PASSWORD', 'reasonCode is INVALID_PASSWORD');

  // 9. Existing USERS sheet rows are never mutated
  assertEqual(JSON.stringify(sheets.get('Users ')), originalSnapshot, 'USERS sheet data untouched');

  // 10. Diagnostic logs never leak passwords, salts, hashes, or tokens
  assert(capturedLogs.length >= 6, 'Safe auth diagnostic logs emitted');
  const joinedLogs = capturedLogs.join('\n');
  for (const secret of secrets) {
    assert(!joinedLogs.includes(secret), `Secret value leaked in auth logs!`);
  }
  assert(!joinedLogs.includes(ownerByUser.token), 'Owner session token must not appear in logs');
  assert(!joinedLogs.includes(staffByUser.token), 'Staff session token must not appear in logs');
  assert(!joinedLogs.includes(mechByUser.token), 'Mechanic session token must not appear in logs');

  console.log('PASS: Code.gs OWNER/STAFF/MECHANIC auth, whitespace/phone normalization, header/tab aliasing & zero-leak logging verified');
}

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (addr && typeof addr === 'object') {
        const port = addr.port;
        srv.close(() => resolve(port));
      } else {
        srv.close(() => reject(new Error('Could not get free port')));
      }
    });
    srv.on('error', reject);
  });
}

async function runServerEndToEndAuthTest(): Promise<void> {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-users-auth-e2e-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const mockGas = createUsersSandbox();
  let mockGasServer: http.Server | null = null;
  let appServer: ChildProcess | null = null;
  const serverLogs: string[] = [];

  try {
    // Fake local HTTP endpoint is blocked by validateAppsScriptUrl (only script.google.com allowed),
    // so test server behavior for: no auto-provisioning unknown mechanic, local role login, whitespace/phone normalization, and no secret leaks.
    const appPort = await getFreePort();
    const scryptSalt = 'local-owner-salt';
    const scryptHash = crypto.scryptSync('LocalOwner#1', scryptSalt, 64).toString('hex');
    const staffSalt = 'local-staff-salt';
    const staffHash = crypto.scryptSync('LocalStaff#2', staffSalt, 64).toString('hex');
    const mechSalt = 'local-mech-salt';
    const mechHash = crypto.scryptSync('LocalMech#3', mechSalt, 64).toString('hex');

    const initialStore = {
      PRODUCTS: [],
      USERS: [
        {
          User_ID: 'USR-L-OWN',
          Username: 'kms_owner',
          Full_Name: 'KMS Owner',
          Phone: '9000000001',
          Role: 'OWNER',
          Password_Hash: scryptHash,
          Salt: scryptSalt,
          Active: true,
          Created_At: '2026-01-01T00:00:00Z',
        },
        {
          User_ID: 'USR-L-STF',
          Username: 'desk_staff',
          Full_Name: 'Desk Staff',
          Phone: '9000000002',
          Role: 'STAFF',
          Password_Hash: staffHash,
          Salt: staffSalt,
          Active: true,
          Created_At: '2026-01-01T00:00:00Z',
        },
        {
          User_ID: 'USR-L-MECH',
          Username: 'raj_mech',
          Full_Name: 'Raj Mech',
          Phone: '9094877833',
          Role: 'MECHANIC',
          Password_Hash: mechHash,
          Salt: mechSalt,
          Active: true,
          Created_At: '2026-01-01T00:00:00Z',
        },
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
      SETTINGS: {
        businessName: 'KMS AUTO TRADERS',
        subtitle: 'Test',
        currency: 'INR',
        appsScriptUrl: '',
        customerPointsPer100: 1,
        mechanicPointsPer100: 2,
        pointValueInr: 1,
      },
    };
    fs.writeFileSync(storePath, JSON.stringify(initialStore, null, 2));

    appServer = spawn('npx', ['tsx', 'server.ts'], {
      env: {
        ...process.env,
        PORT: String(appPort),
        NODE_ENV: 'production',
        KMS_DATA_DIR: tmpDir,
        SKIP_DB_SYNC: '1',
        SESSION_SECRET: 'test-session-secret-users-auth',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    appServer.stdout?.on('data', (d) => serverLogs.push(String(d)));
    appServer.stderr?.on('data', (d) => serverLogs.push(String(d)));

    const baseUrl = `http://127.0.0.1:${appPort}`;
    for (let i = 0; i < 40; i++) {
      try {
        const res = await fetch(`${baseUrl}/api/auth/status`);
        if (res.ok) break;
      } catch {
        // wait
      }
      await new Promise((r) => setTimeout(r, 250));
    }

    const postJson = async (urlPath: string, body: Record<string, unknown>) => {
      const res = await fetch(`${baseUrl}${urlPath}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      return { status: res.status, data: (await res.json()) as Record<string, unknown> };
    };

    // 1. Unknown mechanic must be rejected with 401 (no auto-provisioning backdoor!)
    const ghostMech = await postJson('/api/mechanic/login', {
      username: 'ghost_attacker_mech',
      password: 'arbitrary-password-123',
    });
    assertEqual(ghostMech.status, 401, 'Unknown mechanic login rejected with 401 (auto-provisioning removed)');
    const storeAfterGhost = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    assertEqual(storeAfterGhost.USERS.length, 3, 'No ghost mechanic account persisted to store.USERS');

    // 2. OWNER login with whitespace & formatted phone
    const ownerRes = await postJson('/api/auth/login', {
      username: ' +91 90000 00001 ',
      password: 'LocalOwner#1',
      expectedRole: 'OWNER',
    });
    assertEqual(ownerRes.status, 200, 'OWNER login by formatted phone succeeds');
    assertEqual((ownerRes.data.user as { role: string }).role, 'OWNER', 'OWNER role returned');

    // 3. STAFF login via /api/auth/login
    const staffRes = await postJson('/api/auth/login', {
      username: ' DESK_STAFF ',
      password: 'LocalStaff#2',
      expectedRole: 'STAFF',
    });
    assertEqual(staffRes.status, 200, 'STAFF login succeeds');
    assertEqual((staffRes.data.user as { role: string }).role, 'STAFF', 'STAFF role returned');

    // 4. MECHANIC login via /api/mechanic/login with 10-digit phone + whitespace
    const mechRes = await postJson('/api/mechanic/login', {
      username: ' 9094877833 ',
      password: 'LocalMech#3',
    });
    assertEqual(mechRes.status, 200, 'MECHANIC login succeeds with trimmed phone');
    assertEqual((mechRes.data.user as { role: string }).role, 'MECHANIC', 'MECHANIC role returned');

    // 5. Role mismatch blocked
    const roleMismatch = await postJson('/api/auth/login', {
      username: 'desk_staff',
      password: 'LocalStaff#2',
      expectedRole: 'OWNER',
    });
    assertEqual(roleMismatch.status, 403, 'STAFF cannot sign into OWNER portal');

    // 6. Server diagnostic logs must not contain any passwords or hashes
    const joined = serverLogs.join('\n');
    for (const secret of [
      'LocalOwner#1',
      'LocalStaff#2',
      'LocalMech#3',
      'arbitrary-password-123',
      scryptHash,
      staffHash,
      mechHash,
      scryptSalt,
      staffSalt,
      mechSalt,
    ]) {
      assert(!joined.includes(secret), 'Sensitive secret leaked in server logs!');
    }

    // 7. Keep mockGas variable used cleanly to verify no unused warnings
    assert(mockGas.creds.ownerPass.length > 0, 'Mock GAS sandbox initialized');

    console.log('PASS: Express server auth (no auto-provision, OWNER/STAFF/MECHANIC, phone/whitespace, zero secret leaks) verified');
  } finally {
    if (appServer && appServer.exitCode === null) {
      appServer.kill('SIGKILL');
    }
    if (mockGasServer) {
      mockGasServer.close();
    }
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  runCodeGsRoleAndNormalizationTests();
  await runServerEndToEndAuthTest();
  console.log('All Google Sheets USERS Authentication tests passed!');
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
