import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveExamDurations,
  resolveExamStartTime,
  computeExamTimerState
} from './examTimer';

test('resolveExamDurations reads durasi_menit/durasi and min_kumpul/minimal_waktu cleanly', () => {
  assert.deepEqual(resolveExamDurations({ durasi_menit: 90, min_kumpul: 40 }), {
    durasiMenit: 90,
    minKumpulMenit: 40
  });
  assert.deepEqual(resolveExamDurations({ durasi: 60, minimal_waktu: 20 }), {
    durasiMenit: 60,
    minKumpulMenit: 20
  });
});

test('resolveExamStartTime prioritizes Firestore started_at and guards against future clock skew', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    resolveExamStartTime({ progresStartedAt: now - 60_000, cachedStartedAt: now - 10_000, now }),
    now - 60_000
  );
  assert.equal(
    resolveExamStartTime({ progresStartedAt: undefined, cachedStartedAt: now - 15_000, now }),
    now - 15_000
  );
  assert.equal(
    resolveExamStartTime({ progresStartedAt: now + 99_000, now }),
    now
  );
});

test('computeExamTimerState keeps exam countdown and min-submit countdown strictly synchronized', () => {
  const start = 1_700_000_000_000;

  // At t = 0s (90m duration, 40m min_kumpul)
  const t0 = computeExamTimerState({ startedAt: start, now: start, durasiMenit: 90, minKumpulMenit: 40 });
  assert.equal(t0.timeLeftSec, 5400);
  assert.equal(t0.minSubmitRemainingSec, 2400);
  assert.equal(t0.canSubmit, false);
  assert.equal(t0.isTimeUp, false);

  // At t = 125s (2m 5s elapsed) — BOTH tick down by exactly 125s
  const t125 = computeExamTimerState({ startedAt: start, now: start + 125_000, durasiMenit: 90, minKumpulMenit: 40 });
  assert.equal(t125.timeLeftSec, 5400 - 125);
  assert.equal(t125.minSubmitRemainingSec, 2400 - 125);
  assert.equal(t125.timeLeftSec - t125.minSubmitRemainingSec, 3000); // constant 50m difference!
  assert.equal(t125.canSubmit, false);

  // At t = 40m exactly (after phone sleep or normal ticking) — unlocks submit cleanly
  const t40m = computeExamTimerState({ startedAt: start, now: start + 40 * 60_000, durasiMenit: 90, minKumpulMenit: 40 });
  assert.equal(t40m.timeLeftSec, 50 * 60);
  assert.equal(t40m.minSubmitRemainingSec, 0);
  assert.equal(t40m.canSubmit, true);
  assert.equal(t40m.isTimeUp, false);

  // At t = 90m — exam time up
  const t90m = computeExamTimerState({ startedAt: start, now: start + 90 * 60_000, durasiMenit: 90, minKumpulMenit: 40 });
  assert.equal(t90m.timeLeftSec, 0);
  assert.equal(t90m.minSubmitRemainingSec, 0);
  assert.equal(t90m.canSubmit, true);
  assert.equal(t90m.isTimeUp, true);
});
