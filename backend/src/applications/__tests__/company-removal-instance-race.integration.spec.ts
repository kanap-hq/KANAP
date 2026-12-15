// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager, QueryRunner } from 'typeorm';
import { seedPerson } from '../../audit/__tests__/record-history.fixtures';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceInstanceCommandsService } from '../../interface-bindings/interface-instance-commands.service';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, sql, withRace, type Race } from '../../spend/__tests__/race-harness';
import { Tenant } from '../../tenants/tenant.entity';
import { Application } from '../application.entity';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

// T11 (§ 8.2): the guided removal of a company from an application against the command that
// restricts an instance of the same interface, on two connections of committed data. Whichever runs
// first, the other waits for its locks; the final rows keep rule I3 and the restriction within the
// companies of the interface, or the second one answers with its refusal and writes nothing.

function wiring(mg: EntityManager) {
  const audit = new AuditService(mg.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(mg.getRepository(Tenant), mg.getRepository(Location), audit);
  const crud = new InterfacesCrudService(mg.getRepository(InterfaceEntity), mg.getRepository(InterfaceLeg), mg.getRepository(InterfaceMiddlewareApplication),
    mg.getRepository(Application), mg.getRepository(InterfaceBinding), settings, audit, { deleteForEntity: async () => undefined } as any, {} as any, {} as any);
  return { owners: new ApplicationsOwnersService(mg.getRepository(Application), audit, crud as any), commands: new InterfaceInstanceCommandsService(settings) };
}

/** Xerus and Yole at Armor and Breizh, shared production deployments, one interface with one instance (`restriction`: its companies). */
async function seedWorld(race: Race, restriction: 'none' | 'both' = 'none') {
  const person = await race.seedWith((r) => seedPerson(r, race.tenantId, { first: 'Ada', last: 'Race' }, { applications: 'member' }));
  const actor = { tenantId: race.tenantId, userId: person.id, permissions: { applications: 'member' as const }, isAdmin: false };
  const world = await race.seedWith(async (runner: QueryRunner) => {
    const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
    const t = race.tenantId;
    const A = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Armor', 'FR', 'Brest') RETURNING id`, [t]);
    const B = await one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Breizh', 'FR', 'Brest') RETURNING id`, [t]);
    const app = async (name: string) => {
      const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [t, name]);
      await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [t, id, A, B]);
      return { id, prod: await one(`INSERT INTO app_instances (tenant_id, application_id, environment) VALUES ($1, $2, 'prod') RETURNING id`, [t, id]) };
    };
    const [X, Y] = [await app('Xerus'), await app('Yole')];
    const intf = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, 'Stock', 'Stock', $2, $3, 'operational', 'direct', 'active') RETURNING id`, [t, X.id, Y.id]);
    const leg = await one(`INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
      VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [t, intf]);
    const instance = await one(`INSERT INTO interface_instances (tenant_id, interface_id, environment, lifecycle) VALUES ($1, $2, 'prod', 'active') RETURNING id`, [t, intf]);
    if (restriction === 'both') {
      await runner.query(`INSERT INTO interface_instance_companies (tenant_id, interface_instance_id, company_id) VALUES ($1, $2, $3), ($1, $2, $4)`, [t, instance, A, B]);
    }
    await runner.query(`INSERT INTO interface_bindings (tenant_id, interface_id, interface_instance_id, interface_leg_id, environment, source_instance_id, target_instance_id)
      VALUES ($1, $2, $3, $4, 'prod', $5, $6)`, [t, intf, instance, leg, X.prod, Y.prod]);
    return { A, B, Y: Y.id, instance };
  });
  return { ...world, actor };
}

const codeOf = (error: any) => error?.getResponse?.()?.code;
const restrictB = (w: Awaited<ReturnType<typeof seedWorld>>) => (mg: EntityManager) =>
  wiring(mg).commands.apply({ operation: 'update_instance', interface_instance_id: w.instance, company_ids: [w.B] }, w.actor, { manager: mg });
const removeB = (w: Awaited<ReturnType<typeof seedWorld>>) => (mg: EntityManager) =>
  wiring(mg).owners.replaceCompaniesAndDepartments(w.Y, { company_ids: [w.A] }, null, { manager: mg });
/** The preview of removing Breizh from Yole, then its confirmation with the fingerprint, by the person. */
const previewB = (w: Awaited<ReturnType<typeof seedWorld>>) => (mg: EntityManager) =>
  wiring(mg).owners.previewCompaniesAndDepartments(w.Y, { company_ids: [w.A] }, w.actor.userId, { manager: mg });
const confirmB = (w: Awaited<ReturnType<typeof seedWorld>>, fingerprint: string | null) => (mg: EntityManager) =>
  wiring(mg).owners.replaceCompaniesAndDepartments(w.Y, { company_ids: [w.A], removal_fingerprint: fingerprint }, w.actor.userId, { manager: mg });
const renameInstance = (w: Awaited<ReturnType<typeof seedWorld>>) => (mg: EntityManager) =>
  wiring(mg).commands.apply({ operation: 'update_instance', interface_instance_id: w.instance, name: 'North' }, w.actor, { manager: mg });
