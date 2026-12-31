import { DEBUG, cvesOf, entriesOf, headOf, RpmAdvisoryCollector, type BuildFixes, type PackageAdvisories, type RpmEntry } from './advisory-collector';
import { hasSuseForm, type LinuxRelease } from './linux-releases';
import { compareRpmVersions } from './package-version-order';

/**
 * A module, an extension or an edition of SUSE Linux Enterprise, its service pack, and the paid support of it. The
 * edition for NVIDIA has packages of its own, and Package Hub is the community's (`SUSE:Package Hub 15 SP6`). What SLES
 * for SAP and the installer receive after the general support is what LTSS gives the others.
 */
const PRODUCT = /^SUSE:(?!Package Hub|Manager|.*NVIDIA)(?:Linux Enterprise (Server for SAP applications|Installer Updates)|.+?) (1[56](?: SP\d|\.\d)?)(-[A-Z]+)?$/i;
/** What SUSE Manager and Multi-Linux Manager install on the servers they manage (`venv-salt-minion`): for a version of the system, whatever its service pack. */
const TOOLS = /^SUSE:(?:Manager Client Tools |Multi Linux Manager Tools SLE-)(15)$/;
/** Products of 16 and for Red Hat's systems: nothing of theirs can be on a server of 15. `doc/architecture.md` lists the products that are not read. */
const ELSEWHERE = /\b(?:EL|RES)-\d|\bRHEL|\bSLFO|\bMicro(?: Extras)? 6|\b16(?:\.\d| SP\d|$)/;
/** The row of the packages which products that are not read alone name. */
const NOT_READ = 'products not read';
/** `15 SP7` is 157, `16.0` is 160: the service packs of one version follow one another. */
const packOf = (version: string): number => Number(version.slice(0, 2)) * 10 + Number(version.slice(2).replace(/\D+/, '') || 0);
const majorOf = (pack: number): number => Math.floor(pack / 10);
/** The live patches of a kernel are packages of their own, of no use to the next service pack. */
const LIVE_PATCH = /^kernel-livepatch-\d/;
const BINARIES = Buffer.from('"binaries":');

/** `major`: `15` is 15. `upgraded`: a release that is read came after it. The tools of a manager have the pack 0: they are for each of them. */
type Product = { major: number; pack: number; upgraded: boolean; own: Array<{ label: string; reserved: boolean }> };
const FOR_ALL = 0;
const UNREAD: Product = { major: 0, pack: 0, upgraded: false, own: [] };

/**
 * The advisories of SUSE. A service pack is made of modules, one ecosystem each, and a server has some of them: they
 * are read as one, as a package is built once for all. The updates of the service packs before a release are kept too:
 * a server that was upgraded may have packages of theirs, whose fix this release, which began with it, never names.
 * A product that is not read gives the names of its packages, with their last fix: nothing else is known of them.
 */
export class SuseAdvisoryCollector extends RpmAdvisoryCollector {
  private readonly products = new Map<string, Product | null>();
  private readonly packs: ReadonlyMap<string, number>;
  /** Version of the system, package, version that holds the fix: the lists of flaws, each with the first service pack that had it. */
  private readonly before = new Map<number, Map<string, Map<string, Array<{ cves: string[]; pack: number }>>>>();
  /** Package of a product that is not read: the last version that corrects a flaw. */
  private readonly unread = new Map<string, string>();

  constructor(private readonly releases: readonly LinuxRelease[]) {
    super(releases);
    this.packs = new Map(releases.map(({ label, ecosystem }) => [label, packOf(ecosystem)]));
  }

  /** One record. An update names all its packages under each of its sources, and a few are of 20 MB: each list is parsed once. */
  read(content: Buffer): void {
    let cves: string[] | null = null;
    let counted = false;
    const last = new Map<Product, Buffer>();
    for (const { wanted, start, end } of entriesOf(content, (ecosystem) => this.productOf(ecosystem) ?? undefined)) {
      if (!cves) {
        const head = headOf(content);
        cves = cvesOf(head);
        // A package built again with a corrected compiler names no flaw.
        if (head.withdrawn || cves.length === 0) return;
      }
      if (!counted && wanted !== UNREAD) {
        counted = true;
        this.records += 1;
      }
      const at = content.indexOf(BINARIES, start);
      if (at < 0 || at > end) continue;
      const list = content.subarray(at + BINARIES.length, content.indexOf(93, at) + 1);
      if (last.get(wanted)?.equals(list)) continue;
      last.set(wanted, list);
      for (const binaries of JSON.parse(list.toString('utf8')) as Array<Record<string, string>>) {
        for (const [name, version] of Object.entries(binaries)) {
          if (DEBUG.test(name)) continue;
          if (wanted === UNREAD) this.keepLast(name, version);
          else if (hasSuseForm(version)) this.keepOne(wanted, name, version, cves);
        }
      }
    }
  }

