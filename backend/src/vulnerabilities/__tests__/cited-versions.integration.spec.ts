// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import type { QueryRunner } from 'typeorm';
import { assert, inRolledBackTransaction, runSpecs, seedTenant, setTenant } from '../../spend/__tests__/round-inputs.fixtures';
import { asset, installed, services, technology, version, type AuditEntry } from '../../technologies/__tests__/technologies.fixtures';
import { citedVersions, versionsWritten } from '../cited-versions';
import { VulnerabilityMatchService } from '../vulnerability-match.service';

// The versions the published vulnerabilities cite (lot V8 of 26.12.5), offered on a technology that
// has none, and their addition in one go: the numbers of both sources, a rejected CVE left out, the
// grain a person records, what is already there, the other tenant, and a version added this way that
// finds the CVE of the number a server runs.

const PRODUCT = 'a:kanapspec:desk';

function testGrain() {
  assert.deepEqual(versionsWritten(['9.0.4', '8.0.9.0', '5.5.3', '9.0.1', '2.5.0', '5.4.0', '7.0.15', '8.0.0', '8.0.3']), ['9.0', '8.0', '7.0', '5.5', '5.4', '2.5']);
  assert.deepEqual(versionsWritten(['0', '*', 'n/a', '-', '0.0', 'unspecified', '', 'all', '9a3bc01d', '2023-01-01', '20230101', '1:2.4.57-2']), []);
  // As written by the sources: operators, several numbers, words around them, a leading zero, a letter.
  assert.deepEqual(versionsWritten(['>= 11.0.0, < 11.0.8', 'before 9.5.4', '24.09 (x64)', '16.02 and earlier', '10.x', '< v0.85', 'R81.20', '6.1 to 6.3']),
    ['R81.20', '24.09', '16.02', '11.0', '10', '9.5', '6.3', '6.1', '0.85']);
  assert.deepEqual(versionsWritten(['26.1', '26.01.00', '26.01']), ['26.01'], 'one number, as the source writes it');
  // The second number is always 0: the first one is the version, a typing error in the feed aside.
  assert.deepEqual(versionsWritten(['149.0.7827.53', '150.0.7871.47', '151.0.1']), ['151', '150', '149']);
  const chrome = Array.from({ length: 60 }, (_, i) => `${100 + i}.0.1`);
  assert.deepEqual(versionsWritten([...chrome, '124.06367.118']).filter((label) => label.startsWith('124')), ['124']);
}

async function cve(runner: QueryRunner, id: string, statuses: { nvd?: string; org?: string } = {}) {
  await runner.query(`INSERT INTO vulnerability_cves (cve_id, severity, cvss_score, cvss_version, nvd_status) VALUES ($1, 'high', 8, '3.1', $2)`, [id, statuses.nvd ?? 'Analyzed']);
  await runner.query(`INSERT INTO vulnerability_cve_records (cve_id, state) VALUES ($1, $2)`, [id, statuses.org ?? 'published']);
}
const nvd = (runner: QueryRunner, id: string, bounds: { exact?: string; start?: string; end?: string }, vulnerable = true) => runner.query(
  `INSERT INTO vulnerability_cve_matches (cve_id, product, criteria, version_exact, version_start, start_including, version_end, end_including, vulnerable)
   VALUES ($1, $2, 'cpe:2.3:' || $2 || ':*:*:*:*:*:*:*:*', $3, $4, true, $5, false, $6)`,
  [id, PRODUCT, bounds.exact ?? null, bounds.start ?? null, bounds.end ?? null, vulnerable]);
const org = (runner: QueryRunner, id: string, versions: object[], by: { vendor?: string; cpe?: string[] } = {}) => runner.query(
  `INSERT INTO vulnerability_cve_affected (cve_id, container, vendor, product, vendor_key, product_key, versions, cpe_products)
   VALUES ($1, 'cna', $2, 'Desk', lower($2), 'desk', $3::jsonb, $4::text[])`, [id, by.vendor ?? 'KanapSpec', JSON.stringify(versions.map((entry) => ({ lessThan: null, lessThanOrEqual: null, versionType: null, changes: [], ...entry }))), by.cpe ?? []]);

async function published(runner: QueryRunner) {
  const [a, b, c, nvdRejected, orgRejected] = [1, 2, 3, 4, 5].map((n) => `CVE-2097-8810${n}`);
  await cve(runner, a);
  await cve(runner, b);
  await cve(runner, c);
  await cve(runner, nvdRejected, { nvd: 'Rejected' });
  await cve(runner, orgRejected, { org: 'rejected' });
  await nvd(runner, a, { end: '5.5.3' });
  await nvd(runner, a, { exact: '3.3' }, false);
  await nvd(runner, nvdRejected, { exact: '66.1' });
  await org(runner, b, [{ status: 'affected', version: '9.0.4' }]);
  await org(runner, b, [{ status: 'affected', version: '0', lessThan: '8.0.3', versionType: 'semver', changes: [{ at: '7.1.2', status: 'unaffected' }] }]);
  await org(runner, c, [{ status: 'affected', version: '12.5', versionType: 'git' }]);
  await org(runner, c, [{ status: 'affected', version: '4.2', lessThanOrEqual: '4.4.9' }], { vendor: 'Elsewhere', cpe: [PRODUCT] });
  await org(runner, c, [{ status: 'affected', version: '44.4' }], { vendor: 'Elsewhere' });
  await org(runner, orgRejected, [{ status: 'affected', version: '55.1' }]);
  return { b };
}

