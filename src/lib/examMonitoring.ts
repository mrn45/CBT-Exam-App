import { DashboardStats } from '../types';
import { isCheatingStatus } from './examSecurity';

export interface SiswaRecord {
  id: string;
  nama?: string;
  username?: string | number;
  nis?: string | number;
  id_kelas?: string | number;
}

export interface UjianRecord {
  id: string;
  judul?: string;
  id_kelas?: string | number;
  id_mapel?: string | number;
  status?: string;
  jml_soal?: number;
  jml_essay?: number;
}

export interface ProgresRecord {
  id?: string;
  id_ujian?: string | number;
  id_siswa?: string | number;
  status?: string;
  terjawab?: number;
  total_soal?: number;
  pelanggaran?: number;
  terindikasi_curang?: boolean;
  alasan_pelanggaran?: string;
  jawaban_sementara?: Record<string, string>;
  force_submit?: boolean;
  dipaksa_selesai?: boolean;
  updatedAt?: number;
}

export interface NilaiRecord {
  id?: string;
  id_ujian?: string | number;
  id_siswa?: string | number;
  nilai_asli?: number;
  nilai_katrol?: number;
  status?: string;
  dipaksa_selesai?: boolean;
  terindikasi_curang?: boolean;
  pelanggaran?: number;
  alasan_pelanggaran?: string;
  createdAt?: number;
}

export interface LogAktivitasRecord {
  id?: string;
  id_user?: string | number;
  nama_user?: string;
  role?: string;
  aktivitas?: string;
  timestamp?: number;
}

export interface KelasRecord {
  id: string;
  nama?: string;
}

/**
 * Deterministic Firestore document ID for a student's progress on a specific exam.
 * Prevents duplicate progress documents when starting or auto-healing a session.
 */
