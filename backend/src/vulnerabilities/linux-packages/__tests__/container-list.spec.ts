import * as assert from 'node:assert/strict';
import { CONTAINER_LIST_LIMITS, ContainerListError, readContainerList } from '../container-list';
import { linuxReleaseOf } from '../linux-releases';
import { fileOf, syftFile, trivyFile, type Container } from './container-list.fixtures';

// What is kept of a list of components (CycloneDX) a person puts on an application: the packages of the
// system, the rest by its number, and nothing that would hold the server.

const alpine: Container = {
  image: 'docker.io/library/nginx', tag: '1.27-alpine', system: ['alpine', '3.20.3'], type: 'apk',
  packages: [['musl', '1.2.5-r0'], ['libssl3', '3.3.2-r0', { source: 'openssl' }], ['.nginx-rundeps', '20241203.120000'], ['libstdc++', '13.2.1_git20240309-r0']],
  npm: [['express', '4.18.2'], ['@types/node', '24.0.0'], ['express', '4.18.2']],
};
const refused = (content: Buffer | unknown, refusal: string) => assert.rejects(readContainerList(Buffer.isBuffer(content) ? content : fileOf(content)), (error: unknown) => error instanceof ContainerListError && error.refusal === refusal, refusal);
const bom = (components: unknown[], more = {}) => ({ bomFormat: 'CycloneDX', specVersion: '1.5', ...more, components });

