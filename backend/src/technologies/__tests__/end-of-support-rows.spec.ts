import * as assert from 'node:assert/strict';
import { dateMatch, numberMatch, paged, setMatch, textMatch } from '../../common/list-rows';
import { ACTION_FIELDS, DEADLINE_FIELDS, deadlineRows, GAP_FIELDS, gapRows, rowsQueryOf, unreadFields } from '../reports/end-of-support-rows';
import type { DeadlineRow, GapRow } from '../reports/end-of-support.service';

// The two lists of the End of support report in memory, without a database: each filter, each sort and
// the pages, one definition for the screen, its export, the assistant and the MCP server.

const server = (name: string) => ({ id: name, name, reference: null });
const action = (reference: string, name: string, end: string | null) => ({ type: 'project' as const, id: reference, name, reference, status: 'open', end, source: null, server_count: null });
const base: DeadlineRow = {
  key: '', type: 'technology', item_id: null, item_name: '', item_reference: null, version_id: null, version: null, milestone: null,
  date: '2027-01-01', standard_support_end: null, extended_support_end: null, state: 'upcoming', server_count: 0, servers: [],
  application_count: 0, applications: [], actions: [], hidden_actions: 0, other_actions: [], action_state: 'none', uncovered_servers: null,
};
const DEADLINES: DeadlineRow[] = [
  {
    // In extended support: shown at the standard end that passed, not at the end of the extended one.
    ...base, key: 'db', item_name: 'Élan DB', item_reference: 'TEC-2', version: '9', state: 'extended_support', date: '2028-06-30',
    standard_support_end: '2026-02-01', extended_support_end: '2028-06-30', server_count: 2, servers: [server('alpha'), server('beta')],
    application_count: 3, applications: [{ id: 'a', name: 'Payroll', reference: 'APP-1' }], action_state: 'planned',
    actions: [action('PRJ-1', 'Upgrade', '2027-03-01'), action('PRJ-12', 'Second wave', '2027-09-01')], uncovered_servers: [server('beta')],
    other_actions: [action('REQ-3', 'Renewal', null)],
  },
  {
    ...base, key: 'os', type: 'operating_system', item_name: 'Zeta OS', item_reference: 'TEC-10', version: '10', state: 'out_of_support', date: '2025-05-05',
    standard_support_end: '2025-05-05', server_count: 1, servers: [server('gamma')], uncovered_servers: [server('gamma')],
  },
  { ...base, key: 'app', type: 'application', item_name: 'elan portal', item_reference: 'APP-7', date: '2027-04-04', standard_support_end: '2027-04-04', action_state: 'hidden', hidden_actions: 2 },
  { ...base, key: 'hw', type: 'hardware', item_name: 'Host', item_reference: 'AST-1', milestone: 'support_contract', date: '2027-02-02', action_state: 'late', actions: [action('PRJ-1', 'Upgrade', null)] },
];
const set = (values: Array<string | null>, mode?: 'exclude') => ({ filterType: 'set', values, ...(mode ? { mode } : {}) });
const text = (type: string, filter?: string) => ({ filterType: 'text', type, filter });
const number = (type: string, filter?: number, filterTo?: number) => ({ filterType: 'number', type, filter, filterTo });
const date = (type: string, dateFrom?: string, dateTo?: string) => ({ filterType: 'date', type, dateFrom: dateFrom && `${dateFrom} 00:00:00`, dateTo });

const either = (...conditions: unknown[]) => ({ filterType: 'text', operator: 'OR', conditions });
const both = (...conditions: unknown[]) => ({ filterType: 'text', operator: 'AND', conditions });

