export const MAX_VIOLATION_WARNINGS = 3;
export const VIOLATION_COOLDOWN_MS = 1500;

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

export interface ShortcutKeyLike {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}

export interface BlockedShortcutResult {
  blocked: boolean;
  countsAsViolation: boolean;
  reason: string;
}

/**
 * Inspects keyboard combinations during an active exam.
 * Blocks new-tab/new-window/close-tab/DevTools/copy-paste shortcuts and flags tab/window attempts as violations.
 */
export function inspectExamShortcut(e: ShortcutKeyLike): BlockedShortcutResult {
  const key = (e.key || '').toLowerCase();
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
