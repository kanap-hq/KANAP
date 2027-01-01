import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// Kad moves a task (`update_task_fields`, relation_type and relation_ref):
// - from a record to another of the same type (project, budget line, contract, incident), then back
//   by the undo: the type and the id are written together, the card names both records by reference;
// - to another type, and to no record, without a reference given;
// - the card never names a record of a module the person does not read.
// The AI surface checks are not under test: stubbed open.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.SETTINGS_ENCRYPTION_SECRET ||= process.env.AI_SETTINGS_ENCRYPTION_SECRET || 'test-ai-secret';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-task-moves-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for ai-task-moves.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiMutationPreviewService } = require('../ai-mutation-preview.service');
  const { AiPolicyService } = require('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const previews = app.get(AiMutationPreviewService);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    const slug = `ai-moves-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const person = async (name: string, permissions: Record<string, string>) => {
      const roleId = await insertId(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, name]);
      for (const [resource, level] of Object.entries(permissions)) {
        await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
      }
      const id = await insertId(runner,
        `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Tester', $4, 'enabled')`,
        [tenantId, `${name}-${tenantId.slice(0, 8)}@example.test`, name, roleId]);
      await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, id, roleId]);
      return id;
    };
    const mover = await person('mover', {
      ai_chat: 'member', tasks: 'admin', portfolio_projects: 'admin', budget: 'admin', contracts: 'admin', incidents: 'admin',
    });
    const projectsOnly = await person('projects', { ai_chat: 'member', tasks: 'admin', portfolio_projects: 'admin' });

    const project = (n: number, name: string) => insertId(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name) VALUES ($1, $2, $3)`, [tenantId, n, name]);
    const line = (n: number, name: string) => insertId(runner,
      `INSERT INTO spend_items (nature, tenant_id, product_name, currency, effective_start, item_number) VALUES ('opex', $1, $3, 'EUR', '2026-01-01', $2)`, [tenantId, n, name]);
    const companyId = await insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Alpha', 'FR', 'Lyon')`, [tenantId]);
    const supplierId = await insertId(runner, `INSERT INTO suppliers (tenant_id, name) VALUES ($1, 'Supplier')`, [tenantId]);
    const contract = (name: string) => insertId(runner,
      `INSERT INTO contracts (tenant_id, name, company_id, supplier_id, start_date, duration_months) VALUES ($1, $2, $3, $4, '2026-01-01', 12)`, [tenantId, name, companyId, supplierId]);
    const incident = (n: number, title: string) => insertId(runner,
      `INSERT INTO incidents (tenant_id, item_number, title, severity, status, detected_at) VALUES ($1, $2, $3, 'minor', 'open', now())`, [tenantId, n, title]);
    const families: Array<{ mode: string; type: string; prefix: string; names: [string, string]; ids: [string, string] }> = [
      { mode: 'project', type: 'project', prefix: 'PRJ', names: ['Intranet', 'Extranet'], ids: [await project(1, 'Intranet'), await project(2, 'Extranet')] },
      { mode: 'budget_line', type: 'spend_item', prefix: 'BL', names: ['Licences', 'Hosting'], ids: [await line(1, 'Licences'), await line(2, 'Hosting')] },
      { mode: 'contract', type: 'contract', prefix: 'CTR', names: ['Support', 'Cleaning'], ids: [await contract('Support'), await contract('Cleaning')] },
      { mode: 'incident', type: 'incident', prefix: 'INC', names: ['Mail outage', 'VPN outage'], ids: [await incident(1, 'Mail outage'), await incident(2, 'VPN outage')] },
    ];
    let number = 0;
    const task = async (type: string | null, id: string | null) => {
      number += 1;
      return { ref: `T-${number}`, id: await insertId(runner,
        `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id, labels, owner_ids, viewer_ids)
         VALUES ($1, $2, $3, 'open', $4, $5, '[]', '[]', '[]')`, [tenantId, number, `Task ${number}`, type, id]) };
    };
    const ctx = (userId: string) => ({
      tenantId, userId, isPlatformHost: false, surface: 'chat' as const, authMethod: 'jwt' as const, manager: runner.manager, conversationId: null,
    });
    const move = (ref: string, fields: Record<string, unknown>, userId = mover) => previews.createPreview(ctx(userId), 'update_task_fields', { ref, fields });
    const approve = async (preview: any) => {
      const done = await previews.executePreview(ctx(mover), preview.preview_id);
      assert.equal(done.status, 'executed', done.error_message ?? done.summary);
    };
    const stored = async (id: string) => {
      const [row] = await runner.query(`SELECT related_object_type AS type, related_object_id AS id FROM tasks WHERE tenant_id = $1 AND id = $2`, [tenantId, id]);
      return [row.type, row.id];
    };

    for (const { mode, type, prefix, names, ids } of families) {
      const moved = await task(type, ids[0]);
      const labels = names.map((name, index) => `${prefix}-${index + 1} - ${name}`);
      // The record by its reference, its type given or not.
      const preview = await move(moved.ref, mode === 'project' ? { relation_ref: `${prefix}-2` } : { relation_type: mode, relation_ref: `${prefix}-2` });
      assert.deepEqual([preview.changes.relation.from, preview.changes.relation.to], labels, `${mode}: the card names both records`);
      assert.deepEqual(Object.keys(preview.changes), ['relation'], `${mode}: one line on the card`);
      await approve(preview);
      assert.deepEqual(await stored(moved.id), [type, ids[1]], `${mode}: moved`);
      const undo = await previews.createReversePreview(ctx(mover), preview.preview_id);
      assert.deepEqual([undo.changes.relation.from, undo.changes.relation.to], [...labels].reverse(), `${mode}: the undo names both records`);
      await approve(undo);
      assert.deepEqual(await stored(moved.id), [type, ids[0]], `${mode}: undone`);
    }
    console.log('  a move inside each type, and its undo: OK');

    const [projects, , contracts] = families;
    const other = await task('project', projects.ids[0]);
    const crossing = await move(other.ref, { relation_type: 'contract', relation_ref: 'CTR-1' });
    assert.deepEqual([crossing.changes.relation.from, crossing.changes.relation.to], ['PRJ-1 - Intranet', 'CTR-1 - Support']);
    await approve(crossing);
    assert.deepEqual(await stored(other.id), ['contract', contracts.ids[0]]);
    const unread = await move(other.ref, { relation_type: 'project', relation_ref: 'PRJ-2' }, projectsOnly);
    assert.deepEqual([unread.changes.relation.from, unread.changes.relation.to], ['Record outside your access', 'PRJ-2 - Extranet']);
    const alone = await move(other.ref, { relation_type: 'standalone' });
    await approve(alone);
    assert.deepEqual(await stored(other.id), [null, null], 'a task made standalone, no reference given');
    await approve(await previews.createReversePreview(ctx(mover), alone.preview_id));
    assert.deepEqual(await stored(other.id), ['contract', contracts.ids[0]], 'back on its contract');
    console.log('  another type, no record, and a record the person does not read: OK');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
  console.log('ai-task-moves.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
