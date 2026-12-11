import { MigrationInterface, QueryRunner } from 'typeorm';
import { dropUpdatedAtTriggers, syncUpdatedAtTrigger, withUpdatedAtTriggersDisabled } from '../common/updated-at-trigger';

const LOG = '[Migration] AnalyticsDefaultDimensionOrdinary:';

/**
 * The label the screens showed for the unnamed default dimension, by tenant language, frozen on the
 * day of this migration: it becomes that dimension's name.
 */
const UNNAMED_LABELS: Readonly<Record<string, string>> = {
  en: 'Analytics dimension',
  fr: 'Dimension analytique',
  de: 'Analysedimension',
  es: 'Dimensión analítica',
};

/** The cost pool's name in the four languages of the recommended dimensions, frozen likewise. */
const COST_POOL_NAMES = ['cost pool', 'nature de coût', 'kostenart', 'tipo de coste'];

const COST_POOL_CODE = 'cost_pool';
const OLD_DEFAULT_CODE = 'default';

/** `tenants.metadata.language` as the seed reads it (`fr-FR` gives `fr`); English otherwise. */
function tenantLanguage(raw: unknown): string {
  const base = String(raw ?? '').trim().toLowerCase().split(/[-_]/, 1)[0];
  return base in UNNAMED_LABELS ? base : 'en';
}

const SPELLED_LETTERS: Record<string, string> = { 'œ': 'oe', 'æ': 'ae', 'ß': 'ss', 'ø': 'o' };

/** The code the dimension screen proposes from a name (`proposeDimensionCode`), frozen likewise. */
function codeFromName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[œæßø]/g, (letter) => SPELLED_LETTERS[letter])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9_-]/g, '')
    .replace(/-{2,}/g, '-')
    .replace(/^[_-]+/, '')
    .slice(0, 40)
    .replace(/[_-]+$/, '');
}

/** A name without the ` (2)` a seed adds when another dimension holds the name, lower case. */
function baseName(name: string): string {
  return name.replace(/\s*\(\d+\)\s*$/, '').trim().toLowerCase();
}

