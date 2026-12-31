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
import { VulnerabilityMatchService } from '../../vulnerabilities/vulnerability-match.service';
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

const DECIDED = [1, 2, 3, 4, 5].map((n) => `CVE-2096-5300${n}`);

/** The rows of the technology by version and CVE, as a person sees them. */
const rowsOf = (runner: QueryRunner, tenantId: string, technologyId: string, versionId: string) => runner.query(
  `SELECT cve_id, state, note, matching, detected_at::text AS detected_at FROM technology_vulnerabilities
    WHERE tenant_id = $1 AND technology_id = $2 AND technology_version_id = $3 ORDER BY cve_id`,
  [tenantId, technologyId, versionId],
);

async function testDecisionsFollow() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vmove-dec');
    const audit: AuditEntry[] = [];
    const service = links(audit, []);
    const matcher = new VulnerabilityMatchService();
    const opts = { manager: runner.manager, tenantId };
    const product = 'o:kanap:v1-move';
    const ubuntu = await technology(runner, tenantId, 1, 'Ubuntu', 'operating_system');
    await runner.query(`UPDATE technologies SET cpe_products = $3::text[] WHERE tenant_id = $1 AND id = $2`, [tenantId, ubuntu, [product]]);
    const typed = await version(runner, tenantId, ubuntu, '22.04');
    const lts = await catalogVersion(runner, tenantId, ubuntu, '22.04 LTS');
    for (const id of DECIDED) {
      await runner.query(
        `INSERT INTO vulnerability_cves (cve_id, summary, severity, published_at, nvd_status) VALUES ($1, 'Spec flaw', 'high', now(), 'Analyzed') ON CONFLICT (cve_id) DO NOTHING`,
        [id],
      );
      await runner.query(
        `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, vulnerable, version_end, end_including)
         VALUES ($1, $2, $3, true, '23', false)`,
        [id, product, `cpe:2.3:${product}:*:*:*:*:*:*:*:*`],
      );
    }
    const a = await asset(runner, tenantId, 'a');
    await installed(runner, tenantId, a, ubuntu, typed);
    await matcher.matchTenant(runner.manager, tenantId, ubuntu);

    const decide = (versionId: string, cve: string, state: string, note: string | null) => runner.query(
      `UPDATE technology_vulnerabilities SET state = $4, note = $5, state_changed_at = now()
        WHERE tenant_id = $1 AND technology_version_id = $2 AND cve_id = $3`,
      [tenantId, versionId, cve, state, note],
    );
    const [one1, two, three, four, five] = DECIDED;
    await decide(typed, one1, 'handled', 'patched');
    await decide(typed, two, 'not_affected', null);
    await decide(typed, three, 'handled', 'on the typed one');
    await decide(typed, five, 'to_review', 'ask the vendor');
    // The catalog version already has rows, one of them decided by a person.
    const b = await asset(runner, tenantId, 'b');
    await installed(runner, tenantId, b, ubuntu, lts);
    await matcher.matchTenant(runner.manager, tenantId, ubuntu);
    await runner.query(`DELETE FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_version_id = $2 AND cve_id = $3`, [tenantId, lts, two]);
    await decide(lts, three, 'not_affected', null);
    await decide(lts, five, 'to_review', 'vendor asked');
    // Two notes of one finding too long together: nothing is cut, the move is refused.
    await decide(lts, one1, 'to_review', 'x'.repeat(3995));
    await assert.rejects(() => service.moveToVersion(ubuntu, { from_version_id: typed, to_version_id: lts }, opts, {}), /CVE-2096-53001.*4000/);
    await decide(lts, one1, 'to_review', null);
    // The refused move wrote its links before the decisions: a request rolls them back, a spec does not.
    await runner.query(`UPDATE asset_technologies SET technology_version_id = $3 WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, a, typed]);
    audit.length = 0;
    const before = await rowsOf(runner, tenantId, ubuntu, typed);

    await service.moveToVersion(ubuntu, { from_version_id: typed, to_version_id: lts }, opts, {});
    const moved = await rowsOf(runner, tenantId, ubuntu, lts);
    assert.deepEqual(moved.map((row: any) => [row.cve_id, row.state, row.note]), [
      [one1, 'handled', 'patched'],
      [two, 'not_affected', null],
      [three, 'not_affected', 'on the typed one'],
      [four, 'to_review', null],
      [five, 'to_review', 'vendor asked · ask the vendor'],
    ], 'decisions and notes follow, both notes kept; a decision already on the catalog version stays');
    assert.equal(moved[1].detected_at, before[1].detected_at, 'not a new finding: nothing to announce again');
    assert.deepEqual(audit.filter((entry) => entry.table === 'technology_vulnerabilities').map((entry) => (entry.after as any).cve_id).sort(),
      [one1, two, three, five]);

    // The matching that follows the move keeps them, and keeps the old rows as a trace only.
    await matcher.matchTenant(runner.manager, tenantId, ubuntu);
    assert.deepEqual((await rowsOf(runner, tenantId, ubuntu, lts)).map((row: any) => [row.state, row.matching]),
      [['handled', true], ['not_affected', true], ['not_affected', true], ['to_review', true], ['to_review', true]]);
    assert.deepEqual((await rowsOf(runner, tenantId, ubuntu, typed)).map((row: any) => [row.cve_id, row.matching]),
      [[one1, false], [two, false], [three, false], [five, false]]);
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

/**
 * The exact numbers follow their links (lot V4a of 26.12.5 meeting V1): a link keeps a number of the
 * catalog version, the kept one of two takes the other's when it has none, and a second number is
 * written in its notes, as both notes are.
 */
async function testExactNumbers() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'vmove-num');
    const audit: AuditEntry[] = [];
    const service = links(audit, []);
    const opts = { manager: runner.manager, tenantId };
    const ubuntu = await technology(runner, tenantId, 1, 'Ubuntu', 'operating_system');
    const typed = await version(runner, tenantId, ubuntu, '22.04');
    const lts = await catalogVersion(runner, tenantId, ubuntu, '22.04 LTS');
    const link = async (server: string, versionId: string, number: string | null, notes: string | null = null) => {
      const id = await installed(runner, tenantId, server, ubuntu, versionId);
      await runner.query(`UPDATE asset_technologies SET installed_version = $3, notes = $4 WHERE tenant_id = $1 AND id = $2`, [tenantId, id, number, notes]);
    };
    const server = async (name: string, onTyped: [string | null, string?], onCatalog?: [string | null, string?]) => {
      const id = await asset(runner, tenantId, name);
      await link(id, typed, onTyped[0], onTyped[1] ?? null);
      if (onCatalog) await link(id, lts, onCatalog[0], onCatalog[1] ?? null);
      return id;
    };
    const fits = await server('fits', ['22.04.3']);
    const another = await server('another', ['22.10.1']);
    const takes = await server('takes', ['22.04.2'], [null]);
    const differs = await server('differs', ['22.04.1', 'old note'], ['22.04.5']);
    const same = await server('same', ['22.04.4'], ['22.04.4']);
    const full = await server('full-srv', ['22.04.1'], ['22.04.5', 'x'.repeat(1990)]);
    const app = await application(runner, tenantId, 'billing');
    for (const [versionId, number] of [[typed, '22.04.6'], [lts, '22.04.7']]) {
      await runner.query(
        `INSERT INTO application_technologies (tenant_id, application_id, technology_id, technology_version_id, installed_version) VALUES ($1, $2, $3, $4, $5)`,
        [tenantId, app, ubuntu, versionId, number],
      );
    }
    const move = { from_version_id: typed, to_version_id: lts };
    const numbersOf = async (table: string, subject: string) => (await runner.query(
      `SELECT installed_version, notes FROM ${table}_technologies WHERE tenant_id = $1 AND ${table}_id = $2 AND technology_id = $3`,
      [tenantId, subject, ubuntu],
    )).map((row: any) => [row.installed_version, row.notes]);

    // The second number counts in the length of the notes: refused before anything moves.
    await assert.rejects(() => service.moveToVersion(ubuntu, move, opts, {}), /full-srv.*2000/);
    assert.equal(audit.length, 0);
    await runner.query(`UPDATE asset_technologies SET notes = NULL WHERE tenant_id = $1 AND asset_id = $2`, [tenantId, full]);

    await service.moveToVersion(ubuntu, move, opts, {});
    assert.deepEqual(await numbersOf('asset', fits), [['22.04.3', null]], 'a number of the catalog version stays');
    assert.deepEqual(await numbersOf('asset', another), [[null, null]], 'a number of another version does not follow');
    assert.deepEqual(await numbersOf('asset', takes), [['22.04.2', null]], 'the kept link had none');
    assert.deepEqual(await numbersOf('asset', differs), [['22.04.5', 'old note · Other exact version: 22.04.1']]);
    assert.deepEqual(await numbersOf('asset', same), [['22.04.4', null]]);
    assert.deepEqual(await numbersOf('application', app), [['22.04.7', 'Other exact version: 22.04.6']]);

    // The history says what became of each number.
    const context: PageContext = {
      entry: recordHistoryEntry('technologies')!, recordId: ubuntu, users: new Map(), versions: new Map(), deleted: new Map(),
      references: new Map(), readable: { asset: true } as any, dimensions: new Map(), categories: new Map(), entityLabels: new Map(),
    };
    const said = (subject: string) => audit
      .filter((entry) => (entry.after as any).asset_id === subject)
      .flatMap((entry) => presentItem({
        id: 'x', table_name: 'asset_technologies', record_id: ubuntu, action: entry.action, before_json: entry.before as any, after_json: entry.after as any,
        user_id: null, source: 'user', created_at: '2026-12-26T00:00:00.000Z', created_at_text: '2026-12-26T00:00:00.000Z',
      } as AuditRow, context.entry, context).changes)
      .filter((change: any) => change.field === 'installed_version')
      .map((change: any) => [change.before ?? null, change.after]);
    assert.deepEqual(said(fits), []);
    assert.deepEqual(said(another), [['22.10.1', null]]);
    assert.deepEqual(said(takes), [[null, '22.04.2']]);
    assert.deepEqual(said(differs), [['22.04.1', '22.04.5']]);
  });
}

runSpecs('version-moves.integration.spec', [
  ['the routes: a reader reads, a member moves', async () => testRoutes()],
  ['offered, moved by the gesture only, audited, matched again', testMoves],
  ['the decisions and notes on vulnerabilities follow the links', testDecisionsFollow],
  ['two merged links keep both notes', testMergedNotes],
  ['the exact numbers follow their links, the second one in the notes', testExactNumbers],
]).catch((error) => { console.error(error); process.exit(1); });
