import 'reflect-metadata';
import * as assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { NestFactory, Reflector } from '@nestjs/core';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DataSource, QueryRunner } from 'typeorm';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import type { PlanningInput } from '../services/portfolio-planning-prepare';
import { weekFriday, weekMonday } from '../services/portfolio-planning-calculation';
import AdmZip = require('adm-zip');
import { PortfolioWeeklyReportService } from '../services/portfolio-weekly-report.service';
import { PortfolioFlowReportService, todayIn } from '../services/portfolio-flow-report.service';

// Proposing and validating the roadmap (`POST /portfolio/planning/roadmap/propose` and `/validate`),
// through the real permission guard and the controller, in a rolled-back transaction:
// - propose, validate, reopen the same day: no gap of start, end or "served first"; version 0
//   holds the state before; a second validation gives version 2 and no second version 0;
// - a deadline that does not hold at its rank is served first, kept by the version, served first
//   again on opening; a project with a "not before" date starts no earlier; both dates are read
//   from the project and carried by the response;
// - a second administrator who proposed over the former version is refused (409
//   `roadmap_version_moved`); a change of data between proposing and validating (an effort) is
//   refused (409 `roadmap_changed`, naming the project) and writes nothing;
// - rights: a planning administrator validates; a Portfolio Member proposes and may not validate;
//   a Business Contributor who reads the planning gets the proposal masked (with the portfolio
//   reports, everything named and every project ordered; validating still refused); without the planning,
//   refused; the service itself refuses a planning administrator who is not a projects member;
// - the start of a started project is not rewritten; the projects' audit rows carry the version;
//   no notification goes out; another workspace reads neither versions nor their projects.

process.env.STRIPE_SECRET_KEY = '';
process.env.JWT_SECRET ||= 'test-jwt-secret-of-at-least-32-characters';
process.env.S3_ENDPOINT ||= 'http://127.0.0.1:9';
process.env.S3_BUCKET ||= 'planning-roadmap-versions-spec';
process.env.AWS_ACCESS_KEY_ID ||= 'test';
process.env.AWS_SECRET_ACCESS_KEY ||= 'test';

type Perms = Record<string, string>;
type Harness = { app: any; dataSource: DataSource; controller: any; Controller: any; guard: any; notified: string[] };

const PORTFOLIO_ADMINISTRATOR: Perms = {
  ai_chat: 'member', portfolio_requests: 'admin', portfolio_projects: 'admin', portfolio_planning: 'admin', portfolio_reports: 'admin', portfolio_settings: 'admin', tasks: 'member', users: 'reader',
};
const PORTFOLIO_MEMBER: Perms = {
  portfolio_requests: 'member', portfolio_projects: 'member', portfolio_planning: 'member', portfolio_reports: 'reader', portfolio_settings: 'reader', tasks: 'member',
};
const BUSINESS_CONTRIBUTOR: Perms = { portfolio_requests: 'member', portfolio_projects: 'contributor', tasks: 'member', applications: 'reader', users: 'reader' };

type Account = 'admin' | 'admin2' | 'member' | 'bc' | 'bcReports' | 'none' | 'planningOnlyAdmin';
type Seed = {
  tenantId: string;
  users: Record<Account, string>;
  people: { x: string; y: string };
  projects: { a: string; b: string; d: string; s: string; h: string };
};

/** The order of the last calculation, masked or not. */
let lastOrder: string[] = [];

async function createHarness(): Promise<Harness> {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required for planning-roadmap-versions.integration.spec.ts.');
  const roadmap = require('../services/portfolio-planning-roadmap');
  const compute = roadmap.computeRoadmap;
  roadmap.computeRoadmap = (input: PlanningInput, launch: string) => {
    const result = compute(input, launch);
    lastOrder = result.order;
    return result;
  };
  const { AppModule } = require('../../app.module');
  const { PortfolioRoadmapController } = require('../portfolio-roadmap.controller');
  const { PermissionGuard } = require('../../auth/permission.guard');
  const { UsersService } = require('../../users/users.service');
  const { PermissionsService } = require('../../permissions/permissions.service');
  const { StripeConfigService } = require('../../billing/stripe/stripe.config');
  const { NotificationsService } = require('../../notifications/notifications.service');
  const app = await NestFactory.createApplicationContext(AppModule, { logger: false, abortOnError: false });
  const dataSource = app.get(DataSource);
  const guard = new PermissionGuard(
    new Reflector(),
    app.get(UsersService, { strict: false }),
    app.get(PermissionsService, { strict: false }),
    dataSource,
    app.get(StripeConfigService, { strict: false }),
  );
  // Every notification of the application, counted instead of sent.
  const notified: string[] = [];
  const notifications = app.get(NotificationsService, { strict: false });
  for (const name of Object.getOwnPropertyNames(NotificationsService.prototype)) {
    if (name.startsWith('notify') && typeof notifications[name] === 'function') {
      notifications[name] = (..._args: unknown[]) => { notified.push(name); };
    }
  }
  return { app, dataSource, controller: app.get(PortfolioRoadmapController), Controller: PortfolioRoadmapController, guard, notified };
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

type ProjectSpec = { item: number; name: string; status: string; effort: number; lead: string; score: number; start?: string; end?: string; mode?: string; progress?: number };
const project = (runner: QueryRunner, tenantId: string, p: ProjectSpec) => insertId(runner,
  `INSERT INTO portfolio_projects (tenant_id, item_number, name, status, scheduling_mode, estimated_effort_it, it_lead_id, priority_score, planned_start, planned_end, execution_progress)
   VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
  [tenantId, p.item, p.name, p.status, p.mode ?? 'collaborative', p.effort, p.lead, p.score, p.start ?? null, p.end ?? null, p.progress ?? 0]);

async function seedOtherTenant(runner: QueryRunner) {
  const tenantId = await newTenant(runner, 'versions-other');
  const admin = await user(runner, tenantId, 'Gwenaelle', 'Autreespace', [await role(runner, tenantId, 'Portfolio Administrator', PORTFOLIO_ADMINISTRATOR)]);
  return { tenantId, admin };
}

async function seed(runner: QueryRunner): Promise<Seed> {
  const tenantId = await newTenant(runner, 'roadmap-versions');
  const r = {
    admin: await role(runner, tenantId, 'Portfolio Administrator', PORTFOLIO_ADMINISTRATOR),
    member: await role(runner, tenantId, 'Portfolio Member', PORTFOLIO_MEMBER),
    bc: await role(runner, tenantId, 'Business Contributor', BUSINESS_CONTRIBUTOR),
    planningReader: await role(runner, tenantId, 'Planning reader', { portfolio_planning: 'reader' }),
    planningReports: await role(runner, tenantId, 'Planning and reports reader', { portfolio_planning: 'reader', portfolio_reports: 'reader' }),
    planningOnlyAdmin: await role(runner, tenantId, 'Planning administrator', { portfolio_planning: 'admin', portfolio_projects: 'reader' }),
    budget: await role(runner, tenantId, 'Budget reader', { budget: 'reader' }),
    tasks: await role(runner, tenantId, 'Task reader', { tasks: 'reader' }),
  };
  const users: Record<Account, string> = {
    admin: await user(runner, tenantId, 'Admin', 'Planif', [r.admin]),
    admin2: await user(runner, tenantId, 'Seconde', 'Planif', [r.admin]),
    member: await user(runner, tenantId, 'Membre', 'Portefeuille', [r.member]),
    bc: await user(runner, tenantId, 'Contributeur', 'Planif', [r.bc, r.planningReader]),
    bcReports: await user(runner, tenantId, 'Contributeur', 'Rapports', [r.bc, r.planningReports]),
    none: await user(runner, tenantId, 'Lecteur', 'Budget', [r.budget]),
    planningOnlyAdmin: await user(runner, tenantId, 'Admin', 'Planification', [r.planningOnlyAdmin]),
  };
  const people = {
    x: await user(runner, tenantId, 'Maelys', 'Quemener', [r.tasks]),
    y: await user(runner, tenantId, 'Tanguy', 'Riouallon', [r.tasks]),
  };
  // About 2 days a week each.
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 8.7, 71), ($1, $3, 8.7, 72)`,
    [tenantId, people.x, people.y],
  );
  // A and B on X first by score; D on X last, with a deadline it holds only served first; S started on Y.
  const a = await project(runner, tenantId, { item: 61, name: 'Refonte du portail', status: 'planned', effort: 4, lead: people.x, score: 90, start: '2027-03-01', end: '2027-04-30' });
  const b = await project(runner, tenantId, { item: 62, name: 'Migration secrete', status: 'planned', effort: 4, lead: people.x, score: 80 });
  const d = await project(runner, tenantId, { item: 63, name: 'Echeance de cloture', status: 'waiting_list', effort: 2, lead: people.x, score: 10 });
  const s = await project(runner, tenantId, { item: 64, name: 'Chantier commence', status: 'in_progress', effort: 4, lead: people.y, score: 50, start: '2026-01-05', end: '2026-02-27' });
  // H, on hold: not computed, kept by the versions.
  const h = await project(runner, tenantId, { item: 65, name: 'Projet en pause', status: 'on_hold', effort: 3, lead: people.y, score: 95, start: '2026-05-04', end: '2026-06-26' });
  // The Business Contributor takes part in A and S only.
  for (const own of [a, s]) {
    await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'business_team')`, [tenantId, own, users.bc]);
  }
  // The Business Contributor who reads the reports takes part in A only.
  await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'business_team')`, [tenantId, a, users.bcReports]);
  return { tenantId, users, people, projects: { a, b, d, s, h } };
}

