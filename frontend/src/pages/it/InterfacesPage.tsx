import useApplicationClassificationCatalog from '../../hooks/useApplicationClassificationCatalog';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Stack,
  Typography,
  Link,
  ToggleButton,
  ToggleButtonGroup,
  useTheme,
} from '@mui/material';
import { useLocation, useNavigate } from 'react-router-dom';
import { ICellRendererParams } from 'ag-grid-community';
import ContentCopyIcon from '@mui/icons-material/ContentCopy';
import PageHeader from '../../components/PageHeader';
import { useNotify } from '../../components/notify/NotifyProvider';
import ServerDataGrid, { EnhancedColDef } from '../../components/ServerDataGrid';
import CheckboxSetFilter, { type CheckboxSetFilterOption } from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import { LinkCellRenderer, wholeCellLinkSx } from '../../components/grid/renderers';
import { getEnvDotColor } from '../../components/grid/renderers/StatusCellRenderer';
import { StatusDot } from '../../components/design';
import InterfaceDuplicateDialog from './components/InterfaceDuplicateDialog';
import { useAuth } from '../../auth/AuthContext';
import ForbiddenPage from '../ForbiddenPage';
import useItOpsEnumOptions from '../../hooks/useItOpsEnumOptions';
import DeleteSelectedButton from '../../components/DeleteSelectedButton';
import { recordsInUseCheck } from '../../utils/deleteCheck';
import api from '../../api';

import { useTranslation } from 'react-i18next';
import { useLocale } from '../../i18n/useLocale';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { classificationText } from '../../utils/applicationClassification';
import { environmentLabel } from '../../utils/applicationEnvironments';
import { setListFiltersParam, withListContext } from '../../lib/listContext';
import { countValueFormatter } from '../../components/grid/countValueFormatter';
import ExportFormatButton from '../../components/csv/ExportFormatButton';
import type { ExportFormat } from '../../components/csv/exportFormat';
import { downloadServerExport } from '../../components/csv/serverExport';
import InstanceFilters from './components/interface-selection/InstanceFilters';
import {
  instanceSelectionCount, interfaceExportWarningKeys, interfaceTargetSort, isInterfaceQueryRefusal, readInstanceSelection,
  writeInstanceSelection,
  type InstanceSelection,
} from './components/interface-selection/instanceSelection';
import { exportRefusalKey, type ExportRefusalKey } from './components/leg-inventory/exportRefusal';
import InterfaceFileImportDialog from './components/interface-file-import/InterfaceFileImportDialog';
import { isBusinessContributorProfile } from '../../hooks/useBusinessContributorApplicationVisibility';
import HalfInterfaceGroupsView, { HalfInterfaceFilterChip } from './components/interface-groups/HalfInterfaceGroupsView';
import {
  GROUP_BY_HALF_INTERFACE, GROUP_PARAM, SHARED_LEG_PARAM, listQueryOf, refusedField,
} from './components/interface-groups/halfInterfaceView';
type InterfaceRow = {
  id: string;
  interface_reference: string;
  interface_id?: string | null;
  name: string;
  business_process_id?: string | null;
  business_process_name?: string | null;
  source_application_name: string;
  target_application_name: string;
  integration_route_type: 'direct' | 'via_middleware' | null;
  integration_routes?: string[];
  integration_pattern: string[];
  data_format: string[];
  middleware: Array<{ name: string; reference: string }>;
  lifecycle: string;
  criticality: string;
  classification_incomplete?: boolean;
  interface_type: string | null;
  data_category: string | null;
  contains_pii: boolean;
  /** The companies the interface serves, by name: those of its instances, else those its applications could serve. */
  companies?: string[];
  /** They are all the companies of the workspace. */
  whole_group?: boolean;
  restricted_companies?: string[];
  /** The restriction holds a company of neither application (rule I2, stored before it). */
  companies_out_of_rule?: boolean;
  bindings_count?: number;
  environment_coverage?: number;
  binding_environments?: string[];
  /** Counted on the instances the selection keeps. */
  environment_count?: number;
  interface_instance_count?: number;
  usage_count?: number;
  shared_leg_count?: number;
  /** The attachments of the instances kept, in the order of the environments. */
  interface_instance_environments?: string[];
  created_at: string;
};

