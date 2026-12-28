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
      // Wait for server boot
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

function getTodayIst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function addDays(isoDate: string, delta: number): string {
  const d = new Date(`${isoDate}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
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
  'availableQty',
];

async function run() {
  // 1. Static checks on UI isolation & Publish/Unpublish controls
  const ownerSrc = fs.readFileSync(path.resolve('src/components/OwnerView.tsx'), 'utf8');
  assert(ownerSrc.includes("id: 'home-offers', label: 'Home Page Offers'"), 'Owner sidebar must include Home Page Offers');
  assert(ownerSrc.includes('<OwnerHomeOffersPanel'), 'OwnerView must render OwnerHomeOffersPanel');

  const ownerOffersPanelSrc = fs.readFileSync(path.resolve('src/components/OwnerHomeOffersPanel.tsx'), 'utf8');
  assert(ownerOffersPanelSrc.includes('Publish Offers'), 'OwnerHomeOffersPanel must include Publish Offers button');
  assert(ownerOffersPanelSrc.includes('Unpublish Offers'), 'OwnerHomeOffersPanel must include Unpublish Offers button');
  assert(ownerOffersPanelSrc.includes('/api/owner/home-offers/publish'), 'Publish Offers must call /api/owner/home-offers/publish');
  assert(ownerOffersPanelSrc.includes('/api/owner/home-offers/unpublish'), 'Unpublish Offers must call /api/owner/home-offers/unpublish');
  assert(
    ownerOffersPanelSrc.includes("return 'Draft';") &&
      ownerOffersPanelSrc.includes("return 'Unpublished';") &&
      ownerOffersPanelSrc.includes("return 'Published';") &&
      ownerOffersPanelSrc.includes("return 'Expired';"),
    'OwnerHomeOffersPanel must show Draft, Unpublished, Published, and Expired statuses'
  );
  // Ensure Publish Offers action button appears inside Public Home Page Preview below the 2 preview cards
  const previewIdx = ownerOffersPanelSrc.indexOf('Public Home Page Preview');
  const publishBtnIdx = ownerOffersPanelSrc.indexOf("publishing ? 'Publishing Offers...' : 'Publish Offers'");
  assert(previewIdx !== -1 && publishBtnIdx > previewIdx, 'Publish Offers button must appear inside Public Home Page Preview below previews');

  const homeSrc = fs.readFileSync(path.resolve('src/components/HomeView.tsx'), 'utf8');
  assert(homeSrc.includes('<PublicSpecialOffers'), 'HomeView must render PublicSpecialOffers');
  assert(!homeSrc.includes('PublicProductAvailability'), 'HomeView must not display remaining inventory catalog');

  const mgmtSrc = fs.readFileSync(path.resolve('src/components/ManagementDashboardView.tsx'), 'utf8');
  const custSrc = fs.readFileSync(path.resolve('src/components/CustomerView.tsx'), 'utf8');
  const mechSrc = fs.readFileSync(path.resolve('src/components/MechanicView.tsx'), 'utf8');
  assert(!mgmtSrc.includes('OwnerHomeOffersPanel') && !mgmtSrc.includes('home-offers'), 'Admin/Staff ManagementDashboardView must NOT include Owner offer management');
  assert(!custSrc.includes('OwnerHomeOffersPanel') && !custSrc.includes('home-offers'), 'CustomerView must NOT include Owner offer management');
  assert(!mechSrc.includes('OwnerHomeOffersPanel') && !mechSrc.includes('home-offers'), 'MechanicView must NOT include Owner offer management');

  // 2. Boot isolated backend server
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-home-offers-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const port = 3307;
  const baseUrl = `http://127.0.0.1:${port}`;
  const today = getTodayIst();
  const yesterday = addDays(today, -1);
  const tomorrow = addDays(today, 1);
  const nextWeek = addDays(today, 7);

  const initialProducts = [
    {
      Product_ID: 'PRD-BAT-01',
      Product_Name: 'Amaron Pro Rider 12V 5Ah',
      SKU: 'AMR-05',
      Category: 'BATTERY',
      Brand: 'Amaron',
      MRP: 1800,
      Retail_Price: 1656,
      Mechanic_Price: 1530,
      Purchase_Price: 1200,
      Current_Stock: 10,
      Minimum_Stock: 2,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/battery.png',
    },
    {
      Product_ID: 'PRD-OIL-01',
      Product_Name: 'Castrol Activ 4T 20W40 900ml',
      SKU: 'OIL-2040',
      Category: 'Engine Oil',
      Brand: 'Castrol',
      MRP: 450,
      Retail_Price: 414,
      Mechanic_Price: 382.5,
      Purchase_Price: 310,
      Current_Stock: 24,
      Minimum_Stock: 5,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/oil.png',
    },
    {
      Product_ID: 'PRD-TYR-01',
      Product_Name: 'MRF Nylogrip Plus 90/90-12',
      SKU: 'TYR-9012',
      Category: 'TYRE',
      Brand: 'MRF',
      MRP: 1650,
      Retail_Price: 1518,
      Mechanic_Price: 1402.5,
      Purchase_Price: 1120,
      Current_Stock: 6,
      Minimum_Stock: 2,
      Status: 'ACTIVE',
      Image_URL: '/src/assets/images/tyre.png',
    },
    {
      Product_ID: 'PRD-INACT-01',
      Product_Name: 'Discontinued Mirror Set',
      SKU: 'MIR-00',
      Category: 'Mirror',
      Brand: 'OldBrand',
      MRP: 300,
      Retail_Price: 276,
      Mechanic_Price: 255,
      Purchase_Price: 180,
      Current_Stock: 4,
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
          makeUser({ id: 'U-OWN', username: 'owner_off', fullName: 'Owner', phone: '9000000011', role: 'OWNER', password: 'OwnerPass!1' }),
          makeUser({ id: 'U-ADM', username: 'admin_off', fullName: 'Admin', phone: '9000000012', role: 'ADMIN', password: 'AdminPass!1' }),
          makeUser({ id: 'U-STF', username: 'staff_off', fullName: 'Staff', phone: '9000000013', role: 'STAFF', password: 'StaffPass!1' }),
          makeUser({ id: 'U-MCH', username: 'mech_off', fullName: 'Mech', phone: '9000000014', role: 'MECHANIC', password: 'MechPass!1' }),
          makeUser({ id: 'U-CST', username: 'cust_off', fullName: 'Cust', phone: '9000000015', role: 'CUSTOMER', password: 'CustPass!1', customerCode: 'KMS-C-010' }),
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

    // Default state: no active offers -> empty array (section hidden)
    const initPubRes = await fetch(`${baseUrl}/api/public/home-offers`);
    assert.equal(initPubRes.status, 200);
    const initPubJson = (await initPubRes.json()) as { ok: boolean; offers: unknown[] };
    assert.equal(initPubJson.ok, true);
    assert.deepEqual(initPubJson.offers, [], 'No offers initially -> section hidden');

    // Login helper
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

    const ownerHdr = await login('/api/auth/login', 'owner_off', 'OwnerPass!1', 'MANAGEMENT');
    const adminHdr = await login('/api/auth/login', 'admin_off', 'AdminPass!1', 'MANAGEMENT');
    const staffHdr = await login('/api/auth/login', 'staff_off', 'StaffPass!1', 'MANAGEMENT');
    const mechHdr = await login('/api/mechanic/login', 'mech_off', 'MechPass!1');
    const custHdr = await login('/api/auth/login', 'cust_off', 'CustPass!1', 'CUSTOMER');

    // 3. Strictly Owner-only RBAC across GET, PUT, PUBLISH, UNPUBLISH
    for (const [label, hdr] of [
      ['public', {} as Record<string, string>],
      ['customer', custHdr],
      ['mechanic', mechHdr],
      ['staff', staffHdr],
      ['admin', adminHdr],
    ] as const) {
      const getRes = await fetch(`${baseUrl}/api/owner/home-offers`, { headers: hdr });
      assert(getRes.status === 401 || getRes.status === 403, `${label} must be blocked from GET /api/owner/home-offers (got ${getRes.status})`);
      const putRes = await fetch(`${baseUrl}/api/owner/home-offers`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({ enabled: true, offers: [] }),
      });
      assert(putRes.status === 401 || putRes.status === 403, `${label} must be blocked from PUT /api/owner/home-offers (got ${putRes.status})`);
      const pubActionRes = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({ offers: [] }),
      });
      assert(pubActionRes.status === 401 || pubActionRes.status === 403, `${label} must be blocked from POST /api/owner/home-offers/publish (got ${pubActionRes.status})`);
      const unpubActionRes = await fetch(`${baseUrl}/api/owner/home-offers/unpublish`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({}),
      });
      assert(unpubActionRes.status === 401 || unpubActionRes.status === 403, `${label} must be blocked from POST /api/owner/home-offers/unpublish (got ${unpubActionRes.status})`);
    }
    console.log('PASS [RBAC]: Admin, Staff, Mechanic, Customer, and Public blocked from offer management, publish, and unpublish');

    // 4. Draft saving keeps offers DRAFT & hidden from Public Home Page
    const saveDraftRes = await fetch(`${baseUrl}/api/owner/home-offers`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({
        mode: 'draft',
        enabled: false,
        offers: [
          {
            slot: 1,
            productId: 'PRD-BAT-01',
            active: true,
            offerTitle: 'Super Battery Deal',
            offerDescription: 'Exchange old battery at counter.',
            offerBadge: 'Hot Offer',
            offerPrice: 1499,
            discountText: 'Save ₹301',
            startDate: yesterday,
            expiryDate: nextWeek,
          },
          {
            slot: 2,
            productId: 'PRD-OIL-01',
            active: true,
            offerTitle: 'Workshop Oil Special',
            offerDescription: 'Genuine Castrol 4T.',
            offerBadge: 'Top Pick',
            offerPrice: null,
            discountText: 'Special Pack',
            startDate: today,
            expiryDate: nextWeek,
          },
        ],
      }),
    });
    assert.equal(saveDraftRes.status, 200);
    const saveDraftJson = (await saveDraftRes.json()) as { status: string; config: { enabled: boolean } };
    assert.equal(saveDraftJson.status, 'DRAFT');
    assert.equal(saveDraftJson.config.enabled, false);
    const pubWhileDraft = (await (await fetch(`${baseUrl}/api/public/home-offers`)).json()) as { offers: unknown[] };
    assert.deepEqual(pubWhileDraft.offers, [], 'Draft offers must NOT appear on Public Home Page before clicking Publish Offers');
    console.log('PASS [Draft]: Draft saved without leaking onto Public Home Page');

    // 5. Publish validation rules
    const oneProductPublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true },
          { slot: 2, productId: '', active: true },
        ],
      }),
    });
    assert.equal(oneProductPublish.status, 400, 'Publish with fewer than 2 products must fail');

    const dupProductPublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true },
          { slot: 2, productId: 'PRD-BAT-01', active: true },
        ],
      }),
    });
    assert.equal(dupProductPublish.status, 400, 'Publish with duplicate product in both slots must fail');

    const inactiveSlotPublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true },
          { slot: 2, productId: 'PRD-OIL-01', active: false },
        ],
      }),
    });
    assert.equal(inactiveSlotPublish.status, 400, 'Publish requires BOTH offers active');

    const inactiveProductPublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true },
          { slot: 2, productId: 'PRD-INACT-01', active: true },
        ],
      }),
    });
    assert.equal(inactiveProductPublish.status, 400, 'Publish cannot use INACTIVE inventory product');

    const expiredDatePublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true, startDate: addDays(today, -10), expiryDate: yesterday },
          { slot: 2, productId: 'PRD-OIL-01', active: true, startDate: today, expiryDate: nextWeek },
        ],
      }),
    });
    assert.equal(expiredDatePublish.status, 400, 'Publish with expired offer must fail');

    const futureDatePublish = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true, startDate: tomorrow, expiryDate: nextWeek },
          { slot: 2, productId: 'PRD-OIL-01', active: true, startDate: today, expiryDate: nextWeek },
        ],
      }),
    });
    assert.equal(futureDatePublish.status, 400, 'Publish with future start date must fail');

    const badDateOrder = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true, startDate: tomorrow, expiryDate: today },
          { slot: 2, productId: 'PRD-OIL-01', active: true },
        ],
      }),
    });
    assert.equal(badDateOrder.status, 400, 'Expiry earlier than start date must fail');

    const badPrice = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          { slot: 1, productId: 'PRD-BAT-01', active: true, offerPrice: -10 },
          { slot: 2, productId: 'PRD-OIL-01', active: true },
        ],
      }),
    });
    assert.equal(badPrice.status, 400, 'Negative offer price must fail');
    console.log('PASS [Publish Validation]: Rejects incomplete, duplicate, inactive, expired, future-dated, or invalid-price offers');

    // 6. Owner clicks Publish Offers -> status changes to PUBLISHED & public Home Page shows both offers immediately
    const publishRes = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          {
            slot: 1,
            productId: 'PRD-BAT-01',
            active: true,
            offerTitle: 'Super Battery Deal',
            offerDescription: 'Exchange old battery at counter for extra value.',
            offerBadge: 'Hot Offer',
            offerPrice: 1499,
            discountText: 'Save ₹301',
            startDate: yesterday,
            expiryDate: nextWeek,
          },
          {
            slot: 2,
            productId: 'PRD-OIL-01',
            active: true,
            offerTitle: 'Workshop Oil Special',
            offerDescription: 'Genuine Castrol 4T engine protection.',
            offerBadge: 'Top Pick',
            offerPrice: null,
            discountText: 'Special Pack',
            startDate: today,
            expiryDate: nextWeek,
          },
        ],
      }),
    });
    assert.equal(publishRes.status, 200);
    const publishJson = (await publishRes.json()) as { ok: boolean; status: string; message?: string };
    assert.equal(publishJson.ok, true);
    assert.equal(publishJson.status, 'PUBLISHED');

    const pubRaw = await (await fetch(`${baseUrl}/api/public/home-offers`)).text();
    assert(!/MRF Nylogrip|1656|1530|1200|1650|AMR-05|OIL-2040|PRD-BAT-01|PRD-OIL-01/i.test(pubRaw), 'Public offers must never leak non-selected products, Retail/Mechanic/Purchase prices, SKU, or IDs');
    const pubJson = JSON.parse(pubRaw) as { ok: boolean; offers: Array<Record<string, unknown>> };
    assert.equal(pubJson.ok, true);
    assert.equal(pubJson.offers.length, 2, 'Public Home Page receives exactly 2 active offers after Publish');
    for (const card of pubJson.offers) {
      for (const k of FORBIDDEN_PUBLIC_FIELDS) {
        assert.equal(k in card, false, `Public offer card must NOT include "${k}"`);
      }
    }
    assert.equal(pubJson.offers[0].productName, 'Amaron Pro Rider 12V 5Ah');
    assert.equal(pubJson.offers[0].offerPrice, 1499);
    assert.equal(pubJson.offers[0].originalMrp, 1800, 'Original MRP returned when offer price is configured');
    assert.equal(pubJson.offers[1].productName, 'Castrol Activ 4T 20W40 900ml');
    assert.equal(pubJson.offers[1].offerPrice, null, 'Offer price hidden unless Owner explicitly configures it');
    assert.equal(pubJson.offers[1].originalMrp, null, 'Original MRP hidden when no offer price is configured');
    console.log('PASS [Publish Offers]: Status -> PUBLISHED; Public Home Page displays both offers with originalMrp only when offer price is configured and zero leaks');

    // 7. Owner clicks Unpublish Offers -> Public Home Page becomes empty & selected products/settings are preserved
    const unpubRes = await fetch(`${baseUrl}/api/owner/home-offers/unpublish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({}),
    });
    assert.equal(unpubRes.status, 200);
    const unpubJson = (await unpubRes.json()) as { ok: boolean; status: string };
    assert.equal(unpubJson.ok, true);
    assert.equal(unpubJson.status, 'UNPUBLISHED');

    const afterUnpubPublic = (await (await fetch(`${baseUrl}/api/public/home-offers`)).json()) as { offers: unknown[] };
    assert.deepEqual(afterUnpubPublic.offers, [], 'Unpublished offers must immediately disappear from Public Home Page');

    const ownerAfterUnpub = (await (await fetch(`${baseUrl}/api/owner/home-offers`, { headers: ownerHdr })).json()) as {
      status: string;
      config: { enabled: boolean; offers: Array<{ slot: number; productId: string; offerTitle: string; offerPrice: number | null }> };
    };
    assert.equal(ownerAfterUnpub.status, 'UNPUBLISHED');
    assert.equal(ownerAfterUnpub.config.enabled, false);
    assert.equal(ownerAfterUnpub.config.offers[0].productId, 'PRD-BAT-01');
    assert.equal(ownerAfterUnpub.config.offers[0].offerTitle, 'Super Battery Deal');
    assert.equal(ownerAfterUnpub.config.offers[0].offerPrice, 1499);
    assert.equal(ownerAfterUnpub.config.offers[1].productId, 'PRD-OIL-01');
    assert.equal(ownerAfterUnpub.config.offers[1].offerTitle, 'Workshop Oil Special');
    console.log('PASS [Unpublish Offers]: Status -> UNPUBLISHED; Public Home Page cleared while Owner selections preserved');

    // 8. Re-publish preserved offers replacing Slot 2 with MRF Tyre -> immediately live on Public Home Page
    const repubRes = await fetch(`${baseUrl}/api/owner/home-offers/publish`, {
      method: 'POST',
      headers: ownerHdr,
      body: JSON.stringify({
        offers: [
          {
            slot: 1,
            productId: 'PRD-BAT-01',
            active: true,
            offerTitle: 'Super Battery Deal',
            offerBadge: 'Hot Offer',
            offerPrice: 1499,
            startDate: today,
            expiryDate: nextWeek,
          },
          {
            slot: 2,
            productId: 'PRD-TYR-01',
            active: true,
            offerTitle: 'Grip Tyre Offer',
            offerBadge: 'Tyre Promo',
            offerPrice: null,
            startDate: today,
            expiryDate: nextWeek,
          },
        ],
      }),
    });
    assert.equal(repubRes.status, 200);
    const afterRepubPub = (await (await fetch(`${baseUrl}/api/public/home-offers`)).json()) as {
      offers: Array<Record<string, unknown>>;
    };
    assert.equal(afterRepubPub.offers.length, 2);
    assert.equal(afterRepubPub.offers[1].productName, 'MRF Nylogrip Plus 90/90-12');
    assert.equal(afterRepubPub.offers[1].imageUrl, '/src/assets/images/tyre.png');

    // 9. Verify EXPIRED status handling when published offers expire
    const expiredPutRes = await fetch(`${baseUrl}/api/owner/home-offers`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({
        enabled: true,
        offers: [
          {
            slot: 1,
            productId: 'PRD-BAT-01',
            active: true,
            startDate: addDays(today, -10),
            expiryDate: yesterday,
          },
          {
            slot: 2,
            productId: 'PRD-TYR-01',
            active: true,
            startDate: addDays(today, -10),
            expiryDate: yesterday,
          },
        ],
      }),
    });
    assert.equal(expiredPutRes.status, 200);
    const expiredPutJson = (await expiredPutRes.json()) as { status: string };
    assert.equal(expiredPutJson.status, 'EXPIRED');
    const afterExpiryPub = (await (await fetch(`${baseUrl}/api/public/home-offers`)).json()) as {
      offers: unknown[];
    };
    assert.deepEqual(afterExpiryPub.offers, [], 'Expired offers must not appear publicly');
    console.log('PASS [Lifecycle & Expired Status]: Re-publish and EXPIRED detection verified');

    // 10. Verify Owner products MRP, Retail_Price, Mechanic_Price, Purchase_Price, and Current_Stock are 100% untouched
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
    console.log('PASS [Data Protection]: All product prices and stock counts completely unchanged');

    console.log('ALL HOME PAGE SPECIAL OFFERS PUBLISH/UNPUBLISH TESTS PASSED!');
  } finally {
    proc.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