export function makeProgresDocId(idUjian: string | number, idSiswa: string | number): string {
  const cleanUjian = String(idUjian ?? '').trim().replace(/\//g, '_');
  const cleanSiswa = String(idSiswa ?? '').trim().replace(/\//g, '_');
  return `${cleanUjian}_${cleanSiswa}`;
}

/**
 * Normalizes an identifier to a trimmed string for consistent cross-collection comparisons.
 */
export function normalizeId(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).trim();
}

/**
 * Builds a lookup map from any known student identifier (doc id, username, nis)
 * to the canonical student document ID.
 */
export function buildStudentIdLookup(siswaList: SiswaRecord[]): Map<string, string> {
  const lookup = new Map<string, string>();
  for (const s of siswaList) {
    const canonicalId = normalizeId(s.id);
    if (!canonicalId) continue;
    lookup.set(canonicalId, canonicalId);
    const username = normalizeId(s.username);
    if (username && !lookup.has(username)) lookup.set(username, canonicalId);
    const nis = normalizeId(s.nis);
    if (nis && !lookup.has(nis)) lookup.set(nis, canonicalId);
  }
  return lookup;
}

/**
 * Finds the matching student record for a raw id_siswa/id_user value.
 */
export function findStudentByAnyId<T extends SiswaRecord>(
  siswaList: T[],
  rawId: unknown
): T | undefined {
  const target = normalizeId(rawId);
  if (!target) return undefined;
  return siswaList.find(
    (s) =>
      normalizeId(s.id) === target ||
      normalizeId(s.username) === target ||
      normalizeId(s.nis) === target
  );
}

/**
 * Computes real-time Admin Dashboard statistics, accurately tracking logged-in,
 * not-yet-logged-in, in-progress, and finished students across active exams.
 */
export function computeDashboardStats(params: {
  guru: any[];
  siswa: SiswaRecord[];
  mapel: any[];
  kelas: KelasRecord[];
  ujian: UjianRecord[];
  nilai: NilaiRecord[];
  progres: ProgresRecord[];
  logs: LogAktivitasRecord[];
  now?: number;
}): DashboardStats {
  const { guru, siswa, mapel, kelas, ujian, nilai, progres, logs } = params;
  const nowMs = params.now ?? Date.now();

  const studentLookup = buildStudentIdLookup(siswa);
  const resolveStudentId = (raw: unknown): string => {
    const norm = normalizeId(raw);
    return studentLookup.get(norm) || norm;
  };

  const activeUjian = ujian.filter((u) => normalizeId(u.status) === 'Aktif');
  const activeUjianIds = new Set(activeUjian.map((u) => normalizeId(u.id)));
  const hasActiveUjian = activeUjian.length > 0;

  const targetedSiswa = hasActiveUjian
    ? siswa.filter((s) =>
        activeUjian.some(
          (u) =>
            normalizeId(u.id_kelas) === 'ALL' ||
            normalizeId(u.id_kelas) === normalizeId(s.id_kelas)
        )
      )
    : siswa;
  const targetedSiswaIds = new Set(targetedSiswa.map((s) => normalizeId(s.id)));

  const relevantProgres = hasActiveUjian
    ? progres.filter((p) => activeUjianIds.has(normalizeId(p.id_ujian)))
    : progres;
  const relevantNilai = hasActiveUjian
    ? nilai.filter((n) => activeUjianIds.has(normalizeId(n.id_ujian)))
    : nilai;

  const selesaiSet = new Set<string>();
  const mengerjakanSet = new Set<string>();
  const anyExamActivitySet = new Set<string>();

  for (const n of relevantNilai) {
    const sid = resolveStudentId(n.id_siswa);
    if (targetedSiswaIds.has(sid)) {
      selesaiSet.add(sid);
      anyExamActivitySet.add(sid);
    }
  }

  for (const p of relevantProgres) {
    const sid = resolveStudentId(p.id_siswa);
    if (!targetedSiswaIds.has(sid)) continue;
    anyExamActivitySet.add(sid);
    const statusLower = normalizeId(p.status).toLowerCase();
    if (isCheatingStatus(p) || statusLower === 'selesai' || statusLower === 'dipaksa selesai' || p.dipaksa_selesai) {
      selesaiSet.add(sid);
    } else if (statusLower.includes('mengerjakan') && !selesaiSet.has(sid)) {
      mengerjakanSet.add(sid);
    }
  }

  // Ensure students who finished are not double-counted as currently working
  for (const sid of selesaiSet) {
    mengerjakanSet.delete(sid);
  }

  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();

  // Also map normalized student names for legacy logs where id_user might differ
  const nameToStudentId = new Map<string, string>();
  for (const s of targetedSiswa) {
    const nm = normalizeId(s.nama).toLowerCase();
    if (nm && !nameToStudentId.has(nm)) {
      nameToStudentId.set(nm, normalizeId(s.id));
    }
  }

  const loggedInTodaySet = new Set<string>();
  for (const l of logs) {
    if (normalizeId(l.role) !== 'Siswa') continue;
    if (typeof l.timestamp === 'number' && l.timestamp < todayStartMs) continue;
    let sid = resolveStudentId(l.id_user);
    if (!targetedSiswaIds.has(sid) && l.nama_user) {
      const byName = nameToStudentId.get(normalizeId(l.nama_user).toLowerCase());
      if (byName) sid = byName;
    }
    if (targetedSiswaIds.has(sid)) {
      loggedInTodaySet.add(sid);
    }
  }

  const telahLoginSet = new Set<string>([
    ...loggedInTodaySet,
    ...anyExamActivitySet
  ]);

  const telahLoginCount = [...targetedSiswaIds].filter((id) => telahLoginSet.has(id)).length;
  const belumLoginCount = Math.max(0, targetedSiswaIds.size - telahLoginCount);

  // Class performance trend (average score per class)
  const perfMap: Record<string, { total: number; count: number }> = {};
  for (const n of nilai) {
    const s = findStudentByAnyId(siswa, n.id_siswa);
    if (s && s.id_kelas !== undefined && s.id_kelas !== null && normalizeId(s.id_kelas) !== '') {
      const kId = normalizeId(s.id_kelas);
      const kName =
        kId === 'ALL'
          ? 'Semua'
          : kelas.find((k) => normalizeId(k.id) === kId)?.nama || kId;
      if (!perfMap[kName]) perfMap[kName] = { total: 0, count: 0 };
      const score = Number(n.nilai_katrol) || Number(n.nilai_asli) || 0;
      perfMap[kName].total += score;
      perfMap[kName].count += 1;
    }
  }

  const kelas_performance = Object.keys(perfMap)
    .map((kName) => ({
      name: kName,
      average: Math.round(perfMap[kName].total / perfMap[kName].count)
    }))
    .sort((a, b) => b.average - a.average);

  return {
    guru: guru.length,
    siswa: siswa.length,
    mapel: mapel.length,
    kelas: kelas.length,
    ujian: ujian.length,
    siswa_login: telahLoginCount,
    siswa_belum_login: belumLoginCount,
    siswa_selesai: selesaiSet.size,
    siswa_mengerjakan: mengerjakanSet.size,
    kelas_performance
  };
}

function scoreProgresPriority(row: ProgresRecord): number {
  let score = 0;
  const st = normalizeId(row.status).toLowerCase();
  if (isCheatingStatus(row)) score += 10000;
  if (st === 'dipaksa selesai' || row.dipaksa_selesai) score += 6000;
  else if (st === 'selesai') score += 5000;
  score += (Number(row.terjawab) || 0) * 10;
  score += Number(row.pelanggaran) || 0;
  return score;
}

/**
 * Deduplicates monitor rows per (id_ujian, id_siswa) so a student never appears twice
 * if both a legacy random-ID progress doc and a deterministic-ID progress doc exist,
 * reconciles stale in-progress rows with finalized `nilai` records,
 * and synthesizes missing monitor rows for any student who already has a `nilai` record
 * without a corresponding `progres` doc.
 */
export function buildMonitorRows(params: {
  progresList: ProgresRecord[];
  nilaiList?: NilaiRecord[];
  ujianList?: UjianRecord[];
}): ProgresRecord[] {
  const { progresList, nilaiList = [], ujianList = [] } = params;
  const byKey = new Map<string, ProgresRecord>();

  for (const row of progresList) {
    const key = `${normalizeId(row.id_ujian)}::${normalizeId(row.id_siswa)}`;
    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, row);
    } else if (scoreProgresPriority(row) > scoreProgresPriority(existing)) {
      byKey.set(key, row);
    }
  }

  for (const n of nilaiList) {
    const uId = normalizeId(n.id_ujian);
    const sId = normalizeId(n.id_siswa);
    if (!uId || !sId) continue;
    const key = `${uId}::${sId}`;
    const nilaiStatus = isCheatingStatus(n)
      ? 'Terindikasi Curang'
      : n.dipaksa_selesai || normalizeId(n.status).toLowerCase() === 'dipaksa selesai'
        ? 'Dipaksa Selesai'
        : n.status || 'Selesai';

    const existing = byKey.get(key);
    if (!existing) {
      const u = ujianList.find((x) => normalizeId(x.id) === uId);
      const totalSoal = u ? (Number(u.jml_soal) || 0) + (Number(u.jml_essay) || 0) : 0;
      byKey.set(key, {
        id: `nilai_${n.id || key}`,
        id_ujian: uId,
        id_siswa: sId,
        status: nilaiStatus,
        dipaksa_selesai: nilaiStatus === 'Dipaksa Selesai',
        terjawab: totalSoal,
        total_soal: totalSoal,
        pelanggaran: Number(n.pelanggaran) || 0,
        terindikasi_curang: Boolean(n.terindikasi_curang || isCheatingStatus(n)),
        alasan_pelanggaran: n.alasan_pelanggaran || ''
      });
    } else {
      const existingLower = normalizeId(existing.status).toLowerCase();
      if (!isCheatingStatus(existing) && existingLower.includes('mengerjakan')) {
        byKey.set(key, {
          ...existing,
          status: nilaiStatus,
          dipaksa_selesai: Boolean(existing.dipaksa_selesai || nilaiStatus === 'Dipaksa Selesai'),
          terindikasi_curang: Boolean(existing.terindikasi_curang || isCheatingStatus(n))
        });
      }
    }
  }

  return Array.from(byKey.values());
}

