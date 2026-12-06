/**
 * KMS AUTO TRADERS — Two Wheeler Spare Parts Stock Management System
 * Google Apps Script Secure Backend (Code.gs v4.0)
 *
 * Architecture:
 * - Google Sheets acts as the private database (never shared publicly).
 * - Executes as "Me" (the sheet owner) with Web App access "Anyone".
 * - Read API (GET ?page=api&action=health | products | search&q=...) returns JSON.
 * - Plain GET /exec (without page=api) returns an HTML status page.
 * - All write operations (add/update products, Current_Stock updates, image upload,
 *   purchases, sales, category batch, mechanic price batch) execute via authenticated POST with HMAC session tokens.
 */

var API_VERSION = '4.0';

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
    'Items_Summary', 'Total_Amount', 'Status', 'Notes', 'Entered_By'
  ],
  SETTINGS: ['Key', 'Value']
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
  retailprice: 'Retail_Price',
  sellingprice: 'Retail_Price',
  saleprice: 'Retail_Price',
  mechanicprice: 'Mechanic_Price',
  mechprice: 'Mechanic_Price',
  mechanicrate: 'Mechanic_Price',
  workshopprice: 'Mechanic_Price',
  traderate: 'Mechanic_Price',
  purchaseprice: 'Purchase_Price',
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

function normalizeHeaderKey_(headerName) {
  return String(headerName || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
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

function formatOwnerProductRecord_(p) {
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
  var imageUrl = sanitizeImageUrl(pickProductField_(p, ['Image_URL', 'imageUrl', 'image_url']));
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
    imageUrl: imageUrl
  };
  if (p && p._rowNumber !== undefined) {
    out._rowNumber = p._rowNumber;
  }
  return out;
}

function getSheetHeaders(sheet, sheetName) {
  var lastCol = sheet.getLastColumn();
  if (lastCol <= 0) return HEADERS[sheetName].slice();
  var row = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  return row.map(function (h) { return String(h || '').trim(); });
}

function ensureSheet(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    sheet = ss.insertSheet(name);
  }
  var required = HEADERS[name];
  if (sheet.getLastRow() === 0 || sheet.getLastColumn() === 0) {
    sheet.getRange(1, 1, 1, required.length).setValues([required]);
    sheet.getRange(1, 1, 1, required.length)
      .setBackground('#14532D')
      .setFontColor('#FFFFFF')
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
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
  }
  return sheet;
}

/**
 * Run this function ONCE from the Apps Script Editor to initialize all 7 sheets
 * and authorize Google Sheets + Google Drive permissions.
 */
function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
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
}

/* -------------------- HTTP ENTRYPOINTS -------------------- */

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

  try {
    var params = (e && e.parameter) || {};
    var page = String(params.page || '').trim().toLowerCase();
    var action = String(params.action || '').trim();
    var apiVersion = typeof API_VERSION !== 'undefined' ? API_VERSION : '3.3';

    // 1. Preserve API routing (?page=api&action=health and ?action=health, products, search, authStatus)
    if (action === 'health' || (page === 'api' && action === 'health')) {
      return sendJson({
        ok: true,
        success: true,
        message: 'KMS AUTO TRADERS API connected',
        version: apiVersion
      });
    }
    if (action === 'products' || (page === 'api' && action === 'products')) {
      var getToken = String(params.token || '').trim();
      if (getToken) {
        var authPayload = verifyToken(getToken, ['OWNER', 'MECHANIC']);
        if (String(authPayload.role).toUpperCase() === 'OWNER') {
          return sendJson(handleOwnerProducts(getToken));
        }
        return sendJson(handleMechanicProducts(getToken, params));
      }
      if (typeof handleApiProducts === 'function') {
        return sendJson(handleApiProducts(''));
      }
      return sendJson({ ok: false, success: false, error: 'Products API handler not found.' });
    }
    if (action === 'getOwnerProducts') {
      return sendJson(handleOwnerProducts(String(params.token || '').trim()));
    }
    if (action === 'getMechanicProducts') {
      return sendJson(handleMechanicProducts(String(params.token || '').trim(), params));
    }
    if (action === 'getCustomerProducts') {
      return sendJson(handleCustomerProducts(params));
    }
    if (action === 'search' || (page === 'api' && action === 'search')) {
      if (typeof handleApiProducts === 'function') {
        return sendJson(handleApiProducts(String(params.q || params.query || '')));
      }
      return sendJson({ ok: false, success: false, error: 'Search API handler not found.' });
    }
    if (action === 'authStatus' || (page === 'api' && action === 'authStatus')) {
      if (typeof handleAuthStatus === 'function') {
        return sendJson(handleAuthStatus());
      }
      return sendJson({ ok: false, success: false, error: 'Auth status handler not found.' });
    }
    if (page === 'api') {
      return sendJson({
        ok: false,
        success: false,
        error: 'Invalid API action: ' + action
      });
    }

    // 2. Page routing (?page=mechanic, ?page=mechanic-import, and /exec -> Index.html)
    if (page === 'mechanic') {
      return serveHtmlPage('Mechanic', 'KMS AUTO TRADERS — Mechanic Login');
    }
    if (page === 'mechanic-import') {
      return serveHtmlPage('MechanicPriceImport', 'KMS AUTO TRADERS — Mechanic Price Import');
    }

    // Preserve Customer homepage routing (/exec -> Index.html)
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
        '<li><code>?page=api&amp;action=search&amp;q=TERM</code> — Search products (JSON)</li>' +
        '<li><code>?page=mechanic</code> — Mechanic Login (<code>Mechanic.html</code>)</li>' +
        '<li><code>?page=mechanic-import</code> — Mechanic Price Import (<code>MechanicPriceImport.html</code>)</li>' +
        '</ul></body></html>'
      );
    }
  } catch (err) {
    return sendJson({
      ok: false,
      success: false,
      error: err && err.message ? err.message : String(err)
    });
  }
}

