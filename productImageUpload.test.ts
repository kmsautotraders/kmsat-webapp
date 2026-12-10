import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import {
  buildProductImageFileName,
  sanitizeProductImageBaseId,
  validateProductImageDataUrl,
} from './productImageUploadHelpers.ts';

function assert(condition: unknown, message: string): void {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertEqual<T>(actual: T, expected: T, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}\n  Expected: ${String(expected)}\n  Actual:   ${String(actual)}`);
  }
}

function makeJpegDataUrl(): string {
  const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
  return `data:image/jpeg;base64,${bytes.toString('base64')}`;
}

function makePngDataUrl(): string {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  return `data:image/png;base64,${bytes.toString('base64')}`;
}

function makeWebpDataUrl(): string {
  const header = Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 ', 'latin1');
  return `data:image/webp;base64,${header.toString('base64')}`;
}

function runUploadHelperTests(): void {
  const jpgRes = validateProductImageDataUrl(makeJpegDataUrl());
  assert(jpgRes.ok, 'Accepts valid JPEG data URL');
  if (jpgRes.ok) {
    assertEqual(jpgRes.ext, 'jpg', 'JPEG maps to .jpg');
    assertEqual(jpgRes.mimeType, 'image/jpeg', 'JPEG keeps image/jpeg MIME');
  }

  const pngRes = validateProductImageDataUrl(makePngDataUrl());
  assert(pngRes.ok, 'Accepts valid PNG data URL');
  if (pngRes.ok) {
    assertEqual(pngRes.ext, 'png', 'PNG maps to .png');
  }

  const webpRes = validateProductImageDataUrl(makeWebpDataUrl());
  assert(webpRes.ok, 'Accepts valid WEBP data URL');
  if (webpRes.ok) {
    assertEqual(webpRes.ext, 'webp', 'WEBP maps to .webp');
  }

  const svgRejected = validateProductImageDataUrl(
    `data:image/svg+xml;base64,${Buffer.from('<svg></svg>').toString('base64')}`
  );
  assert(!svgRejected.ok, 'Rejects unsupported SVG format');

  const spoofedHeaderRejected = validateProductImageDataUrl(
    `data:image/jpeg;base64,${Buffer.from('<html>not-jpeg</html>').toString('base64')}`
  );
  assert(!spoofedHeaderRejected.ok, 'Rejects mismatched magic bytes claiming JPEG');

  assertEqual(sanitizeProductImageBaseId('../PRD 445/test?'), 'PRD_445_test', 'Sanitizes unsafe path characters');
  assertEqual(
    buildProductImageFileName({ productId: 'PRD-120', ext: 'webp' }),
    'PRD-120.webp',
    'Builds strict Product_ID-based Drive filename'
  );

  const fallbackName = buildProductImageFileName({ productId: '', ext: 'png' });
  assert(fallbackName.startsWith('part-') && fallbackName.endsWith('.png'), 'Falls back to safe UUID filename');

  console.log('PASS: Image magic-byte, MIME, and Product_ID filename helpers verified');
}

function gasHashPassword(password: string, salt: string): string {
  let digest = crypto.createHash('sha256').update(`${salt}:${password}`, 'utf8').digest();
  for (let i = 0; i < 1000; i++) {
    digest = crypto.createHash('sha256').update(digest).digest();
  }
  return digest.toString('base64');
}

function runAppsScriptDriveImageTests(): void {
  type CellValue = string | number | boolean;
  const header = [
    'Product_ID',
    'Product_Name',
    'SKU',
    'Category',
    'MRP',
    'Retail_Price',
    'Mechanic_Price',
    'Purchase_Price',
    'Current_Stock',
    'Minimum_Stock',
    'Status',
    'Image_URL',
  ];
  const rows: CellValue[][] = [header];
  for (let i = 1; i <= 445; i++) {
    rows.push([
      `PRD-${i}`,
      `KMS Part ${i}`,
      `KMS${String(i).padStart(4, '0')}`,
      i % 2 === 0 ? 'Brakes' : 'Engine',
      1400,
      1320,
      1190,
      1001,
      12,
      3,
      'ACTIVE',
      i === 42 ? '' : `https://cdn.example.com/kms-${i}.jpg`,
    ]);
  }

  const salt = 'salt-drive';
  const hash = gasHashPassword('owner-pass', salt);
  const sheets = new Map<string, CellValue[][]>([
    ['PRODUCTS', rows],
    [
      'USERS',
      [
        ['User_ID', 'Username', 'Full_Name', 'Phone', 'Role', 'Password_Hash', 'Salt', 'Active', 'Created_At'],
        ['USR-1', 'kmsautotraders', 'Owner', '9999999999', 'OWNER', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
        ['USR-2', 'mech1', 'Mech', '8888888888', 'MECHANIC', hash, salt, 'TRUE', '2026-01-01T00:00:00Z'],
      ],
    ],
  ]);

  const cacheMap = new Map<string, string>();
  const propsMap = new Map<string, string>([['TOKEN_SECRET', 'unit-test-hmac-secret']]);

  interface MockDriveFile {
    id: string;
    name: string;
    mimeType: string;
    bytesLen: number;
    trashed: boolean;
    access: string;
    permission: string;
  }
  const driveFolders = new Map<string, MockDriveFile[]>();
  let nextDriveFileSeq = 1;

  const makeFileIterator = (list: MockDriveFile[]) => {
    let idx = 0;
    return {
      hasNext: () => idx < list.length,
      next: () => {
        const f = list[idx++];
        return {
          getId: () => f.id,
          getName: () => f.name,
          setTrashed: (t: boolean) => {
            f.trashed = t;
          },
          setSharing: (access: string, permission: string) => {
            f.access = access;
            f.permission = permission;
          },
        };
      },
    };
  };

  const wrapFolder = (folderName: string) => ({
    getId: () => `DRV_FOLDER_${folderName}`,
    getName: () => folderName,
    getFilesByName: (name: string) => {
      const all = (driveFolders.get(folderName) || []).filter((f) => !f.trashed && f.name === name);
      return makeFileIterator(all);
    },
    createFile: (blob: { getName: () => string; getContentType: () => string; getBytes: () => number[] }) => {
      const files = driveFolders.get(folderName) || [];
      const rec: MockDriveFile = {
        id: `DRV_FILE_${nextDriveFileSeq++}`,
        name: blob.getName(),
        mimeType: blob.getContentType(),
        bytesLen: blob.getBytes().length,
        trashed: false,
        access: 'PRIVATE',
        permission: 'NONE',
      };
      files.push(rec);
      driveFolders.set(folderName, files);
      return {
        getId: () => rec.id,
        getName: () => rec.name,
        setTrashed: (t: boolean) => {
          rec.trashed = t;
        },
        setSharing: (access: string, permission: string) => {
          rec.access = access;
          rec.permission = permission;
        },
      };
    },
  });

  const wrapSheet = (name: string) => ({
    getName: () => name,
    getLastRow: () => (sheets.get(name) || []).length,
    getLastColumn: () => ((sheets.get(name) || [[]])[0] || []).length,
    getDataRange: () => ({
      getValues: () => (sheets.get(name) || []).map((r) => r.slice()),
    }),
    getRange: (row: number, col: number, numRows = 1, numCols = 1) => ({
      getValues: () => {
        const grid = sheets.get(name) || [];
        return Array.from({ length: numRows }, (_, r) =>
          Array.from({ length: numCols }, (__, c) => grid[row - 1 + r]?.[col - 1 + c] ?? '')
        );
      },
      setValue: (val: CellValue) => {
        const grid = sheets.get(name) || [];
        if (grid[row - 1]) {
          grid[row - 1][col - 1] = val;
        }
      },
      setValues: (vals: CellValue[][]) => {
        const grid = sheets.get(name) || [];
        vals.forEach((rVals, rOffset) => {
          const targetRow = grid[row - 1 + rOffset];
          if (targetRow) {
            rVals.forEach((v, cOffset) => {
              targetRow[col - 1 + cOffset] = v;
            });
          }
        });
      },
    }),
  });

  const sandbox: Record<string, unknown> = {
    console,
    Date,
    Math,
    Number,
    String,
    Boolean,
    Array,
    Object,
    JSON,
    isFinite,
    DriveApp: {
      Access: { ANYONE_WITH_LINK: 'ANYONE_WITH_LINK' },
      Permission: { VIEW: 'VIEW' },
      getFoldersByName: (name: string) => {
        const has = driveFolders.has(name);
        let consumed = false;
        return {
          hasNext: () => has && !consumed,
          next: () => {
            consumed = true;
            return wrapFolder(name);
          },
        };
      },
      createFolder: (name: string) => {
        if (!driveFolders.has(name)) {
          driveFolders.set(name, []);
        }
        return wrapFolder(name);
      },
    },
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ({
        getSheetByName: (n: string) => (sheets.has(n) ? wrapSheet(n) : null),
        insertSheet: () => wrapSheet('USERS'),
      }),
      flush: () => {},
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k: string) => cacheMap.get(k) ?? null,
        put: (k: string, v: string) => cacheMap.set(k, v),
        putAll: (m: Record<string, string>) => {
          for (const [k, v] of Object.entries(m)) cacheMap.set(k, v);
        },
        getAll: (keys: string[]) => {
          const out: Record<string, string> = {};
          for (const k of keys) if (cacheMap.has(k)) out[k] = cacheMap.get(k)!;
          return out;
        },
        remove: (k: string) => cacheMap.delete(k),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k: string) => propsMap.get(k) ?? null,
        setProperty: (k: string, v: string) => propsMap.set(k, v),
      }),
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg: string, input: string | number[]) => {
        const buf = Array.isArray(input)
          ? Buffer.from(input.map((b) => (b < 0 ? b + 256 : b)))
          : Buffer.from(String(input), 'utf8');
        return Array.from(crypto.createHash('sha256').update(buf).digest()).map((b) =>
          b > 127 ? b - 256 : b
        );
      },
      computeHmacSha256Signature: (input: string, key: string) =>
        Array.from(crypto.createHmac('sha256', key).update(input, 'utf8').digest()).map((b) =>
          b > 127 ? b - 256 : b
        ),
      base64Encode: (bytes: number[] | string) => {
        if (typeof bytes === 'string') return Buffer.from(bytes, 'utf8').toString('base64');
        return Buffer.from(bytes.map((b) => (b < 0 ? b + 256 : b))).toString('base64');
      },
      base64EncodeWebSafe: (bytes: number[] | string) => {
        const b =
          typeof bytes === 'string'
            ? Buffer.from(bytes, 'utf8')
            : Buffer.from(bytes.map((n) => (n < 0 ? n + 256 : n)));
        return b.toString('base64url');
      },
      base64Decode: (b64: string) =>
        Array.from(Buffer.from(b64, 'base64')).map((n) => (n > 127 ? n - 256 : n)),
      base64DecodeWebSafe: (input: string) =>
        Array.from(Buffer.from(input, 'base64url')).map((n) => (n > 127 ? n - 256 : n)),
      newBlob: (bytes: number[], mimeType = 'application/octet-stream', name = 'blob') => ({
        getBytes: () => bytes,
        getContentType: () => mimeType,
        getName: () => name,
        getDataAsString: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      }),
      getUuid: () => crypto.randomUUID(),
    },
    LockService: {
      getScriptLock: () => ({ waitLock: () => {}, tryLock: () => true, releaseLock: () => {} }),
    },
    ContentService: {
      MimeType: { JSON: 'JSON' },
      createTextOutput: (txt: string) => ({
        _text: txt,
        setMimeType: function () {
          return this;
        },
        getContent: function () {
          return this._text;
        },
      }),
    },
  };

  vm.createContext(sandbox);
  const codeGs = fs.readFileSync(path.join(process.cwd(), 'google-apps-script/Code.gs'), 'utf8');
  vm.runInContext(codeGs, sandbox);

  const callAction = (payload: Record<string, unknown>) => {
    const fn = sandbox.doPost as (e: { postData: { contents: string } }) => { getContent: () => string };
    return JSON.parse(fn({ postData: { contents: JSON.stringify(payload) } }).getContent());
  };

  const ownerLogin = callAction({ action: 'login', username: 'kmsautotraders', password: 'owner-pass', expectedRole: 'OWNER' });
  assert(ownerLogin.ok, 'Owner logs into Apps Script cleanly');
  const ownerToken = String(ownerLogin.token);

  const mechLogin = callAction({ action: 'login', username: 'mech1', password: 'owner-pass', expectedRole: 'MECHANIC' });
  assert(mechLogin.ok, 'Mechanic logs into Apps Script cleanly');
  const mechToken = String(mechLogin.token);

  // Unauthorized mechanic upload must be rejected
  const deniedUpload = callAction({
    action: 'uploadProductImage',
    token: mechToken,
    productId: 'PRD-42',
    mimeType: 'image/jpeg',
    imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0]).toString('base64'),
  });
  assertEqual(deniedUpload.ok, false, 'Mechanic token must be blocked from uploading product images');

  // Upload JPG photo for PRD-42 -> auto-creates KMS_PRODUCT_IMAGES & updates ONLY row 42
  const firstUpload = callAction({
    action: 'uploadProductImage',
    token: ownerToken,
    productId: 'PRD-42',
    sku: 'KMS0042',
    mimeType: 'image/jpeg',
    imageBase64: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]).toString('base64'),
    updateSheet: true,
  });
  assert(firstUpload.ok, `First upload succeeded: ${firstUpload.error || ''}`);
  assertEqual(firstUpload.folderName, 'KMS_PRODUCT_IMAGES', 'Uses KMS_PRODUCT_IMAGES folder');
  assertEqual(firstUpload.fileName, 'PRD-42.jpg', 'Names file using Product_ID');
  assertEqual(firstUpload.sheetUpdated, true, 'Updates PRODUCTS sheet row');
  assert(firstUpload.imageUrl.includes('https://drive.google.com/thumbnail?id=DRV_FILE_1'), 'Returns permanent Drive thumbnail URL');

  const activeFilesAfterFirst = (driveFolders.get('KMS_PRODUCT_IMAGES') || []).filter((f) => !f.trashed);
  assertEqual(activeFilesAfterFirst.length, 1, 'One active Drive file created');
  assertEqual(activeFilesAfterFirst[0].access, 'ANYONE_WITH_LINK', 'Drive sharing is ANYONE_WITH_LINK');
  assertEqual(activeFilesAfterFirst[0].permission, 'VIEW', 'Drive permission is VIEW');

  // Verify 445 records preserved and prices/stock untouched
  assertEqual(rows.length - 1, 445, 'Preserves all 445 rows without duplicates');
  assertEqual(rows[42][11], firstUpload.imageUrl, 'Row 42 Image_URL updated cleanly');
  assertEqual(rows[42][4], 1400, 'Preserves MRP');
  assertEqual(rows[42][5], 1320, 'Preserves Retail_Price');
  assertEqual(rows[42][6], 1190, 'Preserves Mechanic_Price');
  assertEqual(rows[42][7], 1001, 'Preserves Purchase_Price');
  assertEqual(rows[42][8], 12, 'Preserves Current_Stock');
  assertEqual(rows[43][11], 'https://cdn.example.com/kms-43.jpg', 'Adjacent product row Image_URL untouched');

  // Replace PRD-42 with PNG photo -> trashes PRD-42.jpg and writes PRD-42.png
  const secondUpload = callAction({
    action: 'uploadProductImage',
    token: ownerToken,
    productId: 'PRD-42',
    sku: 'KMS0042',
    mimeType: 'image/png',
    imageBase64: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]).toString('base64'),
    updateSheet: true,
  });
  assert(secondUpload.ok, 'Replacing photo with PNG succeeds');
  assertEqual(secondUpload.fileName, 'PRD-42.png', 'Uses updated extension with same Product_ID');
  assert(secondUpload.imageUrl !== firstUpload.imageUrl, 'New Drive file produces updated Drive URL');
  const activeFilesAfterReplace = (driveFolders.get('KMS_PRODUCT_IMAGES') || []).filter((f) => !f.trashed);
  assertEqual(activeFilesAfterReplace.length, 1, 'Trashes prior Product_ID extension variant on replace');
  assertEqual(activeFilesAfterReplace[0].name, 'PRD-42.png', 'Only the replacement Drive file remains active');
  assertEqual(rows.length - 1, 445, 'Still preserves exact 445 rows after photo replace');

  // Verify all 3 catalogs immediately receive updated image URL & keep Purchase_Price strip rules
  const custCatalog = callAction({ action: 'getCustomerProducts', query: 'KMS0042' });
  assert(custCatalog.ok, 'Customer catalog succeeds');
  const custItem = custCatalog.products.find((p: { productId: string }) => p.productId === 'PRD-42');
  assertEqual(custItem.imageUrl, secondUpload.imageUrl, 'Customer feed immediately serves replacement Drive image URL');
  assertEqual('purchasePrice' in custItem, false, 'Customer feed excludes Purchase_Price');
  assertEqual('mechanicPrice' in custItem, false, 'Customer feed excludes Mechanic_Price');

  const mechCatalog = callAction({ action: 'getMechanicProducts', token: mechToken, query: 'KMS0042' });
  assert(mechCatalog.ok, 'Mechanic catalog succeeds');
  const mechItem = mechCatalog.products.find((p: { productId: string }) => p.productId === 'PRD-42');
  assertEqual(mechItem.imageUrl, secondUpload.imageUrl, 'Mechanic feed immediately serves replacement Drive image URL');
  assertEqual('purchasePrice' in mechItem, false, 'Mechanic feed excludes Purchase_Price');

  const ownerCatalog = callAction({ action: 'getOwnerProducts', token: ownerToken, page: 1, limit: 100 });
  assert(ownerCatalog.ok, 'Owner catalog succeeds');
  const ownerItem = ownerCatalog.products.find((p: { Product_ID: string }) => p.Product_ID === 'PRD-42');
  assertEqual(ownerItem.Image_URL, secondUpload.imageUrl, 'Owner feed immediately serves replacement Drive image URL');
  assertEqual(ownerItem.Purchase_Price, 1001, 'Owner feed preserves Purchase_Price');
  assertEqual(ownerItem.Mechanic_Price, 1190, 'Owner feed preserves Mechanic_Price');

  console.log('PASS: Apps Script Drive KMS_PRODUCT_IMAGES upload, replace, 445-row preservation & 3-portal image refresh verified');
}

