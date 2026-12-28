/**
 * KMS AUTO TRADERS — Two Wheeler Spare Parts Stock Management System
 * Google Apps Script Secure Backend (Code.gs v4.2)
 *
 * Architecture:
 * - Google Sheets acts as the private database (never shared publicly).
 * - Executes as "Me" (the sheet owner) with Web App access "Anyone".
 * - Read API (GET ?page=api&action=health | products | search&q=...) returns JSON.
 * - Plain GET /exec (without page=api) returns an HTML status page.
 * - All write operations (add/update products, Current_Stock updates, image upload,
 *   purchases, sales, category batch, mechanic price batch) execute via authenticated POST with HMAC session tokens.
 * - Optimized for sub-second reads and batch writes (single getValues()/setValues(),
 *   execution-scoped memoization, chunked ScriptCache for PRODUCTS, non-locking reads,
 *   optional pagination, and execution-time monitoring).
 */

var API_VERSION = '4.2';
var STORAGE_HARDENING = 'FLUSH_READBACK_LOCK_V1';
var WRITE_LOCK_TIMEOUT_MS = 25000;
var SAFE_EXECUTION_BUDGET_MS = 35000;
var PRODUCTS_CACHE_TTL_SEC = 120;
var PRODUCTS_CACHE_MAX_CHUNK_BYTES = 80000;
var PRODUCTS_CACHE_VERSION_KEY = 'KMS_PROD_CACHE_VER_V1';
var PRODUCTS_CACHE_META_PREFIX = 'KMS_PROD_META_V1_';
var PRODUCTS_CACHE_CHUNK_PREFIX = 'KMS_PROD_CHUNK_V1_';

var SHEETS = {
  PRODUCTS: 'PRODUCTS',
  USERS: 'USERS',
  PURCHASES: 'PURCHASES',
  SALES: 'SALES',
  SALE_ITEMS: 'SALE_ITEMS',
  STOCK_MOVEMENTS: 'STOCK_MOVEMENTS',
  ORDERS: 'ORDERS',
  SETTINGS: 'SETTINGS'
};

var HEADERS = {
  PRODUCTS: [
    'Product_ID', 'Product_Name', 'SKU', 'Category', 'Brand',
    'MRP', 'Retail_Price', 'Mechanic_Price', 'Purchase_Price',
    'Current_Stock', 'Minimum_Stock', 'Status', 'Image_URL', 'Zoho_Item_ID'
  ],
  USERS: [
    'User_ID', 'Username', 'Full_Name', 'Phone', 'Role',
    'Password_Hash', 'Salt', 'Active', 'Created_At'
  ],
  PURCHASES: [
    'Purchase_ID', 'Date', 'Supplier_Name', 'Invoice_No',
    'Product_ID', 'Product_Name', 'SKU', 'Quantity',
    'Purchase_Price', 'Total_Amount', 'Notes', 'Entered_By'
  ],
  SALES: [
    'Sale_ID', 'Date', 'Invoice_No', 'Buyer_Type', 'Buyer_Name',
    'Buyer_User_ID', 'Subtotal', 'Total_Amount', 'Points_Earned', 'Payment_Mode', 'Entered_By'
  ],
  SALE_ITEMS: [
    'Item_ID', 'Sale_ID', 'Product_ID', 'Product_Name',
    'SKU', 'Quantity', 'Unit_Price', 'Line_Total'
  ],
  STOCK_MOVEMENTS: [
    'Movement_ID', 'Date', 'Product_ID', 'Product_Name', 'SKU',
    'Movement_Type', 'Reference_ID', 'Qty_Change', 'Stock_Before',
    'Stock_After', 'Notes', 'Performed_By'
  ],
  ORDERS: [
    'Order_ID', 'Date', 'Customer_Name', 'Customer_Phone', 'Vehicle_Model',
    'Items_Summary', 'Total_Amount', 'Status', 'Notes', 'Entered_By',
    'Order_No', 'Buyer_Type', 'Buyer_User_ID', 'Customer_Code',
    'Request_Kind', 'Search_Query', 'Estimated_Points', 'Items_JSON',
    'Staff_User_ID', 'Staff_Code', 'Staff_Name', 'Idempotency_Key', 'Updated_At'
  ],
  SETTINGS: ['Key', 'Value']
};

var READ_ONLY_POST_ACTIONS = {
  health: true,
  ping: true,
  testConnection: true,
  diagnostics: true,
  status: true,
  version: true,
  authStatus: true,
  checkOwnerPasswordStatus: true,
  login: true,
  mechanicLogin: true,
  staffLogin: true,
  verifySession: true,
  products: true,
  getProducts: true,
  getAllProducts: true,
  product: true,
  getProduct: true,
  productDetails: true,
  getProductDetails: true,
  getProductBySku: true,
  categories: true,
  getCategories: true,
  getProductCategories: true,
  images: true,
  productImages: true,
  getProductImages: true,
  search: true,
  getCustomerProducts: true,
  getMechanicProducts: true,
  getOwnerDashboard: true,
  getOwnerProducts: true,
  getPurchases: true,
  getSales: true,
  getStockMovements: true,
  getUsers: true,
  getSettings: true,
  getOrders: true,
  getCustomerLedger: true,
  getMechanicLedger: true,
  productImage: true,
  storageAudit: true,
  verifyStorage: true
};

var CANONICAL_USER_HEADER_ALIASES = {
  userid: 'User_ID',
  uid: 'User_ID',
  id: 'User_ID',
  username: 'Username',
  user: 'Username',
  loginid: 'Username',
  login: 'Username',
  fullname: 'Full_Name',
  name: 'Full_Name',
  displayname: 'Full_Name',
  phone: 'Phone',
  mobile: 'Phone',
  mobilenumber: 'Phone',
  mobileno: 'Phone',
  phonenumber: 'Phone',
  phoneno: 'Phone',
  contact: 'Phone',
  role: 'Role',
  userrole: 'Role',
  passwordhash: 'Password_Hash',
  hash: 'Password_Hash',
  salt: 'Salt',
  active: 'Active',
  isactive: 'Active',
  enabled: 'Active',
  status: 'Active',
  createdat: 'Created_At'
};

var CANONICAL_PRODUCT_HEADER_ALIASES = {
  productid: 'Product_ID',
  itemid: 'Product_ID',
  productname: 'Product_Name',
  itemname: 'Product_Name',
  partname: 'Product_Name',
  sku: 'SKU',
  partno: 'SKU',
  partnumber: 'SKU',
  itemcode: 'SKU',
  category: 'Category',
  brand: 'Brand',
  mrp: 'MRP',
  maxretailprice: 'MRP',
  maximumretailprice: 'MRP',
  mrpinr: 'MRP',
  mrprs: 'MRP',
  retailprice: 'Retail_Price',
  retailpriceinr: 'Retail_Price',
  retailpricers: 'Retail_Price',
  sellingprice: 'Retail_Price',
  saleprice: 'Retail_Price',
  mechanicprice: 'Mechanic_Price',
  mechanicpriceinr: 'Mechanic_Price',
  mechanicpricers: 'Mechanic_Price',
  mechprice: 'Mechanic_Price',
  mechanicrate: 'Mechanic_Price',
  workshopprice: 'Mechanic_Price',
  traderate: 'Mechanic_Price',
  purchaseprice: 'Purchase_Price',
  purchasepriceinr: 'Purchase_Price',
  purchasepricers: 'Purchase_Price',
  costprice: 'Purchase_Price',
  buyprice: 'Purchase_Price',
  buyingprice: 'Purchase_Price',
  landingprice: 'Purchase_Price',
  currentstock: 'Current_Stock',
  stock: 'Current_Stock',
  availableqty: 'Current_Stock',
  qty: 'Current_Stock',
  quantity: 'Current_Stock',
  minimumstock: 'Minimum_Stock',
  minstock: 'Minimum_Stock',
  reorderlevel: 'Minimum_Stock',
  status: 'Status',
  imageurl: 'Image_URL',
  image: 'Image_URL',
  photourl: 'Image_URL',
  zohoitemid: 'Zoho_Item_ID',
  stockavailability: 'Stock_Availability',
  lowstock: 'Low_Stock'
};

/* -------------------- EXECUTION CONTEXT, CACHE & MONITORING -------------------- */

var __KMS_EXEC_CTX__ = null;

function resetExecutionContext_(operationName, startedAtMs) {
  __KMS_EXEC_CTX__ = {
    operationName: String(operationName || 'request'),
    startedAt: startedAtMs || Date.now(),
    softLimitMs: SAFE_EXECUTION_BUDGET_MS,
    spreadsheet: null,
    sheets: {},
    headers: {},
    grids: {},
    objects: {},
    cacheHit: false,
    sheetReads: 0,
    sheetWrites: 0
  };
  return __KMS_EXEC_CTX__;
}

function getExecutionContext_(operationName) {
  if (!__KMS_EXEC_CTX__) {
    return resetExecutionContext_(operationName || 'direct', Date.now());
  }
  return __KMS_EXEC_CTX__;
}

function createExecMonitor_(operationName, softLimitMs) {
  var ctx = getExecutionContext_(operationName);
  var startMs = ctx.startedAt || Date.now();
  var limitMs = softLimitMs || ctx.softLimitMs || SAFE_EXECUTION_BUDGET_MS;
  return {
    operationName: operationName || ctx.operationName || 'operation',
    startedAt: startMs,
    softLimitMs: limitMs,
    elapsedMs: function () {
      return Math.max(0, Date.now() - startMs);
    },
    remainingMs: function () {
      return Math.max(0, limitMs - (Date.now() - startMs));
    },
    assertBudget: function (phase) {
      var elapsed = Date.now() - startMs;
      if (elapsed > limitMs) {
        throw new Error(
          'Execution time budget exceeded (' + elapsed + 'ms / ' + limitMs + 'ms) during ' +
          (phase || operationName || 'operation') +
          '. Retry with a smaller batch or pass page/limit pagination parameters.'
        );
      }
      return elapsed;
    },
    meta: function () {
      return {
        executionMs: Math.max(0, Date.now() - startMs),
        cacheHit: Boolean(ctx.cacheHit)
      };
    }
  };
}

function attachTimingMeta_(payload, monitor, extra) {
  if (!payload || typeof payload !== 'object') return payload;
  var ctx = getExecutionContext_();
  var elapsed = monitor ? monitor.elapsedMs() : Math.max(0, Date.now() - ctx.startedAt);
  payload.executionMs = elapsed;
  if (extra && typeof extra === 'object') {
    var keys = Object.keys(extra);
    for (var i = 0; i < keys.length; i++) {
      payload[keys[i]] = extra[keys[i]];
    }
  }
  if (elapsed > 10000 && typeof console !== 'undefined' && console.warn) {
    console.warn('[KMS_GAS_SLOW]', ctx.operationName, elapsed + 'ms', 'reads=' + ctx.sheetReads, 'writes=' + ctx.sheetWrites);
  }
  return payload;
}

function getSpreadsheet_() {
  var ctx = getExecutionContext_();
  if (ctx.spreadsheet) {
    return ctx.spreadsheet;
  }
  var ss = null;
  try {
    ss = SpreadsheetApp.getActiveSpreadsheet();
  } catch (_) {
    ss = null;
  }
  if (!ss && typeof PropertiesService !== 'undefined') {
    try {
      var propId = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
      if (propId && typeof SpreadsheetApp.openById === 'function') {
        ss = SpreadsheetApp.openById(String(propId).trim());
      }
    } catch (_) {}
  }
  if (!ss) {
    throw new Error(
      'Active Google Spreadsheet is unavailable. Open your Google Sheet -> Extensions -> Apps Script to bind this script, or set Script Property SPREADSHEET_ID in Project Settings.'
    );
  }
  ctx.spreadsheet = ss;
  return ss;
}

function getScriptCacheSafe_() {
  if (typeof CacheService === 'undefined' || !CacheService || typeof CacheService.getScriptCache !== 'function') {
    return null;
  }
  try {
    return CacheService.getScriptCache();
  } catch (_) {
    return null;
  }
}

function getProductsCacheVersion_(cache) {
  if (!cache) return '1';
  try {
    var v = cache.get(PRODUCTS_CACHE_VERSION_KEY);
    return v ? String(v) : '1';
  } catch (_) {
    return '1';
  }
}

function readProductsGridFromScriptCache_() {
  var cache = getScriptCacheSafe_();
  if (!cache) return null;
  try {
    var ver = getProductsCacheVersion_(cache);
    var metaRaw = cache.get(PRODUCTS_CACHE_META_PREFIX + ver);
    if (!metaRaw) return null;
    var meta = JSON.parse(metaRaw);
    if (!meta || !meta.chunks || meta.chunks <= 0) return null;

    var chunkKeys = [];
    for (var i = 0; i < meta.chunks; i++) {
      chunkKeys.push(PRODUCTS_CACHE_CHUNK_PREFIX + ver + '_' + i);
    }
    var chunkMap = typeof cache.getAll === 'function' ? cache.getAll(chunkKeys) : null;
    var parts = [];
    for (var c = 0; c < chunkKeys.length; c++) {
      var part = chunkMap ? chunkMap[chunkKeys[c]] : cache.get(chunkKeys[c]);
      if (typeof part !== 'string') {
        return null;
      }
      parts.push(part);
    }
    var values = JSON.parse(parts.join(''));
    if (!Array.isArray(values) || values.length === 0) return null;
    return values;
  } catch (_) {
    return null;
  }
}

function writeProductsGridToScriptCache_(values) {
  var cache = getScriptCacheSafe_();
  if (!cache || !Array.isArray(values) || values.length === 0) return;
  try {
    var serialized = JSON.stringify(values);
    if (!serialized) return;
    var ver = String(Date.now());
    var chunks = [];
    for (var pos = 0; pos < serialized.length; pos += PRODUCTS_CACHE_MAX_CHUNK_BYTES) {
      chunks.push(serialized.slice(pos, pos + PRODUCTS_CACHE_MAX_CHUNK_BYTES));
    }
    if (chunks.length > 25) return; // Guard total cache space

    var toPut = {};
    for (var i = 0; i < chunks.length; i++) {
      toPut[PRODUCTS_CACHE_CHUNK_PREFIX + ver + '_' + i] = chunks[i];
    }
    toPut[PRODUCTS_CACHE_META_PREFIX + ver] = JSON.stringify({
      chunks: chunks.length,
      rows: values.length,
      cachedAt: Date.now()
    });
    toPut[PRODUCTS_CACHE_VERSION_KEY] = ver;

    if (typeof cache.putAll === 'function') {
      cache.putAll(toPut, PRODUCTS_CACHE_TTL_SEC);
    } else {
      var keys = Object.keys(toPut);
      for (var k = 0; k < keys.length; k++) {
        cache.put(keys[k], toPut[keys[k]], PRODUCTS_CACHE_TTL_SEC);
      }
    }
  } catch (_) {
    // Non-fatal: Sheet read remains authoritative
  }
}

function invalidateProductsScriptCache_() {
  var cache = getScriptCacheSafe_();
  if (!cache) return;
  try {
    var prevVer = getProductsCacheVersion_(cache);
    if (prevVer) {
      cache.remove(PRODUCTS_CACHE_META_PREFIX + prevVer);
    }
    // Bump version so any concurrent reader ignores stale chunks immediately
    cache.put(PRODUCTS_CACHE_VERSION_KEY, String(Date.now() + Math.floor(Math.random() * 1000)), PRODUCTS_CACHE_TTL_SEC);
  } catch (_) {}
}

function invalidateSheetCache_(sheetName) {
  var ctx = __KMS_EXEC_CTX__;
  if (ctx) {
    if (sheetName) {
      delete ctx.headers[sheetName];
      delete ctx.grids[sheetName];
      delete ctx.objects[sheetName];
    } else {
      ctx.headers = {};
      ctx.grids = {};
      ctx.objects = {};
    }
  }
  if (!sheetName || sheetName === SHEETS.PRODUCTS) {
    invalidateProductsScriptCache_();
  }
}

/* -------------------- PAGINATION & HEADER UTILITIES -------------------- */

function shouldPaginateRequest_(req) {
  if (!req || typeof req !== 'object') return false;
  return (
    req.page !== undefined ||
    req.pageNumber !== undefined ||
    req.limit !== undefined ||
    req.pageSize !== undefined ||
    req.offset !== undefined
  ) && String(req.page || '').toLowerCase() !== 'api';
}

function parsePaginationInput_(req) {
  if (!req || typeof req !== 'object') return null;
  var hasPageNum = req.pageNumber !== undefined || (req.page !== undefined && String(req.page).toLowerCase() !== 'api');
  var hasLimit = req.limit !== undefined || req.pageSize !== undefined;
  var hasOffset = req.offset !== undefined;
  if (!hasPageNum && !hasLimit && !hasOffset) return null;

  var rawLimit = Number(req.limit !== undefined ? req.limit : (req.pageSize !== undefined ? req.pageSize : 100));
  var limit = isFinite(rawLimit) && rawLimit > 0 ? Math.min(500, Math.floor(rawLimit)) : 100;

  var rawOffset = req.offset !== undefined ? Number(req.offset) : NaN;
  var rawPage = req.pageNumber !== undefined ? Number(req.pageNumber) : (String(req.page || '').toLowerCase() !== 'api' ? Number(req.page) : NaN);

  var offset;
  var page;
  if (isFinite(rawOffset) && rawOffset >= 0) {
    offset = Math.floor(rawOffset);
    page = Math.floor(offset / limit) + 1;
  } else {
    page = isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;
    offset = (page - 1) * limit;
  }
  return { page: page, limit: limit, offset: offset };
}

function shouldOmitProductsPayload_(req) {
  if (!req || typeof req !== 'object') return false;
  if (req.metaOnly === true || String(req.metaOnly || '').trim().toLowerCase() === 'true') return true;
  if (req.includeProducts === false || String(req.includeProducts || '').trim().toLowerCase() === 'false') return true;
  if (req.limit !== undefined && String(req.limit).trim() !== '' && Number(req.limit) === 0) return true;
  return false;
}

function paginateItems_(items, req) {
  var pag = parsePaginationInput_(req);
  if (!pag) {
    return {
      items: items,
      total: items.length,
      pagination: null
    };
  }
  var total = items.length;
  var sliced = items.slice(pag.offset, pag.offset + pag.limit);
  return {
    items: sliced,
    total: total,
    pagination: {
      page: pag.page,
      limit: pag.limit,
      offset: pag.offset,
      total: total,
      returned: sliced.length,
      totalPages: Math.max(1, Math.ceil(total / pag.limit)),
      hasMore: pag.offset + sliced.length < total
    }
  };
}

function normalizeHeaderKey_(headerName) {
  return String(headerName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function resolveCanonicalUserHeader_(headerName) {
  var raw = String(headerName || '').replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim();
  if (!raw) return '';
  var norm = normalizeHeaderKey_(raw);
  if (CANONICAL_USER_HEADER_ALIASES[norm]) {
    return CANONICAL_USER_HEADER_ALIASES[norm];
  }
  return '';
}

function findSheetCaseInsensitive_(ss, sheetName) {
  if (!ss) return null;
  var exact = ss.getSheetByName(sheetName);
  if (exact) return exact;
  if (typeof ss.getSheets !== 'function') return null;
  var targetNorm = String(sheetName || '').replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim().toUpperCase();
  var allSheets = ss.getSheets();
  for (var i = 0; i < allSheets.length; i++) {
    var candidateName = String(allSheets[i].getName() || '').replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ').trim().toUpperCase();
    if (candidateName === targetNorm) {
      return allSheets[i];
    }
  }
  return null;
}

function cleanInvisibleAndTrim_(val) {
  if (val === undefined || val === null) return '';
  return String(val)
    .replace(/[\u00A0\u200B-\u200D\uFEFF]/g, ' ')
    .trim()
    .replace(/^'+/, '')
    .trim();
}

function normalizeUserIdentifier_(val) {
  return cleanInvisibleAndTrim_(val).toLowerCase();
}

function normalizePhoneDigits_(val) {
  if (val === undefined || val === null || val === '') return '';
  var str;
  if (typeof val === 'number') {
    str = isFinite(val) ? String(Math.round(val)) : '';
  } else {
    str = cleanInvisibleAndTrim_(val);
    if (/^\d+(\.\d+)?e[+-]?\d+$/i.test(str)) {
      var asNum = Number(str);
      if (isFinite(asNum)) str = String(Math.round(asNum));
    }
  }
  var digits = str.replace(/\D/g, '');
  if (digits.length === 12 && digits.slice(0, 2) === '91') {
    return digits.slice(2);
  }
  if (digits.length === 11 && digits.charAt(0) === '0') {
    return digits.slice(1);
  }
  return digits;
}

function isPhoneLookupInput_(rawInput) {
  var cleaned = cleanInvisibleAndTrim_(rawInput);
  if (!cleaned) return false;
  if (!/^[+\d\s\-().]+$/.test(cleaned)) return false;
  var digits = normalizePhoneDigits_(cleaned);
  return digits.length === 10;
}

function getMaskedSpreadsheetId_(ss) {
  try {
    if (!ss || typeof ss.getId !== 'function') return '';
    var id = String(ss.getId() || '').trim();
    if (!id) return '';
    if (id.length <= 10) return '****';
    return id.slice(0, 4) + '…' + id.slice(-6);
  } catch (_) {
    return '';
  }
}

function logAuthDiagnostic_(level, event) {
  try {
    if (typeof console === 'undefined') return;
    var safe = {
      ts: new Date().toISOString(),
      apiVersion: API_VERSION,
      action: event.action || 'login',
      outcome: event.outcome || 'UNKNOWN',
      reasonCode: event.reasonCode || '',
      identifierKind: event.identifierKind || 'unknown',
      expectedRole: event.expectedRole || '',
      usersSheetFound: Boolean(event.usersSheetFound),
      usersSheetName: event.usersSheetName || '',
      rowCount: Number(event.rowCount || 0),
      candidateCount: Number(event.candidateCount || 0),
      hasMissingAuthFields: Boolean(event.hasMissingAuthFields),
      activeCheck: event.activeCheck || 'SKIPPED',
      roleCheck: event.roleCheck || 'SKIPPED'
    };
    if (level === 'warn' && console.warn) {
      console.warn('[KMS_AUTH]', JSON.stringify(safe));
    } else if (console.log) {
      console.log('[KMS_AUTH]', JSON.stringify(safe));
    }
  } catch (_) {}
}

function resolveCanonicalProductHeader_(headerName) {
  var raw = String(headerName || '').trim();
  if (!raw) return '';
  var norm = normalizeHeaderKey_(raw);
  if (CANONICAL_PRODUCT_HEADER_ALIASES[norm]) {
    return CANONICAL_PRODUCT_HEADER_ALIASES[norm];
  }
  return '';
}

function findHeaderColNumber_(headers, targetHeader) {
  var targetNorm = normalizeHeaderKey_(targetHeader);
  var targetCanonical = resolveCanonicalProductHeader_(targetHeader) || targetHeader;
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || '').trim() === targetHeader) return i + 1;
  }
  for (var j = 0; j < headers.length; j++) {
    if (normalizeHeaderKey_(headers[j]) === targetNorm) return j + 1;
  }
  for (var k = 0; k < headers.length; k++) {
    if (resolveCanonicalProductHeader_(headers[k]) === targetCanonical) return k + 1;
  }
  return 0;
}

function parseSheetNumericValue_(val) {
  if (val === undefined || val === null || val === '') return null;
  if (typeof val === 'number') {
    return isFinite(val) ? Math.round(val * 100) / 100 : null;
  }
  var cleaned = String(val).replace(/[₹,\s]/g, '').trim();
  if (!cleaned) return null;
  var parsed = Number(cleaned);
  return isFinite(parsed) ? Math.round(parsed * 100) / 100 : null;
}

function pickProductField_(obj, keys) {
  if (!obj || typeof obj !== 'object') return undefined;
  for (var i = 0; i < keys.length; i++) {
    var k = keys[i];
    if (obj[k] !== undefined && obj[k] !== null && String(obj[k]).trim() !== '') {
      return obj[k];
    }
  }
  var objKeys = Object.keys(obj);
  for (var j = 0; j < keys.length; j++) {
    var targetNorm = normalizeHeaderKey_(keys[j]);
    for (var m = 0; m < objKeys.length; m++) {
      var okKey = objKeys[m];
      if (normalizeHeaderKey_(okKey) === targetNorm) {
        var val = obj[okKey];
        if (val !== undefined && val !== null && String(val).trim() !== '') {
          return val;
        }
      }
    }
  }
  return undefined;
}

function resolveUpdatedPrice_(obj, keys, existingVal) {
  var existingNum = parseSheetNumericValue_(existingVal);
  var raw = pickProductField_(obj, keys);
  if (raw === undefined || raw === null || String(raw).trim() === '') {
    return existingNum !== null && existingNum > 0 ? existingNum : 0;
  }
  var parsed = parseSheetNumericValue_(raw);
  if (parsed === null || parsed <= 0) {
    return existingNum !== null && existingNum > 0 ? existingNum : 0;
  }
  return parsed;
}

