/**
 * The ops metrics must answer when the database pool is saturated, which is when they matter: a
 * read they make from the database is given a short time, then left (it may still complete later,
 * its result unused).
 */
export const OPS_DB_READ_TIMEOUT_MS = 1_000;

/** The time given to a wait has passed: the only failure that says so. */
export class TimeLimitError extends Error {}

export async function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  promise.catch(() => undefined);
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new TimeLimitError(`${what}: no answer within ${ms} ms`)), ms); }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** Waits for calls made one after the other within one total time, counted from here. */
export function withinTotalTime(totalMs: number, what: string): <T>(call: () => Promise<T>) => Promise<T> {
  const until = Date.now() + totalMs;
  return async (call) => {
    const left = until - Date.now();
    if (left <= 0) throw new TimeLimitError(`${what}: no answer within ${totalMs} ms`);
    return withTimeout(call(), left, what);
  };
}
