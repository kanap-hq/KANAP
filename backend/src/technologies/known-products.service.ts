import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { EntityManager } from 'typeorm';
import type { AuditSourceOptions } from '../audit/audit.service';
import { accentFreeKey } from '../common/name-matching';
import { InventoryNamesService } from '../inventory/inventory-names.service';
import type { SoftwareTarget } from '../inventory/inventory.types';
import { softwareIdentity } from '../inventory/software-name';
import { NameIndex, recognize } from '../inventory/software-recognition';
import { cveListEnabled } from '../vulnerabilities/cve-list-feed.service';
import { CveNamesService, type CveNameOffer } from '../vulnerabilities/cve-names.service';
import { closeProductsFor, count, type CloseProductChoice } from '../vulnerabilities/close-products';
import { publisherOf, readProductName, sameReadProduct, signsOf, technologyNameOf } from '../vulnerabilities/cve-product-name';
import { cveNameKey } from '../vulnerabilities/cve-record';
import { entryOfShortName, suggestCatalogEntry } from './catalog/catalog-suggestion';
import { entryBearers } from './catalog/entry-bearer';
import { matchesSearch, shippedKeysWithNothingPublished, TechnologyCatalogService, type CatalogProduct } from './catalog/technology-catalog.service';
import { kindAnd, RECORD_KINDS, softwareReference, type RecordKind } from './software-kind';
import { TechnologiesService } from './technologies.service';
import { optionalText, readSoftware, type TechnologyRow } from './technology-rows';

/** A product Kadratis knows: an entry of the catalog, or a name published on CVE.org. */
export type KnownProductTarget = { kind: 'catalog'; key: string } | { kind: 'cve_name'; vendor: string; product: string };
export type KnownProduct = { target: KnownProductTarget; name: string; editor: string | null };
/** A technology or a utility of the workspace. */
export type ProductRecord = { id: string; kind: RecordKind; reference: string | null; name: string };
/** `record`: the one that is this product already; nothing is created nor linked beside it. */
export type KnownProductChoice = KnownProduct & { record: ProductRecord | null };

type Opts = { manager: EntityManager; tenantId: string; userId?: string | null; audit?: AuditSourceOptions };

const CHOICES = 20;
const OPERATING_SYSTEM = 'operating_system';

/** What tells the vulnerabilities of a record: without any, none is looked for. */
export const hasIdentifiers = (record: Pick<TechnologyRow, 'catalog_key' | 'cpe_products' | 'cve_names'>): boolean => (
  !!record.catalog_key || (record.cpe_products ?? []).length > 0 || (record.cve_names ?? []).length > 0);

/**
 * The products these words find: the entries of the catalog by name, then the names published on
 * CVE.org that no entry has. Without the CVE.org list, the catalog alone answers.
 */
export async function findProducts(catalog: TechnologyCatalogService, cveNames: CveNamesService, mg: EntityManager, tenantId: string, q: unknown): Promise<{ entries: CatalogProduct[]; published: CveNameOffer[] }> {
  const words = String(q ?? '').trim().toLowerCase();
  if (words.length < 2) return { entries: [], published: [] };
  const entries = Array.from((await catalog.effectiveProducts(mg)).values()).filter((entry) => matchesSearch(entry, words))
    .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
  if (!cveListEnabled() || cveNameKey(words).length < 2) return { entries, published: [] };
  const named = new Set(entries.map((entry) => entry.name.toLowerCase()));
  const { items } = await cveNames.offers(mg, tenantId, words, () => catalog.cveNames(mg, words));
  return { entries, published: items.filter((offer) => !named.has(offer.name.toLowerCase())) };
}

/**
 * The product a technology or a utility is, when a person types it by hand: proposed when it is clear,
 * searched otherwise, and written on the record or with it. The recognition is the one an import and an
 * application use (`software-recognition.ts`).
 */
@Injectable()
export class KnownProductsService {
  constructor(
    private readonly technologies: TechnologiesService,
    private readonly catalog: TechnologyCatalogService,
    private readonly cveNames: CveNamesService,
    private readonly names: InventoryNamesService,
  ) {}

  /** The product one record looks like; none once it has its catalog entry, or is retired. */
  async suggestion(idOrRef: string, opts: Opts): Promise<{ record: TechnologyRow; suggestion: KnownProduct | null }> {
    const record = await readSoftware(opts.manager, opts.tenantId, idOrRef, RECORD_KINDS);
    return { record, suggestion: record.catalog_key || record.lifecycle === 'retired' ? null : await this.proposal({ ...record, kind: record.kind as RecordKind }, opts) };
  }

