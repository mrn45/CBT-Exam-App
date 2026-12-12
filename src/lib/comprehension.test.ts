import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseStudentAnswers,
  computeComprehensionReport,
  getComprehensionCategory,
  getExamAnswerKey,
  getQuestionMateri
} from './comprehension';

test('parseStudentAnswers extracts PG answers and ignores essay keys', () => {
  const parsed = parseStudentAnswers(
    JSON.stringify({
      Soal1: 'a',
      Soal2: ' B ',
      soal_3: 'C',
      '4': 'd',
      essay_1: 'Penjelasan panjang siswa',
      Soal5: ''
    })
  );
  assert.deepEqual(parsed, { 1: 'A', 2: 'B', 3: 'C', 4: 'D' });
});

test('parseStudentAnswers safely handles malformed JSON or null', () => {
  assert.deepEqual(parseStudentAnswers('{broken-json'), {});
  assert.deepEqual(parseStudentAnswers(null), {});
  assert.deepEqual(parseStudentAnswers(undefined), {});
});

test('getComprehensionCategory classifies thresholds accurately', () => {
  assert.equal(getComprehensionCategory(85).level, 'sangat_paham');
  assert.equal(getComprehensionCategory(80).level, 'sangat_paham');
  assert.equal(getComprehensionCategory(72.5).level, 'paham');
  assert.equal(getComprehensionCategory(65).level, 'paham');
  assert.equal(getComprehensionCategory(50).level, 'cukup');
  assert.equal(getComprehensionCategory(49.9).level, 'remedial');
});

