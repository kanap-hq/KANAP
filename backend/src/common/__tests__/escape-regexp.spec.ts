import * as assert from 'node:assert/strict';
import { escapeRegExp } from '../escape-regexp';

// A record reference or a column name goes into a `RegExp` built from a template. Left as it is,
// `.`, `(`, `+`, `?` and the rest read as syntax: the pattern matches more than the text (`a.b`
// finds `axb`) or stops compiling (`a[b`). Escaped, it finds the text and nothing else.

// Every character of the class, alone and set in a text.
const SPECIAL_CHARACTERS = ['.', '*', '+', '?', '^', '$', '{', '}', '(', ')', '|', '[', ']', '\\'];

// Candidate texts over a small alphabet: what an unescaped pattern is free to match by mistake.
const CANDIDATES = (() => {
  const alphabet = ['a', 'b', 'x', ...SPECIAL_CHARACTERS, ''];
  const two = [];
  for (const head of alphabet) for (const tail of alphabet) two.push(head + tail);
  return ['', ...two];
})();

function testEveryCharacterOfTheClassIsEscaped() {
  for (const character of SPECIAL_CHARACTERS) {
    for (const text of [character, `a${character}b`, `x${character}`]) {
      assert.notEqual(escapeRegExp(text), text, `'${text}' carries a character to escape`);
      const pattern = new RegExp(escapeRegExp(text));
      // The escaped text matches exactly the strings that hold it, and nothing read as syntax.
      for (const candidate of CANDIDATES) {
        assert.equal(
          pattern.test(candidate),
          candidate.includes(text),
          `the escaped '${text}' matches '${candidate}' as the text itself does`,
        );
      }
    }
  }
}

function testTextsAnUnescapedPatternWouldWiden() {
  // Unescaped, each of these patterns is wider than its text; escaped, they are not.
  for (const [text, widened] of [['a.b', 'axb'], ['a*b', 'ab'], ['a+b', 'ab'], ['a?b', 'b']] as const) {
    assert.equal(new RegExp(text).test(widened), true, `the unescaped '${text}' finds '${widened}'`);
    assert.equal(new RegExp(escapeRegExp(text)).test(widened), false, `the escaped '${text}' does not`);
  }
}

function testTextsAnUnescapedPatternRefuses() {
  // Unescaped, these patterns stop being the text: one matches the empty string, three do not
  // compile, two never match the text they were written from.
  assert.equal(new RegExp('(1+1)?').test(''), true, 'the unescaped group is optional');
  assert.equal(new RegExp(escapeRegExp('(1+1)?')).test(''), false);
  assert.equal(new RegExp(escapeRegExp('(1+1)?')).test('(1+1)?'), true);

  for (const text of ['a(b', 'a)b', 'a[b']) {
    assert.throws(() => new RegExp(text), `the unescaped '${text}' does not compile`);
    assert.doesNotThrow(() => new RegExp(escapeRegExp(text)), `the escaped '${text}' compiles`);
  }

  // `^` and `$` are anchors: unescaped, the pattern asks for the start or the end of the text in
  // its middle, so it never finds the text it was written from.
  for (const text of ['a^b', 'a$b']) {
    assert.equal(new RegExp(text).test(text), false, `the unescaped '${text}' does not find itself`);
    assert.equal(new RegExp(escapeRegExp(text)).test(text), true, `the escaped '${text}' does`);
  }
}

function testTextsWithoutASpecialCharacterAreUnchanged() {
  for (const text of ['', 'Fromage', 'formaggio-supremo', 'T-4', 'CL-2', 'café', 'a_b']) {
    assert.equal(escapeRegExp(text), text, `'${text}' has nothing to escape`);
  }
}

function main() {
  testEveryCharacterOfTheClassIsEscaped();
  testTextsAnUnescapedPatternWouldWiden();
  testTextsAnUnescapedPatternRefuses();
  testTextsWithoutASpecialCharacterAreUnchanged();
  console.log('escape-regexp.spec: ok');
}

main();