import { packageBuilder } from '../../inventory/software-name';
import type { PackageAdvisories } from './advisory-collector';
import { debKernelKey, hasDebForm, hasSourceForm, hasSuseForm, hasSuseMark, isModular, minorStreamOf, ownStreamOf, replacesKernel, rpmMajorOf, suseStreamOf, type LinuxRelease } from './linux-releases';
import { withoutRebuild, type IndexedSource } from './package-index';
import { comparePackageVersions, parseRpmVersion } from './package-version-order';

/**
 * A package a server lists. `publisher` is one for all the servers of the workspace that have a package of
 * this name (`inventory_software`): a Red Hat server may show Debian's there.
 */
export type InstalledPackage = { name: string; version: string; publisher: string | null };

/** Why a flaw is to be confirmed on a package, and not said to be there. */
export type DoubtReason =
  /** The distribution publishes the software in several modules, and the inventory does not say which one. */
  | 'module'
  /** Fixed in an extended support stream of Red Hat only. */
  | 'extended_support'
  /** The packages of that name changed of numbering (epoch), which the inventory does not give. */
  | 'epoch'
  /** Several fixes were published for the flaw, and the package is between them. */
  | 'several_fixes'
  /** SUSE: fixed in another build of the package only, that of the tools of SUSE Manager for one. */
  | 'other_build'
  /** The distribution never listed this version, though it is written like its own. */
  | 'version_unknown'
  /** The flaw was published for versions after this one: an earlier branch may have it as well. */
  | 'later_versions'
  /** The package's version is not its source's, which only the current list of the distribution gives. */
  | 'source_version'
  /** The inventory does not say which kernel runs: the newest one installed is judged. */
  | 'kernel_unknown'
  /** No doubt here: the kernel that holds the fixes is installed, and the server did not restart on it. */
  | 'restart';

export type PackageVerdict = {
  /** What fixes every flaw of `cves` (or of `doubtful` when there is none): the version to install. */
  target: string | null;
  cves: string[];
  doubtful: string[];
  /** Fixed for the subscribers of Ubuntu Pro, or of the long term support of SUSE (LTSS), only. */
  reserved: string[];
  reservedTarget: string | null;
  /** Known, and without a fix. */
  unfixed: string[];
  reasons: DoubtReason[];
};

export type JudgedPackage =
  /** Not the distribution's: another repository, or a package built elsewhere. */
  | { kind: 'unrecognised' }
  /** A part of a kernel (headers, tools, an image that does not run): the running kernel is judged alone. */
  | { kind: 'kernel_part' }
  | { kind: 'judged'; source: string; version: string; verdict: PackageVerdict };

/** How the packages of the kernel are named: by family, and SUSE its own way. */
type Naming = LinuxRelease['family'] | 'suse';
const namingOf = (release: LinuxRelease): Naming => (release.source === 'suse' ? 'suse' : release.family);

const KERNEL_PART: Record<Naming, RegExp> = {
  deb: /^linux-(?:image|headers|modules|tools|cloud-tools|buildinfo|kbuild|objects|signatures|lib-rust)-.*\d+\.\d+/,
  rpm: /^(?:kernel(?:-|$)|(?:bpftool|perf|python3-perf|rv|rtla|libperf)$)/,
  suse: /^(?:kernel-(?!firmware)|(?:cephfs|cluster-md|dlm|gfs2|ocfs2|reiserfs)-kmp-)/,
  apk: /^linux-(?:lts|virt|edge|stable|rpi\d*)(?:-|$)/,
};
const KERNEL_IMAGE: Record<Naming, RegExp> = {
  deb: /^linux-image-(?:unsigned-)?\d/,
  rpm: /^kernel(?:-rt|-64k)?-core$/,
  suse: /^kernel-(?:default|azure|rt|64kb)(?:-base)?$/,
  apk: /^linux-(?:lts|virt|edge|stable|rpi\d*)$/,
};
/** A live patch of SUSE, named after the kernel it corrects: `kernel-livepatch-6_4_0-150700_53_28-default`. */
const LIVE_PATCH = /^kernel-livepatch-\d/;
/** The packages that tell the kernel of a server: its images, and the live patches of the one that runs. */
export const tellsKernel = (release: LinuxRelease, name: string): boolean => KERNEL_IMAGE[namingOf(release)].test(name) || (release.source === 'suse' && LIVE_PATCH.test(name));
/** The kernel a server of SUSE says it runs, `6.4.0-150700.53.28-default`: its version without the last numbers, and its flavour. */
const suseKernel = (running: string): [version: string, flavour: string] => [running.slice(0, running.lastIndexOf('-')), running.slice(running.lastIndexOf('-') + 1)];

