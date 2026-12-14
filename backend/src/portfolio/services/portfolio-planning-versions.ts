/**
 * Proposing and validating the roadmap (planning rules, section 8). Both start from the roadmap in
 * force and an exploration (an order, the three settings, projects left out) and run the one
 * calculation with the starts freed (`propose`).
 *
 * - Proposing reads: the rights and the mask of the opening (`openRoadmap`), applied by the same
 *   steps. A person outside some projects orders only those she reads, within the places they hold
 *   in the order of the opening; nothing else moves.
 * - Validating writes, in the request's transaction, under a lock of the workspace: it refuses when
 *   another version was validated since the proposal (409 `roadmap_version_moved`) or when the
 *   calculation no longer gives the proposal (409 `roadmap_changed`, naming the projects); keeps the
 *   state before as version 0 at the first validation; keeps the new version (order, settings, parts
 *   served first, dates); writes the dates through the project's own update (history, activity, no
 *   e-mail: neither a status nor a lead is in the body); then reopens the roadmap.
 */
import { assertProjectScheduleDates } from '../project-schedule-rules';
import { fingerprint, readSimulation, sealSimulation, unavailableSimulation } from './portfolio-planning-resume';
import { BadRequestException, ConflictException } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { normalizeReportTimeZone } from '../../common/report-period';
import { moduleRightRequired } from '../../auth/module-right-required';
import type { AuditService } from '../../audit/audit.service';
import { hasLevel } from '../../common/relations/relations-access';
import { PlanningRoadmapResponse, RoadmapExploration, RoadmapExplorationSchema, RoadmapValidateSchema } from '../dto/planning-roadmap.dto';
import { todayIn } from './portfolio-flow-report.service';
import { PlanningInput, PlanningProject, PlanningSettings, isStarted, preparePlanning, rankProjects } from './portfolio-planning-prepare';
import { ServedFirstPart, mondayOf } from './portfolio-planning-calculation';
import { RoadmapProject, computeRoadmap } from './portfolio-planning-roadmap';
import type { PortfolioProjectsCrudService } from './portfolio-projects-crud.service';
import type { PlanningData } from './portfolio-planning-present';
import { presentRoadmap } from './portfolio-planning-present';
import {
  NO_ROADMAP_IN_FORCE,
  READ_STATUSES,
  RoadmapInForce,
  RoadmapReader,
  assertCanReadRoadmap,
  loadPlanningData,
  openRoadmap,
  readRoadmapInForce,
  readableRoadmapProjects,
} from './portfolio-planning-reading';

/** The body, parsed and bounded; a 400 that says what is wrong otherwise. */
export function parseRoadmapBody<S extends ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new BadRequestException(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  }
  return parsed.data;
}

/**
 * The order sent by a person who reads only some projects. The base is the order the opening gives
 * the projects (the order in force, rule 3.3 for the new ones, the projects not computed at the
 * place it names them); the projects she orders take the places they hold there, in her order, and
 * nothing else moves. An order that changes nothing gives the roadmap with no order sent.
 */
function readerRank(input: PlanningInput, sent: string[], readable: Set<string>): string[] {
  const order = preparePlanning(input).items.map((item) => item.id);
  const computed = new Set(order);
  const base = versionOrder(order, input.projects.filter((p) => !computed.has(p.id)).map((p) => p.id), [input.keptRank]);
  const mine = [...new Set(sent)].filter((id) => readable.has(id) && base.includes(id));
  const moved = new Set(mine);
  let next = 0;
  return base.map((id) => (moved.has(id) ? mine[next++] : id));
}

/**
 * The input of the calculation for an exploration over the roadmap in force: its order or the one
 * in force, its settings over those in force, its projects left out. `readable`, when the person
 * reads only some projects, limits the order and the projects left out to those (an id she does
 * not read moves nothing; see `readerRank`).
 */
