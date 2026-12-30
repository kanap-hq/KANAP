import { houseKeysOf, isBareProductName, publishedKeysOf, readProductName, sameReadProduct, signsOf, writesPlusOut, type ProductName, type ReadProductName } from '../vulnerabilities/cve-product-name';
import { cveNameKey } from '../vulnerabilities/cve-record';
import type { RecordKind } from '../technologies/software-kind';
import { isKnownUtility, PACKAGE_RULES, packagedProduct, ruleFor, SOFTWARE_RULES, typeRuleFor } from './software-rules';
import type { ApplicationTarget, SoftwareProduct, SoftwareReason, SoftwareTarget } from './inventory.types';
import { isDistribution, isPackage, type SoftwareIdentity } from './software-name';

/** A product a software may be: a technology of the tenant, an entry of the catalog, a name of CVE.org or an application. */
export type Named = { target: SoftwareTarget; read: ReadProductName; weight: number; /** Found by a resemblance: `read` is the software's name, not one the target bears. */ guess?: true };

export type Recognition = {
  state: 'to_decide' | 'ready' | 'set_aside';
  reason: SoftwareReason;
  target: SoftwareTarget | null;
  /** The best first, five at most. */
  candidates: SoftwareTarget[];
};

export const CANDIDATE_LIMIT = 5;

/** Names found by their words, so that a software is not compared with every product. */
export class NameIndex {
  private readonly byKey = new Map<string, Named[]>();

  constructor(names: readonly Named[]) {
    for (const name of names) {
      for (const key of nameKeys(name.read)) {
        const list = this.byKey.get(key);
        if (list) list.push(name);
        else this.byKey.set(key, [name]);
      }
    }
  }

  /** What bears one of the names of `read`: the caller compares them. */
  sharing(read: ReadProductName): Named[] {
    return Array.from(new Set(nameKeys(read).flatMap((key) => this.byKey.get(key) ?? [])));
  }

  /** What bears the start of the name, the longest first: `Microsoft Office LTSC Standard` finds `Microsoft Office`. */
  startOf(read: ReadProductName): Named[] {
    for (let length = read.words.length - 1; length > 0; length -= 1) {
      const start = read.words.slice(0, length);
      if (isBareProductName(start.join(' '))) continue;
      const part = { brand: read.brand, words: start };
      const found = this.sharing(part).filter((name) => related(part, name, false));
      if (found.length > 0) return found;
    }
    return [];
  }
}

/** One word that never says which product it is: `server`, `agent` (`isBareProductName`), a platform, or a short one of those. A short name such as `Git` does. */
const NO_PRODUCT = new Set(['windows', 'linux', 'unix', 'mac', 'macos', 'android', 'ios', 'sensor', 'api', 'app', 'cms', 'crm', 'erp', 'hub', 'sdk', 'web']);
export const isGeneric = (key: string): boolean => !key.includes(' ') && (NO_PRODUCT.has(key) || (key.length > 3 && isBareProductName(key)));
const samePublisher = (a: readonly string[], b: readonly string[]) => starts(a, b) || starts(b, a);

/** Whether a published vendor is the publisher an inventory gives, also written in one word (`RocketChat`) or as an account (`ipavlov`, Igor Pavlov). */
export function isPublisher(vendor: string, publisher: string | null): boolean {
  const [a, b] = [vendor, publisher].map((name) => readProductName({ vendor: name, product: '' }).brand);
  if (a.length === 0 || b.length === 0) return false;
  const oneWord = (one: readonly string[], other: readonly string[]) => one.length === 1
    && (other.some((_, index) => other.slice(0, index + 1).join('') === one[0]) || (other.length === 2 && `${other[0][0]}${other[1]}` === one[0]));
  return samePublisher(a, b) || oneWord(a, b) || oneWord(b, a);
}

/**
 * Whether a product found by a part of its name may be the software: the same publisher, the whole name
 * when one of the two publishers is not known, or a word that says more than `server`. FileZilla Server
 * is no Couchbase Server, and a sensor for Windows is not Windows.
 */
function related(read: ReadProductName, { read: other }: Named, whole = true): boolean {
  if (samePublisher(read.brand, other.brand)) return true;
  if (whole && (read.brand.length === 0 || other.brand.length === 0) && read.words.join(' ') === other.words.join(' ')) return true;
  const keys = nameKeys(other);
  return nameKeys(read).some((key) => keys.includes(key) && !isGeneric(key));
}

