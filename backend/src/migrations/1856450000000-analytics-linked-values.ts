import { MigrationInterface, QueryRunner } from 'typeorm';

const LOG_PREFIX = '[Migration] Analytics linked values:';

/**
 * Linked values of an analytics dimension: the value chosen on a dimension proposes the value of
 * other fields of the budget line. Two tenant tables:
 *
 * - `analytics_linked_fields`: the fields a dimension fills, one row per field. `field` says which:
 *   `run_build` (the line's Run or build) or `dimension` (another dimension, `target_axis_id`). A
 *   field is filled by one dimension at most: one `run_build` row per tenant and one row per target
 *   dimension (the two partial unique indexes). A dimension never fills itself (CHECK). That a
 *   dimension filled by another fills nothing in turn is kept by the service, under the locks of
 *   both dimensions. A setting of the field itself (for example a value that must be followed)
 *   would be a column of this table.
 * - `analytics_linked_values`: the linked value of one value of the filling dimension for one of
 *   its fields, at most one per value and field (the primary key: the value names its dimension, the field its kind). Absent: no linked value.
 *   `run_build` holds the Run or build value, or `target_category_id` the value of the target
 *   dimension (exactly one of the two, CHECK). The row repeats its field's kind (`field`, part of
 *   the key to the field), so the database refuses a Run or build value on a dimension field and
 *   the reverse, whoever writes (the service, an import).
 *
 * The composite keys keep every row in its tenant and its dimensions, as `spend_item_analytics_values`
 * does: the field and the carrying value belong to the same dimension (`axis_id`) and the row has
 * its field's kind (`field`), and the target
 * value belongs to the field's target dimension (`target_axis_id`; MATCH SIMPLE leaves the Run or
 * build rows, which have none, to the first key). Deleting a field, a carrying value, a target
 * value or a dimension deletes its linked values (ON DELETE CASCADE); no budget line changes.
 *
 * RLS enabled and forced on both, with the policy `<table>_tenant_isolation` (USING and WITH CHECK).
 * The tables are new and hold nothing: no backfill. Every statement uses IF NOT EXISTS or drops
 * first: a second run changes nothing. down() drops both tables.
 */
export class AnalyticsLinkedValues1856450000000 implements MigrationInterface {
  name = 'AnalyticsLinkedValues1856450000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS analytics_linked_fields (
        id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        axis_id uuid NOT NULL,
        field text NOT NULL,
        target_axis_id uuid NULL,
        created_at timestamptz NOT NULL DEFAULT now(),
        CONSTRAINT analytics_linked_fields_field_check CHECK (field IN ('run_build', 'dimension')),
        CONSTRAINT analytics_linked_fields_target_check CHECK ((field = 'dimension') = (target_axis_id IS NOT NULL)),
        CONSTRAINT analytics_linked_fields_self_check CHECK (target_axis_id IS DISTINCT FROM axis_id),
        CONSTRAINT analytics_linked_fields_tenant_id_id_axis_id_field_key UNIQUE (tenant_id, id, axis_id, field),
        CONSTRAINT analytics_linked_fields_tenant_id_id_target_key UNIQUE (tenant_id, id, target_axis_id),
        CONSTRAINT analytics_linked_fields_target_key UNIQUE (tenant_id, target_axis_id),
        CONSTRAINT analytics_linked_fields_axis_fk FOREIGN KEY (tenant_id, axis_id)
          REFERENCES analytics_axes (tenant_id, id) ON DELETE CASCADE,
        CONSTRAINT analytics_linked_fields_target_axis_fk FOREIGN KEY (tenant_id, target_axis_id)
          REFERENCES analytics_axes (tenant_id, id) ON DELETE CASCADE
      )`);
    await queryRunner.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS uniq_analytics_linked_fields_run_build ON analytics_linked_fields (tenant_id) WHERE field = 'run_build'`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_analytics_linked_fields_axis ON analytics_linked_fields (tenant_id, axis_id)`,
    );

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS analytics_linked_values (
        tenant_id uuid NOT NULL DEFAULT app_current_tenant() REFERENCES tenants(id) ON DELETE CASCADE,
        field_id uuid NOT NULL,
        axis_id uuid NOT NULL,
        field text NOT NULL,
        category_id uuid NOT NULL,
        run_build run_build NULL,
        target_axis_id uuid NULL,
        target_category_id uuid NULL,
        CONSTRAINT analytics_linked_values_pkey PRIMARY KEY (tenant_id, field_id, axis_id, field, category_id),
        CONSTRAINT analytics_linked_values_one_check CHECK ((run_build IS NULL) <> (target_category_id IS NULL)),
        CONSTRAINT analytics_linked_values_field_check CHECK ((field = 'run_build') = (run_build IS NOT NULL)),
        CONSTRAINT analytics_linked_values_target_check CHECK ((target_axis_id IS NULL) = (target_category_id IS NULL)),
        CONSTRAINT analytics_linked_values_field_fk FOREIGN KEY (tenant_id, field_id, axis_id, field)
          REFERENCES analytics_linked_fields (tenant_id, id, axis_id, field) ON DELETE CASCADE,
        CONSTRAINT analytics_linked_values_field_target_fk FOREIGN KEY (tenant_id, field_id, target_axis_id)
          REFERENCES analytics_linked_fields (tenant_id, id, target_axis_id) ON DELETE CASCADE,
        CONSTRAINT analytics_linked_values_category_fk FOREIGN KEY (tenant_id, category_id, axis_id)
          REFERENCES analytics_categories (tenant_id, id, axis_id) ON DELETE CASCADE,
        CONSTRAINT analytics_linked_values_target_category_fk FOREIGN KEY (tenant_id, target_category_id, target_axis_id)
          REFERENCES analytics_categories (tenant_id, id, axis_id) ON DELETE CASCADE
      )`);
    // Every deleting key gets an index that leads with its columns (the primary key serves the field's).
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_analytics_linked_values_field_target ON analytics_linked_values (tenant_id, field_id, target_axis_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_analytics_linked_values_category ON analytics_linked_values (tenant_id, category_id, axis_id)`,
    );
    await queryRunner.query(
      `CREATE INDEX IF NOT EXISTS idx_analytics_linked_values_target ON analytics_linked_values (tenant_id, target_category_id, target_axis_id)`,
    );

    for (const table of ['analytics_linked_fields', 'analytics_linked_values']) {
      await queryRunner.query(`ALTER TABLE ${table} ENABLE ROW LEVEL SECURITY`);
      await queryRunner.query(`ALTER TABLE ${table} FORCE ROW LEVEL SECURITY`);
      await queryRunner.query(`DROP POLICY IF EXISTS ${table}_tenant_isolation ON ${table}`);
      await queryRunner.query(`
        CREATE POLICY ${table}_tenant_isolation ON ${table}
          USING (tenant_id = app_current_tenant())
          WITH CHECK (tenant_id = app_current_tenant())
      `);
    }

    console.log(`${LOG_PREFIX} analytics_linked_fields and analytics_linked_values ready`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS analytics_linked_values`);
    await queryRunner.query(`DROP TABLE IF EXISTS analytics_linked_fields`);
  }
}
