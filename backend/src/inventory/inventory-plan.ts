import { installedVersionFollows, javaReleaseFirst, type VersionPrefixes } from '../technologies/installed-version';
import { packagedNumber, packageVersion } from '../technologies/package-version';
import { numberFromInventory } from '../common/link-provenance';
import { matchVersionLabel } from '../technologies/version-label-match';
import { publishedNumber } from '../vulnerabilities/installer-number';
import { withEsxiBuild } from '../vulnerabilities/vmware-versions';
import { compareVersions, versionOrder, versionSegments } from '../vulnerabilities/vulnerability-rules';
import { kindAnd, RECORD_KINDS } from '../technologies/software-kind';
import { boundedText, INVENTORY_LIMITS, INVENTORY_LINK_SOURCE, NEW_UTILITY, type InventorySource } from './inventory.types';
import type { ObservedHost } from './server-recognition';
import { softwareVersion } from './software-name';

/**
 * What an application writes, worked out before anything is written: the preview shows it, Apply does
 * it, and the differences are what it leaves alone. Pure: the services bring the rows.
 */

/** A version of the technology a link would name; `id` null: of a catalog entry not adopted yet. */
export type PlanVersion = VersionPrefixes & { id: string | null; /** What an inventory called it before a person renamed it (`renamedVersions`). */ called?: string[] };
export type PlanInstallation = {
  id: string;
  host_id: string;
  software_name: string;
  package_format: string | null;
  version: string;
  link_id: string | null;
  applied_version: string | null;
  /** The link a decision let go of, which the next one of the same technology takes up again (`LET_GO`). */
  left_link?: string | null;
};
export type PlanLink = {
  id: string;
  technology_version_id: string | null;
  label: string | null;
  cpe_version: string | null;
  build_prefixes: string[] | null;
  installed_version: string | null;
  source: string;
  source_ref: string | null;
  /** The last number an inventory filled on this link, whatever became of it (`filledNumbers`). */
  filled?: string | null;
};
/** One technology on one server, with everything the inventory reads of it there. `removed`: a person deleted a link of this technology on this server. */
export type PlanGroup = {
  source: string; versions: readonly PlanVersion[]; installations: readonly PlanInstallation[]; links: readonly PlanLink[]; removed?: boolean;
  /** What the other inventories read of it on the same record. */
  beside?: readonly PlanInstallation[];
  /** Nobody is there to say yes: a number a person has not applied once waits. */
  decided?: boolean;
};

/**
 * Whether a source may change what is written: its own links, and those a file wrote when it is a
 * connection, which knows the server better. A file never changes the link of a connection.
 */
export const speaksFor = (source: string, link: Pick<PlanLink, 'source' | 'source_ref'>): boolean =>
  link.source === INVENTORY_LINK_SOURCE && (link.source_ref === source || (link.source_ref === FILE && source !== FILE));
/** The connections first: what they say is there when a file is read. */
export const connectionsFirst = <T extends { source: string }>(a: T, b: T): number => Number(a.source === FILE) - Number(b.source === FILE);
const FILE: InventorySource = 'file';

export type LinkWrite = {
  /** The link to change; null: a new one. */
  link_id: string | null;
  /** The version by its label, null without one; `version_id` when the technology has it already. */
  label: string | null;
  version_id: string | null;
  installed_version: string | null;
  installations: string[];
  /** How the rest of the plan names a link that does not exist yet. */
  planned_id?: string;
};
export type GroupPlan = {
  writes: LinkWrite[];
  /** Installations a link of another source, or of a person, speaks for: nothing is written for them. */
  held: Array<{ installation_id: string; link_id: string; differs: boolean; /** The several numbers read for a link of the same version: none is written. */ numbers?: string[] }>;
  /** The exact numbers to write on links somebody else wrote, and nothing else of them. */
  fills: NumberFill[];
  /** Installations of a product a person took off the server: not written again. */
  removed: string[];
  unchanged: number;
};

export type NumberFill = { link_id: string; /** The version the number is of. */ version_id: string | null; from: string | null; number: string; installations: string[] };

