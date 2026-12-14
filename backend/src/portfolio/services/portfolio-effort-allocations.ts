import { NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { PortfolioProject } from '../portfolio-project.entity';
import { computeAutoAllocations, dayWeights } from '../utils/allocation-utils';

/**
 * The effort allocations of a project (the Effort tab's), on `mg` (the request's manager: its tenant
 * and data scope apply). In auto mode, computed from the lead and the team; in manual mode, the
 * stored allocations with orphan detection.
 *
 * A file of its own, without any service of the projects: the cost calculation reads it
 * (`portfolio-time-costs.service.ts`), and the status writes of the projects call the cost
 * calculation to freeze a budget, so it must not import them back.
 */
export async function readEffortAllocations(mg: EntityManager, projectId: string, effortType: 'it' | 'business') {
  const project = await mg.getRepository(PortfolioProject).findOne({ where: { id: projectId } });
  if (!project) throw new NotFoundException('Project not found');

  const mode = effortType === 'it'
    ? project.it_effort_allocation_mode
    : project.business_effort_allocation_mode;

  const estimatedEffort = effortType === 'it'
    ? project.estimated_effort_it
    : project.estimated_effort_business;

  // Get eligible users: lead + team members (deduplicated)
  const leadId = effortType === 'it' ? project.it_lead_id : project.business_lead_id;
  const teamRole = effortType === 'it' ? 'it_team' : 'business_team';

  const teamMembers = await mg.query(
    `SELECT pt.user_id, u.email, u.first_name, u.last_name
     FROM portfolio_project_team pt
     JOIN users u ON u.id = pt.user_id
     WHERE pt.project_id = $1 AND pt.role = $2`,
    [projectId, teamRole]
  );

  // Build eligible users map (lead + team, deduplicated)
  const eligibleUsers = new Map<string, { id: string; email: string; first_name: string; last_name: string }>();
  let leadUser: { id: string; email: string; first_name: string; last_name: string } | null = null;

  // Add lead if it exists and is a valid user
  if (leadId) {
    const leadData = await mg.query(
      `SELECT id, email, first_name, last_name FROM users WHERE id = $1`,
      [leadId]
    );
    if (leadData.length > 0) {
      leadUser = {
        id: leadData[0].id,
        email: leadData[0].email,
        first_name: leadData[0].first_name,
        last_name: leadData[0].last_name,
      };
      eligibleUsers.set(leadId, leadUser);
    }
  }

  // Add team members
  const teamContributors: Array<{ id: string; email: string; first_name: string; last_name: string }> = [];
  for (const member of teamMembers) {
    if (!eligibleUsers.has(member.user_id)) {
      eligibleUsers.set(member.user_id, {
        id: member.user_id,
        email: member.email,
        first_name: member.first_name,
        last_name: member.last_name,
      });
    }
    teamContributors.push({
      id: member.user_id,
      email: member.email,
      first_name: member.first_name,
      last_name: member.last_name,
    });
  }

  if (mode === 'auto') {
    const autoAllocations = computeAutoAllocations(
      leadUser,
      teamContributors,
    );
    const allocations = autoAllocations.map((allocation) => {
      const user = eligibleUsers.get(allocation.user_id) ?? {
        id: allocation.user_id,
        email: '',
        first_name: '',
        last_name: '',
      };
      return {
        user_id: allocation.user_id,
        email: user.email,
        first_name: user.first_name,
        last_name: user.last_name,
        allocation_pct: allocation.allocation_pct,
        is_lead: allocation.user_id === leadId,
      };
    });
    return {
      mode: 'auto',
      allocations,
      total_pct: allocations.reduce((sum, a) => sum + a.allocation_pct, 0),
      estimated_effort: estimatedEffort ?? 0,
    };
  }

  // Manual mode - get stored allocations
  const storedAllocations = await mg.query(
    `SELECT ea.user_id, ea.allocation_pct, ea.allocation_days::float8, u.email, u.first_name, u.last_name
     FROM portfolio_project_effort_allocations ea
     JOIN users u ON u.tenant_id = ea.tenant_id AND u.id = ea.user_id
     WHERE ea.tenant_id = app_current_tenant() AND ea.project_id = $1 AND ea.effort_type = $2`,
    [projectId, effortType]
  );

  const days = dayWeights(storedAllocations, Number(estimatedEffort ?? 0));
  // Mark orphaned users (in stored but no longer eligible)
  const allocations = storedAllocations.map((a: any) => ({
    user_id: a.user_id,
    email: a.email,
    first_name: a.first_name,
    last_name: a.last_name,
    allocation_pct: a.allocation_pct,
    allocation_days: days(a.allocation_days),
    is_lead: a.user_id === leadId,
    is_orphaned: !eligibleUsers.has(a.user_id),
  }));

  return {
    mode: 'manual',
    allocations,
    total_pct: allocations.reduce((sum: number, a: any) => sum + a.allocation_pct, 0),
    estimated_effort: estimatedEffort ?? 0,
  };
}

/** Replace one team's shares in the caller's transaction, after locking its project. */
export async function replaceEffortAllocations(
  manager: EntityManager, projectId: string, type: 'it' | 'business',
  allocations: { user_id: string; allocation_pct: number; allocation_days?: number }[],
) {
  await manager.query(
    `DELETE FROM portfolio_project_effort_allocations
      WHERE tenant_id = app_current_tenant() AND project_id = $1 AND effort_type = $2`, [projectId, type],
  );
  if (allocations.length) await manager.query(
    `INSERT INTO portfolio_project_effort_allocations (tenant_id, project_id, user_id, effort_type, allocation_pct, allocation_days)
     SELECT app_current_tenant(), $1, a.user_id, $2, a.allocation_pct, a.allocation_days
       FROM jsonb_to_recordset($3::jsonb) a(user_id uuid, allocation_pct int, allocation_days numeric)`,
    [projectId, type, JSON.stringify(allocations)],
  );
}
