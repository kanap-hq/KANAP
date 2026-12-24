import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { setCurrentTenant } from '../../interfaces/__tests__/interface-seed-helpers';
import { giveJob, useJob } from '../../interfaces/__tests__/interface-jobs.fixtures';
import { seedMixedEnvironments, seedTwoSites } from '../../interfaces/__tests__/interface-usage-reference';

// Kad and the MCP server read the detail of an interface by instance: its instances
// as the Instances tab titles them, their bindings with both deployments, the gaps between environments, their
// network links. The companies are named to a
// reader of companies and the network links to a reader of infrastructure, otherwise withheld with the reason, never
// "none"; no id is given; the instances and bindings are capped and the rest counted. The history names a binding's
// environment and status.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-interface-detail-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Harness = { app: any; dataSource: DataSource; tools: any; interfaces: any };

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-interface-detail.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiToolRegistry } = require('../ai-tool.registry');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  return { app, dataSource: app.get(DataSource), tools: app.get(AiToolRegistry), interfaces: app.get(require('../../interfaces/services').InterfacesService) };
}

/** A person of `tenantId` whose role (`roleName`) reads `resources`. */
async function person(runner: QueryRunner, tenantId: string, roleName: string, resources: string[]): Promise<string> {
  const [role] = await runner.query('INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2) RETURNING id', [tenantId, roleName]);
  for (const resource of resources) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`, [tenantId, role.id, resource]);
  }
  const [user] = await runner.query(`INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
    VALUES ($1, $2, 'Reader', 'Tester', $3, 'enabled') RETURNING id`, [tenantId, `reader-${randomUUID().slice(0, 8)}@example.test`, role.id]);
  return user.id;
}

function ctx(runner: QueryRunner, tenantId: string, userId: string) {
  return { tenantId, userId, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager };
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const detail = (h: Harness, c: any, ref: string) => h.tools.execute(c, 'get_entity_detail', { entity_type: 'interfaces', entity_id: ref });
const rulesFrom = (h: Harness, c: any, ref: string, from: number, family = 'interfaces') =>
  h.tools.execute(c, 'get_entity_detail', { entity_type: family, entity_id: ref, mapping_rules_from: from });
const withheldFields = (result: any) => (result.fields_withheld ?? []).map((entry: any) => entry.field).sort();
const binding = (b: any) => [b.instance, b.leg_type, b.source_deployment, b.target_deployment, b.outside_interface_instance_environment,
  b.cross_environment, b.status, b.network_links];

/** The instances and bindings of the projection are those of the screen (`GET /interfaces/:id?include=instances`). */
async function sameAsScreen(h: Harness, c: any, id: string, result: any) {
  const screen = await h.interfaces.get(id, { include: 'instances' }, {
    manager: c.manager, usageReader: { tenantId: c.tenantId, userId: c.userId, isAdmin: false, permissions: { applications: 'reader' } },
  });
  assert.deepEqual(result.data.interface_instances.map((i: any) => [i.environment, i.name, i.lifecycle, i.binding_count]),
    screen.instances.map((i: any) => [i.environment, i.name, i.lifecycle, i.usages.length]));
  assert.deepEqual(result.data.interface_instance_bindings.map((b: any) => [b.leg_type, b.source_application, b.source_environment,
    b.target_application, b.target_environment]),
  screen.instances.flatMap((i: any) => i.usages.map((u: any) => [u.leg_type, u.source_application_name, u.source_environment,
    u.target_application_name, u.target_environment])));
}

/** A QA instance on Prod deployments, network links, the rights, a broken path, the counters. */
async function testMixed(h: Harness, runner: QueryRunner) {
  const w = await seedMixedEnvironments(runner);
  await setCurrentTenant(runner, w.tenantId);
  const full = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Full', ['applications', 'infrastructure', 'companies']));
  const result = await detail(h, full, 'INT-31');
  const [backup, primary] = await runner.query(`SELECT connection_reference || ' ' || name AS label FROM connections
    WHERE tenant_id = $1 ORDER BY name`, [w.tenantId]).then((rows: any[]) => rows.map((row) => row.label));
  const { interface_instances: instances, interface_instance_bindings: bindings } = result.data;
  assert.deepEqual(instances.map((i: any) => [i.label, i.environment, i.environment_name, i.used_environments, i.binding_count,
    i.discontinuous_path, i.covered_legs, i.total_legs]),
  [['Prod', 'prod', 'Prod', 'prod', 2, false, 2, 2], ['QA', 'qa', 'QA', 'prod, qa', 2, false, 2, 2]], 'one instance each, alone in its attachment');
  assert.deepEqual(bindings.map(binding), [
    ['Prod', 'extract', 'Prod', 'Prod', false, false, 'active', [backup, primary]],
    ['Prod', 'load', 'Prod', 'Prod', false, false, 'active', []],
    ['QA', 'extract', 'Prod', 'Prod', true, false, 'active', [backup, primary]],
    ['QA', 'load', 'Prod', 'QA', true, true, 'active', []],
  ], 'the QA instance runs on Prod deployments, then crosses to QA');
  assert.deepEqual([bindings[3].leg_type_name, bindings[3].source_environment_name, bindings[3].target_environment_name], ['Load', 'Prod', 'QA']);
  assert.equal(typeof bindings[0].status_name, 'string');
  assert.equal(typeof instances[0].lifecycle_name, 'string');
  assert.ok(!UUID.test(JSON.stringify([instances, bindings])), 'no id in the projection');
  assert.ok(!/endpoint|monitoring/.test(JSON.stringify([instances, bindings])), 'no technical address');
  assert.equal(result.fields_withheld, undefined, 'a reader of everything');
  assert.match(result.data.interface_instances_note, /Instances tab/);
  assert.equal(instances[1].computed_lifecycle, 'active');
  assert.match(result.data.interface_instances_note, /interface_instance_bindings_not_shown/);
  assert.equal(result.data.flow_deliveries.length, 1);
  assert.equal(result.data.flow_deliveries[0].route, 'via_middleware');
  assert.ok(!UUID.test(JSON.stringify(result.data.flow_deliveries)));
  assert.equal(result.data.mapping_rule_count, 1);
  assert.deepEqual(result.data.mapping_rules[0].attachment_environments, ['qa']);
  assert.equal(result.data.mapping_rules[0].requires_leg, 'extract');
  assert.equal(result.data.mapping_rules[0].field_origin, 'unresolved');
  assert.ok(!JSON.stringify(result.data.mapping_rules).includes(w.labRoute.extract));
  // The keys of before that the instances contradict give way to the list's counters, read with the reader.
  assert.ok(!('environment_coverage' in result.data), 'no coverage by attachment');
  const metadata = result.entity.metadata;
  for (const key of ['bindings_count', 'environment_coverage', 'binding_environments']) assert.ok(!(key in metadata), key);
  assert.deepEqual([metadata.interface_instance_count, metadata.environment_count, metadata.interface_instance_environments,
    metadata.usage_count], [2, 2, 'prod, qa', 4]);
  assert.deepEqual(Object.keys(result.data.legs[0]).sort(), ['created_at', 'data_format', 'data_format_name', 'from_role', 'id', 'integration_pattern',
    'interface_id', 'job_name', 'leg_type', 'order_index', 'to_role', 'trigger_type', 'updated_at'], 'today\'s legs');
  const id = (await runner.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND interface_reference = 'INT-31'`, [w.tenantId]))[0].id;
  await sameAsScreen(h, full, id, result);

  // A broken path (the loading leaves from a deployment that is no relay) and six links on the first binding: five given.
  await runner.query('SAVEPOINT broken');
  await runner.query('UPDATE interface_bindings SET source_instance_id = $2 WHERE tenant_id = $1 AND id = $3', [w.tenantId, w.sourceQa, w.labQa.load]);
  await runner.query(`WITH c AS (INSERT INTO connections (tenant_id, name, topology, risk_mode)
      SELECT $1, 'Spare ' || g, 'server_to_server', 'derived' FROM generate_series(1, 4) g RETURNING id)
    INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id) SELECT $1, c.id, $2 FROM c`, [w.tenantId, w.labProd.extract]);
  const broken = await detail(h, full, 'INT-31');
  assert.deepEqual(broken.data.interface_instances.map((i: any) => i.discontinuous_path), [false, true]);
  assert.deepEqual([broken.data.interface_instance_bindings[0].network_links.length, broken.data.interface_instance_bindings[0].network_links_not_shown], [5, 1]);
  await runner.query('ROLLBACK TO SAVEPOINT broken');

  // Without infrastructure: the network links are withheld, never "none".
  const landscape = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Landscape', ['applications', 'companies']));
  const noNetwork = await detail(h, landscape, 'INT-31');
  assert.deepEqual(noNetwork.data.interface_instance_bindings.map((b: any) => b.network_links), [null, null, null, null]);
  assert.deepEqual(withheldFields(noNetwork), ['interface_instance_bindings.network_links']);
  assert.match(noNetwork.fields_withheld[0].reason, /never say the interface has no network link/);

  // Where the jobs run: a server only for a person who reads the infrastructure, said to be withheld otherwise.
  await runner.query('SAVEPOINT runners');
  const [server] = await runner.query(`INSERT INTO assets (tenant_id, name, asset_reference, kind, environment) VALUES ($1, 'batch-01', 'AST-7', 'vm', 'prod') RETURNING id`, [w.tenantId]);
  const [prodLoad] = await runner.query('SELECT id, target_instance_id FROM interface_bindings WHERE tenant_id = $1 AND id = $2', [w.tenantId, w.labProd.load]);
  await giveJob(runner, w.tenantId, prodLoad.id, { name: 'Push', runner_instance_id: prodLoad.target_instance_id });
  await giveJob(runner, w.tenantId, w.labQa.load, { name: 'Batch', runner_asset_id: server.id });
  const runsOn = (result: any) => result.data.interface_jobs.map((job: any) => [job.number, job.name, job.runs_on]);
  assert.deepEqual(runsOn(await detail(h, full, 'INT-31')), [[1, 'Push', 'Laboratory · Prod'], [2, 'Batch', 'batch-01 (AST-7)']]);
  const hiddenServer = await detail(h, landscape, 'INT-31');
  assert.deepEqual(runsOn(hiddenServer), [[1, 'Push', 'Laboratory · Prod'], [2, 'Batch', null]]);
  assert.deepEqual(withheldFields(hiddenServer), ['interface_instance_bindings.network_links', 'interface_jobs.runs_on']);
  assert.ok(!/batch-01|AST-7/.test(JSON.stringify(hiddenServer)));
  await runner.query('ROLLBACK TO SAVEPOINT runners');

  await testJobsAndRules(h, runner, w, full);

  // Refused: without the right on applications, a restricted Business Contributor.
  const forbidden = (error: any) => error?.getStatus?.() === 403;
  const budget = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Budget', ['budget']));
  const contributor = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Business Contributor', ['applications']));
  await assert.rejects(() => detail(h, budget, 'INT-31'), forbidden);
  await assert.rejects(() => detail(h, contributor, 'INT-31'), forbidden);
  await assert.rejects(() => rulesFrom(h, contributor, 'INT-31', 1), forbidden);
  await testWorstCase(h, runner, w, full);
  return { tenantId: w.tenantId, full };
}

