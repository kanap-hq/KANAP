import { BadRequestException, NotFoundException } from '@nestjs/common';
import { requestParticipantCondition, resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { moduleRightRequired } from '../../auth/module-right-required';
import { hasLevel } from '../../common/relations/relations-access';
import { computeAutoAllocations } from '../utils/allocation-utils';
import { RequestRef, type RoadmapExploration } from '../dto/planning-roadmap.dto';
import type { PlanningProject } from './portfolio-planning-prepare';
import { assertCanReadRoadmap } from './portfolio-planning-access';
import type { RoadmapReader } from './portfolio-planning-reading';
import { requestEffort, requestProjectDependencies } from './request-conversion';

/** Read just the inputs a conversion would carry over. A report reader still needs access to this request. */
async function requestSource(reader: RoadmapReader, ref: string) {
  const { manager, tenantId, userId, access } = reader;
  if (!hasLevel(access, 'portfolio_requests', 'reader')) {
    throw moduleRightRequired('portfolio_requests', 'reader', 'You cannot read requests.');
  }
  const scope = await resolveBusinessContributorScopeForUser({ manager, tenantId, userId, isAdmin: access.isAdmin }, 'portfolio_requests');
  const [request] = await manager.query(
    `SELECT r.id, r.name, r.it_lead_id, r.business_lead_id, r.criteria_values,
            CASE WHEN r.priority_override THEN r.override_value ELSE r.priority_score END AS score,
            to_char(r.target_delivery_date, 'YYYY-MM-DD') AS target
     FROM portfolio_requests r
     WHERE r.tenant_id = $1 AND r.item_number = $2 AND r.status NOT IN ('converted', 'rejected')
       ${scope ? 'AND ' + requestParticipantCondition('r', '$3') : ''}`,
    [tenantId, Number(ref.slice(4)), ...(scope ? [scope.userId] : [])],
  );
  if (!request) throw new NotFoundException({ code: 'roadmap_request_unavailable', message: 'This request is unavailable for simulation.' });
  const result = await requestEffort(manager, tenantId, request.criteria_values ?? {});
  const members: Array<{ user_id: string; role: string }> = await manager.query(
    'SELECT user_id, role FROM portfolio_request_team WHERE tenant_id = $1 AND request_id = $2',
    [tenantId, request.id],
  );
  const side = (leadId: string | null, role: string) => ({
    leadId, memberIds: members.filter((m) => m.role === role).map((m) => m.user_id), shares: null,
  });
  return { request, result, it: side(request.it_lead_id, 'it_team'), business: side(request.business_lead_id, 'business_team') };
}

type Source = Awaited<ReturnType<typeof requestSource>>;

function teamIds(source: Source) {
  return [...new Set([source.it, source.business].flatMap((side) =>
    side.leadId ? [side.leadId, ...side.memberIds] : side.memberIds))];
}

/** No planning calculation until the reader confirms. Only the request team can be absent from the card list. */
export async function requestDraft(reader: RoadmapReader, ref: string) {
  assertCanReadRoadmap(reader.access);
  const parsed = RequestRef.safeParse(ref);
  if (!parsed.success) throw new BadRequestException('Invalid request reference');
  const source = await requestSource(reader, parsed.data);
  const { request, result } = source;
  const draft = { ref, name: request.name as string, ...result };
  if (!hasLevel(reader.access, 'portfolio_reports', 'reader')) return draft;
  const users: Array<{ id: string; first_name: string | null; last_name: string | null; availability: number | null }> =
    await reader.manager.query(
      `SELECT u.id, u.first_name, u.last_name, c.project_availability AS availability
       FROM users u LEFT JOIN portfolio_team_member_configs c ON c.tenant_id = u.tenant_id AND c.user_id = u.id
       WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[])`, [reader.tenantId, teamIds(source)]);
  const names = new Map(users.map((u) => [u.id, u]));
  const person = (id: string) => names.get(id) ?? { id };
  function allocation({ leadId, memberIds }: Source['it']) {
    return computeAutoAllocations(leadId ? person(leadId) : null, memberIds.map(person)).map(({ user_id, allocation_pct }) => {
      const row = names.get(user_id);
      return {
        personId: user_id, pct: allocation_pct, lead: user_id === leadId,
        firstName: row?.first_name ?? null, lastName: row?.last_name ?? null,
        availability: row?.availability == null ? null : Number(row.availability),
      };
    });
  }
  return { ...draft, it: allocation(source.it), business: allocation(source.business) };
}

export async function simulateRequest(reader: RoadmapReader, input: NonNullable<RoadmapExploration['request']>) {
  const source = await requestSource(reader, input.ref);
  const { request, result } = source;
  const { manager, tenantId } = reader;
  if (input.it || input.business) {
    if (!hasLevel(reader.access, 'portfolio_reports', 'reader')) {
      throw moduleRightRequired('portfolio_reports', 'reader', 'You cannot allocate individual effort.');
    }
    const original = new Set(teamIds(source));
    const added = new Set([...(input.it ?? []), ...(input.business ?? [])].map((s) => s.personId).filter((id) => !original.has(id)));
    if (added.size) {
      const rows = await manager.query(
        `SELECT DISTINCT user_id FROM portfolio_team_member_configs WHERE tenant_id = $1 AND user_id = ANY($2::uuid[])`,
        [tenantId, [...added]]);
      if (rows.length !== added.size) throw new BadRequestException('Unavailable contributor');
    }
  }
  const override = (key: 'it' | 'business') => input[key]
    ? { leadId: null, memberIds: [], shares: input[key] }
    : source[key];
  const unreadable = result.unreadable.filter((side) => (side === 'it' ? input.effortIt : input.effortBusiness) == null);
  const effortIt = input.effortIt ?? result.effortIt;
  const effortBusiness = input.effortBusiness ?? result.effortBusiness;
  const dependencies = await requestProjectDependencies(manager, tenantId, request.id);
  const project: PlanningProject = {
    // At equal score the project would receive the next item number, after all existing projects.
    id: input.ref, itemNumber: Number.MAX_SAFE_INTEGER, status: 'waiting_list', progress: 0,
    score: request.score == null ? null : Number(request.score),
    mode: 'collaborative', plannedStart: null, plannedEnd: null, actualStart: null, deadline: null, notBefore: null,
    it: override('it'), business: override('business'),
    // An unreadable band must be corrected before showing a date based on a partial estimate.
    effortIt: unreadable.length ? null : effortIt,
    effortBusiness: unreadable.length ? null : effortBusiness,
    blockers: dependencies.filter((d) => d.dependency_type === 'blocks').map((d) => d.project_id),
  };
  return {
    project,
    details: { ref: input.ref, name: request.name as string, targetDeliveryDate: request.target as string | null, effortIt, effortBusiness, unreadable },
  };
}
