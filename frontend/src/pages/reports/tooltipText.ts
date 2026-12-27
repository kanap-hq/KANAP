import { labelled } from '../../i18n/formatters';

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Text for the `title` of a custom chart tooltip. AG Charts writes that title into the page as HTML,
 * so an item, company or category name must be escaped to show as typed.
 */
export function escapeTooltipText(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (char) => HTML_ESCAPES[char]);
}

/**
 * HTML for the `content` of a custom chart tooltip, one line per label and value.
 * AG Charts 9 writes `content` into the tooltip body and ignores a `data` list.
 */
export function tooltipContent(rows: Array<{ label: string; value: string }>): string {
  return rows
    .map((row) => `<div>${labelled(escapeTooltipText(row.label), escapeTooltipText(row.value), document.documentElement.lang || 'en')}</div>`)
    .join('');
}

/**
 * A custom tooltip as the charts build it: a title and its label and value rows. AG Charts 9 draws
 * the `content` it adds and ignores the `data` list, which stays for the specs that read the rows.
 */
export function withTooltipContent(result: { title: string; data: Array<{ label: string; value: string }> }) {
  return { ...result, content: tooltipContent(result.data) };
}
