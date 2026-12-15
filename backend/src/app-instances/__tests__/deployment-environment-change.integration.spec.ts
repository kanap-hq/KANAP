// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { QueryRunner } from 'typeorm';
import { AppAssetAssignment } from '../../app-asset-assignments/app-asset-assignment.entity';
import { Application } from '../../applications/application.entity';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceSharingCommandsService } from '../../interface-bindings/interface-sharing-commands.service';
import { seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { seedMixedEnvironments, withMultipleProductions } from '../../interfaces/__tests__/interface-usage-reference';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, inRolledBackTransaction, runSpecs, underSavepoint } from '../../spend/__tests__/round-inputs.fixtures';
import { Tenant } from '../../tenants/tenant.entity';
import { AppInstance } from '../app-instance.entity';
import { AppInstancesService } from '../app-instances.service';

/** Every row a change of a deployment's environment could touch, and the size of the history. */
async function snapshot(runner: QueryRunner, tenantId: string) {
  const rows = (sql: string) => `(SELECT coalesce(json_agg(x ORDER BY x.id), '[]') FROM (${sql} WHERE tenant_id = $1) x)`;
  const [row] = await runner.query(`SELECT
    ${rows('SELECT id, environment FROM app_instances')} AS deployments,
    ${rows('SELECT id, interface_id, environment, name, lifecycle, updated_at FROM interface_instances')} AS instances,
    ${rows('SELECT id, interface_instance_id, environment, source_instance_id, target_instance_id, shared_config_id, updated_at FROM interface_bindings')} AS bindings,
    ${rows('SELECT id, source_instance_id, target_instance_id, updated_at FROM interface_shared_configs')} AS configurations,
    ${rows('SELECT id, interface_binding_id, shared_config_id, connection_id FROM interface_connection_links')} AS links,
    ${rows('SELECT id, environment_scope, applies_to_leg_id FROM interface_mapping_rules')} AS mappings,
    (SELECT count(*)::int FROM audit_log WHERE tenant_id = $1) AS history`, [tenantId]);
  return row;
}

async function setup(runner: QueryRunner, seeded?: string) {
  const tenantId = seeded ?? await seedTenant(runner, 'moves');
  const mg = runner.manager;
  const audit = new AuditService(mg.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), audit);
  const deployments = new AppInstancesService(mg.getRepository(AppInstance), mg.getRepository(Application),
    mg.getRepository(InterfaceBinding), mg.getRepository(AppAssetAssignment), audit, settings);
  const instances = new InterfaceInstanceCommandsService(settings);
  const sharing = new InterfaceSharingCommandsService(settings);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: 'Moves' }, { applications: 'member' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const opts = { manager: mg };
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const app = (name: string) => one('INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id', [tenantId, name]);
  const deploy = (application: string, environment = 'prod', name: string | null = null) =>
    one('INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id', [tenantId, application, environment, name]);
  /** Records → Laboratory through Hub: extract, transform, load. */
  const route = async (name: string) => {
    const records = await app(`${name} records`), lab = await app(`${name} lab`), hub = await app(`${name} hub`);
    const id = await one(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category,
      integration_route_type, lifecycle) VALUES ($1, $2, $2, $3, $4, 'operational', 'via_middleware', 'active') RETURNING id`, [tenantId, name, records, lab]);
    await runner.query('INSERT INTO interface_middleware_applications (tenant_id, interface_id, application_id) VALUES ($1, $2, $3)', [tenantId, id, hub]);
    const legs: Array<{ id: string; leg_type: string }> = await runner.query(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'extract', 'source', 'middleware', 'scheduled', 'etl_batch', 'json', 0), ($1, $2, 'transform', 'middleware', 'middleware', 'scheduled', 'etl_batch', 'json', 1),
              ($1, $2, 'load', 'middleware', 'target', 'scheduled', 'etl_batch', 'json', 2) RETURNING id, leg_type`, [tenantId, id]);
    const leg = (type: string) => legs.find((row) => row.leg_type === type)!.id;
    return { id, records, lab, hub, extract: leg('extract'), transform: leg('transform'), load: leg('load') };
  };
  /** A flow confirmed on its own preview, with its `extra` fields (name, companies); returns its bindings. */
  const flowWith = async (extra: object, interface_id: string, environment: string, ...bindings: Array<[string, string, string]>) => {
    const command = { operation: 'create_instance', interface_id, environment, ...extra,
      bindings: bindings.map(([interface_leg_id, source_instance_id, target_instance_id]) => ({ interface_leg_id, source_instance_id, target_instance_id, status: 'active' })) };
    const seen = await instances.preview(command, actor, opts);
    return (await instances.apply(command, actor, { ...opts, fingerprint: seen.fingerprint }))!.usages.map((usage) => usage.id);
  };
  const flow = (interface_id: string, environment: string, ...bindings: Array<[string, string, string]>) => flowWith({}, interface_id, environment, ...bindings);
  const command = (id: string, environment: string) => ({ operation: 'change_deployment_environment', app_instance_id: id, environment });
  const preview = (id: string, environment: string, who: typeof actor = actor) => deployments.previewEnvironmentChange(command(id, environment), who, opts);
  const apply = (id: string, environment: string, fingerprint?: string, sourceRef?: string) =>
    deployments.applyEnvironmentChange(command(id, environment), actor, { ...opts, fingerprint, audit: sourceRef ? { sourceRef } : undefined });
  const move = (id: string, environment: string) => deployments.update(id, { environment }, actor.userId, { manager: mg, tenantId });
  return { tenantId, actor, opts, deployments, sharing, app, deploy, route, flow, flowWith, command, preview, apply, move };
}

