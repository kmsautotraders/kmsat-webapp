import crypto from 'crypto';
import { atomicWriteJsonFile, validateAndNormalizeAppsScriptUrl } from './appsScriptSettings.ts';

export type AppsScriptAuthRole = 'OWNER' | 'MECHANIC';

export interface PersistedAppsScriptSession {
  urlKey: string;
  role: AppsScriptAuthRole;
  username: string;
  tokenCipher: string;
  issuedAt: string;
  expiresAt: number;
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
    return `${parsed.origin}${parsed.pathname}`;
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
      if (Number.isFinite(expNum) && expNum > now) {
        return Math.max(now + 60_000, expNum - EXPIRY_SAFETY_MARGIN_MS);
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
    if (rawRole === 'OWNER' || rawRole === 'MECHANIC') {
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
  role: AppsScriptAuthRole;
  token: string;
  encryptionSecret: string;
  now?: number;
}): PersistedAppsScriptSession | null {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  const cleanToken = String(opts.token || '').trim();
  const cleanUser = String(opts.username || '').trim().toLowerCase() || (opts.role === 'OWNER' ? 'owner' : 'mechanic');
  if (!urlKey || !cleanToken) return null;
  const embeddedRole = extractAppsScriptTokenRole(cleanToken);
  if (opts.role === 'MECHANIC' && embeddedRole === 'OWNER') {
    throw new Error('Security policy violation: Mechanic session cannot store an Owner token.');
  }

  const now = opts.now ?? Date.now();
  const entry: PersistedAppsScriptSession = {
    urlKey,
    role: opts.role,
    username: cleanUser,
    tokenCipher: sealAppsScriptToken(cleanToken, opts.encryptionSecret),
    issuedAt: new Date(now).toISOString(),
    expiresAt: extractAppsScriptTokenExpiry(cleanToken, now),
  };

  const latest = opts.loadLatestStore();
  const existing = Array.isArray(latest.APPS_SCRIPT_SESSIONS) ? latest.APPS_SCRIPT_SESSIONS : [];
  const filtered = existing.filter((item) => {
    if (!item || Number(item.expiresAt) <= now) return false;
    if (item.urlKey !== urlKey) return true;
    if (opts.role === 'OWNER' && item.role === 'OWNER') return false;
    if (item.role === opts.role && item.username.toLowerCase() === cleanUser) return false;
    return true;
  });

  const nextStore: T = {
    ...latest,
    APPS_SCRIPT_SESSIONS: [entry, ...filtered].slice(0, 25),
  };
  atomicWriteJsonFile(opts.storePath, nextStore);
  return entry;
}

export function readPersistedAppsScriptToken<T extends StoreWithAppsScriptSessions>(opts: {
  store: T;
  rawUrl: string;
  role: AppsScriptAuthRole;
  username?: string;
  encryptionSecret: string;
  allowOwnerFallback?: boolean;
  now?: number;
}): { token: string; username: string; role: AppsScriptAuthRole; expiresAt: number } | null {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  if (!urlKey) return null;

  const now = opts.now ?? Date.now();
  const list = Array.isArray(opts.store.APPS_SCRIPT_SESSIONS) ? opts.store.APPS_SCRIPT_SESSIONS : [];
  const cleanUser = String(opts.username || '').trim().toLowerCase();

  const tryDecrypt = (candidate: PersistedAppsScriptSession | undefined, enforceNotOwner = false) => {
    if (!candidate) return null;
    if (candidate.urlKey !== urlKey || Number(candidate.expiresAt) <= now) return null;
    const token = unsealAppsScriptToken(candidate.tokenCipher, opts.encryptionSecret);
    if (!token) return null;
    if (enforceNotOwner && extractAppsScriptTokenRole(token) === 'OWNER') {
      return null;
    }
    return {
      token,
      username: candidate.username,
      role: candidate.role,
      expiresAt: candidate.expiresAt,
    };
  };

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
          const ok = tryDecrypt(s, false);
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
}): { active: boolean; username: string; role: AppsScriptAuthRole | ''; expiresAt: number; urlKey: string } {
  const urlKey = getNormalizedAppsScriptKey(opts.rawUrl);
  const found = readPersistedAppsScriptToken({
    store: opts.store,
    rawUrl: opts.rawUrl,
    role: opts.role,
    username: opts.username,
    encryptionSecret: opts.encryptionSecret,
    now: opts.now,
  });
  if (!found) {
    return { active: false, username: '', role: '', expiresAt: 0, urlKey };
  }
  return {
    active: true,
    username: found.username,
    role: found.role,
    expiresAt: found.expiresAt,
    urlKey,
  };
}
