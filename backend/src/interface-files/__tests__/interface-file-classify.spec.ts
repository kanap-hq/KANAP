import * as assert from 'node:assert/strict';
import type { CsvDataRow } from '../../common/csv-sheet/types';
import { classifyInterfaceFile, type InterfaceFileRowResult, type InterfaceFileState } from '../interface-file-classify';
import type { InterfaceFileColumn } from '../interface-file-columns';

// The classification of an interface file without a database: each row type created, taken over, updated,
// unchanged, ambiguous or refused; labels, duplicates, an instance left out of a usage, what the file never
// changes, and the blank and `-` rule.

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const [a1, a2, a3, c1, c2, c3, k1, k2] = [1, 2, 3, 11, 12, 13, 21, 22].map(id);
const [d1, d2, d3, d4, d5, d6, d7, d8, d9] = [31, 32, 33, 34, 35, 36, 37, 38, 39].map(id);
const [i1, i2, l1, l2, l3, l4, l5, s1, g1] = [41, 42, 51, 52, 53, 54, 55, 61, 71].map(id);
const [p1, p2, p3, p4, u1, u2, u3, x1, x2] = [81, 82, 83, 84, 91, 92, 93, 101, 102].map(id);
const none = { source_endpoint: null, target_endpoint: null, trigger_details: null, env_job_name: null, authentication_mode: null,
  monitoring_url: null, env_notes: null, status: null, integration_tool_application_id: null };
