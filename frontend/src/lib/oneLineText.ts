/**
 * A stored note as a one-line field or cell shows it. A field drops line breaks by itself, which
 * glues two words together: each break reads as a middle dot instead.
 */
export function oneLine(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' · ');
}
