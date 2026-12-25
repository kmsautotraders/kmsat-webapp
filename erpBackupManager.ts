import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Pool } from 'pg';

export interface BackupTableSummary {
  tableName: string;
  rowCount: number;
  columns: Array<{ column_name: string; data_type: string; is_nullable: string }>;
}

export interface BackupManifest {
  backupId: string;
  createdAt: string;
  databaseName: string;
  encryptionAlgorithm: 'aes-256-gcm';
  tableCount: number;
  totalRows: number;
  tables: BackupTableSummary[];
  plaintextByteSize: number;
  encryptedByteSize: number;
  encryptedSha256: string;
  primaryPath: string;
  secondaryPath?: string;
}

export interface RestoreVerificationReport {
  ok: boolean;
  verifiedAt: string;
  backupId: string;
  checksumVerified: boolean;
  decryptionVerified: boolean;
  schemaTablesVerified: number;
  totalRowsVerified: number;
  keyCounts: {
    products: number;
    sales: number;
    purchases: number;
    users: number;
    batterySerials: number;
    pricingSettings: number;
    settings: number;
    expenses: number;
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
  manifest: Omit<BackupManifest, 'primaryPath' | 'secondaryPath' | 'encryptedByteSize' | 'encryptedSha256'>;
}

export function loadOrCreateBackupKey(keyFilePath: string): Buffer {
  const dir = path.dirname(keyFilePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  }
  if (fs.existsSync(keyFilePath)) {
    const raw = fs.readFileSync(keyFilePath, 'utf8').trim();
    const buf = Buffer.from(raw, 'hex');
    if (buf.length === 32) {
      return buf;
    }
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(keyFilePath, key.toString('hex'), { mode: 0o600 });
  return key;
}

function isSafeIdentifier(name: string): boolean {
  return /^[a-z_][a-z0-9_]*$/.test(name);
}

export async function createEncryptedPostgresBackup(opts: {
  pool: Pool;
  primaryDir: string;
  secondaryDir?: string;
  keyFilePath: string;
  databaseName: string;
}): Promise<BackupManifest> {
  const { pool, primaryDir, secondaryDir, keyFilePath, databaseName } = opts;
  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[-:T]/g, '').slice(0, 14);
  const backupId = `pg-backup-${stamp}-${crypto.randomBytes(3).toString('hex')}`;

  if (!fs.existsSync(primaryDir)) {
    fs.mkdirSync(primaryDir, { recursive: true, mode: 0o700 });
  }
  if (secondaryDir && !fs.existsSync(secondaryDir)) {
    fs.mkdirSync(secondaryDir, { recursive: true, mode: 0o700 });
  }

  const tablesResult = await pool.query<{ table_name: string }>(
    `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;`
  );
  const tableNames = tablesResult.rows.map((r) => r.table_name).filter(isSafeIdentifier);

  const fkResult = await pool.query(
    `SELECT tc.table_name, kcu.column_name, ccu.table_name AS foreign_table_name, ccu.column_name AS foreign_column_name
     FROM information_schema.table_constraints AS tc
     JOIN information_schema.key_column_usage AS kcu ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
     JOIN information_schema.constraint_column_usage AS ccu ON ccu.constraint_name = tc.constraint_name AND ccu.table_schema = tc.table_schema
     WHERE tc.constraint_type = 'FOREIGN KEY' AND tc.table_schema = 'public'
     ORDER BY tc.table_name;`
  );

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
    format: 'kms-erp-pg-dump-json-v1',
    backupId,
    createdAt,
    databaseName,
    foreignKeys: fkResult.rows,
    tables: tablesData,
  };
  const plaintext = Buffer.from(JSON.stringify(plaintextObj), 'utf8');

  const key = loadOrCreateBackupKey(keyFilePath);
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
      createdAt,
      databaseName,
      encryptionAlgorithm: 'aes-256-gcm',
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
  };

  const manifestPath = path.join(primaryDir, `${backupId}.manifest.json`);
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), { mode: 0o600 });
  if (secondaryDir) {
    fs.writeFileSync(path.join(secondaryDir, `${backupId}.manifest.json`), JSON.stringify(manifest, null, 2), {
      mode: 0o600,
    });
  }

  return manifest;
}

