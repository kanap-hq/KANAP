// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AuditLogsService } from '../audit-logs.service';
import { AuditLog } from '../audit.entity';
import { AuditService } from '../audit.service';
import { RecordHistoryService, type RecordHistoryItem, type RecordHistoryPage } from '../record-history.service';
import { seedPerson } from './record-history.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedConnection, seedTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';

// The history of an interface in the model of instances, written by the interface commands and read by
// the common record history: an instance by its name and attachment, a deployment replaced, a network
// link by the binding that carries it, the other interfaces one operation changed, and the entries
// written while configurations could be shared. An interface of today (one instance
// per attachment, written by the public routes) reads as before, its instance
// removal and its links named the new way.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const READER = { applications: 'reader', infrastructure: 'reader', companies: 'reader' } as const;

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const manager = runner.manager;
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), new AuditService(manager.getRepository(AuditLog)));
  const instances = new InterfaceInstanceCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'admin', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, $2, $3) RETURNING id', [tenantId, name, name === 'Hub' || name === 'EAI']);
  const deploy = (application: string, environment = 'prod', name: string | null = null) =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id', [tenantId, application, environment, name]);
  const intf = async (name: string, source: string, target: string, hub: string) => {
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, name, source, target]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, id, hub]);
    const legs: Array<{ id: string; leg_type: string }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 1),
              ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 2) RETURNING id, leg_type`, [tenantId, id]);
    const leg = (type: string) => legs.find((row) => row.leg_type === type)!.id;
    return { id, extract: leg('extract'), load: leg('load') };
  };
  const instance = async (command: object, confirm = false) => {
    const fingerprint = confirm ? (await instances.preview(command, actor, { manager })).fingerprint : undefined;
    return instances.apply(command, actor, { manager, fingerprint, audit: { sourceRef: randomUUID() } });
  };
  const history = (table: string, id: string, permissions: Record<string, string> = READER): Promise<RecordHistoryPage> => new RecordHistoryService().list({
    tenantId, manager, userId: person.id, isAdmin: false, permissions,
  }, table, id, { limit: 100 });
  return { tenantId, manager, person, one, app, deploy, intf, instance, history };
}

/** The entries of `kind` whose changes or subject match, newest first. */
function entries(page: RecordHistoryPage, kind: string, match: (item: RecordHistoryItem) => boolean = () => true) {
  return page.items.filter((item) => item.subject.kind === kind && match(item));
}
const field = (name: string, text?: string) => (item: RecordHistoryItem) => item.changes.some((change) => change.field === name && (text === undefined || change.text === text));
const label = (value: unknown) => (value as { label?: string } | null)?.label;

/** The commands of the new model. */
async function newModel() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'model');
    const records = await s.app('Records'), hub = await s.app('Hub'), lab = await s.app('Laboratory');
    const a = await s.intf('Movements', records, lab, hub);
    const company = await s.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Nord SA', 'FR', 'Brest') RETURNING id`, [s.tenantId]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [s.tenantId, a.id, company]);
    {
      const recordsProd = await s.deploy(records, 'prod', 'Origin'), hubProd = await s.deploy(hub), labProd = await s.deploy(lab);
      const takeover = await s.deploy(records, 'prod', 'Takeover');
      const bindings = (legs: { extract: string; load: string }, source: string, relay: string, target: string) => [
        { interface_leg_id: legs.extract, source_instance_id: source, target_instance_id: relay, status: 'active' },
        { interface_leg_id: legs.load, source_instance_id: relay, target_instance_id: target, status: 'active' },
      ];
      const north = (await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'prod', name: 'Nord', bindings: bindings(a, recordsProd, hubProd, labProd) }))!;
      await s.instance({ operation: 'update_instance', interface_instance_id: north.id, name: 'North' });
      await s.instance({ operation: 'update_instance', interface_instance_id: north.id, company_ids: [company] });
      const qa = (await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'qa',
        bindings: bindings(a, await s.deploy(records, 'qa'), await s.deploy(hub, 'qa'), await s.deploy(lab, 'qa')) }))!;
      await s.instance({ operation: 'reclassify_instance', interface_instance_id: qa.id, environment: 'test' }, true);
      await s.instance({ operation: 'delete_instance', interface_instance_id: qa.id }, true);
      const northExtract = north.usages.find((usage: any) => usage.interface_leg_id === a.extract)!.id as string;
      const core = await seedConnection(runner, s.tenantId, 'Core');
      await services(s.manager).bindings.createConnectionLink(northExtract, { connection_id: core }, s.tenantId, s.person.id, { manager: s.manager });
      await s.instance({ operation: 'update_binding', interface_binding_id: northExtract, status: 'proposed' });
      await s.instance({ operation: 'update_binding', interface_binding_id: northExtract, source_instance_id: takeover }, true);
      const south = (await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'prod', name: 'South', bindings: bindings(a, takeover, hubProd, labProd) }))!;
      // The deployment replaced, deleted since, with its removal in the journal.
      await runner.query('DELETE FROM app_instances WHERE tenant_id = $1 AND id = $2', [s.tenantId, recordsProd]);
      await new AuditService(s.manager.getRepository(AuditLog)).log({ table: 'app_instances', recordId: recordsProd, action: 'delete', userId: s.person.id,
        before: { id: recordsProd, application_id: records, environment: 'prod', name: 'Origin' }, after: null, parent: { table: 'applications', id: records } }, { manager: s.manager });
      // A web link of A, added then changed.
      const { management } = services(s.manager);
      const web = await management.createLink(a.id, { url: 'https://wiki.example/runbook', description: 'Runbook' }, s.person.id, { manager: s.manager });
      await management.updateLink(a.id, web.id, { url: 'https://wiki.example/runbook-v2' }, s.person.id, { manager: s.manager });

      const pageA = await s.history('interfaces', a.id);
      // Instances: their own kind, named by their name, else their attachment; two instances never read alike.
      const instancesA = entries(pageA, 'interface_instance');
      assert.deepEqual(instancesA.map((item) => [item.action, item.subject.label ?? null, item.subject.environment]), [
        ['create', 'South', 'prod'], ['delete', null, 'test'], ['update', null, 'test'], ['create', null, 'qa'],
        ['update', 'North', 'prod'], ['update', 'North', 'prod'], ['create', 'Nord', 'prod'],
      ]);
      assert.deepEqual(instancesA.map((item) => item.changes.map((change) => [change.field, change.event ?? null, label(change.after) ?? change.after ?? null, change.before ?? null])), [
        [], [], [['attachment_environment', null, 'test', 'qa']], [],
        [['company', 'added', 'Nord SA', null]], [['name', null, 'North', 'Nord']], [],
      ]);
      const status = entries(pageA, 'binding', field('status'))[0];
      assert.deepEqual([status.changes, status.scope ?? null], [[{ field: 'status', before: 'active', after: 'proposed' }], null]);
      assert.equal(status.subject.instance, 'North', 'a binding names its instance');
      const replaced = entries(pageA, 'binding', field('source_deployment'))[0];
      assert.deepEqual(replaced.changes, [{ field: 'source_deployment', before: { environment: 'prod', name: 'Origin', companies: [], shared: false },
        after: { environment: 'prod', name: 'Takeover', companies: null, shared: false } }], 'a deployment deleted since is named by its removal');
      // A web link changed is a link, never a leg.
      const network = (item: RecordHistoryItem) => item.subject.instance === 'North';
      assert.deepEqual(entries(pageA, 'link', (item) => !network(item)).map((item) => [item.action, item.subject.label ?? null]), [['update', 'Runbook'], ['create', null]]);
      // A network link names its connection and the binding that carries it.
      const linkA = entries(pageA, 'link', network)[0];
      assert.deepEqual([linkA.subject.label, linkA.subject.leg, linkA.subject.instance, label(linkA.changes[0].after)],
        ['prod', 'extract', 'North', 'Core']);

      // A reader without Infrastructure nor companies: no link counts or names, company reference withheld.
      const narrow = await s.history('interfaces', a.id, { applications: 'reader' });
      assert.equal(entries(narrow, 'link', network).length, 0);
      assert.equal(entries(narrow, 'link').length, 2, 'the web links remain readable');
      assert.doesNotMatch(JSON.stringify(narrow), /Core/);
      assert.deepEqual(entries(narrow, 'interface_instance', field('company'))[0].changes[0].after, { hidden: true, kind: 'company' });
      const logs = new AuditLogsService(s.manager.getRepository(AuditLog));
      const [link] = await runner.query("SELECT id FROM audit_log WHERE tenant_id=$1 AND table_name='interface_connection_links' LIMIT 1", [s.tenantId]);
      for (const resource of ['applications', 'infrastructure']) {
        const permissions = { [resource]: 'reader' as const };
        const opts = { manager: s.manager, tenantId: s.tenantId, reader: { userId: s.person.id, isAdmin: false, permissions } };
        assert.equal((await logs.list({ q: 'interface_connection_links' }, opts)).total, 0);
        await assert.rejects(logs.getById(link.id, opts), { status: 404 });
      }
      assert.ok(pageA.items.every((item) => item.action !== 'update' || item.changes.length > 0), 'no empty entry');
      const text = JSON.stringify(pageA);
      for (const id of [north.id, south.id, qa.id, northExtract, a.extract, takeover]) assert.ok(!text.includes(id), 'no internal id');
    }
  });
}

