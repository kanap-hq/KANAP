import type { EntityManager } from 'typeorm';
import { businessProcessDescendantsSql, businessProcessPathSql } from '../../business-processes/business-process-tree';
import {
  ParticipationAccessScope,
  applicationParticipantCondition,
  projectParticipantCondition,
  requestParticipantCondition,
} from '../../auth/business-contributor-scope';
import { BUDGET_NATURES, naturesAnd, type BudgetNature } from '../../spend/budget-nature';
import { loadVersionTotals, SUMMARY_COLUMNS, SUMMARY_SCOPES } from '../../spend/spend-summary.builder';
import { contractTermsSql, SQL_TODAY_UTC } from '../../contracts/contract-terms';
import { renewalDecisionSql } from '../../contracts/contract-renewal';
import { readDecisionWindowDays } from '../../contracts/contract-settings.service';
import type { FxRateService } from '../../currency/fx-rate.service';
import { incidentRelatedTitleSql, incidentVisibilitySql, type IncidentViewer } from '../../incidents/incident-visibility';
import { hiddenLineCount, type HiddenLineOwner } from '../../data-access/hidden-links';
import { textSortKey } from '../list-sort';
import { kindAnd, RECORD_KINDS, softwareReferenceSql, type RecordKind } from '../../technologies/software-kind';

/**
 * The linked objects a Relations tab lists (lot R1, `applications-relations.service.ts`), shared by
 * every object that has one (applications, technologies, portfolio projects and requests, incidents). Each
 * listing reads one link table of the owner (`links`, owner column `owner`) over the owner's id:
 * one query per section, `tenant_id` on each table and join besides RLS. Table and column names
 * come from the callers' constants only.
 */
export type RelationLinkTable = {
  links: string;
  owner: string;
  /**
   * The linked row's column. Budget lines default to `spend_item_id`. A project or a request
   * stores the line in `opex_id` (`portfolio_project_opex`, `portfolio_request_opex`).
   */
  target?: string;
};

export type RelatedBudgetLine = {
  id: string;
  item_number: number | null;
  nature: BudgetNature;
  product_name: string;
  supplier_name: string | null;
  /** In `currency`, the reporting currency; null without a version that year, or without an exchange rate (`fx_missing`). */
  amount: number | null;
  currency: string;
  status: string;
  /**
   * Only when the line's version has amounts in a currency without a rate to the reporting
   * currency that year: the amount in the line's own currency, never counted as the reporting one.
   */
  fx_missing?: { currency: string; amount: number };
};
export type RelatedContract = {
  id: string;
  /** CTR-n: the row names and opens the contract by its reference. */
  item_number: number | null;
  name: string;
  supplier_name: string | null;
  end_date: string | null;
  yearly_amount: number | null;
  currency: string | null;
  auto_renewal: boolean;
  in_renewal_window: boolean;
  status: string;
};
export type RelatedProject = { id: string; item_number: number | null; name: string; status: string | null; planned_end: string | null };
export type RelatedIncident = {
  id: string;
  item_number: number;
  title: string | null;
  status: string;
  severity: string;
  detected_at: string | null;
};

/** An application linked to the owner. `reference` is already `APP-n` (the contract tab's fields). */
export type RelatedApplication = {
  id: string;
  reference: string;
  name: string;
  lifecycle: string;
  business_criticality: string | null;
  status: string;
};

/** An asset linked to the owner. `reference` is already `AST-n`. */
export type RelatedAsset = {
  id: string;
  reference: string;
  name: string;
  kind: string;
  environment: string;
  status: string;
};

/** A technology linked to the owner. `reference` is already `TEC-n`. */
export type RelatedTechnology = {
  id: string;
  /** A utility stays linked where it was as a technology: `UTI-n`, on its own page. */
  kind: RecordKind;
  reference: string;
  name: string;
  family: string;
  vendor: string | null;
};

/** A business process linked to the owner, with its business owner, as the application tab lists it. */
export type RelatedBusinessProcess = {
  id: string;
  name: string;
  /** Names from the top of the tree ("Production › Aging"). The name alone at the top. */
  path: string;
  status: string | null;
  owner_name: string | null;
};

