import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { coverage, cpeProductOf, cveOrgNames, kevSince, main, nvdProducts } from '../kev-coverage.mjs';

const catalog = [
  { key: 'gateway', cpe_products: ['a:acme:gateway'], cve_names: [{ vendor: 'Acme, Inc.', product: 'Gateway', version: null }] },
  { key: 'console', cpe_products: ['a:acme:console'] },
];
const kev = [
  { cveID: 'CVE-2023-1', vendorProject: 'Acme', product: 'Gateway', dateAdded: '2023-12-31' },
  { cveID: 'CVE-2021-2', vendorProject: 'Acme', product: 'Gateway', dateAdded: '2024-01-01' },
  { cveID: 'CVE-2024-3', vendorProject: 'Acme', product: 'Gateway', dateAdded: '2024-02-01' },
  { cveID: 'CVE-2024-4', vendorProject: 'Other', product: 'Mail', dateAdded: '2024-03-01' },
  { cveID: 'CVE-2024-5', vendorProject: 'other ', product: 'Mail', dateAdded: '2025-03-01' },
  { cveID: 'CVE-2024-6', vendorProject: 'Zeta', product: 'Router', dateAdded: '2025-04-01' },
];

test('counts on the day CISA added the CVE, whatever the year of its id', () => {
  assert.deepEqual(kevSince(kev, '2024').map((item) => item.cveID), ['CVE-2021-2', 'CVE-2024-3', 'CVE-2024-4', 'CVE-2024-5', 'CVE-2024-6']);
  assert.equal(kevSince(kev, '2025-04-01').length, 1);
  assert.throws(() => kevSince(kev, 'last year'), /--since/);
});

test('a CVE is covered by its CPE product or by its CVE.org name; the missing products come first by count', () => {
  const found = new Map([
    ['CVE-2021-2', { cpe: ['a:acme:gateway'], names: [] }],
    ['CVE-2024-3', { cpe: ['a:renamed:gateway'], names: [{ vendor: 'ACME Inc', product: 'gateway' }] }],
    ['CVE-2024-4', { cpe: ['a:other:mail'], names: [{ vendor: 'Other', product: 'Mail' }] }],
  ]);
  const result = coverage(kevSince(kev, '2024'), catalog, found);
  assert.equal(result.total, 5);
  assert.equal(result.covered, 2);
  assert.equal(result.percent, 40);
  assert.deepEqual(result.missing, [
    { vendor: 'Other', product: 'Mail', cves: ['CVE-2024-4', 'CVE-2024-5'], cpe: ['a:other:mail'], names: ['Other | Mail'] },
    { vendor: 'Zeta', product: 'Router', cves: ['CVE-2024-6'], cpe: [], names: [] },
  ]);
});

test('reads the vulnerable products of the NVD and the names of every CVE.org container', () => {
  assert.equal(cpeProductOf('cpe:2.3:a:veeam:veeam_backup_\\&_replication:12:*'), 'a:veeam:veeam_backup_\\&_replication');
  assert.equal(cpeProductOf('cpe:2.3:a:x:lib\\:\\:name:1:*'), 'a:x:lib\\:\\:name');
  const cve = { configurations: [{ nodes: [{ cpeMatch: [
    { vulnerable: true, criteria: 'cpe:2.3:o:acme:router_firmware:1.0:*' },
    { vulnerable: false, criteria: 'cpe:2.3:h:acme:router:-:*' },
  ] }] }] };
  assert.deepEqual(nvdProducts(cve), ['o:acme:router_firmware']);
  assert.deepEqual(cveOrgNames({ containers: {
    cna: { affected: [{ vendor: 'n/a', product: 'Router' }] },
    adp: [{ title: 'no block' }, { affected: [{ vendor: 'acme', product: 'router' }] }],
  } }), [{ vendor: 'n/a', product: 'Router' }, { vendor: 'acme', product: 'router' }]);
});

/** Runs the script on local files; `statuses` gives what CVE.org answers per CVE, 200 otherwise. */
async function runWith(t, statuses, ...options) {
  const dir = mkdtempSync(join(tmpdir(), 'kev-coverage-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = (name, content) => {
    writeFileSync(join(dir, name), JSON.stringify(content));
    return join(dir, name);
  };
  const asked = [];
  t.mock.method(globalThis, 'setTimeout', (done) => setImmediate(done));
  t.mock.method(globalThis, 'fetch', async (url) => {
    const id = url.split('/').pop();
    asked.push(id);
    return new Response('{}', { status: statuses[id] ?? 200 });
  });
  const nvd = { totalResults: 1, vulnerabilities: [{ cve: { id: 'CVE-2024-3', configurations: [{ nodes: [{ cpeMatch: [{ vulnerable: true, criteria: 'cpe:2.3:a:acme:gateway:1:*' }] }] }] } }] };
  const run = main(['--catalog', file('catalog.json', { products: catalog }), '--kev', file('kev.json', { vulnerabilities: kev }), '--nvd', file('nvd.json', nvd), ...options]);
  return { run, asked };
}

test('a CVE whose record is not published yet (404) is left out of the figure and named', async (t) => {
  const text = await (await runWith(t, { 'CVE-2024-6': 404 })).run;
  assert.match(text, /^1 of 4 exploited .* 25 %/);
  assert.match(text, /Left out, no record published at CVE\.org yet: 1 \(CVE-2024-6\)\./);
  assert.doesNotMatch(text, /Zeta/);
  t.mock.restoreAll();
  const json = JSON.parse(await (await runWith(t, { 'CVE-2024-6': 404 }, '--json')).run);
  assert.deepEqual([json.total, json.covered, json.unpublished, json.unpublished_cves], [4, 1, 1, ['CVE-2024-6']]);
});

test('any other CVE.org error stops the run after its attempts', async (t) => {
  for (const status of [403, 429, 500]) {
    const { run, asked } = await runWith(t, { 'CVE-2024-6': status });
    await assert.rejects(run, new RegExp(`CVE-2024-6: HTTP ${status}`));
    assert.equal(asked.filter((id) => id === 'CVE-2024-6').length, 3);
    t.mock.restoreAll();
  }
});
