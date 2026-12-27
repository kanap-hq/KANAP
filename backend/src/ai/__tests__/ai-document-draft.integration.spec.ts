// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import dataSource from '../../data-source';
import { closeMarkdownWorkers } from '../../common/markdown-worker';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import {
  createDocument, dropDraftTenant, read, request, seedDraftTenant, session, storedDocument, versions,
  type DraftTenant, type Person, type Request,
} from '../../knowledge/__tests__/document-draft.fixtures';
import { AiCapabilityRegistry } from '../control-plane/capability/ai-capability.registry';
import { AiToolRegistry } from '../ai-tool.registry';
import { AiDeleteMutationSupportService } from '../mutation/ai-delete-mutation-support.service';
import { AiDocumentMutationSupportService } from '../mutation/ai-document-mutation-support.service';
import type { AiMutationOperation } from '../mutation/ai-mutation-operation.types';
import { PublishDocumentAiMutationOperation } from '../mutation/operations/publish-document.ai-mutation-operation';
import { UpdateDocumentContentAiMutationOperation } from '../mutation/operations/update-document-content.ai-mutation-operation';
import { UpdateDocumentMetadataAiMutationOperation } from '../mutation/operations/update-document-metadata.ai-mutation-operation';
import { AiQueryExecutor } from '../query/ai-query.executor';

// The draft of a published document in the assistant: who reads it, where a write goes, what the
// card says, and the publication under approval. The agents read the published text.

const SPEC = 'ai-document-draft.integration.spec';
const NOTICE = /published text stays as it is until the document is published/;

const policy: any = {
  assertSurfaceAccess: async () => undefined,
  assertKnowledgeReadAccess: async () => undefined,
  listReadableEntityTypes: async () => [],
  listReadableFamilies: async () => ({ readable: [], meeting: new Set<string>() }),
  canReadKnowledge: async () => true,
  assertEntityTypeReadAccess: async () => undefined,
  readableResources: async () => new Set<string>(),
};

function contextOf(t: DraftTenant, person: Person, manager: any, surface: 'chat' | 'mcp' | 'internal' = 'chat'): any {
  return { tenantId: t.tenantId, userId: t.people[person], isPlatformHost: false, surface, authMethod: 'jwt', manager };
}

function toolsOf(r: Request) {
  return new AiToolRegistry(
    {} as any, r.knowledge, policy, {} as any, {} as any,
    { find: async () => ({ web_search_enabled: false }) } as any, {} as any,
    { hasExecutedUndoablePreviewInConversation: async () => false } as any,
    { listOperations: () => [], getOperationOrNull: () => null } as any,
  );
}

type Operation = new (support: AiDocumentMutationSupportService, knowledge: any) => AiMutationOperation<any>;

/** A card: prepared in one request. */
async function card(t: DraftTenant, Operation: Operation, input: Record<string, unknown>, person: Person = 'writer') {
  return request(t.tenantId, async (r) => {
    const operation = new Operation(new AiDocumentMutationSupportService(r.knowledge), r.knowledge);
    const prepared = await operation.prepareCreatePreview(contextOf(t, person, r.manager), operation.inputSchema.parse(input));
    return {
      id: 'preview-1', status: 'pending', tool_name: operation.toolName, conversation_id: null, tenant_id: t.tenantId, user_id: t.people[person],
      target_entity_type: prepared.targetEntityType, target_entity_id: prepared.targetEntityId,
      // As the database gives them back.
      mutation_input: JSON.parse(JSON.stringify(prepared.mutationInput)), current_values: JSON.parse(JSON.stringify(prepared.currentValues)),
    } as any;
  });
}

/** Its approval, in another. */
async function approveCard(t: DraftTenant, Operation: Operation, preview: any, person: Person = 'writer') {
  await request(t.tenantId, async (r) => {
    const operation = new Operation(new AiDocumentMutationSupportService(r.knowledge), r.knowledge);
    await operation.executePreview(contextOf(t, person, r.manager), preview);
  });
}

function shown(Operation: Operation, preview: any, status = 'pending', language: any = 'en') {
  return new Operation(new AiDocumentMutationSupportService({} as any), {} as any).presentPreview({ ...preview, status }, language);
}

