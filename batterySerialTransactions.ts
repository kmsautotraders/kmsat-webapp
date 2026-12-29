import {
  calculateWarrantyExpiry,
  isBatteryProduct,
  isValidSerialNumberFormat,
  normalizeSerialNumber,
  toDateOnlyString,
  type BatterySerialAuditRecord,
  type BatterySerialRecord,
} from './batterySerials.ts';
import { roundCurrency } from './automaticPricing.ts';
import {
  computeMechanicWalletSnapshot,
  previewMechanicInvoiceLoyalty,
  toMonthKey,
  type MechanicInvoiceDiscountRecord,
  type MechanicLoyaltyConfig,
  type MechanicRewardApprovalRecord,
  type MechanicRewardLedgerRecord,
  type MechanicRewardSettlementRecord,
} from './mechanicLoyalty.ts';

export class TransactionError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
    this.name = 'TransactionError';
  }
}

export interface TxProductRecord {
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
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

export interface TxUserRecord {
  User_ID: string;
  Username: string;
  Full_Name: string;
  Phone: string;
  Role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  Customer_Code?: string;
  Active: boolean;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

export interface TxPurchaseRecord {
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
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

export interface TxSaleRecord {
  Sale_ID: string;
  Date: string;
  Invoice_No: string;
  Status?: 'FINALIZED' | 'DRAFT' | 'CANCELLED';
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
  Points_Earned: number;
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
  Idempotency_Key?: string;
  Updated_At?: string;
  Updated_By?: string;
  Is_Deleted?: boolean;
  Deleted_At?: string;
  Deleted_By?: string;
  Deletion_Reason?: string;
}

export interface TxSaleItemRecord {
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

export interface TxStockMovementRecord {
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

export interface TxOrderRecord {
  Order_ID: string;
  Order_No?: string;
  Status: 'NEW' | 'PENDING' | 'CONFIRMED' | 'PROCESSING' | 'READY_FOR_DELIVERY' | 'COMPLETED' | 'CANCELLED';
  Is_Deleted?: boolean;
}

export interface BatteryTxStoreShape {
  PRODUCTS: TxProductRecord[];
  USERS: TxUserRecord[];
  PURCHASES: TxPurchaseRecord[];
  SALES: TxSaleRecord[];
  SALE_ITEMS: TxSaleItemRecord[];
  STOCK_MOVEMENTS: TxStockMovementRecord[];
  ORDERS: TxOrderRecord[];
  BATTERY_SERIALS: BatterySerialRecord[];
  BATTERY_SERIAL_AUDIT: BatterySerialAuditRecord[];
  SETTINGS: {
    customerPointsPer100: number;
    mechanicPointsPer100: number;
    pointValueInr: number;
  };
  MECHANIC_LOYALTY_CONFIG?: MechanicLoyaltyConfig;
  MECHANIC_INVOICE_DISCOUNTS?: MechanicInvoiceDiscountRecord[];
  MECHANIC_REWARD_LEDGER?: MechanicRewardLedgerRecord[];
  MECHANIC_REWARD_APPROVALS?: MechanicRewardApprovalRecord[];
  MECHANIC_REWARD_SETTLEMENTS?: MechanicRewardSettlementRecord[];
}

let txIdSeq = 0;
function makeTxId(prefix: string): string {
  txIdSeq = (txIdSeq + 1) % 100000;
  return `${prefix}-${Date.now()}-${txIdSeq}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

export function isFinalizedSale(sale: Pick<TxSaleRecord, 'Status'>): boolean {
  return !sale.Status || sale.Status === 'FINALIZED';
}

export function calcSalePoints(amount: number, pointsPer100: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || !Number.isFinite(pointsPer100) || pointsPer100 <= 0) {
    return 0;
  }
  return Math.floor((amount * pointsPer100) / 100);
}

function inferBrand(explicitBrand: string | undefined, product: TxProductRecord): string {
  const b = String(explicitBrand || product.Brand || '').trim();
  if (b) return b;
  const firstToken = String(product.Product_Name || '').trim().split(/\s+/)[0] || '';
  return firstToken || 'General';
}

export interface PurchaseTransactionInput {
  productId: string;
  quantity: number;
  purchasePrice: number;
  gstRate?: number;
  supplierName: string;
  invoiceNo?: string;
  purchaseDate?: string;
  brand?: string;
  notes?: string;
  serialNumbers?: unknown[];
  warrantyMonths?: number;
  performedBy: string;
}

export function executePurchaseTransaction(
  store: BatteryTxStoreShape,
  input: PurchaseTransactionInput
): { purchase: TxPurchaseRecord; currentStock: number; serialsCreated: BatterySerialRecord[] } {
  const productId = String(input.productId || '').trim();
  const qty = Math.floor(Number(input.quantity || 0));
  const purchasePriceInput = Number(input.purchasePrice || 0);
  const supplierName = String(input.supplierName || 'General Supplier').trim() || 'General Supplier';
  const invoiceNo =
    String(input.invoiceNo || '').trim() || `PUR-${String(Date.now()).slice(-6)}`;
  const notes = String(input.notes || '').trim();
  const performedBy = String(input.performedBy || 'owner').trim() || 'owner';

  if (!productId || qty <= 0) {
    throw new TransactionError(400, 'Select a product and enter a quantity greater than 0.');
  }

  const product = store.PRODUCTS.find((p) => p.Product_ID === productId && !p.Is_Deleted);
  if (!product) {
    throw new TransactionError(404, 'Product not found.');
  }

  const isBattery = isBatteryProduct(product);
  const nowIso = new Date().toISOString();
  const purchaseDateIso = input.purchaseDate
    ? (() => {
        const parsed = new Date(input.purchaseDate);
        return Number.isNaN(parsed.getTime()) ? nowIso : parsed.toISOString();
      })()
    : nowIso;
  const purchaseDateYmd = toDateOnlyString(purchaseDateIso);
  const resolvedBrand = inferBrand(input.brand, product);
  const warrantyMonthsRaw = Number(input.warrantyMonths);
  const warrantyMonths =
    Number.isFinite(warrantyMonthsRaw) && warrantyMonthsRaw > 0
      ? Math.min(120, Math.floor(warrantyMonthsRaw))
      : undefined;

  const effectivePrice = purchasePriceInput > 0 ? purchasePriceInput : product.Purchase_Price;
  const normalizedSerials: string[] = [];

  if (isBattery) {
    const rawSerials = Array.isArray(input.serialNumbers) ? input.serialNumbers : [];
    if (rawSerials.length !== qty) {
      throw new TransactionError(
        400,
        `Battery purchases require 1 unique serial number per unit (${qty} required, ${rawSerials.length} provided).`
      );
    }

    const batchSeen = new Set<string>();
    const existingSerials = new Set(
      store.BATTERY_SERIALS.map((rec) => normalizeSerialNumber(rec.Serial_Number))
    );

    for (let i = 0; i < rawSerials.length; i++) {
      const normalized = normalizeSerialNumber(rawSerials[i]);
      if (!normalized) {
        throw new TransactionError(400, `Serial number #${i + 1} cannot be empty.`);
      }
      if (!isValidSerialNumberFormat(normalized)) {
        throw new TransactionError(
          400,
          `Serial number "${normalized}" must be between 3 and 80 valid characters.`
        );
      }
      if (batchSeen.has(normalized)) {
        throw new TransactionError(
          409,
          `Duplicate serial number "${normalized}" entered in the same purchase.`
        );
      }
      if (existingSerials.has(normalized)) {
        throw new TransactionError(
          409,
          `Duplicate serial number rejected: "${normalized}" is already registered in Battery Serial inventory.`
        );
      }
      batchSeen.add(normalized);
      normalizedSerials.push(normalized);
    }
  }

  const stockBefore = product.Current_Stock;
  const stockAfter = stockBefore + qty;
  product.Current_Stock = stockAfter;
  if (purchasePriceInput > 0) {
    product.Purchase_Price = purchasePriceInput;
  }

  const gstRateRaw = Number(input.gstRate ?? 0);
  const gstRate = Number.isFinite(gstRateRaw) && gstRateRaw > 0 ? Math.min(28, roundCurrency(gstRateRaw, 2)) : 0;
  const taxableAmount = roundCurrency(qty * effectivePrice, 2);
  const gstAmount = gstRate > 0 ? roundCurrency((taxableAmount * gstRate) / 100, 2) : 0;
  const totalAmount = roundCurrency(taxableAmount + gstAmount, 2);

  const purchaseId = makeTxId('PUR');
  const purchase: TxPurchaseRecord = {
    Purchase_ID: purchaseId,
    Date: purchaseDateIso,
    Supplier_Name: supplierName,
    Invoice_No: invoiceNo,
    Product_ID: product.Product_ID,
    Product_Name: product.Product_Name,
    SKU: product.SKU,
    ...(isBattery ? { Brand: resolvedBrand } : {}),
    Quantity: qty,
    Purchase_Price: effectivePrice,
    Taxable_Amount: taxableAmount,
    Gst_Rate: gstRate,
    Gst_Amount: gstAmount,
    Total_Amount: totalAmount,
    ...(isBattery ? { Serial_Numbers: normalizedSerials } : {}),
    ...(isBattery && warrantyMonths ? { Warranty_Months: warrantyMonths } : {}),
    Notes: notes,
    Entered_By: performedBy,
  };

  store.PURCHASES.unshift(purchase);
  store.STOCK_MOVEMENTS.unshift({
    Movement_ID: makeTxId('MOV'),
    Date: nowIso,
    Product_ID: product.Product_ID,
    Product_Name: product.Product_Name,
    SKU: product.SKU,
    Movement_Type: 'PURCHASE',
    Reference_ID: purchaseId,
    Qty_Change: qty,
    Stock_Before: stockBefore,
    Stock_After: stockAfter,
    Notes: isBattery
      ? `Purchase ${invoiceNo} · ${supplierName} · Battery Serials (${normalizedSerials.length})`
      : `Purchase ${invoiceNo} · ${supplierName}`,
    Performed_By: performedBy,
  });

