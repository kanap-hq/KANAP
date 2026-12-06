import { MigrationInterface, QueryRunner } from 'typeorm';
import { syncUpdatedAtTrigger } from '../common/updated-at-trigger';
// The live presenter on purpose: an update dates its record when the History tab shows it as a
// change, and the date follows what the page shows on the day of the installation. Only which rows
// a record reads is frozen below.
import { historyShowsRow } from '../audit/record-dating';

const LOG = '[migration 1856460000000 contributor-updated-at]';
const TABLE = 'portfolio_team_member_configs';

/**
 * Which audit rows date a contributor, as `audit/record-dating.ts` read them when this migration
 * was written: its own label, read by `record_id` (its own creation and deletion date nothing).
 * A contributor has no child. `__tests__/record-dates-from-history.integration.spec.ts` compares
 * this copy with the code.
 */
type Dating = {
  own: readonly string[];
  byRecord?: readonly string[];
  byParent?: readonly string[];
  byPayload?: Readonly<Record<string, readonly string[]>>;
};

const DATING: Readonly<Record<string, Dating>> = {
  [TABLE]: { own: [TABLE] },
};

type Candidate = {
  record_id: string;
  audit_id: string;
  audit_record_id: string | null;
  action: string;
  table_name: string;
  before_json: unknown;
  after_json: unknown;
  rn: number;
};

/**
 * The audit rows that could date a batch of contributors (`$2`, ids) in the tenant `$1`: their own
 * rows other than their creation and deletion, newest first, the rows `$3 < rn <= $3 + $4` of
 * each record; on the index of the history page, `(tenant_id, record_id, created_at)`. The
 * payloads of the updates are read for the rows returned only.
 */
const CANDIDATES_SQL = `
  WITH recs AS (
    SELECT t.id FROM public.${TABLE} t WHERE t.tenant_id = $1 AND t.id = ANY($2::uuid[])
  ), kept AS (
    SELECT r.id AS record_id, a.id AS audit_id,
           row_number() OVER (PARTITION BY r.id ORDER BY a.created_at DESC, a.id DESC)::int AS rn
      FROM recs r
      JOIN audit_log a ON a.tenant_id = $1 AND a.record_id = r.id
     WHERE a.table_name = ANY($5::text[]) AND a.action NOT IN ('create', 'delete')
  )
  SELECT k.record_id, k.audit_id, k.rn, a.record_id AS audit_record_id, a.action, a.table_name,
         CASE WHEN a.action = 'update' THEN a.before_json END AS before_json,
         CASE WHEN a.action = 'update' THEN a.after_json END AS after_json
    FROM kept k JOIN audit_log a ON a.tenant_id = $1 AND a.id = k.audit_id
   WHERE k.rn > $3 AND k.rn <= $3 + $4
   ORDER BY k.record_id, k.rn`;

/**
 * The modification date of a contributor, kept by the database from now on (the trigger
 * `portfolio_team_member_configs_updated_at`, placed here by `syncUpdatedAtTrigger` from the
 * inventory `common/updated-at.inventory.ts`), and the date of the contributors that exist set
 * to what their History tab shows.
 *
 * Until this release the service wrote the date itself at every save, a save that changed nothing
 * included: the stored date is no modification date. Each contributor takes the date of the
 * latest entry its History tab shows (an update shown as no change dates nothing,
 * `historyShowsRow`), or its creation date when it has none; never earlier than its creation,
 * never past `now()`. Unlike migrations 1856277000000 and 1856360000000, a date may move back: it
 * was the time of the last save, not of the last change. Every write of a contributor went
 * through its service, which writes its audit row, so its entries hold every change.
 *
 * The same procedure as 1856360000000, copied rather than imported (a migration is frozen): tenant
 * by tenant with `app.current_tenant` set (transaction-local), RLS left ENABLE + FORCE; batches of
 * `batchSize` ids, `perRecord` rows per record, one write per batch that names `updated_at` alone
 * (the trigger compares the other columns and stays still). A contributor has no search entry.
 * Counts logged: the contributors dated later, the ones dated back.
 *
 * Rerun-safe: a second run finds every date already the one it computes and writes nothing. A
 * table missing, or without its `updated_at`, is skipped with a log line.
 */
export class ContributorUpdatedAt1856460000000 implements MigrationInterface {
  name = 'ContributorUpdatedAt1856460000000';
  /** The correspondence this migration applies; its spec compares it with the dating code. */
  readonly dating = DATING;
  /** Records per read and write; the spec lowers it to run several batches on a few records. */
  batchSize = 500;
  /** Audit rows read per record at a time; a record whose rows read are all hidden reads the next ones. */
  perRecord = 50;

