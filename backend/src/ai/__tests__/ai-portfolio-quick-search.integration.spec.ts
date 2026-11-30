import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { NestFactory } from '@nestjs/core';
import { DataSource, QueryRunner } from 'typeorm';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import type { AiExecutionContextWithManager, AiEntitySummaryDto } from '../ai.types';

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'ai-portfolio-quick-search-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Family = 'projects' | 'requests';
type Reader = { tenantId: string; userId: string };
type Match = { ref: string; label: string; status: string };

async function setTenant(runner: QueryRunner, tenantId: string) {
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
}

async function seedTenant(runner: QueryRunner) {
  const tenantId = randomUUID();
  const slug = `portfolio-search-${tenantId.slice(0, 8)}`;
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status) VALUES ($1, $2::text, $2::text, 'active')`,
    [tenantId, slug],
  );
  await setTenant(runner, tenantId);

  async function user(role: string, firstName: string): Promise<Reader> {
    const [{ id: roleId }] = await runner.query(
      `INSERT INTO roles (tenant_id, role_name) VALUES ($1, $2) RETURNING id`, [tenantId, role],
    );
    for (const resource of ['portfolio_projects', 'portfolio_requests']) {
      await runner.query(
        `INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, 'reader')`,
        [tenantId, roleId, resource],
      );
    }
    const [{ id: userId }] = await runner.query(
      `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status)
       VALUES ($1, $2, $3, 'Martin', $4, 'enabled') RETURNING id`,
      [tenantId, `${randomUUID()}@example.test`, firstName, roleId],
    );
    await runner.query(
      `INSERT INTO user_roles (tenant_id, user_id, role_id, is_primary) VALUES ($1, $2, $3, true)`,
      [tenantId, userId, roleId],
    );
    return { tenantId, userId };
  }

  return { tenantId, user };
}

const projects: Match[] = [
  { ref: 'PRJ-21', label: 'Archive', status: 'done' },
  { ref: 'PRJ-22', label: 'Bridge', status: 'in_progress' },
  { ref: 'PRJ-23', label: 'Cabling', status: 'in_progress' },
];
const requests: Match[] = [
  { ref: 'REQ-21', label: 'Handover', status: 'pending_review' },
  { ref: 'REQ-22', label: 'Network', status: 'converted' },
];
const otherProject = { ref: 'PRJ-21', label: 'Workshop', status: 'planned' };
const otherRequest = { ref: 'REQ-21', label: 'Survey', status: 'approved' };
const company = 'Meridian %_ Partners';

async function seed(runner: QueryRunner) {
  const primary = await seedTenant(runner);
  const reader = await primary.user('Administrator', 'Alice');
  const contributor = await primary.user('Business Contributor', 'Delphine');
  const [{ id: companyId }] = await runner.query(
    `INSERT INTO companies (tenant_id, name, country_iso, city) VALUES ($1, $2, 'FR', 'Lyon') RETURNING id`,
    [primary.tenantId, company],
  );
  for (const [index, project] of projects.entries()) {
    await runner.query(
      `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, origin, company_id, business_lead_id)
       VALUES ($1, $2, $3, $4, 'fast_track', $5, $6)`,
      [primary.tenantId, 21 + index, project.label, project.status, companyId, index === 1 ? contributor.userId : null],
    );
  }
  for (const [index, request] of requests.entries()) {
    await runner.query(
      `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, company_id, requestor_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [primary.tenantId, 21 + index, request.label, request.status, companyId, index === 1 ? contributor.userId : null],
    );
  }

  const other = await seedTenant(runner);
  const otherReader = await other.user('Administrator', 'Bernard');
  await runner.query(
    `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, 21, $2, $3)`,
    [other.tenantId, otherProject.label, otherProject.status],
  );
  await runner.query(
    `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 21, $2, $3)`,
    [other.tenantId, otherRequest.label, otherRequest.status],
  );
  return { reader, contributor, otherReader };
}