/** The sources of Ubuntu and Debian that build a kernel or what goes with it. */
const KERNEL_SOURCE = /^linux(?:$|-(?!firmware|base|atm|container|wlan|ftpd|igd|show-player|minidisc|user-chroot|apfs))/;
/** Not software: the keys of the repositories, which rpm lists as packages. */
const RPM_KEY = 'gpg-pubkey';

/** One by one: a call takes only so many arguments. */
const add = (into: string[], cves: readonly string[]) => { for (const cve of cves) into.push(cve); };
const nothing = (): PackageVerdict => ({ target: null, cves: [], doubtful: [], reserved: [], reservedTarget: null, unfixed: [], reasons: [] });

/**
 * The version of the source behind a version the lists no longer give, for a package whose versions are its
 * source's with an epoch before them, in every one they give: `bsdutils 1:2.38.1-5` of `util-linux 2.38.1-5`.
 */
function ofItsSource(other: ReadonlyMap<string, string>, version: string): string | undefined {
  const bare = (text: string) => (/^[1-9]\d*:/.test(text) ? withoutRebuild(text).replace(/^\d+:/, '') : null);
  return other.size > 0 && Array.from(other).every(([own, built]) => bare(own) === built) ? bare(version) ?? undefined : undefined;
}

/** What is known of one release: the lists of its packages, and its advisories. It answers for each package once per version. */
export class ReleaseJudge {
  /** The sources that build a package: one as a rule, two when an update moved it. `other`: its versions that are not its source's. */
  private readonly sourcesOfPackage = new Map<string, Array<{ source: string; other: Map<string, string> | null }>>();
  private readonly versionsOfSource = new Map<string, Set<string>>();
  private readonly bySource = new Map<string, PackageAdvisories>();
  private readonly byPackage = new Map<string, PackageAdvisories>();
  /** SUSE: the packages that only products which are not read name, and the last fix they give. */
  private readonly named = new Map<string, string>();
  private readonly verdicts = new Map<string, PackageVerdict>();
  private readonly kernels = new Map<string, { verdict: PackageVerdict; from: PackageAdvisories }>();

  constructor(readonly release: LinuxRelease, advisories: Iterable<PackageAdvisories>) {
    for (const entry of advisories) {
      if (release.family === 'rpm' && entry.versions.length > 0) {
        entry.binaries.forEach((name, at) => this.named.set(name, entry.versions[at]));
        continue;
      }
      this.bySource.set(entry.source, entry);
      if (release.family === 'rpm') for (const name of entry.binaries) this.byPackage.set(name, entry);
      else {
        const versions = this.versionsOf(entry.source);
        for (const version of entry.versions) versions.add(version);
      }
    }
  }

  addIndex(sources: Iterable<IndexedSource>): void {
    for (const { source, versions, packages, other } of sources) {
      const known = this.versionsOf(source);
      for (const version of versions) known.add(version);
      for (const name of packages) this.built(name, source);
      for (const [name, version, built] of other) {
        const entry = this.built(name, source);
        entry.other = (entry.other ?? new Map<string, string>()).set(version, built);
      }
    }
  }

  private built(name: string, source: string) {
    const sources = this.sourcesOfPackage.get(name) ?? [];
    let entry = sources.find((one) => one.source === source);
    if (!entry) this.sourcesOfPackage.set(name, [...sources, entry = { source, other: null }]);
    return entry;
  }

  private versionsOf(source: string): Set<string> {
    let versions = this.versionsOfSource.get(source);
    if (!versions) this.versionsOfSource.set(source, versions = new Set());
    return versions;
  }