function doPost(e) {
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(15000);
    var rawBody = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var body;
    try {
      body = JSON.parse(rawBody);
    } catch (parseErr) {
      return jsonResponse({ ok: false, error: 'Invalid JSON request body.' });
    }

    var params = (e && e.parameter) || {};
    var page = String(body.page || params.page || '').trim().toLowerCase();
    var action = String(body.action || params.action || '').trim();
    var token = String(body.token || params.token || '').trim();

    if (page === 'api' && action === 'health') {
      return jsonResponse({
        ok: true,
        message: 'KMS AUTO TRADERS API connected',
        version: API_VERSION
      });
    }

    switch (action) {
      case 'health':
      case 'ping':
      case 'testConnection':
        return jsonResponse({
          ok: true,
          message: 'KMS AUTO TRADERS API connected',
          version: API_VERSION,
          ownerConfigured: handleAuthStatus().ownerConfigured
        });
      case 'authStatus':
        return jsonResponse(handleAuthStatus());
      case 'claimOwner':
        return jsonResponse(handleClaimOwner(body));
      case 'login':
        return jsonResponse(handleLogin(body));
      case 'products':
        return jsonResponse(handleApiProducts(''));
      case 'search':
        return jsonResponse(handleApiProducts(String(body.q || body.query || params.q || '')));
      case 'getCustomerProducts':
        return jsonResponse(handleCustomerProducts(body));
      case 'getMechanicProducts':
        return jsonResponse(handleMechanicProducts(token, body));
      case 'getOwnerDashboard':
        return jsonResponse(handleOwnerDashboard(token));
      case 'getOwnerProducts':
        return jsonResponse(handleOwnerProducts(token));
      case 'saveProduct':
        return jsonResponse(handleSaveProduct(token, body));
      case 'updateStock':
        return jsonResponse(handleUpdateStock(token, body));
      case 'uploadProductImage':
        return jsonResponse(handleUploadProductImage(token, body));
      case 'syncProductsBatch':
        return jsonResponse(handleSyncProductsBatch(token, body));
      case 'updateProductsCategoryBatch':
        return jsonResponse(handleUpdateProductsCategoryBatch(token, body));
      case 'updateMechanicPricesBatch':
        return jsonResponse(handleUpdateMechanicPricesBatch(token, body));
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
      default:
        return jsonResponse({ ok: false, error: 'Invalid API action: ' + action });
    }
  } catch (err) {
    return jsonResponse({ ok: false, error: err && err.message ? err.message : String(err) });
  } finally {
    try { lock.releaseLock(); } catch (_) {}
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

function signToken(user) {
  var payload = {
    userId: user.User_ID,
    username: user.Username,
    fullName: user.Full_Name,
    role: user.Role,
    exp: Date.now() + 1000 * 60 * 60 * 24 * 7 // 7 days
  };
  var payloadB64 = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  var sigBytes = Utilities.computeHmacSha256Signature(payloadB64, getSecret());
  var sigB64 = Utilities.base64EncodeWebSafe(sigBytes);
  return payloadB64 + '.' + sigB64;
}

function verifyToken(token, allowedRoles) {
  if (!token || token.indexOf('.') === -1) {
    throw new Error('Authentication required');
  }
  var parts = token.split('.');
  var payloadB64 = parts[0];
  var sigB64 = parts[1];
  var expectedBytes = Utilities.computeHmacSha256Signature(payloadB64, getSecret());
  var expectedB64 = Utilities.base64EncodeWebSafe(expectedBytes);
  if (sigB64 !== expectedB64) {
    throw new Error('Invalid session token');
  }
  var payloadJson = Utilities.newBlob(Utilities.base64DecodeWebSafe(payloadB64)).getDataAsString();
  var payload = JSON.parse(payloadJson);
  if (!payload.exp || Date.now() > payload.exp) {
    throw new Error('Session expired. Please login again.');
  }
  if (allowedRoles && allowedRoles.indexOf(payload.role) === -1) {
    throw new Error('Access denied for role: ' + payload.role);
  }
  return payload;
}

function handleAuthStatus() {
  ensureSheet(SHEETS.USERS);
  var users = readSheetObjects(SHEETS.USERS);
  var ownerExists = users.some(function (u) {
    return String(u.Role).toUpperCase() === 'OWNER' && String(u.Active).toUpperCase() !== 'FALSE';
  });
  return { ok: true, ownerConfigured: ownerExists };
}

function handleClaimOwner(body) {
  ensureSheet(SHEETS.USERS);
  var users = readSheetObjects(SHEETS.USERS);
  var ownerExists = users.some(function (u) {
    return String(u.Role).toUpperCase() === 'OWNER' && String(u.Active).toUpperCase() !== 'FALSE';
  });
  if (ownerExists) {
    return { ok: false, error: 'Owner account already exists. Please sign in.' };
  }
  var username = String(body.username || '').trim().toLowerCase();
  var fullName = String(body.fullName || 'Owner').trim();
  var phone = String(body.phone || '').trim();
  var password = String(body.password || '');
  if (!username || password.length < 4) {
    return { ok: false, error: 'Username and password (min 4 chars) are required.' };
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
  return {
    ok: true,
    token: token,
    user: { userId: userId, username: username, fullName: fullName, role: 'OWNER' }
  };
}

function handleLogin(body) {
  ensureSheet(SHEETS.USERS);
  var username = String(body.username || '').trim().toLowerCase();
  var password = String(body.password || '');
  var expectedRole = String(body.expectedRole || '').trim().toUpperCase();
  if (!username || !password) {
    return { ok: false, error: 'Username and password are required.' };
  }
  var users = readSheetObjects(SHEETS.USERS);
  var found = null;
  for (var i = 0; i < users.length; i++) {
    if (String(users[i].Username).trim().toLowerCase() === username) {
      found = users[i];
      break;
    }
  }
  if (!found || String(found.Active).toUpperCase() === 'FALSE') {
    return { ok: false, error: 'Invalid credentials or inactive account.' };
  }
  var computed = hashPassword(password, String(found.Salt));
  if (computed !== String(found.Password_Hash)) {
    return { ok: false, error: 'Invalid username or password.' };
  }
  var role = String(found.Role).toUpperCase();
  if (expectedRole && role !== expectedRole) {
    return { ok: false, error: 'Please use the ' + role + ' login portal.' };
  }
  var token = signToken(found);
  return {
    ok: true,
    token: token,
    user: {
      userId: found.User_ID,
      username: found.Username,
      fullName: found.Full_Name,
      role: role
    }
  };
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

/**
 * Public Read API for ?page=api&action=products and ?page=api&action=search&q=...
 * Strictly excludes Mechanic_Price and Purchase_Price.
 */
function handleApiProducts(searchQuery) {
  var q = String(searchQuery || '').trim().toLowerCase();
  var rows = readSheetObjects(SHEETS.PRODUCTS);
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
    var imageUrl = sanitizeImageUrl(p.Image_URL);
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
      imageUrl: imageUrl
    });
  }
  return { ok: true, total: out.length, products: out };
}

