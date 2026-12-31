import { EventLoopShare } from '../../common/event-loop-share';
import { ALPINE_EDGE, operatingSystemOf } from '../../inventory/inventory-plan';
import { boundedText, INVENTORY_LIMITS } from '../../inventory/inventory.types';
import { JsonBytes, JsonBytesError } from './json-bytes';
import { linuxReleaseOf } from './linux-releases';
import type { PackageFamily } from './package-version-order';

/**
 * What a list of components (SBOM, CycloneDX in JSON) says of a container: the packages of its Linux
 * distribution, kept one by one to be compared with what it publishes, and the rest by its number.
 * The file is a person's: it is walked in its bytes (`json-bytes.ts`), and only what is kept is ever built.
 */
export type ContainerList = {
  /** The image as the file names it, without its tag; null when it does not. */
  name: string | null;
  /** The tag, or the version the file gives. */
  version: string | null;
  generated_at: string | null;
  /** The system of the container as a server's is named (`Alpine Linux 3.20`), read or not by Kadratis; null when the file does not say. */
  system: string | null;
  /** Name, version, publisher (rpm: who built it decides whether it is the distribution's). */
  packages: ContainerPackage[];
  /** The components not examined, by kind: `npm`, `pypi`, `maven`, or `other` without one; `other_versions`, those past the cap of a package. */
  others: Record<string, number>;
};
export type ContainerPackage = [name: string, version: string, publisher?: string];

export type ContainerListRefusal =
  | 'not_json' | 'not_cyclonedx' | 'spdx' | 'too_large' | 'too_deep' | 'too_many' | 'no_component';

export class ContainerListError extends Error {
  constructor(readonly refusal: ContainerListRefusal) {
    super(refusal);
  }
}

export const CONTAINER_LIST_LIMITS = { bytes: 20 * 1024 * 1024, components: 50_000, nesting: 20, kinds: 50, versions: 20 } as const;
/** The versions of a package past the cap: the list is no longer that of a system (`linux-packages.service.ts`). */
export const OTHER_VERSIONS = 'other_versions';
/** The length of a value that is read: an address, a name, who published it. */
const VALUE_BYTES = 16 * 1024;

/** The systems as the tools write them (Syft, Trivy, Docker Scout, cdxgen), their name here, and how many numbers name a release. */
const SYSTEMS = new Map<string, [name: string, numbers: number]>(Object.entries({
  alpine: ['Alpine Linux', 2], ubuntu: ['Ubuntu', 2], debian: ['Debian', 1], rhel: ['Red Hat Enterprise Linux', 1], redhat: ['Red Hat Enterprise Linux', 1],
  almalinux: ['AlmaLinux', 1], alma: ['AlmaLinux', 1], rocky: ['Rocky Linux', 1], rockylinux: ['Rocky Linux', 1], centos: ['CentOS', 1], ol: ['Oracle Linux', 1], oracle: ['Oracle Linux', 1],
  amzn: ['Amazon Linux', 1], amazon: ['Amazon Linux', 1], fedora: ['Fedora', 1], wolfi: ['Wolfi', 0], chainguard: ['Chainguard', 0], photon: ['Photon OS', 1], arch: ['Arch Linux', 0],
}));
const FAMILIES: readonly string[] = ['deb', 'rpm', 'apk'] satisfies PackageFamily[];
/** What is no software of the container: the container, its system, its files. */
const NOT_SOFTWARE = new Set(['container', 'operating-system', 'file', 'platform', 'device', 'firmware', 'data', 'machine-learning-model', 'cryptographic-asset']);

const FIELDS = ['type', 'name', 'version', 'purl', 'publisher', 'supplier'] as const;
type Component = Partial<Record<(typeof FIELDS)[number], unknown>>;
type Purl = { type: string; namespace: string; name: string; version: string; qualifiers: URLSearchParams };

const text = (value: unknown, max: number) => (typeof value === 'string' ? boundedText(value.replace(/\p{Cs}/gu, ''), max) : null);
const decoded = (value: string) => {
  try { return decodeURIComponent(value); } catch { return value; }
};

/** `pkg:deb/debian/libssl3@3.0.15-1%2Bdeb12u1?arch=amd64&distro=debian-12`. */
function readPurl(value: unknown): Purl | null {
  if (typeof value !== 'string' || value.length > 4000 || !/^pkg:/i.test(value)) return null;
  const [rest, qualifiers = ''] = value.slice(4).split('#')[0].split('?');
  const at = rest.lastIndexOf('@');
  const parts = (at > 0 ? rest.slice(0, at) : rest).split('/').filter(Boolean).map(decoded);
  const type = parts.shift()?.toLowerCase();
  const name = parts.pop();
  if (!type || !name) return null;
  return { type, namespace: parts.join('/').toLowerCase(), name, version: at > 0 ? decoded(rest.slice(at + 1)) : '', qualifiers: new URLSearchParams(qualifiers.replace(/\+/g, '%2B')) };
}

