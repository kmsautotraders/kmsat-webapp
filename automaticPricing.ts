export type MarginSource = 'PRODUCT' | 'CATEGORY' | 'BRAND' | 'GLOBAL';

export type PricingCalculationMode = 'PERCENTAGE_MARGIN' | 'FIXED_MARKUP';

export type PriceUpdateType =
  | 'Old Stock Bulk Price Update'
  | 'New Purchase Entry'
  | 'Manual Owner Price Adjustment'
  | 'Price Rollback';

export type PricingValidationCode =
  | 'MISSING_PURCHASE_PRICE'
  | 'MISSING_MRP'
  | 'PURCHASE_EXCEEDS_MRP'
  | 'RETAIL_EXCEEDS_MRP'
  | 'MECHANIC_EXCEEDS_MRP'
  | 'SELLING_BELOW_PURCHASE'
  | 'NO_PROFIT_FLOOR_ADJUSTED'
  | 'BELOW_MIN_MARGIN'
  | 'INVALID_PRODUCT_ID'
  | 'DUPLICATE_PRODUCT_ID'
  | 'DUPLICATE_SKU_WARNING';

export interface PricingValidationIssue {
  code: PricingValidationCode;
  severity: 'error' | 'warning';
  message: string;
}

export interface CategoryMarginRule {
  category: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  calculationMode?: PricingCalculationMode;
  enabled?: boolean;
  updatedAt: string;
  updatedBy?: string;
}

export interface BrandMarginRule {
  brand: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  updatedAt: string;
  updatedBy?: string;
}

export interface ProductMarginRule {
  productId: string;
  sku?: string;
  productName?: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  updatedAt: string;
  updatedBy?: string;
}

export type PriceRoundOffMode = 'NONE' | 'NEAREST_1' | 'NEAREST_5' | 'NEAREST_10';

