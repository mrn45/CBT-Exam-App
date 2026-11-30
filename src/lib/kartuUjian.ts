export type PaperSize = 'A4' | 'F4';

export interface PaperSpec {
  id: PaperSize;
  label: string;
  widthMm: number;
  heightMm: number;
  paddingMm: number;
  gapMm: number;
  cols: number;
  rows: number;
  cardsPerPage: number;
}

export const CARDS_PER_PAGE = 10;

export const PAPER_SPECS: Record<PaperSize, PaperSpec> = {
  A4: {
    id: 'A4',
    label: 'A4 (210 × 297 mm)',
    widthMm: 210,
    heightMm: 297,
    paddingMm: 6,
    gapMm: 3,
    cols: 2,
    rows: 5,
    cardsPerPage: CARDS_PER_PAGE
  },
  F4: {
    id: 'F4',
    label: 'F4 / Folio (215 × 330 mm)',
    widthMm: 215,
    heightMm: 330,
    paddingMm: 6,
    gapMm: 3.5,
    cols: 2,
    rows: 5,
    cardsPerPage: CARDS_PER_PAGE
  }
};

export interface KartuUjianSettings {
  header_kartu: string;
  kop_kartu: string;
  nama_sekolah: string;
  nama_ujian: string;
  jenis_ujian: string;
  tahun_pelajaran: string;
  ukuran_kertas: PaperSize;
  logo_kop: string;
  kota_tanggal: string;
  jabatan_ttd: string;
  nama_kepala_sekolah: string;
  nip_kepala_sekolah: string;
  ttd_kepala_sekolah: string;
}

export interface KartuStudentRecord {
  id: string;
  nama?: string;
  username?: string;
  password?: string;
  nis?: string;
  id_kelas?: string;
}

export const DEFAULT_KARTU_SETTINGS: KartuUjianSettings = {
  header_kartu: 'KARTU PESERTA UJIAN',
  kop_kartu: 'YAYASAN PENDIDIKAN ISLAM',
  nama_sekolah: 'SMP ISLAM ASSYAFIIYAH',
  nama_ujian: 'PENILAIAN AKHIR SEMESTER (PAS)',
  jenis_ujian: 'Berbasis Komputer (CBT)',
  tahun_pelajaran: '2025/2026',
  ukuran_kertas: 'A4',
  logo_kop: '',
  kota_tanggal: '',
  jabatan_ttd: 'Kepala Sekolah',
  nama_kepala_sekolah: '',
  nip_kepala_sekolah: '',
  ttd_kepala_sekolah: ''
};

export function getPaperSpec(size?: string | null): PaperSpec {
  if (size === 'F4') return PAPER_SPECS.F4;
  return PAPER_SPECS.A4;
}

export function mergeKartuSettings(
  saved?: Partial<KartuUjianSettings> | null,
  fallbackSchool?: { namaSekolah?: string; logo_instansi?: string } | null
): KartuUjianSettings {
  const rawSize = saved?.ukuran_kertas === 'F4' ? 'F4' : 'A4';
  return {
    ...DEFAULT_KARTU_SETTINGS,
    nama_sekolah:
      saved?.nama_sekolah !== undefined
        ? saved.nama_sekolah
        : fallbackSchool?.namaSekolah || DEFAULT_KARTU_SETTINGS.nama_sekolah,
    logo_kop:
      saved?.logo_kop !== undefined
        ? saved.logo_kop
        : fallbackSchool?.logo_instansi || '',
    ...(saved || {}),
    ukuran_kertas: rawSize
  };
}

/**
 * Splits a list of students into print sheets with strictly `perPage` (default 10) cards per sheet.
 */
export function paginateCards<T>(items: T[], perPage: number = CARDS_PER_PAGE): T[][] {
  const safePerPage = Math.max(1, Math.floor(perPage) || CARDS_PER_PAGE);
  if (!Array.isArray(items) || items.length === 0) return [];
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += safePerPage) {
    pages.push(items.slice(i, i + safePerPage));
  }
  return pages;
}

/**
 * Filters students for printing by class ID, search keyword (nama, username, nis), and optional selected IDs.
 */
export function filterStudentsForCards<T extends KartuStudentRecord>(params: {
  students: T[];
  kelasId?: string;
  search?: string;
  selectedIds?: Set<string> | null;
}): T[] {
  const { students, kelasId = '', search = '', selectedIds = null } = params;
  const q = search.trim().toLowerCase();

  return students
    .filter(s => {
      if (kelasId && s.id_kelas !== kelasId) return false;
      if (selectedIds && !selectedIds.has(s.id)) return false;
      if (q) {
        const nama = String(s.nama || '').toLowerCase();
        const username = String(s.username || '').toLowerCase();
        const nis = String(s.nis || '').toLowerCase();
        if (!nama.includes(q) && !username.includes(q) && !nis.includes(q)) {
          return false;
        }
      }
      return true;
    })
    .sort((a, b) => String(a.nama || '').localeCompare(String(b.nama || ''), 'id'));
}

/**
 * Validates that a base64 image data URL stays comfortably within Firestore document size limits.
 */
export function isImageDataUrlWithinLimit(dataUrl: string, maxBytes: number = 300_000): boolean {
  if (!dataUrl) return true;
  return dataUrl.length <= maxBytes;
}
