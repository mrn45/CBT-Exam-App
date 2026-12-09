export const BACKUP_FORMAT = 'cbt-smart-app-backup' as const;
export const BACKUP_VERSION = 1 as const;
export const FIRESTORE_BATCH_LIMIT = 400;

export type BackupCollectionName =
  | 'settings'
  | 'users'
  | 'kelas'
  | 'mapel'
  | 'guru'
  | 'siswa'
  | 'capaian_pembelajaran'
  | 'ujian'
  | 'soal'
  | 'nilai'
  | 'progres'
  | 'log_aktivitas';

export interface BackupCollectionDef {
  id: BackupCollectionName;
  label: string;
  description: string;
  group: 'sistem' | 'master' | 'ujian';
}

export const BACKUP_COLLECTIONS: readonly BackupCollectionDef[] = [
  { id: 'settings', label: 'Pengaturan Sistem', description: 'Profil sekolah, token, kartu ujian', group: 'sistem' },
  { id: 'users', label: 'Akun Admin / User', description: 'Kredensial administrator sistem', group: 'sistem' },
  { id: 'kelas', label: 'Data Kelas', description: 'Daftar rombel dan tingkatan kelas', group: 'master' },
  { id: 'mapel', label: 'Mata Pelajaran', description: 'Daftar mata pelajaran sekolah', group: 'master' },
  { id: 'guru', label: 'Data Guru / Pengawas', description: 'Akun guru dan jadwal mengajar', group: 'master' },
  { id: 'siswa', label: 'Data Siswa', description: 'Daftar peserta didik dan kredensial', group: 'master' },
  { id: 'capaian_pembelajaran', label: 'Tujuan Pembelajaran (TP)', description: 'Daftar TP per mapel dan kelas', group: 'master' },
  { id: 'ujian', label: 'Bank Ujian', description: 'Jadwal ujian, kunci jawaban, materi soal', group: 'ujian' },
  { id: 'soal', label: 'Bank Soal', description: 'Butir soal pilihan ganda & essay', group: 'ujian' },
  { id: 'nilai', label: 'Rekap Nilai', description: 'Nilai ujian, essay, harian, tugas & katrol', group: 'ujian' },
  { id: 'progres', label: 'Live Monitor / Progres', description: 'Status pengerjaan dan jawaban aktif siswa', group: 'ujian' },
  { id: 'log_aktivitas', label: 'Log Aktivitas', description: 'Riwayat aktivitas login dan sistem', group: 'sistem' },
] as const;

export const ALLOWED_COLLECTION_SET: ReadonlySet<string> = new Set(
  BACKUP_COLLECTIONS.map((c) => c.id)
);

export interface BackupDocumentRecord {
  id: string;
  data: Record<string, any>;
}

export interface BackupSummary {
  totalCollections: number;
  totalDocuments: number;
  counts: Record<BackupCollectionName, number>;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  exportedBy: string;
  appName: string;
  schoolName: string;
  summary: BackupSummary;
  collections: Record<BackupCollectionName, BackupDocumentRecord[]>;
}

export type RestoreMode = 'replace' | 'merge';

export interface BackupValidationResult {
  valid: boolean;
  error?: string;
  payload?: BackupPayload;
  warnings: string[];
}

export interface RestoreCollectionPlan {
  collection: BackupCollectionName;
  toWrite: BackupDocumentRecord[];
  toDeleteIds: string[];
  protectedAdminIds: string[];
}

const BLOCKED_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * Recursively sanitizes values for JSON serialization and safe Firestore writing:
 * - Drops `undefined` object properties (Firestore rejects undefined).
 * - Blocks prototype-pollution keys (`__proto__`, `constructor`, `prototype`).
 * - Normalizes Firestore Timestamp-like objects (`toDate()` or `{seconds, nanoseconds}`)
 *   into ISO strings or plain primitives cleanly.
 * - Replaces non-finite numbers (`NaN`, `Infinity`) with `0`.
 */
