import { MengajarAssignment } from '../types';
import { JenisSoal, formatAnswerOptions, getQuestionType, parseAnswerOptions } from './questionTypes';
import { examMatchesClass, isExamMultiClass, parseExamClassIds } from './examClasses';

export interface PreviewKelas {
  id: string;
  nama?: string;
  tingkat?: string;
}

export interface PreviewMapel {
  id: string;
  nama?: string;
  kategori?: string;
}

export interface PreviewUjian {
  id: string;
  judul?: string;
  id_mapel?: string;
  id_kelas?: string;
  status?: string;
  durasi?: number;
  durasi_menit?: number;
  waktu_mulai?: string;
  jml_soal?: number | string;
  jml_essay?: number | string;
  jml_opsi?: number | string;
  nilai_kkm?: number | string;
  file_pdf?: string;
  link_soal_kelas?: Record<string, string>;
  kunci_jawaban?: Record<string, string>;
  bobot_jawaban?: Record<string, number>;
  jenis_soal?: Record<string, JenisSoal>;
  kunci_jawaban_kelas?: Record<string, Record<string, string>>;
  bobot_jawaban_kelas?: Record<string, Record<string, number>>;
  jenis_soal_kelas?: Record<string, Record<string, JenisSoal>>;
  materi_soal?: Record<string, string>;
  materi_soal_kelas?: Record<string, Record<string, string>>;
}

export interface ResolvedPdfInfo {
  rawUrl: string;
  embedUrl: string;
  source: 'kelas' | 'umum' | 'none';
}

export interface PreviewQuestionItem {
  nomor: number;
  jenisSoal: JenisSoal;
  kunci: string;
  bobot: number;
  materi: string;
  opsiList: string[];
}

/**
 * Checks if a teacher's `mengajar` assignments cover a specific (kelasId, mapelId) combination.
 * An empty/undefined `mengajar` list means unrestricted access (e.g. Admin or all-access proctor).
 */
export function doesTeacherTeach(
  mengajar: MengajarAssignment[] | undefined,
  kelasId?: string,
  mapelId?: string
): boolean {
  if (!mengajar || !Array.isArray(mengajar) || mengajar.length === 0) {
    return true;
  }

  return mengajar.some(m => {
    const classMatch =
      !kelasId ||
      kelasId === 'ALL' ||
      !m.id_kelas ||
      m.id_kelas === 'ALL' ||
      m.id_kelas === kelasId;
    const mapelMatch =
      !mapelId ||
      mapelId === 'ALL' ||
      !m.id_mapel ||
      m.id_mapel === 'ALL' ||
      m.id_mapel === mapelId;
    return classMatch && mapelMatch;
  });
}

/**
 * Returns classes that the teacher is assigned to teach.
 */
export function getTeacherTaughtClasses<T extends PreviewKelas>(
  kelasList: T[],
  mengajar?: MengajarAssignment[]
): T[] {
  if (!mengajar || mengajar.length === 0) return kelasList;
  const hasAll = mengajar.some(m => !m.id_kelas || m.id_kelas === 'ALL');
  if (hasAll) return kelasList;
  const allowed = new Set(mengajar.map(m => m.id_kelas).filter(Boolean));
  return kelasList.filter(k => allowed.has(k.id));
}

/**
 * Returns subjects (mapel) taught by the teacher, optionally narrowed to a selected class.
 */
export function getTeacherTaughtMapel<T extends PreviewMapel>(
  mapelList: T[],
  mengajar?: MengajarAssignment[],
  selectedKelasId?: string
): T[] {
  if (!mengajar || mengajar.length === 0) return mapelList;
  const matchingAssignments = selectedKelasId
    ? mengajar.filter(m => !m.id_kelas || m.id_kelas === 'ALL' || m.id_kelas === selectedKelasId)
    : mengajar;

  if (matchingAssignments.length === 0) return [];
  if (matchingAssignments.some(m => !m.id_mapel || m.id_mapel === 'ALL')) {
    return mapelList;
  }

  const allowedMapel = new Set(matchingAssignments.map(m => m.id_mapel).filter(Boolean));
  return mapelList.filter(m => allowedMapel.has(m.id));
}

/**
 * Converts a PDF URL or Google Drive share link / file ID into an iframe-embeddable preview URL.
 */
export function toPdfEmbedUrl(rawUrl?: string | null): string {
  const trimmed = String(rawUrl || '').trim();
  if (!trimmed) return '';

  if (trimmed.startsWith('data:application/pdf')) {
    return trimmed;
  }

  if (trimmed.includes('drive.google.com')) {
    const fileMatch = trimmed.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
    if (fileMatch && fileMatch[1]) {
      return `https://drive.google.com/file/d/${fileMatch[1]}/preview`;
    }
    const queryMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
    if (queryMatch && queryMatch[1]) {
      return `https://drive.google.com/file/d/${queryMatch[1]}/preview`;
    }
    return trimmed;
  }

  // Bare Google Drive file ID (no protocol, no slash, 20+ base64url chars)
  if (!trimmed.includes('://') && !trimmed.includes('/') && /^[a-zA-Z0-9_-]{20,}$/.test(trimmed)) {
    return `https://drive.google.com/file/d/${trimmed}/preview`;
  }

  return trimmed;
}

/**
 * Resolves which PDF naskah applies to an exam for a specific class.
 */
