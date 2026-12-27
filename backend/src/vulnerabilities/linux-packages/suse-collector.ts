import { DEBUG, cvesOf, entriesOf, headOf, RpmAdvisoryCollector, type PackageAdvisories, type RpmEntry } from './advisory-collector';
import { hasSuseForm, type LinuxRelease } from './linux-releases';

/**
 * A module, an extension or an edition of SUSE Linux Enterprise, its service pack, and the paid support of it. The
 * edition for NVIDIA has packages of its own, Package Hub is the community's (`SUSE:Package Hub 15 SP6`), and the
 * tools of SUSE Manager are not the system's: none is read.
 */
const PRODUCT = /^SUSE:(?!Package Hub|Manager|.*NVIDIA)(?:Linux Enterprise (Server for SAP) applications|.+?) (1[56](?: SP\d|\.\d)?)(-[A-Z]+)?$/i;
/** `15 SP7` is 157, `16.0` is 160: the service packs of one version follow one another. */
const packOf = (version: string): number => Number(version.slice(0, 2)) * 10 + Number(version.slice(2).replace(/\D+/, '') || 0);
const majorOf = (pack: number): number => Math.floor(pack / 10);
/** The live patches of a kernel are packages of their own, of no use to the next service pack. */
const LIVE_PATCH = /^kernel-livepatch-\d/;
const BINARIES = Buffer.from('"binaries":');

/** `upgraded`: a release that is read came after it. */
type Product = { pack: number; upgraded: boolean; own: Array<{ label: string; reserved: boolean }> };

/**
 * The advisories of SUSE. A service pack is made of modules, one ecosystem each, and a server has some of them: they
 * are read as one, as a package is built once for all. The updates of the service packs before a release are kept too:
 * a server that was upgraded may have packages of theirs, whose fix this release, which began with it, never names.
 */
export class SuseAdvisoryCollector extends RpmAdvisoryCollector {
  private readonly products = new Map<string, Product | null>();
  private readonly packs: ReadonlyMap<string, number>;
  /** Version of the system, package, version that holds the fix: the lists of flaws, each with the first service pack that had it. */
  private readonly before = new Map<number, Map<string, Map<string, Array<{ cves: string[]; pack: number }>>>>();

  constructor(private readonly releases: readonly LinuxRelease[]) {
    super(releases);
    this.packs = new Map(releases.map(({ label, ecosystem }) => [label, packOf(ecosystem)]));
  }

  /** One record. An update names all its packages under each of its sources, and a few are of 20 MB: each list is parsed once. */
  read(content: Buffer): void {
    let cves: string[] | null = null;
    const last = new Map<Product, Buffer>();
    for (const { wanted, start, end } of entriesOf(content, (ecosystem) => this.productOf(ecosystem) ?? undefined)) {
      if (!cves) {
        const head = headOf(content);
        cves = cvesOf(head);
        // A package built again with a corrected compiler names no flaw.
        if (head.withdrawn || cves.length === 0) return;
        this.records += 1;
      }
      const at = content.indexOf(BINARIES, start);
      if (at < 0 || at > end) continue;
      const list = content.subarray(at + BINARIES.length, content.indexOf(93, at) + 1);
      if (last.get(wanted)?.equals(list)) continue;
      last.set(wanted, list);
      for (const binaries of JSON.parse(list.toString('utf8')) as Array<Record<string, string>>) {
        for (const [name, version] of Object.entries(binaries)) if (!DEBUG.test(name) && hasSuseForm(version)) this.keepOne(wanted, name, version, cves);
      }
    }
  }

  private productOf(ecosystem: string): Product | null {
    let product = this.products.get(ecosystem);
    if (product === undefined) {
      const [, sap, version, support] = PRODUCT.exec(ecosystem) ?? [];
      product = version ? {
        pack: packOf(version),
        upgraded: [...this.packs.values()].some((pack) => pack > packOf(version) && majorOf(pack) === majorOf(packOf(version))),
        // What SLES for SAP receives after the general support is what LTSS gives the others.
        own: this.releases.filter((release) => release.ecosystem === version)
          .map((release) => ({ label: release.label, reserved: !!support || (!!sap && release.reserved !== null) })),
      } : null;
      this.products.set(ecosystem, product);
    }
    return product;
  }

  private keepOne({ pack, own, upgraded }: Product, name: string, version: string, cves: string[]): void {
    for (const { label, reserved } of own) this.keep(label, name, version, cves, reserved);
    if (!upgraded || LIVE_PATCH.test(name)) return;
    let packages = this.before.get(majorOf(pack));
    if (!packages) this.before.set(majorOf(pack), packages = new Map());
    let versions = packages.get(name);
    if (!versions) packages.set(name, versions = new Map());
    const lists = versions.get(version);
    const held = lists?.[lists.length - 1];
    if (!lists) versions.set(version, [{ cves, pack }]);
    else if (held!.cves !== cves) lists.push({ cves, pack });
    else held!.pack = Math.min(held!.pack, pack);
  }

  protected earlier(release: string, name: string, entry: RpmEntry): ReadonlyMap<string, string[]> | null {
    const pack = this.packs.get(release)!;
    const versions = this.before.get(majorOf(pack))?.get(name);
    if (!versions) return null;
    const own = new Set([...entry.fixed.values(), ...entry.reserved.values()].flat(2));
    const found = new Map<string, string[]>();
    for (const [version, lists] of versions) for (const { cves, pack: first } of lists) {
      if (first < pack) for (const cve of cves) {
        if (own.has(cve)) continue;
        const fixed = found.get(cve);
        if (!fixed) found.set(cve, [version]);
        else if (!fixed.includes(version)) fixed.push(version);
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
    yield* super.results();
  }
}