/** Refused with `status` and `code`, and nothing written; returns the error body. */
async function refused(runner: QueryRunner, tenantId: string, run: () => Promise<unknown>, status: number, code?: string): Promise<any> {
  const before = await snapshot(runner, tenantId);
  let body: any;
  await assert.rejects(run, (error: any) => {
    body = error.getResponse();
    assert.equal(error.getStatus(), status, JSON.stringify(body));
    if (code) assert.equal(body.code, code, JSON.stringify(body));
    return true;
  });
  assert.deepEqual(await snapshot(runner, tenantId), before, `${code ?? status} wrote nothing`);
  return body;
}

/** T22: the EAI Prod moved to Test reclassifies no flow; a preview cancelled writes nothing; an environment changed since the preview: 409. */
async function eaiMovedToTest() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seedMixedEnvironments(runner);
    const s = await setup(runner, seeded.tenantId);
    const { hubProd } = seeded;
    const before = await snapshot(runner, s.tenantId);
    const seen = await s.preview(hubProd, 'test');
    assert.deepEqual(await snapshot(runner, s.tenantId), before, 'a preview, then nothing: nothing written');
    const gaps = Object.fromEntries(seen.usages.map((usage) => [usage.interface_binding_id, [usage.environment, usage.before.target_environment ?? '', usage.gap]]));
    assert.deepEqual(gaps, {
      [seeded.labProd.extract]: ['prod', 'prod', 'created'], [seeded.labProd.load]: ['prod', 'prod', 'created'],
      [seeded.labQa.extract]: ['qa', 'prod', 'changed'], [seeded.labQa.load]: ['qa', 'qa', 'changed'],
      [seeded.pharmacyQa.extract]: ['qa', 'prod', 'changed'], [seeded.pharmacyQa.load]: ['qa', 'qa', 'changed'],
    });
    const shared = seen.usages.filter((usage) => usage.shared_config_id).map((usage) => usage.interface_binding_id).sort();
    assert.deepEqual(shared, [seeded.labProd.extract, seeded.labQa.extract].sort());
    assert.deepEqual(seen.configurations.map(({ id, usage_count, environments }) => [id, usage_count, environments]),
      [[seeded.common, 2, { before: ['prod', 'prod'], after: ['prod', 'test'] }]]);
    assert.deepEqual(seen.links_to_check.map((link) => link.id), seeded.links.map(({ link }) => link).sort());
    assert.deepEqual([seen.blockers, seen.requires_confirmation, seen.deployment.environment], [[], true, { before: 'prod', after: 'test' }]);

    await refused(runner, s.tenantId, () => s.apply(hubProd, 'test'), 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    // The deployment changed environment between the preview and the confirmation.
    await runner.query(`UPDATE app_instances SET environment = 'dev' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, hubProd]);
    const changed = await refused(runner, s.tenantId, () => s.apply(hubProd, 'test', seen.fingerprint), 409, 'INTERFACE_CHANGE_PREVIEW_CHANGED');
    assert.equal(changed.preview.deployment.environment.before, 'dev', 'the new preview reads the new environment');
    await runner.query(`UPDATE app_instances SET environment = 'prod' WHERE tenant_id = $1 AND id = $2`, [s.tenantId, hubProd]);

    const sourceRef = randomUUID();
    const moved = await s.apply(hubProd, 'test', (await s.preview(hubProd, 'test')).fingerprint, sourceRef);
    assert.equal(moved.environment, 'test');
    const after = await snapshot(runner, s.tenantId);
    assert.deepEqual(after.deployments, before.deployments.map((row: { id: string }) => (row.id === hubProd ? { ...row, environment: 'test' } : row)));
    for (const part of ['instances', 'bindings', 'configurations', 'links', 'mappings']) assert.deepEqual(after[part], before[part], `${part} stay stable`);
    const history = await runner.query('SELECT table_name, action, record_id FROM audit_log WHERE tenant_id = $1 AND source_ref = $2', [s.tenantId, sourceRef]);
    assert.deepEqual(history, [{ table_name: 'app_instances', action: 'update', record_id: hubProd }]);
    // Back towards QA: the QA usages of the hub become homogeneous, the production ones keep a gap.
    const back = await s.preview(hubProd, 'qa');
    assert.deepEqual(back.usages.filter((usage) => usage.gap === 'removed').map((usage) => usage.interface_binding_id).sort(),
      [seeded.labQa.load, seeded.pharmacyQa.extract, seeded.pharmacyQa.load].sort());
  });
}

/** The public write: each form the move cannot carry is refused (409) and writes nothing. */
async function publicNewForms() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner);
    const code = 'deployment_environment_preview_required';
    // Attached in QA while the deployment is in production.
    const a = await s.route('Attached');
    const aSource = await s.deploy(a.records);
    await s.flow(a.id, 'qa', [a.extract, aSource, await s.deploy(a.hub, 'qa')]);
    await refused(runner, s.tenantId, () => s.move(aSource, 'test'), 409, code);
    // Moved into the attachment of its binding, it joins it: the binding and its flow stay as they are.
    const joining = await s.route('Joining');
    const jSource = await s.deploy(joining.records);
    const [jCell] = await s.flow(joining.id, 'qa', [joining.extract, jSource, await s.deploy(joining.hub, 'qa')]);
    const cellRow = () => runner.query('SELECT * FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [s.tenantId, jCell]);
    const held = await cellRow();
    await s.move(jSource, 'qa');
    assert.deepEqual(await cellRow(), held, 'the binding is not written');
    // The other end in another environment than the attachment and the destination.
    const b = await s.route('Apart');
    const bSource = await s.deploy(b.records);
    await s.flow(b.id, 'prod', [b.extract, bSource, await s.deploy(b.hub, 'qa')]);
    await refused(runner, s.tenantId, () => s.move(bSource, 'test'), 409, code);
    // Moved to the environment of its other end: the binding and its flow stay as they are.
    await refused(runner, s.tenantId, () => s.move(bSource, 'qa'), 409, code);
    // A binding on a shared configuration.
    const c = await s.route('Shared');
    const cSource = await s.deploy(c.records);
    const [cell] = await s.flow(c.id, 'prod', [c.extract, cSource, await s.deploy(c.hub)]);
    const promoted = await s.sharing.apply({ operation: 'promote_leg', interface_leg_id: c.extract, binding_ids: [cell] }, s.actor, s.opts);
    await refused(runner, s.tenantId, () => s.move(cSource, 'test'), 409, code);
    // A shared configuration that names the deployment, without usage.
    const definition = promoted.creates.find((item) => item.table === 'interface_shared_legs')!.id;
    const unused = await s.deploy(c.records, 'dev');
    await s.sharing.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: unused, target_instance_id: await s.deploy(c.hub, 'dev') }, s.actor, s.opts);
    await refused(runner, s.tenantId, () => s.move(unused, 'test'), 409, code);
    // Two flows of the interface in the destination, for a relay step (both ends on the deployment) that the move would carry.
    const d = await s.route('Several');
    const dHub = await s.deploy(d.hub, 'prod', 'Moved');
    await s.flow(d.id, 'prod', [d.transform, dHub, dHub]);
    await withMultipleProductions(runner, async () => {
      const hubTest = await s.deploy(d.hub, 'test'), labTest = await s.deploy(d.lab, 'test');
      await s.flow(d.id, 'test', [d.load, hubTest, labTest]);
      // With one flow there, the move carries the step into it.
      await assert.rejects(underSavepoint(runner, async () => {
        await s.move(dHub, 'test');
        throw new Error('Cancel');
      }), /Cancel/);
      await s.flow(d.id, 'test', [d.load, hubTest, labTest]);
      await refused(runner, s.tenantId, () => s.move(dHub, 'test'), 409, code);
    });
    // The same step, while its flow or the destination's flow is named or restricted to companies.
    const [north] = await runner.query(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'North', 'FR', 'Lyon') RETURNING id`, [s.tenantId]);
    for (const [title, extra, attachment] of [['Named here', { name: 'Main' }, 'prod'], ['Restricted here', { company_ids: [north.id] }, 'prod'],
      ['Named there', { name: 'Main' }, 'test'], ['Restricted there', { company_ids: [north.id] }, 'test']] as const) {
      const r = await s.route(title);
      await runner.query('INSERT INTO application_companies (tenant_id, application_id, company_id) SELECT $1, unnest($2::uuid[]), $3', [s.tenantId, [r.records, r.lab], north.id]);
      const moved = await s.deploy(r.hub, 'prod', 'Moved');
      await s.flowWith(attachment === 'prod' ? extra : {}, r.id, 'prod', [r.transform, moved, moved]);
      await s.flowWith(attachment === 'test' ? extra : {}, r.id, 'test', [r.load, await s.deploy(r.hub, 'test'), await s.deploy(r.lab, 'test')]);
      await refused(runner, s.tenantId, () => s.move(moved, 'test'), 409, code);
    }
  });
}

