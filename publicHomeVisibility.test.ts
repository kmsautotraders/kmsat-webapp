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

const FORBIDDEN_PUBLIC_KEYS = [
  'mrp',
  'MRP',
  'retailPrice',
  'Retail_Price',
  'mechanicPrice',
  'Mechanic_Price',
  'purchasePrice',
  'Purchase_Price',
  'sku',
  'SKU',
  'productId',
  'Product_ID',
  'availableQty',
  'currentStock',
  'Current_Stock',
];

function assertNoPrivateFields(item: Record<string, unknown>, context: string): void {
  for (const key of FORBIDDEN_PUBLIC_KEYS) {
    assert.equal(key in item, false, `${context}: public payload must NEVER contain "${key}"`);
  }
}

async function run() {
  // 1. Static checks: HomeView design preserved with clean header (no login/enquiry buttons in header, no What We Supply card), 3 groups only (no All Categories / Spare Parts on Home), independent language keys, preserved routes & portals
  const homeSrc = fs.readFileSync(path.resolve('src/components/HomeView.tsx'), 'utf8');
  assert(homeSrc.includes('PublicSpecialOffers'), 'HomeView must render PublicSpecialOffers section');
  assert(!homeSrc.includes('PublicProductAvailability'), 'HomeView must NOT display the remaining inventory availability catalog');
  assert(homeSrc.includes('<LanguageToggle portal="home"'), 'HomeView must have independent home Tamil/English toggle');
  assert(homeSrc.includes('<PWAInstallButton compact />'), 'HomeView must preserve Install App button');
  assert(homeSrc.includes('Toggle color theme'), 'HomeView must preserve Dark Mode toggle');
  assert(homeSrc.includes('href="/mechanic-login"'), 'HomeView must include Mechanic Login (/mechanic-login) button');
  assert(homeSrc.includes('href="/customer-login"'), 'HomeView must include Customer Login (/customer-login) button');
  const headerBlock = homeSrc.match(/<header[\s\S]*?<\/header>/)?.[0] || '';
  assert(headerBlock.length > 0, 'HomeView header must exist');
  assert(!/\/customer-login|\/mechanic-login|homeEnquiryBtn/.test(headerBlock), 'HomeView header must NOT contain Customer Login, Mechanic Login, or Spare Parts Enquiry buttons');
  assert(!/homeSupplyHeading|homeCard1Title|homeCard2Title|homeCard3Title|What We Supply/.test(homeSrc), 'HomeView must NOT contain What We Supply section');
  assert(!/OWNER LOGIN|ADMIN LOGIN|STAFF LOGIN|\/management-login|\/kms-owner-access|Select Portal/i.test(homeSrc), 'HomeView must NEVER expose Owner/Admin/Staff login links or portal selector');

  const availSrc = fs.readFileSync(path.resolve('src/components/PublicProductAvailability.tsx'), 'utf8');
  assert(!/availabilityAllCategories|All Categories|spare_parts|groupSpareParts/i.test(availSrc), 'PublicProductAvailability must NOT include All Categories or Spare Parts');

  const custViewSrc = fs.readFileSync(path.resolve('src/components/CustomerView.tsx'), 'utf8');
  const mechViewSrc = fs.readFileSync(path.resolve('src/components/MechanicView.tsx'), 'utf8');
  assert(
    custViewSrc.includes('categories.map') && mechViewSrc.includes("'all'"),
    'Customer and Mechanic portals must preserve full category listings'
  );

  const i18nSrc = fs.readFileSync(path.resolve('src/utils/i18n.ts'), 'utf8');
  for (const key of [
    "home: 'kms_lang_home'",
    "management: 'kms_lang_management'",
    "mechanic: 'kms_lang_mechanic'",
    "customer: 'kms_lang_customer'",
  ]) {
    assert(i18nSrc.includes(key), `Missing independent language storage key ${key}`);
  }

  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');
  for (const route of [
    '/management-login',
    '/owner-dashboard',
    '/admin-dashboard',
    '/staff-dashboard',
    '/mechanic-login',
    '/mechanic-dashboard',
    '/customer-login',
    '/customer-portal',
  ]) {
    assert(appSrc.includes(`'${route}'`), `Missing preserved route ${route}`);
  }

  // 2. Boot isolated server
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-pub-vis-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const port = 3299;
  const baseUrl = `http://127.0.0.1:${port}`;

  const seedStore = {
    PRODUCTS: [
      {
        Product_ID: 'PRD-BAT-01',
        Product_Name: 'Amaron Pro Bike Rider 12V 5Ah',
        SKU: 'AMR-05',
        Category: 'BATTERY',
        Brand: 'Amaron',
        MRP: 1800,
        Retail_Price: 1656,
        Mechanic_Price: 1530,
        Purchase_Price: 1200,
        Current_Stock: 8,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '/src/assets/images/battery.png',
      },
      {
        Product_ID: 'PRD-OIL-01',
        Product_Name: 'Castrol Power1 10W30 Engine Oil',
        SKU: 'OIL-1030',
        Category: 'Engine Oil',
        Brand: 'Castrol',
        MRP: 520,
        Retail_Price: 478.4,
        Mechanic_Price: 442,
        Purchase_Price: 340,
        Current_Stock: 2,
        Minimum_Stock: 3,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'PRD-TYR-01',
        Product_Name: 'MRF Nylogrip Zapper 90/90-12',
        SKU: 'TYR-9090',
        Category: 'TYRE',
        Brand: 'MRF',
        MRP: 1650,
        Retail_Price: 1518,
        Mechanic_Price: 1402.5,
        Purchase_Price: 1120,
        Current_Stock: 0,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'PRD-SPR-01',
        Product_Name: 'Pulsar Clutch Plate Assembly',
        SKU: 'SPR-CLT',
        Category: 'Clutch Parts',
        Brand: 'Bajaj Genuine',
        MRP: 900,
        Retail_Price: 828,
        Mechanic_Price: 765,
        Purchase_Price: 580,
        Current_Stock: 12,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'PRD-INACT-01',
        Product_Name: 'Discontinued Secret Item',
        SKU: 'DISC-01',
        Category: 'Engine Oil',
        Brand: 'HiddenBrand',
        MRP: 999,
        Retail_Price: 919,
        Mechanic_Price: 849,
        Purchase_Price: 500,
        Current_Stock: 5,
        Minimum_Stock: 1,
        Status: 'INACTIVE',
        Image_URL: '',
      },
    ],
    USERS: [
      makeUser({ id: 'U-OWN', username: 'owner_vis', fullName: 'Owner', phone: '9000000001', role: 'OWNER', password: 'OwnerPass!1' }),
      makeUser({ id: 'U-STF', username: 'staff_vis', fullName: 'Staff', phone: '9000000002', role: 'STAFF', password: 'StaffPass!1' }),
      makeUser({ id: 'U-MCH', username: 'mech_vis', fullName: 'Mech', phone: '9000000003', role: 'MECHANIC', password: 'MechPass!1' }),
      makeUser({ id: 'U-CST', username: 'cust_vis', fullName: 'Cust', phone: '9000000004', role: 'CUSTOMER', password: 'CustPass!1', customerCode: 'KMS-C-001' }),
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
  };
  fs.writeFileSync(storePath, JSON.stringify(seedStore, null, 2));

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

    // 3. Unauthenticated /api/public/home-availability check
    const homeRes = await fetch(`${baseUrl}/api/public/home-availability`);
    assert.equal(homeRes.status, 200);
    const homeRawText = await homeRes.text();
    assert(!/1656|1530|1200|828|765|580|Discontinued Secret Item/i.test(homeRawText), 'Raw home JSON must never leak any price or inactive item');
    const homeJson = JSON.parse(homeRawText) as {
      ok: boolean;
      enabled: boolean;
      groups: Array<{ key: string; productCount: number }>;
      products: Array<Record<string, unknown>>;
    };
    assert.equal(homeJson.ok, true);
    assert.equal(homeJson.enabled, true);
    assert.deepEqual(
      homeJson.groups.map((g) => g.key),
      ['amaron_batteries', 'engine_oils', 'two_wheeler_tyres'],
      'Must expose ONLY Amaron Batteries, Engine Oils, and Two-Wheeler Tyres'
    );
    assert.equal(homeJson.products.length, 3, 'Only 3 ACTIVE approved public-group products shown (Spare Parts excluded)');
    assert.equal(
      homeJson.products.some((p) => /Clutch Plate|spare_parts/i.test(`${p.productName} ${p.displayGroup} ${p.category}`)),
      false,
      'Spare Parts must be excluded from Public Home Page availability'
    );
    for (const p of homeJson.products) {
      assertNoPrivateFields(p, 'home-availability');
    }
    const bat = homeJson.products.find((p) => p.displayGroup === 'amaron_batteries');
    const oil = homeJson.products.find((p) => p.displayGroup === 'engine_oils');
    const tyr = homeJson.products.find((p) => p.displayGroup === 'two_wheeler_tyres');
    assert.equal(bat?.availabilityStatus, 'In Stock');
    assert.equal(oil?.availabilityStatus, 'Low Stock');
    assert.equal(tyr?.availabilityStatus, 'Out of Stock');
    console.log('PASS [Public Home Availability]: Active only, 3 approved groups, zero Spare Parts/prices/private fields');

    // 4. Unauthenticated /api/public/products check + /api/customer/products blocked
    const pubUnauth = await fetch(`${baseUrl}/api/public/products`);
    assert.equal(pubUnauth.status, 200);
    const pubUnauthJson = (await pubUnauth.json()) as { authenticated: boolean; products: Array<Record<string, unknown>> };
    assert.equal(pubUnauthJson.authenticated, false);
    assert.equal(pubUnauthJson.products.length, 3, 'Unauthenticated /api/public/products returns only approved public groups');
    for (const p of pubUnauthJson.products) {
      assertNoPrivateFields(p, 'unauthenticated /api/public/products');
    }
    const custUnauth = await fetch(`${baseUrl}/api/customer/products`);
    assert.equal(custUnauth.status, 401, 'Unauthenticated /api/customer/products must return 401');
    console.log('PASS [Public Endpoint Security]: Unauthenticated API returns zero prices and zero Spare Parts');

    // 5. Log in all 4 roles and test backend-enforced price visibility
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

    const ownerHdr = await login('/api/auth/login', 'owner_vis', 'OwnerPass!1', 'MANAGEMENT');
    const staffHdr = await login('/api/auth/login', 'staff_vis', 'StaffPass!1', 'MANAGEMENT');
    const mechHdr = await login('/api/mechanic/login', 'mech_vis', 'MechPass!1');
    const custHdr = await login('/api/auth/login', 'cust_vis', 'CustPass!1', 'CUSTOMER');

    // Customer: MRP + Retail Price ONLY
    const custProdsRes = await fetch(`${baseUrl}/api/customer/products`, { headers: custHdr });
    assert.equal(custProdsRes.status, 200);
    const custProds = (await custProdsRes.json()) as { products: Array<Record<string, unknown>> };
    const custBat = custProds.products.find((p) => p.productId === 'PRD-BAT-01')!;
    assert.equal(custBat.mrp, 1800);
    assert.equal(custBat.retailPrice, 1656);
    assert.equal('mechanicPrice' in custBat, false);
    assert.equal('purchasePrice' in custBat, false);

    // Mechanic: MRP + Retail Price + Mechanic Price (never Purchase)
    const mechProdsRes = await fetch(`${baseUrl}/api/mechanic/products`, { headers: mechHdr });
    assert.equal(mechProdsRes.status, 200);
    const mechProds = (await mechProdsRes.json()) as { products: Array<Record<string, unknown>> };
    const mechBat = mechProds.products.find((p) => p.productId === 'PRD-BAT-01')!;
    assert.equal(mechBat.mrp, 1800);
    assert.equal(mechBat.retailPrice, 1656);
    assert.equal(mechBat.mechanicPrice, 1530);
    assert.equal('purchasePrice' in mechBat, false);

    // Staff: management endpoint follows role permissions (omits Purchase_Price & Mechanic_Price)
    const staffProdsRes = await fetch(`${baseUrl}/api/management/products`, { headers: staffHdr });
    assert.equal(staffProdsRes.status, 200);
    const staffProds = (await staffProdsRes.json()) as { products: Array<Record<string, unknown>> };
    const staffBat = staffProds.products.find((p) => p.Product_ID === 'PRD-BAT-01')!;
    assert.equal(staffBat.MRP, 1800);
    assert.equal(staffBat.Retail_Price, 1656);
    assert.equal('Purchase_Price' in staffBat, false);
    assert.equal('Mechanic_Price' in staffBat, false);

    // Owner: all pricing fields
    const ownerProdsRes = await fetch(`${baseUrl}/api/owner/products`, { headers: ownerHdr });
    assert.equal(ownerProdsRes.status, 200);
    const ownerProds = (await ownerProdsRes.json()) as { products: Array<Record<string, unknown>> };
    const ownerBat = ownerProds.products.find((p) => p.Product_ID === 'PRD-BAT-01')!;
    assert.equal(ownerBat.MRP, 1800);
    assert.equal(ownerBat.Retail_Price, 1656);
    assert.equal(ownerBat.Mechanic_Price, 1530);
    assert.equal(ownerBat.Purchase_Price, 1200);
    console.log('PASS [Backend Role Price Visibility]: Customer, Mechanic, Staff, Owner enforced strictly');

    // 6. Owner visibility control RBAC & functional filtering
    for (const [label, hdr] of [
      ['unauth', {} as Record<string, string>],
      ['customer', custHdr],
      ['mechanic', mechHdr],
      ['staff', staffHdr],
    ] as const) {
      const rGet = await fetch(`${baseUrl}/api/owner/public-visibility`, { headers: hdr });
      assert(rGet.status === 401 || rGet.status === 403, `${label} must be blocked from GET /api/owner/public-visibility`);
      const rPut = await fetch(`${baseUrl}/api/owner/public-visibility`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...hdr },
        body: JSON.stringify({ enabled: false }),
      });
      assert(rPut.status === 401 || rPut.status === 403, `${label} must be blocked from PUT /api/owner/public-visibility`);
    }

    // Owner hides Castrol brand and two_wheeler_tyres group
    const putVis = await fetch(`${baseUrl}/api/owner/public-visibility`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({
        enabled: true,
        hiddenGroups: ['two_wheeler_tyres'],
        hiddenCategories: [],
        hiddenBrands: ['Castrol'],
        maxItemsPerGroup: 12,
      }),
    });
    assert.equal(putVis.status, 200);

    const afterFilterHome = await fetch(`${baseUrl}/api/public/home-availability`);
    const afterFilterJson = (await afterFilterHome.json()) as {
      groups: Array<{ key: string }>;
      products: Array<{ productName: string; brand: string; displayGroup: string }>;
    };
    assert.equal(afterFilterJson.groups.some((g) => g.key === 'two_wheeler_tyres'), false, 'Hidden group omitted');
    assert.equal(afterFilterJson.products.some((p) => p.brand === 'Castrol'), false, 'Hidden brand omitted');
    assert.equal(afterFilterJson.products.some((p) => p.displayGroup === 'two_wheeler_tyres'), false);
    assert.equal(afterFilterJson.products.length, 1, 'Only Amaron Battery remains visible publicly');

    // Authenticated Customer still sees all 4 active products (including Spare Parts)!
    const custStillAll = await fetch(`${baseUrl}/api/customer/products`, { headers: custHdr });
    const custStillJson = (await custStillAll.json()) as { products: Array<{ productId?: string; category?: string }> };
    assert.equal(custStillJson.products.length, 4, 'Hiding from public Home Page must not delete inventory for logged-in Customer');
    assert.equal(custStillJson.products.some((p) => p.category === 'Clutch Parts'), true, 'Customer portal still includes Spare Parts categories');

    // Authenticated Mechanic still sees Spare Parts + Mechanic price!
    const mechStillAll = await fetch(`${baseUrl}/api/mechanic/products`, { headers: mechHdr });
    const mechStillJson = (await mechStillAll.json()) as { products: Array<{ category?: string; mechanicPrice?: number }> };
    assert.equal(mechStillJson.products.length, 4, 'Mechanic portal retains all 4 active products');
    assert.equal(mechStillJson.products.some((p) => p.category === 'Clutch Parts'), true, 'Mechanic portal still includes Spare Parts categories');

    // Owner disables public availability section
    const disableRes = await fetch(`${baseUrl}/api/owner/public-visibility`, {
      method: 'PUT',
      headers: ownerHdr,
      body: JSON.stringify({ enabled: false }),
    });
    assert.equal(disableRes.status, 200);
    const disabledHome = await (await fetch(`${baseUrl}/api/public/home-availability`)).json() as { enabled: boolean; products: unknown[] };
    assert.equal(disabledHome.enabled, false);
    assert.equal(disabledHome.products.length, 0);
    const disabledPub = await (await fetch(`${baseUrl}/api/public/products`)).json() as { products: unknown[] };
    assert.equal(disabledPub.products.length, 0);
    console.log('PASS [Owner Visibility Controls]: RBAC, brand/group/category filtering, and toggle work cleanly');

    console.log('ALL PUBLIC HOME VISIBILITY & BACKEND PRICE ISOLATION TESTS PASSED!');
  } finally {
    proc.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('FAIL:', err);
  process.exit(1);
});