const kept = (field: string, model: unknown) => deadlineRows(DEADLINES, { filters: { [field]: model } }).map((row) => row.key);
const FILTERS: Record<string, Array<[unknown, string[]]>> = {
  subject_type: [[set(['hardware', 'application']), ['app', 'hw']], [set(['hardware'], 'exclude'), ['db', 'os', 'app']], [set([]), []]],
  subject: [[text('contains', 'elan'), ['db', 'app']], [text('contains', 'tec-2'), ['db']]],
  subject_name: [
    [text('contains', 'ELAN'), ['db', 'app']], [text('contains', 'TEC-1'), []], [text('contains', 'TEC-10'), ['os']],
    [either(text('contains', 'TEC-2'), text('contains', 'host')), ['db', 'hw']], [both(text('notContains', 'TEC-2'), text('notEqual', 'APP-7')), ['os', 'hw']],
    [text('notContains', 'elan'), ['os', 'hw']],
    [text('notEqual', 'APP-7'), ['db', 'os', 'hw']], [text('startsWith', 'ze'), ['os']], [text('endsWith', 'portal'), ['app']], [text('equals', 'host'), ['hw']],
  ],
  version: [[text('contains', '1'), ['os']], [text('blank'), ['app', 'hw']], [text('notBlank'), ['db', 'os']], [text('notEqual', '9'), ['os', 'app', 'hw']]],
  milestone: [[set(['support_contract']), ['hw']], [set([null]), ['db', 'os', 'app']]],
  date: [
    [date('lessThan', '2026-06-01'), ['db', 'os']], [date('notEqual', '2026-02-01'), ['os', 'app', 'hw']], [date('greaterThan', '2027-12-31'), []],
    [date('inRange', '2027-02-02', '2027-04-04'), ['app', 'hw']],
  ],
  end_of_support_year: [[set(['2026']), ['db']], [set(['2028']), []]],
  state: [[set(['upcoming']), ['app', 'hw']]],
  standard_support_end: [[date('blank'), ['hw']], [date('notEqual', '2025-05-05'), ['db', 'app']]],
  extended_support_end: [[date('notBlank'), ['db']]],
  server_count: [[number('notEqual', 0), ['db', 'os']], [number('greaterThanOrEqual', 2), ['db']], [number('inRange', 1, 2), ['db', 'os']]],
  servers: [[text('contains', 'beta'), ['db']]],
  application_count: [[number('equals', 3), ['db']]],
  applications: [[text('contains', 'pay'), ['db']]],
  // "Uncovered" beside the states: something is planned, and servers are left out of it.
  action_state: [[set(['uncovered']), ['db']], [set(['none', 'uncovered']), ['db', 'os']], // Unticking it leaves the other states ticked, the one of a row beside it included.
    [set(['uncovered'], 'exclude'), ['db', 'os', 'app', 'hw']], [set(['uncovered', 'planned'], 'exclude'), ['os', 'app', 'hw']], [set(['hidden']), ['app']]],
  actions: [[text('contains', 'PRJ-1'), ['db', 'hw']], [text('contains', 'wave'), ['db']], [text('notContains', 'PRJ-12'), ['os', 'app', 'hw']], [text('blank'), ['os', 'app']],
    [either(text('contains', 'PRJ-12'), text('blank')), ['db', 'os', 'app']]],
  action_count: [[number('equals', 2), ['db']]],
  action_end: [[date('equals', '2027-09-01'), ['db']], [date('blank'), ['os', 'app', 'hw']]],
  hidden_action_count: [[number('greaterThan', 0), ['app']]],
  other_actions: [[text('contains', 'REQ-3'), ['db']]],
  uncovered_servers: [[text('contains', 'gamma'), ['os']]],
  uncovered_server_count: [[number('equals', 1), ['db', 'os']], [number('notEqual', 5), ['db', 'os']]],
};
assert.deepEqual(Object.keys(FILTERS).sort(), Object.keys(DEADLINE_FIELDS).sort(), 'every filter is checked');
for (const [field, cases] of Object.entries(FILTERS)) {
  for (const [model, expected] of cases) assert.deepEqual(kept(field, model), expected, `${field} ${JSON.stringify(model)}`);
}
assert.equal(kept('unknown', text('contains', 'x')).length, 4, 'a field the list does not have filters nothing');

