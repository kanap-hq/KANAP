// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants';
import type { QueryRunner } from 'typeorm';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { recordHistoryEntry } from '../../audit/record-history.inventory';
import { presentItem, type AuditRow, type PageContext } from '../../audit/record-history/presenters';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { TechnologiesController } from '../technologies.controller';
import { TechnologyLinksService } from '../technology-links.service';
import { TechnologyReachService } from '../technology-reach.service';
import { application, asset, installed, one, technology, version, type AuditEntry } from './technologies.fixtures';

// Links on a version typed by hand when the catalog holds the same one under another writing (lot
// V1 of 26.12.5): offered with their count, moved by one gesture only, provenance kept, a double
// link merged, each link audited with both labels for the history, the technology matched again.

function links(audit: AuditEntry[], emitted: unknown[]) {
  return new TechnologyLinksService(
    { log: async (entry: AuditEntry) => void audit.push(entry) } as any,
    new TechnologyReachService(),
    {} as any,
    { emit: async (event: unknown) => void emitted.push(event) } as any,
  );
}

async function catalogVersion(runner: QueryRunner, tenantId: string, technologyId: string, label: string) {
  return one(runner, `INSERT INTO technology_versions (tenant_id, technology_id, label, catalog_key) VALUES ($1, $2, $3, $4) RETURNING id`, [tenantId, technologyId, label, `ubuntu:${label}`]);
}

const linksOf = (runner: QueryRunner, table: string, tenantId: string, technologyId: string) => runner.query(
  `SELECT technology_version_id AS version, source, source_ref, notes${table === 'asset_technologies' ? ', is_operating_system AS os, asset_id AS subject' : ', application_id AS subject'}
     FROM ${table} WHERE tenant_id = $1 AND technology_id = $2 ORDER BY subject, version`,
  [tenantId, technologyId],
);

function testRoutes() {
  const proto = TechnologiesController.prototype as unknown as Record<string, object>;
  for (const [name, method, level] of [['versionMoves', RequestMethod.GET, 'reader'], ['moveToVersion', RequestMethod.POST, 'member']] as const) {
    assert.equal(Reflect.getMetadata(PATH_METADATA, proto[name]), ':id/version-moves');
    assert.equal(Reflect.getMetadata(METHOD_METADATA, proto[name]), method);
    assert.deepEqual(Reflect.getMetadata(REQUIRE_LEVEL_KEY, proto[name]), { resource: 'infrastructure', level });
  }
}

async function testMoves() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vmove');
    const audit: AuditEntry[] = [];
    const emitted: unknown[] = [];
    const service = links(audit, emitted);
    const opts = { manager: runner.manager, tenantId };
    const ubuntu = await technology(runner, tenantId, 1, 'Ubuntu', 'operating_system');
    const typed = await version(runner, tenantId, ubuntu, '22.04');
    const lts = await catalogVersion(runner, tenantId, ubuntu, '22.04 LTS');
    const other = await version(runner, tenantId, ubuntu, '22.04.3 LTS');
    const lonely = await version(runner, tenantId, ubuntu, '23.10');
    await catalogVersion(runner, tenantId, ubuntu, '24.04 LTS');

    const a = await asset(runner, tenantId, 'a');
    const b = await asset(runner, tenantId, 'b');
    const c = await asset(runner, tenantId, 'c');
    await installed(runner, tenantId, a, ubuntu, typed, 'netbox');
    await runner.query(`UPDATE asset_technologies SET source_ref = 'nb-1' WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, a]);
    // b holds both writings: the typed link carries the notes and the operating system mark.
    await installed(runner, tenantId, b, ubuntu, typed);
    await runner.query(`UPDATE asset_technologies SET notes = 'kept', is_operating_system = true WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, b]);
    await installed(runner, tenantId, b, ubuntu, lts);
    await installed(runner, tenantId, c, ubuntu, other);
    await installed(runner, tenantId, c, ubuntu, lonely);
    const app = await application(runner, tenantId, 'billing');
    await runner.query(
      `INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id) VALUES ($1, $2, $3, $4)`,
      [tenantId, app, ubuntu, typed],
    );

    const before = await linksOf(runner, 'asset_technologies', tenantId, ubuntu);
    const all = await service.versionMoves(ubuntu, opts, {});
    assert.deepEqual(all.moves, [{ from: { id: typed, label: '22.04' }, to: { id: lts, label: '22.04 LTS' }, servers: 2, applications: 1, applications_hidden: false }]);
    const withoutRight = await service.versionMoves(ubuntu, opts, null);
    assert.deepEqual([withoutRight.moves[0].applications, withoutRight.moves[0].applications_hidden], [0, true], 'declarations out of reach are said, not counted');
    const outOfScope = await service.versionMoves(ubuntu, opts, { scope: { userId: '00000000-0000-4000-8000-000000000001' } });
    assert.deepEqual([outOfScope.moves[0].applications, outOfScope.moves[0].applications_hidden], [0, true]);
    assert.deepEqual(await linksOf(runner, 'asset_technologies', tenantId, ubuntu), before, 'reading moves nothing');
    assert.equal(audit.length + emitted.length, 0);

    await assert.rejects(() => service.moveToVersion(ubuntu, { from_version_id: other, to_version_id: lts }, opts, {}), /no longer applies/);

    // Without the applications right: the servers move, the declaration stays.
    assert.deepEqual(await service.moveToVersion(ubuntu, { from_version_id: typed, to_version_id: lts }, opts, null), { ok: true, servers: 2, applications: 0 });
    const after = await linksOf(runner, 'asset_technologies', tenantId, ubuntu);
    const of = (id: string) => after.filter((row: any) => row.subject === id);
    assert.deepEqual(of(a), [{ version: lts, source: 'netbox', source_ref: 'nb-1', notes: null, os: false, subject: a }], 'provenance kept');
    assert.deepEqual(of(b).map((row: any) => [row.version, row.notes, row.os]), [[lts, 'kept', true]], 'one link, with the notes and the mark');
    assert.equal(of(c).length, 2, 'other writings stay');
    assert.equal((await linksOf(runner, 'application_technologies', tenantId, ubuntu))[0].version, typed);
    assert.equal(emitted.length, 1, 'matched again');
    // A merged link is said as moved: no entry says it was removed.
    assert.deepEqual(audit.map((entry) => `${entry.table} ${entry.action}`).sort(), [
      'asset_technologies update', 'asset_technologies update', 'asset_technologies update',
    ]);
    const movedEntry = audit.find((entry) => entry.action === 'update' && (entry.after as any).asset_id === a)!;
    assert.deepEqual([(movedEntry.before as any).version_label, (movedEntry.after as any).version_label], ['22.04', '22.04 LTS']);

    // The record history names the move, on the technology's page.
    const context: PageContext = {
      entry: recordHistoryEntry('technologies')!, recordId: ubuntu, users: new Map(), versions: new Map(), deleted: new Map(),
      references: new Map([['asset', new Map([[a, { label: 'a' } as any]])]]), readable: { asset: true } as any,
      dimensions: new Map(), categories: new Map(), entityLabels: new Map(),
    };
    const item = presentItem({
      id: 'x', table_name: 'asset_technologies', record_id: ubuntu, action: 'update', before_json: movedEntry.before as any, after_json: movedEntry.after as any,
      user_id: null, source: 'user', created_at: '2026-12-26T00:00:00.000Z', created_at_text: '2026-12-26T00:00:00.000Z',
    } as AuditRow, context.entry, context);
    assert.deepEqual(item.changes, [{ field: 'link_version', dimension: 'a', before: '22.04', after: '22.04 LTS' }]);

    // The declaration moves with the applications right.
    assert.deepEqual(await service.moveToVersion(ubuntu, { from_version_id: typed, to_version_id: lts }, opts, {}), { ok: true, servers: 0, applications: 1 });
    assert.equal((await linksOf(runner, 'application_technologies', tenantId, ubuntu))[0].version, lts);
    assert.deepEqual((await service.versionMoves(ubuntu, opts, {})).moves, []);
    await assert.rejects(() => service.moveToVersion(ubuntu, { from_version_id: typed, to_version_id: lts }, opts, {}), /no longer applies/);

    const stranger = await seedTenant(runner, 'vmove2');
    await assert.rejects(() => service.versionMoves(ubuntu, { manager: runner.manager, tenantId: stranger }, {}));
    await setTenant(runner, tenantId);
  });
}

