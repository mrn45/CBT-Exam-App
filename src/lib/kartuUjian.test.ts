import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CARDS_PER_PAGE,
  getPaperSpec,
  mergeKartuSettings,
  paginateCards,
  filterStudentsForCards,
  isImageDataUrlWithinLimit
} from './kartuUjian';

test('getPaperSpec enforces 10 cards per sheet (2x5) for both A4 and F4', () => {
  const a4 = getPaperSpec('A4');
  assert.equal(a4.widthMm, 210);
  assert.equal(a4.heightMm, 297);
  assert.equal(a4.cols, 2);
  assert.equal(a4.rows, 5);
  assert.equal(a4.cardsPerPage, 10);

  const f4 = getPaperSpec('F4');
  assert.equal(f4.widthMm, 215);
  assert.equal(f4.heightMm, 330);
  assert.equal(f4.cols, 2);
  assert.equal(f4.rows, 5);
  assert.equal(f4.cardsPerPage, 10);

  // Unknown size safely defaults to A4
  assert.equal(getPaperSpec('UNKNOWN').id, 'A4');
  assert.equal(CARDS_PER_PAGE, 10);
});

test('paginateCards splits students strictly into sheets of 10 cards', () => {
  assert.deepEqual(paginateCards([]), []);

  const one = paginateCards([{ id: '1' }]);
  assert.equal(one.length, 1);
  assert.equal(one[0].length, 1);

  const exactTen = paginateCards(Array.from({ length: 10 }, (_, i) => ({ id: `S${i + 1}` })));
  assert.equal(exactTen.length, 1);
  assert.equal(exactTen[0].length, 10);

  const eleven = paginateCards(Array.from({ length: 11 }, (_, i) => ({ id: `S${i + 1}` })));
  assert.equal(eleven.length, 2);
  assert.equal(eleven[0].length, 10);
  assert.equal(eleven[1].length, 1);

  const twentyFive = paginateCards(Array.from({ length: 25 }, (_, i) => ({ id: `S${i + 1}` })));
  assert.equal(twentyFive.length, 3);
  assert.equal(twentyFive[0].length, 10);
  assert.equal(twentyFive[1].length, 10);
  assert.equal(twentyFive[2].length, 5);
});

test('filterStudentsForCards filters by class, search query, and selected IDs sorted by name', () => {
  const students = [
    { id: 'S3', nama: 'Zaki', username: 'zaki01', password: '123', nis: '1003', id_kelas: 'K7' },
    { id: 'S1', nama: 'Alya', username: 'alya01', password: '456', nis: '1001', id_kelas: 'K7' },
    { id: 'S2', nama: 'Budi', username: 'budi02', password: '789', nis: '1002', id_kelas: 'K8' }
  ];

  const kelas7 = filterStudentsForCards({ students, kelasId: 'K7' });
  assert.deepEqual(kelas7.map(s => s.id), ['S1', 'S3']);

  const bySearch = filterStudentsForCards({ students, search: 'budi02' });
  assert.deepEqual(bySearch.map(s => s.id), ['S2']);

  const bySelected = filterStudentsForCards({ students, selectedIds: new Set(['S3', 'S2']) });
  assert.deepEqual(bySelected.map(s => s.id), ['S2', 'S3']);
});

test('mergeKartuSettings merges saved settings with global school fallbacks', () => {
  const merged = mergeKartuSettings(
    { nama_ujian: 'UTS GENAP', ukuran_kertas: 'F4', nama_kepala_sekolah: 'H. Ahmad, S.Pd' },
    { namaSekolah: 'SMP Islam Assyafiiyah', logo_instansi: 'https://example.com/logo.png' }
  );

  assert.equal(merged.nama_sekolah, 'SMP Islam Assyafiiyah');
  assert.equal(merged.logo_kop, 'https://example.com/logo.png');
  assert.equal(merged.nama_ujian, 'UTS GENAP');
  assert.equal(merged.ukuran_kertas, 'F4');
  assert.equal(merged.nama_kepala_sekolah, 'H. Ahmad, S.Pd');
});

test('isImageDataUrlWithinLimit guards Firestore document size limits', () => {
  assert.equal(isImageDataUrlWithinLimit(''), true);
  assert.equal(isImageDataUrlWithinLimit('data:image/png;base64,abc', 100), true);
  assert.equal(isImageDataUrlWithinLimit('x'.repeat(300_001), 300_000), false);
});
