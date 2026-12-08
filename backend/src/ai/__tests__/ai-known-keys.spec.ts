import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { assertKnownKeys } from '../mutation/ai-known-keys';

// A plan step reaches a write tool without the Zod schema, so the tool checks its own keys. The
// refusal is read by the model: its words, its quotes and the separator of the allowed list are
// part of what the model sees, and the tools answer 400. The phrases below are the ones the five
// tools send today, the ones `ai-technology-writes.integration.spec.ts` and
// `ai-vulnerability-writes.integration.spec.ts` read back.

function refusalOf(run: () => void): BadRequestException {
  try {
    run();
  } catch (error) {
    assert.ok(error instanceof BadRequestException, `expected a 400, got ${String(error)}`);
    return error;
  }
  throw new Error('expected a refusal');
}

/** The keys the tool names, whatever their number and their order: nothing is refused. */
function testKnownKeysPass() {
  assertKnownKeys(
    { technology: 'TEC-1', add: [], update: [], remove: [] },
    ['technology', 'add', 'update', 'remove'],
    'update_technology_web_links',
  );
  assertKnownKeys(
    { state: 'handled', note: null, rows: [], filters: { severity: ['critical'] } },
    ['state', 'note', 'rows', 'filters'],
    'change_vulnerability_state',
  );
  assertKnownKeys({}, ['cve_id', 'technology', 'version'], 'rows');
}

/** One unknown key: the refusal names it, the tool, and every key the tool does take. */
function testOneUnknownKeyIsNamed() {
  const link = refusalOf(() =>
    assertKnownKeys({ technology: 'TEC-1', surprise: true }, ['technology', 'add', 'update', 'remove'], 'update_technology_web_links'),
  );
  assert.equal(link.message, 'Unknown field "surprise" for update_technology_web_links. Allowed: technology, add, update, remove.');

  const row = refusalOf(() =>
    assertKnownKeys({ cve_id: 'CVE-2026-0001', product: 'x' }, ['cve_id', 'technology', 'version'], 'rows'),
  );
  assert.equal(row.message, 'Unknown field "product" for rows. Allowed: cve_id, technology, version.');
}

/** Several unknown keys: the first one of the value names the refusal, the others stay out of it. */
function testSeveralUnknownKeysNameOnlyTheFirst() {
  const refusal = refusalOf(() =>
    assertKnownKeys({ surprise: true, another: 2, last: 3 }, ['technology', 'enabled', 'versions'], 'set_technology_vulnerability_alerts'),
  );
  assert.equal(refusal.message, 'Unknown field "surprise" for set_technology_vulnerability_alerts. Allowed: technology, enabled, versions.');
  assert.doesNotMatch(refusal.message, /another|last/);
}

function main() {
  testKnownKeysPass();
  testOneUnknownKeyIsNamed();
  testSeveralUnknownKeysNameOnlyTheFirst();
  console.log('ai-known-keys.spec: ok');
}

main();