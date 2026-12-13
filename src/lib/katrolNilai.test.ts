import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NilaiRowForKatrol,
  computeBaseNilaiAkhir,
  calculateKatrolSempurnaKelas,
  filterNilaiByClass,
  validateKatrolRange,
  mergeInlineNilaiRows,
  buildRawNilaiProsesUpdate,
  buildKatrolNilaiUpdate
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

test('mergeInlineNilaiRows overlays unsaved drafts for live preview without mutating untouched rows', () => {
  const rows: NilaiRowForKatrol[] = [
    { id: 'n1', id_siswa: 's1', nilai_asli: 60 },
    { id: 'n2', id_siswa: 's2', nilai_asli: 80, nilai_harian: 70, nilai_tugas: 75 }
  ];
  const merged = mergeInlineNilaiRows(rows, {
    n1: { nilai_harian: '80', nilai_tugas: '90' },
    n2: { nilai_tugas: '' }
  });
  assert.equal(merged[0].nilai_harian, '80');
  assert.equal(merged[0].nilai_tugas, '90');
  assert.equal(merged[0].nilai_asli, 60);
  assert.equal(merged[1].nilai_tugas, '');
  const preview = calculateKatrolSempurnaKelas({ rows: merged, targetMin: 75, targetMax: 95 });
  assert.equal(preview.eligibleCount, 1);
  assert.equal(preview.skippedCount, 1);
  // n1: 80*0.4 + 90*0.2 + 60*0.4 = 32 + 18 + 24 = 74
  assert.equal(preview.items[0].nilaiAkhirAwal, 74);
});

test('buildRawNilaiProsesUpdate computes 40/20/40, clamps [0,100], and respects allowEditUjian', () => {
  const skipped = buildRawNilaiProsesUpdate({ id: 'n1', id_siswa: 's1', nilai_asli: 70 });
  assert.equal(skipped, null);

  const coerced = buildRawNilaiProsesUpdate(
    { id: 'n1', id_siswa: 's1', nilai_asli: 70, nilai_harian: '80', nilai_tugas: '' },
    { coerceBlankToZero: true, allowEditUjian: false }
  );
  // 80*0.4 + 0*0.2 + 70*0.4 = 32 + 0 + 28 = 60
  assert.deepEqual(coerced, {
    nilai_harian: 80,
    nilai_tugas: 0,
    nilai_akhir_asli: 60,
    nilai_katrol: 60
  });

  const withManualUjian = buildRawNilaiProsesUpdate(
    { id: 'n2', id_siswa: 's2', nilai_asli: '120', nilai_harian: '85', nilai_tugas: '90' },
    { allowEditUjian: true }
  );
  // clamped nilai_asli=100 -> 85*0.4 + 90*0.2 + 100*0.4 = 34 + 18 + 40 = 92
  assert.deepEqual(withManualUjian, {
    nilai_harian: 85,
    nilai_tugas: 90,
    nilai_akhir_asli: 92,
    nilai_katrol: 92,
    nilai_asli: 100
  });
});

test('buildKatrolNilaiUpdate persists inline harian/tugas together with katrol nilai_katrol', () => {
  const rows = [
    { id: 'n1', id_siswa: 's1', nilai_harian: 60, nilai_tugas: 60, nilai_asli: 60 },
    { id: 'n2', id_siswa: 's2', nilai_harian: 80, nilai_tugas: 80, nilai_asli: 80 }
  ];
  const res = calculateKatrolSempurnaKelas({ rows, targetMin: 75, targetMax: 95 });
  const payload = buildKatrolNilaiUpdate(res.items[0], { allowEditUjian: false });
  assert.deepEqual(payload, {
    nilai_harian: 60,
    nilai_tugas: 60,
    nilai_akhir_asli: 60,
    nilai_katrol: 75
  });

  const payloadWithUjian = buildKatrolNilaiUpdate(res.items[1], { allowEditUjian: true });
  assert.deepEqual(payloadWithUjian, {
    nilai_harian: 80,
    nilai_tugas: 80,
    nilai_akhir_asli: 80,
    nilai_katrol: 95,
    nilai_asli: 80
  });
});

test('buildRawNilaiProsesUpdate supports manual Nilai Akhir input from teacher when katrol is OFF', () => {
  // With Harian & Tugas filled + manual override
  const overridden = buildRawNilaiProsesUpdate(
    { id: 'n1', id_siswa: 's1', nilai_asli: 60, nilai_harian: 70, nilai_tugas: 80 },
    { manualNilaiAkhir: '88' }
  );
  // 70*0.4 + 80*0.2 + 60*0.4 = 28 + 16 + 24 = 68 (stored as nilai_akhir_asli), manual = 88
  assert.deepEqual(overridden, {
    nilai_harian: 70,
    nilai_tugas: 80,
    nilai_akhir_asli: 68,
    nilai_katrol: 88
  });

  // Manual only (Harian & Tugas left blank) -> saves nilai_katrol without forcing 0 onto Harian/Tugas
  const manualOnly = buildRawNilaiProsesUpdate(
    { id: 'n2', id_siswa: 's2', nilai_asli: 65 },
    { coerceBlankToZero: true, manualNilaiAkhir: '105' }
  );
  assert.deepEqual(manualOnly, {
    nilai_katrol: 100
  });

  // Cleared manual input falls back to 40/20/40
  const clearedManual = buildRawNilaiProsesUpdate(
    { id: 'n3', id_siswa: 's3', nilai_asli: 60, nilai_harian: 70, nilai_tugas: 80 },
    { manualNilaiAkhir: '' }
  );
  assert.deepEqual(clearedManual, {
    nilai_harian: 70,
    nilai_tugas: 80,
    nilai_akhir_asli: 68,
    nilai_katrol: 68
  });
});

test('resolveHasil402040 uses stored nilai_akhir_asli or computes fallback from components', async () => {
  const { resolveHasil402040 } = await import('./katrolNilai');
  assert.equal(resolveHasil402040({ id: '1', id_siswa: 's1', nilai_akhir_asli: 78.4 }), 78);
  assert.equal(
    resolveHasil402040({ id: '2', id_siswa: 's2', nilai_asli: 50, nilai_harian: 80, nilai_tugas: 90 }),
    70
  );
  assert.equal(resolveHasil402040({ id: '3', id_siswa: 's3', nilai_asli: 80 }), null);
});
