import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Pool } from 'pg';

export type BackupTier =
  | 'DAILY'
  | 'WEEKLY'
  | 'MONTHLY'
  | 'PRE_DEPLOY'
  | 'PRE_MIGRATION'
  | 'MANUAL';

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = Number(process.env[name]);
  if (Number.isFinite(raw) && raw >= 1 && raw <= 3650) {
    return Math.floor(raw);
  }
  return fallback;
}

export function getTierRetentionLimits(): Record<BackupTier, number> {
  return {
    DAILY: parsePositiveIntEnv('BACKUP_RETENTION_DAILY', 30),
    WEEKLY: parsePositiveIntEnv('BACKUP_RETENTION_WEEKLY', 12),
    MONTHLY: parsePositiveIntEnv('BACKUP_RETENTION_MONTHLY', 12),
    PRE_DEPLOY: parsePositiveIntEnv('BACKUP_RETENTION_PRE_DEPLOY', 10),
    PRE_MIGRATION: parsePositiveIntEnv('BACKUP_RETENTION_PRE_MIGRATION', 20),
    MANUAL: parsePositiveIntEnv('BACKUP_RETENTION_MANUAL', 20),
  };
}

export const TIER_RETENTION_LIMITS: Record<BackupTier, number> = getTierRetentionLimits();

export function getBackupOverdueHours(): number {
  return parsePositiveIntEnv('BACKUP_OVERDUE_HOURS', 26);
}

export function getTierDirName(tier: BackupTier): string {
  switch (tier) {
    case 'DAILY':
      return 'daily';
    case 'WEEKLY':
      return 'weekly';
    case 'MONTHLY':
      return 'monthly';
    case 'PRE_DEPLOY':
      return 'pre-deploy';
    case 'PRE_MIGRATION':
      return 'pre-migration';
    default:
      return 'manual';
  }
}

export function normalizeBackupTier(raw: unknown): BackupTier {
  const s = String(raw || 'MANUAL').trim().toUpperCase().replace(/-/g, '_');
  if (
    s === 'DAILY' ||
    s === 'WEEKLY' ||
    s === 'MONTHLY' ||
    s === 'PRE_DEPLOY' ||
    s === 'PRE_MIGRATION' ||
    s === 'MANUAL'
  ) {
    return s;
  }
  return 'MANUAL';
}

export function isValidBackupId(id: string): boolean {
  return /^pg-backup-\d{14}-[a-f0-9]{6}$/i.test(String(id || '').trim());
}

export function resolveTierBackupDir(rootDir: string, tier: BackupTier): string {
  const base = path.resolve(rootDir);
  const sub = getTierDirName(tier);
  return path.join(base, sub);
}

export type EncryptionKeySource = 'ENV_SECRET' | 'KEY_FILE' | 'MISSING';
export type OffsiteBackupStatus = 'NOT_CONFIGURED' | 'VERIFIED' | 'FAILED';

export interface KeyRingEntry {
  key: Buffer;
  source: Exclude<EncryptionKeySource, 'MISSING'> | 'ENV_PREVIOUS_SECRET';
  fingerprint: string;
}

export function getKeyFingerprint(key: Buffer): string {
  return crypto.createHash('sha256').update(key).digest('hex').slice(0, 12);
}

export function detectBackupKeySource(keyFilePath: string): EncryptionKeySource {
  const envKey = String(process.env.KMS_BACKUP_ENCRYPTION_KEY || '').trim();
  if (/^[a-fA-F0-9]{64}$/.test(envKey)) {
    return 'ENV_SECRET';
  }
  if (fs.existsSync(keyFilePath)) {
    try {
      const raw = fs.readFileSync(keyFilePath, 'utf8').trim();
      if (/^[a-fA-F0-9]{64}$/.test(raw)) {
        return 'KEY_FILE';
      }
    } catch {
      return 'MISSING';
    }
  }
  return 'MISSING';
}

export function loadBackupKey(
  keyFilePath: string,
  options: { allowCreate?: boolean } = {}
): { key: Buffer; source: Exclude<EncryptionKeySource, 'MISSING'>; fingerprint: string } {
  const envAllowCreate = String(process.env.KMS_BACKUP_ALLOW_KEY_GENERATION || '').trim() !== '0';
  const allowCreate = options.allowCreate !== false && envAllowCreate;
  const envKey = String(process.env.KMS_BACKUP_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    if (!/^[a-fA-F0-9]{64}$/.test(envKey)) {
      throw new Error(
        'KMS_BACKUP_ENCRYPTION_KEY is set but invalid; expected a 64-character hex string (32 bytes for AES-256-GCM).'
      );
    }
    const key = Buffer.from(envKey, 'hex');
    return { key, source: 'ENV_SECRET', fingerprint: getKeyFingerprint(key) };
  }

  if (fs.existsSync(keyFilePath)) {
    const raw = fs.readFileSync(keyFilePath, 'utf8').trim();
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === 32) {
      return { key: buf, source: 'KEY_FILE', fingerprint: getKeyFingerprint(buf) };
    }
    throw new Error('Existing backup key file is invalid or corrupted (expected 32-byte hex key).');
  }

  if (!allowCreate) {
    throw new Error(
      'Backup encryption key is missing and automatic key generation is disabled. Configure KMS_BACKUP_ENCRYPTION_KEY in Secret Manager / environment secrets or restore the original key file.'
    );
  }

  const dir = path.dirname(keyFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFilePath, key.toString('hex'), { mode: 0o600 });
  return { key, source: 'KEY_FILE', fingerprint: getKeyFingerprint(key) };
}

/**
 * Returns primary + previous rotation keys (+ key file if distinct) so historical
 * encrypted backups remain decryptable across zero-downtime key rotations.
 */
export function loadBackupKeyRing(keyFilePath: string): KeyRingEntry[] {
  const ring: KeyRingEntry[] = [];
  const seen = new Set<string>();
  const pushKey = (key: Buffer, source: KeyRingEntry['source']) => {
    const fp = getKeyFingerprint(key);
    if (!seen.has(fp)) {
      seen.add(fp);
      ring.push({ key, source, fingerprint: fp });
    }
  };

  const envKey = String(process.env.KMS_BACKUP_ENCRYPTION_KEY || '').trim();
  if (envKey) {
    if (!/^[a-fA-F0-9]{64}$/.test(envKey)) {
      throw new Error('KMS_BACKUP_ENCRYPTION_KEY is invalid; expected a 64-character hex string.');
    }
    pushKey(Buffer.from(envKey, 'hex'), 'ENV_SECRET');
  }

  const prevRaw = String(process.env.KMS_BACKUP_KEY_PREVIOUS || '').trim();
  if (prevRaw) {
    for (const part of prevRaw.split(',').map((s) => s.trim()).filter(Boolean)) {
      if (/^[a-fA-F0-9]{64}$/.test(part)) {
        pushKey(Buffer.from(part, 'hex'), 'ENV_PREVIOUS_SECRET');
      }
    }
  }

  if (fs.existsSync(keyFilePath)) {
    try {
      const raw = fs.readFileSync(keyFilePath, 'utf8').trim();
      const buf = Buffer.from(raw, 'hex');
      if (buf.length === 32) {
        pushKey(buf, 'KEY_FILE');
      }
    } catch {
      // Ignore unreadable key file if another valid key is present
    }
  }

  if (ring.length === 0) {
    throw new Error(
      'No valid backup encryption key found. Set KMS_BACKUP_ENCRYPTION_KEY (or KMS_BACKUP_KEY_PREVIOUS) or restore the original key file.'
    );
  }
  return ring;
}

