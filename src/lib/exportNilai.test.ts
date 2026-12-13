import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NILAI_AKHIR_EXPORT_HEADERS,
  buildNilaiExportCsv,
  buildNilaiExportRows,
  resolveStudentClassIdentity,
} from './exportNilai';

test('NILAI_AKHIR_EXPORT_HEADERS omits id_siswa, id_kelas, id_ujian, and judul_ujian while keeping nama_siswa and nama_kelas', () => {
  assert.deepEqual([...NILAI_AKHIR_EXPORT_HEADERS], [
    'nama_siswa',
    'nama_kelas',
    'nama_mapel',
    'nilai_asli',
    'nilai_harian',
    'nilai_tugas',
    'nilai_akhir_asli',
    'nilai_katrol',
    'status',
    'status_koreksi',
  ]);
});

test('resolveStudentClassIdentity resolves class ID and readable class name from siswa and kelasList', () => {
  const kelasList = [
    { id: 'K1', nama: 'VII A' },
    { id: 'K2', nama: 'VII B' },
  ];

  assert.deepEqual(
    resolveStudentClassIdentity({
      student: { id: 'S1', nama: 'Budi', id_kelas: 'K1' },
      kelasList,
    }),
    { id_kelas: 'K1', nama_kelas: 'VII A' }
  );

  // Matches when student id_kelas already stores class name
  assert.deepEqual(
    resolveStudentClassIdentity({
      student: { id: 'S2', nama: 'Ani', id_kelas: 'VII B' },
      kelasList,
    }),
    { id_kelas: 'K2', nama_kelas: 'VII B' }
  );

  // Falls back to rowKelasId if student lookup has no class
  assert.deepEqual(
    resolveStudentClassIdentity({
      student: { id: 'S3', nama: 'Citra' },
      rowKelasId: 'K1',
      kelasList,
    }),
    { id_kelas: 'K1', nama_kelas: 'VII A' }
  );
});

test('buildNilaiExportRows and buildNilaiExportCsv resolve student, class, and mapel names without ID/exam-title columns', () => {
  const csv = buildNilaiExportCsv({
    rows: [
      {
        id_siswa: 'ahmad01',
        id_ujian: 'U1',
        nilai_asli: 85,
        nilai_harian: 80,
        nilai_tugas: 90,
        nilai_katrol: 84,
        status: 'Selesai',
        status_koreksi: 'Sudah Dikoreksi',
      },
    ],
    siswaList: [
      { id: 'S10', username: 'ahmad01', nis: '1001', nama: 'Ahmad Fauzan', id_kelas: 'K_7A' },
    ],
    kelasList: [{ id: 'K_7A', nama: 'Kelas 7A' }],
    ujianList: [{ id: 'U1', judul: 'PTS Matematika', id_mapel: 'M1' }],
    mapelList: [{ id: 'M1', nama: 'Matematika' }],
  });

  const lines = csv.trim().split('\n');
  assert.equal(lines.length, 2);
  assert.equal(
    lines[0],
    'nama_siswa,nama_kelas,nama_mapel,nilai_asli,nilai_harian,nilai_tugas,nilai_akhir_asli,nilai_katrol,status,status_koreksi'
  );
  assert.equal(
    lines[1],
    '"Ahmad Fauzan","Kelas 7A","Matematika","85","80","90","84","84","Selesai","Sudah Dikoreksi"'
  );

  const built = buildNilaiExportRows({
    rows: [{ id_siswa: 'S99', id_kelas: '8B', id_ujian: 'U1', nilai_katrol: 0 }],
    siswaList: [],
    kelasList: [],
    ujianList: [{ id: 'U1', judul: 'PTS Matematika', id_mapel: 'M1' }],
    mapelList: [{ id: 'M1', nama: 'Matematika' }],
  });
  assert.equal(built[0][0], 'S99');
  assert.equal(built[0][1], '8B');
  assert.equal(built[0][2], 'Matematika');
});
