import 'dotenv/config';
import 'reflect-metadata';
import { randomUUID } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { InterfaceBinding } from '../../interface-bindings/interface-binding.entity';
import { seedApps, seedInterface } from '../../interfaces/__tests__/interface-seed-helpers';
import { InterfaceEntity } from '../../interfaces/interface.entity';
import { InterfaceLeg } from '../../interfaces/interface-leg.entity';
import { InterfaceMiddlewareApplication } from '../../interfaces/interface-middleware-application.entity';
import { outOfRuleSql } from '../../interfaces/interface-companies';
import { InterfaceBindingsManagementService } from '../../interfaces/services/interface-bindings.service';
import { InterfacesCrudService } from '../../interfaces/services/interfaces-crud.service';
import { assert, assertSucceeded, httpStatus, progress, runRaceSpecs, settle, sql, withRace } from '../../spend/__tests__/race-harness';
import { Application } from '../application.entity';
import { ApplicationsOwnersService } from '../services/applications-owners.service';

// The locks of removing a company from an application, against the other writers of an interface's
// restriction (`application-company-removal.ts`, `interface-companies.ts`):
// - two removals of the same company from both applications of a restricted interface: the second
//   waits for the first, then finds the thread the first left (409), and the restriction never names
//   a company that neither application holds;
// - a restriction written while a guided removal holds its locks: both end, without a deadlock (the
//   removal locks the application and the other applications in one id order, as the restriction's
//   writer does);
// - a change of an interface's source while a restriction gains a company of the former source: the
//   change waits for the restriction, then refuses the company that would leave the rule (400).

const SETTINGS = {
  getSettings: async () => ({ lifecycleStates: [{ code: 'active' }] }),
  getClassificationCatalog: async () => ({ businessCriticalityLevels: [], cyberCriticalityLevels: [], dataClasses: [], recoveryWaves: [] }),
};

function services(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const repos = [
    manager.getRepository(InterfaceEntity),
    manager.getRepository(InterfaceLeg),
    manager.getRepository(InterfaceMiddlewareApplication),
    manager.getRepository(Application),
    manager.getRepository(InterfaceBinding),
    SETTINGS as any,
  ] as const;
  const crud = new InterfacesCrudService(...repos, audit, { deleteForEntity: async () => undefined } as any, {} as any, {} as any);
  const owners = new ApplicationsOwnersService(manager.getRepository(Application), audit, crud as any);
  const restrictions = new InterfaceBindingsManagementService(...repos, audit);
  return { owners, crud, restrictions };
}

type World = { low: string; high: string; other: string; X: string; Y: string; intf: (source: string, target: string, restriction: string[]) => Promise<string> };

/** Two applications whose ids are in a known order (`low` < `high`), a third one, and two companies. */
async function seedWorld(runner: QueryRunner, tenantId: string): Promise<World> {
  const one = async (text: string, params: unknown[]) => String((await runner.query(text, params))[0].id);
  const company = (name: string) => one(`INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Brest') RETURNING id`, [tenantId, name]);
  const X = await company('Company X');
  const Y = await company('Company Y');
  const [low, high, other] = [randomUUID(), randomUUID(), randomUUID()].sort();
  for (const [id, name] of [[low, 'Low'], [high, 'High'], [other, 'Other']]) {
    await runner.query(`INSERT INTO applications (id, tenant_id, name) VALUES ($1, $2, $3)`, [id, tenantId, name]);
  }
  let n = 0;
  const intf = async (source: string, target: string, restriction: string[]) => {
    n += 1;
    const id = await one(
      `INSERT INTO interfaces (tenant_id, name, business_purpose, source_application_id, target_application_id, data_category, integration_route_type, lifecycle)
       VALUES ($1, $2, 'Purpose', $3, $4, 'master_data', 'direct', 'active') RETURNING id`,
      [tenantId, `Interface ${n}`, source, target],
    );
    for (const companyId of restriction) await runner.query(`INSERT INTO interface_companies (tenant_id, interface_id, company_id) VALUES ($1, $2, $3)`, [tenantId, id, companyId]);
    return id;
  };
  return { low, high, other, X, Y, intf };
}