/** A project or a request linked by conversion: business reference, name and status. */
export type RelatedPortfolioItem = {
  id: string;
  item_number: number | null;
  name: string;
  status: string | null;
};

/** The owner's incident link table (`incident_applications`, `incident_technologies`). Column names come from the callers' constants. */
export type IncidentLinkTable = { table: string; column: string };

/** `$n` placeholders over a growing parameter list. */
export function binder(params: unknown[]) {
  return (value: unknown) => {
    params.push(value);
    return `$${params.length}`;
  };
}

export const dateText = (expr: string) => `to_char(${expr}, 'YYYY-MM-DD')`;

/**
 * The budget lines linked through `t.links` (column `spend_item_id`), with their amount on the
 * tenant's `measure` column for `year`, converted to the reporting currency as the budget list
 * reads it.
 */
export async function listRelatedBudgetLines(
  mg: EntityManager,
  fxRates: Pick<FxRateService, 'resolveRates' | 'convertValue'>,
  t: RelationLinkTable,
  tenantId: string,
  ownerId: string,
  year: number,
  measure: string,
): Promise<RelatedBudgetLine[]> {
  const line = t.target ?? 'spend_item_id';
  const rows: Array<Omit<RelatedBudgetLine, 'amount'> & { currency: string | null }> = await mg.query(
    `SELECT i.id, i.item_number, i.nature, i.product_name, s.name AS supplier_name, i.currency, i.status::text AS status
     FROM ${t.links} l
     JOIN spend_items i ON i.id = l.${line} AND i.tenant_id = l.tenant_id${naturesAnd('i', BUDGET_NATURES)}
     LEFT JOIN suppliers s ON s.id = i.supplier_id AND s.tenant_id = i.tenant_id
     WHERE l.tenant_id = $1 AND l.${t.owner} = $2
     ORDER BY lower(i.product_name), i.id`,
    [tenantId, ownerId],
  );
  if (rows.length === 0) return [];
  // The newest version of each line for the year and its totals, converted to the reporting
  // currency, as the budget list reads them.
  const totals = await loadVersionTotals(SUMMARY_SCOPES.all, { fxRates: fxRates as FxRateService }, mg, tenantId, rows, [year], { reporting: true });
  const key = SUMMARY_COLUMNS.find((column) => column.measure === measure)!.key;
  return rows.map((row) => {
    const version = totals.versionsByItemYear.get(row.id)?.get(year);
    const reporting = version ? totals.reporting.get(version.id) : undefined;
    const local = version ? totals.cents.get(version.id) : undefined;
    const amount = !version ? null : reporting ? (reporting.cents ? Number(reporting.cents[key]) / 100 : null) : 0;
    const fxMissing = reporting && !reporting.cents && local ? { currency: reporting.currency, amount: Number(local[key]) / 100 } : null;
    return {
      id: row.id,
      item_number: row.item_number ?? null,
      nature: row.nature,
      product_name: row.product_name,
      supplier_name: row.supplier_name ?? null,
      amount,
      currency: reporting?.reporting_currency ?? totals.reportingCurrency,
      status: row.status,
      ...(fxMissing ? { fx_missing: fxMissing } : {}),
    };
  });
}

/**
 * The budget lines section of a Relations tab (spec §5.4). `budget_lines` lists the linked lines
 * the caller reads, or is null without the right to read the budget. `budget_lines_hidden` counts
 * the linked lines the list leaves out: those outside a limited person's data access
 * (`data_access_hidden_count`, "and 3 lines outside your access"), never named. Without the budget
 * right, the family is neither listed nor counted (0).
 */
export type RelatedBudgetLinesSection = {
  budget_lines: RelatedBudgetLine[] | null;
  budget_lines_hidden: number;
};

export async function readRelatedBudgetLines(
  mg: EntityManager,
  fxRates: Pick<FxRateService, 'resolveRates' | 'convertValue'>,
  t: RelationLinkTable,
  owner: HiddenLineOwner,
  tenantId: string,
  ownerId: string,
  year: number,
  measure: string,
  readsBudget: boolean,
): Promise<RelatedBudgetLinesSection> {
  if (!readsBudget) return { budget_lines: null, budget_lines_hidden: 0 };
  const hidden = await hiddenLineCount(mg, owner, ownerId);
  return { budget_lines: await listRelatedBudgetLines(mg, fxRates, t, tenantId, ownerId, year, measure), budget_lines_hidden: hidden };
}

