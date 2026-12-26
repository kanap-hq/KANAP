// @database-spec
// @throwaway-db-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import dataSource from '../../data-source';
import { REQUIRE_LEVEL_KEY } from '../../auth/require-level.decorator';
import { collectAliveInlineAttachmentIds } from '../../cleanup/orphaned-attachment-cleanup.service';
import { closeMarkdownWorkers } from '../../common/markdown-worker';
import { assertThrowawayConnection, assertThrowawayDatabase } from '../../common/__tests__/throwaway-database';
import { KnowledgeController } from '../knowledge.controller';
import {
  createDocument,
  dropDraftTenant,
  publish,
  read,
  refused,
  request,
  seedDraftTenant,
  session,
  storedDocument,
  versions,
  type DraftTenant,
  type Person,
} from './document-draft.fixtures';

// The draft of a published document, its publication, the automatic versions and the review of
// chosen people. The `documents` row is what the search, the assistant, the agents and the exports
// read: a draft leaves it untouched until "Publish". Each request is its own committed transaction.

const SPEC = 'document-draft-publish.integration.spec';

function testRouteLevels() {
  for (const method of ['publish', 'discardDraft', 'revert'] as const) {
    assert.deepEqual(
      Reflect.getMetadata(REQUIRE_LEVEL_KEY, (KnowledgeController.prototype as any)[method]),
      { resource: 'knowledge', level: 'member' },
      `${method} has the level of update`,
    );
  }
}

async function testTextGoesToTheDraft(t: DraftTenant) {
  const target = await createDocument(t, { title: 'Cited' });
  const doc = await createDocument(t);
  const before = await storedDocument(t, doc.id);

  // The same text creates no draft; neither do unchanged properties write the document.
  const same = await session(t, doc.id, 'writer', {
    title: 'Procedure', content_markdown: 'Published body', status: 'published', folder_id: null, review_due_at: null,
  });
  assert.equal(same.draft, null, 'the published text sent again creates no draft');
  assert.deepEqual(await storedDocument(t, doc.id), before, 'nothing is written');

  const saved = await session(t, doc.id, 'writer', {
    title: 'New title', summary: 'New summary', content_markdown: `See /knowledge/DOC-${target.item_number}`, status: 'published', save_mode: 'manual',
  });
  assert.equal(saved.title, 'Procedure', 'the current fields keep the published text');
  assert.equal(saved.content_markdown, 'Published body');
  assert.equal(saved.draft.title, 'New title');
  const first = saved.draft.revision;
  assert.ok(Number.isInteger(first) && first >= 1 && first <= 1_000_000_000, 'the first revision is drawn at random');
  assert.equal(saved.draft.updated_by, t.people.writer);
  assert.equal(saved.draft.updated_by_name, 'Writer Tester');
  assert.deepEqual(await storedDocument(t, doc.id), before, 'a draft touches no revision, date, audit, activity or citation');
  assert.equal((await versions(t, doc.id)).length, 1, 'a manual save of a draft makes no version');

  // A property is written directly, beside the draft.
  const due = await session(t, doc.id, 'writer', { review_due_at: '2030-01-31', content_markdown: 'Second draft' });
  assert.equal(due.revision, before.revision + 1);
  assert.equal(due.content_markdown, 'Published body');
  assert.equal(due.draft.content_markdown, 'Second draft');
  assert.equal(due.draft.revision, first + 1);
  const contributors = await session(t, doc.id, 'writer', { contributors: [{ user_id: t.people.writer, role: 'owner', is_primary: true }] });
  assert.equal(contributors.revision, due.revision, 'the same contributors write nothing');

  // Back to the published text: nothing is left to publish.
  const back = await session(t, doc.id, 'writer', { title: 'Procedure', summary: before.summary, content_markdown: 'Published body' });
  assert.equal(back.draft, null, 'a draft that says what is published goes');

  // A document never published is written as before, by a client that knows nothing of drafts.
  const unpublished = await createDocument(t, { status: 'draft' });
  const direct = await session(t, unpublished.id, 'writer', { content_markdown: 'Direct', save_mode: 'manual' });
  assert.equal(direct.content_markdown, 'Direct');
  assert.equal(direct.draft, null);
  assert.equal(direct.revision, unpublished.revision + 1);
  assert.equal(direct.current_version_number, 2);
}

async function testDraftConflicts(t: DraftTenant) {
  const doc = await createDocument(t);
  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, t.people.writer, { manager }));
  const save = (body: Record<string, unknown>) => request(t.tenantId, ({ knowledge, manager }) => knowledge.update(
    doc.id, { revision: doc.revision, save_mode: 'autosave', ...body }, t.people.writer, token, { manager },
  ));
  await refused(save({ content_markdown: 'A', draft_revision: 1 }), 409, 'a draft that is gone');
  const first = (await save({ content_markdown: 'A' })).draft.revision;
  await refused(save({ content_markdown: 'B' }), 409, 'a draft the client did not read');
  await save({ content_markdown: 'B', draft_revision: first });
  await refused(save({ content_markdown: 'C', draft_revision: first }), 409, 'an old revision of the draft');
  await refused(save({ status: 'draft' }), 409, 'leaving "published" takes the draft: its revision is read');
  const publishWith = (body: Record<string, unknown>, person: Person = 'writer') => request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.publish(doc.id, body, t.people[person], { manager })
  ));
  await refused(publishWith({ revision: doc.revision }), 409, 'publish without the revision of the draft');
  await refused(publishWith({ revision: doc.revision + 1, draft_revision: first + 1 }), 409, 'publish with another revision');
  await refused(publishWith({ draft_revision: first + 1 }), 400, 'publish without a revision');
  await refused(publishWith({ revision: doc.revision, draft_revision: first + 1 }, 'colleague'), 423, 'the lock of someone else');
  await refused(publishWith({ revision: doc.revision, draft_revision: first + 1 }, 'reader'), 404, 'a reader, as `update` refuses one');
}

