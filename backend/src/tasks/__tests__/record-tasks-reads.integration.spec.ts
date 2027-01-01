// @database-spec
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import AdmZip = require('adm-zip');
import { DataSource, QueryRunner } from 'typeorm';
import { applyDataAccess } from '../../data-access/data-access';
import { REFRESH_TOKEN_COOKIE_NAME } from '../../auth/auth-cookie.util';

// What a record or a report tells of the tasks outside their own routes: the time of a contributor,
// the portfolio reports, the latest task of a contract or a budget line, the count of an incident, the title in a project's activity, the decision task of a
// renewal, a task's images, the history of a record, and what the assistant reads and writes. Without the tasks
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
  const { AiRecordHistoryService } = require('../../ai/ai-record-history.service');
  const { RecordHistoryService } = require('../../audit/record-history.service');
  const { writeAuditLog } = require('../../audit/audit.service');
  const { CreateTaskAiMutationOperation } = require('../../ai/mutation/operations/create-task.ai-mutation-operation');
  const { UpdateTaskFieldsAiMutationOperation } = require('../../ai/mutation/operations/update-task-fields.ai-mutation-operation');
  const { ContractsController } = require('../../contracts/contracts.controller');
  const { IncidentsController } = require('../../incidents/incidents.controller');
  const { BudgetLinesController } = require('../../spend/budget-lines.controller');
  const { ContractRenewalController } = require('../../contracts/contract-renewal.controller');
  const { DashboardController } = require('../../dashboard/dashboard.controller');
  const { PortfolioProjectsController } = require('../../portfolio/portfolio-projects.controller');
  const { TasksController } = require('../../spend/tasks.controller');
  const { TeamMemberConfigController } = require('../../portfolio/team-member-config.controller');
  const { PortfolioWeeklyReportController } = require('../../portfolio/portfolio-weekly-report.controller');
  const { PortfolioUpcomingReportController } = require('../../portfolio/portfolio-upcoming-report.controller');
  const { PortfolioFlowReportController } = require('../../portfolio/portfolio-flow-report.controller');
  const { PortfolioSteeringSummaryController } = require('../../portfolio/portfolio-steering-summary.controller');
  const { PortfolioAssigneeAttentionController } = require('../../portfolio/portfolio-assignee-attention.controller');
  const { PortfolioClassificationGapsController } = require('../../portfolio/portfolio-classification-gaps.controller');
  const { PortfolioTimeLoggedReportController } = require('../../portfolio/portfolio-time-logged-report.controller');
  const { PortfolioCapacityReportController } = require('../../portfolio/portfolio-capacity-report.controller');
  const { PortfolioReportFilterValuesController } = require('../../portfolio/portfolio-report-filter-values.controller');
  const { renewalSourceRef } = require('../../contracts/contract-renewal');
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
    const records = { contracts: 'member', budget: 'member', incidents: 'contributor', portfolio_projects: 'contributor', portfolio_requests: 'member' };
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
    // Reads every project through another role, and the tasks of those they take part in only.
    const outside = await person('Projects read', { portfolio_projects: 'reader' });
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) SELECT $1, $2, id, false FROM roles WHERE tenant_id = $1 AND role_name = 'Business Contributor'`, [tenantId, outside.id]);
    outside.permissions = { ...contributor.permissions };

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

    // The title of a task created in a project: its activity, and the home page of the people of the project.
    await runner.query(`UPDATE portfolio_projects SET it_lead_id = $2, business_sponsor_id = $3 WHERE id = $1`, [project, recordsOnly.id, both.id]);
    await runner.query(
      `INSERT INTO portfolio_activities (tenant_id, project_id, author_id, type, changed_fields) VALUES ($1, $2, $3, 'change', '{"task_created":[null,"Created title"]}'::jsonb)`,
      [tenantId, project, both.id]);
    const counted = [null, { labels: null, hidden: 1 }];
    const activity = async (who: Person) => (await app.get(PortfolioProjectsController).get(project, { include: 'activities' }, ctx(who))).activities[0].changed_fields.task_created;
    const home = async (who: Person) => (await app.get(DashboardController).getTeamActivity('10', '30', ctx(who)))[0].changedFields.task_created;
    for (const [name, who] of Object.entries({ both, contributor })) {
      assert.deepEqual([await activity(who), await home(who)], [[null, 'Created title'], [null, 'Created title']], `project activity: ${name}`);
    }
    assert.deepEqual([await activity(recordsOnly), await home(recordsOnly)], [counted, counted], 'project activity: without the tasks right, a task was created');
    assert.deepEqual(await activity(outside), counted, 'project activity: a Business Contributor outside the project');
    console.log('  the title of a task created in a project follows the tasks right: OK');

    // The decision task of a contract's renewal, read and after an action.
    const renewals = app.get(ContractRenewalController);
    const start = new Date();
    start.setUTCMonth(start.getUTCMonth() - 11, 1);
    await runner.query(`UPDATE contracts SET start_date = $2, auto_renewal = true, notice_period_months = 0 WHERE id = $1`, [contract, start.toISOString().slice(0, 10)]);
    const { term } = await renewals.get(contract, undefined, req(both));
    const [mine] = await runner.query(`SELECT id, item_number FROM tasks WHERE tenant_id = $1 AND title = 'Mine contract'`, [tenantId]);
    const [notMine] = await runner.query(`SELECT id, item_number FROM tasks WHERE tenant_id = $1 AND title = 'Latest contract'`, [tenantId]);
    const decisionTask = async (who: Person, decision: { id: string }) => {
      await runner.query('SAVEPOINT decision');
      try {
        await runner.query(
          `INSERT INTO audit_log (tenant_id, table_name, record_id, action, after_json, source, source_ref) VALUES ($1, 'contracts', $2, 'update', $3, 'system', $4)`,
          [tenantId, contract, JSON.stringify({ renewal_task: { task_id: decision.id } }), renewalSourceRef(term.term_end)]);
        const read = await renewals.get(contract, undefined, req(who));
        const answer = await new ContractRenewalController({ act: async () => ({ ...read, task: { id: decision.id, item_number: 1, status: 'open', assignee_name: null } }) }).renew(contract, {}, req(who));
        return [read.state, read.task?.id ?? null, answer.task?.id ?? null];
      } finally {
        await runner.query('ROLLBACK TO SAVEPOINT decision');
      }
    };
    assert.deepEqual(await decisionTask(both, notMine), ['pending', notMine.id, notMine.id], 'renewal: a reader of the tasks');
    assert.deepEqual(await decisionTask(recordsOnly, notMine), ['pending', null, null], 'renewal: without the tasks right');
    assert.deepEqual(await decisionTask(contributor, notMine), ['pending', null, null], 'renewal: a Business Contributor who does not take part in the task');
    assert.deepEqual(await decisionTask(contributor, mine), ['pending', mine.id, mine.id], 'renewal: a Business Contributor who takes part in it');
    console.log('  the decision task of a renewal follows the tasks right: OK');

    // An image of a task's description, as its download.
    const image = async (who: Person, task: { id: string }) => {
      await runner.query('SAVEPOINT image');
      try {
        const attachment = await insertId(runner,
          `INSERT INTO task_attachments (tenant_id, task_id, original_filename, stored_filename, storage_path, source_field) VALUES ($1, $2, 'inline.png', 'inline.png', 'files/inline.png', 'description')`,
          [tenantId, task.id]);
        const token = randomUUID();
        await runner.query(
          `INSERT INTO refresh_tokens (tenant_id, user_id, token_hash, expires_at) VALUES ($1, $2, $3, now() + interval '1 hour')`,
          [tenantId, who.id, createHash('sha256').update(token).digest('hex')]);
        const connection = {
          connect: async () => undefined, startTransaction: async () => undefined, commitTransaction: async () => undefined,
          rollbackTransaction: async () => undefined, release: async () => undefined, isTransactionActive: false, manager: runner.manager,
          query: (sql: string, params: unknown[]) => (/FROM tenants/.test(sql) ? Promise.resolve([{ id: tenantId }]) : runner.query(sql, params)),
        };
        const page = Object.assign(Object.create(Object.getPrototypeOf(app.get(TasksController))), app.get(TasksController), {
          attachmentsSvc: { repo: { manager: { connection: { createQueryRunner: () => connection } } } },
          storage: { getObjectStream: async () => ({ stream: { pipe: () => undefined } }) },
        });
        let answered = 200;
        const res = { setHeader: () => undefined, status: (code: number) => { answered = code; return res; }, send: () => undefined };
        await page.viewAttachmentInline(slug, attachment, { headers: { cookie: `${REFRESH_TOKEN_COOKIE_NAME}=${token}` } }, res);
        return answered;
      } finally {
        await runner.query('ROLLBACK TO SAVEPOINT image');
      }
    };
    assert.deepEqual([await image(both, notMine), await image(recordsOnly, notMine)], [200, 404], 'image: the tasks right');
    assert.deepEqual([await image(contributor, notMine), await image(contributor, mine)], [404, 200], 'image: a Business Contributor');
    console.log('  an image of a task follows the rule of its download: OK');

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

    // The history of a record: the tasks that were created on it, came from another record, went to
    // another one, were detached or deleted since, on its page and for the assistant.
    await runner.query('SAVEPOINT history');
    const histories = [['contracts', 'contracts', contract], ['spend_items', 'budget_lines', line], ['incidents', 'incidents', incident], ['portfolio_projects', 'projects', project]] as const;
    const places = [['contract', contract], ['spend_item', line], ['incident', incident], ['project', project]] as const;
    const moved: Array<{ title: string; id: string; reference: string }> = [];
    for (let start = 0; start < places.length; start += 1) {
      for (const [title, assignee] of [['Moved own', contributor.id], ['Moved other', null], ['Moved deleted', null]] as const) {
        const id = await task(null, null, title, '2026-01-01', assignee);
        moved.push({ title, id, reference: `T-${number}` });
        const [{ row }] = await runner.query(`SELECT to_jsonb(t) AS row FROM tasks t WHERE t.id = $1`, [id]);
        const steps = [places[start], places[(start + 1) % places.length], places[start], [null, null] as const]
          .map(([type, related]) => ({ ...row, related_object_type: type, related_object_id: related }));
        const write = (action: 'create' | 'update' | 'delete', before: unknown, after: unknown) => writeAuditLog(runner.manager, { table: 'tasks', recordId: id, action, before, after, userId: both.id });
        await write('create', null, steps[0]);
        for (let i = 1; i < steps.length; i += 1) await write('update', steps[i - 1], steps[i]);
        if (title !== 'Moved deleted') continue;
        await write('delete', steps[0], null);
        await runner.query(`DELETE FROM tasks WHERE id = $1`, [id]);
      }
    }
    const inHistory = (read: unknown) => {
      const text = JSON.stringify(read);
      return [...new Set(moved.filter(({ title, id, reference }) => text.includes(title) || text.includes(id) || new RegExp(`${reference}\\b`).test(text)).map(({ title }) => title))];
    };
    for (const [table, type, id] of histories) {
      for (const [name, who, named] of [['a reader of the tasks', both, ['Moved own', 'Moved other']], ['a Business Contributor', contributor, ['Moved own']], ['without the tasks right', recordsOnly, []]] as const) {
        const page = await app.get(RecordHistoryService).list(ctx(who), table, id, { limit: '100' });
        assert.deepEqual(inHistory(page), named, `history, ${table}: ${name}`);
        assert.ok(JSON.stringify(page).includes('{"hidden":true,"kind":"task"'), `history, ${table}: ${name}, a task`);
        assert.deepEqual(inHistory(await app.get(AiRecordHistoryService).getRecordHistory(ai(who), { entity_type: type, entity_id: id, limit: 50 })), named, `assistant, history, ${table}: ${name}`);
      }
    }
    await runner.query(`UPDATE tasks SET related_object_type = 'contract', related_object_id = $2 WHERE tenant_id = $1 AND title = 'Moved other'`, [tenantId, contract]);
    await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [both.id]);
    assert.equal(await applyDataAccess(runner, both.id), 'limited');
    assert.deepEqual(inHistory(await app.get(RecordHistoryService).list(ctx(both), 'portfolio_projects', project, { limit: '100' })), ['Moved own'], 'history: a task gone to a contract outside the data access');
    await runner.query('ROLLBACK TO SAVEPOINT history');
    assert.equal(await applyDataAccess(runner, both.id), 'all');
    console.log('  the history of a record names the tasks to their readers: OK');

    // Whether the page of a project's task may change it, as the project's task routes check it.
    const projectsReader = await person('Projects reader', { portfolio_projects: 'reader', tasks: 'member' });
    const changes = async (who: Person, title: string) => {
      const [row] = await runner.query(`SELECT id FROM tasks WHERE tenant_id = $1 AND title = $2`, [tenantId, title]);
      return (await app.get(TasksController).getOne(row.id, req(who))).can_contribute;
    };
    assert.deepEqual([await changes(both, 'Mine project'), await changes(contributor, 'Mine project')], [true, true], 'page of a project task: its contributors');
    assert.equal(await changes(projectsReader, 'Mine project'), false, 'page of a project task: a reader of the projects');
    // Given a task of a project they take no part in, a Business Contributor reads it.
    await runner.query(`UPDATE tasks SET assignee_user_id = $2 WHERE tenant_id = $1 AND title = 'Latest project'`, [tenantId, outside.id]);
    assert.equal(await changes(outside, 'Latest project'), false, 'page of a project task: a Business Contributor outside the project');
    await runner.query(`UPDATE tasks SET assignee_user_id = NULL WHERE tenant_id = $1 AND title = 'Latest project'`, [tenantId]);
    assert.equal(await changes(both, 'Standalone'), undefined, 'page of a task without a project: the tasks right decides');
    console.log('  the page of a project task follows the right on the project: OK');

    // The time a contributor logged: kept with its project, the task named to its readers.
    const member = await insertId(runner, `INSERT INTO portfolio_team_member_configs (tenant_id, item_number, user_id) VALUES ($1, 1, $2)`, [tenantId, both.id]);
    const taskIds: Record<string, string> = Object.fromEntries((await runner.query(`SELECT title, id FROM tasks WHERE tenant_id = $1`, [tenantId])).map((row: { title: string; id: string }) => [row.title, row.id]));
    for (const title of ['Mine project', 'Standalone']) {
      await runner.query(
        `INSERT INTO task_time_entries (tenant_id, task_id, user_id, logged_by_id, hours, category, notes, logged_at) VALUES ($1, $2, $3, $3, 2, 'it', $4, now())`,
        [tenantId, taskIds[title], both.id, `Note ${title}`]);
    }
    const time = async (who: Person) => (await app.get(TeamMemberConfigController).listTimeEntries(member, req(who)))
      .map((row: any) => [row.source_label, row.task_id !== null, row.project_id === project, row.notes])
      .sort((a: any[], b: any[]) => Number(b[2]) - Number(a[2]));
    assert.deepEqual(await time(both), [['Mine project', true, true, 'Note Mine project'], ['Standalone', true, false, 'Note Standalone']], 'time: a reader of the tasks');
    assert.deepEqual(await time(contributor), [['Mine project', true, true, 'Note Mine project'], [null, false, false, null]], 'time: a Business Contributor');
    assert.deepEqual(await time(recordsOnly), [[null, false, true, null], [null, false, false, null]], 'time: without the tasks right, the time and the project, no note');
    // A task of a confidential incident is named to the people who see the incident.
    await runner.query('SAVEPOINT confidential');
    await runner.query(`UPDATE incidents SET confidential = true WHERE id = $1`, [incident]);
    await runner.query(`UPDATE task_time_entries SET task_id = $2 WHERE tenant_id = $1 AND task_id = $3`, [tenantId, taskIds['Latest incident'], taskIds.Standalone]);
    assert.deepEqual((await time(both))[1], [null, false, false, null], 'time: a task of a confidential incident');
    await runner.query(`UPDATE incidents SET owner_user_id = $2 WHERE id = $1`, [incident, both.id]);
    assert.deepEqual((await time(both))[1], ['Latest incident', true, false, 'Note Standalone'], 'time: to the owner of the incident');
    await runner.query('ROLLBACK TO SAVEPOINT confidential');
    console.log('  the time of a contributor names the tasks to their readers: OK');

    // The portfolio reports: the tasks of the period, those falling due, those that stopped moving.
    // In the project, a Business Contributor takes part in every task; outside it, in none.
    await runner.query(`UPDATE tasks SET due_date = current_date + 1 WHERE tenant_id = $1 AND title IN ('Mine project', 'Standalone')`, [tenantId]);
    await runner.query(`SAVEPOINT reports`);
    const named = (read: unknown) => ['Mine project', 'Standalone'].filter((title) => JSON.stringify(read).includes(title));
    const day = (offset: number) => new Date(Date.now() + offset * 86_400_000).toISOString().slice(0, 10);
    const period = { startDate: '2025-12-01', endDate: day(1), tz: 'UTC' };
    for (const title of ['Mine project', 'Standalone']) {
      await runner.query(
        `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, user_id, created_at) VALUES ($1, 'tasks', $2, 'create', NULL, '{"status":"open"}'::jsonb, $3, '2026-01-01')`,
        [tenantId, taskIds[title], both.id]);
    }
    // A request whose origin task changed over the period, and one whose origin task was deleted.
    const request = await insertId(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name, requestor_id) VALUES ($1, $3, 'Request', $2)`, [tenantId, both.id, ++number]);
    await runner.query(
      `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, user_id, created_at)
       VALUES ($1, 'portfolio_requests', $2, 'update', jsonb_build_object('origin_task_id', $3::text, 'origin_task', 'T-99: Deleted'), '{"origin_task_id":null,"origin_task":null}'::jsonb, $4, now())`,
      [tenantId, request, taskIds.Standalone, both.id]);
    // Two more: the origin task is gone for the first, hangs off a contract for the second.
    for (const origin of [randomUUID(), taskIds['Latest contract']]) {
      const other = await insertId(runner, `INSERT INTO portfolio_requests (tenant_id, item_number, name, requestor_id) VALUES ($1, $3, 'Request', $2)`, [tenantId, both.id, ++number]);
      await runner.query(
        `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, user_id, created_at)
         VALUES ($1, 'portfolio_requests', $2, 'update', jsonb_build_object('origin_task_id', $3::text), '{"origin_task_id":null}'::jsonb, $4, now())`,
        [tenantId, other, origin, both.id]);
    }

    const weekly = app.get(PortfolioWeeklyReportController);
    const review = (who: Person, query: object = {}) => weekly.list({ ...period, ...query }, ctx(who));
    const file = async (who: Person, query: object) => {
      let content: any;
      await weekly.export({ ...period, language: 'en', ...query }, ctx(who), req(who), { setHeader: () => undefined, send: (sent: unknown) => { content = sent; } } as any);
      if (typeof content === 'string') return content;
      return new AdmZip(content).getEntries().filter((entry: any) => entry.entryName.endsWith('.xml')).map((entry: any) => entry.getData().toString('utf8')).join('\n');
    };
    const denied = 'You do not have access to tasks.';
    for (const query of [{}, { groupBy: 'person' }, { entities: 'task' }]) {
      const label = JSON.stringify(query);
      assert.deepEqual(named((await review(both, query)).tasks), ['Mine project', 'Standalone'], `review ${label}: a reader of the tasks`);
      assert.deepEqual(named((await review(contributor, query)).tasks), ['Mine project'], `review ${label}: a Business Contributor`);
      const without = await review(recordsOnly, query);
      assert.deepEqual([without.tasks, 'byPerson' in without, named(without)], [null, false, []], `review ${label}: without the tasks right, no tasks section`);
      for (const format of ['csv', 'xlsx']) {
        assert.deepEqual(named(await file(both, { ...query, format })), ['Mine project', 'Standalone'], `review ${label}, ${format}: a reader of the tasks`);
        assert.ok(!(await file(both, { ...query, format })).includes(denied), `review ${label}, ${format}: nothing withheld`);
        assert.deepEqual(named(await file(contributor, { ...query, format })), ['Mine project'], `review ${label}, ${format}: a Business Contributor`);
        const withheld = await file(recordsOnly, { ...query, format });
        assert.deepEqual([named(withheld), withheld.includes(denied), withheld.includes('Tasks created')], [[], true, false], `review ${label}, ${format}: without the tasks right, one sentence`);
      }
    }
    assert.ok(!(await file(recordsOnly, { entities: 'request', format: 'csv' })).includes(denied), 'review: a file without the tasks does not speak of them');
    // What the three requests say of their origin task, on the screen and in the files.
    const origins = async (who: Person, query: object = { entities: 'request' }) => {
      const shown = (await review(who, query)).requests.modified.flatMap((row: any) => row.changes.fields).map((field: any) => (field.taskHidden ? 'a task' : field.before || 'unknown'));
      const read = async (format: string) => (await file(who, { ...query, format })).match(/Origin task: [^;"\n<→]*/g)!.map((found) => found.slice('Origin task: '.length).trim().toLowerCase()).sort();
      const screen = shown.map((value: string) => value.toLowerCase()).sort();
      assert.deepEqual([await read('csv'), await read('xlsx')], [screen, screen], 'review, origin task: the files say what the screen says');
      return shown.sort();
    };
    const everything = await person('Every task', { ...records, incidents: 'admin', tasks: 'member' });
    assert.deepEqual(await origins(everything), ['Latest contract', 'Standalone', 'T-99: Deleted', 'unknown'], 'review, origin task: a person who reads every task');
    await runner.query('SAVEPOINT limited');
    await runner.query(`UPDATE users SET data_access_mode = 'limited' WHERE id = $1`, [everything.id]);
    assert.equal(await applyDataAccess(runner, everything.id), 'limited');
    const limited = await origins(everything);
    await runner.query('ROLLBACK TO SAVEPOINT limited');
    assert.equal(await applyDataAccess(runner, everything.id), 'all');
    assert.ok(!limited.includes('T-99: Deleted'), 'review, deleted origin task: limited data access');
    for (const [name, who] of Object.entries({ both, contributor, recordsOnly })) {
      assert.ok(!(await origins(who)).includes('T-99: Deleted'), `review, deleted origin task: ${name}`);
    }
    assert.deepEqual(limited, ['Standalone', 'a task', 'a task', 'a task'], 'review, origin task: limited data access');
    assert.deepEqual(await origins(both), ['Latest contract', 'Standalone', 'a task', 'a task'], 'review, origin task: a reader of the tasks who does not see every incident');
    for (const [name, who] of Object.entries({ contributor, recordsOnly })) {
      assert.deepEqual(await origins(who), ['a task', 'a task', 'a task', 'a task'], `review, origin task: ${name}`);
    }
    console.log('  the review of the period names the tasks to their readers, and says when it does not: OK');

    const upcoming = async (who: Person) => (await app.get(PortfolioUpcomingReportController).getUpcoming({ tz: 'UTC' }, ctx(who))).tasks;
    assert.deepEqual(named(await upcoming(both)), ['Mine project', 'Standalone'], 'deadlines: a reader of the tasks');
    assert.deepEqual(named(await upcoming(contributor)), ['Mine project'], 'deadlines: a Business Contributor');
    assert.equal(await upcoming(recordsOnly), null, 'deadlines: without the tasks right, no tasks block');
    const flow = async (who: Person) => (await app.get(PortfolioFlowReportController).getFlowReport({ tz: 'UTC' }, ctx(who))).byStatus.tasks;
    const [all, own, counted2] = [await flow(both), await flow(contributor), await flow(recordsOnly)];
    assert.deepEqual([named(all.items), named(own.items), counted2.items], [['Mine project', 'Standalone'], ['Mine project'], null], 'flow: the stuck tasks named to their readers');
    assert.deepEqual([own.total, counted2.total], [all.total, all.total], 'flow: the figures count every task');
    console.log('  the deadlines and the flow name the tasks to their readers: OK');

    // The other reports give figures only: no task is named, whoever reads them.
    const sent = async (write: (res: any) => Promise<unknown>) => {
      const parts: string[] = [];
      const keep = (part: unknown) => { parts.push(String(part)); };
      await write({ setHeader: () => undefined, set: () => undefined, write: keep, send: keep, end: (part?: unknown) => part && keep(part) });
      return parts.join('');
    };
    const as = ctx(recordsOnly);
    const capacity = app.get(PortfolioCapacityReportController);
    const logged = app.get(PortfolioTimeLoggedReportController);
    const figures: Record<string, () => unknown> = {
      'steering-summary': () => app.get(PortfolioSteeringSummaryController).getSteeringSummary({ tz: 'UTC' }, as),
      'attention-by-assignee': () => app.get(PortfolioAssigneeAttentionController).getAttentionByAssignee({ tz: 'UTC' }, as),
      'classification-gaps': () => app.get(PortfolioClassificationGapsController).getClassificationGaps(as),
      'time-logged': () => logged.getTimeLogged({ tz: 'UTC' }, as),
      'time-logged/export': () => sent((res) => logged.exportTimeLogged({ tz: 'UTC', format: 'csv', language: 'en' }, as, res)),
      'capacity-heatmap': () => capacity.getCapacityHeatmap(undefined, undefined, undefined, undefined, req(recordsOnly)),
      'capacity-heatmap/contributor/:contributorId': () => capacity.getContributorBreakdown(both.id, undefined, req(recordsOnly)),
      'capacity-heatmap/export': () => sent((res) => capacity.exportCapacityHeatmap({ format: 'csv', language: 'en' }, as, res)),
      'filter-values': () => app.get(PortfolioReportFilterValuesController).list(as),
      'weekly/filter-values': () => weekly.listFilterValues(as),
    };
    for (const [name, read] of Object.entries(figures)) {
      const answer = await read();
      const text = typeof answer === 'string' ? answer : JSON.stringify(answer);
      assert.ok(text.length > 10, `${name} answers`);
      assert.ok(!/(Mine|Latest) (project|contract)|Standalone|\bT-\d/.test(text), `${name}: figures, no task named`);
    }
    await runner.query(`ROLLBACK TO SAVEPOINT reports`);
    console.log('  the other reports name no task: OK');

    // The task a request came from, as the request's page shows it.
    const origin = async (who: Person, task: { id: string; item_number: number }) => {
      await runner.query('SAVEPOINT origin');
      try {
        const request = await insertId(runner,
          `INSERT INTO portfolio_requests (tenant_id, item_number, name, requestor_id, origin_task_id) VALUES ($1, $2, 'Request', $3, $4)`,
          [tenantId, ++number, contributor.id, task.id]);
        const context = await entities.getEntityContext(ai(who), { entity_type: 'requests', entity_id: request });
        return JSON.stringify(context).includes(`T-${task.item_number} `);
      } finally {
        await runner.query('ROLLBACK TO SAVEPOINT origin');
      }
    };
    assert.deepEqual([await origin(both, notMine), await origin(recordsOnly, notMine)], [true, false], 'assistant, request: the origin task on the tasks right');
    assert.deepEqual([await origin(contributor, notMine), await origin(contributor, mine)], [false, true], 'assistant, request: the origin task of a Business Contributor');
    console.log('  the assistant names the origin task of a request to its readers: OK');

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