const starts = (words: readonly string[], start: readonly string[]) => start.length > 0 && start.every((word, index) => words[index] === word);

/** The spellings one product is found by: its words, with and without its publisher's in front. */
export function nameKeys(read: ReadProductName): string[] {
  if (read.words.length === 0) return [];
  const keys = [read.words.join(' ')];
  if (starts(read.words, read.brand)) {
    if (read.words.length > read.brand.length) keys.push(read.words.slice(read.brand.length).join(' '));
  } else if (read.brand.length > 0) keys.push([...read.brand, ...read.words].join(' '));
  return keys;
}

/** The keys to read on CVE.org for a software: its spellings, and the start of its name for the close ones. */
export function cveProductKeys(read: ReadProductName): string[] {
  const keys = nameKeys(read);
  for (let length = read.words.length - 1; length > 1; length -= 1) keys.push(...nameKeys({ brand: read.brand, words: read.words.slice(0, length) }));
  return Array.from(new Set([...keys, ...houseKeysOf(read)].filter((key) => !isBareProductName(key) || key === keys[0]).flatMap(publishedKeysOf)));
}

/** An application of the workspace, as far as it says whether a software is it. */
export type KnownApplication = { id: string; editor: string | null; in_house: boolean; /** It has a software of its own already, whose versions its page follows. */ tracks: boolean };

export type RecognitionNames = {
  technologies: NameIndex;
  catalog: NameIndex;
  /**
   * The one entry of the catalog a software clearly is (`suggestCatalogEntry`), as `ofCatalog` gives it;
   * `sure` also asks for the same publisher. Null when none answers, or several.
   */
  suggested: (software: SoftwareIdentity) => { target: SoftwareTarget; sure: boolean } | null;
  cve: NameIndex;
  applications: NameIndex;
  application: (id: string) => KnownApplication | null;
  /** The applications whose software is this product already. */
  followers: (product: SoftwareProduct) => string[];
  /**
   * The target of a catalog entry: the technology that carries it, or the entry; null when the catalog no
   * longer holds it. `sure` is false when a technology of the workspace has the name of the entry for another product.
   * `names`: those of the entry, each with who publishes it.
   */
  ofCatalog: (key: string) => { target: SoftwareTarget; sure: boolean; names: readonly ProductName[] } | null;
  /** Whether the CVE.org list is there: what it does not name is then known to have no name. */
  cveList: boolean;
  /** The target of a published name, when the CVE.org list holds it. */
  ofCve: (vendor: string, product: string) => SoftwareTarget | null;
};

export const targetKey = (target: SoftwareTarget): string => {
  if (target.kind === 'catalog') return `catalog:${target.key}`;
  // The first bar ends the publisher's name.
  if (target.kind === 'cve_name') return `cve:${target.vendor.replace(/\|/g, '%7C')}|${target.product}`.toLowerCase();
  return target.kind === 'new' || target.kind === 'new_application' ? `${target.kind}:${target.name}`.toLowerCase() : `${target.kind}:${target.id}`;
};

/** The product a target creates a record for, or the application it names follows; null for a record of the workspace. */
export function productOf(target: SoftwareTarget): SoftwareProduct | null {
  if (target.kind === 'technology') return null;
  if (target.kind === 'application' || target.kind === 'new_application') return target.product ?? null;
  const { as: _, ...product } = target;
  return product;
}

/** The record a target creates, technology or utility; null when it creates none, or an application. */
export const createdKind = (target: SoftwareTarget): RecordKind | null => (
  target.kind === 'catalog' || target.kind === 'cve_name' || target.kind === 'new' ? target.as ?? 'technology' : null);

/** The type Kadratis proposes for a product: the shipped rules, then the catalog, whose entries applications depend on, else a tool. */
export function proposedKind(product: SoftwareProduct, softwareName: string): RecordKind {
  const ruled = typeRuleFor(product.name) ?? (product.kind === 'catalog' ? null : typeRuleFor(softwareName));
  return ruled?.type ?? (product.kind === 'catalog' ? 'technology' : 'utility');
}

/** A product as the record of this kind: `as` is written for a utility alone. */
export const asKind = (product: SoftwareProduct, kind: RecordKind): SoftwareTarget => (kind === 'utility' ? { ...product, as: kind } : product);

