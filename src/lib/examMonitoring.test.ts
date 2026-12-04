import test from 'node:test';
import assert from 'node:assert/strict';
import {
  makeProgresDocId,
  computeDashboardStats,
  buildMonitorRows,
  computeMonitorAttendance
} from './examMonitoring';

test('makeProgresDocId generates stable deterministic doc IDs', () => {
  assert.equal(makeProgresDocId('pyiomsmgv', 'vs323pdw0'), 'pyiomsmgv_vs323pdw0');
  assert.equal(makeProgresDocId(' uj1 ', ' s1 '), 'uj1_s1');
});

test('computeDashboardStats counts logged-in students from logs, progres, and nilai accurately', () => {
  const now = new Date('2026-12-04T08:00:00+07:00').getTime();
  const siswa = [
    { id: 's1', nama: 'Siswa Mengerjakan', username: '202601', id_kelas: '1111' },
    { id: 's2', nama: 'Siswa Selesai', username: '202602', id_kelas: '1111' },
    { id: 's3', nama: 'Muhammad Silmi', username: '202603', id_kelas: '1111' },
    { id: 's4', nama: 'Siswa Belum Login', username: '202604', id_kelas: '1111' },
    { id: 's5', nama: 'Siswa Curang', username: '202605', id_kelas: '1111' }
  ];
  const kelas = [{ id: '1111', nama: 'VII' }];
  const ujian = [{ id: 'u1', judul: 'SAS', id_kelas: 'ALL', id_mapel: 'm1', status: 'Aktif' }];
  const progres = [
    { id: 'p1', id_ujian: 'u1', id_siswa: 's1', status: 'Sedang Mengerjakan', terjawab: 20, total_soal: 40 },
    { id: 'p2', id_ujian: 'u1', id_siswa: 's2', status: 'Selesai', terjawab: 40, total_soal: 40 },
    { id: 'p5', id_ujian: 'u1', id_siswa: 's5', status: 'Terindikasi Curang', terindikasi_curang: true, terjawab: 15, total_soal: 40 }
  ];
  const nilai = [
    { id: 'n2', id_ujian: 'u1', id_siswa: 's2', nilai_asli: 85, status: 'Selesai' },
    { id: 'n5', id_ujian: 'u1', id_siswa: 's5', nilai_asli: 40, status: 'Terindikasi Curang', terindikasi_curang: true }
  ];
  const logs = [
    // s3 logged in today (no progres yet), must count as Telah Login!
    { id: 'l3', id_user: 's3', nama_user: 'Muhammad Silmi', role: 'Siswa', aktivitas: 'Login ke dalam sistem', timestamp: now - 30 * 60 * 1000 },
    // s4 logged in yesterday, must count as Belum Login today
    { id: 'l4', id_user: 's4', nama_user: 'Siswa Belum Login', role: 'Siswa', aktivitas: 'Login ke dalam sistem', timestamp: now - 30 * 60 * 60 * 1000 }
  ];

  const stats = computeDashboardStats({
    guru: [{ id: 'g1' }],
    siswa,
    mapel: [{ id: 'm1' }],
    kelas,
    ujian,
    nilai,
    progres,
    logs,
    now
  });

  // s1 (mengerjakan), s2 (selesai), s3 (logged in today), s5 (curang/selesai) = 4 telah login; s4 = 1 belum login
  assert.equal(stats.siswa_login, 4);
  assert.equal(stats.siswa_belum_login, 1);
  assert.equal(stats.siswa_mengerjakan, 1);
  assert.equal(stats.siswa_selesai, 2);
  assert.equal(stats.kelas_performance?.[0]?.name, 'VII');
  assert.equal(stats.kelas_performance?.[0]?.average, 63);
});

test('computeDashboardStats matches numeric vs string id_kelas and username-based login logs', () => {
  const now = new Date('2026-12-04T09:00:00+07:00').getTime();
  const stats = computeDashboardStats({
    guru: [],
    siswa: [{ id: 'vs323pdw0', nama: 'Muhammad Silmi', username: '20261210', id_kelas: 1111 }],
    mapel: [],
    kelas: [{ id: '1111', nama: 'VII' }],
    ujian: [{ id: 'u1', id_kelas: '1111', status: 'Aktif' }],
    nilai: [],
    progres: [],
    logs: [
      { id_user: '20261210', nama_user: 'Muhammad Silmi', role: 'Siswa', aktivitas: 'Login ke dalam sistem', timestamp: now - 60000 }
    ],
    now
  });

  assert.equal(stats.siswa_login, 1);
  assert.equal(stats.siswa_belum_login, 0);
});