function formatOwnerProductRecord_(p, opts) {
  var omitImages = Boolean(opts && opts.omitImages);
  var pid = String(pickProductField_(p, ['Product_ID', 'productId', 'product_id']) || '').trim();
  var name = String(pickProductField_(p, ['Product_Name', 'productName', 'product_name']) || pid).trim();
  var sku = String(pickProductField_(p, ['SKU', 'sku']) || '').trim();
  var cat = String(pickProductField_(p, ['Category', 'category']) || 'General').trim() || 'General';
  var brand = String(pickProductField_(p, ['Brand', 'brand']) || '').trim();
  var mrp = Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['MRP', 'mrp'])) || 0);
  var retailPrice = Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Retail_Price', 'retailPrice', 'retail_price'])) || 0);
  var mechanicPrice = Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Mechanic_Price', 'mechanicPrice', 'mechanic_price'])) || 0);
  var purchasePrice = Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Purchase_Price', 'purchasePrice', 'purchase_price'])) || 0);
  var currentStock = Math.max(0, Math.floor(parseSheetNumericValue_(pickProductField_(p, ['Current_Stock', 'currentStock', 'current_stock'])) || 0));
  var minimumStockRaw = parseSheetNumericValue_(pickProductField_(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock']));
  var minimumStock = minimumStockRaw !== null ? Math.max(0, Math.floor(minimumStockRaw)) : 5;
  var status = String(pickProductField_(p, ['Status', 'status']) || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  var imageUrl = omitImages ? '' : sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
  var zohoItemId = String(pickProductField_(p, ['Zoho_Item_ID', 'zohoItemId', 'zoho_item_id']) || '').trim();

  var out = {
    Product_ID: pid,
    Product_Name: name,
    SKU: sku,
    Category: cat,
    Brand: brand,
    MRP: mrp,
    Retail_Price: retailPrice,
    Mechanic_Price: mechanicPrice,
    Purchase_Price: purchasePrice,
    Current_Stock: currentStock,
    Minimum_Stock: minimumStock,
    Status: status,
    Image_URL: imageUrl,
    Zoho_Item_ID: zohoItemId,
    productId: pid,
    productName: name,
    sku: sku,
    category: cat,
    brand: brand,
    mrp: mrp,
    retailPrice: retailPrice,
    mechanicPrice: mechanicPrice,
    purchasePrice: purchasePrice,
    currentStock: currentStock,
    minimumStock: minimumStock,
    status: status,
    imageUrl: imageUrl,
    product_id: pid,
    product_name: name,
    retail_price: retailPrice,
    mechanic_price: mechanicPrice,
    purchase_price: purchasePrice,
    current_stock: currentStock,
    minimum_stock: minimumStock,
    image_url: imageUrl,
    zoho_item_id: zohoItemId
  };
  if (p && p._rowNumber !== undefined) {
    out._rowNumber = p._rowNumber;
  }
  return out;
}

function getSheetHeaders(sheet, sheetName) {
  var ctx = getExecutionContext_();
  if (sheetName && ctx.headers[sheetName]) {
    return ctx.headers[sheetName].slice();
  }
  if (sheetName && ctx.grids[sheetName] && ctx.grids[sheetName][0]) {
    var cachedHeaders = ctx.grids[sheetName][0].map(function (h) { return String(h || '').trim(); });
    ctx.headers[sheetName] = cachedHeaders;
    return cachedHeaders.slice();
  }
  var lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return HEADERS[sheetName].slice();
  var row = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  var mapped = row.map(function (h) { return String(h || '').trim(); });
  if (sheetName) {
    ctx.headers[sheetName] = mapped;
  }
  return mapped.slice();
}

function ensureSheet(name) {
  var ctx = getExecutionContext_();
  if (ctx.sheets[name] && ctx.headers[name]) {
    return ctx.sheets[name];
  }
  var ss = getSpreadsheet_();
  var sheet = ctx.sheets[name] || findSheetCaseInsensitive_(ss, name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  ctx.sheets[name] = sheet;

  var required = HEADERS[name];
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    sheet.getRange(1, 1, 1, required.length).setValues([required]);
    sheet.getRange(1, 1, 1, required.length)
      .setBackground('#14532D')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
    ctx.headers[name] = required.slice();
    return sheet;
  }

  // Preserve existing column order and append only missing required columns (matching normalized header names)
  var existingHeaders = getSheetHeaders(sheet, name);
  var missing = [];
  for (var i = 0; i < required.length; i++) {
    if (findHeaderColNumber_(existingHeaders, required[i]) === 0) {
      missing.push(required[i]);
    }
  }
  if (missing.length > 0) {
    var startCol = existingHeaders.length + 1;
    sheet.getRange(1, startCol, 1, missing.length)
      .setValues([missing])
      .setBackground('#14532D')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold');
    ctx.headers[name] = existingHeaders.concat(missing);
    delete ctx.grids[name];
    delete ctx.objects[name];
  } else {
    ctx.headers[name] = existingHeaders;
  }
  return sheet;
}

/**
 * Run this function ONCE from the Apps Script Editor to initialize all 7 sheets
 * and authorize Google Sheets + Google Drive permissions.
 */
function setupSheets() {
  resetExecutionContext_('setupSheets', Date.now());
  var ss = getSpreadsheet_();
  Object.keys(HEADERS).forEach(function (name) {
    ensureSheet(name);
  });

  var props = PropertiesService.getScriptProperties();
  if (!props.getProperty('TOKEN_SECRET')) {
    props.setProperty('TOKEN_SECRET', Utilities.getUuid() + '-' + Utilities.getUuid());
  }

  var settingsSheet = ss.getSheetByName(SHEETS.SETTINGS);
  if (settingsSheet && settingsSheet.getLastRow() <= 1) {
    settingsSheet.getRange(2, 1, 4, 2).setValues([
      ['BUSINESS_NAME', 'KMS AUTO TRADERS'],
      ['SUBTITLE', 'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM'],
      ['CURRENCY', 'INR'],
      ['LOW_STOCK_ALERT', 'TRUE']
    ]);
  }
  invalidateSheetCache_(null);
}

/* -------------------- HTTP ENTRYPOINTS -------------------- */

function parsePostRequestBody_(e) {
  var params = (e && e.parameter) || {};
  var rawBody = (e && e.postData && typeof e.postData.contents === 'string') ? e.postData.contents : '';
  var trimmed = rawBody.trim();

  if (!trimmed) {
    if (params.payload && typeof params.payload === 'string') {
      try {
        var fromParam = JSON.parse(params.payload);
        if (fromParam && typeof fromParam === 'object') return fromParam;
      } catch (_) {}
    }
    var outEmpty = {};
    var pKeys = Object.keys(params);
    for (var pk = 0; pk < pKeys.length; pk++) {
      outEmpty[pKeys[pk]] = params[pKeys[pk]];
    }
    return outEmpty;
  }

  try {
    var parsed = JSON.parse(trimmed);
    if (parsed && typeof parsed === 'object') {
      return parsed;
    }
    throw new Error('Request body must be a JSON object.');
  } catch (jsonErr) {
    var postType = String((e && e.postData && e.postData.type) || '').toLowerCase();
    var looksForm = postType.indexOf('application/x-www-form-urlencoded') !== -1 ||
      (trimmed.indexOf('=') !== -1 && trimmed.charAt(0) !== '{' && trimmed.charAt(0) !== '[');
    if (looksForm) {
      var formObj = {};
      var pairs = trimmed.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var pair = pairs[i];
        if (!pair) continue;
        var eqIdx = pair.indexOf('=');
        var rawK = eqIdx === -1 ? pair : pair.slice(0, eqIdx);
        var rawV = eqIdx === -1 ? '' : pair.slice(eqIdx + 1);
        var k = decodeURIComponent(rawK.replace(/\+/g, ' '));
        var v = decodeURIComponent(rawV.replace(/\+/g, ' '));
        formObj[k] = v;
      }
      if (formObj.payload) {
        try {
          var nested = JSON.parse(formObj.payload);
          if (nested && typeof nested === 'object') return nested;
        } catch (_) {}
      }
      return formObj;
    }
    throw jsonErr;
  }
}

function dispatchProductListAction_(token, req, fallbackQuery) {
  var q = String((req && (req.q || req.query)) || fallbackQuery || '').trim();
  if (token) {
    var authPayload = verifyToken(token, ['OWNER', 'MECHANIC']);
    if (String(authPayload.role).toUpperCase() === 'OWNER') {
      return handleOwnerProducts(token, req);
    }
    return handleMechanicProducts(token, req);
  }
  if (typeof handleApiProducts === 'function') {
    return handleApiProducts(q, req);
  }
  return attachTimingMeta_({ ok: false, success: false, error: 'Products API handler not found.' });
}

function doGet(e) {
  var sendJson = function (payload) {
    if (typeof jsonResponse === 'function') {
      return jsonResponse(payload);
    }
    return ContentService
      .createTextOutput(JSON.stringify(payload))
      .setMimeType(ContentService.MimeType.JSON);
  };

  var serveHtmlPage = function (fileName, pageTitle) {
    return HtmlService
      .createHtmlOutputFromFile(fileName)
      .setTitle(pageTitle)
      .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
  };

  var params = (e && e.parameter) || {};
  var page = String(params.page || '').trim().toLowerCase();
  var action = String(params.action || '').trim();
  var format = String(params.format || '').trim().toLowerCase();
  resetExecutionContext_('GET:' + (action || page || 'health'), Date.now());

  try {
    var apiVersion = typeof API_VERSION !== 'undefined' ? API_VERSION : '4.1';

    // 1. Explicit HTML portal routing only when requested
    if (!action) {
      if (page === 'mechanic') {
        return serveHtmlPage('Mechanic', 'KMS AUTO TRADERS — Mechanic Login');
      }
      if (page === 'mechanic-import') {
        return serveHtmlPage('MechanicPriceImport', 'KMS AUTO TRADERS — Mechanic Price Import');
      }
      if (page === 'index' || page === 'ui' || format === 'html') {
        try {
          return serveHtmlPage('Index', 'KMS AUTO TRADERS');
        } catch (indexErr) {
          return HtmlService.createHtmlOutput(
            '<!doctype html><html><head><title>KMS AUTO TRADERS</title>' +
            '<meta name="viewport" content="width=device-width,initial-scale=1"></head>' +
            '<body style="font-family:system-ui,sans-serif;padding:24px;max-width:600px;margin:auto;color:#0f172a">' +
            '<h1 style="margin:0 0 8px">KMS AUTO TRADERS</h1>' +
            '<p style="color:#475569;margin:0 0 16px">Apps Script API v' + apiVersion + ' is deployed.</p>' +
            '<ul style="color:#334155;font-size:14px;line-height:1.8">' +
            '<li><code>?page=api&amp;action=health</code> — API health check (JSON)</li>' +
            '<li><code>?page=api&amp;action=products</code> — Read active products (JSON)</li>' +
            '<li><code>?page=api&amp;action=product&amp;sku=SKU</code> — Product details by SKU or Product_ID (JSON)</li>' +
            '<li><code>?page=api&amp;action=categories</code> — Product categories (JSON)</li>' +
            '<li><code>?page=api&amp;action=productImages</code> — Product image URLs (JSON)</li>' +
            '<li><code>?page=api&amp;action=search&amp;q=TERM</code> — Search products (JSON)</li>' +
            '</ul></body></html>'
          );
        }
      }
    }

    // 2. Connection health check (also default JSON response for bare /exec or ?page=api)
    if (!action || action === 'health' || action === 'ping' || action === 'testConnection') {
      return sendJson(attachTimingMeta_({
        ok: true,
        success: true,
        message: 'KMS Google Sheets API Connected',
        version: apiVersion
      }));
    }
    if (action === 'diagnostics' || action === 'status' || action === 'version') {
      return sendJson(handleDiagnostics());
    }

    var getToken = String(params.token || '').trim();

    if (action === 'products' || action === 'getProducts' || action === 'getAllProducts') {
      return sendJson(dispatchProductListAction_(getToken, params, params.q || params.query || ''));
    }
    if (action === 'product' || action === 'getProduct' || action === 'productDetails' || action === 'getProductDetails' || action === 'getProductBySku') {
      return sendJson(handleGetProductDetails(getToken, params));
    }
    if (action === 'categories' || action === 'getCategories' || action === 'getProductCategories') {
      return sendJson(handleGetCategories(params));
    }
    if (action === 'images' || action === 'productImages' || action === 'getProductImages') {
      return sendJson(handleGetProductImages(params));
    }
    if (action === 'getOwnerDashboard') {
      return sendJson(handleOwnerDashboard(getToken, params));
    }
    if (action === 'getOwnerProducts') {
      return sendJson(handleOwnerProducts(getToken, params));
    }
    if (action === 'getMechanicProducts') {
      return sendJson(handleMechanicProducts(getToken, params));
    }
    if (action === 'getCustomerProducts') {
      return sendJson(handleCustomerProducts(params));
    }
    if (action === 'getOrders') {
      return sendJson(handleGetOrders(getToken));
    }
    if (action === 'getUsers') {
      return sendJson(handleGetUsers(getToken));
    }
    if (action === 'getPurchases') {
      return sendJson(handleGetPurchases(getToken));
    }
    if (action === 'getSales') {
      return sendJson(handleGetSales(getToken));
    }
    if (action === 'getStockMovements') {
      return sendJson(handleGetStockMovements(getToken));
    }
    if (action === 'getSettings') {
      return sendJson(handleGetSettings(getToken));
    }
    if (action === 'storageAudit' || action === 'verifyStorage') {
      return sendJson(handleStorageAudit(getToken));
    }
    if (action === 'search') {
      if (typeof handleApiProducts === 'function') {
        return sendJson(handleApiProducts(String(params.q || params.query || ''), params));
      }
      return sendJson(attachTimingMeta_({ ok: false, success: false, error: 'Search API handler not found.' }));
    }
    if (action === 'productImage') {
      if (!(params.id || params.fileId) && (params.sku || params.SKU || params.productId || params.Product_ID)) {
        return sendJson(handleGetProductImages(params));
      }
      return sendJson(handleProductImage(params));
    }
    if (action === 'authStatus') {
      if (typeof handleAuthStatus === 'function') {
        return sendJson(handleAuthStatus());
      }
      return sendJson(attachTimingMeta_({ ok: false, success: false, error: 'Auth status handler not found.' }));
    }

    return sendJson(attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Invalid API action: ' + action
    }));
  } catch (err) {
    return sendJson(attachTimingMeta_({
      ok: false,
      success: false,
      error: err && err.message ? err.message : String(err)
    }));
  }
}

function doPost(e) {
  var startedAt = Date.now();
  var lock = null;
  var lockAcquired = false;

  try {
    var body;
    try {
      body = parsePostRequestBody_(e);
    } catch (parseErr) {
      resetExecutionContext_('POST:invalid_json', startedAt);
      return jsonResponse(attachTimingMeta_({ ok: false, success: false, error: 'Invalid JSON request body.' }));
    }

    var params = (e && e.parameter) || {};
    var page = String((body && body.page) || params.page || '').trim().toLowerCase();
    var action = String((body && body.action) || params.action || '').trim();
    var token = String((body && body.token) || params.token || '').trim();

    resetExecutionContext_('POST:' + (action || page || 'unknown'), startedAt);

    if (page === 'api' && (action === 'health' || action === 'ping' || action === 'testConnection')) {
      return jsonResponse(attachTimingMeta_({
        ok: true,
        success: true,
        message: 'KMS Google Sheets API Connected',
        version: API_VERSION
      }));
    }

    // Read-only actions bypass ScriptLock so concurrent Android/Web reads never wait
    if (!READ_ONLY_POST_ACTIONS[action]) {
      if (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function') {
        lock = LockService.getScriptLock();
        try {
          if (typeof lock.tryLock === 'function') {
            lockAcquired = Boolean(lock.tryLock(WRITE_LOCK_TIMEOUT_MS));
          } else {
            lock.waitLock(WRITE_LOCK_TIMEOUT_MS);
            lockAcquired = true;
          }
        } catch (lockErr) {
          lockAcquired = false;
        }
        if (!lockAcquired) {
          return jsonResponse(attachTimingMeta_({
            ok: false,
            success: false,
            verified: false,
            errorCode: 'LOCK_TIMEOUT',
            error: 'Another write is currently updating Google Sheets. Please retry in a few seconds.'
          }));
        }
      }
    }

    switch (action) {
      case 'health':
      case 'ping':
      case 'testConnection':
        var ownerConfiguredVal = false;
        try {
          ownerConfiguredVal = Boolean(handleAuthStatus().ownerConfigured);
        } catch (_) {}
        return jsonResponse(attachTimingMeta_({
          ok: true,
          success: true,
          message: 'KMS Google Sheets API Connected',
          version: API_VERSION,
          ownerConfigured: ownerConfiguredVal
        }));
      case 'diagnostics':
      case 'status':
      case 'version':
        return jsonResponse(handleDiagnostics());
      case 'authStatus':
        return jsonResponse(handleAuthStatus());
      case 'checkOwnerPasswordStatus':
        return jsonResponse(handleCheckOwnerPasswordStatus(body));
      case 'setupMissingOwnerPassword':
        return jsonResponse(handleSetupMissingOwnerPassword(body));
      case 'resetOwnerPassword':
        return jsonResponse(handleResetOwnerPassword(body, token));
      case 'claimOwner':
        return jsonResponse(handleClaimOwner(body));
      case 'login':
        return jsonResponse(handleLogin(body));
      case 'mechanicLogin':
        return jsonResponse(handleMechanicLogin(body));
      case 'staffLogin':
        return jsonResponse(handleStaffLogin(body));
      case 'verifySession':
        return jsonResponse(handleVerifySession(token, body));
      case 'products':
      case 'getProducts':
      case 'getAllProducts':
        return jsonResponse(dispatchProductListAction_(token, body, params.q || params.query || ''));
      case 'product':
      case 'getProduct':
      case 'productDetails':
      case 'getProductDetails':
      case 'getProductBySku':
        return jsonResponse(handleGetProductDetails(token, body));
      case 'categories':
      case 'getCategories':
      case 'getProductCategories':
        return jsonResponse(handleGetCategories(body));
      case 'images':
      case 'productImages':
      case 'getProductImages':
        return jsonResponse(handleGetProductImages(body));
      case 'search':
        return jsonResponse(handleApiProducts(String((body && (body.q || body.query)) || params.q || ''), body));
      case 'getCustomerProducts':
        return jsonResponse(handleCustomerProducts(body));
      case 'getMechanicProducts':
        return jsonResponse(handleMechanicProducts(token, body));
      case 'getOwnerDashboard':
        return jsonResponse(handleOwnerDashboard(token, body));
      case 'getOwnerProducts':
        return jsonResponse(handleOwnerProducts(token, body));
      case 'saveProduct':
      case 'updateProduct':
        return jsonResponse(handleSaveProduct(token, body));
      case 'updateStock':
        return jsonResponse(handleUpdateStock(token, body));
      case 'uploadProductImage':
        return jsonResponse(handleUploadProductImage(token, body));
      case 'productImage':
        if (!(body && (body.id || body.fileId)) && body && (body.sku || body.SKU || body.productId || body.Product_ID)) {
          return jsonResponse(handleGetProductImages(body));
        }
        return jsonResponse(handleProductImage(body));
      case 'syncProductsBatch':
        return jsonResponse(handleSyncProductsBatch(token, body));
      case 'updateProductsCategoryBatch':
        return jsonResponse(handleUpdateProductsCategoryBatch(token, body));
      case 'updateMechanicPricesBatch':
        return jsonResponse(handleUpdateMechanicPricesBatch(token, body));
      case 'updatePricesBatch':
        return jsonResponse(handleUpdatePricesBatch(token, body));
      case 'deleteProduct':
        return jsonResponse(handleDeleteProduct(token, body));
      case 'recordPurchase':
        return jsonResponse(handleRecordPurchase(token, body));
      case 'getPurchases':
        return jsonResponse(handleGetPurchases(token));
      case 'recordSale':
        return jsonResponse(handleRecordSale(token, body));
      case 'getSales':
        return jsonResponse(handleGetSales(token));
      case 'syncSalesBatch':
        return jsonResponse(handleSyncSalesBatch(token, body));
      case 'getCustomerLedger':
        return jsonResponse(handleCustomerLedger(body));
      case 'getMechanicLedger':
        return jsonResponse(handleMechanicLedger(body));
      case 'getStockMovements':
        return jsonResponse(handleGetStockMovements(token));
      case 'getUsers':
        return jsonResponse(handleGetUsers(token));
      case 'saveUser':
        return jsonResponse(handleSaveUser(token, body));
      case 'getSettings':
        return jsonResponse(handleGetSettings(token));
      case 'saveSettings':
        return jsonResponse(handleSaveSettings(token, body));
      case 'saveOrder':
        return jsonResponse(handleSaveOrder(token, body));
      case 'getOrders':
        return jsonResponse(handleGetOrders(token));
      case 'updateOrderStatus':
        return jsonResponse(handleUpdateOrderStatus(token, body));
      case 'storageAudit':
      case 'verifyStorage':
        return jsonResponse(handleStorageAudit(token));
      default:
        return jsonResponse(attachTimingMeta_({ ok: false, success: false, error: 'Invalid API action: ' + action }));
    }
  } catch (err) {
    return jsonResponse(attachTimingMeta_({ ok: false, success: false, error: err && err.message ? err.message : String(err) }));
  } finally {
    if (lock && lockAcquired) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}

/* -------------------- AUTHENTICATION & CRYPTO -------------------- */

function getSecret() {
  var props = PropertiesService.getScriptProperties();
  var secret = props.getProperty('TOKEN_SECRET');
  if (!secret) {
    secret = Utilities.getUuid() + '-' + Utilities.getUuid();
    props.setProperty('TOKEN_SECRET', secret);
  }
  return secret;
}

function hashPassword(password, salt) {
  var raw = salt + ':' + String(password);
  var digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw, Utilities.Charset.UTF_8);
  for (var i = 0; i < 1000; i++) {
    digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, digest);
  }
  return Utilities.base64Encode(digest);
}

function getOwnerTokenVersion_() {
  try {
    var val = Number(PropertiesService.getScriptProperties().getProperty('OWNER_TOKEN_VERSION') || '0');
    return isFinite(val) && val > 0 ? Math.floor(val) : 0;
  } catch (_) {
    return 0;
  }
}

function bumpOwnerTokenVersion_() {
  var next = getOwnerTokenVersion_() + 1;
  PropertiesService.getScriptProperties().setProperty('OWNER_TOKEN_VERSION', String(next));
  return next;
}

function signToken(user) {
  var roleUpper = String(user.Role || '').trim().toUpperCase();
  var payload = {
    userId: user.User_ID,
    username: user.Username,
    fullName: user.Full_Name,
    role: user.Role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7 // 7 days
  };
  if (roleUpper === 'OWNER') {
    payload.tv = getOwnerTokenVersion_();
  }
  var payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  var sigBytes = Utilities.computeHmacSha256Signature(payloadB64, getSecret());
  var sigB64 = Utilities.base64EncodeWebSafe(sigBytes);
  return payloadB64 + '.' + sigB64;
}

function constantTimeEqual_(a, b) {
  var sa = String(a || '');
  var sb = String(b || '');
  if (sa.length !== sb.length) return false;
  var diff = 0;
  for (var i = 0; i < sa.length; i++) {
    diff |= sa.charCodeAt(i) ^ sb.charCodeAt(i);
  }
  return diff === 0;
}

function isSheetUserActive_(activeVal) {
  if (activeVal === true) return true;
  if (activeVal === false) return false;
  var norm = cleanInvisibleAndTrim_(activeVal).toUpperCase();
  return norm === 'TRUE' || norm === '1' || norm === 'YES' || norm === 'ACTIVE';
}

function verifyToken(token, allowedRoles) {
  if (!token || typeof token !== 'string' || token.indexOf('.') === -1) {
    throw new Error('Authentication required');
  }
  var parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    throw new Error('Invalid session token');
  }
  var payloadB64 = parts[0];
  var sigB64 = parts[1];
  var expectedBytes = Utilities.computeHmacSha256Signature(payloadB64, getSecret());
  var expectedB64 = Utilities.base64EncodeWebSafe(expectedBytes);
  if (!constantTimeEqual_(sigB64, expectedB64)) {
    throw new Error('Invalid session token');
  }
  var payloadJson = Utilities.newBlob(Utilities.base64DecodeWebSafe(payloadB64)).getDataAsString();
  var payload = JSON.parse(payloadJson);
  if (!payload.exp || Date.now() > payload.exp) {
    throw new Error('Session expired. Please login again.');
  }
  var tokenRole = String(payload.role || '').trim().toUpperCase();
  if (allowedRoles && allowedRoles.indexOf(tokenRole) === -1) {
    throw new Error('Access denied for role: ' + tokenRole);
  }
  if (tokenRole === 'OWNER') {
    var activeOwnerVer = getOwnerTokenVersion_();
    var tokenVer = Number(payload.tv || 0);
    if (activeOwnerVer > 0 && tokenVer !== activeOwnerVer) {
      throw new Error('Session expired after password reset. Please login again.');
    }
  }
  return payload;
}

function handleDiagnostics() {
  var mon = createExecMonitor_('diagnostics');
  var spreadsheetConnected = false;
  var spreadsheetIdMasked = '';
  var sheetsPresent = [];
  var activeProductsCount = 0;
  var sheetError = '';
  var usersSheetInfo = {
    found: false,
    sheetName: '',
    rowCount: 0,
    headersMatched: [],
    activeByRole: { OWNER: 0, STAFF: 0, MECHANIC: 0 },
    missingAuthFieldsCount: 0
  };

  try {
    var ss = getSpreadsheet_();
    spreadsheetConnected = Boolean(ss);
    spreadsheetIdMasked = getMaskedSpreadsheetId_(ss);
    if (ss && typeof ss.getSheets === 'function') {
      var allSheets = ss.getSheets();
      for (var i = 0; i < allSheets.length; i++) {
        sheetsPresent.push(String(allSheets[i].getName() || ''));
      }
    }
    var rows = readSheetObjects(SHEETS.PRODUCTS);
    for (var j = 0; j < rows.length; j++) {
      if (String(rows[j].Status || 'ACTIVE').toUpperCase() !== 'INACTIVE') {
        activeProductsCount++;
      }
    }
    var usersSheet = findSheetCaseInsensitive_(ss, SHEETS.USERS);
    if (usersSheet) {
      usersSheetInfo.found = true;
      usersSheetInfo.sheetName = String(usersSheet.getName() || SHEETS.USERS);
      var uBundle = readSheetDataBundle_(SHEETS.USERS, { bypassCache: true });
      var uHeaders = uBundle.headers || [];
      var requiredUserHeaders = ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active'];
      var matchedHeaders = [];
      for (var h = 0; h < requiredUserHeaders.length; h++) {
        var reqH = requiredUserHeaders[h];
        var foundH = false;
        for (var k = 0; k < uHeaders.length; k++) {
          var uh = String(uHeaders[k] || '').trim();
          if (uh === reqH || resolveCanonicalUserHeader_(uh) === reqH) {
            foundH = true;
            break;
          }
        }
        if (foundH) matchedHeaders.push(reqH);
      }
      usersSheetInfo.headersMatched = matchedHeaders;
      usersSheetInfo.rowCount = (uBundle.objects || []).length;
      for (var uIdx = 0; uIdx < (uBundle.objects || []).length; uIdx++) {
        var uRow = uBundle.objects[uIdx];
        var rUpper = cleanInvisibleAndTrim_(uRow.Role).toUpperCase();
        var hasSalt = Boolean(cleanInvisibleAndTrim_(uRow.Salt));
        var hasHash = Boolean(cleanInvisibleAndTrim_(uRow.Password_Hash));
        if (!hasSalt || !hasHash) {
          usersSheetInfo.missingAuthFieldsCount++;
        }
        if (isSheetUserActive_(uRow.Active)) {
          if (rUpper === 'OWNER' || rUpper === 'STAFF' || rUpper === 'MECHANIC') {
            usersSheetInfo.activeByRole[rUpper]++;
          }
        }
      }
    }
  } catch (err) {
    sheetError = err && err.message ? err.message : String(err);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    message: 'KMS Google Sheets API Connected',
    apiStatus: spreadsheetConnected ? 'ONLINE' : 'SPREADSHEET_UNAVAILABLE',
    version: typeof API_VERSION !== 'undefined' ? API_VERSION : '4.2',
    handlers: {
      doGet: true,
      doPost: true
    },
    spreadsheetConnected: spreadsheetConnected,
    spreadsheetIdMasked: spreadsheetIdMasked || undefined,
    sheetsPresent: sheetsPresent,
    usersSheet: usersSheetInfo,
    activeProductsCount: activeProductsCount,
    sheetError: sheetError || undefined,
    endpoints: [
      'health',
      'ping',
      'diagnostics',
      'storageAudit',
      'verifyStorage',
      'authStatus',
      'login',
      'mechanicLogin',
      'staffLogin',
      'verifySession',
      'products',
      'getAllProducts',
      'product',
      'categories',
      'productImages',
      'getCustomerProducts',
      'getMechanicProducts',
      'getOwnerProducts',
      'getOwnerDashboard',
      'getPurchases',
      'getSales',
      'getOrders',
      'getUsers',
      'getSettings',
      'getStockMovements'
    ],
    storageHardening: STORAGE_HARDENING,
    timestamp: new Date().toISOString()
  }, mon);
}

function handleStorageAudit(token) {
  var mon = createExecMonitor_('storageAudit');
  var isOwnerAuthed = false;
  if (token) {
    try {
      verifyToken(token, ['OWNER']);
      isOwnerAuthed = true;
    } catch (_) {
      return attachTimingMeta_({
        ok: false,
        success: false,
        errorCode: 'AUTH_REQUIRED',
        error: 'Valid OWNER session token is required for full storage audit.'
      }, mon);
    }
  }

  var ss = getSpreadsheet_();
  var requiredSheets = Object.keys(SHEETS);
  var sheetsPresent = [];
  var missingSheets = [];
  var sheetStats = {};

  if (ss && typeof ss.getSheets === 'function') {
    var all = ss.getSheets();
    for (var i = 0; i < all.length; i++) {
      var sName = String(all[i].getName() || '');
      sheetsPresent.push(sName);
    }
  }

  for (var r = 0; r < requiredSheets.length; r++) {
    var key = SHEETS[requiredSheets[r]];
    var foundSheet = findSheetCaseInsensitive_(ss, key);
    if (!foundSheet) {
      missingSheets.push(key);
      if (isOwnerAuthed) {
        sheetStats[key] = { exists: false, rowCount: 0, headers: [] };
      }
      continue;
    }
    if (isOwnerAuthed) {
      var lastRow = foundSheet.getLastRow();
      var lastCol = foundSheet.getLastColumn();
      var headers = [];
      if (lastRow > 0 && lastCol > 0) {
        headers = foundSheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
          return String(h || '').trim();
        });
      }
      sheetStats[key] = {
        exists: true,
        sheetName: String(foundSheet.getName() || key),
        rowCount: Math.max(0, lastRow - 1),
        columnCount: lastCol,
        headers: headers
      };
    }
  }

  var out = {
    ok: true,
    success: true,
    version: API_VERSION,
    storageHardening: STORAGE_HARDENING,
    spreadsheetConnected: Boolean(ss),
    spreadsheetIdMasked: getMaskedSpreadsheetId_(ss),
    sheetsPresent: sheetsPresent,
    missingSheets: missingSheets,
    authenticated: isOwnerAuthed,
    timestamp: new Date().toISOString()
  };
  if (isOwnerAuthed) {
    out.sheets = sheetStats;
  }
  return attachTimingMeta_(out, mon);
}

