export type AppScreen =
  | 'home'
  | 'customer'
  | 'login-customer'
  | 'login-mechanic'
  | 'login-management'
  | 'login-staff'
  | 'mechanic'
  | 'owner'
  | 'admin'
  | 'staff'
  | 'setup-code'
  | 'unsubscribe';

export interface UserSession {
  token?: string;
  csrfToken?: string;
  userId: string;
  username: string;
  fullName: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  customerCode?: string;
  staffCode?: string;
}

export interface CustomerProduct {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  mrp: number;
  retailPrice: number;
  availableQty: number;
  availabilityStatus: string;
  imageUrl?: string;
  pricingVersion?: number;
  lastPriceUpdatedAt?: string;
}

export interface MechanicProduct {
  productId: string;
  productName: string;
  sku: string;
  category: string;
  mrp: number;
  retailPrice?: number;
  mechanicPrice: number;
  mechanicPriceMissing?: boolean;
  currentStock: number;
  availabilityStatus: string;
  imageUrl?: string;
  pricingVersion?: number;
  lastPriceUpdatedAt?: string;
}

export interface OwnerProduct {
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
  Image_URL?: string;
  Zoho_Item_ID?: string;
  Pricing_Version?: number;
  Last_Price_Updated_At?: string;
}

export type BulkChannelStatus = 'pending' | 'success' | 'failed';

export interface BulkCategoryChannelOutcome {
  status: BulkChannelStatus;
  message?: string;
}

export interface BulkCategoryItemResult {
  productId: string;
  productName: string;
  sku: string;
  previousCategory: string;
  targetCategory: string;
  kms: BulkCategoryChannelOutcome;
  googleSheets: BulkCategoryChannelOutcome;
}

export interface DashboardSummary {
  totalProducts: number;
  totalUnits: number;
  lowStockCount: number;
  stockCostValue: number;
  stockRetailValue: number;
  dailySales: number;
  monthlySales: number;
  yearlySales: number;
  totalPurchasesAmount: number;
  totalPurchasesCount: number;
  totalSalesCount: number;
}

export type BatteryStockStatus = 'IN_STOCK' | 'SOLD';

export type BatterySerialAuditAction =
  | 'PURCHASE_ADDED'
  | 'SOLD'
  | 'SALE_CANCELLED_RESTORED'
  | 'WARRANTY_UPDATED'
  | 'PURCHASE_DELETED';

export interface BatterySerialRecord {
  Serial_ID: string;
  Product_ID: string;
  SKU: string;
  Product_Name: string;
  Brand: string;
  Serial_Number: string;
  Purchase_ID: string;
  Purchase_Invoice_Number: string;
  Purchase_Date: string;
  Supplier: string;
  Purchase_Price: number;
  Stock_Status: BatteryStockStatus;
  Warranty_Months?: number;
  Warranty_Start_Date?: string;
  Warranty_Expiry_Date?: string;
  Sale_ID?: string;
  Sale_Invoice_Number?: string;
  Sale_Date?: string;
  Customer_Name?: string;
  Customer_Mobile?: string;
  Notes?: string;
  Created_At: string;
  Updated_At: string;
}

export interface BatterySerialAuditRecord {
  Audit_ID: string;
  Serial_ID: string;
  Serial_Number: string;
  Product_ID: string;
  SKU: string;
  Action: BatterySerialAuditAction;
  Status_Before?: BatteryStockStatus | 'NONE';
  Status_After: BatteryStockStatus | 'DELETED';
  Reference_ID?: string;
  Invoice_No?: string;
  Party_Name?: string;
  Party_Mobile?: string;
  Warranty_Months?: number;
  Warranty_Expiry_Date?: string;
  Details: string;
  Performed_By: string;
  Created_At: string;
}

export interface PurchaseRecord {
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
  Warranty_Months?: number;
  Notes: string;
  Entered_By: string;
  Updated_At?: string;
  Updated_By?: string;
}

export interface PointsRules {
  customerPointsPer100: number;
  mechanicPointsPer100: number;
  pointValueInr: number;
}

export interface MechanicPointsSummary {
  buyerUserId: string;
  buyerName: string;
  username?: string;
  customerCode?: string;
  ordersCount: number;
  totalSpend: number;
  pointsEarned: number;
  rewardValueInr: number;
}