/**
 * CUSTOMER ENDPOINT:
 * Strictly excludes Mechanic_Price and Purchase_Price!
 */
function handleCustomerProducts(body) {
  var q = String((body && body.query) || '').trim().toLowerCase();
  var category = String((body && body.category) || '').trim().toLowerCase();
  var products = readSheetObjects(SHEETS.PRODUCTS);
  var out = [];
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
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
    out.push({
      productId: String(p.Product_ID || ''),
      productName: name,
      sku: sku,
      category: cat,
      mrp: Math.max(0, parseSheetNumericValue_(p.MRP) || 0),
      retailPrice: Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0),
      availableQty: stock,
      availabilityStatus: computeAvailabilityStatus(stock, minStock, p.Status),
      imageUrl: sanitizeImageUrl(p.Image_URL)
    });
  }
  return { ok: true, products: out };
}

/**
 * MECHANIC ENDPOINT:
 * Requires MECHANIC or OWNER token.
 * Strictly returns Mechanic_Price (with MRP & Retail_Price) and NEVER exposes Purchase_Price!
 */
function handleMechanicProducts(token, body) {
  verifyToken(token, ['MECHANIC', 'OWNER']);
  var q = String((body && body.query) || '').trim().toLowerCase();
  var category = String((body && body.category) || '').trim().toLowerCase();
  var products = readSheetObjects(SHEETS.PRODUCTS);
  var out = [];
  for (var i = 0; i < products.length; i++) {
    var p = products[i];
    if (String(p.Status || 'ACTIVE').toUpperCase() === 'INACTIVE') continue;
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
    var stock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var minStock = Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock) || 0));
    out.push({
      productId: String(p.Product_ID || ''),
      productName: name,
      sku: sku,
      category: cat,
      mrp: Math.max(0, parseSheetNumericValue_(p.MRP) || 0),
      retailPrice: Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0),
      mechanicPrice: parsedMech !== null ? Math.max(0, parsedMech) : 0,
      mechanicPriceMissing: !hasMech,
      currentStock: stock,
      availabilityStatus: computeAvailabilityStatus(stock, minStock, p.Status),
      imageUrl: sanitizeImageUrl(p.Image_URL)
    });
  }
  return { ok: true, products: out };
}

/* -------------------- OWNER CRUD & AUTHENTICATED WRITES -------------------- */

