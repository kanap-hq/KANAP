/**
 * What a block of the text a person types in holds; `box`: the table, the note or the code block it
 * is in, null for the running text (a paragraph, a title, an item).
 */
export type TextBlock = { text: string; kind: 'text' | 'cell' | 'note' | 'code'; box: Element | null };
export type TextUnit = TextBlock & { element: HTMLElement };

/** Where a caret is: its block among those of the text, and what this block holds before and after it. */
export type TextPoint = { unit: number; before: string; after: string };

/** The blocks of a text as they were, and the caret or the selection in them. */
export type TextPlace = { blocks: TextBlock[]; start: TextPoint; end: TextPoint | null };

/**
 * The place of a point in another text; `same`: in the same block; `before`, `after`: with the same
 * words on that side; `missing`: in a paragraph to come after the block `unit` (-1: before them all).
 */
export type FoundPoint = { unit: number; offset: number; same: boolean; before: boolean; after: boolean; missing?: boolean };

const UNITS = 'p, h1, h2, h3, h4, h5, h6, li, blockquote, .cm-content';
/** An image or another object in a line counts for one character. */
const OBJECT = '\uFFFC';

type Piece = { node: Node; text: string };

/** The texts of a block, without the tools the editor draws in it; an end of line and an image are pieces of their own. */
function piecesOf(node: Node, pieces: Piece[] = []): Piece[] {
  for (const child of node.childNodes) {
    if (child instanceof Text) {
      if (child.data) pieces.push({ node: child, text: child.data });
    } else if (child instanceof HTMLElement) {
      if (child.matches('br')) {
        // The one that only keeps an empty line open is no text.
        if (!child.hasAttribute('data-lexical-managed-linebreak')) pieces.push({ node: child, text: '\n' });
      } else if (child.matches('[data-lexical-decorator], [contenteditable="false"]')) {
        pieces.push({ node: child, text: OBJECT });
      } else {
        piecesOf(child, pieces);
      }
    }
  }
  return pieces;
}

const linesOf = (code: HTMLElement) => Array.from(code.querySelectorAll('.cm-line')).map((line) => line.textContent ?? '').join('\n');
const isCode = (element: HTMLElement) => element.matches('.cm-content');

export function unitTextOf(element: HTMLElement): string {
  return isCode(element) ? linesOf(element) : piecesOf(element).map(({ text }) => text).join('');
}

/** The blocks of `content`, the text on screen, in its order. */
export function textUnitsOf(content: HTMLElement): TextUnit[] {
  return Array.from(content.querySelectorAll<HTMLElement>(UNITS))
    .filter((element) => !element.querySelector(UNITS))
    .map((element) => {
      const box = element.closest('[data-lexical-decorator]');
      const kind = !box ? 'text' : isCode(element) ? 'code' : element.closest('td, th') ? 'cell' : 'note';
      return { element, text: unitTextOf(element), kind, box };
    });
}

/** The point of the page in a block of `units`. */
export function textPointAt(units: TextUnit[], node: Node, offset: number): TextPoint | null {
  const unit = units.findIndex((candidate) => candidate.element.contains(node));
  if (unit < 0) return null;
  const { element } = units[unit];
  const range = document.createRange();
  range.setStart(node, offset);
  let before = '';
  if (isCode(element)) {
    for (const line of element.querySelectorAll('.cm-line')) {
      if (range.comparePoint(line, 0) >= 0) break;
      if (before || line.previousElementSibling) before += '\n';
      const upTo = document.createRange();
      upTo.selectNodeContents(line);
      if (line.contains(node)) upTo.setEnd(node, offset);
      before += upTo.toString();
    }
  } else {
    for (const piece of piecesOf(element)) {
      if (piece.node === node) before += piece.text.slice(0, offset);
      else if (range.comparePoint(piece.node.parentNode!, Array.prototype.indexOf.call(piece.node.parentNode!.childNodes, piece.node)) < 0) before += piece.text;
    }
  }
  return { unit, before, after: units[unit].text.slice(before.length) };
}

/** The point of the page at `offset` in a block that is not a code block. */
export function domPointAt(element: HTMLElement, offset: number): { node: Node; offset: number } {
  let left = offset;
  let last: { node: Node; offset: number } = { node: element, offset: 0 };
  for (const { node, text } of piecesOf(element)) {
    if (node instanceof Text) {
      if (left <= text.length) return { node, offset: left };
      last = { node, offset: text.length };
    } else {
      const parent = node.parentNode!;
      const index = Array.prototype.indexOf.call(parent.childNodes, node);
      if (left === 0) return { node: parent, offset: index };
      last = { node: parent, offset: index + 1 };
    }
    left -= text.length;
    // After an end of line, the caret is on the next one; elsewhere it stays with the text before it.
    if (left === 0 && text !== '\n') return last;
  }
  return last;
}

