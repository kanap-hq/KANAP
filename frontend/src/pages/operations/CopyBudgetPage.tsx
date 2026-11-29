import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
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
import type { CellStyle, ICellRendererParams } from 'ag-grid-community';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import ReportExportButton from '../../components/reports/ReportExportButton';
import { forgetAllAllocations } from '../../components/finance/allocationsCache';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { OperationPanel, type OperationPreviewColumn, type OperationPreviewRow, type OperationStat } from '../../components/settings/OperationPanel';
import OperationGrid, { type OperationColumn, type OperationColumnDef } from '../../components/settings/OperationGrid';
import { OPERATION_NOTE_FONT_SIZE } from '../../components/settings/operationGridSizes';
import { useBudgetColumns } from '../../hooks/useBudgetColumns';
import { useFreezeState } from '../../hooks/useFreezeState';
import FormattedNumberField from '../../components/inputs/FormattedNumberField';
import { decimalMark } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { AllocationRuleResolution, fetchAllocationRule } from '../../services/allocationRules';
import { allocationMethodLabel } from '../../utils/allocationLabels';
import {
  AllocationsPart,
  AmountsPart,
  BudgetColumn,
  BudgetScope,
  CalendarIssue,
  copyBudget,
  CopyBudgetOperation,
  CopyBudgetResponse,
} from '../../services/budgetOperations';
import { drawerMenuItemSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { operationLinesRequest, readOperationLines } from '../reports/reportAggregates';
import { SUMMARY_QUERY_KEY, useBudgetAggregate } from '../reports/useBudgetAggregate';
import ItemScopeTabs, { SCOPE_NATURES } from './ItemScopeTabs';
import OperationLineCell from './OperationLineCell';
import { formatOperationAmount } from './operationAmount';
import { CurrencyTotals, linesCurrency, totalsByCurrency, withLineCurrency, type CurrencyTotal } from './currencyTotals';
import { copyAfterValue, copyAllocationsStatus, copyAmountsStatus, copyBudgetRows, type CopyRow, type CopyStatus } from './copyBudgetRows';

/** One budget line of the table: what the aggregate reads, and what the copy answered for it (`copyBudgetRows.ts`). */
type Row = CopyRow<AmountsPart, AllocationsPart>;

/** The copy's answer, for a preview or once done. */
type Outcome = { mode: 'preview' | 'done'; response: CopyBudgetResponse };

type Tone = 'copy' | 'skip' | 'error';
/** A status: its sentence (`text`), and the word or two the full grid shows on one line (`short`). */
type Status = { text: string; short: string; tone: Tone };

const noteSx = { fontSize: OPERATION_NOTE_FONT_SIZE, color: 'kanap.text.tertiary', flexShrink: 0 } as const;

/**
 * The full grid's columns take their widths from the texts they show (`OperationGrid`): the line, its
 * type, the amounts and the statuses on one line, a method on two at most, the three methods at one width.
 */
const amountColumn = { type: 'rightAligned', fit: { kind: 'amount' } } as const;
const statusFit = { kind: 'status', strong: true } as const;
const methodFit = { kind: 'label', share: 'method' } as const;

/**
 * The word of a status in the full grid: a skipped line says "Skipped", and the reason, the year, the
 * method or the error stay in the sentence, in its tooltip. The group's title names the years.
 */
const gridStatusKey = (status: CopyStatus) => (status.tone === 'skip' && status.key !== 'notValid' ? 'skipped' : status.key);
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
 * percentage), the allocations (to another year), or both, for all lines, OPEX or CAPEX. One preview
 * shows both parts line by line, then one copy writes them (`POST /budget-lines/budget-operations/copy`).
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

  const [scope, setScope] = useState<BudgetScope>('all');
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
  const percentageIncrease = parseFloat(percentageInput) || 0;
  const [overwrite, setOverwrite] = useState<boolean>(false);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  // Lines whose calendar has no days for the destination year: the user confirms the change after the preview.
  const [acceptCalendarChanges, setAcceptCalendarChanges] = useState<boolean>(false);
  // Beside the Copy pill: a refusal, a result unknown, a failed preview, or a copy whose table is gone.
  const [runResult, setRunResult] = useState<{ ok: boolean; message: string } | null>(null);
  // The grid of every line, under the panel: opened from the first lines.
  const [showAll, setShowAll] = useState(false);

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
  const { data: lines, isLoading } = useBudgetAggregate(scope, request);
  const currencyOf = useMemo(() => linesCurrency(lines), [lines]);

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
  useEffect(() => {
    setOutcome(null);
    setAcceptCalendarChanges(false);
    setRunResult(null);
  }, [paramsKey]);

  // The window's lines joined with the copy's answer, by the rule the API's export runs too.
  const rows = useMemo<Row[]>(() => copyBudgetRows(readOperationLines(lines, scope), outcome?.response.results), [lines, outcome, scope]);

  const done = outcome?.mode === 'done';
  // A status of `copyBudgetRows.ts` in words: `year`, the method's name and the error fill the message.
  const statusText = useCallback((status: CopyStatus | null): Status | null => {
    if (!status) return null;
    const options: Record<string, unknown> = {};
    if (status.year !== undefined) options.year = status.year;
    if (status.method !== undefined) options.method = allocationMethodLabel(t, status.method);
    if (status.message !== undefined) options.message = status.message;
    const key = `operations.copyBudget.status.${status.key}`;
    return {
      text: Object.keys(options).length > 0 ? t(key, options) : t(key),
      short: t(`operations.copyBudget.gridStatus.${gridStatusKey(status)}`),
      tone: status.tone,
    };
  }, [t]);
  const amountsStatus = useCallback((row: Row | undefined): Status | null => (
    outcome && row ? statusText(copyAmountsStatus(row, { done, sourceYear, destinationYear })) : null
  ), [outcome, done, destinationYear, sourceYear, statusText]);
  const allocationsStatus = useCallback((row: Row | undefined): Status | null => (
    outcome && row ? statusText(copyAllocationsStatus(row, { done, sourceYear, destinationYear })) : null
  ), [outcome, done, destinationYear, sourceYear, statusText]);

  const toneStyle = useCallback((status: Status | null): CellStyle => {
    if (status?.tone === 'error') return { color: theme.palette.kanap.danger, fontWeight: 500 };
    if (status?.tone === 'skip') return { color: theme.palette.kanap.text.tertiary, fontWeight: 400 };
    return { color: 'inherit', fontWeight: 500 };
  }, [theme]);

  const stats = useMemo(() => {
    const answered = rows.filter((row) => row.answered);
    return {
      totalLines: rows.length,
      answeredLines: answered.length,
      // Before the preview, an estimate from the totals; the preview decides month by month.
      amountsToCopy: outcome
        ? answered.filter((row) => row.amounts && !row.amounts.skipped).length
        : rows.filter((row) => row.sourceValue !== 0 && (overwrite || row.destinationValue === 0)).length,
      // Lines whose destination amounts the copy replaces ("Overwrite existing data").
      amountsReplaced: answered.filter((row) => row.amounts && !row.amounts.skipped && row.amounts.currentDestinationValue !== 0).length,
      allocationsToCopy: answered.filter((row) => row.allocations?.action === 'copy').length,
      sourceTotal: totalsByCurrency(rows, currencyOf, (row) => row.sourceValue),
      currentTotal: totalsByCurrency(rows, currencyOf, (row) => row.destinationValue),
      afterTotal: totalsByCurrency(rows, currencyOf, copyAfterValue),
      withAmounts: rows.filter((row) => row.destinationValue !== 0).length,
      allocationsKept: answered.filter((row) => row.allocations?.action === 'skip_destination_has_data').length,
      methodsReplaced: answered.filter((row) => row.allocations?.action === 'copy' && row.allocations.destinationAllocationsCount === 0
        && row.allocations.destinationMethod != null && row.allocations.destinationMethod !== row.allocations.resultMethod).length,
      onDefault: answered.filter((row) => row.allocations?.sourceMethod === 'default').length,
      allocationErrors: answered.filter((row) => row.allocations?.action === 'error').length,
      // Lines the copy writes whose lines change calendar or cannot be recalculated.
      calendarChanges: answered.filter((row) => row.amounts && !row.amounts.skipped && needsCalendarConfirmation(row.amounts.calendarIssues)).length,
    };
  }, [rows, outcome, overwrite, currencyOf]);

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
   * The preview's or the copy's summary: lines, then what each part does or did, then (for the copy) the
   * allocation errors, which the preview shows as a refusal above it. The copy answers the lines valid in
   * the destination year; `leftOut` counts the table's other lines, so the count matches the table.
   */
  const summaryText = (response: CopyBudgetResponse, isDone: boolean, leftOut = 0) => {
    const counts = response.summary;
    const part = (name: 'amounts' | 'allocations') => (counts[name]
      ? t(`operations.copyBudget.summary.${name}${isDone ? 'Done' : ''}`, { processed: counts[name]!.processed, skipped: counts[name]!.skipped })
      : null);
    const errors = response.results.filter((line) => line.allocations?.action === 'error').length;
    return [
      t(isDone ? 'operations.copyBudget.summary.done' : 'operations.copyBudget.summary.preview', { count: counts.lines + leftOut }),
      leftOut > 0 ? t('operations.copyBudget.summary.leftOut', { count: leftOut, year: destinationYear }) : null,
      part('amounts'),
      part('allocations'),
      isDone && errors > 0 ? t('operations.copyBudget.summary.errors', { count: errors }) : null,
      isDone && counts.toCheck?.rows ? t('common:bulkEdit.toCheck', { count: counts.toCheck.rows }) : null,
    ].filter(Boolean).join(' ');
  };

  const handlePreview = async () => {
    const runKey = paramsKey;
    setIsProcessing(true);
    // A new preview asks for the calendar confirmation again.
    setAcceptCalendarChanges(false);
    setRunResult(null);
    try {
      const response = await copyBudget(operation(true));
      if (paramsKeyRef.current !== runKey) return;
      setOutcome({ mode: 'preview', response });
    } catch (error) {
      console.error('Copy preview failed:', error);
      // A failure that arrives after a change belongs to options no longer on screen.
      if (paramsKeyRef.current !== runKey) return;
      setRunResult({ ok: false, message: getApiErrorMessage(error, t, t('operations.copyBudget.previewFailed')) });
    } finally {
      setIsProcessing(false);
    }
  };

  // The lines' Allocations tabs and every list and report of the budget read again.
  const refreshBudget = async () => {
    forgetAllAllocations(queryClient);
    await Promise.all(Object.values(SUMMARY_QUERY_KEY).map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
  };

  const handleCopy = async () => {
    const runKey = paramsKey;
    setIsProcessing(true);
    setRunResult(null);
    try {
      const response = await copyBudget(operation(false));
      await refreshBudget();
      setAcceptCalendarChanges(false);
      if (paramsKeyRef.current !== runKey) {
        // The parameters changed meanwhile: the table would show this copy under other headers. Say it is done, without it.
        setRunResult({ ok: true, message: summaryText(response, true) });
        return;
      }
      setOutcome({ mode: 'done', response });
    } catch (error) {
      console.error('Copy failed:', error);
      if (copyRefusedByServer(error)) {
        // A frozen column or another operation running (409): the server's refusal; the preview stays.
        setRunResult({ ok: false, message: getApiErrorMessage(error, t, t('operations.copyBudget.copyFailed')) });
        return;
      }
      // Maybe saved: the preview is stale and the budget is read again.
      setOutcome(null);
      await refreshBudget();
      setRunResult({ ok: false, message: t('operations.copyBudget.copyUnknown') });
    } finally {
      setIsProcessing(false);
    }
  };

  const columnName = (value: BudgetColumn) => budgetColumns.label(value);
  // The line and its type, then a group per part: its title names the part, so the column titles under it
  // keep only what tells them apart.
  const columns = useMemo<OperationColumnDef<Row>[]>(() => {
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
        fit: { kind: 'name', min: 200, notes: (row) => lineNotes(row.amounts) },
        cellRenderer: (params: any) => (
          <OperationLineCell {...params} notes={outcome ? <LineNotes part={params.data?.amounts} year={destinationYear} /> : undefined} />
        ),
      },
    ];
    if (scope === 'all') {
      defs.push({
        field: 'nature',
        // One word, as on the list of budget lines: two lines and the sort arrow would take the name's room.
        headerName: t('budget.type'),
        fit: { kind: 'value' },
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
      if (outcome) {
        amounts.push(
          {
            colId: 'afterValue',
            headerName: t('operations.copyBudget.grid.after'),
            ...amountColumn,
            fit: { kind: 'amount', strong: true },
            valueGetter: (p) => (p.data ? copyAfterValue(p.data) : 0),
            valueFormatter: (p) => formatOperationAmount(p.value, locale),
            // A skipped line keeps its current value: shown muted.
            cellStyle: (p) => (amountsStatus(p.data)?.tone === 'skip' ? { color: theme.palette.kanap.text.tertiary, fontWeight: 400 } : { color: 'inherit', fontWeight: 500 }),
          },
          statusColumn('amountsStatus', amountsStatus),
        );
      }
      // The group's title names the columns and the years; one column named once when both are the same.
      const amountsTitle = sourceColumn === destinationColumn
        ? t('operations.copyBudget.grid.amountsSameColumn', { column: columnName(sourceColumn), sourceYear, destinationYear })
        : t('operations.copyBudget.grid.amountsOtherColumn', {
          sourceColumn: columnName(sourceColumn), sourceYear, destinationColumn: columnName(destinationColumn), destinationYear,
        });
      defs.push({ groupId: 'amounts', headerName: amountsTitle, children: amounts });
    }
    if (copyAllocations && outcome) {
      const method = (pick: (part: AllocationsPart) => string) => (row: Row | undefined) => (row?.allocations ? pick(row.allocations) || '—' : '—');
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
  }, [scope, copyAmounts, copyAllocations, outcome, sourceColumn, destinationColumn, sourceYear, destinationYear, budgetColumns, locale, theme, t, amountsStatus, allocationsStatus, toneStyle]);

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

  // The column names or the freeze of the destination year not read: a copy could run under names that
  // are not the tenant's, or into a frozen column. Nothing is offered.
  const loadFailed = !!budgetColumns.error || (freezeFailed && !freezeData);
  const loaded = hasPart && !isLoading;
  const leftOut = stats.totalLines - stats.answeredLines;

  let message: React.ReactNode;
  if (!hasPart) message = t('operations.copyBudget.chooseParts');
  else if (isLoading) message = t('operations.copyBudget.loadingData');
  else if (!outcome) message = t('operations.copyBudget.previewPrompt');

  // A total per currency, one under the other: the lines' own amounts are never added across currencies.
  const totalText = (totals: CurrencyTotal[]) => <CurrencyTotals totals={totals} locale={locale} />;
  const panelStats: OperationStat[] | undefined = loaded ? [
    { label: t('operations.copyBudget.totalLines'), value: stats.totalLines.toLocaleString(locale) },
    ...(copyAmounts ? [
      { label: t(done ? 'operations.copyBudget.amountsCopied' : 'operations.copyBudget.amountsToCopy'), value: stats.amountsToCopy.toLocaleString(locale) },
      { label: t('operations.copyBudget.sourceTotal'), value: totalText(stats.sourceTotal) },
      { label: t('operations.copyBudget.currentTotal'), value: totalText(stats.currentTotal) },
      ...(outcome && !done ? [{ label: t('operations.copyBudget.afterTotal'), value: totalText(stats.afterTotal) }] : []),
    ] : []),
    ...(copyAllocations && outcome ? [
      { label: t(done ? 'operations.copyBudget.allocationsCopied' : 'operations.copyBudget.allocationsToCopy'), value: stats.allocationsToCopy.toLocaleString(locale) },
    ] : []),
  ] : undefined;

  // The first lines: with the amounts, the largest source amounts by size; the allocations alone, the page's order.
  const statusCell = (status: Status | null) => (status ? (
    <Box
      component="span"
      sx={{
        color: status.tone === 'error' ? 'kanap.danger' : status.tone === 'skip' ? 'kanap.text.tertiary' : 'inherit',
        fontWeight: status.tone === 'skip' ? 400 : 500,
      }}
    >
      {status.text}
    </Box>
  ) : '');
  const previewColumns: OperationPreviewColumn[] = [
    { key: 'line', label: t('operations.copyBudget.line') },
    ...(scope === 'all' ? [{ key: 'nature', label: t('operations.scope.label') }] : []),
    ...(copyAmounts
      ? [
        { key: 'source', label: t('operations.copyBudget.sourceHeader', { column: columnName(sourceColumn), year: sourceYear }), align: 'right' as const },
        ...(outcome ? [
          { key: 'after', label: t('operations.copyBudget.afterHeader', { column: columnName(destinationColumn), year: destinationYear }), align: 'right' as const },
          { key: 'status', label: t('operations.copyBudget.amountsStatus') },
        ] : []),
      ]
      : outcome ? [{ key: 'status', label: t('operations.copyBudget.allocationsStatus') }] : []),
  ];
  const previewRows: OperationPreviewRow[] = (copyAmounts ? [...rows].sort((a, b) => Math.abs(b.sourceValue) - Math.abs(a.sourceValue)) : rows)
    .map((row) => ({
      id: row.id,
      cells: {
        line: row.name,
        nature: row.nature ? t(`operations.scope.${row.nature}`) : '',
        source: formatOperationAmount(row.sourceValue, locale),
        after: formatOperationAmount(copyAfterValue(row), locale),
        status: statusCell(copyAmounts ? amountsStatus(row) : allocationsStatus(row)),
      },
    }));
  const allLinesLink = loaded && rows.length > 0 ? (
    <Link component="button" type="button" onClick={() => setShowAll((open) => !open)} aria-expanded={showAll} sx={{ fontSize: 13 }}>
      {t(showAll ? 'operations.copyBudget.hideAllLines' : 'operations.copyBudget.showAllLines', { count: rows.length })}
    </Link>
  ) : undefined;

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
  const result = done && outcome ? { ok: true, message: summaryText(outcome.response, true, leftOut) } : runResult;

  const notices = (
    <>
      {frozenNatures.length > 0 && <Alert severity="error">{frozenMessage}</Alert>}

      {outcome && !done && stats.allocationErrors > 0 && (
        <Alert severity="error">{t('operations.copyBudget.summary.errors', { count: stats.allocationErrors })}</Alert>
      )}

      {copyAmounts && !overwrite && !done && stats.withAmounts > 0 && (
        <Alert severity="warning">{t('operations.copyBudget.existingAmounts', { count: stats.withAmounts })}</Alert>
      )}

      {outcome && !done && !overwrite && stats.allocationsKept > 0 && (
        <Alert severity="warning">{t('operations.copyBudget.existingAllocations', { count: stats.allocationsKept, year: destinationYear })}</Alert>
      )}

      {outcome && !done && !overwrite && stats.methodsReplaced > 0 && (
        <Alert severity="warning">{t('operations.copyBudget.methodsReplaced', { count: stats.methodsReplaced, year: destinationYear })}</Alert>
      )}

      {outcome && !done && stats.onDefault > 0 && defaultBasisChanged && (
        <Alert severity="warning">
          {t('operations.copyBudget.defaultBasisWarning', {
            count: stats.onDefault,
            sourceYear,
            destinationYear,
            sourceLabel: ruleLabel(sourceRule),
            destinationLabel: ruleLabel(destinationRule),
          })}
        </Alert>
      )}

      {!done && stats.calendarChanges > 0 && (
        <Alert severity="warning">
          <Typography sx={{ fontSize: 13 }}>
            {t('operations.copyBudget.calendarAlert', { count: stats.calendarChanges, year: destinationYear })}
          </Typography>
          <FormControlLabel
            control={<Checkbox size="small" checked={acceptCalendarChanges} onChange={(e) => setAcceptCalendarChanges(e.target.checked)} />}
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
      // Every line, under the panel and as wide as the content area.
      wide={showAll && loaded && (
        <SettingsSection variant="flat" title={t(!outcome ? 'operations.copyBudget.allLinesTitle' : done ? 'operations.copyBudget.resultTitle' : 'operations.copyBudget.previewTitle')}>
          <OperationGrid<Row> rowData={rows} columns={columns} pinnedColumn="name" getRowId={(p) => p.data.id} />
        </SettingsSection>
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
            disabled={done || isProcessing || !hasPart || rows.length === 0 || (copyAmounts && frozenNatures.length > 0) || !budgetColumns.ready}
          />
        )}
        notices={notices}
        message={message}
        stats={panelStats}
        preview={loaded ? { columns: previewColumns, rows: previewRows, allLines: allLinesLink } : undefined}
        consequence={outcome && !done
          ? `${summaryText(outcome.response, false, leftOut)} ${t('operations.copyBudget.confirmUndoWarning')}`
          : undefined}
        secondaryActions={(
          <Button
            variant="action"
            onClick={handlePreview}
            disabled={isProcessing || !hasPart || rows.length === 0 || (copyAmounts && (freezeLoading || frozenNatures.length > 0)) || !budgetColumns.ready}
          >
            {isProcessing ? t('operations.copyBudget.processing') : t('operations.copyBudget.preview')}
          </Button>
        )}
        action={{
          label: t('operations.copyBudget.copy'),
          busyLabel: t('operations.copyBudget.processing'),
          busy: isProcessing,
          // The copy writes on the whole budget and cannot be undone: danger, as clearing a column.
          intent: 'danger',
          disabled: outcome?.mode !== 'preview' || frozenNatures.length > 0 || stats.allocationErrors > 0
            || (stats.calendarChanges > 0 && !acceptCalendarChanges),
          confirm: { title: confirmTitle, message: confirmMessage, cancelLabel: t('common:buttons.cancel') },
          onRun: handleCopy,
        }}
        result={result}
      />
    </SettingsPage>
  );
}