export interface AttendanceBreakdown {
  sudahLoginBelumMulai: SiswaRecord[];
  belumLogin: SiswaRecord[];
}

/**
 * Computes which scoped students have logged in today without starting an active exam yet,
 * and which scoped students have not logged in yet.
 */
export function computeMonitorAttendance(params: {
  siswaList: SiswaRecord[];
  ujianList: UjianRecord[];
  progresRows: ProgresRecord[];
  logs: LogAktivitasRecord[];
  filterKelas?: string;
  filterMapel?: string;
  allowedKelas?: string[] | null; // null = unrestricted (Admin / ALL)
  allowedMapel?: string[] | null; // null = unrestricted (Admin / ALL)
  now?: number;
}): AttendanceBreakdown {
  const {
    siswaList,
    ujianList,
    progresRows,
    logs,
    filterKelas = '',
    filterMapel = '',
    allowedKelas = null,
    allowedMapel = null
  } = params;
  const nowMs = params.now ?? Date.now();

  const activeUjian = ujianList.filter((u) => {
    if (normalizeId(u.status) !== 'Aktif') return false;
    if (filterMapel && normalizeId(u.id_mapel) !== normalizeId(filterMapel)) return false;
    if (allowedMapel && !allowedMapel.includes(normalizeId(u.id_mapel))) return false;
    return true;
  });

  const activeUjianIds = new Set(activeUjian.map((u) => normalizeId(u.id)));
  const scopedSiswa = siswaList.filter((s) => {
    const kId = normalizeId(s.id_kelas);
    if (filterKelas && kId !== normalizeId(filterKelas)) return false;
    if (allowedKelas && !allowedKelas.includes(kId)) return false;
    if (activeUjian.length > 0) {
      const targeted = activeUjian.some(
        (u) => normalizeId(u.id_kelas) === 'ALL' || normalizeId(u.id_kelas) === kId
      );
      if (!targeted) return false;
    }
    return true;
  });

  const studentLookup = buildStudentIdLookup(siswaList);
  const resolveId = (raw: unknown): string => {
    const norm = normalizeId(raw);
    return studentLookup.get(norm) || norm;
  };

  const inMonitorIds = new Set<string>();
  for (const row of progresRows) {
    if (activeUjian.length > 0 && !activeUjianIds.has(normalizeId(row.id_ujian))) continue;
    inMonitorIds.add(resolveId(row.id_siswa));
  }

  const todayStart = new Date(nowMs);
  todayStart.setHours(0, 0, 0, 0);
  const todayStartMs = todayStart.getTime();

  const nameToId = new Map<string, string>();
  for (const s of scopedSiswa) {
    const nm = normalizeId(s.nama).toLowerCase();
    if (nm && !nameToId.has(nm)) nameToId.set(nm, normalizeId(s.id));
  }

  const loggedInTodayIds = new Set<string>();
  for (const l of logs) {
    if (normalizeId(l.role) !== 'Siswa') continue;
    if (typeof l.timestamp === 'number' && l.timestamp < todayStartMs) continue;
    let sid = resolveId(l.id_user);
    if (!scopedSiswa.some((s) => normalizeId(s.id) === sid) && l.nama_user) {
      const byName = nameToId.get(normalizeId(l.nama_user).toLowerCase());
      if (byName) sid = byName;
    }
    if (sid) loggedInTodayIds.add(sid);
  }

  const sudahLoginBelumMulai: SiswaRecord[] = [];
  const belumLogin: SiswaRecord[] = [];

  for (const s of scopedSiswa) {
    const sid = normalizeId(s.id);
    if (inMonitorIds.has(sid)) continue;
    if (loggedInTodayIds.has(sid)) {
      sudahLoginBelumMulai.push(s);
    } else {
      belumLogin.push(s);
    }
  }

  const byName = (a: SiswaRecord, b: SiswaRecord) =>
    normalizeId(a.nama).localeCompare(normalizeId(b.nama), 'id');

  return {
    sudahLoginBelumMulai: sudahLoginBelumMulai.sort(byName),
    belumLogin: belumLogin.sort(byName)
  };
}
