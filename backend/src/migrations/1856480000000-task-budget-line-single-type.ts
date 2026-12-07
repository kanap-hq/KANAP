import { MigrationInterface, QueryRunner } from 'typeorm';
import { withUpdatedAtTriggersDisabled } from '../common/updated-at-trigger';

const LOG = '[Migration] TaskBudgetLineSingleType:';

/** The label a task of a CAPEX line carried until this migration. */
const FORMER = 'capex_item';

/**
 * Refuses the former label on `tasks` once every task is relabelled: the functions and policies of
 * step 1 read any label other than `spend_item` and `contract` as an object out of the data-access
 * scope, so a task written `capex_item` afterwards (old code still serving, a write queued behind
 * the migration's lock, direct SQL) would be open to every limited person.
 */
const NO_FORMER_LABEL = 'tasks_related_object_type_not_capex_item';

type Replacement = { from: string; to: string; count: number };
type Patch = { signature: string; replacements: Replacement[] };

/** The lists of task types the data-access functions and policies name. */
const SCOPED_TYPES: Replacement = { from: `('spend_item', 'capex_item', 'contract')`, to: `('spend_item', 'contract')`, count: 0 };
const LINE_TYPES: Replacement = { from: `('spend_item', 'capex_item')`, to: `('spend_item')`, count: 0 };
const types = (scoped: number, line: number): Replacement[] => [
  ...(scoped > 0 ? [{ ...SCOPED_TYPES, count: scoped }] : []),
  { ...LINE_TYPES, count: line },
];

const REL_CT_JOIN = `LEFT JOIN contracts rel_ct ON rel_ct.id = t.related_object_id AND t.related_object_type = 'contract' AND rel_ct.tenant_id = t.tenant_id`;
const REL_CX_JOIN = `LEFT JOIN spend_items rel_cx ON rel_cx.id = t.related_object_id AND t.related_object_type = 'capex_item' AND rel_cx.tenant_id = t.tenant_id AND rel_cx.nature = 'capex'`;

/**
 * The nine functions whose body names `capex_item` (search index of the tasks, data-scoped access),
 * in their deployed text: search_index_refresh_tasks (1853960000000), data_access_task_visible and
 * data_access_searchable_task_ids (1854500000000), data_access_reference (1854800000000),
 * data_access_can_read (1855400000000), data_access_task_modifiable, data_access_tasks_placement,
 * data_access_expected_policies and data_access_sync_policies (1856250000000). Each replacement is
 * expected exactly `count` times.
 */
const PATCHES: Patch[] = [
  {
    // One join for a line of either nature: the line's name is indexed for both.
    signature: 'search_index_refresh_tasks(uuid,uuid[])',
    replacements: [
      { from: ` AND rel_si.tenant_id = t.tenant_id AND rel_si.nature = 'opex'`, to: ` AND rel_si.tenant_id = t.tenant_id`, count: 1 },
      { from: `rel_ct.name, rel_cx.product_name, `, to: `rel_ct.name, `, count: 1 },
      { from: `${REL_CT_JOIN}\n     ${REL_CX_JOIN}`, to: REL_CT_JOIN, count: 1 },
    ],
  },
  { signature: 'data_access_task_visible(uuid)', replacements: types(1, 1) },
  { signature: 'data_access_task_modifiable(uuid)', replacements: types(1, 1) },
  { signature: 'data_access_searchable_task_ids()', replacements: types(1, 1) },
  { signature: 'data_access_can_read(uuid,text,uuid)', replacements: types(1, 1) },
  { signature: 'data_access_tasks_placement()', replacements: types(0, 1) },
  {
    // `task_nature`: the nature of the line a visible task names, read like its reference (`task`)
    // without reading the line, so the tasks list shows OPEX or CAPEX for a line the person cannot
    // read, as the label did before.
    signature: 'data_access_reference(text,uuid)',
    replacements: [
      { from: `p_type NOT IN ('task', 'line_predecessor', 'line_successor')`, to: `p_type NOT IN ('task', 'task_nature', 'line_predecessor', 'line_successor')`, count: 1 },
      { from: `IF p_type = 'task' THEN`, to: `IF p_type IN ('task', 'task_nature') THEN`, count: 1 },
      { from: `IF v_type IN ('spend_item', 'capex_item') THEN`, to: `IF v_type = 'spend_item' THEN`, count: 1 },
      {
        from: `SELECT 'BL-' || i.item_number INTO v_reference`,
        to: `SELECT CASE WHEN p_type = 'task_nature' THEN i.nature ELSE 'BL-' || i.item_number END INTO v_reference`,
        count: 1,
      },
    ],
  },
  // The policy rows: both functions carry the same texts, so their fingerprints stay equal.
  { signature: 'data_access_expected_policies()', replacements: types(4, 4) },
  { signature: 'data_access_sync_policies()', replacements: types(4, 4) },
];

