import { BadRequestException, Injectable } from '@nestjs/common';
import { timeZoneOf, type CsvLanguage } from '../../common/csv-sheet';
import { knownTimeZone } from '../../common/csv-sheet/date';
import type { AuditSourceOptions } from '../../audit/audit.service';
import { assertUnscopedDataAccess } from '../../data-access/reserved-operations';
import type { CatalogOptionLike } from '../../it-ops-settings/catalog-resolve';
import { shippedLabelIn, withShippedLabels } from '../../it-ops-settings/catalog-shipped-labels';
import { ItOpsSettings, ItOpsSettingsService } from '../../it-ops-settings/it-ops-settings.service';
import { AiAttachmentService } from '../ai-attachment.service';
import { AiPolicyService } from '../ai-policy.service';
import type { AiExecutionContextWithManager, AiImportMappingPreviewDto, AiImportRunDto } from '../ai.types';
import { readTableAttachment, TABLE_ATTACHMENT_KIND } from '../attachments/table-attachment';
import { LANGUAGE_NAMES } from '../ai-system-prompt.service';
import { personWriteLanguage } from '../ai-write-texts';
import { AI_IMPORT_KEYS, aiImportAccess, type AiImportKey } from './ai-import-access';
import { importRightRefusal, isImportModuleRefusal } from './ai-import-right-refusal';
import { DESCRIBED_CATALOG_ENTRIES, enabledDimensionValues } from './ai-import-dimension-values';
import { buildImportFile } from './ai-import-file';
import { hostingWords, serverHosting } from './ai-import-hosting';
import { AiImportColumnMappingInput, AiImportMappingResult, AiImportTemplateColumn, buildImportMapping } from './ai-import-mapping';
import { isPersonName } from './ai-import-convert';
import { AiImportRunnerService, rowsApprovalFacts, type NamesInEmailColumns } from './ai-import-runner.service';
import { AI_IMPORT_TARGETS, AiImportColumnSpec, AiImportTarget, importColumnTitle, type ImportCardChoice } from './ai-import-targets';
import { cellKey } from '../../spend/budget-file/matching';
import type { BudgetFileMatch } from '../../spend/budget-file/types';

export type PrepareImportMappingInput = {
  attachment_id: string;
  entity_type: AiImportKey;
  columns: AiImportColumnMappingInput[];
  assumptions?: string[];
  /** The file's columns the person asked to leave aside, by header (`AiImportMappingRequest.leftAside`). */
  left_aside?: string[];
  /**
   * The person's choices on the card (a budget file: matches undone, "Create missing suppliers"),
   * set by the server, never by the model: the tool's input schema has no such field.
   */
  choices?: ImportCardChoice[];
  /**
   * The zone the card read the file's times in when their header names none (lot I6c of 26.12.1),
   * set by the server like `choices`: the approval and the person's choices read them in it again.
   */
  time_zone?: string;
};

/** One column of an import's template, as `describe_import_template` gives it to the model. */
export type AiImportTemplateColumnDto = {
  column: string;
  title: string;
  required: boolean;
  kind: string;
  multi?: boolean;
  takes?: string;
  codes?: readonly string[];
  /** The workspace's entries of a catalog column, or a fixed list's codes, by code and name in the person's language. */
  entries?: Array<{ code: string; name: string }>;
  /** A budget file's dimension column: the dimension's enabled values, by name (the first ones). */
  values?: string[];
};

/** An import named by its key, or a refusal that lists the imports. */
export function aiImportTarget(key: unknown): AiImportTarget {
  if (!aiImportAccess(key)) {
    throw new BadRequestException(`Unknown import "${String(key ?? '')}". The imports are: ${AI_IMPORT_KEYS.join(', ')}.`);
  }
  return AI_IMPORT_TARGETS[String(key).trim() as AiImportKey];
}

function templateColumn(spec: AiImportColumnSpec, settings: ItOpsSettings | null, language: CsvLanguage): AiImportTemplateColumn {
  const base = {
    column: spec.column,
    title: importColumnTitle(spec, language),
    ...(spec.titles ? { titles: spec.titles } : {}),
    required: spec.required === true,
    kind: spec.kind,
    multi: spec.multi === true,
    ...(spec.separator ? { separator: spec.separator } : {}),
    percent: spec.percent === true,
    ...(spec.prefix ? { prefix: spec.prefix } : {}),
  };
  if (spec.kind === 'catalog' && spec.catalog && settings) {
    const list = spec.catalog;
    const options = ((settings as unknown as Record<string, unknown>)[list] ?? []) as CatalogOptionLike[];
    return {
      ...base,
      options,
      ...(spec.keepsHostingWords ? { asWritten: hostingWords(settings.hostingTypes ?? []) } : {}),
      displayName: (code) => {
        const option = options.find((entry) => entry.code === code);
        return option ? shippedLabelIn(list, option, language) ?? (option.label || code) : code;
      },
    };
  }
  if (spec.kind === 'codes') {
    const labels = spec.labels;
    return {
      ...base,
      codes: spec.codes,
      ...(labels ? {
        codeLabels: Object.fromEntries((spec.codes ?? []).map((code) => [
          code,
          [...new Set(Object.values(labels).map((names) => names[code]).filter((name): name is string => !!name))],
        ])),
        displayName: (code: string) => labels[language]?.[code] ?? code,
      } : {}),
    };
  }
  return base;
}