  const serialsCreated: BatterySerialRecord[] = [];
  if (isBattery) {
    for (const serialNo of normalizedSerials) {
      const serialId = makeTxId('BSR');
      const rec: BatterySerialRecord = {
        Serial_ID: serialId,
        Product_ID: product.Product_ID,
        SKU: product.SKU,
        Product_Name: product.Product_Name,
        Brand: resolvedBrand,
        Serial_Number: serialNo,
        Purchase_ID: purchaseId,
        Purchase_Invoice_Number: invoiceNo,
        Purchase_Date: purchaseDateYmd,
        Supplier: supplierName,
        Purchase_Price: effectivePrice,
        Stock_Status: 'IN_STOCK',
        ...(warrantyMonths ? { Warranty_Months: warrantyMonths } : {}),
        ...(notes ? { Notes: notes } : {}),
        Created_At: nowIso,
        Updated_At: nowIso,
      };
      store.BATTERY_SERIALS.unshift(rec);
      serialsCreated.push(rec);

      store.BATTERY_SERIAL_AUDIT.unshift({
        Audit_ID: makeTxId('BSA'),
        Serial_ID: serialId,
        Serial_Number: serialNo,
        Product_ID: product.Product_ID,
        SKU: product.SKU,
        Action: 'PURCHASE_ADDED',
        Status_Before: 'NONE',
        Status_After: 'IN_STOCK',
        Reference_ID: purchaseId,
        Invoice_No: invoiceNo,
        Party_Name: supplierName,
        ...(warrantyMonths ? { Warranty_Months: warrantyMonths } : {}),
        Details: `Purchased ${product.Product_Name} (${resolvedBrand}) at ₹${effectivePrice.toFixed(2)} via ${invoiceNo}.`,
        Performed_By: performedBy,
        Created_At: nowIso,
      });
    }
  }

  return { purchase, currentStock: stockAfter, serialsCreated };
}

export function executeDeletePurchaseTransaction(
  store: BatteryTxStoreShape,
  purchaseId: string,
  performedBy: string
): { deletedPurchase: TxPurchaseRecord; removedSerialCount: number } {
  const purIdx = store.PURCHASES.findIndex((p) => p.Purchase_ID === purchaseId);
  if (purIdx === -1) {
    throw new TransactionError(404, 'Purchase record not found.');
  }
  const pur = store.PURCHASES[purIdx];

  const linkedSerials = store.BATTERY_SERIALS.filter((s) => s.Purchase_ID === pur.Purchase_ID);
  const soldSerials = linkedSerials.filter((s) => s.Stock_Status === 'SOLD');
  if (soldSerials.length > 0) {
    const sample = soldSerials
      .slice(0, 3)
      .map((s) => s.Serial_Number)
      .join(', ');
    throw new TransactionError(
      409,
      `Cannot delete purchase ${pur.Invoice_No}: ${soldSerials.length} battery serial(s) (${sample}) have already been sold. Cancel the corresponding sales invoice first.`
    );
  }

  const nowIso = new Date().toISOString();
  const actor = String(performedBy || 'owner').trim() || 'owner';

  if (linkedSerials.length > 0) {
    for (const s of linkedSerials) {
      store.BATTERY_SERIAL_AUDIT.unshift({
        Audit_ID: makeTxId('BSA'),
        Serial_ID: s.Serial_ID,
        Serial_Number: s.Serial_Number,
        Product_ID: s.Product_ID,
        SKU: s.SKU,
        Action: 'PURCHASE_DELETED',
        Status_Before: s.Stock_Status,
        Status_After: 'DELETED',
        Reference_ID: pur.Purchase_ID,
        Invoice_No: pur.Invoice_No,
        Party_Name: pur.Supplier_Name,
        Details: `Removed unsold battery serial on deletion of purchase invoice ${pur.Invoice_No}.`,
        Performed_By: actor,
        Created_At: nowIso,
      });
    }
    store.BATTERY_SERIALS = store.BATTERY_SERIALS.filter((s) => s.Purchase_ID !== pur.Purchase_ID);
  }

  const prod = store.PRODUCTS.find((p) => p.Product_ID === pur.Product_ID);
  if (prod) {
    const before = prod.Current_Stock;
    const after = Math.max(0, before - pur.Quantity);
    prod.Current_Stock = after;
    store.STOCK_MOVEMENTS.unshift({
      Movement_ID: makeTxId('MOV'),
      Date: nowIso,
      Product_ID: prod.Product_ID,
      Product_Name: prod.Product_Name,
      SKU: prod.SKU,
      Movement_Type: 'ADJUSTMENT',
      Reference_ID: pur.Purchase_ID,
      Qty_Change: -pur.Quantity,
      Stock_Before: before,
      Stock_After: after,
      Notes: `Deleted purchase invoice ${pur.Invoice_No}`,
      Performed_By: actor,
    });
  }

  store.PURCHASES.splice(purIdx, 1);
  return { deletedPurchase: pur, removedSerialCount: linkedSerials.length };
}

export interface SaleLineInput {
  productId: string;
  quantity: number;
  unitPrice?: number;
  serialNumbers?: unknown[];
  warrantyMonths?: number;
}

export interface SaleTransactionInput {
  items: SaleLineInput[];
  buyerType?: string;
  buyerName?: string;
  buyerUserId?: string;
  buyerPhone?: string;
  paymentMode?: string;
  invoiceNo?: string;
  saleDate?: string;
  orderId?: string;
  status?: string;
  walletRedeemAmount?: number;
  manualDiscountAmount?: number;
  gstEnabled?: boolean;
  gstRate?: number;
  idempotencyKey?: string;
  performedBy: string;
}

interface PreparedSaleLine {
  product: TxProductRecord;
  qty: number;
  unitPrice: number;
  lineTotal: number;
  isBattery: boolean;
  serialNumbers: string[];
  matchedSerialRecords: BatterySerialRecord[];
  warrantyMonths?: number;
  warrantyStartDate?: string;
  warrantyExpiryDate?: string;
}

function resolveSaleLinesAndValidate(
  store: BatteryTxStoreShape,
  rawItems: SaleLineInput[],
  buyerType: 'CUSTOMER' | 'MECHANIC',
  isDraft: boolean,
  saleDateYmd: string
): { subtotal: number; preparedLines: PreparedSaleLine[] } {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw new TransactionError(400, 'Add at least one spare part to create the invoice.');
  }

  const requestedPerProduct = new Map<string, number>();
  for (const item of rawItems) {
    const pid = String(item?.productId || '').trim();
    const qty = Math.floor(Number(item?.quantity || 0));
    if (!pid || qty <= 0) {
      throw new TransactionError(400, 'Each line item requires a valid product and quantity > 0.');
    }
    requestedPerProduct.set(pid, (requestedPerProduct.get(pid) || 0) + qty);
  }

  for (const [pid, totalReqQty] of requestedPerProduct.entries()) {
    const prod = store.PRODUCTS.find((p) => p.Product_ID === pid && !p.Is_Deleted);
    if (!prod) {
      throw new TransactionError(404, `Product ${pid} not found.`);
    }
    if (!isDraft && prod.Current_Stock < totalReqQty) {
      throw new TransactionError(
        400,
        `Insufficient stock for ${prod.Product_Name}. Available: ${prod.Current_Stock}, Requested: ${totalReqQty}. Negative stock is blocked.`
      );
    }
  }

  let subtotal = 0;
  const claimedSerialsAcrossInvoice = new Set<string>();
  const preparedLines: PreparedSaleLine[] = [];

  for (const item of rawItems) {
    const prod = store.PRODUCTS.find((p) => p.Product_ID === String(item.productId).trim())!;
    const qty = Math.floor(Number(item.quantity));
    const unitPrice =
      item.unitPrice !== undefined && Number(item.unitPrice) > 0
        ? Number(item.unitPrice)
        : buyerType === 'MECHANIC'
          ? prod.Mechanic_Price
          : prod.Retail_Price;
    const lineTotal = unitPrice * qty;
    subtotal += lineTotal;

    const isBattery = isBatteryProduct(prod);
    const reqWarrantyRaw = Number(item.warrantyMonths);
    const requestedWarrantyMonths =
      Number.isFinite(reqWarrantyRaw) && reqWarrantyRaw > 0
        ? Math.min(120, Math.floor(reqWarrantyRaw))
        : undefined;

    if (!isBattery || isDraft) {
      // Non-battery items or Draft invoices MUST NEVER reserve or sell battery serial numbers
      preparedLines.push({
        product: prod,
        qty,
        unitPrice,
        lineTotal,
        isBattery,
        serialNumbers: [],
        matchedSerialRecords: [],
        ...(isBattery && requestedWarrantyMonths ? { warrantyMonths: requestedWarrantyMonths } : {}),
      });
      continue;
    }

    const rawSerials = Array.isArray(item.serialNumbers) ? item.serialNumbers : [];
    if (rawSerials.length !== qty) {
      throw new TransactionError(
        400,
        `Battery "${prod.Product_Name}" requires ${qty} available serial number${qty === 1 ? '' : 's'} to finalize invoice (${rawSerials.length} selected).`
      );
    }

    const matchedSerialRecords: BatterySerialRecord[] = [];
    const normalizedLineSerials: string[] = [];

    for (const rawSerial of rawSerials) {
      const normalized = normalizeSerialNumber(rawSerial);
      if (!normalized) {
        throw new TransactionError(
          400,
          `Select valid serial numbers for battery "${prod.Product_Name}".`
        );
      }
      if (claimedSerialsAcrossInvoice.has(normalized)) {
        throw new TransactionError(
          409,
          `Serial number "${normalized}" cannot be selected twice in the same invoice.`
        );
      }

      const rec = store.BATTERY_SERIALS.find(
        (s) => normalizeSerialNumber(s.Serial_Number) === normalized
      );
      if (!rec) {
        throw new TransactionError(
          400,
          `Battery serial number "${normalized}" does not exist in the Battery Serial Register.`
        );
      }
      if (rec.Product_ID !== prod.Product_ID) {
        throw new TransactionError(
          400,
          `Serial number "${normalized}" belongs to ${rec.Product_Name} (${rec.SKU}), not ${prod.Product_Name}.`
        );
      }
      if (rec.Stock_Status !== 'IN_STOCK') {
        throw new TransactionError(
          409,
          `Serial number "${normalized}" is already ${rec.Stock_Status}${rec.Sale_Invoice_Number ? ` on invoice ${rec.Sale_Invoice_Number}` : ''}. Cannot sell twice.`
        );
      }

      claimedSerialsAcrossInvoice.add(normalized);
      normalizedLineSerials.push(rec.Serial_Number);
      matchedSerialRecords.push(rec);
    }

    // Resolve warranty duration: explicit request > serial's purchase warranty default
    const fallbackSerialWarranty = matchedSerialRecords.find((r) => r.Warranty_Months)?.Warranty_Months;
    const effectiveWarrantyMonths =
      requestedWarrantyMonths ??
      (Number.isFinite(Number(fallbackSerialWarranty)) && Number(fallbackSerialWarranty) > 0
        ? Math.floor(Number(fallbackSerialWarranty))
        : undefined);
    const warrantyStartDate = effectiveWarrantyMonths ? saleDateYmd : undefined;
    const warrantyExpiryDate = effectiveWarrantyMonths
      ? calculateWarrantyExpiry(saleDateYmd, effectiveWarrantyMonths)
      : undefined;

    preparedLines.push({
      product: prod,
      qty,
      unitPrice,
      lineTotal,
      isBattery: true,
      serialNumbers: normalizedLineSerials,
      matchedSerialRecords,
      warrantyMonths: effectiveWarrantyMonths,
      warrantyStartDate,
      warrantyExpiryDate,
    });
  }

