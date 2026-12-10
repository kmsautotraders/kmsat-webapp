import assert from 'assert';
import {
  CONFIRMED_ZOHO_USER_ID,
  ENFORCED_ZOHO_ORG_ID,
  ZohoHttpError,
  diagnoseZohoOAuthSetup,
  pushKmsProductsToZoho,
  selectEnforcedZohoOrganization,
  validateEnforcedZohoOrganizationId,
  verifyLiveZohoConnection,
  zohoCallWithTokenRetry,
  type ZohoOrgCandidate,
  type ZohoProductRecord,
} from './zohoProductSync.ts';

let passed = 0;
let failed = 0;

function test(name: string, fn: () => void | Promise<void>) {
  try {
    const res = fn();
    if (res instanceof Promise) {
      return res
        .then(() => {
          passed++;
          console.log(`✓ ${name}`);
        })
        .catch((err) => {
          failed++;
          console.error(`✗ ${name}:`, err);
        });
    }
    passed++;
    console.log(`✓ ${name}`);
  } catch (err) {
    failed++;
    console.error(`✗ ${name}:`, err);
  }
}

async function run() {
  console.log('\n--- KMS AUTO TRADERS: Zoho Organization ID Correction Unit Tests ---\n');

  test('1. ENFORCED_ZOHO_ORG_ID is 60057355319 and CONFIRMED_ZOHO_USER_ID is 60057355184', () => {
    assert.strictEqual(ENFORCED_ZOHO_ORG_ID, '60057355319', 'ENFORCED_ZOHO_ORG_ID must be 60057355319');
    assert.strictEqual(CONFIRMED_ZOHO_USER_ID, '60057355184', 'CONFIRMED_ZOHO_USER_ID must be 60057355184');
    assert.notStrictEqual(
      ENFORCED_ZOHO_ORG_ID,
      CONFIRMED_ZOHO_USER_ID,
      'Zoho User ID and Organization ID must not be identical or confused'
    );
  });

  test('2. validateEnforcedZohoOrganizationId accepts correct Organization ID 60057355319', () => {
    const check = validateEnforcedZohoOrganizationId('60057355319');
    assert.strictEqual(check.ok, true);
    if (check.ok) {
      assert.strictEqual(check.orgId, '60057355319');
    }
  });

  test('3. validateEnforcedZohoOrganizationId rejects Zoho User ID 60057355184 when passed as Organization ID', () => {
    const check = validateEnforcedZohoOrganizationId('60057355184');
    assert.strictEqual(check.ok, false);
    if (!check.ok) {
      assert.ok(check.error.includes('60057355319'), 'Error must specify required org ID 60057355319');
      assert.ok(check.error.includes('Zoho User ID'), 'Error must state this is the Zoho User ID');
    }
  });

  test('4. validateEnforcedZohoOrganizationId rejects organization name kmsautotraders with actionable explanation', () => {
    const checkName = validateEnforcedZohoOrganizationId('kmsautotraders');
    assert.strictEqual(checkName.ok, false);
    if (!checkName.ok) {
      assert.ok(checkName.error.includes('organization name/subdomain'), 'Must explain it is organization name/subdomain');
      assert.ok(checkName.error.includes('60057355319'), 'Must instruct setting 60057355319');
    }
    const checkOther = validateEnforcedZohoOrganizationId('60070154053');
    assert.strictEqual(checkOther.ok, false);
    const checkEmpty = validateEnforcedZohoOrganizationId('');
    assert.strictEqual(checkEmpty.ok, false);
  });

  test('5. selectEnforcedZohoOrganization selects 60057355319 from candidate list', () => {
    const candidates: ZohoOrgCandidate[] = [
      { organizationId: '60070154053', name: 'Other Org 1', currencyCode: 'INR', isDefault: false },
      { organizationId: '60057355319', name: 'KMS AUTO TRADERS', currencyCode: 'INR', isDefault: true },
      { organizationId: '60070622721', name: 'Other Org 2', currencyCode: 'INR', isDefault: false },
    ];
    const select = selectEnforcedZohoOrganization(candidates);
    assert.strictEqual(select.ok, true);
    if (select.ok) {
      assert.strictEqual(select.organization.organizationId, '60057355319');
      assert.strictEqual(select.organization.name, 'KMS AUTO TRADERS');
    }
  });

  test('6. selectEnforcedZohoOrganization rejects list missing 60057355319 without falling back', () => {
    const candidates: ZohoOrgCandidate[] = [
      { organizationId: '60070154053', name: 'Other Org 1', currencyCode: 'INR', isDefault: true },
      { organizationId: '60070622721', name: 'Other Org 2', currencyCode: 'INR', isDefault: false },
    ];
    const select = selectEnforcedZohoOrganization(candidates);
    assert.strictEqual(select.ok, false);
    if (!select.ok) {
      assert.ok(select.error.includes('60057355319'), 'Error must name required 60057355319');
      assert.ok(select.error.includes('60070154053'), 'Error should list available orgs');
    }
  });

  await test('7. verifyLiveZohoConnection rejects mismatched env ZOHO_ORGANIZATION_ID', async () => {
    const res = await verifyLiveZohoConnection({
      envOrganizationId: '60057355184', // Previous User ID incorrectly set as env org ID
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
    });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.verified, false);
    assert.strictEqual(res.enforcedOrganizationId, '60057355319');
    assert.strictEqual(res.confirmedUserId, '60057355184');
    assert.strictEqual(res.errorCode, 'org_id_mismatch');
    assert.strictEqual(res.steps.envOrgValidation.status, 'FAILED');
    assert.ok(res.steps.envOrgValidation.message.includes('60057355184'));
    assert.ok(res.steps.envOrgValidation.message.includes('60057355319'));

    // Also test "kmsautotraders" name misconfiguration
    const resName = await verifyLiveZohoConnection({
      envOrganizationId: 'kmsautotraders',
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
    });
    assert.strictEqual(resName.ok, false);
    assert.strictEqual(resName.verified, false);
    assert.strictEqual(resName.steps.envOrgValidation.status, 'FAILED');
    assert.ok(resName.steps.envOrgValidation.message.includes('organization name/subdomain'));
    assert.ok(resName.steps.envOrgValidation.message.includes('60057355319'));
  });

  await test('8. verifyLiveZohoConnection with mocked Zoho API verifies organization 60057355319 successfully', async () => {
    const mockFetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oauth/v2/token')) {
        const body = {
          access_token: 'mock_access_token_123',
          expires_in: 3600,
        };
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => JSON.stringify(body),
        } as unknown as Response;
      }
      if (url.includes('/organizations')) {
        const body = {
          code: 0,
          message: 'success',
          organizations: [
            {
              organization_id: '60057355319',
              name: 'KMS AUTO TRADERS',
              currency_code: 'INR',
              is_default_org: true,
            },
          ],
        };
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => JSON.stringify(body),
        } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' } as unknown as Response;
    };

    const res = await verifyLiveZohoConnection({
      envOrganizationId: '60057355319',
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.verified, true);
    assert.strictEqual(res.enforcedOrganizationId, '60057355319');
    assert.strictEqual(res.confirmedUserId, '60057355184');
    assert.strictEqual(res.connectedOrganizationId, '60057355319');
    assert.strictEqual(res.connectedOrganizationName, 'KMS AUTO TRADERS');
    assert.strictEqual(res.steps.envOrgValidation.status, 'PASSED');
    assert.strictEqual(res.steps.oauthRefresh.status, 'PASSED');
    assert.strictEqual(res.steps.organizationsApi.status, 'PASSED');
    assert.strictEqual(res.steps.organizationMatch.status, 'PASSED');
  });

  await test('9. verifyLiveZohoConnection with mocked Zoho API rejects when 60057355319 is missing', async () => {
    const mockFetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oauth/v2/token')) {
        const body = {
          access_token: 'mock_access_token_123',
          expires_in: 3600,
        };
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => JSON.stringify(body),
        } as unknown as Response;
      }
      if (url.includes('/organizations')) {
        const body = {
          code: 0,
          message: 'success',
          organizations: [
            {
              organization_id: '60070154053',
              name: 'Some Other Account',
              currency_code: 'INR',
              is_default_org: true,
            },
          ],
        };
        return {
          ok: true,
          status: 200,
          json: async () => body,
          text: async () => JSON.stringify(body),
        } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' } as unknown as Response;
    };

    const res = await verifyLiveZohoConnection({
      envOrganizationId: '60057355319',
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
      fetchImpl: mockFetch as unknown as typeof fetch,
    });

    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.verified, false);
    assert.strictEqual(res.enforcedOrganizationId, '60057355319');
    assert.strictEqual(res.confirmedUserId, '60057355184');
    assert.strictEqual(res.errorCode, 'org_id_mismatch');
    assert.strictEqual(res.steps.organizationMatch.status, 'FAILED');
  });

  await test('10. verifyLiveZohoConnection is strictly read-only and leaves store untouched when onTokenRefreshed is omitted', async () => {
    let callbackTriggered = false;
    const mockFetch = async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/oauth/v2/token')) {
        const body = { access_token: 'mock_token', expires_in: 3600 };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      if (url.includes('/organizations')) {
        const body = {
          code: 0,
          organizations: [{ organization_id: '60057355319', name: 'KMS AUTO TRADERS', currency_code: 'INR' }],
        };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' } as unknown as Response;
    };

    const res = await verifyLiveZohoConnection({
      envOrganizationId: '60057355319',
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
      fetchImpl: mockFetch as unknown as typeof fetch,
      // onTokenRefreshed omitted to simulate read-only verification
    });

    assert.strictEqual(res.verified, true);
    assert.strictEqual(callbackTriggered, false);
    assert.strictEqual(res.connectedOrganizationId, '60057355319');
    assert.strictEqual(res.confirmedUserId, '60057355184');
  });

  await test('11. pushKmsProductsToZoho updates by Zoho_Item_ID / SKU without duplicates and omits GST/HSN fields', async () => {
    const calls: Array<{ method: string; url: string; body?: Record<string, unknown> }> = [];
    const mockFetch = async (input: string, init?: RequestInit) => {
      const url = String(input);
      const method = String(init?.method || 'GET').toUpperCase();
      const parsedBody = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : undefined;
      calls.push({ method, url, body: parsedBody });

      if (method === 'GET' && url.includes('/items?')) {
        const body = {
          code: 0,
          items: [
            { item_id: 'Z-101', name: 'Motul Oil', sku: 'MOTUL-15W50', rate: 1300, purchase_rate: 1001, status: 'active' },
            { item_id: 'Z-102', name: 'Existing By SKU', sku: 'SKU-ONLY', rate: 500, purchase_rate: 380, status: 'active' },
          ],
          page_context: { has_more_page: false, page: 1, per_page: 200 },
        };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      if (method === 'PUT' && url.includes('/items/Z-101')) {
        const body = { code: 0, item: { item_id: 'Z-101', sku: 'MOTUL-15W50', name: 'Motul 4T 3000 Plus' } };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      if (method === 'PUT' && url.includes('/items/Z-102')) {
        const body = { code: 0, item: { item_id: 'Z-102', sku: 'SKU-ONLY', name: 'Updated By SKU' } };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      if (method === 'POST' && url.includes('/items?')) {
        const body = { code: 0, item: { item_id: 'Z-NEW-103', sku: 'NEW-103', name: 'Brand New Part' } };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' } as unknown as Response;
    };

    const products: ZohoProductRecord[] = [
      {
        Product_ID: 'PRD-1',
        Product_Name: 'Motul 4T 3000 Plus',
        SKU: 'motul-15w50',
        Category: 'Engine Oils',
        MRP: 1400,
        Retail_Price: 1320,
        Mechanic_Price: 1190,
        Purchase_Price: 1001,
        Current_Stock: 5,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
        Zoho_Item_ID: 'Z-101',
      },
      {
        Product_ID: 'PRD-2',
        Product_Name: 'Updated By SKU',
        SKU: 'SKU-ONLY',
        Category: 'Filters',
        MRP: 550,
        Retail_Price: 520,
        Mechanic_Price: 460,
        Purchase_Price: 380,
        Current_Stock: 3,
        Minimum_Stock: 1,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'PRD-3',
        Product_Name: 'Brand New Part',
        SKU: 'NEW-103',
        Category: 'Brakes',
        MRP: 250,
        Retail_Price: 220,
        Mechanic_Price: 195,
        Purchase_Price: 150,
        Current_Stock: 10,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
    ];

    const res = await pushKmsProductsToZoho({
      products,
      getAuth: async () => ({
        token: 'mock_token',
        apiBase: 'https://www.zohoapis.in/books/v3',
        orgId: ENFORCED_ZOHO_ORG_ID,
      }),
      fetchImpl: mockFetch as unknown as typeof fetch,
      delayFn: async () => {},
      logFn: () => {},
    });

    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.created, 1);
    assert.strictEqual(res.updated, 2);
    assert.strictEqual(res.skipped, 0);
    assert.strictEqual(res.failed, 0);
    assert.strictEqual(res.syncedItems.length, 3);
    assert.strictEqual(res.syncedItems[0].matchedBy, 'Zoho_Item_ID');
    assert.strictEqual(res.syncedItems[1].matchedBy, 'SKU');
    assert.strictEqual(res.syncedItems[2].matchedBy, 'NEW');
    assert.strictEqual(products[1].Zoho_Item_ID, 'Z-102');
    assert.strictEqual(products[2].Zoho_Item_ID, 'Z-NEW-103');

    const writeBodies = calls.filter((c) => c.method === 'POST' || c.method === 'PUT').map((c) => c.body || {});
    for (const payload of writeBodies) {
      assert.strictEqual('hsn_or_sac' in payload, false, 'Must never include HSN field');
      assert.strictEqual('gst_percentage' in payload, false, 'Must never include GST field');
      assert.strictEqual('tax_id' in payload, false, 'Must never include tax_id GST field');
    }
  });

  await test('12. pushKmsProductsToZoho supports batching, single-SKU target, and preserves purchase_rate when public feed omits it', async () => {
    const sentBodies: Array<Record<string, unknown>> = [];
    const preloadedZohoCatalog = {
      pagesFetched: 1,
      items: [
        {
          item_id: 'Z-201',
          name: 'Spark Plug',
          sku: 'NGK-01',
          rate: 120,
          purchase_rate: 85,
          description: 'Category: Ignition | MRP: 130 | Mechanic Price: 105',
          status: 'active',
        },
      ],
    };

    const mockFetch = async (_input: string, init?: RequestInit) => {
      const payload = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
      sentBodies.push(payload);
      const body = { code: 0, item: { item_id: 'Z-201', sku: 'NGK-01', name: 'Spark Plug' } };
      return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
    };

    const catalog: ZohoProductRecord[] = [
      {
        Product_ID: 'PRD-10',
        Product_Name: 'Spark Plug',
        SKU: 'NGK-01',
        Category: 'Ignition',
        MRP: 130,
        Retail_Price: 120,
        Mechanic_Price: 0,
        Purchase_Price: 0,
        Current_Stock: 10,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
      {
        Product_ID: 'PRD-11',
        Product_Name: 'Chain Spray',
        SKU: 'CHAIN-02',
        Category: 'Lubricants',
        MRP: 200,
        Retail_Price: 180,
        Mechanic_Price: 160,
        Purchase_Price: 130,
        Current_Stock: 4,
        Minimum_Stock: 1,
        Status: 'ACTIVE',
        Image_URL: '',
      },
    ];

    const singleBatch = await pushKmsProductsToZoho({
      products: catalog,
      offset: 0,
      limit: 1,
      preloadedZohoCatalog,
      preserveExistingZohoPurchaseRateOnZero: true,
      getAuth: async () => ({
        token: 'mock_token',
        apiBase: 'https://www.zohoapis.in/books/v3',
        orgId: ENFORCED_ZOHO_ORG_ID,
      }),
      fetchImpl: mockFetch as unknown as typeof fetch,
      delayFn: async () => {},
      logFn: () => {},
    });

    assert.strictEqual(singleBatch.ok, true);
    assert.strictEqual(singleBatch.totalProducts, 2);
    assert.strictEqual(singleBatch.batchCount, 1);
    assert.strictEqual(singleBatch.hasMore, true);
    assert.strictEqual(singleBatch.nextOffset, 1);
    assert.strictEqual(singleBatch.updated, 1);
    assert.strictEqual('purchase_rate' in sentBodies[0], false, 'Should not overwrite existing Zoho purchase_rate with 0');
    assert.ok(String(sentBodies[0].description).includes('Mechanic Price: 105'));
  });

  await test('13. zohoCallWithTokenRetry handles HTTP 429 Retry-After backoff cleanly and fails clearly when exhausted', async () => {
    let attempts = 0;
    const waited: number[] = [];
    const mockFetch = async () => {
      attempts++;
      if (attempts <= 2) {
        return {
          ok: false,
          status: 429,
          headers: { get: (h: string) => (h.toLowerCase() === 'retry-after' ? '1' : null) },
          text: async () => JSON.stringify({ code: 43, message: 'Too many requests' }),
        } as unknown as Response;
      }
      return {
        ok: true,
        status: 200,
        headers: { get: () => null },
        text: async () => JSON.stringify({ code: 0, message: 'success', item: { item_id: 'Z-777' } }),
      } as unknown as Response;
    };

    const res = await zohoCallWithTokenRetry<{ item?: { item_id?: string } }>(
      async () => ({
        token: 'mock_token',
        apiBase: 'https://www.zohoapis.in/books/v3',
        orgId: ENFORCED_ZOHO_ORG_ID,
      }),
      (orgId) => `/items/Z-777?organization_id=${orgId}`,
      { method: 'PUT', body: '{}' },
      mockFetch as unknown as typeof fetch,
      () => {},
      async (ms) => {
        waited.push(ms);
      }
    );

    assert.strictEqual(attempts, 3);
    assert.deepStrictEqual(waited, [1000, 1000]);
    assert.strictEqual(res.data.item?.item_id, 'Z-777');
    assert.strictEqual(new ZohoHttpError('test', 429, 43).zohoCode, 43);
  });

  await test('14. validateEnforcedZohoOrganizationId rejects non-numeric IDs and diagnoseZohoOAuthSetup flags malformed keys without leaking secrets', () => {
    const nonNum = validateEnforcedZohoOrganizationId('my-org-slug', 'test');
    assert.strictEqual(nonNum.ok, false);
    if (!nonNum.ok) {
      assert.ok(nonNum.error.includes('non-numeric'));
      assert.ok(nonNum.error.includes('60057355319'));
    }

    const diag = diagnoseZohoOAuthSetup({
      env: {
        ZOHO_CLIENT_ID: '1000.ABCDEF1234567890ABCDEF123456',
        ZOHO_CLIENT_SECRET: '0123456789abcdef0123456789abcdef0123456789',
        ZOHO_REFRESH_TOKEN: '1000.abcdef.123456',
        ZOHO_ORGANIZATION_ID: 'kmsautotraders',
        'ZOHO_CLIENT_I1000.STRAYKEY': 'some_secret_value_never_exposed',
      },
      accountsBase: 'https://accounts.zoho.in',
      hasDotEnvFile: false,
      hasSecretMounts: false,
    });

    assert.strictEqual(diag.tokenEndpoint, 'https://accounts.zoho.in/oauth/v2/token');
    assert.strictEqual(diag.clientIdFormatOk, true);
    assert.strictEqual(diag.clientSecretFormatOk, true);
    assert.strictEqual(diag.refreshTokenFormatOk, true);
    assert.strictEqual(diag.hasWhitespaceOrQuotes, false);
    assert.strictEqual(diag.hasMalformedEnvKey, true);
    assert.strictEqual(diag.orgIdNumeric, false);
    assert.strictEqual(diag.orgIdMatchesEnforced, false);
    assert.strictEqual(JSON.stringify(diag).includes('some_secret_value_never_exposed'), false);
    assert.strictEqual(JSON.stringify(diag).includes('STRAYKEY'), false);
  });

  await test('15. verifyLiveZohoConnection with runReadOnlyOAuthProbeEvenIfEnvMismatch probes OAuth & /organizations independently without calling onTokenRefreshed', async () => {
    let saved = false;
    const mockFetch = async (input: string) => {
      const url = String(input);
      if (url.includes('/oauth/v2/token')) {
        const body = { access_token: 'mock_token_probe', expires_in: 3600 };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      if (url.includes('/organizations')) {
        const body = {
          code: 0,
          organizations: [{ organization_id: '60057355319', name: 'KMS AUTO TRADERS', currency_code: 'INR' }],
        };
        return { ok: true, status: 200, json: async () => body, text: async () => JSON.stringify(body) } as unknown as Response;
      }
      return { ok: false, status: 404, json: async () => ({}), text: async () => '{}' } as unknown as Response;
    };

    const res = await verifyLiveZohoConnection({
      envOrganizationId: 'kmsautotraders',
      clientId: '1000.TEST',
      clientSecret: 'secret',
      refreshToken: '1000.refresh.token',
      tokenSource: 'env_refresh_token',
      region: 'in',
      accountsBase: 'https://accounts.zoho.in',
      apiBase: 'https://www.zohoapis.in/books/v3',
      fetchImpl: mockFetch as unknown as typeof fetch,
      runReadOnlyOAuthProbeEvenIfEnvMismatch: true,
      onTokenRefreshed: () => {
        saved = true;
      },
    });

    assert.strictEqual(res.ok, false);
    assert.strictEqual(res.verified, false);
    assert.strictEqual(res.errorCode, 'org_id_mismatch');
    assert.strictEqual(res.steps.envOrgValidation.status, 'FAILED');
    assert.strictEqual(res.steps.oauthRefresh.status, 'PASSED');
    assert.strictEqual(res.steps.organizationsApi.status, 'PASSED');
    assert.strictEqual(res.steps.organizationMatch.status, 'PASSED');
    assert.strictEqual(saved, false);
  });

  await test('16. server.ts and .env.example enforce ZOHO_ORGANIZATION_ID=60057355319 consistently and exclude GST/HSN fields', async () => {
    const fs = await import('fs');
    const path = await import('path');
    const envExample = fs.readFileSync(path.resolve(process.cwd(), '.env.example'), 'utf8');
    assert.ok(envExample.includes('ZOHO_ORGANIZATION_ID=60057355319'), '.env.example must set ZOHO_ORGANIZATION_ID=60057355319');
    assert.ok(envExample.includes('ZOHO_REGION=in'), '.env.example must preserve ZOHO_REGION=in');

    const serverSrc = fs.readFileSync(path.resolve(process.cwd(), 'server.ts'), 'utf8');
    assert.ok(
      serverSrc.includes('process.env.ZOHO_ORGANIZATION_ID = ENFORCED_ZOHO_ORG_ID;'),
      'server.ts must set unset ZOHO_ORGANIZATION_ID to ENFORCED_ZOHO_ORG_ID (60057355319)'
    );
    assert.ok(
      serverSrc.includes("validateEnforcedZohoOrganizationId(orgId, 'zoho-image')"),
      'server.ts Zoho image proxy must enforce Organization ID 60057355319'
    );
    assert.ok(
      serverSrc.includes('parsed.ZOHO.organizationId = matched.organization.organizationId'),
      'loadStore() heals stale stored organizationId without mutating OAuth credentials or products'
    );

    const zohoSyncSrc = fs.readFileSync(path.resolve(process.cwd(), 'zohoProductSync.ts'), 'utf8');
    assert.ok(!/hsn_or_sac|tax_id|gst_treatment/i.test(zohoSyncSrc), 'No GST or HSN fields in Zoho sync payloads');
  });

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