function generateUniqueId_(prefix) {
  var rand = '';
  try {
    if (typeof Utilities !== 'undefined' && Utilities && typeof Utilities.getUuid === 'function') {
      rand = String(Utilities.getUuid()).replace(/-/g, '').slice(0, 8).toUpperCase();
    }
  } catch (_) {}
  if (!rand) {
    rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  }
  return String(prefix || 'REC') + '-' + Date.now() + '-' + rand;
}

function flushSheetWrites_() {
  try {
    if (typeof SpreadsheetApp !== 'undefined' && SpreadsheetApp && typeof SpreadsheetApp.flush === 'function') {
      SpreadsheetApp.flush();
    }
  } catch (_) {}
}

function flushAndVerifyRowById_(sheetName, idColName, expectedId, expectedFields) {
  flushSheetWrites_();
  invalidateSheetCache_(sheetName);
  var bundle = readSheetDataBundle_(sheetName, { bypassCache: true });
  var targetId = String(expectedId || '').trim();
  if (!targetId) {
    return { ok: false, errorCode: 'MISSING_RECORD_ID', error: 'Cannot verify write without a record ID.' };
  }
  var matched = null;
  for (var i = bundle.objects.length - 1; i >= 0; i--) {
    var row = bundle.objects[i];
    if (String(row[idColName] || '').trim() === targetId) {
      matched = row;
      break;
    }
  }
  if (!matched) {
    return {
      ok: false,
      errorCode: 'READBACK_VERIFICATION_FAILED',
      error: 'Saved record (' + targetId + ') was not found in ' + sheetName + ' after flush.'
    };
  }
  if (expectedFields && typeof expectedFields === 'object') {
    var keys = Object.keys(expectedFields);
    for (var k = 0; k < keys.length; k++) {
      var field = keys[k];
      var expVal = expectedFields[field];
      if (expVal === undefined) continue;
      var actVal = matched[field];
      if (typeof expVal === 'number' && isFinite(expVal)) {
        var actNum = parseSheetNumericValue_(actVal);
        if (actNum === null || Math.abs(actNum - expVal) >= 0.01) {
          return {
            ok: false,
            errorCode: 'READBACK_VERIFICATION_FAILED',
            error: 'Verification mismatch on ' + sheetName + '.' + field + ' for ' + targetId + '.'
          };
        }
      } else {
        if (String(actVal === undefined || actVal === null ? '' : actVal).trim() !== String(expVal).trim()) {
          return {
            ok: false,
            errorCode: 'READBACK_VERIFICATION_FAILED',
            error: 'Verification mismatch on ' + sheetName + '.' + field + ' for ' + targetId + '.'
          };
        }
      }
    }
  }
  return { ok: true, rowNumber: matched._rowNumber, verifiedRow: matched };
}

function handleAuthStatus() {
  var mon = createExecMonitor_('authStatus');
  var ss = getSpreadsheet_();
  var usersSheet = findSheetCaseInsensitive_(ss, SHEETS.USERS);
  var users = usersSheet ? readSheetDataBundle_(SHEETS.USERS, { bypassCache: true }).objects : [];
  var ownerExists = false;
  var hasStaff = false;
  var hasMechanics = false;
  for (var i = 0; i < users.length; i++) {
    if (!isSheetUserActive_(users[i].Active)) continue;
    var r = cleanInvisibleAndTrim_(users[i].Role).toUpperCase();
    if (r === 'OWNER') ownerExists = true;
    else if (r === 'STAFF') hasStaff = true;
    else if (r === 'MECHANIC') hasMechanics = true;
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    usersSheetFound: Boolean(usersSheet),
    ownerConfigured: ownerExists,
    ownerExists: ownerExists,
    hasStaff: hasStaff,
    hasMechanics: hasMechanics
  }, mon);
}

function handleClaimOwner(body) {
  var mon = createExecMonitor_('claimOwner');
  ensureSheet(SHEETS.USERS);
  var users = readSheetObjects(SHEETS.USERS);
  var ownerExists = users.some(function (u) {
    return String(u.Role).toUpperCase() === 'OWNER' && String(u.Active).toUpperCase() !== 'FALSE';
  });
  if (ownerExists) {
    return attachTimingMeta_({ ok: false, error: 'Owner account already exists. Please sign in.' }, mon);
  }
  var username = String(body.username || '').trim().toLowerCase();
  var fullName = String(body.fullName || 'Owner').trim();
  var phone = String(body.phone || '').trim();
  var password = String(body.password || '');
  if (!username || password.length < 4) {
    return attachTimingMeta_({ ok: false, error: 'Username and password (min 4 chars) are required.' }, mon);
  }
  var salt = Utilities.getUuid();
  var hash = hashPassword(password, salt);
  var userId = 'USR-' + Date.now();
  var newUser = {
    User_ID: userId,
    Username: username,
    Full_Name: fullName,
    Phone: phone,
    Role: 'OWNER',
    Password_Hash: hash,
    Salt: salt,
    Active: 'TRUE',
    Created_At: new Date().toISOString()
  };
  appendRowObject(SHEETS.USERS, newUser);
  var token = signToken(newUser);
  return attachTimingMeta_({
    ok: true,
    token: token,
    user: { userId: userId, username: username, fullName: fullName, role: 'OWNER' }
  }, mon);
}

function handleLogin(body) {
  var mon = createExecMonitor_('login');
  var rawUsername = cleanInvisibleAndTrim_(body && body.username);
  var username = rawUsername.toLowerCase();
  var password = String((body && body.password) !== undefined && (body && body.password) !== null ? body.password : '');
  var expectedRole = cleanInvisibleAndTrim_(body && body.expectedRole).toUpperCase();
  var isPhoneInput = isPhoneLookupInput_(rawUsername);
  var inputPhoneDigits = isPhoneInput ? normalizePhoneDigits_(rawUsername) : '';
  var identifierKind = isPhoneInput ? 'phone' : 'username';
  var allowedPortalRoles = ['OWNER', 'STAFF', 'MECHANIC'];

  if (!username || !password) {
    logAuthDiagnostic_('warn', {
      action: 'login',
      outcome: 'REJECTED',
      reasonCode: 'MISSING_CREDENTIALS',
      identifierKind: identifierKind,
      expectedRole: expectedRole
    });
    return attachTimingMeta_({
      ok: false,
      success: false,
      reasonCode: 'MISSING_CREDENTIALS',
      error: 'Username (or 10-digit Phone) and password are required.'
    }, mon);
  }

  var ss = getSpreadsheet_();
  var usersSheet = findSheetCaseInsensitive_(ss, SHEETS.USERS);
  if (!usersSheet) {
    logAuthDiagnostic_('warn', {
      action: 'login',
      outcome: 'REJECTED',
      reasonCode: 'USERS_SHEET_MISSING',
      identifierKind: identifierKind,
      expectedRole: expectedRole,
      usersSheetFound: false
    });
    return attachTimingMeta_({
      ok: false,
      success: false,
      reasonCode: 'USERS_SHEET_MISSING',
      error: 'USERS worksheet was not found in the connected Google Sheet.'
    }, mon);
  }

  var actualSheetName = String(usersSheet.getName() || SHEETS.USERS);
  var users = readSheetDataBundle_(SHEETS.USERS, { bypassCache: true }).objects;
  var candidates = [];
  for (var i = 0; i < users.length; i++) {
    var rowUser = normalizeUserIdentifier_(users[i].Username);
    var rowPhoneDigits = normalizePhoneDigits_(users[i].Phone);
    if (rowUser && rowUser === username) {
      candidates.push(users[i]);
    } else if (
      inputPhoneDigits.length === 10 &&
      rowPhoneDigits.length === 10 &&
      rowPhoneDigits === inputPhoneDigits
    ) {
      candidates.push(users[i]);
    }
  }
  if (candidates.length === 0) {
    logAuthDiagnostic_('warn', {
      action: 'login',
      outcome: 'REJECTED',
      reasonCode: 'USER_NOT_FOUND',
      identifierKind: identifierKind,
      expectedRole: expectedRole,
      usersSheetFound: true,
      usersSheetName: actualSheetName,
      rowCount: users.length,
      candidateCount: 0
    });
    return attachTimingMeta_({
      ok: false,
      success: false,
      reasonCode: 'USER_NOT_FOUND',
      error: 'Invalid username or password.'
    }, mon);
  }

  var found = null;
  var inactiveMatch = false;
  var roleMismatchFound = null;
  var missingAuthFields = false;
  var unsupportedRoleFound = null;
  for (var c = 0; c < candidates.length; c++) {
    var cand = candidates[c];
    var salt = cleanInvisibleAndTrim_(cand.Salt);
    var storedHash = cleanInvisibleAndTrim_(cand.Password_Hash);
    if (!salt || !storedHash) {
      missingAuthFields = true;
      continue;
    }
    var computed = hashPassword(password, salt);
    if (constantTimeEqual_(computed, storedHash)) {
      if (!isSheetUserActive_(cand.Active)) {
        inactiveMatch = true;
        continue;
      }
      var candRole = cleanInvisibleAndTrim_(cand.Role).toUpperCase();
      if (allowedPortalRoles.indexOf(candRole) === -1) {
        if (!unsupportedRoleFound) unsupportedRoleFound = candRole || 'UNKNOWN';
        continue;
      }
      if (expectedRole && candRole !== expectedRole) {
        if (!roleMismatchFound) roleMismatchFound = candRole;
        continue;
      }
      found = cand;
      break;
    }
  }

  if (!found) {
    if (inactiveMatch) {
      logAuthDiagnostic_('warn', {
        action: 'login',
        outcome: 'REJECTED',
        reasonCode: 'INACTIVE_ACCOUNT',
        identifierKind: identifierKind,
        expectedRole: expectedRole,
        usersSheetFound: true,
        usersSheetName: actualSheetName,
        rowCount: users.length,
        candidateCount: candidates.length,
        hasMissingAuthFields: missingAuthFields,
        activeCheck: 'FALSE'
      });
      return attachTimingMeta_({
        ok: false,
        success: false,
        reasonCode: 'INACTIVE_ACCOUNT',
        error: 'This account is inactive (Active must be TRUE in USERS sheet). Contact the store Owner.'
      }, mon);
    }
    if (roleMismatchFound) {
      logAuthDiagnostic_('warn', {
        action: 'login',
        outcome: 'REJECTED',
        reasonCode: 'ROLE_MISMATCH',
        identifierKind: identifierKind,
        expectedRole: expectedRole,
        usersSheetFound: true,
        usersSheetName: actualSheetName,
        rowCount: users.length,
        candidateCount: candidates.length,
        hasMissingAuthFields: missingAuthFields,
        activeCheck: 'TRUE',
        roleCheck: 'MISMATCH'
      });
      return attachTimingMeta_({
        ok: false,
        success: false,
        reasonCode: 'ROLE_MISMATCH',
        error: 'Please use the ' + roleMismatchFound + ' login portal (this account is not ' + expectedRole + ').'
      }, mon);
    }
    if (unsupportedRoleFound) {
      logAuthDiagnostic_('warn', {
        action: 'login',
        outcome: 'REJECTED',
        reasonCode: 'UNSUPPORTED_ROLE',
        identifierKind: identifierKind,
        expectedRole: expectedRole,
        usersSheetFound: true,
        usersSheetName: actualSheetName,
        rowCount: users.length,
        candidateCount: candidates.length,
        activeCheck: 'TRUE',
        roleCheck: 'UNSUPPORTED'
      });
      return attachTimingMeta_({
        ok: false,
        success: false,
        reasonCode: 'UNSUPPORTED_ROLE',
        error: 'This account role (' + unsupportedRoleFound + ') cannot sign in to this portal.'
      }, mon);
    }
    var failReason = missingAuthFields ? 'MISSING_PASSWORD_HASH' : 'INVALID_PASSWORD';
    var firstStoredHash = candidates.length > 0 ? cleanInvisibleAndTrim_(candidates[0].Password_Hash) : '';
    var diagHashFormat = !firstStoredHash
      ? 'EMPTY'
      : (firstStoredHash.length === 44 && firstStoredHash.slice(-1) === '=')
        ? 'SHA256_ITERATED_BASE64'
        : /^[0-9a-f]{128}$/i.test(firstStoredHash)
          ? 'SCRYPT_HEX_INCOMPATIBLE'
          : 'UNKNOWN';
    logAuthDiagnostic_('warn', {
      action: 'login',
      outcome: 'REJECTED',
      reasonCode: failReason,
      hashFormat: diagHashFormat,
      identifierKind: identifierKind,
      expectedRole: expectedRole,
      usersSheetFound: true,
      usersSheetName: actualSheetName,
      rowCount: users.length,
      candidateCount: candidates.length,
      hasMissingAuthFields: missingAuthFields
    });
    return attachTimingMeta_({
      ok: false,
      success: false,
      reasonCode: failReason,
      hashFormat: diagHashFormat,
      error: missingAuthFields
        ? 'Invalid username or password. Note: matching USERS row is missing Password_Hash or Salt.'
        : diagHashFormat === 'SCRYPT_HEX_INCOMPATIBLE'
          ? 'Invalid username or password. Stored Password_Hash is a 128-char hex scrypt hash (Node.js ERP format), incompatible with Apps Script SHA-256 Base64.'
          : 'Invalid username or password.'
    }, mon);
  }

  var role = cleanInvisibleAndTrim_(found.Role).toUpperCase();
  var normalizedFound = {
    User_ID: cleanInvisibleAndTrim_(found.User_ID),
    Username: normalizeUserIdentifier_(found.Username),
    Full_Name: cleanInvisibleAndTrim_(found.Full_Name),
    Phone: normalizePhoneDigits_(found.Phone) || cleanInvisibleAndTrim_(found.Phone),
    Role: role
  };
  var token = signToken(normalizedFound);
  logAuthDiagnostic_('info', {
    action: 'login',
    outcome: 'SUCCESS',
    reasonCode: 'OK',
    identifierKind: identifierKind,
    expectedRole: expectedRole || role,
    usersSheetFound: true,
    usersSheetName: actualSheetName,
    rowCount: users.length,
    candidateCount: candidates.length,
    activeCheck: 'TRUE',
    roleCheck: 'MATCHED'
  });
  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    token: token,
    sessionToken: token,
    user: {
      userId: normalizedFound.User_ID,
      username: normalizedFound.Username,
      fullName: normalizedFound.Full_Name,
      phone: normalizedFound.Phone,
      role: role
    }
  }, mon);
}

function handleMechanicLogin(body) {
  var req = {};
  if (body && typeof body === 'object') {
    for (var k in body) {
      if (Object.prototype.hasOwnProperty.call(body, k)) {
        req[k] = body[k];
      }
    }
  }
  req.expectedRole = 'MECHANIC';
  return handleLogin(req);
}

function handleStaffLogin(body) {
  var req = {};
  if (body && typeof body === 'object') {
    for (var k in body) {
      if (Object.prototype.hasOwnProperty.call(body, k)) {
        req[k] = body[k];
      }
    }
  }
  req.expectedRole = 'STAFF';
  return handleLogin(req);
}

function handleVerifySession(token, body) {
  var mon = createExecMonitor_('verifySession');
  var expectedRole = cleanInvisibleAndTrim_(body && body.expectedRole).toUpperCase();
  var allowed = expectedRole ? [expectedRole] : ['OWNER', 'STAFF', 'MECHANIC'];
  var payload = verifyToken(token, allowed);
  var users = readSheetDataBundle_(SHEETS.USERS, { bypassCache: true }).objects;
  var tokenUsername = normalizeUserIdentifier_(payload.username);
  var tokenUserId = cleanInvisibleAndTrim_(payload.userId);
  var activeMatch = null;
  for (var i = 0; i < users.length; i++) {
    var u = users[i];
    var uName = normalizeUserIdentifier_(u.Username);
    var uId = cleanInvisibleAndTrim_(u.User_ID);
    if ((tokenUserId && uId === tokenUserId) || (tokenUsername && uName === tokenUsername)) {
      activeMatch = u;
      break;
    }
  }
  if (!activeMatch || !isSheetUserActive_(activeMatch.Active)) {
    return attachTimingMeta_({ ok: false, success: false, valid: false, error: 'Account is inactive or removed in USERS sheet.' }, mon);
  }
  var sheetRole = cleanInvisibleAndTrim_(activeMatch.Role).toUpperCase();
  if (sheetRole !== cleanInvisibleAndTrim_(payload.role).toUpperCase() || (expectedRole && sheetRole !== expectedRole)) {
    return attachTimingMeta_({ ok: false, success: false, valid: false, error: 'Account role mismatch in USERS sheet.' }, mon);
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    valid: true,
    user: {
      userId: cleanInvisibleAndTrim_(activeMatch.User_ID),
      username: normalizeUserIdentifier_(activeMatch.Username),
      fullName: cleanInvisibleAndTrim_(activeMatch.Full_Name),
      role: sheetRole,
      exp: payload.exp
    }
  }, mon);
}

/* -------------------- ONE-TIME MISSING OWNER PASSWORD SETUP -------------------- */

function findOwnerRowsForRecovery_(usernameInput) {
  var rawInput = cleanInvisibleAndTrim_(usernameInput);
  var needle = rawInput.toLowerCase();
  var isPhoneInput = isPhoneLookupInput_(rawInput);
  var needlePhoneDigits = isPhoneInput ? normalizePhoneDigits_(rawInput) : '';
  var bundle = readSheetDataBundle_(SHEETS.USERS, { bypassCache: true });
  var headers = bundle.headers || [];
  var saltCol = findHeaderColNumber_(headers, 'Salt');
  var hashCol = findHeaderColNumber_(headers, 'Password_Hash');
  var rows = bundle.objects || [];
  var matches = [];

  for (var i = 0; i < rows.length; i++) {
    var u = rows[i];
    var role = cleanInvisibleAndTrim_(u.Role).toUpperCase();
    var uName = normalizeUserIdentifier_(u.Username);
    var uPhoneDigits = normalizePhoneDigits_(u.Phone);
    var idMatches = Boolean(needle && uName === needle) ||
      Boolean(needlePhoneDigits.length === 10 && uPhoneDigits.length === 10 && uPhoneDigits === needlePhoneDigits);
    if (idMatches) {
      matches.push({ row: u, role: role });
    }
  }

  return {
    sheet: bundle.sheet,
    saltCol: saltCol,
    hashCol: hashCol,
    matches: matches
  };
}

function handleCheckOwnerPasswordStatus(body) {
  var mon = createExecMonitor_('checkOwnerPasswordStatus');
  var usernameInput = String((body && body.username) || '').trim();
  if (!usernameInput) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Enter the existing Owner Username (or 10-digit Phone) from the USERS sheet.'
    }, mon);
  }

  var lookup = findOwnerRowsForRecovery_(usernameInput);
  if (lookup.saltCol <= 0 || lookup.hashCol <= 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'USERS sheet is missing required Salt or Password_Hash column headers.'
    }, mon);
  }

  var ownerMatches = lookup.matches.filter(function (m) { return m.role === 'OWNER'; });
  if (lookup.matches.length === 0) {
    return attachTimingMeta_({
      ok: true,
      success: true,
      version: API_VERSION,
      found: false,
      setupEligible: false,
      saltPopulated: false,
      hashPopulated: false,
      message: 'No matching row found in USERS sheet. Check exact Username or 10-digit Phone.'
    }, mon);
  }
  if (ownerMatches.length === 0) {
    return attachTimingMeta_({
      ok: true,
      success: true,
      version: API_VERSION,
      found: true,
      role: lookup.matches[0].role || 'UNKNOWN',
      active: isSheetUserActive_(lookup.matches[0].row.Active),
      setupEligible: false,
      saltPopulated: false,
      hashPopulated: false,
      message: 'Matched account is not an OWNER row. Recovery applies ONLY to existing OWNER accounts.'
    }, mon);
  }
  if (ownerMatches.length > 1) {
    return attachTimingMeta_({
      ok: true,
      success: true,
      version: API_VERSION,
      found: true,
      duplicateOwnerCount: ownerMatches.length,
      setupEligible: false,
      saltPopulated: false,
      hashPopulated: false,
      message: 'Multiple matching OWNER rows found in USERS sheet. Resolve duplicates before setup.'
    }, mon);
  }

  var target = ownerMatches[0].row;
  var active = isSheetUserActive_(target.Active);
  var saltVal = cleanInvisibleAndTrim_(target.Salt);
  var hashVal = cleanInvisibleAndTrim_(target.Password_Hash);
  var saltPopulated = saltVal.length > 0;
  var hashPopulated = hashVal.length > 0;
  var hashIsV42Base64 = hashVal.length === 44 && hashVal.slice(-1) === '=';
  var hashIsScryptHex = /^[0-9a-f]{128}$/i.test(hashVal);
  var hashFormat = !hashPopulated
    ? 'EMPTY'
    : hashIsV42Base64
      ? 'SHA256_ITERATED_BASE64'
      : hashIsScryptHex
        ? 'SCRYPT_HEX_INCOMPATIBLE'
        : 'UNKNOWN';
  var setupEligible = active && (!saltPopulated || !hashPopulated);

  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    found: true,
    username: normalizeUserIdentifier_(target.Username),
    role: 'OWNER',
    active: active,
    saltPopulated: saltPopulated,
    hashPopulated: hashPopulated,
    hashFormatValid: hashIsV42Base64,
    hashFormat: hashFormat,
    setupEligible: setupEligible,
    message: !active
      ? 'OWNER row is inactive (Active must be TRUE in USERS sheet).'
      : setupEligible
        ? 'Eligible for one-time missing password setup (Salt and/or Password_Hash is empty).'
        : hashIsScryptHex
          ? 'Salt and Password_Hash are populated, but Password_Hash is a 128-char hex scrypt hash (Node.js ERP format) which does not match Apps Script SHA-256 Base64 (44 chars). Existing credentials were not modified.'
          : !hashIsV42Base64
            ? 'Salt and Password_Hash are populated, but Password_Hash does not match Apps Script 44-char SHA-256 Base64 format. Existing credentials were not modified.'
            : 'Salt and Password_Hash are already populated. One-time setup is locked to protect existing credentials.'
  }, mon);
}

function handleSetupMissingOwnerPassword(body) {
  var mon = createExecMonitor_('setupMissingOwnerPassword');
  var usernameInput = String((body && body.username) || '').trim();
  var newPassword = String((body && (body.newPassword !== undefined ? body.newPassword : body.password)) || '');
  var confirmAuthorized = Boolean(body && body.confirmAuthorized === true);

  if (!confirmAuthorized) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Explicit Owner authorization (confirmAuthorized: true) is required before setting the password.'
    }, mon);
  }
  if (!usernameInput) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Existing OWNER Username (or 10-digit Phone) is required.'
    }, mon);
  }
  if (newPassword.length < 8) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'New password must be at least 8 characters long.'
    }, mon);
  }

  var lookup = findOwnerRowsForRecovery_(usernameInput);
  if (lookup.saltCol <= 0 || lookup.hashCol <= 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'USERS sheet is missing required Salt or Password_Hash column headers.'
    }, mon);
  }

  var ownerMatches = lookup.matches.filter(function (m) { return m.role === 'OWNER'; });
  if (lookup.matches.length === 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Existing OWNER row not found. No duplicate OWNER account will be created.'
    }, mon);
  }
  if (ownerMatches.length === 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Access denied: matched account is not an OWNER row.'
    }, mon);
  }
  if (ownerMatches.length > 1) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Multiple matching OWNER rows found. Resolve duplicates in USERS sheet first.'
    }, mon);
  }

  var target = ownerMatches[0].row;
  if (!isSheetUserActive_(target.Active)) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'This OWNER account is inactive (Active must be TRUE in USERS sheet).'
    }, mon);
  }

  var existingSalt = String(target.Salt || '').trim();
  var existingHash = String(target.Password_Hash || '').trim();
  if (existingSalt.length > 0 && existingHash.length > 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Password recovery locked: Salt and Password_Hash are already populated on this OWNER row.'
    }, mon);
  }

  var rowNum = target._rowNumber;
  var newSalt = Utilities.getUuid();
  var newHash = hashPassword(newPassword, newSalt);

  // Update ONLY Salt and Password_Hash cells of the existing OWNER row
  lookup.sheet.getRange(rowNum, lookup.saltCol, 1, 1).setValue(newSalt);
  lookup.sheet.getRange(rowNum, lookup.hashCol, 1, 1).setValue(newHash);
  SpreadsheetApp.flush();
  invalidateSheetCache_(SHEETS.USERS);

  // Read-back verification confirming ONLY that Salt and Password_Hash are populated (never expose values)
  var readSalt = String(lookup.sheet.getRange(rowNum, lookup.saltCol, 1, 1).getValues()[0][0] || '').trim();
  var readHash = String(lookup.sheet.getRange(rowNum, lookup.hashCol, 1, 1).getValues()[0][0] || '').trim();
  var saltPopulated = readSalt.length > 0;
  var hashPopulated = readHash.length > 0 && readHash.length === 44;

  if (!saltPopulated || !hashPopulated) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      saltPopulated: saltPopulated,
      hashPopulated: hashPopulated,
      error: 'Read-back verification failed: Salt and/or Password_Hash were not populated properly.'
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    verified: true,
    passwordSet: true,
    saltPopulated: true,
    hashPopulated: true,
    username: String(target.Username || '').trim().toLowerCase(),
    role: 'OWNER',
    message: 'Owner Salt and Password_Hash initialized and verified. Only those two cells were updated.'
  }, mon);
}

/**
 * Interactive one-time setup helper runnable directly from Google Sheets -> Extensions -> Apps Script.
 * Uses native Spreadsheet UI prompts so no password is ever hardcoded in code or logged.
 */
function setupMissingOwnerPasswordFromEditor() {
  var ui = SpreadsheetApp.getUi();
  var userResp = ui.prompt(
    'One-Time KMS Owner Password Setup',
    'Enter the exact existing OWNER Username (or 10-digit Phone) from the USERS tab:',
    ui.ButtonSet.OK_CANCEL
  );
  if (userResp.getSelectedButton() !== ui.Button.OK) return;
  var targetUser = String(userResp.getResponseText() || '').trim();

  var status = handleCheckOwnerPasswordStatus({ username: targetUser });
  if (!status.ok || !status.setupEligible) {
    ui.alert('Setup Blocked', String(status.message || status.error || 'Account is not eligible for one-time setup.'), ui.ButtonSet.OK);
    return;
  }

  var pwResp = ui.prompt(
    'Enter New Owner Password',
    'Set a new password (minimum 8 characters) for OWNER "@' + status.username + '". It will not be displayed or logged:',
    ui.ButtonSet.OK_CANCEL
  );
  if (pwResp.getSelectedButton() !== ui.Button.OK) return;
  var newPw = String(pwResp.getResponseText() || '');
  if (newPw.length < 8) {
    ui.alert('Setup Blocked', 'Password must be at least 8 characters long.', ui.ButtonSet.OK);
    return;
  }

  var confirmBtn = ui.alert(
    'Explicit Owner Authorization',
    'Confirm updating ONLY the empty Salt and Password_Hash cells on existing OWNER row "@' + status.username + '"?',
    ui.ButtonSet.YES_NO
  );
  if (confirmBtn !== ui.Button.YES) return;

  var result = handleSetupMissingOwnerPassword({
    username: targetUser,
    newPassword: newPw,
    confirmAuthorized: true
  });
  ui.alert(
    result.ok ? 'Setup Verified' : 'Setup Failed',
    result.ok
      ? 'Read-back verified: Salt and Password_Hash are now populated for OWNER "@' + result.username + '".'
      : String(result.error || 'Setup failed.'),
    ui.ButtonSet.OK
  );
}