/** The contracts linked through `t.links` (column `contract_id`), with their current end and renewal window. */
export async function listRelatedContracts(mg: EntityManager, t: RelationLinkTable, tenantId: string, ownerId: string): Promise<RelatedContract[]> {
  const windowDays = await readDecisionWindowDays(mg, tenantId);
  const terms = contractTermsSql('c', SQL_TODAY_UTC, { decisionWindowDays: windowDays, renewalDecision: renewalDecisionSql('c') });
  const rows: Array<Record<string, any>> = await mg.query(
    `SELECT c.id, c.item_number, c.name, s.name AS supplier_name, c.status::text AS status, COALESCE(c.auto_renewal, false) AS auto_renewal,
            c.yearly_amount_at_signature AS yearly_amount, NULLIF(trim(c.currency), '') AS currency,
            ${dateText('ct.current_term_end')} AS end_date, (ct.term_state = 'to_decide') AS in_renewal_window
     FROM ${t.links} l
     JOIN contracts c ON c.id = l.contract_id AND c.tenant_id = l.tenant_id
     LEFT JOIN suppliers s ON s.id = c.supplier_id AND s.tenant_id = c.tenant_id
     LEFT JOIN LATERAL (${terms.row}) ct ON c.start_date IS NOT NULL
     WHERE l.tenant_id = $1 AND l.${t.owner} = $2
     ORDER BY lower(c.name), c.id`,
    [tenantId, ownerId],
  );
  return rows.map((row) => ({
    id: row.id,
    item_number: row.item_number == null ? null : Number(row.item_number),
    name: row.name,
    supplier_name: row.supplier_name ?? null,
    end_date: row.end_date ?? null,
    yearly_amount: row.yearly_amount == null ? null : Number(row.yearly_amount),
    currency: row.currency ?? null,
    auto_renewal: !!row.auto_renewal,
    in_renewal_window: !!row.in_renewal_window,
    status: row.status,
  }));
}

/** The projects linked through `t.links` (column `project_id`), under the caller's participation scope. */
export async function listRelatedProjects(
  mg: EntityManager,
  t: RelationLinkTable,
  tenantId: string,
  ownerId: string,
  scope?: ParticipationAccessScope,
): Promise<RelatedProject[]> {
  const params: unknown[] = [tenantId, ownerId];
  const bind = binder(params);
  const scopeSql = scope ? `AND ${projectParticipantCondition('p', bind(scope.userId))}` : '';
  return mg.query(
    `SELECT p.id, p.item_number, p.name, p.status, ${dateText('p.planned_end')} AS planned_end
     FROM ${t.links} l
     JOIN portfolio_projects p ON p.id = l.project_id AND p.tenant_id = l.tenant_id
     WHERE l.tenant_id = $1 AND l.${t.owner} = $2 ${scopeSql}
     ORDER BY p.planned_end ASC NULLS LAST, lower(p.name), p.id`,
    params,
  );
}

/**
 * Incidents linked through `link` that the caller may see. Confidential ones follow the register
 * (`incidentVisibilitySql`) and carry no title.
 */
export async function listRelatedIncidents(
  mg: EntityManager,
  tenantId: string,
  link: IncidentLinkTable,
  ownerId: string,
  viewer: IncidentViewer,
): Promise<RelatedIncident[]> {
  const params: unknown[] = [tenantId, ownerId];
  const visible = incidentVisibilitySql('i', viewer, params);
  return mg.query(
    `SELECT i.id, i.item_number, ${incidentRelatedTitleSql('i')} AS title, i.status::text AS status, i.severity::text AS severity,
            ${dateText('i.detected_at')} AS detected_at
       FROM ${link.table} l
       JOIN incidents i ON i.id = l.incident_id AND i.tenant_id = l.tenant_id
      WHERE l.tenant_id = $1 AND l.${link.column} = $2${visible}
      ORDER BY i.detected_at DESC NULLS LAST, i.item_number DESC`,
    params,
  );
}

