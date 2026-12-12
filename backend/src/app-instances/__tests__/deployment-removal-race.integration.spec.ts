import 'dotenv/config';
import 'reflect-metadata';
import type { EntityManager, QueryRunner } from 'typeorm';
import { Application } from '../../applications/application.entity';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { InterfaceBindingsService } from '../../interface-bindings/interface-bindings.service';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { InterfaceBindingsManagementService } from '../../interfaces/services/interface-bindings.service';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import { AppInstance } from '../app-instance.entity';
import { AppInstancesService } from '../app-instances.service';

// Two guided removals at once, and a binding written during one (`application-company-removal.ts`,
// `binding-rule.ts`):
// - a deployment's removal and a restriction's change on the same interface, each with its preview's
//   fingerprint: the restriction waits for the deployment's locks (applications, deployments,
//   interfaces, in that order for both), then runs its own thread, without a deadlock;
// - a binding written on a deployment that a removal deletes: it waits for the removal's locks, then
//   is refused as naming an unknown deployment, never left on a deployment gone.
// - a shared deployment given a company, which then serves fewer companies: its thread takes the
//   same locks in the same order, beside a restriction's change on the same interface;
// - a change of a deployment's companies takes the removal's locks decided on its body, before it
//   reads what leaves, so a company that another write adds and this one then removes is never
//   removed outside them.

const SETTINGS = {
  getSettings: async () => ({ lifecycleStates: [{ code: 'active' }, { code: 'proposed' }] }),
  getSettingsForWrite: async () => ({ lifecycleStates: [{ code: 'active' }, { code: 'proposed' }], interfaceAuthModes: [] }),
  getClassificationCatalog: async () => ({ businessCriticalityLevels: [], cyberCriticalityLevels: [], dataClasses: [], recoveryWaves: [] }),
};

function services(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const repos = [
    manager.getRepository(InterfaceEntity), manager.getRepository(InterfaceLeg), manager.getRepository(InterfaceMiddlewareApplication),
    manager.getRepository(Application), manager.getRepository(InterfaceBinding), SETTINGS as any,
  ] as const;
  return {
    instances: new AppInstancesService(null as any, null as any, null as any, null as any, audit, SETTINGS as any),
    restrictions: new InterfaceBindingsManagementService(...repos, audit),
    bindings: new InterfaceBindingsService(repos[4], repos[0], repos[1], repos[2], manager.getRepository(AppInstance), repos[3], audit, SETTINGS as any),
  };
}

type World = { X: string; Y: string; A: string; B: string; xAB: string; xGroup: string; yB: string; yQa: string; I1: string; I4: string; i4Leg: string };

/**
 * Xerus and Yole (Armor A, Breizh B). Xerus: shared Production "Group", QA A+B. Yole: Production B,
 * shared QA. I1 Xerus → Yole restricted to Breizh, bound in production (Group → Yole B) and in QA
 * (QA A+B → Yole QA); I4 Xerus → Yole, without binding.
 */
async function seedWorld(runner: QueryRunner, tenantId: string): Promise<World> {
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const A = await company('Armor');
  const B = await company('Breizh');
  const app = async (name: string) => {
    const id = await one(`INSERT INTO applications (tenant_id, name) VALUES ($1, $2) RETURNING id`, [tenantId, name]);
    for (const c of [A, B]) await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, c]);
    return id;
  };
  const X = await app('Xerus');
  const Y = await app('Yole');
  const deployment = async (appId: string, environment: string, companies: string[], name: string | null = null) => {
    const id = await one(`INSERT INTO app_instances (tenant_id, application_id, environment, name) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, appId, environment, name]);
    for (const c of companies) await runner.query(`INSERT INTO app_instance_companies (tenant_id, application_id, app_instance_id, company_id) VALUES ($1, $2, $3, $4)`, [tenantId, appId, id, c]);
    return id;
  };
  const xGroup = await deployment(X, 'prod', [], 'Group');
  const xAB = await deployment(X, 'qa', [A, B]);
  const yB = await deployment(Y, 'prod', [B]);
  const yQa = await deployment(Y, 'qa', []);
  const intf = async (name: string) => {
    const id = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`, [tenantId, name, X, Y]);
    const leg = await one(
      `INSERT INTO interface_legs (tenant_id, interface_id, leg_type, from_role, to_role, trigger_type, integration_pattern, data_format, order_index)
       VALUES ($1, $2, 'direct', 'source', 'target', 'schedule', 'batch', 'json', 0) RETURNING id`, [tenantId, id]);
    return { id, leg };
  };
  const I1 = await intf('I1');
  const I4 = await intf('I4');
  await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, I1.id, B]);
  for (const [environment, source, target] of [['prod', xGroup, yB], ['qa', xAB, yQa]]) {
    await runner.query(
      `INSERT INTO interface_bindings (tenant_id, interface_id, interface_leg_id, environment, source_instance_id, target_instance_id) VALUES ($1, $2, $3, $4, $5, $6)`,
      [tenantId, I1.id, I1.leg, environment, source, target]);
  }
  return { X, Y, A, B, xAB, xGroup, yB, yQa, I1: I1.id, I4: I4.id, i4Leg: I4.leg };
}