  private compare(left: string, right: string) {
    return comparePackageVersions(this.release.family, left, right);
  }

  judge(installed: InstalledPackage): JudgedPackage {
    if (this.release.family === 'apk') return this.judgeApk(installed);
    return this.release.family === 'deb' ? this.judgeDeb(installed) : this.judgeRpm(installed);
  }

  /**
   * Alpine lists the current version of each package alone, whose name is never enough: a publisher's own
   * repository gives `nginx` too, with a later version. Up to the current one the package is taken for
   * Alpine's; above it, or without a build number, nothing would say that it is corrected.
   */
  private judgeApk({ name, version }: InstalledPackage): JudgedPackage {
    if (KERNEL_PART.apk.test(name)) return { kind: 'kernel_part' };
    const own = (this.sourcesOfPackage.get(name) ?? []).find(({ source }) => (this.compare(version, this.highest([...this.versionsOf(source)])) ?? 1) <= 0);
    if (!own || !/-r\d+$/.test(version)) return { kind: 'unrecognised' };
    return { kind: 'judged', source: own.source, version, verdict: this.verdictOf(this.bySource.get(own.source), version) };
  }

  private judgeDeb({ name, version }: InstalledPackage): JudgedPackage {
    if (KERNEL_PART.deb.test(name)) return { kind: 'kernel_part' };
    const sources = this.sourcesOfPackage.get(name);
    if (!sources) return { kind: 'unrecognised' };
    const versionIn = (one: { other: Map<string, string> | null }) => (one.other ? one.other.get(version) ?? ofItsSource(one.other, version) : withoutRebuild(version));
    const { source, other } = sources.find((one) => this.versionsOf(one.source).has(versionIn(one) ?? '')) ?? sources[sources.length - 1];
    if (KERNEL_SOURCE.test(source)) return { kind: 'kernel_part' };
    const known = this.versionsOf(source);
    const built = versionIn({ other });
    const advisories = this.bySource.get(source);
    if (!built) {
      // Its source's version is not known: the flaws of the source are possible, none is said to be there.
      if (!hasDebForm(version, this.release)) return { kind: 'unrecognised' };
      const cves = (advisories?.fixes ?? []).filter((fix) => fix.fixed.length > 0).flatMap((fix) => fix.cves);
      return { kind: 'judged', source: name, version, verdict: { ...nothing(), doubtful: cves, reasons: cves.length ? ['source_version'] : [] } };
    }
    const listed = known.has(built);
    if (!listed && !hasSourceForm(built, this.release, known)) return { kind: 'unrecognised' };
    const verdict = this.verdictOf(advisories, built);
    // An earlier version of a source without an advisory (`tzdata`, `base-files`) has nothing, as the one listed.
    if (listed || !advisories) return { kind: 'judged', source, version: built, verdict };
    // Written like the distribution's, and never listed: under a fix it is to be confirmed, above it nothing is proven.
    const cves = [...verdict.cves, ...verdict.doubtful];
    if (cves.length === 0) return { kind: 'unrecognised' };
    return { kind: 'judged', source, version: built, verdict: { ...nothing(), target: verdict.target, doubtful: cves, reasons: ['version_unknown'] } };
  }

  private judgeRpm({ name, version, publisher }: InstalledPackage): JudgedPackage {
    if (name === RPM_KEY || KERNEL_PART[namingOf(this.release)].test(name)) return { kind: 'kernel_part' };
    const advisories = this.byPackage.get(name);
    const builder = packageBuilder(publisher);
    // SUSE's versions tell more than a publisher another server gave: nobody else's have its mark, but for the projects
    // of its public build service, and those of Red Hat never have its form.
    const own = this.release.source === 'suse'
      ? hasSuseForm(version) && (hasSuseMark(version) ? !/^obs:/i.test(publisher ?? '') : !publisher || builder === 'suse' || builder === 'red_hat')
      : rpmMajorOf(version) === this.release.label.split(' ').pop() && builder !== 'vendor' && (builder === 'red_hat' || !!advisories);
    // Named by a product that is not read, alone: under its last fix the package may have a flaw, and nothing would say it.
    const last = this.named.get(name);
    if (!own || (last && (this.compare(version, last) ?? -1) < 0)) return { kind: 'unrecognised' };
    return { kind: 'judged', source: advisories?.source ?? name, version, verdict: this.verdictOf(advisories, version) };
  }

