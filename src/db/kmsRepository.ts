import crypto from 'node:crypto';
import { and, asc, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  products,
  settings,
  users,
  orders,
  purchases,
  purchaseItems,
  sales,
  saleItems,
  stockMovements,
  batterySerials,
  batterySerialAudit,
  payments,
  gstRecords,
  idSequences,
  staffIncentiveSettings,
  staffIncentiveApprovals,
  visitorEvents,
  visitorLeads,
  leadConsentAudit,
  customerEnquiries,
  specialOffers,
  specialOfferLeads,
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

export type SoftDeleteEntityType =
  | 'PRODUCT'
  | 'SALE'
  | 'PURCHASE'
  | 'EXPENSE'
  | 'ENQUIRY'
  | 'LEAD'
  | 'ORDER'
  | 'USER';

export interface RecycleBinEntry {
  entityType: SoftDeleteEntityType;
  id: string;
  label: string;
  sublabel: string;
  deletedAt: string;
  deletedBy: string;
  deletionReason: string;
  amount?: number;
  hasLinkedHistory: boolean;
  linkedSummary: string[];
  snapshot: Record<string, unknown>;
}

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
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

export interface LegacyUserInput {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Role: string;
  Phone?: string;
  Customer_Code?: string;
  Staff_Code?: string;
  Vehicle_Model?: string;
  Address?: string;
  Joining_Date?: string;
  Designation?: string;
  Password_Hash?: string;
  Salt?: string;
  Last_Login_At?: string;
  Updated_By?: string;
  Session_Version?: number;
  Password_Changed_At?: string;
  Active?: boolean;
}

export function hasPostgresEnv(): boolean {
  if (process.env['SKIP_DB_SYNC'] === '1') return false;
  return Boolean(process.env['SQL_HOST'] && process.env['SQL_DB_NAME'] && process.env['SQL_USER']);
}

export type PostgresWriteFailureHook = (operation: string, message: string) => void;
let postgresWriteFailureHook: PostgresWriteFailureHook | null = null;

export function registerPostgresWriteFailureHook(hook: PostgresWriteFailureHook): void {
  postgresWriteFailureHook = hook;
}

function reportPgWriteFailure(operation: string, error: unknown): void {
  const msg = error instanceof Error ? error.message : String(error || 'Unknown PostgreSQL write failure');
  if (postgresWriteFailureHook) {
    try {
      postgresWriteFailureHook(operation, msg);
    } catch {
      // Never allow telemetry hook to throw
    }
  }
}

async function resolveNullableUserFk(candidateUserId: string | null | undefined): Promise<string | null> {
  const clean = String(candidateUserId || '').trim();
  if (!clean || clean === 'USR-ENV-OWNER') return null;
  try {
    const found = await db
      .select({ userId: users.userId })
      .from(users)
      .where(eq(users.userId, clean))
      .limit(1);
    return found.length > 0 ? found[0].userId : null;
  } catch {
    return null;
  }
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
        isDeleted: false,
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

export async function upsertUserFullToPostgres(user: LegacyUserInput & {
  Email?: string;
  Created_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !user.User_ID || user.User_ID === 'USR-ENV-OWNER') return;
  const safeUsername = String(user.Username || user.User_ID).trim().toLowerCase();
  const now = new Date();
  try {
    const existingByUid = await db
      .select({ id: users.id, userId: users.userId, username: users.username })
      .from(users)
      .where(or(eq(users.userId, user.User_ID), eq(users.username, safeUsername)));

    const matchById = existingByUid.find((r) => r.userId === user.User_ID);
    const matchByName = existingByUid.find((r) => r.username === safeUsername && r.userId !== user.User_ID);
    const finalUsername = matchByName ? `${safeUsername}__${user.User_ID.slice(-6).toLowerCase()}` : safeUsername;

    if (matchById) {
      await db
        .update(users)
        .set({
          username: finalUsername,
          fullName: user.Full_Name || finalUsername,
          role: user.Role || 'CUSTOMER',
          email: user.Email || '',
          phone: user.Phone || '',
          customerCode: user.Customer_Code || null,
          staffCode: user.Staff_Code || null,
          vehicleModel: user.Vehicle_Model || null,
          address: user.Address || '',
          joiningDate: user.Joining_Date || null,
          designation: user.Designation || '',
          ...(user.Password_Hash ? { passwordHash: user.Password_Hash } : {}),
          ...(user.Salt ? { salt: user.Salt } : {}),
          ...(user.Session_Version ? { sessionVersion: Number(user.Session_Version) } : {}),
          ...(user.Password_Changed_At ? { passwordChangedAt: user.Password_Changed_At } : {}),
          ...(user.Last_Login_At ? { lastLoginAt: user.Last_Login_At } : {}),
          ...(user.Updated_By ? { updatedBy: user.Updated_By } : {}),
          active: user.Active !== false,
          ...(user.Is_Deleted !== undefined ? { isDeleted: Boolean(user.Is_Deleted) } : {}),
          ...(user.Deleted_At !== undefined ? { deletedAt: user.Deleted_At || null } : {}),
          ...(user.Deleted_By !== undefined ? { deletedBy: user.Deleted_By || null } : {}),
          ...(user.Deletion_Reason !== undefined ? { deletionReason: user.Deletion_Reason || null } : {}),
          updatedAt: now,
        })
        .where(eq(users.id, matchById.id));
      return;
    }

    await db
      .insert(users)
      .values({
        userId: user.User_ID,
        username: finalUsername,
        fullName: user.Full_Name || finalUsername,
        role: user.Role || 'CUSTOMER',
        email: user.Email || '',
        phone: user.Phone || '',
        customerCode: user.Customer_Code || null,
        staffCode: user.Staff_Code || null,
        vehicleModel: user.Vehicle_Model || null,
        address: user.Address || '',
        joiningDate: user.Joining_Date || null,
        designation: user.Designation || '',
        passwordHash: user.Password_Hash || null,
        salt: user.Salt || null,
        sessionVersion: Number(user.Session_Version || 1),
        passwordChangedAt: user.Password_Changed_At || null,
        lastLoginAt: user.Last_Login_At || null,
        updatedBy: user.Updated_By || null,
        active: user.Active !== false,
        isDeleted: Boolean(user.Is_Deleted),
        deletedAt: user.Deleted_At || null,
        deletedBy: user.Deleted_By || null,
        deletionReason: user.Deletion_Reason || null,
        updatedAt: now,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Upsert full user to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('upsertUserFullToPostgres', error);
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
          isDeleted: Boolean(p.Is_Deleted),
          deletedAt: p.Deleted_At || null,
          deletedBy: p.Deleted_By || null,
          deletionReason: p.Deletion_Reason || null,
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
            ...(p.Is_Deleted !== undefined ? { isDeleted: Boolean(p.Is_Deleted) } : {}),
            ...(p.Deleted_At !== undefined ? { deletedAt: p.Deleted_At || null } : {}),
            ...(p.Deleted_By !== undefined ? { deletedBy: p.Deleted_By || null } : {}),
            ...(p.Deletion_Reason !== undefined ? { deletionReason: p.Deletion_Reason || null } : {}),
            updatedAt: new Date(),
          },
        });
      count++;
    }
    return count;
  } catch (error) {
    console.error('Database product sync skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('syncProductsToPostgres', error);
    return 0;
  }
}

export async function getPostgresRecordCounts() {
  try {
    const [
      uRows,
      pRows,
      sRows,
      lRows,
      aRows,
      eRows,
      salRows,
      purRows,
      expRows,
      delProdRows,
      delSalRows,
      delPurRows,
      delExpRows,
      delEnqRows,
      delLeadRows,
      delOrdRows,
      delUserRows,
      soRows,
      solRows,
    ] = await Promise.all([
      db.select({ id: users.id, role: users.role }).from(users).where(eq(users.isDeleted, false)),
      db.select({ id: products.productId }).from(products).where(eq(products.isDeleted, false)),
      db.select({ key: settings.key }).from(settings),
      db.select({ id: visitorLeads.leadId }).from(visitorLeads).where(eq(visitorLeads.isDeleted, false)),
      db.select({ id: leadConsentAudit.auditId }).from(leadConsentAudit),
      db.select({ id: customerEnquiries.enquiryId }).from(customerEnquiries).where(eq(customerEnquiries.isDeleted, false)),
      db.select({ id: sales.saleId }).from(sales).where(eq(sales.isDeleted, false)),
      db.select({ id: purchases.purchaseId }).from(purchases).where(eq(purchases.isDeleted, false)),
      db.select({ id: expenses.expenseId }).from(expenses).where(eq(expenses.isDeleted, false)),
      db.select({ id: products.productId }).from(products).where(eq(products.isDeleted, true)),
      db.select({ id: sales.saleId }).from(sales).where(eq(sales.isDeleted, true)),
      db.select({ id: purchases.purchaseId }).from(purchases).where(eq(purchases.isDeleted, true)),
      db.select({ id: expenses.expenseId }).from(expenses).where(eq(expenses.isDeleted, true)),
      db.select({ id: customerEnquiries.enquiryId }).from(customerEnquiries).where(eq(customerEnquiries.isDeleted, true)),
      db.select({ id: visitorLeads.leadId }).from(visitorLeads).where(eq(visitorLeads.isDeleted, true)),
      db.select({ id: orders.orderId }).from(orders).where(eq(orders.isDeleted, true)),
      db.select({ id: users.userId }).from(users).where(eq(users.isDeleted, true)),
      db.select({ id: specialOffers.offerId }).from(specialOffers).where(eq(specialOffers.isDeleted, false)),
      db.select({ id: specialOfferLeads.leadId }).from(specialOfferLeads).where(eq(specialOfferLeads.isDeleted, false)),
    ]);
    return {
      users: uRows.length,
      customers: uRows.filter((u) => u.role === 'CUSTOMER').length,
      staff: uRows.filter((u) => u.role === 'STAFF').length,
      products: pRows.length,
      sales: salRows.length,
      purchases: purRows.length,
      expenses: expRows.length,
      settings: sRows.length,
      visitorLeads: lRows.length,
      leadConsentAudit: aRows.length,
      customerEnquiries: eRows.length,
      specialOffers: soRows.length,
      specialOfferLeads: solRows.length,
      recycleBin:
        delProdRows.length +
        delSalRows.length +
        delPurRows.length +
        delExpRows.length +
        delEnqRows.length +
        delLeadRows.length +
        delOrdRows.length +
        delUserRows.length,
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
    reportPgWriteFailure('upsertSettingsToPostgres', error);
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

// NEVER automatically delete conflicting user rows — preserve every user record safely.
export async function mirrorCustomerUserToPostgres(user: LegacyUserInput & {
  Email?: string;
  Created_At?: string;
}): Promise<void> {
  await upsertUserFullToPostgres(user);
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
      .where(and(eq(users.role, 'CUSTOMER'), eq(users.isDeleted, false)))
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
      const validMech = await resolveNullableUserFk(r.mechanicUserId);
      if (!validMech) continue;
      await db
        .insert(mechanicMonthlySummaries)
        .values({
          summaryKey: `${r.mechanicUserId}:${r.monthKey}`,
          monthKey: r.monthKey,
          mechanicUserId: validMech,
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
    const validMech = await resolveNullableUserFk(rec.mechanicUserId);
    if (!validMech) return;
    await db
      .insert(mechanicInvoiceDiscounts)
      .values({
        discountId: rec.discountId,
        saleId: rec.saleId,
        invoiceNo: rec.invoiceNo,
        mechanicUserId: validMech,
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
    reportPgWriteFailure('mirrorInvoiceDiscountToPostgres', error);
  }
}

export async function mirrorRewardLedgerEntryToPostgres(
  entry: MechanicRewardLedgerRecord
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    const validMech = await resolveNullableUserFk(entry.mechanicUserId);
    if (!validMech) return;
    await db
      .insert(mechanicRewardLedger)
      .values({
        ledgerId: entry.ledgerId,
        idempotencyKey: entry.idempotencyKey,
        mechanicUserId: validMech,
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
    reportPgWriteFailure('mirrorRewardLedgerEntryToPostgres', error);
  }
}

export async function mirrorRewardSettlementToPostgres(
  settlement: MechanicRewardSettlementRecord
): Promise<void> {
  if (!hasPostgresEnv()) return;
  try {
    const validMech = await resolveNullableUserFk(settlement.mechanicUserId);
    if (!validMech) return;
    await db
      .insert(mechanicRewardSettlements)
      .values({
        settlementId: settlement.settlementId,
        idempotencyKey: settlement.idempotencyKey,
        monthKey: settlement.monthKey,
        mechanicUserId: validMech,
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
    reportPgWriteFailure('mirrorRewardSettlementToPostgres', error);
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
        isDeleted: false,
      })
      .onConflictDoUpdate({
        target: expenses.expenseId,
        set: {
          expenseDate: rec.expenseDate,
          category: rec.category,
          paymentMode: rec.paymentMode,
          amount: rec.amount.toFixed(2),
          vendorName: rec.vendorName || '',
          referenceNo: rec.referenceNo || '',
          status: rec.status,
          notes: rec.notes || '',
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror expense to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorExpenseToPostgres', error);
  }
}

export async function softDeleteExpenseFromPostgres(
  expenseId: string,
  deletedBy = 'owner',
  reason = 'Soft-deleted by Owner'
): Promise<boolean> {
  if (!hasPostgresEnv() || !expenseId) return false;
  try {
    const res = await db
      .update(expenses)
      .set({
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy,
        deletionReason: reason,
        updatedAt: new Date(),
      })
      .where(and(eq(expenses.expenseId, expenseId), eq(expenses.isDeleted, false)))
      .returning({ expenseId: expenses.expenseId });
    return res.length > 0;
  } catch (error) {
    console.error('Soft-delete expense from PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('softDeleteExpenseFromPostgres', error);
    return false;
  }
}

export async function deleteExpenseFromPostgres(expenseId: string, deletedBy = 'owner'): Promise<void> {
  await softDeleteExpenseFromPostgres(expenseId, deletedBy);
}

export async function findExpenseByIdempotencyKey(key: string): Promise<boolean> {
  if (!hasPostgresEnv() || !key) return false;
  try {
    const rows = await db
      .select({ expenseId: expenses.expenseId })
      .from(expenses)
      .where(and(eq(expenses.idempotencyKey, key), eq(expenses.isDeleted, false)))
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
    const rows = await db
      .select()
      .from(expenses)
      .where(eq(expenses.isDeleted, false))
      .orderBy(desc(expenses.createdAt))
      .limit(1000);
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
  outcome: 'ALLOWED' | 'BLOCKED' | 'FAILED' | 'SUCCESS' | 'WARNING';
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
  backupTier?: string;
  action: 'BACKUP_CREATED' | 'VERIFY_PASSED' | 'VERIFY_FAILED' | 'RETENTION_PRUNED';
  databaseName: string;
  tableCount: number;
  totalRows: number;
  encryptedByteSize: number;
  encryptedSha256: string;
  primaryPath: string;
  secondaryPath?: string;
  verifiedOk: boolean;
  restoreTestedAt?: string;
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
        backupTier: entry.backupTier || 'MANUAL',
        action: entry.action,
        databaseName: entry.databaseName,
        tableCount: entry.tableCount,
        totalRows: entry.totalRows,
        encryptedByteSize: entry.encryptedByteSize,
        encryptedSha256: entry.encryptedSha256,
        primaryPath: entry.primaryPath,
        secondaryPath: entry.secondaryPath || '',
        verifiedOk: entry.verifiedOk,
        restoreTestedAt: entry.restoreTestedAt || null,
        performedBy: entry.performedBy,
        details: sanitizeAuditDetails(entry.details),
      })
      .onConflictDoUpdate({
        target: backupLogs.backupId,
        set: {
          backupTier: entry.backupTier || 'MANUAL',
          action: entry.action,
          verifiedOk: entry.verifiedOk,
          ...(entry.restoreTestedAt ? { restoreTestedAt: entry.restoreTestedAt } : {}),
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
    backupTier: string;
    action: string;
    databaseName: string;
    tableCount: number;
    totalRows: number;
    encryptedByteSize: number;
    encryptedSha256: string;
    verifiedOk: boolean;
    restoreTestedAt: string;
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
      backupTier: r.backupTier || 'MANUAL',
      action: r.action,
      databaseName: r.databaseName,
      tableCount: r.tableCount,
      totalRows: r.totalRows,
      encryptedByteSize: r.encryptedByteSize,
      encryptedSha256: r.encryptedSha256 || '',
      verifiedOk: r.verifiedOk,
      restoreTestedAt: r.restoreTestedAt || '',
      performedBy: r.performedBy,
      details: sanitizeAuditDetails(r.details),
      createdAt: r.createdAt ? r.createdAt.toISOString() : '',
    }));
  } catch {
    return [];
  }
}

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
        isDeleted: false,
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
    reportPgWriteFailure('mirrorStaffUserToPostgres', error);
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
      .where(and(eq(users.role, 'STAFF'), eq(users.isDeleted, false)))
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
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !order.Order_ID) return;
  try {
    const [validBuyer, validStaff] = await Promise.all([
      resolveNullableUserFk(order.Buyer_User_ID),
      resolveNullableUserFk(order.Staff_User_ID),
    ]);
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
        buyerUserId: validBuyer,
        staffUserId: validStaff,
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
        isDeleted: Boolean(order.Is_Deleted),
        deletedAt: order.Deleted_At || null,
        deletedBy: order.Deleted_By || null,
        deletionReason: order.Deletion_Reason || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: orders.orderId,
        set: {
          status: order.Status,
          notes: order.Notes || '',
          staffUserId: validStaff,
          staffCode: order.Staff_Code || null,
          staffName: order.Staff_Name || null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror order to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorOrderToPostgres', error);
  }
}

export async function mirrorPurchaseToPostgres(purchase: {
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
  Taxable_Amount?: number;
  Gst_Rate?: number;
  Gst_Amount?: number;
  Total_Amount: number;
  Serial_Numbers?: string[];
  Notes: string;
  Entered_By: string;
  Updated_By?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !purchase.Purchase_ID || !purchase.Product_ID) return;
  try {
    const qty = Math.max(0, Math.floor(Number(purchase.Quantity || 0)));
    const price = Number(purchase.Purchase_Price || 0);
    const gstRate = Number(purchase.Gst_Rate || 0);
    const taxable = Number(purchase.Taxable_Amount ?? qty * price);
    const gstAmt = Number(purchase.Gst_Amount || 0);
    const total = Number(purchase.Total_Amount || taxable + gstAmt);
    const deleted = Boolean(purchase.Is_Deleted);

    await db
      .insert(purchases)
      .values({
        purchaseId: purchase.Purchase_ID,
        date: purchase.Date,
        invoiceNo: purchase.Invoice_No || '',
        productId: purchase.Product_ID,
        productName: purchase.Product_Name,
        sku: purchase.SKU || '',
        quantity: qty,
        purchasePrice: price.toFixed(2),
        taxableAmount: taxable.toFixed(2),
        gstRate: gstRate.toFixed(2),
        gstAmount: gstAmt.toFixed(2),
        totalAmount: total.toFixed(2),
        supplier: purchase.Supplier_Name || '',
        brand: purchase.Brand || '',
        notes: purchase.Notes || '',
        createdBy: purchase.Entered_By || '',
        updatedBy: purchase.Updated_By || null,
        rawRecord: purchase,
        isDeleted: deleted,
        deletedAt: purchase.Deleted_At || null,
        deletedBy: purchase.Deleted_By || null,
        deletionReason: purchase.Deletion_Reason || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: purchases.purchaseId,
        set: {
          date: purchase.Date,
          invoiceNo: purchase.Invoice_No || '',
          productId: purchase.Product_ID,
          productName: purchase.Product_Name,
          sku: purchase.SKU || '',
          quantity: qty,
          purchasePrice: price.toFixed(2),
          taxableAmount: taxable.toFixed(2),
          gstRate: gstRate.toFixed(2),
          gstAmount: gstAmt.toFixed(2),
          totalAmount: total.toFixed(2),
          supplier: purchase.Supplier_Name || '',
          brand: purchase.Brand || '',
          notes: purchase.Notes || '',
          updatedBy: purchase.Updated_By || null,
          rawRecord: purchase,
          isDeleted: deleted,
          deletedAt: purchase.Deleted_At || null,
          deletedBy: purchase.Deleted_By || null,
          deletionReason: purchase.Deletion_Reason || null,
          updatedAt: new Date(),
        },
      });

    // Purchase Item record (single-line normalized row)
    await db
      .insert(purchaseItems)
      .values({
        purchaseItemId: `PIT-${purchase.Purchase_ID}`,
        purchaseId: purchase.Purchase_ID,
        productId: purchase.Product_ID,
        productName: purchase.Product_Name,
        sku: purchase.SKU || '',
        quantity: qty,
        purchasePrice: price.toFixed(2),
        gstRate: gstRate.toFixed(2),
        gstAmount: gstAmt.toFixed(2),
        lineTotal: total.toFixed(2),
        serialNumbers: purchase.Serial_Numbers || null,
        isDeleted: deleted,
        deletedAt: purchase.Deleted_At || null,
        deletedBy: purchase.Deleted_By || null,
        deletionReason: purchase.Deletion_Reason || null,
      })
      .onConflictDoUpdate({
        target: purchaseItems.purchaseItemId,
        set: {
          productId: purchase.Product_ID,
          productName: purchase.Product_Name,
          sku: purchase.SKU || '',
          quantity: qty,
          purchasePrice: price.toFixed(2),
          gstRate: gstRate.toFixed(2),
          gstAmount: gstAmt.toFixed(2),
          lineTotal: total.toFixed(2),
          serialNumbers: purchase.Serial_Numbers || null,
          isDeleted: deleted,
          deletedAt: purchase.Deleted_At || null,
          deletedBy: purchase.Deleted_By || null,
          deletionReason: purchase.Deletion_Reason || null,
        },
      });

    // Input GST record if applicable
    if (gstAmt > 0) {
      const half = Number((gstAmt / 2).toFixed(2));
      await db
        .insert(gstRecords)
        .values({
          gstRecordId: `GST-PUR-${purchase.Purchase_ID}`,
          recordType: 'INPUT_PURCHASE',
          purchaseId: purchase.Purchase_ID,
          invoiceNumber: purchase.Invoice_No || purchase.Purchase_ID,
          invoiceDate: purchase.Date,
          partyName: purchase.Supplier_Name || '',
          taxableAmount: taxable.toFixed(2),
          gstRate: gstRate.toFixed(2),
          cgstAmount: half.toFixed(2),
          sgstAmount: Number((gstAmt - half).toFixed(2)).toFixed(2),
          igstAmount: '0.00',
          totalGstAmount: gstAmt.toFixed(2),
          totalInvoiceAmount: total.toFixed(2),
          status: deleted ? 'CANCELLED' : 'ACTIVE',
          isDeleted: deleted,
          deletedAt: purchase.Deleted_At || null,
          deletedBy: purchase.Deleted_By || null,
          deletionReason: purchase.Deletion_Reason || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: gstRecords.gstRecordId,
          set: {
            invoiceNumber: purchase.Invoice_No || purchase.Purchase_ID,
            invoiceDate: purchase.Date,
            partyName: purchase.Supplier_Name || '',
            taxableAmount: taxable.toFixed(2),
            gstRate: gstRate.toFixed(2),
            cgstAmount: half.toFixed(2),
            sgstAmount: Number((gstAmt - half).toFixed(2)).toFixed(2),
            totalGstAmount: gstAmt.toFixed(2),
            totalInvoiceAmount: total.toFixed(2),
            status: deleted ? 'CANCELLED' : 'ACTIVE',
            isDeleted: deleted,
            deletedAt: purchase.Deleted_At || null,
            deletedBy: purchase.Deleted_By || null,
            deletionReason: purchase.Deletion_Reason || null,
            updatedAt: new Date(),
          },
        });
    }
  } catch (error) {
    console.error('Mirror purchase to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorPurchaseToPostgres', error);
  }
}

export async function mirrorSaleToPostgres(
  sale: {
    Sale_ID: string;
    Invoice_No: string;
    Date: string;
    Buyer_Name: string;
    Buyer_User_ID?: string;
    Buyer_Phone?: string;
    Customer_Code?: string;
    Buyer_Type: string;
    Payment_Mode: string;
    Credit_Status?: string;
    Credit_Paid_At?: string;
    Credit_Settled_Mode?: string;
    Gst_Enabled?: boolean;
    Gst_Rate?: number;
    Taxable_Amount?: number;
    Manual_Discount_Amount?: number;
    Subtotal: number;
    Gst_Amount?: number;
    Total_Amount: number;
    Status?: string;
    Points_Earned?: number;
    Entered_By: string;
    Updated_By?: string;
    Staff_User_ID?: string;
    Staff_Code?: string;
    Staff_Name?: string;
    Idempotency_Key?: string;
    Is_Deleted?: boolean;
    Deleted_At?: string;
    Deleted_By?: string;
    Deletion_Reason?: string;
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
    Warranty_Months?: number;
    Warranty_Start_Date?: string;
    Warranty_Expiry_Date?: string;
  }>
): Promise<void> {
  if (!hasPostgresEnv() || !sale.Sale_ID) return;
  try {
    const [validBuyer, validStaff] = await Promise.all([
      resolveNullableUserFk(sale.Buyer_User_ID),
      resolveNullableUserFk(sale.Staff_User_ID),
    ]);
    const deleted = Boolean(sale.Is_Deleted);
    const total = Number(sale.Total_Amount || 0);
    const gstAmt = Number(sale.Gst_Amount || 0);
    const gstRate = Number(sale.Gst_Rate || 0);
    const taxable = Number(sale.Taxable_Amount ?? sale.Subtotal ?? 0);
    const manualDiscount = Number(sale.Manual_Discount_Amount || 0);
    const isCredit = String(sale.Payment_Mode || 'CASH').toUpperCase() === 'CREDIT';
    const isPaid = !isCredit || sale.Credit_Status === 'PAID';
    const status = sale.Status || 'FINALIZED';
    const isCancelled = status === 'CANCELLED' || deleted;

    await db
      .insert(sales)
      .values({
        saleId: sale.Sale_ID,
        invoiceNumber: sale.Invoice_No,
        date: sale.Date,
        buyerUserId: validBuyer,
        customerName: sale.Buyer_Name,
        customerPhone: sale.Buyer_Phone || '',
        customerCode: sale.Customer_Code || null,
        buyerType: sale.Buyer_Type,
        paymentMode: sale.Payment_Mode,
        creditStatus: sale.Credit_Status || null,
        creditPaidAt: sale.Credit_Paid_At || null,
        creditSettledMode: sale.Credit_Settled_Mode || null,
        isGstInvoice: Boolean(sale.Gst_Enabled || gstAmt > 0),
        gstRate: gstRate.toFixed(2),
        taxableAmount: taxable.toFixed(2),
        manualDiscountAmount: manualDiscount.toFixed(2),
        subtotalAmount: Number(sale.Subtotal || 0).toFixed(2),
        gstAmount: gstAmt.toFixed(2),
        totalAmount: total.toFixed(2),
        paidAmount: isPaid && status === 'FINALIZED' ? total.toFixed(2) : '0.00',
        outstandingBalance: !isPaid && status === 'FINALIZED' ? total.toFixed(2) : '0.00',
        status,
        pointsEarned: Number(sale.Points_Earned || 0).toFixed(2),
        createdBy: sale.Entered_By || '',
        updatedBy: sale.Updated_By || null,
        staffUserId: validStaff,
        staffCode: sale.Staff_Code || null,
        staffName: sale.Staff_Name || null,
        idempotencyKey: sale.Idempotency_Key || null,
        rawRecord: sale,
        isDeleted: deleted,
        deletedAt: sale.Deleted_At || null,
        deletedBy: sale.Deleted_By || null,
        deletionReason: sale.Deletion_Reason || null,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: sales.saleId,
        set: {
          invoiceNumber: sale.Invoice_No,
          date: sale.Date,
          buyerUserId: validBuyer,
          customerName: sale.Buyer_Name,
          customerPhone: sale.Buyer_Phone || '',
          customerCode: sale.Customer_Code || null,
          buyerType: sale.Buyer_Type,
          paymentMode: sale.Payment_Mode,
          creditStatus: sale.Credit_Status || null,
          creditPaidAt: sale.Credit_Paid_At || null,
          creditSettledMode: sale.Credit_Settled_Mode || null,
          isGstInvoice: Boolean(sale.Gst_Enabled || gstAmt > 0),
          gstRate: gstRate.toFixed(2),
          taxableAmount: taxable.toFixed(2),
          manualDiscountAmount: manualDiscount.toFixed(2),
          subtotalAmount: Number(sale.Subtotal || 0).toFixed(2),
          gstAmount: gstAmt.toFixed(2),
          totalAmount: total.toFixed(2),
          paidAmount: isPaid && status === 'FINALIZED' ? total.toFixed(2) : '0.00',
          outstandingBalance: !isPaid && status === 'FINALIZED' ? total.toFixed(2) : '0.00',
          status,
          pointsEarned: Number(sale.Points_Earned || 0).toFixed(2),
          updatedBy: sale.Updated_By || null,
          rawRecord: sale,
          isDeleted: deleted,
          deletedAt: sale.Deleted_At || null,
          deletedBy: sale.Deleted_By || null,
          deletionReason: sale.Deletion_Reason || null,
          updatedAt: new Date(),
        },
      });

    // Mark removed edit items soft-deleted safely instead of deleting past DB rows blindly
    const activeItemIds = items.map((i) => i.Item_ID).filter(Boolean);
    if (activeItemIds.length > 0) {
      const existingSaleItemRows = await db
        .select({ saleItemId: saleItems.saleItemId })
        .from(saleItems)
        .where(eq(saleItems.saleId, sale.Sale_ID));
      const staleIds = existingSaleItemRows
        .map((r) => r.saleItemId)
        .filter((id) => !activeItemIds.includes(id));
      if (staleIds.length > 0) {
        await db
          .update(saleItems)
          .set({ isDeleted: true, deletedAt: new Date().toISOString(), deletionReason: 'Replaced during invoice edit' })
          .where(inArray(saleItems.saleItemId, staleIds));
      }
    }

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
          unitPrice: Number(item.Unit_Price || 0).toFixed(2),
          lineTotal: Number(item.Line_Total || 0).toFixed(2),
          serialNumbers: item.Serial_Numbers || null,
          warrantyMonths: item.Warranty_Months ?? null,
          warrantyStartDate: item.Warranty_Start_Date || null,
          warrantyExpiryDate: item.Warranty_Expiry_Date || null,
          isDeleted: deleted,
          deletedAt: sale.Deleted_At || null,
          deletedBy: sale.Deleted_By || null,
          deletionReason: sale.Deletion_Reason || null,
        })
        .onConflictDoUpdate({
          target: saleItems.saleItemId,
          set: {
            productId: item.Product_ID,
            productName: item.Product_Name,
            sku: item.SKU || '',
            quantity: Math.max(0, Math.floor(Number(item.Quantity || 0))),
            unitPrice: Number(item.Unit_Price || 0).toFixed(2),
            lineTotal: Number(item.Line_Total || 0).toFixed(2),
            serialNumbers: item.Serial_Numbers || null,
            warrantyMonths: item.Warranty_Months ?? null,
            warrantyStartDate: item.Warranty_Start_Date || null,
            warrantyExpiryDate: item.Warranty_Expiry_Date || null,
            isDeleted: deleted,
            deletedAt: sale.Deleted_At || null,
            deletedBy: sale.Deleted_By || null,
            deletionReason: sale.Deletion_Reason || null,
          },
        });
    }

    // Record Payment ledger row for finalized non-draft invoices
    if (status !== 'DRAFT') {
      const paymentStatus = isCancelled ? 'REVERSED' : isPaid ? 'COMPLETED' : 'PENDING';
      const effectiveMode =
        isCredit && sale.Credit_Status === 'PAID' && sale.Credit_Settled_Mode
          ? sale.Credit_Settled_Mode
          : sale.Payment_Mode || 'CASH';
      await db
        .insert(payments)
        .values({
          paymentId: `PAY-SAL-${sale.Sale_ID}`,
          paymentType: isCredit && isPaid ? 'CREDIT_SETTLEMENT' : 'SALE_RECEIPT',
          saleId: sale.Sale_ID,
          customerUserId: validBuyer,
          partyName: sale.Buyer_Name || '',
          paymentMode: effectiveMode,
          amount: total.toFixed(2),
          paymentDate: sale.Credit_Paid_At || sale.Date,
          referenceNo: sale.Invoice_No,
          status: paymentStatus,
          notes: `Invoice ${sale.Invoice_No}`,
          createdBy: sale.Updated_By || sale.Entered_By || '',
          isDeleted: deleted,
          deletedAt: sale.Deleted_At || null,
          deletedBy: sale.Deleted_By || null,
          deletionReason: sale.Deletion_Reason || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: payments.paymentId,
          set: {
            paymentType: isCredit && isPaid ? 'CREDIT_SETTLEMENT' : 'SALE_RECEIPT',
            customerUserId: validBuyer,
            partyName: sale.Buyer_Name || '',
            paymentMode: effectiveMode,
            amount: total.toFixed(2),
            paymentDate: sale.Credit_Paid_At || sale.Date,
            referenceNo: sale.Invoice_No,
            status: paymentStatus,
            isDeleted: deleted,
            deletedAt: sale.Deleted_At || null,
            deletedBy: sale.Deleted_By || null,
            deletionReason: sale.Deletion_Reason || null,
            updatedAt: new Date(),
          },
        });
    }

    // Record Output GST row when GST invoice
    if (Boolean(sale.Gst_Enabled || gstAmt > 0)) {
      const half = Number((gstAmt / 2).toFixed(2));
      await db
        .insert(gstRecords)
        .values({
          gstRecordId: `GST-SAL-${sale.Sale_ID}`,
          recordType: 'OUTPUT_SALE',
          saleId: sale.Sale_ID,
          invoiceNumber: sale.Invoice_No,
          invoiceDate: sale.Date,
          partyName: sale.Buyer_Name || '',
          taxableAmount: taxable.toFixed(2),
          gstRate: gstRate.toFixed(2),
          cgstAmount: half.toFixed(2),
          sgstAmount: Number((gstAmt - half).toFixed(2)).toFixed(2),
          igstAmount: '0.00',
          totalGstAmount: gstAmt.toFixed(2),
          totalInvoiceAmount: total.toFixed(2),
          status: isCancelled ? 'CANCELLED' : 'ACTIVE',
          isDeleted: deleted,
          deletedAt: sale.Deleted_At || null,
          deletedBy: sale.Deleted_By || null,
          deletionReason: sale.Deletion_Reason || null,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: gstRecords.gstRecordId,
          set: {
            invoiceNumber: sale.Invoice_No,
            invoiceDate: sale.Date,
            partyName: sale.Buyer_Name || '',
            taxableAmount: taxable.toFixed(2),
            gstRate: gstRate.toFixed(2),
            cgstAmount: half.toFixed(2),
            sgstAmount: Number((gstAmt - half).toFixed(2)).toFixed(2),
            totalGstAmount: gstAmt.toFixed(2),
            totalInvoiceAmount: total.toFixed(2),
            status: isCancelled ? 'CANCELLED' : 'ACTIVE',
            isDeleted: deleted,
            deletedAt: sale.Deleted_At || null,
            deletedBy: sale.Deleted_By || null,
            deletionReason: sale.Deletion_Reason || null,
            updatedAt: new Date(),
          },
        });
    }
  } catch (error) {
    console.error('Mirror sale to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorSaleToPostgres', error);
  }
}

export async function mirrorBatterySerialToPostgres(rec: {
  Serial_ID: string;
  Serial_Number: string;
  Product_ID: string;
  Product_Name: string;
  SKU?: string;
  Brand?: string;
  Purchase_ID?: string;
  Purchase_Invoice_Number?: string;
  Purchase_Date?: string;
  Supplier?: string;
  Purchase_Price?: number;
  Sale_ID?: string;
  Sale_Invoice_Number?: string;
  Customer_Name?: string;
  Customer_Mobile?: string;
  Warranty_Months?: number;
  Warranty_Start_Date?: string;
  Warranty_Expiry_Date?: string;
  Notes?: string;
  Stock_Status: string;
  Created_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !rec.Serial_ID || !rec.Serial_Number || !rec.Product_ID) return;
  try {
    await db
      .insert(batterySerials)
      .values({
        serialRecordId: rec.Serial_ID,
        serialNumber: rec.Serial_Number,
        productId: rec.Product_ID,
        productName: rec.Product_Name,
        sku: rec.SKU || '',
        brand: rec.Brand || '',
        purchaseId: rec.Purchase_ID || null,
        purchaseInvoiceNumber: rec.Purchase_Invoice_Number || null,
        purchaseDate: rec.Purchase_Date || null,
        supplier: rec.Supplier || null,
        purchasePrice: rec.Purchase_Price !== undefined ? Number(rec.Purchase_Price).toFixed(2) : null,
        saleId: rec.Sale_ID || null,
        invoiceNumber: rec.Sale_Invoice_Number || null,
        customerName: rec.Customer_Name || null,
        customerPhone: rec.Customer_Mobile || null,
        warrantyMonths: rec.Warranty_Months ?? 0,
        warrantyStartDate: rec.Warranty_Start_Date || null,
        warrantyEndDate: rec.Warranty_Expiry_Date || null,
        notes: rec.Notes || null,
        status: rec.Stock_Status || 'IN_STOCK',
        rawRecord: rec,
        isDeleted: Boolean(rec.Is_Deleted),
        deletedAt: rec.Deleted_At || null,
        deletedBy: rec.Deleted_By || null,
        deletionReason: rec.Deletion_Reason || null,
        createdAt: rec.Created_At || new Date().toISOString(),
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: batterySerials.serialRecordId,
        set: {
          purchaseId: rec.Purchase_ID || null,
          purchaseInvoiceNumber: rec.Purchase_Invoice_Number || null,
          purchaseDate: rec.Purchase_Date || null,
          supplier: rec.Supplier || null,
          purchasePrice: rec.Purchase_Price !== undefined ? Number(rec.Purchase_Price).toFixed(2) : null,
          saleId: rec.Sale_ID || null,
          invoiceNumber: rec.Sale_Invoice_Number || null,
          customerName: rec.Customer_Name || null,
          customerPhone: rec.Customer_Mobile || null,
          warrantyMonths: rec.Warranty_Months ?? 0,
          warrantyStartDate: rec.Warranty_Start_Date || null,
          warrantyEndDate: rec.Warranty_Expiry_Date || null,
          notes: rec.Notes || null,
          status: rec.Stock_Status || 'IN_STOCK',
          rawRecord: rec,
          isDeleted: Boolean(rec.Is_Deleted),
          deletedAt: rec.Deleted_At || null,
          deletedBy: rec.Deleted_By || null,
          deletionReason: rec.Deletion_Reason || null,
          updatedAt: new Date(),
        },
      });
  } catch (error) {
    console.error('Mirror battery serial to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorBatterySerialToPostgres', error);
  }
}

export async function mirrorBatteryAuditToPostgres(entry: {
  Audit_ID: string;
  Serial_ID?: string;
  Serial_Number: string;
  Product_ID: string;
  SKU?: string;
  Action: string;
  Status_Before?: string;
  Status_After?: string;
  Reference_ID?: string;
  Invoice_No?: string;
  Party_Name?: string;
  Party_Mobile?: string;
  Performed_By?: string;
  Created_At: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !entry.Audit_ID || !entry.Product_ID) return;
  try {
    await db
      .insert(batterySerialAudit)
      .values({
        auditId: entry.Audit_ID,
        serialId: entry.Serial_ID || '',
        serialNumber: entry.Serial_Number,
        productId: entry.Product_ID,
        sku: entry.SKU || '',
        action: entry.Action,
        statusBefore: entry.Status_Before || '',
        statusAfter: entry.Status_After || '',
        referenceId: entry.Reference_ID || '',
        invoiceNo: entry.Invoice_No || null,
        partyName: entry.Party_Name || null,
        partyMobile: entry.Party_Mobile || null,
        actor: entry.Performed_By || '',
        timestamp: entry.Created_At || new Date().toISOString(),
        details: entry,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Mirror battery audit to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorStockMovementsToPostgres(
  movements: Array<{
    Movement_ID: string;
    Date: string;
    Product_ID: string;
    Product_Name: string;
    SKU?: string;
    Movement_Type: string;
    Qty_Change: number;
    Stock_Before?: number;
    Stock_After?: number;
    Reference_ID?: string;
    Notes?: string;
    Performed_By?: string;
  }>
): Promise<void> {
  if (!hasPostgresEnv() || movements.length === 0) return;
  try {
    for (const m of movements) {
      if (!m.Movement_ID || !m.Product_ID) continue;
      await db
        .insert(stockMovements)
        .values({
          movementId: m.Movement_ID,
          date: m.Date,
          productId: m.Product_ID,
          productName: m.Product_Name,
          sku: m.SKU || '',
          movementType: m.Movement_Type,
          quantityChange: Math.trunc(Number(m.Qty_Change || 0)),
          stockBefore: Math.trunc(Number(m.Stock_Before || 0)),
          stockAfter: Math.trunc(Number(m.Stock_After || 0)),
          referenceId: m.Reference_ID || '',
          notes: m.Notes || '',
          createdBy: m.Performed_By || '',
          isDeleted: false,
        })
        .onConflictDoNothing();
    }
  } catch (error) {
    console.error('Mirror stock movements to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorStockMovementsToPostgres', error);
  }
}

export async function mirrorVisitorLeadToPostgres(lead: {
  Lead_ID: string;
  Name: string;
  Email: string;
  Mobile?: string;
  Marketing_Consent: boolean;
  Subscription_Status?: string;
  Date_Registered: string;
  Unsubscribe_Date?: string;
  Consent_Updated_At?: string;
  Unsubscribe_Token_Hash?: string;
  Unsubscribe_Token_Expires_At?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !lead.Lead_ID || !lead.Email) return;
  try {
    await db
      .insert(visitorLeads)
      .values({
        leadId: lead.Lead_ID,
        name: lead.Name,
        email: lead.Email,
        mobile: lead.Mobile || '',
        marketingConsent: Boolean(lead.Marketing_Consent),
        subscriptionStatus: lead.Subscription_Status || 'NO_CONSENT',
        dateRegistered: lead.Date_Registered,
        unsubscribeDate: lead.Unsubscribe_Date || null,
        consentUpdatedAt: lead.Consent_Updated_At || null,
        unsubscribeTokenHash: lead.Unsubscribe_Token_Hash || null,
        unsubscribeTokenExpiresAt: lead.Unsubscribe_Token_Expires_At || null,
        isDeleted: Boolean(lead.Is_Deleted),
        deletedAt: lead.Deleted_At || null,
        deletedBy: lead.Deleted_By || null,
        deletionReason: lead.Deletion_Reason || null,
      })
      .onConflictDoUpdate({
        target: visitorLeads.leadId,
        set: {
          name: lead.Name,
          mobile: lead.Mobile || '',
          marketingConsent: Boolean(lead.Marketing_Consent),
          subscriptionStatus: lead.Subscription_Status || 'NO_CONSENT',
          unsubscribeDate: lead.Unsubscribe_Date || null,
          consentUpdatedAt: lead.Consent_Updated_At || null,
          isDeleted: Boolean(lead.Is_Deleted),
          deletedAt: lead.Deleted_At || null,
          deletedBy: lead.Deleted_By || null,
          deletionReason: lead.Deletion_Reason || null,
        },
      });
  } catch (error) {
    console.error('Mirror visitor lead to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorLeadConsentAuditToPostgres(audit: {
  Audit_ID: string;
  Lead_ID: string;
  Email: string;
  Action: string;
  Previous_Consent: boolean | null;
  New_Consent: boolean;
  Previous_Status: string | null;
  New_Status: string;
  Actor: string;
  Timestamp: string;
  Note?: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !audit.Audit_ID || !audit.Lead_ID) return;
  try {
    await db
      .insert(leadConsentAudit)
      .values({
        auditId: audit.Audit_ID,
        leadId: audit.Lead_ID,
        email: audit.Email,
        action: audit.Action,
        previousConsent: audit.Previous_Consent,
        newConsent: audit.New_Consent,
        previousStatus: audit.Previous_Status,
        newStatus: audit.New_Status,
        actor: audit.Actor,
        timestamp: audit.Timestamp,
        note: audit.Note || null,
      })
      .onConflictDoNothing();
  } catch (error) {
    console.error('Mirror lead audit to PostgreSQL skipped:', error instanceof Error ? error.message : error);
  }
}

export async function mirrorVisitorEventToPostgres(ev: {
  Event_ID: string;
  Timestamp: string;
  Path: string;
  Product_ID?: string;
  Product_Name?: string;
  Traffic_Source?: string;
  Device_Type?: string;
  Country?: string;
  City?: string;
  Is_Returning?: boolean;
  Visitor_Hash: string;
}): Promise<void> {
  if (!hasPostgresEnv() || !ev.Event_ID) return;
  try {
    await db
      .insert(visitorEvents)
      .values({
        eventId: ev.Event_ID,
        timestamp: ev.Timestamp,
        path: ev.Path,
        productId: ev.Product_ID || null,
        productName: ev.Product_Name || null,
        trafficSource: ev.Traffic_Source || 'Direct',
        deviceType: ev.Device_Type || 'Desktop',
        country: ev.Country || '',
        city: ev.City || '',
        isReturning: Boolean(ev.Is_Returning),
        visitorHash: ev.Visitor_Hash,
      })
      .onConflictDoNothing();
  } catch {
    // Non-fatal analytics write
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
    const validStaff = await resolveNullableUserFk(rec.staffUserId);
    if (!validStaff) return;
    await db
      .insert(staffIncentiveApprovals)
      .values({
        approvalId: rec.approvalId,
        monthKey: rec.monthKey,
        staffUserId: validStaff,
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

export interface PostgresCustomerEnquiryInput {
  Enquiry_ID: string;
  Customer_Name: string;
  Business_Name?: string;
  Email: string;
  Mobile: string;
  Requirement: string;
  Message: string;
  Status: string;
  Date: string;
  Updated_At?: string;
  Idempotency_Key?: string;
}

export async function mirrorEnquiryToPostgres(enq: PostgresCustomerEnquiryInput): Promise<void> {
  if (!hasPostgresEnv() || !enq.Enquiry_ID) return;
  try {
    await db
      .insert(customerEnquiries)
      .values({
        enquiryId: enq.Enquiry_ID,
        customerName: enq.Customer_Name,
        businessName: enq.Business_Name || '',
        email: enq.Email || '',
        mobile: enq.Mobile || '',
        requirement: enq.Requirement || '',
        message: enq.Message || '',
        status: enq.Status || 'NEW',
        date: enq.Date || new Date().toISOString(),
        updatedAt: enq.Updated_At || null,
        idempotencyKey: enq.Idempotency_Key || null,
        isDeleted: false,
      })
      .onConflictDoUpdate({
        target: customerEnquiries.enquiryId,
        set: {
          customerName: enq.Customer_Name,
          businessName: enq.Business_Name || '',
          email: enq.Email || '',
          mobile: enq.Mobile || '',
          requirement: enq.Requirement || '',
          message: enq.Message || '',
          status: enq.Status || 'NEW',
          date: enq.Date || new Date().toISOString(),
          updatedAt: enq.Updated_At || new Date().toISOString(),
        },
      });
  } catch (error) {
    console.error('Mirror enquiry to PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('mirrorEnquiryToPostgres', error);
  }
}

export async function listEnquiriesFromPostgres(): Promise<PostgresCustomerEnquiryInput[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db
      .select()
      .from(customerEnquiries)
      .where(eq(customerEnquiries.isDeleted, false))
      .orderBy(desc(customerEnquiries.date));
    return rows.map((r) => ({
      Enquiry_ID: r.enquiryId,
      Customer_Name: r.customerName,
      Business_Name: r.businessName || '',
      Email: r.email || '',
      Mobile: r.mobile || '',
      Requirement: r.requirement || '',
      Message: r.message || '',
      Status: r.status || 'NEW',
      Date: r.date || new Date().toISOString(),
      ...(r.updatedAt ? { Updated_At: r.updatedAt } : {}),
      ...(r.idempotencyKey ? { Idempotency_Key: r.idempotencyKey } : {}),
    }));
  } catch (error) {
    console.error('List enquiries from PostgreSQL skipped:', error instanceof Error ? error.message : error);
    return [];
  }
}

export async function softDeleteEnquiryFromPostgres(
  enquiryId: string,
  deletedBy = 'owner',
  reason = 'Soft-deleted by Owner'
): Promise<boolean> {
  if (!hasPostgresEnv() || !enquiryId) return false;
  try {
    const res = await db
      .update(customerEnquiries)
      .set({
        isDeleted: true,
        deletedAt: new Date().toISOString(),
        deletedBy,
        deletionReason: reason,
      })
      .where(and(eq(customerEnquiries.enquiryId, enquiryId), eq(customerEnquiries.isDeleted, false)))
      .returning({ enquiryId: customerEnquiries.enquiryId });
    return res.length > 0;
  } catch (error) {
    console.error('Soft-delete enquiry from PostgreSQL skipped:', error instanceof Error ? error.message : error);
    reportPgWriteFailure('softDeleteEnquiryFromPostgres', error);
    return false;
  }
}

export async function deleteEnquiryFromPostgres(enquiryId: string, deletedBy = 'owner'): Promise<void> {
  await softDeleteEnquiryFromPostgres(enquiryId, deletedBy);
}

export async function listPaymentsFromPostgres(): Promise<
  Array<{
    paymentId: string;
    paymentType: string;
    saleId: string | null;
    purchaseId: string | null;
    customerUserId: string | null;
    partyName: string;
    paymentMode: string;
    amount: number;
    paymentDate: string;
    referenceNo: string;
    status: string;
    notes: string;
    createdBy: string;
  }>
> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db
      .select()
      .from(payments)
      .where(eq(payments.isDeleted, false))
      .orderBy(desc(payments.paymentDate))
      .limit(1000);
    return rows.map((r) => ({
      paymentId: r.paymentId,
      paymentType: r.paymentType,
      saleId: r.saleId ?? null,
      purchaseId: r.purchaseId ?? null,
      customerUserId: r.customerUserId ?? null,
      partyName: r.partyName || '',
      paymentMode: r.paymentMode,
      amount: Number(r.amount || 0),
      paymentDate: r.paymentDate,
      referenceNo: r.referenceNo || '',
      status: r.status,
      notes: r.notes || '',
      createdBy: r.createdBy || '',
    }));
  } catch {
    return [];
  }
}

export async function listGstRecordsFromPostgres(): Promise<
  Array<{
    gstRecordId: string;
    recordType: string;
    saleId: string | null;
    purchaseId: string | null;
    invoiceNumber: string;
    invoiceDate: string;
    partyName: string;
    gstNumber: string;
    taxableAmount: number;
    gstRate: number;
    cgstAmount: number;
    sgstAmount: number;
    igstAmount: number;
    totalGstAmount: number;
    totalInvoiceAmount: number;
    status: string;
  }>
> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db
      .select()
      .from(gstRecords)
      .where(eq(gstRecords.isDeleted, false))
      .orderBy(desc(gstRecords.invoiceDate))
      .limit(1000);
    return rows.map((r) => ({
      gstRecordId: r.gstRecordId,
      recordType: r.recordType,
      saleId: r.saleId ?? null,
      purchaseId: r.purchaseId ?? null,
      invoiceNumber: r.invoiceNumber,
      invoiceDate: r.invoiceDate,
      partyName: r.partyName || '',
      gstNumber: r.gstNumber || '',
      taxableAmount: Number(r.taxableAmount || 0),
      gstRate: Number(r.gstRate || 0),
      cgstAmount: Number(r.cgstAmount || 0),
      sgstAmount: Number(r.sgstAmount || 0),
      igstAmount: Number(r.igstAmount || 0),
      totalGstAmount: Number(r.totalGstAmount || 0),
      totalInvoiceAmount: Number(r.totalInvoiceAmount || 0),
      status: r.status,
    }));
  } catch {
    return [];
  }
}

export async function findLinkedHistoryForEntity(opts: {
  entityType: SoftDeleteEntityType;
  id: string;
  store?: Record<string, unknown>;
}): Promise<{ hasLinkedHistory: boolean; reasons: string[] }> {
  const { entityType, id, store } = opts;
  const reasons: string[] = [];

  if (hasPostgresEnv()) {
    try {
      if (entityType === 'PRODUCT') {
        const [siCnt, purCnt, bsrCnt, movCnt] = await Promise.all([
          db.select({ id: saleItems.saleItemId }).from(saleItems).where(eq(saleItems.productId, id)),
          db.select({ id: purchases.purchaseId }).from(purchases).where(eq(purchases.productId, id)),
          db.select({ id: batterySerials.serialRecordId }).from(batterySerials).where(eq(batterySerials.productId, id)),
          db.select({ id: stockMovements.movementId }).from(stockMovements).where(eq(stockMovements.productId, id)),
        ]);
        if (siCnt.length > 0) reasons.push(`${siCnt.length} sales invoice item(s)`);
        if (purCnt.length > 0) reasons.push(`${purCnt.length} purchase record(s)`);
        if (bsrCnt.length > 0) reasons.push(`${bsrCnt.length} battery serial record(s)`);
        if (movCnt.length > 0) reasons.push(`${movCnt.length} stock movement entry(ies)`);
      } else if (entityType === 'SALE') {
        const [siCnt, payCnt, gstCnt, bsrCnt, discCnt] = await Promise.all([
          db.select({ id: saleItems.saleItemId }).from(saleItems).where(eq(saleItems.saleId, id)),
          db.select({ id: payments.paymentId }).from(payments).where(eq(payments.saleId, id)),
          db.select({ id: gstRecords.gstRecordId }).from(gstRecords).where(eq(gstRecords.saleId, id)),
          db.select({ id: batterySerials.serialRecordId }).from(batterySerials).where(eq(batterySerials.saleId, id)),
          db.select({ id: mechanicInvoiceDiscounts.discountId }).from(mechanicInvoiceDiscounts).where(eq(mechanicInvoiceDiscounts.saleId, id)),
        ]);
        if (siCnt.length > 0) reasons.push(`${siCnt.length} sales line item(s)`);
        if (payCnt.length > 0) reasons.push(`${payCnt.length} payment record(s)`);
        if (gstCnt.length > 0) reasons.push(`${gstCnt.length} GST invoice record(s)`);
        if (bsrCnt.length > 0) reasons.push(`${bsrCnt.length} linked battery serial(s)`);
        if (discCnt.length > 0) reasons.push(`${discCnt.length} mechanic loyalty discount(s)`);
      } else if (entityType === 'PURCHASE') {
        const [piCnt, payCnt, gstCnt, bsrCnt] = await Promise.all([
          db.select({ id: purchaseItems.purchaseItemId }).from(purchaseItems).where(eq(purchaseItems.purchaseId, id)),
          db.select({ id: payments.paymentId }).from(payments).where(eq(payments.purchaseId, id)),
          db.select({ id: gstRecords.gstRecordId }).from(gstRecords).where(eq(gstRecords.purchaseId, id)),
          db.select({ id: batterySerials.serialRecordId }).from(batterySerials).where(eq(batterySerials.purchaseId, id)),
        ]);
        if (piCnt.length > 0) reasons.push(`${piCnt.length} purchase item record(s)`);
        if (payCnt.length > 0) reasons.push(`${payCnt.length} payment record(s)`);
        if (gstCnt.length > 0) reasons.push(`${gstCnt.length} input GST record(s)`);
        if (bsrCnt.length > 0) reasons.push(`${bsrCnt.length} battery serial record(s)`);
      } else if (entityType === 'USER') {
        const [salCnt, ordCnt, payCnt, ledCnt, setCnt, stCnt] = await Promise.all([
          db.select({ id: sales.saleId }).from(sales).where(or(eq(sales.buyerUserId, id), eq(sales.staffUserId, id))),
          db.select({ id: orders.orderId }).from(orders).where(or(eq(orders.buyerUserId, id), eq(orders.staffUserId, id))),
          db.select({ id: payments.paymentId }).from(payments).where(eq(payments.customerUserId, id)),
          db.select({ id: mechanicRewardLedger.ledgerId }).from(mechanicRewardLedger).where(eq(mechanicRewardLedger.mechanicUserId, id)),
          db.select({ id: mechanicRewardSettlements.settlementId }).from(mechanicRewardSettlements).where(eq(mechanicRewardSettlements.mechanicUserId, id)),
          db.select({ id: staffIncentiveApprovals.approvalId }).from(staffIncentiveApprovals).where(eq(staffIncentiveApprovals.staffUserId, id)),
        ]);
        if (salCnt.length > 0) reasons.push(`${salCnt.length} sales invoice(s)`);
        if (ordCnt.length > 0) reasons.push(`${ordCnt.length} customer/staff order(s)`);
        if (payCnt.length > 0) reasons.push(`${payCnt.length} payment record(s)`);
        if (ledCnt.length > 0 || setCnt.length > 0) reasons.push('mechanic loyalty ledger/settlement history');
        if (stCnt.length > 0) reasons.push(`${stCnt.length} staff incentive payout(s)`);
      }
      return { hasLinkedHistory: reasons.length > 0, reasons };
    } catch (err) {
      console.error('Linked history check in PostgreSQL error:', err instanceof Error ? err.message : err);
      return { hasLinkedHistory: true, reasons: ['Database integrity check required; permanent deletion blocked.'] };
    }
  }

  // Fallback check against in-memory/file store (used in SKIP_DB_SYNC test mode)
  if (store) {
    const asArr = (key: string): Array<Record<string, unknown>> =>
      Array.isArray(store[key]) ? (store[key] as Array<Record<string, unknown>>) : [];
    const recycleArr = asArr('RECYCLE_BIN');

    if (entityType === 'PRODUCT') {
      const siCount =
        asArr('SALE_ITEMS').filter((it) => it.Product_ID === id).length +
        recycleArr
          .filter((r) => r.entityType === 'SALE')
          .reduce((acc, r) => {
            const snap = (r.snapshot || {}) as Record<string, unknown>;
            const items = Array.isArray(snap.items) ? (snap.items as Array<Record<string, unknown>>) : [];
            return acc + items.filter((it) => it.Product_ID === id).length;
          }, 0);
      const purCount =
        asArr('PURCHASES').filter((p) => p.Product_ID === id).length +
        recycleArr.filter((r) => r.entityType === 'PURCHASE' && (r.snapshot as Record<string, unknown>)?.Product_ID === id).length;
      const bsrCount = asArr('BATTERY_SERIALS').filter((b) => b.Product_ID === id).length;
      if (siCount > 0) reasons.push(`${siCount} sales invoice item(s)`);
      if (purCount > 0) reasons.push(`${purCount} purchase record(s)`);
      if (bsrCount > 0) reasons.push(`${bsrCount} battery serial record(s)`);
    } else if (entityType === 'SALE') {
      const rec = recycleArr.find((r) => r.entityType === 'SALE' && r.id === id);
      const snap = (rec?.snapshot || asArr('SALES').find((s) => s.Sale_ID === id) || {}) as Record<string, unknown>;
      const status = String(snap.Status || 'FINALIZED').toUpperCase();
      const bsrCount = asArr('BATTERY_SERIALS').filter((b) => b.Sale_ID === id).length;
      const bsaCount = asArr('BATTERY_SERIAL_AUDIT').filter((a) => a.Reference_ID === id).length;
      if (status === 'FINALIZED' || snap.Gst_Enabled || Number(snap.Gst_Amount || 0) > 0) {
        reasons.push('finalized sales/GST financial history');
      }
      if (bsrCount > 0 || bsaCount > 0) {
        reasons.push('battery serial audit history');
      }
    } else if (entityType === 'PURCHASE') {
      const bsrCount = asArr('BATTERY_SERIALS').filter((b) => b.Purchase_ID === id).length;
      const bsaCount = asArr('BATTERY_SERIAL_AUDIT').filter((a) => a.Reference_ID === id).length;
      const movCount = asArr('STOCK_MOVEMENTS').filter((m) => m.Reference_ID === id).length;
      if (bsrCount > 0 || bsaCount > 0) reasons.push('battery serial purchase/audit history');
      if (movCount > 0) reasons.push(`${movCount} stock movement record(s)`);
    } else if (entityType === 'USER') {
      const salCount =
        asArr('SALES').filter((s) => s.Buyer_User_ID === id || s.Staff_User_ID === id).length +
        recycleArr.filter((r) => {
          if (r.entityType !== 'SALE') return false;
          const s = (r.snapshot || {}) as Record<string, unknown>;
          return s.Buyer_User_ID === id || s.Staff_User_ID === id;
        }).length;
      const ordCount = asArr('ORDERS').filter((o) => o.Buyer_User_ID === id || o.Staff_User_ID === id).length;
      const ledCount = asArr('MECHANIC_REWARD_LEDGER').filter((e) => e.mechanicUserId === id).length;
      if (salCount > 0) reasons.push(`${salCount} sales invoice(s)`);
      if (ordCount > 0) reasons.push(`${ordCount} order(s)`);
      if (ledCount > 0) reasons.push(`${ledCount} loyalty ledger entry(ies)`);
    }
  }

  return { hasLinkedHistory: reasons.length > 0, reasons };
}

export async function softDeleteEntityInPostgres(
  entityType: SoftDeleteEntityType,
  id: string,
  deletedBy: string,
  reason: string
): Promise<void> {
  if (!hasPostgresEnv() || !id) return;
  const nowIso = new Date().toISOString();
  try {
    switch (entityType) {
      case 'PRODUCT':
        await db
          .update(products)
          .set({ isDeleted: true, status: 'INACTIVE', deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(products.productId, id));
        break;
      case 'SALE':
        await db
          .update(sales)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(sales.saleId, id));
        await db
          .update(saleItems)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason })
          .where(eq(saleItems.saleId, id));
        await db
          .update(payments)
          .set({ status: 'REVERSED', isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(payments.saleId, id));
        await db
          .update(gstRecords)
          .set({ status: 'CANCELLED', isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(gstRecords.saleId, id));
        break;
      case 'PURCHASE':
        await db
          .update(purchases)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(purchases.purchaseId, id));
        await db
          .update(purchaseItems)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason })
          .where(eq(purchaseItems.purchaseId, id));
        await db
          .update(gstRecords)
          .set({ status: 'CANCELLED', isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(gstRecords.purchaseId, id));
        break;
      case 'EXPENSE':
        await softDeleteExpenseFromPostgres(id, deletedBy, reason);
        break;
      case 'ENQUIRY':
        await softDeleteEnquiryFromPostgres(id, deletedBy, reason);
        break;
      case 'LEAD':
        await db
          .update(visitorLeads)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason })
          .where(eq(visitorLeads.leadId, id));
        break;
      case 'ORDER':
        await db
          .update(orders)
          .set({ isDeleted: true, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(orders.orderId, id));
        break;
      case 'USER':
        await db
          .update(users)
          .set({ isDeleted: true, active: false, deletedAt: nowIso, deletedBy, deletionReason: reason, updatedAt: new Date() })
          .where(eq(users.userId, id));
        break;
    }
  } catch (error) {
    console.error(`Soft-delete ${entityType} (${id}) in PostgreSQL skipped:`, error instanceof Error ? error.message : error);
    reportPgWriteFailure(`softDeleteEntityInPostgres:${entityType}`, error);
  }
}

export async function restoreEntityInPostgres(
  entityType: SoftDeleteEntityType,
  id: string
): Promise<boolean> {
  if (!hasPostgresEnv() || !id) return false;
  try {
    switch (entityType) {
      case 'PRODUCT': {
        const res = await db
          .update(products)
          .set({ isDeleted: false, status: 'ACTIVE', deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(products.productId, id))
          .returning({ id: products.productId });
        return res.length > 0;
      }
      case 'SALE': {
        const res = await db
          .update(sales)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(sales.saleId, id))
          .returning({ id: sales.saleId, paymentMode: sales.paymentMode, creditStatus: sales.creditStatus });
        const restoredSale = res[0];
        const isUnsettledCredit =
          String(restoredSale?.paymentMode || '').toUpperCase() === 'CREDIT' &&
          restoredSale?.creditStatus !== 'PAID';
        const restoredPaymentStatus = isUnsettledCredit ? 'PENDING' : 'COMPLETED';
        await db
          .update(saleItems)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null })
          .where(eq(saleItems.saleId, id));
        await db
          .update(payments)
          .set({ status: restoredPaymentStatus, isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(payments.saleId, id));
        await db
          .update(gstRecords)
          .set({ status: 'ACTIVE', isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(gstRecords.saleId, id));
        return res.length > 0;
      }
      case 'PURCHASE': {
        const res = await db
          .update(purchases)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(purchases.purchaseId, id))
          .returning({ id: purchases.purchaseId });
        await db
          .update(purchaseItems)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null })
          .where(eq(purchaseItems.purchaseId, id));
        await db
          .update(gstRecords)
          .set({ status: 'ACTIVE', isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(gstRecords.purchaseId, id));
        return res.length > 0;
      }
      case 'EXPENSE': {
        const res = await db
          .update(expenses)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(expenses.expenseId, id))
          .returning({ id: expenses.expenseId });
        return res.length > 0;
      }
      case 'ENQUIRY': {
        const res = await db
          .update(customerEnquiries)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null })
          .where(eq(customerEnquiries.enquiryId, id))
          .returning({ id: customerEnquiries.enquiryId });
        return res.length > 0;
      }
      case 'LEAD': {
        const res = await db
          .update(visitorLeads)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null })
          .where(eq(visitorLeads.leadId, id))
          .returning({ id: visitorLeads.leadId });
        return res.length > 0;
      }
      case 'ORDER': {
        const res = await db
          .update(orders)
          .set({ isDeleted: false, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(orders.orderId, id))
          .returning({ id: orders.orderId });
        return res.length > 0;
      }
      case 'USER': {
        const res = await db
          .update(users)
          .set({ isDeleted: false, active: true, deletedAt: null, deletedBy: null, deletionReason: null, updatedAt: new Date() })
          .where(eq(users.userId, id))
          .returning({ id: users.userId });
        return res.length > 0;
      }
    }
  } catch (error) {
    console.error(`Restore ${entityType} (${id}) in PostgreSQL skipped:`, error instanceof Error ? error.message : error);
    reportPgWriteFailure(`restoreEntityInPostgres:${entityType}`, error);
    return false;
  }
}

export async function permanentDeleteEntityInPostgres(
  entityType: SoftDeleteEntityType,
  id: string
): Promise<{ ok: boolean; error?: string }> {
  if (!hasPostgresEnv() || !id) return { ok: true };
  const check = await findLinkedHistoryForEntity({ entityType, id });
  if (check.hasLinkedHistory) {
    return {
      ok: false,
      error: `Permanent deletion blocked: ${entityType} (${id}) is linked to ${check.reasons.join(', ')}. Keep it archived or deactivated to preserve accounting integrity.`,
    };
  }
  try {
    switch (entityType) {
      case 'PRODUCT':
        await db.delete(products).where(eq(products.productId, id));
        break;
      case 'SALE':
        await db.delete(sales).where(eq(sales.saleId, id));
        break;
      case 'PURCHASE':
        await db.delete(purchases).where(eq(purchases.purchaseId, id));
        break;
      case 'EXPENSE':
        await db.delete(expenses).where(eq(expenses.expenseId, id));
        break;
      case 'ENQUIRY':
        await db.delete(customerEnquiries).where(eq(customerEnquiries.enquiryId, id));
        break;
      case 'LEAD':
        await db.delete(leadConsentAudit).where(eq(leadConsentAudit.leadId, id));
        await db.delete(visitorLeads).where(eq(visitorLeads.leadId, id));
        break;
      case 'ORDER':
        await db.delete(orders).where(eq(orders.orderId, id));
        break;
      case 'USER':
        await db.delete(users).where(eq(users.userId, id));
        break;
    }
    return { ok: true };
  } catch (error) {
    const msg = error instanceof Error ? error.message : 'Database foreign key protection blocked permanent deletion.';
    return {
      ok: false,
      error: `Database foreign key constraint prevented permanent deletion: ${msg}`,
    };
  }
}

export async function listRecycleBinFromPostgres(): Promise<RecycleBinEntry[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const [delProds, delSales, delPurchases, delExpenses, delEnquiries, delLeads, delOrders, delUsers] =
      await Promise.all([
        db.select().from(products).where(eq(products.isDeleted, true)),
        db.select().from(sales).where(eq(sales.isDeleted, true)),
        db.select().from(purchases).where(eq(purchases.isDeleted, true)),
        db.select().from(expenses).where(eq(expenses.isDeleted, true)),
        db.select().from(customerEnquiries).where(eq(customerEnquiries.isDeleted, true)),
        db.select().from(visitorLeads).where(eq(visitorLeads.isDeleted, true)),
        db.select().from(orders).where(eq(orders.isDeleted, true)),
        db.select().from(users).where(eq(users.isDeleted, true)),
      ]);

    const rawEntries: RecycleBinEntry[] = [
      ...delProds.map((p) => ({
        entityType: 'PRODUCT' as const,
        id: p.productId,
        label: p.productName,
        sublabel: `SKU: ${p.sku} · ${p.category}`,
        deletedAt: p.deletedAt || '',
        deletedBy: p.deletedBy || 'owner',
        deletionReason: p.deletionReason || '',
        amount: Number(p.retailPrice || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Product_ID: p.productId, Product_Name: p.productName, SKU: p.sku, Category: p.category },
      })),
      ...delSales.map((s) => ({
        entityType: 'SALE' as const,
        id: s.saleId,
        label: `${s.invoiceNumber} · ${s.customerName || 'Customer'}`,
        sublabel: `${s.paymentMode} · ${s.status}`,
        deletedAt: s.deletedAt || '',
        deletedBy: s.deletedBy || 'owner',
        deletionReason: s.deletionReason || '',
        amount: Number(s.totalAmount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Sale_ID: s.saleId, Invoice_No: s.invoiceNumber, Buyer_Name: s.customerName, Total_Amount: Number(s.totalAmount || 0) },
      })),
      ...delPurchases.map((p) => ({
        entityType: 'PURCHASE' as const,
        id: p.purchaseId,
        label: `${p.invoiceNo || p.purchaseId} · ${p.productName}`,
        sublabel: `${p.supplier || 'Supplier'} · Qty ${p.quantity}`,
        deletedAt: p.deletedAt || '',
        deletedBy: p.deletedBy || 'owner',
        deletionReason: p.deletionReason || '',
        amount: Number(p.totalAmount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Purchase_ID: p.purchaseId, Invoice_No: p.invoiceNo, Product_Name: p.productName, Total_Amount: Number(p.totalAmount || 0) },
      })),
      ...delExpenses.map((e) => ({
        entityType: 'EXPENSE' as const,
        id: e.expenseId,
        label: `${e.category} · ${e.vendorName || e.expenseDate}`,
        sublabel: `${e.paymentMode} · ${e.expenseDate}`,
        deletedAt: e.deletedAt || '',
        deletedBy: e.deletedBy || 'owner',
        deletionReason: e.deletionReason || '',
        amount: Number(e.amount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { expenseId: e.expenseId, category: e.category, amount: Number(e.amount || 0), expenseDate: e.expenseDate },
      })),
      ...delEnquiries.map((q) => ({
        entityType: 'ENQUIRY' as const,
        id: q.enquiryId,
        label: `${q.customerName} (${q.mobile})`,
        sublabel: q.requirement,
        deletedAt: q.deletedAt || '',
        deletedBy: q.deletedBy || 'owner',
        deletionReason: q.deletionReason || '',
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Enquiry_ID: q.enquiryId, Customer_Name: q.customerName, Mobile: q.mobile, Requirement: q.requirement },
      })),
      ...delLeads.map((l) => ({
        entityType: 'LEAD' as const,
        id: l.leadId,
        label: `${l.name} (${l.email})`,
        sublabel: l.mobile || l.subscriptionStatus,
        deletedAt: l.deletedAt || '',
        deletedBy: l.deletedBy || 'owner',
        deletionReason: l.deletionReason || '',
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Lead_ID: l.leadId, Name: l.name, Email: l.email },
      })),
      ...delOrders.map((o) => ({
        entityType: 'ORDER' as const,
        id: o.orderId,
        label: `${o.orderNo || o.orderId} · ${o.customerName || ''}`,
        sublabel: `${o.status} · ${o.contactPhone || ''}`,
        deletedAt: o.deletedAt || '',
        deletedBy: o.deletedBy || 'owner',
        deletionReason: o.deletionReason || '',
        amount: Number(o.totalAmount || 0),
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { Order_ID: o.orderId, Order_No: o.orderNo, Buyer_Name: o.customerName },
      })),
      ...delUsers.map((u) => ({
        entityType: 'USER' as const,
        id: u.userId,
        label: `${u.fullName} (${u.username})`,
        sublabel: `${u.role} · ${u.phone || ''}`,
        deletedAt: u.deletedAt || '',
        deletedBy: u.deletedBy || 'owner',
        deletionReason: u.deletionReason || '',
        hasLinkedHistory: false,
        linkedSummary: [],
        snapshot: { User_ID: u.userId, Username: u.username, Full_Name: u.fullName, Role: u.role },
      })),
    ];

    for (const entry of rawEntries) {
      const check = await findLinkedHistoryForEntity({ entityType: entry.entityType, id: entry.id });
      entry.hasLinkedHistory = check.hasLinkedHistory;
      entry.linkedSummary = check.reasons;
    }

    return rawEntries.sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt)));
  } catch (error) {
    console.error('List recycle bin from PostgreSQL failed:', error instanceof Error ? error.message : error);
    return [];
  }
}