async function holds(runner: QueryRunner, tenantId: string, appId: string, companies: string[]) {
  for (const companyId of companies) {
    await runner.query(`INSERT INTO application_companies (tenant_id, application_id, company_id) VALUES ($1, $2, $3)`, [tenantId, appId, companyId]);
  }
}

/** The restriction links that name a company of neither application of their interface. */
async function outOfRule(read: (text: string) => Promise<Array<{ n: number }>>): Promise<number> {
  const [row] = await read(`SELECT count(*)::int AS n FROM interface_companies r JOIN interfaces i ON i.tenant_id = r.tenant_id AND i.id = r.interface_id WHERE ${outOfRuleSql('r', 'i')}`);
  return row.n;
}

const codeOf = (error: any) => error?.getResponse?.()?.code;

/** Two removals of X, from both applications of an interface restricted to X. */
async function twoRemovalsOfTheSameCompany() {
  await withRace('co-removal-both', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const world = await seedWorld(runner, race.tenantId);
      await holds(runner, race.tenantId, world.high, [world.X, world.Y]);
      await holds(runner, race.tenantId, world.low, [world.X, world.Y]);
      await world.intf(world.high, world.low, [world.X]);
      return world;
    });
    const first = await race.open('removal on high');
    const second = await race.open('removal on low');
    // The first removal stops after its thread (empty: low still holds X), before it writes.
    const gate = race.gate(first, { label: 'remove the company', when: 'before', match: sql.deleteFrom('application_companies') });
    const firstWork = race.start(first, (m) => services(m).owners.replaceCompaniesAndDepartments(w.high, { company_ids: [w.Y] }, null, { manager: m }));
    assert.equal(await progress(firstWork, { party: first, gate }), 'gated');
    const secondWork = race.start(second, (m) => services(m).owners.replaceCompaniesAndDepartments(w.low, { company_ids: [w.Y] }, null, { manager: m }));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second removal waits for the first');
    gate.release();
    assertSucceeded(await settle(firstWork), 'removal on high');
    const outcome = await settle(secondWork);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 409 && codeOf(outcome.error) === 'APPLICATION_COMPANY_REMOVAL_HAS_EFFECTS',
      'the second one now takes the interface with it: refused without the preview');
    assert.equal(await outOfRule((text) => race.read(text)), 0, 'no restriction names a company of neither application');
  });
}

/** A restriction written on another interface of the same two applications while a guided removal holds its locks. */
async function restrictionDuringARemoval() {
  await withRace('co-removal-restriction', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const world = await seedWorld(runner, race.tenantId);
      await holds(runner, race.tenantId, world.high, [world.X, world.Y]);
      await holds(runner, race.tenantId, world.low, [world.Y]);
      const narrowed = await world.intf(world.high, world.low, [world.X, world.Y]);
      const free = await world.intf(world.low, world.high, []);
      return { ...world, narrowed, free };
    });
    const body = { company_ids: [w.Y] };
    const { removal } = await race.seedWith((runner) => services(runner.manager).owners.previewCompaniesAndDepartments(w.high, body, null, { manager: runner.manager }));
    assert.deepEqual(removal.items.map((item) => [item.id, item.action]), [[w.narrowed, 'remove_companies']]);

    const remover = await race.open('guided removal on high');
    const writer = await race.open('restriction of the other interface');
    // The removal holds its applications (low before high, as the restriction's writer takes them).
    const gate = race.gate(remover, { label: 'lock the applications', when: 'after', match: sql.lockOn('applications') });
    const removalWork = race.start(remover, (m) => services(m).owners.replaceCompaniesAndDepartments(w.high, { ...body, removal_fingerprint: removal.fingerprint }, null, { manager: m }));
    assert.equal(await progress(removalWork, { party: remover, gate }), 'gated');
    const writeWork = race.start(writer, (m) => services(m).restrictions.bulkReplaceCompanies(w.free, [w.Y], null, { manager: m }));
    assert.equal(await progress(writeWork, { party: writer }), 'blocked', 'the restriction waits for the removal');
    gate.release();
    assertSucceeded(await settle(removalWork), 'guided removal');
    assertSucceeded(await settle(writeWork), 'restriction');
    const links = await race.read(`SELECT interface_id::text AS id, company_id::text AS company FROM interface_companies ORDER BY 1`);
    assert.deepEqual(links.map((row) => [row.id, row.company]).sort(), [[w.narrowed, w.Y], [w.free, w.Y]].sort());
  });
}