  return { subtotal, preparedLines };
}

function applyFinalizedLinesToStore(
  store: BatteryTxStoreShape,
  saleRecord: TxSaleRecord,
  preparedLines: PreparedSaleLine[],
  nowIso: string,
  saleDateYmd: string,
  performedBy: string
): TxSaleItemRecord[] {
  const createdItems: TxSaleItemRecord[] = [];
  const saleItemsReversed: TxSaleItemRecord[] = [];

  preparedLines.forEach((line, idx) => {
    const before = line.product.Current_Stock;
    const after = before - line.qty;
    line.product.Current_Stock = after;

    const saleItem: TxSaleItemRecord = {
      Item_ID: makeTxId(`SIT-${idx}`),
      Sale_ID: saleRecord.Sale_ID,
      Product_ID: line.product.Product_ID,
      Product_Name: line.product.Product_Name,
      SKU: line.product.SKU,
      Quantity: line.qty,
      Unit_Price: line.unitPrice,
      Line_Total: line.lineTotal,
      ...(line.isBattery && line.serialNumbers.length > 0
        ? { Serial_Numbers: line.serialNumbers }
        : {}),
      ...(line.isBattery && line.warrantyMonths
        ? {
            Warranty_Months: line.warrantyMonths,
            Warranty_Start_Date: line.warrantyStartDate,
            Warranty_Expiry_Date: line.warrantyExpiryDate,
          }
        : {}),
    };
    saleItemsReversed.unshift(saleItem);
    createdItems.push(saleItem);

    store.STOCK_MOVEMENTS.unshift({
      Movement_ID: makeTxId(`MOV-${idx}`),
      Date: nowIso,
      Product_ID: line.product.Product_ID,
      Product_Name: line.product.Product_Name,
      SKU: line.product.SKU,
      Movement_Type: 'SALE',
      Reference_ID: saleRecord.Sale_ID,
      Qty_Change: -line.qty,
      Stock_Before: before,
      Stock_After: after,
      Notes:
        line.isBattery && line.serialNumbers.length > 0
          ? `Sale ${saleRecord.Invoice_No} (${saleRecord.Buyer_Type}) · Serials: ${line.serialNumbers.join(', ')}`
          : `Sale ${saleRecord.Invoice_No} (${saleRecord.Buyer_Type})`,
      Performed_By: performedBy,
    });

    if (line.isBattery) {
      for (const serialRec of line.matchedSerialRecords) {
        const lineWarrantyMonths =
          line.warrantyMonths ??
          (serialRec.Warranty_Months && serialRec.Warranty_Months > 0
            ? serialRec.Warranty_Months
            : undefined);
        const startD = lineWarrantyMonths ? saleDateYmd : undefined;
        const expD = lineWarrantyMonths
          ? calculateWarrantyExpiry(saleDateYmd, lineWarrantyMonths)
          : undefined;

        serialRec.Stock_Status = 'SOLD';
        serialRec.Sale_ID = saleRecord.Sale_ID;
        serialRec.Sale_Invoice_Number = saleRecord.Invoice_No;
        serialRec.Sale_Date = saleDateYmd;
        serialRec.Customer_Name = saleRecord.Buyer_Name;
        serialRec.Customer_Mobile = saleRecord.Buyer_Phone || '';
        if (lineWarrantyMonths) {
          serialRec.Warranty_Months = lineWarrantyMonths;
          serialRec.Warranty_Start_Date = startD;
          serialRec.Warranty_Expiry_Date = expD;
        } else {
          delete serialRec.Warranty_Start_Date;
          delete serialRec.Warranty_Expiry_Date;
        }
        serialRec.Updated_At = nowIso;

        store.BATTERY_SERIAL_AUDIT.unshift({
          Audit_ID: makeTxId('BSA'),
          Serial_ID: serialRec.Serial_ID,
          Serial_Number: serialRec.Serial_Number,
          Product_ID: serialRec.Product_ID,
          SKU: serialRec.SKU,
          Action: 'SOLD',
          Status_Before: 'IN_STOCK',
          Status_After: 'SOLD',
          Reference_ID: saleRecord.Sale_ID,
          Invoice_No: saleRecord.Invoice_No,
          Party_Name: saleRecord.Buyer_Name,
          ...(saleRecord.Buyer_Phone ? { Party_Mobile: saleRecord.Buyer_Phone } : {}),
          ...(lineWarrantyMonths
            ? { Warranty_Months: lineWarrantyMonths, Warranty_Expiry_Date: expD }
            : {}),
          Details: `Sold on invoice ${saleRecord.Invoice_No} to ${saleRecord.Buyer_Name}${saleRecord.Buyer_Phone ? ` (${saleRecord.Buyer_Phone})` : ''}${expD ? ` · Warranty ${lineWarrantyMonths}m expires ${expD}` : ''}.`,
          Performed_By: performedBy,
          Created_At: nowIso,
        });
      }
    }
  });

  store.SALE_ITEMS.unshift(...saleItemsReversed);
  return createdItems;
}

function recordMechanicInvoiceLoyaltyArtifacts(
  store: BatteryTxStoreShape,
  saleRecord: TxSaleRecord,
  loyaltyCalc: ReturnType<typeof previewMechanicInvoiceLoyalty>,
  performedBy: string,
  nowIso: string
): {
  discountRecord?: MechanicInvoiceDiscountRecord;
  walletEntry?: MechanicRewardLedgerRecord;
} {
  if (!loyaltyCalc.eligible || !saleRecord.Buyer_User_ID) {
    return {};
  }
  if (!Array.isArray(store.MECHANIC_INVOICE_DISCOUNTS)) store.MECHANIC_INVOICE_DISCOUNTS = [];
  if (!Array.isArray(store.MECHANIC_REWARD_LEDGER)) store.MECHANIC_REWARD_LEDGER = [];

  let discountRecord: MechanicInvoiceDiscountRecord | undefined;
  let walletEntry: MechanicRewardLedgerRecord | undefined;

  if (
    (loyaltyCalc.invoiceDiscountAmount > 0 || loyaltyCalc.appliedWalletRedeem > 0) &&
    !store.MECHANIC_INVOICE_DISCOUNTS.some((d) => d.saleId === saleRecord.Sale_ID && d.status === 'APPLIED')
  ) {
    discountRecord = {
      discountId: makeTxId('MID'),
      saleId: saleRecord.Sale_ID,
      invoiceNo: saleRecord.Invoice_No,
      mechanicUserId: saleRecord.Buyer_User_ID,
      mechanicName: saleRecord.Buyer_Name,
      monthKey: loyaltyCalc.monthKey,
      grossAmount: loyaltyCalc.grossAmount,
      discountPct: loyaltyCalc.invoiceDiscountPct,
      discountAmount: loyaltyCalc.invoiceDiscountAmount,
      walletRedeemedAmount: loyaltyCalc.appliedWalletRedeem,
      netAmount: loyaltyCalc.finalNetPayable,
      slabId: loyaltyCalc.appliedSlabId,
      slabLabel: loyaltyCalc.appliedSlabLabel,
      status: 'APPLIED',
      createdAt: nowIso,
    };
    store.MECHANIC_INVOICE_DISCOUNTS.unshift(discountRecord);
  }

  if (loyaltyCalc.appliedWalletRedeem > 0) {
    const idempotencyKey = `WRED:${saleRecord.Sale_ID}`;
    if (!store.MECHANIC_REWARD_LEDGER.some((e) => e.idempotencyKey === idempotencyKey)) {
      const wallet = computeMechanicWalletSnapshot(store, saleRecord.Buyer_User_ID, nowIso);
      if (loyaltyCalc.appliedWalletRedeem > wallet.spendableBalance + 0.005) {
        throw new TransactionError(
          400,
          `Insufficient Mechanic Reward Wallet balance (Available ₹${wallet.spendableBalance.toFixed(2)}).`
        );
      }
      const before = wallet.availableBalance;
      const after = Math.max(0, roundCurrency(before - loyaltyCalc.appliedWalletRedeem, 2));
      walletEntry = {
        ledgerId: makeTxId('MRL'),
        idempotencyKey,
        mechanicUserId: saleRecord.Buyer_User_ID,
        mechanicName: saleRecord.Buyer_Name,
        monthKey: loyaltyCalc.monthKey,
        entryType: 'WALLET_REDEMPTION',
        direction: 'DEBIT',
        amount: loyaltyCalc.appliedWalletRedeem,
        balanceBefore: before,
        balanceAfter: after,
        referenceId: saleRecord.Invoice_No,
        status: 'COMPLETED',
        notes: `Redeemed against invoice ${saleRecord.Invoice_No}`,
        createdBy: performedBy,
        approvedBy: performedBy,
        createdAt: nowIso,
      };
      store.MECHANIC_REWARD_LEDGER.push(walletEntry);
    }
  }

  return { discountRecord, walletEntry };
}

export function executeSaleTransaction(
  store: BatteryTxStoreShape,
  input: SaleTransactionInput
): {
  sale: TxSaleRecord;
  saleItems: TxSaleItemRecord[];
  discountRecord?: MechanicInvoiceDiscountRecord;
  walletEntry?: MechanicRewardLedgerRecord;
  loyaltySummary?: ReturnType<typeof previewMechanicInvoiceLoyalty>;
} {
  const statusNormalized =
    String(input.status || 'FINALIZED').trim().toUpperCase() === 'DRAFT' ? 'DRAFT' : 'FINALIZED';
  const isDraft = statusNormalized === 'DRAFT';

  const buyerType: 'CUSTOMER' | 'MECHANIC' =
    String(input.buyerType || 'CUSTOMER').toUpperCase() === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER';
  const buyerUserId = String(input.buyerUserId || '').trim();
  const paymentMode = String(input.paymentMode || 'CASH').trim().toUpperCase() || 'CASH';
  const performedBy = String(input.performedBy || 'owner').trim() || 'owner';

  const nowIso = new Date().toISOString();
  const saleIso = input.saleDate
    ? (() => {
        const parsed = new Date(input.saleDate);
        return Number.isNaN(parsed.getTime()) ? nowIso : parsed.toISOString();
      })()
    : nowIso;
  const saleDateYmd = toDateOnlyString(saleIso);

  const { subtotal: grossSubtotal, preparedLines } = resolveSaleLinesAndValidate(
    store,
    input.items,
    buyerType,
    isDraft,
    saleDateYmd
  );

  const linkedMechanic =
    buyerType === 'MECHANIC' && buyerUserId
      ? store.USERS.find((u) => u.User_ID === buyerUserId && u.Role === 'MECHANIC')
      : undefined;
  const linkedCustomer =
    buyerType === 'CUSTOMER' && buyerUserId
      ? store.USERS.find((u) => u.User_ID === buyerUserId && u.Role === 'CUSTOMER')
      : undefined;
  const linkedBuyer = linkedMechanic || linkedCustomer;

  const rawBuyerName = String(input.buyerName || '').trim();
  const resolvedBuyerName =
    rawBuyerName ||
    linkedBuyer?.Full_Name ||
    (buyerType === 'MECHANIC' ? 'Mechanic Buyer' : 'Walk-in Customer');
  const buyerPhone = String(input.buyerPhone || linkedBuyer?.Phone || '').trim().slice(0, 30);

  const requestedWallet = Math.max(0, roundCurrency(Number(input.walletRedeemAmount || 0), 2));
  let loyaltySummary: ReturnType<typeof previewMechanicInvoiceLoyalty> | undefined;
  let invoiceDiscountPct = 0;
  let invoiceDiscountAmount = 0;
  let walletRedeemedAmount = 0;
  let subtotalAfterDiscount = roundCurrency(grossSubtotal, 2);
  let totalAmount = roundCurrency(grossSubtotal, 2);
  let appliedSlabId = '';
  let appliedSlabLabel = '';

  if (buyerType === 'MECHANIC' && linkedMechanic && !isDraft) {
    loyaltySummary = previewMechanicInvoiceLoyalty(store, {
      mechanicUserId: linkedMechanic.User_ID,
      saleDate: saleIso,
      lines: preparedLines.map((l) => ({
        productId: l.product.Product_ID,
        quantity: l.qty,
        unitPrice: l.unitPrice,
      })),
      requestedWalletRedeem: requestedWallet,
    });
    if (requestedWallet > 0 && loyaltySummary.walletRejectedReason) {
      throw new TransactionError(400, loyaltySummary.walletRejectedReason);
    }
    invoiceDiscountPct = loyaltySummary.invoiceDiscountPct;
    invoiceDiscountAmount = loyaltySummary.invoiceDiscountAmount;
    walletRedeemedAmount = loyaltySummary.appliedWalletRedeem;
    subtotalAfterDiscount = loyaltySummary.subtotalAfterDiscount;
    totalAmount = loyaltySummary.finalNetPayable;
    appliedSlabId = loyaltySummary.appliedSlabId;
    appliedSlabLabel = loyaltySummary.appliedSlabLabel;
  }

  const pointsRate =
    buyerType === 'MECHANIC'
      ? store.SETTINGS.mechanicPointsPer100
      : store.SETTINGS.customerPointsPer100;
  const pointsEarned = isDraft ? 0 : calcSalePoints(totalAmount, pointsRate);

  const saleId = makeTxId('SAL');
  const invoiceNo =
    String(input.invoiceNo || '').trim() ||
    `${isDraft ? 'KMS-DRF-' : 'KMS-INV-'}${String(Date.now()).slice(-6)}`;

  const idempotencyKey = String(input.idempotencyKey || '').trim().slice(0, 120);
  if (idempotencyKey && store.SALES.some((s) => s.Idempotency_Key === idempotencyKey)) {
    throw new TransactionError(409, 'Duplicate sale invoice prevented (matching request key).');
  }

  const manualDiscountRaw = Number(input.manualDiscountAmount ?? 0);
  const manualDiscountAmount =
    Number.isFinite(manualDiscountRaw) && manualDiscountRaw > 0
      ? Math.min(roundCurrency(subtotalAfterDiscount, 2), roundCurrency(manualDiscountRaw, 2))
      : 0;
  const taxableAfterManualDiscount = roundCurrency(
    Math.max(0, subtotalAfterDiscount - manualDiscountAmount),
    2
  );
  const gstRateRaw = Number(input.gstRate ?? 0);
  const gstEnabled = Boolean(input.gstEnabled && Number.isFinite(gstRateRaw) && gstRateRaw > 0);
  const gstRate = gstEnabled ? Math.min(28, roundCurrency(gstRateRaw, 2)) : 0;
  const gstAmount = gstEnabled ? roundCurrency((taxableAfterManualDiscount * gstRate) / 100, 2) : 0;
  const finalTotalAmount = gstEnabled
    ? roundCurrency(Math.max(0, taxableAfterManualDiscount + gstAmount - walletRedeemedAmount), 2)
    : roundCurrency(Math.max(0, totalAmount - manualDiscountAmount), 2);
  const finalPointsEarned = isDraft ? 0 : calcSalePoints(finalTotalAmount, pointsRate);

  const saleRecord: TxSaleRecord = {
    Sale_ID: saleId,
    Date: saleIso,
    Invoice_No: invoiceNo,
    Status: statusNormalized,
    Buyer_Type: buyerType,
    Buyer_Name: resolvedBuyerName,
    Buyer_User_ID: linkedBuyer ? linkedBuyer.User_ID : '',
    Buyer_Phone: buyerPhone || undefined,
    Gross_Amount: roundCurrency(grossSubtotal, 2),
    Taxable_Amount: taxableAfterManualDiscount,
    Gst_Enabled: gstEnabled,
    Gst_Rate: gstRate,
    Gst_Amount: gstAmount,
    ...(manualDiscountAmount > 0 ? { Manual_Discount_Amount: manualDiscountAmount } : {}),
    ...(buyerType === 'MECHANIC'
      ? {
          Invoice_Discount_Pct: invoiceDiscountPct,
          Invoice_Discount_Amount: invoiceDiscountAmount,
          Wallet_Redeemed_Amount: walletRedeemedAmount,
          ...(appliedSlabId ? { Applied_Slab_Id: appliedSlabId, Applied_Slab_Label: appliedSlabLabel } : {}),
        }
      : {}),
    Subtotal: taxableAfterManualDiscount,
    Total_Amount: finalTotalAmount,
    Points_Earned: finalPointsEarned,
    Payment_Mode: paymentMode,
    Credit_Status: !isDraft && paymentMode === 'CREDIT' ? 'PENDING' : undefined,
    ...(idempotencyKey ? { Idempotency_Key: idempotencyKey } : {}),
    Entered_By: performedBy,
  };

  store.SALES.unshift(saleRecord);

  if (isDraft) {
    // Draft invoice: store draft line items without reserving serials, deducting stock, or closing orders
    const draftItems: TxSaleItemRecord[] = [];
    const draftReversed: TxSaleItemRecord[] = [];
    preparedLines.forEach((line, idx) => {
      const it: TxSaleItemRecord = {
        Item_ID: makeTxId(`SIT-${idx}`),
        Sale_ID: saleId,
        Product_ID: line.product.Product_ID,
        Product_Name: line.product.Product_Name,
        SKU: line.product.SKU,
        Quantity: line.qty,
        Unit_Price: line.unitPrice,
        Line_Total: line.lineTotal,
        ...(line.isBattery && line.warrantyMonths ? { Warranty_Months: line.warrantyMonths } : {}),
      };
      draftReversed.unshift(it);
      draftItems.push(it);
    });
    store.SALE_ITEMS.unshift(...draftReversed);
    return { sale: saleRecord, saleItems: draftItems };
  }

  let loyaltyArtifacts: { discountRecord?: MechanicInvoiceDiscountRecord; walletEntry?: MechanicRewardLedgerRecord } = {};
  if (loyaltySummary && linkedMechanic) {
    loyaltyArtifacts = recordMechanicInvoiceLoyaltyArtifacts(
      store,
      saleRecord,
      loyaltySummary,
      performedBy,
      nowIso
    );
  }

  const createdItems = applyFinalizedLinesToStore(
    store,
    saleRecord,
    preparedLines,
    nowIso,
    saleDateYmd,
    performedBy
  );

  const sourceOrderId = String(input.orderId || '').trim();
  if (sourceOrderId) {
    const linkedOrder = store.ORDERS.find(
      (o) => o && (o.Order_ID === sourceOrderId || o.Order_No === sourceOrderId)
    );
    if (linkedOrder) {
      linkedOrder.Status = 'COMPLETED';
    }
  }

  return {
    sale: saleRecord,
    saleItems: createdItems,
    ...(loyaltyArtifacts.discountRecord ? { discountRecord: loyaltyArtifacts.discountRecord } : {}),
    ...(loyaltyArtifacts.walletEntry ? { walletEntry: loyaltyArtifacts.walletEntry } : {}),
    ...(loyaltySummary ? { loyaltySummary } : {}),
  };
}

export function executeFinalizeDraftSaleTransaction(
  store: BatteryTxStoreShape,
  saleId: string,
  input: {
    items?: SaleLineInput[];
    paymentMode?: string;
    buyerName?: string;
    buyerPhone?: string;
    saleDate?: string;
    walletRedeemAmount?: number;
    performedBy: string;
  }
): {
  sale: TxSaleRecord;
  saleItems: TxSaleItemRecord[];
  discountRecord?: MechanicInvoiceDiscountRecord;
  walletEntry?: MechanicRewardLedgerRecord;
  loyaltySummary?: ReturnType<typeof previewMechanicInvoiceLoyalty>;
} {
  const sale = store.SALES.find((s) => s.Sale_ID === saleId);
  if (!sale) {
    throw new TransactionError(404, 'Draft invoice not found.');
  }
  if (sale.Status !== 'DRAFT') {
    throw new TransactionError(
      400,
      `Invoice ${sale.Invoice_No} has status ${sale.Status || 'FINALIZED'} and cannot be finalized again.`
    );
  }

  const performedBy = String(input.performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();
  const saleIso = input.saleDate
    ? (() => {
        const parsed = new Date(input.saleDate);
        return Number.isNaN(parsed.getTime()) ? nowIso : parsed.toISOString();
      })()
    : nowIso;
  const saleDateYmd = toDateOnlyString(saleIso);

  const existingDraftItems = store.SALE_ITEMS.filter((si) => si.Sale_ID === sale.Sale_ID);
  const rawItems: SaleLineInput[] =
    Array.isArray(input.items) && input.items.length > 0
      ? input.items
      : existingDraftItems.map((it) => ({
          productId: it.Product_ID,
          quantity: it.Quantity,
          unitPrice: it.Unit_Price,
          warrantyMonths: it.Warranty_Months,
          serialNumbers: [],
        }));

  if (input.buyerName && String(input.buyerName).trim()) {
    sale.Buyer_Name = String(input.buyerName).trim();
  }
  if (input.buyerPhone !== undefined) {
    sale.Buyer_Phone = String(input.buyerPhone || '').trim().slice(0, 30) || undefined;
  }
  if (input.paymentMode && String(input.paymentMode).trim()) {
    sale.Payment_Mode = String(input.paymentMode).trim().toUpperCase();
  }

  const { subtotal: grossSubtotal, preparedLines } = resolveSaleLinesAndValidate(
    store,
    rawItems,
    sale.Buyer_Type,
    false,
    saleDateYmd
  );

  const requestedWallet = Math.max(0, roundCurrency(Number(input.walletRedeemAmount || 0), 2));
  let loyaltySummary: ReturnType<typeof previewMechanicInvoiceLoyalty> | undefined;
  let invoiceDiscountPct = 0;
  let invoiceDiscountAmount = 0;
  let walletRedeemedAmount = 0;
  let subtotalAfterDiscount = roundCurrency(grossSubtotal, 2);
  let totalAmount = roundCurrency(grossSubtotal, 2);
  let appliedSlabId = '';
  let appliedSlabLabel = '';

  const linkedMechanic =
    sale.Buyer_Type === 'MECHANIC' && sale.Buyer_User_ID
      ? store.USERS.find((u) => u.User_ID === sale.Buyer_User_ID && u.Role === 'MECHANIC')
      : undefined;

  if (linkedMechanic) {
    loyaltySummary = previewMechanicInvoiceLoyalty(store, {
      mechanicUserId: linkedMechanic.User_ID,
      saleDate: saleIso,
      excludeSaleId: sale.Sale_ID,
      lines: preparedLines.map((l) => ({
        productId: l.product.Product_ID,
        quantity: l.qty,
        unitPrice: l.unitPrice,
      })),
      requestedWalletRedeem: requestedWallet,
    });
    if (requestedWallet > 0 && loyaltySummary.walletRejectedReason) {
      throw new TransactionError(400, loyaltySummary.walletRejectedReason);
    }
    invoiceDiscountPct = loyaltySummary.invoiceDiscountPct;
    invoiceDiscountAmount = loyaltySummary.invoiceDiscountAmount;
    walletRedeemedAmount = loyaltySummary.appliedWalletRedeem;
    subtotalAfterDiscount = loyaltySummary.subtotalAfterDiscount;
    totalAmount = loyaltySummary.finalNetPayable;
    appliedSlabId = loyaltySummary.appliedSlabId;
    appliedSlabLabel = loyaltySummary.appliedSlabLabel;
  }

  // Replace draft sale items with finalized ones after validation succeeds
  store.SALE_ITEMS = store.SALE_ITEMS.filter((si) => si.Sale_ID !== sale.Sale_ID);

  const pointsRate =
    sale.Buyer_Type === 'MECHANIC'
      ? store.SETTINGS.mechanicPointsPer100
      : store.SETTINGS.customerPointsPer100;

  sale.Date = saleIso;
  if (sale.Invoice_No.startsWith('KMS-DRF-')) {
    sale.Invoice_No = sale.Invoice_No.replace(/^KMS-DRF-/, 'KMS-INV-');
  }
  sale.Status = 'FINALIZED';
  if (sale.Buyer_Type === 'MECHANIC') {
    sale.Gross_Amount = roundCurrency(grossSubtotal, 2);
    sale.Invoice_Discount_Pct = invoiceDiscountPct;
    sale.Invoice_Discount_Amount = invoiceDiscountAmount;
    sale.Wallet_Redeemed_Amount = walletRedeemedAmount;
    if (appliedSlabId) {
      sale.Applied_Slab_Id = appliedSlabId;
      sale.Applied_Slab_Label = appliedSlabLabel;
    }
  }
  sale.Subtotal = subtotalAfterDiscount;
  sale.Total_Amount = totalAmount;
  sale.Points_Earned = calcSalePoints(totalAmount, pointsRate);
  sale.Credit_Status = sale.Payment_Mode.toUpperCase() === 'CREDIT' ? 'PENDING' : undefined;
  sale.Entered_By = performedBy;

  let loyaltyArtifacts: { discountRecord?: MechanicInvoiceDiscountRecord; walletEntry?: MechanicRewardLedgerRecord } = {};
  if (loyaltySummary && linkedMechanic) {
    loyaltyArtifacts = recordMechanicInvoiceLoyaltyArtifacts(
      store,
      sale,
      loyaltySummary,
      performedBy,
      nowIso
    );
  }

  const createdItems = applyFinalizedLinesToStore(
    store,
    sale,
    preparedLines,
    nowIso,
    saleDateYmd,
    performedBy
  );

  return {
    sale,
    saleItems: createdItems,
    ...(loyaltyArtifacts.discountRecord ? { discountRecord: loyaltyArtifacts.discountRecord } : {}),
    ...(loyaltyArtifacts.walletEntry ? { walletEntry: loyaltyArtifacts.walletEntry } : {}),
    ...(loyaltySummary ? { loyaltySummary } : {}),
  };
}

function restoreFinalizedSaleInventoryAndSerials(
  store: BatteryTxStoreShape,
  sale: TxSaleRecord,
  performedBy: string,
  actionNotePrefix: string
): number {
  const nowIso = new Date().toISOString();
  const items = store.SALE_ITEMS.filter((si) => si.Sale_ID === sale.Sale_ID);

  for (const it of items) {
    const prod = store.PRODUCTS.find((p) => p.Product_ID === it.Product_ID);
    if (prod) {
      const before = prod.Current_Stock;
      const after = before + it.Quantity;
      prod.Current_Stock = after;
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: makeTxId(`MOV-${it.Item_ID}`),
        Date: nowIso,
        Product_ID: prod.Product_ID,
        Product_Name: prod.Product_Name,
        SKU: prod.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: sale.Sale_ID,
        Qty_Change: it.Quantity,
        Stock_Before: before,
        Stock_After: after,
        Notes: `${actionNotePrefix} ${sale.Invoice_No} (stock restored)`,
        Performed_By: performedBy,
      });
    }
  }

