import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  atomicWriteJsonFile,
  preserveNewerDiskSettings,
  saveAuthoritativeSettings,
  validateAndNormalizeAppsScriptUrl,
  type StoreWithSettingsShape,
} from './appsScriptSettings.ts';

const OLD_URL =
  'https://script.google.com/macros/s/AKfycbwUZLK80Y-X19iU11tb4--lhj6NIJ5qtn9-Noq0XaErJs97MQXvrUyWNUxg30GOz0VLTA/exec';
const NEW_URL =
  'https://script.google.com/macros/s/AKfycbxQIHTnsirUysuKt4wSwwqYMA8_gPaLDxFbKvkgmtocW3t-qTe-8UgJAHcKNcsr3Vnl/exec';

interface TestStore extends StoreWithSettingsShape {
  PRODUCTS: Array<{ Product_ID: string; SKU: string }>;
  USERS: Array<{ User_ID: string }>;
}

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-settings-test-'));
const tmpStorePath = path.join(tmpDir, 'kms_store.json');

try {
  // 1. Validate & normalize Apps Script URLs
  const validNew = validateAndNormalizeAppsScriptUrl(`${NEW_URL}?page=api&action=health`);
  assert.equal(validNew.ok, true);
  if (validNew.ok) {
    assert.equal(validNew.normalizedUrl, NEW_URL);
  }

  const badDev = validateAndNormalizeAppsScriptUrl(NEW_URL.replace('/exec', '/dev'));
  assert.equal(badDev.ok, false);

  const badSheet = validateAndNormalizeAppsScriptUrl('https://docs.google.com/spreadsheets/d/123/edit');
  assert.equal(badSheet.ok, false);

  // 2. Seed initial store with old URL + sample product (preserve products!)
  const initialStore: TestStore = {
    PRODUCTS: [{ Product_ID: 'PRD-1', SKU: 'SKB0366' }],
    USERS: [{ User_ID: 'USR-1' }],
    SETTINGS: {
      businessName: 'KMS AUTO TRADERS',
      subtitle: 'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM',
      currency: 'INR',
      appsScriptUrl: OLD_URL,
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
      settingsVersion: 1,
      updatedAt: '2026-12-07T00:00:00.000Z',
    },
  };
  atomicWriteJsonFile(tmpStorePath, initialStore);

  const loadLatestStore = (): TestStore =>
    JSON.parse(fs.readFileSync(tmpStorePath, 'utf8')) as TestStore;

  // Simulate an in-flight slow request that read the store BEFORE the settings save
  const staleInFlightSnapshot = loadLatestStore();

  // 3. Authoritative save updates to NEW_URL and preserves products/users
  const saved = saveAuthoritativeSettings({
    storePath: tmpStorePath,
    loadLatestStore,
    appsScriptUrl: `${NEW_URL}  `,
  });
  assert.equal(saved.ok, true);
  if (saved.ok) {
    assert.equal(saved.settings.appsScriptUrl, NEW_URL);
    assert.equal(saved.previousAppsScriptUrl, OLD_URL);
    assert.equal(saved.urlChanged, true);
    assert.equal(saved.settings.settingsVersion, 2);
  }

  // Simulate "reopen / reload": fresh read from disk must return NEW_URL
  const reloaded1 = loadLatestStore();
  assert.equal(reloaded1.SETTINGS.appsScriptUrl, NEW_URL);
  assert.equal(reloaded1.PRODUCTS.length, 1);
  assert.equal(reloaded1.PRODUCTS[0].SKU, 'SKB0366');

  // 4. Slow concurrent handler finishing later must NEVER overwrite NEW_URL back to OLD_URL
  staleInFlightSnapshot.PRODUCTS.push({ Product_ID: 'PRD-2', SKU: 'TEST-SKU' });
  const protectedSnapshot = preserveNewerDiskSettings(tmpStorePath, staleInFlightSnapshot);
  atomicWriteJsonFile(tmpStorePath, protectedSnapshot);

  const reloaded2 = loadLatestStore();
  assert.equal(
    reloaded2.SETTINGS.appsScriptUrl,
    NEW_URL,
    'Concurrent stale saveStore must not revert authoritative appsScriptUrl'
  );
  assert.equal(reloaded2.PRODUCTS.length, 2);

  // 5. Partial points-only save (appsScriptUrl omitted) preserves NEW_URL
  const savedPointsOnly = saveAuthoritativeSettings({
    storePath: tmpStorePath,
    loadLatestStore,
    customerPointsPer100: 2,
  });
  assert.equal(savedPointsOnly.ok, true);
  if (savedPointsOnly.ok) {
    assert.equal(savedPointsOnly.settings.appsScriptUrl, NEW_URL);
    assert.equal(savedPointsOnly.settings.customerPointsPer100, 2);
    assert.equal(savedPointsOnly.urlChanged, false);
  }

  // 6. Structural verification of server.ts & OwnerView.tsx
  const serverSource = fs.readFileSync(path.resolve('./server.ts'), 'utf8');
  assert.ok(serverSource.includes('preserveNewerDiskSettings(STORE_PATH,'));
  assert.ok(serverSource.includes('saveAuthoritativeSettings({'));
  assert.ok(serverSource.includes('invalidateAllAppsScriptCachesForUrlChange('));

  const ownerViewSource = fs.readFileSync(path.resolve('./src/components/OwnerView.tsx'), 'utf8');
  assert.ok(ownerViewSource.includes('refreshSettingsFromServer'));
  assert.ok(ownerViewSource.includes("else if (tab === 'users')"));
  assert.ok(ownerViewSource.includes('persistAppsScriptUrlToServer'));

  console.log('All Apps Script URL authoritative persistence tests passed!');
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
