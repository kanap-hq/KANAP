// The runner goes to its end in a workspace with no ticketing connection: the API refuses the demo
// agent there, and every other refusal still stops the run.
//
//   node --test backend/fixtures/fromage-co/__tests__/demo-agent.test.mjs

import test from 'node:test';
import assert from 'node:assert/strict';
import { createDemoAgent } from '../sample-story.mjs';

const refusal = (code) => Object.assign(new Error('refused (403)'), { status: 403, payload: { code } });

test('the demo agent is left out where its ticketing tool is not connected', async () => {
  assert.deepEqual(await createDemoAgent(async () => ({ agent_definition: { id: 'agent-1' } })), { id: 'agent-1' });
  assert.equal(await createDemoAgent(async () => { throw refusal('AGENT_TICKETING_CONNECTION_MISSING'); }), null);
  await assert.rejects(createDemoAgent(async () => { throw refusal('MODULE_RIGHT_REQUIRED'); }), /refused/);
});