test('buildMonitorRows deduplicates duplicate progress rows and synthesizes missing rows from nilai', () => {
  const rows = buildMonitorRows({
    progresList: [
      { id: 'old1', id_ujian: 'u1', id_siswa: 's1', status: 'Sedang Mengerjakan', terjawab: 5, total_soal: 40 },
      { id: 'u1_s1', id_ujian: 'u1', id_siswa: 's1', status: 'Sedang Mengerjakan', terjawab: 25, total_soal: 40 }
    ],
    nilaiList: [
      { id: 'n2', id_ujian: 'u1', id_siswa: 's2', status: 'Selesai', nilai_asli: 90 }
    ],
    ujianList: [{ id: 'u1', jml_soal: 40, jml_essay: 0 }]
  });

  assert.equal(rows.length, 2);
  const s1 = rows.find((r) => r.id_siswa === 's1');
  const s2 = rows.find((r) => r.id_siswa === 's2');
  assert.equal(s1?.terjawab, 25);
  assert.equal(s2?.status, 'Selesai');
  assert.equal(s2?.total_soal, 40);
});

test('computeMonitorAttendance separates Sudah Login (Belum Mulai) from Belum Login accurately', () => {
  const now = new Date('2026-12-04T09:00:00+07:00').getTime();
  const siswaList = [
    { id: 's1', nama: 'Ani', id_kelas: '1111' },
    { id: 'vs323pdw0', nama: 'Muhammad Silmi', id_kelas: '1111' },
    { id: 's3', nama: 'Budi', id_kelas: '1111' },
    { id: 's4', nama: 'Citra', id_kelas: '2222' }
  ];
  const ujianList = [{ id: 'u1', id_kelas: 'ALL', id_mapel: 'm1', status: 'Aktif' }];
  const progresRows = [{ id: 'p1', id_ujian: 'u1', id_siswa: 's1', status: 'Sedang Mengerjakan', terjawab: 10, total_soal: 40 }];
  const logs = [
    { id_user: 'vs323pdw0', nama_user: 'Muhammad Silmi', role: 'Siswa', aktivitas: 'Login ke dalam sistem', timestamp: now - 10 * 60 * 1000 }
  ];

  const attendance = computeMonitorAttendance({
    siswaList,
    ujianList,
    progresRows,
    logs,
    filterKelas: '1111',
    now
  });

  assert.deepEqual(attendance.sudahLoginBelumMulai.map((s) => s.nama), ['Muhammad Silmi']);
  assert.deepEqual(attendance.belumLogin.map((s) => s.nama), ['Budi']);
});

test('Dipaksa Selesai counts as finished and reconciles stale Sedang Mengerjakan rows with nilai', () => {
  const now = new Date('2026-12-04T09:30:00+07:00').getTime();
  const rows = buildMonitorRows({
    progresList: [
      { id: 'p_stale', id_ujian: 'u1', id_siswa: 's1', status: 'Sedang Mengerjakan', terjawab: 18, total_soal: 40 },
      { id: 'p_dup1', id_ujian: 'u1', id_siswa: 's2', status: 'Sedang Mengerjakan', terjawab: 12, total_soal: 40 },
      { id: 'p_dup2', id_ujian: 'u1', id_siswa: 's2', status: 'Dipaksa Selesai', dipaksa_selesai: true, terjawab: 12, total_soal: 40 }
    ],
    nilaiList: [
      { id: 'n1', id_ujian: 'u1', id_siswa: 's1', status: 'Dipaksa Selesai', dipaksa_selesai: true, nilai_asli: 65 }
    ],
    ujianList: [{ id: 'u1', jml_soal: 40, jml_essay: 0 }]
  });

  const s1 = rows.find((r) => r.id_siswa === 's1');
  const s2 = rows.find((r) => r.id_siswa === 's2');
  assert.equal(s1?.status, 'Dipaksa Selesai');
  assert.equal(s1?.terjawab, 18);
  assert.equal(s2?.status, 'Dipaksa Selesai');

  const stats = computeDashboardStats({
    guru: [],
    siswa: [
      { id: 's1', nama: 'Siswa 1', id_kelas: '1111' },
      { id: 's2', nama: 'Siswa 2', id_kelas: '1111' }
    ],
    mapel: [],
    kelas: [{ id: '1111', nama: 'VII' }],
    ujian: [{ id: 'u1', id_kelas: 'ALL', status: 'Aktif' }],
    nilai: [{ id: 'n1', id_ujian: 'u1', id_siswa: 's1', status: 'Dipaksa Selesai', dipaksa_selesai: true, nilai_asli: 65 }],
    progres: [
      { id: 'p_dup2', id_ujian: 'u1', id_siswa: 's2', status: 'Dipaksa Selesai', dipaksa_selesai: true, terjawab: 12, total_soal: 40 }
    ],
    logs: [],
    now
  });

  assert.equal(stats.siswa_selesai, 2);
  assert.equal(stats.siswa_mengerjakan, 0);
});

