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

/** What a server's record says of its packages (`PackageCheck`). */
export type PackageCheck = {
  state: 'examined' | 'partial' | 'not_examined' | 'not_read';
  release: string;
  packages: number;
  unrecognised: number;
  unrecognised_names: string[];
  /** Null: the distribution does not publish them. */
  unfixed: number | null;
  unfixed_kernel: number | null;
  kernel: { known: boolean; name: string | null; version: string | null } | null;
};

/** Where each distribution publishes its advisories, and their licence: shown beside what comes from them. */
const PUBLISHED: Array<{ release: string; source: Distribution; url: string }> = [
  { release: 'Ubuntu', source: 'ubuntu', url: 'https://ubuntu.com/security/notices' },
  { release: 'Debian', source: 'debian', url: 'https://security-tracker.debian.org/tracker/' },
  { release: 'Red Hat Enterprise Linux', source: 'redhat', url: 'https://access.redhat.com/security/security-updates/' },
  { release: 'AlmaLinux', source: 'almalinux', url: 'https://errata.almalinux.org/' },
];

/** The source of a package's advisories: its text, with the licence, and its page. */
export function packageSource(release: string, t: Translate): { text: string; url: string } | null {
  const found = PUBLISHED.find((entry) => release.startsWith(`${entry.release} `));
  return found ? { text: t(`${K}.source.${found.source}`), url: found.url } : null;
}

const REASONS = new Set(['module', 'extended_support', 'epoch', 'several_fixes', 'version_unknown', 'source_version', 'kernel_unknown']);

/** Why vulnerabilities of a package are to be confirmed, one sentence each. */
export const doubtTexts = (reasons: string[], t: Translate): string[] => reasons.filter((reason) => REASONS.has(reason)).map((reason) => t(`${K}.doubt.${reason}`));

/** What a subscription to Ubuntu Pro would fix beyond the target. */
export const reservedText = ({ reserved }: LinuxPackage, t: Translate): string | null => (
  reserved ? t(`${K}.reserved${reserved.version ? 'In' : ''}`, { count: reserved.total, version: reserved.version }) : null);