/** A change of an interface's source while a restriction gains a company of the former source only. */
async function sourceChangeDuringARestriction() {
  await withRace('co-source-change', async (race) => {
    const w = await race.seedWith(async (runner) => {
      const world = await seedWorld(runner, race.tenantId);
      await holds(runner, race.tenantId, world.low, [world.X]);
      return { ...world, id: await world.intf(world.low, world.high, []) };
    });
    const writer = await race.open('restriction to X');
    const editor = await race.open('change of the source');
    const gate = race.gate(writer, { label: 'add X', when: 'after', match: sql.insertInto('interface_companies') });
    const writeWork = race.start(writer, (m) => services(m).restrictions.bulkReplaceCompanies(w.id, [w.X], null, { manager: m }));
    assert.equal(await progress(writeWork, { party: writer, gate }), 'gated');
    const editWork = race.start(editor, (m) => services(m).crud.update(w.id, { source_application_id: w.other }, race.tenantId, null, { manager: m }));
    assert.equal(await progress(editWork, { party: editor }), 'blocked', 'the change waits for the restriction');
    gate.release();
    assertSucceeded(await settle(writeWork), 'restriction');
    const outcome = await settle(editWork);
    assert.ok(!outcome.ok && httpStatus(outcome.error) === 400 && codeOf(outcome.error) === 'INTERFACE_COMPANY_OUTSIDE_APPLICATIONS',
      'X would be a company of neither application: the change is refused');
    assert.equal(await outOfRule((text) => race.read(text)), 0);
  });
}

async function bulkEditWithoutEffects() {
  await withRace('company-bulk-no-effects', async (race) => {
    const { tenantId } = race;
    const { source, company, connection } = await race.seedWith(async (runner) => {
      const apps = await seedApps(runner, tenantId);
      const { bindingId } = await seedInterface(runner, tenantId, apps, { name: 'Orders' });
      const [{ id: company }, { id: removed }] = await runner.query(
        "INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1,'A','FR','Brest'), ($1,'B','FR','Brest') RETURNING id", [tenantId]);
      await holds(runner, tenantId, apps.source, [company, removed]);
      await holds(runner, tenantId, apps.target, [company]);
      const [{ id: connection }] = await runner.query(
        "INSERT INTO connections (tenant_id, name, topology) VALUES ($1,'Orders','server_to_server') RETURNING id", [tenantId]);
      await runner.query('INSERT INTO interface_connection_links (tenant_id, interface_binding_id, connection_id) VALUES ($1,$2,$3)',
        [tenantId, bindingId, connection]);
      return { source: apps.source, company, connection };
    });
    const holder = await race.open('connection writer');
    const bulk = await race.open('bulk edit');
    const held = race.gate(holder, { match: sql.lockOn('connections'), when: 'after', label: 'connection held' });
    const write = race.start(holder, (m) => m.query(
      'SELECT id FROM connections WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, connection]));
    assert.equal(await progress(write, { party: holder, gate: held }), 'gated');
    const edit = race.start(bulk, (manager) => services(manager).owners.bulkReplaceCompanies(source, [company], null, { manager }));
    assert.equal(await progress(edit, { party: bulk }), 'settled', 'the check cannot remove bindings and takes no connection lock');
    held.release();
    await Promise.all([edit, write]);
  });
}

void runRaceSpecs('application-company-removal-race', [
  ['a bulk edit without effects can proceed while its connection is locked', bulkEditWithoutEffects],
  ['two removals of the same company', twoRemovalsOfTheSameCompany],
  ['a restriction written during a guided removal', restrictionDuringARemoval],
  ['a change of source during a restriction', sourceChangeDuringARestriction],
]);
