// @database-spec
import 'dotenv/config';
import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BadRequestException } from '@nestjs/common';
import type { QueryRunner } from 'typeorm';
import dataSource from '../../data-source';
import { closeMarkdownWorkers } from '../../common/markdown-worker';
import { inRolledBackTransaction, seedCreationTenant } from '../../common/creation/__tests__/creation-cancel.fixtures';
import { PortfolioProjectsController } from '../portfolio-projects.controller';
import { PortfolioProjectsListService } from '../services/portfolio-projects-list.service';

/**
 * `GET /portfolio/projects/planning/timeline` through its controller, on the real list service:
 * `category` takes one category id as before, or several comma separated (the projects of any of
 * them); `status` arrives as one value (a string) or repeated keys (an array). An unknown, malformed
 * or repeated value is a 400.
 */

type Timeline = { projects: Array<{ name: string }> };

async function seed(runner: QueryRunner) {
  const s = await seedCreationTenant(runner, { portfolio_projects: 'reader' });
  const category = async (name: string) => (await runner.query(
    `INSERT INTO portfolio_categories (tenant_id, name) VALUES ($1, $2) RETURNING id`,
    [s.tenantId, name],
  ))[0].id as string;
  const infra = await category('Infrastructure');
  const apps = await category('Applications');
  const other = await category('Other');
  let n = 0;
  const project = async (name: string, status: string, categoryId: string | null) => {
    n += 1;
    await runner.query(
      `INSERT INTO portfolio_projects (id, tenant_id, name, item_number, status, category_id, planned_start, planned_end)
       VALUES ($1, $2, $3, $4, $5, $6, current_date - 10, current_date + 30)`,
      [randomUUID(), s.tenantId, name, n, status, categoryId],
    );
  };
  await project('Network', 'planned', infra);
  await project('Portal', 'in_progress', apps);
  await project('Archive', 'in_testing', other);
  await project('Loose', 'planned', null);
  return { ...s, infra, apps, other };
}

async function run() {
  await dataSource.initialize();
  try {
    await inRolledBackTransaction(async (runner) => {
      const f = await seed(runner);
      const list = new PortfolioProjectsListService({} as never);
      const facade = { getTimelineData: (query: any, opts: any) => list.getTimelineData(query, opts) };
      const controller = new (PortfolioProjectsController as any)(facade);
      const ctx = { tenantId: f.tenantId, userId: f.creatorId, isAdmin: false, permissions: f.permissions, manager: runner.manager };
      const read = async (category: unknown, status: unknown): Promise<string[]> => {
        const answer: Timeline = await controller.getTimelineData('3', category, status, ctx);
        return answer.projects.map((p) => p.name).sort();
      };
      const refused = async (category: unknown, status: unknown, message: RegExp) => {
        await assert.rejects(() => read(category, status), (err: unknown) => {
          assert.ok(err instanceof BadRequestException, `expected a 400, got ${err}`);
          assert.match(err.message, message);
          return true;
        }, `${JSON.stringify(category)} ${JSON.stringify(status)}`);
      };

      assert.deepEqual(await read(undefined, undefined), ['Archive', 'Loose', 'Network', 'Portal'], 'no filter');
      // One status arrives as a string, several as repeated keys (an array).
      assert.deepEqual(await read(undefined, 'planned'), ['Loose', 'Network'], 'one status');
      assert.deepEqual(await read(undefined, ['planned', 'in_progress']), ['Loose', 'Network', 'Portal'], 'two statuses');
      // One category as before, several comma separated.
      assert.deepEqual(await read(f.infra, undefined), ['Network'], 'one category');
      assert.deepEqual(await read(`${f.infra},${f.apps}`, undefined), ['Network', 'Portal'], 'two categories');
      assert.deepEqual(await read(`${f.infra},${f.apps.toUpperCase()}`, 'in_progress'), ['Portal'], 'categories and a status');

      const missing = '00000000-0000-4000-8000-000000000000';
      await refused('Infrastructure', undefined, /category must be category ids/);
      await refused(`${f.infra},${missing}`, undefined, /category: no such category/);
      await refused(`${f.infra},${f.infra}`, undefined, /category names a value twice/);
      await refused([f.infra, f.apps], undefined, /category must be given once/);
      await refused(undefined, 'started', /status must be one of/);
      await refused(undefined, ['planned', 'planned'], /status names a value twice/);
      console.log('planning timeline route: one or several categories and statuses, unknown, malformed and repeated values refused: OK');
    });
  } finally {
    await closeMarkdownWorkers();
    await dataSource.destroy();
  }
  console.log('portfolio-planning-timeline-route.integration.spec: OK');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
