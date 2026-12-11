/**
 * Proposing and validating the roadmap (planning rules, section 8). Both start from the roadmap in
 * force and an exploration (an order, the three settings, projects left out) and run the one
 * calculation with the starts freed (`propose`).
 *
 * - Proposing reads: the rights and the mask of the opening (`openRoadmap`), applied by the same
 *   steps. A person outside some projects orders only those she reads; the others keep the place
 *   the starting order gives them among hers.
 */
import { BadRequestException } from '@nestjs/common';
import type { ZodTypeAny, z } from 'zod';
import { resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { normalizeReportTimeZone } from '../../common/report-period';
import { hasLevel } from '../../common/relations/relations-access';
import { idsInScope } from '../portfolio-linked-reads';
import { PlanningRoadmapResponse, RoadmapExploration, RoadmapExplorationSchema } from '../dto/planning-roadmap.dto';
import { todayIn } from './portfolio-flow-report.service';
import { computeRoadmap } from './portfolio-planning-roadmap';
import type { PlanningData } from './portfolio-planning-present';
import { presentRoadmap } from './portfolio-planning-present';
import { RoadmapInForce, RoadmapReader, assertCanReadRoadmap, loadPlanningData, readRoadmapInForce } from './portfolio-planning-reading';

/** The body, parsed and bounded; a 400 that says what is wrong otherwise. */
export function parseRoadmapBody<S extends ZodTypeAny>(schema: S, body: unknown): z.output<S> {
  const parsed = schema.safeParse(body ?? {});
  if (!parsed.success) {
    throw new BadRequestException(parsed.error.issues.slice(0, 5).map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '));
  }
  return parsed.data;
}

/**
 * The input of the calculation for an exploration over the roadmap in force: its order or the one
 * in force, its settings over those in force, its projects left out. `readable`, when the person
 * reads only some projects, limits the order and the projects left out to those (an id she does
 * not read moves nothing).
 */
export function applyExploration(data: PlanningData, inForce: RoadmapInForce, exploration: RoadmapExploration, readable: Set<string> | null): PlanningData {
  const allowed = (id: string) => !readable || readable.has(id);
  const left = new Set((exploration.excludedProjectIds ?? []).filter(allowed));
  return {
    ...data,
    input: {
      ...data.input,
      projects: data.input.projects.filter((p) => !left.has(p.id)),
      settings: { ...inForce.settings, ...exploration.settings },
      keptRank: exploration.rank ? exploration.rank.filter(allowed) : inForce.keptRank,
    },
  };
}

/** The roadmap proposed for one person: the rights and the mask of the opening, the starts freed. */
export async function proposeRoadmap(reader: RoadmapReader, body: unknown): Promise<PlanningRoadmapResponse> {
  assertCanReadRoadmap(reader.access);
  const exploration = parseRoadmapBody(RoadmapExplorationSchema, body);
  const scope = await resolveBusinessContributorScopeForUser(
    { manager: reader.manager, userId: reader.userId, tenantId: reader.tenantId, isAdmin: reader.access.isAdmin },
    'portfolio_projects',
    'reader',
  );
  const today = todayIn(normalizeReportTimeZone(reader.tz));
  const inForce = await readRoadmapInForce(reader);
  const loaded = await loadPlanningData(reader, today, inForce);
  const readableProjectIds = await idsInScope(reader.manager, 'projects', loaded.input.projects.map((p) => p.id), scope);
  const data = applyExploration(loaded, inForce, exploration, scope ? readableProjectIds : null);
  return presentRoadmap(computeRoadmap(data.input, 'propose'), data, {
    readableProjectIds,
    readsPersons: hasLevel(reader.access, 'portfolio_reports', 'reader'),
  });
}
