import { EntityManager } from 'typeorm';

/**
 * Data-scoped access, controlled disclosure (planning/data-scoped-access/spec.md §5.2, §6.6): the
 * chargeback report of a company covered by the person's company nodes charges it shares of lines
 * the person cannot read. The shares are computed in TypeScript (`allocation-calculator.service.ts`),
 * so the report reads every line of the year in one window outside the limited role, then shows
 * only what §5.2 allows.
 *
 * It also computes the coverage of a contract on all its lines (`contracts/contract-budget.ts`,
 * §5.4 "Chiffres d'un objet visible"): the page and the list read the linked lines' amounts there,
 * then keep the per-contract aggregates and the amounts of the lines the person reads.
 *
 * It also tells whether another attachment row still names a stored file before the file is
 * deleted (`common/storage-path-refs.ts`): every row counts, and only the caller's paths come back.
 *
 * It also counts the records that hold a department in its company or a stream in its category
 * before either moves (`common/record-membership-moves.ts`): only the counts come back.
 *
 * It also computes the costs of a project or a request on all their budget lines
 * (`portfolio/portfolio-costs.service.ts`): the total stays whole, the lines the person reads come
 * back by name, the others as one count and one amount per year.
 *
 * It also takes the photo of a project's budget on all its lines
 * (`portfolio/portfolio-cost-baselines.service.ts`): the photo is written after the window, whole,
 * and every reading masks the lines the person does not read.
 *
 * It also reads, before the row a covered member's time is valued at is chosen on a project's link,
 * whether another link of the project already values them (`portfolio/portfolio-cost-writes.service.ts`):
 * one row per member and project, whoever reads the other line; the refusal names none.
 *
 * `withFullDataAccess` is that window, and the only code besides `data_access_apply` that changes
 * the role (inventory: `data-access-inventory.spec.ts`, which also checks its two callers: the
 * chargeback report and the contract coverage):
 * - it opens a savepoint, makes it read only (`transaction_read_only`), leaves the limited role
 *   (`RESET ROLE`), runs `read`;
 * - then rolls back to the savepoint, which restores the limited role and the read-write mode as
 *   they were (PostgreSQL undoes a subtransaction's settings when it rolls back), and checks that
 *   the role is back. The `app.da_*` settings and the tenant never change.
 * A write inside the window fails (SQLSTATE 25006), and the window closes the same way after an
 * error: the transaction goes on under the limited role.
 *
 * Outside a limited transaction there is nothing to leave: `read` runs as it is, on the same manager.
 */

const LIMITED_ROLE = 'kanap_data_limited';
const SAVEPOINT = 'data_access_full_read';

/** The window did not give the limited role back: the request must not go on. */
export class FullDataAccessRestoreError extends Error {
  constructor(role: string | null) {
    super(`withFullDataAccess: the role after the window is ${String(role)}, expected ${LIMITED_ROLE}.`);
    this.name = 'FullDataAccessRestoreError';
  }
}

async function currentRole(manager: EntityManager): Promise<string | null> {
  const rows = await manager.query(`SELECT current_setting('role', true) AS role`);
  return rows?.[0]?.role ?? null;
}

export async function withFullDataAccess<T>(manager: EntityManager, read: (manager: EntityManager) => Promise<T>): Promise<T> {
  const runner = manager.queryRunner;
  if (!runner || !runner.isTransactionActive) {
    throw new Error('withFullDataAccess runs inside a transaction.');
  }
  if ((await currentRole(manager)) !== LIMITED_ROLE) return read(manager);

  // One round trip: the savepoint, read only, then out of the limited role.
  await manager.query(`SAVEPOINT ${SAVEPOINT}; SET LOCAL transaction_read_only = on; RESET ROLE`);
  let result: T;
  try {
    result = await read(manager);
  } finally {
    await manager.query(`ROLLBACK TO SAVEPOINT ${SAVEPOINT}; RELEASE SAVEPOINT ${SAVEPOINT}`);
    const role = await currentRole(manager);
    if (role !== LIMITED_ROLE) throw new FullDataAccessRestoreError(role);
  }
  return result;
}
