import { BadRequestException, ConflictException } from '@nestjs/common';
import { z } from 'zod';
import { hasLevel } from '../common/relations/relations-access';
import { moduleRightRequired } from '../auth/module-right-required';
import { BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';
import { fundedEffort, FundingCaller } from './funded-effort.service';
import type { CostShare, PortfolioCostsService } from './portfolio-costs.service';
import type { PortfolioCostWritesService } from './portfolio-cost-writes.service';

const selection = z.object({
  user_id: z.string().uuid(), year: z.number().int().min(2000).max(2100),
  basis: z.enum(['planned', 'actual']), revision: z.string().regex(/^[0-9a-f]{64}$/),
  amount: z.number().finite().nonnegative(),
}).strict();

/** Reserve the other projects' shares first. No share takes the entire line.
 * Work in cents, rounding fractional reservations up. */
export function shareOptions(lineAmount: number, bought: number, rate: number, reserved: (CostShare | null)[],
  planned: number, actual: number) {
  const full = Math.round(lineAmount * 100);
  const taken = reserved.reduce((n, share) => n + (!share ? full : 'amount' in share
    ? Math.round(share.amount * 100) : Math.ceil(full * Math.round(share.pct * 100) / 10000)), 0);
  const available = Math.max(0, Math.min(full, Math.round(bought * rate * 100)) - taken);
  const price = (days: number) => {
    const cents = Math.round(days * rate * 100);
    return days <= bought && cents <= available ? cents / 100 : null;
  };
  return { available: available / 100, planned: price(planned), actual: price(actual) };
}

/** The annual split comes from the same calculation as the Costs tab. Only the complete
 * budget scope can offer an adjustment. A missing year or an unknown price is never zero. */
export async function compareFunding(ctx: FundingCaller, costs: PortfolioCostsService, id: string, lineId: string,
  body: unknown, locked = false) {
  const result = await fundedEffort(ctx, id, lineId, body, false, locked);
  const user = (body as { user_id: string }).user_id;
  const detail = await costs.projectCosts(ctx.tenantId, id, 'detailed', {
    manager: ctx.manager, timeZone: ctx.timeZone ?? undefined, readsBudget: true, writesCosts: false,
  });
  const person = detail.blocks.flatMap(b => b.people ?? []).find(p => p.user_id === user);
  const line = detail.lines.find(l => l.id === lineId);
  const years = [...new Set([...result.years.map(y => y.year), ...person?.years.map(y => y.year) ?? []])].sort();
  const annual = years.map(year => {
    const source = result.years.find(y => y.year === year);
    const time = person?.years.find(y => y.year === year);
    const entry = line?.years.find(y => y.year === year);
    const planned = time?.estimate_days ?? 0;
    const actual = time?.actual_days ?? 0;
    const reserved = result.other_projects.flatMap(p => p.years.filter(y => y.year === year).map(y => y.share));
    const options = source?.daily_price && source.purchased_days && entry?.line_amount && !entry.fx_missing && person
      ? shareOptions(entry.line_amount, source.purchased_days, source.daily_price, reserved, planned, actual) : null;
    return { year, planned, actual, funded: source?.funded_days ?? (source ? null : 0), options,
      amount: entry?.amount ?? 0 };
  });
  return { ...result, annual };
}

export async function alignFunding(ctx: FundingCaller, costs: PortfolioCostsService, writes: PortfolioCostWritesService,
  id: string, lineId: string, body: unknown) {
  if (!hasLevel(ctx, 'portfolio_costs', 'member')) throw moduleRightRequired('portfolio_costs', 'member', 'Cost editing required.');
  const input = selection.safeParse(body);
  if (!input.success || !z.string().uuid().safeParse(lineId).success) throw new BadRequestException('Invalid share adjustment.');
  const { user_id, year, basis, revision, amount } = input.data;
  const { manager, tenantId } = ctx;
  if (!manager.queryRunner?.isTransactionActive) throw new Error('Adjusting a share requires a transaction.');
  // Serialize against a new link, competing share edits, time entries and manual allocations.
  const [line] = await manager.query(
    `SELECT i.id FROM spend_items i WHERE i.tenant_id = $1 AND i.id = $2${naturesAnd('i', BUDGET_NATURES)} FOR UPDATE`,
    [tenantId, lineId]);
  if (!line) throw new ConflictException('Budget line unavailable.');
  await manager.query('SELECT id FROM portfolio_projects WHERE tenant_id = $1 AND id = $2 FOR UPDATE', [tenantId, id]);
  await manager.query(
    'SELECT id FROM portfolio_project_opex WHERE tenant_id = $1 AND opex_id = $2 ORDER BY id FOR UPDATE', [tenantId, lineId]);
  const check = await compareFunding(ctx, costs, id, lineId, { user_id }, true);
  const entry = check.annual.find(y => y.year === year);
  if (check.revision !== revision || entry?.options?.[basis] !== amount) {
    throw new ConflictException('Refresh the funding comparison.');
  }
  return writes.setShare('project', tenantId, id, lineId, { year, amount }, { manager, userId: ctx.userId, timeZone: ctx.timeZone });
}
