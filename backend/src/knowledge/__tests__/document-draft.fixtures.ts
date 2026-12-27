import { randomUUID } from 'node:crypto';
import { HttpException } from '@nestjs/common';
import * as assert from 'node:assert/strict';
import type { EntityManager } from 'typeorm';
import dataSource from '../../data-source';
import { AuditLog } from '../../audit/audit.entity';
import { AuditService } from '../../audit/audit.service';
import { knowledgeServiceFor } from '../../common/creation/__tests__/creation-cancel.fixtures';
import type { EmailContent } from '../../notifications/notification-templates';
import type { KnowledgeService } from '../knowledge.service';
import { KnowledgeWorkflowService } from '../knowledge-workflow.service';

/**
 * The set-up of the draft specs: a committed tenant with its people, and one transaction per
 * request, as the tenant interceptor makes them. The rules read the clock (a writing session, the
 * ten minutes, the order of the versions), and `now()` stands still inside a transaction.
 */

export type Person = 'writer' | 'colleague' | 'reader' | 'reviewer' | 'approver' | 'disabled';

export type DraftTenant = { tenantId: string; libraryId: string; people: Record<Person, string> };

export type SentEmail = { to: string[]; content: EmailContent };

export type Request = {
  manager: EntityManager;
  knowledge: KnowledgeService;
  workflows: KnowledgeWorkflowService;
  emails: SentEmail[];
};

/** One request of the tenant: a transaction with the tenant set, committed on success. */
export async function request<T>(tenantId: string, fn: (r: Request) => Promise<T>): Promise<T> {
  return dataSource.transaction(async (manager) => {
    await manager.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const { knowledge } = knowledgeServiceFor(manager, new AuditService(manager.getRepository(AuditLog)));
    const emails: SentEmail[] = [];
    knowledge.sendWorkflowEmail = async (recipients, buildContent) => {
      if (recipients.length > 0) emails.push({ to: recipients.map((entry) => entry.email), content: buildContent('en') });
    };
    return fn({ manager, knowledge, workflows: new KnowledgeWorkflowService(knowledge), emails });
  });
}

export async function seedDraftTenant(): Promise<DraftTenant> {
  const tenantId = randomUUID();
  const tag = tenantId.slice(0, 8);
  await dataSource.query(
    `INSERT INTO tenants (id, slug, name, status, created_at, updated_at) VALUES ($1, $2::text, $2::text, 'active', now(), now())`,
    [tenantId, `draft-${tag}`],
  );
  return request(tenantId, async ({ manager }) => {
    const role = async (level: string) => {
      const id = randomUUID();
      await manager.query(
        `INSERT INTO roles (id, tenant_id, role_name, role_description, is_system, is_built_in, created_at, updated_at)
         VALUES ($1, $2, $3, $3, false, false, now(), now())`,
        [id, tenantId, `Knowledge ${level}`],
      );
      await manager.query(
        `INSERT INTO role_permissions (tenant_id, role_id, resource, level, created_at, updated_at)
         VALUES ($1, $2, 'knowledge', $3, now(), now())`,
        [tenantId, id, level],
      );
      return id;
    };
    const roles = { member: await role('member'), reader: await role('reader') };
    const user = async (name: string, level: keyof typeof roles, status = 'enabled') => (await manager.query(
      `INSERT INTO users (tenant_id, first_name, last_name, email, role_id, mfa_enabled, status, created_at, updated_at)
       VALUES ($1, $2, 'Tester', $3, $4, false, $5, now(), now()) RETURNING id`,
      [tenantId, name, `${name.toLowerCase()}-${tag}@example.com`, roles[level], status],
    ))[0].id as string;
    const [library] = await manager.query(
      `INSERT INTO document_libraries (tenant_id, name, slug) VALUES ($1, 'Draft library', $2) RETURNING id`,
      [tenantId, `draft-${tag}`],
    );
    await manager.query(
      `INSERT INTO document_types (tenant_id, name, is_active, is_system, is_default, display_order, created_at, updated_at)
       VALUES ($1, 'Document', true, false, true, 0, now(), now())`,
      [tenantId],
    );
    return {
      tenantId,
      libraryId: library.id,
      people: {
        writer: await user('Writer', 'member'),
        colleague: await user('Colleague', 'member'),
        reader: await user('Reader', 'reader'),
        reviewer: await user('Reviewer', 'reader'),
        approver: await user('Approver', 'reader'),
        disabled: await user('Disabled', 'member', 'disabled'),
      },
    };
  });
}

