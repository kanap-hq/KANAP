import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory, Reflector } from '@nestjs/core';
import { ForbiddenException } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import { weekIndex, weekMonday } from '../services/portfolio-planning-calculation';

// The roadmap on opening (`GET /portfolio/planning/roadmap`), read through the real permission
// guard and the controller, in a rolled-back transaction:
// - the route needs the planning and the projects in read; the refusal names the right missing;
// - a project outside a Business Contributor's participation stays in the roadmap without its
//   name, reference, id or score, unless she reads the portfolio reports, which name every
//   project; without the portfolio reports no person is named, only teams;
// - another workspace sees nothing of this one;
// - a reference case of the calculation (C10, a dependency on an independent project) put in the
//   database gives its starts and ends back.

process.env.STRIPE_SECRET_KEY = '';
process.env.AI_CHAT_ENABLED = 'true';
process.env.AI_MCP_ENABLED = 'true';
process.env.AI_SETTINGS_ENABLED = 'true';
process.env.SETTINGS_ENCRYPTION_SECRET ||= 'test-ai-secret';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'planning-roadmap-reading-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Perms = Record<string, string>;
type Harness = { app: any; dataSource: DataSource; controller: any; Controller: any; guard: any };

// The portfolio part of the shipped roles (`tenants.service.ts`).
const PORTFOLIO_ADMINISTRATOR: Perms = {
  portfolio_requests: 'admin', portfolio_projects: 'admin', portfolio_planning: 'admin', portfolio_reports: 'admin', portfolio_settings: 'admin', tasks: 'member', users: 'reader',
};
const PORTFOLIO_MEMBER: Perms = {
  portfolio_requests: 'member', portfolio_projects: 'member', portfolio_planning: 'member', portfolio_reports: 'reader', portfolio_settings: 'reader', tasks: 'member',
};
const IT_LANDSCAPE_MEMBER: Perms = {
  applications: 'member', infrastructure: 'member', tasks: 'member', users: 'reader', budget: 'reader',
  portfolio_requests: 'reader', portfolio_projects: 'reader', portfolio_planning: 'reader',
};
const BUSINESS_CONTRIBUTOR: Perms = { portfolio_requests: 'member', portfolio_projects: 'contributor', tasks: 'member', applications: 'reader', users: 'reader' };

type Account = 'planningAdmin' | 'portfolioMember' | 'itMember' | 'planningOnly' | 'bcPlanning' | 'noPortfolio' | 'bcReports';

type Seed = {
  tenantId: string;
  users: Record<Account, string>;
  people: { x: string; y: string; z: string; w: string };
  team: string;
  projects: { p1: string; p2: string; p3: string; p4: string; p5: string; p6: string; p7: string };
  /** Ids, names and references of every project but P3 (the Business Contributors' own one). */
  foreignSecrets: string[];
  /** Ids, names and `MEM-` references of every person of the workspace. */
  personSecrets: string[];
};

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for planning-roadmap-reading.integration.spec.ts.');
  const { AppModule } = require('../../app.module');
  const { PortfolioRoadmapController } = require('../portfolio-roadmap.controller');
  const { PermissionGuard } = require('../../auth/permission.guard');
  const { UsersService } = require('../../users/users.service');
  const { PermissionsService } = require('../../permissions/permissions.service');
  const { StripeConfigService } = require('../../billing/stripe/stripe.config');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const dataSource = app.get(DataSource);
  const guard = new PermissionGuard(
    new Reflector(),
    app.get(UsersService, { strict: false }),
    app.get(PermissionsService, { strict: false }),
    dataSource,
    app.get(StripeConfigService, { strict: false }),
  );
  return { app, dataSource, controller: app.get(PortfolioRoadmapController), Controller: PortfolioRoadmapController, guard };
}

async function insertId(runner: QueryRunner, sql: string, params: unknown[]): Promise<string> {
  const rows = await runner.query(`${sql} RETURNING id`, params);
  return rows[0].id;
}

async function newTenant(runner: QueryRunner, prefix: string): Promise<string> {
  const tenantId = randomUUID();
  const slug = `${prefix}-${tenantId.slice(0, 8)}`;
  await runner.query(
    `INSERT INTO tenants (id, slug, name, status, metadata, branding, created_at, updated_at)
     VALUES ($1, $2, $3, 'active', '{}'::jsonb, '{"logo_version":0,"use_logo_in_dark":true}'::jsonb, now(), now())`,
    [tenantId, slug, slug],
  );
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenantId]);
  return tenantId;
}

async function role(runner: QueryRunner, tenantId: string, name: string, perms: Perms): Promise<string> {
  const roleId = await insertId(runner, `INSERT INTO roles (tenant_id, role_name, role_description) VALUES ($1, $2, $2)`, [tenantId, name]);
  for (const [resource, level] of Object.entries(perms)) {
    await runner.query(`INSERT INTO role_permissions (tenant_id, role_id, resource, level) VALUES ($1, $2, $3, $4)`, [tenantId, roleId, resource, level]);
  }
  return roleId;
}

async function user(runner: QueryRunner, tenantId: string, first: string, last: string, roleIds: string[]): Promise<string> {
  const id = await insertId(runner,
    `INSERT INTO users (tenant_id, email, first_name, last_name, role_id, status) VALUES ($1, $2, $3, $4, $5, 'enabled')`,
    [tenantId, `${first}.${last}-${tenantId.slice(0, 8)}@example.test`.toLowerCase(), first, last, roleIds[0]]);
  for (const extra of roleIds.slice(1)) {
    await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) VALUES ($1, $2, $3)`, [tenantId, id, extra]);
  }
  return id;
}

type ProjectSpec = { item: number; name: string; status: string; mode: 'independent' | 'collaborative'; effort: number | null; lead?: string; manual?: boolean; plannedEnd?: string; score?: number };
const project = (runner: QueryRunner, tenantId: string, p: ProjectSpec) => insertId(runner,
  `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, scheduling_mode, estimated_effort_it, it_lead_id, it_effort_allocation_mode, planned_end, priority_score)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
  [tenantId, p.item, p.name, p.status, p.mode, p.effort, p.lead ?? null, p.manual ? 'manual' : 'auto', p.plannedEnd ?? null, p.score ?? null]);

