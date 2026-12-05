import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateViolation,
  inspectExamShortcut,
  isCheatingStatus,
  isMobileExamDevice,
  classifyMobileVisibilityReturn,
  isSuspiciousMobileSplitScreen,
  isEditableElementTag,
  isTextEntryElement,
  shouldIgnoreSecurityEventDuringEssay,
  ESSAY_INTERACTION_GRACE_MS,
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

test('inspectExamShortcut blocks and flags tab/window/devtools shortcuts while keeping essay typing safe', () => {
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

  const normalTyping = inspectExamShortcut({ key: 'a', isTextInput: true });
  assert.equal(normalTyping.blocked, false);
  assert.equal(normalTyping.countsAsViolation, false);

  // AltGr international character typing inside essay textarea must never trigger violation
  const altGrTyping = inspectExamShortcut({ key: '@', ctrlKey: true, altKey: true, isTextInput: true });
  assert.equal(altGrTyping.blocked, false);
  assert.equal(altGrTyping.countsAsViolation, false);
});

test('isCheatingStatus detects cheating across status, flag, and violation count', () => {
  assert.equal(isCheatingStatus({ status: 'Terindikasi Curang' }), true);
  assert.equal(isCheatingStatus({ terindikasi_curang: true }), true);
  assert.equal(isCheatingStatus({ pelanggaran: MAX_VIOLATION_WARNINGS + 1 }), true);
  assert.equal(isCheatingStatus({ status: 'Sedang Mengerjakan', pelanggaran: 3 }), false);
  assert.equal(isCheatingStatus({ status: 'Selesai', pelanggaran: 0 }), false);
});

test('isMobileExamDevice distinguishes mobile phones from desktop browsers', () => {
  assert.equal(
    isMobileExamDevice({ userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-A536E) AppleWebKit/537.36 Mobile' }),
    true
  );
  assert.equal(
    isMobileExamDevice({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' }),
    true
  );
  assert.equal(
    isMobileExamDevice({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0', maxTouchPoints: 0, hasCoarsePointer: false }),
    false
  );
});

test('classifyMobileVisibilityReturn ignores phone sleep/screen-off but flags active tab/app switching', () => {
  // 1. Phone auto-sleep after student reads question for 15s without touching screen
  const idleSleep = classifyMobileVisibilityReturn({
    hiddenDurationMs: 8000,
    idleBeforeHideMs: 15000,
    heartbeatTicksWhileHidden: 2,
    maxTickGapMs: 1200,
    wasFrozen: false
  });
  assert.equal(idleSleep.isScreenSleep, true);
  assert.equal(idleSleep.classification, 'screen_sleep');

  // 2. Phone screen locked manually via power button -> OS suspends timers (0 ticks in 10s)
  const lockedSleep = classifyMobileVisibilityReturn({
    hiddenDurationMs: 10000,
    idleBeforeHideMs: 2000,
    heartbeatTicksWhileHidden: 0,
    maxTickGapMs: 10000,
    wasFrozen: false
  });
  assert.equal(lockedSleep.isScreenSleep, true);

  // 3. Browser explicitly froze page during OS sleep
  const frozenSleep = classifyMobileVisibilityReturn({
    hiddenDurationMs: 3000,
    idleBeforeHideMs: 1500,
    heartbeatTicksWhileHidden: 0,
    maxTickGapMs: 3000,
    wasFrozen: true
  });
  assert.equal(frozenSleep.isScreenSleep, true);

  // 4. Student actively switches to another browser tab / app (screen stays ON, CPU awake & ticking)
  const activeCheat = classifyMobileVisibilityReturn({
    hiddenDurationMs: 10000,
    idleBeforeHideMs: 2000,
    heartbeatTicksWhileHidden: 9,
    maxTickGapMs: 1100,
    wasFrozen: false
  });
  assert.equal(activeCheat.isScreenSleep, false);
  assert.equal(activeCheat.classification, 'active_switch');

  // 5. Quick 2-second peek at another tab right after interacting -> still flagged
  const quickPeek = classifyMobileVisibilityReturn({
    hiddenDurationMs: 2000,
    idleBeforeHideMs: 1000,
    heartbeatTicksWhileHidden: 1,
    maxTickGapMs: 1000,
    wasFrozen: false
  });
  assert.equal(quickPeek.isScreenSleep, false);
});

test('isSuspiciousMobileSplitScreen catches split-screen while allowing rotation and essay keyboard/grace window', () => {
  // Portrait -> Landscape rotation is allowed
  assert.equal(
    isSuspiciousMobileSplitScreen({
      initialWidth: 390,
      initialHeight: 844,
      currentWidth: 844,
      currentHeight: 390,
      isTextInputFocused: false
    }),
    false
  );

  // Virtual keyboard while typing essay is allowed
  assert.equal(
    isSuspiciousMobileSplitScreen({
      initialWidth: 390,
      initialHeight: 844,
      currentWidth: 390,
      currentHeight: 450,
      isTextInputFocused: true
    }),
    false
  );

  // Keyboard closing / IME animation right after essay blur (within grace window) is allowed
  assert.equal(
    isSuspiciousMobileSplitScreen({
      initialWidth: 390,
      initialHeight: 844,
      currentWidth: 390,
      currentHeight: 430,
      isTextInputFocused: false,
      isEssayInteracting: true
    }),
    false
  );

  // Vertical split-screen (not typing in essay) is flagged
  assert.equal(
    isSuspiciousMobileSplitScreen({
      initialWidth: 390,
      initialHeight: 844,
      currentWidth: 390,
      currentHeight: 420,
      isTextInputFocused: false,
      isEssayInteracting: false
    }),
    true
  );
});

test('shouldIgnoreSecurityEventDuringEssay exempts active essay focus and brief post-blur keyboard retraction window', () => {
  assert.equal(isEditableElementTag('TEXTAREA'), true);
  assert.equal(isEditableElementTag('input'), true);
  assert.equal(isEditableElementTag('DIV'), false);

  assert.equal(isTextEntryElement({ tagName: 'TEXTAREA' }), true);
  assert.equal(isTextEntryElement({ tagName: 'INPUT', type: 'text' }), true);
  assert.equal(isTextEntryElement({ tagName: 'INPUT', type: 'radio' }), false);
  assert.equal(isTextEntryElement({ tagName: 'INPUT', type: 'checkbox' }), false);
  assert.equal(isTextEntryElement({ tagName: 'DIV' }), false);

  // Actively focused in essay textarea -> always exempted
  assert.equal(
    shouldIgnoreSecurityEventDuringEssay({
      isEssayFocused: true,
      lastEssayInteractionAt: 0,
      now: 10_000
    }),
    true
  );

  // Blurred 1.5s ago while Android soft keyboard retracts -> exempted within grace window
  assert.equal(
    shouldIgnoreSecurityEventDuringEssay({
      isEssayFocused: false,
      lastEssayInteractionAt: 10_000,
      now: 11_500
    }),
    true
  );

  // Blurred long ago (past grace window) -> normal anti-cheat resumes
  assert.equal(
    shouldIgnoreSecurityEventDuringEssay({
      isEssayFocused: false,
      lastEssayInteractionAt: 10_000,
      now: 10_000 + ESSAY_INTERACTION_GRACE_MS + 500
    }),
    false
  );
});