  let restoredSerialCount = 0;
  for (const serialRec of store.BATTERY_SERIALS) {
    if (serialRec.Sale_ID === sale.Sale_ID && serialRec.Stock_Status === 'SOLD') {
      const prevInvoice = serialRec.Sale_Invoice_Number || sale.Invoice_No;
      const prevCustomer = serialRec.Customer_Name || sale.Buyer_Name;
      const prevMobile = serialRec.Customer_Mobile || sale.Buyer_Phone;

      serialRec.Stock_Status = 'IN_STOCK';
      delete serialRec.Sale_ID;
      delete serialRec.Sale_Invoice_Number;
      delete serialRec.Sale_Date;
      delete serialRec.Customer_Name;
      delete serialRec.Customer_Mobile;
      delete serialRec.Warranty_Start_Date;
      delete serialRec.Warranty_Expiry_Date;
      serialRec.Updated_At = nowIso;
      restoredSerialCount += 1;

      store.BATTERY_SERIAL_AUDIT.unshift({
        Audit_ID: makeTxId('BSA'),
        Serial_ID: serialRec.Serial_ID,
        Serial_Number: serialRec.Serial_Number,
        Product_ID: serialRec.Product_ID,
        SKU: serialRec.SKU,
        Action: 'SALE_CANCELLED_RESTORED',
        Status_Before: 'SOLD',
        Status_After: 'IN_STOCK',
        Reference_ID: sale.Sale_ID,
        Invoice_No: prevInvoice,
        Party_Name: prevCustomer,
        ...(prevMobile ? { Party_Mobile: prevMobile } : {}),
        Details: `${actionNotePrefix} ${prevInvoice}: restored serial ${serialRec.Serial_Number} to IN_STOCK.`,
        Performed_By: performedBy,
        Created_At: nowIso,
      });
    }
  }

