import 'dotenv/config';
import 'reflect-metadata';
import { randomBytes } from 'node:crypto';
import type { EntityManager, QueryRunner } from 'typeorm';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { Location } from '../../locations/location.entity';
import { Tenant } from '../../tenants/tenant.entity';
import { assert, assertSucceeded, progress, runRaceSpecs, settle, withRace } from '../../spend/__tests__/race-harness';
import { seedRoute, services as interfaceServices } from '../../interfaces/__tests__/interface-instance.fixtures';
import { Application } from '../application.entity';
import { ApplicationsCrudService } from '../services/applications-crud.service';
import { ApplicationsListService } from '../services/applications-list.service';
import { ApplicationsOwnersService } from '../services/applications-owners.service';
import { ApplicationsService } from '../services/applications.service';
import { ApplicationsResidencyService } from '../services/applications-residency.service';
import { ApplicationsCsvService } from '../applications-csv.service';
import { CsvExportService } from '../../common/csv/csv-export.service';
import { CsvImportService } from '../../common/csv/csv-import.service';
import { CsvJsonValidators } from '../../common/csv/csv-json-validators';
import { CsvResolverService } from '../../common/csv/csv-resolver.service';

// The locks of "Change the selection" on applications (lot F2 of 26.11.8, review fixes):
// - B1: every writer of an application's owners locks the application first, as the change in bulk
//   does: the owners saved from the application page while a change in bulk holds the application
//   wait for it, then write, with no deadlock.
// - B2: the change in bulk and the update of one application take the tenant row FOR NO KEY UPDATE,
//   which serializes the classification catalog and leaves alone the foreign key checks of the
//   tenant's other tables: an unrelated insert of the tenant does not wait for a count or a write.
//   A settings save still waits.
// - B3 (lot I3 of 26.11.9, review 4, C3): the data residency saved from the application page locks the
//   application first, as the writers of its owners: while a load of the applications import holds the
//   application, the page waits for it, then writes, with no deadlock (the page used to delete the
//   residency, its trigger then waiting for the application the load held, while the load waited for
//   the rows the page deleted).

function services(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const repo = manager.getRepository(Application);
  const crud = new ApplicationsCrudService(repo, audit, null as any, settings, null as any);
  const owners = new ApplicationsOwnersService(repo, audit);
  const svc = new ApplicationsService(new ApplicationsListService(repo), crud, owners, null as any, null as any, null as any, null as any);
  return { svc, owners, settings };
}

async function seedApplication(runner: QueryRunner, tenantId: string) {
  const [role] = await runner.query(
    `INSERT INTO roles (tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
     VALUES ($1, 'Race', 'Race', false, false, now(), now()) RETURNING id`,
    [tenantId],
  );
  const people: string[] = [];
  for (const name of ['ana', 'ben']) {
    const [user] = await runner.query(
      `INSERT INTO users (tenant_id, first_name, last_name, email, password_hash, role_id, mfa_enabled, status, created_at, updated_at)
       VALUES ($1, $2, 'Race', $3, null, $4, false, 'enabled', now(), now()) RETURNING id`,
      [tenantId, name, `${name}-${tenantId.slice(0, 8)}@example.com`, role.id],
    );
    people.push(user.id);
  }
  const { svc, owners } = services(runner.manager);
  const app = await (svc as any).crudService.create({ name: 'Race application', lifecycle: 'active' }, null, { manager: runner.manager });
  await owners.bulkReplaceOwners(app.id, [{ user_id: people[1], owner_type: 'it' }], null, { manager: runner.manager });
  return { appId: app.id as string, ana: people[0], ben: people[1] };
}

async function businessOwners(read: (sql: string, params: unknown[]) => Promise<any[]>, appId: string) {
  const rows = await read(`SELECT user_id::text AS id FROM application_owners WHERE application_id = $1 AND owner_type = 'business'`, [appId]);
  return rows.map((row) => row.id);
}

/** B1: the owners saved from the page while a change in bulk of the owners holds the application. */
async function ownersPageWaitsForTheBulk() {
  await withRace('apps-owners', async (race) => {
    const { appId, ana, ben } = await race.seedWith((runner) => seedApplication(runner, race.tenantId));
    const bulk = await race.open('owners in bulk');
    const page = await race.open('owners of the page');
    const holds = race.gate(bulk, { label: 'lock the applications', when: 'after', match: (text) => /FOR UPDATE OF a/.test(text) });
    const bulkWork = race.start(bulk, (manager) => services(manager).svc.bulkUpdate(
      { ids: [appId], changes: { owners_business: [ana] } }, null, { manager, tenantId: race.tenantId },
    ));
    assert.equal(await progress(bulkWork, { party: bulk, gate: holds }), 'gated', 'harness: the change in bulk must pause holding the application');
    const pageWork = race.start(page, (manager) => services(manager).owners.bulkReplaceOwners(
      appId, [{ user_id: ben, owner_type: 'business' }], null, { manager },
    ));
    assert.equal(await progress(pageWork, { party: page }), 'blocked', 'the page waits for the application');
    holds.release();
    const bulkDone = await settle(bulkWork);
    const pageDone = await settle(pageWork);
    assertSucceeded(bulkDone, 'the change in bulk');
    assertSucceeded(pageDone, 'the owners saved from the page');
    assert.equal((bulkDone as any).value?.changed, 1);
    assert.deepEqual(await businessOwners((sql, params) => race.read(sql, params), appId), [ben], 'the page wrote after the change in bulk');
  });
}

