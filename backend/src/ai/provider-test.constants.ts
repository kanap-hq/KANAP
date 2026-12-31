export const PROVIDER_TEST_TIMEOUT_MS = 20_000;
export const PROVIDER_TEST_MAX_TOKENS = 16;
export const PROVIDER_TEST_MAX_RETRIES = 0;
// How long the connection test waits, after the first event, for the usage that ends the answer.
export const PROVIDER_TEST_USAGE_GRACE_MS = 5_000;
/**
 * The whole test, whatever the provider sends: a server that keeps the connection busy without an
 * answer ends too. A little over the timeout given to the provider, whose own message says more.
 */
export const PROVIDER_TEST_TOTAL_MS = PROVIDER_TEST_TIMEOUT_MS + 5_000;

/** Rejects when the total time of a test has passed. `clear` stops the count once the test ended. */
export function providerTestTotalTime(totalMs = PROVIDER_TEST_TOTAL_MS): { passed: Promise<never>; clear: () => void } {
  let timer: NodeJS.Timeout | undefined;
  const passed = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The provider did not answer in time.')), totalMs);
  });
  // A test that ended by itself leaves nobody to hear it.
  passed.catch(() => undefined);
  return { passed, clear: () => clearTimeout(timer) };
}
