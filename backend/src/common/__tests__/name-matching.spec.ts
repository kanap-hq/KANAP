import * as assert from 'node:assert/strict';
import { findRecordByName, foldedNameSql, namedSql, proposedRecord, type ImportMatchState } from '../name-matching';

// The record a name of a file finds (`findRecordByName`), the same in every import: written exactly so,
// else the only one of that name, case and spaces aside, else accents aside. Two records of the very same
// name are several, at every step and for Kad's proposal too, named by their references.

type Row = { id: string; name: string; ref: string };
const rows: Row[] = [
  { id: 'a', name: 'Serveur-É', ref: 'AST-1' },
  { id: 'b', name: 'Serveur-É', ref: 'AST-2' },
  { id: 'c', name: 'Autre', ref: 'AST-3' },
];
const label = (row: Row) => row.ref;

function testSameNameRefused() {
  for (const cell of ['Serveur-É', 'serveur-é', 'Serveur-E']) {
    const found = findRecordByName(rows, cell, { beyondCase: true, label });
    assert.equal(found.kind, 'many', cell);
    assert.deepEqual(found.kind === 'many' && found.names, ['AST-1', 'AST-2'], cell);
  }
  const accents = findRecordByName(rows, 'Serveur-E', { beyondCase: true, label });
  assert.equal(accents.kind === 'many' && accents.level, 'accents');
  const exact = findRecordByName(rows, 'Serveur-É', { beyondCase: false, label });
  assert.equal(exact.kind === 'many' && exact.level, 'case');
  const one = findRecordByName(rows, 'autre', { beyondCase: true, label });
  assert.deepEqual(one.kind === 'one' && [one.row.id, one.how], ['c', 'case']);
}

function testAccentsAside() {
  const found = findRecordByName(rows, 'Serveur-E', { beyondCase: true, label });
  assert.equal(found.kind, 'many', 'accents aside, two records of one name are two');
  assert.deepEqual(found.kind === 'many' && [found.level, found.names], ['accents', ['AST-1', 'AST-2']]);
  const named = findRecordByName(rows, 'Serveur-E', { beyondCase: true });
  assert.deepEqual(named.kind === 'many' && named.names, ['Serveur-É', 'Serveur-É'], 'named by their names without a label');
  const one = findRecordByName(rows, 'Àutre', { beyondCase: true, label });
  assert.deepEqual(one.kind === 'one' && [one.row.id, one.how], ['c', 'accents']);
  assert.equal(findRecordByName(rows, 'Serveur-E', { beyondCase: false, label }).kind, 'none', 'no accent step');
}

function testProposalOfSeveralRecords() {
  const state: ImportMatchState = { matches: new Map(), refused: new Map() };
  const args = { proposals: { asset_name: { web: 'Serveur-É' } }, unmatched: [], column: 'asset_name', value: 'web', line: 2, rows, reads: true, ref: label };
  const many = proposedRecord(state, args);
  assert.deepEqual(many, { kind: 'many', names: ['AST-1', 'AST-2'] });
  assert.equal(state.matches.size, 0, 'not taken');
  assert.equal(state.refused.size, 0, 'the row is refused instead, naming the records');
  assert.equal(proposedRecord(state, { ...args, value: 'Serveur-É' }), undefined, 'no proposal: the value itself');
}

// Lot N2: a run of inner spaces is one space, as the catalogs fold it (`normalizeAlias`): a cell
// written `Acme  Corp` (a copy-paste, a spreadsheet concatenation) is the name `Acme Corp`.
const spaced: Row[] = [
  { id: 'a', name: 'Acme Corp', ref: 'SUP-1' },
  { id: 'b', name: 'Autre', ref: 'SUP-2' },
];
// Two records whose names differ only by their spaces.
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
    const found = findRecordByName(spaced, cell, { beyondCase: true, label });
    assert.deepEqual(found.kind === 'one' && [found.row.id, found.how], ['a', how], cell);
  }
  // Without the accents step, a name of two spaces still finds the record.
  const plain = findRecordByName(spaced, 'acme  corp', { beyondCase: false, label });
  assert.deepEqual(plain.kind === 'one' && [plain.row.id, plain.how], ['a', 'case']);
  // A name nothing holds is still nothing.
  assert.equal(findRecordByName(spaced, 'Acme  Works', { beyondCase: true, label }).kind, 'none');
}

function testTwinsByTheirSpaces() {
  // The exact spelling wins; any other one may be both.
  for (const [cell, id] of [['Acme Corp', 'a'], [' Acme  Corp ', 'b']]) {
    const found = findRecordByName(twins, cell, { beyondCase: true, label });
    assert.deepEqual(found.kind === 'one' && [found.row.id, found.how], [id, 'exact'], cell);
  }
  for (const cell of ['ACME CORP', 'Acme   Corp', 'Acme\u00a0Corp']) {
    const found = findRecordByName(twins, cell, { beyondCase: true, label });
    assert.deepEqual(found.kind === 'many' && [found.level, found.names], ['case', ['SUP-1', 'SUP-2']], cell);
  }
}

// Compatibility forms are no matter of case or spaces: `CO²` is another name than `CO2`, found accents aside only.
function testCompatibilityForms() {
  const gases: Row[] = [{ id: 'a', name: 'CO2', ref: 'R-1' }];
  assert.equal(findRecordByName(gases, 'CO\u00b2', { beyondCase: false }).kind, 'none');
  const found = findRecordByName(gases, 'CO\u00b2', { beyondCase: true });
  assert.equal(found.kind === 'one' && found.how, 'accents', 'a match the report lists, and the person can undo');
}

// The SQL side: a column name, never an expression, as the fragment goes into the query as it is. The key
// itself is compared with `foldKey` in the interfaces' HTTP spec, on a database.
function testFoldedNameSql() {
  assert.match(foldedNameSql('product_name', 's'), /lower\(s\.product_name\)/);
  assert.throws(() => foldedNameSql('name) OR 1 = 1 --'), /Unsafe name column/);
  assert.throws(() => foldedNameSql('name', 'a; DROP TABLE assets'), /Unsafe name column/);
  assert.throws(() => namedSql('name', "'x'"), /Unsafe parameter/);
}

function run() {
  testSameNameRefused();
  testAccentsAside();
  testProposalOfSeveralRecords();
  testInnerSpacesFindTheRecord();
  testTwinsByTheirSpaces();
  testCompatibilityForms();
  testFoldedNameSql();
  console.log('name-matching.spec: ok');
}

run();