export function applyExploration(data: PlanningData, inForce: RoadmapInForce, exploration: RoadmapExploration, readable: Set<string> | null): PlanningData {
  const allowed = (id: string) => !readable || readable.has(id);
  const left = new Set((exploration.excludedProjectIds ?? []).filter(allowed));
  const input: PlanningInput = {
    ...data.input,
    projects: data.input.projects.filter((p) => !left.has(p.id)),
    settings: { ...inForce.settings, ...exploration.settings },
    keptRank: inForce.keptRank,
  };
  const trial = exploration.trialDeadline;
  if (trial) {
    const project = input.projects.find((p) => p.id === trial.projectId);
    if (!project || !allowed(project.id)) throw unavailableSimulation();
    assertProjectScheduleDates({ not_before: project.notBefore, deadline: trial.date });
    input.projects = input.projects.map((p) => p === project ? { ...p, deadline: trial.date } : p);
  }
  if (exploration.rank) input.keptRank = readable ? readerRank(input, exploration.rank, readable) : exploration.rank;
  return { ...data, input };
}

// Anonymous rows have temporary keys. Compare inside the calculation and expose only totals,
// so a masked project cannot be linked across runs by its position, name or id.
export class RoadmapFinishComparison {
  readonly #before = new Map<string, string>();
  private first = true;
  later = 0;
  earlier = 0;

  include(rows: RoadmapProject[]) {
    for (const { projectId, end } of rows) {
      if (!end) continue;
      if (this.first) this.#before.set(projectId, end);
      else {
        const previous = this.#before.get(projectId);
        if (previous && end > previous) this.later++;
        if (previous && end < previous) this.earlier++;
      }
    }
    this.first = false;
  }
}

/** The roadmap proposed for one person: the rights and the mask of the opening, the starts freed. */
export async function proposeRoadmap(reader: RoadmapReader, body: unknown, withLink = false,
  compare?: RoadmapFinishComparison): Promise<PlanningRoadmapResponse> {
  assertCanReadRoadmap(reader.access);
  const saved = body && typeof body === 'object' && 'resume' in body && Object.keys(body).length === 1
    ? readSimulation(reader, body.resume) : undefined;
  const exploration = saved?.input ?? parseRoadmapBody(RoadmapExplorationSchema, body);
  const today = todayIn(normalizeReportTimeZone(reader.tz));
  const inForce = await readRoadmapInForce(reader);
  const loaded = await loadPlanningData(reader, today, inForce, exploration.request);
  const { simulatedRequest } = loaded;
  const projectIds = loaded.input.projects.map((p) => p.id).filter((id) => id !== simulatedRequest?.ref);
  const readable = await readableRoadmapProjects(reader, projectIds);
  if (simulatedRequest) readable.ids.add(simulatedRequest.ref);
  const data = applyExploration(loaded, inForce, exploration, readable.byParticipation ? readable.ids : null);
  const calculation = computeRoadmap(data.input, 'propose');
  compare?.include(calculation.projects);
  const proposal = presentRoadmap(calculation, data, {
    readableProjectIds: readable.ids,
    readsPersons: hasLevel(reader.access, 'portfolio_reports', 'reader'),
  });
  if (simulatedRequest) proposal.simulatedRequest = simulatedRequest;
  // An excluded project has no row from which the screen could learn that access was lost.
  if (exploration.excludedProjectIds?.length) {
    proposal.excludedProjectIds = [...new Set(exploration.excludedProjectIds.filter((id) => readable.ids.has(id)))];
  }
  if (saved && fingerprint(proposal) !== saved.digest) throw unavailableSimulation();
  if (withLink || saved) {
    // Removed rows have no names to restore. Never carry an unverified rank in a link.
    const allVisible = !exploration.excludedProjectIds?.length && exploration.rank?.every((id) => readable.ids.has(id)) !== false;
    if (saved && !allVisible) throw unavailableSimulation();
    if (withLink && allVisible) proposal.resumeToken = sealSimulation(reader, exploration, proposal);
    if (saved) proposal.resumed = exploration;
  }
  return proposal;
}

/** What validating writes with: the project's own update, and the audit log. */
export interface RoadmapWriters {
  projects: Pick<PortfolioProjectsCrudService, 'update'>;
  audit: Pick<AuditService, 'log'>;
  approval?: { source: 'ai_chat'; sourceRef: string };
}

type VersionRow = { projectId: string; rank: number; start: string | null; end: string | null };

/**
 * What a validation writes for a project, null when it is not scheduled: the start and end
 * calculated; a started project keeps its start, unless it falls after the end calculated.
 */
function writtenDates(r: RoadmapProject, p: PlanningProject): { start: string | null; end: string | null } | null {
  if (!r.validation) return null;
  const { plannedStart, plannedEnd } = r.validation;
  return { start: isStarted(p) && plannedStart && plannedEnd && plannedStart > plannedEnd ? r.start : plannedStart, end: plannedEnd };
}