  /**
   * The kernel that runs, among the images installed: `running` is what `uname -r` says. Without it the
   * newest image is judged, and everything it says is to be confirmed. Null when no image is the distribution's.
   */
  judgeKernel(running: string | null, installed: readonly InstalledPackage[]): { name: string; source: string; version: string; verdict: PackageVerdict } | null {
    // Alpine publishes next to nothing of its kernel: to judge it would say that it has no flaw.
    if (this.release.family === 'apk') return null;
    const deb = this.release.family === 'deb';
    const suse = this.release.source === 'suse';
    const images = this.imagesOf(installed);
    const system = String(running ?? '').trim();
    const image = this.kernelImage(system, images);
    if (!image) return null;
    const advisories = this.kernelAdvisories(image);
    const version = deb ? withoutRebuild(image.version) : image.version;
    // The kernels Debian carries back from its next release have their own flaws, which its advisories do not list.
    if (!advisories || (deb ? !hasDebKernelForm(version, this.release) : suse ? !hasSuseForm(version) : rpmMajorOf(version) !== this.release.label.split(' ').pop())) return null;
    const patch = suse && system ? this.livePatch(system, installed) : null;
    if (patch) {
      // What the live patch corrects needs neither an update nor a restart.
      const left = advisories.fixes.map((fix) => ({ ...fix, cves: fix.cves.filter((cve) => !patch.cves.has(cve)) })).filter(({ cves }) => cves.length > 0);
      return { name: image.name, source: image.name, version: `${version} (kernel-livepatch ${patch.version})`, verdict: this.rpmVerdict({ ...advisories, fixes: left }, version) };
    }
    const { verdict, from } = this.kernelVerdict(advisories, this.keyOf(image), version);
    // Rpm's advisories group packages under one of them: a kernel has the name people know.
    const source = deb ? advisories.source : image.name.replace(/-core$/, '');
    if (system) {
      // The version to install is there, or a later one of its series: the server has to restart, and nothing else.
      const flavour = (one: InstalledPackage) => (deb ? one.name.replace(/^linux-image-(?:unsigned-)?[\d.]+-\d+(?:\.\d+)*-/, '') : one.name);
      const ready = verdict.cves.length > 0 && images.some((one) => (
        flavour(one) === flavour(image) && this.kernelAdvisories(one) === from && (this.compare(one.version, verdict.target!) ?? -1) >= 0));
      return { name: image.name, source, version, verdict: ready ? { ...verdict, reasons: [...verdict.reasons, 'restart'] } : verdict };
    }
    return { name: image.name, source, version, verdict: { ...verdict, cves: [], doubtful: [...verdict.cves, ...verdict.doubtful], reasons: [...new Set<DoubtReason>([...verdict.reasons, 'kernel_unknown'])] } };
  }

  private imagesOf(installed: readonly InstalledPackage[]): InstalledPackage[] {
    return installed.filter(({ name }) => KERNEL_IMAGE[namingOf(this.release)].test(name));
  }

  /** The live patch of the kernel that runs, and the flaws it corrects. */
  private livePatch(running: string, installed: readonly InstalledPackage[]): { version: string; cves: Set<string> } | null {
    const [number, flavour] = suseKernel(running);
    const patch = installed.find(({ name }) => name === `kernel-livepatch-${number.replace(/\./g, '_')}-${flavour}`);
    const fixes = patch ? this.byPackage.get(patch.name)?.fixes ?? [] : [];
    const cves = new Set(fixes.filter((fix) => this.place(patch!.version, [...fix.fixed, ...fix.reserved]) === 'fixed').flatMap((fix) => fix.cves));
    return cves.size > 0 ? { version: patch!.version, cves } : null;
  }