const listContextId = () => randomBytes(16).toString('base64url').slice(0, 22);

/** B2: a count, then a write, of a lifecycle in bulk, paused holding the catalog of the tenant. */
async function tenantInsertsDoNotWait() {
  for (const dryRun of [true, false]) {
    const what = dryRun ? 'count' : 'write';
    await withRace(`apps-tenant-${what}`, async (race) => {
      const { appId } = await race.seedWith((runner) => seedApplication(runner, race.tenantId));
      const bulk = await race.open(`lifecycle ${what} in bulk`);
      const other = await race.open('another person of the tenant');
      const settingsParty = await race.open('a settings save');
      // The second lock of the tenant row: the one of the update of the first application (its
      // classification catalog), after the one the change in bulk takes before the applications.
      const holds = race.gate(bulk, { label: 'lock the catalog', when: 'after', nth: 2, match: (text) => /FROM tenants WHERE id = \$1 FOR (NO KEY )?UPDATE/.test(text) });
      const bulkWork = race.start(bulk, (manager) => services(manager).svc.bulkUpdate(
        { ids: [appId], changes: { lifecycle: 'deprecated' }, dry_run: dryRun }, null, { manager, tenantId: race.tenantId },
      ));
      assert.equal(await progress(bulkWork, { party: bulk, gate: holds }), 'gated', `harness: the ${what} must pause holding the tenant row`);

      const insert = race.start(other, (manager) => manager.query(
        `INSERT INTO list_contexts (tenant_id, id, list_key, state) VALUES ($1, $2, '/applications', '{}'::jsonb)`,
        [race.tenantId, listContextId()],
      ));
      assert.equal(await progress(insert, { party: other }), 'settled', `an insert of the tenant does not wait for the ${what}`);
      assertSucceeded(await settle(insert), 'the insert');

      const save = race.start(settingsParty, (manager) => services(manager).settings.updateSettings(race.tenantId, {}, { manager }));
      assert.equal(await progress(save, { party: settingsParty }), 'blocked', `a settings save waits for the ${what}`);
      holds.release();
      assertSucceeded(await settle(bulkWork), `the ${what}`);
      assertSucceeded(await settle(save), 'the settings save');
    });
  }
}

/** B2: two saves of the settings (the catalog) at the same time stay one after the other. */
async function catalogSavesStaySerialized() {
  await withRace('apps-catalog', async (race) => {
    const first = await race.open('first settings save');
    const second = await race.open('second settings save');
    const holds = race.gate(first, { label: 'lock the tenant row', when: 'after', match: (text) => /FROM tenants WHERE id = \$1 FOR/.test(text) });
    const firstWork = race.start(first, (manager) => services(manager).settings.updateSettings(race.tenantId, {}, { manager }));
    assert.equal(await progress(firstWork, { party: first, gate: holds }), 'gated', 'harness: the first save must pause holding the tenant row');
    const secondWork = race.start(second, (manager) => services(manager).settings.updateSettings(race.tenantId, {}, { manager }));
    assert.equal(await progress(secondWork, { party: second }), 'blocked', 'the second save waits');
    holds.release();
    assertSucceeded(await settle(firstWork), 'the first save');
    assertSucceeded(await settle(secondWork), 'the second save');
  });
}

function csvService(manager: EntityManager) {
  const audit = new AuditService(manager.getRepository(AuditLog));
  const settings = new ItOpsSettingsService(manager.getRepository(Tenant), manager.getRepository(Location), audit);
  const resolver = new CsvResolverService();
  return new ApplicationsCsvService(
    manager.getRepository(Application), null as any, null as any,
    new CsvExportService(resolver), new CsvImportService(resolver, new CsvJsonValidators()), resolver, audit,
    new ApplicationsListService(manager.getRepository(Application)), settings,
  );
}

/**
 * B3: a load of the import holds the application (it writes its owners, then its residency) when the
 * residency is saved from the page: the page waits for the application before it touches the residency,
 * then writes after the load, with no deadlock.
 */
