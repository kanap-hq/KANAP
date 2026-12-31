import type { EntityManager } from 'typeorm';
import type { SourceReading } from './vulnerability-arbitration';
import { compareSegments, versionSegments, type MatchCriterion, type MatchVersion } from './vulnerability-rules';

/**
 * A vulnerability of the packaging of a Linux distribution, told of the software itself: CVE-2022-0543
 * is in the Redis of Debian and Ubuntu, and the NVD writes "Redis, any version, running on Debian 9".
 * The cache keeps the platforms (criteria that are not `vulnerable`) without the "running on" that ties
 * them to a product, so they are read only where they can be of nothing else: the CVE names this
 * product alone, and every system beside it is a distribution somebody else publishes. The row is to
 * confirm, with the distributions the NVD names. When its description names one too, the fault is in their
 * packages (`packaging`), and servers known to run another one (`runsOn`) are not concerned. When it names none,
 * the flaw is the software's, told by the publisher of a distribution (CVE-2023-6228: Red Hat, of libtiff).
 */
export type Distributions = { names: string[]; packaging: boolean; /** The flaw is of the software on Windows alone, whatever its bounds. */ windows?: true };

/**
 * A flaw a software has on Windows alone: the NVD names no other system beside the product, and the description
 * says so (CVE-2022-3734: Redis, `C:/Program Files/Redis/dbghelp.dll`). One that names another system too is left out,
 * and one of the Windows machines a server of any system works with (CVE-2021-21683: a Jenkins controller, `Windows agents`).
 */
const ON_WINDOWS = /\b(?:windows|win32|win64|cygwin)\b|\w\.(?:dll|exe)\b/i;
const ON_ANOTHER = /\b(?:linux|unix|mac ?os|os x|solaris|aix|freebsd|android|ios)\b/i;
const WINDOWS_PEERS = /\bwindows (?:\w+ )?(?:agent|client|node|runner|worker)s?\b|\b(?:agent|client|node|runner|worker)s? (?:\w+ )?on (?:microsoft )?windows\b/i;
const onWindowsAlone = (products: readonly string[], platforms: readonly Platform[], summary: string | null): boolean => !!summary
  && !products.some((product) => product.startsWith('a:microsoft:')) && platforms.every(({ product }) => /^o:microsoft:windows/.test(product))
  && ON_WINDOWS.test(summary) && !ON_ANOTHER.test(summary) && !WINDOWS_PEERS.test(summary);

const NAMED = /\b(?:debian|ubuntu|red hat enterprise linux|rhel|fedora|centos|oracle linux|rocky linux|almalinux|amazon linux|suse|opensuse|gentoo|alpine linux)\b/i;
/** Whether a description says that the fault is in the packages of a distribution, and not maybe in those of others (CVE-2016-5425). */
export const inPackages = (summary: string | null): boolean => !!summary && NAMED.test(summary) && !/\bother (?:\w+ )?distributions\b/i.test(summary);

const DISTRIBUTIONS: ReadonlyArray<[RegExp, string]> = [
  [/^o:debian:debian_linux$/, 'Debian'],
  [/^o:canonical:ubuntu_linux$/, 'Ubuntu'],
  [/^o:redhat:(?:enterprise_linux(?:_.+)?|linux)$/, 'Red Hat Enterprise Linux'],
  [/^o:fedoraproject:fedora$/, 'Fedora'],
  [/^o:centos:centos$/, 'CentOS'],
  [/^o:centos:(?:centos_)?stream$/, 'CentOS Stream'],
  [/^o:oracle:linux$/, 'Oracle Linux'],
  [/^o:(?:resf|rockylinux|rocky):(?:rocky_linux|rocky)$/, 'Rocky Linux'],
  [/^o:almalinux:almalinux$/, 'AlmaLinux'],
  [/^o:amazon:(?:amazon_)?linux(?:_.+)?$/, 'Amazon Linux'],
  [/^o:opensuse:leap$/, 'openSUSE Leap'],
  [/^o:opensuse:.+$/, 'openSUSE'],
  [/^o:(?:suse|novell):(?:suse_)?linux_enterprise(?:_.+)?$/, 'SUSE Linux Enterprise'],
  [/^o:gentoo:linux$/, 'Gentoo'],
  [/^o:alpinelinux:alpine_linux$/, 'Alpine Linux'],
  [/^o:vmware:photon_os$/, 'Photon OS'],
];

/** The distribution a server runs, as its operating system names it. */
export type ServerSystem = { distribution: string; version: string | null };

/** The distribution of a system by its CPE products, `Windows` for a server that runs none; null for a system that is not known. */
export function serverSystem(products: readonly string[], version: string | null): ServerSystem | null {
  if (products.some((product) => product.startsWith('o:microsoft:'))) return { distribution: 'Windows', version };
  const distribution = products.map((product) => DISTRIBUTIONS.find(([pattern]) => pattern.test(product))?.[1]).find(Boolean);
  return distribution ? { distribution, version } : null;
}

/** Distributions that take the packages of one another: what is said of one may hold for the next. */
const FAMILIES = [
  ['Debian', 'Ubuntu'],
  ['Red Hat Enterprise Linux', 'Fedora', 'CentOS', 'CentOS Stream', 'Oracle Linux', 'Rocky Linux', 'AlmaLinux', 'Amazon Linux'],
  ['openSUSE Leap', 'openSUSE', 'SUSE Linux Enterprise'],
];

