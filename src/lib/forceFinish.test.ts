import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATUS_DIPAKSA_SELESAI,
  isForceFinishedStatus,
  isFinalizedExamStatus,
  mergeSavedAnswers,
  countAnswered,
  buildForceFinishPayloads,
  buildReopenExamPayload
} from './forceFinish';

test('isForceFinishedStatus and isFinalizedExamStatus detect Dipaksa Selesai cleanly', () => {
  assert.equal(isForceFinishedStatus({ status: 'Dipaksa Selesai' }), true);
  assert.equal(isForceFinishedStatus({ status: 'Sedang Mengerjakan', dipaksa_selesai: true }), true);
  assert.equal(isForceFinishedStatus({ status: 'Sedang Mengerjakan' }), false);
  assert.equal(isForceFinishedStatus({ status: 'Selesai' }), false);

  assert.equal(isFinalizedExamStatus({ status: 'Dipaksa Selesai' }), true);
  assert.equal(isFinalizedExamStatus({ status: 'Selesai' }), true);
  assert.equal(isFinalizedExamStatus({ status: 'Terindikasi Curang' }), true);
  assert.equal(isFinalizedExamStatus({ status: 'Sedang Mengerjakan' }), false);
});

test('mergeSavedAnswers preserves all non-empty answers across progres docs and client answers', () => {
  const merged = mergeSavedAnswers(
    JSON.stringify({ Soal1: 'A', Soal2: 'B' }),
    { Soal2: '', Soal3: 'C', essay_1: 'Jawaban essay awal' },
    { Soal2: 'D', Soal4: 'A,C', essay_1: 'Jawaban essay terbaru' }
  );

  assert.deepEqual(merged, {
    Soal1: 'A',
    Soal2: 'D',
    Soal3: 'C',
    Soal4: 'A,C',
    essay_1: 'Jawaban essay terbaru'
  });
  assert.equal(countAnswered(merged), 5);
});

test('buildForceFinishPayloads grades saved PG & PG Kompleks answers per class and produces Dipaksa Selesai payloads', () => {
  const ujianData = {
    id_kelas: 'ALL',
    jml_soal: 4,
    jml_essay: 1,
    kunci_jawaban_kelas: {
      '1111': {
        '1': 'A',
        '2': 'B',
        '3': 'A,C',
        '4': 'D'
      }
    },
    jenis_soal_kelas: {
      '1111': {
        '1': 'PG',
        '2': 'PG',
        '3': 'PG_KOMPLEKS',
        '4': 'PG'
      }
    }
  };

  const result = buildForceFinishPayloads({
    idUjian: 'u_sas',
    idSiswa: 's_1',
    kelasId: '1111',
    ujianData,
    progresDocs: [
      {
        status: 'Sedang Mengerjakan',
        terjawab: 3,
        total_soal: 5,
        jawaban_sementara: {
          Soal1: 'A',
          Soal2: 'C', // wrong
          Soal3: 'C,A', // right (PG Kompleks normalized)
          essay_1: 'Ini jawaban essay siswa'
        },
        pelanggaran: 1,
        updatedAt: 1000
      }
    ],
    now: 5000
  });

  assert.equal(result.finalStatus, STATUS_DIPAKSA_SELESAI);
  assert.equal(result.benarPg, 2); // Soal1 + Soal3
  assert.equal(result.nilaiAsli, 50); // 2/4 = 50
  assert.equal(result.terjawab, 4); // 3 PG + 1 essay
  assert.equal(result.totalSoal, 5);

  // Verify nilai doc payload sent to Nilai Akhir
  assert.equal(result.nilaiDocPayload.status, 'Dipaksa Selesai');
  assert.equal(result.nilaiDocPayload.dipaksa_selesai, true);
  assert.equal(result.nilaiDocPayload.nilai_pg, 50);
  assert.equal(result.nilaiDocPayload.nilai_asli, 50);
  assert.equal(result.nilaiDocPayload.status_koreksi, 'Belum Dikoreksi');
  assert.deepEqual(JSON.parse(result.nilaiDocPayload.jawaban_essay), {
    Soal1: 'A',
    Soal2: 'C',
    Soal3: 'C,A',
    essay_1: 'Ini jawaban essay siswa'
  });

  // Verify progres doc payload for Live Monitor
  assert.equal(result.progresUpdatePayload.status, 'Dipaksa Selesai');
  assert.equal(result.progresUpdatePayload.force_submit, true);
  assert.equal(result.progresUpdatePayload.dipaksa_selesai, true);
  assert.equal(result.progresUpdatePayload.terjawab, 4);
});

