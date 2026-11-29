import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateViolation,
  inspectExamShortcut,
  isCheatingStatus,
  MAX_VIOLATION_WARNINGS
} from './examSecurity';

test('evaluateViolation allows 3 warnings and force-submits on the 4th violation (> 3)', () => {
  // 1st violation
  const v1 = evaluateViolation({
    currentCount: 0,
    lastViolationAt: 0,
    now: 1000,
    reason: 'Berpindah tab atau meminimalkan browser'
  });
  assert.equal(v1.ignored, false);
  assert.equal(v1.nextCount, 1);
  assert.equal(v1.shouldForceSubmit, false);
  assert.equal(v1.status, 'Sedang Mengerjakan');
  assert.equal(v1.remainingWarnings, 2);

  // 2nd violation after cooldown
  const v2 = evaluateViolation({
    currentCount: v1.nextCount,
    lastViolationAt: v1.timestamp,
    now: 3000,
    reason: 'Berpindah tab atau meminimalkan browser'
  });
  assert.equal(v2.nextCount, 2);
  assert.equal(v2.shouldForceSubmit, false);
  assert.equal(v2.remainingWarnings, 1);

  // 3rd violation (final warning)
  const v3 = evaluateViolation({
    currentCount: v2.nextCount,
    lastViolationAt: v2.timestamp,
    now: 5000,
    reason: 'Meminimalkan browser'
  });
  assert.equal(v3.nextCount, 3);
  assert.equal(v3.shouldForceSubmit, false);
  assert.equal(v3.status, 'Sedang Mengerjakan');
  assert.equal(v3.remainingWarnings, 0);

  // 4th violation (> 3) -> force submit + Terindikasi Curang
  const v4 = evaluateViolation({
    currentCount: v3.nextCount,
    lastViolationAt: v3.timestamp,
    now: 7000,
    reason: 'Membuka tab baru'
  });
  assert.equal(v4.ignored, false);
  assert.equal(v4.nextCount, 4);
  assert.equal(v4.shouldForceSubmit, true);
  assert.equal(v4.status, 'Terindikasi Curang');
});

test('evaluateViolation debounces simultaneous blur + visibilitychange within cooldown', () => {
  const first = evaluateViolation({
    currentCount: 0,
    lastViolationAt: 0,
    now: 10000,
    reason: 'Keluar dari jendela ujian'
  });
  assert.equal(first.nextCount, 1);

  const duplicate = evaluateViolation({
    currentCount: first.nextCount,
    lastViolationAt: first.timestamp,
    now: 10120, // 120ms later (e.g., visibilitychange right after blur)
    reason: 'Berpindah tab'
  });
  assert.equal(duplicate.ignored, true);
  assert.equal(duplicate.nextCount, 1);
  assert.equal(duplicate.shouldForceSubmit, false);
});

test('inspectExamShortcut blocks and flags tab/window/devtools shortcuts', () => {
  const newTab = inspectExamShortcut({ key: 't', ctrlKey: true });
  assert.equal(newTab.blocked, true);
  assert.equal(newTab.countsAsViolation, true);

  const newWin = inspectExamShortcut({ key: 'N', metaKey: true });
  assert.equal(newWin.blocked, true);
  assert.equal(newWin.countsAsViolation, true);

  const devTools = inspectExamShortcut({ key: 'F12' });
  assert.equal(devTools.blocked, true);
  assert.equal(devTools.countsAsViolation, true);

  const copy = inspectExamShortcut({ key: 'c', ctrlKey: true });
  assert.equal(copy.blocked, true);
  assert.equal(copy.countsAsViolation, false);

  const normalTyping = inspectExamShortcut({ key: 'a' });
  assert.equal(normalTyping.blocked, false);
  assert.equal(normalTyping.countsAsViolation, false);
});

test('isCheatingStatus detects cheating across status, flag, and violation count', () => {
  assert.equal(isCheatingStatus({ status: 'Terindikasi Curang' }), true);
  assert.equal(isCheatingStatus({ terindikasi_curang: true }), true);
  assert.equal(isCheatingStatus({ pelanggaran: MAX_VIOLATION_WARNINGS + 1 }), true);
  assert.equal(isCheatingStatus({ status: 'Sedang Mengerjakan', pelanggaran: 3 }), false);
  assert.equal(isCheatingStatus({ status: 'Selesai', pelanggaran: 0 }), false);
});
