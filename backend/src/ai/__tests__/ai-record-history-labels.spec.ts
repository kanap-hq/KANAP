import * as assert from 'node:assert/strict';
import { RECORD_HISTORY } from '../../audit/record-history.inventory';
import { assertCodeListIsTheScreens } from './code-list-locale';
import { AiCodeNamer } from '../ai-code-names';
import { AI_RECORD_HISTORY_NOTE, RECORD_HISTORY_LISTS, aiHistoryEntry, withStateLabels, withSubjectName } from '../ai-record-history.service';

/**
 * The values of a fixed list in a record's history, as Kad and the MCP server read them: each with
 * the word the History tab shows, in the person's language. The tab names a value from a locale
 * object of the screens (`frontend/src/lib/audit/auditLogValues.ts`); the server names it from its
 * copy of that list, checked here against the same object in the four languages.
 */

const record = { kind: 'record' } as const;

function testPriorityInThePersonsWords() {
  const change = withStateLabels({ field: 'priority_level', before: 'normal', after: 'high' }, 'tasks', record, 'fr');
  assert.deepEqual(change, { field: 'priority_level', before: 'normal', after: 'high', before_label: 'Moyenne', after_label: 'Haute' });
  const english = withStateLabels({ field: 'priority_level', before: 'normal', after: 'blocker' }, 'tasks', record, 'en') as any;
  assert.deepEqual([english.before_label, english.after_label], ['Medium', 'Blocker']);
  console.log('  a task priority as the History tab says it: OK');
}

function testOtherListsInThePersonsWords() {
  const label = (table: string, field: string, value: string) => (withStateLabels({ field, before: null, after: value }, table, record, 'fr') as any).after_label;
  assert.equal(label('incidents', 'severity', 'major'), 'Majeure');
  assert.equal(label('spend_items', 'run_build', 'build'), 'Build');
  assert.equal(label('spend_items', 'nature', 'capex'), 'CAPEX');
  assert.equal(label('cost_centers', 'kind', 'cost_center'), 'Centre de coûts');
  assert.equal(label('portfolio_projects', 'origin', 'fast_track'), 'Fast-track');
  assert.equal(label('business_processes', 'process_type', 'core'), 'Réalisation');
  assert.equal(label('contracts', 'billing_frequency', 'quarterly'), 'Trimestrielle');
  // A value the list does not know stays as stored, with no label; a field of another table has none.
  assert.equal(label('tasks', 'priority_level', 'urgent'), undefined);
  assert.equal(label('spend_items', 'priority_level', 'normal'), undefined);
  // A child row's field is not its record's.
  const child = withStateLabels({ field: 'nature', before: 'opex', after: 'capex' }, 'spend_items', { kind: 'version' } as any, 'fr') as any;
  assert.equal(child.after_label, undefined);
  console.log('  severity, run or build, nature, cost center kind, origin, process type, billing: OK');
}

/** The lists of lot K2d: the workspace's catalog, the contract and line statuses, a version's method, an owner's type. */
function testCatalogAndChildListsInThePersonsWords() {
  const namer = new AiCodeNamer('de', {
    lifecycleStates: [{ code: 'deprecated', label: 'Deprecated' }],
    businessCriticalityLevels: [{ code: 'tier_1', label: 'Tier 1', translations: { de: { label: 'Stufe 1' } } }],
  } as any);
  const label = (table: string, field: string, after: string, subject: any = record) => (withStateLabels({ field, before: null, after }, table, subject, namer) as any).after_label;
  assert.equal(label('applications', 'lifecycle', 'deprecated'), 'Veraltet');
  assert.equal(label('applications', 'criticality', 'tier_1'), 'Stufe 1');
  assert.equal(label('applications', 'hosting_model', 'on_premise'), 'On-Premise');
  assert.equal(label('contracts', 'status', 'disabled'), 'Deaktiviert');
  assert.equal(label('interfaces', 'lifecycle', 'deprecated'), 'Veraltet');
  // A child row of the record: a version's allocation method, a line contact's type, an owner's type.
  const version = { kind: 'version' } as any;
  assert.equal(label('spend_items', 'allocation_method', 'manual_pct', version), 'Manuelle Prozentsätze');
  assert.equal(label('spend_items', 'role', 'technical', { kind: 'contact' }), 'Technik');
  assert.equal(label('applications', 'owner_type', 'business', { kind: 'owner' }), 'Fachbereich');
  // The record's own fields are not a child's.
  assert.equal(label('applications', 'lifecycle', 'deprecated', version), undefined);
  console.log('  catalog values, statuses, a version\'s method, a contact\'s and an owner\'s type: OK');
}

