import { normalizeId } from './examMonitoring';

export interface NilaiRowForKatrol {
  id: string;
  id_siswa: string;
  id_ujian?: string;
  nilai_asli?: number | string | null;
  nilai_harian?: number | string | null;
  nilai_tugas?: number | string | null;
  nilai_katrol?: number | string | null;
  nilai_akhir_asli?: number | string | null;
  status?: string;
}

export interface KatrolPreviewItem {
  row: NilaiRowForKatrol;
  hasHarianAndTugas: boolean;
  nilaiHarian: number | null;
  nilaiTugas: number | null;
  nilaiUjian: number;
  nilaiAkhirAwal: number | null;
  nilaiHasilKatrol: number | null;
  selisih: number | null;
  nilaiTersimpan: number | null;
}

export interface KatrolClassResult {
  items: KatrolPreviewItem[];
  eligibleCount: number;
  skippedCount: number;
  minAwal: number | null;
  maxAwal: number | null;
  isValidRange: boolean;
  validationError: string | null;
}

function parseOptionalScore(val: unknown): number | null {
  if (val === undefined || val === null) return null;
  if (typeof val === 'string' && val.trim() === '') return null;
  const num = Number(val);
  return Number.isFinite(num) ? num : null;
}

/**
 * Computes raw final score (Nilai Akhir Awal) from:
 * 40% Nilai Harian + 20% Nilai Tugas + 40% Nilai Ujian (nilai_asli).
 * Returns null if either Nilai Harian or Nilai Tugas has not been entered yet.
 */
export function computeBaseNilaiAkhir(row: NilaiRowForKatrol): {
  hasHarianAndTugas: boolean;
  nilaiHarian: number | null;
  nilaiTugas: number | null;
  nilaiUjian: number;
  nilaiAkhirAwal: number | null;
} {
  const nilaiHarian = parseOptionalScore(row.nilai_harian);
  const nilaiTugas = parseOptionalScore(row.nilai_tugas);
  const nilaiUjian = parseOptionalScore(row.nilai_asli) ?? 0;
  const hasHarianAndTugas = nilaiHarian !== null && nilaiTugas !== null;

  if (!hasHarianAndTugas) {
    return {
      hasHarianAndTugas: false,
      nilaiHarian,
      nilaiTugas,
      nilaiUjian,
      nilaiAkhirAwal: null
    };
  }

  const rawAkhir = nilaiHarian * 0.4 + nilaiTugas * 0.2 + nilaiUjian * 0.4;
  return {
    hasHarianAndTugas: true,
    nilaiHarian,
    nilaiTugas,
    nilaiUjian,
    nilaiAkhirAwal: Math.round(rawAkhir * 100) / 100
  };
}

/**
 * Validates target min/max range for Katrol Nilai Sempurna.
 */
export function validateKatrolRange(targetMin: number, targetMax: number): string | null {
  if (!Number.isFinite(targetMin) || !Number.isFinite(targetMax)) {
    return 'Nilai terendah dan nilai terbesar harus berupa angka yang valid.';
  }
  if (targetMin < 0 || targetMin > 100 || targetMax < 0 || targetMax > 100) {
    return 'Rentang nilai katrol harus berada di antara 0 sampai 100.';
  }
  if (targetMin > targetMax) {
    return 'Nilai terendah yang diinginkan tidak boleh lebih besar dari nilai terbesar.';
  }
  return null;
}

/**
 * Applies the standard Indonesian "Katrol Nilai Sempurna dalam Satu Kelas" formula
 * (Linear Min-Max Rescaling):
 *   Y = Ymin + ((X - Xmin) / (Xmax - Xmin)) * (Ymax - Ymin)
 *
 * Strictly operates ONLY on students in the class who already have both
 * Nilai Harian and Nilai Tugas entered, adjusting their Nilai Akhir (`nilai_katrol`)
 * without modifying their exam score (`nilai_asli`).
 */