function handleOwnerProducts(token) {
  verifyToken(token, ['OWNER']);
  var rawProducts = readSheetObjects(SHEETS.PRODUCTS);
  var formatted = rawProducts.map(function (p) {
    return formatOwnerProductRecord_(p);
  });
  return { ok: true, total: formatted.length, products: formatted };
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
  var user = verifyToken(token, ['OWNER']);
  var p = (body && body.product) ? body.product : (body || {});
  var name = String(pickProductField_(p, ['Product_Name', 'productName', 'product_name']) || '').trim();
  var sku = String(pickProductField_(p, ['SKU', 'sku']) || '').trim();
  if (!name || !sku) {
    return { ok: false, error: 'Product Name and SKU are required.' };
  }

  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var rows = readSheetObjects(SHEETS.PRODUCTS);
  var productId = String(pickProductField_(p, ['Product_ID', 'productId', 'product_id']) || '').trim();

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
    var existingVals = sheet.getRange(rowNum, 1, 1, headers.length).getValues()[0];
    var rowValues = buildRowFromHeaders(headers, existingVals, updated);
    sheet.getRange(rowNum, 1, 1, headers.length).setValues([rowValues]);

    if (currentStock !== beforeStock) {
      appendRowObject(SHEETS.STOCK_MOVEMENTS, {
        Movement_ID: 'MOV-' + Date.now(),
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
    }
    return { ok: true, action: 'updated', product: formatOwnerProductRecord_(updated) };
  }

  // Create new product
  productId = productId || ('PRD-' + Date.now());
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

  if (initialStock > 0) {
    appendRowObject(SHEETS.STOCK_MOVEMENTS, {
      Movement_ID: 'MOV-' + Date.now(),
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
  }
  return { ok: true, action: 'created', product: formatOwnerProductRecord_(created) };
}

/**
 * Authenticated stock update action:
 * { action: "updateStock", token: "...", sku: "SKB0366", productId?: "...", currentStock: 10, notes?: "..." }
 */
function handleUpdateStock(token, body) {
  var user = verifyToken(token, ['OWNER']);
  var targetSku = String(body.sku || body.SKU || '').trim().toUpperCase();
  var targetPid = String(body.productId || body.Product_ID || '').trim();
  if (!targetSku && !targetPid) {
    return { ok: false, error: 'SKU or Product_ID is required to update stock.' };
  }
  if (body.currentStock === undefined && body.Current_Stock === undefined) {
    return { ok: false, error: 'currentStock is required.' };
  }
  var nextStock = Number(body.currentStock !== undefined ? body.currentStock : body.Current_Stock);
  if (!isFinite(nextStock) || nextStock < 0) {
    return { ok: false, error: 'Current_Stock must be a valid non-negative number.' };
  }

  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');
  if (stockCol <= 0) {
    return { ok: false, error: 'Current_Stock column missing in PRODUCTS sheet.' };
  }

  var rows = readSheetObjects(SHEETS.PRODUCTS);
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
    return { ok: false, error: 'Product not found in PRODUCTS sheet.' };
  }

  var rowNum = found._rowNumber;
  var beforeStock = Number(found.Current_Stock || 0) || 0;
  var minStock = Number(found.Minimum_Stock || 0) || 0;

  sheet.getRange(rowNum, stockCol).setValue(nextStock);
  var availCol = findHeaderColNumber_(headers, 'Stock_Availability');
  if (availCol > 0) {
    sheet.getRange(rowNum, availCol).setValue(nextStock > 0 ? 'Available' : 'Out of Stock');
  }
  var lowCol = findHeaderColNumber_(headers, 'Low_Stock');
  if (lowCol > 0) {
    sheet.getRange(rowNum, lowCol).setValue(nextStock <= minStock);
  }

  appendRowObject(SHEETS.STOCK_MOVEMENTS, {
    Movement_ID: 'MOV-' + Date.now(),
    Date: new Date().toISOString(),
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

  return {
    ok: true,
    sku: String(found.SKU || ''),
    productId: String(found.Product_ID || ''),
    stockBefore: beforeStock,
    currentStock: nextStock
  };
}

function handleDeleteProduct(token, body) {
  verifyToken(token, ['OWNER']);
  var productId = String(body.productId || '').trim();
  var sku = String(body.sku || body.SKU || '').trim().toUpperCase();
  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var rows = readSheetObjects(SHEETS.PRODUCTS);
  for (var i = 0; i < rows.length; i++) {
    var rowPid = String(rows[i].Product_ID || '').trim();
    var rowSku = String(rows[i].SKU || '').trim().toUpperCase();
    if ((productId && rowPid === productId) || (sku && rowSku === sku)) {
      sheet.deleteRow(rows[i]._rowNumber);
      return { ok: true };
    }
  }
  return { ok: false, error: 'Product not found.' };
}

function handleRecordPurchase(token, body) {
  var user = verifyToken(token, ['OWNER']);
  var productId = String(body.productId || '').trim();
  var qty = Number(body.quantity || 0);
  var purchasePrice = Number(body.purchasePrice || 0);
  if (!productId || qty <= 0) {
    return { ok: false, error: 'Valid product and positive quantity required.' };
  }
  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var rows = readSheetObjects(SHEETS.PRODUCTS);
  var prod = null;
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].Product_ID) === productId) {
      prod = rows[i];
      break;
    }
  }
  if (!prod) return { ok: false, error: 'Product not found.' };

  var before = Number(prod.Current_Stock || 0);
  var after = before + qty;
  var purchaseId = 'PUR-' + Date.now();
  var nowIso = new Date().toISOString();

  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');
  if (stockCol > 0) {
    sheet.getRange(prod._rowNumber, stockCol).setValue(after);
  }
  var purPriceCol = findHeaderColNumber_(headers, 'Purchase_Price');
  if (purchasePrice > 0 && purPriceCol > 0) {
    sheet.getRange(prod._rowNumber, purPriceCol).setValue(purchasePrice);
  }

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
    Movement_ID: 'MOV-' + Date.now(),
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

  return { ok: true, purchase: purchaseRecord, newStock: after };
}

