import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { rm, stat } from 'node:fs/promises';
import * as path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as WebReadableStream } from 'node:stream/web';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';
import { createGunzip } from 'node:zlib';
import { openPromise } from 'yauzl';
import { EventLoopShare } from '../../common/event-loop-share';
import { holdsPassword } from '../../common/env';
import { isRedirectStatus, sameOriginRedirectFetch } from '../../common/outbound-redirects';
import { TRAILING_SLASHES } from '../../common/text-scan';

/**
 * The public files the distributions publish, read as a stream: downloaded to a temporary file with a
 * cap, then unpacked in passing. What a file holds is never written to the disk nor held whole in memory
 * (Ubuntu's archive is 76 MB, and 16 GB once unpacked), and the other requests keep their turn.
 */

const MIB = 1024 * 1024;

export type FileLimits = {
  /** Of the file as published. */
  maxDownload: number;
  /** Of what it unpacks to. */
  maxUnpacked: number;
  /** Nothing received for this long ends the download. */
  idleMs: number;
  /** Nothing takes longer, neither the download nor the reading. */
  totalMs: number;
};

export const DEFAULT_FILE_LIMITS: FileLimits = { maxDownload: 400 * MIB, maxUnpacked: 40 * 1024 * MIB, idleMs: 60_000, totalMs: 20 * 60_000 };

/** What a server says of a file, sent back to it the next time: the same file is not downloaded twice. */
export type FileMark = { etag?: string; modified?: string };

/** `dated`: when the file was written, as its folder or its server says. */
export type Downloaded = ({ status: 'same' } | { status: 'new'; mark: FileMark; bytes: number }) & { dated?: string };

/** Where a public file is read. */
export type FilePlace = {
  /** Its published address without the scheme: how the messages name it. The address of a mirror is the installation's: it is not repeated. */
  name: string;
  at: { url: string } | { path: string };
};

/**
 * The place of a published file: its own address, or on a mirror the same file under its host and its
 * path (`deb.debian.org/debian/dists/…`), as `wget -x` lays them out. A mirror is an http(s) address, a
 * `file://` address or an absolute path.
 */