/** A route as a request reaches it: the real permission guard, then the controller. */
async function history(h: Harness, runner: QueryRunner, tenantId: string, userId: string, version?: number) {
  const req: any = { user: { sub: userId }, queryRunner: runner, method: 'GET', tenant: { id: tenantId } };
  const context = {
    getHandler: () => h.Controller.prototype.getRoadmapVersions,
    getClass: () => h.Controller,
    switchToHttp: () => ({ getRequest: () => req }),
  };
  assert.equal(await h.guard.canActivate(context), true);
  return h.controller.getRoadmapVersions({
    tenantId, userId, isAdmin: req.isAdmin, permissions: req.permissions, manager: runner.manager, queryRunner: runner,
  }, version);
}

async function call(h: Harness, runner: QueryRunner, tenantId: string, userId: string, method: 'getPlanningRoadmap' | 'proposePlanningRoadmap' | 'validatePlanningRoadmap', body?: unknown, guard = h.guard): Promise<PlanningRoadmapResponse> {
  return callRoute(h, runner, tenantId, userId, method, body, guard);
}

async function callRoute(h: Harness, runner: QueryRunner, tenantId: string, userId: string, method: 'getPlanningRoadmap' | 'proposePlanningRoadmap' | 'validatePlanningRoadmap', body?: unknown, guard = h.guard, link?: string): Promise<PlanningRoadmapResponse> {
  const req: any = { user: { sub: userId }, queryRunner: runner, method: method === 'getPlanningRoadmap' ? 'GET' : 'POST', tenant: { id: tenantId } };
  const context = {
    getHandler: () => h.Controller.prototype[method],
    getClass: () => h.Controller,
    switchToHttp: () => ({ getRequest: () => req }),
  };
  assert.equal(await guard.canActivate(context), true);
  const ctx = { tenantId, userId, isAdmin: req.isAdmin, permissions: req.permissions, manager: runner.manager, queryRunner: runner };
  return method === 'getPlanningRoadmap' ? h.controller.getPlanningRoadmap(ctx, 'Europe/Paris') : h.controller[method](ctx, body ?? {}, 'Europe/Paris', link);
}

/** What the page sends to validate what it was proposed. */
function validationOf(r: PlanningRoadmapResponse, exploration: Record<string, unknown> = {}) {
  return {
    ...exploration,
    proposal: r.projects.map((p) => ({ projectId: p.id, start: p.start, end: p.end })),
    basedOnVersion: r.version?.number ?? null,
    weekZero: r.weekZero,
  };
}

async function refused<T extends Error>(promise: Promise<unknown>, type: new (...args: any[]) => T, label: string): Promise<Record<string, any>> {
  const error = await promise.then(() => null, (caught: unknown) => caught);
  assert.ok(error instanceof type, `${label}: ${type.name}, got ${String(error)}`);
  return (error as any).getResponse();
}

const byId = (r: PlanningRoadmapResponse, id: string) => r.projects.find((p) => p.id === id);
const shape = (r: PlanningRoadmapResponse) => r.projects.map((p) => ({ id: p.id, start: p.start, end: p.end, servedFirst: p.servedFirst }));

async function versions(runner: QueryRunner, tenantId: string) {
  return runner.query(
    `SELECT v.id, v.number, v.created_by, v.max_parallel, v.served_first,
            (SELECT json_agg(json_build_object('projectId', vp.project_id, 'rank', vp.rank,
                    'start', to_char(vp.planned_start, 'YYYY-MM-DD'), 'end', to_char(vp.planned_end, 'YYYY-MM-DD')) ORDER BY vp.rank)
               FROM portfolio_roadmap_version_projects vp WHERE vp.tenant_id = v.tenant_id AND vp.version_id = v.id) AS projects
     FROM portfolio_roadmap_versions v WHERE v.tenant_id = $1 ORDER BY v.number`,
    [tenantId],
  );
}

async function storedDates(runner: QueryRunner, id: string) {
  const [row] = await runner.query(`SELECT to_char(planned_start, 'YYYY-MM-DD') AS start, to_char(planned_end, 'YYYY-MM-DD') AS end FROM portfolio_projects WHERE id = $1`, [id]);
  return row;
}

