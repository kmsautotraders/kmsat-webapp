export type StaffOrderStatus =
  | 'NEW'
  | 'PENDING'
  | 'CONFIRMED'
  | 'PROCESSING'
  | 'READY_FOR_DELIVERY'
  | 'COMPLETED'
  | 'CANCELLED';

export const ALLOWED_STAFF_ORDER_STATUSES: ReadonlyArray<StaffOrderStatus> = [
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'READY_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
];

export const ACTIVE_PENDING_ORDER_STATUSES: ReadonlySet<string> = new Set([
  'NEW',
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'READY_FOR_DELIVERY',
]);

export interface StaffIncentiveConfigShape {
  enabled: boolean;
  fixedPerInvoice: number;
  salesPercent: number;
  monthlySalesTarget: number;
  targetAchievementBonus: number;
  updatedBy?: string;
  updatedAt?: string;
}

export interface StaffIncentiveApprovalShape {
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

export interface StoreSequenceMap {
  STAFF?: number;
  ORDER?: number;
}

export const DEFAULT_STAFF_INCENTIVE_CONFIG: StaffIncentiveConfigShape = {
  enabled: false,
  fixedPerInvoice: 0,
  salesPercent: 0,
  monthlySalesTarget: 0,
  targetAchievementBonus: 0,
};

export function normalizeStaffIncentiveConfig(raw?: Partial<StaffIncentiveConfigShape> | null): StaffIncentiveConfigShape {
  const safeNum = (v: unknown, max = 10_000_000): number => {
    const n = Number(v);
    if (!Number.isFinite(n) || n < 0) return 0;
    return Number(Math.min(max, n).toFixed(2));
  };
  return {
    enabled: Boolean(raw?.enabled),
    fixedPerInvoice: safeNum(raw?.fixedPerInvoice, 100_000),
    salesPercent: safeNum(raw?.salesPercent, 100),
    monthlySalesTarget: safeNum(raw?.monthlySalesTarget, 100_000_000),
    targetAchievementBonus: safeNum(raw?.targetAchievementBonus, 1_000_000),
    ...(raw?.updatedBy ? { updatedBy: String(raw.updatedBy) } : {}),
    ...(raw?.updatedAt ? { updatedAt: String(raw.updatedAt) } : {}),
  };
}

export function formatStaffCode(seq: number): string {
  const safe = Math.max(1, Math.floor(seq));
  return `KMS-ST-${String(safe).padStart(3, '0')}`;
}

export function formatOrderCode(seq: number): string {
  const safe = Math.max(1, Math.floor(seq));
  return `KMS-ORD-${String(safe).padStart(6, '0')}`;
}

export function extractMaxStaffSequence(
  users: Array<{ Staff_Code?: string }>,
  persistedCounter = 0
): number {
  let maxVal = Math.max(0, Math.floor(Number(persistedCounter) || 0));
  for (const u of users) {
    const code = String(u.Staff_Code || '').trim().toUpperCase();
    const match = /^KMS-ST-(\d+)$/.exec(code);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxVal) maxVal = n;
    }
  }
  return maxVal;
}

export function extractMaxOrderSequence(
  orders: Array<{ Order_No?: string; Order_ID?: string }>,
  persistedCounter = 0
): number {
  let maxVal = Math.max(0, Math.floor(Number(persistedCounter) || 0));
  for (const o of orders) {
    const no = String(o.Order_No || o.Order_ID || '').trim().toUpperCase();
    const match = /^KMS-ORD-(\d+)$/.exec(no);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxVal) maxVal = n;
    }
  }
  return maxVal;
}

export interface StaffSafeUserInput {
  User_ID: string;
  Staff_Code?: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Email?: string;
  Address?: string;
  Joining_Date?: string;
  Designation?: string;
  Role: string;
  Active: boolean;
  Created_At: string;
  Updated_At?: string;
  Last_Login_At?: string;
}