/** A system as a server's is named; one Kadratis has no name for keeps its own. */
function systemOf(name: unknown, version: unknown): string | null {
  const called = text(name, 100);
  if (!called) return null;
  const said = typeof version === 'string' ? version : '';
  const number = /\d+(?:\.\d+)*/.exec(said)?.[0];
  const known = SYSTEMS.get(called.toLowerCase());
  if (known?.[0] === 'Alpine Linux' && ALPINE_EDGE.test(said)) return `${known[0]} edge`;
  if (!known) return operatingSystemOf({ name: called, version: number ?? null, build: null })?.label ?? null;
  return known[1] === 0 || !number ? known[0] : `${known[0]} ${number.split('.').slice(0, known[1]).join('.')}`;
}

/** The release the package itself names (`distro=alpine-3.20.3`); null without a number, as with `bookworm`. */
function releaseOfPackage(purl: Purl): string | null {
  const [, name, version] = /^([a-z][a-z]*)-(\d[\w.]*)/i.exec(purl.qualifiers.get('distro') ?? '') ?? [];
  return name && (SYSTEMS.has(name.toLowerCase()) || /^sles$/i.test(name)) ? systemOf(name, version) : null;
}

/** `docker.io/library/nginx:1.27-alpine@sha256:…`: the image and its tag. */
function imageOf(component: Component): { name: string | null; version: string | null } {
  const whole = text(component.name, INVENTORY_LIMITS.name)?.replace(/@sha256:[0-9a-f]+$/i, '') ?? null;
  const [, name = whole, tag] = /^(.*[^/:]):([\w][\w.-]*)$/.exec(whole ?? '') ?? [];
  const version = text(component.version, INVENTORY_LIMITS.version);
  return { name: name || null, version: tag ?? (version && !/^sha256:/i.test(version) ? version : null) };
}

type Found = { family: PackageFamily; name: string; version: string; namespace: string; release: string | null; publisher: string | null };

/** What is kept of the components while they are read, one at a time. */
class Components {
  private count = 0;
  private readonly seen = new Set<string>();
  private readonly others = new Map<string, number>();
  private readonly found: Found[] = [];
  system: string | null = null;

  /** One more component: refused past the cap, before anything of it is read. */
  open(): void {
    this.count += 1;
    if (this.count > CONTAINER_LIST_LIMITS.components) throw new ContainerListError('too_many');
  }

  add(component: Component): void {
    if (component.type === 'operating-system') this.system ??= systemOf(component.name, component.version);
    if (typeof component.type === 'string' && NOT_SOFTWARE.has(component.type)) return;
    const purl = readPurl(component.purl);
    // Without an address, a component says what it is by its version alone: a lock file or a folder has none.
    if (!purl && !text(component.version, 100)) return;
    const key = purl ? String(component.purl) : JSON.stringify([component.name, component.version]);
    if (this.seen.has(key)) return;
    this.seen.add(key);
    if (!purl || !FAMILIES.includes(purl.type)) return this.other(purl && /^[a-z][a-z0-9.+-]{0,30}$/.test(purl.type) ? purl.type : 'other');
    const family = purl.type as PackageFamily;
    // The names apk gives to a set of packages asked for together are no packages.
    if (family === 'apk' && purl.name.startsWith('.')) return;
    const epoch = purl.qualifiers.get('epoch') ?? '';
    const publisher = component.supplier && typeof component.supplier === 'object' ? (component.supplier as { name?: unknown }).name : null;
    this.found.push({
      family, name: purl.name, namespace: purl.namespace, release: releaseOfPackage(purl),
      version: /^[1-9]\d*$/.test(epoch) && !/^\d+:/.test(purl.version) ? `${epoch}:${purl.version}` : purl.version,
      publisher: family === 'rpm' ? text(component.publisher, INVENTORY_LIMITS.publisher) ?? text(publisher, INVENTORY_LIMITS.publisher) : null,
    });
  }

  private other(kind: string): void {
    this.others.set(kind, (this.others.get(kind) ?? 0) + 1);
  }

