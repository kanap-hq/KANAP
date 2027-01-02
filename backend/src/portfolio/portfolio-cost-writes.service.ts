import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { writeAuditLog, type AuditSourceOptions } from '../audit/audit.service';
import { findRecommendedDimensions } from '../analytics/recommended-dimensions.seed';
import { isDeepStrictEqual as deepEqual } from 'node:util';
import { COST_OWNERS, readOwnerYears, shareOfYear, storedShare, type CostFamily, type CostShare } from './portfolio-costs.service';
import { normalizeReportTimeZone } from '../common/report-period';
import { todayIn } from './services/portfolio-flow-report.service';
import { lockProject } from './project-budget-links.util';
import { BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';
import { readProjectBudgetColumn } from '../budget-columns/budget-columns.util';
import { withFullDataAccess } from '../data-access/full-data-access';
import { readDayRows, storedRateRows, type DayRowsOfYear, type RateRowChoice } from './portfolio-cost-rate-rows';

/**
 * The writes of the costs of a project or a request (D7, from `portfolio_costs:member`): the share of
 * a linked line per fiscal year, the team members a line linked to a project covers, and the costs entered by
 * hand. Linking and unlinking a line is the Relations tab's write (`PortfolioRelationsService`).
 *
 * Each write locks the project or the request first (`lockProject`, the request alike), so it takes
 * its turn with the link writes of the same record, then the row it changes. A link is read under the
 * person's data access: a line they cannot read is not linked for them (404 `COST_LINE_NOT_LINKED`).
 * A write that changes nothing writes no audit row.
 *
 * Audit rows, `record_id` the project or the request, closed to whoever lacks the costs right
 * (`right-closed-labels.ts`): `portfolio_cost_shares` (`{ opex_id, shares }`),
 * `portfolio_cost_coverage` (`{ opex_id, covered_user_ids, covered_rate_rows }`, a project's only; persons: from the
 * detailed level) and
 * `portfolio_cost_items` (`{ id, label, category_id, amounts }`).
 */

/** The largest amount numeric(18,2) of a budget line holds, for a share or an entered cost. */
export const MAX_COST_AMOUNT = 9_999_999_999_999.99;
const MIN_YEAR = 2000;
const MAX_YEAR = 2100;
const LABEL_MAX = 200;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Refusal = { code: string; message: string; params?: Record<string, unknown> };
const badRequest = (refusal: Refusal) => new BadRequestException(refusal);

const SHARE_INVALID: Refusal = {
  code: 'COST_SHARE_INVALID',
  message: 'A share is a percentage from 0 to 100 or an amount of 0 or more, with two decimals at most, for one fiscal year.',
};
const AMOUNTS_INVALID: Refusal = {
  code: 'COST_AMOUNTS_INVALID',
  message: 'An amount is 0 or more, with two decimals at most, for a fiscal year from 2000 to 2100.',
};
const LABEL_INVALID: Refusal = { code: 'COST_ITEM_LABEL_INVALID', message: 'Name the cost in 1 to 200 characters.' };
const NATURE_INVALID: Refusal = { code: 'COST_NATURE_INVALID', message: 'The cost nature must be a value of the cost nature dimension.' };
const notLinked = () => new NotFoundException({ code: 'COST_LINE_NOT_LINKED', message: 'This budget line is not linked here.' });
const itemGone = () => new NotFoundException({ code: 'COST_ITEM_NOT_FOUND', message: 'This cost no longer exists.' });

/** A number with two decimals at most, between `min` and `max`; null otherwise. */
function decimal(value: unknown, min: number, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) return null;
  const cents = Math.round(value * 100);
  return Math.abs(cents / 100 - value) > 1e-9 ? null : cents / 100;
}

function fiscalYear(value: unknown): number | null {
  const year = typeof value === 'string' && /^\d{4}$/.test(value) ? Number(value) : value;
  return typeof year === 'number' && Number.isInteger(year) && year >= MIN_YEAR && year <= MAX_YEAR ? year : null;
}

/** `{ year, pct }`, `{ year, amount }`, or `{ year }` with neither to clear the share of the year. */
export function parseShareBody(body: unknown): { year: number; share: CostShare | null } {
  const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
  const year = fiscalYear(input.year);
  if (year == null) throw badRequest(SHARE_INVALID);
  const hasPct = input.pct !== undefined && input.pct !== null;
  const hasAmount = input.amount !== undefined && input.amount !== null;
  if (hasPct && hasAmount) throw badRequest(SHARE_INVALID);
  if (hasPct) {
    const pct = decimal(input.pct, 0, 100);
    if (pct == null) throw badRequest(SHARE_INVALID);
    return { year, share: { pct } };
  }
  if (hasAmount) {
    const amount = decimal(input.amount, 0, MAX_COST_AMOUNT);
    if (amount == null) throw badRequest(SHARE_INVALID);
    return { year, share: { amount } };
  }
  return { year, share: null };
}