async function testWhoReadsTheDraft(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Secret draft one' });
  await session(t, doc.id, 'colleague', { content_markdown: 'Secret draft two' });
  assert.equal((await read(t, doc.id, 'colleague')).draft.content_markdown, 'Secret draft two');

  const asReader = await read(t, doc.id, 'reader');
  assert.equal(asReader.draft, null);
  assert.equal(asReader.content_markdown, 'Published body');
  assert.doesNotMatch(JSON.stringify(asReader), /Secret/);

  // The state before the second session is the first draft: an automatic version, for writers only.
  const all = await versions(t, doc.id);
  const automatic = all.find((version) => version.version_number === null);
  assert.equal(automatic.content_markdown, 'Secret draft one');
  assert.deepEqual((await versions(t, doc.id, 'reader')).map((version) => version.version_number), [1]);
  const versionAs = (person: Person, ref: string | number) => request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.getVersion(doc.id, ref, { manager, userId: t.people[person] })
  ));
  assert.equal((await versionAs('colleague', automatic.id)).id, automatic.id);
  assert.equal((await versionAs('reader', 1)).version_number, 1);
  await refused(versionAs('reader', automatic.id), 404, 'a reader does not read an automatic version');
  await refused(versionAs('writer', 'nonsense'), 404, 'neither a number nor an id');
  const compareAs = (person: Person) => request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.compareVersions(doc.id, 1, automatic.id, { manager, userId: t.people[person] })
  ));
  assert.equal((await compareAs('writer')).changed.content_markdown, true);
  await refused(compareAs('reader'), 404, 'a reader does not compare with an automatic version');

  // The export writes the published text, for a writer too.
  const exported = await request(t.tenantId, async ({ knowledge, manager }) => {
    (knowledge as any).exportService = { exportMarkdown: async (markdown: string) => markdown };
    return knowledge.exportDocument(doc.id, 'pdf', { manager, userId: t.people.writer });
  });
  assert.equal(exported, 'Published body');
}

/** The light reading of an open page: what it says to each person, and that it says nothing of a draft to a reader. */
async function testStateOfAnOpenPage(t: DraftTenant) {
  assert.deepEqual(
    Reflect.getMetadata(REQUIRE_LEVEL_KEY, (KnowledgeController.prototype as any).getState),
    { resource: 'knowledge', level: 'reader' },
  );
  const state = (id: string, person: Person, of = t) => request(of.tenantId, ({ knowledge, manager }) => (
    knowledge.getState(id, { manager, userId: of.people[person] })
  ));
  const doc = await createDocument(t);
  const without = await state(doc.id, 'reader');
  assert.deepEqual(without, { revision: doc.revision, draft_revision: null, edit_lock: null });

  const { draft } = await session(t, doc.id, 'writer', { content_markdown: 'Secret draft' });
  assert.deepEqual(await state(doc.id, 'reader'), without, 'a reader is told nothing of a draft');
  assert.deepEqual(await state(`DOC-${doc.item_number}`, 'colleague'), { ...without, draft_revision: draft.revision });

  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, t.people.writer, { manager }));
  const { edit_lock: lock } = await state(doc.id, 'colleague');
  assert.equal(lock?.holder_user_id, t.people.writer);
  assert.equal(lock?.holder_name, 'Writer Tester');
  assert.deepEqual(lock, (await read(t, doc.id, 'colleague')).edit_lock, 'the lock as the document gives it');
  await request(t.tenantId, ({ knowledge, manager }) => knowledge.releaseLock(doc.id, t.people.writer, token, { manager }));

  // The reviewer of the review in progress reads the draft; the other readers learn nothing of either.
  await request(t.tenantId, ({ workflows, manager }) => workflows.requestWorkflowReview(
    doc.id, { revision: doc.revision, draft_revision: draft.revision, reviewer_ids: [t.people.reviewer] }, t.people.writer, null, { manager },
  ));
  assert.equal((await state(doc.id, 'reviewer')).draft_revision, draft.revision);
  assert.deepEqual(await state(doc.id, 'approver'), without);
  assert.deepEqual(Object.keys(await state(doc.id, 'approver')), Object.keys(without));
  await request(t.tenantId, ({ workflows, manager }) => workflows.cancelWorkflowReview(doc.id, t.people.writer, null, { manager }));
  assert.equal((await state(doc.id, 'reviewer')).draft_revision, null, 'nor the reviewer once the review is over');

  const published = await publish(t, doc.id);
  assert.deepEqual(await state(doc.id, 'reader'), { ...without, revision: published.revision });

  // The access of `get`: another tenant, and a library closed to the person.
  const other = await seedDraftTenant();
  try {
    await refused(state(doc.id, 'writer', other), 404, 'another tenant finds no document');
  } finally {
    await dropDraftTenant(other.tenantId);
  }
  await request(t.tenantId, ({ manager }) => manager.query(
    `UPDATE document_libraries SET access_mode = 'restricted' WHERE tenant_id = $1 AND id = $2`, [t.tenantId, t.libraryId],
  ));
  try {
    const status = (error: any) => error.getStatus();
    const refusal = await read(t, doc.id, 'reader').then(() => null, status);
    assert.ok([403, 404].includes(refusal), 'a closed library is read by its members only');
    assert.equal(await state(doc.id, 'reader').then(() => null, status), refusal, 'refused as the document is');
  } finally {
    await request(t.tenantId, ({ manager }) => manager.query(
      `UPDATE document_libraries SET access_mode = 'default' WHERE tenant_id = $1 AND id = $2`, [t.tenantId, t.libraryId],
    ));
  }
}

/** A text that comes whole in place of another (an import) leaves the one before in the automatic versions. */
async function testAnImportKeepsTheTextBefore(t: DraftTenant) {
  for (const status of ['draft', 'published']) {
    const doc = await createDocument(t, { status });
    const saved = await session(
      t, doc.id, 'writer', { content_markdown: 'Typed' }, { content_markdown: 'Typed, then more' },
      { content_markdown: 'Imported', replaces_text: true }, { content_markdown: 'Imported, then more' },
    );
    assert.equal((saved.draft ?? saved).content_markdown, 'Imported, then more');
    const automatic = (await versions(t, doc.id)).filter((version) => version.version_number === null);
    assert.deepEqual(automatic.map((version) => [version.content_markdown, version.change_note]), [['Typed, then more', 'Before import']], status);
    assert.equal(saved.current_version_number, 1, 'no numbered version');
  }
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Published body', replaces_text: true });
  assert.equal((await versions(t, doc.id)).length, 1, 'the same text replaces nothing');
}

