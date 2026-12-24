import { InterfacesService } from '../services/interfaces.service';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { seedManagedDocsKnowledgeAssets } from '../../knowledge/integrated-document-seed';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { flowCodes, readFlowCodes } from '../interface-flow-values';
import { assert, inP7Tenant, refusedAsRetired, retiredCode, runP7Specs, type P7Harness } from '../../it-ops-settings/__tests__/catalog-p7.fixtures';

// Lot K2c of 26.12.1: rule P7 (maintainer, 2026-11-23) on an interface's catalog values: type,
// data category, lifecycle, a leg's trigger, pattern and format, a binding's authentication mode and
// status. A retired value is refused on an interface (or binding) that does not hold it, kept on the
// one that holds it. The interface is the record of its legs: a retired value one leg holds stays
// offered to its other legs.
// @database-spec: boots the app context through catalog-p7.fixtures, so run-ci-tests.js runs this file on a database lane.

async function testRetiredValues(harness: P7Harness) {
  const interfaces = harness.get<InterfacesService>(InterfacesService);
  const bindings = harness.get<InterfaceBindingsService>(InterfaceBindingsService);
  await inP7Tenant(harness, async ({ tenantId, runner }) => {
    const opts = { manager: runner.manager, tenantId };
    await seedManagedDocsKnowledgeAssets(runner.manager as any, tenantId);
    const app = async (name: string) => String((await runner.query(
      `INSERT INTO applications (tenant_id, name, status, lifecycle) VALUES ($1, $2, 'enabled', 'active') RETURNING id`, [tenantId, name]))[0].id);
    const source = await app('Orders');
    const target = await app('Billing');
    const instance = async (applicationId: string) => String((await runner.query(
      `INSERT INTO app_instances (tenant_id, application_id, environment, lifecycle, status) VALUES ($1, $2, 'prod', 'active', 'enabled') RETURNING id`,
      [tenantId, applicationId]))[0].id);
    const sourceInstance = await instance(source);
    const targetInstance = await instance(target);
    const base = { business_purpose: 'Invoices', data_category: 'master_data', source_application_id: source, target_application_id: target };

    await refusedAsRetired(() => interfaces.create({ ...base, name: 'i1', data_category: retiredCode('interfaceDataCategories') }, tenantId, null, opts), 'create data category');
    await refusedAsRetired(() => interfaces.create({ ...base, name: 'i1', interface_type: retiredCode('interfaceTypes') }, tenantId, null, opts), 'create interface type');
    await refusedAsRetired(() => interfaces.create({ ...base, name: 'i2', lifecycle: retiredCode('lifecycleStates') }, tenantId, null, opts), 'create lifecycle');

    const other = await interfaces.create({ ...base, name: 'other' }, tenantId, null, opts) as any;
    await refusedAsRetired(() => interfaces.update(other.id, { data_category: retiredCode('interfaceDataCategories') }, tenantId, null, opts), 'update data category');
    await refusedAsRetired(() => interfaces.update(other.id, { interface_type: retiredCode('interfaceTypes') }, tenantId, null, opts), 'update interface type');
    await refusedAsRetired(() => interfaces.update(other.id, { lifecycle: retiredCode('lifecycleStates') }, tenantId, null, opts), 'update lifecycle');
    const [otherLeg] = await runner.query(`SELECT id FROM interface_legs WHERE interface_id = $1 ORDER BY order_index LIMIT 1`, [other.id]);
    for (const [field, list] of [['trigger_type', 'interfaceTriggerTypes'], ['integration_pattern', 'interfacePatterns'], ['data_format', 'interfaceFormats']] as const) {
      await refusedAsRetired(() => interfaces.updateLegs(other.id, { items: [{ id: otherLeg.id, [field]: retiredCode(list) }] }, tenantId, null, opts), `leg ${field}`);
    }
    await refusedAsRetired(() => bindings.create(other.id, {
      interface_leg_id: otherLeg.id, source_instance_id: sourceInstance, target_instance_id: targetInstance, authentication_mode: retiredCode('interfaceAuthModes'),
    }, tenantId, null, { manager: runner.manager }), 'binding authentication mode');
    await refusedAsRetired(() => bindings.create(other.id, {
      interface_leg_id: otherLeg.id, source_instance_id: sourceInstance, target_instance_id: targetInstance, status: retiredCode('lifecycleStates'),
    }, tenantId, null, { manager: runner.manager }), 'binding status');

    // The interface, its legs and its binding that hold them keep them.
    const holder = await interfaces.create({ ...base, name: 'holder' }, tenantId, null, opts) as any;
    await runner.query(`UPDATE interfaces SET data_category = $2, lifecycle = $3, interface_type = $4 WHERE id = $1`,
      [holder.id, retiredCode('interfaceDataCategories'), retiredCode('lifecycleStates'), retiredCode('interfaceTypes')]);
    await interfaces.update(holder.id, { name: 'holder 2', interface_type: retiredCode('interfaceTypes'), data_category: retiredCode('interfaceDataCategories'), lifecycle: retiredCode('lifecycleStates') }, tenantId, null, opts);
    const legs = await runner.query(`SELECT id FROM interface_legs WHERE interface_id = $1 ORDER BY order_index`, [holder.id]);
    await runner.query(`UPDATE interface_legs SET trigger_type = $2 WHERE id = $1`, [legs[0].id, retiredCode('interfaceTriggerTypes')]);
    // Every leg of the interface may take the value one of its legs holds.
    await interfaces.updateLegs(holder.id, { items: legs.map((leg: any) => ({ id: leg.id, trigger_type: retiredCode('interfaceTriggerTypes') })) }, tenantId, null, opts);
    const triggers = await runner.query(`SELECT DISTINCT trigger_type FROM interface_legs WHERE interface_id = $1`, [holder.id]);
    assert.deepEqual(triggers.map((row: any) => row.trigger_type), [retiredCode('interfaceTriggerTypes')]);
    const binding = await bindings.create(holder.id, {
      interface_leg_id: legs[0].id, source_instance_id: sourceInstance, target_instance_id: targetInstance,
    }, tenantId, null, { manager: runner.manager }) as any;
    await runner.query(`UPDATE interface_bindings SET authentication_mode = $2, status = $3 WHERE id = $1`,
      [binding.id, retiredCode('interfaceAuthModes'), retiredCode('lifecycleStates')]);
    await bindings.update(binding.id, { authentication_mode: retiredCode('interfaceAuthModes'), status: retiredCode('lifecycleStates'), env_notes: 'Kept' }, tenantId, null, { manager: runner.manager });
    const [row] = await runner.query(`SELECT authentication_mode, status, env_notes FROM interface_bindings WHERE id = $1`, [binding.id]);
    assert.deepEqual([row.authentication_mode, row.status, row.env_notes], [retiredCode('interfaceAuthModes'), retiredCode('lifecycleStates'), 'Kept']);
    const [stored] = await runner.query(`SELECT name, interface_type, data_category, lifecycle FROM interfaces WHERE id = $1`, [holder.id]);
    assert.deepEqual([stored.name, stored.interface_type, stored.data_category, stored.lifecycle], ['holder 2', retiredCode('interfaceTypes'), retiredCode('interfaceDataCategories'), retiredCode('lifecycleStates')]);
  });
}

