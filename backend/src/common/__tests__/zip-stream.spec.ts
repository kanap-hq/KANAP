import * as assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';
import AdmZip = require('adm-zip');
import { zipOneFile, zipTail } from '../zip-stream';

// The streamed ZIP archive of one file (common/zip-stream.ts): what it holds, an archive that stops
// before its end, and the records of a content over 4 GB.

const WRITTEN = new Date('2027-01-02T03:04:06.000Z');

async function* parts(count: number, onEnd: () => void = () => undefined): AsyncGenerator<string> {
  try {
    for (let i = 0; i < count; i += 1) yield `line ${i}, été €, ${crc32(String(i))}\n`.repeat(200);
  } finally {
    onEnd();
  }
}

async function collect(source: AsyncIterable<Buffer>): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of source) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function main() {
  let text = '';
  for await (const part of parts(300)) text += part;
  const archive = await collect(zipOneFile('journal-été.csv', parts(300), WRITTEN));
  const zip = new AdmZip(archive);
  const [entry] = zip.getEntries();
  assert.equal(zip.getEntries().length, 1);
  assert.equal(entry.entryName, 'journal-été.csv');
  assert.equal(entry.getData().toString('utf8'), text, 'the content, whose checksum adm-zip verifies');
  assert.equal(entry.header.size, Buffer.byteLength(text));
  assert.equal(entry.header.crc, crc32(text));
  assert.ok(archive.length < text.length / 2, 'compressed');
  const empty = new AdmZip(await collect(zipOneFile('empty.csv', parts(0), WRITTEN)));
  assert.equal(empty.getEntries()[0].getData().length, 0);
  console.log('ok - the archive holds the file, its name and its checksum');

  async function* failing(): AsyncGenerator<string> {
    yield* parts(300);
    throw new Error('the next part could not be read');
  }
  const received: Buffer[] = [];
  await assert.rejects(async () => {
    for await (const chunk of zipOneFile('cut.csv', failing(), WRITTEN)) received.push(chunk);
  }, /the next part could not be read/);
  assert.throws(() => new AdmZip(Buffer.concat(received)), 'an archive cut before its directory does not open');
  console.log('ok - an error of the content is thrown, and what was written does not open');

  let ended = false;
  let taken = 0;
  for await (const chunk of zipOneFile('left.csv', parts(2_000, () => { ended = true; }), WRITTEN)) {
    taken += chunk.length;
    if (taken > 40_000) break;
  }
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(ended, true, 'the reader that stops early stops the content');
  console.log('ok - stopping early stops the content');

  // Over 4 GB: 8-byte sizes after the content, the ZIP64 field of the entry, the ZIP64 end records.
  const name = Buffer.from('a.csv');
  const size = 5 * 2 ** 32 + 7;
  const packed = 2 ** 32 + 9;
  const tail = zipTail(name, WRITTEN, { crc: 0x12345678, size, packed });
  assert.equal(tail.readUInt32LE(0), 0x08074b50);
  assert.deepEqual([tail.readBigUInt64LE(8), tail.readBigUInt64LE(16)], [BigInt(packed), BigInt(size)]);
  const entryAt = 24;
  assert.equal(tail.readUInt32LE(entryAt), 0x02014b50);
  assert.deepEqual([tail.readUInt32LE(entryAt + 20), tail.readUInt32LE(entryAt + 24)], [0xffffffff, 0xffffffff]);
  const extraAt = entryAt + 46 + name.length;
  assert.deepEqual([tail.readUInt16LE(extraAt), tail.readUInt16LE(extraAt + 2)], [1, 16]);
  assert.deepEqual([tail.readBigUInt64LE(extraAt + 4), tail.readBigUInt64LE(extraAt + 12)], [BigInt(size), BigInt(packed)]);
  const end64At = extraAt + 20;
  const directoryAt = BigInt(30 + name.length + packed + 24);
  assert.equal(tail.readUInt32LE(end64At), 0x06064b50);
  assert.equal(tail.readBigUInt64LE(end64At + 48), directoryAt);
  assert.equal(tail.readUInt32LE(end64At + 56), 0x07064b50);
  assert.equal(tail.readBigUInt64LE(end64At + 64), directoryAt + BigInt(end64At - entryAt));
  assert.equal(tail.readUInt32LE(end64At + 76), 0x06054b50);
  assert.equal(tail.length, end64At + 76 + 22);
  console.log('ok - a content over 4 GB is described by the ZIP64 records');
}

main().then(() => console.log('zip-stream.spec: ok')).catch((error) => {
  console.error(error);
  process.exit(1);
});