export function resolveExamPdfUrl(
  ujian: PreviewUjian | null | undefined,
  kelasId?: string
): ResolvedPdfInfo {
  if (!ujian) {
    return { rawUrl: '', embedUrl: '', source: 'none' };
  }

  if (kelasId && ujian.link_soal_kelas && ujian.link_soal_kelas[kelasId]?.trim()) {
    const raw = ujian.link_soal_kelas[kelasId].trim();
    return {
      rawUrl: raw,
      embedUrl: toPdfEmbedUrl(raw),
      source: 'kelas'
    };
  }

  if (ujian.file_pdf && String(ujian.file_pdf).trim()) {
    const raw = String(ujian.file_pdf).trim();
    return {
      rawUrl: raw,
      embedUrl: toPdfEmbedUrl(raw),
      source: 'umum'
    };
  }

  // If exam is ALL and no specific class was chosen yet, pick the first available class link
  if (!kelasId && ujian.link_soal_kelas) {
    const firstKey = Object.keys(ujian.link_soal_kelas).find(k => ujian.link_soal_kelas?.[k]?.trim());
    if (firstKey) {
      const raw = ujian.link_soal_kelas[firstKey].trim();
      return {
        rawUrl: raw,
        embedUrl: toPdfEmbedUrl(raw),
        source: 'kelas'
      };
    }
  }

  return { rawUrl: '', embedUrl: '', source: 'none' };
}

/**
 * Filters exams visible to a teacher in Preview Soal based on their taught subjects/classes
 * and the currently selected class, mapel, and search query.
 */
export function filterPreviewExams<T extends PreviewUjian>(params: {
  ujianList: T[];
  mengajar?: MengajarAssignment[];
  selectedKelasId?: string;
  selectedMapelId?: string;
  search?: string;
}): T[] {
  const { ujianList, mengajar, selectedKelasId = '', selectedMapelId = '', search = '' } = params;
  const q = search.trim().toLowerCase();

  return ujianList.filter(u => {
    const examKelas = u.id_kelas || '';
    const examMapel = u.id_mapel || '';

    // 1. Teacher scope check (subject + class pair)
    if (selectedKelasId) {
      // Must teach this exam's subject in the selected class
      if (!doesTeacherTeach(mengajar, selectedKelasId, examMapel)) {
        return false;
      }
      // Exam must target ALL classes or include the selected class
      if (examKelas && !examMatchesClass(examKelas, selectedKelasId)) {
        return false;
      }
    } else {
      // No specific class selected yet: exam must match at least one of teacher's assignments
      const examClassIds = parseExamClassIds(examKelas);
      const matchesTeacher =
        examClassIds.length === 0
          ? doesTeacherTeach(mengajar, 'ALL', examMapel)
          : examClassIds.some((kId) => doesTeacherTeach(mengajar, kId, examMapel));
      if (!matchesTeacher) {
        return false;
      }
    }

    // 2. Explicit mapel filter
    if (selectedMapelId && examMapel !== selectedMapelId) {
      return false;
    }

    // 3. Search by judul or tagged materi
    if (q) {
      const judulMatch = String(u.judul || '').toLowerCase().includes(q);
      const materiValues = [
        ...Object.values(u.materi_soal || {}),
        ...(selectedKelasId && u.materi_soal_kelas?.[selectedKelasId]
          ? Object.values(u.materi_soal_kelas[selectedKelasId])
          : [])
      ];
      const materiMatch = materiValues.some(m => String(m || '').toLowerCase().includes(q));
      if (!judulMatch && !materiMatch) return false;
    }

    return true;
  });
}

/**
 * Builds per-question preview items (number, type PG/PG Kompleks, key, weight, materi)
 * for an exam and selected class.
 */
export function buildQuestionPreviewItems(
  ujian: PreviewUjian | null | undefined,
  kelasId?: string
): { items: PreviewQuestionItem[]; materiList: string[] } {
  if (!ujian) return { items: [], materiList: [] };

  const jmlSoal = Number(ujian.jml_soal) || 0;
  const opsiList = Number(ujian.jml_opsi) === 5 ? ['A', 'B', 'C', 'D', 'E'] : ['A', 'B', 'C', 'D'];
  const singleExamKelas = !isExamMultiClass(ujian.id_kelas) ? parseExamClassIds(ujian.id_kelas)[0] : undefined;
  const effectiveKelas = kelasId || singleExamKelas;

  const kunciMap =
    isExamMultiClass(ujian.id_kelas) && effectiveKelas && ujian.kunci_jawaban_kelas?.[effectiveKelas]
      ? ujian.kunci_jawaban_kelas[effectiveKelas]
      : ujian.kunci_jawaban || {};

  const bobotMap =
    isExamMultiClass(ujian.id_kelas) && effectiveKelas && ujian.bobot_jawaban_kelas?.[effectiveKelas]
      ? ujian.bobot_jawaban_kelas[effectiveKelas]
      : ujian.bobot_jawaban || {};

  const items: PreviewQuestionItem[] = [];
  const materiSet = new Set<string>();

  for (let no = 1; no <= jmlSoal; no++) {
    const keyStr = String(no);
    const jenisSoal = getQuestionType(ujian, no, effectiveKelas);
    const kunci = formatAnswerOptions(parseAnswerOptions(kunciMap[keyStr]));
    const bobot = Number(bobotMap[keyStr]) || 1;

    let materi = '';
    if (isExamMultiClass(ujian.id_kelas) && effectiveKelas && ujian.materi_soal_kelas?.[effectiveKelas]?.[keyStr]?.trim()) {
      materi = ujian.materi_soal_kelas[effectiveKelas][keyStr].trim();
    } else if (ujian.materi_soal?.[keyStr]?.trim()) {
      materi = ujian.materi_soal[keyStr].trim();
    } else {
      materi = (ujian.judul || '').trim() || 'Materi Umum';
    }

    materiSet.add(materi);
    items.push({
      nomor: no,
      jenisSoal,
      kunci,
      bobot,
      materi,
      opsiList
    });
  }

  return {
    items,
    materiList: Array.from(materiSet)
  };
}
