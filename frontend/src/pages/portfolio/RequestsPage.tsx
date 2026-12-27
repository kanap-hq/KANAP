import React, { useMemo, useState, useCallback, useRef } from 'react';
import { Button, Stack, Box, RadioGroup, FormControlLabel, Radio, Tooltip, Typography } from '@mui/material';
import type { EnhancedColDef, ListRequest } from '../../components/ServerDataGrid';
import ServerDataGrid from '../../components/ServerDataGrid';
import { LinkCellRenderer, levelCellSx } from '../../components/grid/renderers';
import PageHeader from '../../components/PageHeader';
import { useAuth } from '../../auth/AuthContext';
import type { ICellRendererParams } from 'ag-grid-community';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { CsvExportDialogV2, CsvImportDialogV2 } from '../../components/csv';
import ForbiddenPage from '../ForbiddenPage';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import api from '../../api';
import { useGridScopePreference } from '../../hooks/useGridScopePreference';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDate, formatShortInstantDate } from '../../lib/dateFormat';
import { getDotColor, REQUEST_STATUS_COLORS } from '../../utils/statusColors';
import { useTheme } from '@mui/material/styles';
import { StatusDot } from '../../components/design';
import { setListFiltersParam, getWithListContext, withClearedDefaults } from '../../lib/listContext';
import { useUrlFilterModel } from '../../hooks/useListContextSearch';
import { ImportLabel } from '../../components/csv/importFiles';
import { displayedRequestPriority } from './requestPriority';
import { useEnabledCriterionIds } from './useEnabledCriterionIds';

type RequestRow = {
  id: string;
  name: string;
  purpose: string | null;
  status: string;
  source_id: string | null;
  source_name: string | null;
  category_id: string | null;
  category_name: string | null;
  stream_id: string | null;
  stream_name: string | null;
  company_id: string | null;
  company?: { id: string; name: string } | null;
  requestor_id: string | null;
  requestor?: { id: string; email: string; first_name?: string; last_name?: string } | null;
  priority_score: number | string | null;
  priority_override?: boolean;
  override_value?: number | string | null;
  criteria_values?: Record<string, string> | null;
  target_delivery_date: string | null;
  item_number: number;
  created_at: string;
  updated_at: string;
};

const STATUS_LABELS: Record<string, string> = {
  pending_review: 'Pending Review',
  candidate: 'Candidate',
  approved: 'Approved',
  on_hold: 'On Hold',
  rejected: 'Rejected',
  converted: 'Converted',
};

const STATUS_ORDER = Object.keys(STATUS_LABELS);


