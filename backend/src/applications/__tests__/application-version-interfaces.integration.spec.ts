// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { classifyInterfaceFile } from '../../interface-files/interface-file-classify';
import { readInterfaceFileState } from '../../interface-files/interface-file-import';
import { seedRoute, services } from '../../interfaces/__tests__/interface-instance.fixtures';
import { giveJob, type JobSeed } from '../../interfaces/__tests__/interface-jobs.fixtures';
import { versionServices } from './application-version.fixtures';
import { seedConnection, seedConnectionLink, seedTenant, setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { assert, inRolledBackTransaction, runSpecs } from '../../spend/__tests__/round-inputs.fixtures';

/** A refusal of the request (4xx), raised before the version is kept. */
const refused = (error: any) => error.getStatus?.() >= 400 && error.getStatus?.() < 500;

type Ends = { interface_leg_id: string; source_instance_id: string; target_instance_id: string };

/** The interface of `seedRoute` (Source → Hub → Target, Hub in prod and QA) and the writers of its flows. */
async function setup(runner: QueryRunner, tag: string) {
  const tenantId = await seedTenant(runner, tag);
  const route = await seedRoute(runner, tenantId);
  const manager = runner.manager;
  const opts = { manager, tenantId };
  const query = (sql: string, ...args: unknown[]) => manager.query(sql, [tenantId, ...args]);
  const { lifecycle, instances } = versionServices(manager);
  const person = await seedPerson(runner, tenantId, { first: 'Ada', last: tag }, { applications: 'member', infrastructure: 'reader' });
  const actor = { tenantId, userId: person.id, permissions: { applications: 'member' as const, infrastructure: 'reader' as const }, isAdmin: false };
  const [apps] = await query(
    `SELECT i.source_application_id AS source, i.target_application_id AS target, d.application_id AS hub
       FROM interfaces i JOIN app_instances d ON d.tenant_id = i.tenant_id AND d.id = $3 WHERE i.tenant_id = $1 AND i.id = $2`,
    route.id, route.load.source_instance_id);
  const { bindings, crud } = services(manager);
  /** A binding through the route that predates the flows: one flow per attachment. */
  const legacy = async (ends: Ends, values: object = {}, job?: JobSeed) => {
    const flow = await bindings.create(route.id, { ...ends, ...values }, tenantId, null, opts);
    if (job) await giveJob(runner, tenantId, flow.id, job);
    return flow;
  };
  /** The jobs of an interface: the flow's environment and status, the job's name, place and notes. */
  const jobs = (interfaceId: string) => query(
    `SELECT b.environment, b.status, j.name, j.runner_instance_id AS place, j.notes FROM interface_bindings b
       LEFT JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id
       LEFT JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
      WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY b.environment, j.name`, interfaceId);
  /** A flow through the instance command, confirmed with its own preview. */
  const flow = async (environment: string, name: string, cells: Ends[], company_ids?: string[]) => {
    const command = { operation: 'create_instance', interface_id: route.id, environment, name, bindings: cells, ...(company_ids ? { company_ids } : {}) };
    const preview = await instances.preview(command, actor, { manager });
    assert.deepEqual(preview.blockers, [], name);
    return (await instances.apply(command, actor, { manager, fingerprint: preview.fingerprint }))!;
  };
  /** A new version of `app` with its deployments and the route's bindings; returns the copied interface (`ids`: every copy). */
  const editing = { ...opts, usageReader: actor };
  const version = async (app: string, name: string, extra: { interfaceIds?: readonly string[]; [flag: string]: unknown } = {}) => {
    const interfaceIds = [...(extra.interfaceIds ?? [route.id])];
    const selected = interfaceIds.map((id) => id.toLowerCase());
    const shown = new Map((await lifecycle.getInterfacesForMigration(app, editing)).map((row) => [row.id, row.fingerprint]));
    const interfaceVersions = Object.fromEntries(selected.map((id) => [id, shown.get(id) ?? '']));
    const created = await lifecycle.createVersion(app,
      { name, copyInstances: true, copyBindings: true, ...extra, interfaceIds, interfaceVersions }, actor.userId, editing);
    const copies: Array<{ id: string }> = await query(
      `SELECT i.id FROM interfaces i WHERE i.tenant_id = $1 AND i.id <> $3 AND (i.source_application_id = $2 OR i.target_application_id = $2
          OR EXISTS (SELECT 1 FROM interface_middleware_applications m WHERE m.tenant_id = i.tenant_id AND m.interface_id = i.id AND m.application_id = $2))`,
      created.id, route.id);
    const deployments: Array<{ id: string; environment: string }> = await query(
      'SELECT id, environment FROM app_instances WHERE tenant_id = $1 AND application_id = $2', created.id);
    return {
      app: created.id, id: copies[0]?.id, ids: copies.map((row) => row.id),
      deployment: (environment: string) => deployments.find((row) => row.environment === environment)!.id,
    };
  };
  /** Each flow of an interface: attachment, name, lifecycle, own companies and cells (`leg source target`). */
  const flows = (interfaceId: string) => query(
    `SELECT p.environment, p.name, p.lifecycle,
            ARRAY(SELECT c.company_id::text FROM interface_instance_companies c
                   WHERE c.tenant_id = p.tenant_id AND c.interface_instance_id = p.id ORDER BY 1) AS companies,
            ARRAY(SELECT l.leg_type || ' ' || b.source_instance_id || ' ' || b.target_instance_id
                    FROM interface_bindings b JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
                   WHERE b.tenant_id = p.tenant_id AND b.interface_instance_id = p.id ORDER BY 1) AS cells
       FROM interface_instances p WHERE p.tenant_id = $1 AND p.interface_id = $2
      ORDER BY p.environment, p.name`, interfaceId);
  const cell = (leg: string, ends: Ends) => `${leg} ${ends.source_instance_id} ${ends.target_instance_id}`;
  /** A copy of the route with its bindings, confirmed with its own preview. */
  const duplicate = async () => {
    const copy = { manager, usageReader: actor, copyBindings: true };
    return crud.duplicate(route.id, tenantId, actor.userId, { ...copy, fingerprint: (await crud.previewCopy(route.id, copy)).fingerprint });
  };
  return { tenantId, actor, route, manager, opts, query, apps, legacy, flow, version, duplicate, flows, jobs, cell, crud, lifecycle };
}

/** Today's shape (one flow per attachment): the rows and values the version wrote before. */
async function todayShape() {
  await inRolledBackTransaction(async (runner) => {
    const { route, query, apps, legacy, version, flows, cell } = await setup(runner, 'today');
    const hub = route.extract.target_instance_id;
    await legacy(route.extract, { status: 'active' }, { name: 'Pull', notes: 'Prod notes', runner_instance_id: hub, source_addresses: '/out', trigger_details: 'Daily' });
    await legacy(route.load, {}, { name: 'Push', source_addresses: 'sftp://hub' });
    await legacy(route.qaLoad);
    const history = () => query(
      `SELECT count(*)::int AS n FROM audit_log WHERE tenant_id = $1 AND table_name IN ('interface_legs', 'interface_bindings', 'interface_instances')`);
    const held = await history();
    const copy = await version(apps.hub, 'Hub 2');
    const prod = copy.deployment('prod'), qa = copy.deployment('qa');
    assert.deepEqual(await flows(copy.id), [
      { environment: 'prod', name: null, lifecycle: 'proposed', companies: [], cells: [
        cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
      { environment: 'qa', name: null, lifecycle: 'proposed', companies: [], cells: [cell('load', { ...route.qaLoad, source_instance_id: qa })] },
    ]);
    const legs = (id: string) => query(
      `SELECT leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, job_name, order_index
         FROM interface_legs WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index`, id);
    assert.deepEqual(await legs(copy.id), await legs(route.id));
    assert.deepEqual(await query(
      `SELECT a.source_application_id AS source, b.target_application_id AS target, b.sources_confirmed
         FROM interface_leg_contributions c
         JOIN interface_legs a ON a.tenant_id = c.tenant_id AND a.interface_id = c.interface_id AND a.id = c.input_leg_id
         JOIN interface_legs b ON b.tenant_id = c.tenant_id AND b.interface_id = c.interface_id AND b.id = c.output_leg_id
        WHERE c.tenant_id = $1 AND c.interface_id = $2`, copy.id),
    [{ source: apps.source, target: apps.target, sources_confirmed: true }]);
    // The copy starts as proposed. A job at the versioned deployment has its twin at the new one, with the same values; any other job is shared.
    const read = (id: string) => query(`SELECT l.leg_type, b.status, j.id, j.name, j.runner_instance_id AS place, j.source_addresses, j.trigger_details, j.notes
       FROM interface_binding_jobs c JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
       JOIN interface_bindings b ON b.tenant_id = c.tenant_id AND b.id = c.binding_id
       JOIN interface_legs l ON l.tenant_id = b.tenant_id AND l.id = b.interface_leg_id
      WHERE c.tenant_id = $1 AND c.interface_id = $2 ORDER BY l.leg_type`, id);
    const [original, kept] = [await read(route.id), await read(copy.id)];
    assert.deepEqual(original.map((row: any) => row.status), ['active', 'proposed'], 'the original keeps its own status');
    assert.notEqual(kept[0].id, original[0].id);
    assert.deepEqual(kept, [{ ...original[0], id: kept[0].id, status: 'proposed', place: prod }, original[1]]);
    // The version writes one history entry for the route of the copy, none for its bindings or flows.
    assert.deepEqual(await history(), [{ n: held[0].n + 1 }]);
    assert.deepEqual(await query(
      `SELECT table_name, action FROM audit_log WHERE tenant_id = $1 AND record_id = $2 AND table_name IN ('interface_legs', 'interface_bindings', 'interface_instances')`,
      copy.id), [{ table_name: 'interface_legs', action: 'create' }]);
  });
}

/** The legs and the bindings are copied with their values; the mapping rules follow the copied legs. */
async function legsAndMappings() {
  await inRolledBackTransaction(async (runner) => {
    const { route, query, apps, legacy, version, flows, jobs, cell } = await setup(runner, 'mappings');
    await legacy(route.extract, { status: 'active' }, { notes: 'Prod notes' });
    await legacy(route.load);
    await query("UPDATE interface_legs SET job_name = 'Nightly' WHERE tenant_id = $1 AND id = $2", route.extract.interface_leg_id);
    const [{ id: set }] = await query(
      "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, 'Default', true) RETURNING id", route.id);
    await query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, order_index, applies_to_leg_id)
       VALUES ($1, $2, $3, 'Extract only', 0, $4), ($1, $2, $3, 'Every leg', 1, NULL)`, route.id, set, route.extract.interface_leg_id);
    await query(`UPDATE interface_mapping_rules SET source_bindings = '[{"path":"a"}]', target_bindings = '[{"path":"b"}]'
      WHERE tenant_id = $1 AND interface_id = $2 AND applies_to_leg_id IS NOT NULL`, route.id);
    await query(`INSERT INTO interface_mapping_fields (tenant_id, interface_id, rule_id, side, position, leg_id, leg_type)
      SELECT r.tenant_id, r.interface_id, r.id, x.side, 0, l.id, l.leg_type FROM interface_mapping_rules r
      JOIN interface_legs l ON l.tenant_id = r.tenant_id AND l.interface_id = r.interface_id
      JOIN (VALUES ('extract','source'), ('load','target'), ('load','place')) x(kind,side) ON l.leg_type = x.kind
      WHERE r.tenant_id = $1 AND r.interface_id = $2 AND r.applies_to_leg_id IS NOT NULL`, route.id);
    const copy = await version(apps.hub, 'Hub 2');
    const [leg] = await query(
      `SELECT id, trigger_type, integration_pattern, data_format, job_name FROM interface_legs
        WHERE tenant_id = $1 AND interface_id = $2 AND leg_type = 'extract'`, copy.id);
    assert.deepEqual(leg, { id: leg.id, trigger_type: 'schedule', integration_pattern: 'batch', data_format: 'json', job_name: 'Nightly' });
    assert.deepEqual((await jobs(copy.id)).map((row: any) => [row.status, row.notes]), [['proposed', 'Prod notes'], ['proposed', null]]);
    const prod = copy.deployment('prod');
    assert.deepEqual((await flows(copy.id)).map((row: any) => row.cells), [
      [cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort()]);
    // The mapping rules follow the copied legs.
    assert.deepEqual(await query(`SELECT f.side, l.leg_type FROM interface_mapping_fields f
      JOIN interface_legs l ON l.tenant_id = f.tenant_id AND l.interface_id = f.interface_id AND l.id = f.leg_id
      WHERE f.tenant_id = $1 AND f.interface_id = $2 ORDER BY f.side`, copy.id),
    [{ side: 'place', leg_type: 'load' }, { side: 'source', leg_type: 'extract' }, { side: 'target', leg_type: 'load' }]);
    assert.deepEqual(await query(
      'SELECT title, applies_to_leg_id FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 ORDER BY order_index', copy.id),
    [{ title: 'Extract only', applies_to_leg_id: leg.id }, { title: 'Every leg', applies_to_leg_id: null }]);
  });
}

/** Two flows of one attachment stay two flows, with their names; another space is left alone. */
async function twoFlowsOneAttachment() {
  await inRolledBackTransaction(async (runner) => {
    {
      const other = await setup(runner, 'other');
      await other.flow('prod', 'Elsewhere', [other.route.extract]);
      const otherRows = () => other.query(
        `SELECT (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces,
                (SELECT count(*) FROM interface_instances WHERE tenant_id = $1)::int AS flows,
                (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1)::int AS bindings`);
      const held = await otherRows();

      const { route, apps, flow, version, flows, cell } = await setup(runner, 'two');
      await flow('prod', 'North', [route.extract, route.load]);
      await flow('prod', 'South', [route.extract]);
      await flow('qa', 'Group', [route.qaExtract]);
      const copy = await version(apps.hub, 'Hub 2');
      const prod = copy.deployment('prod'), qa = copy.deployment('qa');
      assert.deepEqual(await flows(copy.id), [
        { environment: 'prod', name: 'North', lifecycle: 'proposed', companies: [], cells: [
          cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
        { environment: 'prod', name: 'South', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...route.extract, target_instance_id: prod })] },
        { environment: 'qa', name: 'Group', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...route.qaExtract, target_instance_id: qa })] },
      ]);
      await setCurrentTenant(runner, other.tenantId);
      assert.deepEqual(await otherRows(), held, 'the other space is untouched');
    }
  });
}

/** A flow attached to QA that reads its source in Prod: each side keeps its own deployment, mapped by id. */
async function betweenEnvironments() {
  await inRolledBackTransaction(async (runner) => {
    const { route, apps, flow, version, flows, cell } = await setup(runner, 'cross');
    const across = { ...route.qaExtract, source_instance_id: route.extract.source_instance_id };
    await flow('qa', 'Lab', [across]);
    const hub = await version(apps.hub, 'Hub 2');
    assert.deepEqual(await flows(hub.id), [
      { environment: 'qa', name: 'Lab', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...across, target_instance_id: hub.deployment('qa') })] }]);
    const source = await version(apps.source, 'Source 2');
    assert.deepEqual(await flows(source.id), [
      { environment: 'qa', name: 'Lab', lifecycle: 'proposed', companies: [], cells: [cell('extract', { ...across, source_instance_id: source.deployment('prod') })] }],
    'the source side is found in Prod, the flow stays attached to QA');
  });
}

/** A flow's own companies follow the companies the copied interface keeps; a flow left with none is not copied. */
async function flowCompanies() {
  await inRolledBackTransaction(async (runner) => {
    {
      const { route, query, apps, flow, version, flows, cell } = await setup(runner, 'companies');
      const company = async (name: string) => (await query(
        "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id::text", name))[0].id as string;
      const a = await company('Armor'), b = await company('Breizh');
      const serve = async (app: string, deployment: string, companies: string[]) => {
        for (const id of companies) {
          await query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', app, id);
          await query('INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)', app, deployment, id);
        }
      };
      await serve(apps.source, route.extract.source_instance_id, [a, b]);
      await serve(apps.target, route.load.target_instance_id, [b]);
      await query('INSERT INTO interface_companies (tenant_id, interface_id, company_id) SELECT $1, $2, unnest($3::uuid[])', route.id, [a, b]);
      await flow('prod', 'North', [route.extract], [a]);
      await flow('prod', 'South', [route.extract, route.load], [a, b].sort());

      const kept = await version(apps.source, 'Source 2');
      const extract = cell('extract', { ...route.extract, source_instance_id: kept.deployment('prod') });
      // Each instance keeps its deployments: the load of South stays on the target's deployment.
      assert.deepEqual((await flows(kept.id)).map((row: any) => [row.name, row.companies, row.cells]), [
        ['North', [a], [extract]], ['South', [a, b].sort(), [extract, cell('load', route.load)].sort()]]);
      // Without the companies of the application, the copy is used by those of the departments copied, Breizh alone:
      // it cannot keep Armor, and the answer says to copy the companies.
      await query(`WITH d AS (INSERT INTO departments (tenant_id, company_id, name) VALUES ($1, $3, 'Sales') RETURNING id)
        INSERT INTO application_departments (tenant_id, application_id, department_id) SELECT $1, $2, id FROM d`, apps.source, b);
      const needsCompanies = (error: any) => error.getResponse?.().code === 'interface_copy_needs_companies';
      await assert.rejects(version(apps.source, 'Source 3', { copyCompanies: false, copyDepartments: true }), needsCompanies);
      // The same holds for an instance restricted to Armor on an interface that has no restriction of its own.
      await query('DELETE FROM interface_companies WHERE tenant_id = $1 AND interface_id = $2', route.id);
      await assert.rejects(version(apps.source, 'Source 4', { copyCompanies: false, copyDepartments: true }), needsCompanies);
      assert.deepEqual(await query("SELECT name FROM applications WHERE tenant_id = $1 AND name IN ('Source 3', 'Source 4')"), []);
    }
  });
}

/** The number of statements does not grow with the number of flows. */
async function statementsPerFlow() {
  const statements = async (count: number) => {
    let n = 0;
    await inRolledBackTransaction(async (runner) => {
      {
        const { route, apps, flow, version, flows, query: seedQuery } = await setup(runner, `count-${count}`);
        const origins = await seedQuery(`INSERT INTO app_instances (tenant_id, application_id, environment, name)
          SELECT $1, $2, 'prod', 'Origin ' || n FROM generate_series(1, $3) n RETURNING id`, apps.source, count);
        for (const [index, origin] of origins.entries()) await flow('prod', `Flow ${index}`, [{ ...route.extract, source_instance_id: origin.id }]);
        const query = runner.query.bind(runner);
        runner.query = ((...args: Parameters<QueryRunner['query']>) => { n++; return query(...args); }) as QueryRunner['query'];
        try {
          const copy = await version(apps.hub, 'Hub 2');
          runner.query = query;
          assert.equal((await flows(copy.id)).length, count);
        } finally {
          runner.query = query;
        }
      }
    });
    return n;
  };
  assert.equal(await statements(30), await statements(1));
}

/** The flows the version wrote before for the route's Prod extract and load and QA load (`todayShape`). */
function todayFlows(route: Awaited<ReturnType<typeof setup>>['route'], copy: { deployment: (environment: string) => string }, cell: (leg: string, ends: Ends) => string, qa = true) {
  const prod = copy.deployment('prod');
  return [
    { environment: 'prod', name: null, lifecycle: 'proposed', companies: [], cells: [
      cell('extract', { ...route.extract, target_instance_id: prod }), cell('load', { ...route.load, source_instance_id: prod })].sort() },
    ...(qa ? [{ environment: 'qa', name: null, lifecycle: 'proposed', companies: [], cells: [cell('load', { ...route.qaLoad, source_instance_id: copy.deployment('qa') })] }] : []),
  ];
}

/** An interface named twice, then twice in two cases: two copies each time, as before, each with its own flows. */
async function sameInterfaceTwice() {
  await inRolledBackTransaction(async (runner) => {
    const { route, apps, legacy, version, flows, cell } = await setup(runner, 'twice');
    await legacy(route.extract);
    await legacy(route.load);
    for (const [name, interfaceIds] of [['Hub 2', [route.id, route.id]], ['Hub 3', [route.id, route.id.toUpperCase()]]] as const) {
      const copy = await version(apps.hub, name, { interfaceIds });
      assert.equal(copy.ids.length, 2, name);
      for (const id of copy.ids) assert.deepEqual(await flows(id), todayFlows(route, copy, cell, false), name);
    }
  });
}

/** The legs, bindings and flows of the copied interfaces are read once for all of them. */
async function readsPerInterface() {
  const reads = async (count: number) => {
    let n = 0;
    await inRolledBackTransaction(async (runner) => {
      const { route, apps, legacy, version, duplicate } = await setup(runner, `reads-${count}`);
      await legacy(route.extract);
      await legacy(route.load);
      const interfaceIds = [route.id];
      for (let i = 1; i < count; i++) interfaceIds.push((await duplicate()).id);
      const query = runner.query.bind(runner);
      runner.query = ((sql: string, ...rest: unknown[]) => {
        if (/\bFROM interface_(legs|bindings|instances)\b/.test(sql) && !/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) n++;
        return (query as (...args: unknown[]) => Promise<unknown>)(sql, ...rest);
      }) as QueryRunner['query'];
      try {
        assert.equal((await version(apps.hub, 'Hub 2', { interfaceIds })).ids.length, count);
      } finally {
        runner.query = query;
      }
    });
    return n;
  };
  const one = await reads(1);
  assert.ok(one > 0, 'the reads are counted');
  assert.equal(await reads(5), one);
}

/** A version asked from another space reads and writes nothing of this one. */
async function anotherSpace() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, route, query, apps, legacy, lifecycle, manager } = await setup(runner, 'space');
    await legacy(route.extract);
    const rows = () => query(
      `SELECT (SELECT count(*) FROM applications WHERE tenant_id = $1)::int AS applications,
              (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces,
              (SELECT count(*) FROM interface_instances WHERE tenant_id = $1)::int AS flows,
              (SELECT count(*) FROM interface_bindings WHERE tenant_id = $1)::int AS bindings`);
    const held = await rows();
    const other = await seedTenant(runner, 'space-other');
    await assert.rejects(
      () => lifecycle.createVersion(apps.hub, { name: 'Hub 2', copyInstances: true, copyBindings: true, interfaceIds: [route.id] }, null, { manager, tenantId: other }),
      (error: any) => error.getStatus?.() === 404,
    );
    assert.deepEqual(await manager.query(
      `SELECT (SELECT count(*) FROM applications WHERE tenant_id = $1)::int AS applications,
              (SELECT count(*) FROM interfaces WHERE tenant_id = $1)::int AS interfaces`, [other]), [{ applications: 0, interfaces: 0 }]);
    await setCurrentTenant(runner, tenantId);
    assert.deepEqual(await rows(), held);
  });
}

/** A version of two of three interfaces: each copy with its values, its rules and its network links; the originals do not move. */
async function severalInterfaces() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, route, legacy, flow, query, apps, version, duplicate, flows, jobs } = await setup(runner, 'selection');
    const prod = await legacy(route.extract, {}, { name: 'Nightly', notes: 'Prod only', runner_instance_id: route.extract.target_instance_id });
    await flow('qa', 'Lab', [route.extract]);
    const connection = await seedConnection(runner, tenantId, 'Primary');
    await seedConnectionLink(runner, tenantId, connection, { interface_binding_id: prod.id });
    const [second, excluded] = [(await duplicate()).id, (await duplicate()).id];
    const readOriginals = () => query(
      `SELECT b.*, p.name, ARRAY(SELECT c.job_id::text FROM interface_binding_jobs c WHERE c.tenant_id = b.tenant_id AND c.binding_id = b.id) AS jobs
       FROM interface_bindings b
       JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
       WHERE b.tenant_id = $1 AND b.interface_id = ANY($2::uuid[]) ORDER BY b.id`, [route.id, second, excluded]);
    const linksOf = (ids: string[]) => query(
      `SELECT x.connection_id, b.environment FROM interface_connection_links x
         JOIN interface_bindings b ON b.tenant_id = x.tenant_id AND b.id = x.interface_binding_id
        WHERE x.tenant_id = $1 AND b.interface_id = ANY($2::uuid[])`, ids);
    const before = await readOriginals();
    assert.equal(before.length, 6);
    const [{ id: set }] = await query(
      "INSERT INTO interface_mapping_sets (tenant_id, interface_id, name, is_default) VALUES ($1, $2, 'Default', true) RETURNING id", route.id);
    await query(
      `INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, order_index, applies_to_leg_id)
       VALUES ($1, $2, $3, 'Extract only', 0, $4), ($1, $2, $3, 'Every leg', 1, NULL)`, route.id, set, route.extract.interface_leg_id);

    for (const [app, name] of [[apps.hub, 'Hub 2'], [apps.source, 'Source 2']]) {
      const copy = await version(app.toUpperCase(), name, { interfaceIds: [route.id, second] });
      assert.equal(copy.ids.length, 2);
      const source = app === apps.hub ? route.extract.source_instance_id : copy.deployment('prod');
      const target = app === apps.hub ? copy.deployment('prod') : route.extract.target_instance_id;
      for (const id of copy.ids) {
        assert.deepEqual((await flows(id)).map((row: any) => [row.environment, row.name, row.cells]), [
          ['prod', null, [`extract ${source} ${target}`]], ['qa', 'Lab', [`extract ${source} ${target}`]],
        ]);
      }
      for (const id of copy.ids) {
        assert.deepEqual(await jobs(id), [
          { environment: 'prod', status: 'proposed', name: 'Nightly', notes: 'Prod only', place: target },
          { environment: 'qa', status: 'proposed', name: null, notes: null, place: null },
        ]);
      }
      const [{ n }] = await query(`SELECT count(DISTINCT job_id)::int AS n FROM interface_binding_jobs WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])`, copy.ids);
      assert.equal(n, 1, 'the copies made together share one job');
      assert.deepEqual(await linksOf(copy.ids), Array(2).fill({ connection_id: connection, environment: 'prod' }), 'each copy has its own link');
      assert.deepEqual(await query(
        `SELECT r.title, l.leg_type FROM interface_mapping_rules r
         LEFT JOIN interface_legs l ON l.tenant_id = r.tenant_id AND l.interface_id = r.interface_id AND l.id = r.applies_to_leg_id
         WHERE r.tenant_id = $1 AND r.interface_id = ANY($2::uuid[]) ORDER BY r.order_index`, copy.ids),
      [{ title: 'Extract only', leg_type: 'extract' }, { title: 'Every leg', leg_type: null }]);
      const history = await query(
        `SELECT table_name, record_id, after_json->>'id' AS saved_id FROM audit_log
          WHERE tenant_id = $1 AND action = 'create' AND source_ref = $2
            AND table_name IN ('interfaces', 'interface_legs', 'interface_bindings', 'interface_instances')
          ORDER BY record_id, table_name COLLATE "C"`, copy.app);
      assert.deepEqual(history, [...copy.ids].sort().flatMap((id) => [
        { table_name: 'interface_legs', record_id: id, saved_id: null }, { table_name: 'interfaces', record_id: id, saved_id: id },
      ]), 'each created interface and its route, never the originals, the excluded interface or private children');
      assert.deepEqual(await readOriginals(), before);
    }
    // Without the bindings, a version writes no link.
    const { ids: bare } = await version(apps.hub, 'Hub 3', { copyBindings: false });
    assert.deepEqual(await linksOf(bare), []);
    assert.deepEqual(await linksOf([route.id, second, excluded]), Array(3).fill({ connection_id: connection, environment: 'prod' }));
  });
}

async function receivingEnd() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, route, apps, query, flow, version } = await setup(runner, 'receiving');
    const { source_instance_id: hub, target_instance_id: target } = route.load;
    for (const [name, place] of [['One', route.extract.source_instance_id], ['Two', hub], ['Three', target]]) {
      const { id } = await flow('prod', name, [route.load]);
      const [{ id: cell }] = await query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_instance_id = $2', id);
      await giveJob(runner, tenantId, cell, { name, runner_instance_id: place });
    }
    const copy = await version(apps.target, 'Target 2');
    assert.deepEqual(await query(
      `SELECT p.name, b.target_instance_id AS target, j.name AS job, j.runner_instance_id AS place FROM interface_bindings b
         JOIN interface_instances p ON p.tenant_id = b.tenant_id AND p.id = b.interface_instance_id
         JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id
         JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id
        WHERE b.tenant_id = $1 AND b.interface_id = $2 ORDER BY p.name`, copy.id),
    [['One', route.extract.source_instance_id], ['Three', copy.deployment('prod')], ['Two', hub]]
      .map(([name, place]) => ({ name, target: copy.deployment('prod'), job: name, place })),
    'three flows of one pair of deployments remain distinct');
  });
}

async function rollback() {
  await inRolledBackTransaction(async (runner) => {
    const { route, apps, query, legacy, version, lifecycle } = await setup(runner, 'rollback');
    await legacy(route.extract);
    const interfaces = () => query('SELECT id FROM interfaces WHERE tenant_id = $1');
    const held = await interfaces();
    const check = async () => {
      assert.deepEqual(await interfaces(), held);
      assert.deepEqual(await query("SELECT id FROM applications WHERE tenant_id = $1 AND name = 'Hub 2'"), []);
    };
    const copyInstances = lifecycle['copyInstancesInternal'].bind(lifecycle);
    lifecycle['copyInstancesInternal'] = async () => new Map();
    await assert.rejects(() => version(apps.hub, 'Hub 2'), refused);
    lifecycle['copyInstancesInternal'] = copyInstances;
    await check();

    const send = runner.query.bind(runner);
    // Simulate the effective reader seeing a historical deployment with no application.
    runner.query = (async (sql: string, ...rest: unknown[]) => {
      const result = await (send as (...args: unknown[]) => Promise<unknown>)(sql, ...rest);
      if (sql.includes('s.application_id, s.environment FROM app_instances s') && Array.isArray(result)) {
        return result.filter((item) => item.id !== route.extract.target_instance_id);
      }
      return result;
    }) as QueryRunner['query'];
    try {
      await assert.rejects(() => version(apps.hub, 'Hub 2'), refused);
    } finally { runner.query = send; }
    await check();

    runner.query = ((sql: string, ...rest: unknown[]) => {
      if (/^INSERT INTO "interface_bindings"/.test(sql)) throw new Error('Cancel after cloning');
      return (send as (...args: unknown[]) => Promise<unknown>)(sql, ...rest);
    }) as QueryRunner['query'];
    try {
      await assert.rejects(() => version(apps.hub, 'Hub 2'), /Cancel after cloning/);
    } finally { runner.query = send; }
    await check();

  });
}

async function staleSelection() {
  await inRolledBackTransaction(async (runner) => {
    const { apps, route, query, legacy, version, opts, lifecycle } = await setup(runner, 'stale');
    const [tool] = await query("INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, 'Tool', true) RETURNING id");
    const [place] = await query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", tool.id);
    await assert.rejects(() => version(tool.id, 'Tool 2'), refused, 'unrelated selection');
    await legacy(route.extract, {}, { runner_instance_id: place.id });
    const candidates = await lifecycle.getInterfacesForMigration(tool.id, opts);
    assert.deepEqual(candidates.map((row: { id: string }) => row.id), [route.id], 'the wizard finds an application by the job it runs');
    const copy = await version(tool.id, 'Tool 2');
    assert.deepEqual(await query(`SELECT c.interface_id = $3 AS original FROM interface_binding_jobs c
      JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id WHERE c.tenant_id = $1 AND j.runner_instance_id = $2`, copy.deployment('prod'), route.id),
      [{ original: false }], 'the copy of the interface runs on the new version');

    await query('DELETE FROM interface_middleware_applications WHERE tenant_id = $1 AND interface_id = $2', route.id);
    await assert.rejects(() => version(apps.hub, 'Hub 2'), refused, 'the middleware left the route');
    assert.deepEqual(await query("SELECT id FROM applications WHERE tenant_id = $1 AND name = 'Hub 2'"), []);
  });
}

async function naturalKeys() {
  await inRolledBackTransaction(async (runner) => {
    const { actor, apps, route, query, legacy, version, manager } = await setup(runner, 'names');
    await query("UPDATE interfaces SET interface_id = 'ORD' WHERE tenant_id = $1 AND id = $2", route.id);
    await legacy(route.extract);
    const copy = await version(apps.hub, 'Hub 2', { interfaceIds: [route.id, route.id] });
    const interfaces = await query(
      `SELECT i.id, i.name, i.interface_id, s.sequential_id AS source_application, t.sequential_id AS target_application
         FROM interfaces i JOIN applications s ON s.tenant_id = i.tenant_id AND s.id = i.source_application_id
         JOIN applications t ON t.tenant_id = i.tenant_id AND t.id = i.target_application_id
        WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[]) ORDER BY i.name`, copy.ids);
    assert.deepEqual(interfaces.map((row: any) => row.interface_id), ['ORD (via Hub 2)', 'ORD (via Hub 2) (2)']);
    const data: Array<{ id: string } & Record<string, string>> = interfaces.map(({ id, interface_id, ...row }: any) => ({ id, row_type: 'interface', ...row }));
    const rows = data.map(({ id, ...cells }, index) => ({ line: index + 2, cells, amounts: {}, dates: {}, errors: [] }));
    const classified = classifyInterfaceFile(rows, await readInterfaceFileState(manager, actor, rows));
    assert.deepEqual(classified.map((row) => [row.handle, row.outcome]), data.map(({ id }) => [id, 'unchanged']));
  });
}

/** The suffix of a copy is in the language of the person who creates the version, and the names taken are read in every language. */
async function suffixLanguage() {
  await inRolledBackTransaction(async (runner) => {
    const { actor, apps, route, query, version } = await setup(runner, 'language');
    await query("UPDATE interfaces SET name = 'Orders', interface_id = 'ORD' WHERE tenant_id = $1 AND id = $2", route.id);
    // One name taken in several languages by another person's copy, one of them written with other spaces.
    for (const name of ['Orders (new version)', 'Orders (nouvelle version)', 'Orders  (nueva  versión)', 'Orders (über Relay 2)']) {
      await query(`INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
        VALUES ($1, $3, 'Copy', $2, $2, 'operational', 'direct', 'active') RETURNING id`, apps.hub, name);
    }
    const names = async (locale: string, app: string, target: string) => {
      await query('UPDATE users SET locale = $3 WHERE tenant_id = $1 AND id = $2', actor.userId, locale);
      const copy = await version(app, target);
      const [row] = await query('SELECT name, interface_id FROM interfaces WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND interface_id IS NOT NULL', copy.ids);
      return [row.name, row.interface_id];
    };
    const [{ source }] = await query('SELECT source_application_id AS source FROM interfaces WHERE tenant_id = $1 AND id = $2', route.id);
    assert.deepEqual(await names('en', source, 'Shop en'), ['Orders (new version) (2)', 'ORD (new version)']);
    assert.deepEqual(await names('fr', source, 'Shop fr'), ['Orders (nouvelle version) (2)', 'ORD (nouvelle version)']);
    assert.deepEqual(await names('de', source, 'Shop de'), ['Orders (neue Version)', 'ORD (neue Version)']);
    assert.deepEqual(await names('es', source, 'Shop es'), ['Orders (nueva versión) (2)', 'ORD (nueva versión)']);
    assert.deepEqual(await names('de', apps.hub, 'Relay 2'), ['Orders (über Relay 2) (2)', 'ORD (über Relay 2)']);
  });
}

async function restrictedContributor() {
  await inRolledBackTransaction(async (runner) => {
    const { tenantId, route, apps, query, lifecycle, opts } = await setup(runner, 'restricted');
    const restricted = await seedPerson(runner, tenantId, { first: 'Eve', last: 'Restricted' },
      { applications: 'member' }, { exactRoleName: 'Business Contributor' });
    const create = (ids: string[]) => lifecycle.createVersion(apps.hub, { name: 'Hub 2', interfaceIds: ids }, restricted.id, opts);
    const send = runner.query.bind(runner);
    const writes: string[] = [];
    runner.query = ((sql: string, ...rest: unknown[]) => {
      if (/^\s*(INSERT|UPDATE|DELETE)\b/i.test(sql)) writes.push(sql);
      return (send as (...args: unknown[]) => Promise<unknown>)(sql, ...rest);
    }) as QueryRunner['query'];
    try {
      await assert.rejects(() => create([route.id]), (error: any) =>
        error.getStatus?.() === 403 && error.getResponse?.().code === 'BUSINESS_CONTRIBUTOR_NO_ACCESS');
    } finally { runner.query = send; }
    assert.deepEqual(writes, [], 'refused before the first write');
    assert.deepEqual(await query("SELECT id FROM applications WHERE tenant_id = $1 AND name = 'Hub 2'"), []);
    const app = await create([]);
    assert.ok(app.id, 'the wizard can still send an empty selection');
  });
}

async function toolOnly() {
  await inRolledBackTransaction(async (runner) => {
    const { query, route, apps, legacy, version, opts, lifecycle } = await setup(runner, 'tool');
    const [hub] = await query('SELECT etl_enabled FROM applications WHERE tenant_id = $1 AND id = $2', apps.hub);
    assert.equal(hub.etl_enabled, true);
    const choices = await lifecycle.getInterfacesForMigration(apps.hub, opts);
    assert.deepEqual(choices.map((row: { id: string; app_role: string }) => [row.id, row.app_role]), [[route.id, 'via_middleware']]);
    const [tool] = await query("INSERT INTO applications (tenant_id, name) VALUES ($1, 'Tool') RETURNING id");
    const [place] = await query("INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id", tool.id);
    const use = await legacy(route.extract, {}, { runner_instance_id: place.id });
    await legacy(route.qaExtract); // An unrestricted flow that is unrelated to the tool.
    // The tool's flow serves a company: the source serves it too, so the usage is retained.
    const [company] = await query("INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Lab', 'FR', 'Brest') RETURNING id");
    await query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id)
       SELECT $1, interface_instance_id, $3 FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, use.id, company.id);
    await query('INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)', apps.source, company.id);
    const kept = await version(tool.id, 'Tool 7');
    assert.deepEqual(await query(
      `SELECT b.environment FROM interface_bindings b JOIN interface_binding_jobs c ON c.tenant_id = b.tenant_id AND c.binding_id = b.id
         JOIN interface_jobs j ON j.tenant_id = c.tenant_id AND j.id = c.job_id WHERE b.tenant_id = $1 AND j.runner_instance_id = $2`, kept.deployment('prod')),
    [{ environment: 'prod' }], 'a retained usage is enough to copy the interface');
    const declared = await version(apps.hub, 'Hub 2', { copyInstances: false, copyBindings: false });
    assert.deepEqual(await query(
      "SELECT record_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'interfaces' AND action = 'create' AND source_ref = $2",
      declared.app), [{ record_id: declared.id }], 'a declared middleware never requires a binding');
  });
}

void runSpecs('interface copies of an application version', [
  ['a restricted contributor cannot submit a hidden selection', restrictedContributor],
  ['a retained tool use copies the interface, a declared middleware needs no binding', toolOnly],
  ['today: same rows and values as before', todayShape],
  ['legs, values and mapping rules follow the copy', legsAndMappings],
  ['two copies with their values and links, a third interface left alone', severalInterfaces],
  ['version the receiving application, three flows on one pair', receivingEnd],
  ['no implicit fallback and rollback on failure', rollback],
  ['reject a stale route, preserve the role of an integration tool', staleSelection],
  ['the import resolves copies by their natural keys', naturalKeys],
  ['a copy is named in the language of the person', suffixLanguage],
  ['two flows of one attachment stay apart; another space is untouched', twoFlowsOneAttachment],
  ['a flow between environments keeps each side by deployment', betweenEnvironments],
  ['a flow keeps the companies the copy keeps', flowCompanies],
  ['statements do not grow with the flows', statementsPerFlow],
  ['an interface named twice is copied twice', sameInterfaceTwice],
  ['legs, bindings and flows are read once for all the interfaces', readsPerInterface],
  ['another space reads and writes nothing', anotherSpace],
]);
