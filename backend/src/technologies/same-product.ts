import type { EntityManager } from 'typeorm';
import { cveNameKey } from '../vulnerabilities/cve-record';
import { OPERATING_SYSTEM_CATALOG_KEYS } from '../vulnerabilities/vulnerability-alerts';
import { kindAnd, RECORD_KINDS, softwareReference, type RecordKind } from './software-kind';
import { assetInServiceSql } from './technology-reach.service';

/** What says which product a software is. */
export type ProductIdentity = {
  name: string;
  catalog_key: string | null;
  cpe_products: readonly string[] | null;
  cve_names: ReadonlyArray<{ vendor: string; product: string }> | null;
};

const cpes = ({ cpe_products }: ProductIdentity) => (cpe_products ?? []).map((product) => product.toLowerCase());
const published = ({ cve_names }: ProductIdentity) => (cve_names ?? []).map(({ vendor, product }) => `${cveNameKey(vendor)}|${cveNameKey(product)}`);

/**
 * Whether two software are one product: the same entry of the catalog, and two entries are two products
 * whatever else they share. Failing that a CPE identifier or a CVE.org name in common, else the same name.
 */
export function sameProduct(a: ProductIdentity, b: ProductIdentity): boolean {
  if (a.catalog_key && b.catalog_key) return a.catalog_key === b.catalog_key;
  const common = (left: string[], right: string[]) => left.some((item) => right.includes(item));
  return common(cpes(a), cpes(b)) || common(published(a), published(b)) || a.name.trim().toLowerCase() === b.name.trim().toLowerCase();
}

/** A technology or a utility that is the product an application follows. `servers`: those in service it is on. */
export type SameProductRecord = { kind: RecordKind; id: string; reference: string | null; name: string; servers: number };

/** A published name, letters and digits only: enough to keep the rows worth comparing (`sameProduct` decides). */
const nameKeySql = (text: string) => `regexp_replace(lower(${text}), '[^[:alnum:]]+', '', 'g')`;

/**
 * The technology or the utility of the workspace that is the same product as `software`, which the application
 * `applicationId` follows: the two can become one (`software-merge.ts`). One that other applications declare is
 * left out, it stays theirs. The most installed first.
 */
export async function sameProductRecord(mg: EntityManager, tenantId: string, software: ProductIdentity & { id: string }, applicationId: string): Promise<SameProductRecord | null> {
  const rows: Array<ProductIdentity & Omit<SameProductRecord, 'reference'> & { item_number: number }> = await mg.query(
    `SELECT t.id, t.kind, t.item_number, t.name, t.catalog_key, t.cpe_products, t.cve_names,
            (SELECT count(DISTINCT l.asset_id)::int FROM asset_technologies l JOIN assets s ON s.tenant_id = $1 AND s.id = l.asset_id AND ${assetInServiceSql('s')}
              WHERE l.tenant_id = $1 AND l.technology_id = t.id) AS servers
       FROM technologies t
      WHERE t.tenant_id = $1${kindAnd('t', RECORD_KINDS)} AND t.family <> 'operating_system'
        AND (t.catalog_key = $3 OR lower(btrim(t.name)) = lower(btrim($4)) OR lower(t.cpe_products::text)::text[] && $5::text[]
          OR EXISTS (SELECT 1 FROM jsonb_array_elements(t.cve_names) held JOIN jsonb_array_elements($6::jsonb) own ON ${nameKeySql(`held->>'product'`)} = ${nameKeySql(`own->>'product'`)}))
        AND NOT EXISTS (SELECT 1 FROM application_technologies d WHERE d.tenant_id = $1 AND d.technology_id = t.id AND d.application_id <> $2)
        AND NOT EXISTS (SELECT 1 FROM asset_technologies o WHERE o.tenant_id = $1 AND o.technology_id = t.id AND o.is_operating_system)
      ORDER BY servers DESC, t.item_number`,
    [tenantId, applicationId, software.catalog_key, software.name, cpes(software), JSON.stringify(software.cve_names ?? [])],
  );
  const found = rows.find((row) => !OPERATING_SYSTEM_CATALOG_KEYS.has(row.catalog_key ?? '') && sameProduct(row, software));
  return found ? { kind: found.kind, id: found.id, reference: softwareReference(found.kind, found.item_number), name: found.name, servers: found.servers } : null;
}
