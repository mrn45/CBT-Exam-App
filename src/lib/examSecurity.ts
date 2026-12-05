export const MAX_VIOLATION_WARNINGS = 3;
export const VIOLATION_COOLDOWN_MS = 1500;
export const MOBILE_IDLE_SLEEP_MS = 12_000;
export const MOBILE_SLEEP_MIN_DURATION_MS = 4_500;
export const MOBILE_SLEEP_MAX_TICK_RATIO = 0.35;
export const MOBILE_SLEEP_TICK_GAP_MS = 3_500;

export interface ViolationEvaluationInput {
  currentCount: number;
  lastViolationAt: number;
  now: number;
  reason: string;
  maxWarnings?: number;
  cooldownMs?: number;
}

export interface ViolationEvaluationResult {
  ignored: boolean;
  nextCount: number;
  shouldForceSubmit: boolean;
  status: 'Sedang Mengerjakan' | 'Terindikasi Curang';
  remainingWarnings: number;
  reason: string;
  timestamp: number;
}

/**
 * Pure state transition for exam anti-cheat violations.
 * - Debounces simultaneous browser events (e.g., blur + visibilitychange) within `cooldownMs`.
 * - Violations 1..3 show a security warning (`shouldForceSubmit = false`).
 * - Violation > 3 (4th violation) forces exam submission with status `Terindikasi Curang`.
 */
export function evaluateViolation(input: ViolationEvaluationInput): ViolationEvaluationResult {
  const maxWarnings = input.maxWarnings ?? MAX_VIOLATION_WARNINGS;
  const cooldownMs = input.cooldownMs ?? VIOLATION_COOLDOWN_MS;
  const safeCount = Math.max(0, Math.floor(Number(input.currentCount) || 0));

  if (input.lastViolationAt > 0 && input.now - input.lastViolationAt < cooldownMs) {
    return {
      ignored: true,
      nextCount: safeCount,
      shouldForceSubmit: safeCount > maxWarnings,
      status: safeCount > maxWarnings ? 'Terindikasi Curang' : 'Sedang Mengerjakan',
      remainingWarnings: Math.max(0, maxWarnings - safeCount),
      reason: input.reason,
      timestamp: input.lastViolationAt
    };
  }

  const nextCount = safeCount + 1;
  const shouldForceSubmit = nextCount > maxWarnings;

  return {
    ignored: false,
    nextCount,
    shouldForceSubmit,
    status: shouldForceSubmit ? 'Terindikasi Curang' : 'Sedang Mengerjakan',
    remainingWarnings: Math.max(0, maxWarnings - nextCount),
    reason: input.reason,
    timestamp: input.now
  };
}

export interface DeviceDetectionInput {
  userAgent?: string;
  maxTouchPoints?: number;
  hasCoarsePointer?: boolean;
}

/**
 * Detects whether the student is taking the exam on a mobile phone / tablet.
 */
export function isMobileExamDevice(input: DeviceDetectionInput): boolean {
  const ua = String(input.userAgent || '');
  if (/Android|iPhone|iPad|iPod|Mobile|webOS|BlackBerry|IEMobile|Opera Mini/i.test(ua)) {
    return true;
  }
  return Boolean(input.hasCoarsePointer && (Number(input.maxTouchPoints) || 0) > 0);
}

export interface MobileVisibilityReturnInput {
  hiddenDurationMs: number;
  idleBeforeHideMs: number;
  heartbeatTicksWhileHidden: number;
  maxTickGapMs: number;
  wasFrozen: boolean;
  heartbeatIntervalMs?: number;
}

export interface MobileVisibilityReturnResult {
  isScreenSleep: boolean;
  classification: 'screen_sleep' | 'active_switch';
  reason: string;
}

/**
 * Classifies a mobile `visibilitychange` (hidden -> visible) cycle to distinguish
 * phone screen sleep/lock from active tab/app switching:
 * - Page `freeze` event fired -> OS suspended device (screen sleep)
 * - Long idle period (>= 12s without interaction) before hiding -> auto screen timeout (screen sleep)
 * - Timer suspension / large heartbeat clock gap during absence (>= 4.5s) -> CPU slept (screen sleep)
 * - Otherwise (recent user interaction + CPU remained awake ticking) -> active tab/app switch (violation)
 */
