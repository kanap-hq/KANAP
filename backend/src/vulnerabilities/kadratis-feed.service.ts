import { Injectable, Logger } from '@nestjs/common';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { DataSource } from 'typeorm';
import { TRAILING_SLASHES } from '../common/text-scan';
import { PRODUCT_NAME } from '../config/product';
import { APP_VERSION } from '../config/version';
import { assertSigned, FeedRefused, FeedSignatureRefused, parseFeed, type KadratisFeed } from './kadratis-feed-format';
import { KADRATIS_FEED_KEYS } from './kadratis-feed-keys';
import { KADRATIS_SOURCE } from './vendor-fixes';

/** The folder that serves `feed.json.gz` and `feed.json.gz.sig`. An empty mirror variable keeps it. */
export const KADRATIS_FEED_DEFAULT_URL = 'https://raw.githubusercontent.com/kanap-hq/kadratis-advisories/main/feed';

const MIB = 1024 * 1024;
export const KADRATIS_MAX_DOWNLOAD = 10 * MIB;
export const KADRATIS_MAX_INFLATED = 100 * MIB;
const MAX_SIGNATURE = 1024;
const REQUEST_TIMEOUT_MS = 120_000;
/** How much of an error `vulnerability_feed_sources.last_error` keeps (as the other sources). */
const ERROR_LIMIT = 300;
const INSERT_BATCH = 1000;

const inflate = promisify(gunzip);

export type KadratisRuntime = {
  fetch: typeof fetch;
  /** No trailing slash. */
  baseUrl: string;
  userAgent: string;
  /** Ed25519 public keys (PEM): one valid signature is enough. */
  keys: readonly string[];
  maxDownload?: number;
  maxInflated?: number;
};

/** `not_modified`: the file already held. `disabled`: no key is shipped, the source does not exist; or its switch is off. */
export type KadratisSummary = { status: 'updated' | 'not_modified' | 'refused' | 'failed' | 'disabled'; fixes: number; error?: string };

export function defaultKadratisRuntime(): KadratisRuntime {
  return {
    fetch: (input, init) => fetch(input, init),
    baseUrl: ((process.env.KADRATIS_FEED_URL ?? '').trim() || KADRATIS_FEED_DEFAULT_URL).replace(TRAILING_SLASHES, ''),
    userAgent: `${PRODUCT_NAME}/${APP_VERSION}`,
    keys: KADRATIS_FEED_KEYS,
  };
}

type Cursor = { generated_at?: string; first_generated_at?: string; previous_generated_at?: string; read_at?: string; signature_misses?: number };

/**
 * The Kadratis advisories feed (lot V5b of 26.12.5): the fixes the vendors announce in their release
 * notes, read whole from one public signed file into the platform table `vulnerability_vendor_fixes`.
 * Nothing is sent, no tenant is named. The vulnerability feed's run reads it after the NVD and
 * CVE.org, before the workspaces are matched and the e-mails (`NvdFeedService.run`). Its own switch,
 * off, makes the file held go (`forget`). Without a key (`kadratis-feed-keys.ts`) the source is neither
 * read nor shown.
 *
 * Refusing is keeping: a file too large, wrongly signed, of another format, older than the one held
 * or with one malformed entry changes nothing, and the reason goes to `last_error`, which the
 * External feeds page shows. A file accepted replaces every row in one transaction with its date
 * (`cursor.generated_at`): an entry withdrawn from the feed goes, and the matching then drops only
 * the rows no other source keeps. The date of the first file accepted stays
 * (`cursor.first_generated_at`): what it held is history, and sends no e-mail
 * (`vulnerability-notifications.service.ts`), whatever happens to the run that read it.
 *
 * The host caches the file and its signature apart: a new file with the previous signature is
 * ordinary for a few minutes. The first mismatch in a row says nothing (`cursor.signature_misses`);
 * the next run tries again, and says so when it fails too.
 */
@Injectable()
export class KadratisFeedService {
  private readonly logger = new Logger(KadratisFeedService.name);

  constructor(private readonly dataSource: DataSource) {}