/**
 * Core internal helper for the separate Owner Password Reset workflow.
 * Preserves User_ID, Username, Full_Name, Phone, Role, Active, and all other rows/tabs.
 * Updates ONLY Salt and Password_Hash cells, verifies read-back against hashPassword(),
 * invalidates all prior OWNER session tokens via OWNER_TOKEN_VERSION, and never logs secrets.
 */
function executeOwnerPasswordReset_(usernameInput, newPassword, authSource) {
  var mon = createExecMonitor_('resetOwnerPassword');
  var cleanTarget = String(usernameInput || '').trim();
  var nextPw = String(newPassword || '');

  if (!cleanTarget) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Existing OWNER Username (or 10-digit Phone) is required.'
    }, mon);
  }
  if (nextPw.length < 8) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'New password must be at least 8 characters long.'
    }, mon);
  }

  var lookup = findOwnerRowsForRecovery_(cleanTarget);
  if (lookup.saltCol <= 0 || lookup.hashCol <= 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'USERS sheet is missing required Salt or Password_Hash column headers.'
    }, mon);
  }

  var ownerMatches = lookup.matches.filter(function (m) { return m.role === 'OWNER'; });
  if (lookup.matches.length === 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Existing OWNER row not found. No duplicate OWNER account will be created.'
    }, mon);
  }
  if (ownerMatches.length === 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Access denied: matched account is not an OWNER row.'
    }, mon);
  }
  if (ownerMatches.length > 1) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'Multiple matching OWNER rows found. Resolve duplicates in USERS sheet first.'
    }, mon);
  }

  var target = ownerMatches[0].row;
  if (!isSheetUserActive_(target.Active)) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      error: 'This OWNER account is inactive (Active must be TRUE in USERS sheet).'
    }, mon);
  }

  var rowNum = target._rowNumber;
  var newSalt = Utilities.getUuid();
  var newHash = hashPassword(nextPw, newSalt);

  // Update ONLY Salt and Password_Hash cells of the existing OWNER row
  lookup.sheet.getRange(rowNum, lookup.saltCol, 1, 1).setValue(newSalt);
  lookup.sheet.getRange(rowNum, lookup.hashCol, 1, 1).setValue(newHash);
  flushSheetWrites_();
  invalidateSheetCache_(SHEETS.USERS);

  // Read-back verification (never exposes Salt, Password_Hash, or password)
  var readSalt = String(lookup.sheet.getRange(rowNum, lookup.saltCol, 1, 1).getValues()[0][0] || '').trim();
  var readHash = String(lookup.sheet.getRange(rowNum, lookup.hashCol, 1, 1).getValues()[0][0] || '').trim();
  var saltPopulated = readSalt.length > 0;
  var hashPopulated = readHash.length === 44 && readHash.slice(-1) === '=';
  var hashMatches = saltPopulated && hashPopulated && constantTimeEqual_(hashPassword(nextPw, readSalt), readHash);

  if (!hashMatches) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      saltPopulated: saltPopulated,
      hashPopulated: hashPopulated,
      errorCode: 'READBACK_VERIFICATION_FAILED',
      error: 'Password reset write could not be verified on read-back.'
    }, mon);
  }

  // Invalidate ALL previously issued Google Sheets OWNER session tokens immediately
  bumpOwnerTokenVersion_();

  var resolvedUsername = String(target.Username || '').trim().toLowerCase();
  logAuthDiagnostic_('info', {
    action: 'resetOwnerPassword',
    outcome: 'SUCCESS',
    reasonCode: 'OK',
    authSource: String(authSource || 'UNKNOWN'),
    role: 'OWNER',
    sessionsInvalidated: true
  });

  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    verified: true,
    passwordReset: true,
    oldSessionsInvalidated: true,
    requiresRelogin: true,
    saltPopulated: true,
    hashPopulated: true,
    username: resolvedUsername,
    role: 'OWNER',
    message: 'Owner password reset and read-back verified. All prior Google Sheets Owner sessions have been invalidated. Please sign in again with your new password.'
  }, mon);
}

/**
 * Separate authenticated API endpoint for resetting an existing OWNER password.
 * NEVER touches One-Time Setup rules (which remain locked when Salt & Password_Hash are populated).
 * Fails closed unless authorized by either:
 *   1) A valid OWNER session token, OR
 *   2) A constant-time match against Script Property OWNER_RESET_SECRET.
 */
function handleResetOwnerPassword(body, token) {
  var mon = createExecMonitor_('resetOwnerPassword');
  var confirmAuthorized = Boolean(body && body.confirmAuthorized === true);
  if (!confirmAuthorized) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      errorCode: 'CONFIRMATION_REQUIRED',
      error: 'Explicit Owner authorization (confirmAuthorized: true) is required before resetting the password.'
    }, mon);
  }

  var authSource = '';
  if (token) {
    try {
      verifyToken(token, ['OWNER']);
      authSource = 'OWNER_TOKEN';
    } catch (_) {
      authSource = '';
    }
  }

  if (!authSource) {
    var configuredSecret = String(PropertiesService.getScriptProperties().getProperty('OWNER_RESET_SECRET') || '').trim();
    var providedSecret = String((body && body.resetSecret) || '').trim();
    if (!configuredSecret) {
      logAuthDiagnostic_('warn', {
        action: 'resetOwnerPassword',
        outcome: 'REJECTED',
        reasonCode: 'RESET_SECRET_NOT_CONFIGURED'
      });
      return attachTimingMeta_({
        ok: false,
        success: false,
        errorCode: 'RESET_SECRET_NOT_CONFIGURED',
        error: 'Remote Owner Password Reset is locked until OWNER_RESET_SECRET is configured in Apps Script Project Settings (Script Properties) and APPS_SCRIPT_OWNER_RESET_SECRET on the server. Alternatively, run resetOwnerPasswordFromEditor() directly in Google Sheets -> Extensions -> Apps Script.'
      }, mon);
    }
    if (!providedSecret || !constantTimeEqual_(providedSecret, configuredSecret)) {
      logAuthDiagnostic_('warn', {
        action: 'resetOwnerPassword',
        outcome: 'REJECTED',
        reasonCode: 'RESET_AUTH_INVALID'
      });
      return attachTimingMeta_({
        ok: false,
        success: false,
        errorCode: 'RESET_AUTH_INVALID',
        error: 'Unauthorized Owner password reset request.'
      }, mon);
    }
    authSource = 'SERVER_RESET_SECRET';
  }

  var usernameInput = String((body && body.username) || '').trim();
  var newPassword = String((body && (body.newPassword !== undefined ? body.newPassword : body.password)) || '');
  return executeOwnerPasswordReset_(usernameInput, newPassword, authSource);
}

/**
 * UI-free Owner Password Reset helper runnable directly from the Apps Script Editor (Run button)
 * without SpreadsheetApp.getUi().
 *
 * Set these 4 temporary properties in Apps Script -> Project Settings -> Script Properties:
 *   - OWNER_RESET_USERNAME          (e.g. kmsautotraders)
 *   - OWNER_RESET_NEW_PASSWORD      (minimum 8 characters)
 *   - OWNER_RESET_CONFIRM_PASSWORD  (must match OWNER_RESET_NEW_PASSWORD)
 *   - OWNER_RESET_CONFIRM           (must equal: RESET OWNER PASSWORD)
 *
 * Then select resetOwnerPasswordFromEditor and click Run.
 * All temporary password/confirmation properties are automatically deleted in finally.
 * Updates ONLY Salt and Password_Hash on the existing active OWNER row, uses LockService,
 * flushes and verifies read-back against hashPassword(), invalidates prior OWNER tokens,
 * and returns/logs ONLY a safe status object (never passwords, salts, or hashes).
 */
function resetOwnerPasswordFromEditor() {
  var props = PropertiesService.getScriptProperties();
  var targetUser = String(props.getProperty('OWNER_RESET_USERNAME') || '').trim();
  var newPw = String(props.getProperty('OWNER_RESET_NEW_PASSWORD') || '');
  var confirmPw = String(props.getProperty('OWNER_RESET_CONFIRM_PASSWORD') || '');
  var confirmPhrase = String(props.getProperty('OWNER_RESET_CONFIRM') || '').trim();

  var scrubTempSecretProps = function (includeUsername) {
    try { props.deleteProperty('OWNER_RESET_NEW_PASSWORD'); } catch (_) {}
    try { props.deleteProperty('OWNER_RESET_CONFIRM_PASSWORD'); } catch (_) {}
    try { props.deleteProperty('OWNER_RESET_CONFIRM'); } catch (_) {}
    if (includeUsername) {
      try { props.deleteProperty('OWNER_RESET_USERNAME'); } catch (_) {}
    }
  };

  var finish = function (payload) {
    try { Logger.log(JSON.stringify(payload)); } catch (_) {}
    return payload;
  };

  if (!targetUser || !newPw || !confirmPw || !confirmPhrase) {
    return finish({
      ok: false,
      success: false,
      errorCode: 'MISSING_EDITOR_INPUTS',
      error: 'Set OWNER_RESET_USERNAME, OWNER_RESET_NEW_PASSWORD, OWNER_RESET_CONFIRM_PASSWORD, and OWNER_RESET_CONFIRM ("RESET OWNER PASSWORD") in Project Settings -> Script Properties before clicking Run.'
    });
  }

  if (confirmPhrase !== 'RESET OWNER PASSWORD') {
    scrubTempSecretProps(false);
    return finish({
      ok: false,
      success: false,
      errorCode: 'CONFIRMATION_REQUIRED',
      error: 'OWNER_RESET_CONFIRM must equal "RESET OWNER PASSWORD". Password was not changed and temporary properties were cleared.'
    });
  }

  if (newPw.length < 8) {
    scrubTempSecretProps(false);
    return finish({
      ok: false,
      success: false,
      errorCode: 'WEAK_PASSWORD',
      error: 'New password must be at least 8 characters long. Password was not changed and temporary properties were cleared.'
    });
  }

  if (!constantTimeEqual_(confirmPw, newPw)) {
    scrubTempSecretProps(false);
    return finish({
      ok: false,
      success: false,
      errorCode: 'PASSWORD_MISMATCH',
      error: 'OWNER_RESET_CONFIRM_PASSWORD does not match OWNER_RESET_NEW_PASSWORD. Password was not changed and temporary properties were cleared.'
    });
  }

  var lock = null;
  var lockAcquired = false;
  var resetSucceeded = false;
  try {
    if (typeof LockService !== 'undefined' && LockService && typeof LockService.getScriptLock === 'function') {
      lock = LockService.getScriptLock();
      try {
        if (typeof lock.tryLock === 'function') {
          lockAcquired = Boolean(lock.tryLock(WRITE_LOCK_TIMEOUT_MS));
        } else {
          lock.waitLock(WRITE_LOCK_TIMEOUT_MS);
          lockAcquired = true;
        }
      } catch (_) {
        lockAcquired = false;
      }
      if (!lockAcquired) {
        return finish({
          ok: false,
          success: false,
          verified: false,
          errorCode: 'LOCK_TIMEOUT',
          error: 'Could not acquire ScriptLock. Another write is in progress; please retry in a few seconds.'
        });
      }
    }

    var result = executeOwnerPasswordReset_(targetUser, newPw, 'APPS_SCRIPT_EDITOR');
    resetSucceeded = Boolean(result && result.ok === true && result.verified === true);
    if (!resetSucceeded) {
      return finish({
        ok: false,
        success: false,
        verified: false,
        errorCode: (result && result.errorCode) || 'RESET_FAILED',
        error: (result && result.error) || 'Owner password reset failed verification.'
      });
    }

    return finish({
      ok: true,
      success: true,
      verified: true,
      passwordReset: true,
      oldSessionsInvalidated: true,
      requiresRelogin: true,
      role: 'OWNER',
      message: 'Owner password reset and read-back verified. Prior Google Sheets OWNER tokens are invalidated and temporary Script Properties have been cleared. Sign in again via the app with your new password.'
    });
  } catch (err) {
    return finish({
      ok: false,
      success: false,
      verified: false,
      errorCode: 'RESET_EXCEPTION',
      error: err && err.message ? String(err.message) : 'Unexpected error during Owner password reset.'
    });
  } finally {
    scrubTempSecretProps(resetSucceeded);
    if (lock && lockAcquired) {
      try { lock.releaseLock(); } catch (_) {}
    }
  }
}

/* -------------------- ROLE-FILTERED & v3.x READ ENDPOINTS -------------------- */

function computeAvailabilityStatus(currentStock, minStock, status) {
  if (String(status).toUpperCase() === 'INACTIVE') return 'Unavailable';
  var qty = Number(currentStock || 0);
  var min = Number(minStock || 0);
  if (qty <= 0) return 'Out of Stock';
  if (qty <= min) return 'Low Stock';
  return 'In Stock';
}

function shouldBypassProductCache_(req) {
  if (!req || typeof req !== 'object') return false;
  return req.noCache === true || req.noCache === 'true' ||
    req.refresh === true || req.refresh === 'true' ||
    req.bypassCache === true || req.bypassCache === 'true';
}

/**
 * Public Read API for ?page=api&action=products and ?page=api&action=search&q=...
 * Strictly excludes Mechanic_Price and Purchase_Price.
 * Supports optional page/limit/offset pagination while preserving full output when omitted.
 */
function handleApiProducts(searchQuery, req) {
  var mon = createExecMonitor_('handleApiProducts');
  var q = String(searchQuery || '').trim().toLowerCase();
  var rows = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(req) });
  mon.assertBudget('reading products');

  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var p = rows[i];
    var pid = String(p.Product_ID || '').trim();
    var name = String(p.Product_Name || pid).trim();
    var sku = String(p.SKU || '').trim();
    var cat = String(p.Category || '').trim();
    if (!pid && !name && !sku) continue;
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;

    if (q) {
      var hay = (pid + ' ' + name + ' ' + sku + ' ' + cat).toLowerCase();
      if (hay.indexOf(q) === -1) continue;
    }

    var stock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var minStockRaw = parseSheetNumericValue_(p.Minimum_Stock);
    var minStock = minStockRaw !== null ? Math.max(0, Math.floor(minStockRaw)) : 0;
    var mrp = Math.max(0, parseSheetNumericValue_(p.MRP) || 0);
    var retailNum = Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0);
    var status = String(p.Status || 'ACTIVE').toUpperCase();
    var imageUrl = sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
    var isLow = stock <= minStock;
    out.push({
      Product_ID: pid || name,
      Product_Name: name,
      SKU: sku,
      Category: cat,
      MRP: mrp,
      Retail_Price: retailNum,
      Current_Stock: stock,
      Minimum_Stock: minStock,
      Status: status,
      Image_URL: imageUrl,
      Stock_Availability: stock > 0 ? 'Available' : 'Out of Stock',
      Low_Stock: isLow,
      productId: pid || name,
      productName: name,
      sku: sku,
      category: cat,
      mrp: mrp,
      retailPrice: retailNum,
      currentStock: stock,
      minimumStock: minStock,
      status: status,
      imageUrl: imageUrl,
      product_id: pid || name,
      product_name: name,
      retail_price: retailNum,
      current_stock: stock,
      minimum_stock: minStock,
      image_url: imageUrl
    });
  }

  if (shouldOmitProductsPayload_(req)) {
    return attachTimingMeta_({ ok: true, success: true, version: API_VERSION, total: out.length, products: [] }, mon);
  }

  var paged = paginateItems_(out, req);
  var resp = { ok: true, version: API_VERSION, total: paged.total, products: paged.items };
  if (paged.pagination) {
    resp.pagination = paged.pagination;
  }
  return attachTimingMeta_(resp, mon);
}

/**
 * CUSTOMER ENDPOINT:
 * Strictly excludes Mechanic_Price and Purchase_Price!
 * Supports optional page/limit/offset pagination while preserving full output when omitted.
 */
function handleCustomerProducts(body) {
  var mon = createExecMonitor_('handleCustomerProducts');
  var q = String((body && (body.query || body.q)) || '').trim().toLowerCase();
  var category = String((body && body.category) || '').trim().toLowerCase();
  var products = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(body) });
  mon.assertBudget('reading customer products');

  var out = [];
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
    var pid = String(p.Product_ID || '').trim();
    var name = String(p.Product_Name || p.Product_ID || '').trim();
    var sku = String(p.SKU || '').trim();
    var cat = String(p.Category || '').trim();
    if (!name && !sku) continue;
    if (q && name.toLowerCase().indexOf(q) === -1 && sku.toLowerCase().indexOf(q) === -1 && cat.toLowerCase().indexOf(q) === -1) {
      continue;
    }
    if (category && category !== 'all' && cat.toLowerCase() !== category) {
      continue;
    }
    var stock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var minStock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock) || 0));
    var mrp = Math.max(0, parseSheetNumericValue_(p.MRP) || 0);
    var retailPrice = Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0);
    var avail = computeAvailabilityStatus(stock, minStock, p.Status);
    var img = sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
    out.push({
      productId: pid,
      productName: name,
      sku: sku,
      category: cat,
      mrp: mrp,
      retailPrice: retailPrice,
      availableQty: stock,
      availabilityStatus: avail,
      imageUrl: img,
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: cat,
      MRP: mrp,
      Retail_Price: retailPrice,
      Current_Stock: stock,
      Image_URL: img,
      product_id: pid,
      product_name: name,
      retail_price: retailPrice,
      available_qty: stock,
      availability_status: avail,
      image_url: img
    });
  }

  if (shouldOmitProductsPayload_(body)) {
    return attachTimingMeta_({ ok: true, success: true, version: API_VERSION, total: out.length, products: [] }, mon);
  }

  var paged = paginateItems_(out, body);
  var resp = { ok: true, version: API_VERSION, total: paged.total, products: paged.items };
  if (paged.pagination) {
    resp.pagination = paged.pagination;
  }
  return attachTimingMeta_(resp, mon);
}

/**
 * MECHANIC ENDPOINT:
 * Requires MECHANIC or OWNER token.
 * Strictly returns Mechanic_Price (with MRP & Retail_Price) and NEVER exposes Purchase_Price!
 * Supports optional page/limit/offset pagination while preserving full output when omitted.
 */
function handleMechanicProducts(token, body) {
  var mon = createExecMonitor_('handleMechanicProducts');
  verifyToken(token, ['MECHANIC', 'OWNER']);
  var q = String((body && (body.query || body.q)) || '').trim().toLowerCase();
  var category = String((body && body.category) || '').trim().toLowerCase();
  var products = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(body) });
  mon.assertBudget('reading mechanic products');

  var out = [];
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
    var pid = String(p.Product_ID || '').trim();
    var name = String(p.Product_Name || p.Product_ID || '').trim();
    var sku = String(p.SKU || '').trim();
    var cat = String(p.Category || '').trim();
    if (!name && !sku) continue;
    if (q && name.toLowerCase().indexOf(q) === -1 && sku.toLowerCase().indexOf(q) === -1 && cat.toLowerCase().indexOf(q) === -1) {
      continue;
    }
    if (category && category !== 'all' && cat.toLowerCase() !== category) {
      continue;
    }
    var parsedMech = parseSheetNumericValue_(p.Mechanic_Price);
    var hasMech = parsedMech !== null && parsedMech > 0;
    var mechPrice = parsedMech !== null ? Math.max(0, parsedMech) : 0;
    var mrp = Math.max(0, parseSheetNumericValue_(p.MRP) || 0);
    var retailPrice = Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0);
    var stock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var minStock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock) || 0));
    var avail = computeAvailabilityStatus(stock, minStock, p.Status);
    var img = sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
    out.push({
      productId: pid,
      productName: name,
      sku: sku,
      category: cat,
      mrp: mrp,
      retailPrice: retailPrice,
      mechanicPrice: mechPrice,
      mechanicPriceMissing: !hasMech,
      currentStock: stock,
      availabilityStatus: avail,
      imageUrl: img,
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: cat,
      MRP: mrp,
      Retail_Price: retailPrice,
      Mechanic_Price: mechPrice,
      Current_Stock: stock,
      Image_URL: img,
      product_id: pid,
      product_name: name,
      retail_price: retailPrice,
      mechanic_price: mechPrice,
      mechanic_price_missing: !hasMech,
      current_stock: stock,
      availability_status: avail,
      image_url: img
    });
  }

  if (shouldOmitProductsPayload_(body)) {
    return attachTimingMeta_({ ok: true, success: true, version: API_VERSION, total: out.length, products: [] }, mon);
  }

  var paged = paginateItems_(out, body);
  var resp = { ok: true, version: API_VERSION, total: paged.total, products: paged.items };
  if (paged.pagination) {
    resp.pagination = paged.pagination;
  }
  return attachTimingMeta_(resp, mon);
}

/**
 * SINGLE PRODUCT DETAILS ENDPOINT:
 * Fetch product details by SKU or Product_ID with strict role price isolation.
 */
function handleGetProductDetails(token, req) {
  var mon = createExecMonitor_('handleGetProductDetails');
  var callerRole = 'CUSTOMER';
  if (token) {
    var authPayload = verifyToken(token, ['OWNER', 'MECHANIC']);
    callerRole = String(authPayload.role || '').trim().toUpperCase();
  }

  var lookupSku = String((req && (req.sku || req.SKU)) || '').trim();
  var lookupPid = String((req && (req.productId || req.Product_ID || req.id)) || '').trim();
  var lookupAny = String((req && (req.q || req.query)) || '').trim();
  if (!lookupSku && !lookupPid && !lookupAny) {
    return attachTimingMeta_({ ok: false, success: false, error: 'SKU or Product_ID is required.' }, mon);
  }

  var rows = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(req) });
  mon.assertBudget('reading product details');

  var targetPidUpper = lookupPid.toUpperCase();
  var targetSkuUpper = lookupSku.toUpperCase();
  var targetAnyUpper = lookupAny.toUpperCase();

  var match = null;
  // Pass 1: exact Product_ID match
  if (lookupPid) {
    for (var i = 0; i < rows.length; i++) {
      var rPid = String(rows[i].Product_ID || '').trim();
      if (rPid && (rPid === lookupPid || rPid.toUpperCase() === targetPidUpper)) {
        match = rows[i];
        break;
      }
    }
  }
  // Pass 2: exact SKU match
  if (!match && lookupSku) {
    for (var j = 0; j < rows.length; j++) {
      var rSku = String(rows[j].SKU || '').trim().toUpperCase();
      if (rSku && rSku === targetSkuUpper) {
        match = rows[j];
        break;
      }
    }
  }
  // Pass 3: fallback using ?id= or ?q= matched against Product_ID or SKU
  if (!match && (lookupPid || lookupAny)) {
    var fallbackKey = targetPidUpper || targetAnyUpper;
    for (var k = 0; k < rows.length; k++) {
      var fPid = String(rows[k].Product_ID || '').trim().toUpperCase();
      var fSku = String(rows[k].SKU || '').trim().toUpperCase();
      if (fSku === fallbackKey || fPid === fallbackKey) {
        match = rows[k];
        break;
      }
    }
  }

  if (!match) {
    return attachTimingMeta_({ ok: false, success: false, error: 'Product not found in PRODUCTS sheet.' }, mon);
  }

  var status = String(match.Status || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
  if (status === 'INACTIVE' && callerRole !== 'OWNER') {
    return attachTimingMeta_({ ok: false, success: false, error: 'Product not found or inactive.' }, mon);
  }

  if (callerRole === 'OWNER') {
    return attachTimingMeta_({
      ok: true,
      success: true,
      version: API_VERSION,
      product: formatOwnerProductRecord_(match)
    }, mon);
  }

  var pid = String(match.Product_ID || '').trim();
  var name = String(match.Product_Name || pid).trim();
  var sku = String(match.SKU || '').trim();
  var cat = String(match.Category || '').trim();
  var mrp = Math.max(0, parseSheetNumericValue_(match.MRP) || 0);
  var retailPrice = Math.max(0, parseSheetNumericValue_(match.Retail_Price) || 0);
  var stock = Math.max(0, Math.floor(parseSheetNumericValue_(match.Current_Stock) || 0));
  var minStock = Math.max(0, Math.floor(parseSheetNumericValue_(match.Minimum_Stock) || 0));
  var avail = computeAvailabilityStatus(stock, minStock, status);
  var img = sanitizeImageUrl(pickProductField_(match, ['Image_URL', 'imageUrl', 'image_url']));

  if (callerRole === 'MECHANIC') {
    var parsedMech = parseSheetNumericValue_(match.Mechanic_Price);
    var hasMech = parsedMech !== null && parsedMech > 0;
    var mechPrice = parsedMech !== null ? Math.max(0, parsedMech) : 0;
    return attachTimingMeta_({
      ok: true,
      success: true,
      version: API_VERSION,
      product: {
        productId: pid,
        productName: name,
        sku: sku,
        category: cat,
        mrp: mrp,
        retailPrice: retailPrice,
        mechanicPrice: mechPrice,
        mechanicPriceMissing: !hasMech,
        currentStock: stock,
        availabilityStatus: avail,
        imageUrl: img,
        Product_ID: pid,
        Product_Name: name,
        SKU: sku,
        Category: cat,
        MRP: mrp,
        Retail_Price: retailPrice,
        Mechanic_Price: mechPrice,
        Current_Stock: stock,
        Image_URL: img,
        product_id: pid,
        product_name: name,
        retail_price: retailPrice,
        mechanic_price: mechPrice,
        mechanic_price_missing: !hasMech,
        current_stock: stock,
        availability_status: avail,
        image_url: img
      }
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    product: {
      productId: pid,
      productName: name,
      sku: sku,
      category: cat,
      mrp: mrp,
      retailPrice: retailPrice,
      availableQty: stock,
      availabilityStatus: avail,
      imageUrl: img,
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: cat,
      MRP: mrp,
      Retail_Price: retailPrice,
      Current_Stock: stock,
      Stock_Availability: stock > 0 ? 'Available' : 'Out of Stock',
      Image_URL: img,
      product_id: pid,
      product_name: name,
      retail_price: retailPrice,
      available_qty: stock,
      availability_status: avail,
      image_url: img
    }
  }, mon);
}

/**
 * CATEGORIES ENDPOINT:
 * Returns unique sorted product categories and item counts from existing PRODUCTS sheet.
 */
function handleGetCategories(req) {
  var mon = createExecMonitor_('handleGetCategories');
  var includeInactive = Boolean(req && (req.includeInactive === true || req.includeInactive === 'true'));
  var rows = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(req) });
  mon.assertBudget('reading categories');

  var countsByNorm = {};
  var displayByNorm = {};
  for (var i = 0; i < rows.length; i++) {
    var p = rows[i];
    if (!includeInactive && String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
    var cat = String(p.Category || '').trim();
    if (!cat) continue;
    var norm = cat.toLowerCase();
    if (!displayByNorm[norm]) {
      displayByNorm[norm] = cat;
      countsByNorm[norm] = 0;
    }
    countsByNorm[norm]++;
  }

  var norms = Object.keys(displayByNorm);
  norms.sort(function (a, b) {
    return displayByNorm[a].localeCompare(displayByNorm[b]);
  });

  var categories = [];
  var categoryCounts = [];
  for (var j = 0; j < norms.length; j++) {
    var name = displayByNorm[norms[j]];
    categories.push(name);
    categoryCounts.push({ category: name, count: countsByNorm[norms[j]] });
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    version: API_VERSION,
    total: categories.length,
    categories: categories,
    categoryCounts: categoryCounts
  }, mon);
}

/**
 * PRODUCT IMAGE URLS ENDPOINT:
 * Returns normalized Product_ID, SKU, Product_Name, Category, and Image_URL without exposing sensitive pricing.
 */
