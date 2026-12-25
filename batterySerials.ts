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

export type WarrantyHealthStatus =
  | 'NOT_ACTIVATED'
  | 'NO_WARRANTY'
  | 'ACTIVE'
  | 'EXPIRING_SOON'
  | 'EXPIRED';

const BATTERY_WORD_REGEX = /\bbatter(?:y|ies)\b/i;
const BATTERY_ACCESSORY_EXCLUSION_REGEX =
  /\b(clamp|clamps|tray|trays|cable|cables|terminal|terminals|acid|distilled|water|charger|chargers|tester|testers|strap|straps|cover|covers|holder|holders|box|boxes|lead|leads|wire|wires|bolt|bolts|nut|nuts|bracket|brackets|spacer|spacers|hydrometer|boot|boots|sleeve|sleeves|kit)\b/i;

export function isBatteryProduct(product: {
  Product_Name?: string | null;
  Category?: string | null;
  SKU?: string | null;
}): boolean {
  const name = String(product?.Product_Name || '').trim();
  const category = String(product?.Category || '').trim();
  if (!name && !category) return false;

  if (BATTERY_ACCESSORY_EXCLUSION_REGEX.test(name) || BATTERY_ACCESSORY_EXCLUSION_REGEX.test(category)) {
    return false;
  }

  return BATTERY_WORD_REGEX.test(category) || BATTERY_WORD_REGEX.test(name);
}

export function normalizeSerialNumber(raw: unknown): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();
}

export function isValidSerialNumberFormat(serial: string): boolean {
  const clean = normalizeSerialNumber(serial);
  if (clean.length < 3 || clean.length > 80) return false;
  // Disallow control characters while allowing alphanumeric and standard barcode symbols
  return !/[\x00-\x1F\x7F]/.test(clean);
}

export function parseBatchSerialInput(rawText: string): string[] {
  if (!rawText) return [];
  return rawText
    .split(/[\r\n,;]+/)
    .map((part) => normalizeSerialNumber(part))
    .filter((part) => part.length > 0);
}

export function toDateOnlyString(rawDate?: string | Date): string {
  if (rawDate instanceof Date) {
    if (Number.isNaN(rawDate.getTime())) {
      return new Date().toISOString().slice(0, 10);
    }
    return rawDate.toISOString().slice(0, 10);
  }
  const s = String(rawDate || '').trim();
  const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]);
    const day = Number(ymdMatch[3]);
    const probe = new Date(Date.UTC(year, month - 1, day));
    if (
      probe.getUTCFullYear() === year &&
      probe.getUTCMonth() === month - 1 &&
      probe.getUTCDate() === day
    ) {
      return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
    }
  }
  const parsed = s ? new Date(s) : new Date();
  if (Number.isNaN(parsed.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  return parsed.toISOString().slice(0, 10);
}

export function calculateWarrantyExpiry(
  startDateInput: string | Date,
  warrantyMonthsInput: number
): string | undefined {
  const months = Math.floor(Number(warrantyMonthsInput));
  if (!Number.isFinite(months) || months <= 0) return undefined;

  const startYmd = toDateOnlyString(startDateInput);
  const [yStr, mStr, dStr] = startYmd.split('-');
  const startYear = Number(yStr);
  const startMonthIdx = Number(mStr) - 1;
  const startDay = Number(dStr);

  const totalMonths = startYear * 12 + startMonthIdx + months;
  const targetYear = Math.floor(totalMonths / 12);
  const targetMonthIdx = totalMonths % 12;

  const daysInTargetMonth = new Date(Date.UTC(targetYear, targetMonthIdx + 1, 0)).getUTCDate();
  const clampedDay = Math.min(startDay, daysInTargetMonth);
  const targetDate = new Date(Date.UTC(targetYear, targetMonthIdx, clampedDay));
  return targetDate.toISOString().slice(0, 10);
}

export function resolveWarrantyStatus(
  expiryDate?: string,
  stockStatus?: BatteryStockStatus,
  referenceDate?: Date
): { status: WarrantyHealthStatus; daysRemaining: number | null } {
  if (stockStatus && stockStatus !== 'SOLD') {
    return { status: 'NOT_ACTIVATED', daysRemaining: null };
  }
  if (!expiryDate) {
    return { status: 'NO_WARRANTY', daysRemaining: null };
  }
  const expiryYmd = toDateOnlyString(expiryDate);
  const todayYmd = toDateOnlyString(referenceDate || new Date());
  const expiryMs = Date.parse(`${expiryYmd}T00:00:00.000Z`);
  const todayMs = Date.parse(`${todayYmd}T00:00:00.000Z`);
  const daysRemaining = Math.round((expiryMs - todayMs) / (1000 * 60 * 60 * 24));

  if (daysRemaining < 0) {
    return { status: 'EXPIRED', daysRemaining };
  }
  if (daysRemaining <= 30) {
    return { status: 'EXPIRING_SOON', daysRemaining };
  }
  return { status: 'ACTIVE', daysRemaining };
}

export function formatWarrantyMonthsLabel(months?: number): string {
  const m = Math.floor(Number(months || 0));
  if (!Number.isFinite(m) || m <= 0) return 'No Warranty';
  return `${m} ${m === 1 ? 'Month' : 'Months'}`;
}
