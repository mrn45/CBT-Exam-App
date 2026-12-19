import { MengajarAssignment } from '../types';
import { findStudentByAnyId, normalizeId } from './examMonitoring';
import { examMatchesClass, parseExamClassIds } from './examClasses';

export interface ProgressKelasRecord {
  id: string;
  nama?: string;
}

export interface ProgressMapelRecord {
  id: string;
  nama?: string;
}

export interface ProgressSiswaRecord {
  id: string;
  nama?: string;
  username?: string | number;
  nis?: string | number;
  id_kelas?: string | number;
}

export interface ProgressUjianRecord {
  id: string;
  judul?: string;
  id_kelas?: string | number;
  id_mapel?: string | number;
  status?: string;
}

export interface ProgressNilaiRecord {
  id?: string;
  id_ujian?: string | number;
  id_siswa?: string | number;
  nilai_asli?: number | string | null;
  nilai_harian?: number | string | null;
  nilai_tugas?: number | string | null;
  nilai_akhir_asli?: number | string | null;
  nilai_katrol?: number | string | null;
  status?: string;
}

export interface ProgressTPRecord {
  id?: string;
  id_kelas?: string | number;
  id_mapel?: string | number;
  capaian_pembelajaran?: string;
}

export interface AssignmentProgressItem {
  key: string;
  kelasId: string;
  kelasNama: string;
  mapelId: string;
  mapelNama: string;
  totalStudents: number;
  gradedStudents: number;
  awaitingInputStudents: number;
  notTestedStudents: number;
  ungradedStudentNames: string[];
  gradingPercent: number;
  tpCount: number;
  hasTp: boolean;
  tpPercent: number;
  isComplete: boolean;
}

export interface ProgressGuruRecord {
  id: string;
  nama?: string;
  username?: string | number;
  nip?: string | number;
  mengajar?: MengajarAssignment[];
  id_kelas?: string;
  id_mapel?: string;
}

export interface TeacherProgressRow {
  guruId: string;
  nama: string;
  username: string;
  nip: string;
  kelasLabels: string[];
  mapelLabels: string[];
  summary: TeacherTaskProgressSummary;
}

export interface AllTeachersProgressSummary {
  rows: TeacherProgressRow[];
  totalTeachers: number;
  completedTeachers: number;
  inProgressTeachers: number;
  notStartedTeachers: number;
  averageOverallPercent: number;
}

export interface TeacherTaskProgressSummary {
  overallPercent: number;
  isAllComplete: boolean;
  hasAssignments: boolean;
  grading: {
    completedStudents: number;
    totalStudents: number;
    awaitingInputStudents: number;
    notTestedStudents: number;
    percent: number;
    isComplete: boolean;
  };
  tp: {
    completedTargets: number;
    totalTargets: number;
    totalTpEntries: number;
    percent: number;
    isComplete: boolean;
  };
  assignments: AssignmentProgressItem[];
}

function hasValidNumericInput(val: unknown): boolean {
  if (val === undefined || val === null) return false;
  if (typeof val === 'string' && val.trim() === '') return false;
  return Number.isFinite(Number(val));
}

/**
 * A nilai row counts as teacher-inputted when:
 * - Both Nilai Harian and Nilai Tugas have been entered (Proses Nilai 40/20/40 or Katrol), OR
 * - `nilai_akhir_asli` has been calculated and saved by Proses Nilai, OR
 * - Manual Nilai Akhir (`nilai_katrol` > 0) has been entered directly when Katrol is off.
 * Freshly submitted student exams have `nilai_katrol: 0` with no harian/tugas/akhir_asli, so they return false.
 */
export function isNilaiRowInputtedByTeacher(row: ProgressNilaiRecord): boolean {
  if (hasValidNumericInput(row.nilai_harian) && hasValidNumericInput(row.nilai_tugas)) {
    return true;
  }
  if (hasValidNumericInput(row.nilai_akhir_asli)) {
    return true;
  }
  if (hasValidNumericInput(row.nilai_katrol) && Number(row.nilai_katrol) > 0) {
    return true;
  }
  return false;
}

/**
 * Computes integer percentage 0..100 while ensuring incomplete tasks never round up to 100%.
 */
