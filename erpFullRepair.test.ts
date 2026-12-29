import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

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

function hasForbiddenCostKey(obj: unknown): boolean {
  if (!obj || typeof obj !== 'object') return false;
  if (Array.isArray(obj)) return obj.some(hasForbiddenCostKey);
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (/purchase_?price|owner_?profit|cogs/i.test(k)) return true;
    if (hasForbiddenCostKey(v)) return true;
  }
  return false;
}

async function main() {
  const port = await getFreePort();
  BASE_URL = `http://127.0.0.1:${port}`;
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-erp-repair-'));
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
  childEnv.SKIP_DB_SYNC = '1';
  childEnv.NODE_ENV = 'production';

  const ownerSalt = 'erp-repair-owner-salt';
  const nowIso = new Date().toISOString();
  fs.writeFileSync(
    path.join(tempDir, 'kms_store.json'),
    JSON.stringify(
      {
        PRODUCTS: [],
        USERS: [
          {
            User_ID: 'USR-OWNER-TEST',
            Username: 'kmsowner',
            Full_Name: 'Test Owner',
            Phone: '9876543210',
            Role: 'OWNER',
            Password_Hash: crypto.scryptSync('owner-erp-test', ownerSalt, 64).toString('hex'),
            Salt: ownerSalt,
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
  const serverProc = spawn(tsxBin, ['server.ts'], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuf = '';
  serverProc.stderr.on('data', (chunk) => {
    stderrBuf += String(chunk);
  });

  try {
    await waitForServer();

    // 1. Login as seeded isolated Owner
    const ownerLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'kmsowner',
      password: 'owner-erp-test',
      expectedRole: 'OWNER',
    });
    if (ownerLogin.status !== 200 || !ownerLogin.data.token) {
      throw new Error(`Owner login failed (${ownerLogin.status}): ${JSON.stringify(ownerLogin.data)}`);
    }
    const ownerToken = String(ownerLogin.data.token);

    // 2. Products CRUD + MRP Preservation
    const prod1Res = await jsonReq('POST', '/api/owner/products', ownerToken, {
      Product_Name: 'Test Brake Pad Front',
      SKU: 'TST-BP-01',
      Category: 'Brakes',
      Brand: 'KMS',
      MRP: 300,
      Purchase_Price: 150,
      Retail_Price: 250,
      Mechanic_Price: 210,
      Current_Stock: 10,
      Minimum_Stock: 2,
      Status: 'ACTIVE',
    });
    assert.equal(prod1Res.status, 200, `Add prod1 failed: ${JSON.stringify(prod1Res.data)}`);
    const prod1Id = String(prod1Res.data.product.Product_ID);

    const prod2Res = await jsonReq('POST', '/api/owner/products', ownerToken, {
      Product_Name: 'Test Clutch Cable',
      SKU: 'TST-CC-02',
      Category: 'Cables',
      Brand: 'KMS',
      MRP: 200,
      Purchase_Price: 90,
      Retail_Price: 160,
      Mechanic_Price: 130,
      Current_Stock: 5,
      Minimum_Stock: 1,
      Status: 'ACTIVE',
    });
    assert.equal(prod2Res.status, 200);
    const prod2Id = String(prod2Res.data.product.Product_ID);

    const prodEdit = await jsonReq('PUT', `/api/owner/products/${prod1Id}`, ownerToken, {
      Product_Name: 'Test Brake Pad Front Pro',
      MRP: 300,
      Purchase_Price: 150,
      Retail_Price: 260,
      Mechanic_Price: 215,
      Current_Stock: 10,
      Minimum_Stock: 3,
      Status: 'ACTIVE',
    });
    assert.equal(prodEdit.status, 200);
    assert.equal(prodEdit.data.product.Product_ID, prod1Id);
    assert.equal(prodEdit.data.product.MRP, 300);
    console.log('PASS: Products add/edit/MRP preservation');

    // 3. Purchases CRUD + GST + Stock Adjustment
    const purAdd = await jsonReq('POST', '/api/owner/purchases', ownerToken, {
      productId: prod1Id,
      quantity: 4,
      purchasePrice: 150,
      gstRate: 18,
      supplierName: 'Alpha Distributors',
      invoiceNo: 'SUP-101',
      purchaseDate: '2026-12-20',
      notes: 'Initial batch',
    });
    assert.equal(purAdd.status, 200, `Add purchase failed: ${JSON.stringify(purAdd.data)}`);
    const purId = String(purAdd.data.purchase.Purchase_ID);
    assert.equal(purAdd.data.currentStock, 14);
    assert.equal(purAdd.data.purchase.Gst_Amount, 108);
    assert.equal(purAdd.data.purchase.Total_Amount, 708);

    const purView = await jsonReq('GET', `/api/owner/purchases/${purId}`, ownerToken);
    assert.equal(purView.status, 200);
    assert.equal(purView.data.purchase.Invoice_No, 'SUP-101');

    const purEdit = await jsonReq('PUT', `/api/owner/purchases/${purId}`, ownerToken, {
      productId: prod1Id,
      quantity: 6,
      purchasePrice: 160,
      gstRate: 12,
      supplierName: 'Beta Motors Supply',
      invoiceNo: 'SUP-101-REV',
      purchaseDate: '2026-12-21',
      notes: 'Revised quantity and GST',
    });
    assert.equal(purEdit.status, 200, `Edit purchase failed: ${JSON.stringify(purEdit.data)}`);
    assert.equal(purEdit.data.currentStock, 16);
    assert.equal(purEdit.data.purchase.Taxable_Amount, 960);
    assert.equal(purEdit.data.purchase.Gst_Amount, 115.2);
    assert.equal(purEdit.data.purchase.Total_Amount, 1075.2);

    const purDel = await jsonReq('DELETE', `/api/owner/purchases/${purId}`, ownerToken);
    assert.equal(purDel.status, 200);
    const prodsAfterPurDel = await jsonReq('GET', '/api/owner/products', ownerToken);
    const p1After = prodsAfterPurDel.data.products.find((p: any) => p.Product_ID === prod1Id);
    assert.equal(p1After.Current_Stock, 10, 'Deleting edited purchase must restore exact stock to 10');
    console.log('PASS: Purchases add/view/edit/GST/stock-delta/delete');

    // 4. Sales CRUD + Idempotency + Edit (add/remove items, GST, discount, rollback on insufficient stock)
    const saleCreate = await jsonReq('POST', '/api/owner/sales', ownerToken, {
      buyerType: 'CUSTOMER',
      buyerName: 'Ravi Kumar',
      buyerPhone: '9876501111',
      paymentMode: 'CASH',
      invoiceNo: 'KMS-TEST-001',
      manualDiscountAmount: 20,
      gstEnabled: true,
      gstRate: 18,
      idempotencyKey: 'idem-sale-test-001',
      items: [{ productId: prod1Id, quantity: 2, unitPrice: 260 }],
    });
    assert.equal(saleCreate.status, 200, `Create sale failed: ${JSON.stringify(saleCreate.data)}`);
    const saleId = String(saleCreate.data.sale.Sale_ID);
    assert.equal(saleCreate.data.sale.Taxable_Amount, 500);
    assert.equal(saleCreate.data.sale.Gst_Amount, 90);
    assert.equal(saleCreate.data.sale.Total_Amount, 590);

    // Duplicate idempotency key must be blocked with 409
    const dupSale = await jsonReq('POST', '/api/owner/sales', ownerToken, {
      buyerType: 'CUSTOMER',
      buyerName: 'Ravi Kumar',
      paymentMode: 'CASH',
      idempotencyKey: 'idem-sale-test-001',
      items: [{ productId: prod1Id, quantity: 1, unitPrice: 260 }],
    });
    assert.equal(dupSale.status, 409, 'Duplicate invoice idempotency key must be rejected');

    // View full invoice
    const saleView = await jsonReq('GET', `/api/owner/sales/${saleId}`, ownerToken);
    assert.equal(saleView.status, 200);
    assert.equal(saleView.data.items.length, 1);

    // Edit invoice: add prod2, increase prod1 to 3, change discount/GST/payment mode to CREDIT PAID
    const saleEdit = await jsonReq('PUT', `/api/owner/sales/${saleId}`, ownerToken, {
      buyerType: 'CUSTOMER',
      buyerName: 'Ravi Kumar Updated',
      buyerPhone: '9876501111',
      paymentMode: 'CREDIT',
      creditStatus: 'PAID',
      manualDiscountAmount: 40,
      gstEnabled: true,
      gstRate: 18,
      items: [
        { productId: prod1Id, quantity: 3, unitPrice: 260 },
        { productId: prod2Id, quantity: 2, unitPrice: 160 },
      ],
    });
    assert.equal(saleEdit.status, 200, `Edit sale failed: ${JSON.stringify(saleEdit.data)}`);
    assert.equal(saleEdit.data.sale.Sale_ID, saleId);
    assert.equal(saleEdit.data.sale.Invoice_No, 'KMS-TEST-001');
    assert.equal(saleEdit.data.sale.Gross_Amount, 1100);
    assert.equal(saleEdit.data.sale.Taxable_Amount, 1060);
    assert.equal(saleEdit.data.sale.Gst_Amount, 190.8);
    assert.equal(saleEdit.data.sale.Total_Amount, 1250.8);
    assert.equal(saleEdit.data.sale.Credit_Status, 'PAID');

    // Verify stock deducted properly (prod1: 10-3=7, prod2: 5-2=3)
    const prodsAfterEdit = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.equal(prodsAfterEdit.data.products.find((p: any) => p.Product_ID === prod1Id).Current_Stock, 7);
    assert.equal(prodsAfterEdit.data.products.find((p: any) => p.Product_ID === prod2Id).Current_Stock, 3);

    // Failing edit (excess qty) must rollback atomically and preserve stock & original invoice
    const badEdit = await jsonReq('PUT', `/api/owner/sales/${saleId}`, ownerToken, {
      items: [{ productId: prod1Id, quantity: 99, unitPrice: 260 }],
    });
    assert.equal(badEdit.status, 400);
    const prodsAfterBad = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.equal(prodsAfterBad.data.products.find((p: any) => p.Product_ID === prod1Id).Current_Stock, 7);
    const saleCheck = await jsonReq('GET', `/api/owner/sales/${saleId}`, ownerToken);
    assert.equal(saleCheck.data.items.length, 2);

    // Delete invoice restores exact stock (prod1: 10, prod2: 5)
    const saleDel = await jsonReq('DELETE', `/api/owner/sales/${saleId}`, ownerToken);
    assert.equal(saleDel.status, 200);
    const prodsAfterSaleDel = await jsonReq('GET', '/api/owner/products', ownerToken);
    assert.equal(prodsAfterSaleDel.data.products.find((p: any) => p.Product_ID === prod1Id).Current_Stock, 10);
    assert.equal(prodsAfterSaleDel.data.products.find((p: any) => p.Product_ID === prod2Id).Current_Stock, 5);
    console.log('PASS: Sales create/idempotency/view/edit/rollback/delete/stock-reversal');

    // 5. Expenses CRUD + Day Book / P&L Recalculation
    const expAdd = await jsonReq('POST', '/api/owner/expenses', ownerToken, {
      category: 'RENT',
      paymentMode: 'CASH',
      amount: 5000,
      expenseDate: '2026-12-22',
      vendorName: 'Shop Landlord',
      referenceNo: 'RENT-DEC',
      notes: 'December rent',
    });
    assert.equal(expAdd.status, 201);
    const expId = String(expAdd.data.expense.expenseId);

    const acc1 = await jsonReq('GET', '/api/owner/accounting', ownerToken);
    assert.equal(acc1.data.profitAndLoss.totalOperatingExpenses, 5000);

    const expEdit = await jsonReq('PUT', `/api/owner/expenses/${expId}`, ownerToken, {
      category: 'ELECTRICITY',
      paymentMode: 'UPI',
      amount: 3200,
      expenseDate: '2026-12-23',
      vendorName: 'TNEB',
      referenceNo: 'EB-900',
      notes: 'Updated electricity bill',
    });
    assert.equal(expEdit.status, 200);
    assert.equal(expEdit.data.expense.amount, 3200);
    assert.equal(expEdit.data.expense.category, 'ELECTRICITY');

    const acc2 = await jsonReq('GET', '/api/owner/accounting', ownerToken);
    assert.equal(acc2.data.profitAndLoss.totalOperatingExpenses, 3200);
    assert.ok(acc2.data.dayBook.some((e: any) => e.id === expId && e.debitAmount === 3200));

    const expVoid = await jsonReq('POST', `/api/owner/expenses/${expId}/void`, ownerToken, {
      reason: 'Duplicate entry',
    });
    assert.equal(expVoid.status, 200);
    const acc3 = await jsonReq('GET', '/api/owner/accounting', ownerToken);
    assert.equal(acc3.data.profitAndLoss.totalOperatingExpenses, 0);

    const expDel = await jsonReq('DELETE', `/api/owner/expenses/${expId}`, ownerToken);
    assert.equal(expDel.status, 200);
    const expList = await jsonReq('GET', '/api/owner/expenses', ownerToken);
    assert.equal(expList.data.expenses.length, 0);
    console.log('PASS: Expenses add/edit/void/delete + Day Book & P&L recalculation');

    // 6. Customer Management (create, edit, duplicate phone guard, preserve code)
    const cust1 = await jsonReq('POST', '/api/owner/users', ownerToken, {
      role: 'CUSTOMER',
      fullName: 'Anitha M',
      phone: '9876543210',
      password: 'pass1234',
    });
    assert.equal(cust1.status, 200);
    const cust1Id = String(cust1.data.user.User_ID);
    const cust1Code = String(cust1.data.user.Customer_Code);

    const cust2 = await jsonReq('POST', '/api/owner/users', ownerToken, {
      role: 'CUSTOMER',
      fullName: 'Vijay K',
      phone: '9876543211',
      password: 'pass1234',
    });
    assert.equal(cust2.status, 200);

    const custEdit = await jsonReq('PATCH', `/api/owner/customers/${cust1Id}`, ownerToken, {
      fullName: 'Anitha Mani',
      email: 'anitha@example.com',
      address: '12 Main Road',
      vehicleModel: 'Honda Activa 6G',
    });
    assert.equal(custEdit.status, 200);
    assert.equal(custEdit.data.customer.Customer_Code, cust1Code);
    assert.equal(custEdit.data.customer.Full_Name, 'Anitha Mani');

    const custDupPhone = await jsonReq('PATCH', `/api/owner/customers/${cust1Id}`, ownerToken, {
      phone: '9876543211',
    });
    assert.equal(custDupPhone.status, 409, 'Duplicate phone on customer edit must return 409');
    console.log('PASS: Customer profile edit + code preservation + duplicate phone guard');

    // 7. Mechanic Management (create, sale, edit, password reset, history with NO Purchase Price/profit leak)
    const mech = await jsonReq('POST', '/api/owner/users', ownerToken, {
      role: 'MECHANIC',
      username: 'murugan_mech',
      fullName: 'Murugan Garage',
      phone: '9876502222',
      password: 'oldpass1',
    });
    assert.equal(mech.status, 200);
    const mechId = String(mech.data.user.User_ID);

    const mechSale = await jsonReq('POST', '/api/owner/sales', ownerToken, {
      buyerType: 'MECHANIC',
      buyerUserId: mechId,
      buyerName: 'Murugan Garage',
      paymentMode: 'CASH',
      items: [{ productId: prod1Id, quantity: 1, unitPrice: 215 }],
    });
    assert.equal(mechSale.status, 200);

    const mechEdit = await jsonReq('PATCH', `/api/owner/users/${mechId}`, ownerToken, {
      fullName: 'Murugan Auto Works',
      phone: '9876503333',
      password: 'newpass2',
      active: true,
    });
    assert.equal(mechEdit.status, 200);
    assert.equal(mechEdit.data.passwordReset, true);
    assert.equal(mechEdit.data.user.Full_Name, 'Murugan Auto Works');

    const oldMechLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'murugan_mech',
      password: 'oldpass1',
    });
    assert.equal(oldMechLogin.status, 401);
    const newMechLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'murugan_mech',
      password: 'newpass2',
    });
    assert.equal(newMechLogin.status, 200);

    const mechHistory = await jsonReq('GET', `/api/owner/users/${mechId}/history`, ownerToken);
    assert.equal(mechHistory.status, 200);
    assert.equal(mechHistory.data.invoices.length, 1);
    assert.equal(hasForbiddenCostKey(mechHistory.data), false, 'Mechanic history must never expose Purchase_Price or profit');
    console.log('PASS: Mechanic edit/reset-password/history without cost/profit leak');

    // 8. Staff Management + RBAC Enforcement
    const staff = await jsonReq('POST', '/api/owner/staff', ownerToken, {
      fullName: 'Karthik Sales',
      username: 'karthik_st',
      phone: '9876504444',
      password: 'staffpass1',
      designation: 'Sales Executive',
    });
    assert.equal(staff.status, 201, `Create staff failed: ${JSON.stringify(staff.data)}`);
    assert.match(String(staff.data.staff.Staff_Code), /^KMS-ST-\d{3}$/);

    const staffLogin = await jsonReq('POST', '/api/auth/login', undefined, {
      username: 'karthik_st',
      password: 'staffpass1',
    });
    assert.equal(staffLogin.status, 200);
    const staffToken = String(staffLogin.data.token);

    for (const [method, p] of [
      ['GET', '/api/owner/purchases'],
      ['GET', '/api/owner/expenses'],
      ['GET', '/api/owner/accounting'],
      ['PUT', `/api/owner/sales/${mechSale.data.sale.Sale_ID}`],
    ] as const) {
      const denied = await jsonReq(method, p, staffToken, method === 'PUT' ? { items: [] } : undefined);
      assert.equal(denied.status, 403, `Staff must be blocked from ${method} ${p}`);
    }
    console.log('PASS: Staff auto-ID generation (KMS-ST-001) + strict RBAC isolation');

    // 9. Disk persistence verification
    const rawStore = JSON.parse(fs.readFileSync(path.join(tempDir, 'kms_store.json'), 'utf8'));
    assert.equal(rawStore.EXPENSES.length, 0);
    assert.ok(rawStore.USERS.some((u: any) => u.User_ID === cust1Id && u.Full_Name === 'Anitha Mani'));
    assert.ok(rawStore.USERS.some((u: any) => u.User_ID === mechId && u.Full_Name === 'Murugan Auto Works'));
    console.log('PASS: Permanent disk persistence verified');
    console.log('ALL ERP FULL REPAIR TESTS PASSED!');
  } finally {
    serverProc.kill('SIGTERM');
    await wait(300);
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore cleanup error
    }
    if (stderrBuf.trim()) {
      // Print only unexpected critical errors
      if (/ReferenceError|SyntaxError|TypeError/.test(stderrBuf)) {
        console.error('Server stderr:', stderrBuf);
      }
    }
  }
}

main().catch((err) => {
  console.error('TEST FAILED:', err);
  process.exit(1);
});
