function normalizeClassToken(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

/**
 * Parses `ujian.id_kelas` into a deduplicated list of class IDs.
 * Supports:
 * - `'ALL'` -> `['ALL']`
 * - Single class ID (`'1111'` or `1111`) -> `['1111']`
 * - Comma-separated multiple class IDs (`'1111,2222,3333'`) -> `['1111', '2222', '3333']`
 * - Array of class IDs (`['1111', '2222']`) -> `['1111', '2222']`
 */
export function parseExamClassIds(raw: unknown): string[] {
  if (raw === null || raw === undefined) return [];

  const tokens: string[] = Array.isArray(raw)
    ? raw.map(normalizeClassToken)
    : normalizeClassToken(raw).split(',').map((s) => s.trim());

  const seen = new Set<string>();
  const result: string[] = [];

  for (const token of tokens) {
    if (!token) continue;
    if (token.toUpperCase() === 'ALL') {
      return ['ALL'];
    }
    if (!seen.has(token)) {
      seen.add(token);
      result.push(token);
    }
  }

  return result;
}

/**
 * Serializes selected class IDs into the backward-compatible Firestore string representation.
 * - `[]` -> `''`
 * - `['ALL']` -> `'ALL'`
 * - `['1111']` -> `'1111'`
 * - `['1111', '2222']` -> `'1111,2222'`
 */
export function serializeExamClassIds(ids: readonly string[]): string {
  const cleaned = parseExamClassIds(ids);
  if (cleaned.length === 0) return '';
  if (cleaned.includes('ALL')) return 'ALL';
  return cleaned.join(',');
}

export function isExamAllClasses(raw: unknown): boolean {
  return parseExamClassIds(raw).includes('ALL');
}

/**
 * Returns true if an exam targets more than one class (either `'ALL'` or 2+ explicit class IDs).
 * Used to enable per-class PDF links, per-class answer keys, per-class materi, and per-class grading.
 */
export function isExamMultiClass(raw: unknown): boolean {
  const ids = parseExamClassIds(raw);
  return ids.includes('ALL') || ids.length > 1;
}

/**
 * Returns true if the exam is assigned to `targetKelasId`.
 */
export function examMatchesClass(examKelas: unknown, targetKelasId: unknown): boolean {
  const target = normalizeClassToken(targetKelasId);
  const ids = parseExamClassIds(examKelas);
  if (ids.includes('ALL')) return true;
  if (!target) return false;
  if (target.toUpperCase() === 'ALL') return ids.length > 0;
  return ids.includes(target);
}

/**
 * Returns true if the exam overlaps with at least one class in `allowedClassIds`.
 */
export function examMatchesAnyClass(
  examKelas: unknown,
  allowedClassIds: Iterable<string>
): boolean {
  const ids = parseExamClassIds(examKelas);
  if (ids.length === 0 || ids.includes('ALL')) return true;

  const allowedSet = new Set<string>();
  for (const k of allowedClassIds) {
    const norm = normalizeClassToken(k);
    if (!norm) continue;
    if (norm.toUpperCase() === 'ALL') return true;
    allowedSet.add(norm);
  }
  if (allowedSet.size === 0) return true;

  return ids.some((id) => allowedSet.has(id));
}

/**
 * Returns the subset of `allClasses` targeted by `examKelas`.
 * If `examKelas` is `'ALL'` or empty, returns all classes.
 */
export function getExamTargetClasses<T extends { id: string | number; nama?: string }>(
  examKelas: unknown,
  allClasses: readonly T[]
): T[] {
  const ids = parseExamClassIds(examKelas);
  if (ids.length === 0 || ids.includes('ALL')) {
    return [...allClasses];
  }
  return allClasses.filter((k) => ids.includes(normalizeClassToken(k.id)));
}

/**
 * Resolves `ujian.id_kelas` into human-readable class labels (e.g. `'VII, VIII'` or `'Semua Kelas'`).
 */
export function formatExamClassNames(
  examKelas: unknown,
  kelasList: readonly { id: string | number; nama?: string }[]
): string {
  const ids = parseExamClassIds(examKelas);
  if (ids.length === 0) return '-';
  if (ids.includes('ALL')) return 'Semua Kelas';

  return ids
    .map((id) => {
      const found = kelasList.find((k) => normalizeClassToken(k.id) === id);
      return found?.nama || id;
    })
    .join(', ');
}

/**
 * Computes the list of checked class IDs when opening the Add/Edit Exam modal.
 * Legacy `'ALL'` exams pre-check every available class in `kelasList`.
 */
export function getSelectedClassIdsForForm(
  raw: unknown,
  kelasList: readonly { id: string | number }[]
): string[] {
  const ids = parseExamClassIds(raw);
  if (ids.includes('ALL')) {
    return kelasList.map((k) => normalizeClassToken(k.id)).filter(Boolean);
  }
  return ids;
}

/**
 * Toggles a class ID inside the current selection and returns the next serialized `id_kelas` value.
 */
export function toggleExamClassSelection(
  currentRaw: unknown,
  classId: string,
  kelasList: readonly { id: string | number }[]
): string {
  const target = normalizeClassToken(classId);
  if (!target) return serializeExamClassIds(parseExamClassIds(currentRaw));

  const current = getSelectedClassIdsForForm(currentRaw, kelasList);
  const exists = current.includes(target);
  const next = exists ? current.filter((id) => id !== target) : [...current, target];

  // Preserve kelasList order for tidy display
  const orderedIds = kelasList.map((k) => normalizeClassToken(k.id));
  next.sort((a, b) => {
    const idxA = orderedIds.indexOf(a);
    const idxB = orderedIds.indexOf(b);
    if (idxA === -1 && idxB === -1) return a.localeCompare(b);
    if (idxA === -1) return 1;
    if (idxB === -1) return -1;
    return idxA - idxB;
  });

  return serializeExamClassIds(next);
}
