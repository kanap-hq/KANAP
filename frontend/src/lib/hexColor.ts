/** A colour as it is stored: `#` then six hex digits. */
export const HEX_COLOR_RE = /^#[0-9A-Fa-f]{6}$/;

/** A stored colour as `#RRGGBB` in upper case, its edges cut; `null` when the value is not one. */
export function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!HEX_COLOR_RE.test(text)) return null;
  return text.toUpperCase();
}