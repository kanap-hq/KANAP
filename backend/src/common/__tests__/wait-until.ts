import * as assert from 'node:assert/strict';
import { inspect } from 'node:util';

/**
 * Waits for an answer of the database, or for work started elsewhere: reads every 20 ms until
 * `done` accepts the value, at most `timeoutMs`. A time limit, never a count of event-loop turns:
 * on a loaded runner the answer comes after any number of them. It runs on the real `setTimeout`
 * and `Date` (a spec may simulate `setInterval`). Fails with what was awaited and the last value.
 */
export async function waitUntil<T>(
  what: string,
  read: () => T | Promise<T>,
  done: (value: T) => boolean,
  timeoutMs = 10_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let value = await read();
  while (!done(value)) {
    if (Date.now() >= deadline) assert.fail(`timed out after ${timeoutMs} ms waiting for ${what}, last seen: ${inspect(value)}`);
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = await read();
  }
  return value;
}
