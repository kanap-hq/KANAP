import * as assert from 'node:assert/strict';
import { rowsApprovalFacts, rowsBilan, rowsCard } from '../import/ai-import-runner.service';

// Lot I3 of 26.11.9, correctifs L: on dev, Kad imported `applications-vendor.xlsx` and wrote that the
// "Vendor" column filled no supplier, while the card listed six suppliers matched by the publisher
// (T-I3k). The model repeats the sentence of the approval faithfully: it now names the check's
// matches as the card does (column title, value, reference and name), the first ones, and says that
// a publisher's match links the application to that supplier.

type Origin = 'server' | 'model' | 'editor';
const match = (value: string, ref: string, target: string, origin: Origin, lines: number[] = [2]) => ({
  column: 'supplier_name', name: null, value, target, ref, origin,
  reason: origin === 'editor' ? 'editor' as const : 'accents' as const, lines, count: lines.length, undoable: true,
});

const check = (matches: ReturnType<typeof match>[], matchesTotal = matches.length) => rowsBilan({
  ok: true, total: 12, inserted: 9, updated: 2, unchanged: 0, errors: [], warnings: [],
  ...(matches.length > 0 ? { matches, matchesTotal } : {}),
} as any, true, [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);

function testThePublishersMatchesAreSaid() {
  const run = check([match('Microsoft', 'SUP-1', 'Microsoft', 'editor', [2, 5]), match('SAP', 'SUP-2', 'SAP', 'editor', [4])]);
  assert.equal(rowsApprovalFacts(run, { titles: new Map([['supplier_name', 'Supplier']]), language: 'en' }),
    'On approval: 9 records created, 2 updated, 0 unchanged; 2 values of the file matched to existing records: '
    + 'Supplier (publisher): Microsoft → SUP-1 Microsoft, Supplier (publisher): SAP → SUP-2 SAP; '
    + 'each application whose publisher names an existing supplier is linked to that supplier.');
  assert.equal(rowsApprovalFacts(run, { titles: new Map([['supplier_name', 'Fournisseur']]), language: 'fr' }),
    'On approval: 9 records created, 2 updated, 0 unchanged; 2 values of the file matched to existing records: '
    + 'Fournisseur (éditeur): Microsoft → SUP-1 Microsoft, Fournisseur (éditeur): SAP → SUP-2 SAP; '
    + 'each application whose publisher names an existing supplier is linked to that supplier.', 'the card\'s title, in the person\'s language');
  console.log('  the approval names the publisher\'s matches as the card does, and the link to the supplier: OK');
}

function testTheFirstMatchesThenHowManyMore() {
  const names = ['Microsoft', 'Salesforce', 'SAP', 'Cegid', 'SERVICENOW', 'hubspot'];
  const run = check(names.map((name, index) => match(name, `SUP-${index + 1}`, name, index === 0 ? 'server' : 'editor')), 8);
  const facts = rowsApprovalFacts(run, { titles: new Map([['supplier_name', 'Supplier']]), language: 'en' });
  assert.equal(facts, 'On approval: 9 records created, 2 updated, 0 unchanged; 8 values of the file matched to existing records: '
    + 'Supplier: Microsoft → SUP-1 Microsoft, Supplier (publisher): Salesforce → SUP-2 Salesforce, Supplier (publisher): SAP → SUP-3 SAP, '
    + 'and 5 more; each application whose publisher names an existing supplier is linked to that supplier.');
  const server = rowsApprovalFacts(check([match('Societe Generale', 'SUP-4', 'Société Générale', 'server')]), {
    titles: new Map([['supplier_name', 'Supplier']]), language: 'en',
  });
  assert.equal(server, 'On approval: 9 records created, 2 updated, 0 unchanged; 1 values of the file matched to existing records: '
    + 'Supplier: Societe Generale → SUP-4 Société Générale.', 'no publisher, no link to say');
  console.log('  the first matches, then how many more; the link only for a publisher\'s match: OK');
}

function testACheckWithoutMatchesKeepsItsSentence() {
  assert.equal(rowsApprovalFacts(check([]), { titles: new Map(), language: 'fr' }), 'On approval: 9 records created, 2 updated, 0 unchanged.');
  assert.equal(rowsApprovalFacts(check([])), 'On approval: 9 records created, 2 updated, 0 unchanged.');
  console.log('  a check without matches keeps its sentence: OK');
}

// Lot I4 of 26.11.9 (D21): the stored values the rows clear with `-` are said, as the card counts them.
function testTheClearedValuesAreSaid() {
  const clearing = (cleared: number) => rowsBilan({ ok: true, total: 2, inserted: 0, updated: 2, unchanged: 0, cleared, errors: [], warnings: [] } as any, true, [2, 3]);
  assert.equal(clearing(3).cleared, 3, 'the card\'s count');
  assert.equal(rowsApprovalFacts(clearing(3)), 'On approval: 0 records created, 2 updated, 0 unchanged; 3 stored values cleared (cells holding "-").');
  assert.equal(rowsApprovalFacts(clearing(1)), 'On approval: 0 records created, 2 updated, 0 unchanged; 1 stored value cleared (cells holding "-").');
  assert.equal(rowsApprovalFacts(clearing(0)), 'On approval: 0 records created, 2 updated, 0 unchanged.');
  console.log('  the values cleared with `-`, only when there are some: OK');
}

// Q1 of 26.11.9: the records the rows update are named, on the person's lines, by reference then name
// (the name alone when the family has none), the first ten, then how many more.
function testTheUpdatesAreNamed() {
  const lines = Array.from({ length: 14 }, (_, index) => index + 3);
  const updating = (count: number) => rowsBilan({
    ok: true, total: 14, inserted: 0, updated: count, unchanged: 14 - count, errors: [], warnings: [],
    updates: Array.from({ length: Math.min(count, 20) }, (_, index) => ({ row: index + 2, ref: index === 1 ? null : `PRJ-${index + 1}`, name: `P${index + 1}` })),
    updatesTotal: count,
  } as any, true, lines);
  const two = updating(2);
  assert.deepEqual(two.report.kind === 'rows' && two.report.updates, [{ row: 3, ref: 'PRJ-1', name: 'P1' }, { row: 4, ref: null, name: 'P2' }], 'on the person\'s lines');
  assert.equal(rowsApprovalFacts(two), 'On approval: 0 records created, 2 updated (file line 3: PRJ-1 P1, file line 4: P2), 12 unchanged.');
  assert.match(rowsApprovalFacts(updating(12)), /file line 12: PRJ-10 P10, and 2 more\), 2 unchanged\.$/);
  console.log('  the records updated, named by line and reference, then how many more: OK');
}

