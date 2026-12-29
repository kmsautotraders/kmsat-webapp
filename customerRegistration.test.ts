import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

function hashPassword(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function makeUser(opts: {
  id: string;
  username: string;
  fullName: string;
  phone: string;
  role: 'OWNER' | 'ADMIN' | 'STAFF' | 'MECHANIC' | 'CUSTOMER';
  password: string;
  customerCode?: string;
  phoneVerified?: boolean;
}) {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    User_ID: opts.id,
    Username: opts.username,
    Full_Name: opts.fullName,
    Phone: opts.phone,
    Role: opts.role,
    ...(opts.customerCode ? { Customer_Code: opts.customerCode } : {}),
    ...(opts.phoneVerified !== undefined ? { Phone_Verified: opts.phoneVerified } : {}),
    Password_Hash: hashPassword(opts.password, salt),
    Salt: salt,
    Active: true,
    Created_At: '2026-12-25T00:00:00.000Z',
  };
}

async function waitForHealth(baseUrl: string, timeoutMs = 15000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const r = await fetch(`${baseUrl}/api/health`);
      if (r.ok) return;
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

async function run() {
  console.log('=== KMS AUTO TRADERS: Customer Registration & Owner Notification Suite ===\n');

  // 1. Static UI & Code Check
  const loginSrc = fs.readFileSync(path.resolve('src/components/LoginView.tsx'), 'utf8');
  assert(loginSrc.includes('handleCustomerRegister'), 'LoginView must have handleCustomerRegister');
  assert(loginSrc.includes('/api/customer/auth/register'), 'LoginView must call /api/customer/auth/register');
  assert(loginSrc.includes('customerPasswordLabel'), 'LoginView must include password field for registration');
  assert(loginSrc.includes('customerConfirmPasswordLabel'), 'LoginView must include confirm password field');
  assert(loginSrc.includes('customerVerifyViaWhatsApp'), 'LoginView must include Verify via WhatsApp button after registration');
  assert(loginSrc.includes('customerManualWaNoAutoNotice'), 'LoginView must explain clicking WhatsApp does not auto-verify');
  assert(!loginSrc.includes('whatsapp-otp'), 'LoginView must not call paid WhatsApp OTP routes');
  console.log('✓ UI Check: LoginView contains free registration + manual Verify via WhatsApp step without OTP');

  const customerViewSrc = fs.readFileSync(path.resolve('src/components/CustomerView.tsx'), 'utf8');
  assert(customerViewSrc.includes('customerVerifyViaWhatsApp'), 'CustomerView must show Verify via WhatsApp');
  assert(!customerViewSrc.includes('whatsapp-otp'), 'CustomerView must not call paid WhatsApp OTP routes');
  console.log('✓ UI Check: CustomerView uses manual WhatsApp verification without paid OTP');

  const ownerViewSrc = fs.readFileSync(path.resolve('src/components/OwnerView.tsx'), 'utf8');
  assert(ownerViewSrc.includes('Customer Management'), 'OwnerView must have Customer Management menu title');
  assert(ownerViewSrc.includes('OwnerCustomersPanel'), 'OwnerView must render OwnerCustomersPanel');
  console.log('✓ UI Check: OwnerView contains dedicated "Customer Management" menu');

  const ownerPanelSrc = fs.readFileSync(path.resolve('src/components/OwnerCustomersPanel.tsx'), 'utf8');
  assert(ownerPanelSrc.includes('Pending Customer Verification'), 'OwnerCustomersPanel must include Pending Customer Verification section');
  assert(ownerPanelSrc.includes('Verification Audit History'), 'OwnerCustomersPanel must include Verification Audit History');
  assert(ownerPanelSrc.includes('Customer ID'), 'OwnerCustomersPanel must include Customer ID column');
  assert(ownerPanelSrc.includes('Customer Name'), 'OwnerCustomersPanel must include Customer Name column');
  assert(ownerPanelSrc.includes('Mobile Number'), 'OwnerCustomersPanel must include Mobile Number column');
  assert(ownerPanelSrc.includes('Unverified'), 'OwnerCustomersPanel must mark unverified mobiles as Unverified');
  assert(ownerPanelSrc.includes('Rejected'), 'OwnerCustomersPanel must show Rejected status');
  assert(ownerPanelSrc.includes('Email'), 'OwnerCustomersPanel must include Email column');
  assert(ownerPanelSrc.includes('Registration Date'), 'OwnerCustomersPanel must include Registration Date column');
  assert(ownerPanelSrc.includes('Last Login'), 'OwnerCustomersPanel must include Last Login column');
  assert(ownerPanelSrc.includes('Total Orders'), 'OwnerCustomersPanel must include Total Orders column');
  assert(ownerPanelSrc.includes('Account Status'), 'OwnerCustomersPanel must include Account Status column');
  assert(ownerPanelSrc.includes('Password Reset Code'), 'OwnerCustomersPanel must include Password Reset Code action');
  console.log('✓ UI Check: OwnerCustomersPanel includes Pending Verification queue, all 8 columns, badges, and audit history');

  const mgmtSrc = fs.readFileSync(path.resolve('src/components/ManagementDashboardView.tsx'), 'utf8');
  assert(mgmtSrc.includes('Customer Verifications'), 'ManagementDashboardView must include Customer Verifications tab for Admin');
  assert(mgmtSrc.includes("activeTab === 'verifications' && isAdmin"), 'Customer Verifications must be gated to Admin only');
  console.log('✓ UI Check: ManagementDashboardView includes Admin-only Customer Verifications tab');

  // 2. Integration / Server Setup
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'kms-cust-reg-test-'));
  const storePath = path.join(tmpDir, 'kms_store.json');
  const testPort = 3388;
  const baseUrl = `http://127.0.0.1:${testPort}`;

  const seedStore = {
    SCHEMA_VERSION: 3,
    CATEGORIES: [{ Category_ID: 'CAT-1', Category_Name: 'Engine Oil', Description: '' }],
    BRANDS: [{ Brand_ID: 'BR-1', Brand_Name: 'Motul' }],
    PRODUCTS: [
      {
        Product_ID: 'P-1',
        Product_Name: 'Motul 7100 4T 10W-50',
        Category_ID: 'CAT-1',
        Brand_ID: 'BR-1',
        Purchase_Price: 700,
        MRP: 1100,
        Retail_Price: 950,
        Wholesale_Price: 850,
        Current_Stock: 20,
        Minimum_Stock: 2,
        Status: 'ACTIVE',
        Image_URL: '',
      },
    ],
    USERS: [
      makeUser({ id: 'U-OWN', username: 'owner_test', fullName: 'KMS Owner', phone: '9000000001', role: 'OWNER', password: 'OwnerPass!1' }),
      makeUser({ id: 'U-ADM', username: 'admin_test', fullName: 'KMS Admin', phone: '9000000004', role: 'ADMIN', password: 'AdminPass!1' }),
      makeUser({ id: 'U-MCH', username: 'mech_test', fullName: 'KMS Mechanic', phone: '9000000002', role: 'MECHANIC', password: 'MechPass!1' }),
      makeUser({ id: 'U-STF', username: 'staff_test', fullName: 'KMS Staff', phone: '9000000003', role: 'STAFF', password: 'StaffPass!1' }),
      makeUser({ id: 'U-EXC', username: 'cust_existing', fullName: 'Existing Customer', phone: '9888888888', role: 'CUSTOMER', password: 'OldCustPass!1', customerCode: 'KMS-C-1001', phoneVerified: true }),
    ],
    PURCHASES: [],
    SALES: [],
    SALE_ITEMS: [],
    STOCK_MOVEMENTS: [],
    ORDERS: [],
    CUSTOMER_SEARCHES: [],
    BATTERY_SERIALS: [],
    BATTERY_SERIAL_AUDIT: [],
    VISITOR_EVENTS: [],
    VISITOR_LEADS: [],
    LEAD_CONSENT_AUDIT: [],
    CUSTOMER_ENQUIRIES: [],
    OWNER_NOTIFICATIONS: [],
    SETTINGS: {
      appsScriptUrl: '',
      customerPointsPer100: 1,
      mechanicPointsPer100: 2,
      pointValueInr: 1,
      ownerNotificationPrefs: {
        whatsappEnabled: true,
        smsEnabled: true,
        ownerMobileNumber: '9000000001',
      },
    },
  };

  fs.writeFileSync(storePath, JSON.stringify(seedStore, null, 2));

  const child = spawn(process.execPath, ['--import', 'tsx', 'server.ts'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      PORT: String(testPort),
      NODE_ENV: 'production',
      KMS_DATA_DIR: tmpDir,
      SESSION_SECRET: 'test-customer-reg-secret-1234567890',
      OWNER_PASSCODE: '',
      SKIP_DB_SYNC: '1',
      AUTH_RATE_LIMIT_MAX: '200',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  child.stderr?.on('data', (d) => {
    const s = d.toString();
    if (!s.includes('ExperimentalWarning')) {
      console.error('[server error]', s);
    }
  });

  try {
    await waitForHealth(baseUrl);
    console.log(`✓ Test server running at ${baseUrl}`);

    // Helper login for Owner
    const ownerLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'owner_test', password: 'OwnerPass!1', portalType: 'management' }),
    });
    assert.equal(ownerLoginRes.status, 200, 'Owner login failed');
    const ownerLoginData = await ownerLoginRes.json();
    const ownerToken = ownerLoginData.token;
    assert(ownerToken, 'Owner token missing');

    // Helper login for Staff
    const staffLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'staff_test', password: 'StaffPass!1', portalType: 'management' }),
    });
    assert.equal(staffLoginRes.status, 200, 'Staff login failed');
    const staffToken = (await staffLoginRes.json()).token;

    // Helper login for Mechanic
    const mechLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'mech_test', password: 'MechPass!1', portalType: 'mechanic' }),
    });
    assert.equal(mechLoginRes.status, 200, 'Mechanic login failed');
    const mechToken = (await mechLoginRes.json()).token;

    // Helper login for Admin
    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'admin_test', password: 'AdminPass!1', portalType: 'management' }),
    });
    assert.equal(adminLoginRes.status, 200, 'Admin login failed');
    const adminToken = (await adminLoginRes.json()).token;

    // TEST 0: Paid WhatsApp OTP routes are disabled (410 Gone) & manual status works
    console.log('\n--- Test 0: Paid WhatsApp OTP APIs disabled ---');
    const otpReqRes = await fetch(`${baseUrl}/api/customer/auth/whatsapp-otp/request`, { method: 'POST' });
    assert.equal(otpReqRes.status, 410, 'Paid OTP request must return 410 Gone');
    const otpVerRes = await fetch(`${baseUrl}/api/customer/auth/whatsapp-otp/verify`, { method: 'POST' });
    assert.equal(otpVerRes.status, 410, 'Paid OTP verify must return 410 Gone');
    const otpTestRes = await fetch(`${baseUrl}/api/owner/whatsapp-otp/test`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(otpTestRes.status, 410, 'Paid OTP test must return 410 Gone');
    const otpStatusRes = await fetch(`${baseUrl}/api/owner/whatsapp-otp/status`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(otpStatusRes.status, 200);
    const otpStatusData = await otpStatusRes.json();
    assert.equal(otpStatusData.mode, 'MANUAL_WHATSAPP');
    assert.deepEqual(otpStatusData.missingVariables, []);
    console.log('✓ Paid OTP routes return 410 Gone; status reports MANUAL_WHATSAPP with zero missing vars');

    // TEST 1: Register new customer without OTP -> starts UNVERIFIED with prefilled WhatsApp message
    console.log('\n--- Test 1: Register new customer without OTP (Manual WhatsApp Verification) ---');
    const regRes = await fetch(`${baseUrl}/api/customer/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Ramesh Kumar',
        mobile: '9876543210',
        email: 'ramesh.salem@example.com',
        address: '15 Main Road, Salem',
        password: 'RameshPass!123',
      }),
    });
    assert.equal(regRes.status, 201, `Customer registration should return 201, got ${regRes.status}`);
    const regData = await regRes.json();
    assert.equal(regData.ok, true, 'Registration ok flag should be true');
    assert(regData.token, 'Should return session token for login');
    assert.equal(regData.user.role, 'CUSTOMER', 'User role should be CUSTOMER');
    assert.equal(regData.user.fullName, 'Ramesh Kumar');
    assert.equal(regData.user.phone, '9876543210');
    assert.equal(regData.user.email, 'ramesh.salem@example.com');
    assert.equal(regData.user.address, '15 Main Road, Salem');
    assert(regData.user.customerCode?.startsWith('KMS-C-'), `Customer code should start with KMS-C-, got ${regData.user.customerCode}`);
    assert.equal(regData.user.phoneVerified, false, 'New customer MUST start unverified');
    assert.equal(regData.user.verificationStatus, 'UNVERIFIED', 'New customer status MUST be UNVERIFIED');
    assert.equal(regData.whatsappVerification.message, `VERIFY ${regData.user.customerCode}`);
    assert(regData.whatsappVerification.whatsappUrl.startsWith('https://wa.me/'), 'Must provide wa.me URL');
    assert(
      regData.whatsappVerification.whatsappUrl.includes(encodeURIComponent(`VERIFY ${regData.user.customerCode}`)),
      'WhatsApp URL must prefill VERIFY message'
    );
    const rameshUserId = regData.user.userId;
    const rameshCustomerCode = regData.user.customerCode;

    // Customer cannot self-verify via PATCH /api/customer/profile
    const selfVerifyAttempt = await fetch(`${baseUrl}/api/customer/profile`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${regData.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        address: '16 Main Road, Salem',
        phoneVerified: true,
        verificationStatus: 'VERIFIED',
      }),
    });
    assert.equal(selfVerifyAttempt.status, 200);
    const selfVerifyData = await selfVerifyAttempt.json();
    assert.equal(selfVerifyData.customer.phoneVerified, false, 'Customer must NOT self-verify via profile update');
    assert.equal(selfVerifyData.customer.verificationStatus, 'UNVERIFIED');
    console.log(`✓ Customer registered UNVERIFIED: ID=${rameshUserId}, Code=${rameshCustomerCode}, msg="${regData.whatsappVerification.message}"`);

    // TEST 2: Verify immediate Owner Notification
    console.log('\n--- Test 2: Immediate Owner Notification created ---');
    const notifsRes = await fetch(`${baseUrl}/api/owner/notifications`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(notifsRes.status, 200, 'Failed to fetch owner notifications');
    const notifsData = await notifsRes.json();
    assert.equal(notifsData.ok, true);
    assert.equal(notifsData.unreadCount, 1, `Expected 1 unread notification, got ${notifsData.unreadCount}`);
    assert(notifsData.notifications.length >= 1, 'Notifications list should contain registered customer alert');
    const regAlert = notifsData.notifications[0];
    assert.equal(regAlert.customerName, 'Ramesh Kumar');
    assert.equal(regAlert.customerPhone, '9876543210');
    assert.equal(regAlert.customerCode, rameshCustomerCode);
    assert.equal(regAlert.customerId, rameshUserId);
    assert.equal(regAlert.read, false);
    console.log(`✓ Owner notification created: "${regAlert.customerName}" (${regAlert.customerPhone}), unreadCount=${notifsData.unreadCount}`);

    // TEST 3: Customer Login via Mobile Number & Customer ID
    console.log('\n--- Test 3: Customer Login with Mobile and Customer ID ---');
    const loginMobileRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: '9876543210',
        password: 'RameshPass!123',
        portalType: 'customer',
      }),
    });
    assert.equal(loginMobileRes.status, 200, 'Customer login via mobile failed');
    const loginMobileData = await loginMobileRes.json();
    assert.equal(loginMobileData.user.role, 'CUSTOMER');
    assert.equal(loginMobileData.user.phone, '9876543210');

    // Login via Customer Code
    const loginCodeRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        identifier: rameshCustomerCode,
        password: 'RameshPass!123',
        portalType: 'customer',
      }),
    });
    assert.equal(loginCodeRes.status, 200, 'Customer login via Customer Code failed');
    console.log('✓ Customer logged in successfully with both 10-digit mobile number and Customer ID');

    // TEST 4: Returning customer login does NOT duplicate Owner registration alerts
    console.log('\n--- Test 4: Returning customer login does not trigger new alerts ---');
    const notifsAfterLoginRes = await fetch(`${baseUrl}/api/owner/notifications`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const notifsAfterLoginData = await notifsAfterLoginRes.json();
    assert.equal(notifsAfterLoginData.notifications.length, notifsData.notifications.length, 'Notification count must not increase on returning customer login');
    console.log('✓ Verified: Returning customer login did not create extra notification alerts');

    // TEST 5: Duplicate Mobile Prevention
    console.log('\n--- Test 5: Duplicate mobile registration prevention ---');
    const dupRes = await fetch(`${baseUrl}/api/customer/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Another Person',
        mobile: '+91 98765 43210', // formatting variations must normalize
        password: 'SomeOtherPass!123',
      }),
    });
    assert.equal(dupRes.status, 409, `Expected 409 Conflict for duplicate mobile, got ${dupRes.status}`);
    const dupData = await dupRes.json();
    assert.equal(dupData.ok, false);
    assert(/exists|registered/i.test(dupData.error), 'Expected duplicate error message');
    console.log('✓ Prevented duplicate registration for same mobile number (normalized +91)');

    // TEST 6: Forgot Password Security & Assisted Reset
    console.log('\n--- Test 6: Forgot Password Security & Assisted Reset ---');
    // Register another customer without email to test unverified mobile reset block
    const unverifiedNoEmailRes = await fetch(`${baseUrl}/api/customer/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fullName: 'Suresh NoEmail',
        mobile: '9123456780',
        password: 'InitialPass!123',
      }),
    });
    assert.equal(unverifiedNoEmailRes.status, 201);
    const sureshData = await unverifiedNoEmailRes.json();
    const sureshUserId = sureshData.user.userId;
    assert.equal(sureshData.user.verificationStatus, 'UNVERIFIED');

    // Unverified customer cannot self-request password reset
    const forgotRes = await fetch(`${baseUrl}/api/customer/auth/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mobile: '9123456780' }),
    });
    assert.equal(forgotRes.status, 400, 'Unverified customer mobile must require assisted reset');
    const forgotBody = await forgotRes.json();
    assert.equal(forgotBody.requiresAssistedReset, true);
    console.log('✓ Unverified customer self-reset blocked; requires store-assisted reset');

    // Owner generates assisted recovery code for Suresh or uses captured/owner generated code
    const genCodeRes = await fetch(`${baseUrl}/api/owner/customers/${sureshUserId}/reset-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(genCodeRes.status, 200, 'Owner generating reset code should succeed');
    const genCodeData = await genCodeRes.json();
    assert.equal(genCodeData.ok, true);
    assert(/^[0-9]{6}$/.test(genCodeData.recoveryCode), 'Recovery code must be 6 digits');
    const sureshRecoveryCode = genCodeData.recoveryCode;
    console.log(`✓ Owner generated 6-digit recovery code: ${sureshRecoveryCode}`);

    // Customer resets password using recovery code
    const resetRes = await fetch(`${baseUrl}/api/customer/auth/reset-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mobile: '9123456780',
        recoveryCode: sureshRecoveryCode,
        newPassword: 'SureshUpdatedPass!456',
      }),
    });
    assert.equal(resetRes.status, 200, 'Reset password should succeed with valid recovery code');
    const resetData = await resetRes.json();
    assert.equal(resetData.ok, true);

    // Verify login with new password succeeds, old password fails
    const oldLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9123456780', password: 'InitialPass!123', portalType: 'customer' }),
    });
    assert.equal(oldLoginRes.status, 401, 'Old password must fail');

    const newLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9123456780', password: 'SureshUpdatedPass!456', portalType: 'customer' }),
    });
    assert.equal(newLoginRes.status, 200, 'Login with new password must succeed');
    console.log('✓ Password reset successfully executed and verified with new login');

    // TEST 7: Pending Verification Queue, Owner Verify, Admin Reject, Audit Logs & Search
    console.log('\n--- Test 7: Pending Verification Queue, Owner Verify, Admin Reject & Audit Logs ---');
    const pendingRes = await fetch(`${baseUrl}/api/owner/customer-verifications/pending`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(pendingRes.status, 200);
    const pendingData = await pendingRes.json();
    assert.equal(pendingData.pending.length, 2, 'Ramesh and Suresh should both be pending verification');

    // Owner manually verifies Ramesh
    const verifyRes = await fetch(`${baseUrl}/api/owner/customers/${rameshUserId}/verification`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'VERIFY' }),
    });
    assert.equal(verifyRes.status, 200);
    const verifyData = await verifyRes.json();
    assert.equal(verifyData.customer.Verification_Status, 'VERIFIED');
    assert.equal(verifyData.customer.Phone_Verified, true);
    assert(verifyData.customer.Verified_At, 'Must record verification timestamp');

    // Customer /api/customer/me reflects VERIFIED
    const rameshMeRes = await fetch(`${baseUrl}/api/customer/me`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(rameshMeRes.status, 200);
    const rameshMeData = await rameshMeRes.json();
    assert.equal(rameshMeData.customer.verificationStatus, 'VERIFIED');
    assert.equal(rameshMeData.customer.phoneVerified, true);

    // Admin manually rejects Suresh with reason
    const rejectRes = await fetch(`${baseUrl}/api/owner/customers/${sureshUserId}/verification`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'REJECT', reason: 'Sender number did not match' }),
    });
    assert.equal(rejectRes.status, 200);
    const rejectData = await rejectRes.json();
    assert.equal(rejectData.customer.Verification_Status, 'REJECTED');
    assert.equal(rejectData.customer.Rejected_Reason, 'Sender number did not match');

    // Pending queue is now empty
    const pendingAfterRes = await fetch(`${baseUrl}/api/owner/customer-verifications/pending`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    assert.equal((await pendingAfterRes.json()).pending.length, 0);

    const custsListRes = await fetch(`${baseUrl}/api/owner/customers`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(custsListRes.status, 200);
    const custsListData = await custsListRes.json();
    assert.equal(custsListData.ok, true);
    assert(custsListData.customers.length >= 3, 'Should list registered customers');

    const rameshSummary = custsListData.customers.find((c: any) => c.User_ID === rameshUserId);
    assert(rameshSummary, 'Ramesh should appear in customer list');
    assert.equal(rameshSummary.Full_Name, 'Ramesh Kumar');
    assert.equal(rameshSummary.Phone, '9876543210');
    assert.equal(rameshSummary.Phone_Verified, true);
    assert.equal(rameshSummary.Verification_Status, 'VERIFIED');
    assert.equal(rameshSummary.Active, true);

    // Verification filter
    const rejFilterRes = await fetch(`${baseUrl}/api/owner/customers?verification=REJECTED`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const rejFilterData = await rejFilterRes.json();
    assert.equal(rejFilterData.customers.length, 1);
    assert.equal(rejFilterData.customers[0].User_ID, sureshUserId);

    // Search by name
    const searchNameRes = await fetch(`${baseUrl}/api/owner/customers?q=Ramesh`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const searchNameData = await searchNameRes.json();
    assert.equal(searchNameData.customers.length, 1);
    assert.equal(searchNameData.customers[0].User_ID, rameshUserId);

    // Search by phone
    const searchPhoneRes = await fetch(`${baseUrl}/api/owner/customers?q=9876543210`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    const searchPhoneData = await searchPhoneRes.json();
    assert.equal(searchPhoneData.customers.length, 1);
    assert.equal(searchPhoneData.customers[0].User_ID, rameshUserId);
    console.log('✓ Pending queue, Verify/Reject, filters, and search working perfectly');

    // Profile detail includes verification audit history
    const detailRes = await fetch(`${baseUrl}/api/owner/customers/${rameshUserId}`, {
      headers: { Authorization: `Bearer ${ownerToken}` },
    });
    assert.equal(detailRes.status, 200);
    const detailData = await detailRes.json();
    assert.equal(detailData.ok, true);
    assert.equal(detailData.customer.User_ID, rameshUserId);
    assert.equal(detailData.customer.Email, 'ramesh.salem@example.com');
    assert(Array.isArray(detailData.invoices), 'Invoices should be array');
    assert(Array.isArray(detailData.orderRequests), 'Order requests should be array');
    assert(Array.isArray(detailData.notifications), 'Notifications should be array');
    assert(Array.isArray(detailData.verificationAudit), 'Verification audit should be array');
    assert(
      detailData.verificationAudit.some((e: any) => e.action === 'REGISTERED_UNVERIFIED'),
      'Audit log must record REGISTERED_UNVERIFIED'
    );
    assert(
      detailData.verificationAudit.some((e: any) => e.action === 'VERIFIED' && e.actorRole === 'OWNER'),
      'Audit log must record OWNER VERIFIED action'
    );
    console.log('✓ Customer detailed profile, activity, and verification audit history loaded');

    // Toggle active status
    const deactRes = await fetch(`${baseUrl}/api/owner/customers/${rameshUserId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: false }),
    });
    assert.equal(deactRes.status, 200);
    const deactData = await deactRes.json();
    assert.equal(deactData.active, false);

    // Blocked login when deactivated
    const deactLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: '9876543210', password: 'RameshPass!123', portalType: 'customer' }),
    });
    assert.equal(deactLoginRes.status, 403, 'Deactivated account should be rejected with 403');

    // Reactivate
    const reactRes = await fetch(`${baseUrl}/api/owner/customers/${rameshUserId}/status`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${ownerToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ active: true }),
    });
    assert.equal(reactRes.status, 200);
    console.log('✓ Owner account deactivation/activation toggle verified');

    // TEST 8: Strict Role-Based Access Control (RBAC)
    console.log('\n--- Test 8: RBAC Verification ---');
    // Unauthenticated
    const noAuthRes = await fetch(`${baseUrl}/api/owner/customers`);
    assert.equal(noAuthRes.status, 401, 'Unauthenticated request must be rejected with 401');

    // Staff access blocked
    const staffBlockedRes = await fetch(`${baseUrl}/api/owner/customers`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    assert.equal(staffBlockedRes.status, 403, 'Staff must be blocked from /api/owner/customers with 403');

    // Mechanic access blocked
    const mechBlockedRes = await fetch(`${baseUrl}/api/owner/customers`, {
      headers: { Authorization: `Bearer ${mechToken}` },
    });
    assert.equal(mechBlockedRes.status, 403, 'Mechanic must be blocked from /api/owner/customers with 403');

    // Customer access blocked
    const custBlockedRes = await fetch(`${baseUrl}/api/owner/customers`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(custBlockedRes.status, 403, 'Customer must be blocked from /api/owner/customers with 403');

    // Customer blocked from notifications
    const custNotifBlocked = await fetch(`${baseUrl}/api/owner/notifications`, {
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(custNotifBlocked.status, 403, 'Customer must be blocked from /api/owner/notifications with 403');

    // Customer blocked from generating reset code
    const custResetCodeBlocked = await fetch(`${baseUrl}/api/owner/customers/${rameshUserId}/reset-code`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regData.token}` },
    });
    assert.equal(custResetCodeBlocked.status, 403, 'Customer cannot generate reset codes');

    // RBAC on manual verification endpoints (ONLY OWNER/ADMIN allowed)
    assert.equal((await fetch(`${baseUrl}/api/owner/customer-verifications/pending`)).status, 401);
    assert.equal(
      (await fetch(`${baseUrl}/api/owner/customer-verifications/pending`, { headers: { Authorization: `Bearer ${staffToken}` } })).status,
      403,
      'Staff must be blocked from pending verifications'
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/owner/customer-verifications/pending`, { headers: { Authorization: `Bearer ${mechToken}` } })).status,
      403,
      'Mechanic must be blocked from pending verifications'
    );
    assert.equal(
      (await fetch(`${baseUrl}/api/owner/customer-verifications/pending`, { headers: { Authorization: `Bearer ${regData.token}` } })).status,
      403,
      'Customer must be blocked from pending verifications'
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/owner/customers/${sureshUserId}/verification`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${staffToken}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'VERIFY' }),
        })
      ).status,
      403,
      'Staff must NOT verify customers'
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/owner/customers/${sureshUserId}/verification`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${regData.token}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'VERIFY' }),
        })
      ).status,
      403,
      'Customer must NOT verify themselves'
    );
    console.log('✓ Strict RBAC enforced: Only Owner/Admin can approve/reject customer verifications');

    console.log('\n======================================================');
    console.log('ALL 8 TEST SUITES PASSED: CUSTOMER REGISTRATION & OWNER NOTIFICATIONS FULLY VERIFIED');
    console.log('======================================================');
  } finally {
    child.kill('SIGTERM');
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // cleanup ignore
    }
  }
}

run().catch((err) => {
  console.error('TEST RUNNER FAILED:', err);
  process.exit(1);
});