export function decryptEnvelopeWithKeyRing(
  envelope: EncryptedEnvelope,
  keyFilePath: string
): { plaintext: string; keySource: KeyRingEntry['source']; keyFingerprint: string } {
  const ring = loadBackupKeyRing(keyFilePath);
  const iv = Buffer.from(envelope.iv, 'base64url');
  const tag = Buffer.from(envelope.tag, 'base64url');
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
  let lastErr: unknown;
  for (const entry of ring) {
    try {
      const decipher = crypto.createDecipheriv('aes-256-gcm', entry.key, iv);
      decipher.setAuthTag(tag);
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
      return { plaintext, keySource: entry.source, keyFingerprint: entry.fingerprint };
    } catch (err) {
      lastErr = err;
    }
  }
  throw new Error(
    `Failed to decrypt backup with any configured key (${ring.length} key(s) tried): ${
      lastErr instanceof Error ? lastErr.message : 'auth tag mismatch'
    }`
  );
}

export function loadOrCreateBackupKey(keyFilePath: string): Buffer {
  return loadBackupKey(keyFilePath, { allowCreate: true }).key;
}

export interface BackupTableSummary {
  tableName: string;
  rowCount: number;
  columns: Array<{ column_name: string; data_type: string; is_nullable: string }>;
}

export interface OffsiteUploadResult {
  status: OffsiteBackupStatus;
  destination?: string;
  remotePath?: string;
  verifiedAt?: string;
  attempts: number;
  bytesVerified?: number;
  sha256Verified?: boolean;
  error?: string;
}

export interface BackupManifest {
  backupId: string;
  backupTier: BackupTier;
  createdAt: string;
  databaseName: string;
  encryptionAlgorithm: 'aes-256-gcm';
  encryptionKeySource?: Exclude<EncryptionKeySource, 'MISSING'>;
  encryptionKeyFingerprint?: string;
  schemaMetadataIncluded?: boolean;
  indexCount?: number;
  sequenceCount?: number;
  foreignKeyCount?: number;
  tableCount: number;
  totalRows: number;
  tables: BackupTableSummary[];
  plaintextByteSize: number;
  encryptedByteSize: number;
  encryptedSha256: string;
  primaryPath: string;
  secondaryPath?: string;
  offsitePath?: string;
  offsiteStatus?: OffsiteBackupStatus;
  offsiteDestination?: string;
  offsiteVerifiedAt?: string;
  offsiteAttempts?: number;
  offsiteError?: string;
  verifiedOk?: boolean;
  lastVerifiedAt?: string;
}

export interface RestoreVerificationReport {
  ok: boolean;
  verifiedAt: string;
  backupId: string;
  backupTier?: BackupTier;
  fileExists: boolean;
  fileSizeVerified: boolean;
  checksumVerified: boolean;
  decryptionVerified: boolean;
  schemaMetadataIncluded: boolean;
  schemaTablesVerified: number;
  schemaDriftWarnings: string[];
  totalRowsVerified: number;
  keyCounts: {
    products: number;
    sales: number;
    saleItems: number;
    purchases: number;
    purchaseItems: number;
    users: number;
    orders: number;
    batterySerials: number;
    payments: number;
    gstRecords: number;
    customerEnquiries: number;
    visitorLeads: number;
    pricingSettings: number;
    settings: number;
    expenses: number;
    specialOffers: number;
    specialOfferLeads: number;
  };
  transactionRoundTripPassed: boolean;
  errors: string[];
}

interface EncryptedEnvelope {
  format: 'kms-erp-pg-backup-v1';
  alg: 'aes-256-gcm';
  iv: string;
  tag: string;
  ciphertext: string;
  manifest: Omit<
    BackupManifest,
    'primaryPath' | 'secondaryPath' | 'offsitePath' | 'encryptedByteSize' | 'encryptedSha256' | 'verifiedOk' | 'lastVerifiedAt'
  >;
}

function isSafeIdentifier(name: string): boolean {
  return /^[a-z_][a-z0-9_]*$/.test(name);
}

