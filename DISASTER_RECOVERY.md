# KMS Auto Traders ERP — Production Backup, Key Rotation & Disaster Recovery Runbook

This runbook covers offsite durable storage, encryption key migration/rotation, Cloud SQL Automated Backups & Point-in-Time Recovery (PITR), and controlled recovery steps for the KMS Auto Traders ERP PostgreSQL database (`crafty-athlete-jdrm3:asia-south1:ai-studio-b21a4ab8`).

## Core Rules

1. **PostgreSQL is the Single Source of Truth.** Never allow `kms_store.json`, browser storage, Google Sheets, or legacy imports to overwrite production PostgreSQL records.
2. **Zero Destructive Recovery in Production.** Never run `DROP TABLE`, `TRUNCATE`, `DELETE ALL`, or forced schema resets against live production.
3. **Never Silently Replace the Encryption Key.** Set `KMS_BACKUP_ALLOW_KEY_GENERATION=0` in production so a missing key fails explicitly instead of generating a new key that cannot decrypt historical backups.
4. **Restore to a Temporary Database First.** Always decrypt, verify checksum, restore, and inspect an encrypted backup in an isolated temporary PostgreSQL database before touching production.
5. **Explicit Owner Approval Required** before enabling Cloud SQL instance changes, replacing production records, or updating SKUs.

---

## 1. Offsite Google Cloud Storage (GCS) Setup

Run these commands from an authorized Google Cloud operator workstation (never run inside the app repo or commit secrets):

```bash
PROJECT_ID="crafty-athlete-jdrm3"
REGION="asia-south1"
BUCKET_NAME="kms-auto-traders-erp-backups-prod"

# 1. Create private versioned bucket with uniform bucket-level access
gcloud storage buckets create "gs://${BUCKET_NAME}" \
  --project="${PROJECT_ID}" \
  --location="${REGION}" \
  --uniform-bucket-level-access \
  --public-access-prevention

gcloud storage buckets update "gs://${BUCKET_NAME}" --versioning

# 2. Grant least-privilege object creation + read-back verification to Cloud Run runtime SA
RUNTIME_SA="<your-cloud-run-service-account>@${PROJECT_ID}.iam.gserviceaccount.com"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET_NAME}" \
  --member="serviceAccount:${RUNTIME_SA}" \
  --role="roles/storage.objectAdmin"

# 3. Set Cloud Run environment variables (direct verified GCS upload + download-back SHA-256 check)
gcloud run services update <cloud-run-service-name> \
  --region="${REGION}" \
  --update-env-vars="GCS_BACKUP_BUCKET=${BUCKET_NAME},GCS_BACKUP_PREFIX=kms-erp-backups,KMS_BACKUP_ALLOW_KEY_GENERATION=0"
```

After configuring, run `npx tsx scripts/backupCli.ts manual` (or click **Create Verified Backup** in the Owner Dashboard). The uploader retries up to **3 times** with exponential backoff and downloads back the encrypted file from GCS to confirm exact byte length and SHA-256 before reporting `offsiteStatus: "VERIFIED"`.

---

## 2. External Encryption Key Migration & Zero-Downtime Rotation

### Migrate the Existing Key (Preserves 100% of Historical Backups)

Do **not** generate a new key during migration. Copy the **existing** 64-character hex key currently stored in `/app/backups/.kms_backup_key` into Google Secret Manager (or your secure deployment secret panel):

```bash
PROJECT_ID="crafty-athlete-jdrm3"

# Store existing key securely without printing it to shell history/logs
gcloud secrets create kms-backup-encryption-key \
  --project="${PROJECT_ID}" \
  --data-file=/app/backups/.kms_backup_key

# Bind secret as KMS_BACKUP_ENCRYPTION_KEY in Cloud Run and lock down auto-generation
gcloud run services update <cloud-run-service-name> \
  --region=asia-south1 \
  --update-secrets="KMS_BACKUP_ENCRYPTION_KEY=kms-backup-encryption-key:latest" \
  --update-env-vars="KMS_BACKUP_ALLOW_KEY_GENERATION=0"
```

After binding the secret:
1. Open **Owner Dashboard → Data Safety → Encrypted Backups** and click **Verify All Historical Backups**.
2. Confirm `failedCount: 0` and verify the reported key fingerprint matches your previous backup key fingerprint.
3. Keep an offline encrypted recovery copy of the key in a hardware password manager / sealed vault accessible only to the Owner.

### Rotate the Encryption Key Safely (Zero-Downtime)

