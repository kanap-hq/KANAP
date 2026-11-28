import 'dotenv/config';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { writeAuditLog } from '../../audit/audit.service';
import { KnowledgeService } from '../knowledge.service';

// The document types of the knowledge base are a settings list: creating, changing and deleting a
// type each write one audit entry (who, before, after), and a save that changes nothing writes none.
// Runs under a throwaway tenant in a rolled-back transaction.
// @database-spec: opens the data-source, so run-ci-tests.js runs this file on a database lane.

async function withRollback(fn: (runner: QueryRunner, tenantId: string, userId: string) => Promise<void>) {
  const runner = dataSource.createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, 'Document types audit', 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, `doc-types-audit-${tenantId.slice(0, 8)}`],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const [role] = await runner.query(`INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Administrator') RETURNING id`, [tenantId]);
    const [user] = await runner.query(
      `INSERT INTO users (tenant_id, role_id, first_name, last_name, email, status)
       VALUES ($1, $2, 'Types', 'Admin', $3, 'enabled') RETURNING id`,
      [tenantId, role.id, `doc-types-audit-${randomUUID()}@example.invalid`],
    );
    await fn(runner, tenantId, user.id as string);
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
  }
}

// Like `AuditService.log`: without the caller's manager the entry goes through another connection,
// outside the transaction of the write.
const auditLikeTheService = {
  log: (entry: any, opts?: { manager?: any }) => writeAuditLog(opts?.manager ?? dataSource.manager, entry),
};

type Entry = { action: string; user_id: string | null; before_json: any; after_json: any };

async function entriesOf(runner: QueryRunner, tenantId: string, recordId: string): Promise<Entry[]> {
  return runner.query(
    `SELECT action, user_id, before_json, after_json FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'document_types' AND record_id = $2
      ORDER BY created_at, id`,
    [tenantId, recordId],
  );
}

async function testTypeChangesAreAudited() {
  await withRollback(async (runner, tenantId, userId) => {
    const manager = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: auditLikeTheService });
    const as = { manager, userId };

    const created = await svc.createType({ name: 'Runbook', description: 'How to run it' }, as);
    let entries = await entriesOf(runner, tenantId, created.id);
    assert.equal(entries.length, 1, 'one entry for the creation');
    assert.equal(entries[0].action, 'create');
    assert.equal(entries[0].user_id, userId);
    assert.equal(entries[0].before_json, null);
    assert.equal(entries[0].after_json.name, 'Runbook');

    await svc.updateType(created.id, { name: 'Run book', is_active: false }, as);
    entries = await entriesOf(runner, tenantId, created.id);
    assert.equal(entries.length, 2, 'one entry for the change');
    assert.equal(entries[1].action, 'update');
    assert.equal(entries[1].user_id, userId);
    assert.equal(entries[1].before_json.name, 'Runbook');
    assert.equal(entries[1].before_json.is_active, true);
    assert.equal(entries[1].after_json.name, 'Run book');
    assert.equal(entries[1].after_json.is_active, false);

    // The same values again: nothing changes, nothing is written.
    await svc.updateType(created.id, { name: 'Run book', description: 'How to run it', is_active: false, display_order: 0 }, as);
    entries = await entriesOf(runner, tenantId, created.id);
    assert.equal(entries.length, 2, 'no entry for a save that changes nothing');

    await svc.deleteType(created.id, as);
    entries = await entriesOf(runner, tenantId, created.id);
    assert.equal(entries.length, 3, 'one entry for the delete');
    assert.equal(entries[2].action, 'delete');
    assert.equal(entries[2].user_id, userId);
    assert.equal(entries[2].before_json.name, 'Run book');
    assert.equal(entries[2].after_json, null);
  });
}

// The entry is written in the transaction of the write: when a later step of that transaction
// fails, the change and its entry go together.
async function testEntryGoesWithAFailedWrite() {
  await withRollback(async (runner, tenantId, userId) => {
    const manager = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: auditLikeTheService });
    const [type] = await runner.query(`INSERT INTO document_types (tenant_id, name) VALUES ($1, 'Guide') RETURNING id`, [tenantId]);
    await assert.rejects(
      () => manager.transaction(async (tx) => {
        await svc.updateType(type.id, { name: 'Guides' }, { manager: tx, userId });
        throw new Error('a later step of the write failed');
      }),
      /a later step of the write failed/,
    );
    assert.equal((await entriesOf(runner, tenantId, type.id)).length, 0, 'a failed write leaves no entry');
    const [row] = await runner.query(`SELECT name FROM document_types WHERE id = $1`, [type.id]);
    assert.equal(row.name, 'Guide');
  });
}