export function sanitizeDocumentValue(value: any, depth = 0): any {
  if (depth > 25) return null;
  if (value === null || value === undefined) return null;

  const t = typeof value;
  if (t === 'string' || t === 'boolean') return value;
  if (t === 'number') return Number.isFinite(value) ? value : 0;

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  // Firestore Timestamp-like instance with toDate()
  if (t === 'object' && typeof value.toDate === 'function') {
    try {
      const d = value.toDate();
      if (d instanceof Date && !Number.isNaN(d.getTime())) {
        return d.toISOString();
      }
    } catch {
      return null;
    }
  }

  if (Array.isArray(value)) {
    return value
      .filter((item) => item !== undefined)
      .map((item) => sanitizeDocumentValue(item, depth + 1));
  }

  if (t === 'object') {
    const out: Record<string, any> = {};
    for (const key of Object.keys(value)) {
      if (BLOCKED_KEYS.has(key)) continue;
      const v = value[key];
      if (v === undefined) continue;
      out[key] = sanitizeDocumentValue(v, depth + 1);
    }
    return out;
  }

  return String(value);
}

export function sanitizeDocumentData(raw: Record<string, any>): Record<string, any> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const cleaned = sanitizeDocumentValue(raw, 0);
  return cleaned && typeof cleaned === 'object' && !Array.isArray(cleaned) ? cleaned : {};
}

export function buildEmptyCollectionMap(): Record<BackupCollectionName, BackupDocumentRecord[]> {
  const map = {} as Record<BackupCollectionName, BackupDocumentRecord[]>;
  for (const col of BACKUP_COLLECTIONS) {
    map[col.id] = [];
  }
  return map;
}

export function buildEmptyCounts(): Record<BackupCollectionName, number> {
  const counts = {} as Record<BackupCollectionName, number>;
  for (const col of BACKUP_COLLECTIONS) {
    counts[col.id] = 0;
  }
  return counts;
}

export function buildBackupPayload(params: {
  collections: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>>;
  exportedBy?: string;
  appName?: string;
  schoolName?: string;
  exportedAt?: string;
}): BackupPayload {
  const collections = buildEmptyCollectionMap();
  const counts = buildEmptyCounts();
  let totalDocuments = 0;

  for (const col of BACKUP_COLLECTIONS) {
    const rawDocs = params.collections[col.id] || [];
    const cleanedDocs: BackupDocumentRecord[] = [];
    for (const item of rawDocs) {
      const docId = String(item?.id ?? '').trim();
      if (!docId || docId.includes('/')) continue;
      const cleanData = sanitizeDocumentData(item?.data ?? {});
      cleanedDocs.push({ id: docId, data: cleanData });
    }
    collections[col.id] = cleanedDocs;
    counts[col.id] = cleanedDocs.length;
    totalDocuments += cleanedDocs.length;
  }

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: params.exportedAt || new Date().toISOString(),
    exportedBy: String(params.exportedBy || 'Administrator').trim() || 'Administrator',
    appName: String(params.appName || 'CBT SMART APP').trim() || 'CBT SMART APP',
    schoolName: String(params.schoolName || '').trim(),
    summary: {
      totalCollections: BACKUP_COLLECTIONS.length,
      totalDocuments,
      counts,
    },
    collections,
  };
}

