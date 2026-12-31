import * as assert from 'node:assert/strict';
import { matchCode } from '../csv-sheet/codes';
import { rowsWithKey } from '../list-index';
import {
  accentFreeKey, findRecordByName, foldedNameSql, foldKey, matchByName, proposalFor, proposedRecord, undoneMatch,
  type ImportMatchState, type NameMatch,
} from '../name-matching';

// Lot I3 of 26.11.9, fixes after the adversarial review (finding 3). An import that refuses a name
// of several records exactly or case aside (`caseBlind: false`: the links of the technologies, the
// contracts, the cost centers) refuses it at every step: two records of the very same name are two
// records, accents aside and for Kad's proposal too, named by their references. An import that
// keeps the first record of a name (`caseBlind: true`) keeps it exactly and case aside, as before;
// accents aside, every record counts there too (T-I3a, fixes E): several refuse the row, named.

type Row = { id: string; name: string; ref: string };
const rows: Row[] = [
  { id: 'a', name: 'Serveur-É', ref: 'AST-1' },
  { id: 'b', name: 'Serveur-É', ref: 'AST-2' },
  { id: 'c', name: 'Autre', ref: 'AST-3' },
];
const label = (row: Row) => row.ref;

function testSameNameRefusedWhenNotCaseBlind() {
  for (const cell of ['Serveur-É', 'serveur-é', 'Serveur-E']) {
    const found = findRecordByName(rows, cell, { beyondCase: true, caseBlind: false, label });
    assert.equal(found.kind, 'many', cell);
    assert.deepEqual(found.kind === 'many' && found.names, ['AST-1', 'AST-2'], cell);
  }
  const accents = findRecordByName(rows, 'Serveur-E', { beyondCase: true, caseBlind: false, label });
  assert.equal(accents.kind === 'many' && accents.level, 'accents');
  const exact = findRecordByName(rows, 'Serveur-É', { beyondCase: false, caseBlind: false, label });
  assert.equal(exact.kind === 'many' && exact.level, 'case', 'exactly: the refusal of today');
  const one = findRecordByName(rows, 'autre', { beyondCase: true, caseBlind: false, label });
  assert.deepEqual(one.kind === 'one' && [one.row.id, one.how], ['c', 'case']);
}

function testFirstRecordKeptWhenCaseBlind() {
  const found = findRecordByName(rows, 'Serveur-É', { beyondCase: true, caseBlind: true, label });
  assert.deepEqual(found.kind === 'one' && [found.row.id, found.how], ['a', 'exact'], 'the first record, as before');
  const folded = findRecordByName(rows, 'serveur-é', { beyondCase: true, caseBlind: true, label });
  assert.deepEqual(folded.kind === 'one' && [folded.row.id, folded.how], ['a', 'case'], 'case aside: the first record, as before');
}

function testSameNameRefusedAccentsAsideWhenCaseBlind() {
  const found = findRecordByName(rows, 'Serveur-E', { beyondCase: true, caseBlind: true, label });
  assert.equal(found.kind, 'many', 'accents aside, two records of one name are two');
  assert.deepEqual(found.kind === 'many' && [found.level, found.names], ['accents', ['AST-1', 'AST-2']]);
  const named = findRecordByName(rows, 'Serveur-E', { beyondCase: true, caseBlind: true });
  assert.deepEqual(named.kind === 'many' && named.names, ['Serveur-É', 'Serveur-É'], 'named by their names without a label');
  const one = findRecordByName(rows, 'Àutre', { beyondCase: true, caseBlind: true, label });
  assert.deepEqual(one.kind === 'one' && [one.row.id, one.how], ['c', 'accents']);
  assert.equal(findRecordByName(rows, 'Serveur-E', { beyondCase: false, caseBlind: true, label }).kind, 'none', 'no accent step');
}

function testProposalOfSeveralRecords() {
  const state: ImportMatchState = { matches: new Map(), refused: new Map() };
  const args = { proposals: { asset_name: { web: 'Serveur-É' } }, unmatched: [], column: 'asset_name', value: 'web', line: 2, rows, reads: true, ref: label };
  const many = proposedRecord(state, { ...args, caseBlind: false });
  assert.deepEqual(many, { kind: 'many', names: ['AST-1', 'AST-2'] });
  assert.equal(state.matches.size, 0, 'not taken');
  assert.equal(state.refused.size, 0, 'the row is refused instead, naming the records');
  const one = proposedRecord(state, { ...args, caseBlind: true });
  assert.deepEqual(one?.kind === 'one' && one.row.id, 'a');
  assert.equal(proposedRecord(state, { ...args, value: 'Serveur-É', caseBlind: false }), undefined, 'no proposal: the value itself');
}