/**
 * Plaid's side of an import (lots I2 and I3): the template of each import, the mapping of an attached
 * spreadsheet onto it, and the import of the file the mapping builds, checked then loaded by the
 * import of the screen. The file is read here, on the server, by its attachment id: the model works
 * from the file's summary (first rows, distinct values) and the template, and receives the check's
 * counts, issues and matching back; the server checks every row.
 */
@Injectable()
export class AiImportMappingService {
  constructor(
    private readonly attachments: AiAttachmentService,
    private readonly itOpsSettings: ItOpsSettingsService,
    private readonly policy: AiPolicyService,
    private readonly runner: AiImportRunnerService,
  ) {}

  /**
   * The rights of the import route, for the template description: the module at its level, the
   * module the route also reads, and the reservation to unscoped persons. The preview checks them
   * again (`ai-write-levels.ts`, `ai-mutation-reserved.ts`).
   */
  async assertImportRights(context: AiExecutionContextWithManager, target: AiImportTarget): Promise<void> {
    try {
      await this.policy.assertWriteAccess(context, target.resource, context.manager, { level: target.level });
    } catch (error) {
      if (!isImportModuleRefusal(error, target.resource)) throw error;
      const language = await personWriteLanguage(context.manager, context.tenantId, context.userId, context.screenLanguage);
      throw importRightRefusal(target.resource, target.level, language);
    }
    if (target.alsoReads) await this.policy.assertBusinessPermission(context, target.alsoReads, 'reader', context.manager);
    if (target.reservedToUnscoped) await assertUnscopedDataAccess({ manager: context.manager, userId: context.userId });
  }