export function toSafeStaffProfile(u: StaffSafeUserInput) {
  return {
    User_ID: u.User_ID,
    Staff_Code: u.Staff_Code || '',
    Username: u.Username,
    Full_Name: u.Full_Name,
    Phone: u.Phone || '',
    Email: u.Email || '',
    Address: u.Address || '',
    Joining_Date: u.Joining_Date || '',
    Designation: u.Designation || '',
    Role: 'STAFF' as const,
    Active: u.Active !== false,
    Created_At: u.Created_At || '',
    Updated_At: u.Updated_At || '',
    Last_Login_At: u.Last_Login_At || '',
  };
}

export function toSafeStaffProduct(
  p: {
    Product_ID: string;
    Product_Name: string;
    SKU: string;
    Category: string;
    Brand?: string;
    MRP: number;
    Retail_Price: number;
    Current_Stock: number;
    Minimum_Stock?: number;
    Status: string;
    Image_URL?: string;
    Gst_Rate?: number;
  },
  availability: string
) {
  // Explicitly allowlist non-confidential columns only.
  // NEVER include Purchase_Price, Mechanic_Price, cost, margin, or profit.
  return {
    Product_ID: p.Product_ID,
    Product_Name: p.Product_Name,
    SKU: p.SKU,
    Category: p.Category,
    Brand: p.Brand || '',
    MRP: Number(p.MRP || 0),
    Retail_Price: Number(p.Retail_Price || 0),
    Current_Stock: Number(p.Current_Stock || 0),
    Minimum_Stock: Number(p.Minimum_Stock ?? 0),
    Status: p.Status,
    Availability: availability,
    Image_URL: p.Image_URL || '',
    ...(Number.isFinite(Number(p.Gst_Rate)) ? { Gst_Rate: Number(p.Gst_Rate) } : {}),
  };
}

export function toSafeStaffSale(sale: {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Status?: string;
  Buyer_Type: string;
  Buyer_Name: string;
  Buyer_User_ID: string;
  Buyer_Phone?: string;
  Customer_Code?: string;
  Subtotal: number;
  Gst_Amount?: number;
  Gst_Enabled?: boolean;
  Total_Amount: number;
  Points_Earned?: number;
  Payment_Mode: string;
  Credit_Status?: string;
  Entered_By: string;
  Staff_User_ID?: string;
  Staff_Code?: string;
  Staff_Name?: string;
}) {
  return {
    Sale_ID: sale.Sale_ID,
    Date: sale.Date,
    Invoice_No: sale.Invoice_No,
    Status: sale.Status || 'FINALIZED',
    Buyer_Type: sale.Buyer_Type,
    Buyer_Name: sale.Buyer_Name,
    Buyer_User_ID: sale.Buyer_User_ID,
    Buyer_Phone: sale.Buyer_Phone || '',
    Customer_Code: sale.Customer_Code || '',
    Subtotal: Number(sale.Subtotal || 0),
    Gst_Amount: Number(sale.Gst_Amount || 0),
    Gst_Enabled: Boolean(sale.Gst_Enabled || Number(sale.Gst_Amount || 0) > 0),
    Total_Amount: Number(sale.Total_Amount || 0),
    Points_Earned: Number(sale.Points_Earned || 0),
    Payment_Mode: sale.Payment_Mode,
    ...(sale.Credit_Status ? { Credit_Status: sale.Credit_Status } : {}),
    Entered_By: sale.Entered_By,
    Staff_User_ID: sale.Staff_User_ID || '',
    Staff_Code: sale.Staff_Code || '',
    Staff_Name: sale.Staff_Name || '',
  };
}