async function residencyPageWaitsForTheLoad() {
  await withRace('apps-residency', async (race) => {
    const { appId } = await race.seedWith(async (runner) => {
      const seeded = await seedApplication(runner, race.tenantId);
      const audit = new AuditService(runner.manager.getRepository(AuditLog));
      await new ApplicationsResidencyService(runner.manager.getRepository(Application), audit)
        .bulkReplaceDataResidency(seeded.appId, ['FR'], null, { manager: runner.manager });
      return seeded;
    });
    const load = await race.open('load of the import');
    const page = await race.open('residency of the page');
    const bounded = (manager: EntityManager) => manager.query(`SET LOCAL lock_timeout = '10s'`);
    // The load holds the application since it found it (FOR NO KEY UPDATE): paused as it reads its owners.
    const holds = race.gate(load, { label: 'read the owners', when: 'after', match: (text) => /FROM "application_owners"/.test(text) });
    const loadWork = race.start(load, async (manager) => {
      await bounded(manager);
      return csvService(manager).import(
        // Its IT owner, already stored: the load holds the application, writes its owners, then the residency.
        { buffer: Buffer.from(`name;it_owner_email_1;data_residency\nRace application;ben-${race.tenantId.slice(0, 8)}@example.com;DE\n`), originalname: 'apps.csv' } as Express.Multer.File,
        { dryRun: false, operation: 'upsert' },
        { manager, tenantId: race.tenantId, access: { isAdmin: true, permissions: {} } },
      );
    });
    assert.equal(await progress(loadWork, { party: load, gate: holds }), 'gated', 'harness: the load must pause holding the application');
    const pageWork = race.start(page, async (manager) => {
      await bounded(manager);
      const audit = new AuditService(manager.getRepository(AuditLog));
      return new ApplicationsResidencyService(manager.getRepository(Application), audit).bulkReplaceDataResidency(appId, ['IT'], null, { manager });
    });
    assert.equal(await progress(pageWork, { party: page }), 'blocked', 'the page waits for the application');
    holds.release();
    const loadDone = await settle(loadWork);
    const pageDone = await settle(pageWork);
    assertSucceeded(loadDone, 'the load');
    assertSucceeded(pageDone, 'the residency saved from the page');
    assert.equal((loadDone as any).value?.ok, true, JSON.stringify((loadDone as any).value?.errors));
    const rows = await race.read(`SELECT country_iso FROM application_data_residency WHERE application_id = $1`, [appId]);
    assert.deepEqual(rows.map((row) => row.country_iso), ['IT'], 'the page wrote after the load');
  });
}

async function middlewareEligibility(addFirst: boolean) {
  await withRace('apps-etl', async (race) => {
    const { routeId, appId } = await race.seedWith(async (runner) => {
      const route = await seedRoute(runner, race.tenantId);
      const [{ id }] = await runner.query(
        "INSERT INTO applications (tenant_id, name, etl_enabled) VALUES ($1, 'Relay', true) RETURNING id", [race.tenantId],
      );
      return { routeId: route.id, appId: id };
    });
    const first = await race.open('first'), second = await race.open('second');
    const hold = race.gate(first, {
      label: 'tenant lock', when: 'after', match: (text) => /FROM tenants WHERE id = \$1 FOR (SHARE|NO KEY UPDATE)/.test(text),
    });
    const add = async (manager: EntityManager) => {
      await interfaceServices(manager).crud.update(routeId, { middleware_application_ids: [appId] }, race.tenantId, null, { manager });
    };
    const clear = async (manager: EntityManager) => {
      await services(manager).svc.update(appId, { etl_enabled: false }, null, { manager, showMiddlewareUsage: true });
    };
    const one = race.start(first, addFirst ? add : clear);
    assert.equal(await progress(one, { party: first, gate: hold }), 'gated');
    const two = race.start(second, addFirst ? clear : add);
    assert.equal(await progress(two, { party: second }), 'blocked');
    hold.release();
    assertSucceeded(await settle(one), 'first writer');
    await assert.rejects(two, (e: any) => e.getResponse?.().code ===
      (addFirst ? 'APPLICATION_ETL_IN_USE' : 'INTERFACE_MIDDLEWARE_ETL_REQUIRED'));
  });
}

void runRaceSpecs('Application bulk edit locks', [
  ['ETL cannot be cleared while a route adds the middleware', () => middlewareEligibility(true)],
  ['a route cannot add the middleware while ETL is cleared', () => middlewareEligibility(false)],
  ['B1: the owners saved from the page wait for a change in bulk of the same application, no deadlock', ownersPageWaitsForTheBulk],
  ['B2: an insert of the tenant waits neither for the count nor for the write of a lifecycle in bulk; a settings save does', tenantInsertsDoNotWait],
  ['B2: two settings saves stay one after the other', catalogSavesStaySerialized],
  ['B3: the residency saved from the page waits for a load of the import that holds the application, no deadlock', residencyPageWaitsForTheLoad],
]);
