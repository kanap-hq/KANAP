import * as assert from 'node:assert/strict';
import { AiProviderTestService } from '../ai-provider-test.service';
import { PROVIDER_TEST_MAX_RETRIES, PROVIDER_TEST_TIMEOUT_MS, PROVIDER_TEST_TOTAL_MS } from '../provider-test.constants';
import { AiProviderAdapter } from '../providers/ai-provider.types';

function createService(options?: {
  validate?: (snapshot: any) => string[];
  stream?: (params: any) => AsyncGenerator<any>;
  decrypt?: (value: string) => string;
}) {
  const adapter: AiProviderAdapter = {
    descriptor: {
      id: 'openai',
      label: 'OpenAI',
      description: 'Test adapter',
      capabilities: {
        supportsStreaming: true,
        supportsToolCalling: true,
        requiresApiKey: true,
        allowsCustomEndpoint: true,
      },
    },
    validateConfiguration: options?.validate ?? (() => []),
    createStream: options?.stream ?? (async function* () {
      yield { type: 'done' };
    }),
  };

  return {
    service: new AiProviderTestService(
      {
        decrypt: options?.decrypt ?? ((value: string) => value),
      } as any,
      {
        validate: (snapshot: any) => adapter.validateConfiguration(snapshot),
        get: () => adapter,
      } as any,
    ),
    adapter,
  };
}

// The test sends what it is given: no saved settings fill a missing field or key.
async function testSendsOnlyTheGivenSettings() {
  let capturedParams: any = null;
  let snapshot: any = null;
  const { service } = createService({
    validate: (given: any) => { snapshot = given; return []; },
    decrypt: () => assert.fail('nothing stored is decrypted'),
    stream: async function* (params: any) {
      capturedParams = params;
      yield { type: 'done', usage: { input_tokens: 1, output_tokens: 1 } };
    },
  });

  const result = await service.testProvider({
    llm_provider: 'openai',
    llm_model: 'gpt-4o-mini',
    llm_endpoint_url: '',
    llm_api_key: '',
  });

  assert.equal(result.ok, true);
  assert.equal(result.provider, 'openai');
  assert.equal(result.model, 'gpt-4o-mini');
  assert.equal(result.validation_errors.length, 0);
  assert.equal(typeof result.latency_ms, 'number');
  assert.deepEqual(snapshot, { llm_provider: 'openai', llm_model: 'gpt-4o-mini', llm_endpoint_url: null, has_llm_api_key: false });
  assert.equal(capturedParams.apiKey, null, 'no key given, none sent');
  assert.equal(capturedParams.timeoutMs, PROVIDER_TEST_TIMEOUT_MS);
  assert.equal(capturedParams.maxRetries, PROVIDER_TEST_MAX_RETRIES);
  assert.equal(capturedParams.messages.length, 1);
}

async function testReturnsValidationErrorsWithoutCallingProvider() {
  let called = false;
  const { service } = createService({
    validate: () => ['Provider is required.'],
    stream: async function* () {
      called = true;
      yield { type: 'done' };
    },
  });

  const result = await service.testProvider({});

  assert.equal(result.ok, false);
  assert.equal(result.message, 'Provider settings are incomplete.');
  assert.deepEqual(result.validation_errors, ['Provider is required.']);
  assert.equal(called, false);
}

// F1 SSRF: a private/internal custom endpoint fails the test WITHOUT calling the provider.
async function testRejectsInternalEndpointWithoutCallingProvider() {
  let called = false;
  const { service } = createService({
    stream: async function* () {
      called = true;
      yield { type: 'done' };
    },
  });

  const result = await service.testProvider({
    llm_provider: 'openai',
    llm_model: 'gpt-4o-mini',
    llm_api_key: 'sk-test',
    llm_endpoint_url: 'http://169.254.169.254/latest/meta-data/',
  });

  assert.equal(result.ok, false);
  assert.equal(called, false);
  assert.ok(/private or internal/i.test(String(result.message)));
}

async function testReturnsRuntimeFailureMessage() {
  const { service } = createService({
    validate: () => [],
    stream: async function* () {
      throw new Error('connection failed');
    },
  });

  const result = await service.testProvider({
    llm_provider: 'openai',
    llm_model: 'gpt-4o-mini',
    llm_api_key: 'provided-secret',
  });

  assert.equal(result.ok, false);
  assert.equal(result.message, 'connection failed');
  assert.equal(result.validation_errors.length, 0);
  assert.equal(typeof result.latency_ms, 'number');
}

