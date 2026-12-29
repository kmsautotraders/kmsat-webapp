import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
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

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

const FORBIDDEN_PUBLIC_FIELDS = [
  'mrp',
  'MRP',
  'retailPrice',
  'Retail_Price',
  'mechanicPrice',
  'Mechanic_Price',
  'purchasePrice',
  'Purchase_Price',
  'productId',
  'Product_ID',
  'sku',
  'SKU',
  'currentStock',
  'Current_Stock',
  'offerPrice',
  'originalMrp',
  'discountText',
];

async function run() {
  // 1. UI Static Checks: No pricing/stock leakage in PublicSpecialOffers + complete Owner controls
  const pubOffersSrc = fs.readFileSync(path.resolve('src/components/PublicSpecialOffers.tsx'), 'utf8');
  assert(pubOffersSrc.includes('kms_auto_logo_1796019998166.jpg'), 'PublicSpecialOffers must display KMS Auto Traders logo');
  assert(pubOffersSrc.includes('specialOffersHeading'), 'PublicSpecialOffers must render Special Offers heading');
  assert(pubOffersSrc.includes('specialOffersSub'), 'PublicSpecialOffers must render subtitle');
  assert(pubOffersSrc.includes('Request a Call Back'), 'PublicSpecialOffers must display Request a Call Back CTA');
  assert(pubOffersSrc.includes('Thank you! KMS Auto Traders will contact you shortly.'), 'PublicSpecialOffers must contain confirmation fallback');
  assert(
    !/offerPrice|originalMrp|discountText|Retail_Price|Mechanic_Price|Purchase_Price|Current_Stock|₹/.test(pubOffersSrc),
    'PublicSpecialOffers must NOT display any pricing, discount, or stock information'
  );

  const leadsPanelSrc = fs.readFileSync(path.resolve('src/components/OwnerSpecialOfferLeadsPanel.tsx'), 'utf8');
  assert(leadsPanelSrc.includes('Search by customer mobile number'), 'Leads panel must allow searching by mobile');
  assert(leadsPanelSrc.includes("const LEAD_STATUS_OPTIONS: SpecialOfferLeadStatus[] = ['New', 'Contacted', 'Completed']"), 'Leads panel must support New, Contacted, Completed');
  assert(leadsPanelSrc.includes('Callback Enquiry History'), 'Leads panel must display enquiry history modal');

  // 2. Boot isolated backend server
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-special-offers-leads-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const port = 3319;
  const baseUrl = `http://127.0.0.1:${port}`;

  const initialProducts = [
    {
      Product_ID: 'PRD-BAT-101',
      Product_Name: 'Amaron Pro Bike Rider 12V 5Ah',
      SKU: 'AMR-5AH',
      Category: 'Battery',
      Brand: 'Amaron',
      MRP: 1850,
      Retail_Price: 1700,
      Mechanic_Price: 1550,
      Purchase_Price: 1220,
      Current_Stock: 14,
      Minimum_Stock: 3,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/battery.png',
    },
    {
      Product_ID: 'PRD-OIL-102',
      Product_Name: 'Motul 7100 4T 10W40 1L',
      SKU: 'MTL-7100',
      Category: 'Engine Oil',
      Brand: 'Motul',
      MRP: 890,
      Retail_Price: 820,
      Mechanic_Price: 760,
      Purchase_Price: 610,
      Current_Stock: 20,
      Minimum_Stock: 4,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/oil.png',
    },
    {
      Product_ID: 'PRD-TYR-103',
      Product_Name: 'CEAT Zoom Plus 90/90-12',
      SKU: 'CEAT-9012',
      Category: 'Tyre',
      Brand: 'CEAT',
      MRP: 1720,
      Retail_Price: 1580,
      Mechanic_Price: 1450,
      Purchase_Price: 1180,
      Current_Stock: 7,
      Minimum_Stock: 2,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/tyre.png',
    },
    {
      Product_ID: 'PRD-DISC-104',
      Product_Name: 'Inactive Chain Kit',
      SKU: 'CHN-00',
      Category: 'Chain Kit',
      Brand: 'Legacy',
      MRP: 950,
      Retail_Price: 880,
      Mechanic_Price: 790,
      Purchase_Price: 620,
      Current_Stock: 5,
      Minimum_Stock: 1,
      Status: 'INACTIVE',
      Image_URL: '',
    },
  ];

  fs.writeFileSync(
    storePath,
    JSON.stringify(
      {
        PRODUCTS: initialProducts,
        USERS: [
          makeUser({ id: 'U-OWN', username: 'owner_so', fullName: 'Owner', phone: '9000000101', role: 'OWNER', password: 'OwnerPass!1' }),
          makeUser({ id: 'U-ADM', username: 'admin_so', fullName: 'Admin', phone: '9000000102', role: 'ADMIN', password: 'AdminPass!1' }),
          makeUser({ id: 'U-STF', username: 'staff_so', fullName: 'Staff', phone: '9000000103', role: 'STAFF', password: 'StaffPass!1' }),
          makeUser({ id: 'U-MCH', username: 'mech_so', fullName: 'Mech', phone: '9000000104', role: 'MECHANIC', password: 'MechPass!1' }),
          makeUser({ id: 'U-CST', username: 'cust_so', fullName: 'Cust', phone: '9000000105', role: 'CUSTOMER', password: 'CustPass!1', customerCode: 'KMS-C-090' }),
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
        SPECIAL_OFFERS: [],
        SPECIAL_OFFER_LEADS: [],
        SETTINGS: {
          businessName: 'KMS AUTO TRADERS',
          subtitle: 'TWO WHEELER SPARE PARTS',
          currency: 'INR',
          appsScriptUrl: '',
          customerPointsPer100: 1,
          mechanicPointsPer100: 2,
          pointValueInr: 1,
          settingsVersion: 1,
        },
        EXPENSES: [],
        REVOKED_TOKENS: [],
        APPS_SCRIPT_SESSIONS: [],
      },
      null,
      2
    )
  );

  const proc = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    env: {
      ...process.env,
      PORT: String(port),
      NODE_ENV: 'production',
      KMS_DATA_DIR: tmpDir,
      OWNER_PASSCODE: '',
      SKIP_DB_SYNC: '1',
      AUTH_RATE_LIMIT_MAX: '200',
      SQL_HOST: '',
      SQL_USER: '',
      SQL_PASSWORD: '',
      SQL_DB_NAME: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    await waitForHealth(baseUrl);

    async function login(url: string, username: string, password: string, expectedRole?: string) {
      const r = await fetch(`${baseUrl}${url}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, ...(expectedRole ? { expectedRole } : {}) }),
      });
      assert.equal(r.status, 200, `Login failed for ${username}`);
      const d = (await r.json()) as { token: string };
      return { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' };
    }

    const ownerHdr = await login('/api/auth/login', 'owner_so', 'OwnerPass!1', 'MANAGEMENT');
    const adminHdr = await login('/api/auth/login', 'admin_so', 'AdminPass!1', 'MANAGEMENT');
    const staffHdr = await login('/api/auth/login', 'staff_so', 'StaffPass!1', 'MANAGEMENT');
    const mechHdr = await login('/api/mechanic/login', 'mech_so', 'MechPass!1');
    const custHdr = await login('/api/auth/login', 'cust_so', 'CustPass!1', 'CUSTOMER');

    // 3. Verify RBAC blocks non-Owner roles across ALL Special Offer & Lead management APIs
    for (const [label, hdr] of [
      ['public', {} as Record<string, string>],
      ['customer', custHdr],
      ['mechanic', mechHdr],
      ['staff', staffHdr],
      ['admin', adminHdr],
    ] as const) {
      const r1 = await fetch(`${baseUrl}/api/owner/special-offers`, { headers: hdr });
      assert(r1.status === 401 || r1.status === 403, `${label} blocked from GET /api/owner/special-offers`);
      const r2 = await fetch(`${baseUrl}/api/owner/special-offers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({ offers: [] }),
      });
      assert(r2.status === 401 || r2.status === 403, `${label} blocked from PUT /api/owner/special-offers`);
      const r3 = await fetch(`${baseUrl}/api/owner/special-offers/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({}),
      });
      assert(r3.status === 401 || r3.status === 403, `${label} blocked from publish`);
      const r4 = await fetch(`${baseUrl}/api/owner/special-offer-leads`, { headers: hdr });
      assert(r4.status === 401 || r4.status === 403, `${label} blocked from GET /api/owner/special-offer-leads`);
    }
    console.log('PASS [RBAC]: Non-Owner roles blocked from Special Offers & Lead Management');

    // 4. Reject inactive product, save 3 active offers in custom order (still unpublished)
    const badInactive = await fetch(`${baseUrl}/api/owner/special-offers`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({ offers: [{ productId: 'PRD-DISC-104', displayOrder: 1, active: true }] }),
    });
    assert.equal(badInactive.status, 400, 'Inactive ERP product must be rejected');

    const saveRes = await fetch(`${baseUrl}/api/owner/special-offers`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { productId: 'PRD-TYR-103', displayOrder: 1, active: true },
          { productId: 'PRD-BAT-101', displayOrder: 2, active: true },
          { productId: 'PRD-OIL-102', displayOrder: 3, active: false },
        ],
      }),
    });
    assert.equal(saveRes.status, 200);
    const savedJson = (await saveRes.json()) as { ok: boolean; isPublished: boolean; offers: Array<{ offerId: string; productId: string; displayOrder: number; active: boolean }> };
    assert.equal(savedJson.isPublished, false);
    assert.equal(savedJson.offers.length, 3);

    // Unpublished -> public endpoint returns empty
    const pubBefore = (await (await fetch(`${baseUrl}/api/public/special-offers`)).json()) as { offers: unknown[] };
    assert.deepEqual(pubBefore.offers, [], 'Unpublished offers must stay hidden publicly');

    // 5. Publish -> ONLY the 2 active offers appear publicly, ordered cleanly, with ZERO prices/productIds/SKUs/stock
    const pubAct = await fetch(`${baseUrl}/api/owner/special-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({}),
    });
    assert.equal(pubAct.status, 200);
    const pubActJson = (await pubAct.json()) as { ok: boolean; isPublished: boolean; publishedCount: number };
    assert.equal(pubActJson.isPublished, true);
    assert.equal(pubActJson.publishedCount, 2);

    const pubRaw = await (await fetch(`${baseUrl}/api/public/special-offers`)).text();
    assert(!/PRD-TYR-103|PRD-BAT-101|PRD-OIL-102|Motul|1850|1700|1550|1220|1720|1580|CEAT-9012|AMR-5AH/i.test(pubRaw), 'Public Special Offers payload must not leak internal IDs, SKUs, inactive offers, prices, or stock');
    const pubJson = JSON.parse(pubRaw) as { ok: boolean; offers: Array<Record<string, unknown>> };
    assert.equal(pubJson.offers.length, 2);
    assert.equal(pubJson.offers[0].productName, 'CEAT Zoom Plus 90/90-12');
    assert.equal(pubJson.offers[1].productName, 'Amaron Pro Bike Rider 12V 5Ah');
    for (const card of pubJson.offers) {
      for (const forbidden of FORBIDDEN_PUBLIC_FIELDS) {
        assert.equal(forbidden in card, false, `Public card must NOT include "${forbidden}"`);
      }
    }
    console.log('PASS [Publish & Privacy]: Published active offers live in display order with zero price/ID/stock leakage');

    // 6. Toggle activate/deactivate single offer + reorder
    const batteryOffer = savedJson.offers.find((o) => o.productId === 'PRD-BAT-101')!;
    const toggleOff = await fetch(`${baseUrl}/api/owner/special-offers/${encodeURIComponent(batteryOffer.offerId)}/toggle`, {
      method: 'PATCH',
      headers: ownerHdr,
      body: JSON.stringify({ active: false }),
    });
    assert.equal(toggleOff.status, 200);
    const afterTogglePub = (await (await fetch(`${baseUrl}/api/public/special-offers`)).json()) as { offers: Array<{ offerId: string; productName: string }> };
    assert.equal(afterTogglePub.offers.length, 1);
    assert.equal(afterTogglePub.offers[0].productName, 'CEAT Zoom Plus 90/90-12');

    // Re-activate battery offer so we have 2 offers live
    await fetch(`${baseUrl}/api/owner/special-offers/${encodeURIComponent(batteryOffer.offerId)}/toggle`, {
      method: 'PATCH',
      headers: ownerHdr,
      body: JSON.stringify({ active: true }),
    });

    const liveOfferId = afterTogglePub.offers[0].offerId;

    // 7. Public customer mobile enquiry validation, success message, and duplicate prevention
    for (const badMobile of ['', '12345', '5987654321', '98765abcde']) {
      const badRes = await fetch(`${baseUrl}/api/public/special-offers/enquire`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ offerId: liveOfferId, mobile: badMobile }),
      });
      assert.equal(badRes.status, 400, `Mobile "${badMobile}" must fail validation`);
    }

    const inactiveEnq = await fetch(`${baseUrl}/api/public/special-offers/enquire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offerId: 'OFF-NON-EXISTENT', mobile: '9876543210' }),
    });
    assert.equal(inactiveEnq.status, 404);

    const okEnq1 = await fetch(`${baseUrl}/api/public/special-offers/enquire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offerId: liveOfferId, mobile: '+91 98765-43210' }),
    });
    assert.equal(okEnq1.status, 201);
    const okJson1 = (await okEnq1.json()) as { ok: boolean; leadId: string; message: string };
    assert.equal(okJson1.ok, true);
    assert.equal(okJson1.message, 'Thank you! KMS Auto Traders will contact you shortly.');

    const dupEnq = await fetch(`${baseUrl}/api/public/special-offers/enquire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offerId: liveOfferId, mobile: '9876543210' }),
    });
    assert.equal(dupEnq.status, 409, 'Rapid duplicate callback request for same product + mobile must be prevented');

    // Second customer on battery offer
    const okEnq2 = await fetch(`${baseUrl}/api/public/special-offers/enquire`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ offerId: batteryOffer.offerId, mobile: '8765432109' }),
    });
    assert.equal(okEnq2.status, 201);
    console.log('PASS [Public Mobile Leads]: 10-digit Indian validation, exact confirmation, and duplicate prevention verified');

    // 8. Owner Lead Management: list, search mobile, filter product, update status -> Contacted -> Completed + history
    const leadsRes = await fetch(`${baseUrl}/api/owner/special-offer-leads`, { headers: ownerHdr });
    assert.equal(leadsRes.status, 200);
    const leadsJson = (await leadsRes.json()) as {
      ok: boolean;
      summary: { total: number; newCount: number; contactedCount: number; completedCount: number };
      leads: Array<{
        leadId: string;
        productId: string;
        productName: string;
        customerMobile: string;
        leadStatus: string;
        source: string;
        statusHistory: Array<{ status: string; note: string; changedBy: string; changedAt: string }>;
      }>;
    };
    assert.equal(leadsJson.summary.total, 2);
    assert.equal(leadsJson.summary.newCount, 2);
    assert.equal(leadsJson.leads[0].source, 'Special Offers');

    const mobileSearchRes = await fetch(`${baseUrl}/api/owner/special-offer-leads?mobile=9876543210`, { headers: ownerHdr });
    const mobileSearchJson = (await mobileSearchRes.json()) as { leads: Array<{ customerMobile: string; productId: string }> };
    assert.equal(mobileSearchJson.leads.length, 1);
    assert.equal(mobileSearchJson.leads[0].customerMobile, '9876543210');

    const prodFilterRes = await fetch(`${baseUrl}/api/owner/special-offer-leads?productId=PRD-BAT-101`, { headers: ownerHdr });
    const prodFilterJson = (await prodFilterRes.json()) as { leads: Array<{ customerMobile: string; productId: string }> };
    assert.equal(prodFilterJson.leads.length, 1);
    assert.equal(prodFilterJson.leads[0].customerMobile, '8765432109');

    const upd1 = await fetch(`${baseUrl}/api/owner/special-offer-leads/${encodeURIComponent(okJson1.leadId)}`, {
      method: 'PATCH',
      headers: ownerHdr,
      body: JSON.stringify({ leadStatus: 'Contacted', statusNotes: 'Spoke to customer on phone' }),
    });
    assert.equal(upd1.status, 200);
    const upd2 = await fetch(`${baseUrl}/api/owner/special-offer-leads/${encodeURIComponent(okJson1.leadId)}`, {
      method: 'PATCH',
      headers: ownerHdr,
      body: JSON.stringify({ leadStatus: 'Completed', statusNotes: 'Visited showroom and purchased tyre' }),
    });
    assert.equal(upd2.status, 200);
    const upd2Json = (await upd2.json()) as {
      lead: { leadStatus: string; statusHistory: Array<{ status: string; note: string }> };
    };
    assert.equal(upd2Json.lead.leadStatus, 'Completed');
    assert.equal(upd2Json.lead.statusHistory.length, 3);
    assert.deepEqual(
      upd2Json.lead.statusHistory.map((h) => h.status),
      ['New', 'Contacted', 'Completed']
    );
    console.log('PASS [Owner Lead Management]: Search, filter, status updates, and enquiry history verified');

    // 9. Unpublish preserves selections & leads while hiding from Public Home Page
    const unpubRes = await fetch(`${baseUrl}/api/owner/special-offers/unpublish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({}),
    });
    assert.equal(unpubRes.status, 200);
    const afterUnpubPub = (await (await fetch(`${baseUrl}/api/public/special-offers`)).json()) as { offers: unknown[] };
    assert.deepEqual(afterUnpubPub.offers, []);

    const ownerStillHas = (await (await fetch(`${baseUrl}/api/owner/special-offers`, { headers: ownerHdr })).json()) as {
      offers: unknown[];
      isPublished: boolean;
      leadsSummary: { total: number; completedCount: number };
    };
    assert.equal(ownerStillHas.isPublished, false);
    assert.equal(ownerStillHas.offers.length, 3);
    assert.equal(ownerStillHas.leadsSummary.total, 2);
    assert.equal(ownerStillHas.leadsSummary.completedCount, 1);

    // 10. Verify ERP products prices & stock remain 100% untouched
    const ownerProds = (await (await fetch(`${baseUrl}/api/owner/products`, { headers: ownerHdr })).json()) as {
      products: Array<{
        Product_ID: string;
        MRP: number;
        Retail_Price: number;
        Mechanic_Price: number;
        Purchase_Price: number;
        Current_Stock: number;
      }>;
    };
    for (const orig of initialProducts) {
      const live = ownerProds.products.find((p) => p.Product_ID === orig.Product_ID)!;
      assert.equal(live.MRP, orig.MRP);
      assert.equal(live.Retail_Price, orig.Retail_Price);
      assert.equal(live.Mechanic_Price, orig.Mechanic_Price);
      assert.equal(live.Purchase_Price, orig.Purchase_Price);
      assert.equal(live.Current_Stock, orig.Current_Stock);
    }
    console.log('PASS [ERP Data Integrity]: Product prices and stock completely preserved');
  } finally {
    proc.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 11. Live PostgreSQL integration check (only when SQL_* env is active; completely isolated synthetic IDs cleaned up in finally)
  await import('dotenv/config');
  if (process.env.SQL_HOST && process.env.SQL_DB_NAME && process.env.SQL_USER) {
    const { db, pool } = await import('./src/db/index.ts');
    const { products, specialOffers, specialOfferLeads } = await import('./src/db/schema.ts');
    const { eq } = await import('drizzle-orm');
    const repo = await import('./src/db/kmsRepository.ts');

    const testProdId = 'TEST-SO-PG-PROD-01';
    const testOfferId = 'OFF-TEST-PG-01';
    const beforeCounts = await repo.getPostgresRecordCounts();

    try {
      await db
        .insert(products)
        .values({
          productId: testProdId,
          sku: 'TEST-SO-SKU-01',
          productName: 'Synthetic Offer Test Bearing',
          category: 'Bearings',
          brand: 'TestBrand',
          mrp: '350.00',
          retailPrice: '320.00',
          mechanicPrice: '290.00',
          purchasePrice: '220.00',
          currentStock: 10,
          minimumStock: 2,
          status: 'ACTIVE',
          imageUrl: '/src/assets/images/battery.png',
          isDeleted: false,
        })
        .onConflictDoNothing();

      const pgActiveProducts = await repo.listActiveProductsForSpecialOffersFromPostgres();
      assert(pgActiveProducts.some((p) => p.Product_ID === testProdId), 'Live PG product query must return active ERP products directly');

      await db
        .insert(specialOffers)
        .values({
          offerId: testOfferId,
          productId: testProdId,
          displayOrder: 999,
          active: true,
          published: true,
          publishedAt: new Date().toISOString(),
          publishedBy: 'TEST_AUDIT',
          updatedBy: 'TEST_AUDIT',
          isDeleted: false,
        })
        .onConflictDoNothing();

      const pgPubOffers = await repo.listSpecialOffersFromPostgres({ publishedOnly: true });
      assert(pgPubOffers.some((o) => o.offerId === testOfferId && o.productId === testProdId));

      const createdLead = await repo.createSpecialOfferLeadInPostgres({
        offerId: testOfferId,
        customerMobile: '9876501234',
      });
      assert.equal(createdLead.leadStatus, 'New');
      assert.equal(createdLead.source, 'Special Offers');

      // Duplicate rapid submission in PG must throw 409 SpecialOfferDomainError
      let dupBlocked = false;
      try {
        await repo.createSpecialOfferLeadInPostgres({
          offerId: testOfferId,
          customerMobile: '9876501234',
        });
      } catch (err) {
        if (err instanceof repo.SpecialOfferDomainError && err.statusCode === 409) {
          dupBlocked = true;
        }
      }
      assert.equal(dupBlocked, true, 'PostgreSQL duplicate rapid lead submission must return 409');

      // Update status New -> Contacted -> Completed and verify statusHistory
      const step1 = await repo.updateSpecialOfferLeadStatusInPostgres({
        leadId: createdLead.leadId,
        leadStatus: 'Contacted',
        statusNotes: 'PG Test Contacted',
        actor: 'TEST_OWNER',
      });
      assert.equal(step1.leadStatus, 'Contacted');
      assert.equal(step1.statusHistory.length, 2);

      const step2 = await repo.updateSpecialOfferLeadStatusInPostgres({
        leadId: createdLead.leadId,
        leadStatus: 'Completed',
        statusNotes: 'PG Test Completed',
        actor: 'TEST_OWNER',
      });
      assert.equal(step2.leadStatus, 'Completed');
      assert.equal(step2.statusHistory.length, 3);

      const pgLeadsFiltered = await repo.listSpecialOfferLeadsFromPostgres({
        mobile: '9876501234',
        productId: testProdId,
        status: 'Completed',
      });
      assert(pgLeadsFiltered.some((l) => l.leadId === createdLead.leadId));

      // Verify ON DELETE RESTRICT prevents deleting product referenced by special_offers / special_offer_leads
      let fkProtected = false;
      try {
        await db.delete(products).where(eq(products.productId, testProdId));
      } catch {
        fkProtected = true;
      }
      assert.equal(fkProtected, true, 'ON DELETE RESTRICT must protect products referenced by special_offers');
      console.log('PASS [Live PostgreSQL]: Direct PG products, special_offers, special_offer_leads, duplicate guard, history, and FK RESTRICT verified');
    } finally {
      await db.delete(specialOfferLeads).where(eq(specialOfferLeads.productId, testProdId));
      await db.delete(specialOffers).where(eq(specialOffers.productId, testProdId));
      await db.delete(products).where(eq(products.productId, testProdId));
      const afterCounts = await repo.getPostgresRecordCounts();
      assert.equal(afterCounts.products, beforeCounts.products, 'Production product count must remain unchanged');
      assert.equal(afterCounts.sales, beforeCounts.sales, 'Production sales count must remain unchanged');
      assert.equal(afterCounts.users, beforeCounts.users, 'Production users count must remain unchanged');
      await pool.end().catch(() => undefined);
    }
  }

  console.log('ALL SPECIAL OFFERS & MOBILE LEADS TESTS PASSED!');
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