function handleGetProductImages(req) {
  var mon = createExecMonitor_('handleGetProductImages');
  var q = String((req && (req.query || req.q)) || '').trim().toLowerCase();
  var targetSku = String((req && (req.sku || req.SKU)) || '').trim().toUpperCase();
  var targetPid = String((req && (req.productId || req.Product_ID)) || '').trim().toUpperCase();
  var category = String((req && req.category) || '').trim().toLowerCase();
  var onlyWithImages = Boolean(req && (req.onlyWithImages === true || req.onlyWithImages === 'true'));
  var rows = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(req) });
  mon.assertBudget('reading product images');

  var out = [];
  for (var i = 0; i < rows.length; i++) {
    var p = rows[i];
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
    var pid = String(p.Product_ID || '').trim();
    var name = String(p.Product_Name || pid).trim();
    var sku = String(p.SKU || '').trim();
    var cat = String(p.Category || '').trim();
    if (!pid && !name && !sku) continue;
    if (targetSku && sku.toUpperCase() !== targetSku) continue;
    if (targetPid && pid.toUpperCase() !== targetPid) continue;
    if (category && category !== 'all' && cat.toLowerCase() !== category) continue;
    if (q && (pid + ' ' + name + ' ' + sku + ' ' + cat).toLowerCase().indexOf(q) === -1) continue;

    var img = sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
    if (onlyWithImages && !img) continue;

    out.push({
      Product_ID: pid,
      Product_Name: name,
      SKU: sku,
      Category: cat,
      Image_URL: img,
      productId: pid,
      productName: name,
      sku: sku,
      category: cat,
      imageUrl: img,
      image_url: img,
      driveFileId: extractDriveFileIdFromUrl_(img)
    });
  }

  if (shouldOmitProductsPayload_(req)) {
    return attachTimingMeta_({ ok: true, success: true, version: API_VERSION, total: out.length, images: [] }, mon);
  }

  var paged = paginateItems_(out, req);
  var resp = { ok: true, success: true, version: API_VERSION, total: paged.total, images: paged.items };
  if (paged.pagination) {
    resp.pagination = paged.pagination;
  }
  return attachTimingMeta_(resp, mon);
}

/* -------------------- OWNER CRUD & AUTHENTICATED WRITES -------------------- */

function handleOwnerProducts(token, req) {
  var mon = createExecMonitor_('handleOwnerProducts');
  verifyToken(token, ['OWNER']);
  var rawProducts = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: shouldBypassProductCache_(req) });
  mon.assertBudget('reading owner products');

  var q = String((req && (req.query || req.q)) || '').trim().toLowerCase();
  var category = String((req && req.category) || '').trim().toLowerCase();
  var omitImages = Boolean(req && (req.omitImages === true || req.omitImages === 'true'));
  var filtered = rawProducts;
  if (q || (category && category !== 'all')) {
    filtered = [];
    for (var i = 0; i < rawProducts.length; i++) {
      var rp = rawProducts[i];
      var rPid = String(rp.Product_ID || '').trim();
      var rName = String(rp.Product_Name || rPid).trim();
      var rSku = String(rp.SKU || '').trim();
      var rCat = String(rp.Category || '').trim();
      if (category && category !== 'all' && rCat.toLowerCase() !== category) continue;
      if (q && (rPid + ' ' + rName + ' ' + rSku + ' ' + rCat).toLowerCase().indexOf(q) === -1) continue;
      filtered.push(rp);
    }
  }

  if (shouldOmitProductsPayload_(req)) {
    return attachTimingMeta_({ ok: true, success: true, version: API_VERSION, total: filtered.length, products: [] }, mon);
  }

  var paged = paginateItems_(filtered, req);
  var formatted = paged.items.map(function (p) {
    return formatOwnerProductRecord_(p, { omitImages: omitImages });
  });

  var resp = { ok: true, version: API_VERSION, total: paged.total, products: formatted };
  if (paged.pagination) {
    resp.pagination = paged.pagination;
  }
  return attachTimingMeta_(resp, mon);
}

function buildRowFromHeaders(headers, existingRowVals, obj) {
  return headers.map(function (h, idx) {
    if (obj[h] !== undefined) return obj[h];
    var canonical = resolveCanonicalProductHeader_(h);
    if (canonical && obj[canonical] !== undefined) return obj[canonical];
    var hNorm = normalizeHeaderKey_(h);
    if (hNorm) {
      var objKeys = Object.keys(obj);
      for (var k = 0; k < objKeys.length; k++) {
        if (normalizeHeaderKey_(objKeys[k]) === hNorm && obj[objKeys[k]] !== undefined) {
          return obj[objKeys[k]];
        }
      }
    }
    if (canonical === 'Stock_Availability' || h === 'Stock_Availability') {
      return Number(obj.Current_Stock || 0) > 0 ? 'Available' : 'Out of Stock';
    }
    if (canonical === 'Low_Stock' || h === 'Low_Stock') {
      return Number(obj.Current_Stock || 0) <= Number(obj.Minimum_Stock || 0);
    }
    return existingRowVals && existingRowVals[idx] !== undefined ? existingRowVals[idx] : '';
  });
}

function handleSaveProduct(token, body) {
  var mon = createExecMonitor_('handleSaveProduct');
  var user = verifyToken(token, ['OWNER']);
  var p = (body && body.product) ? body.product : (body || {});
  var productId = String(pickProductField_(p, ['Product_ID', 'productId', 'product_id']) || '').trim();
  var name = String(pickProductField_(p, ['Product_Name', 'productName', 'product_name']) || productId || '').trim();
  var sku = String(pickProductField_(p, ['SKU', 'sku']) || '').trim();
  if (!name || !sku) {
    return attachTimingMeta_({ ok: false, error: 'Product Name and SKU are required.' }, mon);
  }

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var rows = bundle.objects;

  var existingIdx = -1;
  if (productId) {
    for (var i = 0; i < rows.length; i++) {
      if (String(rows[i].Product_ID || '').trim() === productId) {
        existingIdx = i;
        break;
      }
    }
  }
  if (existingIdx === -1 && !productId && sku) {
    var skuMatches = [];
    for (var sIdx = 0; sIdx < rows.length; sIdx++) {
      if (String(rows[sIdx].SKU || '').trim().toUpperCase() === sku.toUpperCase()) {
        skuMatches.push(sIdx);
      }
    }
    if (skuMatches.length === 1) {
      existingIdx = skuMatches[0];
    }
  }

  if (existingIdx !== -1) {
    var existingRow = rows[existingIdx];
    var rowNum = existingRow._rowNumber;
    var beforeStock = Math.max(0, Math.floor(parseSheetNumericValue_(existingRow.Current_Stock) || 0));
    var rawIncomingStock = pickProductField_(p, ['Current_Stock', 'currentStock', 'current_stock']);
    var parsedIncomingStock = parseSheetNumericValue_(rawIncomingStock);
    var currentStock = parsedIncomingStock !== null
      ? Math.max(0, Math.floor(parsedIncomingStock))
      : beforeStock;

    var rawMinStock = pickProductField_(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock']);
    var parsedMinStock = parseSheetNumericValue_(rawMinStock);
    var existingMinStock = parseSheetNumericValue_(existingRow.Minimum_Stock);
    var minStock = parsedMinStock !== null
      ? Math.max(0, Math.floor(parsedMinStock))
      : (existingMinStock !== null ? Math.max(0, Math.floor(existingMinStock)) : 5);

    var incomingImage = pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']);
    var nextImage = incomingImage !== undefined
      ? sanitizeImageUrl(incomingImage)
      : sanitizeImageUrl(existingRow.Image_URL);

    var updated = {
      Product_ID: String(existingRow.Product_ID || productId || ('PRD-' + Date.now())).trim(),
      Product_Name: name,
      SKU: sku,
      Category: String(pickProductField_(p, ['Category', 'category']) || existingRow.Category || 'General').trim(),
      Brand: String(pickProductField_(p, ['Brand', 'brand']) || existingRow.Brand || '').trim(),
      MRP: resolveUpdatedPrice_(p, ['MRP', 'mrp'], existingRow.MRP),
      Retail_Price: resolveUpdatedPrice_(p, ['Retail_Price', 'retailPrice', 'retail_price'], existingRow.Retail_Price),
      Mechanic_Price: resolveUpdatedPrice_(p, ['Mechanic_Price', 'mechanicPrice', 'mechanic_price'], existingRow.Mechanic_Price),
      Purchase_Price: resolveUpdatedPrice_(p, ['Purchase_Price', 'purchasePrice', 'purchase_price'], existingRow.Purchase_Price),
      Current_Stock: currentStock,
      Minimum_Stock: minStock,
      Status: String(pickProductField_(p, ['Status', 'status']) || existingRow.Status || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
      Image_URL: nextImage,
      Zoho_Item_ID: String(pickProductField_(p, ['Zoho_Item_ID', 'zohoItemId', 'zoho_item_id']) || existingRow.Zoho_Item_ID || '').trim()
    };
    var existingVals = grid[rowNum - 1] || [];
    var rowValues = buildRowFromHeaders(headers, existingVals, updated);
    sheet.getRange(rowNum, 1, 1, headers.length).setValues([rowValues]);
    getExecutionContext_().sheetWrites++;
    var updateVerify = flushAndVerifyRowById_(SHEETS.PRODUCTS, 'Product_ID', updated.Product_ID, {
      SKU: updated.SKU,
      Current_Stock: updated.Current_Stock,
      Retail_Price: updated.Retail_Price
    });
    if (!updateVerify.ok) {
      return attachTimingMeta_({
        ok: false,
        success: false,
        verified: false,
        errorCode: updateVerify.errorCode,
        error: updateVerify.error
      }, mon);
    }

    if (currentStock !== beforeStock) {
      appendRowObject(SHEETS.STOCK_MOVEMENTS, {
        Movement_ID: generateUniqueId_('MOV'),
        Date: new Date().toISOString(),
        Product_ID: updated.Product_ID,
        Product_Name: updated.Product_Name,
        SKU: updated.SKU,
        Movement_Type: 'ADJUSTMENT',
        Reference_ID: updated.Product_ID,
        Qty_Change: currentStock - beforeStock,
        Stock_Before: beforeStock,
        Stock_After: currentStock,
        Notes: 'Updated product stock via saveProduct',
        Performed_By: user.username
      });
      flushSheetWrites_();
    }
    return attachTimingMeta_({
      ok: true,
      success: true,
      verified: true,
      action: 'updated',
      savedAt: new Date().toISOString(),
      product: formatOwnerProductRecord_(updated)
    }, mon);
  }

  // Create new product
  productId = productId || generateUniqueId_('PRD');
  var rawInitStock = pickProductField_(p, ['Current_Stock', 'currentStock', 'current_stock', 'Opening_Stock']);
  var initialStock = Math.max(0, Math.floor(parseSheetNumericValue_(rawInitStock) || 0));
  var rawNewMinStock = parseSheetNumericValue_(pickProductField_(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock']));
  var created = {
    Product_ID: productId,
    Product_Name: name,
    SKU: sku,
    Category: String(pickProductField_(p, ['Category', 'category']) || 'General').trim(),
    Brand: String(pickProductField_(p, ['Brand', 'brand']) || '').trim(),
    MRP: Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['MRP', 'mrp'])) || 0),
    Retail_Price: Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Retail_Price', 'retailPrice', 'retail_price'])) || 0),
    Mechanic_Price: Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Mechanic_Price', 'mechanicPrice', 'mechanic_price'])) || 0),
    Purchase_Price: Math.max(0, parseSheetNumericValue_(pickProductField_(p, ['Purchase_Price', 'purchasePrice', 'purchase_price'])) || 0),
    Current_Stock: initialStock,
    Minimum_Stock: rawNewMinStock !== null ? Math.max(0, Math.floor(rawNewMinStock)) : 5,
    Status: String(pickProductField_(p, ['Status', 'status']) || 'ACTIVE').trim().toUpperCase() === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
    Image_URL: sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url'])),
    Zoho_Item_ID: String(pickProductField_(p, ['Zoho_Item_ID', 'zohoItemId', 'zoho_item_id']) || '').trim()
  };
  var newRowValues = buildRowFromHeaders(headers, null, created);
  sheet.appendRow(newRowValues);
  getExecutionContext_().sheetWrites++;
  var createVerify = flushAndVerifyRowById_(SHEETS.PRODUCTS, 'Product_ID', productId, {
    SKU: created.SKU,
    Current_Stock: created.Current_Stock
  });
  if (!createVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: createVerify.errorCode,
      error: createVerify.error
    }, mon);
  }

  if (initialStock > 0) {
    appendRowObject(SHEETS.STOCK_MOVEMENTS, {
      Movement_ID: generateUniqueId_('MOV'),
      Date: new Date().toISOString(),
      Product_ID: productId,
      Product_Name: name,
      SKU: sku,
      Movement_Type: 'OPENING',
      Reference_ID: productId,
      Qty_Change: initialStock,
      Stock_Before: 0,
      Stock_After: initialStock,
      Notes: 'Initial current stock on product creation',
      Performed_By: user.username
    });
    flushSheetWrites_();
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    action: 'created',
    savedAt: new Date().toISOString(),
    product: formatOwnerProductRecord_(created)
  }, mon);
}

/**
 * Authenticated stock update action:
 * { action: "updateStock", token: "...", sku: "SKB0366", productId?: "...", currentStock: 10, notes?: "..." }
 */
function handleUpdateStock(token, body) {
  var mon = createExecMonitor_('handleUpdateStock');
  var user = verifyToken(token, ['OWNER']);
  var targetSku = String(body.sku || body.SKU || '').trim().toUpperCase();
  var targetPid = String(body.productId || body.Product_ID || '').trim();
  if (!targetSku && !targetPid) {
    return attachTimingMeta_({ ok: false, error: 'SKU or Product_ID is required to update stock.' }, mon);
  }
  if (body.currentStock === undefined && body.Current_Stock === undefined) {
    return attachTimingMeta_({ ok: false, error: 'currentStock is required.' }, mon);
  }
  var nextStock = Number(body.currentStock !== undefined ? body.currentStock : body.Current_Stock);
  if (!isFinite(nextStock) || nextStock < 0) {
    return attachTimingMeta_({ ok: false, error: 'Current_Stock must be a valid non-negative number.' }, mon);
  }

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var rows = bundle.objects;

  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');
  if (stockCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Current_Stock column missing in PRODUCTS sheet.' }, mon);
  }

  var found = null;
  for (var i = 0; i < rows.length; i++) {
    var rowSku = String(rows[i].SKU || '').trim().toUpperCase();
    var rowPid = String(rows[i].Product_ID || '').trim();
    if ((targetSku && rowSku === targetSku) || (targetPid && rowPid === targetPid)) {
      found = rows[i];
      break;
    }
  }
  if (!found) {
    return attachTimingMeta_({ ok: false, error: 'Product not found in PRODUCTS sheet.' }, mon);
  }

  var rowNum = found._rowNumber;
  var beforeStock = Number(found.Current_Stock || 0) || 0;
  var minStock = Number(found.Minimum_Stock || 0) || 0;

  var rowCopy = (grid[rowNum - 1] || []).slice();
  while (rowCopy.length < headers.length) rowCopy.push('');
  rowCopy[stockCol - 1] = nextStock;

  var availCol = findHeaderColNumber_(headers, 'Stock_Availability');
  if (availCol > 0) {
    rowCopy[availCol - 1] = nextStock > 0 ? 'Available' : 'Out of Stock';
  }
  var lowCol = findHeaderColNumber_(headers, 'Low_Stock');
  if (lowCol > 0) {
    rowCopy[lowCol - 1] = nextStock <= minStock;
  }

  // Single batch row write instead of multiple cell setValue() calls
  sheet.getRange(rowNum, 1, 1, headers.length).setValues([rowCopy]);
  getExecutionContext_().sheetWrites++;
  var stockVerify = flushAndVerifyRowById_(SHEETS.PRODUCTS, 'Product_ID', String(found.Product_ID || ''), {
    Current_Stock: nextStock
  });
  if (!stockVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: stockVerify.errorCode,
      error: stockVerify.error
    }, mon);
  }

  var movId = generateUniqueId_('MOV');
  var movTime = new Date().toISOString();
  appendRowObject(SHEETS.STOCK_MOVEMENTS, {
    Movement_ID: movId,
    Date: movTime,
    Product_ID: String(found.Product_ID || ''),
    Product_Name: String(found.Product_Name || found.Product_ID || ''),
    SKU: String(found.SKU || ''),
    Movement_Type: 'ADJUSTMENT',
    Reference_ID: String(found.SKU || found.Product_ID || ''),
    Qty_Change: nextStock - beforeStock,
    Stock_Before: beforeStock,
    Stock_After: nextStock,
    Notes: String(body.notes || 'Authenticated stock update').trim(),
    Performed_By: user.username
  });
  flushSheetWrites_();

  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    savedAt: movTime,
    sku: String(found.SKU || ''),
    productId: String(found.Product_ID || ''),
    stockBefore: beforeStock,
    currentStock: nextStock,
    movementId: movId
  }, mon);
}

function handleDeleteProduct(token, body) {
  var mon = createExecMonitor_('handleDeleteProduct');
  verifyToken(token, ['OWNER']);
  var productId = String(body.productId || '').trim();
  var sku = String(body.sku || body.SKU || '').trim().toUpperCase();
  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var rows = bundle.objects;
  for (var i = 0; i < rows.length; i++) {
    var rowPid = String(rows[i].Product_ID || '').trim();
    var rowSku = String(rows[i].SKU || '').trim().toUpperCase();
    if ((productId && rowPid === productId) || (sku && rowSku === sku)) {
      sheet.deleteRow(rows[i]._rowNumber);
      getExecutionContext_().sheetWrites++;
      flushSheetWrites_();
      invalidateSheetCache_(SHEETS.PRODUCTS);
      var afterRows = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: true });
      var stillExists = false;
      for (var k = 0; k < afterRows.length; k++) {
        if (rowPid && String(afterRows[k].Product_ID || '').trim() === rowPid) {
          stillExists = true;
          break;
        }
      }
      if (stillExists) {
        return attachTimingMeta_({
          ok: false,
          success: false,
          verified: false,
          errorCode: 'READBACK_VERIFICATION_FAILED',
          error: 'Product row still exists after delete attempt.'
        }, mon);
      }
      return attachTimingMeta_({
        ok: true,
        success: true,
        verified: true,
        deletedProductId: rowPid,
        savedAt: new Date().toISOString()
      }, mon);
    }
  }
  return attachTimingMeta_({ ok: false, error: 'Product not found.' }, mon);
}

function handleRecordPurchase(token, body) {
  var mon = createExecMonitor_('handleRecordPurchase');
  var user = verifyToken(token, ['OWNER']);
  var productId = String(body.productId || '').trim();
  var qty = Number(body.quantity || 0);
  var purchasePrice = Number(body.purchasePrice || 0);
  if (!productId || qty <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Valid product and positive quantity required.' }, mon);
  }
  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var rows = bundle.objects;

  var prod = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Product_ID) === productId) {
      prod = rows[i];
      break;
    }
  }
  if (!prod) return attachTimingMeta_({ ok: false, error: 'Product not found.' }, mon);

  var before = Number(prod.Current_Stock || 0);
  var after = before + qty;
  var purchaseId = generateUniqueId_('PUR');
  var nowIso = new Date().toISOString();

  var rowCopy = (grid[prod._rowNumber - 1] || []).slice();
  while (rowCopy.length < headers.length) rowCopy.push('');

  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');
  if (stockCol > 0) {
    rowCopy[stockCol - 1] = after;
  }
  var purPriceCol = findHeaderColNumber_(headers, 'Purchase_Price');
  if (purchasePrice > 0 && purPriceCol > 0) {
    rowCopy[purPriceCol - 1] = purchasePrice;
  }
  sheet.getRange(prod._rowNumber, 1, 1, headers.length).setValues([rowCopy]);
  getExecutionContext_().sheetWrites++;
  invalidateSheetCache_(SHEETS.PRODUCTS);

  var effectivePrice = purchasePrice > 0 ? purchasePrice : (parseSheetNumericValue_(prod.Purchase_Price) || 0);
  var purchaseRecord = {
    Purchase_ID: purchaseId,
    Date: nowIso,
    Supplier_Name: String(body.supplierName || 'General Supplier').trim(),
    Invoice_No: String(body.invoiceNo || purchaseId).trim(),
    Product_ID: productId,
    Product_Name: prod.Product_Name || prod.Product_ID,
    SKU: prod.SKU,
    Quantity: qty,
    Purchase_Price: effectivePrice,
    Total_Amount: qty * effectivePrice,
    Notes: String(body.notes || '').trim(),
    Entered_By: user.username
  };
  appendRowObject(SHEETS.PURCHASES, purchaseRecord);

  appendRowObject(SHEETS.STOCK_MOVEMENTS, {
    Movement_ID: generateUniqueId_('MOV'),
    Date: nowIso,
    Product_ID: productId,
    Product_Name: prod.Product_Name || prod.Product_ID,
    SKU: prod.SKU,
    Movement_Type: 'PURCHASE',
    Reference_ID: purchaseId,
    Qty_Change: qty,
    Stock_Before: before,
    Stock_After: after,
    Notes: 'Purchase from ' + purchaseRecord.Supplier_Name,
    Performed_By: user.username
  });

  var purVerify = flushAndVerifyRowById_(SHEETS.PURCHASES, 'Purchase_ID', purchaseId, {
    Product_ID: productId,
    Quantity: qty
  });
  var prodVerify = flushAndVerifyRowById_(SHEETS.PRODUCTS, 'Product_ID', productId, {
    Current_Stock: after
  });
  if (!purVerify.ok || !prodVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: (!purVerify.ok ? purVerify.errorCode : prodVerify.errorCode),
      error: (!purVerify.ok ? purVerify.error : prodVerify.error)
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    savedAt: nowIso,
    purchase: purchaseRecord,
    newStock: after
  }, mon);
}

function handleRecordSale(token, body) {
  var mon = createExecMonitor_('handleRecordSale');
  var user = verifyToken(token, ['OWNER']);
  var items = body.items || [];
  if (!items.length) {
    return attachTimingMeta_({ ok: false, error: 'At least one sale item is required.' }, mon);
  }
  var buyerType = String(body.buyerType || 'CUSTOMER').toUpperCase();
  var buyerName = String(body.buyerName || (buyerType === 'MECHANIC' ? 'Mechanic' : 'Walk-in Customer')).trim();
  var buyerUserId = String(body.buyerUserId || '').trim();
  var paymentMode = String(body.paymentMode || 'CASH').trim();

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var rows = bundle.objects;
  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');

  var byPid = {};
  for (var idx = 0; idx < rows.length; idx++) {
    byPid[String(rows[idx].Product_ID)] = rows[idx];
  }

  var prepared = [];
  var subtotal = 0;
  for (var i = 0; i < items.length; i++) {
    var req = items[i];
    var pid = String(req.productId || '');
    var qty = Number(req.quantity || 0);
    if (qty <= 0) {
      return attachTimingMeta_({ ok: false, error: 'Quantity must be greater than zero.' }, mon);
    }
    var prod = byPid[pid] || null;
    if (!prod) {
      return attachTimingMeta_({ ok: false, error: 'Product not found: ' + pid }, mon);
    }
    var available = Number(prod.Current_Stock || 0);
    if (available < qty) {
      return attachTimingMeta_({
        ok: false,
        error: 'Insufficient stock for ' + (prod.Product_Name || prod.Product_ID) + ' (Available: ' + available + ', Requested: ' + qty + ')'
      }, mon);
    }
    var unitPrice = req.unitPrice !== undefined && Number(req.unitPrice) > 0
      ? Number(req.unitPrice)
      : (buyerType === 'MECHANIC' ? Number(prod.Mechanic_Price || 0) : Number(prod.Retail_Price || 0));
    var lineTotal = unitPrice * qty;
    subtotal += lineTotal;
    // Reflect stock decrement in prod in case the same SKU/Product_ID appears twice in one invoice
    prod.Current_Stock = available - qty;
    prepared.push({
      rowNumber: prod._rowNumber,
      prod: prod,
      qty: qty,
      unitPrice: unitPrice,
      lineTotal: lineTotal,
      before: available,
      after: available - qty
    });
  }

  var saleId = generateUniqueId_('SAL');
  var invoiceNo = String(body.invoiceNo || ('INV-' + String(Date.now()).slice(-6))).trim();
  var nowIso = new Date().toISOString();

  var saleRecord = {
    Sale_ID: saleId,
    Date: nowIso,
    Invoice_No: invoiceNo,
    Buyer_Type: buyerType,
    Buyer_Name: buyerName,
    Buyer_User_ID: buyerUserId,
    Subtotal: subtotal,
    Total_Amount: subtotal,
    Points_Earned: Number(body.pointsEarned || 0),
    Payment_Mode: paymentMode,
    Entered_By: user.username
  };
  appendRowObject(SHEETS.SALES, saleRecord);

  var saleItemRecords = [];
  var movementRecords = [];
  var dirtyStockRowNums = [];

  for (var k = 0; k < prepared.length; k++) {
    var line = prepared[k];
    if (stockCol > 0) {
      if (!grid[line.rowNumber - 1]) grid[line.rowNumber - 1] = [];
      grid[line.rowNumber - 1][stockCol - 1] = line.after;
      dirtyStockRowNums.push(line.rowNumber);
    }
    saleItemRecords.push({
      Item_ID: generateUniqueId_('SIT'),
      Sale_ID: saleId,
      Product_ID: line.prod.Product_ID,
      Product_Name: line.prod.Product_Name || line.prod.Product_ID,
      SKU: line.prod.SKU,
      Quantity: line.qty,
      Unit_Price: line.unitPrice,
      Line_Total: line.lineTotal
    });
    movementRecords.push({
      Movement_ID: generateUniqueId_('MOV'),
      Date: nowIso,
      Product_ID: line.prod.Product_ID,
      Product_Name: line.prod.Product_Name || line.prod.Product_ID,
      SKU: line.prod.SKU,
      Movement_Type: 'SALE',
      Reference_ID: saleId,
      Qty_Change: -line.qty,
      Stock_Before: line.before,
      Stock_After: line.after,
      Notes: 'Sale ' + invoiceNo + ' (' + buyerType + ')',
      Performed_By: user.username
    });
  }

  if (stockCol > 0 && dirtyStockRowNums.length > 0) {
    writeSingleColumnSpanFromGrid_(sheet, stockCol, grid, dirtyStockRowNums);
    invalidateSheetCache_(SHEETS.PRODUCTS);
  }
  appendRowsBulk_(SHEETS.SALE_ITEMS, saleItemRecords);
  appendRowsBulk_(SHEETS.STOCK_MOVEMENTS, movementRecords);

  var saleVerify = flushAndVerifyRowById_(SHEETS.SALES, 'Sale_ID', saleId, {
    Invoice_No: invoiceNo,
    Total_Amount: subtotal
  });
  if (!saleVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: saleVerify.errorCode,
      error: saleVerify.error
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    savedAt: nowIso,
    sale: saleRecord,
    saleItems: saleItemRecords
  }, mon);
}

function handleGetPurchases(token) {
  var mon = createExecMonitor_('handleGetPurchases');
  verifyToken(token, ['OWNER']);
  return attachTimingMeta_({ ok: true, purchases: readSheetObjects(SHEETS.PURCHASES).reverse() }, mon);
}

function handleGetSales(token) {
  var mon = createExecMonitor_('handleGetSales');
  verifyToken(token, ['OWNER']);
  var sales = readSheetObjects(SHEETS.SALES).reverse();
  var items = readSheetObjects(SHEETS.SALE_ITEMS);
  return attachTimingMeta_({ ok: true, sales: sales, saleItems: items }, mon);
}

function handleGetStockMovements(token) {
  var mon = createExecMonitor_('handleGetStockMovements');
  verifyToken(token, ['OWNER']);
  return attachTimingMeta_({ ok: true, movements: readSheetObjects(SHEETS.STOCK_MOVEMENTS).reverse() }, mon);
}