  /** The image that runs, or the newest one when `running` does not say; none when the list lacks it. */
  kernelImage(running: string | null, installed: readonly InstalledPackage[]): InstalledPackage | undefined {
    const images = this.imagesOf(installed);
    if (running && this.release.source === 'suse') {
      const [number, flavour] = suseKernel(running);
      return images.find(({ name, version }) => name.replace(/-base$/, '') === `kernel-${flavour}` && (version === number || version.startsWith(`${number}.`)));
    }
    if (!running || this.release.family === 'apk') return images.reduce<InstalledPackage | undefined>((newest, one) => (!newest || (this.compare(one.version, newest.version) ?? -1) > 0 ? one : newest), undefined);
    return images.find(({ name, version }) => (this.release.family === 'deb'
      ? name.replace(/^linux-image-(?:unsigned-)?/, '') === running
      : running.replace(/[.+](?:x86_64|aarch64|ppc64le|s390x)(?:[+_].*)?$/, '') === version.replace(/^\d+:/, '')));
  }

  private kernelAdvisories(image: InstalledPackage): PackageAdvisories | undefined {
    if (this.release.family === 'rpm') return this.byPackage.get(image.name);
    if (this.release.source === 'debian') return this.bySource.get('linux');
    const key = this.keyOf(image);
    const sources = key ? [...this.bySource.values()].filter((entry) => entry.kernel && entry.binaries.includes(key)) : [];
    return sources.length === 1 ? sources[0] : undefined;
  }

  /** The kernel of an image of Ubuntu, by series and flavour (`6.14.0-generic`). */
  private keyOf(image: InstalledPackage): string | null {
    return this.release.kernel ? debKernelKey(image.name.replace(/^linux-image-(?:unsigned-)?/, '')) : null;
  }

  /**
   * The verdict of a kernel, and the series its target is `from`. A flaw left open in a series Canonical replaced and
   * corrected in the last one of the same flavour has a fix: that series. What the last one leaves open has none.
   */
  private kernelVerdict(advisories: PackageAdvisories, key: string | null, version: string): { verdict: PackageVerdict; from: PackageAdvisories } {
    const own = this.verdictOf(advisories, version);
    const cached = `${advisories.source}|${version}|${key}`;
    const known = this.kernels.get(cached);
    if (known) return known;
    let last: { key: string; entry: PackageAdvisories } | null = null;
    if (key) for (const entry of this.bySource.values()) for (const later of entry.kernel ? entry.binaries : []) {
      if (replacesKernel(this.release, later, last?.key ?? key)) last = { key: later, entry };
    }
    const fixes = new Map((last?.entry.fixes ?? []).flatMap((fix) => fix.cves.map((cve) => [cve, fix] as const)));
    const moved: string[] = [];
    const reserved: string[] = [];
    const unfixed: string[] = [];
    for (const cve of own.unfixed) {
      const fix = fixes.get(cve);
      (fix?.fixed.length ? moved : fix?.reserved.length ? reserved : unfixed).push(cve);
    }
    let found = { verdict: own, from: advisories };
    if (last && moved.length > 0) {
      const highest = (cves: string[], kind: 'fixed' | 'reserved') => this.highest([...new Set(cves.map((cve) => fixes.get(cve)!))].map((fix) => this.highest(fix[kind])));
      const open = (cve: string) => fixes.get(cve)?.fixed.length === 0;
      found = {
        from: last.entry,
        verdict: {
          ...own,
          cves: [...own.cves.filter((cve) => !open(cve)), ...moved],
          unfixed: [...unfixed, ...own.cves.filter(open)],
          target: highest(moved, 'fixed'),
          reserved: [...own.reserved, ...reserved],
          reservedTarget: reserved.length > 0 ? highest(reserved, 'reserved') : own.reservedTarget,
        },
      };
    }
    this.kernels.set(cached, found);
    return found;
  }

  private verdictOf(advisories: PackageAdvisories | undefined, version: string): PackageVerdict {
    if (!advisories) return nothing();
    const key = `${advisories.source}|${version}`;
    let verdict = this.verdicts.get(key);
    if (!verdict) this.verdicts.set(key, verdict = this.release.family === 'rpm' ? this.rpmVerdict(advisories, version) : this.sourceVerdict(advisories, version));
    return verdict;
  }