async function testRequest(h: Harness, runner: QueryRunner, s: Seed) {
  const { tenantId, users, people, projects } = s;
  const propose = (account: Account, body: unknown) =>
    call(h, runner, tenantId, users[account], 'proposePlanningRoadmap', body);
  const c = await insertId(runner,
    `INSERT INTO portfolio_criteria (tenant_id, name, system_key) VALUES ($1, 'Estimate', 'time_estimation_it')`, [tenantId]);
  const v = await insertId(runner,
    `INSERT INTO portfolio_criterion_values (tenant_id, criterion_id, position, label) VALUES ($1, $2, 1, '10-20 MD')`, [tenantId, c]);
  const request = await insertId(runner,
    `INSERT INTO portfolio_requests (tenant_id, item_number, name, status, it_lead_id, requestor_id, criteria_values,
       priority_score, priority_override, override_value, target_delivery_date)
     VALUES ($1, 1, 'New service', 'candidate', $2, $3, $4, 1, true, 85, '2026-03-16')`,
    [tenantId, people.x, users.bc, JSON.stringify({ [c]: v })]);
  await runner.query(`INSERT INTO portfolio_request_team (tenant_id, request_id, role, user_id) VALUES ($1, $2, 'it_team', $3)`,
    [tenantId, request, people.y]);
  const converted = await insertId(runner,
    `INSERT INTO portfolio_requests (tenant_id, item_number, name, status) VALUES ($1, 2, 'Served', 'converted')`, [tenantId]);
  await runner.query('INSERT INTO portfolio_request_projects (tenant_id, request_id, project_id) VALUES ($1, $2, $3)',
    [tenantId, converted, projects.a]);
  await runner.query(
    `INSERT INTO portfolio_request_dependencies (tenant_id, request_id, depends_on_project_id, depends_on_request_id)
     VALUES ($1, $2, $3, NULL), ($1, $2, NULL, $4)`, [tenantId, request, projects.b, converted]);
  const ref = 'REQ-1';
  const draft = async (account: Account) => {
    const userId = users[account];
    const req: any = { user: { sub: userId }, queryRunner: runner, method: 'GET', tenant: { id: tenantId } };
    assert.equal(await h.guard.canActivate({
      getHandler: () => h.Controller.prototype.getRequestDraft,
      getClass: () => h.Controller,
      switchToHttp: () => ({ getRequest: () => req }),
    }), true);
    return h.controller.getRequestDraft({
      tenantId, userId, isAdmin: req.isAdmin, permissions: req.permissions, manager: runner.manager, queryRunner: runner,
    }, ref);
  };
  const source = await draft('member');
  assert.deepEqual(source.bands.it, { min: 10, max: 20 });
  assert.deepEqual(source.it.map((p: any) => [p.personId, p.pct, p.lead]), [[people.x, 10, true], [people.y, 90, false]]);
  assert.deepEqual(source.business, []);
  assert.equal((await draft('bc')).it, undefined);
  await refused(draft('planningOnlyAdmin'), ForbiddenException, 'without requests');
  await refused(draft('bcReports'), NotFoundException, 'outside scope');
  const input = { request: { ref } };
  const before = await propose('admin', {});
  const trialDeadline = { projectId: projects.b, date: before.weekZero };
  const trial = await propose('admin', { trialDeadline });
  assert.equal(byId(trial, projects.b)?.deadline, before.weekZero);
  assert.ok(byId(trial, projects.b)!.deadlineGapWeeks! > 0, 'an impossible deadline stays missed');
  await refused(propose('bc', { trialDeadline }), ConflictException, 'a hidden project has no trial');
  await refused(propose('admin', { trialDeadline: { ...trialDeadline, date: '2027-02-29' } }), BadRequestException, 'invalid trial');
  await refused(call(h, runner, tenantId, users.admin, 'validatePlanningRoadmap', validationOf(trial, { trialDeadline })),
    BadRequestException, 'no validation with a trial deadline');
  assert.deepEqual(await propose('admin', {}), before, 'a trial does not change the stored deadline');
  const original = await callRoute(h, runner, tenantId, users.member, 'proposePlanningRoadmap', input, h.guard, '1');
  const result = await propose('member', input);
  assert.deepEqual(result.simulatedRequest, {
    ref, name: 'New service', effortIt: 15, effortBusiness: null, targetDeliveryDate: '2026-03-16', unreadable: [],
  });
  const row = byId(result, ref)!;
  assert.equal(row.ref, ref);
  assert.equal(row.rank, 3, 'after the started project and the project scoring 90');
  assert.equal(row.deadline, null);
  assert.deepEqual(new Set(row.blockers), new Set([projects.a, projects.b]));
  assert.ok(row.start! > byId(result, projects.b)!.end!);
  const assigned = result.weeks.flatMap((w) => w.load.filter((l) => l.projectKey === ref));
  assert.deepEqual(new Set(assigned.map((a) => a.who.personId)), new Set([people.x, people.y]));
  const x = { personId: people.x, pct: 100 };
  const partial = { ref, effortIt: 35, effortBusiness: 15, it: [x], business: [] };
  const settings = { countBusinessEffort: true };
  const incomplete = await propose('member', { request: partial, settings });
  const { simulateRoadmap } = await import('../../ai/ai-roadmap-simulation');
  const simulationReader = {
    tenantId, userId: users.member, manager: runner.manager, tz: 'Europe/Paris',
    access: { isAdmin: false, permissions: PORTFOLIO_MEMBER },
  };
  const aiInput = {
    request: ref, it_days: 35, business_days: 15, count_business_effort: true,
    it: [{ person: 'Maelys Quemener', pct: 100 }], business: [],
  };
  const ai = await simulateRoadmap(simulationReader, aiInput, null);
  assert.match(ai.page_url!, /#simulation=/);
  const fromAi = await propose('member', { resume: ai.page_url!.split('#simulation=')[1] });
  assert.deepEqual(fromAi.projects, incomplete.projects);
  assert.deepEqual(fromAi.resumed, { request: partial, settings });
  assert.ok(ai.items.some(line => /REQ-1.*finish unknown/.test(line)));
  for (const hidden of [people.x, people.y, 'Maelys', 'Tanguy']) assert.ok(!JSON.stringify(ai).includes(hidden));
  await assert.rejects(simulateRoadmap(simulationReader, { ...aiInput, it: [{ person: 'Unknown', pct: 100 }] }, null), /unambiguous/);
  await assert.rejects(simulateRoadmap({ ...simulationReader, userId: users.bc,
    access: { isAdmin: false, permissions: { ...BUSINESS_CONTRIBUTOR, portfolio_planning: 'reader' } },
  }, aiInput, null), ForbiddenException);
  await assert.rejects(simulateRoadmap(simulationReader, { request: 'REQ-2' }, null), NotFoundException);
  const scenario = { trialDeadline, rank: [projects.b, projects.a], settings, request: partial };
  const linked = await callRoute(h, runner, tenantId, users.member, 'proposePlanningRoadmap', scenario, h.guard, '1');
  const resume = linked.resumeToken!;
  assert.ok(resume && !resume.includes(people.x) && !resume.includes(projects.b));
  const reopened = await propose('member', { resume });
  assert.deepEqual(reopened.resumed, scenario);
  assert.deepEqual(reopened.projects, linked.projects);
  assert.equal(byId(reopened, ref)?.end, null);
  await refused(propose('admin', { resume }), ConflictException, 'link belongs to another person');
  await refused(propose('member', { resume: 'x' + resume }), ConflictException, 'altered link');
  await refused(propose('member', { resume, rank: [] }), BadRequestException, 'cannot mix a link and new inputs');
  assert.equal(byId(incomplete, ref)?.end, null);
  assert.deepEqual(byId(incomplete, ref)?.reason, { code: 'unstaffed_side', side: 'business', days: 15 });
  const total = (plan: PlanningRoadmapResponse) => plan.weeks.flatMap((w) => w.load)
    .filter((l) => l.projectKey === ref && l.who.personId === people.x).reduce((sum, l) => sum + l.days, 0);
  assert.equal(Math.round(total(incomplete)), 35);
  const itOnly = await propose('member', { request: partial, settings: { countBusinessEffort: false } });
  assert.ok(byId(itOnly, ref)?.end);
  assert.equal(Math.round(total(itOnly)), 35);
  const both = await propose('member', { request: { ...partial, business: [x] }, settings });
  assert.equal(Math.round(total(both)), 50);
  const empty = await propose('member', { request: { ...partial, it: [] }, settings });
  assert.ok(empty.missing.excluded.some((e) => e.project.ref === ref && e.code === 'nobody_named'));
  await refused(propose('bc', { request: partial }), ForbiddenException, 'individual override without reports');
  for (const it of [[{ ...x, pct: 50 }], [{ ...x, pct: 50 }, { ...x, pct: 50 }], [{ ...x, personId: randomUUID() }]]) {
    await refused(propose('member', { request: { ref, it } }), BadRequestException, 'invalid or unavailable contributors');
  }
  assert.deepEqual(await draft('member'), source, 'simulation never changes the request');
  const newcomer = { personId: users.member, pct: 100 };
  await refused(propose('member', { request: { ref, it: [newcomer] } }), BadRequestException, 'no contributor card');
  await runner.query(
    `INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 8.7, 73)`,
    [tenantId, users.member],
  );
  const replacement = await propose('member', { request: { ref, it: [newcomer] } });
  assert.ok(replacement.weeks.some((w) => w.load.some((l) => l.projectKey === ref && l.who.personId === users.member)));
  await runner.query('DELETE FROM portfolio_team_member_configs WHERE tenant_id = $1 AND user_id = $2', [tenantId, users.member]);
  const hiddenRank = await callRoute(h, runner, tenantId, users.bc, 'proposePlanningRoadmap',
    { rank: [projects.b, projects.a] }, h.guard, '1');
  assert.equal(hiddenRank.resumeToken, undefined, 'no hidden rank travels in a link');
  const masked = await propose('bc', input);
  assert.ok(byId(masked, ref)!.blockers.some((key) => key.startsWith('hidden-')));
  for (const secret of [projects.b, 'Migration secrete', people.x, people.y]) assert.ok(!JSON.stringify(masked).includes(secret));
  await refused(propose('planningOnlyAdmin', input), ForbiddenException, 'without requests');
  for (const [account, key] of [['bcReports', ref], ['member', 'REQ-2'], ['member', 'REQ-99']] as const) {
    const error = await refused(propose(account, { request: { ref: key } }), NotFoundException, 'outside scope or unavailable');
    assert.equal(error.code, 'roadmap_request_unavailable');
  }
  await refused(call(h, runner, tenantId, users.admin, 'validatePlanningRoadmap', validationOf(before, input)),
    BadRequestException, 'cannot validate a simulation with a request');
  await runner.query(`UPDATE portfolio_criterion_values SET label = 'Large' WHERE tenant_id = $1 AND id = $2`, [tenantId, v]);
  await refused(propose('member', { resume: original.resumeToken }), ConflictException, 'changed source estimate');
  const unreadable = await propose('member', input);
  assert.deepEqual(unreadable.simulatedRequest?.unreadable, ['it']);
  assert.ok(unreadable.missing.excluded.some((e) => e.project.ref === ref && e.code === 'effort_missing'));
  const refined = await propose('member', { request: { ref, effortIt: 3 }, rank: [ref, projects.s, projects.a] });
  assert.equal(byId(refined, ref)?.rank, 1);
  assert.ok(byId(refined, ref)!.end! < row.end!);
  await runner.query(`UPDATE portfolio_requests SET criteria_values = '{}' WHERE tenant_id = $1 AND id = $2`, [tenantId, request]);
  const missing = await propose('member', input);
  assert.deepEqual(missing.simulatedRequest?.unreadable, []);
  assert.ok(missing.missing.excluded.some((e) => e.project.ref === ref && e.code === 'effort_missing'));
  // A conversion committed as the active projects become visible invalidates the simulation.
  const query = runner.query.bind(runner);
  let convertedDuringRead = false;
  runner.query = (async (sql: string, ...args: any[]) => {
    if (!convertedDuringRead && sql.includes('FROM portfolio_projects p') && sql.includes('p.scheduling_mode')) {
      convertedDuringRead = true;
      await query("UPDATE portfolio_requests SET status = 'converted' WHERE tenant_id = $1 AND id = $2", [tenantId, request]);
    }
    return (query as any)(sql, ...args);
  }) as typeof runner.query;
  try { await refused(propose('member', input), NotFoundException, 'converted while reading the projects'); }
  finally { runner.query = query; }
  assert.ok(convertedDuringRead);
  await runner.query(`UPDATE portfolio_requests SET status = 'rejected' WHERE tenant_id = $1 AND id = $2`, [tenantId, request]);
  await refused(propose('member', input), NotFoundException, 'rejected');
  assert.deepEqual(await propose('admin', {}), before, 'simulation changes neither the roadmap nor its projects');
  assert.deepEqual(await versions(runner, tenantId), []);
}

async function testReports(runner: QueryRunner, s: Seed, today: string) {
  const weekly = new PortfolioWeeklyReportService();
  const opts = { manager: runner.manager };
  const query = { tenantId: s.tenantId, timeZone: 'Europe/Paris', startDate: today, endDate: today, entities: ['project' as const] };
  const { projects } = await weekly.list(query, opts);
  assert.deepEqual(projects.roadmapValidations, [{ day: today, projectCount: 4 }]);
  assert.deepEqual(projects.modified, [], 'validation alone does not fill the modified list');
  const filtered = await weekly.list({ ...query, projectIds: [s.projects.a] }, opts);
  assert.deepEqual(filtered.projects.roadmapValidations, [{ day: today, projectCount: 1 }]);
  assert.equal((await weekly.list({ ...query, projectIds: [s.projects.h] }, opts)).projects.roadmapValidations, undefined);
  const csv = await weekly.exportCsv(query, { ...opts, language: 'fr' });
  assert.match(csv.content, /Feuille de route validée/);
  const sheet = new AdmZip((await weekly.exportXlsx(query, null, { ...opts, language: 'en' })).content);
  assert.match(sheet.readAsText('xl/worksheets/sheet1.xml'), /Projects with new dates: 4/);

  await runner.query('SAVEPOINT reports');
  // Another validation on the same day and a manual change on one of the rescheduled projects.
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json, source_ref)
     VALUES ($1,'portfolio_projects',$2,'update','{"name":"Old"}','{"name":"New"}',NULL),
            ($1,'portfolio_projects',$2,'update','{"planned_end":null}','{"planned_end":"2027-01-08"}',$3)`,
    [s.tenantId, s.projects.a, 'roadmap-version:' + randomUUID()],
  );
  const mixed = (await weekly.list(query, opts)).projects;
  assert.deepEqual(mixed.roadmapValidations?.map((v) => v.projectCount).sort(), [1, 4]);
  assert.deepEqual(mixed.modified.map((p) => p.changes?.fields.map((f) => f.key)), [['name']]);

  // Two closings, only one baseline. The dates the roadmap just wrote do not measure slippage.
  await runner.query(
    `UPDATE portfolio_projects SET status = 'done', baseline_end_date = CASE WHEN id = $2 THEN $4::date - 3 END
     WHERE tenant_id = $1 AND id IN ($2, $3)`, [s.tenantId, s.projects.a, s.projects.b, today],
  );
  await runner.query(
    `INSERT INTO audit_log (tenant_id, table_name, record_id, action, before_json, after_json)
     SELECT tenant_id,'portfolio_projects',id,'update','{"status":"in_progress"}','{"status":"done"}'
     FROM portfolio_projects WHERE tenant_id = $1 AND id IN ($2, $3)`, [s.tenantId, s.projects.a, s.projects.b],
  );
  const flow = await new PortfolioFlowReportService().getReport(s.tenantId, { timeZone: query.timeZone }, opts);
  assert.equal(flow.leadTime.projects.done.withPlannedEnd, 1);
  assert.equal(flow.leadTime.projects.done.medianOverrunDays, 3);
  await runner.query('ROLLBACK TO SAVEPOINT reports');
}

async function testValidateAndReopen(h: Harness, runner: QueryRunner, s: Seed) {
  const today = todayIn('Europe/Paris');
  const deadline = weekFriday(1, today);
  await runner.query(`UPDATE portfolio_projects SET deadline = $2 WHERE tenant_id = $3 AND id = $1`, [s.projects.d, deadline, s.tenantId]);
  const opened = await call(h, runner, s.tenantId, s.users.admin, 'getPlanningRoadmap');
  assert.equal(opened.version, null, 'no version yet');
  assert.deepEqual(await history(h, runner, s.tenantId, s.users.admin), { versions: [], snapshot: null });
  const proposed = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {});
  assert.equal(proposed.launch, 'propose');
  assert.equal(byId(proposed, s.projects.d)?.servedFirst, true, 'D does not hold at its rank: served first');
  assert.equal(byId(proposed, s.projects.d)?.deadline, deadline, 'the response carries the deadline read from the project');
  assert.deepEqual(byId(proposed, s.projects.d)?.deadlineGapWeeks != null && byId(proposed, s.projects.d)!.deadlineGapWeeks! <= 0, true, 'D holds its deadline served first');

  const reopened = await call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(proposed));
  assert.equal(reopened.launch, 'open');
  assert.equal(reopened.version?.number, 1, 'the new version is in force');
  assert.equal(reopened.version?.validatedBy?.id, s.users.admin, 'its author');
  assert.deepEqual(shape(reopened), shape(proposed), 'validated then reopened: no gap of start, end or served first');
  assert.deepEqual(shape(await call(h, runner, s.tenantId, s.users.admin, 'getPlanningRoadmap')), shape(proposed), 'opened again: no gap');

  const [v0, v1, ...more] = await versions(runner, s.tenantId);
  assert.equal(more.length, 0);
  assert.equal(v0.number, 0, 'the state before is version 0');
  assert.deepEqual(v0.served_first, []);
  const a0 = v0.projects.find((p: any) => p.projectId === s.projects.a);
  assert.deepEqual([a0.start, a0.end], ['2027-03-01', '2027-04-30'], 'version 0 holds the dates before');
  assert.deepEqual(v0.projects.map((p: any) => p.projectId), [s.projects.s, s.projects.h, s.projects.a, s.projects.b, s.projects.d], 'version 0 holds every project read, in the starting order');
  const h0 = v0.projects.find((p: any) => p.projectId === s.projects.h);
  assert.deepEqual([h0.start, h0.end], ['2026-05-04', '2026-06-26'], 'version 0 holds a project on hold with its dates');
  assert.equal(v1.number, 1);
  assert.equal(v1.created_by, s.users.admin);
  assert.deepEqual(v1.served_first, [{ projectId: s.projects.d, personId: null }], 'the version keeps the parts served first');
  assert.deepEqual(v1.projects.map((p: any) => p.projectId), proposed.projects.map((p) => p.id), 'the version keeps the order; H, on hold and named by no order, is not kept');

  // H resumes: it enters where a new project would (rule 3.3), above A, the first one the starting order places after it.
  await runner.query(`UPDATE portfolio_projects SET status = 'planned' WHERE id = $1`, [s.projects.h]);
  const resumed = (await call(h, runner, s.tenantId, s.users.admin, 'getPlanningRoadmap')).projects.map((p) => p.id);
  assert.deepEqual(resumed, [s.projects.s, s.projects.h, s.projects.a, s.projects.b, s.projects.d].filter((id) => resumed.includes(id)), 'H resumed enters as a new project');
  assert.equal(resumed.indexOf(s.projects.h), resumed.indexOf(s.projects.a) - 1);
  await runner.query(`UPDATE portfolio_projects SET status = 'on_hold' WHERE id = $1`, [s.projects.h]);

  // The dates written: the proposal's, the start of a started project kept.
  const a = byId(proposed, s.projects.a)!;
  assert.deepEqual(await storedDates(runner, s.projects.a), { start: a.start, end: a.end }, 'A gets its dates');
  const started = byId(proposed, s.projects.s)!;
  assert.deepEqual(await storedDates(runner, s.projects.s), { start: '2026-01-05', end: started.end }, 'the start of a started project is not rewritten');

  // Every project write is in the history with the version; the validation has its own row.
  const audit: Array<{ table_name: string; source: string; source_ref: string | null; record_id: string }> = await runner.query(
    `SELECT table_name, source, source_ref, record_id FROM audit_log WHERE tenant_id = $1 AND table_name IN ('portfolio_projects', 'portfolio_roadmap_versions') ORDER BY created_at`,
    [s.tenantId],
  );
  const projectRows = audit.filter((row) => row.table_name === 'portfolio_projects');
  assert.equal(projectRows.length, 4, 'one history row per project whose dates moved');
  assert.ok(projectRows.every((row) => row.source === 'user' && row.source_ref === `roadmap-version:${v1.id}`), 'the project rows name the version');
  assert.deepEqual(audit.filter((row) => row.table_name === 'portfolio_roadmap_versions').map((row) => row.record_id), [v1.id], 'one row for the validation');
  assert.deepEqual(h.notified, [], 'no notification');

  await testReports(runner, s, today);

  // A second validation: version 2, and no second version 0.
  // The order sent places H, on hold, at the top, above S.
  const exploration = { settings: { maxParallel: 1 }, rank: [s.projects.h, s.projects.s, s.projects.a] };
  const again = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', exploration);
  const second = await call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(again, exploration));
  assert.equal(second.version?.number, 2);
  assert.deepEqual(second.settings, { maxParallel: 1, allowPause: true, countBusinessEffort: false }, 'the settings of the version are in force');
  assert.deepEqual(shape(second), shape(again), 'second validation reopened: no gap');
  const all = await versions(runner, s.tenantId);
  assert.deepEqual(all.map((v: any) => v.number), [0, 1, 2]);
  const latest = await history(h, runner, s.tenantId, s.users.admin);
  assert.deepEqual(latest.versions.map((v: any) => v.number), [2, 1, 0]);
  assert.equal(latest.versions[0].author, 'Admin Planif');
  assert.equal(latest.versions[2].author, null);
  assert.equal(latest.snapshot.number, 2);
  assert.deepEqual(latest.snapshot.settings, second.settings);
  const old = await history(h, runner, s.tenantId, s.users.admin, 0);
  const initial = old.snapshot.projects.find((p: any) => p.id === s.projects.a);
  assert.deepEqual([initial.start, initial.end], ['2027-03-01', '2027-04-30']);
  assert.equal(initial.currentEnd, (await storedDates(runner, s.projects.a)).end);
  assert.deepEqual(old.snapshot.projects.map((p: any) => p.id), v0.projects.map((p: any) => p.projectId));
  assert.equal((await history(h, runner, s.tenantId, s.users.admin)).snapshot.number, 2);
  await assert.rejects(() => history(h, runner, s.tenantId, s.users.admin, 5), { status: 404 });
  await assert.rejects(() => history(h, runner, s.tenantId, s.users.admin, -1), { status: 400 });
  const order2 = all[2].projects.map((p: any) => p.projectId);
  assert.equal(order2.indexOf(s.projects.h), order2.indexOf(s.projects.s) - 1, 'H kept where the order sent placed it');
  assert.deepEqual(all[2].projects.find((p: any) => p.projectId === s.projects.h), { projectId: s.projects.h, rank: order2.indexOf(s.projects.h) + 1, start: null, end: null }, 'a project not computed: no dates in the version');
  assert.deepEqual(await storedDates(runner, s.projects.h), { start: '2026-05-04', end: '2026-06-26' }, 'nothing written on a project not computed');
}

async function testConflicts(h: Harness, runner: QueryRunner, s: Seed) {
  const first = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {});
  const other = await call(h, runner, s.tenantId, s.users.admin2, 'proposePlanningRoadmap', { settings: { allowPause: false } });
  await call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(first));
  const latest = (await versions(runner, s.tenantId)).at(-1).projects.map((p: any) => p.projectId);
  assert.equal(latest.indexOf(s.projects.h), latest.indexOf(s.projects.s) - 1, 'no order sent: H keeps its place of the version in force');
  const moved = await refused(
    call(h, runner, s.tenantId, s.users.admin2, 'validatePlanningRoadmap', validationOf(other, { settings: { allowPause: false } })),
    ConflictException, 'the second administrator');
  assert.equal(moved.code, 'roadmap_version_moved');

  // An effort changed between proposing and validating: refused, nothing written.
  const proposed = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', { rank: [s.projects.b, s.projects.a] });
  const before = { versions: (await versions(runner, s.tenantId)).length, b: await storedDates(runner, s.projects.b) };
  await runner.query(`UPDATE portfolio_projects SET estimated_effort_it = 12 WHERE id = $1`, [s.projects.b]);
  const changed = await refused(
    call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(proposed, { rank: [s.projects.b, s.projects.a] })),
    ConflictException, 'changed data');
  assert.equal(changed.code, 'roadmap_changed');
  assert.ok(changed.projects.includes('PRJ-62'), `names B (${changed.projects})`);
  assert.equal(changed.params.projects, changed.projects.join(', '));
  assert.equal(changed.params.total, changed.projects.length, 'the number of projects changed');

  // Proposed in another week (here, the week before): refused as such, nothing written.
  const fresh = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {});
  const lastWeek = new Date(Date.parse(`${fresh.weekZero}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
  const week = await refused(
    call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', { ...validationOf(fresh), weekZero: lastWeek }),
    ConflictException, 'another week');
  assert.deepEqual([week.code, week.projects], ['roadmap_week_moved', undefined]);
  // A weekZero that is no date, or no Monday: a wrong body.
  const sunday = new Date(Date.parse(`${fresh.weekZero}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
  for (const weekZero of ['2026-13-45', sunday]) {
    await refused(call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', { ...validationOf(fresh), weekZero }), BadRequestException, `weekZero ${weekZero}`);
  }
  assert.equal((await versions(runner, s.tenantId)).length, before.versions, 'no version written');
  assert.equal((await versions(runner, s.tenantId)).length, before.versions, 'no version written');
  assert.deepEqual(await storedDates(runner, s.projects.b), before.b, 'no date written');
  await runner.query(`UPDATE portfolio_projects SET estimated_effort_it = 4 WHERE id = $1`, [s.projects.b]);
}

/** Leaving projects out is an exploration: proposing does, validating refuses it and writes nothing. */
async function testRemovedProjects(h: Harness, runner: QueryRunner, s: Seed) {
  const exploration = { excludedProjectIds: [s.projects.b] };
  const proposed = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', exploration);
  assert.equal(byId(proposed, s.projects.b), undefined, 'proposing leaves B out');
  assert.deepEqual(proposed.excludedProjectIds, [s.projects.b]);
  const before = { versions: (await versions(runner, s.tenantId)).length, a: await storedDates(runner, s.projects.a) };
  const body = await refused(
    call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(proposed, exploration)),
    BadRequestException, 'validating with a project left out');
  assert.equal(body.code, 'roadmap_validation_with_removed_projects');
  assert.equal((await versions(runner, s.tenantId)).length, before.versions, 'no version written');
  assert.deepEqual(await storedDates(runner, s.projects.a), before.a, 'no date written');
}

/** A workspace of its own for the dates a validation writes on the edges. */
async function seedDates(runner: QueryRunner) {
  const tenantId = await newTenant(runner, 'versions-dates');
  const admin = await user(runner, tenantId, 'Admin', 'Dates', [await role(runner, tenantId, 'Portfolio Administrator', PORTFOLIO_ADMINISTRATOR)]);
  const tasks = await role(runner, tenantId, 'Task reader', { tasks: 'reader' });
  const x = await user(runner, tenantId, 'Maelys', 'Quemener', [tasks]);
  const z = await user(runner, tenantId, 'Yuna', 'Sanscarte', [tasks]); // no contributor card
  await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 10, 1)`, [tenantId, x]);
  // E, independent: X's part is scheduled, Z's is not (no availability): the end is unknown.
  const e = await project(runner, tenantId, { item: 1, name: 'Fin inconnue', status: 'planned', mode: 'independent', effort: 4, lead: x, score: 50, start: '2026-01-05', end: '2026-02-27' });
  await runner.query(`INSERT INTO portfolio_project_team (tenant_id, project_id, user_id, role) VALUES ($1, $2, $3, 'it_team')`, [tenantId, e, z]);
  // F, in progress, planned to start after the end the calculation gives it.
  const nextYear = new Date().getFullYear() + 1;
  const futureStart = `${nextYear}-09-06`;
  const f = await project(runner, tenantId, { item: 2, name: 'Debut futur', status: 'in_progress', progress: 50, effort: 2, lead: x, score: 90, start: futureStart, end: `${nextYear}-12-31` });
  // G, first by score on a person of its own, may not start before the Monday of week 6.
  const w = await user(runner, tenantId, 'Gwenn', 'Pasavant', [tasks]);
  await runner.query(`INSERT INTO portfolio_team_member_configs (tenant_id, user_id, project_availability, item_number) VALUES ($1, $2, 10, 2)`, [tenantId, w]);
  const g = await project(runner, tenantId, { item: 3, name: 'Pas avant', status: 'waiting_list', effort: 2, lead: w, score: 99 });
  const notBefore = weekMonday(6, todayIn('Europe/Paris'));
  await runner.query(`UPDATE portfolio_projects SET not_before = $2 WHERE tenant_id = $3 AND id = $1`, [g, notBefore, tenantId]);
  return { tenantId, admin, e, f, g, notBefore, futureStart };
}

async function testDates(h: Harness, runner: QueryRunner, s: Seed) {
  const d = await seedDates(runner);
  try {
    const proposed = await call(h, runner, d.tenantId, d.admin, 'proposePlanningRoadmap', {});
    const denied = await refused(call(h, runner, d.tenantId, d.admin, 'proposePlanningRoadmap',
      { trialDeadline: { projectId: d.g, date: proposed.weekZero } }), BadRequestException, 'before the earliest start');
    assert.equal(denied.code, 'not_before_after_deadline');
    const e = byId(proposed, d.e)!;
    assert.ok(e.start && e.end == null, 'E: a start, an unknown end');
    await call(h, runner, d.tenantId, d.admin, 'validatePlanningRoadmap', validationOf(proposed));
    assert.deepEqual(await storedDates(runner, d.e), { start: e.start, end: null }, 'an unknown end: the start written, the former end cleared');
    const f = byId(proposed, d.f)!;
    assert.ok(f.end && f.end < d.futureStart, 'F ends before its planned start');
    assert.deepEqual(await storedDates(runner, d.f), { start: f.start, end: f.end }, 'a started project whose start falls after its end gets the start calculated');
    const g = byId(proposed, d.g)!;
    assert.equal(g.notBefore, d.notBefore, 'the response carries the "not before" date read from the project');
    assert.ok(g.start && g.start >= d.notBefore, `G starts no earlier than ${d.notBefore} (${g.start})`);
    assert.equal((await storedDates(runner, d.g)).start, g.start, 'its start is written');
  } finally {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [s.tenantId]);
  }
}

