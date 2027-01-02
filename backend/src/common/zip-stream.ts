import { pipeline } from 'node:stream';
import { crc32, createDeflateRaw } from 'node:zlib';

/**
 * A ZIP archive of one file, written as its content arrives: memory holds one part and the
 * compressor's window, whatever the size. The content's checksum and sizes are only known at its
 * end, so they follow it (the data descriptor of the ZIP format) and the archive's directory comes last:
 * an archive cut before its end has no directory, and does not open as a complete one.
 *
 * Up to 4 GB it is a plain ZIP; beyond, the sizes are written in the ZIP64 records, which current
 * archive tools read.
 */

const UINT32_MAX = 0xffff_ffff;
/** The sizes follow the content (bit 3), the name is UTF-8 (bit 11). */
const FLAGS = 0x0808;
const DEFLATE = 8;

/** The fields the local header and the directory entry share, from `version needed` to the time. */
function commonFields(version: number, modifiedAt: Date): Buffer {
  const fields = Buffer.alloc(10);
  fields.writeUInt16LE(version, 0);
  fields.writeUInt16LE(FLAGS, 2);
  fields.writeUInt16LE(DEFLATE, 4);
  fields.writeUInt16LE((modifiedAt.getUTCHours() << 11) | (modifiedAt.getUTCMinutes() << 5) | (modifiedAt.getUTCSeconds() >> 1), 6);
  fields.writeUInt16LE(((modifiedAt.getUTCFullYear() - 1980) << 9) | ((modifiedAt.getUTCMonth() + 1) << 5) | modifiedAt.getUTCDate(), 8);
  return fields;
}

function uint16(...values: number[]): Buffer {
  const out = Buffer.alloc(values.length * 2);
  values.forEach((value, index) => out.writeUInt16LE(value, index * 2));
  return out;
}

function uint32(...values: number[]): Buffer {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, index) => out.writeUInt32LE(value, index * 4));
  return out;
}

function uint64(...values: number[]): Buffer {
  const out = Buffer.alloc(values.length * 8);
  values.forEach((value, index) => out.writeBigUInt64LE(BigInt(value), index * 8));
  return out;
}

function localHeader(name: Buffer, modifiedAt: Date): Buffer {
  return Buffer.concat([uint32(0x04034b50), commonFields(20, modifiedAt), uint32(0, 0, 0), uint16(name.length, 0), name]);
}

/** What follows the compressed content: its checksum and sizes, the directory of one entry, the end records. */
export function zipTail(name: Buffer, modifiedAt: Date, content: { crc: number; size: number; packed: number }): Buffer {
  const { crc, size, packed } = content;
  const contentEnd = 30 + name.length + packed;
  const large = size >= UINT32_MAX || contentEnd + 24 >= UINT32_MAX;
  const version = large ? 45 : 20;
  const descriptor = Buffer.concat([uint32(0x08074b50, crc), large ? uint64(packed, size) : uint32(packed, size)]);
  const extra = large ? Buffer.concat([uint16(0x0001, 16), uint64(size, packed)]) : Buffer.alloc(0);
  const directory = Buffer.concat([
    uint32(0x02014b50),
    uint16(version),
    commonFields(version, modifiedAt),
    large ? uint32(crc, UINT32_MAX, UINT32_MAX) : uint32(crc, packed, size),
    uint16(name.length, extra.length, 0, 0, 0),
    uint32(0, 0),
    name,
    extra,
  ]);
  const directoryAt = contentEnd + descriptor.length;
  const end64 = large
    ? Buffer.concat([
      uint32(0x06064b50),
      uint64(44),
      uint16(version, version),
      uint32(0, 0),
      uint64(1, 1, directory.length, directoryAt),
      uint32(0x07064b50, 0),
      uint64(directoryAt + directory.length),
      uint32(1),
    ])
    : Buffer.alloc(0);
  const end = Buffer.concat([
    uint32(0x06054b50),
    uint16(0, 0, 1, 1),
    uint32(directory.length, large ? UINT32_MAX : directoryAt),
    uint16(0),
  ]);
  return Buffer.concat([descriptor, directory, end64, end]);
}

/**
 * The archive in parts, read once and in order. `parts` is pulled as the archive is taken; an error
 * it throws is thrown here, before the directory, and stopping early stops it too.
 */
export async function* zipOneFile(fileName: string, parts: AsyncIterable<string>, modifiedAt = new Date()): AsyncGenerator<Buffer> {
  const name = Buffer.from(fileName, 'utf8');
  yield localHeader(name, modifiedAt);
  let crc = 0;
  let size = 0;
  let packed = 0;
  async function* content(): AsyncGenerator<Buffer> {
    for await (const part of parts) {
      const bytes = Buffer.from(part, 'utf8');
      crc = crc32(bytes, crc);
      size += bytes.length;
      yield bytes;
    }
  }
  // The pipeline hands an error of `content` to the compressor, whose reading below throws it.
  const compressed = pipeline(content(), createDeflateRaw(), () => undefined);
  for await (const chunk of compressed as AsyncIterable<Buffer>) {
    packed += chunk.length;
    yield chunk;
  }
  yield zipTail(name, modifiedAt, { crc, size, packed });
}
