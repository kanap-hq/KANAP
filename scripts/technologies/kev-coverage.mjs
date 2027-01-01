#!/usr/bin/env node
// Measures how many exploited vulnerabilities (the CISA KEV catalog) concern a product of the
// technology catalog Kadratis ships, and lists the missing products, most exploited first. It is
// run before each version (doc/releasing.md): the list says what to add to the catalog.
//
// Usage: node scripts/technologies/kev-coverage.mjs [--since YYYY[-MM-DD]] [--top N] [--json]
//                                                   [--catalog <file>] [--kev <file>]
//                                                   [--nvd <file>] [--no-cve-org]
//
// `--since` compares the day CISA added the CVE (`dateAdded`), 2024 by default. A CVE is covered
// when a catalog entry holds one of the CPE products the NVD marks vulnerable on it, or one of
// the vendor and product names its CVE.org record publishes (`cve_names`).
//
// The KEV file names a vendor and a product in its own words, with no CPE. The products of each
// CVE therefore come from two public sources, without a database: the NVD, which returns every KEV
// CVE in one page (`hasKev`), then CVE.org for the CVE whose CPE products are not in the catalog.
// `--kev` and `--nvd` read a file already downloaded. Set NVD_API_KEY to send it to the NVD; it is
// never logged. CISA can list a CVE before its record is published (CVE.org answers 404): it is left
// out of the figure, and the output names it. Any other CVE.org record that cannot be read stops the
// run: a missing name would lower the figure in silence. `--no-cve-org` measures on the CPE alone, and the output says so.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const CATALOG = resolve(ROOT, 'backend/src/technologies/catalog/technologies.catalog.json');
/** The mirror CISA maintains: `www.cisa.gov` refuses some networks. Same address as the backend. */
const KEV_URL = 'https://raw.githubusercontent.com/cisagov/kev-data/develop/known_exploited_vulnerabilities.json';
const NVD_URL = 'https://services.nvd.nist.gov/rest/json/cves/2.0?hasKev&resultsPerPage=2000';
const CVE_ORG_URL = 'https://cveawg.mitre.org/api/cve';
const CVE_ORG_PARALLEL = 6;

/** Comparison key of a CVE.org vendor or product. Twin of `cveNameKey` in cve-record.ts. */
export function cveNameKey(text) {
  return String(text ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

const nameKey = (vendor, product) => `${cveNameKey(vendor)}\0${cveNameKey(product)}`;

/** `cpe:2.3:a:vendor:product:…` → `a:vendor:product`; an escaped colon stays in its component. */
export function cpeProductOf(criteria) {
  const parts = String(criteria).replace(/^cpe:2\.3:/i, '').match(/(?:\\.|[^:\\])+/g) ?? [];
  return parts.length >= 3 && /^[aoh]$/i.test(parts[0]) ? parts.slice(0, 3).join(':').toLowerCase() : null;
}

/** The CPE products an NVD record marks vulnerable. */
export function nvdProducts(cve) {
  const products = new Set();
  const visit = (node) => {
    for (const match of node.cpeMatch ?? []) {
      const product = match.vulnerable ? cpeProductOf(match.criteria) : null;
      if (product) products.add(product);
    }
    for (const child of [...(node.nodes ?? []), ...(node.children ?? [])]) visit(child);
  };
  for (const configuration of cve?.configurations ?? []) visit(configuration);
  return [...products];
}

/** The `{ vendor, product }` names of a CVE.org record: its publisher and the ADP containers. */
export function cveOrgNames(record) {
  const containers = [record?.containers?.cna, ...(record?.containers?.adp ?? [])];
  return containers.flatMap((container) => container?.affected ?? [])
    .filter((item) => item?.product)
    .map((item) => ({ vendor: item.vendor ?? '', product: item.product }));
}

/** The keys of the catalog entries that hold one of these CPE products or CVE.org names. */
export function catalogIndex(products) {
  const byCpe = new Map();
  const byName = new Map();
  const put = (map, key, entry) => map.set(key, [...(map.get(key) ?? []), entry]);
  for (const product of products) {
    for (const id of product.cpe_products ?? []) put(byCpe, id.toLowerCase(), product.key);
    for (const name of product.cve_names ?? []) put(byName, nameKey(name.vendor, name.product), product.key);
  }
  return {
    entriesOf: ({ cpe = [], names = [] }) => [...new Set([
      ...cpe.flatMap((id) => byCpe.get(id) ?? []),
      ...names.flatMap((name) => byName.get(nameKey(name.vendor, name.product)) ?? []),
    ])].sort(),
  };
}

/** The KEV entries added on `since` or later (`2024` is 2024-01-01). */
export function kevSince(vulnerabilities, since) {
  const day = /^\d{4}$/.test(since) ? `${since}-01-01` : since;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error(`--since needs a year or a day, got ${since}`);
  return vulnerabilities.filter((item) => item.dateAdded >= day);
}

/**
 * `found`: per CVE id, `{ cpe, names }`. The missing products are grouped as the KEV names them,
 * with the CPE products and CVE.org names to look at when the product is added.
 */
export function coverage(kev, products, found) {
  const index = catalogIndex(products);
  const missing = new Map();
  let covered = 0;
  for (const item of kev) {
    const seen = found.get(item.cveID) ?? {};
    if (index.entriesOf(seen).length) {
      covered += 1;
      continue;
    }
    const key = nameKey(item.vendorProject, item.product);
    const row = missing.get(key) ?? { vendor: item.vendorProject.trim(), product: item.product.trim(), cves: [], cpe: new Set(), names: new Set() };
    row.cves.push(item.cveID);
    for (const id of seen.cpe ?? []) row.cpe.add(id);
    for (const name of seen.names ?? []) row.names.add(`${name.vendor} | ${name.product}`);
    missing.set(key, row);
  }
  return {
    total: kev.length,
    covered,
    percent: kev.length ? Math.round((covered / kev.length) * 1000) / 10 : 0,
    missing: [...missing.values()]
      .map((row) => ({ ...row, cpe: [...row.cpe].sort(), names: [...row.names].sort() }))
      .sort((a, b) => b.cves.length - a.cves.length || `${a.vendor} ${a.product}`.localeCompare(`${b.vendor} ${b.product}`, 'en')),
  };
}

async function readJson(url, headers = {}) {
  for (let attempt = 1; ; attempt += 1) {
    let failure;
    try {
      const response = await fetch(url, { headers: { accept: 'application/json', ...headers }, signal: AbortSignal.timeout(120_000) });
      if (response.ok) return await response.json();
      failure = Object.assign(new Error(`${url}: HTTP ${response.status}`), { status: response.status });
      if (response.status < 500 && ![403, 408, 429].includes(response.status)) attempt = 3;
    } catch (error) {
      failure = error;
    }
    if (attempt >= 3) throw failure;
    await new Promise((done) => setTimeout(done, 5000 * attempt));
  }
}

/** The CVE.org names of each CVE, and the CVE whose record is not published yet (404). */
async function readCveOrg(ids) {
  const names = new Map();
  const unpublished = [];
  const queue = [...ids];
  await Promise.all(Array.from({ length: CVE_ORG_PARALLEL }, async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      try {
        names.set(id, cveOrgNames(await readJson(`${CVE_ORG_URL}/${id}`)));
      } catch (error) {
        if (error?.status !== 404) throw error;
        unpublished.push(id);
      }
    }
  }));
  return { names, unpublished: unpublished.sort() };
}

