/**
 * The roadmap on opening, read for one person: load the input of the calculation, compute, then
 * mask and shape (`presentRoadmap`). Three steps, each callable alone, so that proposing and
 * validating reuse them. The page, the assistant and the MCP server call `openRoadmap` with the
 * person's rights; it never sees the HTTP request.
 *
 * Rights, checked by `openRoadmap` itself: reading the roadmap needs the planning and the projects. A
 * project outside a Business Contributor's participation stays in the calculation with its bars
 * and its load, without its name, reference or id. Without the portfolio reports, persons are put
 * together by team.
 */
import { EntityManager } from 'typeorm';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { moduleRightRequired } from '../../auth/module-right-required';
import { normalizeReportTimeZone } from '../../common/report-period';
import { hasLevel } from '../../common/relations/relations-access';
import type { TenantRequest } from '../../common/decorators/tenant.decorator';
import { idsInScope } from '../portfolio-linked-reads';
import type { PlanningRoadmapResponse } from '../dto/planning-roadmap.dto';
import type { ServedFirstPart } from './portfolio-planning-calculation';
import type { PlanningInput, PlanningProject, PlanningProjectStatus, PlanningSettings, PlanningShare } from './portfolio-planning-prepare';
import { RoadmapResult, computeRoadmap } from './portfolio-planning-roadmap';
import { PlanningData, presentRoadmap } from './portfolio-planning-present';
import { todayIn } from './portfolio-flow-report.service';

export type RoadmapAccess = Pick<TenantRequest, 'isAdmin' | 'permissions'>;

/** Who reads: her rights and her id decide what she sees (the service checks both itself). */
export interface RoadmapReader {
  tenantId: string;
  manager: EntityManager;
  userId: string;
  access: RoadmapAccess;
  /** The person's time zone: today is the day there. */
  tz: string | undefined;
}

/** The order, the settings and the parts served first that a roadmap in force keeps. */
export interface RoadmapInForce {
  settings: PlanningSettings;
  keptRank: string[] | null;
  servedFirstInForce: ServedFirstPart[] | null;
}

/** No roadmap validated yet: the starting order and the default settings. */
export const NO_ROADMAP_IN_FORCE: RoadmapInForce = {
  settings: { maxParallel: 2, countBusinessEffort: false, allowPause: true },
  keptRank: null,
  servedFirstInForce: null,
};

/** The statuses the roadmap reads: those computed, and on hold (listed, and a blocker that never finishes). */
const READ_STATUSES: PlanningProjectStatus[] = ['waiting_list', 'planned', 'in_progress', 'in_testing', 'on_hold'];

/** Reading the roadmap needs the planning and the projects; the refusal names the right missing. */
export function assertCanReadRoadmap(access: RoadmapAccess): void {
  if (!hasLevel(access, 'portfolio_planning', 'reader')) {
    throw moduleRightRequired('portfolio_planning', 'reader', 'You cannot read the roadmap.');
  }
  if (!hasLevel(access, 'portfolio_projects', 'reader')) {
    throw moduleRightRequired('portfolio_projects', 'reader', 'You cannot read projects.');
  }
}

const num = (v: unknown): number | null => (v == null || v === '' ? null : Number(v));

