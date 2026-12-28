import { isBareProductName, readProductName, sameReadProduct, type ProductName, type ReadProductName } from '../vulnerabilities/cve-product-name';
import { PACKAGE_RULES, packagedProduct, ruleFor, SOFTWARE_RULES } from './software-rules';
import type { SoftwareReason, SoftwareTarget } from './inventory.types';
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
  return Array.from(new Set(keys.filter((key) => !isBareProductName(key) || key === keys[0])));
}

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
  /**
   * The target of a catalog entry: the technology that carries it, or the entry; null when the catalog no
   * longer holds it. `sure` is false when a technology of the workspace has the name of the entry for another product.
   * `names`: those of the entry, each with who publishes it.
   */
  ofCatalog: (key: string) => { target: SoftwareTarget; sure: boolean; names: readonly ProductName[] } | null;
  /** The target of a published name, when the CVE.org list holds it. */
  ofCve: (vendor: string, product: string) => SoftwareTarget | null;
};

export const targetKey = (target: SoftwareTarget): string => {
  if (target.kind === 'catalog') return `catalog:${target.key}`;
  // The first bar ends the publisher's name.
  if (target.kind === 'cve_name') return `cve:${target.vendor.replace(/\|/g, '%7C')}|${target.product}`.toLowerCase();
  return target.kind === 'new' || target.kind === 'new_application' ? `${target.kind}:${target.name}`.toLowerCase() : `${target.kind}:${target.id}`;
};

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
 * The targets of a list, each once, the heaviest first inside a tier. A published name is left out when a
 * technology or an entry already listed bears it, or another spelling of it is: `MySQL` of the catalog is
 * the `MySQL Server` of CVE.org, which writes its publisher `Oracle` and `Oracle Corporation`. A record that
 * names no publisher, or a distribution (`n/a / redis`, `Debian / redis`), speaks of the product of that name.
 */
function targetsOf(...tiers: Named[][]): SoftwareTarget[] {
  const kept = new Map<string, SoftwareTarget>();
  const borne: ReadProductName[] = [];
  const saysWho = ({ brand }: ReadProductName) => brand.length > 0 && !isDistribution(brand);
  for (const tier of tiers) {
    for (const { target, read, guess } of [...tier].sort((a, b) => Number(saysWho(b.read)) - Number(saysWho(a.read)) || b.weight - a.weight)) {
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
 * name is always a question: only a person knows which of the two it is.
 */
export function recognize(software: SoftwareIdentity, names: RecognitionNames): Recognition {
  const setAside = (reason: SoftwareReason): Recognition => ({ state: 'set_aside', reason, target: null, candidates: [] });
  if (software.component) return setAside(software.component === 'system' ? 'system_component' : software.component === 'built_in' ? 'built_in_app' : 'update');

  const read = readProductName({ vendor: software.publisher, product: software.name });
  const rule = ruleFor(isPackage(software) ? PACKAGE_RULES : SOFTWARE_RULES, software.name, software.publisher);
  if (rule && 'set_aside' in rule.outcome) return setAside(rule.outcome.set_aside);
  if (rule && 'catalog' in rule.outcome) {
    const entry = names.ofCatalog(rule.outcome.catalog);
    if (entry) return entry.sure ? ready(entry.target, 'rule') : ask('publisher_differs', [entry.target]);
  }
  if (software.package_format && !(rule && ('ask' in rule.outcome || 'cve' in rule.outcome))) {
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
  // The technology is named as the servers write it, not as CVE.org keeps it.
  const known = ruled?.kind === 'cve_name' ? { ...ruled, name: software.name } : ruled;
  if (rule && 'ask' in rule.outcome) return ask(rule.outcome.ask, known ? [known, ...alike.filter((target) => targetKey(target) !== targetKey(known))] : alike);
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
  return close.length > 0 ? ask('name_close', close) : ask('unknown', []);

  /** `KeePassXC`, where CVE.org says `keepassxc`. */
  function inItsOwnWriting(target: SoftwareTarget): SoftwareTarget {
    return target.kind === 'cve_name' && target.name.toLowerCase() === software.name.toLowerCase() ? { ...target, name: software.name } : target;
  }
  function ask(reason: SoftwareReason, candidates: SoftwareTarget[]): Recognition {
    const applications = sameNamed();
    return {
      state: 'to_decide',
      reason: applications.length > 0 ? 'also_application' : reason === 'publisher_differs' && candidates.length === 0 ? 'unknown' : reason,
      target: null,
      candidates: [...candidates.slice(0, Math.max(1, CANDIDATE_LIMIT - applications.length)), ...applications].slice(0, CANDIDATE_LIMIT),
    };
  }
  function ready(target: SoftwareTarget, reason: SoftwareReason): Recognition {
    const applications = sameNamed(target);
    if (applications.length > 0) return ask(reason, [target]);
    return { state: 'ready', reason, target, candidates: [target] };
  }
  /** The applications that bear the name of the software, or of what it would become. */
  function sameNamed(target?: SoftwareTarget): SoftwareTarget[] {
    const named = target && 'name' in target ? [readProductName({ vendor: target.kind === 'cve_name' ? target.vendor : target.editor, product: target.name })] : [];
    return targetsOf([read, ...named].flatMap((name) => names.applications.sharing(name)));
  }
}
