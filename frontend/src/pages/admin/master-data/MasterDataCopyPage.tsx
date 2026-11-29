import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Button,
  Link,
  MenuItem,
  SelectChangeEvent,
  Stack,
  TextField,
  Typography,
  useTheme,
} from '@mui/material';
import type { ColDef, CellStyle } from 'ag-grid-community';
import { ReportFilter, reportFilterMenuProps, reportFilterSelectSx } from '../../../components/reports/ReportLayout';
import ReportExportButton from '../../../components/reports/ReportExportButton';
import { SettingsPage } from '../../../components/settings/SettingsPage';
import { SettingsSection } from '../../../components/settings/SettingsSection';
import { OperationPanel } from '../../../components/settings/OperationPanel';
import OperationGrid from '../../../components/settings/OperationGrid';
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
 * The smallest widths of the full grid's columns, on 10 px of cell padding: together they need 882 px. A
 * value stays on one line and keeps its width beside its header; "Chiffre d'affaires" holds on one line in
 * the metric, "Société" in the type; longer texts wrap, the status widening to a line or two at most. The
 * name takes the room left.
 */
const COLUMN_WIDTH = { type: 80, name: 220, metric: 124, value: 112, status: 120, statusMax: 320 } as const;
const valueColumn = { width: COLUMN_WIDTH.value, minWidth: COLUMN_WIDTH.value, type: 'rightAligned' } as const;
const wrapped = { wrapText: true, autoHeight: true } as const;

