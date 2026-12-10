export type AppScreen =
  | 'home'
  | 'customer'
  | 'login-mechanic'
  | 'login-owner'
  | 'mechanic'
  | 'owner'
  | 'setup-code';

export interface UserSession {
  token?: string;
  csrfToken?: string;
  userId: string;
  username: string;
  fullName: string;
  role: 'OWNER' | 'MECHANIC' | 'CUSTOMER';
  customerCode?: string;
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
  zohoItemId?: string;
  kms: BulkCategoryChannelOutcome;
  googleSheets: BulkCategoryChannelOutcome;
  zohoBooks: BulkCategoryChannelOutcome;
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

export interface PurchaseRecord {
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

export interface SaleRecord {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Buyer_Type: 'CUSTOMER' | 'MECHANIC';
  Buyer_Name: string;
  Buyer_User_ID: string;
  Buyer_Phone?: string;
  Subtotal: number;
  Total_Amount: number;
  Points_Earned?: number;
  Payment_Mode: string;
  Credit_Status?: 'PENDING' | 'PAID';
  Credit_Paid_At?: string;
  Credit_Settled_Mode?: 'CASH' | 'UPI';
  Entered_By: string;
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
  Role: 'OWNER' | 'MECHANIC' | 'CUSTOMER';
  Customer_Code?: string;
  Vehicle_Model?: string;
  Active: boolean;
  Created_At: string;
}

export interface OrderRequestItem {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Quantity: number;
  Unit_Price: number;
  Line_Total: number;
}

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
  Total_Amount: number;
  Estimated_Points: number;
  Status: 'NEW' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED';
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

export interface DayBookEntry {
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

export interface AccountingSummaryResponse {
  ok: boolean;
  dayBook: DayBookEntry[];
  profitAndLoss: {
    totalRevenue: number;
    cogs: number;
    grossProfit: number;
    grossMarginPct: number;
    totalPurchasesSpend: number;
    loyaltyLiability: number;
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
      totalPurchasesRecorded: number;
      ownerCapitalAndRetained: number;
      totalLiabilitiesAndEquity: number;
    };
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

export interface MasterSyncAuditRow {
  sku: string;
  productId: string;
  productName: string;
  auditStatus: 'MATCHED' | 'MISMATCH' | 'MISSING';
  missingIn: Array<'KMS Local' | 'Google Sheets' | 'Zoho Books'>;
  mismatchFields: MasterAuditFieldKey[];
  kms: AuditProductSnapshot | null;
  googleSheets: AuditProductSnapshot | null;
  zohoBooks: AuditProductSnapshot | null;
}

export interface MasterSyncAuditResponse {
  ok: boolean;
  generatedAt: string;
  auditFields: Array<{ key: MasterAuditFieldKey; label: string }>;
  sources: {
    kmsLocal: { reachable: boolean; count: number };
    googleSheets: { configured: boolean; reachable: boolean; count: number; error: string | null };
    zohoBooks: { connected: boolean; reachable: boolean; count: number; error: string | null };
  };
  summary: {
    totalUniqueProducts: number;
    matchedCount: number;
    mismatchCount: number;
    missingInKmsCount: number;
    missingInSheetsCount: number;
    missingInZohoCount: number;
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

export interface ZohoApprovedImportFields {
  retailPrice: boolean;
  mechanicPrice: boolean;
  purchasePrice: boolean;
  currentStock: boolean;
  minimumStock: boolean;
  imageUrl: boolean;
}

export type ZohoProtectedFieldKey = keyof ZohoApprovedImportFields;

export interface ZohoPullPreviewRow {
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
  protectedDiffFields: ZohoProtectedFieldKey[];
}

export interface ZohoPullPreviewResponse {
  ok: boolean;
  error?: string;
  preview?: {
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
    protectedDiffCounts: Record<ZohoProtectedFieldKey, number>;
    approvedFields: ZohoApprovedImportFields;
    rows: ZohoPullPreviewRow[];
  };
}

export interface ZohoPushIssue {
  productId: string;
  sku: string;
  productName: string;
  reason: string;
  httpStatus?: number;
  zohoCode?: number;
}

export interface ZohoPushSyncedEntry {
  productId: string;
  sku: string;
  productName: string;
  zohoItemId: string;
  action: 'CREATED' | 'UPDATED';
  matchedBy: 'Zoho_Item_ID' | 'SKU' | 'NEW';
}

export interface ZohoPushResult {
  ok: boolean;
  organizationId?: string;
  source?: string;
  ownerAuthLoaded?: boolean;
  pagesFetched?: number;
  totalProducts?: number;
  batchStart?: number;
  batchCount?: number;
  nextOffset?: number | null;
  hasMore?: boolean;
  created: number;
  updated: number;
  skipped: number;
  failed: number;
  skippedItems?: ZohoPushIssue[];
  failedItems?: ZohoPushIssue[];
  syncedItems?: ZohoPushSyncedEntry[];
  notice?: string;
  errorCode?: string;
  httpStatus?: number;
  zohoCode?: number;
  error?: string;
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
