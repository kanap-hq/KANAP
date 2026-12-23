import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import { Alert, Box, Button, Tooltip, Stack, Typography } from '@mui/material';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import api from '../api';
import PageHeader from '../components/PageHeader';
import ServerDataGrid, { EnhancedColDef, StatusScope, type ListRequest } from '../components/ServerDataGrid';
import CsvExportDialog from '../components/csv/CsvExportDialog';
import CsvImportDialog from '../components/csv/CsvImportDialog';
import DeleteSelectedButton, { type DeleteCheck } from '../components/DeleteSelectedButton';
import { ChipToggleContextLine } from '../components/ChipToggleBar';
import { useAuth } from '../auth/AuthContext';
import { LinkCellRenderer } from '../components/grid/renderers';
import { useLocale } from '../i18n/useLocale';
import { formatShortInstantDate } from '../lib/dateFormat';
import { ANALYTICS_AXES_QUERY_KEY, useAnalyticsAxes } from '../hooks/useAnalyticsAxes';
import {
  ANALYTICS_LINKED_FIELDS_KEY,
  ANALYTICS_VALUE_ORDER_SORT,
  ANALYTICS_VALUES_ENDPOINT,
  getAnalyticsLinkedFields,
  isAnalyticsActive,
  type AnalyticsValue,
  type RecommendedDimensionResult,
} from '../services/analytics';
import AnalyticsDimensionChipBar from './analytics/AnalyticsDimensionChipBar';
import AnalyticsValueOrderDialog from './analytics/AnalyticsValueOrderDialog';
import { ANALYTICS_DIMENSIONS_PATH, ANALYTICS_LIST_PATH, linkedFieldLabel, linkedValueText, valuesInUseMessage } from './analytics/analyticsFields';
import ForbiddenPage from './ForbiddenPage';
import { statusColumnProps } from '../components/grid/statusColumn';
import { lineTypeUsageColumnProps } from '../components/grid/lineTypeUsageColumn';
import { ImportLabel } from '../components/csv/importFiles';

// The dimension's own order (position, then name), as pickers and filters offer the values.
const DEFAULT_SORT = ANALYTICS_VALUE_ORDER_SORT;
const DEFAULT_SORT_SPEC = { field: 'sort_order', direction: 'ASC' } as const;
/** An empty linked value cell: the grey dash of the lists. */
const EMPTY_CELL = '—';


/**
 * The check before a values delete (`POST /analytics-categories/delete-check`): nothing is refused,
 * and the values budget lines use (`forced`, counted per nature) make the delete a forced one.
 */
async function valuesDeleteCheck(t: TFunction, ids: string[]): Promise<DeleteCheck> {
  type Forced = { usages?: Array<{ type: string; total: number }> };
  const res = await api.post<{ refused?: DeleteCheck['refused']; forced?: Forced[]; linked_values?: number }>(`${ANALYTICS_VALUES_ENDPOINT}/delete-check`, { ids });
  const total = (value: Forced, type: string) => value.usages?.find((usage) => usage.type === type)?.total ?? 0;
  const message = valuesInUseMessage(t, (res.data?.forced ?? []).map((value) => ({
    opex_count: total(value, 'opex_lines'),
    capex_count: total(value, 'capex_lines'),
  })));
  // The linked values the values carry, and those of other values that point to them, go too.
  const linked = Number(res.data?.linked_values ?? 0);
  const linkedText = linked > 0 ? t('analytics.forceDelete.linkedValues', { count: linked }) : null;
  return {
    refused: res.data?.refused ?? [],
    ...(message ? { warning: message, confirmLabel: t('analytics.forceDelete.confirmAnyway'), forceKey: 'force' } : {}),
    ...(linkedText ? { warning: [message ?? t('common:delete.cannotUndo'), linkedText].join(' ') } : {}),
  };
}

export default function AnalyticsCategoriesPage() {
  const { hasLevel } = useAuth();
  if (!hasLevel('analytics', 'reader')) return <ForbiddenPage resource="analytics" level="reader" />;
  return <AnalyticsValuesList />;
}

