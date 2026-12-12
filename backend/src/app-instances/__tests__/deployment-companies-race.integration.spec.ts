import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { AppInstancesService } from '../app-instances.service';

// Two creations of the same deployment (environment, companies, name) at once: the second waits for
// the first (the application's row), then reads it and gets the coded refusal (409
// `deployment_environment_taken`), never the database's error at the commit. One deployment stays.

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

void runRaceSpecs('deployment-companies-race', [
  ['two creations of the same deployment', twoCreationsOfTheSameDeployment],
  ['a writer without the lock', aWriterWithoutTheLock],
]);