async function testAnotherTenantReadsNothing(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Tenant secret' });
  const other = await seedDraftTenant();
  try {
    const rows = await request(other.tenantId, ({ manager }) => manager.query('SELECT 1 FROM document_drafts WHERE document_id = $1', [doc.id]));
    assert.equal(rows.length, 0, 'the policy hides the row');
    await refused(read(other, doc.id, 'writer'), 404, 'another tenant finds no document');
    await refused(request(other.tenantId, ({ knowledge, manager }) => (
      knowledge.publish(doc.id, { revision: 1, draft_revision: 1 }, other.people.writer, { manager })
    )), 404, 'nor publishes it');
    await assert.rejects(
      request(other.tenantId, ({ manager }) => manager.query(
        `INSERT INTO document_drafts (tenant_id, document_id, title) VALUES ($1, $2, 'x')`, [t.tenantId, doc.id],
      )),
      /row-level security/,
    );
  } finally {
    await dropDraftTenant(other.tenantId);
  }
}

async function testPublish(t: DraftTenant) {
  const target = await createDocument(t, { title: 'Cited' });
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { title: 'New title', content_markdown: `# Zanzibar\n\n/knowledge/DOC-${target.item_number}` });
  const before = await storedDocument(t, doc.id);

  const published = await publish(t, doc.id);
  assert.equal(published.title, 'New title');
  assert.equal(published.draft, null);
  assert.equal(published.revision, before.revision + 1);
  assert.equal(published.current_version_number, 2);
  const after = await storedDocument(t, doc.id);
  assert.match(after.content_plain, /Zanzibar/);
  assert.doesNotMatch(after.content_plain, /#/, 'the search text is computed');
  assert.equal(after.audits, before.audits + 1);
  assert.equal(after.activities, before.activities + 1);
  assert.equal(after.citations, 1);
  assert.ok(new Date(after.published_at) > new Date(before.published_at));

  const again = await publish(t, doc.id);
  assert.equal(again.revision, published.revision, 'nothing to publish writes nothing');
  assert.deepEqual(await storedDocument(t, doc.id), after);

  // A draft brought back to the published text goes without a new version.
  await session(t, doc.id, 'writer', { title: 'Other' }, { title: 'New title' });
  assert.equal((await publish(t, doc.id)).draft, null);
  assert.deepEqual(await storedDocument(t, doc.id), after);

  // A document never published, by the route and by `PATCH status`: the same result.
  const byRoute = await createDocument(t, { status: 'draft' });
  const byStatus = await createDocument(t, { status: 'draft' });
  await session(t, byRoute.id, 'writer', { content_markdown: 'First text' });
  const first = await publish(t, byRoute.id);
  const second = await session(t, byStatus.id, 'writer', { content_markdown: 'First text', status: 'published' });
  for (const result of [first, second]) {
    assert.equal(result.status, 'published');
    assert.ok(result.published_at);
    assert.equal(result.current_version_number, 2);
  }
}

async function testLeavingPublished(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Draft text' });

  const archived = await session(t, doc.id, 'writer', { status: 'archived' });
  assert.equal(archived.content_markdown, 'Published body');
  assert.equal(archived.draft.content_markdown, 'Draft text', 'archived keeps the draft apart');
  const edited = await session(t, doc.id, 'writer', { content_markdown: 'Draft text two' });
  assert.equal(edited.draft.content_markdown, 'Draft text two', 'a document that has a draft writes to it');

  const back = await session(t, doc.id, 'writer', { status: 'published' });
  assert.equal(back.content_markdown, 'Draft text two', '`PATCH status: published` publishes the draft');
  assert.equal(back.draft, null);
  assert.equal(back.current_version_number, 2);

  await session(t, doc.id, 'writer', { content_markdown: 'Draft text three' });
  const unpublished = await session(t, doc.id, 'writer', { status: 'draft' });
  assert.equal(unpublished.status, 'draft');
  assert.equal(unpublished.content_markdown, 'Draft text three', 'the draft becomes the text of the document');
  assert.equal(unpublished.draft, null);
  assert.equal((await storedDocument(t, doc.id)).content_plain, 'Draft text three');
}

async function testDiscard(t: DraftTenant) {
  const doc = await createDocument(t);
  const before = await storedDocument(t, doc.id);
  const { revision: abandoned } = (await session(t, doc.id, 'writer', { content_markdown: 'Abandoned text' })).draft;
  const discard = (body: Record<string, unknown>, person: Person = 'colleague') => request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.discardDraft(doc.id, body, t.people[person], { manager })
  ));
  await refused(discard({ draft_revision: abandoned }, 'reader'), 404, 'a reader discards nothing');
  await refused(discard({}), 409, 'the revision of the draft is asked for');
  const result = await discard({ draft_revision: abandoned });
  assert.equal(result.draft, null);
  assert.equal(result.content_markdown, 'Published body');
  assert.deepEqual(await storedDocument(t, doc.id), before);
  const [kept] = await versions(t, doc.id);
  assert.equal(kept.version_number, null);
  assert.equal(kept.content_markdown, 'Abandoned text');
  assert.equal(kept.change_note, 'Draft discarded');

  // The draft written next is another one: a client left on the first does not write over it.
  const next = (await session(t, doc.id, 'colleague', { content_markdown: 'Another draft' })).draft;
  assert.notEqual(next.revision, abandoned);
  await refused(session(t, doc.id, 'writer', { content_markdown: 'Late', draft_revision: abandoned }), 409, 'the discarded draft');
}

/** Moves the automatic versions of a document into the past, as if time had gone by. */
async function age(t: DraftTenant, id: string, minutes: number) {
  await request(t.tenantId, ({ manager }) => manager.query(
    `UPDATE document_versions SET created_at = created_at - $3 * interval '1 minute' WHERE tenant_id = $1 AND document_id = $2`,
    [t.tenantId, id, minutes],
  ));
}

