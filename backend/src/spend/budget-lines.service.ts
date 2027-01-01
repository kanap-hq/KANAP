import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { AuditService } from '../audit/audit.service';
import { BulkDeleteResult } from '../common/delete.types';
import { checkIds, type DeleteRefusal } from '../common/record-in-use';
import { resolveBudgetLine, resolveBudgetLineForWrite } from '../common/resolve-item-id';
import { FxRateService } from '../currency/fx-rate.service';
import type { IncidentViewer } from '../incidents/incident-visibility';
import { AllocationCalculatorService } from './allocation-calculator.service';
import { SUMMARY_SCOPES, summaryTenantId } from './spend-summary.builder';
import { BudgetListAccess } from './budget-list/budget-list.runtime';
import * as budgetList from './budget-list/budget-list.service';
import { CapexItemsDeleteService, SpendItemsDeleteService } from './spend-items-delete.service';
import { BUDGET_NATURES, naturesAnd, optionalBudgetNatureParam, type BudgetNature } from './budget-nature';
import {
  readBudgetLineRelations,
  setBudgetLineRelation,
  type BudgetLineRelationsContext,
} from './budget-line-relations';
import { budgetLineContractConsistency } from '../contracts/contract-line-match';
import { CapexItemsService, SpendItemsService } from './spend-items.service';
import { hiddenCategoryLineCounts } from '../data-access/hidden-links';
import { withCreatorCancelAccess } from '../data-access/creator-cancel-access';
import { assertCreatorAloneSinceCreation, countChangesSinceCreation, withChildCount, type CreationChanges } from '../common/creation/creation-changes';
import { creationCancelExpired } from '../common/creation/creation-token';
import { assertCreationToken } from '../common/creation/creation-routes';
import { BUDGET_LINE_CREATION, hasSuccessorLine } from './budget-line-creation';
import { lockBudgetLine } from './budget-locks';
import { bulkUpdateBudgetLines, countLinesToCheck } from './budget-line-bulk-edit';
import { alignBudgetLinesOnLinkedValues } from './budget-line-linked-align';
import { readEntryChecks, type LineEntryCheck } from './budget-line-entry-check';
import type { BulkEditOptions } from '../common/bulk-edit/bulk-edit';
import type { LinkedFillOptions } from './item-linked-fill';
import { evaluateLinkedValues, evaluateLinkedValuesOfLines, loadLinkedValuesCatalog, type LinkedValueExpectation } from '../analytics/linked-values';
import { parseRunBuild } from './item-write.util';

type ReadOptions = { manager: EntityManager; access?: BudgetListAccess };

/**
 * A neutral list route's options: `nature` (its `nature` parameter) reads that nature's list
 * through the service of the nature (for OPEX, the very code of `/spend-items/summary*`); without it
 * the list holds both natures.
 */
type ListOptions = ReadOptions & { nature?: BudgetNature };
// The annual grid keeps lines ended this year. Kad's filtered actions refer to their current status.
type SelectionOptions = { statusAt?: 'yearStart' | 'now' };

/** The source of a write's audit rows, when it is not the person on the screen (Kad: `ai_chat` and its card). */
export type BudgetLineAuditSource = { source: string; sourceRef: string | null };

/** The most values one hidden-count request names. */
const MAX_HIDDEN_VALUES = 500;
/** The most dimensions one linked-values request names. */
const MAX_LINKED_DIMENSIONS = 200;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The neutral list routes use the same SQL engine with its explicit all-natures scope. */
@Injectable()
export class BudgetLinesService {
  constructor(
    private readonly allocationCalculator: AllocationCalculatorService,
    private readonly fxRates: FxRateService,
    private readonly opexDelete: SpendItemsDeleteService,
    private readonly capexDelete: CapexItemsDeleteService,
    private readonly opexItems: SpendItemsService,
    private readonly capexItems: CapexItemsService,
    private readonly audit: AuditService,
  ) {}

  private items(nature: BudgetNature) {
    return nature === 'opex' ? this.opexItems : this.capexItems;
  }