/** The type and the data category are optional: absent or empty is null, never ''. */
async function testOptionalValues(harness: P7Harness) {
  const interfaces = harness.get<InterfacesService>(InterfacesService);
  const settings = harness.get<ItOpsSettingsService>(ItOpsSettingsService);
  await inP7Tenant(harness, async ({ tenantId, runner }) => {
    const opts = { manager: runner.manager, tenantId };
    await seedManagedDocsKnowledgeAssets(runner.manager as any, tenantId);
    const apps = await runner.query(`INSERT INTO applications (tenant_id, name, status, lifecycle)
      VALUES ($1, 'Orders', 'enabled', 'active'), ($1, 'Billing', 'enabled', 'active') RETURNING id`, [tenantId]);
    const base = { name: 'Bare', business_purpose: 'Invoices', source_application_id: apps[0].id, target_application_id: apps[1].id };
    const values = async (id: string) => {
      const [row] = await runner.query('SELECT interface_type, data_category FROM interfaces WHERE tenant_id = $1 AND id = $2', [tenantId, id]);
      return [row.interface_type, row.data_category];
    };
    const update = (id: string, body: Record<string, unknown>) => interfaces.update(id, body, tenantId, null, opts);

    const bare = await interfaces.create(base, tenantId, null, opts) as any;
    assert.deepEqual(await values(bare.id), [null, null]);
    const blank = await interfaces.create({ ...base, name: 'Blank', interface_type: '', data_category: ' ' }, tenantId, null, opts) as any;
    assert.deepEqual(await values(blank.id), [null, null]);

    await update(bare.id, { interface_type: 'supplier', data_category: 'reporting' });
    assert.deepEqual(await values(bare.id), ['supplier', 'reporting']);
    await assert.rejects(() => update(bare.id, { interface_type: 'nonsense' }), /interface type/);

    // A type in use cannot leave the list, one that is not can.
    const { interfaceTypes } = await settings.getSettings(tenantId, { manager: runner.manager });
    const without = (code: string) => settings.updateSettings(tenantId, { interfaceTypes: interfaceTypes.filter((row) => row.code !== code) }, { manager: runner.manager });
    await assert.rejects(() => without('supplier'), (error: any) => error.getResponse().code === 'CATALOG_VALUE_IN_USE');
    assert.deepEqual((await without('regulatory')).interfaceTypes.map((row) => row.code), ['internal', 'intragroup', 'customer', 'supplier', 'bank', 'provider', 'technical', retiredCode('interfaceTypes')]);

    await update(bare.id, { interface_type: '', data_category: null });
    assert.deepEqual(await values(bare.id), [null, null]);
    assert.equal((await without('supplier')).interfaceTypes.some((row) => row.code === 'supplier'), false, 'none of the shipped types is protected');
  });
}