async function testAutomaticVersions(t: DraftTenant) {
  const doc = await createDocument(t, { status: 'draft', content_markdown: 'v1' });
  const automatic = async () => (await versions(t, doc.id)).filter((version) => version.version_number === null);

  await session(t, doc.id, 'writer', { content_markdown: 'a' }, { content_markdown: 'b' }, { content_markdown: 'c' });
  assert.equal((await automatic()).length, 0, 'the state before is version 1, and the session goes on');
  await session(t, doc.id, 'writer', { summary: 'S' }, { content_markdown: 'd' });
  assert.deepEqual((await automatic()).map((version) => version.content_markdown), ['c'], 'one per session: the state before it');
  assert.equal((await automatic())[0].content_plain, 'c');
  await session(t, doc.id, 'writer', { content_markdown: 'e' });
  assert.equal((await automatic()).length, 1, 'less than ten minutes after the last one');
  await age(t, doc.id, 11);
  await session(t, doc.id, 'writer', { review_due_at: '2030-01-31' });
  assert.equal((await automatic()).length, 1, 'a property is not the text');
  await session(t, doc.id, 'writer', { content_markdown: 'f' });
  assert.deepEqual((await automatic()).map((version) => version.content_markdown), ['e', 'c']);
  assert.equal((await read(t, doc.id, 'writer')).current_version_number, 1, 'the numbering does not move');

  for (let index = 0; index < 22; index += 1) {
    await age(t, doc.id, 11);
    await session(t, doc.id, 'writer', { content_markdown: `text ${index}` });
  }
  const kept = await automatic();
  assert.equal(kept.length, 20, 'twenty at most');
  assert.equal(kept[0].content_markdown, 'text 20');
  assert.ok(!kept.some((version) => version.content_markdown === 'c'), 'the oldest ones go');

  // A numbered version made now follows the numbering, whatever the automatic ones.
  const manual = await session(t, doc.id, 'writer', { content_markdown: 'numbered', save_mode: 'manual' });
  assert.equal(manual.current_version_number, 2);
}

async function testRestore(t: DraftTenant) {
  const restore = async (id: string, ref: string | number) => {
    const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(id, t.people.writer, { manager }));
    const result: any = await request(t.tenantId, ({ knowledge, manager }) => knowledge.revert(id, ref, t.people.writer, token, { manager }));
    await request(t.tenantId, ({ knowledge, manager }) => knowledge.releaseLock(id, t.people.writer, token, { manager }));
    return result;
  };

  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Two' });
  await publish(t, doc.id);
  await session(t, doc.id, 'writer', { content_markdown: 'Three' });
  const before = await storedDocument(t, doc.id);
  const restored = await restore(doc.id, 1);
  assert.equal(restored.content_markdown, 'Two', 'a published document keeps its text');
  assert.equal(restored.draft.content_markdown, 'Published body', 'the restored text goes to the draft');
  assert.deepEqual(await storedDocument(t, doc.id), before);
  const [kept] = await versions(t, doc.id);
  assert.equal(kept.version_number, null);
  assert.equal(kept.content_markdown, 'Three', 'the replaced text is kept');
  assert.equal((await restore(doc.id, kept.id)).draft.content_markdown, 'Three', 'an automatic version restores by its id');

  const unpublished = await createDocument(t, { status: 'draft' });
  await session(t, unpublished.id, 'writer', { content_markdown: '# Later' });
  const direct = await restore(unpublished.id, 1);
  assert.equal(direct.content_markdown, 'Published body');
  assert.equal(direct.draft, null);
  const later = (await versions(t, unpublished.id)).find((version) => version.content_markdown === '# Later');
  assert.equal(later.version_number, null, 'the text never numbered is kept');
  await restore(unpublished.id, later.id);
  const stored = await storedDocument(t, unpublished.id);
  assert.equal(stored.content_markdown, '# Later');
  assert.equal(stored.content_plain, 'Later', 'with its search text');
  const [entry] = await auditEntries(t, unpublished.id);
  assert.equal(entry.action, 'update', 'a restored text is in the history');
  assert.equal(entry.user_id, t.people.writer);
  assert.deepEqual([entry.before_json.content_markdown, entry.after_json.content_markdown], ['Published body', '# Later']);
}

function auditEntries(t: DraftTenant, id: string): Promise<any[]> {
  return request(t.tenantId, ({ manager }) => manager.query(
    `SELECT action, user_id, before_json, after_json FROM audit_log WHERE tenant_id = $1 AND record_id = $2 ORDER BY created_at DESC, id DESC`,
    [t.tenantId, id],
  ));
}

type ReviewAct = { as: Person; run: (r: any, id: string, userId: string) => Promise<any> };

async function act(t: DraftTenant, id: string, { as, run }: ReviewAct) {
  return request(t.tenantId, async (r) => ({ document: await run(r, id, t.people[as]), emails: r.emails }));
}

const ask = (body: Record<string, unknown>): ReviewAct => ({
  as: 'writer', run: ({ workflows, manager }, id, userId) => workflows.requestWorkflowReview(id, body, userId, 'https://x.test', { manager }),
});
const approve = (as: Person, body: Record<string, unknown> = {}): ReviewAct => ({
  as, run: ({ workflows, manager }, id, userId) => workflows.approveWorkflow(id, body, userId, 'https://x.test', { manager }),
});
const refuse = (as: Person, comment: string, body: Record<string, unknown> = {}): ReviewAct => ({
  as, run: ({ workflows, manager }, id, userId) => workflows.requestWorkflowChanges(id, { comment, ...body }, userId, 'https://x.test', { manager }),
});
const cancel = (as: Person): ReviewAct => ({
  as, run: ({ workflows, manager }, id, userId) => workflows.cancelWorkflowReview(id, userId, 'https://x.test', { manager }),
});

async function testReviewOfChosenPeople(t: DraftTenant) {
  const { writer, reviewer, approver, reader, disabled } = t.people;
  const doc = await createDocument(t, { status: 'draft', contributors: [{ user_id: reader, role: 'reviewer' }] });
  await session(t, doc.id, 'writer', { content_markdown: 'To review' });
  const { revision } = await read(t, doc.id, 'writer');

  await refused(act(t, doc.id, ask({ revision, reviewer_ids: [], approver_ids: [] })), 400, 'nobody asked');
  await refused(act(t, doc.id, ask({ revision, reviewer_ids: [randomUUID()] })), 400, 'an unknown person');
  await refused(act(t, doc.id, ask({ revision, reviewer_ids: [disabled] })), 400, 'a disabled account');
  await refused(act(t, doc.id, ask({ revision, reviewer_ids: 'x' })), 400, 'not a list');

  const { document, emails } = await act(t, doc.id, ask({ revision, reviewer_ids: [reviewer], approver_ids: [approver] }));
  assert.equal(document.status, 'in_review');
  assert.deepEqual(document.workflow.participants.map((p: any) => [p.user_id, p.stage]), [[reviewer, 'reviewer'], [approver, 'approver']]);
  assert.deepEqual(
    document.contributors.map((c: any) => `${c.user_id} ${c.role}`).sort(),
    [`${writer} owner`, `${reader} reviewer`, `${reviewer} reviewer`, `${approver} validator`].sort(),
    'the new ones join the document, nobody leaves it',
  );
  assert.equal(emails.length, 1);
  assert.match(emails[0].to[0], /^reviewer/);
  const [snapshot] = await versions(t, doc.id);
  assert.equal(snapshot.version_number, null, 'the snapshot of the request is automatic');
  assert.equal(snapshot.change_note, 'Review requested');
  assert.equal(document.current_version_number, 1);

  const listChanges = () => request(t.tenantId, async ({ manager }) => (await manager.query(
    `SELECT user_id FROM audit_log WHERE tenant_id = $1 AND table_name = 'documents' AND record_id = $2 AND after_json ? 'contributors_changed'`,
    [t.tenantId, doc.id],
  )).map((row: any) => row.user_id));
  assert.deepEqual(await listChanges(), [writer], 'the history says that the contributors changed, as after a save');
  assert.ok((await read(t, doc.id, 'reader')).workflow, 'the review of a document never published is shown to its readers');

  await act(t, doc.id, approve('reviewer'));
  const done = (await act(t, doc.id, approve('approver'))).document;
  assert.equal(done.status, 'published');
  assert.equal(done.is_validated_current_revision, true);
  assert.equal(done.current_version_number, 2);
  assert.ok(done.last_reviewed_at);

  // Without lists: everyone the document names, as before.
  const everyone = (await act(t, doc.id, ask({ revision: done.revision }))).document;
  assert.deepEqual(everyone.workflow.participants.map((p: any) => p.user_id).sort(), [reader, reviewer, approver].sort());
  assert.equal((await listChanges()).length, 1, 'nobody was added');
}

