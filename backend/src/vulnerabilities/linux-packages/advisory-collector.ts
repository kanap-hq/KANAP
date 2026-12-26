import { EventLoopShare } from '../../common/event-loop-share';
import { hasSuseForm, replacesKernel, type LinuxRelease } from './linux-releases';

/**
 * What the advisories of the distributions say of each package, kept small: read record by record from the
 * published files, never whole in memory. One fix concerns many flaws: they are kept together.
 */

/** A list of fixes and the flaws it closes. Without a fix in either list, the flaws have none. */
export type PackageFix = {
  /** The versions that hold the fix, one as a rule: at or above the last one it is fixed, under the first one it is not. */
  fixed: string[];
  /** Fixes the main repository does not give: Ubuntu Pro, an extended stream of Red Hat, the long term support of SUSE. */
  reserved: string[];
  /** Alpine: the first version the flaw was published for, when it is not every version before the fix. */
  from?: string;
  cves: string[];
};

export type PackageAdvisories = {
  release: string;
  /** The source package; for rpm, the first of the packages that share the same fixes. */
  source: string;
  kernel: boolean;
  /** Rpm: the packages these fixes are for. Kernel of Ubuntu: the images (`6.8.0-generic`). Else none: the index of the distribution says it. */
  binaries: string[];
  /** Deb: the versions of the source the distribution published and an advisory lists; none for the kernels of Ubuntu, whose image names tell. */
  versions: string[];
  fixes: PackageFix[];
};

/** The flaws of one package, by what fixes them: the same fix is held once, whatever the number of flaws. */
class FixesByFlaw {
  private readonly fixes = new Map<string, Omit<PackageFix, 'cves'>>();
  private readonly flaws = new Map<string, Omit<PackageFix, 'cves'>>();

  add(cve: string, fixed: string[], reserved: string[], from?: string): void {
    const held = this.flaws.get(cve);
    const merged = (one: string[], two: string[]) => (two.length === 0 ? one : [...new Set([...one, ...two])].sort());
    const both = held ? { fixed: merged(held.fixed, fixed), reserved: merged(held.reserved, reserved) } : { fixed: merged([], fixed), reserved: merged([], reserved) };
    const first = held && held.from !== from ? undefined : from;
    const key = JSON.stringify([both.fixed, both.reserved, first ?? null]);
    let known = this.fixes.get(key);
    if (!known) this.fixes.set(key, known = first ? { ...both, from: first } : both);
    this.flaws.set(cve, known);
  }

  list(): PackageFix[] {
    const lists = new Map<object, string[]>();
    for (const [cve, fix] of this.flaws) {
      const cves = lists.get(fix);
      if (cves) cves.push(cve);
      else lists.set(fix, [cve]);
    }
    return Array.from(this.fixes.values()).filter((fix) => lists.has(fix)).map((fix) => ({ ...fix, cves: lists.get(fix)! }));
  }
}

type SourceEntry = { kernel: boolean; images: Set<string>; versions: Set<string>; fixes: FixesByFlaw };
type OsvAffected = {
  package?: { name?: string; ecosystem?: string };
  ranges?: Array<{ events?: Array<{ introduced?: string; fixed?: string; last_affected?: string }> }>;
  versions?: string[];
  ecosystem_specific?: { urgency?: string; binaries?: Array<{ binary_name?: string }> };
};
/** SUSE names the packages of an update, each with its own version, under every one of its sources. */
type SuseAffected = { ecosystem_specific?: { binaries?: Array<Record<string, string>> } };
type OsvRecord = { id?: string; withdrawn?: string; upstream?: string[]; affected?: OsvAffected[] };

export const CVE_ID = /^CVE-\d{4}-\d{4,}$/;
const cvesOf = (record: OsvRecord) => (record.upstream ?? []).filter((id) => CVE_ID.test(id));
const fixesOf = (affected: OsvAffected) => (affected.ranges ?? []).flatMap((range) => (range.events ?? []).map((event) => event.fixed)).filter((value): value is string => !!value);

const KERNEL_SOURCE = /^linux(?:-|$)/;
/** Kernels of boards that carry the same image names as the servers'. */
const BOARD_KERNEL = /^linux-(?:riscv|starfive|allwinner)/;
const IMAGE = /^linux-image-(?:unsigned-)?(\d+\.\d+\.\d+)-\d+(?:\.\d+)*-([a-z0-9][a-z0-9-]*)$/;