/**
 * The jobs of the interface, each once with its settings, and the flows that name them; the content of the rules,
 * the rules a first answer leaves out, and the search by job name of the screen and of the assistant. The addresses
 * are never given, and the answer says so.
 */
async function testJobsAndRules(h: Harness, runner: QueryRunner, w: Awaited<ReturnType<typeof seedMixedEnvironments>>, full: any) {
  const t = w.tenantId;
  await runner.query('SAVEPOINT jobs');
  const none = (await detail(h, full, 'INT-31')).data;
  assert.deepEqual([none.interface_jobs, none.interface_instance_bindings.some((usage: any) => 'jobs' in usage)], [[], false]);

  const extracts = (await runner.query('SELECT id FROM interface_bindings WHERE tenant_id = $1 AND interface_leg_id = $2 ORDER BY environment, id', [t, w.labRoute.extract])).map((row: any) => row.id);
  const nightly = await giveJob(runner, t, extracts, { name: 'Nightly extraction', trigger_details: 'Every day at 02:00', roles: ['extract'],
    authentication_mode: 'oauth2', notes: 'Restart by hand', source_addresses: 'sftp://hidden-in\nsftp://hidden-spare', target_addresses: 'sftp://hidden-out', monitoring_url: 'https://hidden-watch' });
  await useJob(runner, t, w.pharmacyQa.load, nightly);
  await runner.query(`UPDATE interface_legs SET job_name = 'Default load' WHERE tenant_id = $1 AND id = $2`, [t, w.labRoute.load]);
  const lab = await giveJob(runner, t, w.labQa.load, { name: 'Lab load', data_format: 'csv', notes: 'n'.repeat(600), target_addresses: 'https://hidden-lab' });
  await giveJob(runner, t, w.labQa.load, { name: 'Lab check' });
  const [set] = await runner.query('SELECT id, name FROM interface_mapping_sets WHERE tenant_id = $1 AND interface_id = $2 LIMIT 1', [t, w.labRoute.id]);
  await runner.query('INSERT INTO interface_job_messages (tenant_id, interface_id, job_id, mapping_set_id) VALUES ($1, $2, $3, $4)', [t, w.labRoute.id, lab, set.id]);
  const answer = await detail(h, full, 'INT-31');
  const jobs = answer.data.interface_jobs;
  assert.deepEqual(jobs.map((job: any) => [job.number, job.name]), [[1, 'Nightly extraction'], [2, 'Lab load'], [3, 'Lab check']], 'a shared job is given once');
  assert.deepEqual(answer.data.interface_instance_bindings.map((usage: any) => usage.jobs),
    [['1. Nightly extraction'], undefined, ['1. Nightly extraction'], ['2. Lab load', '3. Lab check']], 'its jobs, in order');
  assert.deepEqual([jobs[0].roles, jobs[0].trigger_details, jobs[0].authentication_mode, jobs[0].notes, jobs[0].texts_cut, jobs[0].also_used_by],
    ['extract', 'Every day at 02:00', 'oauth2', 'Restart by hand', undefined, ['INT-32']]);
  assert.equal(typeof jobs[0].authentication_mode_name, 'string');
  assert.deepEqual([jobs[1].data_format, jobs[1].notes.length, jobs[1].texts_cut, jobs[1].messages], ['csv', 500, 'notes', [set.name]], 'a long text is cut and said to be');
  assert.deepEqual(jobs[2], { number: 3, name: 'Lab check' }, 'an empty field is absent');
  assert.ok(!/hidden-|"(source|target)_(endpoint|addresses)"|"monitoring_url"/.test(JSON.stringify(answer)), 'no address anywhere in the answer');
  assert.match(answer.data.interface_instances_note, /addresses of a job \(source addresses, target addresses, monitoring URL\) are never given here and may be filled/);

  // The search of the screen's list, of `query_entities` and of `search_all`.
  const found = async (q: string) => {
    const reads = [
      (await h.interfaces.list({ q }, { manager: full.manager, tenantId: t })).items.map((i: any) => i.interface_reference),
      (await h.tools.execute(full, 'query_entities', { entity_type: 'interfaces', q })).items.map((i: any) => i.ref),
      (await h.tools.execute(full, 'search_all', { query: q, entity_types: ['interfaces'] })).items.map((i: any) => i.ref),
    ].map((refs) => refs.sort());
    assert.deepEqual([reads[1], reads[2]], [reads[0], reads[0]], q);
    return reads[0];
  };
  assert.ok((await found('nightly extr')).includes('INT-31'));
  assert.deepEqual([await found('lab load'), await found('default load'), await found('no such job')], [['INT-31'], [], []], 'a leg in use names no job');
  // A leg set up in no instance is found by its own name.
  await runner.query(`WITH i AS (INSERT INTO interfaces (tenant_id, interface_reference, name, business_purpose, source_application_id, target_application_id,
      data_category, integration_route_type, lifecycle) SELECT tenant_id, 'INT-90', 'Planned', 'Planned', source_application_id, target_application_id,
      'operational', 'direct', 'proposed' FROM interfaces WHERE tenant_id = $1 AND id = $2 RETURNING id)
    INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, order_index, trigger_type, integration_pattern, data_format, job_name)
      SELECT $1, i.id, 'direct', 'source', 'target', 0, 'schedule', 'batch', 'csv', 'Planned job' FROM i`, [t, w.labRoute.id]);
  assert.deepEqual(await found('planned job'), ['INT-90']);

  // The content of a rule, then a mapping longer than one answer: every rule is read once, in order, a page at a time.
  await runner.query(`UPDATE interface_mapping_rules SET condition_text = 'If open', business_rule_text = 'Keep the last value', middleware_rule_text = 'TRIM(x)',
    remarks = 'Checked', example_input = ' 12', example_output = '12', implementation_status = 'done', test_status = 'passed',
    source_bindings = '[{"path":"ID","type":"string","vendor":"kept out"}]' WHERE tenant_id = $1 AND interface_id = $2`, [t, w.labRoute.id]);
  const [rule] = (await detail(h, full, 'INT-31')).data.mapping_rules;
  assert.deepEqual([rule.condition, rule.business_rule, rule.middleware_rule, rule.remarks, rule.example_input, rule.example_output, rule.implementation_status,
    rule.test_status, rule.sources[0].path, rule.sources[0].type], ['If open', 'Keep the last value', 'TRIM(x)', 'Checked', ' 12', '12', 'done', 'passed', 'ID', 'string']);
  assert.ok(!JSON.stringify(rule).includes('kept out'));
  // The starting group and the operation by the Mapping tab's words, in the person's language; a group of the user keeps its title.
  await runner.query(`WITH g AS (INSERT INTO interface_mapping_groups (tenant_id, interface_id, mapping_set_id, title, order_index)
      SELECT tenant_id, interface_id, mapping_set_id, 'Head', 0 FROM interface_mapping_rules WHERE tenant_id = $1 AND interface_id = $2 LIMIT 1 RETURNING id)
    UPDATE interface_mapping_rules SET group_id = g.id, operation_kind = 'direct' FROM g WHERE tenant_id = $1 AND interface_id = $2`, [t, w.labRoute.id]);
  const grouped = async () => {
    const [{ group, operation, operation_name: name }] = (await detail(h, full, 'INT-31')).data.mapping_rules;
    return [group, operation, name];
  };
  assert.deepEqual(await grouped(), ['Header', 'direct', 'Direct copy']);
  await runner.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1 AND id = $2`, [t, full.userId]);
  assert.deepEqual(await grouped(), ['En-tête', 'direct', 'Copie directe']);
  await runner.query(`UPDATE interface_mapping_groups SET title = 'Stock' WHERE tenant_id = $1`, [t]);
  assert.equal((await grouped())[0], 'Stock');
  await runner.query(`UPDATE users SET locale = NULL WHERE tenant_id = $1 AND id = $2`, [t, full.userId]);
  await runner.query(`INSERT INTO interface_mapping_rules (tenant_id, interface_id, mapping_set_id, title, order_index, business_rule_text, target_bindings)
    SELECT tenant_id, interface_id, mapping_set_id, 'Rule ' || g, g, repeat('r', 1500), '[{"path":"T"}]'
      FROM interface_mapping_rules, generate_series(1, 90) g WHERE tenant_id = $1 AND interface_id = $2`, [t, w.labRoute.id]);
  const first = (await detail(h, full, 'INT-31')).data;
  assert.equal(first.mapping_rule_count, 91);
  assert.ok(first.mapping_rules.length > 0 && first.mapping_rules.length < 91);
  assert.deepEqual([first.mapping_rules_next, first.mapping_rules_not_shown], [first.mapping_rules.length + 1, 91 - first.mapping_rules.length]);
  const titles = first.mapping_rules.map((r: any) => r.title);
  let next = first.mapping_rules_next;
  for (let pages = 0; next && pages < 10; pages += 1) {
    const page = await rulesFrom(h, full, 'INT-31', next);
    assert.ok(JSON.stringify(page).length < 60_000, 'a page fits the MCP server');
    assert.deepEqual([page.entity.ref, page.complete, page.truncated, 'interface_instances' in page.data], ['INT-31', false, !!page.data.mapping_rules_next, false]);
    assert.match(page.data.mapping_rules_note, /mapping_rules_from set to mapping_rules_next/);
    titles.push(...page.data.mapping_rules.map((r: any) => r.title));
    next = page.data.mapping_rules_next;
  }
  assert.deepEqual(titles.slice(1), Array.from({ length: 90 }, (_, i) => `Rule ${i + 1}`));
  assert.deepEqual((await rulesFrom(h, full, 'INT-31', 500)).data.mapping_rules, [], 'past the last rule');
  const [{ sequential_id: application }] = await runner.query('SELECT sequential_id FROM applications WHERE tenant_id = $1 LIMIT 1', [t]);
  await assert.rejects(() => rulesFrom(h, full, application, 2, 'applications'), /omit it on another family/);
  await runner.query('ROLLBACK TO SAVEPOINT jobs');
}

/**
 * The worst case of the MCP server: 30 more instances of INT-32 with names of 80 characters, three bindings each with
 * a job, a schedule and notes of 80 characters and three network links, applications and connections named in 80 characters; and three unnamed ones of INT-33, in French.
 */
async function testWorstCase(h: Harness, runner: QueryRunner, w: Awaited<ReturnType<typeof seedMixedEnvironments>>, full: any) {
  // Rolled back afterwards: the later checks read the mixed tenant as seeded.
  await runner.query('SAVEPOINT worst_case');
  {
    const long = (expression: string) => `left(${expression} || ' ' || repeat('x', 80), 80)`;
    await runner.query(`UPDATE applications SET name = ${long('name')} WHERE tenant_id = $1`, [w.tenantId]);
    const [{ relay, target }] = await runner.query(`SELECT source_instance_id AS relay, target_instance_id AS target
      FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.pharmacyQa.load]);
    await runner.query(`WITH c AS (INSERT INTO connections (tenant_id, name, topology, risk_mode)
        SELECT $1, ${long("'Link ' || g")}, 'server_to_server', 'derived' FROM generate_series(1, 3) g RETURNING id),
      p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, name, lifecycle)
        SELECT $1, $2, 'prod', ${long("'Instance ' || g")}, 'active' FROM generate_series(1, 30) g RETURNING id),
      b AS (INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id,
          source_instance_id, target_instance_id, status)
        SELECT $1, $2, p.id, 'prod', l.id, CASE l.leg_type WHEN 'extract' THEN $3::uuid ELSE $4::uuid END,
          CASE l.leg_type WHEN 'load' THEN $5::uuid ELSE $4::uuid END, 'active'
          FROM p CROSS JOIN interface_legs l WHERE l.tenant_id = $1 AND l.interface_id = $2 RETURNING id),
      j AS (INSERT INTO interface_jobs (id, tenant_id, name, trigger_details, notes)
        SELECT b.id, $1, ${long("'Job'")}, ${long("'Daily'")}, ${long("'Notes'")} FROM b RETURNING id),
      c2 AS (INSERT INTO interface_binding_jobs (tenant_id, interface_id, binding_id, job_id, position) SELECT $1, $2, j.id, j.id, 0 FROM j)
      INSERT INTO interface_connection_links (tenant_id, connection_id, interface_binding_id) SELECT $1, c.id, b.id FROM b CROSS JOIN c`,
    [w.tenantId, w.pharmacyRoute.id, w.sourceQa, relay, target]);
    // The reviewer's loaded interface: eleven texts of 1,500 characters, fifteen web links and fifteen key identifiers.
    const text = (n: number) => `repeat('t', ${n})`;
    const texts = ['business_purpose', 'overview_notes', 'impact_of_failure', 'main_use_cases', 'functional_rules', 'core_transformations_summary',
      'error_handling_summary', 'pii_description', 'typical_data', 'audit_logging', 'security_controls_summary'];
    await runner.query(`UPDATE interfaces SET ${texts.map((column) => `${column} = ${text(1500)}`).join(', ')} WHERE tenant_id = $1 AND id = $2`,
      [w.tenantId, w.pharmacyRoute.id]);
    await runner.query(`INSERT INTO interface_links (tenant_id, interface_id, kind, description, url)
      SELECT $1, $2, 'url', ${long("'Link ' || g")}, ${long("'https://example.test/' || g")} FROM generate_series(1, 15) g`, [w.tenantId, w.pharmacyRoute.id]);
    await runner.query(`INSERT INTO interface_key_identifiers (tenant_id, interface_id, source_identifier, destination_identifier, identifier_notes)
      SELECT $1, $2, ${long("'Source ' || g")}, ${long("'Target ' || g")}, ${long("'Note ' || g")} FROM generate_series(1, 15) g`, [w.tenantId, w.pharmacyRoute.id]);
    const worst = await detail(h, full, 'INT-32');
    const size = JSON.stringify(worst).length;
    console.log(`  loaded case: ${size} characters, ${worst.data.interface_instances.length} instances and `
      + `${worst.data.interface_instance_bindings.length} bindings given`);
    assert.ok(size < 60000, `${size} characters, under the MCP server's 64,000`);
    assert.equal(worst.data.interface_instances.length + worst.data.interface_instances_not_shown, 31);
    assert.equal(worst.data.interface_instance_bindings.length + worst.data.interface_instance_bindings_not_shown, 92);
    assert.ok(worst.data.interface_instance_bindings.length >= 10, 'the budget still gives bindings');
    assert.ok(worst.data.interface_instance_bindings.every((b: any) => b.network_links.length === 3));
    // Each instance given says how many of its bindings are not: their sum and the bindings given make the whole.
    const perInstance = worst.data.interface_instances.reduce((sum: number, i: any) => sum + (i.bindings_not_shown ?? 0), 0);
    assert.equal(worst.data.interface_instance_bindings.length + perInstance + (31 - worst.data.interface_instances.length) * 3 - 1,
      92, 'the QA instance has two bindings, the others three');
    assert.match(worst.data.interface_instances_note, /bounded by the size of the answer/);
    assert.ok(!('configuration_count' in worst.data));

    // A rest that fills the answer by itself: the lists are empty and the counts say everything.
    await runner.query(`UPDATE interfaces SET ${texts.map((column) => `${column} = ${text(6000)}`).join(', ')} WHERE tenant_id = $1 AND id = $2`,
      [w.tenantId, w.pharmacyRoute.id]);
    const full_ = await detail(h, full, 'INT-32');
    assert.deepEqual([full_.data.interface_instances.length, full_.data.interface_instances_not_shown, full_.data.interface_instance_bindings.length,
      full_.data.interface_instance_bindings_not_shown, typeof full_.data.interface_instances_note], [0, 31, 0, 92, 'string']);

    // In French: the environments by their names, "Sans nom n", never a code.
    const [{ id, leg, source, target: warehouse }] = await runner.query(`SELECT interface_id AS id, interface_leg_id AS leg,
        source_instance_id AS source, target_instance_id AS target FROM interface_bindings WHERE tenant_id = $1 AND id = $2`, [w.tenantId, w.inventory]);
    await runner.query(`WITH p AS (INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
        SELECT $1, $2, 'pre_prod', 'active' FROM generate_series(1, 3) RETURNING id)
      INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, environment, interface_leg_id, source_instance_id, target_instance_id, status)
      SELECT $1, $2, p.id, 'pre_prod', $3, $4, $5, 'active' FROM p`, [w.tenantId, id, leg, source, warehouse]);
    await runner.query(`UPDATE users SET locale = 'fr' WHERE tenant_id = $1 AND id = $2`, [w.tenantId, full.userId]);
    const french = await detail(h, full, 'INT-33');
    assert.deepEqual(french.data.interface_instances.map((i: any) => i.label), ['Pré-prod · Sans nom 1', 'Pré-prod · Sans nom 2', 'Pré-prod · Sans nom 3', 'Dev']);
    const composed = french.data.interface_instance_bindings.flatMap((b: any) => [b.instance, b.source_deployment, b.target_deployment]);
    assert.ok(composed.every((text: string) => text.split(' · ').every((part) => !['prod', 'pre_prod', 'qa', 'dev'].includes(part))), composed.join(' | '));
  }
  await runner.query('ROLLBACK TO SAVEPOINT worst_case');
}

