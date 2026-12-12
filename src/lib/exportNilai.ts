import { findStudentByAnyId, normalizeId, SiswaRecord } from './examMonitoring';

export interface KelasExportRecord {
  id: string;
  nama?: string;
}

export interface UjianExportRecord {
  id: string;
  judul?: string;
  id_mapel?: string;
}

export interface MapelExportRecord {
  id: string;
  nama?: string;
}

export interface NilaiExportRow {
  id_siswa?: string | number;
  id_kelas?: string | number;
  id_ujian?: string | number;
  nilai_asli?: number | string | null;
  nilai_harian?: number | string | null;
  nilai_tugas?: number | string | null;
  nilai_katrol?: number | string | null;
  status?: string;
  status_koreksi?: string;
}

export const NILAI_AKHIR_EXPORT_HEADERS = [
  'id_siswa',
  'nama_siswa',
  'id_kelas',
  'nama_kelas',
  'id_ujian',
  'judul_ujian',
  'nama_mapel',
  'nilai_asli',
  'nilai_harian',
  'nilai_tugas',
  'nilai_katrol',
  'status',
  'status_koreksi',
] as const;

export function escapeCsvCell(value: unknown): string {
  const str = value === null || value === undefined ? '' : String(value);
  return `"${str.replace(/"/g, '""')}"`;
}

export function resolveStudentClassIdentity(params: {
  student?: SiswaRecord;
  rowKelasId?: string | number;
  kelasList: KelasExportRecord[];
}): { id_kelas: string; nama_kelas: string } {
  const rawKelas = normalizeId(params.student?.id_kelas ?? params.rowKelasId);
  if (!rawKelas) {
    return { id_kelas: '', nama_kelas: '' };
  }

  const matchedKelas = params.kelasList.find(
    (k) => normalizeId(k.id) === rawKelas || normalizeId(k.nama) === rawKelas
  );

  return {
    id_kelas: matchedKelas?.id ? normalizeId(matchedKelas.id) : rawKelas,
    nama_kelas: matchedKelas?.nama ? String(matchedKelas.nama).trim() : rawKelas,
  };
}

export function buildNilaiExportRows(params: {
  rows: NilaiExportRow[];
  siswaList: SiswaRecord[];
  kelasList: KelasExportRecord[];
  ujianList: UjianExportRecord[];
  mapelList: MapelExportRecord[];
}): string[][] {
  const { rows, siswaList, kelasList, ujianList, mapelList } = params;

  return rows.map((row) => {
    const student = findStudentByAnyId(siswaList, row.id_siswa);
    const studentName = student?.nama || normalizeId(row.id_siswa);
    const { id_kelas, nama_kelas } = resolveStudentClassIdentity({
      student,
      rowKelasId: row.id_kelas,
      kelasList,
    });

    const rowUjianId = normalizeId(row.id_ujian);
    const exam = ujianList.find((u) => normalizeId(u.id) === rowUjianId);
    const examTitle = exam?.judul || rowUjianId;

    const mapelId = normalizeId(exam?.id_mapel);
    const mapel = mapelId ? mapelList.find((m) => normalizeId(m.id) === mapelId) : undefined;
    const mapelName = mapel?.nama || mapelId;

    return [
      normalizeId(row.id_siswa),
      studentName,
      id_kelas,
      nama_kelas,
      rowUjianId,
      examTitle,
      mapelName,
      row.nilai_asli !== undefined && row.nilai_asli !== null ? String(row.nilai_asli) : '',
      row.nilai_harian !== undefined && row.nilai_harian !== null ? String(row.nilai_harian) : '',
      row.nilai_tugas !== undefined && row.nilai_tugas !== null ? String(row.nilai_tugas) : '',
      row.nilai_katrol !== undefined && row.nilai_katrol !== null ? String(row.nilai_katrol) : '',
      row.status || '',
      row.status_koreksi || '',
    ];
  });
}

export function buildNilaiExportCsv(params: {
  rows: NilaiExportRow[];
  siswaList: SiswaRecord[];
  kelasList: KelasExportRecord[];
  ujianList: UjianExportRecord[];
  mapelList: MapelExportRecord[];
}): string {
  const dataRows = buildNilaiExportRows(params);
  const lines = [
    NILAI_AKHIR_EXPORT_HEADERS.join(','),
    ...dataRows.map((cols) => cols.map(escapeCsvCell).join(',')),
  ];
  return lines.join('\n') + '\n';
}
