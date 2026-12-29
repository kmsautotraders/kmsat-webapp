import {
  boolean,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

const softDeleteColumns = {
  isDeleted: boolean('is_deleted').notNull().default(false),
  deletedAt: text('deleted_at'),
  deletedBy: text('deleted_by'),
  deletionReason: text('deletion_reason'),
};

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  firebaseUid: text('firebase_uid').unique(),
  userId: text('user_id').notNull().unique(),
  username: text('username').notNull().unique(),
  fullName: text('full_name').notNull(),
  role: text('role').notNull(), // OWNER | ADMIN | STAFF | MECHANIC | CUSTOMER
  email: text('email').default(''),
  phone: text('phone').default(''),
  customerCode: text('customer_code'),
  staffCode: text('staff_code'),
  vehicleModel: text('vehicle_model'),
  address: text('address').default(''),
  joiningDate: text('joining_date'),
  designation: text('designation').default(''),
  passwordHash: text('password_hash'),
  salt: text('salt'),
  sessionVersion: integer('session_version').notNull().default(1),
  passwordChangedAt: text('password_changed_at'),
  lastLoginAt: text('last_login_at'),
  updatedBy: text('updated_by'),
  active: boolean('active').notNull().default(true),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const products = pgTable('products', {
  productId: text('product_id').primaryKey(),
  sku: text('sku').notNull(),
  productName: text('product_name').notNull(),
  category: text('category').notNull().default('General'),
  brand: text('brand').default(''),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
  retailPrice: numeric('retail_price', { precision: 12, scale: 2 }).notNull().default('0'),
  mechanicPrice: numeric('mechanic_price', { precision: 12, scale: 2 }).notNull().default('0'),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull().default('0'),
  currentStock: integer('current_stock').notNull().default(0),
  minimumStock: integer('minimum_stock').notNull().default(0),
  status: text('status').notNull().default('ACTIVE'),
  imageUrl: text('image_url').default(''),
  hsnCode: text('hsn_code').default(''),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  pricingVersion: integer('pricing_version').notNull().default(1),
  lastPriceUpdatedAt: timestamp('last_price_updated_at').defaultNow(),
  ...softDeleteColumns,
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const purchases = pgTable('purchases', {
  purchaseId: text('purchase_id').primaryKey(),
  date: text('date').notNull(),
  invoiceNo: text('invoice_no').default(''),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  quantity: integer('quantity').notNull(),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull().default('0'),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  supplier: text('supplier').default(''),
  brand: text('brand').default(''),
  notes: text('notes').default(''),
  createdBy: text('created_by').default(''),
  updatedBy: text('updated_by'),
  rawRecord: jsonb('raw_record'),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const purchaseItems = pgTable('purchase_items', {
  purchaseItemId: text('purchase_item_id').primaryKey(),
  purchaseId: text('purchase_id')
    .notNull()
    .references(() => purchases.purchaseId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  quantity: integer('quantity').notNull(),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).notNull().default('0'),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
  serialNumbers: jsonb('serial_numbers'),
  ...softDeleteColumns,
});

export const sales = pgTable('sales', {
  saleId: text('sale_id').primaryKey(),
  invoiceNumber: text('invoice_number').notNull(),
  date: text('date').notNull(),
  buyerUserId: text('buyer_user_id').references(() => users.userId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  customerName: text('customer_name').default(''),
  customerPhone: text('customer_phone').default(''),
  customerCode: text('customer_code'),
  buyerType: text('buyer_type').notNull().default('CUSTOMER'), // CUSTOMER | MECHANIC
  paymentMode: text('payment_mode').notNull().default('CASH'), // CASH | UPI | CREDIT | BANK | CARD
  creditStatus: text('credit_status'), // PENDING | PAID
  creditPaidAt: text('credit_paid_at'),
  creditSettledMode: text('credit_settled_mode'),
  isGstInvoice: boolean('is_gst_invoice').notNull().default(false),
  gstNumber: text('gst_number').default(''),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  manualDiscountAmount: numeric('manual_discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  outstandingBalance: numeric('outstanding_balance', { precision: 12, scale: 2 }).notNull().default('0'),
  status: text('status').notNull().default('FINALIZED'), // DRAFT | FINALIZED | CANCELLED
  pointsEarned: numeric('points_earned', { precision: 12, scale: 2 }).notNull().default('0'),
  pointsRedeemed: numeric('points_redeemed', { precision: 12, scale: 2 }).notNull().default('0'),
  createdBy: text('created_by').default(''),
  updatedBy: text('updated_by'),
  staffUserId: text('staff_user_id').references(() => users.userId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  staffCode: text('staff_code'),
  staffName: text('staff_name'),
  idempotencyKey: text('idempotency_key'),
  rawRecord: jsonb('raw_record'),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const saleItems = pgTable('sale_items', {
  saleItemId: text('sale_item_id').primaryKey(),
  saleId: text('sale_id')
    .notNull()
    .references(() => sales.saleId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  quantity: integer('quantity').notNull(),
  unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull().default('0'),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  lineTotal: numeric('line_total', { precision: 12, scale: 2 }).notNull().default('0'),
  serialNumbers: jsonb('serial_numbers'),
  warrantyMonths: integer('warranty_months'),
  warrantyStartDate: text('warranty_start_date'),
  warrantyExpiryDate: text('warranty_expiry_date'),
  ...softDeleteColumns,
});

export const stockMovements = pgTable('stock_movements', {
  movementId: text('movement_id').primaryKey(),
  date: text('date').notNull(),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  movementType: text('movement_type').notNull(),
  quantityChange: integer('quantity_change').notNull(),
  stockBefore: integer('stock_before').notNull().default(0),
  stockAfter: integer('stock_after').notNull().default(0),
  referenceId: text('reference_id').default(''),
  notes: text('notes').default(''),
  createdBy: text('created_by').default(''),
  ...softDeleteColumns,
});

export const batterySerials = pgTable('battery_serials', {
  serialRecordId: text('serial_record_id').primaryKey(),
  serialNumber: text('serial_number').notNull().unique(),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  brand: text('brand').default(''),
  purchaseId: text('purchase_id').references(() => purchases.purchaseId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  purchaseInvoiceNumber: text('purchase_invoice_number'),
  purchaseDate: text('purchase_date'),
  supplier: text('supplier'),
  purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }),
  saleId: text('sale_id').references(() => sales.saleId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  invoiceNumber: text('invoice_number'),
  customerName: text('customer_name'),
  customerPhone: text('customer_phone'),
  warrantyMonths: integer('warranty_months').default(0),
  warrantyStartDate: text('warranty_start_date'),
  warrantyEndDate: text('warranty_end_date'),
  notes: text('notes'),
  status: text('status').notNull().default('IN_STOCK'),
  rawRecord: jsonb('raw_record'),
  ...softDeleteColumns,
  createdAt: text('created_at'),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const batterySerialAudit = pgTable('battery_serial_audit', {
  auditId: text('audit_id').primaryKey(),
  serialId: text('serial_id').default(''),
  serialNumber: text('serial_number').notNull(),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  sku: text('sku').default(''),
  action: text('action').notNull(),
  statusBefore: text('status_before').default(''),
  statusAfter: text('status_after').default(''),
  referenceId: text('reference_id').default(''),
  invoiceNo: text('invoice_no'),
  partyName: text('party_name'),
  partyMobile: text('party_mobile'),
  actor: text('actor').default(''),
  timestamp: text('timestamp').notNull(),
  details: jsonb('details'),
});

export const orders = pgTable('orders', {
  orderId: text('order_id').primaryKey(),
  orderNo: text('order_no'),
  date: text('date').notNull(),
  sourceRole: text('source_role').notNull(),
  customerName: text('customer_name').default(''),
  contactPhone: text('contact_phone').default(''),
  customerCode: text('customer_code'),
  buyerUserId: text('buyer_user_id').references(() => users.userId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  staffUserId: text('staff_user_id').references(() => users.userId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  staffCode: text('staff_code'),
  staffName: text('staff_name'),
  status: text('status').notNull().default('NEW'),
  totalQuantity: integer('total_quantity').default(0),
  subtotalAmount: numeric('subtotal_amount', { precision: 12, scale: 2 }).default('0'),
  gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).default('0'),
  gstEnabled: boolean('gst_enabled').default(false),
  totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  notes: text('notes').default(''),
  items: jsonb('items'),
  idempotencyKey: text('idempotency_key'),
  ...softDeleteColumns,
  updatedAt: timestamp('updated_at').defaultNow(),
  createdAt: timestamp('created_at').defaultNow(),
});

export const payments = pgTable('payments', {
  paymentId: text('payment_id').primaryKey(),
  paymentType: text('payment_type').notNull(), // SALE_RECEIPT | CREDIT_SETTLEMENT | PURCHASE_PAYMENT | REFUND
  saleId: text('sale_id').references(() => sales.saleId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  purchaseId: text('purchase_id').references(() => purchases.purchaseId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  customerUserId: text('customer_user_id').references(() => users.userId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  partyName: text('party_name').default(''),
  paymentMode: text('payment_mode').notNull().default('CASH'),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull().default('0'),
  paymentDate: text('payment_date').notNull(),
  referenceNo: text('reference_no').default(''),
  status: text('status').notNull().default('COMPLETED'), // COMPLETED | PENDING | REVERSED | VOIDED
  notes: text('notes').default(''),
  createdBy: text('created_by').default(''),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const gstRecords = pgTable('gst_records', {
  gstRecordId: text('gst_record_id').primaryKey(),
  recordType: text('record_type').notNull(), // OUTPUT_SALE | INPUT_PURCHASE | CREDIT_NOTE
  saleId: text('sale_id').references(() => sales.saleId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  purchaseId: text('purchase_id').references(() => purchases.purchaseId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  invoiceNumber: text('invoice_number').notNull(),
  invoiceDate: text('invoice_date').notNull(),
  partyName: text('party_name').default(''),
  gstNumber: text('gst_number').default(''),
  taxableAmount: numeric('taxable_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  gstRate: numeric('gst_rate', { precision: 5, scale: 2 }).notNull().default('0'),
  cgstAmount: numeric('cgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  sgstAmount: numeric('sgst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  igstAmount: numeric('igst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalGstAmount: numeric('total_gst_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalInvoiceAmount: numeric('total_invoice_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  status: text('status').notNull().default('ACTIVE'), // ACTIVE | CANCELLED | ADJUSTED
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const settings = pgTable('settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const visitorEvents = pgTable('visitor_events', {
  eventId: text('event_id').primaryKey(),
  timestamp: text('timestamp').notNull(),
  path: text('path').notNull(),
  productId: text('product_id'),
  productName: text('product_name'),
  trafficSource: text('traffic_source').notNull().default('Direct'),
  deviceType: text('device_type').notNull().default('Desktop'),
  country: text('country').default(''),
  city: text('city').default(''),
  isReturning: boolean('is_returning').notNull().default(false),
  visitorHash: text('visitor_hash').notNull(),
});

export const visitorLeads = pgTable('visitor_leads', {
  leadId: text('lead_id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  mobile: text('mobile').default(''),
  marketingConsent: boolean('marketing_consent').notNull().default(false),
  subscriptionStatus: text('subscription_status').notNull().default('NO_CONSENT'),
  dateRegistered: text('date_registered').notNull(),
  unsubscribeDate: text('unsubscribe_date'),
  consentUpdatedAt: text('consent_updated_at'),
  unsubscribeTokenHash: text('unsubscribe_token_hash'),
  unsubscribeTokenExpiresAt: text('unsubscribe_token_expires_at'),
  ...softDeleteColumns,
});

export const leadConsentAudit = pgTable('lead_consent_audit', {
  auditId: text('audit_id').primaryKey(),
  leadId: text('lead_id')
    .notNull()
    .references(() => visitorLeads.leadId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  email: text('email').notNull(),
  action: text('action').notNull(),
  previousConsent: boolean('previous_consent'),
  newConsent: boolean('new_consent').notNull(),
  previousStatus: text('previous_status'),
  newStatus: text('new_status').notNull(),
  actor: text('actor').notNull(),
  timestamp: text('timestamp').notNull(),
  note: text('note'),
});

export const customerEnquiries = pgTable('customer_enquiries', {
  enquiryId: text('enquiry_id').primaryKey(),
  customerName: text('customer_name').notNull(),
  businessName: text('business_name').default(''),
  email: text('email').notNull(),
  mobile: text('mobile').notNull(),
  requirement: text('requirement').notNull(),
  message: text('message').default(''),
  status: text('status').notNull().default('NEW'),
  date: text('date').notNull(),
  idempotencyKey: text('idempotency_key'),
  updatedAt: text('updated_at'),
  ...softDeleteColumns,
});

export const pricingSettings = pgTable('pricing_settings', {
  id: text('id').primaryKey(), // 'default'
  defaultRetailMarginPct: numeric('default_retail_margin_pct', { precision: 6, scale: 2 }).notNull().default('25'),
  defaultMechanicMarginPct: numeric('default_mechanic_margin_pct', { precision: 6, scale: 2 }).notNull().default('15'),
  minMarginFloorPct: numeric('min_margin_floor_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  autoCalcEnabled: boolean('auto_calc_enabled').notNull().default(true),
  ownerApprovalRequired: boolean('owner_approval_required').notNull().default(true),
  currencyPrecision: integer('currency_precision').notNull().default(2),
  roundOffMode: text('round_off_mode').notNull().default('NONE'),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const pricingCategoryMargins = pgTable('pricing_category_margins', {
  categoryKey: text('category_key').primaryKey(),
  category: text('category').notNull(),
  retailMarginPct: numeric('retail_margin_pct', { precision: 6, scale: 2 }).notNull(),
  mechanicMarginPct: numeric('mechanic_margin_pct', { precision: 6, scale: 2 }).notNull(),
  calculationMode: text('calculation_mode').notNull().default('PERCENTAGE_MARGIN'),
  enabled: boolean('enabled').notNull().default(true),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const pricingBrandMargins = pgTable('pricing_brand_margins', {
  brandKey: text('brand_key').primaryKey(),
  brand: text('brand').notNull(),
  retailMarginPct: numeric('retail_margin_pct', { precision: 6, scale: 2 }).notNull(),
  mechanicMarginPct: numeric('mechanic_margin_pct', { precision: 6, scale: 2 }).notNull(),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const pricingProductMargins = pgTable('pricing_product_margins', {
  productId: text('product_id')
    .primaryKey()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  sku: text('sku').default(''),
  productName: text('product_name').default(''),
  retailMarginPct: numeric('retail_margin_pct', { precision: 6, scale: 2 }).notNull(),
  mechanicMarginPct: numeric('mechanic_margin_pct', { precision: 6, scale: 2 }).notNull(),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const priceUpdateBatches = pgTable('price_update_batches', {
  batchId: text('batch_id').primaryKey(),
  pricingVersion: integer('pricing_version').notNull().default(1),
  updateType: text('update_type').notNull(),
  status: text('status').notNull().default('COMPLETED'),
  sheetsSyncStatus: text('sheets_sync_status').notNull().default('SYNCED'),
  performedBy: text('performed_by').notNull(),
  totalSelected: integer('total_selected').notNull().default(0),
  updatedCount: integer('updated_count').notNull().default(0),
  failedCount: integer('failed_count').notNull().default(0),
  skippedCount: integer('skipped_count').notNull().default(0),
  validationErrorCount: integer('validation_error_count').notNull().default(0),
  failedProductIds: jsonb('failed_product_ids'),
  lastSyncAttemptAt: text('last_sync_attempt_at'),
  driveBackupUrl: text('drive_backup_url').default(''),
  localBackupFile: text('local_backup_file').default(''),
  backupRecords: jsonb('backup_records'),
  notes: text('notes').default(''),
  rolledBackAt: text('rolled_back_at'),
  rolledBackBy: text('rolled_back_by'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const pricingVersions = pgTable('pricing_versions', {
  version: integer('version').primaryKey(),
  batchId: text('batch_id').notNull(),
  publishedBy: text('published_by').notNull(),
  publishedAt: text('published_at').notNull(),
  updatedCount: integer('updated_count').notNull().default(0),
  sheetsSyncStatus: text('sheets_sync_status').notNull().default('PENDING'),
  failedCount: integer('failed_count').notNull().default(0),
  notes: text('notes').default(''),
});

export const priceHistoryAudit = pgTable('price_history_audit', {
  historyId: text('history_id').primaryKey(),
  batchId: text('batch_id').default(''),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  sku: text('sku').default(''),
  brand: text('brand').default(''),
  previousPurchasePrice: numeric('previous_purchase_price', { precision: 12, scale: 2 }).notNull().default('0'),
  purchasePriceUsed: numeric('purchase_price_used', { precision: 12, scale: 2 }).notNull().default('0'),
  mrp: numeric('mrp', { precision: 12, scale: 2 }).notNull().default('0'),
  previousRetailPrice: numeric('previous_retail_price', { precision: 12, scale: 2 }).notNull().default('0'),
  newRetailPrice: numeric('new_retail_price', { precision: 12, scale: 2 }).notNull().default('0'),
  previousMechanicPrice: numeric('previous_mechanic_price', { precision: 12, scale: 2 }).notNull().default('0'),
  newMechanicPrice: numeric('new_mechanic_price', { precision: 12, scale: 2 }).notNull().default('0'),
  retailMarginPct: numeric('retail_margin_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  mechanicMarginPct: numeric('mechanic_margin_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  marginSource: text('margin_source').default('GLOBAL'),
  updateType: text('update_type').notNull(),
  updatedBy: text('updated_by').notNull(),
  approvalDate: text('approval_date').notNull(),
  approvalStatus: text('approval_status').notNull(),
  sheetsSyncStatus: text('sheets_sync_status').notNull(),
  errorDetails: text('error_details').default(''),
});

export const mechanicLoyaltySettings = pgTable('mechanic_loyalty_settings', {
  id: text('id').primaryKey(), // 'default'
  enabled: boolean('enabled').notNull().default(true),
  allowWalletWithInvoiceDiscount: boolean('allow_wallet_with_invoice_discount').notNull().default(true),
  requireMinMarginProtection: boolean('require_min_margin_protection').notNull().default(true),
  minMarginFloorPct: numeric('min_margin_floor_pct', { precision: 6, scale: 2 }).notNull().default('2'),
  defaultRewardExpiryDays: integer('default_reward_expiry_days').notNull().default(90),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mechanicLoyaltySlabs = pgTable('mechanic_loyalty_slabs', {
  slabId: text('slab_id').primaryKey(),
  label: text('label').notNull(),
  minPurchase: numeric('min_purchase', { precision: 12, scale: 2 }).notNull(),
  maxPurchase: numeric('max_purchase', { precision: 12, scale: 2 }),
  invoiceDiscountPct: numeric('invoice_discount_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  monthEndRewardPct: numeric('month_end_reward_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  effectiveDate: text('effective_date').notNull(),
  rewardExpiryDays: integer('reward_expiry_days').notNull().default(90),
  enabled: boolean('enabled').notNull().default(true),
  updatedBy: text('updated_by').default(''),
  ...softDeleteColumns,
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mechanicMonthlySummaries = pgTable('mechanic_monthly_summaries', {
  summaryKey: text('summary_key').primaryKey(), // `${mechanicUserId}:${monthKey}`
  monthKey: text('month_key').notNull(),
  mechanicUserId: text('mechanic_user_id')
    .notNull()
    .references(() => users.userId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  mechanicName: text('mechanic_name').notNull(),
  totalNetPurchases: numeric('total_net_purchases', { precision: 12, scale: 2 }).notNull().default('0'),
  invoiceCount: integer('invoice_count').notNull().default(0),
  totalInvoiceDiscounts: numeric('total_invoice_discounts', { precision: 12, scale: 2 }).notNull().default('0'),
  eligibleSlabId: text('eligible_slab_id').default(''),
  eligibleSlabLabel: text('eligible_slab_label').default(''),
  invoiceDiscountPct: numeric('invoice_discount_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  monthEndRewardPct: numeric('month_end_reward_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  estimatedRewardAmount: numeric('estimated_reward_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  approvalStatus: text('approval_status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED | SETTLED
  settlementMethod: text('settlement_method').default(''),
  approvedBy: text('approved_by').default(''),
  approvedAt: text('approved_at'),
  settledAt: text('settled_at'),
  notes: text('notes').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const mechanicInvoiceDiscounts = pgTable('mechanic_invoice_discounts', {
  discountId: text('discount_id').primaryKey(),
  saleId: text('sale_id')
    .notNull()
    .unique()
    .references(() => sales.saleId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  invoiceNo: text('invoice_no').notNull(),
  mechanicUserId: text('mechanic_user_id')
    .notNull()
    .references(() => users.userId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  monthKey: text('month_key').notNull(),
  grossAmount: numeric('gross_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  discountPct: numeric('discount_pct', { precision: 6, scale: 2 }).notNull().default('0'),
  discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  walletRedeemedAmount: numeric('wallet_redeemed_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  netAmount: numeric('net_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  slabId: text('slab_id').default(''),
  slabLabel: text('slab_label').default(''),
  status: text('status').notNull().default('APPLIED'), // APPLIED | REVERSED
  createdAt: text('created_at').notNull(),
});

export const mechanicRewardLedger = pgTable('mechanic_reward_ledger', {
  ledgerId: text('ledger_id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  mechanicUserId: text('mechanic_user_id')
    .notNull()
    .references(() => users.userId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  monthKey: text('month_key').default(''),
  entryType: text('entry_type').notNull(), // MONTHLY_REWARD_CREDIT | WALLET_REDEMPTION | MANUAL_ADJUSTMENT | CREDIT_NOTE | EXPIRY
  direction: text('direction').notNull(), // CREDIT | DEBIT
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull().default('0'),
  balanceBefore: numeric('balance_before', { precision: 12, scale: 2 }).notNull().default('0'),
  balanceAfter: numeric('balance_after', { precision: 12, scale: 2 }).notNull().default('0'),
  referenceId: text('reference_id').default(''),
  expiresAt: text('expires_at'),
  status: text('status').notNull().default('COMPLETED'), // COMPLETED | PENDING_APPROVAL | REJECTED
  notes: text('notes').default(''),
  createdBy: text('created_by').default(''),
  approvedBy: text('approved_by').default(''),
  createdAt: text('created_at').notNull(),
});

export const mechanicRewardSettlements = pgTable('mechanic_reward_settlements', {
  settlementId: text('settlement_id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  monthKey: text('month_key').notNull(),
  mechanicUserId: text('mechanic_user_id')
    .notNull()
    .references(() => users.userId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  settlementMethod: text('settlement_method').notNull(), // WALLET_CREDIT | CREDIT_NOTE
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull().default('0'),
  creditNoteNumber: text('credit_note_number').default(''),
  gstTaxTreatment: text('gst_tax_treatment').default('TRADE_DISCOUNT_ADJUSTMENT'),
  status: text('status').notNull().default('SETTLED'), // APPROVED | SETTLED | REJECTED
  approvedBy: text('approved_by').notNull(),
  approvedAt: text('approved_at').notNull(),
  notes: text('notes').default(''),
  ...softDeleteColumns,
});

export const expenses = pgTable('expenses', {
  expenseId: text('expense_id').primaryKey(),
  idempotencyKey: text('idempotency_key').notNull().unique(),
  expenseDate: text('expense_date').notNull(),
  category: text('category').notNull(),
  paymentMode: text('payment_mode').notNull().default('CASH'),
  amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
  vendorName: text('vendor_name').default(''),
  referenceNo: text('reference_no').default(''),
  notes: text('notes').default(''),
  status: text('status').notNull().default('RECORDED'),
  createdBy: text('created_by').notNull().default(''),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const securityAuditLogs = pgTable('security_audit_logs', {
  logId: text('log_id').primaryKey(),
  eventType: text('event_type').notNull(),
  severity: text('severity').notNull().default('INFO'),
  actorUserId: text('actor_user_id').default(''),
  actorUsername: text('actor_username').default(''),
  actorRole: text('actor_role').default(''),
  ipAddress: text('ip_address').default(''),
  endpoint: text('endpoint').default(''),
  outcome: text('outcome').notNull(),
  reasonCode: text('reason_code').default(''),
  details: jsonb('details'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const backupLogs = pgTable('backup_logs', {
  backupId: text('backup_id').primaryKey(),
  action: text('action').notNull(),
  backupTier: text('backup_tier').notNull().default('MANUAL'), // DAILY | WEEKLY | MONTHLY | PRE_DEPLOY | PRE_MIGRATION | MANUAL
  databaseName: text('database_name').notNull(),
  tableCount: integer('table_count').notNull().default(0),
  totalRows: integer('total_rows').notNull().default(0),
  encryptedByteSize: integer('encrypted_byte_size').notNull().default(0),
  encryptedSha256: text('encrypted_sha256').default(''),
  primaryPath: text('primary_path').default(''),
  secondaryPath: text('secondary_path').default(''),
  verifiedOk: boolean('verified_ok').notNull().default(false),
  restoreTestedAt: text('restore_tested_at'),
  performedBy: text('performed_by').notNull().default('SYSTEM'),
  details: jsonb('details'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const idSequences = pgTable('id_sequences', {
  sequenceKey: text('sequence_key').primaryKey(),
  currentValue: integer('current_value').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const staffIncentiveSettings = pgTable('staff_incentive_settings', {
  id: text('id').primaryKey(),
  enabled: boolean('enabled').notNull().default(false),
  fixedPerInvoice: numeric('fixed_per_invoice', { precision: 12, scale: 2 }).notNull().default('0'),
  salesPercent: numeric('sales_percent', { precision: 6, scale: 2 }).notNull().default('0'),
  monthlySalesTarget: numeric('monthly_sales_target', { precision: 12, scale: 2 }).notNull().default('0'),
  targetAchievementBonus: numeric('target_achievement_bonus', { precision: 12, scale: 2 }).notNull().default('0'),
  updatedBy: text('updated_by').default(''),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const staffIncentiveApprovals = pgTable('staff_incentive_approvals', {
  approvalId: text('approval_id').primaryKey(),
  monthKey: text('month_key').notNull(),
  staffUserId: text('staff_user_id')
    .notNull()
    .references(() => users.userId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  staffCode: text('staff_code').notNull(),
  staffName: text('staff_name').notNull(),
  invoiceCount: integer('invoice_count').notNull().default(0),
  totalSales: numeric('total_sales', { precision: 12, scale: 2 }).notNull().default('0'),
  fixedAmount: numeric('fixed_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  percentAmount: numeric('percent_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  targetBonusAmount: numeric('target_bonus_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  totalIncentiveAmount: numeric('total_incentive_amount', { precision: 12, scale: 2 }).notNull().default('0'),
  status: text('status').notNull().default('PENDING'), // PENDING | APPROVED | REJECTED | PAID
  approvedBy: text('approved_by').default(''),
  approvedAt: text('approved_at'),
  notes: text('notes').default(''),
  ...softDeleteColumns,
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const specialOffers = pgTable('special_offers', {
  offerId: text('offer_id').primaryKey(),
  productId: text('product_id')
    .notNull()
    .unique()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  displayOrder: integer('display_order').notNull().default(1),
  active: boolean('active').notNull().default(true),
  published: boolean('published').notNull().default(false),
  publishedAt: text('published_at'),
  publishedBy: text('published_by').default(''),
  updatedBy: text('updated_by').default(''),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

export const specialOfferLeads = pgTable('special_offer_leads', {
  leadId: text('lead_id').primaryKey(),
  offerId: text('offer_id').references(() => specialOffers.offerId, {
    onDelete: 'restrict',
    onUpdate: 'cascade',
  }),
  productId: text('product_id')
    .notNull()
    .references(() => products.productId, { onDelete: 'restrict', onUpdate: 'cascade' }),
  productName: text('product_name').notNull(),
  customerMobile: text('customer_mobile').notNull(),
  enquiryAt: text('enquiry_at').notNull(),
  leadStatus: text('lead_status').notNull().default('New'), // New | Contacted | Completed
  source: text('source').notNull().default('Special Offers'),
  statusNotes: text('status_notes').default(''),
  statusHistory: jsonb('status_history'),
  updatedBy: text('updated_by').default(''),
  ...softDeleteColumns,
  createdAt: timestamp('created_at').defaultNow(),
  updatedAt: timestamp('updated_at').defaultNow(),
});

