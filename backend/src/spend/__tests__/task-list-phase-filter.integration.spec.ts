import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';

// The phase, stream and category filters of the task list read the project's values inside the
// person's participation. Every set (empty, one value, two, the project level) answers through
// the route, for an administrator and for a Business Contributor: an empty set never errors.

process.env.STRIPE_SECRET_KEY = '';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'task-list-phase-filter-spec';

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  return (await runner.query(`${sql} RETURNING id`, params))[0].id;
}

async function run() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for task-list-phase-filter.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { TasksController } = require('../tasks.controller');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const tasks = app.get(TasksController);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const tenantId = randomUUID();
    const slug = `task-phase-${tenantId.slice(0, 8)}`;
    await runner.query(
      `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
       VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
      [tenantId, slug, slug],
    );
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
    const roleId = await insertId(runner, `INSERT INTO roles (tenant_id, role_name) VALUES ($1, 'Business Contributor')`, [tenantId]);
    const userId = await insertId(runner,
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, 'Bea', 'Contributor', $3, 'enabled')`,
      [tenantId, `bc-${tenantId.slice(0, 8)}@example.test`, roleId]);
    const project = await insertId(runner,
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, business_lead_id) VALUES ($1, 1, 'Mine', $2)`, [tenantId, userId]);
    const phase = async (name: string) => insertId(runner,
      `INSERT INTO portfolio_project_phases (tenant_id, project_id, name) VALUES ($1, $2, $3)`, [tenantId, project, name]);
    const design = await phase('Design');
    const build = await phase('Build');
    let number = 0;
    const task = async (title: string, phaseId: string | null) => {
      number += 1;
      return insertId(runner,
        `INSERT INTO tasks (tenant_id, item_number, title, status, related_object_type, related_object_id, phase_id, labels, owner_ids, viewer_ids)
         VALUES ($1, $2, $3, 'open', 'project', $4, $5, '[]'::jsonb, '[]'::jsonb, jsonb_build_array($6::text))`,
        [tenantId, number, title, project, phaseId, userId]);
    };
    const designTask = await task('Design task', design);
    const buildTask = await task('Build task', build);
    const projectLevel = await task('Project level task', null);

    const admin = {
      tenantId, userId, isAdmin: true, permissions: { tasks: 'admin', portfolio_projects: 'admin' },
      manager: runner.manager, queryRunner: runner, user: { sub: userId }, tenant: { id: tenantId },
    };
    const contributor = {
      ...admin, isAdmin: false, permissions: { tasks: 'member', portfolio_projects: 'contributor' },
    };
    const listed = async (req: any, field: string, values: Array<string | null>) => {
      const answer = await tasks.list({ limit: 50, filters: JSON.stringify({ [field]: { filterType: 'set', values } }) }, req);
      return answer.items.map((item: { id: string }) => item.id).sort();
    };
    const sorted = (ids: string[]) => [...ids].sort();
    for (const [who, req] of [['administrator', admin], ['contributor', contributor]] as const) {
      assert.deepEqual(await listed(req, 'phase_name', []), [], `${who}: no phase ticked`);
      assert.deepEqual(await listed(req, 'phase_name', ['Design']), [designTask], `${who}: one phase`);
      assert.deepEqual(await listed(req, 'phase_name', ['Design', 'Build']), sorted([designTask, buildTask]), `${who}: two phases`);
      assert.deepEqual(await listed(req, 'phase_name', [null]), [projectLevel], `${who}: project level`);
      for (const field of ['project_stream_name', 'project_category_name']) {
        assert.deepEqual(await listed(req, field, []), [], `${who}: ${field} with nothing ticked`);
      }
    }
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