export async function createEncryptedPostgresBackup(opts: {
  pool: Pool;
  primaryDir: string;
  secondaryDir?: string;
  offsiteDir?: string;
  gcsBucket?: string;
  gcsPrefix?: string;
  keyFilePath: string;
  databaseName: string;
  backupTier?: BackupTier;
}): Promise<BackupManifest> {
  const { pool, primaryDir, secondaryDir, offsiteDir, keyFilePath, databaseName } = opts;
  const gcsBucket = String(opts.gcsBucket || process.env.GCS_BACKUP_BUCKET || '').trim();
  const gcsPrefix = String(opts.gcsPrefix || process.env.GCS_BACKUP_PREFIX || 'kms-erp-backups').trim().replace(/^\/+|\/+$/g, '');
  const backupTier: BackupTier = normalizeBackupTier(opts.backupTier || 'MANUAL');
  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[-:T]/g, '').slice(0, 14);
  const backupId = `pg-backup-${stamp}-${crypto.randomBytes(3).toString('hex')}`;

  if (!fs.existsSync(primaryDir)) {
    fs.mkdirSync(primaryDir, { recursive: true, mode: 0o700 });
  }
  if (secondaryDir && !fs.existsSync(secondaryDir)) {
    fs.mkdirSync(secondaryDir, { recursive: true, mode: 0o700 });
  }
  if (offsiteDir && !fs.existsSync(offsiteDir)) {
    fs.mkdirSync(offsiteDir, { recursive: true, mode: 0o700 });
  }

  const tablesResult = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;`
  );
  const tableNames = tablesResult.rows.map((r) => r.table_name).filter(isSafeIdentifier);

  const fkResult = await pool.query(
    `SELECT
       cl.relname AS table_name,
       con.conname AS constraint_name,
       a.attname AS column_name,
       fcl.relname AS foreign_table_name,
       fa.attname AS foreign_column_name,
       CASE con.confdeltype
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
         ELSE con.confdeltype::text
       END AS delete_rule,
       CASE con.confupdtype
         WHEN 'a' THEN 'NO ACTION'
         WHEN 'r' THEN 'RESTRICT'
         WHEN 'c' THEN 'CASCADE'
         WHEN 'n' THEN 'SET NULL'
         WHEN 'd' THEN 'SET DEFAULT'
         ELSE con.confupdtype::text
       END AS update_rule
     FROM pg_constraint con
     JOIN pg_class cl ON cl.oid = con.conrelid
     JOIN pg_namespace ns ON ns.oid = cl.relnamespace
     JOIN pg_class fcl ON fcl.oid = con.confrelid
     JOIN unnest(con.conkey) WITH ORDINALITY AS ck(attnum, ord) ON true
     JOIN unnest(con.confkey) WITH ORDINALITY AS fk(attnum, ord) ON fk.ord = ck.ord
     JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = ck.attnum
     JOIN pg_attribute fa ON fa.attrelid = con.confrelid AND fa.attnum = fk.attnum
     WHERE con.contype = 'f' AND ns.nspname = 'public'
     ORDER BY cl.relname, con.conname, ck.ord;`
  );

  const indexesResult = await pool
    .query<{ tablename: string; indexname: string; indexdef: string }>(
      `SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = 'public' ORDER BY tablename, indexname;`
    )
    .catch(() => ({ rows: [] as Array<{ tablename: string; indexname: string; indexdef: string }> }));

  const sequencesResult = await pool
    .query<{ sequencename: string; data_type: string; start_value: string; last_value: string | null }>(
      `SELECT sequencename, data_type::text, start_value::text, last_value::text FROM pg_sequences WHERE schemaname = 'public' ORDER BY sequencename;`
    )
    .catch(() => ({ rows: [] as Array<{ sequencename: string; data_type: string; start_value: string; last_value: string | null }> }));

  const constraintsResult = await pool
    .query<{ table_name: string; constraint_name: string; constraint_type: string }>(
      `SELECT table_name, constraint_name, constraint_type FROM information_schema.table_constraints WHERE table_schema = 'public' ORDER BY table_name, constraint_name;`
    )
    .catch(() => ({ rows: [] as Array<{ table_name: string; constraint_name: string; constraint_type: string }> }));

  const tablesData: Record<string, unknown[]> = {};
  const summaries: BackupTableSummary[] = [];
  let totalRows = 0;

  for (const tbl of tableNames) {
    const colRes = await pool.query<{ column_name: string; data_type: string; is_nullable: string }>(
      `SELECT column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 ORDER BY ordinal_position;`,
      [tbl]
    );
    const dataRes = await pool.query(`SELECT * FROM "${tbl}";`);
    tablesData[tbl] = dataRes.rows;
    totalRows += dataRes.rows.length;
    summaries.push({
      tableName: tbl,
      rowCount: dataRes.rows.length,
      columns: colRes.rows,
    });
  }

  const plaintextObj = {
    format: 'kms-erp-pg-dump-json-v2',
    backupId,
    backupTier,
    createdAt,
    databaseName,
    foreignKeys: fkResult.rows,
    indexes: indexesResult.rows,
    sequences: sequencesResult.rows,
    constraints: constraintsResult.rows,
    tables: tablesData,
  };
  const plaintext = Buffer.from(JSON.stringify(plaintextObj), 'utf8');

  const { key, source: keySource, fingerprint: keyFingerprint } = loadBackupKey(keyFilePath, { allowCreate: true });
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope: EncryptedEnvelope = {
    format: 'kms-erp-pg-backup-v1',
    alg: 'aes-256-gcm',
    iv: iv.toString('base64url'),
    tag: tag.toString('base64url'),
    ciphertext: ciphertext.toString('base64url'),
    manifest: {
      backupId,
      backupTier,
      createdAt,
      databaseName,
      encryptionAlgorithm: 'aes-256-gcm',
      encryptionKeySource: keySource,
      encryptionKeyFingerprint: keyFingerprint,
      schemaMetadataIncluded: true,
      indexCount: indexesResult.rows.length,
      sequenceCount: sequencesResult.rows.length,
      foreignKeyCount: fkResult.rows.length,
      tableCount: summaries.length,
      totalRows,
      tables: summaries,
      plaintextByteSize: plaintext.length,
    },
  };

  const envelopeBytes = Buffer.from(JSON.stringify(envelope), 'utf8');
  const encryptedSha256 = crypto.createHash('sha256').update(envelopeBytes).digest('hex');

  const fileName = `${backupId}.enc.json`;
  const primaryPath = path.join(primaryDir, fileName);
  fs.writeFileSync(primaryPath, envelopeBytes, { mode: 0o600 });

  let secondaryPath: string | undefined;
  if (secondaryDir) {
    secondaryPath = path.join(secondaryDir, fileName);
    fs.writeFileSync(secondaryPath, envelopeBytes, { mode: 0o600 });
  }

  const manifest: BackupManifest = {
    ...envelope.manifest,
    encryptedByteSize: envelopeBytes.length,
    encryptedSha256,
    primaryPath,
    ...(secondaryPath ? { secondaryPath } : {}),
    offsiteStatus: 'NOT_CONFIGURED',
  };

  const manifestBytes = Buffer.from(JSON.stringify(manifest, null, 2), 'utf8');
  fs.writeFileSync(path.join(primaryDir, `${backupId}.manifest.json`), manifestBytes, { mode: 0o600 });
  if (secondaryDir) {
    fs.writeFileSync(path.join(secondaryDir, `${backupId}.manifest.json`), manifestBytes, { mode: 0o600 });
  }

  // Real offsite upload with retry + download-back SHA-256 verification (never claims success before verification)
  if (offsiteDir || gcsBucket) {
    const offsiteResult = await uploadAndVerifyOffsiteBackup({
      backupId,
      backupTier,
      envelopeBytes,
      manifestBytes,
      expectedSha256: encryptedSha256,
      offsiteDir,
      gcsBucket: gcsBucket || undefined,
      gcsPrefix,
    });
    manifest.offsiteStatus = offsiteResult.status;
    manifest.offsiteDestination = offsiteResult.destination;
    manifest.offsitePath = offsiteResult.remotePath;
    manifest.offsiteVerifiedAt = offsiteResult.verifiedAt;
    manifest.offsiteAttempts = offsiteResult.attempts;
    manifest.offsiteError = offsiteResult.error;

    const updatedManifestJson = JSON.stringify(manifest, null, 2);
    fs.writeFileSync(path.join(primaryDir, `${backupId}.manifest.json`), updatedManifestJson, { mode: 0o600 });
    if (secondaryDir) {
      fs.writeFileSync(path.join(secondaryDir, `${backupId}.manifest.json`), updatedManifestJson, { mode: 0o600 });
    }
    if (offsiteDir && offsiteResult.status === 'VERIFIED') {
      try {
        fs.writeFileSync(path.join(offsiteDir, `${backupId}.manifest.json`), updatedManifestJson, { mode: 0o600 });
      } catch {
        // Non-fatal metadata refresh
      }
    }
  }

  return manifest;
}

async function fetchGcsAccessToken(): Promise<string> {
  const envToken = String(process.env.GCS_ACCESS_TOKEN || '').trim();
  if (envToken) return envToken;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const res = await fetch(
      'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token',
      {
        headers: { 'Metadata-Flavor': 'Google' },
        signal: controller.signal,
      }
    );
    if (!res.ok) {
      throw new Error(`Metadata server token request failed with HTTP ${res.status}.`);
    }
    const data = (await res.json()) as { access_token?: string };
    if (!data.access_token) {
      throw new Error('Metadata server returned no access_token for GCS backup upload.');
    }
    return data.access_token;
  } finally {
    clearTimeout(timer);
  }
}

export async function uploadAndVerifyOffsiteBackup(opts: {
  backupId: string;
  backupTier: BackupTier;
  envelopeBytes: Buffer;
  manifestBytes: Buffer;
  expectedSha256: string;
  offsiteDir?: string;
  gcsBucket?: string;
  gcsPrefix?: string;
  maxAttempts?: number;
}): Promise<OffsiteUploadResult> {
  const maxAttempts = Math.max(1, Math.min(5, opts.maxAttempts ?? 3));
  const fileName = `${opts.backupId}.enc.json`;
  const manifestName = `${opts.backupId}.manifest.json`;

  if (!opts.offsiteDir && !opts.gcsBucket) {
    return { status: 'NOT_CONFIGURED', attempts: 0 };
  }

  let lastError = '';
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      if (opts.gcsBucket) {
        const prefix = String(opts.gcsPrefix || 'kms-erp-backups').replace(/^\/+|\/+$/g, '');
        const tierDir = getTierDirName(opts.backupTier);
        const encObjectName = `${prefix}/${tierDir}/${fileName}`;
        const manObjectName = `${prefix}/${tierDir}/${manifestName}`;
        const token = await fetchGcsAccessToken();
        const encodedBucket = encodeURIComponent(opts.gcsBucket);

        const uploadObject = async (objName: string, body: Buffer, contentType: string) => {
          const uploadUrl = `https://storage.googleapis.com/upload/storage/v1/b/${encodedBucket}/o?uploadType=media&name=${encodeURIComponent(objName)}`;
          const upRes = await fetch(uploadUrl, {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${token}`,
              'Content-Type': contentType,
            },
            body: new Uint8Array(body),
          });
          if (!upRes.ok) {
            throw new Error(`GCS upload failed (HTTP ${upRes.status}) for ${objName}`);
          }
        };

        await uploadObject(encObjectName, opts.envelopeBytes, 'application/octet-stream');
        await uploadObject(manObjectName, opts.manifestBytes, 'application/json');

        // Download-back verification to prove durable object integrity before reporting success
        const dlUrl = `https://storage.googleapis.com/storage/v1/b/${encodedBucket}/o/${encodeURIComponent(encObjectName)}?alt=media`;
        const dlRes = await fetch(dlUrl, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!dlRes.ok) {
          throw new Error(`GCS download-back verification failed (HTTP ${dlRes.status})`);
        }
        const downloadedBytes = Buffer.from(await dlRes.arrayBuffer());
        const downloadedSha = crypto.createHash('sha256').update(downloadedBytes).digest('hex');
        if (downloadedBytes.length !== opts.envelopeBytes.length || downloadedSha !== opts.expectedSha256) {
          throw new Error('GCS download-back integrity mismatch (byte length or SHA-256 differs).');
        }

        return {
          status: 'VERIFIED',
          destination: `gs://${opts.gcsBucket}/${prefix}/${tierDir}`,
          remotePath: `gs://${opts.gcsBucket}/${encObjectName}`,
          verifiedAt: new Date().toISOString(),
          attempts: attempt,
          bytesVerified: downloadedBytes.length,
          sha256Verified: true,
        };
      }

      if (opts.offsiteDir) {
        if (!fs.existsSync(opts.offsiteDir)) {
          fs.mkdirSync(opts.offsiteDir, { recursive: true, mode: 0o700 });
        }
        const targetEnc = path.join(opts.offsiteDir, fileName);
        const targetMan = path.join(opts.offsiteDir, manifestName);
        fs.writeFileSync(targetEnc, opts.envelopeBytes, { mode: 0o600 });
        fs.writeFileSync(targetMan, opts.manifestBytes, { mode: 0o600 });

        // Read-back SHA-256 verification on offsite mount path
        const readBack = fs.readFileSync(targetEnc);
        const readSha = crypto.createHash('sha256').update(readBack).digest('hex');
        if (readBack.length !== opts.envelopeBytes.length || readSha !== opts.expectedSha256) {
          throw new Error('Offsite directory read-back integrity mismatch (byte length or SHA-256 differs).');
        }
        return {
          status: 'VERIFIED',
          destination: opts.offsiteDir,
          remotePath: targetEnc,
          verifiedAt: new Date().toISOString(),
          attempts: attempt,
          bytesVerified: readBack.length,
          sha256Verified: true,
        };
      }
    } catch (err) {
      lastError = err instanceof Error ? err.message : 'Offsite upload failed.';
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, 400 * Math.pow(2, attempt - 1)));
      }
    }
  }

  return {
    status: 'FAILED',
    destination: opts.gcsBucket ? `gs://${opts.gcsBucket}` : opts.offsiteDir,
    attempts: maxAttempts,
    sha256Verified: false,
    error: lastError || 'Offsite backup upload failed after retries.',
  };
}

