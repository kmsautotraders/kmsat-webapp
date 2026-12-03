import crypto from 'crypto';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = 3000;
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const STORE_PATH = path.resolve(DATA_DIR, 'kms_store.json');
const RAW_SESSION_SECRET = (process.env.SESSION_SECRET || '').trim();
const SESSION_SECRET =
  RAW_SESSION_SECRET ||
  (() => {
    console.warn(
      '[SECURITY WARNING] SESSION_SECRET is not set; using an ephemeral process-memory secret (sessions reset on container restart and are not shared across instances). Set SESSION_SECRET in Secrets for persistent sessions.'
    );
    return crypto.randomBytes(32).toString('hex');
  })();

interface ProductRecord {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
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

interface UserRecord {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Role: 'OWNER' | 'MECHANIC' | 'CUSTOMER';
  Customer_Code?: string;
  Vehicle_Model?: string;
  Password_Hash: string;
  Salt: string;
  Active: boolean;
  Created_At: string;
}

interface PurchaseRecord {
  Purchase_ID: string;
  Date: string;
  Supplier_Name: string;
  Invoice_No: string;
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Quantity: number;
  Purchase_Price: number;
  Total_Amount: number;
  Notes: string;
  Entered_By: string;
}

interface SaleRecord {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Buyer_Type: 'CUSTOMER' | 'MECHANIC';
  Buyer_Name: string;
  Buyer_User_ID: string;
  Buyer_Phone?: string;
  Subtotal: number;
  Total_Amount: number;
  Points_Earned: number;
  Payment_Mode: string;
  Credit_Status?: 'PENDING' | 'PAID';
  Credit_Paid_At?: string;
  Credit_Settled_Mode?: 'CASH' | 'UPI';
  Entered_By: string;
}

interface SaleItemRecord {
  Item_ID: string;
  Sale_ID: string;
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Quantity: number;
  Unit_Price: number;
  Line_Total: number;
}

interface StockMovementRecord {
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

interface SettingsMap {
  businessName: string;
  subtitle: string;
  currency: string;
  appsScriptUrl: string;
  customerPointsPer100: number;
  mechanicPointsPer100: number;
  pointValueInr: number;
}

type ZohoRegion = 'in' | 'com' | 'eu' | 'com.au' | 'jp';

interface ZohoOrganization {
  organizationId: string;
  name: string;
  currencyCode?: string;
  isDefault?: boolean;
}

interface ZohoConnection {
  region: ZohoRegion;
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  organizationId: string;
  organizationName: string;
  organizations: ZohoOrganization[];
  connectedAt: string;
  lastSyncAt?: string;
  syncedSaleIds?: string[];
}

interface OrderRequestItem {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Quantity: number;
  Unit_Price: number;
  Line_Total: number;
}

interface OrderRequestRecord {
  Order_ID: string;
  Order_No: string;
  Date: string;
  Buyer_Type: 'CUSTOMER' | 'MECHANIC';
  Buyer_Name: string;
  Contact_Phone: string;
  Buyer_User_ID: string;
  Customer_Code?: string;
  Request_Kind: 'ORDER' | 'SEARCH_ENQUIRY';
  Search_Query?: string;
  Notes: string;
  Items: OrderRequestItem[];
  Total_Amount: number;
  Estimated_Points: number;
  Status: 'NEW' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
}

interface CustomerSearchLeadRecord {
  Lead_ID: string;
  Date: string;
  Customer_Name: string;
  Contact_Phone: string;
  Search_Query: string;
  Category: string;
  Match_Count: number;
}

interface StoreData {
  PRODUCTS: ProductRecord[];
  USERS: UserRecord[];
  PURCHASES: PurchaseRecord[];
  SALES: SaleRecord[];
  SALE_ITEMS: SaleItemRecord[];
  STOCK_MOVEMENTS: StockMovementRecord[];
  ORDERS: OrderRequestRecord[];
  CUSTOMER_SEARCHES: CustomerSearchLeadRecord[];
  SETTINGS: SettingsMap;
  ZOHO?: ZohoConnection;
}

interface SessionPayload {
  jti: string;
  userId: string;
  username: string;
  fullName: string;
  role: 'OWNER' | 'MECHANIC' | 'CUSTOMER';
  customerCode?: string;
  exp: number;
}

interface AuthenticatedRequest extends Request {
  user?: SessionPayload;
}

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  if (!salt || !expectedHash) return false;
  const computed = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (computed.length !== expected.length) return false;
  return crypto.timingSafeEqual(computed, expected);
}

function timingSafeSecretMatch(input: string, secret: string): boolean {
  if (!input || !secret) return false;
  const inputDigest = crypto.createHash('sha256').update(input, 'utf8').digest();
  const secretDigest = crypto.createHash('sha256').update(secret, 'utf8').digest();
  return crypto.timingSafeEqual(inputDigest, secretDigest);
}

const BASE64URL_SEGMENT_RE = /^[A-Za-z0-9_-]+$/;
const DUMMY_PASSWORD_SALT = crypto.randomBytes(16).toString('hex');
const DUMMY_PASSWORD_HASH = hashPassword('kms-timing-equalizer-placeholder', DUMMY_PASSWORD_SALT);

// Process-local revocation map keyed by token jti. Does not persist across restarts or multiple instances.
const revokedTokens = new Map<string, number>();

function revokeToken(token: string, exp?: number): void {
  const now = Date.now();
  for (const [k, v] of revokedTokens.entries()) {
    if (v <= now) revokedTokens.delete(k);
  }
  if (!token) return;
  const payload = verifyToken(token);
  if (!payload?.jti) return;
  revokedTokens.set(payload.jti, exp && exp > now ? exp : payload.exp);
}

function signToken(payload: SessionPayload): string {
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

function verifyToken(token: string): SessionPayload | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (
    !payloadB64 ||
    !sigB64 ||
    !BASE64URL_SEGMENT_RE.test(payloadB64) ||
    !BASE64URL_SEGMENT_RE.test(sigB64)
  ) {
    return null;
  }
  const expectedSig = crypto.createHmac('sha256', SESSION_SECRET).update(payloadB64).digest('base64url');
  const a = Buffer.from(sigB64, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (
      !parsed ||
      typeof parsed.jti !== 'string' ||
      parsed.jti.trim().length < 8 ||
      typeof parsed.exp !== 'number' ||
      !Number.isFinite(parsed.exp) ||
      Date.now() > parsed.exp
    ) {
      return null;
    }
    const revokedExp = revokedTokens.get(parsed.jti);
    if (revokedExp !== undefined) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function calculatePoints(amount: number, ratePer100: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(ratePer100) || amount <= 0 || ratePer100 <= 0) {
    return 0;
  }
  return Math.floor((amount * ratePer100) / 100);
}

function generateNextCustomerCode(users: UserRecord[]): string {
  let maxNum = 1000;
  for (const u of users) {
    if (u.Customer_Code) {
      const m = /(\d+)$/.exec(u.Customer_Code);
      if (m) {
        const n = Number(m[1]);
        if (Number.isFinite(n) && n > maxNum) maxNum = n;
      }
    }
  }
  let candidateNum = maxNum + 1;
  while (users.some((u) => (u.Customer_Code || '').toUpperCase() === `KMS-C-${candidateNum}`)) {
    candidateNum++;
  }
  return `KMS-C-${candidateNum}`;
}

function createInitialStore(): StoreData {
  return {
    PRODUCTS: [],
    USERS: [],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    CUSTOMER_SEARCHES: [],
    SETTINGS: {
      businessName: 'KMS AUTO TRADERS',
      subtitle: 'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM',
      currency: 'INR',
      appsScriptUrl: '',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
    },
  };
}

function sanitizeImageUrl(rawUrl: unknown, _productName = '', _category = '', _sku = ''): string {
  const u = String(rawUrl || '').trim();
  if (
    u.startsWith('https://') ||
    u.startsWith('http://') ||
    u.startsWith('/uploads/') ||
    u.startsWith('/api/products/zoho-image/')
  ) {
    return u;
  }
  return '';
}

function cellToString(val: ExcelJS.CellValue): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string') return val.trim();
  if (typeof val === 'number' || typeof val === 'boolean') return String(val).trim();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'object') {
    if ('result' in val && val.result !== undefined && val.result !== null) {
      return String(val.result).trim();
    }
    if ('text' in val && typeof val.text === 'string') {
      return val.text.trim();
    }
    if ('richText' in val && Array.isArray(val.richText)) {
      return val.richText.map((r) => r.text || '').join('').trim();
    }
  }
  return String(val).trim();
}

function parseExcelNumber(raw: string, fallback = 0): number {
  const cleaned = raw.replace(/(?:rs\.?|inr)/gi, '').replace(/[₹,\s]/g, '');
  if (!cleaned) return fallback;
  const num = Number(cleaned);
  return Number.isFinite(num) ? Math.max(0, num) : fallback;
}

function normalizeHeaderKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]/g, '');
}

const ZOHO_REGIONS: Record<
  ZohoRegion,
  { label: string; accountsBase: string; apiBase: string }
> = {
  in: {
    label: 'India (zoho.in)',
    accountsBase: 'https://accounts.zoho.in',
    apiBase: 'https://www.zohoapis.in/books/v3',
  },
  com: {
    label: 'Global / US (zoho.com)',
    accountsBase: 'https://accounts.zoho.com',
    apiBase: 'https://www.zohoapis.com/books/v3',
  },
  eu: {
    label: 'Europe (zoho.eu)',
    accountsBase: 'https://accounts.zoho.eu',
    apiBase: 'https://www.zohoapis.eu/books/v3',
  },
  'com.au': {
    label: 'Australia (zoho.com.au)',
    accountsBase: 'https://accounts.zoho.com.au',
    apiBase: 'https://www.zohoapis.com.au/books/v3',
  },
  jp: {
    label: 'Japan (zoho.jp)',
    accountsBase: 'https://accounts.zoho.jp',
    apiBase: 'https://www.zohoapis.jp/books/v3',
  },
};

const zohoOAuthStates = new Map<string, { region: ZohoRegion; redirectUri: string; exp: number }>();

function parseZohoRegion(raw: unknown): ZohoRegion {
  const val = String(raw || 'in').trim() as ZohoRegion;
  return val in ZOHO_REGIONS ? val : 'in';
}

function resolveRegionFromAccountsServer(accountsServer: unknown, fallback: ZohoRegion): ZohoRegion {
  const raw = String(accountsServer || '').trim().replace(/\/+$/, '');
  for (const [key, cfg] of Object.entries(ZOHO_REGIONS)) {
    if (cfg.accountsBase === raw) {
      return key as ZohoRegion;
    }
  }
  return fallback;
}

function isAllowedAppOrigin(originCandidate: string): boolean {
  try {
    const u = new URL(originCandidate);
    if (u.protocol === 'https:' && (u.hostname.endsWith('.run.app') || u.hostname.endsWith('.web.app'))) {
      return true;
    }
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) {
      return true;
    }
    const envRaw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    if (envRaw && envRaw !== 'MY_APP_URL') {
      const envUrl = new URL(envRaw);
      if (u.origin === envUrl.origin) return true;
    }
    return false;
  } catch {
    return false;
  }
}