/** Step 1: the input of the calculation, read in a few batched queries, and the names the response needs. */
export async function loadPlanningData(
  db: { tenantId: string; manager: EntityManager },
  today: string,
  inForce: RoadmapInForce,
): Promise<PlanningData> {
  const { tenantId, manager } = db;
  // Dates leave SQL as text: a `date` read by the driver lands on the day before outside UTC.
  const projectRows: Array<Record<string, any>> = await manager.query(
    `SELECT p.id, p.item_number, p.name, p.status, p.scheduling_mode, p.priority_score, p.execution_progress,
            p.estimated_effort_it, p.estimated_effort_business,
            p.it_effort_allocation_mode, p.business_effort_allocation_mode, p.it_lead_id, p.business_lead_id,
            to_char(p.planned_start, 'YYYY-MM-DD') AS planned_start,
            to_char(p.planned_end, 'YYYY-MM-DD') AS planned_end,
            to_char(p.actual_start, 'YYYY-MM-DD') AS actual_start
     FROM portfolio_projects p
     WHERE p.tenant_id = $1 AND p.status = ANY($2::text[])
     ORDER BY p.item_number ASC`,
    [tenantId, READ_STATUSES],
  );
  const ids = projectRows.map((r) => r.id as string);

  type Rows = Array<Record<string, any>>;
  const byProject = async (sql: string): Promise<Rows> => (ids.length ? manager.query(sql, [tenantId, ids]) : []);
  // A blocker done or cancelled holds nothing back: only blockers among the projects read are kept.
  const dependencyRows = await byProject(
    `SELECT d.project_id, d.depends_on_project_id
     FROM portfolio_project_dependencies d
     WHERE d.tenant_id = $1 AND d.dependency_type = 'blocks'
       AND d.project_id = ANY($2::uuid[]) AND d.depends_on_project_id = ANY($2::uuid[])
     ORDER BY d.project_id, d.depends_on_project_id`,
  );
  const teamRows = await byProject(
    `SELECT pt.project_id, pt.user_id, pt.role
     FROM portfolio_project_team pt
     WHERE pt.tenant_id = $1 AND pt.project_id = ANY($2::uuid[])`,
  );
  const shareRows = await byProject(
    `SELECT a.project_id, a.user_id, a.effort_type, a.allocation_pct
     FROM portfolio_project_effort_allocations a
     WHERE a.tenant_id = $1 AND a.project_id = ANY($2::uuid[])`,
  );
  const cardRows: Rows = await manager.query(
    `SELECT tmc.user_id, tmc.team_id, tmc.project_availability, tmc.item_number
     FROM portfolio_team_member_configs tmc
     WHERE tmc.tenant_id = $1`,
    [tenantId],
  );
  const teams: Rows = await manager.query(
    `SELECT t.id, t.name FROM portfolio_teams t WHERE t.tenant_id = $1 ORDER BY t.display_order, t.name, t.id`,
    [tenantId],
  );

  const blockersOf = new Map<string, string[]>();
  for (const d of dependencyRows) blockersOf.set(d.project_id, [...(blockersOf.get(d.project_id) ?? []), d.depends_on_project_id]);
  const membersOf = new Map<string, string[]>();
  for (const t of teamRows) {
    const side = t.role === 'it_team' ? 'it' : t.role === 'business_team' ? 'business' : null;
    if (!side) continue;
    const key = `${t.project_id}:${side}`;
    membersOf.set(key, [...(membersOf.get(key) ?? []), t.user_id]);
  }
  const sharesOf = new Map<string, PlanningShare[]>();
  for (const a of shareRows) {
    const key = `${a.project_id}:${a.effort_type === 'business' ? 'business' : 'it'}`;
    sharesOf.set(key, [...(sharesOf.get(key) ?? []), { personId: a.user_id, pct: Number(a.allocation_pct) }]);
  }

  const projectNames: Record<string, string> = {};
  const projects: PlanningProject[] = projectRows.map((r) => {
    projectNames[r.id] = r.name;
    // The Effort tab's rule: in auto mode the stored shares are ignored; in manual mode they are the shares.
    const side = (name: 'it' | 'business', leadId: string | null, mode: string) => ({
      leadId: leadId ?? null,
      memberIds: membersOf.get(`${r.id}:${name}`) ?? [],
      shares: mode === 'manual' ? (sharesOf.get(`${r.id}:${name}`) ?? []) : null,
    });
    return {
      id: r.id,
      itemNumber: Number(r.item_number),
      status: r.status,
      effortIt: num(r.estimated_effort_it),
      effortBusiness: num(r.estimated_effort_business),
      progress: num(r.execution_progress),
      score: num(r.priority_score),
      plannedStart: r.planned_start ?? null,
      plannedEnd: r.planned_end ?? null,
      actualStart: r.actual_start ?? null,
      mode: r.scheduling_mode,
      it: side('it', r.it_lead_id, r.it_effort_allocation_mode),
      business: side('business', r.business_lead_id, r.business_effort_allocation_mode),
      blockers: blockersOf.get(r.id) ?? [],
      notBefore: null,
      deadline: null,
    };
  });

  // Every person with a card, and every person named on a project read (without a card: no availability).
  const cards: PlanningData['cards'] = {};
  for (const c of cardRows) cards[c.user_id] = { ref: Number(c.item_number), teamId: c.team_id ?? null, availability: Number(c.project_availability) };
  const personIds = new Set<string>(Object.keys(cards));
  for (const p of projects) {
    for (const s of [p.it, p.business]) {
      if (s.leadId) personIds.add(s.leadId);
      s.memberIds.forEach((id) => personIds.add(id));
      (s.shares ?? []).forEach((x) => personIds.add(x.personId));
    }
  }
  const userRows: Array<Record<string, any>> = personIds.size
    ? await manager.query(
      `SELECT u.id, u.first_name, u.last_name FROM users u WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[])`,
      [tenantId, [...personIds]],
    )
    : [];
  const userById = new Map(userRows.map((u) => [u.id as string, u]));

  const input: PlanningInput = {
    today,
    people: [...personIds].map((id) => ({
      id,
      firstName: userById.get(id)?.first_name ?? null,
      lastName: userById.get(id)?.last_name ?? null,
      availabilityDaysPerMonth: cards[id] ? cards[id].availability : null,
    })),
    projects,
    settings: inForce.settings,
    keptRank: inForce.keptRank,
    servedFirstInForce: inForce.servedFirstInForce,
  };
  return { input, projectNames, cards, teams: teams.map((t) => ({ id: t.id, name: t.name })) };
}

/** Step 2: the calculation on opening (the starts in force are kept). */
export function computeOpeningRoadmap(data: PlanningData): RoadmapResult {
  return computeRoadmap(data.input, 'open');
}

/**
 * The roadmap on opening for one person: her rights checked, her participation scope resolved
 * (a Business Contributor reads the projects she takes part in), then load, compute, mask and shape.
 */
export async function openRoadmap(reader: RoadmapReader): Promise<PlanningRoadmapResponse> {
  assertCanReadRoadmap(reader.access);
  const scope = await resolveBusinessContributorScopeForUser(
    { manager: reader.manager, userId: reader.userId, tenantId: reader.tenantId, isAdmin: reader.access.isAdmin },
    'portfolio_projects',
    'reader',
  );
  const today = todayIn(normalizeReportTimeZone(reader.tz));
  const data = await loadPlanningData(reader, today, NO_ROADMAP_IN_FORCE);
  const result = computeOpeningRoadmap(data);
  const readableProjectIds = await idsInScope(reader.manager, 'projects', data.input.projects.map((p) => p.id), scope);
  return presentRoadmap(result, data, {
    readableProjectIds,
    readsPersons: hasLevel(reader.access, 'portfolio_reports', 'reader'),
  });
}
