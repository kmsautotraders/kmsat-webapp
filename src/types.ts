export type AppScreen =
  | 'home'
  | 'customer'
  | 'login-mechanic'
  | 'login-owner'
  | 'mechanic'
  | 'owner'
  | 'setup-code';

export interface UserSession {
  token: string;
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
  mechanicPrice: number;
  currentStock: number;
  availabilityStatus: string;
  imageUrl?: string;
}

export interface OwnerProduct {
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

export interface CodeBundleFile {
  id: string;
  label: string;
  relPath: string;
  lang: string;
  content: string;
}