/** The lists of the second pass of lot K2d, where the History tab shows their field. */
function testSecondPassListsInThePersonsWords() {
  const namer = new AiCodeNamer('es', {
    serverProviders: [{ code: 'k2d_cloud', label: 'Nube K2d' }],
    hostingTypes: [{ code: 'k2d_hosting', label: 'Alojamiento K2d' }],
    domains: [{ code: 'corp-lan', label: 'Red de la sede' }],
  } as any);
  const label = (table: string, field: string, after: string, subject: any = record) => (withStateLabels({ field, before: null, after }, table, subject, namer) as any).after_label;
  assert.equal(label('companies', 'country_iso', 'DE'), 'Alemania');
  assert.equal(label('contacts', 'country', 'fr'), 'Francia');
  assert.equal(label('locations', 'country_iso', 'XX'), undefined);
  assert.equal(label('locations', 'provider', 'k2d_cloud'), 'Nube K2d');
  assert.equal(label('assets', 'provider', 'k2d_hosting'), 'Alojamiento K2d');
  assert.equal(label('assets', 'domain', 'corp-lan'), 'Red de la sede');
  assert.equal(label('applications', 'users_mode', 'it_users'), 'Derivado');
  assert.equal(label('applications', 'country_iso', 'NL', { kind: 'set' }), 'Países Bajos');
  assert.equal(label('interfaces', 'integration_route_type', 'via_middleware'), 'Vía middleware');
  assert.equal(label('connections', 'topology', 'multi_server'), 'Multi-servidor');
  assert.equal(label('connections', 'risk_mode', 'derived'), 'Derivado');
  assert.equal(label('documents', 'status', 'in_review'), 'En revisión');
  assert.equal(label('analytics_axes', 'applies_to', 'capex'), 'Solo CAPEX');
  console.log('  countries, providers, users mode, route, topology, risk, document status, applies to: OK');
}

/**
 * Lot K2d, browser pass of 24/11: a deployment reads as its environment, as the History tab names
 * it (« Prod », « QA »), in its title, in the line that adds or removes it, and in the record's field.
 */
function testDeploymentsByTheirEnvironment() {
  const namer = new AiCodeNamer('fr');
  assert.deepEqual(withSubjectName({ kind: 'instance', label: 'qa' } as any, namer), { kind: 'instance', label: 'qa', label_name: 'QA' });
  assert.deepEqual(withSubjectName({ kind: 'assignment', label: 'pre_prod' } as any, namer), { kind: 'assignment', label: 'pre_prod', label_name: 'Pré-prod' });
  assert.deepEqual(withSubjectName({ kind: 'assignment', label: 'nightly' } as any, namer), { kind: 'assignment', label: 'nightly' });
  assert.deepEqual(withSubjectName({ kind: 'binding', label: 'prod' } as any, namer), { kind: 'binding', label: 'prod' });
  const added = withStateLabels({ field: 'instance', event: 'added', after: 'prod' }, 'applications', { kind: 'instance' } as any, namer) as any;
  assert.equal(added.after_label, 'Prod');
  assert.equal((withStateLabels({ field: 'environment', after: 'qa' }, 'applications', record, namer) as any).after_label, 'QA');
  // A server's role on a deployment: the workspace's catalog, shipped word in the reader's language.
  const roles = new AiCodeNamer('fr', { serverRoles: [{ code: 'app', label: 'Application server' }] } as any);
  const role = withStateLabels({ field: 'server_role', before: null, after: 'app' }, 'applications', { kind: 'assignment' } as any, roles) as any;
  assert.equal(role.after_label, "Serveur d'applications");
  console.log('  a deployment by its environment, in its title, its line and the record\'s field; a server\'s role: OK');
}

/** A person's status and data access, a role's rights: the words of the user dialog and the roles screen. */
function testPeopleAndRolesInThePersonsWords() {
  const status = withStateLabels({ field: 'status', before: 'invited', after: 'disabled' }, 'users', record, 'de') as any;
  assert.deepEqual([status.before_label, status.after_label], ['Eingeladen', 'Deaktiviert']);
  const set = { kind: 'set' } as any;
  const mode = withStateLabels({ field: 'data_access_mode', before: 'all', after: 'limited' }, 'users', set, 'fr') as any;
  assert.deepEqual([mode.before_label, mode.after_label], ['Toutes les données', 'Limité à']);
  const node = withStateLabels({ field: 'data_access_node', node: { type: 'company', name: 'Alpha Co' }, before: 'edit', after: 'read' }, 'users', set, 'fr') as any;
  assert.deepEqual([node.before_label, node.after_label], ['Saisie', 'Lecture']);
  const right = withStateLabels({ field: 'permission', resource: 'budget', event: 'added', after: 'member' }, 'roles', record, 'es') as any;
  assert.equal(right.after_label, 'Miembro');
  console.log('  a person\'s status and data access, a role\'s rights: OK');
}