  /** The pass. It never throws: a failure is in the summary and on `vulnerability_feed_sources`. */
  async collect(runtime: KadratisRuntime = defaultKadratisRuntime()): Promise<KadratisSummary> {
    if (runtime.keys.length === 0) return { status: 'disabled', fixes: 0 };
    let started: string | null = null;
    try {
      [{ started }] = await this.dataSource.query(`SELECT clock_timestamp()::text AS started`);
      const feed = await this.download(runtime);
      return await this.store(feed);
    } catch (error: any) {
      const message = String(error?.message ?? error).slice(0, ERROR_LIMIT);
      this.logger.warn(`[kadratis-feed] ${message}`);
      await this.markFailure(message, error instanceof FeedSignatureRefused, started)
        .catch((failure) => this.logger.warn(`[kadratis-feed] progress: ${String(failure?.message ?? failure).slice(0, ERROR_LIMIT)}`));
      return { status: error instanceof FeedRefused ? 'refused' : 'failed', fixes: 0, error: message };
    }
  }

  /**
   * Switched off: the file held goes, so the matching drops what it alone says. Its dates go too: the file
   * read once it is on again is a first one, whose content is history and sends no e-mail. It never throws.
   */
  async forget(): Promise<KadratisSummary> {
    try {
      await this.dataSource.transaction(async (mg) => {
        await mg.query(`DELETE FROM vulnerability_feed_sources WHERE source = $1`, [KADRATIS_SOURCE]);
        await mg.query(`DELETE FROM vulnerability_vendor_fixes`);
      });
      return { status: 'disabled', fixes: 0 };
    } catch (error: any) {
      const message = String(error?.message ?? error).slice(0, ERROR_LIMIT);
      this.logger.warn(`[kadratis-feed] not turned off yet: ${message}`);
      return { status: 'failed', fixes: 0, error: message };
    }
  }

  private async download(runtime: KadratisRuntime): Promise<KadratisFeed> {
    const bytes = await this.read(runtime, 'feed.json.gz', runtime.maxDownload ?? KADRATIS_MAX_DOWNLOAD);
    const signature = await this.read(runtime, 'feed.json.gz.sig', MAX_SIGNATURE);
    assertSigned(bytes, signature.toString('utf8'), runtime.keys);
    const limit = runtime.maxInflated ?? KADRATIS_MAX_INFLATED;
    let text: Buffer;
    try {
      text = await inflate(bytes, { maxOutputLength: limit });
    } catch (error: any) {
      throw new FeedRefused(error?.code === 'ERR_BUFFER_TOO_LARGE'
        ? `The file is larger than ${Math.round(limit / MIB)} MB once decompressed: refused`
        : 'The gzip file is truncated or corrupt: refused');
    }
    return parseFeed(text.toString('utf8'));
  }

