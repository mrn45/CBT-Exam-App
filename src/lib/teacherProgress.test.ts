import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeAllTeachersTaskProgress,
  computeTeacherTaskProgress,
  isNilaiRowInputtedByTeacher,
  resolveTeacherAssignments
} from './teacherProgress';

const kelasList = [
  { id: '1111', nama: 'VII' },
  { id: '2222', nama: 'VIII' },
  { id: '3333', nama: 'IX' }
];

const mapelList = [
  { id: 'M1', nama: 'Matematika' },
  { id: 'M2', nama: 'IPA' }
];

const siswaList = [
  { id: 'S1', nama: 'Ani', username: 'ani', nis: '101', id_kelas: '1111' },
  { id: 'S2', nama: 'Budi', username: 'budi', nis: '102', id_kelas: '1111' },
  { id: 'S3', nama: 'Citra', username: 'citra', nis: '201', id_kelas: '2222' },
  { id: 'S4', nama: 'Doni', username: 'doni', nis: '202', id_kelas: '2222' }
];

const ujianList = [
  { id: 'U1', judul: 'UTS MTK', id_mapel: 'M1', id_kelas: '1111,2222', status: 'Aktif' }
];

test('isNilaiRowInputtedByTeacher accepts Harian+Tugas, nilai_akhir_asli, or manual nilai_katrol > 0 while rejecting freshly submitted exams', () => {
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_harian: 80, nilai_tugas: 85 }), true);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_harian: 0, nilai_tugas: 0 }), true);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_harian: '78', nilai_tugas: '82' }), true);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_akhir_asli: 81 }), true);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_asli: 75, nilai_katrol: 84 }), true);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_harian: 80 }), false);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_tugas: 85 }), false);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_harian: '', nilai_tugas: 85 }), false);
  assert.equal(isNilaiRowInputtedByTeacher({ nilai_asli: 90, nilai_katrol: 0 }), false);
});

test('computeTeacherTaskProgress returns 0% when neither student grades nor TP are inputted', () => {
  const result = computeTeacherTaskProgress({
    mengajar: [
      { id_kelas: '1111', id_mapel: 'M1' },
      { id_kelas: '2222', id_mapel: 'M1' }
    ],
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList: [
      { id_ujian: 'U1', id_siswa: 'S1', nilai_asli: 70 },
      { id_ujian: 'U1', id_siswa: 'S2', nilai_asli: 80 }
    ],
    tpList: []
  });

  assert.equal(result.overallPercent, 0);
  assert.equal(result.isAllComplete, false);
  assert.equal(result.grading.percent, 0);
  assert.equal(result.grading.totalStudents, 4);
  assert.equal(result.grading.completedStudents, 0);
  assert.equal(result.grading.awaitingInputStudents, 2);
  assert.equal(result.grading.notTestedStudents, 2);
  assert.equal(result.tp.percent, 0);
  assert.equal(result.tp.completedTargets, 0);
  assert.equal(result.tp.totalTargets, 2);
});

test('computeTeacherTaskProgress reaches 100% strictly when ALL students are graded AND TP is inputted in ALL classes', () => {
  const result = computeTeacherTaskProgress({
    mengajar: [
      { id_kelas: '1111', id_mapel: 'M1' },
      { id_kelas: '2222', id_mapel: 'M1' }
    ],
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList: [
      { id_ujian: 'U1', id_siswa: 'S1', nilai_asli: 80, nilai_harian: 85, nilai_tugas: 82 },
      { id_ujian: 'U1', id_siswa: 'budi', nilai_asli: 75, nilai_harian: 80, nilai_tugas: 78 },
      { id_ujian: 'U1', id_siswa: '201', nilai_asli: 90, nilai_harian: 88, nilai_tugas: 90 },
      { id_ujian: 'U1', id_siswa: 'S4', nilai_asli: 85, nilai_harian: 84, nilai_tugas: 86 }
    ],
    tpList: [
      { id: 'TP1', id_kelas: '1111', id_mapel: 'M1', capaian_pembelajaran: 'Memahami aljabar dasar' },
      { id: 'TP2', id_kelas: '2222', id_mapel: 'M1', capaian_pembelajaran: 'Memahami persamaan linear' }
    ]
  });

  assert.equal(result.grading.percent, 100);
  assert.equal(result.grading.completedStudents, 4);
  assert.equal(result.tp.percent, 100);
  assert.equal(result.tp.completedTargets, 2);
  assert.equal(result.overallPercent, 100);
  assert.equal(result.isAllComplete, true);
  assert.equal(result.assignments.every((a) => a.isComplete), true);
});