/** `base`, else `base-2`, `base-3`…, within the 40 characters of a code, not in `taken`. */
function freeCode(base: string, taken: ReadonlySet<string>): string {
  const stem = base || 'dimension';
  for (let attempt = 1; ; attempt += 1) {
    const suffix = attempt === 1 ? '' : `-${attempt}`;
    const candidate = `${stem.slice(0, 40 - suffix.length).replace(/[_-]+$/, '')}${suffix}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** `name`, else `name (2)`, `name (3)`…, not in `taken` (lower case). */
function freeName(name: string, taken: ReadonlySet<string>): string {
  for (let attempt = 1; ; attempt += 1) {
    const candidate = attempt === 1 ? name : `${name} (${attempt})`;
    if (!taken.has(candidate.toLowerCase())) return candidate;
  }
}

interface DefaultAxisRow {
  id: string;
  tenant_id: string;
  code: string;
  name: string | null;
  language: unknown;
}

/**
 * The default analytics dimension becomes an ordinary dimension (chantier DD of 26.12.2):
 *
 * - each tenant's default dimension without a name takes the label the screens showed for it, in the
 *   tenant's language; one still coded `default` takes `cost_pool` when it is named as the cost pool
 *   in one of the four languages and no other dimension holds that code, else a code drawn from its
 *   name (suffixed on a collision). A code the tenant changed is kept. The dimensions' dates are kept:
 *   no person changed them;
 * - `analytics_axes.is_default`, its two checks, its applies-to check and its one-per-tenant index
 *   go; every dimension has a name (`name` NOT NULL);
 * - the dormant `spend_items.analytics_category_id` (neither read nor written since lot Z1), its
 *   indexes and its foreign key go. Its non-empty cells are counted in the log.
 *
 * Idempotent: a rerun finds no `is_default` column and no `analytics_category_id` column. It refuses
 * `down()`: a backup precedes the upgrade.
 */
export class AnalyticsDefaultDimensionOrdinary1856540000000 implements MigrationInterface {
  name = 'AnalyticsDefaultDimensionOrdinary1856540000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    const columnExists = async (table: string, column: string) => {
      const [row] = await queryRunner.query(
        `SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
        [table, column],
      );
      return !!row;
    };

    if (await columnExists('analytics_axes', 'is_default')) {
      await queryRunner.query(`ALTER TABLE analytics_axes DISABLE ROW LEVEL SECURITY`);
      try {
        await withUpdatedAtTriggersDisabled(queryRunner, ['analytics_axes'], async () => {
          const defaults: DefaultAxisRow[] = await queryRunner.query(
            `SELECT a.id::text AS id, a.tenant_id::text AS tenant_id, a.code, a.name, t.metadata->>'language' AS language
               FROM analytics_axes a
               JOIN tenants t ON t.id = a.tenant_id
              WHERE a.is_default
              ORDER BY a.tenant_id, a.id`,
          );
          let named = 0;
          let costPool = 0;
          let fromName = 0;
          for (const axis of defaults) {
            const others: Array<{ code: string; name: string | null }> = await queryRunner.query(
              `SELECT lower(code) AS code, lower(name) AS name FROM analytics_axes WHERE tenant_id = $1::uuid AND id <> $2::uuid`,
              [axis.tenant_id, axis.id],
            );
            let name = axis.name;
            if (!name) {
              name = freeName(UNNAMED_LABELS[tenantLanguage(axis.language)], new Set(others.flatMap((row) => (row.name ? [row.name] : []))));
              named += 1;
            }
            let code = axis.code;
            if (code.toLowerCase() === OLD_DEFAULT_CODE) {
              const codes = new Set(others.map((row) => row.code));
              if (COST_POOL_NAMES.includes(baseName(name)) && !codes.has(COST_POOL_CODE)) {
                code = COST_POOL_CODE;
                costPool += 1;
              } else {
                code = freeCode(codeFromName(name), codes);
                fromName += 1;
              }
            }
            if (name !== axis.name || code !== axis.code) {
              await queryRunner.query(
                `UPDATE analytics_axes SET name = $3, code = $4 WHERE tenant_id = $1::uuid AND id = $2::uuid`,
                [axis.tenant_id, axis.id, name, code],
              );
            }
          }
          console.log(`${LOG} ${defaults.length} default dimension(s): ${named} named, ${costPool} coded cost_pool, ${fromName} coded from their name`);
        });
      } finally {
        await queryRunner.query(`ALTER TABLE analytics_axes ENABLE ROW LEVEL SECURITY`);
        await queryRunner.query(`ALTER TABLE analytics_axes FORCE ROW LEVEL SECURITY`);
      }

      await queryRunner.query(`ALTER TABLE analytics_axes DROP CONSTRAINT IF EXISTS analytics_axes_name_required_check`);
      await queryRunner.query(`ALTER TABLE analytics_axes DROP CONSTRAINT IF EXISTS analytics_axes_default_enabled_check`);
      await queryRunner.query(`ALTER TABLE analytics_axes DROP CONSTRAINT IF EXISTS analytics_axes_default_applies_check`);
      await queryRunner.query(`DROP INDEX IF EXISTS uniq_analytics_axes_tenant_default`);
      const dropped = await dropUpdatedAtTriggers(queryRunner, ['analytics_axes']);
      await queryRunner.query(`ALTER TABLE analytics_axes DROP COLUMN is_default`);
      if (dropped.length > 0) await syncUpdatedAtTrigger(queryRunner, 'analytics_axes');
    }
    await queryRunner.query(`ALTER TABLE analytics_axes ALTER COLUMN name SET NOT NULL`);

    if (await columnExists('spend_items', 'analytics_category_id')) {
      await queryRunner.query(`ALTER TABLE spend_items DISABLE ROW LEVEL SECURITY`);
      try {
        const [{ n }] = await queryRunner.query(`SELECT count(*)::int AS n FROM spend_items WHERE analytics_category_id IS NOT NULL`);
        console.log(`${LOG} spend_items.analytics_category_id: ${n} non-empty cell(s) dropped`);
      } finally {
        await queryRunner.query(`ALTER TABLE spend_items ENABLE ROW LEVEL SECURITY`);
        await queryRunner.query(`ALTER TABLE spend_items FORCE ROW LEVEL SECURITY`);
      }
      await queryRunner.query(`ALTER TABLE spend_items DROP CONSTRAINT IF EXISTS spend_items_analytics_category_fk`);
      await queryRunner.query(`DROP INDEX IF EXISTS idx_spend_items_tenant_category`);
      await queryRunner.query(`DROP INDEX IF EXISTS ix_fk_spend_items_analytics_category_id`);
      const dropped = await dropUpdatedAtTriggers(queryRunner, ['spend_items']);
      await queryRunner.query(`ALTER TABLE spend_items DROP COLUMN analytics_category_id`);
      if (dropped.length > 0) await syncUpdatedAtTrigger(queryRunner, 'spend_items');
    }
  }

  public async down(): Promise<void> {
    throw new Error('AnalyticsDefaultDimensionOrdinary1856540000000 cannot be reverted: restore the backup taken before the upgrade.');
  }
}
