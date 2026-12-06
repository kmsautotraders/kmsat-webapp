import assert from 'node:assert/strict';
import {
  buildInventoryCsv,
  escapeCsvField,
  formatInventoryCsvFilename,
  INVENTORY_CSV_HEADERS,
  sanitizeCsvString,
} from './src/utils/inventoryCsv';
import type { OwnerProduct } from './src/types';

function runTests() {
  // 1. Formula injection neutralization
  assert.equal(sanitizeCsvString('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeCsvString('+1+1'), "'+1+1");
  assert.equal(sanitizeCsvString('-cmd'), "'-cmd");
  assert.equal(sanitizeCsvString('@SUM(1,1)'), "'@SUM(1,1)");
  assert.equal(sanitizeCsvString('Normal Part Name'), 'Normal Part Name');

  // 2. RFC 4180 quoting
  assert.equal(escapeCsvField('Brake Shoe, "Front"'), '"Brake Shoe, ""Front"""');
  assert.equal(escapeCsvField('Line1\nLine2'), '"Line1\nLine2"');

  // 3. Full inventory CSV generation
  const sampleProducts: OwnerProduct[] = [
    {
      Product_ID: 'PRD-001',
      Product_Name: 'BAJAJ CT-100 / PLTN Throttle Cable',
      SKU: 'SKB0366',
      Category: 'ACCELATER CABLE',
      Brand: 'Bajaj',
      MRP: 174,
      Retail_Price: 161,
      Mechanic_Price: 157,
      Purchase_Price: 96,
      Current_Stock: 4,
      Minimum_Stock: 1,
      Status: 'ACTIVE',
      Zoho_Item_ID: '12345',
      Image_URL: 'https://example.com/cable.jpg',
    },
    {
      Product_ID: 'PRD-002',
      Product_Name: 'Clutch Plate, "Heavy Duty"',
      SKU: 'CP-100',
      Category: 'Engine',
      MRP: 450,
      Retail_Price: 410,
      Mechanic_Price: 380,
      Purchase_Price: 290,
      Current_Stock: 10,
      Minimum_Stock: 2,
      Status: 'INACTIVE',
    },
  ];

  const csv = buildInventoryCsv(sampleProducts);
  assert.ok(csv.startsWith('\uFEFF'), 'CSV should start with UTF-8 BOM for Excel compatibility');

  const lines = csv.slice(1).trimEnd().split('\r\n');
  assert.equal(lines.length, 3);
  assert.equal(lines[0], INVENTORY_CSV_HEADERS.join(','));
  assert.equal(
    lines[1],
    'PRD-001,SKB0366,BAJAJ CT-100 / PLTN Throttle Cable,ACCELATER CABLE,Bajaj,96,157,161,174,4,1,384,644,ACTIVE,12345,https://example.com/cable.jpg'
  );
  assert.equal(
    lines[2],
    'PRD-002,CP-100,"Clutch Plate, ""Heavy Duty""",Engine,,290,380,410,450,10,2,2900,4100,INACTIVE,,'
  );

  // 4. Filename formatting
  const filename = formatInventoryCsvFilename(new Date(2026, 11, 6));
  assert.equal(filename, 'KMS_Inventory_2026-12-06.csv');

  console.log('inventoryCsv.test.ts: All assertions passed.');
}

runTests();