function handleSaveOrder(token, body) {
  var mon = createExecMonitor_('handleSaveOrder');
  var src = (body && body.order && typeof body.order === 'object') ? body.order : (body || {});
  var buyerType = String(src.Buyer_Type || src.buyerType || 'CUSTOMER').trim().toUpperCase();
  if (buyerType !== 'MECHANIC') buyerType = 'CUSTOMER';

  var authUser = null;
  if (token) {
    try {
      authUser = verifyToken(token, ['OWNER', 'STAFF', 'MECHANIC', 'CUSTOMER']);
    } catch (_) {
      authUser = null;
    }
  }

  var nowMs = Date.now();
  var nowIso = new Date(nowMs).toISOString();
  var orderId = String(src.Order_ID || src.orderId || generateUniqueId_('ORD')).trim();
  var orderNo = String(src.Order_No || src.orderNo || ('KMS-ORD-' + String(nowMs).slice(-6))).trim();
  var dateStr = String(src.Date || src.date || nowIso).trim();
  var buyerName = String(
    src.Buyer_Name || src.buyerName || src.Customer_Name || src.customerName ||
    (authUser && authUser.fullName) || (buyerType === 'MECHANIC' ? 'Mechanic' : '')
  ).trim();
  var contactPhone = String(
    src.Contact_Phone || src.contactPhone || src.Customer_Phone || src.customerPhone || ''
  ).trim();
  var buyerUserId = String(src.Buyer_User_ID || src.buyerUserId || (authUser && authUser.userId) || '').trim();
  var customerCode = String(src.Customer_Code || src.customerCode || '').trim();
  var notes = String(src.Notes || src.notes || '').trim();
  var searchQuery = String(src.Search_Query || src.searchQuery || '').trim();
  var vehicleModel = String(src.Vehicle_Model || src.vehicleModel || '').trim();
  var idempotencyKey = String(src.Idempotency_Key || src.idempotencyKey || '').trim();
  var rawItems = Array.isArray(src.Items || src.items) ? (src.Items || src.items) : [];

  var cleanItems = [];
  var summaryParts = [];
  var calcTotal = 0;
  for (var i = 0; i < rawItems.length; i++) {
    var it = rawItems[i] || {};
    var pid = String(it.Product_ID || it.productId || '').trim();
    var pname = String(it.Product_Name || it.productName || pid).trim();
    var sku = String(it.SKU || it.sku || '').trim();
    var qty = Math.max(1, Math.floor(Number(it.Quantity || it.quantity || 1)));
    var unitPrice = Math.max(0, Number(it.Unit_Price !== undefined ? it.Unit_Price : (it.unitPrice || 0)) || 0);
    var lineTotal = Math.max(0, Number(it.Line_Total !== undefined ? it.Line_Total : (it.lineTotal || (unitPrice * qty))) || 0);
    if (!pid && !pname) continue;
    cleanItems.push({
      Product_ID: pid,
      Product_Name: pname,
      SKU: sku,
      Quantity: qty,
      Unit_Price: unitPrice,
      Line_Total: lineTotal
    });
    summaryParts.push(pname + (sku ? ' (' + sku + ')' : '') + ' x ' + qty);
    calcTotal += lineTotal;
  }

  var totalAmount = Number(src.Total_Amount !== undefined ? src.Total_Amount : (src.totalAmount !== undefined ? src.totalAmount : calcTotal)) || 0;
  var estimatedPoints = Math.max(0, Math.floor(Number(src.Estimated_Points !== undefined ? src.Estimated_Points : (src.estimatedPoints || 0)) || 0));
  var requestKind = String(src.Request_Kind || src.requestKind || (cleanItems.length > 0 ? 'ORDER' : 'SEARCH_ENQUIRY')).trim().toUpperCase();
  var allowedOrderStatuses = ['NEW', 'PENDING', 'CONFIRMED', 'PROCESSING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];
  var status = String(src.Status || src.status || 'NEW').trim().toUpperCase();
  if (allowedOrderStatuses.indexOf(status) === -1) status = 'NEW';
  var itemsSummary = String(src.Items_Summary || src.itemsSummary || summaryParts.join(', ') || searchQuery || notes || 'Enquiry').trim();

  var existingOrders = readSheetObjects(SHEETS.ORDERS, { bypassCache: true });
  for (var eIdx = 0; eIdx < existingOrders.length; eIdx++) {
    var ex = existingOrders[eIdx];
    if ((orderId && String(ex.Order_ID || '').trim() === orderId) ||
        (orderNo && String(ex.Order_No || '').trim() === orderNo) ||
        (idempotencyKey && String(ex.Idempotency_Key || '').trim() === idempotencyKey)) {
      return attachTimingMeta_({ ok: true, success: true, verified: true, deduplicated: true, orderId: ex.Order_ID, orderNo: ex.Order_No || orderNo }, mon);
    }
  }

  var rowObj = {
    Order_ID: orderId,
    Date: dateStr,
    Customer_Name: buyerName,
    Customer_Phone: contactPhone,
    Vehicle_Model: vehicleModel,
    Items_Summary: itemsSummary,
    Total_Amount: totalAmount,
    Status: status,
    Notes: notes,
    Entered_By: (authUser && authUser.username) || buyerType,
    Order_No: orderNo,
    Buyer_Type: buyerType,
    Buyer_User_ID: buyerUserId,
    Customer_Code: customerCode,
    Request_Kind: requestKind,
    Search_Query: searchQuery,
    Estimated_Points: estimatedPoints,
    Items_JSON: JSON.stringify(cleanItems),
    Staff_User_ID: String(src.Staff_User_ID || src.staffUserId || (authUser && authUser.role === 'STAFF' ? authUser.userId : '')).trim(),
    Staff_Code: String(src.Staff_Code || src.staffCode || '').trim(),
    Staff_Name: String(src.Staff_Name || src.staffName || '').trim(),
    Idempotency_Key: idempotencyKey,
    Updated_At: nowIso
  };

  appendRowObject(SHEETS.ORDERS, rowObj);
  var orderVerify = flushAndVerifyRowById_(SHEETS.ORDERS, 'Order_ID', orderId, {
    Order_No: orderNo,
    Status: status
  });
  if (!orderVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: orderVerify.errorCode,
      error: orderVerify.error
    }, mon);
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    savedAt: nowIso,
    orderId: orderId,
    orderNo: orderNo,
    status: status
  }, mon);
}

function handleGetOrders(token) {
  var mon = createExecMonitor_('handleGetOrders');
  var user = verifyToken(token, ['OWNER', 'STAFF']);
  var isStaff = String(user.role || '').toUpperCase() === 'STAFF';
  var rawOrders = readSheetObjects(SHEETS.ORDERS, { bypassCache: true }).reverse();
  if (isStaff) {
    rawOrders = rawOrders.filter(function (r) {
      return String(r.Staff_User_ID || '').trim() === String(user.userId || '').trim();
    });
  }
  var orders = rawOrders.map(function (r) {
    var items = [];
    var rawJson = String(r.Items_JSON || '').trim();
    if (rawJson) {
      try {
        var parsed = JSON.parse(rawJson);
        if (Array.isArray(parsed)) items = parsed;
      } catch (_) {}
    }
    var ordId = String(r.Order_ID || '').trim();
    var ordNo = String(r.Order_No || ordId || '').trim();
    var buyerType = String(r.Buyer_Type || 'CUSTOMER').trim().toUpperCase();
    if (buyerType !== 'MECHANIC') buyerType = 'CUSTOMER';
    return {
      Order_ID: ordId,
      Order_No: ordNo,
      Date: String(r.Date || '').trim(),
      Buyer_Type: buyerType,
      Buyer_Name: String(r.Customer_Name || r.Buyer_Name || '').trim(),
      Contact_Phone: String(r.Customer_Phone || r.Contact_Phone || '').trim(),
      Buyer_User_ID: String(r.Buyer_User_ID || '').trim(),
      Customer_Code: String(r.Customer_Code || '').trim(),
      Request_Kind: String(r.Request_Kind || (items.length > 0 ? 'ORDER' : 'SEARCH_ENQUIRY')).trim(),
      Search_Query: String(r.Search_Query || '').trim(),
      Notes: String(r.Notes || '').trim(),
      Items_Summary: String(r.Items_Summary || '').trim(),
      Items: items,
      Total_Amount: Number(r.Total_Amount || 0) || 0,
      Estimated_Points: Math.max(0, Math.floor(Number(r.Estimated_Points || 0) || 0)),
      Status: String(r.Status || 'NEW').trim().toUpperCase(),
      Staff_User_ID: String(r.Staff_User_ID || '').trim(),
      Staff_Code: String(r.Staff_Code || '').trim(),
      Staff_Name: String(r.Staff_Name || '').trim(),
      Updated_At: String(r.Updated_At || '').trim()
    };
  });
  return attachTimingMeta_({ ok: true, success: true, orders: orders }, mon);
}

function handleUpdateOrderStatus(token, body) {
  var mon = createExecMonitor_('handleUpdateOrderStatus');
  var user = verifyToken(token, ['OWNER', 'STAFF']);
  var isStaff = String(user.role || '').toUpperCase() === 'STAFF';
  var targetId = String((body && (body.orderId || body.Order_ID || body.orderNo || body.Order_No)) || '').trim();
  var nextStatus = String((body && (body.status || body.Status)) || '').trim().toUpperCase();
  var allowedStatuses = ['NEW', 'PENDING', 'CONFIRMED', 'PROCESSING', 'READY_FOR_DELIVERY', 'COMPLETED', 'CANCELLED'];
  if (!targetId) {
    return attachTimingMeta_({ ok: false, error: 'Order ID is required.' }, mon);
  }
  if (allowedStatuses.indexOf(nextStatus) === -1) {
    return attachTimingMeta_({ ok: false, error: 'Invalid order status: ' + nextStatus }, mon);
  }

  var bundle = readSheetDataBundle_(SHEETS.ORDERS, { bypassCache: true });
  var statusCol = findHeaderColNumber_(bundle.headers, 'Status');
  var updatedCol = findHeaderColNumber_(bundle.headers, 'Updated_At');
  if (statusCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Status column missing in ORDERS sheet.' }, mon);
  }
  for (var i = 0; i < bundle.objects.length; i++) {
    var row = bundle.objects[i];
    if (String(row.Order_ID || '').trim() === targetId || String(row.Order_No || '').trim() === targetId) {
      if (isStaff && String(row.Staff_User_ID || '').trim() !== String(user.userId || '').trim()) {
        return attachTimingMeta_({ ok: false, error: 'Access denied: Staff can only update own orders.' }, mon);
      }
      var nowIso = new Date().toISOString();
      bundle.sheet.getRange(row._rowNumber, statusCol).setValue(nextStatus);
      if (updatedCol > 0) {
        bundle.sheet.getRange(row._rowNumber, updatedCol).setValue(nowIso);
      }
      getExecutionContext_().sheetWrites++;
      var verify = flushAndVerifyRowById_(SHEETS.ORDERS, 'Order_ID', String(row.Order_ID || targetId), {
        Status: nextStatus
      });
      if (!verify.ok) {
        return attachTimingMeta_({
          ok: false,
          success: false,
          verified: false,
          errorCode: verify.errorCode,
          error: verify.error
        }, mon);
      }
      return attachTimingMeta_({
        ok: true,
        success: true,
        verified: true,
        orderId: String(row.Order_ID || targetId),
        status: nextStatus,
        savedAt: nowIso
      }, mon);
    }
  }
  return attachTimingMeta_({ ok: false, error: 'Order not found in Google Sheets ORDERS.' }, mon);
}

function handleOwnerDashboard(token, req) {
  var mon = createExecMonitor_('handleOwnerDashboard');
  verifyToken(token, ['OWNER']);
  var bypassCache = shouldBypassProductCache_(req);
  var summaryOnly = Boolean(req && (req.summaryOnly === true || req.summaryOnly === 'true'));
  var omitImages = Boolean(req && (req.omitImages === true || req.omitImages === 'true'));
  var rawLowStockLimit = req && req.lowStockLimit !== undefined ? Number(req.lowStockLimit) : NaN;
  var lowStockLimit = isFinite(rawLowStockLimit) && rawLowStockLimit >= 0 ? Math.floor(rawLowStockLimit) : 0;

  var products = readSheetObjects(SHEETS.PRODUCTS, { bypassCache: bypassCache });
  var sales = readSheetObjects(SHEETS.SALES);
  var purchases = readSheetObjects(SHEETS.PURCHASES);
  mon.assertBudget('reading dashboard sheets');

  var now = new Date();
  var todayKey = now.toISOString().slice(0, 10);
  var monthKey = now.toISOString().slice(0, 7);
  var yearKey = now.toISOString().slice(0, 4);

  var dailySales = 0, monthlySales = 0, yearlySales = 0;
  sales.forEach(function (s) {
    var d = String(s.Date || '');
    var amt = Number(s.Total_Amount || 0);
    if (d.indexOf(todayKey) === 0) dailySales += amt;
    if (d.indexOf(monthKey) === 0) monthlySales += amt;
    if (d.indexOf(yearKey) === 0) yearlySales += amt;
  });

  var lowStock = [];
  var lowStockCount = 0;
  var totalUnits = 0;
  var stockCostValue = 0;
  var stockRetailValue = 0;
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    var cur = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var min = Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock) || 0));
    totalUnits += cur;
    stockCostValue += cur * Math.max(0, parseSheetNumericValue_(p.Purchase_Price) || 0);
    stockRetailValue += cur * Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0);
    if (cur <= min && String(p.Status || 'ACTIVE').toUpperCase() !== 'INACTIVE') {
      lowStockCount++;
      if (!summaryOnly && (lowStockLimit === 0 || lowStock.length < lowStockLimit)) {
        lowStock.push(formatOwnerProductRecord_(p, { omitImages: omitImages }));
      }
    }
  }

  return attachTimingMeta_({
    ok: true,
    summary: {
      totalProducts: products.length,
      totalUnits: totalUnits,
      lowStockCount: lowStockCount,
      stockCostValue: stockCostValue,
      stockRetailValue: stockRetailValue,
      dailySales: dailySales,
      monthlySales: monthlySales,
      yearlySales: yearlySales,
      totalPurchasesCount: purchases.length,
      totalSalesCount: sales.length
    },
    lowStockProducts: lowStock
  }, mon);
}

function handleGetUsers(token) {
  var mon = createExecMonitor_('handleGetUsers');
  verifyToken(token, ['OWNER']);
  var users = readSheetObjects(SHEETS.USERS).map(function (u) {
    return {
      User_ID: u.User_ID,
      Username: u.Username,
      Full_Name: u.Full_Name,
      Phone: u.Phone,
      Role: u.Role,
      Active: u.Active,
      Created_At: u.Created_At
    };
  });
  return attachTimingMeta_({ ok: true, users: users }, mon);
}

function handleSaveUser(token, body) {
  var mon = createExecMonitor_('handleSaveUser');
  verifyToken(token, ['OWNER']);
  var username = String(body.username || '').trim().toLowerCase();
  var fullName = String(body.fullName || '').trim();
  var phone = normalizePhoneDigits_(body.phone || '') || String(body.phone || '').trim();
  var password = String(body.password || '');
  var roleRaw = String(body.role || 'MECHANIC').toUpperCase();
  var role = roleRaw === 'OWNER' ? 'OWNER' : roleRaw === 'STAFF' ? 'STAFF' : roleRaw === 'CUSTOMER' ? 'CUSTOMER' : 'MECHANIC';
  if (!username || !fullName || password.length < 4) {
    return attachTimingMeta_({ ok: false, error: 'Username, Full Name, and Password (min 4 chars) required.' }, mon);
  }
  var existing = readSheetObjects(SHEETS.USERS, { bypassCache: true });
  for (var i = 0; i < existing.length; i++) {
    if (normalizeUserIdentifier_(existing[i].Username) === username) {
      return attachTimingMeta_({ ok: false, error: 'Username already exists.' }, mon);
    }
    var exPhone = normalizePhoneDigits_(existing[i].Phone);
    if (phone && phone.length === 10 && exPhone === phone) {
      return attachTimingMeta_({ ok: false, error: 'Mobile number is already registered to another user.' }, mon);
    }
  }
  var salt = Utilities.getUuid();
  var hash = hashPassword(password, salt);
  var nowIso = new Date().toISOString();
  var userId = String(body.userId || body.User_ID || generateUniqueId_('USR')).trim();
  var userObj = {
    User_ID: userId,
    Username: username,
    Full_Name: fullName,
    Phone: phone,
    Role: role,
    Password_Hash: hash,
    Salt: salt,
    Active: 'TRUE',
    Created_At: nowIso
  };
  appendRowObject(SHEETS.USERS, userObj);
  var userVerify = flushAndVerifyRowById_(SHEETS.USERS, 'User_ID', userId, {
    Username: username,
    Role: role
  });
  if (!userVerify.ok) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: userVerify.errorCode,
      error: userVerify.error
    }, mon);
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    savedAt: nowIso,
    user: {
      User_ID: userId,
      Username: username,
      Full_Name: fullName,
      Phone: phone,
      Role: role,
      Active: 'TRUE',
      Created_At: nowIso
    }
  }, mon);
}

function handleGetSettings(token) {
  var mon = createExecMonitor_('handleGetSettings');
  verifyToken(token, ['OWNER']);
  return attachTimingMeta_({ ok: true, settings: readSheetObjects(SHEETS.SETTINGS, { bypassCache: true }) }, mon);
}

function handleSaveSettings(token, body) {
  var mon = createExecMonitor_('handleSaveSettings');
  verifyToken(token, ['OWNER']);
  var entries = Array.isArray(body && body.settings) ? body.settings : [];
  if (entries.length === 0) {
    return attachTimingMeta_({ ok: false, error: 'At least one setting entry is required. Existing settings were not modified.' }, mon);
  }
  // Safe upsert by Key — NEVER calls clearContents() so existing settings are never wiped.
  var bundle = readSheetDataBundle_(SHEETS.SETTINGS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var keyCol = findHeaderColNumber_(headers, 'Key');
  var valCol = findHeaderColNumber_(headers, 'Value');
  if (keyCol <= 0 || valCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'SETTINGS sheet is missing Key or Value header columns.' }, mon);
  }

  var rowByKey = {};
  for (var i = 0; i < bundle.objects.length; i++) {
    var kStr = String(bundle.objects[i].Key || '').trim();
    if (kStr) rowByKey[kStr] = bundle.objects[i]._rowNumber;
  }

  var dirtyRows = [];
  var newRows = [];
  var savedKeys = [];
  for (var e = 0; e < entries.length; e++) {
    var item = entries[e] || {};
    var k = String(item.Key !== undefined ? item.Key : (item.key || '')).trim();
    if (!k) continue;
    var v = item.Value !== undefined ? item.Value : (item.value !== undefined ? item.value : '');
    savedKeys.push({ Key: k, Value: String(v) });
    if (rowByKey[k]) {
      var rNum = rowByKey[k];
      if (!grid[rNum - 1]) grid[rNum - 1] = [];
      grid[rNum - 1][valCol - 1] = String(v);
      dirtyRows.push(rNum);
    } else {
      newRows.push({ Key: k, Value: String(v) });
    }
  }

  if (dirtyRows.length > 0) {
    writeSingleColumnSpanFromGrid_(sheet, valCol, grid, dirtyRows);
  }
  if (newRows.length > 0) {
    appendRowsBulk_(SHEETS.SETTINGS, newRows);
  }
  flushSheetWrites_();
  invalidateSheetCache_(SHEETS.SETTINGS);

  var verifyBundle = readSheetDataBundle_(SHEETS.SETTINGS, { bypassCache: true });
  var verifyMap = {};
  for (var vi = 0; vi < verifyBundle.objects.length; vi++) {
    verifyMap[String(verifyBundle.objects[vi].Key || '').trim()] = String(verifyBundle.objects[vi].Value !== undefined ? verifyBundle.objects[vi].Value : '');
  }
  for (var sk = 0; sk < savedKeys.length; sk++) {
    if (verifyMap[savedKeys[sk].Key] !== savedKeys[sk].Value) {
      return attachTimingMeta_({
        ok: false,
        success: false,
        verified: false,
        errorCode: 'READBACK_VERIFICATION_FAILED',
        error: 'Verification mismatch for setting "' + savedKeys[sk].Key + '".'
      }, mon);
    }
  }
  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    updated: savedKeys.length,
    savedAt: new Date().toISOString()
  }, mon);
}

/* -------------------- BATCH SHEET READ/WRITE HELPERS -------------------- */

function parseGridToObjects_(sheetName, values) {
  if (!values || values.length <= 1) return [];
  var headers = values[0].map(function (h) { return cleanInvisibleAndTrim_(h); });
  var isProductsSheet = sheetName === SHEETS.PRODUCTS;
  var isUsersSheet = sheetName === SHEETS.USERS;
  var canonicalByCol = null;
  if (isProductsSheet || isUsersSheet) {
    canonicalByCol = [];
    for (var hc = 0; hc < headers.length; hc++) {
      canonicalByCol.push(
        headers[hc]
          ? isProductsSheet
            ? resolveCanonicalProductHeader_(headers[hc])
            : resolveCanonicalUserHeader_(headers[hc])
          : ''
      );
    }
  }

  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (!row || row.join('') === '') continue;
    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      var rawHeader = headers[c];
      if (!rawHeader) continue;
      obj[rawHeader] = row[c];
      if (isProductsSheet || isUsersSheet) {
        var canonical = canonicalByCol[c];
        if (canonical) {
          if (rawHeader === canonical || obj[canonical] === undefined || obj[canonical] === '') {
            obj[canonical] = row[c];
          }
        }
      }
    }
    out.push(obj);
  }
  return out;
}

function readSheetDataBundle_(sheetName, opts) {
  var ctx = getExecutionContext_();
  var bypassCache = Boolean(opts && opts.bypassCache);
  var ss = getSpreadsheet_();
  var sheet = ctx.sheets[sheetName] || findSheetCaseInsensitive_(ss, sheetName);
  if (!sheet) {
    sheet = ensureSheet(sheetName);
  } else {
    ctx.sheets[sheetName] = sheet;
  }

  if (!bypassCache && ctx.grids[sheetName] && ctx.objects[sheetName]) {
    ctx.cacheHit = true;
    return {
      sheet: sheet,
      headers: ctx.headers[sheetName] || ctx.grids[sheetName][0].map(function (h) { return String(h || '').trim(); }),
      grid: ctx.grids[sheetName],
      objects: ctx.objects[sheetName]
    };
  }

  var values = null;
  if (!bypassCache && sheetName === SHEETS.PRODUCTS) {
    values = readProductsGridFromScriptCache_();
    if (values) {
      ctx.cacheHit = true;
    }
  }

  if (!values) {
    var lastRow = sheet.getLastRow();
    var lastCol = sheet.getLastColumn();
    if (lastRow <= 0 || lastCol <= 0) {
      values = [HEADERS[sheetName].slice()];
    } else {
      values = sheet.getDataRange().getValues();
      ctx.sheetReads++;
    }
    if (!bypassCache && sheetName === SHEETS.PRODUCTS && values.length > 0) {
      writeProductsGridToScriptCache_(values);
    }
  }

  var headers = (values[0] || HEADERS[sheetName] || []).map(function (h) { return String(h || '').trim(); });
  // Normalize grid row clones only when writing; store grid directly in ctx
  var objects = parseGridToObjects_(sheetName, values);

  ctx.headers[sheetName] = headers;
  ctx.grids[sheetName] = values;
  ctx.objects[sheetName] = objects;

  return {
    sheet: sheet,
    headers: headers,
    grid: values,
    objects: objects
  };
}

function readSheetObjects(sheetName, opts) {
  var ctx = getExecutionContext_();
  var bypassCache = Boolean(opts && opts.bypassCache);
  if (!bypassCache && ctx.objects[sheetName]) {
    ctx.cacheHit = true;
    return ctx.objects[sheetName];
  }

  var ss = getSpreadsheet_();
  var sheet = ctx.sheets[sheetName] || findSheetCaseInsensitive_(ss, sheetName);
  if (!sheet) return [];
  ctx.sheets[sheetName] = sheet;

  var values = null;
  if (!bypassCache && sheetName === SHEETS.PRODUCTS) {
    values = readProductsGridFromScriptCache_();
    if (values) {
      ctx.cacheHit = true;
    }
  }

  if (!values) {
    if (sheet.getLastRow() <= 1) return [];
    values = sheet.getDataRange().getValues();
    ctx.sheetReads++;
    if (!bypassCache && sheetName === SHEETS.PRODUCTS && values.length > 0) {
      writeProductsGridToScriptCache_(values);
    }
  }

  if (!values || values.length <= 1) return [];
  var headers = values[0].map(function (h) { return String(h || '').trim(); });
  var objects = parseGridToObjects_(sheetName, values);
  ctx.headers[sheetName] = headers;
  ctx.grids[sheetName] = values;
  ctx.objects[sheetName] = objects;
  return objects;
}

function writeContiguousRowBlocks_(sheet, numCols, rowNumbers, grid) {
  if (!rowNumbers || rowNumbers.length === 0) return;
  var sorted = rowNumbers.slice().sort(function (a, b) { return a - b; });
  var unique = [];
  for (var u = 0; u < sorted.length; u++) {
    if (u === 0 || sorted[u] !== sorted[u - 1]) unique.push(sorted[u]);
  }
  var ctx = getExecutionContext_();
  var startIdx = 0;
  while (startIdx < unique.length) {
    var blockStartRow = unique[startIdx];
    var blockEndRow = blockStartRow;
    while (startIdx + 1 < unique.length && unique[startIdx + 1] === blockEndRow + 1) {
      startIdx++;
      blockEndRow = unique[startIdx];
    }
    var blockRows = [];
    for (var r = blockStartRow; r <= blockEndRow; r++) {
      var row = (grid[r - 1] || []).slice(0, numCols);
      while (row.length < numCols) row.push('');
      blockRows.push(row);
    }
    sheet.getRange(blockStartRow, 1, blockRows.length, numCols).setValues(blockRows);
    ctx.sheetWrites++;
    startIdx++;
  }
}

function writeSingleColumnSpanFromGrid_(sheet, colNumber, grid, rowNumbers) {
  if (!rowNumbers || rowNumbers.length === 0 || colNumber <= 0) return null;
  var minRow = rowNumbers[0];
  var maxRow = rowNumbers[0];
  for (var i = 1; i < rowNumbers.length; i++) {
    if (rowNumbers[i] < minRow) minRow = rowNumbers[i];
    if (rowNumbers[i] > maxRow) maxRow = rowNumbers[i];
  }
  var spanLen = maxRow - minRow + 1;
  var colMatrix = [];
  for (var r = minRow; r <= maxRow; r++) {
    var row = grid[r - 1] || [];
    colMatrix.push([row[colNumber - 1] !== undefined ? row[colNumber - 1] : '']);
  }
  sheet.getRange(minRow, colNumber, spanLen, 1).setValues(colMatrix);
  getExecutionContext_().sheetWrites++;
  return { minRow: minRow, maxRow: maxRow, spanLen: spanLen };
}

function appendRowObject(sheetName, obj) {
  var sheet = ensureSheet(sheetName);
  var headers = getSheetHeaders(sheet, sheetName);
  var row = buildRowFromHeaders(headers, null, obj);
  sheet.appendRow(row);
  getExecutionContext_().sheetWrites++;
  invalidateSheetCache_(sheetName);
}

function appendRowsBulk_(sheetName, objects) {
  if (!objects || objects.length === 0) return 0;
  var sheet = ensureSheet(sheetName);
  var headers = getSheetHeaders(sheet, sheetName);
  var rows = [];
  for (var i = 0; i < objects.length; i++) {
    rows.push(buildRowFromHeaders(headers, null, objects[i]));
  }
  if (rows.length === 1) {
    sheet.appendRow(rows[0]);
    getExecutionContext_().sheetWrites++;
    invalidateSheetCache_(sheetName);
    return sheet.getLastRow();
  }
  var startRow = Math.max(2, sheet.getLastRow() + 1);
  sheet.getRange(startRow, 1, rows.length, headers.length).setValues(rows);
  getExecutionContext_().sheetWrites++;
  invalidateSheetCache_(sheetName);
  return startRow;
}

function sanitizeImageUrl(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (!u) return '';
  if (u.indexOf('https://drive.google.com/') === 0 || u.indexOf('http://drive.google.com/') === 0) {
    var fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch && fileMatch[1]) {
      return 'https://drive.google.com/thumbnail?id=' + fileMatch[1] + '&sz=w800';
    }
    var idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (idMatch && idMatch[1] && u.indexOf('/thumbnail') === -1) {
      return 'https://drive.google.com/thumbnail?id=' + idMatch[1] + '&sz=w800';
    }
  }
  if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0) {
    return u;
  }
  if (u.indexOf('/uploads/') === 0 || u.indexOf('/src/assets/images/') === 0) {
    return u;
  }
  return '';
}