/** An interface of today, written by the public routes: its instance removal and its links read the new way, nothing else moves. */
async function today() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'today');
    const route = await seedRoute(runner, s.tenantId);
    const { bindings } = services(s.manager);
    const opts = { manager: s.manager };
    const extract = await bindings.create(route.id, { ...route.extract, status: 'active' }, s.tenantId, s.person.id, opts);
    await bindings.create(route.id, route.load, s.tenantId, s.person.id, opts);
    const qaExtract = await bindings.create(route.id, route.qaExtract, s.tenantId, s.person.id, opts);
    await bindings.update(extract.id, { status: 'proposed' }, s.tenantId, s.person.id, opts);
    const core = await seedConnection(runner, s.tenantId, 'Core');
    const link = await bindings.createConnectionLink(extract.id, { connection_id: core }, s.tenantId, s.person.id, opts);
    await bindings.deleteConnectionLink(extract.id, link.id, s.person.id, opts);
    await bindings.delete(qaExtract.id, s.person.id, opts);
    const page = await s.history('interfaces', route.id);
    assert.deepEqual(page.items.map((item) => [item.action, item.subject.kind, item.subject.label ?? item.subject.environment,
      item.changes.map((change) => [change.field, change.event ?? null, label(change.after ?? change.before) ?? change.after ?? null])]), [
      ['delete', 'interface_instance', 'qa', []],
      ['delete', 'binding', 'qa', []],
      ['delete', 'link', 'prod', [['link', 'removed', 'Core']]],
      ['create', 'link', 'prod', [['link', 'added', 'Core']]],
      ['update', 'binding', 'prod', [['status', null, 'proposed']]],
      ['create', 'binding', 'qa', []],
      ['create', 'binding', 'prod', []],
      ['create', 'binding', 'prod', []],
    ]);
    assert.ok(page.items.every((item) => !item.scope && !item.subject.instance), 'no operation scope, no instance name on data of today');
  });
}

