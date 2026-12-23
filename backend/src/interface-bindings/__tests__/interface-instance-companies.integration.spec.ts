// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { effectiveCompanyIdsSql } from '../../interfaces/interface-companies';
import { readServedCompanyIds } from '../../interfaces/interface-served-companies';
import { randomUUID } from 'node:crypto';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';
import {
  bindingBreaks, effectiveCompanyIds, interfaceInstanceCompaniesSql, readInterfaceInstanceCompanies, readRuleWorld, relevantCompanyIds, servesInterface,
} from '../binding-rule';

function subsets(ids: string[]) {
  return Array.from({ length: 1 << ids.length }, (_, mask) => ids.filter((_, n) => mask & (1 << n)));
}

function ends(companies: string[]) {
  return subsets(companies).flatMap((held) => subsets(held).map((served) => ({
    app: randomUUID(), deployment: randomUUID(), held, served,
  })));
}

type End = ReturnType<typeof ends>[number];

function coverage(source: End, target: End, restriction: string[]) {
  const requested = effectiveCompanyIds(restriction, source.held, target.held);
  const byEnd = ({ held, served }: End) => relevantCompanyIds(requested, held)
    .filter((id) => !served.length || served.includes(id));
  const accepted = [source, target].every(({ held, served }) => servesInterface(served, requested, held));
  const effective = effectiveCompanyIds([], byEnd(source), byEnd(target)).sort();
  assert.ok(effective.every((id) => requested.includes(id)));
  if (accepted && requested.length) assert.ok(effective.length > 0);
  return { effective_company_ids: effective, out_of_rule: !accepted, provisional: false, restriction: [] };
}

/**
 * For each company each end has three states (absent, held by the application, also named
 * by the deployment). All nine pairs admit the company outside the restriction. Eight admit
 * it inside too, by I2. Three independent companies give (9 + 8)^3 cases. Empty restrictions
 * use automatic I2 and empty deployment lists are shared.
 */