export function parseAndValidateBackupJson(jsonText: string): BackupValidationResult {
  if (typeof jsonText !== 'string' || !jsonText.trim()) {
    return { valid: false, error: 'File backup kosong.', warnings: [] };
  }

  let parsed: any;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return {
      valid: false,
      error: 'Format file bukan JSON yang valid. Pastikan Anda memilih file hasil backup (.json).',
      warnings: [],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { valid: false, error: 'Struktur file backup tidak valid.', warnings: [] };
  }

  if (parsed.format !== BACKUP_FORMAT) {
    return {
      valid: false,
      error: 'File JSON ini bukan file backup resmi CBT SMART APP.',
      warnings: [],
    };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return {
      valid: false,
      error: `Versi format backup (${String(parsed.version ?? 'tidak dikenal')}) tidak didukung.`,
      warnings: [],
    };
  }

  if (!parsed.collections || typeof parsed.collections !== 'object' || Array.isArray(parsed.collections)) {
    return {
      valid: false,
      error: 'Data koleksi tidak ditemukan di dalam file backup.',
      warnings: [],
    };
  }

  const warnings: string[] = [];
  const rawCollections = parsed.collections as Record<string, any>;

  for (const key of Object.keys(rawCollections)) {
    if (!ALLOWED_COLLECTION_SET.has(key)) {
      warnings.push(`Koleksi tidak dikenal "${key}" dilewati.`);
    }
  }

  const normalizedCollections: Partial<Record<BackupCollectionName, BackupDocumentRecord[]>> = {};

  for (const col of BACKUP_COLLECTIONS) {
    const entries = rawCollections[col.id];
    if (entries === undefined) {
      normalizedCollections[col.id] = [];
      continue;
    }

    if (!Array.isArray(entries)) {
      return {
        valid: false,
        error: `Struktur koleksi "${col.label}" rusak (harus berupa daftar dokumen).`,
        warnings,
      };
    }

    const seenIds = new Set<string>();
    const validEntries: BackupDocumentRecord[] = [];
    for (let i = 0; i < entries.length; i++) {
      const entry = entries[i];
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
        return {
          valid: false,
          error: `Dokumen ke-${i + 1} pada koleksi "${col.label}" tidak valid.`,
          warnings,
        };
      }
      const docId = typeof entry.id === 'string' ? entry.id.trim() : '';
      if (!docId || docId.includes('/')) {
        return {
          valid: false,
          error: `ID dokumen tidak valid pada koleksi "${col.label}" baris ke-${i + 1}.`,
          warnings,
        };
      }
      if (!entry.data || typeof entry.data !== 'object' || Array.isArray(entry.data)) {
        return {
          valid: false,
          error: `Isi data dokumen "${docId}" pada koleksi "${col.label}" tidak valid.`,
          warnings,
        };
      }
      if (seenIds.has(docId)) {
        warnings.push(`Duplikat ID "${docId}" pada koleksi "${col.label}" digabungkan ke versi terakhir.`);
      }
      seenIds.add(docId);
      validEntries.push({
        id: docId,
        data: sanitizeDocumentData(entry.data),
      });
    }

    // Deduplicate keeping last occurrence
    const dedupMap = new Map<string, BackupDocumentRecord>();
    for (const rec of validEntries) {
      dedupMap.set(rec.id, rec);
    }
    normalizedCollections[col.id] = Array.from(dedupMap.values());
  }

  const payload = buildBackupPayload({
    collections: normalizedCollections,
    exportedAt: typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
    exportedBy: typeof parsed.exportedBy === 'string' ? parsed.exportedBy : 'Administrator',
    appName: typeof parsed.appName === 'string' ? parsed.appName : 'CBT SMART APP',
    schoolName: typeof parsed.schoolName === 'string' ? parsed.schoolName : '',
  });

  if (payload.summary.totalDocuments === 0) {
    warnings.push('File backup ini tidak berisi dokumen apa pun (0 data).');
  }

  return {
    valid: true,
    payload,
    warnings,
  };
}

export function chunkArray<T>(items: readonly T[], chunkSize: number = FIRESTORE_BATCH_LIMIT): T[][] {
  const safeSize = Math.max(1, Math.floor(chunkSize));
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += safeSize) {
    chunks.push(items.slice(i, i + safeSize));
  }
  return chunks;
}

/**
 * Computes exact documents to write and stale IDs to delete for a collection.
 * Safety guarantee: In `replace` mode on `users`, if the backup contains zero Admin users,
 * existing Admin accounts in Firestore are NEVER deleted so the administrator cannot be locked out.
 */
export function computeRestorePlan(params: {
  collection: BackupCollectionName;
  backupDocs: BackupDocumentRecord[];
  existingDocs: Array<{ id: string; data?: Record<string, any> }>;
  mode: RestoreMode;
}): RestoreCollectionPlan {
  const { collection, backupDocs, existingDocs, mode } = params;
  const backupIdSet = new Set(backupDocs.map((d) => d.id));
  const protectedAdminIds: string[] = [];

  if (mode === 'merge') {
    return {
      collection,
      toWrite: backupDocs,
      toDeleteIds: [],
      protectedAdminIds,
    };
  }

  const backupHasAdmin =
    collection === 'users' &&
    backupDocs.some((d) => String(d.data?.role ?? '').trim().toLowerCase() === 'admin');

  const toDeleteIds: string[] = [];
  for (const existing of existingDocs) {
    if (backupIdSet.has(existing.id)) continue;

    if (
      collection === 'users' &&
      !backupHasAdmin &&
      String(existing.data?.role ?? '').trim().toLowerCase() === 'admin'
    ) {
      protectedAdminIds.push(existing.id);
      continue;
    }

    toDeleteIds.push(existing.id);
  }

  return {
    collection,
    toWrite: backupDocs,
    toDeleteIds,
    protectedAdminIds,
  };
}

export function formatBackupFilename(schoolName?: string, date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}_${pad(date.getHours())}${pad(date.getMinutes())}`;
  const slug = String(schoolName || 'cbt-smart-app')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40) || 'cbt-smart-app';
  return `backup-${slug}-${stamp}.json`;
}
