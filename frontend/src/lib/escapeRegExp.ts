/** Escapes the characters a regular expression reads as syntax, so a text matches itself and nothing else. */
export function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}