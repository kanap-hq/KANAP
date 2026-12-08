/**
 * Reads a text out of a value an outside payload or a request may have left out: `null` and
 * `undefined` are absent, a blank is absent, anything else is the value trimmed. It lives here
 * so there is one definition to reason about.
 */
export function textOrNull(value: unknown): string | null {
  if (value == null) return null;
  const normalized = String(value).trim();
  return normalized || null;
}