test('computeTeacherTaskProgress calculates 50% when only one of the two tasks (grades or TP) is 100%', () => {
  // All TP done, 0 grades
  const tpOnly = computeTeacherTaskProgress({
    mengajar: [
      { id_kelas: '1111', id_mapel: 'M1' },
      { id_kelas: '2222', id_mapel: 'M1' }
    ],
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList: [],
    tpList: [
      { id: 'TP1', id_kelas: '1111', id_mapel: 'M1', capaian_pembelajaran: 'TP VII' },
      { id: 'TP2', id_kelas: '2222', id_mapel: 'M1', capaian_pembelajaran: 'TP VIII' }
    ]
  });

  assert.equal(tpOnly.grading.percent, 0);
  assert.equal(tpOnly.tp.percent, 100);
  assert.equal(tpOnly.overallPercent, 50);
  assert.equal(tpOnly.isAllComplete, false);

  // Half students graded (2/4 = 50%), half classes TP (1/2 = 50%) -> 50% overall
  const halfBoth = computeTeacherTaskProgress({
    mengajar: [
      { id_kelas: '1111', id_mapel: 'M1' },
      { id_kelas: '2222', id_mapel: 'M1' }
    ],
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList: [
      { id_ujian: 'U1', id_siswa: 'S1', nilai_asli: 80, nilai_harian: 85, nilai_tugas: 82 },
      { id_ujian: 'U1', id_siswa: 'S2', nilai_asli: 75, nilai_harian: 80, nilai_tugas: 78 }
    ],
    tpList: [
      { id: 'TP1', id_kelas: '1111', id_mapel: 'M1', capaian_pembelajaran: 'TP VII' }
    ]
  });

  assert.equal(halfBoth.grading.percent, 50);
  assert.equal(halfBoth.tp.percent, 50);
  assert.equal(halfBoth.overallPercent, 50);
  assert.equal(halfBoth.assignments[0].gradingPercent, 100);
  assert.equal(halfBoth.assignments[0].hasTp, true);
  assert.equal(halfBoth.assignments[1].gradingPercent, 0);
  assert.equal(halfBoth.assignments[1].hasTp, false);
});

test('computeTeacherTaskProgress never rounds incomplete progress up to 100% and handles ALL wildcard assignments', () => {
  const manyStudents = Array.from({ length: 200 }, (_, i) => ({
    id: `ST${i + 1}`,
    nama: `Siswa ${i + 1}`,
    id_kelas: '1111'
  }));
  const almostAllNilai = manyStudents.slice(0, 199).map((s) => ({
    id_ujian: 'U1',
    id_siswa: s.id,
    nilai_asli: 80,
    nilai_harian: 80,
    nilai_tugas: 80
  }));

  const nearComplete = computeTeacherTaskProgress({
    mengajar: [{ id_kelas: '1111', id_mapel: 'M1' }],
    kelasList,
    mapelList,
    siswaList: manyStudents,
    ujianList,
    nilaiList: almostAllNilai,
    tpList: [{ id: 'TP1', id_kelas: '1111', id_mapel: 'M1', capaian_pembelajaran: 'TP 1' }]
  });

  assert.equal(nearComplete.grading.percent, 99);
  assert.equal(nearComplete.overallPercent, 99);
  assert.equal(nearComplete.isAllComplete, false);

  const expanded = resolveTeacherAssignments({
    mengajar: [{ id_kelas: 'ALL', id_mapel: 'M1' }],
    kelasList,
    mapelList
  });
  assert.deepEqual(expanded, [
    { kelasId: '1111', mapelId: 'M1' },
    { kelasId: '2222', mapelId: 'M1' },
    { kelasId: '3333', mapelId: 'M1' }
  ]);
});

test('computeAllTeachersTaskProgress aggregates progress across all teachers and handles unassigned teachers safely', () => {
  const guruList = [
    {
      id: 'G1',
      nama: 'Bu Siti',
      username: 'siti',
      nip: '19800101',
      mengajar: [{ id_kelas: '1111', id_mapel: 'M1' }]
    },
    {
      id: 'G2',
      nama: 'Pak Ahmad',
      username: 'ahmad',
      nip: '19820202',
      mengajar: [
        { id_kelas: '1111', id_mapel: 'M1' },
        { id_kelas: '2222', id_mapel: 'M1' }
      ]
    },
    {
      id: 'G3',
      nama: 'Bu Baru',
      username: 'baru',
      mengajar: []
    }
  ];

  const allResult = computeAllTeachersTaskProgress({
    guruList,
    kelasList,
    mapelList,
    siswaList,
    ujianList,
    nilaiList: [
      { id_ujian: 'U1', id_siswa: 'S1', nilai_asli: 80, nilai_harian: 85, nilai_tugas: 85 },
      { id_ujian: 'U1', id_siswa: 'S2', nilai_asli: 75, nilai_harian: 80, nilai_tugas: 80 }
    ],
    tpList: [
      { id: 'TP1', id_kelas: '1111', id_mapel: 'M1', capaian_pembelajaran: 'TP VII' }
    ]
  });

  assert.equal(allResult.totalTeachers, 3);
  assert.equal(allResult.completedTeachers, 1); // Bu Siti (100%)
  assert.equal(allResult.inProgressTeachers, 1); // Pak Ahmad (50%)
  assert.equal(allResult.notStartedTeachers, 1); // Bu Baru (0%, unassigned)
  assert.equal(allResult.averageOverallPercent, 50); // (100 + 50 + 0) / 3 = 50

  const siti = allResult.rows.find((r) => r.guruId === 'G1')!;
  const ahmad = allResult.rows.find((r) => r.guruId === 'G2')!;
  const baru = allResult.rows.find((r) => r.guruId === 'G3')!;

  assert.equal(siti.summary.overallPercent, 100);
  assert.equal(siti.summary.isAllComplete, true);
  assert.equal(ahmad.summary.overallPercent, 50);
  assert.deepEqual(ahmad.summary.assignments[1].ungradedStudentNames, ['Citra', 'Doni']);
  assert.equal(baru.summary.hasAssignments, false);
  assert.equal(baru.summary.overallPercent, 0);
});
