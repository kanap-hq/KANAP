import { ConflictException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditSourceOptions } from '../../audit/audit.service';
import { accentFreeKey, nameWords } from '../../common/name-matching';
import { productRelease } from '../../vulnerabilities/vulnerability-rules';
import { readSoftware } from '../technology-rows';
import type { CatalogProduct, TechnologyCatalogService } from './technology-catalog.service';
import { kindAnd, RECORD_KINDS } from '../software-kind';

/**
 * The catalog entry a hand-typed technology looks like (lot V1 of 26.12.5): one proposal, only when
 * it is clear. A technology without catalog key has no identifier of the catalog, no version date
 * and no name CVE.org knows; the person attaches it to the entry with one gesture, and keeps the
 * name they chose.
 *
 * Clear means: the same name, case and accents aside; else the same name once the publisher's
 * leading words are set aside on both sides and the spacing ignored ("vSphere" for "VMware
 * vSphere", "Microsoft SQL Server" for "SQL Server", "NodeJS" for "Node.js"). The entry's products
 * as the NVD and CVE.org name them count like its name ("VMware ESXi" for "VMware vSphere"), those
 * of one release aside. A remainder made of
 * common words only ("Linux", "Server") says nothing. A publisher typed on the technology that
 * shares no word with the entry's rules it out. No likeness score, and no proposal as soon as two
 * entries answer.
 */

/** Words that name no product on their own. */
const COMMON_WORDS = new Set([
  'access', 'application', 'backup', 'client', 'cloud', 'controller', 'data', 'database', 'delivery', 'desktop', 'edition',
  'engine', 'enterprise', 'environment', 'firewall', 'firmware', 'foundation', 'gateway', 'infra', 'java', 'linux', 'management',
  'manager', 'monitoring', 'network', 'office', 'os', 'platform', 'relational', 'runtime', 'security', 'server', 'service',
  'services', 'software', 'studio', 'virtual', 'web',
]);

/** The words that name an entry's publisher: its editor, the vendor of its CPE products and of its CVE.org names. */
function vendorWords(product: CatalogProduct): Set<string> {
  return new Set([
    product.editor,
    ...product.cpe_products.map((cpe) => cpe.split(':')[1] ?? ''),
    ...(product.cve_names ?? []).map((name) => name.vendor),
  ].flatMap((value) => (accentFreeKey(value) === 'n/a' ? [] : nameWords(value))));
}

/** What else names the entry: its CPE products and its CVE.org names, those of one release aside. */
function productNames(product: CatalogProduct): string[] {
  return [
    ...product.cpe_products.filter((cpe) => !productRelease(cpe)).map((cpe) => cpe.split(':')[2] ?? ''),
    ...(product.cve_names ?? []).filter((name) => !name.version).map((name) => name.product),
  ];
}

/** The name without its leading publisher words, joined; at least one word stays. */
function withoutPublisher(name: string, vendors: ReadonlySet<string>): string[] {
  const words = nameWords(name);
  let from = 0;
  while (from < words.length - 1 && vendors.has(words[from])) from += 1;
  return words.slice(from);
}

export function suggestCatalogEntry(
  technology: { name: string; editor: string | null },
  catalog: readonly CatalogProduct[],
  /** Catalog keys a technology of the tenant holds, and the names of its other technologies. */
  taken: { keys: ReadonlySet<string>; names: ReadonlySet<string> },
): CatalogProduct | null {
  const editor = nameWords(technology.editor ?? '');
  const open = catalog.filter((product) => !taken.keys.has(product.key) && !taken.names.has(accentFreeKey(product.name)));
  const published = open.filter((product) => {
    if (editor.length === 0) return true;
    const vendors = vendorWords(product);
    return editor.some((word) => vendors.has(word));
  });
  const name = accentFreeKey(technology.name);
  const same = published.filter((product) => accentFreeKey(product.name) === name);
  if (same.length > 0) return same.length === 1 ? same[0] : null;
  const close = published.filter((product) => {
    const vendors = vendorWords(product);
    const typed = withoutPublisher(technology.name, vendors);
    if (typed.every((word) => COMMON_WORDS.has(word))) return false;
    return typed.join('') !== '' && [product.name, ...productNames(product)]
      .some((listed) => typed.join('') === withoutPublisher(listed, vendors).join(''));
  });
  return close.length === 1 ? close[0] : null;
}

type Opts = { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions };

/** The proposal for one technology; none once it has a catalog key, or is retired. */
export async function catalogSuggestionFor(catalog: TechnologyCatalogService, idOrRef: string, opts: Opts) {
  const { manager: mg, tenantId } = opts;
  const technology = await readSoftware(mg, tenantId, idOrRef, RECORD_KINDS);
  if (technology.catalog_key || technology.lifecycle === 'retired') return { technology_id: technology.id, suggestion: null };
  const others: Array<{ name: string; catalog_key: string | null }> = await mg.query(
    `SELECT name, catalog_key FROM technologies WHERE tenant_id = $1 AND id <> $2${kindAnd(null, RECORD_KINDS)}`,
    [tenantId, technology.id],
  );
  const entry = suggestCatalogEntry(technology, catalog.all(), {
    keys: new Set(others.map((row) => row.catalog_key).filter((key): key is string => !!key)),
    names: new Set(others.map((row) => accentFreeKey(row.name))),
  });
  return {
    technology_id: technology.id,
    suggestion: entry ? { key: entry.key, name: entry.name, editor: entry.editor } : null,
  };
}

/**
 * Attaches the technology to the entry proposed for it, through the adoption (which completes the
 * record and keeps its name). The key is checked against today's proposal: nothing else attaches here.
 */
export async function linkCatalogSuggestion(catalog: TechnologyCatalogService, idOrRef: string, key: unknown, opts: Opts & { language?: unknown }) {
  const { technology_id, suggestion } = await catalogSuggestionFor(catalog, idOrRef, opts);
  if (!suggestion || suggestion.key !== String(key ?? '')) {
    throw new ConflictException('This suggestion no longer applies. Reload the page.');
  }
  return catalog.adopt(suggestion.key, { ...opts, into: technology_id });
}
