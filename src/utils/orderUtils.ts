import type { OrderRequestItem, OrderRequestRecord, OrderStatus } from '../types';

const VALID_ORDER_STATUSES = new Set<OrderStatus>([
  'NEW',
  'PENDING',
  'CONFIRMED',
  'PROCESSING',
  'READY_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
]);

function normalizeOrderItems(rawItems: unknown): OrderRequestItem[] {
  if (!Array.isArray(rawItems)) return [];
  const items: OrderRequestItem[] = [];
  for (const raw of rawItems) {
    if (!raw || typeof raw !== 'object') continue;
    const it = raw as Record<string, unknown>;
    const qtyRaw = Number(it.Quantity ?? it.quantity ?? 1);
    const qty = Number.isFinite(qtyRaw) && qtyRaw > 0 ? Math.floor(qtyRaw) : 1;
    const unitRaw = Number(it.Unit_Price ?? it.unitPrice ?? 0);
    const unitPrice = Number.isFinite(unitRaw) && unitRaw >= 0 ? unitRaw : 0;
    const lineRaw = Number(it.Line_Total ?? it.lineTotal ?? unitPrice * qty);
    const lineTotal = Number.isFinite(lineRaw) && lineRaw >= 0 ? lineRaw : unitPrice * qty;
    items.push({
      Product_ID: String(it.Product_ID ?? it.productId ?? '').trim(),
      Product_Name: String(it.Product_Name ?? it.productName ?? it.SKU ?? it.sku ?? 'Spare Part').trim(),
      SKU: String(it.SKU ?? it.sku ?? '').trim(),
      Quantity: qty,
      Unit_Price: unitPrice,
      Line_Total: lineTotal,
    });
  }
  return items;
}

export function normalizeOrderRecord(raw: unknown): OrderRequestRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const orderIdRaw = String(r.Order_ID ?? r.orderId ?? '').trim();
  const orderNoRaw = String(r.Order_No ?? r.orderNo ?? '').trim();
  const orderId = orderIdRaw || orderNoRaw;
  const orderNo = orderNoRaw || orderIdRaw;
  if (!orderId || !orderNo) return null;

  const rawBuyerType = String(r.Buyer_Type ?? r.buyerType ?? 'CUSTOMER').trim().toUpperCase();
  const buyerType: 'CUSTOMER' | 'MECHANIC' = rawBuyerType === 'MECHANIC' ? 'MECHANIC' : 'CUSTOMER';

  const rawStatus = String(r.Status ?? r.status ?? 'PENDING').trim().toUpperCase() as OrderStatus;
  const status: OrderStatus = VALID_ORDER_STATUSES.has(rawStatus) ? rawStatus : 'PENDING';

  const items = normalizeOrderItems(r.Items ?? r.items);
  const rawKind = String(r.Request_Kind ?? r.requestKind ?? '').trim().toUpperCase();
  const requestKind: 'ORDER' | 'SEARCH_ENQUIRY' =
    rawKind === 'SEARCH_ENQUIRY' ? 'SEARCH_ENQUIRY' : 'ORDER';

  const totalAmountRaw = Number(r.Total_Amount ?? r.totalAmount ?? 0);
  const totalAmount = Number.isFinite(totalAmountRaw) && totalAmountRaw >= 0 ? totalAmountRaw : 0;

  const estimatedPointsRaw = Number(r.Estimated_Points ?? r.estimatedPoints ?? 0);
  const estimatedPoints =
    Number.isFinite(estimatedPointsRaw) && estimatedPointsRaw >= 0 ? Math.floor(estimatedPointsRaw) : 0;

  const subtotalRaw = r.Subtotal ?? r.subtotal;
  const gstAmountRaw = r.Gst_Amount ?? r.gstAmount;
  const totalQtyRaw = r.Total_Qty ?? r.totalQty;

  return {
    Order_ID: orderId,
    Order_No: orderNo,
    Date: String(r.Date ?? r.date ?? new Date().toISOString()).trim(),
    Buyer_Type: buyerType,
    Buyer_Name: String(r.Buyer_Name ?? r.buyerName ?? r.Customer_Name ?? r.customerName ?? 'Customer').trim() || 'Customer',
    Contact_Phone: String(r.Contact_Phone ?? r.contactPhone ?? r.Customer_Phone ?? r.customerPhone ?? '').trim(),
    Buyer_User_ID: String(r.Buyer_User_ID ?? r.buyerUserId ?? '').trim(),
    Customer_Code: String(r.Customer_Code ?? r.customerCode ?? '').trim() || undefined,
    Request_Kind: requestKind,
    Search_Query: String(r.Search_Query ?? r.searchQuery ?? '').trim() || undefined,
    Notes: String(r.Notes ?? r.notes ?? '').trim(),
    Items: items,
    ...(subtotalRaw !== undefined && Number.isFinite(Number(subtotalRaw)) ? { Subtotal: Number(subtotalRaw) } : {}),
    ...(gstAmountRaw !== undefined && Number.isFinite(Number(gstAmountRaw)) ? { Gst_Amount: Number(gstAmountRaw) } : {}),
    ...(r.Gst_Enabled !== undefined || r.gstEnabled !== undefined
      ? { Gst_Enabled: Boolean(r.Gst_Enabled ?? r.gstEnabled) }
      : {}),
    ...(totalQtyRaw !== undefined && Number.isFinite(Number(totalQtyRaw))
      ? { Total_Qty: Math.max(0, Math.floor(Number(totalQtyRaw))) }
      : {}),
    Total_Amount: totalAmount,
    Estimated_Points: estimatedPoints,
    Status: status,
    ...(r.Staff_User_ID || r.staffUserId
      ? { Staff_User_ID: String(r.Staff_User_ID ?? r.staffUserId).trim() }
      : {}),
    ...(r.Staff_Code || r.staffCode ? { Staff_Code: String(r.Staff_Code ?? r.staffCode).trim() } : {}),
    ...(r.Staff_Name || r.staffName ? { Staff_Name: String(r.Staff_Name ?? r.staffName).trim() } : {}),
    ...(r.Updated_At || r.updatedAt ? { Updated_At: String(r.Updated_At ?? r.updatedAt).trim() } : {}),
  };
}

export function normalizeOrderList(rawList: unknown): OrderRequestRecord[] {
  if (!Array.isArray(rawList)) return [];
  const normalized: OrderRequestRecord[] = [];
  for (const entry of rawList) {
    const rec = normalizeOrderRecord(entry);
    if (rec) normalized.push(rec);
  }
  return normalized;
}

export function extractOrderPayload(data: unknown): OrderRequestRecord | null {
  if (!data || typeof data !== 'object') return null;
  const obj = data as Record<string, unknown>;
  if (obj.order && typeof obj.order === 'object') {
    return normalizeOrderRecord(obj.order);
  }
  if (obj.Order_ID || obj.orderId || obj.Order_No || obj.orderNo) {
    return normalizeOrderRecord(obj);
  }
  return null;
}