export async function hydrateStoreFromPostgres(currentStore: Record<string, any>): Promise<{
  hydrated: boolean;
  counts: Record<string, number>;
}> {
  if (!hasPostgresEnv()) {
    return { hydrated: false, counts: {} };
  }
  try {
    const [
      pgUsers,
      pgProducts,
      pgPurchases,
      pgSales,
      pgSaleItems,
      pgStockMovements,
      pgBatterySerials,
      pgBatteryAudit,
      pgOrders,
      pgExpenses,
      pgEnquiries,
      pgLeads,
      pgLeadAudits,
      pgSettingsRows,
      pgPricingSettings,
      pgCatMargins,
      pgBrandMargins,
      pgProdMargins,
      pgPriceBatches,
      pgPricingVersions,
      pgPriceHistory,
      pgLoyaltySettings,
      pgLoyaltySlabs,
      pgInvoiceDiscounts,
      pgRewardLedger,
      pgRewardSettlements,
      pgStaffIncentiveCfg,
      pgStaffIncentiveApprovals,
      pgSeqRows,
    ] = await Promise.all([
      db.select().from(users),
      db.select().from(products),
      db.select().from(purchases),
      db.select().from(sales),
      db.select().from(saleItems),
      db.select().from(stockMovements),
      db.select().from(batterySerials),
      db.select().from(batterySerialAudit),
      db.select().from(orders),
      db.select().from(expenses),
      db.select().from(customerEnquiries),
      db.select().from(visitorLeads),
      db.select().from(leadConsentAudit),
      db.select().from(settings),
      db.select().from(pricingSettings),
      db.select().from(pricingCategoryMargins),
      db.select().from(pricingBrandMargins),
      db.select().from(pricingProductMargins),
      db.select().from(priceUpdateBatches),
      db.select().from(pricingVersions),
      db.select().from(priceHistoryAudit).orderBy(desc(priceHistoryAudit.approvalDate)).limit(5000),
      db.select().from(mechanicLoyaltySettings),
      db.select().from(mechanicLoyaltySlabs),
      db.select().from(mechanicInvoiceDiscounts),
      db.select().from(mechanicRewardLedger),
      db.select().from(mechanicRewardSettlements),
      db.select().from(staffIncentiveSettings),
      db.select().from(staffIncentiveApprovals),
      db.select().from(idSequences),
    ]);

    const diskUsersById = new Map<string, Record<string, any>>();
    for (const u of (Array.isArray(currentStore.USERS) ? currentStore.USERS : []) as Array<Record<string, any>>) {
      if (u?.User_ID) diskUsersById.set(String(u.User_ID), u);
    }

    if (pgUsers.length > 0) {
      currentStore.USERS = pgUsers
        .filter((u) => !u.isDeleted)
        .map((u) => {
          const disk = diskUsersById.get(u.userId);
          return {
            User_ID: u.userId,
            Username: u.username,
            Full_Name: u.fullName,
            Phone: u.phone || '',
            Role: u.role,
            ...(u.customerCode ? { Customer_Code: u.customerCode } : {}),
            ...(u.staffCode ? { Staff_Code: u.staffCode } : {}),
            ...(u.vehicleModel ? { Vehicle_Model: u.vehicleModel } : {}),
            ...(u.email ? { Email: u.email } : {}),
            ...(u.address ? { Address: u.address } : {}),
            ...(u.joiningDate ? { Joining_Date: u.joiningDate } : {}),
            ...(u.designation ? { Designation: u.designation } : {}),
            ...(u.updatedBy ? { Updated_By: u.updatedBy } : {}),
            ...(u.lastLoginAt ? { Last_Login_At: u.lastLoginAt } : {}),
            ...(disk?.Phone_Verified !== undefined ? { Phone_Verified: disk.Phone_Verified } : {}),
            ...(disk?.Verification_Status ? { Verification_Status: disk.Verification_Status } : {}),
            ...(disk?.Password_Reset_Token_Hash ? { Password_Reset_Token_Hash: disk.Password_Reset_Token_Hash } : {}),
            ...(disk?.Password_Reset_Salt ? { Password_Reset_Salt: disk.Password_Reset_Salt } : {}),
            ...(disk?.Password_Reset_Expires ? { Password_Reset_Expires: disk.Password_Reset_Expires } : {}),
            ...(disk?.Password_Reset_Attempts !== undefined ? { Password_Reset_Attempts: disk.Password_Reset_Attempts } : {}),
            Password_Hash: u.passwordHash || disk?.Password_Hash || '',
            Salt: u.salt || disk?.Salt || '',
            Active: u.active !== false,
            Created_At: u.createdAt ? u.createdAt.toISOString() : disk?.Created_At || new Date().toISOString(),
            ...(u.updatedAt ? { Updated_At: u.updatedAt.toISOString() } : {}),
            ...(u.passwordChangedAt ? { Password_Changed_At: u.passwordChangedAt } : {}),
            Session_Version: Number(u.sessionVersion || disk?.Session_Version || 1),
          };
        });
    }

    if (pgProducts.length > 0) {
      currentStore.PRODUCTS = pgProducts
        .filter((p) => !p.isDeleted)
        .map((p) => ({
          Product_ID: p.productId,
          Product_Name: p.productName,
          SKU: p.sku,
          Category: p.category || 'General',
          ...(p.brand ? { Brand: p.brand } : {}),
          MRP: Number(p.mrp || 0),
          Retail_Price: Number(p.retailPrice || 0),
          Mechanic_Price: Number(p.mechanicPrice || 0),
          Purchase_Price: Number(p.purchasePrice || 0),
          Current_Stock: Math.max(0, Number(p.currentStock || 0)),
          Minimum_Stock: Math.max(0, Number(p.minimumStock || 0)),
          Status: p.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
          Image_URL: p.imageUrl || '',
          Pricing_Version: Number(p.pricingVersion || 1),
          ...(p.lastPriceUpdatedAt ? { Last_Price_Updated_At: p.lastPriceUpdatedAt.toISOString() } : {}),
        }));
    }

    if (pgPurchases.length > 0) {
      currentStore.PURCHASES = pgPurchases
        .filter((p) => !p.isDeleted)
        .map((p) => {
          const raw = (p.rawRecord && typeof p.rawRecord === 'object' ? p.rawRecord : {}) as Record<string, any>;
          return {
            ...raw,
            Purchase_ID: p.purchaseId,
            Date: p.date,
            Supplier_Name: p.supplier || raw.Supplier_Name || '',
            Invoice_No: p.invoiceNo || raw.Invoice_No || '',
            Product_ID: p.productId,
            Product_Name: p.productName,
            SKU: p.sku || '',
            ...(p.brand ? { Brand: p.brand } : {}),
            Quantity: Number(p.quantity || 0),
            Purchase_Price: Number(p.purchasePrice || 0),
            Taxable_Amount: Number(p.taxableAmount || 0),
            Gst_Rate: Number(p.gstRate || 0),
            Gst_Amount: Number(p.gstAmount || 0),
            Total_Amount: Number(p.totalAmount || 0),
            Notes: p.notes || '',
            Entered_By: p.createdBy || 'owner',
          };
        })
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    }

    if (pgSales.length > 0) {
      currentStore.SALES = pgSales
        .filter((s) => !s.isDeleted)
        .map((s) => {
          const raw = (s.rawRecord && typeof s.rawRecord === 'object' ? s.rawRecord : {}) as Record<string, any>;
          return {
            ...raw,
            Sale_ID: s.saleId,
            Date: s.date,
            Invoice_No: s.invoiceNumber,
            Status: s.status || 'FINALIZED',
            Buyer_Type: s.buyerType === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER',
            Buyer_Name: s.customerName || raw.Buyer_Name || 'Walk-in Customer',
            Buyer_User_ID: s.buyerUserId || raw.Buyer_User_ID || '',
            ...(s.customerPhone ? { Buyer_Phone: s.customerPhone } : {}),
            ...(s.customerCode ? { Customer_Code: s.customerCode } : {}),
            Payment_Mode: s.paymentMode || 'CASH',
            ...(s.creditStatus ? { Credit_Status: s.creditStatus } : {}),
            ...(s.creditPaidAt ? { Credit_Paid_At: s.creditPaidAt } : {}),
            ...(s.creditSettledMode ? { Credit_Settled_Mode: s.creditSettledMode } : {}),
            Gst_Enabled: s.isGstInvoice,
            Gst_Rate: Number(s.gstRate || 0),
            Taxable_Amount: Number(s.taxableAmount || s.subtotalAmount || 0),
            Gst_Amount: Number(s.gstAmount || 0),
            ...(Number(s.manualDiscountAmount || 0) > 0
              ? { Manual_Discount_Amount: Number(s.manualDiscountAmount) }
              : {}),
            Subtotal: Number(s.subtotalAmount || 0),
            Total_Amount: Number(s.totalAmount || 0),
            Points_Earned: Number(s.pointsEarned || 0),
            Entered_By: s.createdBy || 'owner',
            ...(s.staffUserId ? { Staff_User_ID: s.staffUserId } : {}),
            ...(s.staffCode ? { Staff_Code: s.staffCode } : {}),
            ...(s.staffName ? { Staff_Name: s.staffName } : {}),
            ...(s.idempotencyKey ? { Idempotency_Key: s.idempotencyKey } : {}),
          };
        })
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    }

    if (pgSaleItems.length > 0) {
      currentStore.SALE_ITEMS = pgSaleItems
        .filter((it) => !it.isDeleted)
        .map((it) => ({
          Item_ID: it.saleItemId,
          Sale_ID: it.saleId,
          Product_ID: it.productId,
          Product_Name: it.productName,
          SKU: it.sku || '',
          Quantity: Number(it.quantity || 0),
          Unit_Price: Number(it.unitPrice || 0),
          Line_Total: Number(it.lineTotal || 0),
          ...(Array.isArray(it.serialNumbers) && it.serialNumbers.length > 0
            ? { Serial_Numbers: it.serialNumbers }
            : {}),
          ...(it.warrantyMonths ? { Warranty_Months: Number(it.warrantyMonths) } : {}),
          ...(it.warrantyStartDate ? { Warranty_Start_Date: it.warrantyStartDate } : {}),
          ...(it.warrantyExpiryDate ? { Warranty_Expiry_Date: it.warrantyExpiryDate } : {}),
        }));
    }

    if (pgStockMovements.length > 0) {
      currentStore.STOCK_MOVEMENTS = pgStockMovements
        .filter((m) => !m.isDeleted)
        .map((m) => ({
          Movement_ID: m.movementId,
          Date: m.date,
          Product_ID: m.productId,
          Product_Name: m.productName,
          SKU: m.sku || '',
          Movement_Type: m.movementType,
          Reference_ID: m.referenceId || '',
          Qty_Change: Number(m.quantityChange || 0),
          Stock_Before: Number(m.stockBefore || 0),
          Stock_After: Number(m.stockAfter || 0),
          Notes: m.notes || '',
          Performed_By: m.createdBy || 'owner',
        }))
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    }

    if (pgBatterySerials.length > 0) {
      currentStore.BATTERY_SERIALS = pgBatterySerials
        .filter((b) => !b.isDeleted)
        .map((b) => {
          const raw = (b.rawRecord && typeof b.rawRecord === 'object' ? b.rawRecord : {}) as Record<string, any>;
          return {
            ...raw,
            Serial_ID: b.serialRecordId,
            Product_ID: b.productId,
            SKU: b.sku || '',
            Product_Name: b.productName,
            Brand: b.brand || '',
            Serial_Number: b.serialNumber,
            Purchase_ID: b.purchaseId || raw.Purchase_ID || '',
            Purchase_Invoice_Number: b.purchaseInvoiceNumber || raw.Purchase_Invoice_Number || '',
            Purchase_Date: b.purchaseDate || raw.Purchase_Date || '',
            Supplier: b.supplier || raw.Supplier || '',
            Purchase_Price: Number(b.purchasePrice ?? raw.Purchase_Price ?? 0),
            ...(b.saleId ? { Sale_ID: b.saleId } : {}),
            ...(b.invoiceNumber ? { Sale_Invoice_Number: b.invoiceNumber } : {}),
            ...(b.customerName ? { Customer_Name: b.customerName } : {}),
            ...(b.customerPhone ? { Customer_Mobile: b.customerPhone } : {}),
            ...(b.warrantyMonths ? { Warranty_Months: Number(b.warrantyMonths) } : {}),
            ...(b.warrantyStartDate ? { Warranty_Start_Date: b.warrantyStartDate } : {}),
            ...(b.warrantyEndDate ? { Warranty_Expiry_Date: b.warrantyEndDate } : {}),
            ...(b.notes ? { Notes: b.notes } : {}),
            Stock_Status: b.status || 'IN_STOCK',
            Created_At: b.createdAt || new Date().toISOString(),
            Updated_At: b.updatedAt ? b.updatedAt.toISOString() : new Date().toISOString(),
          };
        });
    }

    if (pgBatteryAudit.length > 0) {
      currentStore.BATTERY_SERIAL_AUDIT = pgBatteryAudit
        .map((a) => {
          const d = (a.details && typeof a.details === 'object' ? a.details : {}) as Record<string, any>;
          return {
            ...d,
            Audit_ID: a.auditId,
            Serial_ID: a.serialId || d.Serial_ID || '',
            Serial_Number: a.serialNumber,
            Product_ID: a.productId,
            SKU: a.sku || '',
            Action: a.action,
            Status_Before: a.statusBefore || '',
            Status_After: a.statusAfter || '',
            Reference_ID: a.referenceId || '',
            ...(a.invoiceNo ? { Invoice_No: a.invoiceNo } : {}),
            ...(a.partyName ? { Party_Name: a.partyName } : {}),
            ...(a.partyMobile ? { Party_Mobile: a.partyMobile } : {}),
            Performed_By: a.actor || 'owner',
            Created_At: a.timestamp,
          };
        })
        .sort((a, b) => String(b.Created_At).localeCompare(String(a.Created_At)));
    }

    if (pgOrders.length > 0) {
      currentStore.ORDERS = pgOrders
        .filter((o) => !o.isDeleted)
        .map((o) => ({
          Order_ID: o.orderId,
          Order_No: o.orderNo || o.orderId,
          Date: o.date,
          Buyer_Type: o.sourceRole === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER',
          Buyer_Name: o.customerName || '',
          Contact_Phone: o.contactPhone || '',
          Buyer_User_ID: o.buyerUserId || '',
          ...(o.customerCode ? { Customer_Code: o.customerCode } : {}),
          Request_Kind: 'ORDER',
          Notes: o.notes || '',
          Items: Array.isArray(o.items) ? o.items : [],
          Subtotal: Number(o.subtotalAmount || 0),
          Gst_Amount: Number(o.gstAmount || 0),
          Gst_Enabled: Boolean(o.gstEnabled),
          Total_Qty: Number(o.totalQuantity || 0),
          Total_Amount: Number(o.totalAmount || 0),
          Estimated_Points: 0,
          Status: o.status || 'NEW',
          ...(o.staffUserId ? { Staff_User_ID: o.staffUserId } : {}),
          ...(o.staffCode ? { Staff_Code: o.staffCode } : {}),
          ...(o.staffName ? { Staff_Name: o.staffName } : {}),
          ...(o.idempotencyKey ? { Idempotency_Key: o.idempotencyKey } : {}),
          ...(o.updatedAt ? { Updated_At: o.updatedAt.toISOString() } : {}),
        }))
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    }

    if (pgExpenses.length > 0) {
      currentStore.EXPENSES = pgExpenses
        .filter((e) => !e.isDeleted)
        .map((e) => ({
          expenseId: e.expenseId,
          idempotencyKey: e.idempotencyKey,
          expenseDate: e.expenseDate,
          category: e.category,
          paymentMode: e.paymentMode,
          amount: Number(e.amount || 0),
          vendorName: e.vendorName || '',
          referenceNo: e.referenceNo || '',
          notes: e.notes || '',
          status: e.status === 'VOIDED' ? 'VOIDED' : 'RECORDED',
          createdBy: e.createdBy || '',
          createdAt: e.createdAt ? e.createdAt.toISOString() : '',
        }))
        .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    }

    if (pgEnquiries.length > 0) {
      currentStore.CUSTOMER_ENQUIRIES = pgEnquiries
        .filter((q) => !q.isDeleted)
        .map((q) => ({
          Enquiry_ID: q.enquiryId,
          Customer_Name: q.customerName,
          Business_Name: q.businessName || '',
          Email: q.email || '',
          Mobile: q.mobile || '',
          Requirement: q.requirement || '',
          Message: q.message || '',
          Status: q.status || 'NEW',
          Date: q.date,
          ...(q.updatedAt ? { Updated_At: q.updatedAt } : {}),
          ...(q.idempotencyKey ? { Idempotency_Key: q.idempotencyKey } : {}),
        }))
        .sort((a, b) => String(b.Date).localeCompare(String(a.Date)));
    }

    if (pgLeads.length > 0) {
      currentStore.VISITOR_LEADS = pgLeads
        .filter((l) => !l.isDeleted)
        .map((l) => ({
          Lead_ID: l.leadId,
          Name: l.name,
          Email: l.email,
          Mobile: l.mobile || '',
          Marketing_Consent: Boolean(l.marketingConsent),
          Subscription_Status: l.subscriptionStatus || 'NO_CONSENT',
          Date_Registered: l.dateRegistered,
          ...(l.unsubscribeDate ? { Unsubscribe_Date: l.unsubscribeDate } : {}),
          ...(l.consentUpdatedAt ? { Consent_Updated_At: l.consentUpdatedAt } : {}),
          ...(l.unsubscribeTokenHash ? { Unsubscribe_Token_Hash: l.unsubscribeTokenHash } : {}),
          ...(l.unsubscribeTokenExpiresAt ? { Unsubscribe_Token_Expires_At: l.unsubscribeTokenExpiresAt } : {}),
        }));
    }

    if (pgLeadAudits.length > 0) {
      currentStore.LEAD_CONSENT_AUDIT = pgLeadAudits.map((a) => ({
        Audit_ID: a.auditId,
        Lead_ID: a.leadId,
        Email: a.email,
        Action: a.action,
        Previous_Consent: a.previousConsent,
        New_Consent: a.newConsent,
        Previous_Status: a.previousStatus,
        New_Status: a.newStatus,
        Actor: a.actor,
        Timestamp: a.timestamp,
        ...(a.note ? { Note: a.note } : {}),
      }));
    }

    // Hydrate settings values safely without losing newer JSON-only keys
    const settingsByKey = new Map(pgSettingsRows.map((r) => [r.key, r.value]));
    if (settingsByKey.has('businessName')) currentStore.SETTINGS.businessName = settingsByKey.get('businessName');
    if (settingsByKey.has('subtitle')) currentStore.SETTINGS.subtitle = settingsByKey.get('subtitle');
    if (settingsByKey.has('currency')) currentStore.SETTINGS.currency = settingsByKey.get('currency');
    if (settingsByKey.has('appsScriptUrl')) {
      const urlVal = settingsByKey.get('appsScriptUrl') || '';
      if (urlVal) currentStore.SETTINGS.appsScriptUrl = urlVal;
    }
    if (settingsByKey.has('customerPointsPer100')) {
      currentStore.SETTINGS.customerPointsPer100 = Number(settingsByKey.get('customerPointsPer100') || 1);
    }
    if (settingsByKey.has('mechanicPointsPer100')) {
      currentStore.SETTINGS.mechanicPointsPer100 = Number(settingsByKey.get('mechanicPointsPer100') || 2);
    }
    if (settingsByKey.has('pointValueInr')) {
      currentStore.SETTINGS.pointValueInr = Number(settingsByKey.get('pointValueInr') || 1);
    }

    // Hydrate pricing & loyalty config
    if (pgPricingSettings[0]) {
      const ps = pgPricingSettings[0];
      currentStore.PRICING_SETTINGS = {
        ...(currentStore.PRICING_SETTINGS || {}),
        defaultRetailMarginPct: Number(ps.defaultRetailMarginPct || 25),
        defaultMechanicMarginPct: Number(ps.defaultMechanicMarginPct || 15),
        minMarginFloorPct: Number(ps.minMarginFloorPct || 0),
        autoCalcEnabled: ps.autoCalcEnabled,
        ownerApprovalRequired: ps.ownerApprovalRequired,
        currencyPrecision: ps.currencyPrecision,
        roundOffMode: ps.roundOffMode || 'NONE',
        categoryMargins: pgCatMargins.map((c) => ({
          categoryKey: c.categoryKey,
          category: c.category,
          retailMarginPct: Number(c.retailMarginPct),
          mechanicMarginPct: Number(c.mechanicMarginPct),
          calculationMode: c.calculationMode,
          enabled: c.enabled,
        })),
        brandMargins: pgBrandMargins.map((b) => ({
          brandKey: b.brandKey,
          brand: b.brand,
          retailMarginPct: Number(b.retailMarginPct),
          mechanicMarginPct: Number(b.mechanicMarginPct),
        })),
        productMargins: pgProdMargins.map((pm) => ({
          productId: pm.productId,
          sku: pm.sku || '',
          productName: pm.productName || '',
          retailMarginPct: Number(pm.retailMarginPct),
          mechanicMarginPct: Number(pm.mechanicMarginPct),
        })),
      };
    }

    if (pgPriceBatches.length > 0) {
      currentStore.PRICE_UPDATE_BATCHES = pgPriceBatches.map((b) => ({
        batchId: b.batchId,
        pricingVersion: b.pricingVersion,
        updateType: b.updateType,
        status: b.status,
        sheetsSyncStatus: b.sheetsSyncStatus,
        performedBy: b.performedBy,
        createdAt: b.createdAt ? b.createdAt.toISOString() : '',
        totalSelected: b.totalSelected,
        updatedCount: b.updatedCount,
        failedCount: b.failedCount,
        skippedCount: b.skippedCount,
        validationErrorCount: b.validationErrorCount,
        failedProductIds: b.failedProductIds || [],
        lastSyncAttemptAt: b.lastSyncAttemptAt || undefined,
        driveBackupUrl: b.driveBackupUrl || undefined,
        localBackupFile: b.localBackupFile || undefined,
        backupRecords: Array.isArray(b.backupRecords) ? b.backupRecords : [],
        notes: b.notes || undefined,
        rolledBackAt: b.rolledBackAt || undefined,
        rolledBackBy: b.rolledBackBy || undefined,
      }));
    }

    if (pgPricingVersions.length > 0) {
      currentStore.PRICING_VERSIONS = pgPricingVersions.map((v) => ({
        version: v.version,
        batchId: v.batchId,
        publishedBy: v.publishedBy,
        publishedAt: v.publishedAt,
        updatedCount: v.updatedCount,
        sheetsSyncStatus: v.sheetsSyncStatus,
        failedCount: v.failedCount,
        notes: v.notes || undefined,
      }));
    }

    if (pgPriceHistory.length > 0) {
      currentStore.PRICE_HISTORY_AUDIT = pgPriceHistory.map((h) => ({
        historyId: h.historyId,
        batchId: h.batchId || '',
        productId: h.productId,
        productName: h.productName,
        sku: h.sku || '',
        brand: h.brand || '',
        previousPurchasePrice: Number(h.previousPurchasePrice || 0),
        purchasePriceUsed: Number(h.purchasePriceUsed || 0),
        mrp: Number(h.mrp || 0),
        previousRetailPrice: Number(h.previousRetailPrice || 0),
        newRetailPrice: Number(h.newRetailPrice || 0),
        previousMechanicPrice: Number(h.previousMechanicPrice || 0),
        newMechanicPrice: Number(h.newMechanicPrice || 0),
        retailMarginPct: Number(h.retailMarginPct || 0),
        mechanicMarginPct: Number(h.mechanicMarginPct || 0),
        marginSource: h.marginSource || 'GLOBAL',
        updateType: h.updateType,
        updatedBy: h.updatedBy,
        approvalDate: h.approvalDate,
        approvalStatus: h.approvalStatus,
        sheetsSyncStatus: h.sheetsSyncStatus,
        errorDetails: h.errorDetails || '',
      }));
    }

    if (pgLoyaltySettings[0]) {
      const ls = pgLoyaltySettings[0];
      currentStore.MECHANIC_LOYALTY_CONFIG = {
        enabled: ls.enabled,
        allowWalletWithInvoiceDiscount: ls.allowWalletWithInvoiceDiscount,
        requireMinMarginProtection: ls.requireMinMarginProtection,
        minMarginFloorPct: Number(ls.minMarginFloorPct || 2),
        defaultRewardExpiryDays: ls.defaultRewardExpiryDays,
        slabs: pgLoyaltySlabs
          .filter((s) => !s.isDeleted)
          .map((s) => ({
            slabId: s.slabId,
            label: s.label,
            minPurchase: Number(s.minPurchase),
            maxPurchase: s.maxPurchase !== null ? Number(s.maxPurchase) : null,
            invoiceDiscountPct: Number(s.invoiceDiscountPct),
            monthEndRewardPct: Number(s.monthEndRewardPct),
            effectiveDate: s.effectiveDate,
            rewardExpiryDays: s.rewardExpiryDays,
            enabled: s.enabled,
          })),
      };
    }

    if (pgInvoiceDiscounts.length > 0) {
      currentStore.MECHANIC_INVOICE_DISCOUNTS = pgInvoiceDiscounts.map((d) => ({
        discountId: d.discountId,
        saleId: d.saleId,
        invoiceNo: d.invoiceNo,
        mechanicUserId: d.mechanicUserId,
        monthKey: d.monthKey,
        grossAmount: Number(d.grossAmount),
        discountPct: Number(d.discountPct),
        discountAmount: Number(d.discountAmount),
        walletRedeemedAmount: Number(d.walletRedeemedAmount),
        netAmount: Number(d.netAmount),
        slabId: d.slabId || '',
        slabLabel: d.slabLabel || '',
        status: d.status,
        createdAt: d.createdAt,
      }));
    }

    if (pgRewardLedger.length > 0) {
      currentStore.MECHANIC_REWARD_LEDGER = pgRewardLedger.map((e) => ({
        ledgerId: e.ledgerId,
        idempotencyKey: e.idempotencyKey,
        mechanicUserId: e.mechanicUserId,
        monthKey: e.monthKey || '',
        entryType: e.entryType,
        direction: e.direction,
        amount: Number(e.amount),
        balanceBefore: Number(e.balanceBefore),
        balanceAfter: Number(e.balanceAfter),
        referenceId: e.referenceId || '',
        expiresAt: e.expiresAt || undefined,
        status: e.status,
        notes: e.notes || '',
        createdBy: e.createdBy || '',
        approvedBy: e.approvedBy || '',
        createdAt: e.createdAt,
      }));
    }

    if (pgRewardSettlements.length > 0) {
      currentStore.MECHANIC_REWARD_SETTLEMENTS = pgRewardSettlements
        .filter((s) => !s.isDeleted)
        .map((s) => ({
          settlementId: s.settlementId,
          idempotencyKey: s.idempotencyKey,
          monthKey: s.monthKey,
          mechanicUserId: s.mechanicUserId,
          settlementMethod: s.settlementMethod,
          amount: Number(s.amount),
          creditNoteNumber: s.creditNoteNumber || undefined,
          gstTaxTreatment: s.gstTaxTreatment || 'TRADE_DISCOUNT_ADJUSTMENT',
          status: s.status,
          approvedBy: s.approvedBy,
          approvedAt: s.approvedAt,
          notes: s.notes || '',
        }));
    }

    if (pgStaffIncentiveCfg[0]) {
      const sc = pgStaffIncentiveCfg[0];
      currentStore.STAFF_INCENTIVE_CONFIG = {
        enabled: sc.enabled,
        fixedPerInvoice: Number(sc.fixedPerInvoice || 0),
        salesPercent: Number(sc.salesPercent || 0),
        monthlySalesTarget: Number(sc.monthlySalesTarget || 0),
        targetAchievementBonus: Number(sc.targetAchievementBonus || 0),
      };
    }

    if (pgStaffIncentiveApprovals.length > 0) {
      currentStore.STAFF_INCENTIVE_PAYOUTS = pgStaffIncentiveApprovals
        .filter((a) => !a.isDeleted)
        .map((a) => ({
          approvalId: a.approvalId,
          monthKey: a.monthKey,
          staffUserId: a.staffUserId,
          staffCode: a.staffCode,
          staffName: a.staffName,
          invoiceCount: a.invoiceCount,
          totalSales: Number(a.totalSales || 0),
          fixedAmount: Number(a.fixedAmount || 0),
          percentAmount: Number(a.percentAmount || 0),
          targetBonusAmount: Number(a.targetBonusAmount || 0),
          totalIncentiveAmount: Number(a.totalIncentiveAmount || 0),
          status: a.status,
          approvedBy: a.approvedBy || '',
          approvedAt: a.approvedAt || undefined,
          notes: a.notes || '',
        }));
    }

    if (pgSeqRows.length > 0) {
      const seqMap: Record<string, number> = { ...(currentStore.SEQUENCES || {}) };
      for (const s of pgSeqRows) {
        seqMap[s.sequenceKey] = Math.max(Number(seqMap[s.sequenceKey] || 0), Number(s.currentValue || 0));
      }
      currentStore.SEQUENCES = seqMap;
    }

    return {
      hydrated: true,
      counts: {
        users: currentStore.USERS?.length || 0,
        products: currentStore.PRODUCTS?.length || 0,
        purchases: currentStore.PURCHASES?.length || 0,
        sales: currentStore.SALES?.length || 0,
        saleItems: currentStore.SALE_ITEMS?.length || 0,
        batterySerials: currentStore.BATTERY_SERIALS?.length || 0,
        orders: currentStore.ORDERS?.length || 0,
        expenses: currentStore.EXPENSES?.length || 0,
        enquiries: currentStore.CUSTOMER_ENQUIRIES?.length || 0,
      },
    };
  } catch (error) {
    console.error('Hydrate store from PostgreSQL failed:', error instanceof Error ? error.message : error);
    return { hydrated: false, counts: {} };
  }
}