export function classifyMobileVisibilityReturn(
  input: MobileVisibilityReturnInput
): MobileVisibilityReturnResult {
  const intervalMs = input.heartbeatIntervalMs ?? 1000;
  const hiddenMs = Math.max(0, Number(input.hiddenDurationMs) || 0);
  const idleMs = Math.max(0, Number(input.idleBeforeHideMs) || 0);
  const ticks = Math.max(0, Number(input.heartbeatTicksWhileHidden) || 0);
  const maxGap = Math.max(0, Number(input.maxTickGapMs) || 0);

  if (input.wasFrozen) {
    return {
      isScreenSleep: true,
      classification: 'screen_sleep',
      reason: 'Perangkat masuk mode sleep (browser freeze)'
    };
  }

  if (idleMs >= MOBILE_IDLE_SLEEP_MS) {
    return {
      isScreenSleep: true,
      classification: 'screen_sleep',
      reason: 'Layar HP mati otomatis karena tidak ada sentuhan saat membaca soal'
    };
  }

  if (hiddenMs >= MOBILE_SLEEP_MIN_DURATION_MS) {
    const expectedTicks = Math.max(1, Math.floor(hiddenMs / intervalMs));
    const tickRatio = ticks / expectedTicks;
    if (tickRatio < MOBILE_SLEEP_MAX_TICK_RATIO || maxGap >= MOBILE_SLEEP_TICK_GAP_MS) {
      return {
        isScreenSleep: true,
        classification: 'screen_sleep',
        reason: 'Layar HP mati / terkunci (timer perangkat tertunda)'
      };
    }
  }

  return {
    isScreenSleep: false,
    classification: 'active_switch',
    reason: 'Terdeteksi berpindah tab, membuka tab baru, atau membuka aplikasi lain!'
  };
}

export const ESSAY_INTERACTION_GRACE_MS = 4_000;

/**
 * Checks whether an element tag name corresponds to a text-entry control (essay textarea or text input).
 */
export function isEditableElementTag(tagName?: string | null): boolean {
  if (!tagName) return false;
  const upper = String(tagName).toUpperCase();
  return upper === 'TEXTAREA' || upper === 'INPUT';
}

const NON_TEXT_INPUT_TYPES = new Set([
  'radio',
  'checkbox',
  'button',
  'submit',
  'reset',
  'file',
  'range',
  'color',
  'hidden',
  'image'
]);

/**
 * Checks whether a DOM element is an actual text-entry control (essay textarea or text input),
 * excluding radio/checkbox controls used by PG / PG Kompleks questions.
 */