/** Nothing written yet for this version, or another version since. */
export function isPending(row: Pick<PlanInstallation, 'version' | 'link_id' | 'applied_version'>): boolean {
  return row.applied_version == null ? row.link_id == null : row.link_id != null && row.applied_version !== row.version;
}

/**
 * Lets go of what was written for a row `i` of `inventory_installations`, in SQL. `applied_to` keeps what a person
 * deleted, or the link let go of (`link:<id>`): decided the same again, the installation finds its own link.
 */
export const LET_GO = `link_id = NULL, assignment_id = NULL, applied_version = NULL,
  applied_to = CASE WHEN i.link_id IS NOT NULL THEN 'link:' || i.link_id WHEN i.assignment_id IS NULL THEN i.applied_to END`;
/** The link let go of, in SQL (`LET_GO`). */
export const leftLinkSql = (i: string): string => `CASE WHEN ${i}.applied_to LIKE 'link:%' THEN substr(${i}.applied_to, 6)::uuid END`;
/** Whether something is written for a row, or a person deleted what was, in SQL: a link let go of is neither. */
export const writtenOnceSql = (i: string): string => `(${i}.link_id IS NOT NULL OR ${i}.assignment_id IS NOT NULL OR ${i}.applied_to NOT LIKE 'link:%')`;

/**
 * What `applied_to` ends with once the version of an application was written, or found, on the server. Without
 * a link, a person deleted that version: it is not written there again. An application developed in house has none.
 */
export const VERSION_WRITTEN = '|version';
/**
 * What it ends with on the servers of an application a person chose to follow no software for: the import goes on with
 * its deployments, and gives it a software again only once a person chooses one.
 */
export const FOLLOWS_NOTHING = '|unfollowed';
/** What `applied_to` names, without what it ends with. */
export const appliedTo = (text: string): string => text.replace(/\|(?:version|unfollowed)$/, '');
/**
 * Forgets the version written for a row of `inventory_installations`, in SQL: whoever removed it, it was no answer to
 * what the import reads, which writes it again. The deployment of an application, and its removal, stay as they are.
 */
export const forgetVersionSql = (ending: '' | typeof FOLLOWS_NOTHING = ''): string => `link_id = NULL,
  applied_version = CASE WHEN applied_to LIKE '%|application:%' THEN applied_version END,
  applied_to = CASE WHEN applied_to LIKE '%|application:%' THEN regexp_replace(applied_to, '\\|(version|unfollowed)$', '') || '${ending}' END`;
/** `isPending`, in SQL, for a row of `inventory_installations` not missing. An application on its server still waits for its version. */
export const pendingSql = (i: string): string => `(${i}.missing_since IS NULL AND CASE WHEN ${i}.applied_version IS NULL THEN ${i}.link_id IS NULL AND ${i}.assignment_id IS NULL
  WHEN ${i}.link_id IS NOT NULL THEN ${i}.applied_version <> ${i}.version
  ELSE ${i}.assignment_id IS NOT NULL AND ${i}.applied_to NOT LIKE '%${VERSION_WRITTEN}' AND ${i}.applied_to NOT LIKE '%${FOLLOWS_NOTHING}' AND NOT EXISTS (
    SELECT 1 FROM inventory_software house JOIN applications owned ON owned.tenant_id = house.tenant_id AND owned.id = house.application_id AND owned.in_house
     WHERE house.tenant_id = ${i}.tenant_id AND house.id = ${i}.software_id) END)`;

/** The software each application follows, in SQL: one at most, the first if two were ever written. */
export const TRACKED = (tenant: string): string => `(SELECT DISTINCT ON (l.application_id) l.application_id, l.technology_id FROM application_technologies l
    JOIN technologies t ON t.tenant_id = l.tenant_id AND t.id = l.technology_id${kindAnd('t', ['application'])}
   WHERE l.tenant_id = ${tenant} ORDER BY l.application_id, t.item_number)`;
/** The rows of `inventory_software` that are ready, `technology_id` being also the software the application of the row follows. */
export const FOLLOWED = (tenant: string): string => `(SELECT s.id, s.tenant_id, s.software_key, s.name, s.package_format, s.target, COALESCE(s.technology_id, followed.technology_id) AS technology_id
    FROM inventory_software s LEFT JOIN ${TRACKED(tenant)} followed ON followed.application_id = s.application_id WHERE s.tenant_id = ${tenant} AND s.state = 'ready')`;