export type SpecialOfferLeadStatusType = 'New' | 'Contacted' | 'Completed';

export interface SpecialOfferLeadHistoryItem {
  status: SpecialOfferLeadStatusType;
  note: string;
  changedBy: string;
  changedAt: string;
}

export interface SpecialOfferRowDto {
  offerId: string;
  productId: string;
  productName: string;
  sku: string;
  brand: string;
  category: string;
  imageUrl: string;
  displayOrder: number;
  active: boolean;
  published: boolean;
  publishedAt?: string;
  publishedBy?: string;
  updatedAt?: string;
}

export interface SpecialOfferLeadRowDto {
  leadId: string;
  offerId: string | null;
  productId: string;
  productName: string;
  customerMobile: string;
  enquiryAt: string;
  leadStatus: SpecialOfferLeadStatusType;
  source: string;
  statusNotes: string;
  statusHistory: SpecialOfferLeadHistoryItem[];
  updatedBy: string;
}

export class SpecialOfferDomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

function normalizeLeadStatus(raw: unknown): SpecialOfferLeadStatusType {
  const s = String(raw || '').trim().toLowerCase();
  if (s === 'contacted') return 'Contacted';
  if (s === 'completed') return 'Completed';
  return 'New';
}

function normalizeLeadHistory(raw: unknown): SpecialOfferLeadHistoryItem[] {
  if (!Array.isArray(raw)) return [];
  const out: SpecialOfferLeadHistoryItem[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    out.push({
      status: normalizeLeadStatus(obj['status']),
      note: String(obj['note'] || ''),
      changedBy: String(obj['changedBy'] || ''),
      changedAt: String(obj['changedAt'] || ''),
    });
  }
  return out;
}