/** `{ "2026": 12000 }`: amounts per fiscal year, keys sorted. */
export function parseAmounts(value: unknown): Record<string, number> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest(AMOUNTS_INVALID);
  const out: Array<[string, number]> = [];
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    const year = fiscalYear(key);
    const amount = decimal(raw, 0, MAX_COST_AMOUNT);
    if (year == null || amount == null) throw badRequest(AMOUNTS_INVALID);
    out.push([String(year), amount]);
  }
  return Object.fromEntries(out.sort(([a], [b]) => Number(a) - Number(b)));
}

export function parseLabel(value: unknown): string {
  const label = typeof value === 'string' ? value.trim() : '';
  if (label.length < 1 || label.length > LABEL_MAX) throw badRequest(LABEL_INVALID);
  return label;
}

type ItemRow = { id: string; label: string; category_id: string | null; amounts: Record<string, number> };
/**
 * `audit`: the source of a write Kad makes under approval (`ai_chat`, the preview), else the person's.
 * `timeZone`: the person's, which dates the current year of a record without dates, as the tab reads it.
 */
type WriteOpts = { manager: EntityManager; userId: string | null; audit?: AuditSourceOptions; timeZone?: string | null };

@Injectable()
export class PortfolioCostWritesService {
  /**
   * Sets or clears the share of a linked line for one fiscal year (D2): the value entered last wins.
   * A cleared year takes the last percentage entered for an earlier year (`shareOfYear`).
   *
   * An amount changes its year only: when it replaces a percentage, the first later year of the
   * record that took it receives it as its own share, in the same write, and the years after take it
   * from there. Nothing is written on a year the record does not span.
   */
  async setShare(family: CostFamily, tenantId: string, ownerId: string, lineId: string, body: unknown, opts: WriteOpts) {
    const { year, share } = parseShareBody(body);
    const { manager } = opts;
    await lockOwner(manager, family, tenantId, ownerId);
    const link = await lockLink(manager, family, tenantId, ownerId, lineId);
    const shares: Record<string, CostShare> = {};
    for (const [key, value] of Object.entries(link.shares ?? {})) {
      const stored = storedShare(value);
      if (stored) shares[key] = stored;
    }
    const next = { ...shares };
    if (share) next[String(year)] = share;
    else delete next[String(year)];
    const replaced = shares[String(year)];
    if (share && 'amount' in share && replaced && 'pct' in replaced) {
      const current = Number(todayIn(normalizeReportTimeZone(opts.timeZone)).slice(0, 4));
      const heir = (await readOwnerYears(family, manager, tenantId, ownerId, current)).find((later) => shareOfYear(shares, later).share_from === year);
      if (heir !== undefined) next[String(heir)] = replaced;
    }
    const sorted = Object.fromEntries(Object.entries(next).sort(([a], [b]) => Number(a) - Number(b)));
    if (!deepEqual(sorted, shares)) {
      const links = COST_OWNERS[family].links;
      await manager.query(`UPDATE ${links} SET shares = $3::jsonb WHERE tenant_id = $1 AND id = $2`, [tenantId, link.id, JSON.stringify(sorted)]);
      await writeAuditLog(manager, {
        table: 'portfolio_cost_shares',
        recordId: ownerId,
        action: 'update',
        before: { opex_id: link.opex_id, shares },
        after: { opex_id: link.opex_id, shares: sorted },
        userId: opts.userId,
        ...(opts.audit ?? {}),
      });
    }
    return { line_id: link.opex_id, shares: sorted };
  }