/** A deployment's removal and a restriction's change on the same interface. */
async function deploymentAndRestriction() {
  await withRace('removal-deployment-restriction', async (race) => {
    const w = await race.seedWith((runner) => seedWorld(runner, race.tenantId));
    const opts = (m: EntityManager) => ({ manager: m, tenantId: race.tenantId });
    // QA A+B loses Breizh: its QA binding breaks. I1 restricted to Armor: Yole B's production binding breaks.
    const deploymentPreview = await race.seedWith((runner) => services(runner.manager).instances.previewUpdate(w.xAB, { company_ids: [w.A] }, null, opts(runner.manager)));
    const restrictionPreview = await race.seedWith((runner) => services(runner.manager).restrictions.previewCompanies(w.I1, [w.A], null, { manager: runner.manager }));
    assert.equal(deploymentPreview.removal.items.length, 1);
    assert.equal(restrictionPreview.removal.items.length, 1);

    const first = await race.open('deployment removal');
    const second = await race.open('restriction change');
    const gate = race.gate(first, { label: 'lock the interfaces', when: 'after', match: sql.lockOn('interfaces') });
    const firstWork = race.start(first, (m) => services(m).instances.update(w.xAB, { company_ids: [w.A], removal_fingerprint: deploymentPreview.removal.fingerprint }, null, opts(m)));
    assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
    const secondWork = race.start(second, (m) => services(m).restrictions.bulkReplaceCompanies(w.I1, [w.A], null, { manager: m, removalFingerprint: restrictionPreview.removal.fingerprint }));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the restriction waits for the deployment removal');
    gate.release();
    assertSucceeded(await settle(firstWork), 'deployment removal');
    assertSucceeded(await settle(secondWork), 'restriction change');
    const left = await race.read(`SELECT count(*)::int AS n FROM interface_bindings WHERE interface_id = $1`, [w.I1]);
    assert.equal(left[0].n, 0, 'each thread took its binding');
  });
}

/**
 * A shared deployment given a company, whose binding then breaks, and a restriction's change on the
 * same interface: the same locks in the same order as a removal of a company, no deadlock.
 */
async function sharedDeploymentAndRestriction() {
  await withRace('removal-shared-restriction', async (race) => {
    const w = await race.seedWith((runner) => seedWorld(runner, race.tenantId));
    const opts = (m: EntityManager) => ({ manager: m, tenantId: race.tenantId });
    // Yole's shared QA given Armor: its QA binding (I1, Breizh) breaks. I1 restricted to Armor: Yole B's production binding breaks.
    const deploymentPreview = await race.seedWith((runner) => services(runner.manager).instances.previewUpdate(w.yQa, { company_ids: [w.A] }, null, opts(runner.manager)));
    const restrictionPreview = await race.seedWith((runner) => services(runner.manager).restrictions.previewCompanies(w.I1, [w.A], null, { manager: runner.manager }));
    assert.equal(deploymentPreview.removal.items.length, 1, 'the shared deployment given a company has its thread');
    assert.equal(restrictionPreview.removal.items.length, 1);

    const first = await race.open('shared deployment given Armor');
    const second = await race.open('restriction change');
    const gate = race.gate(first, { label: 'lock the interfaces', when: 'after', match: sql.lockOn('interfaces') });
    const firstWork = race.start(first, (m) => services(m).instances.update(w.yQa, { company_ids: [w.A], removal_fingerprint: deploymentPreview.removal.fingerprint }, null, opts(m)));
    assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
    const secondWork = race.start(second, (m) => services(m).restrictions.bulkReplaceCompanies(w.I1, [w.A], null, { manager: m, removalFingerprint: restrictionPreview.removal.fingerprint }));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the restriction waits for the deployment\'s locks');
    gate.release();
    assertSucceeded(await settle(firstWork), 'shared deployment given Armor');
    assertSucceeded(await settle(secondWork), 'restriction change');
    const left = await race.read(`SELECT count(*)::int AS n FROM interface_bindings WHERE interface_id = $1`, [w.I1]);
    assert.equal(left[0].n, 0, 'each thread took its binding');
  });
}