test('buildForceFinishPayloads merges late online client answers into existing force-finished nilai without losing manual scores', () => {
  const ujianData = {
    id_kelas: '1111',
    jml_soal: 2,
    jml_essay: 0,
    kunci_jawaban: { '1': 'A', '2': 'B' }
  };

  const result = buildForceFinishPayloads({
    idUjian: 'u1',
    idSiswa: 's1',
    kelasId: '1111',
    ujianData,
    existingNilaiData: {
      id_ujian: 'u1',
      id_siswa: 's1',
      nilai_pg: 50,
      nilai_asli: 50,
      nilai_katrol: 78,
      status: 'Dipaksa Selesai',
      dipaksa_selesai: true,
      jawaban_essay: JSON.stringify({ Soal1: 'A' }),
      createdAt: 1000
    },
    clientAnswers: { Soal1: 'A', Soal2: 'B' },
    now: 2000
  });

  assert.equal(result.finalStatus, 'Dipaksa Selesai');
  assert.equal(result.nilaiAsli, 100);
  assert.equal(result.terjawab, 2);
  assert.equal(result.nilaiDocPayload.nilai_katrol, 78);
  assert.equal(result.nilaiDocPayload.createdAt, 1000);
  assert.equal(result.nilaiDocPayload.status_koreksi, 'Tidak Ada Essay');
});

test('buildForceFinishPayloads preserves Terindikasi Curang if student was already flagged', () => {
  const result = buildForceFinishPayloads({
    idUjian: 'u1',
    idSiswa: 's1',
    ujianData: { jml_soal: 2, jml_essay: 0, kunci_jawaban: { '1': 'A', '2': 'B' } },
    progresDocs: [
      {
        status: 'Terindikasi Curang',
        terindikasi_curang: true,
        pelanggaran: 4,
        alasan_pelanggaran: 'Pindah tab',
        jawaban_sementara: { Soal1: 'A' }
      }
    ]
  });

  assert.equal(result.finalStatus, 'Terindikasi Curang');
  assert.equal(result.nilaiDocPayload.terindikasi_curang, true);
  assert.equal(result.nilaiDocPayload.nilai_asli, 50);
});

test('buildReopenExamPayload restores cheating-locked student to Sedang Mengerjakan while preserving all saved answers', () => {
  const now = 1_700_000_600_000;
  const started10MinAgo = now - 10 * 60_000;

  const result = buildReopenExamPayload({
    idUjian: 'u_bindo',
    idSiswa: 's_7a',
    ujianData: { jml_soal: 20, jml_essay: 5, durasi_menit: 90 },
    nilaiDocs: [
      {
        status: 'Terindikasi Curang',
        terindikasi_curang: true,
        pelanggaran: 4,
        jawaban_essay: JSON.stringify({
          Soal1: 'A',
          Soal2: 'B,D',
          essay_1: 'Jawaban essay tersimpan di nilai'
        }),
        createdAt: now - 60_000
      }
    ],
    progresDocs: [
      {
        status: 'Terindikasi Curang',
        terindikasi_curang: true,
        pelanggaran: 4,
        alasan_pelanggaran: 'Keluar fullscreen',
        started_at: started10MinAgo,
        jawaban_sementara: {
          Soal1: 'A',
          Soal3: 'C',
          essay_2: 'Jawaban essay nomor 2'
        },
        updatedAt: now - 30_000
      }
    ],
    now
  });

  assert.deepEqual(result.mergedJawaban, {
    Soal1: 'A',
    Soal2: 'B,D',
    Soal3: 'C',
    essay_1: 'Jawaban essay tersimpan di nilai',
    essay_2: 'Jawaban essay nomor 2'
  });
  assert.equal(result.terjawab, 5);
  assert.equal(result.totalSoal, 25);
  assert.equal(result.startedAt, started10MinAgo);
  assert.equal(result.progresRestorePayload.status, 'Sedang Mengerjakan');
  assert.equal(result.progresRestorePayload.terindikasi_curang, false);
  assert.equal(result.progresRestorePayload.pelanggaran, 0);
  assert.equal(result.progresRestorePayload.alasan_pelanggaran, '');
  assert.equal(result.progresRestorePayload.force_submit, false);
  assert.equal(result.progresRestorePayload.dipaksa_selesai, false);
  assert.deepEqual(result.progresRestorePayload.jawaban_sementara, result.mergedJawaban);
});

test('buildReopenExamPayload resets expired started_at so reopened student is not auto-submitted immediately', () => {
  const now = 1_700_010_000_000;
  const expiredStart = now - 120 * 60_000; // 2 hours ago on a 60-minute exam

  const result = buildReopenExamPayload({
    idUjian: 'u_ipa',
    idSiswa: 's_7b',
    ujianData: { jml_soal: 10, jml_essay: 2, durasi_menit: 60 },
    progresDocs: [
      {
        status: 'Terindikasi Curang',
        terindikasi_curang: true,
        pelanggaran: 4,
        started_at: expiredStart,
        jawaban_sementara: { Soal1: 'B', essay_1: 'Tetap tersimpan' },
        updatedAt: now - 10_000
      }
    ],
    now
  });

  assert.equal(result.startedAt, now);
  assert.equal(result.progresRestorePayload.started_at, now);
  assert.deepEqual(result.mergedJawaban, { Soal1: 'B', essay_1: 'Tetap tersimpan' });
  assert.equal(result.terjawab, 2);
});