/** Two Prod instances restricted to North and South and a QA one for the group: the companies, with and without the right. */
async function testTwoSites(h: Harness, runner: QueryRunner, mixed: { tenantId: string; full: any }) {
  const w = await seedTwoSites(runner);
  await setCurrentTenant(runner, w.tenantId);
  const sites = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Sites', ['applications', 'infrastructure', 'companies']));
  const blind = ctx(runner, w.tenantId, await person(runner, w.tenantId, 'Blind', ['applications', 'infrastructure']));
  {
    await w.addSouth();
    const result = await detail(h, sites, 'INT-12');
    const companies = (i: any) => [i.label, i.companies, i.restricted_to, i.companies_provisional, i.companies_out_of_rule];
    assert.deepEqual(result.data.interface_instances.map(companies), [
      ['Prod · North', ['North'], ['North'], false, false], ['Prod · South', ['South'], ['South'], false, false],
      ['QA · Group', ['North', 'South'], [], false, false]]);
    assert.deepEqual([result.data.companies, result.data.companies_in_scope], [['North', 'South'], ['North', 'South']], 'served, and those it could serve');
    assert.deepEqual(result.data.interface_instance_bindings.map((b: any) => [b.instance, b.source_deployment, b.target_deployment]), [
      ['Prod · North', 'Prod · North', 'Prod'], ['Prod · North', 'Prod', 'Prod · North'],
      ['Prod · South', 'Prod · South', 'Prod'], ['Prod · South', 'Prod', 'Prod · South'],
      ['QA · Group', 'QA', 'QA'], ['QA · Group', 'QA', 'QA']]);
    await sameAsScreen(h, sites, w.labRoute.id, result);

    // Without the right on companies: the companies of the instances and of the deployments are withheld.
    const withheld = await detail(h, blind, 'INT-12');
    assert.deepEqual(withheld.data.interface_instances.map(companies), [
      ['Prod · North', null, null, null, null], ['Prod · South', null, null, null, null], ['QA · Group', null, null, null, null]]);
    assert.deepEqual(withheld.data.interface_instance_bindings.slice(0, 2).map((b: any) => [b.source_deployment, b.target_deployment]),
      [['Prod', 'Prod'], ['Prod', 'Prod']], 'the deployments without their companies');
    assert.deepEqual([withheld.data.companies, withheld.data.companies_in_scope], [null, null]);
    assert.deepEqual(withheldFields(withheld), ['companies', 'companies_out_of_rule', 'deployments.companies', 'interface_instances.companies',
      'restricted_companies']);

    // A missing output is only excluded in North. The assistant and MCP share this reader.
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND id = ANY($2::uuid[])',
      [w.tenantId, [w.labNorth.load, w.labSouth.load]]);
    await runner.query(`INSERT INTO interface_instance_exclusions
      (tenant_id, interface_id, interface_instance_id, interface_leg_id) VALUES ($1,$2,$3,$4)`,
    [w.tenantId, w.labRoute.id, w.labNorth.id, w.labRoute.load]);
    const scoped = (await detail(h, blind, 'INT-12')).data.interface_instances;
    assert.equal(scoped[0].out_of_scope[0].destination, 'Laboratory');
    assert.equal(scoped[1].out_of_scope, undefined);
    assert.equal(scoped[0].total_legs + 1, scoped[1].total_legs);
    assert.equal(scoped[0].companies, null);
    assert.ok(!UUID.test(JSON.stringify(scoped)));

    // Each tenant reads its own interfaces.
    await assert.rejects(() => detail(h, sites, 'INT-31'), (error: any) => error?.getStatus?.() === 404);
  }
  await setCurrentTenant(runner, mixed.tenantId);
}