async function testReviewOfAPublishedDocument(t: DraftTenant) {
  const { reviewer, approver } = t.people;
  const doc = await createDocument(t);
  const { revision: draftRevision } = (await session(t, doc.id, 'writer', { content_markdown: 'Draft in review' })).draft;
  const before = await storedDocument(t, doc.id);
  const people = { reviewer_ids: [reviewer], approver_ids: [approver] };
  await refused(act(t, doc.id, ask({ revision: doc.revision, ...people })), 409, 'the revision of the draft is checked');

  const asked = (await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draftRevision, ...people }))).document;
  assert.equal(asked.status, 'published');
  assert.equal(asked.workflow.status, 'pending_review');

  // The reviewer, a reader, reads the draft; another reader sees neither the draft nor the review.
  assert.equal((await read(t, doc.id, 'reviewer')).draft.content_markdown, 'Draft in review');
  assert.equal((await read(t, doc.id, 'approver')).draft.content_markdown, 'Draft in review');
  const asReader = await read(t, doc.id, 'reader');
  assert.equal(asReader.draft, null);
  assert.equal(asReader.workflow, null);
  const activitiesOf = async (person: Person) => (await request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.listActivities(doc.id, { manager, userId: t.people[person] })
  ))).map((activity: any) => activity.content);
  assert.deepEqual(await activitiesOf('reader'), ['Document created']);
  assert.ok((await activitiesOf('writer')).includes('Review requested'));
  assert.ok((await activitiesOf('reviewer')).includes('Review requested'));

  // Nothing is written, published or discarded meanwhile.
  await refused(session(t, doc.id, 'writer', { content_markdown: 'x' }), 409, 'no writing');
  await refused(publish(t, doc.id), 409, 'no publication');
  await refused(request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.discardDraft(doc.id, { draft_revision: draftRevision }, t.people.writer, { manager })
  )), 409, 'no discard');

  // A refusal, then a cancellation: the document stays published, its draft stays.
  const changes = (await act(t, doc.id, refuse('reviewer', 'Name the secret plan'))).document;
  assert.equal(changes.draft, null, 'the review is over: the reviewer no longer reads the draft');
  const refusedAs = await read(t, doc.id, 'writer');
  assert.equal(refusedAs.status, 'published');
  assert.equal(refusedAs.draft.content_markdown, 'Draft in review');
  assert.equal(refusedAs.last_changes_request.note, 'Name the secret plan');
  assert.equal(refusedAs.last_changes_request.author_name, 'Reviewer Tester');
  assert.ok(refusedAs.last_changes_request.requested_at);
  assert.equal((await read(t, doc.id, 'reader')).last_changes_request, null);
  assert.ok(!(await activitiesOf('reader')).some((content: string) => content.includes('secret plan')));

  const again = (await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draftRevision, ...people }))).document;
  assert.equal(again.last_changes_request, null, 'another review follows the note');
  await act(t, doc.id, cancel('writer'));
  const { activities: _now, updated_at: _dated, ...untouched } = await storedDocument(t, doc.id);
  const { activities: _then, updated_at: _date, ...asBefore } = before;
  assert.deepEqual(untouched, { ...asBefore, audits: before.audits + 1 }, 'the published document never moved: the added contributors alone are in its history, and date it');

  // The approval publishes the draft, and the new revision is the validated one.
  await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draftRevision, approver_ids: [approver] }));
  const approved = (await act(t, doc.id, approve('approver'))).document;
  assert.equal(approved.content_markdown, 'Draft in review');
  assert.equal(approved.revision, doc.revision + 1);
  assert.equal(approved.is_validated_current_revision, true);

  // Approved again as it stands: validated, with no new revision.
  await act(t, doc.id, ask({ revision: approved.revision, approver_ids: [approver] }));
  const revalidated = (await act(t, doc.id, approve('approver'))).document;
  assert.equal(revalidated.revision, approved.revision);
  assert.equal(revalidated.is_validated_current_revision, true);
  assert.equal(revalidated.current_version_number, approved.current_version_number);
}

async function testReviewWithoutApprover(t: DraftTenant) {
  const doc = await createDocument(t, { status: 'draft' });
  await act(t, doc.id, ask({ revision: doc.revision, reviewer_ids: [t.people.reviewer] }));
  const { document, emails } = await act(t, doc.id, approve('reviewer'));
  assert.equal(document.status, 'draft', 'an opinion publishes nothing');
  assert.equal(document.workflow, null);
  assert.equal(document.is_validated_current_revision, false);
  assert.equal(emails.length, 1);
  assert.match(emails[0].to.join(), /^writer/, 'the person who asked, alone');
  assert.match(emails[0].content.subject, /^Review completed: DOC-/);
  assert.match(emails[0].content.text ?? '', /nothing was published/);
  const [{ status }] = await request(t.tenantId, ({ manager }) => manager.query(
    'SELECT status FROM document_workflows WHERE tenant_id = $1 AND document_id = $2', [t.tenantId, doc.id],
  ));
  assert.equal(status, 'reviewed');

  const published = await createDocument(t);
  const { draft } = await session(t, published.id, 'writer', { content_markdown: 'Reviewed draft' });
  await act(t, published.id, ask({ revision: published.revision, draft_revision: draft.revision, reviewer_ids: [t.people.reviewer] }));
  await act(t, published.id, approve('reviewer'));
  const after = await read(t, published.id, 'writer');
  assert.equal(after.status, 'published');
  assert.equal(after.content_markdown, 'Published body');
  assert.equal(after.draft.content_markdown, 'Reviewed draft');
}

