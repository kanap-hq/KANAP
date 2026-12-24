import * as assert from 'node:assert/strict';
import { changeText, rowChanges } from '../import-changes';
import type { CsvDataRow } from '../types';

// What a row changes on its record, for the imports that read their own file: the card of an
// import tells each value before and after.

const row = (cells: Record<string, string>) => ({ line: 2, cells } as unknown as CsvDataRow);
const stored = { name: 'Contoso', notes: 'Old', city: null, active: true, since: new Date(2024, 0, 15), rate: '12.50', supplier_id: 'a', status: 'enabled' };

function testBeforeAndAfter() {
  const file = row({ name: 'Contoso', notes: '-', city: 'Lyon', active: 'non', since: '01/02/2024', rate: '13,5' });
  assert.deepEqual(rowChanges(file, stored, { name: 'Contoso', notes: null, city: 'Lyon', active: false, since: '2024-02-01', rate: 13.5 }, 'fr'), [
    { column: 'notes', before: 'Old', after: null },
    { column: 'city', before: null, after: 'Lyon' },
    { column: 'active', before: 'oui', after: 'non' },
    { column: 'since', before: '15/01/2024', after: '01/02/2024' },
    { column: 'rate', before: '12,50', after: '13,5' },
  ], 'unchanged values are left out, a cleared one says so');
}

function testLinksAndOtherColumns() {
  const file = row({ supplier_name: 'Fabrikam', contact: 'ann@example.com', other: '' });
  assert.deepEqual(rowChanges(file, stored, { supplier_id: 'b' }, 'en', { columnOf: { supplier_id: 'supplier_name' }, untold: ['supplier_id'], also: ['contact', 'other', 'supplier_name'] }), [
    { column: 'supplier_name', after: 'Fabrikam' },
    { column: 'contact', after: 'ann@example.com' },
  ], 'a link says its new value alone, a blank cell nothing');
}

function testLongText() {
  assert.equal(changeText('  a\n b '), 'a b');
  assert.equal(changeText(' '), null);
  assert.equal(changeText('x'.repeat(200))!.length, 120);
}

testBeforeAndAfter();
testLinksAndOtherColumns();
testLongText();
console.log('import-changes.spec: ok');