export async function listActiveProductsForSpecialOffersFromPostgres(): Promise<
  Array<{
    Product_ID: string;
    Product_Name: string;
    SKU: string;
    Category: string;
    Brand: string;
    MRP: number;
    Retail_Price: number;
    Current_Stock: number;
    Status: 'ACTIVE';
    Image_URL: string;
  }>
> {
  if (!hasPostgresEnv()) return [];
  try {
    const rows = await db
      .select({
        productId: products.productId,
        productName: products.productName,
        sku: products.sku,
        category: products.category,
        brand: products.brand,
        mrp: products.mrp,
        retailPrice: products.retailPrice,
        currentStock: products.currentStock,
        status: products.status,
        imageUrl: products.imageUrl,
      })
      .from(products)
      .where(and(eq(products.isDeleted, false), eq(products.status, 'ACTIVE')))
      .orderBy(asc(products.productName));

    return rows.map((p) => ({
      Product_ID: String(p.productId || ''),
      Product_Name: String(p.productName || ''),
      SKU: String(p.sku || ''),
      Category: String(p.category || 'General') || 'General',
      Brand: String(p.brand || ''),
      MRP: Number(p.mrp || 0),
      Retail_Price: Number(p.retailPrice || 0),
      Current_Stock: Number(p.currentStock || 0),
      Status: 'ACTIVE' as const,
      Image_URL: String(p.imageUrl || ''),
    }));
  } catch (error) {
    reportPgWriteFailure('listActiveProductsForSpecialOffersFromPostgres', error);
    throw error;
  }
}