/**
 * One operation that changes two interfaces in different ways (a company removal deletes a binding
 * and its instance on one, narrows an instance on the other, under one reference, as its writer
 * records them): each page reads its own change, and the operation's reach once, neutrally.
 */
async function oneOperationTwoInterfaces() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'removal');
    const records = await s.app('Records'), hub = await s.app('Hub'), lab = await s.app('Laboratory');
    const x = await s.intf('Movements', records, lab, hub), y = await s.intf('Orders', records, lab, hub);
    const company = await s.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Nord SA', 'FR', 'Brest') RETURNING id`, [s.tenantId]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [s.tenantId, y.id, company]);
    const [source, relay, target] = [await s.deploy(records), await s.deploy(hub), await s.deploy(lab)];
    const bindings = (legs: { extract: string; load: string }) => [
      { interface_leg_id: legs.extract, source_instance_id: source, target_instance_id: relay }, { interface_leg_id: legs.load, source_instance_id: relay, target_instance_id: target }];
    const onX = (await s.instance({ operation: 'create_instance', interface_id: x.id, environment: 'prod', bindings: bindings(x) }))!;
    const onY = (await s.instance({ operation: 'create_instance', interface_id: y.id, environment: 'prod', company_ids: [company], bindings: bindings(y) }))!;
    const row = async (table: string, id: string) => (await runner.query(`SELECT to_jsonb(t) AS row FROM ${table} t WHERE t.id = $1`, [id]))[0].row;
    const audit = { userId: s.person.id, source: 'company_removal', sourceRef: randomUUID() };
    const instanceY = await row('interface_instances', onY.id);
    await new AuditService(s.manager.getRepository(AuditLog)).logMany([
      ...await Promise.all(onX.usages.map(async (usage: any) => ({ table: 'interface_bindings', recordId: usage.id, action: 'delete', before: await row('interface_bindings', usage.id), after: null, ...audit }))),
      { table: 'interface_instances', recordId: onX.id, action: 'delete', before: { ...await row('interface_instances', onX.id), cause: 'company_removed' }, after: null, parent: { table: 'interfaces', id: x.id }, ...audit },
      { table: 'interface_instances', recordId: onY.id, action: 'update', before: { ...instanceY, company_ids: [company] }, after: { ...instanceY, company_ids: [] }, parent: { table: 'interfaces', id: y.id }, ...audit },
    ], { manager: s.manager });
    const pageX = await s.history('interfaces', x.id);
    const removal = pageX.items.filter((item) => item.action === 'delete');
    assert.deepEqual(removal.map((item) => item.subject.kind).sort(), ['binding', 'binding', 'interface_instance']);
    assert.deepEqual(pageX.items.filter((item) => item.scope).map((item) => [item.id, item.scope]), [[removal[0].id, { interfaces: 1 }]], 'the reach once, on the first entry of the operation');
    const pageY = await s.history('interfaces', y.id);
    const narrowed = entries(pageY, 'interface_instance', field('company'))[0];
    assert.deepEqual([narrowed.changes.map((change) => [change.event, label(change.before)]), narrowed.scope], [[['removed', 'Nord SA']], { interfaces: 1 }]);
  });
}