test('computeComprehensionReport calculates exact per-question, per-class, and per-materi percentages', () => {
  const kelasList = [
    { id: 'K1', nama: 'VII A' },
    { id: 'K2', nama: 'VII B' }
  ];
  const mapelList = [{ id: 'M1', nama: 'Matematika' }];
  const siswaList = [
    { id: 'S1', nama: 'Ahmad', id_kelas: 'K1' },
    { id: 'S2', nama: 'Budi', id_kelas: 'K1' },
    { id: 'S3', nama: 'Citra', id_kelas: 'K2' },
    { id: 'S4', nama: 'Dewi', id_kelas: 'K2' }
  ];
  const ujianList = [
    {
      id: 'U1',
      judul: 'PTS Matematika',
      id_mapel: 'M1',
      id_kelas: 'ALL',
      jml_soal: 4,
      jml_opsi: 4,
      kunci_jawaban: { '1': 'A', '2': 'B', '3': 'C', '4': 'D' },
      materi_soal: {
        '1': 'Aljabar',
        '2': 'Aljabar',
        '3': 'Geometri',
        '4': 'Geometri'
      }
    }
  ];
  const nilaiList = [
    // Kelas VII A: S1 gets 4/4 (Aljabar 2/2, Geometri 2/2), S2 gets 2/4 (Aljabar 2/2, Geometri 0/2)
    // => VII A: Aljabar 4/4 = 100%, Geometri 2/4 = 50%, Overall 6/8 = 75%
    { id: 'N1', id_ujian: 'U1', id_siswa: 'S1', jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'B', Soal3: 'C', Soal4: 'D' }), createdAt: 100 },
    { id: 'N2', id_ujian: 'U1', id_siswa: 'S2', jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'B', Soal3: 'A', Soal4: 'A' }), createdAt: 200 },
    // Kelas VII B: S3 gets 1/4 (Aljabar 1/2, Geometri 0/2), S4 gets 1/4 (Aljabar 0/2, Geometri 1/2)
    // => VII B: Aljabar 1/4 = 25%, Geometri 1/4 = 25%, Overall 2/8 = 25%
    { id: 'N3', id_ujian: 'U1', id_siswa: 'S3', jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'D', Soal3: 'B', Soal4: 'B' }), createdAt: 300 },
    { id: 'N4', id_ujian: 'U1', id_siswa: 'S4', jawaban_essay: JSON.stringify({ Soal1: 'C', Soal2: 'D', Soal3: 'B', Soal4: 'D' }), createdAt: 400 }
  ];

  const report = computeComprehensionReport({
    ujianList,
    kelasList,
    mapelList,
    siswaList,
    nilaiList
  });

  // Overall: (6 + 2) / 16 = 50%
  assert.equal(report.summary.rataRataPemahaman, 50);
  assert.equal(report.summary.totalBenar, 8);
  assert.equal(report.summary.totalKesempatan, 16);
  assert.equal(report.summary.totalSiswaUnik, 4);

  // Per kelas
  const k1 = report.kelasStats.find(k => k.idKelas === 'K1')!;
  const k2 = report.kelasStats.find(k => k.idKelas === 'K2')!;
  assert.equal(k1.persentase, 75);
  assert.equal(k1.perMateri['Aljabar'].persentase, 100);
  assert.equal(k1.perMateri['Geometri'].persentase, 50);
  assert.equal(k2.persentase, 25);
  assert.equal(k2.perMateri['Aljabar'].persentase, 25);
  assert.equal(k2.perMateri['Geometri'].persentase, 25);

  // Per materi
  const aljabar = report.materiStats.find(m => m.materi === 'Aljabar')!;
  const geometri = report.materiStats.find(m => m.materi === 'Geometri')!;
  assert.equal(aljabar.persentase, 62.5); // 5 / 8
  assert.equal(geometri.persentase, 37.5); // 3 / 8
  assert.equal(aljabar.jumlahSoal, 2);
  assert.equal(geometri.jumlahSoal, 2);

  // Per question
  const q1 = report.questionStats.find(q => q.nomor === 1)!;
  assert.equal(q1.jumlahBenar, 3); // S1, S2, S3 answered A
  assert.equal(q1.totalSiswa, 4);
  assert.equal(q1.persentase, 75);
  assert.equal(q1.distribusiOpsi.A, 3);
  assert.equal(q1.distribusiOpsi.C, 1);

  const q3 = report.questionStats.find(q => q.nomor === 3)!;
  assert.equal(q3.jumlahBenar, 1); // Only S1 answered C
  assert.equal(q3.persentase, 25);

  // Per siswa & materi
  assert.equal(report.studentStats.length, 4);
  const s1 = report.studentStats.find(s => s.idSiswa === 'S1')!;
  const s2 = report.studentStats.find(s => s.idSiswa === 'S2')!;
  const s3 = report.studentStats.find(s => s.idSiswa === 'S3')!;
  const s4 = report.studentStats.find(s => s.idSiswa === 'S4')!;

  assert.equal(s1.namaSiswa, 'Ahmad');
  assert.equal(s1.namaKelas, 'VII A');
  assert.equal(s1.persentase, 100);
  assert.equal(s1.perMateri['Aljabar'].persentase, 100);
  assert.equal(s1.perMateri['Geometri'].persentase, 100);

  assert.equal(s2.persentase, 50);
  assert.equal(s2.perMateri['Aljabar'].persentase, 100);
  assert.equal(s2.perMateri['Aljabar'].totalBenar, 2);
  assert.equal(s2.perMateri['Aljabar'].totalKesempatan, 2);
  assert.equal(s2.perMateri['Geometri'].persentase, 0);

  assert.equal(s3.persentase, 25);
  assert.equal(s3.perMateri['Aljabar'].persentase, 50);
  assert.equal(s3.perMateri['Geometri'].persentase, 0);

  assert.equal(s4.persentase, 25);
  assert.equal(s4.perMateri['Aljabar'].persentase, 0);
  assert.equal(s4.perMateri['Geometri'].persentase, 50);
});

test('supports ALL-class per-class answer keys and material overrides', () => {
  const ujian = {
    id: 'U_ALL',
    judul: 'Ujian Bersama',
    id_mapel: 'M1',
    id_kelas: 'ALL',
    jml_soal: 2,
    kunci_jawaban_kelas: {
      K1: { '1': 'A', '2': 'B' },
      K2: { '1': 'C', '2': 'D' }
    },
    materi_soal_kelas: {
      K1: { '1': 'Pecahan', '2': 'Desimal' },
      K2: { '1': 'Rasio', '2': 'Skala' }
    }
  };
  assert.deepEqual(getExamAnswerKey(ujian, 'K1'), { '1': 'A', '2': 'B' });
  assert.deepEqual(getExamAnswerKey(ujian, 'K2'), { '1': 'C', '2': 'D' });
  assert.equal(getQuestionMateri(ujian, 1, 'K1'), 'Pecahan');
  assert.equal(getQuestionMateri(ujian, 1, 'K2'), 'Rasio');
});

