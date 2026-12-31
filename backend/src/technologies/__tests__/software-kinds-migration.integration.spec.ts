// @database-spec
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { SoftwareKinds1856910000000 as Migration } from '../../migrations/1856910000000-software-kinds';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { readSoftware, readTechnology } from '../technology-rows';

// Migration 1856910000000 (the kinds of software), in transactions rolled back at the end: played again,
// nothing moves; one name among the records and one among the software of the applications; the search
// index files each kind where it belongs and follows a change of kind; undone in two workspaces, the
// utilities are technologies again, found as such, and the software of the applications is gone.

const migration = new Migration();

const add = async (runner: QueryRunner, tenantId: string, number: number, kind: string, name: string, catalog: string | null = null): Promise<string> =>
  (await runner.query(`INSERT INTO technologies (tenant_id, item_number, kind, name, catalog_key) VALUES ($1, $2, $3, $4, $5) RETURNING id`, [tenantId, number, kind, name, catalog]))[0].id;

const indexed = async (runner: QueryRunner, tenantId: string): Promise<string[]> =>
  (await runner.query(`SELECT entity_type || ' ' || ref_prefix || '-' || ref_number || ' ' || label AS row FROM search_index WHERE tenant_id = $1 AND entity_type IN ('technologies', 'utilities') ORDER BY 1`, [tenantId]))
    .map(({ row }: { row: string }) => row);

async function shape(runner: QueryRunner) {
  return {
    columns: await runner.query(
      `SELECT table_name, column_name, data_type, is_nullable, column_default FROM information_schema.columns
        WHERE table_schema = current_schema() AND ((table_name = 'technologies' AND column_name IN ('kind', 'former_reference')) OR (table_name = 'applications' AND column_name = 'in_house')) ORDER BY 1, 2`),
    constraints: await runner.query(`SELECT conname, pg_get_constraintdef(oid) AS definition FROM pg_constraint WHERE conrelid = 'technologies'::regclass ORDER BY 1`),
    indexes: await runner.query(`SELECT indexname, indexdef FROM pg_indexes WHERE schemaname = current_schema() AND tablename = 'technologies' ORDER BY 1`),
    security: await runner.query(`SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid = 'technologies'::regclass`),
    triggers: await runner.query(`SELECT tgname, pg_get_triggerdef(oid) AS definition FROM pg_trigger WHERE tgrelid IN ('technologies'::regclass, 'applications'::regclass) AND NOT tgisinternal ORDER BY 1`),
    search: await runner.query(`SELECT prosecdef, proconfig, prosrc FROM pg_proc WHERE proname = 'search_index_refresh_technologies'`),
  };
}

async function refused(runner: QueryRunner, write: () => Promise<unknown>, index: string): Promise<void> {
  await runner.query('SAVEPOINT refused');
  await assert.rejects(write(), (error: Error) => error.message.includes(index), index);
  await runner.query('ROLLBACK TO SAVEPOINT refused');
}

async function testPlayedAgain() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'kinds-again');
    await setTenant(runner, tenantId);
    await add(runner, tenantId, 1, 'utility', '7-Zip');
    const [before, index] = [await shape(runner), await indexed(runner, tenantId)];
    assert.equal(before.columns.length, 3);
    await migration.up(runner);
    assert.deepEqual(await shape(runner), before);
    assert.deepEqual(await indexed(runner, tenantId), index);
  });
}

async function testNames() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'kinds-names');
    await setTenant(runner, tenantId);
    const [plain] = await runner.query(`INSERT INTO technologies (tenant_id, item_number, name) VALUES ($1, 1, 'Grafana') RETURNING kind`, [tenantId]);
    assert.equal(plain.kind, 'technology', 'what does not say is a technology');
    await refused(runner, () => add(runner, tenantId, 2, 'utility', 'grafana'), 'uq_technologies_tenant_name');
    await add(runner, tenantId, 3, 'application', 'Grafana', 'grafana');
    await refused(runner, () => add(runner, tenantId, 4, 'application', 'GRAFANA'), 'uq_technologies_tenant_application_name');
    await add(runner, tenantId, 5, 'technology', 'Grafana OSS', 'grafana');
    await refused(runner, () => add(runner, tenantId, 6, 'utility', 'Other', 'grafana'), 'uq_technologies_tenant_catalog_key');
    await refused(runner, () => add(runner, tenantId, 7, 'application', 'Other', 'grafana'), 'uq_technologies_tenant_application_catalog_key');
    await refused(runner, () => add(runner, tenantId, 8, 'server', 'Other'), 'technologies_kind_check');
  });
}

