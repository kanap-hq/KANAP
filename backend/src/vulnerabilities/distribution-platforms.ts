import type { EntityManager } from 'typeorm';
import type { SourceReading } from './vulnerability-arbitration';
import type { MatchCriterion } from './vulnerability-rules';

/**
 * A vulnerability of the packaging of a Linux distribution, told of the software itself: CVE-2022-0543
 * is in the Redis of Debian and Ubuntu, and the NVD writes "Redis, any version, running on Debian 9".
 * The cache keeps the platforms (criteria that are not `vulnerable`) without the "running on" that ties
 * them to a product, so they are read only where they can be of nothing else: the CVE names this
 * product alone, and every system beside it is a distribution somebody else publishes. Nothing is ruled
 * out: the row is to confirm, with the distributions the NVD names.
 */
const DISTRIBUTIONS: ReadonlyArray<[RegExp, string]> = [
  [/^o:debian:debian_linux$/, 'Debian'],
  [/^o:canonical:ubuntu_linux$/, 'Ubuntu'],
  [/^o:redhat:(?:enterprise_linux(?:_.+)?|linux)$/, 'Red Hat Enterprise Linux'],
  [/^o:fedoraproject:fedora$/, 'Fedora'],
  [/^o:centos:centos$/, 'CentOS'],
  [/^o:oracle:linux$/, 'Oracle Linux'],
  [/^o:rockylinux:rocky_linux$/, 'Rocky Linux'],
  [/^o:almalinux:almalinux$/, 'AlmaLinux'],
  [/^o:amazon:(?:amazon_)?linux(?:_.+)?$/, 'Amazon Linux'],
  [/^o:opensuse:leap$/, 'openSUSE Leap'],
  [/^o:opensuse:.+$/, 'openSUSE'],
  [/^o:(?:suse|novell):(?:suse_)?linux_enterprise(?:_.+)?$/, 'SUSE Linux Enterprise'],
  [/^o:gentoo:linux$/, 'Gentoo'],
  [/^o:alpinelinux:alpine_linux$/, 'Alpine Linux'],
];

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
): Promise<Map<string, string[]>> {
  const found = new Map<string, string[]>();
  if (products.length === 0 || !products.every((product) => product.startsWith('a:'))) return found;
  const bounded = new Set(criteria.filter((criterion) => !isUnbounded(criterion)).map(({ cve_id }) => cve_id));
  const asked = Array.from(new Set(criteria.map(({ cve_id }) => cve_id))).filter((id) => !bounded.has(id));
  if (asked.length === 0) return found;
  const rows: Array<{ cve_id: string; platforms: Platform[] }> = await mg.query(
    `SELECT cve_id, jsonb_agg(jsonb_build_object('product', product, 'version_exact', version_exact)) FILTER (WHERE NOT vulnerable AND product LIKE 'o:%') AS platforms
       FROM vulnerability_cve_matches
      WHERE cve_id = ANY($1::text[])
      GROUP BY cve_id
     HAVING bool_and(NOT vulnerable OR product = ANY($2::text[])) AND bool_or(NOT vulnerable AND product LIKE 'o:%')`,
    [asked, products],
  );
  for (const { cve_id, platforms } of rows) {
    const named = distributionsOf(products, platforms);
    if (named) found.set(cve_id, named);
  }
  return found;
}

/** The reading of the NVD, to confirm when it holds on distributions alone. */
export const onDistributions = (reading: SourceReading | null, distributions: readonly string[] | undefined): SourceReading | null =>
  (distributions && reading?.verdict === 'affected' && !reading.bounded ? { ...reading, verdict: 'unknown' } : reading);