  return restoredSerialCount;
}

function reverseMechanicLoyaltyForSale(
  store: BatteryTxStoreShape,
  sale: TxSaleRecord,
  performedBy: string,
  nowIso: string
): void {
  if (Array.isArray(store.MECHANIC_INVOICE_DISCOUNTS)) {
    for (const d of store.MECHANIC_INVOICE_DISCOUNTS) {
      if (d.saleId === sale.Sale_ID && d.status === 'APPLIED') {
        d.status = 'REVERSED';
      }
    }
  }

  const walletUsed = roundCurrency(Number(sale.Wallet_Redeemed_Amount || 0), 2);
  if (walletUsed > 0 && sale.Buyer_User_ID) {
    if (!Array.isArray(store.MECHANIC_REWARD_LEDGER)) store.MECHANIC_REWARD_LEDGER = [];
    const reversalKey = `WREV:${sale.Sale_ID}`;
    if (!store.MECHANIC_REWARD_LEDGER.some((e) => e.idempotencyKey === reversalKey)) {
      const wallet = computeMechanicWalletSnapshot(store, sale.Buyer_User_ID, nowIso);
      const before = wallet.availableBalance;
      const after = roundCurrency(before + walletUsed, 2);
      store.MECHANIC_REWARD_LEDGER.push({
        ledgerId: makeTxId('MRL'),
        idempotencyKey: reversalKey,
        mechanicUserId: sale.Buyer_User_ID,
        mechanicName: sale.Buyer_Name,
        monthKey: toMonthKey(sale.Date),
        entryType: 'MANUAL_ADJUSTMENT',
        direction: 'CREDIT',
        amount: walletUsed,
        balanceBefore: before,
        balanceAfter: after,
        referenceId: sale.Invoice_No,
        status: 'COMPLETED',
        notes: `Restored wallet redemption from cancelled/voided invoice ${sale.Invoice_No}`,
        createdBy: performedBy,
        approvedBy: performedBy,
        createdAt: nowIso,
      });
    }
  }
}

