import {
  collection,
  doc,
  getCountFromServer,
  getDocs,
  writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import {
  ALLOWED_COLLECTION_SET,
  BACKUP_COLLECTIONS,
  BackupCollectionName,
  BackupDocumentRecord,
  BackupPayload,
  FIRESTORE_BATCH_LIMIT,
  RestoreMode,
  buildBackupPayload,
  buildEmptyCounts,
  chunkArray,
  computeRestorePlan,
  formatBackupFilename,
  sanitizeDocumentData,
} from './backupRestore';

export interface BackupProgressState {
  phase: 'reading' | 'writing' | 'cleaning' | 'done';
  currentStep: number;
  totalSteps: number;
  collectionLabel: string;
  detail: string;
}

export interface BackupExportResult {
  payload: BackupPayload;
  jsonString: string;
  filename: string;
  byteSize: number;
}

export interface RestoreExecutionResult {
  restoredCollections: number;
  writtenDocuments: number;
  deletedDocuments: number;
  protectedAdminCount: number;
}

export interface DatabaseCountSummary {
  counts: Record<BackupCollectionName, number>;
  totalDocuments: number;
  fetchedAt: number;
}

const LAST_BACKUP_STORAGE_KEY = 'cbt_last_backup_meta_v1';

export interface LastBackupMeta {
  exportedAt: string;
  totalDocuments: number;
  filename: string;
  exportedBy: string;
}

export function getLastBackupMeta(): LastBackupMeta | null {
  try {
    const raw = localStorage.getItem(LAST_BACKUP_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.exportedAt === 'string') {
      return parsed as LastBackupMeta;
    }
    return null;
  } catch {
    return null;
  }
}

export function saveLastBackupMeta(meta: LastBackupMeta): void {
  try {
    localStorage.setItem(LAST_BACKUP_STORAGE_KEY, JSON.stringify(meta));
  } catch {
    // Ignore storage errors (e.g. private browsing quota)
  }
}

function formatFirestoreError(error: any): string {
  const msg = String(error?.message || 'Terjadi kesalahan pada database Firestore.');
  if (error?.code === 'resource-exhausted' || /quota/i.test(msg)) {
    return 'Kuota harian Firestore telah habis. Silakan coba kembali besok atau periksa kuota database.';
  }
  if (error?.code === 'permission-denied') {
    return 'Akses ke database ditolak. Periksa aturan keamanan Firestore.';
  }
  return msg;
}

/**
 * Fetches document counts for all 12 collections using quota-efficient aggregation
 * (`getCountFromServer`), falling back to `getDocs` only if aggregation is unavailable.
 */
export async function fetchDatabaseCounts(): Promise<DatabaseCountSummary> {
  const counts = buildEmptyCounts();
  let totalDocuments = 0;

  try {
    const results = await Promise.all(
      BACKUP_COLLECTIONS.map(async (col) => {
        try {
          const agg = await getCountFromServer(collection(db, col.id));
          return { id: col.id, count: Number(agg.data().count) || 0 };
        } catch {
          const snap = await getDocs(collection(db, col.id));
          return { id: col.id, count: snap.size };
        }
      })
    );

    for (const r of results) {
      counts[r.id] = r.count;
      totalDocuments += r.count;
    }

    return {
      counts,
      totalDocuments,
      fetchedAt: Date.now(),
    };
  } catch (error: any) {
    throw new Error(formatFirestoreError(error));
  }
}

/**
 * Reads ALL 12 Firestore collections and assembles a complete, versioned JSON backup.
 */
export async function exportFullDatabaseBackup(params: {
  exportedBy?: string;
  appName?: string;
  schoolName?: string;
  onProgress?: (progress: BackupProgressState) => void;
}): Promise<BackupExportResult> {
  const collected: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>> = {};
  const totalSteps = BACKUP_COLLECTIONS.length;

  try {
    for (let i = 0; i < BACKUP_COLLECTIONS.length; i++) {
      const col = BACKUP_COLLECTIONS[i];
      params.onProgress?.({
        phase: 'reading',
        currentStep: i + 1,
        totalSteps,
        collectionLabel: col.label,
        detail: `Membaca koleksi ${i + 1}/${totalSteps}: ${col.label}...`,
      });

      const snap = await getDocs(collection(db, col.id));
      collected[col.id] = snap.docs.map((d) => ({
        id: d.id,
        data: sanitizeDocumentData(d.data() as Record<string, any>),
      }));
    }

    const payload = buildBackupPayload({
      collections: collected,
      exportedBy: params.exportedBy,
      appName: params.appName,
      schoolName: params.schoolName,
    });

    const jsonString = JSON.stringify(payload, null, 2);
    const filename = formatBackupFilename(params.schoolName || params.appName);
    const byteSize = new Blob([jsonString]).size;

    params.onProgress?.({
      phase: 'done',
      currentStep: totalSteps,
      totalSteps,
      collectionLabel: 'Selesai',
      detail: `Backup selesai (${payload.summary.totalDocuments} dokumen).`,
    });

    saveLastBackupMeta({
      exportedAt: payload.exportedAt,
      totalDocuments: payload.summary.totalDocuments,
      filename,
      exportedBy: payload.exportedBy,
    });

    return {
      payload,
      jsonString,
      filename,
      byteSize,
    };
  } catch (error: any) {
    throw new Error(formatFirestoreError(error));
  }
}

export function triggerJsonFileDownload(jsonString: string, filename: string): void {
  const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

/**
 * Restores selected collections from a validated BackupPayload into Firestore using
 * chunked writeBatch commits (<= 400 ops/batch).
 * Writes backup documents first before removing stale docs (replace mode) and preserves
 * Admin accounts if the backup contains none.
 */
export async function restoreDatabaseFromBackup(params: {
  payload: BackupPayload;
  selectedCollections: BackupCollectionName[];
  mode: RestoreMode;
  onProgress?: (progress: BackupProgressState) => void;
}): Promise<RestoreExecutionResult> {
  const validSelected = params.selectedCollections.filter((c) => ALLOWED_COLLECTION_SET.has(c));
  if (validSelected.length === 0) {
    throw new Error('Pilih minimal satu koleksi data untuk dipulihkan.');
  }

  let writtenDocuments = 0;
  let deletedDocuments = 0;
  let protectedAdminCount = 0;
  const totalSteps = validSelected.length;

  try {
    for (let i = 0; i < validSelected.length; i++) {
      const colName = validSelected[i];
      const colDef = BACKUP_COLLECTIONS.find((c) => c.id === colName);
      const label = colDef?.label || colName;
      const backupDocs = params.payload.collections[colName] || [];

      let existingDocs: Array<{ id: string; data?: Record<string, any> }> = [];
      if (params.mode === 'replace') {
        params.onProgress?.({
          phase: 'reading',
          currentStep: i + 1,
          totalSteps,
          collectionLabel: label,
          detail: `Memeriksa data lama pada ${label} (${i + 1}/${totalSteps})...`,
        });
        const existingSnap = await getDocs(collection(db, colName));
        existingDocs = existingSnap.docs.map((d) => ({
          id: d.id,
          data: d.data() as Record<string, any>,
        }));
      }

      const plan = computeRestorePlan({
        collection: colName,
        backupDocs,
        existingDocs,
        mode: params.mode,
      });
      protectedAdminCount += plan.protectedAdminIds.length;

      // 1. Write/overwrite all backup documents in safe 400-op batches
      const writeChunks = chunkArray(plan.toWrite, FIRESTORE_BATCH_LIMIT);
      for (let cIdx = 0; cIdx < writeChunks.length; cIdx++) {
        const chunk = writeChunks[cIdx];
        params.onProgress?.({
          phase: 'writing',
          currentStep: i + 1,
          totalSteps,
          collectionLabel: label,
          detail: `Memulihkan ${label} (${cIdx + 1}/${writeChunks.length} batch, ${chunk.length} data)...`,
        });

        const batch = writeBatch(db);
        for (const rec of chunk) {
          batch.set(doc(db, colName, rec.id), sanitizeDocumentData(rec.data));
        }
        await batch.commit();
        writtenDocuments += chunk.length;
      }

      // 2. In replace mode, delete stale documents that were not in the backup
      if (plan.toDeleteIds.length > 0) {
        const deleteChunks = chunkArray(plan.toDeleteIds, FIRESTORE_BATCH_LIMIT);
        for (let dIdx = 0; dIdx < deleteChunks.length; dIdx++) {
          const chunk = deleteChunks[dIdx];
          params.onProgress?.({
            phase: 'cleaning',
            currentStep: i + 1,
            totalSteps,
            collectionLabel: label,
            detail: `Membersihkan data lama ${label} (${dIdx + 1}/${deleteChunks.length} batch)...`,
          });

          const batch = writeBatch(db);
          for (const staleId of chunk) {
            batch.delete(doc(db, colName, staleId));
          }
          await batch.commit();
          deletedDocuments += chunk.length;
        }
      }
    }

    params.onProgress?.({
      phase: 'done',
      currentStep: totalSteps,
      totalSteps,
      collectionLabel: 'Selesai',
      detail: `Restore selesai (${writtenDocuments} dokumen dipulihkan).`,
    });

    return {
      restoredCollections: validSelected.length,
      writtenDocuments,
      deletedDocuments,
      protectedAdminCount,
    };
  } catch (error: any) {
    throw new Error(formatFirestoreError(error));
  }
}
