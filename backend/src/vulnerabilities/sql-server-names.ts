/**
 * Microsoft gives each cumulative update of SQL Server a name of its own on CVE.org (`Microsoft SQL Server 2022
 * for x64-based Systems (CU 28)`): a new one every few weeks, which no catalog holds in time. A technology that
 * declares one name of a release is read by all of them. Service packs stay out: they are versions of their own.
 */
import type { EntityManager } from 'typeorm';
import type { CveName } from './cve-affected-rules';
import { cveNameKey } from './cve-record';

const VENDOR = 'microsoft';
const UPDATE_NAME = /^microsoft sql server (20\d\d)(?: for x64 based systems)?(?: for)? (?:cu ?\d+|gdr|cu gdr)$/;

export async function withSqlServerUpdates(mg: EntityManager, names: CveName[]): Promise<CveName[]> {
  const declared = new Set(names.map((name) => `${cveNameKey(name.vendor)}|${cveNameKey(name.product)}`));
  const releases = new Set(Array.from(declared).flatMap((key) => (key.startsWith(`${VENDOR}|`) ? UPDATE_NAME.exec(key.slice(VENDOR.length + 1))?.[1] ?? [] : [])));
  if (releases.size === 0) return names;
  const published: Array<{ product_key: string }> = await mg.query(
    `SELECT DISTINCT product_key FROM vulnerability_cve_affected
      WHERE vendor_key = $1 AND product_key >= 'microsoft sql server 20' AND product_key < 'microsoft sql server 21'`,
    [VENDOR],
  );
  return [...names, ...published.flatMap(({ product_key: product }) => {
    const version = UPDATE_NAME.exec(product)?.[1];
    return version && releases.has(version) && !declared.has(`${VENDOR}|${product}`) ? [{ vendor: VENDOR, product, version }] : [];
  })];
}
