import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Checkbox,
  FormControlLabel,
  InputAdornment,
  Link,
  MenuItem,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';
import type { CellStyle, ICellRendererParams, RowClassParams, RowStyle } from 'ag-grid-community';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import ReportExportButton from '../../components/reports/ReportExportButton';
import { forgetAllAllocations } from '../../components/finance/allocationsCache';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { OperationPanel } from '../../components/settings/OperationPanel';
import OperationEffectFilters, { ALL_EFFECTS, shownEffect } from '../../components/settings/OperationEffectFilters';
import { previewFailure, type PreviewFailure } from '../../components/settings/operationPreviewFailure';
import OperationGrid, { type OperationColumn, type OperationColumnDef } from '../../components/settings/OperationGrid';
import { OPERATION_NOTE_FONT_SIZE } from '../../components/settings/operationGridSizes';
import { useBudgetColumns } from '../../hooks/useBudgetColumns';
import { useFreezeState } from '../../hooks/useFreezeState';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import useLastDefined from '../../hooks/useLastDefined';
import FormattedNumberField from '../../components/inputs/FormattedNumberField';
import { decimalMark } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { AllocationRuleResolution, fetchAllocationRule } from '../../services/allocationRules';
import { allocationMethodLabel } from '../../utils/allocationLabels';
import {
  AllocationsPart,
  AmountsPart,
  BudgetColumn,
  CalendarIssue,
  copyBudget,
  CopyBudgetOperation,
  CopyBudgetResponse,
} from '../../services/budgetOperations';
import { drawerMenuItemSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { operationLinesRequest, readOperationLines } from '../reports/reportAggregates';
import { SUMMARY_QUERY_KEY, useBudgetAggregate } from '../reports/useBudgetAggregate';
import { useReportScope } from '../reports/useReportScope';
import ItemScopeTabs, { SCOPE_NATURES } from './ItemScopeTabs';
import OperationLineCell from './OperationLineCell';
import { formatOperationAmount } from './operationAmount';
import { currencyFooter, linesCurrency, withLineCurrency } from './currencyTotals';
import {
  copyAfterValue, copyAllocationsStatus, copyAmountsStatus, copyBudgetRows, type CopyRow, type CopyStatus, type CopyStatusContext,
} from './copyBudgetRows';

/**
 * One budget line of the table: what the aggregate reads, and what the copy answered for it
 * (`copyBudgetRows.ts`). A total at the grid's foot is a row too, with the total after the copy.
 */
type Row = CopyRow<AmountsPart, AllocationsPart> & { total?: boolean; afterTotal?: number | null };

/** The copy's answer, for a preview or once done. */
type Outcome = { mode: 'preview' | 'done'; response: CopyBudgetResponse };

type Tone = 'copy' | 'skip' | 'error';
/** A status: its sentence (`text`), and the words the grid shows on one line (`short`). */
type Status = { text: string; short: string; tone: Tone };

/** What the copy does to a line: writes it, writes over what it holds, leaves it, or cannot copy it. */
type Effect = 'copy' | 'replace' | 'skip' | 'error';
const EFFECTS: Effect[] = ['copy', 'replace', 'skip', 'error'];

/** The copy writes the line's amounts. */
const amountsWritten = (row: Row) => !!row.amounts && !row.amounts.skipped && row.answered;
/**
 * The copy writes the line's amounts over amounts it already holds ("Overwrite existing data"), as the
 * server judges them: months that add up to zero hold amounts too.
 */
const amountsReplaced = (row: Row) => amountsWritten(row) && row.amounts!.destinationHasAmounts;

/** A line's effect, from the statuses of its two parts. */
function effectOf(row: Row, context: CopyStatusContext): Effect {
  const amounts = copyAmountsStatus(row, context);
  const allocations = copyAllocationsStatus(row, context);
  if (allocations?.tone === 'error') return 'error';
  if (amounts?.tone !== 'copy' && allocations?.tone !== 'copy') return 'skip';
  if (amountsReplaced(row) || allocations?.key === 'replaces' || allocations?.key === 'replaced') return 'replace';
  return 'copy';
}

const noteSx = { fontSize: OPERATION_NOTE_FONT_SIZE, color: 'kanap.text.tertiary', flexShrink: 0 } as const;

/**
 * The full grid's columns take their widths from the texts they show (`OperationGrid`): the line, its
 * type, the amounts and the statuses on one line, a method on two at most, the three methods at one width.
 */
const amountColumn = { type: 'rightAligned', fit: { kind: 'amount' } } as const;
const statusFit = { kind: 'text', strong: true } as const;
const methodFit = { kind: 'text' } as const;

/** A status cell, rendered so the grid offers its tooltip whatever its length. */
const StatusCell = (params: ICellRendererParams<Row>) => <>{params.value ?? ''}</>;

/** A calendar change the copy needs confirmed: a replacement calendar, or none. */
export const needsCalendarConfirmation = (issues: CalendarIssue[] | undefined) => !!issues?.some((issue) => issue.kind !== 'disabled');

/**
 * The server refused the copy with a 4xx answer: its transaction rolled back and nothing was written.
 * Without such an answer (no answer in time, a network error, a 5xx) the copy may have been saved: its
 * result is unknown.
 */
export function copyRefusedByServer(error: unknown): boolean {
  const status = (error as { response?: { status?: unknown } } | null)?.response?.status;
  return typeof status === 'number' && status >= 400 && status < 500;
}

/** What the copy says about a line's amounts besides its status: prorated to its dates, or a calendar change on its lines. */
function LineNotes({ part, year }: { part?: AmountsPart; year: number }) {
  const { t } = useTranslation(['ops']);
  if (!part || part.skipped) return null;
  // A line without a description is named by its place, in the user's language.
  const lineName = (issue: CalendarIssue) => (issue.line === `Line ${issue.lineNumber}`
    ? t('operations.copyBudget.lineNumber', { n: issue.lineNumber })
    : issue.line);
  return (
    <>
      {part.prorated && (
        <Tooltip title={t('operations.copyBudget.proratedHelp', { year })}>
          <Box component="span" sx={noteSx}>{t('operations.copyBudget.prorated')}</Box>
        </Tooltip>
      )}
      {part.calendarIssues.length > 0 && (
        <Tooltip
          title={(
            <Box component="span" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
              {part.calendarIssues.map((issue) => (
                <span key={`${issue.lineNumber}-${issue.kind}`}>
                  {t(`operations.copyBudget.calendarIssue.${issue.kind}`, {
                    line: lineName(issue), calendar: issue.calendar, fallback: issue.fallback, year,
                  })}
                </span>
              ))}
            </Box>
          )}
        >
          <Box component="span" sx={noteSx}>{t('operations.copyBudget.calendarNote')}</Box>
        </Tooltip>
      )}
    </>
  );
}

/**
 * "Copy budget columns" of Budget administration: the amounts of a column (to another year or column, with a
 * percentage), the allocations (to another year), or both, for all lines, OPEX or CAPEX. The preview runs
 * by itself on each change of the options and shows both parts on every line, then one copy writes them
 * (`POST /budget-lines/budget-operations/copy`).
 */
export default function CopyBudgetPage() {
  const { t } = useTranslation(['ops', 'common']);
  const theme = useTheme();
  const locale = useLocale();
  // The application language decides the decimal mark, not the browser.
  const separator = decimalMark(locale);
  const queryClient = useQueryClient();
  const [searchParams] = useSearchParams();

  // Shown columns only; both sides default to the default column.
  const budgetColumns = useBudgetColumns();
  const columnOptions: { value: BudgetColumn; label: string }[] = budgetColumns.shown.map((c) => ({ value: c.key, label: c.label }));
  const usableColumn = (picked: BudgetColumn | null): BudgetColumn => (
    picked && budgetColumns.shown.some((c) => c.key === picked) ? picked : budgetColumns.defaultColumn.key
  );
  const Y = new Date().getFullYear();
  const years = Array.from({ length: 7 }, (_, i) => Y - 1 + i);

  // The line type is in the address (`?scope=`, replaced): a link or a reload opens on it.
  const [scope, setScope] = useReportScope('all');
  const [sourceYear, setSourceYear] = useState<number>(Y);
  const [destinationYear, setDestinationYear] = useState<number>(Y + 1);
  // The former allocation copy opens this page with the amounts unticked (`?amounts=0`).
  const [copyAmounts, setCopyAmounts] = useState<boolean>(searchParams.get('amounts') !== '0');
  const [allocationsWanted, setAllocationsWanted] = useState<boolean>(true);
  const [pickedSource, setSourceColumn] = useState<BudgetColumn | null>(null);
  const [pickedDestination, setDestinationColumn] = useState<BudgetColumn | null>(null);
  const sourceColumn = usableColumn(pickedSource);
  const destinationColumn = usableColumn(pickedDestination);
  // Point-decimal text ("" when empty or zero). The field shows the language's
  // decimal mark; blur drops a lone zero and a leading zero ("03" -> "3").
  const [percentageInput, setPercentageInput] = useState('');
  const typedPercentage = parseFloat(percentageInput) || 0;
  // The preview waits for a short pause in the typing.
  const percentageIncrease = useDebouncedValue(typedPercentage, 300);
  const percentagePending = percentageIncrease !== typedPercentage;
  const [overwrite, setOverwrite] = useState<boolean>(false);
  // The answer and the options it answers, with the try (`answerKey`, below).
  const [answer, setAnswer] = useState<(Outcome & { key: string }) | null>(null);
  // The copy runs: the options are held.
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  // The budget read again by the page itself, after its own operation: no image is complete meanwhile, so
  // lines read before the operation never go with an answer that follows it. A read of the background (the
  // cache's own) changes nothing to the wait.
  const [rereading, setRereading] = useState(false);
  // The preview runs by itself; a failed one is said in place of the summary, with a retry (`attempt`).
  // The failure belongs to the options and the try it ran with (`answerKey`, below).
  const [failedPreview, setPreviewError] = useState<{ key: string; failure: PreviewFailure } | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Lines whose calendar has no days for the destination year: the user confirms the change after the preview.
  const [acceptCalendarChanges, setAcceptCalendarChanges] = useState<boolean>(false);
  // Beside the Copy pill: a refusal, a result unknown, or a copy whose table is gone; with the options on screen then.
  const [runResult, setRunResult] = useState<{ key: string; ok: boolean; message: string } | null>(null);

  // Allocations belong to a year: offered only between two years, ticked by default there.
  const yearsDiffer = sourceYear !== destinationYear;
  const copyAllocations = yearsDiffer && allocationsWanted;
  const hasPart = copyAmounts || copyAllocations;
  const pickYears = (source: number, destination: number) => {
    setSourceYear(source);
    setDestinationYear(destination);
    if (source === destination) setAllocationsWanted(true);
  };

  const natures = SCOPE_NATURES[scope];
  const { data: freezeData, isLoading: freezeLoading, isError: freezeFailed } = useFreezeState(destinationYear);
  const freezeKey = budgetColumns.get(destinationColumn).freezeKey;
  const frozenNatures = copyAmounts ? natures.filter((nature) => freezeData?.summary?.scopes[nature][freezeKey]?.frozen) : [];

  // Every line of the window from the earlier year, with both amounts in the line's own currency, from one server aggregate.
  // Its currency comes last among the keys: the totals add the amounts of one currency only.
  const request = useMemo(() => {
    const base = operationLinesRequest(
      scope,
      [sourceYear, destinationYear],
      copyAmounts
        ? [{ id: 'source', year: sourceYear, metric: sourceColumn }, { id: 'destination', year: destinationYear, metric: destinationColumn }]
        : [],
    );
    return withLineCurrency(base);
  }, [scope, sourceYear, destinationYear, copyAmounts, sourceColumn, destinationColumn]);
  const linesQuery = useBudgetAggregate(scope, request);
  // Not read yet for these options: loading, or waiting for the network (a paused query is pending, not loading).
  const { data: lines } = linesQuery;
  // Lines not read: none is shown (the former ones would be taken for these), nothing can be copied.
  const linesFailed = linesQuery.isError;
  // While other lines are read, the former ones stay on screen under "Calculating…", and only then.
  // The lines keep the options they were read for: the grid's columns name them, and change with the lines.
  // The allocations need no read of their own: ticked or not, the lines on screen follow at once.
  const chosen = useMemo(
    () => ({ scope, sourceYear, destinationYear, copyAmounts, copyAllocations, sourceColumn, destinationColumn }),
    [scope, sourceYear, destinationYear, copyAmounts, copyAllocations, sourceColumn, destinationColumn],
  );
  const read = useMemo(
    () => (lines ? { lines: readOperationLines(lines, chosen.scope), currencyOf: linesCurrency(lines), options: chosen } : undefined),
    [lines, chosen],
  );

  // Lines left on the default allocation follow the default of their own year, which the copy does not
  // carry over: the preview says when the two years differ.
  const ruleQuery = (year: number) => ({ queryKey: ['allocation-rule', year], queryFn: () => fetchAllocationRule(year), staleTime: 60_000, retry: false, enabled: copyAllocations });
  const { data: sourceRule } = useQuery(ruleQuery(sourceYear));
  const { data: destinationRule } = useQuery(ruleQuery(destinationYear));
  const ruleLabel = useCallback((rule: AllocationRuleResolution | undefined): string => {
    if (!rule) return '';
    if (rule.mode === 'manual_company') return t('operations.copyBudget.defaultManualLabel', { count: rule.company_ids?.length ?? 0 });
    return t(`opex.allocations.${rule.method === 'it_users' ? 'itUsers' : rule.method}`);
  }, [t]);

  // An answer belongs to the parameters it ran with: any change drops it, and one that arrives after a change is ignored.
  const paramsKey = JSON.stringify([scope, sourceYear, destinationYear, copyAmounts, sourceColumn, destinationColumn, percentageIncrease, copyAllocations, overwrite]);
  const paramsKeyRef = useRef(paramsKey);
  paramsKeyRef.current = paramsKey;
  // The answer the options call for: a new try (a failed preview, a copy whose result is unknown) calls for another.
  const answerKey = `${attempt}:${paramsKey}`;
  const previewError = failedPreview?.key === answerKey ? failedPreview.failure : null;
  const shownRunResult = runResult?.key === paramsKey ? { ok: runResult.ok, message: runResult.message } : null;
  // A complete image of the grid: the lines of the options chosen and the copy's answer on them. One that
  // comes first waits for the other, and neither counts while the page reads the budget again after a copy.
  const complete = useMemo(
    () => (read && !rereading && answer?.key === answerKey ? { key: answerKey, read, answer: answer as Outcome } : undefined),
    [read, rereading, answer, answerKey],
  );
  // The grid shows the last complete image, whole (lines, values, statuses, titles and filters), what a copy
  // did included, until the next one is complete. A failure lets it go: the former lines would be taken for
  // these.
  const failed = linesFailed || !!previewError;
  const image = useLastDefined(complete, failed);
  // The image is that of the options chosen.
  const current = !!image && image.key === answerKey;
  // The effect whose lines the grid shows, and the image it was last chosen or kept on.
  const [pickedEffect, setPickedEffect] = useState<{ image: unknown; id: string } | null>(null);
  // The parameters of the copy shown in the grid: no preview runs for them until an option changes.
  const doneKeyRef = useRef<string | null>(null);
  useEffect(() => {
    setAcceptCalendarChanges(false);
    doneKeyRef.current = null;
  }, [paramsKey]);

  const loadFailed = !!budgetColumns.error || (freezeFailed && !freezeData);
  const blockedByFreeze = copyAmounts && (freezeLoading || frozenNatures.length > 0);
  // Options the server refuses, judged here as it does (`budget-column-operations.ts`): nothing is sent. The
  // percentage is judged once its pause is over, and nothing is sent during the pause.
  let optionsRefused: string | null = null;
  if (copyAmounts && sourceYear === destinationYear && sourceColumn === destinationColumn) optionsRefused = t('operations.copyBudget.sameColumn');
  else if (copyAmounts && !percentagePending && percentageIncrease <= -100) optionsRefused = t('operations.copyBudget.percentageTooLow');
  // The page waits when the image on screen is not that of the options chosen while those can be answered,
  // and during the pause in the typing of the percentage. Computed in the render from the options and the
  // answers, so the first drawing after any change already waits.
  const answerable = hasPart && !loadFailed && !failed && frozenNatures.length === 0 && !optionsRefused;
  const waiting = answerable && (percentagePending || !current);
  // The answer on screen, and the lines it answers: the image while it is current or the page waits for the
  // next one, else none. Options no copy can answer (refused, frozen) show their own lines, read, without
  // an answer.
  const kept = image && (current || waiting) ? image : undefined;
  const outcome: Outcome | null = kept?.answer ?? null;
  const shownRead = kept?.read ?? (answerable || failed ? undefined : read);
  // The options of the lines on screen: the grid's titles and statuses name them. With none, those chosen.
  const linesFor = shownRead?.options ?? chosen;
  const windowLines = useMemo(() => shownRead?.lines ?? [], [shownRead]);
  const currencyOf = useMemo(() => shownRead?.currencyOf ?? new Map<string, string>(), [shownRead]);
  const effect = kept && pickedEffect ? pickedEffect.id : ALL_EFFECTS;

  // The window's lines joined with the copy's answer, by the rule the API's export runs too.
  const done = outcome?.mode === 'done';
  // Once copied, the budget read again already holds the copied amounts: "Current" shows what the copy
  // replaced, as it answered it, until an option changes.
  // A preview that failed shows no line either.
  const rows = useMemo<Row[]>(() => copyBudgetRows(windowLines, outcome?.response.results).map((row) => (
    done && row.answered && row.amounts ? { ...row, destinationValue: row.amounts.currentDestinationValue } : row
  )), [windowLines, outcome, done]);

  // The statuses name the years of the lines on screen.
  const context = useMemo<CopyStatusContext>(
    () => ({ done, sourceYear: linesFor.sourceYear, destinationYear: linesFor.destinationYear }),
    [done, linesFor],
  );
  // A status of `copyBudgetRows.ts` in words: `year`, the method's name and the error fill the message.
  // The grid says the reason of a line left aside in a few words; the sentence stays in its tooltip.
  const statusText = useCallback((status: CopyStatus | null): Status | null => {
    if (!status) return null;
    const options: Record<string, unknown> = {};
    if (status.year !== undefined) options.year = status.year;
    if (status.method !== undefined) options.method = allocationMethodLabel(t, status.method);
    if (status.message !== undefined) options.message = status.message;
    const words = (key: string) => (Object.keys(options).length > 0 ? t(key, options) : t(key));
    return {
      text: words(`operations.copyBudget.status.${status.key}`),
      short: words(`operations.copyBudget.gridStatus.${status.key}`),
      tone: status.tone,
    };
  }, [t]);
  const amountsStatus = useCallback((row: Row | undefined): Status | null => {
    if (!outcome || !row || row.total) return null;
    // Amounts written over the destination's own: the line says it replaces them.
    if (amountsReplaced(row)) {
      const replaced = t(`operations.copyBudget.gridStatus.${done ? 'replaced' : 'replaces'}`);
      return { text: replaced, short: replaced, tone: 'copy' };
    }
    return statusText(copyAmountsStatus(row, context));
  }, [outcome, done, context, statusText, t]);
  const allocationsStatus = useCallback((row: Row | undefined): Status | null => (
    outcome && row && !row.total ? statusText(copyAllocationsStatus(row, context)) : null
  ), [outcome, context, statusText]);

  const toneStyle = useCallback((status: Status | null): CellStyle => {
    if (status?.tone === 'error') return { color: theme.palette.kanap.danger, fontWeight: 500 };
    if (status?.tone === 'skip') return { color: theme.palette.kanap.text.tertiary, fontWeight: 400 };
    return { color: 'inherit', fontWeight: 500 };
  }, [theme]);

  const stats = useMemo(() => {
    const answered = rows.filter((row) => row.answered);
    const allocationsWritten = answered.filter((row) => row.allocations?.action === 'copy');
    return {
      totalLines: rows.length,
      answeredLines: answered.length,
      amountsToCopy: rows.filter(amountsWritten).length,
      // Lines whose destination amounts the copy replaces ("Overwrite existing data").
      amountsReplaced: rows.filter(amountsReplaced).length,
      allocationsToCopy: allocationsWritten.length,
      // An allocation that takes the place of another method.
      allocationsReplaced: allocationsWritten.filter((row) => copyAllocationsStatus(row, context)?.key === 'replaces').length,
      onDefault: answered.filter((row) => row.allocations?.sourceMethod === 'default').length,
      allocationErrors: answered.filter((row) => row.allocations?.action === 'error').length,
      // Lines the copy writes whose lines change calendar or cannot be recalculated.
      calendarChanges: answered.filter((row) => row.amounts && !row.amounts.skipped && needsCalendarConfirmation(row.amounts.calendarIssues)).length,
      // Lines left as they are because the destination already holds their amount: the option that
      // writes over them is "Overwrite existing data".
      heldAmounts: answered.filter((row) => row.amounts?.skip === 'destination_filled').length,
    };
  }, [rows, context]);

  // The lines by effect, once the copy has answered; the filter keeps one effect, the totals follow it.
  const counts = useMemo(() => {
    const byEffect: Record<Effect, number> = { copy: 0, replace: 0, skip: 0, error: 0 };
    if (outcome) for (const row of rows) byEffect[effectOf(row, context)] += 1;
    return byEffect;
  }, [rows, outcome, context]);
  const effects = useMemo(() => EFFECTS.map((id) => ({
    id,
    label: t(`operations.copyBudget.effects.${done && (id === 'copy' || id === 'replace') ? `${id}Done` : id}`),
    count: counts[id],
  })), [counts, done, t]);
  // The filters count the lines of the image on screen; inactive while the page waits.
  const activeEffect = shownEffect(effect, effects);
  // The effect chosen stays chosen from one image to the next while the new image has its lines; else it goes,
  // and the grid shows every line.
  if (pickedEffect && kept && pickedEffect.image !== kept) setPickedEffect(activeEffect === pickedEffect.id ? { image: kept, id: pickedEffect.id } : null);
  const shownRows = useMemo(
    () => (activeEffect === ALL_EFFECTS ? rows : rows.filter((row) => effectOf(row, context) === activeEffect)),
    [rows, activeEffect, context],
  );
  const footer = useMemo<Row[]>(() => (linesFor.copyAmounts
    ? currencyFooter(shownRows, currencyOf, {
      sourceValue: (row) => row.sourceValue,
      destinationValue: (row) => row.destinationValue,
      afterValue: copyAfterValue,
    }).map(({ currency, values }) => ({
      id: `total-${currency}`,
      itemNumber: null,
      nature: null,
      name: t('operations.footerTotal', { currency }),
      sourceValue: values.sourceValue,
      destinationValue: values.destinationValue,
      answered: false,
      total: true,
      afterTotal: outcome ? values.afterValue : null,
    }))
    : []), [linesFor, shownRows, currencyOf, outcome, t]);
  // A line the copy leaves as it is reads in grey.
  const rowStyle = useMemo(() => (params: RowClassParams): RowStyle | undefined => {
    const row = params.data as Row | undefined;
    return outcome && row && !row.total && effectOf(row, context) === 'skip' ? { color: theme.palette.kanap.text.tertiary } : undefined;
  }, [outcome, context, theme]);

  const defaultBasisChanged = copyAllocations && !!sourceRule && !!destinationRule
    && (sourceRule.mode !== destinationRule.mode || sourceRule.method !== destinationRule.method);

  const operation = (dryRun: boolean): CopyBudgetOperation => ({
    scope,
    sourceYear,
    destinationYear,
    amounts: copyAmounts
      ? { sourceColumn, destinationColumn, percentageIncrease, ...(dryRun ? {} : { acceptCalendarChanges }) }
      : null,
    allocations: copyAllocations,
    overwrite,
    dryRun,
  });

  /**
   * The copy's summary: lines, then what each part did, then the allocation errors. The copy answers the
   * lines valid in the destination year; `leftOut` counts the table's other lines, so the count matches the table.
   */
  const summaryText = (response: CopyBudgetResponse, leftOut = 0) => {
    const counts = response.summary;
    const part = (name: 'amounts' | 'allocations') => (counts[name]
      ? t(`operations.copyBudget.summary.${name}Done`, { processed: counts[name]!.processed, skipped: counts[name]!.skipped })
      : null);
    const errors = response.results.filter((line) => line.allocations?.action === 'error').length;
    return [
      t('operations.copyBudget.summary.done', { count: counts.lines + leftOut }),
      leftOut > 0 ? t('operations.copyBudget.summary.leftOut', { count: leftOut, year: destinationYear }) : null,
      part('amounts'),
      part('allocations'),
      errors > 0 ? t('operations.copyBudget.summary.errors', { count: errors }) : null,
      counts.toCheck?.rows ? t('common:bulkEdit.toCheck', { count: counts.toCheck.rows }) : null,
    ].filter(Boolean).join(' ');
  };

  // The grid shows the preview of the options on screen, on their lines: Copy and the export follow it.
  const previewShown = outcome?.mode === 'preview' && current && !waiting && !blockedByFreeze && !optionsRefused;
  const canPreview = hasPart && budgetColumns.ready && !loadFailed && !linesFailed && !blockedByFreeze && !optionsRefused && !percentagePending;

  // The preview runs once the options are complete, and again on each change; an answer that comes after a change is dropped.
  useEffect(() => {
    if (!canPreview || doneKeyRef.current === answerKey) return undefined;
    let live = true;
    const sentFor = answerKey;
    copyBudget(operation(true))
      .then((response) => { if (live) setAnswer({ mode: 'preview', response, key: sentFor }); })
      .catch((error: unknown) => {
        console.error('Copy preview failed:', error);
        if (live) {
          setPreviewError({
            key: sentFor,
            failure: previewFailure(error, t, { fallback: t('operations.copyBudget.previewFailed'), refused: t('operations.previewRefused') }),
          });
        }
      });
    return () => { live = false; };
    // The parameters and the try are all in `answerKey`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [answerKey, canPreview]);

  // The lines' Allocations tabs and every list and report of the budget read again.
  const refreshBudget = async () => {
    forgetAllAllocations(queryClient);
    await Promise.all(Object.values(SUMMARY_QUERY_KEY).map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  };

  const handleCopy = async () => {
    const runKey = paramsKey;
    const runAnswer = answerKey;
    setIsProcessing(true);
    setRunResult(null);
    try {
      const response = await copyBudget(operation(false));
      setRereading(true);
      await refreshBudget();
      setAcceptCalendarChanges(false);
      if (paramsKeyRef.current !== runKey) {
        // The parameters changed meanwhile: the table would show this copy under other headers. Say it is done, without it.
        setRunResult({ key: paramsKeyRef.current, ok: true, message: summaryText(response) });
        return;
      }
      // The grid shows what the copy did until an option changes.
      doneKeyRef.current = runAnswer;
      setPickedEffect(null);
      setAnswer({ mode: 'done', response, key: runAnswer });
    } catch (error) {
      console.error('Copy failed:', error);
      if (copyRefusedByServer(error)) {
        // A frozen column or another operation running (409): the server's refusal; the preview stays.
        setRunResult({ key: runKey, ok: false, message: getApiErrorMessage(error, t, t('operations.copyBudget.copyFailed')) });
        return;
      }
      // Maybe saved: the preview on screen no longer says what a copy would do. The page waits for a new
      // one (another try) and the budget is read again.
      setAnswer(null);
      setAttempt((n) => n + 1);
      setRereading(true);
      await refreshBudget();
      setRunResult({ key: runKey, ok: false, message: t('operations.copyBudget.copyUnknown') });
    } finally {
      // With the answer that follows the copy, in the same drawing.
      setRereading(false);
      setIsProcessing(false);
    }
  };

  const columnName = (value: BudgetColumn) => budgetColumns.label(value);
  // The line and its type, then a group per part: its title names the part, so the column titles under it
  // keep only what tells them apart.
  const columns = useMemo<OperationColumnDef<Row>[]>(() => {
    // Titled by the options of the lines shown: while others are read, the former lines keep their titles.
    const { scope, sourceYear, destinationYear, copyAmounts, copyAllocations, sourceColumn, destinationColumn } = linesFor;
    // The notes after a line's name (`LineNotes`), measured with it.
    const lineNotes = (part: AmountsPart | undefined): string[] => (!outcome || !part || part.skipped ? [] : [
      ...(part.prorated ? [t('operations.copyBudget.prorated')] : []),
      ...(part.calendarIssues.length > 0 ? [t('operations.copyBudget.calendarNote')] : []),
    ]);
    // A status in its word on one line; its sentence in a tooltip when the word says less.
    const statusColumn = (colId: string, status: (row: Row | undefined) => Status | null): OperationColumn<Row> => ({
      colId,
      headerName: t('operations.copyBudget.grid.status'),
      fit: statusFit,
      valueGetter: (p) => status(p.data)?.short ?? '',
      cellRenderer: StatusCell,
      tooltipValueGetter: (p) => {
        const shown = status(p.data);
        return shown && shown.text !== shown.short ? shown.text : undefined;
      },
      cellStyle: (p) => toneStyle(status(p.data)),
    });
    const defs: OperationColumnDef<Row>[] = [
      {
        field: 'name',
        headerName: t('operations.copyBudget.line'),
        fit: { kind: 'name', notes: (row) => lineNotes(row.amounts) },
        cellRenderer: (params: any) => (
          <OperationLineCell {...params} notes={outcome && !params.data?.total ? <LineNotes part={params.data?.amounts} year={destinationYear} /> : undefined} />
        ),
      },
    ];
    if (scope === 'all') {
      defs.push({
        field: 'nature',
        // One word, as on the list of budget lines: two lines and the sort arrow would take the name's room.
        headerName: t('budget.type'),
        fit: { kind: 'text' },
        valueFormatter: (p) => (p.value ? t(`operations.scope.${p.value}`) : ''),
        cellStyle: { color: theme.palette.kanap.text.secondary },
      });
    }
    if (copyAmounts) {
      const amounts: OperationColumn<Row>[] = [
        {
          field: 'sourceValue',
          headerName: t('operations.copyBudget.grid.source'),
          ...amountColumn,
          // The first sort lives on the column: a grid `initialState` would not follow the columns' widths.
          initialSort: 'desc',
          valueFormatter: (p) => formatOperationAmount(p.value, locale),
        },
        {
          field: 'destinationValue',
          headerName: t('operations.copyBudget.grid.current'),
          ...amountColumn,
          valueFormatter: (p) => formatOperationAmount(p.value, locale),
        },
      ];
      amounts.push(
        {
          colId: 'afterValue',
          headerName: t('operations.copyBudget.grid.after'),
          ...amountColumn,
          fit: { kind: 'amount', strong: true },
          // Empty until the copy answers.
          valueGetter: (p) => {
            if (!p.data) return null;
            if (p.data.total) return p.data.afterTotal ?? null;
            return outcome ? copyAfterValue(p.data) : null;
          },
          valueFormatter: (p) => (p.value == null ? '' : formatOperationAmount(p.value, locale)),
          // A value the copy changes stands out.
          cellStyle: (p) => ({ fontWeight: p.data && !p.data.total && outcome && copyAfterValue(p.data) !== p.data.destinationValue ? 500 : 400 }),
        },
        statusColumn('amountsStatus', amountsStatus),
      );
      // The group's title names the columns and the years; one column named once when both are the same.
      const amountsTitle = sourceColumn === destinationColumn
        ? t('operations.copyBudget.grid.amountsSameColumn', { column: columnName(sourceColumn), sourceYear, destinationYear })
        : t('operations.copyBudget.grid.amountsOtherColumn', {
          sourceColumn: columnName(sourceColumn), sourceYear, destinationColumn: columnName(destinationColumn), destinationYear,
        });
      defs.push({ groupId: 'amounts', headerName: amountsTitle, children: amounts });
    }
    if (copyAllocations) {
      // A line the copy has not answered yet shows no method; a total, none.
      const method = (pick: (part: AllocationsPart) => string) => (row: Row | undefined) => {
        if (!row || row.total || !outcome) return '';
        return row.allocations ? pick(row.allocations) || '—' : '—';
      };
      defs.push({
        groupId: 'allocations',
        headerName: t('operations.copyBudget.grid.allocations', { sourceYear, destinationYear }),
        children: [
          {
            colId: 'allocationSource',
            headerName: t('operations.copyBudget.grid.source'),
            fit: methodFit,
            valueGetter: (p) => method((part) => allocationMethodLabel(t, part.sourceMethod))(p.data),
          },
          {
            colId: 'allocationCurrent',
            headerName: t('operations.copyBudget.grid.currentAllocation'),
            fit: methodFit,
            valueGetter: (p) => method((part) => allocationMethodLabel(t, part.destinationMethod))(p.data),
          },
          {
            colId: 'allocationAfter',
            headerName: t('operations.copyBudget.grid.after'),
            fit: methodFit,
            valueGetter: (p) => method((part) => allocationMethodLabel(t, part.resultMethod))(p.data),
          },
          statusColumn('allocationsStatus', allocationsStatus),
        ],
      });
    }
    return defs;
  }, [linesFor, outcome, budgetColumns, locale, theme, t, amountsStatus, allocationsStatus, toneStyle]);

  const checkboxLabelSx = { fontSize: 13 } as const;
  // Ticks and the switch sit in a box as tall as a field, so they line up with the selects of the bar.
  const controlRowSx = { display: 'flex', alignItems: 'center', gap: 2, height: 32 } as const;
  const controlLabelSx = { ml: -0.75, mr: 0, gap: 0.5 } as const;
  const controlSx = { p: 0.75 } as const;

  const yearSelect = (label: string, value: number, onChange: (next: number) => void) => (
    <ReportFilter label={label} width={120}>
      <TextField
        select
        size="small"
        value={value}
        disabled={isProcessing}
        onChange={(e) => onChange(parseInt(e.target.value, 10))}
        SelectProps={{ MenuProps: reportFilterMenuProps, SelectDisplayProps: { 'aria-label': label } as React.HTMLAttributes<HTMLDivElement> }}
        sx={reportFilterSelectSx}
      >
        {years.map((year) => (
          <MenuItem key={year} value={year} sx={drawerMenuItemSx}>{year}</MenuItem>
        ))}
      </TextField>
    </ReportFilter>
  );
  const columnSelect = (label: string, value: BudgetColumn, onChange: (next: BudgetColumn) => void) => (
    <ReportFilter label={label} width={170}>
      <TextField
        select
        size="small"
        value={value}
        disabled={isProcessing}
        onChange={(e) => onChange(e.target.value as BudgetColumn)}
        SelectProps={{ MenuProps: reportFilterMenuProps, SelectDisplayProps: { 'aria-label': label } as React.HTMLAttributes<HTMLDivElement> }}
        sx={reportFilterSelectSx}
      >
        {columnOptions.map((col) => (
          <MenuItem key={col.value} value={col.value} sx={drawerMenuItemSx}>{col.label}</MenuItem>
        ))}
      </TextField>
    </ReportFilter>
  );

  const frozenMessage = frozenNatures.length === 1 && scope === 'all'
    ? t('operations.copyBudget.frozenNatureError', { year: destinationYear, column: columnName(destinationColumn), nature: t(`operations.scope.${frozenNatures[0]}`) })
    : t('operations.copyBudget.frozenError', { year: destinationYear, column: columnName(destinationColumn) });

  const leftOut = stats.totalLines - stats.answeredLines;
  const ready = counts.copy + counts.replace;

  // Why Copy is off, in the order the cases are read on screen: the calendar changes nobody accepted,
  // then the allocation errors, then nothing left to copy. A case names the option or the box it needs by
  // its own label. With no preview on screen there is no reason to give: the page says what it waits for.
  const copyDisabledReason = !previewShown ? undefined
    : stats.calendarChanges > 0 && !acceptCalendarChanges
      ? t('operations.copyBudget.disabled.calendarChanges', { option: t('operations.copyBudget.acceptCalendarChanges') })
      : stats.allocationErrors > 0
        ? t('operations.copyBudget.disabled.allocationErrors', {
          count: stats.allocationErrors, option: t('operations.copyBudget.allocations'),
        })
        : ready === 0
          ? (stats.heldAmounts > 0
            ? t('operations.copyBudget.disabled.heldAmounts', { count: stats.heldAmounts, option: t('operations.copyBudget.overwrite') })
            : t('operations.copyBudget.bilan.nothing'))
          : undefined;

  // What the copy will do, in one sentence: the amounts and allocations written, those they replace, the lines left aside.
  const bilan = [
    copyAmounts && stats.amountsToCopy > 0
      ? t(`operations.copyBudget.bilan.${stats.amountsReplaced > 0 ? 'amountsReplacing' : 'amounts'}`, {
        count: stats.amountsToCopy, replaced: stats.amountsReplaced, column: columnName(destinationColumn), year: destinationYear,
      })
      : null,
    copyAllocations && stats.allocationsToCopy > 0
      ? t(`operations.copyBudget.bilan.${stats.allocationsReplaced > 0 ? 'allocationsReplacing' : 'allocations'}`, {
        count: stats.allocationsToCopy, replaced: stats.allocationsReplaced, year: destinationYear,
      })
      : null,
    counts.skip > 0 ? t('operations.copyBudget.bilan.notCopied', { count: counts.skip }) : null,
    // Lines left on the default allocation follow the default of their own year, which the copy does not carry over.
    stats.onDefault > 0 && defaultBasisChanged
      ? t('operations.copyBudget.defaultBasisWarning', {
        count: stats.onDefault, sourceYear, destinationYear, sourceLabel: ruleLabel(sourceRule), destinationLabel: ruleLabel(destinationRule),
      })
      : null,
    t('operations.copyBudget.confirmUndoWarning'),
  ].filter(Boolean).join(' ');

  let summary: React.ReactNode;
  if (!hasPart) summary = t('operations.copyBudget.chooseParts');
  // A load error says it at the top, a frozen column above.
  else if (loadFailed || blockedByFreeze) summary = '';
  else if (optionsRefused) summary = optionsRefused;
  else if (linesFailed) {
    summary = (
      <>
        {t('operations.linesLoadFailed')}
        {' '}
        <Link component="button" type="button" onClick={() => { void linesQuery.refetch(); }} sx={{ fontSize: 13, verticalAlign: 'baseline' }}>
          {t('common:buttons.retry')}
        </Link>
      </>
    );
  } else if (previewError) {
    summary = (
      <>
        {previewError.message}
        {previewError.retry && (
          <>
            {' '}
            <Link component="button" type="button" onClick={() => setAttempt((n) => n + 1)} sx={{ fontSize: 13, verticalAlign: 'baseline' }}>
              {t('common:buttons.retry')}
            </Link>
          </>
        )}
      </>
    );
  // The wait is said here, in place of the sentence, and once to a screen reader (the line is live).
  } else if (waiting) summary = t('operations.calculating');
  else if (!outcome) summary = '';
  // Once copied, the result under the summary says what the copy did.
  else if (done) summary = '';
  else if (ready === 0 && counts.error === 0) summary = t('operations.copyBudget.bilan.nothing');
  else summary = bilan;

  // The question asks with the verb and what is copied, then says the effect in numbers.
  const columnsNamed = {
    sourceColumn: columnName(sourceColumn), sourceYear, destinationColumn: columnName(destinationColumn), destinationYear,
  };
  let confirmTitle = t('operations.copyBudget.confirmTitleAllocations', { sourceYear, destinationYear });
  if (copyAmounts) {
    confirmTitle = copyAllocations
      ? t('operations.copyBudget.confirmTitleWithAllocations', columnsNamed)
      : t('operations.copyBudget.confirmTitle', columnsNamed);
  }
  const confirmMessage = (
    <Stack spacing={1}>
      {copyAmounts && <span>{t('operations.copyBudget.confirmAmounts', { count: stats.amountsToCopy })}</span>}
      {copyAllocations && <span>{t('operations.copyBudget.confirmAllocations', { count: stats.allocationsToCopy })}</span>}
      {copyAmounts && overwrite && stats.amountsReplaced > 0 && (
        <span>{t('operations.copyBudget.confirmReplaced', { count: stats.amountsReplaced })}</span>
      )}
      <span>{t('operations.copyBudget.confirmUndoWarning')}</span>
    </Stack>
  );

  // The copy's summary beside the pill once it ran; otherwise what the last run left there.
  // A result does not outlive a change of option.
  const result = done && current && outcome ? { ok: true, message: summaryText(outcome.response, leftOut) } : shownRunResult;

  // Drawn with the image they go with; their question is inactive while the page waits.
  const notices = (wait: boolean) => (
    <>
      {frozenNatures.length > 0 && <Alert severity="error">{frozenMessage}</Alert>}

      {outcome && !done && stats.allocationErrors > 0 && (
        <Alert severity="error">{t('operations.copyBudget.summary.errors', { count: stats.allocationErrors })}</Alert>
      )}

      {!done && stats.calendarChanges > 0 && (
        <Alert severity="warning">
          <Typography sx={{ fontSize: 13 }}>
            {t('operations.copyBudget.calendarAlert', { count: stats.calendarChanges, year: destinationYear })}
          </Typography>
          <FormControlLabel
            control={<Checkbox size="small" checked={acceptCalendarChanges} disabled={wait} onChange={(e) => setAcceptCalendarChanges(e.target.checked)} />}
            label={<Typography sx={{ fontSize: 13 }}>{t('operations.copyBudget.acceptCalendarChanges')}</Typography>}
            sx={{ mt: 0.5 }}
          />
        </Alert>
      )}
    </>
  );

  return (
    <SettingsPage
      title={t('operations.copyBudget.title')}
      error={loadFailed ? t('operations.copyBudget.loadError') : undefined}
      // Every line, under the panel and as wide as the content area, from the first load.
      wide={hasPart && !loadFailed && (
        <OperationGrid<Row>
          filters={(
            <OperationEffectFilters
              ariaLabel={t('operations.effects.label')}
              allLabel={t('operations.effects.all')}
              effects={effects}
              value={effect}
              onChange={(id) => setPickedEffect(kept ? { image: kept, id } : null)}
              disabled={waiting}
            />
          )}
          rowData={shownRows}
          columns={columns}
          pinnedColumn="name"
          getRowId={(p) => p.data.id}
          pinnedBottomRowData={footer}
          getRowStyle={rowStyle}
          loading={waiting}
        />
      )}
    >
      <OperationPanel
        options={
          <>
            <ReportFilter label={t('operations.scope.label')} width={0}>
              {/* As tall as a field, so the label lines up with the labels of the selects beside it. */}
              <Box sx={controlRowSx}>
                <ItemScopeTabs level="admin" allowAll value={scope} onChange={setScope} disabled={isProcessing} />
              </Box>
            </ReportFilter>
            {yearSelect(t('operations.copyBudget.sourceYear'), sourceYear, (year) => pickYears(year, destinationYear))}
            {yearSelect(t('operations.copyBudget.destinationYear'), destinationYear, (year) => pickYears(sourceYear, year))}
            <ReportFilter label={t('operations.copyBudget.partsLabel')} width={0}>
              <Box sx={controlRowSx}>
                <Tooltip title={t('operations.copyBudget.amountsHelp')} placement="top" describeChild>
                  <FormControlLabel
                    sx={controlLabelSx}
                    control={<Checkbox size="small" sx={controlSx} checked={copyAmounts} disabled={isProcessing} onChange={(e) => setCopyAmounts(e.target.checked)} />}
                    label={<Typography sx={checkboxLabelSx}>{t('operations.copyBudget.amounts')}</Typography>}
                  />
                </Tooltip>
                {yearsDiffer && (
                  <Tooltip title={t('operations.copyBudget.allocationsHelp')} placement="top" describeChild>
                    <FormControlLabel
                      sx={controlLabelSx}
                      control={<Checkbox size="small" sx={controlSx} checked={allocationsWanted} disabled={isProcessing} onChange={(e) => setAllocationsWanted(e.target.checked)} />}
                      label={<Typography sx={checkboxLabelSx}>{t('operations.copyBudget.allocations')}</Typography>}
                    />
                  </Tooltip>
                )}
              </Box>
            </ReportFilter>
            {copyAmounts && (
              <>
                {columnSelect(t('operations.copyBudget.sourceColumn'), sourceColumn, setSourceColumn)}
                {columnSelect(t('operations.copyBudget.destinationColumn'), destinationColumn, setDestinationColumn)}
                <ReportFilter label={t('operations.copyBudget.percentageIncrease')} width={96}>
                  <Tooltip title={t('operations.copyBudget.percentageHelp')} placement="top" describeChild>
                    <FormattedNumberField
                      size="small"
                      decimals={1}
                      emit="string"
                      decimalSeparator={separator}
                      value={percentageInput}
                      disabled={isProcessing}
                      placeholder="0"
                      onChange={(e) => setPercentageInput(String(e.target.value ?? ''))}
                      onBlur={(e) => {
                        const parsed = parseFloat(String(e.target.value ?? '').replace(/\s+/g, '').replace(',', '.'));
                        setPercentageInput(Number.isFinite(parsed) && parsed !== 0 ? String(parsed) : '');
                      }}
                      inputProps={{ 'aria-label': t('operations.copyBudget.percentageIncrease') }}
                      InputProps={{ endAdornment: <InputAdornment position="end"><Typography sx={{ fontSize: 13, color: 'kanap.text.tertiary' }}>%</Typography></InputAdornment> }}
                      sx={{ ...reportFilterSelectSx, width: 96 }}
                    />
                  </Tooltip>
                </ReportFilter>
              </>
            )}
            <Box sx={controlRowSx}>
              <Tooltip title={t('operations.copyBudget.overwriteHelp')} placement="top" describeChild>
                <FormControlLabel
                  sx={controlLabelSx}
                  control={<Switch size="small" checked={overwrite} disabled={isProcessing} onChange={(e) => setOverwrite(e.target.checked)} />}
                  label={<Typography sx={checkboxLabelSx}>{t('operations.copyBudget.overwrite')}</Typography>}
                />
              </Tooltip>
            </Box>
          </>
        }
        // The preview of these parameters, written by the server (the copy's dry run again): CSV or Excel.
        // Once the copy has run, the table shows what it did, which a preview no longer describes.
        exportSlot={(
          <ReportExportButton
            url="/budget-lines/budget-operations/copy/export"
            params={{
              scope,
              sourceYear,
              destinationYear,
              amounts: String(copyAmounts),
              allocations: String(copyAllocations),
              ...(copyAmounts ? { sourceColumn, destinationColumn, percentageIncrease } : {}),
              overwrite: String(overwrite),
            }}
            fileBase={`copy-budget-${scope}-${sourceYear}-${destinationYear}`}
            disabled={!previewShown || isProcessing || !hasPart || rows.length === 0 || !budgetColumns.ready}
          />
        )}
        notices={notices(waiting)}
        summary={summary}
        action={{
          label: t('operations.copyBudget.copy'),
          busyLabel: t('operations.copyBudget.processing'),
          busy: isProcessing,
          // The copy writes on the whole budget and cannot be undone: danger, as clearing a column.
          intent: 'danger',
          disabled: !previewShown || stats.allocationErrors > 0 || ready === 0 || (stats.calendarChanges > 0 && !acceptCalendarChanges),
          disabledReason: copyDisabledReason,
          confirm: { title: confirmTitle, message: confirmMessage, cancelLabel: t('common:buttons.cancel') },
          onRun: handleCopy,
        }}
        // A result goes with the option change at once; one that comes shows with the image it goes with.
        result={result}
      />
    </SettingsPage>
  );
}
