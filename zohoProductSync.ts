export const ENFORCED_ZOHO_ORG_ID = '60057355319';
export const CONFIRMED_ZOHO_USER_ID = '60057355184';

export interface ZohoProductRecord {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
  Zoho_Item_ID?: string;
}

export interface ZohoStockMovementEntry {
  Movement_ID: string;
  Date: string;
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Movement_Type: 'OPENING' | 'PURCHASE' | 'SALE' | 'ADJUSTMENT';
  Reference_ID: string;
  Qty_Change: number;
  Stock_Before: number;
  Stock_After: number;
  Notes: string;
  Performed_By: string;
}

export interface ZohoRawItemPayload {
  item_id?: string;
  name?: string;
  sku?: string;
  category_name?: string;
  brand?: string;
  manufacturer?: string;
  description?: string;
  rate?: number;
  purchase_rate?: number;
  stock_on_hand?: number;
  available_stock?: number;
  reorder_level?: number;
  status?: string;
  image_name?: string;
  image_document_id?: string;
  custom_field_hash?: Record<string, unknown>;
  custom_fields?: Array<{ api_name?: string; label?: string; value?: unknown }>;
}

export interface ApprovedImportFields {
  retailPrice: boolean;
  mechanicPrice: boolean;
  purchasePrice: boolean;
  currentStock: boolean;
  minimumStock: boolean;
  imageUrl: boolean;
}

export const DEFAULT_APPROVED_IMPORT_FIELDS: ApprovedImportFields = {
  retailPrice: false,
  mechanicPrice: false,
  purchasePrice: false,
  currentStock: false,
  minimumStock: false,
  imageUrl: false,
};

export type ProtectedImportFieldKey = keyof ApprovedImportFields;

export interface ZohoOrgCandidate {
  organizationId: string;
  name: string;
  currencyCode?: string;
  isDefault?: boolean;
}

export interface ZohoAuthContext {
  token: string;
  apiBase: string;
  orgId: string;
}

export type FetchLike = (input: string, init?: RequestInit) => Promise<Response>;

export class ZohoHttpError extends Error {
  status: number;
  zohoCode?: number;
  retryAfterMs?: number;

  constructor(message: string, status: number, zohoCode?: number, retryAfterMs?: number) {
    super(message);
    this.name = 'ZohoHttpError';
    this.status = status;
    this.zohoCode = zohoCode;
    this.retryAfterMs = retryAfterMs;
  }
}

export function parseRetryAfterHeaderMs(retryAfterHeader: string | null | undefined): number | undefined {
  const raw = String(retryAfterHeader || '').trim();
  if (!raw) return undefined;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(60_000, Math.max(250, Math.round(seconds * 1000)));
  }
  const parsedDate = Date.parse(raw);
  if (Number.isFinite(parsedDate)) {
    const diff = parsedDate - Date.now();
    if (diff > 0) return Math.min(60_000, Math.max(250, diff));
  }
  return undefined;
}

export function isZohoRateLimitError(err: unknown): err is ZohoHttpError {
  if (!(err instanceof ZohoHttpError)) return false;
  if (err.status === 429 || err.status === 503) return true;
  if (err.zohoCode !== undefined && [43, 44, 45].includes(err.zohoCode)) return true;
  return /rate\s*limit|too\s*many\s*requests|throttle|exceeded.*limit/i.test(err.message);
}