const sorted = (sort: string) => deadlineRows(DEADLINES, { sort }).map((row) => row.key).join(' ');
const SORTS: Record<string, [string, string]> = {
  subject_type: ['db os app hw', 'hw app os db'],
  subject: ['app hw db os', 'os db hw app'],
  subject_name: ['db app hw os', 'os hw app db'],
  version: ['db os app hw', 'os db app hw'],
  milestone: ['hw db os app', 'hw db os app'],
  date: ['os db hw app', 'app hw db os'],
  state: ['os db app hw', 'app hw db os'],
  standard_support_end: ['os db app hw', 'app db os hw'],
  extended_support_end: ['db os app hw', 'db os app hw'],
  server_count: ['app hw os db', 'db os app hw'],
  application_count: ['os app hw db', 'db os app hw'],
  action_state: ['os hw db app', 'app db hw os'],
  action_count: ['os app hw db', 'db hw os app'],
  action_end: ['db os app hw', 'db os app hw'],
  hidden_action_count: ['db os hw app', 'app db os hw'],
  uncovered_server_count: ['db os app hw', 'db os app hw'],
};
assert.deepEqual(Object.keys(SORTS).sort(), Object.keys(DEADLINE_FIELDS).filter((name) => DEADLINE_FIELDS[name].sort).sort(), 'every sort is checked');
for (const [field, [ascending, descending]] of Object.entries(SORTS)) {
  assert.equal(sorted(`${field}:ASC`), ascending, `${field} ascending`);
  assert.equal(sorted(`${field}:DESC`), descending, `${field} descending, what is missing still last`);
}
assert.equal(sorted('created_at:DESC'), 'db os app hw', 'an unknown sort keeps the order of the report');
assert.deepEqual(deadlineRows(DEADLINES, { q: 'elan db 9' }).map((row) => row.key), ['db'], 'found as it is named');
assert.deepEqual(deadlineRows(DEADLINES, { q: 'app-7' }).map((row) => row.key), ['app']);

const gap = (over: Partial<GapRow>): GapRow => ({
  key: String(over.subject_name), gap: 'vm_without_host', subject_type: 'asset', subject_id: '', subject_name: '', subject_reference: null,
  related_type: null, related_id: null, related_name: null, related_reference: null, version: null, ...over,
});
const GAPS = [
  gap({ subject_name: 'vm 10', subject_reference: 'AST-10' }),
  gap({ subject_name: 'vm 9', subject_reference: 'AST-9' }),
  gap({ subject_name: 'Tomcat', subject_reference: 'TEC-1', gap: 'link_without_version', subject_type: 'technology', related_type: 'asset', related_name: 'web-1', related_reference: 'AST-1', version: '9' }),
  gap({ subject_name: 'CRM', subject_reference: 'APP-1', gap: 'application_without_server', subject_type: 'application' }),
];
const gaps = (query: Parameters<typeof gapRows>[1]) => gapRows(GAPS, query).map((row) => row.subject_name).join(', ');
const GAP_CASES: Record<string, [unknown, string, string | null]> = {
  gap: [set(['link_without_version']), 'Tomcat', 'CRM, vm 10, vm 9, Tomcat'],
  subject_type: [set(['asset'], 'exclude'), 'Tomcat, CRM', 'CRM, vm 10, vm 9, Tomcat'],
  subject: [text('contains', 'AST-1'), '', 'CRM, vm 9, vm 10, Tomcat'],
  subject_name: [text('contains', 'AST-9'), 'vm 9', 'CRM, Tomcat, vm 9, vm 10'],
  related: [text('contains', 'AST-1'), 'Tomcat', 'Tomcat, vm 10, vm 9, CRM'],
  related_type: [set(['asset']), 'Tomcat', 'Tomcat, vm 10, vm 9, CRM'],
  version: [text('notBlank'), 'Tomcat', 'Tomcat, vm 10, vm 9, CRM'],
};
assert.deepEqual(Object.keys(GAP_CASES).sort(), Object.keys(GAP_FIELDS).sort(), 'every gap field is checked');
for (const [field, [model, found, order]] of Object.entries(GAP_CASES)) {
  assert.equal(gaps({ filters: { [field]: model } }), found, `gaps: ${field} filter`);
  assert.equal(gaps({ sort: `${field}:ASC` }), order, `gaps: ${field} sort`);
}
assert.equal(gaps({ q: 'web-1' }), 'Tomcat');

// The pages: their size, what is past the end, and every row at once.
const rows = Array.from({ length: 1200 }, (_, index) => index);
assert.deepEqual(paged(rows, { page: '3', limit: '500' }), { items: rows.slice(1000), total: 1200, page: 3, limit: 500 });
assert.deepEqual([paged(rows, { limit: 9999 }).limit, paged(rows, {}).limit, paged(rows, { page: 99 }).items.length], [500, 25, 0]);
assert.equal(paged(rows, { limit: 10 }, true).items.length, 1200);

