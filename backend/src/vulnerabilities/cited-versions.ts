import type { EntityManager } from 'typeorm';
import { matchVersionLabel } from '../technologies/version-label-match';
import { compareVersionLabels, versionNumber } from '../technologies/version-order';
import { affectedNamingSql, namingParams, notRejectedSql, type NamedTechnology } from './vulnerability-search-state';

/** What a source writes before a number: `>= 11.0.0`, `before 3.0`. */
const BEFORE_NUMBER = /^\s*(?:[<>=~^]+|before|prior to|earlier than|up to|through|from|until|versions?)\s*/i;
/** Several numbers in one text: `>= 11.0.0, < 11.0.8`, `5.4 to 5.6`. */
const BETWEEN_NUMBERS = /[,;]|\s(?:to|through|and|or|until|-)\s/i;
/** The two first parts of a number. A number alone is not followed by a letter, a digit or a dash: a date, a commit, an epoch. */
const NUMBER = /^([vr])?(\d{1,6})(?:\.(\d{1,6})(?!\d)|(?![\w:-]))/i;

/** One second part in that many may be wrong before it counts as one of the product. */
const TYPING_ERRORS = 50;

type Cited = { release: boolean; major: string; minor: string | null };

function numbersIn(text: string): Cited[] {
  return text.split(BETWEEN_NUMBERS).flatMap((part): Cited[] => {
    let rest = part.trim();
    while (BEFORE_NUMBER.test(rest)) rest = rest.replace(BEFORE_NUMBER, '');
    const found = NUMBER.exec(rest);
    // `0` is a bound, never a version.
    if (!found || (Number(found[2]) === 0 && Number(found[3] ?? 0) === 0)) return [];
    return [{ release: found[1]?.toLowerCase() === 'r', major: found[2], minor: found[3] ?? null }];
  });
}

/**
 * The versions the texts of the sources name, newest first, at the grain a person records them: the
 * two first parts (`9.0.4` is of `9.0`), or the first alone for a product whose second one is always 0
 * (Chrome, but for one typing error in fifty: `124.06367.118`). What a source writes stays as written (`26.01`, `R81.20`).
 */
export function versionsWritten(texts: readonly string[]): string[] {
  const found = new Map<string, Cited>();
  for (const cited of texts.flatMap(numbersIn)) {
    const key = `${Number(cited.major)}.${Number(cited.minor ?? 0)}`;
    const known = found.get(key);
    // `26.01` says more than `26.1`, which says more than `26`.
    if (!known || (cited.minor ?? '').length > (known.minor ?? '').length) found.set(key, { ...cited, release: cited.release || !!known?.release });
  }
  const all = Array.from(found.values());
  const byMajor = all.some(({ minor }) => minor !== null)
    && all.filter(({ minor }) => Number(minor ?? 0) !== 0).length <= all.length / TYPING_ERRORS;
  const labels = all
    .map(({ release, major, minor }) => `${release ? 'R' : ''}${major}${minor === null || byMajor ? '' : `.${minor}`}`)
    .sort(compareVersionLabels);
  return Array.from(new Set(labels));
}

/** The labels none of `versions` stands for: neither the label (`matchVersionLabel`) nor the same number (`9` and `9.0`). */
export function labelsNotRecorded(labels: readonly string[], versions: ReadonlyArray<{ label: string }>): string[] {
  const plain = versions.filter(({ label }) => /^[vr]?\d+(\.\d+)*$/i.test(label.trim()));
  const sameNumber = (a: string, b: string) => {
    const [left, right] = [versionNumber(a) ?? [], versionNumber(b) ?? []];
    return Array.from({ length: Math.max(left.length, right.length) }).every((_, i) => (left[i] ?? 0) === (right[i] ?? 0));
  };
  return labels.filter((label) => matchVersionLabel(versions, label).kind === 'none' && !plain.some((version) => sameNumber(version.label, label)));
}

/**
 * The versions of a technology the published CVE cite (exact numbers, starts and ends), by its CPE
 * products and its CVE.org names, without a CVE either source rejected: what `publishedNamingCount`
 * counts. Platform tables only, no tenant column.
 */
export async function citedVersions(mg: Pick<EntityManager, 'query'>, technology: NamedTechnology): Promise<string[]> {
  const rows: Array<{ text: string }> = await mg.query(
    `SELECT DISTINCT cited.text
       FROM (SELECT m.cve_id, n.text
               FROM vulnerability_cve_matches m
              CROSS JOIN LATERAL unnest(ARRAY[m.version_exact, m.version_start, m.version_end]) AS n(text)
              WHERE m.vulnerable AND m.product = ANY($1::text[])
             UNION
             SELECT a.cve_id, n.text
               FROM (${affectedNamingSql('a.id, a.cve_id, a.versions')}) a
              CROSS JOIN LATERAL jsonb_array_elements(a.versions) AS v
              CROSS JOIN LATERAL (SELECT unnest(ARRAY[v->>'version', v->>'lessThan', v->>'lessThanOrEqual'])
                                  UNION
                                  SELECT c->>'at' FROM jsonb_array_elements(CASE WHEN jsonb_typeof(v->'changes') = 'array' THEN v->'changes' ELSE '[]' END) c) AS n(text)
              WHERE COALESCE(lower(v->>'versionType'), '') <> 'git') cited
      WHERE cited.text IS NOT NULL AND ${notRejectedSql('cited.cve_id')}`,
    namingParams(technology),
  );
  return versionsWritten(rows.map(({ text }) => text));
}