export default function InterfacesPage() {
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const businessLabel = (code?: string | null) => classificationCatalog?.businessCriticalityLevels.find((item) => item.code === code)?.label || code || classificationText('Not set');
  const { t, i18n } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const theme = useTheme();
  const navigate = useNavigate();
  const { hasLevel, profile } = useAuth();
  const { labelFor, byField } = useItOpsEnumOptions();
  const gridApiRef = useRef<any>(null);
  const [selectedRows, setSelectedRows] = useState<InterfaceRow[]>([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const notify = useNotify();
  const canCreate = hasLevel('applications', 'manager');
  const openNewInterface = () => navigate('/it/interfaces/new/flow');
  const canAdmin = hasLevel('applications', 'admin');
  const location = useLocation();
  const selection = useMemo<InstanceSelection>(
    () => readInstanceSelection(new URLSearchParams(location.search)),
    [location.search],
  );
  const selectionKey = JSON.stringify(selection);
  const selectionRef = useRef(selection);
  selectionRef.current = selection;
  // The view by half-interface (`group`), and the list's half-interface filter in the view by interface.
  const address = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const grouped = address.get(GROUP_PARAM) === GROUP_BY_HALF_INTERFACE;
  const sharedLegId = !grouped ? address.get(SHARED_LEG_PARAM)?.trim() ?? '' : '';
  // The grouped view unmounts the grid. A new grid has no selected rows.
  React.useLayoutEffect(() => {
    if (grouped) {
      setSelectedRows([]);
      setDuplicateDialogOpen(false);
    }
  }, [grouped]);
  const sharedLegRef = useRef(sharedLegId);
  sharedLegRef.current = sharedLegId;
  const listQueryKey = JSON.stringify(listQueryOf(address));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const listQuery = useMemo(() => JSON.parse(listQueryKey) as Record<string, string>, [listQueryKey]);
  // The name of the half-interface the person came from, so the filter shows it without a read.
  const [legName, setLegName] = useState<{ id: string; name: string } | null>(null);
  const [legRefused, setLegRefused] = useState(false);
  // The saved filters of the address are gone: the groups read without them, and one line says so.
  const [contextLost, setContextLost] = useState(false);
  const extraParams = useMemo(
    () => ({ view: 'usages', ...selection, ...(sharedLegId ? { [SHARED_LEG_PARAM]: sharedLegId } : {}) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selectionKey, sharedLegId],
  );
  const writeAddress = useCallback((change: (next: URLSearchParams) => URLSearchParams | void, push = false) => {
    const next = new URLSearchParams(location.search);
    navigate({ search: (change(next) ?? next).toString() }, { replace: !push });
  }, [location.search, navigate]);
  const setSelection = useCallback((next: InstanceSelection) => writeAddress((params) => writeInstanceSelection(params, next)), [writeAddress]);
  const clearSharedLeg = () => writeAddress((params) => { params.delete(SHARED_LEG_PARAM); });
  const clearNarrowing = () => writeAddress((params) => { params.delete(SHARED_LEG_PARAM); return writeInstanceSelection(params, {}); });
  const clearListQuery = (params: URLSearchParams) => { for (const name of ['q', 'filters', 'ctx']) params.delete(name); };
  // A change of view is a step of the history: the way back returns to the other view.
  // The notices of one view leave with it.
  const setGrouped = (on: boolean) => {
    setLegRefused(false);
    setContextLost(false);
    writeAddress((params) => {
      params.delete(SHARED_LEG_PARAM);
      if (on) params.set(GROUP_PARAM, GROUP_BY_HALF_INTERFACE); else params.delete(GROUP_PARAM);
    }, true);
  };
  const seeInList = (id: string, name: string) => {
    setLegName({ id, name });
    setLegRefused(false);
    writeAddress((params) => { params.delete(GROUP_PARAM); params.set(SHARED_LEG_PARAM, id); }, true);
  };
  const [exportError, setExportError] = useState<ExportRefusalKey | null>(null);
  // The interface file loads for an Applications member, a restricted Business Contributor aside (as the server).
  const canImportFile = hasLevel('applications', 'member') && !isBusinessContributorProfile(profile);
  const [importOpen, setImportOpen] = useState(false);

  const isPlainLeftClick = useCallback((event: React.MouseEvent) => {
    return (
      event.button === 0
      && !event.metaKey
      && !event.ctrlKey
      && !event.shiftKey
      && !event.altKey
    );
  }, []);

  // The grid's sort, search and filters, so prev/next in the workspace walks the filtered set.
  const lastQueryRef = useRef<{ sort: string; q: string; filters: any } | null>(null);
  const getInterfaceHref = useCallback((row: InterfaceRow | null | undefined) => {
    if (!row?.id) return undefined;
    const sp = new URLSearchParams();
    const state = lastQueryRef.current;
    if (state?.sort) sp.set('sort', state.sort);
    if (state?.q) sp.set('q', state.q);
    setListFiltersParam(sp, '/interfaces', state?.filters);
    for (const [name, value] of Object.entries(selectionRef.current)) if (value) sp.set(name, value);
    if (sharedLegRef.current) sp.set(SHARED_LEG_PARAM, sharedLegRef.current);
    const qs = sp.toString();
    return `/it/interfaces/${row.interface_reference || row.id}/overview${qs ? `?${qs}` : ''}`;
  }, []);

  const handleInternalNavigate = useCallback((event: React.MouseEvent, href: string | undefined) => {
    if (!href) return;
    if (!isPlainLeftClick(event)) return;
    event.preventDefault();
    navigate(href);
  }, [isPlainLeftClick, navigate]);

  const handleOpenDuplicateDialog = () => {
    if (selectedRows.length !== 1) return;
    setDuplicateDialogOpen(true);
  };

  const handleDuplicated = (newInterface: { id: string; name: string }) => {
    notify({ message: t('it:pages.interfaces.duplicated', { name: newInterface.name }) });
    setRefreshKey((k) => k + 1);
    // The page may have left the list while the copy was on its way: a destroyed grid takes the
    // call as a warning, it does not throw.
    const gridApi = gridApiRef.current;
    if (gridApi && !gridApi.isDestroyed?.()) gridApi.deselectAll?.();
    setDuplicateDialogOpen(false);
  };

  const ClickToWorkspace = useMemo(() => {
    const Cell: React.FC<ICellRendererParams<InterfaceRow, any>> = (params) => (
      <LinkCellRenderer
        {...params}
        linkType="internal"
        getHref={getInterfaceHref}
        onNavigate={(href) => navigate(href)}
      />
    );
    return Cell;
  }, [getInterfaceHref, navigate]);

  const EnvPills = useMemo(() => {
    const mode = theme.palette.mode;
    const Cell: React.FC<ICellRendererParams<InterfaceRow, any>> = (params) => {
      const envs = params.data?.interface_instance_environments || [];
      if (!envs || envs.length === 0) return null;
      return (
        <Link
          href={getInterfaceHref(params.data as InterfaceRow)}
          onClick={(event) => handleInternalNavigate(event, getInterfaceHref(params.data as InterfaceRow))}
          sx={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 1,
            cursor: 'pointer',
            alignItems: 'center',
            height: '100%',
            color: 'inherit',
            textDecoration: 'none',
            ...wholeCellLinkSx,
          }}
        >
          {envs.map((env) => (
            <Box
              key={env}
              component="span"
              sx={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: '5px',
                fontSize: '0.75rem',
                fontWeight: 500,
                color: 'text.primary',
                lineHeight: 1,
              }}
            >
              <StatusDot color={getEnvDotColor(env, mode)} />
              {environmentLabel(t, env)}
            </Box>
          ))}
        </Link>
      );
    };
    return Cell;
  }, [getInterfaceHref, handleInternalNavigate, t, theme.palette.mode]);

  // Business processes the interfaces use, read through the interfaces permission.
  const getBusinessProcessValues = useCallback(async (): Promise<CheckboxSetFilterOption[]> => {
    const res = await api.get<Array<{ value: string | null; label: string | null }>>('/interfaces/filter-values/business-processes');
    return (res.data || []).map((option) => ({ value: option.value, label: option.label ?? undefined }));
  }, []);

  const getMiddlewareValues = useCallback(async (): Promise<CheckboxSetFilterOption[]> => {
    const res = await api.get<Array<{ value: string | null; label: string | null }>>('/interfaces/filter-values/middleware');
    return res.data.map(({ value, label }) => ({
      value,
      label: value == null ? t('pages.interfaces.noMiddleware') : `${label} (${value})`,
    }));
  }, [t]);

  // The companies the interfaces have by name, and "None" for those without any.
  const getCompanyValues = useCallback(async (): Promise<CheckboxSetFilterOption[]> => {
    const res = await api.get<Array<{ value: string | null; label: string | null }>>('/interfaces/filter-values/companies');
    return (res.data || []).map((option) => ({ value: option.value, label: option.value == null ? t('pages.applications.noCompany') : option.label ?? undefined }));
  }, [t]);

  if (!hasLevel('applications', 'reader')) {
    return <ForbiddenPage resource="applications" level="reader" />;
  }

  // The counts follow the instance selection: the header says so on hover.
  const countedHint = { headerTooltip: t('components.interfaceSelection.counted') };

  // Set filters send codes; the options show the same labels as the cells.
  const setFilter = (values: CheckboxSetFilterOption[]) => ({
    filter: CheckboxSetFilter,
    floatingFilterComponent: CheckboxSetFloatingFilter,
    filterParams: { values, searchable: false },
  });
  const routeTypes = [
    { value: 'direct', label: t('enums.routeType.direct') },
    { value: 'via_middleware', label: t('enums.routeType.viaMiddleware') },
  ];
  const yesNoValues: CheckboxSetFilterOption[] = [
    { value: 'true', label: t('enums.yesNo.yes') },
    { value: 'false', label: t('enums.yesNo.no') },
  ];

  // The first label and "+N", as the owners columns of the applications list.
  const firstLabel = (names?: string[] | null) => {
    const list = names ?? [];
    return list.length === 0 ? '—' : `${list[0]}${list.length > 1 ? ` +${list.length - 1}` : ''}`;
  };
  const companyFilter = {
    filter: CheckboxSetFilter,
    floatingFilterComponent: CheckboxSetFloatingFilter,
    filterParams: { getValues: getCompanyValues, emptyLabel: t('pages.applications.noCompany') },
  };

  const flowColumn = (field: 'integration_pattern' | 'data_format'): EnhancedColDef<InterfaceRow> => {
    const pattern = field === 'integration_pattern';
    const label = (code: string) => labelFor(pattern ? 'interfacePattern' : 'interfaceFormat', code);
    const labels = (row?: InterfaceRow) => row?.[field]?.map(label) ?? [];
    return {
      headerName: pattern ? t('workspace.interface.flow.pattern') : t('workspace.interface.flow.format'),
      field,
      width: pattern ? 240 : 160,
      sortable: false,
      valueFormatter: ({ data, api }) => {
        const codes = data?.[field] ?? [];
        // Never tuck the only match behind "+1" or a clipped format list.
        const selected: string[] | undefined = codes.length > 1 ? api?.getFilterModel()[field]?.values : undefined;
        const ordered = selected?.length
          ? [...codes].sort((a, b) => Number(selected.includes(b)) - Number(selected.includes(a)))
          : codes;
        return pattern ? firstLabel(ordered.map(label)) : ordered.map(label).join(', ') || '—';
      },
      cellRendererParams: { tooltip: (row: InterfaceRow) => labels(row).join(', ') },
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        excludeMode: false,
        getValues: async (): Promise<CheckboxSetFilterOption[]> => {
          const { data } = await api.get<Array<string | null>>(`/interfaces/filter-values/flow/${field}`);
          return data.map((value) => ({ value, label: value == null ? undefined : label(value) }));
        },
      },
      cellRenderer: ClickToWorkspace,
    };
  };

  const columns: EnhancedColDef<InterfaceRow>[] = [
    {
      headerName: t('pages.interfaces.columns.reference'),
      field: 'interface_reference',
      width: 150,
      cellRenderer: ClickToWorkspace,
      cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
    },
    {
      headerName: t('pages.interfaces.columns.interfaceCode'),
      field: 'interface_id',
      width: 170,
      cellRenderer: ClickToWorkspace,
      cellStyle: { fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace", fontSize: '12px', color: 'var(--kanap-text-secondary)', fontVariantNumeric: 'tabular-nums' },
      defaultHidden: true,
    },
    {
      headerName: t('common.name'),
      field: 'name',
      minWidth: 220,
      cellRenderer: ClickToWorkspace,
    },
    {
      headerName: t('pages.interfaces.columns.environments'),
      field: 'binding_environments',
      width: 200,
      sortable: false,
      cellRenderer: EnvPills,
    },
    { headerName: t('pages.interfaces.columns.sourceApp'), field: 'source_application_name', tooltipField: 'source_application_name', width: 200, cellRenderer: ClickToWorkspace },
    {
      headerName: t('pages.interfaces.columns.targetApp'),
      field: 'target_application_name',
      tooltipField: 'target_application_name',
      width: 200,
      cellRenderer: ClickToWorkspace,
    },
    {
      headerName: t('workspace.interface.fields.routeType'),
      field: 'integration_route_type',
      width: 170,
      ...setFilter(routeTypes),
      valueFormatter: (p) => (p.data?.integration_routes ?? [p.value])
        .map((value: string) => routeTypes.find(option => option.value === value)?.label).filter(Boolean).join(', '),
      tooltipValueGetter: p => p.valueFormatted,
      cellRenderer: ClickToWorkspace,
    },
    {
      headerName: t('workspace.interface.flow.middleware'),
      field: 'middleware',
      width: 200,
      sortable: false,
      valueFormatter: (p) => p.data?.middleware?.map((app) => app.name).join(', ') || '—',
      tooltipValueGetter: (p) => p.data?.middleware?.map((app) => `${app.name} (${app.reference})`).join(', '),
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: getMiddlewareValues, emptyLabel: t('pages.interfaces.noMiddleware'), excludeMode: false },
      cellRenderer: ClickToWorkspace,
    },
    flowColumn('integration_pattern'),
    flowColumn('data_format'),
    {
      headerName: t('pages.interfaces.columns.companies'),
      field: 'companies',
      width: 200,
      sortable: false,
      valueFormatter: (p) => (p.data?.whole_group ? t('workspace.application.ownership.wholeGroup') : firstLabel(p.value as string[] | undefined)),
      ...companyFilter,
      cellRenderer: ClickToWorkspace,
    },
    {
      headerName: t('common.lifecycle'),
      field: 'lifecycle',
      width: 140,
      valueFormatter: (p) => labelFor('lifecycleStatus', p.value) || p.value || '',
      ...setFilter(byField.lifecycleStatus.map((opt) => ({ value: opt.code, label: labelFor('lifecycleStatus', opt.code) }))),
      cellRenderer: ClickToWorkspace,
    },
    {
      headerName: t('pages.connections.columns.criticality'),
      field: 'criticality',
      valueFormatter: (p) => `${businessLabel(p.value)}${p.data?.classification_incomplete ? ` (${classificationText('Incomplete inheritance')})` : ''}`,
      width: 140,
      ...setFilter([
        ...(classificationCatalog?.businessCriticalityLevels ?? []).map((level) => ({ value: level.code, label: level.label })),
        { value: null },
      ]),
      cellRenderer: ClickToWorkspace,
    },
    { headerName: t('pages.assets.columns.created'), field: 'created_at', width: 180, filter: 'agDateColumnFilter', valueFormatter: (p: any) => formatShortInstantDate(p.value as string | null, locale), cellRenderer: ClickToWorkspace },
    {
      headerName: t('pages.interfaces.columns.businessProcess'),
      field: 'business_process_id',
      width: 200,
      valueFormatter: (p) => p.data?.business_process_name || '',
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: { getValues: getBusinessProcessValues },
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.interfaceType'),
      field: 'interface_type',
      width: 140,
      ...setFilter([...byField.interfaceType.map((opt) => ({ value: opt.code, label: labelFor('interfaceType', opt.code) })), { value: null }]),
      valueFormatter: (p) => labelFor('interfaceType', p.value) || p.value || '',
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.dataCategory'),
      field: 'data_category',
      width: 120,
      ...setFilter([...byField.interfaceDataCategory.map((opt) => ({ value: opt.code, label: labelFor('interfaceDataCategory', opt.code) })), { value: null }]),
      valueFormatter: (p) => labelFor('interfaceDataCategory', p.value) || p.value || '',
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.containsPii'),
      field: 'contains_pii',
      width: 130,
      ...setFilter(yesNoValues),
      valueFormatter: (p) => (p.value ? t('enums.yesNo.yes') : t('enums.yesNo.no')),
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.restrictedCompanies'),
      field: 'restricted_companies',
      width: 200,
      sortable: false,
      valueFormatter: (p) => firstLabel(p.value as string[] | undefined),
      ...companyFilter,
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.companiesOutOfRule'),
      field: 'companies_out_of_rule',
      width: 200,
      sortable: false,
      ...setFilter(yesNoValues),
      valueFormatter: (p) => (p.value ? t('enums.yesNo.yes') : t('enums.yesNo.no')),
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
    },
    {
      headerName: t('pages.interfaces.columns.envCoverage'),
      field: 'environment_coverage',
      width: 140,
      sortable: true,
      filter: false,
      valueFormatter: (p) => countValueFormatter({ value: p.data?.environment_count ?? p.value ?? 0 }),
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
      ...countedHint,
    },
    {
      headerName: t('pages.interfaces.columns.bindings'),
      field: 'bindings_count',
      width: 120,
      sortable: true,
      filter: false,
      valueFormatter: (p) => countValueFormatter({ value: p.data?.usage_count ?? p.value ?? 0 }),
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
      ...countedHint,
    },
    ...(['interface_instance_count', 'shared_leg_count'] as const).map((field): EnhancedColDef<InterfaceRow> => ({
      headerName: t(field === 'interface_instance_count' ? 'pages.interfaces.columns.instances' : 'pages.interfaces.columns.halfInterfaces'),
      field,
      width: 130,
      filter: false,
      valueFormatter: (p) => countValueFormatter({ value: p.value ?? 0 }),
      cellRenderer: ClickToWorkspace,
      defaultHidden: true,
      ...countedHint,
    })),
  ];

  // An interface of a group, under the list's settings and that group, so prev/next walks the group.
  const groupInterfaceHref = (reference: string, legId: string) => {
    const sp = writeInstanceSelection(new URLSearchParams(listQuery), selection);
    const sort = address.get('sort');
    if (sort) sp.set('sort', sort);
    sp.set(SHARED_LEG_PARAM, legId);
    sp.set(GROUP_PARAM, GROUP_BY_HALF_INTERFACE);
    return `/it/interfaces/${reference}/overview?${sp.toString()}`;
  };

  const exportList = async (format: ExportFormat) => {
    setExportError(null);
    const state = lastQueryRef.current;
    try {
      // Filters too long for an address go as the list's saved context, as the list requests send them.
      const params = await withListContext('/interfaces', grouped ? { ...listQuery, ...selection } : {
        q: state?.q, filters: state?.filters && Object.keys(state.filters).length ? JSON.stringify(state.filters) : undefined, ...selection,
        ...(sharedLegId ? { [SHARED_LEG_PARAM]: sharedLegId } : {}),
      }) as Record<string, string | undefined>;
      const { warnings } = await downloadServerExport({
        url: '/interface-files/export', format, language: i18n.resolvedLanguage, fileBase: 'interfaces', params: { ...params, file_version: 'auto' },
      });
      const keys = interfaceExportWarningKeys(warnings);
      if (keys.length) notify({ message: keys.map((key) => t(key)).join(' '), tone: 'info' });
    } catch (error) {
      const key = await exportRefusalKey(error);
      setExportError(key === 'exportGone' ? 'exportFailed' : key);
    }
  };

  const actions = (
    <Stack direction="row" spacing={1}>
      {canCreate && (
        <Button variant="action-primary" onClick={openNewInterface}>
          {t('pages.interfaces.addInterface')}
        </Button>
      )}
      {canCreate && !grouped && (
        <Button
          variant="action"
          startIcon={<ContentCopyIcon sx={{ fontSize: '14px !important' }} />}
          onClick={handleOpenDuplicateDialog}
          disabled={selectedRows.length !== 1}
        >
          {t('pages.interfaces.duplicateInterface')}
        </Button>
      )}
      {canAdmin && !grouped && (
        <DeleteSelectedButton
          selectedRows={selectedRows}
          endpoint="/interfaces/bulk"
          getItemId={(row) => row.id}
          getItemName={(row) => row.name}
          gridApi={gridApiRef.current}
          onDeleteSuccess={() => {
            setRefreshKey((k) => k + 1);
          }}
          // Asked on click: interfaces with instances are kept, unless the option deletes them too.
          checkDelete={async (ids) => ({ ...(await recordsInUseCheck('/interfaces', ids)), cascadeLifts: ['INTERFACE_HAS_BINDINGS'] })}
          itemLabels={{
            toDelete: (count) => t('pages.interfaces.delete.toDelete', { count }),
            kept: (count) => t('pages.interfaces.delete.kept', { count }),
            // The line above already says why: the names alone.
            keptReason: () => '',
            deleted: (count) => t('pages.interfaces.delete.deleted', { count }),
          }}
          cascadeOption={{
            label: t('pages.interfaces.alsoDeleteBindings'),
            description: t('pages.interfaces.deleteBindingsDescription'),
            apiKey: 'deleteRelatedBindings',
          }}
        />
      )}
      {canImportFile && <Button variant="action" onClick={() => setImportOpen(true)}>{t('common:buttons.import')}</Button>}
      <ExportFormatButton label={t('common:buttons.export')} onExport={exportList} />
    </Stack>
  );

  const emptyState = (
    <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="interfaces-empty">
      <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('pages.interfaces.empty')}</Typography>
      {canCreate && (
        <Button variant="contained" size="small" onClick={openNewInterface}>
          {t('pages.interfaces.addInterface')}
        </Button>
      )}
    </Stack>
  );

  return (
    <>
      <PageHeader title={t('pages.interfaces.title')} actions={actions} />
      {exportError && (
        <Alert severity="error" onClose={() => setExportError(null)} sx={{ mb: 1 }}>{t(`pages.interfaces.exportErrors.${exportError}`)}</Alert>
      )}
      {legRefused && (
        <Alert severity="warning" onClose={() => setLegRefused(false)} sx={{ mb: 1 }}>{t('components.interfaceSelection.halfInterfaceInvalid')}</Alert>
      )}
      {contextLost && (
        <Alert severity="info" onClose={() => setContextLost(false)} sx={{ mb: 1 }}>{t('common:filters.linkFiltersLost')}</Alert>
      )}
      <ToggleButtonGroup size="small" exclusive value={grouped ? 'group' : 'list'} sx={{ mb: 1.5 }}
        onChange={(_, value: string | null) => { if (value) setGrouped(value === 'group'); }}>
        <ToggleButton value="list">{t('pages.interfaces.byHalfInterface.byInterface')}</ToggleButton>
        <ToggleButton value="group">{t('pages.interfaces.byHalfInterface.byHalfInterface')}</ToggleButton>
      </ToggleButtonGroup>
      {grouped ? (
        <HalfInterfaceGroupsView
          listQuery={listQuery}
          selection={selection}
          sort={interfaceTargetSort(address.get('sort') || 'interface_reference:ASC')}
          onSelection={setSelection}
          onClearListQuery={() => writeAddress(clearListQuery)}
          onReset={() => writeAddress((params) => { clearListQuery(params); return writeInstanceSelection(params, {}); })}
          onSeeInList={seeInList}
          interfaceHref={groupInterfaceHref}
          lifecycleLabel={(code) => labelFor('lifecycleStatus', code) || code}
          emptyState={emptyState}
          onContextLost={() => { setContextLost(true); writeAddress((params) => { params.delete('ctx'); }); }}
        />
      ) : (
      <ServerDataGrid<InterfaceRow>
        emptyState={emptyState}
        columns={columns}
        endpoint="/interfaces"
        extraParams={extraParams}
        toolbarExtras={
          <Stack direction="row" alignItems="center" useFlexGap flexWrap="wrap" sx={{ columnGap: 2, rowGap: 1 }}>
            <InstanceFilters inline value={selection} onChange={setSelection} />
            {sharedLegId && (
              <HalfInterfaceFilterChip
                id={sharedLegId}
                name={legName?.id === sharedLegId ? legName.name : undefined}
                onClear={clearSharedLeg}
                onRefused={() => { setLegRefused(true); clearSharedLeg(); }}
              />
            )}
          </Stack>
        }
        extraNarrows={instanceSelectionCount(selection) > 0 || !!sharedLegId}
        serverSort={interfaceTargetSort}
        onResetFilters={clearNarrowing}
        renderLoadError={(error: Error) => (isInterfaceQueryRefusal(error) ? (
          <Alert
            severity="warning"
            action={refusedField(error) === SHARED_LEG_PARAM
              ? <Button color="inherit" size="small" onClick={clearSharedLeg}>{t('pages.interfaces.byHalfInterface.clearFilter')}</Button>
              : <Button color="inherit" size="small" onClick={() => setSelection({})}>{t('components.interfaceSelection.clear')}</Button>}
          >
            {t(refusedField(error) === SHARED_LEG_PARAM ? 'components.interfaceSelection.halfInterfaceInvalid' : 'components.interfaceSelection.invalid')}
          </Alert>
        ) : null)}
        showRowCount
        queryKey="interfaces"
        enableColumnChooser
        enableSearch
        defaultSort={{ field: 'interface_reference', direction: 'ASC' }}
        columnPreferencesKey="it-interfaces"
        refreshKey={refreshKey}
        enableRowSelection={canAdmin || canCreate}
        onSelectionChanged={setSelectedRows}
        onGridApiReady={(api) => {
          gridApiRef.current = api;
        }}
        onQueryStateChange={(state) => {
          lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
        }}
      />
      )}

      <InterfaceDuplicateDialog
        open={duplicateDialogOpen}
        interfaceId={selectedRows[0]?.id ?? null}
        interfaceName={selectedRows[0]?.name || t('it:pages.interfaces.thisInterface')}
        onClose={() => setDuplicateDialogOpen(false)}
        onDuplicated={handleDuplicated}
      />
      {canImportFile && <InterfaceFileImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImported={() => setRefreshKey((k) => k + 1)} />}
    </>
  );
}
