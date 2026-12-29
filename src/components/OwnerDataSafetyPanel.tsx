import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Database,
  Download,
  FileSpreadsheet,
  HardDrive,
  History,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { parseSafeJson } from '../utils/safeApi';

type BackupTier = 'MANUAL' | 'DAILY' | 'WEEKLY' | 'MONTHLY' | 'PRE_DEPLOY' | 'PRE_MIGRATION';
type RecycleFilterType = 'ALL' | 'PRODUCT' | 'SALE' | 'PURCHASE' | 'EXPENSE' | 'ORDER' | 'ENQUIRY' | 'LEAD' | 'USER';

interface DataHealthData {
  primaryDatabase: string;
  dbConnected: boolean;
  dbLatencyMs: number;
  counts: {
    products: number;
    customers: number;
    staff: number;
    sales: number;
    purchases: number;
    enquiries: number;
    expenses: number;
    recycleBin: number;
  };
  lastBackupAt: string;
  lastBackupId: string;
  lastBackupTier: string;
  lastBackupStatus?: 'VERIFIED' | 'UNVERIFIED' | 'FAILED';
  lastBackupSize?: number;
  lastBackupSha256?: string;
  lastRestoreTestAt: string;
  lastRestoreTestPassed: boolean;
  nextScheduledBackupAt?: string;
  backupSchedule?: {
    intervalHours: number;
    overdueThresholdHours: number;
    tiers: string[];
  };
  retentionConfig?: {
    DAILY: number;
    WEEKLY: number;
    MONTHLY: number;
    PRE_DEPLOY: number;
    PRE_MIGRATION: number;
    MANUAL: number;
  };
  encryptionKeySource?: string;
  encryptionKeyFingerprint?: string;
  encryptionAlgorithm?: string;
  offsiteConfigured?: boolean;
  offsiteStatus?: 'NOT_CONFIGURED' | 'VERIFIED' | 'FAILED' | 'UNVERIFIED';
  offsiteDestination?: string;
  offsiteVerifiedAt?: string;
  offsiteError?: string;
  gcsBucketConfigured?: boolean;
  storageMode?: string;
  integritySummary?: {
    issueCount: number;
    duplicateSkuCount: number;
    fkRestrictCount: number;
    fkCascadeCount: number;
  };
  failedApiWrites: number;
  unexpectedDeletionAttempts: number;
  alerts: Array<{ level: 'critical' | 'warn'; code: string; message: string }>;
}

interface IntegrityIssueItem {
  severity: 'critical' | 'warn' | 'info';
  code: string;
  table: string;
  count: number;
  message: string;
  sampleIds?: string[];
}

interface IntegrityReportData {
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
  issues: IntegrityIssueItem[];
}

interface RecoveryGuideData {
  ok: boolean;
  title: string;
  rules: string[];
  scenarios: Array<{ id: string; name: string; steps: string[] }>;
}

interface HistoricalDecryptionResult {
  ok: boolean;
  checkedAt: string;
  totalChecked: number;
  passedCount: number;
  failedCount: number;
  keyRingFingerprints: Array<{ source: string; fingerprint: string }>;
}

interface DuplicateSkuProductItem {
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

interface DuplicateSkuGroupItem {
  normalizedSku: string;
  products: DuplicateSkuProductItem[];
}

interface RecycleBinItem {
  entityType: Exclude<RecycleFilterType, 'ALL'>;
  id: string;
  label: string;
  sublabel: string;
  deletedAt: string;
  deletedBy: string;
  deletionReason: string;
  amount?: number;
  hasLinkedHistory: boolean;
  linkedSummary: string[];
}

interface BackupManifestItem {
  backupId: string;
  backupTier: BackupTier;
  createdAt: string;
  databaseName: string;
  tableCount: number;
  totalRows: number;
  encryptedByteSize: number;
  encryptedSha256: string;
  verifiedOk?: boolean;
  lastVerifiedAt?: string;
}

interface BackupLogItem {
  backupId: string;
  backupTier: string;
  action: string;
  tableCount: number;
  totalRows: number;
  verifiedOk: boolean;
  restoreTestedAt: string;
  performedBy: string;
  createdAt: string;
}

interface RecoveryMissingRecord {
  entityType: Exclude<RecycleFilterType, 'ALL'>;
  id: string;
  label: string;
  inRecycleBin: boolean;
}

interface SecurityLogItem {
  logId: string;
  eventType: string;
  severity: string;
  actorUsername: string;
  actorRole: string;
  outcome: string;
  createdAt: string;
  details: Record<string, unknown>;
}

interface Props {
  authHeaders: () => Record<string, string>;
  appsScriptUrl: string;
  onRestoredOrImported: () => void;
  onBanner: (b: { type: 'ok' | 'err'; text: string }) => void;
}

function fmtDateTime(iso: string): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
}

function fmtBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function OwnerDataSafetyPanel({
  authHeaders,
  appsScriptUrl,
  onRestoredOrImported,
  onBanner,
}: Props) {
  const [subTab, setSubTab] = useState<'health' | 'recycle' | 'backups' | 'recovery' | 'integrity' | 'sheets-audit'>('health');
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<DataHealthData | null>(null);
  const [recycleItems, setRecycleItems] = useState<RecycleBinItem[]>([]);
  const [recycleFilter, setRecycleFilter] = useState<RecycleFilterType>('ALL');
  const [recycleQuery, setRecycleQuery] = useState('');
  const [manifests, setManifests] = useState<BackupManifestItem[]>([]);
  const [backupLogs, setBackupLogs] = useState<BackupLogItem[]>([]);
  const [securityLogs, setSecurityLogs] = useState<SecurityLogItem[]>([]);
  const [paymentsCount, setPaymentsCount] = useState(0);
  const [gstCount, setGstCount] = useState(0);
  const [integrityReport, setIntegrityReport] = useState<IntegrityReportData | null>(null);
  const [recoveryGuide, setRecoveryGuide] = useState<RecoveryGuideData | null>(null);
  const [runningIntegrity, setRunningIntegrity] = useState(false);
  const [histDecryptBusy, setHistDecryptBusy] = useState(false);
  const [histDecryptResult, setHistDecryptResult] = useState<HistoricalDecryptionResult | null>(null);
  const [dupSkuGroups, setDupSkuGroups] = useState<DuplicateSkuGroupItem[]>([]);
  const [skuDrafts, setSkuDrafts] = useState<Record<string, string>>({});
  const [updatingSkuId, setUpdatingSkuId] = useState<string | null>(null);

  // Backups & Restore test actions
  const [selectedTier, setSelectedTier] = useState<BackupTier>('MANUAL');
  const [creatingBackup, setCreatingBackup] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  // Recycle Bin restore & permanent delete modal
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  const [permTarget, setPermTarget] = useState<RecycleBinItem | null>(null);
  const [permConfirmText, setPermConfirmText] = useState('');
  const [permBusy, setPermBusy] = useState(false);

  // Point-in-time Selective Recovery state
  const [recoveryBackupId, setRecoveryBackupId] = useState('');
  const [comparingRecovery, setComparingRecovery] = useState(false);
  const [missingRecords, setMissingRecords] = useState<RecoveryMissingRecord[] | null>(null);
  const [selectedRecoveryKeys, setSelectedRecoveryKeys] = useState<Set<string>>(new Set());
  const [recoveringBusy, setRecoveringBusy] = useState(false);

  // Controlled Google Sheets sync state
  const [overwriteStockOnImport, setOverwriteStockOnImport] = useState(false);
  const [sheetsDryRunBusy, setSheetsDryRunBusy] = useState(false);
  const [sheetsImportBusy, setSheetsImportBusy] = useState(false);
  const [sheetsExportBusy, setSheetsExportBusy] = useState(false);
  const [sheetsPreviewResult, setSheetsPreviewResult] = useState<{
    dryRun: boolean;
    sheetRows: number;
    added: number;
    updated: number;
    totalCatalogAfter: number;
  } | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const headers = authHeaders();
      const [hRes, rRes, bRes, sRes, pRes, gRes, rgRes] = await Promise.all([
        fetch('/api/owner/data-health', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/recycle-bin', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/backups', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/security-logs?limit=40', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/payments', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/gst-records', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/backups/recovery-guide', { headers, credentials: 'same-origin' }),
      ]);

      if (hRes.ok) {
        const hd = await parseSafeJson<DataHealthData>(hRes);
        setHealth(hd);
      }
      if (rRes.ok) {
        const rd = await parseSafeJson<{ items?: RecycleBinItem[] }>(rRes);
        setRecycleItems(Array.isArray(rd.items) ? rd.items : []);
      }
      if (bRes.ok) {
        const bd = await parseSafeJson<{ manifests?: BackupManifestItem[]; logs?: BackupLogItem[] }>(bRes);
        const mList = Array.isArray(bd.manifests) ? bd.manifests : [];
        setManifests(mList);
        setBackupLogs(Array.isArray(bd.logs) ? bd.logs : []);
        if (mList.length > 0) {
          setRecoveryBackupId((prev) => prev || mList[0].backupId);
        }
      }
      if (sRes.ok) {
        const sd = await parseSafeJson<{ logs?: SecurityLogItem[] }>(sRes);
        setSecurityLogs(Array.isArray(sd.logs) ? sd.logs : []);
      }
      if (pRes.ok) {
        const pd = await parseSafeJson<{ payments?: unknown[] }>(pRes);
        setPaymentsCount(Array.isArray(pd.payments) ? pd.payments.length : 0);
      }
      if (gRes.ok) {
        const gd = await parseSafeJson<{ gstRecords?: unknown[] }>(gRes);
        setGstCount(Array.isArray(gd.gstRecords) ? gd.gstRecords.length : 0);
      }
      if (rgRes.ok) {
        const rgd = await parseSafeJson<RecoveryGuideData>(rgRes);
        if (rgd.ok) setRecoveryGuide(rgd);
      }
    } catch {
      onBanner({ type: 'err', text: 'Failed to load database health and backup details.' });
    } finally {
      setLoading(false);
    }
  }, [authHeaders, onBanner]);

  const handleRunIntegrityReport = useCallback(async () => {
    setRunningIntegrity(true);
    try {
      const headers = authHeaders();
      const [intRes, dupRes] = await Promise.all([
        fetch('/api/owner/integrity-report', { headers, credentials: 'same-origin' }),
        fetch('/api/owner/products/duplicate-skus', { headers, credentials: 'same-origin' }),
      ]);
      const data = await parseSafeJson<IntegrityReportData & { error?: string }>(intRes);
      if (!intRes.ok) {
        onBanner({ type: 'err', text: data.error || 'Failed to run database integrity check.' });
      } else {
        setIntegrityReport(data);
        onBanner({
          type: 'ok',
          text:
            data.issues.length === 0
              ? 'Integrity scan complete: zero anomalies or orphan records found.'
              : `Integrity scan complete: ${data.issues.length} item(s) flagged for review.`,
        });
      }
      if (dupRes.ok) {
        const dupData = await parseSafeJson<{ groups?: DuplicateSkuGroupItem[] }>(dupRes);
        const groups = Array.isArray(dupData.groups) ? dupData.groups : [];
        setDupSkuGroups(groups);
        setSkuDrafts((prev) => {
          const next = { ...prev };
          for (const g of groups) {
            for (const p of g.products) {
              if (next[p.productId] === undefined) next[p.productId] = p.sku;
            }
          }
          return next;
        });
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error running integrity check.' });
    } finally {
      setRunningIntegrity(false);
    }
  }, [authHeaders, onBanner]);

  const handleCheckHistoricalBackups = async () => {
    setHistDecryptBusy(true);
    try {
      const res = await fetch('/api/owner/backups/historical-decryption-check', {
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      const data = await parseSafeJson<HistoricalDecryptionResult & { error?: string }>(res);
      if (!res.ok) {
        onBanner({ type: 'err', text: data.error || 'Historical backup decryption check failed.' });
      } else {
        setHistDecryptResult(data);
        onBanner({
          type: data.ok ? 'ok' : 'err',
          text: data.ok
            ? `Verified all ${data.passedCount}/${data.totalChecked} historical encrypted backups decrypt cleanly.`
            : `${data.failedCount} of ${data.totalChecked} historical backups failed decryption!`,
        });
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error checking historical backups.' });
    } finally {
      setHistDecryptBusy(false);
    }
  };

  const handleOwnerUpdateSku = async (product: DuplicateSkuProductItem) => {
    const newSku = String(skuDrafts[product.productId] || '').trim();
    if (!newSku || newSku === product.sku) {
      onBanner({ type: 'err', text: 'Enter a different unique SKU before saving.' });
      return;
    }
    setUpdatingSkuId(product.productId);
    try {
      const res = await fetch(`/api/owner/products/${encodeURIComponent(product.productId)}/update-sku`, {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ newSku, reason: `Owner manual duplicate SKU resolution for ${product.sku}` }),
      });
      const data = await parseSafeJson<{ ok?: boolean; error?: string; previousSku?: string; newSku?: string }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Failed to update product SKU.' });
      } else {
        onBanner({
          type: 'ok',
          text: `Updated ${product.productId} SKU from "${data.previousSku}" to "${data.newSku}" — stock, prices, image, and history preserved.`,
        });
        onRestoredOrImported();
        await handleRunIntegrityReport();
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error updating SKU.' });
    } finally {
      setUpdatingSkuId(null);
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleCreateBackup = async () => {
    setCreatingBackup(true);
    try {
      const res = await fetch('/api/owner/backups/create', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ tier: selectedTier }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        error?: string;
        manifest?: { backupId: string; totalRows: number };
      }>(res);
      if (!res.ok || !data.ok || !data.manifest) {
        onBanner({ type: 'err', text: data.error || 'Backup creation or verification failed.' });
      } else {
        onBanner({
          type: 'ok',
          text: `Encrypted ${selectedTier} backup ${data.manifest.backupId} created and verified via restore round-trip (${data.manifest.totalRows} rows).`,
        });
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error while creating backup.' });
    } finally {
      setCreatingBackup(false);
    }
  };

  const handleVerifyBackup = async (backupId: string) => {
    setVerifyingId(backupId);
    try {
      const res = await fetch('/api/owner/backups/verify', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ backupId }),
      });
      const data = await parseSafeJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onBanner({
          type: 'err',
          text: data.error || `Backup ${backupId} failed verification checks.`,
        });
      } else {
        onBanner({
          type: 'ok',
          text: `Backup ${backupId} passed SHA-256, AES-256-GCM decryption, schema, and isolated transaction restore verification.`,
        });
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to run restore test on backup.' });
    } finally {
      setVerifyingId(null);
    }
  };

  const handleDownloadBackup = async (backupId: string) => {
    setDownloadingId(backupId);
    try {
      const res = await fetch(`/api/owner/backups/${encodeURIComponent(backupId)}/download`, {
        headers: authHeaders(),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        const errData = await parseSafeJson<{ error?: string }>(res).catch(() => ({ error: '' }));
        onBanner({ type: 'err', text: errData.error || `Failed to download encrypted backup (${res.status}).` });
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${backupId}.enc.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      onBanner({
        type: 'ok',
        text: `Downloaded encrypted snapshot ${backupId}.enc.json (AES-256-GCM ciphertext). Store safely off-device.`,
      });
      await loadAll();
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error downloading backup.' });
    } finally {
      setDownloadingId(null);
    }
  };

  const handleRestoreRecycleItem = async (item: RecycleBinItem) => {
    const key = `${item.entityType}:${item.id}`;
    setRestoringKey(key);
    try {
      const res = await fetch(
        `/api/owner/recycle-bin/${encodeURIComponent(item.entityType)}/${encodeURIComponent(item.id)}/restore`,
        {
          method: 'POST',
          headers: authHeaders(),
          credentials: 'same-origin',
        }
      );
      const data = await parseSafeJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Failed to restore deleted record.' });
      } else {
        onBanner({ type: 'ok', text: `Restored ${item.entityType} record "${item.label}" to active PostgreSQL database.` });
        onRestoredOrImported();
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error while restoring record.' });
    } finally {
      setRestoringKey(null);
    }
  };

  const handleConfirmPermanentDelete = async () => {
    if (!permTarget) return;
    setPermBusy(true);
    try {
      const res = await fetch(
        `/api/owner/recycle-bin/${encodeURIComponent(permTarget.entityType)}/${encodeURIComponent(permTarget.id)}/permanent`,
        {
          method: 'DELETE',
          headers: authHeaders(),
          credentials: 'same-origin',
          body: JSON.stringify({ confirmText: permConfirmText.trim() }),
        }
      );
      const data = await parseSafeJson<{ ok?: boolean; error?: string }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Permanent delete blocked.' });
      } else {
        onBanner({ type: 'ok', text: `Permanently removed unlinked ${permTarget.entityType} record (${permTarget.id}).` });
        setPermTarget(null);
        setPermConfirmText('');
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Failed to permanently delete record.' });
    } finally {
      setPermBusy(false);
    }
  };

  const handleCompareRecovery = async () => {
    if (!recoveryBackupId) return;
    setComparingRecovery(true);
    setMissingRecords(null);
    setSelectedRecoveryKeys(new Set());
    try {
      const res = await fetch('/api/owner/backups/compare-recovery', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ backupId: recoveryBackupId }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        error?: string;
        missingRecords?: RecoveryMissingRecord[];
      }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Failed to compare backup against live PostgreSQL.' });
      } else {
        const list = Array.isArray(data.missingRecords) ? data.missingRecords : [];
        setMissingRecords(list);
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error while comparing backup.' });
    } finally {
      setComparingRecovery(false);
    }
  };

  const handleRecoverSelected = async () => {
    if (!recoveryBackupId || selectedRecoveryKeys.size === 0 || !missingRecords) return;
    setRecoveringBusy(true);
    try {
      const records = missingRecords
        .filter((r) => selectedRecoveryKeys.has(`${r.entityType}:${r.id}`))
        .map((r) => ({ entityType: r.entityType, id: r.id }));
      const res = await fetch('/api/owner/backups/recover-records', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ backupId: recoveryBackupId, records }),
      });
      const data = await parseSafeJson<{ ok?: boolean; error?: string; recoveredCount?: number }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Selective recovery failed.' });
      } else {
        onBanner({
          type: 'ok',
          text: `Recovered ${data.recoveredCount} missing record(s) from ${recoveryBackupId} without overwriting newer live records.`,
        });
        onRestoredOrImported();
        setSelectedRecoveryKeys(new Set());
        await handleCompareRecovery();
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error during selective recovery.' });
    } finally {
      setRecoveringBusy(false);
    }
  };

  const runControlledSheetImport = async (dryRun: boolean) => {
    if (dryRun) setSheetsDryRunBusy(true);
    else setSheetsImportBusy(true);
    try {
      const res = await fetch('/api/owner/sheets/import-products', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          appsScriptUrl: appsScriptUrl.trim() || undefined,
          dryRun,
          overwriteStock: overwriteStockOnImport,
        }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        error?: string;
        dryRun?: boolean;
        sheetRows?: number;
        added?: number;
        updated?: number;
        totalCatalogAfter?: number;
      }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Controlled Google Sheets import aborted.' });
      } else {
        setSheetsPreviewResult({
          dryRun: Boolean(data.dryRun),
          sheetRows: Number(data.sheetRows || 0),
          added: Number(data.added || 0),
          updated: Number(data.updated || 0),
          totalCatalogAfter: Number(data.totalCatalogAfter || 0),
        });
        if (!dryRun) {
          onBanner({
            type: 'ok',
            text: `Controlled import completed: ${data.added} added, ${data.updated} updated in PostgreSQL (zero deletions).`,
          });
          onRestoredOrImported();
          await loadAll();
        }
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error during Google Sheets import.' });
    } finally {
      setSheetsDryRunBusy(false);
      setSheetsImportBusy(false);
    }
  };

  const runControlledSheetExport = async () => {
    setSheetsExportBusy(true);
    try {
      const res = await fetch('/api/owner/sheets/export-products', {
        method: 'POST',
        headers: authHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          appsScriptUrl: appsScriptUrl.trim() || undefined,
        }),
      });
      const data = await parseSafeJson<{
        ok?: boolean;
        error?: string;
        exportedCount?: number;
        updated?: number;
      }>(res);
      if (!res.ok || !data.ok) {
        onBanner({ type: 'err', text: data.error || 'Google Sheets export failed.' });
      } else {
        onBanner({
          type: 'ok',
          text: `One-way export pushed ${data.exportedCount} PostgreSQL products to Google Sheets (${data.updated} updated).`,
        });
        await loadAll();
      }
    } catch (err) {
      onBanner({ type: 'err', text: err instanceof Error ? err.message : 'Network error during Google Sheets export.' });
    } finally {
      setSheetsExportBusy(false);
    }
  };

  const filteredRecycle = recycleItems.filter((it) => {
    if (recycleFilter !== 'ALL' && it.entityType !== recycleFilter) return false;
    if (recycleQuery.trim()) {
      const q = recycleQuery.trim().toLowerCase();
      const hay = `${it.entityType} ${it.id} ${it.label} ${it.sublabel} ${it.deletedBy} ${it.deletionReason}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="w-11 h-11 rounded-xl bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-slate-900 dark:text-white">
              Database Health, Backups &amp; Recycle Bin
            </h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              PostgreSQL single source of truth protection, soft-delete recovery, AES-256-GCM encrypted backups, and security audit log.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          disabled={loading}
          className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 hover:bg-slate-100 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-2 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Status
        </button>
      </div>

      {/* Sub-navigation tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { id: 'health', label: 'Database Health', icon: Database },
            { id: 'recycle', label: `Recycle Bin (${recycleItems.length})`, icon: Trash2 },
            { id: 'backups', label: `Encrypted Backups (${manifests.length})`, icon: HardDrive },
            { id: 'recovery', label: 'Selective Recovery', icon: RotateCcw },
            { id: 'integrity', label: 'Integrity & DR Guide', icon: BookOpen },
            { id: 'sheets-audit', label: 'Manual Sheets & Audit Log', icon: FileSpreadsheet },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = subTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setSubTab(item.id);
                if (item.id === 'integrity' && !integrityReport && !runningIntegrity) {
                  void handleRunIntegrityReport();
                }
              }}
              className={`min-h-[40px] px-4 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                active
                  ? 'bg-emerald-700 text-white'
                  : 'bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 text-slate-700 dark:text-zinc-300 hover:bg-slate-50 dark:hover:bg-zinc-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {item.label}
            </button>
          );
        })}
      </div>

      {/* 1. DATABASE HEALTH */}
      {subTab === 'health' && (
        <div className="space-y-5">
          {health?.alerts && health.alerts.length > 0 && (
            <div className="space-y-2">
              {health.alerts.map((al, i) => (
                <div
                  key={`${al.code}-${i}`}
                  className={`p-3.5 rounded-xl border flex items-start gap-2.5 text-xs font-semibold ${
                    al.level === 'critical'
                      ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                      : 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
                  }`}
                >
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <span className="font-mono text-[10px] uppercase mr-2 opacity-75">[{al.code}]</span>
                    {al.message}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Primary Database</div>
              <div className="mt-1 flex items-center gap-2">
                <span className="text-base font-extrabold text-slate-900 dark:text-white">
                  {health?.primaryDatabase || 'POSTGRESQL'}
                </span>
                {health?.dbConnected ? (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300">
                    CONNECTED · {health.dbLatencyMs}ms
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-700 dark:text-amber-300">
                    OFFLINE / TEST
                  </span>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Last Encrypted Backup</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {fmtDateTime(health?.lastBackupAt || '')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 font-mono truncate mt-0.5">
                {health?.lastBackupTier || '—'} · {health?.lastBackupId || 'No backup yet'}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Last Verified Restore Test</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {fmtDateTime(health?.lastRestoreTestAt || '')}
              </div>
              <div className="text-[11px] mt-0.5 font-semibold">
                {health?.lastRestoreTestPassed ? (
                  <span className="text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" /> Restore Round-Trip Verified
                  </span>
                ) : (
                  <span className="text-amber-700 dark:text-amber-400">Run verification test</span>
                )}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Write Failures / Blocked Deletes</div>
              <div className="mt-1 text-base font-extrabold text-slate-900 dark:text-white tabular-nums">
                {health?.failedApiWrites ?? 0} failed · {health?.unexpectedDeletionAttempts ?? 0} blocked
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Payments ledger: {paymentsCount} · GST ledger: {gstCount}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Next Scheduled Backup</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {fmtDateTime(health?.nextScheduledBackupAt || '')}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Check every {health?.backupSchedule?.intervalHours ?? 6}h · Alert &gt; {health?.backupSchedule?.overdueThresholdHours ?? 26}h
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Retention Policy</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {health?.retentionConfig
                  ? `${health.retentionConfig.DAILY}d / ${health.retentionConfig.WEEKLY}w / ${health.retentionConfig.MONTHLY}m`
                  : '30d / 12w / 12m'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                Pre-deploy: {health?.retentionConfig?.PRE_DEPLOY ?? 10} · Pre-mig: {health?.retentionConfig?.PRE_MIGRATION ?? 20}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Encryption &amp; Key Source</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {health?.encryptionAlgorithm || 'AES-256-GCM'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5 font-mono truncate">
                {health?.encryptionKeySource || 'UNKNOWN'}
                {health?.encryptionKeyFingerprint ? ` · ${health.encryptionKeyFingerprint}` : ''}
              </div>
            </div>

            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-4">
              <div className="text-[11px] font-semibold text-slate-500 dark:text-zinc-400">Offsite Backup &amp; FK Rules</div>
              <div className="mt-1 text-sm font-extrabold text-slate-900 dark:text-white">
                {health?.offsiteStatus === 'VERIFIED'
                  ? 'Offsite Verified'
                  : health?.offsiteStatus === 'FAILED'
                    ? 'Offsite Failed'
                    : health?.offsiteConfigured
                      ? 'Offsite Pending'
                      : 'Local Mirror Only'}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
                FK RESTRICT: {health?.integritySummary?.fkRestrictCount ?? 0} · CASCADE: {health?.integritySummary?.fkCascadeCount ?? 0}
              </div>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white mb-3 flex items-center gap-2">
              <Activity className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              Active PostgreSQL Entity Counts
            </h2>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-3">
              {[
                { label: 'Products', val: health?.counts.products ?? 0 },
                { label: 'Customers', val: health?.counts.customers ?? 0 },
                { label: 'Staff', val: health?.counts.staff ?? 0 },
                { label: 'Sales', val: health?.counts.sales ?? 0 },
                { label: 'Purchases', val: health?.counts.purchases ?? 0 },
                { label: 'Enquiries', val: health?.counts.enquiries ?? 0 },
                { label: 'Expenses', val: health?.counts.expenses ?? 0 },
                { label: 'Recycle Bin', val: health?.counts.recycleBin ?? 0 },
              ].map((stat) => (
                <div
                  key={stat.label}
                  className="p-3 rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950"
                >
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400">{stat.label}</div>
                  <div className="text-lg font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {stat.val}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* 2. OWNER-ONLY RECYCLE BIN */}
      {subTab === 'recycle' && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">Owner-Only Soft Delete Recycle Bin</h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Deleted records remain archived with full snapshots. Records linked to sales, purchases, or stock movements cannot be permanently deleted.
              </p>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={recycleQuery}
                onChange={(e) => setRecycleQuery(e.target.value)}
                placeholder="Search deleted items by ID, name, reason, or deleted by..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs"
              />
            </div>
            <select
              value={recycleFilter}
              onChange={(e) => setRecycleFilter(e.target.value as RecycleFilterType)}
              className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-semibold"
            >
              <option value="ALL">All Types ({recycleItems.length})</option>
              <option value="PRODUCT">Products</option>
              <option value="SALE">Sales Invoices</option>
              <option value="PURCHASE">Purchases</option>
              <option value="EXPENSE">Expenses</option>
              <option value="ORDER">Orders</option>
              <option value="ENQUIRY">Enquiries</option>
              <option value="LEAD">Visitor Leads</option>
              <option value="USER">Users</option>
            </select>
          </div>

          {filteredRecycle.length === 0 ? (
            <div className="p-8 text-center border border-dashed border-slate-200 dark:border-zinc-800 rounded-xl text-xs text-slate-500 dark:text-zinc-400">
              No soft-deleted records match the current filter.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
              {filteredRecycle.map((item) => {
                const key = `${item.entityType}:${item.id}`;
                return (
                  <div
                    key={key}
                    className="p-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-zinc-900"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200 uppercase">
                          {item.entityType}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-white truncate">{item.label}</span>
                        {item.hasLinkedHistory && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" /> Linked History Protected
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        ID: <span className="font-mono">{item.id}</span> · {item.sublabel || 'Archived record'} · Deleted{' '}
                        {fmtDateTime(item.deletedAt)} by <span className="font-semibold">{item.deletedBy}</span>
                      </div>
                      {item.deletionReason && (
                        <div className="text-[11px] text-slate-600 dark:text-zinc-300">
                          Reason: {item.deletionReason}
                        </div>
                      )}
                      {item.hasLinkedHistory && item.linkedSummary.length > 0 && (
                        <div className="text-[11px] text-amber-700 dark:text-amber-400">
                          Protected links: {item.linkedSummary.join(' · ')}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={restoringKey === key}
                        onClick={() => void handleRestoreRecycleItem(item)}
                        className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {restoringKey === key ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" />
                        )}
                        Restore
                      </button>

                      <button
                        type="button"
                        disabled={item.hasLinkedHistory}
                        title={
                          item.hasLinkedHistory
                            ? 'Permanent delete blocked because historical ledger records exist.'
                            : 'Permanently delete unlinked record'
                        }
                        onClick={() => {
                          setPermTarget(item);
                          setPermConfirmText('');
                        }}
                        className="min-h-[38px] px-3 rounded-xl border border-red-300 dark:border-red-900 text-red-700 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Permanently
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. ENCRYPTED BACKUPS & RESTORE VERIFICATION */}
      {subTab === 'backups' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Create &amp; Verify AES-256-GCM Encrypted PostgreSQL Backup
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Every backup is immediately verified for SHA-256 integrity, decryption, schema compatibility, and isolated transaction restore before success is reported.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <select
                value={selectedTier}
                onChange={(e) => setSelectedTier(e.target.value as BackupTier)}
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-bold"
              >
                <option value="MANUAL">MANUAL</option>
                <option value="DAILY">DAILY</option>
                <option value="WEEKLY">WEEKLY</option>
                <option value="MONTHLY">MONTHLY</option>
                <option value="PRE_DEPLOY">PRE_DEPLOY</option>
                <option value="PRE_MIGRATION">PRE_MIGRATION</option>
              </select>
              <button
                type="button"
                disabled={creatingBackup}
                onClick={() => void handleCreateBackup()}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {creatingBackup ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <HardDrive className="w-3.5 h-3.5" />}
                {creatingBackup ? 'Backing Up & Verifying...' : 'Create Verified Backup'}
              </button>
            </div>
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Available Encrypted Snapshots</h3>
              <button
                type="button"
                disabled={histDecryptBusy}
                onClick={() => void handleCheckHistoricalBackups()}
                className="min-h-[36px] px-3 rounded-xl border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {histDecryptBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <KeyRound className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />}
                Verify All Historical Backups
              </button>
            </div>
            {histDecryptResult && (
              <div
                className={`p-3 rounded-xl border text-xs font-semibold ${
                  histDecryptResult.ok
                    ? 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300'
                    : 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                }`}
              >
                Historical decryption check: {histDecryptResult.passedCount}/{histDecryptResult.totalChecked} passed
                {histDecryptResult.keyRingFingerprints.length > 0 && (
                  <span className="font-mono ml-2 opacity-80">
                    (keys: {histDecryptResult.keyRingFingerprints.map((k) => `${k.source}:${k.fingerprint}`).join(', ')})
                  </span>
                )}
              </div>
            )}
            {manifests.length === 0 ? (
              <div className="text-xs text-slate-500 dark:text-zinc-400">No encrypted backup manifests found yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl overflow-hidden">
                {manifests.map((m) => (
                  <div
                    key={m.backupId}
                    className="p-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-200">
                          {m.backupTier}
                        </span>
                        <span className="text-xs font-bold font-mono text-slate-900 dark:text-white">
                          {m.backupId}
                        </span>
                        {m.verifiedOk ? (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" /> Verified
                          </span>
                        ) : (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300">
                            Unverified
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                        Created {fmtDateTime(m.createdAt)} · {m.tableCount} tables · {m.totalRows} rows ·{' '}
                        {fmtBytes(m.encryptedByteSize)} · SHA-256:{' '}
                        <span className="font-mono">{m.encryptedSha256.slice(0, 14)}…</span>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={downloadingId === m.backupId}
                        onClick={() => void handleDownloadBackup(m.backupId)}
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {downloadingId === m.backupId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Download className="w-3.5 h-3.5" />
                        )}
                        Download Encrypted
                      </button>
                      <button
                        type="button"
                        disabled={verifyingId === m.backupId}
                        onClick={() => void handleVerifyBackup(m.backupId)}
                        className="min-h-[38px] px-3.5 rounded-xl border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 disabled:opacity-50 text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                      >
                        {verifyingId === m.backupId ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                        )}
                        Run Isolated Restore Test
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <History className="w-4 h-4 text-slate-500" /> Backup &amp; Verification Audit Logs
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-3 font-semibold">Backup ID</th>
                    <th className="py-2 pr-3 font-semibold">Tier</th>
                    <th className="py-2 pr-3 font-semibold">Status</th>
                    <th className="py-2 pr-3 font-semibold">Rows</th>
                    <th className="py-2 pr-3 font-semibold">Verified At</th>
                    <th className="py-2 font-semibold">Actor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {backupLogs.slice(0, 15).map((log) => (
                    <tr key={`${log.backupId}-${log.createdAt}`}>
                      <td className="py-2 pr-3 font-mono">{log.backupId}</td>
                      <td className="py-2 pr-3 font-semibold">{log.backupTier}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            log.verifiedOk
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {log.action}
                        </span>
                      </td>
                      <td className="py-2 pr-3 tabular-nums">{log.totalRows}</td>
                      <td className="py-2 pr-3">{fmtDateTime(log.restoreTestedAt || log.createdAt)}</td>
                      <td className="py-2">{log.performedBy}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* 4. OWNER-ONLY POINT-IN-TIME SELECTIVE DATA RECOVERY */}
      {subTab === 'recovery' && (
        <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              Point-in-Time Backup Comparison &amp; Selective Record Recovery
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
              Compare an encrypted snapshot in-memory against live PostgreSQL, preview missing records, and restore selected IDs without overwriting newer production data.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <select
              value={recoveryBackupId}
              onChange={(e) => {
                setRecoveryBackupId(e.target.value);
                setMissingRecords(null);
              }}
              className="flex-1 min-h-[42px] px-3 rounded-xl border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
            >
              {manifests.map((m) => (
                <option key={m.backupId} value={m.backupId}>
                  {m.backupId} ({m.backupTier} · {m.totalRows} rows · {fmtDateTime(m.createdAt)})
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={!recoveryBackupId || comparingRecovery}
              onClick={() => void handleCompareRecovery()}
              className="min-h-[42px] px-4 rounded-xl bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              {comparingRecovery ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Compare Backup vs Live DB
            </button>
          </div>

          {missingRecords !== null && (
            <div className="space-y-3">
              {missingRecords.length === 0 ? (
                <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  Zero missing records — live PostgreSQL contains every active record present in backup {recoveryBackupId}.
                </div>
              ) : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-zinc-300">
                      Found {missingRecords.length} record(s) in backup missing from active live tables:
                    </span>
                    <button
                      type="button"
                      disabled={selectedRecoveryKeys.size === 0 || recoveringBusy}
                      onClick={() => void handleRecoverSelected()}
                      className="min-h-[38px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {recoveringBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                      Restore Selected ({selectedRecoveryKeys.size})
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-zinc-800 border border-slate-200 dark:border-zinc-800 rounded-xl max-h-96 overflow-y-auto">
                    {missingRecords.map((rec) => {
                      const key = `${rec.entityType}:${rec.id}`;
                      const checked = selectedRecoveryKeys.has(key);
                      return (
                        <label
                          key={key}
                          className="p-3 flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-zinc-950 cursor-pointer"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => {
                                const next = new Set(selectedRecoveryKeys);
                                if (next.has(key)) next.delete(key);
                                else next.add(key);
                                setSelectedRecoveryKeys(next);
                              }}
                              className="rounded border-slate-300"
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                <span className="font-mono text-[10px] mr-2 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-zinc-800">
                                  {rec.entityType}
                                </span>
                                {rec.label}
                              </div>
                              <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                                {rec.id} {rec.inRecycleBin ? '· Also present in Recycle Bin' : ''}
                              </div>
                            </div>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. INTEGRITY REPORT & DISASTER RECOVERY GUIDE */}
      {subTab === 'integrity' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  Live PostgreSQL Integrity Report (Read-Only)
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                  Scans SKU uniqueness, pricing &amp; stock validity, orphan relationships, and foreign key deletion rules without modifying any data.
                </p>
              </div>
              <button
                type="button"
                disabled={runningIntegrity}
                onClick={() => void handleRunIntegrityReport()}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer shrink-0"
              >
                {runningIntegrity ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
                Run Integrity Scan
              </button>
            </div>

            {integrityReport && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                  {[
                    { label: 'Active Products', val: integrityReport.counts.activeProducts },
                    { label: 'Deleted Products', val: integrityReport.counts.deletedProducts },
                    { label: 'Users', val: integrityReport.counts.users },
                    { label: 'Sales / Items', val: `${integrityReport.counts.sales} / ${integrityReport.counts.saleItems}` },
                    { label: 'Payments', val: integrityReport.counts.payments },
                    { label: 'Offers / Leads', val: `${integrityReport.counts.specialOffers} / ${integrityReport.counts.specialOfferLeads}` },
                    { label: 'FK RESTRICT / CASCADE', val: `${integrityReport.foreignKeys.restrictCount} / ${integrityReport.foreignKeys.cascadeCount}` },
                  ].map((item) => (
                    <div
                      key={item.label}
                      className="p-3 rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950"
                    >
                      <div className="text-[10px] text-slate-500 dark:text-zinc-400">{item.label}</div>
                      <div className="text-sm font-extrabold tabular-nums text-slate-900 dark:text-white mt-0.5">
                        {item.val}
                      </div>
                    </div>
                  ))}
                </div>

                {integrityReport.issues.length === 0 ? (
                  <div className="p-4 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-xs font-semibold text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    All integrity checks passed as of {fmtDateTime(integrityReport.checkedAt)}. Zero anomalies or orphan rows detected.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {integrityReport.issues.map((issue, idx) => (
                      <div
                        key={`${issue.code}-${idx}`}
                        className={`p-3.5 rounded-xl border text-xs space-y-1 ${
                          issue.severity === 'critical'
                            ? 'border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-800 dark:text-red-300'
                            : 'border-amber-300 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-300'
                        }`}
                      >
                        <div className="font-bold">
                          <span className="font-mono text-[10px] uppercase mr-2 opacity-75">[{issue.code}]</span>
                          {issue.table} · {issue.count} affected
                        </div>
                        <div>{issue.message}</div>
                        {issue.sampleIds && issue.sampleIds.length > 0 && (
                          <div className="font-mono text-[11px] opacity-90">
                            IDs: {issue.sampleIds.join(', ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          {dupSkuGroups.length > 0 && (
            <div className="bg-white dark:bg-zinc-900 border border-amber-300 dark:border-amber-900 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Owner Duplicate SKU Review &amp; Safe Correction
                </h2>
                <p className="text-xs text-slate-600 dark:text-zinc-300 mt-0.5">
                  No SKUs are modified automatically. Update only the SKU field below — Product ID, stock, MRP, purchase/retail/mechanic prices, images, and sales history remain 100% preserved.
                </p>
              </div>
              {dupSkuGroups.map((group) => (
                <div key={group.normalizedSku} className="space-y-3">
                  <div className="text-xs font-extrabold font-mono text-slate-900 dark:text-white">
                    Duplicate SKU: {group.normalizedSku} ({group.products.length} active products)
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
                    {group.products.map((prod) => (
                      <div
                        key={prod.productId}
                        className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 space-y-2.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                              {prod.productName}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-zinc-400">
                              {prod.productId} · Current SKU: {prod.sku}
                            </div>
                          </div>
                          {prod.imageUrl && (
                            <img
                              src={prod.imageUrl}
                              alt={prod.productName}
                              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-zinc-700 shrink-0"
                            />
                          )}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
                          <div>
                            <span className="text-slate-500 dark:text-zinc-400 block">Stock</span>
                            <span className="font-bold text-slate-900 dark:text-white">{prod.currentStock}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-zinc-400 block">MRP</span>
                            <span className="font-bold text-slate-900 dark:text-white">₹{prod.mrp}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-zinc-400 block">Retail</span>
                            <span className="font-bold text-slate-900 dark:text-white">₹{prod.retailPrice}</span>
                          </div>
                          <div>
                            <span className="text-slate-500 dark:text-zinc-400 block">Purchase</span>
                            <span className="font-bold text-slate-900 dark:text-white">₹{prod.purchasePrice}</span>
                          </div>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          Linked history: {prod.saleItemsCount} sale(s) · {prod.purchaseItemsCount} purchase(s) · {prod.specialOffersCount} offer(s) · {prod.priceAuditCount} price audit log(s)
                        </div>
                        <div className="flex flex-col sm:flex-row gap-2 pt-1">
                          <input
                            type="text"
                            value={skuDrafts[prod.productId] ?? prod.sku}
                            onChange={(e) =>
                              setSkuDrafts((prev) => ({ ...prev, [prod.productId]: e.target.value }))
                            }
                            placeholder="Enter new unique SKU"
                            className="flex-1 min-h-[38px] px-3 rounded-xl border border-slate-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs font-mono"
                          />
                          <button
                            type="button"
                            disabled={
                              updatingSkuId === prod.productId ||
                              !String(skuDrafts[prod.productId] || '').trim() ||
                              String(skuDrafts[prod.productId] || '').trim() === prod.sku
                            }
                            onClick={() => void handleOwnerUpdateSku(prod)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
                          >
                            {updatingSkuId === prod.productId && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Update SKU
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {recoveryGuide && (
            <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <BookOpen className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                  {recoveryGuide.title}
                </h2>
                <ul className="mt-2 space-y-1 text-xs text-slate-600 dark:text-zinc-300 list-disc pl-5">
                  {recoveryGuide.rules.map((rule, i) => (
                    <li key={i}>{rule}</li>
                  ))}
                </ul>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                {recoveryGuide.scenarios.map((sc) => (
                  <div
                    key={sc.id}
                    className="p-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 space-y-2"
                  >
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">{sc.name}</div>
                    <ol className="text-[11px] text-slate-600 dark:text-zinc-300 space-y-1.5 list-decimal pl-4">
                      {sc.steps.map((step, i) => (
                        <li key={i}>{step}</li>
                      ))}
                    </ol>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* 6. MANUAL GOOGLE SHEETS SYNC & SECURITY AUDIT LOG */}
      {subTab === 'sheets-audit' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Controlled Manual Google Sheets Import / Export
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">
                Automatic overwriting is disabled. Preview a dry-run first, preserve live PostgreSQL stock by default, or push a one-way snapshot from PostgreSQL to Google Sheets.
              </p>
            </div>

            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={overwriteStockOnImport}
                onChange={(e) => setOverwriteStockOnImport(e.target.checked)}
                className="rounded border-slate-300"
              />
              <span>Overwrite live PostgreSQL stock with Google Sheet quantities (off by default — stock stays PG-authoritative)</span>
            </label>

            <div className="flex flex-wrap gap-2.5">
              <button
                type="button"
                disabled={sheetsDryRunBusy}
                onClick={() => void runControlledSheetImport(true)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-zinc-700 hover:bg-slate-50 dark:hover:bg-zinc-800 text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {sheetsDryRunBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                Preview Sheet Import (Dry-Run)
              </button>
              <button
                type="button"
                disabled={sheetsImportBusy}
                onClick={() => void runControlledSheetImport(false)}
                className="min-h-[40px] px-4 rounded-xl bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {sheetsImportBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                Import New / Updated Sheet Products
              </button>
              <button
                type="button"
                disabled={sheetsExportBusy}
                onClick={() => void runControlledSheetExport()}
                className="min-h-[40px] px-4 rounded-xl bg-slate-900 dark:bg-zinc-800 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                {sheetsExportBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
                Export PG Prices to Sheet (One-Way)
              </button>
            </div>

            {sheetsPreviewResult && (
              <div className="p-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 text-xs space-y-1">
                <div className="font-bold text-slate-900 dark:text-white">
                  {sheetsPreviewResult.dryRun ? 'Dry-Run Import Preview (No changes written)' : 'Import Committed to PostgreSQL'}
                </div>
                <div className="text-slate-600 dark:text-zinc-300">
                  Sheet rows: {sheetsPreviewResult.sheetRows} · New products to add: {sheetsPreviewResult.added} · Existing products updated:{' '}
                  {sheetsPreviewResult.updated} · Total catalog size: {sheetsPreviewResult.totalCatalogAfter}
                </div>
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-zinc-900 border border-slate-200 dark:border-zinc-800 rounded-2xl p-5 space-y-3">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Owner Security &amp; Data Protection Audit Log</h3>
            <div className="overflow-x-auto max-h-96 overflow-y-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-3 font-semibold">Timestamp</th>
                    <th className="py-2 pr-3 font-semibold">Event</th>
                    <th className="py-2 pr-3 font-semibold">Outcome</th>
                    <th className="py-2 pr-3 font-semibold">Actor</th>
                    <th className="py-2 font-semibold">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-zinc-800">
                  {securityLogs.map((log) => (
                    <tr key={log.logId}>
                      <td className="py-2 pr-3 whitespace-nowrap">{fmtDateTime(log.createdAt)}</td>
                      <td className="py-2 pr-3 font-mono font-semibold">{log.eventType}</td>
                      <td className="py-2 pr-3">
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            log.outcome === 'SUCCESS'
                              ? 'bg-emerald-100 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300'
                              : log.outcome === 'BLOCKED' || log.outcome === 'WARNING'
                                ? 'bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300'
                                : 'bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300'
                          }`}
                        >
                          {log.outcome}
                        </span>
                      </td>
                      <td className="py-2 pr-3">{log.actorUsername || log.actorRole || 'system'}</td>
                      <td className="py-2 font-mono text-[11px] text-slate-500 dark:text-zinc-400 max-w-xs truncate">
                        {JSON.stringify(log.details || {})}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Permanent Delete Explicit Confirmation Modal */}
      {permTarget && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white dark:bg-zinc-900 border border-red-300 dark:border-red-900 rounded-2xl p-5 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2 text-red-700 dark:text-red-400 font-extrabold text-sm">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                Confirm Permanent Deletion
              </div>
              <button
                type="button"
                onClick={() => !permBusy && setPermTarget(null)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="text-xs text-slate-600 dark:text-zinc-300 space-y-2">
              <p>
                You are about to permanently remove <span className="font-bold">{permTarget.label}</span> ({permTarget.entityType} ·{' '}
                <span className="font-mono">{permTarget.id}</span>). This action cannot be undone.
              </p>
              <p>
                Type <span className="font-mono font-bold text-red-700 dark:text-red-400">PERMANENTLY DELETE</span> below to proceed:
              </p>
            </div>
            <input
              type="text"
              value={permConfirmText}
              onChange={(e) => setPermConfirmText(e.target.value)}
              placeholder="PERMANENTLY DELETE"
              className="w-full min-h-[42px] px-3 rounded-xl border border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 text-xs font-mono"
            />
            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                disabled={permBusy}
                onClick={() => setPermTarget(null)}
                className="min-h-[40px] px-4 rounded-xl border border-slate-200 dark:border-zinc-700 text-xs font-bold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={permBusy || permConfirmText.trim() !== 'PERMANENTLY DELETE'}
                onClick={() => void handleConfirmPermanentDelete()}
                className="min-h-[40px] px-4 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-40 text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                {permBusy && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                Delete Permanently
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
