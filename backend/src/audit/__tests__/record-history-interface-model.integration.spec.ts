// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AuditLogsService } from '../audit-logs.service';
import { AuditLog } from '../audit.entity';
import { AuditService } from '../audit.service';
import { loadAuditHistoryItem, loadAuditReferences } from '../audit-references';
import { readableFamilies, type ReferenceReader } from '../record-history/families';
import { managedDocumentServices } from '../../common/creation/__tests__/creation-cancel.fixtures';
import { InterfacesService } from '../../interfaces/services/interfaces.service';
import { InterfaceSeriesService } from '../../interface-series/interface-series.service';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { RecordHistoryService, type RecordHistoryItem, type RecordHistoryPage } from '../record-history.service';
import { seedPerson } from './record-history.fixtures';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { seedConnection, seedTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';

// The history of an interface in the model of instances and shared legs, written by the interface
// commands and read by the common record history: an instance by its name and attachment, a leg or
// a binding becoming shared, attached or independent, a deployment replaced, a network link by what
// carries it, and the other interfaces one operation changed. An interface of today (one instance
// per attachment, everything private, written by the public routes) reads as before, its instance
// removal and its links named the new way.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

const READER = { applications: 'reader', infrastructure: 'reader', companies: 'reader' } as const;

async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const manager = runner.manager;
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), new AuditService(manager.getRepository(AuditLog)));
  const sharing = new InterfaceSharingCommandsService(settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'admin', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const admin = { ...actor, permissions: { ...actor.permissions, applications: 'admin' as const } };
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
  const share = async (command: object, confirm = false, who: typeof actor | typeof admin = actor): Promise<any> => {
    const fingerprint = confirm ? (await sharing.preview(command, who, { manager })).fingerprint : undefined;
    return sharing.apply(command, who, { manager, fingerprint, audit: { sourceRef: randomUUID() } });
  };
  const history = (table: string, id: string, permissions: Record<string, string> = READER): Promise<RecordHistoryPage> => new RecordHistoryService().list({
    tenantId, manager, userId: person.id, isAdmin: false, permissions,
  }, table, id, { limit: 100 });
  return { tenantId, manager, person, admin, one, app, deploy, intf, instance, share, history };
}

/** The entries of `kind` whose changes or subject match, newest first. */
function entries(page: RecordHistoryPage, kind: string, match: (item: RecordHistoryItem) => boolean = () => true) {
  return page.items.filter((item) => item.subject.kind === kind && match(item));
}
const field = (name: string, text?: string) => (item: RecordHistoryItem) => item.changes.some((change) => change.field === name && (text === undefined || change.text === text));
const label = (value: unknown) => (value as { label?: string } | null)?.label;