/** The note of a review of a draft stays with those who read the draft once the document is archived. */
async function testReviewOfAnArchivedDraft(t: DraftTenant) {
  for (const status of ['archived', 'obsolete']) {
    const doc = await createDocument(t);
    const { draft } = await session(t, doc.id, 'writer', { content_markdown: 'Draft kept apart' });
    await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draft.revision, reviewer_ids: [t.people.reviewer] }));
    await act(t, doc.id, refuse('reviewer', 'Name the secret plan'));
    await session(t, doc.id, 'writer', { status });
    assert.equal((await read(t, doc.id, 'writer')).last_changes_request.note, 'Name the secret plan');
    assert.doesNotMatch(JSON.stringify(await read(t, doc.id, 'reader')), /secret plan/, `${status}: the note is about the draft`);
    const activities = await request(t.tenantId, ({ knowledge, manager }) => knowledge.listActivities(doc.id, { manager, userId: t.people.reader }));
    assert.doesNotMatch(JSON.stringify(activities), /secret plan|Review requested/);
  }
}

/** Who is told of the end of a review: of a draft, no owner or author who does not read it. */
async function testReviewEmails(t: DraftTenant) {
  const { colleague, reader, reviewer, approver } = t.people;
  const contributors = [
    { user_id: colleague, role: 'author' }, { user_id: reader, role: 'author' }, { user_id: approver, role: 'author' },
  ];
  const told = ({ emails }: { emails: Array<{ to: string[] }> }) => emails.flatMap((email) => email.to.map((address) => address.split('-')[0])).sort();

  const doc = await createDocument(t, { contributors });
  const { draft } = await session(t, doc.id, 'writer', { content_markdown: 'Draft in review' });
  const asked = ask({ revision: doc.revision, draft_revision: draft.revision, reviewer_ids: [reviewer], approver_ids: [approver] });
  await act(t, doc.id, asked);
  assert.deepEqual(told(await act(t, doc.id, refuse('reviewer', 'A note'))), ['approver', 'colleague', 'writer'], 'an author who only reads is not told, a participant is');
  await act(t, doc.id, asked);
  assert.deepEqual(told(await act(t, doc.id, cancel('writer'))), ['approver', 'colleague', 'reviewer', 'writer']);
  await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draft.revision, approver_ids: [approver] }));
  assert.deepEqual(told(await act(t, doc.id, approve('approver'))), ['approver', 'colleague', 'reader', 'writer'], 'a publication is told to all of them');

  const unpublished = await createDocument(t, { status: 'draft', contributors });
  await act(t, unpublished.id, ask({ revision: unpublished.revision, reviewer_ids: [reviewer] }));
  assert.deepEqual(told(await act(t, unpublished.id, refuse('reviewer', 'A note'))), ['approver', 'colleague', 'reader', 'writer'], 'its text is read by all');
}

/** A decision names the text it is about: another text since is a conflict, for a participant only. */
async function testDecisionOnTheTextRead(t: DraftTenant) {
  const doc = await createDocument(t);
  const { draft } = await session(t, doc.id, 'writer', { content_markdown: 'Read by the reviewer' });
  await act(t, doc.id, ask({ revision: doc.revision, draft_revision: draft.revision, reviewer_ids: [t.people.reviewer], approver_ids: [t.people.approver] }));
  for (const stale of [{ revision: doc.revision + 1 }, { draft_revision: draft.revision + 1 }, { draft_revision: null }]) {
    await refused(act(t, doc.id, approve('reviewer', stale)), 409, `approve with ${JSON.stringify(stale)}`);
    await refused(act(t, doc.id, refuse('reviewer', 'No', stale)), 409, `request changes with ${JSON.stringify(stale)}`);
    await refused(act(t, doc.id, approve('reader', stale)), 403, 'a reader learns nothing of the draft');
  }
  const current = { revision: doc.revision, draft_revision: draft.revision };
  assert.equal((await act(t, doc.id, approve('reviewer', current))).document.workflow.status, 'pending_approval');
  await act(t, doc.id, refuse('approver', 'Not yet', current));
  assert.equal((await read(t, doc.id, 'writer')).last_changes_request.note, 'Not yet');
}

/** "Create a version" would number the published text beside a draft: refused, nothing written. */
async function testNoManualVersionBesideADraft(t: DraftTenant) {
  const doc = await createDocument(t);
  await session(t, doc.id, 'writer', { content_markdown: 'Draft' });
  const before = await storedDocument(t, doc.id);
  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, t.people.writer, { manager }));
  await refused(request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.createVersion(doc.id, { change_note: 'Mine' }, t.people.writer, token, { manager })
  )), 409, 'a version beside a draft');
  assert.deepEqual(await storedDocument(t, doc.id), before);
  assert.equal((await versions(t, doc.id)).length, 1);
}

/** Within the ten minutes, only the autosaves of one's own text keep nothing. */
async function testAutomaticVersionsOfSeveralPeople(t: DraftTenant) {
  for (const status of ['draft', 'published']) {
    const doc = await createDocument(t, { status, content_markdown: 'v1' });
    const automatic = async () => (await versions(t, doc.id)).filter((version) => version.version_number === null).map((version) => version.content_markdown);
    await session(t, doc.id, 'writer', { content_markdown: 'a' });
    await session(t, doc.id, 'writer', { content_markdown: 'b' });
    await session(t, doc.id, 'writer', { content_markdown: 'c' });
    assert.deepEqual(await automatic(), ['a'], `${status}: their own text goes on`);
    await session(t, doc.id, 'colleague', { content_markdown: 'd' });
    assert.deepEqual(await automatic(), ['c', 'a'], `${status}: someone else keeps the text they found`);
    await session(t, doc.id, 'writer', { review_due_at: '2030-01-31' }, { content_markdown: 'e' });
    assert.deepEqual(await automatic(), ['d', 'c', 'a'], `${status}: a property written first does not make the text theirs`);
    // The assistant writes for the person, with a manual save.
    await session(t, doc.id, 'writer', { content_markdown: 'f', save_mode: 'manual' });
    assert.deepEqual(await automatic(), ['e', 'd', 'c', 'a'], `${status}: a save that is not an autosave keeps it too`);
  }
}