export async function listSpecialOffersFromPostgres(opts?: {
  publishedOnly?: boolean;
}): Promise<SpecialOfferRowDto[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const conditions = [
      eq(specialOffers.isDeleted, false),
      eq(products.isDeleted, false),
      eq(products.status, 'ACTIVE'),
    ];
    if (opts?.publishedOnly) {
      conditions.push(eq(specialOffers.active, true));
      conditions.push(eq(specialOffers.published, true));
    }
    const rows = await db
      .select({
        offerId: specialOffers.offerId,
        productId: specialOffers.productId,
        productName: products.productName,
        sku: products.sku,
        brand: products.brand,
        category: products.category,
        imageUrl: products.imageUrl,
        displayOrder: specialOffers.displayOrder,
        active: specialOffers.active,
        published: specialOffers.published,
        publishedAt: specialOffers.publishedAt,
        publishedBy: specialOffers.publishedBy,
        updatedAt: specialOffers.updatedAt,
      })
      .from(specialOffers)
      .innerJoin(products, eq(specialOffers.productId, products.productId))
      .where(and(...conditions))
      .orderBy(asc(specialOffers.displayOrder), asc(specialOffers.createdAt));

    return rows.map((r) => ({
      offerId: r.offerId,
      productId: r.productId,
      productName: r.productName,
      sku: r.sku || '',
      brand: r.brand || '',
      category: r.category || 'General',
      imageUrl: r.imageUrl || '',
      displayOrder: Number(r.displayOrder || 1),
      active: Boolean(r.active),
      published: Boolean(r.published),
      publishedAt: r.publishedAt || undefined,
      publishedBy: r.publishedBy || undefined,
      updatedAt: r.updatedAt ? r.updatedAt.toISOString() : undefined,
    }));
  } catch (error) {
    reportPgWriteFailure('listSpecialOffersFromPostgres', error);
    throw error;
  }
}

