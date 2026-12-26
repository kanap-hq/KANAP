import * as assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { tarEntry, xz, zip } from './linux-advisories.fixtures';
import { checkFile, DEFAULT_FILE_LIMITS, downloadFile, placeOf, readLines, readTar, readZip, unpackXz } from '../public-files';

// The public files of the distributions: what is cut, too large, silent or unchanged never replaces the
// data held, and what is read goes entry by entry.

/** In small pieces, as a program hands its output over. */
async function* pieces(bytes: Buffer, size = 700): AsyncGenerator<Buffer> {
  for (let at = 0; at < bytes.length; at += size) yield bytes.subarray(at, at + size);
}

const XZ = xz(Buffer.from('Package: a\nVersion: 1\n'));
const ZIP = zip([Buffer.from('{"id":1}'), Buffer.from('{}')]);

async function main() {
  const directory = mkdtempSync(path.join(tmpdir(), 'public-files-spec-'));
  const file = path.join(directory, 'file');
  try {
    // ---- the download
    const asked: Array<Record<string, string>> = [];
    const answer = (response: () => Response) => (async (_: unknown, init?: RequestInit) => { asked.push(init?.headers as Record<string, string>); return response(); }) as typeof fetch;
    const get = (response: () => Response, limits = {}, mark?: { etag?: string; modified?: string }) => downloadFile(answer(response), { name: 'example.org/f', url: 'https://example.org/f?token=hidden' }, file, mark, 'Spec/1', { ...DEFAULT_FILE_LIMITS, ...limits });
    assert.deepEqual(await get(() => new Response('hello', { headers: { etag: '"1"', 'last-modified': 'Mon' } })), { status: 'new', mark: { etag: '"1"', modified: 'Mon' }, bytes: 5 });
    assert.equal(readFileSync(file, 'utf8'), 'hello');
    assert.deepEqual(await get(() => new Response(null, { status: 304 }), {}, { etag: '"1"', modified: 'Mon' }), { status: 'same' });
    assert.deepEqual([asked[1]['If-None-Match'], asked[1]['If-Modified-Since']], ['"1"', 'Mon'], 'the mark of the last reading goes back to the server');
    await assert.rejects(get(() => new Response('no', { status: 503 })), /HTTP 503/);
    const before = asked.length;
    await assert.rejects(get(() => new Response(null, { status: 302, headers: { location: 'https://other.example/f' } })), /HTTP 302.*another one is not followed/);
    assert.equal(asked.length, before + 1, 'another address is never asked');
    await assert.rejects(get(() => new Response('hello', { headers: { 'content-length': '5000' } }), { maxDownload: 100 }), /larger than/);
    await assert.rejects(get(() => new Response('x'.repeat(500)), { maxDownload: 100 }), /larger than/, 'a server that does not say its size is stopped too');
    await assert.rejects(get(() => new Response(new ReadableStream({ start: (c) => c.enqueue(new Uint8Array(3)) })), { idleMs: 50 }), /sent nothing/);
    assert.equal(existsSync(file), false, 'a download that failed leaves no file');
    const lost = (async () => { throw Object.assign(new TypeError('Failed to parse https://example.org/f?token=hidden'), { cause: { code: 'ENOTFOUND' } }); }) as unknown as typeof fetch;
    await assert.rejects(downloadFile(lost, { name: 'example.org/f', url: 'https://example.org/f?token=hidden' }, file, undefined, 'Spec/1'), { message: 'example.org/f cannot be reached (ENOTFOUND)' }, 'and its cause does not say the address');

    // ---- a mirror, or a folder: the same files under their host and their path
    const address = 'https://osv.example.org/Red%20Hat/all.zip';
    const at = (mirror: string | null) => placeOf(address, mirror, 'MIRROR');
    assert.deepEqual(at(null), { name: 'osv.example.org/Red%20Hat/all.zip', at: { url: address } });
    assert.deepEqual(at('http://mirror.lan/linux/'), { name: 'osv.example.org/Red%20Hat/all.zip (MIRROR)', at: { url: 'http://mirror.lan/linux/osv.example.org/Red%20Hat/all.zip' } });
    assert.deepEqual([at('/data/linux').at, at('file:///data/linux').at], Array(2).fill({ path: '/data/linux/osv.example.org/Red Hat/all.zip' }));
    assert.throws(() => at('data/linux'), /MIRROR must be an http\(s\) address or an absolute path/);
    writeFileSync(file, 'hello');
    assert.throws(() => at('https://ada:s3cret@mirror.example/linux'), (error: Error) => /MIRROR must not hold a user name or a password/.test(error.message) && !error.message.includes('s3cret'));
    const found = await checkFile({ name: 'f', path: file }, undefined);
    assert.ok(found.status === 'new' && found.bytes === 5);
    assert.equal((await checkFile({ name: 'f', path: file }, found.mark)).status, 'same');
    writeFileSync(file, 'hello again');
    assert.equal((await checkFile({ name: 'f', path: file }, found.mark)).status, 'new');
    await assert.rejects(checkFile({ name: 'f', path: file }, undefined, { ...DEFAULT_FILE_LIMITS, maxDownload: 3 }), /larger than/);
    await assert.rejects(checkFile({ name: 'f (MIRROR)', path: `${file}-2` }, undefined), /f \(MIRROR\) is not in the folder/);
    rmSync(file);

    // ---- the tar of Ubuntu's advisories
    const archive = Buffer.concat([tarEntry('osv/cve/a.json', 'A'.repeat(900)), tarEntry('osv/usn/b.json', 'B'), tarEntry('osv/cve/c.json', 'C'), Buffer.alloc(1024)]);
    const read: Array<[string, string]> = [];
    const wanted = (name: string) => name.startsWith('osv/cve/');
    assert.equal(await readTar(pieces(archive), wanted, (name, content) => read.push([name, content.toString()])), 2);
    assert.deepEqual(read, [['osv/cve/a.json', 'A'.repeat(900)], ['osv/cve/c.json', 'C']]);
    await assert.rejects(readTar(pieces(archive.subarray(0, 1600)), wanted, () => undefined), /incomplete/, 'an archive cut inside an entry');
    await assert.rejects(readTar(pieces(archive.subarray(0, archive.length - 1024)), wanted, () => undefined), /incomplete/, 'an archive cut between two entries');
    await assert.rejects(readTar(pieces(Buffer.alloc(2048, 'x')), wanted, () => undefined), /not a readable tar/);

    await assert.rejects(readTar(pieces(tarEntry('osv/cve/a.json', Buffer.alloc(9 * 1024 * 1024)), 1 << 20), wanted, () => undefined), /is 9 MB: refused/, 'a record that would hold the other requests');

    // ---- the zip of OSV
    writeFileSync(file, zip([Buffer.alloc(5 * 1024 * 1024, ' ')]));
    await assert.rejects(readZip(file, () => true, () => undefined), /is 5 MB: refused/);
    const entries: string[] = [];
    writeFileSync(file, ZIP);
    assert.equal(await readZip(file, (name) => name === '0.json', (name, content) => entries.push(`${name} ${content}`)), 1);
    assert.deepEqual(entries, ['0.json {"id":1}']);
    await assert.rejects(readZip(file, () => true, () => undefined, { ...DEFAULT_FILE_LIMITS, maxUnpacked: 9 }), /unpacks to more than/);
    writeFileSync(file, ZIP.subarray(0, 120));
    await assert.rejects(readZip(file, () => true, () => undefined));

    // ---- the lists of packages, packed with xz
    const lines: string[] = [];
    writeFileSync(file, XZ);
    await readLines(unpackXz(file), (line) => lines.push(line));
    assert.deepEqual(lines, ['Package: a', 'Version: 1']);
    await assert.rejects(readLines(unpackXz(file, { ...DEFAULT_FILE_LIMITS, maxUnpacked: 5 }), () => undefined), /unpacks to more than/);
    writeFileSync(file, XZ.subarray(0, 60));
    await assert.rejects(readLines(unpackXz(file), () => undefined), /cannot be unpacked/);
    lines.length = 0;
    await readLines(pieces(Buffer.from('é\nlong line\nend'), 1), (line) => lines.push(line));
    assert.deepEqual(lines, ['é', 'long line', 'end'], 'a letter and a line cut between two pieces');
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  console.log('public-files.spec: OK');
}
void main().catch((error) => { console.error(error); process.exit(1); });