/** The trigger, the pattern and the format of a new interface are not set: no value of the catalog is shown as a choice. */
async function testValuesNotSet(harness: P7Harness) {
  const interfaces = harness.get<InterfacesService>(InterfacesService);
  await inP7Tenant(harness, async ({ tenantId, runner }) => {
    const opts = { manager: runner.manager, tenantId };
    await seedManagedDocsKnowledgeAssets(runner.manager as any, tenantId);
    const apps = await runner.query(`INSERT INTO applications (tenant_id, name, status, lifecycle, etl_enabled)
      VALUES ($1, 'Orders', 'enabled', 'active', false), ($1, 'Billing', 'enabled', 'active', false), ($1, 'Hub', 'enabled', 'active', true) RETURNING id`, [tenantId]);
    const [source, target, hub] = apps.map((row: any) => String(row.id));
    const base = { business_purpose: 'Invoices', source_application_id: source, target_application_id: target };
    const legs = async (id: string): Promise<any[]> => (await interfaces.listLegs(id, opts) as any).items;
    const codes = async (id: string) => {
      const [sql] = await runner.query(`SELECT ${flowCodes('integration_pattern')} AS integration_pattern, ${flowCodes('data_format')} AS data_format
        FROM interfaces i WHERE i.tenant_id = $1 AND i.id = $2`, [tenantId, id]);
      assert.deepEqual((await readFlowCodes(runner.manager, tenantId, [id])).get(id), sql, 'the list reads the codes its filter reads');
      return [sql.integration_pattern, sql.data_format];
    };

    const direct = await interfaces.create({ ...base, name: 'Direct' }, tenantId, null, opts) as any;
    const relayed = await interfaces.create({ ...base, name: 'Relayed', integration_route_type: 'via_middleware', middleware_application_ids: [hub] }, tenantId, null, opts) as any;
    for (const [id, types] of [[direct.id, ['direct']], [relayed.id, ['extract', 'transform', 'load']]] as const) {
      const rows = await legs(id);
      assert.deepEqual(rows.map((leg) => leg.leg_type), types);
      assert.ok(rows.every((leg) => leg.trigger_type === null && leg.integration_pattern === null && leg.data_format === null), 'nothing is chosen for the person');
      assert.deepEqual(await codes(id), [[], []]);
    }

    const [leg] = await legs(direct.id);
    const set = (values: Record<string, unknown>) => interfaces.updateLegs(direct.id, { items: [{ id: leg.id, ...values }] }, tenantId, null, opts);
    await set({ integration_pattern: 'etl_batch', data_format: 'csv' });
    assert.deepEqual(await codes(direct.id), [['etl_batch'], ['csv']]);

    // What an instance runs with comes before the value of its leg.
    const deployments = await Promise.all([source, target].map(async (application) => String((await runner.query(
      `INSERT INTO app_instances (tenant_id, application_id, environment, lifecycle, status) VALUES ($1, $2, 'prod', 'active', 'enabled') RETURNING id`,
      [tenantId, application]))[0].id)));
    const [instance] = await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      VALUES ($1, $2, 'prod', 'active') RETURNING id`, [tenantId, direct.id]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, source_instance_id, target_instance_id,
        environment, status, integration_pattern, produced_format) VALUES ($1, $2, $3, $4, $5, $6, 'prod', 'active', 'scheduled_job', 'xml')`,
    [tenantId, direct.id, instance.id, leg.id, ...deployments]);
    assert.deepEqual(await codes(direct.id), [['scheduled_job'], ['xml']]);

    // An empty value takes the choice back.
    await runner.query('UPDATE interface_bindings SET integration_pattern = NULL, produced_format = NULL WHERE tenant_id = $1 AND interface_id = $2', [tenantId, direct.id]);
    await set({ integration_pattern: null, data_format: '' });
    assert.deepEqual(await codes(direct.id), [[], []]);
    await assert.rejects(() => set({ trigger_type: 'nonsense' }), /trigger type/);
  });
}

runP7Specs('interface-catalog-values.integration.spec.ts', [['values not set', testValuesNotSet], ['retired values', testRetiredValues], ['optional values', testOptionalValues]]).catch((error) => {
  console.error(error);
  process.exit(1);
});