  private keepLast(name: string, version: string): void {
    const last = this.unread.get(name);
    if (last === undefined || (last !== version && (compareRpmVersions(version, last) ?? 0) > 0)) this.unread.set(name, version);
  }

  private productOf(ecosystem: string): Product | null {
    let product = this.products.get(ecosystem);
    if (product === undefined) {
      const [, late, version, support] = PRODUCT.exec(ecosystem) ?? [];
      const [, tools] = TOOLS.exec(ecosystem) ?? [];
      if (tools) product = { major: Number(tools), pack: FOR_ALL, upgraded: true, own: [] };
      else if (version) product = {
        major: majorOf(packOf(version)),
        pack: packOf(version),
        upgraded: [...this.packs.values()].some((pack) => pack > packOf(version) && majorOf(pack) === majorOf(packOf(version))),
        own: this.releases.filter((release) => release.ecosystem === version)
          .map((release) => ({ label: release.label, reserved: !!support || (!!late && release.reserved !== null) })),
      };
      else product = ELSEWHERE.test(ecosystem) ? null : UNREAD;
      this.products.set(ecosystem, product);
    }
    return product;
  }

  private keepOne({ major, pack, own, upgraded }: Product, name: string, version: string, cves: string[]): void {
    for (const { label, reserved } of own) this.keep(label, name, version, cves, reserved);
    if (!upgraded || LIVE_PATCH.test(name)) return;
    let packages = this.before.get(major);
    if (!packages) this.before.set(major, packages = new Map());
    let versions = packages.get(name);
    if (!versions) packages.set(name, versions = new Map());
    const lists = versions.get(version);
    const held = lists?.[lists.length - 1];
    if (!lists) versions.set(version, [{ cves, pack }]);
    else if (held!.cves !== cves) lists.push({ cves, pack });
    else held!.pack = Math.min(held!.pack, pack);
  }

  protected earlier(release: string, name: string, entry: RpmEntry): BuildFixes | null {
    const pack = this.packs.get(release)!;
    const versions = this.before.get(majorOf(pack))?.get(name);
    if (!versions) return null;
    const own = new Map<string, { fixed: string[]; reserved: string[] }>();
    for (const kind of ['fixed', 'reserved'] as const) for (const [version, flaws] of entry[kind]) for (const cve of flaws.flat()) {
      const one = own.get(cve);
      if (!one) own.set(cve, { fixed: [], reserved: [], [kind]: [version] });
      else if (!one.fixed.includes(version)) one[kind].push(version);
    }
    const found = new Map<string, { fixed: string[]; reserved: string[]; apart: boolean }>();
    for (const [version, lists] of versions) for (const { cves, pack: first } of lists) {
      const apart = first === FOR_ALL;
      if (first < pack) for (const cve of cves) {
        // A tool of a manager that a module has too, built apart: each build answers to its own fix.
        const mine = own.get(cve);
        if (mine && !apart) continue;
        const one = found.get(cve);
        if (!one) found.set(cve, { fixed: [...new Set([...mine?.fixed ?? [], ...mine?.reserved ?? [], version])], reserved: mine?.reserved ?? [], apart });
        else {
          if (!one.fixed.includes(version)) one.fixed.push(version);
          one.apart ||= apart;
        }
      }
    }
    return found.size > 0 ? found : null;
  }

  /** The packages this release no longer has, and a server may still have, count with its own. */
  sizes(): Map<string, number> {
    for (const [label, pack] of this.packs) {
      for (const [name, versions] of this.before.get(majorOf(pack)) ?? []) {
        if ([...versions.values()].some((lists) => lists.some((list) => list.pack < pack))) this.entryOf(label, name);
      }
    }
    return super.sizes();
  }

  async *results(): AsyncGenerator<PackageAdvisories> {
    this.sizes();
    const others = Array.from(this.held, ([release, packages]) => ({ release, named: [...this.unread].filter(([name]) => !packages.has(name)) }));
    yield* super.results();
    for (const { release, named } of others) {
      if (named.length > 0) yield { release, source: NOT_READ, kernel: false, binaries: named.map(([name]) => name), versions: named.map(([, last]) => last), fixes: [] };
    }
  }
}