function getZohoRedirectUri(req?: Request): string {
  if (req) {
    const queryOrigin = String(req.query?.origin || '').trim().replace(/\/+$/, '');
    if (queryOrigin && isAllowedAppOrigin(queryOrigin)) {
      return `${new URL(queryOrigin).origin}/auth/zoho/callback`;
    }
    const headerOrigin = String(req.get('origin') || '').trim().replace(/\/+$/, '');
    if (headerOrigin && isAllowedAppOrigin(headerOrigin)) {
      return `${new URL(headerOrigin).origin}/auth/zoho/callback`;
    }
    const fwdHost = String(req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
    const fwdProto = String(req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
    if (fwdHost && !fwdHost.startsWith('127.0.0.1') && !fwdHost.startsWith('localhost')) {
      const candidate = `${fwdProto}://${fwdHost}`;
      if (isAllowedAppOrigin(candidate)) {
        return `${new URL(candidate).origin}/auth/zoho/callback`;
      }
    }
  }
  const raw = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (raw && raw !== 'MY_APP_URL') {
    return `${raw}/auth/zoho/callback`;
  }
  return `http://localhost:${PORT}/auth/zoho/callback`;
}

async function ensureValidZohoAccessToken(
  store: StoreData
): Promise<{ token: string; apiBase: string; orgId: string }> {
  const envClientId = (process.env.ZOHO_CLIENT_ID || '').trim();
  const envClientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
  const envRefreshToken = (process.env.ZOHO_REFRESH_TOKEN || '').trim();
  const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
  const envRegion = parseZohoRegion(process.env.ZOHO_REGION || store.ZOHO?.region || 'in');

  // Auto-bootstrap Zoho connection from server environment variables when available (critical after Cloud Run deploy)
  if ((!store.ZOHO || (!store.ZOHO.accessToken && !store.ZOHO.refreshToken)) && envRefreshToken) {
    if (!envClientId || !envClientSecret) {
      throw new Error('Zoho Books configuration incomplete: ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET are required.');
    }
    const regionCfg = ZOHO_REGIONS[envRegion];
    const params = new URLSearchParams({
      refresh_token: envRefreshToken,
      client_id: envClientId,
      client_secret: envClientSecret,
      grant_type: 'refresh_token',
    });
    const tokenRes = await fetch(`${regionCfg.accountsBase}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: params.toString(),
    });
    const tokenData = (await tokenRes.json()) as {
      access_token?: string;
      expires_in?: number;
      error?: string;
    };
    if (!tokenRes.ok || !tokenData.access_token) {
      throw new Error(tokenData.error || 'Failed to authenticate with Zoho Books API.');
    }

    const orgResp = await zohoApiRequest<{
      organizations?: Array<{
        organization_id?: string;
        name?: string;
        currency_code?: string;
        is_default_org?: boolean;
      }>;
    }>(regionCfg.apiBase, '/organizations', tokenData.access_token);

    const organizations: ZohoOrganization[] = (orgResp.organizations || [])
      .map((org) => ({
        organizationId: String(org.organization_id || ''),
        name: String(org.name || 'Zoho Books Organization'),
        currencyCode: String(org.currency_code || 'INR'),
        isDefault: Boolean(org.is_default_org),
      }))
      .filter((o) => Boolean(o.organizationId));

    const chosen =
      (envOrgId ? organizations.find((o) => o.organizationId === envOrgId) : undefined) ||
      organizations.find((o) => o.isDefault) ||
      organizations[0];

    const resolvedOrgId = chosen?.organizationId || envOrgId;
    if (!resolvedOrgId) {
      throw new Error('No Zoho Books organization found for configured credentials.');
    }

    store.ZOHO = {
      region: envRegion,
      accessToken: tokenData.access_token,
      refreshToken: envRefreshToken,
      expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
      organizationId: resolvedOrgId,
      organizationName: chosen?.name || 'Zoho Books Organization',
      organizations,
      connectedAt: new Date().toISOString(),
      lastSyncAt: '',
      syncedSaleIds: [],
    };
    saveStore(store);

    return {
      token: store.ZOHO.accessToken,
      apiBase: regionCfg.apiBase,
      orgId: store.ZOHO.organizationId,
    };
  }

  if (!store.ZOHO || (!store.ZOHO.accessToken && !store.ZOHO.refreshToken)) {
    throw new Error('Zoho Books API is not connected. Please connect Zoho Books in Owner Settings.');
  }
  const regionCfg = ZOHO_REGIONS[parseZohoRegion(store.ZOHO.region)];
  if (!store.ZOHO.organizationId) {
    throw new Error('No Zoho Books organization selected.');
  }

  if (Date.now() < store.ZOHO.expiresAt - 60_000 && store.ZOHO.accessToken) {
    return {
      token: store.ZOHO.accessToken,
      apiBase: regionCfg.apiBase,
      orgId: store.ZOHO.organizationId,
    };
  }

  const refreshTokenToUse = store.ZOHO.refreshToken || envRefreshToken;
  if (!envClientId || !envClientSecret || !refreshTokenToUse) {
    throw new Error('Zoho session expired. Please reconnect Zoho Books in Owner Settings.');
  }

  const params = new URLSearchParams({
    refresh_token: refreshTokenToUse,
    client_id: envClientId,
    client_secret: envClientSecret,
    grant_type: 'refresh_token',
  });
  const tokenRes = await fetch(`${regionCfg.accountsBase}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  const tokenData = (await tokenRes.json()) as {
    access_token?: string;
    expires_in?: number;
    error?: string;
  };
  if (!tokenRes.ok || !tokenData.access_token) {
    throw new Error(tokenData.error || 'Failed to refresh Zoho Books access token.');
  }

  store.ZOHO.accessToken = tokenData.access_token;
  store.ZOHO.expiresAt = Date.now() + Number(tokenData.expires_in || 3600) * 1000;
  saveStore(store);

  return {
    token: store.ZOHO.accessToken,
    apiBase: regionCfg.apiBase,
    orgId: store.ZOHO.organizationId,
  };
}

async function zohoApiRequest<T = Record<string, unknown>>(
  apiBase: string,
  pathWithQuery: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  const resp = await fetch(`${apiBase}${pathWithQuery}`, {
    ...init,
    headers: {
      Authorization: `Zoho-oauthtoken ${token}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = (await resp.json()) as { code?: number; message?: string } & T;
  if (!resp.ok || (data.code !== undefined && data.code !== 0)) {
    throw new Error(data.message || `Zoho Books API error (${resp.status})`);
  }
  return data;
}

interface ZohoRawItem {
  item_id?: string;
  name?: string;
  sku?: string;
  category_name?: string;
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

function extractZohoCustomNumber(item: ZohoRawItem, keys: string[]): number | null {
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

let inFlightZohoProductsPromise: Promise<ProductRecord[]> | null = null;

async function fetchProductsFromZohoBooks(store: StoreData): Promise<ProductRecord[]> {
  if (inFlightZohoProductsPromise) {
    return inFlightZohoProductsPromise;
  }

  inFlightZohoProductsPromise = (async () => {
    const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);

    const existingByZohoId = new Map<string, ProductRecord>();
    const existingBySku = new Map<string, ProductRecord>();
    for (const p of store.PRODUCTS) {
      if (p.Zoho_Item_ID) existingByZohoId.set(p.Zoho_Item_ID.trim(), p);
      if (p.SKU) existingBySku.set(p.SKU.trim().toUpperCase(), p);
    }

    const zohoProducts: ProductRecord[] = [];
    let page = 1;
    let hasMore = true;

    while (hasMore && page <= 25) {
      const listRes = await zohoApiRequest<{
        items?: ZohoRawItem[];
        page_context?: { has_more_page?: boolean };
      }>(apiBase, `/items?organization_id=${encodeURIComponent(orgId)}&page=${page}&per_page=200`, token);

      for (const item of listRes.items || []) {
        const zohoItemId = String(item.item_id || '').trim();
        const name = String(item.name || '').trim();
        if (!zohoItemId || !name) continue;

        const sku = String(item.sku || `ZOHO-${zohoItemId}`).trim().toUpperCase();
        const existing = existingByZohoId.get(zohoItemId) || existingBySku.get(sku);

        const retail = Math.max(0, Number(item.rate ?? 0));
        const purchase = Math.max(0, Number(item.purchase_rate ?? 0));
        const stockRaw = item.stock_on_hand ?? item.available_stock ?? 0;
        const stockQty = Math.max(0, Math.floor(Number(stockRaw || 0)));
        const minStock = Math.max(0, Math.floor(Number(item.reorder_level ?? 5)));
        const status: 'ACTIVE' | 'INACTIVE' =
          String(item.status || '').toLowerCase() === 'inactive' ? 'INACTIVE' : 'ACTIVE';

        const desc = String(item.description || '');
        const descCat = /Category:\s*([^|]+)/i.exec(desc)?.[1]?.trim();
        const descMrp = Number(/MRP:\s*([0-9.]+)/i.exec(desc)?.[1] || 0);
        const descMech = Number(/Mechanic Price:\s*([0-9.]+)/i.exec(desc)?.[1] || 0);

        const cfMrp = extractZohoCustomNumber(item, ['mrp', 'cf_mrp']);
        const cfMech = extractZohoCustomNumber(item, ['mechanic_price', 'mechanic rate', 'cf_mechanic_price']);

        const mrp =
          cfMrp ??
          (descMrp > 0 ? descMrp : existing && existing.MRP > 0 && existing.Retail_Price === retail ? existing.MRP : retail);

        const mechanicPrice =
          cfMech ??
          (descMech > 0
            ? descMech
            : existing && existing.Mechanic_Price > 0 && existing.Retail_Price === retail
              ? existing.Mechanic_Price
              : Math.round(retail * 0.85));

        const category = String(item.category_name || descCat || existing?.Category || 'General').trim() || 'General';
        const hasZohoImage = Boolean(item.image_name || item.image_document_id);
        const imageVer = String(item.image_document_id || item.image_name || '').trim();
        const imageUrl = hasZohoImage
          ? `/api/products/zoho-image/${encodeURIComponent(zohoItemId)}${imageVer ? `?v=${encodeURIComponent(imageVer)}` : ''}`
          : '';

        zohoProducts.push({
          Product_ID: existing?.Product_ID || zohoItemId,
          Product_Name: name,
          SKU: sku,
          Category: category,
          MRP: mrp,
          Retail_Price: retail,
          Mechanic_Price: mechanicPrice,
          Purchase_Price: purchase,
          Current_Stock: stockQty,
          Minimum_Stock: minStock,
          Status: status,
          Image_URL: imageUrl,
          Zoho_Item_ID: zohoItemId,
        });
      }

      hasMore = Boolean(listRes.page_context?.has_more_page);
      page++;
    }

    store.PRODUCTS = zohoProducts;
    if (store.ZOHO) {
      store.ZOHO.lastSyncAt = new Date().toISOString();
    }
    saveStore(store);
    return zohoProducts;
  })();

  try {
    return await inFlightZohoProductsPromise;
  } finally {
    inFlightZohoProductsPromise = null;
  }
}

function loadStore(): StoreData {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  const raw = fs.readFileSync(STORE_PATH, 'utf8');
  const parsed = JSON.parse(raw) as StoreData;
  let migrated = false;
  parsed.PRODUCTS = (parsed.PRODUCTS || []).map((p) => {
    const legacy = p as ProductRecord & { HSN?: string; Opening_Stock?: number };
    if (p.Image_URL === undefined || legacy.HSN !== undefined || legacy.Opening_Stock !== undefined) {
      migrated = true;
      const { HSN: _hsn, Opening_Stock: _opening, ...clean } = legacy;
      return {
        ...clean,
        Image_URL: p.Image_URL === undefined ? '' : p.Image_URL,
      };
    }
    return p;
  });
  if (
    parsed.SETTINGS.customerPointsPer100 === undefined ||
    parsed.SETTINGS.mechanicPointsPer100 === undefined ||
    parsed.SETTINGS.pointValueInr === undefined
  ) {
    migrated = true;
    parsed.SETTINGS = {
      ...parsed.SETTINGS,
      customerPointsPer100: Number.isFinite(Number(parsed.SETTINGS.customerPointsPer100))
        ? Math.max(0, Number(parsed.SETTINGS.customerPointsPer100))
        : 1,
      mechanicPointsPer100: Number.isFinite(Number(parsed.SETTINGS.mechanicPointsPer100))
        ? Math.max(0, Number(parsed.SETTINGS.mechanicPointsPer100))
        : 2,
      pointValueInr: Number.isFinite(Number(parsed.SETTINGS.pointValueInr))
        ? Math.max(0, Number(parsed.SETTINGS.pointValueInr))
        : 1,
    };
  }
  parsed.SALES = parsed.SALES.map((s) => {
    if (s.Points_Earned === undefined || !Number.isFinite(Number(s.Points_Earned))) {
      migrated = true;
      const rate =
        s.Buyer_Type === 'MECHANIC'
          ? parsed.SETTINGS.mechanicPointsPer100
          : parsed.SETTINGS.customerPointsPer100;
      return {
        ...s,
        Points_Earned: calculatePoints(s.Total_Amount, rate),
      };
    }
    return s;
  });
  if (!Array.isArray(parsed.ORDERS)) {
    migrated = true;
    parsed.ORDERS = [];
  }
  if (!Array.isArray(parsed.CUSTOMER_SEARCHES)) {
    migrated = true;
    parsed.CUSTOMER_SEARCHES = [];
  }
  if (migrated) {
    saveStore(parsed);
  }
  return parsed;
}

function saveStore(data: StoreData): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(data, null, 2), 'utf8');
}

function computeAvailability(currentStock: number, minimumStock: number, status: string): string {
  if (status === 'INACTIVE') return 'Unavailable';
  if (currentStock <= 0) return 'Out of Stock';
  if (currentStock <= minimumStock) return 'Low Stock';
  return 'In Stock';
}

function requireAuth(allowedRoles: Array<'OWNER' | 'MECHANIC' | 'CUSTOMER'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ ok: false, error: 'Authentication required. Please sign in.' });
      return;
    }
    if (!allowedRoles.includes(payload.role)) {
      res.status(403).json({ ok: false, error: 'Access denied for this role.' });
      return;
    }
    if (payload.userId === 'USR-ENV-OWNER') {
      const envPasscodeSet = Boolean(process.env.OWNER_PASSCODE && process.env.OWNER_PASSCODE.trim().length > 0);
      const envOwnerUsername = (process.env.OWNER_USERNAME || '').trim().toLowerCase();
      const usernameAllowed = !envOwnerUsername || payload.username.toLowerCase() === envOwnerUsername;
      if (!envPasscodeSet || payload.role !== 'OWNER' || !usernameAllowed) {
        res.status(401).json({ ok: false, error: 'Owner session is invalid or expired. Please sign in again.' });
        return;
      }
    } else {
      const store = loadStore();
      const activeUser = store.USERS.find((u) => u.User_ID === payload.userId && u.Active);
      if (!activeUser) {
        res.status(401).json({ ok: false, error: 'Account is inactive or no longer exists. Please sign in again.' });
        return;
      }
      if (activeUser.Role !== payload.role || !allowedRoles.includes(activeUser.Role)) {
        res.status(403).json({ ok: false, error: 'Access denied for this role.' });
        return;
      }
    }
    req.user = payload;
    next();
  };
}

const CODE_BUNDLE_FILES = [
  { id: 'apps-script', label: 'Google Apps Script (Code.gs)', relPath: 'google-apps-script/Code.gs', lang: 'javascript' },
  { id: 'setup-guide', label: 'Setup & APK Install Guide', relPath: 'android-kotlin/SETUP_AND_APK_GUIDE.md', lang: 'markdown' },
  { id: 'main-activity', label: 'MainActivity.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/MainActivity.kt', lang: 'kotlin' },
  { id: 'home-screen', label: 'HomeScreen.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/HomeScreen.kt', lang: 'kotlin' },
  { id: 'customer-screen', label: 'CustomerCatalogScreen.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/CustomerCatalogScreen.kt', lang: 'kotlin' },
  { id: 'login-screen', label: 'LoginScreen.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/LoginScreen.kt', lang: 'kotlin' },
  { id: 'mechanic-screen', label: 'MechanicCatalogScreen.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/MechanicCatalogScreen.kt', lang: 'kotlin' },
  { id: 'owner-screen', label: 'OwnerDashboardScreen.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/OwnerDashboardScreen.kt', lang: 'kotlin' },
  { id: 'api-client', label: 'ApiClient.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ApiClient.kt', lang: 'kotlin' },
  { id: 'models', label: 'Models.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/Models.kt', lang: 'kotlin' },
  { id: 'theme', label: 'Theme.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/theme/Theme.kt', lang: 'kotlin' },
  { id: 'gradle-app', label: 'app/build.gradle.kts', relPath: 'android-kotlin/app/build.gradle.kts', lang: 'kotlin' },
  { id: 'manifest', label: 'AndroidManifest.xml', relPath: 'android-kotlin/app/src/main/AndroidManifest.xml', lang: 'xml' },
];

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  app.use('/uploads', express.static(UPLOADS_DIR));
  app.use('/uploads', (_req, res) => {
    res.status(404).end();
  });
  app.use('/api', (_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    next();
  });

  /* ---------- AUTH ROUTES ---------- */

  app.get('/api/auth/status', (_req, res) => {
    const store = loadStore();
    const envPasscodeSet = Boolean(process.env.OWNER_PASSCODE && process.env.OWNER_PASSCODE.trim().length > 0);
    const ownerClaimed = store.USERS.some((u) => u.Role === 'OWNER' && u.Active);
    const hasMechanics = store.USERS.some((u) => u.Role === 'MECHANIC' && u.Active);
    res.json({
      ok: true,
      ownerConfigured: envPasscodeSet || ownerClaimed,
      hasMechanics,
    });
  });

  app.post('/api/auth/claim-owner', (req, res) => {
    const store = loadStore();
    const envPasscodeSet = Boolean(process.env.OWNER_PASSCODE && process.env.OWNER_PASSCODE.trim().length > 0);
    const ownerExists = store.USERS.some((u) => u.Role === 'OWNER' && u.Active);
    if (envPasscodeSet || ownerExists) {
      res.status(409).json({ ok: false, error: 'Owner account is already configured. Please sign in.' });
      return;
    }

    const username = String(req.body?.username || '').trim().toLowerCase();
    const fullName = String(req.body?.fullName || 'Owner').trim();
    const phone = String(req.body?.phone || '').trim();
    const password = String(req.body?.password || '');

    if (!username || username.length < 3 || password.length < 4) {
      res.status(400).json({ ok: false, error: 'Username (min 3 chars) and password (min 4 chars) required.' });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    const user: UserRecord = {
      User_ID: `USR-${Date.now()}`,
      Username: username,
      Full_Name: fullName,
      Phone: phone,
      Role: 'OWNER',
      Password_Hash: hash,
      Salt: salt,
      Active: true,
      Created_At: new Date().toISOString(),
    };
    store.USERS.push(user);
    saveStore(store);

    const payload: SessionPayload = {
      jti: crypto.randomUUID(),
      userId: user.User_ID,
      username: user.Username,
      fullName: user.Full_Name,
      role: 'OWNER',
      exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
    };
    res.json({
      ok: true,
      token: signToken(payload),
      user: { userId: user.User_ID, username: user.Username, fullName: user.Full_Name, role: 'OWNER' },
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const expectedRole = String(req.body?.expectedRole || '').trim().toUpperCase();

    if (!username || !password) {
      res.status(400).json({ ok: false, error: 'Username and password are required.' });
      return;
    }

    const store = loadStore();

    // Environment override for Owner login: require configured Owner username + timing-safe digest match
    const envPasscode = process.env.OWNER_PASSCODE?.trim();
    if (expectedRole === 'OWNER' && envPasscode) {
      const configuredEnvOwnerUsername = (process.env.OWNER_USERNAME || '').trim().toLowerCase();
      const matchedStoreOwner = store.USERS.find(
        (u) => u.Role === 'OWNER' && u.Active && u.Username.toLowerCase() === username
      );
      const allowedUsernameMatch = configuredEnvOwnerUsername
        ? timingSafeSecretMatch(username, configuredEnvOwnerUsername)
        : Boolean(matchedStoreOwner);

      if (allowedUsernameMatch && timingSafeSecretMatch(password, envPasscode)) {
        const userId = matchedStoreOwner ? matchedStoreOwner.User_ID : 'USR-ENV-OWNER';
        const resolvedUsername = matchedStoreOwner ? matchedStoreOwner.Username : configuredEnvOwnerUsername;
        const resolvedFullName = matchedStoreOwner ? matchedStoreOwner.Full_Name : 'KMS Owner';
        const payload: SessionPayload = {
          jti: crypto.randomUUID(),
          userId,
          username: resolvedUsername,
          fullName: resolvedFullName,
          role: 'OWNER',
          exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
        };
        res.json({
          ok: true,
          token: signToken(payload),
          user: { userId: payload.userId, username: payload.username, fullName: payload.fullName, role: 'OWNER' },
        });
        return;
      }
    }

    const inputDigits = username.replace(/\D/g, '');
    const matchingUsers = store.USERS.filter((u) => {
      if (u.Username.toLowerCase() === username) return true;
      if (u.Customer_Code && u.Customer_Code.toLowerCase() === username) return true;
      if (inputDigits.length >= 7 && u.Phone) {
        const userDigits = u.Phone.replace(/\D/g, '');
        if (userDigits.length >= 7 && userDigits.slice(-10) === inputDigits.slice(-10)) {
          return true;
        }
      }
      return false;
    });

    // Verify password first before checking role to prevent unauthenticated role enumeration
    let verifiedUser: UserRecord | undefined;
    if (matchingUsers.length === 0) {
      verifyPassword(password, DUMMY_PASSWORD_SALT, DUMMY_PASSWORD_HASH);
    } else {
      for (const candidate of matchingUsers) {
        if (verifyPassword(password, candidate.Salt, candidate.Password_Hash) && candidate.Active) {
          verifiedUser = candidate;
          if (!expectedRole || candidate.Role === expectedRole) {
            break;
          }
        }
      }
    }

    if (verifiedUser) {
      if (expectedRole && verifiedUser.Role !== expectedRole) {
        res.status(403).json({
          ok: false,
          error: `Access denied. Only ${expectedRole} accounts can sign in to this portal.`,
        });
        return;
      }

      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: verifiedUser.User_ID,
        username: verifiedUser.Username,
        fullName: verifiedUser.Full_Name,
        role: verifiedUser.Role,
        customerCode: verifiedUser.Customer_Code,
        exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
      };
      res.json({
        ok: true,
        token: signToken(payload),
        user: {
          userId: verifiedUser.User_ID,
          username: verifiedUser.Username,
          fullName: verifiedUser.Full_Name,
          role: verifiedUser.Role,
          customerCode: verifiedUser.Customer_Code,
        },
      });
      return;
    }

    // Fallback: verify Owner credentials against configured Apps Script Web App if present
    // Never treat Apps Script failure as success and never overwrite existing local password hashes/salts.
    const existingLocalOwner = store.USERS.find(
      (u) => u.Username.toLowerCase() === username && u.Role === 'OWNER'
    );
    const localOwnerDisabled = Boolean(existingLocalOwner && !existingLocalOwner.Active);

    if (expectedRole === 'OWNER' && !localOwnerDisabled && store.SETTINGS.appsScriptUrl) {
      const check = validateAppsScriptUrl(store.SETTINGS.appsScriptUrl);
      if (check.ok) {
        try {
          const sheetResp = await callAppsScript<{
            token?: string;
            user?: { userId?: string; username?: string; fullName?: string; role?: string };
          }>(check.url, {
            action: 'login',
            username,
            password,
            expectedRole: 'OWNER',
          });
          const sheetRole = String(sheetResp.user?.role || '').toUpperCase();
          const sheetUsername = String(sheetResp.user?.username || username).trim().toLowerCase();
          if (
            (sheetResp.ok === true || sheetResp.success === true) &&
            typeof sheetResp.token === 'string' &&
            sheetResp.token.trim().length > 0 &&
            sheetRole === 'OWNER' &&
            sheetUsername === username
          ) {
            let sessionUser = existingLocalOwner;
            if (!sessionUser) {
              const salt = crypto.randomBytes(16).toString('hex');
              const hash = hashPassword(password, salt);
              sessionUser = {
                User_ID: String(sheetResp.user?.userId || `USR-${Date.now()}`),
                Username: username,
                Full_Name: String(sheetResp.user?.fullName || 'KMS Owner').trim(),
                Phone: '',
                Role: 'OWNER',
                Password_Hash: hash,
                Salt: salt,
                Active: true,
                Created_At: new Date().toISOString(),
              };
              store.USERS.push(sessionUser);
              saveStore(store);
            }

            const payload: SessionPayload = {
              jti: crypto.randomUUID(),
              userId: sessionUser.User_ID,
              username: sessionUser.Username,
              fullName: sessionUser.Full_Name,
              role: 'OWNER',
              exp: Date.now() + 1000 * 60 * 60 * 24 * 7,
            };
            res.json({
              ok: true,
              token: signToken(payload),
              user: {
                userId: sessionUser.User_ID,
                username: sessionUser.Username,
                fullName: sessionUser.Full_Name,
                role: 'OWNER',
              },
            });
            return;
          }
        } catch {
          // Apps Script unreachable or rejected auth; fall through to standard 401 below
        }
      }
    }

    res.status(401).json({ ok: false, error: 'Invalid Mobile No. / ID / username or password.' });
  });

  app.post('/api/auth/logout', (req, res) => {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
    if (token) {
      revokeToken(token);
    }
    res.json({ ok: true });
  });

  app.get('/api/auth/verify-owner', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/customer/me', requireAuth(['CUSTOMER', 'OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const user = store.USERS.find((u) => u.User_ID === req.user?.userId && u.Active);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Customer account not found or inactive.' });
      return;
    }
    const mySales = store.SALES.filter(
      (s) => s.Buyer_Type === 'CUSTOMER' && s.Buyer_User_ID === user.User_ID
    );
    const earnedPoints = mySales.reduce((acc, s) => acc + (s.Points_Earned || 0), 0);
    const totalSpend = mySales.reduce((acc, s) => acc + s.Total_Amount, 0);

    res.json({
      ok: true,
      customer: {
        userId: user.User_ID,
        username: user.Username,
        customerCode: user.Customer_Code || user.Username.toUpperCase(),
        fullName: user.Full_Name,
        phone: user.Phone,
        vehicleModel: user.Vehicle_Model || '',
      },
      myPointsSummary: {
        earnedPoints,
        rewardValueInr: Number((earnedPoints * store.SETTINGS.pointValueInr).toFixed(2)),
        ordersCount: mySales.length,
        totalSpend,
      },
      recentInvoices: mySales.slice(0, 10).map((s) => ({
        invoiceNo: s.Invoice_No,
        date: s.Date,
        totalAmount: s.Total_Amount,
        pointsEarned: s.Points_Earned || 0,
        paymentMode: s.Payment_Mode,
      })),
    });
  });

  app.post('/api/customer/ledger', async (req, res) => {
    const store = loadStore();
    const authHeader = String(req.headers.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenPayload = bearerToken ? verifyToken(bearerToken) : null;

    const normalizePhone = (raw: string) => String(raw || '').replace(/\D/g, '');
    const phonesMatch = (a: string, b: string) => {
      const da = normalizePhone(a);
      const db = normalizePhone(b);
      if (da.length < 7 || db.length < 7) return false;
      return da.slice(-10) === db.slice(-10);
    };

    let buyerUserId = '';
    let customerCode = '';
    let customerName = '';
    let contactPhone = '';

    if (tokenPayload && tokenPayload.role === 'CUSTOMER') {
      const authedUser = store.USERS.find((u) => u.User_ID === tokenPayload.userId && u.Active);
      if (!authedUser) {
        res.status(401).json({ ok: false, error: 'Customer session is inactive. Please sign in again.' });
        return;
      }
      buyerUserId = authedUser.User_ID;
      customerCode = authedUser.Customer_Code || authedUser.Username.toUpperCase();
      customerName = authedUser.Full_Name;
      contactPhone = authedUser.Phone;
    } else {
      customerCode = String(req.body?.customerCode || '').trim().toUpperCase().slice(0, 40);
      customerName = String(req.body?.customerName || '').trim().slice(0, 80);
      contactPhone = String(req.body?.contactPhone || '').trim().slice(0, 30);

      const phoneDigits = normalizePhone(contactPhone);
      if (phoneDigits.length < 7 || (!customerCode && customerName.length < 2)) {
        res.status(400).json({
          ok: false,
          error: 'Enter your Mobile No. along with your Regular Customer ID or Name to view your ledger.',
        });
        return;
      }

      // Match registered customer if Customer ID or Name + Phone matches
      const matchedUser = store.USERS.find((u) => {
        if (u.Role !== 'CUSTOMER' || !u.Active) return false;
        const uCode = (u.Customer_Code || u.Username).toUpperCase();
        if (customerCode && uCode === customerCode && phonesMatch(u.Phone, contactPhone)) {
          return true;
        }
        if (
          customerName &&
          phonesMatch(u.Phone, contactPhone) &&
          u.Full_Name.toLowerCase().includes(customerName.toLowerCase())
        ) {
          return true;
        }
        return false;
      });
      if (matchedUser) {
        buyerUserId = matchedUser.User_ID;
        customerCode = matchedUser.Customer_Code || matchedUser.Username.toUpperCase();
        customerName = matchedUser.Full_Name;
        contactPhone = matchedUser.Phone;
      }
    }

    type LedgerTx = {
      saleId: string;
      invoiceNo: string;
      date: string;
      buyerName: string;
      paymentMode: string;
      subtotal: number;
      totalAmount: number;
      pointsEarned: number;
      source: 'GOOGLE_SHEET' | 'LOCAL_STORE';
      items: Array<{
        productId: string;
        productName: string;
        sku: string;
        quantity: number;
        unitPrice: number;
        lineTotal: number;
      }>;
    };

    const sheetTxs: LedgerTx[] = [];
    const appsScriptUrl = (store.SETTINGS.appsScriptUrl || '').trim();
    let sheetLinked = false;
    let source: 'google_sheet' | 'local_fallback' | 'local_only' = 'local_only';
    let sheetNotice: string | undefined;

    if (appsScriptUrl) {
      const check = validateAppsScriptUrl(appsScriptUrl);
      if (check.ok) {
        sheetLinked = true;
        try {
          const gsData = await callAppsScript<{
            transactions?: Array<Record<string, unknown>>;
          }>(check.url, {
            action: 'getCustomerLedger',
            buyerUserId,
            customerCode,
            customerName,
            contactPhone,
          });
          if ((gsData.ok || gsData.success) && Array.isArray(gsData.transactions)) {
            source = 'google_sheet';
            for (const row of gsData.transactions) {
              const rawItems = Array.isArray(row.items) ? row.items : [];
              sheetTxs.push({
                saleId: String(row.saleId || ''),
                invoiceNo: String(row.invoiceNo || row.saleId || ''),
                date: String(row.date || ''),
                buyerName: String(row.buyerName || customerName),
                paymentMode: String(row.paymentMode || 'CASH'),
                subtotal: Number(row.subtotal ?? row.totalAmount ?? 0),
                totalAmount: Number(row.totalAmount || 0),
                pointsEarned: Number(
                  row.pointsEarned !== undefined
                    ? row.pointsEarned
                    : calculatePoints(Number(row.totalAmount || 0), store.SETTINGS.customerPointsPer100)
                ),
                source: 'GOOGLE_SHEET',
                items: rawItems.map((it) => ({
                  productId: String((it as Record<string, unknown>).productId || ''),
                  productName: String((it as Record<string, unknown>).productName || ''),
                  sku: String((it as Record<string, unknown>).sku || ''),
                  quantity: Number((it as Record<string, unknown>).quantity || 0),
                  unitPrice: Number((it as Record<string, unknown>).unitPrice || 0),
                  lineTotal: Number((it as Record<string, unknown>).lineTotal || 0),
                })),
              });
            }
          } else {
            source = 'local_fallback';
            sheetNotice =
              gsData.error && /unknown action|invalid (api )?action/i.test(gsData.error)
                ? 'Linked Google Sheet API does not expose getCustomerLedger; showing synced store ledger.'
                : gsData.error || 'Google Sheet ledger unavailable; showing synced store ledger.';
          }
        } catch {
          source = 'local_fallback';
          sheetNotice = 'Unable to reach linked Google Sheet right now; showing local synced ledger.';
        }
      }
    }

    // Build local store matches & merge (deduped by saleId / invoiceNo)
    const itemsBySaleId = new Map<string, LedgerTx['items']>();
    for (const it of store.SALE_ITEMS) {
      const list = itemsBySaleId.get(it.Sale_ID) || [];
      list.push({
        productId: it.Product_ID,
        productName: it.Product_Name,
        sku: it.SKU,
        quantity: it.Quantity,
        unitPrice: it.Unit_Price,
        lineTotal: it.Line_Total,
      });
      itemsBySaleId.set(it.Sale_ID, list);
    }

    const mergedByKey = new Map<string, LedgerTx>();
    for (const tx of sheetTxs) {
      mergedByKey.set(tx.saleId || tx.invoiceNo, tx);
    }

    const nameLower = customerName.toLowerCase();
    for (const s of store.SALES) {
      if (s.Buyer_Type !== 'CUSTOMER') continue;
      const buyerLower = s.Buyer_Name.toLowerCase();
      const matched =
        (buyerUserId && s.Buyer_User_ID === buyerUserId) ||
        (customerCode && s.Buyer_Name.toUpperCase().includes(customerCode)) ||
        (phonesMatch(s.Buyer_Name, contactPhone) && (!nameLower || buyerLower.includes(nameLower)));

      if (!matched) continue;
      const key = s.Sale_ID || s.Invoice_No;
      if (!mergedByKey.has(key)) {
        mergedByKey.set(key, {
          saleId: s.Sale_ID,
          invoiceNo: s.Invoice_No,
          date: s.Date,
          buyerName: s.Buyer_Name,
          paymentMode: s.Payment_Mode,
          subtotal: s.Subtotal,
          totalAmount: s.Total_Amount,
          pointsEarned: s.Points_Earned ?? calculatePoints(s.Total_Amount, store.SETTINGS.customerPointsPer100),
          source: 'LOCAL_STORE',
          items: itemsBySaleId.get(s.Sale_ID) || [],
        });
      }
    }

    const transactions = Array.from(mergedByKey.values()).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    const matchingOrders = store.ORDERS.filter((o) => {
      if (o.Buyer_Type !== 'CUSTOMER') return false;
      if (buyerUserId && o.Buyer_User_ID === buyerUserId) return true;
      if (customerCode && o.Customer_Code && o.Customer_Code.toUpperCase() === customerCode) return true;
      return (
        phonesMatch(o.Contact_Phone, contactPhone) &&
        (!nameLower || o.Buyer_Name.toLowerCase().includes(nameLower))
      );
    }).map((o) => ({
      orderId: o.Order_ID,
      orderNo: o.Order_No,
      date: o.Date,
      status: o.Status,
      totalAmount: o.Total_Amount,
      estimatedPoints: o.Estimated_Points,
      notes: o.Notes,
      itemsCount: o.Items.length,
    }));

    const totalSpend = transactions.reduce((sum, t) => sum + t.totalAmount, 0);
    const totalPointsEarned = transactions.reduce((sum, t) => sum + t.pointsEarned, 0);

    res.json({
      ok: true,
      customer: {
        customerCode,
        fullName: customerName,
        phone: contactPhone,
      },
      source,
      sheetLinked,
      sheetNotice,
      summary: {
        transactionCount: transactions.length,
        totalSpend,
        totalPointsEarned,
        rewardValueInr: Number((totalPointsEarned * store.SETTINGS.pointValueInr).toFixed(2)),
      },
      transactions,
      orders: matchingOrders,
    });
  });

  /* ---------- ZOHO BOOKS PRODUCT IMAGE PROXY (NO CREDENTIALS IN FRONTEND) ---------- */

  app.get('/api/products/zoho-image/:itemId', async (req, res) => {
    const itemId = String(req.params.itemId || '').trim();
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(itemId)) {
      res.status(400).end();
      return;
    }
    try {
      const store = loadStore();
      const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);
      const upstream = await fetch(
        `${apiBase}/items/${encodeURIComponent(itemId)}/image?organization_id=${encodeURIComponent(orgId)}`,
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${token}`,
          },
        }
      );
      if (!upstream.ok) {
        res.status(404).end();
        return;
      }
      const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
      if (!contentType.startsWith('image/')) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.length === 0) {
        res.status(404).end();
        return;
      }
      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', 'private, max-age=300');
      res.send(buf);
    } catch {
      res.status(502).end();
    }
  });

  /* ---------- CUSTOMER PUBLIC ROUTE (LIVE ZOHO BOOKS ONLY — NO MECHANIC OR PURCHASE PRICES!) ---------- */

  app.get('/api/public/products', async (req, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const store = loadStore();

    try {
      const zohoProducts = await fetchProductsFromZohoBooks(store);
      const activeProducts = zohoProducts.filter((p) => p.Status === 'ACTIVE');
      const filtered = activeProducts
        .filter((p) => {
          if (!q) return true;
          return (
            p.Product_Name.toLowerCase().includes(q) ||
            p.SKU.toLowerCase().includes(q) ||
            p.Product_ID.toLowerCase().includes(q) ||
            p.Category.toLowerCase().includes(q)
          );
        })
        .filter((p) => category === 'all' || p.Category.toLowerCase() === category)
        .map((p) => ({
          productId: p.Product_ID,
          productName: p.Product_Name,
          sku: p.SKU,
          category: p.Category,
          mrp: p.MRP,
          retailPrice: p.Retail_Price,
          availableQty: Math.max(0, p.Current_Stock),
          availabilityStatus: computeAvailability(p.Current_Stock, p.Minimum_Stock, p.Status),
          imageUrl: sanitizeImageUrl(p.Image_URL),
        }));

      const categories = Array.from(new Set(activeProducts.map((p) => p.Category)));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: 'zoho_books',
        products: filtered,
        categories,
        pointsRules: {
          customerPointsPer100: store.SETTINGS.customerPointsPer100,
          pointValueInr: store.SETTINGS.pointValueInr,
        },
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to fetch products from Zoho Books API.';
      res.status(502).json({
        ok: false,
        zohoError: true,
        error: `Zoho Books connection error: ${message}`,
        products: [],
        categories: [],
      });
    }
  });

  /* ---------- MECHANIC ROUTE (LIVE ZOHO BOOKS ONLY — SPECIAL MECHANIC PRICE, NO PURCHASE PRICE!) ---------- */

  app.get('/api/mechanic/products', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const store = loadStore();

    try {
      const zohoProducts = await fetchProductsFromZohoBooks(store);
      const activeProducts = zohoProducts.filter((p) => p.Status === 'ACTIVE');
      const filtered = activeProducts
        .filter((p) => {
          if (!q) return true;
          return (
            p.Product_Name.toLowerCase().includes(q) ||
            p.SKU.toLowerCase().includes(q) ||
            p.Product_ID.toLowerCase().includes(q) ||
            p.Category.toLowerCase().includes(q)
          );
        })
        .filter((p) => category === 'all' || p.Category.toLowerCase() === category)
        .map((p) => ({
          productId: p.Product_ID,
          productName: p.Product_Name,
          sku: p.SKU,
          category: p.Category,
          mrp: p.MRP,
          mechanicPrice: p.Mechanic_Price,
          currentStock: Math.max(0, p.Current_Stock),
          availabilityStatus: computeAvailability(p.Current_Stock, p.Minimum_Stock, p.Status),
          imageUrl: sanitizeImageUrl(p.Image_URL),
        }));

      const categories = Array.from(new Set(activeProducts.map((p) => p.Category)));

      const currentUserId = req.user?.userId || '';
      const currentUser = currentUserId ? store.USERS.find((u) => u.User_ID === currentUserId) : undefined;
      const mySales = currentUserId
        ? store.SALES.filter((s) => s.Buyer_Type === 'MECHANIC' && s.Buyer_User_ID === currentUserId)
        : [];
      const earnedPoints = mySales.reduce((acc, s) => acc + (s.Points_Earned || 0), 0);
      const totalSpend = mySales.reduce((acc, s) => acc + s.Total_Amount, 0);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: 'zoho_books',
        products: filtered,
        categories,
        myPhone: currentUser?.Phone || '',
        pointsRules: {
          mechanicPointsPer100: store.SETTINGS.mechanicPointsPer100,
          pointValueInr: store.SETTINGS.pointValueInr,
        },
        myPointsSummary: {
          earnedPoints,
          rewardValueInr: Number((earnedPoints * store.SETTINGS.pointValueInr).toFixed(2)),
          ordersCount: mySales.length,
          totalSpend,
        },
      });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to fetch products from Zoho Books API.';
      res.status(502).json({
        ok: false,
        zohoError: true,
        error: `Zoho Books connection error: ${message}`,
        products: [],
        categories: [],
      });
    }
  });

  app.get('/api/mechanic/ledger', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const requestedMechanicId =
      req.user?.role === 'OWNER' && req.query.mechanicUserId
        ? String(req.query.mechanicUserId).trim()
        : '';
    const targetUserId = requestedMechanicId || req.user?.userId || '';
    const mechanicUser = store.USERS.find(
      (u) => u.User_ID === targetUserId && (req.user?.role === 'OWNER' || u.Active)
    );

    if (!mechanicUser && req.user?.role === 'MECHANIC') {
      res.status(401).json({ ok: false, error: 'Mechanic session is inactive. Please sign in again.' });
      return;
    }

    const buyerUserId = mechanicUser?.User_ID || targetUserId;
    const mechanicUsername = (mechanicUser?.Username || req.user?.username || '').trim().toLowerCase();
    const mechanicName = (mechanicUser?.Full_Name || req.user?.fullName || '').trim();
    const mechanicPhone = (mechanicUser?.Phone || '').trim();

    const normalizePhone = (raw: string) => String(raw || '').replace(/\D/g, '');
    const phonesMatch = (a: string, b: string) => {
      const da = normalizePhone(a);
      const db = normalizePhone(b);
      if (da.length < 7 || db.length < 7) return false;
      return da.slice(-10) === db.slice(-10);
    };

    type MechLedgerTx = {
      saleId: string;
      invoiceNo: string;
      date: string;
      buyerName: string;
      paymentMode: string;
      subtotal: number;
      totalAmount: number;
      pointsEarned: number;
      source: 'GOOGLE_SHEET' | 'LOCAL_STORE';
      items: Array<{
        productId: string;
        productName: string;
        sku: string;
        quantity: number;
        unitPrice: number;
        lineTotal: number;
      }>;
    };

    const sheetTxs: MechLedgerTx[] = [];
    const appsScriptUrl = (store.SETTINGS.appsScriptUrl || '').trim();
    let sheetLinked = false;
    let source: 'google_sheet' | 'local_fallback' | 'local_only' = 'local_only';
    let sheetNotice: string | undefined;

    if (appsScriptUrl) {
      const check = validateAppsScriptUrl(appsScriptUrl);
      if (check.ok) {
        sheetLinked = true;
        try {
          const gsData = await callAppsScript<{
            transactions?: Array<Record<string, unknown>>;
          }>(check.url, {
            action: 'getMechanicLedger',
            buyerUserId,
            mechanicUsername,
            mechanicName,
            mechanicPhone,
          });
          if ((gsData.ok || gsData.success) && Array.isArray(gsData.transactions)) {
            source = 'google_sheet';
            for (const row of gsData.transactions) {
              const rawItems = Array.isArray(row.items) ? row.items : [];
              sheetTxs.push({
                saleId: String(row.saleId || ''),
                invoiceNo: String(row.invoiceNo || row.saleId || ''),
                date: String(row.date || ''),
                buyerName: String(row.buyerName || mechanicName),
                paymentMode: String(row.paymentMode || 'CASH'),
                subtotal: Number(row.subtotal ?? row.totalAmount ?? 0),
                totalAmount: Number(row.totalAmount || 0),
                pointsEarned: Number(
                  row.pointsEarned !== undefined
                    ? row.pointsEarned
                    : calculatePoints(Number(row.totalAmount || 0), store.SETTINGS.mechanicPointsPer100)
                ),
                source: 'GOOGLE_SHEET',
                items: rawItems.map((it) => ({
                  productId: String((it as Record<string, unknown>).productId || ''),
                  productName: String((it as Record<string, unknown>).productName || ''),
                  sku: String((it as Record<string, unknown>).sku || ''),
                  quantity: Number((it as Record<string, unknown>).quantity || 0),
                  unitPrice: Number((it as Record<string, unknown>).unitPrice || 0),
                  lineTotal: Number((it as Record<string, unknown>).lineTotal || 0),
                })),
              });
            }
          } else {
            source = 'local_fallback';
            sheetNotice =
              gsData.error && /unknown action|invalid (api )?action/i.test(gsData.error)
                ? 'Linked Google Sheet API does not expose getMechanicLedger; showing synced store ledger.'
                : gsData.error || 'Google Sheet ledger unavailable; showing synced store ledger.';
          }
        } catch {
          source = 'local_fallback';
          sheetNotice = 'Unable to reach linked Google Sheet right now; showing local synced ledger.';
        }
      }
    }

    const itemsBySaleId = new Map<string, MechLedgerTx['items']>();
    for (const it of store.SALE_ITEMS) {
      const list = itemsBySaleId.get(it.Sale_ID) || [];
      list.push({
        productId: it.Product_ID,
        productName: it.Product_Name,
        sku: it.SKU,
        quantity: it.Quantity,
        unitPrice: it.Unit_Price,
        lineTotal: it.Line_Total,
      });
      itemsBySaleId.set(it.Sale_ID, list);
    }

    const mergedByKey = new Map<string, MechLedgerTx>();
    for (const tx of sheetTxs) {
      mergedByKey.set(tx.saleId || tx.invoiceNo, tx);
    }

    const nameLower = mechanicName.toLowerCase();
    for (const s of store.SALES) {
      if (s.Buyer_Type !== 'MECHANIC') continue;
      const sUserId = (s.Buyer_User_ID || '').trim();
      const buyerLower = s.Buyer_Name.trim().toLowerCase();

      const matched = sUserId
        ? sUserId === buyerUserId
        : (mechanicUsername && buyerLower === mechanicUsername) ||
          (nameLower.length >= 2 && buyerLower.includes(nameLower)) ||
          phonesMatch(s.Buyer_Name, mechanicPhone);

      if (!matched) continue;
      const key = s.Sale_ID || s.Invoice_No;
      if (!mergedByKey.has(key)) {
        mergedByKey.set(key, {
          saleId: s.Sale_ID,
          invoiceNo: s.Invoice_No,
          date: s.Date,
          buyerName: s.Buyer_Name,
          paymentMode: s.Payment_Mode,
          subtotal: s.Subtotal,
          totalAmount: s.Total_Amount,
          pointsEarned: s.Points_Earned ?? calculatePoints(s.Total_Amount, store.SETTINGS.mechanicPointsPer100),
          source: 'LOCAL_STORE',
          items: itemsBySaleId.get(s.Sale_ID) || [],
        });
      }
    }

    const transactions = Array.from(mergedByKey.values()).sort(
      (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
    );

    const matchingOrders = store.ORDERS.filter((o) => {
      if (o.Buyer_Type !== 'MECHANIC') return false;
      if (o.Buyer_User_ID) return o.Buyer_User_ID === buyerUserId;
      return (
        (nameLower.length >= 2 && o.Buyer_Name.toLowerCase().includes(nameLower)) ||
        phonesMatch(o.Contact_Phone, mechanicPhone)
      );
    }).map((o) => ({
      orderId: o.Order_ID,
      orderNo: o.Order_No,
      date: o.Date,
      status: o.Status,
      totalAmount: o.Total_Amount,
      estimatedPoints: o.Estimated_Points,
      notes: o.Notes,
      contactPhone: o.Contact_Phone,
      searchQuery: o.Search_Query,
      itemsCount: o.Items.length,
      items: o.Items.map((it) => ({
        productId: it.Product_ID,
        productName: it.Product_Name,
        sku: it.SKU,
        quantity: it.Quantity,
        unitPrice: it.Unit_Price,
        lineTotal: it.Line_Total,
      })),
    }));

    const totalSpend = transactions.reduce((sum, t) => sum + t.totalAmount, 0);
    const creditSpend = transactions
      .filter((t) => t.paymentMode.toUpperCase() === 'CREDIT')
      .reduce((sum, t) => sum + t.totalAmount, 0);
    const totalPointsEarned = transactions.reduce((sum, t) => sum + t.pointsEarned, 0);

    res.json({
      ok: true,
      mechanic: {
        userId: buyerUserId,
        username: mechanicUsername,
        fullName: mechanicName,
        phone: mechanicPhone,
      },
      source,
      sheetLinked,
      sheetNotice,
      summary: {
        transactionCount: transactions.length,
        totalSpend,
        creditSpend,
        totalPointsEarned,
        rewardValueInr: Number((totalPointsEarned * store.SETTINGS.pointValueInr).toFixed(2)),
      },
      transactions,
      orders: matchingOrders,
    });
  });

  /* ---------- ORDER MESSAGES & CUSTOMER SEARCH LEAD ROUTES ---------- */

  app.post('/api/public/search-leads', (req, res) => {
    const customerName = String(req.body?.customerName || '').trim().slice(0, 80);
    const contactPhone = String(req.body?.contactPhone || '').trim().slice(0, 30);
    const searchQuery = String(req.body?.searchQuery || '').trim().slice(0, 120);
    const category = String(req.body?.category || 'all').trim().slice(0, 60);
    const matchCount = Math.max(0, Math.floor(Number(req.body?.matchCount || 0)));

    const digits = contactPhone.replace(/\D/g, '');
    if (!customerName || digits.length < 7 || searchQuery.length < 2) {
      res.status(400).json({ ok: false, error: 'Customer name, valid contact number, and search term are required.' });
      return;
    }

    const store = loadStore();
    const now = Date.now();
    const duplicateRecent = store.CUSTOMER_SEARCHES.find(
      (l) =>
        l.Contact_Phone.replace(/\D/g, '') === digits &&
        l.Search_Query.toLowerCase() === searchQuery.toLowerCase() &&
        now - new Date(l.Date).getTime() < 2 * 60 * 1000
    );
    if (duplicateRecent) {
      res.json({ ok: true, deduplicated: true });
      return;
    }

    const lead: CustomerSearchLeadRecord = {
      Lead_ID: `LEAD-${now}`,
      Date: new Date(now).toISOString(),
      Customer_Name: customerName,
      Contact_Phone: contactPhone,
      Search_Query: searchQuery,
      Category: category || 'all',
      Match_Count: matchCount,
    };
    store.CUSTOMER_SEARCHES.unshift(lead);
    if (store.CUSTOMER_SEARCHES.length > 200) {
      store.CUSTOMER_SEARCHES = store.CUSTOMER_SEARCHES.slice(0, 200);
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.post('/api/public/orders', async (req, res) => {
    const customerName = String(req.body?.customerName || '').trim().slice(0, 80);
    const contactPhone = String(req.body?.contactPhone || '').trim().slice(0, 30);
    const notes = String(req.body?.notes || '').trim().slice(0, 400);
    const searchQuery = String(req.body?.searchQuery || '').trim().slice(0, 120);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    const digits = contactPhone.replace(/\D/g, '');
    if (!customerName || digits.length < 7) {
      res.status(400).json({ ok: false, error: 'Please enter your name and a valid contact number.' });
      return;
    }

    const store = loadStore();
    const preparedItems: OrderRequestItem[] = [];
    let totalAmount = 0;

    if (rawItems.length > 0) {
      try {
        await fetchProductsFromZohoBooks(store);
      } catch (err) {
        res.status(502).json({
          ok: false,
          error:
            err instanceof Error
              ? `Unable to verify selected parts with Zoho Books: ${err.message}`
              : 'Unable to verify selected parts with Zoho Books.',
        });
        return;
      }
    }

    for (const raw of rawItems) {
      const pid = String(raw?.productId || '').trim();
      const qty = Math.floor(Number(raw?.quantity || 0));
      if (!pid || qty <= 0) continue;
      const prod = store.PRODUCTS.find((p) => p.Product_ID === pid && p.Status === 'ACTIVE');
      if (!prod) {
        res.status(404).json({ ok: false, error: `Selected spare part ${pid} is unavailable.` });
        return;
      }
      const cappedQty = prod.Current_Stock > 0 ? Math.min(qty, prod.Current_Stock) : qty;
      const unitPrice = prod.Retail_Price;
      const lineTotal = unitPrice * cappedQty;
      totalAmount += lineTotal;
      preparedItems.push({
        Product_ID: prod.Product_ID,
        Product_Name: prod.Product_Name,
        SKU: prod.SKU,
        Quantity: cappedQty,
        Unit_Price: unitPrice,
        Line_Total: lineTotal,
      });
    }

    if (preparedItems.length === 0 && !notes && !searchQuery) {
      res.status(400).json({ ok: false, error: 'Select at least one spare part or enter your part enquiry message.' });
      return;
    }

    const authHeader = String(req.headers.authorization || '');
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const tokenPayload = bearerToken ? verifyToken(bearerToken) : null;
    const authedCustomer =
      tokenPayload && tokenPayload.role === 'CUSTOMER'
        ? store.USERS.find((u) => u.User_ID === tokenPayload.userId && u.Active)
        : undefined;

    const now = Date.now();
    const orderNo = `KMS-ORD-${String(now).slice(-6)}`;
    const estimatedPoints = calculatePoints(totalAmount, store.SETTINGS.customerPointsPer100);
    const order: OrderRequestRecord = {
      Order_ID: `ORD-${now}`,
      Order_No: orderNo,
      Date: new Date(now).toISOString(),
      Buyer_Type: 'CUSTOMER',
      Buyer_Name: authedCustomer ? authedCustomer.Full_Name : customerName,
      Contact_Phone: contactPhone || authedCustomer?.Phone || '',
      Buyer_User_ID: authedCustomer ? authedCustomer.User_ID : '',
      Customer_Code: authedCustomer?.Customer_Code || undefined,
      Request_Kind: preparedItems.length > 0 ? 'ORDER' : 'SEARCH_ENQUIRY',
      Search_Query: searchQuery || undefined,
      Notes: notes,
      Items: preparedItems,
      Total_Amount: totalAmount,
      Estimated_Points: estimatedPoints,
      Status: 'NEW',
    };

    store.ORDERS.unshift(order);
    saveStore(store);

    res.json({
      ok: true,
      order: {
        orderNo: order.Order_No,
        totalAmount: order.Total_Amount,
        estimatedPoints: order.Estimated_Points,
        status: order.Status,
      },
    });
  });

  app.get('/api/mechanic/orders', requireAuth(['MECHANIC', 'OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const currentUser = req.user?.userId
      ? store.USERS.find((u) => u.User_ID === req.user?.userId)
      : undefined;
    const buyerUserId = req.user?.userId || '';
    const mechanicName = (currentUser?.Full_Name || req.user?.fullName || '').trim();
    const mechanicPhone = (currentUser?.Phone || '').trim();
    const nameLower = mechanicName.toLowerCase();

    const phonesMatch = (a?: string, b?: string): boolean => {
      const da = String(a || '').replace(/\D/g, '').slice(-10);
      const db = String(b || '').replace(/\D/g, '').slice(-10);
      return da.length >= 7 && db.length >= 7 && da === db;
    };

    const matchingOrders = store.ORDERS.filter((o) => {
      if (o.Buyer_Type !== 'MECHANIC') return false;
      if (o.Buyer_User_ID) return o.Buyer_User_ID === buyerUserId;
      return (
        (nameLower.length >= 2 && o.Buyer_Name.toLowerCase().includes(nameLower)) ||
        phonesMatch(o.Contact_Phone, mechanicPhone)
      );
    }).map((o) => ({
      orderId: o.Order_ID,
      orderNo: o.Order_No,
      date: o.Date,
      status: o.Status,
      totalAmount: o.Total_Amount,
      estimatedPoints: o.Estimated_Points,
      notes: o.Notes,
      contactPhone: o.Contact_Phone,
      searchQuery: o.Search_Query,
      itemsCount: o.Items.length,
      items: o.Items.map((it) => ({
        productId: it.Product_ID,
        productName: it.Product_Name,
        sku: it.SKU,
        quantity: it.Quantity,
        unitPrice: it.Unit_Price,
        lineTotal: it.Line_Total,
      })),
    }));

    res.json({ ok: true, orders: matchingOrders });
  });

  app.post('/api/mechanic/orders', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const currentUser = req.user?.userId
      ? store.USERS.find((u) => u.User_ID === req.user?.userId)
      : undefined;
    const contactPhone = String(req.body?.contactPhone || currentUser?.Phone || '').trim().slice(0, 30);
    const notes = String(req.body?.notes || '').trim().slice(0, 400);
    const searchQuery = String(req.body?.searchQuery || '').trim().slice(0, 120);
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];

    const preparedItems: OrderRequestItem[] = [];
    let totalAmount = 0;

    if (rawItems.length > 0) {
      try {
        await fetchProductsFromZohoBooks(store);
      } catch (err) {
        res.status(502).json({
          ok: false,
          error:
            err instanceof Error
              ? `Unable to verify selected parts with Zoho Books: ${err.message}`
              : 'Unable to verify selected parts with Zoho Books.',
        });
        return;
      }
    }

    for (const raw of rawItems) {
      const pid = String(raw?.productId || '').trim();
      const qty = Math.floor(Number(raw?.quantity || 0));
      if (!pid || qty <= 0) continue;
      const prod = store.PRODUCTS.find((p) => p.Product_ID === pid && p.Status === 'ACTIVE');
      if (!prod) {
        res.status(404).json({ ok: false, error: `Selected spare part ${pid} is unavailable.` });
        return;
      }
      const cappedQty = prod.Current_Stock > 0 ? Math.min(qty, prod.Current_Stock) : qty;
      const unitPrice = prod.Mechanic_Price;
      const lineTotal = unitPrice * cappedQty;
      totalAmount += lineTotal;
      preparedItems.push({
        Product_ID: prod.Product_ID,
        Product_Name: prod.Product_Name,
        SKU: prod.SKU,
        Quantity: cappedQty,
        Unit_Price: unitPrice,
        Line_Total: lineTotal,
      });
    }

    if (preparedItems.length === 0 && !notes && !searchQuery) {
      res.status(400).json({ ok: false, error: 'Select at least one spare part or enter an enquiry note.' });
      return;
    }

    const now = Date.now();
    const orderNo = `KMS-ORD-${String(now).slice(-6)}`;
    const estimatedPoints = calculatePoints(totalAmount, store.SETTINGS.mechanicPointsPer100);
    const order: OrderRequestRecord = {
      Order_ID: `ORD-${now}`,
      Order_No: orderNo,
      Date: new Date(now).toISOString(),
      Buyer_Type: 'MECHANIC',
      Buyer_Name: req.user?.fullName || currentUser?.Full_Name || 'Mechanic',
      Contact_Phone: contactPhone || 'Not provided',
      Buyer_User_ID: req.user?.userId || '',
      Request_Kind: preparedItems.length > 0 ? 'ORDER' : 'SEARCH_ENQUIRY',
      Search_Query: searchQuery || undefined,
      Notes: notes,
      Items: preparedItems,
      Total_Amount: totalAmount,
      Estimated_Points: estimatedPoints,
      Status: 'NEW',
    };

    store.ORDERS.unshift(order);
    saveStore(store);

    res.json({
      ok: true,
      order: {
        orderNo: order.Order_No,
        totalAmount: order.Total_Amount,
        estimatedPoints: order.Estimated_Points,
        status: order.Status,
      },
    });
  });

  app.get('/api/owner/orders', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({
      ok: true,
      orders: store.ORDERS,
      customerSearches: store.CUSTOMER_SEARCHES,
    });
  });

  app.patch('/api/owner/orders/:id', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const order = store.ORDERS.find((o) => o.Order_ID === req.params.id);
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order message not found.' });
      return;
    }
    const nextStatus = String(req.body?.status || '').toUpperCase();
    if (!['NEW', 'CONFIRMED', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid order status.' });
      return;
    }
    order.Status = nextStatus as OrderRequestRecord['Status'];
    saveStore(store);
    res.json({ ok: true, order });
  });

  app.delete('/api/owner/search-leads', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    store.CUSTOMER_SEARCHES = [];
    saveStore(store);
    res.json({ ok: true });
  });

  /* ---------- OWNER ROUTES ---------- */

  app.get('/api/owner/dashboard', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    let liveProducts: ProductRecord[] = [];
    let zohoError: string | undefined;
    try {
      liveProducts = await fetchProductsFromZohoBooks(store);
    } catch (err) {
      zohoError = err instanceof Error ? err.message : 'Unable to fetch products from Zoho Books.';
      liveProducts = [];
    }

    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const monthPrefix = now.toISOString().slice(0, 7);
    const yearPrefix = now.toISOString().slice(0, 4);

    let dailySales = 0;
    let monthlySales = 0;
    let yearlySales = 0;
    let totalCustomerPoints = 0;
    let totalCustomerSpend = 0;
    let totalCustomerOrders = 0;
    let totalMechanicPoints = 0;
    let totalMechanicSpend = 0;
    let totalMechanicOrders = 0;

    const mechanicMap = new Map<
      string,
      {
        buyerUserId: string;
        buyerName: string;
        username?: string;
        ordersCount: number;
        totalSpend: number;
        pointsEarned: number;
        rewardValueInr: number;
      }
    >();

    const customerMap = new Map<
      string,
      {
        buyerUserId: string;
        buyerName: string;
        username?: string;
        customerCode?: string;
        ordersCount: number;
        totalSpend: number;
        pointsEarned: number;
        rewardValueInr: number;
      }
    >();

    for (const u of store.USERS) {
      if (u.Role === 'MECHANIC') {
        mechanicMap.set(u.User_ID, {
          buyerUserId: u.User_ID,
          buyerName: u.Full_Name,
          username: u.Username,
          ordersCount: 0,
          totalSpend: 0,
          pointsEarned: 0,
          rewardValueInr: 0,
        });
      } else if (u.Role === 'CUSTOMER') {
        customerMap.set(u.User_ID, {
          buyerUserId: u.User_ID,
          buyerName: u.Full_Name,
          username: u.Username,
          customerCode: u.Customer_Code || u.Username.toUpperCase(),
          ordersCount: 0,
          totalSpend: 0,
          pointsEarned: 0,
          rewardValueInr: 0,
        });
      }
    }

    for (const s of store.SALES) {
      if (s.Date.startsWith(todayPrefix)) dailySales += s.Total_Amount;
      if (s.Date.startsWith(monthPrefix)) monthlySales += s.Total_Amount;
      if (s.Date.startsWith(yearPrefix)) yearlySales += s.Total_Amount;

      const pts = Number(s.Points_Earned || 0);
      if (s.Buyer_Type === 'MECHANIC') {
        totalMechanicPoints += pts;
        totalMechanicSpend += s.Total_Amount;
        totalMechanicOrders += 1;

        const key = s.Buyer_User_ID || `name:${s.Buyer_Name.trim().toLowerCase()}`;
        const existing = mechanicMap.get(key) || {
          buyerUserId: s.Buyer_User_ID || '',
          buyerName: s.Buyer_Name || 'Mechanic Buyer',
          ordersCount: 0,
          totalSpend: 0,
          pointsEarned: 0,
          rewardValueInr: 0,
        };
        existing.ordersCount += 1;
        existing.totalSpend += s.Total_Amount;
        existing.pointsEarned += pts;
        existing.rewardValueInr = Number((existing.pointsEarned * store.SETTINGS.pointValueInr).toFixed(2));
        mechanicMap.set(key, existing);
      } else {
        totalCustomerPoints += pts;
        totalCustomerSpend += s.Total_Amount;
        totalCustomerOrders += 1;

        if (s.Buyer_User_ID && customerMap.has(s.Buyer_User_ID)) {
          const cust = customerMap.get(s.Buyer_User_ID)!;
          cust.ordersCount += 1;
          cust.totalSpend += s.Total_Amount;
          cust.pointsEarned += pts;
          cust.rewardValueInr = Number((cust.pointsEarned * store.SETTINGS.pointValueInr).toFixed(2));
        }
      }
    }

    const lowStockProducts = liveProducts.filter(
      (p) => p.Status === 'ACTIVE' && p.Current_Stock <= p.Minimum_Stock
    );
    const totalUnits = liveProducts.reduce((acc, p) => acc + p.Current_Stock, 0);
    const stockCostValue = liveProducts.reduce((acc, p) => acc + p.Current_Stock * p.Purchase_Price, 0);
    const stockRetailValue = liveProducts.reduce((acc, p) => acc + p.Current_Stock * p.Retail_Price, 0);
    const totalPurchasesAmount = store.PURCHASES.reduce((acc, p) => acc + p.Total_Amount, 0);

    const mechanicBreakdown = Array.from(mechanicMap.values()).sort(
      (a, b) => b.pointsEarned - a.pointsEarned || b.totalSpend - a.totalSpend
    );
    const customerBreakdown = Array.from(customerMap.values()).sort(
      (a, b) => b.pointsEarned - a.pointsEarned || b.totalSpend - a.totalSpend
    );

    res.json({
      ok: true,
      zohoError,
      summary: {
        totalProducts: liveProducts.length,
        totalUnits,
        lowStockCount: lowStockProducts.length,
        stockCostValue,
        stockRetailValue,
        dailySales,
        monthlySales,
        yearlySales,
        totalPurchasesAmount,
        totalPurchasesCount: store.PURCHASES.length,
        totalSalesCount: store.SALES.length,
      },
      lowStockProducts,
      pointsSummary: {
        totalCustomerPoints,
        totalCustomerSpend,
        totalCustomerOrders,
        totalMechanicPoints,
        totalMechanicSpend,
        totalMechanicOrders,
        mechanicBreakdown,
        customerBreakdown,
      },
      pointsRules: {
        customerPointsPer100: store.SETTINGS.customerPointsPer100,
        mechanicPointsPer100: store.SETTINGS.mechanicPointsPer100,
        pointValueInr: store.SETTINGS.pointValueInr,
      },
    });
  });

  app.get('/api/owner/accounting', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    let liveProducts: ProductRecord[] = [];
    try {
      liveProducts = await fetchProductsFromZohoBooks(store);
    } catch {
      liveProducts = [];
    }
    const costByProductId = new Map<string, number>();
    for (const p of liveProducts) {
      costByProductId.set(p.Product_ID, Number(p.Purchase_Price || 0));
    }

    // Day Book: chronological entries from Sales & Purchases
    interface DayBookEntry {
      id: string;
      date: string;
      voucherType: 'SALE' | 'PURCHASE' | 'CREDIT_SETTLEMENT';
      reference: string;
      partyName: string;
      mode: string;
      creditAmount: number;
      debitAmount: number;
      notes: string;
    }
    const dayBook: DayBookEntry[] = [];

    let totalRevenue = 0;
    let cashSalesTotal = 0;
    let upiSalesTotal = 0;
    let creditPendingTotal = 0;
    let creditSettledTotal = 0;
    let totalPointsIssued = 0;

    for (const s of store.SALES) {
      const amt = Number(s.Total_Amount || 0);
      totalRevenue += amt;
      totalPointsIssued += Number(s.Points_Earned || 0);
      const mode = String(s.Payment_Mode || 'CASH').toUpperCase();
      if (mode === 'CASH') cashSalesTotal += amt;
      else if (mode === 'UPI') upiSalesTotal += amt;
      else if (mode === 'CREDIT') {
        if ((s.Credit_Status || 'PENDING') === 'PAID') {
          creditSettledTotal += amt;
          if (s.Credit_Paid_At) {
            dayBook.push({
              id: `SET-${s.Sale_ID}`,
              date: s.Credit_Paid_At,
              voucherType: 'CREDIT_SETTLEMENT',
              reference: s.Invoice_No,
              partyName: s.Buyer_Name,
              mode: s.Credit_Settled_Mode || 'CASH',
              creditAmount: amt,
              debitAmount: 0,
              notes: `Credit bill ${s.Invoice_No} settled`,
            });
          }
        } else {
          creditPendingTotal += amt;
        }
      }

      dayBook.push({
        id: s.Sale_ID,
        date: s.Date,
        voucherType: 'SALE',
        reference: s.Invoice_No,
        partyName: `${s.Buyer_Name} (${s.Buyer_Type})`,
        mode: s.Payment_Mode,
        creditAmount: amt,
        debitAmount: 0,
        notes: mode === 'CREDIT' ? `Credit (${s.Credit_Status || 'PENDING'})` : `${s.Payment_Mode} sale`,
      });
    }

    let totalPurchasesSpend = 0;
    for (const pur of store.PURCHASES) {
      const amt = Number(pur.Total_Amount || 0);
      totalPurchasesSpend += amt;
      dayBook.push({
        id: pur.Purchase_ID,
        date: pur.Date,
        voucherType: 'PURCHASE',
        reference: pur.Invoice_No || pur.Purchase_ID,
        partyName: pur.Supplier_Name || 'Supplier',
        mode: 'PURCHASE',
        creditAmount: 0,
        debitAmount: amt,
        notes: `${pur.Product_Name} × ${pur.Quantity}`,
      });
    }

    dayBook.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let cogs = 0;
    for (const item of store.SALE_ITEMS) {
      const unitCost = costByProductId.get(item.Product_ID) ?? 0;
      cogs += Number(item.Quantity || 0) * unitCost;
    }
    const grossProfit = totalRevenue - cogs;
    const loyaltyLiability = Number(
      (totalPointsIssued * Number(store.SETTINGS.pointValueInr ?? 1)).toFixed(2)
    );
    const netOperatingProfit = grossProfit - loyaltyLiability;

    // Balance Sheet components
    const cashAndBankReceipts = cashSalesTotal + upiSalesTotal + creditSettledTotal;
    const accountsReceivable = creditPendingTotal;
    const closingInventoryCost = store.PRODUCTS.reduce(
      (acc, p) => acc + Number(p.Current_Stock || 0) * Number(p.Purchase_Price || 0),
      0
    );
    const closingInventoryRetail = store.PRODUCTS.reduce(
      (acc, p) => acc + Number(p.Current_Stock || 0) * Number(p.Retail_Price || 0),
      0
    );
    const totalAssets = cashAndBankReceipts + accountsReceivable + closingInventoryCost;
    const totalLiabilities = loyaltyLiability;
    const ownerCapitalAndRetained = totalAssets - totalLiabilities;

    res.json({
      ok: true,
      dayBook,
      profitAndLoss: {
        totalRevenue,
        cogs,
        grossProfit,
        grossMarginPct: totalRevenue > 0 ? Number(((grossProfit / totalRevenue) * 100).toFixed(1)) : 0,
        totalPurchasesSpend,
        loyaltyLiability,
        netOperatingProfit,
      },
      balanceSheet: {
        assets: {
          cashAndBankReceipts,
          accountsReceivable,
          closingInventoryCost,
          closingInventoryRetail,
          totalAssets,
        },
        liabilitiesAndEquity: {
          loyaltyLiability,
          totalPurchasesRecorded: totalPurchasesSpend,
          ownerCapitalAndRetained,
          totalLiabilitiesAndEquity: totalLiabilities + ownerCapitalAndRetained,
        },
      },
    });
  });

  app.patch('/api/owner/categories/rename', requireAuth(['OWNER']), (req, res) => {
    const fromCategory = String(req.body?.fromCategory || '').trim();
    const toCategory = String(req.body?.toCategory || '').trim();
    if (!fromCategory || !toCategory) {
      res.status(400).json({ ok: false, error: 'Both current category and new category name are required.' });
      return;
    }
    const store = loadStore();
    let updatedCount = 0;
    for (const p of store.PRODUCTS) {
      if (p.Category.trim().toLowerCase() === fromCategory.toLowerCase()) {
        p.Category = toCategory;
        updatedCount++;
      }
    }
    if (updatedCount === 0) {
      res.status(404).json({ ok: false, error: `No products found in category "${fromCategory}".` });
      return;
    }
    saveStore(store);
    res.json({ ok: true, updatedCount, fromCategory, toCategory });
  });

  app.get('/api/owner/products', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    try {
      const zohoProducts = await fetchProductsFromZohoBooks(store);
      res.setHeader('Cache-Control', 'no-store');
      res.json({ ok: true, source: 'zoho_books', products: zohoProducts });
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'Unable to fetch products from Zoho Books API.';
      res.status(502).json({
        ok: false,
        zohoError: true,
        error: `Zoho Books connection error: ${message}`,
        products: [],
      });
    }
  });

  app.post('/api/owner/products', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const body = req.body || {};
    const productName = String(body.Product_Name || '').trim();
    const sku = String(body.SKU || '').trim().toUpperCase();
    if (!productName || !sku) {
      res.status(400).json({ ok: false, error: 'Product Name and SKU are required.' });
      return;
    }
    if (store.PRODUCTS.some((p) => p.SKU.toUpperCase() === sku)) {
      res.status(409).json({ ok: false, error: `SKU ${sku} already exists.` });
      return;
    }

    const currentStock = Math.max(0, Math.floor(Number(body.Current_Stock ?? body.Opening_Stock ?? 0)));
    const newProduct: ProductRecord = {
      Product_ID: `PRD-${Date.now()}`,
      Product_Name: productName,
      SKU: sku,
      Category: String(body.Category || 'General').trim(),
      MRP: Math.max(0, Number(body.MRP || 0)),
      Retail_Price: Math.max(0, Number(body.Retail_Price || 0)),
      Mechanic_Price: Math.max(0, Number(body.Mechanic_Price || 0)),
      Purchase_Price: Math.max(0, Number(body.Purchase_Price || 0)),
      Current_Stock: currentStock,
      Minimum_Stock: Math.max(0, Number(body.Minimum_Stock ?? 5)),
      Status: body.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL: sanitizeImageUrl(body.Image_URL, productName, String(body.Category || 'General').trim(), sku),
    };

    store.PRODUCTS.unshift(newProduct);
    if (currentStock > 0) {
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: `MOV-${Date.now()}`,
        Date: new Date().toISOString(),
        Product_ID: newProduct.Product_ID,
        Product_Name: newProduct.Product_Name,
        SKU: newProduct.SKU,
        Movement_Type: 'OPENING',
        Reference_ID: newProduct.Product_ID,
        Qty_Change: currentStock,
        Stock_Before: 0,
        Stock_After: currentStock,
        Notes: 'Initial current stock added',
        Performed_By: req.user?.username || 'owner',
      });
    }
    saveStore(store);
    res.json({ ok: true, product: newProduct });
  });

  app.put('/api/owner/products/:id', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const idx = store.PRODUCTS.findIndex((p) => p.Product_ID === req.params.id);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }
    const existing = store.PRODUCTS[idx];
    const body = req.body || {};
    const nextStock =
      body.Current_Stock !== undefined
        ? Math.max(0, Math.floor(Number(body.Current_Stock)))
        : existing.Current_Stock;
    const updated: ProductRecord = {
      ...existing,
      Product_Name: String(body.Product_Name ?? existing.Product_Name).trim(),
      SKU: String(body.SKU ?? existing.SKU).trim().toUpperCase(),
      Category: String(body.Category ?? existing.Category).trim(),
      MRP: Math.max(0, Number(body.MRP ?? existing.MRP)),
      Retail_Price: Math.max(0, Number(body.Retail_Price ?? existing.Retail_Price)),
      Mechanic_Price: Math.max(0, Number(body.Mechanic_Price ?? existing.Mechanic_Price)),
      Purchase_Price: Math.max(0, Number(body.Purchase_Price ?? existing.Purchase_Price)),
      Current_Stock: nextStock,
      Minimum_Stock: Math.max(0, Number(body.Minimum_Stock ?? existing.Minimum_Stock)),
      Status: body.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL:
        body.Image_URL !== undefined
          ? sanitizeImageUrl(
              body.Image_URL,
              String(body.Product_Name ?? existing.Product_Name).trim(),
              String(body.Category ?? existing.Category).trim(),
              String(body.SKU ?? existing.SKU).trim().toUpperCase()
            )
          : existing.Image_URL,
    };
    store.PRODUCTS[idx] = updated;
    if (nextStock !== existing.Current_Stock) {
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: `MOV-${Date.now()}`,
        Date: new Date().toISOString(),
        Product_ID: updated.Product_ID,
        Product_Name: updated.Product_Name,
        SKU: updated.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: updated.Product_ID,
        Qty_Change: nextStock - existing.Current_Stock,
        Stock_Before: existing.Current_Stock,
        Stock_After: nextStock,
        Notes: 'Current stock updated on product edit',
        Performed_By: req.user?.username || 'owner',
      });
    }
    saveStore(store);
    res.json({ ok: true, product: updated });
  });

  app.get('/api/owner/products/excel-template', requireAuth(['OWNER']), async (_req, res) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('PRODUCTS');
    const columns = [
      { header: 'Product_Name', key: 'Product_Name', width: 34 },
      { header: 'SKU', key: 'SKU', width: 16 },
      { header: 'Category', key: 'Category', width: 16 },
      { header: 'MRP', key: 'MRP', width: 12 },
      { header: 'Retail_Price', key: 'Retail_Price', width: 14 },
      { header: 'Mechanic_Price', key: 'Mechanic_Price', width: 16 },
      { header: 'Purchase_Price', key: 'Purchase_Price', width: 16 },
      { header: 'Current_Stock', key: 'Current_Stock', width: 15 },
      { header: 'Minimum_Stock', key: 'Minimum_Stock', width: 15 },
      { header: 'Status', key: 'Status', width: 12 },
      { header: 'Image_URL', key: 'Image_URL', width: 32 },
    ];
    sheet.columns = columns;

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };

    const buf = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="KMS_Products_Template.xlsx"');
    res.send(Buffer.from(buf));
  });

  app.get('/api/owner/products/export-excel', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('PRODUCTS');
    sheet.columns = [
      { header: 'Product_ID', key: 'Product_ID', width: 18 },
      { header: 'Product_Name', key: 'Product_Name', width: 34 },
      { header: 'SKU', key: 'SKU', width: 16 },
      { header: 'Category', key: 'Category', width: 16 },
      { header: 'MRP', key: 'MRP', width: 12 },
      { header: 'Retail_Price', key: 'Retail_Price', width: 14 },
      { header: 'Mechanic_Price', key: 'Mechanic_Price', width: 16 },
      { header: 'Purchase_Price', key: 'Purchase_Price', width: 16 },
      { header: 'Current_Stock', key: 'Current_Stock', width: 15 },
      { header: 'Minimum_Stock', key: 'Minimum_Stock', width: 15 },
      { header: 'Status', key: 'Status', width: 12 },
      { header: 'Image_URL', key: 'Image_URL', width: 36 },
    ];

    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };

    for (const p of store.PRODUCTS) {
      sheet.addRow(p);
    }

    const buf = await workbook.xlsx.writeBuffer();
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', 'attachment; filename="KMS_Inventory_Export.xlsx"');
    res.send(Buffer.from(buf));
  });

  app.post('/api/owner/products/import-excel', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const fileName = String(req.body?.fileName || '').trim();
    const rawBase64 = String(req.body?.fileBase64 || '').trim();
    if (!rawBase64) {
      res.status(400).json({ ok: false, error: 'Please select an Excel (.xlsx) or CSV file.' });
      return;
    }

    const lowerName = fileName.toLowerCase();
    if (lowerName.endsWith('.xls')) {
      res.status(400).json({
        ok: false,
        error: 'Legacy .xls binary files are not supported. Please Save As .xlsx or .csv in Excel.',
      });
      return;
    }
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.csv')) {
      res.status(400).json({ ok: false, error: 'Only .xlsx or .csv files are supported.' });
      return;
    }

    const strippedBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
    const buffer = Buffer.from(strippedBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 4 * 1024 * 1024) {
      res.status(400).json({ ok: false, error: 'File must be non-empty and under 4 MB.' });
      return;
    }

    const workbook = new ExcelJS.Workbook();
    try {
      if (lowerName.endsWith('.csv')) {
        await workbook.csv.read(Readable.from(buffer));
      } else {
        await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
      }
    } catch {
      res.status(400).json({ ok: false, error: 'Could not read spreadsheet. Check that the file is a valid .xlsx or .csv.' });
      return;
    }

    const sheet = workbook.worksheets[0];
    if (!sheet || sheet.rowCount < 2) {
      res.status(400).json({ ok: false, error: 'Spreadsheet has no data rows.' });
      return;
    }

    const aliasMap: Record<string, string> = {
      productname: 'Product_Name',
      name: 'Product_Name',
      partname: 'Product_Name',
      itemname: 'Product_Name',
      sparepart: 'Product_Name',
      sparepartname: 'Product_Name',
      part: 'Product_Name',
      product: 'Product_Name',
      item: 'Product_Name',
      description: 'Product_Name',
      sku: 'SKU',
      skucode: 'SKU',
      partcode: 'SKU',
      partno: 'SKU',
      partnumber: 'SKU',
      itemcode: 'SKU',
      productcode: 'SKU',
      code: 'SKU',
      category: 'Category',
      cat: 'Category',
      group: 'Category',
      mrp: 'MRP',
      retailprice: 'Retail_Price',
      retailrate: 'Retail_Price',
      retail: 'Retail_Price',
      sellingprice: 'Retail_Price',
      sellingrate: 'Retail_Price',
      saleprice: 'Retail_Price',
      customerprice: 'Retail_Price',
      rate: 'Retail_Price',
      price: 'Retail_Price',
      mechanicprice: 'Mechanic_Price',
      mechanicrate: 'Mechanic_Price',
      mechanic: 'Mechanic_Price',
      wholesaleprice: 'Mechanic_Price',
      workshopprice: 'Mechanic_Price',
      garageprice: 'Mechanic_Price',
      tradeprice: 'Mechanic_Price',
      purchaseprice: 'Purchase_Price',
      purchaserate: 'Purchase_Price',
      purchase: 'Purchase_Price',
      costprice: 'Purchase_Price',
      cost: 'Purchase_Price',
      buyingprice: 'Purchase_Price',
      landingprice: 'Purchase_Price',
      currentstock: 'Current_Stock',
      openingstock: 'Current_Stock',
      availablestock: 'Current_Stock',
      closingstock: 'Current_Stock',
      opening: 'Current_Stock',
      stock: 'Current_Stock',
      qty: 'Current_Stock',
      quantity: 'Current_Stock',
      minimumstock: 'Minimum_Stock',
      minstock: 'Minimum_Stock',
      minimum: 'Minimum_Stock',
      min: 'Minimum_Stock',
      reorderlevel: 'Minimum_Stock',
      alertqty: 'Minimum_Stock',
      status: 'Status',
      imageurl: 'Image_URL',
      image: 'Image_URL',
      photo: 'Image_URL',
      photourl: 'Image_URL',
    };

    let headerRowIndex = 1;
    let colMap: Record<string, number> = {};
    const maxHeaderScan = Math.min(5, sheet.rowCount);
    for (let hr = 1; hr <= maxHeaderScan; hr++) {
      const candidateMap: Record<string, number> = {};
      sheet.getRow(hr).eachCell((cell, colNumber) => {
        const normalized = normalizeHeaderKey(cellToString(cell.value));
        const mapped = aliasMap[normalized];
        if (mapped && !candidateMap[mapped]) {
          candidateMap[mapped] = colNumber;
        }
      });
      if (candidateMap.Product_Name && candidateMap.SKU) {
        headerRowIndex = hr;
        colMap = candidateMap;
        break;
      }
      if (Object.keys(candidateMap).length > Object.keys(colMap).length) {
        headerRowIndex = hr;
        colMap = candidateMap;
      }
    }

    if (!colMap.Product_Name || !colMap.SKU) {
      res.status(400).json({
        ok: false,
        error:
          'Missing required columns: Product_Name (or Part Name / Item Name) and SKU (or Part No / Code) in the header row.',
      });
      return;
    }

    const store = loadStore();
    let inserted = 0;
    let updated = 0;
    let skipped = 0;
    const errors: string[] = [];
    const batchTs = Date.now();

    for (let r = headerRowIndex + 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const getField = (key: string) =>
        colMap[key] ? cellToString(row.getCell(colMap[key]).value) : '';

      const productName = getField('Product_Name');
      let sku = getField('SKU').toUpperCase();

      // Skip completely empty rows
      if (!productName && !sku && !getField('Category') && !getField('Retail_Price')) {
        continue;
      }

      if (!productName) {
        skipped++;
        errors.push(`Row ${r}: Product_Name is required.`);
        continue;
      }
      if (!sku) {
        sku = `KMS-${String(batchTs).slice(-4)}-${r}`;
      }

      const category = getField('Category') || 'General';
      const mrp = parseExcelNumber(getField('MRP'), 0);
      const retailPrice = parseExcelNumber(getField('Retail_Price'), 0);
      const mechanicPrice = parseExcelNumber(getField('Mechanic_Price'), 0);
      const purchasePrice = parseExcelNumber(getField('Purchase_Price'), 0);
      const rawStockStr = getField('Current_Stock');
      const currentStock = Math.floor(parseExcelNumber(rawStockStr, 0));
      const minimumStock = Math.floor(parseExcelNumber(getField('Minimum_Stock'), 5));
      const rawStatus = getField('Status').toUpperCase();
      const status: 'ACTIVE' | 'INACTIVE' = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const rawImage = getField('Image_URL');
      const cleanImage = sanitizeImageUrl(rawImage, productName, category, sku);

      const existingIdx = store.PRODUCTS.findIndex((p) => p.SKU.toUpperCase() === sku);
      if (existingIdx >= 0) {
        const existing = store.PRODUCTS[existingIdx];
        const nextStock = rawStockStr !== '' ? currentStock : existing.Current_Stock;
        store.PRODUCTS[existingIdx] = {
          ...existing,
          Product_Name: productName,
          SKU: sku,
          Category: category,
          MRP: colMap.MRP ? mrp : existing.MRP,
          Retail_Price: colMap.Retail_Price ? retailPrice : existing.Retail_Price,
          Mechanic_Price: colMap.Mechanic_Price ? mechanicPrice : existing.Mechanic_Price,
          Purchase_Price: colMap.Purchase_Price ? purchasePrice : existing.Purchase_Price,
          Current_Stock: nextStock,
          Minimum_Stock: colMap.Minimum_Stock ? minimumStock : existing.Minimum_Stock,
          Status: colMap.Status ? status : existing.Status,
          Image_URL: rawImage ? cleanImage : sanitizeImageUrl(existing.Image_URL, productName, category, sku),
        };
        if (nextStock !== existing.Current_Stock) {
          store.STOCK_MOVEMENTS.unshift({
            Movement_ID: `MOV-${batchTs}-${r}`,
            Date: new Date().toISOString(),
            Product_ID: existing.Product_ID,
            Product_Name: productName,
            SKU: sku,
            Movement_Type: 'ADJUSTMENT',
            Reference_ID: existing.Product_ID,
            Qty_Change: nextStock - existing.Current_Stock,
            Stock_Before: existing.Current_Stock,
            Stock_After: nextStock,
            Notes: 'Current stock updated via Excel upload',
            Performed_By: req.user?.username || 'owner',
          });
        }
        updated++;
      } else {
        const newProduct: ProductRecord = {
          Product_ID: `PRD-${batchTs}-${r}`,
          Product_Name: productName,
          SKU: sku,
          Category: category,
          MRP: mrp,
          Retail_Price: retailPrice,
          Mechanic_Price: mechanicPrice,
          Purchase_Price: purchasePrice,
          Current_Stock: currentStock,
          Minimum_Stock: minimumStock,
          Status: status,
          Image_URL: cleanImage,
        };
        store.PRODUCTS.unshift(newProduct);
        if (currentStock > 0) {
          store.STOCK_MOVEMENTS.unshift({
            Movement_ID: `MOV-${batchTs}-${r}`,
            Date: new Date().toISOString(),
            Product_ID: newProduct.Product_ID,
            Product_Name: newProduct.Product_Name,
            SKU: newProduct.SKU,
            Movement_Type: 'OPENING',
            Reference_ID: newProduct.Product_ID,
            Qty_Change: currentStock,
            Stock_Before: 0,
            Stock_After: currentStock,
            Notes: 'Current stock via Excel upload',
            Performed_By: req.user?.username || 'owner',
          });
        }
        inserted++;
      }
    }

    if (inserted > 0 || updated > 0) {
      saveStore(store);
    }

    res.json({
      ok: true,
      inserted,
      updated,
      skipped,
      errors: errors.slice(0, 15),
    });
  });

  app.post('/api/owner/upload-image', requireAuth(['OWNER']), async (req, res) => {
    const rawDataUrl = String(req.body?.dataUrl || '').trim();
    const productId = String(req.body?.productId || '').trim();
    const commaIdx = rawDataUrl.indexOf(',');
    if (commaIdx === -1) {
      res.status(400).json({ ok: false, error: 'Please select a valid JPEG, PNG, or WEBP image.' });
      return;
    }
    const header = rawDataUrl.slice(0, commaIdx).trim();
    const base64Body = rawDataUrl.slice(commaIdx + 1).replace(/\s+/g, '');
    const headerMatch = /^data:(image\/(?:jpeg|jpg|png|webp))(?:;[^;]+)*;base64$/i.exec(header);
    if (!headerMatch || !/^[A-Za-z0-9+/=]+$/.test(base64Body)) {
      res.status(400).json({ ok: false, error: 'Please select a valid JPEG, PNG, or WEBP image.' });
      return;
    }
    const rawMime = headerMatch[1].toLowerCase();
    const mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    const buffer = Buffer.from(base64Body, 'base64');
    if (buffer.length === 0) {
      res.status(400).json({ ok: false, error: 'Uploaded image file is empty.' });
      return;
    }
    if (buffer.length > 5 * 1024 * 1024) {
      res.status(400).json({ ok: false, error: 'Image must be smaller than 5 MB.' });
      return;
    }
    // Validate magic bytes
    const isJpeg = mimeType === 'image/jpeg' && buffer[0] === 0xff && buffer[1] === 0xd8;
    const isPng =
      mimeType === 'image/png' &&
      buffer[0] === 0x89 &&
      buffer[1] === 0x50 &&
      buffer[2] === 0x4e &&
      buffer[3] === 0x47;
    const isWebp =
      mimeType === 'image/webp' &&
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) {
      res.status(400).json({ ok: false, error: 'Invalid image file header. Please upload a valid JPEG, PNG, or WEBP image.' });
      return;
    }

    const store = productId ? loadStore() : null;
    const targetProductIdx = store ? store.PRODUCTS.findIndex((p) => p.Product_ID === productId) : -1;
    if (productId && targetProductIdx === -1) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }

    const ext = mimeType === 'image/png' ? 'png' : mimeType === 'image/webp' ? 'webp' : 'jpg';
    const filename = `part-${crypto.randomUUID()}.${ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid file destination.' });
      return;
    }
    fs.writeFileSync(targetPath, buffer);
    let imageUrl = `/uploads/${filename}`;

    if (store && targetProductIdx !== -1) {
      const targetProd = store.PRODUCTS[targetProductIdx];
      if (targetProd.Zoho_Item_ID) {
        try {
          const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);
          await uploadZohoItemImage(apiBase, orgId, token, targetProd.Zoho_Item_ID, imageUrl);
          imageUrl = `/api/products/zoho-image/${encodeURIComponent(targetProd.Zoho_Item_ID)}?v=${Date.now()}`;
        } catch {
          // Keep uploaded file URL if Zoho image push fails
        }
      }
      store.PRODUCTS[targetProductIdx] = {
        ...store.PRODUCTS[targetProductIdx],
        Image_URL: imageUrl,
      };
      saveStore(store);
      res.json({ ok: true, imageUrl, product: store.PRODUCTS[targetProductIdx] });
      return;
    }

    res.json({ ok: true, imageUrl });
  });

  function validateAppsScriptUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
    if (!rawUrl) {
      return { ok: false, error: 'Save your Google Apps Script Web App URL first.' };
    }
    let parsed: URL;
    try {
      parsed = new URL(rawUrl);
    } catch {
      return { ok: false, error: 'Invalid Apps Script URL format.' };
    }
    if (parsed.hostname === 'docs.google.com') {
      return {
        ok: false,
        error:
          'You pasted a Google Sheets spreadsheet link. Paste your deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec) instead.',
      };
    }
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
      return {
        ok: false,
        error: 'Apps Script URL must be hosted on https://script.google.com/macros/s/.../exec',
      };
    }
    if (parsed.pathname.endsWith('/dev')) {
      return {
        ok: false,
        error:
          'You pasted the /dev test URL. In Apps Script click Deploy > New deployment > Web app and copy the /exec URL.',
      };
    }
    // Strip any trailing ?page=api&action=... so the stored base URL is always the clean /exec endpoint
    const normalized = new URL(`${parsed.origin}${parsed.pathname}`);
    return { ok: true, url: normalized };
  }

  function buildAppsScriptApiUrl(
    baseUrl: URL,
    action: 'health' | 'products' | 'search' | 'authStatus',
    extraParams: Record<string, string> = {}
  ): URL {
    const target = new URL(`${baseUrl.origin}${baseUrl.pathname}`);
    target.searchParams.set('page', 'api');
    target.searchParams.set('action', action);
    for (const [key, value] of Object.entries(extraParams)) {
      if (value !== undefined && value !== '') {
        target.searchParams.set(key, value);
      }
    }
    return target;
  }

  type AppsScriptJsonResponse = {
    ok?: boolean;
    success?: boolean;
    error?: string;
    message?: string;
    version?: string;
  };

  async function fetchAppsScriptJson<T extends Record<string, unknown>>(
    targetUrl: URL,
    init: RequestInit = {}
  ): Promise<T & AppsScriptJsonResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    try {
      const resp = await fetch(targetUrl.toString(), {
        ...init,
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          ...(init.headers || {}),
        },
        redirect: 'follow',
      });

      const contentType = (resp.headers.get('content-type') || '').toLowerCase();
      const rawText = await resp.text();
      const trimmed = rawText.trim();

      if (!trimmed) {
        throw new Error(`Google Apps Script returned an empty response (HTTP ${resp.status}).`);
      }

      const isJsonContentType =
        contentType.includes('application/json') || contentType.includes('+json');

      if (!isJsonContentType) {
        const lower = trimmed.toLowerCase();
        if (lower.includes('accounts.google.com') || lower.includes('servicelogin') || lower.includes('sign in')) {
          throw new Error(
            'Google Apps Script requires public Web App access. In Apps Script click Deploy > Manage deployments > Edit, set "Execute as: Me" and "Who has access: Anyone", and deploy.'
          );
        }
        if (lower.includes('script function not found') || lower.includes('dopost') || lower.includes('doget')) {
          throw new Error(
            'Your Google Apps Script deployment is missing the required handler (doGet/doPost). Verify and redeploy your Web App.'
          );
        }
        if (lower.includes('page not found') || resp.status === 404) {
          throw new Error(
            'Apps Script Web App URL was not found (404). Verify your deployed /exec URL.'
          );
        }
        if (contentType.includes('text/html') || trimmed.startsWith('<')) {
          const cleanTitle = trimmed.match(/<title[^>]*>([^<]+)<\/title>/i)?.[1]?.trim();
          throw new Error(
            `Google Apps Script returned HTML (${contentType || 'text/html'}, HTTP ${resp.status}${cleanTitle ? `: "${cleanTitle}"` : ''}) instead of JSON. Ensure API requests use ?page=api&action=... and Web App access is set to "Anyone".`
          );
        }
        throw new Error(
          `Google Apps Script returned unexpected Content-Type "${contentType || 'unknown'}" (HTTP ${resp.status}) instead of application/json.`
        );
      }

      let parsed: T & AppsScriptJsonResponse;
      try {
        parsed = JSON.parse(trimmed) as T & AppsScriptJsonResponse;
      } catch {
        throw new Error(
          `Google Apps Script returned invalid JSON (HTTP ${resp.status}, Content-Type: ${contentType}).`
        );
      }

      if (!resp.ok) {
        throw new Error(
          parsed.error || parsed.message || `Google Apps Script failed with HTTP ${resp.status}.`
        );
      }

      if (
        parsed &&
        typeof parsed.error === 'string' &&
        /invalid (api )?action|unknown action/i.test(parsed.error)
      ) {
        return {
          ...parsed,
          ok: false,
          success: false,
          error:
            `Apps Script returned "${parsed.error}". Your deployed script needs the updated Code.gs (v3.1) for authenticated write/push sync (login, claimOwner, saveProduct, updateStock, uploadProductImage, syncProductsBatch). Click "Copy Code.gs", paste it in Extensions > Apps Script, Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.`,
        };
      }

      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error('Google Apps Script request timed out after 15 seconds.');
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function callAppsScriptGet<T extends Record<string, unknown>>(
    baseUrl: URL,
    action: 'health' | 'products' | 'search' | 'authStatus',
    extraParams: Record<string, string> = {}
  ): Promise<T & AppsScriptJsonResponse> {
    const apiUrl = buildAppsScriptApiUrl(baseUrl, action, extraParams);
    return fetchAppsScriptJson<T>(apiUrl, { method: 'GET' });
  }

  async function callAppsScript<T extends Record<string, unknown>>(
    url: URL,
    payload: Record<string, unknown>
  ): Promise<T & AppsScriptJsonResponse> {
    return fetchAppsScriptJson<T>(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
  }

  function normalizeSheetProductRow(
    raw: Record<string, unknown>,
    idx: number,
    existingBySku: Map<string, ProductRecord>
  ): ProductRecord | null {
    const rawId = String(raw.Product_ID || '').trim();
    const rawName = String(raw.Product_Name || '').trim();
    const sku = String(raw.SKU || '').trim();
    const name = rawName || rawId;
    if (!name && !sku) return null;

    const skuKey = sku.toUpperCase();
    const existing = skuKey ? existingBySku.get(skuKey) : undefined;
    const mrp = Number(raw.MRP || 0) || 0;
    const hasExplicitRetail =
      raw.Retail_Price !== '' && raw.Retail_Price !== null && raw.Retail_Price !== undefined;
    const retailPrice = hasExplicitRetail ? Number(raw.Retail_Price || 0) || 0 : mrp;
    const mechanicPrice =
      raw.Mechanic_Price !== '' && raw.Mechanic_Price !== null && raw.Mechanic_Price !== undefined
        ? Number(raw.Mechanic_Price || 0) || 0
        : existing?.Mechanic_Price ?? retailPrice;
    const purchasePrice =
      raw.Purchase_Price !== '' && raw.Purchase_Price !== null && raw.Purchase_Price !== undefined
        ? Number(raw.Purchase_Price || 0) || 0
        : existing?.Purchase_Price ?? 0;

    const currentStock = Math.max(0, Number(raw.Current_Stock || 0) || 0);
    const minimumStock = Math.max(0, Number(raw.Minimum_Stock ?? 1) || 0);
    const rawStatus = String(raw.Status || 'ACTIVE').trim().toUpperCase();
    const status: 'ACTIVE' | 'INACTIVE' = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    return {
      Product_ID:
        existing?.Product_ID ||
        (rawName && rawId ? rawId : `PRD-${(sku || `ROW-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '')}`),
      Product_Name: name || sku,
      SKU: sku || rawId,
      Category: String(raw.Category || existing?.Category || 'General').trim() || 'General',
      MRP: mrp,
      Retail_Price: retailPrice,
      Mechanic_Price: mechanicPrice,
      Purchase_Price: purchasePrice,
      Current_Stock: currentStock,
      Minimum_Stock: minimumStock,
      Status: status,
      Image_URL: sanitizeImageUrl(
        String(raw.Image_URL || existing?.Image_URL || ''),
        name || sku,
        String(raw.Category || existing?.Category || 'General').trim() || 'General',
        sku || rawId
      ),
      ...(existing?.Zoho_Item_ID ? { Zoho_Item_ID: existing.Zoho_Item_ID } : {}),
    };
  }

  app.get('/api/owner/apps-script-code', requireAuth(['OWNER']), (_req, res) => {
    try {
      const codePath = path.resolve(__dirname, 'google-apps-script/Code.gs');
      const code = fs.readFileSync(codePath, 'utf8');
      res.json({ ok: true, code });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not read Code.gs template.' });
    }
  });

  app.post('/api/owner/test-sheets', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }

    try {
      const healthData = await callAppsScriptGet<{
        message?: string;
        version?: string;
      }>(check.url, 'health');

      if (healthData.success === true || healthData.ok === true) {
        let totalProducts: number | undefined;
        try {
          const prodData = await callAppsScriptGet<{
            total?: number;
            products?: unknown[];
          }>(check.url, 'products');
          if (prodData.success === true || prodData.ok === true) {
            totalProducts =
              typeof prodData.total === 'number'
                ? prodData.total
                : Array.isArray(prodData.products)
                  ? prodData.products.length
                  : undefined;
          }
        } catch {
          // Health succeeded; ignore optional product count failure here
        }

        // Probe actual Owner auth capability instead of assuming health implies auth support
        let authSupported = false;
        let ownerConfigured = false;
        let authNote = '';
        try {
          let authResp = await callAppsScriptGet<{ ownerConfigured?: boolean }>(check.url, 'authStatus');
          if (!(authResp.ok === true || authResp.success === true)) {
            authResp = await callAppsScript<{ ownerConfigured?: boolean }>(check.url, { action: 'authStatus' });
          }
          if (authResp.ok === true || authResp.success === true) {
            authSupported = true;
            ownerConfigured = Boolean(authResp.ownerConfigured);
          } else {
            authNote =
              authResp.error ||
              'Apps Script read connection succeeded, but Owner authentication (authStatus/login) is not supported by this deployment.';
          }
        } catch (authErr) {
          authNote =
            authErr instanceof Error
              ? authErr.message
              : 'Could not verify Apps Script Owner authentication capability.';
        }

        store.SETTINGS.appsScriptUrl = check.url.toString();
        saveStore(store);
        res.json({
          ok: true,
          mode: 'api_v3',
          message: healthData.message || 'KMS AUTO TRADERS API connected',
          version: healthData.version || '',
          totalProducts,
          authSupported,
          ownerConfigured,
          authNote: authNote || undefined,
          capabilities: {
            health: true,
            readProducts: true,
            authStatus: authSupported,
            ownerAuth: authSupported,
          },
          appsScriptUrl: store.SETTINGS.appsScriptUrl,
        });
        return;
      }

      // Fallback for POST-based Code.gs deployments if ?page=api&action=health returned an action error
      if (healthData.error && /invalid (api )?action|unknown action/i.test(healthData.error)) {
        const statusData = await callAppsScript<{ ownerConfigured?: boolean; version?: string }>(check.url, {
          action: 'authStatus',
        });
        if (statusData.ok === true || statusData.success === true) {
          store.SETTINGS.appsScriptUrl = check.url.toString();
          saveStore(store);
          res.json({
            ok: true,
            mode: 'code_gs',
            version: statusData.version || '',
            authSupported: true,
            ownerConfigured: Boolean(statusData.ownerConfigured),
            capabilities: {
              health: true,
              readProducts: true,
              authStatus: true,
              ownerAuth: true,
            },
            appsScriptUrl: store.SETTINGS.appsScriptUrl,
          });
          return;
        }
      }

      res.status(502).json({
        ok: false,
        error: healthData.error || 'Apps Script health check failed.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.',
      });
    }
  });

  app.post('/api/owner/pull-sheets', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }

    try {
      const prodData = await callAppsScriptGet<{
        total?: number;
        products?: Array<Record<string, unknown>>;
      }>(check.url, 'products');

      if (!(prodData.success === true || prodData.ok === true) || !Array.isArray(prodData.products)) {
        res.status(502).json({
          ok: false,
          error: prodData.error || 'Apps Script did not return a valid products list.',
        });
        return;
      }

      const existingBySku = new Map<string, ProductRecord>();
      store.PRODUCTS.forEach((p) => {
        if (p.SKU) existingBySku.set(p.SKU.trim().toUpperCase(), p);
      });

      let imported = 0;
      let updated = 0;
      let skipped = 0;

      for (let i = 0; i < prodData.products.length; i++) {
        const normalized = normalizeSheetProductRow(prodData.products[i], i, existingBySku);
        if (!normalized) {
          skipped++;
          continue;
        }
        const skuKey = normalized.SKU.trim().toUpperCase();
        const idx = store.PRODUCTS.findIndex((p) => p.SKU.trim().toUpperCase() === skuKey);
        if (idx >= 0) {
          store.PRODUCTS[idx] = normalized;
          updated++;
        } else {
          store.PRODUCTS.push(normalized);
          imported++;
        }
        existingBySku.set(skuKey, normalized);
      }

      store.SETTINGS.appsScriptUrl = check.url.toString();
      saveStore(store);

      res.json({
        ok: true,
        total: prodData.products.length,
        imported,
        updated,
        skipped,
        appsScriptUrl: store.SETTINGS.appsScriptUrl,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to pull products from Google Apps Script.',
      });
    }
  });

  app.get('/api/owner/sheets-search', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const rawUrl = String(req.query.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const query = String(req.query.q || '').trim();
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }

    try {
      const data = query
        ? await callAppsScriptGet<{ total?: number; products?: Array<Record<string, unknown>> }>(
            check.url,
            'search',
            { q: query }
          )
        : await callAppsScriptGet<{ total?: number; products?: Array<Record<string, unknown>> }>(
            check.url,
            'products'
          );

      if (!(data.success === true || data.ok === true) || !Array.isArray(data.products)) {
        res.status(502).json({
          ok: false,
          error: data.error || 'Apps Script search returned an error.',
        });
        return;
      }

      const existingBySku = new Map<string, ProductRecord>();
      store.PRODUCTS.forEach((p) => {
        if (p.SKU) existingBySku.set(p.SKU.trim().toUpperCase(), p);
      });
      const products = data.products
        .map((row, idx) => normalizeSheetProductRow(row, idx, existingBySku))
        .filter((p): p is ProductRecord => p !== null);

      res.json({
        ok: true,
        total: products.length,
        products,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Google Apps Script search failed.',
      });
    }
  });

  app.post('/api/owner/sync-sheets', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const targetUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const sheetUsername = String(req.body?.sheetUsername || '').trim();
    const sheetPassword = String(req.body?.sheetPassword || '');
    const wantStream = Boolean(req.body?.stream);

    const urlCheck = validateAppsScriptUrl(targetUrl);
    if (!urlCheck.ok) {
      res.status(400).json({ ok: false, error: urlCheck.error });
      return;
    }
    const parsedUrl = urlCheck.url;
    if (!sheetUsername || !sheetPassword) {
      res.status(400).json({ ok: false, error: 'Enter your Google Sheet Owner username and password to authorize sync.' });
      return;
    }

    // Persist the Apps Script URL automatically if valid
    if (store.SETTINGS.appsScriptUrl !== parsedUrl.toString()) {
      store.SETTINGS.appsScriptUrl = parsedUrl.toString();
      saveStore(store);
    }

    if (wantStream) {
      res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('X-Accel-Buffering', 'no');
    }

    const emit = (payload: Record<string, unknown>) => {
      if (wantStream && !res.writableEnded) {
        res.write(`${JSON.stringify(payload)}\n`);
      }
    };

    const failSync = (status: number, message: string) => {
      if (wantStream) {
        emit({ type: 'error', ok: false, error: message });
        res.end();
      } else {
        res.status(status).json({ ok: false, error: message });
      }
    };

    try {
      emit({
        type: 'progress',
        step: 'auth',
        percent: 10,
        message: 'Verifying Google Sheet owner credentials...',
      });

      type SheetAuthResp = AppsScriptJsonResponse & {
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        data?: { token?: string; sessionToken?: string };
      };

      const extractToken = (d: SheetAuthResp | undefined): string => {
        if (!d) return '';
        const t = d.token || d.sessionToken || d.accessToken || d.data?.token || d.data?.sessionToken || '';
        return typeof t === 'string' ? t.trim() : '';
      };

      const extractErr = (d: SheetAuthResp | undefined): string => {
        if (!d) return '';
        const msg = d.error || d.message || '';
        return typeof msg === 'string' ? msg.trim() : '';
      };

      let loginData = await callAppsScript<SheetAuthResp>(parsedUrl, {
        action: 'login',
        username: sheetUsername,
        password: sheetPassword,
        expectedRole: 'OWNER',
      });
      let sheetToken = extractToken(loginData);

      if (
        (!(loginData.ok || loginData.success) || !sheetToken) &&
        !(extractErr(loginData) && /invalid (api )?action|unknown action|does not yet include/i.test(extractErr(loginData))) &&
        sheetUsername !== sheetUsername.toLowerCase()
      ) {
        const lowerAttempt = await callAppsScript<SheetAuthResp>(parsedUrl, {
          action: 'login',
          username: sheetUsername.toLowerCase(),
          password: sheetPassword,
          expectedRole: 'OWNER',
        });
        const lowerToken = extractToken(lowerAttempt);
        if ((lowerAttempt.ok || lowerAttempt.success) && lowerToken) {
          loginData = lowerAttempt;
          sheetToken = lowerToken;
        }
      }

      let ownerAutoClaimed = false;
      if (!(loginData.ok || loginData.success) || !sheetToken) {
        const loginErr = extractErr(loginData);
        if (loginErr && /invalid (api )?action|unknown action|does not yet include/i.test(loginErr)) {
          failSync(502, loginErr);
          return;
        }

        let statusData = await callAppsScript<{ ownerConfigured?: boolean }>(parsedUrl, {
          action: 'authStatus',
        }).catch(() => ({ ok: false, success: false } as AppsScriptJsonResponse & { ownerConfigured?: boolean }));

        if (!(statusData.ok || statusData.success)) {
          try {
            statusData = await callAppsScriptGet<{ ownerConfigured?: boolean }>(parsedUrl, 'authStatus');
          } catch {
            // Ignore GET authStatus fallback errors
          }
        }

        if ((statusData.ok || statusData.success) && statusData.ownerConfigured === false) {
          if (sheetPassword.length < 4) {
            failSync(
              400,
              'Your Google Sheet has no Owner account yet. Enter a password of at least 4 characters to initialize it.'
            );
            return;
          }
          emit({
            type: 'progress',
            step: 'auth',
            percent: 15,
            message: 'Initializing Owner account in Google Sheet USERS tab...',
          });
          const claimData = await callAppsScript<SheetAuthResp>(parsedUrl, {
            action: 'claimOwner',
            username: sheetUsername.toLowerCase(),
            password: sheetPassword,
            fullName: req.user?.fullName || 'KMS Owner',
          });
          const claimToken = extractToken(claimData);
          if (!(claimData.ok || claimData.success) || !claimToken) {
            failSync(401, extractErr(claimData) || 'Could not initialize Owner account in Google Sheet.');
            return;
          }
          loginData = claimData;
          sheetToken = claimToken;
          ownerAutoClaimed = true;
        } else {
          if ((loginData.ok || loginData.success) && !sheetToken) {
            failSync(
              502,
              'Apps Script login did not return a session token. Click "Copy Code.gs", paste v3.1 in Extensions > Apps Script, Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.'
            );
            return;
          }
          if (/not found|no user|does not exist|no account/i.test(loginErr)) {
            failSync(
              401,
              `Google Sheet login failed ("${loginErr}"). No active Owner account matching "${sheetUsername}" was found in your Google Sheet USERS tab. Check the exact Username in the USERS tab of your Google Sheet (or delete old/blank rows in USERS and redeploy Code.gs v3.1 via "Copy Code.gs" so KMS creates your Owner account automatically).`
            );
            return;
          }
          const safeKeys = Object.keys(loginData || {}).filter((k) => !/token|secret|password/i.test(k));
          const detail = loginErr
            ? loginErr
            : safeKeys.length > 0
              ? `Google Sheet Owner login failed (Apps Script returned keys: ${safeKeys.join(', ')}). Check the username/password in your Google Sheet USERS tab or redeploy Code.gs v3.1.`
              : 'Google Sheet Owner login failed. Check the username/password in your Google Sheet USERS tab.';
          failSync(401, detail);
          return;
        }
      }

      let uploadedImages = 0;
      const imageErrors: string[] = [];

      const imageCandidates: Array<{
        prod: ProductRecord;
        localFile: string;
        ext: string;
        mimeType: string;
      }> = [];

      for (const prod of store.PRODUCTS) {
        if (
          prod.Image_URL &&
          (prod.Image_URL.startsWith('/uploads/') || prod.Image_URL.startsWith('/src/assets/images/'))
        ) {
          const baseDir = prod.Image_URL.startsWith('/uploads/')
            ? UPLOADS_DIR
            : path.resolve(__dirname, 'src/assets/images');
          const relName = path.basename(prod.Image_URL);
          const localFile = path.resolve(baseDir, relName);
          if (localFile.startsWith(baseDir + path.sep) && fs.existsSync(localFile)) {
            const ext = path.extname(relName).toLowerCase();
            const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
            imageCandidates.push({ prod, localFile, ext, mimeType });
          }
        }
      }

      const totalImages = imageCandidates.length;
      emit({
        type: 'progress',
        step: 'images',
        percent: 20,
        current: 0,
        total: totalImages,
        message:
          totalImages > 0
            ? `Uploading ${totalImages} product photo${totalImages === 1 ? '' : 's'} to Google Drive...`
            : 'No local product photos pending upload.',
      });

      // Upload local product images to Google Drive via Apps Script so Image_URL works in Google Sheets & mobile
      for (let idx = 0; idx < imageCandidates.length; idx++) {
        const { prod, localFile, ext, mimeType } = imageCandidates[idx];
        const startPercent = Math.round(20 + (idx / Math.max(1, totalImages)) * 60);
        emit({
          type: 'progress',
          step: 'images',
          percent: startPercent,
          current: idx + 1,
          total: totalImages,
          message: `Uploading photo ${idx + 1} of ${totalImages} (${prod.SKU})...`,
        });

        try {
          const bytes = fs.readFileSync(localFile);
          const upData = await callAppsScript<{ imageUrl?: string }>(parsedUrl, {
            action: 'uploadProductImage',
            token: sheetToken,
            fileName: `${prod.SKU}${ext}`,
            mimeType,
            imageBase64: bytes.toString('base64'),
          });
          if ((upData.ok || upData.success) && upData.imageUrl) {
            prod.Image_URL = upData.imageUrl;
            uploadedImages++;
          } else {
            const errMsg = upData.error || 'Drive upload rejected';
            if (errMsg.toLowerCase().includes('permission') || errMsg.toLowerCase().includes('driveapp')) {
              failSync(
                502,
                `Google Drive permission required in Apps Script: ${errMsg}. Open Apps Script Editor, run setupSheets or authorize Drive access, then redeploy.`
              );
              return;
            }
            imageErrors.push(`${prod.SKU}: ${errMsg}`);
          }
        } catch (imgErr) {
          const msg = imgErr instanceof Error ? imgErr.message : 'Image upload failed';
          if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('driveapp')) {
            failSync(
              502,
              `Google Drive permission required in Apps Script: ${msg}. Authorize Drive access in Apps Script Editor and redeploy.`
            );
            return;
          }
          imageErrors.push(`${prod.SKU}: ${msg}`);
        }
      }

      emit({
        type: 'progress',
        step: 'sheets',
        percent: 85,
        current: totalImages,
        total: totalImages,
        message: `Updating PRODUCTS sheet (${store.PRODUCTS.length} spare parts)...`,
      });

      const syncData = await callAppsScript<{ updated?: number; inserted?: number }>(parsedUrl, {
        action: 'syncProductsBatch',
        token: sheetToken,
        products: store.PRODUCTS,
      });
      if (!(syncData.ok || syncData.success)) {
        failSync(502, syncData.error || 'Google Sheets sync failed.');
        return;
      }

      emit({
        type: 'progress',
        step: 'sheets',
        percent: 93,
        current: totalImages,
        total: totalImages,
        message: `Syncing SALES ledger (${store.SALES.length} invoices) to Google Sheet...`,
      });

      let syncedSales = 0;
      try {
        const salesSyncData = await callAppsScript<{ syncedSales?: number }>(parsedUrl, {
          action: 'syncSalesBatch',
          token: sheetToken,
          sales: store.SALES,
          saleItems: store.SALE_ITEMS,
        });
        if (salesSyncData.ok || salesSyncData.success) {
          syncedSales = Number(salesSyncData.syncedSales || 0);
        }
      } catch {
        // Non-fatal if older Code.gs deployment does not support syncSalesBatch yet
      }

      saveStore(store);
      const resultPayload = {
        ok: true,
        updated: syncData.updated || 0,
        inserted: syncData.inserted || 0,
        uploadedImages,
        imageErrors,
        syncedSales,
        ownerAutoClaimed,
      };
      if (wantStream) {
        emit({
          type: 'complete',
          step: 'done',
          percent: 100,
          message: 'Google Sheet synchronization complete.',
          ...resultPayload,
        });
        res.end();
      } else {
        res.json(resultPayload);
      }
    } catch (err) {
      failSync(
        502,
        err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.'
      );
    }
  });

  app.delete('/api/owner/products', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const removedCount = store.PRODUCTS.length;
    store.PRODUCTS = [];
    saveStore(store);
    res.json({ ok: true, removedCount });
  });

  app.delete('/api/owner/products/:id', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const beforeLen = store.PRODUCTS.length;
    store.PRODUCTS = store.PRODUCTS.filter((p) => p.Product_ID !== req.params.id);
    if (store.PRODUCTS.length === beforeLen) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/owner/purchases', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, purchases: store.PURCHASES });
  });

  app.post('/api/owner/purchases', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const productId = String(req.body?.productId || '').trim();
    const qty = Math.floor(Number(req.body?.quantity || 0));
    const purchasePrice = Number(req.body?.purchasePrice || 0);
    const supplierName = String(req.body?.supplierName || 'General Supplier').trim();
    const invoiceNo = String(req.body?.invoiceNo || `PUR-${String(Date.now()).slice(-6)}`).trim();
    const notes = String(req.body?.notes || '').trim();

    if (!productId || qty <= 0) {
      res.status(400).json({ ok: false, error: 'Select a product and enter a quantity greater than 0.' });
      return;
    }

    const idx = store.PRODUCTS.findIndex((p) => p.Product_ID === productId);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }

    const product = store.PRODUCTS[idx];
    const stockBefore = product.Current_Stock;
    const stockAfter = stockBefore + qty;
    const effectivePrice = purchasePrice > 0 ? purchasePrice : product.Purchase_Price;

    product.Current_Stock = stockAfter;
    if (purchasePrice > 0) {
      product.Purchase_Price = purchasePrice;
    }

    const nowIso = new Date().toISOString();
    const purchaseId = `PUR-${Date.now()}`;
    const purchase: PurchaseRecord = {
      Purchase_ID: purchaseId,
      Date: nowIso,
      Supplier_Name: supplierName,
      Invoice_No: invoiceNo,
      Product_ID: product.Product_ID,
      Product_Name: product.Product_Name,
      SKU: product.SKU,
      Quantity: qty,
      Purchase_Price: effectivePrice,
      Total_Amount: qty * effectivePrice,
      Notes: notes,
      Entered_By: req.user?.username || 'owner',
    };

    store.PURCHASES.unshift(purchase);
    store.STOCK_MOVEMENTS.unshift({
      Movement_ID: `MOV-${Date.now()}`,
      Date: nowIso,
      Product_ID: product.Product_ID,
      Product_Name: product.Product_Name,
      SKU: product.SKU,
      Movement_Type: 'PURCHASE',
      Reference_ID: purchaseId,
      Qty_Change: qty,
      Stock_Before: stockBefore,
      Stock_After: stockAfter,
      Notes: `Purchase ${invoiceNo} · ${supplierName}`,
      Performed_By: req.user?.username || 'owner',
    });

    saveStore(store);
    res.json({ ok: true, purchase, currentStock: stockAfter });
  });

  app.delete('/api/owner/purchases/:id', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const purIdx = store.PURCHASES.findIndex((p) => p.Purchase_ID === req.params.id);
    if (purIdx === -1) {
      res.status(404).json({ ok: false, error: 'Purchase record not found.' });
      return;
    }
    const pur = store.PURCHASES[purIdx];
    const prod = store.PRODUCTS.find((p) => p.Product_ID === pur.Product_ID);
    if (prod) {
      const before = prod.Current_Stock;
      const after = Math.max(0, before - pur.Quantity);
      prod.Current_Stock = after;
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: `MOV-${Date.now()}`,
        Date: new Date().toISOString(),
        Product_ID: prod.Product_ID,
        Product_Name: prod.Product_Name,
        SKU: prod.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: pur.Purchase_ID,
        Qty_Change: -pur.Quantity,
        Stock_Before: before,
        Stock_After: after,
        Notes: `Deleted purchase invoice ${pur.Invoice_No}`,
        Performed_By: req.user?.username || 'owner',
      });
    }
    store.PURCHASES.splice(purIdx, 1);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/owner/sales', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, sales: store.SALES, saleItems: store.SALE_ITEMS });
  });

  app.post('/api/owner/sales', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (items.length === 0) {
      res.status(400).json({ ok: false, error: 'Add at least one spare part to complete the sale.' });
      return;
    }

    const buyerType: 'CUSTOMER' | 'MECHANIC' =
      String(req.body?.buyerType || 'CUSTOMER').toUpperCase() === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER';
    const buyerName = String(
      req.body?.buyerName || (buyerType === 'MECHANIC' ? 'Mechanic Buyer' : 'Walk-in Customer')
    ).trim();
    const buyerUserId = String(req.body?.buyerUserId || '').trim();
    const paymentMode = String(req.body?.paymentMode || 'CASH').trim().toUpperCase();

    // Aggregate quantities per product to catch duplicate lines exceeding stock
    const requestedPerProduct = new Map<string, number>();
    for (const item of items) {
      const pid = String(item?.productId || '');
      const qty = Math.floor(Number(item?.quantity || 0));
      if (!pid || qty <= 0) {
        res.status(400).json({ ok: false, error: 'Each line item requires a valid product and quantity > 0.' });
        return;
      }
      requestedPerProduct.set(pid, (requestedPerProduct.get(pid) || 0) + qty);
    }

    for (const [pid, totalReqQty] of requestedPerProduct.entries()) {
      const prod = store.PRODUCTS.find((p) => p.Product_ID === pid);
      if (!prod) {
        res.status(404).json({ ok: false, error: `Product ${pid} not found.` });
        return;
      }
      if (prod.Current_Stock < totalReqQty) {
        res.status(400).json({
          ok: false,
          error: `Insufficient stock for ${prod.Product_Name}. Available: ${prod.Current_Stock}, Requested: ${totalReqQty}. Negative stock is blocked.`,
        });
        return;
      }
    }

    const nowIso = new Date().toISOString();
    const saleId = `SAL-${Date.now()}`;
    const invoiceNo = String(req.body?.invoiceNo || `KMS-INV-${String(Date.now()).slice(-6)}`).trim();
    let subtotal = 0;

    const preparedLines: Array<{
      product: ProductRecord;
      qty: number;
      unitPrice: number;
      lineTotal: number;
    }> = [];

    for (const item of items) {
      const prod = store.PRODUCTS.find((p) => p.Product_ID === String(item.productId))!;
      const qty = Math.floor(Number(item.quantity));
      const unitPrice =
        item.unitPrice !== undefined && Number(item.unitPrice) > 0
          ? Number(item.unitPrice)
          : buyerType === 'MECHANIC'
            ? prod.Mechanic_Price
            : prod.Retail_Price;
      const lineTotal = unitPrice * qty;
      subtotal += lineTotal;
      preparedLines.push({ product: prod, qty, unitPrice, lineTotal });
    }

    const linkedMechanic =
      buyerType === 'MECHANIC' && buyerUserId
        ? store.USERS.find((u) => u.User_ID === buyerUserId && u.Role === 'MECHANIC')
        : undefined;
    const linkedCustomer =
      buyerType === 'CUSTOMER' && buyerUserId
        ? store.USERS.find((u) => u.User_ID === buyerUserId && u.Role === 'CUSTOMER')
        : undefined;
    const linkedBuyer = linkedMechanic || linkedCustomer;
    const resolvedBuyerName =
      buyerName ||
      linkedBuyer?.Full_Name ||
      (buyerType === 'MECHANIC' ? 'Mechanic Buyer' : 'Walk-in Customer');
    const pointsRate =
      buyerType === 'MECHANIC'
        ? store.SETTINGS.mechanicPointsPer100
        : store.SETTINGS.customerPointsPer100;
    const pointsEarned = calculatePoints(subtotal, pointsRate);

    const buyerPhone = String(req.body?.buyerPhone || linkedBuyer?.Phone || '').trim().slice(0, 30);
    const saleRecord: SaleRecord = {
      Sale_ID: saleId,
      Date: nowIso,
      Invoice_No: invoiceNo,
      Buyer_Type: buyerType,
      Buyer_Name: resolvedBuyerName,
      Buyer_User_ID: linkedBuyer ? linkedBuyer.User_ID : '',
      Buyer_Phone: buyerPhone || undefined,
      Subtotal: subtotal,
      Total_Amount: subtotal,
      Points_Earned: pointsEarned,
      Payment_Mode: paymentMode,
      Credit_Status: paymentMode === 'CREDIT' ? 'PENDING' : undefined,
      Entered_By: req.user?.username || 'owner',
    };
    store.SALES.unshift(saleRecord);

    preparedLines.forEach((line, idx) => {
      const before = line.product.Current_Stock;
      const after = before - line.qty;
      line.product.Current_Stock = after;

      store.SALE_ITEMS.unshift({
        Item_ID: `SIT-${Date.now()}-${idx}`,
        Sale_ID: saleId,
        Product_ID: line.product.Product_ID,
        Product_Name: line.product.Product_Name,
        SKU: line.product.SKU,
        Quantity: line.qty,
        Unit_Price: line.unitPrice,
        Line_Total: line.lineTotal,
      });

      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: `MOV-${Date.now()}-${idx}`,
        Date: nowIso,
        Product_ID: line.product.Product_ID,
        Product_Name: line.product.Product_Name,
        SKU: line.product.SKU,
        Movement_Type: 'SALE',
        Reference_ID: saleId,
        Qty_Change: -line.qty,
        Stock_Before: before,
        Stock_After: after,
        Notes: `Sale ${invoiceNo} (${buyerType})`,
        Performed_By: req.user?.username || 'owner',
      });
    });

    const sourceOrderId = String(req.body?.orderId || '').trim();
    if (sourceOrderId) {
      const linkedOrder = store.ORDERS.find((o) => o.Order_ID === sourceOrderId);
      if (linkedOrder) {
        linkedOrder.Status = 'COMPLETED';
      }
    }

    saveStore(store);
    res.json({ ok: true, sale: saleRecord });
  });

  app.patch('/api/owner/sales/:saleId/settle', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const sale = store.SALES.find((s) => s.Sale_ID === req.params.saleId);
    if (!sale) {
      res.status(404).json({ ok: false, error: 'Sale invoice not found.' });
      return;
    }
    if (sale.Payment_Mode.toUpperCase() !== 'CREDIT') {
      res.status(400).json({ ok: false, error: 'Only CREDIT invoices can be settled or reopened.' });
      return;
    }

    const nextStatus = String(req.body?.status || 'PAID').toUpperCase();
    if (nextStatus === 'PENDING') {
      sale.Credit_Status = 'PENDING';
      delete sale.Credit_Paid_At;
      delete sale.Credit_Settled_Mode;
    } else if (nextStatus === 'PAID') {
      const settledModeRaw = String(req.body?.settledMode || 'CASH').toUpperCase();
      const settledMode: 'CASH' | 'UPI' = settledModeRaw === 'UPI' ? 'UPI' : 'CASH';
      sale.Credit_Status = 'PAID';
      sale.Credit_Paid_At = new Date().toISOString();
      sale.Credit_Settled_Mode = settledMode;
    } else {
      res.status(400).json({ ok: false, error: 'Invalid credit status.' });
      return;
    }

    saveStore(store);
    res.json({ ok: true, sale });
  });

  app.delete('/api/owner/sales/:id', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const saleIdx = store.SALES.findIndex((s) => s.Sale_ID === req.params.id);
    if (saleIdx === -1) {
      res.status(404).json({ ok: false, error: 'Sale record not found.' });
      return;
    }
    const sale = store.SALES[saleIdx];
    const items = store.SALE_ITEMS.filter((si) => si.Sale_ID === sale.Sale_ID);

    for (const it of items) {
      const prod = store.PRODUCTS.find((p) => p.Product_ID === it.Product_ID);
      if (prod) {
        const before = prod.Current_Stock;
        const after = before + it.Quantity;
        prod.Current_Stock = after;
        store.STOCK_MOVEMENTS.unshift({
          Movement_ID: `MOV-${Date.now()}-${it.Item_ID}`,
          Date: new Date().toISOString(),
          Product_ID: prod.Product_ID,
          Product_Name: prod.Product_Name,
          SKU: prod.SKU,
          Movement_Type: 'ADJUSTMENT',
          Reference_ID: sale.Sale_ID,
          Qty_Change: it.Quantity,
          Stock_Before: before,
          Stock_After: after,
          Notes: `Voided sale invoice ${sale.Invoice_No} (stock restored)`,
          Performed_By: req.user?.username || 'owner',
        });
      }
    }

    store.SALES.splice(saleIdx, 1);
    store.SALE_ITEMS = store.SALE_ITEMS.filter((si) => si.Sale_ID !== sale.Sale_ID);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/owner/movements', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, movements: store.STOCK_MOVEMENTS });
  });

  app.get('/api/owner/users', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const safeUsers = store.USERS.map((u) => ({
      User_ID: u.User_ID,
      Username: u.Username,
      Full_Name: u.Full_Name,
      Phone: u.Phone,
      Role: u.Role,
      Customer_Code: u.Customer_Code,
      Vehicle_Model: u.Vehicle_Model,
      Active: u.Active,
      Created_At: u.Created_At,
    }));
    res.json({
      ok: true,
      users: safeUsers,
      nextCustomerCode: generateNextCustomerCode(store.USERS),
    });
  });

  app.post('/api/owner/users', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const requestedRole = String(req.body?.role || 'MECHANIC').trim().toUpperCase();
    const role: 'MECHANIC' | 'CUSTOMER' = requestedRole === 'CUSTOMER' ? 'CUSTOMER' : 'MECHANIC';
    const rawCustomerCode = String(req.body?.customerCode || '').trim().toUpperCase();
    const customerCode =
      role === 'CUSTOMER'
        ? rawCustomerCode || generateNextCustomerCode(store.USERS)
        : undefined;
    const rawUsername = String(req.body?.username || '').trim().toLowerCase();
    const username = rawUsername || (customerCode ? customerCode.toLowerCase() : '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = String(req.body?.phone || '').trim();
    const vehicleModel = String(req.body?.vehicleModel || '').trim().slice(0, 80);
    const password = String(req.body?.password || '');

    if (!username || username.length < 3 || !fullName || password.length < 4) {
      res.status(400).json({
        ok: false,
        error:
          role === 'CUSTOMER'
            ? 'Customer ID (min 3 chars), full name, and password/PIN (min 4 chars) are required.'
            : 'Username (min 3 chars), full name, and password (min 4 chars) are required.',
      });
      return;
    }
    if (role === 'CUSTOMER' && !phone) {
      res.status(400).json({ ok: false, error: 'Mobile number is required for Regular Customer ID.' });
      return;
    }
    if (
      store.USERS.some(
        (u) =>
          u.Username.toLowerCase() === username ||
          (customerCode && u.Customer_Code && u.Customer_Code.toUpperCase() === customerCode)
      )
    ) {
      res.status(409).json({
        ok: false,
        error: role === 'CUSTOMER' ? 'Customer ID or username already exists.' : 'Username already exists.',
      });
      return;
    }

    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPassword(password, salt);
    const newUser: UserRecord = {
      User_ID: `USR-${Date.now()}`,
      Username: username,
      Full_Name: fullName,
      Phone: phone,
      Role: role,
      Customer_Code: customerCode,
      Vehicle_Model: vehicleModel || undefined,
      Password_Hash: hash,
      Salt: salt,
      Active: true,
      Created_At: new Date().toISOString(),
    };
    store.USERS.push(newUser);
    saveStore(store);

    res.json({
      ok: true,
      user: {
        User_ID: newUser.User_ID,
        Username: newUser.Username,
        Full_Name: newUser.Full_Name,
        Phone: newUser.Phone,
        Role: newUser.Role,
        Customer_Code: newUser.Customer_Code,
        Vehicle_Model: newUser.Vehicle_Model,
        Active: newUser.Active,
        Created_At: newUser.Created_At,
      },
      nextCustomerCode: generateNextCustomerCode(store.USERS),
    });
  });

  app.patch('/api/owner/users/:id', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const user = store.USERS.find((u) => u.User_ID === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    if (user.Role === 'OWNER') {
      res.status(400).json({ ok: false, error: 'Owner account cannot be deactivated.' });
      return;
    }
    user.Active = Boolean(req.body?.active);
    saveStore(store);
    res.json({ ok: true });
  });

  app.get('/api/owner/settings', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, settings: store.SETTINGS });
  });

  app.put('/api/owner/settings', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const appsScriptUrl =
      req.body?.appsScriptUrl !== undefined
        ? String(req.body.appsScriptUrl || '').trim()
        : store.SETTINGS.appsScriptUrl;
    if (appsScriptUrl) {
      const check = validateAppsScriptUrl(appsScriptUrl);
      if (!check.ok) {
        res.status(400).json({ ok: false, error: check.error });
        return;
      }
    }

    const parseRate = (raw: unknown, fallback: number): number | null => {
      if (raw === undefined) return fallback;
      const num = Number(raw);
      if (!Number.isFinite(num) || num < 0 || num > 10000) return null;
      return Number(num.toFixed(2));
    };

    const customerPointsPer100 = parseRate(
      req.body?.customerPointsPer100,
      store.SETTINGS.customerPointsPer100
    );
    const mechanicPointsPer100 = parseRate(
      req.body?.mechanicPointsPer100,
      store.SETTINGS.mechanicPointsPer100
    );
    const pointValueInr = parseRate(req.body?.pointValueInr, store.SETTINGS.pointValueInr);

    if (
      customerPointsPer100 === null ||
      mechanicPointsPer100 === null ||
      pointValueInr === null
    ) {
      res.status(400).json({
        ok: false,
        error: 'Points rates and point value must be valid numbers between 0 and 10,000.',
      });
      return;
    }

    store.SETTINGS = {
      businessName: String(req.body?.businessName || store.SETTINGS.businessName).trim(),
      subtitle: String(req.body?.subtitle || store.SETTINGS.subtitle).trim(),
      currency: String(req.body?.currency || store.SETTINGS.currency || 'INR').trim(),
      appsScriptUrl,
      customerPointsPer100,
      mechanicPointsPer100,
      pointValueInr,
    };
    saveStore(store);
    res.json({ ok: true, settings: store.SETTINGS });
  });

  /* ---------- ZOHO BOOKS OAUTH & SYNC ROUTES ---------- */

  app.get('/api/owner/zoho/status', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const configured = Boolean(
      (process.env.ZOHO_CLIENT_ID || '').trim() &&
        (process.env.ZOHO_CLIENT_SECRET || '').trim()
    );
    if ((!store.ZOHO || (!store.ZOHO.refreshToken && !store.ZOHO.accessToken)) && (process.env.ZOHO_REFRESH_TOKEN || '').trim()) {
      try {
        await ensureValidZohoAccessToken(store);
      } catch {
        // Status still reflects disconnected cleanly if env bootstrap fails
      }
    }
    const zoho = store.ZOHO;
    res.json({
      ok: true,
      configured,
      connected: Boolean(zoho && (zoho.refreshToken || zoho.accessToken)),
      region: zoho?.region || parseZohoRegion(process.env.ZOHO_REGION || 'in'),
      organizationId: zoho?.organizationId || '',
      organizationName: zoho?.organizationName || '',
      organizations: zoho?.organizations || [],
      connectedAt: zoho?.connectedAt || '',
      lastSyncAt: zoho?.lastSyncAt || '',
      syncedSalesCount: zoho?.syncedSaleIds?.length || 0,
      redirectUri: getZohoRedirectUri(req),
    });
  });

  app.get('/api/owner/zoho/auth-url', requireAuth(['OWNER']), (req, res) => {
    const clientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const clientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    const redirectUri = getZohoRedirectUri(req);

    if (!clientId || !clientSecret) {
      res.status(400).json({
        ok: false,
        error: `Set ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in AI Studio Secrets first. Add this Redirect URI in Zoho API Console: ${redirectUri}`,
      });
      return;
    }

    const region = parseZohoRegion(req.query.region);
    const regionCfg = ZOHO_REGIONS[region];

    const now = Date.now();
    for (const [k, v] of zohoOAuthStates.entries()) {
      if (v.exp < now) zohoOAuthStates.delete(k);
    }

    const state = crypto.randomBytes(24).toString('hex');
    zohoOAuthStates.set(state, { region, redirectUri, exp: now + 10 * 60 * 1000 });

    const params = new URLSearchParams({
      scope: 'ZohoBooks.fullaccess.all',
      client_id: clientId,
      state,
      response_type: 'code',
      redirect_uri: redirectUri,
      access_type: 'offline',
      prompt: 'consent',
    });

    res.json({
      ok: true,
      url: `${regionCfg.accountsBase}/oauth/v2/auth?${params.toString()}`,
      redirectUri,
    });
  });

  const handleZohoCallback = async (req: Request, res: Response) => {
    const sendPopupResult = (payload: Record<string, unknown>, message: string) => {
      const safePayload = JSON.stringify(payload);
      const safeMessage = JSON.stringify(message);
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(`<!doctype html>
<html>
  <body style="font-family:sans-serif;padding:24px;background:#0f172a;color:#f8fafc;">
    <p id="status"></p>
    <script>
      document.getElementById('status').textContent = ${safeMessage};
      if (window.opener) {
        window.opener.postMessage(${safePayload}, '*');
        window.close();
      } else {
        setTimeout(function() { window.location.href = '/'; }, 1500);
      }
    </script>
  </body>
</html>`);
    };

    const oauthError = String(req.query.error || '').trim();
    const code = String(req.query.code || '').trim();
    const state = String(req.query.state || '').trim();

    if (oauthError) {
      const errDetail =
        oauthError.toLowerCase().includes('redirect')
          ? `Zoho Redirect URI mismatch (${oauthError}). Add ${getZohoRedirectUri(req)} to Authorized Redirect URIs in Zoho API Console.`
          : `Zoho authorization declined: ${oauthError}`;
      sendPopupResult(
        { type: 'ZOHO_OAUTH_ERROR', error: errDetail },
        errDetail
      );
      return;
    }

    const stateEntry = state ? zohoOAuthStates.get(state) : undefined;
    if (state) zohoOAuthStates.delete(state);
    if (!stateEntry || Date.now() > stateEntry.exp || !code) {
      sendPopupResult(
        { type: 'ZOHO_OAUTH_ERROR', error: 'Invalid or expired Zoho OAuth state. Please try connecting again.' },
        'Invalid or expired Zoho OAuth session. Please try again.'
      );
      return;
    }

    const clientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const clientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    if (!clientId || !clientSecret) {
      sendPopupResult(
        { type: 'ZOHO_OAUTH_ERROR', error: 'ZOHO_CLIENT_ID or ZOHO_CLIENT_SECRET is missing on server.' },
        'Zoho server credentials missing.'
      );
      return;
    }

    const region = resolveRegionFromAccountsServer(req.query['accounts-server'], stateEntry.region);
    const regionCfg = ZOHO_REGIONS[region];
    const redirectUri = stateEntry.redirectUri || getZohoRedirectUri(req);

    try {
      const tokenParams = new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      });
      const tokenRes = await fetch(`${regionCfg.accountsBase}/oauth/v2/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: tokenParams.toString(),
      });
      const tokenData = (await tokenRes.json()) as {
        access_token?: string;
        refresh_token?: string;
        expires_in?: number;
        error?: string;
      };
      if (!tokenRes.ok || !tokenData.access_token) {
        throw new Error(tokenData.error || 'Failed to exchange Zoho authorization code.');
      }

      const orgResp = await zohoApiRequest<{
        organizations?: Array<{
          organization_id?: string;
          name?: string;
          currency_code?: string;
          is_default_org?: boolean;
        }>;
      }>(regionCfg.apiBase, '/organizations', tokenData.access_token);

      const organizations: ZohoOrganization[] = (orgResp.organizations || []).map((org) => ({
        organizationId: String(org.organization_id || ''),
        name: String(org.name || 'Zoho Books Organization'),
        currencyCode: String(org.currency_code || 'INR'),
        isDefault: Boolean(org.is_default_org),
      })).filter((o) => Boolean(o.organizationId));

      if (organizations.length === 0) {
        throw new Error('No Zoho Books organization found on this Zoho account.');
      }

      const chosen = organizations.find((o) => o.isDefault) || organizations[0];
      const store = loadStore();
      store.ZOHO = {
        region,
        accessToken: tokenData.access_token,
        refreshToken: tokenData.refresh_token || store.ZOHO?.refreshToken || '',
        expiresAt: Date.now() + Number(tokenData.expires_in || 3600) * 1000,
        organizationId: chosen.organizationId,
        organizationName: chosen.name,
        organizations,
        connectedAt: new Date().toISOString(),
        lastSyncAt: store.ZOHO?.lastSyncAt || '',
        syncedSaleIds: store.ZOHO?.syncedSaleIds || [],
      };
      saveStore(store);

      sendPopupResult(
        { type: 'ZOHO_OAUTH_SUCCESS', organizationName: chosen.name },
        `Connected to Zoho Books (${chosen.name}). This window will close automatically.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Zoho OAuth exchange failed.';
      sendPopupResult({ type: 'ZOHO_OAUTH_ERROR', error: msg }, msg);
    }
  };

  app.get(['/auth/zoho/callback', '/auth/zoho/callback/'], handleZohoCallback);

  app.post('/api/owner/zoho/organization', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    if (!store.ZOHO) {
      res.status(400).json({ ok: false, error: 'Zoho Books is not connected.' });
      return;
    }
    const orgId = String(req.body?.organizationId || '').trim();
    const found = store.ZOHO.organizations.find((o) => o.organizationId === orgId);
    if (!found) {
      res.status(404).json({ ok: false, error: 'Organization not found.' });
      return;
    }
    store.ZOHO.organizationId = found.organizationId;
    store.ZOHO.organizationName = found.name;
    saveStore(store);
    res.json({ ok: true, organizationId: found.organizationId, organizationName: found.name });
  });

  async function uploadZohoItemImage(
    apiBase: string,
    orgId: string,
    token: string,
    itemId: string,
    imageUrl: string
  ): Promise<void> {
    try {
      let imageBuffer: Buffer | null = null;
      let filename = 'part.jpg';
      let mimeType = 'image/jpeg';

      const u = imageUrl.trim();
      if (u.startsWith('/uploads/')) {
        const localFile = path.resolve(UPLOADS_DIR, path.basename(u));
        if (fs.existsSync(localFile)) {
          imageBuffer = fs.readFileSync(localFile);
          filename = path.basename(localFile);
          const ext = path.extname(filename).toLowerCase();
          mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        }
      } else if (u.startsWith('/src/assets/')) {
        const localFile = path.resolve(__dirname, u.slice(1));
        if (fs.existsSync(localFile)) {
          imageBuffer = fs.readFileSync(localFile);
          filename = path.basename(localFile);
          const ext = path.extname(filename).toLowerCase();
          mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        }
      } else if (u.startsWith('https://') || u.startsWith('http://')) {
        const resp = await fetch(u);
        if (resp.ok) {
          const ab = await resp.arrayBuffer();
          imageBuffer = Buffer.from(ab);
          filename = `zoho-img-${Date.now()}.jpg`;
          mimeType = resp.headers.get('content-type') || 'image/jpeg';
        }
      }

      if (imageBuffer && imageBuffer.length > 0) {
        const form = new FormData();
        form.append('image', new Blob([new Uint8Array(imageBuffer)], { type: mimeType }), filename);
        await fetch(
          `${apiBase}/items/${encodeURIComponent(itemId)}/image?organization_id=${encodeURIComponent(orgId)}`,
          {
            method: 'POST',
            headers: {
              Authorization: `Zoho-oauthtoken ${token}`,
            },
            body: form,
          }
        );
      }
    } catch {
      // Non-fatal image upload error
    }
  }

  async function fetchZohoItemImage(
    apiBase: string,
    orgId: string,
    token: string,
    itemId: string,
    imageName?: string
  ): Promise<string> {
    try {
      const resp = await fetch(
        `${apiBase}/items/${encodeURIComponent(itemId)}/image?organization_id=${encodeURIComponent(orgId)}`,
        {
          headers: {
            Authorization: `Zoho-oauthtoken ${token}`,
          },
        }
      );
      if (resp.ok) {
        const contentType = (resp.headers.get('content-type') || '').toLowerCase();
        if (contentType.includes('image/')) {
          const ab = await resp.arrayBuffer();
          const buffer = Buffer.from(ab);
          if (buffer.length > 0) {
            const ext = contentType.includes('png') ? 'png' : contentType.includes('webp') ? 'webp' : 'jpg';
            const baseName = imageName ? path.basename(imageName, path.extname(imageName)) : `zoho-${itemId}`;
            const filename = `${baseName}-${crypto.randomUUID()}.${ext}`;
            const targetPath = path.resolve(UPLOADS_DIR, filename);
            if (targetPath.startsWith(UPLOADS_DIR + path.sep)) {
              fs.writeFileSync(targetPath, buffer);
              return `/uploads/${filename}`;
            }
          }
        }
      }
    } catch {
      // Ignore fetch image error
    }
    return '';
  }

  app.post('/api/owner/zoho/sync-items', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    try {
      const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);
      const existingBySku = new Map<string, string>();
      let page = 1;
      let hasMore = true;

      while (hasMore && page <= 5) {
        const listRes = await zohoApiRequest<{
          items?: Array<{ item_id?: string; sku?: string }>;
          page_context?: { has_more_page?: boolean };
        }>(apiBase, `/items?organization_id=${encodeURIComponent(orgId)}&page=${page}&per_page=200`, token);

        for (const item of listRes.items || []) {
          const sku = String(item.sku || '').trim().toUpperCase();
          if (sku && item.item_id) {
            existingBySku.set(sku, String(item.item_id));
          }
        }
        hasMore = Boolean(listRes.page_context?.has_more_page);
        page++;
      }

      let created = 0;
      let updated = 0;
      let skipped = 0;

      for (const prod of store.PRODUCTS) {
        const sku = prod.SKU.trim().toUpperCase();
        if (!sku || !prod.Product_Name.trim()) {
          skipped++;
          continue;
        }
        const zohoItemId = existingBySku.get(sku);
        const payload: Record<string, unknown> = {
          name: prod.Product_Name,
          sku,
          rate: prod.Retail_Price,
          purchase_rate: prod.Purchase_Price,
          item_type: 'sales_and_purchases',
          product_type: 'goods',
          reorder_level: prod.Minimum_Stock,
          description: `Category: ${prod.Category} | MRP: ${prod.MRP} | Mechanic Price: ${prod.Mechanic_Price}`,
        };

        let targetItemId = zohoItemId;
        if (zohoItemId) {
          await zohoApiRequest(
            apiBase,
            `/items/${encodeURIComponent(zohoItemId)}?organization_id=${encodeURIComponent(orgId)}`,
            token,
            { method: 'PUT', body: JSON.stringify(payload) }
          );
          updated++;
        } else {
          if (prod.Current_Stock > 0) {
            payload.initial_stock = prod.Current_Stock;
            payload.initial_stock_rate = prod.Purchase_Price > 0 ? prod.Purchase_Price : prod.Retail_Price;
          }
          const createRes = await zohoApiRequest<{ item?: { item_id?: string } }>(
            apiBase,
            `/items?organization_id=${encodeURIComponent(orgId)}`,
            token,
            { method: 'POST', body: JSON.stringify(payload) }
          );
          targetItemId = createRes.item?.item_id;
          created++;
        }

        if (targetItemId) {
          prod.Zoho_Item_ID = String(targetItemId);
          if (prod.Image_URL) {
            await uploadZohoItemImage(apiBase, orgId, token, targetItemId, prod.Image_URL);
          }
        }
      }

      if (store.ZOHO) {
        store.ZOHO.lastSyncAt = new Date().toISOString();
      }
      saveStore(store);

      res.json({ ok: true, created, updated, skipped });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to push items to Zoho Books.',
      });
    }
  });

  app.post('/api/owner/zoho/pull-items', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    try {
      const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);
      let page = 1;
      let hasMore = true;
      let inserted = 0;
      let updated = 0;
      const batchTs = Date.now();
      let idxCounter = 0;

      while (hasMore && page <= 5) {
        const listRes = await zohoApiRequest<{
          items?: Array<{
            item_id?: string;
            name?: string;
            sku?: string;
            rate?: number;
            purchase_rate?: number;
            stock_on_hand?: number;
            reorder_level?: number;
            status?: string;
            image_name?: string;
          }>;
          page_context?: { has_more_page?: boolean };
        }>(apiBase, `/items?organization_id=${encodeURIComponent(orgId)}&page=${page}&per_page=200`, token);

        for (const item of listRes.items || []) {
          idxCounter++;
          const name = String(item.name || '').trim();
          const sku = String(item.sku || `ZOHO-${item.item_id || idxCounter}`).trim().toUpperCase();
          if (!name) continue;

          const retail = Math.max(0, Number(item.rate || 0));
          const purchase = Math.max(0, Number(item.purchase_rate || 0));
          const stockQty = Math.max(0, Math.floor(Number(item.stock_on_hand || 0)));
          const minStock = Math.max(0, Math.floor(Number(item.reorder_level || 5)));
          const status: 'ACTIVE' | 'INACTIVE' =
            String(item.status || '').toLowerCase() === 'inactive' ? 'INACTIVE' : 'ACTIVE';

          let itemImage = '';
          if (item.item_id && item.image_name) {
            itemImage = await fetchZohoItemImage(apiBase, orgId, token, item.item_id, item.image_name);
          }

          const existingIdx = store.PRODUCTS.findIndex((p) => p.SKU.toUpperCase() === sku);
          if (existingIdx >= 0) {
            const existing = store.PRODUCTS[existingIdx];
            store.PRODUCTS[existingIdx] = {
              ...existing,
              Product_Name: name,
              Retail_Price: retail > 0 ? retail : existing.Retail_Price,
              Purchase_Price: purchase > 0 ? purchase : existing.Purchase_Price,
              Minimum_Stock: minStock,
              Status: status,
              Image_URL: itemImage || existing.Image_URL,
              Zoho_Item_ID: item.item_id ? String(item.item_id) : existing.Zoho_Item_ID,
            };
            updated++;
          } else {
            const newProduct: ProductRecord = {
              Product_ID: `PRD-${batchTs}-${idxCounter}`,
              Product_Name: name,
              SKU: sku,
              Category: 'Zoho Import',
              MRP: retail,
              Retail_Price: retail,
              Mechanic_Price: Math.round(retail * 0.85),
              Purchase_Price: purchase,
              Current_Stock: stockQty,
              Minimum_Stock: minStock,
              Status: status,
              Image_URL: itemImage,
              ...(item.item_id ? { Zoho_Item_ID: String(item.item_id) } : {}),
            };
            store.PRODUCTS.unshift(newProduct);
            if (stockQty > 0) {
              store.STOCK_MOVEMENTS.unshift({
                Movement_ID: `MOV-${batchTs}-${idxCounter}`,
                Date: new Date().toISOString(),
                Product_ID: newProduct.Product_ID,
                Product_Name: newProduct.Product_Name,
                SKU: newProduct.SKU,
                Movement_Type: 'OPENING',
                Reference_ID: newProduct.Product_ID,
                Qty_Change: stockQty,
                Stock_Before: 0,
                Stock_After: stockQty,
                Notes: 'Imported from Zoho Books',
                Performed_By: req.user?.username || 'owner',
              });
            }
            inserted++;
          }
        }
        hasMore = Boolean(listRes.page_context?.has_more_page);
        page++;
      }

      if (store.ZOHO) {
        store.ZOHO.lastSyncAt = new Date().toISOString();
      }
      saveStore(store);

      res.json({ ok: true, inserted, updated });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to pull items from Zoho Books.',
      });
    }
  });

  app.post('/api/owner/products/bulk-category', requireAuth(['OWNER']), async (req, res) => {
    const confirmed = req.body?.confirmed === true;
    const targetCategory = String(req.body?.targetCategory || '').trim();
    const rawProductIds: unknown[] = Array.isArray(req.body?.productIds) ? req.body.productIds : [];

    if (!confirmed) {
      res.status(400).json({
        ok: false,
        error: 'Explicit Owner confirmation is required before running bulk category update.',
      });
      return;
    }
    if (!targetCategory || targetCategory.length > 80) {
      res.status(400).json({
        ok: false,
        error: 'Destination category is required (1 to 80 characters).',
      });
      return;
    }

    const uniqueProductIds: string[] = [];
    const seenIds = new Set<string>();
    for (const rawId of rawProductIds) {
      const pid = String(rawId || '').trim();
      if (pid && !seenIds.has(pid)) {
        seenIds.add(pid);
        uniqueProductIds.push(pid);
      }
    }

    if (uniqueProductIds.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'Select at least one product to update.',
      });
      return;
    }

    const updateKms = req.body?.targets?.kms !== false;
    const updateGoogleSheets = Boolean(req.body?.targets?.googleSheets);
    const updateZohoBooks = Boolean(req.body?.targets?.zohoBooks);

    type ChannelOutcome = { status: 'pending' | 'success' | 'failed'; message?: string };
    type BulkItemOutcome = {
      productId: string;
      productName: string;
      sku: string;
      previousCategory: string;
      targetCategory: string;
      zohoItemId?: string;
      kms: ChannelOutcome;
      googleSheets: ChannelOutcome;
      zohoBooks: ChannelOutcome;
    };

    const store = loadStore();
    const productById = new Map<string, ProductRecord>();
    for (const p of store.PRODUCTS) {
      productById.set(p.Product_ID, p);
    }

    const results: BulkItemOutcome[] = [];
    const validProducts: ProductRecord[] = [];
    let storeModified = false;

    for (const pid of uniqueProductIds) {
      const existing = productById.get(pid);
      if (!existing) {
        results.push({
          productId: pid,
          productName: '(Missing Product)',
          sku: '',
          previousCategory: '',
          targetCategory,
          kms: { status: 'failed', message: 'Product not found in KMS inventory.' },
          googleSheets: updateGoogleSheets
            ? { status: 'failed', message: 'Product not found in KMS inventory.' }
            : { status: 'pending', message: 'Google Sheets sync not selected.' },
          zohoBooks: updateZohoBooks
            ? { status: 'failed', message: 'Product not found in KMS inventory.' }
            : { status: 'pending', message: 'Zoho Books sync not selected.' },
        });
        continue;
      }

      const prevCat = existing.Category;
      if (updateKms && existing.Category !== targetCategory) {
        // Update ONLY Category field, preserving all prices, GST, HSN, stock, status, and images
        existing.Category = targetCategory;
        storeModified = true;
      }

      validProducts.push(existing);
      results.push({
        productId: existing.Product_ID,
        productName: existing.Product_Name,
        sku: existing.SKU,
        previousCategory: prevCat,
        targetCategory,
        zohoItemId: existing.Zoho_Item_ID,
        kms: updateKms
          ? { status: 'pending', message: 'Awaiting save verification...' }
          : existing.Category === targetCategory
            ? { status: 'success', message: 'Already updated in KMS App.' }
            : { status: 'pending', message: 'KMS App update skipped.' },
        googleSheets: updateGoogleSheets
          ? { status: 'pending', message: 'Queued for Google Sheets category update...' }
          : { status: 'pending', message: 'Google Sheets sync not selected.' },
        zohoBooks: updateZohoBooks
          ? { status: 'pending', message: 'Queued for Zoho Books category update...' }
          : { status: 'pending', message: 'Zoho Books sync not selected.' },
      });
    }

    // 1. Persist and strictly verify KMS App updates by reading back from disk
    if (updateKms && validProducts.length > 0) {
      if (storeModified) {
        saveStore(store);
      }
      const verifiedStore = loadStore();
      const verifiedById = new Map<string, ProductRecord>();
      for (const vp of verifiedStore.PRODUCTS) {
        verifiedById.set(vp.Product_ID, vp);
      }
      for (const row of results) {
        if (row.kms.status === 'failed') continue;
        const verified = verifiedById.get(row.productId);
        if (verified && verified.Category === targetCategory) {
          row.kms = { status: 'success', message: `Updated to "${targetCategory}"` };
        } else {
          row.kms = {
            status: 'failed',
            message: 'Verification read-back failed: Category did not persist in KMS store.',
          };
        }
      }
    }

    // 2. Google Sheets category-only update & verification
    if (updateGoogleSheets && validProducts.length > 0) {
      const sheetCreds = req.body?.sheetCredentials || {};
      const rawSheetUrl = String(sheetCreds.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
      const sheetUsername = String(sheetCreds.username || '').trim();
      const sheetPassword = String(sheetCreds.password || '');
      const urlCheck = validateAppsScriptUrl(rawSheetUrl);

      const failAllSheets = (msg: string) => {
        for (const row of results) {
          if (row.googleSheets.status !== 'failed') {
            row.googleSheets = { status: 'failed', message: msg };
          }
        }
      };

      if (!urlCheck.ok) {
        failAllSheets(urlCheck.error);
      } else if (!sheetUsername || !sheetPassword) {
        failAllSheets('Google Sheet Owner username and password are required to authorize Sheet updates.');
      } else {
        try {
          const loginResp = await callAppsScript<{
            token?: string;
            sessionToken?: string;
            accessToken?: string;
            data?: { token?: string; sessionToken?: string };
          }>(urlCheck.url, {
            action: 'login',
            username: sheetUsername,
            password: sheetPassword,
            expectedRole: 'OWNER',
          });
          const sheetToken = String(
            loginResp.token ||
              loginResp.sessionToken ||
              loginResp.accessToken ||
              loginResp.data?.token ||
              loginResp.data?.sessionToken ||
              ''
          ).trim();

          if (!(loginResp.ok === true || loginResp.success === true) || !sheetToken) {
            failAllSheets(
              loginResp.error ||
                'Google Sheet Owner authentication failed. Verify credentials and ensure Code.gs is deployed.'
            );
          } else {
            const batchPayloadItems = validProducts.map((p) => ({
              productId: p.Product_ID,
              sku: p.SKU,
            }));
            const sheetUpdateResp = await callAppsScript<{
              targetCategory?: string;
              results?: Array<{
                productId?: string;
                sku?: string;
                ok?: boolean;
                category?: string;
                error?: string;
              }>;
            }>(urlCheck.url, {
              action: 'updateProductsCategoryBatch',
              token: sheetToken,
              targetCategory,
              items: batchPayloadItems,
            });

            if (
              !(sheetUpdateResp.ok === true || sheetUpdateResp.success === true) ||
              !Array.isArray(sheetUpdateResp.results)
            ) {
              const rawErr = sheetUpdateResp.error || 'Google Sheets category update failed.';
              const friendlyErr = /invalid (api )?action|unknown action/i.test(rawErr)
                ? 'Deployed Apps Script does not include category-only updateProductsCategoryBatch yet. Copy latest Code.gs and deploy a New version.'
                : rawErr;
              failAllSheets(friendlyErr);
            } else {
              const byPidRes = new Map<string, { ok?: boolean; category?: string; error?: string }>();
              const bySkuRes = new Map<string, { ok?: boolean; category?: string; error?: string }>();
              for (const itemRes of sheetUpdateResp.results) {
                if (itemRes.productId) byPidRes.set(String(itemRes.productId).trim(), itemRes);
                if (itemRes.sku) bySkuRes.set(String(itemRes.sku).trim().toUpperCase(), itemRes);
              }
              for (const row of results) {
                if (row.googleSheets.status === 'failed') continue;
                const match =
                  byPidRes.get(row.productId) ||
                  (row.sku ? bySkuRes.get(row.sku.trim().toUpperCase()) : undefined);
                if (!match) {
                  row.googleSheets = {
                    status: 'failed',
                    message: 'Unverified: Apps Script did not return confirmation for this row.',
                  };
                } else if (match.ok === true && String(match.category || '').trim() === targetCategory) {
                  row.googleSheets = {
                    status: 'success',
                    message: `Verified in Sheet ("${targetCategory}")`,
                  };
                } else {
                  row.googleSheets = {
                    status: 'failed',
                    message: match.error || 'Google Sheet row did not verify target category.',
                  };
                }
              }
            }
          }
        } catch (sheetErr) {
          failAllSheets(
            sheetErr instanceof Error
              ? sheetErr.message
              : 'Unable to reach Google Apps Script Web App.'
          );
        }
      }
    }

    // 3. Zoho Books item category sync via zoho_item_id & response verification
    if (updateZohoBooks && validProducts.length > 0) {
      const failAllZoho = (msg: string) => {
        for (const row of results) {
          if (row.zohoBooks.status !== 'failed') {
            row.zohoBooks = { status: 'failed', message: msg };
          }
        }
      };

      try {
        const latestStore = loadStore();
        const { token, apiBase, orgId } = await ensureValidZohoAccessToken(latestStore);

        // Resolve or create Zoho Item Category (category_id) when supported by organization
        let resolvedCategoryId = '';
        try {
          const catListRes = await zohoApiRequest<{
            item_categories?: Array<{ category_id?: string; name?: string }>;
            categories?: Array<{ category_id?: string; name?: string }>;
          }>(apiBase, `/itemcategories?organization_id=${encodeURIComponent(orgId)}`, token);
          const cats = catListRes.item_categories || catListRes.categories || [];
          const existingCat = cats.find(
            (c) => String(c.name || '').trim().toLowerCase() === targetCategory.toLowerCase()
          );
          if (existingCat?.category_id) {
            resolvedCategoryId = String(existingCat.category_id);
          } else {
            const createCatRes = await zohoApiRequest<{
              item_category?: { category_id?: string };
              category?: { category_id?: string };
            }>(apiBase, `/itemcategories?organization_id=${encodeURIComponent(orgId)}`, token, {
              method: 'POST',
              body: JSON.stringify({ name: targetCategory }),
            });
            resolvedCategoryId = String(
              createCatRes.item_category?.category_id || createCatRes.category?.category_id || ''
            );
          }
        } catch {
          // Proceed with category_name attempt and verify Zoho item response strictly below
        }

        // Lookup any missing zoho_item_id values by SKU if needed
        const needsSkuLookup = validProducts.some((p) => !p.Zoho_Item_ID);
        const zohoItemIdBySku = new Map<string, string>();
        if (needsSkuLookup) {
          let zPage = 1;
          let hasMore = true;
          while (hasMore && zPage <= 10) {
            const listRes = await zohoApiRequest<{
              items?: Array<{ item_id?: string; sku?: string }>;
              page_context?: { has_more_page?: boolean };
            }>(
              apiBase,
              `/items?organization_id=${encodeURIComponent(orgId)}&page=${zPage}&per_page=200`,
              token
            );
            for (const item of listRes.items || []) {
              const skuKey = String(item.sku || '').trim().toUpperCase();
              if (skuKey && item.item_id) {
                zohoItemIdBySku.set(skuKey, String(item.item_id));
              }
            }
            hasMore = Boolean(listRes.page_context?.has_more_page);
            zPage++;
          }
        }

        let mappedStoreUpdated = false;
        const latestProdMap = new Map<string, ProductRecord>();
        for (const lp of latestStore.PRODUCTS) {
          latestProdMap.set(lp.Product_ID, lp);
        }

        for (const row of results) {
          if (row.zohoBooks.status === 'failed') continue;
          const prodRecord = latestProdMap.get(row.productId);
          if (!prodRecord) {
            row.zohoBooks = { status: 'failed', message: 'Product missing from store.' };
            continue;
          }
          const skuKey = prodRecord.SKU.trim().toUpperCase();
          const zohoItemId =
            (prodRecord.Zoho_Item_ID || '').trim() || (skuKey ? zohoItemIdBySku.get(skuKey) || '' : '');

          if (!zohoItemId) {
            row.zohoBooks = {
              status: 'failed',
              message: 'Missing zoho_item_id (pull/sync items with Zoho Books first).',
            };
            continue;
          }

          row.zohoItemId = zohoItemId;
          if (!prodRecord.Zoho_Item_ID) {
            prodRecord.Zoho_Item_ID = zohoItemId;
            mappedStoreUpdated = true;
          }

          try {
            // Read current Zoho item first to preserve name without touching prices, GST, HSN, stock, or images
            const getRes = await zohoApiRequest<{
              item?: { item_id?: string; name?: string; category_id?: string; category_name?: string };
            }>(
              apiBase,
              `/items/${encodeURIComponent(zohoItemId)}?organization_id=${encodeURIComponent(orgId)}`,
              token
            );
            const currentName = String(getRes.item?.name || prodRecord.Product_Name).trim();

            const putPayload: Record<string, unknown> = {
              name: currentName,
              category_name: targetCategory,
            };
            if (resolvedCategoryId) {
              putPayload.category_id = resolvedCategoryId;
            }

            const putRes = await zohoApiRequest<{
              item?: { item_id?: string; category_id?: string; category_name?: string };
            }>(
              apiBase,
              `/items/${encodeURIComponent(zohoItemId)}?organization_id=${encodeURIComponent(orgId)}`,
              token,
              {
                method: 'PUT',
                body: JSON.stringify(putPayload),
              }
            );

            const verifiedCatName = String(putRes.item?.category_name || '').trim().toLowerCase();
            const verifiedCatId = String(putRes.item?.category_id || '').trim();
            const categoryMatches =
              verifiedCatName === targetCategory.toLowerCase() ||
              (Boolean(resolvedCategoryId) && verifiedCatId === resolvedCategoryId);

            if (categoryMatches) {
              row.zohoBooks = {
                status: 'success',
                message: `Verified on Zoho Item ${zohoItemId}`,
              };
            } else {
              row.zohoBooks = {
                status: 'failed',
                message:
                  'Zoho Books did not confirm category update on item response (Item Categories may be disabled in Zoho Books settings).',
              };
            }
          } catch (itemErr) {
            row.zohoBooks = {
              status: 'failed',
              message: itemErr instanceof Error ? itemErr.message : 'Zoho Books item update failed.',
            };
          }
        }

        if (mappedStoreUpdated) {
          saveStore(latestStore);
        }
      } catch (zohoErr) {
        failAllZoho(
          zohoErr instanceof Error ? zohoErr.message : 'Zoho Books authentication/connection failed.'
        );
      }
    }

    const summarize = (pick: (r: BulkItemOutcome) => ChannelOutcome) => {
      let success = 0;
      let failed = 0;
      let pending = 0;
      for (const r of results) {
        const st = pick(r).status;
        if (st === 'success') success++;
        else if (st === 'failed') failed++;
        else pending++;
      }
      return { success, failed, pending };
    };

    res.json({
      ok: true,
      targetCategory,
      totalRequested: uniqueProductIds.length,
      summary: {
        kms: summarize((r) => r.kms),
        googleSheets: summarize((r) => r.googleSheets),
        zohoBooks: summarize((r) => r.zohoBooks),
      },
      results,
    });
  });

  app.post('/api/owner/zoho/sync-sales', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    try {
      const { token, apiBase, orgId } = await ensureValidZohoAccessToken(store);
      const syncedIds = new Set(store.ZOHO?.syncedSaleIds || []);

      // Load Zoho items by SKU so invoice line items link cleanly when available
      const zohoItemsBySku = new Map<string, string>();
      const itemsRes = await zohoApiRequest<{
        items?: Array<{ item_id?: string; sku?: string }>;
      }>(apiBase, `/items?organization_id=${encodeURIComponent(orgId)}&per_page=200`, token);
      for (const item of itemsRes.items || []) {
        const sku = String(item.sku || '').trim().toUpperCase();
        if (sku && item.item_id) zohoItemsBySku.set(sku, String(item.item_id));
      }

      // Cache Zoho customer IDs by name
      const customerByName = new Map<string, string>();
      const contactsRes = await zohoApiRequest<{
        contacts?: Array<{ contact_id?: string; contact_name?: string }>;
      }>(apiBase, `/contacts?organization_id=${encodeURIComponent(orgId)}&contact_type=customer&per_page=200`, token);
      for (const c of contactsRes.contacts || []) {
        const cname = String(c.contact_name || '').trim().toLowerCase();
        if (cname && c.contact_id) customerByName.set(cname, String(c.contact_id));
      }

      let created = 0;
      let alreadySynced = 0;

      for (const sale of store.SALES) {
        if (syncedIds.has(sale.Sale_ID)) {
          alreadySynced++;
          continue;
        }
        const saleLines = store.SALE_ITEMS.filter((li) => li.Sale_ID === sale.Sale_ID);
        if (saleLines.length === 0) continue;

        const buyerName = (sale.Buyer_Name || 'Walk-in Customer').trim();
        let customerId = customerByName.get(buyerName.toLowerCase());
        if (!customerId) {
          const newContact = await zohoApiRequest<{ contact?: { contact_id?: string } }>(
            apiBase,
            `/contacts?organization_id=${encodeURIComponent(orgId)}`,
            token,
            {
              method: 'POST',
              body: JSON.stringify({
                contact_name: buyerName,
                contact_type: 'customer',
                notes: `${sale.Buyer_Type} buyer from KMS Auto Traders`,
              }),
            }
          );
          customerId = String(newContact.contact?.contact_id || '');
          if (customerId) customerByName.set(buyerName.toLowerCase(), customerId);
        }
        if (!customerId) continue;

        const lineItems = saleLines.map((li) => {
          const itemId = zohoItemsBySku.get(li.SKU.trim().toUpperCase());
          return itemId
            ? { item_id: itemId, name: li.Product_Name, rate: li.Unit_Price, quantity: li.Quantity }
            : { name: `${li.Product_Name} (${li.SKU})`, rate: li.Unit_Price, quantity: li.Quantity };
        });

        await zohoApiRequest(
          apiBase,
          `/invoices?organization_id=${encodeURIComponent(orgId)}`,
          token,
          {
            method: 'POST',
            body: JSON.stringify({
              customer_id: customerId,
              reference_number: sale.Invoice_No,
              date: sale.Date.slice(0, 10),
              line_items: lineItems,
              notes: `KMS Auto Traders · ${sale.Buyer_Type} · Payment: ${sale.Payment_Mode}`,
            }),
          }
        );
        syncedIds.add(sale.Sale_ID);
        created++;
      }

      if (store.ZOHO) {
        store.ZOHO.syncedSaleIds = Array.from(syncedIds);
        store.ZOHO.lastSyncAt = new Date().toISOString();
        saveStore(store);
      }

      res.json({ ok: true, created, alreadySynced });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to push sales invoices to Zoho Books.',
      });
    }
  });

  app.post('/api/owner/zoho/disconnect', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    delete store.ZOHO;
    store.PRODUCTS = [];
    saveStore(store);
    res.json({ ok: true });
  });

  /* ---------- SOURCE CODE & APK SETUP BUNDLE (ALLOWLISTED) ---------- */

  app.get('/api/code-bundle', requireAuth(['OWNER']), (_req, res) => {
    const files = CODE_BUNDLE_FILES.map((entry) => {
      const resolved = path.resolve(__dirname, entry.relPath);
      if (!resolved.startsWith(__dirname + path.sep) || !fs.existsSync(resolved)) {
        return { ...entry, content: '// File not found on disk' };
      }
      return {
        ...entry,
        content: fs.readFileSync(resolved, 'utf8'),
      };
    });
    res.json({ ok: true, files });
  });

  /* ---------- API 404 & JSON ERROR HANDLERS ---------- */

  app.use('/api', (_req, res) => {
    res.status(404).json({ ok: false, error: 'API endpoint not found.' });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api')) {
      const errObj = err as { status?: number; type?: string };
      const status = typeof errObj?.status === 'number' ? errObj.status : 500;
      const message =
        errObj?.type === 'entity.too.large' || status === 413
          ? 'Uploaded image is too large. Please select a smaller photo (under 8 MB).'
          : err instanceof Error
            ? err.message
            : 'Unexpected server error.';
      res.status(status).json({ ok: false, error: message });
      return;
    }
    next(err);
  });

  /* ---------- VITE DEV / STATIC PROD ---------- */

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`KMS Auto Traders server running on http://localhost:${PORT}`);
  });
}

startServer();