const stateOf = async (race: Race, w: Awaited<ReturnType<typeof seedWorld>>) => ({
  restriction: (await race.read(`SELECT company_id::text AS id FROM interface_instance_companies WHERE interface_instance_id = $1 ORDER BY 1`, [w.instance])).map((row) => row.id),
  yole: (await race.read(`SELECT company_id::text AS id FROM application_companies WHERE application_id = $1 ORDER BY 1`, [w.Y])).map((row) => row.id),
});

/** The restriction first: the removal waits, then finds the restriction it would empty, and refuses. */
async function restrictionThenRemoval() {
  await withRace('removal-instance-first', async (race) => {
    const w = await seedWorld(race);
    const writer = await race.open('restrict the instance to Breizh');
    const remover = await race.open('remove Breizh from Yole');
    const gate = race.gate(writer, { label: 'restriction written', when: 'after', match: sql.insertInto('interface_instance_companies') });
    const write = race.start(writer, restrictB(w));
    assert.equal(await progress(write, { party: writer, gate }), 'gated');
    const removal = race.start(remover, removeB(w));
    assert.equal(await progress(removal, { party: remover }), 'blocked', 'the removal waits for the command');
    gate.release();
    assertSucceeded(await settle(write), 'command');
    const outcome = await settle(removal);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS'
      && (outcome.error as any).getResponse().removal.blockers.some((b: { code: string }) => b.code === 'INTERFACE_INSTANCE_RESTRICTION_EMPTIED'),
    'the removal now empties the restriction: refused with its thread');
    assert.deepEqual(await stateOf(race, w), { restriction: [w.B], yole: [w.A, w.B].sort() }, 'nothing widened, nothing removed');
  });
}

/** A preview read before a command changes the restriction it measured: its confirmation answers 409, nothing written. */
async function previewThenRestriction() {
  await withRace('removal-instance-preview', async (race) => {
    const w = await seedWorld(race, 'both');
    const remover = await race.open('remove Breizh from Yole');
    const writer = await race.open('restrict the instance to Breizh');
    const { removal } = await race.start(remover, previewB(w));
    assert.deepEqual(removal.items.map((item) => [item.type, item.id]), [['interface_instance', w.instance]]);
    assertSucceeded(await settle(race.start(writer, restrictB(w))), 'command');
    const outcome = await settle(race.start(remover, confirmB(w, removal.fingerprint)));
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'APPLICATION_COMPANY_REMOVAL_CHANGED', 'the plan changed');
    assert.deepEqual(await stateOf(race, w), { restriction: [w.B], yole: [w.A, w.B].sort() }, 'nothing written');
  });
}

/** A command on the instance first: the removal that narrows it waits, then narrows what the command left. */
async function commandThenNarrowing() {
  await withRace('removal-instance-narrow-second', async (race) => {
    const w = await seedWorld(race, 'both');
    const remover = await race.open('remove Breizh from Yole');
    const writer = await race.open('rename the instance');
    const { removal } = await race.start(remover, previewB(w));
    const gate = race.gate(writer, { label: 'instance renamed', when: 'after', match: (text) => /UPDATE interface_instances SET name/.test(text) });
    const write = race.start(writer, renameInstance(w));
    assert.equal(await progress(write, { party: writer, gate }), 'gated');
    const narrowing = race.start(remover, confirmB(w, removal.fingerprint));
    assert.equal(await progress(narrowing, { party: remover }), 'blocked', 'the removal waits for the command');
    gate.release();
    assertSucceeded(await settle(write), 'command');
    assertSucceeded(await settle(narrowing), 'removal');
    assert.deepEqual(await stateOf(race, w), { restriction: [w.A], yole: [w.A] }, 'narrowed within the interface\'s companies');
    const [instance] = await race.read(`SELECT name FROM interface_instances WHERE id = $1`, [w.instance]);
    assert.equal(instance?.name, 'North', 'the command\'s change kept');
  });
}

/** The narrowing first: the command waits, then finds Breizh outside the interface's companies, and refuses. */
async function narrowingThenRestriction() {
  await withRace('removal-instance-narrow-first', async (race) => {
    const w = await seedWorld(race, 'both');
    const remover = await race.open('remove Breizh from Yole');
    const writer = await race.open('restrict the instance to Breizh');
    const { removal } = await race.start(remover, previewB(w));
    const gate = race.gate(remover, { label: 'company removed', when: 'after', match: sql.deleteFrom('application_companies') });
    const narrowing = race.start(remover, confirmB(w, removal.fingerprint));
    assert.equal(await progress(narrowing, { party: remover, gate }), 'gated');
    const write = race.start(writer, restrictB(w));
    assert.equal(await progress(write, { party: writer }), 'blocked', 'the command waits for the removal');
    gate.release();
    assertSucceeded(await settle(narrowing), 'removal');
    const outcome = await settle(write);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 400 && codeOf(outcome.error) === 'INTERFACE_INSTANCE_COMPANIES_OUT_OF_SCOPE',
      'Breizh is no longer a company of the interface: refused');
    assert.deepEqual(await stateOf(race, w), { restriction: [w.A], yole: [w.A] }, 'the restriction narrowed, nothing outside the interface\'s companies');
  });
}

void runRaceSpecs('company-removal-instance-race', [
  ['a restriction of an instance, then a removal', restrictionThenRemoval],
  ['a preview, a restriction, then the confirmation', previewThenRestriction],
  ['a command on the instance, then a narrowing', commandThenNarrowing],
  ['a narrowing, then a restriction of the instance', narrowingThenRestriction],
]);