/** The history names a binding's environment and status. */
function testHistory() {
  const { aiHistoryEntry } = require('../ai-record-history.service');
  const { AiCodeNamer } = require('../ai-code-names');
  const namer = new AiCodeNamer('fr', { lifecycleStates: [{ code: 'active', label: 'Active', translations: { fr: { label: 'Actif' } } }] } as any);
  const entry = () => aiHistoryEntry({ id: 'x', at: '2026-12-16T10:00:00.000Z', action: 'update', actor: { kind: 'user', name: 'Ada' },
    subject: { kind: 'binding', label: 'Extract' }, changes: [{ field: 'environment', before: 'qa', after: 'prod' }, { field: 'status', before: null, after: 'active' }],
  } as any, 'interfaces', namer).changes;
  assert.deepEqual(entry(), [{ field: 'environment', before: 'qa', after: 'prod', before_label: 'QA', after_label: 'Prod' },
    { field: 'status', before: null, after: 'active', after_label: 'Actif' }]);
}

async function run() {
  const h = await createHarness();
  const runner = h.dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const mixed = await testMixed(h, runner);
    await testTwoSites(h, runner, mixed);
    testHistory();
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await h.app.close();
  }
  console.log('ai-interface-detail.integration.spec: ok');
}

run().catch((error) => {
  console.error(error?.stack || error);
  process.exit(1);
});
