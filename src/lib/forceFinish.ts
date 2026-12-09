import { gradeObjectiveAnswers, JenisSoal } from './questionTypes';
import { isExamMultiClass } from './examClasses';
import { isCheatingStatus } from './examSecurity';
import { normalizeId } from './examMonitoring';

export const STATUS_DIPAKSA_SELESAI = 'Dipaksa Selesai';

export interface ForceFinishStatusLike {
  status?: string;
  dipaksa_selesai?: boolean;
  force_submit?: boolean;
}

/**
 * Checks whether a progress or score record represents a proctor-forced completion.
 */
export function isForceFinishedStatus(record?: ForceFinishStatusLike | null): boolean {
  if (!record) return false;
  if (record.dipaksa_selesai === true) return true;
  const st = normalizeId(record.status).toLowerCase();
  return st === 'dipaksa selesai';
}

/**
 * Checks whether a student's exam attempt is already finalized (normal, forced, or cheating).
 */
export function isFinalizedExamStatus(
  record?: (ForceFinishStatusLike & { terindikasi_curang?: boolean; pelanggaran?: number }) | null
): boolean {
  if (!record) return false;
  if (isCheatingStatus(record)) return true;
  if (isForceFinishedStatus(record)) return true;
  const st = normalizeId(record.status).toLowerCase();
  return st === 'selesai';
}

/**
 * Parses a saved answer map safely from either an object or a JSON string.
 */
export function parseAnswerMap(raw: unknown): Record<string, string> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parseAnswerMap(parsed);
    } catch {
      return {};
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) return {};
  const result: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (v === null || v === undefined) continue;
    const str = String(v).trim();
    if (str !== '') {
      result[k] = str;
    }
  }
  return result;
}

/**
 * Merges multiple answer sources in order (later sources override earlier ones ONLY with non-empty values)
 * so no previously saved student answer is ever lost during force-finish or late client sync.
 */
export function mergeSavedAnswers(...sources: unknown[]): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const src of sources) {
    const parsed = parseAnswerMap(src);
    for (const [k, v] of Object.entries(parsed)) {
      if (v.trim() !== '') {
        merged[k] = v;
      }
    }
  }
  return merged;
}

/**
 * Counts how many questions have a non-empty saved answer.
 */
export function countAnswered(jawaban: Record<string, string>): number {
  return Object.values(jawaban).filter((v) => typeof v === 'string' && v.trim() !== '').length;
}

export interface ExamGradingConfig {
  kunciJawaban: Record<string, string>;
  bobotJawaban: Record<string, number>;
  jenisSoalMap: Record<string, JenisSoal>;
  jmlSoalPg: number;
  jmlEssay: number;
  totalSoal: number;
}

/**
 * Resolves answer keys, weights, and question types for an exam, honoring per-class
 * overrides when an exam targets `ALL` classes.
 */
export function resolveExamGradingConfig(
  ujianData: Record<string, any> | null | undefined,
  kelasId?: string | number
): ExamGradingConfig {
  if (!ujianData) {
    return {
      kunciJawaban: {},
      bobotJawaban: {},
      jenisSoalMap: {},
      jmlSoalPg: 0,
      jmlEssay: 0,
      totalSoal: 0
    };
  }

  const normKelas = normalizeId(kelasId);
  const useClassOverride =
    isExamMultiClass(ujianData.id_kelas) &&
    normKelas !== '' &&
    Boolean(ujianData.kunci_jawaban_kelas?.[normKelas]);

  const kunciJawaban: Record<string, string> = useClassOverride
    ? ujianData.kunci_jawaban_kelas[normKelas] || {}
    : ujianData.kunci_jawaban || {};

  const bobotJawaban: Record<string, number> = useClassOverride
    ? ujianData.bobot_jawaban_kelas?.[normKelas] || {}
    : ujianData.bobot_jawaban || {};

  const jenisSoalMap: Record<string, JenisSoal> = useClassOverride
    ? ujianData.jenis_soal_kelas?.[normKelas] || {}
    : ujianData.jenis_soal || {};

  const jmlSoalPg = Number(ujianData.jml_soal) || 0;
  const jmlEssay = Number(ujianData.jml_essay) || 0;

  return {
    kunciJawaban,
    bobotJawaban,
    jenisSoalMap,
    jmlSoalPg,
    jmlEssay,
    totalSoal: jmlSoalPg + jmlEssay
  };
}

export interface ForceFinishPayloadResult {
  mergedJawaban: Record<string, string>;
  terjawab: number;
  totalSoal: number;
  benarPg: number;
  nilaiAsli: number;
  finalStatus: 'Dipaksa Selesai' | 'Terindikasi Curang';
  nilaiDocPayload: Record<string, any>;
  progresUpdatePayload: Record<string, any>;
}

