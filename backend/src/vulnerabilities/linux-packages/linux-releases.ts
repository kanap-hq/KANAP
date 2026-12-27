import { compareDebVersions, type PackageFamily } from './package-version-order';

/** Who publishes the advisories of a release: one file each, read once for all its releases. */
export type AdvisorySource = 'ubuntu' | 'debian' | 'redhat' | 'almalinux' | 'suse' | 'alpine';

export type LinuxRelease = {
  /** As the inventory names the system of a server (`operatingSystemOf`), and as the screens show it. */
  label: string;
  family: PackageFamily;
  source: AdvisorySource;
  /** The name of the release in the advisories. SUSE: the end of the name of each of its modules. */
  ecosystem: string;
  /** Fixes that come with a subscription only: Ubuntu Pro, the long term support of SUSE (LTSS). */
  reserved: string | null;
  /** The lists of the packages the distribution publishes (`Packages.xz`, `APKINDEX.tar.gz`): which source built which package. */
  indexes: string[];
  /** Only the flaws that have a fix are published: the number without one is not known. */
  fixedOnly: boolean;
  /** Ubuntu: the series of the kernel the release came with, corrected to its end. Those that came later are replaced one by the next. */
  kernel?: string;
};

const UBUNTU: Record<string, [name: string, kernel: string]> = {
  '18.04': ['bionic', '4.15.0'], '20.04': ['focal', '5.4.0'], '22.04': ['jammy', '5.15.0'], '24.04': ['noble', '6.8.0'], '26.04': ['resolute', '7.0.0'],
};
const DEBIAN: Record<string, string> = { 11: 'bullseye', 12: 'bookworm', 13: 'trixie' };
const ALPINE = ['3.18', '3.19', '3.20', '3.21', '3.22', '3.23', '3.24', '3.25'];

const SLES = 'SUSE Linux Enterprise Server';

const RELEASES = new Map<string, LinuxRelease>();
const add = (release: LinuxRelease) => RELEASES.set(release.label, release);

for (const [number, [name, kernel]] of Object.entries(UBUNTU)) {
  add({
    label: `Ubuntu ${number}`, kernel, family: 'deb', source: 'ubuntu', ecosystem: `Ubuntu:${number}:LTS`, reserved: `Ubuntu:Pro:${number}:LTS`, fixedOnly: false,
    indexes: ['', '-updates'].flatMap((pocket) => ['main', 'universe', 'restricted', 'multiverse'].map((part) => `ubuntu/dists/${name}${pocket}/${part}/binary-amd64/Packages.xz`)),
  });
}
for (const [number, name] of Object.entries(DEBIAN)) {
  add({
    label: `Debian ${number}`, family: 'deb', source: 'debian', ecosystem: `Debian:${number}`, reserved: null,
    // Debian 11 left the security tracker's records: only its advisories speak of it, and they come with a fix.
    fixedOnly: number === '11',
    indexes: [`debian/dists/${name}/main/binary-amd64/Packages.xz`, `debian-security/dists/${name}-security/main/binary-amd64/Packages.xz`],
  });
}
for (const major of ['8', '9', '10']) {
  add({ label: `Red Hat Enterprise Linux ${major}`, family: 'rpm', source: 'redhat', ecosystem: major, reserved: null, indexes: [], fixedOnly: true });
  add({ label: `AlmaLinux ${major}`, family: 'rpm', source: 'almalinux', ecosystem: `AlmaLinux:${major}`, reserved: null, indexes: [], fixedOnly: true });
}
for (const version of ['15 SP6', '15 SP7']) {
  // The general support of 15 SP6 ended in December 2025. Its fixes since are for LTSS subscribers, and SLES for SAP has them.
  const ended = version === '15 SP6';
  const suse = { family: 'rpm', source: 'suse', ecosystem: version, indexes: [], fixedOnly: true } as const;
  add({ ...suse, label: `${SLES} ${version}`, reserved: ended ? `${version}-LTSS` : null, indexes: [] });
  if (ended) add({ ...suse, label: `${SLES} for SAP Applications ${version}`, reserved: null, indexes: [] });
}
for (const number of ALPINE) {
  add({
    label: `Alpine Linux ${number}`, family: 'apk', source: 'alpine', ecosystem: `Alpine:v${number}`, reserved: null, fixedOnly: true,
    indexes: ['main', 'community'].map((part) => `alpine/v${number}/${part}/x86_64/APKINDEX.tar.gz`),
  });
}

/**
 * The release a system label names, or null: its packages are not examined, and the screens say so. `system` is the
 * name the inventory gives it, which tells SLES for SAP, and the edition for NVIDIA, whose packages are others.
 */
export function linuxReleaseOf(label: string | null | undefined, system?: string | null): LinuxRelease | null {
  const release = RELEASES.get(String(label ?? '').trim()) ?? null;
  if (release?.source !== 'suse') return release;
  if (/nvidia/i.test(system ?? '')) return null;
  return (/[\s_]sap\b/i.test(system ?? '') && RELEASES.get(release.label.replace(SLES, `${SLES} for SAP Applications`))) || release;
}

