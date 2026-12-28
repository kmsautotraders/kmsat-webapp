import crypto from 'crypto';
import { atomicWriteJsonFile, validateAndNormalizeAppsScriptUrl } from './appsScriptSettings.ts';

export type AppsScriptAuthRole = 'OWNER' | 'STAFF' | 'MECHANIC';
export type AppsScriptSessionStatus = 'AUTHENTICATED' | 'EXPIRED' | 'NOT_AUTHENTICATED';

export interface PersistedAppsScriptSession {
  urlKey: string;
  role: AppsScriptAuthRole;
  username: string;
  portalUsername?: string;
  portalUserId?: string;
  tokenCipher: string;
  issuedAt: string;
  expiresAt: number;
  expired?: boolean;
  expiredAt?: number;
}

export interface StoreWithAppsScriptSessions {
  APPS_SCRIPT_SESSIONS?: PersistedAppsScriptSession[];
}

const DEFAULT_TOKEN_TTL_MS = 6 * 24 * 60 * 60 * 1000;
const EXPIRY_SAFETY_MARGIN_MS = 60 * 1000;

export function getNormalizedAppsScriptKey(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';
  const validated = validateAndNormalizeAppsScriptUrl(trimmed);
  if (validated.ok) {
    return validated.normalizedUrl;
  }
  try {
    const parsed = new URL(trimmed);
    const cleanPath = parsed.pathname.replace(/\/+$/, '') || parsed.pathname;
    return `${parsed.origin}${cleanPath}`;
  } catch {
    return trimmed;
  }
}

export function extractAppsScriptTokenExpiry(token: string, now = Date.now()): number {
  const clean = String(token || '').trim();
  const dotIdx = clean.indexOf('.');
  if (dotIdx > 0) {
    const payloadPart = clean.slice(0, dotIdx);
    try {
      const jsonStr = Buffer.from(payloadPart, 'base64url').toString('utf8');
      const parsed = JSON.parse(jsonStr) as { exp?: unknown };
      const expNum = Number(parsed?.exp);
      if (Number.isFinite(expNum) && expNum > 0) {
        if (expNum <= now) {
          return expNum;
        }
        if (expNum - now <= EXPIRY_SAFETY_MARGIN_MS) {
          return expNum;
        }
        return expNum - EXPIRY_SAFETY_MARGIN_MS;
      }
    } catch {
      // Opaque non-JWT token format: fall back to standard session TTL
    }
  }
  return now + DEFAULT_TOKEN_TTL_MS;
}

export function extractAppsScriptTokenRole(token: string): AppsScriptAuthRole | '' {
  const clean = String(token || '').trim();
  const dotIdx = clean.indexOf('.');
  if (dotIdx <= 0) return '';
  try {
    const jsonStr = Buffer.from(clean.slice(0, dotIdx), 'base64url').toString('utf8');
    const parsed = JSON.parse(jsonStr) as { role?: unknown; r?: unknown };
    const rawRole = String(parsed?.role ?? parsed?.r ?? '').trim().toUpperCase();
    if (rawRole === 'OWNER' || rawRole === 'STAFF' || rawRole === 'MECHANIC') {
      return rawRole;
    }
  } catch {
    // Non-JSON payload
  }
  return '';
}

function deriveEncryptionKey(secret: string): Buffer {
  return crypto.createHash('sha256').update(`kms-gas-session-v1:${secret}`, 'utf8').digest();
}

export function sealAppsScriptToken(token: string, encryptionSecret: string): string {
  const clean = String(token || '').trim();
  const secret = String(encryptionSecret || '').trim();
  if (!secret) {
    return `plain:v1:${Buffer.from(clean, 'utf8').toString('base64url')}`;
  }
  const key = deriveEncryptionKey(secret);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64url')}:${tag.toString('base64url')}:${encrypted.toString('base64url')}`;
}

