import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as path from 'node:path';
import AdmZip = require('adm-zip');
import { getMetadataArgsStorage } from 'typeorm';
import { backendPath } from '../../common/__tests__/backend-root';
import { PRIORITY_LEVELS, Task } from '../../tasks/task.entity';
import { PortfolioProject, PROJECT_SCHEDULING_MODES } from '../portfolio-project.entity';
import { PortfolioRequest } from '../portfolio-request.entity';
import { DEFAULT_TASK_TYPES } from '../portfolio-task-type.entity';
import { WEEKLY_EXPORT_LABELS } from '../services/portfolio-weekly-report-labels';
import { PortfolioWeeklyReportService } from '../services/portfolio-weekly-report.service';

/**
 * The "Changes" of the period report never print a code, an id or a column name: a coded value
 * reads with the word its screen shows, in the file's language, an id reads as the name of its
 * record, and every column has its label. The columns come from the entities, so a new text or id column fails here until it is sorted.
 * The words are compared to the frontend locale files (`ci-changes.sh` runs the backend suite
 * when `portfolio.json`, `admin.json` or `common.json` changes).
 */

const LANGUAGES = ['en', 'fr', 'de', 'es'] as const;
type Language = (typeof LANGUAGES)[number];
type ReportEntity = 'request' | 'project' | 'task';

const ENTITIES: Record<ReportEntity, { target: unknown; join: string; ref: string }> = {
  request: { target: PortfolioRequest, join: 'JOIN portfolio_requests r ON r.id = a.record_id', ref: 'REQ-1' },
  project: { target: PortfolioProject, join: 'JOIN portfolio_projects p ON p.id = a.record_id', ref: 'PRJ-1' },
  task: { target: Task, join: 'JOIN tasks t ON t.id = a.record_id', ref: 'T-1' },
};

/** Text a person wrote: shown as written. */
const FREE_TEXT = new Set(['name', 'title', 'description', 'override_justification', 'current_situation', 'expected_benefits']);
/** Never listed as a changed field (`CHANGE_NOISE_KEYS`): the status has its own chain. */
const NOT_LISTED = new Set(['id', 'tenant_id', 'status', 'related_object_type']);

/** The coded columns: their codes, and where the screens keep their words. */
const ALLOCATION = { codes: ['auto', 'manual'], words: ['admin', 'auditLogs.values.allocationMode'] as const };
const CODED: Record<string, { codes: readonly string[]; words: readonly [string, string] }> = {
  scheduling_mode: { codes: PROJECT_SCHEDULING_MODES, words: ['portfolio', 'workspace.project.schedulingModes'] },
  it_effort_allocation_mode: ALLOCATION,
  business_effort_allocation_mode: ALLOCATION,
  origin: { codes: ['standard', 'fast_track', 'legacy'], words: ['portfolio', 'origin'] },
  priority_level: { codes: Object.keys(PRIORITY_LEVELS), words: ['portfolio', 'priority'] },
};

/** Ids the audit rows carry beside the saved columns. */
const EXTRA_IDS: Record<ReportEntity, string[]> = {
  request: ['converted_to_project_id'],
  project: [],
  task: ['converted_to_request_id'],
};

/** Columns whose label is the one of the History tab (`admin.json`), in the export as on screen. */
const HISTORY_LABELS = [
  'baseline_start_date',
  'baseline_end_date',
  'baseline_effort_it',
  'baseline_effort_business',
  'converted_to_project_id',
  'created_by_id',
];

const words = (language: Language, [file, key]: readonly [string, string]): Record<string, string> => {
  const tree = JSON.parse(
    fs.readFileSync(path.join(backendPath(), '..', 'frontend', 'src', 'locales', language, `${file}.json`), 'utf8'),
  );
  return key.split('.').reduce((node, part) => node[part], tree);
};

const columnsOf = (entity: ReportEntity, type: string): string[] =>
  getMetadataArgsStorage()
    .columns.filter((column) => column.target === ENTITIES[entity].target)
    .filter((column) => column.options.type === type || (type === 'uuid' && column.propertyName.endsWith('_id')))
    .map((column) => column.propertyName)
    .filter((name) => !NOT_LISTED.has(name));

type FieldChange = { key: string; before: unknown; after: unknown };

function reportOf(entity: ReportEntity, fieldChanges: FieldChange[]) {
  const row = {
    record_id: 'record-1',
    name: 'Cellar probes',
    item_number: 1,
    status: 'planned',
    modified_day: '2026-09-16',
    update_count: 1,
    status_chain: [],
    field_changes: fieldChanges,
  };
  const manager: any = {
    query: async (sql: string, params: any[]) => {
      if (sql.includes(ENTITIES[entity].join)) return [row];
      if (/ANY\(\$2::text\[\]\)/.test(sql)) return params[1].map((id: string) => ({ id, name: `Name of ${id}`, readable: true }));
      return [];
    },
  };
  const query = {
    tenantId: '44dd2037-a4a7-4943-8b63-5b2c95cff52b',
    startDate: '2026-09-14',
    endDate: '2026-09-20',
    timeZone: 'Europe/Paris',
    entities: [entity],
  };
  return { svc: new PortfolioWeeklyReportService(), query, manager };
}