  /**
   * What a record is answered: the product it clearly is (`suggestion`), else the closest ones for a person to choose
   * (`close`), when nothing identifies it. A record of the catalog whose identifiers were taken off is answered them
   * again, its own entry among them. `nothing_published`: its entry of the catalog has no vulnerability under its name.
   * A suggestion says how many are known here, and whether its publisher lists them by package (`by_package`), where
   * few bear the name of the system.
   */
  async answer(idOrRef: string, opts: Opts): Promise<{ suggestion: (KnownProduct & { vulnerabilities: number; by_package: boolean }) | null; close: CloseProductChoice[]; nothing_published: boolean }> {
    const { record, suggestion } = await this.suggestion(idOrRef, opts);
    const identified = (record.cpe_products ?? []).length > 0 || (record.cve_names ?? []).length > 0;
    const nothing_published = !identified && !!record.catalog_key && shippedKeysWithNothingPublished().includes(record.catalog_key);
    const asks = !identified && !nothing_published && !suggestion && record.lifecycle !== 'retired';
    return { suggestion: suggestion && await this.counted(suggestion, opts.manager), nothing_published, close: asks ? await closeProductsFor(opts.manager, opts.tenantId, record, this.catalog.all().filter((entry) => fits(entry, record.kind as RecordKind))) : [] };
  }

  private async counted(product: KnownProduct, mg: EntityManager) {
    const { target } = product;
    const entry = target.kind === 'catalog' ? this.catalog.shippedProduct(target.key) : null;
    const known = { cpe_products: entry?.cpe_products ?? [], cve_names: target.kind === 'cve_name' ? [target] : (entry?.cve_names ?? []).map(({ vendor, product: name }) => ({ vendor, product: name })), vulnerabilities: 0 };
    await count(mg, [known]);
    return { ...product, vulnerabilities: known.vulnerabilities, by_package: !!entry?.security_tracker };
  }

  /**
   * The product a name and a publisher say, when it is clear: the catalog's (`suggestCatalogEntry`, or its short name), then,
   * for a record nothing identifies, a published one. None when several answer, or when another record has it.
   */
  async proposal(typed: { id?: string; kind: RecordKind; name: string; editor: string | null; cpe_products?: string[]; cve_names?: TechnologyRow['cve_names'] }, { manager: mg, tenantId }: Opts): Promise<KnownProduct | null> {
    const others: Array<{ name: string; catalog_key: string | null }> = await mg.query(
      `SELECT name, catalog_key FROM technologies WHERE tenant_id = $1 AND id IS DISTINCT FROM $2::uuid${kindAnd(null, RECORD_KINDS)}`, [tenantId, typed.id ?? null],
    );
    const taken = {
      keys: new Set(others.map((row) => row.catalog_key).filter((key): key is string => !!key)),
      names: new Set(others.map((row) => accentFreeKey(row.name))),
    };
    const offered = this.catalog.all().filter((entry) => fits(entry, typed.kind));
    const entry = suggestCatalogEntry(typed, offered, taken) ?? entryOfShortName(typed, offered, taken);
    if (entry) return ofEntry(entry);
    if (hasIdentifiers({ catalog_key: null, cpe_products: typed.cpe_products ?? [], cve_names: typed.cve_names ?? [] })) return null;

    const software = softwareIdentity({ name: typed.name, publisher: typed.editor, version: null });
    if (!software) return null;
    const nobody = new NameIndex([]);
    const { target, reason, candidates } = recognize(software, { ...(await this.names.load(mg, tenantId, [software], new Set(typed.id ? [typed.id] : []))), applications: nobody, followers: () => [], application: () => null });
    const found = target ?? (reason === 'publisher_missing' || reason === 'publisher_differs' ? onlyNamed(software.name, candidates, reason === 'publisher_differs') : null);
    if (found?.kind === 'cve_name') return ofName(found);
    const known = found?.kind === 'catalog' ? offered.find(({ key, name }) => key === found.key && !taken.keys.has(key) && !taken.names.has(accentFreeKey(name))) : undefined;
    return known ? ofEntry(known) : null;
  }