/** Ubuntu's kernels no server runs were not kept; Debian has one kernel, its packages name it. */
const skipped = (source: string, entry: SourceEntry) => KERNEL_SOURCE.test(source) && entry.kernel && entry.images.size === 0;

const bytes = (text: string) => Buffer.from(text, 'latin1');
const ECOSYSTEM = bytes('"ecosystem"');
const NAME = bytes('"name"');
const VERSIONS = bytes('"versions"');
const BINARIES = bytes('"binaries"');
const PACKAGE = bytes('"package"');
const AFFECTED = bytes('"affected"');
const WITHDRAWN = bytes('"withdrawn"');
const UPSTREAM = bytes('"upstream"');
const IMAGE_NAME = bytes('"linux-image-');

/** The text value that follows a key, in the bytes of a JSON text. */
function valueAfter(content: Buffer, key: number, length: number): string {
  const start = content.indexOf(34, key + length) + 1;
  return content.toString('latin1', start, content.indexOf(34, start));
}

/** Where the object that starts at `from` ends, its closing bracket included. */
function endOfObject(text: string, from: number): number {
  let depth = 0;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      for (i += 1; text[i] !== '"'; i += 1) {
        if (text[i] === '\\') i += 1;
        if (i >= text.length) throw new Error('An advisory is cut');
      }
    } else if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  throw new Error('An advisory is cut');
}

/**
 * The entries of a record for the ecosystems wanted, found in its bytes: most of a record is about releases nobody
 * asked for, and only these entries are parsed.
 */
function* entriesOf<T>(content: Buffer, wantedOf: (ecosystem: string) => T | undefined): Generator<{ wanted: T; start: number; end: number; at: number }> {
  for (let at = content.indexOf(ECOSYSTEM); at >= 0;) {
    const next = content.indexOf(ECOSYSTEM, at + ECOSYSTEM.length);
    const wanted = wantedOf(valueAfter(content, at, ECOSYSTEM.length));
    if (wanted) {
      const start = content.lastIndexOf(123, content.lastIndexOf(PACKAGE, at));
      yield { wanted, at, start, end: next < 0 ? content.length : content.lastIndexOf(123, content.lastIndexOf(PACKAGE, next)) };
    }
    at = next;
  }
}

/** What precedes the entries (the flaws), and whether the record was withdrawn, wherever that is written. */
function headOf(content: Buffer): OsvRecord {
  const head = JSON.parse(`${content.toString('utf8', 0, content.indexOf(AFFECTED)).replace(/,\s*$/, '')}}`) as OsvRecord;
  if (content.indexOf(WITHDRAWN) < 0 && (head.upstream || content.indexOf(UPSTREAM) < 0)) return head;
  const { withdrawn, upstream } = JSON.parse(content.toString('utf8')) as OsvRecord;
  return { ...head, withdrawn, upstream };
}

/** Reads the advisories of the releases asked for, all of one source. `kernels`: the images in use (`6.8.0-generic`), the only kernels of Ubuntu kept with those that replaced them. */
export class DebAdvisoryCollector {
  private readonly releases = new Map<string, { release: LinuxRelease; reserved: boolean; sources: Map<string, SourceEntry> }>();
  /** By release, whether a kernel is kept: the answer is the same for every record. */
  private readonly keptKernels = new Map<string, boolean>();
  private readonly held = new Map<string, Map<string, SourceEntry>>();
  /** Flaws, once per release and package: what the reading brings, for the log and the tests. */
  records = 0;

  constructor(releases: readonly LinuxRelease[], private readonly kernels: ReadonlySet<string>, private readonly onEntry?: (release: string, reserved: boolean, source: string, cve: string, affected: OsvAffected) => void) {
    for (const release of releases) {
      const sources = new Map<string, SourceEntry>();
      this.held.set(release.label, sources);
      this.releases.set(release.ecosystem, { release, reserved: false, sources });
      if (release.reserved) this.releases.set(release.reserved, { release, reserved: true, sources });
    }
  }

  /** Whether a server runs this kernel, or one it replaced. `flavours`: the first word of its flavour is enough. */
  private keepsKernel(release: LinuxRelease, key: string, flavours = false): boolean {
    const asked = `${release.label}|${key}|${flavours}`;
    let kept = this.keptKernels.get(asked);
    if (kept === undefined) {
      const [series, word] = [key.slice(0, key.indexOf('-')), key.slice(key.indexOf('-') + 1)];
      kept = Array.from(this.kernels).some((used) => {
        const flavour = used.slice(used.indexOf('-') + 1);
        const same = flavours && flavour.startsWith(word) ? `${series}-${flavour}` : key;
        return same === used || replacesKernel(release, same, used);
      });
      this.keptKernels.set(asked, kept);
    }
    return kept;
  }