async function testParity() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'company-parity');
    const companies = [randomUUID(), randomUUID(), randomUUID()].sort();
    const sources = ends(companies);
    const targets = ends(companies);
    const cases = sources.flatMap((source) => targets.flatMap((target) =>
      subsets([...new Set([...source.held, ...target.held])]).map((restriction) => ({
        id: randomUUID(), source, target, restriction,
      }))));
    assert.equal(cases.length, 4913);

    // Load the real tables in batches. Each application has one deployment.
    await runner.query(`INSERT INTO companies (tenant_id, id, name, country_iso, city)
      SELECT $1, id, 'Company ' || n, 'FR', 'Brest' FROM unnest($2::uuid[]) WITH ORDINALITY AS c(id, n)`, [tenantId, companies]);
    const deployments = JSON.stringify([...sources, ...targets]);
    const sideRows = 'jsonb_to_recordset($2::jsonb) d(app uuid, deployment uuid, held uuid[], served uuid[])';
    const sideQuery = (sql: string) => runner.query(sql, [tenantId, deployments]);
    await sideQuery(`INSERT INTO applications (tenant_id, id, name)
      SELECT $1, app, 'Application ' || row_number() OVER () FROM ${sideRows}`);
    await sideQuery(`INSERT INTO application_companies (tenant_id, application_id, company_id)
      SELECT $1, app, unnest(held) FROM ${sideRows}`);
    await sideQuery(`INSERT INTO app_instances (tenant_id, id, application_id, environment)
      SELECT $1, deployment, app, 'prod' FROM ${sideRows}`);
    await sideQuery(`INSERT INTO app_instance_companies (tenant_id, app_instance_id, application_id, company_id)
      SELECT $1, deployment, app, unnest(served) FROM ${sideRows}`);
    const flows = JSON.stringify(cases.map(({ id, source, target, restriction }) => ({ id, s: source.app, t: target.app, restriction })));
    const flowRows = 'jsonb_to_recordset($2::jsonb) f(id uuid, s uuid, t uuid, restriction uuid[])';
    await runner.query(`INSERT INTO interfaces (tenant_id, id, name, business_purpose, source_application_id,
      target_application_id, data_category, integration_route_type, lifecycle)
      SELECT $1, id, 'Transfer ' || row_number() OVER (), 'Transfer', s, t, 'master_data', 'direct', 'active'
        FROM ${flowRows}`, [tenantId, flows]);
    await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id)
      SELECT $1, id, unnest(restriction) FROM ${flowRows}`, [tenantId, flows]);
    await runner.query(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role,
      trigger_type, integration_pattern, data_format, order_index)
      SELECT $1, id, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0 FROM interfaces WHERE tenant_id = $1`, [tenantId]);
    await runner.query(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle)
      SELECT $1, id, 'prod', lifecycle FROM interfaces WHERE tenant_id = $1`, [tenantId]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
      environment, source_instance_id, target_instance_id)
      SELECT i.tenant_id, i.id, p.id, l.id, 'prod', s.id, t.id FROM interfaces i
        JOIN interface_legs l ON l.tenant_id = i.tenant_id AND l.interface_id = i.id
        JOIN interface_instances p ON p.tenant_id = i.tenant_id AND p.interface_id = i.id
        JOIN app_instances s ON s.tenant_id = i.tenant_id AND s.application_id = i.source_application_id
        JOIN app_instances t ON t.tenant_id = i.tenant_id AND t.application_id = i.target_application_id
       WHERE i.tenant_id = $1`, [tenantId]);

    const ids = cases.map((entry) => entry.id);
    const read = await readInterfaceInstanceCompanies(runner.manager, tenantId, ids);
    // The joined SQL the selection keeps (`interfaceInstanceCompaniesSql`) reads the same on every combination.
    const sql = new Map((await runner.query(`SELECT interface_instance_id, restriction, effective_company_ids, provisional, out_of_rule
      FROM (${interfaceInstanceCompaniesSql('$1', '$2')}) scope`, [tenantId, ids])).map(({ interface_instance_id, ...scope }: any) => [interface_instance_id, scope]));
    assert.deepEqual(read, sql);
    for (const [id, scope] of read) assert.deepEqual(Object.keys(scope), Object.keys(sql.get(id) as object), 'the keys in the same order');
    const world = await readRuleWorld(runner.manager, tenantId, ids);
    const byInterface = new Map(world.bindings.map((row) => [row.interface_id, row]));
    assert.equal(sql.size, cases.length);
    for (const { id, source, target, restriction } of cases) {
      const expected = coverage(source, target, restriction);
      assert.deepEqual(coverage(target, source, restriction), expected);
      const binding = byInterface.get(id)!;
      assert.equal(bindingBreaks(world, binding).length > 0, expected.out_of_rule);
      assert.deepEqual(sql.get(binding.interface_instance_id!), expected);
    }

    // A second destination in the same instance, a deployment shared by its application: the ends no longer stand for each
    // other, but an application that names no company still constrains nothing.
    await runner.query(`INSERT INTO app_instances (tenant_id, id, application_id, environment, name)
      SELECT $1, gen_random_uuid(), app, 'prod', 'Annex' FROM unnest($2::uuid[]) app`, [tenantId, targets.map((target) => target.app)]);
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id,
      environment, source_instance_id, target_instance_id)
      SELECT b.tenant_id, b.interface_id, b.interface_instance_id, b.interface_leg_id, 'prod', b.source_instance_id, annex.id
        FROM interface_bindings b JOIN app_instances t ON t.tenant_id = b.tenant_id AND t.id = b.target_instance_id
        JOIN app_instances annex ON annex.tenant_id = t.tenant_id AND annex.application_id = t.application_id AND annex.name = 'Annex'
       WHERE b.tenant_id = $1`, [tenantId]);
    const both = await readInterfaceInstanceCompanies(runner.manager, tenantId, ids);
    assert.deepEqual(both, new Map((await runner.query(`SELECT interface_instance_id, restriction, effective_company_ids, provisional, out_of_rule
      FROM (${interfaceInstanceCompaniesSql('$1', '$2')}) scope`, [tenantId, ids])).map(({ interface_instance_id, ...scope }: any) => [interface_instance_id, scope])));
    let silent = 0;
    for (const { id, source, target, restriction } of cases) {
      if (source.held.length || !target.held.length) continue;
      silent++;
      const scope = both.get(byInterface.get(id)!.interface_instance_id!)!;
      assert.deepEqual(scope.effective_company_ids, restriction.length ? restriction.filter((company) => target.held.includes(company)) : [...target.held].sort());
      assert.equal(scope.provisional, !coverage(source, target, restriction).effective_company_ids.length);
    }
    assert.ok(silent > 50);
    await runner.query(`DELETE FROM interface_bindings b USING app_instances annex
      WHERE b.tenant_id = $1 AND annex.tenant_id = $1 AND annex.id = b.target_instance_id AND annex.name = 'Annex'`, [tenantId]);

    // The companies the list shows (`interface-served-companies.ts`): the instance's, or those the interface could serve when
    // its instance has no usage.
    const unused = ids.filter((_, index) => index % 7 === 0);
    await runner.query('DELETE FROM interface_bindings WHERE tenant_id = $1 AND interface_id = ANY($2::uuid[])', [tenantId, unused]);
    const could = new Map((await runner.query(`SELECT i.id, ${effectiveCompanyIdsSql('i')} AS company_ids FROM interfaces i
      WHERE i.tenant_id = $1 AND i.id = ANY($2::uuid[])`, [tenantId, unused])).map((row: any) => [row.id, row.company_ids]));
    const served = await readServedCompanyIds(runner.manager, tenantId, ids);
    assert.equal(served.size, ids.length);
    for (const id of ids) assert.deepEqual([...served.get(id)!].sort(), could.get(id) ?? (sql.get(byInterface.get(id)!.interface_instance_id!) as any).effective_company_ids);
    assert.ok([...served.values()].some((companies) => !companies.length) && [...could.values()].some((companies: any) => companies.length));
  });
}

void runSpecs('interface-instance-companies', [
  ['SQL, the read by ids, I3 in memory and reversed ends agree on 4,913 company combinations, with one destination and two', testParity],
]);