/**
 * Whether a row `s` of `inventory_software` would only make a new utility while the workspace does not list
 * them: left aside as long as the setting says so, whatever the last reading stored. What a person decided
 * stands, and a utility already recorded stays up to date. `$1`: the workspace. Never NULL: it is negated.
 */
export const LEFT_UTILITY = `COALESCE(s.decided_as IS DISTINCT FROM 'person' AND (SELECT w.metadata #>> '{it_ops,vulnerabilities,utilities_inventoried}' FROM tenants w WHERE w.id = $1) = 'false'
    AND (s.state = 'to_decide' AND s.target_kind IS NULL AND s.target->>'choice' = '${NEW_UTILITY}'
      OR s.state = 'ready' AND s.target_kind IN ('catalog', 'cve_name', 'new') AND s.target->>'as' = 'utility'
         AND NOT EXISTS (SELECT 1 FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', RECORD_KINDS)} AND t.catalog_key = s.target->>'key')
         AND NOT EXISTS (SELECT 1 FROM technologies t WHERE t.tenant_id = $1${kindAnd('t', RECORD_KINDS)} AND lower(btrim(t.name)) = lower(btrim(s.target->>'name')))), false)`;

export function planGroup(group: PlanGroup): GroupPlan {
  const plan: GroupPlan = { writes: [], held: [], fills: [], removed: [], unchanged: 0 };
  const ours = group.links.filter((link) => speaksFor(group.source, link));
  const others = group.links.filter((link) => !ours.includes(link));
  const linkOf = (item: PlanInstallation) => ours.find(({ id }) => id === (item.link_id ?? item.left_link));
  if (others.length > 0) {
    const read = new Map<string, Array<{ id: string; number: string; own: boolean }>>();
    const speakerOf = (item: PlanInstallation) => {
      const agreeing = others.filter((link) => agrees(group, item, link));
      return { link: agreeing.find(({ installed_version }) => installed_version) ?? agreeing[0] ?? null, number: versionRead(group.versions, item).number };
    };
    for (const [items, own] of [[group.installations, true], [group.beside ?? [], false]] as const) {
      for (const item of items) {
        const { link, number } = speakerOf(item);
        if (own) plan.held.push({ installation_id: item.id, link_id: (link ?? others.find(({ id }) => id === item.link_id) ?? others[0]).id, differs: !link });
        if (link?.label && number && saysMore(number, link.label)) read.set(link.id, [...(read.get(link.id) ?? []), { id: item.id, number, own }]);
      }
    }
    for (const link of others) {
      const said = read.get(link.id) ?? [];
      const answer = numberFor(group, link, said);
      const own = new Set(said.filter((item) => item.own).map(({ id }) => id));
      if (own.size === 0 || !answer) continue;
      if ('number' in answer) plan.fills.push({ link_id: link.id, version_id: link.technology_version_id, from: link.installed_version, number: answer.number, installations: Array.from(own) });
      else for (const item of plan.held) if (own.has(item.installation_id)) Object.assign(item, 'numbers' in answer ? answer : { differs: true });
    }
    return plan;
  }

  // Two numbers of one branch are one link, which keeps the older: the flaws of the server are its.
  type Branch = { label: string | null; id: string | null; number: string | null; items: PlanInstallation[] };
  const branches = new Map<string, Branch>();
  const branchNamed = (label: string | null, id: string | null): Branch => {
    const key = label?.toLowerCase() ?? '';
    const branch = branches.get(key) ?? { label, id, number: null, items: [] };
    branches.set(key, branch);
    return branch;
  };
  const silent: PlanInstallation[] = [];
  const followed = new Map<string, Branch>();
  for (const item of group.installations) {
    const { number, word } = versionRead(group.versions, item);
    const own = linkOf(item);
    // A word says nothing beside a number.
    const heard = own ? !isNumbered(own) : !ours.some(isNumbered);
    const found = branchOf(group.versions, number ?? (heard ? word : null), item.software_name);
    // Nor does the release of a name in the place of the number its link has.
    if (!found || (!number && own?.installed_version && !sameLabel(own.label, found.label))) { silent.push(item); continue; }
    const branch = branchNamed(found.label, found.id);
    branch.items.push(item);
    if (number && (!branch.number || older(number, branch.number))) branch.number = number;
    if (own) followed.set(own.id, branch);
  }
  // Without a version, a software follows the others of its product on the server, and changes nothing of a link it already has.
  const [first] = Array.from(branches.values());
  for (const item of silent) {
    const link = linkOf(item);
    const branch = (link && followed.get(link.id)) ?? (link || !first ? branchNamed(link?.label ?? null, link?.technology_version_id ?? null) : first);
    branch.items.push(item);
  }
  const free = new Set(ours);
  const wanted = Array.from(branches.values()).map((branch) => {
    const link = ours.find((item) => sameLabel(item.label, branch.label)) ?? null;
    if (link) free.delete(link);
    return { branch, link };
  });
  for (const { branch, link: same } of wanted) {
    // The link of an installation that changed branch follows it, and so does the one a file wrote for another version; a link nothing explains is left, and signalled.
    const link = same ?? branch.items.map(linkOf).find((item) => item && free.has(item))
      ?? (group.removed ? null : ours.find((item) => free.has(item) && (branch.label === null || (item.source_ref !== group.source && (branch.number || !item.installed_version))))) ?? null;
    if (link) free.delete(link);
    // What the source does not say never erases what the record has: its version, nor its number while the version stays.
    const { label, id, number } = branch.label === null && link
      ? { label: link.label, id: link.technology_version_id, number: link.installed_version }
      : { ...branch, number: branch.number ?? same?.installed_version ?? null };
    if (!link && group.removed) plan.removed.push(...branch.items.map((item) => item.id));
    else if (link && (link === same || branch.label === null) && !rewrites(group.source, id, number, link) && branch.items.every((item) => item.link_id === link.id && !isPending(item))) plan.unchanged += 1;
    else plan.writes.push({ link_id: link?.id ?? null, label, version_id: id, installed_version: number, installations: branch.items.map((item) => item.id) });
  }
  return plan;
}

