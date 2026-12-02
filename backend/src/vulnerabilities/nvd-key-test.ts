import { Logger } from '@nestjs/common';
import { isRedirectStatus, sameOriginRedirectFetch } from '../common/outbound-redirects';
import { NVD_DEFAULT_BASE_URL } from './nvd-feed.service';

/** What a test of an NVD key says: the key is accepted, refused, or the NVD (or its mirror) did not answer. */
export type NvdKeyTestOutcome = 'accepted' | 'refused' | 'unreachable';
export type NvdKeyTestResult = { ok: boolean; outcome: NvdKeyTestOutcome; tested_at: string };

export const NVD_KEY_TEST_TIMEOUT_MS = 15_000;

const logger = new Logger('NvdKeyTest');

/**
 * Whether the NVD answer refuses the key: the NVD answers 404 with a `message` header
 * "Invalid apiKey." to a key it does not know; 401, or a 403 that names the key, count too.
 */
function keyRefused(response: Response): boolean {
  if (response.status === 401) return true;
  if (response.status !== 403 && response.status !== 404) return false;
  return /api\s*key/i.test(response.headers.get('message') ?? '');
}

/**
 * One request of one result to the NVD CVE API (`NVD_API_BASE_URL`, else the NVD), with the key in
 * the `apiKey` header, tried once: the key is accepted (2xx), refused, or the service does not
 * answer (no answer, a timeout, a redirect, another status). The key is never logged or returned:
 * the log keeps the outcome and the status only.
 */
export async function testNvdKey(
  key: string,
  options: { baseUrl?: string; fetch?: typeof fetch; timeoutMs?: number } = {},
): Promise<NvdKeyTestResult> {
  const base = options.baseUrl ?? ((process.env.NVD_API_BASE_URL ?? '').trim() || NVD_DEFAULT_BASE_URL);
  const result = (outcome: NvdKeyTestOutcome): NvdKeyTestResult => ({ ok: outcome === 'accepted', outcome, tested_at: new Date().toISOString() });
  let url: URL;
  try {
    url = new URL(base);
  } catch {
    logger.warn('NVD key test: NVD_API_BASE_URL is not an address');
    return result('unreachable');
  }
  url.searchParams.set('resultsPerPage', '1');
  url.searchParams.set('startIndex', '0');
  // The key travels in a header that a followed redirect would carry to another origin.
  const fetchOnce = sameOriginRedirectFetch(options.fetch ?? ((input, init) => fetch(input, init)));
  try {
    const response = await fetchOnce(url.toString(), {
      headers: { Accept: 'application/json', apiKey: key },
      signal: AbortSignal.timeout(options.timeoutMs ?? NVD_KEY_TEST_TIMEOUT_MS),
    });
    // The body is not read: the status says what the test needs.
    void response.body?.cancel().catch(() => undefined);
    if (response.ok && !isRedirectStatus(response.status)) return result('accepted');
    if (keyRefused(response)) {
      logger.log(`NVD key test: refused (HTTP ${response.status})`);
      return result('refused');
    }
    logger.warn(`NVD key test: no usable answer (HTTP ${response.status})`);
    return result('unreachable');
  } catch (error) {
    // The message of a failure may quote the header's value: only its name is logged.
    logger.warn(`NVD key test: no answer (${error instanceof Error ? error.name : 'error'})`);
    return result('unreachable');
  }
}
