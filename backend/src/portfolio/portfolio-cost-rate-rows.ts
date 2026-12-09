import { EntityManager } from 'typeorm';
import { BUDGET_NATURES, naturesAnd } from '../spend/budget-nature';

/**
 * The quantity × price rows priced per day of a budget line, at which the time of a member the line
 * covers is valued (`portfolio_project_opex.covered_rate_rows`).
 *
 * - A row priced per day: unit days, or people priced per day (`price_basis = 'per_day'`); a row
 *   per month or per piece is never one.
 * - The rows are read on the column the projects read (`readProjectBudgetColumn`), on each fiscal
 *   year's version of the line (the latest one, as the costs read the line's amount).
 * - A choice keeps the row's durable key (`row_key`, kept by every save of the column, a copy and a
 *   restore: `round-inputs.util.ts`) and its label at the time of the choice. On a fiscal year it
 *   finds the row of that key, else the row of the same label (trimmed, any case; the first in
 *   order), else none: the next rate applies.
 */

/** A member's row, as stored: its key and its label (trimmed) when it was chosen. */
export type RateRowChoice = { row_key: string; label: string };

/** A row priced per day of one fiscal year: the unit price in the line's currency, as stored. */
export type DayRow = { row_key: string; position: number; label: string; unit_price: string };

/** One fiscal year's version of a line and its rows priced per day, in order. */
export type DayRowsOfYear = { version_id: string; fx_rate_set_id: string | null; rows: DayRow[] };

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const normal = (label: string) => label.trim().toLowerCase();

/** A stored row reference; null when it is not one. */
export function rateRowChoice(value: unknown): RateRowChoice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const { row_key: key, label } = value as Record<string, unknown>;
  if (typeof key !== 'string' || !UUID_PATTERN.test(key)) return null;
  return { row_key: key.toLowerCase(), label: typeof label === 'string' ? label.trim() : '' };
}

/** The stored choices of a link, by user id; anything else is no choice. */
export function storedRateRows(value: unknown): Record<string, RateRowChoice> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const out: Record<string, RateRowChoice> = {};
  for (const [userId, entry] of Object.entries(value as Record<string, unknown>)) {
    const choice = rateRowChoice(entry);
    if (choice) out[userId.toLowerCase()] = choice;
  }
  return out;
}

/** The row a choice names among one year's rows: its key, else its label (a year entered by hand). */
export function findRateRow<T extends { row_key: string; label: string }>(rows: readonly T[], choice: RateRowChoice): T | null {
  const byKey = rows.find((row) => row.row_key === choice.row_key);
  if (byKey) return byKey;
  const wanted = normal(choice.label);
  return wanted ? rows.find((row) => normal(row.label) === wanted) ?? null : null;
}

/** `current` when the line has rows that year, else the nearest year that has some (the earlier on a tie). */
export function nearestYear(years: Iterable<number>, current: number): number | null {
  let best: number | null = null;
  for (const year of years) {
    if (best == null || Math.abs(year - current) < Math.abs(best - current) || (Math.abs(year - current) === Math.abs(best - current) && year < best)) best = year;
  }
  return best;
}

/**
 * The rows priced per day of each line on `measure`, by line and fiscal year, in one read: the
 * latest version of each year, as `loadVersionTotals` keeps it. A year without such a row is absent.
 */
export async function readDayRows(
  manager: EntityManager,
  tenantId: string,
  itemIds: string[],
  measure: string,
): Promise<Map<string, Map<number, DayRowsOfYear>>> {
  const out = new Map<string, Map<number, DayRowsOfYear>>();
  if (itemIds.length === 0) return out;
  const rows: Array<{ item_id: string; year: number; version_id: string; fx_rate_set_id: string | null; row_key: string; position: number; label: string; unit_price: string }> = await manager.query(
    `WITH versions AS (
       SELECT DISTINCT ON (v.spend_item_id, v.budget_year) v.id, v.spend_item_id, v.budget_year, v.fx_rate_set_id
         FROM spend_versions v
         JOIN spend_items i ON i.tenant_id = v.tenant_id AND i.id = v.spend_item_id
        WHERE v.tenant_id = $1 AND v.spend_item_id = ANY($2::uuid[])${naturesAnd('i', BUDGET_NATURES)}
        ORDER BY v.spend_item_id, v.budget_year, v.created_at DESC, v.id DESC
     )
     SELECT ver.spend_item_id::text AS item_id, ver.budget_year::int AS year, ver.id::text AS version_id,
            ver.fx_rate_set_id::text AS fx_rate_set_id, l.row_key::text AS row_key, l.sort AS position, l.label, l.unit_price::text AS unit_price
       FROM versions ver
       JOIN spend_round_inputs r ON r.tenant_id = $1 AND r.version_id = ver.id AND r.measure = $3
       JOIN spend_round_input_lines l ON l.tenant_id = $1 AND l.round_input_id = r.id
      WHERE l.price_basis = 'per_day'
      ORDER BY ver.spend_item_id, ver.budget_year, l.sort`,
    [tenantId, itemIds, measure],
  );
  for (const row of rows) {
    let years = out.get(row.item_id);
    if (!years) out.set(row.item_id, (years = new Map()));
    const year = Number(row.year);
    let entry = years.get(year);
    if (!entry) years.set(year, (entry = { version_id: row.version_id, fx_rate_set_id: row.fx_rate_set_id, rows: [] }));
    entry.rows.push({ row_key: row.row_key, position: Number(row.position), label: row.label ?? '', unit_price: row.unit_price });
  }
  return out;
}