async function testSearchFollows() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'kinds-search');
    await setTenant(runner, tenantId);
    const tool = await add(runner, tenantId, 1, 'technology', 'AnyDesk');
    await add(runner, tenantId, 2, 'application', 'WordPress');
    assert.deepEqual(await indexed(runner, tenantId), ['technologies TEC-1 AnyDesk']);
    await runner.query(`UPDATE technologies SET kind = 'utility' WHERE id = $1`, [tool]);
    assert.deepEqual(await indexed(runner, tenantId), ['utilities UTI-1 AnyDesk']);
    await runner.query(`UPDATE technologies SET kind = 'application' WHERE id = $1`, [tool]);
    assert.deepEqual(await indexed(runner, tenantId), []);
    await runner.query(`UPDATE technologies SET kind = 'technology' WHERE id = $1`, [tool]);
    assert.deepEqual(await indexed(runner, tenantId), ['technologies TEC-1 AnyDesk']);
  });
}

async function testReadByKind() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'kinds-read');
    await setTenant(runner, tenantId);
    const mg = runner.manager;
    const tool = await add(runner, tenantId, 1, 'utility', 'AnyDesk');
    for (const reference of [tool, 'UTI-1', 'TEC-1', 'uti-1']) assert.equal((await readSoftware(mg, tenantId, reference, ['utility'])).id, tool);
    const moved = (error: { getResponse(): unknown }) => { assert.deepEqual((error.getResponse() as { moved_to: unknown }).moved_to, { kind: 'utility', reference: 'UTI-1' }); return true; };
    await assert.rejects(readTechnology(mg, tenantId, 'TEC-1'), moved);
    const software = await add(runner, tenantId, 2, 'application', 'WordPress');
    const [{ id: application }] = await runner.query(`INSERT INTO applications (tenant_id, name, sequential_id) VALUES ($1, 'Site', 'APP-7') RETURNING id`, [tenantId]);
    await runner.query(`INSERT INTO application_technologies (tenant_id, application_id, technology_id) VALUES ($1, $2, $3)`, [tenantId, application, software]);
    await assert.rejects(readTechnology(mg, tenantId, software), (error: { getResponse(): unknown }) => {
      assert.deepEqual((error.getResponse() as { moved_to: unknown }).moved_to, { kind: 'application', reference: 'APP-7' });
      return true;
    });
    // The number of a software of an application is no reference: it says nothing.
    await assert.rejects(readTechnology(mg, tenantId, 'TEC-2'), (error: { getResponse(): unknown }) => !(error.getResponse() as { moved_to?: unknown }).moved_to);
    const other = await seedTenant(runner, 'kinds-other');
    await setTenant(runner, other);
    await assert.rejects(readSoftware(mg, other, tool, ['utility', 'technology', 'application']), /not found/);
  });
}

async function testUndone() {
  await inRolledBackTransaction(async (runner) => {
    const before = await shape(runner);
    const tenants = [await seedTenant(runner, 'kinds-a'), await seedTenant(runner, 'kinds-b')];
    for (const tenantId of tenants) {
      await setTenant(runner, tenantId);
      await add(runner, tenantId, 1, 'technology', 'PostgreSQL');
      await add(runner, tenantId, 2, 'utility', '7-Zip');
      await add(runner, tenantId, 3, 'application', 'PostgreSQL');
    }
    await migration.down(runner);
    assert.deepEqual((await shape(runner)).columns, []);
    for (const tenantId of tenants) {
      await setTenant(runner, tenantId);
      assert.deepEqual((await runner.query(`SELECT name FROM technologies WHERE tenant_id = $1 ORDER BY 1`, [tenantId])).map(({ name }: { name: string }) => name), ['7-Zip', 'PostgreSQL']);
      assert.deepEqual(await indexed(runner, tenantId), ['technologies TEC-1 PostgreSQL', 'technologies TEC-2 7-Zip']);
    }
    await migration.up(runner);
    assert.deepEqual(await shape(runner), before);
  });
}

void runSpecs('Kinds of software migration', [
  ['as migrated, played again', testPlayedAgain], ['one name per space', testNames], ['the search index follows', testSearchFollows],
  ['read by kind', testReadByKind], ['undone, then played', testUndone],
]);
