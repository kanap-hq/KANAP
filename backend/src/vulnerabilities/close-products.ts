import type { EntityManager } from 'typeorm';
import { escapeLikePattern } from '../common/ag-grid-filtering';
import { softwareIdentity } from '../inventory/software-name';
import { isGeneric, nameKeys } from '../inventory/software-recognition';
import type { CatalogProduct } from '../technologies/catalog/technology-catalog.service';
import { cveListEnabled } from './cve-list-feed.service';
import { NO_PRODUCT_KEYS, publisherOf, qualifiedProductName, readProductName, sameReadProduct, technologyNameOf, type ReadProductName } from './cve-product-name';
import { cveNameKey } from './cve-record';
import { cveNamePairKey } from './cve-names.service';
import { kindAnd, RECORD_KINDS, softwareReference, type RecordKind } from '../technologies/software-kind';

/**
 * The products a software without identifier may be (26.12.5), for a person to choose: the ones whose names
 * share the words that say which product it is, in the catalog, on CVE.org and in the NVD. Read from the lists
 * Kadratis already keeps: nothing is asked outside. Never linked by itself, however close.
 */
export type CloseProduct = {
  name: string;
  editor: string | null;
  /** The entry of the catalog it is, which also brings its versions and its dates. */
  catalog_key: string | null;
  /** What its vulnerabilities are searched on: the spellings of the product in the two lists. */
  cpe_products: string[];
  cve_names: Array<{ vendor: string; product: string }>;
  /** The vulnerabilities these identifiers name in the lists kept here: a low estimate, the NVD being read in full once a product is declared. */
  vulnerabilities: number;
};

/** `record`: the technology or the utility its vulnerabilities are followed on already. */
export type CloseProductChoice = CloseProduct & { record: { id: string; kind: RecordKind; reference: string | null; name: string } | null };

/** As many as a person reads at a glance. */
const LIMIT = 3;
/** The words looked up, the names read for them, and the spellings of one product that are kept. */
const WORDS = 4;
const NAMES_READ = 300;
const SPELLINGS = 12;
/** Under it, the names share a word among many others. */
const LIKENESS = 0.5;
/** A published name with twenty times fewer vulnerabilities than the closest product is a stray record of it (`Firefox for`). */
const STRAY = 20;

type Found = { read: ReadProductName; weight: number; catalog?: CatalogProduct; cpe?: string; name?: { vendor: string; product: string } };

const LINK_WORDS = new Set(['a', 'and', 'by', 'das', 'de', 'der', 'des', 'die', 'du', 'et', 'for', 'fur', 'la', 'le', 'les', 'of', 'on', 'pour', 'the', 'und', 'with']);
/** Words of an edition or of a way to deliver it, beside those of `isGeneric`. */
const EDITION_WORDS = new Set(['bundle', 'business', 'edition', 'free', 'home', 'language', 'lite', 'pack', 'package', 'personal', 'plus', 'premium', 'pro', 'ultimate', 'version']);
/** A word that says something of the product: no link word, no number or version. */
const counts = (word: string) => !/^\d/.test(word) && !LINK_WORDS.has(word);
/** A word that says which product it is: no kind of software, no letter or two. */
const tells = (word: string) => counts(word) && word.length > 2 && !EDITION_WORDS.has(word) && !isGeneric(word);

/** `a:winscp:winscp` as a publisher and a product. */
export const cpeAsName = (cpe: string): { vendor: string; product: string } => {
  const [, vendor = '', product = ''] = cpe.split(/(?<!\\):/).map((part) => part.replace(/\\(.)/g, '$1').replace(/_/g, ' '));
  return { vendor, product };
};

/** The words of a name that are not its publisher's; all of them when it has no other (`WinSCP / WinSCP`). */
function ownWords({ words }: ReadProductName, brands: ReadonlySet<string>): string[] {
  const said = words.filter(counts);
  const own = said.filter((word) => !brands.has(word));
  return own.length > 0 ? own : said;
}

