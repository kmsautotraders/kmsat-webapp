import * as XLSX from 'xlsx';

export interface SheetProductSnapshot {
  Product_ID: string;
  Product_Name: string;
  SKU: string;
  Category: string;
  Brand?: string;
  MRP: number;
  Retail_Price: number;
  Mechanic_Price: number | null;
  Purchase_Price: number | null;
  Current_Stock: number;
  Minimum_Stock: number;
  Status: 'ACTIVE' | 'INACTIVE';
  Image_URL: string;
  Zoho_Item_ID?: string;
}

export interface ParsedMechanicExcelRow {
  row: number;
  productId: string;
  sku: string;
  productName: string;
  rawMechanicPrice: string;
  parsedMechanicPrice: number | null;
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

export interface MechanicPriceImportPlan {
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
}

function normalizeHeaderKey(raw: string): string {
  return String(raw || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function normalizeNameKey(raw: string): string {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function parseStrictPriceNumber(raw: string): number | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const cleaned = trimmed.replace(/(?:rs\.?|inr)/gi, '').replace(/[₹,\s]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100) / 100;
}

export function parseNullableSheetNumber(raw: unknown): number | null {
  if (raw === '' || raw === null || raw === undefined) return null;
  const cleaned = typeof raw === 'string' ? raw.replace(/[₹,\s]/g, '').trim() : raw;
  if (cleaned === '') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? Math.max(0, Math.round(n * 100) / 100) : null;
}

export function normalizeSheetProductSnapshot(
  raw: Record<string, unknown>,
  _idx?: number
): SheetProductSnapshot | null {
  const pid = String(raw.Product_ID ?? raw.productId ?? raw.product_id ?? '').trim();
  const sku = String(raw.SKU ?? raw.sku ?? '').trim();
  const name = String(raw.Product_Name ?? raw.productName ?? raw.product_name ?? raw.Name ?? raw.name ?? pid).trim();
  if (!pid && !sku && !name) return null;

  const statusRaw = String(raw.Status ?? raw.status ?? 'ACTIVE').trim().toUpperCase();
  const status: 'ACTIVE' | 'INACTIVE' = statusRaw === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  const brand = String(raw.Brand ?? raw.brand ?? '').trim();
  const zohoItemId = String(raw.Zoho_Item_ID ?? raw.zohoItemId ?? raw.zoho_item_id ?? '').trim();

  return {
    Product_ID: pid,
    Product_Name: name || sku || pid,
    SKU: sku,
    Category: String(raw.Category ?? raw.category ?? 'General').trim() || 'General',
    ...(brand ? { Brand: brand } : {}),
    MRP: parseNullableSheetNumber(raw.MRP ?? raw.mrp) ?? 0,
    Retail_Price: parseNullableSheetNumber(raw.Retail_Price ?? raw.retailPrice ?? raw.retail_price) ?? 0,
    Mechanic_Price: parseNullableSheetNumber(raw.Mechanic_Price ?? raw.mechanicPrice ?? raw.mechanic_price),
    Purchase_Price: parseNullableSheetNumber(raw.Purchase_Price ?? raw.purchasePrice ?? raw.purchase_price),
    Current_Stock: Math.max(0, Math.floor(parseNullableSheetNumber(raw.Current_Stock ?? raw.currentStock ?? raw.current_stock) ?? 0)),
    Minimum_Stock: Math.max(0, Math.floor(parseNullableSheetNumber(raw.Minimum_Stock ?? raw.minimumStock ?? raw.minimum_stock) ?? 5)),
    Status: status,
    Image_URL: String(raw.Image_URL ?? raw.imageUrl ?? raw.image_url ?? '').trim(),
    ...(zohoItemId ? { Zoho_Item_ID: zohoItemId } : {}),
  };
}

function readCellAsIdentifierString(sheet: XLSX.WorkSheet, rowIdx0: number, colIdx0: number): string {
  const addr = XLSX.utils.encode_cell({ r: rowIdx0, c: colIdx0 });
  const cell = sheet[addr] as XLSX.CellObject | undefined;
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 's') return String(cell.v).trim();
  if (cell.t === 'n') {
    const formatted = typeof cell.w === 'string' ? cell.w.trim() : '';
    if (formatted && !formatted.includes(',') && !/[eE][+-]?\d+/.test(formatted)) {
      return formatted;
    }
    return String(cell.v).trim();
  }
  return String(cell.w ?? cell.v ?? '').trim();
}

function readCellAsValueString(sheet: XLSX.WorkSheet, rowIdx0: number, colIdx0: number): string {
  const addr = XLSX.utils.encode_cell({ r: rowIdx0, c: colIdx0 });
  const cell = sheet[addr] as XLSX.CellObject | undefined;
  if (!cell || cell.v === undefined || cell.v === null) return '';
  if (cell.t === 'n') return String(cell.v).trim();
  return String(cell.v ?? cell.w ?? '').trim();
}

export function parseMechanicPriceWorkbook(
  buffer: Buffer,
  fileName: string
): { ok: true; rows: ParsedMechanicExcelRow[] } | { ok: false; error: string } {
  const lower = fileName.trim().toLowerCase();
  if (!lower.endsWith('.xlsx') && !lower.endsWith('.xls') && !lower.endsWith('.csv')) {
    return { ok: false, error: 'Only .xlsx, .xls, or .csv files are supported.' };
  }

  let workbook: XLSX.WorkBook;
  try {
    workbook = XLSX.read(buffer, {
      type: 'buffer',
      cellDates: false,
      raw: true,
    });
  } catch {
    return {
      ok: false,
      error: 'Could not read Excel file. Verify it is a valid .xlsx, .xls, or .csv spreadsheet.',
    };
  }

  const firstSheetName = workbook.SheetNames[0];
  if (!firstSheetName) {
    return { ok: false, error: 'The uploaded Excel workbook contains no sheets.' };
  }
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet || !sheet['!ref']) {
    return { ok: false, error: 'The uploaded Excel sheet is empty.' };
  }

  const range = XLSX.utils.decode_range(sheet['!ref']);
  if (range.e.r < range.s.r + 1) {
    return { ok: false, error: 'Spreadsheet has no data rows.' };
  }

  const aliasMap: Record<string, 'Product_ID' | 'Product_Name' | 'SKU' | 'Mechanic_Price'> = {
    productid: 'Product_ID',
    id: 'Product_ID',
    pid: 'Product_ID',
    productcodeid: 'Product_ID',
    productname: 'Product_Name',
    name: 'Product_Name',
    partname: 'Product_Name',
    itemname: 'Product_Name',
    sparepart: 'Product_Name',
    sparepartname: 'Product_Name',
    description: 'Product_Name',
    sku: 'SKU',
    skucode: 'SKU',
    partcode: 'SKU',
    partno: 'SKU',
    partnumber: 'SKU',
    itemcode: 'SKU',
    productcode: 'SKU',
    code: 'SKU',
    mechanicprice: 'Mechanic_Price',
    mechanicrate: 'Mechanic_Price',
    mechanic: 'Mechanic_Price',
    mechprice: 'Mechanic_Price',
    mechrate: 'Mechanic_Price',
    wholesaleprice: 'Mechanic_Price',
    workshopprice: 'Mechanic_Price',
    garageprice: 'Mechanic_Price',
    tradeprice: 'Mechanic_Price',
  };

  let headerRowIdx0 = range.s.r;
  let colMap: Partial<Record<'Product_ID' | 'Product_Name' | 'SKU' | 'Mechanic_Price', number>> = {};
  const maxHeaderRow0 = Math.min(range.s.r + 6, range.e.r);

  for (let r0 = range.s.r; r0 <= maxHeaderRow0; r0++) {
    const candidate: Partial<Record<'Product_ID' | 'Product_Name' | 'SKU' | 'Mechanic_Price', number>> = {};
    for (let c0 = range.s.c; c0 <= range.e.c; c0++) {
      const headerText = readCellAsValueString(sheet, r0, c0);
      const mapped = aliasMap[normalizeHeaderKey(headerText)];
      if (mapped && candidate[mapped] === undefined) {
        candidate[mapped] = c0;
      }
    }
    if ((candidate.Product_ID !== undefined || candidate.SKU !== undefined) && candidate.Mechanic_Price !== undefined) {
      headerRowIdx0 = r0;
      colMap = candidate;
      break;
    }
    if (Object.keys(candidate).length > Object.keys(colMap).length) {
      headerRowIdx0 = r0;
      colMap = candidate;
    }
  }

  if (
    colMap.Mechanic_Price === undefined ||
    (colMap.Product_ID === undefined && colMap.SKU === undefined && colMap.Product_Name === undefined)
  ) {
    return {
      ok: false,
      error:
        'Missing required columns in Excel: Mechanic_Price and an identifier column (Product_ID, SKU, or Product_Name).',
    };
  }

  const parsedRows: ParsedMechanicExcelRow[] = [];
  for (let r0 = headerRowIdx0 + 1; r0 <= range.e.r; r0++) {
    const productId =
      colMap.Product_ID !== undefined ? readCellAsIdentifierString(sheet, r0, colMap.Product_ID) : '';
    const sku =
      colMap.SKU !== undefined ? readCellAsIdentifierString(sheet, r0, colMap.SKU) : '';
    const productName =
      colMap.Product_Name !== undefined ? readCellAsValueString(sheet, r0, colMap.Product_Name) : '';
    const rawMechanicPrice =
      colMap.Mechanic_Price !== undefined ? readCellAsValueString(sheet, r0, colMap.Mechanic_Price) : '';

    if (!productId && !sku && !productName && !rawMechanicPrice) {
      continue;
    }

    parsedRows.push({
      row: r0 + 1,
      productId,
      sku,
      productName,
      rawMechanicPrice,
      parsedMechanicPrice: parseStrictPriceNumber(rawMechanicPrice),
    });
  }

  return { ok: true, rows: parsedRows };
}

export function buildMechanicPriceImportPlan(
  excelRows: ParsedMechanicExcelRow[],
  sheetProducts: SheetProductSnapshot[],
  manualConfirmations: Record<string, string> = {}
): MechanicPriceImportPlan {
  const byPid = new Map<string, SheetProductSnapshot>();
  const bySku = new Map<string, SheetProductSnapshot[]>();
  const byName = new Map<string, SheetProductSnapshot[]>();

  for (const sp of sheetProducts) {
    const pid = String(sp.Product_ID || '').trim();
    const skuUpper = String(sp.SKU || '').trim().toUpperCase();
    const normName = normalizeNameKey(sp.Product_Name || '');
    if (pid) byPid.set(pid, sp);
    if (skuUpper) {
      const list = bySku.get(skuUpper) || [];
      list.push(sp);
      bySku.set(skuUpper, list);
    }
    if (normName) {
      const list = byName.get(normName) || [];
      list.push(sp);
      byName.set(normName, list);
    }
  }

  // Count duplicate identifiers inside the uploaded Excel file itself
  const excelPidCounts = new Map<string, number>();
  const excelSkuOnlyCounts = new Map<string, number>();
  for (const row of excelRows) {
    if (row.parsedMechanicPrice === null) continue;
    const pid = row.productId.trim();
    const skuUpper = row.sku.trim().toUpperCase();
    if (pid) {
      excelPidCounts.set(pid, (excelPidCounts.get(pid) || 0) + 1);
    } else if (skuUpper) {
      excelSkuOnlyCounts.set(skuUpper, (excelSkuOnlyCounts.get(skuUpper) || 0) + 1);
    }
  }

  const itemsToUpdate: MechanicPriceUpdateItem[] = [];
  const unmatchedItems: MechanicPriceUnmatchedItem[] = [];
  const duplicateSkuItems: MechanicPriceDuplicateItem[] = [];
  const missingPriceItems: MechanicPriceMissingItem[] = [];
  const claimedProductIds = new Set<string>();

  const findNameCandidates = (rawName: string): MechanicCandidateMatch[] => {
    const norm = normalizeNameKey(rawName);
    if (!norm) return [];
    const exact = byName.get(norm) || [];
    if (exact.length > 0) {
      return exact.slice(0, 5).map((p) => ({
        productId: p.Product_ID,
        sku: p.SKU,
        productName: p.Product_Name,
        currentMechanicPrice: p.Mechanic_Price,
      }));
    }
    const partial: MechanicCandidateMatch[] = [];
    for (const sp of sheetProducts) {
      if (partial.length >= 5) break;
      const spNorm = normalizeNameKey(sp.Product_Name);
      if (spNorm && (spNorm.includes(norm) || norm.includes(spNorm))) {
        partial.push({
          productId: sp.Product_ID,
          sku: sp.SKU,
          productName: sp.Product_Name,
          currentMechanicPrice: sp.Mechanic_Price,
        });
      }
    }
    return partial;
  };

  let matchedCount = 0;
  let unmatchedCount = 0;
  let duplicateSkuConflicts = 0;
  let missingPricesCount = 0;

  for (const row of excelRows) {
    const pid = row.productId.trim();
    const skuRaw = row.sku.trim();
    const skuUpper = skuRaw.toUpperCase();
    const name = row.productName.trim();

    if (row.parsedMechanicPrice === null) {
      missingPricesCount++;
      missingPriceItems.push({
        row: row.row,
        productId: pid,
        sku: skuRaw,
        productName: name || pid || skuRaw || 'Unnamed',
        rawValue: row.rawMechanicPrice,
        reason: row.rawMechanicPrice
          ? `Invalid Mechanic_Price "${row.rawMechanicPrice}"`
          : 'Mechanic_Price cell is blank',
      });
      continue;
    }

    const mechanicPrice = row.parsedMechanicPrice;
    const manualPid = String(manualConfirmations[String(row.row)] || '').trim();

    if (manualPid) {
      const confirmedProduct = byPid.get(manualPid);
      if (confirmedProduct && !claimedProductIds.has(confirmedProduct.Product_ID)) {
        claimedProductIds.add(confirmedProduct.Product_ID);
        matchedCount++;
        itemsToUpdate.push({
          row: row.row,
          productId: confirmedProduct.Product_ID,
          sku: confirmedProduct.SKU,
          productName: confirmedProduct.Product_Name,
          excelProductName: name,
          matchMethod: 'MANUAL_CONFIRM',
          currentMechanicPrice: confirmedProduct.Mechanic_Price,
          newMechanicPrice: mechanicPrice,
          mrp: confirmedProduct.MRP,
          retailPrice: confirmedProduct.Retail_Price,
          purchasePrice: confirmedProduct.Purchase_Price,
          status: confirmedProduct.Status,
        });
        continue;
      }
    }

    // Rule 1: Match by Product_ID first
    if (pid) {
      if ((excelPidCounts.get(pid) || 0) > 1) {
        duplicateSkuConflicts++;
        const sp = byPid.get(pid);
        duplicateSkuItems.push({
          row: row.row,
          productId: pid,
          sku: skuRaw,
          productName: name || sp?.Product_Name || pid,
          mechanicPrice,
          reason: `Duplicate Product_ID "${pid}" appears multiple times in the uploaded Excel file.`,
          matchingProducts: sp
            ? [
                {
                  productId: sp.Product_ID,
                  sku: sp.SKU,
                  productName: sp.Product_Name,
                  currentMechanicPrice: sp.Mechanic_Price,
                },
              ]
            : [],
        });
        continue;
      }

      const sheetMatch = byPid.get(pid);
      if (sheetMatch) {
        if (claimedProductIds.has(sheetMatch.Product_ID)) {
          duplicateSkuConflicts++;
          duplicateSkuItems.push({
            row: row.row,
            productId: pid,
            sku: skuRaw,
            productName: name || sheetMatch.Product_Name,
            mechanicPrice,
            reason: `Product "${sheetMatch.Product_ID}" already matched an earlier Excel row.`,
            matchingProducts: [
              {
                productId: sheetMatch.Product_ID,
                sku: sheetMatch.SKU,
                productName: sheetMatch.Product_Name,
                currentMechanicPrice: sheetMatch.Mechanic_Price,
              },
            ],
          });
          continue;
        }
        claimedProductIds.add(sheetMatch.Product_ID);
        matchedCount++;
        itemsToUpdate.push({
          row: row.row,
          productId: sheetMatch.Product_ID,
          sku: sheetMatch.SKU,
          productName: sheetMatch.Product_Name,
          excelProductName: name,
          matchMethod: 'Product_ID',
          currentMechanicPrice: sheetMatch.Mechanic_Price,
          newMechanicPrice: mechanicPrice,
          mrp: sheetMatch.MRP,
          retailPrice: sheetMatch.Retail_Price,
          purchasePrice: sheetMatch.Purchase_Price,
          status: sheetMatch.Status,
        });
        continue;
      }

      unmatchedCount++;
      unmatchedItems.push({
        row: row.row,
        productId: pid,
        sku: skuRaw,
        productName: name || 'Unnamed',
        mechanicPrice,
        reason: `Product_ID "${pid}" not found in Google Sheets PRODUCTS.`,
        candidateMatches: [
          ...(skuUpper ? (bySku.get(skuUpper) || []).map((p) => ({
            productId: p.Product_ID,
            sku: p.SKU,
            productName: p.Product_Name,
            currentMechanicPrice: p.Mechanic_Price,
          })) : []),
          ...findNameCandidates(name),
        ].slice(0, 5),
      });
      continue;
    }

    // Rule 2: If Product_ID is unavailable, match by SKU ONLY when SKU identifies exactly one product
    if (skuUpper) {
      if ((excelSkuOnlyCounts.get(skuUpper) || 0) > 1) {
        const sheetMatches = bySku.get(skuUpper) || [];
        duplicateSkuConflicts++;
        duplicateSkuItems.push({
          row: row.row,
          productId: '',
          sku: skuRaw,
          productName: name || skuRaw,
          mechanicPrice,
          reason: `Duplicate SKU "${skuRaw}" appears multiple times in the uploaded Excel file without Product_ID.`,
          matchingProducts: sheetMatches.map((p) => ({
            productId: p.Product_ID,
            sku: p.SKU,
            productName: p.Product_Name,
            currentMechanicPrice: p.Mechanic_Price,
          })),
        });
        continue;
      }

      const sheetMatches = bySku.get(skuUpper) || [];
      if (sheetMatches.length === 1) {
        const matchedProduct = sheetMatches[0];
        if (claimedProductIds.has(matchedProduct.Product_ID)) {
          duplicateSkuConflicts++;
          duplicateSkuItems.push({
            row: row.row,
            productId: '',
            sku: skuRaw,
            productName: name || matchedProduct.Product_Name,
            mechanicPrice,
            reason: `Product "${matchedProduct.Product_ID}" (SKU ${skuRaw}) was already matched by an earlier Excel row.`,
            matchingProducts: [
              {
                productId: matchedProduct.Product_ID,
                sku: matchedProduct.SKU,
                productName: matchedProduct.Product_Name,
                currentMechanicPrice: matchedProduct.Mechanic_Price,
              },
            ],
          });
          continue;
        }
        claimedProductIds.add(matchedProduct.Product_ID);
        matchedCount++;
        itemsToUpdate.push({
          row: row.row,
          productId: matchedProduct.Product_ID,
          sku: matchedProduct.SKU,
          productName: matchedProduct.Product_Name,
          excelProductName: name,
          matchMethod: 'SKU',
          currentMechanicPrice: matchedProduct.Mechanic_Price,
          newMechanicPrice: mechanicPrice,
          mrp: matchedProduct.MRP,
          retailPrice: matchedProduct.Retail_Price,
          purchasePrice: matchedProduct.Purchase_Price,
          status: matchedProduct.Status,
        });
        continue;
      }

      if (sheetMatches.length > 1) {
        duplicateSkuConflicts++;
        duplicateSkuItems.push({
          row: row.row,
          productId: '',
          sku: skuRaw,
          productName: name || skuRaw,
          mechanicPrice,
          reason: `SKU "${skuRaw}" belongs to ${sheetMatches.length} products in Google Sheets. Provide Product_ID or confirm manually.`,
          matchingProducts: sheetMatches.map((p) => ({
            productId: p.Product_ID,
            sku: p.SKU,
            productName: p.Product_Name,
            currentMechanicPrice: p.Mechanic_Price,
          })),
        });
        continue;
      }

      unmatchedCount++;
      unmatchedItems.push({
        row: row.row,
        productId: '',
        sku: skuRaw,
        productName: name || 'Unnamed',
        mechanicPrice,
        reason: `SKU "${skuRaw}" not found in Google Sheets PRODUCTS.`,
        candidateMatches: findNameCandidates(name),
      });
      continue;
    }

    // Rule 3: Never match using Product_Name alone without manual confirmation
    unmatchedCount++;
    unmatchedItems.push({
      row: row.row,
      productId: '',
      sku: '',
      productName: name || 'Unnamed',
      mechanicPrice,
      reason: name
        ? 'Product_ID and SKU missing — Product_Name alone requires manual confirmation.'
        : 'Row has no Product_ID, SKU, or Product_Name.',
      candidateMatches: findNameCandidates(name),
    });
  }

  return {
    totalExcelRows: excelRows.length,
    matchedCount,
    unmatchedCount,
    duplicateSkuConflicts,
    missingPricesCount,
    itemsToUpdateCount: itemsToUpdate.length,
    itemsToUpdate,
    unmatchedItems,
    duplicateSkuItems,
    missingPriceItems,
  };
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

export function verifyMechanicPriceReadback(
  itemsToUpdate: MechanicPriceUpdateItem[],
  preSnapshotByPid: Map<string, SheetProductSnapshot>,
  postSnapshotProducts: SheetProductSnapshot[],
  batchErrorsByPid: Map<string, string>
): {
  verifiedUpdatedCount: number;
  verifiedFailedCount: number;
  results: MechanicPriceVerifiedResultRow[];
} {
  const postByPid = new Map<string, SheetProductSnapshot>();
  for (const p of postSnapshotProducts) {
    postByPid.set(String(p.Product_ID).trim(), p);
  }

  let verifiedUpdatedCount = 0;
  let verifiedFailedCount = 0;
  const results: MechanicPriceVerifiedResultRow[] = [];

  for (const item of itemsToUpdate) {
    const pid = String(item.productId).trim();
    const pre = preSnapshotByPid.get(pid);
    const post = postByPid.get(pid);
    const batchErr = batchErrorsByPid.get(pid);

    if (batchErr) {
      verifiedFailedCount++;
      results.push({
        row: item.row,
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        matchMethod: item.matchMethod,
        previousMechanicPrice: item.currentMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedSheetMechanicPrice: post ? post.Mechanic_Price : null,
        otherColumnsPreserved: true,
        status: 'FAILED',
        message: batchErr,
      });
      continue;
    }

    if (!post) {
      verifiedFailedCount++;
      results.push({
        row: item.row,
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        matchMethod: item.matchMethod,
        previousMechanicPrice: item.currentMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedSheetMechanicPrice: null,
        otherColumnsPreserved: false,
        status: 'FAILED',
        message: 'Product missing from Google Sheets during read-back verification.',
      });
      continue;
    }

    const savedMech = post.Mechanic_Price;
    const priceMatched = savedMech !== null && Math.abs(savedMech - item.newMechanicPrice) < 0.001;
    const otherPreserved = pre
      ? pre.Product_Name === post.Product_Name &&
        pre.SKU === post.SKU &&
        pre.Category === post.Category &&
        Math.abs(pre.MRP - post.MRP) < 0.001 &&
        Math.abs(pre.Retail_Price - post.Retail_Price) < 0.001 &&
        Math.abs((pre.Purchase_Price ?? 0) - (post.Purchase_Price ?? 0)) < 0.001 &&
        pre.Current_Stock === post.Current_Stock &&
        pre.Minimum_Stock === post.Minimum_Stock &&
        pre.Status === post.Status &&
        pre.Image_URL === post.Image_URL
      : true;

    if (priceMatched && otherPreserved) {
      verifiedUpdatedCount++;
      results.push({
        row: item.row,
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        matchMethod: item.matchMethod,
        previousMechanicPrice: item.currentMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedSheetMechanicPrice: savedMech,
        otherColumnsPreserved: true,
        status: 'UPDATED',
        message: 'Updated and verified in Google Sheets.',
      });
    } else {
      verifiedFailedCount++;
      results.push({
        row: item.row,
        productId: pid,
        sku: item.sku,
        productName: item.productName,
        matchMethod: item.matchMethod,
        previousMechanicPrice: item.currentMechanicPrice,
        newMechanicPrice: item.newMechanicPrice,
        verifiedSheetMechanicPrice: savedMech,
        otherColumnsPreserved: otherPreserved,
        status: 'FAILED',
        message: !priceMatched
          ? `Read-back mismatch: expected ₹${item.newMechanicPrice}, found ${savedMech === null ? 'empty' : `₹${savedMech}`}.`
          : 'Unexpected non-Mechanic_Price column drift detected during read-back.',
      });
    }
  }

  return {
    verifiedUpdatedCount,
    verifiedFailedCount,
    results,
  };
}

export interface StoredMechanicPriceImportReport {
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
}

export function buildMechanicPriceReportWorkbookBuffer(
  report: StoredMechanicPriceImportReport,
  format: 'xlsx' | 'csv'
): Buffer {
  const wb = XLSX.utils.book_new();
  const detailRows: Array<Record<string, unknown>> = [];

  for (const r of report.results) {
    detailRows.push({
      Row: r.row,
      Status: r.status,
      Product_ID: r.productId,
      SKU: r.sku,
      Product_Name: r.productName,
      Match_Method: r.matchMethod,
      Previous_Mechanic_Price: r.previousMechanicPrice ?? '',
      New_Mechanic_Price: r.newMechanicPrice,
      Verified_Sheet_Mechanic_Price: r.verifiedSheetMechanicPrice ?? '',
      Other_Columns_Preserved: r.otherColumnsPreserved ? 'YES' : 'NO',
      Message: r.message,
    });
  }
  for (const d of report.duplicateSkuItems) {
    detailRows.push({
      Row: d.row,
      Status: 'FAILED_DUPLICATE_CONFLICT',
      Product_ID: d.productId,
      SKU: d.sku,
      Product_Name: d.productName,
      Match_Method: 'NONE',
      Previous_Mechanic_Price: '',
      New_Mechanic_Price: d.mechanicPrice ?? '',
      Verified_Sheet_Mechanic_Price: '',
      Other_Columns_Preserved: 'YES',
      Message: d.reason,
    });
  }
  for (const u of report.unmatchedItems) {
    detailRows.push({
      Row: u.row,
      Status: 'UNMATCHED',
      Product_ID: u.productId,
      SKU: u.sku,
      Product_Name: u.productName,
      Match_Method: 'NONE',
      Previous_Mechanic_Price: '',
      New_Mechanic_Price: u.mechanicPrice ?? '',
      Verified_Sheet_Mechanic_Price: '',
      Other_Columns_Preserved: 'YES',
      Message: u.reason,
    });
  }
  for (const m of report.missingPriceItems) {
    detailRows.push({
      Row: m.row,
      Status: 'SKIPPED_MISSING_PRICE',
      Product_ID: m.productId,
      SKU: m.sku,
      Product_Name: m.productName,
      Match_Method: 'NONE',
      Previous_Mechanic_Price: '',
      New_Mechanic_Price: m.rawValue,
      Verified_Sheet_Mechanic_Price: '',
      Other_Columns_Preserved: 'YES',
      Message: m.reason,
    });
  }

  const wsDetails = XLSX.utils.json_to_sheet(detailRows);
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Import_Result');

  if (format === 'csv') {
    const csv = XLSX.utils.sheet_to_csv(wsDetails);
    return Buffer.from(csv, 'utf8');
  }

  const summaryRows = [
    { Metric: 'Import_ID', Value: report.importId },
    { Metric: 'Created_At', Value: report.createdAt },
    { Metric: 'Source_File', Value: report.fileName },
    { Metric: 'Performed_By', Value: report.performedBy },
    { Metric: 'Updated_Verified', Value: report.updated },
    { Metric: 'Skipped_Missing_Price', Value: report.skipped },
    { Metric: 'Unmatched', Value: report.unmatched },
    { Metric: 'Failed_Or_Duplicate_Conflict', Value: report.failed },
    { Metric: 'Total_Sheet_Products_Verified', Value: report.totalVerified },
  ];
  const wsSummary = XLSX.utils.json_to_sheet(summaryRows);
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  const wsBackup = XLSX.utils.json_to_sheet(
    report.backups.map((b) => ({
      Product_ID: b.productId,
      SKU: b.sku,
      Product_Name: b.productName,
      Previous_Mechanic_Price: b.previousMechanicPrice ?? '',
      New_Mechanic_Price: b.newMechanicPrice,
    }))
  );
  XLSX.utils.book_append_sheet(wb, wsBackup, 'Pre_Update_Backup');

  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}