/** A binding written on a deployment that a guided removal deletes. */
async function bindingDuringADeletion() {
  await withRace('removal-deployment-binding', async (race) => {
    const w = await race.seedWith((runner) => seedWorld(runner, race.tenantId));
    const opts = (m: EntityManager) => ({ manager: m, tenantId: race.tenantId });
    const preview = await race.seedWith((runner) => services(runner.manager).instances.previewUpdate(w.yB, { company_ids: [] }, null, opts(runner.manager)));
    const remover = await race.open('deletion of Yole B');
    const writer = await race.open('binding on Yole B');
    const gate = race.gate(remover, { label: 'lock the interfaces', when: 'after', match: sql.lockOn('interfaces') });
    const removal = race.start(remover, (m) => services(m).instances.update(w.yB, { company_ids: [], removal_fingerprint: preview.removal.fingerprint }, null, opts(m)));
    assert.equal(await progress(removal, { party: remover, gate }), 'gated');
    const write = race.start(writer, (m) => services(m).bindings.create(w.I4, { interface_leg_id: w.i4Leg, source_instance_id: w.xGroup, target_instance_id: w.yB }, race.tenantId, null, { manager: m }));
    assert.equal(await progress(write, { party: writer }), 'blocked', 'the binding waits for the removal');
    gate.release();
    const removed = await settle(removal);
    assert.ok(removed.ok && (removed.value as any).deleted === true, 'the deployment is deleted');
    const outcome = await settle(write);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 400, 'the binding is refused, its deployment gone');
    const rows = await race.read(`SELECT count(*)::int AS n FROM interface_bindings WHERE interface_id = $1`, [w.I4]);
    assert.equal(rows[0].n, 0);
  });
}

/** A change of companies without a thread waits for the removal's locks all the same (here an interface held). */
async function companiesAskedTakeTheLocks() {
  await withRace('removal-deployment-asked', async (race) => {
    const w = await race.seedWith((runner) => seedWorld(runner, race.tenantId));
    const holder = await race.open('interface held');
    const writer = await race.open('shared production given Breizh');
    const gate = race.gate(holder, { label: 'interface locked', when: 'after', match: sql.lockOn('interfaces') });
    const held = race.start(holder, (m) => m.query(`SELECT id FROM interfaces WHERE tenant_id = $1 AND id = $2 FOR UPDATE`, [race.tenantId, w.I1]));
    assert.equal(await progress(held, { party: holder, gate }), 'gated');
    const write = race.start(writer, (m) => services(m).instances.update(w.xGroup, { company_ids: [w.B] }, null, { manager: m, tenantId: race.tenantId }));
    assert.equal(await progress(write, { party: writer }), 'blocked', 'the change waits for the removal\'s locks');
    gate.release();
    assertSucceeded(await settle(held), 'interface held');
    assertSucceeded(await settle(write), 'the change');
  });
}

void runRaceSpecs('deployment-removal-race', [
  ['a change of companies takes the removal locks on its body', companiesAskedTakeTheLocks],
  ['a deployment removal and a restriction change', deploymentAndRestriction],
  ['a shared deployment given a company and a restriction change', sharedDeploymentAndRestriction],
  ['a binding written during a deletion', bindingDuringADeletion],
]);
