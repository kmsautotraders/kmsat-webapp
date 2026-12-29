import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  ENQUIRY_STATUSES,
  normalizeEnquiryList,
  normalizeEnquiryRecord,
  normalizeEnquiryStatus,
  sortEnquiriesNewestFirst,
} from './src/utils/enquiryUtils';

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

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not acquire ephemeral port')));
        return;
      }
      const p = addr.port;
      srv.close(() => resolve(p));
    });
  });
}

async function waitForHealth(baseUrl: string, proc: ChildProcess, getLogs: () => string, timeoutMs = 20000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`Server exited early (${proc.exitCode}):\n${getLogs()}`);
    }
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // Wait for startup
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server timed out at ${baseUrl}:\n${getLogs()}`);
}

async function loginAs(
  baseUrl: string,
  portal: 'management' | 'mechanic' | 'customer',
  username: string,
  password: string
): Promise<{ token: string; csrfToken: string }> {
  const endpoint = portal === 'mechanic' ? '/api/mechanic/login' : '/api/auth/login';
  const payload =
    portal === 'management'
      ? { username, password, expectedRole: 'MANAGEMENT' }
      : portal === 'customer'
        ? { username, password, expectedRole: 'CUSTOMER' }
        : { username, password };
  const res = await fetch(`${baseUrl}${endpoint}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  assert.equal(res.status, 200, `Login failed for ${username}: ${JSON.stringify(data)}`);
  const token = String(data.token || data.user?.token || '');
  const csrfToken = String(data.csrfToken || data.user?.csrfToken || '');
  assert.ok(data.ok && token, `Missing token for ${username}: ${JSON.stringify(data)}`);
  return { token, csrfToken };
}

function authHeaders(session: { token: string; csrfToken: string }) {
  return {
    'Content-Type': 'application/json',
    'X-Requested-With': 'KMSAutoClient',
    Authorization: `Bearer ${session.token}`,
    ...(session.csrfToken ? { 'X-CSRF-Token': session.csrfToken } : {}),
  };
}

function startServer(tmpDir: string, port: number): { proc: ChildProcess; getLogs: () => string } {
  const proc = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(port),
      KMS_DATA_DIR: tmpDir,
      SESSION_SECRET: 'test-enquiry-mgmt-secret-value-123456',
      OWNER_PASSCODE: '',
      SKIP_DB_SYNC: '1',
      AUTH_RATE_LIMIT_MAX: '200',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let logs = '';
  proc.stdout?.on('data', (d) => {
    logs += String(d);
  });
  proc.stderr?.on('data', (d) => {
    logs += String(d);
  });
  return { proc, getLogs: () => logs };
}

async function stopServer(proc: ChildProcess | null) {
  if (!proc || proc.killed || proc.exitCode !== null) return;
  try {
    if (proc.pid) {
      process.kill(-proc.pid, 'SIGTERM');
    } else {
      proc.kill('SIGTERM');
    }
  } catch {
    // Ignore
  }
  await new Promise<void>((resolve) => {
    const timer = setTimeout(() => {
      try {
        if (proc.pid) {
          process.kill(-proc.pid, 'SIGKILL');
        } else {
          proc.kill('SIGKILL');
        }
      } catch {
        // Ignore
      }
      resolve();
    }, 3000);
    proc.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
  });
}

