import React, { useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Link,
  MenuItem,
  Stack,
  TextField,
  useTheme,
} from '@mui/material';
import type { RowClassParams, RowStyle } from 'ag-grid-community';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../components/reports/ReportLayout';
import ReportExportButton from '../../components/reports/ReportExportButton';
import { useTranslation } from 'react-i18next';
import OperationGrid, { type OperationColumnDef } from '../../components/settings/OperationGrid';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { OperationPanel } from '../../components/settings/OperationPanel';
import OperationEffectFilters, { ALL_EFFECTS, shownEffect } from '../../components/settings/OperationEffectFilters';
import { operationLinesRequest, readOperationLines } from '../reports/reportAggregates';
import { SUMMARY_QUERY_KEY, useBudgetAggregate } from '../reports/useBudgetAggregate';
import { useReportScope } from '../reports/useReportScope';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { forgetAllAllocations } from '../../components/finance/allocationsCache';
import { clearBudgetColumn, BudgetColumn, BudgetOperationScope, previewClearBudgetColumn } from '../../services/budgetOperations';
import { useFreezeState } from '../../hooks/useFreezeState';
import useLastDefined from '../../hooks/useLastDefined';
import { useBudgetColumns } from '../../hooks/useBudgetColumns';
import { selectPlaceholderSx } from '../../theme/formSx';
import { useLocale } from '../../i18n/useLocale';
import { drawerMenuItemSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import ItemScopeTabs, { SCOPE_NATURES } from './ItemScopeTabs';
import OperationLineCell from './OperationLineCell';
import { formatOperationAmount } from './operationAmount';
import { currencyFooter, currencyTotalsSentence, linesCurrency, totalsByCurrency, withLineCurrency } from './currencyTotals';

type ProcessedRow = {
  id: string;
  itemNumber: number | null;
  nature: BudgetOperationScope | null;
  product_name: string;
  currentValue: number;
  /** The clear removes amounts from the line, as the server judges it: months that add up to zero hold amounts too. */
  hasAmounts: boolean;
};

/** What the clear does to a line: removes its amounts, or finds none. */
type Effect = 'clear' | 'none';
const effectOf = (row: ProcessedRow): Effect => (row.hasAmounts ? 'clear' : 'none');
/** The preview of the clear, by its options. */
const CLEAR_PREVIEW_KEY = 'budget-column-clear-preview';
/** An amount cell, rendered so the grid offers its tooltip whatever its length. */
const AmountCell = (params: { valueFormatted?: string | null; value?: unknown }) => <>{params.valueFormatted ?? String(params.value ?? '')}</>;

export default function BudgetColumnResetPage() {
  const { t } = useTranslation(['ops', 'common']);

  // Shown columns only, none preselected: clearing is destructive, the user names the column.
  const budgetColumns = useBudgetColumns();
  const BUDGET_COLUMNS: { value: BudgetColumn; label: string }[] = budgetColumns.shown.map((c) => ({ value: c.key, label: c.label }));
  const locale = useLocale();
  const theme = useTheme();
  const queryClient = useQueryClient();
  const now = new Date();
  const Y = now.getFullYear();

  // Generate years from Y-1 to Y+5
  const years = Array.from({ length: 7 }, (_, i) => Y - 1 + i);

  // The line type is in the address (`?scope=`, replaced): a link or a reload opens on it.
  const [scope, setScope] = useReportScope('all');
  const [year, setYear] = useState<number>(Y);
  const [pickedColumn, setColumn] = useState<BudgetColumn | null>(null);
  // A column hidden since it was picked is no longer offered.
  const column = pickedColumn && budgetColumns.shown.some((c) => c.key === pickedColumn) ? pickedColumn : null;
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  // The budget read again by the page itself, after its own operation: no image is complete meanwhile, so
  // lines read after a clear never go with its preview read before. A read of the background (the
  // cache's own) changes nothing to the wait.
  const [rereading, setRereading] = useState(false);
  // The lines of one effect, or all of them; with the image of the grid (`shown`, below) it was last
  // chosen or kept on.
  const [pickedEffect, setPickedEffect] = useState<{ image: unknown; id: string } | null>(null);

  const { data: freezeData, isLoading: freezeLoading, isError: freezeFailed } = useFreezeState(year);
  // The natures of the scope whose column is frozen: any refuses the whole reset.
  const frozenNatures = column
    ? SCOPE_NATURES[scope].filter((nature) => freezeData?.summary?.scopes[nature][budgetColumns.get(column).freezeKey]?.frozen)
    : [];
  const columnFrozen = frozenNatures.length > 0;

  // Every line of the window from the selected year, with the column's amount in the line's own
  // currency (what the clear removes), from one server aggregate. Its currency comes last among the
  // keys: the total adds the amounts of one currency only.
  const request = useMemo(
    () => withLineCurrency(operationLinesRequest(scope, [year], column ? [{ id: 'current', year, metric: column }] : [])),
    [scope, year, column],
  );
  const linesQuery = useBudgetAggregate(scope, request);
  const { data: lines } = linesQuery;
  // Whether the clear removes amounts from each line, as the server judges it (its preview, a read): the
  // grid's amounts are totals, and months that add up to zero hold amounts too.
  const preview = useQuery({
    queryKey: [CLEAR_PREVIEW_KEY, scope, year, column],
    queryFn: () => previewClearBudgetColumn(scope, { year, column: column! }),
    enabled: !!column,
  });
  // A read that failed: no line is shown (the former ones would be taken for these), nothing can be cleared.
  const linesFailed = linesQuery.isError;
  const previewFailed = !!column && preview.isError;
  // The lines of the options chosen with the clear's preview on them, once both are read.
  const read = useMemo(() => {
    if (!lines || (column && !preview.data) || rereading) return undefined;
    const judged = new Map((preview.data?.results ?? []).map((line) => [line.itemId, line]));
    const rows = readOperationLines(lines, scope).map((line): ProcessedRow => ({
      id: line.id,
      itemNumber: line.itemNumber,
      nature: line.nature,
      product_name: line.name,
      currentValue: line.values.current ?? 0,
      hasAmounts: judged.get(line.id)?.columnHasAmounts ?? false,
    }));
    // A line the clear reads and the grid's lines do not hold (ended before the year): it shows too.
    const known = new Set(rows.map((row) => row.id));
    const extra = (preview.data?.results ?? []).filter((line) => !known.has(line.itemId)).map((line): ProcessedRow => ({
      id: line.itemId,
      itemNumber: line.itemNumber,
      nature: line.nature,
      product_name: line.itemName,
      currentValue: line.columnValue,
      hasAmounts: line.columnHasAmounts,
    }));
    // Each line in its own currency, as the clear reads it: a line ended before the year has one too.
    const currencyOf = linesCurrency(lines);
    for (const line of preview.data?.results ?? []) currencyOf.set(line.itemId, line.currency);
    // The options the lines were read for: the grid's columns name them, and change with the lines.
    return { rows: [...rows, ...extra], currencyOf, options: { scope, year, column } };
  }, [lines, preview.data, column, scope, year, rereading]);
  // A clear and the options it ran with: its result beside the pill and, once done, what it removed as
  // the grid showed it before. Both go together on the first drawing with other options, whatever
  // changed them: coming back to those options reads their lines again.
  const optionsKey = JSON.stringify([scope, year, column]);
  const optionsKeyRef = useRef(optionsKey);
  optionsKeyRef.current = optionsKey;
  const [ran, setRan] = useState<{ key: string; result: { ok: boolean; message: string }; cleared?: NonNullable<typeof read> } | null>(null);
  if (ran && ran.key !== optionsKey) setRan(null);
  const current = ran?.key === optionsKey ? ran : null;
  const clearResult = current?.result ?? null;
  const cleared = current?.cleared;
  // The clear ran with the options chosen: its result beside the pill.
  const clearedNow = !!cleared;
  // The image of the options chosen: what the clear removed, once done; else the lines and the preview read.
  const image = useMemo(() => (cleared ? { ...cleared, done: true } : read ? { ...read, done: false } : undefined), [cleared, read]);
  // The grid shows the last image, whole, until the next one; a failed read lets it go: the former lines
  // would be taken for these.
  const failed = !clearedNow && (linesFailed || previewFailed);
  const shown = useLastDefined(image, failed);
  // The lines on screen are what a clear removed.
  const done = !!shown?.done;
  const processedData = useMemo(() => shown?.rows ?? [], [shown]);
  const currencyOf = useMemo(() => shown?.currencyOf ?? new Map<string, string>(), [shown]);
  // The options of the lines on screen; before any, those chosen.
  const shownScope = shown?.options.scope ?? scope;
  const shownYear = shown?.options.year ?? year;
  const shownColumn = shown ? shown.options.column : column;

  const stats = useMemo(() => {
    const totalItems = processedData.length;
    const itemsWithData = processedData.filter((row: ProcessedRow) => row.hasAmounts).length;
    const totalValue = totalsByCurrency(processedData, currencyOf, (row) => row.currentValue);

    return {
      totalItems,
      itemsWithData,
      totalValue,
    };
  }, [processedData, currencyOf]);

  const columnLabel = column ? budgetColumns.label(column) : '';
  const shownColumnLabel = shownColumn ? budgetColumns.label(shownColumn) : '';

  // The filters by effect, once a column is read; the lines the filter keeps, and their totals per currency at the grid's foot.
  // The grid shows its last complete image (the lines and the clear's preview on them) until the next one
  // is there: its filters stay in place, inactive, and keep their lines meanwhile.
  const effect = shown && pickedEffect ? pickedEffect.id : ALL_EFFECTS;
  const filtersOffered = !!shownColumn;
  const effects = useMemo(() => (['clear', 'none'] as const).map((id) => ({
    id,
    label: t(`operations.columnReset.effects.${done && id === 'clear' ? 'clearDone' : id}`),
    count: processedData.filter((row) => effectOf(row) === id).length,
  })), [processedData, done, t]);
  const activeEffect = shownEffect(effect, effects, filtersOffered);
  // The effect chosen stays chosen from one image to the next while the new image has its lines; else it goes,
  // and the grid shows every line.
  if (pickedEffect && shown && pickedEffect.image !== shown) setPickedEffect(activeEffect === pickedEffect.id ? { image: shown, id: pickedEffect.id } : null);
  // The page waits for the image of the options chosen: computed in the render, from the first drawing after a change.
  const waiting = !failed && !image;
  const shownRows = useMemo(
    () => (activeEffect === ALL_EFFECTS ? processedData : processedData.filter((row) => effectOf(row) === activeEffect)),
    [processedData, activeEffect],
  );
  const footer = useMemo<ProcessedRow[]>(() => (shownColumn
    ? currencyFooter(shownRows, currencyOf, { currentValue: (row) => row.currentValue }).map(({ currency, values }) => ({
      id: `total-${currency}`,
      itemNumber: null,
      nature: null,
      product_name: t('operations.footerTotal', { currency }),
      currentValue: values.currentValue,
      hasAmounts: values.currentValue !== 0,
    }))
    : []), [shownColumn, shownRows, currencyOf, t]);
  // A line the clear leaves as it is reads in grey.
  const rowStyle = useMemo(() => (params: RowClassParams<ProcessedRow>): RowStyle | undefined => (
    !params.node.rowPinned && params.data && effectOf(params.data) === 'none' ? { color: theme.palette.kanap.text.tertiary } : undefined
  ), [theme]);

  // The grid's columns take their widths from the texts they show (`OperationGrid`).
  const columns = useMemo<OperationColumnDef<ProcessedRow>[]>(() => [
    {
      field: 'product_name',
      headerName: t('operations.columnReset.product'),
      fit: { kind: 'name' },
      // The line's page opens in a new tab: the preview stays.
      cellRenderer: OperationLineCell,
    },
    ...(shownScope === 'all' ? [{
      field: 'nature',
      // One word, as on the list of budget lines: two lines and the sort arrow would take the name's room.
      headerName: t('budget.type'),
      fit: { kind: 'text' },
      valueFormatter: (p: { value?: string | null }) => (p.value ? t(`operations.scope.${p.value}`) : ''),
      cellStyle: { color: theme.palette.kanap.text.secondary },
    } as OperationColumnDef<ProcessedRow>] : []),
    ...(shownColumn ? [{
      field: 'currentValue',
      headerName: t(`operations.columnReset.${done ? 'clearedHeader' : 'currentHeader'}`, { column: shownColumnLabel, year: shownYear }),
      fit: { kind: 'amount', strong: true },
      // The first sort lives on the column: a grid `initialState` would not follow the columns' widths.
      initialSort: 'desc',
      type: 'rightAligned',
      valueFormatter: (p) => formatOperationAmount(p.value, locale),
      cellRenderer: AmountCell,
      // A zero the clear still clears: its months add up to zero.
      tooltipValueGetter: (p: { data?: ProcessedRow; node?: { rowPinned?: unknown } | null }) => (
        p.data && !p.node?.rowPinned && p.data.hasAmounts && p.data.currentValue === 0 ? t('operations.columnReset.offsetTooltip') : undefined
      ),
      // Values that will be cleared stand out by weight (a zero whose months hold amounts too); the others stay muted.
      cellStyle: (params: { data?: ProcessedRow }) => (params.data?.hasAmounts
        ? { color: 'inherit', fontWeight: 500 }
        : { color: theme.palette.kanap.text.tertiary, fontWeight: 400 }),
    } as OperationColumnDef<ProcessedRow>] : []),
  ], [shownColumn, shownColumnLabel, shownYear, shownScope, locale, theme, t, done]);

  const runClear = async () => {
    if (!column) return;
    const runKey = optionsKey;
    const before = { rows: processedData, currencyOf, options: { scope, year, column } };
    setIsProcessing(true);
    setRan(null);

    try {
      const result = await clearBudgetColumn(scope, {
        year,
        column,
      });
      // The lines' Allocations tabs show their totals: their cached years are read again.
      forgetAllAllocations(queryClient);

      // The lines whose amounts went, as the preview counts them. The server also passes over the
      // lines without an amount in the column (no version of the year, or zero months): nothing to
      // say about them. It clears all or nothing, so no line fails on its own.
      const count = result.summary.cleared;
      const message = count > 0 ? t('operations.columnReset.clearDone', { count }) : t('operations.columnReset.clearDoneNoAmount');
      // Options changed meanwhile: the result says the clear is done, without what it removed.
      setRan(optionsKeyRef.current === runKey
        ? { key: runKey, result: { ok: true, message }, cleared: before }
        : { key: optionsKeyRef.current, result: { ok: true, message } });

      // Every list and report of the budget reads again, and the preview of the clear.
      setRereading(true);
      await Promise.all([...Object.values(SUMMARY_QUERY_KEY), CLEAR_PREVIEW_KEY].map((key) => queryClient.invalidateQueries({ queryKey: [key] })));
    } catch (error) {
      console.error('Clear operation failed:', error);
      // A frozen column or another operation running (409): the server's refusal, beside the pill.
      setRan({ key: optionsKeyRef.current, result: { ok: false, message: getApiErrorMessage(error, t, t('operations.columnReset.clearFailed')) } });
    } finally {
      setRereading(false);
      setIsProcessing(false);
    }
  };

  // One sentence above the grid, beside the pill: what clearing does, or why it cannot yet.
  let summary: React.ReactNode;
  // A read that failed says so first, with a new try; the result of a clear stays.
  const failure = clearedNow ? null : linesFailed ? 'operations.linesLoadFailed' : previewFailed ? 'operations.columnReset.previewFailed' : null;
  const retry = () => {
    if (linesFailed) void linesQuery.refetch();
    if (previewFailed) void preview.refetch();
  };
  // Why Clear column is off when the column holds no line at all: the pill says it, and the summary says the
  // same in place of the sentence about amounts, which reads wrong with no line to hold one. The other off
  // states are said by the page: the column to choose, the read, the wait, a failure with its retry, the
  // banner of a frozen column, or the result of the clear that ran.
  const clearDisabledReason = !failure && column && !waiting && !clearedNow && !columnFrozen && stats.totalItems === 0
    ? t('operations.columnReset.disabled.noLines', { column: columnLabel, year })
    : undefined;
  if (failure) {
    summary = (
      <>
        {t(failure)}
        {' '}
        <Link component="button" type="button" onClick={retry} sx={{ fontSize: 13, verticalAlign: 'baseline' }}>
          {t('common:buttons.retry')}
        </Link>
      </>
    );
  } else if (!column) summary = t('operations.columnReset.chooseColumnFirst');
  // The same word as over the grid: one wait, one word.
  // The wait is said here, in place of the sentence, and once to a screen reader (the line is live).
  else if (waiting) summary = t('operations.calculating');
  // Once cleared, the result beside the pill says what the clear did; a frozen column, the banner above.
  else if (clearedNow || columnFrozen) summary = '';
  // A column with no line at all has nothing to clear: the summary says what the pill says.
  else if (stats.itemsWithData === 0) summary = clearDisabledReason ?? t('operations.columnReset.noDataInfo', { column: columnLabel, year });
  else summary = t('operations.columnReset.clearWarning', { column: columnLabel, year, count: stats.itemsWithData });

  // The column names or the freeze of the year not read: a column could be cleared under a name
  // that is not the tenant's, or while it is frozen. Nothing is offered.
  const loadFailed = !!budgetColumns.error || (freezeFailed && !freezeData);

  return (
    <SettingsPage
      title={t('operations.columnReset.title')}
      error={loadFailed ? t('operations.columnReset.loadError') : undefined}
    >
      <OperationPanel
        options={
          <>
            <ReportFilter label={t('operations.scope.label')} width={0}>
              {/* As tall as a field, so the label lines up with the labels of the selects beside it. */}
              <Box sx={{ display: 'flex', alignItems: 'center', height: 32 }}>
                <ItemScopeTabs level="admin" allowAll value={scope} onChange={setScope} />
              </Box>
            </ReportFilter>
            <ReportFilter label={t('operations.columnReset.year')} width={120}>
              <TextField
                select
                size="small"
                value={year}
                onChange={(e) => setYear(parseInt(e.target.value, 10))}
                SelectProps={{ MenuProps: reportFilterMenuProps }}
                inputProps={{ 'aria-label': t('operations.columnReset.year') }}
                sx={reportFilterSelectSx}
              >
                {years.map((y) => (
                  <MenuItem key={y} value={y} sx={drawerMenuItemSx}>{y}</MenuItem>
                ))}
              </TextField>
            </ReportFilter>
            <ReportFilter label={t('operations.columnReset.budgetColumn')} width={220}>
              <TextField
                select
                size="small"
                value={column ?? ''}
                onChange={(e) => setColumn(e.target.value as BudgetColumn)}
                SelectProps={{
                  MenuProps: reportFilterMenuProps,
                  displayEmpty: true,
                  renderValue: (value) => (value
                    ? budgetColumns.label(String(value))
                    : <Box component="span" sx={selectPlaceholderSx}>{t('operations.columnReset.chooseColumn')}</Box>),
                }}
                inputProps={{ 'aria-label': t('operations.columnReset.budgetColumn') }}
                sx={reportFilterSelectSx}
              >
                {BUDGET_COLUMNS.map((col) => (
                  <MenuItem key={col.value} value={col.value} sx={drawerMenuItemSx}>{col.label}</MenuItem>
                ))}
              </TextField>
            </ReportFilter>
          </>
        }
        // Every line and its amount, as the server writes them: CSV or Excel, once the lines of the chosen
        // column are read and shown (not those of former options, nor what a clear removed).
        exportSlot={column ? (
          <ReportExportButton
            url="/budget-lines/budget-operations/clear-column/export"
            params={{ scope, year, column }}
            fileBase={`column-reset-${scope}-${year}-${column}`}
            disabled={waiting || linesFailed || previewFailed || clearedNow || processedData.length === 0}
          />
        ) : undefined}
        summary={summary}
        notices={columnFrozen ? (
          <Alert severity="error">
            {frozenNatures.length === 1 && scope === 'all'
              ? t('operations.columnReset.columnFrozenNatureError', { year, column: columnLabel, nature: t(`operations.scope.${frozenNatures[0]}`) })
              : t('operations.columnReset.columnFrozenError', { year, column: columnLabel })}
          </Alert>
        ) : undefined}
        action={{
          label: t('operations.columnReset.clearColumn'),
          busyLabel: t('operations.columnReset.processing'),
          busy: isProcessing,
          // A column without amounts can still hold spread periods: the server clears them and skips the rest.
          disabled: !column || waiting || linesFailed || previewFailed || done || stats.totalItems === 0 || freezeLoading || columnFrozen,
          disabledReason: clearDisabledReason,
          confirm: {
            title: t('operations.columnReset.confirmMessage', { column: columnLabel, year }),
            message: (
              <Stack spacing={1}>
                {/* With no amount left, the reset still removes the spread periods (and how the column was produced). */}
                <span>
                  {stats.itemsWithData > 0
                    ? t('operations.columnReset.confirmAffected', { count: stats.itemsWithData, value: currencyTotalsSentence(stats.totalValue, locale) })
                    : t('operations.columnReset.confirmPeriodsOnly', { column: columnLabel, year })}
                </span>
                <span>{t('operations.columnReset.confirmKept')}</span>
                <span>{t('operations.columnReset.confirmUndoWarning')}</span>
              </Stack>
            ),
            cancelLabel: t('common:buttons.cancel'),
          },
          onRun: runClear,
        }}
        // A result goes with the option change at once; one that comes shows with the image it goes with.
        result={clearResult}
      />

      <Box sx={{ mt: 2 }}>
        <OperationGrid<ProcessedRow>
          filters={filtersOffered && (
            <OperationEffectFilters
              ariaLabel={t('operations.effects.label')}
              allLabel={t('operations.effects.all')}
              effects={effects}
              value={effect}
              onChange={(id) => setPickedEffect(shown ? { image: shown, id } : null)}
              disabled={waiting}
            />
          )}
          rowData={shownRows}
          columns={columns}
          pinnedColumn="product_name"
          pinnedBottomRowData={footer}
          getRowStyle={rowStyle}
          loading={waiting}
        />
      </Box>
    </SettingsPage>
  );
}
