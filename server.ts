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
  type HomeOfferSlotItem,
  type HomeOffersConfig,
  type HomeOffersPublishStatus,
  type OwnerNotificationPrefs,
  type PublicHomeGroupKey,
  type PublicHomeVisibilityConfig,
  type WhatsAppOtpLiveTestRecord,
} from './appsScriptSettings.ts';
import {
  buildCustomersCsv,
  dispatchCustomerOtpMessage,
  dispatchOwnerNewCustomerAlerts,
  dispatchWhatsAppOtpMessage,
  generateOtpCode,
  getExternalMessagingConfigStatus,
  getWhatsAppOtpProviderDiagnostics,
  hashOtpCode,
  normalizeIndianMobile,
  sanitizeOptionalAddress,
  sanitizeOptionalEmail,
  verifyOtpHash,
  type CustomerOtpChallenge,
  type OwnerNotificationRecord,
} from './customerOtpService.ts';
import {
  clearPersistedAppsScriptTokens,
  extractAppsScriptTokenExpiry,
  extractAppsScriptTokenRole,
  getNormalizedAppsScriptKey,
  getPersistedAppsScriptSessionStatus,
  markPersistedAppsScriptSessionExpired,
  persistAppsScriptSessionToken,
  readPersistedAppsScriptToken,
  type AppsScriptSessionStatus,
  type PersistedAppsScriptSession,
} from './appsScriptAuthStore.ts';
import {
  AppsScriptDiagnosticError,
  executeAppsScriptFetchWithRetry,
  isReadOnlyAppsScriptAction,
  type AppsScriptFailureCategory,
} from './appsScriptDiagnostics.ts';
import {
  isBatteryProduct,
  normalizeSerialNumber,
  resolveWarrantyStatus,
  type BatterySerialAuditRecord,
  type BatterySerialRecord,
} from './batterySerials.ts';
import {
  TransactionError,
  executeCancelSaleTransaction,
  executeDeletePurchaseTransaction,
  executeDeleteSaleTransaction,
  executeEditPurchaseTransaction,
  executeEditSaleTransaction,
  executeFinalizeDraftSaleTransaction,
  executePurchaseTransaction,
  executeSaleTransaction,
  executeUpdateBatteryWarrantyTransaction,
  isFinalizedSale,
} from './batterySerialTransactions.ts';
import {
  DEFAULT_MRP_MECHANIC_DISCOUNT_PCT,
  DEFAULT_MRP_RETAIL_DISCOUNT_PCT,
  DEFAULT_PRICING_SETTINGS,
  buildOldStockPreview,
  calculateMrpBasedPricing,
  calculateProductPricing,
  normalizeBrandKey,
  normalizeCategoryKey,
  normalizePricingSettings,
  roundCurrency,
  sanitizeMarginPct,
  sanitizeRoundOffMode,
  isSyntheticProductId,
  validateProductPricing,
  verifyPriceBatchReadback,
  type CategoryMarginRule,
  type MarginSource,
  type PricingSettingsConfig,
  type SheetPricingSnapshot,
} from './automaticPricing.ts';
import {
  DEFAULT_LOYALTY_CONFIG,
  buildOwnerMonthlyLoyaltyTable,
  computeMechanicWalletSnapshot,
  getMechanicMonthlyEligibleStats,
  normalizeLoyaltyConfig,
  previewMechanicInvoiceLoyalty,
  toMonthKey,
  type MechanicInvoiceDiscountRecord,
  type MechanicLoyaltyConfig,
  type MechanicRewardApprovalRecord,
  type MechanicRewardLedgerRecord,
  type MechanicRewardSettlementRecord,
  type SettlementMethod,
} from './mechanicLoyalty.ts';
import { createPool } from './src/db/index.ts';
import {
  applyBackupRetention,
  createEncryptedPostgresBackup,
  detectBackupKeySource,
  getBackupOverdueHours,
  getDuplicateSkuGroups,
  getKeyFingerprint,
  getTierDirName,
  getTierRetentionLimits,
  isValidBackupId,
  listAllTierBackupManifests,
  listBackupManifests,
  loadBackupKey,
  markManifestVerified,
  normalizeBackupTier,
  readDecryptedBackupTables,
  resolveTierBackupDir,
  runPostgresIntegrityCheck,
  TIER_RETENTION_LIMITS,
  verifyAllHistoricalBackups,
  verifyEncryptedPostgresBackup,
  type BackupTier,
} from './erpBackupManager.ts';
import {
  findExpenseByIdempotencyKey,
  findLinkedHistoryForEntity,
  getPostgresRecordCounts,
  hasPostgresEnv,
  hydrateStoreFromPostgres,
  listBackupLogs,
  listCustomerUsersFromPostgres,
  listExpensesFromPostgres,
  listGstRecordsFromPostgres,
  listPaymentsFromPostgres,
  listRecycleBinFromPostgres,
  listSecurityAuditLogs,
  mirrorBatteryAuditToPostgres,
  mirrorBatterySerialToPostgres,
  mirrorBrandMarginToPostgres,
  mirrorCategoryMarginToPostgres,
  mirrorCustomerUserToPostgres,
  mirrorExpenseToPostgres,
  mirrorInvoiceDiscountToPostgres,
  mirrorLeadConsentAuditToPostgres,
  mirrorLoyaltyConfigToPostgres,
  mirrorLoyaltyMonthlySummariesToPostgres,
  mirrorPriceBatchToPostgres,
  mirrorPriceHistoryEntriesToPostgres,
  mirrorPricingSettingsToPostgres,
  mirrorPricingVersionToPostgres,
  mirrorProductMarginToPostgres,
  mirrorPurchaseToPostgres,
  mirrorRewardLedgerEntryToPostgres,
  mirrorRewardSettlementToPostgres,
  mirrorStockMovementsToPostgres,
  mirrorVisitorEventToPostgres,
  mirrorVisitorLeadToPostgres,
  permanentDeleteEntityInPostgres,
  readCustomerVerificationAuditFromPostgres,
  readCustomerVerificationMetaFromPostgres,
  readHomeOffersSettingFromPostgres,
  readOwnerNotificationsFromPostgres,
  readSettingFromPostgres,
  recordBackupLog,
  recordSecurityAuditLog,
  registerPostgresWriteFailureHook,
  restoreEntityInPostgres,
  saveCustomerVerificationAuditToPostgres,
  saveCustomerVerificationMetaToPostgres,
  saveHomeOffersSettingToPostgres,
  saveOwnerNotificationsToPostgres,
  softDeleteEntityInPostgres,
  syncProductsToPostgres,
  updateCustomerStatusInPostgres,
  upsertSettingsToPostgres,
  upsertUserFullToPostgres,
  SpecialOfferDomainError,
  createSpecialOfferLeadInPostgres,
  listActiveProductsForSpecialOffersFromPostgres,
  listSpecialOfferLeadsFromPostgres,
  listSpecialOffersFromPostgres,
  saveSpecialOffersInPostgres,
  setSpecialOffersPublishStateInPostgres,
  toggleSpecialOfferActiveInPostgres,
  updateSpecialOfferLeadStatusInPostgres,
  type SpecialOfferLeadRowDto,
  type SpecialOfferLeadStatusType,
  type SpecialOfferRowDto,
  allocateNextSequenceFromPostgres,
  listStaffUsersFromPostgres,
  mirrorOrderToPostgres,
  mirrorSaleToPostgres,
  mirrorStaffIncentiveApprovalToPostgres,
  mirrorStaffIncentiveConfigToPostgres,
  mirrorStaffUserToPostgres,
  updateStaffPasswordInPostgres,
  updateStaffUserStatusInPostgres,
  deleteExpenseFromPostgres,
  mirrorEnquiryToPostgres,
  listEnquiriesFromPostgres,
  deleteEnquiryFromPostgres,
  type RecycleBinEntry,
  type SoftDeleteEntityType,
} from './src/db/kmsRepository.ts';
import {
  ENQUIRY_STATUSES,
  normalizeEnquiryRecord,
  normalizeEnquiryStatus,
  sortEnquiriesNewestFirst,
} from './src/utils/enquiryUtils.ts';
import {
  ACTIVE_PENDING_ORDER_STATUSES,
  ALLOWED_STAFF_ORDER_STATUSES,
  DEFAULT_STAFF_INCENTIVE_CONFIG,
  buildStaffReportsCsv,
  computeStaffIncentiveForRow,
  extractMaxOrderSequence,
  extractMaxStaffSequence,
  formatOrderCode,
  formatStaffCode,
  isStaffResponsibleForOrder,
  isStaffResponsibleForSale,
  matchesDateRangeFilter,
  normalizeCanonicalOrderList,
  normalizeCanonicalOrderRecord,
  normalizeStaffIncentiveConfig,
  toSafeStaffProduct,
  toSafeStaffProfile,
  toSafeStaffSale,
  type StaffIncentiveApprovalShape,
  type StaffIncentiveConfigShape,
  type StaffOrderStatus,
  type StoreSequenceMap,
} from './staffService.ts';

dotenv.config();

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
const DATA_DIR = process.env.KMS_DATA_DIR?.trim()
  ? path.resolve(process.env.KMS_DATA_DIR.trim())
  : path.resolve(__dirname, 'data');
const UPLOADS_DIR = path.resolve(DATA_DIR, 'uploads');
const BACKUPS_DIR = path.resolve(DATA_DIR, 'backups');
const STORE_PATH = path.resolve(DATA_DIR, 'kms_store.json');
const SESSION_KEY_FILE = path.resolve(DATA_DIR, '.kms_session_key');
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

function resolvePersistentServerSecret(): string {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret) return envSecret;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (fs.existsSync(SESSION_KEY_FILE)) {
      const existing = fs.readFileSync(SESSION_KEY_FILE, 'utf8').trim();
      if (/^[0-9a-f]{64,}$/i.test(existing) || existing.length >= 32) {
        return existing;
      }
    }
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(SESSION_KEY_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    return generated;
  } catch (err) {
    console.warn(
      IS_PRODUCTION
        ? '[SECURITY WARNING] SESSION_SECRET is not set and .kms_session_key could not be persisted; using ephemeral memory secret.'
        : '[SECURITY WARNING] SESSION_SECRET is not set and .kms_session_key could not be persisted; using ephemeral memory secret.',
      err instanceof Error ? err.message : ''
    );
    return crypto.randomBytes(32).toString('hex');
  }
}

const PERSISTENT_SERVER_SECRET = resolvePersistentServerSecret();

const cachedSheetOwnerTokens = new Map<
  string,
  { token: string; username: string; portalUsername?: string; portalUserId?: string; expiresAt: number }
>();
const expiredSheetOwnerMeta = new Map<
  string,
  { username: string; portalUsername?: string; expiresAt: number; expiredAt: number }
>();
const explicitOwnerSheetLogoutUrls = new Set<string>();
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

function getSheetEncryptionSecret(): string {
  return (process.env.SESSION_SECRET || '').trim() || PERSISTENT_SERVER_SECRET;
}

function cacheAppsScriptToken(
  rawUrl: string,
  username: string,
  role: string,
  token: string,
  meta?: { portalUsername?: string; portalUserId?: string }
): void {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  const cleanToken = String(token || '').trim();
  const cleanUser = String(username || '').trim().toLowerCase();
  const rawRole = String(role || '').trim().toUpperCase();
  const cleanRole: 'OWNER' | 'STAFF' | 'MECHANIC' =
    rawRole === 'MECHANIC' ? 'MECHANIC' : rawRole === 'STAFF' ? 'STAFF' : 'OWNER';
  const cleanPortalUser = String(meta?.portalUsername || '').trim().toLowerCase();
  const cleanPortalUserId = String(meta?.portalUserId || '').trim();
  if (!urlKey || !cleanToken) return;
  const tokenRole = extractAppsScriptTokenRole(cleanToken);
  if (tokenRole && tokenRole !== cleanRole) {
    throw new Error(`Security policy violation: ${cleanRole} session cannot store or use a ${tokenRole} token.`);
  }
  const expiresAt = extractAppsScriptTokenExpiry(cleanToken);
  if (expiresAt <= Date.now()) {
    throw new Error('Apps Script session token is already expired.');
  }

  if (cleanRole === 'OWNER') {
    expiredSheetOwnerMeta.delete(urlKey);
    explicitOwnerSheetLogoutUrls.delete(urlKey);
    cachedSheetOwnerTokens.set(urlKey, {
      token: cleanToken,
      username: cleanUser || 'owner',
      ...(cleanPortalUser ? { portalUsername: cleanPortalUser } : {}),
      ...(cleanPortalUserId ? { portalUserId: cleanPortalUserId } : {}),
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
      username:
        cleanUser || (cleanRole === 'OWNER' ? 'owner' : cleanRole === 'STAFF' ? 'staff' : 'mechanic'),
      ...(cleanPortalUser ? { portalUsername: cleanPortalUser } : {}),
      ...(cleanPortalUserId ? { portalUserId: cleanPortalUserId } : {}),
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
  role: 'OWNER' | 'STAFF' | 'MECHANIC',
  username?: string,
  opts?: { allowOwnerFallback?: boolean }
): string {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  if (!urlKey) return '';
  const now = Date.now();
  const cleanUser = String(username || '').trim().toLowerCase();
  const allowOwnerFallback = Boolean(opts?.allowOwnerFallback);

  if (role === 'STAFF') {
    if (cleanUser) {
      const userKey = `${urlKey}|STAFF|${cleanUser}`;
      const memStaff = cachedSheetUserTokens.get(userKey);
      if (memStaff && memStaff.expiresAt > now) {
        const embedded = extractAppsScriptTokenRole(memStaff.token);
        if (!embedded || embedded === 'STAFF') {
          return memStaff.token;
        }
        cachedSheetUserTokens.delete(userKey);
      }
      if (memStaff) cachedSheetUserTokens.delete(userKey);
    }
    try {
      const persistedStaff = readPersistedAppsScriptToken({
        store: loadStore(),
        rawUrl: urlKey,
        role: 'STAFF',
        username: cleanUser || undefined,
        encryptionSecret: getSheetEncryptionSecret(),
        now,
      });
      if (persistedStaff?.token) {
        const embeddedRole = extractAppsScriptTokenRole(persistedStaff.token);
        if (persistedStaff.role === 'STAFF' && (!embeddedRole || embeddedRole === 'STAFF')) {
          if (persistedStaff.username) {
            cachedSheetUserTokens.set(`${urlKey}|STAFF|${persistedStaff.username}`, {
              token: persistedStaff.token,
              expiresAt: persistedStaff.expiresAt,
            });
          }
          return persistedStaff.token;
        }
      }
    } catch {
      return '';
    }
    return '';
  }

  if (role === 'MECHANIC') {
    const enforceNotOwner = !allowOwnerFallback;
    if (cleanUser) {
      const userKey = `${urlKey}|MECHANIC|${cleanUser}`;
      const memMech = cachedSheetUserTokens.get(userKey);
      if (memMech && memMech.expiresAt > now) {
        if (!enforceNotOwner || extractAppsScriptTokenRole(memMech.token) !== 'OWNER') {
          return memMech.token;
        }
        cachedSheetUserTokens.delete(userKey);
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
        const embeddedRole = extractAppsScriptTokenRole(persistedMech.token);
        if (enforceNotOwner && (persistedMech.role === 'OWNER' || embeddedRole === 'OWNER')) {
          return '';
        }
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
      // Fall through to RAM owner fallback ONLY if explicitly allowed for OWNER role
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
  if (ownerEntry) {
    markOwnerSheetSessionExpired(urlKey, ownerEntry.username, ownerEntry.expiresAt);
  }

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
      expiredSheetOwnerMeta.delete(urlKey);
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

function markOwnerSheetSessionExpired(
  rawUrl: string,
  username?: string,
  expiresAt?: number
): void {
  const urlKey = getNormalizedAppsScriptKey(rawUrl);
  if (!urlKey) return;
  const now = Date.now();
  const prevRam = cachedSheetOwnerTokens.get(urlKey);
  const resolvedUser = String(username || prevRam?.username || '').trim().toLowerCase();
  const resolvedExp = Math.min(Number(expiresAt ?? prevRam?.expiresAt ?? now), now);

  cachedSheetOwnerTokens.delete(urlKey);
  for (const key of cachedSheetUserTokens.keys()) {
    if (key.startsWith(`${urlKey}|OWNER|`)) {
      cachedSheetUserTokens.delete(key);
    }
  }
  expiredSheetOwnerMeta.set(urlKey, {
    username: resolvedUser,
    expiresAt: resolvedExp,
    expiredAt: now,
  });
  invalidateOwnerProductsSyncCache(urlKey);

  try {
    markPersistedAppsScriptSessionExpired({
      storePath: STORE_PATH,
      loadLatestStore: loadStore,
      rawUrl: urlKey,
      role: 'OWNER',
      username: resolvedUser || undefined,
      now,
    });
  } catch {
    // Non-fatal
  }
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
    expiredSheetOwnerMeta.delete(urlKey);
    if (cleanUser) {
      cachedSheetUserTokens.delete(`${urlKey}|OWNER|${cleanUser}`);
    } else {
      for (const key of cachedSheetUserTokens.keys()) {
        if (key.startsWith(`${urlKey}|OWNER|`)) {
          cachedSheetUserTokens.delete(key);
        }
      }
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

interface ResolvedOwnerSheetSession {
  status: AppsScriptSessionStatus;
  active: boolean;
  connected: boolean;
  expired: boolean;
  token: string;
  username: string;
  portalUsername: string;
  role: 'OWNER' | '';
  expiresAt: number;
  expiredAt: number;
  urlKey: string;
  appsScriptUrl: string;
}

function resolveActiveOwnerSheetSession(opts: {
  store?: StoreData;
  rawUrl?: string;
  req?: AuthenticatedRequest;
  sheetUsername?: string;
}): ResolvedOwnerSheetSession {
  const store = opts.store || loadStore();
  if (opts.req) {
    const portalUser = opts.req.user;
    if (!portalUser || portalUser.role !== 'OWNER' || !validateActiveSessionUser(portalUser).ok) {
      return {
        status: 'NOT_AUTHENTICATED',
        active: false,
        connected: false,
        expired: false,
        token: '',
        username: '',
        portalUsername: '',
        role: '',
        expiresAt: 0,
        expiredAt: 0,
        urlKey: '',
        appsScriptUrl: '',
      };
    }
  }

  const candidateUrl = String(opts.rawUrl || store.SETTINGS.appsScriptUrl || '').trim();
  const urlKey = getNormalizedAppsScriptKey(candidateUrl);
  if (!urlKey) {
    return {
      status: 'NOT_AUTHENTICATED',
      active: false,
      connected: false,
      expired: false,
      token: '',
      username: '',
      portalUsername: opts.req?.user?.username || '',
      role: '',
      expiresAt: 0,
      expiredAt: 0,
      urlKey: '',
      appsScriptUrl: '',
    };
  }

  const now = Date.now();
  const secret = getSheetEncryptionSecret();
  const cleanSheetUser = String(opts.sheetUsername || '').trim().toLowerCase();

  // Check authoritative RAM entry first
  const ramOwner = cachedSheetOwnerTokens.get(urlKey);
  if (ramOwner) {
    if (ramOwner.expiresAt > now && ramOwner.token && extractAppsScriptTokenRole(ramOwner.token) !== 'MECHANIC') {
      if (!cleanSheetUser || ramOwner.username.toLowerCase() === cleanSheetUser) {
        return {
          status: 'AUTHENTICATED',
          active: true,
          connected: true,
          expired: false,
          token: ramOwner.token,
          username: ramOwner.username,
          portalUsername: ramOwner.portalUsername || opts.req?.user?.username || '',
          role: 'OWNER',
          expiresAt: ramOwner.expiresAt,
          expiredAt: 0,
          urlKey,
          appsScriptUrl: urlKey,
        };
      }
    } else if (ramOwner.expiresAt <= now) {
      markOwnerSheetSessionExpired(urlKey, ramOwner.username, ramOwner.expiresAt);
    }
  }

  // Hydrate from persisted AES-256-GCM store if RAM missed (e.g. server restart)
  try {
    const persistedOwner = readPersistedAppsScriptToken({
      store,
      rawUrl: urlKey,
      role: 'OWNER',
      username: cleanSheetUser || undefined,
      encryptionSecret: secret,
      now,
    });
    if (persistedOwner?.token && extractAppsScriptTokenRole(persistedOwner.token) !== 'MECHANIC') {
      expiredSheetOwnerMeta.delete(urlKey);
      cachedSheetOwnerTokens.set(urlKey, {
        token: persistedOwner.token,
        username: persistedOwner.username,
        ...(persistedOwner.portalUsername ? { portalUsername: persistedOwner.portalUsername } : {}),
        ...(persistedOwner.portalUserId ? { portalUserId: persistedOwner.portalUserId } : {}),
        expiresAt: persistedOwner.expiresAt,
      });
      if (persistedOwner.username) {
        cachedSheetUserTokens.set(`${urlKey}|OWNER|${persistedOwner.username}`, {
          token: persistedOwner.token,
          expiresAt: persistedOwner.expiresAt,
        });
      }
      return {
        status: 'AUTHENTICATED',
        active: true,
        connected: true,
        expired: false,
        token: persistedOwner.token,
        username: persistedOwner.username,
        portalUsername: persistedOwner.portalUsername || opts.req?.user?.username || '',
        role: 'OWNER',
        expiresAt: persistedOwner.expiresAt,
        expiredAt: 0,
        urlKey,
        appsScriptUrl: urlKey,
      };
    }
  } catch {
    // Fall through to expired/not-authenticated check
  }

  const persistedStatus = getPersistedAppsScriptSessionStatus({
    store,
    rawUrl: urlKey,
    role: 'OWNER',
    username: cleanSheetUser || undefined,
    encryptionSecret: secret,
    now,
  });
  const ramExpired = expiredSheetOwnerMeta.get(urlKey);
  if (persistedStatus.expired || ramExpired) {
    return {
      status: 'EXPIRED',
      active: false,
      connected: false,
      expired: true,
      token: '',
      username: persistedStatus.username || ramExpired?.username || '',
      portalUsername: persistedStatus.portalUsername || ramExpired?.portalUsername || opts.req?.user?.username || '',
      role: '',
      expiresAt: persistedStatus.expiresAt || ramExpired?.expiresAt || 0,
      expiredAt: persistedStatus.expiredAt || ramExpired?.expiredAt || now,
      urlKey,
      appsScriptUrl: urlKey,
    };
  }

  return {
    status: 'NOT_AUTHENTICATED',
    active: false,
    connected: false,
    expired: false,
    token: '',
    username: '',
    portalUsername: opts.req?.user?.username || '',
    role: '',
    expiresAt: 0,
    expiredAt: 0,
    urlKey,
    appsScriptUrl: urlKey,
  };
}

function getOwnerSheetSessionStatusPayload(
  store: StoreData,
  rawUrl: string,
  req?: AuthenticatedRequest
): {
  status: AppsScriptSessionStatus;
  connected: boolean;
  expired: boolean;
  username: string;
  portalUsername: string;
  role: 'OWNER' | '';
  expiresAt: number;
  expiredAt: number;
  appsScriptUrl: string;
} {
  const session = resolveActiveOwnerSheetSession({ store, rawUrl, req });
  return {
    status: session.status,
    connected: Boolean(session.active && session.token),
    expired: session.expired,
    username: session.username,
    portalUsername: session.portalUsername,
    role: session.role,
    expiresAt: session.expiresAt,
    expiredAt: session.expiredAt,
    appsScriptUrl: session.appsScriptUrl,
  };
}

interface ResolvedMechanicSheetSession {
  status: AppsScriptSessionStatus;
  active: boolean;
  connected: boolean;
  expired: boolean;
  token: string;
  username: string;
  portalUsername: string;
  role: 'MECHANIC' | '';
  expiresAt: number;
  expiredAt: number;
  urlKey: string;
  appsScriptUrl: string;
}

function resolveActiveMechanicSession(opts: {
  store?: StoreData;
  rawUrl?: string;
  req?: AuthenticatedRequest;
  sheetUsername?: string;
}): ResolvedMechanicSheetSession {
  const store = opts.store || loadStore();
  if (opts.req) {
    const portalUser = opts.req.user;
    if (!portalUser || (portalUser.role !== 'MECHANIC' && portalUser.role !== 'OWNER') || !validateActiveSessionUser(portalUser).ok) {
      return {
        status: 'NOT_AUTHENTICATED',
        active: false,
        connected: false,
        expired: false,
        token: '',
        username: '',
        portalUsername: '',
        role: '',
        expiresAt: 0,
        expiredAt: 0,
        urlKey: '',
        appsScriptUrl: '',
      };
    }
  }

  const candidateUrl = String(opts.rawUrl || store.SETTINGS.appsScriptUrl || '').trim();
  const urlKey = getNormalizedAppsScriptKey(candidateUrl);
  if (!urlKey) {
    return {
      status: 'NOT_AUTHENTICATED',
      active: false,
      connected: false,
      expired: false,
      token: '',
      username: '',
      portalUsername: opts.req?.user?.username || '',
      role: '',
      expiresAt: 0,
      expiredAt: 0,
      urlKey: '',
      appsScriptUrl: '',
    };
  }

  const now = Date.now();
  const secret = getSheetEncryptionSecret();
  const cleanSheetUser = String(opts.sheetUsername || opts.req?.user?.username || '').trim().toLowerCase();

  if (cleanSheetUser) {
    const userKey = `${urlKey}|MECHANIC|${cleanSheetUser}`;
    const memMech = cachedSheetUserTokens.get(userKey);
    if (memMech && memMech.expiresAt > now && memMech.token) {
      return {
        status: 'AUTHENTICATED',
        active: true,
        connected: true,
        expired: false,
        token: memMech.token,
        username: cleanSheetUser,
        portalUsername: opts.req?.user?.username || cleanSheetUser,
        role: 'MECHANIC',
        expiresAt: memMech.expiresAt,
        expiredAt: 0,
        urlKey,
        appsScriptUrl: urlKey,
      };
    }
  }

  try {
    const persistedMech = readPersistedAppsScriptToken({
      store,
      rawUrl: urlKey,
      role: 'MECHANIC',
      username: cleanSheetUser || undefined,
      encryptionSecret: secret,
      now,
    });
    if (persistedMech?.token && persistedMech.expiresAt > now) {
      const mechUser = persistedMech.username || cleanSheetUser;
      if (mechUser) {
        cachedSheetUserTokens.set(`${urlKey}|MECHANIC|${mechUser}`, {
          token: persistedMech.token,
          expiresAt: persistedMech.expiresAt,
        });
      }
      return {
        status: 'AUTHENTICATED',
        active: true,
        connected: true,
        expired: false,
        token: persistedMech.token,
        username: mechUser,
        portalUsername: persistedMech.portalUsername || opts.req?.user?.username || mechUser,
        role: 'MECHANIC',
        expiresAt: persistedMech.expiresAt,
        expiredAt: 0,
        urlKey,
        appsScriptUrl: urlKey,
      };
    }
  } catch {
    // Fall through
  }

  const persistedStatus = getPersistedAppsScriptSessionStatus({
    store,
    rawUrl: urlKey,
    role: 'MECHANIC',
    username: cleanSheetUser || undefined,
    encryptionSecret: secret,
    now,
  });

  if (persistedStatus.expired) {
    return {
      status: 'EXPIRED',
      active: false,
      connected: false,
      expired: true,
      token: '',
      username: persistedStatus.username || cleanSheetUser,
      portalUsername: persistedStatus.portalUsername || opts.req?.user?.username || '',
      role: '',
      expiresAt: persistedStatus.expiresAt,
      expiredAt: persistedStatus.expiredAt || now,
      urlKey,
      appsScriptUrl: urlKey,
    };
  }

  return {
    status: 'NOT_AUTHENTICATED',
    active: false,
    connected: false,
    expired: false,
    token: '',
    username: cleanSheetUser,
    portalUsername: opts.req?.user?.username || '',
    role: '',
    expiresAt: 0,
    expiredAt: 0,
    urlKey,
    appsScriptUrl: urlKey,
  };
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
const SESSION_SECRET = PERSISTENT_SERVER_SECRET;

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
  Pricing_Version?: number;
  Last_Price_Updated_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

interface UserRecord {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  Customer_Code?: string;
  Staff_Code?: string;
  Vehicle_Model?: string;
  Email?: string;
  Address?: string;
  Joining_Date?: string;
  Designation?: string;
  Updated_By?: string;
  Phone_Verified?: boolean;
  Verification_Status?: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  Verified_At?: string;
  Verified_By?: string;
  Rejected_At?: string;
  Rejected_Reason?: string;
  Last_Login_At?: string;
  Password_Hash: string;
  Salt: string;
  Active: boolean;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
  Created_At: string;
  Updated_At?: string;
  Password_Reset_Token_Hash?: string;
  Password_Reset_Salt?: string;
  Password_Reset_Expires?: number;
  Password_Reset_Attempts?: number;
  Password_Reset_Issued_By?: 'OWNER_ASSISTED' | 'OTP_SMS' | 'OTP_WHATSAPP';
  Password_Reset_Verify_Token_Hash?: string;
  Password_Reset_Verify_Expires?: number;
  Password_Changed_At?: string;
  Session_Version?: number;
}

interface CustomerVerificationMetaRecord {
  status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  verifiedAt?: string;
  verifiedBy?: string;
  rejectedAt?: string;
  rejectedReason?: string;
  updatedAt: string;
}

interface CustomerVerificationAuditRecord {
  auditId: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  action: 'REGISTERED_UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  previousStatus?: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  newStatus: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  actorRole: 'CUSTOMER' | 'OWNER' | 'ADMIN';
  actorUsername: string;
  note?: string;
  createdAt: string;
}

interface PurchaseRecord {
  Purchase_ID: string;
  Date: string;
  Supplier_Name: string;
  Invoice_No: string;
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Brand?: string;
  Quantity: number;
  Purchase_Price: number;
  Total_Amount: number;
  Serial_Numbers?: string[];
  Warranty_Months?: number;
  Notes: string;
  Entered_By: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

interface SaleRecord {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Status?: 'FINALIZED' | 'DRAFT' | 'CANCELLED';
  Buyer_Type: 'CUSTOMER' | 'MECHANIC';
  Buyer_Name: string;
  Buyer_User_ID: string;
  Buyer_Phone?: string;
  Gross_Amount?: number;
  Gst_Amount?: number;
  Invoice_Discount_Pct?: number;
  Invoice_Discount_Amount?: number;
  Wallet_Redeemed_Amount?: number;
  Return_Adjustment_Amount?: number;
  Applied_Slab_Id?: string;
  Applied_Slab_Label?: string;
  Is_Test_Invoice?: boolean;
  Subtotal: number;
  Total_Amount: number;
  Points_Earned: number;
  Payment_Mode: string;
  Credit_Status?: 'PENDING' | 'PAID';
  Credit_Paid_At?: string;
  Credit_Settled_Mode?: 'CASH' | 'UPI';
  Cancelled_At?: string;
  Cancelled_By?: string;
  Entered_By: string;
  Staff_User_ID?: string;
  Staff_Code?: string;
  Staff_Name?: string;
  Customer_Code?: string;
  Gst_Enabled?: boolean;
  Idempotency_Key?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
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
  Serial_Numbers?: string[];
  Warranty_Months?: number;
  Warranty_Start_Date?: string;
  Warranty_Expiry_Date?: string;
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
  publicHomeVisibility?: PublicHomeVisibilityConfig;
  homeOffers?: HomeOffersConfig;
  homeHeroImageUrl?: string;
  ownerNotificationPrefs?: OwnerNotificationPrefs;
  whatsappOtpLiveTest?: WhatsAppOtpLiveTestRecord;
  updatedAt?: string;
  settingsVersion?: number;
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
  Subtotal?: number;
  Gst_Amount?: number;
  Gst_Enabled?: boolean;
  Total_Qty?: number;
  Total_Amount: number;
  Estimated_Points: number;
  Status: StaffOrderStatus;
  Staff_User_ID?: string;
  Staff_Code?: string;
  Staff_Name?: string;
  Idempotency_Key?: string;
  Updated_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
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

interface VisitorEventRecord {
  Event_ID: string;
  Timestamp: string;
  Path: string;
  Product_ID?: string;
  Product_Name?: string;
  Traffic_Source: string;
  Device_Type: 'Mobile' | 'Desktop' | 'Tablet';
  Country: string;
  City: string;
  Is_Returning: boolean;
  Visitor_Hash: string;
}

type LeadSubscriptionStatus = 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'NO_CONSENT';

interface VisitorLeadRecord {
  Lead_ID: string;
  Name: string;
  Email: string;
  Mobile?: string;
  Marketing_Consent: boolean;
  Subscription_Status?: LeadSubscriptionStatus;
  Date_Registered: string;
  Unsubscribe_Date?: string;
  Consent_Updated_At?: string;
  Unsubscribe_Token_Hash?: string;
  Unsubscribe_Token_Expires_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

interface LeadConsentAuditRecord {
  Audit_ID: string;
  Lead_ID: string;
  Email: string;
  Action:
    | 'SUBSCRIBED'
    | 'REGISTERED_NO_CONSENT'
    | 'DUPLICATE_IGNORED'
    | 'UNSUBSCRIBED_BY_TOKEN'
    | 'REVOKED_BY_OWNER';
  Previous_Consent: boolean | null;
  New_Consent: boolean;
  Previous_Status: LeadSubscriptionStatus | null;
  New_Status: LeadSubscriptionStatus;
  Actor: string;
  Timestamp: string;
  Note?: string;
}

interface CustomerEnquiryRecord {
  Enquiry_ID: string;
  Customer_Name: string;
  Business_Name?: string;
  Email: string;
  Mobile: string;
  Requirement: string;
  Message: string;
  Status: 'NEW' | 'CONTACTED' | 'FOLLOW-UP' | 'CONVERTED' | 'CLOSED';
  Date: string;
  Updated_At?: string;
  Idempotency_Key?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

interface PriceBatchBackupEntry {
  productId: string;
  sku: string;
  productName: string;
  brand?: string;
  mrp: number;
  purchasePrice: number;
  previousRetailPrice: number;
  newRetailPrice: number;
  previousMechanicPrice: number;
  newMechanicPrice: number;
}

interface PriceUpdateBatchRecord {
  batchId: string;
  pricingVersion?: number;
  updateType: string;
  status: 'COMPLETED' | 'PARTIAL' | 'FAILED' | 'ROLLED_BACK';
  sheetsSyncStatus?: 'SYNCED' | 'PARTIAL' | 'FAILED' | 'PENDING';
  performedBy: string;
  createdAt: string;
  totalSelected: number;
  updatedCount: number;
  failedCount: number;
  skippedCount: number;
  validationErrorCount: number;
  failedProductIds?: string[];
  lastSyncAttemptAt?: string;
  driveBackupUrl?: string;
  localBackupFile?: string;
  backupRecords: PriceBatchBackupEntry[];
  notes?: string;
  rolledBackAt?: string;
  rolledBackBy?: string;
}

interface PricingVersionRecord {
  version: number;
  batchId: string;
  publishedBy: string;
  publishedAt: string;
  updatedCount: number;
  sheetsSyncStatus: string;
  failedCount: number;
  notes?: string;
}

interface PriceHistoryAuditRecord {
  historyId: string;
  batchId?: string;
  productId: string;
  productName: string;
  sku: string;
  brand?: string;
  previousPurchasePrice: number;
  purchasePriceUsed: number;
  mrp: number;
  previousRetailPrice: number;
  newRetailPrice: number;
  previousMechanicPrice: number;
  newMechanicPrice: number;
  retailMarginPct: number;
  mechanicMarginPct: number;
  marginSource?: MarginSource;
  updateType: string;
  updatedBy: string;
  approvalDate: string;
  approvalStatus: 'APPROVED' | 'REJECTED' | 'ROLLED_BACK' | 'FAILED';
  sheetsSyncStatus: 'SYNCED' | 'FAILED' | 'SKIPPED' | 'PENDING_APPS_SCRIPT_UPDATE' | 'NOT_REQUESTED';
  errorDetails?: string;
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
  BATTERY_SERIALS: BatterySerialRecord[];
  BATTERY_SERIAL_AUDIT: BatterySerialAuditRecord[];
  VISITOR_EVENTS: VisitorEventRecord[];
  VISITOR_LEADS: VisitorLeadRecord[];
  LEAD_CONSENT_AUDIT: LeadConsentAuditRecord[];
  CUSTOMER_ENQUIRIES: CustomerEnquiryRecord[];
  SETTINGS: SettingsMap;
  PRICING_SETTINGS?: PricingSettingsConfig;
  PRICING_VERSION?: number;
  LAST_PRICE_UPDATED_AT?: string;
  PRICING_VERSIONS?: PricingVersionRecord[];
  PRICE_UPDATE_BATCHES?: PriceUpdateBatchRecord[];
  PRICE_HISTORY_AUDIT?: PriceHistoryAuditRecord[];
  MECHANIC_LOYALTY_CONFIG?: MechanicLoyaltyConfig;
  MECHANIC_INVOICE_DISCOUNTS?: MechanicInvoiceDiscountRecord[];
  MECHANIC_REWARD_LEDGER?: MechanicRewardLedgerRecord[];
  MECHANIC_REWARD_APPROVALS?: MechanicRewardApprovalRecord[];
  MECHANIC_REWARD_SETTLEMENTS?: MechanicRewardSettlementRecord[];
  EXPENSES?: Array<{
    expenseId: string;
    idempotencyKey: string;
    expenseDate: string;
    category: string;
    paymentMode: 'CASH' | 'UPI' | 'BANK' | 'CARD';
    amount: number;
    vendorName: string;
    referenceNo: string;
    notes: string;
    status: 'RECORDED' | 'VOIDED';
    createdBy: string;
    createdAt: string;
  }>;
  REVOKED_TOKENS?: Array<{ jti: string; exp: number }>;
  APPS_SCRIPT_SESSIONS?: PersistedAppsScriptSession[];
  OWNER_NOTIFICATIONS?: OwnerNotificationRecord[];
  VERIFICATION_AUDIT_LOGS?: CustomerVerificationAuditRecord[];
  CUSTOMER_VERIFICATION_META?: Record<string, CustomerVerificationMetaRecord>;
  SEQUENCES?: StoreSequenceMap;
  STAFF_INCENTIVE_CONFIG?: StaffIncentiveConfigShape;
  STAFF_INCENTIVE_PAYOUTS?: StaffIncentiveApprovalShape[];
  SPECIAL_OFFERS?: SpecialOfferRowDto[];
  SPECIAL_OFFER_LEADS?: SpecialOfferLeadRowDto[];
  RECYCLE_BIN?: RecycleBinEntry[];
}

interface SessionPayload {
  jti: string;
  userId: string;
  username: string;
  fullName: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  customerCode?: string;
  staffCode?: string;
  sessionVersion?: number;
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

function cleanAuthInput(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .trim()
    .replace(/^'+/, '')
    .trim();
}

function normalizeAuthPhoneDigits(val: unknown): string {
  const cleaned = cleanAuthInput(val);
  if (!cleaned) return '';
  const digits = cleaned.replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith('0')) {
    return digits.slice(1);
  }
  return digits;
}

function isAuthPhoneInput(raw: string): boolean {
  const cleaned = cleanAuthInput(raw);
  if (!cleaned || !/^[+\d\s\-().]+$/.test(cleaned)) return false;
  return normalizeAuthPhoneDigits(cleaned).length === 10;
}

function matchesAuthIdentifier(
  user: Pick<UserRecord, 'Username' | 'Phone' | 'Customer_Code' | 'Staff_Code'>,
  rawIdentifier: string
): boolean {
  const normUser = cleanAuthInput(rawIdentifier).toLowerCase();
  if (!normUser) return false;
  if (cleanAuthInput(user.Username).toLowerCase() === normUser) return true;
  if (user.Customer_Code && cleanAuthInput(user.Customer_Code).toLowerCase() === normUser) return true;
  if (user.Staff_Code && cleanAuthInput(user.Staff_Code).toLowerCase() === normUser) return true;
  if (isAuthPhoneInput(rawIdentifier) && user.Phone) {
    const inputPhone = normalizeAuthPhoneDigits(rawIdentifier);
    const userPhone = normalizeAuthPhoneDigits(user.Phone);
    if (inputPhone.length === 10 && userPhone.length === 10 && inputPhone === userPhone) {
      return true;
    }
  }
  return false;
}

function logServerAuthDiagnostic(
  level: 'info' | 'warn',
  event: {
    endpoint: string;
    outcome: 'SUCCESS' | 'REJECTED' | 'ERROR';
    reasonCode: string;
    credentialSource: 'ENV' | 'LOCAL_STORE' | 'GOOGLE_SHEETS_USERS' | 'NONE';
    expectedRole?: string;
    identifierKind?: 'username' | 'phone' | 'customer_code' | 'unknown';
    sheetReachable?: boolean;
    appsScriptVersion?: string;
    localCandidates?: number;
  }
): void {
  const safePayload = {
    ts: new Date().toISOString(),
    endpoint: event.endpoint,
    outcome: event.outcome,
    reasonCode: event.reasonCode,
    credentialSource: event.credentialSource,
    expectedRole: event.expectedRole || '',
    identifierKind: event.identifierKind || 'unknown',
    ...(typeof event.sheetReachable === 'boolean' ? { sheetReachable: event.sheetReachable } : {}),
    ...(event.appsScriptVersion ? { appsScriptVersion: event.appsScriptVersion } : {}),
    ...(typeof event.localCandidates === 'number' ? { localCandidates: event.localCandidates } : {}),
  };
  if (level === 'warn') {
    console.warn('[KMS_AUTH]', JSON.stringify(safePayload));
  } else {
    console.log('[KMS_AUTH]', JSON.stringify(safePayload));
  }
  void recordSecurityAuditLog({
    logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    eventType:
      event.outcome === 'SUCCESS'
        ? 'LOGIN_SUCCESS'
        : event.outcome === 'REJECTED'
          ? 'LOGIN_FAILED'
          : 'AUTH_ERROR',
    severity: event.outcome === 'SUCCESS' ? 'INFO' : event.outcome === 'ERROR' ? 'WARN' : 'WARN',
    actorRole: event.expectedRole || '',
    endpoint: event.endpoint,
    outcome: event.outcome === 'SUCCESS' ? 'SUCCESS' : 'FAILED',
    reasonCode: event.reasonCode,
    details: {
      credentialSource: event.credentialSource,
      identifierKind: event.identifierKind || 'unknown',
      ...(typeof event.sheetReachable === 'boolean' ? { sheetReachable: event.sheetReachable } : {}),
      ...(event.appsScriptVersion ? { appsScriptVersion: event.appsScriptVersion } : {}),
    },
  });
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
  const nowIso = new Date().toISOString();
  return {
    PRODUCTS: [],
    USERS: [],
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
      subtitle: 'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM',
      currency: 'INR',
      appsScriptUrl: '',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
      settingsVersion: 1,
    },
    PRICING_SETTINGS: { ...DEFAULT_PRICING_SETTINGS },
    PRICING_VERSION: 1,
    LAST_PRICE_UPDATED_AT: nowIso,
    PRICING_VERSIONS: [],
    PRICE_UPDATE_BATCHES: [],
    PRICE_HISTORY_AUDIT: [],
    MECHANIC_LOYALTY_CONFIG: { ...DEFAULT_LOYALTY_CONFIG },
    MECHANIC_INVOICE_DISCOUNTS: [],
    MECHANIC_REWARD_LEDGER: [],
    MECHANIC_REWARD_APPROVALS: [],
    MECHANIC_REWARD_SETTLEMENTS: [],
    EXPENSES: [],
    REVOKED_TOKENS: [],
    APPS_SCRIPT_SESSIONS: [],
    OWNER_NOTIFICATIONS: [],
    VERIFICATION_AUDIT_LOGS: [],
    CUSTOMER_VERIFICATION_META: {},
    SPECIAL_OFFERS: [],
    SPECIAL_OFFER_LEADS: [],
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
    u.startsWith('/src/assets/images/')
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
  } else {
    const normalizedOrders = normalizeCanonicalOrderList(parsed.ORDERS);
    if (
      normalizedOrders.length !== parsed.ORDERS.length ||
      parsed.ORDERS.some((o, idx) => !o || !o.Order_No || o.Order_No !== normalizedOrders[idx]?.Order_No)
    ) {
      migrated = true;
      parsed.ORDERS = normalizedOrders;
    }
  }
  if (!Array.isArray(parsed.CUSTOMER_SEARCHES)) {
    migrated = true;
    parsed.CUSTOMER_SEARCHES = [];
  }
  if (!Array.isArray(parsed.BATTERY_SERIALS)) {
    migrated = true;
    parsed.BATTERY_SERIALS = [];
  }
  if (!Array.isArray(parsed.BATTERY_SERIAL_AUDIT)) {
    migrated = true;
    parsed.BATTERY_SERIAL_AUDIT = [];
  }
  if (!Array.isArray(parsed.VISITOR_EVENTS)) {
    migrated = true;
    parsed.VISITOR_EVENTS = [];
  }
  if (!Array.isArray(parsed.VISITOR_LEADS)) {
    migrated = true;
    parsed.VISITOR_LEADS = [];
  } else {
    // Non-destructively backfill Subscription_Status on legacy records without overwriting dates
    for (const lead of parsed.VISITOR_LEADS) {
      if (lead && !lead.Subscription_Status) {
        lead.Subscription_Status = lead.Unsubscribe_Date
          ? 'UNSUBSCRIBED'
          : lead.Marketing_Consent
            ? 'SUBSCRIBED'
            : 'NO_CONSENT';
        migrated = true;
      }
    }
  }
  if (!Array.isArray(parsed.LEAD_CONSENT_AUDIT)) {
    migrated = true;
    parsed.LEAD_CONSENT_AUDIT = [];
  }
  if (!Array.isArray(parsed.CUSTOMER_ENQUIRIES)) {
    migrated = true;
    parsed.CUSTOMER_ENQUIRIES = [];
  } else {
    const cleanedEnquiries: CustomerEnquiryRecord[] = [];
    const seenEnqIds = new Set<string>();
    for (const rawEnq of parsed.CUSTOMER_ENQUIRIES) {
      const normalized = normalizeEnquiryRecord(rawEnq);
      if (!normalized || seenEnqIds.has(normalized.Enquiry_ID)) {
        migrated = true;
        continue;
      }
      seenEnqIds.add(normalized.Enquiry_ID);
      const idem =
        rawEnq && typeof rawEnq === 'object' && typeof rawEnq.Idempotency_Key === 'string'
          ? rawEnq.Idempotency_Key.trim()
          : '';
      cleanedEnquiries.push({
        ...normalized,
        ...(idem ? { Idempotency_Key: idem } : {}),
      });
    }
    if (cleanedEnquiries.length !== parsed.CUSTOMER_ENQUIRIES.length) {
      migrated = true;
    }
    parsed.CUSTOMER_ENQUIRIES = sortEnquiriesNewestFirst(cleanedEnquiries) as CustomerEnquiryRecord[];
  }
  if (!parsed.PRICING_SETTINGS || typeof parsed.PRICING_SETTINGS !== 'object') {
    migrated = true;
    parsed.PRICING_SETTINGS = { ...DEFAULT_PRICING_SETTINGS };
  } else {
    parsed.PRICING_SETTINGS = normalizePricingSettings(parsed.PRICING_SETTINGS);
  }
  if (typeof parsed.PRICING_VERSION !== 'number' || !Number.isFinite(parsed.PRICING_VERSION) || parsed.PRICING_VERSION < 1) {
    migrated = true;
    parsed.PRICING_VERSION = 1;
  }
  if (!parsed.LAST_PRICE_UPDATED_AT) {
    migrated = true;
    parsed.LAST_PRICE_UPDATED_AT = new Date().toISOString();
  }
  if (!Array.isArray(parsed.PRICING_VERSIONS)) {
    migrated = true;
    parsed.PRICING_VERSIONS = [];
  }
  if (!Array.isArray(parsed.PRICE_UPDATE_BATCHES)) {
    migrated = true;
    parsed.PRICE_UPDATE_BATCHES = [];
  }
  if (!Array.isArray(parsed.PRICE_HISTORY_AUDIT)) {
    migrated = true;
    parsed.PRICE_HISTORY_AUDIT = [];
  }
  if (!parsed.MECHANIC_LOYALTY_CONFIG || typeof parsed.MECHANIC_LOYALTY_CONFIG !== 'object') {
    migrated = true;
    parsed.MECHANIC_LOYALTY_CONFIG = { ...DEFAULT_LOYALTY_CONFIG };
  } else {
    parsed.MECHANIC_LOYALTY_CONFIG = normalizeLoyaltyConfig(parsed.MECHANIC_LOYALTY_CONFIG);
  }
  if (!Array.isArray(parsed.MECHANIC_INVOICE_DISCOUNTS)) {
    migrated = true;
    parsed.MECHANIC_INVOICE_DISCOUNTS = [];
  }
  if (!Array.isArray(parsed.MECHANIC_REWARD_LEDGER)) {
    migrated = true;
    parsed.MECHANIC_REWARD_LEDGER = [];
  }
  if (!Array.isArray(parsed.MECHANIC_REWARD_APPROVALS)) {
    migrated = true;
    parsed.MECHANIC_REWARD_APPROVALS = [];
  }
  if (!Array.isArray(parsed.MECHANIC_REWARD_SETTLEMENTS)) {
    migrated = true;
    parsed.MECHANIC_REWARD_SETTLEMENTS = [];
  }
  if (parsed.SETTINGS && typeof parsed.SETTINGS === 'object') {
    const settingsObj = parsed.SETTINGS as unknown as Record<string, unknown>;
    for (const key of Object.keys(settingsObj)) {
      if (key.startsWith('zoho')) {
        delete settingsObj[key];
        migrated = true;
      }
    }
  }
  if (!Array.isArray(parsed.OWNER_NOTIFICATIONS)) {
    migrated = true;
    parsed.OWNER_NOTIFICATIONS = [];
  }
  if (!Array.isArray(parsed.VERIFICATION_AUDIT_LOGS)) {
    migrated = true;
    parsed.VERIFICATION_AUDIT_LOGS = [];
  }
  if (!parsed.CUSTOMER_VERIFICATION_META || typeof parsed.CUSTOMER_VERIFICATION_META !== 'object') {
    migrated = true;
    parsed.CUSTOMER_VERIFICATION_META = {};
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
  if (!Array.isArray(parsed.RECYCLE_BIN)) {
    migrated = true;
    parsed.RECYCLE_BIN = [];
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

let storeTxQueue: Promise<void> = Promise.resolve();

function withStoreTransaction<T>(fn: (store: StoreData) => T): Promise<T> {
  const run = storeTxQueue.then(() => {
    const storeSnapshot = loadStore();
    const result = fn(storeSnapshot);
    saveStore(storeSnapshot);
    return result;
  });
  storeTxQueue = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

interface DataHealthTrackerState {
  failedApiWrites: number;
  unexpectedDeletionAttempts: number;
  lastSyncAt: string;
  lastSyncStatus: 'OK' | 'FAILED' | 'SKIPPED';
  lastSyncError: string;
  baselineCounts: {
    products: number;
    users: number;
    sales: number;
    purchases: number;
    enquiries: number;
    expenses: number;
  } | null;
}

const dataHealthTracker: DataHealthTrackerState = {
  failedApiWrites: 0,
  unexpectedDeletionAttempts: 0,
  lastSyncAt: '',
  lastSyncStatus: hasPostgresEnv() ? 'OK' : 'SKIPPED',
  lastSyncError: '',
  baselineCounts: null,
};

registerPostgresWriteFailureHook((operation, message) => {
  dataHealthTracker.failedApiWrites += 1;
  dataHealthTracker.lastSyncAt = new Date().toISOString();
  dataHealthTracker.lastSyncStatus = 'FAILED';
  dataHealthTracker.lastSyncError = `${operation}: ${message}`.slice(0, 300);
});

function mergeNonDestructiveSheetProducts(
  existingProducts: ProductRecord[],
  incomingNormalized: ProductRecord[],
  opts: { overwriteStock?: boolean; blockedDeletedIds?: Set<string> } = {}
): { merged: ProductRecord[]; added: number; updated: number } {
  if (incomingNormalized.length === 0) {
    return { merged: existingProducts.slice(), added: 0, updated: 0 };
  }
  const overwriteStock = Boolean(opts.overwriteStock);
  const blockedIds = opts.blockedDeletedIds;
  const skuCounts = new Map<string, number>();
  for (const p of existingProducts) {
    const k = String(p.SKU || '').trim().toUpperCase();
    if (k) skuCounts.set(k, (skuCounts.get(k) || 0) + 1);
  }
  const out = existingProducts.map((p) => ({ ...p }));
  const indexById = new Map<string, number>();
  const indexBySkuUnique = new Map<string, number>();
  out.forEach((p, idx) => {
    indexById.set(p.Product_ID.trim(), idx);
    const skuKey = p.SKU.trim().toUpperCase();
    if (skuKey && skuCounts.get(skuKey) === 1) {
      indexBySkuUnique.set(skuKey, idx);
    }
  });

  let added = 0;
  let updated = 0;
  for (const inc of incomingNormalized) {
    const pidKey = inc.Product_ID.trim();
    if (blockedIds?.has(pidKey)) continue;
    const skuKey = inc.SKU.trim().toUpperCase();
    let idx = indexById.get(pidKey);
    if (idx === undefined && skuKey) {
      idx = indexBySkuUnique.get(skuKey);
    }
    if (idx !== undefined && blockedIds?.has(out[idx].Product_ID.trim())) {
      continue;
    }
    if (idx !== undefined) {
      const prev = out[idx];
      out[idx] = {
        ...inc,
        Product_ID: prev.Product_ID,
        Current_Stock: overwriteStock
          ? inc.Current_Stock
          : Number.isFinite(prev.Current_Stock)
            ? prev.Current_Stock
            : inc.Current_Stock,
        ...(prev.Zoho_Item_ID ? { Zoho_Item_ID: prev.Zoho_Item_ID } : {}),
        ...(prev.Is_Deleted ? { Is_Deleted: prev.Is_Deleted, Deleted_At: prev.Deleted_At } : {}),
      };
      updated++;
    } else {
      const nextIdx = out.length;
      out.push(inc);
      indexById.set(pidKey, nextIdx);
      added++;
    }
  }
  return { merged: out, added, updated };
}

function archiveToRecycleBin(store: StoreData, entry: RecycleBinEntry): void {
  if (!Array.isArray(store.RECYCLE_BIN)) store.RECYCLE_BIN = [];
  const filtered = store.RECYCLE_BIN.filter(
    (item) => !(item.entityType === entry.entityType && item.id === entry.id)
  );
  filtered.unshift(entry);
  store.RECYCLE_BIN = filtered.slice(0, 5000);
}

const recentMemoryAuditLogs: Array<{
  logId: string;
  eventType: string;
  severity: string;
  actorUserId: string;
  actorUsername: string;
  actorRole: string;
  ipAddress: string;
  endpoint: string;
  outcome: string;
  reasonCode: string;
  details: Record<string, unknown>;
  createdAt: string;
}> = [];

function logErpAuditEvent(opts: {
  eventType: string;
  severity?: 'INFO' | 'WARN' | 'CRITICAL';
  user?: SessionPayload | null;
  ip?: string;
  endpoint?: string;
  outcome?: 'ALLOWED' | 'BLOCKED' | 'FAILED' | 'SUCCESS';
  reasonCode?: string;
  recordId?: string;
  previousValues?: unknown;
  newValues?: unknown;
  extra?: Record<string, unknown>;
}): void {
  const entry = {
    logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
    eventType: opts.eventType,
    severity: opts.severity || 'INFO',
    actorUserId: opts.user?.userId || '',
    actorUsername: opts.user?.username || '',
    actorRole: opts.user?.role || '',
    ipAddress: opts.ip || '',
    endpoint: opts.endpoint || '',
    outcome: opts.outcome || 'SUCCESS',
    reasonCode: opts.reasonCode || opts.recordId || '',
    details: {
      ...(opts.recordId ? { recordId: opts.recordId } : {}),
      ...(opts.previousValues !== undefined ? { previousValues: opts.previousValues } : {}),
      ...(opts.newValues !== undefined ? { newValues: opts.newValues } : {}),
      ...(opts.extra || {}),
    },
  };
  recentMemoryAuditLogs.unshift({ ...entry, createdAt: new Date().toISOString() });
  if (recentMemoryAuditLogs.length > 500) {
    recentMemoryAuditLogs.length = 500;
  }
  void recordSecurityAuditLog(entry);
}

function computeAvailability(currentStock: number, minimumStock: number, status: string): string {
  const normalizedStatus = String(status || 'ACTIVE').trim().toUpperCase();
  if (normalizedStatus === 'INACTIVE' || normalizedStatus === 'DISABLED') return 'Unavailable';
  if (!Number.isFinite(currentStock)) return 'Unavailable';
  const safeStock = Math.max(0, Math.floor(currentStock));
  const safeMin = Number.isFinite(minimumStock) ? Math.max(0, Math.floor(minimumStock)) : 0;
  if (safeStock <= 0) return 'Out of Stock';
  if (safeMin > 0 && safeStock <= safeMin) return 'Low Stock';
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
  const activeUser = store.USERS.find((u) => u.User_ID === payload.userId && u.Active && !u.Is_Deleted);
  if (!activeUser) {
    return { ok: false, status: 401, error: 'Account is inactive or no longer exists. Please sign in again.' };
  }
  if (activeUser.Role !== payload.role) {
    return { ok: false, status: 403, error: 'Access denied for this role.' };
  }
  const currentSessionVersion = Number(activeUser.Session_Version || 1);
  const tokenSessionVersion = Number(payload.sessionVersion || 1);
  if (tokenSessionVersion < currentSessionVersion) {
    return {
      ok: false,
      status: 401,
      error: 'Your session expired because your password was changed. Please sign in again.',
    };
  }
  return { ok: true };
}

function requireAuth(allowedRoles: Array<'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER'>) {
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
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Security headers compatible with AI Studio preview iframe, Vite/Tailwind assets, and Google Drive/Fonts
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
    res.setHeader(
      'Content-Security-Policy',
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src 'self' data: https://fonts.gstatic.com",
        "img-src 'self' data: blob: https:",
        "connect-src 'self' https: http:",
        "object-src 'none'",
        "base-uri 'self'",
      ].join('; ')
    );
    next();
  });

  // Canonical API path normalizer & nested route rewrite:
  // If a request hits //api or a nested client route like /owner-dashboard/api/*, rewrite to /api/*
  // This completely eliminates "Unexpected token '<'" caused by relative fetch() calls resolving under SPA paths.
  app.use((req, _res, next) => {
    if (req.url.startsWith('//api')) {
      req.url = req.url.slice(1);
    } else if (!req.url.startsWith('/api/') && !req.url.startsWith('/api?') && req.url !== '/api') {
      const apiMatch = req.url.match(/^(\/[^?#]+)?\/api(\/.*|\?.*)?$/);
      if (apiMatch && apiMatch[1]) {
        req.url = `/api${apiMatch[2] || ''}`;
      }
    }
    next();
  });

  app.use(express.json({ limit: '12mb' }));

  // Sliding-window auth brute-force rate limiter
  const AUTH_RATE_LIMIT_WINDOW_MS = Math.max(60_000, Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000));
  const AUTH_RATE_LIMIT_MAX = Math.max(5, Number(process.env.AUTH_RATE_LIMIT_MAX || 25));
  const authAttemptsByKey = new Map<string, number[]>();

  const authRateLimiter = (req: Request, res: Response, next: NextFunction) => {
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown').trim();
    const bucketKey = `${ip}:${req.path}`;
    const now = Date.now();
    const cutoff = now - AUTH_RATE_LIMIT_WINDOW_MS;
    const recent = (authAttemptsByKey.get(bucketKey) || []).filter((ts) => ts > cutoff);
    if (recent.length >= AUTH_RATE_LIMIT_MAX) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + AUTH_RATE_LIMIT_WINDOW_MS - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'RATE_LIMITED',
        severity: 'WARN',
        ipAddress: ip,
        endpoint: req.path,
        outcome: 'BLOCKED',
        reasonCode: 'AUTH_RATE_LIMIT_EXCEEDED',
        details: { retryAfterSec, windowMs: AUTH_RATE_LIMIT_WINDOW_MS },
      });
      res.status(429).json({
        ok: false,
        error: `Too many sign-in attempts. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    recent.push(now);
    authAttemptsByKey.set(bucketKey, recent);
    if (authAttemptsByKey.size > 5000) {
      for (const [k, vals] of authAttemptsByKey.entries()) {
        const filtered = vals.filter((ts) => ts > cutoff);
        if (filtered.length === 0) authAttemptsByKey.delete(k);
        else authAttemptsByKey.set(k, filtered);
      }
    }
    next();
  };

  app.use('/api/auth/login', authRateLimiter);
  app.use('/api/staff/login', authRateLimiter);
  app.use('/api/staff/auth/login', authRateLimiter);
  app.use('/api/auth/staff/login', authRateLimiter);
  app.use('/api/auth/staff-login', authRateLimiter);
  app.use('/api/mechanic/login', authRateLimiter);
  app.use('/api/auth/claim-owner', authRateLimiter);
  app.use('/api/owner/sheets-auth', authRateLimiter);
  app.use('/api/mechanic/sheets-auth', authRateLimiter);
  app.use('/api/customer/auth', authRateLimiter);
  app.use('/api/public/enquiries', authRateLimiter);
  app.use('/api/public/special-offers/enquire', authRateLimiter);
  app.use('/api/owner/backups/create', authRateLimiter);
  app.use('/api/owner/backups/verify', authRateLimiter);
  app.use('/api/owner/backups/recover-records', authRateLimiter);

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

  // Hydrate ERP runtime state from PostgreSQL (Single Source of Truth) without wiping DB
  if (hasPostgresEnv()) {
    try {
      const startupStore = loadStore();
      const hydrated = await hydrateStoreFromPostgres(startupStore);
      dataHealthTracker.lastSyncAt = new Date().toISOString();
      if (hydrated.hydrated) {
        saveStore(startupStore);
        dataHealthTracker.lastSyncStatus = 'OK';
        dataHealthTracker.lastSyncError = '';
        dataHealthTracker.baselineCounts = {
          products: startupStore.PRODUCTS.length,
          users: startupStore.USERS.length,
          sales: startupStore.SALES.length,
          purchases: startupStore.PURCHASES.length,
          enquiries: startupStore.CUSTOMER_ENQUIRIES.length,
          expenses: Array.isArray(startupStore.EXPENSES) ? startupStore.EXPENSES.length : 0,
        };
        logErpAuditEvent({
          eventType: 'DB_STARTUP_SYNC',
          outcome: 'SUCCESS',
          extra: { counts: hydrated.counts },
        });
      }
    } catch (syncErr) {
      dataHealthTracker.lastSyncAt = new Date().toISOString();
      dataHealthTracker.lastSyncStatus = 'FAILED';
      dataHealthTracker.lastSyncError = syncErr instanceof Error ? syncErr.message : 'Startup PG sync failed.';
      console.error('[STARTUP HYDRATE ERROR]', syncErr);
    }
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
    const hasAdmin = store.USERS.some((u) => u.Role === 'ADMIN' && u.Active);
    const hasStaff = store.USERS.some((u) => u.Role === 'STAFF' && u.Active);
    const hasMechanics = store.USERS.some((u) => u.Role === 'MECHANIC' && u.Active);
    res.json({
      ok: true,
      ownerConfigured: envPasscodeSet || ownerClaimed,
      hasAdmin,
      hasStaff,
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

    const rawIdentifier = cleanAuthInput(req.body?.username || req.body?.identifier);
    const username = rawIdentifier.toLowerCase();
    const password = String(req.body?.password ?? '');
    const expectedRole = cleanAuthInput(req.body?.expectedRole || req.body?.portalType).toUpperCase();
    const isCustomerPortal = expectedRole === 'CUSTOMER';
    const identifierKind: 'username' | 'phone' | 'customer_code' = isAuthPhoneInput(rawIdentifier)
      ? 'phone'
      : /^kms-c-/i.test(rawIdentifier)
        ? 'customer_code'
        : 'username';

    if (!username || !password) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/auth/login',
        outcome: 'REJECTED',
        reasonCode: 'MISSING_CREDENTIALS',
        credentialSource: 'NONE',
        expectedRole,
        identifierKind,
      });
      res.status(400).json({ ok: false, error: 'Username (or 10-digit Phone) and password are required.' });
      return;
    }

    const store = loadStore();
    if (!isCustomerPortal) {
      await syncMissingStaffFromPostgres(store).catch(() => store.USERS.filter((u) => u.Role === 'STAFF'));
    }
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

    const MANAGEMENT_ROLES: ReadonlyArray<SessionPayload['role']> = ['OWNER', 'ADMIN', 'STAFF'];
    const isRoleAllowedForPortal = (role: SessionPayload['role'], expected: string): boolean => {
      if (!expected) return true;
      if (expected === 'MANAGEMENT') return MANAGEMENT_ROLES.includes(role);
      return role === expected;
    };

    // Environment override for Owner login: require configured Owner username + timing-safe digest match
    const envPasscode = process.env.OWNER_PASSCODE?.trim();
    if ((expectedRole === 'OWNER' || expectedRole === 'MANAGEMENT') && envPasscode) {
      const configuredEnvOwnerUsername = (process.env.OWNER_USERNAME || '').trim().toLowerCase();
      const matchedStoreOwner = store.USERS.find(
        (u) => u.Role === 'OWNER' && u.Active && cleanAuthInput(u.Username).toLowerCase() === username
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
                cacheAppsScriptToken(urlCheck.url.toString(), envSheetUser, 'OWNER', sheetResp.token, {
                  portalUsername: resolvedUsername,
                  portalUserId: userId,
                });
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
        logServerAuthDiagnostic('info', {
          endpoint: '/api/auth/login',
          outcome: 'SUCCESS',
          reasonCode: 'OK',
          credentialSource: 'ENV',
          expectedRole: 'OWNER',
          identifierKind,
        });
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

    // Strictly isolate Customer Portal auth to CUSTOMER records so Owner/Staff/Mechanic accounts never collide.
    const matchingUsers = isCustomerPortal
      ? store.USERS.filter((u) => u.Role === 'CUSTOMER' && matchesAuthIdentifier(u, rawIdentifier))
      : store.USERS.filter((u) => matchesAuthIdentifier(u, rawIdentifier));

    // Verify password first before checking role or active status to prevent unauthenticated enumeration.
    let verifiedUser: UserRecord | undefined;
    let matchedInactiveCustomer = false;
    if (matchingUsers.length === 0) {
      verifyPassword(password, DUMMY_PASSWORD_SALT, DUMMY_PASSWORD_HASH);
    } else {
      for (const candidate of matchingUsers) {
        if (candidate.Is_Deleted) continue;
        if (verifyPassword(password, candidate.Salt, candidate.Password_Hash)) {
          if (!candidate.Active) {
            if (isCustomerPortal && candidate.Role === 'CUSTOMER') {
              matchedInactiveCustomer = true;
            }
            continue;
          }
          verifiedUser = candidate;
          if (isRoleAllowedForPortal(candidate.Role, expectedRole)) {
            break;
          }
        }
      }
    }

    if (!verifiedUser && isCustomerPortal && matchedInactiveCustomer) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/auth/login',
        outcome: 'REJECTED',
        reasonCode: 'CUSTOMER_INACTIVE',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'CUSTOMER',
        identifierKind,
        localCandidates: matchingUsers.length,
      });
      res.status(403).json({
        ok: false,
        error: 'This customer account is deactivated. Please contact KMS Auto Traders.',
      });
      return;
    }

    if (verifiedUser) {
      if (!isRoleAllowedForPortal(verifiedUser.Role, expectedRole)) {
        logServerAuthDiagnostic('warn', {
          endpoint: '/api/auth/login',
          outcome: 'REJECTED',
          reasonCode: 'ROLE_MISMATCH',
          credentialSource: 'LOCAL_STORE',
          expectedRole,
          identifierKind,
          localCandidates: matchingUsers.length,
        });
        const message =
          expectedRole === 'MANAGEMENT'
            ? 'Access denied. Only Owner, Admin, or Staff accounts can sign in to the Management portal.'
            : `Access denied. Only ${expectedRole} accounts can sign in to this portal (this local account is ${verifiedUser.Role}).`;
        res.status(403).json({
          ok: false,
          error: message,
        });
        return;
      }

      let sheetsAuthenticated = false;
      if (verifiedUser.Role === 'OWNER' || verifiedUser.Role === 'STAFF' || verifiedUser.Role === 'MECHANIC') {
        const rawAppsUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
        sheetsAuthenticated = Boolean(
          rawAppsUrl &&
            getCachedAppsScriptToken(rawAppsUrl, verifiedUser.Role, verifiedUser.Username, {
              allowOwnerFallback: false,
            })
        );
        if (rawAppsUrl) {
          const urlCheck = validateAppsScriptUrl(rawAppsUrl);
          if (urlCheck.ok) {
            const roleAction =
              verifiedUser.Role === 'MECHANIC'
                ? 'mechanicLogin'
                : verifiedUser.Role === 'STAFF'
                  ? 'staffLogin'
                  : 'login';
            try {
              let sheetResp = await callAppsScript<{
                token?: string;
                sessionToken?: string;
                accessToken?: string;
                user?: { userId?: string; username?: string; fullName?: string; role?: string };
                error?: string;
              }>(
                urlCheck.url,
                {
                  action: roleAction,
                  username: verifiedUser.Username,
                  password,
                  expectedRole: verifiedUser.Role,
                  skipProducts: true,
                },
                30000
              );
              if (
                roleAction !== 'login' &&
                !(sheetResp.ok || sheetResp.success) &&
                typeof sheetResp.error === 'string' &&
                /invalid (api )?action|unknown action/i.test(sheetResp.error)
              ) {
                sheetResp = await callAppsScript<{
                  token?: string;
                  sessionToken?: string;
                  accessToken?: string;
                  user?: { userId?: string; username?: string; fullName?: string; role?: string };
                  error?: string;
                }>(
                  urlCheck.url,
                  {
                    action: 'login',
                    username: verifiedUser.Username,
                    password,
                    expectedRole: verifiedUser.Role,
                    skipProducts: true,
                  },
                  30000
                );
              }
              const sheetToken = String(
                sheetResp.token || sheetResp.sessionToken || sheetResp.accessToken || ''
              ).trim();
              const sheetRole = String(sheetResp.user?.role || verifiedUser.Role).trim().toUpperCase();
              const tokenRole = extractAppsScriptTokenRole(sheetToken);
              const roleAllowed = sheetRole === verifiedUser.Role && (!tokenRole || tokenRole === verifiedUser.Role);
              if ((sheetResp.ok || sheetResp.success) && sheetToken && roleAllowed) {
                cacheAppsScriptToken(
                  urlCheck.url.toString(),
                  verifiedUser.Username,
                  verifiedUser.Role,
                  sheetToken,
                  {
                    portalUsername: verifiedUser.Username,
                    portalUserId: verifiedUser.User_ID,
                  }
                );
                sheetsAuthenticated = true;
              }
            } catch {
              // Sheet credentials may differ from local ERP login; UI clearly prompts Sheet USERS auth when needed
            }
          }
        }
      }

      if (verifiedUser.Role === 'CUSTOMER') {
        verifiedUser.Last_Login_At = new Date().toISOString();
        verifiedUser.Updated_At = verifiedUser.Last_Login_At;
        saveStore(store);
        void mirrorCustomerUserToPostgres(verifiedUser);
      }

      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: verifiedUser.User_ID,
        username: verifiedUser.Username,
        fullName: verifiedUser.Full_Name,
        role: verifiedUser.Role,
        customerCode: verifiedUser.Customer_Code,
        staffCode: verifiedUser.Staff_Code,
        sessionVersion: Number(verifiedUser.Session_Version || 1),
        exp: Date.now() + SESSION_TTL_MS,
      };
      logServerAuthDiagnostic('info', {
        endpoint: '/api/auth/login',
        outcome: 'SUCCESS',
        reasonCode: 'OK',
        credentialSource: 'LOCAL_STORE',
        expectedRole: expectedRole || verifiedUser.Role,
        identifierKind,
        localCandidates: matchingUsers.length,
      });
      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'USER_LOGIN',
        severity: 'INFO',
        actorUserId: verifiedUser.User_ID,
        actorUsername: verifiedUser.Username,
        actorRole: verifiedUser.Role,
        ipAddress: String(req.ip || ''),
        endpoint: '/api/auth/login',
        outcome: 'SUCCESS',
        reasonCode: 'LOGIN_OK',
        details: { identifierKind, expectedRole: expectedRole || verifiedUser.Role },
      });
      issueLoginResponse(payload, {
        userId: verifiedUser.User_ID,
        username: verifiedUser.Username,
        fullName: verifiedUser.Full_Name,
        role: verifiedUser.Role,
        customerCode: verifiedUser.Customer_Code,
        staffCode: verifiedUser.Staff_Code,
        phone: verifiedUser.Phone,
        sheetsAuthenticated,
      });
      return;
    }

    // Fallback: verify OWNER, STAFF, or MECHANIC credentials directly against configured Apps Script Web App USERS sheet
    const targetSheetRole: 'OWNER' | 'STAFF' | 'MECHANIC' | '' =
      expectedRole === 'OWNER' || expectedRole === 'STAFF' || expectedRole === 'MECHANIC'
        ? expectedRole
        : '';
    const isManagementSheetFallback = expectedRole === 'MANAGEMENT';
    const existingLocalUser = targetSheetRole
      ? store.USERS.find((u) => u.Role === targetSheetRole && matchesAuthIdentifier(u, rawIdentifier))
      : isManagementSheetFallback
        ? store.USERS.find(
            (u) =>
              (u.Role === 'OWNER' || u.Role === 'ADMIN' || u.Role === 'STAFF') &&
              matchesAuthIdentifier(u, rawIdentifier)
          )
        : undefined;
    const localUserDisabled = Boolean(existingLocalUser && !existingLocalUser.Active);
    let sheetAuthRejectionError = '';
    let sheetAuthRejectionStatus = 401;
    let sheetAuthReasonCode = 'INVALID_CREDENTIALS';
    let sheetReachable: boolean | undefined;
    let remoteAppsScriptVersion = '';

    if ((targetSheetRole || isManagementSheetFallback) && !localUserDisabled && store.SETTINGS.appsScriptUrl) {
      const check = validateAppsScriptUrl(store.SETTINGS.appsScriptUrl);
      if (check.ok) {
        const sheetAction =
          targetSheetRole === 'MECHANIC'
            ? 'mechanicLogin'
            : targetSheetRole === 'STAFF'
              ? 'staffLogin'
              : 'login';
        try {
          let sheetResp = await callAppsScript<{
            token?: string;
            sessionToken?: string;
            accessToken?: string;
            version?: string;
            reasonCode?: string;
            user?: { userId?: string; username?: string; fullName?: string; phone?: string; role?: string };
            error?: string;
          }>(
            check.url,
            {
              action: sheetAction,
              username: rawIdentifier,
              password,
              ...(targetSheetRole ? { expectedRole: targetSheetRole } : {}),
              skipProducts: true,
            },
            30000
          );
          sheetReachable = true;
          if (sheetResp.version) remoteAppsScriptVersion = String(sheetResp.version).trim();

          if (
            sheetAction !== 'login' &&
            !(sheetResp.ok || sheetResp.success) &&
            typeof sheetResp.error === 'string' &&
            /invalid (api )?action|unknown action/i.test(sheetResp.error)
          ) {
            sheetResp = await callAppsScript<{
              token?: string;
              sessionToken?: string;
              accessToken?: string;
              version?: string;
              reasonCode?: string;
              user?: { userId?: string; username?: string; fullName?: string; phone?: string; role?: string };
              error?: string;
            }>(
              check.url,
              {
                action: 'login',
                username: rawIdentifier,
                password,
                ...(targetSheetRole ? { expectedRole: targetSheetRole } : {}),
                skipProducts: true,
              },
              30000
            );
            if (sheetResp.version) remoteAppsScriptVersion = String(sheetResp.version).trim();
          }

          const rawSheetToken = String(
            sheetResp.token || sheetResp.sessionToken || sheetResp.accessToken || ''
          ).trim();
          const sheetRole = String(sheetResp.user?.role || '').trim().toUpperCase();
          const tokenRole = extractAppsScriptTokenRole(rawSheetToken);
          const rawResolvedRole = sheetRole || tokenRole || targetSheetRole;
          const resolvedRole = rawResolvedRole as SessionPayload['role'];
          const sheetUsername = cleanAuthInput(sheetResp.user?.username || rawIdentifier).toLowerCase();
          const inputPhoneDigits = isAuthPhoneInput(rawIdentifier) ? normalizeAuthPhoneDigits(rawIdentifier) : '';
          const sheetPhoneDigits = normalizeAuthPhoneDigits(sheetResp.user?.phone);
          const identifierMatched =
            sheetUsername === username ||
            (inputPhoneDigits.length === 10 &&
              ((sheetPhoneDigits.length === 10 && sheetPhoneDigits === inputPhoneDigits) || !sheetPhoneDigits));
          const roleMatched = isManagementSheetFallback
            ? MANAGEMENT_ROLES.includes(resolvedRole) && (!tokenRole || tokenRole === resolvedRole)
            : resolvedRole === targetSheetRole && (!tokenRole || tokenRole === targetSheetRole);

          if (
            (sheetResp.ok === true || sheetResp.success === true) &&
            rawSheetToken.length > 0 &&
            roleMatched &&
            identifierMatched
          ) {
            const salt = crypto.randomBytes(16).toString('hex');
            const hash = hashPassword(password, salt);
            let sessionUser = existingLocalUser;
            if (!sessionUser) {
              sessionUser = {
                User_ID: String(sheetResp.user?.userId || `USR-${Date.now()}`),
                Username: sheetUsername,
                Full_Name: String(
                  sheetResp.user?.fullName ||
                    (resolvedRole === 'OWNER' ? 'KMS Owner' : sheetUsername)
                ).trim(),
                Phone: normalizeAuthPhoneDigits(sheetResp.user?.phone) || cleanAuthInput(sheetResp.user?.phone),
                Role: resolvedRole,
                Password_Hash: hash,
                Salt: salt,
                Active: true,
                Created_At: new Date().toISOString(),
              };
              store.USERS.push(sessionUser);
            } else {
              // Sync local credential hash/profile with verified Google Sheets USERS entry without reactivating disabled accounts
              sessionUser.Password_Hash = hash;
              sessionUser.Salt = salt;
              if (sheetResp.user?.fullName) sessionUser.Full_Name = String(sheetResp.user.fullName).trim();
              if (sheetResp.user?.phone) {
                sessionUser.Phone =
                  normalizeAuthPhoneDigits(sheetResp.user.phone) || cleanAuthInput(sheetResp.user.phone);
              }
            }
            saveStore(store);
            if (resolvedRole === 'OWNER' || resolvedRole === 'STAFF' || resolvedRole === 'MECHANIC') {
              cacheAppsScriptToken(check.url.toString(), sheetUsername, resolvedRole, rawSheetToken, {
                portalUsername: sessionUser.Username,
                portalUserId: sessionUser.User_ID,
              });
            }

            const payload: SessionPayload = {
              jti: crypto.randomUUID(),
              userId: sessionUser.User_ID,
              username: sessionUser.Username,
              fullName: sessionUser.Full_Name,
              role: sessionUser.Role,
              ...(sessionUser.Staff_Code ? { staffCode: sessionUser.Staff_Code } : {}),
              sessionVersion: Number(sessionUser.Session_Version || 1),
              exp: Date.now() + SESSION_TTL_MS,
            };
            logServerAuthDiagnostic('info', {
              endpoint: '/api/auth/login',
              outcome: 'SUCCESS',
              reasonCode: 'OK',
              credentialSource: 'GOOGLE_SHEETS_USERS',
              expectedRole: expectedRole || resolvedRole,
              identifierKind,
              sheetReachable: true,
              appsScriptVersion: remoteAppsScriptVersion || undefined,
              localCandidates: matchingUsers.length,
            });
            issueLoginResponse(payload, {
              userId: sessionUser.User_ID,
              username: sessionUser.Username,
              fullName: sessionUser.Full_Name,
              role: sessionUser.Role,
              ...(sessionUser.Staff_Code ? { staffCode: sessionUser.Staff_Code } : {}),
              sheetsAuthenticated: true,
            });
            return;
          }

          if ((sheetResp.ok === true || sheetResp.success === true) && rawSheetToken.length > 0 && !roleMatched) {
            sheetAuthRejectionStatus = 403;
            sheetAuthReasonCode = 'ROLE_MISMATCH';
            sheetAuthRejectionError = isManagementSheetFallback
              ? 'Access denied. Only Owner, Admin, or Staff accounts can sign in to the Management portal.'
              : `Access denied. This Google Sheets USERS account has role ${resolvedRole}, not ${targetSheetRole}.`;
          } else if (sheetResp.error) {
            sheetAuthReasonCode = String(sheetResp.reasonCode || 'SHEET_REJECTED').trim();
            const baseErr = String(sheetResp.error).trim();
            const versionHint =
              remoteAppsScriptVersion && remoteAppsScriptVersion !== '4.2'
                ? ` Deployed Google Apps Script is v${remoteAppsScriptVersion} (latest is v4.2) — redeploy Code.gs as a New version to enable phone normalization, STAFF role, and diagnostic checks.`
                : '';
            const credHint = /invalid username or password/i.test(baseErr)
              ? ' Use your exact Username (or 10-digit Phone) and Password from the Google Sheets USERS tab — not your Google Account password or local ERP password.'
              : '';
            sheetAuthRejectionError = `${baseErr}${versionHint}${credHint}`;
            if (/portal|access denied|role|inactive|disabled|deactivated/i.test(baseErr)) {
              sheetAuthRejectionStatus = 403;
            }
          }
        } catch (err) {
          sheetReachable = false;
          sheetAuthReasonCode = 'SHEETS_UNREACHABLE';
          sheetAuthRejectionStatus = 502;
          const detail = err instanceof Error ? err.message : 'Connection failed';
          sheetAuthRejectionError = `Could not reach Google Sheets USERS backend (${detail}). Verify the Apps Script Web App URL in Users & Settings, or sign in with your local ERP credentials.`;
        }
      } else {
        sheetReachable = false;
        sheetAuthReasonCode = 'INVALID_APPS_SCRIPT_URL';
        sheetAuthRejectionError = `Local credentials did not match, and the configured Google Apps Script URL is invalid: ${check.error}`;
      }
    }

    if (localUserDisabled) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/auth/login',
        outcome: 'REJECTED',
        reasonCode: 'LOCAL_INACTIVE_ACCOUNT',
        credentialSource: 'LOCAL_STORE',
        expectedRole: targetSheetRole || expectedRole,
        identifierKind,
        localCandidates: matchingUsers.length,
      });
      res.status(403).json({
        ok: false,
        error: 'This account is inactive (Active is FALSE). Contact the store Owner.',
      });
      return;
    }

    // If customer portal found zero matching customer accounts, verify whether credentials belong to a different role without exposing secrets.
    if (isCustomerPortal && matchingUsers.length === 0) {
      const otherRoleMatches = store.USERS.filter(
        (u) => u.Role !== 'CUSTOMER' && u.Active && matchesAuthIdentifier(u, rawIdentifier)
      );
      for (const candidate of otherRoleMatches) {
        if (verifyPassword(password, candidate.Salt, candidate.Password_Hash)) {
          logServerAuthDiagnostic('warn', {
            endpoint: '/api/auth/login',
            outcome: 'REJECTED',
            reasonCode: 'ROLE_MISMATCH',
            credentialSource: 'LOCAL_STORE',
            expectedRole: 'CUSTOMER',
            identifierKind,
            localCandidates: 0,
          });
          res.status(403).json({
            ok: false,
            error: `Access denied. Only CUSTOMER accounts can sign in to the Customer Portal (this account is ${candidate.Role}).`,
          });
          return;
        }
      }
    }

    logServerAuthDiagnostic(sheetAuthRejectionStatus >= 500 ? 'warn' : 'warn', {
      endpoint: '/api/auth/login',
      outcome: sheetAuthRejectionStatus >= 500 ? 'ERROR' : 'REJECTED',
      reasonCode: sheetAuthReasonCode,
      credentialSource: targetSheetRole && store.SETTINGS.appsScriptUrl ? 'GOOGLE_SHEETS_USERS' : 'LOCAL_STORE',
      expectedRole: targetSheetRole || expectedRole,
      identifierKind,
      ...(typeof sheetReachable === 'boolean' ? { sheetReachable } : {}),
      appsScriptVersion: remoteAppsScriptVersion || undefined,
      localCandidates: matchingUsers.length,
    });

    res.status(sheetAuthRejectionStatus).json({
      ok: false,
      ...(remoteAppsScriptVersion ? { appsScriptVersion: remoteAppsScriptVersion } : {}),
      error: isCustomerPortal
        ? 'Invalid Customer ID, Username, 10-digit Mobile, or password.'
        : sheetAuthRejectionError ||
          'Invalid Username / 10-digit Phone or password. Note: Google Sheets USERS login, local ERP login, and Google Account credentials are separate.',
    });
  });

  app.post('/api/mechanic/login', async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin login request blocked.' });
      return;
    }

    const rawIdentifier = cleanAuthInput(req.body?.username);
    const username = rawIdentifier.toLowerCase();
    const password = String(req.body?.password ?? '');
    const identifierKind: 'username' | 'phone' = isAuthPhoneInput(rawIdentifier) ? 'phone' : 'username';
    if (!username || !password) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/mechanic/login',
        outcome: 'REJECTED',
        reasonCode: 'MISSING_CREDENTIALS',
        credentialSource: 'NONE',
        expectedRole: 'MECHANIC',
        identifierKind,
      });
      res.status(400).json({ ok: false, error: 'Mechanic username (or 10-digit Phone) and password are required.' });
      return;
    }

    const store = loadStore();
    const matchingLocalUsers = store.USERS.filter((u) => matchesAuthIdentifier(u, rawIdentifier));
    const matchingMechanics = matchingLocalUsers.filter((u) => u.Role === 'MECHANIC');
    const localActiveMech = matchingMechanics.find(
      (u) => u.Active && verifyPassword(password, u.Salt, u.Password_Hash)
    );
    const localInactiveMech = !localActiveMech
      ? matchingMechanics.find((u) => !u.Active && verifyPassword(password, u.Salt, u.Password_Hash))
      : undefined;
    const verifiedNonMech = !localActiveMech
      ? matchingLocalUsers.find(
          (u) => u.Role !== 'MECHANIC' && verifyPassword(password, u.Salt, u.Password_Hash)
        )
      : undefined;

    if (localInactiveMech) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/mechanic/login',
        outcome: 'REJECTED',
        reasonCode: 'LOCAL_INACTIVE_ACCOUNT',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'MECHANIC',
        identifierKind,
        localCandidates: matchingLocalUsers.length,
      });
      res.status(403).json({
        ok: false,
        error: 'This Mechanic account is inactive. Contact the store Owner.',
      });
      return;
    }

    const issueMechanicLogin = (user: UserRecord, sheetsAuthenticated: boolean, expiresAt = 0) => {
      const priorAuth = extractRequestAuth(req);
      if (priorAuth.token) {
        revokeToken(priorAuth.token);
      }
      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: user.User_ID,
        username: user.Username,
        fullName: user.Full_Name,
        role: 'MECHANIC',
        exp: Date.now() + SESSION_TTL_MS,
      };
      const newToken = signToken(payload);
      setSessionCookie(req, res, newToken);
      res.json({
        ok: true,
        token: newToken,
        csrfToken: computeCsrfToken(payload.jti),
        sheetsAuthenticated,
        ...(expiresAt ? { expiresAt } : {}),
        user: {
          userId: user.User_ID,
          username: user.Username,
          fullName: user.Full_Name,
          role: 'MECHANIC' as const,
        },
      });
    };

    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    let appsScriptRejected = false;
    let appsScriptRejectionStatus = 401;
    let appsScriptRejectionError = '';
    let appsScriptReasonCode = 'INVALID_CREDENTIALS';
    let appsScriptReachable = false;
    let remoteAppsScriptVersion = '';

    const callSheetMechanicLogin = async (sheetUrl: URL, loginIdentifier: string) => {
      let sheetResp = await callAppsScript<{
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        version?: string;
        reasonCode?: string;
        user?: { userId?: string; username?: string; fullName?: string; phone?: string; role?: string };
        error?: string;
      }>(
        sheetUrl,
        {
          action: 'mechanicLogin',
          username: loginIdentifier,
          password,
          expectedRole: 'MECHANIC',
          skipProducts: true,
        },
        30000
      );
      if (sheetResp.version) remoteAppsScriptVersion = String(sheetResp.version).trim();
      if (
        !(sheetResp.ok || sheetResp.success) &&
        typeof sheetResp.error === 'string' &&
        /invalid (api )?action|unknown action/i.test(sheetResp.error)
      ) {
        sheetResp = await callAppsScript<{
          token?: string;
          sessionToken?: string;
          accessToken?: string;
          version?: string;
          reasonCode?: string;
          user?: { userId?: string; username?: string; fullName?: string; phone?: string; role?: string };
          error?: string;
        }>(
          sheetUrl,
          {
            action: 'login',
            username: loginIdentifier,
            password,
            expectedRole: 'MECHANIC',
            skipProducts: true,
          },
          30000
        );
        if (sheetResp.version) remoteAppsScriptVersion = String(sheetResp.version).trim();
      }
      return sheetResp;
    };

    if (rawUrl) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        try {
          let sheetResp = await callSheetMechanicLogin(check.url, rawIdentifier);
          appsScriptReachable = true;

          // Compatibility with Apps Script v4.0 which matches only Username (not Phone):
          // if the user entered their mobile number and matched an active local Mechanic, retry with that Username
          if (
            !(sheetResp.ok === true || sheetResp.success === true) &&
            localActiveMech &&
            localActiveMech.Username.toLowerCase() !== username &&
            !/portal|access denied|role|inactive|disabled|deactivated/i.test(String(sheetResp.error || ''))
          ) {
            sheetResp = await callSheetMechanicLogin(check.url, localActiveMech.Username.toLowerCase());
          }

          const sheetToken = String(
            sheetResp.token || sheetResp.sessionToken || sheetResp.accessToken || ''
          ).trim();
          const sheetRole = String(sheetResp.user?.role || '').trim().toUpperCase();
          const embeddedRole = extractAppsScriptTokenRole(sheetToken);

          if ((sheetResp.ok === true || sheetResp.success === true) && sheetToken) {
            if ((sheetRole && sheetRole !== 'MECHANIC') || (embeddedRole && embeddedRole !== 'MECHANIC')) {
              logServerAuthDiagnostic('warn', {
                endpoint: '/api/mechanic/login',
                outcome: 'REJECTED',
                reasonCode: 'ROLE_MISMATCH',
                credentialSource: 'GOOGLE_SHEETS_USERS',
                expectedRole: 'MECHANIC',
                identifierKind,
                sheetReachable: true,
                appsScriptVersion: remoteAppsScriptVersion || undefined,
              });
              res.status(403).json({
                ok: false,
                error: 'Access denied. Only active MECHANIC accounts can sign in here; Mechanic sessions cannot use Owner or Staff tokens.',
              });
              return;
            }
            const resolvedUsername = cleanAuthInput(sheetResp.user?.username || rawIdentifier).toLowerCase();
            cacheAppsScriptToken(check.url.toString(), resolvedUsername, 'MECHANIC', sheetToken);

            const salt = crypto.randomBytes(16).toString('hex');
            const hash = hashPassword(password, salt);
            let localMech = store.USERS.find(
              (u) => u.Role === 'MECHANIC' && cleanAuthInput(u.Username).toLowerCase() === resolvedUsername
            );
            if (localMech && !localMech.Active) {
              logServerAuthDiagnostic('warn', {
                endpoint: '/api/mechanic/login',
                outcome: 'REJECTED',
                reasonCode: 'LOCAL_INACTIVE_ACCOUNT',
                credentialSource: 'LOCAL_STORE',
                expectedRole: 'MECHANIC',
                identifierKind,
                sheetReachable: true,
                appsScriptVersion: remoteAppsScriptVersion || undefined,
              });
              res.status(403).json({
                ok: false,
                error: 'This Mechanic account is inactive in ERP. Contact the store Owner.',
              });
              return;
            }
            if (!localMech) {
              localMech = {
                User_ID: String(sheetResp.user?.userId || `USR-${Date.now()}`),
                Username: resolvedUsername,
                Full_Name: String(sheetResp.user?.fullName || resolvedUsername).trim(),
                Phone: normalizeAuthPhoneDigits(sheetResp.user?.phone) || cleanAuthInput(sheetResp.user?.phone),
                Role: 'MECHANIC',
                Password_Hash: hash,
                Salt: salt,
                Active: true,
                Created_At: new Date().toISOString(),
              };
              store.USERS.push(localMech);
            } else {
              localMech.Password_Hash = hash;
              localMech.Salt = salt;
              if (sheetResp.user?.fullName) localMech.Full_Name = String(sheetResp.user.fullName).trim();
              if (sheetResp.user?.phone) {
                localMech.Phone =
                  normalizeAuthPhoneDigits(sheetResp.user.phone) || cleanAuthInput(sheetResp.user.phone);
              }
            }
            saveStore(store);

            logServerAuthDiagnostic('info', {
              endpoint: '/api/mechanic/login',
              outcome: 'SUCCESS',
              reasonCode: 'OK',
              credentialSource: 'GOOGLE_SHEETS_USERS',
              expectedRole: 'MECHANIC',
              identifierKind,
              sheetReachable: true,
              appsScriptVersion: remoteAppsScriptVersion || undefined,
            });
            issueMechanicLogin(localMech, true, extractAppsScriptTokenExpiry(sheetToken));
            return;
          }

          appsScriptRejected = true;
          appsScriptReasonCode = String(sheetResp.reasonCode || 'SHEET_REJECTED').trim();
          const baseErr = sheetResp.error || 'Invalid Google Sheets USERS Mechanic username or password.';
          const versionHint =
            remoteAppsScriptVersion && remoteAppsScriptVersion !== '4.2'
              ? ` Deployed Apps Script is v${remoteAppsScriptVersion} (latest is v4.2) — redeploy Code.gs as a New version to support phone login and whitespace normalization.`
              : '';
          appsScriptRejectionError = `${baseErr}${versionHint}`;
          if (/portal|access denied|role|inactive|disabled|deactivated/i.test(baseErr)) {
            appsScriptRejectionStatus = 403;
          }
        } catch (err) {
          appsScriptReachable = false;
          appsScriptReasonCode = 'SHEETS_UNREACHABLE';
          appsScriptRejectionError = err instanceof Error ? err.message : '';
        }
      }
    }

    // Never bypass explicit role mismatch or inactive account rejections from Google Sheets USERS
    if (appsScriptReachable && appsScriptRejected && appsScriptRejectionStatus === 403) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/mechanic/login',
        outcome: 'REJECTED',
        reasonCode: appsScriptReasonCode,
        credentialSource: 'GOOGLE_SHEETS_USERS',
        expectedRole: 'MECHANIC',
        identifierKind,
        sheetReachable: true,
        appsScriptVersion: remoteAppsScriptVersion || undefined,
      });
      res.status(403).json({
        ok: false,
        error: appsScriptRejectionError,
      });
      return;
    }

    if (verifiedNonMech) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/mechanic/login',
        outcome: 'REJECTED',
        reasonCode: 'ROLE_MISMATCH',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'MECHANIC',
        identifierKind,
        localCandidates: matchingLocalUsers.length,
      });
      res.status(403).json({
        ok: false,
        error: `Access denied. Only active MECHANIC accounts can sign in here (this account is ${verifiedNonMech.Role}).`,
      });
      return;
    }

    if (localActiveMech) {
      const existingSheetToken = rawUrl
        ? getCachedAppsScriptToken(rawUrl, 'MECHANIC', localActiveMech.Username, { allowOwnerFallback: false })
        : '';
      logServerAuthDiagnostic('info', {
        endpoint: '/api/mechanic/login',
        outcome: 'SUCCESS',
        reasonCode: 'OK',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'MECHANIC',
        identifierKind,
        sheetReachable: appsScriptReachable,
        appsScriptVersion: remoteAppsScriptVersion || undefined,
      });
      issueMechanicLogin(
        localActiveMech,
        Boolean(existingSheetToken),
        existingSheetToken ? extractAppsScriptTokenExpiry(existingSheetToken) : 0
      );
      return;
    }

    if (matchingLocalUsers.length === 0) {
      verifyPassword(password, DUMMY_PASSWORD_SALT, DUMMY_PASSWORD_HASH);
    }

    logServerAuthDiagnostic('warn', {
      endpoint: '/api/mechanic/login',
      outcome: 'REJECTED',
      reasonCode: appsScriptReachable && appsScriptRejected ? appsScriptReasonCode : 'INVALID_CREDENTIALS',
      credentialSource: appsScriptReachable ? 'GOOGLE_SHEETS_USERS' : 'LOCAL_STORE',
      expectedRole: 'MECHANIC',
      identifierKind,
      sheetReachable: appsScriptReachable,
      appsScriptVersion: remoteAppsScriptVersion || undefined,
      localCandidates: matchingLocalUsers.length,
    });

    res.status(appsScriptReachable && appsScriptRejected ? appsScriptRejectionStatus : 401).json({
      ok: false,
      ...(remoteAppsScriptVersion ? { appsScriptVersion: remoteAppsScriptVersion } : {}),
      error:
        (appsScriptReachable && appsScriptRejected && appsScriptRejectionError) ||
        'Invalid Mechanic username, 10-digit mobile number, or password. Use an active MECHANIC account from Google Sheets USERS.',
    });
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
        staffCode: payload.staffCode,
      },
    });
  });

  const handleLogoutRequest = (req: Request, res: Response) => {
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
  };

  app.post('/api/auth/logout', handleLogoutRequest);
  app.post('/api/staff/logout', handleLogoutRequest);

  app.get('/api/auth/verify-owner', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/auth/verify-admin', requireAuth(['ADMIN']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/auth/verify-staff', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/auth/verify-management', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/auth/verify-mechanic', requireAuth(['MECHANIC']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  app.get('/api/auth/verify-customer', requireAuth(['CUSTOMER']), (req: AuthenticatedRequest, res) => {
    res.json({
      ok: true,
      authorized: true,
      user: req.user,
    });
  });

  /* ---------- ROLE-SCOPED MANAGEMENT PORTAL ENDPOINTS (OWNER / ADMIN / STAFF) ---------- */
  app.get('/api/management/overview', requireAuth(['OWNER', 'ADMIN', 'STAFF']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const role = req.user?.role;
    const activeProducts = store.PRODUCTS.filter((p) => p.Status === 'ACTIVE');
    const lowStockCount = activeProducts.filter(
      (p) => Number(p.Current_Stock || 0) <= Number(p.Minimum_Stock ?? 0)
    ).length;
    const pendingOrdersCount = store.ORDERS.filter(
      (o) => o.Status === 'NEW' || o.Status === 'CONFIRMED'
    ).length;
    const todayPrefix = new Date().toISOString().slice(0, 10);
    const todaySales = store.SALES.filter(
      (s) => isFinalizedSale(s) && String(s.Date || '').startsWith(todayPrefix)
    );
    const todaySalesTotal = todaySales.reduce((acc, s) => acc + Number(s.Total_Amount || 0), 0);
    let totalCustomers = store.USERS.filter((u) => u.Role === 'CUSTOMER' && u.Active).length;
    if (role === 'OWNER' || role === 'ADMIN') {
      const unifiedCustomers = await getUnifiedCustomers(store);
      totalCustomers = unifiedCustomers.filter((u) => u.Active).length;
    }
    res.json({
      ok: true,
      role,
      kpis: {
        totalProducts: activeProducts.length,
        totalUnits: activeProducts.reduce((acc, p) => acc + Number(p.Current_Stock || 0), 0),
        lowStockCount,
        pendingOrdersCount,
        todaySalesCount: todaySales.length,
        todaySalesTotal: Number(todaySalesTotal.toFixed(2)),
        totalSalesCount: store.SALES.filter((s) => isFinalizedSale(s)).length,
        ...(role === 'OWNER' || role === 'ADMIN'
          ? {
              totalCustomers,
              totalMechanics: store.USERS.filter((u) => u.Role === 'MECHANIC' && u.Active).length,
              totalStaff: store.USERS.filter((u) => u.Role === 'STAFF' && u.Active).length,
              openEnquiriesCount: (store.CUSTOMER_ENQUIRIES || []).filter(
                (e) => e.Status !== 'CLOSED' && e.Status !== 'CONVERTED'
              ).length,
            }
          : {}),
      },
    });
  });

  app.get('/api/management/products', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const role = req.user?.role;
    const q = String(req.query.q || '').trim().toLowerCase();
    const includeCostAndTrade = role === 'OWNER' || role === 'ADMIN';
    const filtered = store.PRODUCTS.filter((p) => {
      if (!q) return true;
      return (
        p.Product_Name.toLowerCase().includes(q) ||
        p.SKU.toLowerCase().includes(q) ||
        String(p.Category || '').toLowerCase().includes(q) ||
        String(p.Brand || '').toLowerCase().includes(q)
      );
    }).slice(0, 500);

    const products = filtered.map((p) => ({
      Product_ID: p.Product_ID,
      Product_Name: p.Product_Name,
      SKU: p.SKU,
      Category: p.Category,
      Brand: p.Brand || '',
      MRP: p.MRP,
      Retail_Price: p.Retail_Price,
      Current_Stock: p.Current_Stock,
      Minimum_Stock: p.Minimum_Stock ?? 0,
      Status: p.Status,
      Image_URL: p.Image_URL || '',
      ...(includeCostAndTrade
        ? {
            Mechanic_Price: p.Mechanic_Price,
            Purchase_Price: p.Purchase_Price,
          }
        : {}),
    }));
    res.json({ ok: true, role, products });
  });

  app.get('/api/management/orders', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const list =
      req.user?.role === 'STAFF'
        ? store.ORDERS.filter((o) => isStaffResponsibleForOrder(o, { User_ID: req.user!.userId }))
        : store.ORDERS;
    const normalized = normalizeCanonicalOrderList(list)
      .sort((a, b) => String(b.Date).localeCompare(String(a.Date)))
      .slice(0, 200);
    res.json({
      ok: true,
      orders: normalized,
    });
  });

  app.patch('/api/management/orders/:id', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const targetId = String(req.params.id || '').trim();
    const order = store.ORDERS.find((o) => o && (o.Order_ID === targetId || o.Order_No === targetId));
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order request not found.' });
      return;
    }
    if (
      req.user?.role === 'STAFF' &&
      !isStaffResponsibleForOrder(order, { User_ID: req.user.userId })
    ) {
      res.status(403).json({ ok: false, error: 'You can only manage orders created by your Staff account.' });
      return;
    }
    const nextStatus = String(req.body?.status || '').trim().toUpperCase();
    if (!['NEW', 'PENDING', 'CONFIRMED', 'PROCESSING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid order status.' });
      return;
    }
    order.Status = nextStatus as StaffOrderStatus;
    order.Updated_At = new Date().toISOString();
    const canonical = normalizeCanonicalOrderRecord(order) || order;
    saveStore(store);
    void mirrorOrderToPostgres(canonical);
    res.json({ ok: true, order: canonical });
  });

  app.get('/api/management/sales', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const isStaff = req.user?.role === 'STAFF';
    const list = isStaff
      ? store.SALES.filter((s) =>
          isStaffResponsibleForSale(s, { User_ID: req.user!.userId, Username: req.user!.username })
        )
      : store.SALES;
    const sorted = [...list].sort((a, b) => String(b.Date).localeCompare(String(a.Date))).slice(0, 200);
    res.json({
      ok: true,
      sales: isStaff ? sorted.map(toSafeStaffSale) : sorted,
    });
  });

  app.get('/api/management/battery-serials', requireAuth(['OWNER', 'ADMIN', 'STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const role = req.user?.role;
    const includeCost = role === 'OWNER' || role === 'ADMIN';
    const q = String(req.query.q || '').trim().toLowerCase();
    const rows = (store.BATTERY_SERIALS || [])
      .filter((s) => {
        if (!q) return true;
        return (
          s.Serial_Number.toLowerCase().includes(q) ||
          s.Product_Name.toLowerCase().includes(q) ||
          s.SKU.toLowerCase().includes(q) ||
          String(s.Customer_Name || '').toLowerCase().includes(q) ||
          String(s.Customer_Mobile || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 200)
      .map((s) => {
        if (includeCost) return s;
        const { Purchase_Price: _omitted, ...safe } = s;
        return safe;
      });
    res.json({ ok: true, role, serials: rows });
  });

  async function syncAndListEnquiries(): Promise<CustomerEnquiryRecord[]> {
    const pgRows = await listEnquiriesFromPostgres();
    if (pgRows.length > 0) {
      await withStoreTransaction((store) => {
        if (!Array.isArray(store.CUSTOMER_ENQUIRIES)) store.CUSTOMER_ENQUIRIES = [];
        const byId = new Map<string, CustomerEnquiryRecord>();
        for (const existing of store.CUSTOMER_ENQUIRIES) {
          const norm = normalizeEnquiryRecord(existing);
          if (norm) {
            byId.set(norm.Enquiry_ID, {
              ...norm,
              ...(existing.Idempotency_Key ? { Idempotency_Key: existing.Idempotency_Key } : {}),
            });
          }
        }
        for (const pgItem of pgRows) {
          const normPg = normalizeEnquiryRecord(pgItem);
          if (!normPg) continue;
          if (!byId.has(normPg.Enquiry_ID)) {
            byId.set(normPg.Enquiry_ID, normPg);
          }
        }
        store.CUSTOMER_ENQUIRIES = sortEnquiriesNewestFirst(Array.from(byId.values())) as CustomerEnquiryRecord[];
      });
    }
    const latestStore = loadStore();
    const list = sortEnquiriesNewestFirst(
      (latestStore.CUSTOMER_ENQUIRIES || [])
        .map((item) => normalizeEnquiryRecord(item))
        .filter((item): item is CustomerEnquiryRecord => Boolean(item))
    ) as CustomerEnquiryRecord[];

    // Mirror any local-only enquiries to PostgreSQL when PG is configured
    const pgIds = new Set(pgRows.map((r) => r.Enquiry_ID));
    for (const localEnq of list) {
      if (!pgIds.has(localEnq.Enquiry_ID)) {
        void mirrorEnquiryToPostgres(localEnq);
      }
    }
    return list;
  }

  app.get('/api/management/enquiries', requireAuth(['OWNER', 'ADMIN']), async (_req, res) => {
    const enquiries = await syncAndListEnquiries();
    res.json({
      ok: true,
      enquiries: enquiries.slice(0, 500),
    });
  });

  const customerOtpChallenges = new Map<string, CustomerOtpChallenge>();

  function getOtpSecret(): string {
    return (process.env.OTP_SECRET || '').trim() || SESSION_SECRET;
  }

  function getOtpExpiryMs(): number {
    const raw = Number(process.env.OTP_EXPIRY_MS || 5 * 60 * 1000);
    return Number.isFinite(raw) && raw >= 1000 ? raw : 5 * 60 * 1000;
  }

  function getOtpMaxAttempts(): number {
    const raw = Number(process.env.OTP_MAX_ATTEMPTS || 5);
    return Number.isFinite(raw) && raw >= 1 ? Math.min(10, Math.floor(raw)) : 5;
  }

  function getOtpResendCooldownMs(): number {
    const raw = Number(process.env.OTP_RESEND_COOLDOWN_MS ?? 60 * 1000);
    return Number.isFinite(raw) && raw >= 0 ? raw : 60 * 1000;
  }

  function pruneExpiredOtpChallenges(): void {
    const now = Date.now();
    for (const [id, ch] of customerOtpChallenges.entries()) {
      if (now > ch.expiresAt + 60_000 || ch.consumedAt) {
        customerOtpChallenges.delete(id);
      }
    }
  }

  function normalizeNotificationPrefs(raw?: Partial<OwnerNotificationPrefs>): OwnerNotificationPrefs {
    return {
      whatsappEnabled: raw?.whatsappEnabled !== false,
      smsEnabled: raw?.smsEnabled !== false,
      ownerMobileNumber: normalizeIndianMobile(raw?.ownerMobileNumber || '') || '',
      updatedAt: raw?.updatedAt,
      updatedBy: raw?.updatedBy,
    };
  }

  function getOfficialWhatsAppBusinessNumber(): string {
    const raw = String(process.env.KMS_WHATSAPP_BUSINESS_NUMBER || '916374381183').replace(/\D/g, '');
    if (raw.length === 10) return `91${raw}`;
    if (raw.length >= 11 && raw.length <= 15) return raw;
    return '916374381183';
  }

  function resolveVerificationStatus(
    u: Pick<UserRecord, 'Phone_Verified' | 'Verification_Status'>
  ): 'UNVERIFIED' | 'VERIFIED' | 'REJECTED' {
    if (u.Verification_Status === 'VERIFIED' || u.Verification_Status === 'REJECTED' || u.Verification_Status === 'UNVERIFIED') {
      return u.Verification_Status;
    }
    return u.Phone_Verified ? 'VERIFIED' : 'UNVERIFIED';
  }

  function buildWhatsAppManualVerificationPayload(
    customerCode: string,
    status: 'UNVERIFIED' | 'VERIFIED' | 'REJECTED'
  ) {
    const businessNumber = getOfficialWhatsAppBusinessNumber();
    const cleanCode = String(customerCode || '').trim().toUpperCase();
    const message = `VERIFY ${cleanCode}`;
    const whatsappUrl = `https://wa.me/${businessNumber}?text=${encodeURIComponent(message)}`;
    return { businessNumber, message, whatsappUrl, status };
  }

  function buildOwnerCustomerSummary(store: StoreData, u: UserRecord) {
    const normPhone = normalizeIndianMobile(u.Phone);
    const uCodeUpper = String(u.Customer_Code || '').trim().toUpperCase();
    const matchingSales = store.SALES.filter((s) => {
      if (!isFinalizedSale(s) || s.Buyer_Type !== 'CUSTOMER') return false;
      if (s.Buyer_User_ID === u.User_ID) return true;
      if (normPhone && s.Buyer_Phone && normalizeIndianMobile(s.Buyer_Phone) === normPhone) {
        return true;
      }
      return false;
    }).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));

    const matchingOrders = (store.ORDERS || []).filter((o) => {
      if (o.Buyer_Type !== 'CUSTOMER') return false;
      if (o.Buyer_User_ID === u.User_ID) return true;
      if (uCodeUpper && o.Customer_Code && String(o.Customer_Code).trim().toUpperCase() === uCodeUpper) {
        return true;
      }
      if (normPhone && o.Contact_Phone && normalizeIndianMobile(o.Contact_Phone) === normPhone) {
        return true;
      }
      return false;
    });

    const totalSpend = Number(matchingSales.reduce((sum, s) => sum + Number(s.Total_Amount || 0), 0).toFixed(2));
    const pointsEarned = matchingSales.reduce((sum, s) => sum + Number(s.Points_Earned || 0), 0);
    const verificationStatus = resolveVerificationStatus(u);

    return {
      User_ID: u.User_ID,
      Username: u.Username,
      Customer_Code: u.Customer_Code || u.Username.toUpperCase(),
      Full_Name: u.Full_Name,
      Phone: normalizeIndianMobile(u.Phone) || u.Phone,
      Email: u.Email || '',
      Address: u.Address || '',
      Vehicle_Model: u.Vehicle_Model || '',
      Phone_Verified: verificationStatus === 'VERIFIED',
      Verification_Status: verificationStatus,
      Verified_At: u.Verified_At || undefined,
      Verified_By: u.Verified_By || undefined,
      Rejected_At: u.Rejected_At || undefined,
      Rejected_Reason: u.Rejected_Reason || undefined,
      Active: Boolean(u.Active),
      Created_At: u.Created_At,
      Last_Login_At: u.Last_Login_At || '',
      ordersCount: matchingSales.length,
      totalSpend,
      pointsEarned,
      orderRequestsCount: matchingOrders.length,
      lastPurchaseAt: matchingSales[0]?.Date || '',
    };
  }

  function mergeOwnerNotificationsLists(
    localList: OwnerNotificationRecord[],
    pgList: OwnerNotificationRecord[]
  ): OwnerNotificationRecord[] {
    const byId = new Map<string, OwnerNotificationRecord>();
    for (const n of pgList) {
      if (n && n.notificationId) byId.set(n.notificationId, n);
    }
    for (const n of localList) {
      if (!n || !n.notificationId) continue;
      const existing = byId.get(n.notificationId);
      if (existing) {
        const read = Boolean(existing.read || n.read);
        byId.set(n.notificationId, {
          ...existing,
          ...n,
          read,
          ...(read ? { readAt: n.readAt || existing.readAt } : {}),
        });
      } else {
        byId.set(n.notificationId, n);
      }
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(b.registeredAt).localeCompare(String(a.registeredAt))
    );
  }

  async function readPgOwnerNotificationsSafe(): Promise<OwnerNotificationRecord[]> {
    const pgRaw = await readOwnerNotificationsFromPostgres();
    if (!pgRaw) return [];
    try {
      const parsed = JSON.parse(pgRaw);
      return Array.isArray(parsed) ? (parsed as OwnerNotificationRecord[]) : [];
    } catch {
      return [];
    }
  }

  async function getUnifiedOwnerNotifications(store: StoreData): Promise<OwnerNotificationRecord[]> {
    const localList = Array.isArray(store.OWNER_NOTIFICATIONS) ? store.OWNER_NOTIFICATIONS : [];
    const pgList = await readPgOwnerNotificationsSafe();
    if (pgList.length === 0) {
      return [...localList].sort((a, b) =>
        String(b.registeredAt).localeCompare(String(a.registeredAt))
      );
    }
    return mergeOwnerNotificationsLists(localList, pgList);
  }

  function matchesCustomerNotification(
    n: OwnerNotificationRecord,
    customer: Pick<UserRecord, 'User_ID' | 'Customer_Code' | 'Phone'>
  ): boolean {
    if (n.customerId && customer.User_ID && n.customerId === customer.User_ID) return true;
    const cCode = String(customer.Customer_Code || '').trim().toUpperCase();
    const nCode = String(n.customerCode || '').trim().toUpperCase();
    if (cCode && nCode && cCode === nCode) return true;
    const cPhone = normalizeIndianMobile(customer.Phone);
    const nPhone = normalizeIndianMobile(n.customerPhone);
    if (cPhone && nPhone && cPhone === nPhone) return true;
    return false;
  }

  async function readPgVerificationMetaSafe(): Promise<Record<string, CustomerVerificationMetaRecord>> {
    const raw = await readCustomerVerificationMetaFromPostgres();
    if (!raw) return {};
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, CustomerVerificationMetaRecord>)
        : {};
    } catch {
      return {};
    }
  }

  function mergeVerificationMetaMaps(
    localMap: Record<string, CustomerVerificationMetaRecord>,
    pgMap: Record<string, CustomerVerificationMetaRecord>
  ): Record<string, CustomerVerificationMetaRecord> {
    const merged: Record<string, CustomerVerificationMetaRecord> = { ...pgMap };
    for (const [uid, localRec] of Object.entries(localMap)) {
      const pgRec = merged[uid];
      if (!pgRec || String(localRec.updatedAt || '') >= String(pgRec.updatedAt || '')) {
        merged[uid] = localRec;
      }
    }
    return merged;
  }

  async function readPgVerificationAuditSafe(): Promise<CustomerVerificationAuditRecord[]> {
    const raw = await readCustomerVerificationAuditFromPostgres();
    if (!raw) return [];
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as CustomerVerificationAuditRecord[]) : [];
    } catch {
      return [];
    }
  }

  function mergeVerificationAuditLists(
    localList: CustomerVerificationAuditRecord[],
    pgList: CustomerVerificationAuditRecord[]
  ): CustomerVerificationAuditRecord[] {
    const byId = new Map<string, CustomerVerificationAuditRecord>();
    for (const item of pgList) {
      if (item && item.auditId) byId.set(item.auditId, item);
    }
    for (const item of localList) {
      if (item && item.auditId) byId.set(item.auditId, item);
    }
    return Array.from(byId.values()).sort((a, b) =>
      String(b.createdAt).localeCompare(String(a.createdAt))
    );
  }

  async function getUnifiedVerificationAudit(store: StoreData): Promise<CustomerVerificationAuditRecord[]> {
    const localList = Array.isArray(store.VERIFICATION_AUDIT_LOGS) ? store.VERIFICATION_AUDIT_LOGS : [];
    const pgList = await readPgVerificationAuditSafe();
    return mergeVerificationAuditLists(localList, pgList);
  }

  async function getUnifiedCustomers(
    store: StoreData,
    preloadedNotifications?: OwnerNotificationRecord[]
  ): Promise<UserRecord[]> {
    const localCustomers = store.USERS.filter((u) => u.Role === 'CUSTOMER');
    const [pgCustomers, notifications, pgMeta] = await Promise.all([
      listCustomerUsersFromPostgres(),
      preloadedNotifications ? Promise.resolve(preloadedNotifications) : getUnifiedOwnerNotifications(store),
      readPgVerificationMetaSafe(),
    ]);
    const metaMap = mergeVerificationMetaMaps(store.CUSTOMER_VERIFICATION_META || {}, pgMeta);

    const applyMeta = (u: UserRecord, defaultVerified: boolean): UserRecord => {
      const m = metaMap[u.User_ID];
      if (!m) {
        const status = u.Verification_Status || (u.Phone_Verified !== undefined ? (u.Phone_Verified ? 'VERIFIED' : 'UNVERIFIED') : (defaultVerified ? 'VERIFIED' : 'UNVERIFIED'));
        return {
          ...u,
          Verification_Status: status,
          Phone_Verified: status === 'VERIFIED',
        };
      }
      return {
        ...u,
        Verification_Status: m.status,
        Phone_Verified: m.status === 'VERIFIED',
        Verified_At: m.verifiedAt ?? u.Verified_At,
        Verified_By: m.verifiedBy ?? u.Verified_By,
        Rejected_At: m.rejectedAt ?? u.Rejected_At,
        Rejected_Reason: m.rejectedReason ?? u.Rejected_Reason,
      };
    };

    const result: UserRecord[] = localCustomers.map((u) => applyMeta(u, Boolean(u.Phone_Verified)));
    if (pgCustomers.length === 0) {
      return result;
    }

    const seenUserIds = new Set(localCustomers.map((u) => u.User_ID.trim().toLowerCase()));
    const seenCodes = new Set(
      localCustomers
        .map((u) => String(u.Customer_Code || '').trim().toUpperCase())
        .filter(Boolean)
    );
    const seenPhones = new Set(
      localCustomers
        .map((u) => normalizeIndianMobile(u.Phone))
        .filter(Boolean)
    );

    for (const pg of pgCustomers) {
      const uidKey = pg.userId.trim().toLowerCase();
      const codeKey = String(pg.customerCode || '').trim().toUpperCase();
      const phoneKey = normalizeIndianMobile(pg.phone);

      if (
        (uidKey && seenUserIds.has(uidKey)) ||
        (codeKey && seenCodes.has(codeKey)) ||
        (phoneKey && seenPhones.has(phoneKey))
      ) {
        continue;
      }

      // Preserve exact registration timestamp from matching registration notification if available
      // (avoids stale created_at from older matched Postgres rows without modifying the DB).
      const matchingNotif = notifications.find((n) =>
        matchesCustomerNotification(n, {
          User_ID: pg.userId,
          Customer_Code: pg.customerCode || undefined,
          Phone: pg.phone,
        })
      );
      const createdAtIso =
        matchingNotif?.registeredAt ||
        pg.createdAt?.toISOString() ||
        pg.updatedAt?.toISOString() ||
        new Date().toISOString();

      const synthesizedBase: UserRecord = {
        User_ID: pg.userId,
        Username: pg.username || phoneKey || pg.userId,
        Full_Name: pg.fullName,
        Phone: phoneKey || pg.phone,
        Role: 'CUSTOMER',
        Customer_Code: pg.customerCode || pg.username.toUpperCase(),
        Vehicle_Model: pg.vehicleModel || undefined,
        Email: pg.email || undefined,
        Phone_Verified: true,
        Password_Hash: '',
        Salt: '',
        Active: pg.active !== false,
        Created_At: createdAtIso,
        Updated_At: pg.updatedAt?.toISOString() || createdAtIso,
      };
      // Existing PG-only customers without explicit meta remain preserved as VERIFIED.
      result.push(applyMeta(synthesizedBase, true));
      if (uidKey) seenUserIds.add(uidKey);
      if (codeKey) seenCodes.add(codeKey);
      if (phoneKey) seenPhones.add(phoneKey);
    }

    return result;
  }

  function findUnifiedCustomerByIdentifier(
    customers: UserRecord[],
    rawIdentifier: string
  ): UserRecord | undefined {
    const id = String(rawIdentifier || '').trim();
    if (!id) return undefined;
    const idLower = id.toLowerCase();
    const normPhone = normalizeIndianMobile(id);

    return (
      customers.find((u) => u.User_ID === id) ||
      customers.find((u) => u.User_ID.toLowerCase() === idLower) ||
      customers.find((u) => (u.Customer_Code || '').trim().toLowerCase() === idLower) ||
      customers.find((u) => u.Username.trim().toLowerCase() === idLower) ||
      (normPhone ? customers.find((u) => normalizeIndianMobile(u.Phone) === normPhone) : undefined)
    );
  }

  function matchesCustomerSearch(
    c: ReturnType<typeof buildOwnerCustomerSummary>,
    rawQuery: string
  ): boolean {
    const q = rawQuery.trim().toLowerCase();
    if (!q) return true;
    const qDigits = q.replace(/\D/g, '');
    const cPhoneDigits = String(c.Phone || '').replace(/\D/g, '');
    const hay = `${c.User_ID} ${c.Customer_Code} ${c.Full_Name} ${c.Phone} ${c.Email} ${c.Address} ${c.Username}`.toLowerCase();
    if (hay.includes(q)) return true;
    if (qDigits.length >= 3 && cPhoneDigits.includes(qDigits)) return true;
    return false;
  }

  const otpAttemptsByKey = new Map<string, number[]>();
  const otpRateLimiter = (req: Request, res: Response, next: NextFunction) => {
    const windowMs = Math.max(60_000, Number(process.env.AUTH_RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000));
    const maxHits = Math.max(5, Number(process.env.OTP_RATE_LIMIT_MAX || 40));
    const ip = String(req.ip || req.socket.remoteAddress || 'unknown').trim();
    const bucketKey = `${ip}:${req.path}`;
    const now = Date.now();
    const cutoff = now - windowMs;
    const recent = (otpAttemptsByKey.get(bucketKey) || []).filter((ts) => ts > cutoff);
    if (recent.length >= maxHits) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSec));
      res.status(429).json({
        ok: false,
        error: `Too many OTP requests. Please wait ${retryAfterSec} seconds and try again.`,
      });
      return;
    }
    recent.push(now);
    otpAttemptsByKey.set(bucketKey, recent);
    next();
  };

  app.post('/api/customer/auth/request-otp', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const mobile10 = normalizeIndianMobile(req.body?.mobile ?? req.body?.phone);
    if (!mobile10) {
      res.status(400).json({
        ok: false,
        error: 'Please enter a valid 10-digit Indian mobile number (starting with 6, 7, 8, or 9).',
      });
      return;
    }

    const store = loadStore();
    const existingCustomer = store.USERS.find(
      (u) => u.Role === 'CUSTOMER' && normalizeIndianMobile(u.Phone) === mobile10
    );
    if (existingCustomer && !existingCustomer.Active) {
      res.status(403).json({
        ok: false,
        error: 'This customer account is deactivated. Please contact KMS Auto Traders.',
      });
      return;
    }

    pruneExpiredOtpChallenges();
    const now = Date.now();
    for (const activeCh of customerOtpChallenges.values()) {
      if (
        activeCh.phoneNormalized === mobile10 &&
        !activeCh.consumedAt &&
        !activeCh.locked &&
        now < activeCh.resendAvailableAt
      ) {
        const waitSec = Math.max(1, Math.ceil((activeCh.resendAvailableAt - now) / 1000));
        res.status(429).json({
          ok: false,
          retryAfterSeconds: waitSec,
          error: `Please wait ${waitSec}s before requesting another OTP.`,
        });
        return;
      }
    }

    const expiryMs = getOtpExpiryMs();
    const cooldownMs = getOtpResendCooldownMs();
    const maxAttempts = getOtpMaxAttempts();
    const otp = generateOtpCode();
    const otpSalt = crypto.randomBytes(16).toString('hex');
    const otpHash = hashOtpCode(getOtpSecret(), otpSalt, mobile10, otp);
    const challengeId = crypto.randomUUID();

    // Invalidate previous unconsumed challenges for same mobile when issuing a fresh OTP
    for (const [id, ch] of customerOtpChallenges.entries()) {
      if (ch.phoneNormalized === mobile10) {
        customerOtpChallenges.delete(id);
      }
    }

    customerOtpChallenges.set(challengeId, {
      challengeId,
      phoneNormalized: mobile10,
      otpHash,
      otpSalt,
      expiresAt: now + expiryMs,
      createdAt: now,
      resendAvailableAt: now + cooldownMs,
      attempts: 0,
      maxAttempts,
      locked: false,
      isNewCustomer: !existingCustomer,
      matchedUserId: existingCustomer?.User_ID,
    });

    if (!IS_PRODUCTION && process.env.KMS_TEST_OTP_CAPTURE_FILE) {
      try {
        fs.appendFileSync(
          process.env.KMS_TEST_OTP_CAPTURE_FILE,
          JSON.stringify({ challengeId, phoneNormalized: mobile10, otp, createdAt: now }) + '\n',
          'utf8'
        );
      } catch {
        // Ignore test capture write failure
      }
    }

    const delivery = await dispatchCustomerOtpMessage({
      mobile10,
      otp,
      expiresMinutes: Math.max(1, Math.round(expiryMs / 60000)),
    });

    if (IS_PRODUCTION && delivery.status === 'NOT_CONFIGURED') {
      customerOtpChallenges.delete(challengeId);
      res.status(503).json({
        ok: false,
        deliveryStatus: 'NOT_CONFIGURED',
        error: 'SMS/WhatsApp OTP service is not configured on the server yet. Use Customer ID & Password login or contact store.',
      });
      return;
    }

    if (delivery.status === 'FAILED') {
      customerOtpChallenges.delete(challengeId);
      res.status(502).json({
        ok: false,
        deliveryStatus: 'FAILED',
        deliveryChannel: delivery.channel,
        error: delivery.error || 'Failed to deliver OTP message. Please check mobile number and try again.',
      });
      return;
    }

    res.json({
      ok: true,
      otpSessionId: challengeId,
      isNewCustomer: !existingCustomer,
      expiresInSeconds: Math.max(1, Math.ceil(expiryMs / 1000)),
      retryAfterSeconds: Math.max(0, Math.ceil(cooldownMs / 1000)),
      deliveryStatus: delivery.status,
      deliveryChannel: delivery.channel,
      ...(delivery.providerMessageId ? { providerMessageId: delivery.providerMessageId } : {}),
      message:
        delivery.status === 'SENT'
          ? `OTP sent via ${delivery.channel} to +91 ${mobile10}.`
          : 'OTP session generated (live SMS/WhatsApp provider credentials are not configured on the server).',
    });
  });

  app.post('/api/customer/auth/verify-otp', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }

    const mobile10 = normalizeIndianMobile(req.body?.mobile ?? req.body?.phone);
    const otpCode = String(req.body?.otp ?? '').trim();
    const otpSessionId = String(req.body?.otpSessionId ?? '').trim();
    const fullName = String(req.body?.fullName ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    const emailCheck = sanitizeOptionalEmail(req.body?.email);
    const address = sanitizeOptionalAddress(req.body?.address);

    if (!mobile10 || !otpSessionId || !/^\d{6}$/.test(otpCode)) {
      res.status(400).json({
        ok: false,
        error: 'Valid 10-digit mobile number, OTP session ID, and 6-digit OTP are required.',
      });
      return;
    }
    if (!emailCheck.ok) {
      res.status(400).json({ ok: false, error: emailCheck.error });
      return;
    }

    const challenge = customerOtpChallenges.get(otpSessionId);
    if (!challenge || challenge.phoneNormalized !== mobile10) {
      res.status(400).json({
        ok: false,
        error: 'OTP session is invalid or expired. Please request a new OTP.',
      });
      return;
    }
    if (challenge.consumedAt) {
      res.status(400).json({ ok: false, error: 'This OTP has already been used. Please request a new OTP.' });
      return;
    }
    if (Date.now() > challenge.expiresAt) {
      customerOtpChallenges.delete(otpSessionId);
      res.status(400).json({ ok: false, error: 'OTP has expired. Please request a new OTP.' });
      return;
    }
    if (challenge.locked || challenge.attempts >= challenge.maxAttempts) {
      res.status(429).json({
        ok: false,
        locked: true,
        attemptsRemaining: 0,
        error: 'Maximum OTP verification attempts exceeded. Please request a new OTP.',
      });
      return;
    }

    const otpMatches = verifyOtpHash(
      getOtpSecret(),
      challenge.otpSalt,
      mobile10,
      otpCode,
      challenge.otpHash
    );
    if (!otpMatches) {
      challenge.attempts += 1;
      if (challenge.attempts >= challenge.maxAttempts) {
        challenge.locked = true;
      }
      const attemptsRemaining = Math.max(0, challenge.maxAttempts - challenge.attempts);
      res.status(challenge.locked ? 429 : 401).json({
        ok: false,
        locked: challenge.locked,
        attemptsRemaining,
        error: challenge.locked
          ? 'Too many incorrect OTP attempts. Please request a new OTP.'
          : `Invalid OTP. ${attemptsRemaining} attempt${attemptsRemaining === 1 ? '' : 's'} remaining.`,
      });
      return;
    }

    // Pre-check if new customer needs Full Name BEFORE consuming the valid OTP
    const preStore = loadStore();
    const preExisting = preStore.USERS.find(
      (u) => u.Role === 'CUSTOMER' && normalizeIndianMobile(u.Phone) === mobile10
    );
    if (preExisting && !preExisting.Active) {
      challenge.consumedAt = Date.now();
      customerOtpChallenges.delete(otpSessionId);
      res.status(403).json({
        ok: false,
        error: 'This customer account is deactivated. Please contact KMS Auto Traders.',
      });
      return;
    }
    if (!preExisting && fullName.length < 2) {
      res.status(400).json({
        ok: false,
        requiresName: true,
        error: 'Please enter your Full Name (at least 2 characters) to complete registration.',
      });
      return;
    }

    // Consume OTP immediately to prevent replay
    challenge.consumedAt = Date.now();
    customerOtpChallenges.delete(otpSessionId);

    try {
      const txResult = await withStoreTransaction((store) => {
        const nowIso = new Date().toISOString();
        const existing = store.USERS.find(
          (u) => u.Role === 'CUSTOMER' && normalizeIndianMobile(u.Phone) === mobile10
        );

        if (existing) {
          if (!existing.Active) {
            throw new TransactionError(
              403,
              'This customer account is deactivated. Please contact KMS Auto Traders.'
            );
          }
          existing.Phone = mobile10;
          existing.Phone_Verified = true;
          existing.Last_Login_At = nowIso;
          existing.Updated_At = nowIso;
          if (!existing.Email && emailCheck.email) existing.Email = emailCheck.email;
          if (!existing.Address && address) existing.Address = address;
          if (!existing.Customer_Code) {
            existing.Customer_Code = generateNextCustomerCode(store.USERS);
          }
          return {
            isNewRegistration: false,
            customer: { ...existing },
            notification: null as OwnerNotificationRecord | null,
            prefs: normalizeNotificationPrefs(store.SETTINGS.ownerNotificationPrefs),
          };
        }

        const customerCode = generateNextCustomerCode(store.USERS);
        const userId = `USR-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        const unguessableHash = hashPassword(crypto.randomBytes(32).toString('hex'), salt);

        const newCustomer: UserRecord = {
          User_ID: userId,
          Username: customerCode.toLowerCase(),
          Full_Name: fullName,
          Phone: mobile10,
          Role: 'CUSTOMER',
          Customer_Code: customerCode,
          Email: emailCheck.email || undefined,
          Address: address || undefined,
          Phone_Verified: true,
          Last_Login_At: nowIso,
          Password_Hash: unguessableHash,
          Salt: salt,
          Active: true,
          Created_At: nowIso,
          Updated_At: nowIso,
        };
        store.USERS.push(newCustomer);

        const prefs = normalizeNotificationPrefs(store.SETTINGS.ownerNotificationPrefs);
        const notification: OwnerNotificationRecord = {
          notificationId: `NOTIF-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          type: 'NEW_CUSTOMER_REGISTRATION',
          title: `New Customer Registered: ${newCustomer.Full_Name}`,
          message: `${newCustomer.Full_Name} (${mobile10}) registered with ID ${customerCode}.`,
          customerId: newCustomer.User_ID,
          customerCode,
          customerName: newCustomer.Full_Name,
          customerPhone: mobile10,
          ...(newCustomer.Email ? { customerEmail: newCustomer.Email } : {}),
          registeredAt: nowIso,
          read: false,
          externalDelivery: {
            whatsapp: { enabled: prefs.whatsappEnabled, status: prefs.whatsappEnabled ? 'NOT_CONFIGURED' : 'DISABLED' },
            sms: { enabled: prefs.smsEnabled, status: prefs.smsEnabled ? 'NOT_CONFIGURED' : 'DISABLED' },
          },
        };

        if (!Array.isArray(store.OWNER_NOTIFICATIONS)) {
          store.OWNER_NOTIFICATIONS = [];
        }
        store.OWNER_NOTIFICATIONS.unshift(notification);
        if (store.OWNER_NOTIFICATIONS.length > 500) {
          store.OWNER_NOTIFICATIONS = store.OWNER_NOTIFICATIONS.slice(0, 500);
        }

        return {
          isNewRegistration: true,
          customer: { ...newCustomer },
          notification: { ...notification },
          prefs,
        };
      });

      void mirrorCustomerUserToPostgres(txResult.customer);

      let finalizedNotification = txResult.notification;
      if (txResult.isNewRegistration && txResult.notification) {
        const delivery = await dispatchOwnerNewCustomerAlerts({
          prefs: txResult.prefs,
          customer: {
            customerCode: txResult.customer.Customer_Code || txResult.customer.Username.toUpperCase(),
            fullName: txResult.customer.Full_Name,
            phone: txResult.customer.Phone,
            email: txResult.customer.Email,
            registeredAt: txResult.customer.Created_At,
          },
        });
        await withStoreTransaction((store) => {
          const item = (store.OWNER_NOTIFICATIONS || []).find(
            (n) => n.notificationId === txResult.notification!.notificationId
          );
          if (item) {
            item.externalDelivery = delivery;
            finalizedNotification = { ...item };
          }
          void saveOwnerNotificationsToPostgres(JSON.stringify(store.OWNER_NOTIFICATIONS || []));
        });
      }

      const priorAuth = extractRequestAuth(req);
      if (priorAuth.token) {
        revokeToken(priorAuth.token);
      }

      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: txResult.customer.User_ID,
        username: txResult.customer.Username,
        fullName: txResult.customer.Full_Name,
        role: 'CUSTOMER',
        customerCode: txResult.customer.Customer_Code,
        sessionVersion: Number(txResult.customer.Session_Version || 1),
        exp: Date.now() + SESSION_TTL_MS,
      };
      const newToken = signToken(payload);
      setSessionCookie(req, res, newToken);

      logServerAuthDiagnostic('info', {
        endpoint: '/api/customer/auth/verify-otp',
        outcome: 'SUCCESS',
        reasonCode: txResult.isNewRegistration ? 'CUSTOMER_OTP_REGISTERED' : 'CUSTOMER_OTP_LOGIN',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'CUSTOMER',
        identifierKind: 'phone',
      });

      res.json({
        ok: true,
        isNewCustomer: txResult.isNewRegistration,
        token: newToken,
        csrfToken: computeCsrfToken(payload.jti),
        user: {
          userId: txResult.customer.User_ID,
          username: txResult.customer.Username,
          fullName: txResult.customer.Full_Name,
          role: 'CUSTOMER',
          customerCode: txResult.customer.Customer_Code,
          phone: txResult.customer.Phone,
          email: txResult.customer.Email || '',
          address: txResult.customer.Address || '',
        },
        ...(finalizedNotification ? { ownerNotificationId: finalizedNotification.notificationId } : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to complete OTP verification.',
      });
    }
  });

  app.post('/api/customer/auth/whatsapp-otp/request', (_req, res) => {
    res.status(410).json({
      ok: false,
      mode: 'MANUAL_WHATSAPP',
      error:
        'Paid WhatsApp OTP API has been removed. Use free manual WhatsApp verification by sending VERIFY <CUSTOMER_ID> to our official WhatsApp Business number.',
    });
  });

  app.post('/api/customer/auth/whatsapp-otp/verify', (_req, res) => {
    res.status(410).json({
      ok: false,
      mode: 'MANUAL_WHATSAPP',
      error:
        'Paid WhatsApp OTP API has been removed. Verification is completed manually by the KMS Auto Traders Owner/Admin after you send VERIFY <CUSTOMER_ID> on WhatsApp.',
    });
  });

  app.get('/api/owner/whatsapp-otp/status', requireAuth(['OWNER', 'ADMIN']), (_req, res) => {
    res.json({
      ok: true,
      mode: 'MANUAL_WHATSAPP',
      configured: false,
      provider: null,
      apiVersion: 'manual',
      missingVariables: [],
      configError: null,
      businessNumber: getOfficialWhatsAppBusinessNumber(),
      runtimeEnv: IS_PRODUCTION ? 'production' : process.env.NODE_ENV || 'development',
      message: 'Free manual WhatsApp verification is active. No paid WhatsApp OTP API credentials are required.',
    });
  });

  app.post('/api/owner/whatsapp-otp/test', requireAuth(['OWNER', 'ADMIN']), (_req, res) => {
    res.status(410).json({
      ok: false,
      mode: 'MANUAL_WHATSAPP',
      error: 'Paid WhatsApp OTP test messages have been removed. Free manual WhatsApp verification is active.',
    });
  });

  app.get('/api/customer/me', requireAuth(['CUSTOMER', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const [pgMeta, pgCustomers] = await Promise.all([
      readPgVerificationMetaSafe(),
      store.USERS.some((u) => u.User_ID === req.user?.userId && u.Active)
        ? Promise.resolve([])
        : listCustomerUsersFromPostgres(),
    ]);

    let user = store.USERS.find((u) => u.User_ID === req.user?.userId && u.Active);
    if (!user && req.user?.userId) {
      const pgUser = pgCustomers.find((u) => u.userId === req.user?.userId && u.active !== false);
      if (pgUser) {
        user = {
          User_ID: pgUser.userId,
          Username: pgUser.username,
          Full_Name: pgUser.fullName,
          Phone: pgUser.phone,
          Role: 'CUSTOMER',
          Customer_Code: pgUser.customerCode || undefined,
          Phone_Verified: true,
          Password_Hash: '',
          Salt: '',
          Active: true,
          Created_At: pgUser.createdAt?.toISOString() || '',
          Updated_At: pgUser.updatedAt?.toISOString() || '',
        };
      }
    }
    if (!user) {
      res.status(404).json({ ok: false, error: 'Customer account not found or inactive.' });
      return;
    }

    const metaMap = mergeVerificationMetaMaps(store.CUSTOMER_VERIFICATION_META || {}, pgMeta);
    const meta = metaMap[user.User_ID];
    const effectiveUser: UserRecord = meta
      ? {
          ...user,
          Verification_Status: meta.status,
          Phone_Verified: meta.status === 'VERIFIED',
          Verified_At: meta.verifiedAt || user.Verified_At,
          Verified_By: meta.verifiedBy || user.Verified_By,
          Rejected_At: meta.rejectedAt || user.Rejected_At,
          Rejected_Reason: meta.rejectedReason ?? user.Rejected_Reason,
        }
      : user;
    const verificationStatus = resolveVerificationStatus(effectiveUser);
    const customerCode = effectiveUser.Customer_Code || effectiveUser.Username.toUpperCase();
    const waVerification = buildWhatsAppManualVerificationPayload(customerCode, verificationStatus);

    const mySales = store.SALES.filter(
      (s) => isFinalizedSale(s) && s.Buyer_Type === 'CUSTOMER' && s.Buyer_User_ID === effectiveUser.User_ID
    );
    const earnedPoints = mySales.reduce((acc, s) => acc + (s.Points_Earned || 0), 0);
    const totalSpend = mySales.reduce((acc, s) => acc + s.Total_Amount, 0);

    res.json({
      ok: true,
      customer: {
        userId: effectiveUser.User_ID,
        username: effectiveUser.Username,
        customerCode,
        fullName: effectiveUser.Full_Name,
        phone: effectiveUser.Phone,
        email: effectiveUser.Email || '',
        address: effectiveUser.Address || '',
        vehicleModel: effectiveUser.Vehicle_Model || '',
        phoneVerified: verificationStatus === 'VERIFIED',
        verificationStatus,
        verifiedAt: effectiveUser.Verified_At || '',
        rejectedAt: effectiveUser.Rejected_At || '',
        rejectedReason: effectiveUser.Rejected_Reason || '',
        whatsappVerification: waVerification,
        createdAt: effectiveUser.Created_At,
        lastLoginAt: effectiveUser.Last_Login_At || '',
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

  app.patch('/api/customer/profile', requireAuth(['CUSTOMER']), async (req: AuthenticatedRequest, res) => {
    const userId = req.user?.userId;
    if (!userId) {
      res.status(401).json({ ok: false, error: 'Unauthorized.' });
      return;
    }

    const emailCheck = req.body?.email !== undefined ? sanitizeOptionalEmail(req.body.email) : { ok: true as const, email: undefined };
    if (!emailCheck.ok) {
      res.status(400).json({ ok: false, error: emailCheck.error });
      return;
    }

    const hasFullName = req.body?.fullName !== undefined;
    const cleanFullName = hasFullName
      ? String(req.body.fullName ?? '').trim().replace(/\s+/g, ' ').slice(0, 80)
      : '';
    if (hasFullName && cleanFullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Customer name must be at least 2 characters.' });
      return;
    }

    try {
      const [pgMeta, updatedUser] = await Promise.all([
        readPgVerificationMetaSafe(),
        withStoreTransaction((store) => {
          const user = store.USERS.find((u) => u.User_ID === userId && u.Role === 'CUSTOMER' && u.Active);
          if (!user) {
            throw new TransactionError(404, 'Customer account not found or inactive.');
          }
          if (hasFullName) user.Full_Name = cleanFullName;
          if (emailCheck.email !== undefined) user.Email = emailCheck.email || undefined;
          if (req.body?.address !== undefined) {
            user.Address = sanitizeOptionalAddress(req.body.address) || undefined;
          }
          if (req.body?.vehicleModel !== undefined) {
            user.Vehicle_Model = String(req.body.vehicleModel ?? '').trim().slice(0, 80) || undefined;
          }
          // Verification status cannot be modified by customers.
          user.Updated_At = new Date().toISOString();
          return { ...user };
        }),
      ]);

      void mirrorCustomerUserToPostgres(updatedUser);
      const localStore = loadStore();
      const metaMap = mergeVerificationMetaMaps(localStore.CUSTOMER_VERIFICATION_META || {}, pgMeta);
      const meta = metaMap[updatedUser.User_ID];
      const effectiveUser: UserRecord = meta
        ? {
            ...updatedUser,
            Verification_Status: meta.status,
            Phone_Verified: meta.status === 'VERIFIED',
            Verified_At: meta.verifiedAt || updatedUser.Verified_At,
            Rejected_At: meta.rejectedAt || updatedUser.Rejected_At,
            Rejected_Reason: meta.rejectedReason ?? updatedUser.Rejected_Reason,
          }
        : updatedUser;
      const verificationStatus = resolveVerificationStatus(effectiveUser);
      const customerCode = effectiveUser.Customer_Code || effectiveUser.Username.toUpperCase();

      res.json({
        ok: true,
        customer: {
          userId: effectiveUser.User_ID,
          username: effectiveUser.Username,
          customerCode,
          fullName: effectiveUser.Full_Name,
          phone: effectiveUser.Phone,
          email: effectiveUser.Email || '',
          address: effectiveUser.Address || '',
          vehicleModel: effectiveUser.Vehicle_Model || '',
          phoneVerified: verificationStatus === 'VERIFIED',
          verificationStatus,
          verifiedAt: effectiveUser.Verified_At || '',
          rejectedAt: effectiveUser.Rejected_At || '',
          rejectedReason: effectiveUser.Rejected_Reason || '',
          whatsappVerification: buildWhatsAppManualVerificationPayload(customerCode, verificationStatus),
          createdAt: effectiveUser.Created_At,
          lastLoginAt: effectiveUser.Last_Login_At || '',
        },
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update profile.' });
    }
  });

  app.post('/api/customer/auth/register', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }

    const fullName = String(req.body?.fullName ?? '')
      .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
      .trim()
      .slice(0, 80);
    const rawMobile = req.body?.mobile ?? req.body?.phone;
    const mobile10 = normalizeIndianMobile(rawMobile);
    const rawPassword = String(req.body?.password ?? '');
    const rawConfirm = req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : rawPassword;
    const emailCheck = sanitizeOptionalEmail(req.body?.email);
    const address = sanitizeOptionalAddress(req.body?.address);

    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Customer Name must be at least 2 characters.' });
      return;
    }
    if (!mobile10) {
      res.status(400).json({ ok: false, error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (!emailCheck.ok) {
      res.status(400).json({ ok: false, error: emailCheck.error });
      return;
    }
    if (rawPassword.length < 6) {
      res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.' });
      return;
    }
    if (rawPassword !== rawConfirm) {
      res.status(400).json({ ok: false, error: 'Password and Confirm Password do not match.' });
      return;
    }

    // Pre-check for duplicate mobile across both local store and PostgreSQL
    const preStore = loadStore();
    const [pgExistingCustomers, pgExistingNotifs, pgMeta, pgAudit] = await Promise.all([
      listCustomerUsersFromPostgres(),
      readPgOwnerNotificationsSafe(),
      readPgVerificationMetaSafe(),
      readPgVerificationAuditSafe(),
    ]);
    const existingLocal = preStore.USERS.find(
      (u) =>
        (u.Role === 'CUSTOMER' || u.Active) &&
        (normalizeIndianMobile(u.Phone) === mobile10 || cleanAuthInput(u.Username).toLowerCase() === mobile10)
    );
    const existingPg = pgExistingCustomers.find(
      (u) => normalizeIndianMobile(u.phone) === mobile10 || cleanAuthInput(u.username).toLowerCase() === mobile10
    );
    if (existingLocal || existingPg) {
      res.status(409).json({
        ok: false,
        error: 'A customer account with this mobile number already exists. Please sign in.',
      });
      return;
    }

    const pgCodeUsers: UserRecord[] = pgExistingCustomers
      .filter((u) => Boolean(u.customerCode))
      .map((u) => ({
        User_ID: u.userId,
        Username: u.username,
        Full_Name: u.fullName,
        Phone: u.phone,
        Role: 'CUSTOMER' as const,
        Customer_Code: u.customerCode || undefined,
        Password_Hash: '',
        Salt: '',
        Active: u.active !== false,
        Created_At: u.createdAt?.toISOString() || '',
      }));

    try {
      const txResult = await withStoreTransaction((store) => {
        const nowIso = new Date().toISOString();
        const conflict = store.USERS.find(
          (u) =>
            (u.Role === 'CUSTOMER' || u.Active) &&
            (normalizeIndianMobile(u.Phone) === mobile10 || cleanAuthInput(u.Username).toLowerCase() === mobile10)
        );
        if (conflict) {
          throw new TransactionError(
            409,
            'A customer account with this mobile number already exists. Please sign in.'
          );
        }

        const customerCode = generateNextCustomerCode([...store.USERS, ...pgCodeUsers]);
        const userId = `USR-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = hashPassword(rawPassword, salt);

        const newCustomer: UserRecord = {
          User_ID: userId,
          Username: mobile10,
          Full_Name: fullName,
          Phone: mobile10,
          Role: 'CUSTOMER',
          Customer_Code: customerCode,
          Email: emailCheck.email || undefined,
          Address: address || undefined,
          Phone_Verified: false,
          Verification_Status: 'UNVERIFIED',
          Last_Login_At: nowIso,
          Password_Hash: passwordHash,
          Salt: salt,
          Active: true,
          Created_At: nowIso,
          Updated_At: nowIso,
        };
        store.USERS.push(newCustomer);

        const mergedMeta = mergeVerificationMetaMaps(store.CUSTOMER_VERIFICATION_META || {}, pgMeta);
        mergedMeta[userId] = {
          status: 'UNVERIFIED',
          updatedAt: nowIso,
        };
        store.CUSTOMER_VERIFICATION_META = mergedMeta;

        const auditEntry: CustomerVerificationAuditRecord = {
          auditId: `VAUD-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          customerId: newCustomer.User_ID,
          customerCode,
          customerName: newCustomer.Full_Name,
          customerPhone: mobile10,
          action: 'REGISTERED_UNVERIFIED',
          newStatus: 'UNVERIFIED',
          actorRole: 'CUSTOMER',
          actorUsername: mobile10,
          note: 'Registered without OTP. Awaiting manual WhatsApp verification.',
          createdAt: nowIso,
        };
        const localAudit = Array.isArray(store.VERIFICATION_AUDIT_LOGS) ? store.VERIFICATION_AUDIT_LOGS : [];
        store.VERIFICATION_AUDIT_LOGS = mergeVerificationAuditLists([auditEntry, ...localAudit], pgAudit).slice(0, 1000);

        const prefs = normalizeNotificationPrefs(store.SETTINGS.ownerNotificationPrefs);
        const notification: OwnerNotificationRecord = {
          notificationId: `NOTIF-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          type: 'NEW_CUSTOMER_REGISTRATION',
          title: `New Customer Registered: ${newCustomer.Full_Name}`,
          message: `${newCustomer.Full_Name} (${mobile10}) registered with ID ${customerCode} — Pending WhatsApp Verification.`,
          customerId: newCustomer.User_ID,
          customerCode,
          customerName: newCustomer.Full_Name,
          customerPhone: mobile10,
          ...(newCustomer.Email ? { customerEmail: newCustomer.Email } : {}),
          registeredAt: nowIso,
          read: false,
          externalDelivery: {
            whatsapp: { enabled: false, status: 'DISABLED' },
            sms: { enabled: false, status: 'DISABLED' },
          },
        };

        const existingNotifs = Array.isArray(store.OWNER_NOTIFICATIONS) ? store.OWNER_NOTIFICATIONS : [];
        store.OWNER_NOTIFICATIONS = mergeOwnerNotificationsLists([notification, ...existingNotifs], pgExistingNotifs);
        if (store.OWNER_NOTIFICATIONS.length > 500) {
          store.OWNER_NOTIFICATIONS = store.OWNER_NOTIFICATIONS.slice(0, 500);
        }

        return {
          customer: { ...newCustomer },
          notification,
          prefs,
          allNotifications: [...store.OWNER_NOTIFICATIONS],
          allMeta: { ...store.CUSTOMER_VERIFICATION_META },
          allAudit: [...store.VERIFICATION_AUDIT_LOGS],
        };
      });

      await Promise.all([
        mirrorCustomerUserToPostgres(txResult.customer),
        saveOwnerNotificationsToPostgres(JSON.stringify(txResult.allNotifications)),
        saveCustomerVerificationMetaToPostgres(JSON.stringify(txResult.allMeta)),
        saveCustomerVerificationAuditToPostgres(JSON.stringify(txResult.allAudit)),
      ]);

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'LOGIN_SUCCESS',
        severity: 'INFO',
        actorUserId: txResult.customer.User_ID,
        actorUsername: txResult.customer.Username,
        actorRole: 'CUSTOMER',
        ipAddress: req.ip || req.socket.remoteAddress || '',
        endpoint: '/api/customer/auth/register',
        outcome: 'SUCCESS',
        reasonCode: 'CUSTOMER_REGISTERED_UNVERIFIED',
        details: { customerCode: txResult.customer.Customer_Code, verificationMode: 'MANUAL_WHATSAPP' },
      });

      const payload: SessionPayload = {
        jti: crypto.randomUUID(),
        userId: txResult.customer.User_ID,
        username: txResult.customer.Username,
        fullName: txResult.customer.Full_Name,
        role: 'CUSTOMER',
        customerCode: txResult.customer.Customer_Code,
        sessionVersion: Number(txResult.customer.Session_Version || 1),
        exp: Date.now() + SESSION_TTL_MS,
      };

      const token = signToken(payload);
      setSessionCookie(req, res, token);

      const waVerification = buildWhatsAppManualVerificationPayload(
        txResult.customer.Customer_Code || txResult.customer.Username,
        'UNVERIFIED'
      );

      res.status(201).json({
        ok: true,
        isNewCustomer: true,
        token,
        csrfToken: computeCsrfToken(payload.jti),
        whatsappVerification: waVerification,
        user: {
          userId: txResult.customer.User_ID,
          username: txResult.customer.Username,
          fullName: txResult.customer.Full_Name,
          role: 'CUSTOMER',
          customerCode: txResult.customer.Customer_Code,
          phone: txResult.customer.Phone,
          email: txResult.customer.Email || '',
          address: txResult.customer.Address || '',
          phoneVerified: false,
          verificationStatus: 'UNVERIFIED',
          whatsappVerification: waVerification,
        },
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Registration failed.' });
    }
  });

  function evaluateCustomerRecoveryCode(
    user: UserRecord,
    recoveryCode: string
  ):
    | { ok: true }
    | { ok: false; status: number; error: string; remainingAttempts?: number } {
    const now = Date.now();
    if (!user.Password_Reset_Token_Hash || !user.Password_Reset_Expires) {
      return {
        ok: false,
        status: 400,
        error: 'No active recovery code found. Please request a new code or obtain one from the store counter.',
      };
    }
    if (user.Password_Reset_Expires < now) {
      user.Password_Reset_Token_Hash = undefined;
      user.Password_Reset_Salt = undefined;
      user.Password_Reset_Expires = undefined;
      user.Password_Reset_Attempts = 0;
      user.Password_Reset_Issued_By = undefined;
      user.Password_Reset_Verify_Token_Hash = undefined;
      user.Password_Reset_Verify_Expires = undefined;
      user.Updated_At = new Date(now).toISOString();
      return {
        ok: false,
        status: 400,
        error: 'Recovery code has expired. Please request a new code.',
      };
    }

    const currentAttempts = Number(user.Password_Reset_Attempts || 0) + 1;
    user.Password_Reset_Attempts = currentAttempts;
    if (currentAttempts > 5) {
      user.Password_Reset_Token_Hash = undefined;
      user.Password_Reset_Salt = undefined;
      user.Password_Reset_Expires = undefined;
      user.Password_Reset_Attempts = 0;
      user.Password_Reset_Issued_By = undefined;
      user.Password_Reset_Verify_Token_Hash = undefined;
      user.Password_Reset_Verify_Expires = undefined;
      user.Updated_At = new Date(now).toISOString();
      return {
        ok: false,
        status: 429,
        error: 'Too many invalid attempts. Recovery code revoked. Please request a new code.',
        remainingAttempts: 0,
      };
    }

    const codeSalt = user.Password_Reset_Salt || user.Salt;
    const expectedHash = hashPassword(recoveryCode, codeSalt);
    if (!timingSafeSecretMatch(user.Password_Reset_Token_Hash, expectedHash)) {
      const remaining = Math.max(0, 5 - currentAttempts);
      if (remaining === 0) {
        user.Password_Reset_Token_Hash = undefined;
        user.Password_Reset_Salt = undefined;
        user.Password_Reset_Expires = undefined;
        user.Password_Reset_Attempts = 0;
        user.Password_Reset_Issued_By = undefined;
        user.Password_Reset_Verify_Token_Hash = undefined;
        user.Password_Reset_Verify_Expires = undefined;
        user.Updated_At = new Date(now).toISOString();
        return {
          ok: false,
          status: 429,
          error: 'Too many invalid attempts. Recovery code revoked. Please request a new code.',
          remainingAttempts: 0,
        };
      }
      user.Updated_At = new Date(now).toISOString();
      return {
        ok: false,
        status: 401,
        error: `Invalid recovery code. ${remaining} attempt${remaining === 1 ? '' : 's'} remaining.`,
        remainingAttempts: remaining,
      };
    }

    return { ok: true };
  }

  function hashResetAuthToken(rawToken: string): string {
    return crypto.createHmac('sha256', SESSION_SECRET).update(`kms-reset-auth:${rawToken}`, 'utf8').digest('hex');
  }

  app.post('/api/customer/auth/forgot-password', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const rawIdentifier = cleanAuthInput(req.body?.identifier || req.body?.username || req.body?.mobile);
    if (!rawIdentifier) {
      res.status(400).json({ ok: false, error: 'Customer ID, Username, or 10-digit Mobile number is required.' });
      return;
    }

    const store = loadStore();
    const pgMeta = await readPgVerificationMetaSafe();
    const mergedMeta = mergeVerificationMetaMaps(store.CUSTOMER_VERIFICATION_META || {}, pgMeta);

    const user = store.USERS.find(
      (u) => u.Role === 'CUSTOMER' && matchesAuthIdentifier(u, rawIdentifier)
    );

    if (!user || !user.Active) {
      res.status(404).json({
        ok: false,
        error: 'No active customer account found matching that Customer ID, Username, or mobile number.',
      });
      return;
    }

    // Check unified verification status (meta takes precedence over legacy Phone_Verified flag)
    const meta = mergedMeta[user.User_ID];
    const isPhoneVerified = meta ? meta.status === 'VERIFIED' : Boolean(user.Phone_Verified);
    const hasEmail = Boolean(user.Email && /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(user.Email));
    const hasActiveRecoveryCode = Boolean(
      user.Password_Reset_Token_Hash &&
        user.Password_Reset_Expires &&
        user.Password_Reset_Expires > Date.now()
    );

    // Security rule: never reset passwords using an unverified mobile number alone.
    if (!isPhoneVerified && !hasEmail) {
      res.status(400).json({
        ok: false,
        requiresAssistedReset: true,
        hasActiveRecoveryCode,
        error:
          'Password cannot be reset using an unverified mobile number alone. Please contact KMS Auto Traders store support (Counter / Owner) to verify your account identity and obtain an assisted recovery code.',
      });
      return;
    }

    if (!isPhoneVerified && hasEmail) {
      res.status(503).json({
        ok: false,
        deliveryStatus: 'NOT_CONFIGURED',
        requiresAssistedReset: true,
        hasActiveRecoveryCode,
        error:
          'Automated email recovery delivery is not configured on this server. No code was sent, and any existing store-provided recovery code remains valid. Please contact KMS Auto Traders store support (Counter / Owner) for an assisted recovery code.',
      });
      return;
    }

    const mobile10 = normalizeIndianMobile(user.Phone);
    if (!mobile10) {
      res.status(400).json({
        ok: false,
        requiresAssistedReset: true,
        hasActiveRecoveryCode,
        error: 'No valid 10-digit mobile number is linked to this customer account. Please contact the store counter.',
      });
      return;
    }

    // Generate secure 6-digit recovery code and only store it AFTER the delivery provider confirms SENT.
    // This guarantees we never overwrite an active Owner-issued recovery code and never falsely report delivery.
    const recoveryCode = String(crypto.randomInt(100000, 1000000));
    const expiresMinutes = 15;
    const delivery = await dispatchCustomerOtpMessage({
      mobile10,
      otp: recoveryCode,
      expiresMinutes,
    });

    if (delivery.status !== 'SENT' || !delivery.providerMessageId) {
      const statusCode = delivery.status === 'FAILED' ? 502 : 503;
      res.status(statusCode).json({
        ok: false,
        deliveryStatus: delivery.status,
        requiresAssistedReset: true,
        hasActiveRecoveryCode,
        error:
          delivery.status === 'NOT_CONFIGURED'
            ? 'Automated SMS/WhatsApp OTP delivery is not configured on this server. No new code was sent, and any existing store-provided recovery code remains valid. Please obtain an assisted 6-digit recovery code from the KMS Auto Traders counter / Owner.'
            : 'Unable to deliver recovery code via the OTP provider right now. Any existing store-provided recovery code remains valid. Please try again shortly or request a store-assisted code.',
      });
      return;
    }

    const resetSalt = crypto.randomBytes(16).toString('hex');
    const expiresAt = Date.now() + expiresMinutes * 60 * 1000;
    const issuedBy: 'OTP_SMS' | 'OTP_WHATSAPP' = delivery.channel === 'SMS' ? 'OTP_SMS' : 'OTP_WHATSAPP';

    await withStoreTransaction((s) => {
      const match = s.USERS.find((u) => u.User_ID === user.User_ID && u.Role === 'CUSTOMER');
      if (match) {
        match.Password_Reset_Salt = resetSalt;
        match.Password_Reset_Token_Hash = hashPassword(recoveryCode, resetSalt);
        match.Password_Reset_Expires = expiresAt;
        match.Password_Reset_Attempts = 0;
        match.Password_Reset_Issued_By = issuedBy;
        match.Password_Reset_Verify_Token_Hash = undefined;
        match.Password_Reset_Verify_Expires = undefined;
        match.Updated_At = new Date().toISOString();
      }
      return null;
    });

    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'PASSWORD_RESET_CODE_SENT',
      severity: 'INFO',
      actorUserId: user.User_ID,
      actorUsername: user.Username,
      actorRole: 'CUSTOMER',
      ipAddress: req.ip || req.socket.remoteAddress || '',
      endpoint: '/api/customer/auth/forgot-password',
      outcome: 'SUCCESS',
      reasonCode: issuedBy,
      details: { customerCode: user.Customer_Code, channel: delivery.channel, expiresMinutes },
    });

    res.json({
      ok: true,
      requiresAssistedReset: false,
      deliveryStatus: 'SENT',
      method: issuedBy,
      expiresInMinutes: expiresMinutes,
      maskedContact: `+91 ******${mobile10.slice(-4)}`,
      message:
        delivery.channel === 'SMS'
          ? 'A 6-digit recovery code has been sent to your verified mobile number via SMS.'
          : 'A 6-digit recovery code has been sent to your verified mobile number via WhatsApp.',
    });
  });

  app.post('/api/customer/auth/verify-reset-code', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const rawIdentifier = cleanAuthInput(req.body?.identifier || req.body?.username || req.body?.mobile);
    const recoveryCode = String(req.body?.recoveryCode ?? '').replace(/\D/g, '').trim();

    if (!rawIdentifier) {
      res.status(400).json({ ok: false, error: 'Customer ID, Username, or 10-digit Mobile number is required.' });
      return;
    }
    if (!/^\d{6}$/.test(recoveryCode)) {
      res.status(400).json({ ok: false, error: 'A valid 6-digit recovery code is required.' });
      return;
    }

    // Return failure payloads instead of throwing so withStoreTransaction ALWAYS commits incremented attempts / revocations.
    const txResult = await withStoreTransaction(
      (
        store
      ):
        | { ok: true; userId: string; username: string; customerCode?: string; resetAuthToken: string }
        | { ok: false; status: number; error: string; remainingAttempts?: number } => {
        const user = store.USERS.find(
          (u) => u.Role === 'CUSTOMER' && matchesAuthIdentifier(u, rawIdentifier)
        );
        if (!user || !user.Active) {
          return { ok: false, status: 404, error: 'Customer account not found or deactivated.' };
        }
        const check = evaluateCustomerRecoveryCode(user, recoveryCode);
        if (!check.ok) {
          return check;
        }
        // Single-use verification: consume the 6-digit code and mint a 10-minute reset authorization token.
        const resetAuthToken = crypto.randomBytes(24).toString('base64url');
        user.Password_Reset_Token_Hash = undefined;
        user.Password_Reset_Salt = undefined;
        user.Password_Reset_Expires = undefined;
        user.Password_Reset_Attempts = 0;
        user.Password_Reset_Verify_Token_Hash = hashResetAuthToken(resetAuthToken);
        user.Password_Reset_Verify_Expires = Date.now() + 10 * 60 * 1000;
        user.Updated_At = new Date().toISOString();
        return {
          ok: true,
          userId: user.User_ID,
          username: user.Username,
          customerCode: user.Customer_Code,
          resetAuthToken,
        };
      }
    );

    if (!txResult.ok) {
      res.status(txResult.status).json({
        ok: false,
        error: txResult.error,
        ...(typeof txResult.remainingAttempts === 'number'
          ? { remainingAttempts: txResult.remainingAttempts }
          : {}),
      });
      return;
    }

    res.json({
      ok: true,
      resetAuthToken: txResult.resetAuthToken,
      expiresInMinutes: 10,
      message: 'Recovery code verified. Please set your new password.',
    });
  });

  app.post('/api/customer/auth/reset-password', otpRateLimiter, async (req, res) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin request blocked.' });
      return;
    }
    const rawIdentifier = cleanAuthInput(req.body?.identifier || req.body?.username || req.body?.mobile);
    const resetAuthToken = String(req.body?.resetAuthToken ?? '').trim();
    const recoveryCode = String(req.body?.recoveryCode ?? '').replace(/\D/g, '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmNewPassword =
      req.body?.confirmNewPassword !== undefined ? String(req.body.confirmNewPassword) : newPassword;

    if (!rawIdentifier) {
      res.status(400).json({ ok: false, error: 'Customer ID, Username, or 10-digit Mobile number is required.' });
      return;
    }
    if (!resetAuthToken && !/^\d{6}$/.test(recoveryCode)) {
      res.status(400).json({ ok: false, error: 'A verified recovery session or valid 6-digit recovery code is required.' });
      return;
    }
    if (newPassword.length < 6) {
      res.status(400).json({ ok: false, error: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmNewPassword) {
      res.status(400).json({ ok: false, error: 'New password and Confirm Password do not match.' });
      return;
    }

    // Return failure payloads instead of throwing so attempt increments and revocations persist to disk.
    const txResult = await withStoreTransaction(
      (
        store
      ):
        | { ok: true; user: UserRecord }
        | { ok: false; status: number; error: string; remainingAttempts?: number } => {
        const user = store.USERS.find(
          (u) => u.Role === 'CUSTOMER' && matchesAuthIdentifier(u, rawIdentifier)
        );
        if (!user || !user.Active) {
          return { ok: false, status: 404, error: 'Customer account not found or deactivated.' };
        }

        if (resetAuthToken) {
          const now = Date.now();
          if (
            !user.Password_Reset_Verify_Token_Hash ||
            !user.Password_Reset_Verify_Expires ||
            user.Password_Reset_Verify_Expires < now
          ) {
            user.Password_Reset_Verify_Token_Hash = undefined;
            user.Password_Reset_Verify_Expires = undefined;
            user.Updated_At = new Date(now).toISOString();
            return {
              ok: false,
              status: 400,
              error: 'Verification session has expired. Please verify your recovery code again.',
            };
          }
          const presentedDigest = hashResetAuthToken(resetAuthToken);
          if (!timingSafeSecretMatch(user.Password_Reset_Verify_Token_Hash, presentedDigest)) {
            return {
              ok: false,
              status: 401,
              error: 'Invalid verification session. Please verify your recovery code again.',
            };
          }
        } else {
          const check = evaluateCustomerRecoveryCode(user, recoveryCode);
          if (!check.ok) {
            return check;
          }
        }

        const nowIso = new Date().toISOString();
        const newSalt = crypto.randomBytes(16).toString('hex');
        user.Salt = newSalt;
        user.Password_Hash = hashPassword(newPassword, newSalt);
        user.Password_Reset_Token_Hash = undefined;
        user.Password_Reset_Salt = undefined;
        user.Password_Reset_Expires = undefined;
        user.Password_Reset_Attempts = 0;
        user.Password_Reset_Issued_By = undefined;
        user.Password_Reset_Verify_Token_Hash = undefined;
        user.Password_Reset_Verify_Expires = undefined;
        user.Password_Changed_At = nowIso;
        user.Session_Version = Number(user.Session_Version || 1) + 1;
        user.Updated_At = nowIso;

        return { ok: true, user: { ...user } };
      }
    );

    if (!txResult.ok) {
      res.status(txResult.status).json({
        ok: false,
        error: txResult.error,
        ...(typeof txResult.remainingAttempts === 'number'
          ? { remainingAttempts: txResult.remainingAttempts }
          : {}),
      });
      return;
    }

    // Revoke any current request token belonging to this customer and clear session cookie.
    const priorAuth = extractRequestAuth(req);
    if (priorAuth.token) {
      const priorPayload = verifyToken(priorAuth.token);
      if (priorPayload?.userId === txResult.user.User_ID) {
        revokeToken(priorAuth.token, priorPayload.exp);
        clearSessionCookie(req, res);
      }
    }

    void mirrorCustomerUserToPostgres(txResult.user);
    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'PASSWORD_RESET_SUCCESS',
      severity: 'INFO',
      actorUserId: txResult.user.User_ID,
      actorUsername: txResult.user.Username,
      actorRole: 'CUSTOMER',
      ipAddress: req.ip || req.socket.remoteAddress || '',
      endpoint: '/api/customer/auth/reset-password',
      outcome: 'SUCCESS',
      reasonCode: 'PASSWORD_UPDATED_SESSIONS_INVALIDATED',
      details: {
        customerCode: txResult.user.Customer_Code,
        sessionVersion: txResult.user.Session_Version,
      },
    });

    res.json({
      ok: true,
      sessionsInvalidated: true,
      message:
        'Password has been reset successfully. All previous sessions have been signed out. Please sign in with your new password.',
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
      if (!isFinalizedSale(s) || s.Buyer_Type !== 'CUSTOMER') continue;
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

  /* ---------- CUSTOMER & VERSIONING ROUTES (POSTGRES SINGLE SOURCE OF TRUTH — NO MECHANIC OR PURCHASE PRICES!) ---------- */

  let publicSheetCatalogCache: { urlKey: string; fetchedAt: number; products: ProductRecord[] } | null = null;
  let mechanicSheetCatalogCache: { urlKey: string; fetchedAt: number; products: ProductRecord[] } | null = null;
  const ORDER_CATALOG_CACHE_TTL_MS = 15 * 60 * 1000;

  function preserveNewerApprovedPrices(incoming: ProductRecord[], store: StoreData): ProductRecord[] {
    const currentVersion = Math.max(1, Number(store.PRICING_VERSION || 1));
    const existingById = new Map<string, ProductRecord>();
    for (const p of store.PRODUCTS || []) {
      existingById.set(p.Product_ID, p);
    }
    const unsyncedBatchPids = new Set<string>();
    for (const b of store.PRICE_UPDATE_BATCHES || []) {
      if (b.sheetsSyncStatus === 'FAILED' || b.sheetsSyncStatus === 'PARTIAL' || b.sheetsSyncStatus === 'PENDING') {
        for (const rec of b.backupRecords || []) {
          if (!b.failedProductIds || b.failedProductIds.length === 0 || b.failedProductIds.includes(rec.productId)) {
            unsyncedBatchPids.add(rec.productId);
          }
        }
      }
    }

    return incoming.map((row) => {
      const existing = existingById.get(row.Product_ID);
      if (!existing) return row;
      const existingVer = Number(existing.Pricing_Version || 1);
      const hasNewerApprovedPrice =
        unsyncedBatchPids.has(row.Product_ID) || existingVer > 1 || currentVersion > 1;
      if (!hasNewerApprovedPrice) return row;
      return {
        ...row,
        Retail_Price: existing.Retail_Price > 0 ? existing.Retail_Price : row.Retail_Price,
        Mechanic_Price: existing.Mechanic_Price > 0 ? existing.Mechanic_Price : row.Mechanic_Price,
        MRP: existing.MRP > 0 ? existing.MRP : row.MRP,
        Pricing_Version: existing.Pricing_Version ?? currentVersion,
        Last_Price_Updated_At: existing.Last_Price_Updated_At ?? store.LAST_PRICE_UPDATED_AT,
      };
    });
  }

  app.get('/api/pricing/version', (_req, res) => {
    const store = loadStore();
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      pricingVersion: Math.max(1, Number(store.PRICING_VERSION || 1)),
      lastPriceUpdatedAt: store.LAST_PRICE_UPDATED_AT || new Date().toISOString(),
    });
  });

  const PUBLIC_HOME_GROUP_ORDER: ReadonlyArray<PublicHomeGroupKey> = [
    'amaron_batteries',
    'engine_oils',
    'two_wheeler_tyres',
  ];

  const classifyPublicHomeGroup = (categoryRaw: string): PublicHomeGroupKey | null => {
    const cat = String(categoryRaw || '').trim();
    if (/\bbatter(y|ies)\b/i.test(cat)) return 'amaron_batteries';
    if (/\bt(y|i)res?\b/i.test(cat)) return 'two_wheeler_tyres';
    if (
      /\b(engine\s*oils?|motor\s*oils?)\b/i.test(cat) &&
      !/\b(filter|seal|gasket|pump|cleaner|shiner|paint|fluid|spray|brush|cable)\b/i.test(cat)
    ) {
      return 'engine_oils';
    }
    return null;
  };

  const normalizePublicHomeVisibility = (
    raw: Partial<PublicHomeVisibilityConfig> | undefined
  ): PublicHomeVisibilityConfig => {
    const allowedGroups = new Set<string>(PUBLIC_HOME_GROUP_ORDER);
    const hiddenGroups = Array.isArray(raw?.hiddenGroups)
      ? Array.from(
          new Set(
            raw.hiddenGroups
              .map((g) => String(g || '').trim())
              .filter((g): g is PublicHomeGroupKey => allowedGroups.has(g))
          )
        )
      : [];
    const hiddenCategories = Array.isArray(raw?.hiddenCategories)
      ? Array.from(
          new Set(
            raw.hiddenCategories
              .map((c) => String(c || '').trim())
              .filter(Boolean)
              .slice(0, 200)
          )
        )
      : [];
    const hiddenBrands = Array.isArray(raw?.hiddenBrands)
      ? Array.from(
          new Set(
            raw.hiddenBrands
              .map((b) => String(b || '').trim())
              .filter(Boolean)
              .slice(0, 200)
          )
        )
      : [];
    const rawMax = Number(raw?.maxItemsPerGroup ?? 12);
    const maxItemsPerGroup = Number.isFinite(rawMax) ? Math.min(48, Math.max(1, Math.floor(rawMax))) : 12;
    return {
      enabled: raw?.enabled !== false,
      hiddenGroups,
      hiddenCategories,
      hiddenBrands,
      maxItemsPerGroup,
    };
  };

  interface PublicAvailabilityRow {
    productName: string;
    brand: string;
    category: string;
    displayGroup: PublicHomeGroupKey;
    availabilityStatus: string;
    imageUrl: string;
  }

  const toPublicAvailabilityOnlyRow = (p: ProductRecord): PublicAvailabilityRow | null => {
    const cleanCategory = String(p.Category || 'General').trim() || 'General';
    const displayGroup = classifyPublicHomeGroup(cleanCategory);
    if (!displayGroup) return null;
    const cleanBrand = String(p.Brand || '').trim();
    return {
      // Strictly non-pricing public fields ONLY — never expose MRP, Retail, Mechanic, Purchase, SKU, Product_ID, or stock qty
      productName: String(p.Product_Name || '').trim(),
      brand: cleanBrand,
      category: cleanCategory,
      displayGroup,
      availabilityStatus: computeAvailability(
        Number(p.Current_Stock ?? 0),
        Number(p.Minimum_Stock ?? 0),
        p.Status
      ),
      imageUrl: sanitizeImageUrl(p.Image_URL),
    };
  };

  // Dedicated unauthenticated Home Page availability endpoint — NEVER exposes prices, quantities, SKUs, IDs, or private inventory fields
  app.get('/api/public/home-availability', (req, res) => {
    const store = loadStore();
    const visibility = normalizePublicHomeVisibility(store.SETTINGS.publicHomeVisibility);
    res.setHeader('Cache-Control', 'no-store');

    if (!visibility.enabled) {
      res.json({
        ok: true,
        enabled: false,
        groups: [],
        products: [],
        availableCategories: [],
        availableBrands: [],
      });
      return;
    }

    const q = String(req.query.q || '').trim().toLowerCase();
    const groupFilter = String(req.query.group || 'all').trim().toLowerCase();
    const hiddenGroupSet = new Set(visibility.hiddenGroups);
    const hiddenCategorySet = new Set(visibility.hiddenCategories.map((c) => c.toLowerCase()));
    const hiddenBrandSet = new Set(visibility.hiddenBrands.map((b) => b.toLowerCase()));

    const activeProducts = (Array.isArray(store.PRODUCTS) ? store.PRODUCTS : []).filter(
      (p) => String(p.Status || '').toUpperCase() === 'ACTIVE'
    );

    const visibleBase = activeProducts
      .map(toPublicAvailabilityOnlyRow)
      .filter((item): item is PublicAvailabilityRow => {
        if (!item) return false;
        if (hiddenGroupSet.has(item.displayGroup)) return false;
        if (hiddenCategorySet.has(item.category.toLowerCase())) return false;
        if (item.brand && hiddenBrandSet.has(item.brand.toLowerCase())) return false;
        return true;
      });

    const groupStatsMap = new Map<
      PublicHomeGroupKey,
      {
        key: PublicHomeGroupKey;
        productCount: number;
        inStockCount: number;
        lowStockCount: number;
        outOfStockCount: number;
        brandsSet: Set<string>;
        categoriesSet: Set<string>;
      }
    >();

    for (const key of PUBLIC_HOME_GROUP_ORDER) {
      if (hiddenGroupSet.has(key)) continue;
      groupStatsMap.set(key, {
        key,
        productCount: 0,
        inStockCount: 0,
        lowStockCount: 0,
        outOfStockCount: 0,
        brandsSet: new Set<string>(),
        categoriesSet: new Set<string>(),
      });
    }

    for (const item of visibleBase) {
      const bucket = groupStatsMap.get(item.displayGroup);
      if (!bucket) continue;
      bucket.productCount += 1;
      if (item.availabilityStatus === 'In Stock') bucket.inStockCount += 1;
      else if (item.availabilityStatus === 'Low Stock') bucket.lowStockCount += 1;
      else bucket.outOfStockCount += 1;
      if (item.brand) bucket.brandsSet.add(item.brand);
      bucket.categoriesSet.add(item.category);
    }

    const groups = Array.from(groupStatsMap.values()).map((g) => ({
      key: g.key,
      productCount: g.productCount,
      inStockCount: g.inStockCount,
      lowStockCount: g.lowStockCount,
      outOfStockCount: g.outOfStockCount,
      brands: Array.from(g.brandsSet).sort((a, b) => a.localeCompare(b)),
      categories: Array.from(g.categoriesSet).sort((a, b) => a.localeCompare(b)),
    }));

    const queryMatched = visibleBase.filter((item) => {
      if (groupFilter && groupFilter !== 'all' && item.displayGroup !== groupFilter) return false;
      if (!q) return true;
      return (
        item.productName.toLowerCase().includes(q) ||
        item.brand.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });

    // Cap items per group so public Home Page stays fast and clean while keeping Stock-Available items first
    const availabilityRank = (status: string) =>
      status === 'In Stock' ? 0 : status === 'Low Stock' ? 1 : 2;
    const perGroupCount = new Map<PublicHomeGroupKey, number>();
    const products = [...queryMatched]
      .sort((a, b) => {
        const ra = availabilityRank(a.availabilityStatus);
        const rb = availabilityRank(b.availabilityStatus);
        if (ra !== rb) return ra - rb;
        return a.productName.localeCompare(b.productName);
      })
      .filter((item) => {
        if (groupFilter && groupFilter !== 'all') {
          return (perGroupCount.get(item.displayGroup) || 0) < visibility.maxItemsPerGroup * 2 &&
            (perGroupCount.set(item.displayGroup, (perGroupCount.get(item.displayGroup) || 0) + 1), true);
        }
        const used = perGroupCount.get(item.displayGroup) || 0;
        if (used >= visibility.maxItemsPerGroup) return false;
        perGroupCount.set(item.displayGroup, used + 1);
        return true;
      });

    const availableCategories = Array.from(new Set(visibleBase.map((p) => p.category))).sort((a, b) =>
      a.localeCompare(b)
    );
    const availableBrands = Array.from(
      new Set(visibleBase.map((p) => p.brand).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));

    res.json({
      ok: true,
      enabled: true,
      groups,
      products,
      availableCategories,
      availableBrands,
    });
  });

  // Owner-only Public Home Page visibility controls (categories, brands, and display groups)
  app.get('/api/owner/public-visibility', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const visibility = normalizePublicHomeVisibility(store.SETTINGS.publicHomeVisibility);
    const activeProducts = (Array.isArray(store.PRODUCTS) ? store.PRODUCTS : []).filter(
      (p) => p.Status !== 'INACTIVE'
    );

    const catCounts = new Map<string, number>();
    const brandCounts = new Map<string, number>();
    const groupCounts = new Map<PublicHomeGroupKey, number>();
    for (const k of PUBLIC_HOME_GROUP_ORDER) groupCounts.set(k, 0);

    for (const p of activeProducts) {
      const cat = String(p.Category || 'General').trim() || 'General';
      const g = classifyPublicHomeGroup(cat);
      if (!g) continue;
      catCounts.set(cat, (catCounts.get(cat) || 0) + 1);
      const brand = String(p.Brand || '').trim();
      if (brand) brandCounts.set(brand, (brandCounts.get(brand) || 0) + 1);
      groupCounts.set(g, (groupCounts.get(g) || 0) + 1);
    }

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      config: visibility,
      groups: PUBLIC_HOME_GROUP_ORDER.map((key) => ({
        key,
        productCount: groupCounts.get(key) || 0,
      })),
      categories: Array.from(catCounts.entries())
        .map(([name, productCount]) => ({ name, productCount }))
        .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name)),
      brands: Array.from(brandCounts.entries())
        .map(([name, productCount]) => ({ name, productCount }))
        .sort((a, b) => b.productCount - a.productCount || a.name.localeCompare(b.name)),
    });
  });

  app.put('/api/owner/public-visibility', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const normalized = normalizePublicHomeVisibility({
      enabled: req.body?.enabled,
      hiddenGroups: req.body?.hiddenGroups,
      hiddenCategories: req.body?.hiddenCategories,
      hiddenBrands: req.body?.hiddenBrands,
      maxItemsPerGroup: req.body?.maxItemsPerGroup,
    });

    const latestStore = loadStore();
    const nextSettings: SettingsMap = {
      ...latestStore.SETTINGS,
      publicHomeVisibility: normalized,
      updatedAt: new Date().toISOString(),
      settingsVersion: Math.max(0, Number(latestStore.SETTINGS?.settingsVersion || 0)) + 1,
    };
    const nextStore: StoreData = {
      ...latestStore,
      SETTINGS: nextSettings,
    };
    saveStore(nextStore);
    void upsertSettingsToPostgres({
      publicHomeVisibility: JSON.stringify(normalized),
    });

    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'OWNER_PUBLIC_VISIBILITY_UPDATE',
      severity: 'INFO',
      actorUserId: req.user?.userId || '',
      actorUsername: req.user?.username || '',
      actorRole: req.user?.role || 'OWNER',
      endpoint: '/api/owner/public-visibility',
      outcome: 'SUCCESS',
      details: { ...normalized },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, config: normalized });
  });

  const getTodayIstDateString = (): string => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  };

  const isValidOfferIsoDate = (raw: string): boolean => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return false;
    const parsed = new Date(`${raw}T00:00:00.000Z`);
    return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === raw;
  };

  const createDefaultHomeOfferSlot = (slot: 1 | 2): HomeOfferSlotItem => ({
    slot,
    productId: '',
    active: true,
    offerTitle: '',
    offerDescription: '',
    offerBadge: 'Special Offer',
    offerPrice: null,
    discountText: '',
    startDate: '',
    expiryDate: '',
  });

  const normalizeOfferPriceInput = (raw: unknown): { ok: true; value: number | null } | { ok: false; error: string } => {
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      return { ok: true, value: null };
    }
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      return { ok: false, error: 'Offer price must be greater than ₹0, or left blank to hide price.' };
    }
    return { ok: true, value: Math.round(parsed * 100) / 100 };
  };

  const ALLOWED_OFFER_PUBLISH_STATUSES = new Set<HomeOffersPublishStatus>([
    'DRAFT',
    'UNPUBLISHED',
    'PUBLISHED',
    'EXPIRED',
  ]);

  const normalizeHomeOffersConfig = (raw: unknown): HomeOffersConfig => {
    const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
    const rawOffers = Array.isArray(obj.offers) ? obj.offers : [];

    const normalizeSlot = (slot: 1 | 2): HomeOfferSlotItem => {
      const candidate =
        rawOffers.find(
          (item) => item && typeof item === 'object' && Number((item as Record<string, unknown>).slot) === slot
        ) ?? rawOffers[slot - 1];
      if (!candidate || typeof candidate !== 'object') {
        return createDefaultHomeOfferSlot(slot);
      }
      const c = candidate as Record<string, unknown>;
      const priceRes = normalizeOfferPriceInput(c.offerPrice);
      const rawStart = String(c.startDate ?? '').trim();
      const rawExpiry = String(c.expiryDate ?? '').trim();
      return {
        slot,
        productId: String(c.productId ?? '').trim(),
        active: c.active !== false,
        offerTitle: String(c.offerTitle ?? '').trim().slice(0, 120),
        offerDescription: String(c.offerDescription ?? '').trim().slice(0, 360),
        offerBadge: String(c.offerBadge ?? 'Special Offer').trim().slice(0, 48),
        offerPrice: priceRes.ok ? priceRes.value : null,
        discountText: String(c.discountText ?? '').trim().slice(0, 40),
        startDate: rawStart && isValidOfferIsoDate(rawStart) ? rawStart : '',
        expiryDate: rawExpiry && isValidOfferIsoDate(rawExpiry) ? rawExpiry : '',
      };
    };

    const slots: [HomeOfferSlotItem, HomeOfferSlotItem] = [normalizeSlot(1), normalizeSlot(2)];
    const enabled = obj.enabled === true;
    const rawStatus = String(obj.publishStatus ?? '').trim().toUpperCase() as HomeOffersPublishStatus;
    let publishStatus: HomeOffersPublishStatus;
    if (ALLOWED_OFFER_PUBLISH_STATUSES.has(rawStatus)) {
      publishStatus = !enabled && rawStatus === 'PUBLISHED' ? 'UNPUBLISHED' : rawStatus;
    } else if (enabled) {
      publishStatus = 'PUBLISHED';
    } else if (slots[0].productId && slots[1].productId) {
      publishStatus = 'UNPUBLISHED';
    } else {
      publishStatus = 'DRAFT';
    }

    return {
      enabled,
      publishStatus,
      offers: slots,
      ...(typeof obj.publishedAt === 'string' ? { publishedAt: obj.publishedAt } : {}),
      ...(typeof obj.publishedBy === 'string' ? { publishedBy: obj.publishedBy } : {}),
      ...(typeof obj.unpublishedAt === 'string' ? { unpublishedAt: obj.unpublishedAt } : {}),
      ...(typeof obj.unpublishedBy === 'string' ? { unpublishedBy: obj.unpublishedBy } : {}),
      ...(typeof obj.updatedAt === 'string' ? { updatedAt: obj.updatedAt } : {}),
      ...(typeof obj.updatedBy === 'string' ? { updatedBy: obj.updatedBy } : {}),
    };
  };

  const resolveEffectiveHomeOffersStatus = (
    config: HomeOffersConfig,
    activeProductsById: Map<string, ProductRecord>,
    todayIst: string
  ): HomeOffersPublishStatus => {
    const stored = config.publishStatus || (config.enabled ? 'PUBLISHED' : 'DRAFT');
    if (stored === 'DRAFT') return 'DRAFT';
    if (!config.enabled || stored === 'UNPUBLISHED') return 'UNPUBLISHED';
    if (stored === 'EXPIRED') return 'EXPIRED';

    let liveCount = 0;
    let expiredCount = 0;
    for (const s of config.offers) {
      if (!s.productId || !activeProductsById.has(s.productId)) continue;
      if (s.expiryDate && todayIst > s.expiryDate) {
        expiredCount++;
        continue;
      }
      if (s.active && (!s.startDate || todayIst >= s.startDate)) {
        liveCount++;
      }
    }
    if (liveCount > 0) return 'PUBLISHED';
    if (expiredCount > 0) return 'EXPIRED';
    return 'UNPUBLISHED';
  };

  const validateHomeOfferSlotsPayload = (
    rawOffersInput: unknown,
    activeProductsById: Map<string, ProductRecord>,
    opts: { requireTwoProducts: boolean; requireBothActiveAndInDate: boolean; todayIst: string }
  ): { ok: true; slots: [HomeOfferSlotItem, HomeOfferSlotItem] } | { ok: false; error: string } => {
    const rawOffers = Array.isArray(rawOffersInput) ? rawOffersInput : [];
    const validatedSlots: HomeOfferSlotItem[] = [];

    for (const slotNum of [1, 2] as const) {
      const candidate =
        rawOffers.find(
          (item: unknown) =>
            item && typeof item === 'object' && Number((item as Record<string, unknown>).slot) === slotNum
        ) ?? rawOffers[slotNum - 1];
      const c = candidate && typeof candidate === 'object' ? (candidate as Record<string, unknown>) : {};

      const productId = String(c.productId ?? '').trim();
      const active = c.active !== false;
      const offerTitle = String(c.offerTitle ?? '').trim().slice(0, 120);
      const offerDescription = String(c.offerDescription ?? '').trim().slice(0, 360);
      const offerBadge = String(c.offerBadge ?? 'Special Offer').trim().slice(0, 48);
      const discountText = String(c.discountText ?? '').trim().slice(0, 40);
      const startDate = String(c.startDate ?? '').trim();
      const expiryDate = String(c.expiryDate ?? '').trim();

      if (startDate && !isValidOfferIsoDate(startDate)) {
        return { ok: false, error: `Offer Slot ${slotNum}: invalid start date format (use YYYY-MM-DD).` };
      }
      if (expiryDate && !isValidOfferIsoDate(expiryDate)) {
        return { ok: false, error: `Offer Slot ${slotNum}: invalid expiry date format (use YYYY-MM-DD).` };
      }
      if (startDate && expiryDate && startDate > expiryDate) {
        return { ok: false, error: `Offer Slot ${slotNum}: expiry date cannot be earlier than start date.` };
      }

      const priceRes = normalizeOfferPriceInput(c.offerPrice);
      if (!priceRes.ok) {
        return { ok: false, error: `Offer Slot ${slotNum}: ${priceRes.error}` };
      }

      if (productId && !activeProductsById.has(productId)) {
        return {
          ok: false,
          error: `Offer Slot ${slotNum}: selected product must exist and be ACTIVE in inventory.`,
        };
      }

      validatedSlots.push({
        slot: slotNum,
        productId,
        active,
        offerTitle,
        offerDescription,
        offerBadge: offerBadge || 'Special Offer',
        offerPrice: priceRes.value,
        discountText,
        startDate,
        expiryDate,
      });
    }

    const [slot1, slot2] = validatedSlots;
    if (slot1.productId && slot2.productId && slot1.productId === slot2.productId) {
      return {
        ok: false,
        error: 'Please select 2 different inventory products for Offer Slot 1 and Offer Slot 2.',
      };
    }

    if (opts.requireTwoProducts && (!slot1.productId || !slot2.productId)) {
      return {
        ok: false,
        error: 'Please select exactly 2 active inventory products before publishing Home Page Offers.',
      };
    }

    if (opts.requireBothActiveAndInDate) {
      for (const s of [slot1, slot2]) {
        if (!s.active) {
          return {
            ok: false,
            error: `Offer Slot ${s.slot}: both offers must be marked Active before publishing.`,
          };
        }
        if (s.startDate && opts.todayIst < s.startDate) {
          return {
            ok: false,
            error: `Offer Slot ${s.slot}: start date (${s.startDate}) is in the future. Update dates or wait until the start date before publishing.`,
          };
        }
        if (s.expiryDate && opts.todayIst > s.expiryDate) {
          return {
            ok: false,
            error: `Offer Slot ${s.slot}: expiry date (${s.expiryDate}) has already expired. Update the expiry date before publishing.`,
          };
        }
      }
    }

    return { ok: true, slots: [slot1, slot2] };
  };

  const loadEffectiveHomeOffersConfig = async (store: StoreData): Promise<HomeOffersConfig> => {
    if (store.SETTINGS.homeOffers) {
      return normalizeHomeOffersConfig(store.SETTINGS.homeOffers);
    }
    const pgRaw = await readHomeOffersSettingFromPostgres();
    if (pgRaw) {
      try {
        return normalizeHomeOffersConfig(JSON.parse(pgRaw));
      } catch {
        // Ignore malformed fallback
      }
    }
    return normalizeHomeOffersConfig(undefined);
  };

  const persistHomeOffersConfig = async (
    latestStore: StoreData,
    normalized: HomeOffersConfig
  ): Promise<void> => {
    await saveHomeOffersSettingToPostgres(JSON.stringify(normalized));
    const nextSettings: SettingsMap = {
      ...latestStore.SETTINGS,
      homeOffers: normalized,
      updatedAt: new Date().toISOString(),
      settingsVersion: Math.max(0, Number(latestStore.SETTINGS?.settingsVersion || 0)) + 1,
    };
    const nextStore: StoreData = {
      ...latestStore,
      SETTINGS: nextSettings,
    };
    saveStore(nextStore);
  };

  const DEFAULT_PUBLIC_HERO_IMAGE_URL = '/src/assets/images/regenerated_image_1798424465542.png';

  async function resolvePublicHeroImage(store: StoreData): Promise<{ imageUrl: string; isCustom: boolean }> {
    let candidate = String(store.SETTINGS?.homeHeroImageUrl || '').trim();
    if (!candidate) {
      const pgUrl = await readSettingFromPostgres('homeHeroImageUrl');
      if (pgUrl) candidate = String(pgUrl).trim();
    }
    if (candidate && candidate.startsWith('/uploads/')) {
      const fname = candidate.slice('/uploads/'.length);
      const fullPath = path.resolve(UPLOADS_DIR, fname);
      if (fullPath.startsWith(UPLOADS_DIR + path.sep) && fs.existsSync(fullPath)) {
        return { imageUrl: candidate, isCustom: true };
      }
    }
    return { imageUrl: DEFAULT_PUBLIC_HERO_IMAGE_URL, isCustom: false };
  }

  app.get('/api/public/hero-image', async (_req, res) => {
    const store = loadStore();
    const resolved = await resolvePublicHeroImage(store);
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, ...resolved });
  });

  app.post('/api/owner/hero-image', requireAuth(['OWNER', 'ADMIN']), async (req, res) => {
    const rawDataUrl = String(req.body?.dataUrl || '').trim();
    const validated = validateProductImageDataUrl(rawDataUrl, 8 * 1024 * 1024);
    if (!validated.ok) {
      res.status(400).json({ ok: false, error: validated.error });
      return;
    }
    if (!fs.existsSync(UPLOADS_DIR)) {
      fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    }
    for (const existingName of fs.readdirSync(UPLOADS_DIR)) {
      if (existingName.startsWith('home-hero-')) {
        try {
          fs.unlinkSync(path.resolve(UPLOADS_DIR, existingName));
        } catch {
          // Ignore old cleanup errors
        }
      }
    }
    const fileName = `home-hero-${Date.now()}.${validated.ext}`;
    const targetPath = path.resolve(UPLOADS_DIR, fileName);
    if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid upload destination.' });
      return;
    }
    fs.writeFileSync(targetPath, validated.buffer);
    const imageUrl = `/uploads/${fileName}`;
    const updatedAt = new Date().toISOString();

    await withStoreTransaction((store) => {
      store.SETTINGS = {
        ...store.SETTINGS,
        homeHeroImageUrl: imageUrl,
        updatedAt,
        settingsVersion: Math.max(0, Number(store.SETTINGS.settingsVersion || 0)) + 1,
      };
      return null;
    });
    void upsertSettingsToPostgres({ homeHeroImageUrl: imageUrl });

    res.json({ ok: true, imageUrl, isCustom: true });
  });

  app.delete('/api/owner/hero-image', requireAuth(['OWNER', 'ADMIN']), async (_req, res) => {
    if (fs.existsSync(UPLOADS_DIR)) {
      for (const existingName of fs.readdirSync(UPLOADS_DIR)) {
        if (existingName.startsWith('home-hero-')) {
          try {
            fs.unlinkSync(path.resolve(UPLOADS_DIR, existingName));
          } catch {
            // Ignore cleanup errors
          }
        }
      }
    }
    const updatedAt = new Date().toISOString();
    await withStoreTransaction((store) => {
      store.SETTINGS = {
        ...store.SETTINGS,
        homeHeroImageUrl: '',
        updatedAt,
        settingsVersion: Math.max(0, Number(store.SETTINGS.settingsVersion || 0)) + 1,
      };
      return null;
    });
    void upsertSettingsToPostgres({ homeHeroImageUrl: '' });

    res.json({ ok: true, imageUrl: DEFAULT_PUBLIC_HERO_IMAGE_URL, isCustom: false });
  });

  // Dedicated unauthenticated Public Special Offers endpoint — displays ONLY Owner-published, active & valid offers (max 2).
  // NEVER exposes MRP, Retail_Price, Mechanic_Price, Purchase_Price, SKU, Product_ID, or stock quantities.
  app.get('/api/public/home-offers', async (_req, res) => {
    const store = loadStore();
    const config = await loadEffectiveHomeOffersConfig(store);
    const todayIst = getTodayIstDateString();
    res.setHeader('Cache-Control', 'no-store');

    if (!config.enabled || config.publishStatus !== 'PUBLISHED') {
      res.json({ ok: true, offers: [] });
      return;
    }

    const activeProductsById = new Map<string, ProductRecord>();
    for (const product of Array.isArray(store.PRODUCTS) ? store.PRODUCTS : []) {
      if (String(product.Status || '').toUpperCase() === 'INACTIVE') continue;
      if (product.Product_ID) activeProductsById.set(String(product.Product_ID), product);
    }

    const seenProductIds = new Set<string>();
    const publicOffers = [];
    for (const slotItem of config.offers) {
      if (!slotItem.active || !slotItem.productId) continue;
      if (seenProductIds.has(slotItem.productId)) continue;
      if (slotItem.startDate && todayIst < slotItem.startDate) continue;
      if (slotItem.expiryDate && todayIst > slotItem.expiryDate) continue;
      const product = activeProductsById.get(slotItem.productId);
      if (!product) continue;

      seenProductIds.add(slotItem.productId);
      const configuredOfferPrice =
        slotItem.offerPrice !== null && slotItem.offerPrice > 0 ? slotItem.offerPrice : null;
      const productMrp = Number(product.MRP || 0);
      publicOffers.push({
        slot: slotItem.slot,
        productName: String(product.Product_Name || '').trim(),
        brand: String(product.Brand || '').trim(),
        category: String(product.Category || 'General').trim() || 'General',
        imageUrl: sanitizeImageUrl(product.Image_URL),
        offerTitle: slotItem.offerTitle,
        offerDescription: slotItem.offerDescription,
        offerBadge: slotItem.offerBadge || 'Special Offer',
        offerPrice: configuredOfferPrice,
        originalMrp: configuredOfferPrice !== null && productMrp > 0 ? productMrp : null,
        discountText: slotItem.discountText,
        startDate: slotItem.startDate,
        expiryDate: slotItem.expiryDate,
      });
      if (publicOffers.length >= 2) break;
    }

    res.json({ ok: true, offers: publicOffers });
  });

  // Owner-only Offer Management endpoints (Admin, Staff, Mechanic, Customer, and Public are blocked)
  app.get('/api/owner/home-offers', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const config = await loadEffectiveHomeOffersConfig(store);
    const todayIst = getTodayIstDateString();
    const activeProductsById = new Map<string, ProductRecord>();
    const activeProducts = (Array.isArray(store.PRODUCTS) ? store.PRODUCTS : [])
      .filter((p) => String(p.Status || '').toUpperCase() !== 'INACTIVE')
      .map((p) => {
        if (p.Product_ID) activeProductsById.set(String(p.Product_ID), p);
        return {
          Product_ID: String(p.Product_ID || ''),
          Product_Name: String(p.Product_Name || ''),
          SKU: String(p.SKU || ''),
          Category: String(p.Category || 'General') || 'General',
          Brand: String(p.Brand || ''),
          MRP: Number(p.MRP || 0),
          Retail_Price: Number(p.Retail_Price || 0),
          Current_Stock: Number(p.Current_Stock || 0),
          Status: (String(p.Status || '').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE') as
            | 'ACTIVE'
            | 'INACTIVE',
          Image_URL: sanitizeImageUrl(p.Image_URL),
        };
      })
      .sort((a, b) => a.Product_Name.localeCompare(b.Product_Name));

    const effectiveStatus = resolveEffectiveHomeOffersStatus(config, activeProductsById, todayIst);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      todayIst,
      status: effectiveStatus,
      config: {
        ...config,
        publishStatus: effectiveStatus,
      },
      products: activeProducts,
    });
  });

  app.put('/api/owner/home-offers', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const latestStore = loadStore();
    const prevConfig = await loadEffectiveHomeOffersConfig(latestStore);
    const todayIst = getTodayIstDateString();
    const modeRaw = String(req.body?.mode || '').trim().toLowerCase();
    const enabled = modeRaw === 'draft' ? false : req.body?.enabled === true;

    const activeProductsById = new Map<string, ProductRecord>();
    for (const p of Array.isArray(latestStore.PRODUCTS) ? latestStore.PRODUCTS : []) {
      if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && p.Product_ID) {
        activeProductsById.set(String(p.Product_ID), p);
      }
    }

    const validation = validateHomeOfferSlotsPayload(req.body?.offers, activeProductsById, {
      requireTwoProducts: enabled || (modeRaw !== 'draft' && Boolean(req.body?.offers)),
      requireBothActiveAndInDate: false,
      todayIst,
    });
    if (!validation.ok) {
      res.status(400).json({ ok: false, error: validation.error });
      return;
    }

    const [slot1, slot2] = validation.slots;
    const nextPublishStatus: HomeOffersPublishStatus = enabled
      ? 'PUBLISHED'
      : modeRaw === 'draft'
      ? prevConfig.publishStatus === 'UNPUBLISHED'
        ? 'UNPUBLISHED'
        : 'DRAFT'
      : slot1.productId && slot2.productId
      ? 'UNPUBLISHED'
      : 'DRAFT';

    const nowIso = new Date().toISOString();
    const actor = req.user?.username || 'OWNER';
    const normalized: HomeOffersConfig = {
      enabled,
      publishStatus: nextPublishStatus,
      offers: [slot1, slot2],
      ...(enabled ? { publishedAt: nowIso, publishedBy: actor } : prevConfig.publishedAt ? { publishedAt: prevConfig.publishedAt, publishedBy: prevConfig.publishedBy } : {}),
      ...(!enabled && nextPublishStatus === 'UNPUBLISHED'
        ? { unpublishedAt: nowIso, unpublishedBy: actor }
        : prevConfig.unpublishedAt
        ? { unpublishedAt: prevConfig.unpublishedAt, unpublishedBy: prevConfig.unpublishedBy }
        : {}),
      updatedAt: nowIso,
      updatedBy: actor,
    };

    try {
      await persistHomeOffersConfig(latestStore, normalized);
    } catch (err) {
      console.error('Failed to save Home Page Offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while saving Home Page Offers.' });
      return;
    }

    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'OWNER_HOME_OFFERS_UPDATE',
      severity: 'INFO',
      actorUserId: req.user?.userId || '',
      actorUsername: actor,
      actorRole: req.user?.role || 'OWNER',
      endpoint: '/api/owner/home-offers',
      outcome: 'SUCCESS',
      details: {
        enabled: normalized.enabled,
        publishStatus: normalized.publishStatus,
        slot1ProductId: slot1.productId,
        slot1Active: slot1.active,
        slot2ProductId: slot2.productId,
        slot2Active: slot2.active,
      },
    });

    const effectiveStatus = resolveEffectiveHomeOffersStatus(normalized, activeProductsById, todayIst);
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      todayIst,
      status: effectiveStatus,
      config: { ...normalized, publishStatus: effectiveStatus },
    });
  });

  app.post('/api/owner/home-offers/publish', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const latestStore = loadStore();
    const prevConfig = await loadEffectiveHomeOffersConfig(latestStore);
    const todayIst = getTodayIstDateString();

    const activeProductsById = new Map<string, ProductRecord>();
    for (const p of Array.isArray(latestStore.PRODUCTS) ? latestStore.PRODUCTS : []) {
      if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && p.Product_ID) {
        activeProductsById.set(String(p.Product_ID), p);
      }
    }

    const rawOffersInput = Array.isArray(req.body?.offers) ? req.body.offers : prevConfig.offers;
    const validation = validateHomeOfferSlotsPayload(rawOffersInput, activeProductsById, {
      requireTwoProducts: true,
      requireBothActiveAndInDate: true,
      todayIst,
    });
    if (!validation.ok) {
      res.status(400).json({ ok: false, error: validation.error });
      return;
    }

    const nowIso = new Date().toISOString();
    const actor = req.user?.username || 'OWNER';
    const [slot1, slot2] = validation.slots;
    const normalized: HomeOffersConfig = {
      enabled: true,
      publishStatus: 'PUBLISHED',
      offers: [slot1, slot2],
      publishedAt: nowIso,
      publishedBy: actor,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    try {
      await persistHomeOffersConfig(latestStore, normalized);
    } catch (err) {
      console.error('Failed to publish Home Page Offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while publishing Home Page Offers.' });
      return;
    }

    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'OWNER_HOME_OFFERS_PUBLISH',
      severity: 'INFO',
      actorUserId: req.user?.userId || '',
      actorUsername: actor,
      actorRole: req.user?.role || 'OWNER',
      endpoint: '/api/owner/home-offers/publish',
      outcome: 'SUCCESS',
      details: {
        slot1ProductId: slot1.productId,
        slot2ProductId: slot2.productId,
      },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      todayIst,
      status: 'PUBLISHED' as HomeOffersPublishStatus,
      config: normalized,
      message: 'Special Offers published and live on the Public Home Page.',
    });
  });

  app.post('/api/owner/home-offers/unpublish', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const latestStore = loadStore();
    const prevConfig = await loadEffectiveHomeOffersConfig(latestStore);
    const todayIst = getTodayIstDateString();
    const nowIso = new Date().toISOString();
    const actor = req.user?.username || 'OWNER';

    // Optionally keep current form edits if provided and valid, while setting status to UNPUBLISHED
    let preservedOffers = prevConfig.offers;
    if (Array.isArray(req.body?.offers)) {
      const activeProductsById = new Map<string, ProductRecord>();
      for (const p of Array.isArray(latestStore.PRODUCTS) ? latestStore.PRODUCTS : []) {
        if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && p.Product_ID) {
          activeProductsById.set(String(p.Product_ID), p);
        }
      }
      const check = validateHomeOfferSlotsPayload(req.body.offers, activeProductsById, {
        requireTwoProducts: false,
        requireBothActiveAndInDate: false,
        todayIst,
      });
      if (check.ok) {
        preservedOffers = check.slots;
      }
    }

    const normalized: HomeOffersConfig = {
      ...prevConfig,
      enabled: false,
      publishStatus: 'UNPUBLISHED',
      offers: preservedOffers,
      unpublishedAt: nowIso,
      unpublishedBy: actor,
      updatedAt: nowIso,
      updatedBy: actor,
    };

    try {
      await persistHomeOffersConfig(latestStore, normalized);
    } catch (err) {
      console.error('Failed to unpublish Home Page Offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while unpublishing Home Page Offers.' });
      return;
    }

    void recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'OWNER_HOME_OFFERS_UNPUBLISH',
      severity: 'INFO',
      actorUserId: req.user?.userId || '',
      actorUsername: actor,
      actorRole: req.user?.role || 'OWNER',
      endpoint: '/api/owner/home-offers/unpublish',
      outcome: 'SUCCESS',
      details: {
        slot1ProductId: normalized.offers[0].productId,
        slot2ProductId: normalized.offers[1].productId,
      },
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      todayIst,
      status: 'UNPUBLISHED' as HomeOffersPublishStatus,
      config: normalized,
      message: 'Special Offers unpublished. Both offers were removed from the Public Home Page and preserved here.',
    });
  });

  // ============================================================================
  // OWNER-CONTROLLED SPECIAL OFFERS & CUSTOMER MOBILE LEADS (PostgreSQL SSOT)
  // ============================================================================
  const validateIndian10DigitMobile = (raw: unknown): string | null => {
    const clean = normalizeIndianMobile(raw);
    if (!clean || !/^[6-9]\d{9}$/.test(clean)) return null;
    return clean;
  };

  const buildLeadsSummary = (leads: SpecialOfferLeadRowDto[]) => ({
    total: leads.length,
    newCount: leads.filter((l) => l.leadStatus === 'New').length,
    contactedCount: leads.filter((l) => l.leadStatus === 'Contacted').length,
    completedCount: leads.filter((l) => l.leadStatus === 'Completed').length,
  });

  const loadSpecialOffersData = async (opts?: { publishedOnly?: boolean }): Promise<SpecialOfferRowDto[]> => {
    if (hasPostgresEnv()) {
      return await listSpecialOffersFromPostgres(opts);
    }
    const store = loadStore();
    const activeProductsById = new Map<string, ProductRecord>();
    for (const p of Array.isArray(store.PRODUCTS) ? store.PRODUCTS : []) {
      if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted && p.Product_ID) {
        activeProductsById.set(String(p.Product_ID), p);
      }
    }
    const raw = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
    return raw
      .filter((o) => {
        if (!activeProductsById.has(o.productId)) return false;
        if (opts?.publishedOnly) return o.active && o.published;
        return true;
      })
      .map((o) => {
        const p = activeProductsById.get(o.productId)!;
        return {
          ...o,
          productName: String(p.Product_Name || o.productName || ''),
          sku: String(p.SKU || ''),
          brand: String(p.Brand || ''),
          category: String(p.Category || 'General') || 'General',
          imageUrl: sanitizeImageUrl(p.Image_URL),
        };
      })
      .sort((a, b) => a.displayOrder - b.displayOrder);
  };

  const loadSpecialOfferLeadsData = async (filters?: {
    mobile?: string;
    productId?: string;
    status?: string;
  }): Promise<SpecialOfferLeadRowDto[]> => {
    if (hasPostgresEnv()) {
      return await listSpecialOfferLeadsFromPostgres(filters);
    }
    const store = loadStore();
    const raw = Array.isArray(store.SPECIAL_OFFER_LEADS) ? [...store.SPECIAL_OFFER_LEADS] : [];
    const mobileNeedle = String(filters?.mobile || '').replace(/\D/g, '');
    const productIdFilter = String(filters?.productId || '').trim();
    const statusFilter = String(filters?.status || '').trim();
    return raw
      .filter((l) => {
        if (productIdFilter && productIdFilter !== 'ALL' && l.productId !== productIdFilter) return false;
        if (statusFilter && statusFilter !== 'ALL' && l.leadStatus.toLowerCase() !== statusFilter.toLowerCase()) {
          return false;
        }
        if (mobileNeedle && !String(l.customerMobile || '').includes(mobileNeedle)) return false;
        return true;
      })
      .sort((a, b) => Date.parse(b.enquiryAt || '') - Date.parse(a.enquiryAt || ''));
  };

  // Public endpoint: exposes ONLY offerId, productName, imageUrl, displayOrder for Owner-published active offers.
  // ZERO prices, MRP, discount, purchasePrice, SKU, Product_ID, or stock data are ever returned.
  app.get('/api/public/special-offers', async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rows = await loadSpecialOffersData({ publishedOnly: true });
      const offers = rows.map((r) => ({
        offerId: r.offerId,
        productName: String(r.productName || '').trim(),
        imageUrl: sanitizeImageUrl(r.imageUrl),
        displayOrder: Number(r.displayOrder || 1),
      }));
      res.json({ ok: true, offers });
    } catch (err) {
      console.error('Failed to load public special offers:', err);
      res.status(500).json({ ok: false, error: 'Unable to load Special Offers right now.' });
    }
  });

  // Public customer callback lead submission endpoint (no login required).
  app.post('/api/public/special-offers/enquire', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const offerId = String(req.body?.offerId || '').trim();
    if (!offerId) {
      res.status(400).json({ ok: false, error: 'Invalid special offer selected.' });
      return;
    }
    const mobile10 = validateIndian10DigitMobile(req.body?.mobile);
    if (!mobile10) {
      res.status(400).json({
        ok: false,
        error: 'Please enter a valid 10-digit Indian mobile number starting with 6, 7, 8, or 9.',
      });
      return;
    }

    try {
      let created: SpecialOfferLeadRowDto;
      if (hasPostgresEnv()) {
        created = await createSpecialOfferLeadInPostgres({ offerId, customerMobile: mobile10 });
      } else {
        created = await withStoreTransaction((store) => {
          const offers = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
          const offer = offers.find((o) => o.offerId === offerId && o.active && o.published);
          const product = offer
            ? (store.PRODUCTS || []).find(
                (p) => p.Product_ID === offer.productId && String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted
              )
            : undefined;
          if (!offer || !product) {
            throw new TransactionError(404, 'Selected special offer is no longer published or active.');
          }
          if (!Array.isArray(store.SPECIAL_OFFER_LEADS)) store.SPECIAL_OFFER_LEADS = [];
          const nowMs = Date.now();
          const dup = store.SPECIAL_OFFER_LEADS.find((l) => {
            if (l.productId !== product.Product_ID || l.customerMobile !== mobile10) return false;
            const ts = Date.parse(String(l.enquiryAt || ''));
            return Number.isFinite(ts) && nowMs - ts < 5 * 60 * 1000;
          });
          if (dup) {
            throw new TransactionError(
              409,
              'Your callback request for this product was already submitted recently. KMS Auto Traders will contact you shortly.'
            );
          }
          const nowIso = new Date().toISOString();
          const lead: SpecialOfferLeadRowDto = {
            leadId: `SOL-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`,
            offerId: offer.offerId,
            productId: product.Product_ID,
            productName: product.Product_Name,
            customerMobile: mobile10,
            enquiryAt: nowIso,
            leadStatus: 'New',
            source: 'Special Offers',
            statusNotes: 'Customer requested a callback from Public Special Offers',
            statusHistory: [
              {
                status: 'New',
                note: 'Customer requested a callback from Public Special Offers',
                changedBy: 'PUBLIC_CUSTOMER',
                changedAt: nowIso,
              },
            ],
            updatedBy: 'PUBLIC_CUSTOMER',
          };
          store.SPECIAL_OFFER_LEADS.unshift(lead);
          return lead;
        });
      }

      res.status(201).json({
        ok: true,
        leadId: created.leadId,
        message: 'Thank you! KMS Auto Traders will contact you shortly.',
      });
    } catch (err) {
      if (err instanceof SpecialOfferDomainError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      console.error('Failed to save special offer enquiry:', err);
      res.status(500).json({ ok: false, error: 'Unable to save your callback request. Please try again.' });
    }
  });

  // Owner-only Special Offers management & leads endpoints
  app.get('/api/owner/special-offers', requireAuth(['OWNER']), async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const offers = await loadSpecialOffersData();
      const leads = await loadSpecialOfferLeadsData();
      const rawActiveProducts = hasPostgresEnv()
        ? (await listActiveProductsForSpecialOffersFromPostgres()).map((p) => ({
            ...p,
            Image_URL: sanitizeImageUrl(p.Image_URL),
          }))
        : (Array.isArray(loadStore().PRODUCTS) ? loadStore().PRODUCTS : [])
            .filter((p) => String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted)
            .map((p) => ({
              Product_ID: String(p.Product_ID || ''),
              Product_Name: String(p.Product_Name || ''),
              SKU: String(p.SKU || ''),
              Category: String(p.Category || 'General') || 'General',
              Brand: String(p.Brand || ''),
              MRP: Number(p.MRP || 0),
              Retail_Price: Number(p.Retail_Price || 0),
              Current_Stock: Number(p.Current_Stock || 0),
              Status: 'ACTIVE' as const,
              Image_URL: sanitizeImageUrl(p.Image_URL),
            }))
            .sort((a, b) => a.Product_Name.localeCompare(b.Product_Name));

      const searchQuery = String(req.query.search || req.query.q || '').trim().toLowerCase();
      const activeProducts = searchQuery
        ? rawActiveProducts.filter(
            (p) =>
              p.Product_Name.toLowerCase().includes(searchQuery) ||
              p.SKU.toLowerCase().includes(searchQuery) ||
              p.Category.toLowerCase().includes(searchQuery) ||
              p.Brand.toLowerCase().includes(searchQuery)
          )
        : rawActiveProducts;

      const activeCount = offers.filter((o) => o.active).length;
      const publishedCount = offers.filter((o) => o.active && o.published).length;
      res.json({
        ok: true,
        offers: offers.map((o) => ({ ...o, imageUrl: sanitizeImageUrl(o.imageUrl) })),
        products: activeProducts,
        activeCount,
        publishedCount,
        isPublished: publishedCount > 0,
        leadsSummary: buildLeadsSummary(leads),
      });
    } catch (err) {
      console.error('Failed to load owner special offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while loading Special Offers.' });
    }
  });

  // Dedicated product search API for Special Offers selection
  app.get('/api/owner/special-offers/products', requireAuth(['OWNER']), async (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    try {
      const rawActiveProducts = hasPostgresEnv()
        ? (await listActiveProductsForSpecialOffersFromPostgres()).map((p) => ({
            ...p,
            Image_URL: sanitizeImageUrl(p.Image_URL),
          }))
        : (Array.isArray(loadStore().PRODUCTS) ? loadStore().PRODUCTS : [])
            .filter((p) => String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted)
            .map((p) => ({
              Product_ID: String(p.Product_ID || ''),
              Product_Name: String(p.Product_Name || ''),
              SKU: String(p.SKU || ''),
              Category: String(p.Category || 'General') || 'General',
              Brand: String(p.Brand || ''),
              MRP: Number(p.MRP || 0),
              Retail_Price: Number(p.Retail_Price || 0),
              Current_Stock: Number(p.Current_Stock || 0),
              Status: 'ACTIVE' as const,
              Image_URL: sanitizeImageUrl(p.Image_URL),
            }))
            .sort((a, b) => a.Product_Name.localeCompare(b.Product_Name));

      const query = String(req.query.q || req.query.search || '').trim().toLowerCase();
      const filtered = query
        ? rawActiveProducts.filter(
            (p) =>
              p.Product_Name.toLowerCase().includes(query) ||
              p.SKU.toLowerCase().includes(query) ||
              p.Category.toLowerCase().includes(query) ||
              p.Brand.toLowerCase().includes(query)
          )
        : rawActiveProducts;

      res.json({ ok: true, products: filtered, total: filtered.length });
    } catch (err) {
      console.error('Failed to search special offers products:', err);
      res.status(500).json({ ok: false, error: 'Database error while searching products.' });
    }
  });

  const handleSaveSpecialOffers = async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user?.username || 'OWNER';
    const rawOffers = Array.isArray(req.body?.offers) ? req.body.offers : null;
    if (!rawOffers) {
      res.status(400).json({ ok: false, error: 'Offers array is required.' });
      return;
    }

    const items: Array<{ productId: string; displayOrder: number; active: boolean }> = rawOffers.map(
      (item: Record<string, unknown>, idx: number) => ({
        productId: String(item?.['productId'] || '').trim(),
        displayOrder: Number.isFinite(Number(item?.['displayOrder']))
          ? Math.max(1, Math.floor(Number(item['displayOrder'])))
          : idx + 1,
        active: item?.['active'] !== false,
      })
    );

    try {
      let saved: SpecialOfferRowDto[];
      if (hasPostgresEnv()) {
        saved = await saveSpecialOffersInPostgres(items, actor);
      } else {
        saved = await withStoreTransaction((store) => {
          const activeById = new Map<string, ProductRecord>();
          for (const p of store.PRODUCTS || []) {
            if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted && p.Product_ID) {
              activeById.set(p.Product_ID, p);
            }
          }
          const prev = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
          const anyPub = prev.some((o) => o.published);
          const deduped: typeof items = [];
          const seen = new Set<string>();
          for (const it of items) {
            if (!it.productId || seen.has(it.productId)) continue;
            if (!activeById.has(it.productId)) {
              throw new TransactionError(400, `Product "${it.productId}" is inactive or not found.`);
            }
            seen.add(it.productId);
            deduped.push(it);
          }
          deduped.sort((a, b) => a.displayOrder - b.displayOrder);
          const nowIso = new Date().toISOString();
          const nextRows: SpecialOfferRowDto[] = deduped.map((it, idx) => {
            const p = activeById.get(it.productId)!;
            const existing = prev.find((o) => o.productId === it.productId);
            const published = existing ? existing.published : anyPub;
            return {
              offerId: existing?.offerId || `OFF-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
              productId: p.Product_ID,
              productName: p.Product_Name,
              sku: p.SKU,
              brand: p.Brand || '',
              category: p.Category || 'General',
              imageUrl: sanitizeImageUrl(p.Image_URL),
              displayOrder: idx + 1,
              active: it.active,
              published,
              publishedAt: published ? existing?.publishedAt || nowIso : undefined,
              publishedBy: published ? existing?.publishedBy || actor : undefined,
              updatedAt: nowIso,
            };
          });
          store.SPECIAL_OFFERS = nextRows;
          return nextRows;
        });
      }

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_SPECIAL_OFFERS_UPDATE',
        severity: 'INFO',
        actorUserId: req.user?.userId || '',
        actorUsername: actor,
        actorRole: req.user?.role || 'OWNER',
        endpoint: '/api/owner/special-offers',
        outcome: 'SUCCESS',
        details: { count: saved.length },
      });

      const activeCount = saved.filter((o) => o.active).length;
      const publishedCount = saved.filter((o) => o.active && o.published).length;
      res.json({
        ok: true,
        offers: saved.map((o) => ({ ...o, imageUrl: sanitizeImageUrl(o.imageUrl) })),
        activeCount,
        publishedCount,
        isPublished: publishedCount > 0,
      });
    } catch (err) {
      if (err instanceof SpecialOfferDomainError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      console.error('Failed to save special offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while saving Special Offers.' });
    }
  };

  app.put('/api/owner/special-offers', requireAuth(['OWNER']), handleSaveSpecialOffers);
  app.post('/api/owner/special-offers', requireAuth(['OWNER']), handleSaveSpecialOffers);

  const handleToggleSpecialOffer = async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const offerId = String(req.params.offerId || '').trim();
    const active = req.body?.active === true;
    const actor = req.user?.username || 'OWNER';
    try {
      let offers: SpecialOfferRowDto[];
      if (hasPostgresEnv()) {
        offers = await toggleSpecialOfferActiveInPostgres(offerId, active, actor);
      } else {
        offers = await withStoreTransaction((store) => {
          const list = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
          const found = list.find((o) => o.offerId === offerId);
          if (!found) throw new TransactionError(404, 'Special offer not found.');
          found.active = active;
          found.updatedAt = new Date().toISOString();
          return list;
        });
      }
      const activeCount = offers.filter((o) => o.active).length;
      const publishedCount = offers.filter((o) => o.active && o.published).length;
      res.json({
        ok: true,
        offers: offers.map((o) => ({ ...o, imageUrl: sanitizeImageUrl(o.imageUrl) })),
        activeCount,
        publishedCount,
        isPublished: publishedCount > 0,
      });
    } catch (err) {
      if (err instanceof SpecialOfferDomainError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      console.error('Failed to toggle special offer:', err);
      res.status(500).json({ ok: false, error: 'Database error while updating offer state.' });
    }
  };

  app.patch('/api/owner/special-offers/:offerId/toggle', requireAuth(['OWNER']), handleToggleSpecialOffer);
  app.post('/api/owner/special-offers/:offerId/toggle', requireAuth(['OWNER']), handleToggleSpecialOffer);

  app.post('/api/owner/special-offers/publish', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user?.username || 'OWNER';
    try {
      if (Array.isArray(req.body?.offers)) {
        const items: Array<{ productId: string; displayOrder: number; active: boolean }> =
          req.body.offers.map((item: Record<string, unknown>, idx: number) => ({
            productId: String(item?.['productId'] || '').trim(),
            displayOrder: Number.isFinite(Number(item?.['displayOrder']))
              ? Math.max(1, Math.floor(Number(item['displayOrder'])))
              : idx + 1,
            active: item?.['active'] !== false,
          }));
        if (hasPostgresEnv()) {
          await saveSpecialOffersInPostgres(items, actor);
        } else {
          await withStoreTransaction((store) => {
            const activeById = new Map<string, ProductRecord>();
            for (const p of store.PRODUCTS || []) {
              if (String(p.Status || '').toUpperCase() !== 'INACTIVE' && !p.Is_Deleted && p.Product_ID) {
                activeById.set(p.Product_ID, p);
              }
            }
            const prev = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
            const deduped: typeof items = [];
            const seen = new Set<string>();
            for (const it of items) {
              if (!it.productId || seen.has(it.productId)) continue;
              if (!activeById.has(it.productId)) {
                throw new TransactionError(400, `Product "${it.productId}" is inactive or not found.`);
              }
              seen.add(it.productId);
              deduped.push(it);
            }
            deduped.sort((a, b) => a.displayOrder - b.displayOrder);
            const nowIso = new Date().toISOString();
            store.SPECIAL_OFFERS = deduped.map((it, idx) => {
              const p = activeById.get(it.productId)!;
              const existing = prev.find((o) => o.productId === it.productId);
              return {
                offerId: existing?.offerId || `OFF-${crypto.randomBytes(5).toString('hex').toUpperCase()}`,
                productId: p.Product_ID,
                productName: p.Product_Name,
                sku: p.SKU,
                brand: p.Brand || '',
                category: p.Category || 'General',
                imageUrl: sanitizeImageUrl(p.Image_URL),
                displayOrder: idx + 1,
                active: it.active,
                published: Boolean(existing?.published),
                updatedAt: nowIso,
              };
            });
            return null;
          });
        }
      }

      let result: { offers: SpecialOfferRowDto[]; publishedCount: number; activeCount: number };
      if (hasPostgresEnv()) {
        result = await setSpecialOffersPublishStateInPostgres(true, actor);
      } else {
        result = await withStoreTransaction((store) => {
          const list = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
          const activeList = list.filter((o) => o.active);
          if (activeList.length === 0) {
            throw new TransactionError(400, 'Select and activate at least 1 ERP product before publishing Special Offers.');
          }
          const nowIso = new Date().toISOString();
          for (const o of list) {
            o.published = true;
            o.publishedAt = nowIso;
            o.publishedBy = actor;
            o.updatedAt = nowIso;
          }
          return {
            offers: list,
            activeCount: activeList.length,
            publishedCount: activeList.length,
          };
        });
      }

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_SPECIAL_OFFERS_PUBLISH',
        severity: 'INFO',
        actorUserId: req.user?.userId || '',
        actorUsername: actor,
        actorRole: req.user?.role || 'OWNER',
        endpoint: '/api/owner/special-offers/publish',
        outcome: 'SUCCESS',
        details: { publishedCount: result.publishedCount },
      });

      res.json({
        ok: true,
        offers: result.offers.map((o) => ({ ...o, imageUrl: sanitizeImageUrl(o.imageUrl) })),
        activeCount: result.activeCount,
        publishedCount: result.publishedCount,
        isPublished: result.publishedCount > 0,
        message: 'Special Offers published to the Public Home Page.',
      });
    } catch (err) {
      if (err instanceof SpecialOfferDomainError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      console.error('Failed to publish special offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while publishing Special Offers.' });
    }
  });

  app.post('/api/owner/special-offers/unpublish', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user?.username || 'OWNER';
    try {
      let result: { offers: SpecialOfferRowDto[]; publishedCount: number; activeCount: number };
      if (hasPostgresEnv()) {
        result = await setSpecialOffersPublishStateInPostgres(false, actor);
      } else {
        result = await withStoreTransaction((store) => {
          const list = Array.isArray(store.SPECIAL_OFFERS) ? store.SPECIAL_OFFERS : [];
          const nowIso = new Date().toISOString();
          for (const o of list) {
            o.published = false;
            o.updatedAt = nowIso;
          }
          return {
            offers: list,
            activeCount: list.filter((o) => o.active).length,
            publishedCount: 0,
          };
        });
      }

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_SPECIAL_OFFERS_UNPUBLISH',
        severity: 'INFO',
        actorUserId: req.user?.userId || '',
        actorUsername: actor,
        actorRole: req.user?.role || 'OWNER',
        endpoint: '/api/owner/special-offers/unpublish',
        outcome: 'SUCCESS',
      });

      res.json({
        ok: true,
        offers: result.offers.map((o) => ({ ...o, imageUrl: sanitizeImageUrl(o.imageUrl) })),
        activeCount: result.activeCount,
        publishedCount: 0,
        isPublished: false,
        message: 'Special Offers unpublished from the Public Home Page. Your product selections are preserved.',
      });
    } catch (err) {
      console.error('Failed to unpublish special offers:', err);
      res.status(500).json({ ok: false, error: 'Database error while unpublishing Special Offers.' });
    }
  });

  app.get('/api/owner/special-offer-leads', requireAuth(['OWNER']), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const mobile = String(req.query.mobile || '').trim();
    const productId = String(req.query.productId || '').trim();
    const status = String(req.query.status || '').trim();
    try {
      const leads = await loadSpecialOfferLeadsData({ mobile, productId, status });
      const allLeads =
        mobile || productId || status ? await loadSpecialOfferLeadsData() : leads;
      res.json({
        ok: true,
        leads,
        summary: buildLeadsSummary(allLeads),
      });
    } catch (err) {
      console.error('Failed to load special offer leads:', err);
      res.status(500).json({ ok: false, error: 'Database error while loading mobile leads.' });
    }
  });

  const handleUpdateSpecialOfferLead = async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    const leadId = String(req.params.leadId || '').trim();
    const rawStatus = String(req.body?.leadStatus || req.body?.status || '').trim();
    const allowed: Record<string, SpecialOfferLeadStatusType> = {
      new: 'New',
      contacted: 'Contacted',
      completed: 'Completed',
    };
    const nextStatus = allowed[rawStatus.toLowerCase()];
    if (!nextStatus) {
      res.status(400).json({ ok: false, error: 'Lead status must be New, Contacted, or Completed.' });
      return;
    }
    const statusNotes = String(req.body?.statusNotes ?? req.body?.notes ?? '').trim().slice(0, 500);
    const actor = req.user?.username || 'OWNER';

    try {
      let updated: SpecialOfferLeadRowDto;
      if (hasPostgresEnv()) {
        updated = await updateSpecialOfferLeadStatusInPostgres({
          leadId,
          leadStatus: nextStatus,
          statusNotes,
          actor,
        });
      } else {
        updated = await withStoreTransaction((store) => {
          const list = Array.isArray(store.SPECIAL_OFFER_LEADS) ? store.SPECIAL_OFFER_LEADS : [];
          const found = list.find((l) => l.leadId === leadId);
          if (!found) throw new TransactionError(404, 'Customer enquiry lead not found.');
          const nowIso = new Date().toISOString();
          found.leadStatus = nextStatus;
          if (statusNotes) found.statusNotes = statusNotes;
          found.updatedBy = actor;
          found.statusHistory = [
            ...(Array.isArray(found.statusHistory) ? found.statusHistory : []),
            {
              status: nextStatus,
              note: statusNotes || `Status updated to ${nextStatus}`,
              changedBy: actor,
              changedAt: nowIso,
            },
          ];
          return found;
        });
      }

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_SPECIAL_OFFER_LEAD_UPDATE',
        severity: 'INFO',
        actorUserId: req.user?.userId || '',
        actorUsername: actor,
        actorRole: req.user?.role || 'OWNER',
        endpoint: `/api/owner/special-offer-leads/${leadId}`,
        outcome: 'SUCCESS',
        details: { leadId, leadStatus: nextStatus },
      });

      res.json({ ok: true, lead: updated });
    } catch (err) {
      if (err instanceof SpecialOfferDomainError) {
        res.status(err.statusCode).json({ ok: false, error: err.message });
        return;
      }
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      console.error('Failed to update special offer lead status:', err);
      res.status(500).json({ ok: false, error: 'Database error while updating lead status.' });
    }
  };

  app.patch('/api/owner/special-offer-leads/:leadId', requireAuth(['OWNER']), handleUpdateSpecialOfferLead);
  app.post('/api/owner/special-offer-leads/:leadId', requireAuth(['OWNER']), handleUpdateSpecialOfferLead);

  const handleAuthorizedCustomerProducts = async (req: Request, res: Response, isAuthenticated: boolean) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const store = loadStore();
    const pricingVersion = Math.max(1, Number(store.PRICING_VERSION || 1));
    const lastPriceUpdatedAt = store.LAST_PRICE_UPDATED_AT || new Date().toISOString();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const check = rawUrl ? validateAppsScriptUrl(rawUrl) : null;

    let catalogProducts: ProductRecord[] = Array.isArray(store.PRODUCTS) ? [...store.PRODUCTS] : [];
    let resolvedSource: 'postgres_master' | 'google_sheets' | 'postgres_master_synced' = 'postgres_master';

    const refreshRequested = isAuthenticated && (req.query.refresh === '1' || req.query.refresh === 'true');
    const shouldQuerySheets = Boolean(check?.ok) && (catalogProducts.length === 0 || refreshRequested);

    if (shouldQuerySheets && check?.ok) {
      try {
        const data = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          'products',
          refreshRequested ? { bypassCache: '1' } : {},
          catalogProducts.length > 0 ? 8000 : 15000
        );
        if ((data.success === true || data.ok === true) && Array.isArray(data.products)) {
          const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
          const sheetNormalized = data.products
            .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
            .filter((p): p is ProductRecord => p !== null);

          if (catalogProducts.length === 0) {
            catalogProducts = sheetNormalized;
            resolvedSource = 'google_sheets';
          } else {
            const sheetById = new Map<string, ProductRecord>();
            for (const sp of sheetNormalized) sheetById.set(sp.Product_ID, sp);
            catalogProducts = catalogProducts.map((localProd) => {
              const sp = sheetById.get(localProd.Product_ID);
              if (!sp) return localProd;
              return {
                ...localProd,
                Current_Stock: sp.Current_Stock,
                Minimum_Stock: sp.Minimum_Stock,
                Image_URL: localProd.Image_URL || sp.Image_URL,
              };
            });
            resolvedSource = 'postgres_master_synced';
          }
          publicSheetCatalogCache = {
            urlKey: getNormalizedAppsScriptKey(check.url.toString()),
            fetchedAt: Date.now(),
            products: catalogProducts.map((p) => ({ ...p, Mechanic_Price: 0, Purchase_Price: 0 })),
          };
        }
      } catch (err) {
        if (catalogProducts.length === 0) {
          const message =
            err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.';
          res.status(502).json({
            ok: false,
            error: `Google Sheets API connection error: ${message}`,
            products: [],
            categories: [],
          });
          return;
        }
      }
    }

    const activeProducts = catalogProducts.filter((p) => p.Status !== 'INACTIVE');
    const matched = activeProducts
      .filter((p) => {
        if (!q) return true;
        return (
          p.Product_Name.toLowerCase().includes(q) ||
          (isAuthenticated && p.SKU.toLowerCase().includes(q)) ||
          (isAuthenticated && p.Product_ID.toLowerCase().includes(q)) ||
          String(p.Brand || '').toLowerCase().includes(q) ||
          p.Category.toLowerCase().includes(q)
        );
      })
      .filter((p) => {
        if (category === 'all') return true;
        return p.Category.trim().toLowerCase() === category;
      });

    const categories = Array.from(new Set(activeProducts.map((p) => p.Category || 'General')));
    res.setHeader('Cache-Control', 'no-store');

    // Public unauthenticated visitors NEVER receive prices, SKUs, Product_IDs, or exact stock counts
    if (!isAuthenticated) {
      const visibility = normalizePublicHomeVisibility(store.SETTINGS.publicHomeVisibility);
      if (!visibility.enabled) {
        res.json({
          ok: true,
          authenticated: false,
          products: [],
          categories: [],
        });
        return;
      }
      const hiddenGroupSet = new Set(visibility.hiddenGroups);
      const hiddenCategorySet = new Set(visibility.hiddenCategories.map((c) => c.toLowerCase()));
      const hiddenBrandSet = new Set(visibility.hiddenBrands.map((b) => b.toLowerCase()));

      const safePublic = matched
        .map(toPublicAvailabilityOnlyRow)
        .filter((item): item is PublicAvailabilityRow => {
          if (!item) return false;
          if (hiddenGroupSet.has(item.displayGroup)) return false;
          if (hiddenCategorySet.has(item.category.toLowerCase())) return false;
          if (item.brand && hiddenBrandSet.has(item.brand.toLowerCase())) return false;
          return true;
        });

      res.json({
        ok: true,
        authenticated: false,
        products: safePublic,
        categories: Array.from(new Set(safePublic.map((p) => p.category))),
      });
      return;
    }

    // Authenticated Customer/User view: strictly MRP + Retail Price only — NEVER expose Mechanic_Price, Purchase_Price, or margins
    const filtered = matched.map((p) => ({
      productId: p.Product_ID,
      productName: p.Product_Name,
      sku: p.SKU,
      brand: String(p.Brand || '').trim(),
      category: p.Category || 'General',
      mrp: Number(p.MRP || 0),
      retailPrice: Number(p.Retail_Price || 0),
      availableQty: Math.max(0, Math.floor(Number(p.Current_Stock ?? 0))),
      availabilityStatus: computeAvailability(Number(p.Current_Stock ?? 0), Number(p.Minimum_Stock ?? 0), p.Status),
      imageUrl: sanitizeImageUrl(p.Image_URL),
      pricingVersion: Number(p.Pricing_Version || pricingVersion),
      lastPriceUpdatedAt: p.Last_Price_Updated_At || lastPriceUpdatedAt,
    }));

    res.json({
      ok: true,
      authenticated: true,
      source: resolvedSource,
      pricingVersion,
      lastPriceUpdatedAt,
      products: filtered,
      categories,
      pointsRules: {
        customerPointsPer100: store.SETTINGS.customerPointsPer100,
        pointValueInr: store.SETTINGS.pointValueInr,
      },
    });
  };

  // Dedicated authenticated Customer catalog endpoint (MRP + Retail Price ONLY)
  app.get(
    '/api/customer/products',
    requireAuth(['CUSTOMER', 'MECHANIC', 'STAFF', 'ADMIN', 'OWNER']),
    async (req: AuthenticatedRequest, res) => {
      await handleAuthorizedCustomerProducts(req, res, true);
    }
  );

  // Public products route enforces backend auth check: unauthenticated requests receive ZERO price or private inventory fields
  app.get('/api/public/products', async (req: Request, res: Response) => {
    const { token } = extractRequestAuth(req);
    const payload = verifyToken(token);
    const isAuthenticated = Boolean(payload && validateActiveSessionUser(payload).ok);
    await handleAuthorizedCustomerProducts(req, res, isAuthenticated);
  });

  const publicDriveImageCache = new Map<string, { mimeType: string; buffer: Buffer; cachedAt: number }>();
  const PUBLIC_DRIVE_IMAGE_TTL_MS = 30 * 60 * 1000;

  app.get('/api/public/product-image/:fileId', async (req, res) => {
    const fileId = String(req.params.fileId || '').trim();
    if (!/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
      res.status(400).json({ ok: false, error: 'Invalid Google Drive file ID.' });
      return;
    }

    const cachedImg = publicDriveImageCache.get(fileId);
    if (cachedImg && Date.now() - cachedImg.cachedAt < PUBLIC_DRIVE_IMAGE_TTL_MS) {
      res.setHeader('Content-Type', cachedImg.mimeType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(cachedImg.buffer);
      return;
    }

    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const extractDriveIdFromUrl = (raw?: string): string => {
      const u = String(raw || '').trim();
      if (!u) return '';
      const fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
      if (fileMatch?.[1]) return fileMatch[1];
      const dMatch = u.match(/\/d\/([a-zA-Z0-9_-]+)/);
      if (dMatch?.[1]) return dMatch[1];
      const idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
      return idMatch?.[1] || '';
    };

    const hasKnownDriveFile = (list: Array<{ Image_URL?: string }>): boolean =>
      list.some((p) => extractDriveIdFromUrl(p.Image_URL) === fileId);

    let knownInCatalog =
      hasKnownDriveFile(store.PRODUCTS || []) ||
      (publicSheetCatalogCache ? hasKnownDriveFile(publicSheetCatalogCache.products) : false);

    let appsScriptCheck: { ok: true; url: URL } | null = null;
    if (rawUrl) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        appsScriptCheck = check;
      }
    }

    if (!knownInCatalog && appsScriptCheck) {
      try {
        const data = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
          appsScriptCheck.url,
          'products',
          {},
          15000
        );
        if ((data.success === true || data.ok === true) && Array.isArray(data.products)) {
          knownInCatalog = data.products.some((p) => {
            const rawImg = p.Image_URL ?? p.imageUrl ?? p.image_url;
            return extractDriveIdFromUrl(String(rawImg || '')) === fileId;
          });
        }
      } catch {
        // Ignore catalog lookup errors; fall through to authorization check below
      }
    }

    if (!knownInCatalog) {
      res.status(404).json({ ok: false, error: 'Product image not found in active catalog.' });
      return;
    }

    const storeAndSendImage = (mimeType: string, buffer: Buffer) => {
      if (publicDriveImageCache.size >= 200) {
        const oldestKey = publicDriveImageCache.keys().next().value;
        if (oldestKey) publicDriveImageCache.delete(oldestKey);
      }
      publicDriveImageCache.set(fileId, { mimeType, buffer, cachedAt: Date.now() });
      res.setHeader('Content-Type', mimeType);
      res.setHeader('Cache-Control', 'public, max-age=1800');
      res.send(buffer);
    };

    // 1. Try direct Google Drive fetch server-side first
    const directCandidates = [
      `https://drive.google.com/thumbnail?id=${fileId}&sz=w800`,
      `https://lh3.googleusercontent.com/d/${fileId}=w800`,
      `https://drive.google.com/uc?export=view&id=${fileId}`,
    ];
    for (const candidateUrl of directCandidates) {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        const resp = await fetch(candidateUrl, {
          method: 'GET',
          redirect: 'follow',
          signal: controller.signal,
        });
        clearTimeout(timer);
        const ct = (resp.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
        if (resp.ok && ct.startsWith('image/')) {
          const buf = Buffer.from(await resp.arrayBuffer());
          if (buf.length > 0 && buf.length <= 6 * 1024 * 1024) {
            storeAndSendImage(ct, buf);
            return;
          }
        }
      } catch {
        // Try next candidate
      }
    }

    // 2. Fallback to Apps Script DriveApp proxy (handles restricted Drive files owned by the sheet owner)
    if (appsScriptCheck) {
      try {
        const gasResp = await callAppsScriptGet<{ mimeType?: string; base64?: string }>(
          appsScriptCheck.url,
          'productImage',
          { id: fileId },
          15000
        );
        if (gasResp.ok && typeof gasResp.base64 === 'string' && gasResp.base64.trim()) {
          const mime = String(gasResp.mimeType || 'image/jpeg').toLowerCase().trim();
          const safeMime = mime.startsWith('image/') ? mime : 'image/jpeg';
          const buf = Buffer.from(gasResp.base64, 'base64');
          if (buf.length > 0 && buf.length <= 6 * 1024 * 1024) {
            storeAndSendImage(safeMime, buf);
            return;
          }
        }
      } catch {
        // Apps Script deployment may not yet include productImage handler
      }
    }

    res.status(403).json({
      ok: false,
      error:
        'Google Drive blocked public access to this product image. Set the file sharing in Google Drive to "Anyone with the link" or update your Google Apps Script deployment.',
    });
  });

  /* ---------- MECHANIC ROUTE (POSTGRES SINGLE SOURCE OF TRUTH + OPTIONAL APPS SCRIPT STOCK SYNC — NEVER EXPOSE PURCHASE_PRICE!) ---------- */

  app.get('/api/mechanic/products', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || 'all').trim().toLowerCase();
    const store = loadStore();
    const pricingVersion = Math.max(1, Number(store.PRICING_VERSION || 1));
    const lastPriceUpdatedAt = store.LAST_PRICE_UPDATED_AT || new Date().toISOString();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const check = rawUrl ? validateAppsScriptUrl(rawUrl) : null;

    type NormalizedMechProduct = {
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
      pricingVersion: number;
      lastPriceUpdatedAt: string;
    };

    const localActive = (store.PRODUCTS || []).filter((p) => p.Status !== 'INACTIVE');
    let normalizedAll: NormalizedMechProduct[] = localActive.map((p) => {
      const mechPrice = Number(p.Mechanic_Price || 0);
      return {
        // Strictly strip Purchase_Price, margins, cost, and supplier info
        productId: p.Product_ID,
        productName: p.Product_Name,
        sku: p.SKU,
        category: p.Category || 'General',
        mrp: Number(p.MRP || 0),
        retailPrice: Number(p.Retail_Price || 0),
        mechanicPrice: mechPrice > 0 ? mechPrice : 0,
        mechanicPriceMissing: mechPrice <= 0,
        currentStock: Math.max(0, Math.floor(Number(p.Current_Stock ?? 0))),
        availabilityStatus: computeAvailability(Number(p.Current_Stock ?? 0), Number(p.Minimum_Stock ?? 0), p.Status),
        imageUrl: sanitizeImageUrl(p.Image_URL),
        pricingVersion: Number(p.Pricing_Version || pricingVersion),
        lastPriceUpdatedAt: p.Last_Price_Updated_At || lastPriceUpdatedAt,
      };
    });

    let resolvedSource: 'postgres_master' | 'google_sheets_mechanic' | 'postgres_master_synced' = 'postgres_master';
    const refreshRequested = req.query.refresh === '1' || req.query.refresh === 'true';

    // If PostgreSQL/store catalog is empty (e.g. fresh install connected only to Google Sheets) OR an active Sheet session wants stock refresh
    const isMechanicSession = req.user?.role === 'MECHANIC';
    const mechSession = check?.ok ? resolveActiveMechanicSession({ store, rawUrl, req }) : { active: false, token: '' };
    let sheetToken = mechSession.active ? mechSession.token : '';
    if (!sheetToken && check?.ok) {
      sheetToken = getCachedAppsScriptToken(
        check.url.toString(),
        'MECHANIC',
        req.user?.username,
        { allowOwnerFallback: !isMechanicSession && req.user?.role === 'OWNER' }
      );
    }
    if (isMechanicSession && sheetToken && extractAppsScriptTokenRole(sheetToken) === 'OWNER' && check?.ok) {
      invalidateCachedAppsScriptToken(check.url.toString(), req.user?.username, 'MECHANIC');
      sheetToken = '';
    }

    if (check?.ok && sheetToken && (normalizedAll.length === 0 || refreshRequested)) {
      try {
        let authData = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
          check.url,
          { action: 'getMechanicProducts', token: sheetToken, ...(refreshRequested ? { bypassCache: true } : {}) },
          normalizedAll.length > 0 ? 10000 : 25000
        );
        if (
          !(authData.ok === true || authData.success === true) &&
          authData.error &&
          /invalid (api )?action|unknown action/i.test(authData.error)
        ) {
          authData = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
            check.url,
            { action: 'products', token: sheetToken, ...(refreshRequested ? { bypassCache: true } : {}) },
            normalizedAll.length > 0 ? 10000 : 25000
          );
        }
        if ((authData.ok === true || authData.success === true) && Array.isArray(authData.products)) {
          const normKey = (s: string): string => s.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
          const pickRowField = (row: Record<string, unknown>, keys: string[]): unknown => {
            for (const k of keys) {
              if (row[k] !== undefined && row[k] !== null && String(row[k]).trim() !== '') return row[k];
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

          const sheetRows = authData.products
            .filter((p) => String(pickRowField(p, ['Status', 'status']) || 'ACTIVE').trim().toUpperCase() !== 'INACTIVE')
            .map((p): NormalizedMechProduct => {
              const stock = Math.max(0, Math.floor(parsePriceNum(pickRowField(p, ['Current_Stock', 'currentStock', 'current_stock', 'Current Stock'])) ?? 0));
              const minStock = Math.max(0, Math.floor(parsePriceNum(pickRowField(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock', 'Minimum Stock'])) ?? 0));
              const mechParsed = parsePriceNum(
                pickRowField(p, ['mechanicPrice', 'Mechanic_Price', 'mechanic_price', 'Mechanic Price', 'Workshop_Price', 'Wholesale_Price'])
              );
              const missing = Boolean(p.mechanicPriceMissing) || mechParsed === null || mechParsed <= 0;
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
                pricingVersion,
                lastPriceUpdatedAt,
              };
            });

          if (normalizedAll.length === 0) {
            normalizedAll = sheetRows;
            resolvedSource = 'google_sheets_mechanic';
          } else {
            // Preserve PostgreSQL approved prices while refreshing live stock counts from Sheets
            const sheetById = new Map<string, NormalizedMechProduct>();
            for (const sr of sheetRows) sheetById.set(sr.productId, sr);
            normalizedAll = normalizedAll.map((lp) => {
              const sr = sheetById.get(lp.productId);
              if (!sr) return lp;
              return {
                ...lp,
                currentStock: sr.currentStock,
                availabilityStatus: sr.availabilityStatus,
                imageUrl: lp.imageUrl || sr.imageUrl,
              };
            });
            resolvedSource = 'postgres_master_synced';
          }
          mechanicSheetCatalogCache = {
            urlKey: getNormalizedAppsScriptKey(check.url.toString()),
            fetchedAt: Date.now(),
            products: normalizedAll.map((p) => ({
              Product_ID: p.productId,
              Product_Name: p.productName,
              SKU: p.sku,
              Category: p.category,
              MRP: p.mrp,
              Retail_Price: p.retailPrice,
              Mechanic_Price: p.mechanicPrice,
              Purchase_Price: 0,
              Current_Stock: p.currentStock,
              Minimum_Stock: 0,
              Status: 'ACTIVE' as const,
              Image_URL: p.imageUrl,
            })),
          };
        }
      } catch {
        // Ignore transient Sheets errors when PostgreSQL/store already holds approved Mechanic prices
      }
    }

    if (normalizedAll.length === 0 && check?.ok && !sheetToken) {
      res.status(428).json({
        ok: false,
        sheetsAuthRequired: true,
        error:
          'No products loaded in database yet. Verify your Google Sheet Mechanic credentials or run Owner sync first.',
        products: [],
        categories: [],
        pricingVersion,
        lastPriceUpdatedAt,
      });
      return;
    }

    const filtered = normalizedAll
      .filter((p) => {
        if (!q) return true;
        return (
          p.productName.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          p.productId.toLowerCase().includes(q) ||
          p.category.toLowerCase().includes(q)
        );
      })
      .filter((p) => {
        if (category === 'all') return true;
        return p.category.trim().toLowerCase() === category;
      });

    const categories = Array.from(new Set(normalizedAll.map((p) => p.category || 'General')));
    const currentUserId = req.user?.userId || '';
    const currentUser = currentUserId ? store.USERS.find((u) => u.User_ID === currentUserId) : undefined;
    const mySales = currentUserId
      ? store.SALES.filter((s) => isFinalizedSale(s) && s.Buyer_Type === 'MECHANIC' && s.Buyer_User_ID === currentUserId)
      : [];
    const earnedPoints = mySales.reduce((acc, s) => acc + (s.Points_Earned || 0), 0);
    const totalSpend = mySales.reduce((acc, s) => acc + s.Total_Amount, 0);

    const monthKey = toMonthKey();
    const loyaltyStats = currentUserId ? getMechanicMonthlyEligibleStats(store, currentUserId, monthKey) : null;
    const walletSnapshot = currentUserId ? computeMechanicWalletSnapshot(store, currentUserId) : null;

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      source: resolvedSource,
      pricingVersion,
      lastPriceUpdatedAt,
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
      ...(loyaltyStats && walletSnapshot
        ? {
            loyaltySnapshot: {
              monthKey,
              monthlyPurchases: loyaltyStats.eligiblePurchaseTotal,
              currentSlabLabel: loyaltyStats.currentSlab?.label || 'No Slab Yet',
              invoiceDiscountPct: loyaltyStats.currentSlab?.invoiceDiscountPct ?? 0,
              monthEndRewardPct: loyaltyStats.currentSlab?.monthEndRewardPct ?? 0,
              nextSlabLabel: loyaltyStats.nextSlab?.label || null,
              amountToNextSlab: loyaltyStats.amountToNextSlab,
              progressPct: loyaltyStats.progressPct,
              spendableWalletBalance: walletSnapshot.spendableBalance,
            },
          }
        : {}),
    });
  });

  app.get('/api/mechanic/sheets-auth/status', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    let session = resolveActiveMechanicSession({ store, rawUrl, req });
    if (session.expired) {
      res.json({
        ok: true,
        connected: false,
        expired: true,
        username: session.username,
        role: '',
        expiresAt: session.expiresAt,
        appsScriptUrl: session.appsScriptUrl || rawUrl,
        verifiedRemotely: false,
      });
      return;
    }

    let verifiedRemotely = false;
    if (session.active && session.token && (req.query.verify === '1' || req.query.verify === 'true')) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        try {
          const vResp = await callAppsScript<{ valid?: boolean; error?: string }>(
            check.url,
            { action: 'verifySession', token: session.token, expectedRole: 'MECHANIC' },
            10000
          );
          if ((vResp.ok || vResp.success) && vResp.valid !== false) {
            verifiedRemotely = true;
          } else if (
            vResp.error &&
            /expired|invalid.*token|inactive|mismatch|unauthorized|authentication required|access denied/i.test(
              vResp.error
            )
          ) {
            markPersistedAppsScriptSessionExpired({
              storePath: STORE_PATH,
              loadLatestStore: loadStore,
              rawUrl: check.url.toString(),
              username: session.username,
              role: 'MECHANIC',
            });
            session = resolveActiveMechanicSession({ store: loadStore(), rawUrl, req });
          }
        } catch {
          // Transient outage preserves local persisted session status
        }
      }
    }

    res.json({
      ok: true,
      connected: Boolean(session.active && session.token),
      expired: session.expired,
      username: session.username,
      role: session.role || 'MECHANIC',
      expiresAt: session.expiresAt,
      appsScriptUrl: session.appsScriptUrl || rawUrl,
      verifiedRemotely,
    });
  });

  app.delete('/api/mechanic/sheets-auth', requireAuth(['MECHANIC', 'OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (rawUrl) {
      invalidateCachedAppsScriptToken(rawUrl, req.user?.username, 'MECHANIC');
    } else {
      clearPersistedAppsScriptTokens({
        storePath: STORE_PATH,
        loadLatestStore: loadStore,
        role: 'MECHANIC',
        username: req.user?.username,
      });
    }
    res.json({ ok: true, connected: false });
  });

  app.post('/api/mechanic/sheets-auth', requireAuth(['MECHANIC', 'OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const rawSheetIdentifier = cleanAuthInput(req.body?.username || req.user?.username || '');
    const sheetUsername = rawSheetIdentifier.toLowerCase();
    const sheetPassword = String(req.body?.password ?? '');
    const isMechanicSession = req.user?.role === 'MECHANIC';
    const identifierKind: 'username' | 'phone' = isAuthPhoneInput(rawSheetIdentifier) ? 'phone' : 'username';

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
      res.status(400).json({
        ok: false,
        sheetsAuthError: true,
        error: 'Google Sheets USERS username (or 10-digit Phone) and password are required.',
      });
      return;
    }

    try {
      let loginResp = await callAppsScript<{
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        version?: string;
        reasonCode?: string;
        user?: { userId?: string; username?: string; fullName?: string; role?: string };
        error?: string;
      }>(
        check.url,
        {
          action: isMechanicSession ? 'mechanicLogin' : 'login',
          username: rawSheetIdentifier,
          password: sheetPassword,
          ...(isMechanicSession ? { expectedRole: 'MECHANIC' } : {}),
          skipProducts: true,
        },
        30000
      );
      if (
        isMechanicSession &&
        !(loginResp.ok || loginResp.success) &&
        typeof loginResp.error === 'string' &&
        /invalid (api )?action|unknown action/i.test(loginResp.error)
      ) {
        loginResp = await callAppsScript<{
          token?: string;
          sessionToken?: string;
          accessToken?: string;
          version?: string;
          reasonCode?: string;
          user?: { userId?: string; username?: string; fullName?: string; role?: string };
          error?: string;
        }>(
          check.url,
          {
            action: 'login',
            username: rawSheetIdentifier,
            password: sheetPassword,
            expectedRole: 'MECHANIC',
            skipProducts: true,
          },
          30000
        );
      }

      const token = String(loginResp.token || loginResp.sessionToken || loginResp.accessToken || '').trim();
      const verifiedRole = String(loginResp.user?.role || '').trim().toUpperCase();
      const embeddedRole = extractAppsScriptTokenRole(token);
      const remoteVersion = String(loginResp.version || '').trim();

      if (!(loginResp.ok === true || loginResp.success === true) || !token) {
        const baseErr =
          loginResp.error ||
          'Google Sheets USERS authentication failed. Verify the active username/10-digit phone and password.';
        const statusCode = /portal|access denied|role|inactive|disabled|deactivated/i.test(baseErr) ? 403 : 401;
        logServerAuthDiagnostic('warn', {
          endpoint: '/api/mechanic/sheets-auth',
          outcome: 'REJECTED',
          reasonCode: String(loginResp.reasonCode || 'SHEET_REJECTED').trim(),
          credentialSource: 'GOOGLE_SHEETS_USERS',
          expectedRole: isMechanicSession ? 'MECHANIC' : '',
          identifierKind,
          sheetReachable: true,
          appsScriptVersion: remoteVersion || undefined,
        });
        res.status(statusCode).json({
          ok: false,
          sheetsAuthError: true,
          ...(remoteVersion ? { appsScriptVersion: remoteVersion } : {}),
          error:
            remoteVersion && remoteVersion !== '4.2'
              ? `${baseErr} Deployed Apps Script is v${remoteVersion} (latest is v4.2).`
              : baseErr,
        });
        return;
      }

      if (isMechanicSession) {
        if ((verifiedRole && verifiedRole !== 'MECHANIC') || (embeddedRole && embeddedRole !== 'MECHANIC')) {
          logServerAuthDiagnostic('warn', {
            endpoint: '/api/mechanic/sheets-auth',
            outcome: 'REJECTED',
            reasonCode: 'ROLE_MISMATCH',
            credentialSource: 'GOOGLE_SHEETS_USERS',
            expectedRole: 'MECHANIC',
            identifierKind,
            sheetReachable: true,
          });
          res.status(403).json({
            ok: false,
            sheetsAuthError: true,
            error: 'Mechanic sessions cannot use Owner or Staff accounts/tokens. Sign in with an active MECHANIC account from Google Sheets USERS.',
          });
          return;
        }
      } else if (verifiedRole && verifiedRole !== 'MECHANIC' && verifiedRole !== 'OWNER') {
        res.status(403).json({
          ok: false,
          sheetsAuthError: true,
          error: 'Google Sheet account does not have Mechanic or Owner access.',
        });
        return;
      }

      const persistedRole: 'OWNER' | 'MECHANIC' =
        !isMechanicSession && verifiedRole === 'OWNER' ? 'OWNER' : 'MECHANIC';
      const verifiedSheetUser = String(loginResp.user?.username || sheetUsername).trim().toLowerCase();

      cacheAppsScriptToken(check.url.toString(), req.user?.username || verifiedSheetUser, persistedRole, token);
      if (req.user?.username && req.user.username.toLowerCase() !== verifiedSheetUser) {
        cacheAppsScriptToken(check.url.toString(), verifiedSheetUser, persistedRole, token);
      }

      // Immediately verify getMechanicProducts works with the new token (graceful fallback to v4.0 POST products)
      let mechProdsResp = await callAppsScript<{
        products?: Array<Record<string, unknown>>;
        total?: number;
        error?: string;
      }>(check.url, { action: 'getMechanicProducts', token, bypassCache: true }, 30000);
      if (
        !(mechProdsResp.ok === true || mechProdsResp.success === true) &&
        mechProdsResp.error &&
        /invalid (api )?action|unknown action/i.test(mechProdsResp.error)
      ) {
        mechProdsResp = await callAppsScript<{
          products?: Array<Record<string, unknown>>;
          total?: number;
          error?: string;
        }>(check.url, { action: 'products', token, bypassCache: true }, 30000);
      }

      if (!(mechProdsResp.ok === true || mechProdsResp.success === true) || !Array.isArray(mechProdsResp.products)) {
        res.status(502).json({
          ok: false,
          sheetsAuthError: false,
          connected: true,
          error:
            mechProdsResp.error ||
            'Google Sheets Mechanic login succeeded, but loading Mechanic Rates failed. Click Retry Connection.',
        });
        return;
      }

      const withMechanicPrice = mechProdsResp.products.filter((row) => {
        const val = row.Mechanic_Price ?? row.mechanicPrice ?? row.mechanic_price ?? 0;
        const num = typeof val === 'number' ? val : Number(String(val).replace(/[₹,\s]/g, ''));
        return Number.isFinite(num) && num > 0;
      }).length;

      res.json({
        ok: true,
        connected: true,
        username: req.user?.username || verifiedSheetUser,
        sheetUsername: verifiedSheetUser,
        role: persistedRole,
        expiresAt: extractAppsScriptTokenExpiry(token),
        totalProducts: mechProdsResp.products.length,
        withMechanicPrice,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        sheetsAuthError: false,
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
      if (!isFinalizedSale(s) || s.Buyer_Type !== 'MECHANIC') continue;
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

    let orderProducts = store.PRODUCTS;
    let sheetFetchError = '';
    if (rawItems.length > 0) {
      const requestedIds = rawItems
        .map((r: { productId?: unknown; quantity?: unknown }) => String(r?.productId || '').trim())
        .filter(Boolean);
      const matchesCatalogProduct = (list: ProductRecord[], pid: string) =>
        list.some((p) => (p.Product_ID === pid || (p.SKU && p.SKU === pid)) && p.Status === 'ACTIVE');
      const missingInLocal = requestedIds.some((pid: string) => !matchesCatalogProduct(orderProducts, pid));
      if (missingInLocal && store.SETTINGS.appsScriptUrl) {
        const sheetCheck = validateAppsScriptUrl(String(store.SETTINGS.appsScriptUrl || '').trim());
        if (sheetCheck.ok) {
          const urlKey = getNormalizedAppsScriptKey(sheetCheck.url.toString());
          if (
            publicSheetCatalogCache &&
            publicSheetCatalogCache.urlKey === urlKey &&
            Date.now() - publicSheetCatalogCache.fetchedAt <= ORDER_CATALOG_CACHE_TTL_MS
          ) {
            orderProducts = publicSheetCatalogCache.products;
          }
          const stillMissingAfterCache = requestedIds.some(
            (pid: string) => !matchesCatalogProduct(orderProducts, pid)
          );
          if (stillMissingAfterCache) {
            try {
              const sheetResp = await callAppsScriptGet<{ products?: Array<Record<string, unknown>> }>(
                sheetCheck.url,
                'products',
                {},
                25000
              );
              if ((sheetResp.success === true || sheetResp.ok === true) && Array.isArray(sheetResp.products)) {
                const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
                const normalizedSheet = sheetResp.products
                  .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
                  .filter((p): p is ProductRecord => p !== null);
                if (normalizedSheet.length > 0) {
                  orderProducts = normalizedSheet;
                  publicSheetCatalogCache = {
                    urlKey,
                    fetchedAt: Date.now(),
                    products: normalizedSheet.map((p) => ({ ...p, Mechanic_Price: 0, Purchase_Price: 0 })),
                  };
                }
              } else {
                sheetFetchError = sheetResp.error || 'Apps Script did not return products.';
              }
            } catch (err) {
              sheetFetchError = err instanceof Error ? err.message : 'Unable to reach Google Sheets.';
            }
          }
        }
      }
    }

    for (const raw of rawItems) {
      const pid = String(raw?.productId || '').trim();
      const qty = Math.floor(Number(raw?.quantity || 0));
      if (!pid || qty <= 0) continue;
      const prod = orderProducts.find((p) => (p.Product_ID === pid || (p.SKU && p.SKU === pid)) && p.Status === 'ACTIVE');
      if (!prod) {
        if (orderProducts.length === 0 && sheetFetchError) {
          res.status(502).json({
            ok: false,
            error: `Unable to verify spare part ${pid} with Google Sheets (${sheetFetchError}). Please try again.`,
          });
          return;
        }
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
    void mirrorOrderToPostgres(order);
    const sheetSynced = await syncOrderToAppsScript(store, order);

    res.json({
      ok: true,
      sheetSynced,
      order: {
        orderNo: order.Order_No,
        itemsCount: order.Items.length,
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

    let orderProducts = store.PRODUCTS;
    let mechFetchError = '';
    if (rawItems.length > 0) {
      const requestedIds = rawItems
        .map((r: { productId?: unknown; quantity?: unknown }) => String(r?.productId || '').trim())
        .filter(Boolean);
      const matchesCatalogProduct = (list: ProductRecord[], pid: string) =>
        list.some((p) => (p.Product_ID === pid || (p.SKU && p.SKU === pid)) && p.Status === 'ACTIVE');
      const missingInLocal = requestedIds.some((pid: string) => !matchesCatalogProduct(orderProducts, pid));
      if (missingInLocal && store.SETTINGS.appsScriptUrl) {
        const sheetCheck = validateAppsScriptUrl(String(store.SETTINGS.appsScriptUrl || '').trim());
        if (sheetCheck.ok) {
          const urlKey = getNormalizedAppsScriptKey(sheetCheck.url.toString());
          if (
            mechanicSheetCatalogCache &&
            mechanicSheetCatalogCache.urlKey === urlKey &&
            Date.now() - mechanicSheetCatalogCache.fetchedAt <= ORDER_CATALOG_CACHE_TTL_MS
          ) {
            orderProducts = mechanicSheetCatalogCache.products;
          }
          const stillMissingAfterCache = requestedIds.some(
            (pid: string) => !matchesCatalogProduct(orderProducts, pid)
          );
          if (stillMissingAfterCache) {
            const mechToken = getCachedAppsScriptToken(
              sheetCheck.url.toString(),
              req.user?.role === 'OWNER' ? 'OWNER' : 'MECHANIC',
              req.user?.username,
              { allowOwnerFallback: req.user?.role === 'OWNER' }
            );
            if (mechToken) {
              try {
                const sheetResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
                  sheetCheck.url,
                  { action: req.user?.role === 'OWNER' ? 'getOwnerProducts' : 'getMechanicProducts', token: mechToken },
                  25000
                );
                if ((sheetResp.success === true || sheetResp.ok === true) && Array.isArray(sheetResp.products)) {
                  const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
                  const normalizedSheet = sheetResp.products
                    .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
                    .filter((p): p is ProductRecord => p !== null);
                  if (normalizedSheet.length > 0) {
                    orderProducts = normalizedSheet;
                    mechanicSheetCatalogCache = {
                      urlKey,
                      fetchedAt: Date.now(),
                      products: normalizedSheet.map((p) => ({ ...p, Purchase_Price: 0 })),
                    };
                  }
                } else {
                  mechFetchError = sheetResp.error || 'Google Sheets did not return Mechanic products.';
                }
              } catch (err) {
                mechFetchError = err instanceof Error ? err.message : 'Unable to reach Google Sheets.';
              }
            } else {
              mechFetchError = 'Google Sheets Mechanic session is not active on this server.';
            }
          }
        }
      }
    }

    for (const raw of rawItems) {
      const pid = String(raw?.productId || '').trim();
      const qty = Math.floor(Number(raw?.quantity || 0));
      if (!pid || qty <= 0) continue;
      const prod = orderProducts.find((p) => (p.Product_ID === pid || (p.SKU && p.SKU === pid)) && p.Status === 'ACTIVE');
      if (!prod) {
        if (orderProducts.length === 0 && mechFetchError) {
          res.status(502).json({
            ok: false,
            error: `Unable to verify spare part ${pid} with Google Sheets (${mechFetchError}). Please try again.`,
          });
          return;
        }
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
    void mirrorOrderToPostgres(order);
    const sheetSynced = await syncOrderToAppsScript(store, order);

    res.json({
      ok: true,
      sheetSynced,
      order: {
        orderNo: order.Order_No,
        itemsCount: order.Items.length,
        totalAmount: order.Total_Amount,
        estimatedPoints: order.Estimated_Points,
        status: order.Status,
      },
    });
  });

  async function syncOrderToAppsScript(store: StoreData, order: OrderRequestRecord): Promise<boolean> {
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (!rawUrl) return false;
    const sheetCheck = validateAppsScriptUrl(rawUrl);
    if (!sheetCheck.ok) return false;
    try {
      const resp = await callAppsScript<{ orderId?: string }>(
        sheetCheck.url,
        {
          action: 'saveOrder',
          order: {
            Order_ID: order.Order_ID,
            Order_No: order.Order_No,
            Date: order.Date,
            Buyer_Type: order.Buyer_Type,
            Buyer_Name: order.Buyer_Name,
            Contact_Phone: order.Contact_Phone,
            Buyer_User_ID: order.Buyer_User_ID || '',
            Customer_Code: order.Customer_Code || '',
            Request_Kind: order.Request_Kind,
            Search_Query: order.Search_Query || '',
            Notes: order.Notes,
            Items: order.Items,
            Total_Amount: order.Total_Amount,
            Estimated_Points: order.Estimated_Points,
            Status: order.Status,
          },
        },
        10000
      );
      return Boolean(resp && (resp.ok === true || resp.success === true) && resp.verified !== false);
    } catch {
      return false;
    }
  }

  function normalizeSheetOrderRecord(raw: Record<string, unknown>): OrderRequestRecord | null {
    return normalizeCanonicalOrderRecord(raw);
  }

  app.get('/api/owner/orders', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (rawUrl) {
      const sheetCheck = validateAppsScriptUrl(rawUrl);
      if (sheetCheck.ok) {
        let ownerToken = getCachedAppsScriptToken(sheetCheck.url.toString(), 'OWNER', req.user?.username, {
          allowOwnerFallback: true,
        });
        if (!ownerToken) {
          ownerToken = await tryEnvAppsScriptOwnerAutoAuth(sheetCheck.url);
        }
        if (ownerToken) {
          try {
            const sheetResp = await callAppsScript<{ orders?: Array<Record<string, unknown>> }>(
              sheetCheck.url,
              { action: 'getOrders', token: ownerToken },
              12000
            );
            if ((sheetResp.ok === true || sheetResp.success === true) && Array.isArray(sheetResp.orders)) {
              const seenIds = new Set<string>();
              const merged: OrderRequestRecord[] = [];
              for (const localOrd of normalizeCanonicalOrderList(store.ORDERS)) {
                const key = (localOrd.Order_No || localOrd.Order_ID).trim();
                if (key && !seenIds.has(key)) {
                  seenIds.add(key);
                  merged.push(localOrd);
                }
              }
              let addedFromSheet = false;
              for (const rawOrd of sheetResp.orders) {
                const parsed = normalizeSheetOrderRecord(rawOrd);
                if (!parsed) continue;
                const key = (parsed.Order_No || parsed.Order_ID).trim();
                if (!seenIds.has(key)) {
                  seenIds.add(key);
                  merged.push(parsed);
                  addedFromSheet = true;
                }
              }
              merged.sort((a, b) => new Date(b.Date).getTime() - new Date(a.Date).getTime());
              if (addedFromSheet) {
                store.ORDERS = merged;
                saveStore(store);
              }
            }
          } catch {
            // Non-fatal if older Code.gs does not have getOrders yet
          }
        }
      }
    }

    res.json({
      ok: true,
      orders: normalizeCanonicalOrderList(store.ORDERS),
      customerSearches: store.CUSTOMER_SEARCHES,
    });
  });

  app.patch('/api/owner/orders/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const targetId = String(req.params.id || '').trim();
    const order = store.ORDERS.find((o) => o && (o.Order_ID === targetId || o.Order_No === targetId));
    if (!order) {
      res.status(404).json({ ok: false, error: 'Order message not found.' });
      return;
    }
    const nextStatus = String(req.body?.status || '').trim().toUpperCase();
    if (!['NEW', 'PENDING', 'CONFIRMED', 'PROCESSING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'].includes(nextStatus)) {
      res.status(400).json({ ok: false, error: 'Invalid order status.' });
      return;
    }
    order.Status = nextStatus as OrderRequestRecord['Status'];
    order.Updated_At = new Date().toISOString();
    const canonicalOrder = normalizeCanonicalOrderRecord(order) || order;
    saveStore(store);
    void mirrorOrderToPostgres(canonicalOrder);

    let sheetSynced = false;
    let sheetSyncError = '';
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    if (rawUrl) {
      const sheetCheck = validateAppsScriptUrl(rawUrl);
      if (sheetCheck.ok) {
        let ownerToken = getCachedAppsScriptToken(sheetCheck.url.toString(), 'OWNER', req.user?.username, {
          allowOwnerFallback: true,
        });
        if (!ownerToken) {
          ownerToken = await tryEnvAppsScriptOwnerAutoAuth(sheetCheck.url);
        }
        if (ownerToken) {
          try {
            const syncResp = await callAppsScript(
              sheetCheck.url,
              {
                action: 'updateOrderStatus',
                token: ownerToken,
                orderId: canonicalOrder.Order_ID,
                orderNo: canonicalOrder.Order_No,
                status: nextStatus,
              },
              10000
            );
            if ((syncResp.ok || syncResp.success) && syncResp.verified !== false) {
              sheetSynced = true;
            } else {
              sheetSyncError = syncResp.error || 'Google Sheets order status update could not be verified.';
            }
          } catch (err) {
            sheetSyncError = err instanceof Error ? err.message : 'Google Sheets order status sync failed.';
          }
        }
      }
    }

    res.json({ ok: true, sheetSynced, ...(sheetSyncError ? { sheetSyncError } : {}), order: canonicalOrder });
  });

  app.delete('/api/owner/orders/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const orderId = String(req.params.id || '').trim();
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const actor = req.user?.username || 'OWNER';
    const removed = await withStoreTransaction((store) => {
      if (!Array.isArray(store.ORDERS)) return null;
      const idx = store.ORDERS.findIndex((o) => o && (o.Order_ID === orderId || o.Order_No === orderId));
      if (idx === -1) return null;
      const [ord] = store.ORDERS.splice(idx, 1);
      archiveToRecycleBin(store, {
        entityType: 'ORDER',
        id: ord.Order_ID,
        label: `${ord.Order_No || ord.Order_ID} · ${ord.Buyer_Name || ''}`,
        sublabel: `${ord.Status} · ${ord.Contact_Phone || ''}`,
        deletedAt: new Date().toISOString(),
        deletedBy: actor,
        deletionReason: reason,
        amount: Number(ord.Total_Amount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: ord as unknown as Record<string, unknown>,
      });
      return ord;
    });
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Order record not found.' });
      return;
    }
    await softDeleteEntityInPostgres('ORDER', removed.Order_ID, actor, reason);
    logErpAuditEvent({
      eventType: 'ORDER_SOFT_DELETED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: removed.Order_ID,
      previousValues: { Order_No: removed.Order_No, Status: removed.Status, Total_Amount: removed.Total_Amount },
      extra: { reason },
    });
    res.json({ ok: true, deletedOrderId: removed.Order_ID });
  });

  app.delete('/api/owner/search-leads', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const previousCount = Array.isArray(store.CUSTOMER_SEARCHES) ? store.CUSTOMER_SEARCHES.length : 0;
    store.CUSTOMER_SEARCHES = [];
    saveStore(store);
    logErpAuditEvent({
      eventType: 'SEARCH_LEADS_CLEARED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      previousValues: { count: previousCount },
    });
    res.json({ ok: true, clearedCount: previousCount });
  });

  /* ---------- OWNER ROUTES ---------- */

  app.get('/api/owner/dashboard', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const liveProducts: ProductRecord[] = store.PRODUCTS;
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
      if (!isFinalizedSale(s)) continue;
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

    const getEffectiveProductCost = (p: ProductRecord, st: StoreData) => {
      if (Number(p.Purchase_Price || 0) > 0) return Number(p.Purchase_Price);
      const pur = st.PURCHASES.find(
        (pr: any) => pr.Product_ID === p.Product_ID || (pr.SKU && p.SKU && pr.SKU.toLowerCase() === p.SKU.toLowerCase())
      );
      if (pur && Number(pur.Purchase_Price || 0) > 0) return Number(pur.Purchase_Price);
      if (pur && Number(pur.Total_Amount || 0) > 0 && Number(pur.Quantity || 0) > 0) {
        return Number(pur.Total_Amount) / Number(pur.Quantity);
      }
      if (Number(p.Retail_Price || 0) > 0) return Number(p.Retail_Price) * 0.65;
      if (Number(p.MRP || 0) > 0) return Number(p.MRP) * 0.6;
      return 100;
    };

    const totalUnits = liveProducts.reduce((acc, p) => acc + p.Current_Stock, 0);
    const stockCostValue = liveProducts.reduce((acc, p) => acc + p.Current_Stock * getEffectiveProductCost(p, store), 0);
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
        totalSalesCount: store.SALES.filter(isFinalizedSale).length,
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
    const getEffectiveProductCostForAccounting = (p: ProductRecord, st: StoreData) => {
      if (Number(p.Purchase_Price || 0) > 0) return Number(p.Purchase_Price);
      const pur = st.PURCHASES.find(
        (pr: any) => pr.Product_ID === p.Product_ID || (pr.SKU && p.SKU && pr.SKU.toLowerCase() === p.SKU.toLowerCase())
      );
      if (pur && Number(pur.Purchase_Price || 0) > 0) return Number(pur.Purchase_Price);
      if (pur && Number(pur.Total_Amount || 0) > 0 && Number(pur.Quantity || 0) > 0) {
        return Number(pur.Total_Amount) / Number(pur.Quantity);
      }
      if (Number(p.Retail_Price || 0) > 0) return Number(p.Retail_Price) * 0.65;
      if (Number(p.MRP || 0) > 0) return Number(p.MRP) * 0.6;
      return 100;
    };
    const costByProductId = new Map<string, number>();
    for (const p of liveProducts) {
      costByProductId.set(p.Product_ID, getEffectiveProductCostForAccounting(p, store));
    }

    type VoucherType =
      | 'SALE'
      | 'PURCHASE'
      | 'EXPENSE'
      | 'CREDIT_SETTLEMENT'
      | 'INVOICE_DISCOUNT'
      | 'WALLET_CREDIT'
      | 'WALLET_REDEMPTION'
      | 'CREDIT_NOTE'
      | 'WALLET_ADJUSTMENT';

    interface DayBookEntry {
      id: string;
      date: string;
      voucherType: VoucherType;
      reference: string;
      partyName: string;
      mode: string;
      creditAmount: number;
      debitAmount: number;
      notes: string;
    }
    const dayBook: DayBookEntry[] = [];

    let grossSalesBeforeDiscount = 0;
    let invoiceDiscountsAllowed = 0;
    let totalRevenue = 0;
    let cashSalesTotal = 0;
    let upiSalesTotal = 0;
    let creditPendingTotal = 0;
    let creditSettledTotal = 0;
    let totalPointsIssued = 0;

    const finalizedSaleIds = new Set<string>();
    for (const s of store.SALES) {
      if (!isFinalizedSale(s)) continue;
      finalizedSaleIds.add(s.Sale_ID);
      const amt = Number(s.Total_Amount || 0);
      const walletUsed = Number(s.Wallet_Redeemed_Amount || 0);
      const invDisc = Number(s.Invoice_Discount_Amount || 0);
      const grossAmt = Number(s.Gross_Amount ?? (amt + walletUsed + invDisc));
      const recognizedRevenue = Number(s.Subtotal ?? (amt + walletUsed));

      grossSalesBeforeDiscount = roundCurrency(grossSalesBeforeDiscount + grossAmt, 2);
      invoiceDiscountsAllowed = roundCurrency(invoiceDiscountsAllowed + invDisc, 2);
      totalRevenue = roundCurrency(totalRevenue + recognizedRevenue, 2);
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
        notes:
          invDisc > 0 || walletUsed > 0
            ? `${s.Payment_Mode} sale (Disc ₹${invDisc.toFixed(2)}, Wallet ₹${walletUsed.toFixed(2)})`
            : mode === 'CREDIT'
              ? `Credit (${s.Credit_Status || 'PENDING'})`
              : `${s.Payment_Mode} sale`,
      });

      if (invDisc > 0) {
        dayBook.push({
          id: `DISC-${s.Sale_ID}`,
          date: s.Date,
          voucherType: 'INVOICE_DISCOUNT',
          reference: s.Invoice_No,
          partyName: s.Buyer_Name,
          mode: s.Applied_Slab_Label || 'SLAB_DISCOUNT',
          creditAmount: 0,
          debitAmount: invDisc,
          notes: `Automatic ${Number(s.Invoice_Discount_Pct || 0)}% slab discount on invoice ${s.Invoice_No}`,
        });
      }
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

    // Track Mechanic Loyalty & Wallet Ledger entries in Accounting
    let mechanicMonthEndRewardExpense = 0;
    let walletRedemptionsUsed = 0;
    let manualAdjustmentCredits = 0;
    let manualAdjustmentDebits = 0;
    let creditNotesIssuedTotal = 0;

    for (const le of store.MECHANIC_REWARD_LEDGER || []) {
      if (le.status !== 'COMPLETED') continue;
      const amt = roundCurrency(Number(le.amount || 0), 2);
      if (le.entryType === 'MONTHLY_REWARD_CREDIT' && le.direction === 'CREDIT') {
        mechanicMonthEndRewardExpense = roundCurrency(mechanicMonthEndRewardExpense + amt, 2);
        dayBook.push({
          id: le.ledgerId,
          date: le.createdAt,
          voucherType: 'WALLET_CREDIT',
          reference: le.referenceId || le.monthKey || le.ledgerId,
          partyName: le.mechanicName || le.mechanicUserId,
          mode: 'WALLET_CREDIT',
          creditAmount: 0,
          debitAmount: amt,
          notes: le.notes || `Month-end loyalty reward credited (${le.monthKey})`,
        });
      } else if (le.entryType === 'WALLET_REDEMPTION' && le.direction === 'DEBIT') {
        walletRedemptionsUsed = roundCurrency(walletRedemptionsUsed + amt, 2);
        dayBook.push({
          id: le.ledgerId,
          date: le.createdAt,
          voucherType: 'WALLET_REDEMPTION',
          reference: le.referenceId || le.ledgerId,
          partyName: le.mechanicName || le.mechanicUserId,
          mode: 'WALLET',
          creditAmount: amt,
          debitAmount: 0,
          notes: le.notes || 'Reward wallet redeemed against invoice',
        });
      } else if (le.entryType === 'MANUAL_ADJUSTMENT') {
        if (le.direction === 'CREDIT') {
          manualAdjustmentCredits = roundCurrency(manualAdjustmentCredits + amt, 2);
        } else {
          manualAdjustmentDebits = roundCurrency(manualAdjustmentDebits + amt, 2);
        }
        dayBook.push({
          id: le.ledgerId,
          date: le.createdAt,
          voucherType: 'WALLET_ADJUSTMENT',
          reference: le.referenceId || le.ledgerId,
          partyName: le.mechanicName || le.mechanicUserId,
          mode: le.direction,
          creditAmount: le.direction === 'DEBIT' ? amt : 0,
          debitAmount: le.direction === 'CREDIT' ? amt : 0,
          notes: le.notes || `Manual wallet ${le.direction.toLowerCase()} adjustment`,
        });
      }
    }

    for (const st of store.MECHANIC_REWARD_SETTLEMENTS || []) {
      if (st.settlementMethod === 'CREDIT_NOTE' && (st.status === 'SETTLED' || st.status === 'APPROVED')) {
        const amt = roundCurrency(Number(st.amount || 0), 2);
        creditNotesIssuedTotal = roundCurrency(creditNotesIssuedTotal + amt, 2);
        mechanicMonthEndRewardExpense = roundCurrency(mechanicMonthEndRewardExpense + amt, 2);
        dayBook.push({
          id: st.settlementId,
          date: st.approvedAt,
          voucherType: 'CREDIT_NOTE',
          reference: st.creditNoteNumber || st.settlementId,
          partyName: st.mechanicName,
          mode: 'CREDIT_NOTE',
          creditAmount: 0,
          debitAmount: amt,
          notes: st.notes || `Credit Note (${st.creditNoteNumber || 'GST Rebate'}) for ${st.monthKey}`,
        });
      }
    }

    // Active Reward Wallet Liability across all mechanics
    let rewardWalletLiability = 0;
    for (const u of store.USERS) {
      if (u.Role !== 'MECHANIC') continue;
      rewardWalletLiability = roundCurrency(
        rewardWalletLiability + computeMechanicWalletSnapshot(store, u.User_ID).availableBalance,
        2
      );
    }

    // Pending month-end reward estimate for current month (unapproved liability visibility)
    const currentMonthTable = buildOwnerMonthlyLoyaltyTable(store, toMonthKey());
    const pendingMonthEndRewardEstimate = currentMonthTable.summary.totalPendingRewards;

    // Operating expenses (persisted in PostgreSQL + local store; excludes stock purchases & invoice discounts)
    const pgExpenses = await listExpensesFromPostgres();
    const mergedExpensesMap = new Map<string, NonNullable<StoreData['EXPENSES']>[number]>();
    for (const e of store.EXPENSES || []) mergedExpensesMap.set(e.expenseId, e);
    for (const e of pgExpenses) mergedExpensesMap.set(e.expenseId, e);
    let totalOperatingExpenses = 0;
    let staffIncentivesExpense = 0;
    let cashExpensesPaid = 0;
    let bankUpiCardExpensesPaid = 0;
    for (const exp of mergedExpensesMap.values()) {
      if (exp.status !== 'RECORDED') continue;
      const amt = roundCurrency(Number(exp.amount || 0), 2);
      totalOperatingExpenses = roundCurrency(totalOperatingExpenses + amt, 2);
      if (exp.category === 'STAFF_INCENTIVE') {
        staffIncentivesExpense = roundCurrency(staffIncentivesExpense + amt, 2);
      }
      if (exp.paymentMode === 'CASH') cashExpensesPaid = roundCurrency(cashExpensesPaid + amt, 2);
      else bankUpiCardExpensesPaid = roundCurrency(bankUpiCardExpensesPaid + amt, 2);
      dayBook.push({
        id: exp.expenseId,
        date: exp.expenseDate || exp.createdAt,
        voucherType: 'EXPENSE',
        reference: exp.referenceNo || exp.expenseId,
        partyName: exp.vendorName || exp.category,
        mode: exp.paymentMode,
        creditAmount: 0,
        debitAmount: amt,
        notes: exp.notes || `${exp.category} expense (${exp.paymentMode})`,
      });
    }

    dayBook.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    let cogs = 0;
    for (const item of store.SALE_ITEMS) {
      if (!finalizedSaleIds.has(item.Sale_ID)) continue;
      const unitCost = costByProductId.get(item.Product_ID) ?? 0;
      cogs += Number(item.Quantity || 0) * unitCost;
    }
    cogs = roundCurrency(cogs, 2);
    const grossProfit = roundCurrency(totalRevenue - cogs, 2);
    const loyaltyPointsLiability = roundCurrency(
      totalPointsIssued * Number(store.SETTINGS.pointValueInr ?? 1),
      2
    );
    const manualWalletAdjustmentExpense = roundCurrency(manualAdjustmentCredits - manualAdjustmentDebits, 2);
    const totalLoyaltyExpense = roundCurrency(
      loyaltyPointsLiability + mechanicMonthEndRewardExpense + Math.max(0, manualWalletAdjustmentExpense),
      2
    );
    const netOperatingProfit = roundCurrency(grossProfit - totalLoyaltyExpense - totalOperatingExpenses, 2);

    // Balance Sheet components (strict double-entry equality guaranteed)
    const cashAndBankReceipts = roundCurrency(
      Math.max(0, cashSalesTotal + upiSalesTotal + creditSettledTotal - cashExpensesPaid - bankUpiCardExpensesPaid),
      2
    );
    const accountsReceivable = roundCurrency(creditPendingTotal, 2);
    const closingInventoryCost = roundCurrency(
      store.PRODUCTS.reduce(
        (acc, p) => acc + Number(p.Current_Stock || 0) * getEffectiveProductCostForAccounting(p, store),
        0
      ),
      2
    );
    const closingInventoryRetail = roundCurrency(
      store.PRODUCTS.reduce(
        (acc, p) => acc + Number(p.Current_Stock || 0) * Number(p.Retail_Price || 0),
        0
      ),
      2
    );
    const totalAssets = roundCurrency(cashAndBankReceipts + accountsReceivable + closingInventoryCost, 2);
    const creditNoteLiability = creditNotesIssuedTotal;
    const totalLiabilities = roundCurrency(loyaltyPointsLiability + rewardWalletLiability + creditNoteLiability, 2);
    const ownerCapitalAndRetained = roundCurrency(totalAssets - totalLiabilities, 2);
    const totalLiabilitiesAndEquity = roundCurrency(totalLiabilities + ownerCapitalAndRetained, 2);

    res.json({
      ok: true,
      dayBook,
      profitAndLoss: {
        grossSalesBeforeDiscount,
        invoiceDiscountsAllowed,
        netSalesAfterDiscount: totalRevenue,
        totalRevenue,
        cogs,
        grossProfit,
        grossMarginPct: totalRevenue > 0 ? Number(((grossProfit / totalRevenue) * 100).toFixed(1)) : 0,
        totalPurchasesSpend,
        totalOperatingExpenses,
        staffIncentivesExpense,
        cashExpensesPaid,
        bankUpiCardExpensesPaid,
        loyaltyLiability: totalLoyaltyExpense,
        loyaltyPointsLiability,
        mechanicMonthEndRewardExpense,
        pendingMonthEndRewardEstimate,
        manualWalletAdjustmentExpense,
        walletRedemptionsUsed,
        creditNotesIssuedTotal,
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
          loyaltyLiability: totalLiabilities,
          pointsLiability: loyaltyPointsLiability,
          rewardWalletLiability,
          creditNoteLiability,
          pendingRewardLiability: pendingMonthEndRewardEstimate,
          totalPurchasesRecorded: totalPurchasesSpend,
          ownerCapitalAndRetained,
          totalLiabilitiesAndEquity,
        },
      },
    });
  });

  /* ---------- EXPENSE MANAGEMENT (POSTGRES + STORE, IDEMPOTENT, OWNER RBAC) ---------- */

  const ALLOWED_EXPENSE_CATEGORIES = new Set([
    'RENT',
    'ELECTRICITY',
    'SALARY',
    'STAFF_INCENTIVE',
    'TRANSPORT',
    'PACKAGING',
    'MAINTENANCE',
    'OFFICE',
    'MISC',
  ]);
  const ALLOWED_EXPENSE_MODES = new Set(['CASH', 'UPI', 'BANK', 'CARD']);

  app.get('/api/owner/expenses', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const pgExpenses = await listExpensesFromPostgres();
    const map = new Map<string, NonNullable<StoreData['EXPENSES']>[number]>();
    for (const e of store.EXPENSES || []) map.set(e.expenseId, e);
    for (const e of pgExpenses) map.set(e.expenseId, e);
    const items = Array.from(map.values()).sort((a, b) =>
      String(b.expenseDate || b.createdAt).localeCompare(String(a.expenseDate || a.createdAt))
    );
    const totalRecorded = roundCurrency(
      items.filter((e) => e.status === 'RECORDED').reduce((acc, e) => acc + Number(e.amount || 0), 0),
      2
    );
    res.json({ ok: true, expenses: items, totalRecorded });
  });

  app.post('/api/owner/expenses', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const category = String(req.body?.category || 'MISC').trim().toUpperCase();
    const paymentMode = String(req.body?.paymentMode || 'CASH').trim().toUpperCase();
    const rawAmount = Number(req.body?.amount);
    const expenseDate = String(req.body?.expenseDate || new Date().toISOString().slice(0, 10)).trim();
    const vendorName = String(req.body?.vendorName || '').trim().slice(0, 120);
    const referenceNo = String(req.body?.referenceNo || '').trim().slice(0, 80);
    const notes = String(req.body?.notes || '').trim().slice(0, 300);
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim().slice(0, 120) ||
      `exp-${expenseDate}-${category}-${paymentMode}-${rawAmount.toFixed(2)}-${crypto.randomBytes(6).toString('hex')}`;

    if (category === 'PURCHASE' || category === 'STOCK_PURCHASE' || category === 'INVOICE_DISCOUNT') {
      res.status(400).json({
        ok: false,
        error: 'Stock purchases and invoice discounts cannot be posted as operating expenses.',
      });
      return;
    }
    if (!ALLOWED_EXPENSE_CATEGORIES.has(category)) {
      res.status(400).json({ ok: false, error: `Invalid expense category: ${category}.` });
      return;
    }
    if (!ALLOWED_EXPENSE_MODES.has(paymentMode)) {
      res.status(400).json({ ok: false, error: `Invalid payment mode: ${paymentMode}.` });
      return;
    }
    if (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000) {
      res.status(400).json({ ok: false, error: 'Expense amount must be a positive number.' });
      return;
    }
    const amount = roundCurrency(rawAmount, 2);

    const store = loadStore();
    if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
    const dupLocal = store.EXPENSES.some((e) => e.idempotencyKey === idempotencyKey);
    const dupPg = await findExpenseByIdempotencyKey(idempotencyKey);
    if (dupLocal || dupPg) {
      res.status(409).json({ ok: false, error: 'Duplicate expense posting prevented (matching idempotency key).' });
      return;
    }

    const nowIso = new Date().toISOString();
    const record = {
      expenseId: `EXP-${Date.now()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`,
      idempotencyKey,
      expenseDate,
      category,
      paymentMode: paymentMode as 'CASH' | 'UPI' | 'BANK' | 'CARD',
      amount,
      vendorName,
      referenceNo,
      notes,
      status: 'RECORDED' as const,
      createdBy: req.user?.username || 'OWNER',
      createdAt: nowIso,
    };

    store.EXPENSES.push(record);
    saveStore(store);
    await mirrorExpenseToPostgres(record);
    await recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'EXPENSE_RECORDED',
      severity: 'INFO',
      actorUserId: req.user?.userId,
      actorUsername: req.user?.username,
      actorRole: req.user?.role,
      ipAddress: String(req.ip || ''),
      endpoint: req.path,
      outcome: 'SUCCESS',
      details: { expenseId: record.expenseId, category, paymentMode, amount },
    });

    res.status(201).json({ ok: true, expense: record });
  });

  app.post('/api/owner/expenses/:expenseId/void', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const expenseId = String(req.params.expenseId || '').trim();
    const reason = String(req.body?.reason || 'Voided by owner').trim().slice(0, 200);
    const store = loadStore();
    if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
    const target = store.EXPENSES.find((e) => e.expenseId === expenseId);
    if (!target) {
      res.status(404).json({ ok: false, error: 'Expense record not found.' });
      return;
    }
    if (target.status === 'VOIDED') {
      res.json({ ok: true, expense: target });
      return;
    }
    target.status = 'VOIDED';
    target.notes = target.notes ? `${target.notes} [VOIDED: ${reason}]` : `[VOIDED: ${reason}]`;
    saveStore(store);
    await mirrorExpenseToPostgres(target);
    await recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'EXPENSE_VOIDED',
      severity: 'WARN',
      actorUserId: req.user?.userId,
      actorUsername: req.user?.username,
      actorRole: req.user?.role,
      ipAddress: String(req.ip || ''),
      endpoint: req.path,
      outcome: 'SUCCESS',
      details: { expenseId: target.expenseId, reason },
    });
    res.json({ ok: true, expense: target });
  });

  app.put('/api/owner/expenses/:expenseId', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const expenseId = String(req.params.expenseId || '').trim();
    const category = req.body?.category !== undefined ? String(req.body.category).trim().toUpperCase() : undefined;
    const paymentMode = req.body?.paymentMode !== undefined ? String(req.body.paymentMode).trim().toUpperCase() : undefined;
    const rawAmount = req.body?.amount !== undefined ? Number(req.body.amount) : undefined;
    const expenseDate = req.body?.expenseDate !== undefined ? String(req.body.expenseDate).trim() : undefined;
    const vendorName = req.body?.vendorName !== undefined ? String(req.body.vendorName).trim().slice(0, 120) : undefined;
    const referenceNo = req.body?.referenceNo !== undefined ? String(req.body.referenceNo).trim().slice(0, 80) : undefined;
    const notes = req.body?.notes !== undefined ? String(req.body.notes).trim().slice(0, 300) : undefined;

    if (category !== undefined) {
      if (category === 'PURCHASE' || category === 'STOCK_PURCHASE' || category === 'INVOICE_DISCOUNT') {
        res.status(400).json({ ok: false, error: 'Stock purchases and invoice discounts cannot be posted as operating expenses.' });
        return;
      }
      if (!ALLOWED_EXPENSE_CATEGORIES.has(category)) {
        res.status(400).json({ ok: false, error: `Invalid expense category: ${category}.` });
        return;
      }
    }
    if (paymentMode !== undefined && !ALLOWED_EXPENSE_MODES.has(paymentMode)) {
      res.status(400).json({ ok: false, error: `Invalid payment mode: ${paymentMode}.` });
      return;
    }
    if (rawAmount !== undefined && (!Number.isFinite(rawAmount) || rawAmount <= 0 || rawAmount > 10_000_000)) {
      res.status(400).json({ ok: false, error: 'Expense amount must be a positive number.' });
      return;
    }

    const store = loadStore();
    if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
    let target = store.EXPENSES.find((e) => e.expenseId === expenseId);
    if (!target) {
      const pgExpenses = await listExpensesFromPostgres();
      const pgRow = pgExpenses.find((e) => e.expenseId === expenseId);
      if (!pgRow) {
        res.status(404).json({ ok: false, error: 'Expense record not found.' });
        return;
      }
      target = { ...pgRow };
      store.EXPENSES.push(target);
    }

    if (category !== undefined) target.category = category;
    if (paymentMode !== undefined) target.paymentMode = paymentMode as 'CASH' | 'UPI' | 'BANK' | 'CARD';
    if (rawAmount !== undefined) target.amount = roundCurrency(rawAmount, 2);
    if (expenseDate) target.expenseDate = expenseDate;
    if (vendorName !== undefined) target.vendorName = vendorName;
    if (referenceNo !== undefined) target.referenceNo = referenceNo;
    if (notes !== undefined) target.notes = notes;
    saveStore(store);
    await mirrorExpenseToPostgres(target);
    await recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'EXPENSE_UPDATED',
      severity: 'INFO',
      actorUserId: req.user?.userId,
      actorUsername: req.user?.username,
      actorRole: req.user?.role,
      ipAddress: String(req.ip || ''),
      endpoint: req.path,
      outcome: 'SUCCESS',
      details: { expenseId: target.expenseId, category: target.category, paymentMode: target.paymentMode, amount: target.amount },
    });
    res.json({ ok: true, expense: target });
  });

  app.delete('/api/owner/expenses/:expenseId', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const expenseId = String(req.params.expenseId || '').trim();
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const actor = req.user?.username || 'OWNER';
    const store = loadStore();
    if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
    const idx = store.EXPENSES.findIndex((e) => e.expenseId === expenseId);
    const pgExpenses = await listExpensesFromPostgres();
    const existsInPg = pgExpenses.some((e) => e.expenseId === expenseId);
    if (idx === -1 && !existsInPg) {
      res.status(404).json({ ok: false, error: 'Expense record not found.' });
      return;
    }
    const removed = idx !== -1 ? store.EXPENSES.splice(idx, 1)[0] : undefined;
    if (removed) {
      archiveToRecycleBin(store, {
        entityType: 'EXPENSE',
        id: removed.expenseId,
        label: `${removed.category} · ${removed.vendorName || removed.expenseDate}`,
        sublabel: `${removed.paymentMode} · ${removed.expenseDate}`,
        deletedAt: new Date().toISOString(),
        deletedBy: actor,
        deletionReason: reason,
        amount: Number(removed.amount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: removed as unknown as Record<string, unknown>,
      });
    }
    saveStore(store);
    await softDeleteEntityInPostgres('EXPENSE', expenseId, actor, reason);
    await recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'EXPENSE_SOFT_DELETED',
      severity: 'WARN',
      actorUserId: req.user?.userId,
      actorUsername: actor,
      actorRole: req.user?.role,
      ipAddress: String(req.ip || ''),
      endpoint: req.path,
      outcome: 'SUCCESS',
      details: { expenseId, category: removed?.category, amount: removed?.amount, reason },
    });
    res.json({ ok: true, deletedExpenseId: expenseId, softDeleted: true });
  });

  /* ---------- SECURITY AUDIT LOGS (READ-ONLY, IMMUTABLE) ---------- */

  app.get('/api/owner/security-logs', requireAuth(['OWNER']), async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit || 100)));
    const pgLogs = hasPostgresEnv() ? await listSecurityAuditLogs(limit) : [];
    const logs = pgLogs.length > 0 ? pgLogs : recentMemoryAuditLogs.slice(0, limit);
    res.json({ ok: true, logs });
  });

  /* ---------- PAYMENTS & GST RECORDS LEDGERS ---------- */

  app.get('/api/owner/payments', requireAuth(['OWNER']), async (_req, res) => {
    if (hasPostgresEnv()) {
      const pgRows = await listPaymentsFromPostgres();
      res.json({ ok: true, source: 'postgresql', payments: pgRows });
      return;
    }
    const store = loadStore();
    const derived = store.SALES.filter((s) => !s.Is_Deleted && isFinalizedSale(s)).map((s) => ({
      paymentId: `PAY-SAL-${s.Sale_ID}`,
      referenceType: 'SALE',
      saleId: s.Sale_ID,
      purchaseId: '',
      customerUserId: s.Buyer_User_ID || '',
      partyName: s.Buyer_Name,
      invoiceNo: s.Invoice_No,
      paymentDate: String(s.Date || '').slice(0, 10),
      paymentMode: s.Payment_Mode,
      amount: Number(s.Total_Amount || 0),
      status: s.Payment_Mode === 'CREDIT' && s.Credit_Status !== 'PAID' ? 'PENDING' : 'COMPLETED',
      notes: s.Credit_Settled_Mode ? `Settled via ${s.Credit_Settled_Mode}` : '',
      createdAt: s.Date,
    }));
    res.json({ ok: true, source: 'local_fallback', payments: derived });
  });

  app.get('/api/owner/gst-records', requireAuth(['OWNER']), async (_req, res) => {
    if (hasPostgresEnv()) {
      const pgRows = await listGstRecordsFromPostgres();
      res.json({ ok: true, source: 'postgresql', gstRecords: pgRows });
      return;
    }
    const store = loadStore();
    const derived = store.SALES.filter((s) => !s.Is_Deleted && isFinalizedSale(s) && Number(s.Gst_Amount || 0) > 0).map((s) => ({
      gstRecordId: `GST-SAL-${s.Sale_ID}`,
      recordType: 'OUTPUT_SALE',
      saleId: s.Sale_ID,
      purchaseId: '',
      invoiceNo: s.Invoice_No,
      invoiceDate: String(s.Date || '').slice(0, 10),
      partyName: s.Buyer_Name,
      taxableAmount: Number(s.Subtotal || 0),
      gstRate: s.Subtotal > 0 ? Math.round((Number(s.Gst_Amount || 0) / s.Subtotal) * 10000) / 100 : 18,
      gstAmount: Number(s.Gst_Amount || 0),
      totalAmount: Number(s.Total_Amount || 0),
      status: 'ACTIVE',
      createdAt: s.Date,
    }));
    res.json({ ok: true, source: 'local_fallback', gstRecords: derived });
  });

  /* ---------- OWNER-ONLY RECYCLE BIN (SOFT DELETE, RESTORE, GUARDED PERMANENT DELETE) ---------- */

  app.get('/api/owner/recycle-bin', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const filterType = String(req.query.entityType || 'ALL').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const pgEntries = hasPostgresEnv() ? await listRecycleBinFromPostgres() : [];
    const mergedMap = new Map<string, RecycleBinEntry>();
    for (const item of pgEntries) {
      mergedMap.set(`${item.entityType}:${item.id}`, item);
    }
    for (const localItem of store.RECYCLE_BIN || []) {
      const key = `${localItem.entityType}:${localItem.id}`;
      if (!mergedMap.has(key)) {
        const linkedCheck = await findLinkedHistoryForEntity({
          entityType: localItem.entityType,
          id: localItem.id,
          store: store as unknown as Record<string, unknown>,
        });
        mergedMap.set(key, {
          ...localItem,
          hasLinkedHistory: linkedCheck.hasLinkedHistory,
          linkedSummary: linkedCheck.reasons,
        });
      }
    }

    const items = Array.from(mergedMap.values())
      .filter((it) => {
        if (filterType !== 'ALL' && it.entityType !== filterType) return false;
        if (q) {
          const hay = `${it.entityType} ${it.id} ${it.label} ${it.sublabel} ${it.deletedBy} ${it.deletionReason}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));

    res.json({ ok: true, items, total: items.length });
  });

  app.post('/api/owner/recycle-bin/:entityType/:id/restore', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const entityType = String(req.params.entityType || '').trim().toUpperCase() as SoftDeleteEntityType;
    const id = String(req.params.id || '').trim();
    const allowed: SoftDeleteEntityType[] = ['PRODUCT', 'SALE', 'PURCHASE', 'EXPENSE', 'ENQUIRY', 'LEAD', 'ORDER', 'USER'];
    if (!allowed.includes(entityType) || !id) {
      res.status(400).json({ ok: false, error: 'Invalid entity type or record ID.' });
      return;
    }

    const pgRestored = hasPostgresEnv() ? await restoreEntityInPostgres(entityType, id) : false;
    const localResult = await withStoreTransaction((store) => {
      if (!Array.isArray(store.RECYCLE_BIN)) store.RECYCLE_BIN = [];
      const binIdx = store.RECYCLE_BIN.findIndex((it) => it.entityType === entityType && it.id === id);
      const binEntry = binIdx >= 0 ? store.RECYCLE_BIN[binIdx] : null;
      if (binIdx >= 0) {
        store.RECYCLE_BIN.splice(binIdx, 1);
      }

      if (entityType === 'PRODUCT') {
        const existing = store.PRODUCTS.find((p) => p.Product_ID === id);
        if (existing) {
          existing.Is_Deleted = false;
          existing.Status = 'ACTIVE';
          delete existing.Deleted_At;
          delete existing.Deleted_By;
          delete existing.Deletion_Reason;
          return true;
        }
        if (binEntry?.snapshot?.Product_ID) {
          const snap = binEntry.snapshot as unknown as ProductRecord;
          store.PRODUCTS.unshift({
            ...snap,
            Status: 'ACTIVE',
            Is_Deleted: false,
          });
          return true;
        }
      } else if (entityType === 'SALE') {
        const snap = (binEntry?.snapshot || {}) as Record<string, unknown>;
        const saleObj = (snap.sale || snap) as SaleRecord;
        const itemsArr = Array.isArray(snap.items) ? (snap.items as SaleItemRecord[]) : [];
        if (saleObj && saleObj.Sale_ID && !store.SALES.some((s) => s.Sale_ID === id)) {
          store.SALES.unshift({
            ...saleObj,
            Is_Deleted: false,
          });
          for (const it of itemsArr) {
            if (!store.SALE_ITEMS.some((x) => x.Item_ID === it.Item_ID)) {
              store.SALE_ITEMS.push(it);
            }
          }
          return true;
        }
      } else if (entityType === 'PURCHASE') {
        const snap = binEntry?.snapshot as unknown as PurchaseRecord | undefined;
        if (snap && snap.Purchase_ID && !store.PURCHASES.some((p) => p.Purchase_ID === id)) {
          store.PURCHASES.unshift({ ...snap, Is_Deleted: false });
          return true;
        }
      } else if (entityType === 'EXPENSE') {
        const snap = binEntry?.snapshot as unknown as NonNullable<StoreData['EXPENSES']>[number] | undefined;
        if (snap && snap.expenseId) {
          if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
          if (!store.EXPENSES.some((e) => e.expenseId === id)) {
            store.EXPENSES.push(snap);
          }
          return true;
        }
      } else if (entityType === 'ENQUIRY') {
        const snap = binEntry?.snapshot as unknown as CustomerEnquiryRecord | undefined;
        if (snap && snap.Enquiry_ID && !store.CUSTOMER_ENQUIRIES.some((e) => e.Enquiry_ID === id)) {
          store.CUSTOMER_ENQUIRIES.unshift({ ...snap, Is_Deleted: false });
          return true;
        }
      } else if (entityType === 'LEAD') {
        const snap = binEntry?.snapshot as unknown as VisitorLeadRecord | undefined;
        if (snap && snap.Lead_ID && !store.VISITOR_LEADS.some((l) => l.Lead_ID === id)) {
          store.VISITOR_LEADS.unshift({ ...snap, Is_Deleted: false });
          return true;
        }
      } else if (entityType === 'ORDER') {
        const snap = binEntry?.snapshot as unknown as OrderRequestRecord | undefined;
        if (snap && snap.Order_ID && !store.ORDERS.some((o) => o.Order_ID === id)) {
          store.ORDERS.unshift({ ...snap, Is_Deleted: false });
          return true;
        }
      } else if (entityType === 'USER') {
        const existingUser = store.USERS.find((u) => u.User_ID === id);
        if (existingUser) {
          existingUser.Is_Deleted = false;
          existingUser.Active = true;
          delete existingUser.Deleted_At;
          delete existingUser.Deleted_By;
          delete existingUser.Deletion_Reason;
          return true;
        }
        const snap = binEntry?.snapshot as unknown as UserRecord | undefined;
        if (snap && snap.User_ID) {
          store.USERS.push({ ...snap, Is_Deleted: false, Active: true });
          return true;
        }
      }
      return Boolean(binEntry || pgRestored);
    });

    if (!pgRestored && !localResult) {
      res.status(404).json({ ok: false, error: 'Deleted record not found in Recycle Bin.' });
      return;
    }

    if (hasPostgresEnv() && pgRestored) {
      const s = loadStore();
      await hydrateStoreFromPostgres(s);
      saveStore(s);
    }

    logErpAuditEvent({
      eventType: 'RECORD_RESTORED',
      severity: 'INFO',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: id,
      extra: { entityType, pgRestored },
    });

    res.json({ ok: true, restored: true, entityType, id });
  });

  app.delete('/api/owner/recycle-bin/:entityType/:id/permanent', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const entityType = String(req.params.entityType || '').trim().toUpperCase() as SoftDeleteEntityType;
    const id = String(req.params.id || '').trim();
    const confirmText = String(req.body?.confirmText || '').trim();
    const allowed: SoftDeleteEntityType[] = ['PRODUCT', 'SALE', 'PURCHASE', 'EXPENSE', 'ENQUIRY', 'LEAD', 'ORDER', 'USER'];

    if (!allowed.includes(entityType) || !id) {
      res.status(400).json({ ok: false, error: 'Invalid entity type or record ID.' });
      return;
    }
    if (confirmText !== 'PERMANENTLY DELETE') {
      res.status(400).json({
        ok: false,
        error: 'Explicit confirmation text "PERMANENTLY DELETE" is required before permanent deletion.',
      });
      return;
    }

    const storeSnapshot = loadStore();
    const linked = await findLinkedHistoryForEntity({
      entityType,
      id,
      store: storeSnapshot as unknown as Record<string, unknown>,
    });
    if (linked.hasLinkedHistory) {
      dataHealthTracker.unexpectedDeletionAttempts += 1;
      logErpAuditEvent({
        eventType: 'PERMANENT_DELETE_BLOCKED',
        severity: 'WARN',
        outcome: 'BLOCKED',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: id,
        extra: { entityType, reasons: linked.reasons },
      });
      res.status(409).json({
        ok: false,
        code: 'LINKED_HISTORY_EXISTS',
        reasons: linked.reasons,
        error: `Permanent deletion blocked: linked to ${linked.reasons.join(', ')}. Keep this record archived to protect accounting history.`,
      });
      return;
    }

    if (hasPostgresEnv()) {
      const pgRes = await permanentDeleteEntityInPostgres(entityType, id);
      if (!pgRes.ok) {
        res.status(409).json({ ok: false, code: 'LINKED_HISTORY_EXISTS', error: pgRes.error });
        return;
      }
    }

    const removedFromBin = await withStoreTransaction((store) => {
      if (!Array.isArray(store.RECYCLE_BIN)) store.RECYCLE_BIN = [];
      const before = store.RECYCLE_BIN.length;
      store.RECYCLE_BIN = store.RECYCLE_BIN.filter((it) => !(it.entityType === entityType && it.id === id));
      return store.RECYCLE_BIN.length < before;
    });

    if (!removedFromBin && !hasPostgresEnv()) {
      res.status(404).json({ ok: false, error: 'Record not found in Recycle Bin.' });
      return;
    }

    logErpAuditEvent({
      eventType: 'RECORD_PERMANENTLY_DELETED',
      severity: 'CRITICAL',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: id,
      extra: { entityType },
    });

    res.json({ ok: true, permanentlyDeleted: true, entityType, id });
  });

  /* ---------- ENCRYPTED POSTGRES BACKUPS, DATA HEALTH & SELECTIVE RECOVERY ---------- */

  const MASTER_BACKUP_DIR = path.resolve(process.env.KMS_BACKUP_DIR || '/app/backups/kms-erp');
  const LEGACY_BACKUP_DIR = path.resolve('/app/backups/pre-master-update-20261225');
  const SECONDARY_BACKUP_DIR = path.resolve(process.env.KMS_BACKUP_SECONDARY_DIR || path.join(BACKUPS_DIR));
  const OFFSITE_BACKUP_DIR = process.env.KMS_BACKUP_OFFSITE_DIR
    ? path.resolve(process.env.KMS_BACKUP_OFFSITE_DIR)
    : undefined;
  const GCS_BACKUP_BUCKET = String(process.env.GCS_BACKUP_BUCKET || '').trim();
  const GCS_BACKUP_PREFIX = String(process.env.GCS_BACKUP_PREFIX || 'kms-erp-backups').trim();
  const BACKUP_KEY_FILE = path.resolve(process.env.KMS_BACKUP_KEY_FILE || '/app/backups/.kms_backup_key');
  const BACKUP_SCHEDULER_INTERVAL_MS = 6 * 60 * 60 * 1000;
  let lastBackupSchedulerRunAt = '';

  function findResolvedBackupManifest(backupId: string) {
    if (backupId && !isValidBackupId(backupId) && !/^pg-backup-[a-zA-Z0-9-]+$/.test(backupId)) {
      return null;
    }
    const all = listAllTierBackupManifests(MASTER_BACKUP_DIR, LEGACY_BACKUP_DIR);
    const target = backupId ? all.find((m) => m.backupId === backupId) : all[0];
    if (!target) return null;
    const resolvedPath = path.resolve(target.primaryPath);
    const allowedRoots = [
      path.resolve(MASTER_BACKUP_DIR) + path.sep,
      path.resolve(LEGACY_BACKUP_DIR) + path.sep,
      path.resolve(SECONDARY_BACKUP_DIR) + path.sep,
      ...(OFFSITE_BACKUP_DIR ? [path.resolve(OFFSITE_BACKUP_DIR) + path.sep] : []),
    ];
    if (!allowedRoots.some((root) => resolvedPath.startsWith(root))) {
      return null;
    }
    return { target, resolvedPath };
  }

  app.get('/api/owner/data-health', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const manifests = listAllTierBackupManifests(MASTER_BACKUP_DIR, LEGACY_BACKUP_DIR);
    const logs = await listBackupLogs(50);

    let dbConnected = false;
    let dbLatencyMs = 0;
    let pgCounts = {
      products: store.PRODUCTS.filter((p) => !p.Is_Deleted).length,
      customers: store.USERS.filter((u) => u.Role === 'CUSTOMER' && !u.Is_Deleted).length,
      staff: store.USERS.filter((u) => u.Role === 'STAFF' && !u.Is_Deleted).length,
      sales: store.SALES.filter((s) => !s.Is_Deleted).length,
      purchases: store.PURCHASES.filter((p) => !p.Is_Deleted).length,
      enquiries: store.CUSTOMER_ENQUIRIES.filter((e) => !e.Is_Deleted).length,
      expenses: Array.isArray(store.EXPENSES) ? store.EXPENSES.length : 0,
      recycleBin: Array.isArray(store.RECYCLE_BIN) ? store.RECYCLE_BIN.length : 0,
    };

    if (hasPostgresEnv()) {
      const t0 = Date.now();
      try {
        const pool = createPool();
        await pool.query('SELECT 1;');
        dbConnected = true;
        dbLatencyMs = Date.now() - t0;
        const counts = await getPostgresRecordCounts();
        pgCounts.products = counts.products;
        pgCounts.customers = counts.customers;
        pgCounts.staff = counts.staff;
        pgCounts.sales = counts.sales;
        pgCounts.purchases = counts.purchases;
        pgCounts.enquiries = counts.customerEnquiries;
        pgCounts.expenses = counts.expenses;
        pgCounts.recycleBin = counts.recycleBin;
      } catch (err) {
        dataHealthTracker.lastSyncStatus = 'FAILED';
        dataHealthTracker.lastSyncError = err instanceof Error ? err.message : 'PostgreSQL health ping failed.';
      }
    }

    const alerts: Array<{ level: 'critical' | 'warn'; code: string; message: string }> = [];
    if (hasPostgresEnv() && !dbConnected) {
      alerts.push({
        level: 'critical',
        code: 'PG_DISCONNECTED',
        message: 'PostgreSQL primary database connection failed.',
      });
    }
    if (dataHealthTracker.lastSyncStatus === 'FAILED') {
      alerts.push({
        level: 'critical',
        code: 'SYNC_FAILED',
        message: dataHealthTracker.lastSyncError || 'Database synchronization error recorded.',
      });
    }
    if (dataHealthTracker.unexpectedDeletionAttempts > 0) {
      alerts.push({
        level: 'warn',
        code: 'UNEXPECTED_DELETION_ATTEMPT',
        message: `${dataHealthTracker.unexpectedDeletionAttempts} blocked bulk/protected deletion attempt(s) logged.`,
      });
    }
    if (dataHealthTracker.baselineCounts && pgCounts.products + pgCounts.recycleBin < dataHealthTracker.baselineCounts.products * 0.7) {
      alerts.push({
        level: 'critical',
        code: 'SUDDEN_DROP',
        message: 'Product record count dropped unexpectedly outside of soft-delete tracking.',
      });
    }
    const lastVerifiedLog = logs.find((l) => l.action === 'VERIFY_PASSED' || (l.verifiedOk && l.restoreTestedAt));
    const lastVerifiedManifest = manifests.find((m) => m.verifiedOk);
    const latestLog = logs[0];
    const overdueHours = getBackupOverdueHours();
    const lastVerifiedIso =
      lastVerifiedManifest?.createdAt || lastVerifiedLog?.createdAt || '';
    const lastVerifiedAgeHours = lastVerifiedIso
      ? (Date.now() - Date.parse(lastVerifiedIso)) / (60 * 60 * 1000)
      : Infinity;
    const encryptionKeySource = detectBackupKeySource(BACKUP_KEY_FILE);
    const retentionConfig = getTierRetentionLimits();
    const nextScheduledBackupAt = lastBackupSchedulerRunAt
      ? new Date(Date.parse(lastBackupSchedulerRunAt) + BACKUP_SCHEDULER_INTERVAL_MS).toISOString()
      : new Date(Date.now() + 15_000).toISOString();

    if (encryptionKeySource === 'MISSING') {
      alerts.push({
        level: 'critical',
        code: 'BACKUP_KEY_MISSING',
        message: 'Backup encryption key is missing. Configure KMS_BACKUP_ENCRYPTION_KEY in secrets manager.',
      });
    }
    if (latestLog && latestLog.action === 'VERIFY_FAILED') {
      alerts.push({
        level: 'critical',
        code: 'BACKUP_FAILED',
        message: `Latest backup verification (${latestLog.backupId}) FAILED. Review Backup Audit Logs immediately.`,
      });
    }
    if (!lastVerifiedIso || lastVerifiedAgeHours > overdueHours) {
      alerts.push({
        level: 'warn',
        code: 'BACKUP_OVERDUE',
        message: lastVerifiedIso
          ? `Last verified backup is ${Math.floor(lastVerifiedAgeHours)}h old (threshold: ${overdueHours}h).`
          : 'No verified encrypted PostgreSQL backup found yet.',
      });
    }
    const offsiteConfigured = Boolean(OFFSITE_BACKUP_DIR || GCS_BACKUP_BUCKET);
    let encryptionKeyFingerprint = '';
    try {
      encryptionKeyFingerprint = loadBackupKey(BACKUP_KEY_FILE, { allowCreate: false }).fingerprint;
    } catch {
      encryptionKeyFingerprint = '';
    }
    const latestOffsiteStatus = manifests[0]?.offsiteStatus || (offsiteConfigured ? 'UNVERIFIED' : 'NOT_CONFIGURED');
    if (!offsiteConfigured) {
      alerts.push({
        level: 'warn',
        code: 'OFFSITE_NOT_CONFIGURED',
        message:
          'Primary and secondary backup copies currently reside on the runtime container filesystem. Configure GCS_BACKUP_BUCKET or KMS_BACKUP_OFFSITE_DIR for durable off-server disaster recovery.',
      });
    } else if (latestOffsiteStatus === 'FAILED') {
      alerts.push({
        level: 'critical',
        code: 'OFFSITE_UPLOAD_FAILED',
        message: `Latest offsite backup upload failed verification: ${manifests[0]?.offsiteError || 'Check storage permissions and retry.'}`,
      });
    }
    if (encryptionKeySource === 'KEY_FILE') {
      alerts.push({
        level: 'warn',
        code: 'KEY_FILE_FALLBACK_ACTIVE',
        message:
          'Backup encryption is using the local fallback key file. Migrate the existing key into KMS_BACKUP_ENCRYPTION_KEY in Secret Manager without generating a new key.',
      });
    }

    let integrityIssueCount = 0;
    let duplicateSkuCount = 0;
    let fkRestrictCount = 0;
    let fkCascadeCount = 0;
    if (hasPostgresEnv() && dbConnected) {
      try {
        const integrity = await runPostgresIntegrityCheck(createPool());
        integrityIssueCount = integrity.issues.length;
        duplicateSkuCount = integrity.issues.filter((i) => i.code === 'DUPLICATE_SKU').length;
        fkRestrictCount = integrity.foreignKeys.restrictCount;
        fkCascadeCount = integrity.foreignKeys.cascadeCount;
        const criticalIssues = integrity.issues.filter((i) => i.severity === 'critical');
        if (criticalIssues.length > 0) {
          alerts.push({
            level: 'critical',
            code: 'DATA_INTEGRITY_CRITICAL',
            message: `${criticalIssues.length} critical data integrity issue(s) detected: ${criticalIssues.map((c) => c.code).join(', ')}.`,
          });
        } else if (duplicateSkuCount > 0) {
          alerts.push({
            level: 'warn',
            code: 'DUPLICATE_SKU_DETECTED',
            message: `${duplicateSkuCount} duplicate active SKU group(s) detected. Open Integrity & DR Guide to review and correct safely.`,
          });
        }
      } catch {
        // Non-fatal in health summary
      }
    }

    res.json({
      ok: true,
      primaryDatabase: hasPostgresEnv() ? 'POSTGRESQL' : 'LOCAL_STORE_TEST_MODE',
      dbConnected,
      dbLatencyMs,
      counts: pgCounts,
      lastBackupAt: manifests[0]?.createdAt || logs[0]?.createdAt || '',
      lastBackupId: manifests[0]?.backupId || '',
      lastBackupTier: manifests[0]?.backupTier || '',
      lastBackupStatus: latestLog?.action === 'VERIFY_FAILED' ? 'FAILED' : manifests[0]?.verifiedOk ? 'VERIFIED' : 'UNVERIFIED',
      lastBackupSize: manifests[0]?.encryptedByteSize || 0,
      lastBackupSha256: manifests[0]?.encryptedSha256 || '',
      lastRestoreTestAt: lastVerifiedLog?.restoreTestedAt || lastVerifiedLog?.createdAt || lastVerifiedManifest?.lastVerifiedAt || '',
      lastRestoreTestPassed: Boolean(lastVerifiedLog || lastVerifiedManifest),
      nextScheduledBackupAt,
      backupSchedule: {
        intervalHours: 6,
        overdueThresholdHours: overdueHours,
        tiers: ['DAILY', 'WEEKLY', 'MONTHLY', 'PRE_DEPLOY', 'PRE_MIGRATION'],
      },
      retentionConfig,
      encryptionKeySource,
      encryptionKeyFingerprint,
      encryptionAlgorithm: 'AES-256-GCM',
      offsiteConfigured,
      offsiteStatus: latestOffsiteStatus,
      offsiteDestination: GCS_BACKUP_BUCKET ? `gs://${GCS_BACKUP_BUCKET}/${GCS_BACKUP_PREFIX}` : OFFSITE_BACKUP_DIR || '',
      offsiteVerifiedAt: manifests[0]?.offsiteVerifiedAt || '',
      offsiteError: manifests[0]?.offsiteError || '',
      gcsBucketConfigured: Boolean(GCS_BACKUP_BUCKET),
      storageMode: offsiteConfigured
        ? latestOffsiteStatus === 'VERIFIED'
          ? 'PRIMARY_SECONDARY_AND_VERIFIED_OFFSITE'
          : 'OFFSITE_CONFIGURED_PENDING_OR_FAILED'
        : 'LOCAL_CONTAINER_MIRROR_ONLY',
      integritySummary: {
        issueCount: integrityIssueCount,
        duplicateSkuCount,
        fkRestrictCount,
        fkCascadeCount,
      },
      failedApiWrites: dataHealthTracker.failedApiWrites,
      unexpectedDeletionAttempts: dataHealthTracker.unexpectedDeletionAttempts,
      alerts,
    });
  });

  app.get('/api/owner/backups', requireAuth(['OWNER']), async (_req, res) => {
    const manifests = listAllTierBackupManifests(MASTER_BACKUP_DIR, LEGACY_BACKUP_DIR);
    const logs = await listBackupLogs(50);
    res.json({ ok: true, backupDir: MASTER_BACKUP_DIR, manifests, logs });
  });

  app.get('/api/owner/backups/historical-decryption-check', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = verifyAllHistoricalBackups({
        rootDir: MASTER_BACKUP_DIR,
        legacyDir: LEGACY_BACKUP_DIR,
        secondaryDir: SECONDARY_BACKUP_DIR,
        keyFilePath: BACKUP_KEY_FILE,
      });
      await recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'HISTORICAL_BACKUP_DECRYPTION_CHECK',
        severity: result.ok ? 'INFO' : 'CRITICAL',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: req.path,
        outcome: result.ok ? 'SUCCESS' : 'FAILED',
        details: {
          totalChecked: result.totalChecked,
          passedCount: result.passedCount,
          failedCount: result.failedCount,
          keyCount: result.keyRingFingerprints.length,
        },
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Historical decryption check failed.' });
    }
  });

  app.get('/api/owner/products/duplicate-skus', requireAuth(['OWNER']), async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasPostgresEnv()) {
      res.status(503).json({ ok: false, error: 'PostgreSQL environment is not connected.' });
      return;
    }
    try {
      const groups = await getDuplicateSkuGroups(createPool());
      res.json({ ok: true, groupCount: groups.length, groups });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to inspect duplicate SKUs.' });
    }
  });

  app.post('/api/owner/products/:productId/update-sku', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasPostgresEnv()) {
      res.status(503).json({ ok: false, error: 'PostgreSQL environment is not connected.' });
      return;
    }
    const productId = String(req.params.productId || '').trim();
    const newSku = String(req.body?.newSku || '').trim();
    const reason = String(req.body?.reason || 'Owner duplicate SKU resolution').trim().slice(0, 240);

    if (!productId || !/^PRD-[a-zA-Z0-9_-]{3,80}$/.test(productId)) {
      res.status(400).json({ ok: false, error: 'Valid productId is required.' });
      return;
    }
    if (!newSku || newSku.length < 2 || newSku.length > 80) {
      res.status(400).json({ ok: false, error: 'New SKU must be between 2 and 80 characters.' });
      return;
    }
    if (/[<>]/.test(newSku)) {
      res.status(400).json({ ok: false, error: 'New SKU contains unsupported characters.' });
      return;
    }

    const pool = createPool();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const existing = await client.query<{ product_id: string; sku: string; product_name: string; is_deleted: boolean }>(
        `SELECT product_id, sku, product_name, is_deleted FROM products WHERE product_id = $1 FOR UPDATE;`,
        [productId]
      );
      if (existing.rows.length === 0) {
        await client.query('ROLLBACK');
        res.status(404).json({ ok: false, error: 'Product not found.' });
        return;
      }
      const prevRow = existing.rows[0];
      if (prevRow.is_deleted) {
        await client.query('ROLLBACK');
        res.status(400).json({ ok: false, error: 'Cannot update SKU of a soft-deleted product.' });
        return;
      }

      const conflict = await client.query<{ product_id: string; product_name: string }>(
        `SELECT product_id, product_name FROM products
         WHERE COALESCE(is_deleted, false) = false
           AND UPPER(TRIM(sku)) = UPPER(TRIM($1))
           AND product_id <> $2
         LIMIT 1;`,
        [newSku, productId]
      );
      if (conflict.rows.length > 0) {
        await client.query('ROLLBACK');
        res.status(409).json({
          ok: false,
          error: `SKU "${newSku}" is already used by active product ${conflict.rows[0].product_id} (${conflict.rows[0].product_name}). Choose a unique SKU.`,
        });
        return;
      }

      // Strictly update ONLY sku and updated_at — preserves product_id, stock, all prices, image, and history.
      await client.query(
        `UPDATE products SET sku = $1, updated_at = NOW() WHERE product_id = $2;`,
        [newSku, productId]
      );
      await client.query('COMMIT');

      await recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'PRODUCT_SKU_UPDATED',
        severity: 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: '/api/owner/products/:productId/update-sku',
        outcome: 'SUCCESS',
        details: {
          productId,
          productName: prevRow.product_name,
          previousSku: prevRow.sku,
          newSku,
          reason,
        },
      });

      res.json({
        ok: true,
        productId,
        previousSku: prevRow.sku,
        newSku,
        preserved: ['product_id', 'current_stock', 'mrp', 'purchase_price', 'retail_price', 'mechanic_price', 'image_url', 'sales_history'],
      });
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to update SKU safely.' });
    } finally {
      client.release();
    }
  });

  app.get('/api/owner/integrity-report', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!hasPostgresEnv()) {
      res.status(503).json({ ok: false, error: 'PostgreSQL environment is not connected.' });
      return;
    }
    try {
      const report = await runPostgresIntegrityCheck(createPool());
      await recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_INTEGRITY_CHECK',
        severity: report.ok ? 'INFO' : 'CRITICAL',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: req.path,
        outcome: report.ok ? 'SUCCESS' : 'WARNING',
        details: { issueCount: report.issues.length, restrictFks: report.foreignKeys.restrictCount, cascadeFks: report.foreignKeys.cascadeCount },
      });
      res.json(report);
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to run integrity check.' });
    }
  });

  app.get('/api/owner/backups/recovery-guide', requireAuth(['OWNER']), (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      title: 'KMS Auto Traders ERP — Controlled Disaster Recovery Procedure',
      rules: [
        'NEVER restore directly over live production without verifying in an isolated temporary database first.',
        'NEVER delete, truncate, or drop production tables during recovery.',
        'Always take a fresh safety snapshot of the current database state before any production cutover.',
        'Explicit Owner approval is required before replacing production records.',
      ],
      scenarios: [
        {
          id: 'accidental-edit',
          name: 'Accidental Record Modification or Deletion',
          steps: [
            'Open Owner Dashboard → Data Safety → Recycle Bin to restore soft-deleted items immediately.',
            'If permanently missing, open Selective Recovery, select the latest verified encrypted snapshot, and click Compare Backup vs Live DB.',
            'Restore only the specific missing record IDs without overwriting newer live records.',
          ],
        },
        {
          id: 'bad-deployment',
          name: 'Failed Deployment or Migration',
          steps: [
            'Stop further write traffic and revert application deployment to the previous working release.',
            'Check the automatic PRE_DEPLOY or PRE_MIGRATION backup created before the build/migration.',
            'Verify schema drift using GET /api/owner/integrity-report.',
          ],
        },
        {
          id: 'db-corruption-or-failure',
          name: 'Database Corruption, Server Failure, or Malicious Modification',
          steps: [
            'Preserve the current production database read-only as forensic evidence.',
            'Provision a separate temporary PostgreSQL database.',
            'Decrypt the latest verified .enc.json backup using KMS_BACKUP_ENCRYPTION_KEY and verify SHA-256 checksum.',
            'Restore schema, sequences, indexes, foreign keys, and table rows into the temporary database.',
            'Validate record counts, pricing, stock, sales, purchases, and login flows on the temporary database.',
            'Obtain explicit Owner sign-off before switching DATABASE/SQL_HOST connection settings.',
          ],
        },
      ],
    });
  });

  app.get('/api/owner/backups/:backupId/download', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const requestedId = String(req.params.backupId || '').trim();
    if (!isValidBackupId(requestedId)) {
      res.status(400).json({ ok: false, error: 'Invalid backup identifier format.' });
      return;
    }
    const located = findResolvedBackupManifest(requestedId);
    if (!located || !fs.existsSync(located.resolvedPath)) {
      res.status(404).json({ ok: false, error: 'Encrypted backup file not found.' });
      return;
    }
    await recordSecurityAuditLog({
      logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
      eventType: 'BACKUP_DOWNLOADED',
      severity: 'INFO',
      actorUserId: req.user?.userId,
      actorUsername: req.user?.username,
      actorRole: req.user?.role,
      ipAddress: String(req.ip || ''),
      endpoint: '/api/owner/backups/:backupId/download',
      outcome: 'SUCCESS',
      details: { backupId: located.target.backupId, tier: located.target.backupTier, bytes: located.target.encryptedByteSize },
    });
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${located.target.backupId}.enc.json"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.sendFile(located.resolvedPath);
  });

  app.post('/api/owner/backups/create', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const pool = createPool();
      const tier: BackupTier = normalizeBackupTier(req.body?.tier || 'MANUAL');
      const targetDir = resolveTierBackupDir(MASTER_BACKUP_DIR, tier);
      const dbName = String(process.env.SQL_DB_NAME || 'cloud_sql_development_database');
      const retention = getTierRetentionLimits();
      const manifest = await createEncryptedPostgresBackup({
        pool,
        primaryDir: targetDir,
        secondaryDir: SECONDARY_BACKUP_DIR,
        offsiteDir: OFFSITE_BACKUP_DIR,
        gcsBucket: GCS_BACKUP_BUCKET || undefined,
        gcsPrefix: GCS_BACKUP_PREFIX,
        keyFilePath: BACKUP_KEY_FILE,
        databaseName: dbName,
        backupTier: tier,
      });

      // Immediately run integrity & isolated restore verification before declaring backup success
      const report = await verifyEncryptedPostgresBackup({
        backupFilePath: manifest.primaryPath,
        expectedSha256: manifest.encryptedSha256,
        expectedByteSize: manifest.encryptedByteSize,
        keyFilePath: BACKUP_KEY_FILE,
        pool,
      });
      markManifestVerified(manifest, report.ok, report.verifiedAt);
      const prunedCount = report.ok ? applyBackupRetention(targetDir, retention[tier]) : 0;
      const secondaryPrunedCount = report.ok ? applyBackupRetention(SECONDARY_BACKUP_DIR, Math.max(retention.DAILY, 30)) : 0;

      const offsiteFailed = manifest.offsiteStatus === 'FAILED';
      await recordBackupLog({
        backupId: manifest.backupId,
        backupTier: tier,
        action: report.ok && !offsiteFailed ? 'VERIFY_PASSED' : 'VERIFY_FAILED',
        databaseName: manifest.databaseName,
        tableCount: manifest.tableCount,
        totalRows: manifest.totalRows,
        encryptedByteSize: manifest.encryptedByteSize,
        encryptedSha256: manifest.encryptedSha256,
        primaryPath: manifest.primaryPath,
        secondaryPath: manifest.secondaryPath,
        verifiedOk: report.ok && !offsiteFailed,
        restoreTestedAt: report.verifiedAt,
        performedBy: req.user?.username || 'OWNER',
        details: {
          prunedCount,
          secondaryPrunedCount,
          tier,
          offsiteStatus: manifest.offsiteStatus,
          offsiteDestination: manifest.offsiteDestination,
          offsiteAttempts: manifest.offsiteAttempts,
          offsiteError: manifest.offsiteError,
          encryptionKeySource: manifest.encryptionKeySource,
          encryptionKeyFingerprint: manifest.encryptionKeyFingerprint,
          errors: report.errors,
        },
      });

      if (!report.ok || offsiteFailed) {
        if (offsiteFailed) {
          await recordSecurityAuditLog({
            logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            eventType: 'OFFSITE_UPLOAD_FAILED',
            severity: 'CRITICAL',
            actorUserId: req.user?.userId,
            actorUsername: req.user?.username,
            actorRole: req.user?.role,
            ipAddress: String(req.ip || ''),
            endpoint: req.path,
            outcome: 'FAILED',
            details: {
              backupId: manifest.backupId,
              destination: manifest.offsiteDestination,
              error: manifest.offsiteError,
            },
          });
        }
        res.status(500).json({
          ok: false,
          error: offsiteFailed
            ? `Local backup verified, but offsite upload/verification FAILED: ${manifest.offsiteError}`
            : `Backup created but verification failed: ${report.errors.join(' ')}`,
          manifest,
          report,
        });
        return;
      }

      await recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'BACKUP_CREATED_AND_VERIFIED',
        severity: 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: req.path,
        outcome: 'SUCCESS',
        details: {
          backupId: manifest.backupId,
          tier,
          tableCount: manifest.tableCount,
          totalRows: manifest.totalRows,
          prunedCount,
          encryptionKeySource: manifest.encryptionKeySource,
        },
      });
      res.status(201).json({ ok: true, manifest: { ...manifest, verifiedOk: true, lastVerifiedAt: report.verifiedAt }, report, prunedCount });
    } catch (err) {
      dataHealthTracker.failedApiWrites += 1;
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Backup creation failed.' });
    }
  });

  app.post('/api/owner/backups/verify', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const requestedId = String(req.body?.backupId || '').trim();
    const located = findResolvedBackupManifest(requestedId);
    if (!located) {
      res.status(404).json({ ok: false, error: 'Backup manifest not found or path invalid.' });
      return;
    }
    const { target, resolvedPath } = located;
    try {
      const pool = createPool();
      const report = await verifyEncryptedPostgresBackup({
        backupFilePath: resolvedPath,
        expectedSha256: target.encryptedSha256,
        expectedByteSize: target.encryptedByteSize,
        keyFilePath: BACKUP_KEY_FILE,
        pool,
      });
      markManifestVerified(target, report.ok, report.verifiedAt);
      await recordBackupLog({
        backupId: target.backupId,
        backupTier: target.backupTier,
        action: report.ok ? 'VERIFY_PASSED' : 'VERIFY_FAILED',
        databaseName: target.databaseName,
        tableCount: report.schemaTablesVerified,
        totalRows: report.totalRowsVerified,
        encryptedByteSize: target.encryptedByteSize,
        encryptedSha256: target.encryptedSha256,
        primaryPath: target.primaryPath,
        verifiedOk: report.ok,
        restoreTestedAt: report.verifiedAt,
        performedBy: req.user?.username || 'OWNER',
        details: { transactionRoundTripPassed: report.transactionRoundTripPassed, errorCount: report.errors.length },
      });
      await recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'BACKUP_VERIFIED',
        severity: report.ok ? 'INFO' : 'CRITICAL',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: req.path,
        outcome: report.ok ? 'SUCCESS' : 'FAILED',
        details: { backupId: target.backupId, ok: report.ok },
      });
      res.json({ ok: report.ok, report });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Backup verification failed.' });
    }
  });

  app.post('/api/owner/backups/compare-recovery', requireAuth(['OWNER']), async (req, res) => {
    const requestedId = String(req.body?.backupId || '').trim();
    const located = findResolvedBackupManifest(requestedId);
    if (!located) {
      res.status(404).json({ ok: false, error: 'Backup manifest not found.' });
      return;
    }
    try {
      const dump = readDecryptedBackupTables({
        backupFilePath: located.resolvedPath,
        expectedSha256: located.target.encryptedSha256,
        keyFilePath: BACKUP_KEY_FILE,
      });
      let activeProds: Set<string>;
      let activeSales: Set<string>;
      let activePurchases: Set<string>;
      let activeExpenses: Set<string>;
      let activeEnquiries: Set<string>;
      let activeOrders: Set<string>;
      let recycleSet: Set<string>;

      if (hasPostgresEnv()) {
        const pool = createPool();
        const [pRes, sRes, purRes, expRes, enqRes, ordRes] = await Promise.all([
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT product_id AS id, is_deleted FROM products;`),
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT sale_id AS id, is_deleted FROM sales;`),
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT purchase_id AS id, is_deleted FROM purchases;`),
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT expense_id AS id, is_deleted FROM expenses;`),
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT enquiry_id AS id, is_deleted FROM customer_enquiries;`),
          pool.query<{ id: string; is_deleted: boolean }>(`SELECT order_id AS id, is_deleted FROM orders;`),
        ]);
        activeProds = new Set(pRes.rows.map((r) => String(r.id)));
        activeSales = new Set(sRes.rows.map((r) => String(r.id)));
        activePurchases = new Set(purRes.rows.map((r) => String(r.id)));
        activeExpenses = new Set(expRes.rows.map((r) => String(r.id)));
        activeEnquiries = new Set(enqRes.rows.map((r) => String(r.id)));
        activeOrders = new Set(ordRes.rows.map((r) => String(r.id)));
        recycleSet = new Set([
          ...pRes.rows.filter((r) => r.is_deleted).map((r) => `PRODUCT:${r.id}`),
          ...sRes.rows.filter((r) => r.is_deleted).map((r) => `SALE:${r.id}`),
          ...purRes.rows.filter((r) => r.is_deleted).map((r) => `PURCHASE:${r.id}`),
          ...expRes.rows.filter((r) => r.is_deleted).map((r) => `EXPENSE:${r.id}`),
          ...enqRes.rows.filter((r) => r.is_deleted).map((r) => `ENQUIRY:${r.id}`),
          ...ordRes.rows.filter((r) => r.is_deleted).map((r) => `ORDER:${r.id}`),
        ]);
      } else {
        const store = loadStore();
        activeProds = new Set(store.PRODUCTS.map((p) => p.Product_ID));
        activeSales = new Set(store.SALES.map((s) => s.Sale_ID));
        activePurchases = new Set(store.PURCHASES.map((p) => p.Purchase_ID));
        activeExpenses = new Set((store.EXPENSES || []).map((e) => e.expenseId));
        activeEnquiries = new Set(store.CUSTOMER_ENQUIRIES.map((e) => e.Enquiry_ID));
        activeOrders = new Set(store.ORDERS.map((o) => o.Order_ID));
        recycleSet = new Set((store.RECYCLE_BIN || []).map((r) => `${r.entityType}:${r.id}`));
      }

      const missingRecords: Array<{
        entityType: SoftDeleteEntityType;
        id: string;
        label: string;
        inRecycleBin: boolean;
        preview: Record<string, unknown>;
      }> = [];

      for (const r of dump.tables['products'] || []) {
        const id = String(r['product_id'] || '');
        if (id && !activeProds.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'PRODUCT',
            id,
            label: `${String(r['product_name'] || id)} (${String(r['sku'] || '')})`,
            inRecycleBin: recycleSet.has(`PRODUCT:${id}`),
            preview: r,
          });
        }
      }
      for (const r of dump.tables['sales'] || []) {
        const id = String(r['sale_id'] || '');
        if (id && !activeSales.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'SALE',
            id,
            label: `${String(r['invoice_number'] || id)} · ₹${String(r['total_amount'] || 0)}`,
            inRecycleBin: recycleSet.has(`SALE:${id}`),
            preview: r,
          });
        }
      }
      for (const r of dump.tables['purchases'] || []) {
        const id = String(r['purchase_id'] || '');
        if (id && !activePurchases.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'PURCHASE',
            id,
            label: `${String(r['invoice_no'] || id)} · ${String(r['product_name'] || '')}`,
            inRecycleBin: recycleSet.has(`PURCHASE:${id}`),
            preview: r,
          });
        }
      }
      for (const r of dump.tables['expenses'] || []) {
        const id = String(r['expense_id'] || '');
        if (id && !activeExpenses.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'EXPENSE',
            id,
            label: `${String(r['category'] || '')} · ₹${String(r['amount'] || 0)}`,
            inRecycleBin: recycleSet.has(`EXPENSE:${id}`),
            preview: r,
          });
        }
      }
      for (const r of dump.tables['customer_enquiries'] || []) {
        const id = String(r['enquiry_id'] || '');
        if (id && !activeEnquiries.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'ENQUIRY',
            id,
            label: `${String(r['customer_name'] || '')} (${String(r['mobile'] || '')})`,
            inRecycleBin: recycleSet.has(`ENQUIRY:${id}`),
            preview: r,
          });
        }
      }
      for (const r of dump.tables['orders'] || []) {
        const id = String(r['order_id'] || '');
        if (id && !activeOrders.has(id) && r['is_deleted'] !== true) {
          missingRecords.push({
            entityType: 'ORDER',
            id,
            label: `${String(r['order_no'] || id)} · ${String(r['customer_name'] || '')}`,
            inRecycleBin: recycleSet.has(`ORDER:${id}`),
            preview: r,
          });
        }
      }

      res.json({
        ok: true,
        backupId: dump.backupId,
        backupCreatedAt: dump.createdAt,
        missingCount: missingRecords.length,
        missingRecords: missingRecords.slice(0, 200),
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to compare backup.' });
    }
  });

  app.post('/api/owner/backups/recover-records', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const requestedId = String(req.body?.backupId || '').trim();
    const selections = Array.isArray(req.body?.records) ? req.body.records : [];
    if (selections.length === 0) {
      res.status(400).json({ ok: false, error: 'Select at least one missing record to recover.' });
      return;
    }
    const located = findResolvedBackupManifest(requestedId);
    if (!located) {
      res.status(404).json({ ok: false, error: 'Backup manifest not found.' });
      return;
    }
    try {
      const dump = readDecryptedBackupTables({
        backupFilePath: located.resolvedPath,
        expectedSha256: located.target.encryptedSha256,
        keyFilePath: BACKUP_KEY_FILE,
      });

      const wanted = new Set(
        selections.map((s: Record<string, unknown>) => `${String(s.entityType || '').toUpperCase()}:${String(s.id || '')}`)
      );

      let recoveredCount = 0;
      const recoveredItems: Array<{ entityType: string; id: string }> = [];
      const recoveredProducts: ProductRecord[] = [];
      const recoveredSales: Array<{ sale: SaleRecord; items: SaleItemRecord[] }> = [];
      const recoveredPurchases: PurchaseRecord[] = [];
      const recoveredExpenses: NonNullable<StoreData['EXPENSES']> = [];
      const recoveredEnquiries: CustomerEnquiryRecord[] = [];
      const recoveredOrders: OrderRequestRecord[] = [];
      const restorePairs: Array<{ entityType: SoftDeleteEntityType; id: string }> = [];

      await withStoreTransaction((store) => {
        for (const r of dump.tables['products'] || []) {
          const id = String(r['product_id'] || '');
          if (!id || !wanted.has(`PRODUCT:${id}`)) continue;
          if (!store.PRODUCTS.some((p) => p.Product_ID === id)) {
            const restoredProd: ProductRecord = {
              Product_ID: id,
              Product_Name: String(r['product_name'] || ''),
              SKU: String(r['sku'] || id),
              Category: String(r['category'] || 'General'),
              ...(r['brand'] ? { Brand: String(r['brand']) } : {}),
              MRP: Number(r['mrp'] || 0),
              Retail_Price: Number(r['retail_price'] || 0),
              Mechanic_Price: Number(r['mechanic_price'] || 0),
              Purchase_Price: Number(r['purchase_price'] || 0),
              Current_Stock: Number(r['current_stock'] || 0),
              Minimum_Stock: Number(r['minimum_stock'] || 5),
              Status: 'ACTIVE',
              Image_URL: String(r['image_url'] || ''),
            };
            store.PRODUCTS.push(restoredProd);
            recoveredProducts.push(restoredProd);
            recoveredCount++;
            recoveredItems.push({ entityType: 'PRODUCT', id });
          }
        }

        const dumpSaleItemsBySaleId = new Map<string, SaleItemRecord[]>();
        for (const it of dump.tables['sale_items'] || []) {
          const saleId = String(it['sale_id'] || '');
          if (!saleId || !wanted.has(`SALE:${saleId}`) || it['is_deleted'] === true) continue;
          const arr = dumpSaleItemsBySaleId.get(saleId) || [];
          arr.push({
            Item_ID: String(it['sale_item_id'] || `SIT-${Date.now()}-${arr.length}`),
            Sale_ID: saleId,
            Product_ID: String(it['product_id'] || ''),
            Product_Name: String(it['product_name'] || ''),
            SKU: String(it['sku'] || ''),
            Quantity: Number(it['quantity'] || 0),
            Unit_Price: Number(it['unit_price'] || 0),
            Line_Total: Number(it['line_total'] || 0),
            ...(Array.isArray(it['serial_numbers']) ? { Serial_Numbers: it['serial_numbers'] as string[] } : {}),
            ...(it['warranty_months'] ? { Warranty_Months: Number(it['warranty_months']) } : {}),
            ...(it['warranty_start_date'] ? { Warranty_Start_Date: String(it['warranty_start_date']) } : {}),
            ...(it['warranty_expiry_date'] ? { Warranty_Expiry_Date: String(it['warranty_expiry_date']) } : {}),
          });
          dumpSaleItemsBySaleId.set(saleId, arr);
        }

        for (const r of dump.tables['sales'] || []) {
          const id = String(r['sale_id'] || '');
          if (!id || !wanted.has(`SALE:${id}`)) continue;
          if (!store.SALES.some((s) => s.Sale_ID === id)) {
            const raw =
              r['raw_record'] && typeof r['raw_record'] === 'object'
                ? (r['raw_record'] as Record<string, unknown>)
                : {};
            const restoredSale: SaleRecord = {
              ...(raw as Partial<SaleRecord>),
              Sale_ID: id,
              Date: String(r['date'] || raw['Date'] || new Date().toISOString().slice(0, 10)),
              Invoice_No: String(r['invoice_number'] || raw['Invoice_No'] || id),
              Status: (String(r['status'] || raw['Status'] || 'FINALIZED') as SaleRecord['Status']),
              Buyer_Type: String(r['buyer_type'] || raw['Buyer_Type'] || 'CUSTOMER') === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER',
              Buyer_Name: String(r['customer_name'] || raw['Buyer_Name'] || 'Walk-in Customer'),
              Buyer_User_ID: String(r['buyer_user_id'] || raw['Buyer_User_ID'] || ''),
              ...(r['customer_phone'] ? { Buyer_Phone: String(r['customer_phone']) } : {}),
              ...(r['customer_code'] ? { Customer_Code: String(r['customer_code']) } : {}),
              Payment_Mode: String(r['payment_mode'] || raw['Payment_Mode'] || 'CASH'),
              ...(r['credit_status'] ? { Credit_Status: String(r['credit_status']) as 'PENDING' | 'PAID' } : {}),
              ...(r['credit_paid_at'] ? { Credit_Paid_At: String(r['credit_paid_at']) } : {}),
              ...(r['credit_settled_mode']
                ? { Credit_Settled_Mode: String(r['credit_settled_mode']) as 'CASH' | 'UPI' }
                : {}),
              Gst_Enabled: Boolean(r['is_gst_invoice'] ?? raw['Gst_Enabled']),
              Gst_Amount: Number(r['gst_amount'] ?? raw['Gst_Amount'] ?? 0),
              Subtotal: Number(r['subtotal_amount'] ?? raw['Subtotal'] ?? 0),
              Total_Amount: Number(r['total_amount'] ?? raw['Total_Amount'] ?? 0),
              Points_Earned: Number(r['points_earned'] ?? raw['Points_Earned'] ?? 0),
              Entered_By: String(r['created_by'] || raw['Entered_By'] || 'recovered'),
              ...(r['staff_user_id'] ? { Staff_User_ID: String(r['staff_user_id']) } : {}),
              ...(r['staff_code'] ? { Staff_Code: String(r['staff_code']) } : {}),
              ...(r['staff_name'] ? { Staff_Name: String(r['staff_name']) } : {}),
              ...(r['idempotency_key'] ? { Idempotency_Key: String(r['idempotency_key']) } : {}),
              Is_Deleted: false,
            };
            delete restoredSale.Deleted_At;
            delete restoredSale.Deleted_By;
            delete restoredSale.Deletion_Reason;
            store.SALES.push(restoredSale);
            const matchedItems = dumpSaleItemsBySaleId.get(id) || [];
            for (const si of matchedItems) {
              if (!store.SALE_ITEMS.some((existing) => existing.Item_ID === si.Item_ID)) {
                store.SALE_ITEMS.push(si);
              }
            }
            recoveredSales.push({ sale: restoredSale, items: matchedItems });
            recoveredCount++;
            recoveredItems.push({ entityType: 'SALE', id });
          }
        }

        for (const r of dump.tables['purchases'] || []) {
          const id = String(r['purchase_id'] || '');
          if (!id || !wanted.has(`PURCHASE:${id}`)) continue;
          if (!store.PURCHASES.some((p) => p.Purchase_ID === id)) {
            const raw =
              r['raw_record'] && typeof r['raw_record'] === 'object'
                ? (r['raw_record'] as Record<string, unknown>)
                : {};
            const restoredPurchase: PurchaseRecord = {
              ...(raw as Partial<PurchaseRecord>),
              Purchase_ID: id,
              Date: String(r['date'] || raw['Date'] || new Date().toISOString().slice(0, 10)),
              Supplier_Name: String(r['supplier'] || raw['Supplier_Name'] || ''),
              Invoice_No: String(r['invoice_no'] || raw['Invoice_No'] || ''),
              Product_ID: String(r['product_id'] || raw['Product_ID'] || ''),
              Product_Name: String(r['product_name'] || raw['Product_Name'] || ''),
              SKU: String(r['sku'] || raw['SKU'] || ''),
              ...(r['brand'] ? { Brand: String(r['brand']) } : {}),
              Quantity: Number(r['quantity'] ?? raw['Quantity'] ?? 0),
              Purchase_Price: Number(r['purchase_price'] ?? raw['Purchase_Price'] ?? 0),
              Total_Amount: Number(r['total_amount'] ?? raw['Total_Amount'] ?? 0),
              Notes: String(r['notes'] || raw['Notes'] || ''),
              Entered_By: String(r['created_by'] || raw['Entered_By'] || 'recovered'),
              Is_Deleted: false,
            };
            delete restoredPurchase.Deleted_At;
            delete restoredPurchase.Deleted_By;
            delete restoredPurchase.Deletion_Reason;
            store.PURCHASES.push(restoredPurchase);
            recoveredPurchases.push(restoredPurchase);
            recoveredCount++;
            recoveredItems.push({ entityType: 'PURCHASE', id });
          }
        }

        for (const r of dump.tables['expenses'] || []) {
          const id = String(r['expense_id'] || '');
          if (!id || !wanted.has(`EXPENSE:${id}`)) continue;
          if (!Array.isArray(store.EXPENSES)) store.EXPENSES = [];
          if (!store.EXPENSES.some((e) => e.expenseId === id)) {
            const rec = {
              expenseId: id,
              idempotencyKey: String(r['idempotency_key'] || `REC-${id}`),
              expenseDate: String(r['expense_date'] || new Date().toISOString().slice(0, 10)),
              category: String(r['category'] || 'OTHER'),
              paymentMode: (String(r['payment_mode'] || 'CASH') as 'CASH' | 'UPI' | 'BANK' | 'CARD'),
              amount: Number(r['amount'] || 0),
              vendorName: String(r['vendor_name'] || ''),
              referenceNo: String(r['reference_no'] || ''),
              notes: String(r['notes'] || ''),
              status: (String(r['status'] || 'RECORDED') === 'VOIDED' ? 'VOIDED' : 'RECORDED') as 'RECORDED' | 'VOIDED',
              createdBy: String(r['created_by'] || 'recovered'),
              createdAt: String(r['created_at'] || new Date().toISOString()),
            };
            store.EXPENSES.push(rec);
            recoveredExpenses.push(rec);
            recoveredCount++;
            recoveredItems.push({ entityType: 'EXPENSE', id });
          }
        }

        for (const r of dump.tables['customer_enquiries'] || []) {
          const id = String(r['enquiry_id'] || '');
          if (!id || !wanted.has(`ENQUIRY:${id}`)) continue;
          if (!store.CUSTOMER_ENQUIRIES.some((e) => e.Enquiry_ID === id)) {
            const enq: CustomerEnquiryRecord = {
              Enquiry_ID: id,
              Customer_Name: String(r['customer_name'] || ''),
              Business_Name: String(r['business_name'] || ''),
              Email: String(r['email'] || ''),
              Mobile: String(r['mobile'] || ''),
              Requirement: String(r['requirement'] || ''),
              Message: String(r['message'] || ''),
              Status: (String(r['status'] || 'NEW') as CustomerEnquiryRecord['Status']),
              Date: String(r['date_str'] || r['date'] || new Date().toISOString()),
            };
            store.CUSTOMER_ENQUIRIES.unshift(enq);
            recoveredEnquiries.push(enq);
            recoveredCount++;
            recoveredItems.push({ entityType: 'ENQUIRY', id });
          }
        }

        for (const r of dump.tables['orders'] || []) {
          const id = String(r['order_id'] || '');
          if (!id || !wanted.has(`ORDER:${id}`)) continue;
          if (!store.ORDERS.some((o) => o.Order_ID === id)) {
            const restoredOrder: OrderRequestRecord = {
              Order_ID: id,
              Order_No: String(r['order_no'] || id),
              Date: String(r['date'] || new Date().toISOString()),
              Buyer_Type: String(r['source_role'] || 'CUSTOMER') === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER',
              Buyer_Name: String(r['customer_name'] || ''),
              Contact_Phone: String(r['contact_phone'] || ''),
              Buyer_User_ID: String(r['buyer_user_id'] || ''),
              ...(r['customer_code'] ? { Customer_Code: String(r['customer_code']) } : {}),
              Request_Kind: 'ORDER',
              Notes: String(r['notes'] || ''),
              Items: Array.isArray(r['items']) ? (r['items'] as OrderRequestItem[]) : [],
              Subtotal: Number(r['subtotal_amount'] ?? 0),
              Gst_Amount: Number(r['gst_amount'] ?? 0),
              Gst_Enabled: Boolean(r['gst_enabled']),
              Total_Qty: Number(r['total_quantity'] ?? 0),
              Total_Amount: Number(r['total_amount'] ?? 0),
              Estimated_Points: 0,
              Status: (String(r['status'] || 'PENDING') as StaffOrderStatus),
              ...(r['staff_user_id'] ? { Staff_User_ID: String(r['staff_user_id']) } : {}),
              ...(r['staff_code'] ? { Staff_Code: String(r['staff_code']) } : {}),
              ...(r['staff_name'] ? { Staff_Name: String(r['staff_name']) } : {}),
              ...(r['idempotency_key'] ? { Idempotency_Key: String(r['idempotency_key']) } : {}),
              Is_Deleted: false,
            };
            delete restoredOrder.Deleted_At;
            delete restoredOrder.Deleted_By;
            delete restoredOrder.Deletion_Reason;
            store.ORDERS.unshift(restoredOrder);
            recoveredOrders.push(restoredOrder);
            recoveredCount++;
            recoveredItems.push({ entityType: 'ORDER', id });
          }
        }

        for (const s of selections as Array<{ entityType?: string; id?: string }>) {
          const et = String(s.entityType || '').toUpperCase() as SoftDeleteEntityType;
          const sid = String(s.id || '');
          if (sid && ['PRODUCT', 'SALE', 'PURCHASE', 'EXPENSE', 'ENQUIRY', 'ORDER', 'USER'].includes(et)) {
            restorePairs.push({ entityType: et, id: sid });
            if (Array.isArray(store.RECYCLE_BIN)) {
              store.RECYCLE_BIN = store.RECYCLE_BIN.filter((it) => !(it.entityType === et && it.id === sid));
            }
          }
        }
      });

      for (const pair of restorePairs) {
        await restoreEntityInPostgres(pair.entityType, pair.id);
      }
      if (recoveredProducts.length > 0) {
        await syncProductsToPostgres(recoveredProducts);
      }
      for (const rs of recoveredSales) {
        await mirrorSaleToPostgres(rs.sale, rs.items);
      }
      for (const rp of recoveredPurchases) {
        await mirrorPurchaseToPostgres(rp);
      }
      for (const re of recoveredExpenses) {
        await mirrorExpenseToPostgres(re);
      }
      for (const rq of recoveredEnquiries) {
        await mirrorEnquiryToPostgres(rq);
      }
      for (const ro of recoveredOrders) {
        await mirrorOrderToPostgres(ro);
      }

      if (hasPostgresEnv()) {
        const s = loadStore();
        await hydrateStoreFromPostgres(s);
        saveStore(s);
      }

      logErpAuditEvent({
        eventType: 'SELECTIVE_BACKUP_RECOVERY',
        severity: 'WARN',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: located.target.backupId,
        extra: { recoveredCount, recoveredItems },
      });

      res.json({ ok: true, backupId: located.target.backupId, recoveredCount, recoveredItems });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Selective recovery failed.' });
    }
  });

  app.get('/api/owner/overview-charts', requireAuth(['OWNER']), async (_req, res) => {
    const store = loadStore();
    const liveProducts: ProductRecord[] = store.PRODUCTS;
    const now = new Date();
    const todayPrefix = now.toISOString().slice(0, 10);
    const pointValueInr = Number(store.SETTINGS.pointValueInr ?? 1);

    const getCost = (p: ProductRecord): number => {
      if (Number(p.Purchase_Price || 0) > 0) return Number(p.Purchase_Price);
      const pur = store.PURCHASES.find(
        (pr: any) =>
          pr.Product_ID === p.Product_ID ||
          (pr.SKU && p.SKU && String(pr.SKU).toLowerCase() === String(p.SKU).toLowerCase())
      );
      if (pur && Number(pur.Purchase_Price || 0) > 0) return Number(pur.Purchase_Price);
      if (pur && Number(pur.Total_Amount || 0) > 0 && Number(pur.Quantity || 0) > 0) {
        return Number(pur.Total_Amount) / Number(pur.Quantity);
      }
      if (Number(p.Retail_Price || 0) > 0) return Number(p.Retail_Price) * 0.65;
      if (Number(p.MRP || 0) > 0) return Number(p.MRP) * 0.6;
      return 100;
    };

    const productById = new Map<string, ProductRecord>();
    const costByPid = new Map<string, number>();
    for (const p of liveProducts) {
      productById.set(p.Product_ID, p);
      costByPid.set(p.Product_ID, getCost(p));
    }

    // Build last 14 calendar days
    const dailyMap = new Map<
      string,
      { date: string; label: string; sales: number; purchases: number; cogs: number; expenses: number }
    >();
    const dailyOrder: string[] = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      const iso = d.toISOString().slice(0, 10);
      const label = d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
      dailyOrder.push(iso);
      dailyMap.set(iso, { date: iso, label, sales: 0, purchases: 0, cogs: 0, expenses: 0 });
    }

    // Build last 6 calendar months
    const monthlyMap = new Map<
      string,
      { monthKey: string; label: string; sales: number; purchases: number; cogs: number; expenses: number }
    >();
    const monthlyOrder: string[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const key = d.toISOString().slice(0, 7);
      const label = d.toLocaleDateString('en-IN', { month: 'short', year: '2-digit', timeZone: 'UTC' });
      monthlyOrder.push(key);
      monthlyMap.set(key, { monthKey: key, label, sales: 0, purchases: 0, cogs: 0, expenses: 0 });
    }

    const saleDateById = new Map<string, string>();
    let todaySales = 0;
    let todaySalesCount = 0;
    let todayExpenses = 0;
    let totalRevenue = 0;
    let totalCogs = 0;
    let totalExpenses = 0;
    let pendingCreditTotal = 0;
    let pendingCreditCount = 0;

    for (const s of store.SALES) {
      if (!isFinalizedSale(s)) continue;
      const amt = Number(s.Total_Amount || 0);
      const exp = Number((Number(s.Points_Earned || 0) * pointValueInr).toFixed(2));
      totalRevenue += amt;
      totalExpenses += exp;
      const dKey = String(s.Date || '').slice(0, 10);
      const mKey = String(s.Date || '').slice(0, 7);
      saleDateById.set(s.Sale_ID, dKey);

      if (dKey === todayPrefix) {
        todaySales += amt;
        todaySalesCount += 1;
        todayExpenses += exp;
      }
      const dBucket = dailyMap.get(dKey);
      if (dBucket) {
        dBucket.sales += amt;
        dBucket.expenses += exp;
      }
      const mBucket = monthlyMap.get(mKey);
      if (mBucket) {
        mBucket.sales += amt;
        mBucket.expenses += exp;
      }
      if (String(s.Payment_Mode || '').toUpperCase() === 'CREDIT' && (s.Credit_Status || 'PENDING') !== 'PAID') {
        pendingCreditTotal += amt;
        pendingCreditCount += 1;
      }
    }

    const categorySalesMap = new Map<string, { category: string; revenue: number; units: number }>();
    let todayCogs = 0;
    for (const item of store.SALE_ITEMS) {
      const dKey = saleDateById.get(item.Sale_ID);
      if (!dKey) continue; // Only finalized sales
      const qty = Number(item.Quantity || 0);
      const unitCost = costByPid.get(item.Product_ID) ?? 0;
      const itemCogs = qty * unitCost;
      totalCogs += itemCogs;
      if (dKey === todayPrefix) todayCogs += itemCogs;
      const dBucket = dailyMap.get(dKey);
      if (dBucket) dBucket.cogs += itemCogs;
      const mBucket = monthlyMap.get(dKey.slice(0, 7));
      if (mBucket) mBucket.cogs += itemCogs;

      const prod = productById.get(item.Product_ID);
      const cat = String(prod?.Category || 'General').trim() || 'General';
      const cEntry = categorySalesMap.get(cat) || { category: cat, revenue: 0, units: 0 };
      cEntry.revenue += Number(item.Line_Total || 0);
      cEntry.units += qty;
      categorySalesMap.set(cat, cEntry);
    }

    let todayPurchase = 0;
    let todayPurchaseCount = 0;
    for (const pur of store.PURCHASES) {
      const amt = Number(pur.Total_Amount || 0);
      const dKey = String(pur.Date || '').slice(0, 10);
      const mKey = String(pur.Date || '').slice(0, 7);
      if (dKey === todayPrefix) {
        todayPurchase += amt;
        todayPurchaseCount += 1;
      }
      const dBucket = dailyMap.get(dKey);
      if (dBucket) dBucket.purchases += amt;
      const mBucket = monthlyMap.get(mKey);
      if (mBucket) mBucket.purchases += amt;
    }

    const stockDistMap = new Map<
      string,
      { category: string; stockCostValue: number; stockRetailValue: number; units: number; productCount: number }
    >();
    let totalUnits = 0;
    let stockCostValue = 0;
    let stockRetailValue = 0;
    let lowStockCount = 0;

    for (const p of liveProducts) {
      const units = Number(p.Current_Stock || 0);
      const costVal = units * (costByPid.get(p.Product_ID) ?? 0);
      const retVal = units * Number(p.Retail_Price || 0);
      totalUnits += units;
      stockCostValue += costVal;
      stockRetailValue += retVal;
      if (p.Status === 'ACTIVE' && units <= Number(p.Minimum_Stock || 0)) {
        lowStockCount += 1;
      }
      const cat = String(p.Category || 'General').trim() || 'General';
      const sEntry = stockDistMap.get(cat) || {
        category: cat,
        stockCostValue: 0,
        stockRetailValue: 0,
        units: 0,
        productCount: 0,
      };
      sEntry.stockCostValue += costVal;
      sEntry.stockRetailValue += retVal;
      sEntry.units += units;
      sEntry.productCount += 1;
      stockDistMap.set(cat, sEntry);
    }

    const todayGrossProfit = todaySales - todayCogs;
    const todayNetProfit = todayGrossProfit - todayExpenses;
    const overallNetOperatingProfit = totalRevenue - totalCogs - totalExpenses;

    const unifiedCustomersForKpi = await getUnifiedCustomers(store);
    const totalCustomers = unifiedCustomersForKpi.filter((u) => u.Active !== false).length;
    const totalMechanics = store.USERS.filter((u) => u.Role === 'MECHANIC' && u.Active !== false).length;
    const newOrdersCount = store.ORDERS.filter((o) => o.Status === 'NEW').length;
    const pendingOrdersCount = store.ORDERS.filter(
      (o) => o.Status === 'NEW' || o.Status === 'CONFIRMED'
    ).length;

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      kpis: {
        todaySales,
        todaySalesCount,
        todayPurchase,
        todayPurchaseCount,
        todayGrossProfit,
        todayExpenses,
        todayNetProfit,
        totalProducts: liveProducts.length,
        totalUnits,
        stockCostValue,
        stockRetailValue,
        lowStockCount,
        totalCustomers,
        totalMechanics,
        pendingOrdersCount,
        newOrdersCount,
        pendingCreditTotal,
        pendingCreditCount,
        overallNetOperatingProfit,
      },
      charts: {
        dailySales: dailyOrder.map((k) => {
          const b = dailyMap.get(k)!;
          const gp = b.sales - b.cogs;
          return {
            date: b.date,
            label: b.label,
            sales: Number(b.sales.toFixed(2)),
            purchases: Number(b.purchases.toFixed(2)),
            grossProfit: Number(gp.toFixed(2)),
            expenses: Number(b.expenses.toFixed(2)),
            netProfit: Number((gp - b.expenses).toFixed(2)),
          };
        }),
        monthlySales: monthlyOrder.map((k) => {
          const b = monthlyMap.get(k)!;
          const gp = b.sales - b.cogs;
          return {
            monthKey: b.monthKey,
            label: b.label,
            sales: Number(b.sales.toFixed(2)),
            purchases: Number(b.purchases.toFixed(2)),
            grossProfit: Number(gp.toFixed(2)),
            netProfit: Number((gp - b.expenses).toFixed(2)),
          };
        }),
        categorySales: Array.from(categorySalesMap.values())
          .sort((a, b) => b.revenue - a.revenue)
          .slice(0, 8),
        stockDistribution: Array.from(stockDistMap.values())
          .sort((a, b) => b.stockCostValue - a.stockCostValue || b.units - a.units)
          .slice(0, 8),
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

    if (!rawUrl || (hasPostgresEnv() && !forceRefresh && store.PRODUCTS.length > 0)) {
      const paged = paginateOwnerProducts(store.PRODUCTS, paginationQuery);
      res.setHeader('Cache-Control', 'no-store');
      res.json({
        ok: true,
        source: hasPostgresEnv() ? 'postgresql' : 'kms_store',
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
    const initialOwnerSession = resolveActiveOwnerSheetSession({
      store,
      rawUrl: check.url.toString(),
      req,
    });
    const hasActiveSheetOwnerToken = Boolean(initialOwnerSession.active && initialOwnerSession.token);
    const recentSync = !forceRefresh && hasActiveSheetOwnerToken ? lastOwnerSheetsSync.get(urlKey) : undefined;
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

      let ownerSession = resolveActiveOwnerSheetSession({
        store: latestStore,
        rawUrl: check.url.toString(),
        req,
      });
      let ownerToken = ownerSession.active ? ownerSession.token : '';
      if (!ownerToken) {
        ownerToken = await tryEnvAppsScriptOwnerAutoAuth(check.url);
        if (ownerToken) {
          ownerSession = resolveActiveOwnerSheetSession({
            store: loadStore(),
            rawUrl: check.url.toString(),
            req,
          });
        }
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
              /unauthorized|expired|session|invalid.*token|authentication required|invalid username or password|access denied|inactive/i.test(
                authResp.error
              )
            ) {
              authRejected = true;
              markOwnerSheetSessionExpired(check.url.toString());
            }
          }
        } catch (err) {
          ownerTimedOut = isAppsScriptTimeoutError(err);
          ownerAuthFailureReason =
            err instanceof Error ? err.message : 'Unable to call getOwnerProducts.';
        }
      } else {
        authRejected = true;
        ownerAuthFailureReason = ownerSession.expired
          ? 'Google Sheets Owner session has expired. Please authenticate again.'
          : 'Google Sheets Owner session is not active on this server.';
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

      const normalized = preserveNewerApprovedPrices(
        deduplicateNormalizedProducts(
          rawRows
            .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
            .filter((p): p is ProductRecord => p !== null)
        ),
        latestStore
      );

      let responseProducts = latestStore.PRODUCTS;
      if (usedOwnerAuth) {
        if (normalized.length === 0 && latestStore.PRODUCTS.length > 0) {
          responseProducts = latestStore.PRODUCTS;
        } else {
          const blockedDeletedIds = new Set(
            (latestStore.RECYCLE_BIN || []).filter((r) => r.entityType === 'PRODUCT').map((r) => r.id)
          );
          const { merged } = mergeNonDestructiveSheetProducts(latestStore.PRODUCTS, normalized, {
            overwriteStock: false,
            blockedDeletedIds,
          });
          latestStore.PRODUCTS = merged;
          saveStore(latestStore);
          void syncProductsToPostgres(merged, latestStore.PRICING_VERSION, latestStore.LAST_PRICE_UPDATED_AT);
          responseProducts = merged;
        }
      } else {
        responseProducts = normalized;
      }

      const missingOwnerPrices = responseProducts.some((p) => p.Purchase_Price <= 0 || p.Mechanic_Price <= 0);
      const pricingNotice =
        !usedOwnerAuth && missingOwnerPrices
          ? `Loaded public Google Sheets feed (${responseProducts.length} products) because getOwnerProducts is not supported by this script deployment (${ownerAuthFailureReason}). Deploy Code.gs v4.1 in Google Apps Script to enable Purchase_Price and Mechanic_Price.`
          : undefined;

      const source = usedOwnerAuth ? ('google_sheets_owner' as const) : ('google_sheets' as const);
      lastOwnerSheetsSync.set(urlKey, {
        syncedAt: Date.now(),
        ownerAuthLoaded: usedOwnerAuth,
        source,
        pricingNotice,
      });

      return {
        products: responseProducts,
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
        const ownerStatus = getOwnerSheetSessionStatusPayload(loadStore(), check.url.toString());
        res.setHeader('Cache-Control', 'no-store');
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          sheetsAuthExpired: ownerStatus.expired,
          sheetsAuthStatus: ownerStatus.status,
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

    let sheetSaved = false;
    let sheetVerified = false;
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
          if (!(saveResp.ok || saveResp.success) || saveResp.verified === false) {
            if (saveResp.error && /unauthorized|expired|session/i.test(saveResp.error)) {
              invalidateCachedAppsScriptToken(rawUrl);
            }
            res.status(502).json({
              ok: false,
              verified: false,
              error: saveResp.error || 'Google Sheets product save could not be verified.',
            });
            return;
          }
          if (saveResp.product?.Product_ID) {
            newProduct.Product_ID = String(saveResp.product.Product_ID);
          }
          sheetSaved = true;
          sheetVerified = saveResp.verified === true;
        } catch (err) {
          res.status(502).json({
            ok: false,
            verified: false,
            error:
              err instanceof Error
                ? `Could not save product to Google Sheets: ${err.message}`
                : 'Could not save product to Google Sheets.',
          });
          return;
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
    await syncProductsToPostgres([newProduct], store.PRICING_VERSION, store.LAST_PRICE_UPDATED_AT);
    if (store.STOCK_MOVEMENTS[0]?.Product_ID === newProduct.Product_ID) {
      await mirrorStockMovementsToPostgres([store.STOCK_MOVEMENTS[0]]);
    }
    logErpAuditEvent({
      eventType: 'PRODUCT_CREATED',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: newProduct.Product_ID,
      newValues: { SKU: newProduct.SKU, Product_Name: newProduct.Product_Name, Retail_Price: newProduct.Retail_Price },
    });
    invalidateOwnerProductsSyncCache();
    res.json({ ok: true, sheetSaved, verified: sheetVerified, product: newProduct });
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

    const hasExplicitPurchaseInput = ['Purchase_Price', 'purchasePrice', 'Purchase Price'].some(
      (k) => body[k] !== undefined && body[k] !== null && String(body[k]).trim() !== ''
    );
    const hasExplicitRetailInput = ['Retail_Price', 'retailPrice', 'Retail Price'].some(
      (k) => body[k] !== undefined && body[k] !== null && String(k).trim() !== ''
    );
    const hasExplicitMechInput = ['Mechanic_Price', 'mechanicPrice', 'Mechanic Price'].some(
      (k) => body[k] !== undefined && body[k] !== null && String(k).trim() !== ''
    );

    const requestedMrp = resolvePositiveOrExistingPrice(['MRP', 'mrp'], existing.MRP);
    const requestedPurchase = resolvePositiveOrExistingPrice(['Purchase_Price', 'purchasePrice', 'Purchase Price'], existing.Purchase_Price);
    const requestedRetail = resolvePositiveOrExistingPrice(['Retail_Price', 'retailPrice', 'Retail Price'], existing.Retail_Price);
    const requestedMechanic = resolvePositiveOrExistingPrice(['Mechanic_Price', 'mechanicPrice', 'Mechanic Price'], existing.Mechanic_Price);

    // 1. Purchase Price Protection: prevent accidental overwrites of an existing Purchase_Price
    const allowPurchasePriceEdit = body.allowPurchasePriceEdit === true;
    const isPurchasePriceChanging =
      hasExplicitPurchaseInput &&
      existing.Purchase_Price > 0 &&
      Math.abs(requestedPurchase - existing.Purchase_Price) >= 0.01;
    if (isPurchasePriceChanging && !allowPurchasePriceEdit) {
      res.status(400).json({
        ok: false,
        code: 'PURCHASE_PRICE_PROTECTED',
        error:
          'Purchase Price is protected against accidental changes. To modify it explicitly, confirm Owner override (allowPurchasePriceEdit: true) or record a verified purchase entry.',
        existingPurchasePrice: existing.Purchase_Price,
      });
      return;
    }

    const nextPurchase = isPurchasePriceChanging ? requestedPurchase : existing.Purchase_Price || requestedPurchase;
    const nextMrp = requestedMrp;
    const mrpChanged = Math.abs(nextMrp - existing.MRP) >= 0.01;
    const shouldAutoRecalcFromMrp =
      body.autoCalcFromMrp === true ||
      (mrpChanged && !hasExplicitRetailInput && !hasExplicitMechInput && nextMrp > 0 && nextPurchase > 0);

    let nextRetail = requestedRetail;
    let nextMechanic = requestedMechanic;
    let mrpPricingResult: ReturnType<typeof calculateMrpBasedPricing> | null = null;
    const pricingWarnings: string[] = [];

    if (shouldAutoRecalcFromMrp && nextMrp > 0 && nextPurchase > 0) {
      mrpPricingResult = calculateMrpBasedPricing({
        mrp: nextMrp,
        purchasePrice: nextPurchase,
        retailDiscountPct: Number.isFinite(Number(body.retailDiscountPct))
          ? Number(body.retailDiscountPct)
          : DEFAULT_MRP_RETAIL_DISCOUNT_PCT,
        mechanicDiscountPct: Number.isFinite(Number(body.mechanicDiscountPct))
          ? Number(body.mechanicDiscountPct)
          : DEFAULT_MRP_MECHANIC_DISCOUNT_PCT,
      });
      if (mrpPricingResult.flaggedForOwnerReview) {
        res.status(400).json({
          ok: false,
          code: 'PURCHASE_EXCEEDS_MRP',
          flaggedForOwnerReview: true,
          purchasePricePreserved: nextPurchase,
          error:
            mrpPricingResult.issues.map((i) => i.message).join(' ') ||
            'MRP is below Purchase Price. Purchase Price preserved for Owner review.',
          mrpPricing: mrpPricingResult,
        });
        return;
      }
      nextRetail = mrpPricingResult.retailPrice;
      nextMechanic = mrpPricingResult.mechanicPrice;
      pricingWarnings.push(...mrpPricingResult.warnings);
    }

    // 2. Financial validation when price fields are being edited
    const anyPriceFieldSent =
      mrpChanged ||
      hasExplicitPurchaseInput ||
      hasExplicitRetailInput ||
      hasExplicitMechInput ||
      shouldAutoRecalcFromMrp;
    if (anyPriceFieldSent) {
      if (nextPurchase > 0 && nextMrp > 0 && nextMrp < nextPurchase - 0.0001) {
        res.status(400).json({
          ok: false,
          code: 'PURCHASE_EXCEEDS_MRP',
          flaggedForOwnerReview: true,
          purchasePricePreserved: nextPurchase,
          error:
            'MRP cannot be below Purchase Price. Purchase Price has been preserved unchanged for Owner review.',
        });
        return;
      }
      if (nextPurchase > 0 && body.allowBelowPurchaseOverride !== true) {
        if (nextRetail > 0 && nextRetail < nextPurchase - 0.005) {
          res.status(400).json({
            ok: false,
            code: 'SELLING_BELOW_PURCHASE',
            error: `Retail Price (₹${nextRetail.toFixed(2)}) cannot be below Purchase Price (₹${nextPurchase.toFixed(2)}).`,
          });
          return;
        }
        if (nextMechanic > 0 && nextMechanic < nextPurchase - 0.005) {
          res.status(400).json({
            ok: false,
            code: 'SELLING_BELOW_PURCHASE',
            error: `Mechanic Price (₹${nextMechanic.toFixed(2)}) cannot be below Purchase Price (₹${nextPurchase.toFixed(2)}).`,
          });
          return;
        }
      }
      if (nextMrp > 0 && nextRetail > nextMrp + 0.005) {
        res.status(400).json({
          ok: false,
          code: 'RETAIL_EXCEEDS_MRP',
          error: `Retail Price (₹${nextRetail.toFixed(2)}) cannot exceed MRP (₹${nextMrp.toFixed(2)}).`,
        });
        return;
      }
      if (nextMrp > 0 && nextMechanic > nextMrp + 0.005) {
        res.status(400).json({
          ok: false,
          code: 'MECHANIC_EXCEEDS_MRP',
          error: `Mechanic Price (₹${nextMechanic.toFixed(2)}) cannot exceed MRP (₹${nextMrp.toFixed(2)}).`,
        });
        return;
      }
    }

    const updated: ProductRecord = {
      ...existing,
      Product_Name: nextName,
      SKU: nextSku,
      Category: nextCategory,
      Brand: nextBrand,
      MRP: nextMrp,
      Retail_Price: nextRetail,
      Mechanic_Price: nextMechanic,
      Purchase_Price: nextPurchase,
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
        try {
          const saveResp = await callAppsScript<{ product?: Record<string, unknown> }>(
            check.url,
            { action: 'saveProduct', token: ownerToken, product: updated },
            25000
          );
          if (!(saveResp.ok || saveResp.success) || saveResp.verified === false) {
            if (saveResp.error && /unauthorized|expired|session/i.test(saveResp.error)) {
              invalidateCachedAppsScriptToken(rawUrl);
            }
            res.status(502).json({
              ok: false,
              verified: false,
              error: saveResp.error || 'Could not save product update to Google Sheets.',
            });
            return;
          }
          sheetSaved = true;
        } catch (err) {
          res.status(502).json({
            ok: false,
            verified: false,
            error:
              err instanceof Error
                ? `Could not save product update to Google Sheets: ${err.message}`
                : 'Could not save product update to Google Sheets.',
          });
          return;
        }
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
    const priceChanged =
      Math.abs(updated.Retail_Price - existing.Retail_Price) >= 0.01 ||
      Math.abs(updated.Mechanic_Price - existing.Mechanic_Price) >= 0.01;
    let nextPricingVersion = Math.max(1, Number(store.PRICING_VERSION || 1));
    let priceUpdatedAt = store.LAST_PRICE_UPDATED_AT || new Date().toISOString();
    if (priceChanged) {
      nextPricingVersion += 1;
      priceUpdatedAt = new Date().toISOString();
      store.PRICING_VERSION = nextPricingVersion;
      store.LAST_PRICE_UPDATED_AT = priceUpdatedAt;
      updated.Pricing_Version = nextPricingVersion;
      updated.Last_Price_Updated_At = priceUpdatedAt;
      if (idx >= 0) store.PRODUCTS[idx] = updated;
      if (!Array.isArray(store.PRICING_VERSIONS)) store.PRICING_VERSIONS = [];
      store.PRICING_VERSIONS.unshift({
        version: nextPricingVersion,
        batchId: `MAN-${Date.now()}`,
        publishedBy: req.user?.username || 'owner',
        publishedAt: priceUpdatedAt,
        updatedCount: 1,
        sheetsSyncStatus: sheetSaved ? 'SYNCED' : 'FAILED',
        failedCount: sheetSaved ? 0 : 1,
        notes: `Manual Owner price edit for ${updated.Product_ID}`,
      });
      if (!Array.isArray(store.PRICE_HISTORY_AUDIT)) store.PRICE_HISTORY_AUDIT = [];
      const histEntry: PriceHistoryAuditRecord = {
        historyId: `PH-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
        productId: updated.Product_ID,
        productName: updated.Product_Name,
        sku: updated.SKU,
        brand: updated.Brand || '',
        previousPurchasePrice: existing.Purchase_Price,
        purchasePriceUsed: updated.Purchase_Price,
        mrp: updated.MRP,
        previousRetailPrice: existing.Retail_Price,
        newRetailPrice: updated.Retail_Price,
        previousMechanicPrice: existing.Mechanic_Price,
        newMechanicPrice: updated.Mechanic_Price,
        retailMarginPct:
          updated.Purchase_Price > 0
            ? roundCurrency(((updated.Retail_Price - updated.Purchase_Price) / updated.Purchase_Price) * 100, 2)
            : 0,
        mechanicMarginPct:
          updated.Purchase_Price > 0
            ? roundCurrency(((updated.Mechanic_Price - updated.Purchase_Price) / updated.Purchase_Price) * 100, 2)
            : 0,
        updateType: 'Manual Owner Price Adjustment',
        updatedBy: req.user?.username || 'owner',
        approvalDate: priceUpdatedAt,
        approvalStatus: 'APPROVED',
        sheetsSyncStatus: sheetSaved ? 'SYNCED' : 'FAILED',
      };
      store.PRICE_HISTORY_AUDIT.unshift(histEntry);
      if (store.PRICE_HISTORY_AUDIT.length > 10000) {
        store.PRICE_HISTORY_AUDIT = store.PRICE_HISTORY_AUDIT.slice(0, 10000);
      }
      void mirrorPriceHistoryEntriesToPostgres([histEntry]);
      void mirrorPricingVersionToPostgres({
        version: nextPricingVersion,
        batchId: store.PRICING_VERSIONS[0].batchId,
        publishedBy: req.user?.username || 'owner',
        publishedAt: priceUpdatedAt,
        updatedCount: 1,
        sheetsSyncStatus: sheetSaved ? 'SYNCED' : 'FAILED',
        failedCount: sheetSaved ? 0 : 1,
        notes: store.PRICING_VERSIONS[0].notes,
      });
    }
    if (
      Math.abs(updated.MRP - existing.MRP) >= 0.01 ||
      Math.abs(updated.Purchase_Price - existing.Purchase_Price) >= 0.01 ||
      priceChanged
    ) {
      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'OWNER_PRICE_UPDATE',
        severity: isPurchasePriceChanging ? 'WARN' : 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: req.path,
        outcome: 'SUCCESS',
        details: {
          productId: updated.Product_ID,
          oldMrp: existing.MRP,
          newMrp: updated.MRP,
          oldPurchase: existing.Purchase_Price,
          newPurchase: updated.Purchase_Price,
          oldRetail: existing.Retail_Price,
          newRetail: updated.Retail_Price,
          oldMechanic: existing.Mechanic_Price,
          newMechanic: updated.Mechanic_Price,
          allowPurchasePriceEdit,
          autoRecalcFromMrp: shouldAutoRecalcFromMrp,
        },
      });
    }
    saveStore(store);
    await syncProductsToPostgres([updated], nextPricingVersion, priceUpdatedAt);
    publicSheetCatalogCache = null;
    invalidateOwnerProductsSyncCache();
    res.json({
      ok: true,
      sheetSaved,
      product: updated,
      pricingVersion: nextPricingVersion,
      lastPriceUpdatedAt: priceUpdatedAt,
      ...(pricingWarnings.length > 0 ? { pricingWarnings } : {}),
      ...(mrpPricingResult ? { mrpPricing: mrpPricingResult } : {}),
    });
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

    // Non-destructively merge Google Sheets snapshot updates without wiping PG ERP catalog rows
    const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
    const incomingSnapshots: ProductRecord[] = postSnapshots.map((s) => {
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
    if (incomingSnapshots.length > 0) {
      const { merged } = mergeNonDestructiveSheetProducts(store.PRODUCTS, incomingSnapshots, {
        overwriteStock: false,
      });
      store.PRODUCTS = merged;
      saveStore(store);
      void syncProductsToPostgres(merged, store.PRICING_VERSION, store.LAST_PRICE_UPDATED_AT);
    }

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

  type AppsScriptGetAction =
    | 'health'
    | 'ping'
    | 'testConnection'
    | 'diagnostics'
    | 'status'
    | 'version'
    | 'products'
    | 'getProducts'
    | 'getAllProducts'
    | 'product'
    | 'getProductDetails'
    | 'categories'
    | 'getCategories'
    | 'productImages'
    | 'getProductImages'
    | 'search'
    | 'authStatus'
    | 'productImage';

  function buildAppsScriptApiUrl(
    baseUrl: URL,
    action: AppsScriptGetAction,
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
    verified?: boolean;
    errorCode?: string;
    error?: string;
    message?: string;
    version?: string;
  };

  async function fetchAppsScriptJson<T extends Record<string, unknown>>(
    targetUrl: URL,
    init: RequestInit = {},
    timeoutMs = 30000,
    options: { allowRetry?: boolean; maxRetries?: number } = {}
  ): Promise<T & AppsScriptJsonResponse> {
    const method = String(init.method || 'GET').toUpperCase();
    const allowRetry = options.allowRetry ?? method === 'GET';
    const parsed = await executeAppsScriptFetchWithRetry<T>({
      url: targetUrl.toString(),
      init,
      timeoutMs,
      allowRetry,
      maxRetries: options.maxRetries ?? 2,
    });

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
          `Apps Script returned "${parsed.error}". Your deployed script needs the updated Code.gs (v4.2) for authenticated endpoints (getOwnerProducts, getMechanicProducts, verifySession, checkOwnerPasswordStatus, updateMechanicPricesBatch, updateProductsCategoryBatch, syncProductsBatch, diagnostics). Click "Download Apps Script v4.2", paste it in Extensions > Apps Script, Save, then Deploy > Manage deployments > Edit > Version: New version > Deploy.`,
      };
    }

    return parsed;
  }

  async function callAppsScriptGet<T extends Record<string, unknown>>(
    baseUrl: URL,
    action: AppsScriptGetAction,
    extraParams: Record<string, string> = {},
    timeoutMs = 30000
  ): Promise<T & AppsScriptJsonResponse> {
    const apiUrl = buildAppsScriptApiUrl(baseUrl, action, extraParams);
    return fetchAppsScriptJson<T>(apiUrl, { method: 'GET' }, timeoutMs, { allowRetry: true });
  }

  async function callAppsScript<T extends Record<string, unknown>>(
    url: URL,
    payload: Record<string, unknown>,
    timeoutMs = 30000
  ): Promise<T & AppsScriptJsonResponse> {
    const allowRetry = isReadOnlyAppsScriptAction(payload?.action);
    return fetchAppsScriptJson<T>(
      url,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      },
      timeoutMs,
      { allowRetry }
    );
  }

  async function tryEnvAppsScriptOwnerAutoAuth(url: URL): Promise<string> {
    const envUser = String(process.env.APPS_SCRIPT_OWNER_USERNAME || '').trim();
    const envPass = String(process.env.APPS_SCRIPT_OWNER_PASSWORD || '');
    if (!envUser || !envPass) return '';
    const urlKey = getNormalizedAppsScriptKey(url.toString());
    if (explicitOwnerSheetLogoutUrls.has(urlKey)) return '';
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
    const rawSku = String(pickField(['SKU', 'sku']) || '').trim();

    const rawSkuKey = rawSku.toUpperCase();
    const existing =
      existingLookup instanceof Map
        ? rawSkuKey
          ? existingLookup.get(rawSkuKey)
          : undefined
        : (rawId ? existingLookup.byId.get(rawId) : undefined) ||
          (!rawId && rawSkuKey ? existingLookup.bySkuUnique.get(rawSkuKey) : undefined);

    const resolvedName = rawName || existing?.Product_Name || rawId;
    const sku = rawSku || existing?.SKU || '';
    if (!resolvedName && !sku) return null;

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

    const currentStock = Math.max(
      0,
      Math.floor(parseSheetNum(pickField(['Current_Stock', 'currentStock', 'current_stock', 'Current Stock'])) ?? existing?.Current_Stock ?? 0)
    );
    const minimumStock = Math.max(
      0,
      Math.floor(parseSheetNum(pickField(['Minimum_Stock', 'minimumStock', 'minimum_stock', 'Minimum Stock'])) ?? existing?.Minimum_Stock ?? 0)
    );
    const rawStatus = String(pickField(['Status', 'status']) || existing?.Status || 'ACTIVE').trim().toUpperCase();
    const status: 'ACTIVE' | 'INACTIVE' = rawStatus === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

    const brand = String(pickField(['Brand', 'brand']) || existing?.Brand || '').trim();
    const category = String(pickField(['Category', 'category']) || existing?.Category || 'General').trim() || 'General';
    const sheetZohoItemId = String(
      pickField(['Zoho_Item_ID', 'zohoItemId', 'zoho_item_id', 'Zoho Item ID']) || existing?.Zoho_Item_ID || ''
    ).trim();
    const rawImgCandidate = String(pickField(['Image_URL', 'imageUrl', 'image_url', 'Image URL']) || '').trim();
    const sanitizedIncomingImg = rawImgCandidate
      ? sanitizeImageUrl(rawImgCandidate, resolvedName || sku, category, sku || rawId)
      : '';
    const resolvedImageUrl =
      sanitizedIncomingImg ||
      (existing?.Image_URL
        ? sanitizeImageUrl(existing.Image_URL, resolvedName || sku, category, sku || rawId)
        : '');
    return {
      Product_ID:
        rawId ||
        existing?.Product_ID ||
        (sku ? `PRD-${sku.replace(/[^a-zA-Z0-9_-]/g, '')}` : ''),
      Product_Name: resolvedName || sku,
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
      Image_URL: resolvedImageUrl,
      ...(sheetZohoItemId ? { Zoho_Item_ID: sheetZohoItemId } : {}),
    };
  }

  function deduplicateNormalizedProducts(products: ProductRecord[]): ProductRecord[] {
    const out: ProductRecord[] = [];
    const indexByPid = new Map<string, number>();
    for (const item of products) {
      const pid = String(item.Product_ID || '').trim();
      if (!pid) {
        out.push(item);
        continue;
      }
      const existingIdx = indexByPid.get(pid);
      if (existingIdx !== undefined) {
        out[existingIdx] = item;
      } else {
        indexByPid.set(pid, out.length);
        out.push(item);
      }
    }
    return out;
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

  app.get('/api/owner/apps-script-code/download', requireAuth(['OWNER']), (_req, res) => {
    try {
      const codePath = path.resolve(__dirname, 'google-apps-script', 'Code.gs');
      if (!codePath.startsWith(path.resolve(__dirname) + path.sep)) {
        res.status(403).json({ ok: false, error: 'Access denied.' });
        return;
      }
      const rawBytes = fs.readFileSync(codePath);
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="Code.gs"');
      res.setHeader('Content-Length', String(rawBytes.length));
      res.setHeader('Cache-Control', 'no-store');
      res.send(rawBytes);
    } catch {
      res.status(500).json({ ok: false, error: 'Could not read Code.gs file for download.' });
    }
  });

  app.get('/api/owner/sheets-auth/status', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    res.setHeader('Cache-Control', 'no-store');
    if (!rawUrl) {
      res.json({
        ok: true,
        status: 'NOT_AUTHENTICATED',
        connected: false,
        expired: false,
        username: '',
        portalUsername: req.user?.username || '',
        role: '',
        expiresAt: 0,
        expiredAt: 0,
        appsScriptUrl: '',
        verifiedRemotely: false,
        cachedProductCount: store.PRODUCTS.length,
      });
      return;
    }

    let resolvedSession = resolveActiveOwnerSheetSession({ store, rawUrl, req });
    let verifiedRemotely = false;
    if (resolvedSession.active && resolvedSession.token && (req.query.verify === '1' || req.query.verify === 'true')) {
      const check = validateAppsScriptUrl(rawUrl);
      if (check.ok) {
        try {
          const vResp = await callAppsScript<{ valid?: boolean; error?: string }>(
            check.url,
            { action: 'verifySession', token: resolvedSession.token, expectedRole: 'OWNER' },
            10000
          );
          if ((vResp.ok || vResp.success) && vResp.valid !== false) {
            verifiedRemotely = true;
          } else if (
            vResp.error &&
            /expired|invalid.*token|inactive|mismatch|unauthorized|authentication required|access denied/i.test(
              vResp.error
            )
          ) {
            markOwnerSheetSessionExpired(
              check.url.toString(),
              resolvedSession.username,
              resolvedSession.expiresAt
            );
            resolvedSession = resolveActiveOwnerSheetSession({ store: loadStore(), rawUrl, req });
          }
        } catch {
          // Transient outage must preserve local persisted session status
        }
      }
    }

    res.json({
      ok: true,
      status: resolvedSession.status,
      connected: Boolean(resolvedSession.active && resolvedSession.token),
      expired: resolvedSession.expired,
      username: resolvedSession.username,
      portalUsername: resolvedSession.portalUsername,
      role: resolvedSession.role,
      expiresAt: resolvedSession.expiresAt,
      expiredAt: resolvedSession.expiredAt,
      appsScriptUrl: resolvedSession.appsScriptUrl,
      verifiedRemotely,
      cachedProductCount: store.PRODUCTS.length,
    });
  });

  app.post('/api/owner/sheets-auth', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const sheetUsername = cleanAuthInput(req.body?.username);
    const sheetPassword = String(req.body?.password ?? '');
    const identifierKind: 'username' | 'phone' = isAuthPhoneInput(sheetUsername) ? 'phone' : 'username';
    res.setHeader('Cache-Control', 'no-store');

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, sheetsCredentialError: true, error: check.error });
      return;
    }
    if (!sheetUsername || !sheetPassword) {
      res.status(400).json({
        ok: false,
        sheetsCredentialError: true,
        error: 'Google Sheet Owner username (or 10-digit Phone) and password from the USERS tab are required.',
      });
      return;
    }

    try {
      type SheetLoginResp = AppsScriptJsonResponse & {
        token?: string;
        sessionToken?: string;
        accessToken?: string;
        reasonCode?: string;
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
        30000
      );
      let sheetToken = String(loginResp.token || loginResp.sessionToken || loginResp.accessToken || '').trim();
      const normalizedPhoneAttempt =
        identifierKind === 'phone' ? normalizeAuthPhoneDigits(sheetUsername) : '';
      const alternateUsername =
        normalizedPhoneAttempt && normalizedPhoneAttempt !== sheetUsername
          ? normalizedPhoneAttempt
          : sheetUsername !== sheetUsername.toLowerCase()
            ? sheetUsername.toLowerCase()
            : '';
      if ((!(loginResp.ok || loginResp.success) || !sheetToken) && alternateUsername) {
        const altAttempt = await callAppsScript<SheetLoginResp>(
          check.url,
          {
            action: 'login',
            username: alternateUsername,
            password: sheetPassword,
            expectedRole: 'OWNER',
            skipProducts: true,
          },
          30000
        );
        const altToken = String(altAttempt.token || altAttempt.sessionToken || altAttempt.accessToken || '').trim();
        if ((altAttempt.ok || altAttempt.success) && altToken) {
          loginResp = altAttempt;
          sheetToken = altToken;
        }
      }

      if (!(loginResp.ok === true || loginResp.success === true) || !sheetToken) {
        const remoteVersion = String(loginResp.version || '').trim();
        const reasonCode = String(loginResp.reasonCode || 'SHEET_REJECTED').trim();
        const baseErr =
          loginResp.error ||
          'Google Sheet Owner authentication failed. Verify the Owner username/10-digit Phone and password in your Google Sheet USERS tab.';
        let hashFormat: string | undefined =
          typeof (loginResp as { hashFormat?: unknown }).hashFormat === 'string'
            ? String((loginResp as { hashFormat?: unknown }).hashFormat).trim()
            : undefined;
        let hashFormatValid: boolean | undefined;
        if (reasonCode === 'INVALID_PASSWORD') {
          try {
            const statusResp = await callAppsScript<{
              found?: boolean;
              hashFormat?: string;
              hashFormatValid?: boolean;
            }>(
              check.url,
              { action: 'checkOwnerPasswordStatus', username: sheetUsername },
              8000
            );
            if (statusResp.ok && statusResp.found) {
              if (!hashFormat && typeof statusResp.hashFormat === 'string') {
                hashFormat = statusResp.hashFormat;
              }
              if (typeof statusResp.hashFormatValid === 'boolean') {
                hashFormatValid = statusResp.hashFormatValid;
              }
            }
          } catch {
            // Diagnostic probe is best-effort only
          }
        }
        const hints: string[] = [];
        if (remoteVersion && remoteVersion !== '4.2') {
          hints.push(
            `The configured Web App URL is still running Apps Script v${remoteVersion} (not v4.2) — deploy a New version in Extensions > Apps Script so phone normalization, whitespace handling, and diagnostics are active.`
          );
        }
        if (hashFormat === 'SCRYPT_HEX_INCOMPATIBLE') {
          hints.push(
            'The USERS tab Password_Hash is in 128-char hex scrypt format (local ERP format), which does not match Apps Script 44-char SHA-256 Base64.'
          );
        } else if (hashFormatValid === false) {
          hints.push(
            'The USERS tab Password_Hash does not match Apps Script 44-char SHA-256 Base64 format.'
          );
        }
        if (/invalid username or password/i.test(baseErr)) {
          hints.push(
            'Use the exact Username (or 10-digit Phone) and Password from the Google Sheet USERS tab — not your Google Account email/password or local ERP login.'
          );
        }
        const errMsg = hints.length > 0 ? `${baseErr} ${hints.join(' ')}` : baseErr;
        const statusCode = /inactive|not owner|login portal|access denied|role/i.test(baseErr) ? 403 : 401;
        logServerAuthDiagnostic('warn', {
          endpoint: '/api/owner/sheets-auth',
          outcome: 'REJECTED',
          reasonCode,
          credentialSource: 'GOOGLE_SHEETS_USERS',
          expectedRole: 'OWNER',
          identifierKind,
          sheetReachable: true,
          appsScriptVersion: remoteVersion || undefined,
        });
        res.status(statusCode).json({
          ok: false,
          sheetsCredentialError: true,
          reasonCode,
          ...(hashFormat ? { hashFormat } : {}),
          ...(typeof hashFormatValid === 'boolean' ? { hashFormatValid } : {}),
          ...(remoteVersion ? { appsScriptVersion: remoteVersion } : {}),
          error: errMsg,
        });
        return;
      }

      // Enforce OWNER role even against v4.0 deployments that may omit expectedRole checks
      const resolvedRole = String(
        loginResp.user?.role || extractAppsScriptTokenRole(sheetToken) || ''
      )
        .trim()
        .toUpperCase();
      if (resolvedRole && resolvedRole !== 'OWNER') {
        logServerAuthDiagnostic('warn', {
          endpoint: '/api/owner/sheets-auth',
          outcome: 'REJECTED',
          reasonCode: 'ROLE_MISMATCH',
          credentialSource: 'GOOGLE_SHEETS_USERS',
          expectedRole: 'OWNER',
          identifierKind,
          sheetReachable: true,
        });
        res.status(403).json({
          ok: false,
          sheetsCredentialError: true,
          error: `Access denied: account role is ${resolvedRole}. Only active OWNER accounts in the USERS sheet can access the Owner Private Price Feed.`,
        });
        return;
      }
      logServerAuthDiagnostic('info', {
        endpoint: '/api/owner/sheets-auth',
        outcome: 'SUCCESS',
        reasonCode: 'OK',
        credentialSource: 'GOOGLE_SHEETS_USERS',
        expectedRole: 'OWNER',
        identifierKind,
        sheetReachable: true,
        appsScriptVersion: String(loginResp.version || '').trim() || undefined,
      });

      // Verify getOwnerProducts succeeds before persisting the session token
      const ownerProdsResp = await callAppsScript<{
        products?: Array<Record<string, unknown>>;
        total?: number;
      }>(check.url, { action: 'getOwnerProducts', token: sheetToken, bypassCache: true }, 25000);

      if (!(ownerProdsResp.ok === true || ownerProdsResp.success === true) || !Array.isArray(ownerProdsResp.products)) {
        const prodErr = ownerProdsResp.error || 'Authenticated login succeeded, but getOwnerProducts failed.';
        const isAuthRejection = /unauthorized|expired|session|invalid.*token|authentication required|access denied|inactive|role/i.test(
          prodErr
        );
        res.status(isAuthRejection ? 403 : 502).json({
          ok: false,
          sheetsCredentialError: isAuthRejection,
          error: prodErr,
        });
        return;
      }

      const verifiedUser = String(loginResp.user?.username || sheetUsername).trim().toLowerCase();
      cacheAppsScriptToken(check.url.toString(), verifiedUser, 'OWNER', sheetToken, {
        portalUsername: req.user?.username,
        portalUserId: req.user?.userId,
      });

      const latestStore = loadStore();
      const existingMaps = buildExistingProductLookupMaps(latestStore.PRODUCTS);
      const normalized = preserveNewerApprovedPrices(
        deduplicateNormalizedProducts(
          ownerProdsResp.products
            .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
            .filter((p): p is ProductRecord => p !== null)
        ),
        latestStore
      );

      let totalSyncedProducts = latestStore.PRODUCTS.length;
      if (normalized.length > 0) {
        const blockedDeletedIds = new Set(
          (latestStore.RECYCLE_BIN || []).filter((r) => r.entityType === 'PRODUCT').map((r) => r.id)
        );
        const { merged } = mergeNonDestructiveSheetProducts(latestStore.PRODUCTS, normalized, {
          overwriteStock: false,
          blockedDeletedIds,
        });
        latestStore.PRODUCTS = merged;
        if (!latestStore.SETTINGS.appsScriptUrl) {
          latestStore.SETTINGS.appsScriptUrl = check.url.toString();
        }
        saveStore(latestStore);
        void syncProductsToPostgres(merged, latestStore.PRICING_VERSION, latestStore.LAST_PRICE_UPDATED_AT);
        totalSyncedProducts = normalized.length;
      } else if (!latestStore.SETTINGS.appsScriptUrl) {
        latestStore.SETTINGS.appsScriptUrl = check.url.toString();
        saveStore(latestStore);
      }
      invalidateOwnerProductsSyncCache(check.url.toString());

      const activeSession = resolveActiveOwnerSheetSession({
        store: loadStore(),
        rawUrl: check.url.toString(),
        req,
      });
      res.json({
        ok: true,
        status: activeSession.status,
        connected: Boolean(activeSession.active && activeSession.token),
        expired: false,
        username: activeSession.username || verifiedUser,
        portalUsername: activeSession.portalUsername || req.user?.username || '',
        role: 'OWNER',
        expiresAt: activeSession.expiresAt || extractAppsScriptTokenExpiry(sheetToken),
        appsScriptUrl: activeSession.appsScriptUrl,
        totalProducts: totalSyncedProducts,
        withPurchasePrice: latestStore.PRODUCTS.filter((p) => p.Purchase_Price > 0).length,
        withMechanicPrice: latestStore.PRODUCTS.filter((p) => p.Mechanic_Price > 0).length,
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
    res.setHeader('Cache-Control', 'no-store');
    if (rawUrl) {
      explicitOwnerSheetLogoutUrls.add(getNormalizedAppsScriptKey(rawUrl));
      invalidateCachedAppsScriptToken(rawUrl, undefined, 'OWNER');
      invalidateOwnerProductsSyncCache(rawUrl);
    } else {
      cachedSheetOwnerTokens.clear();
      expiredSheetOwnerMeta.clear();
      clearPersistedAppsScriptTokens({
        storePath: STORE_PATH,
        loadLatestStore: loadStore,
        role: 'OWNER',
      });
      invalidateOwnerProductsSyncCache();
    }
    res.json({ ok: true, status: 'NOT_AUTHENTICATED', connected: false, expired: false });
  });

  app.post('/api/owner/sheets-auth/password-status', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const username = String(req.body?.username || '').trim();
    res.setHeader('Cache-Control', 'no-store');

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    if (!username) {
      res.status(400).json({
        ok: false,
        error: 'Enter the existing Owner Username (or 10-digit Phone) from the Google Sheet USERS tab.',
      });
      return;
    }

    try {
      type PasswordStatusResp = AppsScriptJsonResponse & {
        found?: boolean;
        username?: string;
        role?: string;
        active?: boolean;
        saltPopulated?: boolean;
        hashPopulated?: boolean;
        hashFormatValid?: boolean;
        setupEligible?: boolean;
        duplicateOwnerCount?: number;
        message?: string;
      };
      const resp = await callAppsScript<PasswordStatusResp>(
        check.url,
        { action: 'checkOwnerPasswordStatus', username },
        15000
      );
      const errText = String(resp.error || '').trim();
      if (/invalid api action/i.test(errText)) {
        res.status(409).json({
          ok: false,
          outdatedAppsScript: true,
          error:
            'Your deployed Apps Script does not include the one-time Owner password setup helper yet. Click "Download Apps Script v4.2", paste into Extensions → Apps Script, and deploy a New version.',
        });
        return;
      }
      if (!(resp.ok === true || resp.success === true)) {
        res.status(400).json({
          ok: false,
          error: errText || 'Unable to inspect Owner account status in Google Sheet USERS tab.',
        });
        return;
      }

      res.json({
        ok: true,
        version: String(resp.version || '').trim() || undefined,
        found: Boolean(resp.found),
        ...(resp.username ? { username: String(resp.username).trim().toLowerCase() } : {}),
        ...(resp.role ? { role: String(resp.role).trim().toUpperCase() } : {}),
        ...(typeof resp.active === 'boolean' ? { active: resp.active } : {}),
        saltPopulated: Boolean(resp.saltPopulated),
        hashPopulated: Boolean(resp.hashPopulated),
        ...(typeof resp.hashFormatValid === 'boolean' ? { hashFormatValid: resp.hashFormatValid } : {}),
        setupEligible: Boolean(resp.setupEligible),
        ...(typeof resp.duplicateOwnerCount === 'number' ? { duplicateOwnerCount: resp.duplicateOwnerCount } : {}),
        message: String(resp.message || '').trim(),
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script endpoint.',
      });
    }
  });

  app.post('/api/owner/sheets-auth/setup-password', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const username = String(req.body?.username || '').trim();
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');
    const confirmAuthorized = req.body?.confirmAuthorized === true;
    res.setHeader('Cache-Control', 'no-store');

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    if (!confirmAuthorized) {
      res.status(400).json({
        ok: false,
        error: 'Explicit Owner authorization is required before saving the new password.',
      });
      return;
    }
    if (!username) {
      res.status(400).json({
        ok: false,
        error: 'Existing Owner Username (or 10-digit Phone) from the Google Sheet USERS tab is required.',
      });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({
        ok: false,
        error: 'New password must be at least 8 characters long.',
      });
      return;
    }
    if (confirmPassword !== newPassword) {
      res.status(400).json({
        ok: false,
        error: 'New password and confirmation password do not match.',
      });
      return;
    }

    try {
      type SetupPasswordResp = AppsScriptJsonResponse & {
        verified?: boolean;
        passwordSet?: boolean;
        saltPopulated?: boolean;
        hashPopulated?: boolean;
        username?: string;
        role?: string;
        message?: string;
      };
      const resp = await callAppsScript<SetupPasswordResp>(
        check.url,
        {
          action: 'setupMissingOwnerPassword',
          username,
          newPassword,
          confirmAuthorized: true,
        },
        20000
      );
      const errText = String(resp.error || '').trim();
      if (/invalid api action/i.test(errText)) {
        res.status(409).json({
          ok: false,
          outdatedAppsScript: true,
          error:
            'Your deployed Apps Script does not include the one-time Owner password setup helper yet. Click "Download Apps Script v4.2", paste into Extensions → Apps Script, and deploy a New version.',
        });
        return;
      }
      if (!(resp.ok === true || resp.success === true) || resp.verified !== true) {
        const isLockedOrRole = /locked|already populated|not an owner|inactive|multiple matching|not found/i.test(
          errText
        );
        res.status(isLockedOrRole ? 409 : 400).json({
          ok: false,
          verified: false,
          saltPopulated: Boolean(resp.saltPopulated),
          hashPopulated: Boolean(resp.hashPopulated),
          error: errText || 'One-time Owner password setup did not pass read-back verification.',
        });
        return;
      }

      res.json({
        ok: true,
        verified: true,
        passwordSet: true,
        saltPopulated: Boolean(resp.saltPopulated),
        hashPopulated: Boolean(resp.hashPopulated),
        username: String(resp.username || username).trim().toLowerCase(),
        role: 'OWNER',
        message:
          String(resp.message || '').trim() ||
          'Owner Salt and Password_Hash initialized and verified. Only those two cells were updated.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script endpoint.',
      });
    }
  });

  app.post('/api/owner/sheets-auth/reset-password', requireAuth(['OWNER', 'ADMIN']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const username = cleanAuthInput(req.body?.username);
    const currentPortalPassword = String(req.body?.currentPortalPassword ?? '');
    const newPassword = String(req.body?.newPassword ?? '');
    const confirmPassword = String(req.body?.confirmPassword ?? '');
    const confirmAuthorized = req.body?.confirmAuthorized === true;
    const confirmResetPhrase = String(req.body?.confirmResetPhrase ?? '').trim();
    res.setHeader('Cache-Control', 'no-store');

    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    if (!confirmAuthorized || confirmResetPhrase !== 'RESET OWNER PASSWORD') {
      res.status(400).json({
        ok: false,
        error: 'Explicit confirmation is required: check the authorization box and type RESET OWNER PASSWORD.',
      });
      return;
    }
    if (!username) {
      res.status(400).json({
        ok: false,
        error: 'Existing Owner Username (or 10-digit Phone) from the Google Sheet USERS tab is required.',
      });
      return;
    }
    if (!currentPortalPassword) {
      res.status(400).json({
        ok: false,
        error: 'Enter your current KMS app Owner/Admin password to authorize this reset.',
      });
      return;
    }
    if (newPassword.length < 8) {
      res.status(400).json({
        ok: false,
        error: 'New password must be at least 8 characters long.',
      });
      return;
    }
    if (confirmPassword !== newPassword) {
      res.status(400).json({
        ok: false,
        error: 'New password and confirmation password do not match.',
      });
      return;
    }

    // Re-authenticate the signed-in app Owner/Admin before permitting credential reset
    const envPasscode = process.env.OWNER_PASSCODE?.trim() || '';
    const portalUser = store.USERS.find(
      (u) =>
        u.Active &&
        (u.Role === 'OWNER' || u.Role === 'ADMIN') &&
        (u.User_ID === req.user?.userId ||
          cleanAuthInput(u.Username).toLowerCase() === String(req.user?.username || '').toLowerCase())
    );
    const localPasswordOk = Boolean(
      portalUser && verifyPassword(currentPortalPassword, portalUser.Salt, portalUser.Password_Hash)
    );
    const envPasswordOk = Boolean(
      req.user?.role === 'OWNER' && envPasscode && timingSafeSecretMatch(currentPortalPassword, envPasscode)
    );
    if (!localPasswordOk && !envPasswordOk) {
      logServerAuthDiagnostic('warn', {
        endpoint: '/api/owner/sheets-auth/reset-password',
        outcome: 'REJECTED',
        reasonCode: 'REAUTH_FAILED',
        credentialSource: 'LOCAL_STORE',
        expectedRole: req.user?.role || 'OWNER',
        identifierKind: 'username',
      });
      res.status(403).json({
        ok: false,
        error: 'Current app Owner/Admin password verification failed. Password was not changed.',
      });
      return;
    }

    const resetSecret = String(process.env.APPS_SCRIPT_OWNER_RESET_SECRET || '').trim();
    const activeOwnerSheetToken = getCachedAppsScriptToken(check.url.toString(), 'OWNER');
    if (!resetSecret && !activeOwnerSheetToken) {
      res.status(409).json({
        ok: false,
        resetSecretRequired: true,
        errorCode: 'RESET_SECRET_NOT_CONFIGURED',
        error:
          'Remote Owner Password Reset is locked until APPS_SCRIPT_OWNER_RESET_SECRET (server) and OWNER_RESET_SECRET (Apps Script Project Settings -> Script Properties) are configured with the same secret. Alternatively, open Google Sheets -> Extensions -> Apps Script and run resetOwnerPasswordFromEditor() directly.',
      });
      return;
    }

    try {
      type ResetPasswordResp = AppsScriptJsonResponse & {
        verified?: boolean;
        passwordReset?: boolean;
        oldSessionsInvalidated?: boolean;
        requiresRelogin?: boolean;
        saltPopulated?: boolean;
        hashPopulated?: boolean;
        username?: string;
        role?: string;
        message?: string;
      };
      const payload: Record<string, unknown> = {
        action: 'resetOwnerPassword',
        username,
        newPassword,
        confirmAuthorized: true,
      };
      if (activeOwnerSheetToken) payload.token = activeOwnerSheetToken;
      if (resetSecret) payload.resetSecret = resetSecret;

      const resp = await callAppsScript<ResetPasswordResp>(check.url, payload, 25000);
      const errText = String(resp.error || '').trim();
      if (/invalid (api )?action|unknown action/i.test(errText)) {
        res.status(409).json({
          ok: false,
          outdatedAppsScript: true,
          error:
            'Your deployed Apps Script does not include resetOwnerPassword yet. Click "Download Apps Script v4.2", paste it in Extensions -> Apps Script, Save, then Deploy -> Manage deployments -> Edit -> Version: New version -> Deploy.',
        });
        return;
      }
      if (!(resp.ok === true || resp.success === true) || resp.verified !== true) {
        const statusCode =
          resp.errorCode === 'RESET_SECRET_NOT_CONFIGURED' ||
          /locked|not an owner|inactive|multiple matching|not found/i.test(errText)
            ? 409
            : resp.errorCode === 'RESET_AUTH_INVALID'
              ? 403
              : 400;
        res.status(statusCode).json({
          ok: false,
          verified: false,
          errorCode: resp.errorCode,
          ...(resp.errorCode === 'RESET_SECRET_NOT_CONFIGURED' ? { resetSecretRequired: true } : {}),
          error: errText || 'Owner password reset failed read-back verification.',
        });
        return;
      }

      // Immediately invalidate ALL Google Sheets OWNER sessions (in-memory & persisted)
      const normalizedUrlKey = getNormalizedAppsScriptKey(check.url.toString());
      explicitOwnerSheetLogoutUrls.add(normalizedUrlKey);
      cachedSheetOwnerTokens.clear();
      expiredSheetOwnerMeta.clear();
      clearPersistedAppsScriptTokens({
        storePath: STORE_PATH,
        loadLatestStore: loadStore,
        role: 'OWNER',
      });
      invalidateOwnerProductsSyncCache();

      logServerAuthDiagnostic('info', {
        endpoint: '/api/owner/sheets-auth/reset-password',
        outcome: 'SUCCESS',
        reasonCode: 'OWNER_PASSWORD_RESET',
        credentialSource: 'GOOGLE_SHEETS_USERS',
        expectedRole: 'OWNER',
        identifierKind: isAuthPhoneInput(username) ? 'phone' : 'username',
        sheetReachable: true,
      });

      res.json({
        ok: true,
        verified: true,
        passwordReset: true,
        oldSessionsInvalidated: true,
        requiresRelogin: true,
        saltPopulated: Boolean(resp.saltPopulated),
        hashPopulated: Boolean(resp.hashPopulated),
        username: String(resp.username || username).trim().toLowerCase(),
        role: 'OWNER',
        message:
          String(resp.message || '').trim() ||
          'Owner password reset and read-back verified. All old Google Sheets Owner sessions have been invalidated. Please sign in again with your new password.',
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script endpoint.',
      });
    }
  });


  // Zoho Books integration removed — KMS Auto Traders operates independently.


  async function runAppsScriptDiagnostics(rawRequestedUrl: string) {
    const initialStore = loadStore();
    const persistedUrl = String(initialStore.SETTINGS.appsScriptUrl || '').trim();
    const candidateRaw = String(rawRequestedUrl || '').trim() || persistedUrl;
    const check = validateAppsScriptUrl(candidateRaw);
    if (!check.ok) {
      return {
        httpStatus: 400,
        body: {
          ok: false,
          apiStatus: 'INVALID_DEPLOYMENT_URL',
          diagnosisCode: 'INVALID_DEPLOYMENT_URL' as AppsScriptFailureCategory,
          deploymentVersion: '',
          testedUrl: candidateRaw,
          savedAppsScriptUrl: persistedUrl,
          urlMatchesSaved: false,
          handlers: { doGetJson: false, doPostJson: false },
          error: check.error,
          remediationSteps: [
            'Paste a valid Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec).',
          ],
        },
      };
    }

    const testedUrl = check.url.toString();
    const urlMatchesSaved = Boolean(persistedUrl && persistedUrl === testedUrl);

    let doGetJson = false;
    let doPostJson = false;
    let deploymentVersion = '';
    let healthMessage = '';
    let spreadsheetConnected: boolean | undefined;
    let spreadsheetIdMasked: string | undefined;
    let usersSheet: Record<string, unknown> | undefined;
    let totalProducts: number | undefined;
    let authSupported = false;
    let ownerConfigured = false;
    let getFailure: AppsScriptDiagnosticError | null = null;
    let postFailure: AppsScriptDiagnosticError | null = null;

    // 1. Unauthenticated GET probe (?page=api&action=diagnostics, fallback to health)
    try {
      let diagResp = await callAppsScriptGet<{
        apiStatus?: string;
        version?: string;
        message?: string;
        handlers?: { doGet?: boolean; doPost?: boolean };
        spreadsheetConnected?: boolean;
        spreadsheetIdMasked?: string;
        usersSheet?: Record<string, unknown>;
        activeProductsCount?: number;
      }>(check.url, 'diagnostics', {}, 15000);

      if (!(diagResp.ok === true || diagResp.success === true)) {
        diagResp = await callAppsScriptGet<{
          apiStatus?: string;
          version?: string;
          message?: string;
        }>(check.url, 'health', {}, 15000);
      }

      if (diagResp.ok === true || diagResp.success === true) {
        doGetJson = true;
        deploymentVersion = String(diagResp.version || '');
        healthMessage = String(diagResp.message || 'KMS Google Sheets API Connected');
        if (typeof diagResp.spreadsheetConnected === 'boolean') {
          spreadsheetConnected = diagResp.spreadsheetConnected;
        }
        if (typeof diagResp.spreadsheetIdMasked === 'string' && diagResp.spreadsheetIdMasked) {
          spreadsheetIdMasked = diagResp.spreadsheetIdMasked;
        }
        if (diagResp.usersSheet && typeof diagResp.usersSheet === 'object') {
          usersSheet = diagResp.usersSheet;
        }
        if (typeof diagResp.activeProductsCount === 'number') {
          totalProducts = diagResp.activeProductsCount;
        }
      }
    } catch (err) {
      getFailure =
        err instanceof AppsScriptDiagnosticError
          ? err
          : new AppsScriptDiagnosticError(err instanceof Error ? err.message : 'GET probe failed.', {
              category: 'UNKNOWN_ERROR',
              retryable: false,
              remediationSteps: ['Verify the deployment URL and Code.gs handlers.'],
            });
    }

    // 2. Read-only POST probe
    try {
      const postResp = await callAppsScript<{
        version?: string;
        message?: string;
        ownerConfigured?: boolean;
      }>(check.url, { action: 'health' }, 15000);
      if (postResp.ok === true || postResp.success === true) {
        // Distinguish real KMS JSON handler vs minimal stub echoing "received"
        const rawRec = postResp as Record<string, unknown>;
        const isMinimalStub = Array.isArray(rawRec.received) && !postResp.version;
        if (!isMinimalStub) {
          doPostJson = true;
          if (!deploymentVersion && postResp.version) deploymentVersion = String(postResp.version);
          if (typeof postResp.ownerConfigured === 'boolean') ownerConfigured = postResp.ownerConfigured;
        } else {
          postFailure = new AppsScriptDiagnosticError(
            'Apps Script doPost is returning a stub response instead of KMS Code.gs handlers.',
            {
              category: 'HTML_RESPONSE',
              retryable: false,
              remediationSteps: [
                'Copy complete Code.gs from Setup Code, paste in Extensions > Apps Script, Save, and deploy a New version.',
              ],
            }
          );
        }
      }
    } catch (err) {
      postFailure =
        err instanceof AppsScriptDiagnosticError
          ? err
          : new AppsScriptDiagnosticError(err instanceof Error ? err.message : 'POST probe failed.', {
              category: 'UNKNOWN_ERROR',
              retryable: false,
              remediationSteps: ['Verify doPost(e) is present in the deployed Code.gs version.'],
            });
    }

    // 3. Public catalog count probe (only if GET succeeded and totalProducts not already returned)
    if (doGetJson && totalProducts === undefined) {
      try {
        const prodResp = await callAppsScriptGet<{ total?: number; products?: unknown[] }>(
          check.url,
          'products',
          { limit: '1' },
          15000
        );
        if (prodResp.ok === true || prodResp.success === true) {
          totalProducts =
            typeof prodResp.total === 'number'
              ? prodResp.total
              : Array.isArray(prodResp.products)
                ? prodResp.products.length
                : undefined;
        }
      } catch {
        // Non-fatal here
      }
    }

    // 4. Auth status probe
    if (doGetJson || doPostJson) {
      try {
        let authResp = await callAppsScriptGet<{ ownerConfigured?: boolean; ownerExists?: boolean }>(
          check.url,
          'authStatus',
          {},
          15000
        );
        if (!(authResp.ok === true || authResp.success === true)) {
          authResp = await callAppsScript<{ ownerConfigured?: boolean; ownerExists?: boolean }>(
            check.url,
            { action: 'authStatus' },
            15000
          );
        }
        if (authResp.ok === true || authResp.success === true) {
          authSupported = true;
          ownerConfigured = Boolean(authResp.ownerConfigured ?? authResp.ownerExists);
        }
      } catch {
        // Captured via authSupported=false
      }
    }

    if (!doGetJson) {
      const cat = getFailure?.category || 'UNKNOWN_ERROR';
      const errMsg = getFailure?.message || 'Google Apps Script GET health check did not return JSON.';
      return {
        httpStatus: 502,
        body: {
          ok: false,
          apiStatus: cat,
          diagnosisCode: cat,
          deploymentVersion,
          testedUrl,
          savedAppsScriptUrl: persistedUrl,
          urlMatchesSaved,
          handlers: { doGetJson: false, doPostJson },
          spreadsheetConnected,
          authSupported,
          ownerConfigured,
          totalProducts,
          error: errMsg,
          remediationSteps: getFailure?.remediationSteps || [
            'Copy Code.gs, paste into Extensions > Apps Script, Save, and deploy a New version.',
          ],
        },
      };
    }

    const isLegacyV40 = Boolean(deploymentVersion && deploymentVersion !== '4.2' && (!doPostJson || deploymentVersion === '4.0'));
    const apiStatus = isLegacyV40 ? 'LEGACY_V4_0' : 'CONNECTED';
    const summary = isLegacyV40
      ? `Connected in legacy mode to Code.gs v${deploymentVersion}. Deploy Code.gs v4.2 as a New version to enable full USERS auth normalization (phone, whitespace, STAFF role) and diagnostics.`
      : `${healthMessage || 'KMS Google Sheets API Connected'}${deploymentVersion ? ` (v${deploymentVersion})` : ''}`;

    return {
      httpStatus: 200,
      body: {
        ok: true,
        apiStatus,
        diagnosisCode: 'OK',
        deploymentVersion,
        testedUrl,
        savedAppsScriptUrl: persistedUrl,
        urlMatchesSaved,
        handlers: { doGetJson: true, doPostJson },
        spreadsheetConnected,
        ...(spreadsheetIdMasked ? { spreadsheetIdMasked } : {}),
        ...(usersSheet ? { usersSheet } : {}),
        authSupported,
        ownerConfigured,
        totalProducts,
        summary,
        remediationSteps: isLegacyV40
          ? [
              'Copy updated Code.gs (v4.2) from Owner Portal -> Setup Code.',
              'Paste into Extensions > Apps Script -> Save -> Deploy > Manage deployments > Edit -> Version: New version -> Deploy.',
            ]
          : [],
      },
    };
  }

  app.get('/api/owner/sheets-diagnostics', requireAuth(['OWNER']), async (req, res) => {
    const requestedUrl = String(req.query.url || req.query.appsScriptUrl || '').trim();
    const diag = await runAppsScriptDiagnostics(requestedUrl);
    res.status(diag.httpStatus).json(diag.body);
  });

  app.post('/api/owner/sheets-diagnostics', requireAuth(['OWNER']), async (req, res) => {
    const requestedUrl =
      typeof req.body?.appsScriptUrl === 'string'
        ? req.body.appsScriptUrl.trim()
        : typeof req.body?.url === 'string'
          ? req.body.url.trim()
          : '';
    const diag = await runAppsScriptDiagnostics(requestedUrl);
    res.status(diag.httpStatus).json(diag.body);
  });

  app.post('/api/owner/test-sheets', requireAuth(['OWNER']), async (req, res) => {
    const initialStore = loadStore();
    const persistedUrl = String(initialStore.SETTINGS.appsScriptUrl || '').trim();
    const requestedUrl =
      typeof req.body?.appsScriptUrl === 'string' ? req.body.appsScriptUrl.trim() : '';
    const rawUrl = requestedUrl || persistedUrl;
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({
        ok: false,
        diagnosisCode: 'INVALID_DEPLOYMENT_URL',
        category: 'INVALID_DEPLOYMENT_URL',
        error: check.error,
      });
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
          }>(check.url, 'products', { limit: '1' });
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
          apiStatus: 'ONLINE',
          diagnosisCode: 'OK',
          message: healthData.message || 'KMS Google Sheets API Connected',
          version: healthData.version || '',
          deploymentVersion: healthData.version || '',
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
          urlMatchesSaved: Boolean(activeSavedUrl && activeSavedUrl === testedUrl),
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
            apiStatus: 'ONLINE',
            diagnosisCode: 'OK',
            version: statusData.version || '',
            deploymentVersion: statusData.version || '',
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
            urlMatchesSaved: Boolean(activeSavedUrl && activeSavedUrl === testedUrl),
          });
          return;
        }
      }

      res.status(502).json({
        ok: false,
        diagnosisCode: 'UNKNOWN_ERROR',
        category: 'UNKNOWN_ERROR',
        error: healthData.error || 'Apps Script health check failed.',
      });
    } catch (err) {
      if (err instanceof AppsScriptDiagnosticError) {
        res.status(502).json({
          ok: false,
          diagnosisCode: err.category,
          category: err.category,
          httpStatus: err.httpStatus,
          remediationSteps: err.remediationSteps,
          error: err.message,
        });
        return;
      }
      res.status(502).json({
        ok: false,
        diagnosisCode: 'UNKNOWN_ERROR',
        category: 'UNKNOWN_ERROR',
        error: err instanceof Error ? err.message : 'Unable to reach Google Apps Script Web App.',
      });
    }
  });

  app.post('/api/owner/pull-sheets', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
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
      const sheetUser = String(req.body?.sheetUsername || req.body?.username || '').trim();
      const sheetPass = String(req.body?.sheetPassword || req.body?.password || '');

      let ownerSession = resolveActiveOwnerSheetSession({
        store: initialStore,
        rawUrl: pulledUrl,
        req,
        sheetUsername: sheetUser || undefined,
      });
      let ownerToken = ownerSession.active ? ownerSession.token : '';

      if (sheetUser && sheetPass) {
        type PullLoginResp = AppsScriptJsonResponse & {
          token?: string;
          sessionToken?: string;
          accessToken?: string;
          user?: { username?: string; role?: string };
        };
        let loginResp = await callAppsScript<PullLoginResp>(
          check.url,
          {
            action: 'login',
            username: sheetUser,
            password: sheetPass,
            expectedRole: 'OWNER',
            skipProducts: true,
          },
          30000
        );
        let tok = String(loginResp.token || loginResp.sessionToken || loginResp.accessToken || '').trim();
        if ((!(loginResp.ok || loginResp.success) || !tok) && sheetUser !== sheetUser.toLowerCase()) {
          const lowerAttempt = await callAppsScript<PullLoginResp>(
            check.url,
            {
              action: 'login',
              username: sheetUser.toLowerCase(),
              password: sheetPass,
              expectedRole: 'OWNER',
              skipProducts: true,
            },
            30000
          );
          const lowerToken = String(lowerAttempt.token || lowerAttempt.sessionToken || lowerAttempt.accessToken || '').trim();
          if ((lowerAttempt.ok || lowerAttempt.success) && lowerToken) {
            loginResp = lowerAttempt;
            tok = lowerToken;
          }
        }
        if (!(loginResp.ok || loginResp.success) || !tok) {
          res.status(428).json({
            ok: false,
            sheetsAuthRequired: true,
            sheetsAuthExpired: ownerSession.expired,
            sheetsAuthStatus: ownerSession.status,
            username: ownerSession.username,
            appsScriptUrl: pulledUrl,
            error: loginResp.error || 'Google Sheet Owner authentication failed.',
          });
          return;
        }
        const resolvedRole = String(
          loginResp.user?.role || extractAppsScriptTokenRole(tok) || ''
        )
          .trim()
          .toUpperCase();
        if (resolvedRole && resolvedRole !== 'OWNER') {
          res.status(403).json({
            ok: false,
            sheetsAuthRequired: true,
            sheetsCredentialError: true,
            error: `Access denied: account role is ${resolvedRole}. Only active OWNER accounts in the USERS sheet can pull private product prices.`,
          });
          return;
        }
        const verifiedSheetUser = String(loginResp.user?.username || sheetUser).trim().toLowerCase();
        cacheAppsScriptToken(pulledUrl, verifiedSheetUser, 'OWNER', tok, {
          portalUsername: req.user?.username,
          portalUserId: req.user?.userId,
        });
        ownerSession = resolveActiveOwnerSheetSession({
          store: loadStore(),
          rawUrl: pulledUrl,
          req,
        });
        ownerToken = ownerSession.token;
      } else if (!ownerToken) {
        const autoTok = await tryEnvAppsScriptOwnerAutoAuth(check.url);
        if (autoTok) {
          ownerSession = resolveActiveOwnerSheetSession({
            store: loadStore(),
            rawUrl: pulledUrl,
            req,
          });
          ownerToken = ownerSession.active ? ownerSession.token : '';
        }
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
          if (
            authResp.error &&
            /unauthorized|expired|session|invalid.*token|authentication required|access denied|inactive/i.test(
              authResp.error
            )
          ) {
            markOwnerSheetSessionExpired(pulledUrl, ownerSession.username, ownerSession.expiresAt);
          }
        }
      } else {
        authErrReason = ownerSession.expired
          ? 'Google Sheets Owner session has expired. Please authenticate again.'
          : 'Google Sheets Owner authentication is not active in this server session.';
      }

      if (!rawProducts) {
        const latestSession = resolveActiveOwnerSheetSession({
          store: loadStore(),
          rawUrl: pulledUrl,
          req,
        });
        res.setHeader('Cache-Control', 'no-store');
        res.status(428).json({
          ok: false,
          sheetsAuthRequired: true,
          sheetsAuthExpired: latestSession.expired,
          sheetsAuthStatus: latestSession.status,
          username: latestSession.username,
          appsScriptUrl: latestSession.appsScriptUrl || pulledUrl,
          error:
            `${authErrReason} Authenticate with your Google Sheet Owner credentials before pulling products so Purchase_Price and Mechanic_Price are preserved.`,
        });
        return;
      }

      const store = loadStore();
      if (rawProducts.length === 0 && store.PRODUCTS.length > 0) {
        res.status(400).json({
          ok: false,
          code: 'EMPTY_SHEET_ABORTED',
          error: 'Google Sheets returned 0 products. Pull aborted to protect existing PostgreSQL ERP catalog.',
        });
        return;
      }

      const overwriteStock = req.body?.overwriteStock === true || req.query.overwriteStock === '1';
      const existingLookup = buildExistingProductLookupMaps(store.PRODUCTS);

      let imported = 0;
      let updated = 0;
      let skipped = 0;
      const seenBatchPids = new Set<string>();
      const seenBatchSkus = new Set<string>();

      const blockedDeletedIds = new Set(
        (store.RECYCLE_BIN || []).filter((r) => r.entityType === 'PRODUCT').map((r) => r.id)
      );
      for (let i = 0; i < rawProducts.length; i++) {
        const normalized = normalizeSheetProductRow(rawProducts[i], i, existingLookup);
        if (!normalized) {
          skipped++;
          continue;
        }
        const pidKey = normalized.Product_ID.trim();
        if (blockedDeletedIds.has(pidKey)) {
          skipped++;
          continue;
        }
        const skuKey = normalized.SKU.trim().toUpperCase();
        const hasExplicitPid = Boolean(String(rawProducts[i]?.Product_ID || rawProducts[i]?.productId || '').trim());

        let idx = store.PRODUCTS.findIndex((p) => p.Product_ID.trim() === pidKey);
        if (idx === -1 && !hasExplicitPid && skuKey && existingLookup.skuCounts.get(skuKey) === 1) {
          idx = store.PRODUCTS.findIndex((p) => p.SKU.trim().toUpperCase() === skuKey);
        }

        const isBatchDuplicate =
          seenBatchPids.has(pidKey) || (!hasExplicitPid && Boolean(skuKey) && seenBatchSkus.has(skuKey));

        if (idx >= 0) {
          const prev = store.PRODUCTS[idx];
          const mergedProd: ProductRecord = {
            ...normalized,
            Product_ID: prev.Product_ID,
            Current_Stock: overwriteStock
              ? normalized.Current_Stock
              : Number.isFinite(prev.Current_Stock)
                ? prev.Current_Stock
                : normalized.Current_Stock,
            ...(prev.Is_Deleted ? { Is_Deleted: prev.Is_Deleted, Deleted_At: prev.Deleted_At } : {}),
          };
          store.PRODUCTS[idx] = mergedProd;
          if (!isBatchDuplicate) updated++;
        } else {
          store.PRODUCTS.push(normalized);
          imported++;
          if (skuKey) {
            const nextCount = (existingLookup.skuCounts.get(skuKey) || 0) + 1;
            existingLookup.skuCounts.set(skuKey, nextCount);
            if (nextCount === 1) {
              existingLookup.bySkuUnique.set(skuKey, normalized);
            } else {
              existingLookup.bySkuUnique.delete(skuKey);
            }
          }
        }
        seenBatchPids.add(pidKey);
        if (skuKey) seenBatchSkus.add(skuKey);
        existingLookup.byId.set(pidKey, normalized);
        if (skuKey && existingLookup.skuCounts.get(skuKey) === 1) {
          existingLookup.bySkuUnique.set(skuKey, normalized);
        }
      }

      saveStore(store);
      void syncProductsToPostgres(store.PRODUCTS, store.PRICING_VERSION, store.LAST_PRICE_UPDATED_AT);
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

      logErpAuditEvent({
        eventType: 'SHEETS_MANUAL_PULL',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        extra: { total: rawProducts.length, imported, updated, skipped, overwriteStock },
      });

      res.json({
        ok: true,
        total: rawProducts.length,
        imported,
        updated,
        skipped,
        appsScriptUrl: pulledUrl,
        savedAppsScriptUrl: activeSavedUrl,
        username: ownerSession.username,
        status: ownerSession.status,
      });
    } catch (err) {
      res.status(502).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to pull products from Google Apps Script.',
      });
    }
  });

  // Explicit Owner-controlled Google Sheets Import (Preview / Dry-Run or Commit; never wipes PG records)
  app.post('/api/owner/sheets/import-products', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const dryRun = Boolean(req.body?.dryRun);
    const overwriteStock = Boolean(req.body?.overwriteStock);
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const ownerSession = resolveActiveOwnerSheetSession({ store, rawUrl: check.url.toString(), req });
    if (!ownerSession.active || !ownerSession.token) {
      res.status(428).json({ ok: false, sheetsAuthRequired: true, error: 'Authenticate with Google Sheet Owner first.' });
      return;
    }
    try {
      const sheetResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        { action: 'getOwnerProducts', token: ownerSession.token },
        25000
      );
      if (!(sheetResp.ok || sheetResp.success) || !Array.isArray(sheetResp.products) || sheetResp.products.length === 0) {
        res.status(400).json({
          ok: false,
          code: 'EMPTY_SHEET_ABORTED',
          error: sheetResp.error || 'Google Sheets returned no products; PostgreSQL database untouched.',
        });
        return;
      }
      const existingMaps = buildExistingProductLookupMaps(store.PRODUCTS);
      const normalized = deduplicateNormalizedProducts(
        sheetResp.products
          .map((row, idx) => normalizeSheetProductRow(row, idx, existingMaps))
          .filter((p): p is ProductRecord => p !== null)
      );
      const blockedDeletedIds = new Set(
        (store.RECYCLE_BIN || []).filter((r) => r.entityType === 'PRODUCT').map((r) => r.id)
      );
      const { merged, added, updated } = mergeNonDestructiveSheetProducts(store.PRODUCTS, normalized, {
        overwriteStock,
        blockedDeletedIds,
      });
      if (!dryRun) {
        store.PRODUCTS = merged;
        saveStore(store);
        await syncProductsToPostgres(merged, store.PRICING_VERSION, store.LAST_PRICE_UPDATED_AT);
        invalidateOwnerProductsSyncCache(check.url.toString());
        logErpAuditEvent({
          eventType: 'SHEETS_CONTROLLED_IMPORT',
          user: req.user,
          ip: String(req.ip || ''),
          endpoint: req.path,
          extra: { added, updated, totalAfter: merged.length, overwriteStock },
        });
      }
      res.json({
        ok: true,
        dryRun,
        overwriteStock,
        sheetRows: sheetResp.products.length,
        added,
        updated,
        totalCatalogAfter: merged.length,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Google Sheets import failed.' });
    }
  });

  // Explicit Owner-controlled Google Sheets Export (One-way PG -> Sheet push, never modifies PG)
  app.post('/api/owner/sheets/export-products', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const rawUrl = String(req.body?.appsScriptUrl || store.SETTINGS.appsScriptUrl || '').trim();
    const check = validateAppsScriptUrl(rawUrl);
    if (!check.ok) {
      res.status(400).json({ ok: false, error: check.error });
      return;
    }
    const ownerSession = resolveActiveOwnerSheetSession({ store, rawUrl: check.url.toString(), req });
    if (!ownerSession.active || !ownerSession.token) {
      res.status(428).json({ ok: false, sheetsAuthRequired: true, error: 'Authenticate with Google Sheet Owner first.' });
      return;
    }
    const activeProducts = store.PRODUCTS.filter((p) => !p.Is_Deleted && p.Status === 'ACTIVE');
    const items = activeProducts.slice(0, 200).map((p) => ({
      productId: p.Product_ID,
      sku: p.SKU,
      retailPrice: p.Retail_Price,
      mechanicPrice: p.Mechanic_Price,
    }));
    try {
      const resp = await callAppsScript<{ updated?: number; failed?: number }>(
        check.url,
        {
          action: 'updatePricesBatch',
          token: ownerSession.token,
          enforceMrp: true,
          createDriveBackup: false,
          items,
        },
        35000
      );
      logErpAuditEvent({
        eventType: 'SHEETS_CONTROLLED_EXPORT',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        extra: { exportedCount: items.length, updated: resp.updated || 0, failed: resp.failed || 0 },
      });
      res.json({
        ok: Boolean(resp.ok || resp.success),
        exportedCount: items.length,
        updated: Number(resp.updated || 0),
        failed: Number(resp.failed || 0),
        error: resp.error,
      });
    } catch (err) {
      res.status(502).json({ ok: false, error: err instanceof Error ? err.message : 'Google Sheets export failed.' });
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

        if (!(syncData.ok || syncData.success) || syncData.verified === false) {
          failSync(502, syncData.error || 'Google Sheets sync failed or could not be verified.');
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
        const finalizedSalesToSync = store.SALES.filter(isFinalizedSale);
        const finalizedSaleIdSet = new Set(finalizedSalesToSync.map((s) => s.Sale_ID));
        const finalizedSaleItemsToSync = store.SALE_ITEMS.filter((it) => finalizedSaleIdSet.has(it.Sale_ID));
        emit({
          type: 'progress',
          step: 'sheets',
          percent: 93,
          current: totalImages,
          total: totalImages,
          message: `Syncing SALES ledger (${finalizedSalesToSync.length} invoices) to Google Sheet...`,
        });

        try {
          const salesSyncData = await callAppsScript<{ syncedSales?: number }>(parsedUrl, {
            action: 'syncSalesBatch',
            token: sheetToken,
            sales: finalizedSalesToSync,
            saleItems: finalizedSaleItemsToSync,
          });
          if ((salesSyncData.ok || salesSyncData.success) && salesSyncData.verified !== false) {
            syncedSales = Number(salesSyncData.syncedSales || 0);
          } else if (finalizedSalesToSync.length > 0) {
            batchErrors.push(
              salesSyncData.error || 'SALES ledger sync to Google Sheets could not be verified.'
            );
          }
        } catch (err) {
          if (finalizedSalesToSync.length > 0) {
            batchErrors.push(
              err instanceof Error
                ? `SALES ledger sync failed: ${err.message}`
                : 'SALES ledger sync failed.'
            );
          }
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

    const sheetsRes = await fetchSheetsProductsReadOnlyForAudit(store);

    const kmsBySku = new Map<string, AuditProductSnapshot>();
    for (const item of kmsSnapshots) {
      if (item.sku) kmsBySku.set(item.sku, item);
    }
    const sheetsBySku = new Map<string, AuditProductSnapshot>();
    for (const item of sheetsRes.items) {
      if (item.sku) sheetsBySku.set(item.sku, item);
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

    const rows = orderedKeys.map((skuKey) => {
      const kms = kmsBySku.get(skuKey) || null;
      const googleSheets = sheetsBySku.get(skuKey) || null;

      const availableSnapshots = [kms, googleSheets].filter(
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

      const missingIn: Array<'KMS Local' | 'Google Sheets'> = [];
      if (!kms) {
        missingIn.push('KMS Local');
        missingInKmsCount++;
      }
      if (sheetsRes.reachable && !googleSheets) {
        missingIn.push('Google Sheets');
        missingInSheetsCount++;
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

      const displaySnap = kms || googleSheets;
      return {
        sku: skuKey,
        productId: kms?.productId || googleSheets?.productId || skuKey,
        productName: displaySnap?.productName || skuKey,
        auditStatus,
        missingIn,
        mismatchFields,
        kms,
        googleSheets,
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
      },
      summary: {
        totalUniqueProducts: rows.length,
        matchedCount,
        mismatchCount,
        missingInKmsCount,
        missingInSheetsCount,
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
          { header: 'KMS Product Name', key: 'kmsName', width: 26 },
          { header: 'Sheet Product Name', key: 'sheetName', width: 26 },
          { header: 'KMS Category', key: 'kmsCategory', width: 18 },
          { header: 'Sheet Category', key: 'sheetCategory', width: 18 },
          { header: 'KMS Brand', key: 'kmsBrand', width: 16 },
          { header: 'Sheet Brand', key: 'sheetBrand', width: 16 },
          { header: 'KMS MRP', key: 'kmsMrp', width: 12 },
          { header: 'Sheet MRP', key: 'sheetMrp', width: 12 },
          { header: 'KMS Retail Price', key: 'kmsRetail', width: 15 },
          { header: 'Sheet Retail Price', key: 'sheetRetail', width: 15 },
          { header: 'KMS Mechanic Price', key: 'kmsMech', width: 16 },
          { header: 'Sheet Mechanic Price', key: 'sheetMech', width: 16 },
          { header: 'KMS Purchase Cost', key: 'kmsPurchase', width: 16 },
          { header: 'Sheet Purchase Cost', key: 'sheetPurchase', width: 16 },
          { header: 'KMS Stock Quantity', key: 'kmsStock', width: 16 },
          { header: 'Sheet Stock Quantity', key: 'sheetStock', width: 16 },
          { header: 'KMS Minimum Stock', key: 'kmsMin', width: 16 },
          { header: 'Sheet Minimum Stock', key: 'sheetMin', width: 16 },
          { header: 'KMS Product Status', key: 'kmsStatus', width: 16 },
          { header: 'Sheet Product Status', key: 'sheetStatus', width: 16 },
          { header: 'KMS Product Image', key: 'kmsImage', width: 28 },
          { header: 'Sheet Product Image', key: 'sheetImage', width: 28 },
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
            kmsName: r.kms?.productName || '—',
            sheetName: r.googleSheets?.productName || '—',
            kmsCategory: r.kms?.category || '—',
            sheetCategory: r.googleSheets?.category || '—',
            kmsBrand: r.kms?.brand || '—',
            sheetBrand: r.googleSheets?.brand || '—',
            kmsMrp: r.kms?.mrp ?? '—',
            sheetMrp: r.googleSheets?.mrp ?? '—',
            kmsRetail: r.kms?.retailPrice ?? '—',
            sheetRetail: r.googleSheets?.retailPrice ?? '—',
            kmsMech: r.kms?.mechanicPrice ?? '—',
            sheetMech: r.googleSheets?.mechanicPrice ?? '—',
            kmsPurchase: r.kms?.purchaseCost ?? '—',
            sheetPurchase: r.googleSheets?.purchaseCost ?? '—',
            kmsStock: r.kms?.stockQuantity ?? '—',
            sheetStock: r.googleSheets?.stockQuantity ?? '—',
            kmsMin: r.kms?.minimumStock ?? '—',
            sheetMin: r.googleSheets?.minimumStock ?? '—',
            kmsStatus: r.kms?.status || '—',
            sheetStatus: r.googleSheets?.status || '—',
            kmsImage: r.kms?.image || '—',
            sheetImage: r.googleSheets?.image || '—',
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

  app.delete('/api/owner/products', requireAuth(['OWNER']), (req: AuthenticatedRequest, res) => {
    dataHealthTracker.unexpectedDeletionAttempts += 1;
    logErpAuditEvent({
      eventType: 'BULK_DELETE_BLOCKED',
      severity: 'CRITICAL',
      outcome: 'BLOCKED',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
    });
    res.status(403).json({
      ok: false,
      code: 'BULK_DELETE_DISABLED',
      error: 'Bulk deletion of all products is permanently disabled to protect ERP and accounting records.',
    });
  });

  app.delete('/api/owner/products/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const productId = String(req.params.id || '').trim();
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const actor = req.user?.username || 'OWNER';
    const store = loadStore();
    const idx = store.PRODUCTS.findIndex((p) => p.Product_ID === productId);
    if (idx === -1) {
      res.status(404).json({ ok: false, error: 'Product not found.' });
      return;
    }
    const [removed] = store.PRODUCTS.splice(idx, 1);
    const nowIso = new Date().toISOString();
    archiveToRecycleBin(store, {
      entityType: 'PRODUCT',
      id: removed.Product_ID,
      label: removed.Product_Name,
      sublabel: `SKU: ${removed.SKU} · ${removed.Category}`,
      deletedAt: nowIso,
      deletedBy: actor,
      deletionReason: reason,
      amount: Number(removed.Retail_Price || 0),
      hasLinkedHistory: false,
      linkedSummary: [],
      snapshot: { ...removed, Status: 'INACTIVE', Is_Deleted: true, Deleted_At: nowIso, Deleted_By: actor, Deletion_Reason: reason },
    });
    saveStore(store);
    await softDeleteEntityInPostgres('PRODUCT', removed.Product_ID, actor, reason);
    logErpAuditEvent({
      eventType: 'PRODUCT_SOFT_DELETED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: removed.Product_ID,
      previousValues: { SKU: removed.SKU, Product_Name: removed.Product_Name, Current_Stock: removed.Current_Stock },
      extra: { reason },
    });
    res.json({ ok: true, softDeleted: true, deletedProductId: removed.Product_ID });
  });

  app.get('/api/owner/purchases', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, purchases: store.PURCHASES });
  });

  app.post('/api/owner/purchases', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const pricingUpdateRaw =
        req.body?.pricingUpdate && typeof req.body.pricingUpdate === 'object'
          ? (req.body.pricingUpdate as Record<string, unknown>)
          : null;
      const shouldApplyPricing = Boolean(pricingUpdateRaw && pricingUpdateRaw.approved === true);
      const purPriceNum = Number(req.body?.purchasePrice || 0);
      const targetPid = String(req.body?.productId || '').trim();

      let previousProductPrices: {
        productId: string;
        sku: string;
        productName: string;
        brand: string;
        mrp: number;
        purchasePrice: number;
        retailPrice: number;
        mechanicPrice: number;
      } | null = null;

      let approvedRetailPrice = 0;
      let approvedMechanicPrice = 0;
      let approvedRetailMargin = 0;
      let approvedMechanicMargin = 0;
      let approvedMarginSource: MarginSource = 'GLOBAL';

      if (shouldApplyPricing && targetPid) {
        const preStore = loadStore();
        const prod = preStore.PRODUCTS.find((p) => p.Product_ID === targetPid);
        if (prod) {
          previousProductPrices = {
            productId: prod.Product_ID,
            sku: prod.SKU,
            productName: prod.Product_Name,
            brand: prod.Brand || '',
            mrp: Number(prod.MRP || 0),
            purchasePrice: Number(prod.Purchase_Price || 0),
            retailPrice: Number(prod.Retail_Price || 0),
            mechanicPrice: Number(prod.Mechanic_Price || 0),
          };
          const effectivePurchase = purPriceNum > 0 ? purPriceNum : Number(prod.Purchase_Price || 0);
          approvedRetailPrice = roundCurrency(Number(pricingUpdateRaw?.retailPrice ?? 0), 2);
          approvedMechanicPrice = roundCurrency(Number(pricingUpdateRaw?.mechanicPrice ?? 0), 2);
          approvedRetailMargin =
            Number.isFinite(Number(pricingUpdateRaw?.retailMarginPct))
              ? roundCurrency(Number(pricingUpdateRaw?.retailMarginPct), 2)
              : effectivePurchase > 0
                ? roundCurrency(((approvedRetailPrice - effectivePurchase) / effectivePurchase) * 100, 2)
                : 0;
          approvedMechanicMargin =
            Number.isFinite(Number(pricingUpdateRaw?.mechanicMarginPct))
              ? roundCurrency(Number(pricingUpdateRaw?.mechanicMarginPct), 2)
              : effectivePurchase > 0
                ? roundCurrency(((approvedMechanicPrice - effectivePurchase) / effectivePurchase) * 100, 2)
                : 0;
          const srcRaw = String(pricingUpdateRaw?.marginSource || 'GLOBAL').toUpperCase();
          approvedMarginSource =
            srcRaw === 'PRODUCT' || srcRaw === 'CATEGORY' || srcRaw === 'BRAND' ? srcRaw : 'GLOBAL';

          // Strict MRP & Purchase Floor protection BEFORE saving purchase price update
          const issues = validateProductPricing({
            productId: prod.Product_ID,
            mrp: prod.MRP,
            purchasePrice: effectivePurchase,
            retailPrice: approvedRetailPrice,
            mechanicPrice: approvedMechanicPrice,
            enforceMinimumPurchaseFloor: true,
          });
          const blocking = issues.filter((i) => i.severity === 'error');
          if (blocking.length > 0) {
            res.status(400).json({
              ok: false,
              error: `MRP protection blocked approved price update: ${blocking.map((b) => b.message).join(' ')}`,
              validationIssues: issues,
            });
            return;
          }
        }
      }

      const result = await withStoreTransaction((store) =>
        executePurchaseTransaction(store, {
          productId: targetPid,
          quantity: Number(req.body?.quantity || 0),
          purchasePrice: purPriceNum,
          gstRate: req.body?.gstRate !== undefined ? Number(req.body.gstRate) : 0,
          supplierName: String(req.body?.supplierName || 'General Supplier').trim(),
          invoiceNo: req.body?.invoiceNo ? String(req.body.invoiceNo).trim() : undefined,
          purchaseDate: req.body?.purchaseDate ? String(req.body.purchaseDate).trim() : undefined,
          brand: req.body?.brand ? String(req.body.brand).trim() : undefined,
          notes: String(req.body?.notes || '').trim(),
          serialNumbers: Array.isArray(req.body?.serialNumbers) ? req.body.serialNumbers : undefined,
          warrantyMonths:
            req.body?.warrantyMonths !== undefined ? Number(req.body.warrantyMonths) : undefined,
          performedBy: req.user?.username || 'owner',
        })
      );

      // Apply approved selling price update + Google Sheets synchronization without modifying MRP or stock logic
      let priceSyncStatus: PriceHistoryAuditRecord['sheetsSyncStatus'] = 'NOT_REQUESTED';
      let priceSyncError = '';

      if (shouldApplyPricing && previousProductPrices) {
        await withStoreTransaction((store) => {
          const targetProd = store.PRODUCTS.find((p) => p.Product_ID === targetPid);
          if (targetProd) {
            targetProd.Retail_Price = approvedRetailPrice;
            targetProd.Mechanic_Price = approvedMechanicPrice;
          }
        });

        const curStore = loadStore();
        const rawUrl = String(curStore.SETTINGS.appsScriptUrl || '').trim();
        const ownerSheetToken = rawUrl ? getCachedAppsScriptToken(rawUrl, 'OWNER') : '';
        if (rawUrl && ownerSheetToken) {
          const check = validateAppsScriptUrl(rawUrl);
          if (check.ok) {
            try {
              const syncResp = await callAppsScript<{
                updated?: number;
                failed?: number;
                results?: Array<{ productId?: string; ok?: boolean; error?: string }>;
              }>(
                check.url,
                {
                  action: 'updatePricesBatch',
                  token: ownerSheetToken,
                  enforceMrp: true,
                  createDriveBackup: false,
                  items: [
                    {
                      productId: targetPid,
                      sku: previousProductPrices.sku,
                      retailPrice: approvedRetailPrice,
                      mechanicPrice: approvedMechanicPrice,
                    },
                  ],
                },
                30000
              );
              if (syncResp.ok === true && Number(syncResp.updated || 0) >= 1) {
                priceSyncStatus = 'SYNCED';
              } else if (syncResp.error && /invalid api action/i.test(String(syncResp.error))) {
                priceSyncStatus = 'PENDING_APPS_SCRIPT_UPDATE';
                priceSyncError =
                  'Deploy updated Code.gs v4.2 in Google Apps Script to enable direct Retail_Price & Mechanic_Price sync.';
              } else {
                priceSyncStatus = 'FAILED';
                priceSyncError =
                  syncResp.error ||
                  syncResp.results?.[0]?.error ||
                  'Google Sheets price sync failed.';
              }
            } catch (syncErr) {
              priceSyncStatus = 'FAILED';
              priceSyncError = syncErr instanceof Error ? syncErr.message : 'Google Sheets sync error.';
            }
          }
        } else {
          priceSyncStatus = 'SKIPPED';
          priceSyncError = 'Owner Google Sheets session is not authenticated.';
        }

        const histEntry: PriceHistoryAuditRecord = {
          historyId: `PH-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          batchId: result.purchase.Purchase_ID,
          productId: previousProductPrices.productId,
          productName: previousProductPrices.productName,
          sku: previousProductPrices.sku,
          brand: previousProductPrices.brand,
          previousPurchasePrice: previousProductPrices.purchasePrice,
          purchasePriceUsed: result.purchase.Purchase_Price,
          mrp: previousProductPrices.mrp,
          previousRetailPrice: previousProductPrices.retailPrice,
          newRetailPrice: approvedRetailPrice,
          previousMechanicPrice: previousProductPrices.mechanicPrice,
          newMechanicPrice: approvedMechanicPrice,
          retailMarginPct: approvedRetailMargin,
          mechanicMarginPct: approvedMechanicMargin,
          marginSource: approvedMarginSource,
          updateType: 'New Purchase Entry',
          updatedBy: req.user?.username || 'owner',
          approvalDate: new Date().toISOString(),
          approvalStatus: priceSyncStatus === 'FAILED' ? 'FAILED' : 'APPROVED',
          sheetsSyncStatus: priceSyncStatus,
          ...(priceSyncError ? { errorDetails: priceSyncError } : {}),
        };

        await withStoreTransaction((store) => {
          if (!Array.isArray(store.PRICE_HISTORY_AUDIT)) store.PRICE_HISTORY_AUDIT = [];
          store.PRICE_HISTORY_AUDIT.unshift(histEntry);
          if (store.PRICE_HISTORY_AUDIT.length > 10000) {
            store.PRICE_HISTORY_AUDIT = store.PRICE_HISTORY_AUDIT.slice(0, 10000);
          }
        });
        void mirrorPriceHistoryEntriesToPostgres([histEntry]);
        publicSheetCatalogCache = null;
        invalidateOwnerProductsSyncCache();
      }

      const postStoreForSafeguard = loadStore();
      const postProdForSafeguard = postStoreForSafeguard.PRODUCTS.find((p) => p.Product_ID === targetPid);
      if (postProdForSafeguard) {
        await syncProductsToPostgres([postProdForSafeguard], postStoreForSafeguard.PRICING_VERSION, postStoreForSafeguard.LAST_PRICE_UPDATED_AT);
      }
      await mirrorPurchaseToPostgres(result.purchase);
      const purSerials = postStoreForSafeguard.BATTERY_SERIALS.filter((b) => b.Purchase_ID === result.purchase.Purchase_ID);
      for (const sr of purSerials) {
        await mirrorBatterySerialToPostgres(sr);
      }
      const purMovs = postStoreForSafeguard.STOCK_MOVEMENTS.filter((m) => m.Reference_ID === result.purchase.Purchase_ID);
      if (purMovs.length > 0) await mirrorStockMovementsToPostgres(purMovs);
      logErpAuditEvent({
        eventType: 'PURCHASE_CREATED',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: result.purchase.Purchase_ID,
        newValues: { Invoice_No: result.purchase.Invoice_No, Product_ID: targetPid, Quantity: result.purchase.Quantity, Total_Amount: result.purchase.Total_Amount },
      });

      const pricingSafeguard = postProdForSafeguard
        ? calculateMrpBasedPricing({
            mrp: Number(postProdForSafeguard.MRP || 0),
            purchasePrice: Number(postProdForSafeguard.Purchase_Price || 0),
          })
        : null;

      res.json({
        ok: true,
        purchase: result.purchase,
        currentStock: result.currentStock,
        serialsCreated: result.serialsCreated,
        priceSyncStatus,
        ...(priceSyncError ? { priceSyncError } : {}),
        ...(pricingSafeguard
          ? {
              pricingSafeguard: {
                flaggedForOwnerReview: pricingSafeguard.flaggedForOwnerReview,
                warnings: pricingSafeguard.warnings,
                recommendedRetailPrice: pricingSafeguard.retailPrice,
                recommendedMechanicPrice: pricingSafeguard.mechanicPrice,
                purchasePricePreserved: pricingSafeguard.purchasePrice,
              },
            }
          : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save purchase.',
      });
    }
  });

  app.get('/api/owner/purchases/:id', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const pur = store.PURCHASES.find((p) => p.Purchase_ID === req.params.id);
    if (!pur) {
      res.status(404).json({ ok: false, error: 'Purchase record not found.' });
      return;
    }
    const serials = store.BATTERY_SERIALS.filter((s) => s.Purchase_ID === pur.Purchase_ID);
    res.json({ ok: true, purchase: pur, serials });
  });

  app.put('/api/owner/purchases/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await withStoreTransaction((store) =>
        executeEditPurchaseTransaction(store, String(req.params.id || ''), {
          productId: req.body?.productId !== undefined ? String(req.body.productId) : undefined,
          quantity: req.body?.quantity !== undefined ? Number(req.body.quantity) : undefined,
          purchasePrice: req.body?.purchasePrice !== undefined ? Number(req.body.purchasePrice) : undefined,
          gstRate: req.body?.gstRate !== undefined ? Number(req.body.gstRate) : undefined,
          supplierName: req.body?.supplierName !== undefined ? String(req.body.supplierName) : undefined,
          invoiceNo: req.body?.invoiceNo !== undefined ? String(req.body.invoiceNo) : undefined,
          purchaseDate: req.body?.purchaseDate !== undefined ? String(req.body.purchaseDate) : undefined,
          brand: req.body?.brand !== undefined ? String(req.body.brand) : undefined,
          notes: req.body?.notes !== undefined ? String(req.body.notes) : undefined,
          performedBy: req.user?.username || 'owner',
        })
      );
      const postStore = loadStore();
      const updatedProd = postStore.PRODUCTS.find((p) => p.Product_ID === result.purchase.Product_ID);
      if (updatedProd) await syncProductsToPostgres([updatedProd], postStore.PRICING_VERSION, postStore.LAST_PRICE_UPDATED_AT);
      await mirrorPurchaseToPostgres(result.purchase);
      logErpAuditEvent({
        eventType: 'PURCHASE_UPDATED',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: result.purchase.Purchase_ID,
        newValues: { Quantity: result.purchase.Quantity, Total_Amount: result.purchase.Total_Amount },
      });
      res.json({ ok: true, purchase: result.purchase, currentStock: result.currentStock });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update purchase.',
      });
    }
  });

  app.delete('/api/owner/purchases/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const purchaseId = String(req.params.id || '').trim();
      const actor = req.user?.username || 'owner';
      const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
      const preSnapshot = loadStore().PURCHASES.find((p) => p.Purchase_ID === purchaseId);
      const result = await withStoreTransaction((store) => {
        const resTx = executeDeletePurchaseTransaction(store, purchaseId, actor);
        if (preSnapshot) {
          archiveToRecycleBin(store, {
            entityType: 'PURCHASE',
            id: preSnapshot.Purchase_ID,
            label: `${preSnapshot.Invoice_No || preSnapshot.Purchase_ID} · ${preSnapshot.Product_Name}`,
            sublabel: `${preSnapshot.Supplier_Name || 'Supplier'} · Qty ${preSnapshot.Quantity}`,
            deletedAt: new Date().toISOString(),
            deletedBy: actor,
            deletionReason: reason,
            amount: Number(preSnapshot.Total_Amount || 0),
            hasLinkedHistory: false,
            linkedSummary: [],
            snapshot: preSnapshot as unknown as Record<string, unknown>,
          });
        }
        return resTx;
      });
      if (preSnapshot) {
        const postProd = loadStore().PRODUCTS.find((p) => p.Product_ID === preSnapshot.Product_ID);
        if (postProd) await syncProductsToPostgres([postProd]);
      }
      await softDeleteEntityInPostgres('PURCHASE', purchaseId, actor, reason);
      logErpAuditEvent({
        eventType: 'PURCHASE_SOFT_DELETED',
        severity: 'WARN',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: purchaseId,
        previousValues: preSnapshot ? { Invoice_No: preSnapshot.Invoice_No, Total_Amount: preSnapshot.Total_Amount } : undefined,
        extra: { reason },
      });
      res.json({ ok: true, softDeleted: true, removedSerialCount: result.removedSerialCount });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete purchase.',
      });
    }
  });

  app.get('/api/owner/sales', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, sales: store.SALES, saleItems: store.SALE_ITEMS });
  });

  app.get('/api/owner/sales/:id', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const sale = store.SALES.find((s) => s.Sale_ID === req.params.id);
    if (!sale) {
      res.status(404).json({ ok: false, error: 'Sale invoice not found.' });
      return;
    }
    const items = store.SALE_ITEMS.filter((it) => it.Sale_ID === sale.Sale_ID);
    const serials = store.BATTERY_SERIALS.filter((s) => s.Sale_ID === sale.Sale_ID);
    res.json({ ok: true, sale, items, serials });
  });

  app.post('/api/owner/sales/preview-loyalty', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const mechanicUserId = String(req.body?.buyerUserId || req.body?.mechanicUserId || '').trim();
    const buyerType = String(req.body?.buyerType || 'CUSTOMER').trim().toUpperCase();
    const requestedWalletRedeem = Number(req.body?.walletRedeemAmount || 0);
    const saleDate = req.body?.saleDate ? String(req.body.saleDate) : undefined;
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (buyerType !== 'MECHANIC') {
      res.json({ ok: true, preview: null, wallet: null });
      return;
    }
    const lines = rawItems.map((it: Record<string, unknown>) => ({
      productId: String(it.productId || '').trim(),
      quantity: Math.max(0, Math.floor(Number(it.quantity || 0))),
      ...(it.unitPrice !== undefined ? { unitPrice: Number(it.unitPrice) } : {}),
    }));
    const preview = previewMechanicInvoiceLoyalty(store, {
      mechanicUserId,
      saleDate,
      lines,
      requestedWalletRedeem,
    });
    const wallet = mechanicUserId ? computeMechanicWalletSnapshot(store, mechanicUserId) : null;
    res.json({ ok: true, preview, wallet });
  });

  app.post('/api/owner/sales', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const result = await withStoreTransaction((store) =>
        executeSaleTransaction(store, {
          items,
          buyerType: req.body?.buyerType ? String(req.body.buyerType) : 'CUSTOMER',
          buyerName: req.body?.buyerName ? String(req.body.buyerName) : undefined,
          buyerUserId: req.body?.buyerUserId ? String(req.body.buyerUserId) : undefined,
          buyerPhone: req.body?.buyerPhone ? String(req.body.buyerPhone) : undefined,
          paymentMode: req.body?.paymentMode ? String(req.body.paymentMode) : 'CASH',
          invoiceNo: req.body?.invoiceNo ? String(req.body.invoiceNo) : undefined,
          saleDate: req.body?.saleDate ? String(req.body.saleDate) : undefined,
          orderId: req.body?.orderId ? String(req.body.orderId) : undefined,
          status: req.body?.status ? String(req.body.status) : 'FINALIZED',
          walletRedeemAmount: req.body?.walletRedeemAmount !== undefined ? Number(req.body.walletRedeemAmount) : 0,
          manualDiscountAmount: req.body?.manualDiscountAmount !== undefined ? Number(req.body.manualDiscountAmount) : 0,
          gstEnabled: Boolean(req.body?.gstEnabled),
          gstRate: req.body?.gstRate !== undefined ? Number(req.body.gstRate) : 0,
          idempotencyKey: req.body?.idempotencyKey ? String(req.body.idempotencyKey) : undefined,
          performedBy: req.user?.username || 'owner',
        })
      );
      if (result.discountRecord) await mirrorInvoiceDiscountToPostgres(result.discountRecord);
      if (result.walletEntry) await mirrorRewardLedgerEntryToPostgres(result.walletEntry);
      {
        const postStore = loadStore();
        await mirrorSaleToPostgres(result.sale, result.saleItems);
        const touchedIds = new Set(result.saleItems.map((it) => it.Product_ID));
        const touchedProds = postStore.PRODUCTS.filter((p) => touchedIds.has(p.Product_ID));
        if (touchedProds.length > 0) await syncProductsToPostgres(touchedProds, postStore.PRICING_VERSION, postStore.LAST_PRICE_UPDATED_AT);
        for (const sr of postStore.BATTERY_SERIALS.filter((b) => b.Sale_ID === result.sale.Sale_ID)) {
          await mirrorBatterySerialToPostgres(sr);
        }
        const movs = postStore.STOCK_MOVEMENTS.filter((m) => m.Reference_ID === result.sale.Sale_ID);
        if (movs.length > 0) await mirrorStockMovementsToPostgres(movs);
        logErpAuditEvent({
          eventType: 'SALE_CREATED',
          user: req.user,
          ip: String(req.ip || ''),
          endpoint: req.path,
          recordId: result.sale.Sale_ID,
          newValues: { Invoice_No: result.sale.Invoice_No, Total_Amount: result.sale.Total_Amount, Status: result.sale.Status },
        });
      }
      res.json({
        ok: true,
        sale: result.sale,
        saleItems: result.saleItems,
        ...(result.discountRecord ? { discountRecord: result.discountRecord } : {}),
        ...(result.walletEntry ? { walletEntry: result.walletEntry } : {}),
        ...(result.loyaltySummary ? { loyaltySummary: result.loyaltySummary } : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to save sale invoice.',
      });
    }
  });

  app.put('/api/owner/sales/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const items = Array.isArray(req.body?.items) ? req.body.items : [];
      const result = await withStoreTransaction((store) =>
        executeEditSaleTransaction(store, String(req.params.id || ''), {
          items,
          buyerType: req.body?.buyerType ? String(req.body.buyerType) : undefined,
          buyerName: req.body?.buyerName !== undefined ? String(req.body.buyerName) : undefined,
          buyerUserId: req.body?.buyerUserId !== undefined ? String(req.body.buyerUserId) : undefined,
          buyerPhone: req.body?.buyerPhone !== undefined ? String(req.body.buyerPhone) : undefined,
          paymentMode: req.body?.paymentMode ? String(req.body.paymentMode) : undefined,
          creditStatus:
            req.body?.creditStatus === 'PAID' || req.body?.creditStatus === 'PENDING'
              ? req.body.creditStatus
              : undefined,
          invoiceNo: req.body?.invoiceNo !== undefined ? String(req.body.invoiceNo) : undefined,
          saleDate: req.body?.saleDate !== undefined ? String(req.body.saleDate) : undefined,
          manualDiscountAmount:
            req.body?.manualDiscountAmount !== undefined ? Number(req.body.manualDiscountAmount) : undefined,
          gstEnabled: req.body?.gstEnabled !== undefined ? Boolean(req.body.gstEnabled) : undefined,
          gstRate: req.body?.gstRate !== undefined ? Number(req.body.gstRate) : undefined,
          walletRedeemAmount:
            req.body?.walletRedeemAmount !== undefined ? Number(req.body.walletRedeemAmount) : undefined,
          performedBy: req.user?.username || 'owner',
        })
      );
      if (result.discountRecord) await mirrorInvoiceDiscountToPostgres(result.discountRecord);
      if (result.walletEntry) await mirrorRewardLedgerEntryToPostgres(result.walletEntry);
      {
        const postStore = loadStore();
        await mirrorSaleToPostgres(result.sale, result.saleItems);
        const touchedIds = new Set(result.saleItems.map((it) => it.Product_ID));
        const touchedProds = postStore.PRODUCTS.filter((p) => touchedIds.has(p.Product_ID));
        if (touchedProds.length > 0) await syncProductsToPostgres(touchedProds);
        logErpAuditEvent({
          eventType: 'SALE_UPDATED',
          user: req.user,
          ip: String(req.ip || ''),
          endpoint: req.path,
          recordId: result.sale.Sale_ID,
          newValues: { Invoice_No: result.sale.Invoice_No, Total_Amount: result.sale.Total_Amount },
        });
      }
      res.json({
        ok: true,
        sale: result.sale,
        saleItems: result.saleItems,
        ...(result.discountRecord ? { discountRecord: result.discountRecord } : {}),
        ...(result.walletEntry ? { walletEntry: result.walletEntry } : {}),
        ...(result.loyaltySummary ? { loyaltySummary: result.loyaltySummary } : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update sale invoice.',
      });
    }
  });

  app.post('/api/owner/sales/:saleId/finalize', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const result = await withStoreTransaction((store) =>
        executeFinalizeDraftSaleTransaction(store, String(req.params.saleId || ''), {
          items: Array.isArray(req.body?.items) ? req.body.items : undefined,
          paymentMode: req.body?.paymentMode ? String(req.body.paymentMode) : undefined,
          buyerName: req.body?.buyerName ? String(req.body.buyerName) : undefined,
          buyerPhone: req.body?.buyerPhone !== undefined ? String(req.body.buyerPhone) : undefined,
          saleDate: req.body?.saleDate ? String(req.body.saleDate) : undefined,
          walletRedeemAmount: req.body?.walletRedeemAmount !== undefined ? Number(req.body.walletRedeemAmount) : 0,
          performedBy: req.user?.username || 'owner',
        })
      );
      if (result.discountRecord) await mirrorInvoiceDiscountToPostgres(result.discountRecord);
      if (result.walletEntry) await mirrorRewardLedgerEntryToPostgres(result.walletEntry);
      {
        const postStore = loadStore();
        await mirrorSaleToPostgres(result.sale, result.saleItems);
        const touchedIds = new Set(result.saleItems.map((it) => it.Product_ID));
        const touchedProds = postStore.PRODUCTS.filter((p) => touchedIds.has(p.Product_ID));
        if (touchedProds.length > 0) await syncProductsToPostgres(touchedProds);
      }
      res.json({
        ok: true,
        sale: result.sale,
        saleItems: result.saleItems,
        ...(result.discountRecord ? { discountRecord: result.discountRecord } : {}),
        ...(result.walletEntry ? { walletEntry: result.walletEntry } : {}),
        ...(result.loyaltySummary ? { loyaltySummary: result.loyaltySummary } : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to finalize draft invoice.',
      });
    }
  });

  app.post('/api/owner/sales/:saleId/cancel', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const saleId = String(req.params.saleId || '');
      const { result, reversedDiscount, reversalLedger } = await withStoreTransaction((store) => {
        const resTx = executeCancelSaleTransaction(store, saleId, req.user?.username || 'owner');
        const revDisc = (store.MECHANIC_INVOICE_DISCOUNTS || []).find((d) => d.saleId === saleId);
        const revLedger = (store.MECHANIC_REWARD_LEDGER || []).find((e) => e.idempotencyKey === `WREV:${saleId}`);
        return { result: resTx, reversedDiscount: revDisc, reversalLedger: revLedger };
      });
      if (reversedDiscount) await mirrorInvoiceDiscountToPostgres(reversedDiscount);
      if (reversalLedger) await mirrorRewardLedgerEntryToPostgres(reversalLedger);
      {
        const postStore = loadStore();
        const items = postStore.SALE_ITEMS.filter((it) => it.Sale_ID === result.sale.Sale_ID);
        await mirrorSaleToPostgres(result.sale, items);
        const touchedIds = new Set(items.map((it) => it.Product_ID));
        const touchedProds = postStore.PRODUCTS.filter((p) => touchedIds.has(p.Product_ID));
        if (touchedProds.length > 0) await syncProductsToPostgres(touchedProds);
      }
      res.json({
        ok: true,
        sale: result.sale,
        restoredSerialCount: result.restoredSerialCount,
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to cancel sale invoice.',
      });
    }
  });

  app.patch('/api/owner/sales/:saleId/settle', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const updatedSale = await withStoreTransaction((store) => {
        const sale = store.SALES.find((s) => s.Sale_ID === req.params.saleId);
        if (!sale) {
          throw new TransactionError(404, 'Sale invoice not found.');
        }
        if (!isFinalizedSale(sale)) {
          throw new TransactionError(400, 'Only finalized invoices can be settled.');
        }
        if (sale.Payment_Mode.toUpperCase() !== 'CREDIT') {
          throw new TransactionError(400, 'Only CREDIT invoices can be settled or reopened.');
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
          throw new TransactionError(400, 'Invalid credit status.');
        }
        return sale;
      });
      const postStore = loadStore();
      const items = postStore.SALE_ITEMS.filter((it) => it.Sale_ID === updatedSale.Sale_ID);
      await mirrorSaleToPostgres(updatedSale, items);
      logErpAuditEvent({
        eventType: 'SALE_CREDIT_SETTLED',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: updatedSale.Sale_ID,
        newValues: { Credit_Status: updatedSale.Credit_Status, Credit_Settled_Mode: updatedSale.Credit_Settled_Mode },
      });
      res.json({ ok: true, sale: updatedSale });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Failed to update credit status.',
      });
    }
  });

  app.delete('/api/owner/sales/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const saleId = String(req.params.id || '');
      const actor = req.user?.username || 'owner';
      const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
      const preStore = loadStore();
      const preSale = preStore.SALES.find((s) => s.Sale_ID === saleId);
      const preItems = preStore.SALE_ITEMS.filter((it) => it.Sale_ID === saleId);

      const { result, reversedDiscount, reversalLedger } = await withStoreTransaction((store) => {
        const resTx = executeDeleteSaleTransaction(store, saleId, actor);
        const revDisc = (store.MECHANIC_INVOICE_DISCOUNTS || []).find((d) => d.saleId === saleId);
        const revLedger = (store.MECHANIC_REWARD_LEDGER || []).find((e) => e.idempotencyKey === `WREV:${saleId}`);
        if (preSale) {
          archiveToRecycleBin(store, {
            entityType: 'SALE',
            id: preSale.Sale_ID,
            label: `${preSale.Invoice_No} · ${preSale.Buyer_Name || 'Customer'}`,
            sublabel: `${preSale.Payment_Mode} · ${preSale.Status || 'FINALIZED'}`,
            deletedAt: new Date().toISOString(),
            deletedBy: actor,
            deletionReason: reason,
            amount: Number(preSale.Total_Amount || 0),
            hasLinkedHistory: false,
            linkedSummary: [],
            snapshot: { sale: preSale, items: preItems },
          });
        }
        return { result: resTx, reversedDiscount: revDisc, reversalLedger: revLedger };
      });
      if (reversedDiscount) await mirrorInvoiceDiscountToPostgres(reversedDiscount);
      if (reversalLedger) await mirrorRewardLedgerEntryToPostgres(reversalLedger);
      {
        const postStore = loadStore();
        const touchedIds = new Set(preItems.map((it) => it.Product_ID));
        const touchedProds = postStore.PRODUCTS.filter((p) => touchedIds.has(p.Product_ID));
        if (touchedProds.length > 0) await syncProductsToPostgres(touchedProds);
      }
      await softDeleteEntityInPostgres('SALE', saleId, actor, reason);
      logErpAuditEvent({
        eventType: 'SALE_SOFT_DELETED',
        severity: 'WARN',
        user: req.user,
        ip: String(req.ip || ''),
        endpoint: req.path,
        recordId: saleId,
        previousValues: preSale ? { Invoice_No: preSale.Invoice_No, Total_Amount: preSale.Total_Amount } : undefined,
        extra: { reason },
      });
      res.json({ ok: true, softDeleted: true, restoredSerialCount: result.restoredSerialCount });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to delete sale invoice.',
      });
    }
  });

  /* ---- OWNER BATTERY SERIAL NUMBER REGISTER & WARRANTY ROUTES ---- */
  app.get('/api/owner/battery-serials', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();
    const warrantyFilter = String(req.query.warrantyFilter || 'ALL').trim().toUpperCase();
    const productIdFilter = String(req.query.productId || '').trim();
    const q = String(req.query.q || '').trim().toLowerCase();

    const now = new Date();
    let inStockCount = 0;
    let soldCount = 0;
    let activeWarrantyCount = 0;
    let expiringSoonCount = 0;
    let expiredCount = 0;

    const inStockByProduct = new Map<string, number>();

    const enrichedAll = store.BATTERY_SERIALS.map((rec) => {
      if (rec.Stock_Status === 'IN_STOCK') {
        inStockCount += 1;
        inStockByProduct.set(rec.Product_ID, (inStockByProduct.get(rec.Product_ID) || 0) + 1);
      } else {
        soldCount += 1;
      }

      const warranty = resolveWarrantyStatus(rec.Warranty_Expiry_Date, rec.Stock_Status, now);
      if (rec.Stock_Status === 'SOLD') {
        if (warranty.status === 'ACTIVE') activeWarrantyCount += 1;
        else if (warranty.status === 'EXPIRING_SOON') expiringSoonCount += 1;
        else if (warranty.status === 'EXPIRED') expiredCount += 1;
      }

      return {
        ...rec,
        warrantyHealth: warranty.status,
        daysRemaining: warranty.daysRemaining,
      };
    });

    const filtered = enrichedAll.filter((rec) => {
      if (statusFilter === 'IN_STOCK' && rec.Stock_Status !== 'IN_STOCK') return false;
      if (statusFilter === 'SOLD' && rec.Stock_Status !== 'SOLD') return false;
      if (productIdFilter && rec.Product_ID !== productIdFilter) return false;

      if (warrantyFilter === 'EXPIRING_SOON' && rec.warrantyHealth !== 'EXPIRING_SOON') return false;
      if (warrantyFilter === 'EXPIRED' && rec.warrantyHealth !== 'EXPIRED') return false;
      if (warrantyFilter === 'ACTIVE' && rec.warrantyHealth !== 'ACTIVE') return false;
      if (warrantyFilter === 'WITH_WARRANTY' && rec.Stock_Status !== 'SOLD') return false;

      if (q) {
        const hay = [
          rec.Serial_Number,
          rec.Product_Name,
          rec.SKU,
          rec.Brand,
          rec.Purchase_Invoice_Number,
          rec.Supplier,
          rec.Sale_Invoice_Number || '',
          rec.Customer_Name || '',
          rec.Customer_Mobile || '',
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const batteryProducts = store.PRODUCTS.filter((p) => isBatteryProduct(p)).map((p) => ({
      Product_ID: p.Product_ID,
      Product_Name: p.Product_Name,
      SKU: p.SKU,
      Category: p.Category,
      Brand: p.Brand || '',
      Current_Stock: p.Current_Stock,
      inStockSerialCount: inStockByProduct.get(p.Product_ID) || 0,
    }));

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      serials: filtered,
      summary: {
        total: enrichedAll.length,
        inStock: inStockCount,
        sold: soldCount,
        activeWarranty: activeWarrantyCount,
        expiringSoon: expiringSoonCount,
        expired: expiredCount,
      },
      batteryProducts,
    });
  });

  app.get('/api/owner/battery-serials/available/:productId', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const pid = String(req.params.productId || '').trim();
    const serials = store.BATTERY_SERIALS.filter(
      (rec) => rec.Product_ID === pid && rec.Stock_Status === 'IN_STOCK'
    );
    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, productId: pid, serials });
  });

  app.patch(
    '/api/owner/battery-serials/:serialId/warranty',
    requireAuth(['OWNER']),
    async (req: AuthenticatedRequest, res) => {
      try {
        const updated = await withStoreTransaction((store) =>
          executeUpdateBatteryWarrantyTransaction(store, {
            serialId: String(req.params.serialId || ''),
            warrantyMonths: Number(req.body?.warrantyMonths ?? 0),
            warrantyStartDate: req.body?.warrantyStartDate
              ? String(req.body.warrantyStartDate).trim()
              : undefined,
            performedBy: req.user?.username || 'owner',
          })
        );
        void mirrorBatterySerialToPostgres(updated);
        const warranty = resolveWarrantyStatus(updated.Warranty_Expiry_Date, updated.Stock_Status);
        res.json({
          ok: true,
          serial: {
            ...updated,
            warrantyHealth: warranty.status,
            daysRemaining: warranty.daysRemaining,
          },
        });
      } catch (err) {
        if (err instanceof TransactionError) {
          res.status(err.status).json({ ok: false, error: err.message });
          return;
        }
        res.status(500).json({
          ok: false,
          error: err instanceof Error ? err.message : 'Unable to update warranty.',
        });
      }
    }
  );

  app.get('/api/owner/battery-serials/audit', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const serialId = String(req.query.serialId || '').trim();
    const serialNumber = normalizeSerialNumber(req.query.serialNumber || '');
    const actionFilter = String(req.query.action || 'ALL').trim().toUpperCase();
    const q = String(req.query.q || '').trim().toLowerCase();

    const logs = store.BATTERY_SERIAL_AUDIT.filter((entry) => {
      if (serialId && entry.Serial_ID !== serialId) return false;
      if (serialNumber && normalizeSerialNumber(entry.Serial_Number) !== serialNumber) return false;
      if (actionFilter !== 'ALL' && entry.Action !== actionFilter) return false;
      if (q) {
        const hay = [
          entry.Serial_Number,
          entry.SKU,
          entry.Invoice_No || '',
          entry.Party_Name || '',
          entry.Party_Mobile || '',
          entry.Details,
          entry.Performed_By,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({ ok: true, audit: logs });
  });

  app.get('/api/owner/movements', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, movements: store.STOCK_MOVEMENTS });
  });

  app.get('/api/owner/users', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const safeUsers = store.USERS.filter((u) => !u.Is_Deleted).map((u) => ({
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

  app.post('/api/owner/users', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const requestedRole = String(req.body?.role || 'MECHANIC').trim().toUpperCase();
    const role: 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER' =
      requestedRole === 'CUSTOMER'
        ? 'CUSTOMER'
        : requestedRole === 'ADMIN'
          ? 'ADMIN'
          : requestedRole === 'STAFF'
            ? 'STAFF'
            : 'MECHANIC';
    const rawCustomerCode = String(req.body?.customerCode || '').trim().toUpperCase();
    const customerCode =
      role === 'CUSTOMER'
        ? rawCustomerCode || generateNextCustomerCode(store.USERS)
        : undefined;
    const rawUsername = cleanAuthInput(req.body?.username).toLowerCase();
    const username = rawUsername || (customerCode ? customerCode.toLowerCase() : '');
    const fullName = String(req.body?.fullName || '').trim();
    const phone = normalizeAuthPhoneDigits(req.body?.phone) || cleanAuthInput(req.body?.phone);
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
    let assignedStaffCode: string | undefined;
    if (role === 'STAFF') {
      const floor = extractMaxStaffSequence(store.USERS, store.SEQUENCES?.STAFF || 0);
      const pgSeq = await allocateNextSequenceFromPostgres('STAFF', floor);
      const nextSeq = Math.max(pgSeq ?? floor + 1, floor + 1);
      store.SEQUENCES = { ...(store.SEQUENCES || {}), STAFF: nextSeq };
      assignedStaffCode = formatStaffCode(nextSeq);
    }
    const newUser: UserRecord = {
      User_ID: `USR-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
      Username: username,
      Full_Name: fullName,
      Phone: phone,
      Role: role,
      Customer_Code: customerCode,
      Staff_Code: assignedStaffCode,
      Vehicle_Model: vehicleModel || undefined,
      Password_Hash: hash,
      Salt: salt,
      Active: true,
      Created_At: new Date().toISOString(),
    };
    store.USERS.push(newUser);
    saveStore(store);
    await upsertUserFullToPostgres(newUser);
    if (role === 'STAFF' && assignedStaffCode) {
      await mirrorStaffUserToPostgres({
        User_ID: newUser.User_ID,
        Staff_Code: assignedStaffCode,
        Username: newUser.Username,
        Full_Name: newUser.Full_Name,
        Phone: newUser.Phone,
        Password_Hash: newUser.Password_Hash,
        Salt: newUser.Salt,
        Active: true,
      });
    }

    let sheetSynced = false;
    let sheetSyncError = '';
    if ((role === 'MECHANIC' || role === 'STAFF') && store.SETTINGS.appsScriptUrl) {
      const check = validateAppsScriptUrl(store.SETTINGS.appsScriptUrl);
      const ownerToken = check.ok ? getCachedAppsScriptToken(check.url.toString(), 'OWNER') : '';
      if (check.ok && ownerToken) {
        try {
          const syncResp = await callAppsScript(
            check.url,
            {
              action: 'saveUser',
              token: ownerToken,
              username,
              fullName,
              phone,
              password,
              role,
            },
            15000
          );
          if ((syncResp.ok || syncResp.success) && syncResp.verified !== false) {
            sheetSynced = true;
          } else {
            sheetSyncError = syncResp.error || 'Google Sheets user sync could not be verified.';
          }
        } catch (err) {
          sheetSyncError = err instanceof Error ? err.message : 'Google Sheets user sync failed.';
        }
      }
    }

    res.json({
      ok: true,
      sheetSynced,
      ...(sheetSyncError ? { sheetSyncError } : {}),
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

  app.patch('/api/owner/users/:id', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const user = store.USERS.find((u) => u.User_ID === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    if (user.Role === 'OWNER') {
      res.status(400).json({ ok: false, error: 'Owner account cannot be modified here.' });
      return;
    }

    if (req.body?.fullName !== undefined) {
      const nextName = String(req.body.fullName || '').trim();
      if (!nextName) {
        res.status(400).json({ ok: false, error: 'Full name cannot be empty.' });
        return;
      }
      user.Full_Name = nextName.slice(0, 120);
    }

    if (req.body?.phone !== undefined) {
      const rawPhone = String(req.body.phone || '').trim();
      if (rawPhone) {
        const normPhone = normalizeIndianMobile(rawPhone);
        if (!normPhone) {
          res.status(400).json({ ok: false, error: 'Enter a valid 10-digit mobile number.' });
          return;
        }
        const dup = store.USERS.find(
          (u) =>
            u.User_ID !== user.User_ID &&
            u.Role === user.Role &&
            u.Phone &&
            normalizeIndianMobile(u.Phone) === normPhone
        );
        if (dup) {
          res.status(409).json({ ok: false, error: `Mobile number ${normPhone} is already registered to ${dup.Full_Name}.` });
          return;
        }
        user.Phone = normPhone;
      } else {
        user.Phone = '';
      }
    }

    if (req.body?.vehicleModel !== undefined) {
      user.Vehicle_Model = String(req.body.vehicleModel || '').trim().slice(0, 120) || undefined;
    }
    if (req.body?.email !== undefined) {
      const emailCheck = sanitizeOptionalEmail(req.body.email);
      if (!emailCheck.ok) {
        res.status(400).json({ ok: false, error: emailCheck.error });
        return;
      }
      user.Email = emailCheck.email || undefined;
    }
    if (req.body?.address !== undefined) {
      user.Address = sanitizeOptionalAddress(req.body.address) || undefined;
    }

    if (typeof req.body?.active === 'boolean') {
      user.Active = req.body.active;
      if (!user.Active) {
        user.Session_Version = (user.Session_Version || 0) + 1;
      }
    }

    let passwordReset = false;
    if (req.body?.password !== undefined && String(req.body.password).length > 0) {
      const nextPwd = String(req.body.password);
      if (nextPwd.length < 4) {
        res.status(400).json({ ok: false, error: 'New password must be at least 4 characters.' });
        return;
      }
      const newSalt = crypto.randomBytes(16).toString('hex');
      user.Salt = newSalt;
      user.Password_Hash = hashPassword(nextPwd, newSalt);
      user.Password_Changed_At = new Date().toISOString();
      user.Session_Version = (user.Session_Version || 0) + 1;
      passwordReset = true;
    }

    user.Updated_At = new Date().toISOString();
    saveStore(store);
    if (user.Role === 'STAFF') {
      await mirrorStaffUserToPostgres({
        User_ID: user.User_ID,
        Staff_Code: user.Staff_Code || '',
        Username: user.Username,
        Full_Name: user.Full_Name,
        Phone: user.Phone,
        Email: user.Email,
        Address: user.Address,
        Joining_Date: user.Joining_Date,
        Designation: user.Designation,
        Password_Hash: user.Password_Hash,
        Salt: user.Salt,
        Active: user.Active,
        Last_Login_At: user.Last_Login_At,
        Updated_By: user.Updated_By,
      });
    } else {
      await mirrorCustomerUserToPostgres(user);
    }
    await upsertUserFullToPostgres(user);
    res.json({
      ok: true,
      passwordReset,
      user: {
        User_ID: user.User_ID,
        Username: user.Username,
        Full_Name: user.Full_Name,
        Phone: user.Phone,
        Role: user.Role,
        Customer_Code: user.Customer_Code,
        Vehicle_Model: user.Vehicle_Model,
        Email: user.Email,
        Address: user.Address,
        Active: user.Active,
        Created_At: user.Created_At,
        Updated_At: user.Updated_At,
      },
    });
  });

  app.delete('/api/owner/users/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const userId = String(req.params.id || '').trim();
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const actor = req.user?.username || 'OWNER';
    const store = loadStore();
    const target = store.USERS.find((u) => u.User_ID === userId && !u.Is_Deleted);
    if (!target) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    if (target.Role === 'OWNER') {
      res.status(400).json({ ok: false, error: 'Owner account cannot be deleted.' });
      return;
    }
    const nowIso = new Date().toISOString();
    target.Is_Deleted = true;
    target.Active = false;
    target.Deleted_At = nowIso;
    target.Deleted_By = actor;
    target.Deletion_Reason = reason;
    target.Session_Version = (target.Session_Version || 0) + 1;
    archiveToRecycleBin(store, {
      entityType: 'USER',
      id: target.User_ID,
      label: `${target.Full_Name} (${target.Username})`,
      sublabel: `${target.Role} · ${target.Phone || ''}`,
      deletedAt: nowIso,
      deletedBy: actor,
      deletionReason: reason,
      hasLinkedHistory: false,
      linkedSummary: [],
      snapshot: { ...target } as unknown as Record<string, unknown>,
    });
    saveStore(store);
    await softDeleteEntityInPostgres('USER', target.User_ID, actor, reason);
    logErpAuditEvent({
      eventType: 'USER_SOFT_DELETED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: target.User_ID,
      previousValues: { Username: target.Username, Role: target.Role },
      extra: { reason },
    });
    res.json({ ok: true, softDeleted: true, deletedUserId: target.User_ID });
  });

  app.get('/api/owner/users/:id/history', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const user = store.USERS.find((u) => u.User_ID === req.params.id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'User not found.' });
      return;
    }
    const normPhone = user.Phone ? normalizeIndianMobile(user.Phone) : '';
    const invoices = store.SALES
      .filter((s) => {
        if (!isFinalizedSale(s)) return false;
        if (s.Buyer_User_ID === user.User_ID) return true;
        if (user.Role === 'MECHANIC' && s.Buyer_Type === 'MECHANIC' && normPhone && s.Buyer_Phone && normalizeIndianMobile(s.Buyer_Phone) === normPhone) {
          return true;
        }
        if (user.Role === 'CUSTOMER' && s.Buyer_Type === 'CUSTOMER' && normPhone && s.Buyer_Phone && normalizeIndianMobile(s.Buyer_Phone) === normPhone) {
          return true;
        }
        return false;
      })
      .sort((a, b) => String(b.Date).localeCompare(String(a.Date)))
      .map((s) => ({
        saleId: s.Sale_ID,
        invoiceNo: s.Invoice_No,
        date: s.Date,
        paymentMode: s.Payment_Mode,
        creditStatus: s.Credit_Status,
        subtotal: s.Subtotal,
        gstAmount: s.Gst_Amount || 0,
        invoiceDiscountAmount: s.Invoice_Discount_Amount || 0,
        totalAmount: s.Total_Amount,
        pointsEarned: s.Points_Earned || 0,
        items: store.SALE_ITEMS
          .filter((it) => it.Sale_ID === s.Sale_ID)
          .map((it) => ({
            productId: it.Product_ID,
            productName: it.Product_Name,
            sku: it.SKU,
            quantity: it.Quantity,
            unitPrice: it.Unit_Price,
            lineTotal: it.Line_Total,
          })),
      }));

    const totalSpend = roundCurrency(invoices.reduce((acc, inv) => acc + Number(inv.totalAmount || 0), 0), 2);
    const totalPoints = invoices.reduce((acc, inv) => acc + Number(inv.pointsEarned || 0), 0);
    const wallet = user.Role === 'MECHANIC' ? computeMechanicWalletSnapshot(store, user.User_ID) : null;
    const rewardLedger = user.Role === 'MECHANIC'
      ? (store.MECHANIC_REWARD_LEDGER || [])
          .filter((e) => e.mechanicUserId === user.User_ID)
          .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
          .slice(0, 50)
      : [];

    res.json({
      ok: true,
      user: {
        User_ID: user.User_ID,
        Username: user.Username,
        Full_Name: user.Full_Name,
        Phone: user.Phone,
        Role: user.Role,
        Customer_Code: user.Customer_Code,
        Vehicle_Model: user.Vehicle_Model,
        Active: user.Active,
      },
      summary: {
        invoicesCount: invoices.length,
        totalSpend,
        totalPoints,
        rewardValueInr: roundCurrency(totalPoints * Number(store.SETTINGS.pointValueInr ?? 1), 2),
      },
      wallet,
      rewardLedger,
      invoices,
    });
  });

  /* ---------- STAFF MANAGEMENT, REPORTS, INCENTIVES & DEDICATED STAFF PORTAL ---------- */

  const computeStaffStats = (
    store: StoreData,
    staff: UserRecord,
    dateOpts?: { preset?: string; date?: string; month?: string; year?: string; from?: string; to?: string }
  ) => {
    const useDateFilter = Boolean(
      dateOpts && (dateOpts.preset || dateOpts.date || dateOpts.month || dateOpts.year || dateOpts.from || dateOpts.to)
    );
    const ordersForStaff = store.ORDERS.filter((o) => {
      if (!isStaffResponsibleForOrder(o, staff)) return false;
      if (useDateFilter && !matchesDateRangeFilter(o.Date, dateOpts!)) return false;
      return true;
    });
    const salesForStaff = store.SALES.filter((s) => {
      if (!isStaffResponsibleForSale(s, staff)) return false;
      if (useDateFilter && !matchesDateRangeFilter(s.Date, dateOpts!)) return false;
      return true;
    });
    const finalizedSales = salesForStaff.filter((s) => isFinalizedSale(s));
    const cancelledOrdersCount = ordersForStaff.filter((o) => o.Status === 'CANCELLED').length;
    const completedOrdersCount = ordersForStaff.filter((o) => o.Status === 'COMPLETED').length;
    const pendingOrdersCount = ordersForStaff.filter((o) => ACTIVE_PENDING_ORDER_STATUSES.has(o.Status)).length;
    const totalSales = Number(
      finalizedSales.reduce((acc, s) => acc + Number(s.Total_Amount || 0), 0).toFixed(2)
    );
    return {
      ordersForStaff,
      salesForStaff,
      ordersCount: ordersForStaff.filter((o) => o.Status !== 'CANCELLED').length,
      pendingOrdersCount,
      completedOrdersCount,
      cancelledOrdersCount,
      invoicesCount: finalizedSales.length,
      totalSales,
    };
  };

  const getStaffIncentiveConfig = (store: StoreData): StaffIncentiveConfigShape => {
    return normalizeStaffIncentiveConfig(store.STAFF_INCENTIVE_CONFIG || DEFAULT_STAFF_INCENTIVE_CONFIG);
  };

  const syncMissingStaffFromPostgres = async (store: StoreData): Promise<UserRecord[]> => {
    const pgStaff = await listStaffUsersFromPostgres();
    let changed = false;
    for (const row of pgStaff) {
      const existing = store.USERS.find((u) => u.User_ID === row.userId);
      if (!existing) {
        store.USERS.push({
          User_ID: row.userId,
          Staff_Code: row.staffCode || undefined,
          Username: row.username,
          Full_Name: row.fullName,
          Phone: row.phone || '',
          Email: row.email || undefined,
          Address: row.address || undefined,
          Joining_Date: row.joiningDate || undefined,
          Designation: row.designation || undefined,
          Updated_By: row.updatedBy || undefined,
          Role: 'STAFF',
          Password_Hash: row.passwordHash || '',
          Salt: row.salt || '',
          Active: row.active !== false,
          Last_Login_At: row.lastLoginAt || undefined,
          Created_At: row.createdAt ? row.createdAt.toISOString() : new Date().toISOString(),
          Updated_At: row.updatedAt ? row.updatedAt.toISOString() : undefined,
        });
        changed = true;
      } else if (existing.Role === 'STAFF') {
        if (!existing.Staff_Code && row.staffCode) {
          existing.Staff_Code = row.staffCode;
          changed = true;
        }
        if ((!existing.Password_Hash || !existing.Salt) && row.passwordHash && row.salt) {
          existing.Password_Hash = row.passwordHash;
          existing.Salt = row.salt;
          changed = true;
        }
      }
    }
    if (changed) {
      saveStore(store);
    }
    return store.USERS.filter((u) => u.Role === 'STAFF');
  };

  // Owner: List all Staff accounts + next Staff ID preview
  app.get('/api/owner/staff', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const staffUsers = await syncMissingStaffFromPostgres(store);
    const search = String(req.query.q || '').trim().toLowerCase();
    const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();

    const filtered = staffUsers
      .filter((u) => {
        if (statusFilter === 'ACTIVE' && !u.Active) return false;
        if (statusFilter === 'INACTIVE' && u.Active) return false;
        if (!search) return true;
        return (
          String(u.Staff_Code || '').toLowerCase().includes(search) ||
          u.Full_Name.toLowerCase().includes(search) ||
          u.Username.toLowerCase().includes(search) ||
          String(u.Phone || '').toLowerCase().includes(search) ||
          String(u.Email || '').toLowerCase().includes(search)
        );
      })
      .sort((a, b) => String(b.Created_At || '').localeCompare(String(a.Created_At || '')))
      .map((u) => {
        const stats = computeStaffStats(store, u);
        return {
          ...toSafeStaffProfile(u),
          ordersCount: stats.ordersCount,
          pendingOrdersCount: stats.pendingOrdersCount,
          completedOrdersCount: stats.completedOrdersCount,
          invoicesCount: stats.invoicesCount,
          totalSales: stats.totalSales,
        };
      });

    const nextSeq = extractMaxStaffSequence(store.USERS, store.SEQUENCES?.STAFF || 0) + 1;
    res.json({
      ok: true,
      staff: filtered,
      nextStaffCode: formatStaffCode(nextSeq),
    });
  });

  // Owner: Create Staff account with atomic sequential KMS-ST-XXX ID
  app.post('/api/owner/staff', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const fullName = String(req.body?.fullName ?? '').trim().slice(0, 100);
    const mobile10 = normalizeIndianMobile(req.body?.phone ?? req.body?.mobile);
    const username = cleanAuthInput(req.body?.username).toLowerCase().slice(0, 60);
    const password = String(req.body?.password ?? '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : password;
    const emailCheck = sanitizeOptionalEmail(req.body?.email);
    const address = sanitizeOptionalAddress(req.body?.address);
    const joiningDateRaw = String(req.body?.joiningDate ?? '').trim().slice(0, 20);
    const joiningDate = /^\d{4}-\d{2}-\d{2}$/.test(joiningDateRaw)
      ? joiningDateRaw
      : new Date().toISOString().slice(0, 10);
    const designation = String(req.body?.designation ?? '').trim().slice(0, 80);

    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Full Name must be at least 2 characters.' });
      return;
    }
    if (!mobile10) {
      res.status(400).json({ ok: false, error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (!username || username.length < 3 || !/^[a-z0-9._-]+$/.test(username)) {
      res.status(400).json({
        ok: false,
        error: 'Username must be at least 3 characters (letters, numbers, dot, underscore, or hyphen).',
      });
      return;
    }
    if (!emailCheck.ok) {
      res.status(400).json({ ok: false, error: emailCheck.error });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ ok: false, error: 'Password must be at least 6 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'Password and Confirm Password do not match.' });
      return;
    }

    try {
      const preStore = loadStore();
      await syncMissingStaffFromPostgres(preStore);
      const pgFloor = extractMaxStaffSequence(preStore.USERS, preStore.SEQUENCES?.STAFF || 0);
      const pgSeq = await allocateNextSequenceFromPostgres('STAFF', pgFloor);

      const created = await withStoreTransaction((store) => {
        const dupUsername = store.USERS.find((u) => cleanAuthInput(u.Username).toLowerCase() === username);
        if (dupUsername) {
          throw new TransactionError(409, 'This username is already taken. Please choose another username.');
        }
        const dupPhone = store.USERS.find(
          (u) => normalizeIndianMobile(u.Phone) === mobile10
        );
        if (dupPhone) {
          throw new TransactionError(409, 'This mobile number is already registered to another account.');
        }

        const localFloor = extractMaxStaffSequence(store.USERS, store.SEQUENCES?.STAFF || 0);
        const nextSeq = Math.max(pgSeq ?? localFloor + 1, localFloor + 1);
        store.SEQUENCES = { ...(store.SEQUENCES || {}), STAFF: nextSeq };
        const staffCode = formatStaffCode(nextSeq);

        const nowIso = new Date().toISOString();
        const salt = crypto.randomBytes(16).toString('hex');
        const passwordHash = hashPassword(password, salt);

        const newStaff: UserRecord = {
          User_ID: `USR-ST-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
          Staff_Code: staffCode,
          Username: username,
          Full_Name: fullName,
          Phone: mobile10,
          Email: emailCheck.email || undefined,
          Address: address || undefined,
          Joining_Date: joiningDate,
          Designation: designation || 'Sales Executive',
          Role: 'STAFF', // Always forced server-side
          Password_Hash: passwordHash,
          Salt: salt,
          Active: true,
          Created_At: nowIso,
          Updated_At: nowIso,
          Updated_By: req.user?.username || 'owner',
        };
        store.USERS.push(newStaff);
        return {
          newStaff,
          nextStaffCode: formatStaffCode(nextSeq + 1),
        };
      });

      await mirrorStaffUserToPostgres({
        User_ID: created.newStaff.User_ID,
        Staff_Code: created.newStaff.Staff_Code!,
        Username: created.newStaff.Username,
        Full_Name: created.newStaff.Full_Name,
        Phone: created.newStaff.Phone,
        Email: created.newStaff.Email,
        Address: created.newStaff.Address,
        Joining_Date: created.newStaff.Joining_Date,
        Designation: created.newStaff.Designation,
        Password_Hash: created.newStaff.Password_Hash,
        Salt: created.newStaff.Salt,
        Active: true,
        Updated_By: req.user?.username || 'owner',
      });

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'STAFF_CREATED',
        severity: 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: '/api/owner/staff',
        outcome: 'SUCCESS',
        reasonCode: 'CREATED',
        details: {
          staffUserId: created.newStaff.User_ID,
          staffCode: created.newStaff.Staff_Code,
          username: created.newStaff.Username,
        },
      });

      res.status(201).json({
        ok: true,
        staff: toSafeStaffProfile(created.newStaff),
        nextStaffCode: created.nextStaffCode,
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to create Staff account.' });
    }
  });

  // Owner: View Staff Profile, Orders, Sales, Performance, Incentives
  app.get('/api/owner/staff/:id', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    await syncMissingStaffFromPostgres(store);
    const idParam = String(req.params.id || '').trim();
    const staff = store.USERS.find(
      (u) => u.Role === 'STAFF' && (u.User_ID === idParam || String(u.Staff_Code || '').toUpperCase() === idParam.toUpperCase())
    );
    if (!staff) {
      res.status(404).json({ ok: false, error: 'Staff account not found.' });
      return;
    }
    const stats = computeStaffStats(store, staff);
    const payouts = (store.STAFF_INCENTIVE_PAYOUTS || [])
      .filter((p) => p.staffUserId === staff.User_ID)
      .sort((a, b) => String(b.monthKey).localeCompare(String(a.monthKey)));
    res.json({
      ok: true,
      staff: {
        ...toSafeStaffProfile(staff),
        ordersCount: stats.ordersCount,
        pendingOrdersCount: stats.pendingOrdersCount,
        completedOrdersCount: stats.completedOrdersCount,
        invoicesCount: stats.invoicesCount,
        totalSales: stats.totalSales,
      },
      orders: normalizeCanonicalOrderList(stats.ordersForStaff).sort((a, b) =>
        String(b.Date).localeCompare(String(a.Date))
      ),
      sales: [...stats.salesForStaff].sort((a, b) => String(b.Date).localeCompare(String(a.Date))),
      incentives: payouts,
    });
  });

  // Owner: Edit Staff details (Staff ID and Role are immutable)
  app.patch('/api/owner/staff/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const idParam = String(req.params.id || '').trim();
    try {
      const updated = await withStoreTransaction((store) => {
        const staff = store.USERS.find((u) => u.Role === 'STAFF' && u.User_ID === idParam);
        if (!staff) {
          throw new TransactionError(404, 'Staff account not found.');
        }
        if (req.body?.fullName !== undefined) {
          const fullName = String(req.body.fullName).trim().slice(0, 100);
          if (fullName.length < 2) throw new TransactionError(400, 'Full Name must be at least 2 characters.');
          staff.Full_Name = fullName;
        }
        if (req.body?.phone !== undefined || req.body?.mobile !== undefined) {
          const mobile10 = normalizeIndianMobile(req.body.phone ?? req.body.mobile);
          if (!mobile10) throw new TransactionError(400, 'Please enter a valid 10-digit Indian mobile number.');
          const dupPhone = store.USERS.find(
            (u) => u.User_ID !== staff.User_ID && normalizeIndianMobile(u.Phone) === mobile10
          );
          if (dupPhone) throw new TransactionError(409, 'This mobile number is already registered to another account.');
          staff.Phone = mobile10;
        }
        if (req.body?.email !== undefined) {
          const emailCheck = sanitizeOptionalEmail(req.body.email);
          if (!emailCheck.ok) throw new TransactionError(400, emailCheck.error);
          staff.Email = emailCheck.email || undefined;
        }
        if (req.body?.address !== undefined) {
          staff.Address = sanitizeOptionalAddress(req.body.address) || undefined;
        }
        if (req.body?.joiningDate !== undefined) {
          const jd = String(req.body.joiningDate).trim().slice(0, 20);
          if (jd && /^\d{4}-\d{2}-\d{2}$/.test(jd)) staff.Joining_Date = jd;
        }
        if (req.body?.designation !== undefined) {
          staff.Designation = String(req.body.designation).trim().slice(0, 80);
        }
        // Staff_Code and Role are deliberately NEVER modified on edit.
        staff.Updated_At = new Date().toISOString();
        staff.Updated_By = req.user?.username || 'owner';
        return staff;
      });

      await mirrorStaffUserToPostgres({
        User_ID: updated.User_ID,
        Staff_Code: updated.Staff_Code || '',
        Username: updated.Username,
        Full_Name: updated.Full_Name,
        Phone: updated.Phone,
        Email: updated.Email,
        Address: updated.Address,
        Joining_Date: updated.Joining_Date,
        Designation: updated.Designation,
        Password_Hash: updated.Password_Hash,
        Salt: updated.Salt,
        Active: updated.Active,
        Last_Login_At: updated.Last_Login_At,
        Updated_By: updated.Updated_By,
      });

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'STAFF_UPDATED',
        severity: 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: `/api/owner/staff/${idParam}`,
        outcome: 'SUCCESS',
        reasonCode: 'UPDATED',
        details: { staffUserId: updated.User_ID, staffCode: updated.Staff_Code },
      });

      res.json({ ok: true, staff: toSafeStaffProfile(updated) });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update Staff details.' });
    }
  });

  // Owner: Activate / Deactivate Staff (never reuses Staff ID, preserves history)
  app.patch('/api/owner/staff/:id/status', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const idParam = String(req.params.id || '').trim();
    const active = Boolean(req.body?.active);
    try {
      const updated = await withStoreTransaction((store) => {
        const staff = store.USERS.find((u) => u.Role === 'STAFF' && u.User_ID === idParam);
        if (!staff) {
          throw new TransactionError(404, 'Staff account not found.');
        }
        staff.Active = active;
        if (!active) {
          staff.Session_Version = Number(staff.Session_Version || 1) + 1;
        }
        staff.Updated_At = new Date().toISOString();
        staff.Updated_By = req.user?.username || 'owner';
        return staff;
      });
      await updateStaffUserStatusInPostgres(updated.User_ID, updated.Active, req.user?.username || 'owner');
      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: active ? 'STAFF_ACTIVATED' : 'STAFF_DEACTIVATED',
        severity: 'INFO',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: `/api/owner/staff/${idParam}/status`,
        outcome: 'SUCCESS',
        reasonCode: active ? 'ACTIVATED' : 'DEACTIVATED',
        details: { staffUserId: updated.User_ID, staffCode: updated.Staff_Code },
      });
      res.json({ ok: true, staff: toSafeStaffProfile(updated) });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update Staff status.' });
    }
  });

  // Owner: Reset Staff Password
  app.post('/api/owner/staff/:id/reset-password', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const idParam = String(req.params.id || '').trim();
    const newPassword = String(req.body?.newPassword ?? req.body?.password ?? '');
    const confirmPassword =
      req.body?.confirmPassword !== undefined ? String(req.body.confirmPassword) : newPassword;
    if (newPassword.length < 6) {
      res.status(400).json({ ok: false, error: 'New password must be at least 6 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      res.status(400).json({ ok: false, error: 'New password and confirmation do not match.' });
      return;
    }
    try {
      const updated = await withStoreTransaction((store) => {
        const staff = store.USERS.find((u) => u.Role === 'STAFF' && u.User_ID === idParam);
        if (!staff) {
          throw new TransactionError(404, 'Staff account not found.');
        }
        const salt = crypto.randomBytes(16).toString('hex');
        staff.Salt = salt;
        staff.Password_Hash = hashPassword(newPassword, salt);
        staff.Password_Changed_At = new Date().toISOString();
        staff.Session_Version = Number(staff.Session_Version || 1) + 1;
        staff.Updated_At = staff.Password_Changed_At;
        staff.Updated_By = req.user?.username || 'owner';
        return staff;
      });
      await updateStaffPasswordInPostgres(
        updated.User_ID,
        updated.Password_Hash,
        updated.Salt,
        req.user?.username || 'owner'
      );
      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'STAFF_PASSWORD_RESET',
        severity: 'WARN',
        actorUserId: req.user?.userId,
        actorUsername: req.user?.username,
        actorRole: req.user?.role,
        ipAddress: String(req.ip || ''),
        endpoint: `/api/owner/staff/${idParam}/reset-password`,
        outcome: 'SUCCESS',
        reasonCode: 'PASSWORD_RESET',
        details: { staffUserId: updated.User_ID, staffCode: updated.Staff_Code },
      });
      res.json({ ok: true, staff: toSafeStaffProfile(updated) });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to reset Staff password.' });
    }
  });

  // Owner: Staff-wise Performance Reports (Daily / Monthly / Custom range)
  const buildStaffReportRows = async (req: Request) => {
    const store = loadStore();
    const staffUsers = await syncMissingStaffFromPostgres(store);
    const staffFilter = String(req.query.staffId || '').trim();
    const dateOpts = {
      preset: req.query.preset ? String(req.query.preset) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      month: req.query.month ? String(req.query.month) : undefined,
      year: req.query.year ? String(req.query.year) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
    };
    const rows = staffUsers
      .filter((u) => !staffFilter || u.User_ID === staffFilter || u.Staff_Code === staffFilter)
      .map((u) => {
        const stats = computeStaffStats(store, u, dateOpts);
        return {
          staffUserId: u.User_ID,
          staffCode: u.Staff_Code || '',
          staffName: u.Full_Name,
          username: u.Username,
          active: u.Active !== false,
          ordersCount: stats.ordersCount,
          pendingOrdersCount: stats.pendingOrdersCount,
          completedOrdersCount: stats.completedOrdersCount,
          cancelledOrdersCount: stats.cancelledOrdersCount,
          invoicesCount: stats.invoicesCount,
          totalSales: stats.totalSales,
        };
      })
      .sort((a, b) => b.totalSales - a.totalSales || a.staffCode.localeCompare(b.staffCode));
    return { rows, totals: {
      ordersCount: rows.reduce((acc, r) => acc + r.ordersCount, 0),
      pendingOrdersCount: rows.reduce((acc, r) => acc + r.pendingOrdersCount, 0),
      completedOrdersCount: rows.reduce((acc, r) => acc + r.completedOrdersCount, 0),
      cancelledOrdersCount: rows.reduce((acc, r) => acc + r.cancelledOrdersCount, 0),
      invoicesCount: rows.reduce((acc, r) => acc + r.invoicesCount, 0),
      totalSales: Number(rows.reduce((acc, r) => acc + r.totalSales, 0).toFixed(2)),
    }};
  };

  app.get('/api/owner/staff-reports', requireAuth(['OWNER']), async (req, res) => {
    const { rows, totals } = await buildStaffReportRows(req);
    res.json({ ok: true, rows, totals });
  });

  app.get('/api/owner/staff-reports/export', requireAuth(['OWNER']), async (req, res) => {
    const { rows } = await buildStaffReportRows(req);
    const csv = buildStaffReportsCsv(rows);
    const stamp = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kms-staff-report-${stamp}.csv"`);
    res.send(csv);
  });

  // Owner: Optional Staff Incentive Config (disabled by default)
  app.get('/api/owner/staff-incentives/config', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({ ok: true, config: getStaffIncentiveConfig(store) });
  });

  app.put('/api/owner/staff-incentives/config', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const nowIso = new Date().toISOString();
    const cfg = await withStoreTransaction((store) => {
      const normalized = normalizeStaffIncentiveConfig({
        enabled: req.body?.enabled,
        fixedPerInvoice: req.body?.fixedPerInvoice,
        salesPercent: req.body?.salesPercent,
        monthlySalesTarget: req.body?.monthlySalesTarget,
        targetAchievementBonus: req.body?.targetAchievementBonus,
        updatedBy: req.user?.username || 'owner',
        updatedAt: nowIso,
      });
      store.STAFF_INCENTIVE_CONFIG = normalized;
      return normalized;
    });
    await mirrorStaffIncentiveConfigToPostgres(cfg);
    res.json({ ok: true, config: cfg });
  });

  app.get('/api/owner/staff-incentives/summary', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const staffUsers = await syncMissingStaffFromPostgres(store);
    const monthKey = /^\d{4}-\d{2}$/.test(String(req.query.month || ''))
      ? String(req.query.month)
      : new Date().toISOString().slice(0, 7);
    const config = getStaffIncentiveConfig(store);
    const payouts = store.STAFF_INCENTIVE_PAYOUTS || [];

    const summary = staffUsers.map((u) => {
      const stats = computeStaffStats(store, u, { month: monthKey });
      const calc = computeStaffIncentiveForRow(config, stats.invoicesCount, stats.totalSales);
      const existing = payouts.find((p) => p.staffUserId === u.User_ID && p.monthKey === monthKey);
      return {
        monthKey,
        staffUserId: u.User_ID,
        staffCode: u.Staff_Code || '',
        staffName: u.Full_Name,
        invoiceCount: stats.invoicesCount,
        totalSales: stats.totalSales,
        ...calc,
        approvalStatus: existing ? existing.status : ('NOT_REQUESTED' as const),
        ...(existing ? { approvalId: existing.approvalId, approvedBy: existing.approvedBy, approvedAt: existing.approvedAt } : {}),
      };
    });

    res.json({ ok: true, monthKey, config, summary });
  });

  app.post('/api/owner/staff-incentives/approve', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const staffUserId = String(req.body?.staffUserId || '').trim();
    const monthKey = /^\d{4}-\d{2}$/.test(String(req.body?.monthKey || ''))
      ? String(req.body.monthKey)
      : new Date().toISOString().slice(0, 7);
    const action = String(req.body?.action || 'APPROVE').trim().toUpperCase();
    const notes = String(req.body?.notes || '').trim().slice(0, 300);

    if (!staffUserId || !['APPROVE', 'REJECT', 'PAID'].includes(action)) {
      res.status(400).json({ ok: false, error: 'Valid staffUserId and action (APPROVE, REJECT, PAID) required.' });
      return;
    }

    try {
      const record = await withStoreTransaction((store) => {
        const config = getStaffIncentiveConfig(store);
        if (!config.enabled && action === 'APPROVE') {
          throw new TransactionError(400, 'Staff incentive system is currently disabled. Enable it first.');
        }
        const staff = store.USERS.find((u) => u.Role === 'STAFF' && u.User_ID === staffUserId);
        if (!staff) {
          throw new TransactionError(404, 'Staff account not found.');
        }
        const stats = computeStaffStats(store, staff, { month: monthKey });
        const calc = computeStaffIncentiveForRow(config, stats.invoicesCount, stats.totalSales);
        const nowIso = new Date().toISOString();
        const existingList = store.STAFF_INCENTIVE_PAYOUTS || [];
        let existing = existingList.find((p) => p.staffUserId === staffUserId && p.monthKey === monthKey);
        const status: StaffIncentiveApprovalShape['status'] =
          action === 'REJECT' ? 'REJECTED' : action === 'PAID' ? 'PAID' : 'APPROVED';
        if (!existing) {
          existing = {
            approvalId: `SINC-${monthKey}-${staff.Staff_Code || staff.User_ID}`,
            monthKey,
            staffUserId: staff.User_ID,
            staffCode: staff.Staff_Code || '',
            staffName: staff.Full_Name,
            invoiceCount: stats.invoicesCount,
            totalSales: stats.totalSales,
            fixedAmount: calc.fixedAmount,
            percentAmount: calc.percentAmount,
            targetBonusAmount: calc.targetBonusAmount,
            totalIncentiveAmount: calc.totalIncentiveAmount,
            status,
            approvedBy: req.user?.username || 'owner',
            approvedAt: nowIso,
            notes,
            updatedAt: nowIso,
          };
          existingList.push(existing);
        } else {
          existing.invoiceCount = stats.invoicesCount;
          existing.totalSales = stats.totalSales;
          existing.fixedAmount = calc.fixedAmount;
          existing.percentAmount = calc.percentAmount;
          existing.targetBonusAmount = calc.targetBonusAmount;
          existing.totalIncentiveAmount = calc.totalIncentiveAmount;
          existing.status = status;
          existing.approvedBy = req.user?.username || 'owner';
          existing.approvedAt = nowIso;
          existing.notes = notes || existing.notes;
          existing.updatedAt = nowIso;
        }
        store.STAFF_INCENTIVE_PAYOUTS = existingList;
        return existing;
      });
      await mirrorStaffIncentiveApprovalToPostgres(record);
      res.json({ ok: true, payout: record });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update incentive approval.' });
    }
  });

  /* ---------- DEDICATED STAFF PORTAL ENDPOINTS ---------- */

  // Public Staff Login: accepts Username, Staff ID (KMS-ST-XXX), or 10-digit Mobile + Password (STRICTLY Role === 'STAFF')
  const handleDedicatedStaffLogin = async (req: Request, res: Response) => {
    if (!isAllowedCookieOrigin(req)) {
      res.status(403).json({ ok: false, error: 'Cross-origin login request blocked.' });
      return;
    }
    const rawIdentifier = cleanAuthInput(
      req.body?.username ??
        req.body?.identifier ??
        req.body?.staffId ??
        req.body?.staffCode ??
        req.body?.mobile ??
        req.body?.phone ??
        req.body?.loginId
    );
    const password = String(req.body?.password ?? '');
    const identifierKind: 'username' | 'phone' | 'unknown' = isAuthPhoneInput(rawIdentifier)
      ? 'phone'
      : rawIdentifier
        ? 'username'
        : 'unknown';

    if (!rawIdentifier || !password) {
      logServerAuthDiagnostic('warn', {
        endpoint: req.path || '/api/staff/login',
        outcome: 'REJECTED',
        reasonCode: 'MISSING_CREDENTIALS',
        credentialSource: 'NONE',
        expectedRole: 'STAFF',
        identifierKind,
      });
      res.status(400).json({
        ok: false,
        error: 'Username, Staff ID, or 10-digit mobile number and password are required.',
      });
      return;
    }

    const store = loadStore();
    await syncMissingStaffFromPostgres(store).catch(() => store.USERS.filter((u) => u.Role === 'STAFF'));

    const matching = store.USERS.filter(
      (u) => u.Role === 'STAFF' && matchesAuthIdentifier(u, rawIdentifier)
    );
    let verifiedStaff: UserRecord | undefined;
    let verifiedInactiveStaff: UserRecord | undefined;

    if (matching.length === 0) {
      verifyPassword(password, DUMMY_PASSWORD_SALT, DUMMY_PASSWORD_HASH);
    } else {
      for (const candidate of matching) {
        if (verifyPassword(password, candidate.Salt, candidate.Password_Hash)) {
          if (candidate.Active) {
            verifiedStaff = candidate;
            break;
          }
          if (!verifiedInactiveStaff) {
            verifiedInactiveStaff = candidate;
          }
        }
      }
      if (!verifiedStaff && verifiedInactiveStaff) {
        verifiedStaff = verifiedInactiveStaff;
      }
    }

    if (!verifiedStaff) {
      logServerAuthDiagnostic('warn', {
        endpoint: req.path || '/api/staff/login',
        outcome: 'REJECTED',
        reasonCode: 'INVALID_CREDENTIALS',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'STAFF',
        identifierKind,
        localCandidates: matching.length,
      });
      res.status(401).json({ ok: false, error: 'Invalid Staff credentials.' });
      return;
    }

    if (!verifiedStaff.Active) {
      logServerAuthDiagnostic('warn', {
        endpoint: req.path || '/api/staff/login',
        outcome: 'REJECTED',
        reasonCode: 'STAFF_INACTIVE',
        credentialSource: 'LOCAL_STORE',
        expectedRole: 'STAFF',
        identifierKind,
        localCandidates: matching.length,
      });
      res.status(403).json({
        ok: false,
        error: 'Your Staff account has been deactivated. Please contact the Owner.',
      });
      return;
    }

    const lastLoginAt = new Date().toISOString();
    try {
      const updated = await withStoreTransaction((txStore) => {
        const target = txStore.USERS.find((u) => u.User_ID === verifiedStaff!.User_ID && u.Role === 'STAFF');
        if (target) {
          target.Last_Login_At = lastLoginAt;
          return target;
        }
        return null;
      });
      if (updated) {
        verifiedStaff = updated;
      }
    } catch {
      verifiedStaff.Last_Login_At = lastLoginAt;
      saveStore(store);
    }

    void mirrorStaffUserToPostgres({
      User_ID: verifiedStaff.User_ID,
      Staff_Code: verifiedStaff.Staff_Code || '',
      Username: verifiedStaff.Username,
      Full_Name: verifiedStaff.Full_Name,
      Phone: verifiedStaff.Phone,
      Email: verifiedStaff.Email,
      Address: verifiedStaff.Address,
      Joining_Date: verifiedStaff.Joining_Date,
      Designation: verifiedStaff.Designation,
      Password_Hash: verifiedStaff.Password_Hash,
      Salt: verifiedStaff.Salt,
      Active: true,
      Last_Login_At: verifiedStaff.Last_Login_At,
      Updated_By: verifiedStaff.Updated_By,
    });

    const priorAuth = extractRequestAuth(req);
    if (priorAuth.token) {
      revokeToken(priorAuth.token);
    }

    const payload: SessionPayload = {
      jti: crypto.randomUUID(),
      userId: verifiedStaff.User_ID,
      username: verifiedStaff.Username,
      fullName: verifiedStaff.Full_Name,
      role: 'STAFF',
      staffCode: verifiedStaff.Staff_Code,
      sessionVersion: Number(verifiedStaff.Session_Version || 1),
      exp: Date.now() + SESSION_TTL_MS,
    };
    const token = signToken(payload);
    setSessionCookie(req, res, token);

    logServerAuthDiagnostic('info', {
      endpoint: req.path || '/api/staff/login',
      outcome: 'SUCCESS',
      reasonCode: 'OK',
      credentialSource: 'LOCAL_STORE',
      expectedRole: 'STAFF',
      identifierKind,
      localCandidates: matching.length,
    });

    res.json({
      ok: true,
      token,
      csrfToken: computeCsrfToken(payload.jti),
      user: {
        userId: verifiedStaff.User_ID,
        username: verifiedStaff.Username,
        fullName: verifiedStaff.Full_Name,
        role: 'STAFF',
        staffCode: verifiedStaff.Staff_Code || '',
      },
    });
  };

  app.post('/api/staff/login', handleDedicatedStaffLogin);
  app.post('/api/staff/auth/login', handleDedicatedStaffLogin);
  app.post('/api/auth/staff/login', handleDedicatedStaffLogin);
  app.post('/api/auth/staff-login', handleDedicatedStaffLogin);

  app.get('/api/staff/me', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const staff = store.USERS.find((u) => u.User_ID === req.user!.userId && u.Role === 'STAFF');
    if (!staff) {
      res.status(404).json({ ok: false, error: 'Staff profile not found.' });
      return;
    }
    res.json({ ok: true, profile: toSafeStaffProfile(staff) });
  });

  app.get('/api/staff/dashboard', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const staff = store.USERS.find((u) => u.User_ID === req.user!.userId && u.Role === 'STAFF');
    if (!staff) {
      res.status(404).json({ ok: false, error: 'Staff account not found.' });
      return;
    }
    const todayStats = computeStaffStats(store, staff, { preset: 'today' });
    const monthStats = computeStaffStats(store, staff, { preset: 'month' });
    const allStats = computeStaffStats(store, staff);
    const incentiveConfig = getStaffIncentiveConfig(store);
    const approvedIncentivesTotal = Number(
      (store.STAFF_INCENTIVE_PAYOUTS || [])
        .filter((p) => p.staffUserId === staff.User_ID && (p.status === 'APPROVED' || p.status === 'PAID'))
        .reduce((acc, p) => acc + Number(p.totalIncentiveAmount || 0), 0)
        .toFixed(2)
    );
    res.json({
      ok: true,
      profile: toSafeStaffProfile(staff),
      kpis: {
        todaySales: todayStats.totalSales,
        todayInvoiceCount: todayStats.invoicesCount,
        todayOrders: todayStats.ordersCount,
        pendingOrders: allStats.pendingOrdersCount,
        monthlySales: monthStats.totalSales,
        monthlyOrderCount: monthStats.ordersCount,
        incentivesEnabled: incentiveConfig.enabled,
        approvedIncentivesTotal,
      },
    });
  });

  // Staff Product Search & Stock View (ZERO Purchase_Price, Mechanic_Price, cost, margin, profit)
  app.get('/api/staff/products', requireAuth(['STAFF']), (req, res) => {
    const store = loadStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const category = String(req.query.category || '').trim().toLowerCase();
    const filtered = store.PRODUCTS.filter((p) => {
      if (category && category !== 'all' && String(p.Category || '').toLowerCase() !== category) {
        return false;
      }
      if (!q) return true;
      return (
        p.Product_Name.toLowerCase().includes(q) ||
        p.SKU.toLowerCase().includes(q) ||
        String(p.Category || '').toLowerCase().includes(q) ||
        String(p.Brand || '').toLowerCase().includes(q)
      );
    }).slice(0, 500);

    const products = filtered.map((p) =>
      toSafeStaffProduct(p, computeAvailability(p.Current_Stock, p.Minimum_Stock ?? 0, p.Status))
    );
    const categories = Array.from(new Set(store.PRODUCTS.map((p) => p.Category).filter(Boolean))).sort();
    res.json({ ok: true, products, categories });
  });

  // Staff Customer Listing (safe minimal fields for selection)
  app.get('/api/staff/customers', requireAuth(['STAFF']), async (req, res) => {
    const store = loadStore();
    const q = String(req.query.q || '').trim().toLowerCase();
    const unified = await getUnifiedCustomers(store);
    const customers = unified
      .filter((c) => {
        if (!q) return true;
        return (
          c.Full_Name.toLowerCase().includes(q) ||
          String(c.Customer_Code || '').toLowerCase().includes(q) ||
          String(c.Phone || '').toLowerCase().includes(q)
        );
      })
      .slice(0, 200)
      .map((c) => ({
        User_ID: c.User_ID,
        Customer_Code: c.Customer_Code || '',
        Full_Name: c.Full_Name,
        Phone: c.Phone || '',
        Email: c.Email || '',
        Address: c.Address || '',
        Verification_Status: c.Verification_Status || 'UNVERIFIED',
        Active: c.Active !== false,
        Created_At: c.Created_At || '',
      }));
    res.json({ ok: true, customers });
  });

  // Staff Customer Registration (reuses existing Customer ID generator & manual WhatsApp UNVERIFIED policy; NO delete route)
  app.post('/api/staff/customers', requireAuth(['STAFF']), async (req: AuthenticatedRequest, res) => {
    const fullName = String(req.body?.fullName ?? req.body?.name ?? '').trim().slice(0, 80);
    const mobile10 = normalizeIndianMobile(req.body?.mobile ?? req.body?.phone);
    const emailCheck = sanitizeOptionalEmail(req.body?.email);
    const address = sanitizeOptionalAddress(req.body?.address);
    const rawPassword = String(req.body?.password ?? '');

    if (fullName.length < 2) {
      res.status(400).json({ ok: false, error: 'Customer Name must be at least 2 characters.' });
      return;
    }
    if (!mobile10) {
      res.status(400).json({ ok: false, error: 'Please enter a valid 10-digit Indian mobile number.' });
      return;
    }
    if (!emailCheck.ok) {
      res.status(400).json({ ok: false, error: emailCheck.error });
      return;
    }

    try {
      const pgExisting = await listCustomerUsersFromPostgres();
      const pgCodeUsers: UserRecord[] = pgExisting
        .filter((u) => Boolean(u.customerCode))
        .map((u) => ({
          User_ID: u.userId,
          Username: u.username,
          Full_Name: u.fullName,
          Phone: u.phone,
          Role: 'CUSTOMER' as const,
          Customer_Code: u.customerCode || undefined,
          Password_Hash: '',
          Salt: '',
          Active: u.active !== false,
          Created_At: u.createdAt?.toISOString() || '',
        }));

      const created = await withStoreTransaction((store) => {
        const dupLocal = store.USERS.find(
          (u) =>
            (u.Role === 'CUSTOMER' || u.Active) &&
            (normalizeIndianMobile(u.Phone) === mobile10 || cleanAuthInput(u.Username).toLowerCase() === mobile10)
        );
        const dupPg = pgExisting.find(
          (u) => normalizeIndianMobile(u.phone) === mobile10 || cleanAuthInput(u.username).toLowerCase() === mobile10
        );
        if (dupLocal || dupPg) {
          throw new TransactionError(409, 'A customer with this mobile number already exists.');
        }

        const customerCode = generateNextCustomerCode([...store.USERS, ...pgCodeUsers]);
        const nowIso = new Date().toISOString();
        const userId = `USR-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`;
        const salt = crypto.randomBytes(16).toString('hex');
        const effectivePassword = rawPassword.length >= 6 ? rawPassword : crypto.randomBytes(8).toString('hex');

        const newCustomer: UserRecord = {
          User_ID: userId,
          Username: mobile10,
          Full_Name: fullName,
          Phone: mobile10,
          Role: 'CUSTOMER',
          Customer_Code: customerCode,
          Email: emailCheck.email || undefined,
          Address: address || undefined,
          Phone_Verified: false,
          Verification_Status: 'UNVERIFIED',
          Password_Hash: hashPassword(effectivePassword, salt),
          Salt: salt,
          Active: true,
          Created_At: nowIso,
          Updated_At: nowIso,
          Updated_By: req.user?.staffCode || req.user?.username || 'staff',
        };
        store.USERS.push(newCustomer);

        const auditEntry: CustomerVerificationAuditRecord = {
          auditId: `VAUD-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          customerId: userId,
          customerCode,
          customerName: fullName,
          customerPhone: mobile10,
          action: 'REGISTERED_UNVERIFIED',
          newStatus: 'UNVERIFIED',
          actorRole: 'CUSTOMER',
          actorUsername: req.user?.username || 'staff',
          note: `Registered by Staff ${req.user?.staffCode || req.user?.username || ''}. Pending Owner verification.`,
          createdAt: nowIso,
        };
        store.VERIFICATION_AUDIT_LOGS = [auditEntry, ...(store.VERIFICATION_AUDIT_LOGS || [])].slice(0, 1000);
        return newCustomer;
      });

      await mirrorCustomerUserToPostgres(created);
      res.status(201).json({
        ok: true,
        customer: {
          User_ID: created.User_ID,
          Customer_Code: created.Customer_Code || '',
          Full_Name: created.Full_Name,
          Phone: created.Phone,
          Email: created.Email || '',
          Address: created.Address || '',
          Verification_Status: 'UNVERIFIED',
          Active: true,
          Created_At: created.Created_At,
        },
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to register customer.' });
    }
  });

  // Staff Orders (strictly scoped to own orders; physical stock is NOT reduced on creation)
  app.get('/api/staff/orders', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const statusFilter = String(req.query.status || '').trim().toUpperCase();
    const dateOpts = {
      preset: req.query.preset ? String(req.query.preset) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      month: req.query.month ? String(req.query.month) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
    };
    const hasDate = Boolean(dateOpts.preset || dateOpts.date || dateOpts.month || dateOpts.from || dateOpts.to);
    const list = normalizeCanonicalOrderList(store.ORDERS)
      .filter((o) => {
        if (!isStaffResponsibleForOrder(o, { User_ID: req.user!.userId })) return false;
        if (statusFilter && statusFilter !== 'ALL' && o.Status !== statusFilter) return false;
        if (hasDate && !matchesDateRangeFilter(o.Date, dateOpts)) return false;
        return true;
      })
      .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    res.json({ ok: true, orders: list });
  });

  app.post('/api/staff/orders', requireAuth(['STAFF']), async (req: AuthenticatedRequest, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ ok: false, error: 'Add at least one product to the order.' });
      return;
    }
    const customerId = String(req.body?.customerId || req.body?.buyerUserId || '').trim();
    const customerNameInput = String(req.body?.customerName || req.body?.buyerName || '').trim().slice(0, 100);
    const customerPhoneInput = String(req.body?.customerPhone || req.body?.contactPhone || '').trim().slice(0, 30);
    const notes = String(req.body?.notes || '').trim().slice(0, 500);
    const gstEnabled = Boolean(req.body?.gstEnabled);
    const gstRatePct = gstEnabled
      ? Math.max(0, Math.min(28, Number(req.body?.gstRatePct ?? 18)))
      : 0;
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim().slice(0, 120);

    try {
      const preStore = loadStore();
      const floor = extractMaxOrderSequence(preStore.ORDERS, preStore.SEQUENCES?.ORDER || 0);
      const pgSeq = await allocateNextSequenceFromPostgres('ORDER', floor);

      const createdOrder = await withStoreTransaction((store) => {
        if (idempotencyKey) {
          const duplicate = store.ORDERS.find(
            (o) => o.Idempotency_Key === idempotencyKey && o.Staff_User_ID === req.user!.userId
          );
          if (duplicate) {
            throw new TransactionError(409, `Duplicate order submission prevented (${duplicate.Order_No}).`);
          }
        }
        const staff = store.USERS.find((u) => u.User_ID === req.user!.userId && u.Role === 'STAFF' && u.Active);
        if (!staff) {
          throw new TransactionError(401, 'Staff account is inactive.');
        }

        const linkedCustomer = customerId
          ? store.USERS.find((u) => u.User_ID === customerId && u.Role === 'CUSTOMER')
          : undefined;
        const resolvedName = linkedCustomer?.Full_Name || customerNameInput || 'Walk-in Customer';
        const resolvedPhone = linkedCustomer?.Phone || customerPhoneInput || '';

        const items: OrderRequestItem[] = [];
        let subtotal = 0;
        let totalQty = 0;

        for (const raw of rawItems) {
          const productId = String(raw?.productId || raw?.Product_ID || '').trim();
          const qty = Math.floor(Number(raw?.quantity ?? raw?.Quantity ?? 0));
          if (!productId || !Number.isFinite(qty) || qty <= 0) {
            throw new TransactionError(400, 'Each order item requires a valid product and quantity greater than 0.');
          }
          const product = store.PRODUCTS.find((p) => p.Product_ID === productId);
          if (!product) {
            throw new TransactionError(404, `Product not found (${productId}).`);
          }
          const avail = Math.max(0, Math.floor(Number(product.Current_Stock || 0)));
          if (avail <= 0 || qty > avail) {
            throw new TransactionError(
              400,
              `Insufficient stock for ${product.Product_Name}. Available: ${avail}, Requested: ${qty}.`
            );
          }
          // Server-derived permitted Retail Price (never Purchase_Price or Mechanic_Price)
          const unitPrice = roundCurrency(Number(product.Retail_Price || product.MRP || 0), 2);
          const lineTotal = roundCurrency(unitPrice * qty, 2);
          subtotal += lineTotal;
          totalQty += qty;
          items.push({
            Product_ID: product.Product_ID,
            Product_Name: product.Product_Name,
            SKU: product.SKU,
            Quantity: qty,
            Unit_Price: unitPrice,
            Line_Total: lineTotal,
          });
        }

        subtotal = roundCurrency(subtotal, 2);
        const gstAmount = gstEnabled ? roundCurrency((subtotal * gstRatePct) / 100, 2) : 0;
        const totalAmount = roundCurrency(subtotal + gstAmount, 2);

        const localFloor = extractMaxOrderSequence(store.ORDERS, store.SEQUENCES?.ORDER || 0);
        const nextSeq = Math.max(pgSeq ?? localFloor + 1, localFloor + 1);
        store.SEQUENCES = { ...(store.SEQUENCES || {}), ORDER: nextSeq };
        const orderNo = formatOrderCode(nextSeq);
        const nowIso = new Date().toISOString();

        const order: OrderRequestRecord = {
          Order_ID: orderNo,
          Order_No: orderNo,
          Date: nowIso,
          Buyer_Type: 'CUSTOMER',
          Buyer_Name: resolvedName,
          Contact_Phone: resolvedPhone,
          Buyer_User_ID: linkedCustomer?.User_ID || '',
          Customer_Code: linkedCustomer?.Customer_Code || undefined,
          Request_Kind: 'ORDER',
          Notes: notes,
          Items: items,
          Total_Qty: totalQty,
          Subtotal: subtotal,
          Gst_Amount: gstAmount,
          Gst_Enabled: gstEnabled,
          Total_Amount: totalAmount,
          Estimated_Points: calculatePoints(totalAmount, store.SETTINGS.customerPointsPer100),
          Status: 'PENDING',
          Staff_User_ID: staff.User_ID,
          Staff_Code: staff.Staff_Code || '',
          Staff_Name: staff.Full_Name,
          ...(idempotencyKey ? { Idempotency_Key: idempotencyKey } : {}),
          Updated_At: nowIso,
        };
        // IMPORTANT: Do NOT deduct physical stock on order creation.
        store.ORDERS.unshift(order);
        return order;
      });

      const canonicalCreated = normalizeCanonicalOrderRecord(createdOrder) || createdOrder;
      await mirrorOrderToPostgres(canonicalCreated);
      res.status(201).json({ ok: true, order: canonicalCreated });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to create customer order.' });
    }
  });

  app.patch('/api/staff/orders/:id', requireAuth(['STAFF']), async (req: AuthenticatedRequest, res) => {
    const orderId = String(req.params.id || '').trim();
    const nextStatus = String(req.body?.status || '').trim().toUpperCase() as StaffOrderStatus;
    if (!ALLOWED_STAFF_ORDER_STATUSES.includes(nextStatus)) {
      res.status(400).json({
        ok: false,
        error: `Invalid status. Allowed: ${ALLOWED_STAFF_ORDER_STATUSES.join(', ')}`,
      });
      return;
    }
    try {
      const updated = await withStoreTransaction((store) => {
        const order = store.ORDERS.find((o) => o && (o.Order_ID === orderId || o.Order_No === orderId));
        if (!order) {
          throw new TransactionError(404, 'Order not found.');
        }
        if (!isStaffResponsibleForOrder(order, { User_ID: req.user!.userId })) {
          throw new TransactionError(403, 'You can only update orders created by your Staff account.');
        }
        if (nextStatus === 'CONFIRMED') {
          for (const item of order.Items || []) {
            const p = store.PRODUCTS.find((prod) => prod.Product_ID === item.Product_ID);
            if (!p || Number(p.Current_Stock || 0) < Number(item.Quantity || 0)) {
              throw new TransactionError(
                400,
                `Insufficient stock to confirm ${item.Product_Name}. Available: ${p ? Math.max(0, Number(p.Current_Stock || 0)) : 0}.`
              );
            }
          }
        }
        order.Status = nextStatus;
        order.Updated_At = new Date().toISOString();
        return normalizeCanonicalOrderRecord(order) || order;
      });
      await mirrorOrderToPostgres(updated);
      res.json({ ok: true, order: updated });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update order status.' });
    }
  });

  // Staff Sales History & Invoice Creation (strictly scoped to own invoices; ZERO Purchase_Price leak)
  app.get('/api/staff/sales', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const dateOpts = {
      preset: req.query.preset ? String(req.query.preset) : undefined,
      date: req.query.date ? String(req.query.date) : undefined,
      month: req.query.month ? String(req.query.month) : undefined,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
    };
    const hasDate = Boolean(dateOpts.preset || dateOpts.date || dateOpts.month || dateOpts.from || dateOpts.to);
    const sales = store.SALES.filter((s) => {
      if (!isStaffResponsibleForSale(s, { User_ID: req.user!.userId, Username: req.user!.username })) {
        return false;
      }
      if (hasDate && !matchesDateRangeFilter(s.Date, dateOpts)) return false;
      return true;
    })
      .sort((a, b) => String(b.Date).localeCompare(String(a.Date)))
      .map(toSafeStaffSale);

    const saleIds = new Set(sales.map((s) => s.Sale_ID));
    const saleItems = store.SALE_ITEMS.filter((it) => saleIds.has(it.Sale_ID));
    res.json({ ok: true, sales, saleItems });
  });

  app.post('/api/staff/sales', requireAuth(['STAFF']), async (req: AuthenticatedRequest, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ ok: false, error: 'Add at least one item to create a sales invoice.' });
      return;
    }
    const idempotencyKey = String(req.body?.idempotencyKey || '').trim().slice(0, 120);
    const gstEnabled = Boolean(req.body?.gstEnabled);
    const gstRatePct = gstEnabled
      ? Math.max(0, Math.min(28, Number(req.body?.gstRatePct ?? 18)))
      : 0;
    const paymentMode = String(req.body?.paymentMode || 'CASH').trim().toUpperCase();
    const orderId = req.body?.orderId ? String(req.body.orderId).trim() : undefined;

    try {
      const txResult = await withStoreTransaction((store) => {
        if (idempotencyKey) {
          const dup = store.SALES.find(
            (s) => s.Idempotency_Key === idempotencyKey && s.Staff_User_ID === req.user!.userId
          );
          if (dup) {
            throw new TransactionError(409, `Duplicate invoice submission prevented (${dup.Invoice_No}).`);
          }
        }
        const staff = store.USERS.find((u) => u.User_ID === req.user!.userId && u.Role === 'STAFF' && u.Active);
        if (!staff) {
          throw new TransactionError(401, 'Staff account is inactive.');
        }

        // If converting from an order, verify ownership
        if (orderId) {
          const linkedOrder = store.ORDERS.find((o) => o.Order_ID === orderId || o.Order_No === orderId);
          if (!linkedOrder) {
            throw new TransactionError(404, 'Referenced order not found.');
          }
          if (!isStaffResponsibleForOrder(linkedOrder, { User_ID: staff.User_ID })) {
            throw new TransactionError(403, 'You can only invoice orders created by your Staff account.');
          }
        }

        // Validate every line server-side: never permit selling below Purchase_Price WITHOUT leaking Purchase_Price!
        const validatedItems = rawItems.map((raw: Record<string, unknown>) => {
          const productId = String(raw?.productId || raw?.Product_ID || '').trim();
          const qty = Math.floor(Number(raw?.quantity ?? raw?.Quantity ?? 0));
          const product = store.PRODUCTS.find((p) => p.Product_ID === productId);
          if (!product) {
            throw new TransactionError(404, 'Selected product was not found.');
          }
          if (!Number.isFinite(qty) || qty <= 0) {
            throw new TransactionError(400, `Quantity for ${product.Product_Name} must be greater than 0.`);
          }
          const requestedUnit =
            raw?.unitPrice !== undefined && Number.isFinite(Number(raw.unitPrice)) && Number(raw.unitPrice) > 0
              ? roundCurrency(Number(raw.unitPrice), 2)
              : roundCurrency(Number(product.Retail_Price || product.MRP || 0), 2);
          const purchaseFloor = Number(product.Purchase_Price || 0);
          if (purchaseFloor > 0 && requestedUnit < purchaseFloor) {
            throw new TransactionError(
              400,
              `Unit price for ${product.Product_Name} is below the permitted minimum selling price.`
            );
          }
          return {
            ...raw,
            productId: product.Product_ID,
            quantity: qty,
            unitPrice: requestedUnit,
          };
        });

        const buyerUserId = req.body?.buyerUserId ? String(req.body.buyerUserId).trim() : undefined;
        const buyerCustomer = buyerUserId
          ? store.USERS.find((u) => u.User_ID === buyerUserId && u.Role === 'CUSTOMER')
          : undefined;

        const saleTx = executeSaleTransaction(store, {
          items: validatedItems,
          buyerType: 'CUSTOMER',
          buyerName: req.body?.buyerName ? String(req.body.buyerName).trim() : buyerCustomer?.Full_Name,
          buyerUserId: buyerCustomer?.User_ID,
          buyerPhone: req.body?.buyerPhone ? String(req.body.buyerPhone).trim() : buyerCustomer?.Phone,
          paymentMode,
          saleDate: req.body?.saleDate ? String(req.body.saleDate) : undefined,
          orderId,
          status: 'FINALIZED',
          performedBy: staff.Username,
        });

        const gstAmount = gstEnabled ? roundCurrency((saleTx.sale.Subtotal * gstRatePct) / 100, 2) : 0;
        if (gstEnabled && gstAmount > 0) {
          saleTx.sale.Gst_Amount = gstAmount;
          saleTx.sale.Gst_Enabled = true;
          saleTx.sale.Total_Amount = roundCurrency(saleTx.sale.Subtotal + gstAmount, 2);
        }
        saleTx.sale.Staff_User_ID = staff.User_ID;
        saleTx.sale.Staff_Code = staff.Staff_Code || '';
        saleTx.sale.Staff_Name = staff.Full_Name;
        saleTx.sale.Customer_Code = buyerCustomer?.Customer_Code || undefined;
        if (idempotencyKey) {
          saleTx.sale.Idempotency_Key = idempotencyKey;
        }
        const linkedOrder = orderId
          ? store.ORDERS.find((o) => o && (o.Order_ID === orderId || o.Order_No === orderId))
          : undefined;
        if (linkedOrder) {
          linkedOrder.Updated_At = new Date().toISOString();
        }
        return { saleTx, linkedOrder: linkedOrder ? normalizeCanonicalOrderRecord(linkedOrder) : undefined };
      });

      await mirrorSaleToPostgres(txResult.saleTx.sale, txResult.saleTx.saleItems);
      if (txResult.linkedOrder) {
        await mirrorOrderToPostgres(txResult.linkedOrder);
      }
      res.status(201).json({
        ok: true,
        sale: toSafeStaffSale(txResult.saleTx.sale),
        saleItems: txResult.saleTx.saleItems,
        ...(txResult.linkedOrder ? { convertedOrder: txResult.linkedOrder } : {}),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to create sales invoice.' });
    }
  });

  // Staff: View ONLY own approved/paid incentives
  app.get('/api/staff/incentives', requireAuth(['STAFF']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const config = getStaffIncentiveConfig(store);
    const payouts = (store.STAFF_INCENTIVE_PAYOUTS || [])
      .filter(
        (p) =>
          p.staffUserId === req.user!.userId &&
          (p.status === 'APPROVED' || p.status === 'PAID')
      )
      .sort((a, b) => String(b.monthKey).localeCompare(String(a.monthKey)));
    res.json({
      ok: true,
      enabled: config.enabled,
      incentives: payouts,
    });
  });

  /* ---------- OWNER NOTIFICATIONS & CUSTOMER MANAGEMENT ENDPOINTS ---------- */

  app.get('/api/owner/notifications', requireAuth(['OWNER']), async (req, res) => {
    const limit = Math.max(1, Math.min(500, Number(req.query.limit || 200)));
    const store = loadStore();
    const sorted = await getUnifiedOwnerNotifications(store);
    const unreadCount = sorted.filter((n) => !n.read).length;
    res.json({
      ok: true,
      notifications: sorted.slice(0, limit),
      unreadCount,
      prefs: normalizeNotificationPrefs(store.SETTINGS.ownerNotificationPrefs),
      providerStatus: getExternalMessagingConfigStatus(),
    });
  });

  app.post('/api/owner/notifications/mark-read', requireAuth(['OWNER']), async (req, res) => {
    const markAll = req.body?.all === true;
    const notificationId = String(req.body?.notificationId || '').trim();
    if (!markAll && !notificationId) {
      res.status(400).json({ ok: false, error: 'Provide notificationId or all: true.' });
      return;
    }
    const nowIso = new Date().toISOString();
    const pgList = await readPgOwnerNotificationsSafe();
    const result = await withStoreTransaction((store) => {
      const localList = Array.isArray(store.OWNER_NOTIFICATIONS) ? store.OWNER_NOTIFICATIONS : [];
      store.OWNER_NOTIFICATIONS = mergeOwnerNotificationsLists(localList, pgList);
      let updatedCount = 0;
      for (const n of store.OWNER_NOTIFICATIONS) {
        if ((markAll || n.notificationId === notificationId) && !n.read) {
          n.read = true;
          n.readAt = nowIso;
          updatedCount++;
        }
      }
      const unreadCount = store.OWNER_NOTIFICATIONS.filter((n) => !n.read).length;
      return { updatedCount, unreadCount, all: [...store.OWNER_NOTIFICATIONS] };
    });
    await saveOwnerNotificationsToPostgres(JSON.stringify(result.all));
    res.json({ ok: true, updatedCount: result.updatedCount, unreadCount: result.unreadCount });
  });

  app.put('/api/owner/notifications/settings', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const whatsappEnabled = req.body?.whatsappEnabled !== false;
    const smsEnabled = req.body?.smsEnabled !== false;
    const rawMobile = String(req.body?.ownerMobileNumber ?? '').trim();
    const normalizedMobile = rawMobile ? normalizeIndianMobile(rawMobile) : '';
    if (rawMobile && !normalizedMobile) {
      res.status(400).json({
        ok: false,
        error: 'Owner notification mobile number must be a valid 10-digit Indian mobile number.',
      });
      return;
    }

    const prefs: OwnerNotificationPrefs = {
      whatsappEnabled,
      smsEnabled,
      ownerMobileNumber: normalizedMobile,
      updatedAt: new Date().toISOString(),
      updatedBy: req.user?.username || 'owner',
    };

    const updated = await withStoreTransaction((store) => {
      store.SETTINGS = {
        ...store.SETTINGS,
        ownerNotificationPrefs: prefs,
        updatedAt: prefs.updatedAt,
        settingsVersion: Math.max(0, Number(store.SETTINGS.settingsVersion || 0)) + 1,
      };
      return store.SETTINGS.ownerNotificationPrefs!;
    });

    void upsertSettingsToPostgres({ ownerNotificationPrefs: JSON.stringify(updated) });
    res.json({
      ok: true,
      prefs: updated,
      providerStatus: getExternalMessagingConfigStatus(),
    });
  });

  app.get('/api/owner/customers', requireAuth(['OWNER', 'ADMIN']), async (req, res) => {
    const store = loadStore();
    const q = String(req.query.q || '').trim();
    const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();
    const verificationFilter = String(req.query.verification || 'ALL').trim().toUpperCase();

    const unified = await getUnifiedCustomers(store);
    const allSummaries = unified
      .map((u) => buildOwnerCustomerSummary(store, u))
      .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));

    const activeCount = allSummaries.filter((c) => c.Active).length;
    const inactiveCount = allSummaries.length - activeCount;
    const pendingVerificationCount = allSummaries.filter((c) => c.Verification_Status === 'UNVERIFIED').length;
    const verifiedCount = allSummaries.filter((c) => c.Verification_Status === 'VERIFIED').length;
    const rejectedCount = allSummaries.filter((c) => c.Verification_Status === 'REJECTED').length;

    const customers = allSummaries.filter((c) => {
      if (statusFilter === 'ACTIVE' && !c.Active) return false;
      if (statusFilter === 'INACTIVE' && c.Active) return false;
      if (
        (verificationFilter === 'PENDING' || verificationFilter === 'UNVERIFIED') &&
        c.Verification_Status !== 'UNVERIFIED'
      ) {
        return false;
      }
      if (verificationFilter === 'VERIFIED' && c.Verification_Status !== 'VERIFIED') return false;
      if (verificationFilter === 'REJECTED' && c.Verification_Status !== 'REJECTED') return false;
      return matchesCustomerSearch(c, q);
    });

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      customers,
      total: customers.length,
      totalAll: allSummaries.length,
      activeCount,
      inactiveCount,
      pendingVerificationCount,
      verifiedCount,
      rejectedCount,
      whatsappBusinessNumber: getOfficialWhatsAppBusinessNumber(),
    });
  });

  app.get('/api/owner/customer-verifications/pending', requireAuth(['OWNER', 'ADMIN']), async (_req, res) => {
    const store = loadStore();
    const [unified, auditLogs] = await Promise.all([
      getUnifiedCustomers(store),
      getUnifiedVerificationAudit(store),
    ]);
    const allSummaries = unified
      .map((u) => buildOwnerCustomerSummary(store, u))
      .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));
    const pending = allSummaries.filter((c) => c.Verification_Status === 'UNVERIFIED');
    const rejected = allSummaries.filter((c) => c.Verification_Status === 'REJECTED');

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      pending,
      rejected,
      pendingCount: pending.length,
      auditLogs: auditLogs.slice(0, 100),
      whatsappBusinessNumber: getOfficialWhatsAppBusinessNumber(),
    });
  });

  app.post('/api/owner/customers/:id/verification', requireAuth(['OWNER', 'ADMIN']), async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '').trim();
    const rawAction = String(req.body?.action || '').trim().toUpperCase();
    const note = String(req.body?.reason ?? req.body?.note ?? '')
      .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
      .trim()
      .slice(0, 240);

    if (rawAction !== 'VERIFY' && rawAction !== 'REJECT') {
      res.status(400).json({ ok: false, error: 'Action must be VERIFY or REJECT.' });
      return;
    }

    const nextStatus: 'VERIFIED' | 'REJECTED' = rawAction === 'VERIFY' ? 'VERIFIED' : 'REJECTED';
    const actorUsername = req.user?.username || 'owner';
    const actorRole: 'OWNER' | 'ADMIN' = req.user?.role === 'ADMIN' ? 'ADMIN' : 'OWNER';
    const nowIso = new Date().toISOString();

    try {
      const storeSnapshot = loadStore();
      const [unified, pgMeta, pgAudit] = await Promise.all([
        getUnifiedCustomers(storeSnapshot),
        readPgVerificationMetaSafe(),
        readPgVerificationAuditSafe(),
      ]);
      const targetCustomer = findUnifiedCustomerByIdentifier(unified, id);
      if (!targetCustomer) {
        res.status(404).json({ ok: false, error: 'Customer not found.' });
        return;
      }

      const previousStatus = resolveVerificationStatus(targetCustomer);

      const txRes = await withStoreTransaction((store) => {
        const metaMap = mergeVerificationMetaMaps(store.CUSTOMER_VERIFICATION_META || {}, pgMeta);
        const nextMeta: CustomerVerificationMetaRecord =
          nextStatus === 'VERIFIED'
            ? {
                status: 'VERIFIED',
                verifiedAt: nowIso,
                verifiedBy: actorUsername,
                updatedAt: nowIso,
              }
            : {
                status: 'REJECTED',
                rejectedAt: nowIso,
                verifiedBy: actorUsername,
                ...(note ? { rejectedReason: note } : {}),
                updatedAt: nowIso,
              };
        metaMap[targetCustomer.User_ID] = nextMeta;
        store.CUSTOMER_VERIFICATION_META = metaMap;

        const localUser = findUnifiedCustomerByIdentifier(
          store.USERS.filter((u) => u.Role === 'CUSTOMER'),
          targetCustomer.User_ID
        );
        if (localUser) {
          localUser.Phone_Verified = nextStatus === 'VERIFIED';
          localUser.Verification_Status = nextStatus;
          if (nextStatus === 'VERIFIED') {
            localUser.Verified_At = nowIso;
            localUser.Verified_By = actorUsername;
            localUser.Rejected_At = undefined;
            localUser.Rejected_Reason = undefined;
          } else {
            localUser.Rejected_At = nowIso;
            localUser.Verified_By = actorUsername;
            localUser.Rejected_Reason = note || undefined;
          }
          localUser.Updated_At = nowIso;
        }

        const auditEntry: CustomerVerificationAuditRecord = {
          auditId: `VAUD-${Date.now()}-${crypto.randomBytes(2).toString('hex')}`,
          customerId: targetCustomer.User_ID,
          customerCode: targetCustomer.Customer_Code || targetCustomer.Username.toUpperCase(),
          customerName: targetCustomer.Full_Name,
          customerPhone: normalizeIndianMobile(targetCustomer.Phone) || targetCustomer.Phone,
          action: nextStatus,
          previousStatus,
          newStatus: nextStatus,
          actorRole,
          actorUsername,
          ...(note ? { note } : {}),
          createdAt: nowIso,
        };
        const localAudit = Array.isArray(store.VERIFICATION_AUDIT_LOGS) ? store.VERIFICATION_AUDIT_LOGS : [];
        store.VERIFICATION_AUDIT_LOGS = mergeVerificationAuditLists([auditEntry, ...localAudit], pgAudit).slice(0, 1000);

        return {
          allMeta: { ...store.CUSTOMER_VERIFICATION_META },
          allAudit: [...store.VERIFICATION_AUDIT_LOGS],
          auditEntry,
          localUser: localUser ? { ...localUser } : null,
        };
      });

      await Promise.all([
        saveCustomerVerificationMetaToPostgres(JSON.stringify(txRes.allMeta)),
        saveCustomerVerificationAuditToPostgres(JSON.stringify(txRes.allAudit)),
        txRes.localUser ? mirrorCustomerUserToPostgres(txRes.localUser) : Promise.resolve(),
      ]);

      void recordSecurityAuditLog({
        logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        eventType: 'ADMIN_ACTION',
        severity: nextStatus === 'VERIFIED' ? 'INFO' : 'WARN',
        actorUserId: req.user?.userId || '',
        actorUsername,
        actorRole,
        ipAddress: req.ip || req.socket.remoteAddress || '',
        endpoint: `/api/owner/customers/${targetCustomer.User_ID}/verification`,
        outcome: 'SUCCESS',
        reasonCode: nextStatus === 'VERIFIED' ? 'CUSTOMER_WHATSAPP_VERIFIED' : 'CUSTOMER_WHATSAPP_REJECTED',
        details: {
          customerCode: txRes.auditEntry.customerCode,
          previousStatus,
          newStatus: nextStatus,
          note: note || undefined,
        },
      });

      const refreshedStore = loadStore();
      const updatedUser: UserRecord = {
        ...targetCustomer,
        Phone_Verified: nextStatus === 'VERIFIED',
        Verification_Status: nextStatus,
        Verified_At: nextStatus === 'VERIFIED' ? nowIso : targetCustomer.Verified_At,
        Verified_By: actorUsername,
        Rejected_At: nextStatus === 'REJECTED' ? nowIso : undefined,
        Rejected_Reason: nextStatus === 'REJECTED' ? note || undefined : undefined,
      };

      res.json({
        ok: true,
        customer: buildOwnerCustomerSummary(refreshedStore, updatedUser),
        auditEntry: txRes.auditEntry,
        message:
          nextStatus === 'VERIFIED'
            ? `${targetCustomer.Full_Name} (${txRes.auditEntry.customerCode}) marked as Verified.`
            : `${targetCustomer.Full_Name} (${txRes.auditEntry.customerCode}) verification rejected.`,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to update verification status.',
      });
    }
  });

  app.get('/api/owner/customers/export', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const q = String(req.query.q || '').trim();
    const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase();

    const unified = await getUnifiedCustomers(store);
    const customers = unified
      .map((u) => buildOwnerCustomerSummary(store, u))
      .filter((c) => {
        if (statusFilter === 'ACTIVE' && !c.Active) return false;
        if (statusFilter === 'INACTIVE' && c.Active) return false;
        return matchesCustomerSearch(c, q);
      })
      .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));

    const csv = buildCustomersCsv(customers);
    const today = new Date().toISOString().slice(0, 10);
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="kms-customers-${today}.csv"`);
    res.send(csv);
  });

  app.get('/api/owner/customers/:id', requireAuth(['OWNER', 'ADMIN']), async (req, res) => {
    const store = loadStore();
    const id = String(req.params.id || '').trim();
    const [allNotifs, allAudit] = await Promise.all([
      getUnifiedOwnerNotifications(store),
      getUnifiedVerificationAudit(store),
    ]);
    const unified = await getUnifiedCustomers(store, allNotifs);
    const user = findUnifiedCustomerByIdentifier(unified, id);
    if (!user) {
      res.status(404).json({ ok: false, error: 'Customer not found.' });
      return;
    }

    const summary = buildOwnerCustomerSummary(store, user);
    const normPhone = normalizeIndianMobile(user.Phone);
    const uCodeUpper = String(user.Customer_Code || '').trim().toUpperCase();
    const invoices = store.SALES
      .filter((s) => {
        if (!isFinalizedSale(s) || s.Buyer_Type !== 'CUSTOMER') return false;
        if (s.Buyer_User_ID === user.User_ID) return true;
        if (normPhone && s.Buyer_Phone && normalizeIndianMobile(s.Buyer_Phone) === normPhone) return true;
        return false;
      })
      .sort((a, b) => String(b.Date).localeCompare(String(a.Date)))
      .map((s) => ({
        saleId: s.Sale_ID,
        invoiceNo: s.Invoice_No,
        date: s.Date,
        paymentMode: s.Payment_Mode,
        subtotal: s.Subtotal,
        totalAmount: s.Total_Amount,
        pointsEarned: s.Points_Earned || 0,
        items: store.SALE_ITEMS
          .filter((it) => it.Sale_ID === s.Sale_ID)
          .map((it) => ({
            productId: it.Product_ID,
            productName: it.Product_Name,
            sku: it.SKU,
            quantity: it.Quantity,
            unitPrice: it.Unit_Price,
            lineTotal: it.Line_Total,
          })),
      }));

    const orderRequests = normalizeCanonicalOrderList(
      (store.ORDERS || []).filter((o) => {
        if (!o || o.Buyer_Type !== 'CUSTOMER') return false;
        if (o.Buyer_User_ID === user.User_ID) return true;
        if (uCodeUpper && o.Customer_Code && String(o.Customer_Code).trim().toUpperCase() === uCodeUpper) {
          return true;
        }
        if (normPhone && o.Contact_Phone && normalizeIndianMobile(o.Contact_Phone) === normPhone) return true;
        return false;
      })
    ).sort((a, b) => String(b.Date).localeCompare(String(a.Date)));

    const notifications = allNotifs
      .filter((n) => matchesCustomerNotification(n, user))
      .sort((a, b) => String(b.registeredAt).localeCompare(String(a.registeredAt)));

    const verificationAudit = allAudit.filter(
      (a) =>
        a.customerId === user.User_ID ||
        (uCodeUpper && a.customerCode.toUpperCase() === uCodeUpper)
    );

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      customer: summary,
      invoices,
      orderRequests,
      notifications,
      verificationAudit,
    });
  });

  app.patch('/api/owner/customers/:id', requireAuth(['OWNER']), async (req, res) => {
    const id = String(req.params.id || '').trim();
    try {
      const storeSnapshot = loadStore();
      const unified = await getUnifiedCustomers(storeSnapshot);
      const targetCustomer = findUnifiedCustomerByIdentifier(unified, id);
      if (!targetCustomer) {
        res.status(404).json({ ok: false, error: 'Customer not found.' });
        return;
      }

      const nextName = req.body?.fullName !== undefined ? String(req.body.fullName || '').trim() : undefined;
      if (nextName !== undefined && !nextName) {
        res.status(400).json({ ok: false, error: 'Customer full name cannot be empty.' });
        return;
      }

      let nextPhone: string | undefined;
      if (req.body?.phone !== undefined) {
        const rawPhone = String(req.body.phone || '').trim();
        const norm = normalizeIndianMobile(rawPhone);
        if (!norm) {
          res.status(400).json({ ok: false, error: 'Enter a valid 10-digit Indian mobile number.' });
          return;
        }
        const dup = unified.find(
          (c) => c.User_ID !== targetCustomer.User_ID && c.Phone && normalizeIndianMobile(c.Phone) === norm
        );
        if (dup) {
          res.status(409).json({
            ok: false,
            error: `Mobile number ${norm} is already linked to customer ${dup.Full_Name} (${dup.Customer_Code || dup.Username}).`,
          });
          return;
        }
        nextPhone = norm;
      }

      let nextEmail: string | undefined;
      if (req.body?.email !== undefined) {
        const emailCheck = sanitizeOptionalEmail(req.body.email);
        if (!emailCheck.ok) {
          res.status(400).json({ ok: false, error: emailCheck.error });
          return;
        }
        nextEmail = emailCheck.email;
      }
      const nextAddress = req.body?.address !== undefined ? sanitizeOptionalAddress(req.body.address) : undefined;
      const nextVehicleModel =
        req.body?.vehicleModel !== undefined ? String(req.body.vehicleModel || '').trim().slice(0, 120) : undefined;

      const updatedUser = await withStoreTransaction((store) => {
        let localUser = findUnifiedCustomerByIdentifier(
          store.USERS.filter((u) => u.Role === 'CUSTOMER'),
          targetCustomer.User_ID
        );
        if (!localUser) {
          localUser = {
            ...targetCustomer,
            Password_Hash: targetCustomer.Password_Hash || '',
            Salt: targetCustomer.Salt || '',
            Role: 'CUSTOMER',
          };
          store.USERS.push(localUser);
        }
        if (nextName !== undefined) localUser.Full_Name = nextName.slice(0, 120);
        if (nextPhone !== undefined) localUser.Phone = nextPhone;
        if (nextEmail !== undefined) localUser.Email = nextEmail || undefined;
        if (nextAddress !== undefined) localUser.Address = nextAddress || undefined;
        if (nextVehicleModel !== undefined) localUser.Vehicle_Model = nextVehicleModel || undefined;
        localUser.Updated_At = new Date().toISOString();
        return { ...localUser };
      });

      await mirrorCustomerUserToPostgres(updatedUser);
      res.json({
        ok: true,
        customer: buildOwnerCustomerSummary(loadStore(), updatedUser),
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update customer profile.' });
    }
  });

  app.patch('/api/owner/customers/:id/status', requireAuth(['OWNER']), async (req, res) => {
    const id = String(req.params.id || '').trim();
    if (typeof req.body?.active !== 'boolean') {
      res.status(400).json({ ok: false, error: 'active boolean flag is required.' });
      return;
    }
    const nextActive = Boolean(req.body.active);
    try {
      const storeSnapshot = loadStore();
      const unified = await getUnifiedCustomers(storeSnapshot);
      const targetCustomer = findUnifiedCustomerByIdentifier(unified, id);
      if (!targetCustomer) {
        res.status(404).json({ ok: false, error: 'Customer not found.' });
        return;
      }

      const localUpdated = await withStoreTransaction((store) => {
        const localUser = findUnifiedCustomerByIdentifier(
          store.USERS.filter((u) => u.Role === 'CUSTOMER'),
          targetCustomer.User_ID
        );
        if (!localUser) {
          return null;
        }
        localUser.Active = nextActive;
        localUser.Updated_At = new Date().toISOString();
        return { ...localUser };
      });

      if (localUpdated) {
        await mirrorCustomerUserToPostgres(localUpdated);
      } else {
        await updateCustomerStatusInPostgres(targetCustomer.User_ID, nextActive);
      }

      res.json({
        ok: true,
        customerId: targetCustomer.User_ID,
        active: nextActive,
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update customer status.' });
    }
  });

  app.post('/api/owner/customers/:id/reset-code', requireAuth(['OWNER']), async (req, res) => {
    const id = String(req.params.id || '').trim();
    try {
      const storeSnapshot = loadStore();
      const unified = await getUnifiedCustomers(storeSnapshot);
      const targetCustomer = findUnifiedCustomerByIdentifier(unified, id);
      if (!targetCustomer) {
        res.status(404).json({ ok: false, error: 'Customer not found.' });
        return;
      }
      if (!targetCustomer.Active) {
        res.status(403).json({ ok: false, error: 'Cannot generate reset code for a deactivated customer.' });
        return;
      }

      const result = await withStoreTransaction((store) => {
        let user = findUnifiedCustomerByIdentifier(
          store.USERS.filter((u) => u.Role === 'CUSTOMER'),
          targetCustomer.User_ID
        );
        if (!user) {
          const salt = crypto.randomBytes(16).toString('hex');
          user = {
            ...targetCustomer,
            Salt: salt,
            Password_Hash: hashPassword(crypto.randomBytes(24).toString('hex'), salt),
          };
          store.USERS.push(user);
        }
        if (!user.Active) {
          throw new TransactionError(403, 'Cannot generate reset code for a deactivated customer.');
        }
        if (!user.Salt) {
          user.Salt = crypto.randomBytes(16).toString('hex');
        }
        const recoveryCode = String(crypto.randomInt(100000, 1000000));
        const resetSalt = crypto.randomBytes(16).toString('hex');
        const expiresAt = Date.now() + 24 * 60 * 60 * 1000; // 24 hours
        user.Password_Reset_Salt = resetSalt;
        user.Password_Reset_Token_Hash = hashPassword(recoveryCode, resetSalt);
        user.Password_Reset_Expires = expiresAt;
        user.Password_Reset_Attempts = 0;
        user.Password_Reset_Issued_By = 'OWNER_ASSISTED';
        user.Password_Reset_Verify_Token_Hash = undefined;
        user.Password_Reset_Verify_Expires = undefined;
        user.Updated_At = new Date().toISOString();
        return {
          customerCode: user.Customer_Code || user.Username,
          customerName: user.Full_Name,
          phone: user.Phone,
          recoveryCode,
          expiresAt: new Date(expiresAt).toISOString(),
          user: { ...user },
        };
      });
      await mirrorCustomerUserToPostgres(result.user);
      res.json({
        ok: true,
        customerCode: result.customerCode,
        customerName: result.customerName,
        phone: result.phone,
        recoveryCode: result.recoveryCode,
        expiresAt: result.expiresAt,
        message: 'Recovery code generated. Provide this code to the customer to reset their password.',
      });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to generate reset code.' });
    }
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

    void upsertSettingsToPostgres({
      appsScriptUrl: saved.settings.appsScriptUrl,
      businessName: saved.settings.businessName,
      subtitle: saved.settings.subtitle,
      currency: saved.settings.currency,
      customerPointsPer100: saved.settings.customerPointsPer100,
      mechanicPointsPer100: saved.settings.mechanicPointsPer100,
      pointValueInr: saved.settings.pointValueInr,
      updatedAt: saved.settings.updatedAt,
      settingsVersion: saved.settings.settingsVersion,
    });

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

    type ChannelOutcome = { status: 'pending' | 'success' | 'failed'; message?: string };
    type BulkItemOutcome = {
      productId: string;
      productName: string;
      sku: string;
      previousCategory: string;
      targetCategory: string;
      kms: ChannelOutcome;
      googleSheets: ChannelOutcome;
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
        kms: updateKms
          ? { status: 'pending', message: 'Awaiting save verification...' }
          : existing.Category === targetCategory
            ? { status: 'success', message: 'Already updated in KMS App.' }
            : { status: 'pending', message: 'KMS App update skipped.' },
        googleSheets: updateGoogleSheets
          ? { status: 'pending', message: 'Queued for Google Sheets category update...' }
          : { status: 'pending', message: 'Google Sheets sync not selected.' },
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
      },
      results,
    });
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

  const LEAD_EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const readGeoHeader = (req: Request, names: string[]): string => {
    for (const name of names) {
      const raw = req.headers[name];
      const val = Array.isArray(raw) ? raw[0] : raw;
      if (typeof val === 'string') {
        const cleaned = val.trim().slice(0, 80);
        if (cleaned && cleaned !== 'ZZ' && cleaned.toLowerCase() !== 'unknown' && cleaned !== '?') {
          return cleaned;
        }
      }
    }
    return '';
  };

  app.post('/api/public/track-visit', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const rawPath = String(body.path || '/').trim().slice(0, 200);
      const safePath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
      const productId = body.productId ? String(body.productId).trim().slice(0, 100) : undefined;
      const productName = body.productName ? String(body.productName).trim().slice(0, 160) : undefined;
      const trafficSource = String(body.trafficSource || 'Direct').trim().slice(0, 80) || 'Direct';
      const rawDev = String(body.deviceType || '').trim();
      const deviceType: 'Mobile' | 'Desktop' | 'Tablet' =
        rawDev === 'Mobile' || rawDev === 'Tablet' ? rawDev : 'Desktop';
      const rawHash = String(body.visitorHash || '').trim().slice(0, 80);
      const visitorHash = /^[a-zA-Z0-9_-]{4,80}$/.test(rawHash) ? rawHash : 'anon';

      // Only record country/city when reliably provided by reverse-proxy / CDN geo headers
      const country = readGeoHeader(req, [
        'x-appengine-country',
        'cf-ipcountry',
        'x-vercel-ip-country',
        'x-geo-country',
      ]);
      const city = readGeoHeader(req, [
        'x-appengine-city',
        'x-vercel-ip-city',
        'x-geo-city',
      ]);

      await withStoreTransaction((store) => {
        if (!Array.isArray(store.VISITOR_EVENTS)) store.VISITOR_EVENTS = [];
        const hasSeenBefore =
          visitorHash !== 'anon' &&
          store.VISITOR_EVENTS.some((e) => e.Visitor_Hash === visitorHash);
        const ev: VisitorEventRecord = {
          Event_ID: `EV-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          Timestamp: new Date().toISOString(),
          Path: safePath,
          ...(productId ? { Product_ID: productId } : {}),
          ...(productName ? { Product_Name: productName } : {}),
          Traffic_Source: trafficSource,
          Device_Type: deviceType,
          Country: country,
          City: city,
          Is_Returning: Boolean(body.isReturning) || hasSeenBefore,
          Visitor_Hash: visitorHash,
        };
        store.VISITOR_EVENTS.push(ev);
        if (store.VISITOR_EVENTS.length > 5000) {
          store.VISITOR_EVENTS = store.VISITOR_EVENTS.slice(-3000);
        }
        return ev;
      }).then((ev) => {
        if (ev) void mirrorVisitorEventToPostgres(ev);
      });
      res.json({ ok: true });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not record visit.' });
    }
  });

  const UNSUB_TOKEN_RE = /^[A-Za-z0-9_-]{32,128}$/;
  const UNSUB_TOKEN_TTL_MS = 365 * 24 * 60 * 60 * 1000;

  const normalizeLeadStatus = (lead: VisitorLeadRecord): LeadSubscriptionStatus => {
    if (lead.Unsubscribe_Date || lead.Subscription_Status === 'UNSUBSCRIBED') {
      return 'UNSUBSCRIBED';
    }
    if (lead.Marketing_Consent) return 'SUBSCRIBED';
    return 'NO_CONSENT';
  };

  const hashUnsubscribeToken = (rawToken: string): string =>
    crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');

  const safeEqualHex = (a: string, b: string): boolean => {
    if (!a || !b || a.length !== b.length) return false;
    try {
      const bufA = Buffer.from(a, 'hex');
      const bufB = Buffer.from(b, 'hex');
      if (bufA.length !== bufB.length || bufA.length === 0) return false;
      return crypto.timingSafeEqual(bufA, bufB);
    } catch {
      return false;
    }
  };

  const generateUnsubscribeToken = (): { token: string; hash: string; expiresAt: string } => {
    const token = crypto.randomBytes(32).toString('base64url');
    return {
      token,
      hash: hashUnsubscribeToken(token),
      expiresAt: new Date(Date.now() + UNSUB_TOKEN_TTL_MS).toISOString(),
    };
  };

  const buildUnsubscribeUrl = (req: Request, token: string): string => {
    const envBase = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
    const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.get('host') || 'localhost:3000').split(',')[0].trim();
    const origin = envBase && /^https?:\/\//i.test(envBase) ? envBase : `${proto}://${host}`;
    return `${origin}/unsubscribe?token=${encodeURIComponent(token)}`;
  };

  const maskEmail = (email: string): string => {
    const parts = email.split('@');
    if (parts.length !== 2) return '***';
    const [local, domain] = parts;
    const prefix = local.slice(0, Math.min(2, local.length));
    return `${prefix}***@${domain}`;
  };

  const toSafeLeadView = (lead: VisitorLeadRecord) => ({
    Lead_ID: lead.Lead_ID,
    Name: lead.Name,
    Email: lead.Email,
    Mobile: lead.Mobile || '',
    Marketing_Consent: Boolean(lead.Marketing_Consent && !lead.Unsubscribe_Date && lead.Subscription_Status !== 'UNSUBSCRIBED'),
    Subscription_Status: normalizeLeadStatus(lead),
    Date_Registered: lead.Date_Registered,
    ...(lead.Unsubscribe_Date ? { Unsubscribe_Date: lead.Unsubscribe_Date } : {}),
    ...(lead.Consent_Updated_At ? { Consent_Updated_At: lead.Consent_Updated_At } : {}),
  });

  const isEligibleForMarketing = (lead: VisitorLeadRecord): boolean =>
    lead.Marketing_Consent === true &&
    normalizeLeadStatus(lead) === 'SUBSCRIBED' &&
    !lead.Unsubscribe_Date;

  const appendLeadConsentAudit = (
    store: StoreData,
    entry: Omit<LeadConsentAuditRecord, 'Audit_ID' | 'Timestamp'> & { Timestamp?: string }
  ): void => {
    if (!Array.isArray(store.LEAD_CONSENT_AUDIT)) store.LEAD_CONSENT_AUDIT = [];
    store.LEAD_CONSENT_AUDIT.unshift({
      Audit_ID: `CAUD-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
      Timestamp: entry.Timestamp || new Date().toISOString(),
      Lead_ID: entry.Lead_ID,
      Email: entry.Email,
      Action: entry.Action,
      Previous_Consent: entry.Previous_Consent,
      New_Consent: entry.New_Consent,
      Previous_Status: entry.Previous_Status,
      New_Status: entry.New_Status,
      Actor: entry.Actor,
      ...(entry.Note ? { Note: entry.Note } : {}),
    });
    if (store.LEAD_CONSENT_AUDIT.length > 10000) {
      store.LEAD_CONSENT_AUDIT = store.LEAD_CONSENT_AUDIT.slice(0, 10000);
    }
  };

  app.post('/api/public/leads', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const cleanName = String(body.name || '').trim().slice(0, 120);
      const cleanEmail = String(body.email || '').trim().toLowerCase().slice(0, 160);
      const cleanMobile = String(body.mobile || '').trim().slice(0, 24);
      const marketingConsent = body.marketingConsent === true;

      if (!cleanName || cleanName.length < 2) {
        res.status(400).json({ ok: false, error: 'Please enter your name.' });
        return;
      }
      if (!LEAD_EMAIL_RE.test(cleanEmail)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
        return;
      }
      if (cleanMobile && cleanMobile.replace(/\D/g, '').length < 7) {
        res.status(400).json({ ok: false, error: 'Please enter a valid mobile number or leave it blank.' });
        return;
      }

      const result = await withStoreTransaction((store) => {
        if (!Array.isArray(store.VISITOR_LEADS)) store.VISITOR_LEADS = [];
        const existing = store.VISITOR_LEADS.find(
          (l) => String(l.Email || '').trim().toLowerCase() === cleanEmail
        );
        if (existing) {
          // Safe duplicate handling: NEVER overwrite Name, Mobile, Date_Registered,
          // Marketing_Consent, Subscription_Status, Unsubscribe_Date, or unsubscribe token.
          const currentStatus = normalizeLeadStatus(existing);
          appendLeadConsentAudit(store, {
            Lead_ID: existing.Lead_ID,
            Email: existing.Email,
            Action: 'DUPLICATE_IGNORED',
            Previous_Consent: Boolean(existing.Marketing_Consent),
            New_Consent: Boolean(existing.Marketing_Consent),
            Previous_Status: currentStatus,
            New_Status: currentStatus,
            Actor: 'PUBLIC_VISITOR',
            Note: 'Duplicate email submission ignored; original details and preferences preserved.',
          });
          return { duplicate: true as const };
        }

        const nowIso = new Date().toISOString();
        const { token, hash, expiresAt } = generateUnsubscribeToken();
        const status: LeadSubscriptionStatus = marketingConsent ? 'SUBSCRIBED' : 'NO_CONSENT';
        const lead: VisitorLeadRecord = {
          Lead_ID: `LEAD-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          Name: cleanName,
          Email: cleanEmail,
          Mobile: cleanMobile,
          Marketing_Consent: marketingConsent,
          Subscription_Status: status,
          Date_Registered: nowIso,
          Consent_Updated_At: nowIso,
          Unsubscribe_Token_Hash: hash,
          Unsubscribe_Token_Expires_At: expiresAt,
        };
        store.VISITOR_LEADS.unshift(lead);
        if (store.VISITOR_LEADS.length > 5000) {
          store.VISITOR_LEADS = store.VISITOR_LEADS.slice(0, 5000);
        }
        appendLeadConsentAudit(store, {
          Lead_ID: lead.Lead_ID,
          Email: lead.Email,
          Action: marketingConsent ? 'SUBSCRIBED' : 'REGISTERED_NO_CONSENT',
          Previous_Consent: null,
          New_Consent: marketingConsent,
          Previous_Status: null,
          New_Status: status,
          Actor: 'PUBLIC_VISITOR',
          Note: marketingConsent
            ? 'New subscriber opted in with explicit marketing consent.'
            : 'New contact registered without marketing consent.',
        });
        return {
          duplicate: false as const,
          leadId: lead.Lead_ID,
          unsubscribeToken: token,
          lead,
        };
      });

      if (result.duplicate) {
        res.json({
          ok: true,
          duplicate: true,
          updated: false,
          message:
            'This email address is already registered. Existing details and preferences were preserved and can only be updated by the subscriber through a verified link.',
        });
        return;
      }

      if (result.lead) {
        void mirrorVisitorLeadToPostgres(result.lead);
      }

      const unsubscribeUrl = buildUnsubscribeUrl(req, result.unsubscribeToken);
      res.json({
        ok: true,
        duplicate: false,
        updated: false,
        leadId: result.leadId,
        unsubscribeToken: result.unsubscribeToken,
        unsubscribeUrl,
        message: marketingConsent
          ? 'Thank you! You are subscribed to spare parts updates from KMS Auto Traders.'
          : 'Thank you! Your contact details have been saved without marketing emails.',
      });
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to save subscription right now.' });
    }
  });

  const processUnsubscribeRequest = async (
    rawToken: string,
    previewOnly: boolean
  ): Promise<{ httpStatus: number; payload: Record<string, unknown> }> => {
    const cleanToken = String(rawToken || '').trim();
    if (!UNSUB_TOKEN_RE.test(cleanToken)) {
      return {
        httpStatus: 400,
        payload: {
          ok: false,
          status: 'INVALID',
          error: 'Invalid or expired unsubscribe link.',
        },
      };
    }

    const candidateHash = hashUnsubscribeToken(cleanToken);
    const nowMs = Date.now();

    return withStoreTransaction((store) => {
      const leads = Array.isArray(store.VISITOR_LEADS) ? store.VISITOR_LEADS : [];
      let matched: VisitorLeadRecord | null = null;
      // Scan all leads with timing-safe comparison to prevent early-exit timing leaks
      for (const lead of leads) {
        if (lead.Unsubscribe_Token_Hash && safeEqualHex(lead.Unsubscribe_Token_Hash, candidateHash)) {
          matched = lead;
        }
      }

      if (!matched) {
        return {
          httpStatus: 404,
          payload: {
            ok: false,
            status: 'INVALID',
            error: 'Invalid or expired unsubscribe link.',
          },
        };
      }

      if (matched.Unsubscribe_Token_Expires_At) {
        const expMs = new Date(matched.Unsubscribe_Token_Expires_At).getTime();
        if (Number.isFinite(expMs) && nowMs > expMs) {
          return {
            httpStatus: 410,
            payload: {
              ok: false,
              status: 'EXPIRED',
              error: 'This unsubscribe link has expired. Please contact KMS Auto Traders to opt out.',
            },
          };
        }
      }

      const prevStatus = normalizeLeadStatus(matched);
      const prevConsent = Boolean(matched.Marketing_Consent);
      const maskedEmail = maskEmail(matched.Email);

      if (previewOnly) {
        return {
          httpStatus: 200,
          payload: {
            ok: true,
            status: prevStatus === 'UNSUBSCRIBED' ? 'ALREADY_UNSUBSCRIBED' : 'VALID',
            alreadyUnsubscribed: prevStatus === 'UNSUBSCRIBED',
            maskedEmail,
            unsubscribeDate: matched.Unsubscribe_Date || null,
          },
        };
      }

      if (prevStatus === 'UNSUBSCRIBED' && matched.Unsubscribe_Date && !matched.Marketing_Consent) {
        return {
          httpStatus: 200,
          payload: {
            ok: true,
            status: 'ALREADY_UNSUBSCRIBED',
            alreadyUnsubscribed: true,
            maskedEmail,
            unsubscribeDate: matched.Unsubscribe_Date,
            message: 'You are already unsubscribed from KMS Auto Traders marketing emails.',
          },
        };
      }

      const nowIso = new Date().toISOString();
      matched.Marketing_Consent = false;
      matched.Subscription_Status = 'UNSUBSCRIBED';
      matched.Unsubscribe_Date = matched.Unsubscribe_Date || nowIso;
      matched.Consent_Updated_At = nowIso;

      appendLeadConsentAudit(store, {
        Lead_ID: matched.Lead_ID,
        Email: matched.Email,
        Action: 'UNSUBSCRIBED_BY_TOKEN',
        Previous_Consent: prevConsent,
        New_Consent: false,
        Previous_Status: prevStatus,
        New_Status: 'UNSUBSCRIBED',
        Actor: 'SUBSCRIBER_TOKEN',
        Note: 'Subscriber unsubscribed using verified one-click token.',
      });

      return {
        httpStatus: 200,
        payload: {
          ok: true,
          status: 'UNSUBSCRIBED',
          alreadyUnsubscribed: false,
          maskedEmail,
          unsubscribeDate: matched.Unsubscribe_Date,
          message: 'You have been unsubscribed from KMS Auto Traders marketing emails.',
        },
      };
    });
  };

  app.get('/api/public/leads/unsubscribe', async (req, res) => {
    try {
      const token = String(req.query.token || '');
      const previewOnly = String(req.query.preview || '') === '1';
      const result = await processUnsubscribeRequest(token, previewOnly);
      res.status(result.httpStatus).json(result.payload);
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to process unsubscribe request right now.' });
    }
  });

  app.post('/api/public/leads/unsubscribe', async (req, res) => {
    try {
      const bodyToken = (req.body as Record<string, unknown> | undefined)?.token;
      const token = String(bodyToken ?? req.query.token ?? '');
      const result = await processUnsubscribeRequest(token, false);
      res.status(result.httpStatus).json(result.payload);
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to process unsubscribe request right now.' });
    }
  });

  app.post('/api/public/enquiries', async (req, res) => {
    try {
      const body = (req.body || {}) as Record<string, unknown>;
      const cleanName = String(body.customerName ?? body.Customer_Name ?? '').trim().slice(0, 120);
      const cleanBusiness = String(body.businessName ?? body.Business_Name ?? '').trim().slice(0, 160);
      const cleanEmail = String(body.email ?? body.Email ?? '').trim().toLowerCase().slice(0, 160);
      const cleanMobile = String(body.mobile ?? body.Mobile ?? '').trim().slice(0, 24);
      const mobileDigits = cleanMobile.replace(/\D/g, '');
      const cleanReq = String(body.requirement ?? body.Requirement ?? body.product ?? '').trim().slice(0, 300);
      const cleanMsg = String(body.message ?? body.Message ?? '').trim().slice(0, 1500);
      const idempotencyKey = String(body.idempotencyKey || '').trim().slice(0, 120);

      if (!cleanName || cleanName.length < 2) {
        res.status(400).json({ ok: false, error: 'Please enter customer name (minimum 2 characters).' });
        return;
      }
      if (mobileDigits.length < 10 || mobileDigits.length > 15) {
        res.status(400).json({ ok: false, error: 'Please enter a valid 10-digit mobile number.' });
        return;
      }
      if (cleanEmail && !LEAD_EMAIL_RE.test(cleanEmail)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
        return;
      }
      if (!cleanReq || cleanReq.length < 2) {
        res.status(400).json({ ok: false, error: 'Please enter the product or spare parts details.' });
        return;
      }
      if (!cleanMsg || cleanMsg.length < 3) {
        res.status(400).json({ ok: false, error: 'Please enter your enquiry message (minimum 3 characters).' });
        return;
      }

      const createdEnq = await withStoreTransaction((store) => {
        if (!Array.isArray(store.CUSTOMER_ENQUIRIES)) store.CUSTOMER_ENQUIRIES = [];

        if (idempotencyKey) {
          const dupKey = store.CUSTOMER_ENQUIRIES.find((e) => e && e.Idempotency_Key === idempotencyKey);
          if (dupKey) {
            throw new TransactionError(409, 'This enquiry has already been submitted.');
          }
        }

        const nowMs = Date.now();
        const canonicalMobile = mobileDigits.slice(-10);
        const recentDup = store.CUSTOMER_ENQUIRIES.find((e) => {
          if (!e) return false;
          const existingDigits = String(e.Mobile || '').replace(/\D/g, '');
          const sameMobile =
            existingDigits === mobileDigits ||
            (canonicalMobile.length === 10 && existingDigits.slice(-10) === canonicalMobile);
          const sameReq = String(e.Requirement || '').trim().toLowerCase() === cleanReq.toLowerCase();
          const sameMsg = String(e.Message || '').trim().toLowerCase() === cleanMsg.toLowerCase();
          const createdAtMs = Date.parse(String(e.Date || ''));
          const withinWindow = Number.isFinite(createdAtMs) && Math.abs(nowMs - createdAtMs) < 120_000;
          return sameMobile && sameReq && sameMsg && withinWindow;
        });
        if (recentDup) {
          throw new TransactionError(
            409,
            'A matching enquiry was just submitted. Please wait before submitting again.'
          );
        }

        const enq: CustomerEnquiryRecord = {
          Enquiry_ID: `ENQ-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
          Customer_Name: cleanName,
          Business_Name: cleanBusiness,
          Email: cleanEmail,
          Mobile: cleanMobile,
          Requirement: cleanReq,
          Message: cleanMsg,
          Status: 'NEW',
          Date: new Date().toISOString(),
          ...(idempotencyKey ? { Idempotency_Key: idempotencyKey } : {}),
        };
        store.CUSTOMER_ENQUIRIES.unshift(enq);
        if (store.CUSTOMER_ENQUIRIES.length > 5000) {
          store.CUSTOMER_ENQUIRIES = store.CUSTOMER_ENQUIRIES.slice(0, 5000);
        }
        return enq;
      });

      await mirrorEnquiryToPostgres(createdEnq);
      const safeEnquiry = normalizeEnquiryRecord(createdEnq) || createdEnq;
      res.status(201).json({ ok: true, enquiryId: safeEnquiry.Enquiry_ID, enquiry: safeEnquiry });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to submit enquiry right now.' });
    }
  });

  app.get('/api/owner/visitor-analytics', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const events = Array.isArray(store.VISITOR_EVENTS) ? store.VISITOR_EVENTS : [];
    const now = new Date();
    const todayKey = now.toISOString().slice(0, 10);
    const weekAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;
    const monthAgoMs = now.getTime() - 30 * 24 * 60 * 60 * 1000;

    const totalVisits = events.length;
    const allUnique = new Set<string>();
    const returningVisitorsSet = new Set<string>();
    const firstTimeVisitorsSet = new Set<string>();
    let returningVisits = 0;

    const dailyUniqueSet = new Set<string>();
    const weeklyUniqueSet = new Set<string>();
    const monthlyUniqueSet = new Set<string>();
    let dailyVisits = 0;
    let weeklyVisits = 0;
    let monthlyVisits = 0;

    const pageViewMap = new Map<string, number>();
    const productViews = new Map<string, { id: string; name: string; count: number }>();
    const trafficSources: Record<string, number> = {};
    const deviceTypes: Record<string, number> = {};
    const locationMap = new Map<string, { country: string; city: string; count: number }>();
    const dailyMap = new Map<string, { count: number; unique: Set<string> }>();

    for (const ev of events) {
      const hash = ev.Visitor_Hash || 'anon';
      allUnique.add(hash);
      if (ev.Is_Returning) {
        returningVisits++;
        returningVisitorsSet.add(hash);
      } else {
        firstTimeVisitorsSet.add(hash);
      }

      const tsMs = ev.Timestamp ? new Date(ev.Timestamp).getTime() : 0;
      const day = ev.Timestamp ? ev.Timestamp.slice(0, 10) : todayKey;

      if (day === todayKey) {
        dailyVisits++;
        dailyUniqueSet.add(hash);
      }
      if (tsMs >= weekAgoMs) {
        weeklyVisits++;
        weeklyUniqueSet.add(hash);
      }
      if (tsMs >= monthAgoMs) {
        monthlyVisits++;
        monthlyUniqueSet.add(hash);
      }

      const pKey = ev.Path || '/';
      pageViewMap.set(pKey, (pageViewMap.get(pKey) || 0) + 1);

      if (ev.Product_ID) {
        const cur = productViews.get(ev.Product_ID) || {
          id: ev.Product_ID,
          name: ev.Product_Name || ev.Product_ID,
          count: 0,
        };
        cur.count++;
        if (ev.Product_Name && cur.name === ev.Product_ID) {
          cur.name = ev.Product_Name;
        }
        productViews.set(ev.Product_ID, cur);
      }

      const src = ev.Traffic_Source || 'Direct';
      trafficSources[src] = (trafficSources[src] || 0) + 1;

      const dev = ev.Device_Type || 'Desktop';
      deviceTypes[dev] = (deviceTypes[dev] || 0) + 1;

      const ctry = (ev.Country || '').trim();
      const cty = (ev.City || '').trim();
      // Skip legacy synthetic placeholder values if any exist
      if (ctry && !(ctry === 'India' && cty === 'Local')) {
        const locKey = cty ? `${cty}, ${ctry}` : ctry;
        const curLoc = locationMap.get(locKey) || { country: ctry, city: cty, count: 0 };
        curLoc.count++;
        locationMap.set(locKey, curLoc);
      }

      const dayEntry = dailyMap.get(day) || { count: 0, unique: new Set<string>() };
      dayEntry.count++;
      dayEntry.unique.add(hash);
      dailyMap.set(day, dayEntry);
    }

    const uniqueFirstTimeVisitors = Array.from(firstTimeVisitorsSet).filter(
      (h) => !returningVisitorsSet.has(h)
    ).length;

    const mostViewedProducts = Array.from(productViews.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const pageViews = Array.from(pageViewMap.entries())
      .map(([p, count]) => ({ path: p, count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    const locations = Array.from(locationMap.entries())
      .map(([label, v]) => ({ label, country: v.country, city: v.city, count: v.count }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 10);

    // Fill last 14 days continuously so the Daily Visitor Graph always renders cleanly
    const dailyGraph: Array<{ date: string; count: number; unique: number }> = [];
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000);
      const key = d.toISOString().slice(0, 10);
      const entry = dailyMap.get(key);
      dailyGraph.push({
        date: key,
        count: entry ? entry.count : 0,
        unique: entry ? entry.unique.size : 0,
      });
    }

    res.json({
      ok: true,
      analytics: {
        totalVisits,
        uniqueVisitors: allUnique.size,
        returningVisitors: returningVisits,
        firstTimeVisitors: Math.max(0, totalVisits - returningVisits),
        uniqueReturningVisitors: returningVisitorsSet.size,
        uniqueFirstTimeVisitors,
        dailyVisits,
        dailyUnique: dailyUniqueSet.size,
        weeklyVisits,
        weeklyUnique: weeklyUniqueSet.size,
        monthlyVisits,
        monthlyUnique: monthlyUniqueSet.size,
        pageViews,
        mostViewedProducts,
        trafficSources,
        deviceTypes,
        locations,
        dailyGraph,
      },
    });
  });

  app.get('/api/owner/leads', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const rawLeads = Array.isArray(store.VISITOR_LEADS) ? store.VISITOR_LEADS : [];
    const leads = rawLeads.map(toSafeLeadView);
    const subscribed = leads.filter((l) => l.Subscription_Status === 'SUBSCRIBED').length;
    const unsubscribed = leads.filter((l) => l.Subscription_Status === 'UNSUBSCRIBED').length;
    const noConsent = leads.filter((l) => l.Subscription_Status === 'NO_CONSENT').length;
    const eligibleCampaignRecipients = rawLeads.filter(isEligibleForMarketing).length;
    res.json({
      ok: true,
      leads,
      summary: {
        total: leads.length,
        subscribed,
        unsubscribed,
        noConsent,
        eligibleCampaignRecipients,
      },
    });
  });

  app.get('/api/owner/leads/eligible-recipients', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const rawLeads = Array.isArray(store.VISITOR_LEADS) ? store.VISITOR_LEADS : [];
    const eligible = rawLeads.filter(isEligibleForMarketing).map(toSafeLeadView);
    res.json({
      ok: true,
      recipients: eligible,
      totalLeads: rawLeads.length,
      excludedCount: Math.max(0, rawLeads.length - eligible.length),
    });
  });

  app.get('/api/owner/leads/audit', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    res.json({
      ok: true,
      audit: Array.isArray(store.LEAD_CONSENT_AUDIT) ? store.LEAD_CONSENT_AUDIT : [],
    });
  });

  app.patch('/api/owner/leads/:id/unsubscribe', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const actor = req.user?.username || 'OWNER';
      const result = await withStoreTransaction((store) => {
        const leads = Array.isArray(store.VISITOR_LEADS) ? store.VISITOR_LEADS : [];
        const lead = leads.find((l) => l.Lead_ID === id);
        if (!lead) return null;

        const prevStatus = normalizeLeadStatus(lead);
        const prevConsent = Boolean(lead.Marketing_Consent);
        if (prevStatus === 'UNSUBSCRIBED' && lead.Unsubscribe_Date && !lead.Marketing_Consent) {
          return { alreadyUnsubscribed: true, lead: toSafeLeadView(lead) };
        }

        const nowIso = new Date().toISOString();
        lead.Marketing_Consent = false;
        lead.Subscription_Status = 'UNSUBSCRIBED';
        lead.Unsubscribe_Date = lead.Unsubscribe_Date || nowIso;
        lead.Consent_Updated_At = nowIso;

        appendLeadConsentAudit(store, {
          Lead_ID: lead.Lead_ID,
          Email: lead.Email,
          Action: 'REVOKED_BY_OWNER',
          Previous_Consent: prevConsent,
          New_Consent: false,
          Previous_Status: prevStatus,
          New_Status: 'UNSUBSCRIBED',
          Actor: actor,
          Note: 'Marketing consent revoked by Owner from dashboard.',
        });

        return { alreadyUnsubscribed: false, lead: toSafeLeadView(lead) };
      });

      if (!result) {
        res.status(404).json({ ok: false, error: 'Lead not found.' });
        return;
      }
      res.json({ ok: true, alreadyUnsubscribed: result.alreadyUnsubscribed, lead: result.lead });
    } catch {
      res.status(500).json({ ok: false, error: 'Could not revoke consent.' });
    }
  });

  app.delete('/api/owner/leads/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '').trim();
    const actor = req.user?.username || 'OWNER';
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const removed = await withStoreTransaction((store) => {
      if (!Array.isArray(store.VISITOR_LEADS)) return null;
      const idx = store.VISITOR_LEADS.findIndex((l) => l.Lead_ID === id);
      if (idx === -1) return null;
      const [lead] = store.VISITOR_LEADS.splice(idx, 1);
      archiveToRecycleBin(store, {
        entityType: 'LEAD',
        id: lead.Lead_ID,
        label: `${lead.Name} (${lead.Email})`,
        sublabel: lead.Mobile || lead.Subscription_Status || '',
        deletedAt: new Date().toISOString(),
        deletedBy: actor,
        deletionReason: reason,
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: lead as unknown as Record<string, unknown>,
      });
      return lead;
    });
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Lead not found.' });
      return;
    }
    await softDeleteEntityInPostgres('LEAD', id, actor, reason);
    logErpAuditEvent({
      eventType: 'LEAD_SOFT_DELETED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: id,
      extra: { reason },
    });
    res.json({ ok: true, softDeleted: true });
  });

  app.get('/api/owner/enquiries', requireAuth(['OWNER']), async (req, res) => {
    try {
      const all = await syncAndListEnquiries();
      const q = String(req.query.q || '').trim().toLowerCase();
      const statusFilter = String(req.query.status || 'ALL').trim().toUpperCase().replace(/[\s_]+/g, '-');
      const filtered = all.filter((e) => {
        if (statusFilter !== 'ALL' && e.Status !== statusFilter) return false;
        if (!q) return true;
        return `${e.Enquiry_ID} ${e.Customer_Name} ${e.Business_Name || ''} ${e.Email} ${e.Mobile} ${e.Requirement} ${e.Message || ''}`
          .toLowerCase()
          .includes(q);
      });
      res.json({ ok: true, enquiries: filtered });
    } catch {
      res.status(500).json({ ok: false, error: 'Unable to load enquiries.' });
    }
  });

  app.patch('/api/owner/enquiries/:id', requireAuth(['OWNER']), async (req, res) => {
    try {
      const id = String(req.params.id || '').trim();
      const body = (req.body || {}) as Record<string, unknown>;

      const updated = await withStoreTransaction((store) => {
        const list = store.CUSTOMER_ENQUIRIES || [];
        const enq = list.find((e) => e && e.Enquiry_ID === id);
        if (!enq) return null;

        const nextName =
          body.customerName !== undefined || body.Customer_Name !== undefined
            ? String(body.customerName ?? body.Customer_Name ?? '').trim().slice(0, 120)
            : enq.Customer_Name;
        const nextBusiness =
          body.businessName !== undefined || body.Business_Name !== undefined
            ? String(body.businessName ?? body.Business_Name ?? '').trim().slice(0, 160)
            : (enq.Business_Name || '');
        const nextEmail =
          body.email !== undefined || body.Email !== undefined
            ? String(body.email ?? body.Email ?? '').trim().toLowerCase().slice(0, 160)
            : enq.Email;
        const nextMobile =
          body.mobile !== undefined || body.Mobile !== undefined
            ? String(body.mobile ?? body.Mobile ?? '').trim().slice(0, 24)
            : enq.Mobile;
        const nextReq =
          body.requirement !== undefined || body.Requirement !== undefined
            ? String(body.requirement ?? body.Requirement ?? '').trim().slice(0, 300)
            : enq.Requirement;
        const nextMsg =
          body.message !== undefined || body.Message !== undefined
            ? String(body.message ?? body.Message ?? '').trim().slice(0, 1500)
            : enq.Message;
        const rawStatus = body.status ?? body.Status;
        let nextStatus = enq.Status;
        if (rawStatus !== undefined) {
          const normalizedCandidate = String(rawStatus).trim().toUpperCase().replace(/[\s_]+/g, '-');
          if (!ENQUIRY_STATUSES.includes(normalizedCandidate as typeof ENQUIRY_STATUSES[number])) {
            throw new TransactionError(400, 'Invalid enquiry status.');
          }
          nextStatus = normalizeEnquiryStatus(normalizedCandidate);
        }

        if (!nextName || nextName.length < 2) {
          throw new TransactionError(400, 'Customer name must be at least 2 characters.');
        }
        const digits = nextMobile.replace(/\D/g, '');
        if (digits.length < 10 || digits.length > 15) {
          throw new TransactionError(400, 'Please enter a valid 10-digit mobile number.');
        }
        if (nextEmail && !LEAD_EMAIL_RE.test(nextEmail)) {
          throw new TransactionError(400, 'Please enter a valid email address.');
        }
        if (!nextReq || nextReq.length < 2) {
          throw new TransactionError(400, 'Product / spare parts details are required.');
        }
        if (!nextMsg || nextMsg.length < 3) {
          throw new TransactionError(400, 'Enquiry message is required (minimum 3 characters).');
        }

        enq.Customer_Name = nextName;
        enq.Business_Name = nextBusiness;
        enq.Email = nextEmail;
        enq.Mobile = nextMobile;
        enq.Requirement = nextReq;
        enq.Message = nextMsg;
        enq.Status = nextStatus;
        enq.Updated_At = new Date().toISOString();
        return normalizeEnquiryRecord(enq) || { ...enq };
      });

      if (!updated) {
        res.status(404).json({ ok: false, error: 'Enquiry not found.' });
        return;
      }
      await mirrorEnquiryToPostgres(updated);
      res.json({ ok: true, enquiry: updated });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: 'Unable to update enquiry.' });
    }
  });

  app.patch('/api/owner/enquiries/:id/status', requireAuth(['OWNER']), async (req, res) => {
    const id = String(req.params.id || '').trim();
    const candidate = String(req.body?.status || '')
      .trim()
      .toUpperCase()
      .replace(/[\s_]+/g, '-');
    if (!ENQUIRY_STATUSES.includes(candidate as typeof ENQUIRY_STATUSES[number])) {
      res.status(400).json({ ok: false, error: 'Invalid enquiry status.' });
      return;
    }
    const nextStatus = normalizeEnquiryStatus(candidate);
    const updated = await withStoreTransaction((store) => {
      const enq = (store.CUSTOMER_ENQUIRIES || []).find((e) => e && e.Enquiry_ID === id);
      if (!enq) return null;
      enq.Status = nextStatus;
      enq.Updated_At = new Date().toISOString();
      return normalizeEnquiryRecord(enq) || { ...enq };
    });
    if (!updated) {
      res.status(404).json({ ok: false, error: 'Enquiry not found.' });
      return;
    }
    await mirrorEnquiryToPostgres(updated);
    res.json({ ok: true, enquiry: updated });
  });

  app.delete('/api/owner/enquiries/:id', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const id = String(req.params.id || '').trim();
    const actor = req.user?.username || 'OWNER';
    const reason = String(req.body?.reason || req.query?.reason || 'Soft deleted by owner').trim().slice(0, 200);
    const removed = await withStoreTransaction((store) => {
      if (!Array.isArray(store.CUSTOMER_ENQUIRIES)) return null;
      const idx = store.CUSTOMER_ENQUIRIES.findIndex((e) => e && e.Enquiry_ID === id);
      if (idx === -1) return null;
      const [enq] = store.CUSTOMER_ENQUIRIES.splice(idx, 1);
      archiveToRecycleBin(store, {
        entityType: 'ENQUIRY',
        id: enq.Enquiry_ID,
        label: `${enq.Customer_Name} (${enq.Mobile})`,
        sublabel: enq.Requirement,
        deletedAt: new Date().toISOString(),
        deletedBy: actor,
        deletionReason: reason,
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: enq as unknown as Record<string, unknown>,
      });
      return enq;
    });
    if (!removed) {
      res.status(404).json({ ok: false, error: 'Enquiry not found.' });
      return;
    }
    await softDeleteEntityInPostgres('ENQUIRY', id, actor, reason);
    logErpAuditEvent({
      eventType: 'ENQUIRY_SOFT_DELETED',
      severity: 'WARN',
      user: req.user,
      ip: String(req.ip || ''),
      endpoint: req.path,
      recordId: id,
      extra: { reason },
    });
    res.json({ ok: true, softDeleted: true });
  });

  /* ---------- AUTOMATIC PRICING & GOOGLE SHEETS SYNCHRONIZATION ---------- */

  function getEffectivePricingSettings(store: StoreData): PricingSettingsConfig {
    return normalizePricingSettings(store.PRICING_SETTINGS || DEFAULT_PRICING_SETTINGS);
  }

  function mapRawSheetRowToPricingSnapshot(raw: Record<string, unknown>, idx: number): SheetPricingSnapshot | null {
    const snap = normalizeSheetProductSnapshot(raw, idx);
    if (!snap) return null;
    return {
      Product_ID: snap.Product_ID,
      Product_Name: snap.Product_Name,
      SKU: snap.SKU,
      Category: snap.Category,
      Brand: snap.Brand || '',
      MRP: Number(snap.MRP || 0),
      Retail_Price: Number(snap.Retail_Price || 0),
      Mechanic_Price: Number(snap.Mechanic_Price ?? 0),
      Purchase_Price: Number(snap.Purchase_Price ?? 0),
      Current_Stock: Number(snap.Current_Stock || 0),
      Minimum_Stock: Number(snap.Minimum_Stock || 0),
      Status: snap.Status,
      Image_URL: snap.Image_URL || '',
    };
  }

  async function readLiveSheetProductsForPricing(store: StoreData): Promise<{
    ok: boolean;
    error?: string;
    products: SheetPricingSnapshot[];
    source: 'google_sheets_owner';
    usedAuthenticatedSheetRead: boolean;
    sheetWarning?: string;
    ownerSheetToken: string;
    validatedUrl: URL | null;
  }> {
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const ownerSheetToken = rawUrl ? getCachedAppsScriptToken(rawUrl, 'OWNER') : '';
    const check = rawUrl ? validateAppsScriptUrl(rawUrl) : null;

    if (!check || !check.ok) {
      return {
        ok: false,
        error: check?.error || 'Google Apps Script Web App URL is not configured.',
        products: [],
        source: 'google_sheets_owner',
        usedAuthenticatedSheetRead: false,
        ownerSheetToken: '',
        validatedUrl: null,
      };
    }

    if (!ownerSheetToken) {
      return {
        ok: false,
        error:
          'Google Sheet Owner authentication is required to access private Purchase Price and Mechanic Price. Please authenticate your Owner account in Users & Settings → Google Sheet Owner Authentication.',
        products: [],
        source: 'google_sheets_owner',
        usedAuthenticatedSheetRead: false,
        ownerSheetToken: '',
        validatedUrl: check.url,
      };
    }

    try {
      const authResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        { action: 'getOwnerProducts', token: ownerSheetToken, bypassCache: true },
        30000
      );
      if ((authResp.ok === true || authResp.success === true) && Array.isArray(authResp.products)) {
        const snapshots: SheetPricingSnapshot[] = [];
        for (let i = 0; i < authResp.products.length; i++) {
          const s = mapRawSheetRowToPricingSnapshot(authResp.products[i], i);
          if (s) snapshots.push(s);
        }
        return {
          ok: true,
          products: snapshots,
          source: 'google_sheets_owner',
          usedAuthenticatedSheetRead: true,
          ownerSheetToken,
          validatedUrl: check.url,
        };
      }
      const errDetail = String(authResp.error || '').trim();
      return {
        ok: false,
        error: errDetail
          ? `Google Sheets Owner private feed error: ${errDetail}. Verify Apps Script v4.2 is deployed and your Owner session is active.`
          : 'Google Sheets Owner private feed returned an empty or invalid response.',
        products: [],
        source: 'google_sheets_owner',
        usedAuthenticatedSheetRead: false,
        ownerSheetToken,
        validatedUrl: check.url,
      };
    } catch (err) {
      return {
        ok: false,
        error:
          err instanceof Error
            ? `Could not reach Google Sheets Owner private feed: ${err.message}`
            : 'Could not reach Google Sheets Owner private feed.',
        products: [],
        source: 'google_sheets_owner',
        usedAuthenticatedSheetRead: false,
        ownerSheetToken,
        validatedUrl: check.url,
      };
    }
  }

  app.get('/api/owner/pricing/settings', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const settings = getEffectivePricingSettings(store);
    const brands = Array.from(
      new Set(
        store.PRODUCTS.map((p) => String(p.Brand || '').trim()).filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b));
    const categories = Array.from(
      new Set(
        store.PRODUCTS.map((p) => String(p.Category || '').trim()).filter(Boolean)
      )
    ).sort((a, b) => a.localeCompare(b));
    res.json({
      ok: true,
      settings,
      brands,
      categories,
      pricingVersion: Math.max(1, Number(store.PRICING_VERSION || 1)),
      lastPriceUpdatedAt: store.LAST_PRICE_UPDATED_AT || new Date().toISOString(),
    });
  });

  app.put('/api/owner/pricing/settings', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const body = req.body || {};
      const actor = req.user?.username || 'owner';
      const updated = await withStoreTransaction((store) => {
        const current = getEffectivePricingSettings(store);
        const next: PricingSettingsConfig = normalizePricingSettings({
          ...current,
          defaultRetailMarginPct:
            body.defaultRetailMarginPct !== undefined
              ? sanitizeMarginPct(body.defaultRetailMarginPct, current.defaultRetailMarginPct)
              : current.defaultRetailMarginPct,
          defaultMechanicMarginPct:
            body.defaultMechanicMarginPct !== undefined
              ? sanitizeMarginPct(body.defaultMechanicMarginPct, current.defaultMechanicMarginPct)
              : current.defaultMechanicMarginPct,
          minMarginFloorPct:
            body.minMarginFloorPct !== undefined
              ? sanitizeMarginPct(body.minMarginFloorPct, current.minMarginFloorPct ?? 0)
              : current.minMarginFloorPct ?? 0,
          autoCalcEnabled:
            typeof body.autoCalcEnabled === 'boolean' ? body.autoCalcEnabled : current.autoCalcEnabled,
          ownerApprovalRequired: true, // Always enforced for bulk pricing updates
          currencyPrecision:
            body.currencyPrecision !== undefined ? Number(body.currencyPrecision) : current.currencyPrecision,
          roundOffMode:
            body.roundOffMode !== undefined ? sanitizeRoundOffMode(body.roundOffMode) : current.roundOffMode,
          updatedAt: new Date().toISOString(),
          updatedBy: actor,
        });
        store.PRICING_SETTINGS = next;
        return next;
      });
      void mirrorPricingSettingsToPostgres(updated, actor);
      res.json({
        ok: true,
        settings: updated,
        notice: 'Pricing settings saved. Existing product prices were NOT modified. Use Old Stock Price Update to preview and approve recalculations.',
      });
    } catch (err) {
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Failed to save pricing settings.' });
    }
  });

  app.put('/api/owner/pricing/margins/category', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const category = String(req.body?.category || '').trim();
    const retailMarginPct = Number(req.body?.retailMarginPct);
    const mechanicMarginPct = Number(req.body?.mechanicMarginPct);
    const calculationMode = req.body?.calculationMode === 'FIXED_MARKUP' ? 'FIXED_MARKUP' : 'PERCENTAGE_MARGIN';
    const enabled = req.body?.enabled !== false;
    if (!category) {
      res.status(400).json({ ok: false, error: 'Category name is required.' });
      return;
    }
    if (!Number.isFinite(retailMarginPct) || retailMarginPct < 0 || !Number.isFinite(mechanicMarginPct) || mechanicMarginPct < 0) {
      res.status(400).json({ ok: false, error: 'Valid non-negative margin percentages are required.' });
      return;
    }
    const actor = req.user?.username || 'owner';
    const updatedAt = new Date().toISOString();
    const categoryKey = normalizeCategoryKey(category);
    const cleanRetail = roundCurrency(retailMarginPct, 2);
    const cleanMech = roundCurrency(mechanicMarginPct, 2);

    const settings = await withStoreTransaction((store) => {
      const current = getEffectivePricingSettings(store);
      const filtered = current.categoryMargins.filter((c) => normalizeCategoryKey(c.category) !== categoryKey);
      const next = normalizePricingSettings({
        ...current,
        categoryMargins: [
          ...filtered,
          { category, retailMarginPct: cleanRetail, mechanicMarginPct: cleanMech, calculationMode, enabled, updatedAt, updatedBy: actor },
        ],
        updatedAt,
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    void mirrorCategoryMarginToPostgres({
      categoryKey,
      category,
      retailMarginPct: cleanRetail,
      mechanicMarginPct: cleanMech,
      calculationMode,
      enabled,
      updatedBy: actor,
    });
    res.json({ ok: true, settings });
  });

  app.delete('/api/owner/pricing/margins/category/:category', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const categoryKey = normalizeCategoryKey(String(req.params.category || ''));
    const actor = req.user?.username || 'owner';
    const settings = await withStoreTransaction((store) => {
      const current = getEffectivePricingSettings(store);
      const next = normalizePricingSettings({
        ...current,
        categoryMargins: current.categoryMargins.filter((c) => normalizeCategoryKey(c.category) !== categoryKey),
        updatedAt: new Date().toISOString(),
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    res.json({ ok: true, settings });
  });

  app.put('/api/owner/pricing/margins/brand', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const brand = String(req.body?.brand || '').trim();
    const retailMarginPct = Number(req.body?.retailMarginPct);
    const mechanicMarginPct = Number(req.body?.mechanicMarginPct);
    if (!brand) {
      res.status(400).json({ ok: false, error: 'Brand name is required.' });
      return;
    }
    if (!Number.isFinite(retailMarginPct) || retailMarginPct < 0 || !Number.isFinite(mechanicMarginPct) || mechanicMarginPct < 0) {
      res.status(400).json({ ok: false, error: 'Valid non-negative margin percentages are required.' });
      return;
    }
    const actor = req.user?.username || 'owner';
    const updatedAt = new Date().toISOString();
    const brandKey = normalizeBrandKey(brand);
    const cleanRetail = roundCurrency(retailMarginPct, 2);
    const cleanMech = roundCurrency(mechanicMarginPct, 2);

    const settings = await withStoreTransaction((store) => {
      const current = getEffectivePricingSettings(store);
      const filtered = current.brandMargins.filter((b) => normalizeBrandKey(b.brand) !== brandKey);
      const next = normalizePricingSettings({
        ...current,
        brandMargins: [
          ...filtered,
          { brand, retailMarginPct: cleanRetail, mechanicMarginPct: cleanMech, updatedAt, updatedBy: actor },
        ],
        updatedAt,
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    void mirrorBrandMarginToPostgres({
      brandKey,
      brand,
      retailMarginPct: cleanRetail,
      mechanicMarginPct: cleanMech,
      updatedBy: actor,
    });
    res.json({ ok: true, settings });
  });

  app.delete('/api/owner/pricing/margins/brand/:brand', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const brandKey = normalizeBrandKey(String(req.params.brand || ''));
    const actor = req.user?.username || 'owner';
    const settings = await withStoreTransaction((store) => {
      const current = getEffectivePricingSettings(store);
      const next = normalizePricingSettings({
        ...current,
        brandMargins: current.brandMargins.filter((b) => normalizeBrandKey(b.brand) !== brandKey),
        updatedAt: new Date().toISOString(),
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    res.json({ ok: true, settings });
  });

  app.put('/api/owner/pricing/margins/product', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const productId = String(req.body?.productId || '').trim();
    const retailMarginPct = Number(req.body?.retailMarginPct);
    const mechanicMarginPct = Number(req.body?.mechanicMarginPct);
    if (!productId) {
      res.status(400).json({ ok: false, error: 'Product_ID is required.' });
      return;
    }
    if (!Number.isFinite(retailMarginPct) || retailMarginPct < 0 || !Number.isFinite(mechanicMarginPct) || mechanicMarginPct < 0) {
      res.status(400).json({ ok: false, error: 'Valid non-negative margin percentages are required.' });
      return;
    }
    const actor = req.user?.username || 'owner';
    const updatedAt = new Date().toISOString();
    const cleanRetail = roundCurrency(retailMarginPct, 2);
    const cleanMech = roundCurrency(mechanicMarginPct, 2);

    let sku = String(req.body?.sku || '').trim();
    let productName = String(req.body?.productName || '').trim();

    const settings = await withStoreTransaction((store) => {
      const matched = store.PRODUCTS.find((p) => p.Product_ID === productId);
      if (matched) {
        if (!sku) sku = matched.SKU;
        if (!productName) productName = matched.Product_Name;
      }
      const current = getEffectivePricingSettings(store);
      const filtered = current.productMargins.filter((pm) => pm.productId.trim() !== productId);
      const next = normalizePricingSettings({
        ...current,
        productMargins: [
          ...filtered,
          { productId, sku, productName, retailMarginPct: cleanRetail, mechanicMarginPct: cleanMech, updatedAt, updatedBy: actor },
        ],
        updatedAt,
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    void mirrorProductMarginToPostgres({
      productId,
      sku,
      productName,
      retailMarginPct: cleanRetail,
      mechanicMarginPct: cleanMech,
      updatedBy: actor,
    });
    res.json({ ok: true, settings });
  });

  app.delete('/api/owner/pricing/margins/product/:productId', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const productId = String(req.params.productId || '').trim();
    const actor = req.user?.username || 'owner';
    const settings = await withStoreTransaction((store) => {
      const current = getEffectivePricingSettings(store);
      const next = normalizePricingSettings({
        ...current,
        productMargins: current.productMargins.filter((pm) => pm.productId.trim() !== productId),
        updatedAt: new Date().toISOString(),
        updatedBy: actor,
      });
      store.PRICING_SETTINGS = next;
      return next;
    });
    res.json({ ok: true, settings });
  });

  app.post('/api/owner/pricing/calculate', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const settings = getEffectivePricingSettings(store);
    const body = req.body || {};
    const productId = String(body.productId || '').trim();
    const found = productId ? store.PRODUCTS.find((p) => p.Product_ID === productId) : undefined;
    const calc = calculateProductPricing({
      product: {
        Product_ID: productId || '',
        Brand: String(body.brand ?? found?.Brand ?? ''),
        MRP: Number(body.mrp ?? found?.MRP ?? 0),
        Purchase_Price: Number(body.purchasePrice ?? found?.Purchase_Price ?? 0),
      },
      purchasePriceOverride:
        body.purchasePrice !== undefined ? Number(body.purchasePrice) : undefined,
      settings,
      manualRetailPrice:
        body.manualRetailPrice !== undefined && body.manualRetailPrice !== null && body.manualRetailPrice !== ''
          ? Number(body.manualRetailPrice)
          : null,
      manualMechanicPrice:
        body.manualMechanicPrice !== undefined && body.manualMechanicPrice !== null && body.manualMechanicPrice !== ''
          ? Number(body.manualMechanicPrice)
          : null,
    });
    res.json({ ok: true, calculation: calc, settings });
  });

  // Read-only MRP-Based Automatic Pricing Preview (8% Retail, 15% Mechanic, Purchase Price strictly protected)
  app.post('/api/owner/pricing/mrp-preview', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const body = req.body || {};
    const retailDiscountPct = Number.isFinite(Number(body.retailDiscountPct))
      ? Math.max(0, Math.min(99.99, Number(body.retailDiscountPct)))
      : DEFAULT_MRP_RETAIL_DISCOUNT_PCT;
    const mechanicDiscountPct = Number.isFinite(Number(body.mechanicDiscountPct))
      ? Math.max(0, Math.min(99.99, Number(body.mechanicDiscountPct)))
      : DEFAULT_MRP_MECHANIC_DISCOUNT_PCT;

    // Single-item ad-hoc simulator mode (no DB changes)
    if (body.mrp !== undefined && body.purchasePrice !== undefined) {
      const result = calculateMrpBasedPricing({
        mrp: Number(body.mrp),
        purchasePrice: Number(body.purchasePrice),
        retailDiscountPct,
        mechanicDiscountPct,
      });
      res.json({ ok: true, retailDiscountPct, mechanicDiscountPct, result });
      return;
    }

    const activeProducts = (store.PRODUCTS || []).filter((p) => p.Status !== 'INACTIVE');
    const rows = activeProducts.map((p) => {
      const calc = calculateMrpBasedPricing({
        mrp: Number(p.MRP || 0),
        purchasePrice: Number(p.Purchase_Price || 0),
        retailDiscountPct,
        mechanicDiscountPct,
      });
      return {
        productId: p.Product_ID,
        sku: p.SKU,
        productName: p.Product_Name,
        category: p.Category || 'General',
        brand: p.Brand || '',
        currentRetailPrice: Number(p.Retail_Price || 0),
        currentMechanicPrice: Number(p.Mechanic_Price || 0),
        ...calc,
      };
    });

    res.json({
      ok: true,
      retailDiscountPct,
      mechanicDiscountPct,
      summary: {
        totalProducts: rows.length,
        validCount: rows.filter((r) => r.isValidForSync).length,
        floorAdjustedCount: rows.filter((r) => r.mechanicFloorAdjusted || r.retailFloorAdjusted).length,
        flaggedForReviewCount: rows.filter((r) => r.flaggedForOwnerReview).length,
      },
      rows,
    });
  });

  function buildLocalPostgresPricingSnapshots(store: StoreData): SheetPricingSnapshot[] {
    return (store.PRODUCTS || []).map((p) => ({
      Product_ID: p.Product_ID,
      Product_Name: p.Product_Name,
      SKU: p.SKU,
      Category: p.Category || 'General',
      Brand: p.Brand || '',
      MRP: Number(p.MRP || 0),
      Retail_Price: Number(p.Retail_Price || 0),
      Mechanic_Price: Number(p.Mechanic_Price || 0),
      Purchase_Price: Number(p.Purchase_Price || 0),
      Current_Stock: Number(p.Current_Stock || 0),
      Minimum_Stock: Number(p.Minimum_Stock || 0),
      Status: p.Status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL: p.Image_URL || '',
    }));
  }

  function mergeApprovedPricesOntoSheetSnapshots(
    sheetSnaps: SheetPricingSnapshot[],
    store: StoreData
  ): SheetPricingSnapshot[] {
    const existingById = new Map<string, ProductRecord>();
    for (const p of store.PRODUCTS || []) existingById.set(p.Product_ID, p);
    const unsyncedPids = new Set<string>();
    for (const b of store.PRICE_UPDATE_BATCHES || []) {
      if (b.sheetsSyncStatus === 'FAILED' || b.sheetsSyncStatus === 'PARTIAL' || b.sheetsSyncStatus === 'PENDING') {
        for (const r of b.backupRecords || []) {
          if (!b.failedProductIds || b.failedProductIds.length === 0 || b.failedProductIds.includes(r.productId)) {
            unsyncedPids.add(r.productId);
          }
        }
      }
    }
    return sheetSnaps.map((snap) => {
      const local = existingById.get(snap.Product_ID);
      if (!local) return snap;
      if (unsyncedPids.has(snap.Product_ID) || Number(local.Pricing_Version || 1) > 1) {
        return {
          ...snap,
          Retail_Price: local.Retail_Price > 0 ? local.Retail_Price : snap.Retail_Price,
          Mechanic_Price: local.Mechanic_Price > 0 ? local.Mechanic_Price : snap.Mechanic_Price,
        };
      }
      return snap;
    });
  }

  async function syncBatchToGoogleSheets(
    store: StoreData,
    records: Array<{ productId: string; sku: string; retailPrice: number; mechanicPrice: number }>,
    enforceMrp = true
  ): Promise<{
    sheetsSyncStatus: 'SYNCED' | 'PARTIAL' | 'FAILED';
    failedProductIds: string[];
    driveBackupUrl: string;
    errorsByPid: Map<string, string>;
    syncWarning?: string;
    postSnapshots?: SheetPricingSnapshot[];
  }> {
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const check = rawUrl ? validateAppsScriptUrl(rawUrl) : null;
    const ownerSheetToken = rawUrl ? getCachedAppsScriptToken(rawUrl, 'OWNER') : '';
    const errorsByPid = new Map<string, string>();
    let driveBackupUrl = '';

    if (!check || !check.ok || !ownerSheetToken) {
      const reason = !check?.ok
        ? check?.error || 'Google Apps Script URL is not configured.'
        : 'Owner Google Sheets authentication session is not active.';
      for (const r of records) errorsByPid.set(r.productId, reason);
      return {
        sheetsSyncStatus: 'FAILED',
        failedProductIds: records.map((r) => r.productId),
        driveBackupUrl: '',
        errorsByPid,
        syncWarning: reason,
      };
    }

    const BATCH_SIZE = 150;
    for (let start = 0; start < records.length; start += BATCH_SIZE) {
      const chunk = records.slice(start, start + BATCH_SIZE);
      try {
        const updateResp = await callAppsScript<{
          updated?: number;
          failed?: number;
          backupFileUrl?: string;
          results?: Array<{ productId?: string; ok?: boolean; error?: string }>;
        }>(
          check.url,
          {
            action: 'updatePricesBatch',
            token: ownerSheetToken,
            enforceMrp,
            createDriveBackup: start === 0,
            items: chunk,
          },
          45000
        );

        if (!(updateResp.ok === true || updateResp.success === true)) {
          const msg = String(updateResp.error || 'Google Sheets batch update failed.');
          for (const it of chunk) errorsByPid.set(it.productId, msg);
          continue;
        }
        if (updateResp.backupFileUrl && !driveBackupUrl) {
          driveBackupUrl = String(updateResp.backupFileUrl);
        }
        if (Array.isArray(updateResp.results)) {
          for (const r of updateResp.results) {
            const rPid = String(r.productId || '').trim();
            if (rPid && r.ok !== true) {
              errorsByPid.set(rPid, r.error || 'Google Sheets update failed for this row.');
            }
          }
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Google Sheets request timed out.';
        for (const it of chunk) errorsByPid.set(it.productId, msg);
      }
    }

    let postSnapshots: SheetPricingSnapshot[] | undefined;
    try {
      const verifyResp = await callAppsScript<{ products?: Array<Record<string, unknown>> }>(
        check.url,
        { action: 'getOwnerProducts', token: ownerSheetToken, bypassCache: true },
        30000
      );
      if ((verifyResp.ok === true || verifyResp.success === true) && Array.isArray(verifyResp.products)) {
        postSnapshots = [];
        for (let i = 0; i < verifyResp.products.length; i++) {
          const snap = mapRawSheetRowToPricingSnapshot(verifyResp.products[i], i);
          if (snap) postSnapshots.push(snap);
        }
      }
    } catch {
      // If readback fails even though PG succeeded, mark affected items cleanly
    }

    const failedIds = Array.from(errorsByPid.keys());
    const sheetsSyncStatus: 'SYNCED' | 'PARTIAL' | 'FAILED' =
      failedIds.length === 0
        ? 'SYNCED'
        : failedIds.length >= records.length
          ? 'FAILED'
          : 'PARTIAL';

    return {
      sheetsSyncStatus,
      failedProductIds: failedIds,
      driveBackupUrl,
      errorsByPid,
      ...(postSnapshots ? { postSnapshots } : {}),
    };
  }

  app.post('/api/owner/pricing/old-stock/preview', requireAuth(['OWNER']), async (req, res) => {
    try {
      const store = loadStore();
      const settings = getEffectivePricingSettings(store);
      const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
      const sheetData = rawUrl ? await readLiveSheetProductsForPricing(store) : null;

      let sourceProducts: SheetPricingSnapshot[] = [];
      let sourceLabel: 'google_sheets_owner' | 'local_mirror' = 'local_mirror';
      let usedAuthenticatedSheetRead = false;
      let sheetWarning: string | undefined;

      if (sheetData && sheetData.ok) {
        sourceProducts = mergeApprovedPricesOntoSheetSnapshots(sheetData.products, store);
        sourceLabel = 'google_sheets_owner';
        usedAuthenticatedSheetRead = true;
      } else if (sheetData && !sheetData.ok) {
        // NEVER fall back silently to public v4.0 feed; only allow PostgreSQL master if Apps Script URL is not configured OR explicit offline fallback requested
        if (store.PRODUCTS.length > 0 && req.body?.allowPostgresFallback === true) {
          sourceProducts = buildLocalPostgresPricingSnapshots(store);
          sourceLabel = 'local_mirror';
          sheetWarning = sheetData.error;
        } else {
          res.status(400).json({
            ok: false,
            error:
              sheetData.error ||
              'Google Sheet Owner authentication is required to access private Purchase Price and Mechanic Price.',
          });
          return;
        }
      } else {
        sourceProducts = buildLocalPostgresPricingSnapshots(store);
        sourceLabel = 'local_mirror';
      }

      const overrideGlobalMargins =
        req.body?.retailMarginPct !== undefined || req.body?.mechanicMarginPct !== undefined
          ? {
              retailMarginPct:
                req.body?.retailMarginPct !== undefined && req.body?.retailMarginPct !== ''
                  ? Number(req.body.retailMarginPct)
                  : undefined,
              mechanicMarginPct:
                req.body?.mechanicMarginPct !== undefined && req.body?.mechanicMarginPct !== ''
                  ? Number(req.body.mechanicMarginPct)
                  : undefined,
            }
          : null;

      const manualOverridesByPid =
        req.body?.manualOverridesByPid && typeof req.body.manualOverridesByPid === 'object'
          ? (req.body.manualOverridesByPid as Record<string, { retailPrice?: number; mechanicPrice?: number }>)
          : undefined;

      const preview = buildOldStockPreview(sourceProducts, settings, {
        overrideGlobalMargins,
        manualOverridesByPid,
      });

      res.json({
        ok: true,
        source: sourceLabel,
        usedAuthenticatedSheetRead,
        ...(sheetWarning ? { sheetWarning } : {}),
        pricingVersion: Math.max(1, Number(store.PRICING_VERSION || 1)),
        lastPriceUpdatedAt: store.LAST_PRICE_UPDATED_AT || new Date().toISOString(),
        settings,
        rows: preview.rows,
        summary: preview.summary,
        duplicateSkuMap: preview.duplicateSkuMap,
      });
    } catch (err) {
      res.status(500).json({
        ok: false,
        error: err instanceof Error ? err.message : 'Unable to build Old Stock pricing preview.',
      });
    }
  });

  app.post('/api/owner/pricing/old-stock/apply', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    if (req.body?.approved !== true) {
      res.status(400).json({
        ok: false,
        error: 'Explicit Owner approval is required before updating prices.',
      });
      return;
    }

    const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rawItems.length === 0) {
      res.status(400).json({ ok: false, error: 'Select at least one valid product to update.' });
      return;
    }

    const store = loadStore();
    const settings = getEffectivePricingSettings(store);
    const rawUrl = String(store.SETTINGS.appsScriptUrl || '').trim();
    const sheetData = rawUrl ? await readLiveSheetProductsForPricing(store) : null;

    let preSnapshots: SheetPricingSnapshot[] = [];
    if (sheetData && sheetData.ok) {
      preSnapshots = mergeApprovedPricesOntoSheetSnapshots(sheetData.products, store);
    } else if (store.PRODUCTS.length > 0 && (!rawUrl || req.body?.allowPostgresFallback === true)) {
      preSnapshots = buildLocalPostgresPricingSnapshots(store);
    } else {
      res.status(400).json({
        ok: false,
        error:
          sheetData?.error ||
          'Authenticate with your Google Sheets Owner account in Users & Settings before applying bulk price updates.',
      });
      return;
    }

    const preByPid = new Map<string, SheetPricingSnapshot>();
    for (const s of preSnapshots) {
      preByPid.set(s.Product_ID.trim(), s);
    }

    const validToUpdate: Array<{
      productId: string;
      sku: string;
      productName: string;
      brand: string;
      mrp: number;
      purchasePriceUsed: number;
      previousRetailPrice: number;
      newRetailPrice: number;
      previousMechanicPrice: number;
      newMechanicPrice: number;
      retailMarginPct: number;
      mechanicMarginPct: number;
      marginSource: MarginSource;
    }> = [];
    const validationErrors: Array<{ productId: string; sku: string; message: string }> = [];
    const seenPids = new Set<string>();

    for (const raw of rawItems as Array<Record<string, unknown>>) {
      const pid = String(raw.productId || '').trim();
      if (!pid || isSyntheticProductId(pid) || seenPids.has(pid)) {
        validationErrors.push({
          productId: pid || '(missing)',
          sku: String(raw.sku || ''),
          message: !pid
            ? 'Missing Product_ID.'
            : isSyntheticProductId(pid)
            ? `Synthetic Product_ID "${pid}" is blocked from pricing updates.`
            : 'Duplicate Product_ID in approval batch.',
        });
        continue;
      }
      seenPids.add(pid);

      const pre = preByPid.get(pid);
      if (!pre) {
        validationErrors.push({
          productId: pid,
          sku: String(raw.sku || ''),
          message: 'Product_ID not found in active product catalog.',
        });
        continue;
      }

      const newRetail = roundCurrency(Number(raw.newRetailPrice), 2);
      const newMech = roundCurrency(Number(raw.newMechanicPrice), 2);
      const issues = validateProductPricing({
        productId: pid,
        mrp: pre.MRP,
        purchasePrice: pre.Purchase_Price,
        retailPrice: newRetail,
        mechanicPrice: newMech,
        minMarginFloorPct: settings.minMarginFloorPct ?? 0,
      });
      const blocking = issues.filter((i) => i.severity === 'error');
      if (blocking.length > 0) {
        validationErrors.push({
          productId: pid,
          sku: pre.SKU,
          message: blocking.map((b) => b.message).join(' '),
        });
        continue;
      }

      const srcRaw = String(raw.marginSource || 'GLOBAL').toUpperCase();
      validToUpdate.push({
        productId: pid,
        sku: pre.SKU,
        productName: pre.Product_Name,
        brand: pre.Brand || '',
        mrp: pre.MRP,
        purchasePriceUsed: pre.Purchase_Price,
        previousRetailPrice: pre.Retail_Price,
        newRetailPrice: newRetail,
        previousMechanicPrice: pre.Mechanic_Price,
        newMechanicPrice: newMech,
        retailMarginPct: roundCurrency(Number(raw.retailMarginPct || 0), 2),
        mechanicMarginPct: roundCurrency(Number(raw.mechanicMarginPct || 0), 2),
        marginSource:
          srcRaw === 'PRODUCT' || srcRaw === 'CATEGORY' || srcRaw === 'BRAND' ? srcRaw : 'GLOBAL',
      });
    }

    if (validToUpdate.length === 0) {
      res.status(400).json({
        ok: false,
        error: 'No valid products passed MRP, Min Margin Floor & Product_ID validation. Nothing was updated.',
        validationErrors,
      });
      return;
    }

    const batchId = `PUPD-${Date.now()}`;
    const actor = req.user?.username || 'owner';
    const createdAt = new Date().toISOString();

    const backupRecords: PriceBatchBackupEntry[] = validToUpdate.map((item) => ({
      productId: item.productId,
      sku: item.sku,
      productName: item.productName,
      brand: item.brand,
      mrp: item.mrp,
      purchasePrice: item.purchasePriceUsed,
      previousRetailPrice: item.previousRetailPrice,
      newRetailPrice: item.newRetailPrice,
      previousMechanicPrice: item.previousMechanicPrice,
      newMechanicPrice: item.newMechanicPrice,
    }));

    const localBackupFile = `auto-price-backup-${batchId}.json`;
    const localBackupPath = path.resolve(BACKUPS_DIR, localBackupFile);
    if (!fs.existsSync(BACKUPS_DIR)) fs.mkdirSync(BACKUPS_DIR, { recursive: true });
    if (!localBackupPath.startsWith(BACKUPS_DIR + path.sep)) {
      res.status(400).json({ ok: false, error: 'Invalid backup destination.' });
      return;
    }
    fs.writeFileSync(
      localBackupPath,
      JSON.stringify({ batchId, createdAt, performedBy: actor, count: backupRecords.length, rows: backupRecords }, null, 2),
      'utf8'
    );

    // 1. COMMIT APPROVED PRICES TO POSTGRESQL / PRIMARY PRODUCT MASTER FIRST (SINGLE SOURCE OF TRUTH)
    const updatedProductsToMirror: ProductRecord[] = [];
    const nextPricingVersion = await withStoreTransaction((s) => {
      const nextVer = Math.max(1, Number(s.PRICING_VERSION || 1)) + 1;
      s.PRICING_VERSION = nextVer;
      s.LAST_PRICE_UPDATED_AT = createdAt;

      const byPidUpdate = new Map(validToUpdate.map((u) => [u.productId, u]));
      for (const p of s.PRODUCTS) {
        const upd = byPidUpdate.get(p.Product_ID);
        if (!upd) continue;
        p.Retail_Price = upd.newRetailPrice;
        p.Mechanic_Price = upd.newMechanicPrice;
        p.Pricing_Version = nextVer;
        p.Last_Price_Updated_At = createdAt;
        updatedProductsToMirror.push({ ...p });
      }
      // Also seed products from sheet if PG wasn't seeded yet
      for (const upd of validToUpdate) {
        if (!s.PRODUCTS.some((p) => p.Product_ID === upd.productId)) {
          const snap = preByPid.get(upd.productId);
          if (snap) {
            const added: ProductRecord = {
              Product_ID: snap.Product_ID,
              Product_Name: snap.Product_Name,
              SKU: snap.SKU,
              Category: snap.Category,
              ...(snap.Brand ? { Brand: snap.Brand } : {}),
              MRP: snap.MRP,
              Retail_Price: upd.newRetailPrice,
              Mechanic_Price: upd.newMechanicPrice,
              Purchase_Price: snap.Purchase_Price,
              Current_Stock: snap.Current_Stock,
              Minimum_Stock: snap.Minimum_Stock,
              Status: snap.Status,
              Image_URL: snap.Image_URL,
              Pricing_Version: nextVer,
              Last_Price_Updated_At: createdAt,
            };
            s.PRODUCTS.push(added);
            updatedProductsToMirror.push(added);
          }
        }
      }
      return nextVer;
    });

    await syncProductsToPostgres(updatedProductsToMirror, nextPricingVersion, createdAt);

    // 2. ATTEMPT GOOGLE SHEETS SYNCHRONIZATION SEPARATELY (NEVER BLOCKS OR REVERTS APPROVED PG PRICES)
    const syncOutcome = await syncBatchToGoogleSheets(
      store,
      validToUpdate.map((u) => ({
        productId: u.productId,
        sku: u.sku,
        retailPrice: u.newRetailPrice,
        mechanicPrice: u.newMechanicPrice,
      })),
      true
    );

    const results = validToUpdate.map((u) => {
      const sheetErr = syncOutcome.errorsByPid.get(u.productId);
      return {
        productId: u.productId,
        sku: u.sku,
        productName: u.productName,
        brand: u.brand,
        previousRetailPrice: u.previousRetailPrice,
        newRetailPrice: u.newRetailPrice,
        verifiedRetailPrice: sheetErr ? null : u.newRetailPrice,
        previousMechanicPrice: u.previousMechanicPrice,
        newMechanicPrice: u.newMechanicPrice,
        verifiedMechanicPrice: sheetErr ? null : u.newMechanicPrice,
        otherColumnsPreserved: true,
        status: 'UPDATED' as const,
        message: sheetErr
          ? `Approved in PostgreSQL (v${nextPricingVersion}). Google Sheets sync pending: ${sheetErr}`
          : `Approved in PostgreSQL (v${nextPricingVersion}) & synced to Google Sheets.`,
      };
    });

    const batchStatus: PriceUpdateBatchRecord['status'] =
      syncOutcome.sheetsSyncStatus === 'PARTIAL'
        ? 'PARTIAL'
        : 'COMPLETED';

    const batchRecord: PriceUpdateBatchRecord = {
      batchId,
      pricingVersion: nextPricingVersion,
      updateType: 'Old Stock Bulk Price Update',
      status: batchStatus,
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      performedBy: actor,
      createdAt,
      totalSelected: rawItems.length,
      updatedCount: validToUpdate.length,
      failedCount: syncOutcome.failedProductIds.length,
      skippedCount: Math.max(0, rawItems.length - validToUpdate.length - validationErrors.length),
      validationErrorCount: validationErrors.length,
      failedProductIds: syncOutcome.failedProductIds,
      lastSyncAttemptAt: new Date().toISOString(),
      driveBackupUrl: syncOutcome.driveBackupUrl || undefined,
      localBackupFile,
      backupRecords,
      notes: String(req.body?.notes || '').trim(),
    };

    const versionEntry: PricingVersionRecord = {
      version: nextPricingVersion,
      batchId,
      publishedBy: actor,
      publishedAt: createdAt,
      updatedCount: validToUpdate.length,
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      failedCount: syncOutcome.failedProductIds.length,
      notes: String(req.body?.notes || '').trim(),
    };

    const historyEntries: PriceHistoryAuditRecord[] = validToUpdate.map((src) => {
      const sheetErr = syncOutcome.errorsByPid.get(src.productId);
      return {
        historyId: `PH-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        batchId,
        productId: src.productId,
        productName: src.productName,
        sku: src.sku,
        brand: src.brand || '',
        previousPurchasePrice: src.purchasePriceUsed,
        purchasePriceUsed: src.purchasePriceUsed,
        mrp: src.mrp,
        previousRetailPrice: src.previousRetailPrice,
        newRetailPrice: src.newRetailPrice,
        previousMechanicPrice: src.previousMechanicPrice,
        newMechanicPrice: src.newMechanicPrice,
        retailMarginPct: src.retailMarginPct,
        mechanicMarginPct: src.mechanicMarginPct,
        marginSource: src.marginSource,
        updateType: 'Old Stock Bulk Price Update',
        updatedBy: actor,
        approvalDate: createdAt,
        approvalStatus: 'APPROVED',
        sheetsSyncStatus: sheetErr ? 'FAILED' : 'SYNCED',
        ...(sheetErr ? { errorDetails: sheetErr } : {}),
      };
    });

    await withStoreTransaction((s) => {
      if (!Array.isArray(s.PRICING_VERSIONS)) s.PRICING_VERSIONS = [];
      s.PRICING_VERSIONS.unshift(versionEntry);
      if (!Array.isArray(s.PRICE_UPDATE_BATCHES)) s.PRICE_UPDATE_BATCHES = [];
      s.PRICE_UPDATE_BATCHES.unshift(batchRecord);
      if (!Array.isArray(s.PRICE_HISTORY_AUDIT)) s.PRICE_HISTORY_AUDIT = [];
      s.PRICE_HISTORY_AUDIT = [...historyEntries, ...s.PRICE_HISTORY_AUDIT].slice(0, 10000);
    });

    void mirrorPricingVersionToPostgres(versionEntry);
    void mirrorPriceBatchToPostgres(batchRecord);
    void mirrorPriceHistoryEntriesToPostgres(historyEntries);
    publicSheetCatalogCache = null;
    mechanicSheetCatalogCache = null;
    invalidateOwnerProductsSyncCache();

    res.json({
      ok: true,
      approvedInDatabase: true,
      pricingVersion: nextPricingVersion,
      lastPriceUpdatedAt: createdAt,
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      ...(syncOutcome.syncWarning ? { sheetsWarning: syncOutcome.syncWarning } : {}),
      batch: batchRecord,
      validationErrors,
      results,
    });
  });

  app.post('/api/owner/pricing/batches/:batchId/retry-sheets-sync', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const batchId = String(req.params.batchId || '').trim();
    const store = loadStore();
    const batch = (store.PRICE_UPDATE_BATCHES || []).find((b) => b.batchId === batchId);
    if (!batch) {
      res.status(404).json({ ok: false, error: 'Price update batch not found.' });
      return;
    }
    const targetRecords = (batch.backupRecords || []).map((rec) => {
      const currentProd = store.PRODUCTS.find((p) => p.Product_ID === rec.productId);
      return {
        productId: rec.productId,
        sku: rec.sku,
        retailPrice: currentProd ? currentProd.Retail_Price : rec.newRetailPrice,
        mechanicPrice: currentProd ? currentProd.Mechanic_Price : rec.newMechanicPrice,
      };
    });
    if (targetRecords.length === 0) {
      res.status(400).json({ ok: false, error: 'No records to sync in this batch.' });
      return;
    }

    const syncOutcome = await syncBatchToGoogleSheets(store, targetRecords, true);
    const attemptedAt = new Date().toISOString();

    const updatedBatch = await withStoreTransaction((s) => {
      const b = (s.PRICE_UPDATE_BATCHES || []).find((item) => item.batchId === batchId);
      if (!b) return null;
      b.sheetsSyncStatus = syncOutcome.sheetsSyncStatus;
      b.failedProductIds = syncOutcome.failedProductIds;
      b.failedCount = syncOutcome.failedProductIds.length;
      b.lastSyncAttemptAt = attemptedAt;
      if (syncOutcome.sheetsSyncStatus === 'SYNCED' && b.status !== 'ROLLED_BACK') {
        b.status = 'COMPLETED';
      }
      if (b.pricingVersion && Array.isArray(s.PRICING_VERSIONS)) {
        const pv = s.PRICING_VERSIONS.find((v) => v.version === b.pricingVersion);
        if (pv) {
          pv.sheetsSyncStatus = syncOutcome.sheetsSyncStatus;
          pv.failedCount = syncOutcome.failedProductIds.length;
        }
      }
      return { ...b };
    });

    if (updatedBatch) {
      void mirrorPriceBatchToPostgres(updatedBatch);
      if (updatedBatch.pricingVersion) {
        void mirrorPricingVersionToPostgres({
          version: updatedBatch.pricingVersion,
          batchId: updatedBatch.batchId,
          publishedBy: updatedBatch.performedBy,
          publishedAt: updatedBatch.createdAt,
          updatedCount: updatedBatch.updatedCount,
          sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
          failedCount: syncOutcome.failedProductIds.length,
        });
      }
    }

    res.json({
      ok: syncOutcome.sheetsSyncStatus === 'SYNCED',
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      failedProductIds: syncOutcome.failedProductIds,
      ...(syncOutcome.syncWarning ? { error: syncOutcome.syncWarning } : {}),
      batch: updatedBatch,
    });
  });

  app.get('/api/owner/pricing/batches', requireAuth(['OWNER']), (_req, res) => {
    const store = loadStore();
    const batches = Array.isArray(store.PRICE_UPDATE_BATCHES) ? store.PRICE_UPDATE_BATCHES : [];
    res.json({
      ok: true,
      batches,
      pricingVersion: Math.max(1, Number(store.PRICING_VERSION || 1)),
      lastPriceUpdatedAt: store.LAST_PRICE_UPDATED_AT || new Date().toISOString(),
    });
  });

  app.post('/api/owner/pricing/batches/:batchId/rollback', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    const batchId = String(req.params.batchId || '').trim();
    const store = loadStore();
    const batches = Array.isArray(store.PRICE_UPDATE_BATCHES) ? store.PRICE_UPDATE_BATCHES : [];
    const batch = batches.find((b) => b.batchId === batchId);
    if (!batch) {
      res.status(404).json({ ok: false, error: 'Price update batch not found.' });
      return;
    }
    if (!Array.isArray(batch.backupRecords) || batch.backupRecords.length === 0) {
      res.status(400).json({ ok: false, error: 'This batch has no backup records available for rollback.' });
      return;
    }

    const actor = req.user?.username || 'owner';
    const rolledBackAt = new Date().toISOString();

    // Commit rollback to PostgreSQL/store FIRST
    const restoredProducts: ProductRecord[] = [];
    const nextPricingVersion = await withStoreTransaction((s) => {
      const nextVer = Math.max(1, Number(s.PRICING_VERSION || 1)) + 1;
      s.PRICING_VERSION = nextVer;
      s.LAST_PRICE_UPDATED_AT = rolledBackAt;
      const byPid = new Map(batch.backupRecords.map((b) => [b.productId, b]));
      for (const p of s.PRODUCTS) {
        const rec = byPid.get(p.Product_ID);
        if (!rec) continue;
        p.Retail_Price = rec.previousRetailPrice;
        p.Mechanic_Price = rec.previousMechanicPrice;
        p.Pricing_Version = nextVer;
        p.Last_Price_Updated_At = rolledBackAt;
        restoredProducts.push({ ...p });
      }
      return nextVer;
    });
    await syncProductsToPostgres(restoredProducts, nextPricingVersion, rolledBackAt);

    // Sync rollback to Google Sheets separately
    const syncOutcome = await syncBatchToGoogleSheets(
      store,
      batch.backupRecords.map((rec) => ({
        productId: rec.productId,
        sku: rec.sku,
        retailPrice: rec.previousRetailPrice,
        mechanicPrice: rec.previousMechanicPrice,
      })),
      false
    );

    const rollbackAudit: PriceHistoryAuditRecord[] = batch.backupRecords.map((orig) => {
      const sheetErr = syncOutcome.errorsByPid.get(orig.productId);
      return {
        historyId: `PH-RB-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`,
        batchId,
        productId: orig.productId,
        productName: orig.productName,
        sku: orig.sku,
        brand: orig.brand || '',
        previousPurchasePrice: orig.purchasePrice,
        purchasePriceUsed: orig.purchasePrice,
        mrp: orig.mrp,
        previousRetailPrice: orig.newRetailPrice,
        newRetailPrice: orig.previousRetailPrice,
        previousMechanicPrice: orig.newMechanicPrice,
        newMechanicPrice: orig.previousMechanicPrice,
        retailMarginPct: 0,
        mechanicMarginPct: 0,
        updateType: 'Price Rollback',
        updatedBy: actor,
        approvalDate: rolledBackAt,
        approvalStatus: 'ROLLED_BACK',
        sheetsSyncStatus: sheetErr ? 'FAILED' : 'SYNCED',
        ...(sheetErr ? { errorDetails: sheetErr } : {}),
      };
    });

    let updatedBatch: PriceUpdateBatchRecord | null = null;
    await withStoreTransaction((s) => {
      if (Array.isArray(s.PRICE_UPDATE_BATCHES)) {
        const target = s.PRICE_UPDATE_BATCHES.find((b) => b.batchId === batchId);
        if (target) {
          target.status = 'ROLLED_BACK';
          target.sheetsSyncStatus = syncOutcome.sheetsSyncStatus;
          target.failedProductIds = syncOutcome.failedProductIds;
          target.rolledBackAt = rolledBackAt;
          target.rolledBackBy = actor;
          updatedBatch = { ...target };
        }
      }
      if (!Array.isArray(s.PRICING_VERSIONS)) s.PRICING_VERSIONS = [];
      s.PRICING_VERSIONS.unshift({
        version: nextPricingVersion,
        batchId,
        publishedBy: actor,
        publishedAt: rolledBackAt,
        updatedCount: batch.backupRecords.length,
        sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
        failedCount: syncOutcome.failedProductIds.length,
        notes: `Rollback of batch ${batchId}`,
      });
      if (!Array.isArray(s.PRICE_HISTORY_AUDIT)) s.PRICE_HISTORY_AUDIT = [];
      s.PRICE_HISTORY_AUDIT = [...rollbackAudit, ...s.PRICE_HISTORY_AUDIT].slice(0, 10000);
    });

    if (updatedBatch) void mirrorPriceBatchToPostgres(updatedBatch);
    void mirrorPricingVersionToPostgres({
      version: nextPricingVersion,
      batchId,
      publishedBy: actor,
      publishedAt: rolledBackAt,
      updatedCount: batch.backupRecords.length,
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      failedCount: syncOutcome.failedProductIds.length,
      notes: `Rollback of batch ${batchId}`,
    });
    void mirrorPriceHistoryEntriesToPostgres(rollbackAudit);
    publicSheetCatalogCache = null;
    mechanicSheetCatalogCache = null;
    invalidateOwnerProductsSyncCache();

    res.json({
      ok: true,
      pricingVersion: nextPricingVersion,
      lastPriceUpdatedAt: rolledBackAt,
      sheetsSyncStatus: syncOutcome.sheetsSyncStatus,
      batch: updatedBatch,
      restoredCount: restoredProducts.length,
      failedCount: syncOutcome.failedProductIds.length,
    });
  });

  /* ---------- DUAL MECHANIC LOYALTY & REWARD WALLET ROUTES ---------- */

  app.get('/api/mechanic/loyalty', requireAuth(['MECHANIC']), (req: AuthenticatedRequest, res) => {
    const store = loadStore();
    const mechanicUserId = req.user?.userId || '';
    const monthKey = String(req.query.month || toMonthKey()).trim().slice(0, 7) || toMonthKey();
    const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
    const stats = getMechanicMonthlyEligibleStats(store, mechanicUserId, monthKey);
    const wallet = computeMechanicWalletSnapshot(store, mechanicUserId);
    const approval = (store.MECHANIC_REWARD_APPROVALS || []).find(
      (a) => a.approvalKey === `${mechanicUserId}:${monthKey}`
    );
    const invoiceDiscounts = (store.MECHANIC_INVOICE_DISCOUNTS || [])
      .filter((d) => d.mechanicUserId === mechanicUserId && d.monthKey === monthKey)
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      monthKey,
      programEnabled: config.enabled,
      allowWalletWithInvoiceDiscount: config.allowWalletWithInvoiceDiscount,
      minMarginFloorPct: config.minMarginFloorPct,
      slabs: config.slabs.filter((s) => s.enabled),
      summary: {
        monthlyPurchaseTotal: stats.eligiblePurchaseTotal,
        grossPurchaseTotal: stats.grossPurchaseTotal,
        invoiceCount: stats.invoiceCount,
        currentSlab: stats.currentSlab,
        nextSlab: stats.nextSlab,
        amountNeededForNextSlab: stats.amountToNextSlab,
        progressPct: stats.progressPct,
        currentDiscountPct: stats.currentSlab?.invoiceDiscountPct ?? 0,
        invoiceDiscountSavedThisMonth: stats.totalInvoiceDiscounts,
        monthEndRewardPct: stats.currentSlab?.monthEndRewardPct ?? 0,
        pendingMonthEndReward:
          approval?.approvalStatus === 'REJECTED'
            ? 0
            : approval?.approvalStatus === 'SETTLED' || approval?.approvalStatus === 'APPROVED'
              ? approval.estimatedRewardAmount
              : stats.estimatedMonthEndReward,
        monthApprovalStatus: approval?.approvalStatus || 'PENDING',
        settlementMethod: approval?.settlementMethod || null,
        creditNoteNumber: approval?.creditNoteNumber || null,
        approvedWalletBalance: wallet.availableBalance,
        spendableWalletBalance: wallet.spendableBalance,
        pendingRedemptionAmount: wallet.pendingRedemptionAmount,
        nextExpiringAmount: wallet.nextExpiringAmount,
        nextExpiringAt: wallet.nextExpiringAt,
      },
      wallet,
      invoiceDiscounts,
    });
  });

  app.post('/api/mechanic/wallet/redeem-request', requireAuth(['MECHANIC']), async (req: AuthenticatedRequest, res) => {
    try {
      const mechanicUserId = req.user?.userId || '';
      const amount = roundCurrency(Number(req.body?.amount || 0), 2);
      const notes = String(req.body?.notes || '').trim().slice(0, 240);
      if (!Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ ok: false, error: 'Enter a valid redemption amount greater than ₹0.' });
        return;
      }

      const createdEntry = await withStoreTransaction((store) => {
        const mech = store.USERS.find((u) => u.User_ID === mechanicUserId && u.Role === 'MECHANIC' && u.Active);
        if (!mech) {
          throw new TransactionError(403, 'Active mechanic account is required.');
        }
        const wallet = computeMechanicWalletSnapshot(store, mechanicUserId);
        if (amount > wallet.spendableBalance) {
          throw new TransactionError(
            400,
            `Insufficient spendable wallet balance (Available: ₹${wallet.spendableBalance.toFixed(2)}).`
          );
        }
        if (!Array.isArray(store.MECHANIC_REWARD_LEDGER)) store.MECHANIC_REWARD_LEDGER = [];
        const hasPending = store.MECHANIC_REWARD_LEDGER.some(
          (e) =>
            e.mechanicUserId === mechanicUserId &&
            e.entryType === 'WALLET_REDEMPTION' &&
            e.status === 'PENDING_APPROVAL'
        );
        if (hasPending) {
          throw new TransactionError(
            409,
            'You already have a pending wallet redemption request awaiting Owner approval.'
          );
        }

        const ledgerId = `MRL-REQ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
        const entry: MechanicRewardLedgerRecord = {
          ledgerId,
          idempotencyKey: `WREQ:${mechanicUserId}:${Date.now()}`,
          mechanicUserId,
          mechanicName: mech.Full_Name,
          monthKey: toMonthKey(),
          entryType: 'WALLET_REDEMPTION',
          direction: 'DEBIT',
          amount,
          balanceBefore: wallet.availableBalance,
          balanceAfter: wallet.availableBalance,
          status: 'PENDING_APPROVAL',
          notes: notes || 'Mechanic requested wallet redemption against future invoice',
          createdBy: req.user?.username || mech.Username,
          createdAt: new Date().toISOString(),
        };
        store.MECHANIC_REWARD_LEDGER.push(entry);
        return entry;
      });

      void mirrorRewardLedgerEntryToPostgres(createdEntry);
      res.json({ ok: true, request: createdEntry });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to submit redemption request.' });
    }
  });

  app.get('/api/owner/loyalty/dashboard', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const monthKey = String(req.query.month || toMonthKey()).trim().slice(0, 7) || toMonthKey();
    const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
    const table = buildOwnerMonthlyLoyaltyTable(store, monthKey);
    const pendingRedemptions = (store.MECHANIC_REWARD_LEDGER || [])
      .filter((e) => e.entryType === 'WALLET_REDEMPTION' && e.status === 'PENDING_APPROVAL')
      .slice()
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const recentDiscounts = (store.MECHANIC_INVOICE_DISCOUNTS || []).slice(-100).reverse();
    const recentLedger = (store.MECHANIC_REWARD_LEDGER || []).slice(-150).reverse();
    const settlements = (store.MECHANIC_REWARD_SETTLEMENTS || []).slice().reverse();

    void mirrorLoyaltyMonthlySummariesToPostgres(table.rows);

    res.setHeader('Cache-Control', 'no-store');
    res.json({
      ok: true,
      monthKey,
      config,
      summary: table.summary,
      rows: table.rows,
      pendingRedemptions,
      recentDiscounts,
      recentLedger,
      settlements,
    });
  });

  app.put('/api/owner/loyalty/settings', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const actor = req.user?.username || 'owner';
      const nowIso = new Date().toISOString();
      const body = req.body || {};
      const updated = await withStoreTransaction((store) => {
        const current = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
        const next = normalizeLoyaltyConfig({
          enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
          allowWalletWithInvoiceDiscount:
            typeof body.allowWalletWithInvoiceDiscount === 'boolean'
              ? body.allowWalletWithInvoiceDiscount
              : current.allowWalletWithInvoiceDiscount,
          requireMinMarginProtection:
            typeof body.requireMinMarginProtection === 'boolean'
              ? body.requireMinMarginProtection
              : current.requireMinMarginProtection,
          minMarginFloorPct:
            body.minMarginFloorPct !== undefined ? Number(body.minMarginFloorPct) : current.minMarginFloorPct,
          defaultRewardExpiryDays:
            body.defaultRewardExpiryDays !== undefined
              ? Number(body.defaultRewardExpiryDays)
              : current.defaultRewardExpiryDays,
          slabs: Array.isArray(body.slabs)
            ? body.slabs.map((s: Record<string, unknown>, idx: number) => ({
                ...s,
                slabId: String(s.slabId || `SLAB-${idx + 1}`).trim(),
                updatedAt: nowIso,
                updatedBy: actor,
              }))
            : current.slabs,
          updatedAt: nowIso,
          updatedBy: actor,
        });
        store.MECHANIC_LOYALTY_CONFIG = next;
        return next;
      });
      void mirrorLoyaltyConfigToPostgres(updated, actor);
      res.json({ ok: true, config: updated });
    } catch (err) {
      res.status(400).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to save loyalty settings.' });
    }
  });

  app.post('/api/owner/loyalty/approve-reward', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const mechanicUserId = String(req.body?.mechanicUserId || '').trim();
      const monthKey = String(req.body?.monthKey || toMonthKey()).trim().slice(0, 7);
      const decision = String(req.body?.decision || 'APPROVE').trim().toUpperCase();
      const settlementMethod: SettlementMethod =
        String(req.body?.settlementMethod || 'WALLET_CREDIT').trim().toUpperCase() === 'CREDIT_NOTE'
          ? 'CREDIT_NOTE'
          : 'WALLET_CREDIT';
      const notes = String(req.body?.notes || '').trim().slice(0, 240);
      const actor = req.user?.username || 'owner';

      if (!mechanicUserId || !/^\d{4}-\d{2}$/.test(monthKey)) {
        res.status(400).json({ ok: false, error: 'Valid mechanicUserId and monthKey (YYYY-MM) are required.' });
        return;
      }

      const outcome = await withStoreTransaction((store) => {
        const mech = store.USERS.find((u) => u.User_ID === mechanicUserId && u.Role === 'MECHANIC');
        if (!mech) {
          throw new TransactionError(404, 'Mechanic account not found.');
        }
        const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
        const stats = getMechanicMonthlyEligibleStats(store, mechanicUserId, monthKey);
        if (!Array.isArray(store.MECHANIC_REWARD_APPROVALS)) store.MECHANIC_REWARD_APPROVALS = [];
        if (!Array.isArray(store.MECHANIC_REWARD_LEDGER)) store.MECHANIC_REWARD_LEDGER = [];
        if (!Array.isArray(store.MECHANIC_REWARD_SETTLEMENTS)) store.MECHANIC_REWARD_SETTLEMENTS = [];

        const approvalKey = `${mechanicUserId}:${monthKey}`;
        const existingApproval = store.MECHANIC_REWARD_APPROVALS.find((a) => a.approvalKey === approvalKey);
        if (existingApproval && (existingApproval.approvalStatus === 'SETTLED' || existingApproval.approvalStatus === 'APPROVED')) {
          throw new TransactionError(409, `Monthly reward for ${mech.Full_Name} (${monthKey}) has already been ${existingApproval.approvalStatus}.`);
        }

        const nowIso = new Date().toISOString();
        if (decision === 'REJECT') {
          const rec: MechanicRewardApprovalRecord = {
            approvalKey,
            monthKey,
            mechanicUserId,
            mechanicName: mech.Full_Name,
            totalNetPurchases: stats.eligiblePurchaseTotal,
            invoiceCount: stats.invoiceCount,
            totalInvoiceDiscounts: stats.totalInvoiceDiscounts,
            eligibleSlabId: stats.currentSlab?.slabId || '',
            eligibleSlabLabel: stats.currentSlab?.label || 'No Slab',
            invoiceDiscountPct: stats.currentSlab?.invoiceDiscountPct ?? 0,
            monthEndRewardPct: stats.currentSlab?.monthEndRewardPct ?? 0,
            estimatedRewardAmount: 0,
            approvalStatus: 'REJECTED',
            approvedBy: actor,
            approvedAt: nowIso,
            notes: notes || 'Rejected by Owner review',
          };
          if (existingApproval) Object.assign(existingApproval, rec);
          else store.MECHANIC_REWARD_APPROVALS.push(rec);
          return { approval: rec, ledgerEntry: undefined, settlement: undefined };
        }

        const rewardAmount = roundCurrency(
          req.body?.overrideAmount !== undefined && Number(req.body.overrideAmount) >= 0
            ? Number(req.body.overrideAmount)
            : stats.estimatedMonthEndReward,
          2
        );
        if (rewardAmount <= 0) {
          throw new TransactionError(400, `Mechanic has ₹0.00 qualifying month-end reward for ${monthKey}.`);
        }

        const idempotencyKey = `MREW:${mechanicUserId}:${monthKey}`;
        if (
          store.MECHANIC_REWARD_LEDGER.some((e) => e.idempotencyKey === idempotencyKey) ||
          store.MECHANIC_REWARD_SETTLEMENTS.some((s) => s.idempotencyKey === idempotencyKey)
        ) {
          throw new TransactionError(409, `Duplicate reward prevented for ${mech.Full_Name} (${monthKey}).`);
        }

        const expiryDays = stats.currentSlab?.rewardExpiryDays || config.defaultRewardExpiryDays || 90;
        const expiresAt = new Date(Date.now() + expiryDays * 86400000).toISOString();
        const creditNoteNumber =
          settlementMethod === 'CREDIT_NOTE'
            ? `KMS-CN-${monthKey.replace('-', '')}-${String(Date.now()).slice(-4)}`
            : undefined;
        const gstTaxTreatment =
          settlementMethod === 'CREDIT_NOTE'
            ? 'Accounting Trade Credit Note (Post-Supply Commercial Rebate — GST Exempt Adjustment)'
            : 'Internal Reward Wallet Credit (Liability Accrued)';

        const settlement: MechanicRewardSettlementRecord = {
          settlementId: `MRS-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          idempotencyKey,
          monthKey,
          mechanicUserId,
          mechanicName: mech.Full_Name,
          settlementMethod,
          amount: rewardAmount,
          ...(creditNoteNumber ? { creditNoteNumber } : {}),
          gstTaxTreatment,
          status: 'SETTLED',
          approvedBy: actor,
          approvedAt: nowIso,
          notes: notes || `Month-end reward settlement for ${monthKey}`,
        };
        store.MECHANIC_REWARD_SETTLEMENTS.push(settlement);

        let ledgerEntry: MechanicRewardLedgerRecord | undefined;
        if (settlementMethod === 'WALLET_CREDIT') {
          const wallet = computeMechanicWalletSnapshot(store, mechanicUserId, nowIso);
          const before = wallet.availableBalance;
          const after = roundCurrency(before + rewardAmount, 2);
          ledgerEntry = {
            ledgerId: `MRL-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            idempotencyKey,
            mechanicUserId,
            mechanicName: mech.Full_Name,
            monthKey,
            entryType: 'MONTHLY_REWARD_CREDIT',
            direction: 'CREDIT',
            amount: rewardAmount,
            balanceBefore: before,
            balanceAfter: after,
            referenceId: settlement.settlementId,
            expiresAt,
            status: 'COMPLETED',
            notes: notes || `Month-end loyalty reward (${monthKey}) credited to Wallet`,
            createdBy: actor,
            approvedBy: actor,
            createdAt: nowIso,
          };
          store.MECHANIC_REWARD_LEDGER.push(ledgerEntry);
        }

        const rec: MechanicRewardApprovalRecord = {
          approvalKey,
          monthKey,
          mechanicUserId,
          mechanicName: mech.Full_Name,
          totalNetPurchases: stats.eligiblePurchaseTotal,
          invoiceCount: stats.invoiceCount,
          totalInvoiceDiscounts: stats.totalInvoiceDiscounts,
          eligibleSlabId: stats.currentSlab?.slabId || '',
          eligibleSlabLabel: stats.currentSlab?.label || 'Manual Tier',
          invoiceDiscountPct: stats.currentSlab?.invoiceDiscountPct ?? 0,
          monthEndRewardPct: stats.currentSlab?.monthEndRewardPct ?? 0,
          estimatedRewardAmount: rewardAmount,
          approvalStatus: 'SETTLED',
          settlementMethod,
          ...(creditNoteNumber ? { creditNoteNumber } : {}),
          gstTaxTreatment,
          approvedBy: actor,
          approvedAt: nowIso,
          settledAt: nowIso,
          notes,
        };
        if (existingApproval) Object.assign(existingApproval, rec);
        else store.MECHANIC_REWARD_APPROVALS.push(rec);

        return { approval: rec, ledgerEntry, settlement };
      });

      if (outcome.ledgerEntry) void mirrorRewardLedgerEntryToPostgres(outcome.ledgerEntry);
      if (outcome.settlement) void mirrorRewardSettlementToPostgres(outcome.settlement);
      res.json({ ok: true, ...outcome });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to process reward approval.' });
    }
  });

  app.post('/api/owner/loyalty/adjust-wallet', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const mechanicUserId = String(req.body?.mechanicUserId || '').trim();
      const direction = String(req.body?.direction || 'CREDIT').trim().toUpperCase() === 'DEBIT' ? 'DEBIT' : 'CREDIT';
      const amount = roundCurrency(Number(req.body?.amount || 0), 2);
      const notes = String(req.body?.notes || '').trim().slice(0, 240);
      const actor = req.user?.username || 'owner';

      if (!mechanicUserId || !Number.isFinite(amount) || amount <= 0) {
        res.status(400).json({ ok: false, error: 'Mechanic and positive adjustment amount are required.' });
        return;
      }

      const entry = await withStoreTransaction((store) => {
        const mech = store.USERS.find((u) => u.User_ID === mechanicUserId && u.Role === 'MECHANIC');
        if (!mech) throw new TransactionError(404, 'Mechanic account not found.');
        const wallet = computeMechanicWalletSnapshot(store, mechanicUserId);
        if (direction === 'DEBIT' && amount > wallet.availableBalance) {
          throw new TransactionError(
            400,
            `Cannot debit ₹${amount.toFixed(2)} — wallet balance is ₹${wallet.availableBalance.toFixed(2)}. Negative balances are blocked.`
          );
        }
        if (!Array.isArray(store.MECHANIC_REWARD_LEDGER)) store.MECHANIC_REWARD_LEDGER = [];
        const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
        const before = wallet.availableBalance;
        const after = direction === 'CREDIT' ? roundCurrency(before + amount, 2) : roundCurrency(before - amount, 2);
        const createdAt = new Date().toISOString();
        const ledgerEntry: MechanicRewardLedgerRecord = {
          ledgerId: `MRL-ADJ-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          idempotencyKey: `MADJ:${mechanicUserId}:${Date.now()}:${Math.random().toString(36).slice(2, 6)}`,
          mechanicUserId,
          mechanicName: mech.Full_Name,
          monthKey: toMonthKey(),
          entryType: 'MANUAL_ADJUSTMENT',
          direction,
          amount,
          balanceBefore: before,
          balanceAfter: after,
          ...(direction === 'CREDIT'
            ? { expiresAt: new Date(Date.now() + (config.defaultRewardExpiryDays || 90) * 86400000).toISOString() }
            : {}),
          status: 'COMPLETED',
          notes: notes || `Owner manual ${direction.toLowerCase()} adjustment`,
          createdBy: actor,
          approvedBy: actor,
          createdAt,
        };
        store.MECHANIC_REWARD_LEDGER.push(ledgerEntry);
        return ledgerEntry;
      });

      void mirrorRewardLedgerEntryToPostgres(entry);
      res.json({ ok: true, entry });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to adjust wallet.' });
    }
  });

  app.post('/api/owner/loyalty/redemptions/:ledgerId/decision', requireAuth(['OWNER']), async (req: AuthenticatedRequest, res) => {
    try {
      const ledgerId = String(req.params.ledgerId || '').trim();
      const decision = String(req.body?.decision || 'APPROVE').trim().toUpperCase();
      const notes = String(req.body?.notes || '').trim().slice(0, 240);
      const actor = req.user?.username || 'owner';

      const updated = await withStoreTransaction((store) => {
        const entry = (store.MECHANIC_REWARD_LEDGER || []).find((e) => e.ledgerId === ledgerId);
        if (!entry) throw new TransactionError(404, 'Redemption request not found.');
        if (entry.status !== 'PENDING_APPROVAL') {
          throw new TransactionError(409, `Redemption request was already ${entry.status}.`);
        }

        if (decision === 'REJECT') {
          entry.status = 'REJECTED';
          entry.approvedBy = actor;
          if (notes) entry.notes = `${entry.notes || ''} | Rejected: ${notes}`.trim();
          return { ...entry };
        }

        const wallet = computeMechanicWalletSnapshot(store, entry.mechanicUserId);
        if (entry.amount > wallet.availableBalance) {
          throw new TransactionError(
            400,
            `Insufficient available balance (₹${wallet.availableBalance.toFixed(2)}) to approve redemption of ₹${entry.amount.toFixed(2)}.`
          );
        }
        entry.balanceBefore = wallet.availableBalance;
        entry.balanceAfter = Math.max(0, roundCurrency(wallet.availableBalance - entry.amount, 2));
        entry.status = 'COMPLETED';
        entry.approvedBy = actor;
        if (notes) entry.notes = `${entry.notes || ''} | Approved: ${notes}`.trim();
        return { ...entry };
      });

      void mirrorRewardLedgerEntryToPostgres(updated);
      res.json({ ok: true, entry: updated });
    } catch (err) {
      if (err instanceof TransactionError) {
        res.status(err.status).json({ ok: false, error: err.message });
        return;
      }
      res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Unable to process redemption decision.' });
    }
  });

  app.get('/api/owner/loyalty/export', requireAuth(['OWNER']), async (req, res) => {
    const store = loadStore();
    const monthKey = String(req.query.month || toMonthKey()).trim().slice(0, 7) || toMonthKey();
    const table = buildOwnerMonthlyLoyaltyTable(store, monthKey);

    const wb = new ExcelJS.Workbook();
    wb.creator = 'KMS AUTO TRADERS ERP';
    const sheet = wb.addWorksheet(`Loyalty ${monthKey}`);
    sheet.columns = [
      { header: 'Mechanic Name', key: 'mechanicName', width: 26 },
      { header: 'Username', key: 'username', width: 18 },
      { header: 'Phone', key: 'phone', width: 16 },
      { header: 'Month', key: 'monthKey', width: 12 },
      { header: 'Monthly Net Purchases (INR)', key: 'monthlyPurchases', width: 24 },
      { header: 'Invoices', key: 'invoiceCount', width: 10 },
      { header: 'Current Slab', key: 'slabLabel', width: 28 },
      { header: 'Invoice Discount %', key: 'invoiceDiscountPct', width: 18 },
      { header: 'Invoice Discount Given (INR)', key: 'invoiceDiscountGiven', width: 24 },
      { header: 'Month-End Reward %', key: 'monthEndRewardPct', width: 18 },
      { header: 'Month-End Reward Amount (INR)', key: 'monthEndRewardAmount', width: 26 },
      { header: 'Wallet Balance (INR)', key: 'walletBalance', width: 20 },
      { header: 'Approval Status', key: 'approvalStatus', width: 18 },
      { header: 'Settlement Method', key: 'settlementMethod', width: 18 },
      { header: 'Credit Note #', key: 'creditNoteNumber', width: 22 },
    ];
    sheet.getRow(1).font = { bold: true };
    for (const r of table.rows) {
      sheet.addRow({
        ...r,
        settlementMethod: r.settlementMethod || '',
        creditNoteNumber: r.creditNoteNumber || '',
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="kms-mechanic-loyalty-${monthKey}.xlsx"`);
    res.send(Buffer.from(buf));
  });

  app.get('/api/owner/pricing/history', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const all = Array.isArray(store.PRICE_HISTORY_AUDIT) ? store.PRICE_HISTORY_AUDIT : [];
    const q = String(req.query.q || '').trim().toLowerCase();
    const brand = String(req.query.brand || '').trim().toLowerCase();
    const updateType = String(req.query.updateType || '').trim();
    const approvalStatus = String(req.query.approvalStatus || '').trim().toUpperCase();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    const filtered = all.filter((item) => {
      if (q) {
        const hay = `${item.productId} ${item.productName} ${item.sku} ${item.batchId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (brand && String(item.brand || '').toLowerCase() !== brand) return false;
      if (updateType && item.updateType !== updateType) return false;
      if (approvalStatus && item.approvalStatus !== approvalStatus) return false;
      if (dateFrom && item.approvalDate.slice(0, 10) < dateFrom) return false;
      if (dateTo && item.approvalDate.slice(0, 10) > dateTo) return false;
      return true;
    });

    res.json({ ok: true, history: filtered.slice(0, 1000), total: filtered.length });
  });

  app.get('/api/owner/pricing/history/export', requireAuth(['OWNER']), (req, res) => {
    const store = loadStore();
    const all = Array.isArray(store.PRICE_HISTORY_AUDIT) ? store.PRICE_HISTORY_AUDIT : [];
    const q = String(req.query.q || '').trim().toLowerCase();
    const brand = String(req.query.brand || '').trim().toLowerCase();
    const updateType = String(req.query.updateType || '').trim();
    const approvalStatus = String(req.query.approvalStatus || '').trim().toUpperCase();
    const dateFrom = String(req.query.dateFrom || '').trim();
    const dateTo = String(req.query.dateTo || '').trim();

    const filtered = all.filter((item) => {
      if (q) {
        const hay = `${item.productId} ${item.productName} ${item.sku} ${item.batchId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      if (brand && String(item.brand || '').toLowerCase() !== brand) return false;
      if (updateType && item.updateType !== updateType) return false;
      if (approvalStatus && item.approvalStatus !== approvalStatus) return false;
      if (dateFrom && item.approvalDate.slice(0, 10) < dateFrom) return false;
      if (dateTo && item.approvalDate.slice(0, 10) > dateTo) return false;
      return true;
    });

    const esc = (v: unknown) => {
      let s = String(v ?? '');
      if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const headers = [
      'History_ID', 'Batch_ID', 'Product_ID', 'Product_Name', 'SKU', 'Brand',
      'Prev_Purchase', 'Purchase_Used', 'MRP', 'Prev_Retail', 'New_Retail',
      'Prev_Mechanic', 'New_Mechanic', 'Retail_Margin_Pct', 'Mechanic_Margin_Pct',
      'Margin_Source', 'Update_Type', 'Updated_By', 'Approval_Date',
      'Approval_Status', 'Sheets_Sync_Status', 'Error_Details',
    ];
    const lines = [headers.join(',')];
    for (const h of filtered) {
      lines.push([
        h.historyId, h.batchId || '', h.productId, h.productName, h.sku, h.brand || '',
        h.previousPurchasePrice, h.purchasePriceUsed, h.mrp, h.previousRetailPrice, h.newRetailPrice,
        h.previousMechanicPrice, h.newMechanicPrice, h.retailMarginPct, h.mechanicMarginPct,
        h.marginSource || 'GLOBAL', h.updateType, h.updatedBy, h.approvalDate,
        h.approvalStatus, h.sheetsSyncStatus, h.errorDetails || '',
      ].map(esc).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="kms-price-history.csv"');
    res.send(lines.join('\n'));
  });

  /* ---------- API 404 & JSON ERROR HANDLERS ---------- */

  // Strict API 404 catch-all: NEVER allow any /api request to fall through to Vite dev or SPA static index.html!
  app.all('/api*', (req, res) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.status(404).json({
      ok: false,
      error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
    });
  });

  // Guard middleware: intercept any request containing /api/ or requesting JSON before Vite / SPA static fallback
  app.use((req, res, next) => {
    const isApiUrl =
      req.originalUrl.startsWith('/api') ||
      req.originalUrl.includes('/api/') ||
      req.path.startsWith('/api') ||
      req.path.includes('/api/');
    const wantsJson = (req.headers.accept || '').includes('application/json');
    if (isApiUrl || wantsJson) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res.status(404).json({
        ok: false,
        error: `API endpoint not found: ${req.method} ${req.originalUrl || req.url}`,
      });
    }
    next();
  });

  // Universal error handler: guarantees JSON response for all API requests on error, preventing HTML error leaks
  app.use((err: unknown, req: express.Request, res: express.Response, _next: NextFunction) => {
    if (res.headersSent) return;
    const isApi =
      req.originalUrl.startsWith('/api') ||
      req.originalUrl.includes('/api/') ||
      req.path.startsWith('/api') ||
      req.path.includes('/api/') ||
      (req.headers.accept || '').includes('application/json');
    const errObj = err as { status?: number; type?: string };
    const status = typeof errObj?.status === 'number' ? errObj.status : 500;
    const message =
      errObj?.type === 'entity.too.large' || status === 413
        ? 'Uploaded image is too large. Please select a smaller photo (under 8 MB).'
        : err instanceof Error
          ? err.message
          : 'Unexpected server error.';

    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (isApi) {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.status(status).json({ ok: false, error: message });
      return;
    }
    res.status(status).type('html').send(`<!doctype html><html><body><h1>Server Error</h1><p>${message}</p></body></html>`);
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

  // Automated Daily / Weekly / Monthly Encrypted PostgreSQL Backups + Restore Verification + Integrity Monitoring Scheduler
  if (hasPostgresEnv() && process.env.DISABLE_AUTO_BACKUP_SCHEDULER !== '1') {
    const MASTER_DIR = path.resolve(process.env.KMS_BACKUP_DIR || '/app/backups/kms-erp');
    const SEC_DIR = path.resolve(process.env.KMS_BACKUP_SECONDARY_DIR || path.join(BACKUPS_DIR));
    const OFF_DIR = process.env.KMS_BACKUP_OFFSITE_DIR ? path.resolve(process.env.KMS_BACKUP_OFFSITE_DIR) : undefined;
    const KEY_FILE = path.resolve(process.env.KMS_BACKUP_KEY_FILE || '/app/backups/.kms_backup_key');
    let schedulerRunning = false;

    const runScheduledBackupsCheck = async () => {
      if (schedulerRunning) return;
      schedulerRunning = true;
      lastBackupSchedulerRunAt = new Date().toISOString();
      try {
        const pool = createPool();
        const dbName = String(process.env.SQL_DB_NAME || 'cloud_sql_development_database');
        const existingAll = listAllTierBackupManifests(MASTER_DIR);
        const retention = getTierRetentionLimits();
        const now = new Date();
        const todayStr = now.toISOString().slice(0, 10);
        const monthStr = now.toISOString().slice(0, 7);
        const weekAgoMs = now.getTime() - 7 * 24 * 60 * 60 * 1000;

        const tiersNeeded: BackupTier[] = [];
        if (!existingAll.some((m) => m.backupTier === 'DAILY' && m.createdAt.startsWith(todayStr) && m.verifiedOk)) {
          tiersNeeded.push('DAILY');
        }
        if (!existingAll.some((m) => m.backupTier === 'WEEKLY' && Date.parse(m.createdAt) >= weekAgoMs && m.verifiedOk)) {
          tiersNeeded.push('WEEKLY');
        }
        if (!existingAll.some((m) => m.backupTier === 'MONTHLY' && m.createdAt.startsWith(monthStr) && m.verifiedOk)) {
          tiersNeeded.push('MONTHLY');
        }

        for (const tier of tiersNeeded) {
          const targetDir = resolveTierBackupDir(MASTER_DIR, tier);
          const manifest = await createEncryptedPostgresBackup({
            pool,
            primaryDir: targetDir,
            secondaryDir: SEC_DIR,
            offsiteDir: OFF_DIR,
            gcsBucket: String(process.env.GCS_BACKUP_BUCKET || '').trim() || undefined,
            gcsPrefix: String(process.env.GCS_BACKUP_PREFIX || 'kms-erp-backups').trim(),
            keyFilePath: KEY_FILE,
            databaseName: dbName,
            backupTier: tier,
          });
          const report = await verifyEncryptedPostgresBackup({
            backupFilePath: manifest.primaryPath,
            expectedSha256: manifest.encryptedSha256,
            expectedByteSize: manifest.encryptedByteSize,
            keyFilePath: KEY_FILE,
            pool,
          });
          const offsiteFailed = manifest.offsiteStatus === 'FAILED';
          markManifestVerified(manifest, report.ok && !offsiteFailed, report.verifiedAt);
          if (report.ok) {
            applyBackupRetention(targetDir, retention[tier]);
            applyBackupRetention(SEC_DIR, Math.max(retention.DAILY, 30));
          }
          await recordBackupLog({
            backupId: manifest.backupId,
            backupTier: tier,
            action: report.ok && !offsiteFailed ? 'VERIFY_PASSED' : 'VERIFY_FAILED',
            databaseName: manifest.databaseName,
            tableCount: manifest.tableCount,
            totalRows: manifest.totalRows,
            encryptedByteSize: manifest.encryptedByteSize,
            encryptedSha256: manifest.encryptedSha256,
            primaryPath: manifest.primaryPath,
            secondaryPath: manifest.secondaryPath,
            verifiedOk: report.ok && !offsiteFailed,
            restoreTestedAt: report.verifiedAt,
            performedBy: `AUTO_SCHEDULER_${tier}`,
            details: {
              tier,
              offsiteStatus: manifest.offsiteStatus,
              offsiteDestination: manifest.offsiteDestination,
              offsiteError: manifest.offsiteError,
              encryptionKeyFingerprint: manifest.encryptionKeyFingerprint,
              errors: report.errors,
            },
          });
          if (offsiteFailed) {
            await recordSecurityAuditLog({
              logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
              eventType: 'OFFSITE_UPLOAD_FAILED',
              severity: 'CRITICAL',
              outcome: 'FAILED',
              details: { backupId: manifest.backupId, error: manifest.offsiteError },
            });
          }
        }

        // Recurring read-only integrity check (never auto-deletes or modifies production records)
        const integrity = await runPostgresIntegrityCheck(pool);
        if (!integrity.ok || integrity.issues.some((i) => i.severity === 'critical')) {
          await recordSecurityAuditLog({
            logId: `SEC-${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
            eventType: 'INTEGRITY_CHECK_CRITICAL',
            severity: 'CRITICAL',
            outcome: 'WARNING',
            details: { issueCodes: integrity.issues.map((i) => i.code) },
          });
        }
      } catch (schedErr) {
        console.warn('[AUTO BACKUP SCHEDULER WARN]', schedErr instanceof Error ? schedErr.message : schedErr);
      } finally {
        schedulerRunning = false;
      }
    };

    setTimeout(() => {
      void runScheduledBackupsCheck();
    }, 15_000).unref();
    setInterval(() => {
      void runScheduledBackupsCheck();
    }, BACKUP_SCHEDULER_INTERVAL_MS).unref();
  }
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
