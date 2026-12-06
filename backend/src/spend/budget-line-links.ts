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

/**
 * The ids of a replacement of the lines linked to a record, by the nature of their line, read under
 * the person's access. An id that names no line they read goes with the OPEX ones, whose
 * replacement refuses it as a missing line (400). Each nature's replacement then keeps the order
 * and form of the ids given.
 */
export async function budgetLineIdsByNature(manager: EntityManager, ids: unknown): Promise<Record<BudgetNature, string[]>> {
  const given = (Array.isArray(ids) ? ids : []).map((id) => String(id ?? ''));
  const keys = Array.from(new Set(given.map((id) => id.trim().toLowerCase()).filter(Boolean)));
  const rows: Array<{ id: string; nature: BudgetNature }> = keys.length === 0 ? [] : await manager.query(
    `SELECT id::text AS id, nature FROM spend_items
      WHERE tenant_id = app_current_tenant()${naturesAnd(null, BUDGET_NATURES)} AND id::text = ANY($1::text[])`,
    [keys],
  );
  const capex = new Set(rows.filter((row) => row.nature === 'capex').map((row) => row.id));
  return {
    opex: given.filter((id) => !capex.has(id.trim().toLowerCase())),
    capex: given.filter((id) => capex.has(id.trim().toLowerCase())),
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