function handleRecordSale(token, body) {
  var user = verifyToken(token, ['OWNER']);
  var items = body.items || [];
  if (!items.length) {
    return { ok: false, error: 'At least one sale item is required.' };
  }
  var buyerType = String(body.buyerType || 'CUSTOMER').toUpperCase();
  var buyerName = String(body.buyerName || (buyerType === 'MECHANIC' ? 'Mechanic' : 'Walk-in Customer')).trim();
  var buyerUserId = String(body.buyerUserId || '').trim();
  var paymentMode = String(body.paymentMode || 'CASH').trim();

  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var rows = readSheetObjects(SHEETS.PRODUCTS);
  var stockCol = findHeaderColNumber_(headers, 'Current_Stock');

  var prepared = [];
  var subtotal = 0;
  for (var i = 0; i < items.length; i++) {
    var req = items[i];
    var pid = String(req.productId || '');
    var qty = Number(req.quantity || 0);
    if (qty <= 0) {
      return { ok: false, error: 'Quantity must be greater than zero.' };
    }
    var prod = null;
    for (var j = 0; j < rows.length; j++) {
      if (String(rows[j].Product_ID) === pid) {
        prod = rows[j];
        break;
      }
    }
    if (!prod) {
      return { ok: false, error: 'Product not found: ' + pid };
    }
    var available = Number(prod.Current_Stock || 0);
    if (available < qty) {
      return {
        ok: false,
        error: 'Insufficient stock for ' + (prod.Product_Name || prod.Product_ID) + ' (Available: ' + available + ', Requested: ' + qty + ')'
      };
    }
    var unitPrice = req.unitPrice !== undefined && Number(req.unitPrice) > 0
      ? Number(req.unitPrice)
      : (buyerType === 'MECHANIC' ? Number(prod.Mechanic_Price || 0) : Number(prod.Retail_Price || 0));
    var lineTotal = unitPrice * qty;
    subtotal += lineTotal;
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

  var saleId = 'SAL-' + Date.now();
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

  for (var k = 0; k < prepared.length; k++) {
    var line = prepared[k];
    if (stockCol > 0) {
      sheet.getRange(line.rowNumber, stockCol).setValue(line.after);
    }
    appendRowObject(SHEETS.SALE_ITEMS, {
      Item_ID: 'SIT-' + Date.now() + '-' + k,
      Sale_ID: saleId,
      Product_ID: line.prod.Product_ID,
      Product_Name: line.prod.Product_Name || line.prod.Product_ID,
      SKU: line.prod.SKU,
      Quantity: line.qty,
      Unit_Price: line.unitPrice,
      Line_Total: line.lineTotal
    });
    appendRowObject(SHEETS.STOCK_MOVEMENTS, {
      Movement_ID: 'MOV-' + Date.now() + '-' + k,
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

  return { ok: true, sale: saleRecord };
}

function handleGetPurchases(token) {
  verifyToken(token, ['OWNER']);
  return { ok: true, purchases: readSheetObjects(SHEETS.PURCHASES).reverse() };
}

function handleGetSales(token) {
  verifyToken(token, ['OWNER']);
  var sales = readSheetObjects(SHEETS.SALES).reverse();
  var items = readSheetObjects(SHEETS.SALE_ITEMS);
  return { ok: true, sales: sales, saleItems: items };
}

function handleGetStockMovements(token) {
  verifyToken(token, ['OWNER']);
  return { ok: true, movements: readSheetObjects(SHEETS.STOCK_MOVEMENTS).reverse() };
}

function handleOwnerDashboard(token) {
  verifyToken(token, ['OWNER']);
  var products = readSheetObjects(SHEETS.PRODUCTS);
  var sales = readSheetObjects(SHEETS.SALES);
  var purchases = readSheetObjects(SHEETS.PURCHASES);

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
  var totalUnits = 0;
  var stockCostValue = 0;
  var stockRetailValue = 0;
  products.forEach(function (p) {
    var cur = Math.max(0, Math.floor(parseSheetNumericValue_(p.Current_Stock) || 0));
    var min = Math.max(0, Math.floor(parseSheetNumericValue_(p.Minimum_Stock) || 0));
    totalUnits += cur;
    stockCostValue += cur * Math.max(0, parseSheetNumericValue_(p.Purchase_Price) || 0);
    stockRetailValue += cur * Math.max(0, parseSheetNumericValue_(p.Retail_Price) || 0);
    if (cur <= min && String(p.Status || 'ACTIVE').toUpperCase() !== 'INACTIVE') {
      lowStock.push(formatOwnerProductRecord_(p));
    }
  });

  return {
    ok: true,
    summary: {
      totalProducts: products.length,
      totalUnits: totalUnits,
      lowStockCount: lowStock.length,
      stockCostValue: stockCostValue,
      stockRetailValue: stockRetailValue,
      dailySales: dailySales,
      monthlySales: monthlySales,
      yearlySales: yearlySales,
      totalPurchasesCount: purchases.length,
      totalSalesCount: sales.length
    },
    lowStockProducts: lowStock
  };
}

function handleGetUsers(token) {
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
  return { ok: true, users: users };
}

function handleSaveUser(token, body) {
  verifyToken(token, ['OWNER']);
  var username = String(body.username || '').trim().toLowerCase();
  var fullName = String(body.fullName || '').trim();
  var phone = String(body.phone || '').trim();
  var password = String(body.password || '');
  var role = String(body.role || 'MECHANIC').toUpperCase();
  if (!username || !fullName || password.length < 4) {
    return { ok: false, error: 'Username, Full Name, and Password (min 4 chars) required.' };
  }
  var existing = readSheetObjects(SHEETS.USERS);
  for (var i = 0; i < existing.length; i++) {
    if (String(existing[i].Username).toLowerCase() === username) {
      return { ok: false, error: 'Username already exists.' };
    }
  }
  var salt = Utilities.getUuid();
  var hash = hashPassword(password, salt);
  var userObj = {
    User_ID: 'USR-' + Date.now(),
    Username: username,
    Full_Name: fullName,
    Phone: phone,
    Role: role === 'OWNER' ? 'OWNER' : 'MECHANIC',
    Password_Hash: hash,
    Salt: salt,
    Active: 'TRUE',
    Created_At: new Date().toISOString()
  };
  appendRowObject(SHEETS.USERS, userObj);
  return { ok: true };
}

function handleGetSettings(token) {
  verifyToken(token, ['OWNER']);
  return { ok: true, settings: readSheetObjects(SHEETS.SETTINGS) };
}

function handleSaveSettings(token, body) {
  verifyToken(token, ['OWNER']);
  var entries = body.settings || [];
  var sheet = ensureSheet(SHEETS.SETTINGS);
  sheet.clearContents();
  sheet.getRange(1, 1, 1, 2).setValues([HEADERS.SETTINGS]);
  if (entries.length) {
    var rows = entries.map(function (item) { return [item.Key, item.Value]; });
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
  return { ok: true };
}

/* -------------------- SHEET HELPERS -------------------- */

function readSheetObjects(sheetName) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(sheetName);
  if (!sheet || sheet.getLastRow() <= 1) return [];
  var values = sheet.getDataRange().getValues();
  var headers = values[0].map(function (h) { return String(h || '').trim(); });
  var isProductsSheet = sheetName === SHEETS.PRODUCTS;
  var out = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row.join('') === '') continue;
    var obj = { _rowNumber: r + 1 };
    for (var c = 0; c < headers.length; c++) {
      var rawHeader = headers[c];
      if (!rawHeader) continue;
      obj[rawHeader] = row[c];
      if (isProductsSheet) {
        var canonical = resolveCanonicalProductHeader_(rawHeader);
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

function appendRowObject(sheetName, obj) {
  var sheet = ensureSheet(sheetName);
  var headers = getSheetHeaders(sheet, sheetName);
  var row = buildRowFromHeaders(headers, null, obj);
  sheet.appendRow(row);
}

function sanitizeImageUrl(rawUrl) {
  var u = String(rawUrl || '').trim();
  if (!u) return '';
  if (u.indexOf('https://') === 0 || u.indexOf('http://') === 0) {
    return u;
  }
  return '';
}

function handleUploadProductImage(token, body) {
  verifyToken(token, ['OWNER']);
  var base64Data = String(body.imageBase64 || '').trim();
  var mimeType = String(body.mimeType || 'image/jpeg').trim().toLowerCase();
  var fileName = String(body.fileName || ('part-' + Date.now() + '.jpg')).replace(/[^a-zA-Z0-9._-]/g, '_');

  var allowed = ['image/jpeg', 'image/png', 'image/webp'];
  if (allowed.indexOf(mimeType) === -1) {
    return { ok: false, error: 'Only JPEG, PNG, or WEBP images are allowed.' };
  }
  if (!base64Data) {
    return { ok: false, error: 'Empty image payload.' };
  }

  var bytes = Utilities.base64Decode(base64Data);
  var blob = Utilities.newBlob(bytes, mimeType, fileName);
  var folders = DriveApp.getFoldersByName('KMS_PRODUCT_IMAGES');
  var folder = folders.hasNext() ? folders.next() : DriveApp.createFolder('KMS_PRODUCT_IMAGES');
  var existingFiles = folder.getFilesByName(fileName);
  while (existingFiles.hasNext()) {
    existingFiles.next().setTrashed(true);
  }
  var file = folder.createFile(blob);
  file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);

  var imageUrl = 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w800';
  return { ok: true, imageUrl: imageUrl, fileId: file.getId() };
}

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
  verifyToken(token, ['OWNER']);
  var preserveExistingFields = !body || body.preserveExistingFields !== false;
  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var existingRows = readSheetObjects(SHEETS.PRODUCTS);
  var imgCol = findHeaderColNumber_(headers, 'Image_URL');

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
    return { ok: false, error: batch.error, errorCode: batch.errorCode };
  }
  var incoming = batch.items;

  var addedCount = 0;
  var updatedCount = 0;
  var unchangedCount = 0;
  var skippedCount = 0;
  var failedCount = 0;
  var errors = [];

  for (var j = 0; j < incoming.length; j++) {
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
          sheet.getRange(rowNum, imgCol).setValue(incomingImg);
          existingRow.Image_URL = incomingImg;
          updatedCount++;
        } else {
          unchangedCount++;
        }
      } else {
        var curVals = sheet.getRange(rowNum, 1, 1, headers.length).getValues()[0];
        var rowObj = {
          Product_ID: existingRow.Product_ID || pid,
          Product_Name: name,
          SKU: sku,
          Category: String(pickProductField_(p, ['Category', 'category']) || existingRow.Category || 'General').trim(),
          MRP: resolveUpdatedPrice_(p, ['MRP', 'mrp'], existingRow.MRP),
          Retail_Price: resolveUpdatedPrice_(p, ['Retail_Price', 'retailPrice', 'retail_price'], existingRow.Retail_Price),
          Mechanic_Price: resolveUpdatedPrice_(p, ['Mechanic_Price', 'mechanicPrice', 'mechanic_price'], existingRow.Mechanic_Price),
          Purchase_Price: resolveUpdatedPrice_(p, ['Purchase_Price', 'purchasePrice', 'purchase_price'], existingRow.Purchase_Price),
          Current_Stock: Math.max(0, Math.floor(parseSheetNumericValue_(pickProductField_(p, ['Current_Stock', 'currentStock'])) !== null ? parseSheetNumericValue_(pickProductField_(p, ['Current_Stock', 'currentStock'])) : (parseSheetNumericValue_(existingRow.Current_Stock) || 0))),
          Minimum_Stock: Math.max(0, Math.floor(parseSheetNumericValue_(pickProductField_(p, ['Minimum_Stock', 'minimumStock'])) !== null ? parseSheetNumericValue_(pickProductField_(p, ['Minimum_Stock', 'minimumStock'])) : (parseSheetNumericValue_(existingRow.Minimum_Stock) || 5))),
          Status: String(pickProductField_(p, ['Status', 'status']) || existingRow.Status || 'ACTIVE').toUpperCase(),
          Image_URL: incomingImg || existingImg
        };
        var rowVals = buildRowFromHeaders(headers, curVals, rowObj);
        sheet.getRange(rowNum, 1, 1, headers.length).setValues([rowVals]);
        updatedCount++;
      }
    } else {
      var newRowObj = {
        Product_ID: pid,
        Product_Name: name,
        SKU: sku,
        Category: String(p.Category || p.category || 'General').trim(),
        MRP: Number(p.MRP !== undefined ? p.MRP : (p.mrp !== undefined ? p.mrp : 0)),
        Retail_Price: Number(p.Retail_Price !== undefined ? p.Retail_Price : (p.retailPrice !== undefined ? p.retailPrice : 0)),
        Mechanic_Price: Number(p.Mechanic_Price !== undefined ? p.Mechanic_Price : (p.mechanicPrice !== undefined ? p.mechanicPrice : 0)),
        Purchase_Price: Number(p.Purchase_Price !== undefined ? p.Purchase_Price : (p.purchasePrice !== undefined ? p.purchasePrice : 0)),
        Current_Stock: Math.max(0, Number(p.Current_Stock !== undefined ? p.Current_Stock : (p.currentStock !== undefined ? p.currentStock : 0))),
        Minimum_Stock: Math.max(0, Number(p.Minimum_Stock !== undefined ? p.Minimum_Stock : (p.minimumStock !== undefined ? p.minimumStock : 5))),
        Status: String(p.Status || p.status || 'ACTIVE').toUpperCase(),
        Image_URL: incomingImg
      };
      var newVals = buildRowFromHeaders(headers, null, newRowObj);
      sheet.appendRow(newVals);
      newRowObj._rowNumber = sheet.getLastRow();
      byPid[pid] = newRowObj;
      addedCount++;
    }
  }

  SpreadsheetApp.flush();
  var verifiedProducts = readSheetObjects(SHEETS.PRODUCTS);

  return {
    ok: true,
    added: addedCount,
    inserted: addedCount,
    updated: updatedCount,
    unchanged: unchangedCount,
    skipped: skippedCount,
    failed: failedCount,
    errors: errors,
    totalVerified: verifiedProducts.length,
    products: verifiedProducts
  };
}

