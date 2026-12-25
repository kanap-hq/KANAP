import { describe, expect, it } from 'vitest';
import { carryTyping, domPointAt, findPoint, movePlace, sameUnits, textPointAt, textUnitsOf, type TextBlock } from './textUnits';

const boxes: Record<string, Element> = {};
/** The blocks of a text: "code: ls" in a code block, "cell1: a" in a table, "note1: a" in a note, the others in the running text. */
const blocksOf = (texts: string[]): TextBlock[] => texts.map((entry) => {
  const [, box, kind, text] = /^(?:((code|cell|note)\d?): )?(.*)$/.exec(entry)!;
  return kind ? { text, kind: kind as TextBlock['kind'], box: boxes[box] ??= document.createElement('div') } : { text, kind: 'text', box: null };
});

/** The caret at "|" in `former`, then in `next`, a block per entry; a paragraph to come is "+|". */
function follow(former: string[], next: string[]) {
  const unit = former.findIndex((text) => text.includes('|'));
  const [before, after] = blocksOf(former)[unit].text.split('|');
  const found = findPoint(blocksOf(former.map((text) => text.replace('|', ''))), { unit, before, after }, blocksOf(next));
  if (found.missing) return [...next.slice(0, found.unit + 1), '+|', ...next.slice(found.unit + 1)];
  return next.map((entry, index) => {
    const at = entry.length - blocksOf([entry])[0].text.length + found.offset;
    return index === found.unit ? `${entry.slice(0, at)}|${entry.slice(at)}` : entry;
  });
}

