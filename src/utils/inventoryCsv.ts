import type { OwnerProduct } from '../types';

export const INVENTORY_CSV_HEADERS = [
  'Product_ID',
  'SKU',
  'Product_Name',
  'Category',
  'Brand',
  'Purchase_Price',
  'Mechanic_Price',
  'Retail_Price',
  'MRP',
  'Current_Stock',
  'Minimum_Stock',
  'Stock_Cost_Value',
  'Stock_Retail_Value',
  'Status',
  'Zoho_Item_ID',
  'Image_URL',
] as const;

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

export function sanitizeCsvString(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!text) return '';
  return FORMULA_PREFIX_RE.test(text) ? `'${text}` : text;
}

export function escapeCsvField(value: unknown, isNumeric = false): string {
  const raw = isNumeric
    ? typeof value === 'number' && Number.isFinite(value)
      ? String(value)
      : ''
    : sanitizeCsvString(value);

  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function formatMoney(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0.00';
  return num.toFixed(2);
}

function formatInteger(value: unknown): string {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0';
  return String(Math.trunc(num));
}

export function buildInventoryCsv(products: readonly OwnerProduct[]): string {
  const lines: string[] = [INVENTORY_CSV_HEADERS.join(',')];

  for (const product of products) {
    const stock = Number.isFinite(Number(product.Current_Stock)) ? Math.trunc(Number(product.Current_Stock)) : 0;
    const purchasePrice = Number.isFinite(Number(product.Purchase_Price)) ? Number(product.Purchase_Price) : 0;
    const retailPrice = Number.isFinite(Number(product.Retail_Price)) ? Number(product.Retail_Price) : 0;

    const row = [
      escapeCsvField(product.Product_ID),
      escapeCsvField(product.SKU),
      escapeCsvField(product.Product_Name),
      escapeCsvField(product.Category),
      escapeCsvField(product.Brand || ''),
      escapeCsvField(Number(formatMoney(purchasePrice)), true),
      escapeCsvField(Number(formatMoney(product.Mechanic_Price)), true),
      escapeCsvField(Number(formatMoney(retailPrice)), true),
      escapeCsvField(Number(formatMoney(product.MRP)), true),
      escapeCsvField(Number(formatInteger(stock)), true),
      escapeCsvField(Number(formatInteger(product.Minimum_Stock)), true),
      escapeCsvField(Number((stock * purchasePrice).toFixed(2)), true),
      escapeCsvField(Number((stock * retailPrice).toFixed(2)), true),
      escapeCsvField(product.Status || 'ACTIVE'),
      escapeCsvField(product.Zoho_Item_ID || ''),
      escapeCsvField(product.Image_URL || ''),
    ];

    lines.push(row.join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export function formatInventoryCsvFilename(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `KMS_Inventory_${year}-${month}-${day}.csv`;
}