  /** What a search offers to a new record of this kind, or to the one to link (`record`), the closest names first. */
  async search(q: unknown, options: { kind: RecordKind; limit?: unknown; record?: string }, { manager: mg, tenantId }: Opts): Promise<{ items: KnownProductChoice[] }> {
    const own = options.record ? await readSoftware(mg, tenantId, options.record, RECORD_KINDS) : null;
    const kind = own ? own.kind as RecordKind : options.kind;
    const { entries, published } = await findProducts(this.catalog, this.cveNames, mg, tenantId, q);
    const records: Array<{ id: string; kind: RecordKind; item_number: number; name: string; catalog_key: string | null; cve_names: unknown }> = entries.length === 0 ? [] : await mg.query(
      `SELECT id, kind, item_number, name, catalog_key, cve_names FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)}`, [tenantId],
    );
    const bearerOf = entryBearers(records.filter((record) => record.id !== own?.id));
    const holder = (entry: CatalogProduct): ProductRecord | null => {
      const row = records.find((record) => record.catalog_key === entry.key)
        ?? records.find((record) => record.id !== own?.id && record.name.trim().toLowerCase() === entry.name.toLowerCase())
        ?? bearerOf(entry);
      return row ? { id: row.id, kind: row.kind, reference: softwareReference(row.kind, row.item_number), name: row.name } : null;
    };
    const items = [
      ...entries.filter((entry) => fits(entry, kind)).map((entry) => ({ ...ofEntry(entry), record: holder(entry) })),
      ...published.map((offer) => ({ target: { kind: 'cve_name' as const, vendor: offer.vendor, product: offer.product }, name: offer.name, editor: offer.editor, record: own && offer.technology?.id === own.id ? null : offer.technology })),
    ];
    const limit = Math.min(Math.max(Math.trunc(Number(options.limit)) || CHOICES, 1), CHOICES);
    const typed = accentFreeKey(String(q ?? '').trim());
    return { items: items.sort((a, b) => distance(a.name, typed) - distance(b.name, typed)).slice(0, limit) };
  }

  /**
   * Links a record to a product, which completes it (the publisher it lacks, the identifiers, the versions of an
   * entry) and keeps its name. A record that has identifiers already takes the entry proposed for it, and no other.
   */
  async link(idOrRef: string, raw: unknown, opts: Opts & { language?: unknown }) {
    const { manager: mg, tenantId } = opts;
    const target = targetOf(raw);
    const record = await readSoftware(mg, tenantId, idOrRef, RECORD_KINDS);
    if (record.catalog_key || record.lifecycle === 'retired' || (hasIdentifiers(record) && !sameTarget((await this.suggestion(record.id, opts)).suggestion?.target, target))) {
      throw new ConflictException('This suggestion no longer applies. Reload the page.');
    }
    if (target.kind === 'catalog') {
      this.entry(target.key, record.kind as RecordKind);
      return this.catalog.adopt(target.key, { ...opts, into: record.id });
    }
    const offer = await this.offer(target, opts);
    if (offer.technology && offer.technology.id !== record.id) throw new ConflictException(`This product is already in the workspace: ${offer.technology.reference}.`);
    // Read again under its lock: two people may link it at once.
    const held = await readSoftware(mg, tenantId, record.id, RECORD_KINDS, true);
    if (hasIdentifiers(held)) throw new ConflictException('This suggestion no longer applies. Reload the page.');
    const after = await this.technologies.update(held.id, {
      cve_names: await this.spellings(offer, held.editor, opts), ...(!held.editor && offer.editor ? { editor: offer.editor } : {}),
    } as Parameters<TechnologiesService['update']>[1], { ...opts, kind: held.kind });
    return { ok: true, created: false, versions_added: 0, technology: recordOf(after) };
  }

  /** The record of a product: the one the workspace has, untouched, or a new one, complete. */
  async create(raw: unknown, opts: Opts & { kind: RecordKind; language?: unknown }): Promise<{ created: boolean; technology: ProductRecord }> {
    const { manager: mg, tenantId, kind } = opts;
    const target = targetOf(raw);
    if (target.kind === 'catalog') {
      const entry = this.entry(target.key, kind);
      const [there]: Array<{ id: string; kind: RecordKind; item_number: number; name: string }> = await mg.query(
        `SELECT id, kind, item_number, name FROM technologies WHERE tenant_id = $1${kindAnd(null, RECORD_KINDS)} AND (catalog_key = $2 OR lower(btrim(name)) = lower($3)) ORDER BY (catalog_key = $2) DESC NULLS LAST LIMIT 1`,
        [tenantId, entry.key, entry.name],
      );
      if (there) return { created: false, technology: recordOf(there) };
      // Another record that is this product already is completed, not doubled (`entryBearers`).
      const { created, technology } = await this.catalog.adopt(entry.key, opts);
      return { created, technology: technology as ProductRecord };
    }
    const offer = await this.offer(target, opts);
    if (offer.technology) return { created: false, technology: offer.technology };
    const record = await this.technologies.create({ name: offer.name, editor: offer.editor, cve_names: await this.spellings(offer, null, opts) } as Parameters<TechnologiesService['create']>[0], opts);
    return { created: true, technology: recordOf(record) };
  }

