/** The tables of the manual pages the variable registry produces (`env-registry-render.ts`, `settings-map-render.ts`). */

/** A text for one cell of a Markdown table: one line, with its column separators escaped. */
export function tableCell(text: string): string {
  return text.replace(/\s*[\r\n]+\s*/g, ' ').replace(/(?<!\\)\|/g, '\\|').trim();
}

/** A table: the header, the separator line, then one line per row. */
export function markdownTable(header: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const line = (cells: readonly string[]) => `| ${cells.map(tableCell).join(' | ')} |`;
  return [line(header), `|${header.map(() => '---').join('|')}|`, ...rows.map(line)];
}
