import { installedVersionFollows, type VersionPrefixes } from '../technologies/installed-version';
import { packagedNumber, packageVersion } from '../technologies/package-version';
import { matchVersionLabel } from '../technologies/version-label-match';
import { compareVersions, versionSegments } from '../vulnerabilities/vulnerability-rules';
import { boundedText, INVENTORY_LINK_SOURCE, type InventorySource } from './inventory.types';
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
};
/** One technology on one server, with everything the inventory reads of it there. `removed`: a person deleted a link of this technology on this server. */
export type PlanGroup = { source: string; versions: readonly PlanVersion[]; installations: readonly PlanInstallation[]; links: readonly PlanLink[]; removed?: boolean };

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
  held: Array<{ installation_id: string; link_id: string; differs: boolean }>;
  /** Installations of a product a person took off the server: not written again. */
  removed: string[];
  unchanged: number;
};

/** Nothing written yet for this version, or another version since. */
export function isPending(row: Pick<PlanInstallation, 'version' | 'link_id' | 'applied_version'>): boolean {
  return row.applied_version == null ? row.link_id == null : row.link_id != null && row.applied_version !== row.version;
}

/** Lets go of what was written for a row `i` of `inventory_installations`, in SQL. What a person deleted stays known (`applied_to`). */
export const LET_GO = `link_id = NULL, assignment_id = NULL, applied_version = NULL,
  applied_to = CASE WHEN i.link_id IS NULL AND i.assignment_id IS NULL THEN i.applied_to END`;

/** `isPending`, in SQL, for a row of `inventory_installations` not missing. */
export const pendingSql = (i: string): string => `(${i}.missing_since IS NULL AND CASE WHEN ${i}.applied_version IS NULL
  THEN ${i}.link_id IS NULL AND ${i}.assignment_id IS NULL ELSE ${i}.link_id IS NOT NULL AND ${i}.applied_version <> ${i}.version END)`;

export function planGroup(group: PlanGroup): GroupPlan {
  const plan: GroupPlan = { writes: [], held: [], removed: [], unchanged: 0 };
  const ours = group.links.filter((link) => speaksFor(group.source, link));
  const others = group.links.filter((link) => !ours.includes(link));
  if (others.length > 0) {
    for (const item of group.installations) {
      const agreeing = others.find((link) => agrees(item, link));
      const link = agreeing ?? others.find(({ id }) => id === item.link_id) ?? others[0];
      plan.held.push({ installation_id: item.id, link_id: link.id, differs: !agreeing });
    }
    return plan;
  }

  // Two numbers of one branch are one link, which keeps the older: the flaws of the server are its.
  const branches = new Map<string, { label: string | null; id: string | null; number: string | null; items: PlanInstallation[] }>();
  for (const item of group.installations) {
    const number = item.version ? packageVersion(item.version, item.package_format) : null;
    const branch = branchOf(group.versions, number, item.software_name);
    const key = branch?.label.toLowerCase() ?? '';
    const known = branches.get(key);
    if (!known) branches.set(key, { label: branch?.label ?? null, id: branch?.id ?? null, number: branch ? number : null, items: [item] });
    else {
      known.items.push(item);
      if (number && known.number && older(number, known.number)) known.number = number;
    }
  }
  const free = new Set(ours);
  const wanted = Array.from(branches.values()).map((branch) => {
    const link = ours.find((item) => (item.label?.toLowerCase() ?? '') === (branch.label?.toLowerCase() ?? '')) ?? null;
    if (link) free.delete(link);
    return { branch, link };
  });
  for (const { branch, link: same } of wanted) {
    // The link of an installation that changed branch follows it, and so does the one a file wrote for another version; a link nothing explains is left, and signalled.
    const link = same ?? branch.items.map((item) => ours.find(({ id }) => id === item.link_id)).find((item) => item && free.has(item))
      ?? (group.removed ? null : ours.find((item) => free.has(item) && item.source_ref !== group.source)) ?? null;
    if (link) free.delete(link);
    if (!link && group.removed) plan.removed.push(...branch.items.map(({ id }) => id));
    else if (link && link === same && !rewrites(group.source, branch.id, branch.number, link) && branch.items.every((item) => item.link_id === link.id && !isPending(item))) plan.unchanged += 1;
    else plan.writes.push({ link_id: link?.id ?? null, label: branch.label, version_id: branch.id, installed_version: branch.number, installations: branch.items.map(({ id }) => id) });
  }
  return plan;
}

/** Whether a link says something else than what the source writes. */
export const rewrites = (source: string, versionId: string | null, number: string | null, link: PlanLink): boolean =>
  link.technology_version_id !== versionId || link.installed_version !== number || link.source_ref !== source;

/** Whether a link somebody else wrote says what the inventory reads: the same branch, and the same number when it has one. */
function agrees(item: PlanInstallation, link: PlanLink): boolean {
  if (!item.version) return true;
  if (link.installed_version) return (packagedNumber(link.installed_version) ?? link.installed_version) === (packagedNumber(item.version) ?? item.version);
  // A link without a number: a difference is said when the number is one of another version.
  return !!link.label && installedVersionFollows(packageVersion(item.version, item.package_format), true, { label: link.label, cpe_version: link.cpe_version, build_prefixes: link.build_prefixes });
}