  /**
   * Sets the team members a line linked to a project covers (D9, E3-10): persons of the project's
   * team only. A request has no time per person, so no covered member.
   *
   * `rate_rows` (absent: the choices of the members still covered stay): the row each covered member's
   * time is valued at, `{ "<user id>": { "row_key": "..." } }`, null or absent for the cost of their
   * contributor profile. A row priced per day of the line on the column the projects read, in any
   * fiscal year; the label it has then is kept with its key. A choice sent again as stored stays,
   * even when its row is gone. A member unticked loses their choice.
   */
  async setCovered(tenantId: string, ownerId: string, lineId: string, body: unknown, opts: WriteOpts) {
    const family: CostFamily = 'project';
    const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const raw = input.user_ids;
    if (!Array.isArray(raw) || raw.some((id) => typeof id !== 'string' || !UUID_PATTERN.test(id))) {
      throw badRequest({ code: 'COST_COVERED_INVALID', message: 'Give the people the line covers as a list of user ids.' });
    }
    const wanted = [...new Set(raw.map((id) => String(id).toLowerCase()))].sort();
    const sentRows = parseRateRows(input.rate_rows);
    const outsideCover = sentRows ? Object.keys(sentRows).filter((userId) => !wanted.includes(userId)) : [];
    if (outsideCover.length > 0) {
      throw badRequest({ code: 'COST_RATE_ROW_NOT_COVERED', message: 'A rate is chosen for a person the budget line does not cover.' });
    }
    const { manager } = opts;
    await lockOwner(manager, family, tenantId, ownerId);
    const team = await teamIds(manager, family, tenantId, ownerId);
    const outside = wanted.filter((id) => !team.has(id));
    if (outside.length > 0) {
      throw badRequest({ code: 'COST_COVERED_NOT_IN_TEAM', message: `${outside.length} of these people are not in the team.`, params: { count: outside.length } });
    }
    const link = await lockLink(manager, family, tenantId, ownerId, lineId);
    const before = (Array.isArray(link.covered_user_ids) ? link.covered_user_ids.map(String) : []).sort();
    const rowsBefore = storedRateRows(link.covered_rate_rows);
    const rowsAfter = await chosenRows(manager, tenantId, ownerId, link.opex_id, wanted, rowsBefore, sentRows);
    if (!deepEqual(before, wanted) || !deepEqual(rowsBefore, rowsAfter)) {
      const links = COST_OWNERS[family].links;
      await manager.query(
        `UPDATE ${links} SET covered_user_ids = $3::jsonb, covered_rate_rows = $4::jsonb WHERE tenant_id = $1 AND id = $2`,
        [tenantId, link.id, JSON.stringify(wanted), JSON.stringify(rowsAfter)],
      );
      await writeAuditLog(manager, {
        table: 'portfolio_cost_coverage',
        recordId: ownerId,
        action: 'update',
        before: { opex_id: link.opex_id, covered_user_ids: before, covered_rate_rows: rowsBefore },
        after: { opex_id: link.opex_id, covered_user_ids: wanted, covered_rate_rows: rowsAfter },
        userId: opts.userId,
      });
    }
    return { line_id: link.opex_id, covered_user_ids: wanted, covered_rate_rows: rowsAfter };
  }

  async createItem(family: CostFamily, tenantId: string, ownerId: string, body: unknown, opts: WriteOpts): Promise<ItemRow> {
    const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const label = parseLabel(input.label);
    const amounts = parseAmounts(input.amounts ?? {});
    const { manager } = opts;
    const categoryId = await natureValue(manager, tenantId, input.category_id ?? null);
    await lockOwner(manager, family, tenantId, ownerId);
    const [row]: ItemRow[] = await manager.query(
      `INSERT INTO portfolio_cost_items (tenant_id, ${COST_OWNERS[family].column}, label, category_id, amounts)
       VALUES ($1, $2, $3, $4, $5::jsonb)
       RETURNING id::text AS id, label, category_id::text AS category_id, amounts`,
      [tenantId, ownerId, label, categoryId, JSON.stringify(amounts)],
    );
    await writeAuditLog(manager, { table: 'portfolio_cost_items', recordId: ownerId, action: 'create', before: null, after: row, userId: opts.userId, ...(opts.audit ?? {}) });
    return row;
  }

  /** Changes the label, the cost nature or the amounts (the whole set of years) of an entered cost. */
  async updateItem(family: CostFamily, tenantId: string, ownerId: string, itemId: string, body: unknown, opts: WriteOpts): Promise<ItemRow> {
    const input = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const label = input.label === undefined ? undefined : parseLabel(input.label);
    const amounts = input.amounts === undefined ? undefined : parseAmounts(input.amounts);
    const { manager } = opts;
    const categoryId = input.category_id === undefined ? undefined : await natureValue(manager, tenantId, input.category_id);
    await lockOwner(manager, family, tenantId, ownerId);
    const before = await lockItem(manager, family, tenantId, ownerId, itemId);
    const after: ItemRow = {
      id: before.id,
      label: label ?? before.label,
      category_id: categoryId === undefined ? before.category_id : categoryId,
      amounts: amounts ?? before.amounts,
    };
    if (deepEqual(after, before)) return before;
    await manager.query(
      `UPDATE portfolio_cost_items SET label = $3, category_id = $4, amounts = $5::jsonb, updated_at = now() WHERE tenant_id = $1 AND id = $2`,
      [tenantId, before.id, after.label, after.category_id, JSON.stringify(after.amounts)],
    );
    await writeAuditLog(manager, { table: 'portfolio_cost_items', recordId: ownerId, action: 'update', before, after, userId: opts.userId });
    return after;
  }