const values = { trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json', job_name: null };
const deployment = (dId: string, application_id: string, environment: string, name: string | null = null, company_ids: string[] = []) =>
  ({ id: dId, application_id, environment, name, company_ids });

const state: InterfaceFileState = {
  applications: [{ id: a1, reference: 'APP-1' }, { id: a2, reference: 'APP-2' }, { id: a3, reference: 'APP-3' }],
  companies: [{ id: c1, item_number: 1, name: 'Armor' }, { id: c2, item_number: 2, name: ' armor ' }, { id: c3, item_number: 3, name: 'Brest' }],
  connections: [{ id: k1, reference: 'CONN-1' }, { id: k2, reference: 'CONN-2' }],
  deployments: [deployment(d1, a1, 'prod'), deployment(d2, a2, 'prod'), deployment(d3, a3, 'prod'), deployment(d4, a1, 'qa'),
    deployment(d5, a2, 'qa'), deployment(d6, a3, 'qa'), deployment(d7, a2, 'prod', 'East', [c3]), deployment(d8, a2, 'test'), deployment(d9, a3, 'test')],
  interfaces: [
    { id: i1, reference: 'INT-1', business_code: 'IF-1', name: 'Orders', business_purpose: 'Orders', source_application_id: a1,
      target_application_id: a3, route: 'via_middleware', lifecycle: 'active', middleware: [a2] },
    { id: i2, reference: 'INT-2', business_code: null, name: 'Twin', business_purpose: 'Twin', source_application_id: a1,
      target_application_id: a3, route: 'via_middleware', lifecycle: 'active', middleware: [a2] },
  ],
  legs: [
    { id: l1, interface_id: i1, leg_type: 'extract', shared_leg_id: s1, trigger_type: null, integration_pattern: null, data_format: null, job_name: null },
    { id: l2, interface_id: i1, leg_type: 'load', shared_leg_id: null, ...values },
    { id: l3, interface_id: i2, leg_type: 'extract', shared_leg_id: null, ...values },
    { id: l4, interface_id: i2, leg_type: 'extract', shared_leg_id: null, ...values },
    { id: l5, interface_id: i2, leg_type: 'load', shared_leg_id: null, ...values },
  ],
  definitions: [{ id: s1, name: 'Orders extract', leg_type: 'extract', business_application_id: a1, middleware_application_id: a2, ...values }],
  configurations: [{ id: g1, shared_leg_id: s1, source_instance_id: d1, target_instance_id: d2, ...none, status: 'active' }],
  instances: [
    { id: p1, interface_id: i1, environment: 'prod', name: null, lifecycle: 'active', company_ids: [] },
    { id: p2, interface_id: i1, environment: 'qa', name: 'QA', lifecycle: 'active', company_ids: [] },
    { id: p3, interface_id: i1, environment: 'qa', name: 'QA', lifecycle: 'active', company_ids: [] },
    { id: p4, interface_id: i2, environment: 'prod', name: null, lifecycle: 'active', company_ids: [] },
  ],
  usages: [
    { id: u1, interface_instance_id: p1, interface_leg_id: l1, shared_config_id: g1, source_instance_id: d1, target_instance_id: d2, ...none },
    { id: u2, interface_instance_id: p1, interface_leg_id: l2, shared_config_id: null, source_instance_id: d2, target_instance_id: d3,
      ...none, trigger_details: '-', env_notes: 'night', status: 'active' },
    { id: u3, interface_instance_id: p4, interface_leg_id: l5, shared_config_id: null, source_instance_id: d2, target_instance_id: d3, ...none, status: 'active' },
  ],
  links: [
    { id: x1, connection_id: k1, interface_binding_id: u2, shared_config_id: null, notes: 'Primary' },
    { id: x2, connection_id: k2, interface_binding_id: null, shared_config_id: g1, notes: null },
  ],
};

type Cells = Partial<Record<InterfaceFileColumn, string>> & { row_type: string };
/** The rows as the export writes the stored records. */
const stored: Record<string, Cells> = {
  i1: { row_type: 'interface', ref: 'INT-1', business_code: 'IF-1', name: 'Orders', business_purpose: 'Orders', source_application: 'APP-1',
    target_application: 'APP-3', route_type: 'via_middleware', middleware_applications: 'APP-2', lifecycle: 'active' },
  l1: { row_type: 'leg', interface: 'INT-1', leg_type: 'extract', definition: s1 },
  l2: { row_type: 'leg', interface: 'INT-1', leg_type: 'load', trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' },
  s1: { row_type: 'definition', ref: s1, name: 'Orders extract', leg_type: 'extract', business_application: 'APP-1', middleware_application: 'APP-2',
    trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' },
  g1: { row_type: 'configuration', ref: g1, definition: s1, source_deployment: 'APP-1 prod', target_deployment: 'APP-2 prod',
    source_environment: 'prod', target_environment: 'prod', status: 'active' },
  p1: { row_type: 'instance', ref: p1, interface: 'INT-1', environment: 'prod', lifecycle: 'active' },
  u1: { row_type: 'usage', interface: 'INT-1', instance: p1, environment: 'prod', leg_type: 'extract', configuration: g1,
    source_deployment: 'APP-1 prod', target_deployment: 'APP-2 prod', source_environment: 'prod', target_environment: 'prod' },
  u2: { row_type: 'usage', interface: 'INT-1', instance: p1, environment: 'prod', leg_type: 'load', source_deployment: 'APP-2 prod',
    target_deployment: 'APP-3 prod', source_environment: 'prod', target_environment: 'prod', trigger_details: "'-", env_notes: 'night', status: 'active' },
  x1: { row_type: 'link', interface: 'INT-1', instance: p1, leg_type: 'load', connection: 'CONN-1', notes: 'Primary' },
  x2: { row_type: 'link', configuration: g1, connection: 'CONN-2' },
};

function classify(...cells: Cells[]): InterfaceFileRowResult[] {
  const rows: CsvDataRow[] = cells.map((row, i) => ({ line: i + 2, cells: row as Record<string, string>, amounts: {}, dates: {}, errors: [] }));
  return classifyInterfaceFile(rows, state);
}
/** Each row's outcome, with its error code when refused. */
const outcomes = (results: InterfaceFileRowResult[]) => results.map((r) => (r.error ? `${r.outcome} ${r.error.code}${r.error.column ? ` ${r.error.column}` : ''}` : r.outcome));
const one = (cells: Cells) => outcomes(classify(cells))[0];
const edit = (name: string, change: Partial<Cells>): Cells => ({ ...stored[name], ...change });

function unchanged() {
  const results = classify(...Object.values(stored));
  assert.deepEqual(outcomes(results), Object.values(stored).map(() => 'unchanged'));
  assert.deepEqual(results.map((r) => r.handle), [i1, l1, l2, s1, g1, p1, u1, u2, x1, x2]);
  assert.deepEqual([results[0].ref, results.some((r) => r.matched)], ['INT-1', false]);
}

function updates() {
  const results = classify(edit('i1', { name: 'Orders v2', business_code: '-' }), edit('l2', { job_name: 'nightly' }), edit('s1', { data_format: 'xml' }),
    edit('g1', { status: 'retired', target_deployment: 'APP-2 prod/East:Brest' }), edit('p1', { name: 'Main', companies: 'COMP-3|COMP-1' }),
    edit('u2', { env_notes: '-', trigger_details: '', integration_tool: 'APP-2' }), edit('x1', { notes: '-' }));
  assert.deepEqual(outcomes(results), results.map(() => 'update'));
  assert.deepEqual(results.map((r) => r.fields), [['business_code', 'name'], ['job_name'], ['data_format'], ['target_deployment', 'status'],
    ['name', 'companies'], ['env_notes', 'integration_tool'], ['notes']]);
  // Blank keeps, a guarded dash is the value "-", `-` on a value already empty changes nothing.
  assert.equal(one(edit('u2', { trigger_details: '', env_notes: '', source_endpoint: '-' })), 'unchanged');
  assert.deepEqual(classify(edit('u2', { trigger_details: '-' }))[0].fields, ['trigger_details']);
}

function creations() {
  const results = classify(
    { row_type: 'interface', ref: '#new', name: 'Returns', business_purpose: 'Returns', source_application: 'APP-3', target_application: 'APP-1',
      route_type: 'via_middleware', middleware_applications: 'APP-2', business_code: 'IF-NEW' },
    { row_type: 'definition', ref: '#def', name: 'Returns extract', leg_type: 'extract', business_application: 'APP-3', middleware_application: 'APP-2',
      trigger_type: 'event', integration_pattern: 'api', data_format: 'json' },
    { row_type: 'leg', interface: '#new', leg_type: 'extract', definition: '#def' },
    { row_type: 'leg', interface: 'IF-NEW', leg_type: 'load', trigger_type: 'event', integration_pattern: 'api', data_format: 'json' },
    { row_type: 'configuration', ref: '#cfg', definition: '#def', source_deployment: 'APP-3 prod', target_deployment: 'APP-2 prod' },
    { row_type: 'instance', ref: '#prod', interface: '#new', environment: 'prod', companies: 'COMP-1' },
    { row_type: 'usage', instance: '#prod', leg_type: 'extract', configuration: '#cfg' },
    { row_type: 'usage', instance: '#prod', leg_type: 'load', source_deployment: 'APP-2 prod', target_deployment: 'APP-1 prod' },
    { row_type: 'link', configuration: '#cfg', connection: 'CONN-1' },
    { row_type: 'link', instance: '#prod', leg_type: 'load', connection: 'CONN-2', notes: 'Backup' },
    // A new link on a stored usage, and a new instance of a stored interface.
    { row_type: 'link', instance: p1, leg_type: 'load', connection: 'CONN-2' },
    { row_type: 'instance', interface: 'INT-1', environment: 'dev' },
  );
  assert.deepEqual(outcomes(results), results.map(() => 'create'));
  assert.deepEqual(results.slice(0, 3).map((r) => r.handle), ['new:2', 'new:3', 'new:4']);
  // What a creation needs.
  assert.equal(one({ row_type: 'interface', name: 'Bare', source_application: 'APP-1', target_application: 'APP-3', route_type: 'direct' }),
    'error INTERFACE_FILE_VALUE_REQUIRED business_purpose');
  assert.equal(one({ row_type: 'interface', name: 'Hub', business_purpose: 'x', source_application: 'APP-1', target_application: 'APP-3', route_type: 'via_middleware' }),
    'error INTERFACE_FILE_VALUE_REQUIRED middleware_applications');
  assert.equal(one({ row_type: 'leg', interface: 'INT-1', leg_type: 'transform' }), 'error INTERFACE_FILE_VALUE_REQUIRED trigger_type');
  assert.equal(one({ row_type: 'usage', instance: p2, leg_type: 'load' }), 'error INTERFACE_FILE_VALUE_REQUIRED source_deployment');
  assert.equal(one({ row_type: 'instance', interface: 'INT-1', environment: 'mars' }), 'error INTERFACE_FILE_VALUE_INVALID environment');
  assert.equal(one({ row_type: 'definition', name: 'Odd', leg_type: 'direct', business_application: 'APP-1', middleware_application: 'APP-2',
    trigger_type: 'x', integration_pattern: 'y', data_format: 'z' }), 'error INTERFACE_FILE_VALUE_INVALID leg_type');
}

function takeovers() {
  // Found without their ids, by their natural keys: listed as taken over.
  const results = classify(
    { ...stored.i1, ref: '' },
    { ...stored.s1, ref: '#mine' },
    { ...stored.g1, ref: '', status: 'retired' },
    { row_type: 'instance', ref: '#main', interface: 'IF-1', environment: 'prod' },
    { row_type: 'usage', instance: '#main', leg_type: 'load', env_notes: 'night' },
  );
  assert.deepEqual(outcomes(results), ['unchanged', 'unchanged', 'update', 'unchanged', 'unchanged']);
  assert.deepEqual(results.map((r) => r.matched), [true, true, true, true, false]);
  // Without a business code: by name, in any case, and both applications. Two rows that take over one record are both refused.
  assert.deepEqual(classify({ row_type: 'interface', name: ' ORDERS ', source_application: 'APP-1', target_application: 'APP-3' })
    .map((r) => [r.outcome, r.matched, r.ref, r.fields]), [['update', true, 'INT-1', ['name']]]);
  assert.deepEqual(outcomes(classify(stored.i1, { row_type: 'interface', name: 'Orders', source_application: 'APP-1', target_application: 'APP-3' })),
    ['error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW']);
}

function ambiguities() {
  const twins = classify({ row_type: 'instance', ref: '#a', interface: 'INT-1', environment: 'qa', name: 'QA' },
    { row_type: 'instance', ref: '#b', interface: 'INT-1', environment: 'qa', name: 'qa' },
    { row_type: 'usage', instance: '#a', leg_type: 'load', source_deployment: 'APP-2 qa', target_deployment: 'APP-3 qa' });
  assert.deepEqual(outcomes(twins), ['ambiguous INTERFACE_FILE_AMBIGUOUS ref', 'ambiguous INTERFACE_FILE_AMBIGUOUS ref', 'error INTERFACE_FILE_REF_REFUSED instance']);
  assert.equal(twins[0].error!.params!.candidates, `${p2}, ${p3}`);
  assert.equal(one(edit('p1', { companies: 'Armor' })), 'ambiguous INTERFACE_FILE_AMBIGUOUS companies');
  assert.equal(one(edit('p1', { companies: 'brest' })), 'update');
  // An interface with two legs of one type: its legs by their ids, its usages and links refused.
  assert.equal(one({ row_type: 'leg', ref: l3, interface: 'INT-2', leg_type: 'extract', trigger_type: 'schedule' }), 'unchanged');
  assert.equal(one({ row_type: 'leg', interface: 'INT-2', leg_type: 'extract' }), 'ambiguous INTERFACE_FILE_AMBIGUOUS leg_type');
  assert.equal(one({ row_type: 'usage', instance: p4, leg_type: 'load' }), 'ambiguous INTERFACE_FILE_AMBIGUOUS leg_type');
  assert.equal(one({ row_type: 'link', instance: p4, leg_type: 'load', connection: 'CONN-1' }), 'ambiguous INTERFACE_FILE_AMBIGUOUS leg_type');
}

function errors() {
  const elsewhere = id(999);
  assert.deepEqual(outcomes(classify(
    { row_type: 'instance', ref: elsewhere, interface: 'INT-1', environment: 'prod' },
    { row_type: 'leg', interface: 'INT-99', leg_type: 'load' },
    { row_type: 'usage', instance: p1, leg_type: 'load', connection: 'CONN-1' },
    { row_type: 'flow' },
    { row_type: '' },
    edit('i1', { name: '-' }),
    edit('g1', { source_deployment: 'APP-1 mars' }),
    edit('g1', { source_deployment: 'APP-9 prod' }),
    edit('i1', { source_application: 'Orders app' }),
    { row_type: 'link', configuration: g1, connection: 'CONN-9' },
    edit('u2', { source_environment: 'qa' }),
  )), [
    'error INTERFACE_FILE_NOT_FOUND ref', 'error INTERFACE_FILE_NOT_FOUND interface', 'error INTERFACE_FILE_COLUMN_NOT_ALLOWED connection',
    'error INTERFACE_FILE_ROW_TYPE_INVALID row_type', 'error INTERFACE_FILE_VALUE_REQUIRED row_type', 'error CSV_VALUE_CANNOT_BE_CLEARED name',
    'error INTERFACE_FILE_VALUE_INVALID source_deployment', 'error INTERFACE_FILE_NOT_FOUND source_deployment',
    'error INTERFACE_FILE_VALUE_INVALID source_application', 'error INTERFACE_FILE_NOT_FOUND connection',
    'error INTERFACE_FILE_ENVIRONMENT_MISMATCH source_environment',
  ]);
}

function labelsAndDuplicates() {
  assert.deepEqual(outcomes(classify(
    { row_type: 'instance', ref: '#x', interface: 'INT-1', environment: 'dev' },
    { row_type: 'instance', ref: '#x', interface: 'INT-1', environment: 'test' },
    { row_type: 'usage', instance: '#x', leg_type: 'load', source_deployment: 'APP-2 prod', target_deployment: 'APP-3 prod' },
    { row_type: 'usage', instance: '#nobody', leg_type: 'load' },
    // The same label in two kinds names two records.
    { row_type: 'configuration', ref: '#x', definition: s1, source_deployment: 'APP-1 qa', target_deployment: 'APP-2 qa' },
    stored.p1, { ...stored.p1, lifecycle: 'retired' },
    stored.x2, stored.x2,
  )), ['error INTERFACE_FILE_LABEL_DUPLICATE ref', 'error INTERFACE_FILE_LABEL_DUPLICATE ref', 'error INTERFACE_FILE_REF_REFUSED instance',
    'error INTERFACE_FILE_NOT_FOUND instance', 'create', 'error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW',
    'error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW']);
}

function instanceLeftOut() {
  const usage = (source: string, target: string, extra: Partial<Cells> = {}): Cells => ({ row_type: 'usage', interface: 'INT-1', leg_type: 'load', source_deployment: source, target_deployment: target, ...extra });
  const results = classify(usage('APP-2 prod', 'APP-3 prod'), usage('APP-2 test', 'APP-3 test'), usage('APP-2 qa', 'APP-3 qa'), usage('APP-2 prod', 'APP-3 qa'));
  assert.deepEqual(outcomes(results), ['unchanged', 'create', 'ambiguous INTERFACE_FILE_AMBIGUOUS instance', 'error INTERFACE_FILE_ATTACHMENT_REQUIRED instance']);
  assert.equal(results[0].handle, u2);
  // A shared usage reads its environment on its configuration; the attachment written settles a mixed path.
  assert.equal(one({ row_type: 'usage', interface: 'INT-1', leg_type: 'extract', configuration: g1 }), 'unchanged');
  assert.equal(one(usage('APP-2 prod', 'APP-3 qa', { environment: 'dev' })), 'create');
}

function neverChanged() {
  assert.deepEqual(outcomes(classify(
    edit('p1', { environment: 'qa' }), edit('p1', { interface: 'INT-2' }),
    edit('l2', { definition: s1, trigger_type: '' }), edit('l1', { definition: '-' }), edit('l1', { trigger_type: 'event' }),
    edit('u2', { configuration: g1, env_notes: '', trigger_details: '', status: '' }), edit('u1', { configuration: '-' }),
    edit('u1', { target_deployment: 'APP-2 prod/East:Brest' }), edit('u1', { env_notes: 'mine' }),
    edit('i1', { route_type: 'direct' }), edit('i1', { target_application: 'APP-2' }), edit('i1', { middleware_applications: 'APP-2|APP-3' }),
    edit('g1', { definition: '#other' }), edit('s1', { business_application: 'APP-3' }),
    { row_type: 'link', instance: p1, leg_type: 'extract', connection: 'CONN-1' },
  )), [
    'error INTERFACE_FILE_ATTACHMENT_CHANGED environment', 'error INTERFACE_FILE_REF_MISMATCH interface',
    'error INTERFACE_FILE_OWNER_CHANGED definition', 'error INTERFACE_FILE_OWNER_CHANGED definition', 'error INTERFACE_FILE_SHARED_VALUE trigger_type',
    'error INTERFACE_FILE_OWNER_CHANGED configuration', 'error INTERFACE_FILE_OWNER_CHANGED configuration',
    'error INTERFACE_FILE_CONFIGURATION_MISMATCH target_deployment', 'error INTERFACE_FILE_SHARED_VALUE env_notes',
    'error INTERFACE_FILE_ROUTE_CHANGED route_type', 'error INTERFACE_FILE_ROUTE_CHANGED target_application',
    'error INTERFACE_FILE_ROUTE_CHANGED middleware_applications', 'error INTERFACE_FILE_NOT_FOUND definition',
    'error INTERFACE_FILE_REF_MISMATCH business_application', 'error INTERFACE_FILE_OWNER_CHANGED configuration',
  ]);
  assert.equal(one(edit('g1', { definition: s1 })), 'unchanged');
}

for (const [name, test] of [['unchanged', unchanged], ['updates', updates], ['creations', creations], ['takeovers', takeovers],
  ['ambiguities', ambiguities], ['errors', errors], ['labels and duplicates', labelsAndDuplicates], ['instance left out', instanceLeftOut],
  ['never changed by the file', neverChanged]] as const) {
  test();
  console.log(`ok - ${name}`);
}
