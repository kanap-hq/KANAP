import { NotFoundException } from '@nestjs/common';
import { requestParticipantCondition, resolveBusinessContributorScopeForUser } from '../../auth/business-contributor-scope';
import { moduleRightRequired } from '../../auth/module-right-required';
import { hasLevel } from '../../common/relations/relations-access';
import type { RoadmapExploration } from '../dto/planning-roadmap.dto';
import type { PlanningProject } from './portfolio-planning-prepare';
import type { RoadmapReader } from './portfolio-planning-reading';
import { requestEffort, requestProjectDependencies } from './request-conversion';

/** Read just the inputs a conversion would carry over. A report reader still needs access to this request. */
export async function simulateRequest(reader: RoadmapReader, input: NonNullable<RoadmapExploration['request']>) {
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
    [tenantId, Number(input.ref.slice(4)), ...(scope ? [scope.userId] : [])],
  );
  if (!request) throw new NotFoundException({ code: 'roadmap_request_unavailable', message: 'This request is unavailable for simulation.' });
  const result = await requestEffort(manager, tenantId, request.criteria_values ?? {});
  const unreadable = result.unreadable.filter((side) => (side === 'it' ? input.effortIt : input.effortBusiness) == null);
  const effortIt = input.effortIt ?? result.effortIt;
  const effortBusiness = input.effortBusiness ?? result.effortBusiness;
  const members: Array<{ user_id: string; role: string }> = await manager.query(
    'SELECT user_id, role FROM portfolio_request_team WHERE tenant_id = $1 AND request_id = $2',
    [tenantId, request.id],
  );
  const side = (leadId: string | null, role: string) => ({
    leadId, memberIds: members.filter((m) => m.role === role).map((m) => m.user_id), shares: null,
  });
  const dependencies = await requestProjectDependencies(manager, tenantId, request.id);
  const project: PlanningProject = {
    // At equal score the project would receive the next item number, after all existing projects.
    id: input.ref, itemNumber: Number.MAX_SAFE_INTEGER, status: 'waiting_list', progress: 0,
    score: request.score == null ? null : Number(request.score),
    mode: 'collaborative', plannedStart: null, plannedEnd: null, actualStart: null, deadline: null, notBefore: null,
    it: side(request.it_lead_id, 'it_team'), business: side(request.business_lead_id, 'business_team'),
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