export function placeOf(address: string, mirror: string | null, variable: string): FilePlace {
  const published = address.replace(/^https?:\/\//, '');
  if (!mirror) return { name: published, at: { url: address } };
  const name = `${published} (${variable})`;
  if (holdsPassword(mirror)) throw new Error(`${variable} must not hold a user name or a password: give an address that asks for none, or a folder`);
  if (/^https?:\/\//i.test(mirror)) return { name, at: { url: `${mirror.replace(TRAILING_SLASHES, '')}/${published}` } };
  const folder = mirror.startsWith('file://') ? fileURLToPath(mirror) : mirror;
  if (!path.isAbsolute(folder)) throw new Error(`${variable} must be an http(s) address or an absolute path`);
  return { name, at: { path: path.join(folder, ...published.split('/').map(decodeURIComponent)) } };
}

/** A file of a folder is read where it is, when its size or its date changed. */
export async function checkFile(place: { name: string; path: string }, mark: FileMark | undefined, limits: FileLimits = DEFAULT_FILE_LIMITS): Promise<Downloaded> {
  const found = await stat(place.path).catch(() => null);
  if (!found?.isFile()) throw new Error(`${place.name} is not in the folder`);
  if (found.size > limits.maxDownload) throw new Error(`${place.name} is larger than ${Math.round(limits.maxDownload / MIB)} MB: refused`);
  const etag = `file:${found.size}:${Math.round(found.mtimeMs)}`;
  const dated = found.mtime.toISOString();
  return mark?.etag === etag ? { status: 'same', dated } : { status: 'new', mark: { etag }, bytes: found.size, dated };
}

const datedOf = (response: Response): { dated?: string } => {
  const at = Date.parse(response.headers.get('last-modified') ?? '');
  return Number.isFinite(at) ? { dated: new Date(at).toISOString() } : {};
};

export async function downloadFile(
  fetchFile: typeof fetch, { name, url }: { name: string; url: string }, target: string, mark: FileMark | undefined, userAgent: string, limits: FileLimits = DEFAULT_FILE_LIMITS,
): Promise<Downloaded> {
  const controller = new AbortController();
  const stop = (reason: string) => controller.abort(new Error(reason));
  const total = setTimeout(() => stop(`${name} took more than ${Math.round(limits.totalMs / 60_000)} minutes`), limits.totalMs);
  let idle = setTimeout(() => stop(`${name} sent nothing for ${Math.round(limits.idleMs / 1000)} seconds`), limits.idleMs);
  const heard = () => {
    clearTimeout(idle);
    idle = setTimeout(() => stop(`${name} sent nothing for ${Math.round(limits.idleMs / 1000)} seconds`), limits.idleMs);
  };
  try {
    const headers: Record<string, string> = { 'User-Agent': userAgent, Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' };
    if (mark?.etag) headers['If-None-Match'] = mark.etag;
    if (mark?.modified) headers['If-Modified-Since'] = mark.modified;
    // The address stays out of the message, which the administrators and the log read.
    const response = await sameOriginRedirectFetch(fetchFile)(url, { headers, signal: controller.signal }).catch((error) => {
      throw new Error(`${name} cannot be reached${error?.cause?.code ? ` (${error.cause.code})` : ''}`);
    });
    if (response.status === 304) {
      await response.body?.cancel().catch(() => undefined);
      return { status: 'same', ...datedOf(response) };
    }
    if (!response.ok || !response.body) {
      await response.body?.cancel().catch(() => undefined);
      throw new Error(`${name} answered HTTP ${response.status}${isRedirectStatus(response.status) ? ': its address moved, and another one is not followed' : ''}`);
    }
    const tooLarge = () => new Error(`${name} is larger than ${Math.round(limits.maxDownload / MIB)} MB: refused`);
    if (Number(response.headers.get('content-length') ?? 0) > limits.maxDownload) {
      await response.body.cancel().catch(() => undefined);
      throw tooLarge();
    }
    let bytes = 0;
    await pipeline(
      Readable.fromWeb(response.body as unknown as WebReadableStream<Uint8Array>),
      async function* (source: AsyncIterable<Uint8Array>) {
        for await (const chunk of source) {
          heard();
          bytes += chunk.length;
          if (bytes > limits.maxDownload) throw tooLarge();
          yield chunk;
        }
      },
      createWriteStream(target),
      { signal: controller.signal },
    );
    const etag = response.headers.get('etag') ?? undefined;
    const modified = response.headers.get('last-modified') ?? undefined;
    return { status: 'new', mark: { ...(etag ? { etag } : {}), ...(modified ? { modified } : {}) }, bytes, ...datedOf(response) };
  } catch (error) {
    await rm(target, { force: true }).catch(() => undefined);
    throw controller.signal.aborted ? controller.signal.reason : error;
  } finally {
    clearTimeout(total);
    clearTimeout(idle);
  }
}

/**
 * The bytes of an `.xz` file, unpacked by the system's `unxz` (BusyBox in the image, xz-utils elsewhere):
 * Node has no reader of this format. The program reads its standard input and writes its standard output,
 * and it is stopped when the reading ends before the file does.
 */
export async function* unpackXz(file: string, limits: FileLimits = DEFAULT_FILE_LIMITS): AsyncGenerator<Buffer> {
  const program = spawn('unxz', ['-c'], { stdio: ['pipe', 'pipe', 'pipe'] });
  let said = '';
  let failure: Error | null = null;
  const closed = new Promise<number | null>((resolve) => {
    program.once('error', (error: NodeJS.ErrnoException) => {
      failure = error.code === 'ENOENT' ? new Error('This server has no "unxz" program: the packages of Ubuntu and Debian cannot be read') : error;
      resolve(null);
    });
    program.once('close', (code) => resolve(code));
  });
  program.stderr.on('data', (chunk: Buffer) => { if (said.length < 300) said += chunk.toString('utf8'); });
  const input = createReadStream(file);
  input.once('error', (error) => { failure ??= error; program.kill('SIGKILL'); });
  // A program that stops reading closes its input: its exit code says why.
  program.stdin.on('error', () => undefined);
  input.pipe(program.stdin);
  const timer = setTimeout(() => { failure ??= new Error(`Unpacking took more than ${Math.round(limits.totalMs / 60_000)} minutes`); program.kill('SIGKILL'); }, limits.totalMs);
  let bytes = 0;
  let finished = false;
  try {
    for await (const chunk of program.stdout as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > limits.maxUnpacked) throw new Error(`The file unpacks to more than ${Math.round(limits.maxUnpacked / MIB)} MB: refused`);
      yield chunk;
    }
    const code = await closed;
    if (failure) throw failure;
    if (code !== 0) throw new Error(`The file cannot be unpacked: ${said.trim().slice(0, 200) || `unxz ended with ${code}`}`);
    finished = true;
  } finally {
    clearTimeout(timer);
    if (!finished) program.kill('SIGKILL');
    input.destroy();
  }
}

/** The bytes of a gzip file, its parts one after the other. */
export async function* unpackGzip(file: string, limits: FileLimits = DEFAULT_FILE_LIMITS): AsyncGenerator<Buffer> {
  const input = createReadStream(file);
  const output = createGunzip();
  input.once('error', (error) => output.destroy(error));
  let bytes = 0;
  try {
    for await (const chunk of input.pipe(output) as AsyncIterable<Buffer>) {
      bytes += chunk.length;
      if (bytes > limits.maxUnpacked) throw new Error(`The file unpacks to more than ${Math.round(limits.maxUnpacked / MIB)} MB: refused`);
      yield chunk;
    }
  } finally {
    input.destroy();
    output.destroy();
  }
}

const BLOCK = 512;
/**
 * A record larger than this is refused with its file: it is read in one go, and the other requests wait. The
 * largest known are 3 MB in Ubuntu's archive (2 ms) and 1.2 MB in the others; at the limit, one made of
 * nothing but what is read takes 70 ms and 40 ms.
 */
const MAX_TAR_ENTRY = 8 * MIB;
const MAX_ZIP_ENTRY = 4 * MIB;

const tarText = (block: Buffer, start: number, end: number) => {
  const zero = block.indexOf(0, start);
  return block.toString('utf8', start, zero < 0 || zero > end ? end : zero);
};

/** The files of a tar stream one by one, those `wanted` names. A size or a name the plain format cannot hold is refused. */
export async function readTar(
  bytes: AsyncIterable<Buffer>, wanted: (name: string) => boolean, onFile: (name: string, content: Buffer) => void, maxEntry = MAX_TAR_ENTRY,
): Promise<number> {
  const share = new EventLoopShare();
  let files = 0;
  let need = BLOCK;
  let have = 0;
  let parts: Buffer[] = [];
  let entry: { name: string; size: number; keep: boolean } | null = null;
  let ended = false;
  for await (const chunk of bytes) {
    let at = 0;
    while (at < chunk.length) {
      const take = Math.min(need - have, chunk.length - at);
      if (!entry || entry.keep) parts.push(chunk.subarray(at, at + take));
      have += take;
      at += take;
      if (have < need) break;
      if (entry) {
        if (entry.keep) {
          files += 1;
          onFile(entry.name, (parts.length === 1 ? parts[0] : Buffer.concat(parts, need)).subarray(0, entry.size));
        }
        entry = null;
        need = BLOCK;
      } else {
        const head = parts.length === 1 ? parts[0] : Buffer.concat(parts, BLOCK);
        if (head.every((byte) => byte === 0)) ended = true;
        else {
          ended = false;
          const size = Number.parseInt(tarText(head, 124, 136).trim() || '0', 8);
          if (head.toString('latin1', 257, 262) !== 'ustar' || !Number.isSafeInteger(size) || size < 0) throw new Error('The archive is not a readable tar file');
          const type = head[156];
          const prefix = tarText(head, 345, 500);
          const name = `${prefix ? `${prefix}/` : ''}${tarText(head, 0, 100)}`;
          const keep = (type === 48 || type === 0) && size > 0 && wanted(name);
          if (keep && size > maxEntry) throw new Error(`${name} is ${Math.round(size / MIB)} MB: refused`);
          if (size > 0) {
            entry = { name, size, keep };
            need = Math.ceil(size / BLOCK) * BLOCK;
          }
        }
      }
      parts = [];
      have = 0;
      await share.rest();
    }
  }
  // An archive ends with empty blocks: without them it was cut.
  if (!ended || entry || have > 0) throw new Error('The archive is incomplete');
  return files;
}

/** The JSON files of a zip one by one, those `wanted` names. */
export async function readZip(
  file: string, wanted: (name: string) => boolean, onFile: (name: string, content: Buffer) => void, limits: FileLimits = DEFAULT_FILE_LIMITS, maxEntry = MAX_ZIP_ENTRY,
): Promise<number> {
  const share = new EventLoopShare();
  const deadline = Date.now() + limits.totalMs;
  const zip = await openPromise(file, { lazyEntries: true, autoClose: false });
  let files = 0;
  let bytes = 0;
  try {
    for await (const entry of zip.eachEntry()) {
      if (entry.fileName.endsWith('/') || !wanted(entry.fileName)) continue;
      if (entry.uncompressedSize > maxEntry) throw new Error(`${entry.fileName} is ${Math.round(entry.uncompressedSize / MIB)} MB: refused`);
      bytes += entry.uncompressedSize;
      if (bytes > limits.maxUnpacked) throw new Error(`The file unpacks to more than ${Math.round(limits.maxUnpacked / MIB)} MB: refused`);
      if (Date.now() > deadline) throw new Error(`The reading took more than ${Math.round(limits.totalMs / 60_000)} minutes`);
      const parts: Buffer[] = [];
      for await (const part of await zip.openReadStreamPromise(entry)) parts.push(part as Buffer);
      files += 1;
      onFile(entry.fileName, parts.length === 1 ? parts[0] : Buffer.concat(parts));
      await share.rest();
    }
  } finally {
    zip.close();
  }
  return files;
}

/** The lines of a text stream, without their end. A line longer than 1 MB is cut there: no field read here is. */
export async function readLines(bytes: AsyncIterable<Buffer>, onLine: (line: string) => void): Promise<void> {
  const share = new EventLoopShare();
  const decoder = new TextDecoder();
  let rest = '';
  for await (const chunk of bytes) {
    const text = rest + decoder.decode(chunk, { stream: true });
    let from = 0;
    for (let end = text.indexOf('\n'); end >= 0; end = text.indexOf('\n', from)) {
      onLine(text.slice(from, end));
      from = end + 1;
    }
    rest = text.slice(from).slice(0, MIB);
    await share.rest();
  }
  if (rest) onLine(rest);
}