/** The commands of the new model, read on both interfaces and on the shared leg. */
async function newModel() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'model');
    const records = await s.app('Records'), hub = await s.app('Hub'), lab = await s.app('Laboratory'), pharmacy = await s.app('Pharmacy');
    const a = await s.intf('Movements', records, lab, hub), b = await s.intf('Orders', records, pharmacy, hub);
    const company = await s.one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Nord SA', 'FR', 'Brest') RETURNING id`, [s.tenantId]);
    await runner.query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)', [s.tenantId, a.id, company]);
    {
      const recordsProd = await s.deploy(records, 'prod', 'Origin'), hubProd = await s.deploy(hub), labProd = await s.deploy(lab), pharmacyProd = await s.deploy(pharmacy);
      const takeover = await s.deploy(records, 'prod', 'Takeover');
      const bindings = (legs: { extract: string; load: string }, source: string, relay: string, target: string) => [
        { interface_leg_id: legs.extract, source_instance_id: source, target_instance_id: relay, status: 'active' },
        { interface_leg_id: legs.load, source_instance_id: relay, target_instance_id: target, status: 'active' },
      ];
      const north = (await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'prod', name: 'Nord', bindings: bindings(a, recordsProd, hubProd, labProd) }))!;
      const south = (await s.instance({ operation: 'create_instance', interface_id: b.id, environment: 'prod', bindings: bindings(b, recordsProd, hubProd, pharmacyProd) }))!;
      await s.instance({ operation: 'update_instance', interface_instance_id: north.id, name: 'North' });
      await s.instance({ operation: 'update_instance', interface_instance_id: north.id, lifecycle: 'proposed' });
      await s.instance({ operation: 'update_instance', interface_instance_id: north.id, company_ids: [company] });
      const qa = (await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'qa',
        bindings: bindings(a, await s.deploy(records, 'qa'), await s.deploy(hub, 'qa'), await s.deploy(lab, 'qa')) }))!;
      await s.instance({ operation: 'reclassify_instance', interface_instance_id: qa.id, environment: 'test' }, true);
      await s.instance({ operation: 'delete_instance', interface_instance_id: qa.id }, true);
      const extractOf = (path: typeof north, leg: string) => path.usages.find((usage: any) => usage.interface_leg_id === leg)!.id as string;
      const northExtract = extractOf(north, a.extract), southExtract = extractOf(south, b.extract);
      const core = await seedConnection(runner, s.tenantId, 'Core');
      await services(s.manager).bindings.createConnectionLink(northExtract, { connection_id: core }, s.tenantId, s.person.id, { manager: s.manager });
      const promoted = await s.share({ operation: 'promote_leg', interface_leg_id: a.extract, binding_ids: [northExtract] });
      const definition = promoted.creates.find((item: any) => item.table === 'interface_shared_legs').id;
      const config = promoted.creates.find((item: any) => item.table === 'interface_shared_configs').id;
      await s.share({ operation: 'attach_leg', interface_leg_id: b.extract, shared_leg_id: definition }, true);
      await s.share({ operation: 'attach_binding', interface_binding_id: southExtract, shared_config_id: config }, true);
      await s.share({ operation: 'update_shared_config', shared_config_id: config, status: 'proposed' }, true);
      await s.share({ operation: 'update_shared_config', shared_config_id: config, source_instance_id: takeover }, true);
      const spare = await seedConnection(runner, s.tenantId, 'Spare');
      const shared = await s.share({ operation: 'create_shared_link', shared_config_id: config, connection_id: spare }, true);
      await s.share({ operation: 'delete_shared_link', interface_connection_link_id: shared.creates[0].id }, true);
      await s.share({ operation: 'detach_binding', interface_binding_id: southExtract }, true);
      await s.share({ operation: 'detach_leg', interface_leg_id: b.extract }, true);
      // A binding born shared: a second instance of A whose extract uses the configuration.
      await s.instance({ operation: 'create_instance', interface_id: a.id, environment: 'prod', name: 'South', bindings: [
        { interface_leg_id: a.extract, shared_config_id: config }, { interface_leg_id: a.load, source_instance_id: hubProd, target_instance_id: labProd, status: 'active' }] }, true);
      // A configuration added then removed; B's load shared, made independent, its definition removed.
      const relay = await s.deploy(hub, 'prod', 'Relay');
      const spare2 = (await s.share({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: takeover, target_instance_id: relay }, true)).creates[0].id;
      await s.share({ operation: 'delete_shared_config', shared_config_id: spare2 }, true, s.admin);
      const loadDefinition = (await s.share({ operation: 'promote_leg', interface_leg_id: b.load }, true)).creates.find((item: any) => item.table === 'interface_shared_legs').id;
      await s.share({ operation: 'detach_leg', interface_leg_id: b.load }, true);
      await s.share({ operation: 'delete_shared_leg', shared_leg_id: loadDefinition }, true, s.admin);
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
        ['update', 'North', 'prod'], ['update', 'North', 'prod'], ['update', 'North', 'prod'], ['create', 'Nord', 'prod'],
      ]);
      assert.deepEqual(instancesA.map((item) => item.changes.map((change) => [change.field, change.event ?? null, label(change.after) ?? change.after ?? null, change.before ?? null])), [
        [], [], [['attachment_environment', null, 'test', 'qa']], [],
        [['company', 'added', 'Nord SA', null]], [['lifecycle', null, 'proposed', 'active']], [['name', null, 'North', 'Nord']], [],
      ]);
      // Sharing: the leg and the binding become shared, the binding's network link goes with it.
      const promotion = entries(pageA, 'binding', field('sharing', 'promoted'));
      assert.equal(promotion.length, 1);
      assert.deepEqual(promotion[0].changes.map((change) => [change.field, change.text ?? change.event, label(change.after ?? change.before)]),
        [['sharing', 'promoted', 'Records → Hub · Movements'], ['shared_link', 'removed', 'Core']]);
      assert.equal(promotion[0].subject.instance, 'North', 'a binding names its instance');
      assert.deepEqual(entries(pageA, 'set', field('sharing', 'promoted')).map((item) => item.subject.label), ['1'], 'the leg becomes shared');
      // The change for all: each interface reads it, with the other interface it reached.
      const statusA = entries(pageA, 'binding', field('status'))[0];
      assert.deepEqual([statusA.changes, statusA.scope], [[{ field: 'status', before: 'active', after: 'proposed' }], { interfaces: 1 }]);
      const replaced = entries(pageA, 'binding', field('source_deployment'))[0];
      assert.deepEqual(replaced.changes, [{ field: 'source_deployment', before: { environment: 'prod', name: 'Origin', companies: [], shared: false },
        after: { environment: 'prod', name: 'Takeover', companies: null, shared: true } }], 'a deployment deleted since is named by its removal');
      assert.deepEqual(replaced.scope, { interfaces: 1 });
      // A binding born shared says it; a web link changed is a link, never a leg.
      const born = entries(pageA, 'binding', (item) => item.action === 'create' && item.subject.instance === 'South' && item.subject.leg === 'extract');
      assert.deepEqual(born.map((item) => item.changes.map((change) => [change.text, label(change.after)])), [[['attached', 'Records → Hub · Movements']]]);
      assert.deepEqual(entries(pageA, 'link', (item) => !item.subject.carrier).map((item) => [item.action, item.subject.label ?? null]), [['update', 'Runbook'], ['create', null]]);
      // A network link names its connection and the binding that carries it.
      const linkA = entries(pageA, 'link', (item) => item.subject.carrier === 'binding')[0];
      assert.deepEqual([linkA.subject.carrier, linkA.subject.label, linkA.subject.leg, linkA.subject.instance, label(linkA.changes[0].after)],
        ['binding', 'prod', 'extract', 'North', 'Core']);

      const pageB = await s.history('interfaces', b.id);
      assert.deepEqual(entries(pageB, 'set').map((item) => item.changes.map((change) => [change.text, label(change.after) ?? null])),
        [[['detached', null]], [['promoted', 'Hub → Pharmacy · Orders']], [['detached', null]], [['attached', 'Records → Hub · Movements']]],
        'the extract attached then independent; the load shared, its definition named after its removal');
      const attached = entries(pageB, 'binding', field('sharing', 'attached'))[0];
      assert.deepEqual(attached.changes.map((change) => change.field), ['sharing'], 'an attachment without difference still reads');
      assert.equal(label(attached.changes[0].after), 'Records → Hub · Movements');
      assert.equal(entries(pageB, 'binding', field('sharing', 'detached')).length, 1, 'the binding made independent');
      assert.deepEqual(entries(pageB, 'binding', field('status'))[0].scope, { interfaces: 1 });

      const pageD = await s.history('interface_shared_legs', definition);
      const side = (value: unknown) => (value as { name?: string | null } | null)?.name ?? null;
      const configs = entries(pageD, 'shared_config');
      assert.deepEqual(configs.map((item) => [item.action, side(item.subject.bindingDeployments?.source), side(item.subject.bindingDeployments?.target)]), [
        ['delete', 'Takeover', 'Relay'], ['create', 'Takeover', 'Relay'], ['update', 'Takeover', null], ['update', 'Origin', null], ['create', 'Origin', null],
      ], 'a configuration reads as its two deployments, a deployment deleted since by its removal');
      assert.deepEqual(configs[3].scope, { interfaces: 2 }, 'a change for all names how many interfaces it reached');
      const moved = entries(pageD, 'link', field('shared_link'))[0];
      assert.deepEqual([moved.subject.carrier, label(moved.changes[0].after)], ['shared_config', 'Core'], 'the promoted link joins the configuration');
      assert.equal(entries(pageD, 'link').filter((item) => item.subject.carrier === 'shared_config').length, 3);

      // A reader without Infrastructure nor companies: no link counts or names, company reference withheld.
      const narrow = await s.history('interfaces', a.id, { applications: 'reader' });
      assert.equal(entries(narrow, 'link', item => !!item.subject.carrier).length, 0);
      assert.equal(entries(narrow, 'link').length, 2, 'the web links remain readable');
      assert.doesNotMatch(JSON.stringify(narrow), /shared_link|Core|Spare/);
      assert.deepEqual(entries(narrow, 'interface_instance', field('company'))[0].changes[0].after, { hidden: true, kind: 'company' });
      const logs = new AuditLogsService(s.manager.getRepository(AuditLog));
      const [link] = await runner.query("SELECT id FROM audit_log WHERE tenant_id=$1 AND table_name='interface_connection_links' LIMIT 1", [s.tenantId]);
      for (const resource of ['applications', 'infrastructure']) {
        const permissions = { [resource]: 'reader' as const };
        const opts = { manager: s.manager, tenantId: s.tenantId, reader: { userId: s.person.id, isAdmin: false, permissions } };
        assert.equal((await logs.list({ q: 'interface_connection_links' }, opts)).total, 0);
        await assert.rejects(logs.getById(link.id, opts), { status: 404 });
      }
      // The audit log detail of the promotion reads it as the History tab does.
      const [promotionRow] = await runner.query(`SELECT * FROM audit_log WHERE tenant_id = $1 AND table_name = 'interface_legs' AND record_id = $2`, [s.tenantId, a.id]);
      const rights = { tenantId: s.tenantId, isAdmin: false, permissions: READER };
      const reader: ReferenceReader = { manager: s.manager, tenantId: s.tenantId, userId: s.person.id, isAdmin: false, viewer: { userId: s.person.id, isAdmin: false } };
      const detail = await loadAuditHistoryItem(reader, rights, promotionRow, await loadAuditReferences(reader, promotionRow, readableFamilies(rights)));
      assert.deepEqual(detail?.item.changes.map((change) => change.text), ['promoted'], 'the audit log detail reads the promotion');

      for (const page of [pageA, pageB, pageD]) {
        assert.ok(page.items.every((item) => item.action !== 'update' || item.changes.length > 0), 'no empty entry');
        const text = JSON.stringify(page);
        for (const id of [north.id, south.id, qa.id, northExtract, southExtract, config, a.extract, b.extract, takeover]) assert.ok(!text.includes(id), 'no internal id');
      }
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
    assert.deepEqual(page.items.map((item) => [item.action, item.subject.kind, item.subject.label ?? item.subject.environment, item.subject.carrier ?? null,
      item.changes.map((change) => [change.field, change.event ?? null, label(change.after ?? change.before) ?? change.after ?? null])]), [
      ['delete', 'interface_instance', 'qa', null, []],
      ['delete', 'binding', 'qa', null, []],
      ['delete', 'link', 'prod', 'binding', [['link', 'removed', 'Core']]],
      ['create', 'link', 'prod', 'binding', [['link', 'added', 'Core']]],
      ['update', 'binding', 'prod', null, [['status', null, 'proposed']]],
      ['create', 'binding', 'qa', null, []],
      ['create', 'binding', 'prod', null, []],
      ['create', 'binding', 'prod', null, []],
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
 * A series shares the model's leg and attaches each row's leg under one reference: the model's leg
 * reads as made shared, the rows' legs as attached, their bindings as born on the configuration.
 */
async function seriesSharing() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner, 'series');
    await seedManagedDocsKnowledgeAssets(runner.manager as any, s.tenantId);
    const base = services(s.manager);
    (base.crud as any).integratedDocuments = managedDocumentServices(s.manager);
    const settings = new ItOpsSettingsService(s.manager.getRepository(Tenant), s.manager.getRepository(Location), new AuditService(s.manager.getRepository(AuditLog)));
    const series = new InterfaceSeriesService(new InterfacesService({} as any, base.crud, base.management, {} as any),
      new InterfaceInstanceCommandsService(settings), new InterfaceSharingCommandsService(settings), settings);
    const actor = { tenantId: s.tenantId, userId: s.person.id, permissions: { applications: 'member' }, isAdmin: false };
    const [dpi, labo, pharma, radio, eai] = [await s.app('DPI'), await s.app('Labo'), await s.app('Pharma'), await s.app('Radio'), await s.app('EAI')];
    const dep = { dpi: await s.deploy(dpi), labo: await s.deploy(labo), pharma: await s.deploy(pharma), radio: await s.deploy(radio), eai: await s.deploy(eai) };
    const model = await s.intf('DPI → Labo', dpi, labo, eai);
    await runner.query(`UPDATE interfaces SET data_category = 'transactional' WHERE id = $1`, [model.id]);
    const flow = (await s.instance({ operation: 'create_instance', interface_id: model.id, environment: 'prod', bindings: [
      { interface_leg_id: model.extract, source_instance_id: dep.dpi, target_instance_id: dep.eai }, { interface_leg_id: model.load, source_instance_id: dep.eai, target_instance_id: dep.labo }] }))!;
    const modelExtract = flow.usages.find((usage: any) => usage.interface_leg_id === model.extract)!.id;
    const row = (name: string, target: string, deployment: string) => ({ source_application_id: dpi, target_application_id: target, name,
      instances: [{ environment: 'prod', bindings: [{ leg_type: 'extract', model_binding_id: modelExtract }, { leg_type: 'load', source_instance_id: dep.eai, target_instance_id: deployment }] }] });
    const command = { operation: 'create_interface_series', interface_id: model.id, side: 'targets', share_leg: true, rows: [row('Second', pharma, dep.pharma), row('Third', radio, dep.radio)] };
    const opts = { manager: s.manager, audit: { sourceRef: randomUUID() } };
    const shown = await series.preview(command, actor, opts);
    const done = await series.apply(command, actor, { ...opts, fingerprint: shown.fingerprint, idempotencyKey: randomUUID() });
    const legsOf = (page: RecordHistoryPage) => entries(page, 'set', field('sharing')).map((item) => item.changes.filter((change) => change.field === 'sharing').map((change) => change.text));
    assert.deepEqual(legsOf(await s.history('interfaces', model.id)), [['promoted']], 'the model\'s leg made the definition');
    for (const created of (done as any).rows) {
      const page = await s.history('interfaces', created.interface.id);
      assert.deepEqual(legsOf(page), [['attached']], 'each row\'s leg joined it');
      assert.deepEqual(entries(page, 'binding', field('sharing')).map((item) => [item.action, item.changes[0].text]), [['create', 'attached']]);
    }
  });
}

void runSpecs('record-history-interface-model.integration.spec', [
  ['the new model', newModel],
  ['an interface of today', today],
  ['one operation on two interfaces', oneOperationTwoInterfaces],
  ['a series shares and attaches', seriesSharing],
]);
