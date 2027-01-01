import 'dotenv/config';
import { QueryRunner } from 'typeorm';
import { AiExecutionContextWithManager } from '../ai.types';
import { AiCapabilityRegistry } from '../control-plane/capability/ai-capability.registry';
import { TICKETING_TICKET_ATTACHMENT_READ_CAPABILITY } from '../control-plane/capability/capability-contract';
import { AiCapabilityDispatcherService } from '../control-plane/dispatcher/ai-capability-dispatcher.service';
import { AiEvidenceService } from '../control-plane/evidence/ai-evidence.service';
import { GlpiTicketingProvider } from '../control-plane/providers/glpi-ticketing.provider';
import { GlpiService } from '../glpi/glpi.service';
import { assert, inRolledBackTransaction, runSpecs, seedTenant } from '../../spend/__tests__/round-inputs.fixtures';

// An item a tool leaves aside for a reason of its own (an image of another ticket, a missing
// right, a document that is gone, a format or a size that is refused) is a skipped call: the run
// keeps its result. A provider that does not answer, or refuses the credentials, fails the run.
// @database-spec: opens the data-source through runSpecs, so it runs on a database lane.

process.env.SSRF_ALLOWED_HOSTS = 'glpi.internal';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const TICKET_59 = [{ itemtype: 'Ticket', items_id: 59 }];
const RIGHT_MISSING = () => json(['ERROR_RIGHT_MISSING', 'Vous n\'avez pas les droits requis.'], 403);
const ITEM_GONE = () => json(['ERROR_ITEM_NOT_FOUND', 'Élément introuvable'], 404);
const unreachable = () => { throw new TypeError('fetch failed'); };

// Document number -> the answer of GLPI, for its links then for its file.
const LINKS: Record<string, () => Response> = {
  3: () => json([{ itemtype: 'Ticket', items_id: 60 }]),
  4: RIGHT_MISSING,
  5: ITEM_GONE,
  // Linked to a follow-up whose reading gets no answer.
  10: () => json([{ itemtype: 'ITILFollowup', items_id: 201 }]),
  11: unreachable,
};
const file = (type: string, headers: Record<string, string> = {}) => () => new Response(Buffer.from('image'), { headers: { 'content-type': type, ...headers } });
const FILES: Record<string, () => Response> = {
  6: RIGHT_MISSING,
  7: ITEM_GONE,
  8: file('application/pdf'),
  9: file('image/png', { 'content-length': '99000000' }),
  12: () => json(['ERROR_SESSION_TOKEN_INVALID', 'session_token semble incorrect'], 401),
};

async function withGlpi(session: () => Response, fn: () => Promise<void>) {
  const originalFetch = global.fetch;
  global.fetch = (async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname.replace('/apirest.php/', '');
    if (path === 'initSession') return session();
    if (path === 'getFullSession' || path === 'killSession') return json({});
    if (path.startsWith('ITILFollowup/')) return unreachable();
    const [, id, links] = path.match(/^Document\/(\d+)(\/Document_Item)?$/) ?? [];
    return links ? (LINKS[id] ?? (() => json(TICKET_59)))() : (FILES[id] ?? file('image/png'))();
  }) as typeof fetch;
  try {
    await fn();
  } finally {
    global.fetch = originalFetch;
  }
}

function dispatcher(): AiCapabilityDispatcherService {
  const none = {} as any;
  const glpi = new GlpiService(
    { find: async () => ({ glpi_url: 'https://glpi.internal', glpi_user_token_encrypted: 'token', glpi_app_token_encrypted: null }) } as any,
    { decrypt: (value: string) => value } as any,
  );
  const provider = new GlpiTicketingProvider(none, glpi);
  const registry = new AiCapabilityRegistry(none, none, none, none, { ticketing: async () => provider } as any, none);
  return new AiCapabilityDispatcherService(none, none, none, registry, new AiEvidenceService(none), { assertNotPaused: async () => undefined } as any, none, none);
}

