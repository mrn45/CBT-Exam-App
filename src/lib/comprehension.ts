import { MengajarAssignment } from '../types';
import {
  JenisSoal,
  formatAnswerOptions,
  getQuestionType,
  isAnswerCorrect,
  parseAnswerOptions
} from './questionTypes';
import { examMatchesAnyClass, isExamMultiClass, parseExamClassIds } from './examClasses';
import { normalizeId } from './examMonitoring';

export interface KelasRecord {
  id: string;
  nama?: string;
  tingkat?: string;
}

export interface MapelRecord {
  id: string;
  nama?: string;
  kategori?: string;
}

export interface SiswaRecord {
  id: string;
  nama?: string;
  nis?: string;
  username?: string;
  id_kelas?: string;
}

export interface UjianRecord {
  id: string;
  judul?: string;
  id_mapel?: string;
  id_kelas?: string;
  jml_soal?: number | string;
  jml_opsi?: number | string;
  nilai_kkm?: number | string;
  kunci_jawaban?: Record<string, string>;
  kunci_jawaban_kelas?: Record<string, Record<string, string>>;
  jenis_soal?: Record<string, JenisSoal>;
  jenis_soal_kelas?: Record<string, Record<string, JenisSoal>>;
  materi_soal?: Record<string, string>;
  materi_soal_kelas?: Record<string, Record<string, string>>;
}

export interface NilaiRecord {
  id: string;
  id_ujian: string;
  id_siswa: string;
  benar_pg?: number | string;
  nilai_pg?: number | string;
  nilai_asli?: number | string;
  jawaban_essay?: string | Record<string, string>;
  createdAt?: number;
}

export interface ComprehensionFilters {
  idMapel?: string;
  idKelas?: string;
  idUjian?: string;
  materi?: string;
}

export type ComprehensionLevel = 'sangat_paham' | 'paham' | 'cukup' | 'remedial';

export interface ComprehensionCategory {
  level: ComprehensionLevel;
  label: string;
  shortLabel: string;
}

export interface QuestionClassBreakdown {
  idKelas: string;
  namaKelas: string;
  jumlahBenar: number;
  totalSiswa: number;
  persentase: number;
}

export interface QuestionStat {
  key: string;
  idUjian: string;
  judulUjian: string;
  idMapel: string;
  namaMapel: string;
  nomor: number;
  materi: string;
  kunci: string;
  hasKunci: boolean;
  jumlahBenar: number;
  totalSiswa: number;
  persentase: number;
  category: ComprehensionCategory;
  distribusiOpsi: Record<string, number>;
  perKelas: QuestionClassBreakdown[];
}

export interface MateriClassBreakdown {
  idKelas: string;
  namaKelas: string;
  totalBenar: number;
  totalKesempatan: number;
  jumlahSiswa: number;
  persentase: number;
  category: ComprehensionCategory;
}

export interface MateriStat {
  materi: string;
  idMapel: string;
  namaMapel: string;
  jumlahSoal: number;
  jumlahSiswa: number;
  totalBenar: number;
  totalKesempatan: number;
  persentase: number;
  category: ComprehensionCategory;
  perKelas: MateriClassBreakdown[];
  soalTermudah?: { nomor: number; judulUjian: string; persentase: number };
  soalTersulit?: { nomor: number; judulUjian: string; persentase: number };
}

export interface ClassStat {
  idKelas: string;
  namaKelas: string;
  jumlahSiswa: number;
  jumlahUjian: number;
  totalBenar: number;
  totalKesempatan: number;
  persentase: number;
  category: ComprehensionCategory;
  perMateri: Record<string, {
    totalBenar: number;
    totalKesempatan: number;
    jumlahSiswa: number;
    persentase: number;
    category: ComprehensionCategory;
  }>;
}

export interface StudentMateriBreakdown {
  materi: string;
  totalBenar: number;
  totalKesempatan: number;
  persentase: number;
  category: ComprehensionCategory;
}

export interface StudentStat {
  idSiswa: string;
  namaSiswa: string;
  nis: string;
  idKelas: string;
  namaKelas: string;
  jumlahUjian: number;
  totalBenar: number;
  totalKesempatan: number;
  persentase: number;
  category: ComprehensionCategory;
  perMateri: Record<string, StudentMateriBreakdown>;
}

export interface ComprehensionSummary {
  rataRataPemahaman: number;
  category: ComprehensionCategory;
  totalBenar: number;
  totalKesempatan: number;
  totalSiswaUnik: number;
  totalSoalDianalisis: number;
  totalMateri: number;
  kelasTertinggi: { namaKelas: string; persentase: number } | null;
  materiTerbaik: { materi: string; persentase: number } | null;
  materiPerluPerhatian: { materi: string; persentase: number } | null;
  jumlahSoalRemedial: number;
  examsMissingKeys: { id: string; judul: string }[];
}

