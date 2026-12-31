/** Lists of components written as Syft and Trivy write theirs, for the specs of the reading, of the judgement and of the routes. */

type Package = [name: string, version: string, more?: { epoch?: string; publisher?: string; source?: string }];
export type Container = { image: string; tag?: string; system: [id: string, version: string] | null; type: 'deb' | 'rpm' | 'apk'; packages: Package[]; npm?: Array<[string, string]>; at?: string };

const purl = (c: Container, [name, version, more]: Package, extra: string[] = []) => `pkg:${c.type}/${c.system?.[0] ?? 'debian'}/${encodeURIComponent(name)}@${encodeURIComponent(version)}?${[
  'arch=x86_64', ...(c.system ? [`distro=${c.system.join('-')}`] : []), ...(more?.epoch ? [`epoch=${more.epoch}`] : []), ...extra].join('&')}`;
const npm = (c: Container) => (c.npm ?? []).map(([name, version]) => ({ type: 'library', 'bom-ref': `${name}@${version}`, name, version, purl: `pkg:npm/${name.replace(/^@/, '%40')}@${version}` }));

/** Syft: the system beside the packages, the files of the image after them. */
export const syftFile = (c: Container) => ({
  $schema: 'http://cyclonedx.org/schema/bom-1.6.schema.json', bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
  metadata: { timestamp: c.at ?? '2026-12-20T08:00:00+01:00', tools: { components: [{ type: 'application', name: 'syft', version: '1.38.0' }] }, component: { type: 'container', name: `${c.image}${c.tag ? `:${c.tag}` : ''}`, version: 'sha256:0a1b' } },
  components: [
    ...c.packages.map((one) => ({ 'bom-ref': `${purl(c, one)}&package-id=1`, type: 'library', publisher: one[2]?.publisher, name: one[0], version: one[1], cpe: 'cpe:2.3:a:x:x:1:*:*:*:*:*:*:*', purl: purl(c, one, one[2]?.source ? [`upstream=${one[2].source}`] : []) })),
    ...npm(c),
    ...(c.system ? [{ type: 'operating-system', name: c.system[0], version: c.system[1], swid: { name: c.system[0] } }] : []),
    { type: 'file', name: '/etc/os-release', hashes: [] },
  ],
});

/** Trivy: the epoch apart, the publisher under `supplier`, and a lock file beside its packages. */
export const trivyFile = (c: Container) => ({
  bomFormat: 'CycloneDX', specVersion: '1.6', version: 1,
  metadata: { timestamp: c.at ?? '2026-12-20T07:00:00Z', component: { type: 'container', name: `${c.image}${c.tag ? `:${c.tag}` : ''}`, purl: `pkg:oci/${c.image}@sha256%3A0a1b` } },
  components: [
    ...(c.system ? [{ type: 'operating-system', name: c.system[0], version: c.system[1], properties: [{ name: 'aquasecurity:trivy:Class', value: 'os-pkgs' }] }] : []),
    ...c.packages.map((one) => ({ type: 'library', supplier: one[2]?.publisher ? { name: one[2].publisher } : undefined, name: one[0], version: one[1], purl: purl(c, one) })),
    { type: 'application', name: 'app/package-lock.json', properties: [{ name: 'aquasecurity:trivy:Type', value: 'npm' }] },
    ...npm(c),
  ],
});

export const fileOf = (content: unknown): Buffer => Buffer.from(JSON.stringify(content));
