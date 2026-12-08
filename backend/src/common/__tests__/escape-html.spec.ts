import * as assert from 'node:assert/strict';
import { escapeHtml } from '../escape-html';

// A name, a label or a URL goes between the tags of an e-mail or a notification. Left as it is,
// `<` opens a tag the text did not ask for and `&` starts a reference a reader turns back into a
// character the text never held. The five characters below are the ones it cannot carry as itself.

// Each of the five, alone, inside a text and twice in the same text.
const SPECIAL_CHARACTERS: ReadonlyArray<readonly [string, string]> = [
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
  ['"', '&quot;'],
  ["'", '&#039;'],
];

function testEverySpecialCharacterBecomesItsReference() {
  for (const [character, reference] of SPECIAL_CHARACTERS) {
    for (const text of [character, `a${character}b`, `a ${character} and ${character}`]) {
      assert.equal(
        escapeHtml(text),
        text.split(character).join(reference),
        `every '${character}' of '${text}' becomes its reference`,
      );
    }
  }
}

function testTheAmpersandIsEscapedFirst() {
  // `&lt;` is four characters and no `<`: escaped, it stays that text and stops being a reference
  // a reader would turn back into `<`.
  assert.equal(escapeHtml('&lt;'), '&amp;lt;');
  // And the other way round: a `<` is escaped once, never into an escaped reference.
  assert.equal(escapeHtml('<'), '&lt;');
  assert.equal(escapeHtml('A & B'), 'A &amp; B');
}

function testTextsWithoutASpecialCharacterAreUnchanged() {
  for (const text of ['', 'Fromage', 'formaggio-supremo', 'T-4', 'café', 'a_b', 'https://doc.kadratis.com']) {
    assert.equal(escapeHtml(text), text, `'${text}' has nothing to escape`);
  }
}

function testAnApostropheBecomesItsNumericReference() {
  // A named reference does not exist for `'`: the numeric one is what the e-mails carry, so a
  // reader shows the apostrophe and no tag is opened by it.
  assert.equal(escapeHtml("l'espace"), 'l&#039;espace');
  assert.equal(escapeHtml("'"), '&#039;');
}

function main() {
  testEverySpecialCharacterBecomesItsReference();
  testTheAmpersandIsEscapedFirst();
  testTextsWithoutASpecialCharacterAreUnchanged();
  testAnApostropheBecomesItsNumericReference();
  console.log('escape-html.spec: ok');
}

main();