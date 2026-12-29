import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import {
  applyBackupRetention,
  createEncryptedPostgresBackup,
  getTierRetentionLimits,
  markManifestVerified,
  resolveTierBackupDir,
  runPostgresIntegrityCheck,
  verifyEncryptedPostgresBackup,
} from '../erpBackupManager.ts';
import { createPool } from '../src/db/index.ts';
import { hasPostgresEnv, recordBackupLog } from '../src/db/kmsRepository.ts';

const REQUIRED_TABLES = [
  'products',
  'users',
  'sales',
  'sale_items',
  'purchases',
  'purchase_items',
  'payments',
  'gst_records',
  'orders',
  'customer_enquiries',
  'battery_serials',
  'expenses',
  'special_offers',
  'special_offer_leads',
  'backup_logs',
  'security_audit_logs',
];

const DESTRUCTIVE_PATTERNS = [
  /prisma\s+migrate\s+reset/i,
  /drizzle-kit\s+push\s+--force/i,
  /drop\s+table/i,
  /truncate\s+table/i,
  /--force-reset/i,
];

async function main() {
  const errors: string[] = [];
  const warnings: string[] = [];
  const checks: Record<string, unknown> = {};

  // 1. Validate package.json contains zero destructive database reset hooks
  const pkgPath = path.resolve(process.cwd(), 'package.json');
  const pkgRaw = fs.readFileSync(pkgPath, 'utf8');
  const pkg = JSON.parse(pkgRaw) as { scripts?: Record<string, string> };
  const scriptValues = Object.entries(pkg.scripts || {});
  const flaggedScripts = scriptValues
    .filter(([, cmd]) => DESTRUCTIVE_PATTERNS.some((rx) => rx.test(cmd)))
    .map(([name]) => name);

  checks.destructiveScriptsCheck = flaggedScripts.length === 0 ? 'PASSED' : `FAILED (${flaggedScripts.join(', ')})`;
  if (flaggedScripts.length > 0) {
    errors.push(`Destructive database commands detected in package.json scripts: ${flaggedScripts.join(', ')}`);
  }

  // 2. Validate PostgreSQL environment variables
  if (!hasPostgresEnv()) {
    errors.push('Missing required SQL_HOST / SQL_DB_NAME / SQL_USER PostgreSQL configuration.');
    console.error(JSON.stringify({ ok: false, checks, warnings, errors }, null, 2));
    process.exit(1);
  }
  checks.envCheck = 'PASSED';

  const pool = createPool();
  try {
    // 3. Test live PostgreSQL connection
    await pool.query('SELECT 1;');
    checks.pgConnection = 'CONNECTED';

    // 4. Verify all critical ERP tables exist & record baseline row counts
    const tblRes = await pool.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';`
    );
    const existingTables = new Set(tblRes.rows.map((r) => r.table_name));
    const missingTables = REQUIRED_TABLES.filter((t) => !existingTables.has(t));
    if (missingTables.length > 0) {
      errors.push(`Missing critical PostgreSQL tables: ${missingTables.join(', ')}`);
    }
    checks.schemaTablesCheck = missingTables.length === 0 ? 'PASSED' : `MISSING (${missingTables.join(', ')})`;

    const counts: Record<string, number> = {};
    for (const tbl of REQUIRED_TABLES) {
      if (existingTables.has(tbl)) {
        const cRes = await pool.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM "${tbl}";`);
        counts[tbl] = Number(cRes.rows[0]?.cnt || 0);
      }
    }
    checks.liveTableCounts = counts;

    // 5. Run full read-only PostgreSQL data integrity check & FK audit
    const integrity = await runPostgresIntegrityCheck(pool);
    checks.onDeleteRestrictConstraints = integrity.foreignKeys.restrictCount;
    checks.onDeleteCascadeConstraints = integrity.foreignKeys.cascadeCount;
    checks.integrityOk = integrity.ok;
    checks.integrityIssues = integrity.issues;
    if (integrity.foreignKeys.restrictCount < 10) {
      errors.push(`Expected >= 10 ON DELETE RESTRICT foreign keys, found ${integrity.foreignKeys.restrictCount}.`);
    }
    for (const iss of integrity.issues) {
      if (iss.severity === 'critical') errors.push(`[${iss.code}] ${iss.message}`);
      else warnings.push(`[${iss.code}] ${iss.message}`);
    }

    // 6. Create and verify a PRE_DEPLOY encrypted backup
    const rootBackupDir = path.resolve(process.env.KMS_BACKUP_DIR || '/app/backups/kms-erp');
    const secondaryDir = path.resolve(process.env.KMS_BACKUP_SECONDARY_DIR || path.join(process.cwd(), 'data', 'backups'));
    const offsiteDir = process.env.KMS_BACKUP_OFFSITE_DIR ? path.resolve(process.env.KMS_BACKUP_OFFSITE_DIR) : undefined;
    const keyFilePath = path.resolve(process.env.KMS_BACKUP_KEY_FILE || '/app/backups/.kms_backup_key');
    const targetDir = resolveTierBackupDir(rootBackupDir, 'PRE_DEPLOY');
    const databaseName = String(process.env.SQL_DB_NAME || 'cloud_sql_development_database');
    const retention = getTierRetentionLimits();

    const manifest = await createEncryptedPostgresBackup({
      pool,
      primaryDir: targetDir,
      secondaryDir,
      offsiteDir,
      keyFilePath,
      databaseName,
      backupTier: 'PRE_DEPLOY',
    });

    const report = await verifyEncryptedPostgresBackup({
      backupFilePath: manifest.primaryPath,
      expectedSha256: manifest.encryptedSha256,
      expectedByteSize: manifest.encryptedByteSize,
      keyFilePath,
      pool,
    });
    markManifestVerified(manifest, report.ok, report.verifiedAt);
    if (report.ok) {
      applyBackupRetention(targetDir, retention.PRE_DEPLOY);
      applyBackupRetention(secondaryDir, Math.max(retention.DAILY, 30));
    }

    await recordBackupLog({
      backupId: manifest.backupId,
      backupTier: 'PRE_DEPLOY',
      action: report.ok ? 'VERIFY_PASSED' : 'VERIFY_FAILED',
      databaseName: manifest.databaseName,
      tableCount: manifest.tableCount,
      totalRows: manifest.totalRows,
      encryptedByteSize: manifest.encryptedByteSize,
      encryptedSha256: manifest.encryptedSha256,
      primaryPath: manifest.primaryPath,
      secondaryPath: manifest.secondaryPath,
      verifiedOk: report.ok,
      restoreTestedAt: report.verifiedAt,
      performedBy: 'DEPLOY_SAFETY_CHECK',
      details: { errors: report.errors, warningsCount: warnings.length, offsiteConfigured: Boolean(offsiteDir) },
    });

    checks.preDeployBackup = {
      backupId: manifest.backupId,
      verifiedOk: report.ok,
      tableCount: manifest.tableCount,
      totalRows: manifest.totalRows,
      encryptionKeySource: manifest.encryptionKeySource,
      schemaMetadataIncluded: report.schemaMetadataIncluded,
      fileSizeVerified: report.fileSizeVerified,
      checksumVerified: report.checksumVerified,
      decryptionVerified: report.decryptionVerified,
      transactionRoundTripPassed: report.transactionRoundTripPassed,
    };
    if (!report.ok) {
      errors.push(`Pre-deploy backup verification failed: ${report.errors.join(' ')}`);
    }

    const ok = errors.length === 0;
    console.log(JSON.stringify({ ok, checks, warnings, errors }, null, 2));
    if (!ok) {
      process.exitCode = 1;
    }
  } finally {
    await pool.end().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('[deploySafetyCheck] Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
