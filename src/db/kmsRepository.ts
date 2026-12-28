import { desc, eq, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  products,
  settings,
  users,
  orders,
  sales,
  saleItems,
  idSequences,
  staffIncentiveSettings,
  staffIncentiveApprovals,
  visitorLeads,
  leadConsentAudit,
  customerEnquiries,
  pricingSettings,
  pricingCategoryMargins,
  pricingBrandMargins,
  pricingProductMargins,
  priceUpdateBatches,
  pricingVersions,
  priceHistoryAudit,
  mechanicLoyaltySettings,
  mechanicLoyaltySlabs,
  mechanicMonthlySummaries,
  mechanicInvoiceDiscounts,
  mechanicRewardLedger,
  mechanicRewardSettlements,
  expenses,
  securityAuditLogs,
  backupLogs,
} from './schema.ts';
import type { PricingSettingsConfig } from '../../automaticPricing.ts';
import type {
  MechanicInvoiceDiscountRecord,
  MechanicLoyaltyConfig,
  MechanicRewardLedgerRecord,
  MechanicRewardSettlementRecord,
  MonthlyPerformanceRow,
} from '../../mechanicLoyalty.ts';

export interface LegacyProductInput {
  Product_ID: string;
  SKU: string;
  Product_Name: string;
  Category?: string;
  Brand?: string;
  MRP?: number;
  Retail_Price?: number;
  Mechanic_Price?: number;
  Purchase_Price?: number;
  Current_Stock?: number;
  Minimum_Stock?: number;
  Status?: string;
  Image_URL?: string;
  Pricing_Version?: number;
  Last_Price_Updated_At?: string;
}

export interface LegacyUserInput {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Role: string;
  Phone?: string;
  Customer_Code?: string;
  Vehicle_Model?: string;
  Active?: boolean;
}