/** The older of two numbers, and of `8.3` and `8.3.6` the one that says more. */
function older(a: string, b: string): boolean {
  const [one, other] = [packagedNumber(a) ?? a, packagedNumber(b) ?? b];
  if (one.startsWith(`${other}.`) || other.startsWith(`${one}.`)) return one.length > other.length;
  return (compareVersions(one, other) ?? 0) < 0;
}

const prefixesOf = (version: PlanVersion): string[] =>
  (version.build_prefixes?.length ? version.build_prefixes : [version.cpe_version ?? '', version.label.trim().split(/\s+/)[0]]);

/**
 * The branch of a number among the versions of its technology: the most precise that begins it, else the
 * release the software's name says (`SQL Server 2019`). A branch nobody has yet takes the shape of the
 * others (`11.0` beside `10.0`), two parts when there is none. Null without a number nor a release.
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
  if (!versionSegments(plain)) return named(plain);
  const shapes = versions.filter((version) => !version.build_prefixes?.length).map((version) => /^\d+(?:\.\d+)*$/.exec(version.label.trim())?.[0].split('.').length).filter((length): length is number => !!length);
  const depth = shapes.length > 0 ? mostFrequent(shapes) : 2;
  return named((/^\d+(?:\.\d+)*/.exec(plain)?.[0] ?? versionSegments(plain)!.join('.')).split('.').slice(0, depth).join('.'));
}

function mostFrequent(values: readonly number[]): number {
  const counts = new Map<number, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return Array.from(counts).sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
}

/** Marks the versions a person renamed with the name their numbers would give them: they are not created again. */
export function renamedVersions({ versions, installations, links }: Pick<PlanGroup, 'versions' | 'installations' | 'links'>): void {
  for (const item of installations) {
    const link = item.applied_version ? links.find(({ id, source }) => id === item.link_id && source === INVENTORY_LINK_SOURCE) : null;
    const version = link?.technology_version_id ? versions.find(({ id }) => id === link.technology_version_id) : null;
    if (!version) continue;
    const branch = branchOf(versions, packageVersion(item.applied_version!, item.package_format), item.software_name);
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

/**
 * The operating system of a machine as Kadratis names it, and its exact number: `Ubuntu 24.04.4 LTS`
 * is `Ubuntu 24.04`, 24.04.4; a Windows build (`26200.9711`) is written whole (`10.0.26200.9711`).
 */
export function operatingSystemOf(os: ObservedHost['os']): { label: string; installed_version: string | null } | null {
  const name = String(os.name ?? '').replace(/[®™]|\((?:r|tm)\)/gi, '').replace(/^microsoft\s+/i, '').replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (!name) return null;
  const version = softwareVersion({ name, version: String(os.version ?? '').replace(/\s*\([^)]*\)/g, '') }) ?? '';
  const windows = /^windows (server )?(\d{4}|\d+(?:\.\d+)?|vista|xp)( r2)?/i.exec(name);
  if (windows) {
    const label = `Windows ${windows[1] ? 'Server ' : ''}${windows[2]}${windows[3] ? ' R2' : ''}`;
    const build = [os.build, os.version].map((value) => /^(?:10\.0\.)?(\d{5}(?:\.\d+)*)$/.exec(String(value ?? '').trim())?.[1]).find(Boolean);
    return { label, installed_version: build ? `10.0.${build}` : null };
  }
  // The releases of Windows Server between two years have the name of their half year, in the version alone.
  if (/^windows server\b/i.test(name)) {
    const release = /\b(\d\dH\d|1709|180[39]|190[39]|2004)\b/i.exec(`${name} ${version}`)?.[1];
    const build = [os.build, os.version].map((value) => /^(?:10\.0\.)?(\d{5}(?:\.\d+)*)$/.exec(String(value ?? '').trim())?.[1]).find(Boolean);
    return { label: `Windows Server${release ? ` ${release.toUpperCase()}` : ''}`, installed_version: build ? `10.0.${build}` : null };
  }
  // The service pack is a part of the version: `15 SP5`, which its number writes `15.5`.
  if (/^(?:suse linux enterprise server|sles(?:_sap)?)\b/i.test(name)) {
    const [, named, namedPack] = /\b(1\d)(?:[\s.-]*(?:sp)?\s*(\d))?\b/i.exec(name) ?? [];
    const [, major = named, pack] = /^(1\d)(?:[\s.-]*(?:sp)?\s*(\d))?\b/i.exec(version) ?? [];
    const service = namedPack ?? (!named || named === major ? pack : undefined);
    const release = named ?? major;
    return { label: `SUSE Linux Enterprise Server${release ? ` ${release}${service && service !== '0' ? ` SP${service}` : ''}` : ''}`, installed_version: null };
  }
  // `VMware ESXi 8.0.3 build-24022510` is ESXi 8.0, 8.0.3.
  if (/^(?:vmware )?esxi?\b/i.test(name)) {
    const number = /\d+(?:\.\d+)+/.exec(version)?.[0] ?? /\d+(?:\.\d+)+/.exec(name)?.[0] ?? null;
    const release = number?.split('.').slice(0, 2).join('.');
    return { label: `VMware ESXi${release ? ` ${release}` : ''}`, installed_version: number && number !== release ? number : null };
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
  return { label: `${boundedText(name, 200 - said.length)}${said}`, installed_version: null };
}