/**
 * What Apply writes when a person takes the inventory's word for a technology on a server: the links somebody
 * else wrote become the inventory's, which then keeps them, and one a person deleted comes back. Null when that
 * does not settle it, and the record does: another inventory wrote one of them, or no installation answers for it.
 */
export function takeOver(group: PlanGroup): GroupPlan | null {
  const others = group.links.filter((link) => !speaksFor(group.source, link));
  if (others.some(({ source }) => source === INVENTORY_LINK_SOURCE)) return null;
  const labelOf = (item: PlanInstallation) => branchOf(group.versions, versionRead(group.versions, item).number, item.software_name)?.label ?? null;
  const labels = new Map(group.installations.map((item) => [item.id, labelOf(item)]));
  const read = new Set(Array.from(labels.values(), (label) => label?.toLowerCase() ?? ''));
  // A link of a version nothing reads any more goes to a version it does not have yet.
  const free = others.filter(({ label }) => !read.has(label?.toLowerCase() ?? ''));
  const given = new Map(others.map((link) => [link.label?.toLowerCase() ?? '', link]));
  for (const key of read) if (!given.has(key) && !group.links.some(({ label }) => (label?.toLowerCase() ?? '') === key) && free.length > 0) given.set(key, free.shift()!);
  const plan = planGroup({
    ...group, removed: false, beside: [],
    links: group.links.map((link) => (others.includes(link) ? { ...link, source: INVENTORY_LINK_SOURCE, source_ref: group.source } : link)),
    installations: group.installations.map((item) => {
      const link = given.get(labels.get(item.id)?.toLowerCase() ?? '');
      return link ? { ...item, link_id: link.id, left_link: null, applied_version: null } : item;
    }),
  });
  return others.every((link) => plan.writes.some(({ link_id }) => link_id === link.id)) ? plan : null;
}

