import 'dotenv/config';
import path from 'path';
import {
  applyBackupRetention,
  createEncryptedPostgresBackup,
  getTierRetentionLimits,
  markManifestVerified,
  normalizeBackupTier,
  resolveTierBackupDir,
  verifyEncryptedPostgresBackup,
} from '../erpBackupManager.ts';
import { createPool } from '../src/db/index.ts';
import { hasPostgresEnv, recordBackupLog } from '../src/db/kmsRepository.ts';

async function main() {
  const tierArg = process.argv[2] || 'manual';
  const tier = normalizeBackupTier(tierArg);

  if (!hasPostgresEnv()) {
    console.log(
      JSON.stringify({
        ok: true,
        skipped: true,
        tier,
        reason: 'PostgreSQL environment variables unavailable or SKIP_DB_SYNC=1; CLI backup skipped cleanly.',
      })
    );
    return;
  }

  const rootBackupDir = path.resolve(process.env.KMS_BACKUP_DIR || '/app/backups/kms-erp');
  const secondaryDir = path.resolve(process.env.KMS_BACKUP_SECONDARY_DIR || path.join(process.cwd(), 'data', 'backups'));
  const offsiteDir = process.env.KMS_BACKUP_OFFSITE_DIR ? path.resolve(process.env.KMS_BACKUP_OFFSITE_DIR) : undefined;
  const gcsBucket = String(process.env.GCS_BACKUP_BUCKET || '').trim() || undefined;
  const gcsPrefix = String(process.env.GCS_BACKUP_PREFIX || 'kms-erp-backups').trim();
  const keyFilePath = path.resolve(process.env.KMS_BACKUP_KEY_FILE || '/app/backups/.kms_backup_key');
  const targetDir = resolveTierBackupDir(rootBackupDir, tier);
  const databaseName = String(process.env.SQL_DB_NAME || 'cloud_sql_development_database');
  const retention = getTierRetentionLimits();

  const pool = createPool();
  try {
    const manifest = await createEncryptedPostgresBackup({
      pool,
      primaryDir: targetDir,
      secondaryDir,
      offsiteDir,
      gcsBucket,
      gcsPrefix,
      keyFilePath,
      databaseName,
      backupTier: tier,
    });

    const report = await verifyEncryptedPostgresBackup({
      backupFilePath: manifest.primaryPath,
      expectedSha256: manifest.encryptedSha256,
      expectedByteSize: manifest.encryptedByteSize,
      keyFilePath,
      pool,
    });

    const offsiteFailed = manifest.offsiteStatus === 'FAILED';
    const overallOk = report.ok && !offsiteFailed;
    markManifestVerified(manifest, overallOk, report.verifiedAt);
    const prunedCount = report.ok ? applyBackupRetention(targetDir, retention[tier]) : 0;
    const secondaryPrunedCount = report.ok ? applyBackupRetention(secondaryDir, Math.max(retention.DAILY, 30)) : 0;

    await recordBackupLog({
      backupId: manifest.backupId,
      backupTier: tier,
      action: overallOk ? 'VERIFY_PASSED' : 'VERIFY_FAILED',
      databaseName: manifest.databaseName,
      tableCount: manifest.tableCount,
      totalRows: manifest.totalRows,
      encryptedByteSize: manifest.encryptedByteSize,
      encryptedSha256: manifest.encryptedSha256,
      primaryPath: manifest.primaryPath,
      secondaryPath: manifest.secondaryPath,
      verifiedOk: overallOk,
      restoreTestedAt: report.verifiedAt,
      performedBy: 'CLI',
      details: {
        prunedCount,
        secondaryPrunedCount,
        tier,
        encryptionKeySource: manifest.encryptionKeySource,
        encryptionKeyFingerprint: manifest.encryptionKeyFingerprint,
        schemaMetadataIncluded: report.schemaMetadataIncluded,
        offsiteStatus: manifest.offsiteStatus,
        offsiteDestination: manifest.offsiteDestination,
        offsiteAttempts: manifest.offsiteAttempts,
        offsiteError: manifest.offsiteError,
        schemaDriftWarnings: report.schemaDriftWarnings,
        errors: report.errors,
      },
    });

    console.log(
      JSON.stringify(
        {
          ok: overallOk,
          backupId: manifest.backupId,
          tier,
          tableCount: manifest.tableCount,
          totalRows: manifest.totalRows,
          encryptedByteSize: manifest.encryptedByteSize,
          encryptedSha256: manifest.encryptedSha256,
          encryptionKeySource: manifest.encryptionKeySource,
          encryptionKeyFingerprint: manifest.encryptionKeyFingerprint,
          schemaMetadataIncluded: report.schemaMetadataIncluded,
          indexCount: manifest.indexCount,
          sequenceCount: manifest.sequenceCount,
          foreignKeyCount: manifest.foreignKeyCount,
          primaryPath: manifest.primaryPath,
          offsiteStatus: manifest.offsiteStatus,
          offsiteDestination: manifest.offsiteDestination || null,
          offsiteAttempts: manifest.offsiteAttempts ?? 0,
          offsiteError: manifest.offsiteError || null,
          verifiedOk: overallOk,
          fileSizeVerified: report.fileSizeVerified,
          checksumVerified: report.checksumVerified,
          decryptionVerified: report.decryptionVerified,
          transactionRoundTripPassed: report.transactionRoundTripPassed,
          prunedCount,
          secondaryPrunedCount,
          retentionApplied: retention[tier],
          schemaDriftWarnings: report.schemaDriftWarnings,
          errors: report.errors,
        },
        null,
        2
      )
    );

    if (!overallOk) {
      process.exitCode = 1;
    }
  } finally {
    await pool.end().catch(() => undefined);
  }
}

main().catch((err) => {
  console.error('[backupCli] Fatal error:', err instanceof Error ? err.message : err);
  process.exit(1);
});