export function computeSafePercent(completed: number, total: number): number {
  if (total <= 0) return 0;
  if (completed <= 0) return 0;
  if (completed >= total) return 100;
  return Math.min(99, Math.round((completed / total) * 100));
}

export function resolveTeacherAssignments(params: {
  mengajar?: MengajarAssignment[];
  fallbackKelasId?: string;
  fallbackMapelId?: string;
  allowEmptyFallbackAll?: boolean;
  kelasList: ProgressKelasRecord[];
  mapelList: ProgressMapelRecord[];
}): Array<{ kelasId: string; mapelId: string }> {
  const {
    mengajar,
    fallbackKelasId,
    fallbackMapelId,
    allowEmptyFallbackAll = true,
    kelasList,
    mapelList
  } = params;

  const allKelasIds = kelasList.map((k) => normalizeId(k.id)).filter(Boolean);
  const allMapelIds = mapelList.map((m) => normalizeId(m.id)).filter(Boolean);

  const rawPairs: Array<{ id_kelas?: string; id_mapel?: string }> =
    Array.isArray(mengajar) && mengajar.length > 0
      ? mengajar
      : fallbackKelasId || fallbackMapelId
        ? [{ id_kelas: fallbackKelasId || 'ALL', id_mapel: fallbackMapelId || 'ALL' }]
        : allowEmptyFallbackAll && allKelasIds.length > 0 && allMapelIds.length > 0
          ? [{ id_kelas: 'ALL', id_mapel: 'ALL' }]
          : [];

  const seen = new Set<string>();
  const resolved: Array<{ kelasId: string; mapelId: string }> = [];

  for (const pair of rawPairs) {
    const rawKelas = normalizeId(pair.id_kelas);
    const rawMapel = normalizeId(pair.id_mapel);

    const parsedKelas = parseExamClassIds(rawKelas);
    const kelasIds =
      !rawKelas || parsedKelas.includes('ALL')
        ? allKelasIds
        : parsedKelas;

    const mapelIds =
      !rawMapel || rawMapel.toUpperCase() === 'ALL'
        ? allMapelIds
        : [rawMapel];

    for (const kelasId of kelasIds) {
      for (const mapelId of mapelIds) {
        if (!kelasId || !mapelId) continue;
        const key = `${kelasId}::${mapelId}`;
        if (!seen.has(key)) {
          seen.add(key);
          resolved.push({ kelasId, mapelId });
        }
      }
    }
  }

  // Sort consistently by kelasList order, then mapelList order
  const kelasOrder = new Map(allKelasIds.map((id, idx) => [id, idx]));
  const mapelOrder = new Map(allMapelIds.map((id, idx) => [id, idx]));

  resolved.sort((a, b) => {
    const kDiff = (kelasOrder.get(a.kelasId) ?? 9999) - (kelasOrder.get(b.kelasId) ?? 9999);
    if (kDiff !== 0) return kDiff;
    return (mapelOrder.get(a.mapelId) ?? 9999) - (mapelOrder.get(b.mapelId) ?? 9999);
  });

  return resolved;
}

/**
 * Computes overall teacher task progress across all assigned (kelas, mapel) pairs:
 * - 50% weight: Penilaian Siswa (all students across assigned classes have Nilai Harian & Nilai Tugas inputted)
 * - 50% weight: Input Tujuan Pembelajaran (every assigned class/mapel has at least 1 TP inputted)
 * Overall progress reaches 100% strictly when BOTH grading (all students) and TP (all classes) are 100%.
 */