test('Portfolio quick search across list, ids, filter values, and Kad/MCP tools', async (t) => {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for the portfolio search spec.');
  const { AppModule } = require('../../app.module') as typeof import('../../app.module');
  const { PortfolioProjectsService } = require('../../portfolio/services/portfolio-projects.service') as typeof import('../../portfolio/services/portfolio-projects.service');
  const { PortfolioRequestsService } = require('../../portfolio/portfolio-requests.service') as typeof import('../../portfolio/portfolio-requests.service');
  const { AiCapabilityDispatcherService } = require('../control-plane/dispatcher/ai-capability-dispatcher.service') as typeof import('../control-plane/dispatcher/ai-capability-dispatcher.service');
  const { AiPolicyService } = require('../ai-policy.service') as typeof import('../ai-policy.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  // Authentication and installation readiness belong to the surface. Keep the real tool and entity permissions.
  app.get(AiPolicyService).assertSurfaceAccess = async () => undefined;
  const dispatcher = app.get(AiCapabilityDispatcherService);
  const runner = app.get(DataSource).createQueryRunner();
  await runner.connect();
  await runner.startTransaction();
  try {
    const { reader, contributor, otherReader } = await seed(runner);
    const services = { projects: app.get(PortfolioProjectsService), requests: app.get(PortfolioRequestsService) };

    async function check(family: Family, who: Reader, q: string, expected: Match[], options: {
      status?: string; facet?: string[]; surface?: 'chat' | 'mcp';
    } = {}) {
      await setTenant(runner, who.tenantId);
      const accessScope = await resolveBusinessContributorScopeForUser({ ...who, manager: runner.manager }, `portfolio_${family}`);
      const opts = { manager: runner.manager, accessScope };
      const surface = options.surface ?? 'mcp';
      const ctx: AiExecutionContextWithManager = {
        ...who, manager: runner.manager, isPlatformHost: false, surface, authMethod: surface === 'mcp' ? 'api_key' : 'jwt',
      };
      const filters = options.status
        ? { status: { filterType: 'set', values: [options.status] } }
        : undefined;
      const query = { q, filters, status: 'all', sort: 'name:ASC' };
      const toolInput = { entity_type: family, q, ...(options.status ? { filters: { status: options.status } } : {}) };
      const service = services[family];
      const prefix = family === 'projects' ? 'PRJ' : 'REQ';
      const limit = 2;
      const pageCount = Math.max(1, Math.ceil(expected.length / limit));
      for (let page = 1; page <= pageCount; page += 1) {
        const matches = expected.slice((page - 1) * limit, page * limit);
        const list = await service.list({ ...query, page, limit }, opts);
        assert.equal(list.total, expected.length, 'portfolio list total');
        assert.deepEqual(list.items.map((item) => ({
          ref: `${prefix}-${item.item_number}`, label: item.name, status: item.status,
        })), matches, 'portfolio list rows');
        const { output } = await dispatcher.execute<{ total: number; items: AiEntitySummaryDto[] }>(ctx, {
          capabilityName: 'query_entities', input: { ...toolInput, sort: { field: 'label', direction: 'asc' }, page, limit },
        });
        assert.equal(output.total, expected.length, 'query_entities total');
        assert.deepEqual(output.items.map(({ ref, label, status }) => ({ ref, label, status })), matches, 'query_entities rows');
      }

      const ids = await service.listIds(query, opts);
      const facet = await service.listFilterValues({ ...query, fields: 'status' }, opts);
      const { output: aggregate } = await dispatcher.execute<{ total: number; groups: { key: string; count: number }[] }>(ctx, {
        capabilityName: 'aggregate_entities', input: { ...toolInput, function: 'count', group_by: 'status' },
      });
      const groups: Record<string, number> = {};
      for (const { status } of expected) groups[status] = (groups[status] ?? 0) + 1;
      assert.deepEqual({
        idsTotal: ids.total,
        idsRefs: ids.refs,
        statusValues: facet.status,
        aggregateTotal: aggregate.total,
        counts: Object.fromEntries(aggregate.groups.map(({ key, count }) => [key, count])),
      }, {
        idsTotal: expected.length,
        idsRefs: expected.map(({ ref }) => ref),
        statusValues: options.facet ?? Object.keys(groups).sort(),
        aggregateTotal: expected.length,
        counts: groups,
      });
    }

    for (const [family, rows, other] of [
      ['projects', projects, otherProject], ['requests', requests, otherRequest],
    ] as const) {
      const [record, witness] = rows;
      await t.test(`${family}: visible reference, including closed records`, () => check(family, reader, record.ref, [record]));
      await t.test(`${family}: bare number in Kad`, () => check(family, reader, '21', [record], { surface: 'chat' }));
      await t.test(`${family}: status facet ignores its own filter`, () =>
        check(family, reader, record.ref, [], { status: other.status, facet: [record.status] }));
      await t.test(`${family}: participation hides one reference and shows another`, async () => {
        await check(family, contributor, record.ref, []);
        await check(family, contributor, witness.ref, [witness]);
      });
      await t.test(`${family}: same reference in another tenant`, () => check(family, otherReader, other.ref, [other]));
    }

    await t.test('default status rules for done projects and converted requests', async () => {
      await setTenant(runner, reader.tenantId);
      const opts = { manager: runner.manager };
      for (const [family, record] of [
        ['projects', projects[0]], ['requests', requests[1]],
      ] as const) {
        const service = services[family];
        const query = { q: record.ref };
        assert.equal((await service.list(query, opts)).total, 0);
        assert.equal((await service.listIds(query, opts)).total, 0);
        assert.deepEqual(await service.listFilterValues({ ...query, fields: 'status,company_name' }, opts), {
          status: [record.status], company_name: [],
        });
        const filters = { status: { filterType: 'set', values: [record.status] } };
        assert.equal((await service.list({ ...query, filters }, opts)).total, 1);
        assert.deepEqual((await service.listIds({ ...query, filters }, opts)).refs, [record.ref]);
      }
    });
    await t.test('projects: company spans two pages and two status groups', () =>
      check('projects', reader, company, projects));
    await t.test('requests: company is searchable', () => check('requests', reader, company, requests));
    await t.test('requests: name found only in requestor', () => check('requests', reader, 'Delphine Martin', [requests[1]]));
    await t.test('project search combines exact references with literal text', async () => {
      await setTenant(runner, reader.tenantId);
      const textMatch = { ref: 'PRJ-24', label: 'Validation PRJ-23 PRJ-2147483648', status: 'planned' };
      await runner.query(
        `INSERT INTO portfolio_projects (tenant_id, item_number, name, status) VALUES ($1, 24, $2, $3)`,
        [reader.tenantId, textMatch.label, textMatch.status],
      );
      await check('projects', reader, 'prj-23', [projects[2], textMatch]);
      await check('projects', reader, 'PRJ-2147483648', [textMatch]);
      await check('projects', reader, '%_', projects);
    });
  } finally {
    await runner.rollbackTransaction();
    await runner.release();
    await app.close();
  }
});
