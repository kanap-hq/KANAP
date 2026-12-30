import { AiEntityFilterRegistry } from '../ai-filter.types';
import { SCORE_SOURCE_SQL } from '../../../vulnerabilities/vulnerabilities.service';
import { EFFECTIVE_SCORE } from '../../../vulnerabilities/vulnerability-reach-counts';
import { mayBeFixedRowSql } from '../../../vulnerabilities/exact-number';
import { kadratisFeedShipped } from '../../../vulnerabilities/vendor-fixes';
import { rowAlertsSql } from '../../../vulnerabilities/vulnerability-alerts';
import { EFFECTIVE_SEVERITY, exploitedSql, technologyInEstateSql } from '../../../vulnerabilities/vulnerability-reach-counts';
import { SOFTWARE_KINDS } from '../../../technologies/software-kind';
import { MATCH_BASES } from '../../../vulnerabilities/vulnerability-rules';
import {
  ALL,
  VULNERABILITY_MATCH_BASIS_SQL,
  VULNERABILITY_ROW_JOINS,
  VULNERABILITY_ROW_STATES,
  VULNERABILITY_SEVERITIES,
  VULNERABILITY_UNMATCHED_BASES,
  reachCountSql,
  softwareGroupNameSql,
  vulnerabilityServersReachedByRowSql,
  vulnerabilitySources,
} from '../ai-vulnerabilities.query';

/** A version that ships no key does not read the Kadratis feed: the assistant does not name it. */
const KADRATIS = kadratisFeedShipped();
const DIRECT_LINKS = 'Direct links only: servers that carry the technology and version themselves, not through a host or cluster.';
const joins = [VULNERABILITY_ROW_JOINS];
const asText = (condition: string) => `CASE WHEN ${condition} THEN 'true' ELSE 'false' END`;

/**
 * Vulnerabilities (plan "vulnérabilités dans les actifs et les applications", lot 5a): read
 * through `listAiVulnerabilities` (`ai-vulnerabilities.query.ts`), one item per CVE on a version of
 * a technology, as the vulnerabilities page lists them. Not in the search index: `search_all` does
 * not search them. `applications_reached` filters and sorts within the caller's application read
 * scope; it is no metric, since an aggregate expression cannot carry that scope. The aggregates
 * count rows, a CVE on two versions twice, and the distinct CVE beside them (`distinctRecord`): each
 * group's `distinct_count` and the result's `distinct_total`, as the page's total ("117 rows
 * (112 CVE)"). The list carries `distinct_total` too.
 */