function AnalyticsValuesList() {
  const { t } = useTranslation(['master-data', 'common']);
  const locale = useLocale();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { hasLevel } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const axes = useAnalyticsAxes();

  const canCreate = hasLevel('analytics', 'member');
  const canAdmin = hasLevel('analytics', 'admin');

  // `?axis=` picks the dimension; absent or unknown, the first enabled one (else the first).
  const requestedAxisId = searchParams.get('axis');
  const selectedAxis = (requestedAxisId ? axes.byId.get(requestedAxisId) : undefined)
    ?? axes.enabled[0]
    ?? axes.axes[0]
    ?? null;
  const selectedAxisId = selectedAxis?.id ?? null;

  const [refreshKey, setRefreshKey] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  // The list on screen: the CSV export follows it.
  const [listRequest, setListRequest] = useState<ListRequest | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [reorderOpen, setReorderOpen] = useState(false);
  const [selectedRows, setSelectedRows] = useState<AnalyticsValue[]>([]);
  /** What the last "Add recommended dimensions" created, until dismissed. */
  const [recommendedMessage, setRecommendedMessage] = useState<string | null>(null);
  /** The grid's row count (its filters and status scope apply), once a page has loaded. */
  const [valueTotal, setValueTotal] = useState<number | null>(null);
  const gridApiRef = useRef<any>(null);
  const lastQueryRef = useRef<{ sort: string; q: string; filters: any; statusScope?: StatusScope } | null>(null);

  // The selected values used by budget lines (the list rows carry their counts): the delete asks "Delete anyway".
  const forceDeleteMessage = useMemo(() => valuesInUseMessage(t, selectedRows), [selectedRows, t]);

  // A selection never spans two dimensions.
  useEffect(() => {
    setSelectedRows([]);
    setValueTotal(null);
    // Changing the dimension opens the grid again: the one it held is destroyed by the time this
    // runs, and a destroyed grid takes the call as a warning, it does not throw.
    const gridApi = gridApiRef.current;
    if (gridApi && !gridApi.isDestroyed?.()) gridApi.deselectAll?.();
  }, [selectedAxisId]);

  // Every value of the dimension, disabled ones included: Reorder needs two.
  const { data: dimensionValueCount } = useQuery({
    queryKey: ['analytics-categories', 'count', selectedAxisId],
    queryFn: async () => {
      const res = await api.get<{ total: number }>(ANALYTICS_VALUES_ENDPOINT, {
        params: { axis_id: selectedAxisId, includeDisabled: '1', limit: 1 },
      });
      return Number(res.data?.total ?? 0);
    },
    enabled: canCreate && !!selectedAxisId,
  });

  const refresh = useCallback(() => {
    setRefreshKey((k) => k + 1);
    void queryClient.invalidateQueries({ queryKey: ['analytics-categories'] });
    void queryClient.invalidateQueries({ queryKey: ['analytics-ids'] });
    void queryClient.invalidateQueries({ queryKey: ANALYTICS_AXES_QUERY_KEY });
  }, [queryClient]);

  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    const state = lastQueryRef.current;
    sp.set('sort', state?.sort || DEFAULT_SORT);
    if (state?.q) sp.set('q', state.q);
    if (state?.filters && Object.keys(state.filters).length > 0) sp.set('filters', JSON.stringify(state.filters));
    // The grid's status scope and dimension, so prev/next in the workspace walks the same set.
    if (state?.statusScope) sp.set('scope', state.statusScope);
    if (selectedAxisId) sp.set('axis', selectedAxisId);
    return sp;
  }, [selectedAxisId]);

  const getWorkspaceHref = useCallback(
    (row: AnalyticsValue) => (row?.id ? `${ANALYTICS_LIST_PATH}/${row.id}/overview?${buildWorkspaceSearch().toString()}` : null),
    [buildWorkspaceSearch],
  );

  const onRecommendedAdded = useCallback((result: { created: RecommendedDimensionResult[] }) => {
    const names = result.created.map((item) => item.name).filter(Boolean).join(', ');
    setRecommendedMessage(result.created.length > 0
      ? t('analytics.recommended.created', { count: result.created.length, names })
      : t('analytics.recommended.nothingCreated'));
  }, [t]);

  const selectAxis = useCallback((axisId: string) => {
    const next = new URLSearchParams(searchParams);
    next.set('axis', axisId);
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  // The fields the dimension fills: one column each, after the description (display only).
  const { data: linkedFields = [], isFetched: linkedFieldsFetched } = useQuery({
    queryKey: ANALYTICS_LINKED_FIELDS_KEY,
    queryFn: getAnalyticsLinkedFields,
    enabled: !!selectedAxisId,
  });
  const dimensionFields = useMemo(
    () => linkedFields.filter((field) => field.axis_id === selectedAxisId),
    [linkedFields, selectedAxisId],
  );

  const columns = useMemo<EnhancedColDef<AnalyticsValue>[]>(() => {
    const link = (params: any) => (
      <LinkCellRenderer
        {...params}
        linkType="internal"
        getHref={getWorkspaceHref}
        onNavigate={(href) => navigate(href)}
      />
    );
    const linkedColumns: EnhancedColDef<AnalyticsValue>[] = dimensionFields.map((field) => ({
      colId: `linked_${field.id}`,
      headerName: linkedFieldLabel(t, axes, field),
      width: 180,
      sortable: false,
      filter: false,
      valueGetter: (p: any) => linkedValueText(t, (p.data as AnalyticsValue | undefined)?.linked_values?.find((value) => value.field_id === field.id)),
      cellRenderer: (params: any) => link({ ...params, emptyText: EMPTY_CELL }),
    }));
    return [
      {
        // The value's position in its dimension.
        field: 'sort_order',
        headerName: t('analytics.fields.order'),
        width: 90,
        filter: false,
        cellRenderer: link,
      },
      {
        field: 'name',
        headerName: t('shared.columns.name'),
        flex: 1,
        minWidth: 200,
        required: true,
        cellRenderer: link,
      },
      {
        field: 'description',
        headerName: t('shared.columns.description'),
        flex: 1,
        cellRenderer: link,
      },
      ...linkedColumns,
      {
        field: 'status',
        headerName: t('shared.columns.status'),
        width: 140,
        ...statusColumnProps(t),
        cellRenderer: link,
      },
      {
        // The lines that may choose the value; blank is OPEX and CAPEX.
        field: 'applies_to',
        headerName: t('shared.lineTypeUsage.label'),
        width: 150,
        ...lineTypeUsageColumnProps(t),
        cellRenderer: link,
      },
      {
        field: 'updated_at',
        headerName: t('shared.columns.updated'),
        width: 200,
        filter: 'agDateColumnFilter',
        valueFormatter: (p: any) => formatShortInstantDate(p.value as string | null, locale),
        cellRenderer: link,
      },
    ];
  }, [axes, dimensionFields, getWorkspaceHref, locale, navigate, t]);

  // A disabled dimension takes no new value; the button says why instead of opening a form on another one.
  const selectedDisabled = !!selectedAxis && !isAnalyticsActive(selectedAxis);
  // Without any dimension a value has nowhere to go: no New value, the empty state offers a dimension.
  const noDimension = axes.ready && !axes.isError && axes.axes.length === 0;
  const openNewDimension = () => navigate(`${ANALYTICS_DIMENSIONS_PATH}/new/overview`);
  const openNewValue = () => navigate(`${ANALYTICS_LIST_PATH}/new/overview?${buildWorkspaceSearch().toString()}`);
  const newValueButton = (
    <Button
      variant="action-primary"
      disabled={!axes.ready || selectedDisabled}
      onClick={openNewValue}
    >
      {t('analytics.newValue')}
    </Button>
  );

  const actions = (canCreate || canAdmin) && (
    <>
      {canCreate && !noDimension && (selectedDisabled ? (
        <Tooltip title={t('analytics.enableToAddValues')}>
          <Box component="span" sx={{ display: 'inline-flex' }}>{newValueButton}</Box>
        </Tooltip>
      ) : newValueButton)}
      {canCreate && selectedAxisId && (
        <Button
          variant="action"
          disabled={(dimensionValueCount ?? 0) < 2}
          onClick={() => setReorderOpen(true)}
        >
          {t('analytics.reorder.action')}
        </Button>
      )}
      {canAdmin && <Button variant="action" onClick={() => setImportOpen(true)}><ImportLabel csv={t('shared.labels.importCsv')} /></Button>}
      {canAdmin && <Button variant="action" onClick={() => setExportOpen(true)}>{t('common:export.button')}</Button>}
      {canAdmin && (
        <DeleteSelectedButton
          selectedRows={selectedRows}
          endpoint={`${ANALYTICS_VALUES_ENDPOINT}/bulk`}
          getItemId={(row) => row.id}
          getItemName={(row) => row.name}
          gridApi={gridApiRef.current}
          onDeleteSuccess={refresh}
          // Asked on click: the values lines use go too once confirmed, the lines lose them.
          checkDelete={(ids) => valuesDeleteCheck(t, ids)}
          itemLabels={{
            toDelete: (count) => t('analytics.delete.toDelete', { count }),
            kept: (count) => t('analytics.delete.kept', { count }),
            deleted: (count) => t('analytics.delete.deleted', { count }),
            title: (count) => t('analytics.delete.title', { count }),
            keptDone: (count) => t('analytics.delete.keptDone', { count }),
          }}
          // Without an answer from the check: the counts the list rows carry.
          forceOption={forceDeleteMessage ? {
            message: forceDeleteMessage,
            confirmLabel: t('analytics.forceDelete.confirmAnyway'),
            apiKey: 'force',
          } : undefined}
        />
      )}
    </>
  );

  // A tenant without dimensions (the last one deleted) shows the grid's empty state.
  const gridReady = axes.ready && !axes.isError && (!!selectedAxisId || axes.axes.length === 0);
  const contextTitle = gridReady
    ? [
      selectedAxis?.name ?? null,
      valueTotal != null ? t('analytics.usage.values', { count: valueTotal }) : null,
    ].filter(Boolean).join(' · ')
    : null;

  return (
    <>
      <PageHeader title={t('analytics.title')} />
      {axes.isError && (
        <Alert severity="error" sx={{ mb: 1.5 }}>{t('analytics.messages.dimensionsLoadFailed')}</Alert>
      )}
      {axes.ready && !axes.isError && (
        <AnalyticsDimensionChipBar
          axes={axes.axes}
          selectedAxisId={selectedAxisId}
          onSelect={selectAxis}
          onEdit={(axisId) => navigate(`${ANALYTICS_DIMENSIONS_PATH}/${axisId}/overview`)}
          canEdit={canCreate}
          onCreate={canCreate ? openNewDimension : undefined}
          onRecommendedAdded={canAdmin ? onRecommendedAdded : undefined}
        />
      )}
      {recommendedMessage && (
        <Alert severity="success" role="status" onClose={() => setRecommendedMessage(null)} sx={{ mb: 1.5 }}>
          {recommendedMessage}
        </Alert>
      )}
      {(contextTitle || actions) && (
        <ChipToggleContextLine testId="analytics-context" title={contextTitle} actions={actions} sx={{ mb: 2 }} />
      )}
      {gridReady && (linkedFieldsFetched || !selectedAxisId) && (
        <ServerDataGrid<AnalyticsValue>
          // The grid keeps its column order when its columns change: columns added later would go
          // last, after the date. It opens with the dimension's fields, and again when they change.
          key={dimensionFields.map((field) => field.id).join(' ')}
          emptyState={(
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="analytics-values-empty">
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                {t(noDimension ? 'analytics.noDimension' : 'analytics.empty')}
              </Typography>
              {canCreate && axes.ready && !selectedDisabled && (
                <Button variant="contained" size="small" onClick={noDimension ? openNewDimension : openNewValue}>
                  {t(noDimension ? 'analytics.newDimension' : 'analytics.newValue')}
                </Button>
              )}
            </Stack>
          )}
          onListRequestChange={setListRequest}
          columns={columns}
          endpoint={ANALYTICS_VALUES_ENDPOINT}
          queryKey="analytics-categories"
          extraParams={selectedAxisId ? { axis_id: selectedAxisId } : {}}
          getRowId={(row) => row.id}
          enableSearch
          defaultSort={DEFAULT_SORT_SPEC}
          refreshKey={refreshKey}
          columnPreferencesKey="analytics-values"
          enableColumnChooser
          statusScopeConfig={{ defaultScope: 'enabled' }}
          requiredColumns={['name']}
          enableRowSelection={canAdmin}
          onSelectionChanged={setSelectedRows}
          onTotalChange={setValueTotal}
          onGridApiReady={(api) => { gridApiRef.current = api; }}
          onQueryStateChange={(state) => {
            lastQueryRef.current = {
              sort: state.sort,
              q: state.q || '',
              filters: state.filterModel || {},
              statusScope: state.statusScope ?? 'enabled',
            };
          }}
        />
      )}
      {canCreate && selectedAxis && (
        <AnalyticsValueOrderDialog
          open={reorderOpen}
          axisId={selectedAxis.id}
          axisLabel={selectedAxis.name}
          onClose={() => setReorderOpen(false)}
          onSaved={refresh}
        />
      )}
      <CsvExportDialog listRequest={listRequest} entity="analyticsValues"
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        endpoint={ANALYTICS_VALUES_ENDPOINT}
        title={t('analytics.export')}
        flexibleFormat
      />
      <CsvImportDialog
        open={importOpen}
        onClose={() => setImportOpen(false)}
        endpoint={ANALYTICS_VALUES_ENDPOINT}
        title={t('analytics.import')}
        onImported={refresh}
        flexibleFormat
      />
    </>
  );
}