// Q1 of 26.11.9, pass D: on dev, Kad wrote "[PRJ-20](R9 Q1 Projet C)", a link whose address is the
// project's name. Each record updated carries the address of its page when its family has one (the
// page the card links), and the sentence links its name to it; a cost center, which the card links
// to no page, is named without an address.
function testTheUpdatesCarryTheirPage() {
  const updating = (key: 'portfolio_projects' | 'cost_centers', entry: { ref: string | null; name: string }) => rowsCard(key, rowsBilan({
    ok: true, total: 1, inserted: 0, updated: 1, unchanged: 0, errors: [], warnings: [], updates: [{ row: 2, ...entry }], updatesTotal: 1,
  } as any, true, [2]), []);
  const project = updating('portfolio_projects', { ref: 'PRJ-20', name: 'R9 Q1 Projet C' });
  assert.deepEqual(project.report.kind === 'rows' && project.report.updates,
    [{ row: 2, ref: 'PRJ-20', name: 'R9 Q1 Projet C', page_url: '/portfolio/projects/PRJ-20/summary' }]);
  assert.equal(rowsApprovalFacts(project),
    'On approval: 0 records created, 1 updated (file line 2: PRJ-20 [R9 Q1 Projet C](/portfolio/projects/PRJ-20/summary)), 0 unchanged.');
  // A bracket of the name would close the link early: it is escaped.
  assert.match(rowsApprovalFacts(updating('portfolio_projects', { ref: 'PRJ-21', name: 'Cave [pilote]' })),
    /file line 2: PRJ-21 \[Cave \\\[pilote\\\]\]\(\/portfolio\/projects\/PRJ-21\/summary\)\)/);
  // So is a backslash, which would otherwise escape the closing bracket.
  assert.match(rowsApprovalFacts(updating('portfolio_projects', { ref: 'PRJ-22', name: 'Cave C:\\' })),
    /file line 2: PRJ-22 \[Cave C:\\\\\]\(\/portfolio\/projects\/PRJ-22\/summary\)\)/);
  const costCenter = updating('cost_centers', { ref: null, name: 'CC-01 Finance' });
  assert.deepEqual(costCenter.report.kind === 'rows' && costCenter.report.updates, [{ row: 2, ref: null, name: 'CC-01 Finance' }]);
  assert.equal(rowsApprovalFacts(costCenter), 'On approval: 0 records created, 1 updated (file line 2: CC-01 Finance), 0 unchanged.');
  console.log('  each record updated carries the address of its page, when its family has one: OK');
}

// 26.12.4: the card shows the values an update changes, before and after; the sentence, which the model reads, names the columns alone.
function testTheColumnsAnUpdateChangesAreSaid() {
  const run = rowsBilan({
    ok: true, total: 1, inserted: 0, updated: 1, unchanged: 0, errors: [], warnings: [], updatesTotal: 1,
    updates: [{ row: 2, ref: 'APP-5', name: 'Ledger', changesTotal: 5, changes: [
      { column: 'criticality', before: 'Critical', after: 'High' }, { column: 'notes', before: 'Old', after: null }, { column: 'supplier_name', after: 'SAP' },
    ] }],
  } as any, true, [2]);
  assert.equal(rowsApprovalFacts(run, { titles: new Map([['criticality', 'Criticality']]), language: 'en' }),
    'On approval: 0 records created, 1 updated (file line 2: APP-5 Ledger [changes Criticality, notes, supplier_name, and 2 more]), 0 unchanged.');
  console.log('  the columns an update changes, without their values: OK');
}

testThePublishersMatchesAreSaid();
testTheColumnsAnUpdateChangesAreSaid();
testTheFirstMatchesThenHowManyMore();
testTheUpdatesAreNamed();
testTheUpdatesCarryTheirPage();
testACheckWithoutMatchesKeepsItsSentence();
testTheClearedValuesAreSaid();