describe('The place of a caret in a text that changed', () => {
  it.each([
    ['its block is the same, others came before', ['a', 'mot|s'], ['a', 'b', 'c', 'mots'], ['a', 'b', 'c', 'mot|s']],
    ['one of several blocks that are the same', ['', 'x', '|', 'y', ''], ['', 'neuf', 'x', '', 'y', ''], ['', 'neuf', 'x', '|', 'y', '']],
    ['its block went elsewhere', ['un', 'de|ux', 'trois'], ['deux', 'un', 'trois'], ['de|ux', 'un', 'trois']],
    ['the words after it changed', ['a', 'Bonne |fin', 'z'], ['a', 'Bonne soiree', 'z'], ['a', 'Bonne |soiree', 'z']],
    ['the words before it changed', ['a', 'Bonne| fin', 'z'], ['a', 'Une belle fin', 'z'], ['a', 'Une belle| fin', 'z']],
    ['every word changed', ['a', 'Bonne |fin', 'z'], ['a', 'Texte de Paul', 'z'], ['a', 'Texte de Paul|', 'z']],
    ['its block changed beside a new one', ['a', 'Bonne |fin', 'z'], ['a', 'Autre chose', 'Bonne soiree', 'z'], ['a', 'Autre chose', 'Bonne |soiree', 'z']],
    ['its empty block was written in', ['a', '|', 'z'], ['a', 'mot', 'z'], ['a', 'mot|', 'z']],
    ['its block is gone', ['a', 'Bonne |fin', 'z'], ['a', 'z'], ['a|', 'z']],
    ['its block, the first one, is gone', ['Bonne |fin', 'z'], ['z'], ['z|']],
    ['its paragraph after a code block is gone', ['a', 'code: ls', 'Bonne |fin', 'z'], ['a', 'code: ls', 'z'], ['a', 'code: ls', 'z|']],
    ['its paragraph after a table is gone', ['a', 'cell: 1', 'cell: 2', 'Bonne fin|', 'z'], ['a', 'cell: 1', 'cell: 2', 'z'], ['a', 'cell: 1', 'cell: 2', 'z|']],
    ['its paragraph after a note, the last one, is gone', ['a', 'note: b', 'Bonne fin|'], ['a', 'note: b'], ['a|', 'note: b']],
    ['its paragraph between a table and a code block is gone', ['a', 'cell: 1', 'cell: 2', 'fin|', 'code: ls', 'z'], ['a', 'cell: 1', 'cell: 2', 'code: ls', 'z'], ['a|', 'cell: 1', 'cell: 2', 'code: ls', 'z']],
    ['its paragraph, the only one, is gone', ['code: ls', 'fin|', 'note: b'], ['code: ls', 'note: b'], ['code: ls', '+|', 'note: b']],
    ['its paragraph, the only one and the first, is gone', ['fin|', 'code: ls'], ['code: ls'], ['+|', 'code: ls']],
    ['its paragraph, the last one, is gone from under a table', ['a', 'cell: 1', 'fin|'], ['a', 'cell: 1', ''], ['a|', 'cell: 1', '']],
    ['its paragraph, the only one, is gone, before the last empty line', ['cell: 1', 'fin|', 'code: ls', ''], ['cell: 1', 'code: ls', ''], ['cell: 1', '+|', 'code: ls', '']],
    ['the last empty line, after a table', ['a', 'cell: 1', '|'], ['a', 'b', 'cell: 1', ''], ['a', 'b', 'cell: 1', '|']],
    ['its paragraph became a code block', ['a', 'ls -l|', 'z'], ['a', 'code: ls -l', 'z'], ['a|', 'code: ls -l', 'z']],
    ['its paragraph became a table', ['a', 'Bonne| fin', 'z'], ['a', 'cell: Bonne', 'cell: fin', 'z'], ['a|', 'cell: Bonne', 'cell: fin', 'z']],
    ['its code block became a paragraph', ['a', 'code: ls| -l', 'z'], ['a', 'ls -la', 'z'], ['a', 'ls| -la', 'z']],
    ['its cell is gone with the table', ['a', 'cell: 1', 'cell: 2|', 'code: ls', 'z'], ['a', 'code: ls', 'z'], ['a|', 'code: ls', 'z']],
    ['its row is gone', ['a', 'cell: 1', 'cell: 2|', 'cell: 3', 'z'], ['a', 'cell: 1', 'cell: 3', 'z'], ['a|', 'cell: 1', 'cell: 3', 'z']],
    ['its cell changed', ['a', 'cell: 1', 'cell: deux|', 'z'], ['a', 'cell: 1', 'cell: trois', 'z'], ['a', 'cell: 1', 'cell: trois|', 'z']],
    ['its code block is gone', ['a', 'note: b', 'code: ls|', 'z'], ['a', 'note: b', 'z'], ['a', 'note: b', 'z|']],
    ['its note is gone, another is there', ['a', 'note1: b', 'note2: c|', 'z'], ['a', 'note1: b', 'z'], ['a', 'note1: b', 'z|']],
    ['its paragraph is gone from a note', ['a', 'note: b', 'note: c|', 'z'], ['a', 'note: b', 'z'], ['a', 'note: b|', 'z']],
  ])('%s', (_name, former, next, expected) => {
    expect(follow(former, next)).toEqual(expected);
  });

  it('matches the blocks that hold the most text, not the empty ones', () => {
    expect(sameUnits(blocksOf(['', 'une ligne', '']), blocksOf(['une ligne', '', '']))).toEqual([-1, 0, 2]);
  });

  it('is at the end of the running text when it was in no block', () => {
    expect(findPoint([], null, blocksOf(['a', 'fin', 'code: ls']))).toMatchObject({ unit: 1, offset: 3 });
    expect(findPoint([], null, blocksOf(['code: ls']))).toMatchObject({ unit: 0, missing: true });
  });
});

