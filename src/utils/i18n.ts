import { useCallback, useEffect, useState } from 'react';

export type PortalLanguage = 'en' | 'ta';
export type LanguagePortal = 'home' | 'management' | 'staff' | 'mechanic' | 'customer';

const STORAGE_KEYS: Record<LanguagePortal, string> = {
  home: 'kms_lang_home',
  management: 'kms_lang_management',
  staff: 'kms_lang_staff',
  mechanic: 'kms_lang_mechanic',
  customer: 'kms_lang_customer',
};

const LANG_EVENT = 'kms-portal-language-change';

export function getPortalLanguageKey(portal: LanguagePortal): string {
  return STORAGE_KEYS[portal];
}

export function readPortalLanguage(portal: LanguagePortal): PortalLanguage {
  if (typeof window === 'undefined') return 'en';
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS[portal]);
    return raw === 'ta' ? 'ta' : 'en';
  } catch {
    return 'en';
  }
}

export function writePortalLanguage(portal: LanguagePortal, lang: PortalLanguage): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEYS[portal], lang);
  } catch {
    // Ignore storage access restrictions
  }
  window.dispatchEvent(new CustomEvent(LANG_EVENT, { detail: { portal, lang } }));
}

export function usePortalLanguage(portal: LanguagePortal) {
  const [lang, setLangState] = useState<PortalLanguage>(() => readPortalLanguage(portal));

  useEffect(() => {
    setLangState(readPortalLanguage(portal));
    const onCustom = (e: Event) => {
      const detail = (e as CustomEvent<{ portal?: LanguagePortal; lang?: PortalLanguage }>).detail;
      if (detail?.portal === portal && (detail.lang === 'en' || detail.lang === 'ta')) {
        setLangState(detail.lang);
      }
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === STORAGE_KEYS[portal]) {
        setLangState(e.newValue === 'ta' ? 'ta' : 'en');
      }
    };
    window.addEventListener(LANG_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(LANG_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, [portal]);

  const setLang = useCallback(
    (next: PortalLanguage) => {
      setLangState(next);
      writePortalLanguage(portal, next);
    },
    [portal]
  );

  const toggleLang = useCallback(() => {
    setLang(lang === 'en' ? 'ta' : 'en');
  }, [lang, setLang]);

  return { lang, setLang, toggleLang, storageKey: STORAGE_KEYS[portal] };
}

export const PORTAL_TEXT = {
  en: {
    home: 'Home',
    logout: 'Logout',
    signOut: 'Sign Out',
    refresh: 'Refresh',
    search: 'Search',
    usernameLabel: 'Username or 10-digit Mobile No.',
    customerIdLabel: 'Customer ID, Username or 10-digit Mobile',
    passwordLabel: 'Password',
    passwordPlaceholder: 'Enter password',
    showPassword: 'Show password',
    hidePassword: 'Hide password',
    verifying: 'Verifying credentials...',
    signIn: 'Sign In',
    languageLabel: 'தமிழ்',
    managementPortalTitle: 'Management Portal Login',
    managementPortalSubtitle: 'Single secure login for Owner, Admin, and Staff accounts',
    managementPortalBadge: 'Owner · Admin · Staff',
    managementPlaceholder: 'Enter username or 10-digit mobile',
    managementSubmit: 'Sign In to Dashboard',
    staffPortalTitle: 'Staff Portal Login',
    staffPortalSubtitle: 'Sales Entry, Customer Registration & Order Creation',
    staffPortalBadge: 'Staff Portal',
    staffPlaceholder: 'e.g. KMS-ST-001, username, or 10-digit mobile',
    staffSubmit: 'Sign In to Staff Portal',
    firstOwnerSetupTitle: 'First-Time Owner Setup',
    firstOwnerSetupSubtitle: 'Claim and secure your business Owner account',
    firstOwnerSubmit: 'Create Owner Account & Enter',
    ownerFullName: 'Owner Full Name',
    mobileOptional: 'Mobile Number (Optional)',
    mechanicPortalTitle: 'Mechanic Portal Login',
    mechanicPortalSubtitle: 'Access special mechanic trade rates, orders, and rewards',
    mechanicPortalBadge: 'Mechanic Portal',
    mechanicPlaceholder: 'e.g. suresh_mech or 9876500001',
    mechanicSubmit: 'Sign In to Mechanic Portal',
    customerPortalTitle: 'Customer Portal Login',
    customerPortalSubtitle: 'Instant sign-in or first-time registration with your mobile number',
    customerPortalBadge: 'Customer Portal',
    customerPlaceholder: 'e.g. KMS-C-1001 or 9876543210',
    customerSubmit: 'Sign In to Customer Portal',
    customerOtpTab: 'Mobile OTP',
    customerIdTab: 'Customer ID & PIN',
    customerMobileLabel: '10-Digit Mobile Number',
    customerMobilePlaceholder: 'e.g. 9876543210',
    customerSendOtp: 'Send Verification OTP',
    customerSendingOtp: 'Sending OTP...',
    customerOtpLabel: '6-Digit Verification OTP',
    customerOtpPlaceholder: 'Enter 6-digit OTP',
    customerVerifyOtp: 'Verify OTP & Continue',
    customerVerifyingOtp: 'Verifying OTP...',
    customerNewBadge: 'New Customer Registration',
    customerReturningBadge: 'Returning Customer Verified',
    customerFullNameLabel: 'Full Name',
    customerFullNamePlaceholder: 'Enter your full name',
    customerEmailOptional: 'Email (Optional)',
    customerAddressOptional: 'Address (Optional)',
    customerResendOtp: 'Resend OTP',
    customerChangeMobile: 'Change Mobile',
    customerVerifiedMobile: 'Verified Mobile',
    customerUnverifiedMobile: 'Unverified Mobile',
    customerPendingVerification: 'Pending Verification',
    customerRejectedVerification: 'Verification Rejected',
    customerVerifyViaWhatsApp: 'Verify via WhatsApp',
    customerCopyMessage: 'Copy Message',
    customerCopied: 'Copied!',
    customerContinueToPortal: 'Continue to Customer Portal',
    customerManualWaTitle: 'Free WhatsApp Verification',
    customerManualWaDesc:
      'Send this exact message from your registered WhatsApp mobile number to our official KMS Auto Traders WhatsApp Business number.',
    customerManualWaNoAutoNotice:
      'Clicking the button will not automatically verify your account. Our Owner/Admin manually verifies that the WhatsApp sender matches your registered mobile number.',
    customerManualWaRefreshStatus: 'Refresh Status',
    customerSignInTab: 'Sign In',
    customerRegisterTab: 'New Registration',
    customerPasswordLabel: 'Password',
    customerConfirmPasswordLabel: 'Confirm Password',
    customerRegisterBtn: 'Create Free Account',
    customerRegistering: 'Creating Account...',
    customerForgotPassword: 'Forgot Password?',
    customerResetPasswordTitle: 'Reset Password',
    customerRecoveryCodeLabel: 'Recovery Code',
    customerResetPasswordBtn: 'Reset Password',
    customerResetting: 'Resetting...',
    customerEditProfile: 'Edit Profile',
    customerSaveProfile: 'Save Profile',
    customerCancelEdit: 'Cancel',
    customerHeaderTitle: 'Customer Portal · KMS Auto Traders',
    customerHeaderSubtitle: 'Retail & Ledger',
    mechanicHeaderTitle: 'Mechanic Trade Rate Portal',
    signedInAs: 'Signed in as',
    catalogTab: 'Spare Parts Catalog',
    tradeCatalogTab: 'Trade Catalog',
    ordersTab: 'My Orders',
    ledgerTab: 'Ledger',
    enquiryBtn: 'Enquiry Form',
    adminDashboardTitle: 'Admin Dashboard',
    staffDashboardTitle: 'Staff Dashboard',
    overviewTab: 'Overview',
    inventoryTab: 'Catalog & Stock',
    ordersQueueTab: 'Orders',
    salesTab: 'Sales Invoices',
    batteriesTab: 'Battery Serials',
    enquiriesTab: 'Enquiries',
    totalProducts: 'Active Products',
    totalUnits: 'Units in Stock',
    lowStock: 'Low Stock',
    pendingOrders: 'Pending Orders',
    todaySales: "Today's Sales",
    totalInvoices: 'Total Invoices',
    customers: 'Customers',
    mechanics: 'Mechanics',
    openEnquiries: 'Open Enquiries',
    searchCatalogPlaceholder: 'Search by part name, SKU, brand, or category...',
    searchSerialPlaceholder: 'Search serial number, SKU, product, or customer...',
    noRecords: 'No matching records found.',
    product: 'Product',
    sku: 'SKU',
    category: 'Category',
    mrp: 'MRP',
    retail: 'Retail',
    mechanic: 'Mechanic',
    purchase: 'Purchase',
    stock: 'Stock',
    status: 'Status',
    invoiceNo: 'Invoice No.',
    date: 'Date',
    buyer: 'Buyer',
    payment: 'Payment',
    total: 'Total',
    orderNo: 'Order No.',
    customer: 'Customer',
    amount: 'Amount',
    serialNumber: 'Serial No.',
    warrantyExpiry: 'Warranty Expiry',
    updateStatus: 'Update Status',
    ownerRestrictedNote:
      'Backups, security logs, pricing rule overrides, and user role changes remain exclusive to the Owner Dashboard.',
    staffProtectedNote:
      'Counter staff view shows approved MRP, retail prices, stock, orders, invoices, and battery serial status. Purchase costs and mechanic trade rates are hidden.',
    mechanicSheetNotice:
      'Sign in with your active Google Sheets USERS Mechanic username or 10-digit mobile number and password (not your Google Account password).',
    unexpectedResponse: 'Authentication server returned an unexpected response. Please try again.',
    authFailed: 'Authentication failed',
    unableToSignIn: 'Unable to sign in',
    homeEnquiryBtn: 'Spare Parts Enquiry',
    homeMechanicLogin: 'Mechanic Login',
    homeCustomerLogin: 'Customer Login',
    homeHeroTag: 'Retail & Wholesale Two-Wheeler Spare Parts',
    homeHeroSubtitle: 'GENUINE TWO-WHEELER SPARE PARTS, BATTERIES & ACCESSORIES',
    homeHeroDesc:
      'Trusted two-wheeler spare parts supplier serving everyday riders, workshops, and fleet operators with verified stock quality, battery warranty tracking, and responsive counter support.',
    homeSendEnquiry: 'Send a Spare Parts Enquiry',
    homeSupplyHeading: 'What We Supply',
    homeSupplySub: 'Quality-checked inventory for leading two-wheeler brands',
    homeCard1Title: 'Genuine Spare Parts',
    homeCard1Desc:
      'Brake pads, chain kits, filters, cables, oils, electrical parts, and regular service items.',
    homeCard2Title: 'Battery Warranty Tracking',
    homeCard2Desc:
      'Every battery sale is tracked by serial number for smooth warranty verification and support.',
    homeCard3Title: 'Retail & Workshop Supply',
    homeCard3Desc:
      'Fast counter service and dependable wholesale fulfillment for two-wheeler workshops.',
    homeFooterNote: 'KMS Auto Traders · Two-Wheeler Spare Parts Retail & Wholesale',
    homeFooterEnquiry: 'Spare Parts Enquiry Form',
    availabilityHeading: 'Live Product Availability',
    availabilitySub:
      'Check live stock availability across active catalog items. For pricing, enquire with our counter.',
    availabilitySearchPlaceholder: 'Search product name, category, or brand...',
    availabilityAllCategories: 'All Categories',
    groupAmaronBatteries: 'Amaron Batteries',
    groupEngineOils: 'Engine Oils',
    groupTwoWheelerTyres: 'Two-Wheeler Tyres',
    groupSpareParts: 'Spare Parts',
    statusInStock: 'In Stock',
    statusLowStock: 'Low Stock',
    statusOutOfStock: 'Out of Stock',
    availabilityEmpty: 'No active products match this filter right now.',
    availabilityLoading: 'Checking live product availability...',
    availabilityError: 'Unable to load availability right now.',
    availabilityBrandLabel: 'Brand',
    availabilityEnquireBtn: 'Enquire for Price',
    availabilityItemsSuffix: 'items',
    specialOffersHeading: 'Special Offers',
    specialOffersSub: 'Limited-time genuine spare parts and accessories selected by KMS Auto Traders.',
    specialOffersEnquire: 'Enquire',
    specialOffersPriceLabel: 'Offer Price',
    specialOffersValidTill: 'Valid till',
    specialOffersDefaultBadge: 'Special Offer',
    specialOffersBrandLabel: 'Brand',
  },
  ta: {
    home: 'முகப்பு',
    logout: 'வெளியேறு',
    signOut: 'வெளியேறு',
    refresh: 'புதுப்பி',
    search: 'தேடு',
    usernameLabel: 'பயனர்பெயர் அல்லது 10 இலக்க மொபைல் எண்',
    customerIdLabel: 'வாடிக்கையாளர் எண், பயனர்பெயர் அல்லது மொபைல்',
    passwordLabel: 'கடவுச்சொல்',
    passwordPlaceholder: 'கடவுச்சொல்லை உள்ளிடவும்',
    showPassword: 'கடவுச்சொல் காட்டு',
    hidePassword: 'கடவுச்சொல் மறை',
    verifying: 'சரிபார்க்கப்படுகிறது...',
    signIn: 'உள்நுழைக',
    languageLabel: 'English',
    managementPortalTitle: 'மேலாண்மை உள்நுழைவு',
    managementPortalSubtitle: 'உரிமையாளர், நிர்வாகி மற்றும் ஊழியர்களுக்கான ஒரே பாதுகாப்பான உள்நுழைவு',
    managementPortalBadge: 'உரிமையாளர் · நிர்வாகி · ஊழியர்',
    managementPlaceholder: 'பயனர்பெயர் அல்லது 10 இலக்க மொபைல்',
    managementSubmit: 'டாஷ்போர்டில் உள்நுழைக',
    staffPortalTitle: 'பணியாளர் உள்நுழைவு',
    staffPortalSubtitle: 'விற்பனை பதிவு, வாடிக்கையாளர் பதிவு மற்றும் ஆர்டர் உருவாக்கம்',
    staffPortalBadge: 'பணியாளர் போர்டல்',
    staffPlaceholder: 'எ.கா. KMS-ST-001, பயனர்பெயர் அல்லது மொபைல்',
    staffSubmit: 'பணியாளர் போர்டலில் உள்நுழைக',
    firstOwnerSetupTitle: 'முதல் உரிமையாளர் அமைப்பு',
    firstOwnerSetupSubtitle: 'உங்கள் உரிமையாளர் கணக்கை பாதுகாப்பாக அமைக்கவும்',
    firstOwnerSubmit: 'உரிமையாளர் கணக்கை உருவாக்கவும்',
    ownerFullName: 'உரிமையாளர் முழுப் பெயர்',
    mobileOptional: 'மொபைல் எண் (விருப்பம்)',
    mechanicPortalTitle: 'மெக்கானிக் உள்நுழைவு',
    mechanicPortalSubtitle: 'சிறப்பு மெக்கானிக் விலைகள், ஆர்டர்கள் மற்றும் புள்ளிகள்',
    mechanicPortalBadge: 'மெக்கானிக் தளம்',
    mechanicPlaceholder: 'எ.கா. suresh_mech அல்லது 9876500001',
    mechanicSubmit: 'மெக்கானிக் தளத்தில் உள்நுழைக',
    customerPortalTitle: 'வாடிக்கையாளர் உள்நுழைவு',
    customerPortalSubtitle: 'மொபைல் எண் மூலம் உள்நுழைவு அல்லது இலவச வாடிக்கையாளர் பதிவு',
    customerPortalBadge: 'வாடிக்கையாளர் தளம்',
    customerPlaceholder: 'எ.கா. KMS-C-1001 அல்லது 9876543210',
    customerSubmit: 'வாடிக்கையாளர் தளத்தில் உள்நுழைக',
    customerOtpTab: 'மொபைல் OTP',
    customerIdTab: 'வாடிக்கையாளர் எண்',
    customerMobileLabel: '10 இலக்க மொபைல் எண்',
    customerMobilePlaceholder: 'எ.கா. 9876543210',
    customerSendOtp: 'OTP அனுப்புக',
    customerSendingOtp: 'OTP அனுப்பப்படுகிறது...',
    customerOtpLabel: '6 இலக்க OTP எண்',
    customerOtpPlaceholder: '6 இலக்க OTP உள்ளிடவும்',
    customerVerifyOtp: 'OTP சரிபார்த்து உள்நுழைக',
    customerVerifyingOtp: 'OTP சரிபார்க்கப்படுகிறது...',
    customerNewBadge: 'புதிய வாடிக்கையாளர் பதிவு',
    customerReturningBadge: 'பழைய வாடிக்கையாளர் உறுதிப்படுத்தல்',
    customerFullNameLabel: 'முழுப் பெயர்',
    customerFullNamePlaceholder: 'உங்கள் முழுப் பெயரை உள்ளிடவும்',
    customerEmailOptional: 'மின்னஞ்சல் (விருப்பம்)',
    customerAddressOptional: 'முகவரி (விருப்பம்)',
    customerResendOtp: 'மீண்டும் OTP அனுப்பு',
    customerChangeMobile: 'மொபைல் மாற்று',
    customerVerifiedMobile: 'சரிபார்க்கப்பட்ட மொபைல்',
    customerUnverifiedMobile: 'சரிபார்க்கப்படாத மொபைல்',
    customerPendingVerification: 'சரிபார்ப்பு நிலுவையில்',
    customerRejectedVerification: 'சரிபார்ப்பு நிராகரிக்கப்பட்டது',
    customerVerifyViaWhatsApp: 'WhatsApp மூலம் சரிபார்க்கவும்',
    customerCopyMessage: 'செய்தியை நகலெடு',
    customerCopied: 'நகலெடுக்கப்பட்டது!',
    customerContinueToPortal: 'வாடிக்கையாளர் தளத்திற்குச் செல்லவும்',
    customerManualWaTitle: 'இலவச WhatsApp சரிபார்ப்பு',
    customerManualWaDesc:
      'உங்கள் பதிவு செய்யப்பட்ட WhatsApp எண்ணிலிருந்து இந்த செய்தியை KMS Auto Traders அதிகாரப்பூர்வ WhatsApp Business எண்ணுக்கு அனுப்பவும்.',
    customerManualWaNoAutoNotice:
      'பட்டனை கிளிக் செய்வதால் கணக்கு தானாக சரிபார்க்கப்படாது. WhatsApp அனுப்பிய எண் உங்கள் பதிவு செய்யப்பட்ட எண்ணுடன் பொருந்துகிறதா என்பதை உரிமையாளர்/நிர்வாகி கைமுறையாக சரிபார்ப்பார்.',
    customerManualWaRefreshStatus: 'நிலையைப் புதுப்பி',
    customerSignInTab: 'உள்நுழைக',
    customerRegisterTab: 'புதிய பதிவு',
    customerPasswordLabel: 'கடவுச்சொல்',
    customerConfirmPasswordLabel: 'கடவுச்சொல்லை உறுதிப்படுத்தவும்',
    customerRegisterBtn: 'இலவச கணக்கை உருவாக்கவும்',
    customerRegistering: 'கணக்கு உருவாக்கப்படுகிறது...',
    customerForgotPassword: 'கடவுச்சொல் மறந்துவிட்டதா?',
    customerResetPasswordTitle: 'கடவுச்சொல் மீட்டமை',
    customerRecoveryCodeLabel: 'மீட்பு குறியீடு',
    customerResetPasswordBtn: 'கடவுச்சொல்லை மீட்டமைக்கவும்',
    customerResetting: 'மீட்டமைக்கப்படுகிறது...',
    customerEditProfile: 'சுயவிவரத்தைத் திருத்து',
    customerSaveProfile: 'சேமிக்கவும்',
    customerCancelEdit: 'ரத்து செய்',
    customerHeaderTitle: 'வாடிக்கையாளர் தளம் · KMS Auto Traders',
    customerHeaderSubtitle: 'சில்லறை & கணக்கு',
    mechanicHeaderTitle: 'மெக்கானிக் சிறப்பு விலை தளம்',
    signedInAs: 'உள்நுழைந்தவர்',
    catalogTab: 'உதிரிபாகங்கள் பட்டியல்',
    tradeCatalogTab: 'மெக்கானிக் பட்டியல்',
    ordersTab: 'எனது ஆர்டர்கள்',
    ledgerTab: 'கணக்குப் புத்தகம்',
    enquiryBtn: 'விசாரணைப் படிவம்',
    adminDashboardTitle: 'நிர்வாகி டாஷ்போர்டு',
    staffDashboardTitle: 'ஊழியர் டாஷ்போர்டு',
    overviewTab: 'மேலோட்டம்',
    inventoryTab: 'பொருட்கள் & இருப்பு',
    ordersQueueTab: 'ஆர்டர்கள்',
    salesTab: 'விற்பனை பில்கள்',
    batteriesTab: 'பேட்டரி சீரியல்',
    enquiriesTab: 'விசாரணைகள்',
    totalProducts: 'மொத்த பொருட்கள்',
    totalUnits: 'மொத்த இருப்பு',
    lowStock: 'குறைந்த இருப்பு',
    pendingOrders: 'நிலுவை ஆர்டர்கள்',
    todaySales: 'இன்றைய விற்பனை',
    totalInvoices: 'மொத்த பில்கள்',
    customers: 'வாடிக்கையாளர்கள்',
    mechanics: 'மெக்கானிக்குகள்',
    openEnquiries: 'திறந்த விசாரணைகள்',
    searchCatalogPlaceholder: 'பொருள் பெயர், SKU, பிராண்ட் அல்லது பிரிவு மூலம் தேடுக...',
    searchSerialPlaceholder: 'சீரியல் எண், SKU, பொருள் அல்லது வாடிக்கையாளர் மூலம் தேடுக...',
    noRecords: 'பொருத்தமான பதிவுகள் இல்லை.',
    product: 'பொருள்',
    sku: 'SKU',
    category: 'பிரிவு',
    mrp: 'MRP',
    retail: 'சில்லறை',
    mechanic: 'மெக்கானிக்',
    purchase: 'கொள்முதல்',
    stock: 'இருப்பு',
    status: 'நிலை',
    invoiceNo: 'பில் எண்',
    date: 'தேதி',
    buyer: 'வாங்குபவர்',
    payment: 'கட்டணம்',
    total: 'மொத்தம்',
    orderNo: 'ஆர்டர் எண்',
    customer: 'வாடிக்கையாளர்',
    amount: 'தொகை',
    serialNumber: 'சீரியல் எண்',
    warrantyExpiry: 'உத்தரவாத முடிவு',
    updateStatus: 'நிலையை மாற்று',
    ownerRestrictedNote:
      'காப்புப் பிரதிகள், பாதுகாப்பு பதிவுகள், விலை விதி மாற்றங்கள் மற்றும் பயனர் உரிமை மாற்றங்கள் உரிமையாளர் டாஷ்போர்டுக்கு மட்டுமே உரியவை.',
    staffProtectedNote:
      'ஊழியர் பார்வையில் MRP, சில்லறை விலை, இருப்பு, ஆர்டர்கள், பில்கள் மற்றும் பேட்டரி சீரியல் மட்டுமே காட்டப்படும். கொள்முதல் மற்றும் மெக்கானிக் விலைகள் மறைக்கப்பட்டுள்ளன.',
    mechanicSheetNotice:
      'உங்கள் செயலில் உள்ள Google Sheets USERS மெக்கானிக் பயனர்பெயர் அல்லது 10 இலக்க மொபைல் எண் மற்றும் கடவுச்சொல் மூலம் உள்நுழைக.',
    unexpectedResponse: 'சர்வரில் இருந்து எதிர்பாராத பதில் கிடைத்தது. மீண்டும் முயற்சிக்கவும்.',
    authFailed: 'உள்நுழைவு தோல்வியடைந்தது',
    unableToSignIn: 'உள்நுழைய முடியவில்லை',
    homeEnquiryBtn: 'உதிரிபாகங்கள் விசாரணை',
    homeMechanicLogin: 'மெக்கானிக் உள்நுழைவு',
    homeCustomerLogin: 'வாடிக்கையாளர் உள்நுழைவு',
    homeHeroTag: 'சில்லறை மற்றும் மொத்த இரு சக்கர உதிரிபாகங்கள்',
    homeHeroSubtitle: 'அசல் இரு சக்கர உதிரிபாகங்கள், பேட்டரிகள் & உபகரணங்கள்',
    homeHeroDesc:
      'உறுதி செய்யப்பட்ட தரம், பேட்டரி உத்தரவாத பதிவு மற்றும் விரைவான கவுன்டர் சேவையுடன் இரு சக்கர வாகன உதிரிபாகங்களை வழங்கும் நம்பகமான நிறுவனம்.',
    homeSendEnquiry: 'உதிரிபாகங்கள் விசாரணை அனுப்புக',
    homeSupplyHeading: 'நாங்கள் வழங்குவவை',
    homeSupplySub: 'முன்னணி இரு சக்கர வாகன பிராண்டுகளுக்கான தரமான இருப்பு',
    homeCard1Title: 'அசல் உதிரிபாகங்கள்',
    homeCard1Desc:
      'பிரேக் பேடுகள், செயின் கிட்கள், பில்டர்கள், கேபிள்கள், ஆயில்கள் மற்றும் மின் உபகரணங்கள்.',
    homeCard2Title: 'பேட்டரி உத்தரவாத கண்காணிப்பு',
    homeCard2Desc:
      'ஒவ்வொரு பேட்டரி விற்பனையும் சீரியல் எண் மூலம் பதிவு செய்யப்படுகிறது.',
    homeCard3Title: 'சில்லறை & வொர்க்ஷாப் விநியோகம்',
    homeCard3Desc:
      'இரு சக்கர வொர்க்ஷாப்களுக்கு விரைவான மற்றும் நம்பகமான மொத்த விநியோகம்.',
    homeFooterNote: 'KMS Auto Traders · சில்லறை & மொத்த இரு சக்கர உதிரிபாகங்கள்',
    homeFooterEnquiry: 'உதிரிபாகங்கள் விசாரணைப் படிவம்',
    availabilityHeading: 'நேரடி பொருள் இருப்பு நிலை',
    availabilitySub:
      'செயலில் உள்ள பொருட்களின் இருப்பு நிலையைக் காண்க. விலை விவரங்களுக்கு கவுன்டரை தொடர்பு கொள்ளவும்.',
    availabilitySearchPlaceholder: 'பொருள் பெயர், பிரிவு அல்லது பிராண்ட் மூலம் தேடுக...',
    availabilityAllCategories: 'அனைத்து பிரிவுகள்',
    groupAmaronBatteries: 'அமரான் பேட்டரிகள்',
    groupEngineOils: 'என்ஜின் ஆயில்கள்',
    groupTwoWheelerTyres: 'இரு சக்கர டயர்கள்',
    groupSpareParts: 'உதிரிபாகங்கள்',
    statusInStock: 'கையிருப்பில் உள்ளது',
    statusLowStock: 'குறைந்த இருப்பு',
    statusOutOfStock: 'கையிருப்பில் இல்லை',
    availabilityEmpty: 'இந்த தேடலுக்குப் பொருந்தும் பொருட்கள் தற்போது இல்லை.',
    availabilityLoading: 'இருப்பு நிலை சரிபார்க்கப்படுகிறது...',
    availabilityError: 'இருப்பு நிலையை தற்போது ஏற்ற முடியவில்லை.',
    availabilityBrandLabel: 'பிராண்ட்',
    availabilityEnquireBtn: 'விலை விசாரிக்க',
    availabilityItemsSuffix: 'பொருட்கள்',
    specialOffersHeading: 'சிறப்பு சலுகைகள்',
    specialOffersSub: 'KMS Auto Traders வழங்கும் வரையறுக்கப்பட்ட கால சிறப்பு உதிரிபாக சலுகைகள்.',
    specialOffersEnquire: 'விசாரிக்க',
    specialOffersPriceLabel: 'சலுகை விலை',
    specialOffersValidTill: 'செல்லுபடியாகும் தேதி',
    specialOffersDefaultBadge: 'சிறப்பு சலுகை',
    specialOffersBrandLabel: 'பிராண்ட்',
  },
} as const;