  /** Every spelling of a published name, for a record that names this publisher (`InventoryNamesService.spellings`). */
  spellings({ vendor, product }: { vendor: string; product: string }, editor: string | null, { manager }: Pick<Opts, 'manager'>) {
    return this.names.spellings(manager, { vendor, product }, [editor]);
  }

  /** The entry of that exact name, for a record of this kind. */
  entryNamed(name: string, kind: RecordKind): KnownProduct | null {
    const entry = this.catalog.all().find((item) => fits(item, kind) && item.name.toLowerCase() === name.trim().toLowerCase());
    return entry ? ofEntry(entry) : null;
  }

  private entry(key: string, kind: RecordKind): CatalogProduct {
    const entry = this.catalog.shippedProduct(key);
    if (!entry) throw new NotFoundException('Catalog entry not found');
    if (!fits(entry, kind)) throw new BadRequestException('An operating system is a technology.');
    return entry;
  }

  private async offer(name: { vendor: string; product: string }, { manager, tenantId }: Opts): Promise<CveNameOffer> {
    const offer = await this.cveNames.offer(manager, tenantId, name);
    if (!offer) throw new NotFoundException('No published vulnerability names this product.');
    return offer;
  }
}

const ofEntry = ({ key, name, editor }: CatalogProduct): KnownProduct => ({ target: { kind: 'catalog', key }, name, editor });
const ofName = ({ vendor, product }: { vendor: string; product: string }): KnownProduct => ({ target: { kind: 'cve_name', vendor, product }, name: technologyNameOf({ vendor, product }), editor: publisherOf(vendor) });
/** An operating system is never a utility. */
const fits = (entry: CatalogProduct, kind: RecordKind) => kind === 'technology' || entry.family !== OPERATING_SYSTEM;
const recordOf = (row: { id: string; kind: unknown; item_number: number; name: string }): ProductRecord => ({ id: row.id, kind: row.kind as RecordKind, reference: softwareReference(row.kind as RecordKind, row.item_number), name: row.name });

function targetOf(raw: unknown): KnownProductTarget {
  const target = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  if (target.kind === 'catalog') return { kind: 'catalog', key: String(target.key ?? '').trim() };
  if (target.kind !== 'cve_name') throw new BadRequestException('Unknown target.');
  const [vendor, product] = [optionalText(target.vendor, 'Vendor', 200), optionalText(target.product, 'Product', 200)];
  if (!vendor || !product) throw new BadRequestException('A published name needs a vendor and a product.');
  return { kind: 'cve_name', vendor, product };
}

const sameTarget = (a: KnownProductTarget | undefined, b: KnownProductTarget): boolean => (
  a?.kind === 'catalog' ? b.kind === 'catalog' && a.key === b.key
    : !!a && b.kind === 'cve_name' && cveNameKey(a.vendor) === cveNameKey(b.vendor) && cveNameKey(a.product) === cveNameKey(b.product));

/**
 * Of the products that share a typed name, the one it says: the only one that bears it, signs included, or the
 * one published under its own name (`7-Zip / 7-Zip`), whoever the person gives as its publisher (`selfNamed`).
 * None for a name too common to say a product, or when the workspace has it on another record.
 */
function onlyNamed(name: string, candidates: readonly SoftwareTarget[], selfNamed: boolean): SoftwareTarget | null {
  if (candidates.some((candidate) => candidate.kind === 'technology')) return null;
  const read = readProductName({ vendor: null, product: name });
  const named = candidates.filter((candidate) => {
    const [vendor, product] = candidate.kind === 'cve_name' ? [candidate.vendor, candidate.product] : candidate.kind === 'catalog' ? [candidate.editor, candidate.name] : [null, ''];
    return signsOf(product) === signsOf(name) && sameReadProduct(read, readProductName({ vendor, product }));
  });
  const own = named.filter((candidate) => candidate.kind === 'cve_name' && cveNameKey(candidate.vendor) === cveNameKey(candidate.product));
  if (own.length === 1 && named.every((candidate) => candidate.kind === 'cve_name')) return own[0];
  return named.length === 1 && !selfNamed ? named[0] : null;
}

/** How far a name is from what was typed: the same, its start, the start of a word, inside it, or found by something else. */
function distance(name: string, typed: string): number {
  const key = accentFreeKey(name);
  if (key === typed) return 0;
  const at = key.indexOf(typed);
  return at < 0 ? 4 : at === 0 ? 1 : /[\p{L}\p{N}]/u.test(key[at - 1]) ? 3 : 2;
}