/**
 * How close two names are, from 0 to 1. One has to say the other: `Temurin JDK with Hotspot` says `Temurin`, and
 * `RDS for MySQL` says `RDS`, while `Planning Caves` and `Planning Analytics` share a word and nothing else. Words
 * that only tell a kind of software (`Database Client`) count between two products of one publisher, or in a name
 * that is whole in the other (`GLPI Agent` of Teclib, published by the GLPI project). Another number is another
 * product: `Sage 100` is no `Sage 1410`, nor `Power BI Desktop` a `POWER 8L`.
 * `brands`: the publishers' words, those of a name typed with its publisher in front included.
 */
export function closeness(software: ReadProductName, other: ReadProductName, brands: ReadonlySet<string>): number {
  const [mine, its] = [ownWords(software, brands), ownWords(other, brands)];
  const [here, there] = [new Set([...software.brand, ...software.words]), new Set([...other.brand, ...other.words])];
  const says = (words: string[], name: ReadonlySet<string>) => words.length > 0 && words.every((word) => name.has(word));
  const onePublisher = software.brand.some((word) => there.has(word));
  // Between two publishers, the whole name: the `Active Directory` of one is no `Active Backup` of another.
  const telling = software.brand.length > 0 && other.brand.length > 0 && !onePublisher ? [] : mine.filter(tells);
  if (!says(its, here) && !says(telling.length > 0 ? telling : mine, there)) return 0;
  const numbers = (name: ReadProductName) => name.words.filter((word) => /^\d/.test(word));
  const [mineNumbers, itsNumbers] = [numbers(software), numbers(other)];
  if (itsNumbers.length > 0 && !itsNumbers.some((word) => mineNumbers.includes(word)) && (mineNumbers.length > 0 || !says(mine, there))) return 0;
  const shared = [...mine.filter((word) => there.has(word)), ...its.filter((word) => here.has(word))];
  const whole = says(software.words.filter(counts), there) && software.words.some(tells);
  if (shared.length === 0 || (!shared.some(tells) && !onePublisher && !whole)) return 0;
  const sum = (words: Iterable<string>) => Array.from(new Set(words)).filter(counts).reduce((total, word) => total + (tells(word) ? brands.has(word) ? 0.5 : 1 : 0.25), 0);
  const likeness = (2 * sum(Array.from(here).filter((word) => there.has(word)))) / (sum(here) + sum(there));
  return likeness < LIKENESS ? 0 : likeness;
}

