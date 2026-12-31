// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// What a record tells of its tasks outside their own routes: the latest task of a contract or a
// budget line, the count of an incident, and what the assistant reads and writes. Without the tasks
// right the value is absent or null, and the assistant says that it is withheld; a Business
// Contributor gets the tasks they take part in. The assistant writes a task on a record with the
// record's right too.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'record-tasks-reads-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for record-tasks-reads.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { AiQueryExecutor } = require('../../ai/query/ai-query.executor');
  const { AiEntityService } = require('../../ai/ai-entity.service');
  const { AiPolicyService } = require('../../ai/ai-policy.service');
  const { CreateTaskAiMutationOperation } = require('../../ai/mutation/operations/create-task.ai-mutation-operation');
  const { UpdateTaskFieldsAiMutationOperation } = require('../../ai/mutation/operations/update-task-fields.ai-mutation-operation');
  const { ContractsController } = require('../../contracts/contracts.controller');
  const { IncidentsController } = require('../../incidents/incidents.controller');
  const { BudgetLinesController } = require('../../spend/budget-lines.controller');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // The surface checks (tenant AI settings, provider, subscription) are not what this spec tests.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    const slug = `record-tasks-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const records = { contracts: 'member', budget: 'member', incidents: 'contributor', portfolio_projects: 'contributor' };
    const person = async (roleName: string, permissions: Record<string, string>) => {
      const roleId = await insertId(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2)`, [tenantId, roleName]);
      for (const [resource, level] of Object.entries(permissions)) {
        await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
      }
      const id = await insertId(runner,
        `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, 'Reader', $4, 'enabled')`,
        [tenantId, `${randomUUID()}@example.test`, roleName, roleId]);
      await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`, [tenantId, id, roleId]);
      return { id, permissions };
    };
    const both = await person('Records and tasks', { ...records, tasks: 'member' });
    const recordsOnly = await person('Records', records);
    const tasksOnly = await person('Tasks', { tasks: 'member' });
    // The shipped name with the records' rights added: the participation rule follows the name.
    const contributor = await person('Business Contributor', { ...records, tasks: 'member' });

    const company = await insertId(runner, `INSERT INTO companies (tenant_id, name, item_number, country_iso, city, base_currency) VALUES ($1, 'Company', 1, 'FR', 'Paris', 'EUR')`, [tenantId]);
    const supplier = await insertId(runner, `INSERT INTO suppliers (tenant_id, name, item_number) VALUES ($1, 'Supplier', 1)`, [tenantId]);
    const contract = await insertId(runner, `INSERT INTO contracts (tenant_id, item_number, name, company_id, supplier_id, start_date, duration_months, currency) VALUES ($1, 1, 'Contract', $2, $3, '2026-01-01', 12, 'EUR')`, [tenantId, company, supplier]);
    const line = await insertId(runner, `INSERT INTO spend_items (tenant_id, nature, item_number, legacy_number, product_name, currency, effective_start, paying_company_id) VALUES ($1, 'opex', 1, 'OPX-1', 'Line', 'EUR', '2020-01-01', $2)`, [tenantId, company]);
    const incident = await insertId(runner, `INSERT INTO incidents (tenant_id, item_number, title, status, severity, detected_at) VALUES ($1, 1, 'Incident', 'open', 'minor', now())`, [tenantId]);
    const project = await insertId(runner, `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, business_lead_id) VALUES ($1, 1, 'Project', 'in_progress', $2)`, [tenantId, contributor.id]);
    let number = 0;
    const task = (type: string | null, id: string | null, title: string, createdAt: string, assignee: string | null = null) => insertId(runner,
      `INSERT INTO tasks (tenant_id, item_number, title, description, status, related_object_type, related_object_id, assignee_user_id, created_at) VALUES ($1, $2, $3, $3, 'open', $4, $5, $6, $7)`,
      [tenantId, ++number, title, type, id, assignee, createdAt]);
    for (const [type, id] of [['contract', contract], ['spend_item', line], ['incident', incident], ['project', project]] as const) {
      await task(type, id, `Mine ${type}`, '2026-01-01', contributor.id);
      await task(type, id, `Latest ${type}`, '2026-02-01');
    }
    await task(null, null, 'Standalone', '2026-01-01');
    const standalone = `T-${number}`;

    type Person = { id: string; permissions: Record<string, string> };
    const req = (who: Person): any => ({
      user: { sub: who.id }, tenant: { id: tenantId }, isAdmin: false, permissions: who.permissions, queryRunner: { manager: runner.manager },
    });
    const ctx = (who: Person): any => ({
      tenantId, userId: who.id, userRoles: [], isAdmin: false, permissions: who.permissions, queryRunner: { manager: runner.manager }, manager: runner.manager,
    });

    const contracts = app.get(ContractsController);
    const latest = async (who: Person) => {
      const [row] = (await contracts.list({}, req(who))).items;
      const detail = await contracts.get(contract, req(who));
      return [row, detail].map((read) => ('latest_task' in read ? read.latest_task?.description : 'absent'));
    };
    assert.deepEqual(await latest(both), ['Latest contract', 'Latest contract'], 'contract: a reader of the tasks');
    assert.deepEqual(await latest(contributor), ['Mine contract', 'Mine contract'], 'contract: a Business Contributor');
    assert.deepEqual(await latest(recordsOnly), ['absent', 'absent'], 'contract: without the tasks right');
    // A filter on the task's text finds nothing out unless the person reads the tasks.
    const filtered = async (who: Person, text: string) => (await contracts.list({ filters: JSON.stringify({ latest_task_text: { filterType: 'text', type: 'contains', filter: text } }) }, req(who))).items.length;
    assert.deepEqual([await filtered(both, 'Latest'), await filtered(both, 'Elsewhere')], [1, 0], 'contract: the filter of a reader of the tasks');
    assert.deepEqual([await filtered(contributor, 'Latest'), await filtered(contributor, 'Mine')], [0, 1], 'contract: the filter of a Business Contributor');
    assert.equal(await filtered(recordsOnly, 'Latest'), await filtered(recordsOnly, 'Elsewhere'), 'contract: the filter tells nothing without the tasks right');
    console.log('  the latest task of a contract follows the tasks right: OK');

    const lines = app.get(BudgetLinesController);
    const lineTask = async (who: Person) => {
      const [row] = (await lines.summary({}, undefined, ctx(who))).items;
      return row.latest_task === undefined ? 'absent' : row.latest_task?.title;
    };
    assert.equal(await lineTask(both), 'Latest spend_item', 'budget line: a reader of the tasks');
    assert.equal(await lineTask(contributor), 'Mine spend_item', 'budget line: a Business Contributor');
    assert.equal(await lineTask(recordsOnly), 'absent', 'budget line: without the tasks right');
    const lineFilter = async (who: Person, text: string) => (await lines.summary({ filters: JSON.stringify({ latest_task_text: { filterType: 'text', type: 'contains', filter: text } }) }, undefined, ctx(who))).items.length;
    assert.deepEqual([await lineFilter(both, 'Latest'), await lineFilter(contributor, 'Latest'), await lineFilter(contributor, 'Mine')], [1, 0, 1], 'budget line: the filter');
    assert.equal(await lineFilter(recordsOnly, 'Latest'), await lineFilter(recordsOnly, 'Elsewhere'), 'budget line: the filter tells nothing without the tasks right');
    console.log('  the latest task of a budget line follows the tasks right: OK');

    const incidents = app.get(IncidentsController);
    const counts = async (who: Person) => {
      const [row] = (await incidents.list({ sort: 'task_count:DESC' }, ctx(who))).items;
      return [row.task_count, (await incidents.get(incident, ctx(who))).counts.tasks];
    };
    assert.deepEqual(await counts(both), [2, 2], 'incident: a reader of the tasks');
    assert.deepEqual(await counts(contributor), [1, 1], 'incident: a Business Contributor');
    assert.deepEqual(await counts(recordsOnly), [null, null], 'incident: without the tasks right');
    console.log('  the count of an incident follows the tasks right: OK');

    const executor = app.get(AiQueryExecutor);
    const ai = (who: Person) => ({
      tenantId, userId: who.id, isPlatformHost: false, surface: 'mcp' as const, authMethod: 'api_key' as const, manager: runner.manager,
    });
    const detail = async (who: Person, type: string, id: string) => {
      const read = await executor.executeDetail(ai(who), { entity_type: type, entity_id: id });
      return { text: JSON.stringify(read), withheld: (read.fields_withheld ?? []).map((note: { field: string }) => note.field) };
    };
    for (const [type, id, stored, field] of [['contracts', contract, 'contract', 'tasks'], ['budget_lines', line, 'spend_item', 'latest_task'], ['incidents', incident, 'incident', 'tasks']] as const) {
      const full = await detail(both, type, id);
      assert.ok(full.text.includes(`Latest ${stored}`) && !full.withheld.includes(field), `assistant, ${type}: a reader of the tasks`);
      const partial = await detail(contributor, type, id);
      assert.ok(partial.text.includes(`Mine ${stored}`) && !partial.text.includes(`Latest ${stored}`), `assistant, ${type}: a Business Contributor`);
      const without = await detail(recordsOnly, type, id);
      assert.ok(!/(Mine|Latest) /.test(without.text), `assistant, ${type}: no task without the tasks right`);
      assert.ok(without.withheld.includes(field), `assistant, ${type}: said withheld, not absent`);
    }
    const entities = app.get(AiEntityService);
    const projectContext = async (who: Person) => entities.getEntityContext(ai(who), { entity_type: 'projects', entity_id: project });
    assert.ok(JSON.stringify(await projectContext(both)).includes('Latest project'), 'assistant, project: a reader of the tasks');
    const withheldProject = await projectContext(recordsOnly);
    assert.ok(!/(Mine|Latest) project/.test(JSON.stringify(withheldProject)), 'assistant, project: no task without the tasks right');
    assert.ok(withheldProject.fields_withheld?.some((note: { field: string }) => note.field === 'project_tasks'), 'assistant, project: said withheld');
    console.log('  the assistant reads the tasks of a record with the tasks right, and says when it does not: OK');

    const status = async (write: () => Promise<unknown>) => {
      await runner.query('SAVEPOINT write');
      try {
        await write();
        return 200;
      } catch (err: any) {
        if (typeof err?.getStatus !== 'function') throw err;
        return err.getStatus() as number;
      } finally {
        await runner.query('ROLLBACK TO SAVEPOINT write');
      }
    };
    const create = app.get(CreateTaskAiMutationOperation);
    const update = app.get(UpdateTaskFieldsAiMutationOperation);
    for (const [relation, ref] of [['contract', contract], ['budget_line', line], ['incident', incident], ['project', project]] as const) {
      const creates = (who: Person) => status(() => create.prepareCreatePreview(ai(who), { title: 'New', relation_type: relation, relation_ref: ref, due_date: '2026-12-01' }));
      const moves = (who: Person) => status(() => update.prepareCreatePreview(ai(who), { ref: standalone, fields: { relation_type: relation, relation_ref: ref } }));
      assert.deepEqual([await creates(both), await moves(both)], [200, 200], `assistant, ${relation}: with both rights`);
      assert.deepEqual([await creates(tasksOnly), await moves(tasksOnly)], [403, 403], `assistant, ${relation}: without the record's right`);
    }
    console.log('  the assistant writes a task on a record with the record\'s right: OK');
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
  console.log('record-tasks-reads.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
