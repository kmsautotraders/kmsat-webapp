import crypto from 'crypto';
import dotenv from 'dotenv';
import ExcelJS from 'exceljs';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { Readable } from 'stream';
import { fileURLToPath } from 'url';
import {
  CONFIRMED_ZOHO_USER_ID,
  ENFORCED_ZOHO_ORG_ID,
  ZohoHttpError,
  applyZohoImportPlanToStore,
  buildZohoToKmsImportPlan,
  completeZohoOAuthExchange,
  diagnoseZohoOAuthSetup,
  fetchAllZohoItemsPaginated,
  normalizeApprovedFields,
  normalizeZohoItemToSnapshot,
  pushKmsProductsToZoho,
  sanitizeZohoText,
  selectEnforcedZohoOrganization,
  validateEnforcedZohoOrganizationId,
  verifyLiveZohoConnection,
  zohoRequestWithSanitizedLog,
  type ApprovedImportFields,
  type ZohoRawItemPayload,
} from './zohoProductSync.ts';
import {
  buildMechanicPriceImportPlan,
  buildMechanicPriceReportWorkbookBuffer,
  normalizeSheetProductSnapshot,
  parseMechanicPriceWorkbook,
  verifyMechanicPriceReadback,
  type SheetProductSnapshot,
  type StoredMechanicPriceImportReport,
} from './mechanicPriceImport.ts';
import {
  resolveBatchProductsPayload,
  resolveProductIdsBatchPayload,
} from './productBatchPayload.ts';
import {
  buildProductImageFileName,
  sanitizeProductImageBaseId,
  validateProductImageDataUrl,
} from './productImageUploadHelpers.ts';
import {
  buildMrpRecoveryPlan,
  applyMrpRecovery,
  rollbackMrpRecovery,
  type MrpRecoveryPlan,
} from './mrpRecovery.ts';
import {
  isAppsScriptTimeoutError,
  paginateOwnerProducts,
  shouldFallbackToPublicAppsScriptProducts,
} from './ownerDashboardHelpers.ts';
import {
  atomicWriteJsonFile,
  preserveNewerDiskSettings,
  saveAuthoritativeSettings,
  validateAndNormalizeAppsScriptUrl,
} from './appsScriptSettings.ts';
import {
  clearPersistedAppsScriptTokens,
  extractAppsScriptTokenExpiry,
  getPersistedAppsScriptSessionStatus,
  persistAppsScriptSessionToken,
  readPersistedAppsScriptToken,
  type PersistedAppsScriptSession,
} from './appsScriptAuthStore.ts';

dotenv.config();
if (!(process.env.ZOHO_ORGANIZATION_ID || '').trim()) {
  process.env.ZOHO_ORGANIZATION_ID = ENFORCED_ZOHO_ORG_ID;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveListenPort(): number {
  const raw = String(process.env.PORT || '3000').trim();
  const parsed = Number.parseInt(raw, 10);
  if (Number.isFinite(parsed) && parsed >= 1 && parsed <= 65535) {
    return parsed;
  }
  console.warn(`[STARTUP WARNING] Invalid PORT="${raw}"; falling back to 3000.`);
  return 3000;
}

const PORT = resolveListenPort();
const DATA_DIR = path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const STORE_PATH = path.resolve(DATA_DIR, 'kms_store.json');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const cachedSheetOwnerTokens = new Map<string, { token: string; username: string; expiresAt: number }>();
const cachedSheetUserTokens = new Map<string, { token: string; expiresAt: number }>();
const rejectedEnvAppsScriptAuthKeys = new Set<string>();
const recentMechanicPriceImports = new Map<string, StoredMechanicPriceImportReport>();

function rememberMechanicPriceImportReport(report: StoredMechanicPriceImportReport): void {
  recentMechanicPriceImports.set(report.importId, report);
  while (recentMechanicPriceImports.size > 15) {
    const oldestKey = recentMechanicPriceImports.keys().next().value;
    if (!oldestKey) break;
    recentMechanicPriceImports.delete(oldestKey);
  }
}

const recentMrpRecoveryPreviews = new Map<string, { plan: MrpRecoveryPlan; createdAt: number }>();
const MRP_PREVIEW_TTL_MS = 60 * 60 * 1000;

function rememberMrpRecoveryPreview(plan: MrpRecoveryPlan): void {
  const now = Date.now();
  for (const [k, v] of recentMrpRecoveryPreviews.entries()) {
    if (now - v.createdAt > MRP_PREVIEW_TTL_MS) {
      recentMrpRecoveryPreviews.delete(k);
    }
  }
  recentMrpRecoveryPreviews.set(plan.previewId, { plan, createdAt: now });
}

function getNormalizedAppsScriptKey(rawUrl: string): string {
  const validated = validateAndNormalizeAppsScriptUrl(rawUrl);
  if (validated.ok) return validated.normalizedUrl;
  try {
    const parsed = new URL(rawUrl.trim());
    return `${parsed.origin}${parsed.pathname}`;
  } catch {
    return rawUrl.trim();
  }
}

function getSheetEncryptionSecret(): string {
  return (process.env.SESSION_SECRET || '').trim();
}

function cacheAppsScriptToken(
  rawUrl: string,
  username: string,
  role: string,
  token: string
): void {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  const cleanToken = String(token || '').trim();
  const cleanUser = String(username || '').trim().toLowerCase();
  const cleanRole = String(role || '').trim().toUpperCase() === 'MECHANIC' ? 'MECHANIC' : 'OWNER';
  if (!urlKey || !cleanToken) return;
  const expiresAt = extractAppsScriptTokenExpiry(cleanToken);

  if (cleanRole === 'OWNER') {
    cachedSheetOwnerTokens.set(urlKey, {
      token: cleanToken,
      username: cleanUser || 'owner',
      expiresAt,
    });
  }
  if (cleanUser) {
    cachedSheetUserTokens.set(`${urlKey}|${cleanRole}|${cleanUser}`, {
      token: cleanToken,
      expiresAt,
    });
  }

  try {
    persistAppsScriptSessionToken({
      storePath: STORE_PATH,
      loadLatestStore: loadStore,
      rawUrl: urlKey,
      username: cleanUser || (cleanRole === 'OWNER' ? 'owner' : 'mechanic'),
      role: cleanRole,
      token: cleanToken,
      encryptionSecret: getSheetEncryptionSecret(),
    });
  } catch (err) {
    console.warn('[APPS_SCRIPT_AUTH] Unable to persist session token to disk:', err instanceof Error ? err.message : err);
  }
}

function getCachedAppsScriptToken(
  rawUrl: string,
  role: 'OWNER' | 'MECHANIC',
  username?: string,
  opts?: { allowOwnerFallback?: boolean }
): string {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  if (!urlKey) return '';
  const now = Date.now();
  const cleanUser = String(username || '').trim().toLowerCase();
  const allowOwnerFallback = Boolean(opts?.allowOwnerFallback);

  if (role === 'MECHANIC') {
    if (cleanUser) {
      const userKey = `${urlKey}|MECHANIC|${cleanUser}`;
      const memMech = cachedSheetUserTokens.get(userKey);
      if (memMech && memMech.expiresAt > now) {
        return memMech.token;
      }
      if (memMech) cachedSheetUserTokens.delete(userKey);
    }
    try {
      const persistedMech = readPersistedAppsScriptToken({
        store: loadStore(),
        rawUrl: urlKey,
        role: 'MECHANIC',
        username: cleanUser || undefined,
        encryptionSecret: getSheetEncryptionSecret(),
        allowOwnerFallback,
        now,
      });
      if (persistedMech?.token) {
        if (persistedMech.role === 'OWNER') {
          cachedSheetOwnerTokens.set(urlKey, {
            token: persistedMech.token,
            username: persistedMech.username,
            expiresAt: persistedMech.expiresAt,
          });
        } else if (persistedMech.username) {
          cachedSheetUserTokens.set(`${urlKey}|MECHANIC|${persistedMech.username}`, {
            token: persistedMech.token,
            expiresAt: persistedMech.expiresAt,
          });
        }
        return persistedMech.token;
      }
    } catch {
      // Fall through to RAM owner fallback if explicitly allowed
    }
    if (allowOwnerFallback) {
      const ownerMem = cachedSheetOwnerTokens.get(urlKey);
      if (ownerMem && ownerMem.expiresAt > now) {
        return ownerMem.token;
      }
      if (ownerMem) cachedSheetOwnerTokens.delete(urlKey);
    }
    return '';
  }

  // OWNER lookup: check RAM cache first, then persisted encrypted session on disk
  const ownerEntry = cachedSheetOwnerTokens.get(urlKey);
  if (ownerEntry && ownerEntry.expiresAt > now) {
    return ownerEntry.token;
  }
  if (ownerEntry) cachedSheetOwnerTokens.delete(urlKey);

  if (cleanUser) {
    const userKey = `${urlKey}|OWNER|${cleanUser}`;
    const entry = cachedSheetUserTokens.get(userKey);
    if (entry && entry.expiresAt > now) {
      return entry.token;
    }
    if (entry) cachedSheetUserTokens.delete(userKey);
  }

  try {
    const persistedOwner = readPersistedAppsScriptToken({
      store: loadStore(),
      rawUrl: urlKey,
      role: 'OWNER',
      username: cleanUser || undefined,
      encryptionSecret: getSheetEncryptionSecret(),
      now,
    });
    if (persistedOwner?.token) {
      cachedSheetOwnerTokens.set(urlKey, {
        token: persistedOwner.token,
        username: persistedOwner.username,
        expiresAt: persistedOwner.expiresAt,
      });
      if (persistedOwner.username) {
        cachedSheetUserTokens.set(`${urlKey}|OWNER|${persistedOwner.username}`, {
          token: persistedOwner.token,
          expiresAt: persistedOwner.expiresAt,
        });
      }
      return persistedOwner.token;
    }
  } catch {
    // Ignore store read fallback failures
  }
  return '';
}

function invalidateCachedAppsScriptToken(
  rawUrl: string,
  username?: string,
  role?: 'OWNER' | 'MECHANIC'
): void {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  const cleanUser = String(username || '').trim().toLowerCase();
  if (!role || role === 'OWNER') {
    cachedSheetOwnerTokens.delete(urlKey);
    if (cleanUser) {
      cachedSheetUserTokens.delete(`${urlKey}|OWNER|${cleanUser}`);
    }
  }
  if (!role || role === 'MECHANIC') {
    if (cleanUser) {
      cachedSheetUserTokens.delete(`${urlKey}|MECHANIC|${cleanUser}`);
    } else {
      for (const key of cachedSheetUserTokens.keys()) {
        if (key.startsWith(`${urlKey}|MECHANIC|`)) {
          cachedSheetUserTokens.delete(key);
        }
      }
    }
  }
  try {
    clearPersistedAppsScriptTokens({
      storePath: STORE_PATH,
      loadLatestStore: loadStore,
      rawUrl: urlKey,
      role,
      username: cleanUser || undefined,
    });
  } catch {
    // Non-fatal
  }
}

const OWNER_SHEETS_SYNC_TTL_MS = 30 * 1000;
interface OwnerSheetsSyncMeta {
  syncedAt: number;
  ownerAuthLoaded: boolean;
  source: 'google_sheets_owner' | 'google_sheets';
  pricingNotice?: string;
}
const lastOwnerSheetsSync = new Map<string, OwnerSheetsSyncMeta>();
const inflightOwnerProductsSync = new Map<
  string,
  Promise<{
    products: ProductRecord[];
    ownerAuthLoaded: boolean;
    source: 'google_sheets_owner' | 'google_sheets';
    pricingNotice?: string;
  }>
>();

function invalidateOwnerProductsSyncCache(rawUrl?: string): void {
  if (rawUrl) {
    const key = getNormalizedAppsScriptKey(rawUrl);
    lastOwnerSheetsSync.delete(key);
    inflightOwnerProductsSync.delete(key);
  } else {
    lastOwnerSheetsSync.clear();
    inflightOwnerProductsSync.clear();
  }
}

function invalidateAllAppsScriptCachesForUrlChange(oldUrl?: string): void {
  if (oldUrl) {
    invalidateCachedAppsScriptToken(oldUrl);
    invalidateOwnerProductsSyncCache(oldUrl);
  } else {
    cachedSheetOwnerTokens.clear();
    cachedSheetUserTokens.clear();
    invalidateOwnerProductsSyncCache();
  }
}

class AppsScriptAuthRequiredError extends Error {
  readonly sheetsAuthRequired = true;
  constructor(message: string) {
    super(message);
    this.name = 'AppsScriptAuthRequiredError';
  }
}
const RAW_SESSION_SECRET = (process.env.SESSION_SECRET || '').trim();
const SESSION_SECRET =
  RAW_SESSION_SECRET ||
  (() => {
    console.warn(
      IS_PRODUCTION
        ? '[SECURITY WARNING] SESSION_SECRET is not set in production; using an ephemeral process-memory secret (sessions reset on container restart/scale). Configure SESSION_SECRET in Cloud Run environment Secrets.'
        : '[SECURITY WARNING] SESSION_SECRET is not set in development; using an ephemeral process-memory secret (sessions reset on server restart).'
    );
    return crypto.randomBytes(32).toString('hex');
  })();

interface ProductRecord {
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
  updatedAt?: string;
  settingsVersion?: number;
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
  REVOKED_TOKENS?: Array<{ jti: string; exp: number }>;
  APPS_SCRIPT_SESSIONS?: PersistedAppsScriptSession[];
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

const SESSION_COOKIE_NAME = 'kms_session';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7;
const SESSION_MAX_AGE_SEC = 60 * 60 * 24 * 7;

// In-memory cache of revoked token jti values (synced with store.REVOKED_TOKENS on disk)
const revokedTokens = new Map<string, number>();

function persistRevokedJti(jti: string, exp: number): void {
  try {
    if (!fs.existsSync(STORE_PATH)) return;
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as StoreData;
    const now = Date.now();
    const list = Array.isArray(parsed.REVOKED_TOKENS)
      ? parsed.REVOKED_TOKENS.filter((r) => r && typeof r.jti === 'string' && Number(r.exp) > now)
      : [];
    if (!list.some((r) => r.jti === jti)) {
      list.push({ jti, exp });
    }
    parsed.REVOKED_TOKENS = list.slice(-500);
    fs.writeFileSync(STORE_PATH, JSON.stringify(parsed, null, 2), 'utf8');
  } catch {
    // Keep in-memory revocation even if disk write fails
  }
}

function revokeToken(token: string, exp?: number): void {
  const now = Date.now();
  for (const [k, v] of revokedTokens.entries()) {
    if (v <= now) revokedTokens.delete(k);
  }
  if (!token) return;
  const payload = verifyToken(token);
  if (!payload?.jti) return;
  const resolvedExp = exp && exp > now ? exp : payload.exp;
  revokedTokens.set(payload.jti, resolvedExp);
  persistRevokedJti(payload.jti, resolvedExp);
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

function computeCsrfToken(jti: string): string {
  return crypto.createHmac('sha256', SESSION_SECRET).update(`csrf:${jti}`).digest('base64url');
}

function parseCookies(req: Request): Record<string, string> {
  const header = String(req.headers.cookie || '');
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const eqIdx = part.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = part.slice(0, eqIdx).trim();
    const rawVal = part.slice(eqIdx + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(rawVal);
    } catch {
      out[key] = rawVal;
    }
  }
  return out;
}

function isSecureRequest(req: Request): boolean {
  const xfProto = String(req.get('x-forwarded-proto') || '').split(',')[0].trim().toLowerCase();
  if (xfProto === 'https') return true;
  if (xfProto === 'http') return false;
  return Boolean(req.secure);
}

function setSessionCookie(req: Request, res: Response, token: string): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    `Max-Age=${SESSION_MAX_AGE_SEC}`,
    'HttpOnly',
    ...(secure ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function clearSessionCookie(req: Request, res: Response): void {
  const secure = isSecureRequest(req);
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'Max-Age=0',
    'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    'HttpOnly',
    ...(secure ? ['Secure', 'SameSite=None', 'Partitioned'] : ['SameSite=Lax']),
  ];
  res.setHeader('Set-Cookie', parts.join('; '));
}

function extractRequestAuth(req: Request): { token: string; source: 'bearer' | 'cookie' | 'none' } {
  const authHeader = String(req.headers.authorization || '');
  if (authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && bearer !== 'undefined' && bearer !== 'null') {
      return { token: bearer, source: 'bearer' };
    }
  }
  const cookies = parseCookies(req);
  const cookieToken = String(cookies[SESSION_COOKIE_NAME] || '').trim();
  if (cookieToken) {
    return { token: cookieToken, source: 'cookie' };
  }
  return { token: '', source: 'none' };
}

function isAllowedCookieOrigin(req: Request): boolean {
  const rawOrigin = String(req.get('origin') || '').trim();
  const rawReferer = String(req.get('referer') || '').trim();
  const candidate = rawOrigin || rawReferer;
  if (!candidate) return true;
  try {
    const candidateHost = new URL(candidate).host.toLowerCase();
    const requestHosts = new Set<string>();
    const xfHost = String(req.get('x-forwarded-host') || '').split(',')[0].trim().toLowerCase();
    const host = String(req.get('host') || '').split(',')[0].trim().toLowerCase();
    if (xfHost) requestHosts.add(xfHost);
    if (host) requestHosts.add(host);
    const appUrlRaw = (process.env.APP_URL || '').trim();
    if (appUrlRaw && appUrlRaw !== 'MY_APP_URL') {
      try {
        requestHosts.add(new URL(appUrlRaw).host.toLowerCase());
      } catch {
        // Ignore malformed APP_URL
      }
    }
    return requestHosts.has(candidateHost);
  } catch {
    return false;
  }
}

function verifyCookieRequestCsrf(req: Request, res: Response, payload: SessionPayload): boolean {
  const method = req.method.toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') {
    return true;
  }
  if (!isAllowedCookieOrigin(req)) {
    res.status(403).json({ ok: false, error: 'Cross-origin request blocked by CSRF protection.' });
    return false;
  }
  const providedCsrf = String(req.get('x-csrf-token') || '').trim();
  const expectedCsrf = computeCsrfToken(payload.jti);
  if (!providedCsrf || !timingSafeSecretMatch(providedCsrf, expectedCsrf)) {
    res.status(403).json({ ok: false, error: 'Invalid or missing CSRF token. Please refresh and try again.' });
    return false;
  }
  return true;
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
      settingsVersion: 1,
    },
    REVOKED_TOKENS: [],
    APPS_SCRIPT_SESSIONS: [],
  };
}

