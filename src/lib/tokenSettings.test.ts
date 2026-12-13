import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isTokenFeatureEnabled,
  isKatrolFeatureEnabled,
  shouldRequireStudentToken,
  evaluateTokenVerification,
  sanitizeSettingsPayload
} from './tokenSettings';

test('isTokenFeatureEnabled parses boolean, string, numeric, and missing values accurately', () => {
  assert.equal(isTokenFeatureEnabled({ fitur_token: false }), false);
  assert.equal(isTokenFeatureEnabled({ fitur_token: 'false' }), false);
  assert.equal(isTokenFeatureEnabled({ fitur_token: 'OFF' }), false);
  assert.equal(isTokenFeatureEnabled({ fitur_token: 0 }), false);
  assert.equal(isTokenFeatureEnabled({ fitur_token: '0' }), false);

  assert.equal(isTokenFeatureEnabled({ fitur_token: true }), true);
  assert.equal(isTokenFeatureEnabled({ fitur_token: 'true' }), true);
  assert.equal(isTokenFeatureEnabled({ fitur_token: 1 }), true);
  assert.equal(isTokenFeatureEnabled({}), true);
  assert.equal(isTokenFeatureEnabled(null), true);
});

test('shouldRequireStudentToken enforces token strictly for all students when ON and never when OFF', () => {
  // When OFF, NO student ever needs a token regardless of casing
  assert.equal(shouldRequireStudentToken({ role: 'Siswa', settings: { fitur_token: false } }), false);
  assert.equal(shouldRequireStudentToken({ role: 'siswa', settings: { fitur_token: 'false' } }), false);

  // When ON, students require token, while Admin/Pengawas never do
  assert.equal(shouldRequireStudentToken({ role: 'Siswa', settings: { fitur_token: true } }), true);
  assert.equal(shouldRequireStudentToken({ role: 'Admin', settings: { fitur_token: true } }), false);
  assert.equal(shouldRequireStudentToken({ role: 'Pengawas', settings: { fitur_token: true } }), false);
});

test('evaluateTokenVerification bypasses token check immediately when fitur_token is OFF', () => {
  const bypassed = evaluateTokenVerification({
    inputToken: '',
    settings: { fitur_token: false, current_token: 'ABC123', token_expiry: 0 },
    now: 5000
  });
  assert.equal(bypassed.valid, true);
  assert.equal(bypassed.bypassed, true);

  const validWhenOn = evaluateTokenVerification({
    inputToken: ' abc123 ',
    settings: { fitur_token: true, current_token: 'ABC123', token_expiry: 10_000 },
    now: 5000
  });
  assert.equal(validWhenOn.valid, true);
  assert.equal(validWhenOn.bypassed, false);

  const expiredWhenOn = evaluateTokenVerification({
    inputToken: 'ABC123',
    settings: { fitur_token: true, current_token: 'ABC123', token_expiry: 4000 },
    now: 5000
  });
  assert.equal(expiredWhenOn.valid, false);
  assert.equal(expiredWhenOn.bypassed, false);
});

test('sanitizeSettingsPayload strips undefined fields and coerces fitur_token to strict boolean', () => {
  const sanitized = sanitizeSettingsPayload({
    appName: 'CBT SMART APP',
    adminName: undefined,
    namaSekolah: 'SMP Islam Assyafiiyah',
    fitur_token: 'false',
    fitur_katrol: 1,
    tampilkan_jawaban_benar: false
  });

  assert.equal('adminName' in sanitized, false);
  assert.equal(sanitized.fitur_token, false);
  assert.equal(sanitized.fitur_katrol, true);
  assert.equal(sanitized.tampilkan_jawaban_benar, false);
});

test('isKatrolFeatureEnabled parses boolean, string, numeric, and missing values accurately', () => {
  assert.equal(isKatrolFeatureEnabled(undefined), true);
  assert.equal(isKatrolFeatureEnabled({}), true);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: true }), true);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: false }), false);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: 'false' }), false);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: 'OFF' }), false);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: 0 }), false);
  assert.equal(isKatrolFeatureEnabled({ fitur_katrol: 1 }), true);
  assert.equal(sanitizeSettingsPayload({ fitur_katrol: 'false' }).fitur_katrol, false);
});