/** A second workspace, seeded first: its project and its person must never reach the first one. */
async function seedOtherTenant(runner: QueryRunner) {
  const tenantId = await newTenant(runner, 'roadmap-other');
  const admin = await user(runner, tenantId, 'Gwenaelle', 'Autreespace', [await role(runner, tenantId, 'Portfolio Administrator', PORTFOLIO_ADMINISTRATOR)]);
  const person = await user(runner, tenantId, 'Corentin', 'Ailleurs', [await role(runner, tenantId, 'Task reader', { tasks: 'reader' })]);
  const projectId = await project(runner, tenantId, { item: 41, name: 'Projet de l autre espace', status: 'planned', mode: 'collaborative', effort: 5, lead: person });
  await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 10, 1)`, [tenantId, person]);
  return { tenantId, admin, person, projectId };
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = await newTenant(runner, 'roadmap-reading');
  const r = {
    portfolioAdmin: await role(runner, tenantId, 'Portfolio Administrator', PORTFOLIO_ADMINISTRATOR),
    portfolioMember: await role(runner, tenantId, 'Portfolio Member', PORTFOLIO_MEMBER),
    itMember: await role(runner, tenantId, 'IT Landscape Member', IT_LANDSCAPE_MEMBER),
    // The built-in role's name sets the participation scope (`resolveBusinessContributorScopeForUser`).
    bc: await role(runner, tenantId, 'Business Contributor', BUSINESS_CONTRIBUTOR),
    planningOnly: await role(runner, tenantId, 'Planning reader', { portfolio_planning: 'reader' }),
    planningReports: await role(runner, tenantId, 'Planning and reports reader', { portfolio_planning: 'reader', portfolio_reports: 'reader' }),
    budget: await role(runner, tenantId, 'Budget reader', { budget: 'reader' }),
    tasks: await role(runner, tenantId, 'Task reader', { tasks: 'reader' }),
  };
  const users: Record<Account, string> = {
    planningAdmin: await user(runner, tenantId, 'Admin', 'Planif', [r.portfolioAdmin]),
    portfolioMember: await user(runner, tenantId, 'Membre', 'Portefeuille', [r.portfolioMember]),
    itMember: await user(runner, tenantId, 'Membre', 'Cartographie', [r.itMember]),
    planningOnly: await user(runner, tenantId, 'Lecteur', 'Planif', [r.planningOnly]),
    bcPlanning: await user(runner, tenantId, 'Contributeur', 'Planif', [r.bc, r.planningOnly]),
    noPortfolio: await user(runner, tenantId, 'Lecteur', 'Budget', [r.budget]),
    bcReports: await user(runner, tenantId, 'Contributeur', 'Rapports', [r.bc, r.planningReports]),
  };
  const people = {
    x: await user(runner, tenantId, 'Maelys', 'Quemener', [r.tasks]),
    y: await user(runner, tenantId, 'Tanguy', 'Riouallon', [r.tasks]),
    z: await user(runner, tenantId, 'Yuna', 'Sanscarte', [r.tasks]), // named, no contributor card
    w: await user(runner, tenantId, 'Erwan', 'Kerdoncuff', [r.tasks]),
  };
  const team = await insertId(runner, `INSERT INTO portfolio_teams (tenant_id, name) VALUES ($1, 'Equipe Odet')`, [tenantId]);
  // 2 days a week each, in days a month (8.7 a month gives 2.008 a week: the same weeks as 2).
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, team_id, project_availability, item_number)
     VALUES ($1, $2, $4, 8.7, 71), ($1, $3, NULL, 8.7, 72), ($1, $5, $4, 8.7, 73)`,
    [tenantId, people.x, people.y, team, people.w],
  );
  // C10: P1 independent X 2 + Y 6 (shares entered), P2 X 2 after P1 (its lead alone), P3 X 2 (named).
  const p1 = await project(runner, tenantId, { item: 51, name: 'Refonte confidentielle', status: 'waiting_list', mode: 'independent', effort: 8, manual: true, score: 47.25 });
  const p2 = await project(runner, tenantId, { item: 52, name: 'Migration secrete', status: 'planned', mode: 'collaborative', effort: 2, lead: people.x });
  const p3 = await project(runner, tenantId, { item: 53, name: 'Portail des cidres', status: 'planned', mode: 'collaborative', effort: 2 });
  const p4 = await project(runner, tenantId, { item: 54, name: 'Chantier en pause', status: 'on_hold', mode: 'collaborative', effort: 3, lead: people.y });
  const p5 = await project(runner, tenantId, { item: 55, name: 'Projet sans fiche', status: 'waiting_list', mode: 'collaborative', effort: 3 });
  const p6 = await project(runner, tenantId, { item: 56, name: 'Projet termine', status: 'done', mode: 'collaborative', effort: 3, lead: people.x });
  // Late on its end in force, on W alone (C10 untouched).
  const p7 = await project(runner, tenantId, { item: 57, name: 'Inventaire en retard', status: 'waiting_list', mode: 'collaborative', effort: 4, lead: people.w, plannedEnd: '2026-01-30' });
  await runner.query(
    `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct)
     VALUES ($1, $2, $3, 'it', 25), ($1, $2, $4, 'it', 75)`,
    [tenantId, p1, people.x, people.y],
  );
  const named = async (projectId: string, userId: string, teamRole: string) => runner.query(
    `INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, $4)`, [tenantId, projectId, userId, teamRole]);
  await named(p1, people.x, 'it_team');
  await named(p1, people.y, 'it_team');
  await named(p3, people.x, 'it_team');
  await named(p5, people.z, 'it_team');
  // The two Business Contributors take part in P3 only.
  await named(p3, users.bcPlanning, 'business_team');
  await named(p3, users.bcReports, 'business_team');
  const blocks = (projectId: string, blocker: string) => runner.query(
    `INSERT INTO portfolio_project_dependencies (tenant_id, project_id, depends_on_project_id, dependency_type) VALUES ($1, $2, $3, 'blocks')`,
    [tenantId, projectId, blocker]);
  await blocks(p2, p1);
  await blocks(p3, p6); // done: holds nothing back
  await blocks(p5, p4); // on hold: transmitted
  const projects = { p1, p2, p3, p4, p5, p6, p7 };
  const foreignSecrets = [
    p1, 'Refonte confidentielle', 'PRJ-51', p2, 'Migration secrete', 'PRJ-52', p4, 'Chantier en pause', 'PRJ-54',
    p5, 'Projet sans fiche', 'PRJ-55', p6, 'Projet termine', 'PRJ-56', p7, 'Inventaire en retard', 'PRJ-57',
  ];
  const userRows: Array<{ id: string; first_name: string; last_name: string }> = await runner.query(
    `SELECT id, first_name, last_name FROM users WHERE tenant_id = $1`, [tenantId]);
  const personSecrets = [...userRows.flatMap((u) => [u.id, u.first_name, u.last_name]), 'MEM-71', 'MEM-72', 'MEM-73'];
  return { tenantId, users, people, team, projects, foreignSecrets, personSecrets };
}