/**
 * The order a version keeps: the projects computed, in their order, and those read but not computed
 * (on hold, without effort) that the first of `references` names (the order sent, then the one in
 * force), at their place there: just above the first project placed after them. A project no
 * reference names is not kept: when it comes back, it enters as a new project does.
 */
function versionOrder(order: string[], notComputed: string[], references: Array<string[] | null>): string[] {
  const out = [...order];
  let left = notComputed;
  for (const reference of references) {
    const at = new Map((reference ?? []).map((id, i) => [id, i]));
    for (const id of left.filter((x) => at.has(x)).sort((a, b) => at.get(a)! - at.get(b)!)) {
      const next = out.findIndex((x) => at.has(x) && at.get(x)! > at.get(id)!);
      out.splice(next < 0 ? out.length : next, 0, id);
    }
    left = left.filter((x) => !at.has(x));
  }
  return out;
}

/** One version and its projects, in two statements. */
async function insertVersion(
  reader: RoadmapReader,
  number: number,
  settings: PlanningSettings,
  servedFirst: ServedFirstPart[],
  rows: VersionRow[],
): Promise<string> {
  const { tenantId, manager } = reader;
  const [version] = await manager.query(
    `INSERT INTO portfolio_roadmap_versions (tenant_id, number, created_by, max_parallel, allow_pause, count_business_effort, served_first)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)
     RETURNING id`,
    [tenantId, number, reader.userId || null, settings.maxParallel, settings.allowPause, settings.countBusinessEffort, JSON.stringify(servedFirst)],
  );
  if (rows.length) {
    await manager.query(
      `INSERT INTO portfolio_roadmap_version_projects (tenant_id, version_id, project_id, rank, planned_start, planned_end)
       SELECT $1, $2, x.project_id, x.rank, x.planned_start, x.planned_end
       FROM unnest($3::uuid[], $4::int[], $5::date[], $6::date[]) AS x(project_id, rank, planned_start, planned_end)`,
      [tenantId, version.id, rows.map((r) => r.projectId), rows.map((r) => r.rank), rows.map((r) => r.start), rows.map((r) => r.end)],
    );
  }
  return version.id;
}

/**
 * Validates the roadmap proposed. Needs the planning and the projects as a member (the projects of
 * the whole portfolio get their dates: such a person reads them all), checked here as on the route.
 */
export function assertCanValidateRoadmap(writer: RoadmapReader) {
  if (!hasLevel(writer.access, 'portfolio_planning', 'admin')) {
    throw moduleRightRequired('portfolio_planning', 'admin', 'You cannot validate the roadmap.');
  }
  if (!hasLevel(writer.access, 'portfolio_projects', 'member')) {
    throw moduleRightRequired('portfolio_projects', 'member', 'You cannot change the dates of every project.');
  }
}