export async function verifyEncryptedPostgresBackup(opts: {
  backupFilePath: string;
  expectedSha256?: string;
  keyFilePath: string;
  pool: Pool;
}): Promise<RestoreVerificationReport> {
  const { backupFilePath, expectedSha256, keyFilePath, pool } = opts;
  const errors: string[] = [];
  let checksumVerified = false;
  let decryptionVerified = false;
  let transactionRoundTripPassed = false;
  let backupId = '';
  let schemaTablesVerified = 0;
  let totalRowsVerified = 0;
  const keyCounts = {
    products: 0,
    sales: 0,
    purchases: 0,
    users: 0,
    batterySerials: 0,
    pricingSettings: 0,
    settings: 0,
    expenses: 0,
  };

  try {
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

    const key = loadOrCreateBackupKey(keyFilePath);
    const iv = Buffer.from(envelope.iv, 'base64url');
    const tag = Buffer.from(envelope.tag, 'base64url');
    const ciphertext = Buffer.from(envelope.ciphertext, 'base64url');
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
    const dump = JSON.parse(decrypted) as {
      tables: Record<string, unknown[]>;
    };
    decryptionVerified = true;

    const liveTablesRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name;`
    );
    const liveTables = new Set(liveTablesRes.rows.map((r) => r.table_name));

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
        errors.push(`Table ${summary.tableName} does not exist in target PostgreSQL schema.`);
        continue;
      }
      schemaTablesVerified++;
      totalRowsVerified += rows.length;
    }

    keyCounts.products = (dump.tables['products'] || []).length;
    keyCounts.sales = (dump.tables['sales'] || []).length;
    keyCounts.purchases = (dump.tables['purchases'] || []).length;
    keyCounts.users = (dump.tables['users'] || []).length;
    keyCounts.batterySerials = (dump.tables['battery_serials'] || []).length;
    keyCounts.pricingSettings = (dump.tables['pricing_settings'] || []).length;
    keyCounts.settings = (dump.tables['settings'] || []).length;
    keyCounts.expenses = (dump.tables['expenses'] || []).length;

    // Isolated transaction restore-readback test (ALWAYS rolled back; never modifies production data)
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      if (keyCounts.products > 0) {
        const sample = (dump.tables['products'] as Array<Record<string, unknown>>)[0];
        const prodCheck = await client.query<{ cnt: string }>(
          `SELECT COUNT(*)::text AS cnt FROM products WHERE product_id = $1;`,
          [String(sample['product_id'] || '')]
        );
        if (Number(prodCheck.rows[0]?.cnt || 0) !== 1) {
          errors.push('Sample restored product ID could not be read back from PostgreSQL.');
        }
      }
      // Verify temporary in-transaction table restore works (non-persistent PG_TEMP table, dropped automatically on ROLLBACK)
      await client.query(
        `CREATE TEMP TABLE kms_restore_verify_tmp (product_id text PRIMARY KEY, sku text NOT NULL, retail_price numeric(12,2) NOT NULL) ON COMMIT DROP;`
      );
      for (const row of (dump.tables['products'] || []) as Array<Record<string, unknown>>) {
        await client.query(
          `INSERT INTO kms_restore_verify_tmp (product_id, sku, retail_price) VALUES ($1, $2, $3);`,
          [String(row['product_id']), String(row['sku']), String(row['retail_price'] ?? '0')]
        );
      }
      const restoredCountRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM kms_restore_verify_tmp;`);
      if (Number(restoredCountRes.rows[0]?.cnt || 0) !== keyCounts.products) {
        errors.push('In-transaction temp table restore count mismatch.');
      } else {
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
    ok: errors.length === 0 && checksumVerified && decryptionVerified && transactionRoundTripPassed,
    verifiedAt: new Date().toISOString(),
    backupId,
    checksumVerified,
    decryptionVerified,
    schemaTablesVerified,
    totalRowsVerified,
    keyCounts,
    transactionRoundTripPassed,
    errors,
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
        manifests.push(parsed);
      }
    } catch {
      // Skip malformed manifests
    }
  }
  return manifests.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function applyBackupRetention(backupDir: string, keepLatest = 14): number {
  const manifests = listBackupManifests(backupDir);
  let removed = 0;
  for (const m of manifests.slice(keepLatest)) {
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
