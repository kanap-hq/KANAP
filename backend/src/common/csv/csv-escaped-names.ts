/**
 * Names written in a list cell of a file (the Companies, Departments and Deployments columns of the
 * applications file): `\` escapes the next character, so that a name holding a separator of the cell
 * imports back as it is. The export writes `\` before each reserved character and before `\` itself;
 * the import cuts the cell at the separators no `\` escapes, then reads each name back.
 */

const ESCAPE = '\\';

/** `text` as a cell writes it: `\` before `\` and before each character of `reserved`. */
export function escapeCellName(text: string, reserved: string): string {
  return [...text].map((char) => (char === ESCAPE || reserved.includes(char) ? `${ESCAPE}${char}` : char)).join('');
}

/** `text` cut at each `separator` (one character) that no `\` escapes, the escapes kept. */
export function splitUnescaped(text: string, separator: string): string[] {
  const parts: string[] = [];
  let start = 0;
  for (let at = 0; at < text.length; at += 1) {
    if (text[at] === ESCAPE) at += 1;
    else if (text[at] === separator) {
      parts.push(text.slice(start, at));
      start = at + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

/** The first `separator` of `text` that no `\` escapes, or -1. */
export function indexUnescaped(text: string, separator: string): number {
  const head = splitUnescaped(text, separator)[0];
  return head.length === text.length ? -1 : head.length;
}

/** A name read back: `\x` is `x`; a `\` at the end stays. */
export function unescapeCellName(text: string): string {
  return text.replace(/\\([\s\S])/g, '$1');
}