async function outcomes(...promises: Array<Promise<any>>): Promise<Array<number | 'ok'>> {
  return (await Promise.allSettled(promises)).map((result) => (
    result.status === 'fulfilled' ? 'ok' as const : Number((result.reason as any).getStatus?.() ?? 500)
  ));
}

async function testConcurrency(t: DraftTenant) {
  const doc = await createDocument(t);
  const race = (await session(t, doc.id, 'writer', { content_markdown: 'Race' })).draft;
  const publishOnce = () => request(t.tenantId, ({ knowledge, manager }) => (
    knowledge.publish(doc.id, { revision: doc.revision, draft_revision: race.revision }, t.people.writer, { manager })
  ));
  assert.deepEqual((await outcomes(publishOnce(), publishOnce())).sort(), [409, 'ok'], 'two publications: one wins');
  assert.equal((await read(t, doc.id, 'writer')).current_version_number, 2);

  // A save and a publication of the same draft: one after the other, never both.
  for (let round = 0; round < 6; round += 1) {
    const start = await read(t, doc.id, 'writer');
    const { draft } = await session(t, doc.id, 'writer', { content_markdown: `Round ${round}` });
    const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, t.people.writer, { manager }));
    const results = await outcomes(
      request(t.tenantId, ({ knowledge, manager }) => knowledge.update(
        doc.id, { content_markdown: `Late ${round}`, revision: start.revision, draft_revision: draft.revision, save_mode: 'autosave' }, t.people.writer, token, { manager },
      )),
      request(t.tenantId, ({ knowledge, manager }) => (
        knowledge.publish(doc.id, { revision: start.revision, draft_revision: draft.revision }, t.people.writer, { manager })
      )),
    );
    assert.deepEqual([...results].sort(), [409, 'ok']);
    const end = await read(t, doc.id, 'writer');
    if (results[0] === 'ok') {
      assert.equal(end.draft.content_markdown, `Late ${round}`);
      await publish(t, doc.id);
    } else {
      assert.equal(end.content_markdown, `Round ${round}`);
      assert.equal(end.draft, null);
    }
  }

  // The last two approvals at once: the review ends, once.
  const reviewed = await createDocument(t, { status: 'draft' });
  await act(t, reviewed.id, ask({ revision: reviewed.revision, approver_ids: [t.people.approver, t.people.reviewer] }));
  assert.deepEqual(await outcomes(act(t, reviewed.id, approve('approver')), act(t, reviewed.id, approve('reviewer'))), ['ok', 'ok']);
  const end = await read(t, reviewed.id, 'writer');
  assert.equal(end.status, 'published');
  assert.equal(end.workflow, null);
}

/** Runs `second` while `first` holds the document's row, before `first` goes on to its end. */
async function whileHeld(t: DraftTenant, first: (r: any, held: () => Promise<void>) => Promise<unknown>, second: (r: any) => Promise<unknown>) {
  let reached = () => {};
  const isHeld = new Promise<void>((resolve) => { reached = resolve; });
  const pause = async () => { reached(); await new Promise((resolve) => setTimeout(resolve, 400)); };
  return outcomes(request(t.tenantId, (r) => first(r, pause)), isHeld.then(() => request(t.tenantId, second)));
}

async function testRowOrder(t: DraftTenant) {
  const { writer, reviewer } = t.people;
  // The first save holds the document, then writes the lock row; the assistant takes the lock, then the document.
  const doc = await createDocument(t);
  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, writer, { manager }));
  assert.deepEqual(await whileHeld(t, ({ knowledge, manager }, held) => {
    const lockRow = knowledge.lockDocumentRow.bind(knowledge);
    knowledge.lockDocumentRow = async (id: string, em: any) => { await lockRow(id, em); await held(); };
    return knowledge.update(doc.id, { content_markdown: 'First save', revision: doc.revision, save_mode: 'autosave' }, writer, token, { manager });
  }, async ({ knowledge, manager }) => {
    await knowledge.acquireLock(doc.id, writer, { manager });
    await knowledge.lockDocumentRow(doc.id, manager);
  }), ['ok', 'ok'], 'no deadlock');

  // A move waits for the review being requested, then reads it.
  const moved = await createDocument(t);
  const [folder] = await request(t.tenantId, ({ manager }) => manager.query(
    `INSERT INTO document_folders (tenant_id, library_id, name) VALUES ($1, $2, 'Target') RETURNING id`, [t.tenantId, t.libraryId],
  ));
  assert.deepEqual(await whileHeld(t, async ({ workflows, manager }, held) => {
    await workflows.requestWorkflowReview(moved.id, { revision: moved.revision, reviewer_ids: [reviewer] }, writer, null, { manager });
    await held();
  }, ({ knowledge, manager }) => (
    knowledge.move(moved.id, { library_id: t.libraryId, folder_id: folder.id }, writer, { manager })
  )), ['ok', 409], 'a document in review does not move');
  assert.equal((await read(t, moved.id, 'writer')).folder_id, null);
}

async function testImagesOfTheDraft(t: DraftTenant) {
  const doc = await createDocument(t);
  const image = async () => {
    const id = randomUUID();
    await request(t.tenantId, ({ manager }) => manager.query(
      `INSERT INTO document_attachments (id, tenant_id, document_id, original_filename, stored_filename, mime_type, size, storage_path, source_field)
       VALUES ($1, $2, $3, 'i.png', 'i.png', 'image/png', 1, $4, 'content_markdown')`,
      [id, t.tenantId, doc.id, `files/${id}.png`],
    ));
    return { id, markdown: `![i](/api/knowledge/inline/spec/${id})` };
  };
  const alive = () => request(t.tenantId, ({ manager }) => collectAliveInlineAttachmentIds(manager));
  const stored = async (id: string) => (await request(t.tenantId, ({ manager }) => manager.query(
    'SELECT 1 FROM document_attachments WHERE tenant_id = $1 AND id = $2', [t.tenantId, id],
  ))).length === 1;

  const draftOnly = await image();
  await session(t, doc.id, 'writer', { content_markdown: `Draft ${draftOnly.markdown}` });
  assert.ok((await alive()).has(draftOnly.id), 'the daily cleanup keeps an image of the draft');
  await publish(t, doc.id);
  await session(t, doc.id, 'writer', { content_markdown: 'Without it' });
  await publish(t, doc.id);
  assert.ok(await stored(draftOnly.id), 'an image of a kept version stays');

  // The immediate cleanup asks the draft too, before it deletes an image that left the document.
  const both = await image();
  await session(t, doc.id, 'writer', { content_markdown: `Again ${both.markdown}` });
  await request(t.tenantId, ({ knowledge, manager }) => (
    (knowledge as any).cleanupOrphanedInlineAttachments(doc.id, both.markdown, '', manager)
  ));
  assert.ok(await stored(both.id));
}