export interface PointsSummary {
  totalCustomerPoints: number;
  totalCustomerSpend: number;
  totalCustomerOrders: number;
  totalMechanicPoints: number;
  totalMechanicSpend: number;
  totalMechanicOrders: number;
  mechanicBreakdown: MechanicPointsSummary[];
  customerBreakdown?: MechanicPointsSummary[];
}

export type SaleStatus = 'FINALIZED' | 'DRAFT' | 'CANCELLED';

export interface SaleRecord {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Status?: SaleStatus;
  Buyer_Type: 'CUSTOMER' | 'MECHANIC';
  Buyer_Name: string;
  Buyer_User_ID: string;
  Buyer_Phone?: string;
  Gross_Amount?: number;
  Taxable_Amount?: number;
  Gst_Rate?: number;
  Gst_Amount?: number;
  Manual_Discount_Amount?: number;
  Invoice_Discount_Pct?: number;
  Invoice_Discount_Amount?: number;
  Wallet_Redeemed_Amount?: number;
  Return_Adjustment_Amount?: number;
  Applied_Slab_Id?: string;
  Applied_Slab_Label?: string;
  Is_Test_Invoice?: boolean;
  Subtotal: number;
  Total_Amount: number;
  Points_Earned?: number;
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
  Updated_At?: string;
  Updated_By?: string;
}