  /** One of the two files, byte for byte, at most `limit` bytes. */
  private async read(runtime: KadratisRuntime, name: string, limit: number): Promise<Buffer> {
    const response = await runtime.fetch(`${runtime.baseUrl}/${name}`, {
      // The signature covers the bytes of the file: a transfer compression would change them.
      headers: { 'User-Agent': runtime.userAgent, Accept: 'application/octet-stream', 'Accept-Encoding': 'identity' },
      redirect: 'follow',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const drop = () => response.body?.cancel().catch(() => undefined);
    if (!response.ok) {
      void drop();
      throw new Error(`${name} answered HTTP ${response.status}`);
    }
    // `fetch` inflates such an answer by itself: what is left is no longer the file that was signed.
    const encoding = (response.headers.get('content-encoding') ?? '').trim().toLowerCase();
    if (encoding && encoding !== 'identity') {
      void drop();
      throw new FeedRefused(`${name} is served with "Content-Encoding: ${encoding.slice(0, 20)}". The mirror must serve the file as it is, without that header`);
    }
    const chunks: Uint8Array[] = [];
    let size = 0;
    for await (const chunk of (response.body ?? []) as unknown as AsyncIterable<Uint8Array>) {
      size += chunk.length;
      // Leaving the loop releases the connection.
      if (size > limit) throw new FeedRefused(`${name} is larger than ${limit >= MIB ? `${Math.round(limit / MIB)} MB` : `${limit} bytes`}: refused`);
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  private async store(feed: KadratisFeed): Promise<KadratisSummary> {
    return this.dataSource.transaction(async (mg) => {
      await mg.query(`INSERT INTO vulnerability_feed_sources (source) VALUES ($1) ON CONFLICT (source) DO NOTHING`, [KADRATIS_SOURCE]);
      const [held]: Array<{ cursor: Cursor }> = await mg.query(
        `SELECT cursor FROM vulnerability_feed_sources WHERE source = $1 FOR UPDATE`,
        [KADRATIS_SOURCE],
      );
      const previous = held?.cursor?.generated_at ?? null;
      if (previous && Date.parse(feed.generatedAt) < Date.parse(previous)) {
        throw new FeedRefused(`The file of ${feed.generatedAt} is older than the one held (${previous}): refused`);
      }
      const same = previous === feed.generatedAt;
      if (!same) {
        await mg.query(`DELETE FROM vulnerability_vendor_fixes`);
        for (let start = 0; start < feed.fixes.length; start += INSERT_BATCH) {
          await mg.query(
            `INSERT INTO vulnerability_vendor_fixes (cve_id, product, fixed, uncertain_from, status, method, added_at, source_url, quote)
             SELECT i.cve_id, i.product, ARRAY(SELECT jsonb_array_elements_text(i.fixed)), i.uncertain_from, i.status, i.method, i.added_at, i.source_url, i.quote
               FROM jsonb_to_recordset($1::jsonb) AS i(
                 cve_id text, product text, fixed jsonb, uncertain_from text, status text, method text,
                 added_at timestamptz, source_url text, quote text)`,
            [JSON.stringify(feed.fixes.slice(start, start + INSERT_BATCH))],
          );
        }
      }
      await mg.query(
        `UPDATE vulnerability_feed_sources
            SET last_success_at = clock_timestamp(), last_attempt_at = now(), last_error = NULL,
                -- An entry added after the previous file came with this one, read at that moment (inventory-links.ts).
                cursor = jsonb_build_object('generated_at', $2::text, 'first_generated_at', $3::text)
                  || CASE WHEN $4 THEN jsonb_strip_nulls(jsonb_build_object('previous_generated_at', cursor->'previous_generated_at', 'read_at', cursor->'read_at'))
                          ELSE jsonb_strip_nulls(jsonb_build_object('previous_generated_at', cursor->'generated_at', 'read_at', clock_timestamp())) END
          WHERE source = $1`,
        [KADRATIS_SOURCE, feed.generatedAt, held?.cursor?.first_generated_at ?? feed.generatedAt, same],
      );
      return { status: same ? 'not_modified' : 'updated', fixes: feed.fixes.length };
    });
  }

  /**
   * Keeps the previous success. A first signature mismatch in a row counts, and shows no error by itself.
   * Nothing is said when another reader has succeeded since this one started: the data held is right.
   */
  private async markFailure(message: string, signature: boolean, started: string | null): Promise<void> {
    await this.dataSource.query(
      `INSERT INTO vulnerability_feed_sources AS s (source, last_attempt_at, last_error, cursor)
       VALUES ($1, now(), CASE WHEN $3 THEN NULL ELSE $2 END, CASE WHEN $3 THEN '{"signature_misses": 1}'::jsonb ELSE '{}'::jsonb END)
       ON CONFLICT (source) DO UPDATE
         SET last_attempt_at = now(),
             last_error = CASE WHEN $3 AND s.last_error IS NULL AND NOT s.cursor ? 'signature_misses' THEN NULL ELSE $2 END,
             cursor = CASE WHEN $3 THEN jsonb_set(s.cursor, '{signature_misses}', to_jsonb(COALESCE((s.cursor->>'signature_misses')::int, 0) + 1)) ELSE s.cursor END
         WHERE s.last_success_at IS NULL OR $4::timestamptz IS NULL OR s.last_success_at < $4::timestamptz`,
      [KADRATIS_SOURCE, message, signature, started],
    );
  }
}