/**
 * Every code of a person's and a role's entries in the person's words, added, removed or changed:
 * the right of a role, the level and the type of a data access node, the account type.
 */
function testNoCodeLeftInPeopleAndRoles() {
  const set = { kind: 'set' } as any;
  const right = (change: Record<string, unknown>, language: 'en' | 'fr' | 'de' | 'es' = 'fr') =>
    withStateLabels({ field: 'permission', ...change }, 'roles', record, language) as any;
  assert.deepEqual(right({ resource: 'budget', event: 'added', after: 'member' }), {
    field: 'permission', resource: 'budget', event: 'added', after: 'member', resource_label: 'Budget', after_label: 'Membre',
  });
  assert.deepEqual(right({ resource: 'contracts', event: 'removed', before: 'reader' }, 'de'), {
    field: 'permission', resource: 'contracts', event: 'removed', before: 'reader', resource_label: 'Verträge', before_label: 'Leser',
  });
  assert.equal(right({ resource: 'portfolio_projects', before: 'reader', after: 'admin' }, 'es').resource_label, 'Proyectos de portafolio');
  // A right the Roles screen no longer shows is named as the History tab names it, never by its code.
  assert.equal(right({ resource: 'projects', event: 'added', after: 'reader' }, 'en').resource_label, 'Former permission');
  assert.equal(right({ resource: 'projects', event: 'added', after: 'reader' }, 'fr').resource_label, 'Ancienne permission');

  const node = (change: Record<string, unknown>, language: 'en' | 'fr' | 'de' | 'es' = 'fr') =>
    withStateLabels({ field: 'data_access_node', ...change }, 'users', set, language) as any;
  assert.deepEqual(node({ event: 'added', node: { type: 'company', name: 'Alpha Co' }, access: 'edit' }), {
    field: 'data_access_node', event: 'added', node: { type: 'company', name: 'Alpha Co', type_label: 'Société' }, access: 'edit', access_label: 'Saisie',
  });
  assert.deepEqual(node({ event: 'removed', node: { type: 'cost_center', name: 'Security', code: 'FR-600' }, access: 'read' }, 'es'), {
    field: 'data_access_node', event: 'removed', node: { type: 'cost_center', name: 'Security', code: 'FR-600', type_label: 'Centro de coste' }, access: 'read', access_label: 'Lectura',
  });
  const changed = node({ node: { type: 'all', name: null }, before: 'read', after: 'edit' }, 'de');
  assert.deepEqual([changed.node.type_label, changed.before_label, changed.after_label], ['Alles', 'Lesen', 'Bearbeiten']);

  const account = (before: unknown, after: unknown, language: 'en' | 'fr' | 'de' | 'es') =>
    withStateLabels({ field: 'external_auth_provider', before, after }, 'users', record, language) as any;
  assert.deepEqual([account(null, 'entra', 'de').before_label, account(null, 'entra', 'de').after_label], ['Lokal', 'Microsoft Entra']);
  assert.equal(account('entra', null, 'en').after_label, 'Local');
  const created = withStateLabels({ field: 'external_auth_provider', after: 'entra' }, 'users', record, 'fr') as any;
  assert.deepEqual(created, { field: 'external_auth_provider', after: 'entra', after_label: 'Microsoft Entra' });
  console.log('  a role\'s right, a node\'s level and type, the account type, added, removed and changed: OK');
}

function testListsAreTheHistoryTabs() {
  for (const [table, fields] of Object.entries(RECORD_HISTORY_LISTS.records)) {
    assert.ok(table in RECORD_HISTORY, `${table} has a History tab`);
    for (const [field, list] of Object.entries(fields)) assertCodeListIsTheScreens(`${table}.${field}`, list);
  }
  for (const [table, fields] of Object.entries(RECORD_HISTORY_LISTS.recordChildren)) {
    assert.ok(table in RECORD_HISTORY, `${table} has a History tab`);
    for (const [field, list] of Object.entries(fields)) assertCodeListIsTheScreens(`${table} child ${field}`, list);
  }
  for (const [field, list] of Object.entries(RECORD_HISTORY_LISTS.children)) assertCodeListIsTheScreens(field, list);
  console.log('  every list is the History tab\'s, in the four languages: OK');
}

