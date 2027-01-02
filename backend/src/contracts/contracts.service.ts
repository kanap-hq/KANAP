import { AccountsByAddress } from '../users/account-address';
import { BadRequestException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { moduleRightRequired } from '../auth/module-right-required';
import { BUDGET_LINE_TABLE, BUDGET_NATURES, linkedLineOf, naturesAnd } from '../spend/budget-nature';
import { InjectRepository } from '@nestjs/typeorm';
import { Brackets, DeepPartial, EntityManager, In, Repository, Raw, SelectQueryBuilder } from 'typeorm';
import { Contract } from './contract.entity';
import { ContractSpendItem } from './contract-spend-item.entity';
import { ContractLink } from './contract-link.entity';
import { ContractAttachment } from './contract-attachment.entity';
import { AuditService, type AuditSourceOptions } from '../audit/audit.service';
import { parseExportPagination, parsePagination, type Sort } from '../common/pagination';
import { textSortKey } from '../common/list-sort';
import * as path from 'path';
import { deriveStatusFromDisabledAt, endOfValidityFromDate, isActiveAt, isDisabled, resolveLifecycleState } from '../common/status';
import { applyStatusFilter, extractStatusFilterFromAgModel } from '../common/status-filter';
import { ContractUpsertDto } from './dto/contract.dto';
import { ShareItemDto } from '../notifications/dto/share-item.dto';
import { shareRecipientsOf } from '../notifications/share-recipients';
import { displayName } from '../common/display-name';
import type { RecordTasksRead } from '../tasks/record-tasks-access';
import { TasksUnifiedService } from '../tasks/tasks-unified.service';
import { StorageService } from '../common/storage/storage.service';
import { unreferencedPaths } from '../common/storage-path-refs';
import { randomUUID } from 'crypto';
import { validate as isUuid } from 'uuid';
import { ContractContactsService } from './contract-contacts.service';
import { NotificationsService } from '../notifications/notifications.service';
import { assertWebLinkUrl } from '../common/web-link-url';
import { markdownWorkBudget, normalizeMarkdownRichText } from '../common/markdown-worker';
import { validateUploadedFile } from '../common/upload-validation';
import { fixMulterFilename, uploadedBytes } from '../common/upload';
import {
  buildQuickSearchConditions,
  compileAgFilterCondition,
  CompiledCondition,
  createParamNameGenerator,
  FilterTargetConfig,
} from '../common/ag-grid-filtering';
import { syncSupplierContactsWithinUpdate } from '../contacts/contact-link-attach.util';
import type { CsvCallerAccess } from '../common/csv/csv-field.types';
import { hasLevel } from '../common/relations/relations-access';
import { ImportTargets, lockImport, matchedNameWarning, sharedTargetError } from '../common/import-targets';
import { findRecordByName, foldKey, ImportMatchState, ImportProposals, listedMatches, listedRefusedProposals, noteNameMatch, proposedRecord, rowsNamed, undoneMatch } from '../common/name-matching';
import { rowsWithKey } from '../common/list-index';
import { isYearBetween, yearRefusal } from '../common/year-range';
import { CONTRACT_MONTHS_MAX, contractTermFields, contractTermsSql, passedTermEnd, sqlDateLiteral, turnsOffRenewalOfRenewedContract, type ContractTermFields, type ContractTermsInput } from './contract-terms';
import { readDecisionWindowDays } from './contract-settings.service';
import { renewalDecisionSql } from './contract-renewal';
import { readRenewalDecisions, renewalDecisionOf } from './contract-renewal.service';
import { utcDateYmd } from '../notifications/expiry-reminder-schedule';
import { centsToNumber } from '../common/amount';
import { FxRateService } from '../currency/fx-rate.service';
import {
  contractRelationCounts,
  listContractApplications,
  listContractAssets,
  listContractTechnologies,
  listContractBudgetLines,
  readContractRelations,
  replaceContractRelations,
  setContractRelation,
  type ContractRelationSet,
  type ContractRelationsAccess,
  type ContractTabKind,
} from './contract-relations';
import { contractBudgetLineConsistency } from './contract-line-match';
import {
  contractBudgetCurrentYear,
  contractBudgetRowsParams,
  contractBudgetRowsSql,
  contractBudgetYears,
  contractFxRates,
  contractLinesFxMissing,
  parseContractBudgetSelection,
  readContractBudgetCoverage,
  type ContractBudgetCoverage,
  type ContractBudgetRow,
  type ContractBudgetState,
} from './contract-budget';
import {
  COMPLIANCE_SORT_EXPRESSION,
  complianceParams,
  complianceRegisterFile,
  type ComplianceReasonAccess,
  complianceSummarySql,
  contractComplianceView,
  loadContractComplianceInputs,
  readComplianceSummaries,
  updateContractComplianceItem,
  type ComplianceItemPatch,
  type ComplianceSummary,
  type ContractComplianceInputs,
} from './contract-compliance';
import {
  formatCsvBoolean,
  parseCsvBoolean,
  cellOf,
  cellText,
  clearedValueCount,
  clearRefusals,
  fieldAmounts,
  keepsStoredValue,
  readMasterDataFile,
  referenceMoveWarning,
  referenceRenameWarning,
  rowError,
  rowProblemErrors,
  type CsvDataRow,
  type CsvDateOrder,
  type CsvImportMode,
  type CsvLanguage,
  type DecimalMark,
  type ImportReportError,
  listedUpdates,
  rowChanges,
  type ImportUpdate,
} from '../common/csv-sheet';
import { Decimal } from '../common/decimal';
import { sameStoredValues } from '../common/csv-sheet/unchanged';
import { shareRecipientsWhoCannotOpen } from '../data-access/can-read';
import {
  assertContractPlacement,
  assertContractReadable,
  assertContractsEditable,
  contractEditableField,
  contractEditableFields,
} from '../data-access/contract-write-checks';
import { assertLinesEditable, isLimitedTransaction } from '../data-access/line-write-checks';
import { applicationParticipantCondition, taskParticipantCondition, type ParticipationAccessScope } from '../auth/business-contributor-scope';
import { amountCell, dayCell, ListExportCell, ListExportFile, numberCell, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import { CONTRACT_CSV_COLUMNS, CONTRACT_CSV_HEADERS, CONTRACT_CSV_KEYS } from './contract-csv-headers';
import { parseReferenceStart } from '../common/parse-item-number';
import { assertNameGiven } from '../common/required-name';
import { CONTRACT_REFERENCE_PREFIX, contractReference, contractReferenceFilter, contractReferenceNumber } from './contract-reference';

/**
 * The session tenant as a find condition: `app_current_tenant()`, the tenant RLS checks too,
 * written out on every read and write besides the policy. Once a record is resolved, its
 * own `tenant_id` is used instead.
 */
function sessionTenant() {
  return Raw((alias) => `${alias} = app_current_tenant()`);
}

// The ids a contract names, each resolved in the session tenant before a write
// (a foreign key does not check the tenant). Table names come only from here.
const CONTRACT_REFERENCES = {
  company_id: { table: 'companies', label: 'Company' },
  supplier_id: { table: 'suppliers', label: 'Supplier' },
  owner_user_id: { table: 'users', label: 'Owner' },
} as const;

/** The refusal of an edit that turns off the renewal of a contract already renewed (`turnsOffRenewalOfRenewedContract`). */
const RENEWED_CONTRACT_RENEWAL_OFF =
  'This contract has already been renewed: turning off its tacit renewal without an end of validity would remove the terms it has run. Set an end of validity in the same request.';

/**
 * The end of validity a write asks for, for `resolveLifecycleState`: the date of the body, or, for
 * "disabled" without a date on a contract that has already ended (`passedTermEnd`), the end of its
 * term. `after` is the contract as the write leaves it, its end of validity still the stored one.
 */
function requestedEndOfValidity(statusInput: unknown, disabledAt: Date | string | null | undefined, after: ContractTermsInput, today: string) {
  if (disabledAt !== undefined || !isDisabled(statusInput)) return disabledAt;
  const end = passedTermEnd(after, today);
  return end === null ? undefined : endOfValidityFromDate(end);
}

// Never written from a body: the row's identity, tenant and timestamps.
const NOT_WRITABLE = ['id', 'tenant_id', 'created_at', 'updated_at'] as const;
/** The billing frequencies a contract stores (create and import). */
const BILLING_FREQUENCIES = ['monthly', 'quarterly', 'annual', 'other'];

/**
 * True when re-importing a CSV row over the stored contract writes nothing (`importCsv`): every
 * column the row sets holds its value (company and owner resolved to their ids), and the status
 * the row leaves is the stored one. A blank status, or one equal to the status read from the end
 * of validity, keeps that date; the update would still rewrite a stored status that lags behind
 * the date. The import writes no link, so there is nothing else to compare.
 */
function importRowUnchanged(stored: Contract, next: Partial<Record<keyof Contract, unknown>>, rowStatus: string | null, now: Date): boolean {
  const status = deriveStatusFromDisabledAt(stored.disabled_at, now);
  if (rowStatus && rowStatus !== status) return false;
  if (stored.status !== status) return false;
  return sameStoredValues(stored as unknown as Record<string, unknown>, next);
}

type CostCenterName = { id: string; name: string; code: string };

/**
 * How the contracts file writes a cost center: its name, or its code, as the budget file does, when
 * several centers have that name. The import reads both.
 */
function costCenterCell(centers: readonly CostCenterName[]): (center: CostCenterName) => string {
  const named = new Map<string, number>();
  for (const { name } of centers) named.set(foldKey(name), (named.get(foldKey(name)) ?? 0) + 1);
  return (center) => (named.get(foldKey(center.name))! > 1 ? center.code : center.name);
}

/** A record's code as a cell names it, case aside. */
const foldedCode = (row: { code?: string | null }): string => foldKey(row.code ?? '');

/** The refusal of a duration or a notice longer than the terms are computed for. */
const MONTHS_OUT_OF_RANGE = {
  code: 'CONTRACT_MONTHS_OUT_OF_RANGE',
  message: `The duration and the notice period are ${CONTRACT_MONTHS_MAX} months at most.`,
  params: { max: CONTRACT_MONTHS_MAX },
};

/** The years a contract may start in, and end in: an end of validity `9999-12-31` says "no end" in many systems. */
const START_YEARS = { min: 1900, max: 2199 };
const END_YEAR_MAX = 9999;

/** The refusal of a start date out of the years a contract may start in, or null. */
function startYearRefusal(ymd: string) {
  const year = Number(ymd.slice(0, 4));
  return isYearBetween(year, START_YEARS.min, START_YEARS.max) ? null : yearRefusal(ymd.slice(0, 4), START_YEARS.min, START_YEARS.max);
}

/**
 * A whole number of months. A blank cell keeps `fallback` (12 and 1, the column defaults).
 * Any other text is invalid: the fallback stands in so the row's other checks still run.
 * `tooLong`: past `CONTRACT_MONTHS_MAX`, refused unless the contract already has this value.
 */
function wholeMonthCount(raw: string, fallback: number): { value: number; invalid: boolean; tooLong?: boolean } {
  if (raw === '') return { value: fallback, invalid: false };
  if (!/^\d+$/.test(raw)) return { value: fallback, invalid: true };
  const value = Number(raw);
  if (value > CONTRACT_MONTHS_MAX) return { value, invalid: false, tooLong: true };
  return { value, invalid: false };
}

type ListItem = Contract & ContractTermFields & {
  supplier?: { id: string; name: string } | null;
  company?: { id: string; name: string } | null;
  /** The name of the group or cost center the contract is attached to, or null. */
  cost_center_name?: string | null;
  /** The owner's first and last name, or null (no owner, or a user without a name). */
  owner_name?: string | null;
  /** Links to budget lines of both natures. */
  linked_lines_count?: number;
  latest_task?: { id: string; status?: string; description?: string; created_at?: Date } | null;
  /**
   * With a budget year and column (`budget_year`, `budget_column`) and the right to read the
   * budget: the contract against its budget lines (`contract-budget.ts`), in the reporting currency.
   */
  budget_committed?: number | null;
  budget_linked?: number;
  /** A linked line has an amount without an exchange rate that year: left out of `budget_linked`; gap and state are null. */
  budget_linked_fx_missing?: boolean;
  budget_gap?: number | null;
  budget_state?: ContractBudgetState | null;
  /** What the compliance register expects of the contract and what is missing (`contract-compliance.ts`). */
  compliance?: ComplianceSummary;
  /** A limited person: whether they may modify the contract (absent when unscoped). */
  editable?: boolean;
};

/** Who reads a list: the budget figures need the right to read the budget too. */
type ListReadOptions = {
  manager?: EntityManager;
  budgetAccess?: boolean;
  /**
   * The `covered_application` filter applies only for a caller who reads the applications (absent:
   * the filter is not applied); `scope`, a Business Contributor's, matches the applications they take part in.
   */
  coveredApplications?: CoveredApplicationsAccess;
  /**
   * The contracts' tasks (`recordTasksRead`): the `latest_task` of the rows and its filter, for a
   * reader of the tasks. Absent or null: no `latest_task` key, and the filter is not applied.
   */
  tasks?: RecordTasksRead;
};
type CoveredApplicationsAccess = { scope?: ParticipationAccessScope };
/** The list columns that sort alphabetically. */
const CONTRACT_TEXT_SORTS = new Set(['name', 'company_name', 'supplier_name', 'cost_center_name', 'currency', 'billing_frequency']);

/** A contract link `l` to an OPEX line (`spend/budget-nature.ts`): the OPEX side lists, counts and replaces those only. */
const OPEX_LINK = linkedLineOf('l.tenant_id', 'l.spend_item_id', 'opex');
/** A contract link `l` to a budget line of either nature: the list counts both. */
const ANY_LINE_LINK = ` AND EXISTS (SELECT 1 FROM ${BUDGET_LINE_TABLE} nl WHERE nl.tenant_id = l.tenant_id AND nl.id = l.spend_item_id${naturesAnd('nl', BUDGET_NATURES)})`;

/** UUIDs name the same row whatever their case: an upper-case id is not a move. */
function sameUuid(a: string | null | undefined, b: string | null | undefined): boolean {
  const left = a == null || a === '' ? null : String(a).toLowerCase();
  const right = b == null || b === '' ? null : String(b).toLowerCase();
  return left === right;
}

/** The list's order without a valid `sort`: the next due date first (`contract-terms.ts`). */
const DEFAULT_LIST_SORT: Sort = { field: 'next_due_date', direction: 'ASC' };
/**
 * The sort fields ordered through a selected alias: the ones computed from the contract terms, and
 * the joined names (the paginated query cannot order on a column of a join it does not select).
 */
const ALIAS_SORT_FIELDS = new Set(['end_date', 'cancellation_deadline', 'next_due_date', 'company_name', 'supplier_name', 'cost_center_name']);
/** The owner's name, as the contract page shows it (`get`): first and last name, null without one. */
const OWNER_NAME_SQL = `(SELECT NULLIF(btrim(concat_ws(' ', ou.first_name, ou.last_name)), '') FROM users ou
  WHERE ou.tenant_id = c.tenant_id AND ou.id = c.owner_user_id)`;

/**
 * The filter on the applications a contract covers (`application_contracts`), for the assistant
 * ("which contracts cover APP-8"): a set of application references (`APP-8`) or names, case
 * ignored; `null` keeps the contracts that cover none. Any other model is not applied. With
 * `scope` (a Business Contributor), only the applications of their participation count, as their
 * applications list and the contract's `covered_applications`.
 */
const COVERED_APPLICATION_FILTER = 'covered_application';

function coveredApplicationCondition(model: any, nextParam: () => string, scope?: ParticipationAccessScope): CompiledCondition | null {
  if (!model || typeof model !== 'object' || model.filterType !== 'set' || !Array.isArray(model.values)) return null;
  const params: Record<string, string | string[]> = {};
  let scoped = '';
  if (scope) {
    const user = nextParam();
    params[user] = scope.userId;
    scoped = ` AND ${applicationParticipantCondition('cov_a', `:${user}`)}`;
  }
  const keys = Array.from(new Set(model.values
    .filter((value: unknown): value is string => typeof value === 'string')
    .map((value: string) => value.trim().toLowerCase())
    .filter(Boolean))) as string[];
  const covers = (match: string) => `EXISTS (SELECT 1 FROM application_contracts cov_l
      JOIN applications cov_a ON cov_a.tenant_id = cov_l.tenant_id AND cov_a.id = cov_l.application_id
     WHERE cov_l.tenant_id = c.tenant_id AND cov_l.contract_id = c.id${scoped}${match})`;
  const parts: string[] = [];
  if (keys.length > 0) {
    const refs = nextParam();
    const names = nextParam();
    params[refs] = keys;
    params[names] = keys;
    parts.push(covers(` AND (lower(cov_a.sequential_id) IN (:...${refs}) OR lower(cov_a.name) IN (:...${names}))`));
  }
  if (model.values.some((value: unknown) => value === null)) parts.push(`NOT ${covers('')}`);
  return parts.length ? { sql: parts.join(' OR '), params } : { sql: '1=0', params: {} };
}

/** The budget figures of the list (`contract-budget.ts`, joined as `cb`), in units of the reporting currency. */
const BUDGET_FIELDS: Record<string, string> = {
  budget_committed: '(cb.committed::numeric / 100)',
  budget_linked: '(cb.linked / 100)',
  budget_gap: '(cb.gap / 100)',
};

@Injectable()
export class ContractsService {
  constructor(
    @InjectRepository(Contract) private readonly repo: Repository<Contract>,
    @InjectRepository(ContractSpendItem) private readonly linksRepo: Repository<ContractSpendItem>,
    @InjectRepository(ContractLink) private readonly urlsRepo: Repository<ContractLink>,
    @InjectRepository(ContractAttachment) private readonly attachRepo: Repository<ContractAttachment>,
    private readonly audit: AuditService,
    private readonly unifiedTasks: TasksUnifiedService,
    private readonly storage: StorageService,
    private readonly itemContacts: ContractContactsService,
    private readonly notifications: NotificationsService,
    private readonly fxRates: FxRateService,
  ) {}

  /**
   * The list's filter targets. The end date, the cancellation deadline, the next due date and the
   * state are those of the current term as of `today` (`contract-terms.ts`), like the values the
   * list returns; the state with the tenant's decision window (`windowDays`) and the decisions
   * recorded in the audit log (`renewalDecisionSql`).
   */
  private contractFilterTargets(today: string, windowDays: number, withBudget = false, withCompliance = false, tasks: RecordTasksRead = null): Record<string, FilterTargetConfig> {
    const terms = contractTermsSql('c', sqlDateLiteral(today), { decisionWindowDays: windowDays, renewalDecision: renewalDecisionSql('c') });
    // The compliance summary, when the list joins it as `cc` (its sort or its filter is asked for).
    const compliance: Record<string, FilterTargetConfig> = withCompliance
      ? { compliance_state: { expression: 'cc.state', dataType: 'string' } }
      : {};
    const budget: Record<string, FilterTargetConfig> = withBudget
      ? {
          ...Object.fromEntries(Object.entries(BUDGET_FIELDS).map(([field, expression]) => [
            field,
            { expression, numericExpression: expression, textExpression: `CAST(${expression} AS TEXT)`, dataType: 'number' as const },
          ])),
          budget_state: { expression: 'cb.state', dataType: 'string' },
        }
      : {};
    return {
      ...budget,
      ...compliance,
      id: { expression: 'c.id', dataType: 'string' },
      name: { expression: 'c.name', dataType: 'string' },
      status: { expression: 'c.status', textExpression: 'CAST(c.status AS TEXT)', dataType: 'string' },
      company_id: { expression: 'c.company_id', dataType: 'string' },
      supplier_id: { expression: 'c.supplier_id', dataType: 'string' },
      owner_user_id: { expression: 'c.owner_user_id', dataType: 'string' },
      owner_name: { expression: OWNER_NAME_SQL, dataType: 'string' },
      start_date: { expression: 'c.start_date', dataType: 'date' },
      end_date: { expression: terms.currentTermEnd, dataType: 'date' },
      cancellation_deadline: { expression: terms.cancellationDeadline, dataType: 'date' },
      next_due_date: { expression: terms.nextDueDate, dataType: 'date' },
      term_state: { expression: terms.termState, dataType: 'string' },
      // The contract is past its first term (tacit renewals included).
      renewed: { expression: `(${terms.termIndex} > 0)`, dataType: 'boolean' },
      duration_months: {
        expression: 'c.duration_months',
        numericExpression: 'c.duration_months',
        textExpression: 'CAST(c.duration_months AS TEXT)',
        dataType: 'number',
      },
      auto_renewal: { expression: 'c.auto_renewal', dataType: 'boolean' },
      notice_period_months: {
        expression: 'c.notice_period_months',
        numericExpression: 'c.notice_period_months',
        textExpression: 'CAST(c.notice_period_months AS TEXT)',
        dataType: 'number',
      },
      yearly_amount_at_signature: {
        expression: 'c.yearly_amount_at_signature',
        numericExpression: 'c.yearly_amount_at_signature',
        textExpression: 'CAST(c.yearly_amount_at_signature AS TEXT)',
        dataType: 'number',
      },
      currency: { expression: 'c.currency', dataType: 'string' },
      billing_frequency: { expression: 'c.billing_frequency', dataType: 'string' },
      notes: { expression: 'c.notes', dataType: 'string' },
      created_at: { expression: 'c.created_at', textExpression: 'CAST(c.created_at AS TEXT)', dataType: 'string' },
      updated_at: { expression: 'c.updated_at', textExpression: 'CAST(c.updated_at AS TEXT)', dataType: 'string' },
      company_name: { expression: 'comp.name', dataType: 'string' },
      supplier_name: { expression: 'sup.name', dataType: 'string' },
      cost_center_id: { expression: 'c.cost_center_id', dataType: 'string' },
      cost_center_name: { expression: 'ccn.name', dataType: 'string' },
      // The budget lines linked to the contract, of both natures, as the list counts them.
      linked_lines_count: {
        expression: `(SELECT COUNT(*) FROM contract_spend_items l WHERE l.tenant_id = c.tenant_id AND l.contract_id = c.id${ANY_LINE_LINK})`,
        dataType: 'number',
      },
      // The Task column: the status and the description of the contract's latest task.
      ...(tasks ? { latest_task_text: {
        expression: `(SELECT concat_ws(': ', NULLIF(lt.status::text, ''), lt.description) FROM tasks lt
          WHERE lt.tenant_id = c.tenant_id AND lt.related_object_type = 'contract' AND lt.related_object_id = c.id
          ${tasks.scope ? `AND ${taskParticipantCondition('lt', ':latestTaskReader')}` : ''}
          ORDER BY lt.created_at DESC LIMIT 1)`,
        dataType: 'string' as const,
      } } : {}),
    };
  }

  /**
   * The contracts a list request selects: the tenant, the status scope (read from the end of
   * validity), the column filters and the quick search. `omitFilters` leaves column filters out
   * (the count behind a quick filter ignores the filter it sets). Shared by the rows, the ids
   * and the totals, so they always cover the same contracts. With `budget`, the contracts' budget
   * figures (`contract-budget.ts`) join as `cb`, for the filters, the sort and the totals. With
   * `compliance`, the compliance summaries (`contract-compliance.ts`) join as `cc` when the request
   * sorts or filters on them, and only then. `windowDays`: the tenant's decision window
   * (`readDecisionWindowDays`), for the state.
   */
  private listQuery(
    mg: EntityManager,
    query: any,
    opts: {
      windowDays: number;
      exportAll?: boolean;
      omitFilters?: string[];
      budget?: ContractBudgetCoverage | null;
      compliance?: ContractComplianceInputs | null;
      coveredApplications?: CoveredApplicationsAccess;
      tasks?: RecordTasksRead;
    },
  ) {
    const repo = mg.getRepository(Contract);
    const parsed = opts.exportAll
      ? parseExportPagination(query, DEFAULT_LIST_SORT)
      : parsePagination(query, DEFAULT_LIST_SORT);
    const { status, q, filters } = parsed;
    const { status: statusFromAg, matchNone, sanitizedFilters } = extractStatusFilterFromAgModel(filters);
    const filtersToApply = sanitizedFilters ?? filters;
    const today = utcDateYmd(new Date());
    const budget = opts.budget ?? null;
    const complianceFiltered = !!filtersToApply && typeof filtersToApply === 'object'
      && Object.prototype.hasOwnProperty.call(filtersToApply, 'compliance_state')
      && !opts?.omitFilters?.includes('compliance_state');
    const compliance = opts?.compliance && (parsed.sort.field === 'compliance_state' || complianceFiltered) ? opts.compliance : null;
    const filterTargets = this.contractFilterTargets(today, opts.windowDays, budget !== null, compliance !== null, opts.tasks);
    const nextParam = createParamNameGenerator('c');
    const compiledFilters: CompiledCondition[] = [];
    if (filtersToApply && typeof filtersToApply === 'object') {
      for (const [field, model] of Object.entries(filtersToApply)) {
        if (opts?.omitFilters?.includes(field)) continue;
        // The reference column shows `CTR-12`; the assistant's `reference` filter lists references.
        if (field === 'item_number') {
          const reference = contractReferenceFilter(model, 'c.item_number', nextParam);
          if (reference) compiledFilters.push(reference);
          continue;
        }
        if (field === COVERED_APPLICATION_FILTER) {
          // Not applied for a caller who does not read the applications: it would name what they cover.
          if (!opts.coveredApplications) continue;
          const covered = coveredApplicationCondition(model, nextParam, opts.coveredApplications.scope);
          if (covered) compiledFilters.push(covered);
          continue;
        }
        const target = filterTargets[field];
        if (!target) continue;
        const condition = compileAgFilterCondition(model, target, nextParam);
        if (condition) compiledFilters.push(condition);
      }
    }
    const quickSearchConditions = q
      ? buildQuickSearchConditions(q, ['c.name', 'comp.name', 'sup.name', 'c.notes'], nextParam)
      : [];
    // `CTR-12` also finds that contract exactly; digits alone stay a text search.
    const searchedNumber = q ? contractReferenceNumber(q) : null;
    if (searchedNumber !== null) {
      const param = nextParam();
      quickSearchConditions.push({ sql: `c.item_number = :${param}`, params: { [param]: searchedNumber } });
    }
    // `CTR-1` keeps every contract whose reference starts with it (CTR-1, CTR-10 to CTR-19), beside
    // the one it names whole; the prefix stays mandatory, so the digits alone stay a text search.
    const searchedStart = q ? parseReferenceStart(q, CONTRACT_REFERENCE_PREFIX) : null;
    if (searchedStart !== null) {
      const param = nextParam();
      quickSearchConditions.push({ sql: `c.item_number::text LIKE :${param} || '%'`, params: { [param]: searchedStart } });
    }
    const includeDisabled =
      String(query.includeDisabled ?? '').toLowerCase() === '1' ||
      String(query.includeDisabled ?? '').toLowerCase() === 'true';

    const qb = repo
      .createQueryBuilder('c')
      .leftJoin('companies', 'comp', 'comp.id = c.company_id AND comp.tenant_id = c.tenant_id')
      .leftJoin('suppliers', 'sup', 'sup.id = c.supplier_id AND sup.tenant_id = c.tenant_id')
      .leftJoin('cost_centers', 'ccn', 'ccn.id = c.cost_center_id AND ccn.tenant_id = c.tenant_id')
      .where('c.tenant_id = app_current_tenant()');
    if (opts.tasks?.scope) qb.setParameter('latestTaskReader', opts.tasks.scope.userId);
    if (budget) {
      // One row per contract read, for the one year asked: the aggregates `readContractBudgetCoverage`
      // computed outside the window when the person is limited, never a linked line.
      qb.addCommonTableExpression(contractBudgetRowsSql(budget.rows), 'cb', { materialized: true })
        .leftJoin('cb', 'cb', 'cb.contract_id = c.id')
        .setParameters(contractBudgetRowsParams(budget.rows));
    }
    if (compliance) {
      // One row per contract of the tenant, computed once.
      qb.addCommonTableExpression(complianceSummarySql(false), 'cc', { materialized: true })
        .leftJoin('cc', 'cc', 'cc.contract_id = c.id')
        .setParameters(complianceParams(compliance));
    }
    // The status is read from the end of validity (the stored one is not updated when the date passes).
    applyStatusFilter(qb, { alias: 'c', explicitStatus: status ?? statusFromAg ?? null, includeDisabled, matchNone });
    // Parenthesized, so no condition can widen the tenant predicate above.
    compiledFilters.forEach((cond) => qb.andWhere(`(${cond.sql})`, cond.params));
    if (quickSearchConditions.length > 0) {
      qb.andWhere(
        new Brackets((sub) => {
          quickSearchConditions.forEach((cond, idx) => {
            if (idx === 0) sub.where(cond.sql, cond.params);
            else sub.orWhere(cond.sql, cond.params);
          });
        }),
      );
    }
    return { qb, parsed, today, filterTargets };
  }

  /**
   * Orders a list query. The term values sort through a selected alias; the next due date puts
   * the contracts without one (ended) last in both directions.
   */
  private async applyListSort(qb: SelectQueryBuilder<Contract>, sort: Sort, filterTargets: Record<string, FilterTargetConfig>) {
    // The budget figures sort when the list joins them (a budget year and column were given).
    const budgetSorts = filterTargets.budget_state ? BUDGET_FIELDS : {};
    // The compliance summary sorts when the list joins it (`listQuery`).
    const complianceSorts: Record<string, string> = filterTargets.compliance_state ? { compliance_state: COMPLIANCE_SORT_EXPRESSION } : {};
    const sortExpressions: Record<string, string> = {
      ...budgetSorts,
      ...complianceSorts,
      item_number: 'c.item_number',
      name: 'c.name',
      status: 'c.status',
      company_name: 'comp.name',
      supplier_name: 'sup.name',
      cost_center_id: 'c.cost_center_id',
      cost_center_name: 'ccn.name',
      start_date: 'c.start_date',
      end_date: filterTargets.end_date.expression,
      cancellation_deadline: filterTargets.cancellation_deadline.expression,
      next_due_date: filterTargets.next_due_date.expression,
      duration_months: 'c.duration_months',
      auto_renewal: 'c.auto_renewal',
      notice_period_months: 'c.notice_period_months',
      yearly_amount_at_signature: 'c.yearly_amount_at_signature',
      currency: 'c.currency',
      billing_frequency: 'c.billing_frequency',
      created_at: 'c.created_at',
      updated_at: 'c.updated_at',
    };
    const sortField = sortExpressions[sort.field] ? sort.field : DEFAULT_LIST_SORT.field;
    const sortExpr = sortExpressions[sortField];
    const direction = sort.field === sortField ? sort.direction : DEFAULT_LIST_SORT.direction;
    if (ALIAS_SORT_FIELDS.has(sortField) || budgetSorts[sortField] || complianceSorts[sortField]) {
      qb.addSelect(sortExpr, `sort_${sortField}`);
      // Without a value (no next due date, no rate for the currency): last in both directions.
      qb.orderBy(`sort_${sortField}`, direction, sortField === 'next_due_date' || budgetSorts[sortField] ? 'NULLS LAST' : undefined);
    } else if (CONTRACT_TEXT_SORTS.has(sortField)) {
      // Text alphabetically, case and accents ignored, through a selected alias (paged over joins).
      const textKey = await textSortKey(qb.connection.manager);
      qb.addSelect(textKey(sortExpr), `sort_${sortField}`);
      qb.orderBy(`sort_${sortField}`, direction);
    } else {
      qb.orderBy(sortExpr, direction);
    }
    if (sortExpr !== 'c.created_at') qb.addOrderBy('c.created_at', 'DESC');
    // Last, so equal rows keep one order from page to page.
    qb.addOrderBy('c.id', 'ASC');
  }

  /**
   * The budget figures a list request asks for: its `budget_year` and `budget_column`, when the
   * caller may read the budget (otherwise they are ignored). The contracts the list can show are
   * read first, under the person's access (spec §5.4): a limited person's coverage comes from the
   * window of `readContractBudgetCoverage`, which returns the per-contract aggregates only. An
   * unscoped person reads every contract, as before.
   */
  private async listBudgetInputs(
    mg: EntityManager,
    query: any,
    opts?: ListReadOptions & { offerYears?: boolean },
  ): Promise<ContractBudgetCoverage | null> {
    if (!opts?.budgetAccess) return null;
    const selection = parseContractBudgetSelection(query, contractBudgetCurrentYear());
    if (!selection) return null;
    const tenantId = await this.sessionTenantId(mg);
    const contractIds: string[] | null = (await isLimitedTransaction(mg))
      ? (await mg.query(`SELECT id FROM contracts WHERE tenant_id = app_current_tenant()`)).map((row: { id: string }) => row.id)
      : null;
    return readContractBudgetCoverage(
      { fxRates: this.fxRates },
      mg,
      tenantId,
      [selection.year],
      selection.column,
      contractIds,
      opts?.offerYears ? { offerYears: { currentYear: contractBudgetCurrentYear() } } : undefined,
    );
  }

  private async sessionTenantId(mg: EntityManager): Promise<string> {
    const [row] = await mg.query(`SELECT app_current_tenant() AS id`);
    if (!row?.id) throw new BadRequestException('Tenant context is required');
    return row.id as string;
  }

  async list(query: any, opts?: ListReadOptions & { exportAll?: boolean }) {
    const mg = opts?.manager ?? this.repo.manager;
    const budget = await this.listBudgetInputs(mg, query, opts);
    const compliance = await loadContractComplianceInputs(mg);
    const windowDays = await readDecisionWindowDays(mg);
    const { qb: qbBase, parsed, today, filterTargets } = this.listQuery(mg, query, {
      windowDays, exportAll: opts?.exportAll, budget, compliance, coveredApplications: opts?.coveredApplications, tasks: opts?.tasks,
    });
    const { page, limit, skip, sort } = parsed;

    const total = await qbBase.clone().getCount();
    const qb = qbBase.clone();
    await this.applyListSort(qb, sort, filterTargets);
    qb.skip(skip).take(limit);
    const items = await qb.getMany();

    // augment supplier/company names, linked count, and derived dates
    const supplierIds = Array.from(new Set(items.map(i => i.supplier_id).filter(Boolean))) as string[];
    const companyIds = Array.from(new Set(items.map(i => i.company_id).filter(Boolean))) as string[];
    const centreIds = Array.from(new Set(items.map(i => i.cost_center_id).filter(Boolean))) as string[];
    const ownerIds = Array.from(new Set(items.map(i => i.owner_user_id).filter(Boolean))) as string[];
    // One after the other: the request's single connection runs its queries in turn anyway.
    const suppliers = supplierIds.length ? await mg.query(`SELECT id, name FROM suppliers WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [supplierIds]) : [];
    const companies = companyIds.length ? await mg.query(`SELECT id, name FROM companies WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [companyIds]) : [];
    const centres = centreIds.length ? await mg.query(`SELECT id, name FROM cost_centers WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [centreIds]) : [];
    const owners = ownerIds.length
      ? await mg.query(`SELECT id, NULLIF(btrim(concat_ws(' ', first_name, last_name)), '') AS name FROM users WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [ownerIds])
      : [];
    const sById = new Map<string, any>(suppliers.map((r: any) => [r.id, r]));
    const cById = new Map<string, any>(companies.map((r: any) => [r.id, r]));
    const nById = new Map<string, any>(centres.map((r: any) => [r.id, r]));
    const ownerById = new Map<string, string | null>(owners.map((r: any) => [r.id, r.name ?? null]));

    const contractIds = items.map(i => i.id);
    // The budget lines of both natures (spend/budget-nature.ts).
    const counts: Array<{ contract_id: string; c: string }> = contractIds.length
      ? await mg.query(
          `SELECT l.contract_id, COUNT(*)::text as c FROM contract_spend_items l
            WHERE l.tenant_id = app_current_tenant() AND l.contract_id = ANY($1)${ANY_LINE_LINK}
            GROUP BY l.contract_id`,
          [contractIds],
        )
      : [];
    const countById = new Map<string, number>(counts.map((r) => [r.contract_id, Number(r.c)]));

    const latestTasks: Array<{ id: string; related_object_id: string; title: string | null; description: string | null; status: string; created_at: Date }> = contractIds.length && opts?.tasks
      ? await mg.query(
          `SELECT DISTINCT ON (t.related_object_id) t.id, t.related_object_id, t.title, t.description, t.status, t.created_at
           FROM tasks t WHERE t.tenant_id = app_current_tenant() AND t.related_object_type = 'contract' AND t.related_object_id = ANY($1)
           ${opts.tasks.scope ? `AND ${taskParticipantCondition('t', '$2')}` : ''}
           ORDER BY t.related_object_id, t.created_at DESC`, opts.tasks.scope ? [contractIds, opts.tasks.scope.userId] : [contractIds])
      : [];
    const latestById = new Map(latestTasks.map(t => [t.related_object_id, t]));

    // The page's budget figures, from the aggregates the coverage computed (spec §5.4: the same
    // figures the list sorted and filtered on, over every linked line of each visible contract).
    const pageIds = new Set(contractIds);
    const budgetById = new Map<string, ContractBudgetRow>(
      budget && contractIds.length
        ? budget.rows.filter((row) => pageIds.has(row.contract_id)).map((row) => [row.contract_id, row])
        : [],
    );
    // The page's compliance summaries, by batch of ids (`contract-compliance.ts`).
    const complianceById = await readComplianceSummaries(mg, compliance, contractIds);
    // The decisions recorded for the page's contracts: a contract renewed, or left to end, is not to decide.
    const decisions = await readRenewalDecisions(mg, contractIds);

    // `editable` for a limited person, by the same SQL function as the UPDATE policy; nothing for
    // an unscoped one (the key stays absent).
    const editableById = await contractEditableFields(mg, contractIds);
    const enriched: ListItem[] = items.map((i) => {
      const figures = budgetById.get(i.id);
      return {
        ...i,
        ...(editableById.has(i.id) ? { editable: editableById.get(i.id) === true } : {}),
        ...contractTermFields(i, today, { decisionWindowDays: windowDays, renewalDecision: renewalDecisionOf(decisions, i.id) }),
        // From the end of validity, like the filter: the stored status stays enabled once the date passes.
        status: deriveStatusFromDisabledAt(i.disabled_at),
        supplier: i.supplier_id ? { id: i.supplier_id, name: sById.get(i.supplier_id)?.name ?? '' } : null,
        company: i.company_id ? { id: i.company_id, name: cById.get(i.company_id)?.name ?? '' } : null,
        cost_center_name: i.cost_center_id ? nById.get(i.cost_center_id)?.name ?? '' : null,
        owner_name: i.owner_user_id ? ownerById.get(i.owner_user_id) ?? null : null,
        linked_lines_count: countById.get(i.id) ?? 0,
        ...(opts?.tasks ? { latest_task: latestById.get(i.id) ? {
          id: latestById.get(i.id)!.id,
          status: latestById.get(i.id)!.status,
          description: latestById.get(i.id)!.description || undefined,
          created_at: latestById.get(i.id)!.created_at,
        } : null } : {}),
        compliance: complianceById.get(i.id) ?? { expected: 0, missing: 0, to_check: 0, state: 'none' },
        ...(budget
          ? {
              budget_committed: figures?.committed ?? null,
              budget_linked: figures?.linked ?? 0,
              budget_linked_fx_missing: figures?.linked_fx_missing ?? false,
              budget_gap: figures?.gap ?? null,
              budget_state: figures?.state ?? null,
            }
          : {}),
      };
    });

    return { items: enriched, total, page, limit };
  }

  /**
   * The footer of the list for the same request (search, filters, status scope): the number of
   * contracts and the sum of their yearly amounts in the tenant's reporting currency, converted
   * with the rates of this year's budget (the latest rate set of the year, as the budget's live
   * columns: `contractFxRates`). Contracts in a currency without a rate stay out of the sum and are
   * counted by currency in `excluded`. `to_decide_count`: the contracts the "to decide" quick filter
   * shows, the state filter itself left out; `decision_window_days`: the tenant's window it uses.
   *
   * With a budget year and column (`budget_year`, `budget_column`) and the right to read the
   * budget, `budget` sums the list's budget figures (`contract-budget.ts`): committed (contracts
   * whose currency has no rate that year left out and counted in `excluded`), linked, gap (over
   * the contracts with a committed amount), the counts of the "no budget line" and "under-budgeted"
   * quick filters (the budget state filter left out), and the years the selector offers.
   * `linked_fx_missing`: the linked lines of those contracts left out of `linked` for lack of a
   * rate, by currency and year (`[{ currency, year, lines }]`, `[]` when none).
   */
  async totals(query: any, opts?: ListReadOptions & { tenantId?: string }) {
    const mg = opts?.manager ?? this.repo.manager;
    // The selector's years are read in the coverage window too: the previous year may hold only a
    // hidden line's budget (spec §5.4).
    const budget = await this.listBudgetInputs(mg, query, { ...opts, offerYears: true });
    const compliance = await loadContractComplianceInputs(mg);
    const windowDays = await readDecisionWindowDays(mg, opts?.tenantId);
    const covered = opts?.coveredApplications;
    const { qb } = this.listQuery(mg, query, { windowDays, exportAll: true, budget, compliance, coveredApplications: covered, tasks: opts?.tasks });
    const groups: Array<{ currency: string; count: string; amount: string }> = await qb
      .clone()
      .select(`UPPER(TRIM(COALESCE(c.currency, '')))`, 'currency')
      .addSelect('COUNT(*)::text', 'count')
      .addSelect('COALESCE(SUM(c.yearly_amount_at_signature), 0)::text', 'amount')
      .groupBy(`UPPER(TRIM(COALESCE(c.currency, '')))`)
      .getRawMany();
    groups.sort((a, b) => a.currency.localeCompare(b.currency));

    const { qb: stateBase, filterTargets } = this.listQuery(mg, query, { windowDays, exportAll: true, omitFilters: ['term_state'], budget, compliance, coveredApplications: covered, tasks: opts?.tasks });
    const toDecideCount = await stateBase
      .andWhere(`${filterTargets.term_state.expression} = 'to_decide'`)
      .getCount();

    const tenantId = opts?.tenantId ?? (await this.sessionTenantId(mg));
    const year = Number(utcDateYmd(new Date()).slice(0, 4));
    const fx = await contractFxRates(this.fxRates, mg, tenantId, [year]);

    let count = 0;
    let amount = 0;
    const excluded: Array<{ currency: string; count: number }> = [];
    for (const group of groups) {
      const n = Number(group.count);
      count += n;
      const currency = group.currency || 'EUR';
      const rate = fx.rateOf(year, currency);
      if (rate === null) {
        excluded.push({ currency, count: n });
        continue;
      }
      amount += this.fxRates.convertValue(Number(group.amount), rate);
    }
    return {
      count,
      yearly_amount: Math.round(amount * 100) / 100,
      reporting_currency: fx.reportingCurrency,
      fx_year: year,
      excluded,
      to_decide_count: toDecideCount,
      decision_window_days: windowDays,
      ...(budget ? { budget: await this.budgetTotals(mg, query, budget, compliance, windowDays, covered, opts?.tasks) } : {}),
    };
  }

  /** The `budget` part of the totals (see `totals`). */
  private async budgetTotals(
    mg: EntityManager,
    query: any,
    budget: ContractBudgetCoverage,
    compliance: ContractComplianceInputs,
    windowDays: number,
    coveredApplications: CoveredApplicationsAccess | undefined,
    tasks: RecordTasksRead | undefined,
  ) {
    const { qb } = this.listQuery(mg, query, { windowDays, exportAll: true, budget, compliance, coveredApplications, tasks });
    const sums: { committed: string | null; linked: string | null; gap: string | null } = await qb
      .clone()
      .select('SUM(cb.committed::numeric)::text', 'committed')
      .addSelect('SUM(cb.linked)::text', 'linked')
      .addSelect('SUM(cb.gap)::text', 'gap')
      .getRawOne() ?? { committed: null, linked: null, gap: null };
    const excluded: Array<{ currency: string; count: string }> = await qb
      .clone()
      .select(`COALESCE(NULLIF(UPPER(TRIM(c.currency)), ''), 'EUR')`, 'currency')
      .addSelect('COUNT(*)::text', 'count')
      .andWhere('cb.committed IS NULL')
      .groupBy(`COALESCE(NULLIF(UPPER(TRIM(c.currency)), ''), 'EUR')`)
      .getRawMany();
    excluded.sort((a, b) => a.currency.localeCompare(b.currency));
    const { qb: stateBase } = this.listQuery(mg, query, { windowDays, exportAll: true, omitFilters: ['budget_state'], budget, compliance, coveredApplications, tasks });
    const counts: { no_line: string; under: string } = await stateBase
      .select(`COUNT(*) FILTER (WHERE cb.state = 'no_line')::text`, 'no_line')
      .addSelect(`COUNT(*) FILTER (WHERE cb.state = 'under')::text`, 'under')
      .getRawOne() ?? { no_line: '0', under: '0' };
    const units = (cents: string | null) => (cents == null ? 0 : Math.round(Number(cents)) / 100);
    const [year] = budget.years;
    // The linked lines without a rate of the contracts in scope (the list's request), counted by
    // currency and year. The counts are the per-contract aggregates the window returned: a limited
    // person never gets the id or the amount of a line they cannot read.
    const missing = new Map<string, { currency: string; year: number; lines: number }>();
    const incomplete: Array<{ id: string }> = budget.fxMissingByContract.size > 0
      ? await qb.clone().select('c.id', 'id').andWhere('cb.linked_fx_missing').getRawMany()
      : [];
    for (const row of incomplete) {
      for (const pair of budget.fxMissingByContract.get(row.id) ?? []) {
        if (pair.year !== year) continue;
        const key = `${pair.currency}:${pair.year}`;
        const entry = missing.get(key) ?? { currency: pair.currency, year: pair.year, lines: 0 };
        entry.lines += pair.lines;
        missing.set(key, entry);
      }
    }
    const linkedFxMissing = Array.from(missing.values()).sort((a, b) => a.currency.localeCompare(b.currency) || a.year - b.year);
    return {
      year,
      column: budget.column,
      reporting_currency: budget.reportingCurrency,
      committed: units(sums.committed),
      linked: units(sums.linked),
      gap: units(sums.gap),
      linked_fx_missing: linkedFxMissing,
      excluded: excluded.map((entry) => ({ currency: entry.currency, count: Number(entry.count) })),
      no_line_count: Number(counts.no_line),
      under_count: Number(counts.under),
      years: budget.offerYears ?? await contractBudgetYears(mg, budget.tenantId, contractBudgetCurrentYear(), year),
    };
  }

  /** `tasks`: the caller's read of the contract's tasks (`latest_task`), as in the list. */
  async get(id: string, opts?: { manager?: EntityManager; tasks?: RecordTasksRead }) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(Contract);
    const linksRepo = mg.getRepository(ContractSpendItem);
    const urlsRepo = mg.getRepository(ContractLink);
    const attachRepo = mg.getRepository(ContractAttachment);
    const found = await repo.findOne({ where: { id, tenant_id: sessionTenant() } });
    if (!found) throw new NotFoundException('Contract not found');
    const tenantId = found.tenant_id;
    const windowDays = await readDecisionWindowDays(mg, tenantId);
    const decisions = await readRenewalDecisions(mg, [found.id]);
    const terms = contractTermFields(found, utcDateYmd(new Date()), { decisionWindowDays: windowDays, renewalDecision: renewalDecisionOf(decisions, found.id) });
    const linked = await linksRepo.find({ where: { tenant_id: tenantId, contract_id: id } });
    const spendIds = linked.map(l => l.spend_item_id);
    const spendItems = spendIds.length
      ? await mg.query(`SELECT id, product_name, item_number FROM spend_items WHERE tenant_id = $1 AND id = ANY($2) AND nature = 'opex'`, [tenantId, spendIds])
      : [];
    const links = await urlsRepo.find({ where: { tenant_id: tenantId, contract_id: id } });
    const attachments = await attachRepo.find({ where: { tenant_id: tenantId, contract_id: id } });
    const latestTaskRows: Array<{ id: string; title: string | null; description: string | null; status: string; created_at: Date; due_date?: string | null; assignee_user_id?: string | null }>
      = !opts?.tasks ? [] : await mg.query(
        `SELECT t.id, t.title, t.description, t.status, t.created_at, to_char(t.due_date, 'YYYY-MM-DD') AS due_date, t.assignee_user_id FROM tasks t
         WHERE t.tenant_id = $1 AND t.related_object_type = 'contract' AND t.related_object_id = $2
         ${opts.tasks.scope ? `AND ${taskParticipantCondition('t', '$3')}` : ''}
         ORDER BY t.created_at DESC LIMIT 1`, opts.tasks.scope ? [tenantId, id, opts.tasks.scope.userId] : [tenantId, id]);
    // The due date leaves SQL as text: the driver reads a `date` column at the server's local
    // midnight, a day early on a server outside UTC. It goes back out as the Date the response
    // has always carried on a UTC server: midnight UTC of that day, the day itself on the wire.
    const firstLatestTask = latestTaskRows?.[0] ?? null;
    const latest_task = firstLatestTask
      ? { ...firstLatestTask, due_date: firstLatestTask.due_date ? new Date(`${firstLatestTask.due_date}T00:00:00.000Z`) : null }
      : null;
    // The names the page's header shows, read with the contract (no request per picker).
    const [names]: Array<{
      supplier_name: string | null; company_name: string | null; cost_center_name: string | null; owner_name: string | null;
      supplier_option: { id: string; item_number: number; name: string; erp_supplier_id: string | null; status: string } | null;
      company_option: { id: string; item_number: number; name: string } | null;
    }> = await mg.query(
      `SELECT sup.name AS supplier_name, comp.name AS company_name, cc.name AS cost_center_name,
              CASE WHEN sup.id IS NOT NULL THEN json_build_object('id', sup.id, 'item_number', sup.item_number, 'name', sup.name,
                'erp_supplier_id', sup.erp_supplier_id, 'status', sup.status) END AS supplier_option,
              CASE WHEN comp.id IS NOT NULL THEN json_build_object('id', comp.id, 'item_number', comp.item_number, 'name', comp.name) END AS company_option,
              NULLIF(btrim(concat_ws(' ', u.first_name, u.last_name)), '') AS owner_name
         FROM contracts c
         LEFT JOIN suppliers sup ON sup.tenant_id = c.tenant_id AND sup.id = c.supplier_id
         LEFT JOIN companies comp ON comp.tenant_id = c.tenant_id AND comp.id = c.company_id
         LEFT JOIN cost_centers cc ON cc.tenant_id = c.tenant_id AND cc.id = c.cost_center_id
         LEFT JOIN users u ON u.tenant_id = c.tenant_id AND u.id = c.owner_user_id
        WHERE c.tenant_id = $1 AND c.id = $2`,
      [tenantId, id],
    );
    // A contract read through one of its lines (spec §5.4 "Exception"): its attachments and
    // document links stay closed (so `links` and `attachments` are empty above), and this count,
    // from `data_access_hidden_count` (lot 5, run 5A), gives their number. 0 when the contract is
    // directly readable, absent for an unscoped person.
    const limited = await isLimitedTransaction(mg);
    const closedDocuments = limited
      ? Number((await mg.query(`SELECT coalesce(data_access_hidden_count('contract_document', $1), 0) AS n`, [found.id]))[0]?.n ?? 0)
      : null;
    return {
      ...found,
      ...(await contractEditableField(mg, found.id)),
      ...terms,
      // The tenant's decision window: the page draws it on the timeline (`contract-settings.service.ts`).
      decision_window_days: windowDays,
      supplier_name: names?.supplier_name ?? null,
      // The supplier picker's option, reference included, as the supplier lookup gives it.
      supplier_option: names?.supplier_option ?? null,
      company_name: names?.company_name ?? null,
      // The company picker's option, reference included, as the company lookup gives it.
      company_option: names?.company_option ?? null,
      cost_center_name: names?.cost_center_name ?? null,
      owner_name: names?.owner_name ?? null,
      linked_spend_items: spendItems,
      links,
      attachments,
      ...(closedDocuments !== null ? { closed_documents_count: closedDocuments } : {}),
      ...(opts?.tasks ? { latest_task } : {}),
    };
  }

  private validateInput(body: {
    start_date?: string | null;
    billing_frequency?: string | null;
    currency?: string | null;
    company_id?: string | null;
    supplier_id?: string | null;
  }, written: ContractUpsertDto, stored?: Contract) {
    // The values the terms are computed from, when the write changes them: a contract that already
    // holds an older one still opens and still saves its other fields.
    const changes = (column: 'duration_months' | 'notice_period_months') => written[column] != null && Number(written[column]) !== Number(stored?.[column]);
    if ((changes('duration_months') && Number(written.duration_months) > CONTRACT_MONTHS_MAX)
      || (changes('notice_period_months') && Number(written.notice_period_months) > CONTRACT_MONTHS_MAX)) {
      throw new BadRequestException(MONTHS_OUT_OF_RANGE);
    }
    const start = written.start_date ? String(written.start_date).slice(0, 10) : null;
    const startRefusal = start && start !== String(stored?.start_date ?? '').slice(0, 10) ? startYearRefusal(start) : null;
    if (startRefusal) throw new BadRequestException(startRefusal);
    const end = written.disabled_at ? new Date(written.disabled_at) : null;
    if (end && end.getTime() !== (stored?.disabled_at ? new Date(stored.disabled_at).getTime() : null) && end.getUTCFullYear() > END_YEAR_MAX) {
      throw new BadRequestException(yearRefusal(end.getUTCFullYear(), START_YEARS.min, END_YEAR_MAX));
    }
    const freq = (body.billing_frequency || 'annual').toString();
    const allowed = ['monthly','quarterly','annual','other'];
    if (!allowed.includes(freq)) throw new BadRequestException('billing_frequency must be monthly|quarterly|annual|other');
    if (!body.start_date) throw new BadRequestException('start_date is required');
    if (body.currency && body.currency.length !== 3) throw new BadRequestException('currency must be 3 letters');
    if (!body.company_id) throw new BadRequestException('company_id is required');
    if (!body.supplier_id) throw new BadRequestException('supplier_id is required');
  }

  /**
   * The body without the columns a write never takes, its referenced ids
   * checked in the session tenant (one query): an id of another tenant, or no
   * id at all, is refused as "<Field> not found.". `stored`: the contract the write updates.
   */
  private async writableBody(mg: EntityManager, body: ContractUpsertDto, stored?: Contract): Promise<ContractUpsertDto> {
    const input = { ...(body ?? {}) } as Record<string, unknown>;
    for (const column of NOT_WRITABLE) delete input[column];
    const wanted: Array<{ table: string; label: string; id: string }> = [];
    for (const [column, ref] of Object.entries(CONTRACT_REFERENCES)) {
      const value = input[column];
      if (value == null || value === '') continue;
      if (typeof value !== 'string' || !isUuid(value)) throw new BadRequestException(`${ref.label} not found.`);
      wanted.push({ ...ref, id: value.toLowerCase() });
    }
    if (wanted.length > 0) {
      const params: unknown[] = [];
      const selects = wanted.map((w) => {
        params.push(w.id);
        return `SELECT '${w.table}' AS tbl, id::text AS id FROM ${w.table} WHERE tenant_id = app_current_tenant() AND id = $${params.length}::uuid`;
      });
      const rows: Array<{ tbl: string; id: string }> = await mg.query(selects.join(' UNION ALL '), params);
      const found = new Set(rows.map((row) => `${row.tbl}:${row.id}`));
      for (const w of wanted) {
        if (!found.has(`${w.table}:${w.id}`)) throw new BadRequestException(`${w.label} not found.`);
      }
    }
    // The contract's place in the tree (spec §3.3): a group or a cost center of the tenant, active;
    // a node of another tenant or inactive is a 400, before the placement check. The place the
    // contract already has is kept as it is, inactive or not.
    const place = input['cost_center_id'];
    if (place != null && place !== '') {
      if (typeof place !== 'string' || !isUuid(place)) throw new BadRequestException('Cost center not found.');
      const [node]: Array<{ id: string; status: string }> = await mg.query(
        `SELECT id, status::text AS status FROM cost_centers WHERE tenant_id = app_current_tenant() AND id = $1::uuid`,
        [place.toLowerCase()],
      );
      if (!node) throw new BadRequestException('Cost center not found.');
      if (node.status !== 'enabled' && !sameUuid(place, stored?.cost_center_id)) throw new BadRequestException('This cost center is disabled.');
      input['cost_center_id'] = place.toLowerCase();
    }
    return input as ContractUpsertDto;
  }

  async create(rawBody: ContractUpsertDto, userId?: string, opts?: { manager?: EntityManager; audit?: AuditSourceOptions }) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(Contract);
    assertNameGiven(rawBody?.name, 'create');
    this.validateInput(rawBody, rawBody);
    const body = await this.writableBody(mg, rawBody);
    // The notes are rich text.
    if (body.notes !== undefined) body.notes = await normalizeMarkdownRichText(body.notes, { fieldName: 'notes' });
    // A new contract goes where the person may place it (spec §2.3): the clear refusal comes
    // before the INSERT policy, which would answer 42501.
    await assertContractPlacement(mg, body.company_id ?? null, body.cost_center_id ?? null);
    const { status: statusInput, disabled_at, ...rest } = body ?? {};
    const autoRenewal = body.auto_renewal ?? true;
    const durationMonths = body.duration_months ?? 12;
    const now = new Date();
    const lifecycle = resolveLifecycleState({
      nextStatus: statusInput,
      nextDisabledAt: rest.start_date
        // A new contract has no end of validity to clear: the page sends its empty field as null.
        ? requestedEndOfValidity(statusInput, disabled_at ?? undefined, { start_date: rest.start_date, duration_months: durationMonths, auto_renewal: autoRenewal }, utcDateYmd(now))
        : disabled_at,
      nowFactory: () => now,
    });
    const toCreate: DeepPartial<Contract> = {
      ...rest,
      // These columns are NOT NULL on the entity while the DTO allows null
      name: rest.name ?? undefined,
      company_id: rest.company_id ?? undefined,
      supplier_id: rest.supplier_id ?? undefined,
      start_date: rest.start_date ?? undefined,
      status: lifecycle.status,
      disabled_at: lifecycle.disabled_at,
      duration_months: durationMonths,
      auto_renewal: autoRenewal,
      notice_period_months: body.notice_period_months ?? 1,
      yearly_amount_at_signature: body.yearly_amount_at_signature ?? 0,
      currency: (body.currency || 'EUR').toUpperCase(),
      billing_frequency: body.billing_frequency || 'annual',
    };
    const entity = repo.create(toCreate);
    const saved = await repo.save(entity);
    await this.audit.log({ table: 'contracts', recordId: saved.id, action: 'create', before: null, after: saved, userId, source: opts?.audit?.source, sourceRef: opts?.audit?.sourceRef ?? null }, { manager: mg });
    return { ...saved, ...(await contractEditableField(mg, saved.id)) };
  }

  async update(id: string, rawBody: ContractUpsertDto, userId?: string, opts?: { manager?: EntityManager; audit?: AuditSourceOptions }) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(Contract);
    const existing = await repo.findOne({ where: { id, tenant_id: sessionTenant() } });
    if (!existing) throw new NotFoundException('Contract not found');
    // A contract read but not modifiable (an owner out of the edit nodes, a contract opened
    // through a visible line): the clear 403 before the UPDATE policy would touch no row.
    await assertContractsEditable(mg, [id]);
    assertNameGiven(rawBody?.name, 'update');
    this.validateInput({ ...existing, ...rawBody }, rawBody, existing);
    const body = await this.writableBody(mg, rawBody, existing);
    // The notes are rich text: a changed text is checked as a write, the stored one is kept as it is.
    if (body.notes !== undefined) {
      body.notes = await normalizeMarkdownRichText(body.notes, { fieldName: 'notes', storedValue: existing.notes });
    }
    // An owner edits a field, never the place: a change of company or place must be placable.
    const nextCompany = body.company_id !== undefined ? body.company_id : existing.company_id;
    const nextPlace = body.cost_center_id !== undefined ? body.cost_center_id : existing.cost_center_id;
    const movesCompany = body.company_id !== undefined && !sameUuid(body.company_id, existing.company_id);
    const movesPlace = body.cost_center_id !== undefined && !sameUuid(body.cost_center_id, existing.cost_center_id);
    if (movesCompany || movesPlace) await assertContractPlacement(mg, nextCompany ?? null, nextPlace ?? null);
    const before = { ...existing };
    const { status: statusInput, disabled_at, ...rest } = body ?? {};
    Object.assign(existing, rest);
    const now = new Date();
    const lifecycle = resolveLifecycleState({
      currentDisabledAt: before.disabled_at,
      nextStatus: statusInput,
      // Renewal turned off by this edit: the terms already run are kept, up to now.
      nextDisabledAt: before.auto_renewal ? disabled_at : requestedEndOfValidity(statusInput, disabled_at, existing, utcDateYmd(now)),
      nowFactory: () => now,
    });
    // The status before this edit, from the stored end of validity: the stored
    // status lags until the hourly sync once that date passes.
    const statusBefore = deriveStatusFromDisabledAt(before.disabled_at, now);
    existing.status = lifecycle.status;
    existing.disabled_at = lifecycle.disabled_at;
    // A contract already renewed keeps its terms: without renewal nor end of validity, the term rule ends it after its first term.
    if (turnsOffRenewalOfRenewedContract(before, existing, utcDateYmd(now))) throw new BadRequestException(RENEWED_CONTRACT_RENEWAL_OFF);

    // Detect supplier change for contact sync
    const oldSupplierId = before.supplier_id;
    const newSupplierId = existing.supplier_id;

    const saved = await repo.save(existing);
    await this.audit.log({ table: 'contracts', recordId: saved.id, action: 'update', before, after: saved, userId, source: opts?.audit?.source, sourceRef: opts?.audit?.sourceRef ?? null }, { manager: mg });

    // Sync contacts from supplier if supplier changed
    if (oldSupplierId !== newSupplierId) {
      await syncSupplierContactsWithinUpdate(mg, `contract ${saved.id}`, () =>
        this.itemContacts.syncFromSupplier(saved.id, newSupplierId, userId ?? null, { manager: mg, tenantId: saved.tenant_id, audit: opts?.audit }));
    }

    // Notify owner on status change
    if (statusBefore !== saved.status && saved.owner_user_id) {
      const tenantId = saved.tenant_id;
      const user = await mg.query('SELECT id, email, locale FROM users WHERE tenant_id = $1 AND id = $2 AND status = \'enabled\'', [tenantId, saved.owner_user_id]);
      if (user.length > 0) {
        this.notifications.notifyStatusChange({
          itemType: 'contract',
          itemId: saved.id,
          itemName: saved.name,
          oldStatus: statusBefore,
          newStatus: saved.status,
          recipients: [{ userId: user[0].id, email: user[0].email, locale: user[0].locale }],
          tenantId,
          excludeUserId: userId,
          itemRef: `CTR-${saved.item_number}`,
        });
      }
    }

    return { ...saved, ...(await contractEditableField(mg, saved.id)) };
  }

  /** The contract of the session tenant, or a 404. */
  private async findContract(id: string, mg: EntityManager): Promise<Contract> {
    const found = await mg.getRepository(Contract).findOne({ where: { id, tenant_id: sessionTenant() } });
    if (!found) throw new NotFoundException('Contract not found.');
    return found;
  }

  /**
   * Refuses any id that is not a row of `target` in the tenant: `opex` / `capex`, a line of
   * `spend_items` of that nature (`spend/budget-nature.ts`), or a contract.
   */
  private async assertIdsInTenant(
    mg: EntityManager,
    target: 'opex' | 'capex' | 'contracts',
    tenantId: string,
    ids: string[],
    message: string,
  ) {
    if (ids.length === 0) return;
    const rows: Array<{ id: string }> = target === 'contracts'
      ? await mg.query(`SELECT id FROM contracts WHERE tenant_id = $1 AND id = ANY($2::uuid[])`, [tenantId, ids])
      : await mg.query(`SELECT id FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND nature = $3`, [tenantId, ids, target]);
    if (rows.length !== ids.length) throw new BadRequestException(message);
  }

  // Links
  async listLinkedSpendItems(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const linksRepo = mg.getRepository(ContractSpendItem);
    const rows = await linksRepo.find({ where: { tenant_id: sessionTenant(), contract_id: contractId } });
    const ids = rows.map(r => r.spend_item_id);
    const items = ids.length
      ? await mg.query(`SELECT id, product_name FROM spend_items WHERE tenant_id = app_current_tenant() AND id = ANY($1) AND nature = 'opex'`, [ids])
      : [];
    return { items };
  }

  /**
   * The OPEX lines *added* to a contract link: the ids the person reads; a limited person gets the
   * 404 of a missing line for a hidden one, and 403 for a read-only line. A line that stays linked
   * is not checked again: replacing the set never rewrites it.
   */
  private async assertLinableItems(mg: EntityManager, tenantId: string, ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const rows: Array<{ id: string }> = await mg.query(
      `SELECT id FROM spend_items WHERE tenant_id = $1 AND id = ANY($2::uuid[]) AND nature = 'opex'`,
      [tenantId, ids],
    );
    if (rows.length !== ids.length) {
      if (await isLimitedTransaction(mg)) throw new NotFoundException('Spend item not found.');
      throw new BadRequestException('One or more spend items not found.');
    }
    await assertLinesEditable(mg, ids);
  }

  async bulkReplaceLinkedSpendItems(contractId: string, spendItemIds: string[], opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(ContractSpendItem);
    const contract = await this.findContract(contractId, mg);
    await assertContractsEditable(mg, [contract.id]);
    const tenantId = contract.tenant_id;
    const uniqueIds = Array.from(new Set((spendItemIds || []).filter(Boolean)));
    // The contract's links to OPEX lines only: a link to a line of another nature is kept as it is.
    const existing: Array<{ id: string; spend_item_id: string }> = await mg.query(
      `SELECT l.id, l.spend_item_id FROM contract_spend_items l WHERE l.tenant_id = $1 AND l.contract_id = $2${OPEX_LINK}`,
      [tenantId, contract.id],
    );
    const existingSet = new Set(existing.map(e => e.spend_item_id));
    const added = uniqueIds.filter(id => !existingSet.has(id));
    const removedLinks = existing.filter((e) => !uniqueIds.includes(e.spend_item_id)).map((e) => e.spend_item_id);
    // Only the lines added need a readable, modifiable line: one that stays linked is not rewritten.
    await this.assertLinableItems(mg, tenantId, added);
    // Deleting a link is a write on its line too: a read-only line refuses it (the link trigger).
    await assertLinesEditable(mg, removedLinks);
    const toInsert = added.map(id => repo.create({ tenant_id: tenantId, contract_id: contract.id, spend_item_id: id }));
    // Only the links to the lines the person reads are deleted: the join on spend_items is
    // filtered by the line policy (spec §6.4); the naive DELETE would remove the hidden links too.
    const [removed]: Array<{ n: number }> = await mg.query(
      `WITH removed AS (
         DELETE FROM contract_spend_items l
          USING spend_items i
          WHERE l.tenant_id = $1 AND l.contract_id = $2
            AND i.tenant_id = l.tenant_id AND i.id = l.spend_item_id AND i.nature = 'opex'
            AND NOT (l.spend_item_id = ANY($3::uuid[]))
          RETURNING 1
       ) SELECT count(*)::int AS n FROM removed`,
      [tenantId, contract.id, uniqueIds],
    );
    if (toInsert.length > 0) await repo.save(toInsert);
    return { ok: true, added: toInsert.length, removed: Number(removed?.n ?? 0) };
  }

  // Tasks. The unified service writes the single audit row, under `tasks`.
  listTasks(contractId: string, opts: { manager?: EntityManager; tenantId?: string; accessScope: ParticipationAccessScope | undefined }) {
    return this.unifiedTasks.listForTarget({ type: 'contract', id: contractId }, opts);
  }
  createTask(contractId: string, body: any, userId?: string, opts?: { manager?: EntityManager; tenantId?: string }) {
    return this.unifiedTasks.createForTarget({ type: 'contract', id: contractId, payload: body as any }, userId, opts);
  }
  updateTask(contractId: string, body: any & { id: string }, userId: string | undefined, opts: { manager?: EntityManager; tenantId?: string; accessScope: ParticipationAccessScope | undefined }) {
    return this.unifiedTasks.updateForTarget({ type: 'contract', id: contractId, payload: body as any }, userId, opts);
  }

  // URLs
  listUrls(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(ContractLink).find({ where: { tenant_id: sessionTenant(), contract_id: contractId }, order: { created_at: 'DESC' as any } });
  }
  async createUrl(contractId: string, body: Partial<ContractLink>, userId?: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const urlsRepo = mg.getRepository(ContractLink);
    const url = assertWebLinkUrl(body.url);
    if (!url) throw new BadRequestException('url is required');
    const contract = await this.findContract(contractId, mg);
    await assertContractsEditable(mg, [contract.id]);
    const entity = urlsRepo.create({ tenant_id: contract.tenant_id, contract_id: contract.id, url, description: body.description ?? null });
    const saved = await urlsRepo.save(entity);
    await this.audit.log({ table: 'contract_links', recordId: saved.id, action: 'create', before: null, after: saved, userId }, { manager: mg });
    return saved;
  }
  async updateUrl(contractId: string, linkId: string, body: Partial<ContractLink>, userId?: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const urlsRepo = mg.getRepository(ContractLink);
    const existing = await urlsRepo.findOne({ where: { id: linkId, contract_id: contractId, tenant_id: sessionTenant() } });
    if (!existing) throw new NotFoundException('Link not found');
    await assertContractsEditable(mg, [existing.contract_id]);
    // Only the link's own fields: the contract and the tenant it belongs to stay as resolved above.
    const next = { ...existing } as ContractLink;
    if (body?.url !== undefined) {
      const url = assertWebLinkUrl(body.url);
      if (!url) throw new BadRequestException('url is required');
      next.url = url;
    }
    if (body?.description !== undefined) next.description = body.description;
    const saved = await urlsRepo.save(next);
    await this.audit.log({ table: 'contract_links', recordId: saved.id, action: 'update', before: existing, after: saved, userId }, { manager: mg });
    return saved;
  }
  async deleteUrl(contractId: string, linkId: string, userId?: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const urlsRepo = mg.getRepository(ContractLink);
    const existing = await urlsRepo.findOne({ where: { id: linkId, contract_id: contractId, tenant_id: sessionTenant() } });
    if (!existing) throw new NotFoundException('Link not found');
    await assertContractsEditable(mg, [existing.contract_id]);
    await urlsRepo.delete({ id: existing.id, contract_id: existing.contract_id, tenant_id: existing.tenant_id });
    await this.audit.log({ table: 'contract_links', recordId: existing.id, action: 'update', before: existing, after: null, userId }, { manager: mg });
    return { ok: true };
  }

  async listIds(query: any, opts?: ListReadOptions) {
    const mg = opts?.manager ?? this.repo.manager;
    // The workspace walks the list in its order, a budget figure's included.
    const budget = await this.listBudgetInputs(mg, query, opts);
    const compliance = await loadContractComplianceInputs(mg);
    const windowDays = await readDecisionWindowDays(mg);
    const { qb, parsed, filterTargets } = this.listQuery(mg, query, { windowDays, budget, compliance, coveredApplications: opts?.coveredApplications, tasks: opts?.tasks });
    const { skip, sort } = parsed;
    // Not the parsed limit: parsePagination defaults to a page of 20, and the prev/next
    // navigation that calls this sends no limit, so it only ever knew 20 contracts.
    const limit = Math.min(Number(query?.limit) || 10000, 10000);
    qb.select(['c.id', 'c.item_number']);
    await this.applyListSort(qb, sort, filterTargets);
    qb.offset(skip).limit(limit);

    const [rows, total] = await qb.getManyAndCount();
    // The references too: the previous / next band opens a neighbour by its reference.
    return { ids: rows.map((r) => r.id), refs: rows.map((r) => contractReference(r.item_number)), total };
  }
  async listFilterValues(query: any, opts?: { manager?: EntityManager }): Promise<Record<string, Array<string | null>>> {
    const rawFields = String(query?.fields || query?.field || '')
      .split(',')
      .map((field) => field.trim())
      .filter(Boolean);
    const allowed = new Set(['currency', 'company_name', 'supplier_name', 'cost_center_name', 'owner_name']);
    const fields = rawFields.filter((field) => allowed.has(field));
    if (fields.length === 0) return {};

    const parseFilters = (value: any): Record<string, any> => {
      if (!value) return {};
      if (typeof value === 'string') {
        try {
          return JSON.parse(value);
        } catch {
          return {};
        }
      }
      return typeof value === 'object' ? { ...value } : {};
    };

    const baseFilters = parseFilters(query?.filters);
    const results: Record<string, Array<string | null>> = {};

    for (const field of fields) {
      const filtersForField = { ...baseFilters };
      delete filtersForField[field];
      const result = await this.list(
        { ...query, page: 1, limit: 10000, filters: filtersForField, sort: 'name:ASC' },
        { ...opts, exportAll: true },
      );
      const values = new Set<string | null>();
      for (const item of result.items || []) {
        const rawValue = field === 'company_name'
          ? ((item as any)?.company?.name ?? null)
          : field === 'supplier_name'
            ? ((item as any)?.supplier?.name ?? null)
            : (item as any)?.[field];
        values.add(rawValue == null || rawValue === '' ? null : String(rawValue));
      }
      results[field] = Array.from(values).sort((a, b) => {
        if (a == null) return 1;
        if (b == null) return -1;
        return a.localeCompare(b);
      });
    }

    return results;
  }

  // Attachments stored via StorageService (S3)
  async listAttachments(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    return mg.getRepository(ContractAttachment).find({ where: { tenant_id: sessionTenant(), contract_id: contractId }, order: { uploaded_at: 'DESC' as any } });
  }
  async uploadAttachment(contractId: string, file: Express.Multer.File, userId?: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const attachRepo = mg.getRepository(ContractAttachment);
    if (!file) throw new BadRequestException('No file uploaded');
    const contract = await this.findContract(contractId, mg);
    await assertContractsEditable(mg, [contract.id]);
    const tenant_id = contract.tenant_id;
    const id = randomUUID();
    const now = new Date();
    const decodedName = fixMulterFilename(file.originalname);
    const ext = path.extname(decodedName || '') || '';
    const rand = Math.random().toString(36).slice(2, 8);
    const key = [
      'files', tenant_id, 'contracts', contract.id,
      now.getUTCFullYear().toString(), String(now.getUTCMonth() + 1).padStart(2, '0'),
      `${id}_${rand}${ext}`,
    ].join('/');
    const buf = uploadedBytes(file);
    const validated = validateUploadedFile({
      originalName: decodedName,
      mimeType: file.mimetype,
      buffer: buf as Buffer,
      size: (file as any).size,
    });
    await this.storage.putObject({ key, body: buf, contentType: validated.mimeType, contentLength: validated.size, sse: 'AES256' });
    const meta = attachRepo.create({
      id,
      tenant_id,
      contract_id: contract.id,
      original_filename: decodedName || `${id}${ext}`,
      stored_filename: path.basename(key),
      mime_type: (validated.mimeType || null) as any,
      size: validated.size,
      storage_path: key,
    });
    const saved = await attachRepo.save(meta as any);
    await this.audit.log({ table: 'contract_attachments', recordId: saved.id, action: 'create', before: null, after: saved, userId }, { manager: mg });
    return saved;
  }
  async downloadAttachment(attachmentId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const attachRepo = mg.getRepository(ContractAttachment);
    const found = await attachRepo.findOne({ where: { id: attachmentId, tenant_id: sessionTenant() } });
    if (!found) throw new NotFoundException('Attachment not found');
    return found;
  }
  async deleteAttachment(attachmentId: string, userId?: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const attachRepo = mg.getRepository(ContractAttachment);
    const found = await attachRepo.findOne({ where: { id: attachmentId, tenant_id: sessionTenant() } });
    if (!found) throw new NotFoundException('Attachment not found');
    await assertContractsEditable(mg, [found.contract_id]);
    await attachRepo.delete({ id: found.id, tenant_id: found.tenant_id });
    if ((await unreferencedPaths(mg, found.tenant_id, [found.storage_path])).length > 0) {
      try { await this.storage.deleteObject(found.storage_path); } catch {}
    }
    await this.audit.log({ table: 'contract_attachments', recordId: found.id, action: 'update', before: found, after: null, userId }, { manager: mg });
    return { ok: true };
  }

  // CSV
  private csvHeaders(): string[] {
    return [...CONTRACT_CSV_COLUMNS];
  }
  /**
   * The contracts file in the screen's language (`common/csv-sheet`): its separator, the start
   * date written the language's way and the amount with its decimal mark.
   */
  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'template' | 'data' = 'data',
    opts?: ListReadOptions & { language?: CsvLanguage; listQuery?: Record<string, unknown>; format?: F },
  ): Promise<ListExportFile<F>> {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(Contract);
    const language = opts?.language ?? 'en';
    const headers = CONTRACT_CSV_COLUMNS.map((column) => CONTRACT_CSV_HEADERS[column][language]);
    const rows: ListExportCell[][] = [];
    const isoDate = (value: unknown): string => {
      if (value == null || value === '') return '';
      if (value instanceof Date) return value.toISOString().slice(0, 10);
      const str = value.toString().trim();
      if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
      const parsed = new Date(str);
      return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
    };
    if (scope === 'data') {
      // What the list shows (its search, filters, scope and sort), or the whole register, newest first.
      let items: Contract[];
      if (opts?.listQuery) {
        const listed = (await this.list(opts.listQuery, { ...opts, exportAll: true })).items as Array<{ id: string }>;
        const byId = new Map((listed.length ? await repo.find({ where: { tenant_id: sessionTenant(), id: In(listed.map((row) => row.id)) } }) : []).map((row) => [row.id, row]));
        items = listed.map((row) => byId.get(row.id)!).filter(Boolean);
      } else {
        items = await repo.find({ where: { tenant_id: sessionTenant() }, order: { created_at: 'DESC' as any, id: 'ASC' as any } });
      }
      if (items.length) {
        const sIds = Array.from(new Set(items.map(i => i.supplier_id)));
        const cIds = Array.from(new Set(items.map(i => i.company_id)));
        const nIds = Array.from(new Set(items.map(i => i.cost_center_id).filter(Boolean)));
        const uIds = Array.from(new Set(items.map(i => i.owner_user_id).filter(Boolean)));
        // One after the other: the request's single connection runs its queries in turn anyway.
        const sRows = await mg.query(`SELECT id, name FROM suppliers WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [sIds]);
        const cRows = await mg.query(`SELECT id, name FROM companies WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [cIds]);
        // Every center, not the contracts' alone: a name another center has too is written as a code.
        const nRows: CostCenterName[] = nIds.length ? await mg.query(`SELECT id, name, code FROM cost_centers WHERE tenant_id = app_current_tenant()`) : [];
        const centerCell = costCenterCell(nRows);
        const uRows = uIds.length ? await mg.query(`SELECT id, email FROM users WHERE tenant_id = app_current_tenant() AND id = ANY($1)`, [uIds]) : [];
        const sMap = new Map<string, any>(sRows.map((r: any) => [r.id, r]));
        const cMap = new Map<string, any>(cRows.map((r: any) => [r.id, r]));
        const nMap = new Map(nRows.map((row) => [row.id, centerCell(row)]));
        const uMap = new Map<string, any>(uRows.map((r: any) => [r.id, r]));
        for (const it of items) {
          const start = isoDate(it.start_date);
          rows.push([
            contractReference(it.item_number) ?? '',
            it.name,
            cMap.get(it.company_id)?.name ?? '',
            sMap.get(it.supplier_id)?.name ?? '',
            it.cost_center_id ? (nMap.get(it.cost_center_id) ?? '') : '',
            dayCell(start),
            numberCell(it.duration_months),
            formatCsvBoolean(!!it.auto_renewal, language),
            numberCell(it.notice_period_months),
            amountCell(Decimal.from(String(it.yearly_amount_at_signature ?? 0)).toString()),
            it.currency,
            it.billing_frequency,
            // Read from the end of validity: the stored status is not updated when the date passes.
            deriveStatusFromDisabledAt(it.disabled_at),
            it.owner_user_id ? (uMap.get(it.owner_user_id)?.email ?? '') : '',
            it.notes ?? '',
          ]);
        }
      }
    }
    const filename = scope === 'template' ? 'contracts_template.csv' : 'contracts.csv';
    const sheetNames = { en: 'Contracts', fr: 'Contrats', de: 'Verträge', es: 'Contratos' };
    return writeListExport({ format: opts?.format ?? ('csv' as F), language, filename, sheetNames, headers, rows });
  }

  /**
   * Reads the contracts file through the shared layer: either separator, UTF-8 or Windows-1252,
   * the start date in the file's own form, the amount with its decimal mark, physical line
   * numbers. A row with a reference (`CTR-12`, or `12`) updates that contract, an unknown one is
   * refused with its line; a row without one is matched by name and supplier.
   *
   * The company, the supplier and the cost center are found by their name exactly, then case aside,
   * then accents aside for a person who reads their module (`access`), unless the person undid that
   * match (`unmatched`). Two names case aside, or accents aside, refuse the row; each match beyond
   * case is listed (`matches`). Kad's proposal for a value (`proposals`) comes first: accepted when it
   * names a record the person reads, exactly or case aside; refused (`refusedProposals`) otherwise.
   * A cost center is also found by its code, and a disabled one is refused to a contract that does
   * not have it. The company, supplier or cost center a contract has, written as the export writes it,
   * is always accepted: an export imported again as it is changes nothing.
   *
   * Under the clearing rule of the import route (`mode: 'enrich'`, D21 of 26.11.9) a blank cell
   * keeps the stored value and `-` clears the cost center, the owner or the notes; `-` on any other
   * column refuses the row (a number with `CSV_NUMBER_CANNOT_BE_CLEARED`). The company, the
   * supplier and the start date are required of a new contract only, and the defaults (12 and 1
   * months, amount 0, EUR, annual, no renewal) apply to a new contract only. Any column but the
   * keys (`reference`, or `name` and `supplier_name`) may be absent: it is then never written.
   */
  async importCsv(
    {
      file,
      dryRun,
      userId,
      language,
      dateOrder,
      decimalMark,
      access,
      unmatched,
      proposals,
      mode = 'replace',
    }: {
      file: Express.Multer.File;
      dryRun: boolean;
      userId?: string | null;
      language?: CsvLanguage;
      dateOrder?: CsvDateOrder;
      decimalMark?: DecimalMark;
      /** The person's rights: a name is found beyond case in the families they read. Absent: case aside only. */
      access?: CsvCallerAccess;
      /** The matches the person undid, by file column and value: found case aside only. */
      unmatched?: Array<{ column: string; value: string }>;
      /** Kad's proposals, by file column: a value of the file and the name of the record it stands for. */
      proposals?: ImportProposals;
      /** What a row does to a contract it updates (`CsvImportMode`); without it, `replace`. */
      mode?: CsvImportMode;
    },
    opts?: { manager?: EntityManager; audit?: AuditSourceOptions },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(Contract);
    const buf = uploadedBytes(file);
    const readLanguage = language ?? 'en';
    const read = await readMasterDataFile({
      file: buf as Buffer,
      fields: this.csvHeaders(),
      fieldLabels: CONTRACT_CSV_HEADERS,
      dateFields: ['start_date'],
      // A row finds its contract by its reference, else its name and supplier: any other column may be absent.
      keys: CONTRACT_CSV_KEYS,
      language: readLanguage,
      dateOrder,
      decimalMark,
    });
    const amounts = fieldAmounts(read.rows, 'yearly_amount_at_signature', readLanguage, decimalMark);
    const report = { ignoredColumns: read.ignoredColumns, notices: { ...read.notices, amounts: read.notices.amounts ?? amounts.notice } };
    const errors: ImportReportError[] = [];
    if (read.headerError) return { ok: false, dryRun, total: 0, inserted: 0, updated: 0, unchanged: 0, errors: [read.headerError], ...report };
    if (amounts.error) return { ok: false, dryRun, total: 0, inserted: 0, updated: 0, unchanged: 0, errors: [{ row: 0, message: amounts.error }], ...report };
    const rows = read.rows;
    if (rows.length === 0) return { ok: false, dryRun, total: 0, inserted: 0, updated: 0, unchanged: 0, errors: [{ row: 0, message: 'Empty CSV' }], ...report };

    if (!dryRun) await lockImport(mg, 'contracts');

    // Preload reference maps by name/email for resolution
    type Named = { id: string; name: string; item_number?: number | string | null; code?: string | null };
    type Lasting = Named & { disabled_at: Date | null };
    const allCompanies: Lasting[] = await mg.query(`SELECT id, name, item_number, disabled_at FROM companies WHERE tenant_id = app_current_tenant()`);
    const allSuppliers: Lasting[] = await mg.query(`SELECT id, name, item_number, disabled_at FROM suppliers WHERE tenant_id = app_current_tenant()`);
    const allUsers = await mg.query(`SELECT id, email FROM users WHERE tenant_id = app_current_tenant()`);
    const allNodes: Array<CostCenterName & { status: string }> = await mg.query(`SELECT id, name, code, status::text AS status FROM cost_centers WHERE tenant_id = app_current_tenant()`);
    const enabledNodes = allNodes.filter((node) => node.status === 'enabled');
    const centerCell = costCenterCell(allNodes);
    const closedIds = new Set([...allCompanies, ...allSuppliers].filter((row) => !isActiveAt(row.disabled_at)).map((row) => row.id));
    const accounts = new AccountsByAddress<{ id: string; email: string }>(allUsers);
    // The record a name names, in each family (lot I3 of 26.11.9); its matches beyond case, for the result.
    const state: ImportMatchState = { matches: new Map(), refused: new Map() };
    const { matches } = state;
    const families = {
      company_name: { rows: allCompanies, module: 'companies', label: 'company', prefix: 'COMP' },
      supplier_name: { rows: allSuppliers, module: 'suppliers', label: 'supplier', prefix: 'SUP' },
      cost_center: { rows: enabledNodes, module: 'cost_centers', label: 'cost center', prefix: null },
    } as const;
    const refOf = (prefix: string | null, row: Named): string | null =>
      prefix && row.item_number != null && Number(row.item_number) > 0 ? `${prefix}-${Number(row.item_number)}` : null;
    // A record a refusal names: by its reference, a cost center (which has none) by its code.
    const labelOf = (prefix: string | null, row: Named): string | null => refOf(prefix, row) ?? row.code ?? null;
    const byId = {
      company_name: new Map(allCompanies.map((row) => [row.id, row])),
      supplier_name: new Map(allSuppliers.map((row) => [row.id, row])),
      cost_center: new Map(allNodes.map((row): [string, Named] => [row.id, row])),
    } as const;
    const enabledIds = new Set(enabledNodes.map((node) => node.id));
    // The enabled centers and a disabled one a contract has: one list per such center.
    const withStored = new Map<string, readonly Named[]>();
    const rowsWith = (rows: readonly Named[], stored: Named): readonly Named[] => {
      const known = withStored.get(stored.id) ?? [...rows, stored];
      withStored.set(stored.id, known);
      return known;
    };
    // `storedId`: the record the contract of the row has in this column.
    const recordOf = (column: keyof typeof families, value: string, line: number, storedId?: string | null): Named | null => {
      const family = families[column];
      const isCenter = column === 'cost_center';
      const stored = storedId ? byId[column].get(storedId) : undefined;
      if (stored && (value.trim() === stored.name.trim() || (isCenter && value.trim() === centerCell(stored as CostCenterName)))) return stored;
      // A new place is an enabled center; the one the contract has counts too.
      const rows: readonly Named[] = stored && isCenter && !enabledIds.has(stored.id) ? rowsWith(family.rows, stored) : family.rows;
      const withCode = (list: readonly Named[]) => rowsWithKey(list, foldedCode, foldKey(value));
      // A center's code comes after the names written so, and before the names accents aside.
      const byCode = isCenter && rowsNamed(rows, value).length === 0 ? withCode(rows)[0] : undefined;
      if (byCode) return byCode;
      const reads = !!access && hasLevel(access, family.module, 'reader');
      const proposed = proposedRecord<Named>(state, {
        proposals, unmatched, column, value, line, rows, reads,
        ref: (row) => refOf(family.prefix, row), label: (row) => labelOf(family.prefix, row),
      });
      const beyondCase = !undoneMatch(unmatched, column, value) && reads;
      const found = proposed ?? findRecordByName<Named>(rows, value, { beyondCase, label: (row) => labelOf(family.prefix, row) });
      if (found.kind === 'one') {
        if ('how' in found && found.how === 'accents') {
          noteNameMatch(matches, {
            column, name: null, value: value.trim(), target: found.row.name, ref: refOf(family.prefix, found.row),
            origin: 'server', reason: 'accents', undoable: true,
          }, line);
        }
        return found.row;
      }
      if (isCenter && found.kind === 'none' && (withCode(allNodes).length > 0 || rowsNamed(allNodes, value).length > 0)) {
        errors.push(rowError(line, column, 'CSV_REFERENCE_DISABLED', `${family.label} '${value}' is disabled`, { value }));
        return null;
      }
      errors.push(found.kind === 'many' && !reads
        // The records of a family the person does not read are not named.
        ? rowError(line, column, 'CSV_NAME_AMBIGUOUS', `${family.label} '${value}' may designate several records.`, { value })
        : found.kind === 'many'
        ? rowError(line, column, 'CSV_NAME_AMBIGUOUS_AMONG', `${family.label} '${value}' may designate several records: ${found.names.join(', ')}`, { value, names: found.names.join(', ') })
        : rowError(line, column, 'CSV_REFERENCE_NOT_FOUND', `${family.label} '${value}' not found`, { value }));
      return null;
    };
    // The contracts the file names by reference, read at once (a number of no contract is refused below).
    const referenced = Array.from(new Set(rows
      .map((r) => contractReferenceNumber(cellOf(r, 'reference'), { bare: true }))
      .filter((n): n is number => n !== null)));
    const byNumber = new Map<number, Contract>(
      (referenced.length ? await repo.find({ where: { tenant_id: sessionTenant(), item_number: In(referenced) } }) : [])
        .map((row) => [Number(row.item_number), row]),
    );

    // A row without a reference updates the contract of its name with its supplier: written exactly so,
    // else the only one of that name, case and spaces aside; a name several may be refuses the row.
    const targets = new ImportTargets<{ id: string; name: string; supplier_id: string | null; item_number: number }>(
      await mg.query(`SELECT id, name, supplier_id, item_number FROM contracts WHERE tenant_id = app_current_tenant() ORDER BY created_at DESC, id`),
      (contract) => contract.name, (contract) => contract.supplier_id ?? '',
    );
    // A row's values. A link the row leaves blank or clears with `-` is null: `keepsStoredValue`
    // tells a kept value from a cleared one on a stored contract.
    type ContractRow = {
      line: number; row: CsvDataRow; target?: Contract;
      /** The contract the row updates, by its reference or by its name and supplier. */
      exists: Contract | null;
      name: string; company: Named | null; supplier: Named | null; costCenterId: string | null; owner_email: string | null;
      start_date: string; duration_months: number; auto_renewal: boolean; notice_period_months: number;
      yearly_amount_at_signature: number; currency: string; billing_frequency: string; status: string | null; notes: string | null;
    };
    const norm: ContractRow[] = [];
    // Whether the row leaves the stored value of this column as it is, on a contract it updates.
    const keeps = (r: CsvDataRow, column: string) => keepsStoredValue(r, read.present, column, mode);
    for (const r of rows) {
      const line = r.line;
      const problems = rowProblemErrors(r);
      if (problems.length > 0) {
        errors.push(...problems);
        continue;
      }
      // `-` clears the cost center, the owner and the notes only (D21 of 26.11.9); on a number it
      // says to write one.
      const refusals = clearRefusals(
        r,
        ['reference', 'name', 'company_name', 'supplier_name', 'start_date', 'auto_renewal', 'currency', 'billing_frequency', 'status'],
        mode,
        ['duration_months', 'notice_period_months', 'yearly_amount_at_signature'],
      );
      if (refusals.length > 0) {
        errors.push(...refusals);
        continue;
      }
      const referenceRaw = cellOf(r, 'reference');
      const referencedNumber = referenceRaw ? contractReferenceNumber(referenceRaw, { bare: true }) : null;
      const target = referencedNumber !== null ? byNumber.get(referencedNumber) : undefined;
      if (referenceRaw && !target) {
        errors.push(rowError(line, 'reference', 'CSV_RECORD_REFERENCE_NOT_FOUND', `"${referenceRaw}" is no reference in this workspace.`, { value: referenceRaw }));
      }
      const name = cellOf(r, 'name');
      const company_name = cellOf(r, 'company_name');
      const supplier_name = cellOf(r, 'supplier_name');
      // A day in the file's own form (31/12/2027, 2027-12-31); a timestamp gives its UTC day.
      const parsedStart = r.dates['start_date'];
      const start_date = parsedStart?.kind === 'date' ? parsedStart.isoDate : parsedStart?.kind === 'instant' ? parsedStart.iso.slice(0, 10) : '';
      // A bad number or yes/no is reported, then the row's other checks still run. The fallback
      // is never written: any error returns before the load.
      const durationRaw = cellOf(r, 'duration_months');
      const duration = wholeMonthCount(durationRaw, 12);
      if (duration.invalid) errors.push(rowError(line, 'duration_months', 'CSV_NUMBER_INVALID', `Invalid number '${durationRaw}'.`, { value: durationRaw }));
      const duration_months = duration.value;
      // Yes or no in any language, or the true/false and 1/0 of older files; blank is no, as before.
      const autoCell = parseCsvBoolean(cellOf(r, 'auto_renewal'));
      if (autoCell === undefined) {
        // The shared coded error (`errors:CSV_BOOLEAN_INVALID`): the dialog words it in the interface language.
        const value = cellOf(r, 'auto_renewal');
        errors.push(rowError(line, 'auto_renewal', 'CSV_BOOLEAN_INVALID', `Invalid value '${value}'. Use yes or no.`, { value }));
      }
      const auto_renewal = autoCell ?? false;
      const noticeRaw = cellOf(r, 'notice_period_months');
      const notice = wholeMonthCount(noticeRaw, 1);
      if (notice.invalid) errors.push(rowError(line, 'notice_period_months', 'CSV_NUMBER_INVALID', `Invalid number '${noticeRaw}'.`, { value: noticeRaw }));
      const notice_period_months = notice.value;
      // Blank is 0, as before; the decimal mark is the file's (`fieldAmounts`). An unreadable
      // amount is 0 for the same reason as a bad yes/no: the row's other checks still run.
      const amount = amounts.amountOf(r);
      if (amount.kind === 'invalid' || amount.kind === 'clear') {
        const value = cellOf(r, 'yearly_amount_at_signature');
        errors.push(rowError(line, 'yearly_amount_at_signature', 'CSV_NUMBER_INVALID', `Invalid amount '${value}'.`, { value }));
      }
      const yearly_amount_at_signature = amount.kind === 'value' ? Number(amount.decimal.toString()) : 0;
      const currency = (cellOf(r, 'currency') || 'EUR').toUpperCase();
      const billing_frequency = cellOf(r, 'billing_frequency') || 'annual';
      // Blank: enabled for a new contract, the current status on an update.
      const statusRaw = cellOf(r, 'status').toLowerCase();
      const status = statusRaw === 'disabled' ? 'disabled' : statusRaw ? 'enabled' : null;
      const owner_email = cellText(r, 'owner_email', mode) || null;
      const notes = cellText(r, 'notes', mode) || null;
      const cost_center_name = cellText(r, 'cost_center', mode) || null;
      // Coded on their column (`errors:CSV_*`): the dialog words them in the interface language. A
      // contract the reference names may keep its name and supplier; the company and the start date
      // a row may keep are required once the row is known to create a contract (below).
      if (!name && !(target && keeps(r, 'name'))) errors.push(rowError(line, 'name', 'CSV_VALUE_REQUIRED', 'name is required'));
      if (!company_name && !keeps(r, 'company_name')) errors.push(rowError(line, 'company_name', 'CSV_VALUE_REQUIRED', 'company_name is required'));
      const company = company_name ? recordOf('company_name', company_name, line, target?.company_id) : null;
      if (!supplier_name && !(target && keeps(r, 'supplier_name'))) errors.push(rowError(line, 'supplier_name', 'CSV_VALUE_REQUIRED', 'supplier_name is required'));
      const supplier = supplier_name ? recordOf('supplier_name', supplier_name, line, target?.supplier_id) : null;
      const named = !target && name && supplier ? targets.find(name, supplier.id) : { kind: 'none' as const };
      if (named.kind === 'many') errors.push(sharedTargetError(line, 'name', name, named.rows.map((row) => contractReference(row.item_number)), 'reference'));
      const exists = target ?? (named.kind === 'one' ? await repo.findOne({ where: { tenant_id: sessionTenant(), id: named.row.id } }) : null);
      // A disabled company or supplier stays on the contract that has it, and is refused on any other.
      if (company && company.id !== exists?.company_id && closedIds.has(company.id)) {
        errors.push(rowError(line, 'company_name', 'CSV_REFERENCE_DISABLED', `company '${company_name}' is disabled`, { value: company_name }));
      }
      if (supplier && supplier.id !== exists?.supplier_id && closedIds.has(supplier.id)) {
        errors.push(rowError(line, 'supplier_name', 'CSV_REFERENCE_DISABLED', `supplier '${supplier_name}' is disabled`, { value: supplier_name }));
      }
      if (owner_email && accounts.isShared(owner_email)) errors.push(rowError(line, 'owner_email', 'CSV_NAME_AMBIGUOUS', `Several people use the email '${owner_email}'.`, { value: owner_email }));
      else if (owner_email && !accounts.find(owner_email)) errors.push(rowError(line, 'owner_email', 'CSV_REFERENCE_NOT_FOUND', `user '${owner_email}' not found`, { value: owner_email }));
      const costCenter = cost_center_name ? recordOf('cost_center', cost_center_name, line, exists?.cost_center_id) : null;
      for (const [column, months] of [['duration_months', duration], ['notice_period_months', notice]] as const) {
        if (months.tooLong && Number(exists?.[column]) !== months.value) {
          errors.push(rowError(line, column, MONTHS_OUT_OF_RANGE.code, MONTHS_OUT_OF_RANGE.message, MONTHS_OUT_OF_RANGE.params));
        }
      }
      const startRefusal = start_date && start_date !== String(exists?.start_date ?? '').slice(0, 10) ? startYearRefusal(start_date) : null;
      if (startRefusal) errors.push(rowError(line, 'start_date', startRefusal.code, startRefusal.message, startRefusal.params));
      if (!start_date && !keeps(r, 'start_date')) errors.push(rowError(line, 'start_date', 'CSV_VALUE_REQUIRED', 'start_date is required'));
      if (currency && currency.length !== 3) errors.push(rowError(line, 'currency', 'CSV_CURRENCY_INVALID', 'currency must be 3 letters', { value: currency }));
      if (!BILLING_FREQUENCIES.includes(billing_frequency)) {
        errors.push(rowError(line, 'billing_frequency', 'CSV_ENUM_INVALID', 'billing_frequency invalid', { value: billing_frequency, allowed: BILLING_FREQUENCIES.join(', ') }));
      }
      norm.push({
        line, row: r, target, exists, name, company, supplier, costCenterId: costCenter?.id ?? null, owner_email,
        start_date, duration_months, auto_renewal, notice_period_months, yearly_amount_at_signature, currency, billing_frequency, status, notes,
      });
    }
    if (errors.length > 0) return { ok: false, dryRun, total: rows.length, inserted: 0, updated: 0, unchanged: 0, errors, ...report, ...listedMatches(matches), ...listedRefusedProposals(state.refused) };

    // One row per contract: a second row naming the same contract, by its reference or by its name
    // and supplier, is refused on its line below.
    const unique = norm;

    // Determine inserts/updates by reference, else by composite (name + supplier). A row identical
    // to the stored contract counts as unchanged and is not written: no audit line, no new `updated_at`.
    let inserted = 0; let updated = 0; let unchanged = 0;
    const updates: ImportUpdate[] = [];
    const toWrite: typeof unique = [];
    // A filled reference that renames its contract or moves it to another supplier is said, without
    // blocking (D12): a file of another workspace names unrelated contracts by the same references.
    const warnings: ImportReportError[] = [];
    const supplierNameOf = new Map<string, string>(allSuppliers.map((r: any) => [r.id, r.name]));
    const firstLineOfContract = new Map<string, number>();
    const firstLineOfNewContract = new Map<string, number>();
    const markdownBudget = markdownWorkBudget();
    const now = new Date();
    const today = utcDateYmd(now);
    // The values each row writes: on a stored contract, only the columns it fills or clears.
    const valuesOf = new Map<ContractRow, Partial<Record<keyof Contract, unknown>>>();
    // The stored values the rows clear with `-` (a `-` on an empty one is not counted).
    let cleared = 0;
    for (const item of unique) {
      // A row without a reference names its supplier: it is the key.
      const supplierId = item.supplier?.id ?? item.target!.supplier_id;
      const { exists } = item;
      if (exists && item.target) {
        const reference = contractReference(exists.item_number) ?? '';
        const renamed = referenceRenameWarning(item.line, { family: 'contract', reference, stored: exists.name, next: item.name || exists.name });
        if (renamed) warnings.push(renamed);
        const moved = referenceMoveWarning(item.line, {
          parent: 'supplier',
          reference,
          name: exists.name,
          storedParentId: exists.supplier_id ?? null,
          nextParentId: supplierId,
          from: supplierNameOf.get(exists.supplier_id as string) ?? '',
          to: supplierNameOf.get(supplierId) ?? '',
        });
        if (moved) warnings.push(moved);
      }
      if (exists && !item.target && item.name !== exists.name) {
        // Found by its name: the stored spelling stays, and the report says which contract the row updates.
        const warning = matchedNameWarning(item.line, 'name', item.name, exists.name);
        if (warning) warnings.push(warning);
        item.name = exists.name;
      }
      if (exists) {
        // One row per contract: a reference and a name may name the same one.
        const firstRow = firstLineOfContract.get(exists.id);
        if (firstRow !== undefined) {
          const reference = contractReference(exists.item_number);
          errors.push(rowError(item.line, item.target ? 'reference' : 'name', 'CSV_SAME_RECORD', `This row updates ${reference}, as row ${firstRow} does.`, { firstRow, reference: reference ?? '' }));
          continue;
        }
        firstLineOfContract.set(exists.id, item.line);
      } else {
        // A new contract needs its company and start date, whichever columns the file carries.
        const missing = (['company_name', 'start_date'] as const).filter((column) => (column === 'company_name' ? !item.company : !item.start_date));
        if (missing.length > 0) {
          for (const column of missing) errors.push(rowError(item.line, column, 'CSV_VALUE_REQUIRED', `${column} is required`));
          continue;
        }
        // A new contract takes one row: its name and supplier again, case and runs of spaces aside, are refused.
        const key = `${foldKey(String(item.name))}||${supplierId}`;
        const firstRow = firstLineOfNewContract.get(key);
        if (firstRow !== undefined) {
          errors.push(rowError(item.line, 'name', 'CSV_DUPLICATE_KEY', `Same name and supplier as row ${firstRow}.`, { columns: 'name, supplier_name', firstRow }));
          continue;
        }
        firstLineOfNewContract.set(key, item.line);
      }
      // A new contract takes every value, the defaults included; a stored one only the columns the
      // row writes (`keepsStoredValue`): a row matched by its reference may rename the contract or
      // change its supplier.
      const writes = (column: string) => !exists || !keepsStoredValue(item.row, read.present, column, mode);
      const owner = item.owner_email ? accounts.find(item.owner_email) : null;
      const values: Partial<Record<keyof Contract, unknown>> = {
        ...(writes('name') ? { name: item.name } : {}),
        ...(writes('company_name') ? { company_id: item.company!.id } : {}),
        ...(writes('supplier_name') ? { supplier_id: supplierId } : {}),
        // No place on either side writes nothing.
        ...(writes('cost_center') && (item.costCenterId || (exists?.cost_center_id ?? null) !== null) ? { cost_center_id: item.costCenterId } : {}),
        ...(writes('owner_email') ? { owner_user_id: owner?.id ?? null } : {}),
        ...(writes('start_date') ? { start_date: item.start_date } : {}),
        ...(writes('duration_months') ? { duration_months: item.duration_months } : {}),
        ...(writes('auto_renewal') ? { auto_renewal: item.auto_renewal } : {}),
        ...(writes('notice_period_months') ? { notice_period_months: item.notice_period_months } : {}),
        ...(writes('yearly_amount_at_signature') ? { yearly_amount_at_signature: item.yearly_amount_at_signature } : {}),
        ...(writes('currency') ? { currency: item.currency } : {}),
        ...(writes('billing_frequency') ? { billing_frequency: item.billing_frequency } : {}),
        ...(writes('notes') ? { notes: item.notes } : {}),
      };
      valuesOf.set(item, values);
      cleared += clearedValueCount(exists, item.row, mode, ['cost_center_id', 'owner_user_id', 'notes'], { cost_center_id: 'cost_center', owner_user_id: 'owner_email' });
      if (!exists) inserted += 1;
      else if (importRowUnchanged(exists, values, item.status ?? null, now)) {
        unchanged += 1;
        continue;
      } else {
        updated += 1;
        updates.push({ row: item.row.line, ref: contractReference(exists.item_number), name: exists.name,
          changes: rowChanges(item.row, exists, values, readLanguage, {
            columnOf: { company_id: 'company_name', supplier_id: 'supplier_name', cost_center_id: 'cost_center', owner_user_id: 'owner_email' },
            untold: ['company_id', 'supplier_id', 'cost_center_id', 'owner_user_id', 'billing_frequency'],
            also: item.status && item.status !== deriveStatusFromDisabledAt(exists.disabled_at, now) ? ['status'] : [],
          }) });
      }
      toWrite.push(item);
      // Notes the write would refuse (`create`, `update`): said for the row, dry run included.
      if (values.notes !== undefined) {
        try {
          await normalizeMarkdownRichText(item.notes, { fieldName: 'notes', storedValue: exists?.notes, budget: markdownBudget });
        } catch (error) {
          if (!(error instanceof HttpException) || error.getStatus() !== 400) throw error;
          const code = (error.getResponse() as { code?: unknown })?.code;
          errors.push(typeof code === 'string'
            ? rowError(item.line, 'notes', code, error.message)
            : { row: item.line, message: error.message });
        }
      }
      // The update would be refused (`update`): said for the row, dry run included.
      if (exists && turnsOffRenewalOfRenewedContract(exists, { ...exists, ...values } as Contract, today)) {
        errors.push({ row: item.line, message: `auto_renewal: ${RENEWED_CONTRACT_RENEWAL_OFF}` });
      }
    }
    if (errors.length > 0) return { ok: false, dryRun, total: rows.length, inserted: 0, updated: 0, unchanged: 0, errors, ...report, ...listedMatches(matches), ...listedRefusedProposals(state.refused) };
    if (dryRun) return { ok: true, dryRun: true, total: rows.length, inserted, updated, unchanged, cleared, errors: [], warnings, ...listedUpdates(updates), ...report, ...listedMatches(matches), ...listedRefusedProposals(state.refused) };

    // Commit
    let processed = 0;
    for (const item of toWrite) {
      const { exists } = item;
      // The file has no end of validity: a status equal to the current one (read from the date)
      // or blank keeps the stored date; a new contract is enabled unless the row says disabled.
      const status = exists
        ? (item.status && item.status !== deriveStatusFromDisabledAt(exists.disabled_at) ? item.status : undefined)
        : (item.status ?? 'enabled');
      const payload = { ...valuesOf.get(item), ...(status ? { status } : {}) } as ContractUpsertDto;
      if (exists) { await this.update(exists.id, payload, userId ?? undefined, { manager: mg, audit: opts?.audit }); processed += 1; }
      else { await this.create(payload, userId ?? undefined, { manager: mg, audit: opts?.audit }); processed += 1; }
    }
    return { ok: true, dryRun: false, total: rows.length, inserted, updated, unchanged, cleared, processed, errors: [], warnings, ...listedUpdates(updates), ...report, ...listedMatches(matches), ...listedRefusedProposals(state.refused) };
  }

  // Symmetric linking from OPEX side
  async listContractsForSpendItem(spendItemId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const linksRepo = mg.getRepository(ContractSpendItem);
    const contractRepo = mg.getRepository(Contract);
    // The contracts of an OPEX line only (`spend/budget-nature.ts`): none for a line of another nature.
    const [line] = await mg.query(
      `SELECT 1 FROM spend_items WHERE tenant_id = app_current_tenant() AND id = $1 AND nature = 'opex'`,
      [spendItemId],
    );
    if (!line) return { items: [] };
    const rows = await linksRepo.find({ where: { tenant_id: sessionTenant(), spend_item_id: spendItemId } });
    const ids = rows.map(r => r.contract_id);
    const items = ids.length ? await contractRepo.findBy({ tenant_id: sessionTenant(), id: In(ids) }) : [];
    // Only return essentials
    return { items: items.map(i => ({ id: i.id, name: i.name })) };
  }

  async bulkReplaceContractsForSpendItem(spendItemId: string, contractIds: string[], opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const repo = mg.getRepository(ContractSpendItem);
    const [spend]: Array<{ id: string; tenant_id: string }> = await mg.query(
      `SELECT id, tenant_id FROM spend_items WHERE tenant_id = app_current_tenant() AND id = $1 AND nature = 'opex'`,
      [spendItemId],
    );
    if (!spend) throw new NotFoundException('Spend item not found.');
    await assertLinesEditable(mg, [spend.id]);
    const tenantId = spend.tenant_id;
    const uniqueIds = Array.from(new Set((contractIds || []).filter(Boolean)));
    // A hidden contract gets the same 404 as a missing one; an unscoped person keeps the 400.
    for (const id of uniqueIds) await assertContractReadable(mg, id);
    await this.assertIdsInTenant(mg, 'contracts', tenantId, uniqueIds, 'One or more contracts not found.');
    // The links to contracts the person reads only: the join is filtered by the contract policy,
    // so a link to a hidden contract stays (spec §5.4).
    const existing: Array<{ id: string; contract_id: string }> = await mg.query(
      `SELECT l.id, l.contract_id FROM contract_spend_items l
         JOIN contracts c ON c.tenant_id = l.tenant_id AND c.id = l.contract_id
        WHERE l.tenant_id = $1 AND l.spend_item_id = $2`,
      [tenantId, spend.id],
    );
    const existingSet = new Set(existing.map(e => e.contract_id));
    const toInsert = uniqueIds.filter(id => !existingSet.has(id)).map(id => repo.create({ tenant_id: tenantId, contract_id: id, spend_item_id: spend.id }));
    const [removed]: Array<{ n: number }> = await mg.query(
      `WITH removed AS (
         DELETE FROM contract_spend_items l
          USING contracts c
          WHERE l.tenant_id = $1 AND l.spend_item_id = $2
            AND c.tenant_id = l.tenant_id AND c.id = l.contract_id
            AND NOT (l.contract_id = ANY($3::uuid[]))
          RETURNING 1
       ) SELECT count(*)::int AS n FROM removed`,
      [tenantId, spend.id, uniqueIds],
    );
    if (toInsert.length > 0) await repo.save(toInsert);
    return { ok: true, added: toInsert.length, removed: Number(removed?.n ?? 0) };
  }

  // Symmetric linking from CAPEX side: the CAPEX lines share `contract_spend_items` since lot Z1.
  async listContractsForCapexItem(capexItemId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const linksRepo = mg.getRepository(ContractSpendItem);
    const contractRepo = mg.getRepository(Contract);
    // The contracts of a CAPEX line only (`spend/budget-nature.ts`): none for a line of another nature.
    const [line] = await mg.query(
      `SELECT 1 FROM spend_items WHERE tenant_id = app_current_tenant() AND id = $1 AND nature = 'capex'`,
      [capexItemId],
    );
    if (!line) return { items: [] };
    const rows = await linksRepo.find({ where: { tenant_id: sessionTenant(), spend_item_id: capexItemId } });
    const ids = rows.map((r) => r.contract_id);
    const items = ids.length ? await contractRepo.findBy({ tenant_id: sessionTenant(), id: In(ids) }) : [];
    return { items: items.map((i) => ({ id: i.id, name: i.name })) };
  }

  async bulkReplaceContractsForCapexItem(capexItemId: string, contractIds: string[], opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const linksRepo = mg.getRepository(ContractSpendItem);
    const [capex]: Array<{ id: string; tenant_id: string }> = await mg.query(
      `SELECT id, tenant_id FROM spend_items WHERE tenant_id = app_current_tenant() AND id = $1 AND nature = 'capex'`,
      [capexItemId],
    );
    if (!capex) throw new NotFoundException('CAPEX item not found.');
    await assertLinesEditable(mg, [capex.id]);
    const tenantId = capex.tenant_id;
    const uniqueIds = Array.from(new Set((contractIds || []).filter(Boolean)));
    // A hidden contract gets the same 404 as a missing one; an unscoped person keeps the 400.
    for (const id of uniqueIds) await assertContractReadable(mg, id);
    await this.assertIdsInTenant(mg, 'contracts', tenantId, uniqueIds, 'One or more contracts not found.');
    // The links to contracts the person reads only (the join is filtered by the contract policy).
    const existing: Array<{ id: string; contract_id: string }> = await mg.query(
      `SELECT l.id, l.contract_id FROM contract_spend_items l
         JOIN contracts c ON c.tenant_id = l.tenant_id AND c.id = l.contract_id
        WHERE l.tenant_id = $1 AND l.spend_item_id = $2`,
      [tenantId, capex.id],
    );
    const existingSet = new Set(existing.map((e) => e.contract_id));
    const toInsert = uniqueIds
      .filter((id) => !existingSet.has(id))
      .map((id) => linksRepo.create({ tenant_id: tenantId, contract_id: id, spend_item_id: capex.id }));
    const [removed]: Array<{ n: number }> = await mg.query(
      `WITH removed AS (
         DELETE FROM contract_spend_items l
          USING contracts c
          WHERE l.tenant_id = $1 AND l.spend_item_id = $2
            AND c.tenant_id = l.tenant_id AND c.id = l.contract_id
            AND NOT (l.contract_id = ANY($3::uuid[]))
          RETURNING 1
       ) SELECT count(*)::int AS n FROM removed`,
      [tenantId, capex.id, uniqueIds],
    );
    if (toInsert.length > 0) await linksRepo.save(toInsert);
    return { ok: true, added: toInsert.length, removed: Number(removed?.n ?? 0) };
  }

  // Inverse links from Contract side: the contract's CAPEX lines, their title as `description`.
  async listLinkedCapexItems(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const items: Array<{ id: string; description: string; item_number: number | null }> = await mg.query(
      `SELECT i.id, i.product_name AS description, i.item_number
         FROM contract_spend_items l
         JOIN spend_items i ON i.tenant_id = l.tenant_id AND i.id = l.spend_item_id AND i.nature = 'capex'
        WHERE l.tenant_id = app_current_tenant() AND l.contract_id = $1`,
      [contractId],
    );
    return { items };
  }

  // Relations from the contract's side (`contract-relations.ts`): budget lines of both natures,
  // applications, assets, and the counts of the page's tabs.
  async listBudgetLines(contractId: string, opts?: { manager?: EntityManager; budgetAccess?: boolean }) {
    const mg = opts?.manager ?? this.repo.manager;
    return listContractBudgetLines(mg, await this.findContract(contractId, mg), opts?.budgetAccess !== false);
  }

  /**
   * The budget-line picker: mismatches a candidate would have once linked. Without the budget
   * right the answer is empty and no line is read. A line outside data access is left out.
   */
  async budgetLineConsistency(contractId: string, rawIds: unknown, opts?: { manager?: EntityManager; budgetAccess?: boolean }) {
    const mg = opts?.manager ?? this.repo.manager;
    const contract = await this.findContract(contractId, mg);
    return contractBudgetLineConsistency(mg, contract, rawIds, opts?.budgetAccess === true);
  }

  /**
   * The Budget tab's figures for a year and column (`year`, `column`): the amount of each linked
   * budget line in that year and column, as the budget list shows it, and for each year the
   * selector offers, the commitment, the linked lines' sum, the gap and the state
   * (`contract-budget.ts`). Amounts in the reporting currency; the commitment also in the
   * contract's currency. A line whose currency has no rate that year answers `amount: null` and
   * `fx_missing: { currency, amount }` (its amount in its own currency), and `lines_fx_missing`
   * names those lines by currency and year, for every year answered. Needs the right to read the budget.
   */
  async budgetCoverage(contractId: string, query: any, opts?: ListReadOptions) {
    const mg = opts?.manager ?? this.repo.manager;
    if (!opts?.budgetAccess) throw moduleRightRequired('budget', 'reader', 'Reading the budget figures of a contract needs access to the budget.');
    const contract = await this.findContract(contractId, mg);
    const currentYear = contractBudgetCurrentYear();
    const selection = parseContractBudgetSelection(query, currentYear, { year: 'year', column: 'column' });
    if (!selection) throw new BadRequestException('year and column are required.');
    // The lines the person reads, then the coverage of the contract on every one of its lines:
    // the coverage inputs run in the window (`readContractBudgetCoverage`), which returns the
    // per-contract aggregates and the amounts of these lines alone (spec §5.4, §6.6).
    const { items } = await listContractBudgetLines(mg, contract);
    const coverage = await readContractBudgetCoverage(
      { fxRates: this.fxRates },
      mg,
      contract.tenant_id,
      [selection.year],
      selection.column,
      [contract.id],
      { visibleLineIds: items.map((line) => line.id), offerYears: { currentYear, extra: selection.year }, coverOfferedYears: true },
    );
    const lineAmounts = coverage.lineAmounts ?? new Map();
    const lineFxMissing = coverage.lineFxMissing ?? new Map();
    return {
      year: selection.year,
      column: selection.column,
      reporting_currency: coverage.reportingCurrency,
      currency: String(contract.currency || 'EUR').trim().toUpperCase() || 'EUR',
      lines: items.map((line) => {
        const cents = lineAmounts.get(line.id)?.get(selection.year);
        if (cents === null) {
          const missing = lineFxMissing.get(line.id)!;
          return { id: line.id, amount: null, fx_missing: { currency: missing.currency, amount: centsToNumber(missing.local.get(selection.year)!) } };
        }
        return { id: line.id, amount: centsToNumber(cents ?? 0n) };
      }),
      lines_fx_missing: contractLinesFxMissing({ lineFxMissing }, items.map((line) => line.id)),
      years: coverage.rows.map(({ contract_id: _contract, ...row }) => row),
    };
  }

  /** `applicationScope`: a Business Contributor's, who sees the applications they take part in. */
  async listApplications(contractId: string, opts?: { manager?: EntityManager; applicationScope?: ParticipationAccessScope }) {
    const mg = opts?.manager ?? this.repo.manager;
    return listContractApplications(mg, await this.findContract(contractId, mg), opts?.applicationScope);
  }

  async listAssets(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    return listContractAssets(mg, await this.findContract(contractId, mg));
  }

  async listTechnologies(contractId: string, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    return listContractTechnologies(mg, await this.findContract(contractId, mg));
  }

  /**
   * The Relations tab in one round trip (`readContractRelations`). `infrastructure` shows the
   * assets, the technologies and the asset suggestions; `applications` the applications and their
   * suggestions, which `applicationScope` limits to a Business Contributor's participation.
   */
  async getRelations(contractId: string, opts?: { manager?: EntityManager } & Partial<ContractRelationsAccess>) {
    const mg = opts?.manager ?? this.repo.manager;
    return readContractRelations(mg, await this.findContract(contractId, mg), {
      infrastructure: opts?.infrastructure === true,
      applications: opts?.applications === true,
      applicationScope: opts?.applicationScope,
    });
  }

  /**
   * Link or unlink one application, asset or technology (`setContractRelation`); `applicationScope`
   * keeps a Business Contributor inside their participation.
   */
  async setRelation(
    kind: ContractTabKind,
    contractId: string,
    targetId: string,
    add: boolean,
    userId?: string | null,
    opts?: { manager?: EntityManager; applicationScope?: ParticipationAccessScope },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    return setContractRelation({ manager: mg, audit: this.audit }, kind, targetId, add, userId ?? null, async () => {
      const contract = await this.findContract(contractId, mg);
      await assertContractsEditable(mg, [contract.id]);
      return { id: contract.id, tenantId: contract.tenant_id };
    }, opts?.applicationScope);
  }

  /** `applicationScope`: a Business Contributor replaces the applications they take part in only. */
  async replaceRelations(
    contractId: string,
    set: ContractRelationSet,
    ids: string[],
    userId?: string | null,
    opts?: { manager?: EntityManager; applicationScope?: ParticipationAccessScope },
  ) {
    const mg = opts?.manager ?? this.repo.manager;
    const contract = await this.findContract(contractId, mg);
    return replaceContractRelations({ manager: mg, audit: this.audit }, set, contract, ids, userId ?? null, opts?.applicationScope);
  }

  /** The Compliance tab: every requirement, whether it is expected and why, and what was recorded (`contract-compliance.ts`). */
  async compliance(contractId: string, access: ComplianceReasonAccess, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const contract = await this.findContract(contractId, mg);
    return contractComplianceView(mg, await loadContractComplianceInputs(mg), contract, access);
  }

  /** Records the state and / or reference of one requirement, then answers the tab as `compliance` does. */
  async updateCompliance(contractId: string, requirement: string, body: ComplianceItemPatch, userId: string | null, access: ComplianceReasonAccess, opts?: { manager?: EntityManager }) {
    const mg = opts?.manager ?? this.repo.manager;
    const contract = await this.findContract(contractId, mg);
    await assertContractsEditable(mg, [contract.id]);
    await updateContractComplianceItem({ manager: mg, audit: this.audit }, contract, requirement, body, userId ?? null);
    return contractComplianceView(mg, await loadContractComplianceInputs(mg), contract, access);
  }

  /**
   * The compliance register (CSV or workbook) of the contracts a list request selects (search,
   * filters, status scope), in the list's order (its sort): one line per contract and requirement
   * (`complianceRegisterFile`).
   */
  async exportComplianceRegister<F extends ExportFileFormat = 'csv'>(query: any, language: CsvLanguage, access: ComplianceReasonAccess, opts?: ListReadOptions & { format?: F }): Promise<ListExportFile<F>> {
    const mg = opts?.manager ?? this.repo.manager;
    // The list's budget filters apply too, for a reader of the budget (as on the list).
    const budget = await this.listBudgetInputs(mg, query, opts);
    const compliance = await loadContractComplianceInputs(mg);
    const windowDays = await readDecisionWindowDays(mg);
    const { qb, parsed, filterTargets } = this.listQuery(mg, query, { windowDays, exportAll: true, budget, compliance, coveredApplications: opts?.coveredApplications, tasks: opts?.tasks });
    qb.select('c.id', 'id')
      .addSelect('c.name', 'name')
      .addSelect('sup.name', 'supplier_name')
      .addSelect('comp.name', 'company_name');
    await this.applyListSort(qb, parsed.sort, filterTargets);
    const contracts: Array<{ id: string; name: string; supplier_name: string | null; company_name: string | null }> = await qb.getRawMany();
    return complianceRegisterFile(mg, compliance, contracts, language, opts?.format ?? ('csv' as F), access);
  }

  /** Each linked family is counted only for a caller who reads it (`ContractRelationsAccess`, none by default). */
  async relationCounts(contractId: string, opts?: { manager?: EntityManager } & Partial<ContractRelationsAccess>) {
    const mg = opts?.manager ?? this.repo.manager;
    return contractRelationCounts(mg, await this.findContract(contractId, mg), {
      infrastructure: opts?.infrastructure === true,
      applications: opts?.applications === true,
      applicationScope: opts?.applicationScope,
    });
  }

  /**
   * Send a link to the contract (`notifications.notifyShare`), like the other objects' "Send link":
   * to people of the tenant who can sign in, and to plain email addresses. A contract of another
   * tenant is not found.
   */
  async shareContract(contractId: string, dto: ShareItemDto, userId: string, opts?: { manager?: EntityManager }) {
    const { userIds, rawEmails } = shareRecipientsOf(dto);
    const mg = opts?.manager ?? this.repo.manager;
    const contract = await this.findContract(contractId, mg);
    const tenantId = contract.tenant_id;
    const senderRows: Array<{ first_name: string | null; last_name: string | null; email: string | null }> = await mg.query(
      'SELECT first_name, last_name, email FROM users WHERE tenant_id = $1 AND id = $2',
      [tenantId, userId],
    );
    const senderName = displayName(senderRows[0], 'Someone');
    const validIds = userIds.filter((id) => isUuid(String(id)));
    const recipients = validIds.length > 0
      ? await mg.query(
          `SELECT u.id AS "userId", u.email, u.first_name AS "firstName", u.last_name AS "lastName", u.locale
             FROM users u
             JOIN roles ro ON ro.id = u.role_id
            WHERE u.tenant_id = $1 AND u.id = ANY($2::uuid[]) AND u.status = 'enabled'
              AND (ro.is_system = false OR LOWER(ro.role_name) = 'administrator')`,
          [tenantId, validIds],
        )
      : [];
    if (recipients.length > 0 || rawEmails.length > 0) {
      this.notifications.notifyShare({
        itemType: 'contract',
        itemId: contract.id,
        itemName: contract.name,
        senderName,
        senderEmail: senderRows[0]?.email ?? null,
        message: dto.message,
        recipients,
        rawEmails,
        tenantId,
        // No request manager: the send outlives the request, and reads the CTR-n of its link on its own connection.
      });
    }
    // The chosen persons who cannot open the contract: the screen warns the sender (spec §5.6). No
    // list at all when the contract carries lines the sender does not see: it would tell where they
    // sit, so the answer is the same as when everyone can open it.
    const cannotOpen = await shareRecipientsWhoCannotOpen(mg, 'contract', contract.id, recipients);
    // The record and the number of people the mail went to: the route's audit row (share-events.interceptor.ts).
    const receipt = { record_id: contract.id, mailed_to: recipients.length + rawEmails.length };
    return cannotOpen ? { ok: true, ...receipt, cannot_open: cannotOpen } : { ok: true, ...receipt };
  }
}
