import { crc32, gzipSync } from 'node:zlib';
import { ApkAdvisoryCollector, DebAdvisoryCollector, RpmAdvisoryCollector, type PackageAdvisories } from '../advisory-collector';
import { SuseAdvisoryCollector } from '../suse-collector';
import { linuxReleaseOf, type LinuxRelease } from '../linux-releases';

/** Records written as the distributions write theirs, for the specs of the reading and of the judgement. */

export const release = (label: string): LinuxRelease => linuxReleaseOf(label.replace(' for SAP Applications', ''), label)!;

export type Affected = { name: string; ecosystem: string; fixed?: string | string[]; from?: string; versions?: string[]; binaries?: string[]; urgency?: string };
const osv = (affected: Affected[]) => affected.map(({ name, ecosystem, fixed, from, versions, binaries, urgency }) => ({
  package: { ecosystem, name, purl: `pkg:${name}` },
  ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: from ?? '0' }, ...[fixed ?? []].flat().map((version) => ({ fixed: version }))] }],
  versions: versions ?? [],
  ecosystem_specific: { ...(urgency ? { urgency } : {}), ...(binaries ? { binaries: binaries.map((binary_name) => ({ binary_name, binary_version: '1' })) } : {}) },
}));
/** Canonical's records are indented. */
export const ubuntuRecord = (cve: string, affected: Affected[], more = {}) =>
  Buffer.from(JSON.stringify({ schema_version: '1.7.0', id: `UBUNTU-${cve}`, details: 'With "quotes", a { and an é', upstream: [cve], ...more, affected: osv(affected) }, null, 2));
export const record = (id: string, cves: string[], affected: Affected[], more = {}) => Buffer.from(JSON.stringify({ id, upstream: cves, ...more, affected: osv(affected) }));

export async function collected(source: AsyncIterable<PackageAdvisories>): Promise<PackageAdvisories[]> {
  const rows: PackageAdvisories[] = [];
  for await (const row of source) rows.push(row);
  return rows;
}
export async function debian(labels: string[], records: Buffer[]) {
  const collector = new DebAdvisoryCollector(labels.map(release), new Set());
  for (const one of records) collector.readDebian(one);
  return collected(collector.results());
}
export async function ubuntu(labels: string[], kernels: string[], records: Buffer[]) {
  const collector = new DebAdvisoryCollector(labels.map(release), new Set(kernels));
  for (const one of records) collector.readUbuntu(one);
  return collected(collector.results());
}
export async function rpm(labels: string[], records: Buffer[]) {
  const collector = new RpmAdvisoryCollector(labels.map(release));
  for (const one of records) collector.read(one);
  return collected(collector.results());
}
/** SUSE names every package of an update, with its version, under each of its sources. */
export const suseRecord = (id: string, cves: string[], ecosystems: string[], packages: Array<Record<string, string>>, more = {}) => Buffer.from(JSON.stringify({
  id, summary: 'Security update', upstream: cves, related: cves, ...more,
  affected: ecosystems.map((ecosystem) => ({
    package: { ecosystem, name: 'source', purl: 'pkg:rpm/suse/source' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: Object.values(packages[0] ?? {})[0] }] }],
    ecosystem_specific: { binaries: packages },
  })),
}));
export async function suse(labels: string[], records: Buffer[]) {
  const collector = new SuseAdvisoryCollector(labels.map(release));
  for (const one of records) collector.read(one);
  return collected(collector.results());
}
export async function apk(labels: string[], records: Buffer[]) {
  const collector = new ApkAdvisoryCollector(labels.map(release));
  for (const one of records) collector.read(one);
  return collected(collector.results());
}