  private nativeBody(body: unknown, nature: BudgetNature, updating: boolean): Record<string, unknown> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new BadRequestException('A budget line body is required.');
    }
    const input = body as Record<string, unknown>;
    if (updating && Object.prototype.hasOwnProperty.call(input, 'nature')) {
      throw new BadRequestException('Use change-type to change the type of a budget line.');
    }
    if (nature === 'capex' && Object.prototype.hasOwnProperty.call(input, 'contract_id')) {
      throw new BadRequestException('Contract cannot be written on a CAPEX line.');
    }
    return input;
  }

  /** `access`: the caller's rights (the contract of the line); absent, a read made without the rights of a person. */
  async get(ref: string, opts: { manager: EntityManager; access?: BudgetListAccess }) {
    const line = await resolveBudgetLine(ref, opts.manager);
    return this.items(line.nature).getDetail(line.id, { manager: opts.manager, access: opts.access, native: true });
  }

  /** `audit`: the source of the line's audit row (Kad's card), the POST's being the person's. */
  async create(body: unknown, userId: string | undefined, opts: { manager: EntityManager; audit?: BudgetLineAuditSource; linked?: LinkedFillOptions; access?: BudgetListAccess }) {
    const nature = (body as any)?.nature;
    if (nature !== 'opex' && nature !== 'capex') throw new BadRequestException('nature must be opex or capex.');
    const input = this.nativeBody(body, nature, false);
    const created = await this.items(nature).create(input, userId, { manager: opts.manager, audit: opts.audit, fields: 'columns', native: true, linked: opts.linked, access: opts.access });
    return this.get(created.id, { manager: opts.manager, access: opts.access });
  }

  /**
   * What was written on the line and its children since its creation, before "Cancel" (nothing is
   * written); 403 `CREATION_CANCEL_EXPIRED` when "Cancel" would be refused: another person wrote on
   * it, or a line continues it.
   */
  async creationChanges(id: string, userId: string, opts: { manager: EntityManager; viewer?: IncidentViewer }): Promise<{ changes: CreationChanges }> {
    const tenantId = await summaryTenantId(opts.manager);
    const found = await opts.manager.query(
      `SELECT 1 FROM spend_items WHERE tenant_id = $1 AND id = $2 AND nature IN ('opex', 'capex')`,
      [tenantId, id],
    );
    if (!found.length) throw new NotFoundException('Budget line not found');
    await assertCreatorAloneSinceCreation(opts.manager, tenantId, 'spend_items', id, userId);
    if (await hasSuccessorLine(opts.manager, tenantId, id)) throw creationCancelExpired();
    const changes = await countChangesSinceCreation(opts.manager, tenantId, 'spend_items', id, { viewer: opts.viewer });
    const [{ total }] = await opts.manager.query(
      'SELECT count(*)::int AS total FROM spend_attachments WHERE tenant_id = $1 AND spend_item_id = $2',
      [tenantId, id],
    );
    return { changes: withChildCount(changes, 'attachment', total) };
  }

  /**
   * The screen's "Cancel" of a line being created: its creator deletes it, through the delete of its
   * nature (refusals such as `BUDGET_LINE_FROZEN`, children, audit entry). Called by its route only
   * (`data-access-inventory.spec.ts`).
   * - The creation token is checked here, against the transaction's tenant and `userId`: no caller
   *   reaches the delete window without it (403 `CREATION_CANCEL_EXPIRED`).
   * - The line is locked FOR UPDATE under the person's access: a line hidden from them is 404, one
   *   they may no longer modify 403. Under that lock, a line another person wrote on, or that a line
   *   continues, is refused with `CREATION_CANCEL_EXPIRED`.
   * - A limited person's delete then runs in `withCreatorCancelAccess`, for this line only; its
   *   attachment files go once the window is closed and the person's access is back.
   */
  async cancelCreation(id: string, token: unknown, userId: string, opts: { manager: EntityManager }): Promise<void> {
    const tenantId = await summaryTenantId(opts.manager);
    assertCreationToken(BUDGET_LINE_CREATION, id, token, { tenantId, userId });
    const line = await resolveBudgetLine(id, opts.manager);
    if (!(await lockBudgetLine(opts.manager, line.nature, tenantId, line.id, 'update'))) {
      throw new NotFoundException('Budget line not found');
    }
    await assertCreatorAloneSinceCreation(opts.manager, tenantId, 'spend_items', line.id, userId);
    if (await hasSuccessorLine(opts.manager, tenantId, line.id)) throw creationCancelExpired();
    const deleter = line.nature === 'capex' ? this.capexDelete : this.opexDelete;
    const paths = await withCreatorCancelAccess(opts.manager, userId, (manager) => deleter.deleteRowsOf(line.id, { manager, userId }));
    await deleter.deleteFiles(paths);
  }

  /** `audit`: the source of the line's audit rows (Kad's card), the PATCH's being the person's. */
  async update(ref: string, body: unknown, userId: string | undefined, opts: { manager: EntityManager; audit?: BudgetLineAuditSource; linked?: LinkedFillOptions; access?: BudgetListAccess }) {
    const line = await resolveBudgetLine(ref, opts.manager);
    await this.updateLine(line, body, userId, opts);
    return this.get(line.id, opts);
  }

  /** The update of one line: the PATCH's, and each line's of a change in bulk. */
  private async updateLine(
    line: { id: string; nature: BudgetNature },
    body: unknown,
    userId: string | undefined,
    opts: { manager: EntityManager; audit?: BudgetLineAuditSource; linked?: LinkedFillOptions; access?: BudgetListAccess },
  ) {
    const input = this.nativeBody(body, line.nature, true);
    await this.items(line.nature).update(line.id, input, userId, {
      manager: opts.manager, audit: opts.audit, fields: 'columns', native: true, linked: opts.linked, access: opts.access,
    });
  }

  /**
   * "Change the selection" of the list (`POST /budget-lines/bulk-update`, `budget-line-bulk-edit.ts`):
   * the lines chosen, or those of the list's filters with the person's access, each through the
   * update of one line, in the request's transaction. Kad's card (`bulk_update_budget_lines`)
   * passes the `audit` source of its rows (each line's one audit row says "by Kad") and asks the
   * ids of the lines that would change (`options`).
   */
  bulkUpdate(
    body: unknown,
    userId: string | undefined,
    opts: ReadOptions & SelectionOptions & { audit?: BudgetLineAuditSource; options?: BulkEditOptions },
  ) {
    return bulkUpdateBudgetLines(body, {
      manager: opts.manager,
      listIds: (filters) => this.summaryIds(filters, opts),
      updateLine: (line, input, linked) => this.updateLine(line, input, userId, { manager: opts.manager, audit: opts.audit, linked }),
      options: opts.options,
      lineChecks: (ids) => budgetList.budgetListLineChecksByIds(SUMMARY_SCOPES.all, this.deps(opts.access), opts.manager, ids),
    });
  }

  /**
   * "Align linked values" of the list (`POST /budget-lines/align-linked-values`,
   * `budget-line-linked-align.ts`): the ticked linked fields of the lines chosen, or of those of the
   * list's filters with the person's access, take the value their linked values expect, each line
   * through the update of one line, in the request's transaction. Kad's card
   * (`align_budget_lines_linked_values`) passes the `audit` source of its rows.
   */
  alignLinkedValues(
    body: unknown,
    userId: string | undefined,
    opts: ReadOptions & SelectionOptions & { audit?: BudgetLineAuditSource; options?: BulkEditOptions },
  ) {
    return alignBudgetLinesOnLinkedValues(body, {
      manager: opts.manager,
      listIds: (filters) => this.summaryIds(filters, opts),
      updateLine: (line, input, linked) => this.updateLine(line, input, userId, { manager: opts.manager, audit: opts.audit, linked }),
      options: opts.options,
    });
  }

  /** The written lines of `ids` the list's "To check" column shows, per check (the count of a change in bulk). */
  countLinesToCheck(ids: string[], opts: ReadOptions) {
    return countLinesToCheck(ids, (lineIds) => budgetList.budgetListLineChecksByIds(SUMMARY_SCOPES.all, this.deps(opts.access), opts.manager, lineIds));
  }

  private deps(access?: BudgetListAccess) {
    return { allocationCalculator: this.allocationCalculator, fxRates: this.fxRates, access };
  }

  /** The read options of a nature's list: its service takes the manager and the caller's access only. */
  private natureRead(opts: ReadOptions) {
    return { manager: opts.manager, access: opts.access };
  }

  summary(query: any, opts: ListOptions) {
    if (opts.nature) return this.items(opts.nature).summary(query, this.natureRead(opts));
    return budgetList.budgetListSummary(SUMMARY_SCOPES.all, this.deps(opts.access), query, opts.manager, {
      includeRecipientDetails: true, includeNextYearAllocation: true,
    });
  }

  summaryTotals(query: any, opts: ListOptions) {
    if (opts.nature) return this.items(opts.nature).summaryTotals(query, this.natureRead(opts));
    return budgetList.budgetListTotals(SUMMARY_SCOPES.all, this.deps(opts.access), query, opts.manager);
  }

  summaryFilterValues(query: any, opts: ListOptions) {
    if (opts.nature) return this.items(opts.nature).summaryFilterValues(query, this.natureRead(opts));
    return budgetList.budgetListFilterValues(SUMMARY_SCOPES.all, this.deps(opts.access), query, opts.manager);
  }

  summaryIds(query: any, opts: ListOptions & SelectionOptions) {
    // Each nature's service named (not `this.items(…)`): the budget file export reads its ids here,
    // and the audit analysis of the export's parameters follows the query into both.
    if (opts.nature === 'opex') return this.opexItems.summaryIds(query, this.natureRead(opts));
    if (opts.nature === 'capex') return this.capexItems.summaryIds(query, this.natureRead(opts));
    return budgetList.budgetListIds(SUMMARY_SCOPES.all, this.deps(opts.access), query, opts.manager, opts.statusAt);
  }

  summaryNeighbors(query: any, id: string, opts: ListOptions) {
    if (opts.nature) return this.items(opts.nature).summaryNeighbors(query, id, this.natureRead(opts));
    return budgetList.budgetListNeighbors(SUMMARY_SCOPES.all, this.deps(opts.access), query, id, opts.manager);
  }

  /**
   * `POST summary/aggregate`: body `{ query, spec, nature? }`. The route takes every option in its
   * body, so the nature too; without it, both natures.
   */
  summaryAggregateRequest(body: unknown, opts: ReadOptions) {
    const named = body && typeof body === 'object' && !Array.isArray(body) ? (body as { nature?: unknown }).nature : undefined;
    const nature = optionalBudgetNatureParam(named);
    if (nature) return this.items(nature).summaryAggregateRequest(body, this.natureRead(opts));
    return budgetList.budgetListAggregateRequest(SUMMARY_SCOPES.all, this.deps(opts.access), body, opts.manager);
  }

  /**
   * Data-scoped access (spec §6.6): the lines of each dimension value that the person cannot read,
   * for the analytics report. Body `{ axis, values, year?, scope }`: the dimension, its values (500
   * at most), the report's first year and its tab (`all`, `opex` or `capex`). The window is the
   * engine's `windowScope`, computed here in UTC: 1 January of `year`, or of the server's current
   * year - 1 when none is given. An unscoped person gets an empty answer without a counting query
   * (`hiddenCategoryLineCounts`).
   */
  async hiddenCategoryCounts(body: unknown, opts: { manager: EntityManager }) {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A body is required.');
    const input = body as Record<string, unknown>;
    const axis = input.axis;
    if (typeof axis !== 'string' || !UUID.test(axis)) throw new BadRequestException('axis must be a dimension id.');
    if (!Array.isArray(input.values)) throw new BadRequestException('values must be a list of value ids.');
    if (input.values.length === 0) throw new BadRequestException('values must name at least one value id.');
    if (input.values.length > MAX_HIDDEN_VALUES) throw new BadRequestException(`values holds ${MAX_HIDDEN_VALUES} values at most.`);
    const values: string[] = [];
    for (const value of input.values) {
      if (typeof value !== 'string' || !UUID.test(value)) throw new BadRequestException('values must be value ids.');
      values.push(value.toLowerCase());
    }
    const scope = input.scope;
    if (scope !== 'all' && scope !== 'opex' && scope !== 'capex') throw new BadRequestException('scope must be all, opex or capex.');
    const currentYear = new Date().getFullYear();
    let year: number;
    if (input.year == null) {
      year = currentYear - 1;
    } else {
      if (typeof input.year !== 'number' || !Number.isInteger(input.year)) throw new BadRequestException('year must be a whole year.');
      year = input.year;
    }
    budgetList.assertBudgetYearsWithinBounds([year], currentYear);
    const counts = await hiddenCategoryLineCounts(
      opts.manager,
      axis.toLowerCase(),
      Array.from(new Set(values)),
      `${year}-01-01`,
      scope === 'all' ? null : scope,
    );
    return { counts: Object.fromEntries(counts) };
  }

  /**
   * What the linked fields of a line described in the body expect (`analytics/linked-values.ts`): the
   * line's page fills a new line's draft with it, and asks after a saved change whether linked fields
   * hold another value. Body `{ nature, run_build, analytics_values: { [dimension id]: value id | null } }`
   * (200 dimensions at most); reads the linked values of those values only. Writes nothing.
   */
  async draftLinkedValues(body: unknown, opts: { manager: EntityManager }): Promise<{ items: LinkedValueExpectation[] }> {
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new BadRequestException('A body is required.');
    const input = body as Record<string, unknown>;
    const nature = input.nature;
    if (nature !== 'opex' && nature !== 'capex') throw new BadRequestException('nature must be opex or capex.');
    const runBuild = parseRunBuild(input.run_build);
    if (runBuild === undefined) throw new BadRequestException('Run or build must be run, build or empty.');
    const raw = input.analytics_values ?? {};
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new BadRequestException('analytics_values must map dimension ids to value ids or null.');
    const entries = Object.entries(raw as Record<string, unknown>);
    if (entries.length > MAX_LINKED_DIMENSIONS) throw new BadRequestException(`analytics_values holds ${MAX_LINKED_DIMENSIONS} dimensions at most.`);
    const values: Record<string, string | null> = {};
    for (const [axisId, valueId] of entries) {
      if (!UUID.test(axisId) || (valueId != null && valueId !== '' && (typeof valueId !== 'string' || !UUID.test(valueId)))) {
        throw new BadRequestException('analytics_values must map dimension ids to value ids or null.');
      }
      values[axisId.toLowerCase()] = valueId ? String(valueId).toLowerCase() : null;
    }
    const held = Object.values(values).filter((id): id is string => !!id);
    if (held.length === 0) return { items: [] };
    const tenantId = await summaryTenantId(opts.manager);
    const catalog = await loadLinkedValuesCatalog(opts.manager, tenantId, held);
    return { items: evaluateLinkedValues(catalog, { nature, run_build: runBuild, values }) };
  }

  /** The lines of `ids` as the unified list draws them (the AI detail, which names its line by id). */
  summaryRowsByIds(
    ids: string[],
    query: {
      years?: number[];
      includeRecipientDetails?: boolean;
      includeLatestTask?: boolean;
      includeNextYearAllocation?: boolean;
      entryChecks?: ReadonlyMap<string, LineEntryCheck>;
      linkedValues?: ReadonlyMap<string, readonly LinkedValueExpectation[]>;
    } = {},
    opts: { manager: EntityManager; access?: BudgetListAccess },
  ) {
    return budgetList.budgetListRowsByIds(SUMMARY_SCOPES.all, this.deps(opts.access), { ...query, ids }, opts.manager);
  }

  /** The lines of a list state grouped and measured, both natures (`budgetListAggregate`). */
  summaryAggregate(query: any, spec: unknown, opts: ReadOptions) {
    return budgetList.budgetListAggregate(SUMMARY_SCOPES.all, this.deps(opts.access), query, spec as any, opts.manager);
  }

  // The children of one line, read through the service of its nature (their routes' contract).
  listApplications(id: string, nature: BudgetNature, opts: { manager: EntityManager }) {
    return this.items(nature).listApplications(id, opts);
  }

  listProjects(id: string, nature: BudgetNature, opts: { manager: EntityManager }) {
    return this.items(nature).listProjects(id, opts);
  }

  listLinks(id: string, nature: BudgetNature, opts: { manager: EntityManager }) {
    return this.items(nature).listLinks(id, opts);
  }

  listAttachments(id: string, nature: BudgetNature, opts: { manager: EntityManager }) {
    return this.items(nature).listAttachments(id, opts);
  }

  /**
   * The check before a delete (`POST /budget-lines/delete-check`): the lines of either nature
   * with amounts in a frozen budget column, in the order asked (each nature's `deleteCheck`).
   */
  async deleteCheck(ids: unknown[], opts: { manager: EntityManager }): Promise<{ refused: DeleteRefusal[] }> {
    // One after the other: both read on the request's connection.
    const opex = await this.opexDelete.deleteCheck(ids, opts);
    const capex = await this.capexDelete.deleteCheck(ids, opts);
    const position = new Map(checkIds(ids).map((id, index) => [id, index]));
    return { refused: [...opex.refused, ...capex.refused].sort((a, b) => position.get(a.id)! - position.get(b.id)!) };
  }

  /**
   * The delete of one line (`DELETE /budget-lines/:id`), through the delete of its nature (refusals,
   * children, audit). The reference follows the rule of the writes: `CPX-n` is the old number only.
   */
  async delete(ref: string, userId: string | null, opts: { manager: EntityManager }) {
    const line = await resolveBudgetLineForWrite(ref, opts.manager);
    const deleter = line.nature === 'capex' ? this.capexDelete : this.opexDelete;
    return deleter.delete(line.id, { manager: opts.manager, userId });
  }

  async bulkDelete(ids: string[], userId: string | null, opts: { manager: EntityManager }): Promise<BulkDeleteResult> {
    if (!ids.length) return { deleted: [], failed: [] };
    const tenantId = await summaryTenantId(opts.manager);
    // Partition once, locking in global id order before delegating either nature's deletes.
    // Text comparison lets the existing per-item savepoints report malformed ids too.
    const lines: Array<{ id: string; nature: 'opex' | 'capex' }> = await opts.manager.query(
      `SELECT i.id, i.nature FROM spend_items i
       WHERE i.tenant_id = $1${naturesAnd('i', BUDGET_NATURES)} AND i.id::text = ANY($2::text[])
       ORDER BY i.id FOR UPDATE`, [tenantId, ids.map((id) => String(id).toLowerCase())],
    );
    const natureOf = new Map(lines.map((line) => [line.id, line.nature]));
    // Unknown or foreign ids go through the existing not-found path of the OPEX deleter.
    const first = await this.opexDelete.bulkDelete(ids.filter((id) => natureOf.get(String(id).toLowerCase()) !== 'capex'), userId, opts);
    const second = await this.capexDelete.bulkDelete(ids.filter((id) => natureOf.get(String(id).toLowerCase()) === 'capex'), userId, opts);
    const position = new Map(ids.map((id, index) => [id, index]));
    return {
      deleted: [...first.deleted, ...second.deleted].sort((a, b) => position.get(a)! - position.get(b)!),
      failed: [...first.failed, ...second.failed].sort((a, b) => position.get(a.id)! - position.get(b.id)!),
    };
  }

  /** The Relations tab in one round trip (`budget-line-relations.ts`). */
  relations(ref: string, ctx: BudgetLineRelationsContext) {
    return readBudgetLineRelations(ctx.manager, ref, ctx);
  }

  /**
   * The contract picker: mismatches a candidate would have once linked. Without the contracts
   * right the answer is empty and no contract is read. A missing line, or one outside data access, is 404.
   */
  /**
   * The quantity and price rule of one line (`readEntryChecks`), read under the request's tenant and
   * data access: a line the caller cannot read is 404, as a missing one.
   */
  async entryCheck(ref: string, opts: { manager: EntityManager; access?: BudgetListAccess }): Promise<{ id: string; reference: string } & LineEntryCheck> {
    const line = await resolveBudgetLine(ref, opts.manager);
    const tenantId = await summaryTenantId(opts.manager);
    const checks = await readEntryChecks(opts.manager, tenantId, [line.id], { accounts: opts.access?.accounts === true });
    return { id: line.id, reference: line.reference, ...checks.get(line.id)! };
  }

  /**
   * What the values of one line propose for its linked fields (`evaluateLinkedValues`): for each
   * field a value of the line fills, the value expected, the line's own and the state, the source of
   * the `run_build` and `linked_values` checks. Read under the request's tenant and data access: a
   * line the caller cannot read is 404, as a missing one. Reads only.
   */
  async linkedValues(ref: string, opts: { manager: EntityManager }): Promise<{ id: string; reference: string; linked_values: LinkedValueExpectation[] }> {
    const line = await resolveBudgetLine(ref, opts.manager);
    const tenantId = await summaryTenantId(opts.manager);
    const evaluated = await evaluateLinkedValuesOfLines(opts.manager, tenantId, [line.id]);
    return { id: line.id, reference: line.reference, linked_values: evaluated.get(line.id) ?? [] };
  }

  contractConsistency(ref: string, rawIds: unknown, opts: { manager: EntityManager; contractsAccess: boolean }) {
    return budgetLineContractConsistency(opts.manager, ref, rawIds, opts.contractsAccess);
  }

  /** Link or unlink one row of the tab. The line is locked; one audit row when the set changes. */
  setRelation(kind: string, ref: string, targetId: string, add: boolean, ctx: BudgetLineRelationsContext) {
    return setBudgetLineRelation(
      { manager: ctx.manager, audit: this.audit },
      kind,
      ref,
      targetId,
      add,
      ctx.userId,
      ctx,
    );
  }
}