function sanitizeImageUrl(rawUrl: unknown, _productName = '', _category = '', _sku = ''): string {
  const u = String(rawUrl || '').trim();
  if (!u) return '';
  if (/^https?:\/\/drive\.google\.com\//i.test(u)) {
    const fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch && fileMatch[1]) {
      return `https://drive.google.com/thumbnail?id=${fileMatch[1]}&sz=w800`;
    }
    const idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch && idMatch[1] && !/\/thumbnail/i.test(u)) {
      return `https://drive.google.com/thumbnail?id=${idMatch[1]}&sz=w800`;
    }
  }
  if (
    u.startsWith('https://') ||
    u.startsWith('http://') ||
    u.startsWith('/uploads/') ||
    u.startsWith('/src/assets/images/') ||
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

interface ZohoOAuthDiag {
  errorCode: string;
  message: string;
  region: ZohoRegion;
  accountsBase: string;
  apiBase: string;
  checkedRegions: ZohoRegion[];
  tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none';
  availableOrganizations?: ZohoOrganization[];
  at: string;
}

let lastZohoOAuthDiag: ZohoOAuthDiag | null = null;

function buildZohoDiagnosticHint(errorCode: string, region: ZohoRegion, accountsBase: string): string {
  const code = errorCode.toLowerCase();
  if (code === 'invalid_code') {
    return (
      `Zoho (${accountsBase}) rejected the refresh token with "invalid_code". ` +
      'This happens when ZOHO_REFRESH_TOKEN is an expired 1-time authorization grant code instead of a permanent refresh token, ' +
      `belongs to a different Client ID/Secret, was revoked, or was issued in another Zoho data center (current: ${region}). ` +
      'Click "Reconnect Zoho Books" below to generate a fresh OAuth token.'
    );
  }
  if (code === 'invalid_client') {
    return `Zoho (${accountsBase}/oauth/v2/token) returned "invalid_client". Verify ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in Cloud Run Secrets match an active ${region} Zoho API Console client (and remove any malformed duplicate Secret keys).`;
  }
  if (code === 'invalid_grant' || code === 'access_denied') {
    return `Zoho (${accountsBase}) returned "${errorCode}". Reconnect Zoho Books in Owner Settings to authorize offline access again.`;
  }
  return `Zoho OAuth error (${errorCode}) from ${accountsBase}. Reconnect Zoho Books in Owner Settings or verify server Zoho Secrets.`;
}

function inspectZohoConfig(store: StoreData) {
  const envClientId = (process.env.ZOHO_CLIENT_ID || '').trim();
  const envClientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
  const envRefreshToken = (process.env.ZOHO_REFRESH_TOKEN || '').trim();
  const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
  const rawEnvRegion = (process.env.ZOHO_REGION || '').trim();
  const effectiveRegion = parseZohoRegion(store.ZOHO?.region || rawEnvRegion || 'in');
  const regionCfg = ZOHO_REGIONS[effectiveRegion];
  const hasStoreRefresh = Boolean(store.ZOHO?.refreshToken);
  const storeOrgId = (store.ZOHO?.organizationId || '').trim();
  const storeOrgMismatch = Boolean(storeOrgId && storeOrgId !== ENFORCED_ZOHO_ORG_ID);
  const envOrgMismatch = Boolean(envOrgId && envOrgId !== ENFORCED_ZOHO_ORG_ID);
  const organizationMismatch = storeOrgMismatch || envOrgMismatch;
  const tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none' = hasStoreRefresh
    ? 'owner_oauth_store'
    : envRefreshToken
      ? 'env_refresh_token'
      : 'none';
  const activeRefreshLooksValidFormat = hasStoreRefresh
    ? store.ZOHO!.refreshToken.startsWith('1000.') && store.ZOHO!.refreshToken.split('.').length >= 3
    : envRefreshToken
      ? envRefreshToken.startsWith('1000.') && envRefreshToken.split('.').length >= 3
      : false;
  const oauthDiagnostics = diagnoseZohoOAuthSetup({
    env: process.env,
    accountsBase: regionCfg.accountsBase,
    hasDotEnvFile: fs.existsSync(path.resolve(__dirname, '.env')),
    storedRefreshToken: store.ZOHO?.refreshToken,
  });

  return {
    hasClientId: Boolean(envClientId),
    hasClientSecret: Boolean(envClientSecret),
    hasEnvRefreshToken: Boolean(envRefreshToken),
    hasStoreRefreshToken: hasStoreRefresh,
    envRegionExplicit: Boolean(rawEnvRegion),
    envRegion: parseZohoRegion(rawEnvRegion || 'in'),
    effectiveRegion,
    accountsBase: regionCfg.accountsBase,
    apiBase: regionCfg.apiBase,
    tokenSource,
    refreshTokenFormatOk: activeRefreshLooksValidFormat,
    enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
    confirmedUserId: CONFIRMED_ZOHO_USER_ID,
    configuredOrganizationId: storeOrgId,
    envOrganizationId: envOrgId,
    organizationMismatch,
    needsReconnect: Boolean(lastZohoOAuthDiag) || organizationMismatch,
    lastOAuthError: lastZohoOAuthDiag,
    oauthDiagnostics,
  };
}

async function exchangeZohoRefreshToken(opts: {
  region: ZohoRegion;
  refreshToken: string;
  clientId: string;
  clientSecret: string;
}): Promise<{ ok: true; accessToken: string; expiresIn: number } | { ok: false; errorCode: string; message: string }> {
  const regionCfg = ZOHO_REGIONS[opts.region];
  const params = new URLSearchParams({
    refresh_token: opts.refreshToken,
    client_id: opts.clientId,
    client_secret: opts.clientSecret,
    grant_type: 'refresh_token',
  });
  const tokenRes = await fetch(`${regionCfg.accountsBase}/oauth/v2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: params.toString(),
  });
  let tokenData: { access_token?: string; expires_in?: number; error?: string } = {};
  try {
    tokenData = (await tokenRes.json()) as { access_token?: string; expires_in?: number; error?: string };
  } catch {
    return {
      ok: false,
      errorCode: `http_${tokenRes.status}`,
      message: `Unexpected non-JSON response (${tokenRes.status}) from ${regionCfg.accountsBase}`,
    };
  }
  if (!tokenRes.ok || !tokenData.access_token) {
    const errCode = String(tokenData.error || `http_${tokenRes.status}`).trim();
    return {
      ok: false,
      errorCode: errCode,
      message: buildZohoDiagnosticHint(errCode, opts.region, regionCfg.accountsBase),
    };
  }
  return {
    ok: true,
    accessToken: tokenData.access_token,
    expiresIn: Number(tokenData.expires_in || 3600),
  };
}

async function ensureValidZohoAccessToken(
  store: StoreData,
  forceRefresh = false
): Promise<{ token: string; apiBase: string; orgId: string }> {
  const envClientId = (process.env.ZOHO_CLIENT_ID || '').trim();
  const envClientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
  const envRefreshToken = (process.env.ZOHO_REFRESH_TOKEN || '').trim();
  const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
  const rawEnvRegion = (process.env.ZOHO_REGION || '').trim();
  const envRegion = parseZohoRegion(rawEnvRegion || store.ZOHO?.region || 'in');

  if (envOrgId && envOrgId !== ENFORCED_ZOHO_ORG_ID) {
    const cfg = ZOHO_REGIONS[envRegion];
    const msg = `Zoho Organization ID mismatch in server configuration: ZOHO_ORGANIZATION_ID is "${envOrgId}", expected ${ENFORCED_ZOHO_ORG_ID}. Update server configuration before syncing.`;
    lastZohoOAuthDiag = {
      errorCode: 'org_id_mismatch',
      message: msg,
      region: envRegion,
      accountsBase: cfg.accountsBase,
      apiBase: cfg.apiBase,
      checkedRegions: [],
      tokenSource: envRefreshToken ? 'env_refresh_token' : 'none',
      at: new Date().toISOString(),
    };
    throw new Error(msg);
  }

  const bootstrapFromEnvRefresh = async (preferredRegion: ZohoRegion) => {
    if (!envClientId || !envClientSecret) {
      throw new Error('Zoho Books configuration incomplete: ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET are required.');
    }

    const regionsToCheck: ZohoRegion[] = rawEnvRegion
      ? [preferredRegion]
      : [preferredRegion, ...((Object.keys(ZOHO_REGIONS) as ZohoRegion[]).filter((r) => r !== preferredRegion))];

    let matchedRegion: ZohoRegion | null = null;
    let matchedToken: { accessToken: string; expiresIn: number } | null = null;
    let firstFailure: { errorCode: string; message: string; region: ZohoRegion } | null = null;
    const checkedRegions: ZohoRegion[] = [];

    for (const candidateRegion of regionsToCheck) {
      checkedRegions.push(candidateRegion);
      const attempt = await exchangeZohoRefreshToken({
        region: candidateRegion,
        refreshToken: envRefreshToken,
        clientId: envClientId,
        clientSecret: envClientSecret,
      });
      if (attempt.ok) {
        matchedRegion = candidateRegion;
        matchedToken = { accessToken: attempt.accessToken, expiresIn: attempt.expiresIn };
        break;
      }
      if (!firstFailure) {
        firstFailure = { errorCode: attempt.errorCode, message: attempt.message, region: candidateRegion };
      }
      if (attempt.errorCode.toLowerCase() !== 'invalid_code') {
        break;
      }
    }

    if (!matchedRegion || !matchedToken) {
      const failRegion = firstFailure?.region || preferredRegion;
      const failCfg = ZOHO_REGIONS[failRegion];
      const errCode = firstFailure?.errorCode || 'oauth_failed';
      const hint = firstFailure?.message || buildZohoDiagnosticHint(errCode, failRegion, failCfg.accountsBase);
      lastZohoOAuthDiag = {
        errorCode: errCode,
        message: hint,
        region: failRegion,
        accountsBase: failCfg.accountsBase,
        apiBase: failCfg.apiBase,
        checkedRegions,
        tokenSource: 'env_refresh_token',
        at: new Date().toISOString(),
      };
      throw new Error(errCode);
    }

    const regionCfg = ZOHO_REGIONS[matchedRegion];
    const orgResp = await zohoApiRequest<{
      organizations?: Array<{
        organization_id?: string;
        name?: string;
        currency_code?: string;
        is_default_org?: boolean;
      }>;
    }>(regionCfg.apiBase, '/organizations', matchedToken.accessToken);

    const organizations: ZohoOrganization[] = (orgResp.organizations || [])
      .map((org) => ({
        organizationId: String(org.organization_id || '').trim(),
        name: String(org.name || 'Zoho Books Organization'),
        currencyCode: String(org.currency_code || 'INR'),
        isDefault: Boolean(org.is_default_org),
      }))
      .filter((o) => Boolean(o.organizationId));

    const orgSelect = selectEnforcedZohoOrganization(organizations);
    if (!orgSelect.ok) {
      lastZohoOAuthDiag = {
        errorCode: 'org_id_mismatch',
        message: orgSelect.error,
        region: matchedRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        checkedRegions,
        tokenSource: 'env_refresh_token',
        availableOrganizations: organizations,
        at: new Date().toISOString(),
      };
      throw new Error(orgSelect.error);
    }

    const chosen = orgSelect.organization;
    store.ZOHO = {
      region: matchedRegion,
      accessToken: matchedToken.accessToken,
      refreshToken: envRefreshToken,
      expiresAt: Date.now() + matchedToken.expiresIn * 1000,
      organizationId: chosen.organizationId,
      organizationName: chosen.name || 'Zoho Books Organization',
      organizations,
      connectedAt: new Date().toISOString(),
      lastSyncAt: store.ZOHO?.lastSyncAt || '',
      syncedSaleIds: store.ZOHO?.syncedSaleIds || [],
    };
    lastZohoOAuthDiag = null;
    saveStore(store);

    return {
      token: store.ZOHO.accessToken,
      apiBase: regionCfg.apiBase,
      orgId: store.ZOHO.organizationId,
    };
  };

  // Auto-bootstrap Zoho connection from server environment variables when available
  if ((!store.ZOHO || (!store.ZOHO.accessToken && !store.ZOHO.refreshToken)) && envRefreshToken) {
    return bootstrapFromEnvRefresh(envRegion);
  }

  if (!store.ZOHO || (!store.ZOHO.accessToken && !store.ZOHO.refreshToken)) {
    lastZohoOAuthDiag = {
      errorCode: 'not_connected',
      message: 'Zoho Books API is not connected. Connect Zoho Books in Owner Settings.',
      region: envRegion,
      accountsBase: ZOHO_REGIONS[envRegion].accountsBase,
      apiBase: ZOHO_REGIONS[envRegion].apiBase,
      checkedRegions: [],
      tokenSource: 'none',
      at: new Date().toISOString(),
    };
    throw new Error('Zoho Books API is not connected. Please connect Zoho Books in Owner Settings.');
  }

  const activeRegion = parseZohoRegion(store.ZOHO.region);
  const regionCfg = ZOHO_REGIONS[activeRegion];
  const storedOrgCheck = validateEnforcedZohoOrganizationId(store.ZOHO.organizationId, 'stored connection');
  if (!storedOrgCheck.ok) {
    lastZohoOAuthDiag = {
      errorCode: 'org_id_mismatch',
      message: storedOrgCheck.error,
      region: activeRegion,
      accountsBase: regionCfg.accountsBase,
      apiBase: regionCfg.apiBase,
      checkedRegions: [activeRegion],
      tokenSource: store.ZOHO.refreshToken ? 'owner_oauth_store' : 'env_refresh_token',
      at: new Date().toISOString(),
    };
    throw new Error(storedOrgCheck.error);
  }

  if (!forceRefresh && Date.now() < store.ZOHO.expiresAt - 60_000 && store.ZOHO.accessToken) {
    lastZohoOAuthDiag = null;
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

  const refreshAttempt = await exchangeZohoRefreshToken({
    region: activeRegion,
    refreshToken: refreshTokenToUse,
    clientId: envClientId,
    clientSecret: envClientSecret,
  });

  if (!refreshAttempt.ok) {
    if (envRefreshToken && envRefreshToken !== refreshTokenToUse) {
      return bootstrapFromEnvRefresh(envRegion);
    }
    lastZohoOAuthDiag = {
      errorCode: refreshAttempt.errorCode,
      message: refreshAttempt.message,
      region: activeRegion,
      accountsBase: regionCfg.accountsBase,
      apiBase: regionCfg.apiBase,
      checkedRegions: [activeRegion],
      tokenSource: store.ZOHO.refreshToken ? 'owner_oauth_store' : 'env_refresh_token',
      at: new Date().toISOString(),
    };
    throw new Error(refreshAttempt.errorCode);
  }

  store.ZOHO.accessToken = refreshAttempt.accessToken;
  store.ZOHO.expiresAt = Date.now() + refreshAttempt.expiresIn * 1000;
  lastZohoOAuthDiag = null;
  saveStore(store);

  return {
    token: store.ZOHO.accessToken,
    apiBase: regionCfg.apiBase,
    orgId: store.ZOHO.organizationId,
  };
}

const ZohoApiHttpError = ZohoHttpError;

async function zohoApiRequest<T = Record<string, unknown>>(
  apiBase: string,
  pathWithQuery: string,
  token: string,
  init?: RequestInit
): Promise<T> {
  return zohoRequestWithSanitizedLog<T>(apiBase, pathWithQuery, token, init);
}

interface ZohoRawItem {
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
    const existingByZohoId = new Map<string, ProductRecord>();
    const existingBySku = new Map<string, ProductRecord>();
    for (const p of store.PRODUCTS) {
      if (p.Zoho_Item_ID) existingByZohoId.set(p.Zoho_Item_ID.trim(), p);
      if (p.SKU) existingBySku.set(p.SKU.trim().toUpperCase(), p);
    }

    const { items: rawItems } = await fetchAllZohoItemsPaginated((forceRefresh) =>
      ensureValidZohoAccessToken(store, Boolean(forceRefresh))
    );

    // Non-destructive read-only merge: never wipe or overwrite KMS store.PRODUCTS on GET
    const zohoProducts: ProductRecord[] = [];
    for (const item of rawItems) {
      const zohoItemId = String(item.item_id || '').trim();
      const name = String(item.name || '').trim();
      if (!zohoItemId || !name) continue;

      const candidateSku = String(item.sku || `ZOHO-${zohoItemId}`).trim().toUpperCase();
      const existing = existingByZohoId.get(zohoItemId) || existingBySku.get(candidateSku);
      const snap = normalizeZohoItemToSnapshot(item, existing);

      zohoProducts.push({
        Product_ID: existing?.Product_ID || zohoItemId,
        Product_Name: snap.productName,
        SKU: snap.sku,
        Category: snap.category,
        ...(snap.brand ? { Brand: snap.brand } : {}),
        MRP: snap.mrp,
        Retail_Price: existing ? existing.Retail_Price : snap.retailPrice,
        Mechanic_Price: existing ? existing.Mechanic_Price : snap.mechanicPrice,
        Purchase_Price: existing ? existing.Purchase_Price : snap.purchasePrice,
        Current_Stock: existing ? existing.Current_Stock : snap.currentStock,
        Minimum_Stock: existing ? existing.Minimum_Stock : snap.minimumStock,
        Status: snap.status,
        Image_URL: existing?.Image_URL || snap.imageUrl,
        Zoho_Item_ID: snap.zohoItemId,
      });
    }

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
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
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
  const now = Date.now();
  if (!Array.isArray(parsed.REVOKED_TOKENS)) {
    migrated = true;
    parsed.REVOKED_TOKENS = [];
  } else {
    const validRevoked = parsed.REVOKED_TOKENS.filter(
      (r) => r && typeof r.jti === 'string' && Number(r.exp) > now
    );
    if (validRevoked.length !== parsed.REVOKED_TOKENS.length) {
      migrated = true;
      parsed.REVOKED_TOKENS = validRevoked;
    }
    for (const r of validRevoked) {
      revokedTokens.set(r.jti, r.exp);
    }
  }
  if (parsed.ZOHO && String(parsed.ZOHO.organizationId || '').trim() !== ENFORCED_ZOHO_ORG_ID) {
    const matched = selectEnforcedZohoOrganization(
      Array.isArray(parsed.ZOHO.organizations) ? parsed.ZOHO.organizations : []
    );
    migrated = true;
    if (matched.ok) {
      parsed.ZOHO.organizationId = matched.organization.organizationId;
      parsed.ZOHO.organizationName = matched.organization.name || parsed.ZOHO.organizationName || 'KMS AUTO TRADERS';
    } else {
      parsed.ZOHO.organizationId = '';
    }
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
  let merged = data;
  try {
    if (fs.existsSync(STORE_PATH)) {
      const diskParsed = JSON.parse(fs.readFileSync(STORE_PATH, 'utf8')) as Partial<StoreData>;
      if (Array.isArray(diskParsed.APPS_SCRIPT_SESSIONS)) {
        merged = {
          ...data,
          APPS_SCRIPT_SESSIONS: diskParsed.APPS_SCRIPT_SESSIONS,
        };
      }
    }
  } catch {
    // Preserve caller payload if disk read fails
  }
  const protectedData = preserveNewerDiskSettings(STORE_PATH, merged);
  atomicWriteJsonFile(STORE_PATH, protectedData);
}

function computeAvailability(currentStock: number, minimumStock: number, status: string): string {
  if (status === 'INACTIVE') return 'Unavailable';
  if (currentStock <= 0) return 'Out of Stock';
  if (currentStock <= minimumStock) return 'Low Stock';
  return 'In Stock';
}

function validateActiveSessionUser(payload: SessionPayload): { ok: true } | { ok: false; status: number; error: string } {
  if (payload.userId === 'USR-ENV-OWNER') {
    const envPasscodeSet = Boolean(process.env.OWNER_PASSCODE && process.env.OWNER_PASSCODE.trim().length > 0);
    const envOwnerUsername = (process.env.OWNER_USERNAME || '').trim().toLowerCase();
    const usernameAllowed = !envOwnerUsername || payload.username.toLowerCase() === envOwnerUsername;
    if (!envPasscodeSet || payload.role !== 'OWNER' || !usernameAllowed) {
      return { ok: false, status: 401, error: 'Owner session is invalid or expired. Please sign in again.' };
    }
    return { ok: true };
  }
  const store = loadStore();
  const activeUser = store.USERS.find((u) => u.User_ID === payload.userId && u.Active);
  if (!activeUser) {
    return { ok: false, status: 401, error: 'Account is inactive or no longer exists. Please sign in again.' };
  }
  if (activeUser.Role !== payload.role) {
    return { ok: false, status: 403, error: 'Access denied for this role.' };
  }
  return { ok: true };
}

function requireAuth(allowedRoles: Array<'OWNER' | 'MECHANIC' | 'CUSTOMER'>) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const { token, source: authSource } = extractRequestAuth(req);
    const payload = verifyToken(token);
    if (!payload) {
      res.status(401).json({ ok: false, error: 'Authentication required. Please sign in.' });
      return;
    }
    if (authSource === 'cookie' && !verifyCookieRequestCsrf(req, res, payload)) {
      return;
    }
    if (!allowedRoles.includes(payload.role)) {
      res.status(403).json({ ok: false, error: 'Access denied for this role.' });
      return;
    }
    const statusCheck = validateActiveSessionUser(payload);
    if (!statusCheck.ok) {
      res.status(statusCheck.status).json({ ok: false, error: statusCheck.error });
      return;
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
  { id: 'product-image-helper', label: 'ProductImageHelper.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ProductImageHelper.kt', lang: 'kotlin' },
  { id: 'models', label: 'Models.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/Models.kt', lang: 'kotlin' },
  { id: 'theme', label: 'Theme.kt', relPath: 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/theme/Theme.kt', lang: 'kotlin' },
  { id: 'gradle-app', label: 'app/build.gradle.kts', relPath: 'android-kotlin/app/build.gradle.kts', lang: 'kotlin' },
  { id: 'manifest', label: 'AndroidManifest.xml', relPath: 'android-kotlin/app/src/main/AndroidManifest.xml', lang: 'xml' },
  { id: 'file-paths', label: 'res/xml/file_paths.xml', relPath: 'android-kotlin/app/src/main/res/xml/file_paths.xml', lang: 'xml' },
];

let serverStarted = false;

async function startServer() {
  if (serverStarted) {
    console.warn('[STARTUP WARNING] startServer() called more than once; ignoring duplicate call.');
    return;
  }
  serverStarted = true;

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '12mb' }));

  app.get('/healthz', (_req, res) => {
    res.status(200).json({ ok: true, status: 'ready' });
  });
  app.get('/api/health', (_req, res) => {
    res.status(200).json({ ok: true, status: 'ready' });
  });

  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
  if (!fs.existsSync(BACKUPS_DIR)) {
    fs.mkdirSync(BACKUPS_DIR, { recursive: true });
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

    // Session fixation protection: revoke any pre-existing session cookie before issuing a new session
    const priorAuth = extractRequestAuth(req);
    if (priorAuth.token) {
      revokeToken(priorAuth.token);
    }

    const payload: SessionPayload = {
      jti: crypto.randomUUID(),
      userId: user.User_ID,
      username: user.Username,
      fullName: user.Full_Name,
      role: 'OWNER',
      exp: Date.now() + SESSION_TTL_MS,
    };
    const newToken = signToken(payload);
    setSessionCookie(req, res, newToken);
    res.json({
      ok: true,
      token: newToken,
      csrfToken: computeCsrfToken(payload.jti),
      user: { userId: user.User_ID, username: user.Username, fullName: user.Full_Name, role: 'OWNER' },
    });
  });

  app.post('/api/auth/login', async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin login request blocked.' });
      return;
    }

    const username = String(req.body?.username || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const expectedRole = String(req.body?.expectedRole || '').trim().toUpperCase();

    if (!username || !password) {
      res.status(400).json({ ok: false, error: 'Username and password are required.' });
      return;
    }

    const store = loadStore();
    const issueLoginResponse = (payload: SessionPayload, userOut: Record<string, unknown>) => {
      // Session fixation protection: rotate & revoke any pre-login session cookie
      const priorAuth = extractRequestAuth(req);
      if (priorAuth.token) {
        revokeToken(priorAuth.token);
      }
      const newToken = signToken(payload);
      setSessionCookie(req, res, newToken);
      res.json({
        ok: true,
        token: newToken,
        csrfToken: computeCsrfToken(payload.jti),
        user: userOut,
      });
    };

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

        const rawAppsUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
        let sheetsAuthenticated = Boolean(rawAppsUrl && getCachedAppsScriptToken(rawAppsUrl, 'OWNER'));
        if (rawAppsUrl) {
          const urlCheck = validateAppsScriptUrl(rawAppsUrl);
          if (urlCheck.ok) {
            const envSheetUser = (process.env.APPS_SCRIPT_OWNER_USERNAME || '').trim() || resolvedUsername;
            const envSheetPass = process.env.APPS_SCRIPT_OWNER_PASSWORD || password;
            try {
              const sheetResp = await callAppsScript<{ token?: string }>(
                urlCheck.url,
                {
                  action: 'login',
                  username: envSheetUser,
                  password: envSheetPass,
                  expectedRole: 'OWNER',
                  skipProducts: true,
                },
                8000
              );
              if ((sheetResp.ok || sheetResp.success) && typeof sheetResp.token === 'string' && sheetResp.token.trim()) {
                cacheAppsScriptToken(urlCheck.url.toString(), envSheetUser, 'OWNER', sheetResp.token);
                sheetsAuthenticated = true;
              }
            } catch {
              // Sheet login may use separate credentials; Owner can authenticate in Sheet auth panel
            }
          }
        }

        const payload: SessionPayload = {
          jti: crypto.randomUUID(),
          userId,
          username: resolvedUsername,
          fullName: resolvedFullName,
          role: 'OWNER',
          exp: Date.now() + SESSION_TTL_MS,
        };
        issueLoginResponse(payload, {
          userId: payload.userId,
          username: payload.username,
          fullName: payload.fullName,
          role: 'OWNER',
          sheetsAuthenticated,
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

      let sheetsAuthenticated = false;
      if (verifiedUser.Role === 'OWNER' || verifiedUser.Role === 'MECHANIC') {
        const rawAppsUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
        sheetsAuthenticated = Boolean(
          rawAppsUrl && getCachedAppsScriptToken(rawAppsUrl, verifiedUser.Role, verifiedUser.Username)
        );
        if (rawAppsUrl) {
          const urlCheck = validateAppsScriptUrl(rawAppsUrl);
          if (urlCheck.ok) {
            try {
              const sheetResp = await callAppsScript<{ token?: string }>(
                urlCheck.url,
                {
                  action: 'login',
                  username: verifiedUser.Username,
                  password,
                  expectedRole: verifiedUser.Role,
                  skipProducts: true,
                },
                8000
              );
              if ((sheetResp.ok || sheetResp.success) && typeof sheetResp.token === 'string' && sheetResp.token.trim()) {
                cacheAppsScriptToken(urlCheck.url.toString(), verifiedUser.Username, verifiedUser.Role, sheetResp.token);
                sheetsAuthenticated = true;
              }
            } catch {
              // Sheet credentials may differ from local store; UI displays clear Sheet auth prompt
            }
          }
        }
      }

      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: verifiedUser.User_ID,
        username: verifiedUser.Username,
        fullName: verifiedUser.Full_Name,
        role: verifiedUser.Role,
        customerCode: verifiedUser.Customer_Code,
        exp: Date.now() + SESSION_TTL_MS,
      };
      issueLoginResponse(payload, {
        userId: verifiedUser.User_ID,
        username: verifiedUser.Username,
        fullName: verifiedUser.Full_Name,
        role: verifiedUser.Role,
        customerCode: verifiedUser.Customer_Code,
        sheetsAuthenticated,
      });
      return;
    }

    // Fallback: verify Owner or Mechanic credentials directly against configured Apps Script Web App if present
    const targetSheetRole: 'OWNER' | 'MECHANIC' | '' =
      expectedRole === 'OWNER' || expectedRole === 'MECHANIC' ? expectedRole : '';
    const existingLocalUser = targetSheetRole
      ? store.USERS.find((u) => u.Username.toLowerCase() === username && u.Role === targetSheetRole)
      : undefined;
    const localUserDisabled = Boolean(existingLocalUser && !existingLocalUser.Active);

    if (targetSheetRole && !localUserDisabled && store.SETTINGS.appsScriptUrl) {
      const check = validateAppsScriptUrl(store.SETTINGS.appsScriptUrl);
      if (check.ok) {
        try {
          const sheetResp = await callAppsScript<{
            token?: string;
            sessionToken?: string;
            user?: { userId?: string; username?: string; fullName?: string; role?: string };
          }>(
            check.url,
            {
              action: 'login',
              username,
              password,
              expectedRole: targetSheetRole,
              skipProducts: true,
            },
            10000
          );
          const rawSheetToken = String(sheetResp.token || sheetResp.sessionToken || '').trim();
          const sheetRole = String(sheetResp.user?.role || targetSheetRole).toUpperCase();
          const sheetUsername = String(sheetResp.user?.username || username).trim().toLowerCase();
          if (
            (sheetResp.ok === true || sheetResp.success === true) &&
            rawSheetToken.length > 0 &&
            sheetRole === targetSheetRole &&
            sheetUsername === username
          ) {
            cacheAppsScriptToken(check.url.toString(), sheetUsername, targetSheetRole, rawSheetToken);
            let sessionUser = existingLocalUser;
            if (!sessionUser) {
              const salt = crypto.randomBytes(16).toString('hex');
              const hash = hashPassword(password, salt);
              sessionUser = {
                User_ID: String(sheetResp.user?.userId || `USR-${Date.now()}`),
                Username: username,
                Full_Name: String(
                  sheetResp.user?.fullName || (targetSheetRole === 'OWNER' ? 'KMS Owner' : username)
                ).trim(),
                Phone: '',
                Role: targetSheetRole,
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
              role: targetSheetRole,
              exp: Date.now() + SESSION_TTL_MS,
            };
            issueLoginResponse(payload, {
              userId: sessionUser.User_ID,
              username: sessionUser.Username,
              fullName: sessionUser.Full_Name,
              role: targetSheetRole,
              sheetsAuthenticated: true,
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

  app.get('/api/auth/session', (req, res) => {
    const { token } = extractRequestAuth(req);
    const payload = verifyToken(token);
    if (!payload) {
      res.json({ ok: true, authenticated: false, user: null });
      return;
    }
    const statusCheck = validateActiveSessionUser(payload);
    if (!statusCheck.ok) {
      clearSessionCookie(req, res);
      res.json({ ok: true, authenticated: false, user: null });
      return;
    }
    res.json({
      ok: true,
      authenticated: true,
      csrfToken: computeCsrfToken(payload.jti),
      user: {
        userId: payload.userId,
        username: payload.username,
        fullName: payload.fullName,
        role: payload.role,
        customerCode: payload.customerCode,
      },
    });
  });

  app.post('/api/auth/logout', (req, res) => {
    const { token, source } = extractRequestAuth(req);
    const payload = verifyToken(token);
    if (source === 'cookie' && payload && !verifyCookieRequestCsrf(req, res, payload)) {
      return;
    }
    if (token) {
      revokeToken(token);
    }
    clearSessionCookie(req, res);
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
    const { token: reqToken, source: authSource } = extractRequestAuth(req);
    const tokenPayload = reqToken ? verifyToken(reqToken) : null;
    if (authSource === 'cookie' && tokenPayload && !verifyCookieRequestCsrf(req, res, tokenPayload)) {
      return;
    }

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
      const imageOrgCheck = validateEnforcedZohoOrganizationId(orgId, 'zoho-image');
      if (!imageOrgCheck.ok) {
        res.status(400).end();
        return;
      }
      const upstream = await fetch(
        `${apiBase}/items/${encodeURIComponent(itemId)}/image?organization_id=${encodeURIComponent(imageOrgCheck.orgId)}`,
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
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();

    if (!rawUrl) {
      res.status(502).json({
        ok: false,
        error: 'Google Apps Script URL is not configured. Configure it in Owner Console.',
        products: [],
        categories: [],
      });
      return;
    }

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({
        ok: false,
        error: check.error,
        products: [],
        categories: [],
      });
      return;
    }

    try {
      const refreshRequested = req.query.refresh === '1' || req.query.refresh === 'true';
      const data = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        'products',
        refreshRequested ? { bypassCache: '1' } : {}
      );
      if (!(data.success === true || data.ok === true) || !Array.isArray(data.products)) {
        throw new Error(data.error || 'Apps Script did not return a valid products list.');
      }

      const pickRaw = (p: Record<string, unknown>, keys: string[]): unknown => {
        for (const k of keys) {
          if (p[k] !== undefined && p[k] !== null && String(p[k]).trim() !== '') return p[k];
        }
        return undefined;
      };
      const parseNum = (v: unknown): number => {
        if (v === undefined || v === null || v === '') return 0;
        const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, '').trim());
        return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : 0;
      };

      const activeProducts = data.products.filter(
        (p) => String(pickRaw(p, ['Status', 'status']) || 'ACTIVE').trim().toUpperCase() !== 'INACTIVE'
      );

      const filtered = activeProducts
        .filter((p) => {
          if (!q) return true;
          const name = String(pickRaw(p, ['Product_Name', 'productName', 'product_name']) || '').toLowerCase();
          const sku = String(pickRaw(p, ['SKU', 'sku']) || '').toLowerCase();
          const pid = String(pickRaw(p, ['Product_ID', 'productId', 'product_id']) || '').toLowerCase();
          const cat = String(pickRaw(p, ['Category', 'category']) || '').toLowerCase();
          return name.includes(q) || sku.includes(q) || pid.includes(q) || cat.includes(q);
        })
        .filter((p) => {
          if (category === 'all') return true;
          return String(pickRaw(p, ['Category', 'category']) || '').trim().toLowerCase() === category;
        })
        .map((p) => {
          const stock = Math.max(0, Math.floor(parseNum(pickRaw(p, ['Current_Stock', 'currentStock', 'current_stock']))));
          const minStock = Math.max(0, Math.floor(parseNum(pickRaw(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock']))));
          const pid = String(pickRaw(p, ['Product_ID', 'productId', 'product_id', 'SKU', 'sku']) || '');
          const name = String(pickRaw(p, ['Product_Name', 'productName', 'product_name']) || pid);
          const sku = String(pickRaw(p, ['SKU', 'sku']) || '');
          const cat = String(pickRaw(p, ['Category', 'category']) || 'General');
          return {
            productId: pid,
            productName: name,
            sku,
            category: cat,
            mrp: parseNum(pickRaw(p, ['MRP', 'mrp'])),
            retailPrice: parseNum(pickRaw(p, ['Retail_Price', 'retailPrice', 'retail_price', 'Retail Price'])),
            availableQty: stock,
            availabilityStatus: stock <= 0 ? 'Out of Stock' : stock <= minStock ? 'Low Stock' : 'In Stock',
            imageUrl: sanitizeImageUrl(pickRaw(p, ['Image_URL', 'imageUrl', 'image_url'])),
          };
        });

      const categories = Array.from(new Set(activeProducts.map((p) => String(pickRaw(p, ['Category', 'category']) || 'General'))));
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: 'google_sheets',
        products: filtered,
        categories,
        pointsRules: {
          customerPointsPer100: store.SETTINGS.customerPointsPer100,
          pointValueInr: store.SETTINGS.pointValueInr,
        },
      });
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.';
      res.status(502).json({
        ok: false,
        error: `Google Sheets API connection error: ${message}`,
        products: [],
        categories: [],
      });
    }
  });

  /* ---------- MECHANIC ROUTE (GOOGLE SHEETS VIA APPS SCRIPT — MECHANIC PRICE ONLY!) ---------- */

  app.get('/api/mechanic/products', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();

    if (!rawUrl) {
      res.status(502).json({
        ok: false,
        error: 'Google Apps Script URL is not configured. Configure it in Owner Console.',
        products: [],
        categories: [],
      });
      return;
    }

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({
        ok: false,
        error: check.error,
        products: [],
        categories: [],
      });
      return;
    }

    try {
      let normalizedAll: Array<{
        productId: string;
        productName: string;
        sku: string;
        category: string;
        mrp: number;
        retailPrice: number;
        mechanicPrice: number;
        mechanicPriceMissing: boolean;
        currentStock: number;
        availabilityStatus: string;
        imageUrl: string;
      }> = [];

      const normKey = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
      const pickRowField = (row: Record<string, unknown>, keys: string[]): unknown => {
        for (const k of keys) {
          if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') {
            return row[k];
          }
        }
        const rowKeys = Object.keys(row);
        for (const k of keys) {
          const target = normKey(k);
          for (const rk of rowKeys) {
            if (normKey(rk) === target && row[rk] !== undefined && row[rk] !== null && String(row[rk]).trim() !== '') {
              return row[rk];
            }
          }
        }
        return undefined;
      };
      const parsePriceNum = (v: unknown): number | null => {
        if (v === undefined || v === null || v === '') return null;
        const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, '').trim());
        return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : null;
      };

      const sheetToken = getCachedAppsScriptToken(
        check.url.toString(),
        'MECHANIC',
        req.user?.username,
        { allowOwnerFallback: req.user?.role === 'OWNER' }
      );
      let loadedAuthenticated = false;
      let authFailureReason = '';

      const refreshRequested = req.query.refresh === '1' || req.query.refresh === 'true';
      if (sheetToken) {
        try {
          let authData = await callAppsScript<{
            products?: Array<Record<string, unknown>>;
          }>(
            check.url,
            {
              action: 'getMechanicProducts',
              token: sheetToken,
              ...(refreshRequested ? { bypassCache: true } : {}),
            },
            25000
          );

          // Compatibility with Apps Script v4.0 which serves authenticated Mechanic/Owner products on POST action="products"
          if (
            !(authData.ok === true || authData.success === true) &&
            authData.error &&
            /invalid (api )?action|unknown action/i.test(authData.error)
          ) {
            authData = await callAppsScript<{
              products?: Array<Record<string, unknown>>;
            }>(
              check.url,
              {
                action: 'products',
                token: sheetToken,
                ...(refreshRequested ? { bypassCache: true } : {}),
              },
              25000
            );
          }

          if ((authData.ok === true || authData.success === true) && Array.isArray(authData.products)) {
            loadedAuthenticated = true;
            normalizedAll = authData.products
              .filter(
                (p) => String(pickRowField(p, ['Status', 'status']) || 'ACTIVE').trim().toUpperCase() !== 'INACTIVE'
              )
              .map((p) => {
                const stock = Math.max(0, Math.floor(parsePriceNum(pickRowField(p, ['Current_Stock', 'currentStock', 'current_stock', 'Current Stock'])) ?? 0));
                const minStock = Math.max(0, Math.floor(parsePriceNum(pickRowField(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock', 'Minimum Stock'])) ?? 0));
                const mechParsed = parsePriceNum(
                  pickRowField(p, [
                    'mechanicPrice',
                    'Mechanic_Price',
                    'mechanic_price',
                    'Mechanic Price',
                    'Workshop_Price',
                    'Wholesale_Price',
                  ])
                );
                const missing = Boolean(p.mechanicPriceMissing) || mechParsed === null || mechParsed <= 0;
                // Strictly strip Purchase_Price: emit ONLY Mechanic-authorized fields
                return {
                  productId: String(pickRowField(p, ['productId', 'Product_ID', 'product_id', 'sku', 'SKU']) || ''),
                  productName: String(pickRowField(p, ['productName', 'Product_Name', 'product_name', 'productId', 'Product_ID']) || ''),
                  sku: String(pickRowField(p, ['sku', 'SKU']) || ''),
                  category: String(pickRowField(p, ['category', 'Category']) || 'General') || 'General',
                  mrp: parsePriceNum(pickRowField(p, ['mrp', 'MRP', 'Max_Retail_Price', 'Max Retail Price'])) ?? 0,
                  retailPrice: parsePriceNum(pickRowField(p, ['retailPrice', 'Retail_Price', 'retail_price', 'Retail Price'])) ?? 0,
                  mechanicPrice: mechParsed !== null && mechParsed > 0 ? mechParsed : 0,
                  mechanicPriceMissing: missing,
                  currentStock: stock,
                  availabilityStatus:
                    String(pickRowField(p, ['availabilityStatus', 'Stock_Availability']) || '') ||
                    (stock <= 0 ? 'Out of Stock' : stock <= minStock ? 'Low Stock' : 'In Stock'),
                  imageUrl: sanitizeImageUrl(pickRowField(p, ['imageUrl', 'Image_URL', 'image_url'])),
                };
              });
          } else {
            authFailureReason = authData.error || 'Authenticated Google Sheets Mechanic feed rejected.';
            if (authData.error && /unauthorized|expired|session|invalid.*token|access denied/i.test(authData.error)) {
              invalidateCachedAppsScriptToken(
                check.url.toString(),
                req.user?.username,
                req.user?.role === 'OWNER' ? undefined : 'MECHANIC'
              );
            }
          }
        } catch (authErr) {
          authFailureReason = authErr instanceof Error ? authErr.message : 'Authenticated Apps Script call failed.';
        }
      } else {
        authFailureReason = 'Google Sheets Mechanic session is not active on this server.';
      }

      if (!loadedAuthenticated) {
        // Never silently fall back to unauthenticated Public Feed when Mechanic auth is missing or rejected
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          error:
            `${authFailureReason || 'Google Sheets Mechanic authentication is required to load Mechanic Prices.'} ` +
            'Please verify your Google Sheet Mechanic credentials below to load Mechanic Rates.',
          products: [],
          categories: [],
        });
        return;
      }

      const filtered = normalizedAll
        .filter((p) => {
          if (!q) return true;
          const name = p.productName.toLowerCase();
          const sku = p.sku.toLowerCase();
          const pid = p.productId.toLowerCase();
          const cat = p.category.toLowerCase();
          return name.includes(q) || sku.includes(q) || pid.includes(q) || cat.includes(q);
        })
        .filter((p) => {
          if (category === 'all') return true;
          return p.category.trim().toLowerCase() === category;
        });

      const categories = Array.from(new Set(normalizedAll.map((p) => p.category || 'General')));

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
        source: 'google_sheets_mechanic',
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
        err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.';
      res.status(502).json({
        ok: false,
        error: `Google Sheets API connection error: ${message}`,
        products: [],
        categories: [],
      });
    }
  });

  app.post('/api/mechanic/sheets-auth', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const sheetUsername = String(req.body?.username || req.user?.username || '').trim().toLowerCase();
    const sheetPassword = String(req.body?.password || '');

    if (!rawUrl) {
      res.status(400).json({ ok: false, error: 'Google Apps Script URL is not configured in Owner Settings.' });
      return;
    }
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    if (!sheetUsername || !sheetPassword) {
      res.status(400).json({ ok: false, error: 'Mechanic username and password are required.' });
      return;
    }

    try {
      const loginResp = await callAppsScript<{
        token?: string;
        sessionToken?: string;
        user?: { userId?: string; username?: string; fullName?: string; role?: string };
        error?: string;
      }>(
        check.url,
        {
          action: 'login',
          username: sheetUsername,
          password: sheetPassword,
          skipProducts: true,
        },
        12000
      );
      const token = String(loginResp.token || loginResp.sessionToken || '').trim();
      const verifiedRole = String(loginResp.user?.role || '').trim().toUpperCase();
      if (!(loginResp.ok === true || loginResp.success === true) || !token) {
        res.status(400).json({
          ok: false,
          error: loginResp.error || 'Google Sheet Mechanic login failed. Check your username and password in the USERS tab.',
        });
        return;
      }
      if (verifiedRole && verifiedRole !== 'MECHANIC' && verifiedRole !== 'OWNER') {
        res.status(403).json({ ok: false, error: 'Google Sheet account does not have Mechanic or Owner access.' });
        return;
      }

      const persistedRole: 'OWNER' | 'MECHANIC' = verifiedRole === 'OWNER' ? 'OWNER' : 'MECHANIC';
      cacheAppsScriptToken(check.url.toString(), req.user?.username || sheetUsername, persistedRole, token);
      if (req.user?.username && req.user.username.toLowerCase() !== sheetUsername) {
        cacheAppsScriptToken(check.url.toString(), sheetUsername, persistedRole, token);
      }

      res.json({
        ok: true,
        connected: true,
        username: req.user?.username || sheetUsername,
        role: persistedRole,
        expiresAt: extractAppsScriptTokenExpiry(token),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script login endpoint.',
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

    const { token: reqToken, source } = extractRequestAuth(req);
    const tokenPayload = reqToken ? verifyToken(reqToken) : null;
    if (source === 'cookie' && tokenPayload && !verifyCookieRequestCsrf(req, res, tokenPayload)) {
      return;
    }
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

  app.get('/api/owner/dashboard', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const liveProducts: ProductRecord[] = store.PRODUCTS;
    const zohoError = lastZohoOAuthDiag?.message;
    const summaryOnly = req.query.summaryOnly === '1' || req.query.summaryOnly === 'true';
    const omitImages = req.query.omitImages === '1' || req.query.omitImages === 'true';
    const rawLowStockLimit = Number(req.query.lowStockLimit);
    const lowStockLimit =
      Number.isFinite(rawLowStockLimit) && rawLowStockLimit > 0 ? Math.floor(rawLowStockLimit) : 0;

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

    const matchingLowStock = liveProducts.filter(
      (p) => p.Status === 'ACTIVE' && p.Current_Stock <= p.Minimum_Stock
    );
    const lowStockCount = matchingLowStock.length;
    const lowStockProducts = summaryOnly
      ? []
      : (lowStockLimit > 0 ? matchingLowStock.slice(0, lowStockLimit) : matchingLowStock).map((p) =>
          omitImages ? { ...p, Image_URL: '' } : p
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

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      zohoError,
      summary: {
        totalProducts: liveProducts.length,
        totalUnits,
        lowStockCount,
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
    const liveProducts: ProductRecord[] = store.PRODUCTS;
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
    invalidateOwnerProductsSyncCache();
    res.json({ ok: true, updatedCount, fromCategory, toCategory });
  });

  app.get('/api/owner/products', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const paginationQuery = {
      page: req.query.page,
      limit: req.query.limit,
      q: req.query.q,
      category: req.query.category,
      photoFilter: req.query.photoFilter,
      omitImages: req.query.omitImages === '1' || req.query.omitImages === 'true',
    };
    const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';

    if (!rawUrl) {
      const paged = paginateOwnerProducts(store.PRODUCTS, paginationQuery);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: 'kms_store',
        ownerAuthLoaded: true,
        products: paged.products,
        ...(paged.pagination ? { pagination: paged.pagination } : {}),
        categories: paged.categories,
        counts: paged.counts,
      });
      return;
    }

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error, products: [] });
      return;
    }

    const urlKey = getNormalizedAppsScriptKey(check.url.toString());
    const recentSync = !forceRefresh ? lastOwnerSheetsSync.get(urlKey) : undefined;
    if (
      recentSync &&
      Date.now() - recentSync.syncedAt < OWNER_SHEETS_SYNC_TTL_MS &&
      store.PRODUCTS.length > 0
    ) {
      const paged = paginateOwnerProducts(store.PRODUCTS, paginationQuery);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: recentSync.source,
        ownerAuthLoaded: recentSync.ownerAuthLoaded,
        cached: true,
        ...(recentSync.pricingNotice ? { pricingNotice: recentSync.pricingNotice } : {}),
        products: paged.products,
        ...(paged.pagination ? { pagination: paged.pagination } : {}),
        categories: paged.categories,
        counts: paged.counts,
      });
      return;
    }

    const runAppsScriptSync = async () => {
      const latestStore = loadStore();
      const existingMaps = buildExistingProductLookupMaps(latestStore.PRODUCTS);
      let rawRows: Array<Record<string, unknown>> | null = null;
      let usedOwnerAuth = false;
      let ownerAuthFailureReason = '';
      let ownerTimedOut = false;

      let ownerToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
      if (!ownerToken) {
        ownerToken = await tryEnvAppsScriptOwnerAutoAuth(check.url);
      }

      let authRejected = false;
      if (ownerToken) {
        try {
          const authResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
            check.url,
            { action: 'getOwnerProducts', token: ownerToken, ...(forceRefresh ? { bypassCache: true } : {}) },
            25000
          );
          if ((authResp.ok === true || authResp.success === true) && Array.isArray(authResp.products)) {
            rawRows = authResp.products;
            usedOwnerAuth = true;
          } else {
            ownerAuthFailureReason = authResp.error || 'Apps Script getOwnerProducts failed.';
            if (
              authResp.error &&
              /unauthorized|expired|session|invalid.*token|authentication required|invalid username or password/i.test(
                authResp.error
              )
            ) {
              authRejected = true;
              invalidateCachedAppsScriptToken(check.url.toString(), undefined, 'OWNER');
              invalidateOwnerProductsSyncCache(check.url.toString());
            }
          }
        } catch (err) {
          ownerTimedOut = isAppsScriptTimeoutError(err);
          ownerAuthFailureReason =
            err instanceof Error ? err.message : 'Unable to call getOwnerProducts.';
        }
      } else {
        authRejected = true;
        ownerAuthFailureReason = 'Google Sheets Owner session is not active on this server.';
      }

      if (!rawRows) {
        const allowPublicFallback = shouldFallbackToPublicAppsScriptProducts({
          hasOwnerToken: Boolean(ownerToken),
          ownerAuthError: ownerAuthFailureReason,
          timedOut: ownerTimedOut,
        });
        if (!allowPublicFallback) {
          if (ownerTimedOut) {
            throw new Error(
              ownerAuthFailureReason || 'Google Apps Script request timed out. Please retry in a moment.'
            );
          }
          if (authRejected || !ownerToken) {
            throw new AppsScriptAuthRequiredError(
              `${ownerAuthFailureReason} Authenticate with your Google Sheet Owner username and password (from the Google Sheet USERS tab) to load Purchase_Price and Mechanic_Price — KMS will not silently fall back to the public feed.`
            );
          }
          throw new Error(
            ownerAuthFailureReason || 'Google Apps Script getOwnerProducts failed.'
          );
        }
        const pubResp = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          'products',
          {},
          12000
        );
        if (!(pubResp.ok === true || pubResp.success === true) || !Array.isArray(pubResp.products)) {
          throw new Error(pubResp.error || 'Apps Script did not return a valid products list.');
        }
        rawRows = pubResp.products;
      }

      const normalized = rawRows
        .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
        .filter((p): p is ProductRecord => p !== null);

      if (usedOwnerAuth) {
        latestStore.PRODUCTS = normalized;
        saveStore(latestStore);
      }

      const missingOwnerPrices = normalized.some((p) => p.Purchase_Price <= 0 || p.Mechanic_Price <= 0);
      const pricingNotice =
        !usedOwnerAuth && missingOwnerPrices
          ? `Loaded public Google Sheets feed (${normalized.length} products) because getOwnerProducts is not supported by this script deployment (${ownerAuthFailureReason}). Deploy Code.gs v4.1 in Google Apps Script to enable Purchase_Price and Mechanic_Price.`
          : undefined;

      const source = usedOwnerAuth ? ('google_sheets_owner' as const) : ('google_sheets' as const);
      lastOwnerSheetsSync.set(urlKey, {
        syncedAt: Date.now(),
        ownerAuthLoaded: usedOwnerAuth,
        source,
        pricingNotice,
      });

      return {
        products: normalized,
        ownerAuthLoaded: usedOwnerAuth,
        source,
        pricingNotice,
      };
    };

    try {
      let pending = inflightOwnerProductsSync.get(urlKey);
      if (!pending || forceRefresh) {
        pending = runAppsScriptSync().finally(() => {
          if (inflightOwnerProductsSync.get(urlKey) === pending) {
            inflightOwnerProductsSync.delete(urlKey);
          }
        });
        inflightOwnerProductsSync.set(urlKey, pending);
      }

      const synced = await pending;
      const paged = paginateOwnerProducts(synced.products, paginationQuery);

      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: synced.source,
        ownerAuthLoaded: synced.ownerAuthLoaded,
        ...(synced.pricingNotice ? { pricingNotice: synced.pricingNotice } : {}),
        products: paged.products,
        ...(paged.pagination ? { pagination: paged.pagination } : {}),
        categories: paged.categories,
        counts: paged.counts,
      });
    } catch (err) {
      if (err instanceof AppsScriptAuthRequiredError) {
        res.setHeader('Cache-Control', 'no-store');
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          ownerAuthLoaded: false,
          error: err.message,
          products: [],
          categories: [],
        });
        return;
      }

      const errMessage =
        err instanceof Error
          ? `Google Sheets API connection error: ${err.message}`
          : 'Unable to load products from Google Sheets.';

      const hasOwnerPricedCache =
        store.PRODUCTS.length > 0 &&
        store.PRODUCTS.some((p) => Number(p.Purchase_Price || 0) > 0 || Number(p.Mechanic_Price || 0) > 0);
      if (hasOwnerPricedCache) {
        const paged = paginateOwnerProducts(store.PRODUCTS, paginationQuery);
        res.setHeader('Cache-Control', 'no-store');
        res.json({
          ok: true,
          source: 'kms_store_cached',
          ownerAuthLoaded: true,
          staleFallback: true,
          sheetsWarning: errMessage,
          products: paged.products,
          ...(paged.pagination ? { pagination: paged.pagination } : {}),
          categories: paged.categories,
          counts: paged.counts,
        });
        return;
      }

      res.status(502).json({
        ok: false,
        ownerAuthLoaded: false,
        error: errMessage,
        products: [],
        categories: [],
      });
    }
  });

  app.post('/api/owner/products', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const body = req.body || {};
    const productName = String(body.Product_Name || '').trim();
    const sku = String(body.SKU || '').trim().toUpperCase();
    if (!productName || !sku) {
      res.status(400).json({ ok: false, error: 'Product Name and SKU are required.' });
      return;
    }

    const currentStock = Math.max(0, Math.floor(Number(body.Current_Stock ?? body.Opening_Stock ?? 0)));
    const brand = String(body.Brand || '').trim();
    const newProduct: ProductRecord = {
      Product_ID: String(body.Product_ID || '').trim() || `PRD-${Date.now()}`,
      Product_Name: productName,
      SKU: sku,
      Category: String(body.Category || 'General').trim(),
      ...(brand ? { Brand: brand } : {}),
      MRP: Math.max(0, Number(body.MRP || 0)),
      Retail_Price: Math.max(0, Number(body.Retail_Price || 0)),
      Mechanic_Price: Math.max(0, Number(body.Mechanic_Price || 0)),
      Purchase_Price: Math.max(0, Number(body.Purchase_Price || 0)),
      Current_Stock: currentStock,
      Minimum_Stock: Math.max(0, Number(body.Minimum_Stock ?? 5)),
      Status: body.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL: sanitizeImageUrl(body.Image_URL, productName, String(body.Category || 'General').trim(), sku),
    };

    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const ownerToken = rawUrl ? getCachedAppsScriptToken(rawUrl, 'OWNER') : '';
    if (rawUrl && ownerToken) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        try {
          const saveResp = await callAppsScript<{ product?: Record<string, unknown> }>(
            check.url,
            { action: 'saveProduct', token: ownerToken, product: newProduct },
            25000
          );
          if ((saveResp.ok || saveResp.success) && saveResp.product?.Product_ID) {
            newProduct.Product_ID = String(saveResp.product.Product_ID);
          }
        } catch {
          // Persist locally if Apps Script save unavailable right now
        }
      }
    }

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
    invalidateOwnerProductsSyncCache();
    res.json({ ok: true, product: newProduct });
  });

  app.put('/api/owner/products/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const idx = store.PRODUCTS.findIndex((p) => p.Product_ID === req.params.id);
    const body = req.body || {};

    let existing: ProductRecord | undefined = idx >= 0 ? store.PRODUCTS[idx] : undefined;
    if (!existing && body.Product_Name) {
      existing = {
        Product_ID: req.params.id,
        Product_Name: String(body.Product_Name || '').trim(),
        SKU: String(body.SKU || '').trim(),
        Category: String(body.Category || 'General').trim(),
        MRP: Math.max(0, Number(body.MRP || 0)),
        Retail_Price: Math.max(0, Number(body.Retail_Price || 0)),
        Mechanic_Price: Math.max(0, Number(body.Mechanic_Price || 0)),
        Purchase_Price: Math.max(0, Number(body.Purchase_Price || 0)),
        Current_Stock: Math.max(0, Math.floor(Number(body.Current_Stock ?? 0))),
        Minimum_Stock: Math.max(0, Number(body.Minimum_Stock ?? 5)),
        Status: body.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        Image_URL: sanitizeImageUrl(body.Image_URL),
      };
    }
    if (!existing) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }

    const resolvePositiveOrExistingPrice = (keys: string[], currentVal: number): number => {
      for (const k of keys) {
        const raw = body[k];
        if (raw !== undefined && raw !== null && String(raw).trim() !== '') {
          const n = typeof raw === 'number' ? raw : Number(String(raw).replace(/[₹,\s]/g, '').trim());
          if (Number.isFinite(n) && n > 0) {
            return Math.round(n * 100) / 100;
          }
          if (Number.isFinite(n) && n <= 0 && currentVal > 0) {
            return currentVal;
          }
        }
      }
      return currentVal;
    };

    const rawStockInput = body.Current_Stock ?? body.currentStock;
    const nextStock =
      rawStockInput !== undefined && rawStockInput !== null && String(rawStockInput).trim() !== '' && Number.isFinite(Number(rawStockInput))
        ? Math.max(0, Math.floor(Number(rawStockInput)))
        : existing.Current_Stock;
    const nextBrand = String(body.Brand ?? body.brand ?? existing.Brand ?? '').trim();
    const nextName = String(body.Product_Name ?? body.productName ?? existing.Product_Name).trim() || existing.Product_Name;
    const nextSku = String(body.SKU ?? body.sku ?? existing.SKU).trim() || existing.SKU;
    const nextCategory = String(body.Category ?? body.category ?? existing.Category).trim() || existing.Category;
    const rawMinInput = body.Minimum_Stock ?? body.minimumStock;
    const nextMinStock =
      rawMinInput !== undefined && rawMinInput !== null && String(rawMinInput).trim() !== '' && Number.isFinite(Number(rawMinInput))
        ? Math.max(0, Math.floor(Number(rawMinInput)))
        : existing.Minimum_Stock;
    const rawImageInput = body.Image_URL ?? body.imageUrl;

    const updated: ProductRecord = {
      ...existing,
      Product_Name: nextName,
      SKU: nextSku,
      Category: nextCategory,
      Brand: nextBrand,
      MRP: resolvePositiveOrExistingPrice(['MRP', 'mrp'], existing.MRP),
      Retail_Price: resolvePositiveOrExistingPrice(['Retail_Price', 'retailPrice', 'Retail Price'], existing.Retail_Price),
      Mechanic_Price: resolvePositiveOrExistingPrice(['Mechanic_Price', 'mechanicPrice', 'Mechanic Price'], existing.Mechanic_Price),
      Purchase_Price: resolvePositiveOrExistingPrice(['Purchase_Price', 'purchasePrice', 'Purchase Price'], existing.Purchase_Price),
      Current_Stock: nextStock,
      Minimum_Stock: nextMinStock,
      Status: String(body.Status ?? body.status ?? existing.Status).toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL:
        rawImageInput !== undefined
          ? sanitizeImageUrl(rawImageInput, nextName, nextCategory, nextSku)
          : existing.Image_URL,
    };

    let sheetSaved = false;
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const ownerToken = rawUrl ? getCachedAppsScriptToken(rawUrl, 'OWNER') : '';
    if (rawUrl && ownerToken) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        const saveResp = await callAppsScript<{ product?: Record<string, unknown> }>(
          check.url,
          { action: 'saveProduct', token: ownerToken, product: updated },
          25000
        );
        if (!(saveResp.ok || saveResp.success)) {
          if (saveResp.error && /unauthorized|expired|session/i.test(saveResp.error)) {
            invalidateCachedAppsScriptToken(rawUrl);
          }
          res.status(502).json({
            ok: false,
            error: saveResp.error || 'Could not save product update to Google Sheets.',
          });
          return;
        }
        sheetSaved = true;
      }
    }

    if (idx >= 0) {
      store.PRODUCTS[idx] = updated;
    } else {
      store.PRODUCTS.unshift(updated);
    }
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
    invalidateOwnerProductsSyncCache();
    res.json({ ok: true, sheetSaved, product: updated });
  });

  app.get('/api/owner/products/excel-template', requireAuth(['OWNER']), async (_req, res) => {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('PRODUCTS');
    const columns = [
      { header: 'Product_Name', key: 'Product_Name', width: 34 },
      { header: 'SKU', key: 'SKU', width: 16 },
      { header: 'Category', key: 'Category', width: 16 },
      { header: 'Brand', key: 'Brand', width: 16 },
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
      { header: 'Brand', key: 'Brand', width: 16 },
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
      sheet.addRow({ ...p, Brand: p.Brand || '' });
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
      brand: 'Brand',
      manufacturer: 'Brand',
      make: 'Brand',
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
      const brand = getField('Brand');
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
          ...(colMap.Brand ? { Brand: brand } : existing.Brand ? { Brand: existing.Brand } : {}),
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
          ...(brand ? { Brand: brand } : {}),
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

  app.post('/api/owner/products/import-mechanic-price-excel', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const fileName = String(req.body?.fileName || '').trim();
    const rawBase64 = String(req.body?.fileBase64 || '').trim();
    const confirmed = req.body?.confirmed === true;
    const sheetCredentials = req.body?.sheetCredentials || {};
    const rawManualConfirmations =
      req.body?.manualConfirmations && typeof req.body.manualConfirmations === 'object'
        ? (req.body.manualConfirmations as Record<string, unknown>)
        : {};

    const manualConfirmations: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawManualConfirmations)) {
      const cleanPid = String(v || '').trim();
      if (cleanPid) manualConfirmations[String(k).trim()] = cleanPid;
    }

    if (!rawBase64) {
      res.status(400).json({ ok: false, error: 'Please select an Excel (.xlsx, .xls) or CSV file.' });
      return;
    }

    const lowerName = fileName.toLowerCase();
    if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls') && !lowerName.endsWith('.csv')) {
      res.status(400).json({ ok: false, error: 'Only .xlsx, .xls, or .csv files are supported.' });
      return;
    }

    const strippedBase64 = rawBase64.includes(',') ? rawBase64.split(',').pop() || '' : rawBase64;
    const buffer = Buffer.from(strippedBase64, 'base64');
    if (buffer.length === 0 || buffer.length > 6 * 1024 * 1024) {
      res.status(400).json({ ok: false, error: 'File must be non-empty and under 6 MB.' });
      return;
    }

    const parsedWorkbook = parseMechanicPriceWorkbook(buffer, fileName);
    if (!parsedWorkbook.ok) {
      res.status(400).json({ ok: false, error: parsedWorkbook.error });
      return;
    }

    const store = loadStore();
    const rawUrl = String(sheetCredentials?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    if (!rawUrl) {
      res.status(400).json({
        ok: false,
        error: 'Google Apps Script URL is not configured. Configure it in Users & Settings first.',
      });
      return;
    }
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }

    // Resolve Apps Script Owner token when credentials are provided or cached
    let ownerSheetToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
    const sheetUsername = String(sheetCredentials?.username || '').trim();
    const sheetPassword = String(sheetCredentials?.password || '');

    if (sheetUsername && sheetPassword) {
      let authRes = await callAppsScript<{ token?: string; sessionToken?: string; error?: string }>(
        check.url,
        {
          action: 'login',
          username: sheetUsername.toLowerCase(),
          password: sheetPassword,
          expectedRole: 'OWNER',
        },
        20000
      );
      let tok = String(authRes.token || authRes.sessionToken || '').trim();
      if (!tok && sheetUsername !== sheetUsername.toLowerCase()) {
        authRes = await callAppsScript<{ token?: string; sessionToken?: string; error?: string }>(
          check.url,
          {
            action: 'login',
            username: sheetUsername,
            password: sheetPassword,
            expectedRole: 'OWNER',
          },
          20000
        );
        tok = String(authRes.token || authRes.sessionToken || '').trim();
      }
      if (!(authRes.ok === true || authRes.success === true) || !tok) {
        res.status(401).json({ ok: false, error: authRes.error || 'Google Sheet Owner authentication failed.' });
        return;
      }
      ownerSheetToken = tok;
      cacheAppsScriptToken(check.url.toString(), sheetUsername, 'OWNER', tok);
    }

    if (confirmed && !ownerSheetToken) {
      res.status(400).json({
        ok: false,
        error: 'Enter your Google Sheet Owner username and password to authorize updating Google Sheets.',
      });
      return;
    }

    // Fetch live Google Sheets PRODUCTS snapshot (authenticated getOwnerProducts preferred; public GET allowed ONLY for preview)
    let rawSheetProducts: Array<Record<string, unknown>> = [];
    let usedAuthenticatedSheetRead = false;

    if (ownerSheetToken) {
      try {
        const ownerRead = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          { action: 'getOwnerProducts', token: ownerSheetToken },
          30000
        );
        if ((ownerRead.ok === true || ownerRead.success === true) && Array.isArray(ownerRead.products)) {
          rawSheetProducts = ownerRead.products;
          usedAuthenticatedSheetRead = true;
        } else if (confirmed) {
          if (ownerRead.error && /unauthorized|expired|session/i.test(ownerRead.error)) {
            invalidateCachedAppsScriptToken(check.url.toString());
          }
          res.status(502).json({
            ok: false,
            error:
              ownerRead.error ||
              'Apps Script getOwnerProducts failed. Copy Code.gs (v4.1) and deploy a New version before importing.',
          });
          return;
        }
      } catch (err) {
        if (confirmed) {
          res.status(502).json({
            ok: false,
            error:
              err instanceof Error
                ? err.message
                : 'Unable to read live Google Sheets PRODUCTS via getOwnerProducts.',
          });
          return;
        }
      }
    }

    if (!usedAuthenticatedSheetRead) {
      try {
        const pubRead = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          'products',
          {},
          25000
        );
        if (!(pubRead.ok === true || pubRead.success === true) || !Array.isArray(pubRead.products)) {
          throw new Error(pubRead.error || 'Apps Script did not return valid Google Sheets PRODUCTS rows.');
        }
        // Enrich omitted Mechanic_Price/Purchase_Price from local mirror during unauthenticated preview
        const localByPid = new Map<string, ProductRecord>();
        const localSkuCounts = new Map<string, number>();
        const localBySku = new Map<string, ProductRecord>();
        for (const lp of store.PRODUCTS) {
          if (lp.Product_ID) localByPid.set(lp.Product_ID.trim(), lp);
          const sKey = String(lp.SKU || '').trim().toUpperCase();
          if (sKey) {
            localSkuCounts.set(sKey, (localSkuCounts.get(sKey) || 0) + 1);
            if (!localBySku.has(sKey)) localBySku.set(sKey, lp);
          }
        }
        rawSheetProducts = pubRead.products.map((rp) => {
          const pid = String(rp.Product_ID || '').trim();
          const skuUpper = String(rp.SKU || '').trim().toUpperCase();
          const localMatch =
            (pid ? localByPid.get(pid) : undefined) ||
            (skuUpper && localSkuCounts.get(skuUpper) === 1 ? localBySku.get(skuUpper) : undefined);
          return {
            ...rp,
            Mechanic_Price:
              rp.Mechanic_Price !== undefined && rp.Mechanic_Price !== ''
                ? rp.Mechanic_Price
                : localMatch?.Mechanic_Price ?? '',
            Purchase_Price:
              rp.Purchase_Price !== undefined && rp.Purchase_Price !== ''
                ? rp.Purchase_Price
                : localMatch?.Purchase_Price ?? '',
          };
        });
      } catch (err) {
        res.status(502).json({
          ok: false,
          error:
            err instanceof Error
              ? `Could not load Google Sheets PRODUCTS: ${err.message}`
              : 'Unable to reach Google Sheets Web App.',
        });
        return;
      }
    }

    const preSheetSnapshots: SheetProductSnapshot[] = [];
    for (let i = 0; i < rawSheetProducts.length; i++) {
      const snap = normalizeSheetProductSnapshot(rawSheetProducts[i], i);
      if (snap) preSheetSnapshots.push(snap);
    }

    const plan = buildMechanicPriceImportPlan(parsedWorkbook.rows, preSheetSnapshots, manualConfirmations);

    if (!confirmed) {
      res.json({
        ok: true,
        preview: true,
        fileName,
        usedAuthenticatedSheetRead,
        hasCachedOwnerAuth: Boolean(ownerSheetToken),
        totalSheetProducts: preSheetSnapshots.length,
        totalExcelRows: plan.totalExcelRows,
        matchedCount: plan.matchedCount,
        unmatchedCount: plan.unmatchedCount,
        duplicateSkuConflicts: plan.duplicateSkuConflicts,
        missingPricesCount: plan.missingPricesCount,
        itemsToUpdateCount: plan.itemsToUpdateCount,
        itemsToUpdate: plan.itemsToUpdate,
        unmatchedItems: plan.unmatchedItems,
        duplicateSkuItems: plan.duplicateSkuItems,
        missingPriceItems: plan.missingPriceItems,
      });
      return;
    }

    const importId = `IMP-MECH-${Date.now()}-${crypto.randomUUID().slice(0, 6)}`;

    if (plan.itemsToUpdate.length === 0) {
      const emptyReport: StoredMechanicPriceImportReport = {
        importId,
        createdAt: new Date().toISOString(),
        performedBy: req.user?.username || 'owner',
        fileName,
        updated: 0,
        skipped: plan.missingPricesCount,
        unmatched: plan.unmatchedCount,
        failed: plan.duplicateSkuConflicts,
        totalVerified: preSheetSnapshots.length,
        results: [],
        unmatchedItems: plan.unmatchedItems,
        duplicateSkuItems: plan.duplicateSkuItems,
        missingPriceItems: plan.missingPriceItems,
        backups: [],
      };
      rememberMechanicPriceImportReport(emptyReport);
      res.json({
        ok: true,
        preview: false,
        ...emptyReport,
        message: 'No matched rows with valid prices to update.',
      });
      return;
    }

    // Step 1: Create local pre-update backup of existing Mechanic_Price values BEFORE modifying Google Sheets
    const backups = plan.itemsToUpdate.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      productName: item.productName,
      previousMechanicPrice: item.currentMechanicPrice,
      newMechanicPrice: item.newMechanicPrice,
    }));

    const localBackupFileName = `mechanic-price-backup-${importId}.json`;
    const localBackupPath = path.resolve(BACKUPS_DIR, localBackupFileName);
    if (!localBackupPath.startsWith(BACKUPS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid backup destination.' });
      return;
    }
    try {
      fs.writeFileSync(
        localBackupPath,
        JSON.stringify(
          {
            importId,
            createdAt: new Date().toISOString(),
            performedBy: req.user?.username || 'owner',
            sourceFile: fileName,
            totalRows: backups.length,
            rows: backups,
          },
          null,
          2
        ),
        'utf8'
      );
    } catch (backupErr) {
      res.status(500).json({
        ok: false,
        error:
          backupErr instanceof Error
            ? `Aborting import because pre-update backup failed: ${backupErr.message}`
            : 'Aborting import because pre-update backup could not be saved.',
      });
      return;
    }

    // Step 2: Update ONLY Mechanic_Price in Google Sheets in safe chunks of 200 (NEVER triggers Zoho sync)
    const preSnapshotByPid = new Map<string, SheetProductSnapshot>();
    for (const s of preSheetSnapshots) {
      preSnapshotByPid.set(s.Product_ID.trim(), s);
    }

    const batchErrorsByPid = new Map<string, string>();
    let backupFileUrl = '';
    const BATCH_SIZE = 200;

    for (let start = 0; start < plan.itemsToUpdate.length; start += BATCH_SIZE) {
      const chunk = plan.itemsToUpdate.slice(start, start + BATCH_SIZE);
      const updateResp = await callAppsScript<{
        updated?: number;
        backupFileUrl?: string;
        results?: Array<{ productId?: string; sku?: string; ok?: boolean; error?: string }>;
      }>(
        check.url,
        {
          action: 'updateMechanicPricesBatch',
          token: ownerSheetToken,
          createDriveBackup: start === 0,
          items: chunk.map((it) => ({
            productId: it.productId,
            sku: it.sku,
            mechanicPrice: it.newMechanicPrice,
          })),
        },
        45000
      );

      if (!(updateResp.ok === true || updateResp.success === true)) {
        res.status(502).json({
          ok: false,
          error: updateResp.error || 'Failed to update mechanic prices in Google Sheets.',
          localBackupFileName,
        });
        return;
      }

      if (updateResp.backupFileUrl && !backupFileUrl) {
        backupFileUrl = String(updateResp.backupFileUrl);
      }
      if (Array.isArray(updateResp.results)) {
        for (const rowRes of updateResp.results) {
          const rPid = String(rowRes.productId || '').trim();
          if (rPid && rowRes.ok !== true) {
            batchErrorsByPid.set(rPid, rowRes.error || 'Batch update failed for this row.');
          }
        }
      }
    }

    // Step 3: Mandatory authenticated read-back verification from Google Sheets
    let postSnapshots: SheetProductSnapshot[] = [];
    try {
      const verifyResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        { action: 'getOwnerProducts', token: ownerSheetToken },
        30000
      );
      if (!(verifyResp.ok === true || verifyResp.success === true) || !Array.isArray(verifyResp.products)) {
        throw new Error(verifyResp.error || 'Google Sheets read-back verification failed.');
      }
      for (let i = 0; i < verifyResp.products.length; i++) {
        const snap = normalizeSheetProductSnapshot(verifyResp.products[i], i);
        if (snap) postSnapshots.push(snap);
      }
    } catch (verifyErr) {
      res.status(502).json({
        ok: false,
        error:
          verifyErr instanceof Error
            ? `Mechanic prices were written, but Google Sheets read-back verification failed: ${verifyErr.message}`
            : 'Google Sheets read-back verification failed.',
        localBackupFileName,
        backupFileUrl,
      });
      return;
    }

    const verified = verifyMechanicPriceReadback(
      plan.itemsToUpdate,
      preSnapshotByPid,
      postSnapshots,
      batchErrorsByPid
    );

    // Refresh local store.PRODUCTS mirror strictly from Google Sheets snapshot (keeping Zoho_Item_ID intact)
    const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
    store.PRODUCTS = postSnapshots.map((s) => {
      const existing = existingMaps.byId.get(s.Product_ID);
      return {
        Product_ID: s.Product_ID,
        Product_Name: s.Product_Name,
        SKU: s.SKU,
        Category: s.Category,
        ...(s.Brand ? { Brand: s.Brand } : existing?.Brand ? { Brand: existing.Brand } : {}),
        MRP: s.MRP,
        Retail_Price: s.Retail_Price,
        Mechanic_Price: s.Mechanic_Price ?? 0,
        Purchase_Price: s.Purchase_Price ?? 0,
        Current_Stock: s.Current_Stock,
        Minimum_Stock: s.Minimum_Stock,
        Status: s.Status,
        Image_URL: s.Image_URL,
        ...(s.Zoho_Item_ID || existing?.Zoho_Item_ID
          ? { Zoho_Item_ID: s.Zoho_Item_ID || existing?.Zoho_Item_ID }
          : {}),
      };
    });
    saveStore(store);

    const report: StoredMechanicPriceImportReport = {
      importId,
      createdAt: new Date().toISOString(),
      performedBy: req.user?.username || 'owner',
      fileName,
      updated: verified.verifiedUpdatedCount,
      skipped: plan.missingPricesCount,
      unmatched: plan.unmatchedCount,
      failed: verified.verifiedFailedCount + plan.duplicateSkuConflicts,
      totalVerified: postSnapshots.length,
      backupFileUrl: backupFileUrl || undefined,
      localBackupFileName,
      results: verified.results,
      unmatchedItems: plan.unmatchedItems,
      duplicateSkuItems: plan.duplicateSkuItems,
      missingPriceItems: plan.missingPriceItems,
      backups,
    };
    rememberMechanicPriceImportReport(report);

    res.json({
      ok: true,
      preview: false,
      ...report,
    });
  });

  app.get('/api/owner/products/mechanic-price-import/:importId/export', requireAuth(['OWNER']), (req, res) => {
    const importId = String(req.params.importId || '').trim();
    if (!/^IMP-MECH-[A-Za-z0-9_-]{4,64}$/.test(importId)) {
      res.status(400).json({ ok: false, error: 'Invalid import report ID.' });
      return;
    }

    const report = recentMechanicPriceImports.get(importId);
    if (!report) {
      res.status(404).json({ ok: false, error: 'Import report expired or not found. Run a preview/import first.' });
      return;
    }

    const kind = String(req.query.kind || 'result').trim().toLowerCase();
    const format = String(req.query.format || 'xlsx').trim().toLowerCase() === 'csv' ? 'csv' : 'xlsx';

    if (kind === 'backup') {
      const payload = JSON.stringify(
        {
          importId: report.importId,
          createdAt: report.createdAt,
          performedBy: report.performedBy,
          sourceFile: report.fileName,
          count: report.backups.length,
          rows: report.backups,
        },
        null,
        2
      );
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="mechanic-price-backup-${importId}.json"`);
      res.send(payload);
      return;
    }

    const outBuf = buildMechanicPriceReportWorkbookBuffer(report, format);
    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="mechanic-price-import-${importId}.csv"`);
    } else {
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', `attachment; filename="mechanic-price-import-${importId}.xlsx"`);
    }
    res.send(outBuf);
  });

  app.post('/api/owner/upload-image', requireAuth(['OWNER']), async (req, res) => {
    const rawDataUrl = String(req.body?.dataUrl || '').trim();
    const productId = String(req.body?.productId || '').trim();
    const sku = String(req.body?.sku || '').trim();
    const updateSheet = req.body?.updateSheet !== false && req.body?.updateSheet !== 'false';

    const validated = validateProductImageDataUrl(rawDataUrl);
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }

    const { mimeType, ext, buffer, base64Body } = validated;
    const filename = buildProductImageFileName({ productId, ext });
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();

    if (rawUrl) {
      const check = validateAppsScriptUrl(rawUrl);
      if (!check.ok) {
        res.status(400).json({ ok: false, error: check.error });
        return;
      }

      let ownerToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
      if (!ownerToken) {
        ownerToken = await tryEnvAppsScriptOwnerAutoAuth(check.url);
      }
      if (!ownerToken) {
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          error:
            'Google Sheets Owner authentication is required to store product images permanently in Google Drive (KMS_PRODUCT_IMAGES). Please authenticate in Owner Settings.',
        });
        return;
      }

      try {
        const uploadResp = await callAppsScript<{
          imageUrl?: string;
          fileId?: string;
          folderId?: string;
          folderName?: string;
          fileName?: string;
          productId?: string;
          sheetUpdated?: boolean;
        }>(
          check.url,
          {
            action: 'uploadProductImage',
            token: ownerToken,
            productId,
            sku,
            fileName: filename,
            mimeType,
            imageBase64: base64Body,
            updateSheet: Boolean(productId && updateSheet),
          },
          35000
        );

        if (!(uploadResp.ok === true || uploadResp.success === true) || !uploadResp.imageUrl) {
          const errText = uploadResp.error || 'Google Drive upload via Apps Script failed.';
          if (/unauthorized|expired|session|invalid.*token|authentication required/i.test(errText)) {
            invalidateCachedAppsScriptToken(check.url.toString(), undefined, 'OWNER');
            res.status(428).json({
              ok: false,
              sheetsAuthRequired: true,
              error: 'Google Sheets Owner session expired. Please authenticate again and retry the upload.',
            });
            return;
          }
          if (/not found/i.test(errText)) {
            res.status(404).json({ ok: false, error: errText });
            return;
          }
          res.status(502).json({ ok: false, error: errText });
          return;
        }

        const permanentImageUrl = sanitizeImageUrl(uploadResp.imageUrl);
        if (!permanentImageUrl) {
          res.status(502).json({ ok: false, error: 'Google Apps Script returned an invalid image URL.' });
          return;
        }

        invalidateOwnerProductsSyncCache(check.url.toString());

        let updatedProduct: ProductRecord | undefined;
        if (productId) {
          const latestStore = loadStore();
          const idx = latestStore.PRODUCTS.findIndex(
            (p) => p.Product_ID === productId || p.Product_ID.toUpperCase() === productId.toUpperCase()
          );
          if (idx !== -1) {
            const targetProd = latestStore.PRODUCTS[idx];
            latestStore.PRODUCTS[idx] = {
              ...targetProd,
              Image_URL: permanentImageUrl,
            };
            saveStore(latestStore);
            updatedProduct = latestStore.PRODUCTS[idx];

            // Best-effort sync of image to Zoho Books if linked; Google Drive URL remains canonical in Google Sheets
            if (targetProd.Zoho_Item_ID) {
              try {
                const { token, apiBase, orgId } = await ensureValidZohoAccessToken(latestStore);
                await uploadZohoItemImage(apiBase, orgId, token, targetProd.Zoho_Item_ID, rawDataUrl);
              } catch {
                // Keep permanent Google Drive URL regardless of optional Zoho image push
              }
            }
          }
        }

        res.json({
          ok: true,
          imageUrl: permanentImageUrl,
          fileId: String(uploadResp.fileId || ''),
          folderName: String(uploadResp.folderName || 'KMS_PRODUCT_IMAGES'),
          fileName: String(uploadResp.fileName || filename),
          sheetUpdated: Boolean(uploadResp.sheetUpdated),
          storage: 'google_drive',
          ...(updatedProduct ? { product: updatedProduct } : {}),
        });
        return;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to upload photo to Google Drive.';
        res.status(502).json({ ok: false, error: msg });
        return;
      }
    }

    // Standalone mode fallback when Apps Script URL is not configured
    const targetProductIdx = productId
      ? store.PRODUCTS.findIndex(
          (p) => p.Product_ID === productId || p.Product_ID.toUpperCase() === productId.toUpperCase()
        )
      : -1;
    if (productId && updateSheet && targetProductIdx === -1) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }

    const safePid = sanitizeProductImageBaseId(productId);
    if (safePid) {
      for (const oldExt of ['jpg', 'jpeg', 'png', 'webp']) {
        const oldPath = path.resolve(UPLOADS_DIR, `${safePid}.${oldExt}`);
        if (oldPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(oldPath)) {
          try {
            fs.unlinkSync(oldPath);
          } catch {
            // Non-fatal cleanup
          }
        }
      }
    }

    const targetPath = path.resolve(UPLOADS_DIR, filename);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid file destination.' });
      return;
    }
    fs.writeFileSync(targetPath, buffer);
    const imageUrl = `/uploads/${filename}`;

    if (targetProductIdx !== -1) {
      store.PRODUCTS[targetProductIdx] = {
        ...store.PRODUCTS[targetProductIdx],
        Image_URL: imageUrl,
      };
      saveStore(store);
      invalidateOwnerProductsSyncCache();
      res.json({
        ok: true,
        imageUrl,
        fileName: filename,
        sheetUpdated: false,
        storage: 'local_uploads',
        product: store.PRODUCTS[targetProductIdx],
      });
      return;
    }

    res.json({ ok: true, imageUrl, fileName: filename, sheetUpdated: false, storage: 'local_uploads' });
  });

  function validateAppsScriptUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; error: string } {
    const res = validateAndNormalizeAppsScriptUrl(rawUrl);
    if (!res.ok) return res;
    return { ok: true, url: res.url };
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
    init: RequestInit = {},
    timeoutMs = 15000
  ): Promise<T & AppsScriptJsonResponse> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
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
            `Apps Script returned "${parsed.error}". Your deployed script needs the updated Code.gs (v4.1) for authenticated endpoints (getOwnerProducts, getMechanicProducts, updateMechanicPricesBatch, updateProductsCategoryBatch, syncProductsBatch). Click "Copy Code.gs", paste it in Extensions > Apps Script, Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.`,
        };
      }

      return parsed;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        throw new Error(`Google Apps Script request timed out after ${Math.round(timeoutMs / 1000)} seconds.`);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function callAppsScriptGet<T extends Record<string, unknown>>(
    baseUrl: URL,
    action: 'health' | 'products' | 'search' | 'authStatus',
    extraParams: Record<string, string> = {},
    timeoutMs = 15000
  ): Promise<T & AppsScriptJsonResponse> {
    const apiUrl = buildAppsScriptApiUrl(baseUrl, action, extraParams);
    return fetchAppsScriptJson<T>(apiUrl, { method: 'GET' }, timeoutMs);
  }

  async function callAppsScript<T extends Record<string, unknown>>(
    url: URL,
    payload: Record<string, unknown>,
    timeoutMs = 15000
  ): Promise<T & AppsScriptJsonResponse> {
    return fetchAppsScriptJson<T>(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      timeoutMs
    );
  }

  async function tryEnvAppsScriptOwnerAutoAuth(url: URL): Promise<string> {
    const envUser = String(process.env.APPS_SCRIPT_OWNER_USERNAME || '').trim();
    const envPass = String(process.env.APPS_SCRIPT_OWNER_PASSWORD || '');
    if (!envUser || !envPass) return '';
    const urlKey = getNormalizedAppsScriptKey(url.toString());
    const attemptKey = `${urlKey}|${envUser.toLowerCase()}`;
    if (rejectedEnvAppsScriptAuthKeys.has(attemptKey)) return '';
    try {
      const loginResp = await callAppsScript<{
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        user?: { username?: string };
        error?: string;
      }>(
        url,
        {
          action: 'login',
          username: envUser,
          password: envPass,
          expectedRole: 'OWNER',
          skipProducts: true,
        },
        12000
      );
      const token = String(loginResp.token || loginResp.sessionToken || loginResp.accessToken || '').trim();
      if ((loginResp.ok === true || loginResp.success === true) && token) {
        const verifiedUser = String(loginResp.user?.username || envUser).trim().toLowerCase();
        cacheAppsScriptToken(url.toString(), verifiedUser, 'OWNER', token);
        return token;
      }
      if (loginResp.error && /invalid username|password|unauthorized|role/i.test(loginResp.error)) {
        rejectedEnvAppsScriptAuthKeys.add(attemptKey);
      }
    } catch {
      // Non-fatal; caller surfaces clear auth required message
    }
    return '';
  }

  interface ExistingProductLookupMaps {
    byId: Map<string, ProductRecord>;
    bySkuUnique: Map<string, ProductRecord>;
    skuCounts: Map<string, number>;
  }

  function buildExistingProductLookupMaps(products: ProductRecord[]): ExistingProductLookupMaps {
    const byId = new Map<string, ProductRecord>();
    const skuCounts = new Map<string, number>();
    const bySkuFirst = new Map<string, ProductRecord>();
    for (const p of products) {
      if (p.Product_ID) byId.set(String(p.Product_ID).trim(), p);
      const sKey = String(p.SKU || '').trim().toUpperCase();
      if (sKey) {
        skuCounts.set(sKey, (skuCounts.get(sKey) || 0) + 1);
        if (!bySkuFirst.has(sKey)) bySkuFirst.set(sKey, p);
      }
    }
    const bySkuUnique = new Map<string, ProductRecord>();
    for (const [sKey, count] of skuCounts.entries()) {
      if (count === 1) {
        const match = bySkuFirst.get(sKey);
        if (match) bySkuUnique.set(sKey, match);
      }
    }
    return { byId, bySkuUnique, skuCounts };
  }

  function normalizeSheetProductRow(
    raw: Record<string, unknown>,
    idx: number,
    existingLookup: ExistingProductLookupMaps | Map<string, ProductRecord>
  ): ProductRecord | null {
    const normKey = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
    const pickField = (keys: string[]): unknown => {
      for (const k of keys) {
        if (raw[k] !== undefined && raw[k] !== null && String(raw[k]).trim() !== '') {
          return raw[k];
        }
      }
      const rawKeys = Object.keys(raw);
      for (const k of keys) {
        const target = normKey(k);
        for (const rk of rawKeys) {
          if (normKey(rk) === target && raw[rk] !== undefined && raw[rk] !== null && String(raw[rk]).trim() !== '') {
            return raw[rk];
          }
        }
      }
      return undefined;
    };

    const rawId = String(pickField(['Product_ID', 'productId', 'product_id', 'Product ID']) || '').trim();
    const rawName = String(pickField(['Product_Name', 'productName', 'product_name', 'Product Name']) || '').trim();
    const sku = String(pickField(['SKU', 'sku']) || '').trim();
    const name = rawName || rawId;
    if (!name && !sku) return null;

    const skuKey = sku.toUpperCase();
    const existing =
      existingLookup instanceof Map
        ? skuKey
          ? existingLookup.get(skuKey)
          : undefined
        : (rawId ? existingLookup.byId.get(rawId) : undefined) ||
          (!rawId && skuKey ? existingLookup.bySkuUnique.get(skuKey) : undefined);

    const parseSheetNum = (v: unknown): number | null => {
      if (v === '' || v === null || v === undefined) return null;
      const n = typeof v === 'number' ? v : Number(String(v).replace(/[₹,\s]/g, '').trim());
      return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : null;
    };

    const resolvePriceField = (keys: string[], fallback: number): number => {
      const parsed = parseSheetNum(pickField(keys));
      if (parsed !== null && parsed > 0) return parsed;
      if (fallback > 0) return fallback;
      return parsed ?? 0;
    };

    const mrp = resolvePriceField(['MRP', 'mrp', 'Max Retail Price'], existing?.MRP ?? 0);
    const retailPrice = resolvePriceField(['Retail_Price', 'retailPrice', 'retail_price', 'Retail Price'], existing?.Retail_Price ?? 0);
    const mechanicPrice = resolvePriceField(['Mechanic_Price', 'mechanicPrice', 'mechanic_price', 'Mechanic Price'], existing?.Mechanic_Price ?? 0);
    const purchasePrice = resolvePriceField(['Purchase_Price', 'purchasePrice', 'purchase_price', 'Purchase Price'], existing?.Purchase_Price ?? 0);

    const currentStock = Math.max(0, Math.floor(parseSheetNum(pickField(['Current_Stock', 'currentStock', 'current_stock', 'Current Stock'])) ?? existing?.Current_Stock ?? 0));
    const minimumStock = Math.max(0, Math.floor(parseSheetNum(pickField(['Minimum_Stock', 'minimumStock', 'minimum_stock', 'Minimum Stock'])) ?? existing?.Minimum_Stock ?? 5));
    const rawStatus = String(pickField(['Status', 'status']) || 'ACTIVE').trim().toUpperCase();
    const status: 'ACTIVE' | 'INACTIVE' = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    const brand = String(pickField(['Brand', 'brand']) || existing?.Brand || '').trim();
    const category = String(pickField(['Category', 'category']) || existing?.Category || 'General').trim() || 'General';
    const sheetZohoItemId = String(
      pickField(['Zoho_Item_ID', 'zohoItemId', 'zoho_item_id', 'Zoho Item ID']) || existing?.Zoho_Item_ID || ''
    ).trim();
    return {
      Product_ID:
        rawId ||
        existing?.Product_ID ||
        `PRD-${(sku || `ROW-${idx + 1}`).replace(/[^a-zA-Z0-9_-]/g, '')}`,
      Product_Name: name || sku,
      SKU: sku,
      Category: category,
      ...(brand ? { Brand: brand } : {}),
      MRP: mrp,
      Retail_Price: retailPrice,
      Mechanic_Price: mechanicPrice,
      Purchase_Price: purchasePrice,
      Current_Stock: currentStock,
      Minimum_Stock: minimumStock,
      Status: status,
      Image_URL: sanitizeImageUrl(
        String(pickField(['Image_URL', 'imageUrl', 'image_url', 'Image URL']) || existing?.Image_URL || ''),
        name || sku,
        category,
        sku || rawId
      ),
      ...(sheetZohoItemId ? { Zoho_Item_ID: sheetZohoItemId } : {}),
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

  app.get('/api/owner/sheets-auth/status', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (!rawUrl) {
      res.json({ ok: true, connected: false, username: '', expiresAt: 0, appsScriptUrl: '' });
      return;
    }
    const status = getPersistedAppsScriptSessionStatus({
      store,
      rawUrl,
      role: 'OWNER',
      encryptionSecret: getSheetEncryptionSecret(),
    });
    const hasRamToken = Boolean(getCachedAppsScriptToken(rawUrl, 'OWNER'));
    res.json({
      ok: true,
      connected: status.active || hasRamToken,
      username: status.username,
      expiresAt: status.expiresAt,
      appsScriptUrl: status.urlKey || rawUrl,
      cachedProductCount: store.PRODUCTS.length,
    });
  });

  app.post('/api/owner/sheets-auth', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const sheetUsername = String(req.body?.username || '').trim();
    const sheetPassword = String(req.body?.password || '');

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    if (!sheetUsername || !sheetPassword) {
      res.status(400).json({ ok: false, error: 'Google Sheet Owner username and password are required.' });
      return;
    }

    try {
      type SheetLoginResp = AppsScriptJsonResponse & {
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        user?: { userId?: string; username?: string; fullName?: string; role?: string };
      };
      let loginResp = await callAppsScript<SheetLoginResp>(
        check.url,
        {
          action: 'login',
          username: sheetUsername,
          password: sheetPassword,
          expectedRole: 'OWNER',
          skipProducts: true,
        },
        15000
      );
      let sheetToken = String(loginResp.token || loginResp.sessionToken || loginResp.accessToken || '').trim();
      if ((!(loginResp.ok || loginResp.success) || !sheetToken) && sheetUsername !== sheetUsername.toLowerCase()) {
        const lowerAttempt = await callAppsScript<SheetLoginResp>(
          check.url,
          {
            action: 'login',
            username: sheetUsername.toLowerCase(),
            password: sheetPassword,
            expectedRole: 'OWNER',
            skipProducts: true,
          },
          15000
        );
        const lowerToken = String(lowerAttempt.token || lowerAttempt.sessionToken || lowerAttempt.accessToken || '').trim();
        if ((lowerAttempt.ok || lowerAttempt.success) && lowerToken) {
          loginResp = lowerAttempt;
          sheetToken = lowerToken;
        }
      }

      if (!(loginResp.ok === true || loginResp.success === true) || !sheetToken) {
        res.status(400).json({
          ok: false,
          error:
            loginResp.error ||
            'Google Sheet Owner authentication failed. Verify the Owner username and password in your Google Sheet USERS tab.',
        });
        return;
      }

      const verifiedUser = String(loginResp.user?.username || sheetUsername).trim().toLowerCase();
      cacheAppsScriptToken(check.url.toString(), verifiedUser, 'OWNER', sheetToken);

      // Verify getOwnerProducts works immediately and load private Purchase_Price + Mechanic_Price safely
      const ownerProdsResp = await callAppsScript<{
        products?: Array<Record<string, unknown>>;
        total?: number;
      }>(check.url, { action: 'getOwnerProducts', token: sheetToken, bypassCache: true }, 25000);

      if (!(ownerProdsResp.ok === true || ownerProdsResp.success === true) || !Array.isArray(ownerProdsResp.products)) {
        res.status(502).json({
          ok: false,
          error: ownerProdsResp.error || 'Authenticated login succeeded, but getOwnerProducts failed.',
        });
        return;
      }

      const latestStore = loadStore();
      const existingMaps = buildExistingProductLookupMaps(latestStore.PRODUCTS);
      const normalized = ownerProdsResp.products
        .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
        .filter((p): p is ProductRecord => p !== null);

      latestStore.PRODUCTS = normalized;
      if (!latestStore.SETTINGS.appsScriptUrl) {
        latestStore.SETTINGS.appsScriptUrl = check.url.toString();
      }
      saveStore(latestStore);
      invalidateOwnerProductsSyncCache(check.url.toString());

      res.json({
        ok: true,
        connected: true,
        username: verifiedUser,
        expiresAt: extractAppsScriptTokenExpiry(sheetToken),
        totalProducts: normalized.length,
        withPurchasePrice: normalized.filter((p) => p.Purchase_Price > 0).length,
        withMechanicPrice: normalized.filter((p) => p.Mechanic_Price > 0).length,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script authentication endpoint.',
      });
    }
  });

  app.delete('/api/owner/sheets-auth', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (rawUrl) {
      invalidateCachedAppsScriptToken(rawUrl, undefined, 'OWNER');
      invalidateOwnerProductsSyncCache(rawUrl);
    } else {
      cachedSheetOwnerTokens.clear();
      clearPersistedAppsScriptTokens({
        storePath: STORE_PATH,
        loadLatestStore: loadStore,
        role: 'OWNER',
      });
      invalidateOwnerProductsSyncCache();
    }
    res.json({ ok: true, connected: false });
  });

  app.post('/api/owner/test-sheets', requireAuth(['OWNER']), async (req, res) => {
    const initialStore = loadStore();
    const persistedUrl = String(initialStore.SETTINGS.appsScriptUrl || '').trim();
    const requestedUrl =
      typeof req.body?.appsScriptUrl === 'string' ? req.body.appsScriptUrl.trim() : '';
    const rawUrl = requestedUrl || persistedUrl;
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const testedUrl = check.url.toString();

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

        // Probe actual Owner auth capability (supports both v4.0 ownerExists and v4.1 ownerConfigured)
        let authSupported = false;
        let ownerConfigured = false;
        let authNote = '';
        try {
          let authResp = await callAppsScriptGet<{ ownerConfigured?: boolean; ownerExists?: boolean }>(
            check.url,
            'authStatus'
          );
          if (!(authResp.ok === true || authResp.success === true)) {
            authResp = await callAppsScript<{ ownerConfigured?: boolean; ownerExists?: boolean }>(
              check.url,
              { action: 'authStatus' }
            );
          }
          if (authResp.ok === true || authResp.success === true) {
            authSupported = true;
            ownerConfigured = Boolean(authResp.ownerConfigured ?? authResp.ownerExists);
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

        // Initialize authoritative setting only if none was saved yet (never silently overwrite saved URL with stale draft)
        let activeSavedUrl = loadStore().SETTINGS.appsScriptUrl;
        if (!activeSavedUrl) {
          const saved = saveAuthoritativeSettings({
            storePath: STORE_PATH,
            loadLatestStore: loadStore,
            appsScriptUrl: testedUrl,
          });
          if (saved.ok) {
            activeSavedUrl = saved.settings.appsScriptUrl;
          }
        }

        const ownerSessionActive = Boolean(getCachedAppsScriptToken(testedUrl, 'OWNER'));
        res.json({
          ok: true,
          mode: 'api_v3',
          message: healthData.message || 'KMS AUTO TRADERS API connected',
          version: healthData.version || '',
          totalProducts,
          authSupported,
          ownerConfigured,
          ownerSessionActive,
          authNote: authNote || undefined,
          capabilities: {
            health: true,
            readProducts: true,
            authStatus: authSupported,
            ownerAuth: authSupported,
          },
          appsScriptUrl: testedUrl,
          savedAppsScriptUrl: activeSavedUrl,
        });
        return;
      }

      // Fallback for POST-based Code.gs deployments if ?page=api&action=health returned an action error
      if (healthData.error && /invalid (api )?action|unknown action/i.test(healthData.error)) {
        const statusData = await callAppsScript<{ ownerConfigured?: boolean; ownerExists?: boolean; version?: string }>(
          check.url,
          { action: 'authStatus' }
        );
        if (statusData.ok === true || statusData.success === true) {
          let activeSavedUrl = loadStore().SETTINGS.appsScriptUrl;
          if (!activeSavedUrl) {
            const saved = saveAuthoritativeSettings({
              storePath: STORE_PATH,
              loadLatestStore: loadStore,
              appsScriptUrl: testedUrl,
            });
            if (saved.ok) {
              activeSavedUrl = saved.settings.appsScriptUrl;
            }
          }
          res.json({
            ok: true,
            mode: 'code_gs',
            version: statusData.version || '',
            authSupported: true,
            ownerConfigured: Boolean(statusData.ownerConfigured ?? statusData.ownerExists),
            ownerSessionActive: Boolean(getCachedAppsScriptToken(testedUrl, 'OWNER')),
            capabilities: {
              health: true,
              readProducts: true,
              authStatus: true,
              ownerAuth: true,
            },
            appsScriptUrl: testedUrl,
            savedAppsScriptUrl: activeSavedUrl,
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
    const initialStore = loadStore();
    const persistedUrl = String(initialStore.SETTINGS.appsScriptUrl || '').trim();
    const requestedUrl =
      typeof req.body?.appsScriptUrl === 'string' ? req.body.appsScriptUrl.trim() : '';
    const rawUrl = requestedUrl || persistedUrl;
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const pulledUrl = check.url.toString();

    try {
      let rawProducts: Array<Record<string, unknown>> | null = null;
      let ownerToken = getCachedAppsScriptToken(pulledUrl, 'OWNER');

      const sheetUser = String(req.body?.sheetUsername || req.body?.username || '').trim();
      const sheetPass = String(req.body?.sheetPassword || req.body?.password || '');
      if (sheetUser && sheetPass) {
        const loginResp = await callAppsScript<{ token?: string; sessionToken?: string; error?: string }>(
          check.url,
          {
            action: 'login',
            username: sheetUser,
            password: sheetPass,
            expectedRole: 'OWNER',
            skipProducts: true,
          },
          15000
        );
        const tok = String(loginResp.token || loginResp.sessionToken || '').trim();
        if (!(loginResp.ok || loginResp.success) || !tok) {
          res.status(428).json({
            ok: false,
            sheetsAuthRequired: true,
            error: loginResp.error || 'Google Sheet Owner authentication failed.',
          });
          return;
        }
        ownerToken = tok;
        cacheAppsScriptToken(pulledUrl, sheetUser, 'OWNER', ownerToken);
      } else if (!ownerToken) {
        ownerToken = await tryEnvAppsScriptOwnerAutoAuth(check.url);
      }

      let authErrReason = '';
      if (ownerToken) {
        const authResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          { action: 'getOwnerProducts', token: ownerToken, bypassCache: true },
          30000
        );
        if ((authResp.success === true || authResp.ok === true) && Array.isArray(authResp.products)) {
          rawProducts = authResp.products;
        } else {
          authErrReason = authResp.error || 'Apps Script getOwnerProducts failed.';
          if (authResp.error && /unauthorized|expired|session|invalid.*token|authentication required/i.test(authResp.error)) {
            invalidateCachedAppsScriptToken(pulledUrl, undefined, 'OWNER');
          }
        }
      } else {
        authErrReason = 'Google Sheets Owner authentication is not active in this server session.';
      }

      if (!rawProducts) {
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          error:
            `${authErrReason} Authenticate with your Google Sheet Owner credentials before pulling products so Purchase_Price and Mechanic_Price are preserved.`,
        });
        return;
      }

      const store = loadStore();
      const existingLookup = buildExistingProductLookupMaps(store.PRODUCTS);

      let imported = 0;
      let updated = 0;
      let skipped = 0;

      for (let i = 0; i < rawProducts.length; i++) {
        const normalized = normalizeSheetProductRow(rawProducts[i], i, existingLookup);
        if (!normalized) {
          skipped++;
          continue;
        }
        const pidKey = normalized.Product_ID.trim();
        const skuKey = normalized.SKU.trim().toUpperCase();
        let idx = store.PRODUCTS.findIndex((p) => p.Product_ID.trim() === pidKey);
        if (idx === -1 && !rawProducts[i].Product_ID && skuKey && existingLookup.skuCounts.get(skuKey) === 1) {
          idx = store.PRODUCTS.findIndex((p) => p.SKU.trim().toUpperCase() === skuKey);
        }
        if (idx >= 0) {
          store.PRODUCTS[idx] = normalized;
          updated++;
        } else {
          store.PRODUCTS.push(normalized);
          imported++;
        }
        existingLookup.byId.set(pidKey, normalized);
      }

      saveStore(store);
      invalidateOwnerProductsSyncCache(pulledUrl);

      let activeSavedUrl = loadStore().SETTINGS.appsScriptUrl;
      if (!activeSavedUrl) {
        const saved = saveAuthoritativeSettings({
          storePath: STORE_PATH,
          loadLatestStore: loadStore,
          appsScriptUrl: pulledUrl,
        });
        if (saved.ok) {
          activeSavedUrl = saved.settings.appsScriptUrl;
        }
      }

      res.json({
        ok: true,
        total: rawProducts.length,
        imported,
        updated,
        skipped,
        appsScriptUrl: pulledUrl,
        savedAppsScriptUrl: activeSavedUrl,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to pull products from Google Apps Script.',
      });
    }
  });

  /* ---------- DEDICATED AUTHORITATIVE MRP RECOVERY WORKFLOW ---------- */

  app.post('/api/owner/products/recover-mrp/preview', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const sheetCreds = req.body?.sheetCredentials || {};
    const rawUrl = String(sheetCreds.appsScriptUrl || req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const sheetUsername = String(sheetCreds.username || req.body?.username || '').trim();
    const sheetPassword = String(sheetCreds.password || req.body?.password || '');
    const expectedCount = Math.max(1, Number(req.body?.expectedProductCount || 448));

    if (!rawUrl) {
      res.status(400).json({
        ok: false,
        error: 'Google Apps Script URL is not configured. Configure it in Users & Settings first.',
      });
      return;
    }

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }

    let ownerToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER', sheetUsername);

    if (sheetUsername && sheetPassword) {
      try {
        const loginResp = await callAppsScript<{
          token?: string;
          sessionToken?: string;
          accessToken?: string;
          data?: { token?: string; sessionToken?: string };
          error?: string;
        }>(check.url, {
          action: 'login',
          username: sheetUsername.toLowerCase(),
          password: sheetPassword,
          expectedRole: 'OWNER',
        });
        const extractedToken = String(
          loginResp.token ||
            loginResp.sessionToken ||
            loginResp.accessToken ||
            loginResp.data?.token ||
            loginResp.data?.sessionToken ||
            ''
        ).trim();

        if (!(loginResp.ok === true || loginResp.success === true) || !extractedToken) {
          res.status(401).json({
            ok: false,
            error:
              loginResp.error ||
              'Google Sheet Owner authentication failed. Enter valid credentials from your Google Sheet USERS tab.',
          });
          return;
        }
        ownerToken = extractedToken;
        cacheAppsScriptToken(check.url.toString(), sheetUsername, 'OWNER', ownerToken);
      } catch (authErr) {
        res.status(502).json({
          ok: false,
          error: authErr instanceof Error ? authErr.message : 'Google Sheet Owner login connection failed.',
        });
        return;
      }
    }

    if (!ownerToken) {
      res.status(401).json({
        ok: false,
        error:
          'Google Sheet Owner credentials (username and password) are required to authenticate and retrieve full product records for MRP recovery.',
      });
      return;
    }

    // Retrieve all products strictly through authenticated getOwnerProducts
    try {
      const authResp = await callAppsScript<{
        products?: Array<Record<string, unknown>>;
        error?: string;
      }>(
        check.url,
        { action: 'getOwnerProducts', token: ownerToken },
        30000
      );

      if (!(authResp.ok === true || authResp.success === true) || !Array.isArray(authResp.products)) {
        if (authResp.error && /unauthorized|expired|session/i.test(authResp.error)) {
          invalidateCachedAppsScriptToken(check.url.toString(), sheetUsername);
        }
        res.status(502).json({
          ok: false,
          error:
            authResp.error ||
            'Apps Script "getOwnerProducts" failed. Ensure Code.gs v4.1 is deployed in your Google Sheet.',
        });
        return;
      }

      const sheetProducts = authResp.products;

      // Verify completeness: must return all expected products
      if (sheetProducts.length < expectedCount) {
        res.status(400).json({
          ok: false,
          error: `Incomplete Google Sheets response: expected at least ${expectedCount} products, but received ${sheetProducts.length}. Stopping recovery to prevent partial data corruption.`,
          receivedCount: sheetProducts.length,
          expectedCount,
        });
        return;
      }

      // Build read-only preview plan with strict validation
      const plan = buildMrpRecoveryPlan(store.PRODUCTS, sheetProducts, {
        sourceMethod: 'getOwnerProducts',
        expectedCount,
      });

      rememberMrpRecoveryPreview(plan);
      res.json(plan);
    } catch (fetchErr) {
      res.status(502).json({
        ok: false,
        error: fetchErr instanceof Error ? fetchErr.message : 'Failed to retrieve products from Google Apps Script.',
      });
    }
  });

  app.post('/api/owner/products/recover-mrp/apply', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const confirmed = req.body?.confirmed === true;
    const previewId = String(req.body?.previewId || '').trim();

    if (!confirmed) {
      res.status(400).json({
        ok: false,
        error: 'Explicit Owner confirmation (confirmed: true) is required before applying MRP recovery.',
      });
      return;
    }

    if (!previewId) {
      res.status(400).json({
        ok: false,
        error: 'Preview ID (previewId) is required. Run MRP recovery preview first.',
      });
      return;
    }

    const previewEntry = recentMrpRecoveryPreviews.get(previewId);
    if (!previewEntry) {
      res.status(400).json({
        ok: false,
        error: 'MRP recovery preview has expired or was not found. Please run a fresh preview before applying.',
      });
      return;
    }

    const store = loadStore();
    const result = applyMrpRecovery({
      products: store.PRODUCTS,
      plan: previewEntry.plan,
      backupsDir: BACKUPS_DIR,
      performedBy: req.user?.username || 'owner',
      confirmed: true,
      saveStoreFn: () => saveStore(store),
      loadStoreFn: () => loadStore().PRODUCTS,
    });

    if (!result.ok) {
      res.status(400).json(result);
      return;
    }

    // Invalidate used preview
    recentMrpRecoveryPreviews.delete(previewId);

    res.json(result);
  });

  app.post('/api/owner/products/recover-mrp/rollback', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const confirmed = req.body?.confirmed === true;
    const backupIdOrFile = String(req.body?.backupId || req.body?.backupFileName || '').trim();

    if (!confirmed) {
      res.status(400).json({
        ok: false,
        error: 'Explicit Owner confirmation (confirmed: true) is required before rolling back MRP recovery.',
      });
      return;
    }

    if (!backupIdOrFile) {
      res.status(400).json({
        ok: false,
        error: 'Backup ID or backup file name is required for rollback.',
      });
      return;
    }

    const store = loadStore();
    const result = rollbackMrpRecovery({
      products: store.PRODUCTS,
      backupIdOrFile,
      backupsDir: BACKUPS_DIR,
      confirmed: true,
      saveStoreFn: () => saveStore(store),
      loadStoreFn: () => loadStore().PRODUCTS,
    });

    if (!result.ok) {
      res.status(400).json(result);
      return;
    }

    res.json(result);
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

    const batchResolution = resolveBatchProductsPayload(req.body, store.PRODUCTS, {
      allowStoreFallback: true,
    });
    if (!batchResolution.ok) {
      res.status(400).json({
        ok: false,
        error: batchResolution.error,
        errorCode: batchResolution.errorCode,
      });
      return;
    }

    // Initialize authoritative setting only if none was stored yet (never silently overwrite newer saved URL)
    if (!store.SETTINGS.appsScriptUrl) {
      saveAuthoritativeSettings({
        storePath: STORE_PATH,
        loadLatestStore: loadStore,
        appsScriptUrl: parsedUrl.toString(),
      });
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

        let statusData = await callAppsScript<{ ownerConfigured?: boolean; ownerExists?: boolean }>(parsedUrl, {
          action: 'authStatus',
        }).catch(() => ({ ok: false, success: false } as AppsScriptJsonResponse & { ownerConfigured?: boolean; ownerExists?: boolean }));

        if (!(statusData.ok || statusData.success)) {
          try {
            statusData = await callAppsScriptGet<{ ownerConfigured?: boolean; ownerExists?: boolean }>(parsedUrl, 'authStatus');
          } catch {
            // Ignore GET authStatus fallback errors
          }
        }

        const sheetOwnerReady = Boolean(statusData.ownerConfigured ?? statusData.ownerExists);
        if ((statusData.ok || statusData.success) && !sheetOwnerReady) {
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
              'Apps Script login did not return a session token. Click "Copy Code.gs", paste v4.1 in Extensions > Apps Script, Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.'
            );
            return;
          }
          if (/not found|no user|does not exist|no account/i.test(loginErr)) {
            failSync(
              401,
              `Google Sheet login failed ("${loginErr}"). No active Owner account matching "${sheetUsername}" was found in your Google Sheet USERS tab. Check the exact Username in the USERS tab of your Google Sheet (or delete old/blank rows in USERS and redeploy Code.gs v4.1 via "Copy Code.gs" so KMS creates your Owner account automatically).`
            );
            return;
          }
          const safeKeys = Object.keys(loginData || {}).filter((k) => !/token|secret|password/i.test(k));
          const detail = loginErr
            ? loginErr
            : safeKeys.length > 0
              ? `Google Sheet Owner login failed (Apps Script returned keys: ${safeKeys.join(', ')}). Check the username/password in your Google Sheet USERS tab or redeploy Code.gs v4.1.`
              : 'Google Sheet Owner login failed. Check the username/password in your Google Sheet USERS tab.';
          failSync(401, detail);
          return;
        }
      }

      if (sheetToken) {
        cacheAppsScriptToken(parsedUrl.toString(), sheetUsername, 'OWNER', sheetToken);
      }

      const rawTestLimit = Number(req.body?.testLimit || 0);
      const testLimit = Number.isFinite(rawTestLimit) && rawTestLimit > 0 ? Math.floor(rawTestLimit) : 0;

      const sourceProducts: Array<Record<string, unknown>> = batchResolution.products;

      const readStr = (obj: Record<string, unknown>, keys: string[]): string => {
        for (const k of keys) {
          const v = obj[k];
          if (v !== undefined && v !== null) {
            const s = String(v).trim();
            if (s !== '') return s;
          }
        }
        return '';
      };

      const hasPendingLocalPhoto = (obj: Record<string, unknown>): boolean => {
        const img = readStr(obj, ['Image_URL', 'image_url', 'imageUrl']);
        return Boolean(img && (img.startsWith('/uploads/') || img.startsWith('/src/assets/images/')));
      };

      let targetProducts = sourceProducts;
      if (testLimit > 0 && sourceProducts.length > testLimit) {
        const withLocalPhoto = sourceProducts.filter(hasPendingLocalPhoto);
        const withoutLocalPhoto = sourceProducts.filter((p) => !hasPendingLocalPhoto(p));
        targetProducts = [...withLocalPhoto, ...withoutLocalPhoto].slice(0, testLimit);
      }

      const validationErrors: string[] = [];
      const validatedItems: Array<{
        raw: Record<string, unknown>;
        storeProd: ProductRecord | undefined;
        pid: string;
        sku: string;
        name: string;
        imageUrl: string;
      }> = [];

      const storeByPid = new Map<string, ProductRecord>();
      for (const sp of store.PRODUCTS) {
        if (sp.Product_ID) storeByPid.set(String(sp.Product_ID).trim(), sp);
      }

      for (let i = 0; i < targetProducts.length; i++) {
        const item = targetProducts[i] || {};
        const pid = readStr(item, ['Product_ID', 'product_id', 'productId']);
        const sku = readStr(item, ['SKU', 'sku', 'Sku']);
        const name = readStr(item, ['Product_Name', 'product_name', 'productName', 'Name', 'name']);

        if (!pid || !sku) {
          const missingLabel = !pid && !sku ? 'Product_ID and SKU' : !pid ? 'Product_ID' : 'SKU';
          validationErrors.push(
            `Row ${i + 1} (${name || sku || pid || 'Unnamed Product'}): Missing ${missingLabel}.`
          );
          continue;
        }

        validatedItems.push({
          raw: item,
          storeProd: storeByPid.get(pid),
          pid,
          sku,
          name: name || pid,
          imageUrl: readStr(item, ['Image_URL', 'image_url', 'imageUrl']),
        });
      }

      if (validatedItems.length === 0) {
        failSync(
          400,
          validationErrors[0] || 'All products in batch are missing Product_ID or SKU.'
        );
        return;
      }

      let uploadedImages = 0;
      const imageErrors: string[] = [];

      const imageCandidates: Array<{
        entry: (typeof validatedItems)[number];
        localFile: string;
        ext: string;
        mimeType: string;
      }> = [];

      for (const entry of validatedItems) {
        const imgUrl = entry.imageUrl;
        if (imgUrl && (imgUrl.startsWith('/uploads/') || imgUrl.startsWith('/src/assets/images/'))) {
          const baseDir = imgUrl.startsWith('/uploads/')
            ? UPLOADS_DIR
            : path.resolve(__dirname, 'src/assets/images');
          const relName = path.basename(imgUrl);
          const localFile = path.resolve(baseDir, relName);
          if (localFile.startsWith(baseDir + path.sep) && fs.existsSync(localFile)) {
            const ext = path.extname(relName).toLowerCase();
            const mimeType = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
            imageCandidates.push({ entry, localFile, ext, mimeType });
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
            ? `Uploading ${totalImages} product photo${totalImages === 1 ? '' : 's'} to Google Drive (KMS_PRODUCT_IMAGES)...`
            : 'No local product photos pending upload.',
      });

      for (let idx = 0; idx < imageCandidates.length; idx++) {
        const { entry, localFile, ext, mimeType } = imageCandidates[idx];
        const startPercent = Math.round(20 + (idx / Math.max(1, totalImages)) * 55);
        emit({
          type: 'progress',
          step: 'images',
          percent: startPercent,
          current: idx + 1,
          total: totalImages,
          message: `Uploading photo ${idx + 1} of ${totalImages} (${entry.pid} · ${entry.sku})...`,
        });

        try {
          const bytes = fs.readFileSync(localFile);
          const safeFileStem = `${entry.pid}_${entry.sku}`.replace(/[^a-zA-Z0-9._-]/g, '_');
          const upData = await callAppsScript<{ imageUrl?: string }>(parsedUrl, {
            action: 'uploadProductImage',
            token: sheetToken,
            fileName: `${safeFileStem}${ext}`,
            mimeType,
            imageBase64: bytes.toString('base64'),
          });
          if ((upData.ok || upData.success) && upData.imageUrl) {
            entry.imageUrl = upData.imageUrl;
            entry.raw.Image_URL = upData.imageUrl;
            if (entry.storeProd) {
              entry.storeProd.Image_URL = upData.imageUrl;
            }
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
            imageErrors.push(`${entry.sku}: ${errMsg}`);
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
          imageErrors.push(`${entry.sku}: ${msg}`);
        }
      }

      emit({
        type: 'progress',
        step: 'sheets',
        percent: 82,
        current: totalImages,
        total: totalImages,
        message: `Syncing ${validatedItems.length} product${validatedItems.length === 1 ? '' : 's'} to Google Sheet PRODUCTS...`,
      });

      const batchPayload = validatedItems.map(({ raw, pid, sku, name, imageUrl }) => ({
        Product_ID: pid,
        product_id: pid,
        Product_Name: name,
        product_name: name,
        SKU: sku,
        sku: sku,
        Category: String(raw.Category ?? raw.category ?? 'General').trim() || 'General',
        MRP: Number(raw.MRP ?? raw.mrp ?? 0) || 0,
        Retail_Price: Number(raw.Retail_Price ?? raw.retailPrice ?? 0) || 0,
        Mechanic_Price: Number(raw.Mechanic_Price ?? raw.mechanicPrice ?? 0) || 0,
        Purchase_Price: Number(raw.Purchase_Price ?? raw.purchasePrice ?? 0) || 0,
        Current_Stock: Math.max(0, Number(raw.Current_Stock ?? raw.currentStock ?? 0) || 0),
        Minimum_Stock: Math.max(0, Number(raw.Minimum_Stock ?? raw.minimumStock ?? 5) || 0),
        Status: String(raw.Status ?? raw.status ?? 'ACTIVE').trim().toUpperCase() || 'ACTIVE',
        Image_URL: imageUrl,
      }));

      let totalInserted = 0;
      let totalUpdated = 0;
      let totalUnchanged = 0;
      let totalSkipped = 0;
      let totalFailed = validationErrors.length;
      let totalVerified = 0;
      const batchErrors = [...validationErrors];
      const BATCH_SIZE = 200;

      for (let start = 0; start < batchPayload.length; start += BATCH_SIZE) {
        const chunk = batchPayload.slice(start, start + BATCH_SIZE);
        const syncData = await callAppsScript<{
          added?: number;
          inserted?: number;
          updated?: number;
          unchanged?: number;
          skipped?: number;
          failed?: number;
          errors?: string[];
          totalVerified?: number;
        }>(
          parsedUrl,
          {
            action: 'syncProductsBatch',
            token: sheetToken,
            preserveExistingFields: true,
            products: chunk,
          },
          45000
        );

        if (!(syncData.ok || syncData.success)) {
          failSync(502, syncData.error || 'Google Sheets sync failed.');
          return;
        }

        totalInserted += Number(syncData.added ?? syncData.inserted ?? 0);
        totalUpdated += Number(syncData.updated ?? 0);
        totalUnchanged += Number(syncData.unchanged ?? 0);
        totalSkipped += Number(syncData.skipped ?? 0);
        totalFailed += Number(syncData.failed ?? 0);
        if (typeof syncData.totalVerified === 'number') {
          totalVerified = syncData.totalVerified;
        }
        if (Array.isArray(syncData.errors)) {
          for (const errLine of syncData.errors) {
            batchErrors.push(String(errLine));
          }
        }
      }

      let syncedSales = 0;
      if (testLimit === 0) {
        emit({
          type: 'progress',
          step: 'sheets',
          percent: 93,
          current: totalImages,
          total: totalImages,
          message: `Syncing SALES ledger (${store.SALES.length} invoices) to Google Sheet...`,
        });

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
      }

      saveStore(store);
      const resultPayload = {
        ok: true,
        received: targetProducts.length,
        added: totalInserted,
        inserted: totalInserted,
        updated: totalUpdated,
        unchanged: totalUnchanged,
        skipped: totalSkipped,
        failed: totalFailed,
        errors: batchErrors,
        totalVerified,
        uploadedImages,
        imageErrors,
        syncedSales,
        ownerAutoClaimed,
        testLimit,
      };
      if (wantStream) {
        emit({
          type: 'complete',
          step: 'done',
          percent: 100,
          message:
            testLimit > 0
              ? `2-product test sync complete (${validatedItems.length} tested).`
              : 'Google Sheet synchronization complete.',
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

  /* ---------- MASTER PRODUCT SYNCHRONIZATION AUDIT (STRICTLY 12 FIELDS, NO GST / HSN) ---------- */

  const MASTER_AUDIT_FIELDS = [
    { key: 'skuId', label: 'Product ID / SKU' },
    { key: 'productName', label: 'Product Name' },
    { key: 'category', label: 'Category' },
    { key: 'brand', label: 'Brand' },
    { key: 'mrp', label: 'MRP' },
    { key: 'retailPrice', label: 'Retail Price' },
    { key: 'mechanicPrice', label: 'Mechanic Price' },
    { key: 'purchaseCost', label: 'Purchase Cost' },
    { key: 'stockQuantity', label: 'Stock Quantity' },
    { key: 'minimumStock', label: 'Minimum Stock' },
    { key: 'status', label: 'Product Status' },
    { key: 'image', label: 'Product Image' },
  ] as const;

  type MasterAuditFieldKey = (typeof MASTER_AUDIT_FIELDS)[number]['key'];

  interface AuditProductSnapshot {
    skuId: string;
    productId: string;
    sku: string;
    zohoItemId?: string;
    productName: string;
    category: string;
    brand: string;
    mrp: number | null;
    retailPrice: number | null;
    mechanicPrice: number | null;
    purchaseCost: number | null;
    stockQuantity: number | null;
    minimumStock: number | null;
    status: string;
    image: string;
  }

  async function fetchZohoItemsReadOnlyForAudit(store: StoreData): Promise<{
    connected: boolean;
    reachable: boolean;
    error?: string;
    items: AuditProductSnapshot[];
  }> {
    const hasZohoConfig = Boolean(
      (store.ZOHO && (store.ZOHO.refreshToken || store.ZOHO.accessToken)) ||
        (process.env.ZOHO_REFRESH_TOKEN || '').trim()
    );
    if (!hasZohoConfig) {
      return {
        connected: false,
        reachable: false,
        error: 'Zoho Books is not connected.',
        items: [],
      };
    }

    try {
      const { items: rawItems } = await fetchAllZohoItemsPaginated((forceRefresh) =>
        ensureValidZohoAccessToken(store, Boolean(forceRefresh))
      );
      const items: AuditProductSnapshot[] = [];

      for (const item of rawItems) {
        const zohoItemId = String(item.item_id || '').trim();
        const name = String(item.name || '').trim();
        if (!zohoItemId || !name) continue;
        const snap = normalizeZohoItemToSnapshot(item);
        const cfMech = extractZohoCustomNumber(item, ['mechanic_price', 'mechanic rate', 'cf_mechanic_price']);
        const descMech = Number(/Mechanic Price:\s*([0-9.]+)/i.exec(String(item.description || ''))?.[1] || 0);
        const retail = item.rate !== undefined && item.rate !== null ? Math.max(0, Number(item.rate)) : null;
        const purchase =
          item.purchase_rate !== undefined && item.purchase_rate !== null
            ? Math.max(0, Number(item.purchase_rate))
            : null;
        const mechVal = cfMech ?? (descMech > 0 ? descMech : null);
        const stockRaw = item.stock_on_hand ?? item.available_stock;
        const stockQty =
          stockRaw !== undefined && stockRaw !== null ? Math.max(0, Math.floor(Number(stockRaw))) : null;
        const minStock =
          item.reorder_level !== undefined && item.reorder_level !== null
            ? Math.max(0, Math.floor(Number(item.reorder_level)))
            : null;

        items.push({
          skuId: `${zohoItemId} / ${snap.sku}`,
          productId: zohoItemId,
          sku: snap.sku,
          zohoItemId,
          productName: snap.productName,
          category: snap.category,
          brand: snap.brand,
          mrp: snap.mrp,
          retailPrice: retail,
          mechanicPrice: mechVal,
          purchaseCost: purchase,
          stockQuantity: stockQty,
          minimumStock: minStock,
          status: snap.status,
          image: snap.imageUrl,
        });
      }

      return { connected: true, reachable: true, items };
    } catch (err) {
      return {
        connected: true,
        reachable: false,
        error: sanitizeZohoText(err instanceof Error ? err.message : 'Unable to fetch Zoho Books items for audit.'),
        items: [],
      };
    }
  }

  async function fetchSheetsProductsReadOnlyForAudit(store: StoreData): Promise<{
    configured: boolean;
    reachable: boolean;
    error?: string;
    items: AuditProductSnapshot[];
  }> {
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (!rawUrl) {
      return {
        configured: false,
        reachable: false,
        error: 'Google Apps Script URL is not configured.',
        items: [],
      };
    }
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      return {
        configured: true,
        reachable: false,
        error: check.error,
        items: [],
      };
    }

    try {
      let rawRows: Array<Record<string, unknown>> | null = null;
      const ownerToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
      if (ownerToken) {
        try {
          const authData = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
            check.url,
            { action: 'getOwnerProducts', token: ownerToken },
            25000
          );
          if ((authData.success === true || authData.ok === true) && Array.isArray(authData.products)) {
            rawRows = authData.products;
          }
        } catch {
          // Fall back cleanly to public GET products
        }
      }

      if (!rawRows) {
        const data = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          'products',
          {},
          20000
        );
        if (!(data.success === true || data.ok === true) || !Array.isArray(data.products)) {
          return {
            configured: true,
            reachable: false,
            error: data.error || 'Apps Script did not return a valid products list.',
            items: [],
          };
        }
        rawRows = data.products;
      }

      const items: AuditProductSnapshot[] = [];
      for (const raw of rawRows) {
        const productId = String(raw.Product_ID || '').trim();
        const sku = String(raw.SKU || productId).trim().toUpperCase();
        const productName = String(raw.Product_Name || productId || sku).trim();
        if (!sku && !productName) continue;
        const parseNumOrNull = (v: unknown) => {
          if (v === '' || v === null || v === undefined) return null;
          const n = Number(v);
          return Number.isFinite(n) ? Math.max(0, n) : null;
        };
        const status =
          String(raw.Status || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

        items.push({
          skuId: productId ? `${productId} / ${sku}` : sku,
          productId: productId || sku,
          sku,
          productName,
          category: String(raw.Category || 'General').trim() || 'General',
          brand: String(raw.Brand || raw.brand || '').trim(),
          mrp: parseNumOrNull(raw.MRP),
          retailPrice: parseNumOrNull(raw.Retail_Price),
          mechanicPrice: parseNumOrNull(raw.Mechanic_Price),
          purchaseCost: parseNumOrNull(raw.Purchase_Price),
          stockQuantity:
            parseNumOrNull(raw.Current_Stock) !== null
              ? Math.floor(parseNumOrNull(raw.Current_Stock)!)
              : null,
          minimumStock:
            parseNumOrNull(raw.Minimum_Stock) !== null
              ? Math.floor(parseNumOrNull(raw.Minimum_Stock)!)
              : null,
          status,
          image: String(raw.Image_URL || '').trim(),
        });
      }

      return { configured: true, reachable: true, items };
    } catch (err) {
      return {
        configured: true,
        reachable: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Sheets Web App.',
        items: [],
      };
    }
  }

  async function runMasterProductSyncAudit(store: StoreData) {
    const kmsSnapshots: AuditProductSnapshot[] = store.PRODUCTS.map((p) => ({
      skuId: `${p.Product_ID} / ${p.SKU.trim().toUpperCase()}`,
      productId: p.Product_ID,
      sku: p.SKU.trim().toUpperCase(),
      zohoItemId: p.Zoho_Item_ID,
      productName: String(p.Product_Name || '').trim(),
      category: String(p.Category || 'General').trim() || 'General',
      brand: String(p.Brand || '').trim(),
      mrp: Number.isFinite(Number(p.MRP)) ? Number(p.MRP) : 0,
      retailPrice: Number.isFinite(Number(p.Retail_Price)) ? Number(p.Retail_Price) : 0,
      mechanicPrice: Number.isFinite(Number(p.Mechanic_Price)) ? Number(p.Mechanic_Price) : 0,
      purchaseCost: Number.isFinite(Number(p.Purchase_Price)) ? Number(p.Purchase_Price) : 0,
      stockQuantity: Number.isFinite(Number(p.Current_Stock)) ? Math.floor(Number(p.Current_Stock)) : 0,
      minimumStock: Number.isFinite(Number(p.Minimum_Stock)) ? Math.floor(Number(p.Minimum_Stock)) : 0,
      status: p.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      image: String(p.Image_URL || '').trim(),
    }));

    const [sheetsRes, zohoRes] = await Promise.all([
      fetchSheetsProductsReadOnlyForAudit(store),
      fetchZohoItemsReadOnlyForAudit(store),
    ]);

    const kmsBySku = new Map<string, AuditProductSnapshot>();
    for (const item of kmsSnapshots) {
      if (item.sku) kmsBySku.set(item.sku, item);
    }
    const sheetsBySku = new Map<string, AuditProductSnapshot>();
    for (const item of sheetsRes.items) {
      if (item.sku) sheetsBySku.set(item.sku, item);
    }
    const zohoBySku = new Map<string, AuditProductSnapshot>();
    const zohoById = new Map<string, AuditProductSnapshot>();
    for (const item of zohoRes.items) {
      if (item.sku) zohoBySku.set(item.sku, item);
      if (item.zohoItemId) zohoById.set(item.zohoItemId, item);
    }

    const orderedKeys: string[] = [];
    const seenKeys = new Set<string>();
    const addKey = (sku: string) => {
      const k = sku.trim().toUpperCase();
      if (!k || seenKeys.has(k)) return;
      seenKeys.add(k);
      orderedKeys.push(k);
    };
    kmsSnapshots.forEach((p) => addKey(p.sku));
    sheetsRes.items.forEach((p) => addKey(p.sku));
    zohoRes.items.forEach((p) => addKey(p.sku));

    const fieldMismatchCounts: Record<MasterAuditFieldKey, number> = {
      skuId: 0,
      productName: 0,
      category: 0,
      brand: 0,
      mrp: 0,
      retailPrice: 0,
      mechanicPrice: 0,
      purchaseCost: 0,
      stockQuantity: 0,
      minimumStock: 0,
      status: 0,
      image: 0,
    };

    const normalizeStr = (v: unknown) => String(v ?? '').trim().toLowerCase();
    const isSameNumber = (vals: Array<number | null>): boolean => {
      const present = vals.filter((v): v is number => v !== null && Number.isFinite(v));
      if (present.length <= 1) return true;
      return present.every((v) => Math.abs(v - present[0]) <= 0.01);
    };
    const isSameImagePresence = (vals: string[]): boolean => {
      if (vals.length <= 1) return true;
      const flags = vals.map((v) => Boolean(v.trim()));
      return flags.every((f) => f === flags[0]);
    };

    let matchedCount = 0;
    let mismatchCount = 0;
    let missingInKmsCount = 0;
    let missingInSheetsCount = 0;
    let missingInZohoCount = 0;

    const rows = orderedKeys.map((skuKey) => {
      const kms = kmsBySku.get(skuKey) || null;
      const googleSheets = sheetsBySku.get(skuKey) || null;
      const zohoBooks =
        zohoBySku.get(skuKey) ||
        (kms?.zohoItemId ? zohoById.get(kms.zohoItemId) || null : null);

      const availableSnapshots = [kms, googleSheets, zohoBooks].filter(
        (s): s is AuditProductSnapshot => s !== null
      );

      const mismatchFields: MasterAuditFieldKey[] = [];
      if (availableSnapshots.length > 1) {
        if (new Set(availableSnapshots.map((s) => normalizeStr(s.sku))).size > 1) {
          mismatchFields.push('skuId');
        }
        if (new Set(availableSnapshots.map((s) => normalizeStr(s.productName))).size > 1) {
          mismatchFields.push('productName');
        }
        if (new Set(availableSnapshots.map((s) => normalizeStr(s.category || 'General'))).size > 1) {
          mismatchFields.push('category');
        }
        if (new Set(availableSnapshots.map((s) => normalizeStr(s.brand))).size > 1) {
          mismatchFields.push('brand');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.mrp))) {
          mismatchFields.push('mrp');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.retailPrice))) {
          mismatchFields.push('retailPrice');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.mechanicPrice))) {
          mismatchFields.push('mechanicPrice');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.purchaseCost))) {
          mismatchFields.push('purchaseCost');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.stockQuantity))) {
          mismatchFields.push('stockQuantity');
        }
        if (!isSameNumber(availableSnapshots.map((s) => s.minimumStock))) {
          mismatchFields.push('minimumStock');
        }
        if (new Set(availableSnapshots.map((s) => normalizeStr(s.status || 'ACTIVE'))).size > 1) {
          mismatchFields.push('status');
        }
        if (!isSameImagePresence(availableSnapshots.map((s) => s.image))) {
          mismatchFields.push('image');
        }
      }

      for (const fKey of mismatchFields) {
        fieldMismatchCounts[fKey] += 1;
      }

      const missingIn: Array<'KMS Local' | 'Google Sheets' | 'Zoho Books'> = [];
      if (!kms) {
        missingIn.push('KMS Local');
        missingInKmsCount++;
      }
      if (sheetsRes.reachable && !googleSheets) {
        missingIn.push('Google Sheets');
        missingInSheetsCount++;
      }
      if (zohoRes.reachable && !zohoBooks) {
        missingIn.push('Zoho Books');
        missingInZohoCount++;
      }

      let auditStatus: 'MATCHED' | 'MISMATCH' | 'MISSING' = 'MATCHED';
      if (missingIn.length > 0) {
        auditStatus = 'MISSING';
      }
      if (mismatchFields.length > 0) {
        auditStatus = 'MISMATCH';
      }

      if (auditStatus === 'MATCHED') matchedCount++;
      else mismatchCount++;

      const displaySnap = kms || googleSheets || zohoBooks;
      return {
        sku: skuKey,
        productId: kms?.productId || googleSheets?.productId || zohoBooks?.productId || skuKey,
        productName: displaySnap?.productName || skuKey,
        auditStatus,
        missingIn,
        mismatchFields,
        kms,
        googleSheets,
        zohoBooks,
      };
    });

    return {
      ok: true,
      generatedAt: new Date().toISOString(),
      auditFields: MASTER_AUDIT_FIELDS.map((f) => ({ key: f.key, label: f.label })),
      sources: {
        kmsLocal: { reachable: true, count: kmsSnapshots.length },
        googleSheets: {
          configured: sheetsRes.configured,
          reachable: sheetsRes.reachable,
          count: sheetsRes.items.length,
          error: sheetsRes.error || null,
        },
        zohoBooks: {
          connected: zohoRes.connected,
          reachable: zohoRes.reachable,
          count: zohoRes.items.length,
          error: zohoRes.error || null,
        },
      },
      summary: {
        totalUniqueProducts: rows.length,
        matchedCount,
        mismatchCount,
        missingInKmsCount,
        missingInSheetsCount,
        missingInZohoCount,
        fieldMismatchCounts,
      },
      rows,
    };
  }

  app.get('/api/owner/products/sync-audit', requireAuth(['OWNER']), async (_req, res) => {
    try {
      const store = loadStore();
      const report = await runMasterProductSyncAudit(store);
      res.json(report);
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to run Master Product Synchronization Audit.',
      });
    }
  });

  app.get('/api/owner/products/sync-audit/excel', requireAuth(['OWNER']), async (_req, res) => {
    try {
      const store = loadStore();
      const report = await runMasterProductSyncAudit(store);
      const workbook = new ExcelJS.Workbook();

      const summarySheet = workbook.addWorksheet('Audit Summary');
      summarySheet.columns = [
        { header: 'Metric / Field', key: 'metric', width: 34 },
        { header: 'Value', key: 'value', width: 42 },
      ];
      summarySheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      summarySheet.getRow(1).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };

      summarySheet.addRow({ metric: 'Generated At', value: report.generatedAt });
      summarySheet.addRow({ metric: 'Total Unique SKUs', value: report.summary.totalUniqueProducts });
      summarySheet.addRow({ metric: 'Matched Products', value: report.summary.matchedCount });
      summarySheet.addRow({ metric: 'Products With Mismatches / Missing', value: report.summary.mismatchCount });
      summarySheet.addRow({ metric: 'KMS Local Storage Count', value: report.sources.kmsLocal.count });
      summarySheet.addRow({
        metric: 'Google Sheets Status / Count',
        value: report.sources.googleSheets.reachable
          ? `Connected (${report.sources.googleSheets.count})`
          : report.sources.googleSheets.error || 'Not configured',
      });
      summarySheet.addRow({
        metric: 'Zoho Books Status / Count',
        value: report.sources.zohoBooks.reachable
          ? `Connected (${report.sources.zohoBooks.count})`
          : report.sources.zohoBooks.error || 'Not connected',
      });
      for (const f of report.auditFields) {
        summarySheet.addRow({
          metric: `Field Mismatches — ${f.label}`,
          value: report.summary.fieldMismatchCounts[f.key],
        });
      }

      const buildAuditDetailSheet = (
        name: string,
        sourceRows: typeof report.rows
      ) => {
        const sheet = workbook.addWorksheet(name);
        sheet.columns = [
          { header: 'SKU', key: 'sku', width: 16 },
          { header: 'Product Name', key: 'productName', width: 30 },
          { header: 'Audit Status', key: 'auditStatus', width: 14 },
          { header: 'Mismatched Fields (12-Field Spec)', key: 'mismatchFields', width: 36 },
          { header: 'Missing In', key: 'missingIn', width: 22 },
          { header: 'KMS Product ID / SKU', key: 'kmsSkuId', width: 22 },
          { header: 'Sheet Product ID / SKU', key: 'sheetSkuId', width: 22 },
          { header: 'Zoho Product ID / SKU', key: 'zohoSkuId', width: 22 },
          { header: 'KMS Product Name', key: 'kmsName', width: 26 },
          { header: 'Sheet Product Name', key: 'sheetName', width: 26 },
          { header: 'Zoho Product Name', key: 'zohoName', width: 26 },
          { header: 'KMS Category', key: 'kmsCategory', width: 18 },
          { header: 'Sheet Category', key: 'sheetCategory', width: 18 },
          { header: 'Zoho Category', key: 'zohoCategory', width: 18 },
          { header: 'KMS Brand', key: 'kmsBrand', width: 16 },
          { header: 'Sheet Brand', key: 'sheetBrand', width: 16 },
          { header: 'Zoho Brand', key: 'zohoBrand', width: 16 },
          { header: 'KMS MRP', key: 'kmsMrp', width: 12 },
          { header: 'Sheet MRP', key: 'sheetMrp', width: 12 },
          { header: 'Zoho MRP', key: 'zohoMrp', width: 12 },
          { header: 'KMS Retail Price', key: 'kmsRetail', width: 15 },
          { header: 'Sheet Retail Price', key: 'sheetRetail', width: 15 },
          { header: 'Zoho Retail Price', key: 'zohoRetail', width: 15 },
          { header: 'KMS Mechanic Price', key: 'kmsMech', width: 16 },
          { header: 'Sheet Mechanic Price', key: 'sheetMech', width: 16 },
          { header: 'Zoho Mechanic Price', key: 'zohoMech', width: 16 },
          { header: 'KMS Purchase Cost', key: 'kmsPurchase', width: 16 },
          { header: 'Sheet Purchase Cost', key: 'sheetPurchase', width: 16 },
          { header: 'Zoho Purchase Cost', key: 'zohoPurchase', width: 16 },
          { header: 'KMS Stock Quantity', key: 'kmsStock', width: 16 },
          { header: 'Sheet Stock Quantity', key: 'sheetStock', width: 16 },
          { header: 'Zoho Stock Quantity', key: 'zohoStock', width: 16 },
          { header: 'KMS Minimum Stock', key: 'kmsMin', width: 16 },
          { header: 'Sheet Minimum Stock', key: 'sheetMin', width: 16 },
          { header: 'Zoho Minimum Stock', key: 'zohoMin', width: 16 },
          { header: 'KMS Product Status', key: 'kmsStatus', width: 16 },
          { header: 'Sheet Product Status', key: 'sheetStatus', width: 16 },
          { header: 'Zoho Product Status', key: 'zohoStatus', width: 16 },
          { header: 'KMS Product Image', key: 'kmsImage', width: 28 },
          { header: 'Sheet Product Image', key: 'sheetImage', width: 28 },
          { header: 'Zoho Product Image', key: 'zohoImage', width: 28 },
        ];
        const headerRow = sheet.getRow(1);
        headerRow.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        headerRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF047857' } };

        const labelByKey = new Map(report.auditFields.map((f) => [f.key, f.label]));
        for (const r of sourceRows) {
          sheet.addRow({
            sku: r.sku,
            productName: r.productName,
            auditStatus: r.auditStatus,
            mismatchFields: r.mismatchFields.map((k) => labelByKey.get(k) || k).join(', ') || 'None',
            missingIn: r.missingIn.join(', ') || 'None',
            kmsSkuId: r.kms?.skuId || '—',
            sheetSkuId: r.googleSheets?.skuId || '—',
            zohoSkuId: r.zohoBooks?.skuId || '—',
            kmsName: r.kms?.productName || '—',
            sheetName: r.googleSheets?.productName || '—',
            zohoName: r.zohoBooks?.productName || '—',
            kmsCategory: r.kms?.category || '—',
            sheetCategory: r.googleSheets?.category || '—',
            zohoCategory: r.zohoBooks?.category || '—',
            kmsBrand: r.kms?.brand || '—',
            sheetBrand: r.googleSheets?.brand || '—',
            zohoBrand: r.zohoBooks?.brand || '—',
            kmsMrp: r.kms?.mrp ?? '—',
            sheetMrp: r.googleSheets?.mrp ?? '—',
            zohoMrp: r.zohoBooks?.mrp ?? '—',
            kmsRetail: r.kms?.retailPrice ?? '—',
            sheetRetail: r.googleSheets?.retailPrice ?? '—',
            zohoRetail: r.zohoBooks?.retailPrice ?? '—',
            kmsMech: r.kms?.mechanicPrice ?? '—',
            sheetMech: r.googleSheets?.mechanicPrice ?? '—',
            zohoMech: r.zohoBooks?.mechanicPrice ?? '—',
            kmsPurchase: r.kms?.purchaseCost ?? '—',
            sheetPurchase: r.googleSheets?.purchaseCost ?? '—',
            zohoPurchase: r.zohoBooks?.purchaseCost ?? '—',
            kmsStock: r.kms?.stockQuantity ?? '—',
            sheetStock: r.googleSheets?.stockQuantity ?? '—',
            zohoStock: r.zohoBooks?.stockQuantity ?? '—',
            kmsMin: r.kms?.minimumStock ?? '—',
            sheetMin: r.googleSheets?.minimumStock ?? '—',
            zohoMin: r.zohoBooks?.minimumStock ?? '—',
            kmsStatus: r.kms?.status || '—',
            sheetStatus: r.googleSheets?.status || '—',
            zohoStatus: r.zohoBooks?.status || '—',
            kmsImage: r.kms?.image || '—',
            sheetImage: r.googleSheets?.image || '—',
            zohoImage: r.zohoBooks?.image || '—',
          });
        }
      };

      buildAuditDetailSheet('Master Sync Audit', report.rows);
      buildAuditDetailSheet(
        'Mismatches Only',
        report.rows.filter((r) => r.auditStatus !== 'MATCHED')
      );

      const buf = await workbook.xlsx.writeBuffer();
      res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      res.setHeader('Content-Disposition', 'attachment; filename="KMS_Master_Sync_Audit.xlsx"');
      res.send(Buffer.from(buf));
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to generate Master Sync Audit Excel report.',
      });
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
    invalidateOwnerProductsSyncCache();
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
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({ ok: true, settings: store.SETTINGS });
  });

  app.put('/api/owner/settings', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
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

    const saved = saveAuthoritativeSettings({
      storePath: STORE_PATH,
      loadLatestStore: loadStore,
      appsScriptUrl: req.body?.appsScriptUrl,
      businessName: req.body?.businessName,
      subtitle: req.body?.subtitle,
      currency: req.body?.currency,
      customerPointsPer100,
      mechanicPointsPer100,
      pointValueInr,
    });

    if (!saved.ok) {
      const status = saved.error.includes('persistence verification') ? 500 : 400;
      res.status(status).json({ ok: false, error: saved.error });
      return;
    }

    if (saved.urlChanged) {
      invalidateAllAppsScriptCachesForUrlChange(saved.previousAppsScriptUrl || undefined);
    }

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('Expires', '0');
    res.json({
      ok: true,
      persisted: true,
      urlChanged: saved.urlChanged,
      settings: saved.settings,
    });
  });

  /* ---------- ZOHO BOOKS OAUTH & SYNC ROUTES ---------- */

  app.get('/api/owner/zoho/status', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const passive = req.query.passive === '1' || req.query.passive === 'true';
    const configured = Boolean(
      (process.env.ZOHO_CLIENT_ID || '').trim() &&
        (process.env.ZOHO_CLIENT_SECRET || '').trim()
    );
    if (
      !passive &&
      (!store.ZOHO || (!store.ZOHO.refreshToken && !store.ZOHO.accessToken)) &&
      (process.env.ZOHO_REFRESH_TOKEN || '').trim()
    ) {
      try {
        await ensureValidZohoAccessToken(store);
      } catch {
        // Diagnostics captures safe error state without exposing secrets
      }
    }
    const zoho = store.ZOHO;
    if (zoho?.organizationId && zoho.organizationId.trim() !== ENFORCED_ZOHO_ORG_ID) {
      const orgErr = validateEnforcedZohoOrganizationId(zoho.organizationId, 'stored connection');
      if (!orgErr.ok) {
        const activeReg = parseZohoRegion(zoho.region);
        lastZohoOAuthDiag = {
          errorCode: 'org_id_mismatch',
          message: orgErr.error,
          region: activeReg,
          accountsBase: ZOHO_REGIONS[activeReg].accountsBase,
          apiBase: ZOHO_REGIONS[activeReg].apiBase,
          checkedRegions: [activeReg],
          tokenSource: zoho.refreshToken ? 'owner_oauth_store' : 'env_refresh_token',
          at: new Date().toISOString(),
        };
      }
    }
    const diagnostics = inspectZohoConfig(store);
    res.json({
      ok: true,
      configured,
      connected: Boolean(zoho && (zoho.refreshToken || zoho.accessToken)),
      region: zoho?.region || parseZohoRegion(process.env.ZOHO_REGION || 'in'),
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
      organizationId: zoho?.organizationId || '',
      organizationName: zoho?.organizationName || '',
      organizations: zoho?.organizations || [],
      connectedAt: zoho?.connectedAt || '',
      lastSyncAt: zoho?.lastSyncAt || '',
      syncedSalesCount: zoho?.syncedSaleIds?.length || 0,
      redirectUri: getZohoRedirectUri(req),
      diagnostics,
    });
  });

  app.post('/api/owner/zoho/test-connection', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
    const envClientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const envClientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    const envRefreshToken = (process.env.ZOHO_REFRESH_TOKEN || '').trim();
    const activeRegion = parseZohoRegion(store.ZOHO?.region || process.env.ZOHO_REGION || 'in');
    const regionCfg = ZOHO_REGIONS[activeRegion];
    const refreshToken = store.ZOHO?.refreshToken || envRefreshToken;
    const tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none' = store.ZOHO?.refreshToken
      ? 'owner_oauth_store'
      : envRefreshToken
        ? 'env_refresh_token'
        : 'none';

    try {
      const verification = await verifyLiveZohoConnection({
        envOrganizationId: envOrgId,
        storedOrganizationId: store.ZOHO?.organizationId || '',
        clientId: envClientId,
        clientSecret: envClientSecret,
        refreshToken,
        tokenSource,
        region: activeRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        runReadOnlyOAuthProbeEvenIfEnvMismatch: true,
        onTokenRefreshed: (accessToken, expiresInSec, organizations, chosen) => {
          store.ZOHO = {
            region: activeRegion,
            accessToken,
            refreshToken,
            expiresAt: Date.now() + expiresInSec * 1000,
            organizationId: chosen.organizationId,
            organizationName: chosen.name || 'Zoho Books Organization',
            organizations,
            connectedAt: store.ZOHO?.connectedAt || new Date().toISOString(),
            lastSyncAt: store.ZOHO?.lastSyncAt || '',
            syncedSaleIds: store.ZOHO?.syncedSaleIds || [],
          };
          saveStore(store);
        },
      });

      if (verification.verified) {
        lastZohoOAuthDiag = null;
        res.json({
          ...verification,
          diagnostics: inspectZohoConfig(store),
        });
        return;
      }

      if (verification.errorCode && verification.errorCode !== 'not_configured') {
        lastZohoOAuthDiag = {
          errorCode: sanitizeZohoText(verification.errorCode),
          message: sanitizeZohoText(verification.error || 'Zoho Books connection verification failed.'),
          region: activeRegion,
          accountsBase: regionCfg.accountsBase,
          apiBase: regionCfg.apiBase,
          checkedRegions: [activeRegion],
          tokenSource,
          availableOrganizations: verification.organizations.length > 0 ? verification.organizations : undefined,
          at: new Date().toISOString(),
        };
      } else {
        lastZohoOAuthDiag = null;
      }

      const failureStatus =
        verification.errorCode === 'not_configured' || verification.errorCode === 'missing_oauth_credentials'
          ? 400
          : 502;

      res.status(failureStatus).json({
        ...verification,
        diagnostics: inspectZohoConfig(store),
      });
    } catch (err) {
      const rawMsg = sanitizeZohoText(
        err instanceof Error ? err.message : 'Zoho OAuth live verification failed.'
      );
      lastZohoOAuthDiag = {
        errorCode: 'verification_error',
        message: rawMsg,
        region: activeRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        checkedRegions: [activeRegion],
        tokenSource,
        at: new Date().toISOString(),
      };
      res.status(502).json({
        ok: false,
        verified: false,
        enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
        confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        envOrganizationId: envOrgId,
        connectedOrganizationId: '',
        connectedOrganizationName: '',
        currencyCode: '',
        region: activeRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        tokenSource,
        organizations: [],
        error: rawMsg,
        errorCode: 'verification_error',
        steps: {
          envOrgValidation: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          oauthRefresh: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          organizationsApi: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          organizationMatch: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
        },
        diagnostics: inspectZohoConfig(store),
      });
    }
  });

  app.get('/api/owner/zoho/verify', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
    const envClientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const envClientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    const envRefreshToken = (process.env.ZOHO_REFRESH_TOKEN || '').trim();
    const activeRegion = parseZohoRegion(store.ZOHO?.region || process.env.ZOHO_REGION || 'in');
    const regionCfg = ZOHO_REGIONS[activeRegion];
    const refreshToken = store.ZOHO?.refreshToken || envRefreshToken;
    const tokenSource: 'env_refresh_token' | 'owner_oauth_store' | 'none' = store.ZOHO?.refreshToken
      ? 'owner_oauth_store'
      : envRefreshToken
        ? 'env_refresh_token'
        : 'none';

    try {
      const verification = await verifyLiveZohoConnection({
        envOrganizationId: envOrgId,
        storedOrganizationId: store.ZOHO?.organizationId || '',
        clientId: envClientId,
        clientSecret: envClientSecret,
        refreshToken,
        tokenSource,
        region: activeRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        runReadOnlyOAuthProbeEvenIfEnvMismatch: true,
        // Strictly read-only: does not mutate store or sync products
      });

      const httpStatus = verification.verified
        ? 200
        : verification.errorCode === 'not_configured' || verification.errorCode === 'missing_oauth_credentials'
          ? 400
          : 502;

      res.status(httpStatus).json({
        ...verification,
        diagnostics: inspectZohoConfig(store),
      });
    } catch (err) {
      const rawMsg = sanitizeZohoText(
        err instanceof Error ? err.message : 'Zoho live verification failed.'
      );
      res.status(502).json({
        ok: false,
        verified: false,
        enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
        confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        envOrganizationId: envOrgId,
        connectedOrganizationId: '',
        connectedOrganizationName: '',
        currencyCode: '',
        region: activeRegion,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        tokenSource,
        organizations: [],
        error: rawMsg,
        errorCode: 'verification_error',
        steps: {
          envOrgValidation: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          oauthRefresh: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          organizationsApi: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
          organizationMatch: { ok: false, status: 'SKIPPED', message: 'Verification aborted.' },
        },
        diagnostics: inspectZohoConfig(store),
      });
    }
  });

  const buildZohoAuthUrlForOwner = (req: Request, rawRegion: unknown, clearMismatchedStore: boolean) => {
    const clientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const clientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
    const redirectUri = getZohoRedirectUri(req);

    if (!clientId || !clientSecret) {
      return {
        ok: false as const,
        status: 400,
        error: `Set ZOHO_CLIENT_ID and ZOHO_CLIENT_SECRET in AI Studio Secrets first. Add this Redirect URI in Zoho API Console: ${redirectUri}`,
      };
    }

    if (envOrgId && envOrgId !== ENFORCED_ZOHO_ORG_ID) {
      return {
        ok: false as const,
        status: 400,
        error: `Server environment ZOHO_ORGANIZATION_ID is "${envOrgId}", expected ${ENFORCED_ZOHO_ORG_ID}. Update ZOHO_ORGANIZATION_ID=${ENFORCED_ZOHO_ORG_ID} in Cloud Run / AI Studio Secrets first.`,
      };
    }

    if (clearMismatchedStore) {
      const store = loadStore();
      if (store.ZOHO) {
        delete store.ZOHO;
        // Preserve all existing 448 KMS products, sales, users, and Google Sheets data
        saveStore(store);
      }
      lastZohoOAuthDiag = null;
    }

    const region = parseZohoRegion(rawRegion || process.env.ZOHO_REGION || 'in');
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

    return {
      ok: true as const,
      url: `${regionCfg.accountsBase}/oauth/v2/auth?${params.toString()}`,
      redirectUri,
      accountsBase: regionCfg.accountsBase,
      enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
      confirmedUserId: CONFIRMED_ZOHO_USER_ID,
    };
  };

  app.get('/api/owner/zoho/auth-url', requireAuth(['OWNER']), (req, res) => {
    const clearExisting = String(req.query.reconnect || '').trim() === '1';
    const built = buildZohoAuthUrlForOwner(req, req.query.region, clearExisting);
    if (!built.ok) {
      res.status(built.status).json({ ok: false, error: built.error });
      return;
    }
    res.json(built);
  });

  app.post('/api/owner/zoho/reconnect', requireAuth(['OWNER']), (req, res) => {
    const built = buildZohoAuthUrlForOwner(req, req.body?.region, true);
    if (!built.ok) {
      res.status(built.status).json({ ok: false, error: built.error });
      return;
    }
    res.json(built);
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
        { type: 'ZOHO_OAUTH_ERROR', errorCode: 'oauth_declined', error: errDetail },
        errDetail
      );
      return;
    }

    const stateEntry = state ? zohoOAuthStates.get(state) : undefined;
    if (state) zohoOAuthStates.delete(state);
    if (!stateEntry || Date.now() > stateEntry.exp || !code) {
      sendPopupResult(
        { type: 'ZOHO_OAUTH_ERROR', errorCode: 'invalid_state', error: 'Invalid or expired Zoho OAuth state. Please try connecting again.' },
        'Invalid or expired Zoho OAuth session. Please try again.'
      );
      return;
    }

    const clientId = (process.env.ZOHO_CLIENT_ID || '').trim();
    const clientSecret = (process.env.ZOHO_CLIENT_SECRET || '').trim();
    const envOrgId = (process.env.ZOHO_ORGANIZATION_ID || '').trim();
    if (!clientId || !clientSecret) {
      sendPopupResult(
        { type: 'ZOHO_OAUTH_ERROR', errorCode: 'missing_credentials', error: 'ZOHO_CLIENT_ID or ZOHO_CLIENT_SECRET is missing on server.' },
        'Zoho server credentials missing.'
      );
      return;
    }

    const region = resolveRegionFromAccountsServer(req.query['accounts-server'], stateEntry.region);
    const regionCfg = ZOHO_REGIONS[region];
    const redirectUri = stateEntry.redirectUri || getZohoRedirectUri(req);

    try {
      const exchange = await completeZohoOAuthExchange({
        code,
        clientId,
        clientSecret,
        redirectUri,
        accountsBase: regionCfg.accountsBase,
        apiBase: regionCfg.apiBase,
        envOrganizationId: envOrgId,
      });

      if (!exchange.ok) {
        const store = loadStore();
        if (store.ZOHO && store.ZOHO.organizationId !== ENFORCED_ZOHO_ORG_ID) {
          delete store.ZOHO;
          saveStore(store);
        }
        lastZohoOAuthDiag = {
          errorCode: sanitizeZohoText(exchange.errorCode),
          message: sanitizeZohoText(exchange.error),
          region,
          accountsBase: regionCfg.accountsBase,
          apiBase: regionCfg.apiBase,
          checkedRegions: [region],
          tokenSource: 'owner_oauth_store',
          availableOrganizations: exchange.organizations.length > 0 ? exchange.organizations : undefined,
          at: new Date().toISOString(),
        };
        sendPopupResult(
          {
            type: 'ZOHO_OAUTH_ERROR',
            errorCode: exchange.errorCode,
            error: exchange.error,
            availableOrganizations: exchange.organizations,
            enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
            confirmedUserId: CONFIRMED_ZOHO_USER_ID,
          },
          exchange.error
        );
        return;
      }

      const chosen = exchange.organization;
      const store = loadStore();
      store.ZOHO = {
        region,
        accessToken: exchange.accessToken,
        refreshToken: exchange.refreshToken || store.ZOHO?.refreshToken || '',
        expiresAt: Date.now() + exchange.expiresIn * 1000,
        organizationId: chosen.organizationId,
        organizationName: chosen.name,
        organizations: exchange.organizations,
        connectedAt: new Date().toISOString(),
        lastSyncAt: store.ZOHO?.lastSyncAt || '',
        syncedSaleIds: store.ZOHO?.syncedSaleIds || [],
      };
      lastZohoOAuthDiag = null;
      saveStore(store);

      sendPopupResult(
        {
          type: 'ZOHO_OAUTH_SUCCESS',
          organizationId: chosen.organizationId,
          organizationName: chosen.name,
          currencyCode: chosen.currencyCode || 'INR',
          organizations: exchange.organizations,
          enforcedOrganizationId: ENFORCED_ZOHO_ORG_ID,
          confirmedUserId: CONFIRMED_ZOHO_USER_ID,
        },
        `Connected to Zoho Books (${chosen.name} · Org ${chosen.organizationId}). This window will close automatically.`
      );
    } catch (err) {
      const msg = sanitizeZohoText(err instanceof Error ? err.message : 'Zoho OAuth exchange failed.');
      sendPopupResult({ type: 'ZOHO_OAUTH_ERROR', errorCode: 'oauth_exchange_error', error: msg }, msg);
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
    const orgCheck = validateEnforcedZohoOrganizationId(orgId, 'organization selection');
    if (!orgCheck.ok) {
      res.status(400).json({ ok: false, error: orgCheck.error });
      return;
    }
    const found = store.ZOHO.organizations.find((o) => o.organizationId === orgId);
    if (!found) {
      res.status(404).json({
        ok: false,
        error: `Required Zoho Organization ID ${ENFORCED_ZOHO_ORG_ID} was not found in authorized organizations. Reconnect Zoho Books.`,
      });
      return;
    }
    store.ZOHO.organizationId = found.organizationId;
    store.ZOHO.organizationName = found.name;
    lastZohoOAuthDiag = null;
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

      const imageOrgCheck = validateEnforcedZohoOrganizationId(orgId, 'uploadZohoItemImage');
      if (!imageOrgCheck.ok) {
        return;
      }

      if (imageBuffer && imageBuffer.length > 0) {
        const form = new FormData();
        form.append('image', new Blob([new Uint8Array(imageBuffer)], { type: mimeType }), filename);
        await fetch(
          `${apiBase}/items/${encodeURIComponent(itemId)}/image?organization_id=${encodeURIComponent(imageOrgCheck.orgId)}`,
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

  let zohoCatalogPushCache: {
    sessionId: string;
    orgId: string;
    cachedAt: number;
    items: ZohoRawItemPayload[];
    pagesFetched: number;
  } | null = null;
  const ZOHO_CATALOG_PUSH_CACHE_TTL_MS = 90 * 1000;

  async function resolveProductsForZohoPush(
    store: StoreData,
    requestedSource: 'auto' | 'local' | 'sheets'
  ): Promise<{
    products: ProductRecord[];
    source: 'kms_store' | 'google_sheets_owner' | 'google_sheets_public';
    ownerAuthLoaded: boolean;
    notice?: string;
  }> {
    if (requestedSource !== 'sheets' && store.PRODUCTS.length > 0) {
      return {
        products: store.PRODUCTS,
        source: 'kms_store',
        ownerAuthLoaded: true,
      };
    }

    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (!rawUrl || requestedSource === 'local') {
      return {
        products: store.PRODUCTS,
        source: 'kms_store',
        ownerAuthLoaded: true,
      };
    }

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      throw new Error(`Invalid Google Apps Script URL: ${check.error}`);
    }

    const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
    let rawRows: Array<Record<string, unknown>> | null = null;
    let ownerAuthLoaded = false;
    let ownerFallbackNote = '';

    const ownerToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
    if (ownerToken) {
      try {
        const authResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          { action: 'getOwnerProducts', token: ownerToken },
          25000
        );
        if ((authResp.ok === true || authResp.success === true) && Array.isArray(authResp.products)) {
          rawRows = authResp.products;
          ownerAuthLoaded = true;
        } else {
          ownerFallbackNote = authResp.error || 'Apps Script getOwnerProducts returned invalid data.';
          if (authResp.error && /unauthorized|expired|session/i.test(authResp.error)) {
            invalidateCachedAppsScriptToken(check.url.toString());
          }
        }
      } catch (err) {
        ownerFallbackNote = err instanceof Error ? err.message : 'Unable to reach getOwnerProducts.';
      }
    }

    if (!rawRows) {
      const pubResp = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        'products',
        {},
        20000
      );
      if (!(pubResp.ok === true || pubResp.success === true) || !Array.isArray(pubResp.products)) {
        throw new Error(pubResp.error || 'Google Apps Script did not return a valid products list.');
      }
      rawRows = pubResp.products;
    }

    const normalized = rawRows
      .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
      .filter((p): p is ProductRecord => p !== null);

    return {
      products: normalized,
      source: ownerAuthLoaded ? 'google_sheets_owner' : 'google_sheets_public',
      ownerAuthLoaded,
      notice: !ownerAuthLoaded
        ? `Loaded ${normalized.length} products from Google Sheets public feed (${ownerFallbackNote || 'Owner Sheet session not cached'}). Purchase_Price is preserved in Zoho Books where missing from public feed.`
        : undefined,
    };
  }

  app.post('/api/owner/zoho/sync-items', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const requestedSource =
      body.source === 'local' || body.source === 'sheets' ? body.source : 'auto';
    const rawOffset = body.offset !== undefined ? Number(body.offset) : 0;
    const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
    const rawLimit = body.limit !== undefined ? Number(body.limit) : undefined;
    const limit =
      rawLimit !== undefined && Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(200, Math.floor(rawLimit))
        : undefined;
    const targetProductId = typeof body.productId === 'string' ? body.productId.trim() : '';
    const targetSku = typeof body.sku === 'string' ? body.sku.trim().toUpperCase() : '';
    const batchSessionId = typeof body.batchSessionId === 'string' ? body.batchSessionId.trim() : '';
    const skipImageUpload = Boolean(body.skipImageUpload);

    try {
      const loaded = await resolveProductsForZohoPush(store, requestedSource);
      const getAuthFn = (forceRefresh?: boolean) =>
        ensureValidZohoAccessToken(store, Boolean(forceRefresh));

      let preloadedZohoCatalog: { items: ZohoRawItemPayload[]; pagesFetched: number } | undefined;
      if (
        batchSessionId &&
        offset > 0 &&
        zohoCatalogPushCache &&
        zohoCatalogPushCache.sessionId === batchSessionId &&
        Date.now() - zohoCatalogPushCache.cachedAt < ZOHO_CATALOG_PUSH_CACHE_TTL_MS
      ) {
        preloadedZohoCatalog = {
          items: zohoCatalogPushCache.items,
          pagesFetched: zohoCatalogPushCache.pagesFetched,
        };
      } else {
        const freshCatalog = await fetchAllZohoItemsPaginated(getAuthFn);
        preloadedZohoCatalog = {
          items: freshCatalog.items,
          pagesFetched: freshCatalog.pagesFetched,
        };
        if (batchSessionId) {
          zohoCatalogPushCache = {
            sessionId: batchSessionId,
            orgId: freshCatalog.orgId,
            cachedAt: Date.now(),
            items: freshCatalog.items,
            pagesFetched: freshCatalog.pagesFetched,
          };
        }
      }

      const result = await pushKmsProductsToZoho({
        products: loaded.products,
        getAuth: getAuthFn,
        uploadImageFn: skipImageUpload ? undefined : uploadZohoItemImage,
        offset,
        limit,
        targetProductId: targetProductId || undefined,
        targetSku: targetSku || undefined,
        preloadedZohoCatalog,
        preserveExistingZohoPurchaseRateOnZero: !loaded.ownerAuthLoaded,
      });

      if (result.created > 0 || result.updated > 0) {
        // Persist ONLY Zoho_Item_ID link onto existing store.PRODUCTS records (never mutate prices/stock/images/categories)
        if (store.PRODUCTS.length > 0 && result.syncedItems.length > 0) {
          const syncedByPid = new Map<string, string>();
          const syncedBySku = new Map<string, string>();
          for (const s of result.syncedItems) {
            if (s.productId && s.zohoItemId) syncedByPid.set(s.productId, s.zohoItemId);
            if (s.sku && s.zohoItemId) syncedBySku.set(s.sku.trim().toUpperCase(), s.zohoItemId);
          }
          for (const existing of store.PRODUCTS) {
            const linkedId =
              syncedByPid.get(existing.Product_ID) ||
              syncedBySku.get(String(existing.SKU || '').trim().toUpperCase());
            if (linkedId && existing.Zoho_Item_ID !== linkedId) {
              existing.Zoho_Item_ID = linkedId;
            }
          }
        }
        if (store.ZOHO) {
          store.ZOHO.lastSyncAt = new Date().toISOString();
        }
        saveStore(store);
      }

      const combinedNotice = [result.notice, loaded.notice].filter(Boolean).join(' ') || undefined;

      if (!result.ok) {
        const firstFailure = result.failedItems[0];
        res.status(502).json({
          ...result,
          source: loaded.source,
          ownerAuthLoaded: loaded.ownerAuthLoaded,
          ...(combinedNotice ? { notice: combinedNotice } : {}),
          httpStatus: firstFailure?.httpStatus,
          zohoCode: firstFailure?.zohoCode,
          error:
            firstFailure?.reason ||
            'Failed to push products to Zoho Books.',
        });
        return;
      }

      res.json({
        ...result,
        source: loaded.source,
        ownerAuthLoaded: loaded.ownerAuthLoaded,
        ...(combinedNotice ? { notice: combinedNotice } : {}),
      });
    } catch (err) {
      const diagErrorCode = lastZohoOAuthDiag?.errorCode;
      const errStatus =
        err instanceof ZohoHttpError
          ? err.status
          : diagErrorCode === 'org_id_mismatch'
            ? 400
            : 502;
      const zohoCode = err instanceof ZohoHttpError ? err.zohoCode : undefined;
      const msg = sanitizeZohoText(
        err instanceof Error ? err.message : 'Failed to push items to Zoho Books.'
      );
      const richMsg =
        diagErrorCode && lastZohoOAuthDiag?.message && !msg.includes(lastZohoOAuthDiag.message)
          ? `${msg}: ${sanitizeZohoText(lastZohoOAuthDiag.message)}`
          : msg;
      res.status(errStatus >= 400 && errStatus < 600 ? errStatus : 502).json({
        ok: false,
        totalProducts: 0,
        batchStart: offset,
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
        ...(diagErrorCode ? { errorCode: diagErrorCode } : {}),
        ...(zohoCode !== undefined ? { zohoCode } : {}),
        error: richMsg,
      });
    }
  });

  app.post('/api/owner/zoho/pull-items/preview', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    try {
      const approvedFields: ApprovedImportFields = normalizeApprovedFields(req.body?.approvedFields);
      const { items: zohoItems, pagesFetched, orgId } = await fetchAllZohoItemsPaginated((forceRefresh) =>
        ensureValidZohoAccessToken(store, Boolean(forceRefresh))
      );

      const plan = buildZohoToKmsImportPlan({
        existingProducts: store.PRODUCTS,
        zohoItems,
        organizationId: orgId,
        pagesFetched,
        approvedFields,
      });

      const compactRows = plan.rows.map((r) => ({
        Product_ID: r.Product_ID,
        Zoho_Item_ID: r.Zoho_Item_ID,
        SKU: r.SKU,
        Product_Name: r.Product_Name,
        Category: r.Category,
        Brand: r.Brand,
        MRP: r.MRP,
        Retail_Price: r.Retail_Price,
        Mechanic_Price: r.Mechanic_Price,
        Purchase_Price: r.Purchase_Price,
        Current_Stock: r.Current_Stock,
        Minimum_Stock: r.Minimum_Stock,
        Status: r.Status,
        Image_URL: r.Image_URL,
        action: r.action,
        matchBy: r.matchBy,
        reason: r.reason,
        isDuplicateConflict: Boolean(r.isDuplicateConflict),
        safeUpdateFields: r.safeUpdateFields,
        protectedDiffFields: r.protectedDiffFields,
      }));

      res.json({
        ok: true,
        preview: {
          organizationId: plan.organizationId,
          pagesFetched: plan.pagesFetched,
          totalZohoItems: plan.totalZohoItems,
          activeCount: plan.activeCount,
          inactiveCount: plan.inactiveCount,
          newCount: plan.newCount,
          matchedCount: plan.matchedCount,
          updatedCount: plan.updatedCount,
          skippedCount: plan.skippedCount,
          failedCount: plan.failedCount,
          duplicateConflictCount: plan.duplicateConflictCount,
          protectedDiffCounts: plan.protectedDiffCounts,
          approvedFields,
          rows: compactRows,
        },
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: sanitizeZohoText(err instanceof Error ? err.message : 'Failed to preview Zoho Books items.'),
      });
    }
  });

  app.post('/api/owner/zoho/pull-items', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    if (req.body?.confirmed !== true) {
      res.status(400).json({
        ok: false,
        error: 'Import preview confirmation is required before applying Zoho Books items to KMS.',
      });
      return;
    }

    const store = loadStore();
    try {
      const approvedFields: ApprovedImportFields = normalizeApprovedFields(req.body?.approvedFields);
      const { items: zohoItems, pagesFetched, orgId } = await fetchAllZohoItemsPaginated((forceRefresh) =>
        ensureValidZohoAccessToken(store, Boolean(forceRefresh))
      );

      const plan = buildZohoToKmsImportPlan({
        existingProducts: store.PRODUCTS,
        zohoItems,
        organizationId: orgId,
        pagesFetched,
        approvedFields,
      });

      const applied = applyZohoImportPlanToStore({
        products: store.PRODUCTS,
        stockMovements: store.STOCK_MOVEMENTS,
        plan,
        performedBy: req.user?.username || 'owner',
      });

      store.PRODUCTS = applied.products;
      store.STOCK_MOVEMENTS = applied.stockMovements;
      if (store.ZOHO) {
        store.ZOHO.lastSyncAt = new Date().toISOString();
      }
      saveStore(store);

      res.json({
        ok: true,
        organizationId: orgId,
        pagesFetched,
        totalZohoItems: plan.totalZohoItems,
        activeCount: plan.activeCount,
        inactiveCount: plan.inactiveCount,
        inserted: applied.inserted,
        updated: applied.updated,
        matched: plan.matchedCount,
        unchanged: applied.unchanged,
        skipped: applied.skipped,
        failed: applied.failed,
        duplicateConflictCount: plan.duplicateConflictCount,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: sanitizeZohoText(err instanceof Error ? err.message : 'Failed to pull items from Zoho Books.'),
      });
    }
  });

  app.post('/api/owner/products/bulk-category', requireAuth(['OWNER']), async (req, res) => {
    const confirmed = req.body?.confirmed === true;
    const targetCategory = String(req.body?.targetCategory || '').trim();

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

    const store = loadStore();
    const batchResolution = resolveProductIdsBatchPayload(req.body, store.PRODUCTS);
    if (!batchResolution.ok) {
      res.status(400).json({
        ok: false,
        error: batchResolution.error,
        errorCode: batchResolution.errorCode,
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

    const results: BulkItemOutcome[] = [];
    const validProducts: ProductRecord[] = [];
    let storeModified = false;

    for (const existing of batchResolution.products) {
      const prevCat = existing.Category;
      if (updateKms && existing.Category !== targetCategory) {
        // Update ONLY Category field, preserving all prices, stock, status, and images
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
            cacheAppsScriptToken(urlCheck.url.toString(), sheetUsername, 'OWNER', sheetToken);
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
            }>(
              urlCheck.url,
              {
                action: 'updateProductsCategoryBatch',
                token: sheetToken,
                targetCategory,
                items: batchPayloadItems,
              },
              45000
            );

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
      totalRequested: batchResolution.productIds.length,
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
    lastZohoOAuthDiag = null;
    // Never delete existing KMS product or transaction data when disconnecting Zoho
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

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(
      express.static(distDir, {
        setHeaders(res, filePath) {
          const normalized = filePath.replace(/\\/g, '/');
          if (normalized.endsWith('/manifest.json') || normalized.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (normalized.endsWith('/sw.js') || /\/workbox-[^/]+\.js$/.test(normalized)) {
            res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          } else if (normalized.endsWith('/index.html') || normalized.endsWith('/offline.html')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
          } else if (normalized.includes('/assets/')) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          }
        },
      })
    );
    app.use('/assets', (_req, res) => {
      res.status(404).end();
    });
    app.get('*', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  await new Promise<void>((resolve, reject) => {
    httpServer.once('error', (err) => {
      console.error(
        `[SERVER LISTEN ERROR] Failed to bind 0.0.0.0:${PORT}:`,
        err instanceof Error ? err.stack || err.message : err
      );
      reject(err);
    });
    httpServer.listen(PORT, '0.0.0.0', () => {
      console.log(
        `KMS Auto Traders server listening on http://0.0.0.0:${PORT} (NODE_ENV=${process.env.NODE_ENV || 'development'})`
      );
      resolve();
    });
  });
}

process.on('uncaughtException', (err) => {
  console.error('[UNCAUGHT EXCEPTION]', err instanceof Error ? err.stack || err.message : err);
  process.exit(1);
});

process.on('unhandledRejection', (reason) => {
  console.error(
    '[UNHANDLED REJECTION]',
    reason instanceof Error ? reason.stack || reason.message : reason
  );
});

startServer().catch((err) => {
  console.error(
    '[FATAL STARTUP ERROR]',
    err instanceof Error ? err.stack || err.message : err
  );
  process.exit(1);
});
