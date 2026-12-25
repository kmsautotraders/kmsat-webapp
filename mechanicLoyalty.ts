import { isFinalizedSale, type TxProductRecord, type TxSaleItemRecord, type TxSaleRecord, type TxUserRecord } from './batterySerialTransactions.ts';
import { roundCurrency } from './automaticPricing.ts';

export type SettlementMethod = 'WALLET_CREDIT' | 'CREDIT_NOTE';
export type MonthlyApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SETTLED';
export type WalletEntryType =
  | 'MONTHLY_REWARD_CREDIT'
  | 'WALLET_REDEMPTION'
  | 'MANUAL_ADJUSTMENT'
  | 'CREDIT_NOTE'
  | 'EXPIRY';

export interface MechanicLoyaltySlab {
  slabId: string;
  label: string;
  minPurchase: number;
  maxPurchase: number | null;
  invoiceDiscountPct: number;
  monthEndRewardPct: number;
  effectiveDate: string; // YYYY-MM-DD
  rewardExpiryDays: number;
  enabled: boolean;
  updatedAt?: string;
  updatedBy?: string;
}

export interface MechanicLoyaltyConfig {
  enabled: boolean;
  allowWalletWithInvoiceDiscount: boolean;
  requireMinMarginProtection: boolean;
  minMarginFloorPct: number;
  defaultRewardExpiryDays: number;
  slabs: MechanicLoyaltySlab[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface MechanicInvoiceDiscountRecord {
  discountId: string;
  saleId: string;
  invoiceNo: string;
  mechanicUserId: string;
  mechanicName: string;
  monthKey: string;
  grossAmount: number;
  discountPct: number;
  discountAmount: number;
  walletRedeemedAmount: number;
  netAmount: number;
  slabId: string;
  slabLabel: string;
  status: 'APPLIED' | 'REVERSED';
  createdAt: string;
}

export interface MechanicRewardLedgerRecord {
  ledgerId: string;
  idempotencyKey: string;
  mechanicUserId: string;
  mechanicName?: string;
  monthKey?: string;
  entryType: WalletEntryType;
  direction: 'CREDIT' | 'DEBIT';
  amount: number;
  balanceBefore: number;
  balanceAfter: number;
  referenceId?: string;
  expiresAt?: string;
  status: 'COMPLETED' | 'PENDING_APPROVAL' | 'REJECTED';
  notes?: string;
  createdBy: string;
  approvedBy?: string;
  createdAt: string;
}

export interface MechanicRewardApprovalRecord {
  approvalKey: string; // `${mechanicUserId}:${monthKey}`
  monthKey: string;
  mechanicUserId: string;
  mechanicName: string;
  totalNetPurchases: number;
  invoiceCount: number;
  totalInvoiceDiscounts: number;
  eligibleSlabId: string;
  eligibleSlabLabel: string;
  invoiceDiscountPct: number;
  monthEndRewardPct: number;
  estimatedRewardAmount: number;
  approvalStatus: MonthlyApprovalStatus;
  settlementMethod?: SettlementMethod;
  creditNoteNumber?: string;
  gstTaxTreatment?: string;
  approvedBy?: string;
  approvedAt?: string;
  settledAt?: string;
  notes?: string;
}

export interface MechanicRewardSettlementRecord {
  settlementId: string;
  idempotencyKey: string;
  monthKey: string;
  mechanicUserId: string;
  mechanicName: string;
  settlementMethod: SettlementMethod;
  amount: number;
  creditNoteNumber?: string;
  gstTaxTreatment: string;
  status: 'SETTLED' | 'APPROVED' | 'REJECTED';
  approvedBy: string;
  approvedAt: string;
  notes?: string;
}

export interface LoyaltyStoreSlice {
  USERS: TxUserRecord[];
  PRODUCTS: TxProductRecord[];
  SALES: Array<
    TxSaleRecord & {
      Gross_Amount?: number;
      Gst_Amount?: number;
      Invoice_Discount_Pct?: number;
      Invoice_Discount_Amount?: number;
      Wallet_Redeemed_Amount?: number;
      Return_Adjustment_Amount?: number;
      Applied_Slab_Id?: string;
      Applied_Slab_Label?: string;
      Is_Test_Invoice?: boolean;
    }
  >;
  SALE_ITEMS: TxSaleItemRecord[];
  MECHANIC_LOYALTY_CONFIG?: MechanicLoyaltyConfig;
  MECHANIC_INVOICE_DISCOUNTS?: MechanicInvoiceDiscountRecord[];
  MECHANIC_REWARD_LEDGER?: MechanicRewardLedgerRecord[];
  MECHANIC_REWARD_APPROVALS?: MechanicRewardApprovalRecord[];
  MECHANIC_REWARD_SETTLEMENTS?: MechanicRewardSettlementRecord[];
}

export const DEFAULT_LOYALTY_SLABS: MechanicLoyaltySlab[] = [
  {
    slabId: 'SLAB-1',
    label: 'Silver Trade (₹5,000 – ₹9,999)',
    minPurchase: 5000,
    maxPurchase: 9999,
    invoiceDiscountPct: 1,
    monthEndRewardPct: 0.5,
    effectiveDate: '2025-01-01',
    rewardExpiryDays: 90,
    enabled: true,
  },
  {
    slabId: 'SLAB-2',
    label: 'Gold Trade (₹10,000 – ₹19,999)',
    minPurchase: 10000,
    maxPurchase: 19999,
    invoiceDiscountPct: 2,
    monthEndRewardPct: 1.0,
    effectiveDate: '2025-01-01',
    rewardExpiryDays: 90,
    enabled: true,
  },
  {
    slabId: 'SLAB-3',
    label: 'Platinum Trade (₹20,000 – ₹34,999)',
    minPurchase: 20000,
    maxPurchase: 34999,
    invoiceDiscountPct: 3,
    monthEndRewardPct: 1.5,
    effectiveDate: '2025-01-01',
    rewardExpiryDays: 90,
    enabled: true,
  },
  {
    slabId: 'SLAB-4',
    label: 'Diamond Trade (₹35,000 – ₹59,999)',
    minPurchase: 35000,
    maxPurchase: 59999,
    invoiceDiscountPct: 4,
    monthEndRewardPct: 2.0,
    effectiveDate: '2025-01-01',
    rewardExpiryDays: 90,
    enabled: true,
  },
  {
    slabId: 'SLAB-5',
    label: 'Titanium Partner (₹60,000+)',
    minPurchase: 60000,
    maxPurchase: null,
    invoiceDiscountPct: 5,
    monthEndRewardPct: 2.5,
    effectiveDate: '2025-01-01',
    rewardExpiryDays: 90,
    enabled: true,
  },
];

export const DEFAULT_LOYALTY_CONFIG: MechanicLoyaltyConfig = {
  enabled: true,
  allowWalletWithInvoiceDiscount: true,
  requireMinMarginProtection: true,
  minMarginFloorPct: 2,
  defaultRewardExpiryDays: 90,
  slabs: DEFAULT_LOYALTY_SLABS,
};

export function toMonthKey(dateInput?: string | Date): string {
  const d = dateInput ? new Date(dateInput) : new Date();
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  }
  const iso = typeof dateInput === 'string' && /^\d{4}-\d{2}/.test(dateInput.trim())
    ? dateInput.trim().slice(0, 7)
    : `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
  return iso;
}

export function normalizeLoyaltyConfig(
  raw?: Partial<MechanicLoyaltyConfig> | null
): MechanicLoyaltyConfig {
  const src = raw && typeof raw === 'object' ? raw : {};
  const defaultExp = Number.isFinite(Number(src.defaultRewardExpiryDays))
    ? Math.max(7, Math.min(730, Math.floor(Number(src.defaultRewardExpiryDays))))
    : 90;
  const floorPct = Number.isFinite(Number(src.minMarginFloorPct))
    ? Math.max(0, Math.min(50, roundCurrency(Number(src.minMarginFloorPct), 2)))
    : 2;

  const rawSlabs = Array.isArray(src.slabs) && src.slabs.length > 0 ? src.slabs : DEFAULT_LOYALTY_SLABS;
  const seenIds = new Set<string>();
  const slabs: MechanicLoyaltySlab[] = [];

  for (let i = 0; i < rawSlabs.length; i++) {
    const s = rawSlabs[i];
    if (!s || typeof s !== 'object') continue;
    const id = String(s.slabId || `SLAB-${i + 1}`).trim() || `SLAB-${i + 1}`;
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const minPurchase = Math.max(0, roundCurrency(Number(s.minPurchase || 0), 2));
    const hasMax = s.maxPurchase !== null && s.maxPurchase !== undefined && String(s.maxPurchase) !== '';
    const maxPurchase = hasMax ? Math.max(minPurchase, roundCurrency(Number(s.maxPurchase), 2)) : null;
    const invoiceDiscountPct = Math.max(0, Math.min(50, roundCurrency(Number(s.invoiceDiscountPct || 0), 2)));
    const monthEndRewardPct = Math.max(0, Math.min(50, roundCurrency(Number(s.monthEndRewardPct || 0), 2)));
    const rewardExpiryDays = Number.isFinite(Number(s.rewardExpiryDays))
      ? Math.max(7, Math.min(730, Math.floor(Number(s.rewardExpiryDays))))
      : defaultExp;
    const eff = String(s.effectiveDate || '2025-01-01').trim().slice(0, 10) || '2025-01-01';
    const label =
      String(s.label || '').trim() ||
      (maxPurchase === null
        ? `₹${minPurchase.toLocaleString('en-IN')}+`
        : `₹${minPurchase.toLocaleString('en-IN')} – ₹${maxPurchase.toLocaleString('en-IN')}`);

    slabs.push({
      slabId: id,
      label,
      minPurchase,
      maxPurchase,
      invoiceDiscountPct,
      monthEndRewardPct,
      effectiveDate: eff,
      rewardExpiryDays,
      enabled: s.enabled !== false,
      ...(s.updatedAt ? { updatedAt: String(s.updatedAt) } : {}),
      ...(s.updatedBy ? { updatedBy: String(s.updatedBy) } : {}),
    });
  }

  slabs.sort((a, b) => a.minPurchase - b.minPurchase);

  return {
    enabled: src.enabled !== false,
    allowWalletWithInvoiceDiscount: src.allowWalletWithInvoiceDiscount !== false,
    requireMinMarginProtection: src.requireMinMarginProtection !== false,
    minMarginFloorPct: floorPct,
    defaultRewardExpiryDays: defaultExp,
    slabs,
    ...(src.updatedAt ? { updatedAt: String(src.updatedAt) } : {}),
    ...(src.updatedBy ? { updatedBy: String(src.updatedBy) } : {}),
  };
}

export function resolveQualifyingSlab(
  totalMonthlyPurchases: number,
  config: MechanicLoyaltyConfig,
  asOfDateYmd?: string
): {
  currentSlab: MechanicLoyaltySlab | null;
  nextSlab: MechanicLoyaltySlab | null;
  amountToNextSlab: number;
  progressPct: number;
} {
  if (!config.enabled) {
    return { currentSlab: null, nextSlab: null, amountToNextSlab: 0, progressPct: 0 };
  }
  const refDate = (asOfDateYmd || new Date().toISOString().slice(0, 10)).slice(0, 10);
  const activeSlabs = config.slabs
    .filter((s) => s.enabled && s.effectiveDate.slice(0, 10) <= refDate)
    .sort((a, b) => a.minPurchase - b.minPurchase);

  if (activeSlabs.length === 0) {
    return { currentSlab: null, nextSlab: null, amountToNextSlab: 0, progressPct: 0 };
  }

  let currentSlab: MechanicLoyaltySlab | null = null;
  for (const s of activeSlabs) {
    const meetsMin = totalMonthlyPurchases >= s.minPurchase - 0.001;
    const withinMax = s.maxPurchase === null || totalMonthlyPurchases <= s.maxPurchase + 0.001;
    if (meetsMin && withinMax) {
      currentSlab = s;
    } else if (meetsMin && s.maxPurchase !== null && totalMonthlyPurchases > s.maxPurchase) {
      // If there's a gap before next threshold, keep highest attained slab
      currentSlab = s;
    }
  }

  const nextSlab = activeSlabs.find((s) => s.minPurchase > totalMonthlyPurchases + 0.001) || null;
  const amountToNextSlab = nextSlab ? roundCurrency(Math.max(0, nextSlab.minPurchase - totalMonthlyPurchases), 2) : 0;

  let progressPct = 100;
  if (nextSlab) {
    const floor = currentSlab ? currentSlab.minPurchase : 0;
    const span = Math.max(1, nextSlab.minPurchase - floor);
    progressPct = Math.max(0, Math.min(100, Math.round(((totalMonthlyPurchases - floor) / span) * 100)));
  }

  return { currentSlab, nextSlab, amountToNextSlab, progressPct };
}

export interface MechanicWalletSnapshot {
  mechanicUserId: string;
  openingBalance: number;
  monthlyRewardCredits: number;
  walletRedemptions: number;
  manualAdjustments: number;
  expiredAmount: number;
  creditNotesIssued: number;
  availableBalance: number;
  pendingRedemptionAmount: number;
  spendableBalance: number;
  nextExpiringAmount: number;
  nextExpiringAt: string | null;
  history: MechanicRewardLedgerRecord[];
}

export function computeMechanicWalletSnapshot(
  store: LoyaltyStoreSlice,
  mechanicUserId: string,
  nowIso = new Date().toISOString()
): MechanicWalletSnapshot {
  const allEntries = (Array.isArray(store.MECHANIC_REWARD_LEDGER) ? store.MECHANIC_REWARD_LEDGER : [])
    .filter((e) => e.mechanicUserId === mechanicUserId)
    .slice()
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  const currentMonthKey = toMonthKey(nowIso);
  const nowTs = new Date(nowIso).getTime();

  let openingBalance = 0;
  let monthlyRewardCredits = 0;
  let walletRedemptions = 0;
  let manualAdjustments = 0;
  let expiredAmount = 0;
  let creditNotesIssued = 0;
  let pendingRedemptionAmount = 0;

  const creditLots: Array<{ remaining: number; expiresAt: string | null }> = [];

  for (const e of allEntries) {
    if (e.status === 'PENDING_APPROVAL') {
      if (e.entryType === 'WALLET_REDEMPTION') {
        pendingRedemptionAmount = roundCurrency(pendingRedemptionAmount + e.amount, 2);
      }
      continue;
    }
    if (e.status === 'REJECTED') continue;

    const amt = roundCurrency(Number(e.amount || 0), 2);
    const inPrevMonth = Boolean(e.createdAt && toMonthKey(e.createdAt) < currentMonthKey);

    if (e.entryType === 'CREDIT_NOTE') {
      creditNotesIssued = roundCurrency(creditNotesIssued + amt, 2);
      continue;
    }

    if (e.direction === 'CREDIT') {
      if (inPrevMonth) openingBalance = roundCurrency(openingBalance + amt, 2);
      if (e.entryType === 'MONTHLY_REWARD_CREDIT') {
        monthlyRewardCredits = roundCurrency(monthlyRewardCredits + amt, 2);
      } else if (e.entryType === 'MANUAL_ADJUSTMENT') {
        manualAdjustments = roundCurrency(manualAdjustments + amt, 2);
      }
      creditLots.push({ remaining: amt, expiresAt: e.expiresAt || null });
    } else {
      if (inPrevMonth) openingBalance = roundCurrency(openingBalance - amt, 2);
      if (e.entryType === 'WALLET_REDEMPTION') {
        walletRedemptions = roundCurrency(walletRedemptions + amt, 2);
      } else if (e.entryType === 'EXPIRY') {
        expiredAmount = roundCurrency(expiredAmount + amt, 2);
      } else if (e.entryType === 'MANUAL_ADJUSTMENT') {
        manualAdjustments = roundCurrency(manualAdjustments - amt, 2);
      }
      // Consume FIFO from credit lots
      let toConsume = amt;
      for (const lot of creditLots) {
        if (toConsume <= 0) break;
        const take = Math.min(lot.remaining, toConsume);
        lot.remaining = roundCurrency(lot.remaining - take, 2);
        toConsume = roundCurrency(toConsume - take, 2);
      }
    }
  }

  // Filter expired credit lots not yet explicitly debited
  let activeLotBalance = 0;
  let unloggedExpired = 0;
  let nextExpiringAmount = 0;
  let nextExpiringAt: string | null = null;

  for (const lot of creditLots) {
    if (lot.remaining <= 0) continue;
    if (lot.expiresAt && new Date(lot.expiresAt).getTime() <= nowTs) {
      unloggedExpired = roundCurrency(unloggedExpired + lot.remaining, 2);
    } else {
      activeLotBalance = roundCurrency(activeLotBalance + lot.remaining, 2);
      if (lot.expiresAt) {
        if (!nextExpiringAt || new Date(lot.expiresAt).getTime() < new Date(nextExpiringAt).getTime()) {
          nextExpiringAt = lot.expiresAt;
          nextExpiringAmount = lot.remaining;
        }
      }
    }
  }

  const availableBalance = Math.max(0, roundCurrency(activeLotBalance, 2));
  const spendableBalance = Math.max(0, roundCurrency(availableBalance - pendingRedemptionAmount, 2));
  expiredAmount = roundCurrency(expiredAmount + unloggedExpired, 2);

  return {
    mechanicUserId,
    openingBalance: Math.max(0, openingBalance),
    monthlyRewardCredits,
    walletRedemptions,
    manualAdjustments,
    expiredAmount,
    creditNotesIssued,
    availableBalance,
    pendingRedemptionAmount,
    spendableBalance,
    nextExpiringAmount,
    nextExpiringAt,
    history: allEntries.slice().reverse(),
  };
}

export interface MechanicMonthlyEligibleStats {
  mechanicUserId: string;
  mechanicName: string;
  monthKey: string;
  eligiblePurchaseTotal: number;
  grossPurchaseTotal: number;
  invoiceCount: number;
  totalInvoiceDiscounts: number;
  totalWalletRedeemed: number;
  currentSlab: MechanicLoyaltySlab | null;
  nextSlab: MechanicLoyaltySlab | null;
  amountToNextSlab: number;
  progressPct: number;
  estimatedMonthEndReward: number;
}

export function getMechanicMonthlyEligibleStats(
  store: LoyaltyStoreSlice,
  mechanicUserId: string,
  monthKey: string,
  opts?: { excludeSaleId?: string; asOfDateYmd?: string }
): MechanicMonthlyEligibleStats {
  const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
  const mech = store.USERS.find((u) => u.User_ID === mechanicUserId && u.Role === 'MECHANIC');
  const mechanicName = mech?.Full_Name || mechanicUserId;

  const seenInvoiceKeys = new Set<string>();
  let eligiblePurchaseTotal = 0;
  let grossPurchaseTotal = 0;
  let invoiceCount = 0;
  let totalInvoiceDiscounts = 0;
  let totalWalletRedeemed = 0;

  for (const s of store.SALES) {
    if (!isFinalizedSale(s)) continue;
    if (s.Buyer_Type !== 'MECHANIC' || !s.Buyer_User_ID || s.Buyer_User_ID !== mechanicUserId) continue;
    if (opts?.excludeSaleId && s.Sale_ID === opts.excludeSaleId) continue;
    if (s.Is_Test_Invoice) continue;
    if (toMonthKey(s.Date) !== monthKey) continue;

    // Exclude duplicate invoice numbers
    const invKey = String(s.Invoice_No || s.Sale_ID).trim().toUpperCase();
    if (seenInvoiceKeys.has(invKey)) continue;
    seenInvoiceKeys.add(invKey);

    const gross = roundCurrency(
      Number(s.Gross_Amount ?? s.Subtotal ?? s.Total_Amount ?? 0),
      2
    );
    const invDisc = roundCurrency(Number(s.Invoice_Discount_Amount || 0), 2);
    const gstAmt = roundCurrency(Number(s.Gst_Amount || 0), 2);
    const returnAdj = roundCurrency(Number(s.Return_Adjustment_Amount || 0), 2);
    const walletUsed = roundCurrency(Number(s.Wallet_Redeemed_Amount || 0), 2);

    // Net purchases excluding GST, invoice discounts, and returns
    const baseExGst = s.Gross_Amount !== undefined
      ? Math.max(0, gross - gstAmt - invDisc - returnAdj)
      : Math.max(0, Number(s.Subtotal ?? s.Total_Amount ?? 0) - gstAmt - invDisc - returnAdj);

    grossPurchaseTotal = roundCurrency(grossPurchaseTotal + gross, 2);
    eligiblePurchaseTotal = roundCurrency(eligiblePurchaseTotal + baseExGst, 2);
    totalInvoiceDiscounts = roundCurrency(totalInvoiceDiscounts + invDisc, 2);
    totalWalletRedeemed = roundCurrency(totalWalletRedeemed + walletUsed, 2);
    invoiceCount += 1;
  }

  const slabInfo = resolveQualifyingSlab(eligiblePurchaseTotal, config, opts?.asOfDateYmd);
  const rewardPct = slabInfo.currentSlab?.monthEndRewardPct ?? 0;
  const estimatedMonthEndReward = roundCurrency((eligiblePurchaseTotal * rewardPct) / 100, 2);

  return {
    mechanicUserId,
    mechanicName,
    monthKey,
    eligiblePurchaseTotal,
    grossPurchaseTotal,
    invoiceCount,
    totalInvoiceDiscounts,
    totalWalletRedeemed,
    currentSlab: slabInfo.currentSlab,
    nextSlab: slabInfo.nextSlab,
    amountToNextSlab: slabInfo.amountToNextSlab,
    progressPct: slabInfo.progressPct,
    estimatedMonthEndReward,
  };
}

export interface InvoiceLoyaltyCalculation {
  eligible: boolean;
  reason?: string;
  monthKey: string;
  priorMonthlyPurchases: number;
  grossAmount: number;
  invoiceDiscountPct: number;
  invoiceDiscountAmount: number;
  subtotalAfterDiscount: number;
  requestedWalletRedeem: number;
  appliedWalletRedeem: number;
  maxAllowedWalletRedeem: number;
  finalNetPayable: number;
  totalCostBasis: number;
  minProtectedRevenue: number;
  marginProtected: boolean;
  walletRejectedReason?: string;
  appliedSlabId: string;
  appliedSlabLabel: string;
  projectedMonthlyPurchases: number;
  projectedSlab: MechanicLoyaltySlab | null;
  projectedNextSlab: MechanicLoyaltySlab | null;
  projectedAmountToNextSlab: number;
  crossedHigherSlab: boolean;
}

export function previewMechanicInvoiceLoyalty(
  store: LoyaltyStoreSlice,
  opts: {
    mechanicUserId: string;
    saleDate?: string;
    excludeSaleId?: string;
    lines: Array<{ productId: string; quantity: number; unitPrice?: number }>;
    requestedWalletRedeem?: number;
  }
): InvoiceLoyaltyCalculation {
  const config = normalizeLoyaltyConfig(store.MECHANIC_LOYALTY_CONFIG);
  const monthKey = toMonthKey(opts.saleDate);
  const saleYmd = (opts.saleDate ? new Date(opts.saleDate).toISOString() : new Date().toISOString()).slice(0, 10);

  let grossAmount = 0;
  let totalCostBasis = 0;
  for (const l of opts.lines) {
    const qty = Math.max(0, Math.floor(Number(l.quantity || 0)));
    if (qty <= 0) continue;
    const prod = store.PRODUCTS.find((p) => p.Product_ID === l.productId);
    if (!prod) continue;
    const price =
      l.unitPrice !== undefined && Number(l.unitPrice) > 0
        ? Number(l.unitPrice)
        : Number(prod.Mechanic_Price || 0);
    grossAmount = roundCurrency(grossAmount + price * qty, 2);
    const unitCost = Number(prod.Purchase_Price || 0);
    totalCostBasis = roundCurrency(totalCostBasis + (unitCost > 0 ? unitCost * qty : 0), 2);
  }

  const mech = opts.mechanicUserId
    ? store.USERS.find((u) => u.User_ID === opts.mechanicUserId && u.Role === 'MECHANIC' && u.Active)
    : undefined;

  const minFloorMultiplier = 1 + config.minMarginFloorPct / 100;
  const minProtectedRevenue = config.requireMinMarginProtection && totalCostBasis > 0
    ? roundCurrency(totalCostBasis * minFloorMultiplier, 2)
    : 0;

  if (!config.enabled || !mech) {
    return {
      eligible: false,
      reason: !config.enabled
        ? 'Mechanic Loyalty Program is paused.'
        : 'Walk-in or unregistered mechanic account does not qualify for loyalty slabs.',
      monthKey,
      priorMonthlyPurchases: 0,
      grossAmount,
      invoiceDiscountPct: 0,
      invoiceDiscountAmount: 0,
      subtotalAfterDiscount: grossAmount,
      requestedWalletRedeem: 0,
      appliedWalletRedeem: 0,
      maxAllowedWalletRedeem: 0,
      finalNetPayable: grossAmount,
      totalCostBasis,
      minProtectedRevenue,
      marginProtected: true,
      appliedSlabId: '',
      appliedSlabLabel: 'None',
      projectedMonthlyPurchases: 0,
      projectedSlab: null,
      projectedNextSlab: null,
      projectedAmountToNextSlab: 0,
      crossedHigherSlab: false,
    };
  }

  const priorStats = getMechanicMonthlyEligibleStats(store, mech.User_ID, monthKey, {
    excludeSaleId: opts.excludeSaleId,
    asOfDateYmd: saleYmd,
  });

  const discountPct = priorStats.currentSlab?.invoiceDiscountPct ?? 0;
  let invoiceDiscountAmount = roundCurrency((grossAmount * discountPct) / 100, 2);

  // Protect minimum margin floor on automatic invoice discount
  let marginProtected = true;
  if (config.requireMinMarginProtection && minProtectedRevenue > 0 && grossAmount >= minProtectedRevenue) {
    const maxSafeDiscount = Math.max(0, roundCurrency(grossAmount - minProtectedRevenue, 2));
    if (invoiceDiscountAmount > maxSafeDiscount) {
      invoiceDiscountAmount = maxSafeDiscount;
    }
  } else if (config.requireMinMarginProtection && minProtectedRevenue > 0 && grossAmount < minProtectedRevenue) {
    // Selling rate already below cost+floor: do not apply additional automatic discount
    invoiceDiscountAmount = 0;
    marginProtected = false;
  }

  const subtotalAfterDiscount = Math.max(0, roundCurrency(grossAmount - invoiceDiscountAmount, 2));
  const wallet = computeMechanicWalletSnapshot(store, mech.User_ID);

  // Calculate maximum allowed wallet redemption respecting policy & minimum margin protection
  const requestedWalletRedeem = Math.max(0, roundCurrency(Number(opts.requestedWalletRedeem || 0), 2));
  let walletRejectedReason: string | undefined;

  let maxMarginWalletCap = subtotalAfterDiscount;
  if (config.requireMinMarginProtection && minProtectedRevenue > 0) {
    maxMarginWalletCap = Math.max(0, roundCurrency(subtotalAfterDiscount - minProtectedRevenue, 2));
  }
  const canCombine = config.allowWalletWithInvoiceDiscount || invoiceDiscountAmount === 0;
  const maxAllowedWalletRedeem = canCombine
    ? roundCurrency(Math.min(wallet.spendableBalance, subtotalAfterDiscount, maxMarginWalletCap), 2)
    : 0;

  let appliedWalletRedeem = Math.min(requestedWalletRedeem, maxAllowedWalletRedeem);
  appliedWalletRedeem = roundCurrency(Math.max(0, appliedWalletRedeem), 2);

  if (requestedWalletRedeem > 0) {
    if (!canCombine) {
      walletRejectedReason = 'Owner policy disallows combining Reward Wallet redemption with Automatic Invoice Discount.';
      appliedWalletRedeem = 0;
    } else if (requestedWalletRedeem > wallet.spendableBalance) {
      walletRejectedReason = `Insufficient wallet balance (Available: ₹${wallet.spendableBalance.toFixed(2)}).`;
    } else if (requestedWalletRedeem > maxMarginWalletCap) {
      walletRejectedReason = `Minimum margin protection (${config.minMarginFloorPct}% above cost) limits wallet redemption on this invoice to ₹${maxMarginWalletCap.toFixed(2)}.`;
    }
  }

  const finalNetPayable = Math.max(0, roundCurrency(subtotalAfterDiscount - appliedWalletRedeem, 2));
  const projectedMonthlyPurchases = roundCurrency(priorStats.eligiblePurchaseTotal + subtotalAfterDiscount, 2);
  const projectedSlabInfo = resolveQualifyingSlab(projectedMonthlyPurchases, config, saleYmd);
  const crossedHigherSlab = Boolean(
    projectedSlabInfo.currentSlab &&
      projectedSlabInfo.currentSlab.slabId !== priorStats.currentSlab?.slabId
  );

  return {
    eligible: true,
    monthKey,
    priorMonthlyPurchases: priorStats.eligiblePurchaseTotal,
    grossAmount,
    invoiceDiscountPct: discountPct,
    invoiceDiscountAmount,
    subtotalAfterDiscount,
    requestedWalletRedeem,
    appliedWalletRedeem,
    maxAllowedWalletRedeem,
    finalNetPayable,
    totalCostBasis,
    minProtectedRevenue,
    marginProtected,
    ...(walletRejectedReason ? { walletRejectedReason } : {}),
    appliedSlabId: priorStats.currentSlab?.slabId || '',
    appliedSlabLabel: priorStats.currentSlab?.label || 'Below Tier 1',
    projectedMonthlyPurchases,
    projectedSlab: projectedSlabInfo.currentSlab,
    projectedNextSlab: projectedSlabInfo.nextSlab,
    projectedAmountToNextSlab: projectedSlabInfo.amountToNextSlab,
    crossedHigherSlab,
  };
}

export interface MonthlyPerformanceRow {
  monthKey: string;
  mechanicUserId: string;
  mechanicName: string;
  username: string;
  phone: string;
  monthlyPurchases: number;
  invoiceCount: number;
  slabId: string;
  slabLabel: string;
  invoiceDiscountPct: number;
  invoiceDiscountGiven: number;
  monthEndRewardPct: number;
  monthEndRewardAmount: number;
  walletBalance: number;
  approvalStatus: MonthlyApprovalStatus;
  settlementMethod?: SettlementMethod;
  creditNoteNumber?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export function buildOwnerMonthlyLoyaltyTable(
  store: LoyaltyStoreSlice,
  monthKey: string
): {
  rows: MonthlyPerformanceRow[];
  summary: {
    totalMechanics: number;
    qualifiedMechanics: number;
    totalMonthlyPurchases: number;
    totalInvoiceDiscounts: number;
    totalPendingRewards: number;
    totalApprovedAndSettledRewards: number;
    totalActiveWalletLiability: number;
    pendingRedemptionRequests: number;
  };
} {
  const mechanics = store.USERS.filter((u) => u.Role === 'MECHANIC');
  const approvals = Array.isArray(store.MECHANIC_REWARD_APPROVALS)
    ? store.MECHANIC_REWARD_APPROVALS
    : [];

  const rows: MonthlyPerformanceRow[] = [];
  let qualifiedMechanics = 0;
  let totalMonthlyPurchases = 0;
  let totalInvoiceDiscounts = 0;
  let totalPendingRewards = 0;
  let totalApprovedAndSettledRewards = 0;
  let totalActiveWalletLiability = 0;

  for (const mech of mechanics) {
    const stats = getMechanicMonthlyEligibleStats(store, mech.User_ID, monthKey);
    const wallet = computeMechanicWalletSnapshot(store, mech.User_ID);
    const approvalKey = `${mech.User_ID}:${monthKey}`;
    const approval = approvals.find((a) => a.approvalKey === approvalKey);

    const rewardAmount =
      approval && (approval.approvalStatus === 'SETTLED' || approval.approvalStatus === 'APPROVED')
        ? approval.estimatedRewardAmount
        : approval?.approvalStatus === 'REJECTED'
          ? 0
          : stats.estimatedMonthEndReward;

    const approvalStatus: MonthlyApprovalStatus = approval?.approvalStatus || 'PENDING';
    if (stats.currentSlab || stats.eligiblePurchaseTotal > 0) {
      qualifiedMechanics += stats.currentSlab ? 1 : 0;
    }

    totalMonthlyPurchases = roundCurrency(totalMonthlyPurchases + stats.eligiblePurchaseTotal, 2);
    totalInvoiceDiscounts = roundCurrency(totalInvoiceDiscounts + stats.totalInvoiceDiscounts, 2);
    totalActiveWalletLiability = roundCurrency(totalActiveWalletLiability + wallet.availableBalance, 2);

    if (approvalStatus === 'PENDING' && rewardAmount > 0) {
      totalPendingRewards = roundCurrency(totalPendingRewards + rewardAmount, 2);
    } else if (approvalStatus === 'APPROVED' || approvalStatus === 'SETTLED') {
      totalApprovedAndSettledRewards = roundCurrency(totalApprovedAndSettledRewards + rewardAmount, 2);
    }

    rows.push({
      monthKey,
      mechanicUserId: mech.User_ID,
      mechanicName: mech.Full_Name,
      username: mech.Username,
      phone: mech.Phone || '',
      monthlyPurchases: stats.eligiblePurchaseTotal,
      invoiceCount: stats.invoiceCount,
      slabId: stats.currentSlab?.slabId || '',
      slabLabel: stats.currentSlab?.label || 'No Slab Reached',
      invoiceDiscountPct: stats.currentSlab?.invoiceDiscountPct ?? 0,
      invoiceDiscountGiven: stats.totalInvoiceDiscounts,
      monthEndRewardPct: stats.currentSlab?.monthEndRewardPct ?? 0,
      monthEndRewardAmount: rewardAmount,
      walletBalance: wallet.availableBalance,
      approvalStatus,
      ...(approval?.settlementMethod ? { settlementMethod: approval.settlementMethod } : {}),
      ...(approval?.creditNoteNumber ? { creditNoteNumber: approval.creditNoteNumber } : {}),
      ...(approval?.approvedBy ? { approvedBy: approval.approvedBy } : {}),
      ...(approval?.approvedAt ? { approvedAt: approval.approvedAt } : {}),
    });
  }

  rows.sort((a, b) => b.monthlyPurchases - a.monthlyPurchases);

  const pendingRedemptionRequests = (Array.isArray(store.MECHANIC_REWARD_LEDGER)
    ? store.MECHANIC_REWARD_LEDGER
    : []
  ).filter((e) => e.entryType === 'WALLET_REDEMPTION' && e.status === 'PENDING_APPROVAL').length;

  return {
    rows,
    summary: {
      totalMechanics: mechanics.length,
      qualifiedMechanics,
      totalMonthlyPurchases,
      totalInvoiceDiscounts,
      totalPendingRewards,
      totalApprovedAndSettledRewards,
      totalActiveWalletLiability,
      pendingRedemptionRequests,
    },
  };
}