  /**
   * One record of Canonical's archive. Nine tenths of its bytes are lists of versions of releases nobody
   * asked for: the entries wanted are cut out of the bytes before anything is parsed.
   */
  readUbuntu(content: Buffer): void {
    let head: OsvRecord | null = null;
    for (const { wanted, start, end, at } of entriesOf(content, (ecosystem) => this.releases.get(ecosystem))) {
      const text = this.entryText(wanted.release, content, start, end, at);
      if (!text) continue;
      head ??= headOf(content);
      if (head.withdrawn) return;
      const affected = JSON.parse(text.slice(0, endOfObject(text, 0))) as OsvAffected;
      for (const cve of cvesOf(head)) this.keep(wanted, cve, affected);
    }
    if (content.indexOf(ECOSYSTEM) >= 0) this.records += 1;
  }

  /** The text of one entry, without the lists it does not need; null for a kernel no server runs. */
  private entryText(release: LinuxRelease, content: Buffer, start: number, end: number, ecosystem: number): string | null {
    const entry = content.subarray(start, end);
    const after = entry.indexOf(NAME, ecosystem - start);
    const name = valueAfter(entry, after >= 0 && after < ecosystem - start + 200 ? after : entry.indexOf(NAME), NAME.length);
    let kernel = false;
    if (KERNEL_SOURCE.test(name)) {
      if (BOARD_KERNEL.test(name)) return null;
      const image = entry.indexOf(IMAGE_NAME);
      if (image >= 0) {
        kernel = true;
        const key = IMAGE.exec(entry.toString('latin1', image + 1, entry.indexOf(34, image + 1)));
        if (!key || !this.keepsKernel(release, `${key[1]}-${key[2].split('-')[0]}`, true)) return null;
      }
    }
    const cuts: Array<[number, number]> = [];
    for (const list of kernel ? [VERSIONS] : [BINARIES]) {
      const from = entry.indexOf(list);
      if (from < 0) continue;
      const open = entry.indexOf(91, from);
      cuts.push([open + 1, entry.indexOf(93, open)]);
    }
    if (cuts.length === 0) return entry.toString('utf8');
    return `${entry.toString('utf8', 0, cuts[0][0])}${entry.toString('utf8', cuts[0][1])}`;
  }

  readDebian(content: Buffer): void {
    const record = JSON.parse(content.toString('utf8')) as OsvRecord;
    if (record.withdrawn) return;
    this.records += 1;
    // The security tracker's record of a flaw, else the advisory that announced a fix, for a release the tracker left.
    const tracker = /^DEBIAN-CVE-/.test(record.id ?? '');
    if (!tracker && !/^D[SL]A-/.test(record.id ?? '')) return;
    const cves = cvesOf(record);
    for (const affected of record.affected ?? []) {
      const wanted = this.releases.get(affected.package?.ecosystem ?? '');
      if (!wanted || wanted.release.fixedOnly === tracker) continue;
      // Debian judges that these have no effect on security.
      if (affected.ecosystem_specific?.urgency === 'unimportant' && fixesOf(affected).length === 0) continue;
      for (const cve of cves) this.keep(wanted, cve, affected);
    }
  }

  private keep(wanted: { release: LinuxRelease; reserved: boolean; sources: Map<string, SourceEntry> }, cve: string, affected: OsvAffected): void {
    const name = affected.package?.name;
    if (!name) return;
    this.onEntry?.(wanted.release.label, wanted.reserved, name, cve, affected);
    let source = wanted.sources.get(name);
    if (!source) wanted.sources.set(name, source = { kernel: false, images: new Set(), versions: new Set(), fixes: new FixesByFlaw() });
    for (const { binary_name } of affected.ecosystem_specific?.binaries ?? []) {
      const image = IMAGE.exec(binary_name ?? '');
      if (!image) continue;
      source.kernel = true;
      const key = `${image[1]}-${image[2]}`;
      if (this.keepsKernel(wanted.release, key)) source.images.add(key);
    }
    for (const version of affected.versions ?? []) source.versions.add(version);
    const fixes = fixesOf(affected);
    for (const version of fixes) source.versions.add(version);
    source.fixes.add(cve, wanted.reserved ? [] : fixes, wanted.reserved ? fixes : []);
  }

