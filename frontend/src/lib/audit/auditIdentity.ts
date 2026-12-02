import { own } from './ownEntry';

/**
 * The fields that say which record an update is about, for tables whose record has no reference or
 * name to show in the detail's header. An update lists the fields it changed; these are shown too,
 * unchanged, once, ahead of them.
 */
const IDENTITY_FIELDS: Readonly<Record<string, readonly string[]>> = {
  // A freeze state: the year, the scope (OPEX, CAPEX, companies, departments) and the budget column.
  freeze_states: ['budget_year', 'scope', 'column'],
};

/**
 * The identity rows of an update of `table`, in the list's order: each field present and unchanged,
 * with its value (a changed one is already among the changed rows). `{}` for every other table.
 */
export function auditIdentity(
  table: string,
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): { identity?: Array<{ key: string; value: unknown }> } {
  const keys = own(IDENTITY_FIELDS, table);
  if (!keys) return {};
  const identity = identityRows(keys, before, after);
  return identity.length > 0 ? { identity } : {};
}

/** The rows of `keys` an update leaves unchanged, in that order, with their value. */
export function identityRows(
  keys: readonly string[],
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): Array<{ key: string; value: unknown }> {
  return keys
    .filter((key) => (key in before || key in after) && JSON.stringify(before[key]) === JSON.stringify(after[key]))
    .map((key) => ({ key, value: key in after ? after[key] : before[key] }));
}
