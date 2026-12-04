export interface ExamTimerConfig {
  durasi?: number;
  durasi_menit?: number;
  min_kumpul?: number;
  minimal_waktu?: number;
}

export interface ExamTimerState {
  totalDurationSec: number;
  minSubmitSec: number;
  elapsedSec: number;
  timeLeftSec: number;
  minSubmitRemainingSec: number;
  canSubmit: boolean;
  isTimeUp: boolean;
}

/**
 * Extracts normalized duration and minimum submit time (in minutes) from an exam record.
 */
export function resolveExamDurations(exam: ExamTimerConfig): {
  durasiMenit: number;
  minKumpulMenit: number;
} {
  const rawDurasi = Number(exam.durasi_menit) || Number(exam.durasi) || 0;
  const rawMinKumpul = Number(exam.min_kumpul ?? exam.minimal_waktu) || 0;
  const durasiMenit = Number.isFinite(rawDurasi) && rawDurasi > 0 ? rawDurasi : 0;
  const minKumpulMenit = Number.isFinite(rawMinKumpul) && rawMinKumpul > 0 ? rawMinKumpul : 0;
  return { durasiMenit, minKumpulMenit };
}

/**
 * Resolves the canonical start timestamp (ms) for a student's exam session,
 * preferring Firestore `progres.started_at`, then localStorage cache, then `now`.
 * Guards against invalid or future timestamps caused by device clock skew.
 */
export function resolveExamStartTime(params: {
  progresStartedAt?: unknown;
  cachedStartedAt?: unknown;
  now?: number;
}): number {
  const now = params.now ?? Date.now();
  const candidates = [params.progresStartedAt, params.cachedStartedAt];
  for (const c of candidates) {
    const num = Number(c);
    if (Number.isFinite(num) && num > 0) {
      return num > now ? now : num;
    }
  }
  return now;
}

/**
 * Computes both the remaining exam time and the remaining minimum-submit lock time
 * from a single wall-clock elapsed calculation so they are always 100% synchronized
 * and resilient to browser timer throttling or mobile screen sleep.
 */
export function computeExamTimerState(params: {
  startedAt: number;
  now: number;
  durasiMenit: number;
  minKumpulMenit: number;
}): ExamTimerState {
  const totalDurationSec = Math.max(0, Math.round((Number(params.durasiMenit) || 0) * 60));
  const rawMinSec = Math.max(0, Math.round((Number(params.minKumpulMenit) || 0) * 60));
  const minSubmitSec = totalDurationSec > 0 ? Math.min(totalDurationSec, rawMinSec) : rawMinSec;

  const rawElapsedSec = Math.floor((params.now - params.startedAt) / 1000);
  const elapsedSec = Math.max(0, Number.isFinite(rawElapsedSec) ? rawElapsedSec : 0);

  const timeLeftSec = Math.max(0, totalDurationSec - elapsedSec);
  const minSubmitRemainingSec = Math.max(0, minSubmitSec - elapsedSec);
  const canSubmit = minSubmitRemainingSec <= 0;
  const isTimeUp = totalDurationSec > 0 && timeLeftSec <= 0;

  return {
    totalDurationSec,
    minSubmitSec,
    elapsedSec,
    timeLeftSec,
    minSubmitRemainingSec,
    canSubmit,
    isTimeUp
  };
}