  /** How many sources each release has in the file. */
  sizes(): Map<string, number> {
    return new Map(Array.from(this.held, ([release, sources]) => [release, Array.from(sources).filter(([source, entry]) => !skipped(source, entry)).length]));
  }

  async *results(): AsyncGenerator<PackageAdvisories> {
    const share = new EventLoopShare();
    for (const [release, sources] of this.held) {
      for (const [source, entry] of sources) {
        await share.rest();
        const kernel = entry.kernel || source === 'linux';
        if (skipped(source, entry)) continue;
        yield { release, source, kernel, binaries: [...entry.images].sort(), versions: [...entry.versions].sort(), fixes: entry.fixes.list() };
      }
      sources.clear();
    }
  }
}

/** The flaws Alpine corrected: one record each, with the version of the source that holds the fix, by release. */
export class ApkAdvisoryCollector {
  private readonly held = new Map<string, Map<string, FixesByFlaw>>();
  private readonly byEcosystem = new Map<string, string>();
  records = 0;

  constructor(releases: readonly LinuxRelease[]) {
    for (const release of releases) {
      this.held.set(release.label, new Map());
      this.byEcosystem.set(release.ecosystem, release.label);
    }
  }

  read(content: Buffer): void {
    const record = JSON.parse(content.toString('utf8')) as OsvRecord;
    if (record.withdrawn) return;
    const cves = cvesOf(record);
    if (cves.length === 0) return;
    this.records += 1;
    for (const affected of record.affected ?? []) {
      const label = this.byEcosystem.get(affected.package?.ecosystem ?? '');
      const name = affected.package?.name;
      if (!label || !name) continue;
      const packages = this.held.get(label)!;
      let fixes = packages.get(name);
      if (!fixes) packages.set(name, fixes = new FixesByFlaw());
      const starts = (affected.ranges ?? []).flatMap((range) => (range.events ?? []).map((event) => event.introduced)).filter((value): value is string => !!value);
      const from = starts.length === 1 && starts[0] !== '0' ? starts[0] : undefined;
      for (const cve of cves) fixes.add(cve, fixesOf(affected), [], from);
    }
  }

  sizes(): Map<string, number> {
    return new Map(Array.from(this.held, ([release, packages]) => [release, packages.size]));
  }

  async *results(): AsyncGenerator<PackageAdvisories> {
    const share = new EventLoopShare();
    for (const [release, packages] of this.held) {
      for (const [source, fixes] of packages) {
        await share.rest();
        yield { release, source, kernel: false, binaries: [], versions: [], fixes: fixes.list() };
      }
      packages.clear();
    }
  }
}

const REDHAT = /^Red Hat:(enterprise_linux|rhel_eus|rhel_eus_long_life|enterprise_linux_eus|rhel_aus|rhel_tus|rhel_e4s):(\d+)(?:\.\d+)?(?::|$)/;
const DEBUG = /-debug(?:info|source)(?:-common)?$/;
/**
 * A module, an extension or an edition of SUSE Linux Enterprise, and its service pack. The edition for NVIDIA has
 * packages of its own, and Package Hub is the community's (`SUSE:Package Hub 15 SP6`): neither is read.
 */
const SUSE = /^SUSE:(?!Package Hub|.*NVIDIA)(?:Linux Enterprise (Server for SAP) applications|.+?) (1\d(?: SP\d|\.\d))(-LTSS)?$/i;

type RpmEntry = { fixed: Map<string, string[][]>; reserved: Map<string, string[][]> };

/** The advisories of Red Hat, AlmaLinux and SUSE: they name the packages one by one, each with the version that holds the fix. */
export class RpmAdvisoryCollector {
  /** Release, package, version that holds the fix: the lists of flaws, one per advisory, shared by all its packages. */
  private readonly held = new Map<string, Map<string, RpmEntry>>();
  private readonly byEcosystem = new Map<string, string>();
  /** What each ecosystem of SUSE is for each release: its own, or for the subscribers of LTSS. */
  private readonly suse = new Map<string, Array<{ label: string; reserved: boolean }>>();
  records = 0;

  constructor(private readonly releases: readonly LinuxRelease[]) {
    for (const release of releases) {
      this.held.set(release.label, new Map());
      this.byEcosystem.set(release.ecosystem, release.label);
    }
  }

