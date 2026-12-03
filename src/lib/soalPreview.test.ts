import test from 'node:test';
import assert from 'node:assert/strict';
import {
  doesTeacherTeach,
  getTeacherTaughtClasses,
  getTeacherTaughtMapel,
  toPdfEmbedUrl,
  resolveExamPdfUrl,
  filterPreviewExams,
  buildQuestionPreviewItems
} from './soalPreview';

test('teacher class and subject scoping strictly honors mengajar pairs', () => {
  const mengajar = [
    { id_kelas: 'K7', id_mapel: 'M_INFO' },
    { id_kelas: 'K8', id_mapel: 'M_PRAKARYA' }
  ];
  const kelasList = [
    { id: 'K7', nama: 'VII' },
    { id: 'K8', nama: 'VIII' },
    { id: 'K9', nama: 'IX' }
  ];
  const mapelList = [
    { id: 'M_INFO', nama: 'INFORMATIKA' },
    { id: 'M_PRAKARYA', nama: 'PRAKARYA' },
    { id: 'M_IPA', nama: 'IPA' }
  ];

  assert.equal(doesTeacherTeach(mengajar, 'K7', 'M_INFO'), true);
  assert.equal(doesTeacherTeach(mengajar, 'K7', 'M_PRAKARYA'), false);
  assert.equal(doesTeacherTeach(mengajar, 'K9', 'M_INFO'), false);

  assert.deepEqual(
    getTeacherTaughtClasses(kelasList, mengajar).map(k => k.id),
    ['K7', 'K8']
  );
  assert.deepEqual(
    getTeacherTaughtMapel(mapelList, mengajar, 'K7').map(m => m.id),
    ['M_INFO']
  );
  assert.deepEqual(
    getTeacherTaughtMapel(mapelList, mengajar, 'K8').map(m => m.id),
    ['M_PRAKARYA']
  );
});

test('toPdfEmbedUrl normalizes Google Drive links, bare IDs, and direct URLs', () => {
  assert.equal(
    toPdfEmbedUrl('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/view?usp=sharing'),
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/preview'
  );
  assert.equal(
    toPdfEmbedUrl('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOpQrStUvWx'),
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/preview'
  );
  assert.equal(
    toPdfEmbedUrl('1AbCdEfGhIjKlMnOpQrStUvWx'),
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWx/preview'
  );
  assert.equal(
    toPdfEmbedUrl('https://example.com/naskah.pdf'),
    'https://example.com/naskah.pdf'
  );
  assert.equal(toPdfEmbedUrl(''), '');
});

test('resolveExamPdfUrl picks class-specific link first then falls back to file_pdf', () => {
  const exam = {
    id: 'U1',
    id_kelas: 'ALL',
    file_pdf: 'https://example.com/umum.pdf',
    link_soal_kelas: {
      K7: 'https://drive.google.com/file/d/1Kelas7FileId1234567890/view'
    }
  };

  const forK7 = resolveExamPdfUrl(exam, 'K7');
  assert.equal(forK7.source, 'kelas');
  assert.equal(forK7.embedUrl, 'https://drive.google.com/file/d/1Kelas7FileId1234567890/preview');

  const forK8 = resolveExamPdfUrl(exam, 'K8');
  assert.equal(forK8.source, 'umum');
  assert.equal(forK8.embedUrl, 'https://example.com/umum.pdf');
});

test('filterPreviewExams scopes exams to taught subjects and selected class', () => {
  const mengajar = [{ id_kelas: 'K7', id_mapel: 'M_INFO' }];
  const ujianList = [
    { id: 'U1', judul: 'UTS Informatika', id_mapel: 'M_INFO', id_kelas: 'ALL' },
    { id: 'U2', judul: 'PH Informatika VII', id_mapel: 'M_INFO', id_kelas: 'K7' },
    { id: 'U3', judul: 'PH Informatika VIII', id_mapel: 'M_INFO', id_kelas: 'K8' },
    { id: 'U4', judul: 'UTS Prakarya', id_mapel: 'M_PRAKARYA', id_kelas: 'K7' }
  ];

  const forK7 = filterPreviewExams({ ujianList, mengajar, selectedKelasId: 'K7' });
  assert.deepEqual(forK7.map(u => u.id), ['U1', 'U2']);

  const forK8 = filterPreviewExams({ ujianList, mengajar, selectedKelasId: 'K8' });
  assert.deepEqual(forK8, []);
});

test('buildQuestionPreviewItems resolves PG, PG Kompleks, per-class keys, and materi list', () => {
  const ujian = {
    id: 'U1',
    judul: 'PAS Informatika',
    id_kelas: 'ALL',
    jml_soal: 3,
    jml_opsi: 4,
    jenis_soal_kelas: {
      K7: { '1': 'PG' as const, '2': 'PG_KOMPLEKS' as const }
    },
    kunci_jawaban_kelas: {
      K7: { '1': 'A', '2': 'C,A', '3': 'D' }
    },
    bobot_jawaban_kelas: {
      K7: { '2': 2 }
    },
    materi_soal_kelas: {
      K7: { '1': 'Algoritma', '2': 'Algoritma', '3': 'Jaringan' }
    }
  };

  const { items, materiList } = buildQuestionPreviewItems(ujian, 'K7');
  assert.equal(items.length, 3);
  assert.equal(items[0].jenisSoal, 'PG');
  assert.equal(items[0].kunci, 'A');
  assert.equal(items[1].jenisSoal, 'PG_KOMPLEKS');
  assert.equal(items[1].kunci, 'A,C');
  assert.equal(items[1].bobot, 2);
  assert.deepEqual(materiList, ['Algoritma', 'Jaringan']);
});