export const LINUX_RELEASES: readonly LinuxRelease[] = [...RELEASES.values()];

/** SUSE publishes updates of version 16 that the file Kadratis reads (OSV) does not have: a server would be said up to date while it is not. */
const INCOMPLETE = new RegExp(`^${SLES} 16(?: SP\\d+)?$`);
export const lacksAdvisories = (label: string | null): boolean => INCOMPLETE.test(label ?? '');

/** The major release of a package's version on Red Hat and the distributions built like it (`3.0.7-28.el9_4` is 9); null without the distribution's mark at the end. */
const RPM_MARK = /(?:^|[.+_])el(\d+)(?:_\d+)?(?:fdp)?(?:\.\d+)*(?:\.z)?(?:\+[\w.+]+)?(?:\.alma(?:\.\d+)*)?$/;
export function rpmMajorOf(version: string): string | null {
  const release = version.slice(version.lastIndexOf('-') + 1);
  return RPM_MARK.exec(release)?.[1] ?? null;
}

/**
 * The end of the versions SUSE builds: numbers alone, two at least (`3.14`, `150700.5.56.1`). Package Hub, which the
 * community maintains, writes `bp157.2.3.1`; a vendor writes one number, or a word.
 */
export const hasSuseForm = (version: string): boolean => /-\d+(?:\.\d+)+$/.test(version);
/** The same, with the mark of the service pack it was built for, or of the tools of a manager (`150002`): nobody else's. */
export const hasSuseMark = (version: string): boolean => /-1[56]0\d0\d\.\d+(?:\.\d+)*$/.test(version);
/** What a package was built for: `150600` in `3.1.4-150600.5.24.1`. */
export const suseStreamOf = (version: string): string | null => /-(1[56]0\d0\d)\.\d/.exec(version)?.[1] ?? null;
/** The same mark, for what is built for the release itself: `150700` for `15 SP7`. */
export const ownStreamOf = ({ ecosystem }: LinuxRelease): string | null => (/^15 SP\d$/.test(ecosystem) ? `150${ecosystem.slice(-1)}00` : null);

/** A package of a module: several versions of the same software live side by side in one release. */
export const isModular = (version: string): boolean => /module[+_]el/.test(version);

/** The minor release a build was made for: `el9_4` is `9_4`. An extended stream is recognised by it. */
export const minorStreamOf = (version: string): string | null => /[.+_]el(\d+_\d+)/.exec(version)?.[1] ?? null;

/**
 * The end of the versions Ubuntu and Debian build for a release. A PPA, a publisher's own repository or
 * Debian's backports write another mark after it, or none: their packages are not the distribution's.
 */
const UBUNTU_FORM = /(?:ubuntu\d+(?:\.\d+)*|build\d+)(?:~\d\d\.\d\d(?:\.\d+)*)?(?:[+~]esm\d+)?$/;
const DEBIAN_FORM = /-\d+(?:\.\d+)*(?:[+~]deb\d+u\d+(?:\.\d+)*|\+b\d+|\+nmu\d+)*$|^\d+(?:\.\d+)*[+~]deb\d+u\d+(?:\.\d+)*$/;
export const hasDebForm = (version: string, release: LinuxRelease): boolean => (release.source === 'ubuntu' ? UBUNTU_FORM : DEBIAN_FORM).test(version);

/** What a distribution writes itself has a number of its own, without a revision: `1.65.2`, `12.4+deb12u5`, `13ubuntu10.1`. */
const OWN_NUMBER = /^\d+(?:\.\d+)*(?:[+~]deb\d+u\d+(?:\.\d+)*|\+nmu\d+|ubuntu\d+(?:\.\d+)*)*$/;
/** Whether a version is written as those the distribution lists of the source: `known`. */
export const hasSourceForm = (version: string, release: LinuxRelease, known: ReadonlySet<string>): boolean => (
  hasDebForm(version, release) || (known.size > 0 && OWN_NUMBER.test(version) && [...known].every((one) => OWN_NUMBER.test(one))));

/** The kernel image a running system names (`uname -r`): its number without its build, and its flavour. */
export function debKernelKey(build: string | null | undefined): string | null {
  const match = /^(\d+\.\d+\.\d+)-\d+(?:\.\d+)*-([a-z0-9][a-z0-9-]*)$/.exec(String(build ?? '').trim());
  return match ? `${match[1]}-${match[2]}` : null;
}

/** `6.14.0-generic` in two: the series, and the flavour a server keeps from one series to the next. */
const kernelParts = (key: string): [series: string, flavour: string] => [key.slice(0, key.indexOf('-')), key.slice(key.indexOf('-') + 1)];

/**
 * Whether the kernel `later` replaced `key` on a release of Ubuntu: of the same flavour, both of series that came
 * after the release's own. Canonical stops correcting such a series when the next one is out.
 */
export function replacesKernel(release: LinuxRelease, later: string, key: string): boolean {
  const [[series, flavour], [old, same]] = [kernelParts(later), kernelParts(key)];
  return flavour === same && !!release.kernel && compareDebVersions(old, release.kernel)! > 0 && compareDebVersions(series, old)! > 0;
}
