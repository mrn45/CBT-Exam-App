import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeBaseNilaiAkhir,
  calculateKatrolSempurnaKelas,
  filterNilaiByClass,
  validateKatrolRange
} from './katrolNilai';

test('computeBaseNilaiAkhir requires both nilai_harian and nilai_tugas and computes 40/20/40', () => {
  const missing = computeBaseNilaiAkhir({
    id: 'n1',
    id_siswa: 's1',
    nilai_asli: 80,
    nilai_harian: 75,
    nilai_tugas: ''
  });
  assert.equal(missing.hasHarianAndTugas, false);
  assert.equal(missing.nilaiAkhirAwal, null);

  const complete = computeBaseNilaiAkhir({
    id: 'n2',
    id_siswa: 's2',
    nilai_asli: 50, // 20
    nilai_harian: 80, // 32
    nilai_tugas: 90 // 18 => total 70
  });
  assert.equal(complete.hasHarianAndTugas, true);
  assert.equal(complete.nilaiAkhirAwal, 70);
});

test('calculateKatrolSempurnaKelas rescales linearly between targetMin and targetMax and skips incomplete rows', () => {
  const rows = [
    // base = 60*0.4 + 60*0.2 + 60*0.4 = 60 (Xmin)
    { id: 'n1', id_siswa: 's1', nilai_harian: 60, nilai_tugas: 60, nilai_asli: 60 },
    // base = 70*0.4 + 70*0.2 + 70*0.4 = 70 (midpoint)
    { id: 'n2', id_siswa: 's2', nilai_harian: 70, nilai_tugas: 70, nilai_asli: 70 },
    // base = 80*0.4 + 80*0.2 + 80*0.4 = 80 (Xmax)
    { id: 'n3', id_siswa: 's3', nilai_harian: 80, nilai_tugas: 80, nilai_asli: 80 },
    // incomplete (no harian/tugas) — must be skipped and must NOT affect Xmin/Xmax!
    { id: 'n4', id_siswa: 's4', nilai_asli: 20 }
  ];

  const res = calculateKatrolSempurnaKelas({ rows, targetMin: 75, targetMax: 95 });
  assert.equal(res.isValidRange, true);
  assert.equal(res.eligibleCount, 3);
  assert.equal(res.skippedCount, 1);
  assert.equal(res.minAwal, 60);
  assert.equal(res.maxAwal, 80);

  assert.equal(res.items[0].nilaiHasilKatrol, 75); // Xmin -> Ymin
  assert.equal(res.items[1].nilaiHasilKatrol, 85); // midpoint -> 85
  assert.equal(res.items[2].nilaiHasilKatrol, 95); // Xmax -> Ymax
  assert.equal(res.items[3].hasHarianAndTugas, false);
  assert.equal(res.items[3].nilaiHasilKatrol, null);
  // Original exam score (nilai_asli) is untouched
  assert.equal(res.items[0].row.nilai_asli, 60);
});

test('calculateKatrolSempurnaKelas handles identical scores in a class without NaN', () => {
  const rows = [
    { id: 'n1', id_siswa: 's1', nilai_harian: 65, nilai_tugas: 65, nilai_asli: 65 },
    { id: 'n2', id_siswa: 's2', nilai_harian: 65, nilai_tugas: 65, nilai_asli: 65 }
  ];
  const res = calculateKatrolSempurnaKelas({ rows, targetMin: 75, targetMax: 92 });
  assert.equal(res.items[0].nilaiHasilKatrol, 75);
  assert.equal(res.items[1].nilaiHasilKatrol, 75);
});

test('validateKatrolRange rejects invalid ranges', () => {
  assert.notEqual(validateKatrolRange(90, 75), null);
  assert.notEqual(validateKatrolRange(-5, 90), null);
  assert.notEqual(validateKatrolRange(70, 105), null);
  assert.equal(validateKatrolRange(75, 95), null);
});

test('filterNilaiByClass strictly scopes scores to one class', () => {
  const siswaList = [
    { id: 's1', id_kelas: '1111' },
    { id: 's2', id_kelas: '2222' }
  ];
  const nilaiList = [
    { id: 'n1', id_siswa: 's1', nilai_asli: 70 },
    { id: 'n2', id_siswa: 's2', nilai_asli: 90 }
  ];
  const k7 = filterNilaiByClass({ nilaiList, siswaList, kelasId: '1111' });
  assert.equal(k7.length, 1);
  assert.equal(k7[0].id_siswa, 's1');
});
