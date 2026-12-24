/** A block of the text a person types in: a paragraph, a title, an item, the text of a cell or of a note, a code block. */
export type TextUnit = { element: HTMLElement; text: string };

/** Where a caret is: its block among those of the text, and what this block holds before and after it. */
export type TextPoint = { unit: number; before: string; after: string };

/** The blocks of a text as they were, and the caret or the selection in them. */
export type TextPlace = { texts: string[]; start: TextPoint; end: TextPoint | null };

/** The place of a point in another text; `same`: in the same block; `before`, `after`: with the same words on that side. */
export type FoundPoint = { unit: number; offset: number; same: boolean; before: boolean; after: boolean };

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
    .map((element) => ({ element, text: unitTextOf(element) }));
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
export function sameUnits(former: string[], next: string[]): number[] {
  const matches = former.map(() => -1);
  let start = 0;
  while (start < former.length && start < next.length && former[start] === next[start]) {
    matches[start] = start;
    start += 1;
  }
  let end = 0;
  while (end < former.length - start && end < next.length - start && former[former.length - 1 - end] === next[next.length - 1 - end]) {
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
      const text = former[start + i];
      best[i * width + j] = text === next[start + j]
        ? best[(i + 1) * width + j + 1] + text.length + 1
        : Math.max(best[(i + 1) * width + j], best[i * width + j + 1]);
    }
  }
  for (let i = 0, j = 0; i < rows && j < columns;) {
    if (former[start + i] === next[start + j] && best[i * width + j] === best[(i + 1) * width + j + 1] + former[start + i].length + 1) {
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

/** The block of `next` a person was in, or the nearest one when theirs is gone. */
function findUnit(former: string[], next: string[], unit: number): { unit: number; found: 'same' | 'changed' | 'gone' } {
  const matches = sameUnits(former, next);
  if (matches[unit] >= 0) return { unit: matches[unit], found: 'same' };
  const nearest = (units: number[], to: number) => units.reduce((best, candidate) => (Math.abs(candidate - to) < Math.abs(best - to) ? candidate : best));
  // Moved elsewhere.
  const text = former[unit];
  const moved = text ? next.flatMap((candidate, index) => (candidate === text && !matches.includes(index) ? [index] : [])) : [];
  if (moved.length > 0) return { unit: nearest(moved, unit), found: 'same' };
  // Between the same neighbours.
  let previous = unit - 1;
  while (previous >= 0 && matches[previous] < 0) previous -= 1;
  let following = unit + 1;
  while (following < former.length && matches[following] < 0) following += 1;
  const from = previous < 0 ? 0 : matches[previous] + 1;
  const to = following < former.length ? matches[following] : next.length;
  const between = Array.from({ length: to - from }, (_, index) => from + index);
  if (between.length === 0) return { unit: previous < 0 ? from : from - 1, found: 'gone' };
  const alike = between.map((index) => likeness(next[index], text));
  const most = Math.max(...alike);
  const candidates = most > 0 ? between.filter((_, index) => alike[index] === most) : between;
  return { unit: nearest(candidates, from + unit - previous - 1), found: 'changed' };
}

/**
 * The place of a caret in a text that changed: the same one when its block is the same; else after
 * the same words, or before them, or at the end of the block; at the end of the nearest block when
 * its own is gone.
 */
export function findPoint(former: string[], point: TextPoint, next: string[]): FoundPoint | null {
  if (next.length === 0) return null;
  const { unit, found } = findUnit(former, next, point.unit);
  return { unit, ...offsetIn(next[unit], point, found) };
}

/** Where `point` is in `text`, the text of its block now. */
export function offsetIn(text: string, { before, after }: TextPoint, found: 'same' | 'changed' | 'gone'): Omit<FoundPoint, 'unit'> {
  if (found === 'same' && text === before + after) return { offset: before.length, same: true, before: true, after: true };
  if (found !== 'gone') {
    if ((before || after) && text.startsWith(before)) return { offset: before.length, same: false, before: true, after: false };
    if (after && text.endsWith(after)) return { offset: text.length - after.length, same: false, before: false, after: true };
  }
  return { offset: text.length, same: false, before: false, after: false };
}

/** The place an arrow, Home or End leads to in the text `place` was read in; the keys that follow the lines on screen lead nowhere. */
export function movePlace({ texts, start: { unit, before, after } }: TextPlace, key: string, byWord: boolean): TextPlace {
  const at = (to: number, offset: number): TextPlace => (
    { texts, start: { unit: to, before: texts[to].slice(0, offset), after: texts[to].slice(offset) }, end: null }
  );
  const offset = before.length;
  if (key === 'ArrowLeft') {
    if (offset > 0) return at(unit, byWord ? before.replace(/\S*\s*$/, '').length : offset - 1);
    return unit > 0 ? at(unit - 1, texts[unit - 1].length) : at(unit, 0);
  }
  if (key === 'ArrowRight') {
    if (after) return at(unit, byWord ? offset + /^\s*\S*/.exec(after)![0].length : offset + 1);
    return unit < texts.length - 1 ? at(unit + 1, 0) : at(unit, offset);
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