/** `taken`: the entries of the catalog another record has; their names are proposed for themselves. */
export async function closeProducts(
  mg: EntityManager, software: { name: string; editor: string | null }, catalog: readonly CatalogProduct[], taken: ReadonlySet<string> = new Set(),
): Promise<CloseProduct[]> {
  const identity = softwareIdentity({ name: software.name, publisher: software.editor, version: null });
  if (!identity) return [];
  const read = readProductName({ vendor: software.editor, product: identity.name });
  const telling = Array.from(new Set(read.words)).filter(tells);
  if (telling.length === 0) return [];
  const own = telling.filter((word) => !read.brand.includes(word));
  const words = (own.length > 0 ? own : telling).slice(0, WORDS);

  const found: Found[] = catalog.filter((entry) => !taken.has(entry.key)).flatMap((entry) => [
    { vendor: entry.editor, product: entry.name }, ...(entry.cve_names ?? []).filter((name) => !name.version), ...entry.cpe_products.map(cpeAsName),
  ].map((name) => ({ read: readProductName(name), weight: 0, catalog: entry })));
  for (const row of await publishedNames(mg, words)) found.push({ read: readProductName(row), weight: row.n, name: { vendor: row.vendor, product: row.product } });
  for (const row of await nvdProducts(mg, words)) found.push({ read: readProductName(cpeAsName(row.product)), weight: row.n, cpe: row.product });

  // The first word of a name typed without its publisher is often the publisher: `VMware ESXi`.
  const first = read.brand.length === 0 && read.words.length > 1 && found.some(({ read: other }) => other.brand[0] === read.words[0]) ? [read.words[0]] : [];
  const mine = { brand: [...read.brand, ...first], words: read.words };
  const scored = found.map((item) => ({ ...item, score: closeness(mine, item.read, new Set([...mine.brand, ...item.read.brand])) })).filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score || Number(!!b.catalog) - Number(!!a.catalog) || b.weight - a.weight);
  const groups: Array<typeof scored> = [];
  for (const item of scored) {
    const group = groups.find((items) => items.some((other) => (item.catalog ? other.catalog === item.catalog : sameReadProduct(other.read, item.read))));
    if (group) group.push(item);
    else groups.push([item]);
  }
  const products = groups.slice(0, LIMIT * 4).map((items): { score: number; product: CloseProduct } => {
    const entry = items.find((item) => item.catalog)?.catalog ?? null;
    const names = items.flatMap(({ name }) => name ?? []);
    const cpes = items.flatMap(({ cpe }) => cpe ?? []);
    const said = written(names.find(({ product }) => /\p{Lu}/u.test(product)) ?? names[0] ?? cpeAsName(cpes[0] ?? ''));
    return {
      score: items[0].score,
      product: {
        name: entry?.name ?? (nameKeys(items[0].read).includes(read.words.join(' ')) ? identity.name : names.length > 0 ? technologyNameOf(said) : qualifiedProductName(said)),
        editor: entry?.editor ?? names.map(({ vendor }) => publisherOf(vendor)).find(Boolean) ?? (names.length > 0 ? null : said.vendor),
        catalog_key: entry?.key ?? null,
        cpe_products: entry ? entry.cpe_products : cpes.slice(0, SPELLINGS),
        cve_names: entry ? (entry.cve_names ?? []).map(({ vendor, product }) => ({ vendor, product })) : names.slice(0, SPELLINGS),
        vulnerabilities: 0,
      },
    };
  });
  await count(mg, products.map(({ product }) => product));
  products.sort((a, b) => b.score - a.score || b.product.vulnerabilities - a.product.vulnerabilities);
  const most = products[0]?.product.vulnerabilities ?? 0;
  return products.map(({ product }) => product).filter((product, at) => at === 0 || product.catalog_key || product.vulnerabilities * STRAY >= most).slice(0, LIMIT);
}

/** A name of the NVD, or one written as it writes them, as a person reads it: `meraki_mx` is `Meraki Mx`. */
const written = (name: { vendor: string; product: string }): { vendor: string; product: string } => {
  const read = (text: string) => (/\p{Lu}/u.test(text) ? text : text.replace(/_/g, ' ').replace(/(?<![\p{L}\p{N}])\p{Ll}/gu, (letter) => letter.toUpperCase()));
  return { vendor: read(name.vendor), product: read(name.product) };
};

/**
 * The products close to a software of the workspace, each with the record that has it already, for who reads the
 * records (`records`). An entry of the catalog is proposed whole unless one of them has it: one record per entry.
 */
export async function closeProductsFor(
  mg: EntityManager, tenantId: string, software: { id: string; name: string; editor: string | null }, catalog: readonly CatalogProduct[], records = true,
): Promise<CloseProductChoice[]> {
  const others: Array<{ id: string; kind: RecordKind; item_number: number; name: string; catalog_key: string | null; cpe_products: string[]; cve_names: Array<{ vendor: string; product: string }> }> = records ? await mg.query(
    `SELECT id, kind, item_number, name, catalog_key, cpe_products, cve_names FROM technologies WHERE tenant_id = $1 AND id <> $2${kindAnd(null, RECORD_KINDS)} AND lifecycle <> 'retired' ORDER BY item_number`, [tenantId, software.id],
  ) : [];
  const products = await closeProducts(mg, software, catalog, new Set(others.flatMap((other) => other.catalog_key ?? [])));
  return products.map((product) => {
    const names = new Set(product.cve_names.map(cveNamePairKey));
    const holder = others.find((other) => other.cpe_products.some((cpe) => product.cpe_products.includes(cpe)) || other.cve_names.some((name) => names.has(cveNamePairKey(name))));
    return { ...product, record: holder ? { id: holder.id, kind: holder.kind, reference: softwareReference(holder.kind, holder.item_number), name: holder.name } : null };
  });
}