/** The route as a request reaches it: the real permission guard, then the controller. */
async function getRoadmap(h: Harness, runner: QueryRunner, tenantId: string, userId: string): Promise<PlanningRoadmapResponse> {
  const req: any = { user: { sub: userId }, queryRunner: runner, method: 'GET' };
  const context = {
    getHandler: () => h.Controller.prototype.getPlanningRoadmap,
    getClass: () => h.Controller,
    switchToHttp: () => ({ getRequest: () => req }),
  };
  assert.equal(await h.guard.canActivate(context), true);
  const ctx = { tenantId, userId, isAdmin: req.isAdmin, permissions: req.permissions, manager: runner.manager, queryRunner: runner };
  return h.controller.getPlanningRoadmap(ctx, 'Europe/Paris');
}

async function refusedNaming(promise: Promise<unknown>, resource: string, label: string) {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  assert.ok(error instanceof ForbiddenException, `${label}: 403`);
  const body = error.getResponse() as { code?: string; params?: { resource?: string } };
  assert.equal(body.code, 'MODULE_RIGHT_REQUIRED', `${label}: code`);
  assert.equal(body.params?.resource, resource, `${label}: names ${resource}`);
}

const byRef = (r: PlanningRoadmapResponse, ref: string) => r.projects.find((p) => p.ref === ref);

function assertNamed(r: PlanningRoadmapResponse, s: Seed, label: string) {
  const text = JSON.stringify(r);
  for (const shown of [s.projects.p1, 'Refonte confidentielle', 'PRJ-51']) assert.ok(text.includes(shown), `${label}: shows the project ${shown}`);
  for (const shown of [s.people.x, 'Quemener', 'MEM-71']) assert.ok(text.includes(shown), `${label}: shows the person ${shown}`);
}

function assertNoPersonNamed(r: PlanningRoadmapResponse, s: Seed, label: string) {
  const text = JSON.stringify(r);
  for (const hidden of s.personSecrets) {
    assert.ok(!text.includes(hidden), `${label}: no person (${hidden})`);
  }
  assert.equal(r.readsPersons, false, `${label}: by team`);
  assert.deepEqual(r.teams, [{ id: s.team, name: 'Equipe Odet' }], `${label}: the teams`);
  assert.ok(r.capacity.some((c) => c.who.teamId === s.team && c.who.persons === 2), `${label}: capacity by team (X and W)`);
}

function assertForeignHidden(r: PlanningRoadmapResponse, s: Seed, label: string) {
  const text = JSON.stringify(r);
  for (const hidden of s.foreignSecrets) {
    assert.ok(!text.includes(hidden), `${label}: no foreign project (${hidden})`);
  }
  const own = byRef(r, 'PRJ-53');
  assert.equal(own?.name, 'Portail des cidres', `${label}: own project named`);
  // The foreign projects keep their bars under an opaque key, the same in the load.
  const foreign = r.projects.filter((p) => p.id == null);
  assert.equal(foreign.length, 4, `${label}: P1, P2, P5, P7 hidden`);
  const loadKeys = new Set(r.weeks.flatMap((w) => w.load.map((l) => l.projectKey)));
  for (const p of foreign) assert.match(p.key, /^hidden-\d+$/);
  assert.ok(foreign.every((p) => p.score === null), `${label}: no score for a hidden project`);
  assert.ok(!text.includes('47.25'), `${label}: P1's score not sent`);
  assert.ok(foreign.filter((p) => p.end).every((p) => loadKeys.has(p.key)), `${label}: hidden projects carry their load`);
  const p2 = foreign.find((p) => p.rank === 2);
  assert.deepEqual(p2?.blockers, [foreign.find((p) => p.rank === 1)?.key], `${label}: P2 waits for P1, by key`);
  // P7 is late on its end in force: the late code and its weeks stay, who holds it as the view allows.
  const late = foreign.find((p) => p.againstCurrent.code === 'late');
  assert.ok(late && (late.againstCurrent.weeks ?? 0) > 0, `${label}: the late foreign project`);
  const holder = late.againstCurrent.who;
  if (r.readsPersons) assert.equal(holder?.personId, s.people.w, `${label}: late because of W`);
  else assert.deepEqual(holder, { personId: null, teamId: s.team, persons: 1 }, `${label}: late because of a person of the team`);
}