const identify = (runner: QueryRunner, tenantId: string, id: string) => runner.query(
  `UPDATE technologies SET cpe_products = $3::text[], cve_names = $4::jsonb WHERE tenant_id = $1 AND id = $2`,
  [tenantId, id, [PRODUCT], JSON.stringify([{ vendor: 'KanapSpec', product: 'Desk' }])]);

async function testCited() {
  await inRolledBackTransaction(async (runner) => {
    await published(runner);
    const read = (cpe_products: string[], cve_names: unknown) => citedVersions(runner.manager, { cpe_products, cve_names });
    assert.deepEqual(await read([PRODUCT], [{ vendor: 'KanapSpec', product: 'Desk' }]), ['9.0', '8.0', '7.1', '5.5', '4.4', '4.2']);
    assert.deepEqual(await read([], [{ vendor: 'KanapSpec', product: 'Desk' }]), ['9.0', '8.0', '7.1'], 'the names alone: what the NVD writes on its product is not theirs');
    assert.deepEqual(await read([], []), []);

    // What the technology already has is left out, and the other tenant's technology is not found.
    const other = await seedTenant(runner, 'cited-other');
    const theirs = await technology(runner, other, 1, 'Desk');
    const tenantId = await seedTenant(runner, 'cited');
    const { technologies } = services();
    const opts = { manager: runner.manager, tenantId };
    const id = await technology(runner, tenantId, 1, 'Desk');
    await identify(runner, tenantId, id);
    for (const label of ['8', '5.5 LTS', '4.2 SP1']) await version(runner, tenantId, id, label);
    assert.deepEqual((await technologies.citedVersions('TEC-1', opts)).versions, ['9.0', '7.1', '4.4', '4.2'].map((label) => ({ label })));
    await assert.rejects(technologies.citedVersions(theirs, opts), /not found/);
    await assert.rejects(technologies.createVersions(theirs, ['9.0'], opts), /not found/);
  });
}

async function testAdd() {
  await inRolledBackTransaction(async (runner) => {
    const { b } = await published(runner);
    const tenantId = await seedTenant(runner, 'cited-add');
    const audit: AuditEntry[] = [];
    const { technologies } = services(audit);
    let emitted = 0;
    (technologies as any).cpeEvents = { emit: async () => { emitted += 1; } };
    const opts = { manager: runner.manager, tenantId };
    const id = await technology(runner, tenantId, 1, 'Desk');
    await identify(runner, tenantId, id);
    await version(runner, tenantId, id, '8.0');
    const { added } = await technologies.createVersions(id, ['9.0', '8.0', '7.1', '9.0'], opts);
    assert.deepEqual(added.map((row) => row.label), ['9.0', '7.1'], 'one already there, or asked for twice, is no error');
    assert.deepEqual([audit.map((entry) => [entry.table, entry.action]), emitted], [[['technology_versions', 'create'], ['technology_versions', 'create']], 1]);
    assert.deepEqual((await technologies.createVersions(id, ['9.0'], opts)).added, []);
    assert.equal(emitted, 1, 'nothing written, nothing matched again');
    for (const wrong of [undefined, [], 'x', [''], [{}], Array.from({ length: 201 }, (_, i) => `${i}`)]) await assert.rejects(technologies.createVersions(id, wrong, opts), { status: 400 } as any);

    // The grain finds the CVE of the number a server runs, and not the one of a fixed number.
    const nine = added[0].id;
    const link = await installed(runner, tenantId, await asset(runner, tenantId, 'desk-1'), id, nine);
    const matched = async (number: string) => {
      await runner.query(`UPDATE asset_technologies SET installed_version = $2 WHERE id = $1`, [link, number]);
      await new VulnerabilityMatchService().matchTenant(runner.manager, tenantId);
      return (await runner.query(`SELECT cve_id FROM technology_vulnerabilities WHERE tenant_id = $1 AND technology_version_id = $2 AND cve_id = $3`, [tenantId, nine, b])).map((row: any) => row.cve_id);
    };
    assert.deepEqual(await matched('9.0.4'), [b]);
    assert.deepEqual(await matched('9.0.5'), []);
    await setTenant(runner, tenantId);
  });
}

runSpecs('cited-versions.integration.spec', [
  ['the grain of the versions the sources write', async () => testGrain()],
  ['the versions the published CVE cite, by tenant', testCited],
  ['their addition, in one go', testAdd],
]).catch((error) => { console.error(error); process.exit(1); });