test('respects teacher mengajar scope and deduplicates submissions by latest createdAt', () => {
  const report = computeComprehensionReport({
    kelasList: [
      { id: 'K1', nama: 'VIII A' },
      { id: 'K2', nama: 'VIII B' }
    ],
    mapelList: [
      { id: 'M1', nama: 'IPA' },
      { id: 'M2', nama: 'IPS' }
    ],
    siswaList: [
      { id: 'S1', nama: 'Eko', nis: '1001', id_kelas: 'K1' },
      { id: 'S2', nama: 'Fani', nis: '1002', id_kelas: 'K2' }
    ],
    ujianList: [
      { id: 'U1', judul: 'Bab 1 Gaya', id_mapel: 'M1', id_kelas: 'ALL', jml_soal: 2, kunci_jawaban: { '1': 'A', '2': 'B' } },
      { id: 'U2', judul: 'Bab 1 Sejarah', id_mapel: 'M2', id_kelas: 'ALL', jml_soal: 2, kunci_jawaban: { '1': 'A', '2': 'B' } }
    ],
    nilaiList: [
      // Duplicate older attempt for S1 (0/2) and newer attempt (2/2)
      { id: 'N_OLD', id_ujian: 'U1', id_siswa: 'S1', jawaban_essay: JSON.stringify({ Soal1: 'C', Soal2: 'D' }), createdAt: 100 },
      { id: 'N_NEW', id_ujian: 'U1', id_siswa: 'S1', jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'B' }), createdAt: 500 },
      // S2 is in K2 (outside teacher scope)
      { id: 'N_OUT_CLASS', id_ujian: 'U1', id_siswa: 'S2', jawaban_essay: JSON.stringify({ Soal1: 'C', Soal2: 'D' }), createdAt: 600 },
      // U2 is M2 (outside teacher scope)
      { id: 'N_OUT_MAPEL', id_ujian: 'U2', id_siswa: 'S1', jawaban_essay: JSON.stringify({ Soal1: 'C', Soal2: 'D' }), createdAt: 700 }
    ],
    mengajar: [{ id_kelas: 'K1', id_mapel: 'M1' }]
  });

  assert.equal(report.kelasStats.length, 1);
  assert.equal(report.kelasStats[0].idKelas, 'K1');
  assert.equal(report.kelasStats[0].persentase, 100);
  assert.equal(report.materiStats.length, 1);
  assert.equal(report.materiStats[0].materi, 'Bab 1 Gaya');
  assert.equal(report.studentStats.length, 1);
  assert.equal(report.studentStats[0].namaSiswa, 'Eko');
  assert.equal(report.studentStats[0].nis, '1001');
  assert.equal(report.studentStats[0].persentase, 100);
  assert.equal(report.studentStats[0].perMateri['Bab 1 Gaya'].persentase, 100);
});

test('falls back cleanly to benar_pg when kunci_jawaban is not yet configured', () => {
  const report = computeComprehensionReport({
    kelasList: [{ id: 'K1', nama: 'IX A' }],
    mapelList: [{ id: 'M1', nama: 'Bahasa Indonesia' }],
    siswaList: [{ id: 'S1', nama: 'Gita', id_kelas: 'K1' }],
    ujianList: [{ id: 'U1', judul: 'Teks Eksposisi', id_mapel: 'M1', id_kelas: 'K1', jml_soal: 10 }],
    nilaiList: [{ id: 'N1', id_ujian: 'U1', id_siswa: 'S1', benar_pg: 8, nilai_asli: 80 }]
  });

  assert.equal(report.summary.rataRataPemahaman, 80);
  assert.equal(report.summary.examsMissingKeys.length, 1);
  assert.equal(report.kelasStats[0].persentase, 80);
  assert.equal(report.materiStats[0].materi, 'Teks Eksposisi');
  assert.equal(report.materiStats[0].persentase, 80);
  assert.equal(report.studentStats.length, 1);
  assert.equal(report.studentStats[0].persentase, 80);
  assert.equal(report.studentStats[0].perMateri['Teks Eksposisi'].persentase, 80);
});