function handleUpdateProductsCategoryBatch(token, body) {
  verifyToken(token, ['OWNER']);
  if (!isBatchPlainObject_(body)) {
    return {
      ok: false,
      errorCode: 'INVALID_REQUEST_BODY',
      error: 'Invalid request body: expected a JSON object, received ' + describeBatchValueType_(body) + '.'
    };
  }
  var targetCategory = String(body.targetCategory || body.category || '').trim();
  if (!targetCategory) {
    return { ok: false, errorCode: 'MISSING_TARGET_CATEGORY', error: 'Target category is required.' };
  }

  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var catCol = findHeaderColNumber_(headers, 'Category');
  if (catCol <= 0) {
    return { ok: false, error: 'Category column missing in PRODUCTS sheet.' };
  }

  var existingRows = readSheetObjects(SHEETS.PRODUCTS);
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
    return { ok: false, error: batch.error, errorCode: batch.errorCode };
  }
  var items = batch.items;

  var pendingWrites = [];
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
    sheet.getRange(rowNum, catCol).setValue(targetCategory);
    pendingWrites.push({
      rowNumber: rowNum,
      productId: String(matchedRow.Product_ID || pid),
      sku: String(matchedRow.SKU || sku)
    });
  }

  if (pendingWrites.length > 0) {
    SpreadsheetApp.flush();
    var lastRow = sheet.getLastRow();
    var colVals = lastRow >= 2 ? sheet.getRange(2, catCol, lastRow - 1, 1).getValues() : [];
    var updatedCount = 0;
    for (var w = 0; w < pendingWrites.length; w++) {
      var item = pendingWrites[w];
      var idxInCol = item.rowNumber - 2;
      var verifiedCat = idxInCol >= 0 && idxInCol < colVals.length ? String(colVals[idxInCol][0] || '').trim() : '';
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
    return {
      ok: true,
      targetCategory: targetCategory,
      updated: updatedCount,
      results: results
    };
  }

  return {
    ok: true,
    targetCategory: targetCategory,
    updated: 0,
    results: results
  };
}

