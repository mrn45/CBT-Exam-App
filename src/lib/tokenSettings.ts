/**
 * Pure, deterministic helpers for the student login token ON/OFF feature.
 * Ensures consistent token enforcement across all student login paths, browsers,
 * and cached/stale sessions.
 */

export interface TokenSettingsLike {
  fitur_token?: unknown;
  current_token?: unknown;
  token_expiry?: unknown;
}

/**
 * Parses `settings.fitur_token` safely across booleans, strings, and numbers.
 * Defaults to `true` only when the field is absent/undefined.
 */
export function isTokenFeatureEnabled(settings?: TokenSettingsLike | null): boolean {
  if (!settings || settings.fitur_token === undefined || settings.fitur_token === null) {
    return true;
  }
  const raw = settings.fitur_token;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no' || normalized === 'nonaktif') {
      return false;
    }
    if (normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes' || normalized === 'aktif') {
      return true;
    }
  }
  return Boolean(raw);
}

/**
 * Parses `settings.fitur_katrol` safely across booleans, strings, and numbers.
 * Defaults to `true` only when the field is absent/undefined.
 */
export function isKatrolFeatureEnabled(settings?: { fitur_katrol?: unknown } | null): boolean {
  if (!settings || settings.fitur_katrol === undefined || settings.fitur_katrol === null) {
    return true;
  }
  const raw = settings.fitur_katrol;
  if (typeof raw === 'boolean') return raw;
  if (typeof raw === 'number') return raw !== 0;
  if (typeof raw === 'string') {
    const normalized = raw.trim().toLowerCase();
    if (normalized === 'false' || normalized === '0' || normalized === 'off' || normalized === 'no' || normalized === 'nonaktif') {
      return false;
    }
    if (normalized === 'true' || normalized === '1' || normalized === 'on' || normalized === 'yes' || normalized === 'aktif') {
      return true;
    }
  }
  return Boolean(raw);
}

/**
 * Determines whether a login attempt must pass through token verification.
 * Only students (`role === 'Siswa'`, case-insensitive) require a token, and ONLY when
 * `fitur_token` is enabled.
 */
export function shouldRequireStudentToken(params: {
  role?: string | null;
  settings?: TokenSettingsLike | null;
}): boolean {
  const roleNorm = String(params.role || '').trim().toLowerCase();
  if (roleNorm !== 'siswa') return false;
  return isTokenFeatureEnabled(params.settings);
}

export interface TokenVerificationResult {
  valid: boolean;
  bypassed: boolean;
  message?: string;
}

/**
 * Evaluates a student's token submission against the latest server settings.
 * If the Admin has turned `fitur_token` OFF, verification automatically succeeds
 * (`bypassed: true`) so no student stuck on an open token prompt is blocked.
 */
export function evaluateTokenVerification(params: {
  inputToken?: string | null;
  settings?: TokenSettingsLike | null;
  now?: number;
}): TokenVerificationResult {
  if (params.settings && !isTokenFeatureEnabled(params.settings)) {
    return { valid: true, bypassed: true };
  }

  if (!params.settings) {
    return { valid: false, bypassed: false, message: 'Pengaturan token tidak ditemukan!' };
  }

  const submitted = String(params.inputToken || '').trim().toUpperCase();
  const activeToken = String(params.settings.current_token || '').trim().toUpperCase();
  const expiry = Number(params.settings.token_expiry) || 0;
  const nowMs = params.now ?? Date.now();

  if (!submitted || !activeToken) {
    return { valid: false, bypassed: false, message: 'Token Salah atau Kedaluwarsa!' };
  }

  if (submitted === activeToken && nowMs < expiry) {
    return { valid: true, bypassed: false };
  }

  return { valid: false, bypassed: false, message: 'Token Salah atau Kedaluwarsa!' };
}

/**
 * Strips undefined properties and normalizes boolean flags before persisting to Firestore
 * so `setDoc(..., { merge: true })` never throws `Unsupported field value: undefined`.
 */
export function sanitizeSettingsPayload(raw: Record<string, any>): Record<string, any> {
  const clean: Record<string, any> = {};
  for (const [key, value] of Object.entries(raw || {})) {
    if (value === undefined) continue;
    if (key === 'fitur_token') {
      clean[key] = isTokenFeatureEnabled({ fitur_token: value });
    } else if (key === 'fitur_katrol') {
      clean[key] = isKatrolFeatureEnabled({ fitur_katrol: value });
    } else if (key === 'tampilkan_jawaban_benar' || key === 'auto_katrol_kkm') {
      clean[key] = Boolean(value);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}
