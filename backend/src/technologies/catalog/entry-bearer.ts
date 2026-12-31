import { cveNameKey } from '../../vulnerabilities/cve-record';

/** What the rule reads of a technology or a utility. */
export type BearerRow = { catalog_key: string | null; cve_names: unknown };

/** A name that says a version (`Microsoft Office 2019`) is one release of the entry, no more. */
function namesOf(value: unknown): string[] {
  return (Array.isArray(value) ? value : []).filter((name) => name && typeof name.product === 'string' && !name.version)
    .map(({ vendor, product }) => `${cveNameKey(String(vendor ?? ''))}|${cveNameKey(product)}`);
}

/**
 * The record that is the product of an entry without having it: it bears one of its published names,
 * whatever it is called (`Acrobat Reader` for Adobe Acrobat Reader). Adopting the entry completes that
 * record instead of making a second one. Null when none does, or two (Firefox and its ESR): nothing
 * says which. `rows`: records of the same space of names (`namespaceOf`), those of an entry are left out.
 */
export function entryBearers<Row extends BearerRow>(rows: readonly Row[]): (entry: { cve_names?: unknown }) => Row | null {
  const bearers = new Map<string, Row[]>();
  for (const row of rows) {
    if (!row.catalog_key) for (const name of new Set(namesOf(row.cve_names))) bearers.set(name, [...(bearers.get(name) ?? []), row]);
  }
  return (entry) => {
    if (bearers.size === 0) return null;
    const found = new Set(namesOf(entry.cve_names).flatMap((name) => bearers.get(name) ?? []));
    return found.size === 1 ? Array.from(found)[0] : null;
  };
}