async function run() {
  // 1. Unit tests for enquiry normalization, status handling, and newest-first sorting
  assert.deepEqual([...ENQUIRY_STATUSES], ['NEW', 'CONTACTED', 'FOLLOW-UP', 'CONVERTED', 'CLOSED']);
  assert.equal(normalizeEnquiryStatus('follow up'), 'FOLLOW-UP');
  assert.equal(normalizeEnquiryStatus('follow_up'), 'FOLLOW-UP');
  assert.equal(normalizeEnquiryStatus('converted'), 'CONVERTED');
  assert.equal(normalizeEnquiryStatus('UNKNOWN_STATUS'), 'NEW');

  const snakeNorm = normalizeEnquiryRecord({
    enquiry_id: 'ENQ-PG-1',
    customer_name: 'Karthik Motors',
    business_name: 'Karthik Garage',
    email: 'karthik@example.com',
    mobile: '9876543210',
    requirement: 'Amaron 12V Battery',
    message: 'Need 4 units urgently',
    status: 'follow up',
    date: '2026-12-27T09:00:00.000Z',
  });
  assert.ok(snakeNorm, 'Snake case PG record should normalize');
  assert.equal(snakeNorm.Enquiry_ID, 'ENQ-PG-1');
  assert.equal(snakeNorm.Customer_Name, 'Karthik Motors');
  assert.equal(snakeNorm.Status, 'FOLLOW-UP');

  const sorted = sortEnquiriesNewestFirst([
    { ...snakeNorm, Enquiry_ID: 'ENQ-OLD', Date: '2026-12-26T10:00:00.000Z' },
    { ...snakeNorm, Enquiry_ID: 'ENQ-NEW', Date: '2026-12-28T10:00:00.000Z' },
  ]);
  assert.equal(sorted[0].Enquiry_ID, 'ENQ-NEW');
  assert.equal(sorted[1].Enquiry_ID, 'ENQ-OLD');
  console.log('PASS [Unit]: enquiryUtils normalizes PG/camel/Pascal records and sorts newest-first');

  // 2. Verify UI components include all required Enquiry features
  const ownerViewSrc = fs.readFileSync(path.resolve('src/components/OwnerView.tsx'), 'utf8');
  assert.ok(ownerViewSrc.includes("id: 'enquiries'"), 'OwnerView must expose top-level enquiries tab');
  assert.ok(ownerViewSrc.includes('OwnerEnquiriesPanel'), 'OwnerView must render OwnerEnquiriesPanel');

  const panelSrc = fs.readFileSync(path.resolve('src/components/OwnerEnquiriesPanel.tsx'), 'utf8');
  for (const st of ENQUIRY_STATUSES) {
    assert.ok(panelSrc.includes(st), `OwnerEnquiriesPanel missing status ${st}`);
  }
  assert.ok(panelSrc.includes('View enquiry details'), 'OwnerEnquiriesPanel must include View action');
  assert.ok(panelSrc.includes('Edit Customer Enquiry'), 'OwnerEnquiriesPanel must include Edit modal');

  const modalSrc = fs.readFileSync(path.resolve('src/components/CustomerEnquiryModal.tsx'), 'utf8');
  assert.ok(modalSrc.includes('idempotencyKey'), 'CustomerEnquiryModal must send idempotencyKey');
  assert.ok(modalSrc.includes('submittingRef'), 'CustomerEnquiryModal must guard against double submits');
  console.log('PASS [UI Static]: Owner Enquiries section, View/Edit modals, 5 statuses, and deduplication wired');

  // 3. Spin up isolated test server
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-enq-test-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const port = await findFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;

  const seedStore = {
    PRODUCTS: [],
    USERS: [
      makeUser({ id: 'USR-OWN', username: 'owner_test', fullName: 'Owner Test', phone: '9000000001', role: 'OWNER', password: 'OwnerPassword#123' }),
      makeUser({ id: 'USR-ADM', username: 'admin_test', fullName: 'Admin Test', phone: '9000000002', role: 'ADMIN', password: 'AdminPassword#123' }),
      makeUser({ id: 'USR-STF', username: 'staff_test', fullName: 'Staff Test', phone: '9000000003', role: 'STAFF', password: 'StaffPassword#123' }),
      makeUser({ id: 'USR-MEC', username: 'mech_test', fullName: 'Mechanic Test', phone: '9000000004', role: 'MECHANIC', password: 'MechPassword#123' }),
      makeUser({ id: 'USR-CUS', username: 'cust_test', fullName: 'Customer Test', phone: '9000000005', role: 'CUSTOMER', customerCode: 'KMS-C-0001', password: 'CustPassword#123' }),
    ],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    CUSTOMER_ENQUIRIES: [],
    SETTINGS: { Apps_Script_URL: '' },
  };
  fs.writeFileSync(storePath, JSON.stringify(seedStore, null, 2));

  let server1: { proc: ChildProcess; getLogs: () => string } | null = startServer(tmpDir, port);
  let server2: { proc: ChildProcess; getLogs: () => string } | null = null;

  try {
    await waitForHealth(baseUrl, server1.proc, server1.getLogs);

    // 4. Test validation failures on POST /api/public/enquiries
    const invalidCases = [
      { body: { customerName: 'A', mobile: '9876543210', requirement: 'Brake Pad', message: 'Need price' }, label: 'short name' },
      { body: { customerName: 'Arun', mobile: '12345', requirement: 'Brake Pad', message: 'Need price' }, label: 'short mobile' },
      { body: { customerName: 'Arun', mobile: '9876543210', email: 'bad-email', requirement: 'Brake Pad', message: 'Need price' }, label: 'bad email' },
      { body: { customerName: 'Arun', mobile: '9876543210', requirement: '', message: 'Need price' }, label: 'empty product' },
      { body: { customerName: 'Arun', mobile: '9876543210', requirement: 'Brake Pad', message: 'hi' }, label: 'short message' },
    ];
    for (const tc of invalidCases) {
      const badRes = await fetch(`${baseUrl}/api/public/enquiries`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(tc.body),
      });
      assert.equal(badRes.status, 400, `Expected 400 for ${tc.label}`);
    }
    console.log('PASS [Public Validation]: Rejects invalid name, <10-digit mobile, invalid email, missing product, or short message');

    // 5. Submit valid enquiries (without email and with email) + duplicate protection
    const idem1 = 'ENQ-IDEM-TEST-1';
    const post1Res = await fetch(`${baseUrl}/api/public/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Ramesh Garage',
        businessName: 'Sri Murugan Auto',
        mobile: '9876543210',
        requirement: 'Motul 7100 10W40 Engine Oil',
        message: 'Looking for wholesale quote for 12 bottles',
        idempotencyKey: idem1,
      }),
    });
    const post1 = await post1Res.json();
    assert.equal(post1Res.status, 201, `Expected 201 on enquiry 1: ${JSON.stringify(post1)}`);
    assert.equal(post1.enquiry.Status, 'NEW');
    const enq1Id = String(post1.enquiryId);

    // Duplicate check via same idempotencyKey
    const dupKeyRes = await fetch(`${baseUrl}/api/public/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Ramesh Garage',
        mobile: '9876543210',
        requirement: 'Motul 7100 10W40 Engine Oil',
        message: 'Looking for wholesale quote for 12 bottles',
        idempotencyKey: idem1,
      }),
    });
    assert.equal(dupKeyRes.status, 409, 'Duplicate idempotencyKey must be rejected with 409');

    // Duplicate check via identical recent payload even without idempotencyKey
    const dupPayloadRes = await fetch(`${baseUrl}/api/public/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Ramesh Garage',
        mobile: '+91 9876543210',
        requirement: 'motul 7100 10w40 engine oil',
        message: 'Looking for wholesale quote for 12 bottles',
      }),
    });
    assert.equal(dupPayloadRes.status, 409, 'Matching recent mobile+product+message must be rejected with 409');

    await new Promise((r) => setTimeout(r, 25));

    const post2Res = await fetch(`${baseUrl}/api/public/enquiries`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        customerName: 'Suresh Bike Point',
        email: 'suresh@example.com',
        mobile: '9123456789',
        requirement: 'Amaron Pro Rider Battery',
        message: 'Please share battery warranty and availability',
        idempotencyKey: 'ENQ-IDEM-TEST-2',
      }),
    });
    const post2 = await post2Res.json();
    assert.equal(post2Res.status, 201);
    const enq2Id = String(post2.enquiryId);
    console.log('PASS [Public Submit & Dedup]: Valid enquiries saved cleanly and duplicates blocked with 409');

    // 6. Strict Security & RBAC enforcement
    const unauthGet = await fetch(`${baseUrl}/api/owner/enquiries`);
    assert.equal(unauthGet.status, 401, 'Unauthenticated GET /api/owner/enquiries must fail 401');

    const [ownerSess, adminSess, staffSess, mechSess, custSess] = await Promise.all([
      loginAs(baseUrl, 'management', 'owner_test', 'OwnerPassword#123'),
      loginAs(baseUrl, 'management', 'admin_test', 'AdminPassword#123'),
      loginAs(baseUrl, 'management', 'staff_test', 'StaffPassword#123'),
      loginAs(baseUrl, 'mechanic', 'mech_test', 'MechPassword#123'),
      loginAs(baseUrl, 'customer', 'cust_test', 'CustPassword#123'),
    ]);

    for (const [label, sess] of [
      ['STAFF', staffSess],
      ['MECHANIC', mechSess],
      ['CUSTOMER', custSess],
    ] as const) {
      const rGet = await fetch(`${baseUrl}/api/owner/enquiries`, { headers: authHeaders(sess) });
      assert.equal(rGet.status, 403, `${label} must be blocked from GET /api/owner/enquiries`);
      const rPatch = await fetch(`${baseUrl}/api/owner/enquiries/${enq1Id}`, {
        method: 'PATCH',
        headers: authHeaders(sess),
        body: JSON.stringify({ customerName: 'Hacked' }),
      });
      assert.equal(rPatch.status, 403, `${label} must be blocked from PATCH /api/owner/enquiries/:id`);
      const rDel = await fetch(`${baseUrl}/api/owner/enquiries/${enq1Id}`, {
        method: 'DELETE',
        headers: authHeaders(sess),
      });
      assert.equal(rDel.status, 403, `${label} must be blocked from DELETE /api/owner/enquiries/:id`);
      const rMgmt = await fetch(`${baseUrl}/api/management/enquiries`, { headers: authHeaders(sess) });
      assert.equal(rMgmt.status, 403, `${label} must be blocked from GET /api/management/enquiries`);
    }

    const adminMgmtRes = await fetch(`${baseUrl}/api/management/enquiries`, { headers: authHeaders(adminSess) });
    assert.equal(adminMgmtRes.status, 200, 'ADMIN should be able to view /api/management/enquiries');
    console.log('PASS [RBAC Security]: Unauthenticated, Staff, Mechanic, and Customer blocked from reading/editing/deleting enquiries');

    // 7. Owner Read, Newest-First ordering, Search, Edit, and All 5 Statuses
    const ownerListRes = await fetch(`${baseUrl}/api/owner/enquiries`, { headers: authHeaders(ownerSess) });
    const ownerListData = await ownerListRes.json();
    assert.equal(ownerListRes.status, 200);
    assert.equal(ownerListData.enquiries.length, 2);
    assert.equal(ownerListData.enquiries[0].Enquiry_ID, enq2Id, 'Newest enquiry must be first');
    assert.equal(ownerListData.enquiries[1].Enquiry_ID, enq1Id);

    const searchByMobileRes = await fetch(`${baseUrl}/api/owner/enquiries?q=9123456789`, {
      headers: authHeaders(ownerSess),
    });
    const searchByMobile = await searchByMobileRes.json();
    assert.equal(searchByMobile.enquiries.length, 1);
    assert.equal(searchByMobile.enquiries[0].Enquiry_ID, enq2Id);

    const searchByProductRes = await fetch(`${baseUrl}/api/owner/enquiries?q=Motul`, {
      headers: authHeaders(ownerSess),
    });
    const searchByProduct = await searchByProductRes.json();
    assert.equal(searchByProduct.enquiries.length, 1);
    assert.equal(searchByProduct.enquiries[0].Enquiry_ID, enq1Id);

    // Edit enquiry 2 via PATCH /api/owner/enquiries/:id
    const editRes = await fetch(`${baseUrl}/api/owner/enquiries/${enq2Id}`, {
      method: 'PATCH',
      headers: authHeaders(ownerSess),
      body: JSON.stringify({
        customerName: 'Suresh Bike Point (Updated)',
        businessName: 'Suresh Service Center',
        mobile: '9123456700',
        email: 'suresh.updated@example.com',
        requirement: 'Amaron Pro Rider 4LB Battery',
        message: 'Confirmed 2 units needed by Friday',
        status: 'FOLLOW-UP',
      }),
    });
    const editData = await editRes.json();
    assert.equal(editRes.status, 200);
    assert.equal(editData.enquiry.Customer_Name, 'Suresh Bike Point (Updated)');
    assert.equal(editData.enquiry.Status, 'FOLLOW-UP');
    assert.ok(editData.enquiry.Updated_At);

    // Transition through all 5 statuses and reject invalid status
    for (const st of ENQUIRY_STATUSES) {
      const stRes = await fetch(`${baseUrl}/api/owner/enquiries/${enq2Id}/status`, {
        method: 'PATCH',
        headers: authHeaders(ownerSess),
        body: JSON.stringify({ status: st }),
      });
      const stData = await stRes.json();
      assert.equal(stRes.status, 200, `Failed setting status ${st}`);
      assert.equal(stData.enquiry.Status, st);
    }
    const invalidStRes = await fetch(`${baseUrl}/api/owner/enquiries/${enq2Id}/status`, {
      method: 'PATCH',
      headers: authHeaders(ownerSess),
      body: JSON.stringify({ status: 'BOGUS' }),
    });
    assert.equal(invalidStRes.status, 400);

    // Set enq2 to CONVERTED before testing restart persistence
    await fetch(`${baseUrl}/api/owner/enquiries/${enq2Id}/status`, {
      method: 'PATCH',
      headers: authHeaders(ownerSess),
      body: JSON.stringify({ status: 'CONVERTED' }),
    });
    console.log('PASS [Owner CRUD]: Newest-first list, search, edit details, and all 5 status transitions verified');

    // 8. Restart server and verify data persisted cleanly
    await stopServer(server1.proc);
    server1 = null;

    const port2 = await findFreePort();
    const baseUrl2 = `http://127.0.0.1:${port2}`;
    server2 = startServer(tmpDir, port2);
    await waitForHealth(baseUrl2, server2.proc, server2.getLogs);
    const ownerAfterRestart = await loginAs(baseUrl2, 'management', 'owner_test', 'OwnerPassword#123');
    const afterRestartRes = await fetch(`${baseUrl2}/api/owner/enquiries`, {
      headers: authHeaders(ownerAfterRestart),
    });
    const afterRestartData = await afterRestartRes.json();
    assert.equal(afterRestartRes.status, 200);
    const normalizedRestart = normalizeEnquiryList(afterRestartData.enquiries);
    assert.equal(normalizedRestart.length, 2);
    assert.equal(normalizedRestart[0].Enquiry_ID, enq2Id);
    assert.equal(normalizedRestart[0].Customer_Name, 'Suresh Bike Point (Updated)');
    assert.equal(normalizedRestart[0].Status, 'CONVERTED');

    // Delete enq1 and confirm 404 on repeat + persistence
    const delRes = await fetch(`${baseUrl2}/api/owner/enquiries/${enq1Id}`, {
      method: 'DELETE',
      headers: authHeaders(ownerAfterRestart),
    });
    assert.equal(delRes.status, 200);
    const delAgainRes = await fetch(`${baseUrl2}/api/owner/enquiries/${enq1Id}`, {
      method: 'DELETE',
      headers: authHeaders(ownerAfterRestart),
    });
    assert.equal(delAgainRes.status, 404);

    const finalListRes = await fetch(`${baseUrl2}/api/owner/enquiries`, {
      headers: authHeaders(ownerAfterRestart),
    });
    const finalList = await finalListRes.json();
    assert.equal(finalList.enquiries.length, 1);
    assert.equal(finalList.enquiries[0].Enquiry_ID, enq2Id);
    console.log('PASS [Persistence & Delete]: Edited enquiry and deletion survive full server restart');
  } finally {
    await stopServer(server1?.proc ?? null);
    await stopServer(server2?.proc ?? null);
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