export function matchesDateRangeFilter(
  isoDate: string | undefined,
  opts: {
    preset?: string;
    date?: string;
    month?: string;
    year?: string;
    from?: string;
    to?: string;
    now?: Date;
  }
): boolean {
  const dateYmd = String(isoDate || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateYmd)) return false;

  const now = opts.now ?? new Date();
  const todayYmd = now.toISOString().slice(0, 10);

  if (opts.date && /^\d{4}-\d{2}-\d{2}$/.test(opts.date)) {
    return dateYmd === opts.date;
  }
  if (opts.month && /^\d{4}-\d{2}$/.test(opts.month)) {
    return dateYmd.startsWith(opts.month);
  }
  if (opts.year && /^\d{4}$/.test(opts.year)) {
    return dateYmd.startsWith(opts.year);
  }

  const preset = String(opts.preset || '').trim().toLowerCase();
  if (preset === 'today') {
    return dateYmd === todayYmd;
  }
  if (preset === 'yesterday') {
    const y = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 1));
    return dateYmd === y.toISOString().slice(0, 10);
  }
  if (preset === 'week' || preset === 'this_week') {
    const day = now.getUTCDay(); // 0 = Sun
    const diffToMon = (day + 6) % 7;
    const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - diffToMon));
    return dateYmd >= start.toISOString().slice(0, 10) && dateYmd <= todayYmd;
  }
  if (preset === 'month' || preset === 'this_month') {
    return dateYmd.startsWith(todayYmd.slice(0, 7));
  }

  if (opts.from && /^\d{4}-\d{2}-\d{2}$/.test(opts.from) && dateYmd < opts.from) {
    return false;
  }
  if (opts.to && /^\d{4}-\d{2}-\d{2}$/.test(opts.to) && dateYmd > opts.to) {
    return false;
  }
  return true;
}

export function isStaffResponsibleForSale(
  sale: { Staff_User_ID?: string; Entered_By?: string },
  staff: { User_ID: string; Username: string }
): boolean {
  if (sale.Staff_User_ID) return sale.Staff_User_ID === staff.User_ID;
  return false;
}

export function isStaffResponsibleForOrder(
  order: { Staff_User_ID?: string },
  staff: { User_ID: string }
): boolean {
  return Boolean(order.Staff_User_ID && order.Staff_User_ID === staff.User_ID);
}

export function computeStaffIncentiveForRow(
  config: StaffIncentiveConfigShape,
  invoiceCount: number,
  totalSales: number
): {
  fixedAmount: number;
  percentAmount: number;
  targetAchieved: boolean;
  targetBonusAmount: number;
  totalIncentiveAmount: number;
} {
  if (!config.enabled) {
    return {
      fixedAmount: 0,
      percentAmount: 0,
      targetAchieved: false,
      targetBonusAmount: 0,
      totalIncentiveAmount: 0,
    };
  }
  const safeCount = Math.max(0, Math.floor(invoiceCount));
  const safeSales = Math.max(0, Number(totalSales) || 0);
  const fixedAmount = Number((safeCount * config.fixedPerInvoice).toFixed(2));
  const percentAmount = Number(((safeSales * config.salesPercent) / 100).toFixed(2));
  const targetAchieved = config.monthlySalesTarget > 0 && safeSales >= config.monthlySalesTarget;
  const targetBonusAmount = targetAchieved ? Number(config.targetAchievementBonus.toFixed(2)) : 0;
  const totalIncentiveAmount = Number((fixedAmount + percentAmount + targetBonusAmount).toFixed(2));
  return {
    fixedAmount,
    percentAmount,
    targetAchieved,
    targetBonusAmount,
    totalIncentiveAmount,
  };
}

export function csvCell(value: unknown): string {
  let str = String(value ?? '');
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function buildStaffReportsCsv(
  rows: Array<{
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
  }>
): string {
  const header = [
    'Staff ID',
    'Staff Name',
    'Username',
    'Status',
    'Orders Created',
    'Pending Orders',
    'Completed Orders',
    'Cancelled Orders',
    'Finalized Invoices',
    'Total Finalized Sales (INR)',
  ]
    .map(csvCell)
    .join(',');

  const lines = rows.map((r) =>
    [
      r.staffCode,
      r.staffName,
      r.username,
      r.active ? 'Active' : 'Inactive',
      r.ordersCount,
      r.pendingOrdersCount,
      r.completedOrdersCount,
      r.cancelledOrdersCount,
      r.invoicesCount,
      r.totalSales.toFixed(2),
    ]
      .map(csvCell)
      .join(',')
  );

  return [header, ...lines].join('\r\n');
}
