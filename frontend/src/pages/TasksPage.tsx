import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import { Button, Link, Stack, Box, RadioGroup, FormControlLabel, Radio, Tooltip, Typography } from '@mui/material';
import type { EnhancedColDef, ListRequest } from '../components/ServerDataGrid';
import ServerDataGrid from '../components/ServerDataGrid';
import { LinkCellRenderer } from '../components/grid/renderers';
import { wholeCellLinkSx } from '../components/grid/renderers/LinkCellRenderer';
import PageHeader from '../components/PageHeader';
import { useAuth } from '../auth/AuthContext';
import type { ICellRendererParams } from 'ag-grid-community';
import { useNavigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import DeleteSelectedButton from '../components/DeleteSelectedButton';
import { recordsInUseCheck } from '../utils/deleteCheck';
import { CsvExportDialogV2, CsvImportDialogV2 } from '../components/csv';
import ForbiddenPage from './ForbiddenPage';
import api from '../api';
import CheckboxSetFilter from '../components/CheckboxSetFilter';
import { TASK_SET_COLUMNS_ONCE_TEXT, useRestoredSetColumnModels } from '../components/setColumnModels';
import CheckboxSetFloatingFilter from '../components/CheckboxSetFloatingFilter';
import { useGridScopePreference } from '../hooks/useGridScopePreference';
import { ACTIVE_TASK_STATUSES, TASK_STATUS_COLORS, TASK_STATUS_LABELS } from './tasks/task.constants';
import { useTranslation } from 'react-i18next';
import { useLocale } from '../i18n/useLocale';
import { useLocalizedTaskTypes, useTaskTypeLabel } from '../hooks/useLocalizedTaskTypes';
import { formatShortDate, formatShortInstantDate } from '../lib/dateFormat';
import { getDotColor } from '../utils/statusColors';
import { useTheme } from '@mui/material/styles';
import { StatusDot } from '../components/design';
import { setListFiltersParam, getWithListContext, withClearedDefaults } from '../lib/listContext';
import { useUrlFilterModel } from '../hooks/useListContextSearch';
import { ImportLabel } from '../components/csv/importFiles';

type TaskRow = {
  id: string;
  tenant_id: string;
  title: string | null;
  description: string;
  status: string;
  task_type_id: string | null;
  task_type_name: string | null;
  /** The shipped type it started as, null for a tenant's own type. */
  task_type_code?: string | null;
  priority_level: string;
  priority_score: number;
  due_date: string | null;
  start_date: string | null;
  created_at: string;
  updated_at: string;
  assignee_user_id: string | null;
  assignee_name: string | null;
  creator_id: string | null;
  creator_name: string | null;
  related_object_type: string | null;
  related_object_id: string | null;
  related_object_name: string | null;
  related_object_hidden?: boolean;
  related_object_hidden_kind?: 'contract' | null;
  phase_id: string | null;
  phase_name: string | null;
  item_number: number;
  // Classification fields
  source_id: string | null;
  source_name: string | null;
  category_id: string | null;
  category_name: string | null;
  stream_id: string | null;
  stream_name: string | null;
  company_id: string | null;
  company_name: string | null;
};

const STATUS_LABEL_MAP: Record<string, string> = TASK_STATUS_LABELS as Record<string, string>;

const STATUS_COLOR_MAP: Record<string, 'default' | 'warning' | 'info' | 'secondary' | 'success' | 'error'> = TASK_STATUS_COLORS as Record<string, 'default' | 'warning' | 'info' | 'secondary' | 'success' | 'error'>;

const CONTEXT_LABEL_MAP: Record<string, string> = {
  project: 'Project',
  spend_item: 'Budget',
  contract: 'Contract',
  incident: 'Incident',
};

const PRIORITY_LABEL_MAP: Record<string, string> = {
  blocker: 'Blocker',
  high: 'High',
  normal: 'Medium',
  low: 'Low',
  optional: 'Optional',
};


function TaskTypeCellRenderer(props: any) {
  const typeName = props.valueFormatted || props.value;
  if (!typeName) {
    return <Box component="span" sx={{ color: 'text.disabled' }}>-</Box>;
  }
  return (
    <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.8125rem' }}>
      {typeName}
    </Box>
  );
}

function ScoreCellRenderer(props: any) {
  const score = props.value;
  if (score === null || score === undefined) {
    return <Box component="span" sx={{ color: 'text.disabled' }}>-</Box>;
  }
  return (
    <Box component="span" sx={{ color: 'text.primary', fontSize: '0.8125rem', fontWeight: 600 }}>
      {Math.round(score)}
    </Box>
  );
}

export default function TasksPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { hasLevel, profile } = useAuth();
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useLocale();
  const typeLabel = useTaskTypeLabel();
  // The type filter lists stored names: each one is shown as the type is shown in the rows.
  const { labelByName: taskTypeLabelMap } = useLocalizedTaskTypes();
  const theme = useTheme();

  if (!hasLevel('tasks', 'reader')) {
    return <ForbiddenPage resource="tasks" level="reader" />;
  }

  // Read filters from URL to restore state when returning from workspace: inline, or the saved
  // filters its `ctx` stands for (filters too long for a URL), read before the grid mounts.
  const urlFilterState = useUrlFilterModel(location.search, '/tasks');
  // A column that offered a text filter before it offered its values opens on the one value an
  // "equal to" named, or else without a filter.
  const restoredState = useRestoredSetColumnModels(urlFilterState.model, TASK_SET_COLUMNS_ONCE_TEXT, '/tasks/filter-values');
  const urlFilters = restoredState.model;

  // Use URL filters if present (backend already excludes done/cancelled by default)
  const defaultFilterModel = useMemo(() => ({
    status: { filterType: 'set', values: ACTIVE_TASK_STATUSES },
  }), []);

  const initialFilterModel = useMemo(() => {
    if (urlFilters && typeof urlFilters === 'object') {
      if (Object.prototype.hasOwnProperty.call(urlFilters, 'status')) {
        return urlFilters;
      }
      return { ...defaultFilterModel, ...urlFilters };
    }
    return defaultFilterModel;
  }, [urlFilters, defaultFilterModel]);

  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedRows, setSelectedRows] = useState<TaskRow[]>([]);
  const [exportOpen, setExportOpen] = useState(false);
  // The export holds the rows of the list: its filters, quick search, scope and sort (`rows=list`).
  const listRequestRef = useRef<ListRequest | null>(null);
  const [exportParams, setExportParams] = useState<Record<string, unknown>>({ rows: 'list' });
  const [importOpen, setImportOpen] = useState(false);
  const gridApiRef = useRef<any>(null);

  const statusLabelMap = useMemo(() => Object.fromEntries(
    Object.entries(STATUS_LABEL_MAP).map(([status, label]) => [
      status,
      t(`statuses.task.${status}`, { defaultValue: label }),
    ]),
  ) as Record<string, string>, [t]);

  const priorityLabelMap = useMemo(() => Object.fromEntries(
    Object.entries(PRIORITY_LABEL_MAP).map(([priority, label]) => [priority, t(`priority.${priority}`, { defaultValue: label })]),
  ) as Record<string, string>, [t]);

  const contextLabelMap = useMemo(() => Object.fromEntries(
    Object.entries(CONTEXT_LABEL_MAP).map(([context, label]) => [
      context,
      t(`context.${context}`, { defaultValue: label }),
    ]),
  ) as Record<string, string>, [t]);

  const renderStatusCell = useCallback((props: any) => {
    const status = String(props.value || '');
    // No status (a loading placeholder, or an empty value): an empty cell.
    // The key would otherwise be `statuses.task.`.
    if (!status) return null;
    const label = t(`statuses.task.${status}`, { defaultValue: STATUS_LABEL_MAP[status] || status });
    const colorKey = STATUS_COLOR_MAP[status] || 'default';
    return (
      <Box component="span" sx={(theme) => {
        const color = getDotColor(colorKey, theme.palette.mode);
        return {
          display: 'inline-flex', alignItems: 'center', gap: '6px',
          fontSize: '0.8125rem', fontWeight: 500, color, lineHeight: 1,
        };
      }}>
        <StatusDot color={getDotColor(colorKey, theme.palette.mode)} />
        {label}
      </Box>
    );
  }, [t, theme.palette.mode]);

  const renderPriorityCell = useCallback((props: any) => {
    const priority = String(props.value || 'normal');
    const label = t(`priority.${priority}`, { defaultValue: PRIORITY_LABEL_MAP[priority] || PRIORITY_LABEL_MAP.normal });
    return (
      <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.8125rem' }}>
        {label}
      </Box>
    );
  }, [t]);

  const renderTypeCell = useCallback((props: any) => {
    const type = props.value as string | null | undefined;
    const label = type
      ? t(`context.${type}`, { defaultValue: CONTEXT_LABEL_MAP[type] || type })
      : t('tasks.values.standalone');
    return (
      <Box component="span" sx={{ color: 'text.secondary', fontSize: '0.8125rem' }}>
        {label}
      </Box>
    );
  }, [t]);

  // Read taskScope from URL to restore state when returning from workspace
  const urlTaskScope = useMemo(() => {
    const params = new URLSearchParams(location.search);
    const scope = params.get('taskScope');
    if (scope === 'my' || scope === 'team' || scope === 'all') {
      return scope;
    }
    return null;
  }, [location.search]);

  const [taskScope, setTaskScope] = useGridScopePreference('tasks', urlTaskScope);

  const canCreate = hasLevel('tasks', 'member');
  const canAdmin = hasLevel('tasks', 'admin');

  // Fetch current user's team config
  const { data: myTeamConfig, isFetched: isTeamConfigFetched } = useQuery({
    queryKey: ['my-team-config', profile?.id],
    queryFn: async () => {
      const res = await api.get<{ id: string; team_id?: string | null }>(`/portfolio/team-members/by-user/${profile?.id}`);
      return res.data;
    },
    enabled: !!profile?.id,
  });

  const hasTeam = !!myTeamConfig?.team_id;

  const taskScopeRef = useRef(taskScope);
  const profileIdRef = useRef<string | null>(profile?.id ?? null);
  const hasTeamRef = useRef(hasTeam);
  const teamIdRef = useRef<string | null>(myTeamConfig?.team_id ?? null);

  useEffect(() => {
    taskScopeRef.current = taskScope;
  }, [taskScope]);

  useEffect(() => {
    profileIdRef.current = profile?.id ?? null;
  }, [profile?.id]);

  useEffect(() => {
    hasTeamRef.current = hasTeam;
  }, [hasTeam]);

  useEffect(() => {
    teamIdRef.current = myTeamConfig?.team_id ?? null;
  }, [myTeamConfig?.team_id]);

  useEffect(() => {
    if (taskScope === 'team' && isTeamConfigFetched && !hasTeam) {
      setTaskScope('my');
    }
  }, [taskScope, isTeamConfigFetched, hasTeam, setTaskScope]);

  // Filter extraParams based on scope selection
  const extraParams = useMemo(() => {
    if (taskScope === 'my') return { involvedUserId: profile?.id };
    if (taskScope === 'team' && hasTeam) return { teamId: myTeamConfig?.team_id };
    return {};
  }, [taskScope, profile?.id, hasTeam, myTeamConfig?.team_id]);

  // Task scope filter toolbar
  const taskScopeToolbar = (
    <Stack direction="row" spacing={0.5} alignItems="center">
      <Typography variant="body2">{t('common:labels.showColon')}</Typography>
      <RadioGroup
        row
        value={taskScope}
        onChange={(e) => setTaskScope(e.target.value as 'my' | 'team' | 'all')}
        sx={{ '& .MuiFormControlLabel-root': { mr: 1 } }}
      >
        <FormControlLabel
          value="my"
          control={<Radio size="small" />}
          label={t('scope.tasks.my')}
        />
        <Tooltip title={hasTeam ? '' : t('scope.teamUnavailable')}>
          <span>
            <FormControlLabel
              value="team"
              control={<Radio size="small" />}
              label={t('scope.tasks.myTeam')}
              disabled={!hasTeam}
            />
          </span>
        </Tooltip>
        <FormControlLabel
          value="all"
          control={<Radio size="small" />}
          label={t('scope.tasks.all')}
        />
      </RadioGroup>
    </Stack>
  );

  // Preserve list query context for workspace
  const lastQueryRef = useRef<{ sort: string; q: string; filters: any } | null>(null);
  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    const sort = lastQueryRef.current?.sort || 'priority_score:DESC';
    const q = lastQueryRef.current?.q || '';
    const filters = lastQueryRef.current?.filters || {};
    if (sort) sp.set('sort', sort);
    if (q) sp.set('q', q);
    setListFiltersParam(sp, '/tasks', lastQueryRef.current ? withClearedDefaults(filters, defaultFilterModel) : filters);
    const scope = taskScopeRef.current;
    const profileId = profileIdRef.current;
    const hasTeamNow = hasTeamRef.current;
    const teamId = teamIdRef.current;
    // Include task scope and derived params for workspace navigation
    sp.set('taskScope', scope);
    if (scope === 'my' && profileId) {
      sp.set('involvedUserId', profileId);
    } else if (scope === 'team' && hasTeamNow && teamId) {
      sp.set('teamId', teamId);
    }
    return sp;
  }, [defaultFilterModel]);

  const getTaskFilterValues = useCallback((field: string, opts?: { labelMap?: Record<string, string>; order?: Array<string | null>; emptyLabel?: string; searchable?: boolean }) => {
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
      const res = await getWithListContext(`/tasks/filter-values`, params);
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

  const getTaskHref = useCallback((data: TaskRow | undefined) => {
    const ref = data?.item_number ? `T-${data.item_number}` : data?.id;
    return ref ? `/portfolio/tasks/${ref}?${buildWorkspaceSearch().toString()}` : null;
  }, [buildWorkspaceSearch]);

  // The cells drawn with a dot or a grey text open the task too, as every cell of the row.
  const asTaskLink = useCallback((renderContent: (params: any) => React.ReactNode) => (params: ICellRendererParams<TaskRow, any>) => {
    const content = renderContent(params);
    const href = getTaskHref(params.data);
    if (!content || !href) return content;
    return (
      <Link
        href={href}
        underline="none"
        onClick={(event) => {
          if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
          event.preventDefault();
          navigate(href);
        }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          // As tall as a line of the row, so that a dot or a number sits level with the plain cells.
          '&::before': { content: '"\\200b"' },
          color: 'inherit',
          '&:visited, &:hover': { color: 'inherit' },
          ...wholeCellLinkSx,
        }}
      >
        {content}
      </Link>
    );
  }, [getTaskHref, navigate]);
  const statusCellRenderer = useMemo(() => asTaskLink(renderStatusCell), [asTaskLink, renderStatusCell]);
  const priorityCellRenderer = useMemo(() => asTaskLink(renderPriorityCell), [asTaskLink, renderPriorityCell]);
  const contextCellRenderer = useMemo(() => asTaskLink(renderTypeCell), [asTaskLink, renderTypeCell]);
  const taskTypeCellRenderer = useMemo(() => asTaskLink((params) => <TaskTypeCellRenderer {...params} />), [asTaskLink]);
  const scoreCellRenderer = useMemo(() => asTaskLink((params) => <ScoreCellRenderer {...params} />), [asTaskLink]);

  // Keep renderer stable so AG Grid does not treat column defs as changed on URL sort updates.
  const clickableCellRenderer = useCallback((params: ICellRendererParams<TaskRow, any>) => (
    <LinkCellRenderer
      {...params}
      // A hidden contract has no name and no reference: its label alone (spec §5.4).
      value={params.colDef?.field === 'related_object_name' && params.data?.related_object_hidden_kind === 'contract'
        ? t('ops:contracts.outsideYourAccess')
        : params.value}
      linkType="internal"
      getHref={getTaskHref}
      onNavigate={(href) => navigate(href)}
    />
  ), [getTaskHref, navigate, t]);

  const columns: EnhancedColDef<TaskRow>[] = useMemo(() => [
    {
      field: 'item_number',
      headerName: '#',
      width: 90,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
      valueFormatter: (p: any) => p.value ? `T-${p.value}` : '',
      comparator: (a: number, b: number) => (a || 0) - (b || 0),
      cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
    },
    {
      field: 'title',
      headerName: t('tasks.columns.taskTitle'),
      flex: 1.5,
      minWidth: 200,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'task_type_name',
      headerName: t('tasks.columns.taskType'),
      width: 110,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('task_type_name', { labelMap: taskTypeLabelMap }),
        // A type the server omits (no task has it) is still selected by a restored or linked filter.
        labelFormatter: (value: string | null) => (value == null ? t('shared.blankValue') : (taskTypeLabelMap[value] ?? value)),
        searchable: false,
      },
      valueFormatter: (p: any) => typeLabel(p.value, p.data?.task_type_code) ?? '',
      cellRenderer: taskTypeCellRenderer,
    },
    {
      field: 'related_object_type',
      headerName: t('tasks.columns.context'),
      width: 110,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('related_object_type', {
          labelMap: contextLabelMap,
          order: [null, 'project', 'spend_item', 'contract', 'incident'],
          emptyLabel: t('tasks.values.standalone'),
        }),
        // A context the server omits (no task has it) is still selected by a restored or linked filter.
        labelFormatter: (value: string | null) => (value == null ? t('tasks.values.standalone') : (contextLabelMap[value] ?? value)),
        searchable: false,
        emptyLabel: t('tasks.values.standalone'),
      },
      cellRenderer: contextCellRenderer,
    },
    {
      field: 'related_object_name',
      headerName: t('tasks.columns.relatedEntry'),
      flex: 1.5,
      minWidth: 180,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'phase_name',
      headerName: t('tasks.columns.phase'),
      width: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      // A task without a phase reads "Project-level", in the list as in the filter.
      filterParams: {
        getValues: getTaskFilterValues('phase_name', { emptyLabel: t('tasks.values.projectLevel') }),
        labelFormatter: (value: string | null) => (value == null ? t('tasks.values.projectLevel') : value),
      },
      valueFormatter: (params) => params.value || t('tasks.values.projectLevel'),
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'status',
      headerName: t('tasks.columns.status'),
      width: 130,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('status', {
          labelMap: statusLabelMap,
          order: ['open', 'in_progress', 'pending', 'in_testing', 'done', 'cancelled'],
        }),
        // A status the server omits (no task has it) is still selected by the default filter.
        labelFormatter: (value: string | null) => (value == null ? t('shared.blankValue') : (statusLabelMap[value] ?? value)),
        searchable: false,
      },
      cellRenderer: statusCellRenderer,
    },
    {
      field: 'priority_level',
      headerName: t('tasks.columns.priority'),
      width: 110,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('priority_level', {
          labelMap: priorityLabelMap,
          order: ['blocker', 'high', 'normal', 'low', 'optional'],
        }),
        labelFormatter: (value: string | null) => (value == null ? t('shared.blankValue') : (priorityLabelMap[value] ?? value)),
        searchable: false,
      },
      cellRenderer: priorityCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'priority_score',
      headerName: t('tasks.columns.score'),
      width: 90,
      sort: 'desc',
      filter: 'agNumberColumnFilter',
      cellRenderer: scoreCellRenderer,
    },
    {
      field: 'due_date',
      headerName: t('tasks.columns.dueDate'),
      width: 120,
      filter: 'agDateColumnFilter',
      valueFormatter: (params) => formatShortDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'assignee_name',
      headerName: t('tasks.columns.assignee'),
      flex: 1,
      minWidth: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: getTaskFilterValues('assignee_name') },
      cellRenderer: clickableCellRenderer,
    },
    // Carries the `assignee_user_id` filter the portfolio reports link with. It is never shown
    // and never offered in the column chooser: a user has no use for account identifiers. The
    // column has to exist all the same, or AG Grid would drop the model on the next filter change.
    {
      field: 'assignee_user_id',
      headerName: t('tasks.columns.assignee'),
      hide: true,
      defaultHidden: true,
      suppressColumnsToolPanel: true,
      filter: CheckboxSetFilter,
      filterParams: { values: [] },
      sortable: false,
    },
    // The project and the assignee's team, by id, for the portfolio reports narrowed to projects
    // or teams. Hidden and kept out of the column chooser for the same reason as above.
    {
      field: 'related_object_id',
      headerName: t('reports.weekly.filters.project'),
      hide: true,
      defaultHidden: true,
      suppressColumnsToolPanel: true,
      filter: CheckboxSetFilter,
      filterParams: { values: [] },
      sortable: false,
    },
    {
      colId: 'assignee_team_id',
      headerName: t('reports.weekly.filters.team'),
      hide: true,
      defaultHidden: true,
      suppressColumnsToolPanel: true,
      filter: CheckboxSetFilter,
      filterParams: { values: [] },
      sortable: false,
    },
    {
      field: 'creator_name',
      headerName: t('tasks.columns.requestor'),
      flex: 1,
      minWidth: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: getTaskFilterValues('creator_name') },
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'created_at',
      headerName: t('tasks.columns.created'),
      width: 120,
      filter: 'agDateColumnFilter',
      valueFormatter: (params) => formatShortInstantDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'updated_at',
      headerName: t('tasks.columns.lastChanged'),
      width: 130,
      filter: 'agDateColumnFilter',
      valueFormatter: (params) => formatShortInstantDate(params.value, locale),
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'description',
      headerName: t('tasks.columns.description'),
      flex: 1.5,
      minWidth: 200,
      filter: 'agTextColumnFilter',
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    // Classification columns (hidden by default)
    {
      field: 'source_name',
      headerName: t('tasks.columns.source'),
      width: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('source_name'),
      },
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
    {
      field: 'category_name',
      headerName: t('tasks.columns.classification'),
      width: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('category_name'),
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'stream_name',
      headerName: t('tasks.columns.stream'),
      width: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('stream_name'),
      },
      cellRenderer: clickableCellRenderer,
    },
    {
      field: 'company_name',
      headerName: t('tasks.columns.company'),
      width: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getTaskFilterValues('company_name'),
      },
      cellRenderer: clickableCellRenderer,
      defaultHidden: true,
    },
  ], [clickableCellRenderer, contextCellRenderer, contextLabelMap, getTaskFilterValues, locale, priorityCellRenderer, priorityLabelMap, scoreCellRenderer, statusCellRenderer, statusLabelMap, taskTypeCellRenderer, t, taskTypeLabelMap, typeLabel]);

  const openNewTask = () => {
    const sp = buildWorkspaceSearch();
    navigate(`/portfolio/tasks/new/overview?${sp.toString()}`);
  };
  const openExport = () => {
    const { include: _include, ...params } = (listRequestRef.current?.params ?? {}) as Record<string, unknown>;
    setExportParams({ ...params, rows: 'list' });
    setExportOpen(true);
  };
  const actions = (
    <Stack direction="row" spacing={1}>
      {canCreate && (
        <Button variant="action-primary" onClick={openNewTask}>
          {t('tasks.actions.new')}
        </Button>
      )}
      {canAdmin && <Button variant="action" onClick={() => setImportOpen(true)}><ImportLabel csv={t('tasks.actions.importCsv')} /></Button>}
      {canAdmin && <Button variant="action" onClick={openExport}>{t('common:export.button')}</Button>}
      {canAdmin && (
        <DeleteSelectedButton
          selectedRows={selectedRows}
          endpoint="/tasks/bulk"
          // Asked on click: a task a request was created from is kept, with why.
          checkDelete={(ids) => recordsInUseCheck('/tasks', ids)}
          itemLabels={{
            toDelete: (count) => t('tasks.delete.toDelete', { count }),
            kept: (count) => t('tasks.delete.kept', { count }),
            deleted: (count) => t('tasks.delete.deleted', { count }),
          }}
          getItemId={(row) => row.id}
          getItemName={(row) => row.title || row.related_object_name || row.id}
          gridApi={gridApiRef.current}
          onDeleteSuccess={() => { setRefreshKey((k) => k + 1); }}
        />
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader title={t('tasks.title')} actions={actions} />
      {/* Waits for filters saved as a context (a reload, a link in a new tab). */}
      {urlFilterState.ready && restoredState.ready && (
        <ServerDataGrid<TaskRow>
          columns={columns}
          endpoint="/tasks"
          showRowCount
          queryKey="tasks"
          getRowId={(r) => r.id}
          enableSearch
          defaultSort={{ field: 'priority_score', direction: 'DESC' }}
          enableRowSelection={canAdmin}
          onSelectionChanged={(rows) => setSelectedRows(rows)}
          onGridApiReady={(api) => { gridApiRef.current = api; }}
          onListRequestChange={(request) => { listRequestRef.current = request; }}
          defaultFilterModel={defaultFilterModel}
          initialState={{
            filter: {
              filterModel: initialFilterModel
            }
          }}
          columnPreferencesKey="tasks"
          refreshKey={refreshKey}
          onQueryStateChange={(state) => {
            lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
          }}
          emptyState={(
            <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="tasks-empty">
              <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('tasks.empty')}</Typography>
              {canCreate && (
                <Button variant="contained" size="small" onClick={openNewTask}>
                  {t('tasks.actions.new')}
                </Button>
              )}
            </Stack>
          )}
          extraParams={extraParams}
          toolbarExtras={taskScopeToolbar}
        />
      )}
      <CsvExportDialogV2
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        endpoint="/tasks"
        title={t('tasks.csv.exportTitle')}
        params={exportParams}
        presets={[{ name: 'enrichment', label: t('tasks.csv.presetEnrichment') }]}
      />
      <CsvImportDialogV2
        open={importOpen}
        onClose={() => setImportOpen(false)}
        endpoint="/tasks"
        title={t('tasks.csv.importTitle')}
        onImported={() => setRefreshKey((k) => k + 1)}
      />
    </>
  );
}