async function testReading(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { title: 'Draft title', content_markdown: 'Unpublished text' });
  for (const surface of ['chat', 'mcp'] as const) {
    const as = (person: Person) => request(t.tenantId, (r) => (
      toolsOf(r).execute(contextOf(t, person, r.manager, surface), 'get_document', { document_id: doc.item_ref })
    )) as Promise<any>;
    const writer = await as('writer');
    assert.equal(writer.content_markdown, 'Published body');
    assert.equal(writer.draft.content_markdown, 'Unpublished text');
    assert.equal(writer.draft.title, 'Draft title');
    assert.equal(writer.draft.updated_by, 'Writer Tester');
    const reader = await as('reader');
    assert.equal('draft' in reader, false);
    assert.doesNotMatch(JSON.stringify(reader), /Unpublished/);
  }

  // An agent, whoever it acts for, and the record's detail: the published text only.
  const agent: any = await request(t.tenantId, async (r) => {
    const registry = new AiCapabilityRegistry(
      toolsOf(r), {} as any, {} as any, {} as any, {} as any, {} as any, undefined, policy, r.knowledge,
    );
    const context = contextOf(t, 'writer', r.manager, 'internal');
    const capability = await registry.resolve(context, 'get_document', '1.0.0', 'internal');
    return capability.handler(context, { document_id: doc.item_ref }, { surface: 'internal', trigger_kind: 'internal' } as any);
  });
  assert.equal(agent.content_markdown, 'Published body');
  assert.doesNotMatch(JSON.stringify(agent), /Unpublished|Draft title/);
  const detail = await request(t.tenantId, (r) => {
    const executor = Object.assign(Object.create(AiQueryExecutor.prototype), { knowledge: r.knowledge, policy });
    return executor.executeEntityDetail(contextOf(t, 'writer', r.manager), { entity_type: 'documents', entity_id: doc.id });
  });
  assert.match(JSON.stringify(detail), /Published body/);
  assert.doesNotMatch(JSON.stringify(detail), /Unpublished|Draft title/);
}

async function testWritesGoToTheDraft(t: DraftTenant) {
  const doc = await createDocument(t);
  const before = await storedDocument(t, doc.id);
  const Content = UpdateDocumentContentAiMutationOperation;

  const first = await card(t, Content, { document_id: doc.item_ref, content_markdown: 'From Kad' });
  assert.match(shown(Content, first).summary, NOTICE);
  assert.match(shown(Content, first, 'executed').summary, NOTICE);
  assert.match(shown(Content, first, 'pending', 'fr').summary, /brouillon/);
  assert.doesNotMatch(shown(Content, first, 'rejected').summary, NOTICE);
  await approveCard(t, Content, first);
  assert.deepEqual(await storedDocument(t, doc.id), before, 'the published document does not move');
  assert.equal((await read(t, doc.id, 'writer')).draft.content_markdown, 'From Kad');

  // The next one starts from the draft, and a draft saved since refuses it.
  const second = await card(t, Content, { document_id: doc.item_ref, content_markdown: 'From Kad, again' });
  assert.equal(shown(Content, second).changes.content.from, 'From Kad');
  await session(t, doc.id, 'writer', { content_markdown: 'Typed meanwhile' });
  await assert.rejects(approveCard(t, Content, second), /changed after the preview/);

  const Metadata = UpdateDocumentMetadataAiMutationOperation;
  const title = await card(t, Metadata, { document_id: doc.item_ref, title: 'Kad title' });
  assert.match(shown(Metadata, title).summary, NOTICE);
  await approveCard(t, Metadata, title);
  const after = await read(t, doc.id, 'writer');
  assert.equal(after.title, 'Procedure');
  assert.equal(after.draft.title, 'Kad title');
  assert.equal(after.draft.content_markdown, 'Typed meanwhile');
  const due = await card(t, Metadata, { document_id: doc.item_ref, review_due_at: '2030-01-31' });
  assert.doesNotMatch(shown(Metadata, due).summary, NOTICE, 'a date is not in the draft');
  await approveCard(t, Metadata, due);
  assert.ok((await read(t, doc.id, 'writer')).review_due_at);

  // A document never published: as before.
  const unpublished = await createDocument(t, { status: 'draft' });
  const direct = await card(t, Content, { document_id: unpublished.item_ref, content_markdown: 'Direct' });
  assert.doesNotMatch(shown(Content, direct).summary, NOTICE);
  await approveCard(t, Content, direct);
  assert.equal((await read(t, unpublished.id, 'writer')).content_markdown, 'Direct');
}

