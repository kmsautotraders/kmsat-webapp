import 'dotenv/config';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import {
  createEncryptedPostgresBackup,
  loadOrCreateBackupKey,
  readDecryptedBackupTables,
  verifyEncryptedPostgresBackup,
} from './erpBackupManager.ts';
import { createPool } from './src/db/index.ts';

let BASE_URL = '';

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

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForServer(timeoutMs = 25000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await wait(250);
  }
  throw new Error('Test server did not become ready in time.');
}

async function jsonReq(
  method: string,
  urlPath: string,
  token?: string,
  body?: unknown
): Promise<{ status: number; data: Record<string, any> }> {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data: Record<string, any> = {};
  try {
    data = JSON.parse(text);
  } catch {
    data = { raw: text };
  }
  return { status: res.status, data };
}

async function runIsolatedIntegrityTests() {
  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-data-integrity-'));
  const tempBackupDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-backup-test-'));
  const tempKeyFile = path.join(tempBackupDir, '.test_key');

  // Local mock Apps Script server returning configurable responses (including empty-array failure simulation)
  let mockMode: 'empty' | 'ok' = 'empty';
  let mockUrl = '';
  const mockServer = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      let payload: Record<string, any> = {};
      try {
        payload = JSON.parse(raw || '{}');
      } catch {
        payload = {};
      }
      res.setHeader('Content-Type', 'application/json');
      if (payload.action === 'authenticateOwner' || payload.action === 'login') {
        res.end(
          JSON.stringify({
            ok: true,
            success: true,
            token: 'mock-sheet-token',
            user: { userId: 'SHEET-OWN', username: 'kmsautotraders', fullName: 'Sheet Owner', role: 'OWNER' },
          })
        );
        return;
      }
      if (payload.action === 'getOwnerProducts') {
        if (mockMode === 'empty') {
          res.end(JSON.stringify({ ok: true, products: [] }));
          return;
        }
        res.end(
          JSON.stringify({
            ok: true,
            products: [
              {
                Product_ID: 'PRD-LINKED-1',
                SKU: 'SKU-LNK-1',
                Product_Name: 'Brake Pad Pro Updated Name',
                Category: 'Brakes',
                MRP: 6200,
                Retail_Price: 5400,
                Mechanic_Price: 4950,
                Purchase_Price: 4300,
                Current_Stock: 999, // Must NOT overwrite existing ERP stock when overwriteStock=false
                Minimum_Stock: 2,
                Status: 'ACTIVE',
              },
              {
                Product_ID: 'PRD-SHEET-NEW-1',
                SKU: 'SKU-SH-NEW-1',
                Product_Name: 'Bosche Horn Set',
                Category: 'Electrical',
                MRP: 850,
                Retail_Price: 720,
                Mechanic_Price: 640,
                Purchase_Price: 510,
                Current_Stock: 15,
                Minimum_Stock: 3,
                Status: 'ACTIVE',
              },
            ],
          })
        );
        return;
      }
      res.end(JSON.stringify({ ok: true, updated: 2, failed: 0 }));
    });
  });

  let mockPort = 0;
  await new Promise<void>((resolve) => {
    mockServer.listen(0, '127.0.0.1', () => {
      const addr = mockServer.address();
      if (addr && typeof addr !== 'string') {
        mockPort = addr.port;
        mockUrl = 'https://script.google.com/macros/s/AKfycbDataIntegrityMock001/exec';
      }
      resolve();
    });
  });

  const preloadFile = path.join(tempDir, 'mock-gas-fetch.mjs');
  fs.writeFileSync(
    preloadFile,
    `const origFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const urlStr = typeof input === 'string' ? input : (input instanceof URL ? input.toString() : input.url);
  if (urlStr.startsWith('https://script.google.com/macros/s/')) {
    const parsed = new URL(urlStr);
    return origFetch('http://127.0.0.1:${mockPort}' + parsed.pathname + parsed.search, init);
  }
  return origFetch(input, init);
};
`,
    'utf8'
  );

  const childEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const key of [
    'SESSION_SECRET',
    'DATABASE_URL',
    'SQL_HOST',
    'SQL_DB_NAME',
    'SQL_USER',
    'SQL_PASSWORD',
    'PGHOST',
    'PGDATABASE',
    'PGUSER',
    'PGPASSWORD',
  ]) {
    delete childEnv[key];
  }
  childEnv.PORT = String(port);
  childEnv.KMS_DATA_DIR = tempDir;
  childEnv.KMS_BACKUP_DIR = tempBackupDir;
  childEnv.KMS_BACKUP_KEY_FILE = tempKeyFile;
  childEnv.SKIP_DB_SYNC = '1';
  childEnv.DISABLE_AUTO_BACKUP_SCHEDULER = '1';
  childEnv.NODE_ENV = 'production';

  const ownerSalt = 'integrity-owner-salt';
  const staffSalt = 'integrity-staff-salt';
  const custSalt = 'integrity-cust-salt';
  const nowIso = new Date().toISOString();
  fs.writeFileSync(
    path.join(tempDir, 'kms_store.json'),
    JSON.stringify(
      {
        PRODUCTS: [
          {
            Product_ID: 'PRD-LINKED-1',
            SKU: 'SKU-LNK-1',
            Product_Name: 'Brake Pad Pro',
            Category: 'Brakes',
            MRP: 6200,
            Retail_Price: 5400,
            Mechanic_Price: 4950,
            Purchase_Price: 4300,
            Current_Stock: 10,
            Minimum_Stock: 2,
            Status: 'ACTIVE',
          },
          {
            Product_ID: 'PRD-UNLINKED-1',
            SKU: 'SKU-UNL-1',
            Product_Name: 'Spare Bolt Kit',
            Category: 'Hardware',
            MRP: 120,
            Retail_Price: 95,
            Mechanic_Price: 80,
            Purchase_Price: 55,
            Current_Stock: 25,
            Minimum_Stock: 5,
            Status: 'ACTIVE',
          },
        ],
        USERS: [
          {
            User_ID: 'USR-OWNER-INT',
            Username: 'kmsowner',
            Full_Name: 'KMS Owner',
            Phone: '9876543210',
            Role: 'OWNER',
            Password_Hash: crypto.scryptSync('owner-int-pass', ownerSalt, 64).toString('hex'),
            Salt: ownerSalt,
            Active: true,
            Created_At: nowIso,
          },
          {
            User_ID: 'USR-STAFF-INT',
            Username: 'staffint',
            Full_Name: 'Staff Member',
            Phone: '9876500001',
            Role: 'STAFF',
            Password_Hash: crypto.scryptSync('staff-int-pass', staffSalt, 64).toString('hex'),
            Salt: staffSalt,
            Active: true,
            Created_At: nowIso,
          },
          {
            User_ID: 'USR-CUST-INT',
            Username: 'custint',
            Full_Name: 'Customer One',
            Phone: '9876500002',
            Role: 'CUSTOMER',
            Customer_Code: 'CUS-9001',
            Password_Hash: crypto.scryptSync('cust-int-pass', custSalt, 64).toString('hex'),
            Salt: custSalt,
            Active: true,
            Created_At: nowIso,
          },
        ],
        PURCHASES: [],
        SALES: [],
        SALE_ITEMS: [],
        STOCK_MOVEMENTS: [],
        ORDERS: [],
        EXPENSES: [],
        CUSTOMER_ENQUIRIES: [],
        RECYCLE_BIN: [],
        BATTERY_SERIALS: [],
        BATTERY_SERIAL_AUDIT: [],
        SETTINGS: {
          businessName: 'KMS AUTO TRADERS',
          currency: 'INR',
          customerPointsPer100: 1,
          mechanicPointsPer100: 2,
          pointValueInr: 1,
          updatedAt: nowIso,
          settingsVersion: 1,
        },
      },
      null,
      2
    ),
    'utf8'
  );

  const tsxBin = path.resolve(process.cwd(), 'node_modules/.bin/tsx');
  const serverProc = spawn(tsxBin, ['--import', preloadFile, 'server.ts'], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForServer();

    const ownerLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'kmsowner',
      password: 'owner-int-pass',
    });
    assert.equal(ownerLogin.status, 200);
    const ownerToken = String(ownerLogin.data.token);

    const staffLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'staffint',
      password: 'staff-int-pass',
    });
    assert.equal(staffLogin.status, 200);
    const staffToken = String(staffLogin.data.token);

    // 1. Bulk product wipe permanently disabled
    const bulkDelete = await jsonReq('DELETE', '/api/owner/products', ownerToken);
    assert.equal(bulkDelete.status, 403);
    assert.equal(bulkDelete.data.code, 'BULK_DELETE_DISABLED');

    const prodsAfterBulkAttempt = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.equal(prodsAfterBulkAttempt.data.products.length, 2);

    // 2. Non-owner RBAC on Recycle Bin, Backups, Data Health, Payments, GST, Security Logs
    for (const ep of [
      '/api/owner/recycle-bin',
      '/api/owner/data-health',
      '/api/owner/backups',
      '/api/owner/security-logs',
      '/api/owner/payments',
      '/api/owner/gst-records',
    ]) {
      const denied = await jsonReq('GET', ep, staffToken);
      assert.equal(denied.status, 403, `Expected 403 for STAFF on ${ep}`);
    }

    // 3. Create linked Sale referencing PRD-LINKED-1 + an Expense + an Enquiry
    const saleCreate = await jsonReq('POST', '/api/owner/sales', ownerToken, {
      buyerName: 'Customer One',
      buyerPhone: '9876500002',
      buyerType: 'CUSTOMER',
      buyerUserId: 'USR-CUST-INT',
      paymentMode: 'CASH',
      manualDiscountAmount: 0,
      gstEnabled: true,
      gstRate: 18,
      idempotencyKey: `idem-int-${Date.now()}`,
      items: [{ productId: 'PRD-LINKED-1', quantity: 2, unitPrice: 5400 }],
    });
    assert.equal(saleCreate.status, 200, `Create sale failed: ${JSON.stringify(saleCreate.data)}`);
    const createdSaleId = String(saleCreate.data.sale.Sale_ID);

    // Payments & GST ledgers reflect finalized sale
    const payRes = await jsonReq('GET', '/api/owner/payments', ownerToken);
    assert.equal(payRes.status, 200);
    assert.ok(payRes.data.payments.some((p: any) => p.saleId === createdSaleId));

    const gstRes = await jsonReq('GET', '/api/owner/gst-records', ownerToken);
    assert.equal(gstRes.status, 200);
    assert.ok(gstRes.data.gstRecords.some((g: any) => g.saleId === createdSaleId));

    const expCreate = await jsonReq('POST', '/api/owner/expenses', ownerToken, {
      expenseDate: nowIso.slice(0, 10),
      category: 'MISC',
      paymentMode: 'CASH',
      amount: 450,
      vendorName: 'TNEB',
      notes: 'Power bill',
    });
    assert.ok([200, 201].includes(expCreate.status), `Expense create failed: ${JSON.stringify(expCreate.data)}`);
    const createdExpenseId = String(expCreate.data.expense.expenseId);

    const enqCreate = await jsonReq('POST', '/api/public/enquiries', undefined, {
      customerName: 'Arun Kumar',
      mobile: '9811122233',
      requirement: 'Exide Battery',
      message: 'Need quote for 12V battery',
    });
    assert.ok([200, 201].includes(enqCreate.status), `Enquiry create failed: ${JSON.stringify(enqCreate.data)}`);
    const createdEnquiryId = String(enqCreate.data.enquiry.Enquiry_ID);

    // 4. Empty Google Sheets payload aborts without wiping PG/ERP catalog
    const sheetAuth = await jsonReq('POST', '/api/owner/sheets-auth', ownerToken, {
      appsScriptUrl: mockUrl,
      username: 'kmsautotraders',
      password: 'mock-sheet-password',
    });
    assert.equal(sheetAuth.status, 200);

    const emptyImport = await jsonReq('POST', '/api/owner/sheets/import-products', ownerToken, {
      appsScriptUrl: mockUrl,
      dryRun: false,
      overwriteStock: false,
    });
    assert.equal(emptyImport.status, 400);
    assert.equal(emptyImport.data.code, 'EMPTY_SHEET_ABORTED');

    // Controlled import preserves existing stock (8 after 2 sold, NOT overwritten by sheet's 999) and adds new sheet item
    mockMode = 'ok';
    const controlledImport = await jsonReq('POST', '/api/owner/sheets/import-products', ownerToken, {
      appsScriptUrl: mockUrl,
      dryRun: false,
      overwriteStock: false,
    });
    assert.equal(controlledImport.status, 200);
    assert.equal(controlledImport.data.added, 1);

    const prodsAfterImport = await jsonReq('GET', '/api/owner/products', ownerToken);
    const linkedAfterImport = prodsAfterImport.data.products.find((p: any) => p.Product_ID === 'PRD-LINKED-1');
    assert.equal(linkedAfterImport.Current_Stock, 8, 'Existing PG/ERP stock must NOT be overwritten by Google Sheet');
    assert.ok(prodsAfterImport.data.products.some((p: any) => p.Product_ID === 'PRD-SHEET-NEW-1'));

    // 5. Soft delete linked product -> Recycle Bin -> Block permanent delete -> Restore
    const softDelLinked = await jsonReq('DELETE', '/api/owner/products/PRD-LINKED-1', ownerToken);
    assert.equal(softDelLinked.status, 200);
    assert.equal(softDelLinked.data.softDeleted, true);

    const prodsWhileSoftDeleted = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.equal(
      prodsWhileSoftDeleted.data.products.some((p: any) => p.Product_ID === 'PRD-LINKED-1'),
      false,
      'Soft-deleted product must be hidden from active catalog'
    );

    const binRes = await jsonReq('GET', '/api/owner/recycle-bin', ownerToken);
    assert.equal(binRes.status, 200);
    const binLinked = binRes.data.items.find((it: any) => it.entityType === 'PRODUCT' && it.id === 'PRD-LINKED-1');
    assert.ok(binLinked);
    assert.equal(binLinked.hasLinkedHistory, true);

    // Permanent delete without phrase -> 400
    const permNoConfirm = await jsonReq('DELETE', '/api/owner/recycle-bin/PRODUCT/PRD-LINKED-1/permanent', ownerToken, {
      confirmText: 'DELETE',
    });
    assert.equal(permNoConfirm.status, 400);

    // Permanent delete with phrase on linked product -> 409 LINKED_HISTORY_EXISTS
    const permBlocked = await jsonReq('DELETE', '/api/owner/recycle-bin/PRODUCT/PRD-LINKED-1/permanent', ownerToken, {
      confirmText: 'PERMANENTLY DELETE',
    });
    assert.equal(permBlocked.status, 409);
    assert.equal(permBlocked.data.code, 'LINKED_HISTORY_EXISTS');

    // Restore linked product
    const restoreLinked = await jsonReq('POST', '/api/owner/recycle-bin/PRODUCT/PRD-LINKED-1/restore', ownerToken);
    assert.equal(restoreLinked.status, 200);
    const prodsAfterRestore = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.ok(prodsAfterRestore.data.products.some((p: any) => p.Product_ID === 'PRD-LINKED-1' && p.Current_Stock === 8));

    // Soft delete unlinked product -> Permanent delete succeeds
    const softDelUnlinked = await jsonReq('DELETE', '/api/owner/products/PRD-UNLINKED-1', ownerToken);
    assert.equal(softDelUnlinked.status, 200);
    const permUnlinked = await jsonReq('DELETE', '/api/owner/recycle-bin/PRODUCT/PRD-UNLINKED-1/permanent', ownerToken, {
      confirmText: 'PERMANENTLY DELETE',
    });
    assert.equal(permUnlinked.status, 200);
    assert.equal(permUnlinked.data.permanentlyDeleted, true);

    // 6. Soft delete & Restore Expense and Enquiry + Block OWNER delete
    assert.equal((await jsonReq('DELETE', `/api/owner/expenses/${createdExpenseId}`, ownerToken)).status, 200);
    assert.equal((await jsonReq('DELETE', `/api/owner/enquiries/${createdEnquiryId}`, ownerToken)).status, 200);
    assert.equal((await jsonReq('POST', `/api/owner/recycle-bin/EXPENSE/${createdExpenseId}/restore`, ownerToken)).status, 200);
    assert.equal((await jsonReq('POST', `/api/owner/recycle-bin/ENQUIRY/${createdEnquiryId}/restore`, ownerToken)).status, 200);

    const ownerDeleteAttempt = await jsonReq('DELETE', '/api/owner/users/USR-OWNER-INT', ownerToken);
    assert.ok([400, 403].includes(ownerDeleteAttempt.status), `Expected 400 or 403 deleting OWNER, got ${ownerDeleteAttempt.status}`);

    // 7. Data Health & Security Audit Trail verification
    const healthRes = await jsonReq('GET', '/api/owner/data-health', ownerToken);
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.data.unexpectedDeletionAttempts >= 2);

    // Test DELETE /api/owner/search-leads records audit event safely
    const clearLeadsRes = await jsonReq('DELETE', '/api/owner/search-leads', ownerToken);
    assert.equal(clearLeadsRes.status, 200);
    assert.equal(clearLeadsRes.data.ok, true);

    const logsRes = await jsonReq('GET', '/api/owner/security-logs', ownerToken);
    assert.equal(logsRes.status, 200);
    assert.ok(logsRes.data.logs.length > 0);

    // Test selective backup recovery for ALL 6 entity types (PRODUCT, SALE + SALE_ITEMS, PURCHASE, EXPENSE, ENQUIRY, ORDER)
    const manualDir = path.join(tempBackupDir, 'manual');
    fs.mkdirSync(manualDir, { recursive: true });
    const recBackupId = 'pg-backup-20261229010000-rec111';
    const backupKey = loadOrCreateBackupKey(tempKeyFile);
    const iv = crypto.randomBytes(12);
    const plaintextDump = Buffer.from(
      JSON.stringify({
        format: 'kms-erp-pg-dump-json-v1',
        backupId: recBackupId,
        backupTier: 'MANUAL',
        createdAt: new Date().toISOString(),
        databaseName: 'isolated_test_db',
        tables: {
          products: [
            {
              product_id: 'PRD-REC-1',
              product_name: 'Recovered Battery Terminal',
              sku: 'REC-TERM-01',
              category: 'Electricals',
              brand: 'KMS',
              mrp: '450',
              retail_price: '380',
              mechanic_price: '340',
              purchase_price: '250',
              current_stock: 12,
              minimum_stock: 4,
              status: 'ACTIVE',
              image_url: '',
              is_deleted: false,
            },
          ],
          sales: [
            {
              sale_id: 'SAL-REC-1',
              invoice_number: 'INV-REC-901',
              date: '2026-12-28',
              buyer_type: 'CUSTOMER',
              customer_name: 'Recovered Buyer',
              buyer_user_id: '',
              customer_phone: '9876543210',
              payment_mode: 'CASH',
              is_gst_invoice: true,
              gst_amount: '54',
              subtotal_amount: '300',
              total_amount: '354',
              status: 'FINALIZED',
              points_earned: '3',
              created_by: 'owner',
              is_deleted: false,
            },
          ],
          sale_items: [
            {
              sale_item_id: 'SIT-REC-1',
              sale_id: 'SAL-REC-1',
              product_id: 'PRD-REC-1',
              product_name: 'Recovered Battery Terminal',
              sku: 'REC-TERM-01',
              quantity: 1,
              unit_price: '300',
              line_total: '300',
              is_deleted: false,
            },
          ],
          purchases: [
            {
              purchase_id: 'PUR-REC-1',
              date: '2026-12-27',
              supplier: 'Recovered Vendor',
              invoice_no: 'PINV-REC-1',
              product_id: 'PRD-REC-1',
              product_name: 'Recovered Battery Terminal',
              sku: 'REC-TERM-01',
              quantity: 5,
              purchase_price: '250',
              total_amount: '1250',
              notes: 'Recovered from backup',
              created_by: 'owner',
              is_deleted: false,
            },
          ],
          expenses: [
            {
              expense_id: 'EXP-REC-1',
              idempotency_key: 'exp-rec-1',
              expense_date: '2026-12-28',
              category: 'UTILITY',
              payment_mode: 'UPI',
              amount: '600',
              vendor_name: 'TNEB',
              reference_no: 'EB-01',
              notes: 'Recovered power bill',
              status: 'RECORDED',
              created_by: 'owner',
              created_at: new Date().toISOString(),
              is_deleted: false,
            },
          ],
          customer_enquiries: [
            {
              enquiry_id: 'ENQ-REC-1',
              customer_name: 'Recovered Lead',
              business_name: '',
              email: 'lead@example.com',
              mobile: '9123456780',
              requirement: 'Amaron 45Ah',
              message: 'Please share price',
              status: 'NEW',
              date: new Date().toISOString(),
              is_deleted: false,
            },
          ],
          orders: [
            {
              order_id: 'ORD-REC-1',
              order_no: 'KMS-ORD-REC-1',
              date: new Date().toISOString(),
              source_role: 'CUSTOMER',
              customer_name: 'Recovered Order Customer',
              contact_phone: '9988776655',
              buyer_user_id: '',
              status: 'PENDING',
              total_quantity: 2,
              subtotal_amount: '760',
              gst_amount: '0',
              gst_enabled: false,
              total_amount: '760',
              notes: 'Recovered order',
              items: [{ Product_ID: 'PRD-REC-1', Product_Name: 'Recovered Battery Terminal', SKU: 'REC-TERM-01', Quantity: 2, Unit_Price: 380, Line_Total: 760 }],
              is_deleted: false,
            },
          ],
        },
      }),
      'utf8'
    );
    const cipher = crypto.createCipheriv('aes-256-gcm', backupKey, iv);
    const ciphertext = Buffer.concat([cipher.update(plaintextDump), cipher.final()]);
    const tag = cipher.getAuthTag();
    const recManifestBase = {
      backupId: recBackupId,
      backupTier: 'MANUAL' as const,
      createdAt: new Date().toISOString(),
      databaseName: 'isolated_test_db',
      encryptionAlgorithm: 'aes-256-gcm' as const,
      tableCount: 7,
      totalRows: 7,
      tables: [],
      plaintextByteSize: plaintextDump.length,
    };
    const recEnvelopeBytes = Buffer.from(
      JSON.stringify({
        format: 'kms-erp-pg-backup-v1',
        alg: 'aes-256-gcm',
        iv: iv.toString('base64url'),
        tag: tag.toString('base64url'),
        ciphertext: ciphertext.toString('base64url'),
        manifest: recManifestBase,
      }),
      'utf8'
    );
    const recSha = crypto.createHash('sha256').update(recEnvelopeBytes).digest('hex');
    const recEncPath = path.join(manualDir, `${recBackupId}.enc.json`);
    fs.writeFileSync(recEncPath, recEnvelopeBytes);
    fs.writeFileSync(
      path.join(manualDir, `${recBackupId}.manifest.json`),
      JSON.stringify({
        ...recManifestBase,
        encryptedByteSize: recEnvelopeBytes.length,
        encryptedSha256: recSha,
        primaryPath: recEncPath,
        verifiedOk: true,
      })
    );

    const cmpRes = await jsonReq('POST', '/api/owner/backups/compare-recovery', ownerToken, { backupId: recBackupId });
    assert.equal(cmpRes.status, 200);
    assert.equal(cmpRes.data.ok, true);
    assert.ok(cmpRes.data.missingCount >= 6, `Expected >= 6 missing records, got ${cmpRes.data.missingCount}`);
    const missingTypes = new Set((cmpRes.data.missingRecords || []).map((r: any) => r.entityType));
    for (const et of ['PRODUCT', 'SALE', 'PURCHASE', 'EXPENSE', 'ENQUIRY', 'ORDER']) {
      assert.ok(missingTypes.has(et), `Expected ${et} in compare-recovery missingRecords`);
    }

    const recRes = await jsonReq('POST', '/api/owner/backups/recover-records', ownerToken, {
      backupId: recBackupId,
      records: [
        { entityType: 'PRODUCT', id: 'PRD-REC-1' },
        { entityType: 'SALE', id: 'SAL-REC-1' },
        { entityType: 'PURCHASE', id: 'PUR-REC-1' },
        { entityType: 'EXPENSE', id: 'EXP-REC-1' },
        { entityType: 'ENQUIRY', id: 'ENQ-REC-1' },
        { entityType: 'ORDER', id: 'ORD-REC-1' },
      ],
    });
    assert.equal(recRes.status, 200);
    assert.equal(recRes.data.ok, true);
    assert.equal(recRes.data.recoveredCount, 6);

    const salesAfterRec = await jsonReq('GET', '/api/owner/sales', ownerToken);
    assert.ok((salesAfterRec.data.sales || []).some((s: any) => s.Sale_ID === 'SAL-REC-1' && s.Invoice_No === 'INV-REC-901'));
    assert.ok((salesAfterRec.data.saleItems || []).some((it: any) => it.Sale_ID === 'SAL-REC-1' && it.Product_ID === 'PRD-REC-1'));
    const purAfterRec = await jsonReq('GET', '/api/owner/purchases', ownerToken);
    assert.ok((purAfterRec.data.purchases || []).some((p: any) => p.Purchase_ID === 'PUR-REC-1'));
    const ordAfterRec = await jsonReq('GET', '/api/owner/orders', ownerToken);
    assert.ok((ordAfterRec.data.orders || []).some((o: any) => o.Order_ID === 'ORD-REC-1' && o.Order_No === 'KMS-ORD-REC-1'));
    const enqAfterRec = await jsonReq('GET', '/api/owner/enquiries', ownerToken);
    assert.ok((enqAfterRec.data.enquiries || []).some((e: any) => e.Enquiry_ID === 'ENQ-REC-1'));
    console.log('[dataIntegrity.test] Isolated API, RBAC, Soft Delete, Recycle Bin, 6-entity Selective Recovery & Sheets protection tests PASSED');
  } finally {
    serverProc.kill('SIGTERM');
    mockServer.close();
    fs.rmSync(tempDir, { recursive: true, force: true });
    fs.rmSync(tempBackupDir, { recursive: true, force: true });
  }
}