/**
 * An interface instance and a binding as Kad and the MCP server read them: the instance by its name
 * and its attachment's word, its removal as an event, an address changed without its values.
 */
function testInterfaceModelEntries() {
  const namer = new AiCodeNamer('fr');
  const entry = (action: string, subject: object, changes: object[], scope?: object) => aiHistoryEntry({
    id: 'x', at: '2026-12-15T10:00:00.000Z', action, actor: { kind: 'user', name: 'Ada' }, subject, changes, ...(scope ? { scope } : {}),
  } as any, 'interfaces', namer) as any;
  const created = entry('create', { kind: 'interface_instance', label: 'North', environment: 'prod' }, []);
  assert.deepEqual([created.subject, created.changes], [{ kind: 'interface_instance', label: 'North', environment: 'prod', environment_name: 'Prod' },
    [{ field: 'interface_instance', event: 'added', after: 'North' }]]);
  const removed = entry('delete', { kind: 'interface_instance', environment: 'qa' }, []);
  assert.deepEqual(removed.changes, [{ field: 'interface_instance', event: 'removed', before: 'qa', before_label: 'QA' }], 'a removal is never an entry without change');
  const renamed = entry('update', { kind: 'interface_instance', label: 'North', environment: 'prod' }, [
    { field: 'name', before: 'Nord', after: 'North' }, { field: 'attachment_environment', before: 'qa', after: 'test' }]);
  assert.deepEqual(renamed.changes[1], { field: 'attachment_environment', before: 'qa', after: 'test', before_label: 'QA', after_label: 'Test' });
  const moved = entry('update', { kind: 'binding', label: 'PROD' }, [
    { field: 'source_endpoint', before: null, after: 'sftp://hidden' }, { field: 'target_endpoint', before: 'sftp://hidden', after: 'sftp://hidden-too' },
    { field: 'monitoring_url', before: 'https://hidden', after: null }, { field: 'trigger_details', before: null, after: 'Daily' }]);
  assert.deepEqual(moved.changes, [{ field: 'source_endpoint', event: 'added', value_withheld: true }, { field: 'target_endpoint', event: 'changed', value_withheld: true },
    { field: 'monitoring_url', event: 'removed', value_withheld: true }, { field: 'trigger_details', before: null, after: 'Daily' }], 'an address changed, without its values');
  console.log('  an interface instance and a binding, as Kad reads them: OK');
}

/** A record that no longer exists reads as deleted alone; hidden is said of one the person may not read. */
function testDeletedIsNotHidden() {
  const change = (value: object) => aiHistoryEntry({
    id: 'h-2', at: '2026-12-31T08:00:00Z', action: 'update', actor: { kind: 'user', name: null }, subject: { kind: 'task', ...value },
    changes: [{ field: 'task', event: 'removed', before: value, movedTo: value }, { field: 'items', before: [value], after: [] }],
  } as any, 'portfolio_projects', new AiCodeNamer('en'));
  const deleted = change({ hidden: true, kind: 'contract', deleted: true });
  assert.deepEqual(deleted.changes, [
    { field: 'task', event: 'removed', before: { kind: 'contract', deleted: true }, movedTo: { kind: 'contract', deleted: true } },
    { field: 'items', before: [{ kind: 'contract', deleted: true }], after: [] },
  ]);
  assert.ok(!('hidden' in deleted.subject));
  // Unreadable, or deleted in a module the person does not read (the History tab says no more): hidden alone.
  assert.deepEqual((change({ hidden: true, kind: 'contract' }).changes[0] as any).movedTo, { hidden: true, kind: 'contract' });
  assert.match(AI_RECORD_HISTORY_NOTE, /deleted: true no longer exists: say it was deleted/);
  console.log('  a deleted record is said deleted, never unreadable: OK');
}

function run() {
  console.log('ai-record-history-labels.spec');
  testPriorityInThePersonsWords();
  testOtherListsInThePersonsWords();
  testCatalogAndChildListsInThePersonsWords();
  testSecondPassListsInThePersonsWords();
  testDeploymentsByTheirEnvironment();
  testPeopleAndRolesInThePersonsWords();
  testNoCodeLeftInPeopleAndRoles();
  testListsAreTheHistoryTabs();
  testInterfaceModelEntries();
  testDeletedIsNotHidden();
  console.log('ai-record-history-labels.spec: ok');
}

run();