/** Whether an inventory follows the number of a link somebody else wrote: one filled it, a person applied it, and nobody wrote on the link since. */
const followsNumber = (source: string, link: Pick<PlanLink, 'source' | 'source_ref' | 'filled'>): boolean =>
  !!link.filled && numberFromInventory(link) && (link.source_ref === source || (link.source_ref === FILE && source !== FILE));

/**
 * What becomes of the exact number of a link somebody else wrote, whose version is the one read. Empty, it is
 * filled once a person applies it; filled, it follows what the inventory that filled it reads. Typed, changed or
 * emptied by a person, it is theirs: another number is a difference. Several numbers for one link are
 * never written. Null: there is nothing to say.
 */
export function numberFor({ source, decided }: Pick<PlanGroup, 'source' | 'decided'>, link: Pick<PlanLink, 'installed_version' | 'source' | 'source_ref' | 'filled'>, read: ReadonlyArray<{ number: string; own: boolean }>): { number: string } | { numbers: string[] } | { differs: true } | null {
  if (link.source === INVENTORY_LINK_SOURCE) return null;
  const follows = followsNumber(source, link);
  if (!follows && link.installed_version) return null;
  const said = Array.from(new Set(read.filter(({ own }) => own || !follows).map(({ number }) => number)));
  const numbers = mostPrecise(said);
  if (!follows && link.filled) return read.some(({ number, own }) => own && number !== link.filled) ? { differs: true } : null;
  // Another inventory says the same with a part more: the number is its to fill.
  if (numbers.length === 1 && said.length > 1 && !read.some(({ number, own }) => own && number === numbers[0])) return null;
  if (numbers.length > 1) return { numbers: numbers.sort((a, b) => compareVersions(packagedNumber(a) ?? a, packagedNumber(b) ?? b) ?? 0) };
  if (numbers.length === 0 || numbers[0] === link.installed_version || lessPrecise(numbers[0], link.installed_version ?? '') || (decided && (!follows || link.source_ref !== source))) return null;
  return { number: numbers[0] };
}

/** How a machine keeps the numbers filled from it (`Proposal.filled`), and what they were, by link. */
export const filledNumber = (linkId: string, number: string): string => `${NUMBER}${linkId}:${number}`;
export const filledNumbers = (filled: readonly string[]): Map<string, string> =>
  new Map(filled.filter((item) => item.startsWith(NUMBER)).map((item) => { const [, link, ...number] = item.split(':'); return [link, number.join(':')]; }));
export const withoutNumber = (filled: readonly string[], linkId: string): string[] => filled.filter((item) => !item.startsWith(filledNumber(linkId, '')));
const NUMBER = 'number:';

/** Whether a number says more than the version of its link: `22.04.5` on `22.04 LTS`, `13.2.0` on `13.2`, and not `22.04`. */
export function saysMore(number: string, label: string): boolean {
  const [plain, named] = [packagedNumber(number) ?? number, label.trim().split(/\s+/)[0]];
  if (plain.toLowerCase() === named.toLowerCase() || plain.toLowerCase() === label.trim().toLowerCase()) return false;
  // Equal in order, a part more still says which patch is installed, at zero too.
  return compareVersions(plain, named) !== 0 || versionSegments(plain)!.length > versionSegments(named)!.length;
}

/**
 * What a source says of a version: its number, or the word a version of the technology is named by (`XP`).
 * A text without a digit that names none of them (`latest`, `installed`) says nothing.
 */
export function versionRead(versions: readonly PlanVersion[], { version, package_format }: Pick<PlanInstallation, 'version' | 'package_format'>): { number: string | null; word: string | null } {
  const text = version.trim();
  if (/\d/.test(text)) return { number: packageVersion(version, package_format), word: null };
  return { number: null, word: text && isVersionName(versions, text) ? text : null };
}
export const isVersionName = (versions: ReadonlyArray<{ label: string }>, text: string): boolean => versions.some(({ label }) => label.trim().toLowerCase() === text.trim().toLowerCase());

/** Whether a link has a number, in its version or beside it: a text without a digit never takes its place. */
const isNumbered = (link: Pick<PlanLink, 'label' | 'installed_version'>): boolean => !!link.installed_version || /\d/.test(link.label ?? '');
const sameLabel = (a: string | null, b: string | null): boolean => (a?.toLowerCase() ?? '') === (b?.toLowerCase() ?? '');