function handleUpdateMechanicPricesBatch(token, body) {
  var user = verifyToken(token, ['OWNER']);
  var batch = normalizeAppsScriptBatchPayload_(body, 'items', null);
  if (!batch.ok) {
    return { ok: false, error: batch.error, errorCode: batch.errorCode };
  }
  var items = batch.items;

  var sheet = ensureSheet(SHEETS.PRODUCTS);
  var headers = getSheetHeaders(sheet, SHEETS.PRODUCTS);
  var mechCol = findHeaderColNumber_(headers, 'Mechanic_Price');
  if (mechCol <= 0) {
    return { ok: false, error: 'Mechanic_Price column missing in PRODUCTS sheet.' };
  }

  var existingRows = readSheetObjects(SHEETS.PRODUCTS);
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

    pendingWrites.push({
      rowNumber: rowNum,
      productId: String(matchedRow.Product_ID || pid),
      productName: String(matchedRow.Product_Name || ''),
      sku: String(matchedRow.SKU || sku),
      previousMechanicPrice: isFinite(prevNum) ? prevNum : null,
      newMechanicPrice: newMechPrice
    });
  }

  // Save timestamped pre-update backup snapshot to Google Drive (non-blocking)
  var backupFileUrl = '';
  if (backups.length > 0 && body.createDriveBackup !== false) {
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

  // Update ONLY Mechanic_Price cells without touching any other columns
  for (var w = 0; w < pendingWrites.length; w++) {
    var writeItem = pendingWrites[w];
    sheet.getRange(writeItem.rowNumber, mechCol).setValue(writeItem.newMechanicPrice);
  }

  var updatedCount = 0;
  var failedCount = results.filter(function (r) { return !r.ok; }).length;

  if (pendingWrites.length > 0) {
    SpreadsheetApp.flush();
    var lastRow = sheet.getLastRow();
    var mechValues = lastRow >= 2 ? sheet.getRange(2, mechCol, lastRow - 1, 1).getValues() : [];

    for (var v = 0; v < pendingWrites.length; v++) {
      var item = pendingWrites[v];
      var colIdx = item.rowNumber - 2;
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

  return {
    ok: true,
    updated: updatedCount,
    failed: failedCount,
    backupFileUrl: backupFileUrl,
    backups: backups,
    results: results
  };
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
  var buyerUserId = String(body.buyerUserId || '').trim();
  var customerCode = String(body.customerCode || '').trim().toUpperCase();
  var customerName = String(body.customerName || '').trim().toLowerCase();
  var contactPhone = String(body.contactPhone || '').trim();
  var phoneDigits = normalizePhoneDigits(contactPhone);

  if (!buyerUserId && (phoneDigits.length < 7 || (!customerCode && customerName.length < 2))) {
    return {
      ok: false,
      error: 'Customer verification requires Customer ID or matching Name and Mobile Number.'
    };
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

  return { ok: true, transactions: transactions };
}

function handleMechanicLedger(body) {
  var buyerUserId = String(body.buyerUserId || '').trim();
  var mechanicUsername = String(body.mechanicUsername || '').trim().toLowerCase();
  var mechanicName = String(body.mechanicName || '').trim().toLowerCase();
  var mechanicPhone = String(body.mechanicPhone || '').trim();
  var phoneDigits = normalizePhoneDigits(mechanicPhone);

  if (!buyerUserId && !mechanicUsername && (phoneDigits.length < 7 || mechanicName.length < 2)) {
    return {
      ok: false,
      error: 'Mechanic authentication or identification is required to view trade ledger.'
    };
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

  return { ok: true, transactions: transactions };
}

function handleSyncSalesBatch(token, body) {
  verifyToken(token, ['OWNER']);
  var incomingSales = body.sales || [];
  var incomingItems = body.saleItems || [];

  var salesSheet = ensureSheet(SHEETS.SALES);
  var salesHeaders = getSheetHeaders(salesSheet, SHEETS.SALES);
  var existingSales = readSheetObjects(SHEETS.SALES);
  var saleById = {};
  for (var i = 0; i < existingSales.length; i++) {
    saleById[String(existingSales[i].Sale_ID || '')] = existingSales[i];
  }

  var syncedSales = 0;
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
    var vals = salesHeaders.map(function (h) { return rowObj[h] !== undefined ? rowObj[h] : ''; });
    if (saleById[saleId]) {
      salesSheet.getRange(saleById[saleId]._rowNumber, 1, 1, salesHeaders.length).setValues([vals]);
    } else {
      salesSheet.appendRow(vals);
      saleById[saleId] = { _rowNumber: salesSheet.getLastRow() };
    }
    syncedSales++;
  }

  var itemsSheet = ensureSheet(SHEETS.SALE_ITEMS);
  var itemHeaders = getSheetHeaders(itemsSheet, SHEETS.SALE_ITEMS);
  var existingItems = readSheetObjects(SHEETS.SALE_ITEMS);
  var itemExists = {};
  for (var m = 0; m < existingItems.length; m++) {
    itemExists[String(existingItems[m].Item_ID || '')] = true;
  }
  for (var n = 0; n < incomingItems.length; n++) {
    var it = incomingItems[n];
    var itemId = String(it.Item_ID || '').trim();
    if (!itemId || itemExists[itemId]) continue;
    var itemRow = itemHeaders.map(function (h) {
      return it[h] !== undefined ? it[h] : '';
    });
    itemsSheet.appendRow(itemRow);
    itemExists[itemId] = true;
  }

  return { ok: true, syncedSales: syncedSales };
}

function jsonResponse(data) {
  var payload = data && typeof data === 'object' ? data : { ok: false, error: 'Invalid response payload' };
  if (payload.ok === undefined && payload.success !== undefined) {
    payload.ok = Boolean(payload.success);
  }
  if (payload.success === undefined && payload.ok !== undefined) {
    payload.success = Boolean(payload.ok);
  }
  return ContentService
    .createTextOutput(JSON.stringify(payload))
    .setMimeType(ContentService.MimeType.JSON);
}