  /** The template's columns, as the mapping converts them, titled in the person's language. */
  async templateColumns(
    context: AiExecutionContextWithManager,
    target: AiImportTarget,
    language: CsvLanguage,
  ): Promise<{ specs: AiImportColumnSpec[]; columns: AiImportTemplateColumn[] }> {
    const specs = await target.columns({ manager: context.manager, tenantId: context.tenantId });
    const settings = specs.some((spec) => spec.kind === 'catalog')
      ? withShippedLabels(await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager }))
      : null;
    return { specs, columns: specs.map((spec) => templateColumn(spec, settings, language)) };
  }

  async describeTemplate(
    context: AiExecutionContextWithManager,
    key: unknown,
    language: CsvLanguage,
  ): Promise<{ import: AiImportKey; name: string; about: string; write_in: string; columns: AiImportTemplateColumnDto[] }> {
    const target = aiImportTarget(key);
    await this.assertImportRights(context, target);
    const { specs, columns } = await this.templateColumns(context, target, language);
    // The values of each dimension column (`analytics:<code>`): a budget line's values, or a dimension value's linked values.
    const dimensionValues = target.key === 'budget_lines' || target.key === 'analytics_categories'
      ? await enabledDimensionValues(context)
      : new Map<string, string[]>();
    return {
      import: target.key,
      name: target.names[language],
      about: target.about,
      // The notes and assumptions are free text: the tool results are English, so the language is named here.
      write_in: LANGUAGE_NAMES[language],
      columns: columns.map((column, index) => ({
        column: column.column,
        title: column.title,
        required: column.required,
        kind: column.kind,
        ...(column.multi ? { multi: true } : {}),
        ...(specs[index].hint ? { takes: specs[index].hint } : {}),
        ...(column.kind === 'codes' ? { codes: column.codes ?? [] } : {}),
        // A fixed list the screens name: each code with its name in the person's language.
        ...(column.kind === 'codes' && column.displayName
          ? { entries: (column.codes ?? []).map((code) => ({ code, name: column.displayName!(code) })) }
          : {}),
        ...(column.kind === 'catalog' ? {
          entries: (column.options ?? [])
            .filter((option) => !option.deprecated)
            .slice(0, DESCRIBED_CATALOG_ENTRIES)
            .map((option) => ({ code: option.code, name: column.displayName?.(option.code) ?? option.label ?? option.code })),
        } : {}),
        ...(dimensionValues.has(column.column) ? { values: dimensionValues.get(column.column) } : {}),
      })),
    };
  }

  /**
   * The mapping of an attached spreadsheet onto an import, and the import's check of the file it
   * builds (its dry run): the file, read again from its attachment (a spreadsheet of this
   * conversation, attached by the person), converted row by row.
   */
  async prepareMapping(
    context: AiExecutionContextWithManager,
    input: PrepareImportMappingInput,
    language: CsvLanguage,
  ): Promise<{ target: AiImportTarget; mapping: AiImportMappingPreviewDto; timeZone: string | null }> {
    const target = aiImportTarget(input.entity_type);
    const { converted, lines, timeZone } = await this.convert(context, target, input, language);
    const validation = await this.withHosting(context, target, converted, language, await this.runner.run(target.key, buildImportFile(converted.file, language), {
      dryRun: true, language, lines, matching: { choices: input.choices ?? [], proposals: converted.file.proposals }, names: namesInEmailColumns(converted),
    }, context));
    // The facts of the approval lead the card the model reads: the budget file's, or the counts of a row import.
    const { on_approval: budgetFacts, ...checked } = validation;
    // A row import's matches are named by the titles the card shows: the columns the mapping fills, and those the import matches without it.
    const titles = new Map([
      ...Object.entries(converted.preview.matched_titles ?? {}),
      ...converted.preview.columns.map((column): [string, string] => [column.column, column.title]),
    ]);
    const onApproval = budgetFacts ?? (checked.report.kind === 'rows' ? rowsApprovalFacts(checked, { titles, language }) : undefined);
    const preview = withoutUndoneNotes(target.key, converted, checked, input.choices ?? []);
    // A matched cell of the first rows shows the name the check will import. A refused or undone match is not in the list.
    const shown = checked.report.kind === 'rows'
      ? sampleShowsMatches(preview, checked.report.matches ?? [], NAME_LIST_COLUMNS[target.key] ?? [])
      : preview;
    return { target, mapping: { ...(onApproval ? { on_approval: onApproval } : {}), ...shown, validation: checked }, timeZone };
  }

  /**
   * The file a mapping builds, as the import reads it, for the person to download from the card: with
   * the same rights as the card, converted again from the attachment, every template column of an
   * import that reads them all included. A budget file, and a file whose names Kad proposed, hold the
   * values the card's check matched (the ones the person did not undo), as the import's dialog will read them.
   */
  async preparedFile(
    context: AiExecutionContextWithManager,
    input: PrepareImportMappingInput,
    language: CsvLanguage,
  ): Promise<{ content: Buffer; rows: number }> {
    const target = aiImportTarget(input.entity_type);
    await this.assertImportRights(context, target);
    const { converted, lines } = await this.convert(context, target, input, language);
    // Another import writes the records Kad's proposals name, which its screen would not find (lot I3).
    if (target.key === 'budget_lines' || converted.file.proposals) {
      const check = await this.runner.run(target.key, buildImportFile(converted.file, language), {
        dryRun: true, language, lines, matching: { choices: input.choices ?? [], proposals: converted.file.proposals },
      }, context);
      const file = check.report.kind === 'budget_file' ? check.report.file : null;
      const matches = check.report.kind === 'rows'
        ? check.report.matches
        : (file?.matching as { matches?: BudgetFileMatch[] } | undefined)?.matches;
      writeMatches(converted.file, matches ?? [], NAME_LIST_COLUMNS[target.key] ?? []);
    }
    return { content: buildImportFile(converted.file, language), rows: converted.file.rows.length };
  }

  /**
   * The import of an approved mapping: the file converted again with the same mapping, then loaded by
   * the import, which checks it once more and writes nothing when it refuses a row. `audit` is the
   * source of the history row of each record it writes (Kad's card).
   */
  async runImport(
    context: AiExecutionContextWithManager,
    input: PrepareImportMappingInput,
    language: CsvLanguage,
    audit?: AuditSourceOptions,
  ): Promise<AiImportRunDto> {
    const target = aiImportTarget(input.entity_type);
    const { converted, lines } = await this.convert(context, target, input, language);
    const result = await this.runner.run(target.key, buildImportFile(converted.file, language), {
      dryRun: false, language, lines, matching: { choices: input.choices ?? [], proposals: converted.file.proposals }, audit,
    }, context);
    return this.withHosting(context, target, converted, language, result);
  }

  /**
   * A servers import's report with the hosting of the sites its file names (T-I3f of lot I3): a
   * server is hosted as its site is, which the card says under the messages. Only to a person who
   * reads the sites (the right of the sites screen): otherwise the card names none.
   */
  private async withHosting(
    context: AiExecutionContextWithManager,
    target: AiImportTarget,
    converted: AiImportMappingResult,
    language: CsvLanguage,
    run: AiImportRunDto,
  ): Promise<AiImportRunDto> {
    if (target.key !== 'assets' || run.report.kind !== 'rows') return run;
    if (!(await this.policy.readableResources(context, ['locations'], context.manager)).has('locations')) return run;
    const settings = await this.itOpsSettings.getSettings(context.tenantId, { manager: context.manager });
    const hosting = await serverHosting(context.manager, context.tenantId, converted.file, settings.hostingTypes ?? [], language);
    return hosting.length > 0 ? { ...run, report: { ...run.report, hosting } } : run;
  }

  private async convert(
    context: AiExecutionContextWithManager,
    target: AiImportTarget,
    input: PrepareImportMappingInput,
    language: CsvLanguage,
  ): Promise<{ converted: AiImportMappingResult; lines: number[]; timeZone: string | null }> {
    const attachment = await this.assertTableAttachment(context, input.attachment_id);
    const { buffer } = await this.attachments.loadAttachmentBuffer(attachment.id, context.tenantId, context.manager);
    const grid = await readTableAttachment(buffer);
    const { columns } = await this.templateColumns(context, target, language);
    const timeZone = columns.some((column) => column.kind === 'datetime') ? await this.personTimeZone(context, input) : null;
    const converted = buildImportMapping(grid, columns, {
      importKey: target.key,
      filename: attachment.original_filename,
      columns: input.columns,
      assumptions: input.assumptions ?? [],
      leftAside: input.left_aside ?? [],
      timeZone,
    }, language);
    // No import touches a column the file leaves out.
    return { converted, lines: grid.lines, timeZone };
  }

  /**
   * The zone of the person who imports (T1 n° 22 of 26.12.1): the card's own, once it has one (the
   * approval and the person's choices come from other requests); else the zone of the conversation's
   * turn, the browser's, else the person's own, else UTC, as the assistant reads date-times.
   */
  private async personTimeZone(context: AiExecutionContextWithManager, input: PrepareImportMappingInput): Promise<string> {
    return knownTimeZone(input.time_zone)
      ?? timeZoneOf(context.manager, context.tenantId, context.userId || null, context.timeZone);
  }

  /** The spreadsheet of this conversation the person attached, or a refusal. */
  async assertTableAttachment(context: AiExecutionContextWithManager, attachmentId: string) {
    if (!context.conversationId) {
      throw new BadRequestException('A spreadsheet is mapped in the conversation it was attached to.');
    }
    const [attachment] = await this.attachments.assertAndLoadAttachments([attachmentId], {
      conversationId: context.conversationId,
      tenantId: context.tenantId,
      userId: context.userId,
    }, context.manager);
    if (attachment.kind !== TABLE_ATTACHMENT_KIND) {
      throw new BadRequestException('This attachment is not a spreadsheet: the mapping reads a CSV or Excel file attached to the conversation.');
    }
    return attachment;
  }
}

