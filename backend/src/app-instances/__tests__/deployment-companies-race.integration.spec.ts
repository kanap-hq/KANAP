import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { Company } from '../../companies/company.entity';
import { CompaniesDeleteService } from '../../companies/companies-delete.service';
import { AppInstancesService } from '../app-instances.service';

// Two creations of the same deployment (environment, companies, name) at once: the second waits for
// the first (the application's row), then reads it and gets the coded refusal (409
// `deployment_environment_taken`), never the database's error at the commit. One deployment stays.
// Two writers without the application's lock (raw statements) that delete, or insert, two companies of
// one deployment at once: the key trigger locks the deployment first, so the second computes the key
// after the first commits, and the key stays that of the rows left. A company deleted while a
// deployment of an application used by the whole group comes to name it: the refusal is coded
// (`RECORD_IN_USE`), never the database's error at the commit.

function instances(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  return new AppInstancesService(null as any, null as any, null as any, null as any, audit, settings);
}

const codeOf = (error: any) => error?.getResponse?.()?.code;

async function twoCreationsOfTheSameDeployment() {
  await withRace('dep-twin-create', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
      const company = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Armor SA', 'FR', 'Brest') RETURNING id`, [race.tenantId]);
      const app = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Ledger') RETURNING id`, [race.tenantId]);
      await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [race.tenantId, app, company]);
      return { app, company };
    });
    const first = await race.open('first creation');
    const second = await race.open('second creation');
    const body = { environment: 'prod', company_ids: [w.company], name: 'Europe' };
    // The first one stops once its deployment and its companies are written, before its commit.
    const gate = race.gate(first, { label: 'companies written', when: 'after', match: sql.insertInto('app_instance_companies') });
    const firstWork = race.start(first, (m) => instances(m).create(w.app, body, null, { manager: m, tenantId: race.tenantId }));
    assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
    const secondWork = race.start(second, (m) => instances(m).create(w.app, body, null, { manager: m, tenantId: race.tenantId }));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second creation waits for the first');
    gate.release();
    assertSucceeded(await settle(firstWork), 'first creation');
    const outcome = await settle(secondWork);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'deployment_environment_taken',
      `the second one is refused with the coded answer: ${(outcome as any).error?.message}`);
    const [{ n }] = await race.read(`SELECT count(*)::int AS n FROM app_instances WHERE tenant_id = $1 AND application_id = $2`, [race.tenantId, w.app]);
    assert.equal(n, 1, 'one deployment stays');
  });
}

/**
 * A writer that takes no lock (a raw insert) holds the same shared production uncommitted: the
 * service's check cannot see it, its key check waits for it, then the database's refusal comes back
 * as the same coded answer.
 */
async function aWriterWithoutTheLock() {
  await withRace('dep-twin-raw', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const [{ id }] = await runner.query(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Ledger') RETURNING id`, [race.tenantId]);
      return { app: String(id) };
    });
    const raw = await race.open('raw insert');
    const service = await race.open('service creation');
    const gate = race.gate(raw, { label: 'row inserted', when: 'after', match: sql.insertInto('app_instances') });
    const rawWork = race.start(raw, (m) => m.query(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod')`, [race.tenantId, w.app]));
    assert.equal(await progress(rawWork, { party: raw, gate }), 'gated');
    const serviceWork = race.start(service, (m) => instances(m).create(w.app, { environment: 'prod' }, null, { manager: m, tenantId: race.tenantId }));
    assert.equal(await progress(serviceWork, { party: service }), 'blocked', 'the key check waits for the uncommitted row');
    gate.release();
    assertSucceeded(await settle(rawWork), 'raw insert');
    const outcome = await settle(serviceWork);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'deployment_environment_taken',
      `the database's refusal is the coded answer: ${(outcome as any).error?.message}`);
  });
}

