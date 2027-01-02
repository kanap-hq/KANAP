import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { LIMITED_ROLE, seedNodes } from '../../data-access/__tests__/data-access-test-helpers';

// Kad moves a task (`update_task_fields`, relation_type and relation_ref):
// - from a record to another of the same type (project, budget line, contract, incident), then back
//   by the undo: the type and the id are written together, the card names both records by reference;
// - to another type, and to no record, without a reference given;
// - the undo gives back the phase, when its project still has it, and the classification the task had;
//   the card of the move says that the phase goes, and a phase given with a move is one of the new project;
// - the card never names a record the task's page does not show the person: a module they do not read,
//   a project they take no part in, a contract or a budget line outside their data access.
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

    // The phase and the classification of a moved task.
    const [from, to] = projects.ids;
    const named = (table: string, name: string) => insertId(runner, `INSERT INTO ${table} (tenant_id, name) VALUES ($1, $2)`, [tenantId, name]);
    const phase = (projectId: string, name: string) => insertId(runner, `INSERT INTO portfolio_project_phases (tenant_id, project_id, name) VALUES ($1, $2, $3)`, [tenantId, projectId, name]);
    const build = await phase(from, 'Build');
    const rollout = await phase(to, 'Rollout');
    const source = await named('portfolio_sources', 'Audit');
    const category = await named('portfolio_categories', 'Run');
    // Both projects have a classification: the task shows its project's, and has none of its own.
    await runner.query(`UPDATE portfolio_projects SET source_id = $3, category_id = $4, company_id = $5 WHERE tenant_id = $1 AND id = ANY($2)`, [tenantId, [from, to], source, category, companyId]);
    const place = async (id: string) => (await runner.query(
      `SELECT related_object_id AS object, phase_id AS phase, source_id AS source, category_id AS category, company_id AS company FROM tasks WHERE tenant_id = $1 AND id = $2`, [tenantId, id]))[0];
    const undoOf = (preview: any) => previews.createReversePreview(ctx(mover), preview.preview_id);
    const own = { object: from, phase: build, source: null, category, company: null };
    const phased = async () => {
      const made = await task('project', from);
      await runner.query(`UPDATE tasks SET phase_id = $3, category_id = $4 WHERE tenant_id = $1 AND id = $2`, [tenantId, made.id, build, category]);
      return made;
    };
    for (const fields of [{ relation_ref: 'PRJ-2' }, { relation_type: 'contract', relation_ref: 'CTR-1' }, { relation_type: 'standalone' }]) {
      const moved = await phased();
      const preview = await move(moved.ref, fields);
      assert.deepEqual([preview.changes.phase_id?.from, preview.changes.phase_id?.to], ['Build', null], 'the card says that the phase goes');
      await approve(preview);
      assert.equal((await place(moved.id)).phase, null);
      const undo = await undoOf(preview);
      assert.deepEqual([undo.changes.phase_id.from, undo.changes.phase_id.to], [null, 'Build']);
      assert.ok(Object.values(undo.changes as Record<string, any>).every((change) => change.from !== change.to), 'the undo shows changes only');
      await approve(undo);
      assert.deepEqual(await place(moved.id), own, `undone: ${JSON.stringify(fields)}`);
    }
    const given = await phased();
    const withPhase = await move(given.ref, { phase: 'Rollout', relation_ref: 'PRJ-2' });
    await approve(withPhase);
    assert.equal((await place(given.id)).phase, rollout, 'a phase of the project the task goes to');
    await runner.query(`DELETE FROM portfolio_project_phases WHERE tenant_id = $1 AND id = $2`, [tenantId, build]);
    await approve(await undoOf(withPhase));
    assert.deepEqual(await place(given.id), { ...own, phase: null }, 'undone, its phase deleted meanwhile');
    console.log('  the phase and the classification of a moved task: OK');

    // A person who sees only the projects they take part in.
    const contributor = await person('Business Contributor', { ai_chat: 'member', tasks: 'member', portfolio_projects: 'contributor' });
    await runner.query(`UPDATE portfolio_projects SET business_lead_id = $3 WHERE tenant_id = $1 AND id = $2`, [tenantId, from, contributor]);
    const assigned = async (userId: string, type: string, id: string, phaseId: string | null = null) => {
      const made = await task(type, id);
      await runner.query(`UPDATE tasks SET assignee_user_id = $3, phase_id = $4 WHERE tenant_id = $1 AND id = $2`, [tenantId, made.id, userId, phaseId]);
      return made;
    };
    const elsewhere = await assigned(contributor, 'project', to, rollout);
    const inward = await move(elsewhere.ref, { relation_ref: 'PRJ-1' }, contributor);
    assert.deepEqual([inward.changes.relation.from, inward.changes.relation.to], ['Record outside your access', 'PRJ-1 - Intranet']);
    assert.equal(inward.changes.phase_id.from, 'Record outside your access');
    assert.equal((await move(elsewhere.ref, { phase: null }, contributor)).changes.phase_id.from, 'Record outside your access');
    const outward = await move((await assigned(contributor, 'project', from)).ref, { relation_ref: 'PRJ-2' }, contributor).then(() => null, (error: Error) => error.message);
    assert.ok(outward && !outward.includes('Extranet'), 'a project they take no part in is not found');
    console.log('  a project the person takes no part in: OK');

    // A person limited to one company, in their own access as a request runs (`data_access_apply`).
    if ((await runner.query(`SELECT to_regrole($1) IS NOT NULL AS present`, [LIMITED_ROLE]))[0].present) {
      const beta = await insertId(runner, `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, 'Beta', 'FR', 'Nice')`, [tenantId]);
      const limited = await person('limited', { ai_chat: 'member', tasks: 'admin', contracts: 'admin', budget: 'admin', portfolio_projects: 'admin' });
      await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE tenant_id = $1 AND id = $2`, [tenantId, limited]);
      await seedNodes(runner as any, tenantId, limited, [{ type: 'company', id: beta, access: 'edit' }]);
      const hidden = [await assigned(limited, 'contract', contracts.ids[0]), await assigned(limited, 'spend_item', families[1].ids[0])];
      await runner.query('SAVEPOINT limited');
      const [{ mode }] = await runner.query(`SELECT data_access_apply($1) AS mode`, [limited]);
      assert.equal(mode, 'limited');
      for (const { ref } of hidden) {
        const card = await move(ref, { relation_type: 'project', relation_ref: 'PRJ-2' }, limited);
        assert.deepEqual([card.changes.relation.from, card.changes.relation.to], ['Record outside your access', 'PRJ-2 - Extranet']);
      }
      await runner.query('ROLLBACK TO SAVEPOINT limited');
      console.log('  a contract and a line outside the company of the person: OK');
    } else if (process.env.CI) throw new Error(`${LIMITED_ROLE} is missing.`);

    // The card speaks the person's language, whatever the one it was prepared in.
    const standing = (await move((await task('contract', contracts.ids[0])).ref, { relation_type: 'standalone' }, projectsOnly)).preview_id;
    const shown = async (userId: string, id: string) => previews.presentCard(ctx(userId), await previews.getPreviewForUser(ctx(userId), id));
    const created = (await previews.createPreview(ctx(mover), 'create_task', { title: 'Alone', relation_type: 'standalone' })).preview_id;
    for (const [locale, outside, alone] of [
      ['fr', 'Fiche hors de votre accès', 'Autonome'], ['de', 'Datensatz außerhalb Ihres Zugriffs', 'Eigenständig'],
      ['es', 'Registro fuera de su acceso', 'Independiente'], ['en', 'Record outside your access', 'Standalone'],
    ]) {
      await runner.query(`UPDATE users SET locale = $2 WHERE tenant_id = $1`, [tenantId, locale]);
      const card = await shown(projectsOnly, standing);
      assert.deepEqual([card.changes.relation.from, card.changes.relation.to], [outside, alone], locale);
      assert.equal((await shown(mover, created)).changes.relation.to, alone, `${locale}: a new task`);
    }
    console.log('  the two words of the card in the four languages: OK');

    // The undo of a phase, an assignee and a task type, without a move.
    const typeId = await named('portfolio_task_types', 'Check');
    const edited = await task('project', to);
    await runner.query(`UPDATE tasks SET phase_id = $3, assignee_user_id = $4, task_type_id = $5 WHERE tenant_id = $1 AND id = $2`, [tenantId, edited.id, rollout, mover, typeId]);
    const emptied = await move(edited.ref, { phase: null, assignee: null, task_type: null });
    await approve(emptied);
    await approve(await undoOf(emptied));
    const [back] = await runner.query(`SELECT phase_id, assignee_user_id, task_type_id FROM tasks WHERE tenant_id = $1 AND id = $2`, [tenantId, edited.id]);
    assert.deepEqual(back, { phase_id: rollout, assignee_user_id: mover, task_type_id: typeId });
    console.log('  the undo of a phase, an assignee and a type: OK');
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