/** The files as the distributions pack them, without compressing: what reads them is the system's `unxz` and the zip reader of the application. */
const le32 = (value: number) => { const bytes = Buffer.alloc(4); bytes.writeUInt32LE(value >>> 0); return bytes; };
const pad = (length: number) => Buffer.alloc((4 - (length % 4)) % 4);
const varint = (value: number): Buffer => {
  const bytes: number[] = [];
  for (; value >= 0x80; value = Math.floor(value / 128)) bytes.push((value % 128) | 0x80);
  return Buffer.from([...bytes, value]);
};
export function xz(content: Buffer): Buffer {
  const flags = Buffer.from([0, 1]);
  const blockHead = Buffer.from([2, 0, 0x21, 1, 0x16, 0, 0, 0]);
  const chunks: Buffer[] = [];
  for (let at = 0; at < content.length; at += 0xffff) {
    const part = content.subarray(at, at + 0xffff);
    chunks.push(Buffer.from([at === 0 ? 1 : 2, (part.length - 1) >> 8, (part.length - 1) & 0xff]), part);
  }
  const data = Buffer.concat([...chunks, Buffer.from([0])]);
  const block = Buffer.concat([blockHead, le32(crc32(blockHead)), data]);
  const records = Buffer.concat([Buffer.from([0, 1]), varint(block.length + 4), varint(content.length)]);
  const index = Buffer.concat([records, pad(records.length)]);
  const size = Buffer.concat([le32((index.length + 4) / 4 - 1), flags]);
  return Buffer.concat([
    Buffer.from([0xfd, 0x37, 0x7a, 0x58, 0x5a, 0]), flags, le32(crc32(flags)), block, pad(block.length), le32(crc32(content)),
    index, le32(crc32(index)), le32(crc32(size)), size, Buffer.from('YZ'),
  ]);
}
export function zip(files: Buffer[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  files.forEach((content, at) => {
    const name = Buffer.from(`${at}.json`);
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt32LE(crc32(content), 10);
    head.writeUInt32LE(content.length, 14);
    head.writeUInt32LE(content.length, 18);
    head.writeUInt16LE(name.length, 22);
    const place = Buffer.alloc(14);
    place.writeUInt32LE(offset, 10);
    parts.push(Buffer.from('PK\x03\x04'), head, name, content);
    directory.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, place, name);
    offset += 30 + name.length + content.length;
  });
  const listing = Buffer.concat(directory);
  const end = Buffer.alloc(18);
  end.writeUInt16LE(files.length, 4);
  end.writeUInt16LE(files.length, 6);
  end.writeUInt32LE(listing.length, 8);
  end.writeUInt32LE(offset, 12);
  return Buffer.concat([...parts, listing, Buffer.from('PK\x05\x06'), end]);
}
export function tarXz(files: Buffer[]): Buffer {
  return xz(Buffer.concat([...files.map((content, at) => tarEntry(`osv/cve/${at}.json`, content)), Buffer.alloc(1024)]));
}
export function tarEntry(name: string, content: Buffer | string): Buffer {
  const bytes = Buffer.from(content);
  const head = Buffer.alloc(512);
  head.write(name, 0);
  head.write(bytes.length.toString(8).padStart(11, '0'), 124);
  head.write('0', 156);
  head.write('ustar', 257);
  return Buffer.concat([head, bytes, Buffer.alloc((512 - (bytes.length % 512)) % 512)]);
}

/** `Packages`: [package, its version, `source (version)` when it is another's]. */
export const packageList = (packages: Array<[string, string, string?]>): Buffer =>
  xz(Buffer.from(packages.map(([name, version, source]) => `Package: ${name}\n${source ? `Source: ${source}\n` : ''}Version: ${version}\n`).join('\n')));

/** `APKINDEX.tar.gz`: [package, its version, its source], after the signature, which is a gzip file of its own. */
export const apkIndex = (packages: Array<[string, string, string?]>): Buffer => Buffer.concat([
  gzipSync(tarEntry('.SIGN.RSA.alpine-devel@lists.alpinelinux.org-6165ee59.rsa.pub', 'signature')),
  gzipSync(Buffer.concat([tarEntry('DESCRIPTION', 'v3.20.0'), tarEntry('APKINDEX', packages.map(([name, version, source]) => `C:Q1=\nP:${name}\nV:${version}\nA:x86_64\np:so:lib${name}.so.1=1\n${source ? `o:${source}\n` : ''}`).join('\n')), Buffer.alloc(1024)])),
]);