export default function RequestsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasLevel, profile } = useAuth();
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const theme = useTheme();
  const [refreshKey, setRefreshKey] = useState(0);
  const [exportOpen, setExportOpen] = useState(false);
  // The export holds the rows of the list: its filters, quick search, scope and sort (`rows=list`).
  const listRequestRef = useRef<ListRequest | null>(null);
  const [exportParams, setExportParams] = useState<Record<string, unknown>>({ rows: 'list' });
  const [importOpen, setImportOpen] = useState(false);
  const gridApiRef = useRef<any>(null);

  const canCreate = hasLevel('portfolio_requests', 'manager');
  const canAdmin = hasLevel('portfolio_requests', 'admin');

  const statusLabelMap = useMemo(() => Object.fromEntries(
    Object.entries(STATUS_LABELS).map(([status, label]) => [
      status,
      t(`statuses.request.${status}`, { defaultValue: label }),
    ]),
  ) as Record<string, string>, [t]);

  const renderStatusCell = useCallback((props: any) => {
    const status = props.value as string | null | undefined;
    // No status (a loading placeholder, or an empty value): an empty cell.
    // The key would otherwise be `statuses.request.undefined`.
    if (status == null || status === '') return null;
    const label = t(`statuses.request.${status}`, { defaultValue: STATUS_LABELS[status] ?? status });
    return (
      <Box component="span" sx={(theme) => {
        const color = getDotColor(REQUEST_STATUS_COLORS[status], theme.palette.mode);
        return { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '0.8125rem', fontWeight: 500, color, lineHeight: 1, ...levelCellSx };
      }}>
        <StatusDot color={getDotColor(REQUEST_STATUS_COLORS[status], theme.palette.mode)} />
        {label}
      </Box>
    );
  }, [t, theme.palette.mode]);

  // Read filters from URL to restore state when returning from workspace: inline, or the saved
  // filters its `ctx` stands for (filters too long for a URL), read before the grid mounts.
  const urlFilterState = useUrlFilterModel(location.search, '/portfolio/requests');
  const urlFilters = urlFilterState.model;
  const urlRequestScope = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const scope = params.get('requestScope');
    if (scope === 'my' || scope === 'team' || scope === 'all') {
      return scope;
    }
    return null;
  }, [location.search]);
  const [requestScope, setRequestScope] = useGridScopePreference('requests', urlRequestScope);

  const { data: myTeamConfig, isFetched: isTeamConfigFetched } = useQuery({
    queryKey: ['my-team-config', profile?.id],
    queryFn: async () => {
      const res = await api.get<{ id: string; team_id?: string | null }>(`/portfolio/team-members/by-user/${profile?.id}`);
      return res.data;
    },
    enabled: !!profile?.id && hasLevel('portfolio_requests', 'reader'),
  });
  const hasTeam = !!myTeamConfig?.team_id;

  const requestScopeRef = useRef(requestScope);
  const profileIdRef = useRef<string | null>(profile?.id ?? null);
  const hasTeamRef = useRef(hasTeam);
  const teamIdRef = useRef<string | null>(myTeamConfig?.team_id ?? null);

  React.useEffect(() => {
    requestScopeRef.current = requestScope;
  }, [requestScope]);

  React.useEffect(() => {
    profileIdRef.current = profile?.id ?? null;
  }, [profile?.id]);

  React.useEffect(() => {
    hasTeamRef.current = hasTeam;
  }, [hasTeam]);

  React.useEffect(() => {
    teamIdRef.current = myTeamConfig?.team_id ?? null;
  }, [myTeamConfig?.team_id]);

  React.useEffect(() => {
    if (requestScope === 'team' && isTeamConfigFetched && !hasTeam) {
      setRequestScope('my');
    }
  }, [requestScope, isTeamConfigFetched, hasTeam]);

  // Default hidden statuses should start unchecked in the status filter.
  const defaultHiddenStatuses = useMemo(() => new Set<string>(['converted']), []);
  const defaultStatusValues = useMemo(
    () => STATUS_ORDER.filter((status) => !defaultHiddenStatuses.has(status)),
    [defaultHiddenStatuses],
  );

  const defaultFilterModel = useMemo(() => ({
    status: { filterType: 'set', values: defaultStatusValues },
  }), [defaultStatusValues]);

  // If URL filters are present but do not specify status, still apply default status visibility.
  const initialFilterModel = useMemo(() => {
    const parsed = (urlFilters && typeof urlFilters === 'object' && !Array.isArray(urlFilters))
      ? { ...urlFilters }
      : {};
    const hasExplicitStatusFilter = Object.prototype.hasOwnProperty.call(parsed, 'status');
    if (hasExplicitStatusFilter) return parsed;
    return { ...parsed, ...defaultFilterModel };
  }, [urlFilters, defaultFilterModel]);

  const lastQueryRef = useRef<{ sort: string; q: string; filters: any } | null>(null);
  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    const sort = lastQueryRef.current?.sort || 'priority_score:DESC';
    const q = lastQueryRef.current?.q || '';
    const filters = lastQueryRef.current?.filters || {};
    if (sort) sp.set('sort', sort);
    if (q) sp.set('q', q);
    // A cleared status filter travels as such: back on the list, "All" stays.
    setListFiltersParam(sp, '/portfolio/requests', lastQueryRef.current ? withClearedDefaults(filters, defaultFilterModel) : filters);
    const scope = requestScopeRef.current;
    const profileId = profileIdRef.current;
    const hasTeamNow = hasTeamRef.current;
    const teamId = teamIdRef.current;
    sp.set('requestScope', scope);
    if (scope === 'my' && profileId) {
      sp.set('involvedUserId', profileId);
    } else if (scope === 'team' && hasTeamNow && teamId) {
      sp.set('involvedTeamId', teamId);
      if (profileId) sp.set('involvedUserId', profileId);
    }
    return sp;
  }, [defaultFilterModel, t]);

  const requestScopeToolbar = (
    <Stack direction="row" spacing={0.5} alignItems="center">
      <Typography variant="body2">{t('common:labels.showColon')}</Typography>
      <RadioGroup
        row
        value={requestScope}
        onChange={(e) => setRequestScope(e.target.value as 'my' | 'team' | 'all')}
        sx={{ '& .MuiFormControlLabel-root': { mr: 1 } }}
      >
        <FormControlLabel
          value="my"
          control={<Radio size="small" />}
          label={t('scope.requests.my')}
        />
        <Tooltip title={hasTeam ? '' : t('scope.teamUnavailable')}>
          <span>
            <FormControlLabel
              value="team"
              control={<Radio size="small" />}
              label={t('scope.requests.myTeam')}
              disabled={!hasTeam}
            />
          </span>
        </Tooltip>
        <FormControlLabel
          value="all"
          control={<Radio size="small" />}
          label={t('scope.requests.all')}
        />
      </RadioGroup>
    </Stack>
  );

  const clickableCellRenderer = useCallback((params: ICellRendererParams<RequestRow, any>) => (
    <LinkCellRenderer
      {...params}
      linkType="internal"
      getHref={(data) => {
        if (!data?.id) return null;
        const sp = buildWorkspaceSearch();
        const ref = data.item_number ? `REQ-${data.item_number}` : data.id;
        return `/portfolio/requests/${ref}?${sp.toString()}`;
      }}
      onNavigate={(href) => navigate(href)}
    />
  ), [buildWorkspaceSearch, navigate]);

  const getRequestFilterValues = useCallback((
    field: string,
    opts?: { labelMap?: Record<string, string>; order?: Array<string | null>; emptyLabel?: string; searchable?: boolean },
  ) => {
    const labelMap = opts?.labelMap;
    const order = opts?.order;
    const emptyLabel = opts?.emptyLabel ?? t('shared.blankValue');
    return async ({ context }: any) => {
      const queryState = context?.getQueryState?.() ?? {};
      const filters = { ...(queryState.filters || {}) };
      delete filters[field];
      const params: Record<string, any> = {
        fields: field,
        ...(queryState.extraParams || {}),
      };
      if (queryState.q) params.q = queryState.q;
      if (Object.keys(filters).length > 0) {
        params.filters = JSON.stringify(filters);
      }
      const res = await getWithListContext('/portfolio/requests/filter-values', params);
      const values = (res.data?.[field] || []) as Array<string | null>;
      let options = values.map((value) => {
        if (value == null) return { value, label: emptyLabel };
        const key = String(value);
        const label = labelMap && Object.prototype.hasOwnProperty.call(labelMap, key) ? labelMap[key] : key;
        return { value, label };
      });
      if (order && order.length > 0) {
        const orderMap = new Map(order.map((val, index) => [val, index]));
        options.sort((a, b) => {
          const aIndex = orderMap.has(a.value) ? (orderMap.get(a.value) as number) : Number.MAX_SAFE_INTEGER;
          const bIndex = orderMap.has(b.value) ? (orderMap.get(b.value) as number) : Number.MAX_SAFE_INTEGER;
          if (aIndex !== bIndex) return aIndex - bIndex;
          return (a.label || '').localeCompare(b.label || '');
        });
      } else {
        options.sort((a, b) => (a.label || '').localeCompare(b.label || ''));
      }
      return options;
    };
  }, []);

  const enabledCriteria = useEnabledCriterionIds();

  const columns: EnhancedColDef<RequestRow>[] = useMemo(() => [
    {
      field: 'item_number',
      headerName: '#',
      width: 90,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
      valueFormatter: (p: any) => p.value ? `REQ-${p.value}` : '',
      comparator: (a: number, b: number) => (a || 0) - (b || 0),
      cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
    },
    {
      field: 'name',
      headerName: t('requests.columns.requestName'),
      flex: 1.5,
      minWidth: 220,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
    },
    // Carry the project and team filters the portfolio reports link with. Never shown and kept
    // out of the column chooser: the column only has to exist, or AG Grid would drop the model
    // on the next filter change.
    {
      colId: 'linked_project_id',
      headerName: t('reports.weekly.filters.project'),
      hide: true,
      defaultHidden: true,
      suppressColumnsToolPanel: true,
      filter: CheckboxSetFilter,
      filterParams: { values: [] },
      sortable: false,
    },
    {
      colId: 'involved_team_id',
      headerName: t('reports.weekly.filters.team'),
      hide: true,
      defaultHidden: true,
      suppressColumnsToolPanel: true,
      filter: CheckboxSetFilter,
      filterParams: { values: [] },
      sortable: false,
    },
    {
      field: 'priority_score',
      headerName: t('requests.columns.priority'),
      width: 100,
      filter: 'agNumberColumnFilter',
      // The field stays the stored score, so the column still sorts and filters by it.
      // The cell is empty when no enabled criterion is answered and no override is set.
      valueFormatter: (params: { value?: unknown; data?: RequestRow }) => {
        if (enabledCriteria.pending) return '';
        const shown = displayedRequestPriority({
          priorityScore: params.data?.priority_score ?? (params.value as number | string | null | undefined),
          priorityOverride: params.data?.priority_override,
          overrideValue: params.data?.override_value,
          criteriaValues: params.data ? params.data.criteria_values : undefined,
          enabledCriterionIds: enabledCriteria.unavailable ? null : enabledCriteria.ids,
        });
        return shown == null ? '' : String(Math.round(shown));
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'status',
      headerName: t('requests.columns.status'),
      width: 150,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('status', { labelMap: statusLabelMap, order: STATUS_ORDER }),
        // A status the server omits (no request has it) is still selected by the default filter.
        labelFormatter: (value: string | null) => (value == null ? t('shared.blankValue') : (statusLabelMap[value] ?? value)),
        searchable: false,
        treatAllAsUnfiltered: false,
      },
      cellRenderer: renderStatusCell,
    },
    {
      field: 'source_name',
      headerName: t('requests.columns.source'),
      width: 100,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('source_name'),
        searchable: false,
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'category_name',
      headerName: t('requests.columns.category'),
      width: 200,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('category_name'),
        searchable: false,
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'stream_name',
      headerName: t('requests.columns.stream'),
      width: 180,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('stream_name'),
        searchable: false,
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      colId: 'company_name',
      headerName: t('requests.columns.company'),
      width: 180,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('company_name'),
        searchable: false,
      },
      valueGetter: (params: any) => params.data?.company?.name || '',
      cellRenderer: clickableCellRenderer,
    },
    {
      colId: 'requestor_name',
      headerName: t('requests.columns.requestor'),
      width: 180,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getRequestFilterValues('requestor_name'),
        searchable: false,
      },
      valueGetter: (params: any) => {
        const r = params.data?.requestor;
        if (!r) return '';
        if (r.first_name || r.last_name) return `${r.first_name || ''} ${r.last_name || ''}`.trim();
        return r.email || '';
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'target_delivery_date',
      headerName: t('requests.columns.targetDate'),
      width: 130,
      filter: 'agDateColumnFilter',
      valueFormatter: (params: any) => formatShortDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'created_at',
      headerName: t('requests.columns.created'),
      width: 130,
      filter: 'agDateColumnFilter',
      valueFormatter: (params: any) => formatShortInstantDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'updated_at',
      headerName: t('requests.columns.lastChanged'),
      width: 140,
      filter: 'agDateColumnFilter',
      valueFormatter: (params: any) => formatShortInstantDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
  ], [clickableCellRenderer, enabledCriteria.ids, enabledCriteria.pending, enabledCriteria.unavailable, getRequestFilterValues, locale, renderStatusCell, statusLabelMap, t]);

  const extraParams = useMemo(() => {
    // The grid's status filter alone decides: without `status: 'all'` the server would still hide
    // its default status once the person clears that filter.
    const params: Record<string, any> = {
      include: 'company,requestor,classification',
      status: 'all',
    };
    if (requestScope === 'my' && profile?.id) {
      params.involvedUserId = profile.id;
    } else if (requestScope === 'team' && hasTeam && myTeamConfig?.team_id) {
      params.involvedTeamId = myTeamConfig.team_id;
      if (profile?.id) params.involvedUserId = profile.id;
    }
    return params;
  }, [requestScope, profile?.id, hasTeam, myTeamConfig?.team_id]);

  // Use URL filters if present, otherwise use default filter
  const initialGridState = useMemo(() => ({
    filter: {
      filterModel: initialFilterModel,
    },
  }), [initialFilterModel]);

  if (!hasLevel('portfolio_requests', 'reader')) {
    return <ForbiddenPage resource="portfolio_requests" level="reader" />;
  }

  const openNewRequest = () => {
    const sp = buildWorkspaceSearch();
    navigate(`/portfolio/requests/new/summary?${sp.toString()}`);
  };
  const openExport = () => {
    const { include: _include, ...params } = (listRequestRef.current?.params ?? {}) as Record<string, unknown>;
    setExportParams({ ...params, rows: 'list' });
    setExportOpen(true);
  };
  const actions = (
    <Stack direction="row" spacing={1}>
      {canCreate && (
        <Button variant="action-primary" onClick={openNewRequest}>
          {t('requests.actions.new')}
        </Button>
      )}
      {canAdmin && <Button variant="action" onClick={() => setImportOpen(true)}><ImportLabel csv={t('requests.actions.importCsv')} /></Button>}
      {canAdmin && <Button variant="action" onClick={openExport}>{t('common:export.button')}</Button>}
    </Stack>
  );

  return (
    <>
      <PageHeader title={t('requests.title')} actions={actions} />
      {/* Waits for filters saved as a context (a reload, a link in a new tab). */}
      {urlFilterState.ready && (
        <ServerDataGrid<RequestRow>
          columns={columns}
          endpoint="/portfolio/requests"
          showRowCount
          queryKey="portfolio-requests"
          getRowId={(r) => r.id}
          enableSearch
          defaultSort={{ field: 'priority_score', direction: 'DESC' }}
          extraParams={extraParams}
          columnPreferencesKey="portfolio-requests"
          initialState={initialGridState}
          defaultFilterModel={defaultFilterModel}
          refreshKey={refreshKey}
          onGridApiReady={(api) => { gridApiRef.current = api; }}
          onListRequestChange={(request) => { listRequestRef.current = request; }}
          onQueryStateChange={(state) => {
            lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
          }}
          emptyState={(
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="requests-empty">
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('requests.empty')}</Typography>
              {canCreate && (
                <Button variant="contained" size="small" onClick={openNewRequest}>
                  {t('requests.actions.new')}
                </Button>
              )}
            </Stack>
          )}
          toolbarExtras={requestScopeToolbar}
        />
      )}
      <CsvExportDialogV2
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        endpoint="/portfolio/requests"
        title={t('requests.csv.exportTitle')}
        params={exportParams}
        presets={[{ name: 'enrichment', label: t('requests.csv.presetEnrichment') }]}
      />
      <CsvImportDialogV2
        open={importOpen}
        onClose={() => setImportOpen(false)}
        endpoint="/portfolio/requests"
        title={t('requests.csv.importTitle')}
        onImported={() => setRefreshKey((k) => k + 1)}
      />
    </>
  );
}
