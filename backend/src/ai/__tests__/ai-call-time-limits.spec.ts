import * as assert from 'node:assert/strict';
import { BadRequestException } from '@nestjs/common';
import { z } from 'zod';
import { withinTargetingTime } from '../control-plane/agent-control/ai-agent-control.service';
import { AiAgentLlmClient } from '../control-plane/agent-control/ai-agent-llm-client';

// What a person reads when a call ends on time: the failure of the connected tool stays its own,
// even when it comes late, and an agent whose model was too slow names the timeout that applied.

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function targeting() {
  // The tool fails by itself, told once the total time has passed.
  const own = new BadRequestException('GLPI refused the request.');
  await assert.rejects(() => withinTargetingTime(20)(async () => {
    const end = Date.now() + 40;
    while (Date.now() < end) { /* the process is busy: no timer runs */ }
    throw own;
  }), (error) => error === own);

  const bounded = withinTargetingTime(30);
  const inTime = (error: any) => error instanceof BadRequestException && error.message === 'The connected tool did not answer in time.';
  await assert.rejects(() => bounded(() => sleep(200)), inTime);
  let started = false;
  await assert.rejects(() => bounded(async () => { started = true; }), inTime);
  assert.equal(started, false, 'no call starts once the time is over');
}

async function agentModel(timeoutMs: number | null): Promise<string> {
  const provider = {
    descriptor: { id: 'openai' },
    async *createStream({ signal }: { signal: AbortSignal }) {
      if (!signal.aborted) await new Promise((resolve) => signal.addEventListener('abort', resolve, { once: true }));
    },
  };
  const client = new AiAgentLlmClient({
    tryResolve: async () => ({ source: 'registry', configId: 'cfg-1', provider: 'openai', model: 'm', endpointUrl: null, apiKey: 'k', timeoutMs }),
  } as any, { get: () => provider } as any);
  const result = await client.callStructuredJsonModel({ tenantId: 'tenant-1', agentId: 'agent-1', manager: {} } as any, {
    taskName: 'time_limit', systemPrompt: 'Return JSON.', userPayload: {}, schema: z.object({}), maxTokens: 10,
    timeoutEnvName: 'AI_TEST_TIME_LIMIT_MS', defaultTimeoutMs: 25,
  });
  assert.equal(result?.metadata.failure?.kind, 'timeout');
  return result!.metadata.failure!.message;
}

async function main() {
  // A failure awaited in the background keeps nothing alive: the process ends by itself or fails here.
  const guard = setTimeout(() => { console.error('no end'); process.exit(1); }, 10_000);
  await targeting();
  const own = await agentModel(20);
  assert.match(own, /timed out after 20ms/);
  assert.match(own, /this is the timeout set on the model, in the AI settings\.$/);
  assert.doesNotMatch(own, /AI_TEST_TIME_LIMIT_MS/);
  assert.match(await agentModel(null), /timed out after 25ms.*increase AI_TEST_TIME_LIMIT_MS/);
  clearTimeout(guard);
  console.log('ai-call-time-limits.spec.ts: ok');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