export interface ComprehensionReport {
  summary: ComprehensionSummary;
  kelasStats: ClassStat[];
  materiStats: MateriStat[];
  studentStats: StudentStat[];
  questionStats: QuestionStat[];
  availableMateri: string[];
}

export function roundPercent(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  const clamped = Math.min(100, Math.max(0, value));
  return Math.round(clamped * 10) / 10;
}

export function getComprehensionCategory(persentase: number): ComprehensionCategory {
  if (persentase >= 80) {
    return { level: 'sangat_paham', label: 'Sangat Paham', shortLabel: 'Sangat Paham' };
  }
  if (persentase >= 65) {
    return { level: 'paham', label: 'Paham', shortLabel: 'Paham' };
  }
  if (persentase >= 50) {
    return { level: 'cukup', label: 'Cukup Paham', shortLabel: 'Cukup' };
  }
  return { level: 'remedial', label: 'Perlu Remedial', shortLabel: 'Remedial' };
}

/**
 * Parses student's multiple-choice answers from `nilai.jawaban_essay` (JSON string or object).
 * Returns a map from 1-based question number -> normalized uppercase answer option (e.g. "A").
 */
export function parseStudentAnswers(raw: unknown): Record<number, string> {
  const result: Record<number, string> = {};
  if (!raw) return result;

  let obj: Record<string, unknown> | null = null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        obj = parsed as Record<string, unknown>;
      }
    } catch {
      return result;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    obj = raw as Record<string, unknown>;
  }

  if (!obj) return result;

  for (const [key, val] of Object.entries(obj)) {
    if (key.toLowerCase().startsWith('essay')) continue;
    const match = key.match(/\d+/);
    if (!match) continue;
    const no = parseInt(match[0], 10);
    if (!Number.isFinite(no) || no <= 0) continue;
    if (val === undefined || val === null) continue;
    const cleaned = formatAnswerOptions(parseAnswerOptions(String(val)));
    if (cleaned !== '') {
      result[no] = cleaned;
    }
  }

  return result;
}

/**
 * Resolves the active answer key map for a given exam & class.
 */
export function getExamAnswerKey(
  ujian: UjianRecord,
  kelasId?: string
): Record<string, string> {
  if (
    isExamMultiClass(ujian.id_kelas) &&
    kelasId &&
    ujian.kunci_jawaban_kelas &&
    ujian.kunci_jawaban_kelas[kelasId] &&
    Object.keys(ujian.kunci_jawaban_kelas[kelasId]).length > 0
  ) {
    return ujian.kunci_jawaban_kelas[kelasId];
  }
  return ujian.kunci_jawaban || {};
}

/**
 * Resolves the material/topic label for a specific question number in an exam & class.
 * Falls back to the exam's title (or 'Materi Umum') if not explicitly tagged.
 */
export function getQuestionMateri(
  ujian: UjianRecord,
  nomor: number,
  kelasId?: string
): string {
  const key = String(nomor);
  const kId = normalizeId(kelasId);
  if (
    isExamMultiClass(ujian.id_kelas) &&
    kId &&
    ujian.materi_soal_kelas &&
    ujian.materi_soal_kelas[kId]
  ) {
    const classTag = String(ujian.materi_soal_kelas[kId][key] ?? '').trim();
    if (classTag) return classTag;
  }
  const examTag = String(ujian.materi_soal?.[key] ?? '').trim();
  if (examTag) return examTag;

  return String(ujian.judul ?? '').trim() || 'Materi Umum';
}

/**
 * Checks whether a teacher (with `mengajar` assignments) has access to a given class/mapel.
 */
export function getTeacherScope(mengajar?: MengajarAssignment[]) {
  if (!mengajar || !Array.isArray(mengajar) || mengajar.length === 0) {
    return { isAllKelas: true, isAllMapel: true, allowedKelas: new Set<string>(), allowedMapel: new Set<string>() };
  }
  const allowedKelas = new Set(mengajar.map(m => normalizeId(m.id_kelas)).filter(Boolean));
  const allowedMapel = new Set(mengajar.map(m => normalizeId(m.id_mapel)).filter(Boolean));
  return {
    isAllKelas: allowedKelas.has('ALL') || allowedKelas.size === 0,
    isAllMapel: allowedMapel.has('ALL') || allowedMapel.size === 0,
    allowedKelas,
    allowedMapel
  };
}