const occurrences = (text: string, part: string) => text.split(part).length - 1;

/**
 * A task of a budget line carries one label, `spend_item`, for a line of either nature (the nature
 * is the line's, `spend_items.nature`).
 *
 * 1. The nine functions that name `capex_item` are read back from the database and patched (their
 *    security mode, search path, owner and grants stay; the replacements are checked one by one and
 *    a body that is neither the expected one nor already patched stops the migration with nothing
 *    changed). The data-access policies are then synchronised: the four policies of `tasks` are
 *    recreated with the same meaning (they never read the nature: a task of a line follows the line
 *    under its own policy). Afterwards no function and no policy names `capex_item`. A later
 *    migration that copies the policy builders of 1856250000000 must drop `capex_item` from them
 *    (`data-access-task-single-type.spec.ts` reads the catalogue).
 * 2. `tasks.related_object_type` goes from `capex_item` to `spend_item`, tenant by tenant under row
 *    level security, with the modification date trigger of `tasks` disabled (the date stays) and no
 *    audit or history row. The search index trigger refreshes each relabelled task with the
 *    function of step 1; the tasks labelled `spend_item` on a CAPEX line, which the previous joins
 *    left unlinked, are refreshed as well. Logged per tenant and in total: the tasks relabelled, and
 *    the tasks whose label contradicted their line's nature before (hidden from the lists and the
 *    line's page until now, linked again from now on).
 *
 * 3. A check on `tasks` refuses `capex_item` from then on (`NO_FORMER_LABEL`). Old code that still
 *    writes the former label while or after the migration runs gets a refusal (SQLSTATE 23514, an
 *    error 500 for its request) instead of a task out of the data-access scope.
 *
 * Rerun-safe: a second run finds the functions patched, every policy in place, no task to relabel
 * and the check in place. down() drops the check, puts the bodies back, synchronises, and labels `capex_item` again the tasks of
 * the CAPEX lines (a task whose label contradicted its line before comes back with its line's
 * label). Old code still serving while up() runs: see the delivery notes of lot S4c in the PR.
 */