  async deleteItem(family: CostFamily, tenantId: string, ownerId: string, itemId: string, opts: WriteOpts): Promise<{ ok: true }> {
    const { manager } = opts;
    await lockOwner(manager, family, tenantId, ownerId);
    const before = await lockItem(manager, family, tenantId, ownerId, itemId);
    await manager.query(`DELETE FROM portfolio_cost_items WHERE tenant_id = $1 AND id = $2`, [tenantId, before.id]);
    await writeAuditLog(manager, { table: 'portfolio_cost_items', recordId: ownerId, action: 'delete', before, after: null, userId: opts.userId });
    return { ok: true };
  }
}

/** Locks the project or the request (FOR NO KEY UPDATE), as the link writes do; 404 when it is gone. */
async function lockOwner(manager: EntityManager, family: CostFamily, tenantId: string, ownerId: string): Promise<void> {
  if (family === 'project') {
    if (!(await lockProject(manager, tenantId, ownerId))) throw new NotFoundException('Project not found');
    return;
  }
  const rows: unknown[] = await manager.query(`SELECT 1 FROM portfolio_requests WHERE tenant_id = $1 AND id = $2 FOR NO KEY UPDATE`, [tenantId, ownerId]);
  if (rows.length === 0) throw new NotFoundException('Request not found');
}

/** The link of the record to the line, locked; read under the person's data access (a line they cannot read is not linked). */
async function lockLink(manager: EntityManager, family: CostFamily, tenantId: string, ownerId: string, lineId: string) {
  if (!UUID_PATTERN.test(String(lineId ?? ''))) throw notLinked();
  const owner = COST_OWNERS[family];
  const [link]: Array<{ id: string; opex_id: string; shares: Record<string, unknown>; covered_user_ids: unknown[]; covered_rate_rows: unknown }> = await manager.query(
    `SELECT l.id::text AS id, l.opex_id::text AS opex_id, l.shares,
            ${family === 'project' ? 'l.covered_user_ids, l.covered_rate_rows' : `'[]'::jsonb AS covered_user_ids, '{}'::jsonb AS covered_rate_rows`}
       FROM ${owner.links} l
       JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.opex_id
      WHERE l.tenant_id = $1 AND l.${owner.column} = $2 AND l.opex_id = $3${naturesAnd('i', BUDGET_NATURES)}
      FOR UPDATE OF l`,
    [tenantId, ownerId, lineId.toLowerCase()],
  );
  if (!link) throw notLinked();
  return link;
}

async function lockItem(manager: EntityManager, family: CostFamily, tenantId: string, ownerId: string, itemId: string): Promise<ItemRow> {
  if (!UUID_PATTERN.test(String(itemId ?? ''))) throw itemGone();
  const [row]: ItemRow[] = await manager.query(
    `SELECT id::text AS id, label, category_id::text AS category_id, amounts FROM portfolio_cost_items
      WHERE tenant_id = $1 AND id = $2 AND ${COST_OWNERS[family].column} = $3 FOR UPDATE`,
    [tenantId, itemId, ownerId],
  );
  if (!row) throw itemGone();
  return row;
}

const RATE_ROWS_INVALID: Refusal = {
  code: 'COST_RATE_ROW_INVALID',
  message: 'Give the rate of each covered person as the key of a row of the line, or null.',
};

/** `rate_rows` as sent: by user id, a row key or null; undefined when absent. */
function parseRateRows(value: unknown): Record<string, string | null> | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw badRequest(RATE_ROWS_INVALID);
  const out: Record<string, string | null> = {};
  for (const [userId, entry] of Object.entries(value as Record<string, unknown>)) {
    if (!UUID_PATTERN.test(userId)) throw badRequest(RATE_ROWS_INVALID);
    if (entry === null) {
      out[userId.toLowerCase()] = null;
      continue;
    }
    const key = entry && typeof entry === 'object' && !Array.isArray(entry) ? (entry as Record<string, unknown>).row_key : undefined;
    if (typeof key !== 'string' || !UUID_PATTERN.test(key)) throw badRequest(RATE_ROWS_INVALID);
    out[userId.toLowerCase()] = key.toLowerCase();
  }
  return out;
}