function handleUploadProductImage(token, body) {
  var mon = createExecMonitor_('handleUploadProductImage');
  verifyToken(token, ['OWNER']);

  var rawBase64 = String((body && body.imageBase64) || '').trim();
  if (rawBase64.indexOf('data:') === 0 && rawBase64.indexOf(';base64,') !== -1) {
    rawBase64 = rawBase64.slice(rawBase64.indexOf(';base64,') + 8).trim();
  }
  var base64Data = rawBase64.replace(/\s+/g, '');

  var rawMime = String((body && body.mimeType) || 'image/jpeg').trim().toLowerCase();
  var mimeType = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
  var allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(mimeType) === -1) {
    return attachTimingMeta_({ ok: false, error: 'Only JPG, JPEG, PNG, or WEBP images are allowed.' }, mon);
  }
  if (!base64Data) {
    return attachTimingMeta_({ ok: false, error: 'Empty image payload.' }, mon);
  }

  var bytes = Utilities.base64Decode(base64Data);
  if (!bytes || bytes.length === 0) {
    return attachTimingMeta_({ ok: false, error: 'Uploaded image file is empty.' }, mon);
  }
  if (bytes.length > 5 * 1024 * 1024) {
    return attachTimingMeta_({ ok: false, error: 'Image must be smaller than 5 MB.' }, mon);
  }

  var ext = mimeType === 'image/png' ? 'png' : (mimeType === 'image/webp' ? 'webp' : 'jpg');
  var productId = String((body && (body.productId || body.Product_ID)) || '').trim();
  var updateSheet = !(body && (body.updateSheet === false || body.updateSheet === 'false'));

  var sheet = null;
  var imageCol = 0;
  var targetRow = null;
  if (updateSheet && productId) {
    var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
    sheet = bundle.sheet;
    imageCol = findHeaderColNumber_(bundle.headers, 'Image_URL');
    if (imageCol <= 0) {
      return attachTimingMeta_({ ok: false, error: 'Image_URL column missing in PRODUCTS sheet.' }, mon);
    }
    var targetUpper = productId.toUpperCase();
    var fallbackMatch = null;
    for (var i = 0; i < bundle.objects.length; i++) {
      var rowPid = String(bundle.objects[i].Product_ID || '').trim();
      if (!rowPid) continue;
      if (rowPid === productId) {
        targetRow = bundle.objects[i];
        break;
      }
      if (!fallbackMatch && rowPid.toUpperCase() === targetUpper) {
        fallbackMatch = bundle.objects[i];
      }
    }
    if (!targetRow) targetRow = fallbackMatch;
    if (!targetRow) {
      return attachTimingMeta_({ ok: false, error: 'Matching product not found for Product_ID: ' + productId }, mon);
    }
    productId = String(targetRow.Product_ID || productId).trim();
  }

  var safePid = productId ? productId.replace(/[^a-zA-Z0-9_-]/g, '_') : '';
  var requestedName = String((body && body.fileName) || '').replace(/[^a-zA-Z0-9._-]/g, '_');
  var fileName = safePid
    ? (safePid + '.' + ext)
    : (requestedName || ('part-' + Date.now() + '.' + ext));

  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var folders = DriveApp.getFoldersByName('KMS_PRODUCT_IMAGES');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('KMS_PRODUCT_IMAGES');

  if (safePid) {
    var extsToClear = ['jpg', 'jpeg', 'png', 'webp'];
    for (var eIdx = 0; eIdx < extsToClear.length; eIdx++) {
      var oldIter = folder.getFilesByName(safePid + '.' + extsToClear[eIdx]);
      while (oldIter.hasNext()) {
        oldIter.next().setTrashed(true);
      }
    }
  } else {
    var existingFiles = folder.getFilesByName(fileName);
    while (existingFiles.hasNext()) {
      existingFiles.next().setTrashed(true);
    }
  }

  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var fileId = file.getId();
  var imageUrl = 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=w800';
  var sheetUpdated = false;

  if (targetRow && sheet && imageCol > 0) {
    sheet.getRange(targetRow._rowNumber, imageCol).setValue(imageUrl);
    getExecutionContext_().sheetWrites++;
    var imgVerify = flushAndVerifyRowById_(SHEETS.PRODUCTS, 'Product_ID', productId, {
      Image_URL: imageUrl
    });
    if (!imgVerify.ok) {
      return attachTimingMeta_({
        ok: false,
        success: false,
        verified: false,
        errorCode: imgVerify.errorCode,
        error: imgVerify.error
      }, mon);
    }
    sheetUpdated = true;
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: !targetRow || sheetUpdated,
    imageUrl: imageUrl,
    fileId: fileId,
    folderId: folder.getId(),
    folderName: 'KMS_PRODUCT_IMAGES',
    fileName: fileName,
    productId: productId,
    sheetUpdated: sheetUpdated,
    savedAt: new Date().toISOString()
  }, mon);
}

function extractDriveFileIdFromUrl_(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (!u) return '';
  var fileMatch = u.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
  if (fileMatch && fileMatch[1]) return fileMatch[1];
  var dMatch = u.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (dMatch && dMatch[1]) return dMatch[1];
  var idMatch = u.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  return idMatch && idMatch[1] ? idMatch[1] : '';
}

function handleProductImage(req) {
  var mon = createExecMonitor_('handleProductImage');
  var fileId = String((req && (req.id || req.fileId)) || '').trim();
  if (!fileId || !/^[a-zA-Z0-9_-]{10,120}$/.test(fileId)) {
    return attachTimingMeta_({ ok: false, error: 'Invalid Drive fileId.' }, mon);
  }

  // Only allow serving Drive files referenced by an active product in PRODUCTS
  var rows = readSheetObjects(SHEETS.PRODUCTS);
  var allowed = false;
  for (var i = 0; i < rows.length; i++) {
    var row = rows[i];
    if (String(row.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
    var rowImg = pickProductField_(row, ['Image_URL', 'imageUrl', 'image_url']);
    if (extractDriveFileIdFromUrl_(rowImg) === fileId) {
      allowed = true;
      break;
    }
  }
  if (!allowed) {
    return attachTimingMeta_({ ok: false, error: 'Image is not linked to an active product.' }, mon);
  }

  var file = DriveApp.getFileById(fileId);
  try {
    if (file.getSharingAccess() !== DriveApp.Access.ANYONE_WITH_LINK) {
      file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
    }
  } catch (_) {
    // Non-fatal if Workspace policy disallows link sharing; proxy still reads bytes as owner
  }

  var blob = file.getBlob();
  var bytes = blob.getBytes();
  if (!bytes || bytes.length === 0) {
    return attachTimingMeta_({ ok: false, error: 'Product image file is empty.' }, mon);
  }
  if (bytes.length > 5 * 1024 * 1024) {
    return attachTimingMeta_({ ok: false, error: 'Product image exceeds 5 MB limit.' }, mon);
  }

  var mimeType = String(blob.getContentType() || 'image/jpeg').toLowerCase();
  if (mimeType.indexOf('image/') !== 0) {
    mimeType = 'image/jpeg';
  }

  return attachTimingMeta_({
    ok: true,
    fileId: fileId,
    mimeType: mimeType,
    base64: Utilities.base64Encode(bytes)
  }, mon);
}

/* -------------------- BATCH PAYLOAD VALIDATION & HANDLERS -------------------- */

function describeBatchValueType_(val) {
  if (val === null) return 'null';
  if (Array.isArray(val)) return 'array';
  return typeof val;
}

function isBatchPlainObject_(val) {
  return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
}

function normalizeAppsScriptBatchPayload_(body, primaryKey, byPid) {
  if (!isBatchPlainObject_(body)) {
    return {
      ok: false,
      errorCode: 'INVALID_REQUEST_BODY',
      error: 'Invalid request body: expected a JSON object, received ' + describeBatchValueType_(body) + '.'
    };
  }

  var altArrayKey = primaryKey === 'items' ? 'products' : 'items';
  var keysToCheck = [primaryKey, altArrayKey];

  for (var k = 0; k < keysToCheck.length; k++) {
    var key = keysToCheck[k];
    if (body[key] !== undefined) {
      if (!Array.isArray(body[key])) {
        return {
          ok: false,
          errorCode: 'INVALID_' + key.toUpperCase() + '_TYPE',
          error: 'Invalid "' + key + '" payload: expected an array of objects, received ' + describeBatchValueType_(body[key]) + '.'
        };
      }
      if (body[key].length === 0) {
        return {
          ok: false,
          errorCode: 'EMPTY_' + key.toUpperCase() + '_ARRAY',
          error: '"' + key + '" array cannot be empty.'
        };
      }
      var validatedList = [];
      for (var i = 0; i < body[key].length; i++) {
        if (!isBatchPlainObject_(body[key][i])) {
          return {
            ok: false,
            errorCode: 'INVALID_BATCH_ELEMENT',
            error: 'Invalid entry at ' + key + '[' + i + ']: expected an object, received ' + describeBatchValueType_(body[key][i]) + '.'
          };
        }
        validatedList.push(body[key][i]);
      }
      return { ok: true, items: validatedList, source: key };
    }
  }

  if (body.product !== undefined) {
    if (!isBatchPlainObject_(body.product)) {
      return {
        ok: false,
        errorCode: 'INVALID_SINGLE_PRODUCT',
        error: 'Invalid "product" payload: expected a single product object, received ' + describeBatchValueType_(body.product) + '.'
      };
    }
    if (Object.keys(body.product).length === 0) {
      return {
        ok: false,
        errorCode: 'EMPTY_SINGLE_PRODUCT',
        error: 'Single "product" object cannot be empty.'
      };
    }
    return { ok: true, items: [body.product], source: 'product' };
  }

  if (body.productIds !== undefined) {
    if (!Array.isArray(body.productIds)) {
      return {
        ok: false,
        errorCode: 'INVALID_PRODUCT_IDS_TYPE',
        error: 'Invalid "productIds" payload: expected an array of Product_ID strings, received ' + describeBatchValueType_(body.productIds) + '.'
      };
    }
    if (body.productIds.length === 0) {
      return {
        ok: false,
        errorCode: 'EMPTY_PRODUCT_IDS_ARRAY',
        error: '"productIds" array cannot be empty.'
      };
    }
    if (!isBatchPlainObject_(byPid)) {
      return {
        ok: false,
        errorCode: 'PRODUCT_IDS_UNSUPPORTED',
        error: '"productIds" lookup is not supported for this operation; provide "' + primaryKey + '" objects.'
      };
    }
    var seen = {};
    var resolved = [];
    var unknownIds = [];
    for (var pIdx = 0; pIdx < body.productIds.length; pIdx++) {
      var rawId = body.productIds[pIdx];
      if (typeof rawId !== 'string') {
        return {
          ok: false,
          errorCode: 'INVALID_PRODUCT_ID_ELEMENT',
          error: 'Invalid entry at productIds[' + pIdx + ']: expected a Product_ID string, received ' + describeBatchValueType_(rawId) + '.'
        };
      }
      var cleanId = rawId.trim();
      if (!cleanId) {
        return {
          ok: false,
          errorCode: 'EMPTY_PRODUCT_ID_ELEMENT',
          error: 'Invalid entry at productIds[' + pIdx + ']: Product_ID cannot be empty.'
        };
      }
      if (seen[cleanId]) continue;
      seen[cleanId] = true;
      if (!byPid[cleanId]) {
        unknownIds.push(cleanId);
        continue;
      }
      resolved.push(byPid[cleanId]);
    }
    if (unknownIds.length > 0) {
      return {
        ok: false,
        errorCode: 'UNKNOWN_PRODUCT_IDS',
        error: 'Unknown Product_ID(s) in "productIds": ' + unknownIds.slice(0, 10).join(', ') + (unknownIds.length > 10 ? ' (+' + (unknownIds.length - 10) + ' more)' : '') + '.'
      };
    }
    return { ok: true, items: resolved, source: 'productIds' };
  }

  return {
    ok: false,
    errorCode: 'MISSING_PRODUCTS_PAYLOAD',
    error: 'Products array is required. Provide "' + primaryKey + '", "' + altArrayKey + '", "product", or "productIds".'
  };
}

function handleSyncProductsBatch(token, body) {
  var mon = createExecMonitor_('handleSyncProductsBatch');
  verifyToken(token, ['OWNER']);
  var preserveExistingFields = !body || body.preserveExistingFields !== false;

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var existingRows = bundle.objects;
  var imgCol = findHeaderColNumber_(headers, 'Image_URL');
  mon.assertBudget('reading PRODUCTS sheet');

  var readField = function (obj, keys) {
    for (var k = 0; k < keys.length; k++) {
      var val = obj[keys[k]];
      if (val !== undefined && val !== null) {
        var str = String(val).trim();
        if (str !== '') return str;
      }
    }
    return '';
  };

  var byPid = {};
  var skuCounts = {};
  var bySku = {};
  for (var i = 0; i < existingRows.length; i++) {
    var pidVal = String(existingRows[i].Product_ID !== undefined && existingRows[i].Product_ID !== null ? existingRows[i].Product_ID : '').trim();
    var skuVal = String(existingRows[i].SKU !== undefined && existingRows[i].SKU !== null ? existingRows[i].SKU : '').trim().toUpperCase();
    if (pidVal) byPid[pidVal] = existingRows[i];
    if (skuVal) {
      skuCounts[skuVal] = (skuCounts[skuVal] || 0) + 1;
      if (!bySku[skuVal]) bySku[skuVal] = [];
      bySku[skuVal].push(existingRows[i]);
    }
  }

  var batch = normalizeAppsScriptBatchPayload_(body, 'products', byPid);
  if (!batch.ok) {
    return attachTimingMeta_({ ok: false, error: batch.error, errorCode: batch.errorCode }, mon);
  }
  var incoming = batch.items;

  var addedCount = 0;
  var updatedCount = 0;
  var unchangedCount = 0;
  var skippedCount = 0;
  var failedCount = 0;
  var errors = [];

  var dirtyFullRowNumbers = [];
  var dirtyImgRowNumbers = [];
  var newProductObjects = [];

  for (var j = 0; j < incoming.length; j++) {
    if (j > 0 && j % 100 === 0) {
      mon.assertBudget('preparing sync batch (' + j + '/' + incoming.length + ')');
    }
    var p = incoming[j] || {};
    var pid = readField(p, ['Product_ID', 'product_id', 'productId']);
    var sku = readField(p, ['SKU', 'sku', 'Sku']);
    var name = readField(p, ['Product_Name', 'product_name', 'productName', 'Name', 'name']);

    if (!pid && !sku && !name) {
      skippedCount++;
      continue;
    }

    if (!pid || !sku) {
      failedCount++;
      var missingPart = !pid && !sku ? 'Product_ID and SKU' : (!pid ? 'Product_ID' : 'SKU');
      errors.push('Row ' + (j + 1) + ' (' + (name || sku || pid || 'Unnamed Product') + '): Missing ' + missingPart + '.');
      continue;
    }

    if (!name) {
      name = pid;
    }

    var existingRow = byPid[pid] || null;
    if (!existingRow) {
      var skuKey = sku.toUpperCase();
      if (skuCounts[skuKey] === 1) {
        var candidate = bySku[skuKey][0];
        var candidatePid = String(candidate.Product_ID || '').trim();
        if (!candidatePid) {
          existingRow = candidate;
        }
      }
    }

    var incomingImg = sanitizeImageUrl(readField(p, ['Image_URL', 'image_url', 'imageUrl']));

    if (existingRow) {
      var rowNum = existingRow._rowNumber;
      var existingImg = sanitizeImageUrl(existingRow.Image_URL);

      if (preserveExistingFields) {
        if (imgCol > 0 && incomingImg && incomingImg !== existingImg) {
          if (!grid[rowNum - 1]) grid[rowNum - 1] = [];
          grid[rowNum - 1][imgCol - 1] = incomingImg;
          existingRow.Image_URL = incomingImg;
          dirtyImgRowNumbers.push(rowNum);
          updatedCount++;
        } else {
          unchangedCount++;
        }
      } else {
        var curVals = (grid[rowNum - 1] || []).slice();
        var rawIncStock = pickProductField_(p, ['Current_Stock', 'currentStock', 'current_stock']);
        var parsedIncStock = parseSheetNumericValue_(rawIncStock);
        var rawIncMinStock = pickProductField_(p, ['Minimum_Stock', 'minimumStock', 'minimum_stock']);
        var parsedIncMinStock = parseSheetNumericValue_(rawIncMinStock);
        var existingMinVal = parseSheetNumericValue_(existingRow.Minimum_Stock);

        var rowObj = {
          Product_ID: existingRow.Product_ID || pid,
          Product_Name: name,
          SKU: sku,
          Category: String(pickProductField_(p, ['Category', 'category']) || existingRow.Category || 'General').trim(),
          MRP: resolveUpdatedPrice_(p, ['MRP', 'mrp'], existingRow.MRP),
          Retail_Price: resolveUpdatedPrice_(p, ['Retail_Price', 'retailPrice', 'retail_price'], existingRow.Retail_Price),
          Mechanic_Price: resolveUpdatedPrice_(p, ['Mechanic_Price', 'mechanicPrice', 'mechanic_price'], existingRow.Mechanic_Price),
          Purchase_Price: resolveUpdatedPrice_(p, ['Purchase_Price', 'purchasePrice', 'purchase_price'], existingRow.Purchase_Price),
          Current_Stock: Math.max(0, Math.floor(parsedIncStock !== null ? parsedIncStock : (parseSheetNumericValue_(existingRow.Current_Stock) || 0))),
          Minimum_Stock: Math.max(0, Math.floor(parsedIncMinStock !== null ? parsedIncMinStock : (existingMinVal !== null ? existingMinVal : 5))),
          Status: String(pickProductField_(p, ['Status', 'status']) || existingRow.Status || 'ACTIVE').toUpperCase(),
          Image_URL: incomingImg || existingImg
        };
        var rowVals = buildRowFromHeaders(headers, curVals, rowObj);
        grid[rowNum - 1] = rowVals;
        dirtyFullRowNumbers.push(rowNum);

        // Keep in-memory existingRow object up-to-date for verifiedProducts return
        existingRow.Product_Name = rowObj.Product_Name;
        existingRow.SKU = rowObj.SKU;
        existingRow.Category = rowObj.Category;
        existingRow.MRP = rowObj.MRP;
        existingRow.Retail_Price = rowObj.Retail_Price;
        existingRow.Mechanic_Price = rowObj.Mechanic_Price;
        existingRow.Purchase_Price = rowObj.Purchase_Price;
        existingRow.Current_Stock = rowObj.Current_Stock;
        existingRow.Minimum_Stock = rowObj.Minimum_Stock;
        existingRow.Status = rowObj.Status;
        existingRow.Image_URL = rowObj.Image_URL;
        updatedCount++;
      }
    } else {
      var newRowObj = {
        Product_ID: pid,
        Product_Name: name,
        SKU: sku,
        Category: String(p.Category || p.category || 'General').trim(),
        MRP: Math.max(0, parseSheetNumericValue_(p.MRP !== undefined ? p.MRP : p.mrp) || 0),
        Retail_Price: Math.max(0, parseSheetNumericValue_(p.Retail_Price !== undefined ? p.Retail_Price : p.retailPrice) || 0),
        Mechanic_Price: Math.max(0, parseSheetNumericValue_(p.Mechanic_Price !== undefined ? p.Mechanic_Price : p.mechanicPrice) || 0),
        Purchase_Price: Math.max(0, parseSheetNumericValue_(p.Purchase_Price !== undefined ? p.Purchase_Price : p.purchasePrice) || 0),
        Current_Stock: Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock !== undefined ? p.Current_Stock : p.currentStock) || 0)),
        Minimum_Stock: Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock !== undefined ? p.Minimum_Stock : p.minimumStock) !== null ? parseSheetNumericValue_(p.Minimum_Stock !== undefined ? p.Minimum_Stock : p.minimumStock) : 5)),
        Status: String(p.Status || p.status || 'ACTIVE').toUpperCase(),
        Image_URL: incomingImg
      };
      byPid[pid] = newRowObj;
      newProductObjects.push(newRowObj);
      addedCount++;
    }
  }

  mon.assertBudget('writing batch changes');

  var didMutate = false;
  if (dirtyImgRowNumbers.length > 0 && imgCol > 0) {
    writeSingleColumnSpanFromGrid_(sheet, imgCol, grid, dirtyImgRowNumbers);
    didMutate = true;
  }
  if (dirtyFullRowNumbers.length > 0) {
    writeContiguousRowBlocks_(sheet, headers.length, dirtyFullRowNumbers, grid);
    didMutate = true;
  }
  if (newProductObjects.length > 0) {
    var appendStartRow = appendRowsBulk_(SHEETS.PRODUCTS, newProductObjects);
    for (var nIdx = 0; nIdx < newProductObjects.length; nIdx++) {
      newProductObjects[nIdx]._rowNumber = newProductObjects.length === 1
        ? appendStartRow
        : (appendStartRow + nIdx);
      existingRows.push(newProductObjects[nIdx]);
    }
    didMutate = true;
  }

  if (didMutate) {
    SpreadsheetApp.flush();
    invalidateSheetCache_(SHEETS.PRODUCTS);
  }

  var returnProducts = (body && body.omitProducts === true) ? [] : existingRows;

  return attachTimingMeta_({
    ok: true,
    added: addedCount,
    inserted: addedCount,
    updated: updatedCount,
    unchanged: unchangedCount,
    skipped: skippedCount,
    failed: failedCount,
    errors: errors,
    totalVerified: existingRows.length,
    products: returnProducts
  }, mon);
}

