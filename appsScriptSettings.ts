import fs from 'fs';
import path from 'path';

export type PublicHomeGroupKey =
  | 'amaron_batteries'
  | 'engine_oils'
  | 'two_wheeler_tyres';

export interface PublicHomeVisibilityConfig {
  enabled: boolean;
  hiddenGroups: PublicHomeGroupKey[];
  hiddenCategories: string[];
  hiddenBrands: string[];
  maxItemsPerGroup: number;
}

export interface HomeOfferSlotItem {
  slot: 1 | 2;
  productId: string;
  active: boolean;
  offerTitle: string;
  offerDescription: string;
  offerBadge: string;
  offerPrice: number | null;
  discountText: string;
  startDate: string;
  expiryDate: string;
}

export type HomeOffersPublishStatus = 'DRAFT' | 'UNPUBLISHED' | 'PUBLISHED' | 'EXPIRED';

export interface HomeOffersConfig {
  enabled: boolean;
  publishStatus?: HomeOffersPublishStatus;
  offers: [HomeOfferSlotItem, HomeOfferSlotItem];
  publishedAt?: string;
  publishedBy?: string;
  unpublishedAt?: string;
  unpublishedBy?: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface OwnerNotificationPrefs {
  whatsappEnabled: boolean;
  smsEnabled: boolean;
  ownerMobileNumber: string;
  updatedAt?: string;
  updatedBy?: string;
}

export interface WhatsAppOtpLiveTestRecord {
  status: 'NOT_TESTED' | 'PASSED' | 'FAILED';
  testedAt?: string;
  testedBy?: string;
  provider?: 'META_CLOUD_API' | 'WHATSAPP_WEBHOOK' | null;
  mobileMasked?: string;
  providerMessageId?: string;
  error?: string;
}

export interface PersistentSettingsShape {
  businessName: string;
  subtitle: string;
  currency: string;
  appsScriptUrl: string;
  customerPointsPer100: number;
  mechanicPointsPer100: number;
  pointValueInr: number;
  publicHomeVisibility?: PublicHomeVisibilityConfig;
  homeOffers?: HomeOffersConfig;
  homeHeroImageUrl?: string;
  ownerNotificationPrefs?: OwnerNotificationPrefs;
  whatsappOtpLiveTest?: WhatsAppOtpLiveTestRecord;
  updatedAt?: string;
  settingsVersion?: number;
}

export interface StoreWithSettingsShape {
  SETTINGS: PersistentSettingsShape;
}

export function validateAndNormalizeAppsScriptUrl(
  rawUrl: string
): { ok: true; url: URL; normalizedUrl: string } | { ok: false; error: string } {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Save your Google Apps Script Web App URL first.' };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, error: 'Invalid Apps Script URL format.' };
  }
  if (parsed.hostname === 'docs.google.com') {
    return {
      ok: false,
      error:
        'You pasted a Google Sheets spreadsheet link. Paste your deployed Google Apps Script Web App URL (https://script.google.com/macros/s/.../exec) instead.',
    };
  }
  if (parsed.protocol !== 'https:' || parsed.hostname !== 'script.google.com') {
    return {
      ok: false,
      error: 'Apps Script URL must be hosted on https://script.google.com/macros/s/.../exec',
    };
  }
  if (parsed.pathname.endsWith('/dev')) {
    return {
      ok: false,
      error:
        'You pasted the /dev test URL. In Apps Script click Deploy > New deployment > Web app and copy the /exec URL.',
    };
  }
  // Strip any trailing query/hash/slash so the authoritative base URL is always the clean /exec endpoint
  const cleanPathname = parsed.pathname.replace(/\/+$/, '') || parsed.pathname;
  const normalized = new URL(`${parsed.origin}${cleanPathname}`);
  return { ok: true, url: normalized, normalizedUrl: normalized.toString() };
}

