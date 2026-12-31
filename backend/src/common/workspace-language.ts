import type { EntityManager } from 'typeorm';
import { csvLanguage } from './csv-sheet/language';
import { languageOf } from './csv-sheet/request-options';
import { SEED_LANGUAGES, TENANT_LANGUAGE_METADATA_KEY, tenantSeedLanguage, type SeedLanguage } from '../analytics/recommended-dimensions.seed';

/**
 * The language of a text written for a workspace and for nobody in particular: its own (`tenants.metadata.language`,
 * set at its creation); otherwise the one most of its enabled users chose (`users.locale`), the first in
 * `SEED_LANGUAGES` on a tie; otherwise English.
 */
export async function workspaceLanguage(mg: EntityManager, tenantId: string): Promise<SeedLanguage> {
  const [tenant]: Array<{ metadata: unknown }> = await mg.query(`SELECT metadata FROM tenants WHERE id = $1`, [tenantId]);
  const metadata = tenant?.metadata && typeof tenant.metadata === 'object' ? (tenant.metadata as Record<string, unknown>) : {};
  if (metadata[TENANT_LANGUAGE_METADATA_KEY]) return tenantSeedLanguage(metadata);
  const rows: Array<{ locale: SeedLanguage; n: number }> = await mg.query(
    `SELECT lower(split_part(locale, '-', 1)) AS locale, count(*)::int AS n FROM users
      WHERE tenant_id = $1 AND status = 'enabled' AND lower(split_part(locale, '-', 1)) IN ('en', 'fr', 'de', 'es')
      GROUP BY 1`,
    [tenantId],
  );
  return rows.sort((a, b) => b.n - a.n || SEED_LANGUAGES.indexOf(a.locale) - SEED_LANGUAGES.indexOf(b.locale))[0]?.locale ?? 'en';
}

/**
 * The language of a text a person has written into the workspace: the one their screen sends, else the one they
 * chose (`users.locale`), else the workspace's, which is also that of a task nobody runs.
 */
export async function writingLanguage(mg: EntityManager, tenantId: string, userId: string | null | undefined, requested?: unknown): Promise<SeedLanguage> {
  if (requested != null && requested !== '') return languageOf(mg, tenantId, null, requested);
  const [person]: Array<{ locale: string | null }> = userId ? await mg.query(`SELECT locale FROM users WHERE tenant_id = $1 AND id = $2`, [tenantId, userId]) : [];
  return person?.locale ? csvLanguage(person.locale) : workspaceLanguage(mg, tenantId);
}
