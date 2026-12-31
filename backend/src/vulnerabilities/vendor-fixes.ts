import type { EntityManager } from 'typeorm';
import { Features } from '../config/features';
import { effectiveCatalogProducts } from '../technologies/catalog/technology-catalog.service';
import { branchWithoutFix, fixFor, readsBranches, type VendorFix } from './kadratis-feed-format';
import { KADRATIS_FEED_KEYS } from './kadratis-feed-keys';
import { installedVersion, type CatalogBranches } from './vulnerability-arbitration';
import type { MatchVersion } from './vulnerability-rules';
import { everyKind } from '../technologies/software-kind';

/** The row of the Kadratis advisories feed in `vulnerability_feed_sources`, and its name in the matching. */
export const KADRATIS_SOURCE = 'kadratis';

/** Whether this version ships a key to check the feed: without one, the source is not read, and its switch has nothing to say. */
export const kadratisFeedShipped = (): boolean => KADRATIS_FEED_KEYS.length > 0;

/** Off when either switch is off, as the CVE.org list (`cveListEnabled`). */
export const kadratisFeedOn = (): boolean => Features.VULNERABILITY_FEED_ENABLED && Features.KADRATIS_FEED_ENABLED;

/** The date of the file held (`cursor.generated_at`), or null when none was read. */
export function kadratisGeneratedAt(cursor: unknown): string | null {
  const value = (cursor as { generated_at?: unknown } | null)?.generated_at;
  return typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;
}

/** A CVE the NVD or CVE.org rejected concerns nothing, as for the other sources (`f`: the fix). */
const NOT_REJECTED = `NOT EXISTS (SELECT 1 FROM vulnerability_cves c WHERE c.cve_id = f.cve_id AND c.nvd_status = 'Rejected')
        AND NOT EXISTS (SELECT 1 FROM vulnerability_cve_records r WHERE r.cve_id = f.cve_id AND r.state = 'rejected')`;

/**
 * The fixes of the Kadratis feed for these catalog entries, by entry then by CVE, and the date of
 * the file they come from. `vulnerability_vendor_fixes` is a platform table: it names no tenant.
 */
export async function vendorFixesOf(
  mg: Pick<EntityManager, 'query'>,
  products: readonly string[],
  cves?: readonly string[],
): Promise<{ generatedAt: string; byProduct: Map<string, Map<string, VendorFix>> }> {
  const byProduct = new Map<string, Map<string, VendorFix>>();
  if (products.length === 0) return { generatedAt: '', byProduct };
  // One statement: the fixes and the date of their file always go together.
  const rows: Array<VendorFix & { generated_at: string | null }> = await mg.query(
    `SELECT f.cve_id, f.product, f.fixed, f.uncertain_from, f.status, f.method, f.added_at, f.source_url, f.quote,
            (SELECT s.cursor->>'generated_at' FROM vulnerability_feed_sources s WHERE s.source = '${KADRATIS_SOURCE}') AS generated_at
       FROM vulnerability_vendor_fixes f
      WHERE f.product = ANY($1::text[]) ${cves ? 'AND f.cve_id = ANY($2::text[])' : ''}
        AND ${NOT_REJECTED}`,
    cves ? [products, cves] : [products],
  );
  for (const row of rows) {
    const fixes = byProduct.get(row.product) ?? new Map<string, VendorFix>();
    fixes.set(row.cve_id, row);
    byProduct.set(row.product, fixes);
  }
  return { generatedAt: rows[0]?.generated_at ?? '', byProduct };
}

/** A vendor's fix as a version reads it: what the row's detail and the assistant show. */
export type PresentedVendorFix = {
  /** The fix of the version's own branch, or the one that decides by its last number (`fixByLastNumber`); null when the entry names none there. */
  fixed_version: string | null;
  /** No fix in the version's branch, and this one is the first above it: the version is older. */
  next_fixed_version: string | null;
  fixed_versions: string[];
  uncertain_from: string | null;
  /** `confirmed`; any other value: to confirm. */
  status: string;
  /** An https page, or null. */
  source_url: string | null;
  /** The vendor's passage: plain text written by someone else, never interpreted (`plainPassage`). */
  quote: string;
  added_at: string | Date;
};