export function atomicWriteJsonFile(filePath: string, payload: unknown): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2, 8)}`;
  const serialized = JSON.stringify(payload, null, 2);
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

/**
 * Prevents slow background/async handlers (e.g. product sync, batch import)
 * that loaded a StoreData snapshot earlier from overwriting newer SETTINGS written
 * concurrently to disk by PUT /api/owner/settings.
 */
export function preserveNewerDiskSettings<T extends StoreWithSettingsShape>(
  storePath: string,
  storeBeingSaved: T
): T {
  try {
    if (!fs.existsSync(storePath)) return storeBeingSaved;
    const raw = fs.readFileSync(storePath, 'utf8');
    const disk = JSON.parse(raw) as Partial<StoreWithSettingsShape>;
    const diskSettings = disk?.SETTINGS;
    if (!diskSettings || typeof diskSettings !== 'object') return storeBeingSaved;

    const diskVer = Number(diskSettings.settingsVersion || 0);
    const snapshotVer = Number(storeBeingSaved.SETTINGS?.settingsVersion || 0);
    const diskUpdatedAt = Date.parse(String(diskSettings.updatedAt || '')) || 0;
    const snapshotUpdatedAt = Date.parse(String(storeBeingSaved.SETTINGS?.updatedAt || '')) || 0;

    if (diskVer > snapshotVer || (diskVer === snapshotVer && diskUpdatedAt > snapshotUpdatedAt)) {
      return {
        ...storeBeingSaved,
        SETTINGS: {
          ...storeBeingSaved.SETTINGS,
          ...diskSettings,
        },
      };
    }
  } catch {
    // If disk cannot be parsed right now, proceed with caller's store
  }
  return storeBeingSaved;
}

export function saveAuthoritativeSettings<T extends StoreWithSettingsShape>(opts: {
  storePath: string;
  loadLatestStore: () => T;
  appsScriptUrl?: unknown;
  businessName?: unknown;
  subtitle?: unknown;
  currency?: unknown;
  customerPointsPer100?: number;
  mechanicPointsPer100?: number;
  pointValueInr?: number;
}): {
  ok: true;
  store: T;
  settings: PersistentSettingsShape;
  previousAppsScriptUrl: string;
  urlChanged: boolean;
} | {
  ok: false;
  error: string;
} {
  const latestStore = opts.loadLatestStore();
  const previousAppsScriptUrl = String(latestStore.SETTINGS?.appsScriptUrl || '').trim();

  let nextAppsScriptUrl = previousAppsScriptUrl;
  if (opts.appsScriptUrl !== undefined) {
    const rawInput = String(opts.appsScriptUrl || '').trim();
    if (rawInput === '') {
      nextAppsScriptUrl = '';
    } else {
      const check = validateAndNormalizeAppsScriptUrl(rawInput);
      if (!check.ok) {
        return { ok: false, error: check.error };
      }
      nextAppsScriptUrl = check.normalizedUrl;
    }
  }

  const nextVersion = Math.max(0, Number(latestStore.SETTINGS?.settingsVersion || 0)) + 1;
  const nextSettings: PersistentSettingsShape = {
    ...latestStore.SETTINGS,
    businessName:
      String(opts.businessName || latestStore.SETTINGS?.businessName || 'KMS AUTO TRADERS').trim() ||
      'KMS AUTO TRADERS',
    subtitle:
      String(
        opts.subtitle ||
          latestStore.SETTINGS?.subtitle ||
          'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM'
      ).trim() || 'TWO WHEELER SPARE PARTS STOCK MANAGEMENT SYSTEM',
    currency: String(opts.currency || latestStore.SETTINGS?.currency || 'INR').trim() || 'INR',
    appsScriptUrl: nextAppsScriptUrl,
    customerPointsPer100:
      opts.customerPointsPer100 ?? Number(latestStore.SETTINGS?.customerPointsPer100 ?? 1),
    mechanicPointsPer100:
      opts.mechanicPointsPer100 ?? Number(latestStore.SETTINGS?.mechanicPointsPer100 ?? 2),
    pointValueInr: opts.pointValueInr ?? Number(latestStore.SETTINGS?.pointValueInr ?? 1),
    updatedAt: new Date().toISOString(),
    settingsVersion: nextVersion,
  };

  const nextStore: T = {
    ...latestStore,
    SETTINGS: nextSettings,
  };

  atomicWriteJsonFile(opts.storePath, nextStore);

  // Verify read-back directly from disk so silent persistence failures are impossible
  const readBackRaw = fs.readFileSync(opts.storePath, 'utf8');
  const readBackParsed = JSON.parse(readBackRaw) as Partial<StoreWithSettingsShape>;
  const persistedUrl = String(readBackParsed?.SETTINGS?.appsScriptUrl || '').trim();
  if (persistedUrl !== nextAppsScriptUrl) {
    return {
      ok: false,
      error: `Settings persistence verification failed: expected "${nextAppsScriptUrl}", read back "${persistedUrl}".`,
    };
  }

  const prevCheck = previousAppsScriptUrl
    ? validateAndNormalizeAppsScriptUrl(previousAppsScriptUrl)
    : null;
  const previousNormalizedUrl = prevCheck && prevCheck.ok ? prevCheck.normalizedUrl : previousAppsScriptUrl;

  return {
    ok: true,
    store: nextStore,
    settings: nextSettings,
    previousAppsScriptUrl,
    urlChanged: previousNormalizedUrl !== nextAppsScriptUrl,
  };
}