export interface SaleItemRecord {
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

export interface StockMovementRecord {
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

export interface SafeUser {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  Customer_Code?: string;
  Vehicle_Model?: string;
  Email?: string;
  Address?: string;
  Phone_Verified?: boolean;
  Last_Login_At?: string;
  Active: boolean;
  Created_At: string;
  Updated_At?: string;
}

export interface OrderRequestItem {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Quantity: number;
  Unit_Price: number;
  Line_Total: number;
}

export type OrderStatus =
  | 'NEW'
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'READY_FOR_DELIVERY'
  | 'COMPLETED'
  | 'CANCELLED';

export interface OrderRequestRecord {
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
  Status: OrderStatus;
  Staff_User_ID?: string;
  Staff_Code?: string;
  Staff_Name?: string;
  Updated_At?: string;
}

export interface CustomerSearchLeadRecord {
  Lead_ID: string;
  Date: string;
  Customer_Name: string;
  Contact_Phone: string;
  Search_Query: string;
  Category: string;
  Match_Count: number;
}

export interface CustomerLedgerItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface CustomerLedgerTransaction {
  saleId: string;
  invoiceNo: string;
  date: string;
  buyerName: string;
  paymentMode: string;
  subtotal: number;
  totalAmount: number;
  pointsEarned: number;
  source: 'GOOGLE_SHEET' | 'LOCAL_STORE';
  items: CustomerLedgerItem[];
}

export interface CustomerLedgerOrder {
  orderId: string;
  orderNo: string;
  date: string;
  status: 'NEW' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  totalAmount: number;
  estimatedPoints: number;
  notes: string;
  itemsCount: number;
}

export interface CustomerLedgerResponse {
  ok: boolean;
  customer: {
    customerCode: string;
    fullName: string;
    phone: string;
  };
  source: 'google_sheet' | 'local_fallback' | 'local_only';
  sheetLinked: boolean;
  sheetNotice?: string;
  summary: {
    transactionCount: number;
    totalSpend: number;
    totalPointsEarned: number;
    rewardValueInr: number;
  };
  transactions: CustomerLedgerTransaction[];
  orders: CustomerLedgerOrder[];
}

export interface MechanicLedgerItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface MechanicLedgerTransaction {
  saleId: string;
  invoiceNo: string;
  date: string;
  buyerName: string;
  paymentMode: string;
  subtotal: number;
  totalAmount: number;
  pointsEarned: number;
  source: 'GOOGLE_SHEET' | 'LOCAL_STORE';
  items: MechanicLedgerItem[];
}

export interface MechanicLedgerOrder {
  orderId: string;
  orderNo: string;
  date: string;
  status: 'NEW' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
  totalAmount: number;
  estimatedPoints: number;
  notes: string;
  contactPhone?: string;
  searchQuery?: string;
  itemsCount: number;
  items?: MechanicLedgerItem[];
}

export interface MechanicLedgerResponse {
  ok: boolean;
  mechanic: {
    userId: string;
    username: string;
    fullName: string;
    phone: string;
  };
  source: 'google_sheet' | 'local_fallback' | 'local_only';
  sheetLinked: boolean;
  sheetNotice?: string;
  summary: {
    transactionCount: number;
    totalSpend: number;
    creditSpend: number;
    totalPointsEarned: number;
    rewardValueInr: number;
  };
  transactions: MechanicLedgerTransaction[];
  orders: MechanicLedgerOrder[];
}

export type AccountingVoucherType =
  | 'SALE'
  | 'PURCHASE'
  | 'CREDIT_SETTLEMENT'
  | 'INVOICE_DISCOUNT'
  | 'WALLET_CREDIT'
  | 'WALLET_REDEMPTION'
  | 'CREDIT_NOTE'
  | 'WALLET_ADJUSTMENT';

export interface DayBookEntry {
  id: string;
  date: string;
  voucherType: AccountingVoucherType;
  reference: string;
  partyName: string;
  mode: string;
  creditAmount: number;
  debitAmount: number;
  notes: string;
}

export interface AccountingSummaryResponse {
  ok: boolean;
  dayBook: DayBookEntry[];
  profitAndLoss: {
    grossSalesBeforeDiscount?: number;
    invoiceDiscountsAllowed?: number;
    netSalesAfterDiscount?: number;
    totalRevenue: number;
    cogs: number;
    grossProfit: number;
    grossMarginPct: number;
    totalPurchasesSpend: number;
    loyaltyLiability: number;
    loyaltyPointsLiability?: number;
    mechanicMonthEndRewardExpense?: number;
    pendingMonthEndRewardEstimate?: number;
    manualWalletAdjustmentExpense?: number;
    walletRedemptionsUsed?: number;
    creditNotesIssuedTotal?: number;
    netOperatingProfit: number;
  };
  balanceSheet: {
    assets: {
      cashAndBankReceipts: number;
      accountsReceivable: number;
      closingInventoryCost: number;
      closingInventoryRetail: number;
      totalAssets: number;
    };
    liabilitiesAndEquity: {
      loyaltyLiability: number;
      pointsLiability?: number;
      rewardWalletLiability?: number;
      creditNoteLiability?: number;
      pendingRewardLiability?: number;
      totalPurchasesRecorded: number;
      ownerCapitalAndRetained: number;
      totalLiabilitiesAndEquity: number;
    };
  };
}

export interface OverviewChartsResponse {
  ok: boolean;
  kpis: {
    todaySales: number;
    todaySalesCount: number;
    todayPurchase: number;
    todayPurchaseCount: number;
    todayGrossProfit: number;
    todayExpenses: number;
    todayNetProfit: number;
    totalProducts: number;
    totalUnits: number;
    stockCostValue: number;
    stockRetailValue: number;
    lowStockCount: number;
    totalCustomers: number;
    totalMechanics: number;
    pendingOrdersCount: number;
    newOrdersCount: number;
    pendingCreditTotal: number;
    pendingCreditCount: number;
    overallNetOperatingProfit: number;
  };
  charts: {
    dailySales: Array<{
      date: string;
      label: string;
      sales: number;
      purchases: number;
      grossProfit: number;
      expenses: number;
      netProfit: number;
    }>;
    monthlySales: Array<{
      monthKey: string;
      label: string;
      sales: number;
      purchases: number;
      grossProfit: number;
      netProfit: number;
    }>;
    categorySales: Array<{
      category: string;
      revenue: number;
      units: number;
    }>;
    stockDistribution: Array<{
      category: string;
      stockCostValue: number;
      stockRetailValue: number;
      units: number;
      productCount: number;
    }>;
  };
}

export type MasterAuditFieldKey =
  | 'skuId'
  | 'productName'
  | 'category'
  | 'brand'
  | 'mrp'
  | 'retailPrice'
  | 'mechanicPrice'
  | 'purchaseCost'
  | 'stockQuantity'
  | 'minimumStock'
  | 'status'
  | 'image';

export interface AuditProductSnapshot {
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

export interface MasterSyncAuditRow {
  sku: string;
  productId: string;
  productName: string;
  auditStatus: 'MATCHED' | 'MISMATCH' | 'MISSING';
  missingIn: Array<'KMS Local' | 'Google Sheets'>;
  mismatchFields: MasterAuditFieldKey[];
  kms: AuditProductSnapshot | null;
  googleSheets: AuditProductSnapshot | null;
}

export interface MasterSyncAuditResponse {
  ok: boolean;
  generatedAt: string;
  auditFields: Array<{ key: MasterAuditFieldKey; label: string }>;
  sources: {
    kmsLocal: { reachable: boolean; count: number };
    googleSheets: { configured: boolean; reachable: boolean; count: number; error: string | null };
  };
  summary: {
    totalUniqueProducts: number;
    matchedCount: number;
    mismatchCount: number;
    missingInKmsCount: number;
    missingInSheetsCount: number;
    fieldMismatchCounts: Record<MasterAuditFieldKey, number>;
  };
  rows: MasterSyncAuditRow[];
}

export interface CodeBundleFile {
  id: string;
  label: string;
  relPath: string;
  lang: string;
  content: string;
}

export interface MechanicCandidateMatch {
  productId: string;
  sku: string;
  productName: string;
  currentMechanicPrice: number | null;
}

export interface MechanicPriceUpdateItem {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  excelProductName: string;
  matchMethod: 'Product_ID' | 'SKU' | 'MANUAL_CONFIRM';
  currentMechanicPrice: number | null;
  newMechanicPrice: number;
  mrp: number;
  retailPrice: number;
  purchasePrice: number | null;
  status: 'ACTIVE' | 'INACTIVE';
}

export interface MechanicPriceDuplicateItem {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  mechanicPrice: number | null;
  reason: string;
  matchingProducts: MechanicCandidateMatch[];
}

export interface MechanicPriceUnmatchedItem {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  mechanicPrice: number | null;
  reason: string;
  candidateMatches: MechanicCandidateMatch[];
}

export interface MechanicPriceMissingItem {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  rawValue: string;
  reason: string;
}

export interface MechanicPriceImportPreviewResponse {
  ok: boolean;
  preview: true;
  fileName: string;
  usedAuthenticatedSheetRead: boolean;
  hasCachedOwnerAuth: boolean;
  totalSheetProducts: number;
  totalExcelRows: number;
  matchedCount: number;
  unmatchedCount: number;
  duplicateSkuConflicts: number;
  missingPricesCount: number;
  itemsToUpdateCount: number;
  itemsToUpdate: MechanicPriceUpdateItem[];
  unmatchedItems: MechanicPriceUnmatchedItem[];
  duplicateSkuItems: MechanicPriceDuplicateItem[];
  missingPriceItems: MechanicPriceMissingItem[];
  error?: string;
}

export interface MechanicPriceVerifiedResultRow {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  matchMethod: string;
  previousMechanicPrice: number | null;
  newMechanicPrice: number;
  verifiedSheetMechanicPrice: number | null;
  otherColumnsPreserved: boolean;
  status: 'UPDATED' | 'FAILED';
  message: string;
}

export interface MechanicPriceImportResultResponse {
  ok: boolean;
  preview: false;
  importId: string;
  createdAt: string;
  performedBy: string;
  fileName: string;
  updated: number;
  skipped: number;
  unmatched: number;
  failed: number;
  totalVerified: number;
  backupFileUrl?: string;
  localBackupFileName?: string;
  results: MechanicPriceVerifiedResultRow[];
  unmatchedItems: MechanicPriceUnmatchedItem[];
  duplicateSkuItems: MechanicPriceDuplicateItem[];
  missingPriceItems: MechanicPriceMissingItem[];
  backups: Array<{
    productId: string;
    sku: string;
    productName: string;
    previousMechanicPrice: number | null;
    newMechanicPrice: number;
  }>;
  message?: string;
  error?: string;
}

export type EnquiryStatus = 'NEW' | 'CONTACTED' | 'FOLLOW-UP' | 'CONVERTED' | 'CLOSED';

export interface VisitorAnalyticsData {
  totalVisits: number;
  uniqueVisitors: number;
  returningVisitors: number;
  firstTimeVisitors: number;
  uniqueReturningVisitors: number;
  uniqueFirstTimeVisitors: number;
  dailyVisits: number;
  dailyUnique: number;
  weeklyVisits: number;
  weeklyUnique: number;
  monthlyVisits: number;
  monthlyUnique: number;
  pageViews: Array<{ path: string; count: number }>;
  mostViewedProducts: Array<{ id: string; name: string; count: number }>;
  trafficSources: Record<string, number>;
  deviceTypes: Record<string, number>;
  locations: Array<{ label: string; country: string; city: string; count: number }>;
  dailyGraph: Array<{ date: string; count: number; unique: number }>;
}

export type SubscriptionStatus = 'SUBSCRIBED' | 'UNSUBSCRIBED' | 'NO_CONSENT';

export interface VisitorLeadRecord {
  Lead_ID: string;
  Name: string;
  Email: string;
  Mobile?: string;
  Marketing_Consent: boolean;
  Subscription_Status: SubscriptionStatus;
  Date_Registered: string;
  Unsubscribe_Date?: string;
  Consent_Updated_At?: string;
}

export interface LeadSummaryStats {
  total: number;
  subscribed: number;
  unsubscribed: number;
  noConsent: number;
  eligibleCampaignRecipients: number;
}

export type LeadConsentAuditAction =
  | 'SUBSCRIBED'
  | 'REGISTERED_NO_CONSENT'
  | 'DUPLICATE_IGNORED'
  | 'UNSUBSCRIBED_BY_TOKEN'
  | 'REVOKED_BY_OWNER';

export interface LeadConsentAuditRecord {
  Audit_ID: string;
  Lead_ID: string;
  Email: string;
  Action: LeadConsentAuditAction;
  Previous_Consent: boolean | null;
  New_Consent: boolean;
  Previous_Status: SubscriptionStatus | null;
  New_Status: SubscriptionStatus;
  Actor: string;
  Timestamp: string;
  Note?: string;
}

export interface CustomerEnquiryRecord {
  Enquiry_ID: string;
  Customer_Name: string;
  Business_Name?: string;
  Email: string;
  Mobile: string;
  Requirement: string;
  Message: string;
  Status: EnquiryStatus;
  Date: string;
  Updated_At?: string;
}

export type MarginSource = 'PRODUCT' | 'CATEGORY' | 'BRAND' | 'GLOBAL';

export type PricingCalculationMode = 'PERCENTAGE_MARGIN' | 'FIXED_MARKUP';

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
  ownerApprovalRequired: boolean;
  currencyPrecision: number;
  roundOffMode?: PriceRoundOffMode;
  categoryMargins: CategoryMarginRule[];
  brandMargins: BrandMarginRule[];
  productMargins: ProductMarginRule[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface PricingValidationIssue {
  code: string;
  severity: 'error' | 'warning';
  message: string;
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

export interface OldStockPreviewResponse {
  ok: boolean;
  source: 'google_sheets_owner' | 'google_sheets_merged_local' | 'local_mirror';
  usedAuthenticatedSheetRead: boolean;
  sheetWarning?: string;
  pricingVersion?: number;
  lastPriceUpdatedAt?: string;
  settings: PricingSettingsConfig;
  rows: OldStockPreviewRow[];
  summary: OldStockPreviewSummary;
  duplicateSkuMap: Record<string, string[]>;
  error?: string;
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

export interface PriceBatchBackupItem {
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

export interface PriceUpdateBatchRecord {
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
  backupRecords: PriceBatchBackupItem[];
  notes?: string;
  rolledBackAt?: string;
  rolledBackBy?: string;
}

export interface PriceHistoryAuditRecord {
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

export type LoyaltySettlementMethod = 'WALLET_CREDIT' | 'CREDIT_NOTE';
export type LoyaltyApprovalStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'SETTLED';

export interface MechanicLoyaltySlab {
  slabId: string;
  label: string;
  minPurchase: number;
  maxPurchase: number | null;
  invoiceDiscountPct: number;
  monthEndRewardPct: number;
  effectiveDate: string;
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
  entryType:
    | 'MONTHLY_REWARD_CREDIT'
    | 'WALLET_REDEMPTION'
    | 'MANUAL_ADJUSTMENT'
    | 'CREDIT_NOTE'
    | 'EXPIRY';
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

export interface MechanicRewardSettlementRecord {
  settlementId: string;
  idempotencyKey: string;
  monthKey: string;
  mechanicUserId: string;
  mechanicName: string;
  settlementMethod: LoyaltySettlementMethod;
  amount: number;
  creditNoteNumber?: string;
  gstTaxTreatment: string;
  status: 'SETTLED' | 'APPROVED' | 'REJECTED';
  approvedBy: string;
  approvedAt: string;
  notes?: string;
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

export interface MechanicPortalLoyaltyResponse {
  ok: boolean;
  monthKey: string;
  programEnabled: boolean;
  allowWalletWithInvoiceDiscount: boolean;
  minMarginFloorPct: number;
  slabs: MechanicLoyaltySlab[];
  summary: {
    monthlyPurchaseTotal: number;
    grossPurchaseTotal: number;
    invoiceCount: number;
    currentSlab: MechanicLoyaltySlab | null;
    nextSlab: MechanicLoyaltySlab | null;
    amountNeededForNextSlab: number;
    progressPct: number;
    currentDiscountPct: number;
    invoiceDiscountSavedThisMonth: number;
    monthEndRewardPct: number;
    pendingMonthEndReward: number;
    monthApprovalStatus: LoyaltyApprovalStatus;
    settlementMethod: LoyaltySettlementMethod | null;
    creditNoteNumber: string | null;
    approvedWalletBalance: number;
    spendableWalletBalance: number;
    pendingRedemptionAmount: number;
    nextExpiringAmount: number;
    nextExpiringAt: string | null;
  };
  wallet: MechanicWalletSnapshot;
  invoiceDiscounts: MechanicInvoiceDiscountRecord[];
}

export interface OwnerLoyaltyMonthlyRow {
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
  approvalStatus: LoyaltyApprovalStatus;
  settlementMethod?: LoyaltySettlementMethod;
  creditNoteNumber?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export interface OwnerLoyaltyDashboardResponse {
  ok: boolean;
  monthKey: string;
  config: MechanicLoyaltyConfig;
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
  rows: OwnerLoyaltyMonthlyRow[];
  pendingRedemptions: MechanicRewardLedgerRecord[];
  recentDiscounts: MechanicInvoiceDiscountRecord[];
  recentLedger: MechanicRewardLedgerRecord[];
  settlements: MechanicRewardSettlementRecord[];
}

export interface InvoiceLoyaltyPreview {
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

export type PublicHomeGroupKey =
  | 'amaron_batteries'
  | 'engine_oils'
  | 'two_wheeler_tyres';

export interface PublicHomeVisibilityConfig {
  enabled: boolean;
  hiddenGroups: PublicHomeGroupKey[];
  hiddenCategories: string[];
  hiddenBrands: string[];
  maxItemsPerGroup: number;
}

export interface PublicAvailabilityProduct {
  productName: string;
  brand: string;
  category: string;
  displayGroup: PublicHomeGroupKey;
  availabilityStatus: 'In Stock' | 'Low Stock' | 'Out of Stock';
  imageUrl: string;
}

export interface PublicHomeAvailabilityGroup {
  key: PublicHomeGroupKey;
  productCount: number;
  inStockCount: number;
  lowStockCount: number;
  outOfStockCount: number;
  brands: string[];
  categories: string[];
}

export interface PublicHomeAvailabilityResponse {
  ok: boolean;
  enabled: boolean;
  groups: PublicHomeAvailabilityGroup[];
  products: PublicAvailabilityProduct[];
  availableCategories: string[];
  availableBrands: string[];
}

export interface HomeOfferSlotItem {
  slot: 1 | 2;
  productId: string;
  active: boolean;
  offerTitle: string;
  offerDescription: string;
  offerBadge: string;
  offerPrice: number | null;
  discountText: string;
  startDate: string;
  expiryDate: string;
}

export type HomeOffersPublishStatus = 'DRAFT' | 'UNPUBLISHED' | 'PUBLISHED' | 'EXPIRED';

export interface HomeOffersConfig {
  enabled: boolean;
  publishStatus?: HomeOffersPublishStatus;
  offers: [HomeOfferSlotItem, HomeOfferSlotItem];
  publishedAt?: string;
  publishedBy?: string;
  unpublishedAt?: string;
  unpublishedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface OwnerHomeOfferProductOption {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand: string;
  MRP: number;
  Retail_Price: number;
  Current_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
}

export interface OwnerHomeOffersResponse {
  ok: boolean;
  todayIst: string;
  status: HomeOffersPublishStatus;
  config: HomeOffersConfig;
  products: OwnerHomeOfferProductOption[];
}

export interface PublicHomeOfferCard {
  slot: 1 | 2;
  productName: string;
  brand: string;
  category: string;
  imageUrl: string;
  offerTitle: string;
  offerDescription: string;
  offerBadge: string;
  offerPrice: number | null;
  originalMrp?: number | null;
  discountText: string;
  startDate: string;
  expiryDate: string;
}

export interface PublicHomeOffersResponse {
  ok: boolean;
  offers: PublicHomeOfferCard[];
}

export interface SpecialOfferItem {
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

export interface PublicSpecialOfferCard {
  offerId: string;
  productName: string;
  imageUrl: string;
  displayOrder: number;
}

export interface PublicSpecialOffersResponse {
  ok: boolean;
  offers: PublicSpecialOfferCard[];
}

export type SpecialOfferLeadStatus = 'New' | 'Contacted' | 'Completed';

export interface SpecialOfferLeadHistoryEntry {
  status: SpecialOfferLeadStatus;
  note: string;
  changedBy: string;
  changedAt: string;
}

export interface SpecialOfferLeadRecord {
  leadId: string;
  offerId: string | null;
  productId: string;
  productName: string;
  customerMobile: string;
  enquiryAt: string;
  leadStatus: SpecialOfferLeadStatus;
  source: string;
  statusNotes: string;
  statusHistory: SpecialOfferLeadHistoryEntry[];
  updatedBy: string;
}

export interface SpecialOfferLeadsSummary {
  total: number;
  newCount: number;
  contactedCount: number;
  completedCount: number;
}

export interface OwnerSpecialOffersResponse {
  ok: boolean;
  offers: SpecialOfferItem[];
  products: OwnerHomeOfferProductOption[];
  publishedCount: number;
  activeCount: number;
  isPublished: boolean;
  leadsSummary: SpecialOfferLeadsSummary;
}

export interface OwnerSpecialOfferLeadsResponse {
  ok: boolean;
  leads: SpecialOfferLeadRecord[];
  summary: SpecialOfferLeadsSummary;
}

export interface ExternalChannelDeliveryStatus {
  enabled: boolean;
  status: 'SENT' | 'NOT_CONFIGURED' | 'FAILED' | 'DISABLED';
  providerMessageId?: string;
  error?: string;
  attemptedAt?: string;
}

export interface OwnerNotificationRecord {
  notificationId: string;
  type: 'NEW_CUSTOMER_REGISTRATION';
  title: string;
  message: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  registeredAt: string;
  read: boolean;
  readAt?: string;
  externalDelivery: {
    whatsapp: ExternalChannelDeliveryStatus;
    sms: ExternalChannelDeliveryStatus;
  };
}

export interface OwnerNotificationPrefs {
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  ownerMobileNumber: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface OwnerNotificationsResponse {
  ok: boolean;
  notifications: OwnerNotificationRecord[];
  unreadCount: number;
  prefs: OwnerNotificationPrefs;
  providerStatus: {
    whatsappConfigured: boolean;
    whatsappOtpConfigured?: boolean;
    whatsappOtpProvider?: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
    smsConfigured: boolean;
    whatsappProvider: 'META_CLOUD_API' | null;
    smsProvider: 'TWILIO' | 'WEBHOOK' | null;
  };
}

export interface WhatsAppOtpLiveTestRecord {
  status: 'NOT_TESTED' | 'PASSED' | 'FAILED';
  testedAt?: string;
  testedBy?: string;
  provider?: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  mobileMasked?: string;
  providerMessageId?: string;
  error?: string;
}

export interface WhatsAppOtpStatusResponse {
  ok: boolean;
  configured: boolean;
  provider: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  apiVersion: string;
  templateLang: string;
  authButtonEnabled: boolean;
  runtimeEnv?: string;
  missingVariables?: string[];
  configError?: string | null;
  envChecks: {
    accessTokenSet: boolean;
    phoneNumberIdSet: boolean;
    otpTemplateNameSet: boolean;
    webhookUrlSet: boolean;
    webhookUrlValid?: boolean;
  };
  lastLiveTest: WhatsAppOtpLiveTestRecord;
}

export type CustomerVerificationStatus = 'UNVERIFIED' | 'VERIFIED' | 'REJECTED';

export interface CustomerVerificationAuditEntry {
  auditId: string;
  customerId: string;
  customerCode: string;
  customerName: string;
  customerPhone: string;
  action: 'REGISTERED_UNVERIFIED' | 'VERIFIED' | 'REJECTED';
  previousStatus?: CustomerVerificationStatus;
  newStatus: CustomerVerificationStatus;
  actorRole: 'CUSTOMER' | 'OWNER' | 'ADMIN';
  actorUsername: string;
  note?: string;
  createdAt: string;
}

export interface WhatsAppManualVerificationPayload {
  businessNumber: string;
  message: string;
  whatsappUrl: string;
  status: CustomerVerificationStatus;
}

export interface OwnerCustomerSummary {
  User_ID: string;
  Username: string;
  Customer_Code: string;
  Full_Name: string;
  Phone: string;
  Email: string;
  Address: string;
  Vehicle_Model: string;
  Phone_Verified: boolean;
  Verification_Status: CustomerVerificationStatus;
  Verified_At?: string;
  Verified_By?: string;
  Rejected_At?: string;
  Rejected_Reason?: string;
  Active: boolean;
  Created_At: string;
  Last_Login_At: string;
  ordersCount: number;
  totalSpend: number;
  pointsEarned: number;
  orderRequestsCount: number;
  lastPurchaseAt: string;
}

export interface OwnerCustomerInvoiceItem {
  productId: string;
  productName: string;
  sku: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
}

export interface OwnerCustomerInvoice {
  saleId: string;
  invoiceNo: string;
  date: string;
  paymentMode: string;
  subtotal: number;
  totalAmount: number;
  pointsEarned: number;
  items: OwnerCustomerInvoiceItem[];
}

export interface OwnerCustomerDetailResponse {
  ok: boolean;
  customer: OwnerCustomerSummary;
  invoices: OwnerCustomerInvoice[];
  orderRequests: OrderRequestRecord[];
  notifications: OwnerNotificationRecord[];
  verificationAudit?: CustomerVerificationAuditEntry[];
}

/* ---------- STAFF MANAGEMENT, STAFF LOGIN, SALES & ORDERS ---------- */

export interface StaffProfile {
  User_ID: string;
  Staff_Code: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Email: string;
  Address: string;
  Joining_Date: string;
  Designation: string;
  Role: 'STAFF';
  Active: boolean;
  Created_At: string;
  Updated_At?: string;
  Last_Login_At?: string;
  ordersCount?: number;
  pendingOrdersCount?: number;
  completedOrdersCount?: number;
  invoicesCount?: number;
  totalSales?: number;
}

export interface StaffProduct {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand: string;
  MRP: number;
  Retail_Price: number;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: string;
  Availability: string;
  Image_URL: string;
  Gst_Rate?: number;
}

export interface StaffCustomerOption {
  User_ID: string;
  Customer_Code: string;
  Full_Name: string;
  Phone: string;
  Email?: string;
  Address?: string;
  Verification_Status: CustomerVerificationStatus;
  Active: boolean;
  Created_At: string;
}

export interface StaffDashboardKpis {
  todaySales: number;
  todayInvoiceCount: number;
  todayOrders: number;
  pendingOrders: number;
  monthlySales: number;
  monthlyOrderCount: number;
  incentivesEnabled: boolean;
  approvedIncentivesTotal: number;
}

export interface StaffPerformanceRow {
  staffUserId: string;
  staffCode: string;
  staffName: string;
  username: string;
  active: boolean;
  ordersCount: number;
  pendingOrdersCount: number;
  completedOrdersCount: number;
  cancelledOrdersCount: number;
  invoicesCount: number;
  totalSales: number;
}

export interface StaffIncentiveConfig {
  enabled: boolean;
  fixedPerInvoice: number;
  salesPercent: number;
  monthlySalesTarget: number;
  targetAchievementBonus: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface StaffIncentivePayoutRecord {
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
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
  approvedBy?: string;
  approvedAt?: string;
  notes?: string;
  updatedAt?: string;
}

export interface StaffIncentiveSummaryRow {
  monthKey: string;
  staffUserId: string;
  staffCode: string;
  staffName: string;
  invoiceCount: number;
  totalSales: number;
  fixedAmount: number;
  percentAmount: number;
  targetAchieved: boolean;
  targetBonusAmount: number;
  totalIncentiveAmount: number;
  approvalStatus: 'NOT_REQUESTED' | 'PENDING' | 'APPROVED' | 'REJECTED' | 'PAID';
  approvalId?: string;
  approvedBy?: string;
  approvedAt?: string;
}