  public async up(queryRunner: QueryRunner): Promise<void> {
    const started = Date.now();
    const outcome = await syncUpdatedAtTrigger(queryRunner, TABLE);
    console.log(`${LOG} trigger ${TABLE}_updated_at: ${outcome}`);
    if (outcome !== 'placed') {
      console.warn(`${LOG} ${TABLE}: no trigger, dates left as they are`);
      return;
    }

    const [{ found }]: Array<{ found: string | null }> = await queryRunner.query(
      `SELECT current_setting('app.current_tenant', true) AS found`,
    );
    const tenants: Array<{ id: string }> = await queryRunner.query(`SELECT id FROM tenants ORDER BY created_at ASC, id ASC`);
    let later = 0;
    let earlier = 0;
    // No `finally`: after a failed statement the transaction is aborted, a reset would fail in turn
    // and hide the cause; the setting is transaction-local and leaves with the rolled back transaction.
    for (const tenant of tenants) {
      await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [tenant.id]);
      let after: string | null = null;
      for (;;) {
        const batch: Array<{ id: string }> = await queryRunner.query(
          `SELECT id FROM public.${TABLE} WHERE tenant_id = $1 AND ($2::uuid IS NULL OR id > $2::uuid) ORDER BY id LIMIT $3`,
          [tenant.id, after, this.batchSize],
        );
        if (batch.length === 0) break;
        after = batch[batch.length - 1].id;
        const ids = batch.map((row) => row.id);
        const picked = await this.pick(queryRunner, tenant.id, ids);
        const [{ forward, back }]: Array<{ forward: number; back: number }> = await queryRunner.query(
          `WITH target AS (
             SELECT t.id, t.updated_at AS was, LEAST(GREATEST(t.created_at, a.created_at), now()) AS at
               FROM public.${TABLE} t
               LEFT JOIN unnest($2::uuid[], $3::uuid[]) AS p(record_id, audit_id) ON p.record_id = t.id
               LEFT JOIN audit_log a ON a.tenant_id = $1 AND a.id = p.audit_id
              WHERE t.tenant_id = $1 AND t.id = ANY($4::uuid[])
           ), changed AS (
             UPDATE public.${TABLE} t SET updated_at = g.at
               FROM target g
              WHERE t.tenant_id = $1 AND t.id = g.id AND t.updated_at IS DISTINCT FROM g.at
             RETURNING g.at > g.was AS forward
           )
           SELECT count(*) FILTER (WHERE forward)::int AS forward, count(*) FILTER (WHERE NOT forward)::int AS back FROM changed`,
          [tenant.id, Array.from(picked.keys()), Array.from(picked.values()), ids],
        );
        later += forward;
        earlier += back;
        if (batch.length < this.batchSize) break;
      }
    }
    await queryRunner.query(`SELECT set_config('app.current_tenant', $1, true)`, [found ?? '']);

    console.log(`${LOG} ${TABLE}: ${later} contributor(s) dated later, ${earlier} dated back, in ${tenants.length} tenant(s), ${Date.now() - started} ms`);
  }

  /**
   * The audit row that dates each contributor of the batch: its latest row the history shows, read
   * `perRecord` rows at a time; the next rows are read only for the records whose rows read so far
   * are all hidden (updates shown as no change).
   */
  private async pick(queryRunner: QueryRunner, tenantId: string, ids: string[]): Promise<Map<string, string>> {
    const picked = new Map<string, string>();
    let pending = ids;
    for (let offset = 0; pending.length > 0; offset += this.perRecord) {
      const candidates: Candidate[] = await queryRunner.query(CANDIDATES_SQL, [tenantId, pending, offset, this.perRecord, this.dating[TABLE].own]);
      const full = new Set<string>();
      for (const row of candidates) {
        if (row.rn === offset + this.perRecord) full.add(row.record_id);
        if (picked.has(row.record_id)) continue;
        const shown = row.action !== 'update' || historyShowsRow(TABLE, {
          table: row.table_name,
          recordId: row.audit_record_id,
          action: row.action,
          before: row.before_json,
          after: row.after_json,
        }, row.record_id);
        if (shown) picked.set(row.record_id, row.audit_id);
      }
      pending = Array.from(full).filter((id) => !picked.has(id));
    }
    return picked;
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The trigger goes; the dates stay: the date each row had before is not kept anywhere.
    await queryRunner.query(`DROP TRIGGER IF EXISTS ${TABLE}_updated_at ON public.${TABLE}`);
  }
}