export async function dropDraftTenant(tenantId: string): Promise<void> {
  await request(tenantId, async ({ manager }) => {
    for (const table of ['audit_log', 'ai_mutation_previews', 'documents', 'document_folders', 'document_types', 'document_libraries',
      'search_index', 'item_sequences', 'role_permissions', 'users', 'roles']) {
      await manager.query(`DELETE FROM ${table} WHERE tenant_id = $1`, [tenantId]);
    }
  });
  await dataSource.query('DELETE FROM tenants WHERE id = $1', [tenantId]);
}

export async function createDocument(t: DraftTenant, body: Record<string, unknown> = {}): Promise<any> {
  return request(t.tenantId, ({ knowledge, manager }) => knowledge.create(
    { title: 'Procedure', summary: 'Published summary', content_markdown: 'Published body', library_id: t.libraryId, status: 'published', ...body },
    t.tenantId, t.people.writer, { manager },
  ));
}

export function read(t: DraftTenant, id: string, person: Person): Promise<any> {
  return request(t.tenantId, ({ knowledge, manager }) => knowledge.get(id, { manager, userId: t.people[person] }));
}

/** Takes the lock and saves, as an editor opened for one writing session. */
export async function session(t: DraftTenant, id: string, person: Person, ...bodies: Array<Record<string, unknown>>): Promise<any> {
  const { lock_token: token } = await request(t.tenantId, ({ knowledge, manager }) => knowledge.acquireLock(id, t.people[person], { manager }));
  let saved: any = null;
  for (const body of bodies) {
    const current = await read(t, id, person);
    saved = await request(t.tenantId, ({ knowledge, manager }) => knowledge.update(
      id,
      { revision: current.revision, draft_revision: current.draft?.revision, save_mode: 'autosave', ...body },
      t.people[person], token, { manager },
    ));
  }
  await request(t.tenantId, ({ knowledge, manager }) => knowledge.releaseLock(id, t.people[person], token, { manager }));
  return saved;
}

export async function publish(t: DraftTenant, id: string, person: Person = 'writer'): Promise<any> {
  const current = await read(t, id, person);
  return request(t.tenantId, ({ knowledge, manager }) => knowledge.publish(
    id, { revision: current.revision, draft_revision: current.draft?.revision }, t.people[person], { manager },
  ));
}

export function versions(t: DraftTenant, id: string, person: Person = 'writer'): Promise<any[]> {
  return request(t.tenantId, ({ knowledge, manager }) => knowledge.listVersions(id, { manager, userId: t.people[person] }));
}

/** The stored row of a document, to compare it whole before and after. */
export async function storedDocument(t: DraftTenant, id: string): Promise<any> {
  return request(t.tenantId, async ({ manager }) => (await manager.query(
    `SELECT d.*, (SELECT count(*)::int FROM audit_log a WHERE a.tenant_id = d.tenant_id AND a.record_id = d.id) AS audits,
            (SELECT count(*)::int FROM document_activities a WHERE a.tenant_id = d.tenant_id AND a.document_id = d.id) AS activities,
            (SELECT count(*)::int FROM document_references r WHERE r.tenant_id = d.tenant_id AND r.source_document_id = d.id) AS citations
       FROM documents d WHERE d.tenant_id = $1 AND d.id = $2`,
    [t.tenantId, id],
  ))[0]);
}

export async function refused(promise: Promise<unknown>, status: number, message: string): Promise<void> {
  await assert.rejects(promise, (error: unknown) => {
    assert.ok(error instanceof HttpException, `${message}: an HTTP refusal, got ${error}`);
    assert.equal(error.getStatus(), status, `${message}: ${error.message}`);
    return true;
  }, message);
}