/**
 * Builds deterministic Firestore payloads for both `nilai` and `progres` when a proctor/admin
 * clicks "Selesai Paksa" in Live Monitor (or when the student device flushes last-second answers
 * after a force-submit flag).
 *
 * Guarantees:
 * - Status transitions from `Sedang Mengerjakan` to `Dipaksa Selesai` (preserving `Terindikasi Curang` if already flagged).
 * - All saved answers (PG, PG Kompleks, Essay) are merged, graded, and persisted to `nilai` (Nilai Akhir / Rekap Nilai).
 * - Existing manual teacher inputs on `nilai` (`nilai_harian`, `nilai_tugas`, `nilai_katrol`, `nilai_essay`) are preserved if present.
 */
export function buildForceFinishPayloads(params: {
  idUjian: string | number;
  idSiswa: string | number;
  kelasId?: string | number;
  ujianData?: Record<string, any> | null;
  progresDocs?: Record<string, any>[];
  existingNilaiData?: Record<string, any> | null;
  clientAnswers?: Record<string, string>;
  now?: number;
}): ForceFinishPayloadResult {
  const uId = normalizeId(params.idUjian);
  const sId = normalizeId(params.idSiswa);
  const nowMs = params.now ?? Date.now();
  const progresDocs = params.progresDocs || [];
  const existingNilai = params.existingNilaiData || null;

  // Sort progres docs oldest -> newest so newer answers win on merge
  const sortedProgres = [...progresDocs].sort(
    (a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0)
  );

  // Merge answers: existing nilai jawaban_essay -> progres docs (oldest to newest) -> latest clientAnswers
  const mergedJawaban = mergeSavedAnswers(
    existingNilai?.jawaban_essay,
    ...sortedProgres.map((p) => p.jawaban_sementara),
    params.clientAnswers
  );

  const gradingConfig = resolveExamGradingConfig(params.ujianData, params.kelasId);
  const { benarPg, score } = gradeObjectiveAnswers({
    jawaban: mergedJawaban,
    kunciJawaban: gradingConfig.kunciJawaban,
    bobotJawaban: gradingConfig.bobotJawaban,
    jenisSoalMap: gradingConfig.jenisSoalMap,
    jmlSoal: gradingConfig.jmlSoalPg
  });

  const terjawab = countAnswered(mergedJawaban);
  const maxProgresTotal = sortedProgres.reduce(
    (max, p) => Math.max(max, Number(p.total_soal) || 0),
    0
  );
  const totalSoal = gradingConfig.totalSoal > 0 ? gradingConfig.totalSoal : maxProgresTotal;

  // Aggregate violation metadata across existing records
  const alreadyCheating =
    Boolean(existingNilai && isCheatingStatus(existingNilai)) ||
    sortedProgres.some((p) => Boolean(p && isCheatingStatus(p)));
  const pelanggaran = Math.max(
    Number(existingNilai?.pelanggaran) || 0,
    ...sortedProgres.map((p) => Number(p.pelanggaran) || 0)
  );
  const alasanPelanggaran =
    String(
      existingNilai?.alasan_pelanggaran ||
        sortedProgres.find((p) => p.alasan_pelanggaran)?.alasan_pelanggaran ||
        ''
    );

  const finalStatus: 'Dipaksa Selesai' | 'Terindikasi Curang' = alreadyCheating
    ? 'Terindikasi Curang'
    : STATUS_DIPAKSA_SELESAI;

  // If teacher already graded essays on an existing nilai doc, preserve essay score contribution
  const existingNilaiEssay =
    existingNilai && existingNilai.nilai_essay !== undefined && existingNilai.nilai_essay !== null && existingNilai.nilai_essay !== ''
      ? Number(existingNilai.nilai_essay)
      : null;
  const nilaiAsli =
    existingNilaiEssay !== null && Number.isFinite(existingNilaiEssay)
      ? Math.min(100, Math.round(score + existingNilaiEssay))
      : score;

  const statusKoreksi =
    existingNilai?.status_koreksi && existingNilai.status_koreksi !== 'Tidak Ada Essay'
      ? existingNilai.status_koreksi
      : gradingConfig.jmlEssay > 0
        ? 'Belum Dikoreksi'
        : 'Tidak Ada Essay';

  const nilaiDocPayload: Record<string, any> = {
    id_ujian: uId,
    id_siswa: sId,
    nilai_pg: score,
    nilai_asli: nilaiAsli,
    benar_pg: benarPg,
    nilai_katrol: existingNilai?.nilai_katrol ?? 0,
    status: finalStatus,
    dipaksa_selesai: true,
    terindikasi_curang: alreadyCheating,
    pelanggaran,
    alasan_pelanggaran: alasanPelanggaran,
    jawaban_essay: JSON.stringify(mergedJawaban),
    status_koreksi: statusKoreksi,
    forcedAt: nowMs,
    createdAt: existingNilai?.createdAt || nowMs
  };

  const progresUpdatePayload: Record<string, any> = {
    id_ujian: uId,
    id_siswa: sId,
    status: finalStatus,
    force_submit: true,
    dipaksa_selesai: true,
    terjawab,
    total_soal: totalSoal,
    jawaban_sementara: mergedJawaban,
    terindikasi_curang: alreadyCheating,
    pelanggaran,
    alasan_pelanggaran: alasanPelanggaran,
    updatedAt: nowMs
  };

  return {
    mergedJawaban,
    terjawab,
    totalSoal,
    benarPg,
    nilaiAsli,
    finalStatus,
    nilaiDocPayload,
    progresUpdatePayload
  };
}