/** Reads each document in one run, as an agent does for the images of a ticket. */
async function readImages(runner: QueryRunner, tenantId: string, documents: number[]) {
  const context = { tenantId, userId: null, isPlatformHost: false, surface: 'chat', authMethod: 'jwt', manager: runner.manager } as unknown as AiExecutionContextWithManager;
  const service = dispatcher();
  let runId: string | undefined;
  const calls: Array<{ status: string; reason: string | null; error: string | null; evidence: number; code: string | null }> = [];
  for (const [index, document] of documents.entries()) {
    const result = await service.execute<any>(context, {
      capabilityName: TICKETING_TICKET_ATTACHMENT_READ_CAPABILITY,
      input: { ticket_id: '59', target: document ? `/front/document.send.php?docid=${document}` : 'https://elsewhere.example/logo.png' },
      execution: { surface: 'internal', trigger_kind: 'internal', runId, stepIndex: index + 1 },
    });
    runId = result.run_id;
    const [call] = await runner.query(
      `SELECT tool.status, step.status AS step_status, tool.metadata_json->'skipped'->>'reason' AS reason, tool.error_message AS error,
              (SELECT count(*)::int FROM ai_evidence e WHERE e.tenant_id = tool.tenant_id AND e.tool_execution_id = tool.id) AS evidence
         FROM ai_tool_executions tool JOIN ai_run_steps step ON step.tenant_id = tool.tenant_id AND step.id = tool.step_id
        WHERE tool.tenant_id = $1 AND tool.id = $2`,
      [tenantId, result.tool_execution_id],
    );
    assert.equal(call.step_status, call.status);
    calls.push({ status: call.status, reason: call.reason, error: call.error, evidence: call.evidence, code: result.output.errorCode ?? null });
  }
  const [run] = await runner.query(`SELECT status FROM ai_runs WHERE tenant_id = $1 AND id = $2`, [tenantId, runId]);
  return { run: run.status as string, calls };
}

async function testSkippedItemKeepsTheResultOfTheRun() {
  await withGlpi(() => json({ session_token: 'session' }), () => inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-skipped-item');
    const cases: Array<[number, string, string]> = [
      [3, 'not_linked', 'another ticket'],
      [0, 'not_linked', 'another address'],
      [4, 'right_missing', 'the account may not read the links'],
      [6, 'right_missing', 'the account may not read the file'],
      [5, 'gone', 'the document is gone'],
      [7, 'gone', 'the file is gone'],
      [8, 'format', 'a file that is no image'],
      [9, 'too_large', 'a file over the limit'],
    ];
    for (const [document, reason, what] of cases) {
      const { run, calls: [read, skipped] } = await readImages(runner, tenantId, [1, document]);
      assert.equal(read.status, 'completed');
      assert.equal(run, 'completed', `${what}: the run keeps its result`);
      assert.deepEqual([skipped.status, skipped.reason, skipped.error, skipped.evidence], ['skipped', reason, null, 0], what);
      if (reason === 'right_missing') assert.equal(skipped.code, 'forbidden', 'the note can say the images are not readable');
    }
    assert.equal((await readImages(runner, tenantId, [3])).run, 'completed', 'a run of this single call');
    const [failures] = await runner.query(
      `SELECT count(*)::int AS n FROM ai_tool_executions WHERE tenant_id = $1 AND status IN ('failed', 'provider_error')`, [tenantId]);
    assert.equal(failures.n, 0, 'nothing the failure counts read');
  }));
}

async function testProviderFailureStillFailsTheRun() {
  await inRolledBackTransaction(async (runner) => {
    const tenantId = await seedTenant(runner, 'ai-provider-down');
    const failed = async (documents: number[], code: string, what: string) => {
      const { run, calls } = await readImages(runner, tenantId, documents);
      const last = calls[calls.length - 1];
      assert.deepEqual([last.status, last.code, run], ['provider_error', code, 'provider_error'], what);
      assert.ok(last.error, `${what}: its message is kept`);
    };
    await withGlpi(() => json({ session_token: 'session' }), async () => {
      await failed([1, 11], 'provider_unavailable', 'GLPI stops answering');
      await failed([10], 'provider_unavailable', 'GLPI stops answering on the message that shows the image');
      await failed([12], 'unauthorized', 'the session is refused');
      assert.equal((await readImages(runner, tenantId, [11, 3])).run, 'provider_error', 'a skipped item does not hide an earlier failure');
    });
    await withGlpi(unreachable, () => failed([1], 'provider_unavailable', 'GLPI cannot be reached'));
    await withGlpi(() => json(['ERROR_GLPI_LOGIN_USER_TOKEN', 'user_token invalide'], 401), () => failed([1], 'unauthorized', 'the token is refused'));
    await withGlpi(RIGHT_MISSING, () => failed([1], 'forbidden', 'no session for this account'));
  });
}

runSpecs('ai-skipped-item.integration.spec', [
  ['an item left aside keeps the result of the run', testSkippedItemKeepsTheResultOfTheRun],
  ['a provider failure still fails the run', testProviderFailureStillFailsTheRun],
]);