/**
 * The card as the person's choices leave it (lot I6a of 26.12.1): a column with a match the person
 * undid has no note, the model's reason for a match the card no longer makes. The mapping keeps the
 * note (`columns` of the input): matched again, the column shows it again. The choices are those the
 * check followed: a budget file drops an undone match its file no longer makes (`matching.choices`).
 * A match listed under one column may come from another (`AI_IMPORT_MATCH_SOURCE_COLUMNS`): the
 * column whose cells hold the undone value loses its note too.
 */
function withoutUndoneNotes(
  key: AiImportKey,
  converted: AiImportMappingResult,
  check: AiImportRunDto,
  choices: readonly ImportCardChoice[],
): AiImportMappingPreviewDto {
  const { preview, file } = converted;
  const followed: readonly ImportCardChoice[] = check.matching ? check.matching.choices : choices;
  const undone = new Set<string>();
  for (const choice of followed) {
    if (choice.kind !== 'unmatch') continue;
    undone.add(choice.column);
    // A match listed under its column whose value another column of the file holds: that column made it.
    for (const source of AI_IMPORT_MATCH_SOURCE_COLUMNS[key]?.[choice.column] ?? []) {
      const index = file.columns.findIndex((column) => column.column === source);
      const value = cellKey(source, choice.value);
      if (index >= 0 && file.rows.some((row) => typeof row[index] === 'string' && cellKey(source, row[index] as string) === value)) undone.add(source);
    }
  }
  if (undone.size === 0) return preview;
  return { ...preview, columns: preview.columns.map((column) => (undone.has(column.column) && column.note ? { ...column, note: null } : column)) };
}

