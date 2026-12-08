import * as assert from 'node:assert/strict';
import { AiAgentWorkItem } from '../control-plane/entities/ai-agent-work-item.entity';
import { parseDateMs, workItemReady } from '../control-plane/agent/ai-agent-ingestion-time';

function itemWith(nextAttemptAt: Date | null): AiAgentWorkItem {
  return { next_attempt_at: nextAttemptAt } as AiAgentWorkItem;
}

function testParseDateMs() {
  // Empty, blank and absent: no date.
  assert.equal(parseDateMs(''), null);
  assert.equal(parseDateMs('   '), null);
  assert.equal(parseDateMs(null), null);
  assert.equal(parseDateMs(undefined), null);
  // Not a string at all: no date.
  assert.equal(parseDateMs(3), null);
  assert.equal(parseDateMs(new Date()), null);
  // A string Date.parse cannot read: no date.
  assert.equal(parseDateMs('x'), null);
  // A readable date gives its instant in milliseconds.
  assert.equal(parseDateMs('2026-12-08T00:00:00.000Z'), Date.UTC(2026, 11, 8));
  assert.equal(parseDateMs('2026-12-08T00:00:00.000Z'), Date.parse('2026-12-08T00:00:00.000Z'));
}

function testWorkItemReady() {
  const now = new Date('2026-12-08T12:00:00.000Z');

  // Never scheduled: ready now.
  assert.equal(workItemReady(itemWith(null), now), true);
  // Scheduled in the future: not ready.
  assert.equal(workItemReady(itemWith(new Date('2026-12-08T13:00:00.000Z')), now), false);
  // Scheduled in the past: ready.
  assert.equal(workItemReady(itemWith(new Date('2026-12-08T11:00:00.000Z')), now), true);
  // Due exactly now: ready.
  assert.equal(workItemReady(itemWith(now), now), true);
  // An unreadable date: ready, so a bad value can never park the item forever.
  assert.equal(workItemReady(itemWith(new Date('x')), now), true);
  // A date arriving as a string from a raw row is read as a date.
  assert.equal(workItemReady(itemWith('2026-12-08T13:00:00.000Z' as unknown as Date), now), false);
  assert.equal(workItemReady(itemWith('2026-12-08T11:00:00.000Z' as unknown as Date), now), true);
}

function run() {
  testParseDateMs();
  testWorkItemReady();
  console.log('ai-agent-ingestion-time.spec: all tests passed');
}

run();