/** The target operation on a deployment named only by a shared configuration without usage: a confirmation, then its fingerprint. */
async function unusedConfiguration() {
  await inRolledBackTransaction(async (runner) => {
    const s = await setup(runner);
    const c = await s.route('Unused');
    const [cell] = await s.flow(c.id, 'prod', [c.extract, await s.deploy(c.records), await s.deploy(c.hub)]);
    const promoted = await s.sharing.apply({ operation: 'promote_leg', interface_leg_id: c.extract, binding_ids: [cell] }, s.actor, s.opts);
    const definition = promoted.creates.find((item) => item.table === 'interface_shared_legs')!.id;
    const unused = await s.deploy(c.records, 'dev');
    await s.sharing.apply({ operation: 'create_shared_config', shared_leg_id: definition, source_instance_id: unused, target_instance_id: await s.deploy(c.hub, 'dev') }, s.actor, s.opts);
    const [config] = await runner.query('SELECT id FROM interface_shared_configs WHERE tenant_id = $1 AND source_instance_id = $2', [s.tenantId, unused]);
    const seen = await s.preview(unused, 'test');
    assert.deepEqual([seen.usages, seen.configurations.map(({ id, usage_count, environments }) => [id, usage_count, environments]), seen.links_to_check, seen.requires_confirmation],
      [[], [[config.id, 0, { before: ['dev', 'dev'], after: ['test', 'dev'] }]], [], true]);
    await refused(runner, s.tenantId, () => s.apply(unused, 'test'), 409, 'INTERFACE_CHANGE_CONFIRMATION_REQUIRED');
    const before = await snapshot(runner, s.tenantId);
    assert.equal((await s.apply(unused, 'test', seen.fingerprint)).environment, 'test');
    const after = await snapshot(runner, s.tenantId);
    for (const part of ['instances', 'bindings', 'configurations', 'links']) assert.deepEqual(after[part], before[part], `${part} stay stable`);
  });
}