  private highest(versions: readonly string[]): string {
    return versions.reduce((best, one) => ((this.compare(one, best) ?? -1) > 0 ? one : best));
  }

  /** The place of a version among the fixes of a flaw: at or above the last is `fixed`, under the first `affected`, else `between`; `unknown` when it cannot be compared. */
  private place(version: string, fixes: readonly string[]): 'fixed' | 'affected' | 'between' | 'unknown' {
    const orders = fixes.map((fix) => this.compare(version, fix));
    if (orders.some((order) => order === null)) return 'unknown';
    if (orders.every((order) => order! >= 0)) return 'fixed';
    return orders.every((order) => order! < 0) ? 'affected' : 'between';
  }

  /**
   * SUSE: a package built for this service pack, at or above the first fix of each service pack before it. SUSE names a
   * flaw again in the later updates of an older one, which say nothing of a package that came with the fix.
   */
  private bornFixed(version: string, earlier: readonly string[]): boolean {
    const own = ownStreamOf(this.release);
    if (own === null || suseStreamOf(version) !== own) return false;
    const firsts = new Map<string | null, string>();
    for (const fix of earlier) {
      const first = firsts.get(suseStreamOf(fix));
      if (first === undefined || (this.compare(fix, first) ?? 0) < 0) firsts.set(suseStreamOf(fix), fix);
    }
    return this.place(version, [...firsts.values()]) === 'fixed';
  }

  /** The verdict where the advisories name sources: Ubuntu, Debian, Alpine. */
  private sourceVerdict(advisories: PackageAdvisories, version: string): PackageVerdict {
    const verdict = nothing();
    const reasons = new Set<DoubtReason>();
    const targets: string[] = [];
    const doubts: string[] = [];
    const reservedTargets: string[] = [];
    // Pro patches the version it began with, while the main repository may move to a newer one: when both
    // have a fix, Pro's counts for the versions of Pro alone.
    const subscribed = /esm\d+$/.test(version);
    for (const fix of advisories.fixes) {
      const kept = fix.reserved.length > 0 && (subscribed || fix.fixed.length === 0) && this.place(version, fix.reserved) === 'fixed';
      if (fix.fixed.length > 0) {
        const place = this.place(version, fix.fixed);
        if (kept || place === 'fixed') continue;
        const earlier = fix.from !== undefined && (this.compare(version, fix.from) ?? 0) < 0;
        if (place === 'affected' && !earlier) {
          add(verdict.cves, fix.cves);
          targets.push(this.highest(fix.fixed));
        } else {
          add(verdict.doubtful, fix.cves);
          doubts.push(this.highest(fix.fixed));
          reasons.add(earlier ? 'later_versions' : place === 'between' ? 'several_fixes' : 'version_unknown');
        }
      } else if (fix.reserved.length > 0) {
        if (kept) continue;
        add(verdict.reserved, fix.cves);
        reservedTargets.push(this.highest(fix.reserved));
      } else add(verdict.unfixed, fix.cves);
    }
    const goal = targets.length > 0 ? targets : doubts;
    return { ...verdict, target: goal.length > 0 ? this.highest(goal) : null, reservedTarget: reservedTargets.length > 0 ? this.highest(reservedTargets) : null, reasons: [...reasons] };
  }