/**
 * One product is one record: the lines of a product follow what a person, or else Kad, said of one of
 * them, the latest first. Returns the lines nobody decided on, with what they become.
 */
export function alignProducts<T extends { target: SoftwareTarget | null; own: SoftwareTarget | null; decided_as: string | null; decided_at: Date | string | null }>(rows: readonly T[]): Array<{ row: T; target: SoftwareTarget }> {
  const leaders = new Map<string, T>();
  const rank = (row: T) => (row.decided_as === 'person' ? 1 : 0);
  for (const row of rows) {
    const product = row.decided_as && row.target ? productOf(row.target) : null;
    if (!product) continue;
    const held = leaders.get(targetKey(product));
    if (!held || rank(row) > rank(held) || (rank(row) === rank(held) && new Date(row.decided_at!) > new Date(held.decided_at!))) leaders.set(targetKey(product), row);
  }
  return rows.flatMap((row) => {
    const product = !row.decided_as && row.own ? productOf(row.own) : null;
    return product ? [{ row, target: leaders.get(targetKey(product))?.target ?? row.own! }] : [];
  });
}

export type CandidateFacts = { same_publisher: boolean | null; exact_name: boolean };

/** What is known of a candidate, by the names it bears: the same publisher or not (null: one of them is not known), the same name or not. */
export function factsOf(software: Pick<SoftwareIdentity, 'publisher' | 'name'>, names: readonly ProductName[]): CandidateFacts {
  const read = readProductName({ vendor: software.publisher, product: software.name });
  const others = names.map(readProductName);
  const publishers = others.filter(({ brand }) => brand.length > 0);
  return {
    same_publisher: read.brand.length === 0 || publishers.length === 0 ? null : publishers.some(({ brand }) => samePublisher(brand, read.brand)),
    exact_name: others.some((other) => other.words.join(' ') === read.words.join(' ') || sameReadProduct(read, other)),
  };
}

/**
 * The targets of a list, each once, the heaviest first inside a tier (the spelling that keeps its `++` before it). A published name is left out when a
 * technology or an entry already listed bears it, or another spelling of it is: `MySQL` of the catalog is
 * the `MySQL Server` of CVE.org, which writes its publisher `Oracle` and `Oracle Corporation`. A record that
 * names no publisher, or a distribution (`n/a / redis`, `Debian / redis`), speaks of the product of that name.
 */
function targetsOf(...tiers: Named[][]): SoftwareTarget[] {
  const kept = new Map<string, SoftwareTarget>();
  const borne: ReadProductName[] = [];
  const writtenOut = (target: SoftwareTarget) => target.kind === 'cve_name' && writesPlusOut(target.product);
  const saysWho = ({ brand }: ReadProductName) => brand.length > 0 && !isDistribution(brand);
  for (const tier of tiers) {
    for (const { target, read, guess } of [...tier].sort((a, b) => Number(saysWho(b.read)) - Number(saysWho(a.read)) || Number(writtenOut(a.target)) - Number(writtenOut(b.target)) || b.weight - a.weight)) {
      const name = saysWho(read) ? read : { brand: [], words: read.words };
      const twin = target.kind === 'cve_name' && borne.some((other) => saysWho(other) && sameReadProduct(other, name));
      if (twin && !kept.has(targetKey(target))) continue;
      if (!guess && target.kind !== 'application') borne.push(read);
      if (!kept.has(targetKey(target))) kept.set(targetKey(target), target);
    }
  }
  return Array.from(kept.values());
}

/**
 * What a software is, from the shipped rules, then from the names of the workspace, of the catalog and
 * of CVE.org. One sure answer is ready; anything else is a question, with what it may be and why. Sure
 * is: the same product name **and** the same publisher. An application of the workspace that bears the
 * name, or follows the product, is that software, unless a technology or a utility of the workspace is it
 * too, the application is made in house, its editor is another one, or two applications may be meant: a
 * person says. `systems`: those of the servers it was read on, when they are known.
 */