async function testRefusals(h: Harness, runner: QueryRunner, s: Seed) {
  await refusedNaming(getRoadmap(h, runner, s.tenantId, s.users.planningOnly), 'portfolio_projects', 'planning only');
  await refusedNaming(getRoadmap(h, runner, s.tenantId, s.users.noPortfolio), 'portfolio_planning', 'no portfolio');
}

async function testNumbers(h: Harness, runner: QueryRunner, s: Seed) {
  const r = await getRoadmap(h, runner, s.tenantId, s.users.planningAdmin);
  assertNamed(r, s, 'planning administrator');
  const weeks = (ref: string) => {
    const p = byRef(r, ref);
    return [p?.start && weekIndex(p.start, r.today), p?.end && weekIndex(p.end, r.today)];
  };
  // C10: P1 weeks 0 to 2 (X 0-1, Y 0-2, held by Y), P2 week 3 after P1, P3 weeks 0 to 1.
  assert.deepEqual(weeks('PRJ-51'), [0, 2], 'P1');
  assert.deepEqual(weeks('PRJ-52'), [3, 3], 'P2');
  assert.deepEqual(weeks('PRJ-53'), [0, 1], 'P3');
  const p1 = byRef(r, 'PRJ-51');
  assert.deepEqual(p1?.heldBy.map((w) => w.personId), [s.people.y], 'P1 held by Y');
  assert.deepEqual(p1?.parts.map((part) => [part.who[0].personId, weekIndex(part.end as string, r.today)]).sort(), [[s.people.x, 1], [s.people.y, 2]].sort());
  assert.equal(r.weekZero, r.weeks[0].monday);
  assert.deepEqual(r.settings, { maxParallel: 2, allowPause: true, countBusinessEffort: false });
  // A done blocker is not transmitted; one on hold is, and P5 (its only person without a card) is not scheduled.
  assert.deepEqual(byRef(r, 'PRJ-53')?.blockers, []);
  const p5 = byRef(r, 'PRJ-55');
  assert.deepEqual(p5?.blockers, [s.projects.p4]);
  assert.equal(p5?.end, null);
  assert.deepEqual(r.onHold.map((p) => p.ref), ['PRJ-54']);
  assert.deepEqual(r.missing.withoutCard, [{ personId: s.people.z, teamId: null, persons: 1 }]);
  assert.deepEqual(r.missing.signals, [
    { code: 'lead_only', projectKey: s.projects.p2, side: 'it' },
    { code: 'lead_only', projectKey: s.projects.p7, side: 'it' },
  ]);
  assert.equal(byRef(r, 'PRJ-57')?.againstCurrent.code, 'late');
  assert.equal(byRef(r, 'PRJ-51')?.score, 47.25, 'the score beside the rank');
  assert.deepEqual(r.projects.map((p) => p.started), r.projects.map(() => false), 'nothing started');
  assert.deepEqual(r.notCounted, { businessDays: 0 }, 'no business effort entered');
  assert.ok(!r.projects.some((p) => p.ref === 'PRJ-56'), 'a done project is not read');
}

async function testRights(h: Harness, runner: QueryRunner, s: Seed) {
  assertNamed(await getRoadmap(h, runner, s.tenantId, s.users.portfolioMember), s, 'Portfolio Member');

  const it = await getRoadmap(h, runner, s.tenantId, s.users.itMember);
  assertNoPersonNamed(it, s, 'IT Landscape Member');
  assert.equal(byRef(it, 'PRJ-51')?.name, 'Refonte confidentielle', 'IT Landscape Member: projects named');

  const bc = await getRoadmap(h, runner, s.tenantId, s.users.bcPlanning);
  assertNoPersonNamed(bc, s, 'Business Contributor + planning');
  assertForeignHidden(bc, s, 'Business Contributor + planning');

  // The portfolio reports name every project: a Business Contributor who reads them reads the
  // whole roadmap by name, persons included.
  const bcReports = await getRoadmap(h, runner, s.tenantId, s.users.bcReports);
  assertNamed(bcReports, s, 'Business Contributor + reports');
  const text = JSON.stringify(bcReports);
  for (const shown of s.foreignSecrets.filter((x) => !['Projet termine', 'PRJ-56', s.projects.p6].includes(x))) {
    assert.ok(text.includes(shown), `Business Contributor + reports: shows ${shown}`);
  }
  assert.ok(bcReports.projects.every((p) => p.id && p.key === p.id), 'Business Contributor + reports: no hidden key');
  assert.equal(byRef(bcReports, 'PRJ-51')?.score, 47.25, 'Business Contributor + reports: the score');
}

/** The service holds its own rights: Kad and the MCP server call it without the route. */
async function testServiceHoldsItsRights(runner: QueryRunner, s: Seed) {
  const { openRoadmap } = require('../services/portfolio-planning-reading');
  const call = (userId: string, permissions: Perms) =>
    openRoadmap({ tenantId: s.tenantId, manager: runner.manager, userId, access: { isAdmin: false, permissions }, tz: 'Europe/Paris' });
  await refusedNaming(call(s.users.noPortfolio, {}), 'portfolio_planning', 'service without rights');
  await refusedNaming(call(s.users.planningOnly, { portfolio_planning: 'reader' }), 'portfolio_projects', 'service without projects');
  // A Business Contributor, nothing else said: the service resolves her participation itself.
  const bc = await call(s.users.bcPlanning, { portfolio_planning: 'reader', portfolio_projects: 'contributor' });
  assertForeignHidden(bc, s, 'service, Business Contributor');
  assertNoPersonNamed(bc, s, 'service, Business Contributor');
}