/**
 * Whether a system may be concerned by what is said of the distributions `named` (`Debian 9, 10, 11`). It is
 * not when none of its family is named, or when it is a later release than every one named of its own:
 * Ubuntu 22.04 beside `Ubuntu 20.04, 21.10`. An earlier one may only have been out of support.
 */
export function runsOn({ distribution, version }: ServerSystem, named: readonly string[]): boolean {
  const names = (of: string) => named.find((text) => text === of || (text.startsWith(`${of} `) && /^\d/.test(text.slice(of.length + 1))));
  const own = names(distribution);
  if (!own) return !!FAMILIES.find((family) => family.includes(distribution))?.some(names);
  const segments = versionSegments(version);
  return !segments || own.slice(distribution.length + 1).split(', ').some((text) => {
    const said = versionSegments(text);
    return !said || compareSegments(segments.slice(0, said.length), said) <= 0;
  });
}

/** Whether a CPE product is a Linux distribution. */
export const isLinuxDistribution = (product: string): boolean => DISTRIBUTIONS.some(([pattern]) => pattern.test(product));

type Platform = { product: string; version_exact: string | null };

/** `Debian 9, 10, 11`, `Ubuntu 20.04, 21.10`; null when one of the systems is no distribution, or is the product's own publisher's. */
export function distributionsOf(products: readonly string[], platforms: readonly Platform[]): string[] | null {
  const own = new Set(products.map((product) => product.split(':')[1]));
  const versions = new Map<string, Set<string>>();
  for (const { product, version_exact } of platforms) {
    const name = DISTRIBUTIONS.find(([pattern]) => pattern.test(product))?.[1];
    if (!name || own.has(product.split(':')[1])) return null;
    const said = versions.get(name) ?? new Set<string>();
    const version = version_exact?.trim().replace(/\.0$/, '');
    if (version && /\d/.test(version)) said.add(version);
    versions.set(name, said);
  }
  if (versions.size === 0) return null;
  const inOrder = new Intl.Collator('en', { numeric: true }).compare;
  return Array.from(versions, ([name, said]) => [name, Array.from(said).sort(inOrder).join(', ')].filter(Boolean).join(' ')).sort(inOrder);
}

const isUnbounded = (criterion: MatchCriterion): boolean => [criterion.version_exact, criterion.version_start, criterion.version_end].every((bound) => !bound || /^[*-]$/.test(bound.trim()));

/** The distributions the NVD ties each of these CVE to, for a software of these products. `criteria`: its vulnerable criteria. */
export async function readDistributions(
  mg: Pick<EntityManager, 'query'>, products: readonly string[], criteria: ReadonlyArray<MatchCriterion & { cve_id: string }>,
): Promise<Map<string, Distributions>> {
  const found = new Map<string, Distributions>();
  if (products.length === 0 || !products.every((product) => product.startsWith('a:'))) return found;
  const bounded = new Set(criteria.filter((criterion) => !isUnbounded(criterion)).map(({ cve_id }) => cve_id));
  const asked = Array.from(new Set(criteria.map(({ cve_id }) => cve_id)));
  if (asked.length === 0) return found;
  const rows: Array<{ cve_id: string; platforms: Platform[]; summary: string | null }> = await mg.query(
    `SELECT cve_id, (SELECT v.summary FROM vulnerability_cves v WHERE v.cve_id = vulnerability_cve_matches.cve_id) AS summary, jsonb_agg(jsonb_build_object('product', product, 'version_exact', version_exact)) FILTER (WHERE NOT vulnerable AND product LIKE 'o:%') AS platforms
       FROM vulnerability_cve_matches
      WHERE cve_id = ANY($1::text[])
      GROUP BY cve_id
     HAVING bool_and(NOT vulnerable OR product = ANY($2::text[])) AND bool_or(NOT vulnerable AND product LIKE 'o:%')`,
    [asked, products],
  );
  for (const { cve_id, platforms, summary } of rows) {
    if (onWindowsAlone(products, platforms, summary)) found.set(cve_id, { names: ['Windows'], packaging: false, windows: true });
    const names = bounded.has(cve_id) ? null : distributionsOf(products, platforms);
    if (names) found.set(cve_id, { names, packaging: inPackages(summary) });
  }
  return found;
}

/** Whether a flaw of Windows alone meets no server that may run it: each one is known to run another system. */
export const notOnWindows = (distributions: Distributions | undefined, systems?: MatchVersion['systems']): boolean =>
  !!distributions?.windows && !!systems?.length && systems.every((system) => !!system && system.distribution !== 'Windows');

/** The reading of the NVD when it holds on distributions alone: to confirm, or not concerned when the fault is in their packages and every server of the version runs another one. */
export function onDistributions(reading: SourceReading | null, distributions: Distributions | undefined, systems?: MatchVersion['systems']): SourceReading | null {
  if (!distributions || distributions.windows || reading?.verdict !== 'affected' || reading.bounded) return reading;
  const elsewhere = distributions.packaging && !!systems?.length && systems.every((system) => !!system && !runsOn(system, distributions.names));
  return { ...reading, verdict: elsewhere ? 'not_affected' : 'unknown' };
}