describe('A caret moved in a text no longer on screen', () => {
  it.each([
    ['un| mot', 'ArrowLeft', false, 'u|n mot'],
    ['un| mot', 'ArrowRight', false, 'un |mot'],
    ['un mot|', 'ArrowLeft', true, 'un |mot'],
    ['un| mot', 'ArrowRight', true, 'un mot|'],
    ['un\nm|ot\nfin', 'Home', false, 'un\n|mot\nfin'],
    ['un\nm|ot\nfin', 'End', false, 'un\nmot|\nfin'],
    ['un| mot', 'ArrowDown', false, 'un| mot'],
  ])('"%s", %s', (from, key, byWord, to) => {
    const point = (text: string) => { const [before, after] = text.split('|'); return { unit: 1, before, after }; };
    const blocks = blocksOf(['a']).concat({ text: from.replace('|', ''), kind: 'text', box: null }, blocksOf(['z']));
    expect(movePlace({ blocks, start: point(from), end: null }, key, byWord)).toEqual({ blocks, start: point(to), end: null });
  });

  it('goes on to the next block, and stops at both ends', () => {
    const texts = ['ab', 'cd'];
    const at = (unit: number, offset: number) => ({ blocks: blocksOf(texts), start: { unit, before: texts[unit].slice(0, offset), after: texts[unit].slice(offset) }, end: null });
    expect(movePlace(at(0, 2), 'ArrowRight', false)).toEqual(at(1, 0));
    expect(movePlace(at(1, 0), 'ArrowLeft', false)).toEqual(at(0, 2));
    expect(movePlace(at(0, 0), 'ArrowLeft', false)).toEqual(at(0, 0));
    expect(movePlace(at(1, 2), 'ArrowRight', false)).toEqual(at(1, 2));
  });
});

describe('What was changed in a field that changed too', () => {
  it.each([
    ['Titre', 'Titre bis', 'Titre', 'Titre bis'],
    ['Titre', 'Titre bis', 'Titre de Paul', 'Titre bis de Paul'],
    ['Titre', 'Mon Titre', 'Titre de Paul', 'Mon Titre de Paul'],
    ['Titre', 'Titre', 'Titre de Paul', 'Titre de Paul'],
    ['Un resume', 'Un resume court', 'Autre texte', 'Autre texte court'],
  ])('"%s" typed as "%s", now "%s"', (former, typed, next, expected) => {
    expect(carryTyping(former, typed, next)).toBe(expected);
  });
});

describe('The blocks of the page', () => {
  const page = () => {
    const content = document.createElement('div');
    content.innerHTML = '<p><span>Un </span><strong>mot</strong><br><span>suite</span><span contenteditable="false">image</span></p>'
      + '<ul><li>a</li><li><ul><li>b</li></ul></li></ul><p><br data-lexical-managed-linebreak="true"></p>';
    return content;
  };

  it('reads each one, an end of line and an image as one character', () => {
    expect(textUnitsOf(page()).map(({ text }) => text)).toEqual(['Un mot\nsuite\uFFFC', 'a', 'b', '']);
  });

  it('tells the running text from a table, a note and a code block', () => {
    const content = document.createElement('div');
    content.innerHTML = '<p>a</p><div data-lexical-decorator="true"><table><tr><th><p>b</p></th><td><p>c</p></td></tr></table></div>'
      + '<div data-lexical-decorator="true"><p>d</p></div><div data-lexical-decorator="true"><div class="cm-content"><div class="cm-line">e</div></div></div>';
    const units = textUnitsOf(content);
    expect(units.map(({ text, kind }) => [text, kind])).toEqual([['a', 'text'], ['b', 'cell'], ['c', 'cell'], ['d', 'note'], ['e', 'code']]);
    expect(units.map(({ box }) => box && Array.from(content.children).indexOf(box))).toEqual([null, 1, 1, 2, 3]);
  });

  it('gives every point of a block back', () => {
    const units = textUnitsOf(page());
    units.forEach(({ element, text }, unit) => {
      for (let offset = 0; offset <= text.length; offset += 1) {
        const point = domPointAt(element, offset);
        expect(textPointAt(units, point.node, point.offset)).toEqual({ unit, before: text.slice(0, offset), after: text.slice(offset) });
      }
    });
    // After an end of line, on the next one.
    expect(domPointAt(units[0].element, 7)).toEqual({ node: units[0].element.childNodes[3].firstChild, offset: 0 });
  });
});