export function sanitizeZohoText(input: unknown): string {
  return String(input || '')
    .replace(/Zoho-oauthtoken\s+[A-Za-z0-9._-]+/gi, 'Zoho-oauthtoken [REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/(access_token|refresh_token|client_secret|password)=([^&\s]+)/gi, '$1=[REDACTED]')
    .replace(/1000\.[A-Za-z0-9._-]+/g, '[REDACTED_ZOHO_TOKEN]');
}

export function stripOrgQueryForLog(pathWithQuery: string): string {
  return sanitizeZohoText(pathWithQuery).split('?')[0];
}

export function validateEnforcedZohoOrganizationId(
  orgId: unknown,
  context = 'Zoho Books API'
): { ok: true; orgId: string } | { ok: false; error: string } {
  const cleaned = String(orgId || '').trim();
  if (!cleaned) {
    return {
      ok: false,
      error: `Zoho Organization ID mismatch (${context}): required Organization ID is ${ENFORCED_ZOHO_ORG_ID}, but none is configured. Connect Zoho Books and authorize organization ${ENFORCED_ZOHO_ORG_ID}.`,
    };
  }
  if (cleaned !== ENFORCED_ZOHO_ORG_ID) {
    if (cleaned.toLowerCase() === 'kmsautotraders') {
      return {
        ok: false,
        error: `Zoho Organization ID mismatch (${context}): configured value "kmsautotraders" is a non-numeric organization name/subdomain, not the numeric Zoho Books Organization ID. The required numeric Organization ID is ${ENFORCED_ZOHO_ORG_ID}. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run environment variables.`,
      };
    }
    if (!/^\d+$/.test(cleaned)) {
      return {
        ok: false,
        error: `Zoho Organization ID mismatch (${context}): configured value "${cleaned}" is non-numeric. A numeric Zoho Books Organization ID (${ENFORCED_ZOHO_ORG_ID}) is required. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run environment variables.`,
      };
    }
    if (cleaned === CONFIRMED_ZOHO_USER_ID) {
      return {
        ok: false,
        error: `Zoho Organization ID mismatch (${context}): configured value "${cleaned}" is the Zoho User ID (60057355184), not the Organization ID. The required Zoho Books Organization ID is ${ENFORCED_ZOHO_ORG_ID}. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run environment variables.`,
      };
    }
    return {
      ok: false,
      error: `Zoho Organization ID mismatch (${context}): configured Organization ID "${cleaned}" does not match required Organization ID ${ENFORCED_ZOHO_ORG_ID}. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run environment variables and reconnect Zoho Books.`,
    };
  }
  return { ok: true, orgId: ENFORCED_ZOHO_ORG_ID };
}

export interface ZohoOAuthConfigDiagnostics {
  credentialSource: string;
  tokenEndpoint: string;
  clientIdPresent: boolean;
  clientIdFormatOk: boolean;
  clientSecretPresent: boolean;
  clientSecretFormatOk: boolean;
  refreshTokenPresent: boolean;
  refreshTokenFormatOk: boolean;
  hasWhitespaceOrQuotes: boolean;
  hasMalformedEnvKey: boolean;
  orgIdPresent: boolean;
  orgIdNumeric: boolean;
  orgIdMatchesEnforced: boolean;
}

export function diagnoseZohoOAuthSetup(opts: {
  env: Record<string, string | undefined>;
  accountsBase: string;
  hasDotEnvFile?: boolean;
  hasSecretMounts?: boolean;
  storedRefreshToken?: string;
}): ZohoOAuthConfigDiagnostics {
  const rawCid = opts.env.ZOHO_CLIENT_ID ?? '';
  const rawCsec = opts.env.ZOHO_CLIENT_SECRET ?? '';
  const rawRtok = opts.storedRefreshToken || opts.env.ZOHO_REFRESH_TOKEN || '';
  const rawOrg = opts.env.ZOHO_ORGANIZATION_ID ?? '';

  const cid = rawCid.trim();
  const csec = rawCsec.trim();
  const rtok = rawRtok.trim();
  const org = rawOrg.trim();

  const hasWsOrQuotes = (v: string) =>
    v.length !== v.trim().length || /\s/.test(v.trim()) || /^["']|["']$/.test(v.trim());

  const hasMalformedEnvKey = Object.keys(opts.env).some(
    (k) =>
      k.startsWith('ZOHO_CLIENT_') &&
      k !== 'ZOHO_CLIENT_ID' &&
      k !== 'ZOHO_CLIENT_SECRET'
  );

  const credentialSource = opts.hasSecretMounts
    ? 'Cloud Run Secret Manager mount + process.env'
    : opts.hasDotEnvFile
      ? '.env file + process.env'
      : 'Cloud Run environment variables (process.env)';

  return {
    credentialSource,
    tokenEndpoint: `${opts.accountsBase.replace(/\/+$/, '')}/oauth/v2/token`,
    clientIdPresent: Boolean(cid),
    clientIdFormatOk: /^1000\.[A-Za-z0-9]{20,40}$/.test(cid),
    clientSecretPresent: Boolean(csec),
    clientSecretFormatOk: /^[0-9A-Za-z]{32,64}$/.test(csec),
    refreshTokenPresent: Boolean(rtok),
    refreshTokenFormatOk: /^1000\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(rtok),
    hasWhitespaceOrQuotes:
      hasWsOrQuotes(rawCid) || hasWsOrQuotes(rawCsec) || hasWsOrQuotes(rawRtok) || hasWsOrQuotes(rawOrg),
    hasMalformedEnvKey,
    orgIdPresent: Boolean(org),
    orgIdNumeric: /^\d+$/.test(org),
    orgIdMatchesEnforced: org === ENFORCED_ZOHO_ORG_ID,
  };
}

export function selectEnforcedZohoOrganization(
  organizations: ZohoOrgCandidate[]
): { ok: true; organization: ZohoOrgCandidate } | { ok: false; error: string } {
  const exact = organizations.find((o) => o.organizationId.trim() === ENFORCED_ZOHO_ORG_ID);
  if (!exact) {
    const foundSummary =
      organizations.length > 0
        ? organizations.map((o) => `${o.name} (${o.organizationId})`).join(', ')
        : 'none';
    return {
      ok: false,
      error: `Zoho Organization ID mismatch: required Organization ID ${ENFORCED_ZOHO_ORG_ID} was not found on this Zoho Books account (available: ${foundSummary}). Reconnect using the Zoho account linked to ${ENFORCED_ZOHO_ORG_ID}.`,
    };
  }
  return { ok: true, organization: exact };
}

export async function zohoRequestWithSanitizedLog<T = Record<string, unknown>>(
  apiBase: string,
  pathWithQuery: string,
  token: string,
  init?: RequestInit,
  fetchImpl: FetchLike = fetch,
  logFn: (line: string) => void = (line) => console.info(line)
): Promise<T> {
  const method = String(init?.method || 'GET').toUpperCase();
  const safeEndpoint = stripOrgQueryForLog(pathWithQuery);
  const [rawEndpoint, rawQuery = ''] = pathWithQuery.split('?');
  const normalizedEndpoint = rawEndpoint.replace(/\/+$/, '');
  const isOrgDiscoveryEndpoint = normalizedEndpoint === '/organizations';

  let logOrgLabel = 'organizations-list';
  if (!isOrgDiscoveryEndpoint) {
    const queryOrgId = new URLSearchParams(rawQuery).get('organization_id');
    const orgGuard = validateEnforcedZohoOrganizationId(queryOrgId, `Zoho API ${safeEndpoint}`);
    if (!orgGuard.ok) {
      throw new ZohoHttpError(orgGuard.error, 400);
    }
    logOrgLabel = orgGuard.orgId;
  }

  const resp = await fetchImpl(`${apiBase}${pathWithQuery}`, {
    ...init,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  let rawText = '';
  try {
    rawText = await resp.text();
  } catch {
    rawText = '';
  }

  let data: ({ code?: number; message?: string } & T) | null = null;
  if (rawText.trim()) {
    try {
      data = JSON.parse(rawText) as { code?: number; message?: string } & T;
    } catch {
      data = null;
    }
  }

  const zohoCode = data?.code;
  const zohoMsg = sanitizeZohoText(
    data?.message || (resp.ok ? 'ok' : rawText.slice(0, 180) || `HTTP ${resp.status}`)
  );
  const retryAfterMs = parseRetryAfterHeaderMs(
    typeof resp.headers?.get === 'function' ? resp.headers.get('retry-after') : undefined
  );

  logFn(
    `[ZOHO API] ${method} ${safeEndpoint} org=${logOrgLabel} -> status=${resp.status} code=${zohoCode ?? 'n/a'} message="${zohoMsg}"`
  );

  if (!resp.ok || !data || (data.code !== undefined && data.code !== 0)) {
    throw new ZohoHttpError(
      zohoMsg || `Zoho Books API error (${resp.status})`,
      resp.status,
      zohoCode,
      retryAfterMs
    );
  }

  return data;
}

export async function zohoCallWithTokenRetry<T>(
  getAuth: (forceRefresh?: boolean) => Promise<ZohoAuthContext>,
  buildPath: (orgId: string) => string,
  init?: RequestInit,
  fetchImpl: FetchLike = fetch,
  logFn?: (line: string) => void,
  delayFn: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
): Promise<{ data: T; auth: ZohoAuthContext; retriedToken: boolean }> {
  let auth = await getAuth(false);
  const orgCheck = validateEnforcedZohoOrganizationId(auth.orgId);
  if (!orgCheck.ok) {
    throw new Error(orgCheck.error);
  }

  let retriedToken = false;
  let rateLimitRetries = 0;

  while (true) {
    try {
      const data = await zohoRequestWithSanitizedLog<T>(
        auth.apiBase,
        buildPath(auth.orgId),
        auth.token,
        init,
        fetchImpl,
        logFn
      );
      return { data, auth, retriedToken };
    } catch (err) {
      if (err instanceof ZohoHttpError && (err.status === 401 || err.zohoCode === 57) && !retriedToken) {
        auth = await getAuth(true);
        const retryOrgCheck = validateEnforcedZohoOrganizationId(auth.orgId, 'after token refresh');
        if (!retryOrgCheck.ok) {
          throw new Error(retryOrgCheck.error);
        }
        retriedToken = true;
        continue;
      }
      if (isZohoRateLimitError(err) && rateLimitRetries < 4) {
        rateLimitRetries++;
        const backoffMs = err.retryAfterMs ?? Math.min(16_000, 1000 * Math.pow(2, rateLimitRetries - 1));
        if (logFn) {
          logFn(
            `[ZOHO API] Rate limit / transient throttle (status=${err.status}, code=${err.zohoCode ?? 'n/a'}); retry #${rateLimitRetries} in ${backoffMs}ms`
          );
        }
        await delayFn(backoffMs);
        continue;
      }
      throw err;
    }
  }
}

async function fetchPaginatedZohoItemQuery(
  getAuth: (forceRefresh?: boolean) => Promise<ZohoAuthContext>,
  filterBy: 'Status.All' | 'Status.Active' | 'Status.Inactive' | null,
  fetchImpl: FetchLike = fetch,
  logFn?: (line: string) => void
): Promise<{ items: ZohoRawItemPayload[]; pagesFetched: number; orgId: string; tokenRefreshed: boolean }> {
  const items: ZohoRawItemPayload[] = [];
  const seenItemIds = new Set<string>();
  const seenPageSignatures = new Set<string>();
  let page = 1;
  let hasMore = true;
  let pagesFetched = 0;
  let tokenRefreshed = false;
  let resolvedOrgId = ENFORCED_ZOHO_ORG_ID;

  while (hasMore) {
    const currentPage = page;
    const filterParam = filterBy ? `&filter_by=${encodeURIComponent(filterBy)}` : '';
    const { data: listRes, auth, retriedToken } = await zohoCallWithTokenRetry<{
      items?: ZohoRawItemPayload[];
      page_context?: { has_more_page?: boolean; page?: number; per_page?: number };
    }>(
      getAuth,
      (orgId) => `/items?organization_id=${encodeURIComponent(orgId)}${filterParam}&page=${currentPage}&per_page=200`,
      undefined,
      fetchImpl,
      logFn
    );

    if (retriedToken) tokenRefreshed = true;
    resolvedOrgId = auth.orgId;
    pagesFetched++;

    const pageItems = Array.isArray(listRes.items) ? listRes.items : [];
    if (pageItems.length === 0) {
      hasMore = false;
      break;
    }

    const pageSig = pageItems.map((it) => String(it.item_id || it.sku || it.name || '')).join('|');
    if (pageSig && seenPageSignatures.has(pageSig)) {
      // Infinite-loop guard if Zoho repeats an identical page payload
      hasMore = false;
      break;
    }
    if (pageSig) seenPageSignatures.add(pageSig);

    for (const item of pageItems) {
      const id = String(item.item_id || '').trim();
      if (id) {
        if (seenItemIds.has(id)) continue;
        seenItemIds.add(id);
      }
      items.push(item);
    }

    hasMore = Boolean(listRes.page_context?.has_more_page);
    page++;
  }

  return { items, pagesFetched, orgId: resolvedOrgId, tokenRefreshed };
}

export async function fetchAllZohoItemsPaginated(
  getAuth: (forceRefresh?: boolean) => Promise<ZohoAuthContext>,
  fetchImpl: FetchLike = fetch,
  logFn?: (line: string) => void
): Promise<{
  items: ZohoRawItemPayload[];
  pagesFetched: number;
  activeCount: number;
  inactiveCount: number;
  orgId: string;
  tokenRefreshed: boolean;
}> {
  let mergedItems: ZohoRawItemPayload[] = [];
  let totalPagesFetched = 0;
  let resolvedOrgId = ENFORCED_ZOHO_ORG_ID;
  let tokenRefreshed = false;

  try {
    const allRes = await fetchPaginatedZohoItemQuery(getAuth, 'Status.All', fetchImpl, logFn);
    mergedItems = allRes.items;
    totalPagesFetched = allRes.pagesFetched;
    resolvedOrgId = allRes.orgId;
    tokenRefreshed = allRes.tokenRefreshed;
  } catch (err) {
    // Fallback if a Zoho endpoint rejects filter_by=Status.All (HTTP 400): fetch Active + Inactive separately
    if (err instanceof ZohoHttpError && err.status === 400) {
      const emit = logFn || ((line: string) => console.info(line));
      emit('[ZOHO API] filter_by=Status.All returned 400; falling back to Status.Active + Status.Inactive pagination');

      const seenIds = new Set<string>();
      const pushUnique = (list: ZohoRawItemPayload[]) => {
        for (const item of list) {
          const id = String(item.item_id || '').trim();
          if (id) {
            if (seenIds.has(id)) continue;
            seenIds.add(id);
          }
          mergedItems.push(item);
        }
      };

      try {
        const activeRes = await fetchPaginatedZohoItemQuery(getAuth, 'Status.Active', fetchImpl, logFn);
        totalPagesFetched += activeRes.pagesFetched;
        resolvedOrgId = activeRes.orgId;
        tokenRefreshed = tokenRefreshed || activeRes.tokenRefreshed;
        pushUnique(activeRes.items);

        try {
          const inactiveRes = await fetchPaginatedZohoItemQuery(getAuth, 'Status.Inactive', fetchImpl, logFn);
          totalPagesFetched += inactiveRes.pagesFetched;
          tokenRefreshed = tokenRefreshed || inactiveRes.tokenRefreshed;
          pushUnique(inactiveRes.items);
        } catch (inactiveErr) {
          if (!(inactiveErr instanceof ZohoHttpError && inactiveErr.status === 400)) {
            throw inactiveErr;
          }
          emit('[ZOHO API] filter_by=Status.Inactive unsupported (HTTP 400); continuing with active items');
        }
      } catch (activeErr) {
        if (!(activeErr instanceof ZohoHttpError && activeErr.status === 400)) {
          throw activeErr;
        }
        const bareRes = await fetchPaginatedZohoItemQuery(getAuth, null, fetchImpl, logFn);
        totalPagesFetched += bareRes.pagesFetched;
        resolvedOrgId = bareRes.orgId;
        tokenRefreshed = tokenRefreshed || bareRes.tokenRefreshed;
        pushUnique(bareRes.items);
      }
    } else {
      throw err;
    }
  }

  let activeCount = 0;
  let inactiveCount = 0;
  for (const item of mergedItems) {
    if (String(item.status || '').toLowerCase() === 'inactive') {
      inactiveCount++;
    } else {
      activeCount++;
    }
  }

  return {
    items: mergedItems,
    pagesFetched: totalPagesFetched,
    activeCount,
    inactiveCount,
    orgId: resolvedOrgId,
    tokenRefreshed,
  };
}

function extractCustomNumber(item: ZohoRawItemPayload, keys: string[]): number | null {
  const hash = item.custom_field_hash || {};
  for (const key of keys) {
    if (hash[key] !== undefined && hash[key] !== null && hash[key] !== '') {
      const n = Number(String(hash[key]).replace(/[^0-9.]/g, ''));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  for (const cf of item.custom_fields || []) {
    const label = String(cf.label || '').toLowerCase();
    const apiName = String(cf.api_name || '').toLowerCase();
    if (keys.some((k) => label.includes(k) || apiName.includes(k))) {
      const n = Number(String(cf.value ?? '').replace(/[^0-9.]/g, ''));
      if (Number.isFinite(n) && n > 0) return n;
    }
  }
  return null;
}

export function normalizeZohoItemToSnapshot(
  item: ZohoRawItemPayload,
  existing?: ZohoProductRecord
): {
  zohoItemId: string;
  productName: string;
  sku: string;
  category: string;
  brand: string;
  mrp: number;
  retailPrice: number;
  mechanicPrice: number;
  purchasePrice: number;
  currentStock: number;
  minimumStock: number;
  status: 'ACTIVE' | 'INACTIVE';
  imageUrl: string;
} {
  const zohoItemId = String(item.item_id || '').trim();
  const productName = String(item.name || '').trim();
  const rawSku = String(item.sku || '').trim();
  const sku = (rawSku || (existing?.SKU ? existing.SKU : `ZOHO-${zohoItemId}`)).trim().toUpperCase();

  const desc = String(item.description || '');
  const descCat = /Category:\s*([^|]+)/i.exec(desc)?.[1]?.trim();
  const descMrp = Number(/MRP:\s*([0-9.]+)/i.exec(desc)?.[1] || 0);
  const descMech = Number(/Mechanic Price:\s*([0-9.]+)/i.exec(desc)?.[1] || 0);

  const cfMrp = extractCustomNumber(item, ['mrp', 'cf_mrp']);
  const cfMech = extractCustomNumber(item, ['mechanic_price', 'mechanic rate', 'cf_mechanic_price']);

  const retailPrice = Math.max(0, Number(item.rate ?? 0));
  const purchasePrice = Math.max(0, Number(item.purchase_rate ?? 0));
  const stockRaw = item.stock_on_hand ?? item.available_stock ?? 0;
  const currentStock = Math.max(0, Math.floor(Number(stockRaw || 0)));
  const minimumStock = Math.max(0, Math.floor(Number(item.reorder_level ?? 5)));
  const status: 'ACTIVE' | 'INACTIVE' =
    String(item.status || '').toLowerCase() === 'inactive' ? 'INACTIVE' : 'ACTIVE';

  const mrp =
    cfMrp ??
    (descMrp > 0
      ? descMrp
      : existing && existing.MRP > 0 && existing.Retail_Price === retailPrice
        ? existing.MRP
        : retailPrice);

  const mechanicPrice =
    cfMech ??
    (descMech > 0
      ? descMech
      : existing && existing.Mechanic_Price > 0
        ? existing.Mechanic_Price
        : Math.round(retailPrice * 0.85));

  const category =
    String(item.category_name || descCat || existing?.Category || 'General').trim() || 'General';
  const brand = String(item.brand || item.manufacturer || existing?.Brand || '').trim();

  const hasZohoImage = Boolean(item.image_name || item.image_document_id);
  const imageVer = String(item.image_document_id || item.image_name || '').trim();
  const imageUrl = hasZohoImage
    ? `/api/products/zoho-image/${encodeURIComponent(zohoItemId)}${imageVer ? `?v=${encodeURIComponent(imageVer)}` : ''}`
    : '';

  return {
    zohoItemId,
    productName,
    sku,
    category,
    brand,
    mrp,
    retailPrice,
    mechanicPrice,
    purchasePrice,
    currentStock,
    minimumStock,
    status,
    imageUrl,
  };
}

export interface PullPreviewRow {
  Product_ID: string;
  Zoho_Item_ID: string;
  SKU: string;
  Product_Name: string;
  Category: string;
  Brand: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
  action: 'NEW' | 'UPDATE' | 'UNCHANGED' | 'SKIPPED' | 'FAILED';
  matchBy: 'Zoho_Item_ID' | 'SKU' | 'NONE';
  reason?: string;
  isDuplicateConflict?: boolean;
  safeUpdateFields: string[];
  protectedDiffFields: ProtectedImportFieldKey[];
  nextRecord?: ZohoProductRecord;
  existingProductId?: string;
  skuOwnedByOther?: boolean;
}

export interface PullPlanSummary {
  organizationId: string;
  pagesFetched: number;
  totalZohoItems: number;
  activeCount: number;
  inactiveCount: number;
  newCount: number;
  matchedCount: number;
  updatedCount: number;
  skippedCount: number;
  failedCount: number;
  duplicateConflictCount: number;
  protectedDiffCounts: Record<ProtectedImportFieldKey, number>;
  rows: PullPreviewRow[];
}

export function normalizeApprovedFields(raw?: Partial<ApprovedImportFields> | null): ApprovedImportFields {
  return {
    retailPrice: Boolean(raw?.retailPrice),
    mechanicPrice: Boolean(raw?.mechanicPrice),
    purchasePrice: Boolean(raw?.purchasePrice),
    currentStock: Boolean(raw?.currentStock),
    minimumStock: Boolean(raw?.minimumStock),
    imageUrl: Boolean(raw?.imageUrl),
  };
}

export function buildZohoToKmsImportPlan(opts: {
  existingProducts: ZohoProductRecord[];
  zohoItems: ZohoRawItemPayload[];
  organizationId: string;
  pagesFetched: number;
  approvedFields?: Partial<ApprovedImportFields> | null;
  batchTs?: number;
}): PullPlanSummary {
  const approved = normalizeApprovedFields(opts.approvedFields);
  const batchTs = opts.batchTs ?? Date.now();

  const existingByZohoId = new Map<string, ZohoProductRecord>();
  const existingBySku = new Map<string, ZohoProductRecord>();
  const duplicateKmsSkus = new Set<string>();
  const duplicateKmsZohoIds = new Set<string>();
  for (const p of opts.existingProducts) {
    const zId = String(p.Zoho_Item_ID || '').trim();
    const pSku = String(p.SKU || '').trim().toUpperCase();
    if (zId) {
      if (existingByZohoId.has(zId)) duplicateKmsZohoIds.add(zId);
      else existingByZohoId.set(zId, p);
    }
    if (pSku) {
      if (existingBySku.has(pSku)) duplicateKmsSkus.add(pSku);
      else existingBySku.set(pSku, p);
    }
  }

  const seenZohoIds = new Set<string>();
  const claimedSkus = new Set<string>();
  const matchedExistingIds = new Set<string>();

  const rows: PullPreviewRow[] = [];
  let activeCount = 0;
  let inactiveCount = 0;
  let newCount = 0;
  let matchedCount = 0;
  let updatedCount = 0;
  let skippedCount = 0;
  let failedCount = 0;
  let duplicateConflictCount = 0;

  const protectedDiffCounts: Record<ProtectedImportFieldKey, number> = {
    retailPrice: 0,
    mechanicPrice: 0,
    purchasePrice: 0,
    currentStock: 0,
    minimumStock: 0,
    imageUrl: 0,
  };

  let seq = 0;
  for (const rawItem of opts.zohoItems) {
    seq++;
    const rawId = String(rawItem.item_id || '').trim();
    const rawName = String(rawItem.name || '').trim();
    const rawStatus: 'ACTIVE' | 'INACTIVE' =
      String(rawItem.status || '').toLowerCase() === 'inactive' ? 'INACTIVE' : 'ACTIVE';
    if (rawStatus === 'INACTIVE') inactiveCount++;
    else activeCount++;

    const rawStock = Math.max(0, Math.floor(Number(rawItem.stock_on_hand ?? rawItem.available_stock ?? 0)));
    const rawMinStock = Math.max(0, Math.floor(Number(rawItem.reorder_level ?? 5)));

    if (!rawId) {
      skippedCount++;
      rows.push({
        Product_ID: '',
        Zoho_Item_ID: '',
        SKU: String(rawItem.sku || '').trim().toUpperCase(),
        Product_Name: rawName || '(Unnamed)',
        Category: String(rawItem.category_name || '').trim() || 'General',
        Brand: String(rawItem.brand || rawItem.manufacturer || '').trim(),
        MRP: Number(rawItem.rate || 0),
        Retail_Price: Number(rawItem.rate || 0),
        Mechanic_Price: 0,
        Purchase_Price: Number(rawItem.purchase_rate || 0),
        Current_Stock: rawStock,
        Minimum_Stock: rawMinStock,
        Status: rawStatus,
        Image_URL: '',
        action: 'SKIPPED',
        matchBy: 'NONE',
        reason: 'Skipped: Missing Zoho item_id',
        isDuplicateConflict: false,
        safeUpdateFields: [],
        protectedDiffFields: [],
      });
      continue;
    }

    if (!rawName) {
      skippedCount++;
      rows.push({
        Product_ID: '',
        Zoho_Item_ID: rawId,
        SKU: String(rawItem.sku || '').trim().toUpperCase(),
        Product_Name: '',
        Category: String(rawItem.category_name || '').trim() || 'General',
        Brand: String(rawItem.brand || rawItem.manufacturer || '').trim(),
        MRP: Number(rawItem.rate || 0),
        Retail_Price: Number(rawItem.rate || 0),
        Mechanic_Price: 0,
        Purchase_Price: Number(rawItem.purchase_rate || 0),
        Current_Stock: rawStock,
        Minimum_Stock: rawMinStock,
        Status: rawStatus,
        Image_URL: '',
        action: 'SKIPPED',
        matchBy: 'NONE',
        reason: 'Skipped: Missing Zoho item name',
        isDuplicateConflict: false,
        safeUpdateFields: [],
        protectedDiffFields: [],
      });
      continue;
    }

    if (seenZohoIds.has(rawId)) {
      skippedCount++;
      duplicateConflictCount++;
      rows.push({
        Product_ID: '',
        Zoho_Item_ID: rawId,
        SKU: String(rawItem.sku || '').trim().toUpperCase(),
        Product_Name: rawName,
        Category: String(rawItem.category_name || '').trim() || 'General',
        Brand: String(rawItem.brand || rawItem.manufacturer || '').trim(),
        MRP: Number(rawItem.rate || 0),
        Retail_Price: Number(rawItem.rate || 0),
        Mechanic_Price: 0,
        Purchase_Price: Number(rawItem.purchase_rate || 0),
        Current_Stock: rawStock,
        Minimum_Stock: rawMinStock,
        Status: rawStatus,
        Image_URL: '',
        action: 'SKIPPED',
        matchBy: 'NONE',
        reason: `Duplicate conflict: Zoho_Item_ID ${rawId} appeared multiple times in Zoho catalog`,
        isDuplicateConflict: true,
        safeUpdateFields: [],
        protectedDiffFields: [],
      });
      continue;
    }
    seenZohoIds.add(rawId);

    // Match 1st by Zoho_Item_ID, 2nd by SKU
    let matchBy: 'Zoho_Item_ID' | 'SKU' | 'NONE' = 'NONE';
    let existing = existingByZohoId.get(rawId);
    if (existing) {
      matchBy = 'Zoho_Item_ID';
    } else {
      const candidateSku = String(rawItem.sku || `ZOHO-${rawId}`).trim().toUpperCase();
      const skuMatch = existingBySku.get(candidateSku);
      if (skuMatch) {
        // Prevent hijacking if skuMatch is already linked to a different valid Zoho_Item_ID
        const existingZohoId = String(skuMatch.Zoho_Item_ID || '').trim();
        if (existingZohoId && existingZohoId !== rawId && existingByZohoId.has(existingZohoId)) {
          failedCount++;
          duplicateConflictCount++;
          rows.push({
            Product_ID: skuMatch.Product_ID,
            Zoho_Item_ID: rawId,
            SKU: candidateSku,
            Product_Name: rawName,
            Category: String(rawItem.category_name || '').trim() || 'General',
            Brand: String(rawItem.brand || rawItem.manufacturer || '').trim(),
            MRP: Number(rawItem.rate || 0),
            Retail_Price: Number(rawItem.rate || 0),
            Mechanic_Price: 0,
            Purchase_Price: Number(rawItem.purchase_rate || 0),
            Current_Stock: rawStock,
            Minimum_Stock: rawMinStock,
            Status: rawStatus,
            Image_URL: '',
            action: 'FAILED',
            matchBy: 'NONE',
            reason: `Duplicate conflict: SKU ${candidateSku} is already linked to Zoho_Item_ID ${existingZohoId} in KMS (${skuMatch.Product_ID})`,
            isDuplicateConflict: true,
            safeUpdateFields: [],
            protectedDiffFields: [],
          });
          continue;
        }
        existing = skuMatch;
        matchBy = 'SKU';
      }
    }

    const snap = normalizeZohoItemToSnapshot(rawItem, existing);

    if (!existing) {
      if (claimedSkus.has(snap.sku)) {
        failedCount++;
        duplicateConflictCount++;
        rows.push({
          Product_ID: '',
          Zoho_Item_ID: snap.zohoItemId,
          SKU: snap.sku,
          Product_Name: snap.productName,
          Category: snap.category,
          Brand: snap.brand,
          MRP: snap.mrp,
          Retail_Price: snap.retailPrice,
          Mechanic_Price: snap.mechanicPrice,
          Purchase_Price: snap.purchasePrice,
          Current_Stock: snap.currentStock,
          Minimum_Stock: snap.minimumStock,
          Status: snap.status,
          Image_URL: snap.imageUrl,
          action: 'FAILED',
          matchBy: 'NONE',
          reason: `Duplicate conflict: SKU ${snap.sku} is duplicated across Zoho items`,
          isDuplicateConflict: true,
          safeUpdateFields: [],
          protectedDiffFields: [],
        });
        continue;
      }
      claimedSkus.add(snap.sku);
      const newProductId = `PRD-${batchTs}-${seq}`;
      const nextRecord: ZohoProductRecord = {
        Product_ID: newProductId,
        Product_Name: snap.productName,
        SKU: snap.sku,
        Category: snap.category,
        ...(snap.brand ? { Brand: snap.brand } : {}),
        MRP: snap.mrp,
        Retail_Price: snap.retailPrice,
        Mechanic_Price: snap.mechanicPrice,
        Purchase_Price: snap.purchasePrice,
        Current_Stock: snap.currentStock,
        Minimum_Stock: snap.minimumStock,
        Status: snap.status,
        Image_URL: snap.imageUrl,
        Zoho_Item_ID: snap.zohoItemId,
      };
      newCount++;
      rows.push({
        Product_ID: newProductId,
        Zoho_Item_ID: snap.zohoItemId,
        SKU: snap.sku,
        Product_Name: snap.productName,
        Category: snap.category,
        Brand: snap.brand,
        MRP: snap.mrp,
        Retail_Price: snap.retailPrice,
        Mechanic_Price: snap.mechanicPrice,
        Purchase_Price: snap.purchasePrice,
        Current_Stock: snap.currentStock,
        Minimum_Stock: snap.minimumStock,
        Status: snap.status,
        Image_URL: snap.imageUrl,
        action: 'NEW',
        matchBy: 'NONE',
        isDuplicateConflict: false,
        safeUpdateFields: ['All Initial Fields'],
        protectedDiffFields: [],
        nextRecord,
      });
      continue;
    }

    if (matchedExistingIds.has(existing.Product_ID)) {
      skippedCount++;
      duplicateConflictCount++;
      rows.push({
        Product_ID: existing.Product_ID,
        Zoho_Item_ID: snap.zohoItemId,
        SKU: snap.sku,
        Product_Name: snap.productName,
        Category: snap.category,
        Brand: snap.brand,
        MRP: snap.mrp,
        Retail_Price: snap.retailPrice,
        Mechanic_Price: snap.mechanicPrice,
        Purchase_Price: snap.purchasePrice,
        Current_Stock: snap.currentStock,
        Minimum_Stock: snap.minimumStock,
        Status: snap.status,
        Image_URL: snap.imageUrl,
        action: 'SKIPPED',
        matchBy,
        reason: `Duplicate conflict: KMS record ${existing.Product_ID} already matched by another Zoho item in this run`,
        isDuplicateConflict: true,
        safeUpdateFields: [],
        protectedDiffFields: [],
      });
      continue;
    }

    matchedExistingIds.add(existing.Product_ID);
    matchedCount++;

    // Detect protected field diffs against existing KMS values
    const protectedDiffFields: ProtectedImportFieldKey[] = [];
    if (snap.retailPrice !== existing.Retail_Price) {
      protectedDiffFields.push('retailPrice');
      protectedDiffCounts.retailPrice++;
    }
    if (snap.mechanicPrice !== existing.Mechanic_Price) {
      protectedDiffFields.push('mechanicPrice');
      protectedDiffCounts.mechanicPrice++;
    }
    if (snap.purchasePrice !== existing.Purchase_Price) {
      protectedDiffFields.push('purchasePrice');
      protectedDiffCounts.purchasePrice++;
    }
    if (snap.currentStock !== existing.Current_Stock) {
      protectedDiffFields.push('currentStock');
      protectedDiffCounts.currentStock++;
    }
    if (snap.minimumStock !== existing.Minimum_Stock) {
      protectedDiffFields.push('minimumStock');
      protectedDiffCounts.minimumStock++;
    }
    if (snap.imageUrl && snap.imageUrl !== (existing.Image_URL || '')) {
      protectedDiffFields.push('imageUrl');
      protectedDiffCounts.imageUrl++;
    }

    // Safe non-protected updates
    const safeUpdateFields: string[] = [];
    const nextZohoId = snap.zohoItemId;
    if ((existing.Zoho_Item_ID || '').trim() !== nextZohoId) {
      safeUpdateFields.push('Zoho_Item_ID');
    }

    const nextProductName = snap.productName || existing.Product_Name;
    if (nextProductName !== existing.Product_Name) {
      safeUpdateFields.push('Product_Name');
    }

    const nextSkuOwner = existingBySku.get(snap.sku);
    const skuOwnedByOther = Boolean(nextSkuOwner && nextSkuOwner.Product_ID !== existing.Product_ID);
    const skuClaimedInBatch = claimedSkus.has(snap.sku) && existing.SKU.trim().toUpperCase() !== snap.sku;
    const hasDuplicateKmsData =
      duplicateKmsZohoIds.has(nextZohoId) || duplicateKmsSkus.has(existing.SKU.trim().toUpperCase());
    const hasSkuCollision = skuOwnedByOther || skuClaimedInBatch || hasDuplicateKmsData;

    const nextSku = !skuOwnedByOther && !skuClaimedInBatch ? snap.sku : existing.SKU;
    claimedSkus.add(nextSku.trim().toUpperCase());
    if (nextSku !== existing.SKU) {
      safeUpdateFields.push('SKU');
    }

    const nextCategory = snap.category || existing.Category;
    if (nextCategory !== existing.Category) {
      safeUpdateFields.push('Category');
    }

    const nextBrand = snap.brand || existing.Brand || '';
    if (nextBrand !== (existing.Brand || '')) {
      safeUpdateFields.push('Brand');
    }

    const nextMrp = snap.mrp > 0 ? snap.mrp : existing.MRP;
    if (nextMrp !== existing.MRP) {
      safeUpdateFields.push('MRP');
    }

    if (snap.status !== existing.Status) {
      safeUpdateFields.push('Status');
    }

    // Protected fields ONLY updated if explicitly approved
    const nextRetail = approved.retailPrice ? snap.retailPrice : existing.Retail_Price;
    if (approved.retailPrice && nextRetail !== existing.Retail_Price) safeUpdateFields.push('Retail_Price');

    const nextMech = approved.mechanicPrice ? snap.mechanicPrice : existing.Mechanic_Price;
    if (approved.mechanicPrice && nextMech !== existing.Mechanic_Price) safeUpdateFields.push('Mechanic_Price');

    const nextPurchase = approved.purchasePrice ? snap.purchasePrice : existing.Purchase_Price;
    if (approved.purchasePrice && nextPurchase !== existing.Purchase_Price) safeUpdateFields.push('Purchase_Price');

    const nextStock = approved.currentStock ? snap.currentStock : existing.Current_Stock;
    if (approved.currentStock && nextStock !== existing.Current_Stock) safeUpdateFields.push('Current_Stock');

    const nextMinStock = approved.minimumStock ? snap.minimumStock : existing.Minimum_Stock;
    if (approved.minimumStock && nextMinStock !== existing.Minimum_Stock) safeUpdateFields.push('Minimum_Stock');

    const nextImageUrl = approved.imageUrl && snap.imageUrl ? snap.imageUrl : existing.Image_URL;
    if (approved.imageUrl && snap.imageUrl && nextImageUrl !== existing.Image_URL) {
      safeUpdateFields.push('Image_URL');
    }

    // Always preserve existing KMS Product_ID
    const nextRecord: ZohoProductRecord = {
      Product_ID: existing.Product_ID,
      Product_Name: nextProductName,
      SKU: nextSku,
      Category: nextCategory,
      ...(nextBrand ? { Brand: nextBrand } : {}),
      MRP: nextMrp,
      Retail_Price: nextRetail,
      Mechanic_Price: nextMech,
      Purchase_Price: nextPurchase,
      Current_Stock: nextStock,
      Minimum_Stock: nextMinStock,
      Status: snap.status,
      Image_URL: nextImageUrl || '',
      Zoho_Item_ID: nextZohoId,
    };

    const action = safeUpdateFields.length > 0 ? 'UPDATE' : 'UNCHANGED';
    if (action === 'UPDATE') updatedCount++;
    if (hasSkuCollision) duplicateConflictCount++;

    const conflictNote = skuOwnedByOther
      ? `Duplicate conflict: Zoho SKU ${snap.sku} collides with KMS ${nextSkuOwner?.Product_ID}; kept existing SKU ${existing.SKU}`
      : skuClaimedInBatch
        ? `Duplicate conflict: Zoho SKU ${snap.sku} already claimed by another Zoho item; kept ${existing.SKU}`
        : hasDuplicateKmsData
          ? `Duplicate conflict: Multiple KMS records share SKU ${existing.SKU} or Zoho_Item_ID ${nextZohoId}`
          : undefined;

    rows.push({
      Product_ID: existing.Product_ID,
      Zoho_Item_ID: nextZohoId,
      SKU: nextSku,
      Product_Name: nextProductName,
      Category: nextCategory,
      Brand: nextBrand,
      MRP: nextMrp,
      Retail_Price: nextRetail,
      Mechanic_Price: nextMech,
      Purchase_Price: nextPurchase,
      Current_Stock: nextStock,
      Minimum_Stock: nextMinStock,
      Status: snap.status,
      Image_URL: nextImageUrl || '',
      action,
      matchBy,
      ...(conflictNote ? { reason: conflictNote } : {}),
      isDuplicateConflict: hasSkuCollision,
      safeUpdateFields,
      protectedDiffFields,
      nextRecord,
      existingProductId: existing.Product_ID,
      skuOwnedByOther,
    });
  }

  return {
    organizationId: opts.organizationId,
    pagesFetched: opts.pagesFetched,
    totalZohoItems: opts.zohoItems.length,
    activeCount,
    inactiveCount,
    newCount,
    matchedCount,
    updatedCount,
    skippedCount,
    failedCount,
    duplicateConflictCount,
    protectedDiffCounts,
    rows,
  };
}

export function applyZohoImportPlanToStore(opts: {
  products: ZohoProductRecord[];
  stockMovements: ZohoStockMovementEntry[];
  plan: PullPlanSummary;
  performedBy: string;
}): {
  products: ZohoProductRecord[];
  stockMovements: ZohoStockMovementEntry[];
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
  failed: number;
} {
  const nextProducts = opts.products.map((p) => ({ ...p }));
  const nextMovements = opts.stockMovements.slice();
  const idxById = new Map<string, number>();
  nextProducts.forEach((p, idx) => idxById.set(p.Product_ID, idx));

  const nowIso = new Date().toISOString();
  const ts = Date.now();
  let inserted = 0;
  let updated = 0;
  let unchanged = 0;
  let seq = 0;

  const newToPrepend: ZohoProductRecord[] = [];

  for (const row of opts.plan.rows) {
    seq++;
    if (row.action === 'NEW' && row.nextRecord) {
      newToPrepend.push(row.nextRecord);
      inserted++;
      if (row.nextRecord.Current_Stock > 0) {
        nextMovements.unshift({
          Movement_ID: `MOV-${ts}-${seq}`,
          Date: nowIso,
          Product_ID: row.nextRecord.Product_ID,
          Product_Name: row.nextRecord.Product_Name,
          SKU: row.nextRecord.SKU,
          Movement_Type: 'OPENING',
          Reference_ID: row.nextRecord.Product_ID,
          Qty_Change: row.nextRecord.Current_Stock,
          Stock_Before: 0,
          Stock_After: row.nextRecord.Current_Stock,
          Notes: `Imported from Zoho Books (Org ${ENFORCED_ZOHO_ORG_ID})`,
          Performed_By: opts.performedBy,
        });
      }
    } else if (row.action === 'UPDATE' && row.existingProductId && row.nextRecord) {
      const idx = idxById.get(row.existingProductId);
      if (idx !== undefined) {
        const beforeStock = nextProducts[idx].Current_Stock;
        nextProducts[idx] = { ...row.nextRecord, Product_ID: nextProducts[idx].Product_ID };
        updated++;
        if (row.nextRecord.Current_Stock !== beforeStock) {
          nextMovements.unshift({
            Movement_ID: `MOV-${ts}-${seq}`,
            Date: nowIso,
            Product_ID: row.nextRecord.Product_ID,
            Product_Name: row.nextRecord.Product_Name,
            SKU: row.nextRecord.SKU,
            Movement_Type: 'ADJUSTMENT',
            Reference_ID: row.nextRecord.Product_ID,
            Qty_Change: row.nextRecord.Current_Stock - beforeStock,
            Stock_Before: beforeStock,
            Stock_After: row.nextRecord.Current_Stock,
            Notes: 'Approved stock update from Zoho Books import',
            Performed_By: opts.performedBy,
          });
        }
      }
    } else if (row.action === 'UNCHANGED') {
      unchanged++;
    }
  }

  return {
    products: [...newToPrepend, ...nextProducts],
    stockMovements: nextMovements,
    inserted,
    updated,
    unchanged,
    skipped: opts.plan.skippedCount,
    failed: opts.plan.failedCount,
  };
}

export interface PushItemIssue {
  productId: string;
  sku: string;
  productName: string;
  reason: string;
  httpStatus?: number;
  zohoCode?: number;
}

export interface PushItemSyncedEntry {
  productId: string;
  sku: string;
  productName: string;
  zohoItemId: string;
  action: 'CREATED' | 'UPDATED';
  matchedBy: 'Zoho_Item_ID' | 'SKU' | 'NEW';
}

export interface PushKmsToZohoResult {
  ok: boolean;
  organizationId: string;
  pagesFetched: number;
  totalProducts: number;
  batchStart: number;
  batchCount: number;
  nextOffset: number | null;
  hasMore: boolean;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  skippedItems: PushItemIssue[];
  failedItems: PushItemIssue[];
  syncedItems: PushItemSyncedEntry[];
  notice?: string;
}

export async function pushKmsProductsToZoho(opts: {
  products: ZohoProductRecord[];
  getAuth: (forceRefresh?: boolean) => Promise<ZohoAuthContext>;
  fetchImpl?: FetchLike;
  logFn?: (line: string) => void;
  uploadImageFn?: (apiBase: string, orgId: string, token: string, itemId: string, imageUrl: string) => Promise<void>;
  offset?: number;
  limit?: number;
  targetProductId?: string;
  targetSku?: string;
  requestDelayMs?: number;
  delayFn?: (ms: number) => Promise<void>;
  preloadedZohoCatalog?: { items: ZohoRawItemPayload[]; pagesFetched: number };
  preserveExistingZohoPurchaseRateOnZero?: boolean;
}): Promise<PushKmsToZohoResult> {
  const fetchImpl = opts.fetchImpl || fetch;
  const delayFn = opts.delayFn || ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const authCheck = await opts.getAuth(false);
  const orgCheck = validateEnforcedZohoOrganizationId(authCheck.orgId, 'Push Products to Zoho');
  if (!orgCheck.ok) {
    throw new Error(orgCheck.error);
  }

  // Never use an empty local product list to overwrite or modify Zoho Books
  if (opts.products.length === 0) {
    return {
      ok: true,
      organizationId: authCheck.orgId,
      pagesFetched: 0,
      totalProducts: 0,
      batchStart: 0,
      batchCount: 0,
      nextOffset: null,
      hasMore: false,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      skippedItems: [],
      failedItems: [],
      syncedItems: [],
      notice:
        'No products found in KMS local store or Google Sheets. Zoho Books product master was not modified.',
    };
  }

  const targetProdId = String(opts.targetProductId || '').trim();
  const targetSkuNorm = String(opts.targetSku || '').trim().toUpperCase();
  let candidateProducts = opts.products;
  if (targetProdId || targetSkuNorm) {
    candidateProducts = opts.products.filter((p) => {
      const pidMatch = targetProdId && String(p.Product_ID || '').trim() === targetProdId;
      const skuMatch = targetSkuNorm && String(p.SKU || '').trim().toUpperCase() === targetSkuNorm;
      return Boolean(pidMatch || skuMatch);
    });
    if (candidateProducts.length === 0) {
      return {
        ok: false,
        organizationId: authCheck.orgId,
        pagesFetched: 0,
        totalProducts: opts.products.length,
        batchStart: 0,
        batchCount: 0,
        nextOffset: null,
        hasMore: false,
        created: 0,
        updated: 0,
        skipped: 0,
        failed: 1,
        skippedItems: [],
        failedItems: [
          {
            productId: targetProdId || targetSkuNorm,
            sku: targetSkuNorm,
            productName: '',
            reason: `Requested product (${targetProdId || targetSkuNorm}) was not found in active catalog.`,
          },
        ],
        syncedItems: [],
      };
    }
  }

  const totalProducts = candidateProducts.length;
  const rawOffset = Number(opts.offset ?? 0);
  const batchStart = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  const rawLimit = opts.limit !== undefined ? Number(opts.limit) : totalProducts;
  const batchLimit =
    Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), totalProducts) : totalProducts;
  const batchProducts = candidateProducts.slice(batchStart, batchStart + batchLimit);
  const batchCount = batchProducts.length;
  const nextOffset = batchStart + batchCount < totalProducts ? batchStart + batchCount : null;
  const hasMore = nextOffset !== null;

  if (batchProducts.length === 0) {
    return {
      ok: true,
      organizationId: authCheck.orgId,
      pagesFetched: 0,
      totalProducts,
      batchStart,
      batchCount: 0,
      nextOffset: null,
      hasMore: false,
      created: 0,
      updated: 0,
      skipped: 0,
      failed: 0,
      skippedItems: [],
      failedItems: [],
      syncedItems: [],
      notice: `Batch offset ${batchStart} is past end of catalog (${totalProducts} products).`,
    };
  }

  const catalogResult = opts.preloadedZohoCatalog
    ? opts.preloadedZohoCatalog
    : await fetchAllZohoItemsPaginated(opts.getAuth, fetchImpl, opts.logFn);
  const { items: zohoItems, pagesFetched } = catalogResult;

  const zohoById = new Map<string, ZohoRawItemPayload>();
  const zohoBySku = new Map<string, ZohoRawItemPayload>();
  for (const item of zohoItems) {
    const id = String(item.item_id || '').trim();
    const sku = String(item.sku || '').trim().toUpperCase();
    if (id && !zohoById.has(id)) zohoById.set(id, item);
    if (sku && !zohoBySku.has(sku)) zohoBySku.set(sku, item);
  }

  const pushedZohoIds = new Set<string>();
  const pushedSkus = new Set<string>();
  const seenGlobalSkus = new Set<string>();
  for (let i = 0; i < batchStart; i++) {
    const priorSku = String(candidateProducts[i]?.SKU || '').trim().toUpperCase();
    if (priorSku) seenGlobalSkus.add(priorSku);
  }

  let created = 0;
  let updated = 0;
  let skipped = 0;
  let failed = 0;
  const skippedItems: PushItemIssue[] = [];
  const failedItems: PushItemIssue[] = [];
  const syncedItems: PushItemSyncedEntry[] = [];
  const pacingMs =
    opts.requestDelayMs !== undefined ? Math.max(0, opts.requestDelayMs) : batchProducts.length > 1 ? 120 : 0;

  for (let idx = 0; idx < batchProducts.length; idx++) {
    const prod = batchProducts[idx];
    const sku = String(prod.SKU || '').trim().toUpperCase();
    const name = String(prod.Product_Name || '').trim();
    const prodZohoId = String(prod.Zoho_Item_ID || '').trim();

    if (!sku) {
      skipped++;
      skippedItems.push({
        productId: prod.Product_ID,
        sku: '',
        productName: name,
        reason: 'Missing required SKU',
      });
      continue;
    }

    if (!name) {
      skipped++;
      skippedItems.push({
        productId: prod.Product_ID,
        sku,
        productName: '',
        reason: 'Missing required Product_Name',
      });
      continue;
    }

    if (pushedSkus.has(sku) || seenGlobalSkus.has(sku)) {
      skipped++;
      skippedItems.push({
        productId: prod.Product_ID,
        sku,
        productName: name,
        reason: `Duplicate SKU "${sku}" in KMS catalog (skipped to prevent Zoho duplicate)`,
      });
      continue;
    }

    // Match using Zoho_Item_ID first, SKU second
    const matchedById = prodZohoId ? zohoById.get(prodZohoId) : undefined;
    const matchedBySku = zohoBySku.get(sku);

    if (matchedById && matchedBySku && String(matchedById.item_id) !== String(matchedBySku.item_id)) {
      skipped++;
      skippedItems.push({
        productId: prod.Product_ID,
        sku,
        productName: name,
        reason: `Conflict: KMS Zoho_Item_ID ${matchedById.item_id} and Zoho SKU ${sku} (item ${matchedBySku.item_id}) point to different Zoho items`,
      });
      continue;
    }

    const matchedZoho = matchedById || matchedBySku;
    const matchedBy: 'Zoho_Item_ID' | 'SKU' | 'NEW' = matchedById
      ? 'Zoho_Item_ID'
      : matchedBySku
        ? 'SKU'
        : 'NEW';
    const targetZohoId = matchedZoho?.item_id ? String(matchedZoho.item_id).trim() : '';

    if (targetZohoId && pushedZohoIds.has(targetZohoId)) {
      skipped++;
      skippedItems.push({
        productId: prod.Product_ID,
        sku,
        productName: name,
        reason: `Duplicate Zoho_Item_ID "${targetZohoId}" in batch`,
      });
      continue;
    }

    const existingZohoPurchaseRate = Number(matchedZoho?.purchase_rate ?? 0);
    const shouldPreserveZohoPurchaseRate =
      Boolean(opts.preserveExistingZohoPurchaseRateOnZero) &&
      Boolean(targetZohoId) &&
      prod.Purchase_Price <= 0 &&
      Number.isFinite(existingZohoPurchaseRate) &&
      existingZohoPurchaseRate > 0;

    const existingZohoDescMech = Number(
      /Mechanic Price:\s*([0-9.]+)/i.exec(String(matchedZoho?.description || ''))?.[1] || 0
    );
    const effectiveMechanicDesc =
      Boolean(opts.preserveExistingZohoPurchaseRateOnZero) &&
      prod.Mechanic_Price <= 0 &&
      existingZohoDescMech > 0
        ? existingZohoDescMech
        : prod.Mechanic_Price;

    // Build payload strictly within allowed fields (NO GST / NO HSN)
    const payload: Record<string, unknown> = {
      name,
      sku,
      rate: prod.Retail_Price,
      ...(shouldPreserveZohoPurchaseRate ? {} : { purchase_rate: prod.Purchase_Price }),
      item_type: 'sales_and_purchases',
      product_type: 'goods',
      reorder_level: prod.Minimum_Stock,
      status: prod.Status === 'INACTIVE' ? 'inactive' : 'active',
      description: `Category: ${prod.Category} | MRP: ${prod.MRP} | Mechanic Price: ${effectiveMechanicDesc}`,
    };
    if (prod.Brand && prod.Brand.trim()) {
      payload.brand = prod.Brand.trim();
    }

    if (idx > 0 && pacingMs > 0) {
      await delayFn(pacingMs);
    }

    try {
      let resolvedItemId = targetZohoId;
      let actionTaken: 'CREATED' | 'UPDATED';
      if (targetZohoId) {
        const res = await zohoCallWithTokenRetry<{ item?: ZohoRawItemPayload }>(
          opts.getAuth,
          (orgId) => `/items/${encodeURIComponent(targetZohoId)}?organization_id=${encodeURIComponent(orgId)}`,
          { method: 'PUT', body: JSON.stringify(payload) },
          fetchImpl,
          opts.logFn,
          delayFn
        );
        resolvedItemId = String(res.data.item?.item_id || targetZohoId);
        const updatedRecord = res.data.item || { ...matchedZoho, item_id: resolvedItemId, name, sku };
        zohoById.set(resolvedItemId, updatedRecord);
        zohoBySku.set(sku, updatedRecord);
        updated++;
        actionTaken = 'UPDATED';
      } else {
        if (prod.Current_Stock > 0) {
          payload.initial_stock = prod.Current_Stock;
          payload.initial_stock_rate = prod.Purchase_Price > 0 ? prod.Purchase_Price : prod.Retail_Price;
        }
        const res = await zohoCallWithTokenRetry<{ item?: ZohoRawItemPayload }>(
          opts.getAuth,
          (orgId) => `/items?organization_id=${encodeURIComponent(orgId)}`,
          { method: 'POST', body: JSON.stringify(payload) },
          fetchImpl,
          opts.logFn,
          delayFn
        );
        resolvedItemId = String(res.data.item?.item_id || '');
        if (!resolvedItemId) {
          throw new Error('Zoho create item returned no item_id');
        }
        const createdRecord = res.data.item || { item_id: resolvedItemId, name, sku };
        zohoItems.push(createdRecord);
        zohoById.set(resolvedItemId, createdRecord);
        zohoBySku.set(sku, createdRecord);
        created++;
        actionTaken = 'CREATED';
      }

      pushedSkus.add(sku);
      seenGlobalSkus.add(sku);
      if (resolvedItemId) {
        pushedZohoIds.add(resolvedItemId);
        prod.Zoho_Item_ID = resolvedItemId;
        syncedItems.push({
          productId: prod.Product_ID,
          sku,
          productName: name,
          zohoItemId: resolvedItemId,
          action: actionTaken,
          matchedBy,
        });
        if (prod.Image_URL && opts.uploadImageFn) {
          const freshAuth = await opts.getAuth(false);
          await opts.uploadImageFn(freshAuth.apiBase, freshAuth.orgId, freshAuth.token, resolvedItemId, prod.Image_URL);
        }
      }
    } catch (err) {
      failed++;
      failedItems.push({
        productId: prod.Product_ID,
        sku,
        productName: name,
        reason: sanitizeZohoText(err instanceof Error ? err.message : 'Zoho item sync failed'),
        ...(err instanceof ZohoHttpError ? { httpStatus: err.status, zohoCode: err.zohoCode } : {}),
      });
    }
  }

  const allFailed = failed > 0 && created === 0 && updated === 0;
  return {
    ok: !allFailed,
    organizationId: authCheck.orgId,
    pagesFetched,
    totalProducts,
    batchStart,
    batchCount,
    nextOffset,
    hasMore,
    created,
    updated,
    skipped,
    failed,
    skippedItems,
    failedItems,
    syncedItems,
  };
}

export interface LiveZohoVerificationStep {
  ok: boolean;
  status: 'PASSED' | 'WARNING' | 'FAILED' | 'SKIPPED';
  message: string;
}

export interface LiveZohoVerificationResult {
  ok: boolean;
  verified: boolean;
  enforcedOrganizationId: string;
  confirmedUserId: string;
  envOrganizationId: string;
  connectedOrganizationId: string;
  connectedOrganizationName: string;
  currencyCode: string;
  region: string;
  accountsBase: string;
  apiBase: string;
  tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none';
  organizations: ZohoOrgCandidate[];
  error?: string;
  errorCode?: string;
  steps: {
    envOrgValidation: LiveZohoVerificationStep;
    oauthRefresh: LiveZohoVerificationStep;
    organizationsApi: LiveZohoVerificationStep;
    organizationMatch: LiveZohoVerificationStep;
  };
}

export async function verifyLiveZohoConnection(opts: {
  envOrganizationId: string;
  storedOrganizationId?: string;
  clientId: string;
  clientSecret: string;
  refreshToken: string;
  tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none';
  region: string;
  accountsBase: string;
  apiBase: string;
  fetchImpl?: FetchLike;
  runReadOnlyOAuthProbeEvenIfEnvMismatch?: boolean;
  onTokenRefreshed?: (accessToken: string, expiresInSec: number, organizations: ZohoOrgCandidate[], chosen: ZohoOrgCandidate) => void;
}): Promise<LiveZohoVerificationResult> {
  const fetchImpl = opts.fetchImpl || fetch;
  const envOrgId = String(opts.envOrganizationId || '').trim();
  const storedOrgId = String(opts.storedOrganizationId || '').trim();

  const makeSteps = (overrides: Partial<LiveZohoVerificationResult['steps']> = {}): LiveZohoVerificationResult['steps'] => ({
    envOrgValidation: { ok: false, status: 'SKIPPED', message: 'Not checked.' },
    oauthRefresh: { ok: false, status: 'SKIPPED', message: 'Not checked.' },
    organizationsApi: { ok: false, status: 'SKIPPED', message: 'Not checked.' },
    organizationMatch: { ok: false, status: 'SKIPPED', message: 'Not checked.' },
    ...overrides,
  });

  // Step 1: Validate ZOHO_ORGANIZATION_ID from environment variables against ENFORCED_ZOHO_ORG_ID (60057355319). Confirmed Zoho User ID is 60057355184.
  let envOrgStep: LiveZohoVerificationStep;
  let envMismatchError = '';
  if (envOrgId && envOrgId !== ENFORCED_ZOHO_ORG_ID) {
    const val = validateEnforcedZohoOrganizationId(envOrgId, 'Cloud Run ZOHO_ORGANIZATION_ID');
    const msg = val.ok ? `Cloud Run ZOHO_ORGANIZATION_ID is "${envOrgId}", expected ${ENFORCED_ZOHO_ORG_ID}.` : val.error;
    envOrgStep = { ok: false, status: 'FAILED', message: msg };
    envMismatchError = msg;
    if (!opts.runReadOnlyOAuthProbeEvenIfEnvMismatch) {
      return {
        ok: false,
        verified: false,
        enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
        confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        envOrganizationId: envOrgId,
        connectedOrganizationId: '',
        connectedOrganizationName: '',
        currencyCode: '',
        region: opts.region,
        accountsBase: opts.accountsBase,
        apiBase: opts.apiBase,
        tokenSource: opts.tokenSource,
        organizations: [],
        error: msg,
        errorCode: 'org_id_mismatch',
        steps: makeSteps({ envOrgValidation: envOrgStep }),
      };
    }
  } else {
    envOrgStep = { ok: false, status: 'SKIPPED', message: 'Pending.' };
  }

  if (!envMismatchError) {
    if (envOrgId === ENFORCED_ZOHO_ORG_ID) {
      envOrgStep = {
        ok: true,
        status: 'PASSED',
        message: `Environment ZOHO_ORGANIZATION_ID matches ${ENFORCED_ZOHO_ORG_ID}.`,
      };
    } else if (storedOrgId === ENFORCED_ZOHO_ORG_ID) {
      envOrgStep = {
        ok: true,
        status: 'WARNING',
        message: `ZOHO_ORGANIZATION_ID env var is unset; using OAuth-connected org ${ENFORCED_ZOHO_ORG_ID}. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run Secrets.`,
      };
    } else if (!opts.clientId || !opts.clientSecret || !opts.refreshToken) {
      const msg = `Cloud Run ZOHO_ORGANIZATION_ID and Zoho OAuth Secrets (ZOHO_CLIENT_ID, ZOHO_CLIENT_SECRET, ZOHO_REFRESH_TOKEN) are not configured.`;
      envOrgStep = { ok: false, status: 'FAILED', message: msg };
      return {
        ok: false,
        verified: false,
        enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
        confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        envOrganizationId: '',
        connectedOrganizationId: '',
        connectedOrganizationName: '',
        currencyCode: '',
        region: opts.region,
        accountsBase: opts.accountsBase,
        apiBase: opts.apiBase,
        tokenSource: opts.tokenSource,
        organizations: [],
        error: msg,
        errorCode: 'not_configured',
        steps: makeSteps({ envOrgValidation: envOrgStep }),
      };
    } else {
      envOrgStep = {
        ok: true,
        status: 'WARNING',
        message: `ZOHO_ORGANIZATION_ID env var is unset; verifying live Zoho account against enforced ID ${ENFORCED_ZOHO_ORG_ID}.`,
      };
    }
  }

  // Step 2: Verify Zoho India OAuth refresh-token exchange (without exposing credentials/tokens)
  if (!opts.clientId || !opts.clientSecret || !opts.refreshToken) {
    const missingParts: string[] = [];
    if (!opts.clientId) missingParts.push('ZOHO_CLIENT_ID');
    if (!opts.clientSecret) missingParts.push('ZOHO_CLIENT_SECRET');
    if (!opts.refreshToken) missingParts.push('ZOHO_REFRESH_TOKEN');
    const msg = `Zoho OAuth credentials missing (${missingParts.join(', ')}). Connect Zoho Books or configure Cloud Run Secrets.`;
    return {
      ok: false,
      verified: false,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      envOrganizationId: envOrgId,
      connectedOrganizationId: '',
      connectedOrganizationName: '',
      currencyCode: '',
      region: opts.region,
      accountsBase: opts.accountsBase,
      apiBase: opts.apiBase,
      tokenSource: opts.tokenSource,
      organizations: [],
      error: msg,
      errorCode: 'missing_oauth_credentials',
      steps: makeSteps({
        envOrgValidation: envOrgStep,
        oauthRefresh: { ok: false, status: 'FAILED', message: msg },
      }),
    };
  }

  let freshAccessToken = '';
  let expiresInSec = 3600;
  try {
    const tokenParams = new URLSearchParams({
      refresh_token: opts.refreshToken,
      client_id: opts.clientId,
      client_secret: opts.clientSecret,
      grant_type: 'refresh_token',
    });
    const tokenResp = await fetchImpl(`${opts.accountsBase}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: tokenParams.toString(),
    });
    const tokenData = (await tokenResp.json().catch(() => ({}))) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (!tokenResp.ok || !tokenData.access_token) {
      const errCode = sanitizeZohoText(tokenData.error || `http_${tokenResp.status}`);
      const reasonDetail =
        errCode.toLowerCase() === 'invalid_client'
          ? `Zoho (${opts.accountsBase}/oauth/v2/token) returned "invalid_client": ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in Cloud Run Secrets do not match an active Zoho OAuth client (client/secret mismatch, deleted/regenerated app, or mixed credentials from separate OAuth apps).`
          : `Zoho OAuth refresh failed at ${opts.accountsBase}/oauth/v2/token (${errCode}). Reconnect Zoho Books or verify Refresh Token and Client credentials.`;
      const combinedError = envMismatchError ? `${envMismatchError} | OAuth check: ${reasonDetail}` : reasonDetail;
      return {
        ok: false,
        verified: false,
        enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
        confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        envOrganizationId: envOrgId,
        connectedOrganizationId: '',
        connectedOrganizationName: '',
        currencyCode: '',
        region: opts.region,
        accountsBase: opts.accountsBase,
        apiBase: opts.apiBase,
        tokenSource: opts.tokenSource,
        organizations: [],
        error: combinedError,
        errorCode: errCode,
        steps: makeSteps({
          envOrgValidation: envOrgStep,
          oauthRefresh: { ok: false, status: 'FAILED', message: reasonDetail },
        }),
      };
    }
    freshAccessToken = tokenData.access_token;
    expiresInSec = Number(tokenData.expires_in || 3600);
  } catch (err) {
    const msg = sanitizeZohoText(err instanceof Error ? err.message : 'Unable to reach Zoho OAuth server.');
    return {
      ok: false,
      verified: false,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      envOrganizationId: envOrgId,
      connectedOrganizationId: '',
      connectedOrganizationName: '',
      currencyCode: '',
      region: opts.region,
      accountsBase: opts.accountsBase,
      apiBase: opts.apiBase,
      tokenSource: opts.tokenSource,
      organizations: [],
      error: msg,
      errorCode: 'oauth_network_error',
      steps: makeSteps({
        envOrgValidation: envOrgStep,
        oauthRefresh: { ok: false, status: 'FAILED', message: msg },
      }),
    };
  }

  const oauthStep: LiveZohoVerificationStep = {
    ok: true,
    status: 'PASSED',
    message: `OAuth refresh token verified via ${opts.accountsBase} (token source: ${opts.tokenSource}).`,
  };

  // Step 3: Call Zoho Books GET /organizations (strictly read-only; zero product or Sheet mutations)
  let organizations: ZohoOrgCandidate[] = [];
  try {
    const orgResp = await zohoRequestWithSanitizedLog<{
      organizations?: Array<{
        organization_id?: string;
        name?: string;
        currency_code?: string;
        is_default_org?: boolean;
      }>;
    }>(opts.apiBase, '/organizations', freshAccessToken, { method: 'GET' }, fetchImpl);

    organizations = (orgResp.organizations || [])
      .map((o) => ({
        organizationId: String(o.organization_id || '').trim(),
        name: String(o.name || 'Zoho Books Organization'),
        currencyCode: String(o.currency_code || 'INR'),
        isDefault: Boolean(o.is_default_org),
      }))
      .filter((o) => Boolean(o.organizationId));
  } catch (err) {
    const msg = sanitizeZohoText(err instanceof Error ? err.message : 'Failed to call Zoho Books /organizations API.');
    return {
      ok: false,
      verified: false,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      envOrganizationId: envOrgId,
      connectedOrganizationId: '',
      connectedOrganizationName: '',
      currencyCode: '',
      region: opts.region,
      accountsBase: opts.accountsBase,
      apiBase: opts.apiBase,
      tokenSource: opts.tokenSource,
      organizations: [],
      error: msg,
      errorCode: 'organizations_api_failed',
      steps: makeSteps({
        envOrgValidation: envOrgStep,
        oauthRefresh: oauthStep,
        organizationsApi: { ok: false, status: 'FAILED', message: msg },
      }),
    };
  }

  const orgApiStep: LiveZohoVerificationStep = {
    ok: true,
    status: 'PASSED',
    message: `Zoho Books /organizations returned ${organizations.length} organization(s).`,
  };

  // Step 4: Confirm connected organization ID matches 60057355319 (User ID: 60057355184)
  const orgSelect = selectEnforcedZohoOrganization(organizations);
  if (!orgSelect.ok) {
    return {
      ok: false,
      verified: false,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      envOrganizationId: envOrgId,
      connectedOrganizationId: '',
      connectedOrganizationName: '',
      currencyCode: '',
      region: opts.region,
      accountsBase: opts.accountsBase,
      apiBase: opts.apiBase,
      tokenSource: opts.tokenSource,
      organizations,
      error: orgSelect.error,
      errorCode: 'org_id_mismatch',
      steps: makeSteps({
        envOrgValidation: envOrgStep,
        oauthRefresh: oauthStep,
        organizationsApi: orgApiStep,
        organizationMatch: { ok: false, status: 'FAILED', message: orgSelect.error },
      }),
    };
  }

  const chosen = orgSelect.organization;
  const matchStep: LiveZohoVerificationStep = {
    ok: true,
    status: 'PASSED',
    message: `Confirmed Zoho account owns Organization: ${chosen.name} (${chosen.organizationId} · ${chosen.currencyCode || 'INR'}).`,
  };

  if (envMismatchError) {
    return {
      ok: false,
      verified: false,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      envOrganizationId: envOrgId,
      connectedOrganizationId: chosen.organizationId,
      connectedOrganizationName: chosen.name,
      currencyCode: chosen.currencyCode || 'INR',
      region: opts.region,
      accountsBase: opts.accountsBase,
      apiBase: opts.apiBase,
      tokenSource: opts.tokenSource,
      organizations,
      error: envMismatchError,
      errorCode: 'org_id_mismatch',
      steps: {
        envOrgValidation: envOrgStep,
        oauthRefresh: oauthStep,
        organizationsApi: orgApiStep,
        organizationMatch: matchStep,
      },
    };
  }

  if (opts.onTokenRefreshed) {
    opts.onTokenRefreshed(freshAccessToken, expiresInSec, organizations, chosen);
  }

  return {
    ok: true,
    verified: true,
    enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
    confirmedUserId: CONFIRMED_ZOHO_USER_ID,
    envOrganizationId: envOrgId,
    connectedOrganizationId: chosen.organizationId,
    connectedOrganizationName: chosen.name,
    currencyCode: chosen.currencyCode || 'INR',
    region: opts.region,
    accountsBase: opts.accountsBase,
    apiBase: opts.apiBase,
    tokenSource: opts.tokenSource,
    organizations,
    steps: {
      envOrgValidation: envOrgStep,
      oauthRefresh: oauthStep,
      organizationsApi: orgApiStep,
      organizationMatch: matchStep,
    },
  };
}

export type CompleteZohoOAuthExchangeResult =
  | {
      ok: true;
      accessToken: string;
      refreshToken: string;
      expiresIn: number;
      organization: ZohoOrgCandidate;
      organizations: ZohoOrgCandidate[];
    }
  | {
      ok: false;
      errorCode: string;
      error: string;
      organizations: ZohoOrgCandidate[];
    };

export async function completeZohoOAuthExchange(opts: {
  code: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  accountsBase: string;
  apiBase: string;
  envOrganizationId?: string;
  fetchImpl?: FetchLike;
}): Promise<CompleteZohoOAuthExchangeResult> {
  const fetchImpl = opts.fetchImpl || fetch;
  const envOrgId = String(opts.envOrganizationId || '').trim();

  if (envOrgId && envOrgId !== ENFORCED_ZOHO_ORG_ID) {
    return {
      ok: false,
      errorCode: 'org_id_mismatch',
      error: `Server environment ZOHO_ORGANIZATION_ID is "${envOrgId}", expected ${ENFORCED_ZOHO_ORG_ID}. Set ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in server Secrets before connecting.`,
      organizations: [],
    };
  }

  const tokenParams = new URLSearchParams({
    code: opts.code,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    redirect_uri: opts.redirectUri,
    grant_type: 'authorization_code',
  });

  const tokenRes = await fetchImpl(`${opts.accountsBase}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: tokenParams.toString(),
  });

  const tokenData = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    expires_in?: number;
    error?: string;
  };

  if (!tokenRes.ok || !tokenData.access_token) {
    const errCode = sanitizeZohoText(tokenData.error || `http_${tokenRes.status}`);
    return {
      ok: false,
      errorCode: errCode,
      error: `Failed to exchange Zoho authorization code (${errCode}). Please retry Reconnect Zoho Books.`,
      organizations: [],
    };
  }

  const orgResp = await zohoRequestWithSanitizedLog<{
    organizations?: Array<{
      organization_id?: string;
      name?: string;
      currency_code?: string;
      is_default_org?: boolean;
    }>;
  }>(opts.apiBase, '/organizations', tokenData.access_token, { method: 'GET' }, fetchImpl);

  const organizations: ZohoOrgCandidate[] = (orgResp.organizations || [])
    .map((org) => ({
      organizationId: String(org.organization_id || '').trim(),
      name: String(org.name || 'Zoho Books Organization'),
      currencyCode: String(org.currency_code || 'INR'),
      isDefault: Boolean(org.is_default_org),
    }))
    .filter((o) => Boolean(o.organizationId));

  if (organizations.length === 0) {
    return {
      ok: false,
      errorCode: 'no_organizations',
      error: `No Zoho Books organizations were found on the authenticated Zoho account. Required Organization ID is ${ENFORCED_ZOHO_ORG_ID}.`,
      organizations: [],
    };
  }

  const orgSelect = selectEnforcedZohoOrganization(organizations);
  if (!orgSelect.ok) {
    return {
      ok: false,
      errorCode: 'org_id_mismatch',
      error: orgSelect.error,
      organizations,
    };
  }

  return {
    ok: true,
    accessToken: tokenData.access_token,
    refreshToken: String(tokenData.refresh_token || ''),
    expiresIn: Number(tokenData.expires_in || 3600),
    organization: orgSelect.organization,
    organizations,
  };
}


