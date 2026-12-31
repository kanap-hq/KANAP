import { numberFromInventorySql } from '../common/link-provenance';
import { everyKind } from '../technologies/software-kind';
import { inServiceSql } from '../technologies/technology-reach.service';
import { answeredByPackagesSql } from './linux-packages/package-counts';
import { KADRATIS_SOURCE } from './vendor-fixes';
import { saidByOwnServersSql } from './vulnerability-reach-counts';

/**
 * The links a software inventory writes (`source` `agent` and a `source_ref`) are no news by themselves:
 * what they bring for the first time is on the screen, and in no e-mail. The matching asks it of a row
 * that comes back (`newly_concerned_at`), the e-mails of a row just written
 * (`vulnerability-notifications.service.ts`). One answer for both: a number brings news when a link
 * another source wrote holds it, or when the CVE came after the inventory wrote it.
 */

/**
 * `newly_concerned_at` of a row the switch of a source wrote (`matchTenant`, `silent`): no e-mail tells of it,
 * and whatever happens to it later is news as on any other row. A date no row has.
 */
export const WRITTEN_QUIETLY = `'epoch'::timestamptz`;

/** What the last run left the workspace `$1` behind by (`Behind`, `nvd-feed.service.ts`): null when it did all of it. */
export const BEHIND = `cursor->'behind'->($1::uuid)::text`;

/**
 * When the last run that ended began (`nvd-feed.service.ts`): what a link created later concerns was never looked at.
 * For a workspace whose news the runs since could not prepare, the last one that did. `$1` is the workspace.
 */
export const LAST_RUN = `SELECT CASE WHEN ${BEHIND}->'owed' IS NULL THEN (cursor->>'completed_run_at')::timestamptz ELSE (${BEHIND}->'owed'->>'told')::timestamptz END
                           FROM vulnerability_feed_sources WHERE source = 'nvd'`;

/** When an inventory wrote the first of the links `link` grouped together, or filled their exact number; always, when another source wrote one of them. */
export const writtenAtSql = (link: string) =>
  `min(CASE WHEN (${link}.source = 'agent' AND ${link}.source_ref IS NOT NULL) OR ${numberFromInventorySql(link)} THEN COALESCE(${link}.observed_at, ${link}.created_at) ELSE '-infinity' END)`;

/** The links in use of the technologies `technologies` (an array): (technology_id, technology_version_id, installed_version, linked_at, written_at, first_at, systems), each number of a version once per kind of link. `systems`: the operating system of each kind of server they are on (`{ products, version }`), null for a server whose system is not recorded and for the applications. A link the packages of its server answer for is not in use, nor the link of an application without version when its servers say it (`saidByOwnServersSql`). */
export const linksInUseSql = (tenant: string, technologies: string) => `
         SELECT at.technology_id, at.technology_version_id, at.installed_version, max(at.created_at) AS linked_at, ${writtenAtSql('at')} AS written_at, min(at.created_at) AS first_at,
                jsonb_agg(DISTINCT CASE WHEN sys.id IS NOT NULL THEN jsonb_build_object('products', sys.cpe_products, 'version', COALESCE(os.installed_version, sv.label)) END) AS systems FROM asset_technologies at
           JOIN assets a ON a.tenant_id = ${tenant} AND a.id = at.asset_id AND a.status IS DISTINCT FROM 'retired'
           LEFT JOIN asset_technologies os ON os.tenant_id = ${tenant} AND os.asset_id = at.asset_id AND os.is_operating_system
           LEFT JOIN technologies sys ON sys.tenant_id = ${tenant} AND sys.id = os.technology_id${everyKind('the system of the server')}
           LEFT JOIN technology_versions sv ON sv.tenant_id = ${tenant} AND sv.id = os.technology_version_id
          WHERE at.tenant_id = ${tenant} AND at.technology_id = ANY(${technologies}) AND NOT ${answeredByPackagesSql('at')}
          GROUP BY 1, 2, 3
         UNION ALL
         SELECT d.technology_id, d.technology_version_id, d.installed_version, max(d.created_at), ${writtenAtSql('d')}, min(d.created_at), '[null]'::jsonb FROM application_technologies d
          WHERE d.tenant_id = ${tenant} AND d.technology_id = ANY(${technologies})
            AND EXISTS (SELECT 1 FROM applications ap WHERE ap.tenant_id = ${tenant} AND ap.id = d.application_id AND ${inServiceSql('ap')})
            AND NOT ${saidByOwnServersSql('d', { tenant, technologies })}
          GROUP BY 1, 2, 3`;

/**
 * When what is known of a CVE last came to this installation, for a technology of catalog entry `catalogKey`.
 * A CVE only CVE.org has is copied to the cache by the matching: its record tells. An entry of the
 * Kadratis feed came with the file that first held it, and not when it was written there.
 */
export const receivedAtSql = (cve: string, catalogKey: string) => `(
           SELECT GREATEST(
                    (SELECT rc.fetched_at FROM vulnerability_cves rc WHERE rc.cve_id = ${cve} AND rc.nvd_status IS NOT NULL),
                    (SELECT rr.fetched_at FROM vulnerability_cve_records rr WHERE rr.cve_id = ${cve}),
                    (SELECT CASE WHEN rf.added_at > (rs.cursor->>'previous_generated_at')::timestamptz THEN (rs.cursor->>'read_at')::timestamptz ELSE rf.added_at END
                       FROM vulnerability_vendor_fixes rf
                       JOIN vulnerability_feed_sources rs ON rs.source = '${KADRATIS_SOURCE}'
                      WHERE rf.product = ${catalogKey} AND rf.cve_id = ${cve})))`;

/**
 * A number written at `written` brings news of a CVE received at `received`: the CVE came later, or
 * the last run that ended (`lastRun`) had looked at the link and said nothing.
 */
export const bringsNewsSql = (written: string, received: string, lastRun = LAST_RUN) =>
  `(${written} = '-infinity' OR COALESCE(${written} < ${received}, false) OR COALESCE(${written} < (${lastRun}), false))`;