/** Whether a link says something else than what the source writes. */
export const rewrites = (source: string, versionId: string | null, number: string | null, link: PlanLink): boolean =>
  link.source !== INVENTORY_LINK_SOURCE || link.technology_version_id !== versionId || link.installed_version !== number || link.source_ref !== source;

/** Whether a link somebody else wrote says what the inventory reads: the same branch, and the same number when it has one. */
function agrees({ source, versions }: Pick<PlanGroup, 'source' | 'versions'>, item: PlanInstallation, link: PlanLink): boolean {
  const { number, word } = versionRead(versions, item);
  if (!number) return !word || isNumbered(link) || isVersionName(link.label ? [{ label: link.label }] : [], word);
  if (link.installed_version && !followsNumber(source, link)) {
    const [known, read] = [link.installed_version, item.version].map((text) => packagedNumber(text) ?? text);
    // `13.2` beside `13.2.9` says the same with a part less: there is nothing to ask.
    return known === read || lessPrecise(read, known);
  }
  // A link without a number, or whose number follows: a difference is said when the number is one of another version.
  return !!link.label && installedVersionFollows(number, true, { label: link.label, cpe_version: link.cpe_version, build_prefixes: link.build_prefixes });
}

/** The older of two numbers, and of `8.3` and `8.3.6` the one that says more. */
function older(a: string, b: string): boolean {
  const [one, other] = [packagedNumber(a) ?? a, packagedNumber(b) ?? b];
  if (lessPrecise(other, one) || lessPrecise(one, other)) return one.length > other.length;
  return (versionOrder(one, other) ?? 0) < 0;
}

const prefixesOf = (version: PlanVersion): string[] =>
  (version.build_prefixes?.length ? version.build_prefixes : [version.cpe_version ?? '', version.label.trim().split(/\s+/)[0]]);

/**
 * The branch of a number among the versions of its technology: the most precise that begins it, else the
 * release the software's name says (`SQL Server 2019`). A branch nobody has yet takes the shape of the
 * others (`11.0` beside `10.0`), two parts when there is none. Null without a number nor a release: a text without a digit is only ever the name of a version that exists.
 */
export function branchOf(versions: readonly PlanVersion[], number: string | null, softwareName: string): { label: string; id: string | null } | null {
  const plain = number ? packagedNumber(number) ?? number : null;
  if (plain) {
    const fitting = versions.filter((version) => installedVersionFollows(plain, false, version))
      .map((version) => ({ version, length: Math.max(...prefixesOf(version).filter((prefix) => plain.toLowerCase().startsWith(prefix.trim().toLowerCase())).map((prefix) => prefix.trim().length)) }))
      .sort((a, b) => b.length - a.length);
    if (fitting.length === 1 || (fitting.length > 1 && fitting[0].length > fitting[1].length)) return { label: fitting[0].version.label, id: fitting[0].version.id };
  }
  const release = /\s(\d[\w.]*(?: (?:R\d|SP\d))?)$/i.exec(softwareName)?.[1];
  if (release) {
    const named = matchVersionLabel(versions, release);
    // A number that says another version than the name counts more than the name.
    if (named.kind !== 'none' && (!plain || installedVersionFollows(plain, true, named.row))) return { label: named.row.label, id: named.row.id };
  }
  if (!plain) return null;
  // `23.01` is written as it is read, and is the `23.1` a technology already has.
  const named = (label: string) => {
    const own = versions.find((version) => version.label.trim().toLowerCase() === label.toLowerCase())
      ?? versions.find((version) => /^\d+(?:\.\d+)*$/.test(version.label.trim()) && compareVersions(version.label, label) === 0)
      ?? versions.find((version) => version.called?.includes(label.toLowerCase()));
    return own ? { label: own.label, id: own.id } : { label, id: null };
  };
  if (!versionSegments(plain)) {
    const found = named(plain);
    return found.id || /\d/.test(plain) || isVersionName(versions, found.label) ? found : null;
  }
  const shapes = versions.filter((version) => !version.build_prefixes?.length).map((version) => /^\d+(?:\.\d+)*$/.exec(version.label.trim())?.[0].split('.').length).filter((length): length is number => !!length);
  const depth = shapes.length > 0 ? mostFrequent(shapes) : 2;
  // Beside `21` and `17`, the number `1.8.0_402` of Java is one of `8`.
  const read = depth === 1 ? javaReleaseFirst(plain) : plain;
  return named((/^\d+(?:\.\d+)*/.exec(read)?.[0] ?? versionSegments(read)!.join('.')).split('.').slice(0, depth).join('.'));
}