export function recognize(software: SoftwareIdentity, names: RecognitionNames, systems: readonly string[] = []): Recognition {
  const setAside = (reason: SoftwareReason): Recognition => ({ state: 'set_aside', reason, target: null, candidates: [] });
  if (software.component) return setAside(software.component === 'system' ? 'system_component' : software.component === 'built_in' ? 'built_in_app' : 'update');

  const read = readProductName({ vendor: software.publisher, product: software.name });
  const rule = ruleFor(isPackage(software) ? PACKAGE_RULES : SOFTWARE_RULES, software.name, software.publisher);
  if (rule && 'set_aside' in rule.outcome) return setAside(rule.outcome.set_aside);
  if (rule && 'catalog' in rule.outcome) {
    const entry = names.ofCatalog(rule.outcome.catalog);
    // The workspace first: its record of that very name, never a second one beside it.
    const own = entry?.target.kind === 'catalog' && !isPackage(software)
      ? targetsOf(names.technologies.sharing(read).filter(({ read: other }) => other.brand.length > 0 && sameReadProduct(read, other))) : [];
    if (own.length === 1) return ready(own[0], 'technology_name');
    if (entry) return entry.sure ? ready(entry.target, 'rule') : ask('publisher_differs', [entry.target]);
  }
  if (software.package_format && !(rule && 'cve' in rule.outcome)) {
    return setAside(/^lib|-(?:dev|devel|libs?|common|data|doc)$/.test(software.name.toLowerCase()) ? 'library' : 'distribution_package');
  }

  const suggested = names.suggested(software);
  const entry = isPackage(software) ? null : names.ofCatalog(packagedProduct(software.name) ?? '');
  const packaged = entry && { target: entry.target, sure: entry.sure && factsOf(software, entry.names).same_publisher === true };
  const guesses = [suggested, packaged].flatMap((guess) => guess ?? []);
  const tiers = [
    { reason: 'technology_name' as const, found: names.technologies.sharing(read) },
    { reason: 'catalog_name' as const, found: [...guesses.map(({ target }) => ({ target, read, weight: 1, guess: true as const })), ...names.catalog.sharing(read)] },
    { reason: 'cve_name' as const, found: names.cve.sharing(read) },
  ];
  const publisherKnown = read.brand.length > 0;
  const alike = targetsOf(...tiers.map((tier) => tier.found.filter((name) => related(read, name))));
  const ruled = rule && 'cve' in rule.outcome && rule.outcome.cve ? names.ofCve(rule.outcome.cve.vendor, rule.outcome.cve.product) : null;
  const known = ruled && inItsOwnWriting(ruled);
  if (rule && 'client' in rule.outcome) {
    const { name, editor } = rule.outcome.client;
    const client = readProductName({ vendor: editor, product: name });
    const recorded = targetsOf(names.technologies.sharing(client).filter((other) => sameReadProduct(client, other.read)));
    const target = recorded[0] ?? typed({ kind: 'new', name, editor });
    // Never the application of that name, which is the server.
    if (systems.length > 0 && systems.every((system) => /windows/i.test(system)) && isPublisher(editor, software.publisher)) return { state: 'ready', reason: 'rule', target, candidates: [target] };
    return ask('client', [target, ...alike.filter((other) => targetKey(other) !== targetKey(target))]);
  }
  for (const tier of tiers) {
    // The technologies of the workspace come before what a rule says of CVE.org.
    if (known && tier.reason !== 'technology_name') return ready(known, 'rule');
    if (packaged?.sure && tier.reason !== 'technology_name') return ready(packaged.target, 'rule');
    // The spellings of one published name are one product; two technologies or two entries are not.
    const same = tier.found.filter((name) => name.read.brand.length > 0 && !guesses.some((guess) => guess.target === name.target && !guess.sure) && sameReadProduct(read, name.read));
    const targets = targetsOf(same);
    if (!publisherKnown) break;
    // A technology of the workspace has the name and no publisher, or another one: never a second one beside it unasked.
    if (targets.length === 0 && tier.reason === 'technology_name' && tier.found.length > 0) return ask('publisher_differs', alike);
    if (targets.length === 0) continue;
    if (tier.reason === 'cve_name') return ready(inItsOwnWriting(targets[0]), tier.reason);
    if (targets.length > 1) return ask('several_candidates', targets);
    // The catalog has the name, and more than one entry may be meant: a person says.
    return tier.reason === 'catalog_name' && !suggested?.sure ? ask('name_close', alike) : ready(targets[0], tier.reason);
  }
  if (alike.length > 0) return ask(publisherKnown ? 'publisher_differs' : 'publisher_missing', alike);
  const close = targetsOf(names.technologies.startOf(read), names.catalog.startOf(read), names.cve.startOf(read));
  if (close.length > 0) return ask('name_close', close);
  return names.cveList && isKnownUtility(software.name) ? ready({ kind: 'new', name: software.name, editor: software.publisher }, 'rule') : ask('unknown', []);

  /** Named as the servers write it: `Veeam Agent for Microsoft Windows`, where CVE.org keeps `Agent for Microsoft Windows` of Veeam. */
  function inItsOwnWriting(target: SoftwareTarget): SoftwareTarget {
    return target.kind === 'cve_name' ? { ...target, name: software.name } : target;
  }
  function ask(reason: SoftwareReason, candidates: SoftwareTarget[], applications = sameNamed()): Recognition {
    const only = candidates.length === 1 ? productOf(candidates[0]) : null;
    // The application answers what the publisher left open; the product is sure when the application names its publisher.
    if (reason === 'unknown') return joined({ kind: 'new', name: software.name, editor: software.publisher }, applications) ?? question();
    if (reason === 'publisher_missing' && only) {
      const editor = applications.length === 1 ? names.application(applications[0].id)?.editor ?? null : null;
      return joined(only.editor && editor && isPublisher(only.editor, editor) ? only : { kind: 'new', name: software.name, editor }, applications) ?? question();
    }
    return question();

    function question(): Recognition {
      return {
        state: 'to_decide',
        reason: applications.length > 0 ? 'also_application' : reason === 'publisher_differs' && candidates.length === 0 ? 'unknown' : reason,
        target: null,
        candidates: [...candidates.slice(0, Math.max(1, CANDIDATE_LIMIT - applications.length)).map(typed), ...applications].slice(0, CANDIDATE_LIMIT),
      };
    }
  }
  function ready(target: SoftwareTarget, reason: SoftwareReason): Recognition {
    const product = productOf(target);
    const applications = sameNamed(target);
    const application = product && joined(product, applications);
    if (application) return application;
    if (applications.length > 0) return ask(reason, [target], applications);
    return { state: 'ready', reason, target: typed(target), candidates: [typed(target)] };
  }
  /** The one application this product is, when nothing contradicts it. */
  function joined(product: SoftwareProduct, named: ApplicationTarget[]): Recognition | null {
    const followers = names.followers(product);
    if (followers.length > 1) return null;
    const id = followers[0] ?? (named.length === 1 && named[0].kind === 'application' ? named[0].id : null);
    const application = id ? names.application(id) : null;
    if (!application || (followers.length === 0 && (application.in_house || application.tracks || !agrees(application.editor, product.editor)))) return null;
    const target: SoftwareTarget = { kind: 'application', id: application.id, product };
    return { state: 'ready', reason: 'application_name', target, candidates: [target] };
  }
  /** Whether nothing says the application is another publisher's. The publisher of a package is the distribution. */
  function agrees(editor: string | null, published: string | null): boolean {
    const known = [isPackage(software) ? null : software.publisher, published].filter((name): name is string => !!name && readProductName({ vendor: name, product: '' }).brand.length > 0);
    return !editor || known.length === 0 || known.some((name) => isPublisher(name, editor));
  }
  function typed(target: SoftwareTarget): SoftwareTarget {
    return target.kind === 'catalog' || target.kind === 'cve_name' || target.kind === 'new' ? asKind(productOf(target)!, proposedKind(target, software.name)) : target;
  }
  /** The applications that bear the name of the software, or of what it would become, or follow that product. */
  function sameNamed(target?: SoftwareTarget): Array<Extract<ApplicationTarget, { kind: 'application' }>> {
    const product = target && productOf(target);
    const named = product ? [readProductName({ vendor: product.kind === 'cve_name' ? product.vendor : product.editor, product: product.name })] : [];
    const ids = [...(product ? names.followers(product) : []), ...targetsOf([read, ...named].flatMap((name) => names.applications.sharing(name))).flatMap((item) => (item.kind === 'application' ? [item.id] : []))];
    return Array.from(new Set(ids)).map((id) => ({ kind: 'application' as const, id }));
  }
}

/**
 * Of the products that share a typed name, the one it says: the only one that bears it, signs included, or the
 * one published under its own name (`7-Zip / 7-Zip`), whoever the person gives as its publisher (`selfNamed`).
 * None for a name too common to say a product, or when the workspace has it on another record.
 */
export function onlyNamed(name: string, candidates: readonly SoftwareTarget[], selfNamed: boolean): SoftwareTarget | null {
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
