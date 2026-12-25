import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  products,
  settings,
  users,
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

function hasPostgresEnv(): boolean {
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


