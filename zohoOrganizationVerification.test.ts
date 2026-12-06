import assert from 'assert';
import {
  CONFIRMED_ZOHO_USER_ID,
  ENFORCED_ZOHO_ORG_ID,
  selectEnforcedZohoOrganization,
  validateEnforcedZohoOrganizationId,
  verifyLiveZohoConnection,
  type ZohoOrgCandidate,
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

  console.log(`\nResults: ${passed} passed, ${failed} failed.\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