/** The applications linked through `t.target`, inside a Business Contributor's participation scope. */
export async function listRelatedApplications(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  tenantId: string,
  ownerId: string,
  scope?: ParticipationAccessScope,
): Promise<RelatedApplication[]> {
  const params: unknown[] = [tenantId, ownerId];
  const bind = binder(params);
  const scopeSql = scope ? `AND ${applicationParticipantCondition('a', bind(scope.userId))}` : '';
  const rows: RelatedApplication[] = await mg.query(
    `SELECT a.id, a.sequential_id AS reference, a.name, a.lifecycle, a.criticality AS business_criticality, a.status::text AS status
       FROM ${t.links} l
       JOIN applications a ON a.id = l.${t.target} AND a.tenant_id = l.tenant_id
      WHERE l.tenant_id = $1 AND l.${t.owner} = $2 ${scopeSql}
      ORDER BY lower(a.name), a.id`,
    params,
  );
  return rows.map((row) => ({ ...row, business_criticality: row.business_criticality ?? null }));
}

/** The assets linked through `t.target`, the contract tab's fields, ordered by name. */
export async function listRelatedAssets(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  tenantId: string,
  ownerId: string,
): Promise<RelatedAsset[]> {
  return mg.query(
    `SELECT a.id, a.asset_reference AS reference, a.name, a.kind, a.environment, a.status
       FROM ${t.links} l
       JOIN assets a ON a.id = l.${t.target} AND a.tenant_id = l.tenant_id
      WHERE l.tenant_id = $1 AND l.${t.owner} = $2
      ORDER BY lower(a.name), a.id`,
    [tenantId, ownerId],
  );
}

/** The technologies and the utilities linked through `t.target`. `vendor` is the technology's editor. */
export async function listRelatedTechnologies(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  tenantId: string,
  ownerId: string,
): Promise<RelatedTechnology[]> {
  const rows: RelatedTechnology[] = await mg.query(
    `SELECT t.id, t.kind, ${softwareReferenceSql('t')} AS reference, t.name, t.family, t.editor AS vendor
       FROM ${t.links} l
       JOIN technologies t ON t.id = l.${t.target} AND t.tenant_id = l.tenant_id${kindAnd('t', RECORD_KINDS)}
      WHERE l.tenant_id = $1 AND l.${t.owner} = $2
      ORDER BY lower(t.name), t.id`,
    [tenantId, ownerId],
  );
  return rows.map((row) => ({ ...row, vendor: row.vendor ?? null }));
}

/** The business processes linked through `t.target`, with the business owner's name. */
export async function listRelatedBusinessProcesses(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  tenantId: string,
  ownerId: string,
): Promise<RelatedBusinessProcess[]> {
  const rows: RelatedBusinessProcess[] = await mg.query(
    `SELECT bp.id, bp.name, ${businessProcessPathSql('bp')} AS path, bp.status::text AS status,
            NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS owner_name
       FROM ${t.links} l
       JOIN business_processes bp ON bp.id = l.${t.target} AND bp.tenant_id = l.tenant_id
       LEFT JOIN users u ON u.id = bp.owner_user_id AND u.tenant_id = bp.tenant_id
      WHERE l.tenant_id = $1 AND l.${t.owner} = $2
      ORDER BY lower(bp.name), bp.id`,
    [tenantId, ownerId],
  );
  return rows.map((row) => ({ ...row, path: row.path || row.name, status: row.status ?? null, owner_name: row.owner_name ?? null }));
}

const PORTFOLIO_PEERS = {
  portfolio_requests: requestParticipantCondition,
  portfolio_projects: projectParticipantCondition,
} as const;

/**
 * The projects or requests linked through `t` (a conversion link, `portfolio_request_projects`).
 * `peer` is the table of the other side. A Business Contributor's participation scope hides a row
 * the caller does not take part in. Ordered by business reference.
 */
