import { describe, expect, it } from 'vitest';
import { carryTyping, domPointAt, findPoint, movePlace, sameUnits, textPointAt, textUnitsOf } from './textUnits';

/** The caret at "|" in `former`, then in `next`, a block per entry. */
function follow(former: string[], next: string[]) {
  const unit = former.findIndex((text) => text.includes('|'));
  const [before, after] = former[unit].split('|');
  const found = findPoint(former.map((text) => text.replace('|', '')), { unit, before, after }, next)!;
  return next.map((text, index) => (index === found.unit ? `${text.slice(0, found.offset)}|${text.slice(found.offset)}` : text));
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
  ])('%s', (_name, former, next, expected) => {
    expect(follow(former, next)).toEqual(expected);
  });

  it('matches the blocks that hold the most text, not the empty ones', () => {
    expect(sameUnits(['', 'une ligne', ''], ['une ligne', '', ''])).toEqual([-1, 0, 2]);
    expect(findPoint([], { unit: 0, before: '', after: '' }, [])).toBeNull();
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
    const texts = ['a', from.replace('|', ''), 'z'];
    expect(movePlace({ texts, start: point(from), end: null }, key, byWord)).toEqual({ texts, start: point(to), end: null });
  });

  it('goes on to the next block, and stops at both ends', () => {
    const texts = ['ab', 'cd'];
    const at = (unit: number, offset: number) => ({ texts, start: { unit, before: texts[unit].slice(0, offset), after: texts[unit].slice(offset) }, end: null });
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