/** Beyond this many comparisons, two texts are only matched by what is the same around the change. */
const MAX_PAIRS = 4_000_000;

/** The block of `next` that each block of `former` still is, -1 for one changed or gone: what is the same in both, in the same order. */
export function sameUnits(former: TextBlock[], next: TextBlock[]): number[] {
  const isSame = (a: TextBlock, b: TextBlock) => a.text === b.text && a.kind === b.kind;
  const matches = former.map(() => -1);
  let start = 0;
  while (start < former.length && start < next.length && isSame(former[start], next[start])) {
    matches[start] = start;
    start += 1;
  }
  let end = 0;
  while (end < former.length - start && end < next.length - start && isSame(former[former.length - 1 - end], next[next.length - 1 - end])) {
    end += 1;
    matches[former.length - end] = next.length - end;
  }
  const rows = former.length - start - end;
  const columns = next.length - start - end;
  if (!rows || !columns || rows * columns > MAX_PAIRS) return matches;
  // The common blocks that hold the most text: empty lines are the same everywhere.
  const width = columns + 1;
  const best = new Uint32Array((rows + 1) * width);
  for (let i = rows - 1; i >= 0; i -= 1) {
    for (let j = columns - 1; j >= 0; j -= 1) {
      best[i * width + j] = isSame(former[start + i], next[start + j])
        ? best[(i + 1) * width + j + 1] + former[start + i].text.length + 1
        : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < columns;) {
    if (isSame(former[start + i], next[start + j]) && best[i * width + j] === best[(i + 1) * width + j + 1] + former[start + i].text.length + 1) {
      matches[start + i] = start + j;
      i += 1;
      j += 1;
    } else if (best[(i + 1) * width + j] >= best[i * width + j + 1]) i += 1;
    else j += 1;
  }
  return matches;
}

/** How much of two texts is the same from both ends; a letter or two in common say nothing. */
function likeness(a: string, b: string): number {
  const length = Math.min(a.length, b.length);
  let start = 0;
  while (start < length && a[start] === b[start]) start += 1;
  let end = 0;
  while (end < length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return start + end > 2 ? start + end : 0;
}

/** A paragraph, a title or an item: the empty line the editor keeps after a last table is none. */
const isRunningText = ({ text, kind }: TextBlock) => kind === 'text' && text !== '';

/**
 * The block of `next` a person was in. When theirs is gone, the nearest one in what is left of their
 * note, else in the running text; without any left, the block theirs came after (`missing`).
 */
function findUnit(former: TextBlock[], next: TextBlock[], unit: number): { unit: number; found: 'same' | 'changed' | 'gone' | 'missing' } {
  const matches = sameUnits(former, next);
  if (matches[unit] >= 0) return { unit: matches[unit], found: 'same' };
  const nearest = (units: number[], to: number) => units.reduce((best, candidate) => (Math.abs(candidate - to) < Math.abs(best - to) ? candidate : best));
  // Moved elsewhere.
  const { text, kind, box } = former[unit];
  const moved = text ? next.flatMap((candidate, index) => (candidate.text === text && candidate.kind === kind && !matches.includes(index) ? [index] : [])) : [];
  if (moved.length > 0) return { unit: nearest(moved, unit), found: 'same' };
  // Between the same neighbours.
  let previous = unit - 1;
  while (previous >= 0 && matches[previous] < 0) previous -= 1;
  let following = unit + 1;
  while (following < former.length && matches[following] < 0) following += 1;
  const from = previous < 0 ? 0 : matches[previous] + 1;
  const to = following < former.length ? matches[following] : next.length;
  const between = Array.from({ length: to - from }, (_, index) => from + index);
  const own = kind === 'text' ? [] : between.filter((index) => next[index].kind === kind);
  const changed = own.length > 0 ? own : between.filter((index) => isRunningText(next[index]));
  if (changed.length > 0) {
    const alike = changed.map((index) => likeness(next[index].text, text));
    const most = Math.max(...alike);
    const candidates = most > 0 ? changed.filter((_, index) => alike[index] === most) : changed;
    return { unit: nearest(candidates, from + unit - previous - 1), found: 'changed' };
  }
  const left = kind === 'note' ? matches.find((match, index) => match >= 0 && former[index].box === box) : undefined;
  return nearestTo(next, from, to, left === undefined ? isRunningText : (block) => block.box === next[left].box);
}

/** The block nearest to a place between two blocks, the one before it first; a table counts for one, whatever its cells. */
function nearestTo(blocks: TextBlock[], from: number, to: number, isWanted: (block: TextBlock) => boolean): { unit: number; found: 'gone' | 'missing' } {
  let before = from - 1;
  while (before >= 0 && !isWanted(blocks[before])) before -= 1;
  let after = to;
  while (after < blocks.length && !isWanted(blocks[after])) after += 1;
  if (before < 0 && after === blocks.length) return { unit: from - 1, found: 'missing' };
  const boxes = (start: number, end: number) => new Set(blocks.slice(start, end).map((block) => block.box)).size;
  const isBefore = after === blocks.length || (before >= 0 && boxes(before + 1, from) <= boxes(to, after));
  return { unit: isBefore ? before : after, found: 'gone' };
}

/**
 * The place of a caret in a text that changed: the same one when its block is the same; else after
 * the same words, or before them, or at the end of the block. When its block is gone, or when it was
 * in none (`point` null), at the end of the nearest block of running text.
 */
export function findPoint(former: TextBlock[], point: TextPoint | null, next: TextBlock[]): FoundPoint {
  const { unit, found } = point ? findUnit(former, next, point.unit) : nearestTo(next, next.length, next.length, isRunningText);
  if (found === 'missing') return { unit, offset: 0, same: false, before: false, after: false, missing: true };
  return { unit, ...offsetIn(next[unit].text, point ?? { before: '', after: '' }, found) };
}

/** Where `point` is in `text`, the text of its block now. */
export function offsetIn(text: string, { before, after }: Omit<TextPoint, 'unit'>, found: 'same' | 'changed' | 'gone'): Omit<FoundPoint, 'unit'> {
  if (found === 'same' && text === before + after) return { offset: before.length, same: true, before: true, after: true };
  if (found !== 'gone') {
    if ((before || after) && text.startsWith(before)) return { offset: before.length, same: false, before: true, after: false };
    if (after && text.endsWith(after)) return { offset: text.length - after.length, same: false, before: false, after: true };
  }
  return { offset: text.length, same: false, before: false, after: false };
}

/** The place an arrow, Home or End leads to in the text `place` was read in; the keys that follow the lines on screen lead nowhere. */
export function movePlace({ blocks, start: { unit, before, after } }: TextPlace, key: string, byWord: boolean): TextPlace {
  const at = (to: number, offset: number): TextPlace => (
    { blocks, start: { unit: to, before: blocks[to].text.slice(0, offset), after: blocks[to].text.slice(offset) }, end: null }
  );
  const offset = before.length;
  if (key === 'ArrowLeft') {
    if (offset > 0) return at(unit, byWord ? before.replace(/\S*\s*$/, '').length : offset - 1);
    return unit > 0 ? at(unit - 1, blocks[unit - 1].text.length) : at(unit, 0);
  }
  if (key === 'ArrowRight') {
    if (after) return at(unit, byWord ? offset + /^\s*\S*/.exec(after)![0].length : offset + 1);
    return unit < blocks.length - 1 ? at(unit + 1, 0) : at(unit, offset);
  }
  if (key === 'Home') return at(unit, before.lastIndexOf('\n') + 1);
  if (key === 'End') return at(unit, offset + (after.includes('\n') ? after.indexOf('\n') : after.length));
  return at(unit, offset);
}

/**
 * What a person changed in a field, `former` to `typed`, brought to the field as it is now: at the
 * same place, or at its end when that place changed.
 */
export function carryTyping(former: string, typed: string, next: string): string {
  if (typed === former || next === typed) return next;
  if (next === former) return typed;
  let start = 0;
  while (start < former.length && start < typed.length && former[start] === typed[start]) start += 1;
  let end = 0;
  while (end < former.length - start && end < typed.length - start && former[former.length - 1 - end] === typed[typed.length - 1 - end]) end += 1;
  const added = typed.slice(start, typed.length - end);
  const removed = former.slice(start, former.length - end);
  const before = former.slice(0, start);
  const after = former.slice(former.length - end);
  if (former && next.startsWith(before + removed)) return before + added + next.slice(before.length + removed.length);
  if (next.endsWith(removed + after) && (removed || after)) return next.slice(0, next.length - after.length - removed.length) + added + after;
  return next + added;
}