/**
 * The choices after the write, for the members covered: those sent (absent: the stored ones), each a
 * row priced per day of the line on the column the projects read, in any fiscal year, kept with the
 * label it has on the year nearest today; a choice sent as stored stays as stored.
 * 400 `COST_RATE_ROW_NOT_FOUND` for a row the line does not have.
 */
async function chosenRows(
  manager: EntityManager,
  tenantId: string,
  projectId: string,
  lineId: string,
  covered: string[],
  stored: Record<string, RateRowChoice>,
  sent: Record<string, string | null> | undefined,
): Promise<Record<string, RateRowChoice>> {
  const out: Record<string, RateRowChoice> = {};
  const wanted: Array<[string, string]> = [];
  for (const userId of covered) {
    const key = sent ? sent[userId] ?? null : stored[userId]?.row_key ?? null;
    if (!key) continue;
    if (stored[userId]?.row_key === key) out[userId] = stored[userId];
    else wanted.push([userId, key]);
  }
  if (wanted.length === 0) return out;
  // One row per member and project: a member valued at a row of another linked line keeps it. Every
  // link is read, those of lines outside the person's access too (the refusal names none of them).
  const elsewhere: Array<{ user_id: string }> = await withFullDataAccess(manager, (full) => full.query(
    `SELECT DISTINCT k AS user_id
       FROM portfolio_project_opex l
       JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.opex_id
       CROSS JOIN LATERAL jsonb_object_keys(l.covered_rate_rows) k
      WHERE l.tenant_id = $1 AND l.project_id = $2 AND l.opex_id <> $3${naturesAnd('i', BUDGET_NATURES)} AND k = ANY($4::text[])`,
    [tenantId, projectId, lineId, wanted.map(([userId]) => userId)],
  ));
  if (elsewhere.length > 0) {
    throw badRequest({ code: 'COST_RATE_ROW_ELSEWHERE', message: 'This person is already valued at a costed line of another budget line of the project.' });
  }
  const column = await readProjectBudgetColumn(manager, tenantId);
  const years = (await readDayRows(manager, tenantId, [lineId], column.key)).get(lineId) ?? new Map<number, DayRowsOfYear>();
  const current = new Date().getUTCFullYear();
  const ordered = [...years.keys()].sort((a, b) => Math.abs(a - current) - Math.abs(b - current) || a - b);
  for (const [userId, key] of wanted) {
    const year = ordered.find((candidate) => years.get(candidate)!.rows.some((row) => row.row_key === key));
    if (year === undefined) {
      throw badRequest({ code: 'COST_RATE_ROW_NOT_FOUND', message: 'This rate is not a costed line priced per day of the budget line.' });
    }
    const row = years.get(year)!.rows.find((candidate) => candidate.row_key === key)!;
    out[userId] = { row_key: key, label: row.label.trim() };
  }
  return Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
}

/** The record's team: its leads and its team members. */
async function teamIds(manager: EntityManager, family: CostFamily, tenantId: string, ownerId: string): Promise<Set<string>> {
  const owner = COST_OWNERS[family];
  const rows: Array<{ id: string | null }> = await manager.query(
    `SELECT user_id::text AS id FROM ${owner.team} WHERE tenant_id = $1 AND ${owner.column} = $2
     UNION SELECT it_lead_id::text FROM ${owner.table} WHERE tenant_id = $1 AND id = $2
     UNION SELECT business_lead_id::text FROM ${owner.table} WHERE tenant_id = $1 AND id = $2`,
    [tenantId, ownerId],
  );
  return new Set(rows.map((row) => row.id).filter((id): id is string => !!id));
}

/** A value of the cost nature dimension (`findRecommendedDimensions`), or null for none. */
async function natureValue(manager: EntityManager, tenantId: string, value: unknown): Promise<string | null> {
  if (value === null) return null;
  if (typeof value !== 'string' || !UUID_PATTERN.test(value)) throw badRequest(NATURE_INVALID);
  const axis = (await findRecommendedDimensions(manager, tenantId)).find((entry) => entry.key === 'cost_pool')?.axis ?? null;
  if (!axis) throw badRequest(NATURE_INVALID);
  const rows: unknown[] = await manager.query(
    `SELECT 1 FROM analytics_categories WHERE tenant_id = $1 AND axis_id = $2 AND id = $3`,
    [tenantId, axis.id, value],
  );
  if (rows.length === 0) throw badRequest(NATURE_INVALID);
  return value.toLowerCase();
}