// A registry model's test sends its reasoning effort; a provider that refuses the value fails the
// test with its own message.
async function testSendsTheReasoningEffortAndShowsARefusal() {
  const captured: any[] = [];
  const { service } = createService({
    stream: async function* (params: any) {
      captured.push(params);
      // As the OpenAI-compatible stream does for a refused call (openai-stream.util.spec).
      if (params.reasoningEffort === 'max') {
        throw new Error('AI provider request failed (HTTP 400): unknown variant `max` for reasoning_effort');
      }
      yield { type: 'done', usage: { input_tokens: 1, output_tokens: 1 } };
    },
  });
  const input = { llm_provider: 'openai', llm_model: 'deepseek-v4', llm_api_key: 'secret' };

  const accepted = await service.testProvider({ ...input, reasoning_effort: 'high' });
  assert.equal(accepted.ok, true);
  assert.equal(captured[0].reasoningEffort, 'high');

  const refused = await service.testProvider({ ...input, reasoning_effort: 'max' });
  assert.equal(refused.ok, false);
  assert.equal(refused.message, 'AI provider request failed (HTTP 400): unknown variant `max` for reasoning_effort');
  assert.equal(captured[1].reasoningEffort, 'max');

  // No effort set: nothing is sent, as before.
  await service.testProvider(input);
  assert.equal(captured[2].reasoningEffort, null);
}

// The result says which effort went out and whether the response reported reasoning tokens; a
// level the model does not accept is not sent, and the result says so.
async function testResultShowsTheEffortSentAndTheReasoningTokens() {
  const captured: any[] = [];
  const { service } = createService({
    stream: async function* (params: any) {
      captured.push(params);
      yield { type: 'text_delta', text: 'ok' };
      yield {
        type: 'done',
        usage: { input_tokens: 5, output_tokens: 16, ...(params.reasoningEffort ? { reasoning_tokens: 14 } : {}) },
      };
    },
  });

  const reasoned = await service.testProvider(
    { llm_provider: 'openai', llm_model: 'gpt-5.5', llm_api_key: 'secret', reasoning_effort: 'xhigh' },
  );
  assert.equal(reasoned.ok, true);
  assert.equal(reasoned.reasoning_effort_sent, 'xhigh');
  assert.equal(reasoned.reasoning_tokens, 14);

  const notSent = await service.testProvider(
    { llm_provider: 'anthropic', llm_model: 'claude-haiku-4-5', llm_api_key: 'secret', reasoning_effort: 'low' },
  );
  assert.equal(notSent.ok, true);
  assert.equal(captured[1].reasoningEffort, null, 'a model without effort gets none');
  assert.equal(notSent.reasoning_effort_sent, null);
  assert.equal(notSent.reasoning_tokens, null);
}

// An error after the first event still fails the test: the answer is read to its end.
async function testLateStreamErrorFailsTheTest() {
  const { service } = createService({
    stream: async function* () {
      yield { type: 'text_delta', text: 'o' };
      yield { type: 'error', message: 'stream broke' };
    },
  });
  const result = await service.testProvider(
    { llm_provider: 'openai', llm_model: 'gpt-5.5', llm_api_key: 'secret' },
  );
  assert.equal(result.ok, false);
  assert.equal(result.message, 'stream broke');
}

// A provider that never gives an event, and does not hear the abort: the test ends at its total time.
async function testASilentProviderEndsAtTheTotalTime() {
  let release: () => void = () => undefined;
  const silent = new Promise<void>((resolve) => { release = resolve; });
  const { service } = createService({
    stream: async function* () {
      await silent;
      yield { type: 'done' };
    },
  });
  const realSetTimeout = global.setTimeout;
  (global as any).setTimeout = (fn: () => void, ms?: number) => realSetTimeout(fn, ms === PROVIDER_TEST_TOTAL_MS ? 20 : ms);
  try {
    let late: NodeJS.Timeout | undefined;
    const result = await Promise.race([
      service.testProvider({ llm_provider: 'openai', llm_model: 'gpt-5.5', llm_api_key: 'secret' }),
      new Promise<never>((_resolve, reject) => { late = realSetTimeout(() => reject(new Error('the test never ended')), 2_000); }),
    ]).finally(() => clearTimeout(late));
    assert.deepEqual([result.ok, result.message], [false, 'The provider did not answer in time.']);
  } finally {
    global.setTimeout = realSetTimeout;
    release();
  }
}

async function run() {
  await testSendsOnlyTheGivenSettings();
  await testReturnsValidationErrorsWithoutCallingProvider();
  await testRejectsInternalEndpointWithoutCallingProvider();
  await testReturnsRuntimeFailureMessage();
  await testSendsTheReasoningEffortAndShowsARefusal();
  await testResultShowsTheEffortSentAndTheReasoningTokens();
  await testLateStreamErrorFailsTheTest();
  await testASilentProviderEndsAtTheTotalTime();
  console.log('ai-provider-test.service.spec: all assertions passed');
}

void run();