async function testRefusedDeleteWritesNothing() {
  await withRollback(async (runner, tenantId, userId) => {
    const manager = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: auditLikeTheService });
    const [type] = await runner.query(`INSERT INTO document_types (tenant_id, name) VALUES ($1, 'Policy') RETURNING id`, [tenantId]);
    const [library] = await runner.query(`INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Docs', 'docs') RETURNING id`, [tenantId]);
    await runner.query(
      `INSERT INTO documents (tenant_id, title, library_id, item_number, document_type_id) VALUES ($1, 'Used', $2, 900001, $3)`,
      [tenantId, library.id, type.id],
    );
    await runner.query('SAVEPOINT refused_delete');
    await assert.rejects(() => svc.deleteType(type.id, { manager, userId }));
    await runner.query('ROLLBACK TO SAVEPOINT refused_delete');
    assert.equal((await entriesOf(runner, tenantId, type.id)).length, 0, 'a refused delete writes no entry');
  });
}

// A built-in type is always offered: Kadratis creates its documents itself. Retiring it is refused;
// one already retired (an earlier version allowed it) can be offered again, and its other fields
// still save while it stays retired.
async function testBuiltInTypeStaysOffered() {
  await withRollback(async (runner, tenantId, userId) => {
    const manager = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: auditLikeTheService });
    const as = { manager, userId };
    const [offered] = await runner.query(
      `INSERT INTO document_types (tenant_id, name, is_system, system_key) VALUES ($1, 'Project Purpose', true, 'integrated_project_purpose') RETURNING id`,
      [tenantId],
    );
    const [retired] = await runner.query(
      `INSERT INTO document_types (tenant_id, name, is_system, system_key, is_active) VALUES ($1, 'Interface Specification', true, 'integrated_interface_specification', false) RETURNING id`,
      [tenantId],
    );

    await assert.rejects(
      () => svc.updateType(offered.id, { is_active: false }, as),
      (error: any) => {
        assert.equal(error.getStatus?.(), 400);
        assert.equal(error.getResponse?.().code, 'knowledge_built_in_type_offered');
        return true;
      },
    );
    const [kept] = await runner.query(`SELECT is_active FROM document_types WHERE id = $1`, [offered.id]);
    assert.equal(kept.is_active, true, 'a refused retire leaves the type offered');
    assert.equal((await entriesOf(runner, tenantId, offered.id)).length, 0, 'a refused retire writes no entry');

    // Already retired: a save that sends it back as it is, with another field, goes through.
    await svc.updateType(retired.id, { description: 'Exchanges between applications', is_active: false }, as);
    let entries = await entriesOf(runner, tenantId, retired.id);
    assert.equal(entries.length, 1, 'one entry for the description');
    assert.equal(entries[0].after_json.description, 'Exchanges between applications');
    assert.equal(entries[0].after_json.is_active, false);

    await svc.updateType(retired.id, { is_active: true }, as);
    entries = await entriesOf(runner, tenantId, retired.id);
    assert.equal(entries.length, 2, 'one entry for offering it again');
    assert.equal(entries[1].action, 'update');
    assert.equal(entries[1].user_id, userId);
    assert.equal(entries[1].before_json.is_active, false);
    assert.equal(entries[1].after_json.is_active, true);

    // Offered again, it cannot be retired a second time.
    await assert.rejects(() => svc.updateType(retired.id, { is_active: false }, as), /always offered: Kadratis uses them itself/);
  });
}

// A built-in type cannot be deleted, with a refusal of its own that gives no advice to retire it.
async function testBuiltInTypeDeleteRefused() {
  await withRollback(async (runner, tenantId, userId) => {
    const manager = runner.manager;
    const svc = Object.create(KnowledgeService.prototype) as KnowledgeService;
    Object.assign(svc, { audit: auditLikeTheService });
    const [builtIn] = await runner.query(
      `INSERT INTO document_types (tenant_id, name, is_system, system_key) VALUES ($1, 'Incident Review', true, 'integrated_incident_review') RETURNING id`,
      [tenantId],
    );
    await assert.rejects(
      () => svc.deleteType(builtIn.id, { manager, userId }),
      (error: any) => {
        assert.equal(error.getStatus?.(), 400);
        assert.equal(error.getResponse?.().code, 'knowledge_built_in_type_kept');
        assert.equal(error.getResponse?.().message, 'Built-in document types cannot be deleted.');
        return true;
      },
    );
    const [row] = await runner.query(`SELECT count(*)::int AS n FROM document_types WHERE id = $1`, [builtIn.id]);
    assert.equal(row.n, 1, 'the built-in type stays');
    assert.equal((await entriesOf(runner, tenantId, builtIn.id)).length, 0, 'a refused delete writes no entry');
  });
}

async function run() {
  await dataSource.initialize();
  try {
    for (const test of [testTypeChangesAreAudited, testEntryGoesWithAFailedWrite, testRefusedDeleteWritesNothing, testBuiltInTypeStaysOffered, testBuiltInTypeDeleteRefused]) {
      await test();
      console.log(`  ok ${test.name}`);
    }
  } finally {
    await dataSource.destroy();
  }
}

run()
  .then(() => console.log('document-types-audit.integration.spec.ts OK'))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