export class TaskBudgetLineSingleType1856480000000 implements MigrationInterface {
  name = 'TaskBudgetLineSingleType1856480000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const patched = await patchFunctions(queryRunner, false);
    await syncPolicies(queryRunner);
    await relabel(queryRunner, false, patched > 0);
    await refuseFormerLabel(queryRunner);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE tasks DROP CONSTRAINT IF EXISTS ${NO_FORMER_LABEL}`);
    await patchFunctions(queryRunner, true);
    await syncPolicies(queryRunner);
    await relabel(queryRunner, true, false);
  }
}

/** Patches (or restores) each function still in the other state; returns how many it changed. */
async function patchFunctions(queryRunner: QueryRunner, reverse: boolean): Promise<number> {
  let changed = 0;
  for (const patch of PATCHES) {
    const [found]: Array<{ body: string | null; definer: boolean | null; config: string[] | null }> = await queryRunner.query(
      `SELECT pg_get_functiondef(p.oid) AS body, p.prosecdef AS definer, p.proconfig AS config
         FROM (SELECT to_regprocedure($1) AS oid) r LEFT JOIN pg_proc p ON p.oid = r.oid`,
      [patch.signature],
    );
    if (!found?.body) throw new Error(`${LOG} ${patch.signature} is missing; nothing was changed`);
    const body = found.body;
    // A body that still names the former label is the body before this migration.
    const patched = !body.includes(`'${FORMER}'`);
    if (patched !== reverse) continue;
    let next = body;
    for (const { from, to, count } of patch.replacements) {
      const [source, target] = reverse ? [to, from] : [from, to];
      const seen = occurrences(next, source);
      if (seen !== count) {
        throw new Error(`${LOG} ${patch.signature}: expected ${count} occurrence(s) of ${JSON.stringify(source)}, found ${seen}; nothing was changed`);
      }
      next = next.split(source).join(target);
    }
    // `capex_items` (search entries of lines) and `capex_item_*` names are other words.
    if (!reverse && /capex_item(?![s_a-z])/.test(next)) {
      throw new Error(`${LOG} ${patch.signature} still names ${FORMER} once patched; nothing was changed`);
    }
    await queryRunner.query(next);
    const [after]: Array<{ definer: boolean; config: string[] | null }> = await queryRunner.query(
      `SELECT prosecdef AS definer, proconfig AS config FROM pg_proc WHERE oid = to_regprocedure($1)`,
      [patch.signature],
    );
    if (after?.definer !== found.definer || JSON.stringify(after?.config ?? null) !== JSON.stringify(found.config ?? null)) {
      throw new Error(`${LOG} ${patch.signature} lost its security mode or its search path`);
    }
    changed += 1;
  }
  console.log(`${LOG} ${changed} of ${PATCHES.length} functions ${reverse ? 'restored' : 'patched'}`);
  return changed;
}

/** Adds the check of `NO_FORMER_LABEL` when it is absent (it scans `tasks`, whatever the tenant). */
async function refuseFormerLabel(queryRunner: QueryRunner): Promise<void> {
  const [{ present }]: Array<{ present: boolean }> = await queryRunner.query(
    `SELECT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid = 'tasks'::regclass AND conname = $1) AS present`,
    [NO_FORMER_LABEL],
  );
  if (present) return;
  await queryRunner.query(
    `ALTER TABLE tasks ADD CONSTRAINT ${NO_FORMER_LABEL} CHECK (related_object_type IS DISTINCT FROM '${FORMER}')`,
  );
  console.log(`${LOG} tasks refuse the label ${FORMER} from now on (${NO_FORMER_LABEL})`);
}

async function syncPolicies(queryRunner: QueryRunner): Promise<void> {
  await queryRunner.query(`SET LOCAL lock_timeout = '5s'`);
  const before: Array<{ oid: string }> = await queryRunner.query(
    `SELECT p.oid::text AS oid FROM pg_policy p WHERE to_regrole('kanap_data_limited') = ANY (p.polroles)`,
  );
  await queryRunner.query(`SELECT data_access_sync_policies()`);
  const [after]: Array<{ present: boolean; policies: number; recreated: number }> = await queryRunner.query(
    `SELECT to_regrole('kanap_data_limited') IS NOT NULL AS present,
            count(p.oid)::int AS policies,
            (count(p.oid) FILTER (WHERE NOT (p.oid::text = ANY ($1::text[]))))::int AS recreated
       FROM (SELECT 1) one
       LEFT JOIN pg_policy p ON to_regrole('kanap_data_limited') = ANY (p.polroles)`,
    [before.map((row) => row.oid)],
  );
  await queryRunner.query(`SET LOCAL lock_timeout = DEFAULT`);
  console.log(`${LOG} limited role ${after?.present ? `present, ${after.policies} policies in place, ${after.recreated} recreated` : 'absent, no policy created'}`);
}

/**
 * `contradictions`: count the tasks whose label contradicts their line's nature, on the run that
 * patches the functions only (afterwards every task of a CAPEX line is labelled `spend_item`).
 */
async function relabel(queryRunner: QueryRunner, reverse: boolean, contradictions: boolean): Promise<void> {
  const [{ found }]: Array<{ found: string | null }> = await queryRunner.query(
    `SELECT current_setting('app.current_tenant', true) AS found`,
  );
  const tenants: Array<{ id: string; slug: string | null }> = await queryRunner.query(
    `SELECT id::text AS id, slug FROM tenants ORDER BY created_at ASC, id ASC`,
  );
  const totals = { relabelled: 0, opexOnCapex: 0, capexOnOpex: 0, tenants: 0 };
  // No `finally`: after a failed statement the transaction is aborted and the setting, local to
  // it, leaves with it.
  await withUpdatedAtTriggersDisabled(queryRunner, ['tasks'], async () => {
    for (const tenant of tenants) {
      await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
      let opexOnCapex = 0;
      let capexOnOpex = 0;
      let relabelled: number;
      if (!reverse) {
        // Before the rewrite: the tasks whose label contradicts their line's nature.
        const [contradicting]: Array<{ opex_on_capex: string[]; capex_on_opex: number }> = await queryRunner.query(
          `SELECT coalesce(array_agg(t.id::text) FILTER (WHERE t.related_object_type = 'spend_item' AND i.nature = 'capex'), '{}') AS opex_on_capex,
                  (count(*) FILTER (WHERE t.related_object_type = $2 AND i.nature = 'opex'))::int AS capex_on_opex
             FROM tasks t
             JOIN spend_items i ON i.id = t.related_object_id AND i.tenant_id = t.tenant_id
            WHERE t.tenant_id = $1 AND t.related_object_type IN ('spend_item', $2) AND $3::boolean`,
          [tenant.id, FORMER, contradictions],
        );
        opexOnCapex = contradicting.opex_on_capex.length;
        capexOnOpex = contradicting.capex_on_opex;
        const [row]: Array<{ n: number }> = await queryRunner.query(
          `WITH changed AS (
             UPDATE tasks SET related_object_type = 'spend_item'
              WHERE tenant_id = $1 AND related_object_type = $2
             RETURNING 1
           )
           SELECT count(*)::int AS n FROM changed`,
          [tenant.id, FORMER],
        );
        relabelled = row.n;
        // Relabelled tasks were refreshed by their trigger; these were left as they were.
        if (opexOnCapex > 0) {
          await queryRunner.query(`SELECT search_index_refresh_tasks($1::uuid, $2::uuid[])`, [tenant.id, contradicting.opex_on_capex]);
        }
      } else {
        const [row]: Array<{ n: number }> = await queryRunner.query(
          `WITH changed AS (
             UPDATE tasks t SET related_object_type = $2
               FROM spend_items i
              WHERE t.tenant_id = $1 AND t.related_object_type = 'spend_item'
                AND i.id = t.related_object_id AND i.tenant_id = t.tenant_id AND i.nature = 'capex'
             RETURNING 1
           )
           SELECT count(*)::int AS n FROM changed`,
          [tenant.id, FORMER],
        );
        relabelled = row.n;
      }
      if (relabelled + opexOnCapex + capexOnOpex === 0) continue;
      totals.relabelled += relabelled;
      totals.opexOnCapex += opexOnCapex;
      totals.capexOnOpex += capexOnOpex;
      totals.tenants += 1;
      console.log(reverse
        ? `${LOG} tenant ${tenant.slug ?? '(unknown)'} (${tenant.id}): ${relabelled} task(s) of CAPEX lines labelled ${FORMER} again`
        : `${LOG} tenant ${tenant.slug ?? '(unknown)'} (${tenant.id}): ${relabelled} task(s) relabelled spend_item; `
          + `label contradicting the line before: ${opexOnCapex} spend_item on a CAPEX line, ${capexOnOpex} ${FORMER} on an OPEX line`);
    }
  });
  await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);
  console.log(reverse
    ? `${LOG} down: ${totals.relabelled} task(s) labelled ${FORMER} again in ${totals.tenants} tenant(s)`
    : `${LOG} ${totals.relabelled} task(s) relabelled in ${totals.tenants} tenant(s); `
      + `${totals.opexOnCapex + totals.capexOnOpex} task(s) whose label contradicted their line (${totals.opexOnCapex} spend_item on a CAPEX line, `
      + `${totals.capexOnOpex} ${FORMER} on an OPEX line) are linked again`);
}