test('computes comprehension accurately for PG Kompleks questions with multiple answers', () => {
  const report = computeComprehensionReport({
    kelasList: [{ id: 'K1', nama: 'IX A' }],
    mapelList: [{ id: 'M1', nama: 'Informatika' }],
    siswaList: [
      { id: 'S1', nama: 'Budi', id_kelas: 'K1' },
      { id: 'S2', nama: 'Sari', id_kelas: 'K1' }
    ],
    ujianList: [
      {
        id: 'U1',
        judul: 'Algoritma',
        id_mapel: 'M1',
        id_kelas: 'K1',
        jml_soal: 2,
        jml_opsi: 4,
        jenis_soal: { '1': 'PG', '2': 'PG_KOMPLEKS' },
        kunci_jawaban: { '1': 'A', '2': 'A,C' }
      }
    ],
    nilaiList: [
      {
        id: 'N1',
        id_ujian: 'U1',
        id_siswa: 'S1',
        jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'C,A' }) // both correct
      },
      {
        id: 'N2',
        id_ujian: 'U1',
        id_siswa: 'S2',
        jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'A' }) // Q2 incomplete -> wrong
      }
    ]
  });

  const q1 = report.questionStats.find(q => q.nomor === 1)!;
  const q2 = report.questionStats.find(q => q.nomor === 2)!;
  assert.equal(q1.persentase, 100);
  assert.equal(q2.persentase, 50);
  assert.equal(q2.kunci, 'A,C');
  assert.equal(q2.distribusiOpsi.A, 2);
  assert.equal(q2.distribusiOpsi.C, 1);
  assert.equal(report.kelasStats[0].persentase, 75);
});

test('merges multi-exam per-student comprehension using canonical student identity', () => {
  const report = computeComprehensionReport({
    kelasList: [{ id: 'K1', nama: 'X A' }],
    mapelList: [{ id: 'M1', nama: 'Fisika' }],
    siswaList: [
      { id: 'SIS-1', nama: 'Rina', nis: '202401', username: 'rina01', id_kelas: 'K1' }
    ],
    ujianList: [
      {
        id: 'U1',
        judul: 'Kinematika',
        id_mapel: 'M1',
        id_kelas: 'K1',
        jml_soal: 2,
        kunci_jawaban: { '1': 'A', '2': 'B' },
        materi_soal: { '1': 'Gerak Lurus', '2': 'Gerak Lurus' }
      },
      {
        id: 'U2',
        judul: 'Dinamika',
        id_mapel: 'M1',
        id_kelas: 'K1',
        jml_soal: 2,
        kunci_jawaban: { '1': 'C', '2': 'D' },
        materi_soal: { '1': 'Hukum Newton', '2': 'Hukum Newton' }
      }
    ],
    nilaiList: [
      { id: 'N1', id_ujian: 'U1', id_siswa: 'SIS-1', jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'B' }) }, // 2/2
      { id: 'N2', id_ujian: 'U2', id_siswa: 'rina01', jawaban_essay: JSON.stringify({ Soal1: 'C', Soal2: 'A' }) } // 1/2
    ]
  });

  assert.equal(report.summary.totalSiswaUnik, 1);
  assert.equal(report.studentStats.length, 1);
  const rina = report.studentStats[0];
  assert.equal(rina.idSiswa, 'SIS-1');
  assert.equal(rina.jumlahUjian, 2);
  assert.equal(rina.totalBenar, 3);
  assert.equal(rina.totalKesempatan, 4);
  assert.equal(rina.persentase, 75);
  assert.equal(rina.perMateri['Gerak Lurus'].persentase, 100);
  assert.equal(rina.perMateri['Hukum Newton'].persentase, 50);
});

test('handles numeric IDs, numeric NIS, and numeric exam titles safely without throwing', () => {
  const report = computeComprehensionReport({
    kelasList: [{ id: 101 as any, nama: 'VII C' }],
    mapelList: [{ id: 202 as any, nama: 'Matematika' }],
    siswaList: [
      { id: 303 as any, nama: 'Siti', nis: 202499 as any, username: 202499 as any, id_kelas: 101 as any }
    ],
    ujianList: [
      {
        id: 404 as any,
        judul: 999 as any,
        id_mapel: 202 as any,
        id_kelas: 101 as any,
        jml_soal: 2,
        kunci_jawaban: { '1': 'A', '2': 'B' }
      }
    ],
    nilaiList: [
      {
        id: 'N1',
        id_ujian: 404 as any,
        id_siswa: 303 as any,
        jawaban_essay: JSON.stringify({ Soal1: 'A', Soal2: 'C' })
      }
    ],
    mengajar: [{ id_kelas: 101 as any, id_mapel: 202 as any }],
    filters: { idKelas: 101 as any, idMapel: 202 as any, idUjian: 404 as any }
  });

  assert.equal(report.summary.totalSiswaUnik, 1);
  assert.equal(report.summary.rataRataPemahaman, 50);
  assert.equal(report.studentStats[0].nis, '202499');
  assert.equal(report.studentStats[0].namaKelas, 'VII C');
  assert.equal(report.materiStats[0].materi, '999');
});