async function publishedNames(mg: EntityManager, words: readonly string[]): Promise<Array<{ vendor: string; product: string; n: number }>> {
  if (!cveListEnabled()) return [];
  return mg.query(
    `SELECT mode() WITHIN GROUP (ORDER BY a.vendor) AS vendor, mode() WITHIN GROUP (ORDER BY a.product) AS product, count(DISTINCT a.cve_id)::int AS n
       FROM vulnerability_cve_affected a JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id AND r.state = 'published'
      WHERE a.product_key LIKE ANY($1::text[]) AND string_to_array(a.product_key, ' ') && $2::text[]
        AND a.vendor_key <> '' AND a.product_key <> ALL($3::text[]) AND length(a.vendor) <= 200 AND length(a.product) <= 200
      GROUP BY a.vendor_key, a.product_key ORDER BY n DESC LIMIT ${NAMES_READ}`,
    [words.map((word) => `%${escapeLikePattern(word)}%`), words, NO_PRODUCT_KEYS],
  );
}

/** Software and systems: a device alone names no version of what runs on it. */
async function nvdProducts(mg: EntityManager, words: readonly string[]): Promise<Array<{ product: string; n: number }>> {
  return mg.query(
    `SELECT product, count(DISTINCT cve_id)::int AS n FROM vulnerability_cve_matches
      WHERE vulnerable AND product LIKE ANY($1::text[]) AND product NOT LIKE 'h:%'
      GROUP BY product ORDER BY n DESC LIMIT ${NAMES_READ}`,
    [words.map((word) => `%${escapeLikePattern(word)}%`)],
  );
}

/** The vulnerabilities of each product here, whichever list names them. */
export async function count(mg: EntityManager, products: Array<Pick<CloseProduct, 'cpe_products' | 'cve_names' | 'vulnerabilities'>>): Promise<void> {
  if (products.length === 0) return;
  const cpes = products.flatMap(({ cpe_products }, at) => cpe_products.map((cpe) => ({ at, cpe })));
  const names = products.flatMap(({ cve_names }, at) => cve_names.map(({ vendor, product }) => ({ at, vendor: cveNameKey(vendor), product: cveNameKey(product) })));
  const rows: Array<{ at: number; n: number }> = await mg.query(
    `SELECT at, count(DISTINCT cve_id)::int AS n FROM (
       SELECT p.at, m.cve_id FROM unnest($1::int[], $2::text[]) AS p(at, cpe) JOIN vulnerability_cve_matches m ON m.product = p.cpe AND m.vulnerable
       UNION ALL
       SELECT p.at, a.cve_id FROM unnest($3::int[], $4::text[], $5::text[]) AS p(at, vendor, product)
         JOIN vulnerability_cve_affected a ON a.vendor_key = p.vendor AND a.product_key = p.product
         JOIN vulnerability_cve_records r ON r.cve_id = a.cve_id AND r.state = 'published'
     ) AS named GROUP BY at`,
    [cpes.map(({ at }) => at), cpes.map(({ cpe }) => cpe), names.map(({ at }) => at), names.map(({ vendor }) => vendor), names.map(({ product }) => product)],
  );
  for (const { at, n } of rows) products[at].vulnerabilities = Number(n);
}