1. Generate a new 32-byte hex key: `openssl rand -hex 32`.
2. Move the old key into `KMS_BACKUP_KEY_PREVIOUS` (comma-separated if multiple older keys exist).
3. Place the new key into `KMS_BACKUP_ENCRYPTION_KEY`.
4. Run **Verify All Historical Backups** — older backups decrypt transparently via `KMS_BACKUP_KEY_PREVIOUS`, while all new backups encrypt with the new `KMS_BACKUP_ENCRYPTION_KEY`.
5. Keep old keys in `KMS_BACKUP_KEY_PREVIOUS` for at least as long as the oldest retained monthly backup (**12 months**).

---

## 3. Cloud SQL Automated Backups & Point-in-Time Recovery (PITR)

Inspect the actual Cloud SQL control-plane configuration from an operator workstation:

```bash
gcloud sql instances describe ai-studio-b21a4ab8 \
  --project=crafty-athlete-jdrm3 \
  --format="value(settings.backupConfiguration)"
```

After **Owner approval**, enable automated daily backups (30-day retention) and PITR (7-day transaction log retention) without recreating or resetting the database:

```bash
gcloud sql instances patch ai-studio-b21a4ab8 \
  --project=crafty-athlete-jdrm3 \
  --backup-start-time=20:30 \
  --retained-backups-count=30 \
  --enable-point-in-time-recovery \
  --retained-transaction-log-days=7
```

*(20:30 UTC = 02:00 AM IST.)*

### Expected Recovery Objectives (RTO / RPO)

| Scenario | Recovery Source | Target RPO | Expected RTO |
| --- | --- | --- | --- |
| Accidental soft delete / single record edit | Owner Recycle Bin / Selective Recovery | Immediate | 2–5 minutes |
| Bad bulk import / unwanted Sheets sync | Latest pre-import encrypted backup | Up to 6h (scheduled) / instant if manual | 15–30 minutes |
| Failed deployment or migration | Pre-deploy/pre-migration backup + rollback | Zero (snapshot taken prior) | 10–25 minutes |
| Database corruption / accidental drop | Cloud SQL PITR (once enabled) | Seconds–5 minutes | 15–45 minutes |
| Full container / region outage | Offsite GCS encrypted backup → new temp Cloud SQL DB | Up to 6h (scheduled) | 30–60 minutes |

---

## 4. Isolated Restore Procedure (Verify Before Cutover)

1. Download the verified `.enc.json` backup from GCS (or Owner Dashboard → **Download Encrypted**) and verify its SHA-256 matches the manifest.
2. Decrypt in memory or on an encrypted operator volume using `KMS_BACKUP_ENCRYPTION_KEY` (or `KMS_BACKUP_KEY_PREVIOUS` for rotated snapshots).
3. Restore tables, columns, **indexes (`pg_indexes`)**, **sequences (`pg_sequences`)**, **foreign keys (`pg_constraint`)**, and rows into a **separate temporary PostgreSQL database** (never live production).
4. Validate table counts, SKU uniqueness, prices, stock totals, sales/invoice totals, payments, offers, and Owner/Staff authentication against the temporary database.
5. Obtain explicit **Owner approval** before changing `SQL_HOST` / `SQL_DB_NAME` or promoting recovered records.

---

## 5. Safe Deployment & Migration Workflow

```bash
npx tsx scripts/backupCli.ts pre-deploy
npx tsx scripts/deploySafetyCheck.ts
```

1. Confirm `ok: true`, `onDeleteCascadeConstraints: 0`, and `offsiteStatus: "VERIFIED"` (once GCS is configured).
2. Apply additive-only migrations; never drop live columns or tables.
3. Re-verify `GET /api/owner/data-health` and `GET /api/owner/integrity-report` after deployment.

---

## 6. Recovery Quick Reference (All 7 Scenarios)

1. **Accidental edit / soft delete**: Restore from **Recycle Bin** or **Selective Recovery**.
2. **Failed deployment**: Roll back Cloud Run revision and verify against `PRE_DEPLOY` snapshot.
3. **Failed migration**: Halt migrations; inspect `PRE_MIGRATION` backup in a temporary DB before any fix.
4. **Database corruption**: Lock writes, preserve corrupted DB read-only, restore to temporary DB via Cloud SQL PITR or GCS backup, verify, get Owner approval.
5. **Server / container failure**: Redeploy container, reattach Cloud SQL + Secret Manager secrets, verify latest offsite backup.
6. **Accidental bulk import**: Compare live PostgreSQL vs pre-import encrypted backup and selectively restore only impacted rows.
7. **Malicious modification**: Rotate `SESSION_SECRET`, DB password, and Owner/Staff passwords; preserve audit logs; restore clean snapshot into temporary DB; verify and cut over with Owner sign-off.
