import { BadRequestException, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { EntityManager } from 'typeorm';
import { z } from 'zod';
import { writeAuditLogs } from '../audit/audit.service';
import { projectParticipantCondition, resolveBusinessContributorScopeForUser } from '../auth/business-contributor-scope';
import { moduleRightRequired } from '../auth/module-right-required';
import { readProjectBudgetColumn } from '../budget-columns/budget-columns.util';
import { hasLevel } from '../common/relations/relations-access';
import { normalizeReportTimeZone } from '../common/report-period';
import { readReportingCurrency } from '../currency/currency-settings.service';
import { isLimitedTransaction } from '../data-access/line-write-checks';
import { BUDGET_NATURES, naturesAnd, BudgetNature } from '../spend/budget-nature';
import { listRoundInputs } from '../spend/round-inputs.util';
import { allocateEffort, EffortType, FundedEffortPreview, fundingYear, FundingMember, FundingWarning } from './funded-effort';
import { storedRateRows } from './portfolio-cost-rate-rows';
import { storedShare } from './portfolio-costs.service';
import { replaceEffortAllocations } from './services/portfolio-effort-allocations';
import { remainingFraction } from './services/portfolio-planning-prepare';
import { todayIn } from './services/portfolio-flow-report.service';
import { computeAutoAllocations } from './utils/allocation-utils';
import { HOURS_PER_DAY } from './utils/time-units';

type Caller = Parameters<typeof hasLevel>[0] & {
  manager: EntityManager; tenantId: string; userId: string; timeZone?: string | null;
  audit?: { source: string; sourceRef: string };
};
type Project = {
  it_lead_id: string | null; business_lead_id: string | null;
  estimated_effort_it: string | null; estimated_effort_business: string | null;
  it_effort_allocation_mode: 'auto' | 'manual'; business_effort_allocation_mode: 'auto' | 'manual';
  start: string | null; end: string | null; may_edit: boolean; progress: number;
};
type Line = {
  id: string; nature: BudgetNature; item_number: number; currency: string;
  shares: Record<string, unknown>; covered_user_ids: string[]; covered_rate_rows: unknown;
};
type TeamRow = { id: string; first_name: string; last_name: string; it: boolean; business: boolean };
type Allocation = { user_id: string; effort_type: EffortType; allocation_pct: number };

const amount = z.number().finite().min(0).max(99999999.99).refine(n => Math.round(n * 100) / 100 === n);
const category = z.enum(['it', 'business']);
const previewBody = z.object({ user_id: z.string().uuid(), effort_type: category.optional(), target_days: amount.optional() }).strict();
const applyBody = previewBody.extend({ effort_type: category, target_days: amount, revision: z.string().regex(/^[0-9a-f]{64}$/) });
const digest = (data: unknown) => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const yearsOf = (start: string | null, end: string | null, current: number, shares: Record<string, unknown>) => {
  const first = start ? Number(start.slice(0, 4)) : current;
  const last = end ? Number(end.slice(0, 4)) : first;
  const years = new Set(Object.keys(shares).filter(k => /^\d{4}$/.test(k)).map(Number));
  for (let y = first; y <= Math.max(first, last); y++) years.add(y);
  return [...years].sort((a, b) => a - b);
};
const missing = () => new NotFoundException('The project, linked line or covered team member is unavailable.');

async function scope(ctx: Caller, id: string, lineId: string, apply: boolean) {
  const { manager, tenantId, userId } = ctx;
  if (!userId || !hasLevel(ctx, 'portfolio_projects', apply ? 'member' : 'reader')) {
    throw moduleRightRequired('portfolio_projects', apply ? 'member' : 'reader', 'Project access required.');
  }
  if (!hasLevel(ctx, 'portfolio_costs', 'contributor')) throw moduleRightRequired('portfolio_costs', 'contributor', 'Detailed costs required.');
  if (!hasLevel(ctx, 'budget', 'reader')) throw moduleRightRequired('budget', 'reader', 'Budget read access required.');
  const limited = await resolveBusinessContributorScopeForUser(ctx, 'portfolio_projects', 'reader');
  const limitedEdit = await resolveBusinessContributorScopeForUser(ctx, 'portfolio_projects', 'member');
  const participates = projectParticipantCondition('p', '$3');
  // The budget writer takes the line before its links. A read-only budget node may
  // select the source but its UPDATE policy skips the row lock. Recheck it below.
  if (apply) {
    await manager.query(`SELECT i.id FROM spend_items i WHERE i.tenant_id = $1 AND i.id = $2${naturesAnd('i', BUDGET_NATURES)} FOR SHARE`,
      [tenantId, lineId]);
  }
  // The parent lock serialises adjustments and stops new child references until commit.
  const [project]: Project[] = await manager.query(
    `SELECT p.it_lead_id, p.business_lead_id, p.estimated_effort_it, p.estimated_effort_business,
            p.it_effort_allocation_mode, p.business_effort_allocation_mode, p.execution_progress::float8 AS progress,
            p.planned_start::text AS start,
            p.planned_end::text AS "end", (NOT $5::boolean OR ${participates}) AS may_edit, p.updated_at::text
       FROM portfolio_projects p WHERE p.tenant_id = $1 AND p.id = $2 AND (NOT $4::boolean OR ${participates})
       ${apply ? 'FOR UPDATE' : ''}`, [tenantId, id, userId, !!limited, !!limitedEdit],
  );
  if (!project || (apply && !project.may_edit)) throw missing();
  return { project, limited };
}

async function otherProjects(ctx: Caller, projectId: string, lineId: string, limited: boolean, current: number) {
  // Both the project's participation and the line's RLS apply before loading shares.
  const rows: Array<{ id: string; name: string; item_number: number; start: string; end: string; shares: Record<string, unknown> }> =
    await ctx.manager.query(
      `SELECT p.id, p.name, p.item_number, p.planned_start::text AS start, p.planned_end::text AS "end",
              coalesce(l.shares, '{}'::jsonb) AS shares
         FROM spend_items i
         JOIN portfolio_projects p ON p.tenant_id = i.tenant_id
         LEFT JOIN portfolio_project_opex l ON l.tenant_id = p.tenant_id AND l.project_id = p.id AND l.opex_id = i.id
        WHERE i.tenant_id = $1 AND i.id = $2${naturesAnd('i', BUDGET_NATURES)} AND p.id <> $3
          AND (l.id IS NOT NULL OR p.id = i.project_id) AND (NOT $5::boolean OR ${projectParticipantCondition('p', '$4')})
        ORDER BY p.id`, [ctx.tenantId, lineId, projectId, ctx.userId, limited],
    );
  return rows.map(({ id, name, item_number, start, end, shares }) => ({
    id, name, item_number, years: yearsOf(start, end, current, shares).map(year => ({ year, share: storedShare(shares[year]) })),
  }));
}

async function loadTeam(ctx: Caller, id: string, apply: boolean) {
  const keys = [ctx.tenantId, id];
  if (apply) {
    await ctx.manager.query('SELECT id FROM portfolio_project_team WHERE tenant_id = $1 AND project_id = $2 ORDER BY id FOR SHARE', keys);
    await ctx.manager.query("SELECT id FROM tasks WHERE tenant_id = $1 AND related_object_type = 'project' AND related_object_id = $2 ORDER BY id FOR UPDATE", keys);
  }
  const team: TeamRow[] = await ctx.manager.query(
    `SELECT u.id, u.first_name, u.last_name, coalesce(t.it, false) AS it, coalesce(t.business, false) AS business
       FROM portfolio_projects p
       JOIN users u ON u.tenant_id = p.tenant_id
       LEFT JOIN (SELECT user_id, bool_or(role = 'it_team') AS it, bool_or(role = 'business_team') AS business
                    FROM portfolio_project_team WHERE tenant_id = $1 AND project_id = $2 GROUP BY user_id) t ON t.user_id = u.id
      WHERE p.tenant_id = $1 AND p.id = $2 AND (t.user_id IS NOT NULL OR u.id IN (p.it_lead_id, p.business_lead_id))
      ORDER BY u.id`, keys,
  );
  const stored: Allocation[] = await ctx.manager.query(
    `SELECT user_id, effort_type, allocation_pct FROM portfolio_project_effort_allocations
      WHERE tenant_id = $1 AND project_id = $2 ORDER BY user_id, effort_type ${apply ? 'FOR UPDATE' : ''}`, keys,
  );
  const lock = apply ? 'FOR SHARE OF e' : '';
  const time: Array<{ user_id: string | null; category: EffortType; hours: string; month: string }> = await ctx.manager.query(
    `WITH direct AS (
       SELECT e.id, e.user_id, e.category, e.hours, to_char(e.logged_at AT TIME ZONE $3, 'YYYY-MM') AS month, e.logged_at::text
          FROM portfolio_project_time_entries e WHERE e.tenant_id = $1 AND e.project_id = $2 ${lock}
     ), task_hours AS (
       SELECT e.id, e.user_id, e.category, e.hours, to_char(e.logged_at AT TIME ZONE $3, 'YYYY-MM'), e.logged_at::text
          FROM task_time_entries e JOIN tasks t ON t.id = e.task_id AND t.tenant_id = e.tenant_id
         WHERE e.tenant_id = $1 AND t.related_object_type = 'project' AND t.related_object_id = $2 ${lock}
     ) SELECT * FROM direct UNION ALL SELECT * FROM task_hours ORDER BY id`, [...keys, normalizeReportTimeZone(ctx.timeZone)],
  );
  return { team, stored, time };
}

/** The inputs used by the Costs tab. A line outside the caller's data scope is never looked up by name. */
async function loadFunding(ctx: Caller, projectId: string, project: Project, lineId: string, userId: string, apply: boolean) {
  const { tenantId, manager } = ctx;
  const keys = [tenantId, projectId, userId];
  const visible: Line[] = await manager.query(
    `SELECT i.id, i.nature, i.item_number, i.currency, l.shares, l.covered_user_ids, l.covered_rate_rows
       FROM portfolio_project_opex l JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.opex_id
      WHERE l.tenant_id = $1 AND l.project_id = $2 AND l.covered_user_ids ? $3${naturesAnd('i', BUDGET_NATURES)}
      ORDER BY i.id ${apply ? 'FOR SHARE OF l' : ''}`, keys,
  );
  const line = visible.find(i => i.id === lineId);
  if (!line) throw missing();
  const current = Number(todayIn(normalizeReportTimeZone(ctx.timeZone)).slice(0, 4));
  const period = yearsOf(project.start, project.end, current, line.shares);
  const column = await readProjectBudgetColumn(manager, tenantId);
  const currency = await readReportingCurrency(manager, tenantId);
  const restricted = await isLimitedTransaction(manager);
  const versions: { id: string; year: number }[] = await manager.query(
    `SELECT DISTINCT ON (v.budget_year) v.id, v.budget_year AS year
       FROM spend_versions v JOIN spend_items i ON i.tenant_id = v.tenant_id AND i.id = v.spend_item_id
      WHERE v.tenant_id = $1 AND i.id = $2${naturesAnd('i', BUDGET_NATURES)} AND v.budget_year = ANY($3::int[])
      ORDER BY v.budget_year, v.created_at DESC, v.id DESC`, [tenantId, lineId, period],
  );
  const inputs = await listRoundInputs(manager, line.nature, tenantId, versions.map(v => v.id));
  const rounds = versions.map(v => ({ ...v, input: inputs.get(v.id)?.find(r => r.measure === column.key) }));
  const shared = line.covered_user_ids.length > 1;
  let durable: string | null = storedRateRows(line.covered_rate_rows)[userId]?.row_key ?? null;
  const years = period.map(year => {
    const input = rounds.find(row => row.year === year)?.input;
    const entry = fundingYear(year, storedShare(line.shares[year]), input, durable, (line.currency ?? 'EUR') === currency, shared);
    if (entry.funded_days) durable ??= entry.row_key;
    return entry;
  });
  return { current, years, shared, multiple: visible.length > 1, restricted, source: { column, currency, visible, rounds } };
}

/** After a rounding, the effective days cannot recover the requested target. The last allocation
 * history entry remembers it together with the exact total and percentages to which it applied. */
async function replayed(ctx: Caller, id: string, type: EffortType, userId: string, target: number,
  total: number, stored: Allocation[]) {
  const [last] = await ctx.manager.query(
    `SELECT after_json FROM audit_log
      WHERE tenant_id = $1 AND table_name = 'portfolio_project_effort_allocations' AND record_id = $2
        AND after_json->>'effort_type' = $3 ORDER BY created_at DESC, id DESC LIMIT 1`, [ctx.tenantId, id, type],
  );
  const prior = last?.after_json;
  return prior?.target_user_id === userId && prior.target_days === target && prior.total_days === total
    && prior.allocations.length === stored.length && stored.every((a, i) =>
      a.user_id === prior.allocations[i].user_id && a.allocation_pct === prior.allocations[i].allocation_pct);
}

async function save(ctx: Caller, id: string, userId: string, project: Project, preview: FundedEffortPreview, stored: Allocation[]) {
  const { manager, tenantId } = ctx;
  const type = preview.effort_type;
  const effort = `estimated_effort_${type}` as const;
  const mode = `${type}_effort_allocation_mode` as const;
  const allocations = preview.members.map(m => ({ user_id: m.user_id, allocation_pct: m.after_pct! }));
  await manager.query(
    `UPDATE portfolio_projects SET ${effort} = $3, ${mode} = 'manual' WHERE tenant_id = $1 AND id = $2`,
    [tenantId, id, preview.after_days],
  );
  await replaceEffortAllocations(manager, id, type, allocations);
  const entry = { recordId: id, action: 'update', userId: ctx.userId, ...ctx.audit };
  await writeAuditLogs(manager, [
    { ...entry, table: 'portfolio_projects',
      before: { [effort]: project[effort], [mode]: preview.mode },
      after: { [effort]: preview.after_days, [mode]: 'manual' } },
    { ...entry, table: 'portfolio_project_effort_allocations',
      before: { effort_type: type, mode: preview.mode, allocations: stored.map(({ user_id, allocation_pct }) => ({ user_id, allocation_pct })) },
      after: { effort_type: type, mode: 'manual', allocations, target_user_id: userId, target_days: preview.target_days, total_days: preview.after_days } },
  ]);
}

/** HTTP, Kad and MCP all run in the caller's tenant transaction. The revision binds the exact
 * choice and visible inputs. Changing the amount in an approved request forces a fresh preview. */
export async function fundedEffort(
  ctx: Caller, id: string, lineId: string, body: unknown, apply = false,
): Promise<FundedEffortPreview> {
  const parsed = (apply ? applyBody : previewBody).safeParse(body);
  if (!parsed.success || !z.string().uuid().safeParse(lineId).success) throw new BadRequestException('Invalid effort adjustment.');
  if (apply && !ctx.manager.queryRunner?.isTransactionActive) throw new Error('Adjusting project effort requires a transaction.');
  const { user_id: userId, effort_type: requested, target_days: desired } = parsed.data;
  const { project, limited } = await scope(ctx, id, lineId, apply);
  const { team, time, stored } = await loadTeam(ctx, id, apply);
  const member = team.find(m => m.id === userId);
  if (!member) throw missing();
  const types = (['it', 'business'] as const).filter(t => member[t] || project[`${t}_lead_id`] === userId);
  const type = requested ?? types[0];
  if (!type || !types.includes(type)) throw missing();
  const source = await loadFunding(ctx, id, project, lineId, userId, apply);
  const { current, years, multiple, shared, restricted } = source;
  const others = await otherProjects(ctx, id, lineId, !!limited, current);
  const warnings: FundingWarning[] = [];
  if (shared) warnings.push('shared');
  if (multiple) warnings.push('multiple_lines');
  if (years.some(y => !y.share)) warnings.push('default_share');
  const comparable = years.filter(y => y.funded_days != null);
  // A zero share in a year without a calculation contributes nothing to other comparable
  // years. On its own it gives no evidence that the person's effort should be set to zero.
  const identifiable = comparable.some(y => y.months.length > 0);
  const funded = identifiable ? Number(comparable.reduce((n, y) => n + y.funded_days!, 0).toFixed(8)) : null;
  const months = new Set(years.flatMap(y => y.months.filter(m => m.funded_days > 0).map(m => `${y.year}-${String(m.month).padStart(2, '0')}`)));
  const outside = time.some(t => t.user_id === userId && t.category === type && !months.has(t.month));
  if (outside) warnings.push('outside_period');
  const partial = !identifiable || years.length !== comparable.length || !project.start || !project.end || restricted || multiple || shared || outside || types.length > 1;
  if (partial) warnings.push('partial');
  const target = desired ?? (partial || funded == null || funded >= 1e8 ? null : Math.floor(funded * 100 + 1e-7) / 100);
  const before = Number(project[`estimated_effort_${type}`] ?? 0);
  const mode = project[`${type}_effort_allocation_mode`];
  const lead = project[`${type}_lead_id`];
  const active = stored.filter(a => a.effort_type === type);
  const pct = new Map((mode === 'auto' ? computeAutoAllocations(team.find(m => m.id === lead) ?? null,
    team.filter(m => m[type])) : active).map(a => [a.user_id, a.allocation_pct]));
  // The recorded effort covers both direct and task entries, including former team members
  // and hours without an author. Compare hundredths of an hour before display rounding.
  const centihours = new Map<string, number>();
  let totalCentihours = 0;
  for (const t of time) {
    if (t.category !== type) continue;
    const value = Math.round(Number(t.hours) * 100);
    totalCentihours += value;
    if (t.user_id) centihours.set(t.user_id, (centihours.get(t.user_id) ?? 0) + value);
  }
  const members: FundingMember[] = team.filter(m => m[type] || m.id === lead).map(m => ({
    user_id: m.id, name: [m.first_name, m.last_name].filter(Boolean).join(' '),
    before_days: Number((before * (pct.get(m.id) ?? 0) / 100).toFixed(4)), before_pct: pct.get(m.id) ?? 0,
    logged_days: (centihours.get(m.id) ?? 0) / (100 * HOURS_PER_DAY), after_days: null, after_pct: null, remaining_delta_days: null,
  }));
  const person = members.find(m => m.user_id === userId)!;
  const replay = mode === 'manual' && target != null && target !== person.before_days
    && await replayed(ctx, id, type, userId, target, before, active);
  const { after, rounded, blockers } = allocateEffort(before, members, userId, target, replay);
  if (after != null && after < before && Math.round(after * 100) * HOURS_PER_DAY < totalCentihours && !blockers.includes('below_logged')) {
    blockers.push('below_logged');
  }
  if (members.reduce((n, m) => n + m.before_pct, 0) !== 100 || active.some(a => !members.some(m => m.user_id === a.user_id))) {
    blockers.push('invalid_allocation');
  }
  if (!blockers.includes('invalid_allocation')) {
    const left = remainingFraction(project.progress);
    for (const m of members) {
      if (m.after_days != null) m.remaining_delta_days = Number(((m.after_days - m.before_days) * left).toFixed(8));
    }
  }
  if (mode === 'auto' && after != null && !blockers.includes('no_change')) warnings.push('manual');
  if (rounded) warnings.push('rounding');
  if (!project.may_edit || !hasLevel(ctx, 'portfolio_projects', 'member')) blockers.push('read_only');
  const revision = digest([ctx.tenantId, ctx.userId, id, lineId, userId, type, target, project, team, stored, time, source, others]);
  if (apply && (!('revision' in parsed.data) || parsed.data.revision !== revision)) blockers.push('stale');
  const preview: FundedEffortPreview = {
    revision, applied: false, can_apply: !blockers.length, mode, effort_type: type, effort_types: types, members, years,
    before_days: before, after_days: after, planned_days: person.before_days, logged_days: person.logged_days,
    funded_days: funded, target_days: target, other_projects: others, warnings, blockers,
  };
  if (apply && preview.can_apply && restricted) {
    const checked = await loadFunding(ctx, id, project, lineId, userId, false);
    if (digest(source) !== digest(checked)) {
      const current = await fundedEffort(ctx, id, lineId, { user_id: userId, effort_type: type, target_days: target });
      return { ...current, can_apply: false, blockers: [...current.blockers, 'stale'] };
    }
  }
  if (apply && preview.can_apply) {
    await save(ctx, id, userId, project, preview, active);
    preview.applied = true;
    preview.can_apply = false;
  }
  return preview;
}