/** The tags release notes use. `<version>` or `a < b` is text, and stays. */
const HTML_TAG = /<\/?(?:a|b|blockquote|br|code|del|details|div|em|h[1-6]|hr|i|img|kbd|li|ol|p|pre|s|span|strong|sub|summary|sup|table|tbody|td|th|thead|tr|u|ul)(?:[\s/][^<>]*)?>/gi;
/** A Markdown link or image, whose target may hold one pair of parentheses, or be cut by the end of the passage. */
const MARKDOWN_LINK = /!?\[([^[\]]*)\]\([^()\s]*(?:\([^()\s]*\)[^()\s]*)?(?:\s"[^"]*")?(?:\)|$)/g;

/**
 * The passage as shown: without its HTML tags and the targets of its Markdown links, whose text
 * stays. The stored passage is the file's. The result is still text to escape, never markup.
 */
export function plainPassage(quote: string): string {
  return quote.replace(MARKDOWN_LINK, '$1').replace(HTML_TAG, '').replace(/ {2,}/g, ' ').trim();
}

/**
 * `decided`: the fix the row's verdict names (`verdict_fixed_version`), read at the exact numbers of its
 * links. Without a branch to read, the version alone (`15`) rarely tells which fix that is.
 */
export function presentVendorFix(fix: VendorFix, version: MatchVersion, catalog: CatalogBranches, decided: string | null): PresentedVendorFix {
  const installed = installedVersion(version, catalog);
  return {
    fixed_version: (readsBranches(fix, installed) ? null : fix.fixed.find((number) => number === decided)) ?? fixFor(fix, installed),
    next_fixed_version: branchWithoutFix(fix, installed).above,
    fixed_versions: fix.fixed,
    uncertain_from: fix.uncertain_from,
    status: fix.status,
    source_url: fix.source_url.startsWith('https://') ? fix.source_url : null,
    quote: plainPassage(fix.quote),
    added_at: fix.added_at,
  };
}

/** The vendor's fix of one CVE for each row of a tenant that has one, by row id (the assistant's detail). */
export async function vendorFixesByRow(mg: Pick<EntityManager, 'query'>, tenantId: string, cveId: string): Promise<Map<string, PresentedVendorFix>> {
  const rows: Array<{ id: string; product: string; verdict_fixed_version: string | null } & MatchVersion> = await mg.query(
    `SELECT tv.id, t.catalog_key AS product, v.label, v.cpe_version, v.catalog_key, tv.verdict_fixed_version
       FROM technology_vulnerabilities tv
       JOIN technologies t ON t.tenant_id = tv.tenant_id AND t.id = tv.technology_id${everyKind('the rows of the CVE')}
       LEFT JOIN technology_versions v ON v.tenant_id = tv.tenant_id AND v.id = tv.technology_version_id
      WHERE tv.tenant_id = $1 AND tv.cve_id = $2 AND t.catalog_key IS NOT NULL`,
    [tenantId, cveId],
  );
  const { byProduct } = await vendorFixesOf(mg, Array.from(new Set(rows.map((row) => row.product))), [cveId]);
  const out = new Map<string, PresentedVendorFix>();
  if (byProduct.size === 0) return out;
  const catalog = await effectiveCatalogProducts(mg, Array.from(byProduct.keys()));
  for (const row of rows) {
    const fix = byProduct.get(row.product)?.get(cveId);
    const entry = catalog.get(row.product);
    if (fix && entry) out.set(row.id, presentVendorFix(fix, row, entry, row.verdict_fixed_version));
  }
  return out;
}