export function unsealAppsScriptToken(cipherText: string, encryptionSecret: string): string {
  const raw = String(cipherText || '').trim();
  if (!raw) return '';
  if (raw.startsWith('plain:v1:')) {
    try {
      return Buffer.from(raw.slice('plain:v1:'.length), 'base64url').toString('utf8').trim();
    } catch {
      return '';
    }
  }
  if (raw.startsWith('enc:v1:')) {
    const secret = String(encryptionSecret || '').trim();
    if (!secret) return '';
    const parts = raw.slice('enc:v1:'.length).split(':');
    if (parts.length !== 3) return '';
    try {
      const iv = Buffer.from(parts[0], 'base64url');
      const tag = Buffer.from(parts[1], 'base64url');
      const encrypted = Buffer.from(parts[2], 'base64url');
      const key = deriveEncryptionKey(secret);
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
      decipher.setAuthTag(tag);
      const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
      return decrypted.trim();
    } catch {
      return '';
    }
  }
  return '';
}

export function persistAppsScriptSessionToken<T extends StoreWithAppsScriptSessions>(opts: {
  storePath: string;
  loadLatestStore: () => T;
  rawUrl: string;
  username: string;
  portalUsername?: string;
  portalUserId?: string;
  role: AppsScriptAuthRole;
  token: string;
  encryptionSecret: string;
  now?: number;
}): PersistedAppsScriptSession | null {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  const cleanToken = String(opts.token || '').trim();
  const cleanUser =
    String(opts.username || '').trim().toLowerCase() ||
    (opts.role === 'OWNER' ? 'owner' : opts.role === 'STAFF' ? 'staff' : 'mechanic');
  const cleanPortalUser = String(opts.portalUsername || '').trim().toLowerCase();
  const cleanPortalUserId = String(opts.portalUserId || '').trim();
  if (!urlKey || !cleanToken) return null;
  const embeddedRole = extractAppsScriptTokenRole(cleanToken);
  if (embeddedRole && embeddedRole !== opts.role) {
    throw new Error(`Security policy violation: ${opts.role} session cannot store a ${embeddedRole} token.`);
  }

  const now = opts.now ?? Date.now();
  const expiresAt = extractAppsScriptTokenExpiry(cleanToken, now);
  if (expiresAt <= now) {
    throw new Error('Apps Script session token is already expired.');
  }

  const entry: PersistedAppsScriptSession = {
    urlKey,
    role: opts.role,
    username: cleanUser,
    ...(cleanPortalUser ? { portalUsername: cleanPortalUser } : {}),
    ...(cleanPortalUserId ? { portalUserId: cleanPortalUserId } : {}),
    tokenCipher: sealAppsScriptToken(cleanToken, opts.encryptionSecret),
    issuedAt: new Date(now).toISOString(),
    expiresAt,
    expired: false,
  };

  const latest = opts.loadLatestStore();
  const existing = Array.isArray(latest.APPS_SCRIPT_SESSIONS) ? latest.APPS_SCRIPT_SESSIONS : [];
  const filtered = existing.filter((item) => {
    if (!item) return false;
    if (item.urlKey !== urlKey) return Number(item.expiresAt) > now && !item.expired;
    if (opts.role === 'OWNER' && item.role === 'OWNER') return false;
    if (item.role === opts.role && item.username.toLowerCase() === cleanUser) return false;
    return Number(item.expiresAt) > now && !item.expired;
  });

  const nextStore: T = {
    ...latest,
    APPS_SCRIPT_SESSIONS: [entry, ...filtered].slice(0, 25),
  };
  atomicWriteJsonFile(opts.storePath, nextStore);
  return entry;
}

export function markPersistedAppsScriptSessionExpired<T extends StoreWithAppsScriptSessions>(opts: {
  storePath: string;
  loadLatestStore: () => T;
  rawUrl: string;
  role: AppsScriptAuthRole;
  username?: string;
  now?: number;
}): void {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  if (!urlKey) return;
  const now = opts.now ?? Date.now();
  const cleanUser = String(opts.username || '').trim().toLowerCase();
  const latest = opts.loadLatestStore();
  const existing = Array.isArray(latest.APPS_SCRIPT_SESSIONS) ? latest.APPS_SCRIPT_SESSIONS : [];

  let updatedAny = false;
  const next = existing.map((item) => {
    if (!item) return item;
    if (item.urlKey !== urlKey || item.role !== opts.role) return item;
    if (cleanUser && item.username.toLowerCase() !== cleanUser) return item;
    updatedAny = true;
    return {
      ...item,
      tokenCipher: '',
      expired: true,
      expiredAt: now,
      expiresAt: Math.min(Number(item.expiresAt || now), now),
    };
  });

  if (!updatedAny) {
    next.unshift({
      urlKey,
      role: opts.role,
      username:
        cleanUser || (opts.role === 'OWNER' ? 'owner' : opts.role === 'STAFF' ? 'staff' : 'mechanic'),
      tokenCipher: '',
      issuedAt: new Date(now).toISOString(),
      expiresAt: now,
      expired: true,
      expiredAt: now,
    });
  }

  const nextStore: T = {
    ...latest,
    APPS_SCRIPT_SESSIONS: next.slice(0, 25),
  };
  atomicWriteJsonFile(opts.storePath, nextStore);
}