export async function listRelatedPortfolioItems(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  peer: keyof typeof PORTFOLIO_PEERS,
  tenantId: string,
  ownerId: string,
  scope?: ParticipationAccessScope,
): Promise<RelatedPortfolioItem[]> {
  const params: unknown[] = [tenantId, ownerId];
  const bind = binder(params);
  const scopeSql = scope ? `AND ${PORTFOLIO_PEERS[peer]('p', bind(scope.userId))}` : '';
  const rows: Array<RelatedPortfolioItem & { item_number: number | string | null }> = await mg.query(
    `SELECT p.id, p.item_number, p.name, p.status
       FROM ${t.links} l
       JOIN ${peer} p ON p.id = l.${t.target} AND p.tenant_id = l.tenant_id
      WHERE l.tenant_id = $1 AND l.${t.owner} = $2 ${scopeSql}
      ORDER BY p.item_number ASC NULLS LAST, lower(p.name), p.id`,
    params,
  );
  return rows.map((row) => ({
    id: row.id,
    item_number: row.item_number == null ? null : Number(row.item_number),
    name: row.name,
    status: row.status ?? null,
  }));
}

/** A request or a project a business process carries, and the sub-process it comes from. */
export type RelatedProcessPortfolioItem = RelatedPortfolioItem & {
  /** The sub-process the row comes from, `null` on a link of the process itself. */
  via: { id: string; name: string; path: string } | null;
};

/** The links of the requests and of the projects a business process carries, read from the process. */
export const PROCESS_REQUEST_LINKS: RelationLinkTable & { target: string } = {
  links: 'portfolio_request_business_processes', owner: 'request_id', target: 'business_process_id',
};
export const PROCESS_PROJECT_LINKS: RelationLinkTable & { target: string } = {
  links: 'portfolio_project_business_processes', owner: 'project_id', target: 'business_process_id',
};

/**
 * The requests or the projects a business process carries (`t` is `PROCESS_REQUEST_LINKS` or
 * `PROCESS_PROJECT_LINKS`): those linked to the process and to its sub-processes,
 * at every level. A row linked twice comes out once, `via` null when the process holds the link
 * itself, and otherwise the sub-process that comes first in the tree. Ordered by business reference.
 */
export async function listProcessPortfolioItems(
  mg: EntityManager,
  t: RelationLinkTable & { target: string },
  peer: keyof typeof PORTFOLIO_PEERS,
  tenantId: string,
  processId: string,
  scope?: ParticipationAccessScope,
): Promise<RelatedProcessPortfolioItem[]> {
  const params: unknown[] = [tenantId, processId];
  const bind = binder(params);
  const scopeSql = scope ? PORTFOLIO_PEERS[peer]('p', bind(scope.userId)) : 'true';
  const textKey = await textSortKey(mg);
  const rows: Array<RelatedPortfolioItem & { direct: boolean; via_id: string | null; via_name: string | null; via_path: string | null }> = await mg.query(
    `WITH reach AS (
       SELECT l.${t.owner} AS owner_id, true AS direct,
              NULL::uuid AS via_id, NULL::text AS via_name, NULL::text AS via_path, NULL::text[] AS via_tree
         FROM ${t.links} l
        WHERE l.tenant_id = $1 AND l.${t.target} = $2
       UNION ALL
       SELECT l.${t.owner}, false, sub.id, sub.name, sub.path, sub.tree
         FROM ${t.links} l
         JOIN ${businessProcessDescendantsSql('$1', '$2', textKey)} sub ON sub.id = l.${t.target}
        WHERE l.tenant_id = $1
     )
     SELECT p.id, p.item_number, p.name, p.status, r.direct, r.via_id, r.via_name, r.via_path
       FROM (SELECT DISTINCT ON (owner_id) * FROM reach ORDER BY owner_id, direct DESC, via_tree) r
       JOIN ${peer} p ON p.id = r.owner_id AND p.tenant_id = $1
      WHERE ${scopeSql}
      ORDER BY p.item_number ASC NULLS LAST, lower(p.name), p.id`,
    params,
  );
  return rows.map((row) => ({
    id: row.id,
    item_number: row.item_number == null ? null : Number(row.item_number),
    name: row.name,
    status: row.status ?? null,
    via: row.direct ? null : { id: row.via_id!, name: row.via_name!, path: row.via_path! },
  }));
}