async function testOtherTenantSeesNothing(h: Harness, runner: QueryRunner, s: Seed, other: Awaited<ReturnType<typeof seedOtherTenant>>) {
  const mine = JSON.stringify(await getRoadmap(h, runner, s.tenantId, s.users.planningAdmin));
  for (const hidden of [other.projectId, 'Projet de l autre espace', other.person, 'Ailleurs']) assert.ok(!mine.includes(hidden), `no row of the other workspace (${hidden})`);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.tenantId]);
  try {
    const theirs = await getRoadmap(h, runner, other.tenantId, other.admin);
    assert.deepEqual(theirs.projects.map((p) => p.name), ['Projet de l autre espace']);
    const text = JSON.stringify(theirs);
    for (const hidden of [s.projects.p1, 'Refonte confidentielle', s.people.x, 'Quemener', 'Equipe Odet']) assert.ok(!text.includes(hidden), `the other workspace sees nothing of this one (${hidden})`);
  } finally {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [s.tenantId]);
  }
}

// The same accounts and projects through Kad and the MCP read group, with the surface checks on.
async function testRoadmapTool(h: Harness, runner: QueryRunner, s: Seed) {
  const { AiToolRegistry } = require('../../ai/ai-tool.registry');
  const { AiMcpExposureService } = require('../../ai/control-plane/mcp/ai-mcp-exposure.service');
  const tools = h.app.get(AiToolRegistry);
  const { tenantId } = s;
  const model = await insertId(runner,
    `INSERT INTO ai_model_configs (tenant_id, name, provider, model, endpoint_url, api_key_encrypted, supports_vision, is_default)
     VALUES ($1, 'roadmap', 'custom', 'test-model', 'https://llm.example.test/v1', 'test-secret', true, true)`, [tenantId]);
  await runner.query(
    `INSERT INTO ai_settings (tenant_id, chat_enabled, mcp_enabled, chat_model_config_id) VALUES ($1, true, true, $2)`,
    [tenantId, model]);
  const ai = await role(runner, tenantId, 'AI reader', { ai_chat: 'reader', ai_mcp: 'reader' });
  await runner.query(`INSERT INTO user_roles (tenant_id, user_id, role_id) SELECT tenant_id, id, $2 FROM users
    WHERE tenant_id = $1 AND id = ANY($3::uuid[])`, [tenantId, ai, Object.values(s.users)]);
  const page = await getRoadmap(h, runner, tenantId, s.users.portfolioMember);

  // Two distinct team names may coincide when accents are ignored. An exact match wins.
  const { roadmapAnswer } = require('../../ai/ai-roadmap');
  const teams = [{ id: 'other', name: 'Etudes' }, { id: s.team, name: 'Études' }];
  const teamLoad = (team: string) => roadmapAnswer({ ...page, teams }, { team }, null);
  assert.match(teamLoad('Études').summary, /10 days of planned work/);
  assert.match(teamLoad('Etudes').summary, /No project capacity/);
  assert.match(teamLoad('Ètudes').summary, /Several teams match/);

  const validatedVersion = { number: 2, validatedAt: '2026-12-10T23:10:00.000Z',
    validatedBy: { id: 'private-id', firstName: 'Tanguy', lastName: 'Riouallon' } };
  const current = roadmapAnswer({ ...page, version: validatedVersion }, { topic: 'version' }, null, 'Europe/Paris');
  assert.match(current.summary, /Version 2.*2026-12-11.*Tanguy Riouallon/);
  assert.match(current.summary, /2 simultaneous projects.*pauses allowed.*business effort excluded/);
  assert.ok(!JSON.stringify(current).includes('private-id'));
  const limitedVersion = roadmapAnswer({ ...page, version: validatedVersion, readsPersons: false }, { topic: 'version' }, null);
  assert.doesNotMatch(limitedVersion.summary, /Tanguy|Riouallon/);
  const none = { ...page, projects: [], missing: { excluded: [], signals: [], withoutCard: [], defaultAvailability: [], shareGaps: [] } };
  assert.equal(roadmapAnswer(none, { topic: 'missing' }, null).total, 0);

  const card = page.persons.find(p => p.ref === 'MEM-71')!;
  const sameName = { ...card, id: 'duplicate', ref: 'MEM-81' };
  const twoPeople = { ...page, persons: [...page.persons, sameName] };
  assert.match(roadmapAnswer(twoPeople, { person: 'Maelys Quemener' }, null).summary, /Several people/);
  assert.match(roadmapAnswer(twoPeople, { person: 'MEM-71' }, null).summary, /2 days per week/);

  // A missed mandatory deadline counts separately, even if the planned finish holds.
  const first = byRef(page, 'PRJ-51')!;
  const limited = roadmapAnswer({ ...page, teams, readsPersons: false, projects: [{ ...first,
    start: null, reason: { code: 'no_availability', who: [{ teamId: s.team }] } }] }, { project: first.ref }, null);
  assert.ok(limited.items.some((l: string) => /assigned people.*Études/.test(l)));
  const midweek = roadmapAnswer({ ...page, projects: [{ ...first, started: false, start: '2026-12-14',
    plannedStart: '2026-12-16', notBefore: '2026-12-16' }] }, { project: first.ref }, null);
  assert.ok(midweek.items.some((l: string) => /Earliest.*week of 2026-12-14/.test(l)));
  assert.ok(midweek.items.some((l: string) => /planned start.*week of 2026-12-14/.test(l)));
  assert.ok(midweek.items.some((l: string) => /Starts the week of 2026-12-14/.test(l)));
  const who = { personId: card.id, teamId: s.team };
  const fullWeek = roadmapAnswer({ ...page, capacity: [{ who, daysPerWeek: 30 / 13 }],
    weeks: [{ monday: page.weekZero, load: [{ projectKey: first.key, who, days: 30 / 13 }] }] }, { person: card.ref }, null);
  assert.match(fullWeek.summary, /2\.3 days planned out of 2\.3 days/);

  const deadline = { ...first, plannedEnd: weekMonday(4, page.today), againstCurrent: { code: 'holds', weeks: -1, who: null },
    deadline: page.weekZero, deadlineGapWeeks: 3 };
  const both = { ...byRef(page, 'PRJ-57')!, deadline: page.weekZero, deadlineGapWeeks: 2 };
  const place = { projectKey: both.key, who: both.heldBy[0], weeks: 2 };
  const part = { ...first.parts[0], waitWeeks: 2, pausedWeeks: 1, waitHolders: [place], pauseHolders: [place] };
  const why = roadmapAnswer({ ...page, projects: [{ ...deadline, parts: [part, part],
    deadlineMissing: [{ who: both.heldBy[0], days: 1.5 }], deadlineLateBecause: [both.key] }, both] }, { project: first.ref }, null);
  assert.ok(why.items.some((l: string) => /Waited for a place for 2 weeks.*PRJ-57/.test(l)), 'longest wait across concurrent parts');
  assert.ok(why.items.some((l: string) => /Paused for 1 week.*PRJ-57/.test(l)));
  assert.ok(why.items.some((l: string) => /1.5 days more by the deadline/.test(l)));
  const excluded = { ...none, missing: { ...none.missing, excluded: [
    { project: first, code: 'effort_missing' }, { project: both, code: 'nobody_named' },
    { project: { ...both, ref: null, name: null }, code: 'nobody_named' },
  ], defaultAvailability: [both.heldBy[0]] } };
  const gaps = roadmapAnswer(excluded, { topic: 'missing' }, null);
  assert.equal(gaps.total, 3);
  assert.match(gaps.summary, /without an effort estimate: 1\./);
  assert.match(roadmapAnswer(page, { topic: 'missing' }, null).summary, /without a contributor profile: 1\./);
  assert.match(roadmapAnswer(excluded, { project: first.ref }, null).summary, /no effort estimate/);
  const deadlines = roadmapAnswer({ ...page, projects: [deadline, both] }, {}, null);
  assert.match(deadlines.week_basis!, /last Friday on or before/);
  // Business effort left out by the settings: said with the dates of a project and of the list, and nowhere else.
  const leftOut = { ...page, notCounted: { businessDays: 15 } };
  for (const question of [{ project: first.ref }, {}]) {
    assert.match(roadmapAnswer(leftOut, question, null).business_effort, /do not count business effort: it moves no date/);
    assert.equal('business_effort' in roadmapAnswer(page, question, null), false, 'no business effort is left out');
  }
  assert.equal('business_effort' in roadmapAnswer(leftOut, { person: card.ref }, null), false);
  assert.equal(deadlines.late_projects.total, 1);
  assert.match(deadlines.late_projects.items[0], /PRJ-57.*weeks? late/);
  assert.equal(deadlines.mandatory_deadlines_at_risk.total, 2);
  assert.match(deadlines.mandatory_deadlines_at_risk.items[0], /PRJ-51.*mandatory deadline .*3 weeks.*planned finish .*still holds/);
  assert.match(deadlines.mandatory_deadlines_at_risk.items[1], /PRJ-57.*mandatory deadline .*2 weeks/);
  // The end falls on a Friday: a deadline of the Thursday before is one day late, never "1 week".
  const oneDay = roadmapAnswer({ ...page, projects: [{ ...deadline, end: '2027-01-15', deadline: '2027-01-14', deadlineGapWeeks: 1 }] }, {}, null);
  assert.match(oneDay.mandatory_deadlines_at_risk.items[0], /mandatory deadline of 2027-01-14 by 1 day\./);
  assert.ok(!('total' in deadlines));
  const large = { ...page, projects: [both, ...Array.from({ length: 25 }, (_, i) => ({ ...deadline, ref: 'PRJ-' + (100 + i) }))] };
  const start = roadmapAnswer(large, {}, null);
  assert.equal(start.next_offset, 25);
  const end = roadmapAnswer(large, { offset: start.next_offset }, null);
  assert.deepEqual(end.late_projects, { total: 1, items: [] });
  assert.match(end.mandatory_deadlines_at_risk.items[0], /PRJ-124/);
  assert.ok(end.complete);
  const unfinished = { ...deadline, end: null, deadlineGapWeeks: null };
  const load = roadmapAnswer({ ...page, projects: [unfinished], weeks: page.weeks.slice(0, 3) }, { person: 'MEM-72' }, null);
  assert.match(load.summary, /release date is unknown/);

  for (const surface of ['chat', 'mcp']) {
    const context = (account: Account) => ({
      tenantId, userId: s.users[account], manager: runner.manager, timeZone: 'Europe/Paris',
      surface, authMethod: surface === 'chat' ? 'jwt' : 'api_key', isPlatformHost: false,
    });
    const read = (account: Account, input = {}) => tools.execute(context(account), 'get_roadmap', input);
    if (surface === 'mcp') {
      const { buildMcpApiKeyPolicyRecord } = require('../../ai/control-plane/mcp/ai-mcp-access-policy');
      const list = (account: Account) => h.app.get(AiMcpExposureService)
        .listToolJsonSchemas(context(account), buildMcpApiKeyPolicyRecord(), 'mcp:tools:list');
      assert.ok((await list('bcPlanning')).some((t: any) => t.name === 'get_roadmap'));
      assert.ok(!(await list('planningOnly')).some((t: any) => t.name === 'get_roadmap'));
      const { AiCapabilityDispatcherService } = require('../../ai/control-plane/dispatcher/ai-capability-dispatcher.service');
      const dispatched = await h.app.get(AiCapabilityDispatcherService).execute(context('bcPlanning'), {
        capabilityName: 'get_roadmap', input: {}, execution: { surface, trigger_kind: 'mcp_client' },
      });
      assert.deepEqual(dispatched.output, await read('bcPlanning'));
    }
    for (const account of ['noPortfolio', 'planningOnly'] as const) {
      await assert.rejects(read(account), /Portfolio planning and Projects/);
    }
    const masked = await read('bcPlanning');
    const team = await read('bcPlanning', { team: 'Équipe Odet' });
    for (const person of ['MEM-73', 'Unknown']) {
      await refusedNaming(read('bcPlanning', { person }), 'portfolio_reports', surface);
    }
    const hidden = await read('bcPlanning', { project: 'PRJ-57' });
    assert.deepEqual(hidden, await read('bcPlanning', { project: 'PRJ-999' }));
    assert.match(masked.late_projects.items[0], /Unnamed project.*Equipe Odet/);
    assert.match(team.summary, /10 days of planned work/);
    assert.ok(team.items.some((line: string) => line.includes('PRJ-53')));
    const restricted = await read('bcPlanning', { topic: 'missing' });
    const visible = await read('bcPlanning', { project: 'PRJ-53' });
    const text = JSON.stringify([masked, team, hidden, restricted, visible]);
    assert.ok(!restricted.items.some((line: string) => /only the lead/.test(line)));
    assert.ok(!visible.items.some((line: string) => /days per week/.test(line)), 'no individual capacity through a team');
    assert.match((await read('bcPlanning', { topic: 'version' })).summary, /No roadmap has been validated/);
    await assert.rejects(read('bcReports', { topic: 'version', project: 'PRJ-52' }), /Choose at most/);
    await assert.rejects(read('noPortfolio', { topic: 'missing' }), /Portfolio planning and Projects/);
    for (const secret of [...s.foreignSecrets, ...s.personSecrets, 'hidden-', 'Ailleurs']) {
      assert.ok(!text.includes(secret), `${surface}: concealed ${secret}`);
    }

    const simulate = (account: Account, simulation: object) => read(account, { simulation });
    const restrictedTrial = await simulate('bcPlanning', { max_parallel: 1 });
    assert.equal(restrictedTrial.settings.maxParallel, 1);
    assert.match(restrictedTrial.summary, /Last known finish across the whole roadmap 20/);
    assert.match(restrictedTrial.summary, /anonymous rows/);
    assert.match(restrictedTrial.summary, /[0-9]+ projects finish later and [0-9]+ earlier/);
    assert.match(restrictedTrial.page_url, /#simulation=[a-zA-Z0-9_-]+$/);
    for (const secret of [...s.foreignSecrets, ...s.personSecrets, 'hidden-', 'Ailleurs']) {
      assert.ok(!JSON.stringify(restrictedTrial).includes(secret), surface + ' simulation concealed ' + secret);
    }
    await assert.rejects(simulate('noPortfolio', { max_parallel: 1 }), /Portfolio planning and Projects/);
    for (const project of ['PRJ-57', 'PRJ-999']) {
      await assert.rejects(simulate('bcPlanning', { project, deadline: page.weekZero }), /unavailable on the visible roadmap/);
    }
    await assert.rejects(read('bcReports', { simulation: {}, person: 'Erwan' }), /inside simulation/);
    const changed = await simulate('bcReports', { project: 'PRJ-57', deadline: page.weekZero, allow_pause: false });
    assert.equal(changed.settings.allowPause, false);
    assert.ok(changed.items.some((line: string) => line.includes('PRJ-57') && line.includes(page.weekZero)));
    assert.match(changed.page_url, /#simulation=[a-zA-Z0-9_-]+$/);
    const rank = await simulate('bcReports', { project: 'PRJ-57', rank: 1 });
    assert.ok(rank.items.some((line: string) => line.startsWith('PRJ-57 rank 1.')));
    const relative = await simulate('bcReports', { project: 'PRJ-57', before_project: 'PRJ-51' });
    assert.deepEqual(relative.positions.map((p: any) => p.project), ['PRJ-57', 'PRJ-51']);
    assert.ok(relative.positions[0].rank < relative.positions[1].rank);
    for (const pos of relative.positions) {
      const previous = pos.rank === pos.previous_rank ? 'Rank unchanged.' : `Previous rank ${pos.previous_rank}.`;
      assert.ok(relative.items.some((line: string) => line.startsWith(`${pos.project} rank ${pos.rank}. ${previous}`)));
    }
    await assert.rejects(simulate('bcPlanning', { project: 'PRJ-53', before_project: 'PRJ-57' }), /unavailable on the visible roadmap/);
    await assert.rejects(simulate('bcReports', { project: 'PRJ-57', before_project: 'PRJ-57' }));
    await assert.rejects(simulate('bcReports', { project: 'PRJ-57', before_project: 'PRJ-51', rank: 1 }));
    await assert.rejects(simulate('bcReports', { request: 'REQ-999' }));
    await assert.rejects(simulate('bcReports', { max_parallel: 4 }));
    await assert.rejects(simulate('bcReports', { it_days: 15 }));

    const namedTeam = await read('portfolioMember', { team: 'Equipe Odet' });
    assert.equal(namedTeam.summary, team.summary);
    const report = await read('bcReports', { project: 'prj-57' });
    assert.match(report.summary, /PRJ-57 Inventaire en retard.*weeks? late.*Erwan Kerdoncuff/);
    assert.ok(report.summary.includes(byRef(page, 'PRJ-57')!.end!));
    assert.ok(report.page_url.endsWith('/portfolio/planning?view=board&project=PRJ-57'));
    assert.ok(report.items.some((line: string) => /Erwan Kerdoncuff.*4 days.*2 days per week/.test(line)));
    const why = await read('bcReports', { project: 'PRJ-52' });
    assert.ok(why.items.some((line: string) => /Depends on PRJ-51 Refonte confidentielle/.test(line)));
    const held = await read('bcReports', { project: 'PRJ-54' });
    assert.match(held.summary, /on hold/);
    const incomplete = await read('bcReports', { topic: 'missing' });
    assert.equal(incomplete.total, 3);
    assert.ok(incomplete.items.some((line: string) => /PRJ-52.*only the lead/.test(line)));
    assert.ok(incomplete.items.some((line: string) => /Yuna Sanscarte.*no contributor profile/.test(line)));
    assert.ok(incomplete.page_url.endsWith('/portfolio/planning?view=board'));
    const person = await read('bcReports', { person: 'Maëlys Quemener' });
    assert.match(person.summary, /6 days of planned work/);
    assert.match(person.summary, /2 days per week/);
    assert.ok(person.summary.includes(weekMonday(4, page.today)), 'a lighter week before the last busy week is not a release');
    assert.ok(person.page_url.endsWith('/portfolio/planning?view=board&contributor=MEM-71'));
    const week = await read('bcReports', { person: 'MEM-71', week: weekMonday(3, page.today) });
    assert.deepEqual(week.items, ['PRJ-52 Migration secrete takes 2 days that week.']);
    assert.match((await read('bcReports', { person: 'Yuna' })).summary, /Availability is unknown/);
    await assert.rejects(read('bcReports', { person: 'Maelys', team: 'Equipe Odet' }), /Choose at most/);
  }

  const version = await insertId(runner,
    `INSERT INTO portfolio_roadmap_versions (tenant_id, number, created_by, max_parallel, allow_pause, count_business_effort)
     VALUES ($1, 1, $2, 2, true, false)`, [tenantId, s.people.x]);
  await runner.query(
    `INSERT INTO portfolio_roadmap_version_projects (tenant_id, version_id, project_id, rank, planned_end)
     SELECT tenant_id, $2, id, 1, '2026-01-19' FROM portfolio_projects WHERE tenant_id = $1 AND item_number = 57`,
    [tenantId, version]);
  for (const surface of ['chat', 'mcp']) {
    const history = (account: Account, input: object) => tools.execute({
      tenantId, userId: s.users[account], manager: runner.manager, timeZone: 'Europe/Paris',
      surface, authMethod: surface === 'chat' ? 'jwt' : 'api_key', isPlatformHost: false,
    }, 'get_roadmap', input);
    const saved = await history('bcReports', { history: '1' });
    assert.equal(saved.items[0].end, '2026-01-19');
    assert.equal(saved.items[0].project, 'PRJ-57');
    assert.ok(!JSON.stringify(saved).includes(version));
    assert.equal((await history('bcReports', { history: 'slipped' })).items[0].current_end, '2026-01-30');
    assert.equal((await history('bcReports', { history: 'versions' })).items[0].number, 1);
    assert.deepEqual((await history('bcPlanning', { history: '1' })).items, []);
    assert.equal((await history('bcPlanning', { history: 'versions' })).items[0].author, null);
    await assert.rejects(history('bcPlanning', { history: '1', team: 'A' }), /History/);
    await assert.rejects(history('planningOnly', { history: 'versions' }), /Portfolio planning and Projects/);
  }

  const { AiPolicyService } = require('../../ai/ai-policy.service');
  const billing = h.app.get(AiPolicyService).stripeConfig;
  const configured = billing.isConfigured;
  billing.isConfigured = () => true;
  try {
    await runner.query(
      `INSERT INTO subscriptions (tenant_id, status, plan_name, active_seats, collection_method, latest_invoice_status, latest_invoice_created)
       VALUES ($1, 'past_due', 'Cloud', 1, 'charge_automatically', 'open', now() - interval '60 days')`, [tenantId]);
    for (const reason of ['SUBSCRIPTION_FROZEN', 'TRIAL_EXPIRED']) {
      if (reason === 'TRIAL_EXPIRED') await runner.query(
        `UPDATE subscriptions SET status = 'trialing', trial_end = now() - interval '1 day' WHERE tenant_id = $1`, [tenantId]);
      for (const surface of ['chat', 'mcp']) {
        const ctx = { tenantId, userId: s.users.portfolioMember, manager: runner.manager, surface, isPlatformHost: false };
        const blocked = (e: any) => e.getResponse?.().error === reason;
        await assert.rejects(tools.listAvailableTools(ctx), blocked, surface);
        await assert.rejects(tools.execute(ctx, 'get_roadmap', {}), blocked, surface);
      }
    }
  } finally {
    billing.isConfigured = configured;
  }
}

async function run() {
  const harness = await createHarness();
  try {
    const runner = harness.dataSource.createQueryRunner();
    await runner.connect();
    await runner.startTransaction();
    try {
      const other = await seedOtherTenant(runner);
      const s = await seed(runner);
      await testRefusals(harness, runner, s);
      await testNumbers(harness, runner, s);
      await testRights(harness, runner, s);
      await testServiceHoldsItsRights(runner, s);
      await testRoadmapTool(harness, runner, s);
      await testOtherTenantSeesNothing(harness, runner, s, other);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  } finally {
    await harness.app.close();
  }
  console.log('planning-roadmap-reading.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