function mostFrequent(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

/** Marks the versions a person renamed with the name their numbers would give them: they are not created again. */
export function renamedVersions({ versions, installations, links }: Pick<PlanGroup, 'versions' | 'installations' | 'links'>): void {
  for (const item of installations) {
    const link = links.find(({ id, source }) => id === (item.link_id ?? item.left_link) && source === INVENTORY_LINK_SOURCE);
    const written = item.link_id ? item.applied_version : link?.installed_version;
    const version = link?.technology_version_id ? versions.find(({ id }) => id === link.technology_version_id) : null;
    if (!version || !written) continue;
    const { number } = versionRead(versions, { ...item, version: written });
    const branch = number && branchOf(versions, number, item.software_name);
    if (branch && !branch.id) version.called = [...(version.called ?? []), branch.label.toLowerCase()];
  }
}

/** Distributions whose version is their first number, or their first two. */
const LINUX: ReadonlyArray<readonly [RegExp, string, number]> = [
  [/^ubuntu\b/i, 'Ubuntu', 2], [/^debian\b/i, 'Debian', 1], [/^red hat enterprise linux\b/i, 'Red Hat Enterprise Linux', 1], [/^rocky linux\b/i, 'Rocky Linux', 1],
  [/^almalinux\b/i, 'AlmaLinux', 1], [/^centos stream\b/i, 'CentOS Stream', 1], [/^centos\b/i, 'CentOS', 1], [/^oracle linux\b/i, 'Oracle Linux', 1],
  [/^amazon linux\b/i, 'Amazon Linux', 1], [/^alpine linux\b/i, 'Alpine Linux', 2],
];

/** The development branch of Alpine, named after a release to come (`3.20.0_alpha20240329`): it is none. */
export const ALPINE_EDGE = /_alpha|\bedge\b/i;

/** The build of an ESXi, in its build, its version or its name: seven to nine digits, alone or after a word. */
const esxiBuild = (os: ObservedHost['os']): string | null => (
  [os.build, os.version, os.name].flatMap((text) => /(?<![\d.])\d{7,9}(?![\d.])/.exec(text ?? '')?.[0] ?? [])[0] ?? null);

/** Whether a number is the other with fewer parts: `10.0.20348`, the branch, beside `10.0.20348.2402`; 8.0.3 beside `8.0.3-24022510`, an ESXi with its build. */
export const lessPrecise = (number: string, than: string): boolean => than.startsWith(`${number}.`) || (than.startsWith(`${number}-`) && /^\d+(?:\.\d+)+-\d{7,9}$/.test(than));
const mostPrecise = (numbers: string[]): string[] => numbers.filter((number) => !numbers.some((other) => lessPrecise(number, other)));

/**
 * The exact number of a Windows, in its build or in its version: an inventory fills one or the other, and often
 * one of them with the branch alone (or a level of zero, as .NET writes it). The most precise is kept, as the last
 * part alone tells which fixes are installed.
 */
function windowsNumber(os: ObservedHost['os']): { installed_version: string | null; numbers?: string[] } {
  const read = [os.build, os.version].flatMap((value) => {
    const number = publishedNumber(String(value ?? '').trim(), ['o:microsoft:windows']);
    const [, build] = /^(?:10\.0\.)?(\d{5}(?:\.\d+)*)$/.exec(number) ?? [];
    return build ? [`10.0.${build.replace(/\.0$/, '')}`] : /^6\.[0-3]\.\d{4}\.\d+$/.test(number) ? [number] : [];
  });
  const numbers = mostPrecise(Array.from(new Set(read)));
  return numbers.length > 1 ? { installed_version: null, numbers } : { installed_version: numbers[0] ?? null };
}

/**
 * The operating system of a machine as Kadratis names it, and its exact number: `Ubuntu 24.04.4 LTS`
 * is `Ubuntu 24.04`, 24.04.4; a Windows build (`26200.9711`) is written whole (`10.0.26200.9711`).
 * `worded`: with the version the source gives without a digit, which counts when a version has that name.
 */
export function operatingSystemOf(os: ObservedHost['os']): { label: string; installed_version: string | null; /** Two exact numbers that contradict each other: none is taken. */ numbers?: string[]; worded?: string } | null {
  const name = String(os.name ?? '').slice(0, INVENTORY_LIMITS.name).replace(/[®™]|\((?:r|tm)\)/gi, '').replace(/^microsoft\s+/i, '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const given = softwareVersion({ name, version: String(os.version ?? '').slice(0, INVENTORY_LIMITS.name).replace(/\s*\([^)]*\)/g, '') }) ?? '';
  const version = /\d/.test(given) ? given : '';
  const windows = /^windows (server )?(\d{4}|\d+(?:\.\d+)?|vista|xp)( r2)?/i.exec(name);
  if (windows) {
    const label = `Windows ${windows[1] ? 'Server ' : ''}${windows[2]}${windows[3] ? ' R2' : ''}`;
    return { label, ...windowsNumber(os) };
  }
  // The releases of Windows Server between two years have the name of their half year, in the version alone.
  if (/^windows server\b/i.test(name)) {
    const release = /\b(\d\dH\d|1709|180[39]|190[39]|2004)\b/i.exec(`${name} ${version}`)?.[1];
    return { label: `Windows Server${release ? ` ${release.toUpperCase()}` : ''}`, ...windowsNumber(os) };
  }
  // The service pack is a part of the version: `15 SP5`, which its number writes `15.5`.
  if (/^(?:suse linux enterprise server|sles(?:_sap)?)\b/i.test(name)) {
    const [, named, namedPack] = /\b(1\d)(?:[\s.-]*(?:sp)?\s*(\d))?\b/i.exec(name) ?? [];
    const [, major = named, pack] = /^(1\d)(?:[\s.-]*(?:sp)?\s*(\d))?\b/i.exec(version) ?? [];
    const service = namedPack ?? (!named || named === major ? pack : undefined);
    const release = named ?? major;
    return { label: `SUSE Linux Enterprise Server${release ? ` ${release}${service && service !== '0' ? ` SP${service}` : ''}` : ''}`, installed_version: null };
  }
  // `VMware ESXi 8.0.3 build-24022510` is ESXi 8.0, 8.0.3-24022510: only the build tells which patch 8.0.3 has.
  if (/^(?:vmware )?esxi?\b/i.test(name)) {
    const number = /\d+(?:\.\d+)+/.exec(version)?.[0] ?? /\d+(?:\.\d+)+/.exec(name)?.[0] ?? null;
    const release = number?.split('.').slice(0, 2).join('.');
    return { label: `VMware ESXi${release ? ` ${release}` : ''}`, installed_version: number && number !== release ? withEsxiBuild(number, esxiBuild(os)) : null };
  }
  const linux = LINUX.find(([pattern]) => pattern.test(name));
  const number = /\d+(?:\.\d+)*/.exec(version)?.[0] ?? /\d+(?:\.\d+)*/.exec(name)?.[0] ?? null;
  if (linux?.[1] === 'Alpine Linux' && ALPINE_EDGE.test(`${name} ${os.version ?? ''}`)) return { label: 'Alpine Linux edge', installed_version: null };
  if (linux && number) {
    const release = number.split('.').slice(0, linux[2]).join('.');
    return { label: `${linux[1]} ${release}`, installed_version: number === release ? null : number };
  }
  // A text no record takes is cut: a name of 200 characters, a version of 90 after it.
  const said = version && !name.toLowerCase().includes(version.toLowerCase()) ? ` ${version}` : '';
  const worded = given && !version ? boundedText(`${name} ${given}`, 200) : null;
  return { label: `${boundedText(name, 200 - said.length)}${said}`, installed_version: null, ...(worded ? { worded } : {}) };
}
