import type { EntityManager } from 'typeorm';
import { applicationParticipantCondition } from '../auth/business-contributor-scope';
import type { ApplicationsAccess } from './vulnerabilities.service';
import { applicationDeclaredLinksSql, assetLinksSql, countedNumbersSql, openRowSql, type RowAliases } from './vulnerability-reach-counts';
import { VERSION_PRECISION } from './vulnerability-rules';

/**
 * A row that may already be fixed: it is open for a link without an exact number, and the fix came inside
 * the version's own branch (version `23.4`, fixed in `23.4.88.1429`), so the number alone would settle it.
 * It stays open and counted like any other. Every screen and tool asks it here.
 *
 * Nothing is said when the number would not settle it: a fix in another branch (`23.40.1`), a row without
 * version, or a product compared at its branch (`VERSION_PRECISION`), whose fixes keep the same number.
 */
type VersionAliases = Pick<RowAliases, 'row' | 'technology' | 'version'>;
const ROW: VersionAliases = { row: 'tv', technology: 't', version: 'v' };

const BRANCH_PRODUCTS = `ARRAY[${Object.keys(VERSION_PRECISION).map((product) => `'${product}'`).join(', ')}]::text[]`;

/** A number without case, spaces or the `v` some publishers write before it. */
const cleanSql = (number: string) => `regexp_replace(lower(btrim(${number})), '^v(?=[0-9])', '')`;

/** The fix goes on from the version, at a boundary: the prefixes of `installedVersionFits` (`technologies/installed-version.ts`). */
function fixInBranchSql(a: VersionAliases): string {
  const fix = cleanSql(`${a.row}.verdict_fixed_version`);
  return `(${a.row}.verdict_fixed_version IS NOT NULL AND ${a.row}.technology_version_id IS NOT NULL
            AND NOT COALESCE(${a.technology}.cpe_products && ${BRANCH_PRODUCTS}, false)
            AND EXISTS (SELECT 1 FROM (SELECT ${cleanSql('p')} AS prefix FROM unnest(CASE WHEN cardinality(${a.version}.build_prefixes) > 0 THEN ${a.version}.build_prefixes
                                         ELSE ARRAY[${a.version}.cpe_version, split_part(btrim(${a.version}.label), ' ', 1)] END) p) b
                         WHERE b.prefix <> '' AND starts_with(${fix}, b.prefix) AND substr(${fix}, length(b.prefix) + 1) ~ '^[^0-9]'))`;
}

/** The row may already be fixed on one of the links it counts. */
export function mayBeFixedRowSql(a: VersionAliases = ROW): string {
  const counted = countedNumbersSql(a);
  return `(${openRowSql(a.row)} AND '' = ANY(COALESCE(${a.row}.concerned_versions, '{}')) AND '' <> ALL(${a.row}.cleared_versions)
            AND ${fixInBranchSql(a)} AND (${counted} IS NULL OR '' = ANY(${counted})))`;
}

/** The row may already be fixed on a link of number `number` (an expression, null without a number). */
export const mayBeFixedLinkSql = (number: string, a: VersionAliases = ROW) => `(${number} IS NULL AND ${mayBeFixedRowSql(a)})`;

/** The first names, and how many there are in all. */
export type NamedRecords = { names: string[]; total: number };

/** One exact number of a version in use, null for the links without one, with the assets and the applications that say it. */
export type NumberInUse = {
  technology_id: string;
  technology_version_id: string | null;
  installed_version: string | null;
  assets: NamedRecords;
  /** Those that declare the version themselves, among those the user reads. */
  applications: NamedRecords;
};

/**
 * The exact numbers in use of these technologies, in service, the links without one first; `unknown`
 * keeps those alone. Three names each.
 */
export async function numbersInUse(
  mg: Pick<EntityManager, 'query'>, tenantId: string, technologyIds: string[], access: ApplicationsAccess, unknown = false,
): Promise<NumberInUse[]> {
  const ids = Array.from(new Set(technologyIds));
  if (ids.length === 0) return [];
  const scope = { tenant: '$1', technologies: '$2' };
  const params: unknown[] = [tenantId, ids];
  const seen = access?.scope ? (params.push(access.scope.userId), ` AND ${applicationParticipantCondition('a', `$${params.length}`)}`) : '';
  const declared = access ? `
         UNION ALL
         SELECT l.technology_id, l.technology_version_id, l.installed_version, false AS on_asset, a.id, a.name
           FROM (${applicationDeclaredLinksSql(scope)}) l JOIN applications a ON a.tenant_id = l.tenant_id AND a.id = l.subject_id${seen}` : '';
  const rows: Array<Pick<NumberInUse, 'technology_id' | 'technology_version_id' | 'installed_version'> & {
    assets: string[] | null; asset_count: number; applications: string[] | null; application_count: number;
  }> = await mg.query(
    `SELECT n.technology_id, n.technology_version_id, n.installed_version,
            (array_agg(n.name ORDER BY lower(n.name), n.id) FILTER (WHERE n.on_asset))[1:3] AS assets, count(*) FILTER (WHERE n.on_asset)::int AS asset_count,
            (array_agg(n.name ORDER BY lower(n.name), n.id) FILTER (WHERE NOT n.on_asset))[1:3] AS applications, count(*) FILTER (WHERE NOT n.on_asset)::int AS application_count
       FROM (
         SELECT l.technology_id, l.technology_version_id, l.installed_version, true AS on_asset, s.id, s.name
           FROM (${assetLinksSql(scope)}) l JOIN assets s ON s.tenant_id = l.tenant_id AND s.id = l.subject_id${declared}
       ) n${unknown ? '\n      WHERE n.installed_version IS NULL' : ''}
      GROUP BY n.technology_id, n.technology_version_id, n.installed_version
      ORDER BY n.installed_version NULLS FIRST`,
    params,
  );
  return rows.map(({ assets, asset_count, applications, application_count, ...row }) => ({
    ...row, assets: { names: assets ?? [], total: asset_count }, applications: { names: applications ?? [], total: application_count },
  }));
}

/** The records whose exact number is to fill, and what they are. */
export type WithoutNumber = NamedRecords & { on: 'assets' | 'applications' };

/** Of the links without a number: the assets, or, when all have theirs, the applications that declare the version. */
export const withoutNumber = ({ assets, applications }: Pick<NumberInUse, 'assets' | 'applications'>): WithoutNumber => (
  assets.total > 0 ? { on: 'assets', ...assets } : { on: 'applications', ...applications });