export function isTextEntryElement(
  el?: { tagName?: string | null; type?: string | null } | null
): boolean {
  if (!el || !el.tagName) return false;
  const upper = String(el.tagName).toUpperCase();
  if (upper === 'TEXTAREA') return true;
  if (upper === 'INPUT') {
    const inputType = String(el.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  return false;
}

/**
 * Determines whether a transient browser security event (fullscreen exit, viewport resize,
 * IME/keyboard blur) should be ignored because the student is actively typing or just finished
 * interacting with an essay textarea.
 */
export function shouldIgnoreSecurityEventDuringEssay(params: {
  isEssayFocused: boolean;
  lastEssayInteractionAt: number;
  now: number;
  graceMs?: number;
}): boolean {
  if (params.isEssayFocused) return true;
  const graceMs = params.graceMs ?? ESSAY_INTERACTION_GRACE_MS;
  if (params.lastEssayInteractionAt > 0 && params.now - params.lastEssayInteractionAt <= graceMs) {
    return true;
  }
  return false;
}

/**
 * Detects split-screen / floating window resizing on mobile while ignoring
 * normal orientation flips and virtual keyboard appearance/retraction on essay inputs.
 */
export function isSuspiciousMobileSplitScreen(params: {
  initialWidth: number;
  initialHeight: number;
  currentWidth: number;
  currentHeight: number;
  isTextInputFocused: boolean;
  isEssayInteracting?: boolean;
}): boolean {
  const {
    initialWidth,
    initialHeight,
    currentWidth,
    currentHeight,
    isTextInputFocused,
    isEssayInteracting
  } = params;
  if (initialWidth <= 0 || initialHeight <= 0 || currentWidth <= 0 || currentHeight <= 0) {
    return false;
  }

  // Never flag split-screen while student is interacting with an essay textarea / soft keyboard
  if (isTextInputFocused || isEssayInteracting) {
    return false;
  }

  // Orientation change (portrait <-> landscape): width & height swapped
  const wasPortrait = initialHeight >= initialWidth;
  const isPortrait = currentHeight >= currentWidth;
  if (wasPortrait !== isPortrait) {
    return false;
  }

  const widthRatio = currentWidth / initialWidth;
  const heightRatio = currentHeight / initialHeight;

  // Horizontal split-screen (width shrinks dramatically)
  if (widthRatio < 0.72) {
    return true;
  }

  // Vertical split-screen (height shrinks dramatically without typing in a textarea/input)
  if (heightRatio < 0.65) {
    return true;
  }

  return false;
}

export interface ShortcutKeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isTextInput?: boolean;
}

export interface BlockedShortcutResult {
  blocked: boolean;
  countsAsViolation: boolean;
  reason: string;
}

/**
 * Inspects keyboard combinations during an active exam.
 * Blocks new-tab/new-window/close-tab/DevTools/copy-paste shortcuts and flags tab/window attempts as violations.
 * Preserves international AltGr character typing inside essay inputs.
 */
export function inspectExamShortcut(e: ShortcutKeyLike): BlockedShortcutResult {
  const key = (e.key || '').toLowerCase();
  const isAltGr = Boolean(e.ctrlKey && e.altKey);
  if (e.isTextInput && isAltGr) {
    return { blocked: false, countsAsViolation: false, reason: '' };
  }

  const mod = Boolean(e.ctrlKey || e.metaKey);

  // New tab, new window, reopen closed tab, switch tab
  if (mod && key === 't') {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba membuka tab baru (Ctrl/Cmd + T) saat ujian berlangsung'
    };
  }
  if (mod && key === 'n') {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba membuka jendela browser baru (Ctrl/Cmd + N) saat ujian berlangsung'
    };
  }
  if (mod && key === 'w') {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba menutup tab ujian (Ctrl/Cmd + W) saat ujian berlangsung'
    };
  }
  if (mod && key === 'tab') {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba berpindah tab browser (Ctrl + Tab) saat ujian berlangsung'
    };
  }
  if (e.altKey && key === 'tab') {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba berpindah aplikasi (Alt + Tab) saat ujian berlangsung'
    };
  }

  // DevTools & View Source
  if (
    key === 'f12' ||
    (mod && e.shiftKey && ['i', 'j', 'c'].includes(key)) ||
    (mod && key === 'u')
  ) {
    return {
      blocked: true,
      countsAsViolation: true,
      reason: 'Mencoba membuka Developer Tools / Inspect Element saat ujian berlangsung'
    };
  }

  // Copy / Cut / Paste
  if (mod && ['c', 'v', 'x'].includes(key)) {
    return {
      blocked: true,
      countsAsViolation: false,
      reason: 'Fitur salin/tempel dinonaktifkan selama ujian berlangsung'
    };
  }

  return { blocked: false, countsAsViolation: false, reason: '' };
}

/**
 * Determines whether a monitor row represents a cheating-flagged student.
 */
export function isCheatingStatus(row: {
  status?: string;
  terindikasi_curang?: boolean;
  pelanggaran?: number;
}): boolean {
  if (row.terindikasi_curang === true) return true;
  if (typeof row.status === 'string' && row.status.toLowerCase().includes('curang')) return true;
  if (Number(row.pelanggaran) > MAX_VIOLATION_WARNINGS) return true;
  return false;
}