/** Rights, tenants, a malformed command, the uniqueness of deployments, a deployment without usage. */
async function rightsAndChecks() {
  await inRolledBackTransaction(async (runner) => {
    const seeded = await seedMixedEnvironments(runner);
    const s = await setup(runner, seeded.tenantId);
    const contributor = await seedPerson(runner, s.tenantId, { first: 'Bea', last: 'Lee' }, { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    for (const who of [{ ...s.actor, permissions: { applications: 'reader' as const } }, { ...s.actor, userId: contributor.id }, { ...s.actor, tenantId: randomUUID() }]) {
      await refused(runner, s.tenantId, () => s.preview(seeded.hubProd, 'test', who as typeof s.actor), 403, 'MODULE_RIGHT_REQUIRED');
    }
    await refused(runner, s.tenantId, () => s.deployments.previewEnvironmentChange({ ...s.command(seeded.hubProd, 'test'), extra: 1 }, s.actor, s.opts), 400, 'INTERFACE_COMMAND_INVALID');
    await refused(runner, s.tenantId, () => s.preview(seeded.hubProd, 'all'), 400, 'deployment_environment_invalid');
    // The uniqueness of the application's deployments, unchanged: a blocker of the preview, the same 409 on apply.
    await s.deploy(seeded.hub, 'test');
    const taken = await s.preview(seeded.hubProd, 'test');
    assert.deepEqual(taken.blockers.map((blocker) => blocker.code), ['deployment_environment_taken']);
    await refused(runner, s.tenantId, () => s.apply(seeded.hubProd, 'test', taken.fingerprint), 409, 'deployment_environment_taken');
    // Without usage nor configuration, no confirmation.
    const alone = await s.deploy(seeded.hub, 'dev');
    assert.equal((await s.preview(alone, 'sandbox')).requires_confirmation, false);
    assert.equal((await s.apply(alone, 'sandbox')).environment, 'sandbox');
    // Another tenant does not see the deployment.
    const other = await setup(runner);
    await refused(runner, other.tenantId, () => other.preview(seeded.hubProd, 'test'), 404);
    await setCurrentTenant(runner, s.tenantId);
  });
}

void runSpecs('deployment-environment-change', [
  ['T22: the EAI Prod moved to Test reclassifies no flow', eaiMovedToTest],
  ['the public write refuses each new form and writes nothing', publicNewForms],
  ['the target operation on a shared configuration without usage', unusedConfiguration],
  ['rights, tenants, command, uniqueness', rightsAndChecks],
]);
