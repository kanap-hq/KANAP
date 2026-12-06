import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { findBudgetLineOf, type BudgetLineChild } from './budget-locks';
import { budgetLineReference, naturesAnd, BUDGET_NATURES, type BudgetNature } from './budget-nature';

/**
 * The neutral routes of the budget lines of both natures (`/budget-lines/*`, and the
 * `:id/budget-lines` segments of the records linked to lines), served by the services of each
 * nature: what tells them which service a line, a child or a set of ids goes to, and what joins the
 * answers of both.
 */

/**
 * The nature of the line a version or attachment belongs to (`findBudgetLineOf`), under the
 * person's access. OPEX when none is found: the OPEX service then answers its "not found", as for
 * a missing child.
 */
export async function budgetLineNatureOfChild(manager: EntityManager, child: BudgetLineChild, tenantId: string, childId: string): Promise<BudgetNature> {
  return (await findBudgetLineOf(manager, 'opex', child, tenantId, childId))?.nature ?? 'opex';
}

/** The refusal of an id that names no line the person reads, whatever the reason: it says no more. */
export const BUDGET_LINES_NOT_FOUND = 'One or more budget lines were not found.';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * The ids of a replacement of the lines linked to a record, by the nature of their line, read under
 * the person's access. A blank entry is ignored, as the replacements of each nature do. An id that
 * is not a UUID, names no line, or names a line the person does not read is refused first (400,
 * `BUDGET_LINES_NOT_FOUND`), before any write and without saying which. Each nature's replacement
 * then gets its ids in the form given.
 */
export async function budgetLineIdsByNature(manager: EntityManager, ids: unknown): Promise<Record<BudgetNature, string[]>> {
  const given = (Array.isArray(ids) ? ids : []).map((id) => String(id ?? '').trim()).filter(Boolean);
  if (given.some((id) => !UUID_RE.test(id))) throw new BadRequestException(BUDGET_LINES_NOT_FOUND);
  const keys = Array.from(new Set(given.map((id) => id.toLowerCase())));
  const rows: Array<{ id: string; nature: BudgetNature }> = keys.length === 0 ? [] : await manager.query(
    `SELECT id::text AS id, nature FROM spend_items
      WHERE tenant_id = app_current_tenant()${naturesAnd(null, BUDGET_NATURES)} AND id = ANY($1::uuid[])`,
    [keys],
  );
  if (rows.length !== keys.length) throw new BadRequestException(BUDGET_LINES_NOT_FOUND);
  const natureOf = new Map(rows.map((row) => [row.id.toLowerCase(), row.nature]));
  return {
    opex: given.filter((id) => natureOf.get(id.toLowerCase()) === 'opex'),
    capex: given.filter((id) => natureOf.get(id.toLowerCase()) === 'capex'),
  };
}

/** The answer of a replacement of the lines of both natures: what each nature's replacement wrote. */
export function joinReplacements(answers: Array<{ added?: number; removed?: number }>): { ok: true; added: number; removed: number } {
  return {
    ok: true,
    added: answers.reduce((sum, answer) => sum + (answer.added ?? 0), 0),
    removed: answers.reduce((sum, answer) => sum + (answer.removed ?? 0), 0),
  };
}

/** A line linked to a record, as the neutral segments list it. */
export type LinkedBudgetLine = { id: string; product_name: string; item_number: number; nature: BudgetNature; reference: string | null };

/**
 * The lines linked to a record, both natures in one list by title: the OPEX list's rows and the
 * CAPEX list's rows (whose title is `description`), each with its nature and its `BL-n` reference.
 */
export function joinLinkedLines(
  opex: { items: Array<{ id: string; product_name: string; item_number: number }> },
  capex: { items: Array<{ id: string; description: string; item_number: number }> },
): { items: LinkedBudgetLine[] } {
  const items: LinkedBudgetLine[] = [
    ...opex.items.map((row) => ({ id: row.id, product_name: row.product_name, item_number: row.item_number, nature: 'opex' as const, reference: budgetLineReference(row.item_number) })),
    ...capex.items.map((row) => ({ id: row.id, product_name: row.description, item_number: row.item_number, nature: 'capex' as const, reference: budgetLineReference(row.item_number) })),
  ];
  items.sort((a, b) => String(a.product_name ?? '').localeCompare(String(b.product_name ?? '')) || a.item_number - b.item_number);
  return { items };
}