async function testPublication(t: DraftTenant) {
  const Publish = PublishDocumentAiMutationOperation;
  const doc = await createDocument(t);
  await assert.rejects(card(t, Publish, { document_id: doc.item_ref }), /nothing to publish/);
  await session(t, doc.id, 'writer', { content_markdown: 'Ready' });
  await assert.rejects(card(t, Publish, { document_id: doc.item_ref }, 'reader'), /not found/i);

  const stale = await card(t, Publish, { document_id: doc.item_ref });
  await session(t, doc.id, 'writer', { content_markdown: 'Ready now' });
  await assert.rejects(approveCard(t, Publish, stale), /changed after the preview/);

  const preview = await card(t, Publish, { document_id: doc.item_ref });
  const { changes, summary } = shown(Publish, preview);
  assert.equal(summary, `Publish ${doc.item_ref}.`);
  assert.deepEqual(changes, { content: { label: 'Content', from: 'Published body', to: 'Ready now', format: 'markdown' } });
  await approveCard(t, Publish, preview);
  const published = await read(t, doc.id, 'writer');
  assert.equal(published.content_markdown, 'Ready now');
  assert.equal(published.draft, null);
  assert.equal((await versions(t, doc.id, 'reader')).length, 2);
  const [audit] = await request(t.tenantId, ({ manager }) => manager.query(
    `SELECT source FROM audit_log WHERE tenant_id = $1 AND record_id = $2 ORDER BY created_at DESC LIMIT 1`, [t.tenantId, doc.id],
  ));
  assert.match(audit.source, /ai/, 'the history names the assistant');

  const unpublished = await createDocument(t, { status: 'draft' });
  const first = await card(t, Publish, { document_id: unpublished.item_ref });
  assert.deepEqual(shown(Publish, first).changes, { status: { label: 'Status', from: 'draft', to: 'published', format: 'text' } });
  await approveCard(t, Publish, first);
  assert.equal((await read(t, unpublished.id, 'writer')).status, 'published');
}

async function testDeletion(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'One' });
  const withSupport = <T>(fn: (support: AiDeleteMutationSupportService, context: any) => Promise<T>) => request(t.tenantId, (r) => {
    const support = Object.assign(Object.create(AiDeleteMutationSupportService.prototype), {
      knowledge: r.knowledge, policy, documentSupport: new AiDocumentMutationSupportService(r.knowledge),
    });
    return fn(support, contextOf(t, 'writer', r.manager));
  });
  const prepared = await withSupport((support, context) => support.prepare(context, 'documents', doc.item_ref));
  assert.equal(prepared.impact.counts.draft, 1);
  assert.equal(prepared.impact.counts.versions, 1);
  const preview: any = {
    id: 'preview-2', target_entity_type: 'documents', target_entity_id: doc.id, mutation_input: { entity_type: 'documents' },
    current_values: { updated_at: prepared.target.updatedAt, counts: prepared.impact.counts, hidden: prepared.impact.hidden },
  };
  await session(t, doc.id, 'writer', { content_markdown: 'Two' });
  await assert.rejects(withSupport((support, context) => support.execute(context, preview)), /changed after the preview/, 'a draft saved since');
  assert.equal((await read(t, doc.id, 'writer')).draft.content_markdown, 'Two');
}

async function run() {
  assertThrowawayDatabase(SPEC);
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, SPEC);
  const failures: string[] = [];
  const t = await seedDraftTenant();
  try {
    for (const test of [testReading, testWritesGoToTheDraft, testPublication, testDeletion]) {
      try {
        await test(t);
        console.log(`  ok ${test.name}`);
      } catch (error) {
        failures.push(`${test.name}: ${(error as Error).stack}`);
      }
    }
  } finally {
    await dropDraftTenant(t.tenantId).catch((error) => failures.push(`cleanup: ${error.message}`));
    await dataSource.destroy();
    await closeMarkdownWorkers();
  }
  if (failures.length) throw new Error(`${SPEC}: ${failures.length} failing\n${failures.join('\n')}`);
  console.log(`${SPEC}: ok`);
}

void run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
