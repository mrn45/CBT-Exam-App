import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  Database,
  Download,
  Upload,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ShieldAlert,
  FileJson,
  X,
  Clock,
  Layers,
  CheckSquare,
  Square,
  ArrowRight,
  DatabaseBackup,
} from 'lucide-react';
import { useApp } from '../lib/context';
import { api } from '../lib/api';
import { toast } from './ui/Toast';
import {
  BACKUP_COLLECTIONS,
  BackupCollectionName,
  BackupPayload,
  RestoreMode,
  parseAndValidateBackupJson,
} from '../lib/backupRestore';
import {
  BackupProgressState,
  DatabaseCountSummary,
  LastBackupMeta,
  LegacyMigrationResult,
  RestoreExecutionResult,
  exportFullDatabaseBackup,
  fetchDatabaseCounts,
  getDatabaseMigrationMetadata,
  getLastBackupMeta,
  migrateFromLegacyDatabase,
  restoreDatabaseFromBackup,
  triggerJsonFileDownload,
} from '../lib/backupService';

function formatDateTimeId(isoOrMs: string | number): string {
  try {
    const d = new Date(isoOrMs);
    if (Number.isNaN(d.getTime())) return '-';
    return d.toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '-';
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function BackupRestorePanel() {
  const { user, settings, refreshSettings } = useApp();

  // Live DB counts
  const [summary, setSummary] = useState<DatabaseCountSummary | null>(null);
  const [loadingCounts, setLoadingCounts] = useState(true);
  const [countError, setCountError] = useState<string | null>(null);
  const [lastBackup, setLastBackup] = useState<LastBackupMeta | null>(() => getLastBackupMeta());

  // Backup execution state
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [backupProgress, setBackupProgress] = useState<BackupProgressState | null>(null);

  // Restore file & preview state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [selectedFileName, setSelectedFileName] = useState('');
  const [selectedFileSize, setSelectedFileSize] = useState(0);
  const [parsedBackup, setParsedBackup] = useState<BackupPayload | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [restoreMode, setRestoreMode] = useState<RestoreMode>('replace');
  const [selectedCollections, setSelectedCollections] = useState<BackupCollectionName[]>(
    BACKUP_COLLECTIONS.map((c) => c.id)
  );

  // Confirmation & Restore execution state
  const [showConfirmModal, setShowConfirmModal] = useState(false);
  const [confirmKeyword, setConfirmKeyword] = useState('');
  const [isRestoring, setIsRestoring] = useState(false);
  const [restoreProgress, setRestoreProgress] = useState<BackupProgressState | null>(null);
  const [lastRestoreResult, setLastRestoreResult] = useState<RestoreExecutionResult | null>(null);

  // Legacy DB -> New DB direct migration state
  const migrationMeta = useMemo(() => getDatabaseMigrationMetadata(), []);
  const [isMigrating, setIsMigrating] = useState(false);
  const [migrationProgress, setMigrationProgress] = useState<BackupProgressState | null>(null);
  const [migrationResult, setMigrationResult] = useState<LegacyMigrationResult | null>(null);
  const [migrationError, setMigrationError] = useState<string | null>(null);
  const [downloadCopyBeforeMigrate, setDownloadCopyBeforeMigrate] = useState(true);
  const [migrationMode, setMigrationMode] = useState<RestoreMode>('replace');
  const [showMigrateConfirmModal, setShowMigrateConfirmModal] = useState(false);

  const loadCounts = async () => {
    setLoadingCounts(true);
    setCountError(null);
    try {
      const res = await fetchDatabaseCounts();
      setSummary(res);
    } catch (err: any) {
      setCountError(err?.message || 'Gagal memuat jumlah data database.');
    } finally {
      setLoadingCounts(false);
    }
  };

  useEffect(() => {
    loadCounts();
  }, []);

  const handleBackupAll = async () => {
    if (isBackingUp || isRestoring) return;
    setIsBackingUp(true);
    setBackupProgress({
      phase: 'reading',
      currentStep: 0,
      totalSteps: BACKUP_COLLECTIONS.length,
      collectionLabel: 'Memulai...',
      detail: 'Menyiapkan proses backup seluruh database...',
    });

    try {
      const result = await exportFullDatabaseBackup({
        exportedBy: user?.nama || user?.username || 'Administrator',
        appName: settings?.appName || 'CBT SMART APP',
        schoolName: settings?.namaSekolah || '',
        onProgress: (p) => setBackupProgress(p),
      });

      triggerJsonFileDownload(result.jsonString, result.filename);
      setLastBackup(getLastBackupMeta());
      toast(
        `Backup berhasil! ${result.payload.summary.totalDocuments} dokumen diunduh (${formatBytes(result.byteSize)}).`,
        'success'
      );

      // Update live counts from the freshly exported snapshot without extra Firestore reads
      setSummary({
        counts: result.payload.summary.counts,
        totalDocuments: result.payload.summary.totalDocuments,
        fetchedAt: Date.now(),
      });
    } catch (err: any) {
      toast('Gagal melakukan backup: ' + (err?.message || 'Error tidak diketahui'), 'error');
    } finally {
      setIsBackingUp(false);
    }
  };

  const handleClearFile = () => {
    setSelectedFileName('');
    setSelectedFileSize(0);
    setParsedBackup(null);
    setParseError(null);
    setParseWarnings([]);
    setLastRestoreResult(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSelectedFileName(file.name);
    setSelectedFileSize(file.size);
    setParseError(null);
    setParseWarnings([]);
    setParsedBackup(null);
    setLastRestoreResult(null);

    try {
      const text = await file.text();
      const validation = parseAndValidateBackupJson(text);
      if (!validation.valid || !validation.payload) {
        setParseError(validation.error || 'File backup tidak valid.');
        toast(validation.error || 'File backup tidak valid.', 'error');
        return;
      }

      setParsedBackup(validation.payload);
      setParseWarnings(validation.warnings);
      setSelectedCollections(BACKUP_COLLECTIONS.map((c) => c.id));
      toast(
        `File backup tervalidasi: ${validation.payload.summary.totalDocuments} dokumen siap dipulihkan.`,
        'info'
      );
    } catch (err: any) {
      const msg = 'Gagal membaca file: ' + (err?.message || 'File rusak.');
      setParseError(msg);
      toast(msg, 'error');
    }
  };

  const toggleCollection = (id: BackupCollectionName) => {
    setSelectedCollections((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const allSelected = selectedCollections.length === BACKUP_COLLECTIONS.length;
  const toggleAllCollections = () => {
    if (allSelected) {
      setSelectedCollections([]);
    } else {
      setSelectedCollections(BACKUP_COLLECTIONS.map((c) => c.id));
    }
  };

  const selectedDocumentCount = useMemo(() => {
    if (!parsedBackup) return 0;
    return selectedCollections.reduce(
      (acc, colId) => acc + (parsedBackup.summary.counts[colId] || 0),
      0
    );
  }, [parsedBackup, selectedCollections]);

  const handleOpenConfirm = () => {
    if (!parsedBackup) return;
    if (selectedCollections.length === 0) {
      toast('Pilih minimal satu koleksi data yang akan dipulihkan.', 'warning');
      return;
    }
    setConfirmKeyword('');
    setShowConfirmModal(true);
  };

  const handleExecuteRestore = async () => {
    if (!parsedBackup || isRestoring) return;
    if (confirmKeyword.trim().toUpperCase() !== 'RESTORE') {
      toast('Ketik kata RESTORE untuk mengonfirmasi pemulihan data.', 'warning');
      return;
    }

    setShowConfirmModal(false);
    setIsRestoring(true);
    setLastRestoreResult(null);
    setRestoreProgress({
      phase: 'writing',
      currentStep: 0,
      totalSteps: selectedCollections.length,
      collectionLabel: 'Memulai...',
      detail: 'Menyiapkan pemulihan database...',
    });

    try {
      const result = await restoreDatabaseFromBackup({
        payload: parsedBackup,
        selectedCollections,
        mode: restoreMode,
        onProgress: (p) => setRestoreProgress(p),
      });

      setLastRestoreResult(result);
      api.invalidateCache();

      await refreshSettings();
      await loadCounts();

      api.call('add_activity_log', {
        id_user: user?.id || user?.username || 'admin',
        nama_user: user?.nama || user?.username || 'Administrator',
        role: user?.role || 'Admin',
        aktivitas: `Merestore ${result.writtenDocuments} dokumen (${result.restoredCollections} koleksi, mode ${restoreMode === 'replace' ? 'Pulihkan Penuh' : 'Gabung & Timpa'}) dari ${selectedFileName}`,
      });

      toast(
        `Restore selesai! ${result.writtenDocuments} dokumen berhasil dipulihkan.`,
        'success'
      );
    } catch (err: any) {
      toast('Gagal merestore data: ' + (err?.message || 'Error database'), 'error');
    } finally {
      setIsRestoring(false);
    }
  };

  const handleExecuteLegacyMigration = async () => {
    if (isMigrating || isBackingUp || isRestoring) return;
    setShowMigrateConfirmModal(false);
    setIsMigrating(true);
    setMigrationError(null);
    setMigrationResult(null);
    setMigrationProgress({
      phase: 'reading',
      currentStep: 0,
      totalSteps: BACKUP_COLLECTIONS.length,
      collectionLabel: 'Menghubungkan...',
      detail: 'Menghubungkan ke database lama untuk membaca seluruh koleksi...',
    });

    try {
      const result = await migrateFromLegacyDatabase({
        exportedBy: user?.nama || user?.username || 'Administrator',
        appName: settings?.appName || 'CBT SMART APP',
        schoolName: settings?.namaSekolah || '',
        mode: migrationMode,
        downloadJsonCopy: downloadCopyBeforeMigrate,
        onProgress: (p) => setMigrationProgress(p),
      });

      setMigrationResult(result);
      api.invalidateCache();
      await refreshSettings();
      await loadCounts();
      setLastBackup(getLastBackupMeta());

      api.call('add_activity_log', {
        id_user: user?.id || user?.username || 'admin',
        nama_user: user?.nama || user?.username || 'Administrator',
        role: user?.role || 'Admin',
        aktivitas: `Migrasi database lama -> baru selesai (${result.writtenDocuments} dokumen dari ${result.restoredCollections} koleksi)`,
      }).catch(() => {});

      toast(
        `Migrasi selesai sempurna! ${result.writtenDocuments.toLocaleString('id-ID')} dokumen dipindahkan ke database baru.`,
        'success'
      );
    } catch (err: any) {
      const msg = err?.message || 'Gagal memindahkan data dari database lama.';
      setMigrationError(msg);
      toast('Migrasi gagal: ' + msg, 'error');
    } finally {
      setIsMigrating(false);
    }
  };

  const busy = isBackingUp || isRestoring || isMigrating;

  return (
    <div className="w-full space-y-5 sm:space-y-6" data-testid="backup-restore-panel">
      {/* SECTION 0: DIRECT LEGACY -> NEW DATABASE MIGRATION */}
      <div className="bg-white border-2 border-violet-200 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-72 h-72 bg-violet-500/10 blur-[90px] pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 mb-5 relative z-10">
          <div className="flex items-start gap-3.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-violet-600 text-white rounded-xl flex items-center justify-center shrink-0 shadow-[0_4px_14px_rgba(124,58,237,0.3)]">
              <DatabaseBackup className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                  Migrasi Data dari Database Lama
                </h3>
                <span className="text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-md bg-violet-100 text-violet-700 border border-violet-200">
                  1-Klik Pindah Lengkap
                </span>
              </div>
              <p className="text-xs sm:text-sm text-slate-500 mt-1 leading-relaxed">
                Menyalin seluruh 12 koleksi data (pengaturan, akun, guru, siswa, kelas, mapel, TP, ujian, soal, nilai, progres &amp; log) dari project database lama langsung ke database project baru ini dengan ID dokumen yang identik.
              </p>
            </div>
          </div>
        </div>

        {/* Source -> Target Visualization */}
        <div className="grid grid-cols-1 md:grid-cols-[1fr_auto_1fr] items-center gap-3 mb-5 relative z-10">
          <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3.5 min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Database Sumber (Lama)
            </p>
            <p className="text-xs font-bold text-slate-800 mt-1 truncate">
              Project: {migrationMeta.legacy.projectId}
            </p>
            <p className="text-[11px] font-mono text-slate-500 truncate mt-0.5">
              {migrationMeta.legacy.databaseId}
            </p>
          </div>

          <div className="hidden md:flex w-9 h-9 rounded-full bg-violet-100 text-violet-700 items-center justify-center shrink-0">
            <ArrowRight className="w-4 h-4" />
          </div>

          <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-3.5 min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
              Database Tujuan (Aktif Saat Ini)
            </p>
            <p className="text-xs font-bold text-emerald-950 mt-1 truncate">
              Project: {migrationMeta.active.projectId}
            </p>
            <p className="text-[11px] font-mono text-emerald-700 truncate mt-0.5">
              {migrationMeta.active.databaseId}
            </p>
          </div>
        </div>

        {/* Migration options */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-5 relative z-10">
          <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 cursor-pointer hover:border-violet-300 transition-colors">
            <input
              type="checkbox"
              checked={downloadCopyBeforeMigrate}
              onChange={(e) => setDownloadCopyBeforeMigrate(e.target.checked)}
              disabled={busy}
              className="mt-0.5 w-4 h-4 accent-violet-600 rounded shrink-0"
            />
            <span className="text-xs text-slate-700 leading-relaxed">
              <strong className="block text-slate-900">Unduh cadangan JSON otomatis</strong>
              Menyimpan salinan file backup database lama ke perangkat Anda saat migrasi berjalan.
            </span>
          </label>

          <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
            <div className="text-xs">
              <strong className="block text-slate-900">Mode Penyalinan</strong>
              <span className="text-slate-500">
                {migrationMode === 'replace'
                  ? 'Identik penuh (timpa & samakan seluruh isi)'
                  : 'Gabung & timpa sesuai ID tanpa hapus data lokal'}
              </span>
            </div>
            <select
              aria-label="Mode migrasi database"
              value={migrationMode}
              onChange={(e) => setMigrationMode(e.target.value as RestoreMode)}
              disabled={busy}
              className="bg-white border border-slate-200 rounded-xl px-3 py-1.5 text-xs font-semibold text-slate-800 outline-none focus:border-violet-500 shrink-0"
            >
              <option value="replace">Identik Penuh</option>
              <option value="merge">Gabung (Merge)</option>
            </select>
          </div>
        </div>

        {isMigrating && migrationProgress && (
          <div className="mb-5 p-4 rounded-2xl bg-violet-50 border border-violet-200 relative z-10">
            <div className="flex items-center justify-between text-xs font-semibold text-violet-900 mb-2 gap-2">
              <span className="truncate">{migrationProgress.detail}</span>
              <span className="shrink-0">
                {Math.round(
                  (migrationProgress.currentStep / Math.max(1, migrationProgress.totalSteps)) * 100
                )}
                %
              </span>
            </div>
            <div className="w-full h-2.5 bg-violet-200/70 rounded-full overflow-hidden">
              <div
                className="h-full bg-violet-600 transition-all duration-300"
                style={{
                  width: `${Math.round(
                    (migrationProgress.currentStep / Math.max(1, migrationProgress.totalSteps)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {migrationError && (
          <div className="mb-5 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2.5 relative z-10">
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-rose-600" />
            <div>
              <p className="font-semibold">Migrasi Database Belum Berhasil</p>
              <p className="mt-0.5 leading-relaxed">{migrationError}</p>
            </div>
          </div>
        )}

        {migrationResult && !isMigrating && (
          <div className="mb-5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm space-y-2 relative z-10">
            <div className="flex items-start gap-2.5">
              <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Migrasi Database Berhasil Sempurna!</p>
                <p className="text-emerald-800 mt-0.5">
                  Sebanyak{' '}
                  <strong>{migrationResult.writtenDocuments.toLocaleString('id-ID')} dokumen</strong>{' '}
                  dari <strong>{migrationResult.restoredCollections} koleksi</strong> berhasil
                  dipindahkan ke database project baru
                  {migrationResult.backupDownloaded
                    ? ` (cadangan JSON ${migrationResult.filename} juga telah diunduh)`
                    : ''}
                  .
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-2 border-t border-emerald-200/70 text-[11px]">
              {BACKUP_COLLECTIONS.map((c) => (
                <div
                  key={c.id}
                  className="bg-white/80 rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2 border border-emerald-200/60"
                >
                  <span className="truncate text-slate-600">{c.label}</span>
                  <span className="font-bold font-mono text-emerald-800 shrink-0">
                    {(migrationResult.countsByCollection[c.id] || 0).toLocaleString('id-ID')}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 relative z-10">
          <p className="text-xs text-slate-500">
            Jika kuota database lama sedang habis hari ini, gunakan fitur Restore dari file JSON di bawah apabila Anda sudah menyimpan file backup sebelumnya.
          </p>
          <button
            type="button"
            data-testid="btn-migrate-legacy-db"
            onClick={() => setShowMigrateConfirmModal(true)}
            disabled={busy}
            className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_4px_15px_rgba(124,58,237,0.3)] transition-colors disabled:opacity-60 shrink-0 cursor-pointer"
          >
            {isMigrating ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Memindahkan Data...
              </>
            ) : (
              <>
                <DatabaseBackup className="w-4 h-4" /> Pindahkan Semua Data Sekarang
              </>
            )}
          </button>
        </div>
      </div>
      {/* SECTION 1: BACKUP DATABASE */}
      <div className="bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-emerald-500/10 blur-[80px] pointer-events-none" />

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 relative z-10">
          <div className="flex items-start sm:items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 sm:w-12 sm:h-12 bg-emerald-500/10 text-emerald-600 border border-emerald-500/20 rounded-xl flex items-center justify-center shrink-0">
              <Database className="w-5 h-5 sm:w-6 sm:h-6" />
            </div>
            <div className="min-w-0">
              <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
                Backup Keseluruhan Data
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
                Unduh salinan lengkap seluruh database (pengaturan, akun, kelas, mapel, guru, siswa, TP, ujian, soal, nilai, progres &amp; log) dalam satu file JSON.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={loadCounts}
            disabled={loadingCounts || busy}
            className="w-full sm:w-auto min-h-[42px] px-4 py-2 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors shrink-0 disabled:opacity-50"
          >
            <RefreshCw className={`w-4 h-4 ${loadingCounts ? 'animate-spin' : ''}`} />
            Segarkan Hitungan
          </button>
        </div>

        {/* Summary Stats Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mb-5 relative z-10">
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Koleksi
            </p>
            <p className="text-2xl font-bold text-slate-900 mt-1">
              {BACKUP_COLLECTIONS.length}{' '}
              <span className="text-xs font-medium text-slate-500">koleksi</span>
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Total Dokumen Aktif
            </p>
            <p className="text-2xl font-bold text-violet-700 mt-1" data-testid="backup-total-docs">
              {loadingCounts ? '...' : (summary?.totalDocuments ?? 0).toLocaleString('id-ID')}{' '}
              <span className="text-xs font-medium text-slate-500">data</span>
            </p>
          </div>
          <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-slate-400" /> Backup Terakhir
            </p>
            {lastBackup ? (
              <div className="mt-1">
                <p className="text-sm font-semibold text-slate-800 truncate">
                  {formatDateTimeId(lastBackup.exportedAt)}
                </p>
                <p className="text-[11px] text-slate-500 truncate">
                  {lastBackup.totalDocuments.toLocaleString('id-ID')} dokumen
                </p>
              </div>
            ) : (
              <p className="text-sm font-medium text-slate-400 mt-1">Belum ada riwayat lokal</p>
            )}
          </div>
        </div>

        {countError && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2.5 relative z-10">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{countError}</span>
          </div>
        )}

        {/* Per-Collection Breakdown Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5 sm:gap-3 mb-6 relative z-10">
          {BACKUP_COLLECTIONS.map((col) => (
            <div
              key={col.id}
              className="bg-white border border-slate-200/90 rounded-2xl p-3 flex flex-col justify-between gap-1.5"
            >
              <span className="text-xs font-semibold text-slate-700 leading-snug line-clamp-2">
                {col.label}
              </span>
              <div className="flex items-baseline justify-between gap-1">
                <span className="text-[10px] font-mono text-slate-400 truncate">{col.id}</span>
                <span className="text-sm font-bold text-slate-900 shrink-0">
                  {loadingCounts ? '-' : (summary?.counts[col.id] ?? 0).toLocaleString('id-ID')}
                </span>
              </div>
            </div>
          ))}
        </div>

        {/* Backup Progress Bar */}
        {isBackingUp && backupProgress && (
          <div className="mb-5 p-4 rounded-2xl bg-emerald-50 border border-emerald-200 relative z-10">
            <div className="flex items-center justify-between text-xs font-semibold text-emerald-800 mb-2 gap-2">
              <span className="truncate">{backupProgress.detail}</span>
              <span className="shrink-0">
                {Math.round((backupProgress.currentStep / Math.max(1, backupProgress.totalSteps)) * 100)}%
              </span>
            </div>
            <div className="w-full h-2.5 bg-emerald-200/70 rounded-full overflow-hidden">
              <div
                className="h-full bg-emerald-600 transition-all duration-300"
                style={{
                  width: `${Math.round(
                    (backupProgress.currentStep / Math.max(1, backupProgress.totalSteps)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100 relative z-10">
          <p className="text-xs text-slate-500">
            Disarankan melakukan backup rutin sebelum perubahan jadwal besar atau setelah ujian selesai.
          </p>
          <button
            type="button"
            data-testid="btn-backup-all"
            onClick={handleBackupAll}
            disabled={busy}
            className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_4px_15px_rgba(16,185,129,0.28)] transition-colors disabled:opacity-60 shrink-0"
          >
            {isBackingUp ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" /> Membackup Data...
              </>
            ) : (
              <>
                <Download className="w-4 h-4" /> Backup Semua Data (.json)
              </>
            )}
          </button>
        </div>
      </div>

      {/* SECTION 2: RESTORE DATABASE */}
      <div className="bg-white border border-slate-200 rounded-3xl sm:rounded-[2rem] p-5 sm:p-8 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-64 h-64 bg-amber-500/10 blur-[80px] pointer-events-none" />

        <div className="flex items-start sm:items-center gap-3.5 mb-5 relative z-10">
          <div className="w-11 h-11 sm:w-12 sm:h-12 bg-amber-500/10 text-amber-600 border border-amber-500/20 rounded-xl flex items-center justify-center shrink-0">
            <Upload className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div className="min-w-0">
            <h3 className="text-lg sm:text-xl font-semibold text-slate-900 tracking-tight">
              Restore Data dari File Backup
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 mt-0.5 leading-relaxed">
              Pilih file <span className="font-mono font-semibold text-slate-700">.json</span> hasil backup CBT SMART APP untuk mengembalikan keseluruhan atau sebagian koleksi data.
            </p>
          </div>
        </div>

        {/* File Picker Zone */}
        <div className="relative z-10">
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            data-testid="input-restore-file"
            onChange={handleFileChange}
            disabled={busy}
            className="sr-only"
            id="backup-restore-file-input"
          />

          <div className="border-2 border-dashed border-slate-300 hover:border-violet-400 bg-slate-50/70 rounded-2xl p-5 sm:p-6 transition-colors">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4">
              <div className="flex items-center gap-3.5 text-center sm:text-left flex-col sm:flex-row min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 flex items-center justify-center text-violet-600 shrink-0 shadow-xs">
                  <FileJson className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  {selectedFileName ? (
                    <>
                      <p className="text-sm font-semibold text-slate-900 break-all">
                        {selectedFileName}
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        Ukuran file: {formatBytes(selectedFileSize)}
                      </p>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-slate-800">
                        Pilih File Backup (.json)
                      </p>
                      <p className="text-xs text-slate-500 mt-0.5">
                        File akan divalidasi otomatis sebelum proses pemulihan dijalankan.
                      </p>
                    </>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
                <label
                  htmlFor="backup-restore-file-input"
                  className={`flex-1 sm:flex-initial min-h-[44px] px-5 py-2.5 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer transition-colors ${
                    busy ? 'opacity-60 pointer-events-none' : ''
                  }`}
                >
                  <Upload className="w-4 h-4" />
                  {selectedFileName ? 'Ganti File' : 'Pilih File Backup'}
                </label>
                {selectedFileName && !busy && (
                  <button
                    type="button"
                    onClick={handleClearFile}
                    aria-label="Hapus file pilihan"
                    className="w-11 h-11 rounded-full bg-white border border-slate-200 text-slate-500 hover:text-rose-600 hover:border-rose-200 flex items-center justify-center shrink-0 transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Parse Error Alert */}
        {parseError && (
          <div
            data-testid="restore-error-alert"
            className="mt-4 p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs sm:text-sm flex items-start gap-2.5 relative z-10"
          >
            <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">File Backup Tidak Valid</p>
              <p className="mt-0.5">{parseError}</p>
            </div>
          </div>
        )}

        {/* Validated Backup Preview & Options */}
        {parsedBackup && (
          <div
            data-testid="restore-preview"
            className="mt-5 space-y-5 border-t border-slate-100 pt-5 relative z-10"
          >
            {/* Metadata Banner */}
            <div className="bg-violet-50/70 border border-violet-200/80 rounded-2xl p-4">
              <div className="flex items-center gap-2 text-violet-800 font-semibold text-sm mb-3">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                File Backup Terverifikasi
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                <div>
                  <span className="text-slate-500 block">Tanggal Backup</span>
                  <span className="font-semibold text-slate-900">
                    {formatDateTimeId(parsedBackup.exportedAt)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Instansi / Aplikasi</span>
                  <span className="font-semibold text-slate-900 break-words">
                    {parsedBackup.schoolName || parsedBackup.appName}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Dibuat Oleh</span>
                  <span className="font-semibold text-slate-900 break-words">
                    {parsedBackup.exportedBy}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Isi File Backup</span>
                  <span className="font-semibold text-violet-700">
                    {parsedBackup.summary.totalDocuments.toLocaleString('id-ID')} dokumen
                  </span>
                </div>
              </div>
            </div>

            {parseWarnings.length > 0 && (
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs space-y-1">
                <p className="font-semibold flex items-center gap-1.5">
                  <AlertTriangle className="w-4 h-4 shrink-0" /> Catatan Validasi:
                </p>
                {parseWarnings.map((w, idx) => (
                  <p key={idx} className="pl-5">
                    • {w}
                  </p>
                ))}
              </div>
            )}

            {/* Restore Mode Selector */}
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2.5">
                Mode Pemulihan (Restore)
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  data-testid="mode-replace"
                  onClick={() => setRestoreMode('replace')}
                  disabled={busy}
                  className={`text-left p-4 rounded-2xl border-2 transition-all ${
                    restoreMode === 'replace'
                      ? 'border-violet-600 bg-violet-50/50'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-semibold text-slate-900">
                      Pulihkan Penuh (Ganti Semua)
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                        restoreMode === 'replace'
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      Penuh
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Mengembalikan koleksi terpilih agar identik dengan isi file backup (data baru di luar backup dihapus; akun Admin tetap dilindungi).
                  </p>
                </button>

                <button
                  type="button"
                  data-testid="mode-merge"
                  onClick={() => setRestoreMode('merge')}
                  disabled={busy}
                  className={`text-left p-4 rounded-2xl border-2 transition-all ${
                    restoreMode === 'merge'
                      ? 'border-violet-600 bg-violet-50/50'
                      : 'border-slate-200 bg-white hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-sm font-semibold text-slate-900">
                      Gabung &amp; Timpa (Merge)
                    </span>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-md ${
                        restoreMode === 'merge'
                          ? 'bg-violet-600 text-white'
                          : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      Aman
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 leading-relaxed">
                    Menulis ulang dokumen yang ada di file backup tanpa menghapus dokumen tambahan yang sudah ada di database saat ini.
                  </p>
                </button>
              </div>
            </div>

            {/* Collection Checkboxes */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <Layers className="w-3.5 h-3.5" /> Pilih Koleksi yang Dipulihkan ({selectedCollections.length}/{BACKUP_COLLECTIONS.length})
                </p>
                <button
                  type="button"
                  onClick={toggleAllCollections}
                  disabled={busy}
                  className="text-xs font-semibold text-violet-600 hover:text-violet-700 py-1 px-2"
                >
                  {allSelected ? 'Batalkan Semua' : 'Pilih Semua'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {BACKUP_COLLECTIONS.map((col) => {
                  const checked = selectedCollections.includes(col.id);
                  const countInBackup = parsedBackup.summary.counts[col.id] || 0;
                  return (
                    <button
                      key={col.id}
                      type="button"
                      onClick={() => toggleCollection(col.id)}
                      disabled={busy}
                      className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2.5 transition-colors ${
                        checked
                          ? 'border-violet-300 bg-violet-50/40 text-slate-900'
                          : 'border-slate-200 bg-white text-slate-500 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        {checked ? (
                          <CheckSquare className="w-4 h-4 text-violet-600 shrink-0" />
                        ) : (
                          <Square className="w-4 h-4 text-slate-300 shrink-0" />
                        )}
                        <div className="min-w-0">
                          <p className="text-xs font-semibold truncate">{col.label}</p>
                          <p className="text-[10px] font-mono text-slate-400 truncate">{col.id}</p>
                        </div>
                      </div>
                      <span
                        className={`text-xs font-bold px-2 py-0.5 rounded-md shrink-0 ${
                          countInBackup > 0
                            ? 'bg-slate-100 text-slate-700'
                            : 'bg-slate-50 text-slate-400'
                        }`}
                      >
                        {countInBackup}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Restore Execution Progress */}
            {isRestoring && restoreProgress && (
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200">
                <div className="flex items-center justify-between text-xs font-semibold text-amber-900 mb-2 gap-2">
                  <span className="truncate">{restoreProgress.detail}</span>
                  <span className="shrink-0">
                    {Math.round(
                      (restoreProgress.currentStep / Math.max(1, restoreProgress.totalSteps)) * 100
                    )}
                    %
                  </span>
                </div>
                <div className="w-full h-2.5 bg-amber-200/70 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-amber-600 transition-all duration-300"
                    style={{
                      width: `${Math.round(
                        (restoreProgress.currentStep / Math.max(1, restoreProgress.totalSteps)) * 100
                      )}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Restore Success Result Banner */}
            {lastRestoreResult && !isRestoring && (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <p className="font-semibold">Pemulihan Data Berhasil!</p>
                  <p className="text-emerald-800">
                    {lastRestoreResult.writtenDocuments.toLocaleString('id-ID')} dokumen pada{' '}
                    {lastRestoreResult.restoredCollections} koleksi berhasil dipulihkan
                    {lastRestoreResult.deletedDocuments > 0
                      ? ` (${lastRestoreResult.deletedDocuments.toLocaleString('id-ID')} data lama dibersihkan)`
                      : ''}
                    .
                  </p>
                  {lastRestoreResult.protectedAdminCount > 0 && (
                    <p className="text-xs text-emerald-700">
                      Pengaman Admin aktif: {lastRestoreResult.protectedAdminCount} akun Admin saat ini tetap dipertahankan.
                    </p>
                  )}
                </div>
              </div>
            )}

            {/* Action Bar */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2 border-t border-slate-100">
              <p className="text-xs text-slate-500">
                Akan memulihkan{' '}
                <strong className="text-slate-800">
                  {selectedDocumentCount.toLocaleString('id-ID')} dokumen
                </strong>{' '}
                di{' '}
                <strong className="text-slate-800">{selectedCollections.length} koleksi</strong>{' '}
                ({restoreMode === 'replace' ? 'Pulihkan Penuh' : 'Gabung & Timpa'}).
              </p>
              <button
                type="button"
                data-testid="btn-open-restore-confirm"
                onClick={handleOpenConfirm}
                disabled={busy || selectedCollections.length === 0}
                className="w-full sm:w-auto min-h-[46px] px-6 py-3 rounded-full bg-amber-600 hover:bg-amber-700 text-white text-sm font-semibold flex items-center justify-center gap-2 shadow-[0_4px_15px_rgba(217,119,6,0.28)] transition-colors disabled:opacity-50 shrink-0"
              >
                {isRestoring ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" /> Memulihkan Data...
                  </>
                ) : (
                  <>
                    <Upload className="w-4 h-4" /> Pulihkan Data Terpilih
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </div>

      {/* SAFETY CONFIRMATION MODAL */}
      {showConfirmModal && parsedBackup && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="restore-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="restore-confirm-title"
        >
          <div className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 border border-rose-200 flex items-center justify-center shrink-0">
                  <ShieldAlert className="w-6 h-6" />
                </div>
                <div>
                  <h4 id="restore-confirm-title" className="text-base sm:text-lg font-bold text-slate-900">
                    Konfirmasi Restore Data
                  </h4>
                  <p className="text-xs text-slate-500">Tindakan ini akan mengubah data di database</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowConfirmModal(false)}
                aria-label="Tutup dialog konfirmasi"
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-4">
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-amber-900 leading-relaxed space-y-1">
                <p>
                  <strong>Mode:</strong>{' '}
                  {restoreMode === 'replace'
                    ? 'Pulihkan Penuh (menghapus data tambahan di luar file backup)'
                    : 'Gabung & Timpa (memperbarui data sesuai ID tanpa menghapus data lain)'}
                </p>
                <p>
                  <strong>Target:</strong> {selectedCollections.length} koleksi (
                  {selectedDocumentCount.toLocaleString('id-ID')} dokumen)
                </p>
                <p>
                  <strong>Sumber:</strong> {selectedFileName}
                </p>
              </div>

              <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                Pastikan Anda sudah mengunduh backup data terbaru sebelum melanjutkan. Ketik{' '}
                <strong className="font-mono text-rose-600">RESTORE</strong> di bawah untuk melanjutkan:
              </p>

              <input
                type="text"
                data-testid="input-confirm-restore"
                value={confirmKeyword}
                onChange={(e) => setConfirmKeyword(e.target.value)}
                placeholder="Ketik RESTORE"
                autoComplete="off"
                className="w-full bg-slate-50 border border-slate-300 p-3.5 rounded-xl text-sm font-mono uppercase tracking-wider text-slate-900 outline-none focus:border-rose-500 focus:ring-4 focus:ring-rose-500/10"
              />
            </div>

            <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                data-testid="btn-cancel-restore"
                onClick={() => setShowConfirmModal(false)}
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-full bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-sm font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                data-testid="btn-confirm-restore"
                onClick={handleExecuteRestore}
                disabled={confirmKeyword.trim().toUpperCase() !== 'RESTORE'}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
              >
                Ya, Mulai Restore
              </button>
            </div>
          </div>
        </div>
      )}
      {/* MIGRATION CONFIRMATION MODAL */}
      {showMigrateConfirmModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4"
          data-testid="migrate-confirm-modal"
          role="dialog"
          aria-modal="true"
          aria-labelledby="migrate-confirm-title"
        >
          <div className="w-full max-w-md max-h-[92dvh] flex flex-col bg-white rounded-3xl border border-slate-200 shadow-2xl overflow-hidden">
            <div className="p-5 sm:p-6 border-b border-slate-100 flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-violet-50 text-violet-600 border border-violet-200 flex items-center justify-center shrink-0">
                  <DatabaseBackup className="w-6 h-6" />
                </div>
                <div>
                  <h4 id="migrate-confirm-title" className="text-base sm:text-lg font-bold text-slate-900">
                    Mulai Migrasi Database?
                  </h4>
                  <p className="text-xs text-slate-500">Salin seluruh data dari project lama ke project baru</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowMigrateConfirmModal(false)}
                aria-label="Tutup dialog migrasi"
                className="w-9 h-9 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-600 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-3 text-xs sm:text-sm text-slate-600 leading-relaxed">
              <div className="p-3.5 rounded-2xl bg-violet-50 border border-violet-200 text-xs text-violet-950 space-y-1">
                <p>
                  <strong>Sumber:</strong> {migrationMeta.legacy.projectId}
                </p>
                <p>
                  <strong>Tujuan:</strong> {migrationMeta.active.projectId}
                </p>
                <p>
                  <strong>Mode:</strong>{' '}
                  {migrationMode === 'replace'
                    ? 'Identik Penuh (12 koleksi disamakan dengan database lama)'
                    : 'Gabung & Timpa (Merge)'}
                </p>
              </div>
              <p>
                Jangan tutup halaman ini selama proses migrasi berlangsung. Seluruh ID dokumen, nilai siswa, soal, akun guru/siswa, dan pengaturan akan disalin secara utuh.
              </p>
            </div>

            <div className="p-4 sm:p-5 border-t border-slate-100 bg-slate-50/70 flex flex-col-reverse sm:flex-row justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowMigrateConfirmModal(false)}
                className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-full bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-sm font-semibold transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                data-testid="btn-confirm-migrate"
                onClick={handleExecuteLegacyMigration}
                className="w-full sm:w-auto min-h-[44px] px-6 py-2.5 rounded-full bg-violet-600 hover:bg-violet-700 text-white text-sm font-semibold transition-colors cursor-pointer"
              >
                Ya, Pindahkan Sekarang
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