export async function verifyEncryptedPostgresBackup(opts: {
  backupFilePath: string;
  expectedSha256?: string;
  expectedByteSize?: number;
  keyFilePath: string;
  pool: Pool;
}): Promise<RestoreVerificationReport> {
  const { backupFilePath, expectedSha256, expectedByteSize, keyFilePath, pool } = opts;
  const errors: string[] = [];
  const schemaDriftWarnings: string[] = [];
  let fileExists = false;
  let fileSizeVerified = false;
  let checksumVerified = false;
  let decryptionVerified = false;
  let schemaMetadataIncluded = false;
  let transactionRoundTripPassed = false;
  let backupId = '';
  let backupTier: BackupTier = 'MANUAL';
  let schemaTablesVerified = 0;
  let totalRowsVerified = 0;
  const keyCounts = {
    products: 0,
    sales: 0,
    saleItems: 0,
    purchases: 0,
    purchaseItems: 0,
    users: 0,
    orders: 0,
    batterySerials: 0,
    payments: 0,
    gstRecords: 0,
    customerEnquiries: 0,
    visitorLeads: 0,
    pricingSettings: 0,
    settings: 0,
    expenses: 0,
    specialOffers: 0,
    specialOfferLeads: 0,
  };

  try {
    if (!fs.existsSync(backupFilePath)) {
      errors.push('Encrypted backup file does not exist on disk.');
      throw new Error('Backup file missing');
    }
    fileExists = true;

    const stat = fs.statSync(backupFilePath);
    if (stat.size < 200) {
      errors.push(`Backup file size (${stat.size} bytes) is implausibly small.`);
    } else if (expectedByteSize && stat.size !== expectedByteSize) {
      errors.push(`Backup file size mismatch: expected ${expectedByteSize} bytes, got ${stat.size} bytes.`);
    } else {
      fileSizeVerified = true;
    }

    const rawBytes = fs.readFileSync(backupFilePath);
    const actualSha = crypto.createHash('sha256').update(rawBytes).digest('hex');
    if (expectedSha256 && actualSha !== expectedSha256) {
      errors.push('SHA-256 checksum mismatch between manifest and encrypted backup file.');
    } else {
      checksumVerified = true;
    }

    const envelope = JSON.parse(rawBytes.toString('utf8')) as EncryptedEnvelope;
    if (envelope.format !== 'kms-erp-pg-backup-v1' || envelope.alg !== 'aes-256-gcm') {
      errors.push('Invalid encrypted backup envelope format.');
      throw new Error('Invalid format');
    }
    backupId = envelope.manifest.backupId;
    backupTier = normalizeBackupTier(envelope.manifest.backupTier || 'MANUAL');

    const { plaintext: decrypted } = decryptEnvelopeWithKeyRing(envelope, keyFilePath);
    const dump = JSON.parse(decrypted) as {
      format?: string;
      tables: Record<string, unknown[]>;
      indexes?: unknown[];
      sequences?: unknown[];
      foreignKeys?: unknown[];
    };
    decryptionVerified = true;
    schemaMetadataIncluded = Boolean(
      Array.isArray(dump.foreignKeys) &&
        (dump.format === 'kms-erp-pg-dump-json-v2'
          ? Array.isArray(dump.indexes) && Array.isArray(dump.sequences)
          : true)
    );

    const liveTablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;`
    );
    const liveTables = new Set(liveTablesRes.rows.map((r) => r.table_name));
    const dumpTableNames = new Set(envelope.manifest.tables.map((t) => t.tableName));

    for (const summary of envelope.manifest.tables) {
      const rows = dump.tables[summary.tableName];
      if (!Array.isArray(rows)) {
        errors.push(`Missing table array in decrypted dump: ${summary.tableName}`);
        continue;
      }
      if (rows.length !== summary.rowCount) {
        errors.push(`Row count mismatch for ${summary.tableName}: manifest=${summary.rowCount}, dump=${rows.length}`);
        continue;
      }
      if (!liveTables.has(summary.tableName)) {
        schemaDriftWarnings.push(`Table ${summary.tableName} exists in backup but not in current live schema.`);
        continue;
      }
      schemaTablesVerified++;
      totalRowsVerified += rows.length;
    }

    for (const lt of liveTables) {
      if (!dumpTableNames.has(lt)) {
        schemaDriftWarnings.push(`New live table ${lt} is not present in this older backup snapshot.`);
      }
    }

    keyCounts.products = (dump.tables['products'] || []).length;
    keyCounts.sales = (dump.tables['sales'] || []).length;
    keyCounts.saleItems = (dump.tables['sale_items'] || []).length;
    keyCounts.purchases = (dump.tables['purchases'] || []).length;
    keyCounts.purchaseItems = (dump.tables['purchase_items'] || []).length;
    keyCounts.users = (dump.tables['users'] || []).length;
    keyCounts.orders = (dump.tables['orders'] || []).length;
    keyCounts.batterySerials = (dump.tables['battery_serials'] || []).length;
    keyCounts.payments = (dump.tables['payments'] || []).length;
    keyCounts.gstRecords = (dump.tables['gst_records'] || []).length;
    keyCounts.customerEnquiries = (dump.tables['customer_enquiries'] || []).length;
    keyCounts.visitorLeads = (dump.tables['visitor_leads'] || []).length;
    keyCounts.pricingSettings = (dump.tables['pricing_settings'] || []).length;
    keyCounts.settings = (dump.tables['settings'] || []).length;
    keyCounts.expenses = (dump.tables['expenses'] || []).length;
    keyCounts.specialOffers = (dump.tables['special_offers'] || []).length;
    keyCounts.specialOfferLeads = (dump.tables['special_offer_leads'] || []).length;

    // Isolated transaction restore-readback test (ALWAYS rolled back; NEVER modifies production data)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');

      const verifyTempTable = async (
        tableKey: string,
        tempName: string,
        ddl: string,
        columns: string[],
        mapRow: (row: Record<string, unknown>) => unknown[]
      ) => {
        const rows = (dump.tables[tableKey] || []) as Array<Record<string, unknown>>;
        await client.query(ddl);
        const batchSize = 100;
        const colList = columns.join(', ');
        for (let i = 0; i < rows.length; i += batchSize) {
          const chunk = rows.slice(i, i + batchSize);
          const params: unknown[] = [];
          const valueGroups: string[] = [];
          for (const row of chunk) {
            const vals = mapRow(row);
            const placeholders = vals.map((v) => {
              params.push(v);
              return `$${params.length}`;
            });
            valueGroups.push(`(${placeholders.join(', ')})`);
          }
          if (valueGroups.length > 0) {
            await client.query(`INSERT INTO ${tempName} (${colList}) VALUES ${valueGroups.join(', ')};`, params);
          }
        }
        const cntRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${tempName};`);
        if (Number(cntRes.rows[0]?.cnt || 0) !== rows.length) {
          errors.push(`In-transaction temp table restore count mismatch for ${tableKey}.`);
        }
      };

      await verifyTempTable(
        'products',
        'kms_rv_products',
        `CREATE TEMP TABLE kms_rv_products (product_id text PRIMARY KEY, sku text NOT NULL, retail_price numeric(12,2) NOT NULL) ON COMMIT DROP;`,
        ['product_id', 'sku', 'retail_price'],
        (r) => [String(r['product_id']), String(r['sku']), String(r['retail_price'] ?? '0')]
      );

      await verifyTempTable(
        'users',
        'kms_rv_users',
        `CREATE TEMP TABLE kms_rv_users (user_id text PRIMARY KEY, username text NOT NULL, role text NOT NULL) ON COMMIT DROP;`,
        ['user_id', 'username', 'role'],
        (r) => [String(r['user_id']), String(r['username']), String(r['role'] || 'CUSTOMER')]
      );

      await verifyTempTable(
        'sales',
        'kms_rv_sales',
        `CREATE TEMP TABLE kms_rv_sales (sale_id text PRIMARY KEY, invoice_number text NOT NULL, total_amount numeric(12,2) NOT NULL) ON COMMIT DROP;`,
        ['sale_id', 'invoice_number', 'total_amount'],
        (r) => [String(r['sale_id']), String(r['invoice_number']), String(r['total_amount'] ?? '0')]
      );

      await verifyTempTable(
        'sale_items',
        'kms_rv_sale_items',
        `CREATE TEMP TABLE kms_rv_sale_items (sale_item_id text PRIMARY KEY, sale_id text NOT NULL, product_id text NOT NULL) ON COMMIT DROP;`,
        ['sale_item_id', 'sale_id', 'product_id'],
        (r) => [String(r['sale_item_id']), String(r['sale_id']), String(r['product_id'])]
      );

      await verifyTempTable(
        'orders',
        'kms_rv_orders',
        `CREATE TEMP TABLE kms_rv_orders (order_id text PRIMARY KEY, status text NOT NULL) ON COMMIT DROP;`,
        ['order_id', 'status'],
        (r) => [String(r['order_id']), String(r['status'] || 'NEW')]
      );

      await verifyTempTable(
        'payments',
        'kms_rv_payments',
        `CREATE TEMP TABLE kms_rv_payments (payment_id text PRIMARY KEY, amount numeric(12,2) NOT NULL) ON COMMIT DROP;`,
        ['payment_id', 'amount'],
        (r) => [String(r['payment_id']), String(r['amount'] ?? '0')]
      );

      await verifyTempTable(
        'customer_enquiries',
        'kms_rv_enquiries',
        `CREATE TEMP TABLE kms_rv_enquiries (enquiry_id text PRIMARY KEY, mobile text NOT NULL) ON COMMIT DROP;`,
        ['enquiry_id', 'mobile'],
        (r) => [String(r['enquiry_id']), String(r['mobile'] || '')]
      );

      if (Array.isArray(dump.tables['special_offers'])) {
        await verifyTempTable(
          'special_offers',
          'kms_rv_special_offers',
          `CREATE TEMP TABLE kms_rv_special_offers (offer_id text PRIMARY KEY, product_id text NOT NULL) ON COMMIT DROP;`,
          ['offer_id', 'product_id'],
          (r) => [String(r['offer_id']), String(r['product_id'])]
        );
      }

      if (Array.isArray(dump.tables['special_offer_leads'])) {
        await verifyTempTable(
          'special_offer_leads',
          'kms_rv_special_offer_leads',
          `CREATE TEMP TABLE kms_rv_special_offer_leads (lead_id text PRIMARY KEY, customer_mobile text NOT NULL) ON COMMIT DROP;`,
          ['lead_id', 'customer_mobile'],
          (r) => [String(r['lead_id']), String(r['customer_mobile'] || '')]
        );
      }

      if (errors.length === 0) {
        transactionRoundTripPassed = true;
      }
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Backup verification failed.');
  }

  return {
    ok:
      errors.length === 0 &&
      fileExists &&
      fileSizeVerified &&
      checksumVerified &&
      decryptionVerified &&
      transactionRoundTripPassed,
    verifiedAt: new Date().toISOString(),
    backupId,
    backupTier,
    fileExists,
    fileSizeVerified,
    checksumVerified,
    decryptionVerified,
    schemaMetadataIncluded,
    schemaTablesVerified,
    schemaDriftWarnings,
    totalRowsVerified,
    keyCounts,
    transactionRoundTripPassed,
    errors,
  };
}