async function exportedLine(entity: ReportEntity, language: Language, change: FieldChange): Promise<string> {
  const { svc, query, manager } = reportOf(entity, [change]);
  const csv = await svc.exportCsv(query, { tasks: {}, manager, language });
  const line = csv.content.split('\n').find((entry) => entry.startsWith(ENTITIES[entity].ref));
  assert.ok(line, `${entity} ${change.key} ${language}: the modified row has its line`);
  return line;
}

async function testExamples() {
  const teamwork = { key: 'scheduling_mode', before: 'collaborative', after: 'independent' };
  const english = await exportedLine('project', 'en', teamwork);
  assert.ok(english.includes('Teamwork: Together → Each on their own'), english);
  const french = await exportedLine('project', 'fr', teamwork);
  assert.ok(french.includes('Travail en équipe : Ensemble → Chacun pour soi'), french);
  const allocation = await exportedLine('project', 'fr', { key: 'it_effort_allocation_mode', before: 'auto', after: 'manual' });
  assert.ok(allocation.includes('Mode de ventilation de la charge IT : Automatique → Manuel'), allocation);
  const origin = await exportedLine('project', 'fr', { key: 'origin', before: 'fast_track', after: 'legacy' });
  assert.ok(origin.includes('Origine : Fast-track → Historique'), origin);
  const priority = await exportedLine('task', 'fr', { key: 'priority_level', before: 'normal', after: 'blocker' });
  assert.ok(priority.includes('Priorité : Moyenne → Bloquant'), priority);
  const request = await exportedLine('request', 'fr', { key: 'converted_to_project_id', before: null, after: 'p-1' });
  assert.ok(request.includes('Converti en projet : vide → Name of p-1'), request);
  const task = await exportedLine('task', 'fr', { key: 'converted_to_request_id', before: null, after: 'r-1' });
  assert.ok(task.includes('Converti en demande : vide → Name of r-1'), task);
}