function runCodeWiringChecks(): void {
  const serverSrc = fs.readFileSync(path.join(process.cwd(), 'server.ts'), 'utf8');
  assert(serverSrc.includes("app.post('/api/owner/upload-image'"), 'server.ts defines owner upload-image endpoint');
  assert(serverSrc.includes("action: 'uploadProductImage'"), 'server.ts forwards permanent uploads to Apps Script Drive endpoint');
  assert(serverSrc.includes('sheetsAuthRequired: true'), 'server.ts refuses silent ephemeral uploads when Apps Script auth is inactive');

  const ownerViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/OwnerView.tsx'), 'utf8');
  assert(ownerViewSrc.includes('Upload Photo') && ownerViewSrc.includes('Change Photo'), 'OwnerView includes Upload Photo & Change Photo buttons');
  assert(ownerViewSrc.includes('capture="environment"'), 'OwnerView includes camera capture input');
  assert(ownerViewSrc.includes('Preview Before Saving'), 'OwnerView previews compressed photo before saving');

  const thumbSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/ProductThumb.tsx'), 'utf8');
  assert(thumbSrc.includes('getProductImageCandidates') && thumbSrc.includes('lh3.googleusercontent.com'), 'ProductThumb supports multi-endpoint Drive fallback');

  const custViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/CustomerView.tsx'), 'utf8');
  assert(custViewSrc.includes("params.set('refresh', '1')"), 'CustomerView supports cache-bypass catalog refresh');

  const mechViewSrc = fs.readFileSync(path.join(process.cwd(), 'src/components/MechanicView.tsx'), 'utf8');
  assert(mechViewSrc.includes("params.set('refresh', '1')"), 'MechanicView supports cache-bypass catalog refresh');

  const manifestSrc = fs.readFileSync(path.join(process.cwd(), 'android-kotlin/app/src/main/AndroidManifest.xml'), 'utf8');
  assert(manifestSrc.includes('androidx.core.content.FileProvider'), 'AndroidManifest configures FileProvider for camera capture');

  const filePathsSrc = fs.readFileSync(path.join(process.cwd(), 'android-kotlin/app/src/main/res/xml/file_paths.xml'), 'utf8');
  assert(filePathsSrc.includes('camera_images'), 'Android file_paths.xml defines camera_images path');

  const androidHelperSrc = fs.readFileSync(
    path.join(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/data/ProductImageHelper.kt'),
    'utf8'
  );
  assert(androidHelperSrc.includes('prepareCompressedImage') && androidHelperSrc.includes('ExifInterface'), 'Android ProductImageHelper handles compression, EXIF rotation & formats');

  const androidOwnerSrc = fs.readFileSync(
    path.join(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/OwnerDashboardScreen.kt'),
    'utf8'
  );
  assert(androidOwnerSrc.includes('OwnerPhotoUploadDialog') && androidOwnerSrc.includes('TakePicture') && androidOwnerSrc.includes('GetContent'), 'Android OwnerDashboardScreen implements camera, gallery, preview & upload buttons');

  const androidCustSrc = fs.readFileSync(
    path.join(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/CustomerCatalogScreen.kt'),
    'utf8'
  );
  assert(androidCustSrc.includes('ProductThumbImage') && androidCustSrc.includes('bypassCache'), 'Android CustomerCatalogScreen uses ProductThumbImage and cache-bypass refresh');

  const androidMechSrc = fs.readFileSync(
    path.join(process.cwd(), 'android-kotlin/app/src/main/java/com/kmsautotraders/app/ui/screens/MechanicCatalogScreen.kt'),
    'utf8'
  );
  assert(androidMechSrc.includes('ProductThumbImage') && androidMechSrc.includes('bypassCache'), 'Android MechanicCatalogScreen uses ProductThumbImage and cache-bypass refresh');

  console.log('PASS: Web, backend, and Android photo upload & refresh wiring checks passed');
}

runUploadHelperTests();
runAppsScriptDriveImageTests();
runCodeWiringChecks();
