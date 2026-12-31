import { AccountsByAddress } from '../users/account-address';
import { BadRequestException, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { isActiveAt, resolveLifecycleState, StatusState } from '../common/status';
import {
  cellOf,
  cellText,
  clearedValueCount,
  clearRefusals,
  clearsEndOfValidity,
  CsvDataRow,
  CsvDateOrder,
  CsvImportMode,
  CsvLanguage,
  DecimalMark,
  endOfValidityOf,
  endOfValidityToCheck,
  keepStoredEndOfValidity,
  keepsStoredValue,
  lifecycleConflictError,
  MasterDataFileRead,
  readMasterDataFile,
  ImportReportError,
  rowError,
  rowProblemErrors,
  textCellError,
  withClearedEndOfValidity,
  listedUpdates,
  rowChanges,
  type ImportUpdate,
} from '../common/csv-sheet';
import { csvItemLifecycle, csvLifecycleConflict } from '../spend/item-write.util';
import { CostCenterKind } from './cost-center.entity';
import { loadCostCenterTree } from './cost-center-tree.util';
import {
  COST_CENTER_CODE_MAX,
  COST_CENTER_NAME_MAX,
  CostCenterContext,
  CostCenterGraphIssue,
  CostCenterGraphNode,
  CostCentersService,
  CostCenterValues,
  costCenterValuesEqual,
  normalizeCostCenterCode,
  normalizeCostCenterKind,
  normalizeCostCenterName,
  StoredCostCenter,
  validateCostCenterGraph,
} from './cost-centers.service';
import { uploadedBytes } from '../common/upload';
import { endOfValidityDay, ListExportCell, ListExportFile, writeListExport } from '../common/csv/list-export';
import type { ExportFileFormat } from '../common/xlsx/format';
import type { CsvCallerAccess } from '../common/csv/csv-field.types';
import { hasLevel } from '../common/relations/relations-access';
import { findRecordByName, ImportMatchState, ImportNameMatch, ImportProposals, ImportRefusedProposal, listedMatches, listedRefusedProposals, noteNameMatch, proposedRecord, undoneMatch } from '../common/name-matching';

export const COST_CENTER_CSV_HEADERS = [
  'code', 'kind', 'name', 'parent_code', 'company_name', 'owner_email', 'description', 'status', 'disabled_at',
] as const;

export interface CostCenterImportResult {
  ok: boolean;
  dryRun: boolean;
  total: number;
  inserted: number;
  updated: number;
  unchanged: number;
  /** The stored values the rows clear with `-` (D21 of 26.11.9), the same at the check and at the load. */
  cleared?: number;
  errors: ImportReportError[];
  /** The rows that update a stored record, the first ones, and their total (Q1 of 26.11.9); absent when none. */
  updates?: ImportUpdate[];
  updatesTotal?: number;
  /** The unknown headers the file carried, and what the shared layer noticed. */
  ignoredColumns: string[];
  notices: { dates: string | null; amounts: string | null };
  /** The companies found beyond case (lot I3 of 26.11.9), each undoable; absent when none. */
  matches?: ImportNameMatch[];
  matchesTotal?: number;
  /** Kad's proposals the check refused (lot I3 of 26.11.9); absent when none. */
  refusedProposals?: ImportRefusedProposal[];
  refusedProposalsTotal?: number;
}

interface ParsedRow {
  line: number;
  raw: CsvDataRow;
  id: string;
  existing: StoredCostCenter | null;
  parentCode: string;
  /** The row leaves the stored node's parent as it is (`keepsStoredValue`). */
  keepsParent: boolean;
  values: CostCenterValues;
}

@Injectable()
export class CostCentersCsvService {
  constructor(private readonly costCenters: CostCentersService) {}

  async exportCsv<F extends ExportFileFormat = 'csv'>(
    scope: 'data' | 'template',
    ctx: CostCenterContext,
    language: CsvLanguage = 'en',
    listQuery?: Record<string, unknown>,
    format: F = 'csv' as F,
  ): Promise<ListExportFile<F>> {
    const headers = [...COST_CENTER_CSV_HEADERS];
    const rows: ListExportCell[][] = [];
    if (scope === 'data') {
      // The whole register in tree order (a parent before its children), or what the list shows
      // in its order: the import resolves parents against the stored tree as well.
      const tree = await loadCostCenterTree(ctx.manager, ctx.tenantId);
      const nodes = listQuery ? await this.costCenters.listAll(listQuery, ctx) : tree;
      const extras: Array<{ id: string; description: string | null; owner_email: string | null }> = await ctx.manager.query(
        `SELECT cc.id, cc.description, u.email AS owner_email
           FROM cost_centers cc
           LEFT JOIN users u ON u.id = cc.owner_user_id AND u.tenant_id = cc.tenant_id
          WHERE cc.tenant_id = $1`,
        [ctx.tenantId],
      );
      const extraById = new Map(extras.map((row) => [row.id, row]));
      const byId = new Map(tree.map((node) => [node.id, node]));
      for (const node of nodes) {
        const extra = extraById.get(node.id);
        rows.push([
          node.code,
          node.kind,
          node.name,
          node.parent_id ? byId.get(node.parent_id)?.code ?? '' : '',
          node.company_name ?? '',
          extra?.owner_email ?? '',
          extra?.description ?? '',
          // The tree reads it from the end of validity, so it never contradicts its own row.
          node.status,
          endOfValidityDay(node.disabled_at),
        ]);
      }
    }
    return writeListExport({
      format,
      language,
      filename: scope === 'template' ? 'cost_centers_template.csv' : 'cost_centers.csv',
      sheetNames: { en: 'Cost centers', fr: 'Centres de coûts', de: 'Kostenstellen', es: 'Centros de coste' },
      headers,
      rows,
    });
  }

  /**
   * Upsert by code (case-insensitive). Every row is parsed, parents are then
   * resolved against the file and the stored tree (any row order imports),
   * and the whole resulting tree is checked with the same rules as a single
   * write. Nothing is written unless the file is clean; a row identical to
   * the stored node is counted unchanged and writes nothing.
   *
   * Under the clearing rule of the import route (`mode: 'enrich'`, D21 of 26.11.9) a blank cell
   * keeps the stored value, the parent included, and `-` clears it: `-` in the parent moves the
   * node to the top, `-` in the end of validity makes it active again. `-` on the code, the kind,
   * the name or the status refuses the row. Any column but the code may be absent and is then
   * never written. The tree is checked on the merged nodes. Without a mode, `replace`.
   */
  async importCsv(
    {
      file,
      dryRun,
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
      language?: CsvLanguage;
      dateOrder?: CsvDateOrder;
      decimalMark?: DecimalMark;
      /** The person's rights: a company is found accents aside when they read the companies. */
      access?: CsvCallerAccess;
      /** The matches the person undid, by file column and value: found case aside only. */
      unmatched?: Array<{ column: string; value: string }>;
      /** Kad's proposals, by file column: accepted for a company the person reads, exactly or case aside. */
      proposals?: ImportProposals;
      /** What a row does to a node it updates (`CsvImportMode`); without it, `replace`. */
      mode?: CsvImportMode;
    },
    ctx: CostCenterContext,
  ): Promise<CostCenterImportResult> {
    const read = await this.parseFile(file, language ?? 'en', dateOrder, decimalMark);
    const state: ImportMatchState = { matches: new Map(), refused: new Map() };
    const { matches } = state;
    const listed = () => ({ ...listedMatches(matches), ...listedRefusedProposals(state.refused) });
    const result = (errors: CostCenterImportResult['errors'], total = 0): CostCenterImportResult => ({
      ok: false, dryRun, total, inserted: 0, updated: 0, unchanged: 0, errors,
      ignoredColumns: read.ignoredColumns, notices: read.notices, ...listed(),
    });
    if (read.headerError) return result([read.headerError]);
    const { rows } = read;
    // An absent `disabled_at` column is not a blank cell: the file then sets the lifecycle through `status` alone.
    const hasDisabledAt = read.present.includes('disabled_at');

    await this.costCenters.lockTree(ctx);
    const stored = await this.costCenters.loadStored(ctx);
    const storedByCode = new Map(stored.map((row) => [row.code.toLowerCase(), row]));
    const companies: Array<{ id: string; name: string; disabled_at: Date | null; item_number: number | string | null }> = await ctx.manager.query(
      `SELECT id, name, disabled_at, item_number FROM companies WHERE tenant_id = $1`,
      [ctx.tenantId],
    );
    const companyRef = (company: { item_number: number | string | null }) => (company.item_number != null ? `COMP-${Number(company.item_number)}` : null);
    const readsCompanies = !!access && hasLevel(access, 'companies', 'reader');
    const emails = Array.from(new Set(rows.map((row) => cellOf(row, 'owner_email').toLowerCase()).filter(Boolean)));
    const users: Array<{ id: string; email: string; status: string }> = emails.length
      ? await ctx.manager.query(
        `SELECT id, email, status FROM users WHERE tenant_id = $1 AND lower(btrim(email)) = ANY($2::text[])`,
        [ctx.tenantId, emails],
      )
      : [];
    const accounts = new AccountsByAddress(users);

    // Pass 1: every row on its own.
    const errors: CostCenterImportResult['errors'] = [];
    const parsedRows: ParsedRow[] = [];
    const lineByCode = new Map<string, number>();
    const parentCodes: Array<{ line: number; parentCode: string }> = [];
    rows.forEach((raw) => {
      // The physical line Excel shows, blank lines included.
      const line = raw.line;
      const rowErrors: ImportReportError[] = rowProblemErrors(raw, ['disabled_at']);
      // `-` cannot clear the code, the kind, the name or the status (D21 of 26.11.9).
      const refusals = clearRefusals(raw, ['code', 'kind', 'name', 'status'], mode);
      if (refusals.length > 0) {
        errors.push(...rowErrors, ...refusals);
        return;
      }
      const attempt = <T>(column: string, fn: (cell: string) => T, coded: (cell: string, message: string) => ImportReportError): T | undefined => {
        const cell = cellOf(raw, column);
        try {
          return fn(cell);
        } catch (err) {
          rowErrors.push(coded(cell, (err as Error).message));
          return undefined;
        }
      };
      const code = attempt('code', normalizeCostCenterCode, (cell, message) => textCellError(line, 'code', cell, COST_CENTER_CODE_MAX, message));
      const existing = code ? storedByCode.get(code.toLowerCase()) ?? null : null;
      // Whether the row leaves this column of the stored node as it is: a blank cell under the
      // rule, or a column the file does not carry.
      const keeps = (column: string) => !!existing && keepsStoredValue(raw, read.present, column, mode);
      const keepsParent = keeps('parent_code');
      const parentCode = keepsParent ? '' : cellText(raw, 'parent_code', mode);
      parentCodes.push({ line, parentCode });
      const kind = keeps('kind') ? existing!.kind : attempt('kind', normalizeCostCenterKind, (cell, message) => cell.trim()
        ? rowError(line, 'kind', 'CSV_ENUM_INVALID', message, { value: cell, allowed: 'group, cost_center' })
        : rowError(line, 'kind', 'CSV_VALUE_REQUIRED', message));
      const name = keeps('name') ? existing!.name : attempt('name', normalizeCostCenterName, (cell, message) => textCellError(line, 'name', cell, COST_CENTER_NAME_MAX, message));
      if (code) {
        const firstLine = lineByCode.get(code.toLowerCase());
        if (firstLine) rowErrors.push(rowError(line, 'code', 'CSV_DUPLICATE_KEY', `Code ${code} is already used on row ${firstLine}.`, { columns: 'code', firstRow: firstLine }));
        else lineByCode.set(code.toLowerCase(), line);
      }

      let companyId: string | null = keeps('company_name') ? existing!.company_id : null;
      const companyName = keeps('company_name') ? '' : cellText(raw, 'company_name', mode);
      if (companyName) {
        // Kad's proposal first, for a person who reads the companies. Then exactly, else case aside when
        // one name answers (two refuse the row, as before), else accents aside for a person who reads the
        // companies and has not undone that match.
        const proposed = proposedRecord(state, {
          proposals, unmatched, column: 'company_name', value: companyName, line, rows: companies, reads: readsCompanies, caseBlind: false, ref: companyRef,
        });
        const beyondCase = readsCompanies && !undoneMatch(unmatched, 'company_name', companyName);
        const found = proposed?.kind === 'one'
          ? { kind: 'one' as const, row: proposed.row, how: 'exact' as const }
          : proposed?.kind === 'many'
            ? { kind: 'many' as const, level: 'accents' as const, names: proposed.names }
            : findRecordByName(companies, companyName, { beyondCase, caseBlind: false, label: companyRef });
        const company = found.kind === 'one' ? found.row : undefined;
        if (found.kind === 'one' && found.how === 'accents') {
          noteNameMatch(matches, {
            column: 'company_name', name: null, value: companyName.trim(), target: found.row.name, ref: companyRef(found.row),
            origin: 'server', reason: 'accents', undoable: true,
          }, line);
        }
        if (!company) {
          rowErrors.push(found.kind === 'many' && found.level === 'case'
            ? rowError(line, 'company_name', 'CSV_NAME_AMBIGUOUS', `Company name '${companyName}' matches several companies.`, { value: companyName })
            : found.kind === 'many'
              ? rowError(line, 'company_name', 'CSV_NAME_AMBIGUOUS_AMONG', `Company '${companyName}' may designate several companies: ${found.names.join(', ')}`, { value: companyName, names: found.names.join(', ') })
              : rowError(line, 'company_name', 'CSV_REFERENCE_NOT_FOUND', `Unknown company '${companyName}'.`, { value: companyName }));
        } else if (company.id !== existing?.company_id && !isActiveAt(company.disabled_at)) {
          rowErrors.push(rowError(line, 'company_name', 'CSV_REFERENCE_DISABLED', `Company '${companyName}' is disabled.`, { value: companyName }));
        } else {
          companyId = company.id;
        }
      }

      let ownerId: string | null = keeps('owner_email') ? existing!.owner_user_id : null;
      const ownerEmail = keeps('owner_email') ? '' : cellText(raw, 'owner_email', mode);
      if (ownerEmail) {
        const user = accounts.find(ownerEmail);
        if (accounts.isShared(ownerEmail)) rowErrors.push(rowError(line, 'owner_email', 'CSV_NAME_AMBIGUOUS', `Several people use the email '${ownerEmail}'.`, { value: ownerEmail }));
        else if (!user) rowErrors.push(rowError(line, 'owner_email', 'CSV_REFERENCE_NOT_FOUND', `Unknown budget holder email '${ownerEmail}'.`, { value: ownerEmail }));
        else if (user.id !== existing?.owner_user_id && user.status !== 'enabled') {
          rowErrors.push(rowError(line, 'owner_email', 'CSV_USER_NOT_ACTIVE', `Budget holder '${ownerEmail}' is not an active user.`, { value: ownerEmail }));
        } else ownerId = user.id;
      }

      const statusRaw = cellOf(raw, 'status').toLowerCase();
      if (statusRaw && statusRaw !== StatusState.ENABLED && statusRaw !== StatusState.DISABLED) {
        rowErrors.push(rowError(line, 'status', 'CSV_ENUM_INVALID', `Invalid status '${cellOf(raw, 'status')}'. Use 'enabled' or 'disabled'.`, { value: cellOf(raw, 'status'), allowed: 'enabled, disabled' }));
      }
      const status = statusRaw === StatusState.ENABLED || statusRaw === StatusState.DISABLED ? statusRaw : null;
      // `-` clears a stored end of validity, as the screen empties it: the node is active again.
      const clearsEnd = clearsEndOfValidity(raw, mode);
      const disabledAtRaw = hasDisabledAt && !clearsEnd ? cellOf(raw, 'disabled_at') : '';
      let disabledAt: Date | null = null;
      if (disabledAtRaw) {
        // A bare day at noon UTC, a full ISO timestamp kept; an unreadable cell is a row error.
        // The stored end of validity's day keeps its time of day: the export writes the day only.
        const end = endOfValidityOf(raw, 'disabled_at');
        if (end.error) rowErrors.push(rowError(line, 'disabled_at', 'CSV_DATE_INVALID', end.error, { value: disabledAtRaw }));
        else disabledAt = keepStoredEndOfValidity(existing?.disabled_at, end.value);
      }
      const lifecycleConflict = lifecycleConflictError(line, status, csvLifecycleConflict(status, endOfValidityToCheck(disabledAt, clearsEnd)), clearsEnd);
      if (lifecycleConflict) rowErrors.push(lifecycleConflict);

      if (rowErrors.length > 0 || !code || !kind || !name) {
        errors.push(...rowErrors);
        return;
      }
      // Blank status or date: enabled for a new node, the stored value on an update (`csvItemLifecycle`).
      const next = withClearedEndOfValidity(csvItemLifecycle(status, disabledAt, !!existing), !!existing && clearsEnd);
      const lifecycle = resolveLifecycleState({
        currentDisabledAt: existing?.disabled_at ?? null,
        nextStatus: next.status,
        nextDisabledAt: next.disabled_at,
      });
      parsedRows.push({
        line,
        raw,
        id: existing?.id ?? randomUUID(),
        existing,
        parentCode,
        keepsParent,
        values: {
          code,
          kind: kind as CostCenterKind,
          name,
          description: keeps('description') ? existing!.description ?? null : cellText(raw, 'description', mode) || null,
          parent_id: null,
          company_id: companyId,
          owner_user_id: ownerId,
          status: lifecycle.status,
          disabled_at: lifecycle.disabled_at,
          sort_order: existing ? Number(existing.sort_order) : 0,
        },
      });
    });

    // Pass 2: parents, against every code of the file first and then the stored tree.
    for (const { line, parentCode } of parentCodes) {
      const key = parentCode.toLowerCase();
      if (parentCode && !lineByCode.has(key) && !storedByCode.has(key)) {
        errors.push(rowError(line, 'parent_code', 'CSV_REFERENCE_NOT_FOUND', `Unknown parent code '${parentCode}'.`, { value: parentCode }));
      }
    }
    if (errors.length > 0) return result(sortErrors(errors), rows.length);
    const fileIdByCode = new Map(parsedRows.map((row) => [row.values.code.toLowerCase(), row.id]));
    for (const row of parsedRows) {
      const key = row.parentCode.toLowerCase();
      row.values.parent_id = row.keepsParent
        ? row.existing!.parent_id ?? null
        : row.parentCode ? fileIdByCode.get(key) ?? storedByCode.get(key)?.id ?? null : null;
    }

    // The whole resulting tree, kept parents included, with the same rules as a single write.
    const before = new Map<string, CostCenterGraphNode>(stored.map((row) => [row.id, graphNode(row.id, row)]));
    const after = new Map(before);
    for (const row of parsedRows) after.set(row.id, graphNode(row.id, row.values));
    const turningIntoGroups = parsedRows
      .filter((row) => row.existing?.kind === 'cost_center' && row.values.kind === 'group')
      .map((row) => row.id);
    await this.costCenters.lockNodes(ctx, turningIntoGroups);
    const usage = await this.costCenters.countUsage(ctx, turningIntoGroups);
    const lineById = new Map(parsedRows.map((row) => [row.id, row.line]));
    for (const issue of validateCostCenterGraph({ before, after, usage })) {
      errors.push(graphIssueError(lineById.get(issue.id) ?? 0, issue, after));
    }
    if (errors.length > 0) return result(sortErrors(errors), rows.length);

    let inserted = 0;
    let updated = 0;
    let unchanged = 0;
    const updates: ImportUpdate[] = [];
    // The stored values the rows clear with `-` (a `-` on an empty one is not counted).
    let cleared = 0;
    const toWrite: ParsedRow[] = [];
    for (const row of parsedRows) {
      cleared += clearedValueCount(row.existing, row.raw, mode, ['parent_id', 'company_id', 'owner_user_id', 'description', 'disabled_at'], {
        parent_id: 'parent_code', company_id: 'company_name', owner_user_id: 'owner_email',
      });
      if (!row.existing) inserted += 1;
      else if (costCenterValuesEqual(row.existing, row.values)) {
        unchanged += 1;
        continue;
      } else {
        updated += 1;
        updates.push({ row: row.line, ref: null, name: `${row.existing.code} ${row.existing.name}`,
          changes: rowChanges(row.raw, row.existing, row.values, language ?? 'en', {
            columnOf: { parent_id: 'parent_code', company_id: 'company_name', owner_user_id: 'owner_email' },
            untold: ['parent_id', 'company_id', 'owner_user_id', 'kind', 'status'],
          }) });
      }
      toWrite.push(row);
    }
    if (!dryRun) {
      // Parents first: the (tenant_id, parent_id) key must find its parent when each row is written.
      const depth = depthIn(after);
      toWrite.sort((a, b) => (depth.get(a.id) ?? 0) - (depth.get(b.id) ?? 0) || a.line - b.line);
      for (const row of toWrite) {
        await this.costCenters.persist(ctx, row.existing, row.values, row.id);
      }
    }
    return {
      ok: true, dryRun, total: rows.length, inserted, updated, unchanged, cleared, errors: [], ...listedUpdates(updates),
      ignoredColumns: read.ignoredColumns, notices: read.notices, ...listed(),
    };
  }

  private parseFile(
    file: Express.Multer.File,
    language: CsvLanguage,
    dateOrder?: CsvDateOrder,
    decimalMark?: DecimalMark,
  ): Promise<MasterDataFileRead> {
    const buf = uploadedBytes(file);
    return readMasterDataFile({
      file: buf as Buffer,
      fields: COST_CENTER_CSV_HEADERS,
      dateFields: ['disabled_at'],
      // A row finds its node by its code: any other column may be absent, and is then never written.
      keys: [['code']],
      language,
      dateOrder,
      decimalMark,
    });
  }
}

function graphNode(id: string, values: Pick<CostCenterValues, 'code' | 'name' | 'kind' | 'parent_id' | 'company_id'>): CostCenterGraphNode {
  return { id, code: values.code, name: values.name, kind: values.kind, parent_id: values.parent_id ?? null, company_id: values.company_id ?? null };
}

/** Depth of each node in a graph already checked for loops (the walk is bounded anyway). */
function depthIn(graph: Map<string, CostCenterGraphNode>): Map<string, number> {
  const depth = new Map<string, number>();
  for (const id of graph.keys()) {
    let hops = 0;
    let current = graph.get(id)?.parent_id ?? null;
    while (current && hops <= graph.size) {
      hops += 1;
      current = graph.get(current)?.parent_id ?? null;
    }
    depth.set(id, hops);
  }
  return depth;
}

function sortErrors(errors: CostCenterImportResult['errors']) {
  return [...errors].sort((a, b) => a.row - b.row);
}

/**
 * A tree rule refusal as a coded row error. The shared check words it in English only; the
 * code follows from its field and the nodes it names, the branch `validateCostCenterGraph` took.
 */
function graphIssueError(
  line: number,
  issue: CostCenterGraphIssue,
  after: Map<string, CostCenterGraphNode>,
): ImportReportError {
  const node = after.get(issue.id);
  if (node && issue.field === 'company_id') {
    return rowError(line, 'company_name', node.kind === 'group' ? 'CSV_COST_CENTER_GROUP_COMPANY' : 'CSV_COST_CENTER_COMPANY_REQUIRED', issue.message);
  }
  if (node && issue.field === 'kind') {
    return node.kind === 'group'
      ? rowError(line, 'kind', 'CSV_COST_CENTER_USED_BY_LINES', issue.message, { code: node.code })
      : rowError(line, 'kind', 'CSV_COST_CENTER_GROUP_NOT_EMPTY', issue.message, { name: node.name });
  }
  if (node?.parent_id && issue.field === 'parent_id') {
    const parent = after.get(node.parent_id);
    if (node.parent_id === issue.id) return rowError(line, 'parent_code', 'CSV_COST_CENTER_OWN_PARENT', issue.message);
    if (parent && parent.kind !== 'group') return rowError(line, 'parent_code', 'CSV_COST_CENTER_PARENT_NOT_GROUP', issue.message, { code: parent.code });
    if (parent) return rowError(line, 'parent_code', 'CSV_COST_CENTER_PARENT_INSIDE', issue.message, { name: node.name, parent: parent.name });
  }
  // A removal or a parent missing from the tree: the import removes no node and checks parent codes first.
  return { row: line, message: issue.message };
}