/** A project of the proposal gone since (deleted): a change (409), counted without a reference; a malformed id: 400. */
async function testProjectGone(h: Harness, runner: QueryRunner, s: Seed) {
  const proposed = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {});
  const body = validationOf(proposed);
  body.proposal.push({ projectId: randomUUID(), start: null, end: null });
  const gone = await refused(call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', body), ConflictException, 'a project gone');
  assert.deepEqual([gone.code, gone.projects, gone.params], ['roadmap_changed', [], { projects: '…', total: 1 }]);
  body.proposal.at(-1)!.projectId = 'not-an-id';
  await refused(call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', body), BadRequestException, 'a malformed id');
}

/** A frozen workspace (billing on, no subscription): proposing reads and passes, validating is refused. */
async function testFrozen(h: Harness, runner: QueryRunner, s: Seed) {
  const frozen = Object.assign(Object.create(Object.getPrototypeOf(h.guard)), h.guard, { stripeConfig: { isConfigured: () => true } });
  const proposed = await call(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {}, frozen);
  assert.equal(proposed.launch, 'propose', 'frozen: proposing passes');
  const body = await refused(call(h, runner, s.tenantId, s.users.admin, 'validatePlanningRoadmap', validationOf(proposed), frozen), ForbiddenException, 'frozen: validating');
  assert.equal(body.code, 'SUBSCRIPTION_FROZEN');
}

async function testRights(h: Harness, runner: QueryRunner, s: Seed) {
  const guardRefusal = async (userId: string, method: 'proposePlanningRoadmap' | 'validatePlanningRoadmap', resource: string, label: string) => {
    const body = await refused(call(h, runner, s.tenantId, userId, method, { proposal: [], basedOnVersion: null }), ForbiddenException, label);
    assert.deepEqual([body.code, body.params?.resource], ['MODULE_RIGHT_REQUIRED', resource], label);
  };
  // A Portfolio Member proposes, and may not validate.
  const member = await call(h, runner, s.tenantId, s.users.member, 'proposePlanningRoadmap', {});
  assert.equal(byId(member, s.projects.a)?.name, 'Refonte du portail');
  await guardRefusal(s.users.member, 'validatePlanningRoadmap', 'portfolio_planning', 'Portfolio Member validating');
  // A planning administrator who reads the projects only: the service refuses.
  await guardRefusal(s.users.planningOnlyAdmin, 'validatePlanningRoadmap', 'portfolio_projects', 'planning administrator, projects reader');
  await guardRefusal(s.users.none, 'proposePlanningRoadmap', 'portfolio_planning', 'no portfolio');

  // A Business Contributor who reads the planning: the proposal masked, persons by team.
  const bc = await call(h, runner, s.tenantId, s.users.bc, 'proposePlanningRoadmap', { rank: [s.projects.d, s.projects.a] });
  const past = await history(h, runner, s.tenantId, s.users.bc, 0);
  assert.ok(past.versions.every((v: any) => v.author === null));
  assert.ok(past.snapshot.projects.some((p: any) => p.id === s.projects.a));
  const text = JSON.stringify([bc, past]);
  for (const hidden of [s.projects.b, 'Migration secrete', 'PRJ-62', s.projects.d, 'Echeance de cloture', s.people.x, 'Quemener', s.users.admin]) {
    assert.ok(!text.includes(hidden), `Business Contributor: nothing of ${hidden}`);
  }
  assert.equal(byId(bc, s.projects.a)?.name, 'Refonte du portail', 'Business Contributor: her own project');
  const removed = await call(h, runner, s.tenantId, s.users.bc, 'proposePlanningRoadmap', {
    excludedProjectIds: [s.projects.b, s.projects.a, randomUUID()],
  });
  assert.deepEqual(removed.excludedProjectIds, [s.projects.a], 'only a readable project can be restored by name');
  assert.equal(removed.projects.length, bc.projects.length - 1, 'a masked project still counts');
  assert.ok(!JSON.stringify(removed).includes(s.projects.b));
  assert.equal(bc.version?.validatedBy, null, 'Business Contributor: the author of the version is not named');
  assert.ok((bc.version?.number ?? 0) > 0);

  // U, hidden from her, created after the version, which names H (on hold) at the top: an order
  // that moves nothing gives exactly the roadmap with no order sent.
  await project(runner, s.tenantId, { item: 66, name: 'Projet cree ensuite', status: 'planned', effort: 2, lead: s.people.x, score: 99 });
  const unordered = await call(h, runner, s.tenantId, s.users.bc, 'proposePlanningRoadmap', {});
  const mine = unordered.projects.filter((p) => p.id).map((p) => p.id as string);
  assert.deepEqual(new Set(mine), new Set([s.projects.a, s.projects.s]));
  for (const rank of [[s.projects.a], mine]) {
    assert.deepEqual(await call(h, runner, s.tenantId, s.users.bc, 'proposePlanningRoadmap', { rank }), unordered, `Business Contributor: the order ${rank.length} changes nothing`);
  }

  // She swaps her two projects: they share their two places, the others keep theirs.
  const inForce = (await call(h, runner, s.tenantId, s.users.admin, 'getPlanningRoadmap')).projects.map((p) => p.id as string);
  const [first, second] = [s.projects.a, s.projects.s].sort((x, y) => inForce.indexOf(x) - inForce.indexOf(y));
  await call(h, runner, s.tenantId, s.users.bc, 'proposePlanningRoadmap', { rank: [second, first] });
  const swapped = inForce.map((id) => (id === first ? second : id === second ? first : id));
  assert.deepEqual(lastOrder, swapped, 'Business Contributor: only her projects move');

  // With the portfolio reports, which name every project, she explores the whole roadmap: B, a
  // project she does not take part in, put first, moves first, named, with its score.
  const bTop = [s.projects.b, ...inForce.filter((id) => id !== s.projects.b)];
  const withReports = await call(h, runner, s.tenantId, s.users.bcReports, 'proposePlanningRoadmap', { rank: bTop });
  assert.equal(lastOrder[0], s.projects.b, 'Business Contributor + reports: B moved first');
  assert.equal(withReports.projects[0].id, s.projects.b, 'Business Contributor + reports: B first in the answer');
  assert.deepEqual([withReports.projects[0].name, withReports.projects[0].ref, withReports.projects[0].score], ['Migration secrete', 'PRJ-62', 80]);
  assert.ok(withReports.projects.every((p) => p.id && p.key === p.id), 'Business Contributor + reports: no hidden project');
  // Validating stays out of her reach: it needs the planning administration.
  await guardRefusal(s.users.bcReports, 'validatePlanningRoadmap', 'portfolio_planning', 'Business Contributor + reports validating');
}

async function testOtherTenant(h: Harness, runner: QueryRunner, s: Seed, other: Awaited<ReturnType<typeof seedOtherTenant>>) {
  const mine = await callRoute(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', {}, h.guard, '1');
  assert.ok(mine.resumeToken);
  await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [other.tenantId]);
  try {
    for (const table of ['portfolio_roadmap_versions', 'portfolio_roadmap_version_projects']) {
      const [{ n }] = await runner.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(n, 0, `another workspace reads nothing of ${table}`);
    }
    await refused(call(h, runner, other.tenantId, other.admin, 'proposePlanningRoadmap', { resume: mine.resumeToken }),
      ConflictException, 'a personal link cannot cross workspaces');
    const theirs = await call(h, runner, other.tenantId, other.admin, 'getPlanningRoadmap');
    assert.equal(theirs.version, null, 'another workspace has no version in force');
    assert.deepEqual(theirs.projects, []);
    assert.deepEqual(await history(h, runner, other.tenantId, other.admin), { versions: [], snapshot: null });
  } finally {
    await runner.query(`SELECT set_config('app.current_tenant', $1, true)`, [s.tenantId]);
  }
}

async function testKad(h: Harness, runner: QueryRunner, s: Seed) {
  const { AiToolRegistry } = require('../../ai/ai-tool.registry');
  const { AiMutationPreviewService } = require('../../ai/ai-mutation-preview.service');
  const { AiPolicyService } = require('../../ai/ai-policy.service');
  const policy = h.app.get(AiPolicyService);
  const surface = policy.assertSurfaceAccess;
  const registry = h.app.get(AiToolRegistry);
  const previews = h.app.get(AiMutationPreviewService);
  const ctx = { tenantId: s.tenantId, manager: runner.manager, userId: s.users.admin, surface: 'chat',
    authMethod: 'jwt', isPlatformHost: false, timeZone: 'Europe/Paris', conversationId: randomUUID() };
  const proposal = (input: unknown) => callRoute(h, runner, s.tenantId, s.users.admin, 'proposePlanningRoadmap', input, h.guard, '1');
  const prepare = (roadmapLinks: string[], overrides = {}) =>
    registry.execute({ ...ctx, roadmapLinks, ...overrides }, 'validate_roadmap', { source: 'simulation' });
  await runner.query('SAVEPOINT kad_approval');
  try {
    policy.assertSurfaceAccess = async () => undefined;
    await runner.query(`INSERT INTO ai_conversations (id, tenant_id, user_id, title, provider, model, provider_source)
      VALUES ($1, $2, $3, 'Portfolio', 'custom', 'test', 'custom')`, [ctx.conversationId, ctx.tenantId, ctx.userId]);
    // The started project comes first, then PRJ-61, PRJ-62, PRJ-63. The relative
    // request must preserve the started project and the unrelated intervening ranks.
    const simulate = (simulation: object) => registry.execute(ctx, 'get_roadmap', { simulation });
    const kept = await simulate({ project: 'PRJ-61', before_project: 'PRJ-63' });
    assert.equal(kept.order_changed, false);
    assert.deepEqual(kept.positions, [
      { project: 'PRJ-61', previous_rank: 2, rank: 2 },
      { project: 'PRJ-63', previous_rank: 4, rank: 4 },
    ]);
    const ranked = await prepare([kept.page_url.split('#simulation=')[1]], {
      screenLanguage: 'fr', roadmapRankRefs: ['PRJ-61', 'PRJ-63'],
    });
    assert.equal(ranked.changes.ranks.to, '2. PRJ-61 · 4. PRJ-63');
    assert.equal(ranked.changes.ranks.label, 'Rangs des projets');
    await previews.rejectPreview(ctx, ranked.preview_id);
    const adjacent = await simulate({ project: 'PRJ-61', immediately_before_project: 'PRJ-63' });
    assert.equal(adjacent.order_changed, true);
    assert.deepEqual(adjacent.positions.map((p: any) => p.rank), [3, 4]);
    const moved = await simulate({ project: 'PRJ-63', before_project: 'PRJ-61' });
    assert.deepEqual(moved.positions.map((p: any) => p.rank), [2, 3]);
    const resumed = await proposal({ resume: moved.page_url.split('#simulation=')[1] });
    assert.deepEqual(resumed.projects.map(p => p.ref), ['PRJ-64', 'PRJ-63', 'PRJ-61', 'PRJ-62']);

    const p = await proposal({ settings: { maxParallel: 1, allowPause: false }, rank: [s.projects.b, s.projects.a] });
    const resume = p.resumeToken!;
    assert.ok(resume);
    await assert.rejects(prepare([]));
    await assert.rejects(prepare([resume, resume]));
    await assert.rejects(prepare([resume], { surface: 'mcp', authMethod: 'api_key' }));
    await assert.rejects(prepare([resume], { userId: s.users.planningOnlyAdmin }));
    await assert.rejects(prepare([resume], { userId: s.users.admin2 }));
    const trial = await proposal({ trialDeadline: { projectId: s.projects.b, date: p.weekZero } });
    await assert.rejects(prepare([trial.resumeToken!]), /trial deadlines/);
    const toReject = await prepare([resume]);
    const rejected = await previews.rejectPreview({ ...ctx, screenLanguage: 'fr' }, toReject.preview_id);
    assert.equal(rejected.status, 'rejected');
    assert.equal(rejected.target.page_url, undefined);
    assert.match(rejected.summary, /^Proposition rejetée.*Aucune version.*dates des projets restent inchangées/);
    assert.deepEqual(await versions(runner, s.tenantId), []);
    assert.equal((await previews.executePreview(ctx, toReject.preview_id)).status, 'rejected');
    const card = await prepare([resume]);
    assert.equal(card.target.page_url, '/portfolio/planning?view=board#simulation=' + resume);
    assert.equal(card.changes.parallel.to, '1');
    assert.equal(card.changes.pauses.to, 'No');
    assert.deepEqual(await versions(runner, s.tenantId), []);
    const alternate = await proposal({ settings: { maxParallel: 2, allowPause: true } });
    const stale = await prepare([alternate.resumeToken!]);
    assert.notEqual(stale.preview_id, card.preview_id);
    const other = await registry.execute(ctx, 'validate_roadmap', { source: 'new_proposal' });
    await runner.query('SAVEPOINT kad_access');
    await runner.query("UPDATE role_permissions SET level = 'reader' WHERE tenant_id = $1 AND resource = 'portfolio_projects'", [s.tenantId]);
    const denied = await previews.executePreview(ctx, other.preview_id);
    assert.equal(denied.status, 'failed');
    assert.deepEqual(await versions(runner, s.tenantId), []);
    await runner.query('ROLLBACK TO SAVEPOINT kad_access');
    const result = await previews.executePreview(ctx, card.preview_id);
    assert.equal(result.status, 'executed', result.error_message ?? result.summary);
    assert.equal(result.target.page_url, undefined);
    assert.match(result.summary, /^Roadmap saved/);
    const failed = await previews.executePreview({ ...ctx, screenLanguage: 'fr' }, stale.preview_id);
    assert.equal(failed.status, 'failed');
    assert.match(failed.error_message!, /^Cette simulation n’est plus valide/);
    assert.equal(failed.error_is_technical, false);
    assert.match(denied.summary, /could not be saved/);
    const saved = await versions(runner, s.tenantId);
    assert.equal(saved[1].max_parallel, 1);
    assert.equal((await previews.executePreview(ctx, card.preview_id)).status, 'executed');
    assert.equal((await previews.executePreview(ctx, other.preview_id)).status, 'failed');
    assert.deepEqual(await versions(runner, s.tenantId), saved);
    const [audit] = await runner.query(`SELECT source, source_ref FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'portfolio_roadmap_versions' AND record_id = $2`, [s.tenantId, saved[1].id]);
    assert.deepEqual(audit, { source: 'ai_chat', source_ref: card.preview_id });
  } finally {
    policy.assertSurfaceAccess = surface;
    await runner.query('ROLLBACK TO SAVEPOINT kad_approval');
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
      await testKad(harness, runner, s);
      await testRequest(harness, runner, s);
      await testValidateAndReopen(harness, runner, s);
      await testConflicts(harness, runner, s);
      await testRemovedProjects(harness, runner, s);
      await testDates(harness, runner, s);
      await testProjectGone(harness, runner, s);
      await testFrozen(harness, runner, s);
      await testRights(harness, runner, s);
      await testOtherTenant(harness, runner, s, other);
    } finally {
      await runner.rollbackTransaction();
      await runner.release();
    }
  } finally {
    await harness.app.close();
  }
  console.log('planning-roadmap-versions.integration.spec: ok');
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
