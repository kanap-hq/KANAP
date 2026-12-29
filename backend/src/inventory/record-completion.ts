import type { EntityManager } from 'typeorm';
import { kindAnd, RECORD_KINDS, softwareReference, type RecordKind } from '../technologies/software-kind';
import type { InventoryNamesService } from './inventory-names.service';
import { withoutNestedLoops } from './inventory-statement';
import type { InventorySource, SoftwareProduct } from './inventory.types';
import type { SoftwareIdentity } from './software-name';
import { factsOf, productOf, recognize, targetKey } from './software-recognition';

type KnownProduct = Extract<SoftwareProduct, { kind: 'catalog' | 'cve_name' }>;
/** A technology or a utility typed by hand without an identifier, and the product the inventory reads it as. */
export type RecordToComplete = { id: string; kind: RecordKind; reference: string | null; name: string; editor: string | null; product: KnownProduct; software_ids: string[] };

/** Whether a version of the row in the audit log had an identifier: somebody took it off since. */
const HAD_IDENTIFIERS = `(l.before_json->>'catalog_key' IS NOT NULL
        OR COALESCE(l.before_json->'cpe_products', '[]'::jsonb) NOT IN ('[]'::jsonb, 'null'::jsonb) OR COALESCE(l.before_json->'cve_names', '[]'::jsonb) NOT IN ('[]'::jsonb, 'null'::jsonb))`;

/** A person had the import create this record under a name of theirs, in place of the product it knew. */
const NAMED_BY_A_PERSON = `(l.after_json->>'decision_maker' = 'person' AND l.after_json->>'technology_id' IS NULL AND l.after_json->>'application_id' IS NULL
        AND lower(l.after_json->>'product') = lower(t.name))`;

/**
 * The records Apply completes: they have no catalog entry, no CPE product and no CVE.org name, a software of the
 * servers is one of them, and what the rules, the catalog or CVE.org say of that software is sure without the record
 * (`recognize`). The record has the name of the product, no other publisher, and is the only one for it. One whose
 * identifiers a person took off stays as it is, and so does one a person had created in place of the known product. `tied`: the software this application attaches to a record.
 */
export async function recordsToComplete(
  names: InventoryNamesService, mg: EntityManager, tenantId: string,
  { source, software_ids, server_ids, tied = [] }: { source?: InventorySource | null; software_ids?: readonly string[]; server_ids?: readonly string[]; tied?: ReadonlyArray<{ software_id: string; technology_id: string }> } = {},
): Promise<RecordToComplete[]> {
  const rows = await withoutNestedLoops<Array<SoftwareIdentity & { software_id: string; id: string; kind: RecordKind; item_number: number; record_name: string; record_editor: string | null }>>(mg,
    `SELECT s.id AS software_id, s.software_key AS key, s.publisher, s.name, s.package_format, s.component, t.id, t.kind, t.item_number, t.name AS record_name, t.editor AS record_editor
       FROM inventory_software s
       LEFT JOIN jsonb_to_recordset($5::jsonb) AS w(software_id uuid, technology_id uuid) ON w.software_id = s.id
       JOIN technologies t ON t.tenant_id = s.tenant_id AND t.id = COALESCE(s.technology_id, w.technology_id)${kindAnd('t', RECORD_KINDS)}
      WHERE s.tenant_id = $1 AND s.state = 'ready' AND ($3::uuid[] IS NULL OR s.id = ANY($3::uuid[]))
        AND t.lifecycle IS DISTINCT FROM 'retired' AND t.catalog_key IS NULL AND t.catalog_state IS NULL
        AND COALESCE(cardinality(t.cpe_products), 0) = 0 AND COALESCE(t.cve_names, '[]'::jsonb) = '[]'::jsonb
        AND EXISTS (SELECT 1 FROM inventory_installations i JOIN asset_external_links h ON h.tenant_id = i.tenant_id AND h.id = i.host_id
                     WHERE i.tenant_id = s.tenant_id AND i.software_id = s.id AND i.missing_since IS NULL AND ($2::text IS NULL OR h.source = $2) AND ($4::uuid[] IS NULL OR h.id = ANY($4::uuid[]))
                       AND (h.state = 'linked' AND h.asset_id IS NOT NULL OR h.state = 'ambiguous' AND h.proposal->>'action' IN ('link', 'create')))
        AND NOT EXISTS (SELECT 1 FROM audit_log l WHERE l.tenant_id = $1 AND l.table_name = 'technologies' AND l.record_id = t.id AND ${HAD_IDENTIFIERS})
        AND NOT EXISTS (SELECT 1 FROM audit_log l WHERE l.tenant_id = $1 AND l.table_name = 'inventory_software' AND l.record_id = s.id AND ${NAMED_BY_A_PERSON})
      ORDER BY t.item_number, s.id`,
    [tenantId, source ?? null, software_ids ?? null, server_ids ?? null, JSON.stringify(tied)],
  );
  if (rows.length === 0) return [];
  // Read as if these records were not there: they are what the software would otherwise be recognised as.
  const known = await names.load(mg, tenantId, rows, new Set(rows.map(({ id }) => id)));
  const found = new Map<string, RecordToComplete & { products: Set<string> }>();
  for (const { software_id, id, kind, item_number, record_name, record_editor, ...software } of rows) {
    const { state, target } = recognize(software, known);
    const product = state === 'ready' && target && target.kind !== 'application' ? productOf(target) : null;
    if (product?.kind !== 'catalog' && product?.kind !== 'cve_name') continue;
    const bears = [
      { vendor: product.editor, product: product.name }, { vendor: software.publisher, product: software.name },
      ...(product.kind === 'catalog' ? known.ofCatalog(product.key)?.names ?? [] : [{ vendor: product.vendor, product: product.product }]),
    ];
    const { exact_name, same_publisher } = factsOf({ publisher: record_editor, name: record_name }, bears);
    if (!exact_name || same_publisher === false) continue;
    const item = found.get(id) ?? { id, kind, reference: softwareReference(kind, item_number), name: record_name, editor: record_editor, product, software_ids: [], products: new Set<string>() };
    item.software_ids.push(software_id);
    item.products.add(targetKey(product));
    found.set(id, item);
  }
  const all = Array.from(found.values());
  return all.filter(({ id, products, product }) => products.size === 1 && !all.some((other) => other.id !== id && other.products.has(targetKey(product))))
    .map(({ products: _, ...item }) => item);
}