export function executeCancelSaleTransaction(
  store: BatteryTxStoreShape,
  saleId: string,
  performedBy: string
): { sale: TxSaleRecord; restoredSerialCount: number } {
  const sale = store.SALES.find((s) => s.Sale_ID === saleId);
  if (!sale) {
    throw new TransactionError(404, 'Sale invoice not found.');
  }
  if (sale.Status === 'CANCELLED') {
    throw new TransactionError(400, `Invoice ${sale.Invoice_No} is already cancelled.`);
  }

  const actor = String(performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();
  let restoredSerialCount = 0;

  if (isFinalizedSale(sale)) {
    restoredSerialCount = restoreFinalizedSaleInventoryAndSerials(
      store,
      sale,
      actor,
      'Cancelled sale invoice'
    );
    reverseMechanicLoyaltyForSale(store, sale, actor, nowIso);
  }

  sale.Status = 'CANCELLED';
  sale.Cancelled_At = nowIso;
  sale.Cancelled_By = actor;

  return { sale, restoredSerialCount };
}

export function executeDeleteSaleTransaction(
  store: BatteryTxStoreShape,
  saleId: string,
  performedBy: string
): { deletedSale: TxSaleRecord; restoredSerialCount: number } {
  const saleIdx = store.SALES.findIndex((s) => s.Sale_ID === saleId);
  if (saleIdx === -1) {
    throw new TransactionError(404, 'Sale record not found.');
  }
  const sale = store.SALES[saleIdx];
  const actor = String(performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();
  let restoredSerialCount = 0;

  if (isFinalizedSale(sale)) {
    restoredSerialCount = restoreFinalizedSaleInventoryAndSerials(
      store,
      sale,
      actor,
      'Voided sale invoice'
    );
    reverseMechanicLoyaltyForSale(store, sale, actor, nowIso);
  }

  store.SALES.splice(saleIdx, 1);
  store.SALE_ITEMS = store.SALE_ITEMS.filter((si) => si.Sale_ID !== sale.Sale_ID);
  return { deletedSale: sale, restoredSerialCount };
}

export function executeUpdateBatteryWarrantyTransaction(
  store: BatteryTxStoreShape,
  input: {
    serialId: string;
    warrantyMonths: number;
    warrantyStartDate?: string;
    performedBy: string;
  }
): BatterySerialRecord {
  const rec = store.BATTERY_SERIALS.find((s) => s.Serial_ID === input.serialId);
  if (!rec) {
    throw new TransactionError(404, 'Battery serial record not found.');
  }

  const months = Math.floor(Number(input.warrantyMonths));
  if (!Number.isFinite(months) || months < 0 || months > 120) {
    throw new TransactionError(400, 'Warranty duration must be between 0 and 120 months.');
  }

  const actor = String(input.performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();

  if (months === 0) {
    delete rec.Warranty_Months;
    delete rec.Warranty_Start_Date;
    delete rec.Warranty_Expiry_Date;
  } else {
    rec.Warranty_Months = months;
    if (rec.Stock_Status === 'SOLD' || input.warrantyStartDate || rec.Sale_Date) {
      const startYmd = toDateOnlyString(
        input.warrantyStartDate || rec.Warranty_Start_Date || rec.Sale_Date || nowIso
      );
      rec.Warranty_Start_Date = startYmd;
      rec.Warranty_Expiry_Date = calculateWarrantyExpiry(startYmd, months);
    }
  }
  rec.Updated_At = nowIso;

  // Keep linked finalized sale item synchronized if sold
  if (rec.Sale_ID) {
    const linkedSaleItems = store.SALE_ITEMS.filter(
      (it) =>
        it.Sale_ID === rec.Sale_ID &&
        Array.isArray(it.Serial_Numbers) &&
        it.Serial_Numbers.some(
          (sn) => normalizeSerialNumber(sn) === normalizeSerialNumber(rec.Serial_Number)
        )
    );
    for (const it of linkedSaleItems) {
      if (months === 0) {
        delete it.Warranty_Months;
        delete it.Warranty_Start_Date;
        delete it.Warranty_Expiry_Date;
      } else {
        it.Warranty_Months = months;
        it.Warranty_Start_Date = rec.Warranty_Start_Date;
        it.Warranty_Expiry_Date = rec.Warranty_Expiry_Date;
      }
    }
  }

  store.BATTERY_SERIAL_AUDIT.unshift({
    Audit_ID: makeTxId('BSA'),
    Serial_ID: rec.Serial_ID,
    Serial_Number: rec.Serial_Number,
    Product_ID: rec.Product_ID,
    SKU: rec.SKU,
    Action: 'WARRANTY_UPDATED',
    Status_Before: rec.Stock_Status,
    Status_After: rec.Stock_Status,
    Reference_ID: rec.Sale_ID || rec.Purchase_ID,
    Invoice_No: rec.Sale_Invoice_Number || rec.Purchase_Invoice_Number,
    Party_Name: rec.Customer_Name,
    ...(rec.Customer_Mobile ? { Party_Mobile: rec.Customer_Mobile } : {}),
    ...(months > 0
      ? { Warranty_Months: months, Warranty_Expiry_Date: rec.Warranty_Expiry_Date }
      : {}),
    Details:
      months === 0
        ? `Cleared warranty coverage for serial ${rec.Serial_Number}.`
        : `Updated warranty to ${months} month(s)${rec.Warranty_Expiry_Date ? ` (expires ${rec.Warranty_Expiry_Date})` : ''}.`,
    Performed_By: actor,
    Created_At: nowIso,
  });

  return rec;
}

export interface EditPurchaseTransactionInput {
  productId?: string;
  quantity?: number;
  purchasePrice?: number;
  gstRate?: number;
  supplierName?: string;
  invoiceNo?: string;
  purchaseDate?: string;
  brand?: string;
  notes?: string;
  performedBy: string;
}

export function executeEditPurchaseTransaction(
  store: BatteryTxStoreShape,
  purchaseId: string,
  input: EditPurchaseTransactionInput
): { purchase: TxPurchaseRecord; currentStock: number } {
  const pur = store.PURCHASES.find((p) => p.Purchase_ID === purchaseId && !p.Is_Deleted);
  if (!pur) {
    throw new TransactionError(404, 'Purchase record not found.');
  }

  const actor = String(input.performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();
  const oldProductId = pur.Product_ID;
  const oldQty = Math.floor(Number(pur.Quantity || 0));

  const targetProductId = String(input.productId || oldProductId).trim();
  const newProduct = store.PRODUCTS.find((p) => p.Product_ID === targetProductId && !p.Is_Deleted);
  if (!newProduct) {
    throw new TransactionError(404, 'Selected product not found.');
  }

  const newQty = input.quantity !== undefined ? Math.floor(Number(input.quantity)) : oldQty;
  if (!Number.isFinite(newQty) || newQty <= 0) {
    throw new TransactionError(400, 'Quantity must be a positive whole number.');
  }

  const newPrice =
    input.purchasePrice !== undefined ? Number(input.purchasePrice) : Number(pur.Purchase_Price || 0);
  if (!Number.isFinite(newPrice) || newPrice <= 0) {
    throw new TransactionError(400, 'Purchase rate must be greater than zero.');
  }

  const linkedSerials = store.BATTERY_SERIALS.filter((s) => s.Purchase_ID === pur.Purchase_ID);
  const soldSerials = linkedSerials.filter((s) => s.Stock_Status === 'SOLD');
  if (soldSerials.length > 0 && (targetProductId !== oldProductId || newQty !== oldQty)) {
    throw new TransactionError(
      409,
      `Cannot change product or quantity on ${pur.Invoice_No}: ${soldSerials.length} battery serial(s) are already sold. You can still update supplier, invoice number, date, rate, GST, and notes.`
    );
  }
  if (linkedSerials.length > 0 && (targetProductId !== oldProductId || newQty !== oldQty)) {
    throw new TransactionError(
      400,
      'This purchase tracks unique battery serial numbers. To change the product or quantity, delete this purchase and record a new entry with matching serial numbers.'
    );
  }

  const oldProduct = store.PRODUCTS.find((p) => p.Product_ID === oldProductId);
  if (targetProductId === oldProductId) {
    const qtyDelta = newQty - oldQty;
    if (qtyDelta !== 0 && oldProduct) {
      const nextStock = oldProduct.Current_Stock + qtyDelta;
      if (nextStock < 0) {
        throw new TransactionError(
          400,
          `Cannot reduce purchase quantity to ${newQty}: current stock is ${oldProduct.Current_Stock} and negative stock is blocked.`
        );
      }
      const before = oldProduct.Current_Stock;
      oldProduct.Current_Stock = nextStock;
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: makeTxId('MOV'),
        Date: nowIso,
        Product_ID: oldProduct.Product_ID,
        Product_Name: oldProduct.Product_Name,
        SKU: oldProduct.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: pur.Purchase_ID,
        Qty_Change: qtyDelta,
        Stock_Before: before,
        Stock_After: nextStock,
        Notes: `Edited purchase ${input.invoiceNo || pur.Invoice_No}: qty ${oldQty} -> ${newQty}`,
        Performed_By: actor,
      });
    }
  } else {
    if (oldProduct) {
      const afterOld = oldProduct.Current_Stock - oldQty;
      if (afterOld < 0) {
        throw new TransactionError(
          400,
          `Cannot move purchase off ${oldProduct.Product_Name}: reversing ${oldQty} unit(s) would make stock negative (current: ${oldProduct.Current_Stock}).`
        );
      }
      const beforeOld = oldProduct.Current_Stock;
      oldProduct.Current_Stock = afterOld;
      store.STOCK_MOVEMENTS.unshift({
        Movement_ID: makeTxId('MOV'),
        Date: nowIso,
        Product_ID: oldProduct.Product_ID,
        Product_Name: oldProduct.Product_Name,
        SKU: oldProduct.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: pur.Purchase_ID,
        Qty_Change: -oldQty,
        Stock_Before: beforeOld,
        Stock_After: afterOld,
        Notes: `Edited purchase ${input.invoiceNo || pur.Invoice_No}: reversed old product`,
        Performed_By: actor,
      });
    }
    const beforeNew = newProduct.Current_Stock;
    const afterNew = beforeNew + newQty;
    newProduct.Current_Stock = afterNew;
    store.STOCK_MOVEMENTS.unshift({
      Movement_ID: makeTxId('MOV'),
      Date: nowIso,
      Product_ID: newProduct.Product_ID,
      Product_Name: newProduct.Product_Name,
      SKU: newProduct.SKU,
      Movement_Type: 'PURCHASE',
      Reference_ID: pur.Purchase_ID,
      Qty_Change: newQty,
      Stock_Before: beforeNew,
      Stock_After: afterNew,
      Notes: `Edited purchase ${input.invoiceNo || pur.Invoice_No}: applied new product`,
      Performed_By: actor,
    });
  }

  const nextSupplier =
    input.supplierName !== undefined ? String(input.supplierName).trim() || pur.Supplier_Name : pur.Supplier_Name;
  const nextInvoiceNo =
    input.invoiceNo !== undefined ? String(input.invoiceNo).trim() || pur.Invoice_No : pur.Invoice_No;
  const nextDateIso = input.purchaseDate
    ? (() => {
        const parsed = new Date(input.purchaseDate);
        return Number.isNaN(parsed.getTime()) ? pur.Date : parsed.toISOString();
      })()
    : pur.Date;
  const nextNotes = input.notes !== undefined ? String(input.notes).trim() : pur.Notes;
  const nextBrand = input.brand !== undefined ? String(input.brand).trim() : pur.Brand;
  const gstRateRaw = input.gstRate !== undefined ? Number(input.gstRate) : Number(pur.Gst_Rate ?? 0);
  const nextGstRate =
    Number.isFinite(gstRateRaw) && gstRateRaw > 0 ? Math.min(28, roundCurrency(gstRateRaw, 2)) : 0;
  const taxableAmount = roundCurrency(newQty * newPrice, 2);
  const gstAmount = nextGstRate > 0 ? roundCurrency((taxableAmount * nextGstRate) / 100, 2) : 0;
  const totalAmount = roundCurrency(taxableAmount + gstAmount, 2);

  pur.Product_ID = newProduct.Product_ID;
  pur.Product_Name = newProduct.Product_Name;
  pur.SKU = newProduct.SKU;
  if (nextBrand) pur.Brand = nextBrand;
  pur.Supplier_Name = nextSupplier;
  pur.Invoice_No = nextInvoiceNo;
  pur.Date = nextDateIso;
  pur.Quantity = newQty;
  pur.Purchase_Price = roundCurrency(newPrice, 2);
  pur.Taxable_Amount = taxableAmount;
  pur.Gst_Rate = nextGstRate;
  pur.Gst_Amount = gstAmount;
  pur.Total_Amount = totalAmount;
  pur.Notes = nextNotes;
  pur.Updated_At = nowIso;
  pur.Updated_By = actor;

  // Keep linked unsold battery serial metadata synchronized
  const nextDateYmd = toDateOnlyString(nextDateIso);
  for (const s of linkedSerials) {
    s.Supplier = nextSupplier;
    s.Purchase_Invoice_Number = nextInvoiceNo;
    s.Purchase_Date = nextDateYmd;
    s.Purchase_Price = roundCurrency(newPrice, 2);
    if (nextNotes) s.Notes = nextNotes;
    s.Updated_At = nowIso;
  }

  return { purchase: pur, currentStock: newProduct.Current_Stock };
}

export interface EditSaleTransactionInput {
  items: SaleLineInput[];
  buyerType?: string;
  buyerName?: string;
  buyerUserId?: string;
  buyerPhone?: string;
  paymentMode?: string;
  creditStatus?: 'PENDING' | 'PAID';
  invoiceNo?: string;
  saleDate?: string;
  manualDiscountAmount?: number;
  gstEnabled?: boolean;
  gstRate?: number;
  walletRedeemAmount?: number;
  performedBy: string;
}

export function executeEditSaleTransaction(
  store: BatteryTxStoreShape,
  saleId: string,
  input: EditSaleTransactionInput
): {
  sale: TxSaleRecord;
  saleItems: TxSaleItemRecord[];
  discountRecord?: MechanicInvoiceDiscountRecord;
  walletEntry?: MechanicRewardLedgerRecord;
  loyaltySummary?: ReturnType<typeof previewMechanicInvoiceLoyalty>;
} {
  const sale = store.SALES.find((s) => s.Sale_ID === saleId && !s.Is_Deleted);
  if (!sale) {
    throw new TransactionError(404, 'Sale invoice not found.');
  }
  if (sale.Status === 'CANCELLED') {
    throw new TransactionError(400, `Cancelled invoice ${sale.Invoice_No} cannot be edited.`);
  }

  const actor = String(input.performedBy || 'owner').trim() || 'owner';
  const nowIso = new Date().toISOString();
  const isDraft = sale.Status === 'DRAFT';
  const nextInvoiceNo = input.invoiceNo !== undefined ? String(input.invoiceNo).trim() : sale.Invoice_No;
  if (!nextInvoiceNo) {
    throw new TransactionError(400, 'Invoice number cannot be empty.');
  }
  if (
    nextInvoiceNo !== sale.Invoice_No &&
    store.SALES.some((s) => s.Sale_ID !== sale.Sale_ID && s.Invoice_No === nextInvoiceNo)
  ) {
    throw new TransactionError(409, `Invoice number "${nextInvoiceNo}" already exists.`);
  }

  // Restore old finalized stock, battery serials, and clear old loyalty entries BEFORE validating the new lines.
  // Any thrown TransactionError rolls back the entire transaction via withStoreTransaction().
  if (!isDraft) {
    restoreFinalizedSaleInventoryAndSerials(store, sale, actor, 'Edited sale invoice (reversed previous)');
    if (Array.isArray(store.MECHANIC_INVOICE_DISCOUNTS)) {
      store.MECHANIC_INVOICE_DISCOUNTS = store.MECHANIC_INVOICE_DISCOUNTS.filter(
        (d) => d.saleId !== sale.Sale_ID
      );
    }
    if (Array.isArray(store.MECHANIC_REWARD_LEDGER)) {
      store.MECHANIC_REWARD_LEDGER = store.MECHANIC_REWARD_LEDGER.filter(
        (e) => e.idempotencyKey !== `WRED:${sale.Sale_ID}` && e.idempotencyKey !== `WREV:${sale.Sale_ID}`
      );
    }
  }

  const buyerTypeRaw = String(input.buyerType || sale.Buyer_Type || 'CUSTOMER').trim().toUpperCase();
  const buyerType: 'CUSTOMER' | 'MECHANIC' = buyerTypeRaw === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER';
  const rawPaymentMode = String(input.paymentMode || sale.Payment_Mode || 'CASH').trim().toUpperCase();
  const paymentMode =
    rawPaymentMode === 'UPI' || rawPaymentMode === 'CREDIT' || rawPaymentMode === 'BANK' || rawPaymentMode === 'CARD'
      ? rawPaymentMode
      : 'CASH';

  const nextBuyerUserId = input.buyerUserId !== undefined ? String(input.buyerUserId).trim() : sale.Buyer_User_ID;
  const linkedBuyer = nextBuyerUserId ? store.USERS.find((u) => u.User_ID === nextBuyerUserId) : undefined;
  const linkedMechanic = linkedBuyer && linkedBuyer.Role === 'MECHANIC' ? linkedBuyer : undefined;
  const nextBuyerName =
    input.buyerName !== undefined
      ? String(input.buyerName).trim() || (linkedBuyer ? linkedBuyer.Full_Name : sale.Buyer_Name)
      : sale.Buyer_Name;
  const nextBuyerPhone =
    input.buyerPhone !== undefined
      ? String(input.buyerPhone).trim()
      : sale.Buyer_Phone || (linkedBuyer ? linkedBuyer.Phone : '');
  const nextDateIso = input.saleDate
    ? (() => {
        const parsed = new Date(input.saleDate);
        return Number.isNaN(parsed.getTime()) ? sale.Date : parsed.toISOString();
      })()
    : sale.Date;
  const saleDateYmd = toDateOnlyString(nextDateIso);

  const rawItems = Array.isArray(input.items) ? input.items : [];
  const { subtotal: grossSubtotal, preparedLines } = resolveSaleLinesAndValidate(
    store,
    rawItems,
    buyerType,
    isDraft,
    saleDateYmd
  );

  // Loyalty discount / wallet calculation for linked mechanics
  let loyaltySummary: ReturnType<typeof previewMechanicInvoiceLoyalty> | undefined;
  let invoiceDiscountPct = 0;
  let invoiceDiscountAmount = 0;
  let walletRedeemedAmount = 0;
  let subtotalAfterLoyalty = roundCurrency(grossSubtotal, 2);
  let appliedSlabId = '';
  let appliedSlabLabel = '';

  const requestedWallet = Number(input.walletRedeemAmount ?? sale.Wallet_Redeemed_Amount ?? 0);
  if (buyerType === 'MECHANIC' && linkedMechanic && !isDraft) {
    loyaltySummary = previewMechanicInvoiceLoyalty(store, {
      mechanicUserId: linkedMechanic.User_ID,
      saleDate: nextDateIso,
      lines: preparedLines.map((l) => ({
        productId: l.product.Product_ID,
        quantity: l.qty,
        unitPrice: l.unitPrice,
      })),
      requestedWalletRedeem: requestedWallet,
    });
    if (requestedWallet > 0 && loyaltySummary.walletRejectedReason) {
      throw new TransactionError(400, loyaltySummary.walletRejectedReason);
    }
    invoiceDiscountPct = loyaltySummary.invoiceDiscountPct;
    invoiceDiscountAmount = loyaltySummary.invoiceDiscountAmount;
    walletRedeemedAmount = loyaltySummary.appliedWalletRedeem;
    subtotalAfterLoyalty = loyaltySummary.subtotalAfterDiscount;
    appliedSlabId = loyaltySummary.appliedSlabId;
    appliedSlabLabel = loyaltySummary.appliedSlabLabel;
  }

  const manualDiscountRaw =
    input.manualDiscountAmount !== undefined
      ? Number(input.manualDiscountAmount)
      : Number(sale.Manual_Discount_Amount ?? 0);
  const manualDiscountAmount =
    Number.isFinite(manualDiscountRaw) && manualDiscountRaw > 0
      ? Math.min(subtotalAfterLoyalty, roundCurrency(manualDiscountRaw, 2))
      : 0;
  const taxableAmount = roundCurrency(Math.max(0, subtotalAfterLoyalty - manualDiscountAmount), 2);

  const gstRateRaw = input.gstRate !== undefined ? Number(input.gstRate) : Number(sale.Gst_Rate ?? 0);
  const gstEnabled =
    input.gstEnabled !== undefined
      ? Boolean(input.gstEnabled && Number.isFinite(gstRateRaw) && gstRateRaw > 0)
      : Boolean(sale.Gst_Enabled && Number.isFinite(gstRateRaw) && gstRateRaw > 0);
  const gstRate = gstEnabled ? Math.min(28, roundCurrency(gstRateRaw, 2)) : 0;
  const gstAmount = gstEnabled ? roundCurrency((taxableAmount * gstRate) / 100, 2) : 0;
  const totalAmount = roundCurrency(Math.max(0, taxableAmount + gstAmount - walletRedeemedAmount), 2);

  const pointsRate =
    buyerType === 'MECHANIC' ? store.SETTINGS.mechanicPointsPer100 : store.SETTINGS.customerPointsPer100;
  const pointsEarned = isDraft ? 0 : calcSalePoints(totalAmount, pointsRate);

  sale.Invoice_No = nextInvoiceNo;
  sale.Date = nextDateIso;
  sale.Buyer_Type = buyerType;
  sale.Buyer_Name = nextBuyerName;
  sale.Buyer_User_ID = linkedBuyer ? linkedBuyer.User_ID : '';
  sale.Buyer_Phone = nextBuyerPhone || undefined;
  sale.Customer_Code = linkedBuyer?.Customer_Code || (buyerType === 'CUSTOMER' ? sale.Customer_Code : undefined);
  sale.Gross_Amount = roundCurrency(grossSubtotal, 2);
  sale.Taxable_Amount = taxableAmount;
  sale.Gst_Enabled = gstEnabled;
  sale.Gst_Rate = gstRate;
  sale.Gst_Amount = gstAmount;
  if (manualDiscountAmount > 0) sale.Manual_Discount_Amount = manualDiscountAmount;
  else delete sale.Manual_Discount_Amount;
  if (buyerType === 'MECHANIC' && linkedMechanic) {
    sale.Invoice_Discount_Pct = invoiceDiscountPct;
    sale.Invoice_Discount_Amount = invoiceDiscountAmount;
    sale.Wallet_Redeemed_Amount = walletRedeemedAmount;
    if (appliedSlabId) {
      sale.Applied_Slab_Id = appliedSlabId;
      sale.Applied_Slab_Label = appliedSlabLabel;
    } else {
      delete sale.Applied_Slab_Id;
      delete sale.Applied_Slab_Label;
    }
  } else {
    delete sale.Invoice_Discount_Pct;
    delete sale.Invoice_Discount_Amount;
    delete sale.Wallet_Redeemed_Amount;
    delete sale.Applied_Slab_Id;
    delete sale.Applied_Slab_Label;
  }
  sale.Subtotal = taxableAmount;
  sale.Total_Amount = totalAmount;
  sale.Points_Earned = pointsEarned;
  sale.Payment_Mode = paymentMode;
  if (!isDraft && paymentMode === 'CREDIT') {
    sale.Credit_Status = input.creditStatus === 'PAID' ? 'PAID' : 'PENDING';
    if (sale.Credit_Status === 'PAID' && !sale.Credit_Paid_At) {
      sale.Credit_Paid_At = nowIso;
    } else if (sale.Credit_Status === 'PENDING') {
      delete sale.Credit_Paid_At;
      delete sale.Credit_Settled_Mode;
    }
  } else {
    delete sale.Credit_Status;
    delete sale.Credit_Paid_At;
    delete sale.Credit_Settled_Mode;
  }
  sale.Updated_At = nowIso;
  sale.Updated_By = actor;

  // Replace previous line items for this invoice
  store.SALE_ITEMS = store.SALE_ITEMS.filter((si) => si.Sale_ID !== sale.Sale_ID);

  if (isDraft) {
    const draftItems: TxSaleItemRecord[] = [];
    const draftReversed: TxSaleItemRecord[] = [];
    preparedLines.forEach((line, idx) => {
      const it: TxSaleItemRecord = {
        Item_ID: makeTxId(`SIT-${idx}`),
        Sale_ID: sale.Sale_ID,
        Product_ID: line.product.Product_ID,
        Product_Name: line.product.Product_Name,
        SKU: line.product.SKU,
        Quantity: line.qty,
        Unit_Price: line.unitPrice,
        Line_Total: line.lineTotal,
        ...(line.isBattery && line.warrantyMonths ? { Warranty_Months: line.warrantyMonths } : {}),
      };
      draftReversed.unshift(it);
      draftItems.push(it);
    });
    store.SALE_ITEMS.unshift(...draftReversed);
    return { sale, saleItems: draftItems };
  }

  let loyaltyArtifacts: { discountRecord?: MechanicInvoiceDiscountRecord; walletEntry?: MechanicRewardLedgerRecord } = {};
  if (loyaltySummary && linkedMechanic) {
    loyaltyArtifacts = recordMechanicInvoiceLoyaltyArtifacts(
      store,
      sale,
      loyaltySummary,
      actor,
      nowIso
    );
  }

  const createdItems = applyFinalizedLinesToStore(
    store,
    sale,
    preparedLines,
    nowIso,
    saleDateYmd,
    actor
  );

  return {
    sale,
    saleItems: createdItems,
    ...(loyaltyArtifacts.discountRecord ? { discountRecord: loyaltyArtifacts.discountRecord } : {}),
    ...(loyaltyArtifacts.walletEntry ? { walletEntry: loyaltyArtifacts.walletEntry } : {}),
    ...(loyaltySummary ? { loyaltySummary } : {}),
  };
}