export interface PricingSettingsConfig {
  defaultRetailMarginPct: number;
  defaultMechanicMarginPct: number;
  minMarginFloorPct?: number;
  autoCalcEnabled: boolean;
  ownerApprovalRequired: boolean; // Always forced true for bulk updates
  currencyPrecision: number;
  roundOffMode?: PriceRoundOffMode;
  categoryMargins: CategoryMarginRule[];
  brandMargins: BrandMarginRule[];
  productMargins: ProductMarginRule[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PricingProductInput {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category?: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number;
  Purchase_Price: number;
  Current_Stock: number;
  Minimum_Stock?: number;
  Status?: 'ACTIVE' | 'INACTIVE' | string;
  Image_URL?: string;
}

export interface EffectiveMarginResult {
  retailMarginPct: number;
  mechanicMarginPct: number;
  marginSource: MarginSource;
  matchedKey: string;
  calculationMode?: PricingCalculationMode;
}

export interface PriceCalculationResult {
  purchasePrice: number;
  retailPrice: number;
  mechanicPrice: number;
  roundOff: number;
  retailRoundOff: number;
  mechanicRoundOff: number;
  retailMarginPct: number;
  mechanicMarginPct: number;
  marginSource: MarginSource;
  matchedKey: string;
  mrp: number;
  issues: PricingValidationIssue[];
  isValidForSync: boolean;
}

export interface OldStockPreviewRow {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  brand: string;
  mrp: number;
  purchasePrice: number;
  oldRetailPrice: number;
  newRetailPrice: number;
  oldMechanicPrice: number;
  newMechanicPrice: number;
  roundOff: number;
  retailRoundOff?: number;
  mechanicRoundOff?: number;
  currentStock: number;
  minimumStock: number;
  status: 'ACTIVE' | 'INACTIVE';
  imageUrl: string;
  retailMarginPct: number;
  mechanicMarginPct: number;
  marginSource: MarginSource;
  matchedKey: string;
  hasChange: boolean;
  retailChanged: boolean;
  mechanicChanged: boolean;
  isEligible: boolean;
  manualOverride: boolean;
  duplicateSku: boolean;
  issues: PricingValidationIssue[];
  statusLabel:
    | 'ELIGIBLE'
    | 'NO_CHANGE'
    | 'PURCHASE_EXCEEDS_MRP'
    | 'RETAIL_EXCEEDS_MRP'
    | 'MECHANIC_EXCEEDS_MRP'
    | 'BELOW_MIN_MARGIN'
    | 'MISSING_PURCHASE_PRICE'
    | 'MISSING_MRP'
    | 'INVALID_PRODUCT_ID';
}

export interface OldStockPreviewSummary {
  totalScanned: number;
  eligibleCount: number;
  changedCount: number;
  noChangeCount: number;
  withStockCount: number;
  zeroStockCount: number;
  missingPurchaseCount: number;
  missingMrpCount: number;
  purchaseExceedsMrpCount: number;
  retailValidationFailedCount: number;
  mechanicValidationFailedCount: number;
  duplicateSkuCount: number;
  invalidProductIdCount: number;
}

export interface OldStockPreviewResult {
  rows: OldStockPreviewRow[];
  summary: OldStockPreviewSummary;
  duplicateSkuMap: Record<string, string[]>;
}

export interface PriceBatchItemToSync {
  productId: string;
  sku: string;
  productName: string;
  brand: string;
  purchasePriceUsed: number;
  mrp: number;
  previousRetailPrice: number;
  newRetailPrice: number;
  previousMechanicPrice: number;
  newMechanicPrice: number;
  retailMarginPct: number;
  mechanicMarginPct: number;
  marginSource: MarginSource;
  manualOverride?: boolean;
}

export interface PriceBatchVerifiedRow {
  productId: string;
  sku: string;
  productName: string;
  brand: string;
  previousRetailPrice: number;
  newRetailPrice: number;
  verifiedRetailPrice: number | null;
  previousMechanicPrice: number | null;
  newMechanicPrice: number;
  verifiedMechanicPrice: number | null;
  otherColumnsPreserved: boolean;
  status: 'UPDATED' | 'FAILED';
  message: string;
}

export const DEFAULT_PRICING_SETTINGS: PricingSettingsConfig = {
  defaultRetailMarginPct: 25,
  defaultMechanicMarginPct: 15,
  autoCalcEnabled: true,
  ownerApprovalRequired: true,
  currencyPrecision: 2,
  roundOffMode: 'NONE',
  categoryMargins: [],
  brandMargins: [],
  productMargins: [],
};

export function roundCurrency(value: number, precision = 2): number {
  const numPrec = Number(precision);
  const safePrec = Number.isFinite(numPrec) ? Math.max(0, Math.min(4, Math.floor(numPrec))) : 2;
  const factor = Math.pow(10, safePrec);
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function sanitizeRoundOffMode(raw: unknown): PriceRoundOffMode {
  const val = String(raw || '').trim().toUpperCase();
  if (val === 'NEAREST_1' || val === 'NEAREST_5' || val === 'NEAREST_10') return val;
  return 'NONE';
}

export function applyPriceRoundOff(
  exactPrice: number,
  mode: PriceRoundOffMode | undefined,
  precision = 2
): { finalPrice: number; roundOff: number } {
  const cleanExact = roundCurrency(exactPrice, precision);
  if (cleanExact <= 0) return { finalPrice: 0, roundOff: 0 };
  const safeMode = sanitizeRoundOffMode(mode);
  if (safeMode === 'NONE') {
    return { finalPrice: cleanExact, roundOff: 0 };
  }
  const step = safeMode === 'NEAREST_10' ? 10 : safeMode === 'NEAREST_5' ? 5 : 1;
  const rounded = roundCurrency(Math.round(cleanExact / step) * step, precision);
  return {
    finalPrice: rounded,
    roundOff: roundCurrency(rounded - cleanExact, 2),
  };
}

export function normalizeBrandKey(brand: string | undefined): string {
  return String(brand || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeCategoryKey(category?: string | null): string {
  return String(category || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function sanitizeMarginPct(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0 || num > 1000) return fallback;
  return roundCurrency(num, 2);
}

export function normalizePricingSettings(raw?: Partial<PricingSettingsConfig> | null): PricingSettingsConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const precisionRaw = Number(src.currencyPrecision);
  const currencyPrecision = Number.isFinite(precisionRaw)
    ? Math.max(0, Math.min(4, Math.floor(precisionRaw)))
    : 2;
  const roundOffMode = sanitizeRoundOffMode(src.roundOffMode);

  const categoryMap = new Map<string, CategoryMarginRule>();
  if (Array.isArray(src.categoryMargins)) {
    for (const cm of src.categoryMargins) {
      if (!cm || typeof cm !== 'object') continue;
      const displayCategory = String(cm.category || '').trim();
      const key = normalizeCategoryKey(displayCategory);
      if (!key) continue;
      const calcMode: PricingCalculationMode =
        cm.calculationMode === 'FIXED_MARKUP' ? 'FIXED_MARKUP' : 'PERCENTAGE_MARGIN';
      categoryMap.set(key, {
        category: displayCategory,
        retailMarginPct: sanitizeMarginPct(cm.retailMarginPct, 25),
        mechanicMarginPct: sanitizeMarginPct(cm.mechanicMarginPct, 15),
        calculationMode: calcMode,
        enabled: cm.enabled !== false,
        updatedAt: String(cm.updatedAt || new Date().toISOString()),
        ...(cm.updatedBy ? { updatedBy: String(cm.updatedBy) } : {}),
      });
    }
  }

  const brandMap = new Map<string, BrandMarginRule>();
  if (Array.isArray(src.brandMargins)) {
    for (const bm of src.brandMargins) {
      if (!bm || typeof bm !== 'object') continue;
      const displayBrand = String(bm.brand || '').trim();
      const key = normalizeBrandKey(displayBrand);
      if (!key) continue;
      brandMap.set(key, {
        brand: displayBrand,
        retailMarginPct: sanitizeMarginPct(bm.retailMarginPct, 25),
        mechanicMarginPct: sanitizeMarginPct(bm.mechanicMarginPct, 15),
        updatedAt: String(bm.updatedAt || new Date().toISOString()),
        ...(bm.updatedBy ? { updatedBy: String(bm.updatedBy) } : {}),
      });
    }
  }

  const productMap = new Map<string, ProductMarginRule>();
  if (Array.isArray(src.productMargins)) {
    for (const pm of src.productMargins) {
      if (!pm || typeof pm !== 'object') continue;
      const pid = String(pm.productId || '').trim();
      if (!pid) continue;
      productMap.set(pid, {
        productId: pid,
        ...(pm.sku ? { sku: String(pm.sku).trim() } : {}),
        ...(pm.productName ? { productName: String(pm.productName).trim() } : {}),
        retailMarginPct: sanitizeMarginPct(pm.retailMarginPct, 25),
        mechanicMarginPct: sanitizeMarginPct(pm.mechanicMarginPct, 15),
        updatedAt: String(pm.updatedAt || new Date().toISOString()),
        ...(pm.updatedBy ? { updatedBy: String(pm.updatedBy) } : {}),
      });
    }
  }

  return {
    defaultRetailMarginPct: sanitizeMarginPct(src.defaultRetailMarginPct, 25),
    defaultMechanicMarginPct: sanitizeMarginPct(src.defaultMechanicMarginPct, 15),
    ...(src.minMarginFloorPct !== undefined ? { minMarginFloorPct: sanitizeMarginPct(src.minMarginFloorPct, 0) } : {}),
    autoCalcEnabled: src.autoCalcEnabled !== false,
    ownerApprovalRequired: true, // Always enforced for bulk pricing safety
    currencyPrecision,
    roundOffMode,
    categoryMargins: Array.from(categoryMap.values()).sort((a, b) => a.category.localeCompare(b.category)),
    brandMargins: Array.from(brandMap.values()).sort((a, b) => a.brand.localeCompare(b.brand)),
    productMargins: Array.from(productMap.values()).sort((a, b) =>
      (a.productName || a.productId).localeCompare(b.productName || b.productId)
    ),
    ...(src.updatedAt ? { updatedAt: String(src.updatedAt) } : {}),
    ...(src.updatedBy ? { updatedBy: String(src.updatedBy) } : {}),
  };
}

export function resolveEffectiveMargins(
  product: Pick<PricingProductInput, 'Product_ID' | 'Brand'> & { Category?: string },
  settings: PricingSettingsConfig,
  overrideGlobalMargins?: { retailMarginPct?: number; mechanicMarginPct?: number } | null
): EffectiveMarginResult {
  const pid = String(product.Product_ID || '').trim();
  const categoryKey = normalizeCategoryKey(product.Category);
  const brandKey = normalizeBrandKey(product.Brand);

  // 1. Highest priority (1): Product-wise custom margin override
  if (pid && Array.isArray(settings.productMargins)) {
    const productRule = settings.productMargins.find((pm) => pm.productId.trim() === pid);
    if (productRule) {
      return {
        retailMarginPct: sanitizeMarginPct(productRule.retailMarginPct, settings.defaultRetailMarginPct),
        mechanicMarginPct: sanitizeMarginPct(productRule.mechanicMarginPct, settings.defaultMechanicMarginPct),
        marginSource: 'PRODUCT',
        matchedKey: pid,
        calculationMode: 'PERCENTAGE_MARGIN',
      };
    }
  }

  // 2. Second priority (2): Category-wise margin (if enabled)
  if (categoryKey && Array.isArray(settings.categoryMargins)) {
    const categoryRule = settings.categoryMargins.find(
      (cm) => normalizeCategoryKey(cm.category) === categoryKey
    );
    if (categoryRule && categoryRule.enabled !== false) {
      return {
        retailMarginPct: sanitizeMarginPct(categoryRule.retailMarginPct, settings.defaultRetailMarginPct),
        mechanicMarginPct: sanitizeMarginPct(categoryRule.mechanicMarginPct, settings.defaultMechanicMarginPct),
        marginSource: 'CATEGORY',
        matchedKey: categoryRule.category,
        calculationMode: categoryRule.calculationMode || 'PERCENTAGE_MARGIN',
      };
    }
  }

  // 3. Third priority (3): Brand-wise margin
  if (brandKey && Array.isArray(settings.brandMargins)) {
    const brandRule = settings.brandMargins.find((bm) => normalizeBrandKey(bm.brand) === brandKey);
    if (brandRule) {
      return {
        retailMarginPct: sanitizeMarginPct(brandRule.retailMarginPct, settings.defaultRetailMarginPct),
        mechanicMarginPct: sanitizeMarginPct(brandRule.mechanicMarginPct, settings.defaultMechanicMarginPct),
        marginSource: 'BRAND',
        matchedKey: brandRule.brand,
        calculationMode: 'PERCENTAGE_MARGIN',
      };
    }
  }

  // 4. Fallback (4): Global default margin (or temporary preview override)
  const useRetail =
    overrideGlobalMargins && Number.isFinite(Number(overrideGlobalMargins.retailMarginPct))
      ? sanitizeMarginPct(overrideGlobalMargins.retailMarginPct, settings.defaultRetailMarginPct)
      : settings.defaultRetailMarginPct;
  const useMech =
    overrideGlobalMargins && Number.isFinite(Number(overrideGlobalMargins.mechanicMarginPct))
      ? sanitizeMarginPct(overrideGlobalMargins.mechanicMarginPct, settings.defaultMechanicMarginPct)
      : settings.defaultMechanicMarginPct;

  return {
    retailMarginPct: useRetail,
    mechanicMarginPct: useMech,
    marginSource: 'GLOBAL',
    matchedKey: 'Global Default',
    calculationMode: 'PERCENTAGE_MARGIN',
  };
}

export function isSyntheticProductId(pid: string): boolean {
  const trimmed = String(pid || '').trim().toUpperCase();
  return (
    !trimmed ||
    trimmed.startsWith('PRD-ROW-') ||
    trimmed.startsWith('ROW-') ||
    /^PRD-ROW\b/i.test(trimmed)
  );
}

export const DEFAULT_MRP_RETAIL_DISCOUNT_PCT = 8;
export const DEFAULT_MRP_MECHANIC_DISCOUNT_PCT = 15;
export const NO_PROFIT_WARNING_MESSAGE =
  'Selling price adjusted to Purchase Price. No profit available.';

export interface MrpBasedPricingResult {
  mrp: number;
  purchasePrice: number;
  rawMechanicPrice: number;
  rawRetailPrice: number;
  mechanicPrice: number;
  retailPrice: number;
  mechanicDiscountPctFromMrp: number;
  retailDiscountPctFromMrp: number;
  mechanicProfit: number;
  mechanicProfitPct: number;
  retailProfit: number;
  retailProfitPct: number;
  mechanicFloorAdjusted: boolean;
  retailFloorAdjusted: boolean;
  mechanicAtCostFloor: boolean;
  retailAtCostFloor: boolean;
  flaggedForOwnerReview: boolean;
  isValidForSync: boolean;
  warnings: string[];
  issues: PricingValidationIssue[];
}

export function calculateMrpBasedPricing(opts: {
  mrp: number;
  purchasePrice: number;
  retailDiscountPct?: number;
  mechanicDiscountPct?: number;
  manualRetailPrice?: number | null;
  manualMechanicPrice?: number | null;
  precision?: number;
  roundOffMode?: PriceRoundOffMode;
}): MrpBasedPricingResult {
  const precision = Number.isFinite(Number(opts.precision))
    ? Math.max(0, Math.min(4, Math.floor(Number(opts.precision))))
    : 2;
  const roundOffMode = sanitizeRoundOffMode(opts.roundOffMode);
  const mrp = roundCurrency(Number(opts.mrp || 0), precision);
  // CRITICAL: Purchase Price is NEVER recalculated, discounted, or lowered by MRP pricing rules.
  const purchasePrice = roundCurrency(Number(opts.purchasePrice || 0), precision);
  const retailDiscPct = Number.isFinite(Number(opts.retailDiscountPct))
    ? Math.max(0, Math.min(99.99, Number(opts.retailDiscountPct)))
    : DEFAULT_MRP_RETAIL_DISCOUNT_PCT;
  const mechanicDiscPct = Number.isFinite(Number(opts.mechanicDiscountPct))
    ? Math.max(0, Math.min(99.99, Number(opts.mechanicDiscountPct)))
    : DEFAULT_MRP_MECHANIC_DISCOUNT_PCT;

  const issues: PricingValidationIssue[] = [];
  const warnings: string[] = [];

  if (!Number.isFinite(purchasePrice) || purchasePrice <= 0) {
    issues.push({
      code: 'MISSING_PURCHASE_PRICE',
      severity: 'error',
      message: 'Purchase Price must be greater than ₹0.00.',
    });
  }
  if (!Number.isFinite(mrp) || mrp <= 0) {
    issues.push({
      code: 'MISSING_MRP',
      severity: 'error',
      message: 'MRP must be greater than ₹0.00.',
    });
  }

  // Flag MRP < Purchase Price for Owner review and block automatic selling price calculation
  if (purchasePrice > 0 && mrp > 0 && mrp < purchasePrice - 0.0001) {
    issues.push({
      code: 'PURCHASE_EXCEEDS_MRP',
      severity: 'error',
      message:
        'MRP is below Purchase Price. Purchase Price preserved unchanged and flagged for Owner review; automatic selling price calculation blocked.',
    });
    return {
      mrp,
      purchasePrice,
      rawMechanicPrice: 0,
      rawRetailPrice: 0,
      mechanicPrice: 0,
      retailPrice: 0,
      mechanicDiscountPctFromMrp: 0,
      retailDiscountPctFromMrp: 0,
      mechanicProfit: 0,
      mechanicProfitPct: 0,
      retailProfit: 0,
      retailProfitPct: 0,
      mechanicFloorAdjusted: false,
      retailFloorAdjusted: false,
      mechanicAtCostFloor: false,
      retailAtCostFloor: false,
      flaggedForOwnerReview: true,
      isValidForSync: false,
      warnings,
      issues,
    };
  }

  if (purchasePrice <= 0 || mrp <= 0) {
    return {
      mrp,
      purchasePrice,
      rawMechanicPrice: 0,
      rawRetailPrice: 0,
      mechanicPrice: 0,
      retailPrice: 0,
      mechanicDiscountPctFromMrp: 0,
      retailDiscountPctFromMrp: 0,
      mechanicProfit: 0,
      mechanicProfitPct: 0,
      retailProfit: 0,
      retailProfitPct: 0,
      mechanicFloorAdjusted: false,
      retailFloorAdjusted: false,
      mechanicAtCostFloor: false,
      retailAtCostFloor: false,
      flaggedForOwnerReview: true,
      isValidForSync: false,
      warnings,
      issues,
    };
  }

  // Formulas: Mechanic = MRP * 0.85, Retail = MRP * 0.92 (exact 2 decimals when roundOffMode = NONE)
  const calcMechBase = applyPriceRoundOff(
    roundCurrency(mrp * (1 - mechanicDiscPct / 100), precision),
    roundOffMode,
    precision
  ).finalPrice;
  const calcRetailBase = applyPriceRoundOff(
    roundCurrency(mrp * (1 - retailDiscPct / 100), precision),
    roundOffMode,
    precision
  ).finalPrice;

  const hasManualMech =
    opts.manualMechanicPrice !== undefined &&
    opts.manualMechanicPrice !== null &&
    Number.isFinite(Number(opts.manualMechanicPrice));
  const hasManualRetail =
    opts.manualRetailPrice !== undefined &&
    opts.manualRetailPrice !== null &&
    Number.isFinite(Number(opts.manualRetailPrice));

  let mechanicFloorAdjusted = false;
  let retailFloorAdjusted = false;

  const mechanicPrice = hasManualMech
    ? roundCurrency(Number(opts.manualMechanicPrice), precision)
    : (() => {
        if (calcMechBase < purchasePrice - 0.0001) {
          mechanicFloorAdjusted = true;
          return purchasePrice;
        }
        return calcMechBase;
      })();

  const retailPrice = hasManualRetail
    ? roundCurrency(Number(opts.manualRetailPrice), precision)
    : (() => {
        if (calcRetailBase < purchasePrice - 0.0001) {
          retailFloorAdjusted = true;
          return purchasePrice;
        }
        return calcRetailBase;
      })();

  if (mechanicFloorAdjusted || retailFloorAdjusted) {
    warnings.push(NO_PROFIT_WARNING_MESSAGE);
    issues.push({
      code: 'NO_PROFIT_FLOOR_ADJUSTED',
      severity: 'warning',
      message: NO_PROFIT_WARNING_MESSAGE,
    });
  }

  if (retailPrice > mrp + 0.0001) {
    issues.push({
      code: 'RETAIL_EXCEEDS_MRP',
      severity: 'error',
      message: 'Retail Price exceeds MRP.',
    });
  }
  if (mechanicPrice > mrp + 0.0001) {
    issues.push({
      code: 'MECHANIC_EXCEEDS_MRP',
      severity: 'error',
      message: 'Mechanic Price exceeds MRP.',
    });
  }
  if (retailPrice < purchasePrice - 0.0001) {
    issues.push({
      code: 'SELLING_BELOW_PURCHASE',
      severity: 'error',
      message: 'Retail Price must never be below Purchase Price.',
    });
  }
  if (mechanicPrice < purchasePrice - 0.0001) {
    issues.push({
      code: 'SELLING_BELOW_PURCHASE',
      severity: 'error',
      message: 'Mechanic Price must never be below Purchase Price.',
    });
  }

  const mechanicProfit = roundCurrency(mechanicPrice - purchasePrice, precision);
  const retailProfit = roundCurrency(retailPrice - purchasePrice, precision);
  const mechanicProfitPct = roundCurrency((mechanicProfit / purchasePrice) * 100, 2);
  const retailProfitPct = roundCurrency((retailProfit / purchasePrice) * 100, 2);
  const mechanicDiscountPctFromMrp = roundCurrency(((mrp - mechanicPrice) / mrp) * 100, 2);
  const retailDiscountPctFromMrp = roundCurrency(((mrp - retailPrice) / mrp) * 100, 2);

  const hasError = issues.some((i) => i.severity === 'error');
  return {
    mrp,
    purchasePrice,
    rawMechanicPrice: calcMechBase,
    rawRetailPrice: calcRetailBase,
    mechanicPrice,
    retailPrice,
    mechanicDiscountPctFromMrp,
    retailDiscountPctFromMrp,
    mechanicProfit,
    mechanicProfitPct,
    retailProfit,
    retailProfitPct,
    mechanicFloorAdjusted,
    retailFloorAdjusted,
    mechanicAtCostFloor: Math.abs(mechanicPrice - purchasePrice) < 0.005,
    retailAtCostFloor: Math.abs(retailPrice - purchasePrice) < 0.005,
    flaggedForOwnerReview: hasError,
    isValidForSync: !hasError,
    warnings,
    issues,
  };
}

export function validateProductPricing(input: {
  productId?: string;
  mrp: number;
  purchasePrice: number;
  retailPrice: number;
  mechanicPrice: number;
  minMarginFloorPct?: number;
  enforceMinimumPurchaseFloor?: boolean;
  duplicateProductId?: boolean;
  duplicateSku?: boolean;
}): PricingValidationIssue[] {
  const issues: PricingValidationIssue[] = [];
  const pid = String(input.productId || '').trim();
  const mrp = Number(input.mrp);
  const purchase = Number(input.purchasePrice);
  const retail = Number(input.retailPrice);
  const mechanic = Number(input.mechanicPrice);

  if (input.productId !== undefined && (!pid || isSyntheticProductId(pid))) {
    issues.push({
      code: 'INVALID_PRODUCT_ID',
      severity: 'error',
      message: !pid
        ? 'Product_ID is missing.'
        : `Synthetic Product_ID "${pid}" is blocked from pricing updates.`,
    });
  }
  if (input.duplicateProductId) {
    issues.push({
      code: 'DUPLICATE_PRODUCT_ID',
      severity: 'error',
      message: 'Duplicate Product_ID found in Google Sheets.',
    });
  }
  if (input.duplicateSku) {
    issues.push({
      code: 'DUPLICATE_SKU_WARNING',
      severity: 'warning',
      message: 'Duplicate SKU detected — matched strictly by Product_ID.',
    });
  }

  if (!Number.isFinite(purchase) || purchase <= 0) {
    issues.push({
      code: 'MISSING_PURCHASE_PRICE',
      severity: 'error',
      message: 'Purchase Price missing.',
    });
  }
  if (!Number.isFinite(mrp) || mrp <= 0) {
    issues.push({
      code: 'MISSING_MRP',
      severity: 'error',
      message: 'MRP missing.',
    });
  }

  // Strict MRP protection: never clamp or silently adjust
  if (Number.isFinite(purchase) && purchase > 0 && Number.isFinite(mrp) && mrp > 0) {
    if (purchase > mrp + 0.0001) {
      issues.push({
        code: 'PURCHASE_EXCEEDS_MRP',
        severity: 'error',
        message: 'Purchase Price exceeds MRP.',
      });
    }
  }
  if (Number.isFinite(retail) && retail > 0 && Number.isFinite(mrp) && mrp > 0) {
    if (retail > mrp + 0.0001) {
      issues.push({
        code: 'RETAIL_EXCEEDS_MRP',
        severity: 'error',
        message: 'Retail Price exceeds MRP.',
      });
    }
  }
  if (Number.isFinite(mechanic) && mechanic > 0 && Number.isFinite(mrp) && mrp > 0) {
    if (mechanic > mrp + 0.0001) {
      issues.push({
        code: 'MECHANIC_EXCEEDS_MRP',
        severity: 'error',
        message: 'Mechanic Price exceeds MRP.',
      });
    }
  }

  const floorPct = Number(input.minMarginFloorPct || 0);
  if (Number.isFinite(purchase) && purchase > 0 && Number.isFinite(floorPct) && floorPct > 0) {
    const minAllowed = roundCurrency(purchase * (1 + floorPct / 100), 2);
    if ((Number.isFinite(retail) && retail > 0 && retail < minAllowed - 0.005) ||
        (Number.isFinite(mechanic) && mechanic > 0 && mechanic < minAllowed - 0.005)) {
      issues.push({
        code: 'BELOW_MIN_MARGIN',
        severity: 'error',
        message: `Calculated price violates minimum ${floorPct}% margin floor (min ₹${minAllowed.toFixed(2)}).`,
      });
    }
  }

  if (input.enforceMinimumPurchaseFloor && Number.isFinite(purchase) && purchase > 0 && Number.isFinite(mrp) && mrp >= purchase - 0.0001) {
    if (Number.isFinite(retail) && retail > 0 && retail < purchase - 0.005) {
      issues.push({
        code: 'SELLING_BELOW_PURCHASE',
        severity: 'error',
        message: 'Retail Price cannot be below Purchase Price.',
      });
    }
    if (Number.isFinite(mechanic) && mechanic > 0 && mechanic < purchase - 0.005) {
      issues.push({
        code: 'SELLING_BELOW_PURCHASE',
        severity: 'error',
        message: 'Mechanic Price cannot be below Purchase Price.',
      });
    }
  }

  return issues;
}

export function calculateProductPricing(opts: {
  product: Pick<PricingProductInput, 'Product_ID' | 'Brand' | 'MRP' | 'Purchase_Price'> & { Category?: string };
  purchasePriceOverride?: number;
  settings: PricingSettingsConfig;
  manualRetailPrice?: number | null;
  manualMechanicPrice?: number | null;
  overrideGlobalMargins?: { retailMarginPct?: number; mechanicMarginPct?: number } | null;
}): PriceCalculationResult {
  const precision = opts.settings.currencyPrecision ?? 2;
  const roundOffMode = sanitizeRoundOffMode(opts.settings.roundOffMode);
  const effectiveMargins = resolveEffectiveMargins(opts.product, opts.settings, opts.overrideGlobalMargins);
  const purchasePrice = roundCurrency(
    opts.purchasePriceOverride !== undefined && Number.isFinite(Number(opts.purchasePriceOverride))
      ? Number(opts.purchasePriceOverride)
      : Number(opts.product.Purchase_Price || 0),
    precision
  );
  const mrp = roundCurrency(Number(opts.product.MRP || 0), precision);

  const calcRetailRaw =
    purchasePrice > 0
      ? effectiveMargins.calculationMode === 'FIXED_MARKUP'
        ? roundCurrency(purchasePrice + effectiveMargins.retailMarginPct, precision)
        : roundCurrency(purchasePrice + (purchasePrice * effectiveMargins.retailMarginPct) / 100, precision)
      : 0;
  const calcMechanicRaw =
    purchasePrice > 0
      ? effectiveMargins.calculationMode === 'FIXED_MARKUP'
        ? roundCurrency(purchasePrice + effectiveMargins.mechanicMarginPct, precision)
        : roundCurrency(purchasePrice + (purchasePrice * effectiveMargins.mechanicMarginPct) / 100, precision)
      : 0;

  const retailApplied = applyPriceRoundOff(calcRetailRaw, roundOffMode, precision);
  const mechanicApplied = applyPriceRoundOff(calcMechanicRaw, roundOffMode, precision);

  const hasManualRetail =
    opts.manualRetailPrice !== undefined && opts.manualRetailPrice !== null && Number.isFinite(Number(opts.manualRetailPrice));
  const hasManualMech =
    opts.manualMechanicPrice !== undefined && opts.manualMechanicPrice !== null && Number.isFinite(Number(opts.manualMechanicPrice));

  const retailPrice = hasManualRetail ? roundCurrency(Number(opts.manualRetailPrice), precision) : retailApplied.finalPrice;
  const mechanicPrice = hasManualMech ? roundCurrency(Number(opts.manualMechanicPrice), precision) : mechanicApplied.finalPrice;
  const retailRoundOff = hasManualRetail ? 0 : retailApplied.roundOff;
  const mechanicRoundOff = hasManualMech ? 0 : mechanicApplied.roundOff;
  const roundOff = retailRoundOff;

  const issues = validateProductPricing({
    mrp,
    purchasePrice,
    retailPrice,
    mechanicPrice,
    minMarginFloorPct: opts.settings.minMarginFloorPct,
  });

  const hasError = issues.some((i) => i.severity === 'error');
  const isValidForSync = !hasError && purchasePrice > 0 && mrp > 0 && retailPrice > 0 && mechanicPrice > 0;

  return {
    purchasePrice,
    retailPrice,
    mechanicPrice,
    roundOff,
    retailRoundOff,
    mechanicRoundOff,
    retailMarginPct: effectiveMargins.retailMarginPct,
    mechanicMarginPct: effectiveMargins.mechanicMarginPct,
    marginSource: effectiveMargins.marginSource,
    matchedKey: effectiveMargins.matchedKey,
    mrp,
    issues,
    isValidForSync,
  };
}

function determineRowStatusLabel(
  issues: PricingValidationIssue[],
  hasChange: boolean
): OldStockPreviewRow['statusLabel'] {
  const codes = new Set(issues.filter((i) => i.severity === 'error').map((i) => i.code));
  if (codes.has('INVALID_PRODUCT_ID') || codes.has('DUPLICATE_PRODUCT_ID')) return 'INVALID_PRODUCT_ID';
  if (codes.has('MISSING_PURCHASE_PRICE')) return 'MISSING_PURCHASE_PRICE';
  if (codes.has('MISSING_MRP')) return 'MISSING_MRP';
  if (codes.has('PURCHASE_EXCEEDS_MRP')) return 'PURCHASE_EXCEEDS_MRP';
  if (codes.has('RETAIL_EXCEEDS_MRP')) return 'RETAIL_EXCEEDS_MRP';
  if (codes.has('MECHANIC_EXCEEDS_MRP')) return 'MECHANIC_EXCEEDS_MRP';
  if (codes.has('BELOW_MIN_MARGIN')) return 'BELOW_MIN_MARGIN';
  return hasChange ? 'ELIGIBLE' : 'NO_CHANGE';
}

export function buildOldStockPreview(
  products: PricingProductInput[],
  settings: PricingSettingsConfig,
  opts?: {
    overrideGlobalMargins?: { retailMarginPct?: number; mechanicMarginPct?: number } | null;
    manualOverridesByPid?: Record<string, { retailPrice?: number; mechanicPrice?: number }>;
  }
): OldStockPreviewResult {
  const precision = settings.currencyPrecision ?? 2;
  const activeProducts = products.filter(
    (p) => String(p.Status || 'ACTIVE').trim().toUpperCase() !== 'INACTIVE'
  );

  // Detect duplicate Product_IDs and duplicate SKUs (strictly across Active products)
  const pidCounts = new Map<string, number>();
  const skuToPids = new Map<string, string[]>();
  for (const p of activeProducts) {
    const pid = String(p.Product_ID || '').trim();
    const sku = String(p.SKU || '').trim().toUpperCase();
    if (pid) pidCounts.set(pid, (pidCounts.get(pid) || 0) + 1);
    if (sku) {
      const list = skuToPids.get(sku) || [];
      list.push(pid || '(missing-id)');
      skuToPids.set(sku, list);
    }
  }

  const duplicateSkuMap: Record<string, string[]> = {};
  for (const [sku, pids] of skuToPids.entries()) {
    if (pids.length > 1) {
      duplicateSkuMap[sku] = pids;
    }
  }

  const summary: OldStockPreviewSummary = {
    totalScanned: activeProducts.length,
    eligibleCount: 0,
    changedCount: 0,
    noChangeCount: 0,
    withStockCount: 0,
    zeroStockCount: 0,
    missingPurchaseCount: 0,
    missingMrpCount: 0,
    purchaseExceedsMrpCount: 0,
    retailValidationFailedCount: 0,
    mechanicValidationFailedCount: 0,
    duplicateSkuCount: 0,
    invalidProductIdCount: 0,
  };

  const rows: OldStockPreviewRow[] = activeProducts.map((p) => {
    const pid = String(p.Product_ID || '').trim();
    const sku = String(p.SKU || '').trim();
    const skuKey = sku.toUpperCase();
    const duplicateProductId = Boolean(pid && (pidCounts.get(pid) || 0) > 1);
    const duplicateSku = Boolean(skuKey && duplicateSkuMap[skuKey]);

    const mrp = roundCurrency(Number(p.MRP || 0), precision);
    const purchasePrice = roundCurrency(Number(p.Purchase_Price || 0), precision);
    const oldRetailPrice = roundCurrency(Number(p.Retail_Price || 0), precision);
    const oldMechanicPrice = roundCurrency(Number(p.Mechanic_Price || 0), precision);
    const currentStock = Math.max(0, Math.floor(Number(p.Current_Stock || 0)));
    const minimumStock = Math.max(0, Math.floor(Number(p.Minimum_Stock ?? 0)));

    const roundOffMode = sanitizeRoundOffMode(settings.roundOffMode);
    const effective = resolveEffectiveMargins(p, settings, opts?.overrideGlobalMargins);
    const manual = pid && opts?.manualOverridesByPid ? opts.manualOverridesByPid[pid] : undefined;
    const hasManualRetail = manual?.retailPrice !== undefined && Number.isFinite(Number(manual.retailPrice));
    const hasManualMech = manual?.mechanicPrice !== undefined && Number.isFinite(Number(manual.mechanicPrice));
    const manualOverride = hasManualRetail || hasManualMech;

    const calcRetailRaw =
      purchasePrice > 0
        ? effective.calculationMode === 'FIXED_MARKUP'
          ? roundCurrency(purchasePrice + effective.retailMarginPct, precision)
          : roundCurrency(purchasePrice + (purchasePrice * effective.retailMarginPct) / 100, precision)
        : 0;
    const calcMechRaw =
      purchasePrice > 0
        ? effective.calculationMode === 'FIXED_MARKUP'
          ? roundCurrency(purchasePrice + effective.mechanicMarginPct, precision)
          : roundCurrency(purchasePrice + (purchasePrice * effective.mechanicMarginPct) / 100, precision)
        : 0;

    const retailApplied = applyPriceRoundOff(calcRetailRaw, roundOffMode, precision);
    const mechApplied = applyPriceRoundOff(calcMechRaw, roundOffMode, precision);

    const newRetailPrice = hasManualRetail
      ? roundCurrency(Number(manual!.retailPrice), precision)
      : retailApplied.finalPrice;

    const newMechanicPrice = hasManualMech
      ? roundCurrency(Number(manual!.mechanicPrice), precision)
      : mechApplied.finalPrice;

    const retailRoundOff = hasManualRetail ? 0 : retailApplied.roundOff;
    const mechanicRoundOff = hasManualMech ? 0 : mechApplied.roundOff;
    const roundOff = retailRoundOff;

    const issues = validateProductPricing({
      productId: pid,
      mrp,
      purchasePrice,
      retailPrice: newRetailPrice,
      mechanicPrice: newMechanicPrice,
      minMarginFloorPct: settings.minMarginFloorPct,
      duplicateProductId,
      duplicateSku,
    });

    const retailChanged = Math.abs(newRetailPrice - oldRetailPrice) >= 0.01;
    const mechanicChanged = Math.abs(newMechanicPrice - oldMechanicPrice) >= 0.01;
    const hasChange = retailChanged || mechanicChanged;

    const hasError = issues.some((i) => i.severity === 'error');
    const isEligible = !hasError && newRetailPrice > 0 && newMechanicPrice > 0;
    const statusLabel = determineRowStatusLabel(issues, hasChange);

    if (currentStock > 0) summary.withStockCount++;
    else summary.zeroStockCount++;

    if (duplicateSku) summary.duplicateSkuCount++;
    if (issues.some((i) => i.code === 'INVALID_PRODUCT_ID' || i.code === 'DUPLICATE_PRODUCT_ID')) {
      summary.invalidProductIdCount++;
    }
    if (issues.some((i) => i.code === 'MISSING_PURCHASE_PRICE')) summary.missingPurchaseCount++;
    if (issues.some((i) => i.code === 'MISSING_MRP')) summary.missingMrpCount++;
    if (issues.some((i) => i.code === 'PURCHASE_EXCEEDS_MRP')) summary.purchaseExceedsMrpCount++;
    if (issues.some((i) => i.code === 'RETAIL_EXCEEDS_MRP')) summary.retailValidationFailedCount++;
    if (issues.some((i) => i.code === 'MECHANIC_EXCEEDS_MRP')) summary.mechanicValidationFailedCount++;

    if (isEligible) {
      summary.eligibleCount++;
      if (hasChange) summary.changedCount++;
      else summary.noChangeCount++;
    }

    return {
      productId: pid,
      productName: String(p.Product_Name || pid).trim(),
      sku,
      category: String(p.Category || 'General').trim() || 'General',
      brand: String(p.Brand || '').trim(),
      mrp,
      purchasePrice,
      oldRetailPrice,
      newRetailPrice,
      oldMechanicPrice,
      newMechanicPrice,
      roundOff,
      retailRoundOff,
      mechanicRoundOff,
      currentStock,
      minimumStock,
      status: 'ACTIVE',
      imageUrl: String(p.Image_URL || '').trim(),
      retailMarginPct: effective.retailMarginPct,
      mechanicMarginPct: effective.mechanicMarginPct,
      marginSource: effective.marginSource,
      matchedKey: effective.matchedKey,
      hasChange,
      retailChanged,
      mechanicChanged,
      isEligible,
      manualOverride,
      duplicateSku,
      issues,
      statusLabel,
    };
  });

  return { rows, summary, duplicateSkuMap };
}

export interface SheetPricingSnapshot {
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
}

export function verifyPriceBatchReadback(
  items: Array<{
    productId: string;
    sku: string;
    productName: string;
    brand?: string;
    previousRetailPrice: number;
    newRetailPrice: number;
    previousMechanicPrice: number;
    newMechanicPrice: number;
  }>,
  preByPid: Map<string, SheetPricingSnapshot>,
  postSnapshots: SheetPricingSnapshot[],
  batchErrorsByPid: Map<string, string>
): {
  verifiedUpdatedCount: number;
  verifiedFailedCount: number;
  results: PriceBatchVerifiedRow[];
} {
  const postByPid = new Map<string, SheetPricingSnapshot>();
  for (const snap of postSnapshots) {
    postByPid.set(snap.Product_ID.trim(), snap);
  }

  let verifiedUpdatedCount = 0;
  let verifiedFailedCount = 0;
  const results: PriceBatchVerifiedRow[] = [];

  for (const item of items) {
    const pid = item.productId.trim();
    const pre = preByPid.get(pid);
    const post = postByPid.get(pid);
    const batchErr = batchErrorsByPid.get(pid);

    if (batchErr) {
      verifiedFailedCount++;
      results.push({
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        brand: item.brand || '',
        previousRetailPrice: item.previousRetailPrice,
        newRetailPrice: item.newRetailPrice,
        verifiedRetailPrice: post ? post.Retail_Price : null,
        previousMechanicPrice: item.previousMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedMechanicPrice: post ? post.Mechanic_Price : null,
        otherColumnsPreserved: true,
        status: 'FAILED',
        message: batchErr,
      });
      continue;
    }

    if (!post) {
      verifiedFailedCount++;
      results.push({
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        brand: item.brand || '',
        previousRetailPrice: item.previousRetailPrice,
        newRetailPrice: item.newRetailPrice,
        verifiedRetailPrice: null,
        previousMechanicPrice: item.previousMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedMechanicPrice: null,
        otherColumnsPreserved: false,
        status: 'FAILED',
        message: 'Product_ID not found in Google Sheets read-back verification.',
      });
      continue;
    }

    const retailMatch = Math.abs(post.Retail_Price - item.newRetailPrice) < 0.01;
    const mechMatch = Math.abs(post.Mechanic_Price - item.newMechanicPrice) < 0.01;

    // Strictly verify all protected columns remained untouched
    let otherPreserved = true;
    const alteredColumns: string[] = [];
    if (pre) {
      if (pre.SKU !== post.SKU) { otherPreserved = false; alteredColumns.push('SKU'); }
      if (pre.Product_Name !== post.Product_Name) { otherPreserved = false; alteredColumns.push('Product_Name'); }
      if (pre.Category !== post.Category) { otherPreserved = false; alteredColumns.push('Category'); }
      if (Math.abs(pre.MRP - post.MRP) >= 0.01) { otherPreserved = false; alteredColumns.push('MRP'); }
      if (Math.abs(pre.Purchase_Price - post.Purchase_Price) >= 0.01) { otherPreserved = false; alteredColumns.push('Purchase_Price'); }
      if (pre.Current_Stock !== post.Current_Stock) { otherPreserved = false; alteredColumns.push('Current_Stock'); }
      if (pre.Minimum_Stock !== post.Minimum_Stock) { otherPreserved = false; alteredColumns.push('Minimum_Stock'); }
      if (pre.Status !== post.Status) { otherPreserved = false; alteredColumns.push('Status'); }
      if ((pre.Image_URL || '') !== (post.Image_URL || '')) { otherPreserved = false; alteredColumns.push('Image_URL'); }
    }

    if (retailMatch && mechMatch && otherPreserved) {
      verifiedUpdatedCount++;
      results.push({
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        brand: item.brand || '',
        previousRetailPrice: item.previousRetailPrice,
        newRetailPrice: item.newRetailPrice,
        verifiedRetailPrice: post.Retail_Price,
        previousMechanicPrice: item.previousMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedMechanicPrice: post.Mechanic_Price,
        otherColumnsPreserved: true,
        status: 'UPDATED',
        message: 'Verified in Google Sheets; all other columns preserved.',
      });
    } else {
      verifiedFailedCount++;
      const reasons: string[] = [];
      if (!retailMatch) reasons.push(`Retail_Price mismatch (expected ₹${item.newRetailPrice}, sheet has ₹${post.Retail_Price})`);
      if (!mechMatch) reasons.push(`Mechanic_Price mismatch (expected ₹${item.newMechanicPrice}, sheet has ₹${post.Mechanic_Price})`);
      if (!otherPreserved) reasons.push(`Protected columns altered: ${alteredColumns.join(', ')}`);
      results.push({
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        brand: item.brand || '',
        previousRetailPrice: item.previousRetailPrice,
        newRetailPrice: item.newRetailPrice,
        verifiedRetailPrice: post.Retail_Price,
        previousMechanicPrice: item.previousMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedMechanicPrice: post.Mechanic_Price,
        otherColumnsPreserved: otherPreserved,
        status: 'FAILED',
        message: reasons.join(' · '),
      });
    }
  }

  return { verifiedUpdatedCount, verifiedFailedCount, results };
}