export interface IntegrityIssue {
  severity: 'critical' | 'warn' | 'info';
  code: string;
  table: string;
  count: number;
  message: string;
  sampleIds?: string[];
}

export interface DatabaseIntegrityReport {
  ok: boolean;
  checkedAt: string;
  databaseConnected: boolean;
  counts: {
    activeProducts: number;
    deletedProducts: number;
    users: number;
    sales: number;
    saleItems: number;
    purchases: number;
    purchaseItems: number;
    payments: number;
    orders: number;
    enquiries: number;
    expenses: number;
    batterySerials: number;
    specialOffers: number;
    specialOfferLeads: number;
  };
  foreignKeys: {
    restrictCount: number;
    cascadeCount: number;
  };
  issues: IntegrityIssue[];
}

export async function runPostgresIntegrityCheck(pool: Pool): Promise<DatabaseIntegrityReport> {
  const checkedAt = new Date().toISOString();
  const issues: IntegrityIssue[] = [];

  const q = await pool.query<{
    active_products: string;
    deleted_products: string;
    users_cnt: string;
    sales_cnt: string;
    sale_items_cnt: string;
    purchases_cnt: string;
    purchase_items_cnt: string;
    payments_cnt: string;
    orders_cnt: string;
    enquiries_cnt: string;
    expenses_cnt: string;
    battery_serials_cnt: string;
    special_offers_cnt: string;
    special_offer_leads_cnt: string;
    empty_skus: string;
    invalid_product_values: string;
    retail_above_mrp: string;
    zero_retail_price: string;
    purchase_above_retail: string;
    sales_without_items: string;
    orphan_sale_items: string;
    orphan_purchase_items: string;
    orphan_payments: string;
    orphan_battery_serials: string;
    orphan_special_offers: string;
    orphan_special_offer_leads: string;
    incomplete_enquiries: string;
    fk_restrict_count: string;
    fk_cascade_count: string;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM products WHERE is_deleted = false)::text AS active_products,
      (SELECT COUNT(*) FROM products WHERE is_deleted = true)::text AS deleted_products,
      (SELECT COUNT(*) FROM users WHERE is_deleted = false)::text AS users_cnt,
      (SELECT COUNT(*) FROM sales WHERE is_deleted = false)::text AS sales_cnt,
      (SELECT COUNT(*) FROM sale_items WHERE is_deleted = false)::text AS sale_items_cnt,
      (SELECT COUNT(*) FROM purchases WHERE is_deleted = false)::text AS purchases_cnt,
      (SELECT COUNT(*) FROM purchase_items WHERE is_deleted = false)::text AS purchase_items_cnt,
      (SELECT COUNT(*) FROM payments)::text AS payments_cnt,
      (SELECT COUNT(*) FROM orders WHERE is_deleted = false)::text AS orders_cnt,
      (SELECT COUNT(*) FROM customer_enquiries WHERE is_deleted = false)::text AS enquiries_cnt,
      (SELECT COUNT(*) FROM expenses WHERE is_deleted = false)::text AS expenses_cnt,
      (SELECT COUNT(*) FROM battery_serials)::text AS battery_serials_cnt,
      (SELECT COUNT(*) FROM special_offers)::text AS special_offers_cnt,
      (SELECT COUNT(*) FROM special_offer_leads)::text AS special_offer_leads_cnt,
      (SELECT COUNT(*) FROM products WHERE is_deleted = false AND (sku IS NULL OR TRIM(sku) = ''))::text AS empty_skus,
      (SELECT COUNT(*) FROM products WHERE retail_price < 0 OR mrp < 0 OR purchase_price < 0 OR mechanic_price < 0 OR current_stock < 0)::text AS invalid_product_values,
      (SELECT COUNT(*) FROM products WHERE is_deleted = false AND mrp > 0 AND retail_price > mrp)::text AS retail_above_mrp,
      (SELECT COUNT(*) FROM products WHERE is_deleted = false AND retail_price = 0)::text AS zero_retail_price,
      (SELECT COUNT(*) FROM products WHERE is_deleted = false AND purchase_price > retail_price AND retail_price > 0)::text AS purchase_above_retail,
      (SELECT COUNT(*) FROM sales s WHERE s.is_deleted = false AND NOT EXISTS (SELECT 1 FROM sale_items si WHERE si.sale_id = s.sale_id AND si.is_deleted = false))::text AS sales_without_items,
      (SELECT COUNT(*) FROM sale_items si LEFT JOIN sales s ON si.sale_id = s.sale_id WHERE s.sale_id IS NULL)::text AS orphan_sale_items,
      (SELECT COUNT(*) FROM purchase_items pi LEFT JOIN purchases p ON pi.purchase_id = p.purchase_id WHERE p.purchase_id IS NULL)::text AS orphan_purchase_items,
      (SELECT COUNT(*) FROM payments pay LEFT JOIN sales s ON pay.sale_id = s.sale_id WHERE pay.sale_id IS NOT NULL AND pay.sale_id <> '' AND s.sale_id IS NULL)::text AS orphan_payments,
      (SELECT COUNT(*) FROM battery_serials bs LEFT JOIN products p ON bs.product_id = p.product_id WHERE p.product_id IS NULL)::text AS orphan_battery_serials,
      (SELECT COUNT(*) FROM special_offers so LEFT JOIN products p ON so.product_id = p.product_id WHERE p.product_id IS NULL)::text AS orphan_special_offers,
      (SELECT COUNT(*) FROM special_offer_leads sol LEFT JOIN products p ON sol.product_id = p.product_id WHERE p.product_id IS NULL)::text AS orphan_special_offer_leads,
      (SELECT COUNT(*) FROM customer_enquiries WHERE is_deleted = false AND (mobile IS NULL OR TRIM(mobile) = '' OR customer_name IS NULL OR TRIM(customer_name) = ''))::text AS incomplete_enquiries,
      (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = 'public' AND delete_rule = 'RESTRICT')::text AS fk_restrict_count,
      (SELECT COUNT(*) FROM information_schema.referential_constraints WHERE constraint_schema = 'public' AND delete_rule = 'CASCADE')::text AS fk_cascade_count;
  `);

  const row = q.rows[0];
  const dupRes = await pool.query<{ sku: string; cnt: string; ids: string }>(
    `SELECT sku, COUNT(*)::text AS cnt, string_agg(product_id, ', ' ORDER BY product_id) AS ids
     FROM products
     WHERE is_deleted = false AND sku IS NOT NULL AND TRIM(sku) <> ''
     GROUP BY sku
     HAVING COUNT(*) > 1
     ORDER BY sku
     LIMIT 20;`
  );

  if (dupRes.rows.length > 0) {
    for (const d of dupRes.rows) {
      issues.push({
        severity: 'warn',
        code: 'DUPLICATE_SKU',
        table: 'products',
        count: Number(d.cnt),
        message: `Duplicate active SKU "${d.sku}" shared by ${d.cnt} products (${d.ids}). Review manually; no auto-delete performed.`,
        sampleIds: d.ids.split(',').map((s) => s.trim()),
      });
    }
  }

  const pushIfPositive = (
    val: string | undefined,
    severity: IntegrityIssue['severity'],
    code: string,
    table: string,
    message: string
  ) => {
    const n = Number(val || 0);
    if (n > 0) {
      issues.push({ severity, code, table, count: n, message });
    }
  };

  pushIfPositive(row?.empty_skus, 'warn', 'EMPTY_SKU', 'products', `${row?.empty_skus} active product(s) have empty SKU.`);
  pushIfPositive(row?.invalid_product_values, 'critical', 'NEGATIVE_PRICE_OR_STOCK', 'products', `${row?.invalid_product_values} product(s) have negative price or stock.`);
  pushIfPositive(row?.retail_above_mrp, 'warn', 'RETAIL_ABOVE_MRP', 'products', `${row?.retail_above_mrp} product(s) have retail price higher than MRP.`);
  pushIfPositive(row?.zero_retail_price, 'warn', 'ZERO_RETAIL_PRICE', 'products', `${row?.zero_retail_price} active product(s) have zero retail price.`);
  pushIfPositive(row?.purchase_above_retail, 'warn', 'PURCHASE_ABOVE_RETAIL', 'products', `${row?.purchase_above_retail} product(s) have purchase price above retail price.`);
  pushIfPositive(row?.sales_without_items, 'warn', 'SALE_WITHOUT_ITEMS', 'sales', `${row?.sales_without_items} active sale(s) have no linked sale items.`);
  pushIfPositive(row?.orphan_sale_items, 'critical', 'ORPHAN_SALE_ITEMS', 'sale_items', `${row?.orphan_sale_items} orphaned sale item(s) without parent sale.`);
  pushIfPositive(row?.orphan_purchase_items, 'critical', 'ORPHAN_PURCHASE_ITEMS', 'purchase_items', `${row?.orphan_purchase_items} orphaned purchase item(s) without parent purchase.`);
  pushIfPositive(row?.orphan_payments, 'critical', 'ORPHAN_PAYMENTS', 'payments', `${row?.orphan_payments} orphaned payment(s) referencing missing sale.`);
  pushIfPositive(row?.orphan_battery_serials, 'critical', 'ORPHAN_BATTERY_SERIALS', 'battery_serials', `${row?.orphan_battery_serials} orphaned battery serial(s) referencing missing product.`);
  pushIfPositive(row?.orphan_special_offers, 'critical', 'ORPHAN_SPECIAL_OFFERS', 'special_offers', `${row?.orphan_special_offers} orphaned special offer(s) referencing missing product.`);
  pushIfPositive(row?.orphan_special_offer_leads, 'critical', 'ORPHAN_SPECIAL_OFFER_LEADS', 'special_offer_leads', `${row?.orphan_special_offer_leads} orphaned special offer lead(s) referencing missing product.`);
  pushIfPositive(row?.incomplete_enquiries, 'warn', 'INCOMPLETE_ENQUIRIES', 'customer_enquiries', `${row?.incomplete_enquiries} customer enquiry record(s) missing name or mobile.`);

  const cascadeCount = Number(row?.fk_cascade_count || 0);
  if (cascadeCount > 0) {
    issues.push({
      severity: 'critical',
      code: 'FK_CASCADE_DETECTED',
      table: 'information_schema',
      count: cascadeCount,
      message: `${cascadeCount} ON DELETE CASCADE foreign key constraint(s) found. Expected 0 in production.`,
    });
  }

  const hasCritical = issues.some((i) => i.severity === 'critical');

  return {
    ok: !hasCritical,
    checkedAt,
    databaseConnected: true,
    counts: {
      activeProducts: Number(row?.active_products || 0),
      deletedProducts: Number(row?.deleted_products || 0),
      users: Number(row?.users_cnt || 0),
      sales: Number(row?.sales_cnt || 0),
      saleItems: Number(row?.sale_items_cnt || 0),
      purchases: Number(row?.purchases_cnt || 0),
      purchaseItems: Number(row?.purchase_items_cnt || 0),
      payments: Number(row?.payments_cnt || 0),
      orders: Number(row?.orders_cnt || 0),
      enquiries: Number(row?.enquiries_cnt || 0),
      expenses: Number(row?.expenses_cnt || 0),
      batterySerials: Number(row?.battery_serials_cnt || 0),
      specialOffers: Number(row?.special_offers_cnt || 0),
      specialOfferLeads: Number(row?.special_offer_leads_cnt || 0),
    },
    foreignKeys: {
      restrictCount: Number(row?.fk_restrict_count || 0),
      cascadeCount,
    },
    issues,
  };
}

export function listBackupManifests(backupDir: string): BackupManifest[] {
  if (!fs.existsSync(backupDir)) return [];
  const files = fs.readdirSync(backupDir).filter((f) => f.endsWith('.manifest.json'));
  const manifests: BackupManifest[] = [];
  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(backupDir, file), 'utf8')) as BackupManifest;
      if (parsed && parsed.backupId) {
        manifests.push({
          ...parsed,
          backupTier: normalizeBackupTier(parsed.backupTier || 'MANUAL'),
        });
      }
    } catch {
      // Skip malformed manifests
    }
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function listAllTierBackupManifests(rootDir: string, legacyDir?: string): BackupManifest[] {
  const seen = new Map<string, BackupManifest>();
  const dirsToScan: Array<{ dir: string; defaultTier: BackupTier }> = [
    { dir: resolveTierBackupDir(rootDir, 'PRE_MIGRATION'), defaultTier: 'PRE_MIGRATION' },
    { dir: resolveTierBackupDir(rootDir, 'PRE_DEPLOY'), defaultTier: 'PRE_DEPLOY' },
    { dir: resolveTierBackupDir(rootDir, 'DAILY'), defaultTier: 'DAILY' },
    { dir: resolveTierBackupDir(rootDir, 'WEEKLY'), defaultTier: 'WEEKLY' },
    { dir: resolveTierBackupDir(rootDir, 'MONTHLY'), defaultTier: 'MONTHLY' },
    { dir: resolveTierBackupDir(rootDir, 'MANUAL'), defaultTier: 'MANUAL' },
    { dir: path.resolve(rootDir), defaultTier: 'MANUAL' },
  ];
  if (legacyDir) {
    dirsToScan.push({ dir: path.resolve(legacyDir), defaultTier: 'MANUAL' });
  }
  for (const entry of dirsToScan) {
    for (const m of listBackupManifests(entry.dir)) {
      if (!seen.has(m.backupId)) {
        seen.set(m.backupId, {
          ...m,
          backupTier: m.backupTier || entry.defaultTier,
        });
      }
    }
  }
  return Array.from(seen.values()).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function markManifestVerified(manifest: BackupManifest, verifiedOk: boolean, verifiedAt: string): void {
  try {
    const manPath = manifest.primaryPath.replace(/\.enc\.json$/, '.manifest.json');
    const updated: BackupManifest = {
      ...manifest,
      verifiedOk,
      lastVerifiedAt: verifiedAt,
    };
    const json = JSON.stringify(updated, null, 2);
    if (fs.existsSync(manPath)) {
      fs.writeFileSync(manPath, json, { mode: 0o600 });
    }
    if (manifest.secondaryPath) {
      const secManPath = manifest.secondaryPath.replace(/\.enc\.json$/, '.manifest.json');
      if (fs.existsSync(secManPath)) {
        fs.writeFileSync(secManPath, json, { mode: 0o600 });
      }
    }
    if (manifest.offsitePath) {
      const offManPath = manifest.offsitePath.replace(/\.enc\.json$/, '.manifest.json');
      if (fs.existsSync(offManPath)) {
        fs.writeFileSync(offManPath, json, { mode: 0o600 });
      }
    }
  } catch {
    // Non-fatal metadata update
  }
}

export function applyBackupRetention(backupDir: string, keepLatest = 30): number {
  const safeKeep = Math.max(1, Math.floor(keepLatest));
  const manifests = listBackupManifests(backupDir);
  let removed = 0;
  for (const m of manifests.slice(safeKeep)) {
    try {
      const encPath = path.join(backupDir, `${m.backupId}.enc.json`);
      const manPath = path.join(backupDir, `${m.backupId}.manifest.json`);
      if (fs.existsSync(encPath)) fs.unlinkSync(encPath);
      if (fs.existsSync(manPath)) fs.unlinkSync(manPath);
      removed++;
    } catch {
      // Ignore cleanup failures
    }
  }
  return removed;
}

export function readDecryptedBackupTables(opts: {
  backupFilePath: string;
  expectedSha256?: string;
  keyFilePath: string;
}): {
  backupId: string;
  createdAt: string;
  tables: Record<string, Array<Record<string, unknown>>>;
} {
  const rawBytes = fs.readFileSync(opts.backupFilePath);
  const actualSha = crypto.createHash('sha256').update(rawBytes).digest('hex');
  if (opts.expectedSha256 && actualSha !== opts.expectedSha256) {
    throw new Error('Encrypted backup integrity check failed (SHA-256 mismatch).');
  }
  const envelope = JSON.parse(rawBytes.toString('utf8')) as EncryptedEnvelope;
  if (envelope.format !== 'kms-erp-pg-backup-v1' || envelope.alg !== 'aes-256-gcm') {
    throw new Error('Invalid encrypted backup envelope format.');
  }
  const { plaintext: decrypted } = decryptEnvelopeWithKeyRing(envelope, opts.keyFilePath);
  const dump = JSON.parse(decrypted) as {
    backupId?: string;
    createdAt?: string;
    tables?: Record<string, Array<Record<string, unknown>>>;
  };
  return {
    backupId: dump.backupId || envelope.manifest.backupId,
    createdAt: dump.createdAt || envelope.manifest.createdAt,
    tables: dump.tables || {},
  };
}

export interface HistoricalDecryptionItem {
  file: string;
  backupId: string;
  backupTier: string;
  createdAt: string;
  ok: boolean;
  keySource?: string;
  keyFingerprint?: string;
  tableCount?: number;
  totalRows?: number;
  error?: string;
}

export function verifyAllHistoricalBackups(opts: {
  rootDir: string;
  legacyDir?: string;
  secondaryDir?: string;
  keyFilePath: string;
}): {
  ok: boolean;
  checkedAt: string;
  totalChecked: number;
  passedCount: number;
  failedCount: number;
  keyRingFingerprints: Array<{ source: string; fingerprint: string }>;
  items: HistoricalDecryptionItem[];
} {
  const checkedAt = new Date().toISOString();
  const ring = loadBackupKeyRing(opts.keyFilePath);
  const seenPaths = new Set<string>();
  const encFiles: string[] = [];

  const scan = (dir: string, depth = 0) => {
    if (!dir || depth > 2 || !fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        scan(full, depth + 1);
      } else if (ent.isFile() && ent.name.endsWith('.enc.json') && !seenPaths.has(full)) {
        seenPaths.add(full);
        encFiles.push(full);
      }
    }
  };
  scan(path.resolve(opts.rootDir));
  if (opts.legacyDir) scan(path.resolve(opts.legacyDir));
  if (opts.secondaryDir) scan(path.resolve(opts.secondaryDir));
  encFiles.sort();

  const items: HistoricalDecryptionItem[] = [];
  for (const file of encFiles) {
    try {
      const raw = fs.readFileSync(file);
      const envelope = JSON.parse(raw.toString('utf8')) as EncryptedEnvelope;
      const { plaintext, keySource, keyFingerprint } = decryptEnvelopeWithKeyRing(envelope, opts.keyFilePath);
      const dump = JSON.parse(plaintext) as { tables?: Record<string, unknown[]> };
      const tables = dump.tables || {};
      const totalRows = Object.values(tables).reduce((acc, arr) => acc + (Array.isArray(arr) ? arr.length : 0), 0);
      items.push({
        file: path.basename(file),
        backupId: envelope.manifest.backupId,
        backupTier: envelope.manifest.backupTier,
        createdAt: envelope.manifest.createdAt,
        ok: true,
        keySource,
        keyFingerprint,
        tableCount: Object.keys(tables).length,
        totalRows,
      });
    } catch (err) {
      items.push({
        file: path.basename(file),
        backupId: path.basename(file, '.enc.json'),
        backupTier: 'UNKNOWN',
        createdAt: '',
        ok: false,
        error: err instanceof Error ? err.message : 'Decryption failed',
      });
    }
  }

  const passedCount = items.filter((i) => i.ok).length;
  const failedCount = items.length - passedCount;
  return {
    ok: failedCount === 0,
    checkedAt,
    totalChecked: items.length,
    passedCount,
    failedCount,
    keyRingFingerprints: ring.map((r) => ({ source: r.source, fingerprint: r.fingerprint })),
    items,
  };
}

export interface DuplicateSkuProduct {
  productId: string;
  sku: string;
  productName: string;
  brand: string;
  category: string;
  mrp: string;
  purchasePrice: string;
  retailPrice: string;
  mechanicPrice: string;
  currentStock: number;
  status: string;
  imageUrl: string;
  updatedAt: string;
  saleItemsCount: number;
  purchaseItemsCount: number;
  specialOffersCount: number;
  batterySerialsCount: number;
  priceAuditCount: number;
}

export interface DuplicateSkuGroup {
  normalizedSku: string;
  products: DuplicateSkuProduct[];
}

export async function getDuplicateSkuGroups(pool: Pool): Promise<DuplicateSkuGroup[]> {
  const res = await pool.query<{
    norm_sku: string;
    product_id: string;
    sku: string;
    product_name: string;
    brand: string | null;
    category: string | null;
    mrp: string;
    purchase_price: string;
    retail_price: string;
    mechanic_price: string;
    current_stock: number;
    status: string;
    image_url: string | null;
    updated_at: string;
    sale_items_count: string;
    purchase_items_count: string;
    special_offers_count: string;
    battery_serials_count: string;
    price_audit_count: string;
  }>(`
    SELECT
      UPPER(TRIM(p.sku)) AS norm_sku,
      p.product_id,
      p.sku,
      p.product_name,
      p.brand,
      p.category,
      p.mrp::text,
      p.purchase_price::text,
      p.retail_price::text,
      p.mechanic_price::text,
      p.current_stock,
      p.status,
      p.image_url,
      p.updated_at::text,
      (SELECT COUNT(*) FROM sale_items si WHERE si.product_id = p.product_id)::text AS sale_items_count,
      (SELECT COUNT(*) FROM purchase_items pi WHERE pi.product_id = p.product_id)::text AS purchase_items_count,
      (SELECT COUNT(*) FROM special_offers so WHERE so.product_id = p.product_id)::text AS special_offers_count,
      (SELECT COUNT(*) FROM battery_serials bs WHERE bs.product_id = p.product_id)::text AS battery_serials_count,
      (SELECT COUNT(*) FROM price_history_audit pha WHERE pha.product_id = p.product_id)::text AS price_audit_count
    FROM products p
    WHERE COALESCE(p.is_deleted, false) = false
      AND UPPER(TRIM(COALESCE(p.sku, ''))) IN (
        SELECT UPPER(TRIM(sku))
        FROM products
        WHERE COALESCE(is_deleted, false) = false AND TRIM(COALESCE(sku, '')) <> ''
        GROUP BY UPPER(TRIM(sku))
        HAVING COUNT(*) > 1
      )
    ORDER BY UPPER(TRIM(p.sku)), p.product_id;
  `);

  const map = new Map<string, DuplicateSkuProduct[]>();
  for (const r of res.rows) {
    const arr = map.get(r.norm_sku) || [];
    arr.push({
      productId: r.product_id,
      sku: r.sku,
      productName: r.product_name,
      brand: r.brand || '',
      category: r.category || '',
      mrp: r.mrp,
      purchasePrice: r.purchase_price,
      retailPrice: r.retail_price,
      mechanicPrice: r.mechanic_price,
      currentStock: Number(r.current_stock || 0),
      status: r.status || 'ACTIVE',
      imageUrl: r.image_url || '',
      updatedAt: r.updated_at || '',
      saleItemsCount: Number(r.sale_items_count || 0),
      purchaseItemsCount: Number(r.purchase_items_count || 0),
      specialOffersCount: Number(r.special_offers_count || 0),
      batterySerialsCount: Number(r.battery_serials_count || 0),
      priceAuditCount: Number(r.price_audit_count || 0),
    });
    map.set(r.norm_sku, arr);
  }
  return Array.from(map.entries()).map(([normalizedSku, products]) => ({ normalizedSku, products }));
}