async function main() {
  // ---- the two tools say the same
  const expected = { name: 'docker.io/library/nginx', version: '1.27-alpine', generated_at: '2026-12-20T07:00:00.000Z', system: 'Alpine Linux 3.20', others: { npm: 2 },
    packages: [['libssl3', '3.3.2-r0'], ['libstdc++', '13.2.1_git20240309-r0'], ['musl', '1.2.5-r0']] };
  assert.deepEqual(await readContainerList(fileOf(syftFile(alpine))), expected);
  assert.deepEqual(await readContainerList(fileOf(trivyFile(alpine))), expected);

  // ---- names, epochs and publishers
  const ubi = await readContainerList(fileOf(trivyFile({ image: 'registry.example.com:5000/app/api', system: ['redhat', '9.4'], type: 'rpm', packages: [['openssl-libs', '3.0.7-27.el9', { epoch: '1', publisher: 'Red Hat, Inc.' }], ['bash', '5.1.8-9.el9', { epoch: '0' }]] })));
  assert.deepEqual([ubi.name, ubi.version, ubi.system, ubi.packages], ['registry.example.com:5000/app/api', null, 'Red Hat Enterprise Linux 9', [['bash', '5.1.8-9.el9'], ['openssl-libs', '1:3.0.7-27.el9', 'Red Hat, Inc.']]]);
  const debian = await readContainerList(fileOf(syftFile({ image: 'postgres', tag: '16', system: ['debian', '12'], type: 'deb', packages: [['libssl3', '3.0.15-1~deb12u1'], ['login', '1:4.13+dfsg1-1+b1']] })));
  assert.deepEqual([debian.system, debian.packages], ['Debian 12', [['libssl3', '3.0.15-1~deb12u1'], ['login', '1:4.13+dfsg1-1+b1']]]);

  // ---- the system: said by the packages, by nothing, or one Kadratis does not read
  const component = (address: string, more = {}) => ({ type: 'library', name: 'x', version: '1', purl: address, ...more });
  assert.equal((await readContainerList(fileOf(bom([component('pkg:deb/ubuntu/bash@5.2.21-2ubuntu4?distro=ubuntu-24.04')])))).system, 'Ubuntu 24.04');
  assert.deepEqual([null, 1], (({ system, packages }) => [system, packages.length])(await readContainerList(fileOf(bom([component('pkg:deb/debian/bash@5.2.15-2?distro=bookworm')])))));
  for (const [id, version, label] of [['wolfi', '20230201', 'Wolfi'], ['rocky', '9.3', 'Rocky Linux 9'], ['constructor', '1', 'constructor 1'], ['Alpine Linux', '3.21.0', 'Alpine Linux 3.21'],
    ['alpine', '3.20.0_alpha20240329', 'Alpine Linux edge'], ['alpine', 'edge', 'Alpine Linux edge']] as const) {
    assert.equal((await readContainerList(fileOf(bom([{ type: 'operating-system', name: id, version }, component('pkg:apk/a@1-r0')])))).system, label);
  }

  // A thousand versions of a package are no image's: the first ones are kept, and the rest is counted apart, whatever the number of other kinds.
  const many = await readContainerList(fileOf(bom(Array.from({ length: 1000 }, (_, n) => component(`pkg:deb/debian/openssl@3.0.${n}-1?distro=debian-12`)))));
  assert.deepEqual([many.packages.length, many.others], [20, { other_versions: 980 }]);
  const kinds = Array.from({ length: 120 }, (_, n) => component(`pkg:kind-${n % 60}/a@${n}`));
  assert.equal((await readContainerList(fileOf(bom([...Array.from({ length: 21 }, (_, n) => component(`pkg:deb/debian/openssl@3.0.${n}-1?distro=debian-12`)), ...kinds])))).others.other_versions, 1);

  // SUSE writes its service pack as a number, in its system as in its packages.
  const sles = (more: unknown[]) => readContainerList(fileOf(bom([...more, component('pkg:rpm/suse/glibc@2.38-150600.14.32.1?distro=sles-15.7', { publisher: 'SUSE LLC <https://www.suse.com/>' })])));
  for (const list of [await sles([]), await sles([{ type: 'operating-system', name: 'sles', version: '15.7' }])]) {
    assert.deepEqual([list.system, linuxReleaseOf(list.system)?.source, list.packages], ['SUSE Linux Enterprise Server 15 SP7', 'suse', [['glibc', '2.38-150600.14.32.1', 'SUSE LLC <https://www.suse.com/>']]]);
  }

  // Edge is no release: what 3.20 fixed says nothing of it, whether the system or the packages name it.
  const edge = await readContainerList(fileOf(bom([component('pkg:apk/alpine/musl@1.2.5-r1?distro=alpine-3.20.0_alpha20240329')])));
  assert.deepEqual([edge.system, linuxReleaseOf(edge.system)], ['Alpine Linux edge', null]);
  // A field of another type than its own is no reason to fail.
  assert.equal((await readContainerList(fileOf(bom([component('pkg:npm/a@1', { type: { toString: 1 }, version: { a: 1 } })])))).others.npm, 1);

  // ---- what belongs to another system is counted, never compared with this one's
  const mixed = await readContainerList(fileOf(bom([
    { type: 'operating-system', name: 'debian', version: '12' }, component('pkg:deb/debian/bash@5.2.15-2?distro=debian-12'), component('pkg:deb/debian/curl@7.74.0-1?distro=debian-11'),
    component('pkg:deb/ubuntu/zlib1g@1.3'), component('pkg:rpm/redhat/zlib@1.2-1.el9'), component('pkg:generic/node@24.1.0'), component('pkg:deb/debian/b%C3%A9@1'),
    { type: 'library', name: 'inner', version: '1', components: [component('pkg:maven/org.example/a@1', { components: [component('pkg:maven/org.example/b@1')] })] },
    { type: 'application', name: 'go.mod' }, 'not a component', null,
  ])));
  assert.deepEqual([mixed.packages, mixed.others], [[['bash', '5.2.15-2']], { deb: 3, maven: 2, generic: 1, other: 1, rpm: 1 }].map((value) => (Array.isArray(value) ? value : Object.fromEntries(Object.entries(value).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))))));
  assert.equal((await readContainerList(fileOf(bom([component('pkg:npm/a@1')], { metadata: { component: { type: 'application', name: 'shop\u0000\ud800', version: '2.4.0' }, timestamp: 'yesterday' } })))).name, 'shop');

  // ---- the files refused
  await refused(Buffer.from('<?xml version="1.0"?><bom/>'), 'not_json');
  await refused({ spdxVersion: 'SPDX-2.3', packages: [] }, 'spdx');
  await refused({ artifacts: [], schema: {} }, 'not_cyclonedx');
  await refused([], 'not_cyclonedx');
  await refused(bom([{ type: 'file', name: '/a' }]), 'no_component');
  await refused(Buffer.from(`{"bomFormat":"CycloneDX","components":${'['.repeat(100_000)}`), 'too_deep');
  let nested: unknown = component('pkg:npm/a@1');
  for (let level = 0; level < CONTAINER_LIST_LIMITS.nesting; level += 1) nested = { type: 'library', name: 'a', components: [nested] };
  await refused(bom([nested]), 'too_deep');
  await refused(Buffer.from(`{"bomFormat":"CycloneDX","components":[${'{},'.repeat(CONTAINER_LIST_LIMITS.components)}{}]}`), 'too_many');

  await refused(Buffer.from('{"bomFormat":"CycloneDX","components":[{"type":"library","name":"cut'), 'not_json');
  await refused(Buffer.from('{"bomFormat":"CycloneDX","components":[]} {}'), 'not_json');
  await refused(Buffer.alloc(CONTAINER_LIST_LIMITS.bytes + 1), 'too_large');

  // ---- twenty megabytes written to hold the server, or to take its memory, do neither
  const fill = (head: string, part: string, tail: string) => Buffer.from(head + part.repeat(Math.floor((CONTAINER_LIST_LIMITS.bytes - head.length - tail.length) / part.length)) + tail);
  for (const [what, file, refusal] of [
    ['empty lists', fill('{"bomFormat":"CycloneDX","x":[', '[],', '[]],"components":[]}'), 'no_component'],
    ['quotes', fill('{"bomFormat":"CycloneDX","x":"', '\\"', '","components":[]}'), 'no_component'],
    ['spaces', fill('{', ' ', '"bomFormat":"CycloneDX"}'), 'no_component'],
    ['keys', fill('{"bomFormat":"CycloneDX","components":[{', '"a":1,', '"a":1}]}'), 'no_component'],
    ['a name', fill('{"bomFormat":"CycloneDX","components":[{"version":"1","name":"', 'a', '"}]}'), null],
  ] as const) {
    global.gc?.();
    const rest = process.memoryUsage();
    let longest = 0;
    let highest = 0;
    let last = performance.now();
    const beat = setInterval(() => {
      longest = Math.max(longest, performance.now() - last);
      last = performance.now();
      highest = Math.max(highest, process.memoryUsage().rss - rest.rss);
    }, 1);
    if (refusal) await refused(file, refusal);
    else await readContainerList(file);
    clearInterval(beat);
    longest = Math.max(longest, performance.now() - last);
    if (process.env.MEASURE) console.log(what, Math.round(longest), 'ms', Math.round(highest / 1024 / 1024), 'MB');
    assert.ok(longest < 500 && highest < 150 * 1024 * 1024, `${what}: ${longest} ms, ${highest} bytes`);
  }
  console.log('container-list.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