/**
 * The entries written on columns the binding no longer has: one that only changed them is no entry any more, a value
 * changed since then stays.
 */
async function entriesOfRemovedColumns() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'before');
    const route = await seedRoute(runner, s.tenantId);
    const binding = await services(s.manager).bindings.create(route.id, route.extract, s.tenantId, s.person.id, { manager: s.manager });
    const [{ row }] = await runner.query('SELECT to_jsonb(t) AS row FROM interface_bindings t WHERE t.id = $1', [binding.id]);
    const own = { ...row, owner_id: null, is_private: true };
    const held = { ...own, owner_id: randomUUID(), is_private: false };
    const entry = (before: object, after: object) => ({ table: 'interface_bindings', recordId: binding.id, action: 'update' as const, before, after, userId: s.person.id });
    await new AuditService(s.manager.getRepository(AuditLog)).logMany([entry(own, held), entry(held, { ...held, env_job_name: 'Nightly' })], { manager: s.manager });
    const page = await s.history('interfaces', route.id);
    assert.deepEqual(page.items.map((item) => [item.action, item.changes]),
      [['update', [{ field: 'env_job_name', before: null, after: 'Nightly' }]], ['create', []]]);
  });
}

void runSpecs('record-history-interface-model.integration.spec', [
  ['the new model', newModel],
  ['an interface of today', today],
  ['one operation on two interfaces', oneOperationTwoInterfaces],
  ['the entries written on columns that are gone', entriesOfRemovedColumns],
]);