function handleUpdateProductsCategoryBatch(token, body) {
  var mon = createExecMonitor_('handleUpdateProductsCategoryBatch');
  verifyToken(token, ['OWNER']);
  if (!isBatchPlainObject_(body)) {
    return attachTimingMeta_({
      ok: false,
      errorCode: 'INVALID_REQUEST_BODY',
      error: 'Invalid request body: expected a JSON object, received ' + describeBatchValueType_(body) + '.'
    }, mon);
  }
  var targetCategory = String(body.targetCategory || body.category || '').trim();
  if (!targetCategory) {
    return attachTimingMeta_({ ok: false, errorCode: 'MISSING_TARGET_CATEGORY', error: 'Target category is required.' }, mon);
  }

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var existingRows = bundle.objects;

  var catCol = findHeaderColNumber_(headers, 'Category');
  if (catCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Category column missing in PRODUCTS sheet.' }, mon);
  }

  var byPid = {};
  var skuCounts = {};
  var bySku = {};
  for (var i = 0; i < existingRows.length; i++) {
    var rowPid = String(existingRows[i].Product_ID || '').trim();
    var rowSku = String(existingRows[i].SKU || '').trim().toUpperCase();
    if (rowPid) byPid[rowPid] = existingRows[i];
    if (rowSku) {
      skuCounts[rowSku] = (skuCounts[rowSku] || 0) + 1;
      if (!bySku[rowSku]) bySku[rowSku] = [];
      bySku[rowSku].push(existingRows[i]);
    }
  }

  var batch = normalizeAppsScriptBatchPayload_(body, 'items', byPid);
  if (!batch.ok) {
    return attachTimingMeta_({ ok: false, error: batch.error, errorCode: batch.errorCode }, mon);
  }
  var items = batch.items;

  var pendingWrites = [];
  var dirtyCatRows = [];
  var results = [];
  for (var j = 0; j < items.length; j++) {
    var reqItem = items[j] || {};
    var pid = String(reqItem.productId || reqItem.Product_ID || '').trim();
    var sku = String(reqItem.sku || reqItem.SKU || '').trim().toUpperCase();
    var matchedRow = null;
    if (pid && byPid[pid]) {
      matchedRow = byPid[pid];
    } else if (!pid && sku && skuCounts[sku] === 1) {
      matchedRow = bySku[sku][0];
    } else if (pid && !byPid[pid]) {
      results.push({
        productId: pid,
        sku: sku,
        ok: false,
        error: 'Product_ID not found in Google Sheet.'
      });
      continue;
    }

    if (!matchedRow) {
      results.push({
        productId: pid,
        sku: sku,
        ok: false,
        error: skuCounts[sku] > 1 ? 'Duplicate SKU matches multiple products (use Product_ID).' : 'Product not found in Google Sheet.'
      });
      continue;
    }

    var rowNum = matchedRow._rowNumber;
    if (!grid[rowNum - 1]) grid[rowNum - 1] = [];
    grid[rowNum - 1][catCol - 1] = targetCategory;
    dirtyCatRows.push(rowNum);

    pendingWrites.push({
      rowNumber: rowNum,
      productId: String(matchedRow.Product_ID || pid),
      sku: String(matchedRow.SKU || sku)
    });
  }

  if (pendingWrites.length > 0) {
    mon.assertBudget('writing category batch');
    var span = writeSingleColumnSpanFromGrid_(sheet, catCol, grid, dirtyCatRows);
    SpreadsheetApp.flush();
    invalidateSheetCache_(SHEETS.PRODUCTS);

    var spanVals = span ? sheet.getRange(span.minRow, catCol, span.spanLen, 1).getValues() : [];
    var updatedCount = 0;
    for (var w = 0; w < pendingWrites.length; w++) {
      var item = pendingWrites[w];
      var idxInSpan = item.rowNumber - span.minRow;
      var verifiedCat = idxInSpan >= 0 && idxInSpan < spanVals.length ? String(spanVals[idxInSpan][0] || '').trim() : '';
      if (verifiedCat === targetCategory) {
        updatedCount++;
        results.push({
          productId: item.productId,
          sku: item.sku,
          ok: true,
          category: verifiedCat
        });
      } else {
        results.push({
          productId: item.productId,
          sku: item.sku,
          ok: false,
          category: verifiedCat,
          error: 'Category verification read-back mismatch.'
        });
      }
    }
    return attachTimingMeta_({
      ok: true,
      targetCategory: targetCategory,
      updated: updatedCount,
      results: results
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    targetCategory: targetCategory,
    updated: 0,
    results: results
  }, mon);
}

function handleUpdateMechanicPricesBatch(token, body) {
  var mon = createExecMonitor_('handleUpdateMechanicPricesBatch');
  var user = verifyToken(token, ['OWNER']);
  var batch = normalizeAppsScriptBatchPayload_(body, 'items', null);
  if (!batch.ok) {
    return attachTimingMeta_({ ok: false, error: batch.error, errorCode: batch.errorCode }, mon);
  }
  var items = batch.items;

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var existingRows = bundle.objects;

  var mechCol = findHeaderColNumber_(headers, 'Mechanic_Price');
  if (mechCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Mechanic_Price column missing in PRODUCTS sheet.' }, mon);
  }

  var byPid = {};
  var skuCounts = {};
  var bySku = {};
  for (var i = 0; i < existingRows.length; i++) {
    var rowPid = String(existingRows[i].Product_ID || '').trim();
    var rowSku = String(existingRows[i].SKU || '').trim().toUpperCase();
    if (rowPid) byPid[rowPid] = existingRows[i];
    if (rowSku) {
      skuCounts[rowSku] = (skuCounts[rowSku] || 0) + 1;
      if (!bySku[rowSku]) bySku[rowSku] = [];
      bySku[rowSku].push(existingRows[i]);
    }
  }

  var backups = [];
  var pendingWrites = [];
  var dirtyMechRowNumbers = [];
  var results = [];
  var seenRowNumbers = {};

  for (var j = 0; j < items.length; j++) {
    var reqItem = items[j] || {};
    var pid = String(reqItem.productId || reqItem.Product_ID || '').trim();
    var sku = String(reqItem.sku || reqItem.SKU || '').trim().toUpperCase();
    var rawPrice = reqItem.mechanicPrice !== undefined ? reqItem.mechanicPrice : reqItem.Mechanic_Price;
    var newMechPrice = rawPrice === '' || rawPrice === null || rawPrice === undefined ? NaN : Number(rawPrice);

    if (!isFinite(newMechPrice) || newMechPrice < 0) {
      results.push({
        productId: pid,
        sku: sku,
        ok: false,
        error: 'Invalid or missing mechanic price.'
      });
      continue;
    }

    var matchedRow = null;
    if (pid) {
      if (byPid[pid]) {
        matchedRow = byPid[pid];
      } else {
        results.push({
          productId: pid,
          sku: sku,
          ok: false,
          error: 'Product_ID not found in Google Sheet.'
        });
        continue;
      }
    } else if (sku) {
      if (skuCounts[sku] === 1) {
        matchedRow = bySku[sku][0];
      } else if (skuCounts[sku] > 1) {
        results.push({
          productId: pid,
          sku: sku,
          ok: false,
          error: 'Duplicate SKU matches multiple products (Product_ID required).'
        });
        continue;
      }
    }

    if (!matchedRow) {
      results.push({
        productId: pid,
        sku: sku,
        ok: false,
        error: 'Product not found in Google Sheet.'
      });
      continue;
    }

    var rowNum = matchedRow._rowNumber;
    if (seenRowNumbers[rowNum]) {
      results.push({
        productId: String(matchedRow.Product_ID || pid),
        sku: String(matchedRow.SKU || sku),
        ok: false,
        error: 'Duplicate product row in update batch.'
      });
      continue;
    }
    seenRowNumbers[rowNum] = true;

    var prevVal = matchedRow.Mechanic_Price;
    var prevNum = prevVal === '' || prevVal === null || prevVal === undefined ? null : Number(prevVal);

    backups.push({
      rowNumber: rowNum,
      productId: String(matchedRow.Product_ID || pid),
      productName: String(matchedRow.Product_Name || ''),
      sku: String(matchedRow.SKU || sku),
      previousMechanicPrice: isFinite(prevNum) ? prevNum : null,
      newMechanicPrice: newMechPrice
    });

    if (!grid[rowNum - 1]) grid[rowNum - 1] = [];
    grid[rowNum - 1][mechCol - 1] = newMechPrice;
    dirtyMechRowNumbers.push(rowNum);

    pendingWrites.push({
      rowNumber: rowNum,
      productId: String(matchedRow.Product_ID || pid),
      productName: String(matchedRow.Product_Name || ''),
      sku: String(matchedRow.SKU || sku),
      previousMechanicPrice: isFinite(prevNum) ? prevNum : null,
      newMechanicPrice: newMechPrice
    });
  }

  mon.assertBudget('writing mechanic prices');

  // Batch-update ONLY Mechanic_Price column span in ONE setValues() call without touching other columns
  var updatedCount = 0;
  var failedCount = results.filter(function (r) { return !r.ok; }).length;

  if (pendingWrites.length > 0) {
    var span = writeSingleColumnSpanFromGrid_(sheet, mechCol, grid, dirtyMechRowNumbers);
    SpreadsheetApp.flush();
    invalidateSheetCache_(SHEETS.PRODUCTS);

    var mechValues = span ? sheet.getRange(span.minRow, mechCol, span.spanLen, 1).getValues() : [];

    for (var v = 0; v < pendingWrites.length; v++) {
      var item = pendingWrites[v];
      var colIdx = item.rowNumber - span.minRow;
      var rawRead = colIdx >= 0 && colIdx < mechValues.length ? mechValues[colIdx][0] : '';
      var verifiedVal = rawRead === '' || rawRead === null || rawRead === undefined ? NaN : Number(rawRead);

      if (isFinite(verifiedVal) && Math.abs(verifiedVal - item.newMechanicPrice) < 0.001) {
        updatedCount++;
        results.push({
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          previousMechanicPrice: item.previousMechanicPrice,
          mechanicPrice: verifiedVal,
          ok: true
        });
      } else {
        failedCount++;
        results.push({
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          previousMechanicPrice: item.previousMechanicPrice,
          mechanicPrice: item.newMechanicPrice,
          ok: false,
          error: 'Verification read-back mismatch after updating Mechanic_Price cell.'
        });
      }
    }
  }

  // Optional Drive backup only when requested and plenty of time budget remains (non-blocking)
  var backupFileUrl = '';
  if (backups.length > 0 && body.createDriveBackup !== false && mon.remainingMs() > 15000 && typeof DriveApp !== 'undefined') {
    try {
      var backupFolders = DriveApp.getFoldersByName('KMS_BACKUPS');
      var backupFolder = backupFolders.hasNext() ? backupFolders.next() : DriveApp.createFolder('KMS_BACKUPS');
      var stamp = new Date().toISOString().replace(/[:.]/g, '-');
      var backupPayload = JSON.stringify({
        createdAt: new Date().toISOString(),
        performedBy: user.username,
        sheet: SHEETS.PRODUCTS,
        column: 'Mechanic_Price',
        count: backups.length,
        rows: backups
      }, null, 2);
      var backupFile = backupFolder.createFile('mechanic-price-backup-' + stamp + '.json', backupPayload, MimeType.PLAIN_TEXT);
      backupFileUrl = backupFile.getUrl();
    } catch (_) {
      // Drive backup is best-effort; full backup array is still returned to backend
    }
  }

  return attachTimingMeta_({
    ok: true,
    updated: updatedCount,
    failed: failedCount,
    backupFileUrl: backupFileUrl,
    backups: backups,
    results: results
  }, mon);
}

/**
 * Directly updates ONLY Retail_Price and Mechanic_Price in the PRODUCTS tab.
 * Matching is strictly by Product_ID (never by row number, Product_Name, or SKU fallback).
 * Strictly preserves Product_ID, SKU, Product_Name, Category, MRP, Purchase_Price,
 * Current_Stock, Minimum_Stock, Status, Image_URL, and any other columns.
 */
function handleUpdatePricesBatch(token, body) {
  var mon = createExecMonitor_('handleUpdatePricesBatch');
  var user = verifyToken(token, ['OWNER']);
  var batch = normalizeAppsScriptBatchPayload_(body, 'items', null);
  if (!batch.ok) {
    return attachTimingMeta_({ ok: false, error: batch.error, errorCode: batch.errorCode }, mon);
  }
  var items = batch.items;

  var bundle = readSheetDataBundle_(SHEETS.PRODUCTS, { bypassCache: true });
  var sheet = bundle.sheet;
  var headers = bundle.headers;
  var grid = bundle.grid;
  var existingRows = bundle.objects;

  var retailCol = findHeaderColNumber_(headers, 'Retail_Price');
  var mechCol = findHeaderColNumber_(headers, 'Mechanic_Price');
  if (retailCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Retail_Price column missing in PRODUCTS sheet.' }, mon);
  }
  if (mechCol <= 0) {
    return attachTimingMeta_({ ok: false, error: 'Mechanic_Price column missing in PRODUCTS sheet.' }, mon);
  }

  var byPid = {};
  var duplicatePids = {};
  for (var i = 0; i < existingRows.length; i++) {
    var rowPid = String(existingRows[i].Product_ID || '').trim();
    if (!rowPid) continue;
    if (byPid[rowPid]) {
      duplicatePids[rowPid] = true;
    } else {
      byPid[rowPid] = existingRows[i];
    }
  }

  var backups = [];
  var pendingWrites = [];
  var dirtyRetailRows = [];
  var dirtyMechRows = [];
  var results = [];
  var seenPids = {};

  for (var j = 0; j < items.length; j++) {
    var reqItem = items[j] || {};
    var pid = String(reqItem.productId || reqItem.Product_ID || '').trim();
    var reqSku = String(reqItem.sku || reqItem.SKU || '').trim();

    if (!pid) {
      results.push({
        productId: '',
        sku: reqSku,
        ok: false,
        error: 'Product_ID is required for price updates (SKU/name matching disabled for safety).'
      });
      continue;
    }

    if (duplicatePids[pid]) {
      results.push({
        productId: pid,
        sku: reqSku,
        ok: false,
        error: 'Duplicate Product_ID exists in PRODUCTS sheet; update blocked.'
      });
      continue;
    }

    var matchedRow = byPid[pid];
    if (!matchedRow) {
      results.push({
        productId: pid,
        sku: reqSku,
        ok: false,
        error: 'Product_ID not found in Google Sheet PRODUCTS tab.'
      });
      continue;
    }

    if (seenPids[pid]) {
      results.push({
        productId: pid,
        sku: String(matchedRow.SKU || reqSku),
        ok: false,
        error: 'Duplicate Product_ID in update batch.'
      });
      continue;
    }
    seenPids[pid] = true;

    var hasRetail = reqItem.retailPrice !== undefined || reqItem.Retail_Price !== undefined;
    var hasMech = reqItem.mechanicPrice !== undefined || reqItem.Mechanic_Price !== undefined;
    var rawRetail = reqItem.retailPrice !== undefined ? reqItem.retailPrice : reqItem.Retail_Price;
    var rawMech = reqItem.mechanicPrice !== undefined ? reqItem.mechanicPrice : reqItem.Mechanic_Price;

    var newRetail = hasRetail ? (rawRetail === '' || rawRetail === null ? NaN : Number(rawRetail)) : NaN;
    var newMech = hasMech ? (rawMech === '' || rawMech === null ? NaN : Number(rawMech)) : NaN;

    if (!hasRetail || !hasMech) {
      results.push({
        productId: pid,
        sku: String(matchedRow.SKU || reqSku),
        ok: false,
        error: 'Both retailPrice and mechanicPrice are required.'
      });
      continue;
    }
    if (!isFinite(newRetail) || newRetail < 0 || !isFinite(newMech) || newMech < 0) {
      results.push({
        productId: pid,
        sku: String(matchedRow.SKU || reqSku),
        ok: false,
        error: 'Invalid Retail_Price or Mechanic_Price value.'
      });
      continue;
    }

    var roundedRetail = Math.round(newRetail * 100) / 100;
    var roundedMech = Math.round(newMech * 100) / 100;
    var existingMrp = parseSheetNumericValue_(matchedRow.MRP);
    if (body.enforceMrp !== false && existingMrp !== null && existingMrp > 0) {
      if (roundedRetail > existingMrp + 0.0001 || roundedMech > existingMrp + 0.0001) {
        results.push({
          productId: pid,
          sku: String(matchedRow.SKU || reqSku),
          ok: false,
          error: 'MRP protection blocked update: selling price exceeds sheet MRP (₹' + existingMrp + ').'
        });
        continue;
      }
    }

    var rowNum = matchedRow._rowNumber;
    var prevRetail = parseSheetNumericValue_(matchedRow.Retail_Price);
    var prevMech = parseSheetNumericValue_(matchedRow.Mechanic_Price);

    backups.push({
      rowNumber: rowNum,
      productId: pid,
      productName: String(matchedRow.Product_Name || ''),
      sku: String(matchedRow.SKU || reqSku),
      previousRetailPrice: prevRetail !== null ? prevRetail : 0,
      newRetailPrice: roundedRetail,
      previousMechanicPrice: prevMech !== null ? prevMech : 0,
      newMechanicPrice: roundedMech
    });

    if (!grid[rowNum - 1]) grid[rowNum - 1] = [];
    grid[rowNum - 1][retailCol - 1] = roundedRetail;
    grid[rowNum - 1][mechCol - 1] = roundedMech;
    dirtyRetailRows.push(rowNum);
    dirtyMechRows.push(rowNum);

    pendingWrites.push({
      rowNumber: rowNum,
      productId: pid,
      productName: String(matchedRow.Product_Name || ''),
      sku: String(matchedRow.SKU || reqSku),
      previousRetailPrice: prevRetail !== null ? prevRetail : 0,
      newRetailPrice: roundedRetail,
      previousMechanicPrice: prevMech !== null ? prevMech : 0,
      newMechanicPrice: roundedMech
    });
  }

  mon.assertBudget('writing retail and mechanic prices');

  var updatedCount = 0;
  var failedCount = results.filter(function (r) { return !r.ok; }).length;

  if (pendingWrites.length > 0) {
    // Write ONLY Retail_Price and Mechanic_Price columns; no other column is touched
    var retailSpan = writeSingleColumnSpanFromGrid_(sheet, retailCol, grid, dirtyRetailRows);
    var mechSpan = writeSingleColumnSpanFromGrid_(sheet, mechCol, grid, dirtyMechRows);
    SpreadsheetApp.flush();
    invalidateSheetCache_(SHEETS.PRODUCTS);

    var retailValues = retailSpan ? sheet.getRange(retailSpan.minRow, retailCol, retailSpan.spanLen, 1).getValues() : [];
    var mechValues = mechSpan ? sheet.getRange(mechSpan.minRow, mechCol, mechSpan.spanLen, 1).getValues() : [];

    for (var v = 0; v < pendingWrites.length; v++) {
      var item = pendingWrites[v];
      var rIdx = item.rowNumber - retailSpan.minRow;
      var mIdx = item.rowNumber - mechSpan.minRow;
      var rRead = rIdx >= 0 && rIdx < retailValues.length ? retailValues[rIdx][0] : '';
      var mRead = mIdx >= 0 && mIdx < mechValues.length ? mechValues[mIdx][0] : '';
      var verifiedRetail = rRead === '' || rRead === null || rRead === undefined ? NaN : Number(rRead);
      var verifiedMech = mRead === '' || mRead === null || mRead === undefined ? NaN : Number(mRead);

      var retailOk = isFinite(verifiedRetail) && Math.abs(verifiedRetail - item.newRetailPrice) < 0.01;
      var mechOk = isFinite(verifiedMech) && Math.abs(verifiedMech - item.newMechanicPrice) < 0.01;

      if (retailOk && mechOk) {
        updatedCount++;
        results.push({
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          previousRetailPrice: item.previousRetailPrice,
          retailPrice: verifiedRetail,
          previousMechanicPrice: item.previousMechanicPrice,
          mechanicPrice: verifiedMech,
          ok: true
        });
      } else {
        failedCount++;
        results.push({
          productId: item.productId,
          productName: item.productName,
          sku: item.sku,
          previousRetailPrice: item.previousRetailPrice,
          retailPrice: item.newRetailPrice,
          previousMechanicPrice: item.previousMechanicPrice,
          mechanicPrice: item.newMechanicPrice,
          ok: false,
          error: 'Read-back verification mismatch after updating Retail_Price / Mechanic_Price.'
        });
      }
    }
  }

  var backupFileUrl = '';
  if (backups.length > 0 && body.createDriveBackup !== false && mon.remainingMs() > 15000 && typeof DriveApp !== 'undefined') {
    try {
      var backupFolders = DriveApp.getFoldersByName('KMS_BACKUPS');
      var backupFolder = backupFolders.hasNext() ? backupFolders.next() : DriveApp.createFolder('KMS_BACKUPS');
      var stamp = new Date().toISOString().replace(/[:.]/g, '-');
      var backupPayload = JSON.stringify({
        createdAt: new Date().toISOString(),
        performedBy: user.username,
        sheet: SHEETS.PRODUCTS,
        columns: ['Retail_Price', 'Mechanic_Price'],
        count: backups.length,
        rows: backups
      }, null, 2);
      var backupFile = backupFolder.createFile('auto-price-backup-' + stamp + '.json', backupPayload, MimeType.PLAIN_TEXT);
      backupFileUrl = backupFile.getUrl();
    } catch (_) {}
  }

  return attachTimingMeta_({
    ok: true,
    updated: updatedCount,
    failed: failedCount,
    backupFileUrl: backupFileUrl,
    backups: backups,
    results: results
  }, mon);
}

function normalizePhoneDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function phonesMatch(a, b) {
  var da = normalizePhoneDigits(a);
  var db = normalizePhoneDigits(b);
  if (da.length < 7 || db.length < 7) return false;
  return da.slice(-10) === db.slice(-10);
}

function handleCustomerLedger(body) {
  var mon = createExecMonitor_('handleCustomerLedger');
  var buyerUserId = String(body.buyerUserId || '').trim();
  var customerCode = String(body.customerCode || '').trim().toUpperCase();
  var customerName = String(body.customerName || '').trim().toLowerCase();
  var contactPhone = String(body.contactPhone || '').trim();
  var phoneDigits = normalizePhoneDigits(contactPhone);

  if (!buyerUserId && (phoneDigits.length < 7 || (!customerCode && customerName.length < 2))) {
    return attachTimingMeta_({
      ok: false,
      error: 'Customer verification requires Customer ID or matching Name and Mobile Number.'
    }, mon);
  }

  var users = readSheetObjects(SHEETS.USERS);
  var matchedUserIds = {};
  if (buyerUserId) {
    matchedUserIds[buyerUserId] = true;
  }
  for (var uIdx = 0; uIdx < users.length; uIdx++) {
    var u = users[uIdx];
    if (String(u.Role || '').toUpperCase() !== 'CUSTOMER') continue;
    var uCode = String(u.Customer_Code || u.Username || '').trim().toUpperCase();
    var uName = String(u.Full_Name || '').trim().toLowerCase();
    var uPhone = String(u.Phone || '').trim();
    if (customerCode && uCode === customerCode && (!phoneDigits || phonesMatch(uPhone, phoneDigits))) {
      matchedUserIds[String(u.User_ID)] = true;
    } else if (phoneDigits.length >= 7 && phonesMatch(uPhone, phoneDigits) && customerName && uName.indexOf(customerName) !== -1) {
      matchedUserIds[String(u.User_ID)] = true;
    }
  }

  var sales = readSheetObjects(SHEETS.SALES);
  var saleItems = readSheetObjects(SHEETS.SALE_ITEMS);
  var itemsBySaleId = {};
  for (var i = 0; i < saleItems.length; i++) {
    var it = saleItems[i];
    var sid = String(it.Sale_ID || '');
    if (!sid) continue;
    if (!itemsBySaleId[sid]) itemsBySaleId[sid] = [];
    itemsBySaleId[sid].push({
      productId: String(it.Product_ID || ''),
      productName: String(it.Product_Name || ''),
      sku: String(it.SKU || ''),
      quantity: Number(it.Quantity || 0),
      unitPrice: Number(it.Unit_Price || 0),
      lineTotal: Number(it.Line_Total || 0)
    });
  }

  var transactions = [];
  for (var sIdx = 0; sIdx < sales.length; sIdx++) {
    var s = sales[sIdx];
    if (String(s.Buyer_Type || 'CUSTOMER').toUpperCase() !== 'CUSTOMER') continue;

    var sUserId = String(s.Buyer_User_ID || '').trim();
    var sBuyerName = String(s.Buyer_Name || '').trim();
    var sBuyerLower = sBuyerName.toLowerCase();

    var isMatch = false;
    if (sUserId && matchedUserIds[sUserId]) {
      isMatch = true;
    } else if (customerCode && sBuyerName.toUpperCase().indexOf(customerCode) !== -1) {
      isMatch = true;
    } else if (phoneDigits.length >= 7 && phonesMatch(sBuyerName, phoneDigits) && (!customerName || sBuyerLower.indexOf(customerName) !== -1)) {
      isMatch = true;
    }

    if (!isMatch) continue;

    var saleId = String(s.Sale_ID || '');
    var totalAmt = Number(s.Total_Amount || 0);
    transactions.push({
      saleId: saleId,
      invoiceNo: String(s.Invoice_No || saleId),
      date: String(s.Date || ''),
      buyerName: sBuyerName,
      paymentMode: String(s.Payment_Mode || 'CASH'),
      subtotal: Number(s.Subtotal || totalAmt),
      totalAmount: totalAmt,
      pointsEarned: Number(s.Points_Earned || 0),
      source: 'GOOGLE_SHEET',
      items: itemsBySaleId[saleId] || []
    });
  }

  transactions.sort(function (a, b) {
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  return attachTimingMeta_({ ok: true, transactions: transactions }, mon);
}

function handleMechanicLedger(body) {
  var mon = createExecMonitor_('handleMechanicLedger');
  var buyerUserId = String(body.buyerUserId || '').trim();
  var mechanicUsername = String(body.mechanicUsername || '').trim().toLowerCase();
  var mechanicName = String(body.mechanicName || '').trim().toLowerCase();
  var mechanicPhone = String(body.mechanicPhone || '').trim();
  var phoneDigits = normalizePhoneDigits(mechanicPhone);

  if (!buyerUserId && !mechanicUsername && (phoneDigits.length < 7 || mechanicName.length < 2)) {
    return attachTimingMeta_({
      ok: false,
      error: 'Mechanic authentication or identification is required to view trade ledger.'
    }, mon);
  }

  var users = readSheetObjects(SHEETS.USERS);
  var matchedUserIds = {};
  if (buyerUserId) {
    matchedUserIds[buyerUserId] = true;
  }
  for (var uIdx = 0; uIdx < users.length; uIdx++) {
    var u = users[uIdx];
    if (String(u.Role || '').toUpperCase() !== 'MECHANIC') continue;
    var uId = String(u.User_ID || '').trim();
    var uUsername = String(u.Username || '').trim().toLowerCase();
    var uName = String(u.Full_Name || '').trim().toLowerCase();
    var uPhone = String(u.Phone || '').trim();
    if (buyerUserId && uId === buyerUserId) {
      matchedUserIds[uId] = true;
    } else if (mechanicUsername && uUsername === mechanicUsername) {
      matchedUserIds[uId] = true;
    } else if (phoneDigits.length >= 7 && phonesMatch(uPhone, phoneDigits) && (!mechanicName || uName.indexOf(mechanicName) !== -1)) {
      matchedUserIds[uId] = true;
    }
  }

  var sales = readSheetObjects(SHEETS.SALES);
  var saleItems = readSheetObjects(SHEETS.SALE_ITEMS);
  var itemsBySaleId = {};
  for (var i = 0; i < saleItems.length; i++) {
    var it = saleItems[i];
    var sid = String(it.Sale_ID || '');
    if (!sid) continue;
    if (!itemsBySaleId[sid]) itemsBySaleId[sid] = [];
    itemsBySaleId[sid].push({
      productId: String(it.Product_ID || ''),
      productName: String(it.Product_Name || ''),
      sku: String(it.SKU || ''),
      quantity: Number(it.Quantity || 0),
      unitPrice: Number(it.Unit_Price || 0),
      lineTotal: Number(it.Line_Total || 0)
    });
  }

  var transactions = [];
  for (var sIdx = 0; sIdx < sales.length; sIdx++) {
    var s = sales[sIdx];
    if (String(s.Buyer_Type || '').toUpperCase() !== 'MECHANIC') continue;

    var sUserId = String(s.Buyer_User_ID || '').trim();
    var sBuyerName = String(s.Buyer_Name || '').trim();
    var sBuyerLower = sBuyerName.toLowerCase();

    var isMatch = false;
    if (sUserId) {
      isMatch = Boolean(matchedUserIds[sUserId]);
    } else if (mechanicUsername && sBuyerLower === mechanicUsername) {
      isMatch = true;
    } else if (mechanicName.length >= 2 && sBuyerLower.indexOf(mechanicName) !== -1) {
      isMatch = true;
    } else if (phoneDigits.length >= 7 && phonesMatch(sBuyerName, phoneDigits)) {
      isMatch = true;
    }

    if (!isMatch) continue;

    var saleId = String(s.Sale_ID || '');
    var totalAmt = Number(s.Total_Amount || 0);
    transactions.push({
      saleId: saleId,
      invoiceNo: String(s.Invoice_No || saleId),
      date: String(s.Date || ''),
      buyerName: sBuyerName,
      paymentMode: String(s.Payment_Mode || 'CASH'),
      subtotal: Number(s.Subtotal || totalAmt),
      totalAmount: totalAmt,
      pointsEarned: Number(s.Points_Earned || 0),
      source: 'GOOGLE_SHEET',
      items: itemsBySaleId[saleId] || []
    });
  }

  transactions.sort(function (a, b) {
    return new Date(b.date).getTime() - new Date(a.date).getTime();
  });

  return attachTimingMeta_({ ok: true, transactions: transactions }, mon);
}

function handleSyncSalesBatch(token, body) {
  var mon = createExecMonitor_('handleSyncSalesBatch');
  verifyToken(token, ['OWNER']);
  var incomingSales = body.sales || [];
  var incomingItems = body.saleItems || [];

  var salesBundle = readSheetDataBundle_(SHEETS.SALES, { bypassCache: true });
  var salesSheet = salesBundle.sheet;
  var salesHeaders = salesBundle.headers;
  var salesGrid = salesBundle.grid;
  var existingSales = salesBundle.objects;

  var saleById = {};
  for (var i = 0; i < existingSales.length; i++) {
    saleById[String(existingSales[i].Sale_ID || '')] = existingSales[i];
  }

  var syncedSales = 0;
  var dirtySaleRows = [];
  var newSaleObjects = [];

  for (var j = 0; j < incomingSales.length; j++) {
    var s = incomingSales[j];
    var saleId = String(s.Sale_ID || '').trim();
    if (!saleId) continue;
    var rowObj = {
      Sale_ID: saleId,
      Date: String(s.Date || ''),
      Invoice_No: String(s.Invoice_No || ''),
      Buyer_Type: String(s.Buyer_Type || 'CUSTOMER'),
      Buyer_Name: String(s.Buyer_Name || ''),
      Buyer_User_ID: String(s.Buyer_User_ID || ''),
      Subtotal: Number(s.Subtotal || 0),
      Total_Amount: Number(s.Total_Amount || 0),
      Points_Earned: Number(s.Points_Earned || 0),
      Payment_Mode: String(s.Payment_Mode || 'CASH'),
      Entered_By: String(s.Entered_By || 'owner')
    };
    var vals = buildRowFromHeaders(salesHeaders, null, rowObj);
    if (saleById[saleId]) {
      var rNum = saleById[saleId]._rowNumber;
      salesGrid[rNum - 1] = vals;
      dirtySaleRows.push(rNum);
    } else {
      newSaleObjects.push(rowObj);
      saleById[saleId] = rowObj;
    }
    syncedSales++;
  }

  if (dirtySaleRows.length > 0) {
    writeContiguousRowBlocks_(salesSheet, salesHeaders.length, dirtySaleRows, salesGrid);
    invalidateSheetCache_(SHEETS.SALES);
  }
  if (newSaleObjects.length > 0) {
    appendRowsBulk_(SHEETS.SALES, newSaleObjects);
  }

  var itemsBundle = readSheetDataBundle_(SHEETS.SALE_ITEMS, { bypassCache: true });
  var existingItems = itemsBundle.objects;
  var itemExists = {};
  for (var m = 0; m < existingItems.length; m++) {
    itemExists[String(existingItems[m].Item_ID || '')] = true;
  }
  var newItemObjects = [];
  for (var n = 0; n < incomingItems.length; n++) {
    var it = incomingItems[n];
    var itemId = String(it.Item_ID || '').trim();
    if (!itemId || itemExists[itemId]) continue;
    newItemObjects.push(it);
    itemExists[itemId] = true;
  }
  if (newItemObjects.length > 0) {
    appendRowsBulk_(SHEETS.SALE_ITEMS, newItemObjects);
  }

  flushSheetWrites_();
  invalidateSheetCache_(SHEETS.SALES);
  invalidateSheetCache_(SHEETS.SALE_ITEMS);

  var verifiedSales = readSheetObjects(SHEETS.SALES, { bypassCache: true });
  var verifiedSaleIds = {};
  for (var vs = 0; vs < verifiedSales.length; vs++) {
    verifiedSaleIds[String(verifiedSales[vs].Sale_ID || '').trim()] = true;
  }
  var missingIds = [];
  for (var ck = 0; ck < incomingSales.length; ck++) {
    var cid = String(incomingSales[ck].Sale_ID || '').trim();
    if (cid && !verifiedSaleIds[cid]) missingIds.push(cid);
  }
  if (missingIds.length > 0) {
    return attachTimingMeta_({
      ok: false,
      success: false,
      verified: false,
      errorCode: 'READBACK_VERIFICATION_FAILED',
      error: 'Missing synced Sale_ID(s) on read-back: ' + missingIds.slice(0, 5).join(', ')
    }, mon);
  }

  return attachTimingMeta_({
    ok: true,
    success: true,
    verified: true,
    syncedSales: syncedSales,
    savedAt: new Date().toISOString()
  }, mon);
}

function jsonResponse(data) {
  var payload = data && typeof data === 'object' ? data : { ok: false, error: 'Invalid response payload' };
  if (payload.ok === undefined && payload.success !== undefined) {
    payload.ok = Boolean(payload.success);
  }
  if (payload.success === undefined && payload.ok !== undefined) {
    payload.success = Boolean(payload.ok);
  }
  if (payload.executionMs === undefined && __KMS_EXEC_CTX__) {
    payload.executionMs = Math.max(0, Date.now() - __KMS_EXEC_CTX__.startedAt);
  }
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