/** Two links of one server merged: both notes stay, the same text once, never cut. */
async function testMergedNotes() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vmove-notes');
    const audit: AuditEntry[] = [];
    const service = links(audit, []);
    const opts = { manager: runner.manager, tenantId };
    const ubuntu = await technology(runner, tenantId, 1, 'Ubuntu', 'operating_system');
    const typed = await version(runner, tenantId, ubuntu, '22.04');
    const lts = await catalogVersion(runner, tenantId, ubuntu, '22.04 LTS');
    const both = async (name: string, onTyped: string, onCatalog: string) => {
      const server = await asset(runner, tenantId, name);
      for (const [versionId, notes] of [[typed, onTyped], [lts, onCatalog]]) {
        const id = await installed(runner, tenantId, server, ubuntu, versionId);
        await runner.query(`UPDATE asset_technologies SET notes = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, id, notes]);
      }
      return server;
    };
    const two = await both('two', 'patched monthly', 'owned by ops');
    const same = await both('same', 'kernel pinned', 'kernel pinned');
    const long = await both('long-srv', 'a'.repeat(1200), 'b'.repeat(1200));
    const move = { from_version_id: typed, to_version_id: lts };

    // Too long for the field together: nothing is cut and nothing moves; the server is named.
    const before = await linksOf(runner, 'asset_technologies', tenantId, ubuntu);
    await assert.rejects(() => service.moveToVersion(ubuntu, move, opts, {}), /long-srv.*2000/);
    assert.deepEqual(await linksOf(runner, 'asset_technologies', tenantId, ubuntu), before);
    assert.equal(audit.length, 0);

    await runner.query(`UPDATE asset_technologies SET notes = 'short' WHERE tenant_id = $1 AND asset_id = $2 AND technology_version_id = $3`, [tenantId, long, typed]);
    await service.moveToVersion(ubuntu, move, opts, {});
    const after = await linksOf(runner, 'asset_technologies', tenantId, ubuntu);
    const notesOf = (id: string) => after.filter((row: any) => row.subject === id).map((row: any) => row.notes);
    assert.deepEqual(notesOf(two), ['owned by ops · patched monthly']);
    assert.deepEqual(notesOf(same), ['kernel pinned']);
    assert.deepEqual(notesOf(long), [`${'b'.repeat(1200)} · short`]);
    assert.equal(audit.filter((entry) => entry.action === 'delete').length, 0);
  });
}

runSpecs('version-moves.integration.spec', [
  ['the routes: a reader reads, a member moves', async () => testRoutes()],
  ['offered, moved by the gesture only, audited, matched again', testMoves],
  ['two merged links keep both notes', testMergedNotes],
]).catch((error) => { console.error(error); process.exit(1); });