  result(): Pick<ContainerList, 'system' | 'packages' | 'others'> {
    // The file does not name its system: its packages do, all the same one.
    const named = new Set(this.found.map(({ release }) => release));
    const system = this.system ?? (named.size === 1 ? [...named][0] : null);
    const read = linuxReleaseOf(system);
    const packages = new Map<string, ContainerPackage>();
    const versions = new Map<string, number>();
    let left = 0;
    for (const { family, name, version, namespace, release, publisher } of this.found) {
      const built = SYSTEMS.get(namespace);
      // A package of another system, or that no system could have written, is not compared with this one's.
      if ((read && family !== read.family) || (system && release && release !== system) || (system && built && !system.startsWith(built[0]))
        || !printable(name, INVENTORY_LIMITS.name) || !printable(version, INVENTORY_LIMITS.version)) this.other(family);
      else if (!packages.has(`${name}|${version}`)) {
        // A system holds a package once, a kernel a few times: past that, the file is no image's and the rest is not compared.
        const held = (versions.get(name) ?? 0) + 1;
        versions.set(name, held);
        if (held > CONTAINER_LIST_LIMITS.versions) left += 1;
        else packages.set(`${name}|${version}`, publisher ? [name, version, publisher] : [name, version]);
      }
    }
    if (packages.size === 0 && this.others.size === 0) throw new ContainerListError('no_component');
    return {
      system,
      packages: Array.from(packages.values()).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : 1)),
      others: { ...(left > 0 ? { [OTHER_VERSIONS]: left } : {}), ...Object.fromEntries(mostFirst(this.others)) },
    };
  }
}

async function readComponents(json: JsonBytes, into: Components, level: number): Promise<void> {
  if (level > CONTAINER_LIST_LIMITS.nesting) throw new ContainerListError('too_deep');
  for await (const _ of json.items()) {
    into.open();
    const component: Component = {};
    if (json.startsWith('{')) {
      for await (const key of json.entries()) {
        if (key === 'components' && json.startsWith('[')) await readComponents(json, into, level + 1);
        else if ((FIELDS as readonly string[]).includes(key)) component[key as keyof Component] = await json.value(VALUE_BYTES);
        else await json.skip();
      }
      into.add(component);
    } else await json.skip();
  }
}

/** Reads the file, or throws a `ContainerListError` that says why it is refused. */
export async function readContainerList(bytes: Buffer): Promise<ContainerList> {
  if (bytes.length > CONTAINER_LIST_LIMITS.bytes) throw new ContainerListError('too_large');
  const json = new JsonBytes(bytes, new EventLoopShare());
  const components = new Components();
  const said: Record<string, unknown> = {};
  const container: Component = {};
  let timestamp: unknown = null;
  try {
    if (!json.startsWith('{')) throw new ContainerListError(json.startsWith('[') ? 'not_cyclonedx' : 'not_json');
    for await (const key of json.entries()) {
      if (key === 'components' && json.startsWith('[')) await readComponents(json, components, 1);
      else if (key === 'metadata' && json.startsWith('{')) {
        for await (const inner of json.entries()) {
          if (inner === 'timestamp') timestamp = await json.value(VALUE_BYTES);
          else if (inner === 'component' && json.startsWith('{')) {
            for await (const field of json.entries()) {
              if (field === 'type' || field === 'name' || field === 'version') container[field] = await json.value(VALUE_BYTES);
              else await json.skip();
            }
          } else await json.skip();
        }
      } else if (['bomFormat', 'spdxVersion', 'SPDXID', '@context'].includes(key)) said[key] = (await json.value(VALUE_BYTES)) ?? true;
      else await json.skip();
    }
    json.end();
  } catch (error) {
    if (error instanceof JsonBytesError) throw new ContainerListError(error.reason);
    throw error;
  }
  if (said.bomFormat !== 'CycloneDX') throw new ContainerListError(said.spdxVersion || said.SPDXID || said['@context'] ? 'spdx' : 'not_cyclonedx');
  if (container.type === 'operating-system') components.system ??= systemOf(container.name, container.version);
  const generated = typeof timestamp === 'string' ? new Date(timestamp) : null;
  return {
    ...imageOf(container),
    generated_at: generated && generated.getUTCFullYear() >= 2000 && generated.getUTCFullYear() < 2100 ? generated.toISOString() : null,
    ...components.result(),
  };
}

const printable = (value: string, max: number) => value.length <= max && /^[\x21-\x7e]+$/.test(value);

/** The kinds with the most components, the last ones together when there are too many to name. */
function mostFirst(counts: ReadonlyMap<string, number>): Array<[string, number]> {
  const all = Array.from(counts).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const kept = all.filter(([kind], at) => kind !== 'other' && at < CONTAINER_LIST_LIMITS.kinds);
  const rest = all.reduce((sum, [, count]) => sum + count, 0) - kept.reduce((sum, [, count]) => sum + count, 0);
  return rest > 0 ? [...kept, ['other', rest]] : kept;
}
