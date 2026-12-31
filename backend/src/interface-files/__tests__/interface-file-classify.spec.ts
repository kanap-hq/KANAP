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
const [i1, i2, i7, l1, l2, l3, l4, l5] = [41, 42, 47, 51, 52, 53, 54, 55].map(id);
const [d10, d11, i8] = [40, 49, 48].map(id);
const [p1, p2, p3, p4, u1, u2, u3, x1, x2] = [81, 82, 83, 84, 91, 92, 93, 101, 102].map(id);
const [j1, j2, j3, s1] = [111, 112, 113, 121].map(id);
const none = { status: null, jobs: [] as string[] };
const job = (jobId: string, name: string, extra: object = {}): InterfaceFileState['jobs'][number] => ({ id: jobId, name, roles: [], runner_instance_id: null, runner_asset_id: null,
  trigger_type: null, trigger_details: null, integration_pattern: null, data_format: null, authentication_mode: null, monitoring_url: null,
  source_addresses: null, target_addresses: null, notes: null, updated_at: new Date(0), ...extra });
const values = { trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json', job_name: null };
const deployment = (dId: string, application_id: string, environment: string, name: string | null = null, company_ids: string[] = []) =>
  ({ id: dId, application_id, environment, name, company_ids });

const state: InterfaceFileState = {
  applications: [{ id: a1, reference: 'APP-1' }, { id: a2, reference: 'APP-2' }, { id: a3, reference: 'APP-3' }],
  companies: [{ id: c1, item_number: 1, name: 'Armor' }, { id: c2, item_number: 2, name: ' armor ' }, { id: c3, item_number: 3, name: 'Brest' }],
  connections: [{ id: k1, reference: 'CONN-1' }, { id: k2, reference: 'CONN-2' }],
  deployments: [deployment(d1, a1, 'prod'), deployment(d2, a2, 'prod'), deployment(d3, a3, 'prod'), deployment(d4, a1, 'qa'),
    deployment(d5, a2, 'qa'), deployment(d6, a3, 'qa'), deployment(d7, a2, 'prod', 'East', [c3]), deployment(d8, a2, 'test'), deployment(d9, a3, 'test'),
    // Two deployments whose names differ by their case only.
    deployment(d10, a3, 'qa', 'West'), deployment(d11, a3, 'qa', 'west')],
  interfaces: [
    { id: i1, reference: 'INT-1', business_code: 'IF-1', name: 'Orders', business_purpose: 'Orders', interface_type: null, data_category: 'operational', source_application_id: a1,
      target_application_id: a3, route: 'via_middleware', lifecycle: 'active', middleware: [a2] },
    // A business code that reads as the reference of another interface.
    { id: i2, reference: 'INT-2', business_code: 'INT-007', name: 'Twin', business_purpose: 'Twin', interface_type: null, data_category: 'operational', source_application_id: a1,
      target_application_id: a3, route: 'via_middleware', lifecycle: 'active', middleware: [a2] },
    { id: i7, reference: 'INT-7', business_code: null, name: 'Spare', business_purpose: 'Spare', interface_type: null, data_category: 'operational', source_application_id: a1,
      target_application_id: a3, route: 'direct', lifecycle: 'active', middleware: [] },
    // A business code that is the exact reference of another interface: `INT-1` still names INT-1.
    { id: i8, reference: 'INT-8', business_code: 'INT-1', name: 'Eight', business_purpose: 'Eight', interface_type: null, data_category: 'operational', source_application_id: a1,
      target_application_id: a3, route: 'direct', lifecycle: 'active', middleware: [] },
  ],
  legs: [
    { id: l1, interface_id: i1, leg_type: 'extract', ...values },
    { id: l2, interface_id: i1, leg_type: 'load', ...values },
    { id: l3, interface_id: i2, leg_type: 'extract', ...values },
    { id: l4, interface_id: i2, leg_type: 'extract', ...values },
    { id: l5, interface_id: i2, leg_type: 'load', ...values },
  ],
  instances: [
    { id: p1, interface_id: i1, environment: 'prod', name: null, lifecycle: 'active', company_ids: [] },
    { id: p2, interface_id: i1, environment: 'qa', name: 'QA', lifecycle: 'active', company_ids: [] },
    { id: p3, interface_id: i1, environment: 'qa', name: 'QA', lifecycle: 'active', company_ids: [] },
    { id: p4, interface_id: i2, environment: 'prod', name: null, lifecycle: 'active', company_ids: [] },
  ],
  usages: [
    { id: u1, interface_instance_id: p1, interface_leg_id: l1, source_instance_id: d1, target_instance_id: d2, ...none, status: 'active' },
    { id: u2, interface_instance_id: p1, interface_leg_id: l2, source_instance_id: d2, target_instance_id: d3,
      status: 'active', jobs: [j2, j1] },
    { id: u3, interface_instance_id: p4, interface_leg_id: l5, source_instance_id: d2, target_instance_id: d3, ...none, status: 'active' },
  ],
  jobs: [
    job(j1, 'Nightly', { runner_instance_id: d2, roles: ['extract', 'load'], trigger_details: '-', notes: 'night', source_addresses: 'sftp://a\nsftp://b' }),
    job(j2, 'Push', { runner_asset_id: s1, data_format: 'json' }),
    // No place: another row with this name is another job.
    job(j3, 'Loose'),
  ],
  jobUses: [{ job_id: j1, interface_id: i1, reference: 'INT-1' }, { job_id: j1, interface_id: i2, reference: 'INT-2' }, { job_id: j2, interface_id: i1, reference: 'INT-1' }],
  servers: [{ id: s1, reference: 'AST-9' }],
  links: [
    { id: x1, connection_id: k1, interface_binding_id: u2, notes: 'Primary' },
    { id: x2, connection_id: k2, interface_binding_id: u1, notes: null },
  ],
  linksReadable: true,
};

type Cells = Partial<Record<InterfaceFileColumn, string>> & { row_type: string };
/** The rows as the export writes the stored records. */
const stored: Record<string, Cells> = {
  i1: { row_type: 'interface', ref: 'INT-1', business_code: 'IF-1', name: 'Orders', business_purpose: 'Orders', data_category: 'operational', source_application: 'APP-1',
    target_application: 'APP-3', route_type: 'via_middleware', middleware_applications: 'APP-2', lifecycle: 'active' },
  l1: { row_type: 'leg', interface: 'INT-1', leg_type: 'extract', trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' },
  l2: { row_type: 'leg', interface: 'INT-1', leg_type: 'load', trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' },
  p1: { row_type: 'instance', ref: p1, interface: 'INT-1', environment: 'prod', lifecycle: 'active' },
  u1: { row_type: 'usage', interface: 'INT-1', instance: p1, environment: 'prod', leg_type: 'extract', status: 'active',
    source_deployment: 'APP-1 prod', target_deployment: 'APP-2 prod', source_environment: 'prod', target_environment: 'prod' },
  u2: { row_type: 'usage', interface: 'INT-1', instance: p1, environment: 'prod', leg_type: 'load', source_deployment: 'APP-2 prod',
    target_deployment: 'APP-3 prod', source_environment: 'prod', target_environment: 'prod', status: 'active', jobs: `${j2}|${j1}` },
  j1: { row_type: 'job', ref: j1, name: 'Nightly', runs_on: 'APP-2 prod', roles: 'extract|load', trigger_details: "'-", notes: 'night', source_addresses: 'sftp://a\nsftp://b' },
  j2: { row_type: 'job', ref: j2, name: 'Push', runs_on: 'AST-9', data_format: 'json' },
  x1: { row_type: 'link', interface: 'INT-1', instance: p1, leg_type: 'load', connection: 'CONN-1', notes: 'Primary' },
  x2: { row_type: 'link', interface: 'INT-1', instance: p1, leg_type: 'extract', connection: 'CONN-2' },
};

function classify(...cells: Cells[]): InterfaceFileRowResult[] {
  return classifyIn(state, cells);
}
function classifyIn(world: InterfaceFileState, cells: Cells[]): InterfaceFileRowResult[] {
  const rows: CsvDataRow[] = cells.map((row, i) => ({ line: i + 2, cells: row as Record<string, string>, amounts: {}, dates: {}, errors: [] }));
  return classifyInterfaceFile(rows, world);
}
/** Each row's outcome, with its error code when refused. */
const outcomes = (results: InterfaceFileRowResult[]) => results.map((r) => (r.error ? `${r.outcome} ${r.error.code}${r.error.column ? ` ${r.error.column}` : ''}` : r.outcome));
const one = (cells: Cells) => outcomes(classify(cells))[0];
const edit = (name: string, change: Partial<Cells>): Cells => ({ ...stored[name], ...change });

function unchanged() {
  const results = classify(...Object.values(stored));
  assert.deepEqual(outcomes(results), Object.values(stored).map(() => 'unchanged'));
  assert.deepEqual(results.map((r) => r.handle), [i1, l1, l2, p1, u1, u2, j1, j2, x1, x2]);
  assert.deepEqual([results[0].ref, results.some((r) => r.matched)], ['INT-1', false]);
}

function updates() {
  const results = classify(edit('i1', { name: 'Orders v2', business_code: '-', data_category: 'reference' }), edit('l2', { job_name: 'nightly', data_format: 'xml' }),
    edit('u1', { status: 'retired', target_deployment: 'APP-2 prod/East:Brest' }), edit('p1', { name: 'Main', companies: 'COMP-3|COMP-1' }),
    edit('u2', { jobs: `${j1} | ${j2}` }), edit('j1', { notes: '-', trigger_details: '', runs_on: 'ast-9', roles: 'Load|transform', source_addresses: ' sftp://a \n\nsftp://a\nsftp://c' }));
  assert.deepEqual(outcomes(results), results.map(() => 'update'));
  assert.deepEqual(results.map((r) => r.fields), [['business_code', 'name', 'data_category'], ['data_format', 'job_name'], ['target_deployment', 'status'],
    ['name', 'companies'], ['jobs'], ['runs_on', 'roles', 'source_addresses', 'notes']]);
  assert.deepEqual([results[4].values, results[5].values], [{ jobs: `${j1}|${j2}` },
    { runs_on: `server:${s1}`, roles: ['transform', 'load'], source_addresses: 'sftp://a\nsftp://c', notes: null }]);
  // What the load writes: the changed values, ids resolved, `-` as null.
  assert.deepEqual([results[0].values, results[3].values], [{ business_code: null, name: 'Orders v2', data_category: 'reference' }, { name: 'Main', companies: [c3, c1] }]);
  // No write changes the note of a stored link.
  assert.equal(one(edit('x1', { notes: '-' })), 'error INTERFACE_FILE_LINK_NOTES_FIXED notes');
  assert.equal(one(edit('x1', { notes: 'Primary' })), 'unchanged');
  // The type and the category are optional: `-` clears them.
  const cleared = classify(edit('i1', { interface_type: 'supplier', data_category: '-' }))[0];
  assert.deepEqual([cleared.fields, cleared.values], [['interface_type', 'data_category'], { interface_type: 'supplier', data_category: null }]);
  assert.equal(one(edit('i1', { interface_type: '-' })), 'unchanged');
  assert.equal(one(edit('i1', { business_purpose: '-' })), 'error CSV_VALUE_CANNOT_BE_CLEARED business_purpose');
  // Blank keeps, a guarded dash is the value "-", `-` on a value already empty changes nothing.
  assert.equal(one(edit('j1', { trigger_details: '', notes: '', target_addresses: '-' })), 'unchanged');
  assert.deepEqual(classify(edit('j1', { trigger_details: '-' }))[0].fields, ['trigger_details']);
  assert.deepEqual(classify(edit('u2', { jobs: '-' }))[0].values, { jobs: null });
  assert.equal(one(edit('u2', { jobs: '' })), 'unchanged');
}

function newJobs() {
  const row = (ref: string, extra = {}) => ({ row_type: 'job', ref, name: 'Import', ...extra });
  assert.deepEqual(classify(row('#a'), row('#b')).map((r) => r.outcome), ['create', 'create'], 'a name without a place says nothing');
  assert.deepEqual(classify(row('#a', { runs_on: 'APP-2 prod' }), row('#b', { runs_on: 'APP-2 prod' })).map((r) => r.error?.code),
    ['INTERFACE_FILE_DUPLICATE_ROW', 'INTERFACE_FILE_DUPLICATE_ROW']);
}

function creations() {
  const results = classify(
    { row_type: 'interface', ref: '#new', name: 'Returns', business_purpose: 'Returns', source_application: 'APP-3', target_application: 'APP-1',
      route_type: 'via_middleware', middleware_applications: 'APP-2', business_code: 'IF-NEW', data_category: 'operational' },
    { row_type: 'leg', interface: '#new', leg_type: 'extract', trigger_type: 'event', integration_pattern: 'api', data_format: 'json' },
    { row_type: 'leg', interface: 'IF-NEW', leg_type: 'load', trigger_type: 'event', integration_pattern: 'api', data_format: 'json' },
    { row_type: 'instance', ref: '#prod', interface: '#new', environment: 'prod', companies: 'COMP-1' },
    { row_type: 'usage', instance: '#prod', leg_type: 'extract', source_deployment: 'APP-3 prod', target_deployment: 'APP-2 prod' },
    { row_type: 'usage', instance: '#prod', leg_type: 'load', source_deployment: 'APP-2 prod', target_deployment: 'APP-1 prod' },
    { row_type: 'link', instance: '#prod', leg_type: 'extract', connection: 'CONN-1' },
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
  assert.equal(one({ row_type: 'interface', name: 'Bare', business_purpose: 'x', source_application: 'APP-1', target_application: 'APP-3', route_type: 'direct' }),
    'create', 'neither a type nor a category is needed');
  assert.equal(one({ row_type: 'leg', interface: 'INT-1', leg_type: 'transform' }), 'create', 'a leg may leave its trigger, pattern and format not set');
  assert.equal(one({ row_type: 'usage', instance: p2, leg_type: 'load' }), 'error INTERFACE_FILE_VALUE_REQUIRED source_deployment');
  assert.equal(one({ row_type: 'instance', interface: 'INT-1', environment: 'mars' }), 'error INTERFACE_FILE_VALUE_INVALID environment');
}

function takeovers() {
  // Found without their ids, by their natural keys: listed as taken over.
  const results = classify(
    { ...stored.i1, ref: '' },
    { row_type: 'instance', ref: '#main', interface: 'IF-1', environment: 'prod' },
    { row_type: 'usage', instance: '#main', leg_type: 'load', status: 'active' },
  );
  assert.deepEqual(outcomes(results), ['unchanged', 'unchanged', 'unchanged']);
  assert.deepEqual(results.map((r) => r.matched), [true, true, false]);
  // Without a business code: by name, in any case, and both applications. Two rows that take over one record are both refused.
  assert.deepEqual(classify({ row_type: 'interface', name: ' ORDERS ', source_application: 'APP-1', target_application: 'APP-3' })
    .map((r) => [r.outcome, r.matched, r.ref, r.fields]), [['update', true, 'INT-1', ['name']]]);
  assert.deepEqual(outcomes(classify(stored.i1, { row_type: 'interface', name: 'Orders', source_application: 'APP-1', target_application: 'APP-3' })),
    ['error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW']);
}

function jobs() {
  // A name and a place already taken are that job, whatever the case; a name without a place is always a new one.
  const results = classify({ row_type: 'job', ref: '#n', name: 'NIGHTLY', runs_on: 'APP-2 prod' }, { row_type: 'job', ref: '#l', name: 'Loose' },
    { row_type: 'job', ref: '#o', name: 'Nightly', runs_on: 'APP-3 prod' }, edit('u1', { jobs: `#o|#n|${j3}` }));
  assert.deepEqual(outcomes(results), ['update', 'create', 'create', 'update']);
  assert.deepEqual([results[0].handle, results[0].matched, results[0].fields], [j1, true, ['name']]);
  assert.deepEqual(results[3].values, { jobs: `${results[2].handle}|${j1}|${j3}` });
  assert.deepEqual(outcomes(classify(edit('u1', { jobs: `${j1}|${j1}` }), { row_type: 'job', name: 'X', roles: 'read' }, { row_type: 'job', name: 'X', runs_on: 'AST-404' },
    { row_type: 'job', runs_on: 'AST-9' }, edit('u2', { jobs: '#nobody' }), edit('u2', { jobs: id(998) }), edit('j1', { name: '-' }), edit('u2', { notes: 'x' }))), [
    'error INTERFACE_FILE_VALUE_INVALID jobs', 'error INTERFACE_FILE_VALUE_INVALID roles', 'error INTERFACE_FILE_NOT_FOUND runs_on', 'error INTERFACE_FILE_VALUE_REQUIRED name',
    'error INTERFACE_FILE_NOT_FOUND jobs', 'error INTERFACE_FILE_NOT_FOUND jobs', 'error CSV_VALUE_CANNOT_BE_CLEARED name', 'error INTERFACE_FILE_COLUMN_NOT_ALLOWED notes']);
  // Without Infrastructure, a server is refused alike, known or not.
  const hidden = classifyIn({ ...state, servers: [], linksReadable: false }, [stored.j2, { row_type: 'job', name: 'X', runs_on: 'AST-404' }]);
  assert.deepEqual(outcomes(hidden), Array(2).fill('error INTERFACE_FILE_LINK_RIGHT_REQUIRED runs_on'));
}

function ambiguities() {
  const twins = classify({ row_type: 'instance', ref: '#a', interface: 'INT-1', environment: 'qa', name: 'QA' },
    { row_type: 'instance', ref: '#b', interface: 'INT-1', environment: 'qa', name: 'qa' },
    { row_type: 'usage', instance: '#a', leg_type: 'load', source_deployment: 'APP-2 qa', target_deployment: 'APP-3 qa' });
  assert.deepEqual(outcomes(twins), ['ambiguous INTERFACE_FILE_AMBIGUOUS ref', 'ambiguous INTERFACE_FILE_AMBIGUOUS ref', 'error INTERFACE_FILE_REF_REFUSED instance']);
  assert.equal(twins[0].error!.params!.candidates, `${p2}, ${p3}`);
  assert.equal(one(edit('p1', { companies: 'ARMOR' })), 'ambiguous INTERFACE_FILE_AMBIGUOUS companies');
  assert.equal(one(edit('p1', { companies: 'Armor' })), 'update', 'the company written exactly so');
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
    // The rows of a file exported before 26.12.4.
    { row_type: 'definition' },
    { row_type: 'configuration' },
    { row_type: '' },
    edit('i1', { name: '-' }),
    edit('u1', { source_deployment: 'APP-1 mars' }),
    edit('u1', { source_deployment: 'APP-9 prod' }),
    edit('i1', { source_application: 'Orders app' }),
    { row_type: 'link', instance: p1, leg_type: 'load', connection: 'CONN-9' },
    edit('u2', { source_environment: 'qa' }),
  )), [
    'error INTERFACE_FILE_NOT_FOUND ref', 'error INTERFACE_FILE_NOT_FOUND interface', 'error INTERFACE_FILE_COLUMN_NOT_ALLOWED connection',
    'error INTERFACE_FILE_ROW_TYPE_INVALID row_type', 'error INTERFACE_FILE_ROW_TYPE_INVALID row_type', 'error INTERFACE_FILE_ROW_TYPE_INVALID row_type',
    'error INTERFACE_FILE_VALUE_REQUIRED row_type', 'error CSV_VALUE_CANNOT_BE_CLEARED name',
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
    { row_type: 'interface', ref: '#x', name: 'Bare', business_purpose: 'x', source_application: 'APP-1', target_application: 'APP-3', route_type: 'direct' },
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
  // The attachment written settles a mixed path.
  assert.equal(one(usage('APP-2 prod', 'APP-3 qa', { environment: 'dev' })), 'create');
}

function neverChanged() {
  assert.deepEqual(outcomes(classify(
    edit('p1', { environment: 'qa' }), edit('p1', { interface: 'INT-2' }),
    edit('i1', { route_type: 'direct' }), edit('i1', { target_application: 'APP-2' }), edit('i1', { middleware_applications: 'APP-2|APP-3' }),
  )), [
    'error INTERFACE_FILE_ATTACHMENT_CHANGED environment', 'error INTERFACE_FILE_REF_MISMATCH interface',
    'error INTERFACE_FILE_ROUTE_CHANGED route_type', 'error INTERFACE_FILE_ROUTE_CHANGED target_application',
    'error INTERFACE_FILE_ROUTE_CHANGED middleware_applications',
  ]);
}

/** The corrections of the review, with the rows of its probes. */
function interfaceCodes() {
  // A business code that reads as a reference: both are looked for.
  const named = classify({ row_type: 'instance', interface: 'INT-007', environment: 'prod' }, { row_type: 'leg', interface: 'INT-007', leg_type: 'direct',
    trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json' }, { row_type: 'instance', interface: 'int7', environment: 'prod' });
  assert.deepEqual(outcomes(named), ['ambiguous INTERFACE_FILE_AMBIGUOUS interface', 'ambiguous INTERFACE_FILE_AMBIGUOUS interface', 'create']);
  assert.equal(named[0].error!.params!.candidates, 'INT-2, INT-7');
  assert.equal(one({ row_type: 'instance', ref: p4, interface: 'INT-007', environment: 'prod' }), 'ambiguous INTERFACE_FILE_AMBIGUOUS interface');
  // A new code on the name and applications of an interface without code: the row must name it; another code is a creation.
  const coded = { business_purpose: 'x', data_category: 'operational', source_application: 'APP-1', target_application: 'APP-3', route_type: 'direct' };
  assert.equal(one({ row_type: 'interface', business_code: 'NEW-1', name: 'spare', ...coded }), 'ambiguous INTERFACE_FILE_AMBIGUOUS business_code');
  assert.equal(one({ row_type: 'interface', business_code: 'NEW-2', name: 'Orders', ...coded }), 'create');
  assert.equal(one({ row_type: 'interface', ref: 'INT-7', business_code: 'NEW-1', name: 'Spare' }), 'update');
  // Two labelled rows of one business code.
  assert.deepEqual(outcomes(classify({ row_type: 'interface', ref: '#a', business_code: 'NEW-3', name: 'One', ...coded },
    { row_type: 'interface', ref: '#b', business_code: 'NEW-3', name: 'Two', ...coded })), ['error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW']);
  // A code a row gives: one row only, and never the code another stored interface holds, even one the file takes from it (two files).
  const moved = { row_type: 'interface', ref: 'INT-7', business_code: 'MOVED' };
  assert.deepEqual(outcomes(classify(moved, { row_type: 'interface', business_code: 'MOVED', name: 'Fresh', ...coded })),
    ['error INTERFACE_FILE_DUPLICATE_ROW', 'error INTERFACE_FILE_DUPLICATE_ROW']);
  assert.equal(one({ ...moved, business_code: 'IF-1' }), 'error INTERFACE_FILE_CODE_TAKEN business_code');
  assert.deepEqual(outcomes(classify({ ...moved, business_code: 'IF-1' }, edit('i1', { business_code: 'IF-1B' }))), ['error INTERFACE_FILE_CODE_TAKEN business_code', 'update']);
  // A swap of two codes: both refused.
  assert.deepEqual(outcomes(classify(edit('i1', { business_code: 'INT-007' }), { row_type: 'interface', ref: 'INT-2', business_code: 'IF-1' })),
    ['error INTERFACE_FILE_CODE_TAKEN business_code', 'error INTERFACE_FILE_CODE_TAKEN business_code']);
  // An interface the file creates is named in candidates by its label, else its line.
  for (const [ref, name] of [['#mine', '#mine'], ['', '2']]) {
    const results = classify({ row_type: 'interface', ref, business_code: 'INT-008', name: 'Late', ...coded }, { row_type: 'instance', interface: 'INT-008', environment: 'prod' });
    assert.equal(results[1].error!.params!.candidates, `${name}, INT-8`);
  }
  // A blank middleware cell keeps the stored middleware (the export writes it blank when one has no reference).
  assert.equal(one(edit('i1', { middleware_applications: '' })), 'unchanged');
}

function usagesWithoutInstance() {
  const usage = (extra: Partial<Cells>): Cells => ({ row_type: 'usage', interface: 'INT-1', leg_type: 'load', source_deployment: 'APP-2 prod', target_deployment: 'APP-3 prod', ...extra });
  assert.deepEqual(outcomes(classify(usage({ environment: 'Prod' }), usage({ environment: 'production' }))),
    ['error INTERFACE_FILE_VALUE_INVALID environment', 'error INTERFACE_FILE_VALUE_INVALID environment']);
  // The instance taken is listed; the instance created is announced once, on the first of its usages.
  const results = classify(usage({}), usage({ source_deployment: 'APP-2 test', target_deployment: 'APP-3 test' }),
    { row_type: 'usage', interface: 'INT-1', leg_type: 'extract', environment: 'test', source_deployment: 'APP-1 prod', target_deployment: 'APP-2 test' });
  assert.deepEqual(outcomes(results), ['unchanged', 'create', 'create']);
  assert.deepEqual([results[0].takes, results[1].takes], [p1, undefined]);
  assert.deepEqual(results.map((r) => r.warning && [r.warning.code, r.warning.params]),
    [undefined, ['INTERFACE_FILE_INSTANCE_CREATED', { interface: 'INT-1', environment: 'test' }], undefined]);
}

function answer() {
  // A leg, a usage and a link are named by what their row writes; a deployment's candidates by their designation.
  assert.deepEqual(classify(stored.l2, stored.u2, stored.x1, stored.x2).map((r) => r.ref),
    ['INT-1 load', `INT-1 ${p1} load`, `INT-1 ${p1} load CONN-1`, `INT-1 ${p1} extract CONN-2`]);
  const twins = classify(edit('u2', { target_deployment: 'APP-3 qa/WEST' }))[0];
  assert.deepEqual([twins.outcome, twins.error!.params!.candidates], ['ambiguous', 'APP-3 qa/West, APP-3 qa/west']);
}

function linksWithheld() {
  // Without Infrastructure: every link row refused alike, an existing connection or not, a right note or not.
  const results = classifyIn({ ...state, connections: [], links: [], linksReadable: false }, [stored.x1, { ...stored.x1, connection: 'CONN-9' },
    { ...stored.x1, notes: 'guess' }, stored.x2]);
  assert.deepEqual(new Set(results.map((r) => JSON.stringify({ ...r.error, row: 0 }))).size, 1);
  assert.equal(results[0].error!.code, 'INTERFACE_FILE_LINK_RIGHT_REQUIRED');
}

function manyDuplicates() {
  const started = Date.now();
  const results = classify(...Array.from({ length: 20_000 }, () => stored.p1));
  const size = JSON.stringify(results).length;
  assert.deepEqual([results[0].error!.params, results[19_999].error!.params], [{ lines: '3, 4, 5, 6, 7', total: '19999' }, { lines: '2, 3, 4, 5, 6', total: '19999' }]);
  assert.ok(size < 20_000 * 300, `${size} characters`);
  assert.ok(Date.now() - started < 10_000, `${Date.now() - started} ms`);
}

for (const [name, test] of [['interface codes', interfaceCodes], ['usages without instance', usagesWithoutInstance], ['answer', answer],
  ['links withheld', linksWithheld], ['many duplicates', manyDuplicates], ['unchanged', unchanged], ['updates', updates], ['creations', creations], ['new jobs', newJobs], ['takeovers', takeovers],
  ['jobs', jobs], ['ambiguities', ambiguities], ['errors', errors], ['labels and duplicates', labelsAndDuplicates], ['instance left out', instanceLeftOut],
  ['never changed by the file', neverChanged]] as const) {
  test();
  console.log(`ok - ${name}`);
}