  private rpmVerdict(advisories: PackageAdvisories, version: string): PackageVerdict {
    const verdict = nothing();
    const reasons = new Set<DoubtReason>();
    const targets: string[] = [];
    const doubts: string[] = [];
    const reservedTargets: string[] = [];
    const doubt = (cves: string[], reason: DoubtReason, fixes: readonly string[]) => {
      add(verdict.doubtful, cves);
      reasons.add(reason);
      if (fixes.length > 0 && reason !== 'module') doubts.push(this.highest(fixes));
    };
    const modular = isModular(version);
    const stream = minorStreamOf(version);
    const all = advisories.fixes.flatMap((fix) => [...fix.fixed, ...fix.reserved]);
    const epochs = new Set(all.map((fix) => parseRpmVersion(fix)?.epoch ?? 0));
    // The epoch of a version an advisory names is known; else, when the package changed of epoch, the order is not.
    const named = all.find((fix) => fix.replace(/^\d+:/, '') === version.replace(/^\d+:/, ''));
    const held = named && !/^\d+:/.test(version) ? `${parseRpmVersion(named)?.epoch ?? 0}:${version}` : version;
    // A build of a module ends with a mark of what it was built for, which is no order: the same build has several.
    const build = (one: string) => (modular ? one.replace(/\+[0-9a-f]{8}$/, '') : one);
    const numbered = (fix: string) => build(/^\d+:/.test(fix) ? fix : `0:${fix}`);
    const unsure = epochs.size > 1 && held === version && !/^\d+:/.test(version);
    for (let fix of advisories.fixes) {
      if (fix.earlier) {
        // The fix of the build the package is from, else those of all of them.
        const { earlier, apart, reserved } = fix;
        const pack = suseStreamOf(version);
        const own = earlier.filter((one) => pack !== null && suseStreamOf(one) === pack);
        if (apart && own.length > 0) fix = { ...fix, fixed: own.filter((one) => !reserved.includes(one)), reserved: own.filter((one) => reserved.includes(one)) };
        else {
          const among = own.length > 0 ? own : earlier;
          const placed = this.place(version, among);
          if (apart && pack !== null && placed !== 'fixed') doubt(fix.cves, 'other_build', among);
          else if (placed === 'affected') {
            add(verdict.cves, fix.cves);
            targets.push(this.highest(among));
          } else if (placed !== 'fixed' && !this.bornFixed(version, among)) doubt(fix.cves, placed === 'between' ? 'several_fixes' : 'version_unknown', among);
          continue;
        }
      }
      const same = (one: string) => isModular(one) === modular;
      const fixed = fix.fixed.filter(same).map(numbered);
      const extended = fix.reserved.filter(same).map(numbered);
      // Fixed in another form of the package only: this one is not the package the advisory speaks of.
      if (fixed.length === 0 && extended.length === 0) continue;
      const main = fixed.length > 0 ? this.place(build(held), fixed) : null;
      if (main === 'fixed' && !unsure) {
        // SUSE corrects some flaws again after the general support, for the subscribers of LTSS.
        if (this.release.source === 'suse' && extended.length > 0 && this.place(held, extended) !== 'fixed') {
          add(verdict.reserved, fix.cves);
          reservedTargets.push(this.highest(extended));
        }
        continue;
      }
      if (modular) doubt(fix.cves, 'module', fixed);
      else if (unsure) doubt(fix.cves, 'epoch', fixed);
      else if (main === 'unknown') doubt(fix.cves, 'version_unknown', fixed);
      else {
        const own = extended.filter((one) => stream !== null && minorStreamOf(one) === stream);
        const streamed = own.length > 0 && this.place(held, own) === 'fixed';
        if (main === null) {
          if (this.place(held, extended) === 'fixed') continue;
          if (this.release.source === 'suse') {
            add(verdict.reserved, fix.cves);
            reservedTargets.push(this.highest(extended));
          } else doubt(fix.cves, 'extended_support', extended);
        } else if (streamed) doubt(fix.cves, 'extended_support', fixed);
        else if (main === 'between') doubt(fix.cves, 'several_fixes', fixed);
        else {
          add(verdict.cves, fix.cves);
          targets.push(this.highest(fixed));
        }
      }
    }
    const goal = targets.length > 0 ? targets : doubts;
    const plain = (versions: string[]) => (versions.length > 0 ? this.highest(versions).replace(/^\d+:/, '') : null);
    return { ...verdict, target: plain(goal), reservedTarget: plain(reservedTargets), reasons: [...reasons] };
  }
}

/** The kernels of the release itself: Ubuntu's always hold their build (`6.8.0-90.91`), Debian's end as its other versions. */
function hasDebKernelForm(version: string, release: LinuxRelease): boolean {
  return release.source === 'ubuntu' ? /^\d+\.\d+\.\d+-\d+\.\d+(?:\.\d+)*(?:~\d\d\.\d\d(?:\.\d+)*)?(?:\+\d+)?$/.test(version) : hasDebForm(version, release);
}
