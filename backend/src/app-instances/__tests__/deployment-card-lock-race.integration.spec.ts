import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager } from 'typeorm';
import { Application } from '../../applications/application.entity';
import { ApplicationsOwnersService } from '../../applications/services/applications-owners.service';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, pgCode, progress, runRaceSpecs, settle, sql, withRace, type Outcome } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { AppInstancesService, lockApplicationDeployments } from '../app-instances.service';

// The approval of an assistant's card on an application's deployments locks them as the Deployments
// tab's writers do (`lockApplicationDeployments`): the guided removal's locks when the card changes a
// deployment's companies, then the application, then the deployment rows. Against the screen's
// change of the same deployment, a card that changes a field or creates a deployment makes the screen
// wait on the application; a card that makes a deployment shared makes a company's removal from the
// application wait on the applications. Neither side ends in a deadlock (it used to: the card locked
// the deployment rows first, then the application).

function services(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  return {
    instances: new AppInstancesService(null as any, null as any, null as any, null as any, audit, settings),
    owners: new ApplicationsOwnersService(manager.getRepository(Application), audit),
  };
}

type World = { app: string; d: string; A: string; B: string; C: string };

async function seedWorld(race: Parameters<Parameters<typeof withRace>[1]>[0]): Promise<World> {
  return race.seedWith(async (runner) => {
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const ids: string[] = [];
    for (const name of ['Armor SA', 'Breizh SAS', 'Cornouaille SARL']) {
      ids.push(await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [race.tenantId, name]));
    }
    const app = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, 'Ledger') RETURNING id`, [race.tenantId]);
    for (const c of ids) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [race.tenantId, app, c]);
    const d = await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [race.tenantId, app]);
    await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [race.tenantId, app, d, ids[0]]);
    return { app, d, A: ids[0], B: ids[1], C: ids[2] };
  });
}

function noDeadlock(outcomes: Outcome[]) {
  assert.ok(!outcomes.some((outcome) => !outcome.ok && pgCode(outcome.error) === '40P01'), 'a side ended in a deadlock (40P01)');
}

/**
 * The card's write after its locks, against the screen's change of the deployment `d` (or, for the
 * card that makes it shared, the removal of Cornouaille from the application).
 */
async function cardAgainstScreen(tag: string, card: 'field' | 'create' | 'shared') {
  await withRace(tag, async (race) => {
    const w = await seedWorld(race);
    const opts = (m: EntityManager) => ({ manager: m, tenantId: race.tenantId });
    const kad = await race.open('card approval');
    const screen = await race.open('screen');
    const gate = race.gate(kad, { label: 'deployments locked', when: 'after', match: sql.lockOn('app_instances') });
    const kadWork = race.start(kad, async (m) => {
      assert.ok(await lockApplicationDeployments(m, race.tenantId, w.app, card === 'shared' ? w.d : null));
      if (card === 'field') return services(m).instances.update(w.d, { notes: 'card' }, null, opts(m));
      if (card === 'create') return services(m).instances.create(w.app, { environment: 'qa' }, null, opts(m));
      return services(m).instances.update(w.d, { shared: true }, null, opts(m));
    });
    assert.equal(await progress(kadWork, { party: kad, gate }), 'gated', 'harness: the card holds its locks');
    const screenWork = race.start(screen, (m): Promise<unknown> => (card === 'shared'
      ? services(m).owners.replaceCompaniesAndDepartments(w.app, { company_ids: [w.A, w.B] }, null, { manager: m })
      : services(m).instances.update(w.d, { notes: 'screen' }, null, opts(m))));
    assert.equal(await progress(screenWork, { party: screen }), 'blocked', 'the screen waits for the card on the application');
    gate.release();
    const outcomes = await Promise.all([settle(kadWork), settle(screenWork)]);
    noDeadlock(outcomes);
    assertSucceeded(outcomes[0], 'the card');
    assertSucceeded(outcomes[1], 'the screen');
  });
}

void runRaceSpecs('deployment-card-lock-race', [
  ['a card changing a field against the screen', () => cardAgainstScreen('dep-card-field', 'field')],
  ['a card creating a deployment against the screen', () => cardAgainstScreen('dep-card-create', 'create')],
  ['a card making a deployment shared against a company removal', () => cardAgainstScreen('dep-card-shared', 'shared')],
]);