export async function validateRoadmap(writer: RoadmapReader, body: unknown, writers: RoadmapWriters): Promise<PlanningRoadmapResponse> {
  assertCanValidateRoadmap(writer);
  const validation = parseRoadmapBody(RoadmapValidateSchema, body);
  // Leaving projects out is an exploration only: a version holds the whole portfolio.
  if (validation.excludedProjectIds?.length) {
    throw new BadRequestException({
      code: 'roadmap_validation_with_removed_projects',
      message: 'A roadmap with projects left out cannot be validated. Put them back first.',
    });
  }
  const { tenantId, manager } = writer;

  // One validation at a time in a workspace; the next one reads the version this one wrote.
  await manager.query(`SELECT pg_advisory_xact_lock(hashtext('roadmap-validation:' || $1::text)::bigint)`, [tenantId]);
  const inForce = await readRoadmapInForce(writer);
  const inForceNumber = inForce.version?.number ?? null;
  if (inForceNumber !== validation.basedOnVersion) {
    throw new ConflictException({
      code: 'roadmap_version_moved',
      message: 'Another roadmap was validated after this one was proposed. Propose it again.',
      params: { number: inForceNumber },
    });
  }
  // The dates and statuses read stay as they are until the dates are written.
  await manager.query(
    `SELECT p.id FROM portfolio_projects p WHERE p.tenant_id = $1 AND p.status = ANY($2::text[]) ORDER BY p.id FOR NO KEY UPDATE`,
    [tenantId, READ_STATUSES],
  );

  const today = todayIn(normalizeReportTimeZone(writer.tz));
  // Proposed in another week: every date moves, say so rather than list them all.
  if (mondayOf(today) !== validation.weekZero) {
    throw new ConflictException({
      code: 'roadmap_week_moved',
      message: 'A new week has started since this roadmap was proposed. Propose it again.',
    });
  }
  const loaded = await loadPlanningData(writer, today, inForce);
  const data = applyExploration(loaded, inForce, validation, null);
  const result = computeRoadmap(data.input, 'propose');

  // The proposal seen against the calculation now: the same projects, the same starts and ends.
  const proposed = new Map(validation.proposal.map((p) => [p.projectId, p]));
  const differ: string[] = [];
  for (const r of result.projects) {
    const seen = proposed.get(r.projectId);
    if (!seen || seen.start !== r.start || seen.end !== r.end) differ.push(r.projectId);
    proposed.delete(r.projectId);
  }
  differ.push(...proposed.keys());
  if (differ.length) {
    const refs: Array<{ item_number: number }> = await manager.query(
      `SELECT p.item_number FROM portfolio_projects p WHERE p.tenant_id = $1 AND p.id = ANY($2::uuid[]) ORDER BY p.item_number`,
      [tenantId, differ],
    );
    // Ten projects named at most, with the number of them; a project gone since counts, unnamed.
    const projects = refs.slice(0, 10).map((r) => `PRJ-${r.item_number}`);
    const named = [...projects, ...(differ.length > projects.length ? ['…'] : [])].join(', ');
    throw new ConflictException({
      code: 'roadmap_changed',
      message: `The roadmap changed after it was proposed. Projects changed: ${differ.length} (${named}). Propose it again.`,
      params: { projects: named, total: differ.length },
      projects,
    });
  }

  const byId = new Map(loaded.input.projects.map((p) => [p.id, p]));
  // The first validation keeps the state before: every project read, computed or not (on hold,
  // without effort), in the starting order, with the dates stored now.
  if (inForceNumber == null) {
    const before = rankProjects(loaded.input.projects, null).map((id, i) => ({ projectId: id, rank: i + 1, start: byId.get(id)!.plannedStart, end: byId.get(id)!.plannedEnd }));
    await insertVersion(writer, 0, NO_ROADMAP_IN_FORCE.settings, [], before);
  }
  const number = (inForceNumber ?? 0) + 1;
  const written = new Map(result.projects.map((r) => [r.projectId, writtenDates(r, byId.get(r.projectId)!)]));
  const computed = new Set(result.order);
  const notComputed = loaded.input.projects.filter((p) => !computed.has(p.id)).map((p) => p.id);
  const kept = versionOrder(result.order, notComputed, [validation.rank ?? null, inForce.keptRank]);
  const versionId = await insertVersion(writer, number, data.input.settings, result.validation.servedFirst, kept.map((id, i) => ({
    projectId: id,
    rank: i + 1,
    start: written.get(id)?.start ?? null,
    end: written.get(id)?.end ?? null,
  })));

  // The dates, project by project (`writtenDates`): a project not scheduled keeps its dates; one
  // whose end is unknown gets its start and loses its end (a former end may precede it).
  const audit = { source: writers.approval?.source ?? 'user', sourceRef: `roadmap-version:${versionId}` };
  let changed = 0;
  for (const r of result.projects) {
    const w = written.get(r.projectId);
    if (!w) continue;
    const p = byId.get(r.projectId)!;
    const dates: { planned_start?: string; planned_end?: string | null } = {};
    if (w.start && w.start !== p.plannedStart) dates.planned_start = w.start;
    if (w.end !== p.plannedEnd) dates.planned_end = w.end;
    if (!Object.keys(dates).length) continue;
    await writers.projects.update(r.projectId, dates as any, tenantId, writer.userId || null, { manager, audit });
    changed += 1;
  }
  await writers.audit.log({
    ...writers.approval,
    table: 'portfolio_roadmap_versions',
    recordId: versionId,
    action: 'create',
    after: { number, settings: data.input.settings, projects: kept.length, changed },
    userId: writer.userId || null,
  }, { manager });

  return openRoadmap(writer);
}
