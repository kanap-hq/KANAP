import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Link,
  MenuItem,
  SelectChangeEvent,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material';
import type { CellStyle, RowClassParams, RowStyle } from 'ag-grid-community';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../../components/reports/ReportLayout';
import ReportExportButton from '../../../components/reports/ReportExportButton';
import { SettingsPage } from '../../../components/settings/SettingsPage';
import { OperationPanel } from '../../../components/settings/OperationPanel';
import OperationEffectFilters, { ALL_EFFECTS, shownEffect } from '../../../components/settings/OperationEffectFilters';
import { previewFailure, type PreviewFailure } from '../../../components/settings/operationPreviewFailure';
import { operationImageKey } from '../../../components/settings/operationGridDrawn';
import useLastDefined from '../../../hooks/useLastDefined';
import OperationGrid, { type OperationColumnDef } from '../../../components/settings/OperationGrid';
import { drawerMenuItemSx } from '../../../theme/formSx';
import {
  copyMasterData,
  MasterDataCopyRequest,
  MasterDataCopyResponse,
  MasterDataCopyResultItem,
  MasterDataMetric,
} from '../../../services/masterDataOperations';
import { useFreezeState } from '../../../hooks/useFreezeState';
import { useAuth } from '../../../auth/AuthContext';
import { useLocale } from '../../../i18n/useLocale';
import { masterDataCopyName, masterDataCopyStatus, type MasterDataCopyStatusKey } from './masterDataCopyRows';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';

const YEARS_SPAN = 7;
const COMPANY_METRIC_KEYS: { value: MasterDataMetric; labelKey: string }[] = [
  { value: 'headcount', labelKey: 'admin.copy.metrics.headcount' },
  { value: 'it_users', labelKey: 'admin.copy.metrics.itUsers' },
  { value: 'turnover', labelKey: 'admin.copy.metrics.turnover' },
];

type ScopeOption = 'companies' | 'departments';

/**
 * The grid's columns take their widths from the texts they show (`OperationGrid`): the name, the type
 * and the values on one line, the metric and the status on two at most.
 */
const valueColumn = { type: 'rightAligned', fit: { kind: 'amount' } } as const;

type GridRow = MasterDataCopyResultItem;

/** What the copy does to a line: writes a value, replaces another one, or leaves it with a reason. */
type Effect = 'copy' | 'replace' | 'skip';
const effectOf = (row: GridRow): Effect => {
  if (row.skipped) return 'skip';
  return row.destinationValue != null && row.destinationValue !== row.newValue ? 'replace' : 'copy';
};
const EFFECTS: Effect[] = ['copy', 'replace', 'skip'];

function useYearOptions() {
  const currentYear = new Date().getFullYear();
  return React.useMemo(() => Array.from({ length: YEARS_SPAN }, (_, idx) => currentYear - 1 + idx), [currentYear]);
}

function metricLabel(metric: MasterDataMetric, t: any) {
  const entry = COMPANY_METRIC_KEYS.find((m) => m.value === metric);
  return entry ? t(entry.labelKey) : metric;
}

/** A copy row's name. A company or department with no name is worded from the locale files. */
export function copyEntityLabel(
  t: (key: string) => string,
  row: { entityType?: string | null; entityName?: string | null } | null | undefined,
): string {
  return masterDataCopyName(row, {
    unknownCompany: t('ops:reports.shared.unknownCompany'),
    unknownDepartment: t('ops:reports.shared.unknownDepartment'),
  });
}

/** The status of a skipped copy row, worded from the locale files. */
export function copyStatusLabel(t: (key: string) => string, reason: string | null | undefined): string {
  return t(`admin.copy.status.${masterDataCopyStatus({ skipped: true, reason })}`);
}

/**
 * What a copy did, beside the pill: the values written into the destination year, then the lines
 * left aside with their reasons ("No data for source year: 2").
 */
export function copyResultMessage(
  t: (key: string, options?: Record<string, unknown>) => string,
  done: { written: number; year: number; skipped: number; reasons: string },
): string {
  return [
    t('admin.copy.copyDone', { count: done.written, year: done.year }),
    done.skipped > 0 ? t('admin.copy.copySkipped', { count: done.skipped, reasons: done.reasons }) : null,
  ].filter(Boolean).join(' ');
}

