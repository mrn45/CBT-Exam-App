import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_COLLECTIONS,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  buildBackupPayload,
  parseAndValidateBackupJson,
  chunkArray,
  computeRestorePlan,
  formatBackupFilename,
  sanitizeDocumentData,
} from './backupRestore';

test('BACKUP_COLLECTIONS covers all 12 core Firestore collections', () => {
  const ids = BACKUP_COLLECTIONS.map((c) => c.id);
  const expected = [
    'settings',
    'users',
    'kelas',
    'mapel',
    'guru',
    'siswa',
    'capaian_pembelajaran',
    'ujian',
    'soal',
    'nilai',
    'progres',
    'log_aktivitas',
  ];
  assert.deepEqual(ids, expected);
});

test('sanitizeDocumentData removes undefined, NaN, and prototype pollution keys while converting Timestamp-like objects', () => {
  const raw: Record<string, any> = {
    nama: 'Budi',
    nilai: 95,
    brokenNum: Number.NaN,
    emptyField: undefined,
    created: { toDate: () => new Date('2026-06-01T10:00:00.000Z') },
    nested: { ok: true, skip: undefined },
    arr: [1, undefined, 'A'],
  };
  Object.defineProperty(raw, 'constructor', { value: 'evil', enumerable: true });

  const clean = sanitizeDocumentData(raw);
  assert.equal(clean.nama, 'Budi');
  assert.equal(clean.nilai, 95);
  assert.equal(clean.brokenNum, 0);
  assert.equal('emptyField' in clean, false);
  assert.equal(clean.created, '2026-06-01T10:00:00.000Z');
  assert.deepEqual(clean.nested, { ok: true });
  assert.deepEqual(clean.arr, [1, 'A']);
  assert.equal(Object.prototype.hasOwnProperty.call(clean, 'constructor'), false);
});

test('buildBackupPayload and parseAndValidateBackupJson round-trip cleanly with accurate counts', () => {
  const payload = buildBackupPayload({
    exportedBy: 'Administrator',
    appName: 'CBT SMART APP',
    schoolName: 'SMP Islam Assyafiiyah',
    exportedAt: '2026-12-09T10:00:00.000Z',
    collections: {
      settings: [{ id: 'global', data: { appName: 'CBT SMART APP', fitur_token: false } }],
      users: [{ id: 'U1', data: { username: 'admin', role: 'Admin', nama: 'Administrator' } }],
      siswa: [
        { id: 'S1', data: { nama: 'Ali', kelas: 'VII' } },
        { id: 'S2', data: { nama: 'Siti', kelas: 'VIII' } },
      ],
    },
  });

  assert.equal(payload.format, BACKUP_FORMAT);
  assert.equal(payload.version, BACKUP_VERSION);
  assert.equal(payload.summary.totalDocuments, 4);
  assert.equal(payload.summary.counts.siswa, 2);
  assert.equal(payload.summary.counts.ujian, 0);

  const parsed = parseAndValidateBackupJson(JSON.stringify(payload));
  assert.equal(parsed.valid, true);
  assert.equal(parsed.payload?.summary.totalDocuments, 4);
  assert.equal(parsed.payload?.collections.siswa.length, 2);
  assert.equal(parsed.payload?.collections.settings[0].data.fitur_token, false);
});

test('parseAndValidateBackupJson rejects corrupted, foreign, or malformed backup files', () => {
  assert.equal(parseAndValidateBackupJson('').valid, false);
  assert.equal(parseAndValidateBackupJson('{not-json').valid, false);
  assert.equal(parseAndValidateBackupJson(JSON.stringify({ format: 'other-app', version: 1, collections: {} })).valid, false);
  assert.equal(parseAndValidateBackupJson(JSON.stringify({ format: BACKUP_FORMAT, version: 99, collections: {} })).valid, false);
  assert.equal(
    parseAndValidateBackupJson(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        collections: {
          siswa: [{ id: 'bad/id', data: { nama: 'X' } }],
        },
      })
    ).valid,
    false
  );
  assert.equal(
    parseAndValidateBackupJson(
      JSON.stringify({
        format: BACKUP_FORMAT,
        version: BACKUP_VERSION,
        collections: {
          siswa: 'not-an-array',
        },
      })
    ).valid,
    false
  );
});

test('chunkArray splits large document batches strictly under Firestore 500-op limit', () => {
  const items = Array.from({ length: 1050 }, (_, i) => i);
  const chunks = chunkArray(items, 400);
  assert.equal(chunks.length, 3);
  assert.equal(chunks[0].length, 400);
  assert.equal(chunks[1].length, 400);
  assert.equal(chunks[2].length, 250);
});

test('computeRestorePlan handles merge mode and replace mode with Admin lockout protection', () => {
  // Merge mode never deletes existing documents
  const mergePlan = computeRestorePlan({
    collection: 'siswa',
    backupDocs: [{ id: 'S1', data: { nama: 'Ali Baru' } }],
    existingDocs: [
      { id: 'S1', data: { nama: 'Ali Lama' } },
      { id: 'S2', data: { nama: 'Budi' } },
    ],
    mode: 'merge',
  });
  assert.equal(mergePlan.toWrite.length, 1);
  assert.deepEqual(mergePlan.toDeleteIds, []);

  // Replace mode deletes stale IDs not present in backup
  const replacePlan = computeRestorePlan({
    collection: 'siswa',
    backupDocs: [{ id: 'S1', data: { nama: 'Ali Baru' } }],
    existingDocs: [
      { id: 'S1', data: { nama: 'Ali Lama' } },
      { id: 'S2', data: { nama: 'Budi' } },
    ],
    mode: 'replace',
  });
  assert.equal(replacePlan.toWrite.length, 1);
  assert.deepEqual(replacePlan.toDeleteIds, ['S2']);

  // Replace mode on users protects existing Admin accounts if backup has 0 Admins
  const safeAdminPlan = computeRestorePlan({
    collection: 'users',
    backupDocs: [],
    existingDocs: [
      { id: 'U1', data: { role: 'Admin', username: 'admin' } },
      { id: 'U9', data: { role: 'Siswa', username: 'temp' } },
    ],
    mode: 'replace',
  });
  assert.deepEqual(safeAdminPlan.protectedAdminIds, ['U1']);
  assert.deepEqual(safeAdminPlan.toDeleteIds, ['U9']);
});

test('formatBackupFilename builds clean filesystem-safe timestamped filenames', () => {
  const dt = new Date(2026, 11, 9, 14, 5);
  assert.equal(
    formatBackupFilename('SMP Islam Assyafiiyah!', dt),
    'backup-smp-islam-assyafiiyah-2026-12-09_1405.json'
  );
});