// Lot N2: a run of inner spaces is one space, as the catalogs fold it (`normalizeAlias`): a cell
// written `Acme  Corp` (a copy-paste, a spreadsheet concatenation) is the name `Acme Corp`.
const spaced: Row[] = [
  { id: 'a', name: 'Acme Corp', ref: 'SUP-1' },
  { id: 'b', name: 'Autre', ref: 'SUP-2' },
];
// Two records whose names differ only by their spaces: one name written twice.
const twins: Row[] = [
  { id: 'a', name: 'Acme Corp', ref: 'SUP-1' },
  { id: 'b', name: 'Acme  Corp', ref: 'SUP-2' },
];

function testInnerSpacesFindTheRecord() {
  // A run of inner spaces is one space, at every step: the name the record holds, however the cell
  // writes it (`how` tells the first step that found it, the spaces aside).
  const cells: Array<[string, 'exact' | 'case']> = [
    ['Acme  Corp', 'exact'],
    ['  Acme   Corp ', 'exact'],
    ['Acme\u00a0Corp', 'exact'], // a non-breaking space, as a copy-paste leaves it
    ['ACME\tCorp', 'case'],
    ['acme  corp', 'case'],
  ];
  for (const [cell, how] of cells) {
    const found = findRecordByName(spaced, cell, { beyondCase: true, caseBlind: false, label });
    assert.deepEqual(found.kind === 'one' && [found.row.id, found.how], ['a', how], cell);
  }
  // Without the accents step, a name of two spaces still finds the record.
  const plain = findRecordByName(spaced, 'acme  corp', { beyondCase: false, caseBlind: false, label });
  assert.deepEqual(plain.kind === 'one' && [plain.row.id, plain.how], ['a', 'case']);
  // A name nothing holds is still nothing.
  assert.equal(findRecordByName(spaced, 'Acme  Works', { beyondCase: true, caseBlind: false, label }).kind, 'none');
}

function testInnerSpaceTwinsAreAnAmbiguity() {
  // An import that keeps the first record of a name keeps the first, as two equal names leave it.
  const blind = findRecordByName(twins, 'Acme  Corp', { beyondCase: true, caseBlind: true, label });
  assert.deepEqual(blind.kind === 'one' && [blind.row.id, blind.how], ['a', 'exact'], 'the first record, as before');
  // An import that refuses a name of several records refuses it, however the cell writes the spaces.
  for (const cell of ['Acme  Corp', 'Acme Corp', 'ACME   CORP']) {
    const found = findRecordByName(twins, cell, { beyondCase: true, caseBlind: false, label });
    assert.equal(found.kind, 'many', cell);
    assert.deepEqual(found.kind === 'many' && [found.level, found.names], ['case', ['SUP-1', 'SUP-2']], cell);
  }
}

// The SQL side of the rule (lot N2): an import that compares a name in SQL folds its column the way
// `foldKey` folds the cell, or a stored `Serveur  Compta` would never come back to meet the cell.
function testFoldedNameSql() {
  assert.equal(foldedNameSql('name'), `regexp_replace(lower(btrim(name)), '\\s+', ' ', 'g')`);
  assert.equal(foldedNameSql('product_name', 's'), `regexp_replace(lower(btrim(s.product_name)), '\\s+', ' ', 'g')`);
  // A column name, never an expression: the fragment goes into the query as it is.
  assert.throws(() => foldedNameSql('name) OR 1 = 1 --'), /Unsafe name column/);
  assert.throws(() => foldedNameSql('name', 'a; DROP TABLE assets'), /Unsafe name column/);
}

/** The rule written the plain way, list after list: what the index must give. */
function plainMatch<T extends { name: string }>(list: readonly T[], cell: string, beyondCase: boolean): NameMatch<T> {
  const spaced = (value: string) => value.trim().replace(/\s+/g, ' ');
  for (const [key, how] of [[spaced, 'exact'], [foldKey, 'case'], [accentFreeKey, 'accents']] as const) {
    if (how === 'accents' && !beyondCase) break;
    const found = list.filter((row) => key(row.name) === key(cell));
    if (found.length > 1) return { kind: 'many' };
    if (found.length === 1) return { kind: 'one', row: found[0], how };
  }
  return { kind: 'none' };
}