async function runLivePostgresProtectionTests() {
  if (!process.env.SQL_HOST || !process.env.SQL_DB_NAME || !process.env.SQL_USER) {
    console.log('[dataIntegrity.test] Skipping live PostgreSQL tests (no SQL env vars set)');
    return;
  }

  const pool = createPool();
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-live-backup-test-'));
  const keyFile = path.resolve(process.env.KMS_BACKUP_KEY_FILE || '/app/backups/.kms_backup_key');
  const dbName = String(process.env.SQL_DB_NAME || 'cloud_sql_development_database');

  try {
    // 1. Verify existing production records preserved
    const prodCountRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM products WHERE is_deleted = false;`);
    const saleCountRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM sales WHERE is_deleted = false;`);
    const userCountRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM users WHERE is_deleted = false;`);
    const orderCountRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM orders WHERE is_deleted = false;`);
    const payCountRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM payments WHERE is_deleted = false;`);

    const liveCounts = {
      products: Number(prodCountRes.rows[0]?.cnt || 0),
      sales: Number(saleCountRes.rows[0]?.cnt || 0),
      users: Number(userCountRes.rows[0]?.cnt || 0),
      orders: Number(orderCountRes.rows[0]?.cnt || 0),
      payments: Number(payCountRes.rows[0]?.cnt || 0),
    };
    assert.ok(liveCounts.products >= 453, `Expected >= 453 products, got ${liveCounts.products}`);
    assert.ok(liveCounts.sales >= 1, `Expected >= 1 finalized sale, got ${liveCounts.sales}`);
    assert.ok(liveCounts.users >= 6, `Expected >= 6 users, got ${liveCounts.users}`);
    assert.ok(liveCounts.orders >= 2, `Expected >= 2 orders, got ${liveCounts.orders}`);
    assert.ok(liveCounts.payments >= 1, `Expected >= 1 payment ledger row, got ${liveCounts.payments}`);

    // 2. Verify ON DELETE RESTRICT blocks physical deletion of a product referenced in sale_items (inside rolled-back transaction)
    const refRes = await pool.query<{ product_id: string }>(`SELECT product_id FROM sale_items LIMIT 1;`);
    const referencedProductId = refRes.rows[0]?.product_id || '';
    assert.ok(referencedProductId, 'Expected at least 1 referenced product_id in sale_items');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      let blockedCode = '';
      try {
        await client.query(`DELETE FROM products WHERE product_id = $1;`, [referencedProductId]);
      } catch (err: any) {
        blockedCode = String(err?.code || '');
      }
      assert.ok(
        ['23001', '23503'].includes(blockedCode),
        `Expected PostgreSQL ON DELETE RESTRICT (23001/23503) FK block on referenced product, got ${blockedCode}`
      );
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }

    // 3. Create encrypted AES-256-GCM backup, verify it passes, and test SHA-256 tamper rejection
    const manifest = await createEncryptedPostgresBackup({
      pool,
      primaryDir: tempDir,
      keyFilePath: keyFile,
      databaseName: dbName,
      backupTier: 'MANUAL',
    });
    const report = await verifyEncryptedPostgresBackup({
      backupFilePath: manifest.primaryPath,
      expectedSha256: manifest.encryptedSha256,
      keyFilePath: keyFile,
      pool,
    });
    assert.equal(report.ok, true, `Backup verification failed: ${report.errors.join(', ')}`);
    assert.equal(report.checksumVerified, true);
    assert.equal(report.decryptionVerified, true);
    assert.equal(report.transactionRoundTripPassed, true);
    assert.ok(report.keyCounts.products >= 453);

    // Tamper test
    const tamperedPath = path.join(tempDir, 'tampered.enc.json');
    const raw = JSON.parse(fs.readFileSync(manifest.primaryPath, 'utf8'));
    raw.ciphertext = raw.ciphertext.slice(0, -4) + 'AAAA';
    fs.writeFileSync(tamperedPath, JSON.stringify(raw), 'utf8');
    const tamperedReport = await verifyEncryptedPostgresBackup({
      backupFilePath: tamperedPath,
      expectedSha256: manifest.encryptedSha256,
      keyFilePath: keyFile,
      pool,
    });
    assert.equal(tamperedReport.ok, false);
    assert.equal(tamperedReport.checksumVerified, false);

    // Decrypted read check (for point-in-time recovery)
    const decrypted = readDecryptedBackupTables({
      backupFilePath: manifest.primaryPath,
      expectedSha256: manifest.encryptedSha256,
      keyFilePath: keyFile,
    });
    assert.ok((decrypted.tables.products || []).length >= 453);
    console.log('[dataIntegrity.test] Live PostgreSQL FK RESTRICT, data preservation, AES-256-GCM backup & tamper tests PASSED', liveCounts);
  } finally {
    await pool.end().catch(() => undefined);
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

async function main() {
  await runIsolatedIntegrityTests();
  await runLivePostgresProtectionTests();
}

main().catch((err) => {
  console.error('[dataIntegrity.test] FAILED:', err);
  process.exit(1);
});
