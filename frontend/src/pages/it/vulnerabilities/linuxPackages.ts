import type { Distribution } from './feedText';

type Translate = (key: string, options?: Record<string, unknown>) => string;
const K = 'pages.vulnerabilities.packages';

type Figures = { total: number; exploited: number; severe: number };

/** A package of a Linux distribution to update, as the server names it (`UpdatedPackage`). */
export type LinuxPackage = {
  /** The distribution and its version, "Ubuntu 24.04". */
  release: string;
  /** The source package. */
  name: string;
  /** The packages of that source the servers have. */
  packages: string[];
  kernel: boolean;
  /** Why some of its vulnerabilities are to be confirmed. */
  reasons: string[];
  /** What Ubuntu fixes for the subscribers of Ubuntu Pro alone, and the version that does. */
  reserved: (Figures & { version: string | null }) | null;
};

/** What a record says of the packages of a server or of a container (`PackageCheck`). */
export type PackageCheck = {
  state: 'examined' | 'partial' | 'not_examined' | 'not_read' | 'failed';
  /** The advisories Kadratis can read lack updates of this distribution, the source is turned off, or the file has too many versions of a package. */
  reason?: 'incomplete_advisories' | 'turned_off' | 'many_versions';
  /** Null: the file of a container does not name its system. */
  release: string | null;
  packages: number;
  unrecognised: number;
  unrecognised_names: string[];
  /** Null: the distribution does not publish them. */
  unfixed: number | null;
  unfixed_kernel: number | null;
  /** Without a version it was not examined, and `missing` says why. */
  kernel: { known: boolean; name: string | null; version: string | null; missing?: 'not_listed' | 'not_read' | 'not_published' | 'foreign' } | null;
};

/** A container of an application, from the list of its components (`ApplicationContainer`). */
export type ApplicationContainer = {
  id: string;
  name: string;
  version: string | null;
  file_name: string;
  system: string | null;
  packages: number;
  /** The components not examined, by kind (`npm`, `pypi`, `other`), the most frequent first. */
  others: Array<{ kind: string; count: number }>;
  /** Null while its packages wait to be examined. */
  check: PackageCheck | null;
  generated_at: string | null;
  imported_at: string;
  imported_by: string | null;
};

/** The sentence that says why these packages were not examined (`packages.check.*`). */
export const packageCheckKey = ({ state, reason, release }: Pick<PackageCheck, 'state' | 'reason' | 'release'>, of: 'server' | 'container'): string => {
  if (!release) return of === 'server' ? 'no_system_server' : 'no_system';
  return reason ?? (state === 'partial' && of === 'container' ? 'partial_container' : state);
};

/** The image and its tag, "registry.example.com/web/nginx:1.27-alpine". */
export const containerName = ({ name, version }: { name: string; version: string | null }) => (version ? `${name}:${version}` : name);

/** The same without the registry and the path, "nginx:1.27-alpine", where there is little room. */
export const shortContainerName = (container: { name: string; version: string | null }) => containerName(container).replace(/^.*\//, '');

/** Where each distribution publishes its advisories, and their licence: shown beside what comes from them. */
const PUBLISHED: Array<{ release: string; source: Distribution; url: string }> = [
  { release: 'Ubuntu', source: 'ubuntu', url: 'https://ubuntu.com/security/notices' },
  { release: 'Debian', source: 'debian', url: 'https://security-tracker.debian.org/tracker/' },
  { release: 'Red Hat Enterprise Linux', source: 'redhat', url: 'https://access.redhat.com/security/security-updates/' },
  { release: 'AlmaLinux', source: 'almalinux', url: 'https://errata.almalinux.org/' },
  { release: 'SUSE Linux Enterprise Server', source: 'suse', url: 'https://www.suse.com/support/update/' },
  { release: 'Alpine Linux', source: 'alpine', url: 'https://security.alpinelinux.org/' },
];

/** The source of a package's advisories: its text, with the licence, and its page. */
export function packageSource(release: string, t: Translate): { text: string; url: string } | null {
  const found = PUBLISHED.find((entry) => release.startsWith(`${entry.release} `));
  return found ? { text: t(`${K}.source.${found.source}`), url: found.url } : null;
}

const REASONS = new Set(['module', 'extended_support', 'epoch', 'several_fixes', 'other_build', 'later_versions', 'version_unknown', 'source_version', 'kernel_unknown']);

/** Why vulnerabilities of a package are to be confirmed, one sentence each. */
export const doubtTexts = (reasons: string[], t: Translate): string[] => reasons.filter((reason) => REASONS.has(reason)).map((reason) => t(`${K}.doubt.${reason}`));

/** The kernel that corrects it is installed, and the servers did not restart on it: there is nothing to install. */
export const needsRestart = (pkg: Pick<LinuxPackage, 'reasons'> | null | undefined): boolean => !!pkg?.reasons.includes('restart');

/** The subscription that has the fixes the others do not get: Ubuntu Pro, or the long term support of SUSE (LTSS). */
export const reservedKey = (release: string): 'reserved' | 'reservedLtss' => (release.startsWith('SUSE ') ? 'reservedLtss' : 'reserved');

/** Why there is no version to install, as a key of `updates.reasons`; a package's subscription is that of its distribution. */
export const reasonKey = (reason: string | null | undefined, pkg?: Pick<LinuxPackage, 'release'> | null): string => (
  reason === 'reserved' && pkg ? reservedKey(pkg.release) : reason ?? 'no_fix');

/** What that subscription would fix beyond the target. */
export const reservedText = ({ release, reserved }: LinuxPackage, t: Translate): string | null => (
  reserved ? t(`${K}.${reservedKey(release)}${reserved.version ? 'In' : ''}`, { count: reserved.total, version: reserved.version }) : null);