export function computeTeacherTaskProgress(params: {
  mengajar?: MengajarAssignment[];
  fallbackKelasId?: string;
  fallbackMapelId?: string;
  allowEmptyFallbackAll?: boolean;
  kelasList: ProgressKelasRecord[];
  mapelList: ProgressMapelRecord[];
  siswaList: ProgressSiswaRecord[];
  ujianList: ProgressUjianRecord[];
  nilaiList: ProgressNilaiRecord[];
  tpList: ProgressTPRecord[];
}): TeacherTaskProgressSummary {
  const {
    mengajar,
    fallbackKelasId,
    fallbackMapelId,
    allowEmptyFallbackAll = true,
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList,
    tpList
  } = params;

  const assignments = resolveTeacherAssignments({
    mengajar,
    fallbackKelasId,
    fallbackMapelId,
    allowEmptyFallbackAll,
    kelasList,
    mapelList
  });

  if (assignments.length === 0) {
    return {
      overallPercent: 0,
      isAllComplete: false,
      hasAssignments: false,
      grading: {
        completedStudents: 0,
        totalStudents: 0,
        awaitingInputStudents: 0,
        notTestedStudents: 0,
        percent: 0,
        isComplete: false
      },
      tp: {
        completedTargets: 0,
        totalTargets: 0,
        totalTpEntries: 0,
        percent: 0,
        isComplete: false
      },
      assignments: []
    };
  }

  const kelasNameMap = new Map(kelasList.map((k) => [normalizeId(k.id), k.nama || k.id]));
  const mapelNameMap = new Map(mapelList.map((m) => [normalizeId(m.id), m.nama || m.id]));
  const ujianById = new Map(ujianList.map((u) => [normalizeId(u.id), u]));

  // Pre-index students by normalized kelasId
  const studentsByKelas = new Map<string, ProgressSiswaRecord[]>();
  for (const s of siswaList) {
    const kId = normalizeId(s.id_kelas);
    if (!kId) continue;
    const arr = studentsByKelas.get(kId) || [];
    arr.push(s);
    studentsByKelas.set(kId, arr);
  }

  // Pre-index nilai records by resolved student doc ID + exam mapelId
  const nilaiByStudentAndMapel = new Map<string, ProgressNilaiRecord[]>();
  for (const n of nilaiList) {
    const ujian = ujianById.get(normalizeId(n.id_ujian));
    if (!ujian) continue;
    const mapelId = normalizeId(ujian.id_mapel);
    if (!mapelId) continue;

    const student = findStudentByAnyId(siswaList, n.id_siswa);
    const resolvedStudentId = student ? normalizeId(student.id) : normalizeId(n.id_siswa);
    if (!resolvedStudentId) continue;

    const key = `${resolvedStudentId}::${mapelId}`;
    const arr = nilaiByStudentAndMapel.get(key) || [];
    arr.push(n);
    nilaiByStudentAndMapel.set(key, arr);
  }

  let totalStudents = 0;
  let completedStudents = 0;
  let totalAwaitingInput = 0;
  let totalNotTested = 0;

  let completedTpTargets = 0;
  let totalTpEntries = 0;

  const assignmentItems: AssignmentProgressItem[] = assignments.map(({ kelasId, mapelId }) => {
    const classStudents = studentsByKelas.get(kelasId) || [];
    let gradedCount = 0;
    let awaitingInputCount = 0;
    let notTestedCount = 0;
    const ungradedStudentNames: string[] = [];

    for (const s of classStudents) {
      const sKey = `${normalizeId(s.id)}::${mapelId}`;
      const rows = nilaiByStudentAndMapel.get(sKey) || [];
      if (rows.length === 0) {
        notTestedCount += 1;
        ungradedStudentNames.push(String(s.nama || s.username || s.id));
      } else if (rows.every((r) => isNilaiRowInputtedByTeacher(r))) {
        gradedCount += 1;
      } else {
        awaitingInputCount += 1;
        ungradedStudentNames.push(String(s.nama || s.username || s.id));
      }
    }

    ungradedStudentNames.sort((a, b) => a.localeCompare(b, 'id'));

    const matchingTps = tpList.filter((cp) => {
      const text = String(cp.capaian_pembelajaran || '').trim();
      if (!text) return false;
      const cpMapel = normalizeId(cp.id_mapel);
      const mapelMatches = cpMapel === mapelId || cpMapel.toUpperCase() === 'ALL';
      if (!mapelMatches) return false;
      return examMatchesClass(cp.id_kelas, kelasId);
    });

    const tpCount = matchingTps.length;
    const hasTp = tpCount > 0;
    const tpPercent = hasTp ? 100 : 0;
    const gradingPercent = computeSafePercent(gradedCount, classStudents.length);

    totalStudents += classStudents.length;
    completedStudents += gradedCount;
    totalAwaitingInput += awaitingInputCount;
    totalNotTested += notTestedCount;

    if (hasTp) completedTpTargets += 1;
    totalTpEntries += tpCount;

    const isGradingDone = classStudents.length > 0 && gradedCount === classStudents.length;

    return {
      key: `${kelasId}::${mapelId}`,
      kelasId,
      kelasNama: kelasNameMap.get(kelasId) || kelasId,
      mapelId,
      mapelNama: mapelNameMap.get(mapelId) || mapelId,
      totalStudents: classStudents.length,
      gradedStudents: gradedCount,
      awaitingInputStudents: awaitingInputCount,
      notTestedStudents: notTestedCount,
      ungradedStudentNames,
      gradingPercent,
      tpCount,
      hasTp,
      tpPercent,
      isComplete: isGradingDone && hasTp
    };
  });

  const totalTpTargets = assignmentItems.length;
  const gradingPercent = computeSafePercent(completedStudents, totalStudents);
  const tpPercent = computeSafePercent(completedTpTargets, totalTpTargets);

  const isGradingComplete = totalStudents > 0 && completedStudents === totalStudents;
  const isTpComplete = totalTpTargets > 0 && completedTpTargets === totalTpTargets;
  const isAllComplete = isGradingComplete && isTpComplete;

  const rawOverall = (gradingPercent + tpPercent) / 2;
  const overallPercent = isAllComplete
    ? 100
    : Math.min(99, Math.round(rawOverall));

  return {
    overallPercent,
    isAllComplete,
    hasAssignments: true,
    grading: {
      completedStudents,
      totalStudents,
      awaitingInputStudents: totalAwaitingInput,
      notTestedStudents: totalNotTested,
      percent: gradingPercent,
      isComplete: isGradingComplete
    },
    tp: {
      completedTargets: completedTpTargets,
      totalTargets: totalTpTargets,
      totalTpEntries,
      percent: tpPercent,
      isComplete: isTpComplete
    },
    assignments: assignmentItems
  };
}