export const vulnerabilitiesRegistry: AiEntityFilterRegistry = {
  entityType: 'vulnerabilities',
  fields: {
    cve_id: {
      ai: 'cve_id',
      grid: 'cve_id',
      type: 'text',
      description: 'CVE identifier (contains, without case), such as CVE-2024-3094 or CVE-2024.',
      examples: ['CVE-2024-3094'],
      sortable: true,
      groupable: false,
    },
    summary: {
      ai: 'summary',
      grid: 'summary',
      type: 'text',
      description: 'Summary of the CVE (contains, without case): the NVD text, or the CVE.org one when the NVD has none.',
      sortable: false,
      groupable: false,
    },
    severity: {
      ai: 'severity',
      grid: 'severity',
      type: 'set',
      description: 'Severity of the CVE, as the vulnerabilities page shows it: the NVD rating when the NVD scored it, else the CVE.org one. null: not rated yet. Severe means critical or high.',
      values: [...VULNERABILITY_SEVERITIES, null],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    cvss_score: {
      ai: 'cvss_score',
      grid: 'cvss_score',
      type: 'number',
      description: 'CVSS base score, from 0 to 10, from the source named by score_source. null: not scored yet.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    score_source: {
      ai: 'score_source',
      grid: 'score_source',
      type: 'set',
      description: 'Where the score and severity come from: nvd, or cve_org when the NVD has not scored the CVE. null: no score.',
      values: ['nvd', 'cve_org', null],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    exploited: {
      ai: 'exploited',
      grid: 'exploited',
      type: 'set',
      description: 'Whether the CVE is known to be exploited: listed in the CISA KEV or the EU KEV catalog.',
      values: ['true', 'false'],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    epss: {
      ai: 'epss',
      grid: 'epss',
      type: 'number',
      description: 'EPSS probability of exploitation in the next 30 days, from 0 to 1 (0.9 is 90%). null: no EPSS score.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    state: {
      ai: 'state',
      grid: 'state',
      type: 'set',
      description: 'Review state of the CVE for this technology version: to_review, handled or not_affected. Without a state filter, the list and the aggregates keep to_review, as the vulnerabilities page does; all keeps every state. A handled row goes back to to_review by itself when a version number it did not concern becomes concerned after that decision (reopened_for in the detail names it; the note stays); not_affected never moves.',
      values: [...VULNERABILITY_ROW_STATES, ALL],
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    note: {
      ai: 'note',
      grid: 'note',
      type: 'text',
      description: 'Note recorded with the review state (contains, without case).',
      sortable: false,
      groupable: false,
    },
    technology: {
      ai: 'technology',
      grid: 'technology',
      type: 'set',
      description: 'The software the CVE concerns: its reference (TEC-n, or UTI-n for a utility) or its exact name, without case. Each item carries the reference (technology) and the name (technology_name). The software of an application has no reference: name that application, given in software_of. A technology and the software of an application may share a name, which then keeps both: software_type tells them apart, and "Grafana (application)" names the second alone.',
      acceptedValueKind: 'TEC-n or UTI-n reference, or software name',
      examples: ['TEC-12'],
      lookupEntity: 'technologies',
      dynamic: true,
      discoverable: true,
      sortable: true,
      groupable: true,
    },
    software_type: {
      ai: 'software_type',
      grid: 'software_type',
      type: 'set',
      description: 'What the software is: technology (what applications depend on, TEC-n), utility (a common tool installed on the servers, UTI-n), application (the software one or several applications are, named in software_of with those the user can read, null when the user reads no application). The utilities start out of the alerts: add alerts all to see them. With the application filter, application keeps the vulnerabilities of that application\'s own software.',
      values: [...SOFTWARE_KINDS],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    version: {
      ai: 'version',
      grid: 'version',
      type: 'set',
      description: 'Version label of the technology the row concerns. null: no version recorded; the CVE then potentially concerns the technology. A group by version names the technology and the version (PostgreSQL 14), or the technology and "(no version recorded)".',
      sortable: false,
      groupable: true,
    },
    sources: {
      ai: 'sources',
      grid: 'sources',
      type: 'set',
      description: `The feeds that matched the CVE to the technology: nvd, cve_org${KADRATIS ? ', kadratis (the fixes the vendors announce in their release notes, read by Kadratis)' : ''}. A row several feeds matched is kept by any of them.${KADRATIS ? ' The detail gives the vendor\'s fix, its page and the passage quoted (vendor_fix); its next_fixed_version says that the version is older than the first fix above it, in a branch the vendor does not name: the row is to confirm.' : ''}`,
      values: vulnerabilitySources(),
      discoverable: true,
      sortable: false,
      groupable: false,
    },
    alerts: {
      ai: 'alerts',
      grid: 'alerts',
      type: 'set',
      description: 'Whether the row alerts: the version\'s alert setting, else its technology\'s (operating systems start excluded, except the servers whose exact version is known, by the workspace\'s setting). Without an alerts filter, the list and the aggregates keep the rows that alert, as the vulnerabilities page does; all keeps every row. The counts per asset and per application keep the rows that alert and are to review.',
      values: ['true', 'false', ALL],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    estate: {
      ai: 'estate',
      grid: 'estate',
      type: 'set',
      description: 'Whether the row\'s technology is in use in the estate, as the vulnerabilities page\'s "In use in the estate" filter: installed on an asset in service or declared by an application in service, whatever the version.',
      values: ['true', 'false'],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    matching: {
      ai: 'matching',
      grid: 'matching',
      type: 'set',
      description: 'Whether the matching still finds the row. false: the CVE no longer matches the technology version. Such a row stays as a trace when a person reviewed it (handled or not_affected), or when an email announced it before a source ruled it out (to_review). Without a matching filter, the ruled-out rows still to_review are left out of the list, the aggregates and every count, whatever the state filter; ask matching false, or match_basis ruled_out or no_longer_matches (with state all for the reviewed ones too), to list them. Each item says who decided (verdict_source: ' + (KADRATIS ? 'nvd, cve_org or kadratis' : 'nvd or cve_org') + '; null when no source did, for example a version no longer in use), since when (verdict_at) and the version that source says fixes the CVE (fixed_version). fixed_by_update_of, on a Windows Server row, is the month (YYYY-MM) of the Microsoft update that fixed the CVE: Microsoft published no build for it, the installed build is more recent, and fixed_version is then the build of a later update known to contain the fix.',
      values: ['true', 'false'],
      discoverable: true,
      sortable: false,
      groupable: false,
    },
    match_basis: {
      ai: 'match_basis',
      grid: 'match_basis',
      type: 'set',
      description: 'Why the row matches. version_in_range: the version is in the affected range. sources_disagree: the sources contradict each other on this version, one of them says it is fixed or not concerned; the row is kept, to confirm. version_not_comparable: what is published does not settle this version (it cannot be compared, Oracle names only the last version of its branch, or the NVD names the software only as some Linux distributions package it), to confirm too. version_unknown: no version recorded. ruled_out: a source ruled the version out since. no_longer_matches: the row no longer matches and no source ruled it out, for example its version is no longer in use. Asking for either of these two lists such rows, those still to_review included.',
      values: [...MATCH_BASES, ...VULNERABILITY_UNMATCHED_BASES],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    may_be_fixed: {
      ai: 'may_be_fixed',
      grid: 'may_be_fixed',
      type: 'set',
      description: 'true: the row is open because at least one server or application gives the version without its exact number, and fixed_version is inside that version (version 23.4, fixed in 23.4.88.1429). It may already be fixed there: recording the exact number settles it. It stays open and counted until then. The detail gives, for each row of the CVE, the exact numbers in place (installed_versions: number, null where nobody recorded it, servers, and whether the CVE concerns it).',
      values: ['true', 'false'],
      discoverable: true,
      sortable: false,
      groupable: true,
    },
    published_at: {
      ai: 'published_at',
      grid: 'published_at',
      type: 'date',
      description: 'Publication date of the CVE.',
      blankable: true,
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    detected_at: {
      ai: 'detected_at',
      grid: 'detected_at',
      type: 'date',
      description: 'Date the CVE was first matched to this technology version in this workspace.',
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    servers_reached: {
      ai: 'servers_reached',
      grid: 'servers_reached',
      type: 'number',
      description: `Number of servers in service the row reaches. ${DIRECT_LINKS} Retired assets are not counted.`,
      sortable: true,
      groupable: false,
      aggregable: true,
    },
    applications_reached: {
      ai: 'applications_reached',
      grid: 'applications_reached',
      type: 'number',
      description: `Number of applications in service the row reaches: they declare the technology and version, or one of their servers carries it. ${DIRECT_LINKS} Among the applications the user can read; null when the user cannot read applications.`,
      sortable: true,
      groupable: false,
    },
    asset: {
      ai: 'asset',
      grid: 'asset',
      type: 'set',
      description: `The rows that reach these assets (AST-n reference or id). ${DIRECT_LINKS} An unknown asset matches nothing.`,
      acceptedValueKind: 'AST-n reference or asset id',
      examples: ['AST-12'],
      lookupEntity: 'assets',
      sortable: false,
      groupable: false,
    },
    application: {
      ai: 'application',
      grid: 'application',
      type: 'set',
      description: `The rows that reach these applications (APP-n reference or id): declared by the application, or carried by one of its servers. ${DIRECT_LINKS} An application unknown or not readable by the user matches nothing.`,
      acceptedValueKind: 'APP-n reference or application id',
      examples: ['APP-4'],
      lookupEntity: 'applications',
      sortable: false,
      groupable: false,
    },
  },
  sortFields: {
    label: 'cve_id',
    cve_id: 'cve_id',
    severity: 'severity',
    cvss_score: 'cvss_score',
    epss: 'epss',
    exploited: 'exploited',
    state: 'state',
    technology: 'technology',
    published_at: 'published_at',
    detected_at: 'detected_at',
    servers_reached: 'servers_reached',
    applications_reached: 'applications_reached',
    created_at: 'created_at',
    updated_at: 'updated_at',
  },
  defaultSort: {
    field: 'exploited',
    direction: 'desc',
  },
  aggregate: {
    baseTable: 'technology_vulnerabilities',
    alias: 'tv',
    distinctRecord: { name: 'cve', expression: 'tv.cve_id' },
    groupFields: {
      severity: { expression: EFFECTIVE_SEVERITY, joins },
      score_source: { expression: SCORE_SOURCE_SQL, joins },
      exploited: { expression: asText(exploitedSql('c')), joins },
      state: { expression: 'tv.state' },
      technology: { expression: softwareGroupNameSql('t.kind', 't.name'), joins },
      software_type: { expression: 't.kind', joins },
      // The technology and the version, as the page's summary by version; no version: the page's `version=none`.
      version: {
        expression: `(CASE WHEN tv.technology_version_id IS NULL THEN ${softwareGroupNameSql('t.kind', 't.name')} || ' (no version recorded)' ELSE ${softwareGroupNameSql('t.kind', 't.name')} || ' ' || v.label END)`,
        joins,
      },
      match_basis: { expression: VULNERABILITY_MATCH_BASIS_SQL },
      may_be_fixed: { expression: asText(mayBeFixedRowSql()), joins },
      estate: { expression: asText(technologyInEstateSql('tv')) },
      alerts: { expression: asText(rowAlertsSql({ row: 'tv', technology: 't', version: 'v' })), joins },
    },
    metricFields: {
      cvss_score: { expression: EFFECTIVE_SCORE, joins, type: 'number' },
      epss: { expression: 'c.epss', joins, type: 'number' },
      // Rows first, over the aggregated rows (`$2`): never a subquery per row.
      servers_reached: {
        expression: reachCountSql(vulnerabilityServersReachedByRowSql('$1', '$2'), 'tv.id'),
        type: 'number',
      },
      // As text, so a minimum or maximum reads as YYYY-MM-DD (same order as the dates).
      published_at: { expression: `to_char(c.published_at, 'YYYY-MM-DD')`, joins, type: 'date' },
      detected_at: { expression: `to_char(tv.detected_at, 'YYYY-MM-DD')`, type: 'date' },
    },
  },
};