function formatValue(value: number | null, locale: string, metric: MasterDataMetric) {
  if (value == null) return '—';
  const options = metric === 'turnover'
    ? { minimumFractionDigits: 0, maximumFractionDigits: 3 }
    : { minimumFractionDigits: 0, maximumFractionDigits: 0 };
  return Number(value).toLocaleString(locale, options);
}

export default function MasterDataCopyPage() {
  const theme = useTheme();
  const { t } = useTranslation(['master-data', 'common', 'ops']);
  const locale = useLocale();
  const years = useYearOptions();
  const { hasLevel } = useAuth();
  const canManageCompanies = hasLevel('companies', 'admin') || hasLevel('budget_ops', 'admin');
  const canManageDepartments = hasLevel('departments', 'admin') || hasLevel('budget_ops', 'admin');

  const [sourceYear, setSourceYear] = React.useState<number>(years[0] ?? new Date().getFullYear());
  const [destinationYear, setDestinationYear] = React.useState<number>(years[1] ?? years[0] ?? new Date().getFullYear());
  const [selectedScopes, setSelectedScopes] = React.useState<ScopeOption[]>(['companies']);
  const [companyMetrics, setCompanyMetrics] = React.useState<MasterDataMetric[]>(['headcount', 'it_users', 'turnover']);
  // The dry run of the options on screen, or what the copy did, line by line.
  // `key` names the options it answers: after a change it stays on screen, under "Calculating…", until the next answer.
  const [outcome, setOutcome] = React.useState<{ mode: 'preview' | 'done'; response: MasterDataCopyResponse; key: string } | null>(null);
  // A failed preview, with the options and the try it ran with (`tryKey`, below).
  const [failedPreview, setPreviewError] = React.useState<{ key: string; failure: PreviewFailure } | null>(null);
  // A new try of a failed preview.
  const [attempt, setAttempt] = React.useState(0);
  // The result of a copy beside the pill, with the options it ran with.
  const [ran, setRan] = React.useState<{ key: string; ok: boolean; message: string } | null>(null);
  const [copying, setCopying] = React.useState(false);
  // The lines of one effect, or all of them; with the answer it was last chosen or kept on.
  const [pickedEffect, setPickedEffect] = React.useState<{ outcome: unknown; id: string } | null>(null);

  React.useEffect(() => {
    setSelectedScopes((prev) => {
      const allowed = prev.filter((scope) => (scope === 'companies' ? canManageCompanies : canManageDepartments));
      if (allowed.length > 0) return allowed;
      if (canManageCompanies) return ['companies'];
      if (canManageDepartments) return ['departments'];
      return [];
    });
  }, [canManageCompanies, canManageDepartments]);

  const includeCompanies = selectedScopes.includes('companies') && canManageCompanies;
  const includeDepartments = selectedScopes.includes('departments') && canManageDepartments;

  const { data: freezeData, isLoading: freezeLoading } = useFreezeState(destinationYear);
  const companiesFrozen = freezeData?.summary?.scopes.companies.frozen ?? false;
  const departmentsFrozen = freezeData?.summary?.scopes.departments.frozen ?? false;
  const blockedScopes: ScopeOption[] = [];
  if (includeCompanies && companiesFrozen) blockedScopes.push('companies');
  if (includeDepartments && departmentsFrozen) blockedScopes.push('departments');
  const hasFrozenBlocking = blockedScopes.length > 0;

  const disabledScopes: Record<ScopeOption, boolean> = React.useMemo(() => ({
    companies: !canManageCompanies,
    departments: !canManageDepartments,
  }), [canManageCompanies, canManageDepartments]);

  const handleScopeChange = (event: SelectChangeEvent<string[]>) => {
    const values = event.target.value as string[];
    setSelectedScopes(values.filter((v): v is ScopeOption => v === 'companies' || v === 'departments'));
  };

  const handleMetricChange = (event: SelectChangeEvent<string[]>) => {
    const values = (event.target.value as string[]).filter((v) => v === 'headcount' || v === 'it_users' || v === 'turnover');
    setCompanyMetrics(values as MasterDataMetric[]);
  };

  const buildPayload = React.useCallback((dryRun: boolean): MasterDataCopyRequest => ({
    sourceYear,
    destinationYear,
    includeCompanies,
    includeDepartments,
    companyMetrics: includeCompanies ? companyMetrics : [],
    dryRun,
  }), [sourceYear, destinationYear, includeCompanies, includeDepartments, companyMetrics]);

  // The lines left aside, counted by their reason.
  const skippedReasonsOf = React.useCallback((rows: GridRow[]) => {
    const counts = new Map<MasterDataCopyStatusKey, number>();
    for (const row of rows) {
      if (!row.skipped) continue;
      const key = masterDataCopyStatus(row);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].map(([key, count]) => `${t(`admin.copy.status.${key}`)}: ${count.toLocaleString(locale)}`).join(', ');
  }, [t, locale]);

  // The options on screen: an answer to other options (changed before it came back) is not shown.
  const optionsKey = JSON.stringify(buildPayload(false));
  const optionsKeyRef = React.useRef(optionsKey);
  optionsKeyRef.current = optionsKey;
  // A new try of a failed preview calls for another answer.
  const tryKey = `${attempt}:${optionsKey}`;
  const previewError = failedPreview?.key === tryKey ? failedPreview.failure : null;
  // A copy's result goes on the first drawing with other options, whatever changed them; its image stays
  // whole under "Calculating…" until the next answer, never again as an answer, even when the options
  // come back to those of the copy.
  if (ran && ran.key !== optionsKey) setRan(null);
  // `''` names no options: the lines it keeps can never be taken for an answer again.
  if (outcome?.mode === 'done' && outcome.key !== '' && outcome.key !== optionsKey) setOutcome({ ...outcome, key: '' });
  const result = ran?.key === optionsKey ? { ok: ran.ok, message: ran.message } : null;

  const optionsIncomplete = selectedScopes.length === 0 || (!includeCompanies && !includeDepartments);
  const metricsMissing = includeCompanies && companyMetrics.length === 0;
  // A copy of a year onto itself writes nothing new: judged here, nothing is sent.
  const sameYear = sourceYear === destinationYear;
  const canPreview = !optionsIncomplete && !metricsMissing && !sameYear && !hasFrozenBlocking && !freezeLoading;

  // The preview runs by itself once the options are complete, and again on each change; an answer to
  // options changed meanwhile is not shown.
  React.useEffect(() => {
    if (!canPreview) return undefined;
    // Only the request of this run answers: a later run (other options, or the same ones again) drops it.
    let live = true;
    const sentFor = optionsKey;
    const sentTry = tryKey;
    copyMasterData(buildPayload(true)).then(
      (response) => { if (live) setOutcome({ mode: 'preview', response, key: sentFor }); },
      (err: unknown) => {
        if (live) {
          // A failure lets go of every line held: the next wait shows none until its own answer.
          setOutcome(null);
          setPreviewError({
            key: sentTry,
            failure: previewFailure(err, t, { fallback: t('admin.copy.previewFailed'), refused: t('ops:operations.previewRefused') }),
          });
        }
      },
    );
    return () => { live = false; };
    // `tryKey` names the options and the try; `buildPayload` and `t` follow them.
  }, [tryKey, canPreview]);

  const runCopy = async () => {
    const sentFor = optionsKey;
    setCopying(true);
    setRan(null);
    try {
      const response = await copyMasterData(buildPayload(false));
      if (optionsKeyRef.current !== sentFor) return;
      // What the copy did stays beside the pill, and in the grid, until an option changes; a line it
      // could not write is among the lines skipped, with its reason.
      setRan({
        key: sentFor,
        ok: (response.errors ?? []).length === 0,
        message: copyResultMessage(t, {
          written: response.summary.processed,
          year: destinationYear,
          skipped: response.summary.skipped,
          reasons: skippedReasonsOf(response.results),
        }),
      });
      setOutcome({ mode: 'done', response, key: sentFor });
    } catch (err: unknown) {
      if (optionsKeyRef.current !== sentFor) return;
      // A frozen destination or another refusal of the server, beside the pill.
      setRan({ key: sentFor, ok: false, message: getApiErrorMessage(err, t, t('admin.copy.operationFailed')) });
    } finally {
      setCopying(false);
    }
  };

  // The answer of the options on screen; while the next one is calculated (or the destination's freeze
  // read), the former answer stays entire under "Calculating…". No preview to come: no line. Both are
  // computed in the render, so the first drawing after a change already waits.
  const fresh = !!outcome && outcome.key === optionsKey;
  const waiting = !fresh && !previewError && (canPreview || (freezeLoading && !optionsIncomplete && !metricsMissing && !sameYear));
  // A failed preview shows no line: the former ones answer other options.
  const rows = React.useMemo(() => (fresh || waiting ? outcome?.response.results ?? [] : []), [outcome, fresh, waiting]);
  // The grid shows what the copy did, with the options of the copy, and whole under "Calculating…"
  // until the next answer.
  const done = (fresh || waiting) && outcome?.mode === 'done';
  // The wait lasts until the grid has drawn the answer it was given (`OperationGrid`, `onDrawn`): meanwhile
  // nothing outside the grid moves to the new answer.
  const drawKey = fresh || waiting ? operationImageKey(outcome) : undefined;
  const [drawnKey, setDrawnKey] = React.useState<string | null>(null);
  const painting = !!drawKey && drawKey !== drawnKey;
  const settling = waiting || painting;
  const columns = React.useMemo<OperationColumnDef[]>(() => [
    // The name first, as the line on the budget copy: pinned on the left, it keeps its place.
    {
      field: 'entityName',
      headerName: t('admin.copy.columns.name'),
      fit: { kind: 'name', min: 220 },
      valueGetter: (params) => copyEntityLabel(t, params.data),
    },
    {
      field: 'entityType',
      headerName: t('admin.copy.columns.type'),
      fit: { kind: 'value' },
      valueFormatter: (params) => (params.value === 'company' ? t('admin.copy.entityTypes.company') : t('admin.copy.entityTypes.department')),
    },
    {
      field: 'metric',
      headerName: t('admin.copy.columns.metric'),
      fit: { kind: 'label', share: 'method' },
      valueFormatter: (params) => metricLabel(params.value as MasterDataMetric, t),
    },
    {
      field: 'sourceValue',
      headerName: t('admin.copy.columns.sourceValue'),
      ...valueColumn,
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
    },
    {
      field: 'destinationValue',
      headerName: t('admin.copy.columns.currentDestination'),
      ...valueColumn,
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
    },
    {
      field: 'newValue',
      headerName: t('admin.copy.columns.newValue'),
      ...valueColumn,
      fit: { kind: 'amount', strong: true },
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
      // What changes stands out, in bold: a value written over another one, or into an empty cell.
      cellStyle: (params): CellStyle => ({
        fontWeight: params.data && !params.data.skipped && params.data.newValue !== params.data.destinationValue ? '500' : '400',
      }),
    },
    {
      field: 'reason',
      headerName: t('admin.copy.columns.status'),
      fit: { kind: 'label', share: 'status' },
      valueGetter: (params) => {
        if (!params.data) return '';
        return t(`admin.copy.status.${done && !params.data.skipped ? 'copied' : masterDataCopyStatus(params.data)}`);
      },
    },
  ], [locale, t, done]);
  const counts = React.useMemo(() => Object.fromEntries(EFFECTS.map((id) => [id, rows.filter((row) => effectOf(row) === id).length])) as Record<Effect, number>, [rows]);
  const effects = React.useMemo(
    () => EFFECTS.map((id) => ({ id, label: t(`admin.copy.effects.${done && id !== 'skip' ? `${id}Done` : id}`), count: counts[id] })),
    [counts, done, t],
  );
  // While the next answer is calculated, the filters stay in place, inactive, and keep their lines.
  const effect = outcome && pickedEffect ? pickedEffect.id : ALL_EFFECTS;
  const activeEffect = shownEffect(effect, effects, fresh || waiting);
  // The effect chosen stays chosen from one image to the next while the new image has its lines; else it goes,
  // and the grid shows every line.
  if (pickedEffect && outcome && (fresh || waiting) && pickedEffect.outcome !== outcome) setPickedEffect(activeEffect === pickedEffect.id ? { outcome, id: pickedEffect.id } : null);
  const shownRows = React.useMemo(
    () => (activeEffect === ALL_EFFECTS ? rows : rows.filter((row) => effectOf(row) === activeEffect)),
    [rows, activeEffect],
  );
  const ready = counts.copy + counts.replace;
  // A line the copy leaves as it is reads in grey.
  const rowStyle = React.useMemo(() => (params: RowClassParams): RowStyle | undefined => (
    params.data && effectOf(params.data as GridRow) === 'skip' ? { color: theme.palette.kanap.text.tertiary } : undefined
  ), [theme]);

  // What the copy will do, in one sentence: the values written, those they replace, the lines left aside.
  const bilan = [
    ready > 0 && (counts.replace > 0
      ? t('admin.copy.bilan.writeReplacing', { count: ready, replaced: counts.replace, year: destinationYear })
      : t('admin.copy.bilan.write', { count: ready, year: destinationYear })),
    counts.skip > 0 && t('admin.copy.bilan.notCopied', { count: counts.skip }),
    ready > 0 && t('admin.copy.bilan.undo'),
  ].filter(Boolean).join(' ');

  let summary: React.ReactNode;
  if (optionsIncomplete) summary = t('admin.copy.bilan.chooseData');
  else if (metricsMissing) summary = t('admin.copy.selectMetricWarning');
  else if (sameYear) summary = t('admin.copy.sameYear');
  // The frozen year says it above.
  else if (hasFrozenBlocking) summary = '';
  else if (previewError) {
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
  } else if (!fresh || painting) summary = t('ops:operations.calculating');
  // Once copied, the result under the summary says what the copy did.
  else if (done) summary = '';
  else if (rows.length === 0) summary = t('admin.copy.nothingToCopy', { year: sourceYear });
  else summary = bilan;

  const disableActions = copying || !canPreview || painting;
  // Outside the grid, the answer it has drawn: the filters and their counts, the result.
  const outside = { filtersShown: fresh || waiting, effects, effect, result };
  const drawnOutside = useLastDefined(painting ? undefined : outside) ?? outside;

  return (
    <SettingsPage
      title={t('admin.copy.title')}
      // Every line, under the panel and as wide as the content area.
      wide={(
        <Stack spacing={1.5}>
          {drawnOutside.filtersShown && (
            <OperationEffectFilters
              ariaLabel={t('ops:operations.effects.label')}
              allLabel={t('ops:operations.effects.all')}
              effects={drawnOutside.effects}
              value={drawnOutside.effect}
              onChange={(id) => setPickedEffect(outcome ? { outcome, id } : null)}
              disabled={settling}
            />
          )}
          <OperationGrid
            rowData={shownRows}
            columns={columns}
            pinnedColumn="entityName"
            suppressRowClickSelection
            getRowStyle={rowStyle}
            loading={settling}
            drawKey={drawKey}
            onDrawn={setDrawnKey}
          />
        </Stack>
      )}
    >
      <OperationPanel
        options={
          <>
            <ReportFilter label={t('admin.copy.sourceYear')} width={120}>
              <TextField
                select
                size="small"
                value={sourceYear}
                onChange={(e) => setSourceYear(Number(e.target.value))}
                SelectProps={{ MenuProps: reportFilterMenuProps }}
                disabled={copying}
                inputProps={{ 'aria-label': t('admin.copy.sourceYear') }}
                sx={reportFilterSelectSx}
              >
                {years.map((year) => (
                  <MenuItem key={year} value={year} sx={drawerMenuItemSx}>{year}</MenuItem>
                ))}
              </TextField>
            </ReportFilter>
            <ReportFilter label={t('admin.copy.dataSources')} width={200}>
              <TextField
                select
                size="small"
                value={selectedScopes}
                onChange={(event) => handleScopeChange(event as SelectChangeEvent<string[]>)}
                SelectProps={{
                  multiple: true,
                  MenuProps: reportFilterMenuProps,
                  renderValue: (selected) => (selected as string[]).map((value) => value === 'companies' ? t('admin.freeze.scopeCompanies') : t('admin.freeze.scopeDepartments')).join(', '),
                }}
                disabled={copying}
                inputProps={{ 'aria-label': t('admin.copy.dataSources') }}
                sx={reportFilterSelectSx}
              >
                <MenuItem value="companies" disabled={disabledScopes.companies} sx={drawerMenuItemSx}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>{t('admin.freeze.scopeCompanies')}</span>
                    {disabledScopes.companies && <Typography component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('admin.copy.noAdminAccess')}</Typography>}
                  </Stack>
                </MenuItem>
                <MenuItem value="departments" disabled={disabledScopes.departments} sx={drawerMenuItemSx}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <span>{t('admin.freeze.scopeDepartments')}</span>
                    {disabledScopes.departments && <Typography component="span" sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('admin.copy.noAdminAccess')}</Typography>}
                  </Stack>
                </MenuItem>
              </TextField>
            </ReportFilter>
            <ReportFilter label={t('admin.copy.destinationYear')} width={120}>
              <TextField
                select
                size="small"
                value={destinationYear}
                onChange={(e) => setDestinationYear(Number(e.target.value))}
                SelectProps={{ MenuProps: reportFilterMenuProps }}
                disabled={copying}
                inputProps={{ 'aria-label': t('admin.copy.destinationYear') }}
                sx={reportFilterSelectSx}
              >
                {years.map((year) => (
                  <MenuItem key={year} value={year} sx={drawerMenuItemSx}>{year}</MenuItem>
                ))}
              </TextField>
            </ReportFilter>
            {includeCompanies && (
              <ReportFilter label={t('admin.copy.companyMetrics')} width={220}>
                <TextField
                  select
                  size="small"
                  value={companyMetrics}
                  onChange={(event) => handleMetricChange(event as SelectChangeEvent<string[]>)}
                  SelectProps={{
                    multiple: true,
                    MenuProps: reportFilterMenuProps,
                    renderValue: (selected) => (selected as MasterDataMetric[]).map((m) => metricLabel(m, t)).join(', '),
                  }}
                  disabled={copying}
                inputProps={{ 'aria-label': t('admin.copy.companyMetrics') }}
                  sx={reportFilterSelectSx}
                >
                  {COMPANY_METRIC_KEYS.map((option) => (
                    <MenuItem key={option.value} value={option.value} sx={drawerMenuItemSx}>{t(option.labelKey)}</MenuItem>
                  ))}
                </TextField>
              </ReportFilter>
            )}
          </>
        }
        // The preview of these parameters, written by the server (the dry run again): CSV or Excel.
        exportSlot={(
          <ReportExportButton
            url="/master-data-operations/copy/export"
            params={{
              sourceYear,
              destinationYear,
              includeCompanies: String(includeCompanies),
              includeDepartments: String(includeDepartments),
              companyMetrics: includeCompanies ? companyMetrics.join(',') : '',
            }}
            fileBase={`master-data-copy-${sourceYear}-${destinationYear}`}
            // Only the lines read for the options on screen: not former ones, nor a failed preview, nor what a copy did.
            disabled={disableActions || !fresh || !!previewError || done || rows.length === 0}
          />
        )}
        notices={hasFrozenBlocking ? (
          <Alert severity="error">
            {blockedScopes.map((scope) => scope === 'companies'
              ? t('admin.copy.frozenCompanies', { year: destinationYear })
              : t('admin.copy.frozenDepartments', { year: destinationYear })
            ).join(' ')}
          </Alert>
        ) : undefined}
        summary={summary}
        action={{
          label: t('admin.copy.copyDataBtn'),
          busyLabel: t('admin.copy.copyingBtn'),
          intent: 'danger',
          busy: copying,
          disabled: disableActions || !fresh || done || !!previewError || ready === 0,
          confirm: {
            title: t('admin.copy.confirmTitle', { source: sourceYear, destination: destinationYear }),
            message: bilan,
            cancelLabel: t('common:buttons.cancel'),
          },
          onRun: runCopy,
        }}
        // A result goes with the option change at once; one that comes shows with the image it goes with.
        result={result && drawnOutside.result}
      />
    </SettingsPage>
  );
}