/** The number as the language writes it, the no-break spaces of French read as plain spaces. */
const plainSpaces = (line: string): string => line.replace(/[\u00a0\u202f]/g, ' ').replace(/"$/, '');

/** A quantity reads as on the project page; a text made of digits stays as written. */
async function testNumbers() {
  const expected: Record<Language, string[]> = {
    en: ['9 → 11', '7.5 → 1,250', '44.44 → 0'],
    fr: ['9 → 11', '7,5 → 1 250', '44,44 → 0'],
    de: ['9 → 11', '7,5 → 1.250', '44,44 → 0'],
    es: ['9 → 11', '7,5 → 1.250', '44,44 → 0'],
  };
  const changes = [['9.00', '11.00'], ['7.50', '1250.00'], ['44.44', 0]];
  for (const entity of ['request', 'project'] as const) {
    const keys = columnsOf(entity, 'numeric');
    assert.ok(keys.length > 0);
    for (const key of keys) {
      for (const language of LANGUAGES) {
        for (const [index, [before, after]] of changes.entries()) {
          const line = plainSpaces(await exportedLine(entity, language, { key, before, after }));
          // The space before the value: `9 → 11` is not the end of `x9 → 11`.
          assert.ok(line.endsWith(` ${expected[language][index]}`), `${language} ${entity}.${key}: ${line}`);
        }
      }
    }
  }
  assert.deepEqual(columnsOf('task', 'numeric'), []);
  const { svc, query, manager } = reportOf('project', [{ key: 'estimated_effort_it', before: '7.50', after: '1250.00' }]);
  const xlsx = await svc.exportXlsx(query, null, { tasks: {}, manager, language: 'fr' });
  const cells = new AdmZip(xlsx.content).getEntries().map((entry) => entry.getData().toString('utf8')).join('');
  assert.ok(plainSpaces(cells).includes(' 7,5 → 1 250<'), 'the Excel file writes the same numbers');
  for (const [entity, key] of [['project', 'name'], ['request', 'name'], ['task', 'title'], ['task', 'description']] as const) {
    for (const language of LANGUAGES) {
      const line = plainSpaces(await exportedLine(entity, language, { key, before: '0042', after: '2026.00' }));
      assert.ok(line.endsWith(' 0042 → 2026.00'), `${language} ${entity}.${key}: ${line}`);
    }
  }
}

/** A value the lists do not hold (old data) is written as stored. */
async function testUnknownCode() {
  for (const language of LANGUAGES) {
    const line = await exportedLine('project', language, { key: 'scheduling_mode', before: 'old_mode', after: 'independent' });
    assert.ok(line.includes('old_mode → '), line);
  }
}

async function testEveryCodedColumn() {
  for (const entity of Object.keys(ENTITIES) as ReportEntity[]) {
    for (const key of columnsOf(entity, 'text')) {
      if (FREE_TEXT.has(key)) continue;
      const coded = CODED[key];
      assert.ok(coded, `${entity}.${key}: a new text column, free text or coded?`);
      for (const language of LANGUAGES) {
        const expected = words(language, coded.words);
        for (const code of coded.codes) {
          assert.ok(expected[code], `${language}: the screen names ${key} ${code}`);
          const line = await exportedLine(entity, language, { key, before: null, after: code });
          assert.ok(line.replace(/"$/, '').endsWith(` → ${expected[code]}`), `${language} ${key} ${code}: ${line}`);
        }
      }
    }
  }
}

async function testEveryIdColumn() {
  for (const entity of Object.keys(ENTITIES) as ReportEntity[]) {
    const keys = [...columnsOf(entity, 'uuid'), ...EXTRA_IDS[entity]];
    assert.ok(keys.length > 0);
    const { svc, query, manager } = reportOf(entity, keys.map((key) => ({ key, before: null, after: `id-${key}` })));
    const result = await svc.list(query, { tasks: {}, manager });
    const rows = { request: result.requests, project: result.projects, task: result.tasks! }[entity].modified;
    for (const field of rows[0].changes!.fields) {
      assert.deepEqual([field.kind, field.after], ['ref', `Name of id-${field.key}`], `${entity}.${field.key}`);
    }
  }
}

/** No column is left to the humanised key. */
async function testEveryColumnLabel() {
  const missing: string[] = [];
  for (const entity of Object.keys(ENTITIES) as ReportEntity[]) {
    const columns = getMetadataArgsStorage()
      .columns.filter((column) => column.target === ENTITIES[entity].target)
      .map((column) => column.propertyName)
      .filter((name) => !NOT_LISTED.has(name) && !['item_number', 'created_at', 'updated_at'].includes(name));
    for (const key of [...columns, ...EXTRA_IDS[entity]]) {
      for (const language of LANGUAGES) {
        const labels = WEEKLY_EXPORT_LABELS[language];
        const label = (entity === 'task' ? labels.taskFields : labels.portfolioFields)[key];
        if (!label) missing.push(`${language} ${entity}.${key}`);
        else if (HISTORY_LABELS.includes(key)) {
          assert.equal(label, words(language, ['admin', 'auditLogs.fields'])[key], `${language} ${key}`);
        }
      }
    }
  }
  assert.deepEqual(missing, []);
}

/** A shipped type the tenant kept reads in the file's language; a renamed or added one as written. */
async function testTaskTypeChange() {
  const types = [
    ...DEFAULT_TASK_TYPES.map((type) => ({ id: `tt-${type.code}`, name: type.name as string, code: type.code as string | null })),
    { id: 'tt-own', name: 'Audit', code: null },
  ];
  const lineOf = async (language: Language, rows: typeof types, before: string, after: string) => {
    const { svc, query, manager } = reportOf('task', [{ key: 'task_type_id', before, after }]);
    const reads: any = {
      query: async (sql: string, params: any[]) => {
        if (!sql.includes('FROM portfolio_task_types')) return manager.query(sql, params);
        assert.ok(sql.includes('tenant_id = $1'));
        assert.equal(params[0], query.tenantId);
        return rows.filter((row) => !params[1] || params[1].includes(row.id));
      },
    };
    const csv = await svc.exportCsv(query, { tasks: {}, manager: reads, language });
    const line = csv.content.split('\n').find((entry) => entry.startsWith('T-1'));
    return line!.replace(/"$/, '');
  };
  for (const language of LANGUAGES) {
    const shown = words(language, ['common', 'taskTypes']) as unknown as Record<string, { label: string }>;
    for (const { code } of DEFAULT_TASK_TYPES) {
      const line = await lineOf(language, types, 'tt-own', `tt-${code}`);
      assert.ok(line.endsWith(`Audit → ${shown[code].label}`), `${language} ${code}: ${line}`);
    }
  }
  // The customer's own names: a shipped type renamed, and an added type that happens to be called "Problem".
  const own = [{ id: 'tt-1', name: 'Ticket', code: 'problem' }, { id: 'tt-2', name: 'Problem', code: null }];
  const line = await lineOf('fr', own, 'tt-1', 'tt-2');
  assert.ok(line.endsWith('Ticket → Problem'), line);
}

async function run() {
  // Every part runs, so one failure does not hide the others.
  const failures: unknown[] = [];
  for (const test of [testExamples, testNumbers, testUnknownCode, testEveryCodedColumn, testEveryIdColumn, testEveryColumnLabel, testTaskTypeChange]) {
    try {
      await test();
    } catch (error) {
      failures.push(error);
      console.error(`${test.name}: ${(error as Error).message}`);
    }
  }
  if (failures.length > 0) process.exit(1);
  console.log('portfolio-weekly-report-readable-values.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