/**
 * Computes task progress for every teacher in `guruList` for the Admin overview menu.
 * Teachers without any configured `mengajar` assignment are marked `hasAssignments: false` (0%)
 * rather than implicitly inheriting every class and subject in the school.
 */
export function computeAllTeachersTaskProgress(params: {
  guruList: ProgressGuruRecord[];
  kelasList: ProgressKelasRecord[];
  mapelList: ProgressMapelRecord[];
  siswaList: ProgressSiswaRecord[];
  ujianList: ProgressUjianRecord[];
  nilaiList: ProgressNilaiRecord[];
  tpList: ProgressTPRecord[];
}): AllTeachersProgressSummary {
  const { guruList, kelasList, mapelList, siswaList, ujianList, nilaiList, tpList } = params;

  const rows: TeacherProgressRow[] = guruList.map((guru) => {
    const summary = computeTeacherTaskProgress({
      mengajar: guru.mengajar,
      fallbackKelasId: guru.id_kelas,
      fallbackMapelId: guru.id_mapel,
      allowEmptyFallbackAll: false,
      kelasList,
      mapelList,
      siswaList,
      ujianList,
      nilaiList,
      tpList
    });

    const kelasLabels = Array.from(new Set(summary.assignments.map((a) => a.kelasNama)));
    const mapelLabels = Array.from(new Set(summary.assignments.map((a) => a.mapelNama)));

    return {
      guruId: normalizeId(guru.id),
      nama: String(guru.nama || guru.username || guru.id),
      username: String(guru.username ?? ''),
      nip: String(guru.nip ?? ''),
      kelasLabels,
      mapelLabels,
      summary
    };
  });

  rows.sort((a, b) => a.nama.localeCompare(b.nama, 'id'));

  const totalTeachers = rows.length;
  let completedTeachers = 0;
  let inProgressTeachers = 0;
  let notStartedTeachers = 0;
  let totalPercentSum = 0;

  for (const row of rows) {
    totalPercentSum += row.summary.overallPercent;
    if (row.summary.isAllComplete) {
      completedTeachers += 1;
    } else if (row.summary.overallPercent > 0) {
      inProgressTeachers += 1;
    } else {
      notStartedTeachers += 1;
    }
  }

  const averageOverallPercent =
    totalTeachers > 0 ? Math.round(totalPercentSum / totalTeachers) : 0;

  return {
    rows,
    totalTeachers,
    completedTeachers,
    inProgressTeachers,
    notStartedTeachers,
    averageOverallPercent
  };
}