function testSameResultsAsThePlainRule() {
  let state = 5;
  const pick = <T>(of: readonly T[]): T => of[(state = (state * 48271) % 2147483647) % of.length];
  const word = () => `${pick(['E', 'É', 'e', 'é', 'A'])}${pick(['', ' ', '  '])}${pick(['b', 'B', 'c', 'ç'])}${pick(['', ' ', ' 1'])}`;
  let several = 0;
  for (let round = 0; round < 400; round += 1) {
    const list = Array.from({ length: 6 }, (_, id) => ({ id, name: word() }));
    for (let i = 0; i < 12; i += 1) {
      const cell = word();
      for (const beyondCase of [true, false]) {
        const expected = plainMatch(list, cell, beyondCase);
        assert.deepEqual(matchByName(list, cell, { beyondCase }), expected, JSON.stringify([list, cell]));
        if (expected.kind === 'many') several += 1;
      }
      const same = list.filter((row) => foldKey(row.name) === foldKey(cell));
      const kept = findRecordByName(list, cell, { beyondCase: true, caseBlind: true });
      if (same.length > 0) assert.equal(kept.kind === 'one' && kept.row, same[0], 'the first record of a name is kept');
      // A record the import creates joins the end of the list: the next cell finds it.
      if (i === 5) list.push({ id: 99, name: word() });
    }
  }
  assert.ok(several > 100, 'names of several records are compared too');
}

function testCodes() {
  const codes = ['0010', '10', '20', '0030', 'A1', '20'];
  assert.deepEqual(matchCode('10', codes), { kind: 'exact', code: '10' });
  assert.deepEqual(matchCode('30', codes), { kind: 'stripped', code: '0030' });
  assert.deepEqual(matchCode('0020', codes), { kind: 'stripped', code: '20' }, 'the same code twice is one code');
  assert.equal(matchCode('010', codes).kind, 'ambiguous');
  assert.equal(matchCode('B2', codes).kind, 'none');
}

/** Each name of a list is read a fixed number of times, however many cells the file has. */
function testNamesAreReadOnce() {
  const readsFor = (cells: number): number => {
    let reads = 0;
    const list = Array.from({ length: 50 }, (_, i) => ({ get name() { reads += 1; return `Record ${i}`; } }));
    for (let i = 0; i < cells; i += 1) {
      matchByName(list, `record ${i}`);
      findRecordByName(list, `other ${i}`, { beyondCase: true, caseBlind: false });
    }
    return reads;
  };
  assert.equal(readsFor(1_000), readsFor(100));
  let keys = 0;
  const keyOf = (row: string) => { keys += 1; return row; };
  const list = ['a', 'b', 'a'];
  for (let i = 0; i < 100; i += 1) assert.equal(rowsWithKey(list, keyOf, 'a').length, 2);
  assert.equal(keys, 3);

  // The names a person undid and the names Kad proposed, read once too.
  let undoneReads = 0;
  const undone = [{ column: 'supplier', name: null, get value() { undoneReads += 1; return 'Acme'; } }] as unknown as Parameters<typeof undoneMatch>[0];
  assert.equal(undoneMatch(undone, 'supplier', 'acme'), true);
  const once = undoneReads;
  for (let i = 0; i < 50; i += 1) assert.equal(undoneMatch(undone, 'supplier', `other ${i}`), false);
  assert.equal(undoneReads, once);
  assert.equal(proposalFor({ supplier: { 'Acme  Corp': 'Acme' } }, 'supplier', 'ACME corp'), 'Acme');
  assert.equal(proposalFor({ supplier: { 'Acme  Corp': 'Acme' } }, 'supplier', 'Other'), undefined);
}

function run() {
  testSameResultsAsThePlainRule();
  testCodes();
  testNamesAreReadOnce();
  testSameNameRefusedWhenNotCaseBlind();
  testFirstRecordKeptWhenCaseBlind();
  testSameNameRefusedAccentsAsideWhenCaseBlind();
  testProposalOfSeveralRecords();
  testInnerSpacesFindTheRecord();
  testInnerSpaceTwinsAreAnAmbiguity();
  testFoldedNameSql();
  console.log('name-matching.spec: ok');
}

run();