export function readPersistedAppsScriptToken<T extends StoreWithAppsScriptSessions>(opts: {
  store: T;
  rawUrl: string;
  role: AppsScriptAuthRole;
  username?: string;
  encryptionSecret: string;
  allowOwnerFallback?: boolean;
  now?: number;
}): {
  token: string;
  username: string;
  portalUsername?: string;
  portalUserId?: string;
  role: AppsScriptAuthRole;
  expiresAt: number;
} | null {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  if (!urlKey) return null;

  const now = opts.now ?? Date.now();
  const list = Array.isArray(opts.store.APPS_SCRIPT_SESSIONS) ? opts.store.APPS_SCRIPT_SESSIONS : [];
  const cleanUser = String(opts.username || '').trim().toLowerCase();

  const tryDecrypt = (
    candidate: PersistedAppsScriptSession | undefined,
    enforceNotOwner = false,
    allowOwnerRole = false
  ) => {
    if (!candidate || candidate.expired || !candidate.tokenCipher) return null;
    if (candidate.urlKey !== urlKey || Number(candidate.expiresAt) <= now) return null;
    const token = unsealAppsScriptToken(candidate.tokenCipher, opts.encryptionSecret);
    if (!token) return null;
    const embeddedRole = extractAppsScriptTokenRole(token);
    if (enforceNotOwner && embeddedRole === 'OWNER') {
      return null;
    }
    if (opts.role === 'OWNER' && embeddedRole && embeddedRole !== 'OWNER') {
      return null;
    }
    if (opts.role === 'STAFF' && embeddedRole && embeddedRole !== 'STAFF') {
      return null;
    }
    if (opts.role === 'MECHANIC' && embeddedRole && embeddedRole !== 'MECHANIC') {
      if (!(allowOwnerRole && candidate.role === 'OWNER' && embeddedRole === 'OWNER')) {
        return null;
      }
    }
    return {
      token,
      username: candidate.username,
      ...(candidate.portalUsername ? { portalUsername: candidate.portalUsername } : {}),
      ...(candidate.portalUserId ? { portalUserId: candidate.portalUserId } : {}),
      role: candidate.role,
      expiresAt: candidate.expiresAt,
    };
  };

  if (opts.role === 'STAFF') {
    if (cleanUser) {
      const exactStaff = tryDecrypt(
        list.find((s) => s.urlKey === urlKey && s.role === 'STAFF' && s.username.toLowerCase() === cleanUser)
      );
      if (exactStaff) return exactStaff;
    } else {
      for (const s of list) {
        if (s.urlKey === urlKey && s.role === 'STAFF') {
          const ok = tryDecrypt(s);
          if (ok) return ok;
        }
      }
    }
    return null;
  }

  if (opts.role === 'MECHANIC') {
    const enforceNotOwner = !opts.allowOwnerFallback;
    if (cleanUser) {
      const exactMech = tryDecrypt(
        list.find((s) => s.urlKey === urlKey && s.role === 'MECHANIC' && s.username.toLowerCase() === cleanUser),
        enforceNotOwner
      );
      if (exactMech) return exactMech;
    } else {
      for (const s of list) {
        if (s.urlKey === urlKey && s.role === 'MECHANIC') {
          const ok = tryDecrypt(s, enforceNotOwner);
          if (ok) return ok;
        }
      }
    }
    if (opts.allowOwnerFallback) {
      for (const s of list) {
        if (s.urlKey === urlKey && s.role === 'OWNER') {
          const ok = tryDecrypt(s, false, true);
          if (ok) return ok;
        }
      }
    }
    return null;
  }

  // OWNER lookup
  if (cleanUser) {
    const exactOwner = tryDecrypt(
      list.find((s) => s.urlKey === urlKey && s.role === 'OWNER' && s.username.toLowerCase() === cleanUser)
    );
    if (exactOwner) return exactOwner;
  }
  for (const s of list) {
    if (s.urlKey === urlKey && s.role === 'OWNER') {
      const ok = tryDecrypt(s);
      if (ok) return ok;
    }
  }
  return null;
}