async function testCancelCreationAndDelete(t: DraftTenant) {
  const { readDocumentCreationChanges } = await import('../document-creation');
  const { issueCreationToken } = await import('../../common/creation/creation-token');
  const changesOf = (id: string) => request(t.tenantId, ({ manager }) => readDocumentCreationChanges(
    id,
    issueCreationToken({ tenantId: t.tenantId, family: 'documents', recordId: id, userId: t.people.writer }),
    { tenantId: t.tenantId, userId: t.people.writer, manager } as any,
  ));

  const doc = await createDocument(t, { status: 'draft' });
  await session(t, doc.id, 'writer', { content_markdown: 'One' });
  await session(t, doc.id, 'writer', { content_markdown: 'Two' });
  assert.equal((await versions(t, doc.id)).length, 2, 'an automatic version was kept');
  assert.deepEqual((await changesOf(doc.id)).changes, { fields: 1, children: {} }, 'it is not a change of its own');

  const published = await createDocument(t);
  await session(t, published.id, 'writer', { title: 'Draft title', content_markdown: 'Draft body' });
  assert.deepEqual((await changesOf(published.id)).changes, { fields: 2, children: {} }, 'the draft counts');
  await session(t, published.id, 'colleague', { content_markdown: 'Theirs' });
  await refused(changesOf(published.id), 403, 'the draft of someone else stops "Cancel"');

  await request(t.tenantId, ({ knowledge, manager }) => knowledge.remove(published.id, t.people.writer, { manager }));
  const rows = await request(t.tenantId, ({ manager }) => manager.query('SELECT 1 FROM document_drafts WHERE document_id = $1', [published.id]));
  assert.equal(rows.length, 0, 'the draft goes with its document');
}

async function testManagedDocumentsHaveNoDraft(t: DraftTenant) {
  const doc = await createDocument(t);
  await request(t.tenantId, async ({ manager }) => {
    const [project] = await manager.query(
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, origin, status, scheduling_mode, execution_progress, criteria_values)
       VALUES ($1, 1, 'Managed', 'fast_track', 'planned', 'independent', 0, '{}'::jsonb) RETURNING id`,
      [t.tenantId],
    );
    await manager.query(
      `INSERT INTO integrated_document_bindings (tenant_id, source_entity_type, source_entity_id, slot_key, document_id)
       VALUES ($1, 'projects', $2, 'purpose', $3)`,
      [t.tenantId, project.id, doc.id],
    );
  });
  const saved = await session(t, doc.id, 'writer', { content_markdown: 'Direct' }, { content_markdown: 'Direct two' });
  assert.equal(saved.content_markdown, 'Direct two', 'the text of a managed document is written directly');
  assert.equal(saved.draft, null);
  assert.equal(saved.revision, doc.revision + 2);
  await session(t, doc.id, 'writer', { content_markdown: 'Direct three' });
  assert.deepEqual((await versions(t, doc.id)).map((version) => version.version_number), [1], 'and keeps no automatic version');
  await refused(publish(t, doc.id), 400, 'there is nothing to publish on it');
  await session(t, doc.id, 'writer', { content_markdown: 'Direct four', save_mode: 'manual' });
  await request(t.tenantId, ({ manager }) => manager.query(
    `UPDATE document_versions SET created_at = created_at - interval '1 day' WHERE tenant_id = $1 AND document_id = $2 AND version_number = 2`,
    [t.tenantId, doc.id],
  ));
  assert.deepEqual((await versions(t, doc.id)).map((version) => version.version_number), [2, 1], 'its versions are listed by number');
  // Its record was renamed since version 1.
  await request(t.tenantId, ({ manager }) => manager.query(
    `UPDATE documents SET title = 'Renamed - Purpose' WHERE tenant_id = $1 AND id = $2`, [t.tenantId, doc.id],
  ));
  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(doc.id, t.people.writer, { manager }));
  const restored: any = await request(t.tenantId, ({ knowledge, manager }) => knowledge.revert(doc.id, 1, t.people.writer, token, { manager }));
  await request(t.tenantId, ({ knowledge, manager }) => knowledge.releaseLock(doc.id, t.people.writer, token, { manager }));
  assert.equal(restored.content_markdown, 'Published body');
  assert.equal(restored.title, 'Renamed - Purpose', 'a restored managed document keeps the name of its record');
  const [entry] = await auditEntries(t, doc.id);
  assert.deepEqual([entry.before_json.content_markdown, entry.after_json.content_markdown], ['Direct four', 'Published body']);
  await request(t.tenantId, async ({ manager }) => {
    await manager.query('DELETE FROM integrated_document_bindings WHERE tenant_id = $1', [t.tenantId]);
    await manager.query('DELETE FROM portfolio_projects WHERE tenant_id = $1', [t.tenantId]);
  });
}

async function run() {
  assertThrowawayDatabase(SPEC);
  await dataSource.initialize();
  await assertThrowawayConnection(dataSource, SPEC);
  const failures: string[] = [];
  const t = await seedDraftTenant();
  try {
    testRouteLevels();
    for (const test of [
      testTextGoesToTheDraft, testDraftConflicts, testWhoReadsTheDraft, testStateOfAnOpenPage, testAnImportKeepsTheTextBefore, testAnotherTenantReadsNothing, testPublish,
      testLeavingPublished, testDiscard, testAutomaticVersions, testRestore, testReviewOfChosenPeople,
      testReviewOfAPublishedDocument, testReviewWithoutApprover, testReviewOfAnArchivedDraft, testReviewEmails,
      testDecisionOnTheTextRead, testNoManualVersionBesideADraft, testAutomaticVersionsOfSeveralPeople, testConcurrency, testRowOrder, testImagesOfTheDraft,
      testCancelCreationAndDelete, testManagedDocumentsHaveNoDraft,
    ]) {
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