export function calculateKatrolSempurnaKelas(params: {
  rows: NilaiRowForKatrol[];
  targetMin: number;
  targetMax: number;
}): KatrolClassResult {
  const { rows, targetMin, targetMax } = params;
  const validationError = validateKatrolRange(targetMin, targetMax);
  const isValidRange = validationError === null;

  const computed = rows.map((row) => ({
    row,
    ...computeBaseNilaiAkhir(row),
    nilaiTersimpan: parseOptionalScore(row.nilai_katrol)
  }));

  const eligibleScores = computed
    .filter((c) => c.hasHarianAndTugas && c.nilaiAkhirAwal !== null)
    .map((c) => c.nilaiAkhirAwal as number);

  const eligibleCount = eligibleScores.length;
  const skippedCount = rows.length - eligibleCount;

  if (eligibleCount === 0) {
    return {
      items: computed.map((c) => ({
        row: c.row,
        hasHarianAndTugas: c.hasHarianAndTugas,
        nilaiHarian: c.nilaiHarian,
        nilaiTugas: c.nilaiTugas,
        nilaiUjian: c.nilaiUjian,
        nilaiAkhirAwal: c.nilaiAkhirAwal,
        nilaiHasilKatrol: null,
        selisih: null,
        nilaiTersimpan: c.nilaiTersimpan
      })),
      eligibleCount: 0,
      skippedCount,
      minAwal: null,
      maxAwal: null,
      isValidRange,
      validationError
    };
  }

  const minAwal = Math.min(...eligibleScores);
  const maxAwal = Math.max(...eligibleScores);
  const rangeAwal = maxAwal - minAwal;

  const items: KatrolPreviewItem[] = computed.map((c) => {
    if (!c.hasHarianAndTugas || c.nilaiAkhirAwal === null || !isValidRange) {
      return {
        row: c.row,
        hasHarianAndTugas: c.hasHarianAndTugas,
        nilaiHarian: c.nilaiHarian,
        nilaiTugas: c.nilaiTugas,
        nilaiUjian: c.nilaiUjian,
        nilaiAkhirAwal: c.nilaiAkhirAwal,
        nilaiHasilKatrol: null,
        selisih: null,
        nilaiTersimpan: c.nilaiTersimpan
      };
    }

    let scaled: number;
    if (rangeAwal === 0) {
      // All eligible students in the class have the exact same score: clamp cleanly into [targetMin, targetMax]
      scaled = Math.min(targetMax, Math.max(targetMin, c.nilaiAkhirAwal));
    } else {
      scaled = targetMin + ((c.nilaiAkhirAwal - minAwal) / rangeAwal) * (targetMax - targetMin);
    }

    const rounded = Math.min(100, Math.max(0, Math.round(scaled)));
    const selisih = Math.round((rounded - Math.round(c.nilaiAkhirAwal)) * 10) / 10;

    return {
      row: c.row,
      hasHarianAndTugas: true,
      nilaiHarian: c.nilaiHarian,
      nilaiTugas: c.nilaiTugas,
      nilaiUjian: c.nilaiUjian,
      nilaiAkhirAwal: Math.round(c.nilaiAkhirAwal),
      nilaiHasilKatrol: rounded,
      selisih,
      nilaiTersimpan: c.nilaiTersimpan
    };
  });

  return {
    items,
    eligibleCount,
    skippedCount,
    minAwal: Math.round(minAwal),
    maxAwal: Math.round(maxAwal),
    isValidRange,
    validationError
  };
}

/**
 * Filters `nilai` records strictly to students belonging to a single selected class.
 */
export function filterNilaiByClass<T extends NilaiRowForKatrol>(params: {
  nilaiList: T[];
  siswaList: Array<{ id: string; id_kelas?: string | number; username?: string | number; nis?: string | number }>;
  kelasId: string;
}): T[] {
  const targetKelas = normalizeId(params.kelasId);
  if (!targetKelas) return [];
  const classStudentIds = new Set<string>();
  for (const s of params.siswaList) {
    if (normalizeId(s.id_kelas) === targetKelas) {
      if (normalizeId(s.id)) classStudentIds.add(normalizeId(s.id));
      if (normalizeId(s.username)) classStudentIds.add(normalizeId(s.username));
      if (normalizeId(s.nis)) classStudentIds.add(normalizeId(s.nis));
    }
  }
  return params.nilaiList.filter((n) => classStudentIds.has(normalizeId(n.id_siswa)));
}