export async function upsertUserFromFirebase(uid: string, email: string) {
  try {
    const safeUsername = email.split('@')[0]?.trim().toLowerCase() || uid.slice(0, 16);
    const result = await db
      .insert(users)
      .values({
        firebaseUid: uid,
        userId: `USR-FB-${uid.slice(0, 16)}`,
        username: safeUsername,
        fullName: email || safeUsername,
        role: 'CUSTOMER',
        email,
        active: true,
      })
      .onConflictDoUpdate({
        target: users.firebaseUid,
        set: { email, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function syncProductsToPostgres(
  items: LegacyProductInput[],
  pricingVersion?: number,
  lastPriceUpdatedAtIso?: string
): Promise<number> {
  if (!hasPostgresEnv()) return 0;
  try {
    let count = 0;
    const priceTs = lastPriceUpdatedAtIso ? new Date(lastPriceUpdatedAtIso) : undefined;
    for (const p of items) {
      if (!p.Product_ID) continue;
      const itemVer = Number(p.Pricing_Version ?? pricingVersion ?? 1);
      const itemPriceTs = p.Last_Price_Updated_At ? new Date(p.Last_Price_Updated_At) : priceTs;
      await db
        .insert(products)
        .values({
          productId: p.Product_ID,
          sku: p.SKU || p.Product_ID,
          productName: p.Product_Name || p.SKU || p.Product_ID,
          category: (p.Category || 'General').trim() || 'General',
          brand: p.Brand || '',
          mrp: String(Number(p.MRP || 0)),
          retailPrice: String(Number(p.Retail_Price || 0)),
          mechanicPrice: String(Number(p.Mechanic_Price || 0)),
          purchasePrice: String(Number(p.Purchase_Price || 0)),
          currentStock: Math.max(0, Math.floor(Number(p.Current_Stock || 0))),
          minimumStock: Math.max(0, Math.floor(Number(p.Minimum_Stock || 0))),
          status: (p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          imageUrl: p.Image_URL || '',
          pricingVersion: Number.isFinite(itemVer) ? itemVer : 1,
          ...(itemPriceTs && !Number.isNaN(itemPriceTs.getTime()) ? { lastPriceUpdatedAt: itemPriceTs } : {}),
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: products.productId,
          set: {
            sku: p.SKU || p.Product_ID,
            productName: p.Product_Name || p.SKU || p.Product_ID,
            category: (p.Category || 'General').trim() || 'General',
            brand: p.Brand || '',
            mrp: String(Number(p.MRP || 0)),
            retailPrice: String(Number(p.Retail_Price || 0)),
            mechanicPrice: String(Number(p.Mechanic_Price || 0)),
            purchasePrice: String(Number(p.Purchase_Price || 0)),
            currentStock: Math.max(0, Math.floor(Number(p.Current_Stock || 0))),
            minimumStock: Math.max(0, Math.floor(Number(p.Minimum_Stock || 0))),
            status: (p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
            imageUrl: p.Image_URL || '',
            pricingVersion: Number.isFinite(itemVer) ? itemVer : 1,
            ...(itemPriceTs && !Number.isNaN(itemPriceTs.getTime()) ? { lastPriceUpdatedAt: itemPriceTs } : {}),
            updatedAt: new Date(),
          },
        });
      count++;
    }
    return count;
  } catch (error) {
    console.error('Database product sync skipped:', error instanceof Error ? error.message : error);
    return 0;
  }
}

export async function getPostgresRecordCounts() {
  try {
    const [uRows, pRows, sRows, lRows, aRows, eRows] = await Promise.all([
      db.select({ id: users.id }).from(users),
      db.select({ id: products.productId }).from(products),
      db.select({ key: settings.key }).from(settings),
      db.select({ id: visitorLeads.leadId }).from(visitorLeads),
      db.select({ id: leadConsentAudit.auditId }).from(leadConsentAudit),
      db.select({ id: customerEnquiries.enquiryId }).from(customerEnquiries),
    ]);
    return {
      users: uRows.length,
      products: pRows.length,
      settings: sRows.length,
      visitorLeads: lRows.length,
      leadConsentAudit: aRows.length,
      customerEnquiries: eRows.length,
    };
  } catch (error) {
    console.error('Database count query failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function upsertSettingsToPostgres(entries: Record<string, string | number | undefined>) {
  if (!hasPostgresEnv()) return;
  try {
    for (const [k, v] of Object.entries(entries)) {
      if (v === undefined || /^zoho/i.test(k)) continue;
      await db
        .insert(settings)
        .values({ key: k, value: String(v), updatedAt: new Date() })
        .onConflictDoUpdate({
          target: settings.key,
          set: { value: String(v), updatedAt: new Date() },
        });
    }
  } catch (error) {
    console.error('Database settings sync skipped:', error instanceof Error ? error.message : error);
  }
}

export async function saveHomeOffersSettingToPostgres(serializedConfig: string): Promise<void> {
  if (!hasPostgresEnv()) return;
  await db
    .insert(settings)
    .values({ key: 'homeOffers', value: serializedConfig, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: settings.key,
      set: { value: serializedConfig, updatedAt: new Date() },
    });
}

export async function readSettingFromPostgres(key: string): Promise<string | null> {
  if (!hasPostgresEnv() || !key) return null;
  try {
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, key))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function readHomeOffersSettingFromPostgres(): Promise<string | null> {
  return readSettingFromPostgres('homeOffers');
}

export async function mirrorCustomerUserToPostgres(user: LegacyUserInput & {
  Email?: string;
  Created_At?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !user.User_ID) return;
  const safeUsername = String(user.Username || user.User_ID).trim();
  const now = new Date();
  try {
    const existingRows = await db
      .select({
        id: users.id,
        userId: users.userId,
        username: users.username,
        role: users.role,
      })
      .from(users)
      .where(or(eq(users.userId, user.User_ID), eq(users.username, safeUsername)));

    const byUserId = existingRows.find((r) => r.userId === user.User_ID);
    const byUsername = existingRows.find((r) => r.username === safeUsername);

    if (byUserId) {
      if (byUsername && byUsername.id !== byUserId.id && byUsername.role === 'CUSTOMER') {
        await db.delete(users).where(eq(users.id, byUsername.id));
      }
      await db
        .update(users)
        .set({
          ...(byUsername && byUsername.id !== byUserId.id && byUsername.role !== 'CUSTOMER'
            ? {}
            : { username: safeUsername }),
          fullName: user.Full_Name,
          role: user.Role,
          email: user.Email || '',
          phone: user.Phone || '',
          customerCode: user.Customer_Code || null,
          vehicleModel: user.Vehicle_Model || null,
          active: user.Active !== false,
          updatedAt: now,
        })
        .where(eq(users.id, byUserId.id));
      return;
    }

    if (byUsername) {
      await db
        .update(users)
        .set({
          userId: user.User_ID,
          fullName: user.Full_Name,
          role: user.Role,
          email: user.Email || '',
          phone: user.Phone || '',
          customerCode: user.Customer_Code || null,
          vehicleModel: user.Vehicle_Model || null,
          active: user.Active !== false,
          updatedAt: now,
        })
        .where(eq(users.id, byUsername.id));
      return;
    }

    await db
      .insert(users)
      .values({
        userId: user.User_ID,
        username: safeUsername,
        fullName: user.Full_Name,
        role: user.Role,
        email: user.Email || '',
        phone: user.Phone || '',
        customerCode: user.Customer_Code || null,
        vehicleModel: user.Vehicle_Model || null,
        active: user.Active !== false,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.userId,
        set: {
          fullName: user.Full_Name,
          email: user.Email || '',
          phone: user.Phone || '',
          customerCode: user.Customer_Code || null,
          vehicleModel: user.Vehicle_Model || null,
          active: user.Active !== false,
          updatedAt: now,
        },
      });
  } catch (error) {
    const causeMsg =
      error instanceof Error && error.cause instanceof Error ? ` (${error.cause.message})` : '';
    console.error(
      `Mirror customer user to PostgreSQL skipped: ${error instanceof Error ? error.message : error}${causeMsg}`
    );
  }
}

export interface PostgresCustomerUserRow {
  userId: string;
  username: string;
  fullName: string;
  role: string;
  email: string;
  phone: string;
  customerCode: string | null;
  vehicleModel: string | null;
  active: boolean;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export async function listCustomerUsersFromPostgres(): Promise<PostgresCustomerUserRow[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db
      .select({
        userId: users.userId,
        username: users.username,
        fullName: users.fullName,
        role: users.role,
        email: users.email,
        phone: users.phone,
        customerCode: users.customerCode,
        vehicleModel: users.vehicleModel,
        active: users.active,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.role, 'CUSTOMER'))
      .orderBy(desc(users.updatedAt));
    return rows.map((r) => ({
      userId: r.userId,
      username: r.username,
      fullName: r.fullName,
      role: r.role,
      email: r.email || '',
      phone: r.phone || '',
      customerCode: r.customerCode ?? null,
      vehicleModel: r.vehicleModel ?? null,
      active: r.active !== false,
      createdAt: r.createdAt ?? null,
      updatedAt: r.updatedAt ?? null,
    }));
  } catch (error) {
    console.error(
      `List customer users from PostgreSQL skipped: ${error instanceof Error ? error.message : error}`
    );
    return [];
  }
}

export async function updateCustomerStatusInPostgres(
  userId: string,
  active: boolean
): Promise<boolean> {
  if (!hasPostgresEnv() || !userId) return false;
  try {
    const updated = await db
      .update(users)
      .set({ active, updatedAt: new Date() })
      .where(eq(users.userId, userId))
      .returning({ userId: users.userId });
    return updated.length > 0;
  } catch (error) {
    console.error(
      `Update customer status in PostgreSQL skipped: ${error instanceof Error ? error.message : error}`
    );
    return false;
  }
}

export async function saveOwnerNotificationsToPostgres(serialized: string): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(settings)
      .values({ key: 'ownerNotifications', value: serialized, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: serialized, updatedAt: new Date() },
      });
  } catch (error) {
    console.error('Save owner notifications to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function readOwnerNotificationsFromPostgres(): Promise<string | null> {
  if (!hasPostgresEnv()) return null;
  try {
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, 'ownerNotifications'))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function saveCustomerVerificationMetaToPostgres(serialized: string): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(settings)
      .values({ key: 'customerVerificationMeta', value: serialized, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: serialized, updatedAt: new Date() },
      });
  } catch (error) {
    console.error(
      'Save customer verification metadata to PostgreSQL skipped:',
      error instanceof Error ? error.message : error
    );
  }
}

export async function readCustomerVerificationMetaFromPostgres(): Promise<string | null> {
  if (!hasPostgresEnv()) return null;
  try {
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, 'customerVerificationMeta'))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

export async function saveCustomerVerificationAuditToPostgres(serialized: string): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(settings)
      .values({ key: 'customerVerificationAuditLogs', value: serialized, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: settings.key,
        set: { value: serialized, updatedAt: new Date() },
      });
  } catch (error) {
    console.error(
      'Save customer verification audit logs to PostgreSQL skipped:',
      error instanceof Error ? error.message : error
    );
  }
}

export async function readCustomerVerificationAuditFromPostgres(): Promise<string | null> {
  if (!hasPostgresEnv()) return null;
  try {
    const rows = await db
      .select({ value: settings.value })
      .from(settings)
      .where(eq(settings.key, 'customerVerificationAuditLogs'))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch {
    return null;
  }
}

function hasPostgresEnv(): boolean {
  if (process.env['SKIP_DB_SYNC'] === '1') return false;
  return Boolean(process.env['SQL_HOST'] && process.env['SQL_DB_NAME'] && process.env['SQL_USER']);
}

export async function mirrorPricingSettingsToPostgres(
  cfg: PricingSettingsConfig,
  updatedBy: string
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(pricingSettings)
      .values({
        id: 'default',
        defaultRetailMarginPct: String(cfg.defaultRetailMarginPct),
        defaultMechanicMarginPct: String(cfg.defaultMechanicMarginPct),
        minMarginFloorPct: String(cfg.minMarginFloorPct ?? 0),
        autoCalcEnabled: cfg.autoCalcEnabled,
        ownerApprovalRequired: true,
        currencyPrecision: cfg.currencyPrecision,
        roundOffMode: cfg.roundOffMode || 'NONE',
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pricingSettings.id,
        set: {
          defaultRetailMarginPct: String(cfg.defaultRetailMarginPct),
          defaultMechanicMarginPct: String(cfg.defaultMechanicMarginPct),
          minMarginFloorPct: String(cfg.minMarginFloorPct ?? 0),
          autoCalcEnabled: cfg.autoCalcEnabled,
          ownerApprovalRequired: true,
          currencyPrecision: cfg.currencyPrecision,
          roundOffMode: cfg.roundOffMode || 'NONE',
          updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror pricing settings to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorCategoryMarginToPostgres(rule: {
  categoryKey: string;
  category: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  calculationMode?: string;
  enabled?: boolean;
  updatedBy: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(pricingCategoryMargins)
      .values({
        categoryKey: rule.categoryKey,
        category: rule.category,
        retailMarginPct: String(rule.retailMarginPct),
        mechanicMarginPct: String(rule.mechanicMarginPct),
        calculationMode: rule.calculationMode || 'PERCENTAGE_MARGIN',
        enabled: rule.enabled !== false,
        updatedBy: rule.updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pricingCategoryMargins.categoryKey,
        set: {
          category: rule.category,
          retailMarginPct: String(rule.retailMarginPct),
          mechanicMarginPct: String(rule.mechanicMarginPct),
          calculationMode: rule.calculationMode || 'PERCENTAGE_MARGIN',
          enabled: rule.enabled !== false,
          updatedBy: rule.updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror category margin to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorBrandMarginToPostgres(rule: {
  brandKey: string;
  brand: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  updatedBy: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(pricingBrandMargins)
      .values({
        brandKey: rule.brandKey,
        brand: rule.brand,
        retailMarginPct: String(rule.retailMarginPct),
        mechanicMarginPct: String(rule.mechanicMarginPct),
        updatedBy: rule.updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pricingBrandMargins.brandKey,
        set: {
          brand: rule.brand,
          retailMarginPct: String(rule.retailMarginPct),
          mechanicMarginPct: String(rule.mechanicMarginPct),
          updatedBy: rule.updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror brand margin to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorProductMarginToPostgres(rule: {
  productId: string;
  sku: string;
  productName: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  updatedBy: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(pricingProductMargins)
      .values({
        productId: rule.productId,
        sku: rule.sku,
        productName: rule.productName,
        retailMarginPct: String(rule.retailMarginPct),
        mechanicMarginPct: String(rule.mechanicMarginPct),
        updatedBy: rule.updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pricingProductMargins.productId,
        set: {
          sku: rule.sku,
          productName: rule.productName,
          retailMarginPct: String(rule.retailMarginPct),
          mechanicMarginPct: String(rule.mechanicMarginPct),
          updatedBy: rule.updatedBy,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror product margin to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorPriceBatchToPostgres(batch: {
  batchId: string;
  pricingVersion?: number;
  updateType: string;
  status: string;
  sheetsSyncStatus?: string;
  performedBy: string;
  totalSelected: number;
  updatedCount: number;
  failedCount: number;
  skippedCount: number;
  validationErrorCount: number;
  failedProductIds?: string[];
  lastSyncAttemptAt?: string;
  driveBackupUrl?: string;
  localBackupFile?: string;
  backupRecords?: unknown;
  notes?: string;
  rolledBackAt?: string;
  rolledBackBy?: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(priceUpdateBatches)
      .values({
        batchId: batch.batchId,
        pricingVersion: Number(batch.pricingVersion ?? 1),
        updateType: batch.updateType,
        status: batch.status,
        sheetsSyncStatus: batch.sheetsSyncStatus || 'SYNCED',
        performedBy: batch.performedBy,
        totalSelected: batch.totalSelected,
        updatedCount: batch.updatedCount,
        failedCount: batch.failedCount,
        skippedCount: batch.skippedCount,
        validationErrorCount: batch.validationErrorCount,
        failedProductIds: batch.failedProductIds ?? null,
        lastSyncAttemptAt: batch.lastSyncAttemptAt || null,
        driveBackupUrl: batch.driveBackupUrl || '',
        localBackupFile: batch.localBackupFile || '',
        backupRecords: batch.backupRecords ?? null,
        notes: batch.notes || '',
        rolledBackAt: batch.rolledBackAt || null,
        rolledBackBy: batch.rolledBackBy || null,
      })
      .onConflictDoUpdate({
        target: priceUpdateBatches.batchId,
        set: {
          status: batch.status,
          sheetsSyncStatus: batch.sheetsSyncStatus || 'SYNCED',
          updatedCount: batch.updatedCount,
          failedCount: batch.failedCount,
          failedProductIds: batch.failedProductIds ?? null,
          lastSyncAttemptAt: batch.lastSyncAttemptAt || null,
          driveBackupUrl: batch.driveBackupUrl || '',
          rolledBackAt: batch.rolledBackAt || null,
          rolledBackBy: batch.rolledBackBy || null,
        },
      });
  } catch (error) {
    console.error('Mirror price batch to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorPricingVersionToPostgres(ver: {
  version: number;
  batchId: string;
  publishedBy: string;
  publishedAt: string;
  updatedCount: number;
  sheetsSyncStatus: string;
  failedCount: number;
  notes?: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(pricingVersions)
      .values({
        version: ver.version,
        batchId: ver.batchId,
        publishedBy: ver.publishedBy,
        publishedAt: ver.publishedAt,
        updatedCount: ver.updatedCount,
        sheetsSyncStatus: ver.sheetsSyncStatus,
        failedCount: ver.failedCount,
        notes: ver.notes || '',
      })
      .onConflictDoUpdate({
        target: pricingVersions.version,
        set: {
          sheetsSyncStatus: ver.sheetsSyncStatus,
          failedCount: ver.failedCount,
          notes: ver.notes || '',
        },
      });
  } catch (error) {
    console.error('Mirror pricing version to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorPriceHistoryEntriesToPostgres(
  entries: Array<{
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
    marginSource?: string;
    updateType: string;
    updatedBy: string;
    approvalDate: string;
    approvalStatus: string;
    sheetsSyncStatus: string;
    errorDetails?: string;
  }>
): Promise<void> {
  if (!hasPostgresEnv() || entries.length === 0) return;
  try {
    for (const e of entries) {
      await db
        .insert(priceHistoryAudit)
        .values({
          historyId: e.historyId,
          batchId: e.batchId || '',
          productId: e.productId,
          productName: e.productName,
          sku: e.sku,
          brand: e.brand || '',
          previousPurchasePrice: String(e.previousPurchasePrice),
          purchasePriceUsed: String(e.purchasePriceUsed),
          mrp: String(e.mrp),
          previousRetailPrice: String(e.previousRetailPrice),
          newRetailPrice: String(e.newRetailPrice),
          previousMechanicPrice: String(e.previousMechanicPrice),
          newMechanicPrice: String(e.newMechanicPrice),
          retailMarginPct: String(e.retailMarginPct),
          mechanicMarginPct: String(e.mechanicMarginPct),
          marginSource: e.marginSource || 'GLOBAL',
          updateType: e.updateType,
          updatedBy: e.updatedBy,
          approvalDate: e.approvalDate,
          approvalStatus: e.approvalStatus,
          sheetsSyncStatus: e.sheetsSyncStatus,
          errorDetails: e.errorDetails || '',
        })
        .onConflictDoUpdate({
          target: priceHistoryAudit.historyId,
          set: {
            sheetsSyncStatus: e.sheetsSyncStatus,
            errorDetails: e.errorDetails || '',
          },
        });
    }
  } catch (error) {
    console.error('Mirror price history to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorLoyaltyConfigToPostgres(
  cfg: MechanicLoyaltyConfig,
  updatedBy: string
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(mechanicLoyaltySettings)
      .values({
        id: 'default',
        enabled: cfg.enabled,
        allowWalletWithInvoiceDiscount: cfg.allowWalletWithInvoiceDiscount,
        requireMinMarginProtection: cfg.requireMinMarginProtection,
        minMarginFloorPct: String(cfg.minMarginFloorPct),
        defaultRewardExpiryDays: cfg.defaultRewardExpiryDays,
        updatedBy,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: mechanicLoyaltySettings.id,
        set: {
          enabled: cfg.enabled,
          allowWalletWithInvoiceDiscount: cfg.allowWalletWithInvoiceDiscount,
          requireMinMarginProtection: cfg.requireMinMarginProtection,
          minMarginFloorPct: String(cfg.minMarginFloorPct),
          defaultRewardExpiryDays: cfg.defaultRewardExpiryDays,
          updatedBy,
          updatedAt: new Date(),
        },
      });

    for (const s of cfg.slabs) {
      await db
        .insert(mechanicLoyaltySlabs)
        .values({
          slabId: s.slabId,
          label: s.label,
          minPurchase: String(s.minPurchase),
          maxPurchase: s.maxPurchase !== null ? String(s.maxPurchase) : null,
          invoiceDiscountPct: String(s.invoiceDiscountPct),
          monthEndRewardPct: String(s.monthEndRewardPct),
          effectiveDate: s.effectiveDate,
          rewardExpiryDays: s.rewardExpiryDays,
          enabled: s.enabled,
          updatedBy,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: mechanicLoyaltySlabs.slabId,
          set: {
            label: s.label,
            minPurchase: String(s.minPurchase),
            maxPurchase: s.maxPurchase !== null ? String(s.maxPurchase) : null,
            invoiceDiscountPct: String(s.invoiceDiscountPct),
            monthEndRewardPct: String(s.monthEndRewardPct),
            effectiveDate: s.effectiveDate,
            rewardExpiryDays: s.rewardExpiryDays,
            enabled: s.enabled,
            updatedBy,
            updatedAt: new Date(),
          },
        });
    }
  } catch (error) {
    console.error('Mirror loyalty config to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorLoyaltyMonthlySummariesToPostgres(
  rows: MonthlyPerformanceRow[]
): Promise<void> {
  if (!hasPostgresEnv() || rows.length === 0) return;
  try {
    for (const r of rows) {
      await db
        .insert(mechanicMonthlySummaries)
        .values({
          summaryKey: `${r.mechanicUserId}:${r.monthKey}`,
          monthKey: r.monthKey,
          mechanicUserId: r.mechanicUserId,
          mechanicName: r.mechanicName,
          totalNetPurchases: String(r.monthlyPurchases),
          invoiceCount: r.invoiceCount,
          totalInvoiceDiscounts: String(r.invoiceDiscountGiven),
          eligibleSlabId: r.slabId,
          eligibleSlabLabel: r.slabLabel,
          invoiceDiscountPct: String(r.invoiceDiscountPct),
          monthEndRewardPct: String(r.monthEndRewardPct),
          estimatedRewardAmount: String(r.monthEndRewardAmount),
          approvalStatus: r.approvalStatus,
          settlementMethod: r.settlementMethod || '',
          approvedBy: r.approvedBy || '',
          approvedAt: r.approvedAt || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: mechanicMonthlySummaries.summaryKey,
          set: {
            totalNetPurchases: String(r.monthlyPurchases),
            invoiceCount: r.invoiceCount,
            totalInvoiceDiscounts: String(r.invoiceDiscountGiven),
            eligibleSlabId: r.slabId,
            eligibleSlabLabel: r.slabLabel,
            invoiceDiscountPct: String(r.invoiceDiscountPct),
            monthEndRewardPct: String(r.monthEndRewardPct),
            estimatedRewardAmount: String(r.monthEndRewardAmount),
            approvalStatus: r.approvalStatus,
            settlementMethod: r.settlementMethod || '',
            approvedBy: r.approvedBy || '',
            approvedAt: r.approvedAt || null,
            updatedAt: new Date(),
          },
        });
    }
  } catch (error) {
    console.error('Mirror monthly summaries to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorInvoiceDiscountToPostgres(
  rec: MechanicInvoiceDiscountRecord
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(mechanicInvoiceDiscounts)
      .values({
        discountId: rec.discountId,
        saleId: rec.saleId,
        invoiceNo: rec.invoiceNo,
        mechanicUserId: rec.mechanicUserId,
        monthKey: rec.monthKey,
        grossAmount: String(rec.grossAmount),
        discountPct: String(rec.discountPct),
        discountAmount: String(rec.discountAmount),
        walletRedeemedAmount: String(rec.walletRedeemedAmount),
        netAmount: String(rec.netAmount),
        slabId: rec.slabId,
        slabLabel: rec.slabLabel,
        status: rec.status,
        createdAt: rec.createdAt,
      })
      .onConflictDoUpdate({
        target: mechanicInvoiceDiscounts.saleId,
        set: {
          status: rec.status,
          discountAmount: String(rec.discountAmount),
          walletRedeemedAmount: String(rec.walletRedeemedAmount),
          netAmount: String(rec.netAmount),
        },
      });
  } catch (error) {
    console.error('Mirror invoice discount to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorRewardLedgerEntryToPostgres(
  entry: MechanicRewardLedgerRecord
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(mechanicRewardLedger)
      .values({
        ledgerId: entry.ledgerId,
        idempotencyKey: entry.idempotencyKey,
        mechanicUserId: entry.mechanicUserId,
        monthKey: entry.monthKey || '',
        entryType: entry.entryType,
        direction: entry.direction,
        amount: String(entry.amount),
        balanceBefore: String(entry.balanceBefore),
        balanceAfter: String(entry.balanceAfter),
        referenceId: entry.referenceId || '',
        expiresAt: entry.expiresAt || null,
        status: entry.status,
        notes: entry.notes || '',
        createdBy: entry.createdBy,
        approvedBy: entry.approvedBy || '',
        createdAt: entry.createdAt,
      })
      .onConflictDoUpdate({
        target: mechanicRewardLedger.idempotencyKey,
        set: {
          status: entry.status,
          balanceAfter: String(entry.balanceAfter),
          approvedBy: entry.approvedBy || '',
          notes: entry.notes || '',
        },
      });
  } catch (error) {
    console.error('Mirror reward ledger to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorRewardSettlementToPostgres(
  settlement: MechanicRewardSettlementRecord
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(mechanicRewardSettlements)
      .values({
        settlementId: settlement.settlementId,
        idempotencyKey: settlement.idempotencyKey,
        monthKey: settlement.monthKey,
        mechanicUserId: settlement.mechanicUserId,
        settlementMethod: settlement.settlementMethod,
        amount: String(settlement.amount),
        creditNoteNumber: settlement.creditNoteNumber || '',
        gstTaxTreatment: settlement.gstTaxTreatment,
        status: settlement.status,
        approvedBy: settlement.approvedBy,
        approvedAt: settlement.approvedAt,
        notes: settlement.notes || '',
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Mirror reward settlement to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export interface ExpenseRecordInput {
  expenseId: string;
  idempotencyKey: string;
  expenseDate: string;
  category: string;
  paymentMode: 'CASH' | 'UPI' | 'BANK' | 'CARD';
  amount: number;
  vendorName?: string;
  referenceNo?: string;
  notes?: string;
  status: 'RECORDED' | 'VOIDED';
  createdBy: string;
}

export async function mirrorExpenseToPostgres(rec: ExpenseRecordInput): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(expenses)
      .values({
        expenseId: rec.expenseId,
        idempotencyKey: rec.idempotencyKey,
        expenseDate: rec.expenseDate,
        category: rec.category,
        paymentMode: rec.paymentMode,
        amount: rec.amount.toFixed(2),
        vendorName: rec.vendorName || '',
        referenceNo: rec.referenceNo || '',
        notes: rec.notes || '',
        status: rec.status,
        createdBy: rec.createdBy,
      })
      .onConflictDoUpdate({
        target: expenses.expenseId,
        set: {
          status: rec.status,
          notes: rec.notes || '',
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror expense to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function findExpenseByIdempotencyKey(key: string): Promise<boolean> {
  if (!hasPostgresEnv() || !key) return false;
  try {
    const rows = await db
      .select({ expenseId: expenses.expenseId })
      .from(expenses)
      .where(eq(expenses.idempotencyKey, key))
      .limit(1);
    return rows.length > 0;
  } catch {
    return false;
  }
}

export async function listExpensesFromPostgres(): Promise<
  Array<{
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
  }>
> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db.select().from(expenses).orderBy(desc(expenses.createdAt)).limit(500);
    return rows.map((r) => ({
      expenseId: r.expenseId,
      idempotencyKey: r.idempotencyKey,
      expenseDate: r.expenseDate,
      category: r.category,
      paymentMode: (['CASH', 'UPI', 'BANK', 'CARD'].includes(r.paymentMode) ? r.paymentMode : 'CASH') as
        | 'CASH'
        | 'UPI'
        | 'BANK'
        | 'CARD',
      amount: Number(r.amount || 0),
      vendorName: r.vendorName || '',
      referenceNo: r.referenceNo || '',
      notes: r.notes || '',
      status: r.status === 'VOIDED' ? 'VOIDED' : 'RECORDED',
      createdBy: r.createdBy || '',
      createdAt: r.createdAt ? r.createdAt.toISOString() : '',
    }));
  } catch {
    return [];
  }
}

const SENSITIVE_DETAIL_KEY_RE = /(pass|pwd|secret|token|hash|salt|key|cookie|auth|credential)/i;

function sanitizeAuditDetails(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (SENSITIVE_DETAIL_KEY_RE.test(k)) continue;
    if (v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
      clean[k] = typeof v === 'string' ? v.slice(0, 240) : v;
    }
  }
  return clean;
}

export interface SecurityAuditLogInput {
  logId: string;
  eventType: string;
  severity?: 'INFO' | 'WARN' | 'CRITICAL';
  actorUserId?: string;
  actorUsername?: string;
  actorRole?: string;
  ipAddress?: string;
  endpoint?: string;
  outcome: 'ALLOWED' | 'BLOCKED' | 'FAILED' | 'SUCCESS';
  reasonCode?: string;
  details?: Record<string, unknown>;
}

export async function recordSecurityAuditLog(entry: SecurityAuditLogInput): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(securityAuditLogs)
      .values({
        logId: entry.logId,
        eventType: entry.eventType,
        severity: entry.severity || 'INFO',
        actorUserId: (entry.actorUserId || '').slice(0, 80),
        actorUsername: (entry.actorUsername || '').slice(0, 80),
        actorRole: (entry.actorRole || '').slice(0, 24),
        ipAddress: (entry.ipAddress || '').slice(0, 64),
        endpoint: (entry.endpoint || '').slice(0, 160),
        outcome: entry.outcome,
        reasonCode: (entry.reasonCode || '').slice(0, 80),
        details: sanitizeAuditDetails(entry.details),
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Security audit log insert skipped:', error instanceof Error ? error.message : error);
  }
}

export async function listSecurityAuditLogs(limit = 100): Promise<
  Array<{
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
  }>
> {
  if (!hasPostgresEnv()) return [];
  const safeLimit = Math.max(1, Math.min(300, Math.floor(limit || 100)));
  try {
    const rows = await db
      .select()
      .from(securityAuditLogs)
      .orderBy(desc(securityAuditLogs.createdAt))
      .limit(safeLimit);
    return rows.map((r) => ({
      logId: r.logId,
      eventType: r.eventType,
      severity: r.severity,
      actorUserId: r.actorUserId || '',
      actorUsername: r.actorUsername || '',
      actorRole: r.actorRole || '',
      ipAddress: r.ipAddress || '',
      endpoint: r.endpoint || '',
      outcome: r.outcome,
      reasonCode: r.reasonCode || '',
      details: sanitizeAuditDetails(r.details),
      createdAt: r.createdAt ? r.createdAt.toISOString() : '',
    }));
  } catch {
    return [];
  }
}

export interface BackupLogInput {
  backupId: string;
  action: 'BACKUP_CREATED' | 'VERIFY_PASSED' | 'VERIFY_FAILED' | 'RETENTION_PRUNED';
  databaseName: string;
  tableCount: number;
  totalRows: number;
  encryptedByteSize: number;
  encryptedSha256: string;
  primaryPath: string;
  verifiedOk: boolean;
  performedBy: string;
  details?: Record<string, unknown>;
}

export async function recordBackupLog(entry: BackupLogInput): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(backupLogs)
      .values({
        backupId: entry.backupId,
        action: entry.action,
        databaseName: entry.databaseName,
        tableCount: entry.tableCount,
        totalRows: entry.totalRows,
        encryptedByteSize: entry.encryptedByteSize,
        encryptedSha256: entry.encryptedSha256,
        primaryPath: entry.primaryPath,
        verifiedOk: entry.verifiedOk,
        performedBy: entry.performedBy,
        details: sanitizeAuditDetails(entry.details),
      })
      .onConflictDoUpdate({
        target: backupLogs.backupId,
        set: {
          action: entry.action,
          verifiedOk: entry.verifiedOk,
          details: sanitizeAuditDetails(entry.details),
        },
      });
  } catch (error) {
    console.error('Backup log insert skipped:', error instanceof Error ? error.message : error);
  }
}

export async function listBackupLogs(limit = 50): Promise<
  Array<{
    backupId: string;
    action: string;
    databaseName: string;
    tableCount: number;
    totalRows: number;
    encryptedByteSize: number;
    encryptedSha256: string;
    verifiedOk: boolean;
    performedBy: string;
    details: Record<string, unknown>;
    createdAt: string;
  }>
> {
  if (!hasPostgresEnv()) return [];
  const safeLimit = Math.max(1, Math.min(200, Math.floor(limit || 50)));
  try {
    const rows = await db
      .select()
      .from(backupLogs)
      .orderBy(desc(backupLogs.createdAt))
      .limit(safeLimit);
    return rows.map((r) => ({
      backupId: r.backupId,
      action: r.action,
      databaseName: r.databaseName,
      tableCount: r.tableCount,
      totalRows: r.totalRows,
      encryptedByteSize: r.encryptedByteSize,
      encryptedSha256: r.encryptedSha256 || '',
      verifiedOk: r.verifiedOk,
      performedBy: r.performedBy,
      details: sanitizeAuditDetails(r.details),
      createdAt: r.createdAt ? r.createdAt.toISOString() : '',
    }));
  } catch {
    return [];
  }
}

/* ---------- STAFF MANAGEMENT, ATOMIC SEQUENCES, ORDERS, SALES & INCENTIVES ---------- */

export async function allocateNextSequenceFromPostgres(
  sequenceKey: 'STAFF' | 'ORDER',
  floorValue = 0
): Promise<number | null> {
  if (!hasPostgresEnv()) return null;
  const safeFloor = Math.max(0, Math.floor(floorValue || 0));
  try {
    const inserted = await db
      .insert(idSequences)
      .values({
        sequenceKey,
        currentValue: safeFloor + 1,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: idSequences.sequenceKey,
        set: {
          currentValue: sql`GREATEST(${idSequences.currentValue}, ${safeFloor}) + 1`,
          updatedAt: new Date(),
        },
      })
      .returning({ currentValue: idSequences.currentValue });
    const val = Number(inserted[0]?.currentValue);
    return Number.isFinite(val) && val > 0 ? val : null;
  } catch (error) {
    console.error(
      `Atomic sequence allocation skipped (${sequenceKey}):`,
      error instanceof Error ? error.message : error
    );
    return null;
  }
}

export interface PostgresStaffUserInput {
  User_ID: string;
  Staff_Code: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Email?: string;
  Address?: string;
  Joining_Date?: string;
  Designation?: string;
  Password_Hash: string;
  Salt: string;
  Active: boolean;
  Last_Login_At?: string;
  Updated_By?: string;
}

export interface PostgresStaffUserRow {
  userId: string;
  staffCode: string | null;
  username: string;
  fullName: string;
  role: string;
  email: string | null;
  phone: string | null;
  address: string | null;
  joiningDate: string | null;
  designation: string | null;
  passwordHash: string | null;
  salt: string | null;
  active: boolean;
  lastLoginAt: string | null;
  updatedBy: string | null;
  createdAt: Date | null;
  updatedAt: Date | null;
}

export async function mirrorStaffUserToPostgres(user: PostgresStaffUserInput): Promise<void> {
  if (!hasPostgresEnv() || !user.User_ID) return;
  const now = new Date();
  try {
    await db
      .insert(users)
      .values({
        userId: user.User_ID,
        username: user.Username,
        fullName: user.Full_Name,
        role: 'STAFF',
        email: user.Email || '',
        phone: user.Phone || '',
        staffCode: user.Staff_Code,
        address: user.Address || '',
        joiningDate: user.Joining_Date || null,
        designation: user.Designation || '',
        passwordHash: user.Password_Hash,
        salt: user.Salt,
        lastLoginAt: user.Last_Login_At || null,
        updatedBy: user.Updated_By || null,
        active: user.Active !== false,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: users.userId,
        set: {
          username: user.Username,
          fullName: user.Full_Name,
          role: 'STAFF',
          email: user.Email || '',
          phone: user.Phone || '',
          staffCode: user.Staff_Code,
          address: user.Address || '',
          joiningDate: user.Joining_Date || null,
          designation: user.Designation || '',
          passwordHash: user.Password_Hash,
          salt: user.Salt,
          lastLoginAt: user.Last_Login_At || null,
          updatedBy: user.Updated_By || null,
          active: user.Active !== false,
          updatedAt: now,
        },
      });
  } catch (error) {
    console.error('Mirror staff user to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function listStaffUsersFromPostgres(): Promise<PostgresStaffUserRow[]> {
  if (!hasPostgresEnv()) return [];
  try {
    return await db
      .select({
        userId: users.userId,
        staffCode: users.staffCode,
        username: users.username,
        fullName: users.fullName,
        role: users.role,
        email: users.email,
        phone: users.phone,
        address: users.address,
        joiningDate: users.joiningDate,
        designation: users.designation,
        passwordHash: users.passwordHash,
        salt: users.salt,
        active: users.active,
        lastLoginAt: users.lastLoginAt,
        updatedBy: users.updatedBy,
        createdAt: users.createdAt,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .where(eq(users.role, 'STAFF'))
      .orderBy(desc(users.createdAt));
  } catch (error) {
    console.error('List staff users from PostgreSQL skipped:', error instanceof Error ? error.message : error);
    return [];
  }
}

export async function updateStaffUserStatusInPostgres(
  userId: string,
  active: boolean,
  updatedBy?: string
): Promise<void> {
  if (!hasPostgresEnv() || !userId) return;
  try {
    await db
      .update(users)
      .set({ active, updatedBy: updatedBy || null, updatedAt: new Date() })
      .where(eq(users.userId, userId));
  } catch (error) {
    console.error('Update staff status in PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function updateStaffPasswordInPostgres(
  userId: string,
  passwordHash: string,
  salt: string,
  updatedBy?: string
): Promise<void> {
  if (!hasPostgresEnv() || !userId) return;
  try {
    await db
      .update(users)
      .set({ passwordHash, salt, updatedBy: updatedBy || null, updatedAt: new Date() })
      .where(eq(users.userId, userId));
  } catch (error) {
    console.error('Update staff password in PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorOrderToPostgres(order: {
  Order_ID: string;
  Order_No: string;
  Date: string;
  Buyer_Type: string;
  Buyer_Name: string;
  Contact_Phone: string;
  Buyer_User_ID: string;
  Customer_Code?: string;
  Staff_User_ID?: string;
  Staff_Code?: string;
  Staff_Name?: string;
  Status: string;
  Total_Qty?: number;
  Subtotal?: number;
  Gst_Amount?: number;
  Gst_Enabled?: boolean;
  Total_Amount: number;
  Notes: string;
  Items: unknown;
  Idempotency_Key?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !order.Order_ID) return;
  try {
    await db
      .insert(orders)
      .values({
        orderId: order.Order_ID,
        orderNo: order.Order_No,
        date: order.Date,
        sourceRole: order.Staff_User_ID ? 'STAFF' : order.Buyer_Type,
        customerName: order.Buyer_Name,
        contactPhone: order.Contact_Phone,
        customerCode: order.Customer_Code || null,
        buyerUserId: order.Buyer_User_ID || null,
        staffUserId: order.Staff_User_ID || null,
        staffCode: order.Staff_Code || null,
        staffName: order.Staff_Name || null,
        status: order.Status,
        totalQuantity: Math.max(0, Math.floor(Number(order.Total_Qty || 0))),
        subtotalAmount: String(Number(order.Subtotal ?? order.Total_Amount ?? 0).toFixed(2)),
        gstAmount: String(Number(order.Gst_Amount || 0).toFixed(2)),
        gstEnabled: Boolean(order.Gst_Enabled),
        totalAmount: String(Number(order.Total_Amount || 0).toFixed(2)),
        notes: order.Notes || '',
        items: order.Items ?? [],
        idempotencyKey: order.Idempotency_Key || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: orders.orderId,
        set: {
          status: order.Status,
          notes: order.Notes || '',
          staffUserId: order.Staff_User_ID || null,
          staffCode: order.Staff_Code || null,
          staffName: order.Staff_Name || null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror order to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorSaleToPostgres(
  sale: {
    Sale_ID: string;
    Invoice_No: string;
    Date: string;
    Buyer_Name: string;
    Buyer_Phone?: string;
    Customer_Code?: string;
    Buyer_Type: string;
    Payment_Mode: string;
    Gst_Enabled?: boolean;
    Subtotal: number;
    Gst_Amount?: number;
    Total_Amount: number;
    Status?: string;
    Points_Earned?: number;
    Entered_By: string;
    Staff_User_ID?: string;
    Staff_Code?: string;
    Staff_Name?: string;
    Idempotency_Key?: string;
  },
  items: Array<{
    Item_ID: string;
    Sale_ID: string;
    Product_ID: string;
    Product_Name: string;
    SKU: string;
    Quantity: number;
    Unit_Price: number;
    Line_Total: number;
    Serial_Numbers?: string[];
  }>
): Promise<void> {
  if (!hasPostgresEnv() || !sale.Sale_ID) return;
  try {
    await db
      .insert(sales)
      .values({
        saleId: sale.Sale_ID,
        invoiceNumber: sale.Invoice_No,
        date: sale.Date,
        customerName: sale.Buyer_Name,
        customerPhone: sale.Buyer_Phone || '',
        customerCode: sale.Customer_Code || null,
        buyerType: sale.Buyer_Type,
        paymentMode: sale.Payment_Mode,
        isGstInvoice: Boolean(sale.Gst_Enabled || Number(sale.Gst_Amount || 0) > 0),
        subtotalAmount: String(Number(sale.Subtotal || 0).toFixed(2)),
        gstAmount: String(Number(sale.Gst_Amount || 0).toFixed(2)),
        totalAmount: String(Number(sale.Total_Amount || 0).toFixed(2)),
        paidAmount: sale.Payment_Mode === 'CREDIT' ? '0.00' : String(Number(sale.Total_Amount || 0).toFixed(2)),
        outstandingBalance: sale.Payment_Mode === 'CREDIT' ? String(Number(sale.Total_Amount || 0).toFixed(2)) : '0.00',
        status: sale.Status || 'FINALIZED',
        pointsEarned: String(Number(sale.Points_Earned || 0).toFixed(2)),
        createdBy: sale.Entered_By || '',
        staffUserId: sale.Staff_User_ID || null,
        staffCode: sale.Staff_Code || null,
        staffName: sale.Staff_Name || null,
        idempotencyKey: sale.Idempotency_Key || null,
        rawRecord: sale,
      })
      .onConflictDoUpdate({
        target: sales.saleId,
        set: {
          status: sale.Status || 'FINALIZED',
          rawRecord: sale,
        },
      });
    for (const item of items) {
      await db
        .insert(saleItems)
        .values({
          saleItemId: item.Item_ID,
          saleId: item.Sale_ID,
          productId: item.Product_ID,
          productName: item.Product_Name,
          sku: item.SKU || '',
          quantity: Math.max(0, Math.floor(Number(item.Quantity || 0))),
          unitPrice: String(Number(item.Unit_Price || 0).toFixed(2)),
          lineTotal: String(Number(item.Line_Total || 0).toFixed(2)),
          serialNumbers: item.Serial_Numbers || null,
        })
        .onConflictDoNothing();
    }
  } catch (error) {
    console.error('Mirror sale to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorStaffIncentiveConfigToPostgres(cfg: {
  enabled: boolean;
  fixedPerInvoice: number;
  salesPercent: number;
  monthlySalesTarget: number;
  targetAchievementBonus: number;
  updatedBy?: string;
}): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    await db
      .insert(staffIncentiveSettings)
      .values({
        id: 'DEFAULT',
        enabled: Boolean(cfg.enabled),
        fixedPerInvoice: String(Number(cfg.fixedPerInvoice || 0).toFixed(2)),
        salesPercent: String(Number(cfg.salesPercent || 0).toFixed(2)),
        monthlySalesTarget: String(Number(cfg.monthlySalesTarget || 0).toFixed(2)),
        targetAchievementBonus: String(Number(cfg.targetAchievementBonus || 0).toFixed(2)),
        updatedBy: cfg.updatedBy || '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: staffIncentiveSettings.id,
        set: {
          enabled: Boolean(cfg.enabled),
          fixedPerInvoice: String(Number(cfg.fixedPerInvoice || 0).toFixed(2)),
          salesPercent: String(Number(cfg.salesPercent || 0).toFixed(2)),
          monthlySalesTarget: String(Number(cfg.monthlySalesTarget || 0).toFixed(2)),
          targetAchievementBonus: String(Number(cfg.targetAchievementBonus || 0).toFixed(2)),
          updatedBy: cfg.updatedBy || '',
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror staff incentive config skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorStaffIncentiveApprovalToPostgres(rec: {
  approvalId: string;
  monthKey: string;
  staffUserId: string;
  staffCode: string;
  staffName: string;
  invoiceCount: number;
  totalSales: number;
  fixedAmount: number;
  percentAmount: number;
  targetBonusAmount: number;
  totalIncentiveAmount: number;
  status: string;
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !rec.approvalId) return;
  try {
    await db
      .insert(staffIncentiveApprovals)
      .values({
        approvalId: rec.approvalId,
        monthKey: rec.monthKey,
        staffUserId: rec.staffUserId,
        staffCode: rec.staffCode,
        staffName: rec.staffName,
        invoiceCount: rec.invoiceCount,
        totalSales: String(Number(rec.totalSales || 0).toFixed(2)),
        fixedAmount: String(Number(rec.fixedAmount || 0).toFixed(2)),
        percentAmount: String(Number(rec.percentAmount || 0).toFixed(2)),
        targetBonusAmount: String(Number(rec.targetBonusAmount || 0).toFixed(2)),
        totalIncentiveAmount: String(Number(rec.totalIncentiveAmount || 0).toFixed(2)),
        status: rec.status,
        approvedBy: rec.approvedBy || '',
        approvedAt: rec.approvedAt || null,
        notes: rec.notes || '',
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: staffIncentiveApprovals.approvalId,
        set: {
          status: rec.status,
          invoiceCount: rec.invoiceCount,
          totalSales: String(Number(rec.totalSales || 0).toFixed(2)),
          fixedAmount: String(Number(rec.fixedAmount || 0).toFixed(2)),
          percentAmount: String(Number(rec.percentAmount || 0).toFixed(2)),
          targetBonusAmount: String(Number(rec.targetBonusAmount || 0).toFixed(2)),
          totalIncentiveAmount: String(Number(rec.totalIncentiveAmount || 0).toFixed(2)),
          approvedBy: rec.approvedBy || '',
          approvedAt: rec.approvedAt || null,
          notes: rec.notes || '',
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror staff incentive approval skipped:', error instanceof Error ? error.message : error);
  }
}


