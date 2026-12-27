/** What a person does in the editor: a change counts from the first one that may change the text. */
export const PERSON_EVENTS = ['pointerdown', 'click', 'keydown', 'beforeinput', 'input', 'paste', 'cut', 'drop'] as const;

/** Where a person acts on a text: its editor, and the lists and dialogs it opens in the page body. */
const EDITOR_SURFACES = '.kanap-mdx-root, [data-editor-dialog], [role="dialog"], [role="menu"], [role="listbox"]';
/** What a click changes inside a text; anywhere else in it, a click only puts the caret. */
const CHANGED_BY_CLICK = 'button, [role="checkbox"], [role="combobox"], [data-editor-block-type="image"]';
const READING_KEYS = /^(Arrow|Page|Home|End|Escape|Shift|Control|Alt|Meta|CapsLock|F\d)/;
const READING_SHORTCUTS = /^[acfps]$/i;

/** Whether this gesture of a person may change the text of an editor: reading, selecting and copying do not. */
export function mayChangeText(event: Event): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (!target?.closest(EDITOR_SURFACES)) return false;
  if (event.type === 'pointerdown' || event.type === 'click') {
    return !target.closest('.kanap-mdx-content') || !!target.closest(CHANGED_BY_CLICK);
  }
  if (event.type !== 'keydown') return true;
  const { key, ctrlKey, metaKey } = event as KeyboardEvent;
  if (READING_KEYS.test(key) || ((ctrlKey || metaKey) && READING_SHORTCUTS.test(key))) return false;
  // From cell to cell.
  return key !== 'Tab' || !target.closest('td, th');
}

const ESCAPED = /\\([!-/:-@[-`{-~])/g;

/** The line with the addresses the editor made links by itself (`richTextAutoLink`) as they were typed. */
const withPlainAddresses = (line: string) => (
  line.replace(/\[((?:\\.|[^[\]\\\s])+)\]\(((?:\\.|[^()\\\s])+)\)/g, (link, shown: string, target: string) => {
    const text = shown.replace(ESCAPED, '$1');
    const address = target.replace(ESCAPED, '$1');
    const own = /^https?:/.test(text) ? text : `${text.startsWith('www.') ? 'https://' : 'mailto:'}${text}`;
    return address === own ? shown : link;
  })
);

/** The line without what aligns the columns of a table, which a link makes wider. */
const withoutAlignment = (line: string) => (
  line.includes('|') ? line.split('|').map((cell) => cell.trim()).join('|').replace(/-+/g, '-') : line
);

/**
 * Whether two texts are the same but for the addresses the editor made links by itself. It does so
 * each time it reads a text, and in a cell or a note it tells of it only once the caret leaves.
 */
export function sameButOwnLinks(a: string, b: string): boolean {
  if (a === b) return true;
  const others = b.split('\n');
  const lines = a.split('\n');
  if (lines.length !== others.length) return false;
  let linked = false;
  return lines.every((line, i) => {
    if (line === others[i]) return true;
    linked ||= withoutAlignment(line) !== withoutAlignment(others[i]);
    return withoutAlignment(withPlainAddresses(line)) === withoutAlignment(withPlainAddresses(others[i]));
  }) && linked;
}