// The meaning the lists compiled in SQL give the same models: a missing value matches no comparison.
assert.deepEqual([numberMatch(null, number('notEqual', 1)), numberMatch(2, number('notEqual', 1)), numberMatch(1, number('notEqual', 1))], [false, true, false]);
assert.deepEqual([dateMatch(null, date('notEqual', '2027-01-01')), dateMatch('2027-01-02', date('notEqual', '2027-01-01')), dateMatch('2027-01-01', date('notEqual', '2027-01-01'))], [false, true, false]);
const aOrB = either(text('equals', 'a'), text('equals', 'b'));
assert.deepEqual([textMatch('B', aOrB), textMatch('c', aOrB), setMatch(null, set([null])), setMatch(['a', 'b'], set(['b'], 'exclude')), setMatch(['b'], set(['b'], 'exclude'))], [true, false, true, true, false]);
// A bound that is missing: a number filter without its number filters nothing; a date without its day, or a range without its end, matches nothing.
assert.deepEqual([numberMatch(null, number('equals')), numberMatch(5, number('inRange', 1)), numberMatch(5, number('inRange', undefined, 9)), numberMatch(5, { ...number('equals'), filter: 'abc' })], [true, false, true, false]);
assert.deepEqual([dateMatch('2027-01-01', date('equals')), dateMatch('2027-01-01', date('inRange', '2026-01-01')), dateMatch('2027-01-01', date('inRange', undefined, '2028-01-01')), dateMatch('2027-01-01', { ...date('equals'), dateFrom: 'soon' })], [false, false, false, false]);
// A type the filters do not have reads as "contains", whatever an object inherits under that name.
for (const type of ['__proto__', 'constructor', 'toString', 'nope']) assert.deepEqual([textMatch('abc', text(type, 'b')), textMatch('abc', text(type, 'z'))], [true, false], type);

// A server named as a reference is found by its name, and the record of that reference as well.
const lookalikes = [{ ...base, key: 'server', item_name: 'APP-01', item_reference: 'AST-4' }, { ...base, key: 'record', item_name: 'Portal', item_reference: 'APP-01' }, { ...base, key: 'other', item_name: 'Portal 2', item_reference: 'APP-012' }];
const named = (model: unknown) => deadlineRows(lookalikes, { filters: { subject_name: model } }).map((row) => row.key).join(' ');
assert.deepEqual([named(text('contains', 'app-01')), named(text('equals', 'APP-01')), named(text('notContains', 'APP-01')), named(text('notEqual', 'APP-01'))], ['server record', 'server record', 'other', 'other']);

// A filter on what the caller does not read is left out: an empty list would read as "none".
const unread = unreadFields({ applications_visible: false, action_types: [] });
assert.deepEqual([...unread].sort(), ['application_count', 'applications', ...ACTION_FIELDS].sort());
assert.deepEqual([...ACTION_FIELDS].sort(), ['action_count', 'action_end', 'action_state', 'actions', 'hidden_action_count', 'other_actions', 'uncovered_server_count', 'uncovered_servers']);
const asked = { filters: JSON.stringify({ action_state: set(['none']), application_count: number('equals', 0), state: set(['upcoming']) }), sort: 'date:ASC' };
assert.deepEqual(Object.keys(rowsQueryOf(asked, { applications_visible: false, action_types: [] }).filters!), ['state']);
assert.deepEqual(Object.keys(rowsQueryOf(asked, { applications_visible: true, action_types: ['task'] }).filters!).length, 3);
// So is a choice about applications, for a caller who reads none, in the two lists (the missing data has no families of actions).
const about = (filters: Record<string, unknown>, applications_visible = false) => rowsQueryOf({ filters: JSON.stringify(filters) }, { applications_visible }).filters;
assert.deepEqual(about({ subject_type: set(['application', 'hardware']), gap: set(['application_without_server', 'sso_application_without_identity']) }), { subject_type: set(['hardware']) });
assert.deepEqual(about({ subject_type: set(['application']) }, true), { subject_type: set(['application']) });
assert.deepEqual([about({ subject_type: set([]) }), about({ subject_type: set(['application'], 'exclude') })], [{ subject_type: set([]) }, { subject_type: set(['application'], 'exclude') }]);
console.log('end-of-support-rows.spec: ok');