export async function saveSpecialOffersInPostgres(
  items: Array<{ productId: string; displayOrder: number; active: boolean }>,
  actor: string
): Promise<SpecialOfferRowDto[]> {
  if (!hasPostgresEnv()) return [];
  const nowIso = new Date().toISOString();
  const deduped: Array<{ productId: string; displayOrder: number; active: boolean }> = [];
  const seen = new Set<string>();
  for (const item of items) {
    const pid = String(item.productId || '').trim();
    if (!pid || seen.has(pid)) continue;
    seen.add(pid);
    deduped.push({
      productId: pid,
      displayOrder: Math.max(1, Math.floor(Number(item.displayOrder || deduped.length + 1))),
      active: item.active !== false,
    });
  }
  deduped.sort((a, b) => a.displayOrder - b.displayOrder);
  const reindexed = deduped.map((item, idx) => ({
    ...item,
    displayOrder: idx + 1,
  }));

  try {
    await db.transaction(async (tx) => {
      if (reindexed.length > 0) {
        const pids = reindexed.map((i) => i.productId);
        const validProds = await tx
          .select({ productId: products.productId, status: products.status, isDeleted: products.isDeleted })
          .from(products)
          .where(inArray(products.productId, pids));
        const validSet = new Set(
          validProds
            .filter((p) => !p.isDeleted && String(p.status || '').toUpperCase() === 'ACTIVE')
            .map((p) => p.productId)
        );
        for (const item of reindexed) {
          if (!validSet.has(item.productId)) {
            throw new SpecialOfferDomainError(
              400,
              `Product "${item.productId}" is inactive or not found in active ERP inventory.`
            );
          }
        }
      }

      const existingRows = await tx.select().from(specialOffers);
      const anyPublished = existingRows.some((r) => !r.isDeleted && r.published);
      const existingPublishedMeta = existingRows.find((r) => !r.isDeleted && r.published);
      const selectedIds = new Set(reindexed.map((i) => i.productId));

      for (const row of existingRows) {
        if (!row.isDeleted && !selectedIds.has(row.productId)) {
          await tx
            .update(specialOffers)
            .set({
              isDeleted: true,
              active: false,
              published: false,
              deletedAt: nowIso,
              deletedBy: actor,
              deletionReason: 'DESELECTED_FROM_SPECIAL_OFFERS',
              updatedBy: actor,
              updatedAt: new Date(),
            })
            .where(eq(specialOffers.offerId, row.offerId));
        }
      }

      for (const item of reindexed) {
        const generatedId = `OFF-${crypto.randomBytes(5).toString('hex').toUpperCase()}`;
        const existingRow = existingRows.find((r) => r.productId === item.productId);
        const nextPublished = existingRow && !existingRow.isDeleted ? existingRow.published : anyPublished;
        await tx
          .insert(specialOffers)
          .values({
            offerId: existingRow?.offerId || generatedId,
            productId: item.productId,
            displayOrder: item.displayOrder,
            active: item.active,
            published: nextPublished,
            publishedAt: nextPublished ? existingRow?.publishedAt || existingPublishedMeta?.publishedAt || nowIso : null,
            publishedBy: nextPublished ? existingRow?.publishedBy || existingPublishedMeta?.publishedBy || actor : '',
            updatedBy: actor,
            isDeleted: false,
            deletedAt: null,
            deletedBy: null,
            deletionReason: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: specialOffers.productId,
            set: {
              displayOrder: item.displayOrder,
              active: item.active,
              published: nextPublished,
              ...(nextPublished
                ? {
                    publishedAt: existingRow?.publishedAt || existingPublishedMeta?.publishedAt || nowIso,
                    publishedBy: existingRow?.publishedBy || existingPublishedMeta?.publishedBy || actor,
                  }
                : {}),
              updatedBy: actor,
              isDeleted: false,
              deletedAt: null,
              deletedBy: null,
              deletionReason: null,
              updatedAt: new Date(),
            },
          });
      }
    });

    return await listSpecialOffersFromPostgres();
  } catch (error) {
    if (error instanceof SpecialOfferDomainError) throw error;
    reportPgWriteFailure('saveSpecialOffersInPostgres', error);
    throw error;
  }
}