export interface ReopenExamPayloadResult {
  mergedJawaban: Record<string, string>;
  terjawab: number;
  totalSoal: number;
  startedAt: number;
  progresRestorePayload: Record<string, any>;
}

/**
 * Builds deterministic Firestore restoration payload when a proctor/admin clicks
 * "Buka Akses Ujian" for a student previously locked out due to cheating.
 *
 * Guarantees:
 * - All previously saved answers (PG, PG Kompleks, Essay) from both `nilai` and `progres`
 *   are merged and preserved so the student continues without restarting from scratch.
 * - Violation state (`terindikasi_curang`, `pelanggaran`, `alasan_pelanggaran`, `force_submit`, `dipaksa_selesai`)
 *   is cleanly reset so the student can resume with `status: 'Sedang Mengerjakan'`.
 * - Preserves `started_at` if meaningful remaining exam duration exists; otherwise grants fresh `started_at`
 *   so the student is not immediately auto-submitted by an expired clock upon re-entry.
 */
export function buildReopenExamPayload(params: {
  idUjian: string | number;
  idSiswa: string | number;
  ujianData?: Record<string, any> | null;
  progresDocs?: Record<string, any>[];
  nilaiDocs?: Record<string, any>[];
  now?: number;
}): ReopenExamPayloadResult {
  const uId = normalizeId(params.idUjian);
  const sId = normalizeId(params.idSiswa);
  const nowMs = params.now ?? Date.now();
  const progresDocs = params.progresDocs || [];
  const nilaiDocs = params.nilaiDocs || [];

  const sortedNilai = [...nilaiDocs].sort(
    (a, b) => (Number(a.createdAt || a.forcedAt) || 0) - (Number(b.createdAt || b.forcedAt) || 0)
  );
  const sortedProgres = [...progresDocs].sort(
    (a, b) => (Number(a.updatedAt) || 0) - (Number(b.updatedAt) || 0)
  );

  // Merge all saved answers across historical nilai docs and progres docs so zero answers are lost
  const mergedJawaban = mergeSavedAnswers(
    ...sortedNilai.map((n) => n.jawaban_essay),
    ...sortedProgres.map((p) => p.jawaban_sementara)
  );

  const terjawab = countAnswered(mergedJawaban);
  const ujianTotalSoal =
    (Number(params.ujianData?.jml_soal) || 0) + (Number(params.ujianData?.jml_essay) || 0);
  const maxProgresTotal = sortedProgres.reduce(
    (max, p) => Math.max(max, Number(p.total_soal) || 0),
    0
  );
  const totalSoal = ujianTotalSoal > 0 ? ujianTotalSoal : maxProgresTotal;

  // Preserve original started_at if there is still >= 60s remaining; otherwise reset to nowMs
  const durasiMenit =
    Number(params.ujianData?.durasi_menit) || Number(params.ujianData?.durasi) || 0;
  const candidateStarts = sortedProgres
    .map((p) => Number(p.started_at))
    .filter((v) => Number.isFinite(v) && v > 0);
  const existingStartedAt = candidateStarts.length > 0 ? Math.min(...candidateStarts) : 0;

  let startedAt = nowMs;
  if (existingStartedAt > 0) {
    if (durasiMenit <= 0 || existingStartedAt + durasiMenit * 60_000 > nowMs + 60_000) {
      startedAt = existingStartedAt;
    }
  }

  const progresRestorePayload: Record<string, any> = {
    id_ujian: uId,
    id_siswa: sId,
    status: 'Sedang Mengerjakan',
    terjawab,
    total_soal: totalSoal,
    jawaban_sementara: mergedJawaban,
    terindikasi_curang: false,
    pelanggaran: 0,
    alasan_pelanggaran: '',
    force_submit: false,
    dipaksa_selesai: false,
    started_at: startedAt,
    reopened_at: nowMs,
    updatedAt: nowMs
  };

  return {
    mergedJawaban,
    terjawab,
    totalSoal,
    startedAt,
    progresRestorePayload
  };
}