export function clearPersistedAppsScriptTokens<T extends StoreWithAppsScriptSessions>(opts: {
  storePath: string;
  loadLatestStore: () => T;
  rawUrl?: string;
  role?: AppsScriptAuthRole;
  username?: string;
}): void {
  const latest = opts.loadLatestStore();
  const existing = Array.isArray(latest.APPS_SCRIPT_SESSIONS) ? latest.APPS_SCRIPT_SESSIONS : [];
  if (existing.length === 0) return;

  const targetUrlKey = opts.rawUrl ? getNormalizedAppsScriptKey(opts.rawUrl) : '';
  const targetUser = String(opts.username || '').trim().toLowerCase();
  const next = existing.filter((item) => {
    if (!item) return false;
    if (!targetUrlKey) return false;
    if (item.urlKey !== targetUrlKey) return true;
    if (opts.role && item.role !== opts.role) return true;
    if (targetUser && item.username.toLowerCase() !== targetUser) return true;
    return false;
  });

  if (next.length === existing.length) return;
  const nextStore: T = {
    ...latest,
    APPS_SCRIPT_SESSIONS: next,
  };
  atomicWriteJsonFile(opts.storePath, nextStore);
}

export function getPersistedAppsScriptSessionStatus<T extends StoreWithAppsScriptSessions>(opts: {
  store: T;
  rawUrl: string;
  role: AppsScriptAuthRole;
  username?: string;
  encryptionSecret: string;
  now?: number;
}): {
  status: AppsScriptSessionStatus;
  active: boolean;
  expired: boolean;
  username: string;
  portalUsername: string;
  role: AppsScriptAuthRole | '';
  expiresAt: number;
  expiredAt: number;
  urlKey: string;
} {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  const now = opts.now ?? Date.now();
  const found = readPersistedAppsScriptToken({
    store: opts.store,
    rawUrl: opts.rawUrl,
    role: opts.role,
    username: opts.username,
    encryptionSecret: opts.encryptionSecret,
    now,
  });
  if (found) {
    return {
      status: 'AUTHENTICATED',
      active: true,
      expired: false,
      username: found.username,
      portalUsername: found.portalUsername || '',
      role: found.role,
      expiresAt: found.expiresAt,
      expiredAt: 0,
      urlKey,
    };
  }

  const list = Array.isArray(opts.store.APPS_SCRIPT_SESSIONS) ? opts.store.APPS_SCRIPT_SESSIONS : [];
  const cleanUser = String(opts.username || '').trim().toLowerCase();
  const expiredMatch = list.find(
    (s) =>
      s &&
      s.urlKey === urlKey &&
      s.role === opts.role &&
      (!cleanUser || s.username.toLowerCase() === cleanUser) &&
      (Boolean(s.expired) || Number(s.expiresAt) <= now)
  );
  if (expiredMatch) {
    return {
      status: 'EXPIRED',
      active: false,
      expired: true,
      username: expiredMatch.username,
      portalUsername: expiredMatch.portalUsername || '',
      role: expiredMatch.role,
      expiresAt: Number(expiredMatch.expiresAt || 0),
      expiredAt: Number(expiredMatch.expiredAt || expiredMatch.expiresAt || now),
      urlKey,
    };
  }

  return {
    status: 'NOT_AUTHENTICATED',
    active: false,
    expired: false,
    username: '',
    portalUsername: '',
    role: '',
    expiresAt: 0,
    expiredAt: 0,
    urlKey,
  };
}