/**
 * Deduplicates `nilai` submissions per (id_ujian, id_siswa), keeping the most recent submission.
 */
export function deduplicateNilai(nilaiList: NilaiRecord[]): NilaiRecord[] {
  const latestMap = new Map<string, NilaiRecord>();
  for (const n of nilaiList) {
    const ujianId = normalizeId(n.id_ujian);
    const siswaId = normalizeId(n.id_siswa);
    if (!ujianId || !siswaId) continue;
    const compositeKey = `${ujianId}__${siswaId}`;
    const existing = latestMap.get(compositeKey);
    if (!existing) {
      latestMap.set(compositeKey, n);
    } else {
      const existingTs = Number(existing.createdAt) || 0;
      const currentTs = Number(n.createdAt) || 0;
      if (currentTs >= existingTs) {
        latestMap.set(compositeKey, n);
      }
    }
  }
  return Array.from(latestMap.values());
}

/**
 * Computes comprehensive student comprehension analytics:
 * - Per Kelas
 * - Per Materi (and Kelas × Materi matrix)
 * - Per Butir Soal (question-level correct rate + option distribution + per-class breakdown)
 */
export function computeComprehensionReport(params: {
  ujianList: UjianRecord[];
  kelasList: KelasRecord[];
  mapelList: MapelRecord[];
  siswaList: SiswaRecord[];
  nilaiList: NilaiRecord[];
  mengajar?: MengajarAssignment[];
  filters?: ComprehensionFilters;
}): ComprehensionReport {
  const {
    ujianList,
    kelasList,
    mapelList,
    siswaList,
    nilaiList,
    mengajar,
    filters = {}
  } = params;

  const scope = getTeacherScope(mengajar);

  const kelasNameMap = new Map<string, string>();
  kelasList.forEach(k => {
    const kId = normalizeId(k.id);
    if (kId) kelasNameMap.set(kId, String(k.nama || kId));
  });

  const mapelNameMap = new Map<string, string>();
  mapelList.forEach(m => {
    const mId = normalizeId(m.id);
    if (mId) mapelNameMap.set(mId, String(m.nama || mId));
  });

  const siswaMap = new Map<string, SiswaRecord>();
  siswaList.forEach(s => {
    const sId = normalizeId(s.id);
    if (sId) siswaMap.set(sId, s);
    const sNis = normalizeId(s.nis);
    if (sNis) siswaMap.set(sNis, s);
    const sUser = normalizeId(s.username);
    if (sUser) siswaMap.set(sUser, s);
  });

  const filterMapelId = normalizeId(filters.idMapel);
  const filterUjianId = normalizeId(filters.idUjian);
  const filterKelasId = normalizeId(filters.idKelas);

  // Scope ujian to teacher's allowed mapels & classes
  const scopedUjianList = ujianList.filter(u => {
    const uMapel = normalizeId(u.id_mapel);
    if (!scope.isAllMapel && uMapel && uMapel !== 'ALL' && !scope.allowedMapel.has(uMapel)) {
      return false;
    }
    if (!scope.isAllKelas && u.id_kelas && !examMatchesAnyClass(u.id_kelas, scope.allowedKelas)) {
      return false;
    }
    return true;
  });

  const ujianMap = new Map<string, UjianRecord>();
  scopedUjianList.forEach(u => {
    const uId = normalizeId(u.id);
    if (uId) ujianMap.set(uId, u);
  });

  // Filter exams by mapel / ujian dropdown
  const filteredUjianIds = new Set(
    scopedUjianList
      .filter(u => {
        if (filterMapelId && normalizeId(u.id_mapel) !== filterMapelId) return false;
        if (filterUjianId && normalizeId(u.id) !== filterUjianId) return false;
        return true;
      })
      .map(u => normalizeId(u.id))
      .filter(Boolean)
  );

  // Deduplicate nilai and resolve student + class
  const dedupedNilai = deduplicateNilai(nilaiList);

  interface EnrichedSubmission {
    nilai: NilaiRecord;
    ujian: UjianRecord;
    studentKey: string;
    namaSiswa: string;
    nis: string;
    idKelas: string;
    namaKelas: string;
    idMapel: string;
    namaMapel: string;
    answers: Record<number, string>;
    kunciMap: Record<string, string>;
    jmlSoal: number;
    hasPerQuestionKeys: boolean;
  }

  const submissions: EnrichedSubmission[] = [];
  const availableMateriSet = new Set<string>();
  const examsMissingKeysMap = new Map<string, string>();

  // Pre-collect available materi from filtered exams (even before filtering by materi)
  scopedUjianList.forEach(u => {
    const uId = normalizeId(u.id);
    if (!filteredUjianIds.has(uId)) return;
    const jml = Number(u.jml_soal) || 0;
    let foundTagged = false;
    if (u.materi_soal) {
      Object.values(u.materi_soal).forEach(m => {
        const trimmed = String(m || '').trim();
        if (trimmed) {
          availableMateriSet.add(trimmed);
          foundTagged = true;
        }
      });
    }
    if (u.materi_soal_kelas) {
      Object.values(u.materi_soal_kelas).forEach(clsMap => {
        Object.values(clsMap || {}).forEach(m => {
          const trimmed = String(m || '').trim();
          if (trimmed) {
            availableMateriSet.add(trimmed);
            foundTagged = true;
          }
        });
      });
    }
    // Check if any question falls back to exam title
    if (!foundTagged || jml > Object.keys(u.materi_soal || {}).length) {
      availableMateriSet.add(String(u.judul || '').trim() || 'Materi Umum');
    }
  });

  for (const n of dedupedNilai) {
    const nUjianId = normalizeId(n.id_ujian);
    const nSiswaId = normalizeId(n.id_siswa);
    if (!filteredUjianIds.has(nUjianId)) continue;
    const ujian = ujianMap.get(nUjianId);
    if (!ujian) continue;

    const siswa = siswaMap.get(nSiswaId);
    const singleExamKelas = !isExamMultiClass(ujian.id_kelas) ? parseExamClassIds(ujian.id_kelas)[0] || '' : '';
    const idKelas = normalizeId(siswa?.id_kelas) || normalizeId(singleExamKelas) || 'UNKNOWN';

    // Scope to teacher's allowed classes
    if (!scope.isAllKelas && idKelas !== 'UNKNOWN' && !scope.allowedKelas.has(idKelas)) {
      continue;
    }
    // Apply UI class filter
    if (filterKelasId && idKelas !== filterKelasId) {
      continue;
    }

    const namaKelas = idKelas === 'UNKNOWN' ? 'Tanpa Kelas' : String(kelasNameMap.get(idKelas) || idKelas);
    const studentKey = normalizeId(siswa?.id) || nSiswaId;
    const namaSiswa = String(siswa?.nama || siswa?.username || nSiswaId || 'Siswa');
    const nis = String(siswa?.nis ?? '').trim();
    const idMapel = normalizeId(ujian.id_mapel);
    const namaMapel = String(mapelNameMap.get(idMapel) || idMapel || 'Umum');
    const kunciMap = getExamAnswerKey(ujian, idKelas);
    const jmlSoal = Number(ujian.jml_soal) || Object.keys(kunciMap).length || 0;
    const answers = parseStudentAnswers(n.jawaban_essay);

    // Check if any valid key exists for 1..jmlSoal
    let hasPerQuestionKeys = false;
    for (let no = 1; no <= jmlSoal; no++) {
      if (kunciMap[String(no)] && String(kunciMap[String(no)]).trim() !== '') {
        hasPerQuestionKeys = true;
        break;
      }
    }

    if (!hasPerQuestionKeys && jmlSoal > 0) {
      const uId = normalizeId(ujian.id);
      examsMissingKeysMap.set(uId, String(ujian.judul || uId));
    }

    submissions.push({
      nilai: n,
      ujian,
      studentKey,
      namaSiswa,
      nis,
      idKelas,
      namaKelas,
      idMapel,
      namaMapel,
      answers,
      kunciMap,
      jmlSoal,
      hasPerQuestionKeys
    });
  }

  // Aggregation structures
  interface QuestionAgg {
    key: string;
    idUjian: string;
    judulUjian: string;
    idMapel: string;
    namaMapel: string;
    nomor: number;
    materi: string;
    kunci: string;
    hasKunci: boolean;
    jumlahBenar: number;
    totalSiswa: number;
    distribusiOpsi: Record<string, number>;
    perKelas: Map<string, { idKelas: string; namaKelas: string; jumlahBenar: number; totalSiswa: number }>;
  }

  interface MateriAgg {
    materi: string;
    idMapel: string;
    namaMapel: string;
    questionKeys: Set<string>;
    studentIds: Set<string>;
    totalBenar: number;
    totalKesempatan: number;
    perKelas: Map<string, {
      idKelas: string;
      namaKelas: string;
      totalBenar: number;
      totalKesempatan: number;
      studentIds: Set<string>;
    }>;
  }

  interface ClassAgg {
    idKelas: string;
    namaKelas: string;
    studentIds: Set<string>;
    ujianIds: Set<string>;
    totalBenar: number;
    totalKesempatan: number;
    perMateri: Map<string, {
      totalBenar: number;
      totalKesempatan: number;
      studentIds: Set<string>;
    }>;
  }

  interface StudentAgg {
    idSiswa: string;
    namaSiswa: string;
    nis: string;
    idKelas: string;
    namaKelas: string;
    ujianIds: Set<string>;
    totalBenar: number;
    totalKesempatan: number;
    perMateri: Map<string, {
      totalBenar: number;
      totalKesempatan: number;
    }>;
  }

  const questionAggMap = new Map<string, QuestionAgg>();
  const materiAggMap = new Map<string, MateriAgg>();
  const classAggMap = new Map<string, ClassAgg>();
  const studentAggMap = new Map<string, StudentAgg>();
  const uniqueStudents = new Set<string>();
  let grandTotalBenar = 0;
  let grandTotalKesempatan = 0;

  const ensureClassAgg = (idKelas: string, namaKelas: string): ClassAgg => {
    let agg = classAggMap.get(idKelas);
    if (!agg) {
      agg = {
        idKelas,
        namaKelas,
        studentIds: new Set(),
        ujianIds: new Set(),
        totalBenar: 0,
        totalKesempatan: 0,
        perMateri: new Map()
      };
      classAggMap.set(idKelas, agg);
    }
    return agg;
  };

  const ensureMateriAgg = (materi: string, idMapel: string, namaMapel: string): MateriAgg => {
    let agg = materiAggMap.get(materi);
    if (!agg) {
      agg = {
        materi,
        idMapel,
        namaMapel,
        questionKeys: new Set(),
        studentIds: new Set(),
        totalBenar: 0,
        totalKesempatan: 0,
        perKelas: new Map()
      };
      materiAggMap.set(materi, agg);
    }
    return agg;
  };

  const ensureStudentAgg = (
    idSiswa: string,
    namaSiswa: string,
    nis: string,
    idKelas: string,
    namaKelas: string
  ): StudentAgg => {
    let agg = studentAggMap.get(idSiswa);
    if (!agg) {
      agg = {
        idSiswa,
        namaSiswa,
        nis,
        idKelas,
        namaKelas,
        ujianIds: new Set(),
        totalBenar: 0,
        totalKesempatan: 0,
        perMateri: new Map()
      };
      studentAggMap.set(idSiswa, agg);
    }
    return agg;
  };

  for (const sub of submissions) {
    const {
      nilai,
      ujian,
      studentKey,
      namaSiswa,
      nis,
      idKelas,
      namaKelas,
      idMapel,
      namaMapel,
      answers,
      kunciMap,
      jmlSoal,
      hasPerQuestionKeys
    } = sub;
    if (jmlSoal <= 0) continue;

    if (hasPerQuestionKeys) {
      const opsiList = Number(ujian.jml_opsi) === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
      let matchedAnyQuestionForSubmission = false;

      for (let no = 1; no <= jmlSoal; no++) {
        const kunciRaw = kunciMap[String(no)];
        const kunci = formatAnswerOptions(parseAnswerOptions(kunciRaw));
        if (!kunci) continue; // Only score PG questions that have an answer key configured

        const jenisSoal = getQuestionType(ujian, no, idKelas);
        const materi = getQuestionMateri(ujian, no, idKelas);
        availableMateriSet.add(materi);

        if (filters.materi && materi !== filters.materi) {
          continue;
        }

        matchedAnyQuestionForSubmission = true;
        const studentAns = answers[no] || '';
        const isCorrect = isAnswerCorrect(studentAns, kunci, jenisSoal);

        const ujianId = normalizeId(ujian.id);
        // Question aggregation (include class scope if ALL exam uses per-class keys that differ)
        const qKey = `${ujianId}__${no}__${materi}`;
        let qAgg = questionAggMap.get(qKey);
        if (!qAgg) {
          const dist: Record<string, number> = {};
          opsiList.forEach(o => { dist[o] = 0; });
          dist.kosong = 0;
          qAgg = {
            key: qKey,
            idUjian: ujianId,
            judulUjian: String(ujian.judul || ujianId),
            idMapel,
            namaMapel,
            nomor: no,
            materi,
            kunci,
            hasKunci: true,
            jumlahBenar: 0,
            totalSiswa: 0,
            distribusiOpsi: dist,
            perKelas: new Map()
          };
          questionAggMap.set(qKey, qAgg);
        }

        qAgg.totalSiswa += 1;
        if (isCorrect) qAgg.jumlahBenar += 1;

        const selectedOpts = parseAnswerOptions(studentAns);
        if (selectedOpts.length === 0) {
          qAgg.distribusiOpsi.kosong = (qAgg.distribusiOpsi.kosong || 0) + 1;
        } else {
          selectedOpts.forEach(opt => {
            qAgg.distribusiOpsi[opt] = (qAgg.distribusiOpsi[opt] || 0) + 1;
          });
        }

        let qKelas = qAgg.perKelas.get(idKelas);
        if (!qKelas) {
          qKelas = { idKelas, namaKelas, jumlahBenar: 0, totalSiswa: 0 };
          qAgg.perKelas.set(idKelas, qKelas);
        }
        qKelas.totalSiswa += 1;
        if (isCorrect) qKelas.jumlahBenar += 1;

        // Materi aggregation
        const mAgg = ensureMateriAgg(materi, idMapel, namaMapel);
        mAgg.questionKeys.add(`${ujian.id}__${no}`);
        mAgg.studentIds.add(studentKey);
        mAgg.totalKesempatan += 1;
        if (isCorrect) mAgg.totalBenar += 1;

        let mKelas = mAgg.perKelas.get(idKelas);
        if (!mKelas) {
          mKelas = { idKelas, namaKelas, totalBenar: 0, totalKesempatan: 0, studentIds: new Set() };
          mAgg.perKelas.set(idKelas, mKelas);
        }
        mKelas.studentIds.add(studentKey);
        mKelas.totalKesempatan += 1;
        if (isCorrect) mKelas.totalBenar += 1;

        // Class aggregation
        const cAgg = ensureClassAgg(idKelas, namaKelas);
        cAgg.studentIds.add(studentKey);
        cAgg.ujianIds.add(ujian.id);
        cAgg.totalKesempatan += 1;
        if (isCorrect) cAgg.totalBenar += 1;

        let cMateri = cAgg.perMateri.get(materi);
        if (!cMateri) {
          cMateri = { totalBenar: 0, totalKesempatan: 0, studentIds: new Set() };
          cAgg.perMateri.set(materi, cMateri);
        }
        cMateri.studentIds.add(studentKey);
        cMateri.totalKesempatan += 1;
        if (isCorrect) cMateri.totalBenar += 1;

        // Student aggregation
        const sAgg = ensureStudentAgg(studentKey, namaSiswa, nis, idKelas, namaKelas);
        sAgg.ujianIds.add(ujian.id);
        sAgg.totalKesempatan += 1;
        if (isCorrect) sAgg.totalBenar += 1;

        let sMateri = sAgg.perMateri.get(materi);
        if (!sMateri) {
          sMateri = { totalBenar: 0, totalKesempatan: 0 };
          sAgg.perMateri.set(materi, sMateri);
        }
        sMateri.totalKesempatan += 1;
        if (isCorrect) sMateri.totalBenar += 1;

        grandTotalKesempatan += 1;
        if (isCorrect) grandTotalBenar += 1;
      }

      if (matchedAnyQuestionForSubmission) {
        uniqueStudents.add(studentKey);
      }
    } else {
      // Fallback when exam has no per-question answer keys yet, but has aggregate `benar_pg`
      const fallbackMateri = String(ujian.judul ?? '').trim() || 'Materi Umum';
      availableMateriSet.add(fallbackMateri);
      if (filters.materi && fallbackMateri !== filters.materi) {
        continue;
      }

      const benarPgRaw = nilai.benar_pg !== undefined && nilai.benar_pg !== null && nilai.benar_pg !== ''
        ? Number(nilai.benar_pg)
        : Math.round(((Number(nilai.nilai_pg ?? nilai.nilai_asli) || 0) / 100) * jmlSoal);
      const benarPg = Math.max(0, Math.min(jmlSoal, Number.isFinite(benarPgRaw) ? benarPgRaw : 0));

      uniqueStudents.add(studentKey);

      const ujianId = normalizeId(ujian.id);
      const mAgg = ensureMateriAgg(fallbackMateri, idMapel, namaMapel);
      for (let no = 1; no <= jmlSoal; no++) {
        mAgg.questionKeys.add(`${ujianId}__${no}`);
      }
      mAgg.studentIds.add(studentKey);
      mAgg.totalKesempatan += jmlSoal;
      mAgg.totalBenar += benarPg;

      let mKelas = mAgg.perKelas.get(idKelas);
      if (!mKelas) {
        mKelas = { idKelas, namaKelas, totalBenar: 0, totalKesempatan: 0, studentIds: new Set() };
        mAgg.perKelas.set(idKelas, mKelas);
      }
      mKelas.studentIds.add(studentKey);
      mKelas.totalKesempatan += jmlSoal;
      mKelas.totalBenar += benarPg;

      const cAgg = ensureClassAgg(idKelas, namaKelas);
      cAgg.studentIds.add(studentKey);
      cAgg.ujianIds.add(ujian.id);
      cAgg.totalKesempatan += jmlSoal;
      cAgg.totalBenar += benarPg;

      let cMateri = cAgg.perMateri.get(fallbackMateri);
      if (!cMateri) {
        cMateri = { totalBenar: 0, totalKesempatan: 0, studentIds: new Set() };
        cAgg.perMateri.set(fallbackMateri, cMateri);
      }
      cMateri.studentIds.add(studentKey);
      cMateri.totalKesempatan += jmlSoal;
      cMateri.totalBenar += benarPg;

      const sAgg = ensureStudentAgg(studentKey, namaSiswa, nis, idKelas, namaKelas);
      sAgg.ujianIds.add(ujian.id);
      sAgg.totalKesempatan += jmlSoal;
      sAgg.totalBenar += benarPg;

      let sMateri = sAgg.perMateri.get(fallbackMateri);
      if (!sMateri) {
        sMateri = { totalBenar: 0, totalKesempatan: 0 };
        sAgg.perMateri.set(fallbackMateri, sMateri);
      }
      sMateri.totalKesempatan += jmlSoal;
      sMateri.totalBenar += benarPg;

      grandTotalKesempatan += jmlSoal;
      grandTotalBenar += benarPg;
    }
  }

  // Build final QuestionStats
  const questionStats: QuestionStat[] = Array.from(questionAggMap.values())
    .map(q => {
      const persentase = q.totalSiswa > 0 ? roundPercent((q.jumlahBenar / q.totalSiswa) * 100) : 0;
      const perKelas: QuestionClassBreakdown[] = Array.from(q.perKelas.values())
        .map(pk => ({
          ...pk,
          persentase: pk.totalSiswa > 0 ? roundPercent((pk.jumlahBenar / pk.totalSiswa) * 100) : 0
        }))
        .sort((a, b) => a.namaKelas.localeCompare(b.namaKelas, 'id'));

      return {
        key: q.key,
        idUjian: q.idUjian,
        judulUjian: q.judulUjian,
        idMapel: q.idMapel,
        namaMapel: q.namaMapel,
        nomor: q.nomor,
        materi: q.materi,
        kunci: q.kunci,
        hasKunci: q.hasKunci,
        jumlahBenar: q.jumlahBenar,
        totalSiswa: q.totalSiswa,
        persentase,
        category: getComprehensionCategory(persentase),
        distribusiOpsi: q.distribusiOpsi,
        perKelas
      };
    })
    .sort((a, b) => {
      const examCmp = a.judulUjian.localeCompare(b.judulUjian, 'id');
      if (examCmp !== 0) return examCmp;
      return a.nomor - b.nomor;
    });

  // Build final MateriStats
  const materiStats: MateriStat[] = Array.from(materiAggMap.values())
    .map(m => {
      const persentase = m.totalKesempatan > 0 ? roundPercent((m.totalBenar / m.totalKesempatan) * 100) : 0;
      const perKelas: MateriClassBreakdown[] = Array.from(m.perKelas.values())
        .map(pk => {
          const p = pk.totalKesempatan > 0 ? roundPercent((pk.totalBenar / pk.totalKesempatan) * 100) : 0;
          return {
            idKelas: pk.idKelas,
            namaKelas: pk.namaKelas,
            totalBenar: pk.totalBenar,
            totalKesempatan: pk.totalKesempatan,
            jumlahSiswa: pk.studentIds.size,
            persentase: p,
            category: getComprehensionCategory(p)
          };
        })
        .sort((a, b) => b.persentase - a.persentase);

      const questionsInMateri = questionStats.filter(q => q.materi === m.materi);
      let soalTermudah: MateriStat['soalTermudah'];
      let soalTersulit: MateriStat['soalTersulit'];
      if (questionsInMateri.length > 0) {
        const sortedByPct = [...questionsInMateri].sort((a, b) => b.persentase - a.persentase);
        const easiest = sortedByPct[0];
        const hardest = sortedByPct[sortedByPct.length - 1];
        soalTermudah = { nomor: easiest.nomor, judulUjian: easiest.judulUjian, persentase: easiest.persentase };
        soalTersulit = { nomor: hardest.nomor, judulUjian: hardest.judulUjian, persentase: hardest.persentase };
      }

      return {
        materi: m.materi,
        idMapel: m.idMapel,
        namaMapel: m.namaMapel,
        jumlahSoal: m.questionKeys.size,
        jumlahSiswa: m.studentIds.size,
        totalBenar: m.totalBenar,
        totalKesempatan: m.totalKesempatan,
        persentase,
        category: getComprehensionCategory(persentase),
        perKelas,
        soalTermudah,
        soalTersulit
      };
    })
    .sort((a, b) => b.persentase - a.persentase);

  // Build final ClassStats
  const kelasStats: ClassStat[] = Array.from(classAggMap.values())
    .map(c => {
      const persentase = c.totalKesempatan > 0 ? roundPercent((c.totalBenar / c.totalKesempatan) * 100) : 0;
      const perMateriObj: ClassStat['perMateri'] = {};
      c.perMateri.forEach((val, materiName) => {
        const p = val.totalKesempatan > 0 ? roundPercent((val.totalBenar / val.totalKesempatan) * 100) : 0;
        perMateriObj[materiName] = {
          totalBenar: val.totalBenar,
          totalKesempatan: val.totalKesempatan,
          jumlahSiswa: val.studentIds.size,
          persentase: p,
          category: getComprehensionCategory(p)
        };
      });

      return {
        idKelas: c.idKelas,
        namaKelas: c.namaKelas,
        jumlahSiswa: c.studentIds.size,
        jumlahUjian: c.ujianIds.size,
        totalBenar: c.totalBenar,
        totalKesempatan: c.totalKesempatan,
        persentase,
        category: getComprehensionCategory(persentase),
        perMateri: perMateriObj
      };
    })
    .sort((a, b) => b.persentase - a.persentase);

  // Build final StudentStats
  const studentStats: StudentStat[] = Array.from(studentAggMap.values())
    .map(s => {
      const persentase = s.totalKesempatan > 0 ? roundPercent((s.totalBenar / s.totalKesempatan) * 100) : 0;
      const perMateriObj: Record<string, StudentMateriBreakdown> = {};
      s.perMateri.forEach((val, materiName) => {
        const p = val.totalKesempatan > 0 ? roundPercent((val.totalBenar / val.totalKesempatan) * 100) : 0;
        perMateriObj[materiName] = {
          materi: materiName,
          totalBenar: val.totalBenar,
          totalKesempatan: val.totalKesempatan,
          persentase: p,
          category: getComprehensionCategory(p)
        };
      });

      return {
        idSiswa: s.idSiswa,
        namaSiswa: s.namaSiswa,
        nis: s.nis,
        idKelas: s.idKelas,
        namaKelas: s.namaKelas,
        jumlahUjian: s.ujianIds.size,
        totalBenar: s.totalBenar,
        totalKesempatan: s.totalKesempatan,
        persentase,
        category: getComprehensionCategory(persentase),
        perMateri: perMateriObj
      };
    })
    .sort((a, b) => {
      const classCmp = a.namaKelas.localeCompare(b.namaKelas, 'id');
      if (classCmp !== 0) return classCmp;
      return a.namaSiswa.localeCompare(b.namaSiswa, 'id');
    });

  const rataRataPemahaman = grandTotalKesempatan > 0
    ? roundPercent((grandTotalBenar / grandTotalKesempatan) * 100)
    : 0;

  const kelasTertinggi = kelasStats.length > 0
    ? { namaKelas: kelasStats[0].namaKelas, persentase: kelasStats[0].persentase }
    : null;

  const materiTerbaik = materiStats.length > 0
    ? { materi: materiStats[0].materi, persentase: materiStats[0].persentase }
    : null;

  const lowestMateri = materiStats.length > 0 ? materiStats[materiStats.length - 1] : null;
  const materiPerluPerhatian = lowestMateri
    ? { materi: lowestMateri.materi, persentase: lowestMateri.persentase }
    : null;

  const jumlahSoalRemedial = questionStats.filter(q => q.persentase < 50).length;

  return {
    summary: {
      rataRataPemahaman,
      category: getComprehensionCategory(rataRataPemahaman),
      totalBenar: grandTotalBenar,
      totalKesempatan: grandTotalKesempatan,
      totalSiswaUnik: uniqueStudents.size,
      totalSoalDianalisis: questionStats.length,
      totalMateri: materiStats.length,
      kelasTertinggi,
      materiTerbaik,
      materiPerluPerhatian,
      jumlahSoalRemedial,
      examsMissingKeys: Array.from(examsMissingKeysMap.entries()).map(([id, judul]) => ({ id, judul }))
    },
    kelasStats,
    materiStats,
    studentStats,
    questionStats,
    availableMateri: Array.from(availableMateriSet).sort((a, b) => a.localeCompare(b, 'id'))
  };
}
