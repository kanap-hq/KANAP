/**
 * Shared object guards.
 *
 * `isRecord` used to be redefined in 27 modules (in four spellings, all logically
 * identical). It lives here so there is one definition to reason about.
 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/**
 * The same guard asking the other way round: the plain object itself, or `null` for everything
 * `isRecord` rejects.
 */
export function asRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}
