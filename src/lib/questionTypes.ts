import { isExamMultiClass } from './examClasses';

export type JenisSoal = 'PG' | 'PG_KOMPLEKS';

export interface ExamQuestionConfig {
  id_kelas?: string;
  jenis_soal?: Record<string, JenisSoal>;
  jenis_soal_kelas?: Record<string, Record<string, JenisSoal>>;
  kunci_jawaban?: Record<string, string>;
  kunci_jawaban_kelas?: Record<string, Record<string, string>>;
}

/**
 * Parses a raw single or multi-option answer string (e.g., "C, a, A" or "B")
 * into a sorted, deduplicated array of uppercase option letters (e.g., ["A", "C"]).
 */
export function parseAnswerOptions(raw?: string | string[] | null): string[] {
  if (!raw) return [];
  const tokens = Array.isArray(raw)
    ? raw
    : String(raw)
        .split(/[\s,;]+/)
        .filter(Boolean);

  const unique = new Set<string>();
  for (const token of tokens) {
    const cleaned = String(token).trim().toUpperCase();
    if (cleaned) {
      unique.add(cleaned);
    }
  }
  return Array.from(unique).sort();
}

/**
 * Formats an array of option letters into canonical sorted comma-separated string (e.g., "A,C").
 */
export function formatAnswerOptions(options: string[]): string {
  return parseAnswerOptions(options).join(',');
}

/**
 * Toggles an option inside a PG Kompleks answer string and returns canonical formatted string.
 */
export function toggleComplexOption(currentRaw: string | undefined | null, option: string): string {
  const normalizedOpt = String(option || '').trim().toUpperCase();
  if (!normalizedOpt) return formatAnswerOptions(parseAnswerOptions(currentRaw));

  const current = parseAnswerOptions(currentRaw);
  const exists = current.includes(normalizedOpt);
  const next = exists
    ? current.filter(item => item !== normalizedOpt)
    : [...current, normalizedOpt];

  return formatAnswerOptions(next);
}

/**
 * Resolves the active jenis_soal map for an exam (handling ALL-class per-class maps).
 */
export function getExamQuestionTypes(
  exam?: ExamQuestionConfig | null,
  kelasId?: string
): Record<string, JenisSoal> {
  if (!exam) return {};
  if (
    isExamMultiClass(exam.id_kelas) &&
    kelasId &&
    exam.jenis_soal_kelas &&
    exam.jenis_soal_kelas[kelasId]
  ) {
    return exam.jenis_soal_kelas[kelasId] || {};
  }
  return exam.jenis_soal || {};
}

/**
 * Resolves whether a specific question number is PG or PG_KOMPLEKS.
 * Falls back to inferring PG_KOMPLEKS if the configured answer key has > 1 option.
 */
export function getQuestionType(
  exam: ExamQuestionConfig | undefined | null,
  nomor: number | string,
  kelasId?: string
): JenisSoal {
  const key = String(nomor);
  const jenisMap = getExamQuestionTypes(exam, kelasId);
  const explicit = jenisMap[key];
  if (explicit === 'PG' || explicit === 'PG_KOMPLEKS') {
    return explicit;
  }

  // Fallback inference from answer key if explicit type wasn't saved
  const kunciMap =
    isExamMultiClass(exam?.id_kelas) && kelasId && exam?.kunci_jawaban_kelas?.[kelasId]
      ? exam.kunci_jawaban_kelas[kelasId]
      : exam?.kunci_jawaban;
  const rawKey = kunciMap?.[key];
  if (rawKey && parseAnswerOptions(rawKey).length > 1) {
    return 'PG_KOMPLEKS';
  }

  return 'PG';
}

/**
 * Compares a student's answer against the answer key for both PG and PG Kompleks.
 * For PG Kompleks, order does not matter ("C,A" matches "A,C"), and all correct
 * options (and no incorrect options) must match.
 */
export function isAnswerCorrect(
  studentRaw: string | undefined | null,
  keyRaw: string | undefined | null,
  jenisSoal?: JenisSoal
): boolean {
  const keyOpts = parseAnswerOptions(keyRaw);
  if (keyOpts.length === 0) return false;

  const studentOpts = parseAnswerOptions(studentRaw);
  if (studentOpts.length === 0) return false;

  const effectiveType: JenisSoal =
    jenisSoal || (keyOpts.length > 1 ? 'PG_KOMPLEKS' : 'PG');

  if (effectiveType === 'PG') {
    return studentOpts.length === 1 && keyOpts.length === 1 && studentOpts[0] === keyOpts[0];
  }

  // PG_KOMPLEKS: exact set equality (already sorted & deduplicated)
  if (studentOpts.length !== keyOpts.length) return false;
  return studentOpts.every((opt, idx) => opt === keyOpts[idx]);
}

export interface GradeObjectiveResult {
  benarPg: number;
  score: number;
  earnedWeight: number;
  totalWeight: number;
}

/**
 * Grades all objective questions (PG & PG Kompleks) for an exam submission.
 */
export function gradeObjectiveAnswers(params: {
  jawaban: Record<string, string>;
  kunciJawaban: Record<string, string>;
  bobotJawaban?: Record<string, number>;
  jenisSoalMap?: Record<string, JenisSoal>;
  jmlSoal: number;
}): GradeObjectiveResult {
  const {
    jawaban = {},
    kunciJawaban = {},
    bobotJawaban = {},
    jenisSoalMap = {},
    jmlSoal
  } = params;

  const hasCustomWeights = Object.keys(bobotJawaban).length > 0;
  let totalWeight = 0;
  if (hasCustomWeights) {
    for (let i = 1; i <= jmlSoal; i++) {
      totalWeight += Number(bobotJawaban[String(i)]) || 1;
    }
  }

  // Build normalized lookup by question number (avoiding double-counting if duplicate keys exist)
  const studentByNo: Record<number, string> = {};
  for (const idS of Object.keys(jawaban)) {
    if (idS.startsWith('essay_')) continue;
    const noMatch = idS.match(/\d+/);
    if (!noMatch) continue;
    const no = parseInt(noMatch[0], 10);
    if (Number.isFinite(no) && no > 0) {
      studentByNo[no] = jawaban[idS];
    }
  }

  let benarPg = 0;
  let earnedWeight = 0;

  for (let no = 1; no <= jmlSoal; no++) {
    const keyStr = String(no);
    const keyVal = kunciJawaban[keyStr];
    if (!keyVal) continue;

    const studentVal = studentByNo[no];
    const jenis = jenisSoalMap[keyStr];
    if (isAnswerCorrect(studentVal, keyVal, jenis)) {
      benarPg += 1;
      if (hasCustomWeights) {
        earnedWeight += Number(bobotJawaban[keyStr]) || 1;
      }
    }
  }

  let score = 0;
  if (hasCustomWeights) {
    score = Math.round(totalWeight > 0 ? (earnedWeight / totalWeight) * 100 : 0);
  } else {
    score = Math.round(jmlSoal > 0 ? (benarPg / jmlSoal) * 100 : 0);
  }

  return { benarPg, score, earnedWeight, totalWeight };
}
