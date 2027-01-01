import * as assert from 'node:assert/strict';
import type { TableGrid } from '../attachments/table-attachment';
import { buildImportMapping, type AiImportColumnMappingInput, type AiImportTemplateColumn } from '../import/ai-import-mapping';
import { AI_IMPORT_TARGETS, importColumnTitle } from '../import/ai-import-targets';

// What an import card says of a file:
// - a required cell left blank and a required cell whose value is not read are counted apart, and the
//   value not read is quoted;
// - in a task file, the only column of the person in charge (Responsable, Owner, Verantwortlich...) is the
//   assignee, whatever list the mapping put it in; not when the file also has a column of assignees.

const text = (value: string) => ({ kind: 'text' as const, value });

function grid(headers: string[], rows: string[][]): TableGrid {
  return {
    format: 'csv', sheetName: null, sheetCount: 1,
    header: headers.map(text), headerLine: 1, width: headers.length,
    rows: rows.map((row) => row.map((cell) => (cell === '' ? undefined : text(cell)))), lines: rows.map((_, index) => index + 2),
  } as TableGrid;
}

function template(key: 'tasks' | 'incidents'): AiImportTemplateColumn[] {
  const specs = AI_IMPORT_TARGETS[key].columns({} as any) as any[];
  return specs.map((spec) => ({ ...spec, title: importColumnTitle(spec, 'fr'), required: spec.required === true }) as AiImportTemplateColumn);
}

function map(key: 'tasks' | 'incidents', file: TableGrid, columns: Array<[string, number]>) {
  const entries: AiImportColumnMappingInput[] = columns.map(([column, source]) => ({ column, source, confidence: 'high' }));
  return buildImportMapping(file, template(key), { importKey: key, filename: 'fichier.csv', columns: entries, assumptions: [] }, 'fr');
}

function testBlankAndUnreadAreCountedApart() {
  const file = grid(['Titre', 'Gravité'], [['Panne', 'major'], ['Lenteur', 'Très grave'], ['Coupure', ''], ['', 'Inconnue']]);
  const { preview } = map('incidents', file, [['title', 1], ['severity', 2]]);
  assert.equal(preview.rows_missing_required, 2, 'the row without a severity, and the row without a title');
  assert.equal(preview.rows_unread_required, 2, 'the two severities no value of the list names');
  assert.deepEqual(preview.unread_values.severity, ['Très grave', 'Inconnue']);
  const read = map('incidents', grid(['Titre', 'Gravité'], [['Panne', 'major']]), [['title', 1], ['severity', 2]]).preview;
  assert.deepEqual([read.rows_missing_required, read.rows_unread_required], [0, 0]);
}

function testPersonInChargeIsTheAssignee() {
  const mapped = (headers: string[], columns: Array<[string, number]>) =>
    Object.fromEntries(map('tasks', grid(headers, [headers.map((_, index) => (index === 0 ? 'Tâche' : `p${index}@example.com`))]), columns)
      .preview.columns.map((column) => [column.column, column.source?.header]));
  for (const header of ['Responsable', 'E-mail du responsable', 'Responsable de la tâche', 'Owner', 'Task owner', 'Owner email', 'Verantwortlich', 'Verantwortliche/r', 'E-Mail des Verantwortlichen', 'Correo del responsable']) {
    assert.deepEqual(mapped(['Titre', header], [['title', 1], ['owner_email_1', 2]]), { title: 'Titre', assignee_email: header }, header);
  }
  for (const assigned of ['Assigné à', 'Assigné(e) à', 'E-mail de l’assigné', 'Assigned to', 'Assignee', 'Zugewiesen an', 'Zuständig', 'Asignado a']) {
    assert.deepEqual(
      mapped(['Titre', 'Responsable', assigned], [['title', 1], ['owner_email_1', 2], ['assignee_email', 3]]),
      { title: 'Titre', owner_email_1: 'Responsable', assignee_email: assigned }, `beside ${assigned}`,
    );
    const left = mapped(['Titre', 'Responsable', assigned], [['title', 1], ['owner_email_1', 2]]);
    assert.equal(left.owner_email_1, 'Responsable', `beside ${assigned}, left unmapped`);
  }
  // A file exported from the tasks list numbers its owners: they stay owners.
  assert.deepEqual(mapped(['Titre', 'E-mail du responsable 1'], [['title', 1], ['owner_email_1', 2]]), { title: 'Titre', owner_email_1: 'E-mail du responsable 1' });
}

testBlankAndUnreadAreCountedApart();
testPersonInChargeIsTheAssignee();
console.log('ai-import-required-and-assignee.spec: ok');