export async function toggleSpecialOfferActiveInPostgres(
  offerId: string,
  active: boolean,
  actor: string
): Promise<SpecialOfferRowDto[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const updated = await db
      .update(specialOffers)
      .set({
        active,
        updatedBy: actor,
        updatedAt: new Date(),
      })
      .where(and(eq(specialOffers.offerId, offerId), eq(specialOffers.isDeleted, false)))
      .returning({ offerId: specialOffers.offerId });

    if (updated.length === 0) {
      throw new SpecialOfferDomainError(404, 'Special offer not found.');
    }
    return await listSpecialOffersFromPostgres();
  } catch (error) {
    if (error instanceof SpecialOfferDomainError) throw error;
    reportPgWriteFailure('toggleSpecialOfferActiveInPostgres', error);
    throw error;
  }
}

export async function setSpecialOffersPublishStateInPostgres(
  published: boolean,
  actor: string
): Promise<{ offers: SpecialOfferRowDto[]; publishedCount: number; activeCount: number }> {
  if (!hasPostgresEnv()) return { offers: [], publishedCount: 0, activeCount: 0 };
  const nowIso = new Date().toISOString();
  try {
    await db.transaction(async (tx) => {
      const currentRows = await tx
        .select({
          offerId: specialOffers.offerId,
          active: specialOffers.active,
        })
        .from(specialOffers)
        .innerJoin(products, eq(specialOffers.productId, products.productId))
        .where(
          and(
            eq(specialOffers.isDeleted, false),
            eq(products.isDeleted, false),
            eq(products.status, 'ACTIVE')
          )
        );

      if (published) {
        const activeRows = currentRows.filter((r) => r.active);
        if (activeRows.length === 0) {
          throw new SpecialOfferDomainError(
            400,
            'Select and activate at least 1 ERP product before publishing Special Offers.'
          );
        }
      }

      await tx
        .update(specialOffers)
        .set({
          published,
          ...(published ? { publishedAt: nowIso, publishedBy: actor } : {}),
          updatedBy: actor,
          updatedAt: new Date(),
        })
        .where(eq(specialOffers.isDeleted, false));
    });

    const offers = await listSpecialOffersFromPostgres();
    const activeCount = offers.filter((o) => o.active).length;
    const publishedCount = offers.filter((o) => o.active && o.published).length;
    return { offers, publishedCount, activeCount };
  } catch (error) {
    if (error instanceof SpecialOfferDomainError) throw error;
    reportPgWriteFailure('setSpecialOffersPublishStateInPostgres', error);
    throw error;
  }
}

