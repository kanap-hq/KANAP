import * as assert from 'node:assert/strict';
import { TimeLimitError, withinTotalTime, withTimeout } from '../with-timeout';

// The clock and the timers are held by the test: nothing waits.
async function withHeldClock(fn: (clock: { now: number; fire: () => void }) => Promise<void>) {
  const original = { now: Date.now, setTimeout: global.setTimeout, clearTimeout: global.clearTimeout };
  const timers = new Map<number, () => void>();
  let last = 0;
  const clock = { now: 1_000, fire: () => { for (const run of [...timers.values()]) run(); } };
  Date.now = () => clock.now;
  global.setTimeout = ((run: () => void) => { timers.set(++last, run); return last; }) as any;
  global.clearTimeout = ((id: number) => { timers.delete(id); }) as any;
  try {
    await fn(clock);
  } finally {
    Date.now = original.now;
    global.setTimeout = original.setTimeout;
    global.clearTimeout = original.clearTimeout;
  }
}

const never = () => new Promise<never>(() => undefined);

async function testNoCallStartsOnceOneRanOutOfTime() {
  await withHeldClock(async (clock) => {
    const bounded = withinTotalTime(200, 'Images');
    assert.equal(await bounded(async () => 'read'), 'read');
    const slow = bounded(never);
    clock.now += 199; // the timer fires one millisecond before the end on the clock
    clock.fire();
    await assert.rejects(slow, (error) => error instanceof TimeLimitError && error.message === 'Images: no answer within 200 ms');
    let started = false;
    await assert.rejects(
      bounded(async () => { started = true; }),
      (error) => error instanceof TimeLimitError && error.message === 'Images: no answer within 200 ms',
    );
    assert.equal(started, false, 'no call starts once one ran out of the total time');
  });
}

async function testAShorterLimitInsideACallLeavesTheRestOfTheTime() {
  await withHeldClock(async (clock) => {
    const bounded = withinTotalTime(200, 'Images');
    const inner = bounded(() => {
      const wait = withTimeout(never(), 50, 'One image');
      clock.fire();
      return wait;
    });
    await assert.rejects(inner, /One image: no answer within 50 ms/);
    assert.equal(await bounded(async () => 'next'), 'next');
  });
}

async function run() {
  await testNoCallStartsOnceOneRanOutOfTime();
  await testAShorterLimitInsideACallLeavesTheRestOfTheTime();
  console.log('with-timeout.spec: ok');
}

void run().catch((error) => {
  console.error(error);
  process.exit(1);
});