/**
 * The columns of the file a match of another column may take its value from, by import and by the
 * column the match is listed under (lot I6a of 26.12.1): an application's supplier found by its
 * publisher (`origin: 'editor'`). Every other match is listed under the column whose cell it reads.
 */
export const AI_IMPORT_MATCH_SOURCE_COLUMNS: Readonly<Partial<Record<AiImportKey, Readonly<Record<string, readonly string[]>>>>> = {
  applications: { supplier_name: ['editor'] },
};

/** The names in the e-mail columns the card says hold names, by row of the built file (its header is row 1). */
function namesInEmailColumns({ preview, file }: AiImportMappingResult): NamesInEmailColumns {
  return new Map(file.columns.flatMap(({ column }, index) => (preview.read_errors[column] !== 'names-not-emails' ? [] : [[
    column,
    new Map(file.rows.flatMap((row, at): Array<[number, string]> => {
      const cell = row[index];
      return typeof cell !== 'string' && isPersonName(cell.unread) ? [[at + 2, cell.unread]] : [];
    })),
  ] as const])));
}

/** The columns whose cell holds several names, separated by commas, each one matched on its own. */
const NAME_LIST_COLUMNS: Partial<Record<AiImportKey, readonly string[]>> = { assets: ['cluster'] };

/**
 * The first rows after the check: a sample cell whose column and value the check matched shows that
 * match's target, the name the screens use (a type's label, a record's name), so the card's two
 * tables name the same value. The file built for the import keeps the code (`writeMatches`). A match
 * the person refused or undid is absent from the list, and the cell keeps the file's word. In a cell
 * of several names (`listColumns`), each name is shown on its own, as `writeMatches` writes the file.
 */
function sampleShowsMatches(
  preview: AiImportMappingPreviewDto,
  matches: readonly { column: string; value: string; target: string }[],
  listColumns: readonly string[],
): AiImportMappingPreviewDto {
  if (matches.length === 0 || preview.sample.rows.length === 0) return preview;
  const byKey = new Map(matches.map((match) => [cellKey(match.column, match.value), match.target]));
  let changed = false;
  const rows = preview.sample.rows.map((row) => {
    const next = row.slice();
    preview.sample.columns.forEach((column, index) => {
      const cell = next[index];
      if (!cell) return;
      const whole = byKey.get(cellKey(column, cell));
      if (whole !== undefined) {
        if (whole !== cell) {
          next[index] = whole;
          changed = true;
        }
        return;
      }
      if (!listColumns.includes(column) || !cell.includes(',')) return;
      const names = cell.split(',').map((name) => name.trim()).filter((name) => name !== '');
      if (!names.some((name) => byKey.has(cellKey(column, name)))) return;
      const rewritten = names.map((name) => byKey.get(cellKey(column, name)) ?? name).join(', ');
      if (rewritten !== cell) {
        next[index] = rewritten;
        changed = true;
      }
    });
    return next;
  });
  return changed ? { ...preview, sample: { ...preview.sample, rows } } : preview;
}

/**
 * Writes the matched values in the file, for the list's own import, which reads no proposal of Kad
 * (lot I3 of 26.11.9): each cell of a matched column whose value the check matched holds the existing
 * value it stands for (the code of a fixed list's entry, as the rows the column reads: a servers'
 * type, pass D of Q1); in a cell of several names (`listColumns`), each name. The matches' `value` is
 * the file's cell, case aside. The check lists every proposal of Kad it took (`listedMatchEntries`):
 * none is lost.
 */
function writeMatches(file: AiImportMappingResult['file'], matches: readonly BudgetFileMatch[], listColumns: readonly string[]): void {
  if (matches.length === 0) return;
  const byKey = new Map(matches.map((match) => [cellKey(match.column, match.value), match.code ?? match.target]));
  file.columns.forEach((column, index) => {
    const several = listColumns.includes(column.column);
    for (const row of file.rows) {
      const cell = row[index];
      if (typeof cell !== 'string' || cell === '') continue;
      const target = byKey.get(cellKey(column.column, cell));
      if (target !== undefined) row[index] = target;
      else if (several && cell.includes(',')) {
        row[index] = cell.split(',').map((name) => name.trim()).filter((name) => name !== '')
          .map((name) => byKey.get(cellKey(column.column, name)) ?? name).join(', ');
      }
    }
  });
  delete file.proposals;
}