type GridRow = MasterDataCopyResultItem;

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
  const [previewData, setPreviewData] = React.useState<GridRow[]>([]);
  const [summary, setSummary] = React.useState<MasterDataCopyResponse['summary'] | null>(null);
  const [result, setResult] = React.useState<{ ok: boolean; message: string } | null>(null);
  // The operation on its way: the dry run or the copy.
  const [running, setRunning] = React.useState<'dryRun' | 'copy' | null>(null);
  const [hasPreview, setHasPreview] = React.useState<boolean>(false);
  // The copy ran: the result says what it did; the preview, which described the destination before it, is gone.
  const [copied, setCopied] = React.useState<boolean>(false);
  // The grid of every line, under the panel: opened from the preview.
  const [showAll, setShowAll] = React.useState(false);

  React.useEffect(() => {
    setSelectedScopes((prev) => {
      const allowed = prev.filter((scope) => (scope === 'companies' ? canManageCompanies : canManageDepartments));
      if (allowed.length > 0) return allowed;
      if (canManageCompanies) return ['companies'];
      if (canManageDepartments) return ['departments'];
      return [];
    });
  }, [canManageCompanies, canManageDepartments]);

  React.useEffect(() => {
    setPreviewData([]);
    setSummary(null);
    setHasPreview(false);
    setCopied(false);
    setResult(null);
  }, [sourceYear, destinationYear, selectedScopes, companyMetrics]);

  const includeCompanies = selectedScopes.includes('companies') && canManageCompanies;
  const includeDepartments = selectedScopes.includes('departments') && canManageDepartments;

  const { data: freezeData, isLoading: freezeLoading } = useFreezeState(destinationYear);
  const companiesFrozen = freezeData?.summary?.scopes.companies.frozen ?? false;
  const departmentsFrozen = freezeData?.summary?.scopes.departments.frozen ?? false;
  const blockedScopes: ScopeOption[] = [];
  if (includeCompanies && companiesFrozen) blockedScopes.push('companies');
  if (includeDepartments && departmentsFrozen) blockedScopes.push('departments');
  const hasFrozenBlocking = blockedScopes.length > 0;

  const columns = React.useMemo<ColDef[]>(() => [
    // The name first, as the line on the budget copy: pinned on the left, it keeps its place.
    {
      field: 'entityName',
      headerName: t('admin.copy.columns.name'),
      flex: 1,
      minWidth: COLUMN_WIDTH.name,
      valueGetter: (params) => copyEntityLabel(t, params.data),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : undefined,
    },
    {
      field: 'entityType',
      headerName: t('admin.copy.columns.type'),
      width: COLUMN_WIDTH.type,
      ...wrapped,
      valueFormatter: (params) => (params.value === 'company' ? t('admin.copy.entityTypes.company') : t('admin.copy.entityTypes.department')),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : undefined,
    },
    {
      field: 'metric',
      headerName: t('admin.copy.columns.metric'),
      width: COLUMN_WIDTH.metric,
      ...wrapped,
      valueFormatter: (params) => metricLabel(params.value as MasterDataMetric, t),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : undefined,
    },
    {
      field: 'sourceValue',
      headerName: t('admin.copy.columns.sourceValue'),
      ...valueColumn,
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : undefined,
    },
    {
      field: 'destinationValue',
      headerName: t('admin.copy.columns.currentDestination'),
      ...valueColumn,
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : undefined,
    },
    {
      field: 'newValue',
      headerName: t('admin.copy.columns.newValue'),
      ...valueColumn,
      valueFormatter: (params) => formatValue(params.value ?? null, locale, params.data.metric),
      cellStyle: (params): CellStyle => {
        if (params.data?.skipped) {
          return {
            color: theme.palette.warning.dark,
            backgroundColor: theme.palette.warning[50] || theme.palette.action.hover,
            fontWeight: '500',
          };
        }
        return { fontWeight: '500' };
      },
    },
    {
      field: 'reason',
      headerName: t('admin.copy.columns.status'),
      flex: 0.5,
      minWidth: COLUMN_WIDTH.status,
      maxWidth: COLUMN_WIDTH.statusMax,
      ...wrapped,
      valueGetter: (params) => (params.data ? t(`admin.copy.status.${masterDataCopyStatus(params.data)}`) : ''),
      cellStyle: (params) => params.data?.skipped ? { color: theme.palette.warning.dark } : { color: theme.palette.success.dark },
    },
  ], [locale, t, theme]);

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

  const runOperation = async (dryRun: boolean) => {
    const sentFor = optionsKey;
    setRunning(dryRun ? 'dryRun' : 'copy');
    setResult(null);
    try {
      const response = await copyMasterData(buildPayload(dryRun));
      if (optionsKeyRef.current !== sentFor) return;
      if (!dryRun) {
        // What the copy did stays beside the pill until an option changes or a new dry run; a line
        // it could not write is among the lines skipped, with its reason.
        setResult({
          ok: (response.errors ?? []).length === 0,
          message: copyResultMessage(t, {
            written: response.summary.processed,
            year: destinationYear,
            skipped: response.summary.skipped,
            reasons: skippedReasonsOf(response.results),
          }),
        });
        setPreviewData([]);
        setSummary(null);
        setHasPreview(false);
        setShowAll(false);
        setCopied(true);
        return;
      }
      setPreviewData(response.results);
      setSummary(response.summary);
      setHasPreview(true);
      setCopied(false);
    } catch (err: unknown) {
      if (optionsKeyRef.current !== sentFor) return;
      // A frozen destination or another refusal of the server, beside the pill.
      setResult({ ok: false, message: getApiErrorMessage(err, t, t('admin.copy.operationFailed')) });
    } finally {
      setRunning(null);
    }
  };

  const isProcessing = running !== null;
  const disableActions =
    isProcessing ||
    selectedScopes.length === 0 ||
    (!includeCompanies && !includeDepartments) ||
    (includeCompanies && companyMetrics.length === 0) ||
    hasFrozenBlocking ||
    freezeLoading;

  const ready = summary?.processed ?? 0;
  // The values of the destination year the copy writes over: a value it leaves as it is is not one.
  const replaced = React.useMemo(
    () => previewData.filter((row) => !row.skipped && row.destinationValue != null && row.destinationValue !== row.newValue).length,
    [previewData],
  );
  const skippedReasons = React.useMemo(() => skippedReasonsOf(previewData), [previewData, skippedReasonsOf]);

  const bothScopes = includeCompanies && includeDepartments;
  const formatRowValue = (row: GridRow, value: number | null) => formatValue(value, locale, row.metric);
  const previewRows = previewData.map((row, index) => ({
    id: `${row.entityType}:${row.entityId}:${row.metric}:${index}`,
    cells: {
      type: row.entityType === 'company' ? t('admin.copy.entityTypes.company') : t('admin.copy.entityTypes.department'),
      name: copyEntityLabel(t, row),
      metric: metricLabel(row.metric, t),
      current: formatRowValue(row, row.destinationValue),
      next: formatRowValue(row, row.newValue),
      status: t(`admin.copy.status.${masterDataCopyStatus(row)}`),
    },
  }));

  const allLinesLink = hasPreview && previewData.length > 0 ? (
    <Link component="button" type="button" onClick={() => setShowAll((open) => !open)} aria-expanded={showAll} sx={{ fontSize: 13 }}>
      {t(showAll ? 'admin.copy.hideAllLines' : 'admin.copy.showAllLines', { count: previewData.length })}
    </Link>
  ) : undefined;

  let message: React.ReactNode;
  if (running === 'dryRun' && !hasPreview) message = t('admin.copy.processing');
  else if (!hasPreview && !copied) message = t('admin.copy.dryRunHint');
  // Only a dry run that answered no line: after a copy, the result beside the pill says what it did.
  else if (hasPreview && previewData.length === 0) message = t('admin.copy.nothingToCopy', { year: sourceYear });

  const consequence = hasPreview && !copied && ready > 0
    ? (replaced > 0
      ? t('admin.copy.replaceWarning', { count: replaced, year: destinationYear })
      : t('admin.copy.writeWarning', { count: ready, year: destinationYear }))
    : undefined;

  return (
    <SettingsPage
      title={t('admin.copy.title')}
      // Every line, under the panel and as wide as the content area.
      wide={showAll && hasPreview && (
        <SettingsSection variant="flat" title={t('admin.copy.allLinesTitle')}>
          <OperationGrid rowData={previewData} columns={columns} pinnedColumn="entityName" suppressRowClickSelection />
        </SettingsSection>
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
                disabled={isProcessing}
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
                disabled={isProcessing}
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
                disabled={isProcessing}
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
                  disabled={isProcessing}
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
            disabled={disableActions || copied}
          />
        )}
        notices={(hasFrozenBlocking || (includeCompanies && companyMetrics.length === 0)) ? (
          <Stack spacing={1}>
            {hasFrozenBlocking && (
              <Alert severity="error">
                {blockedScopes.map((scope) => scope === 'companies'
                  ? t('admin.copy.frozenCompanies', { year: destinationYear })
                  : t('admin.copy.frozenDepartments', { year: destinationYear })
                ).join(' ')}
              </Alert>
            )}
            {includeCompanies && companyMetrics.length === 0 && (
              <Alert severity="warning">{t('admin.copy.selectMetricWarning')}</Alert>
            )}
          </Stack>
        ) : undefined}
        message={message}
        stats={hasPreview && summary && previewData.length > 0 ? [
          { label: t('admin.copy.summary.totalRows'), value: summary.totalItems.toLocaleString(locale) },
          { label: t('admin.copy.summary.readyToCopy'), value: summary.processed.toLocaleString(locale) },
          {
            label: t('admin.copy.summary.skipped'),
            value: (
              <>
                {summary.skipped.toLocaleString(locale)}
                {skippedReasons && (
                  <Typography component="span" sx={{ ml: 1, fontSize: 12, fontWeight: 400, color: 'kanap.text.tertiary' }}>{skippedReasons}</Typography>
                )}
              </>
            ),
          },
        ] : undefined}
        preview={hasPreview && previewData.length > 0 ? {
          columns: [
            ...(bothScopes ? [{ key: 'type', label: t('admin.copy.columns.type') }] : []),
            { key: 'name', label: t('admin.copy.columns.name') },
            { key: 'metric', label: t('admin.copy.columns.metric') },
            { key: 'current', label: t('admin.copy.columns.currentDestination'), align: 'right' as const },
            { key: 'next', label: t('admin.copy.columns.newValue'), align: 'right' as const },
            { key: 'status', label: t('admin.copy.columns.status') },
          ],
          // The page's order (company, then metric): the metrics mix units, a sort by amount would mean nothing.
          rows: previewRows,
          allLines: allLinesLink,
        } : undefined}
        consequence={consequence}
        secondaryActions={(
          <Button variant="action" onClick={() => void runOperation(true)} disabled={disableActions}>
            {running === 'dryRun' ? t('admin.copy.processing') : t('admin.copy.dryRunBtn')}
          </Button>
        )}
        action={{
          label: t('admin.copy.copyDataBtn'),
          busyLabel: t('admin.copy.copyingBtn'),
          intent: 'danger',
          busy: running === 'copy',
          disabled: disableActions || !hasPreview || copied || ready === 0,
          confirm: {
            title: t('admin.copy.confirmTitle', { source: sourceYear, destination: destinationYear }),
            message: consequence,
            cancelLabel: t('common:buttons.cancel'),
          },
          onRun: () => runOperation(false),
        }}
        result={result}
      />
    </SettingsPage>
  );
}