export async function createSpecialOfferLeadInPostgres(input: {
  offerId: string;
  customerMobile: string;
}): Promise<SpecialOfferLeadRowDto> {
  const nowIso = new Date().toISOString();
  try {
    return await db.transaction(async (tx) => {
      const matched = await tx
        .select({
          offerId: specialOffers.offerId,
          productId: products.productId,
          productName: products.productName,
        })
        .from(specialOffers)
        .innerJoin(products, eq(specialOffers.productId, products.productId))
        .where(
          and(
            eq(specialOffers.offerId, input.offerId),
            eq(specialOffers.isDeleted, false),
            eq(specialOffers.active, true),
            eq(specialOffers.published, true),
            eq(products.isDeleted, false),
            eq(products.status, 'ACTIVE')
          )
        )
        .limit(1);

      const offer = matched[0];
      if (!offer) {
        throw new SpecialOfferDomainError(
          404,
          'Selected special offer is no longer published or active.'
        );
      }

      const existingRecent = await tx
        .select({
          leadId: specialOfferLeads.leadId,
          enquiryAt: specialOfferLeads.enquiryAt,
        })
        .from(specialOfferLeads)
        .where(
          and(
            eq(specialOfferLeads.productId, offer.productId),
            eq(specialOfferLeads.customerMobile, input.customerMobile),
            eq(specialOfferLeads.isDeleted, false)
          )
        )
        .orderBy(desc(specialOfferLeads.enquiryAt))
        .limit(5);

      const nowMs = Date.now();
      const dup = existingRecent.find((r) => {
        const ts = Date.parse(String(r.enquiryAt || ''));
        return Number.isFinite(ts) && nowMs - ts < 5 * 60 * 1000;
      });
      if (dup) {
        throw new SpecialOfferDomainError(
          409,
          'Your callback request for this product was already submitted recently. KMS Auto Traders will contact you shortly.'
        );
      }

      const leadId = `SOL-${Date.now()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
      const history: SpecialOfferLeadHistoryItem[] = [
        {
          status: 'New',
          note: 'Customer requested a callback from Public Special Offers',
          changedBy: 'PUBLIC_CUSTOMER',
          changedAt: nowIso,
        },
      ];

      await tx.insert(specialOfferLeads).values({
        leadId,
        offerId: offer.offerId,
        productId: offer.productId,
        productName: offer.productName,
        customerMobile: input.customerMobile,
        enquiryAt: nowIso,
        leadStatus: 'New',
        source: 'Special Offers',
        statusNotes: 'Customer requested a callback from Public Special Offers',
        statusHistory: history,
        updatedBy: 'PUBLIC_CUSTOMER',
        isDeleted: false,
      });

      return {
        leadId,
        offerId: offer.offerId,
        productId: offer.productId,
        productName: offer.productName,
        customerMobile: input.customerMobile,
        enquiryAt: nowIso,
        leadStatus: 'New',
        source: 'Special Offers',
        statusNotes: 'Customer requested a callback from Public Special Offers',
        statusHistory: history,
        updatedBy: 'PUBLIC_CUSTOMER',
      };
    });
  } catch (error) {
    if (error instanceof SpecialOfferDomainError) throw error;
    reportPgWriteFailure('createSpecialOfferLeadInPostgres', error);
    throw error;
  }
}

export async function listSpecialOfferLeadsFromPostgres(filters?: {
  mobile?: string;
  productId?: string;
  status?: string;
}): Promise<SpecialOfferLeadRowDto[]> {
  if (!hasPostgresEnv()) return [];
  try {
    const conditions = [eq(specialOfferLeads.isDeleted, false)];
    if (filters?.productId && filters.productId !== 'ALL') {
      conditions.push(eq(specialOfferLeads.productId, filters.productId));
    }
    if (filters?.status && filters.status !== 'ALL') {
      conditions.push(eq(specialOfferLeads.leadStatus, normalizeLeadStatus(filters.status)));
    }
    const rows = await db
      .select()
      .from(specialOfferLeads)
      .where(and(...conditions))
      .orderBy(desc(specialOfferLeads.enquiryAt), desc(specialOfferLeads.createdAt))
      .limit(2000);

    const mobileNeedle = String(filters?.mobile || '').replace(/\D/g, '');
    const mapped = rows.map((r) => ({
      leadId: r.leadId,
      offerId: r.offerId || null,
      productId: r.productId,
      productName: r.productName,
      customerMobile: r.customerMobile,
      enquiryAt: r.enquiryAt,
      leadStatus: normalizeLeadStatus(r.leadStatus),
      source: r.source || 'Special Offers',
      statusNotes: r.statusNotes || '',
      statusHistory: normalizeLeadHistory(r.statusHistory),
      updatedBy: r.updatedBy || '',
    }));

    if (!mobileNeedle) return mapped;
    return mapped.filter((row) => row.customerMobile.includes(mobileNeedle));
  } catch (error) {
    reportPgWriteFailure('listSpecialOfferLeadsFromPostgres', error);
    throw error;
  }
}

export async function updateSpecialOfferLeadStatusInPostgres(input: {
  leadId: string;
  leadStatus: SpecialOfferLeadStatusType;
  statusNotes?: string;
  actor: string;
}): Promise<SpecialOfferLeadRowDto> {
  const nowIso = new Date().toISOString();
  const nextStatus = normalizeLeadStatus(input.leadStatus);
  try {
    return await db.transaction(async (tx) => {
      const found = await tx
        .select()
        .from(specialOfferLeads)
        .where(and(eq(specialOfferLeads.leadId, input.leadId), eq(specialOfferLeads.isDeleted, false)))
        .limit(1);
      const row = found[0];
      if (!row) {
        throw new SpecialOfferDomainError(404, 'Customer enquiry lead not found.');
      }
      const prevHistory = normalizeLeadHistory(row.statusHistory);
      const trimmedNote = String(input.statusNotes ?? '').trim();
      const historyEntry: SpecialOfferLeadHistoryItem = {
        status: nextStatus,
        note: trimmedNote || `Status updated to ${nextStatus}`,
        changedBy: input.actor,
        changedAt: nowIso,
      };
      const nextHistory = [...prevHistory, historyEntry];

      await tx
        .update(specialOfferLeads)
        .set({
          leadStatus: nextStatus,
          statusNotes: trimmedNote || row.statusNotes || '',
          statusHistory: nextHistory,
          updatedBy: input.actor,
          updatedAt: new Date(),
        })
        .where(eq(specialOfferLeads.leadId, input.leadId));

      return {
        leadId: row.leadId,
        offerId: row.offerId || null,
        productId: row.productId,
        productName: row.productName,
        customerMobile: row.customerMobile,
        enquiryAt: row.enquiryAt,
        leadStatus: nextStatus,
        source: row.source || 'Special Offers',
        statusNotes: trimmedNote || row.statusNotes || '',
        statusHistory: nextHistory,
        updatedBy: input.actor,
      };
    });
  } catch (error) {
    if (error instanceof SpecialOfferDomainError) throw error;
    reportPgWriteFailure('updateSpecialOfferLeadStatusInPostgres', error);
    throw error;
  }
}