const readFile = (file) => JSON.parse(readFileSync(resolve(file), 'utf8'));

/** Measures the coverage and returns the text to print. */
export async function main(argv) {
  const value = (name) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : undefined);
  const since = value('--since') ?? '2024';
  const { products } = readFile(value('--catalog') ?? CATALOG);
  const kev = kevSince((value('--kev') ? readFile(value('--kev')) : await readJson(KEV_URL)).vulnerabilities, since);

  const key = (process.env.NVD_API_KEY ?? '').trim();
  const nvd = value('--nvd') ? readFile(value('--nvd')) : await readJson(NVD_URL, key ? { apiKey: key } : {});
  if (nvd.vulnerabilities.length < nvd.totalResults) throw new Error(`the NVD holds ${nvd.totalResults} KEV CVE and answered ${nvd.vulnerabilities.length}: read the next page too`);
  const found = new Map(nvd.vulnerabilities.map(({ cve }) => [cve.id, { cpe: nvdProducts(cve), names: [] }]));
  for (const { cveID } of kev) if (!found.has(cveID)) found.set(cveID, { cpe: [], names: [] });

  const cveOrg = !argv.includes('--no-cve-org');
  let unpublished = [];
  if (cveOrg) {
    const index = catalogIndex(products);
    const read = await readCveOrg(kev.map((item) => item.cveID).filter((id) => !index.entriesOf(found.get(id)).length));
    for (const [id, names] of read.names) found.get(id).names = names;
    unpublished = read.unpublished;
  }

  const result = coverage(kev.filter((item) => !unpublished.includes(item.cveID)), products, found);
  if (argv.includes('--json')) {
    return `${JSON.stringify({ since, cve_org: cveOrg, entries: products.length, unpublished: unpublished.length, unpublished_cves: unpublished, ...result }, null, 2)}\n`;
  }
  const top = Number(value('--top') ?? 50);
  let text = `${result.covered} of ${result.total} exploited vulnerabilities since ${since} concern a product of the catalog: ${result.percent} % (${products.length} entries${cveOrg ? '' : ', CPE only'}).\n`;
  if (unpublished.length) text += `Left out, no record published at CVE.org yet: ${unpublished.length} (${unpublished.join(', ')}).\n`;
  text += `${result.missing.length} products are missing${result.missing.length > top ? `, the first ${top}` : ''}:\n`;
  for (const row of result.missing.slice(0, top)) {
    text += `${String(row.cves.length).padStart(4)}  ${row.vendor} | ${row.product}  [${row.cpe.slice(0, 3).join(' ')}]\n`;
  }
  return text;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((text) => process.stdout.write(text)).catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.message : error}\n`);
    process.exit(1);
  });
}