  read(content: Buffer): void {
    const record = JSON.parse(content.toString('utf8')) as OsvRecord;
    if (record.withdrawn) return;
    const cves = cvesOf(record);
    if (cves.length === 0) return;
    this.records += 1;
    for (const affected of record.affected ?? []) {
      const ecosystem = affected.package?.ecosystem ?? '';
      const name = affected.package?.name;
      if (!name || DEBUG.test(name)) continue;
      const redhat = REDHAT.exec(ecosystem);
      const label = this.byEcosystem.get(redhat ? redhat[2] : ecosystem);
      if (!label) continue;
      for (const version of fixesOf(affected)) this.keep(label, name, version, cves, !!redhat && redhat[1] !== 'enterprise_linux');
    }
  }

  /**
   * One record of SUSE. A service pack is made of modules, one ecosystem each, and a server has some of them: they are
   * read as one, as a package is built once for all. A few updates are of 20 MB: only the entries wanted are parsed.
   */
  readSuse(content: Buffer): void {
    let head: OsvRecord | null = null;
    let cves: string[] = [];
    for (const { wanted, start, end } of entriesOf(content, (ecosystem) => this.suseReleases(ecosystem))) {
      if (!head) {
        head = headOf(content);
        cves = cvesOf(head);
        // A package built again with a corrected compiler names no flaw.
        if (head.withdrawn || cves.length === 0) return;
        this.records += 1;
      }
      const text = content.toString('utf8', start, end);
      const { ecosystem_specific } = JSON.parse(text.slice(0, endOfObject(text, 0))) as SuseAffected;
      for (const binaries of ecosystem_specific?.binaries ?? []) for (const [name, version] of Object.entries(binaries)) {
        if (DEBUG.test(name) || !hasSuseForm(version)) continue;
        for (const { label, reserved } of wanted) this.keep(label, name, version, cves, reserved);
      }
    }
  }

  private suseReleases(ecosystem: string): Array<{ label: string; reserved: boolean }> | undefined {
    let found = this.suse.get(ecosystem);
    if (!found) {
      const [, sap, version, ltss] = SUSE.exec(ecosystem) ?? [];
      // What SLES for SAP receives after the general support is what LTSS gives the others.
      found = this.releases.filter((release) => release.ecosystem === version).map((release) => ({
        label: release.label, reserved: !!ltss || (!!sap && release.reserved !== null && !/ for SAP /.test(release.label)),
      }));
      this.suse.set(ecosystem, found);
    }
    return found.length > 0 ? found : undefined;
  }

  private keep(label: string, name: string, version: string, cves: string[], reserved: boolean): void {
    const packages = this.held.get(label)!;
    let entry = packages.get(name);
    if (!entry) packages.set(name, entry = { fixed: new Map(), reserved: new Map() });
    const list = reserved ? entry.reserved : entry.fixed;
    const flaws = list.get(version);
    // One advisory names a package once per variant, architecture, module and source.
    if (!flaws) list.set(version, [cves]);
    else if (flaws[flaws.length - 1] !== cves) flaws.push(cves);
  }

  sizes(): Map<string, number> {
    return new Map(Array.from(this.held, ([release, packages]) => [release, packages.size]));
  }

  async *results(): AsyncGenerator<PackageAdvisories> {
    const share = new EventLoopShare();
    for (const [release, packages] of this.held) {
      const numbers = new Map<string[], number>();
      const numberOf = (cves: string[]) => {
        let number = numbers.get(cves);
        if (number === undefined) numbers.set(cves, number = numbers.size);
        return number;
      };
      const groups = new Map<string, string[]>();
      for (const [name, entry] of packages) {
        await share.rest();
        const side = (list: Map<string, string[][]>) => Array.from(list, ([version, flaws]) => [version, flaws.map(numberOf).sort((a, b) => a - b)]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1));
        const key = JSON.stringify([side(entry.fixed), side(entry.reserved)]);
        const names = groups.get(key);
        if (names) names.push(name);
        else groups.set(key, [name]);
      }
      for (const names of groups.values()) {
        await share.rest();
        names.sort((a, b) => a.length - b.length || (a < b ? -1 : 1));
        const entry = packages.get(names[0])!;
        const fixes = new FixesByFlaw();
        for (const [version, lists] of entry.fixed) for (const cve of lists.flat()) fixes.add(cve, [version], []);
        for (const [version, lists] of entry.reserved) for (const cve of lists.flat()) fixes.add(cve, [], [version]);
        yield { release, source: names[0], kernel: names.includes('kernel-core') || /^kernel(?:-|$)/.test(names[0]), binaries: names, versions: [], fixes: fixes.list() };
      }
      packages.clear();
    }
  }
}