/** The key stored and the key of the rows, as the trigger computes it. */
async function keys(race: { read: (text: string, params?: unknown[]) => Promise<any[]> }, instance: string) {
  const [row] = await race.read(
    `SELECT (SELECT company_set_key FROM app_instances WHERE id = $1) AS stored,
            (SELECT CASE WHEN count(*) = 0 THEN '' ELSE md5(string_agg(company_id::text, ',' ORDER BY company_id::text COLLATE "C")) END
               FROM app_instance_companies WHERE app_instance_id = $1) AS actual`,
    [instance],
  );
  return row as { stored: string; actual: string };
}

async function concurrentCompanyRows(kind: 'delete' | 'insert') {
  await withRace(`dep-key-${kind}`, async (race) => {
    const w = await race.seedWith(async (runner) => {
      const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
      const ids: string[] = [];
      for (const name of ['Armor SA', 'Breizh SAS', 'Cornouaille SARL']) {
        ids.push(await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [race.tenantId, name]));
      }
      const app = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Ledger') RETURNING id`, [race.tenantId]);
      for (const c of ids) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [race.tenantId, app, c]);
      const d = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [race.tenantId, app]);
      const held = kind === 'delete' ? ids : [ids[2]];
      for (const c of held) await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [race.tenantId, app, d, c]);
      return { A: ids[0], B: ids[1], app, d };
    });
    const write = kind === 'delete'
      ? (company: string) => (m: EntityManager) => m.query(`DELETE FROM app_instance_companies WHERE tenant_id = $1 AND app_instance_id = $2 AND company_id = $3`, [race.tenantId, w.d, company])
      : (company: string) => (m: EntityManager) => m.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [race.tenantId, w.app, w.d, company]);
    const first = await race.open(`${kind} A`);
    const second = await race.open(`${kind} B`);
    const match = kind === 'delete' ? sql.deleteFrom('app_instance_companies') : sql.insertInto('app_instance_companies');
    const gate = race.gate(first, { label: `A ${kind}d`, when: 'after', match });
    const firstWork = race.start(first, write(w.A));
    assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
    const secondWork = race.start(second, write(w.B));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second writer waits for the deployment row');
    gate.release();
    assertSucceeded(await settle(firstWork), `first ${kind}`);
    assertSucceeded(await settle(secondWork), `second ${kind}`);
    const { stored, actual } = await keys(race, w.d);
    assert.equal(stored, actual, 'the key is that of the rows left');
  });
}

async function companyDeletedWhileADeploymentNamesIt() {
  await withRace('dep-company-delete', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
      const company = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Armor SA', 'FR', 'Brest') RETURNING id`, [race.tenantId]);
      const app = await one(`INSERT INTO applications (tenant_id, name, all_companies) VALUES ($1, 'Ledger', true) RETURNING id`, [race.tenantId]);
      await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [race.tenantId, app, company]);
      const d = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [race.tenantId, app]);
      return { company, app, d };
    });
    const deleter = await race.open('company delete');
    const writer = await race.open('deployment names it');
    const gate = race.gate(deleter, { label: 'checked, before the delete', when: 'before', match: sql.deleteFrom('application_companies') });
    const deletion = race.start(deleter, (m) => new CompaniesDeleteService(m.getRepository(Company), new AuditService(m.getRepository(AuditLog))).delete(w.company, { manager: m }));
    assert.equal(await progress(deletion, { party: deleter, gate }), 'gated');
    assertSucceeded(await settle(race.start(writer, (m) => m.query(
      `INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`,
      [race.tenantId, w.app, w.d, w.company],
    ))), 'the deployment names the company');
    gate.release();
    const outcome = await settle(deletion);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'RECORD_IN_USE',
      `the delete is refused with its code: ${(outcome as any).error?.message}`);
  });
}

void runRaceSpecs('deployment-companies-race', [
  ['two raw deletes of companies of one deployment', () => concurrentCompanyRows('delete')],
  ['two raw inserts of companies of one deployment', () => concurrentCompanyRows('insert')],
  ['a company deleted while a deployment comes to name it', companyDeletedWhileADeploymentNamesIt],
  ['two creations of the same deployment', twoCreationsOfTheSameDeployment],
  ['a writer without the lock', aWriterWithoutTheLock],
]);
