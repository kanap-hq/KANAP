import { usePageTitle } from '../../tenant/workspaceTitle';
import type { TFunction } from 'i18next';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { useNavigate, useNavigationType, useLocation } from 'react-router-dom';
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  ButtonGroup,
  CircularProgress,
  Divider,
  FormControlLabel,
  ListSubheader,
  Menu,
  MenuItem,
  Radio,
  RadioGroup,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha, useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import type { ICellRendererParams } from 'ag-grid-community';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useNotify } from '../../components/notify/NotifyProvider';
import DeleteSelectedButton from '../../components/DeleteSelectedButton';
import DeleteIconButton from '../../components/workspace/DeleteIconButton';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import { recordsInUseCheck } from '../../utils/deleteCheck';
import { ChipToggleContextLine } from '../../components/ChipToggleBar';
import { KanapDialog, PropertyRow, StatusDot, useKanapDialogs } from '../../components/design';
import ServerDataGrid, { withoutColumnFilters } from '../../components/ServerDataGrid';
import type { ColumnLayoutStamp, EnhancedColDef } from '../../components/ServerDataGrid';
import { LinkCellRenderer, levelCellSx } from '../../components/grid/renderers';
import CheckboxSetFilter from '../../components/CheckboxSetFilter';
import CheckboxSetFloatingFilter from '../../components/CheckboxSetFloatingFilter';
import { useAuth } from '../../auth/AuthContext';
import { useGridScopePreference } from '../../hooks/useGridScopePreference';
import FolderTreePanel, { type DraggedFolder } from './components/FolderTreePanel';
import { folderPath } from './components/folderTree';
import { useKnowledgeFolderTree } from './components/knowledgeChoices';
import { CHOSEN_IN_SEARCH, MANAGED_DOCS_LIBRARY_SLUG, placeAddress, readPlace, UNFILED, type KnowledgePlace } from './components/knowledgePlace';
import KnowledgeFolderMoveDialog from './components/KnowledgeFolderMoveDialog';
import KnowledgeMoveDialog from './components/KnowledgeMoveDialog';
import ValidatedBadge from './components/ValidatedBadge';
import KnowledgeTypesManager from './components/KnowledgeTypesManager';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { useLocale } from '../../i18n/useLocale';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { getDotColor, KNOWLEDGE_STATUS_COLORS } from '../../utils/statusColors';
import { drawerAutocompleteListboxSx, drawerMenuItemSx, drawerSelectSx } from '../../theme/formSx';
import {
  knowledgeFolderKeyLabel,
  knowledgeFolderName,
  knowledgeDocumentTypeLabels,
  knowledgeDocumentTypeName,
  knowledgeLibraryKeyLabels,
  knowledgeLibraryName,
} from '../../utils/knowledgeNames';
import { setListFiltersParam, getWithListContext } from '../../lib/listContext';

/** A document status in the reader's language, the same in the cell and in the boxes of its filter. */
function knowledgeStatusLabel(t: TFunction, status: string): string {
  return t(`knowledge:statuses.${status}`, { defaultValue: status });
}

const TEMPLATE_LIBRARY_SLUG = 'templates';

/** The columns that say what the tree says: a place chosen there takes over their filters. */
const PLACE_COLUMNS = ['library_key', 'folder_key'];

/**
 * Before this stamp, opening one library saved its hidden Library column as if the person had hidden
 * it: those layouts show it again, once, and the choice made from then on is kept.
 */
const LAYOUT_STAMP: ColumnLayoutStamp = {
  value: 'library-choice',
  migrate: (saved) => saved.map((col) => (col.colId === 'library_key' ? { ...col, hide: false } : col)),
};

type DocumentRow = {
  id: string;
  item_number: number;
  item_ref: string;
  title: string;
  status: string;
  revision: number | null;
  current_version_number: number | null;
  document_type_name: string | null;
  primary_owner_name: string | null;
  classification_summary: string | null;
  application_names: string | null;
  asset_names: string | null;
  folder_id: string | null;
  library_id: string | null;
  folder_name: string | null;
  /** Stable folder key the folder column filters on: the system key, or a tenant folder's name. */
  folder_key: string | null;
  folder_system_key: string | null;
  template_name: string | null;
  library_name: string | null;
  /** The library slug, the key the library column filters on. */
  library_key: string | null;
  library_slug: string | null;
  validated_revision: number | null;
  validated_at: string | null;
  is_validated_current_revision: boolean;
  is_managed_integrated_document?: boolean;
  can_write?: boolean;
  updated_at: string | null;
};

type DocumentLibrary = {
  id: string;
  name: string;
  slug: string;
  is_system: boolean;
  display_order: number;
  access_mode?: 'default' | 'restricted';
  owner_user_id?: string | null;
  is_restricted?: boolean;
  effective_access_level?: 'reader' | 'writer' | 'admin' | null;
  can_manage?: boolean;
  can_write?: boolean;
  can_delete?: boolean;
};

type KnowledgeContributorOption = {
  id: string;
  email: string;
  first_name?: string | null;
  last_name?: string | null;
  label: string;
};

type KnowledgeLibraryDetail = DocumentLibrary & {
  /** The default library: new documents go there, and it cannot be deleted. */
  is_default?: boolean;
  owner: KnowledgeContributorOption | null;
  readers: KnowledgeContributorOption[];
  writers: KnowledgeContributorOption[];
};

type TemplateListItem = {
  id: string;
  item_number: number;
  title: string;
  document_type_id: string | null;
  document_type_name: string | null;
};

/** What is dragged over the tree: rows of the list, or a folder of the tree itself. */
type Dragged = { rows: DocumentRow[] } | { folder: DraggedFolder };

/** What a move window opens on: the documents or the folder, and where they were dropped, if they were. */
type AskedMove = {
  rows?: DocumentRow[];
  folder?: DraggedFolder;
  libraryId?: string;
  folderId?: string | null;
};

function StatusCellRenderer(props: any) {
  const status = props.value;
  const { t } = useTranslation(['knowledge']);
  const mode = useTheme().palette.mode;
  // No status (a loading placeholder, or an empty value): an empty cell.
  // The key would otherwise be `statuses.undefined`.
  if (status == null || status === '') return null;
  const colorKey = KNOWLEDGE_STATUS_COLORS[status] || 'default';
  return (
    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap sx={{ height: '100%', ...levelCellSx }}>
      <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
        <StatusDot color={getDotColor(colorKey, mode)} />
        <Typography variant="body2" sx={{ color: getDotColor(colorKey, mode), fontWeight: 500, fontSize: '0.8125rem' }}>
          {knowledgeStatusLabel(t, status)}
        </Typography>
      </Box>
      {props.data?.is_validated_current_revision && (
        <ValidatedBadge size="small" iconOnly />
      )}
    </Stack>
  );
}

export default function KnowledgePage() {
  const { hasLevel, profile } = useAuth();
  const { t } = useTranslation(['knowledge', 'common', 'nav']);
  const notify = useNotify();
  const locale = useLocale();
  const dialogs = useKanapDialogs();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const location = useLocation();

  const canManageDocuments = hasLevel('knowledge', 'member');
  const canCreateLibraries = hasLevel('knowledge', 'member');
  const canAdminLibraries = hasLevel('knowledge', 'admin');
  const canMoveAcrossLibraries = canAdminLibraries;

  const queryParams = useMemo(() => new URLSearchParams(location.search), [location.search]);
  const urlScope = useMemo(() => {
    const scope = queryParams.get('docScope');
    if (scope === 'my' || scope === 'team' || scope === 'all') return scope;
    return null;
  }, [queryParams]);

  const [docScope, setDocScope] = useGridScopePreference('knowledge', urlScope);

  const updateQuery = useCallback((patch: Record<string, string | null>, replace = false) => {
    const sp = new URLSearchParams(location.search);
    Object.entries(patch).forEach(([key, value]) => {
      if (!value) sp.delete(key);
      else sp.set(key, value);
    });
    const next = sp.toString();
    if (next === new URLSearchParams(location.search).toString()) return;
    navigate({ pathname: location.pathname, search: next ? `?${next}` : '' }, { replace });
  }, [location.pathname, location.search, navigate]);

  const [createLibraryOpen, setCreateLibraryOpen] = useState(false);
  const [newLibraryName, setNewLibraryName] = useState('');
  const [editingLibrary, setEditingLibrary] = useState<DocumentLibrary | null>(null);
  // The delete window of a library, and its refusal when it is the default one, name the library.
  const deleteLibraryTitle = editingLibrary?.name ? t('common:delete.recordTitle', { name: editingLibrary.name }) : t('dialogs.deleteLibrary.title');
  const [librarySettingsName, setLibrarySettingsName] = useState('');
  const [librarySettingsOwnerId, setLibrarySettingsOwnerId] = useState<string | null>(null);
  const [librarySettingsAccessMode, setLibrarySettingsAccessMode] = useState<'default' | 'restricted'>('default');
  const [librarySettingsReaderIds, setLibrarySettingsReaderIds] = useState<string[]>([]);
  const [librarySettingsWriterIds, setLibrarySettingsWriterIds] = useState<string[]>([]);
  const [accessResetConfirmOpen, setAccessResetConfirmOpen] = useState(false);
  const [deleteLibraryConfirmOpen, setDeleteLibraryConfirmOpen] = useState(false);

  const { data: storedLibraries = [], isPending: librariesPending } = useQuery({
    queryKey: ['knowledge-libraries'],
    queryFn: async () => (await api.get('/knowledge-libraries')).data as DocumentLibrary[],
  });
  // The shipped libraries in the reader's language; the library settings read the stored name.
  const libraries = useMemo(
    () => storedLibraries.map((library) => ({ ...library, name: knowledgeLibraryName(t, library) })),
    [storedLibraries, t],
  );

  const { data: editingLibraryDetail, isLoading: editingLibraryLoading, error: editingLibraryError } = useQuery({
    queryKey: ['knowledge-library', editingLibrary?.id],
    queryFn: async () => (await api.get(`/knowledge-libraries/${editingLibrary?.id}`)).data as KnowledgeLibraryDetail,
    enabled: !!editingLibrary?.id,
  });

  const { data: knowledgeContributorOptions = [] } = useQuery({
    queryKey: ['knowledge-contributor-options'],
    queryFn: async () => (await api.get('/knowledge/contributor-options')).data as KnowledgeContributorOption[],
    enabled: !!editingLibrary,
    staleTime: 5 * 60 * 1000,
  });

  const sortedLibraries = useMemo(() => {
    const userLibraries = libraries.filter((library) => !library.is_system);
    const otherSystemLibraries = libraries.filter(
      (library) => library.is_system
        && library.slug !== MANAGED_DOCS_LIBRARY_SLUG
        && library.slug !== TEMPLATE_LIBRARY_SLUG,
    );
    const managedDocsLibraries = libraries.filter((library) => library.slug === MANAGED_DOCS_LIBRARY_SLUG);
    const templatesLibraries = libraries.filter((library) => library.slug === TEMPLATE_LIBRARY_SLUG);
    return [
      ...userLibraries,
      ...otherSystemLibraries,
      ...managedDocsLibraries,
      ...templatesLibraries,
    ];
  }, [libraries]);

  // The library the address names, else the first one: open in the tree, beside "every library" too.
  const addressLibrary = sortedLibraries.find((row) => row.slug === queryParams.get('library')) ?? sortedLibraries[0] ?? null;
  const askedPlace = useMemo(() => readPlace(queryParams, sortedLibraries), [queryParams, sortedLibraries]);
  const askedFolderId = askedPlace.folder === UNFILED ? null : askedPlace.folder;
  const { data: folderTree } = useKnowledgeFolderTree(addressLibrary?.id ?? null, !!askedFolderId);
  const placeFolder = askedFolderId ? folderPath(folderTree?.items ?? [], askedFolderId).pop() : undefined;
  // The place of the list, which everything on the page follows. A folder that is gone gives its library.
  const folderGone = !!askedFolderId && !!folderTree && !placeFolder;
  const place = useMemo<KnowledgePlace>(
    () => ({ library: askedPlace.library, folder: folderGone ? null : askedPlace.folder }),
    [askedPlace.folder, askedPlace.library, folderGone],
  );
  const library = place.library ? addressLibrary : null;

  // A search starts on every library, and the emptied field gives back the place left in the address.
  // A place chosen meanwhile takes over that one.
  const searching = !!queryParams.get('q');
  /** A place was just chosen and takes filters away, until the grid has dropped them. */
  const placeChosen = useRef(false);
  const choosePlace = (next: KnowledgePlace) => {
    const filters = new URLSearchParams();
    const otherFilters = withoutColumnFilters(lastQueryRef.current?.filters, PLACE_COLUMNS);
    placeChosen.current = !!otherFilters;
    if (otherFilters) setListFiltersParam(filters, '/knowledge', otherFilters);
    updateQuery({
      ...placeAddress(next),
      [CHOSEN_IN_SEARCH]: searching ? '1' : null,
      ...(otherFilters && { filters: filters.get('filters'), ctx: filters.get('ctx') }),
    });
  };
  React.useEffect(() => {
    if (!searching) updateQuery({ [CHOSEN_IN_SEARCH]: null }, true);
  }, [searching, updateQuery]);

  // Back and Forward open the list again on the whole address: its search, sort and filters too.
  const navigationType = useNavigationType();
  const reopened = useRef({ at: location.key, times: 0 });
  if (reopened.current.at !== location.key) {
    reopened.current = { at: location.key, times: reopened.current.times + (navigationType === 'POP' ? 1 : 0) };
  }

  const { data: myTeamConfig, isFetched: isTeamConfigFetched } = useQuery({
    queryKey: ['my-team-config', profile?.id],
    queryFn: async () => {
      const res = await api.get<{ id: string; team_id?: string | null }>(`/portfolio/team-members/by-user/${profile?.id}`);
      return res.data;
    },
    enabled: !!profile?.id,
  });

  const hasTeam = !!myTeamConfig?.team_id;

  React.useEffect(() => {
    if (docScope === 'team' && isTeamConfigFetched && !hasTeam) {
      setDocScope('my');
    }
  }, [docScope, isTeamConfigFetched, hasTeam, setDocScope]);

  const extraParams = useMemo(() => {
    const params: Record<string, any> = {};
    if (docScope === 'my') params.ownerUserId = profile?.id;
    else if (docScope === 'team' && hasTeam) params.teamId = myTeamConfig?.team_id;
    if (library?.id) params.library_id = library.id;
    if (place.folder === UNFILED) params.root_folder = '1';
    else if (place.folder) Object.assign(params, { folder_id: place.folder, include_subfolders: '1' });
    return params;
  }, [docScope, profile?.id, hasTeam, myTeamConfig?.team_id, library?.id, place.folder]);

  const lastQueryRef = useRef<{ sort: string; q: string; filters: any } | null>(null);
  const gridApiRef = useRef<any>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [selectedRows, setSelectedRows] = useState<DocumentRow[]>([]);
  /** The grid's row count (its filters apply), once a page has loaded. */
  const [documentTotal, setDocumentTotal] = useState<number | null>(null);
  const [dragged, setDragged] = useState<Dragged | null>(null);
  const [askedMove, setAskedMove] = useState<AskedMove | null>(null);
  const [moveError, setMoveError] = useState<string | null>(null);

  // The grid drops the filters `choosePlace` took out of the address, once the page is on the new one:
  // it writes its filters in the address it is on. The emptied search that goes back to a library drops
  // the library filter too, as its column is hidden there. Back opens another grid on its own filters.
  const listedEverywhere = useRef(!place.library);
  React.useEffect(() => {
    const columnLeft = listedEverywhere.current && !!place.library && navigationType !== 'POP';
    const dropped = placeChosen.current ? PLACE_COLUMNS : columnLeft ? ['library_key'] : [];
    placeChosen.current = false;
    listedEverywhere.current = !place.library;
    const otherFilters = withoutColumnFilters(lastQueryRef.current?.filters, dropped);
    if (otherFilters && !gridApiRef.current?.isDestroyed?.()) gridApiRef.current?.setFilterModel?.(otherFilters);
  }, [location.search, navigationType, place.library]);

  const buildWorkspaceSearch = useCallback(() => {
    const sp = new URLSearchParams();
    const sort = lastQueryRef.current?.sort || 'updated_at:DESC';
    const q = lastQueryRef.current?.q || '';
    const filters = lastQueryRef.current?.filters || {};
    if (sort) sp.set('sort', sort);
    if (q) sp.set('q', q);
    setListFiltersParam(sp, '/knowledge', filters);
    sp.set('docScope', docScope);
    // The place as the address holds it, with the one the emptied search gives back.
    if (addressLibrary) sp.set('library', addressLibrary.slug);
    for (const key of ['folder_id', 'allLibraries', CHOSEN_IN_SEARCH]) {
      const value = queryParams.get(key);
      if (value) sp.set(key, value);
    }
    if (docScope === 'my' && profile?.id) {
      sp.set('ownerUserId', profile.id);
    } else if (docScope === 'team' && myTeamConfig?.team_id) {
      sp.set('teamId', myTeamConfig.team_id);
    }
    return sp;
  }, [docScope, addressLibrary, queryParams, profile?.id, myTeamConfig?.team_id]);

  const clearSelection = useCallback(() => {
    setSelectedRows([]);
    // Back and Forward open another grid: the former one is gone.
    if (!gridApiRef.current?.isDestroyed?.()) gridApiRef.current?.deselectAll?.();
  }, []);

  const canDragDocuments = canManageDocuments && (!library || !!library.can_write);

  const getDocFilterValues = useCallback((field: string, opts?: {
    labelMap?: Record<string, string>;
    formatLabel?: (value: string) => string;
    order?: Array<string | null>;
    emptyLabel?: string;
  }) => {
    const labelMap = opts?.labelMap;
    const formatLabel = opts?.formatLabel;
    const order = opts?.order;
    const emptyLabel = opts?.emptyLabel ?? t('shared.blank');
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
      const res = await getWithListContext('/knowledge/filter-values', params);
      const values = (res.data?.[field] || []) as Array<string | null>;
      let options = values.map((value) => {
        if (value == null) return { value, label: emptyLabel };
        const key = String(value);
        const label = labelMap && Object.prototype.hasOwnProperty.call(labelMap, key)
          ? labelMap[key]
          : formatLabel ? formatLabel(key) : key;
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
  }, [t]);

  const ClickableCell: React.FC<ICellRendererParams<DocumentRow, any>> = (params) => (
    <LinkCellRenderer
      {...params}
      linkType="internal"
      getHref={(data) => {
        const sp = buildWorkspaceSearch();
        const ref = data?.item_ref || data?.id;
        if (!ref) return null;
        return `/knowledge/${ref}?${sp.toString()}`;
      }}
      onNavigate={(href) => navigate(href)}
    />
  );

  const DragHandleCell: React.FC<ICellRendererParams<DocumentRow, any>> = (params) => {
    const row = params.data;
    const disabled = !row?.id
      || row?.can_write === false
      || !!row?.is_managed_integrated_document
      || moveDocumentsMutation.isPending;
    const disabledReason = row?.is_managed_integrated_document
      ? t('messages.managedDocsCannotMove')
      : row?.can_write === false
        ? t('messages.noPermissionMoveSelectedDocuments')
        : '';
    return (
      <Tooltip title={disabled ? disabledReason : t('messages.dragToFolderOrLibrary')}>
        <Box
          component="span"
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            height: '100%',
            color: disabled ? 'text.disabled' : 'text.secondary',
            cursor: disabled ? 'not-allowed' : 'grab',
          }}
          draggable={!disabled}
          onClick={(event) => event.stopPropagation()}
          onDragStart={(event: React.DragEvent<HTMLSpanElement>) => handleDocumentDragStart(event, row)}
          onDragEnd={() => setDragged(null)}
        >
          <DragIndicatorIcon fontSize="small" />
        </Box>
      </Tooltip>
    );
  };

  const columns: EnhancedColDef<DocumentRow>[] = useMemo(() => {
    const nextColumns: EnhancedColDef<DocumentRow>[] = [];

    if (canDragDocuments) {
      nextColumns.push({
        colId: '__drag__',
        headerName: '',
        width: 42,
        maxWidth: 42,
        minWidth: 42,
        pinned: 'left',
        lockPinned: true,
        lockPosition: 'left',
        sortable: false,
        filter: false,
        resizable: false,
        suppressMovable: true,
        suppressColumnsToolPanel: true,
        cellRenderer: DragHandleCell,
      });
    }

    nextColumns.push({
      field: 'item_ref',
      headerName: t('columns.ref'),
      width: 100,
      cellRenderer: ClickableCell,
    });
    nextColumns.push({
      field: 'title',
      headerName: t('columns.title'),
      flex: 1.5,
      minWidth: 200,
      filter: 'agTextColumnFilter',
      cellRenderer: ClickableCell,
    });
    nextColumns.push({
      field: 'status',
      headerName: t('columns.status'),
      width: 190,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getDocFilterValues('status', {
          formatLabel: (value) => knowledgeStatusLabel(t, value),
          order: ['draft', 'in_review', 'published', 'archived', 'obsolete'],
        }),
        // A value the server omits (no document has it) is still selected by a restored or linked filter.
        labelFormatter: (value: string | null) => (value == null ? t('shared.blank') : knowledgeStatusLabel(t, value)),
        searchable: false,
      },
      cellRenderer: StatusCellRenderer,
    });
    nextColumns.push({
      field: 'document_type_name',
      headerName: t('columns.type'),
      width: 160,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
        filterParams: {
        getValues: getDocFilterValues('document_type_name', { labelMap: knowledgeDocumentTypeLabels(t), emptyLabel: t('shared.none') }),
      },
      cellRenderer: ClickableCell,
      valueFormatter: (p: any) => knowledgeDocumentTypeName(t, p.value) || t('shared.document'),
    });
    nextColumns.push({
      field: 'current_version_number',
      headerName: t('columns.version'),
      width: 90,
      filter: 'agNumberColumnFilter',
      cellRenderer: ClickableCell,
      valueFormatter: (p: any) => p.value != null ? `v${p.value}` : '',
    });
    nextColumns.push({
      field: 'primary_owner_name',
      headerName: t('columns.owner'),
      flex: 1,
      minWidth: 140,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getDocFilterValues('primary_owner_name'),
      },
      cellRenderer: ClickableCell,
    });
    // Folder and library filter and sort on stable keys; the cells and the filter show the names,
    // the shipped ones in the reader's language.
    nextColumns.push({
      field: 'folder_key',
      headerName: t('columns.folder'),
      width: 150,
      sortable: false,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getDocFilterValues('folder_key', {
          emptyLabel: t('shared.unfiled'),
          formatLabel: (value) => knowledgeFolderKeyLabel(t, value),
        }),
        labelFormatter: (value: string | null) => (value == null ? t('shared.unfiled') : knowledgeFolderKeyLabel(t, value)),
      },
      cellRenderer: ClickableCell,
      valueFormatter: (p: any) => (p.data?.folder_name
        ? knowledgeFolderName(t, { system_key: p.data.folder_system_key, name: p.data.folder_name })
        : t('shared.unfiled')),
    });
    nextColumns.push({
      field: 'template_name',
      headerName: t('columns.template'),
      width: 180,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getDocFilterValues('template_name', { emptyLabel: t('shared.none') }),
      },
      cellRenderer: ClickableCell,
      // Not `hide`, which would hide it again each time the page hands its columns to the grid.
      defaultHidden: true,
    });
    const libraryKeyLabels = knowledgeLibraryKeyLabels(t, storedLibraries);
    nextColumns.push({
      field: 'library_key',
      headerName: t('columns.library'),
      width: 160,
      filter: CheckboxSetFilter,
      floatingFilterComponent: CheckboxSetFloatingFilter,
      filterParams: {
        getValues: getDocFilterValues('library_key', {
          emptyLabel: t('shared.unknown'),
          labelMap: libraryKeyLabels,
        }),
        labelFormatter: (value: string | null) => (value == null ? t('shared.unknown') : (libraryKeyLabels[value] ?? value)),
      },
      cellRenderer: ClickableCell,
      valueFormatter: (p: any) => knowledgeLibraryName(t, { slug: p.data?.library_slug, name: p.data?.library_name }),
      // Every row of one library would say the same.
      unused: !!place.library,
    });
    nextColumns.push({
      field: 'updated_at',
      headerName: t('columns.updated'),
      width: 120,
      filter: 'agDateColumnFilter',
      cellRenderer: ClickableCell,
      valueFormatter: (params) => formatShortInstantDate(params.value, locale),
    });

    return nextColumns;
  }, [ClickableCell, DragHandleCell, canDragDocuments, getDocFilterValues, locale, place.library, storedLibraries, t]);

  const createLibraryMutation = useMutation({
    mutationFn: async () => {
      return (await api.post('/knowledge-libraries', { name: newLibraryName.trim() })).data as DocumentLibrary;
    },
    onSuccess: async (created) => {
      setCreateLibraryOpen(false);
      setNewLibraryName('');
      await qc.invalidateQueries({ queryKey: ['knowledge-libraries'] });
      choosePlace({ library: created.slug, folder: null });
    },
  });

  const saveLibraryMutation = useMutation({
    mutationFn: async () => {
      if (!editingLibrary) return null;
      return (await api.patch(`/knowledge-libraries/${editingLibrary.id}`, {
        name: librarySettingsName.trim(),
        owner_user_id: librarySettingsOwnerId,
        access_mode: librarySettingsAccessMode,
        reader_user_ids: librarySettingsAccessMode === 'restricted' ? librarySettingsReaderIds : [],
        writer_user_ids: librarySettingsAccessMode === 'restricted' ? librarySettingsWriterIds : [],
      })).data as DocumentLibrary;
    },
    onSuccess: async (updated) => {
      if (!updated) return;
      setEditingLibrary(null);
      setLibrarySettingsName('');
      setLibrarySettingsOwnerId(null);
      setLibrarySettingsAccessMode('default');
      setLibrarySettingsReaderIds([]);
      setLibrarySettingsWriterIds([]);
      await qc.invalidateQueries({ queryKey: ['knowledge-libraries'] });
      await qc.invalidateQueries({ queryKey: ['knowledge-library', updated.id] });
      if (addressLibrary?.id === updated.id) updateQuery({ library: updated.slug }, true);
    },
  });

  const deleteLibraryMutation = useMutation({
    mutationFn: async () => {
      if (!editingLibrary) return;
      await api.delete(`/knowledge-libraries/${editingLibrary.id}`);
    },
    onSuccess: async () => {
      setEditingLibrary(null);
      setLibrarySettingsName('');
      setLibrarySettingsOwnerId(null);
      setLibrarySettingsAccessMode('default');
      setLibrarySettingsReaderIds([]);
      setLibrarySettingsWriterIds([]);
      await qc.invalidateQueries({ queryKey: ['knowledge-libraries'] });
      setRefreshKey((prev) => prev + 1);
    },
  });

  const openLibraryEdit = (library: DocumentLibrary) => {
    setEditingLibrary(library);
    setLibrarySettingsName(library.name);
    setLibrarySettingsOwnerId(library.owner_user_id || null);
    setLibrarySettingsAccessMode(library.is_restricted ? 'restricted' : 'default');
    setLibrarySettingsReaderIds([]);
    setLibrarySettingsWriterIds([]);
  };

  React.useEffect(() => {
    if (!editingLibraryDetail) return;
    setLibrarySettingsName(editingLibraryDetail.name || '');
    setLibrarySettingsOwnerId(editingLibraryDetail.owner?.id || editingLibraryDetail.owner_user_id || null);
    setLibrarySettingsAccessMode(editingLibraryDetail.is_restricted ? 'restricted' : 'default');
    setLibrarySettingsReaderIds(editingLibraryDetail.readers.map((user) => user.id));
    setLibrarySettingsWriterIds(editingLibraryDetail.writers.map((user) => user.id));
  }, [editingLibraryDetail]);

  const librarySelectableUsers = useMemo(() => {
    const byId = new Map<string, KnowledgeContributorOption>();
    // Later entries win: the contributor options come last, their label is the email when a name is shared.
    [...(editingLibraryDetail?.readers || []), ...(editingLibraryDetail?.writers || []), ...(editingLibraryDetail?.owner ? [editingLibraryDetail.owner] : []), ...knowledgeContributorOptions]
      .forEach((user) => {
        if (user?.id) byId.set(user.id, user);
      });
    const users = Array.from(byId.values());
    users.sort((left, right) => {
      const leftLabel = (left.label || left.email || left.id).trim().toLocaleLowerCase();
      const rightLabel = (right.label || right.email || right.id).trim().toLocaleLowerCase();
      return leftLabel.localeCompare(rightLabel, undefined, { sensitivity: 'base' });
    });
    if (profile?.id) {
      const myIndex = users.findIndex((user) => user.id === profile.id);
      if (myIndex > 0) users.unshift(...users.splice(myIndex, 1));
    }
    return users;
  }, [editingLibraryDetail?.owner, editingLibraryDetail?.readers, editingLibraryDetail?.writers, knowledgeContributorOptions, profile?.id]);

  const userOptionById = useMemo(() => {
    const byId = new Map<string, KnowledgeContributorOption>();
    librarySelectableUsers.forEach((user) => byId.set(user.id, user));
    return byId;
  }, [librarySelectableUsers]);

  const selectedLibraryOwner = librarySettingsOwnerId ? (userOptionById.get(librarySettingsOwnerId) || null) : null;
  const selectedLibraryReaders = librarySettingsReaderIds
    .map((userId) => userOptionById.get(userId))
    .filter((user): user is KnowledgeContributorOption => !!user);
  const selectedLibraryWriters = librarySettingsWriterIds
    .map((userId) => userOptionById.get(userId))
    .filter((user): user is KnowledgeContributorOption => !!user);
  const libraryHasRestrictedMembers = librarySettingsReaderIds.length > 0 || librarySettingsWriterIds.length > 0;

  const getLibrarySelectableUserLabel = useCallback((user: KnowledgeContributorOption) => {
    const baseLabel = user.label || user.email || user.id;
    return user.id === profile?.id ? `${baseLabel} ${t('common:selects.meSuffix')}` : baseLabel;
  }, [profile?.id, t]);

  const renderLibrarySelectableUserOption = useCallback((
    props: React.HTMLAttributes<HTMLLIElement> & { key: React.Key },
    option: KnowledgeContributorOption,
  ) => {
    // React wants the key passed on its own, not spread with the other props.
    const { key, ...optionProps } = props;
    return (
      <React.Fragment key={option.id}>
        <li {...optionProps}>
          <div style={{ fontWeight: 500 }}>
            {getLibrarySelectableUserLabel(option)}
          </div>
        </li>
        {option.id === profile?.id && <Divider />}
      </React.Fragment>
    );
  }, [getLibrarySelectableUserLabel, profile?.id]);

  const renderLibraryUserRow = useCallback((option: KnowledgeContributorOption) => (
    <div style={{ fontWeight: 500 }}>{getLibrarySelectableUserLabel(option)}</div>
  ), [getLibrarySelectableUserLabel]);
  const isLibraryUserSeparator = useCallback(
    (option: KnowledgeContributorOption) => option.id === profile?.id,
    [profile?.id],
  );

  const handleLibraryOwnerChange = useCallback((nextOwner: KnowledgeContributorOption | null) => {
    const nextOwnerId = nextOwner?.id || null;
    setLibrarySettingsOwnerId(nextOwnerId);
    if (!nextOwnerId) return;
    setLibrarySettingsReaderIds((current) => current.filter((userId) => userId !== nextOwnerId));
    setLibrarySettingsWriterIds((current) => current.filter((userId) => userId !== nextOwnerId));
  }, []);

  // The owner and the writers read the library already: shown ticked among the readers, never
  // stored with them.
  const libraryReaderNote = useCallback((option: KnowledgeContributorOption) => {
    if (option.id === librarySettingsOwnerId) return t('dialogs.editLibrary.fields.owner');
    if (librarySettingsWriterIds.includes(option.id)) return t('dialogs.editLibrary.notes.writer');
    return undefined;
  }, [librarySettingsOwnerId, librarySettingsWriterIds, t]);

  const handleLibraryReadersChange = useCallback((nextUsers: KnowledgeContributorOption[]) => {
    const nextIds = Array.from(new Set(nextUsers.map((user) => user.id)))
      .filter((userId) => userId !== librarySettingsOwnerId && !librarySettingsWriterIds.includes(userId));
    setLibrarySettingsReaderIds(nextIds);
  }, [librarySettingsOwnerId, librarySettingsWriterIds]);

  const handleLibraryWritersChange = useCallback((nextUsers: KnowledgeContributorOption[]) => {
    const nextIds = Array.from(new Set(nextUsers.map((user) => user.id)))
      .filter((userId) => userId !== librarySettingsOwnerId);
    setLibrarySettingsWriterIds(nextIds);
    setLibrarySettingsReaderIds((current) => current.filter((userId) => userId !== librarySettingsOwnerId && !nextIds.includes(userId)));
  }, [librarySettingsOwnerId]);

  const handleLibraryAccessModeChange = useCallback((nextMode: 'default' | 'restricted') => {
    if (nextMode === 'default' && librarySettingsAccessMode === 'restricted' && libraryHasRestrictedMembers) {
      setAccessResetConfirmOpen(true);
      return;
    }
    setLibrarySettingsAccessMode(nextMode);
  }, [libraryHasRestrictedMembers, librarySettingsAccessMode]);

  const confirmResetLibraryAccess = useCallback(() => {
    setLibrarySettingsReaderIds([]);
    setLibrarySettingsWriterIds([]);
    setLibrarySettingsAccessMode('default');
    setAccessResetConfirmOpen(false);
  }, []);

  const [newDocAnchorEl, setNewDocAnchorEl] = useState<null | HTMLElement>(null);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [typesManagerOpen, setTypesManagerOpen] = useState(false);

  React.useEffect(() => {
    clearSelection();
    setDocumentTotal(null);
    setDragged(null);
    setAskedMove(null);
  }, [clearSelection, docScope, place]);

  const templatesLibrary = useMemo(
    () => libraries.find((row) => row.slug === TEMPLATE_LIBRARY_SLUG) || null,
    [libraries],
  );

  const templateLibraryId = templatesLibrary?.id || null;
  const moveDialogRows = askedMove?.rows ?? selectedRows;
  // One object while the window is open: it takes a new one for another folder.
  const folderMoveTarget = useMemo(() => (askedMove?.folder
    ? {
      id: askedMove.folder.id,
      name: askedMove.folder.name,
      library_id: askedMove.folder.libraryId,
      library_name: libraries.find((row) => row.id === askedMove.folder?.libraryId)?.name ?? null,
    }
    : null), [askedMove, libraries]);

  const { data: templatesData } = useQuery({
    queryKey: ['knowledge', 'templates-library', templatesLibrary?.id],
    queryFn: async () => {
      const res = await api.get('/knowledge', {
        params: {
          library_id: templatesLibrary?.id,
          status: 'published',
          limit: 200,
          sort: 'updated_at:DESC',
        },
      });
      return res.data as { items: TemplateListItem[] };
    },
    enabled: templatePickerOpen && !!templatesLibrary?.id,
  });

  const groupedTemplates = useMemo(() => {
    const groups: Array<{ typeName: string; items: TemplateListItem[] }> = [];
    const byType = new Map<string, TemplateListItem[]>();
    for (const item of templatesData?.items || []) {
      const typeName = knowledgeDocumentTypeName(t, item.document_type_name) || 'Document';
      if (!byType.has(typeName)) byType.set(typeName, []);
      byType.get(typeName)!.push(item);
    }
    Array.from(byType.keys())
      .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }))
      .forEach((typeName) => {
        groups.push({
          typeName,
          items: (byType.get(typeName) || []).sort((a, b) => {
            if (a.title === b.title) return Number(b.item_number || 0) - Number(a.item_number || 0);
            return String(a.title || '').localeCompare(String(b.title || ''), undefined, { sensitivity: 'base' });
          }),
        });
      });
    return groups;
  }, [templatesData?.items]);

  // A new document goes where the list stands; on every library, in the first one the person writes.
  const creationLibrary = library ?? sortedLibraries.find((row) => row.can_write) ?? null;
  const canCreateDocument = canManageDocuments && !!creationLibrary?.can_write;
  const openNewDocument = (templateId?: string) => {
    if (!creationLibrary?.can_write) return;
    const sp = new URLSearchParams();
    sp.set('library', creationLibrary.slug);
    if (templateId) sp.set('template_document_id', templateId);
    if (place.folder && place.folder !== UNFILED) sp.set('folder_id', place.folder);
    navigate(`/knowledge/new?${sp.toString()}`);
  };

  const selectionLibraryIds = useMemo(
    () => Array.from(new Set(selectedRows.map((row) => row.library_id).filter((value): value is string => !!value))),
    [selectedRows],
  );
  const selectionIncludesTemplateLibrary = useMemo(
    () => !!templateLibraryId && selectionLibraryIds.includes(templateLibraryId),
    [selectionLibraryIds, templateLibraryId],
  );
  const selectionIncludesManagedIntegratedDocs = useMemo(
    () => selectedRows.some((row) => !!row.is_managed_integrated_document),
    [selectedRows],
  );
  const selectionIncludesReadOnlyDocuments = useMemo(
    () => selectedRows.some((row) => row.can_write === false),
    [selectedRows],
  );

  const moveDisabledReason = useMemo(() => {
    if (selectedRows.length === 0) return t('messages.selectAtLeastOneDocument');
    if (!canManageDocuments) return t('messages.noPermissionMoveDocuments');
    if (selectionIncludesReadOnlyDocuments) return t('messages.noPermissionMoveSelectedDocuments');
    if (selectionIncludesManagedIntegratedDocs) return t('messages.managedDocsCannotMove');
    if (selectionIncludesTemplateLibrary && selectionLibraryIds.length > 1) {
      return t('messages.moveTemplatesSeparately');
    }
    if (!canMoveAcrossLibraries && selectionLibraryIds.length > 1) {
      return t('messages.selectSingleLibraryToMove');
    }
    return '';
  }, [
    canManageDocuments,
    canMoveAcrossLibraries,
    selectedRows.length,
    selectionIncludesReadOnlyDocuments,
    selectionIncludesManagedIntegratedDocs,
    selectionIncludesTemplateLibrary,
    selectionLibraryIds.length,
    t,
  ]);
  // Managed documents stay selectable for Delete: its window names the documents kept, and why.
  const deleteDisabledReason = selectedRows.length === 0 ? t('messages.selectAtLeastOneDocument') : '';

  const moveDocumentsMutation = useMutation({
    mutationFn: async ({
      ids,
      target_library_id,
      target_folder_id,
    }: {
      ids: string[];
      target_library_id: string;
      target_folder_id: string | null;
    }) => {
      await api.post('/knowledge/bulk-move', {
        ids,
        target_library_id,
        target_folder_id,
      });
    },
    onSuccess: (_data, variables) => {
      const movedCount = variables.ids.length;
      setAskedMove(null);
      setDragged(null);
      clearSelection();
      setRefreshKey((prev) => prev + 1);
      setMoveError(null);
      notify({
        message: movedCount === 1 ? t('messages.documentMoved') : t('messages.documentsMoved', { count: movedCount }),
      });
    },
    onError: (error: any) => {
      setMoveError(getApiErrorMessage(error, t, t('messages.moveDocumentsFailed')));
      setDragged(null);
    },
  });

  const moveFolderMutation = useMutation({
    mutationFn: async ({
      id,
      target_library_id,
      target_folder_id,
    }: {
      id: string;
      target_library_id: string;
      target_folder_id: string | null;
      /** Dropped inside its library: the move shows in the tree, and the list stays where it is. */
      inPlace?: boolean;
    }) => {
      const res = await api.post(`/knowledge-folders/${id}/move`, {
        target_library_id,
        target_folder_id,
      });
      return res.data as { ok: true; id: string; library_id: string; parent_id: string | null };
    },
    onSuccess: async (_data, variables) => {
      const targetLibrary = libraries.find((row) => row.id === variables.target_library_id);
      setAskedMove(null);
      setDragged(null);
      setMoveError(null);
      setRefreshKey((prev) => prev + 1);
      await qc.invalidateQueries({ queryKey: ['knowledge-folders-tree'], refetchType: 'all' });
      if (variables.inPlace) return;
      if (targetLibrary) choosePlace({ library: targetLibrary.slug, folder: variables.id });
      notify({ message: t('messages.folderMoved') });
    },
    onError: (error: any) => {
      setMoveError(getApiErrorMessage(error, t, t('messages.moveFolderFailed')));
      setDragged(null);
    },
  });

  const handleDocumentDragStart = (event: React.DragEvent<HTMLSpanElement>, row: DocumentRow | undefined) => {
    const rows = row && selectedRows.some((selected) => selected.id === row.id) ? selectedRows : row ? [row] : [];
    if (!rows.length || rows.some((dragRow) => !!dragRow.is_managed_integrated_document || dragRow.can_write === false)) {
      event.preventDefault();
      return;
    }
    setDragged({ rows });
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', rows.map((dragRow) => dragRow.item_ref).join(', '));
  };

  /**
   * What a drop does on a row of the tree. Inside one library it moves at once; to another one the
   * move window asks, as it takes the right on both libraries, never touches the templates and never
   * files anything among the managed documents.
   */
  const dropEffect = (target: DocumentLibrary, folder: string | null): 'move' | 'ask' | null => {
    if (!dragged || !target.can_write || moveDocumentsMutation.isPending || moveFolderMutation.isPending) return null;
    const folderId = folder === UNFILED ? null : folder;
    const sources = 'folder' in dragged ? [dragged.folder.libraryId] : dragged.rows.map((row) => row.library_id);
    if (sources.every((id) => id === target.id)) {
      const stays = 'folder' in dragged
        ? folderId === dragged.folder.parentId || (!!folderId && dragged.folder.subtreeIds.includes(folderId))
        : folder === null || dragged.rows.every((row) => (row.folder_id || null) === folderId);
      return stays ? null : 'move';
    }
    return canMoveAcrossLibraries && target.slug !== MANAGED_DOCS_LIBRARY_SLUG && ![target.id, ...sources].includes(templateLibraryId) ? 'ask' : null;
  };

  const handleDrop = (target: DocumentLibrary, folder: string | null) => {
    const effect = dropEffect(target, folder);
    if (!dragged || !effect) return;
    const folderId = folder === UNFILED ? null : folder;
    if (effect === 'ask') {
      setMoveError(null);
      setAskedMove({ ...dragged, libraryId: target.id, folderId });
    } else if ('folder' in dragged) {
      moveFolderMutation.mutate({ id: dragged.folder.id, target_library_id: target.id, target_folder_id: folderId, inPlace: true });
    } else {
      moveDocumentsMutation.mutate({ ids: dragged.rows.map((row) => row.id), target_library_id: target.id, target_folder_id: folderId });
    }
    setDragged(null);
  };

  const closeMoveDialog = () => {
    setAskedMove(null);
    setMoveError(null);
  };

  const openTemplatePicker = () => {
    setTemplatePickerOpen(true);
    setSelectedTemplateId('');
  };

  const createFromTemplate = () => {
    if (!selectedTemplateId) return;
    openNewDocument(selectedTemplateId);
    setTemplatePickerOpen(false);
    setSelectedTemplateId('');
  };

  const scopeToolbar = (
    <Stack direction="row" spacing={0.5} alignItems="center">
      <Typography variant="body2">{t('scope.show')}</Typography>
      <RadioGroup
        row
        value={docScope}
        onChange={(e) => setDocScope(e.target.value as 'my' | 'team' | 'all')}
        sx={{ '& .MuiFormControlLabel-root': { mr: 1 } }}
      >
        <FormControlLabel value="my" control={<Radio size="small" />} label={t('scope.myDocs')} />
        <Tooltip title={hasTeam ? '' : t('scope.noTeamAssigned')}>
          <span>
            <FormControlLabel
              value="team"
              control={<Radio size="small" />}
              label={t('scope.myTeamsDocs')}
              disabled={!hasTeam}
            />
          </span>
        </Tooltip>
        <FormControlLabel value="all" control={<Radio size="small" />} label={t('scope.allDocs')} />
      </RadioGroup>
    </Stack>
  );

  const documentActions = (
    <>
      {/* Both halves are the bar's primary action; the group squares the inner corners. */}
      <ButtonGroup variant="action-primary" disableElevation>
        <Button
          startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />}
          onClick={() => openNewDocument()}
          disabled={!canCreateDocument}
        >
          {t('actions.newDocument')}
        </Button>
        <Button
          aria-label={t('actions.newDocumentOptions')}
          onClick={(e) => setNewDocAnchorEl(e.currentTarget)}
          disabled={!canCreateDocument}
          sx={(theme) => ({
            px: 0.25,
            minWidth: 'auto',
            '&:not(.Mui-disabled)': { borderLeftColor: alpha(theme.palette.primary.contrastText, 0.35) },
          })}
        >
          <ArrowDropDownIcon sx={{ fontSize: 16 }} />
        </Button>
      </ButtonGroup>
      <Tooltip title={moveDisabledReason}>
        <span>
          <Button
            variant="action"
            onClick={() => setAskedMove({})}
            disabled={!!moveDisabledReason || moveDocumentsMutation.isPending}
          >
            {t('actions.moveCount', { count: selectedRows.length })}
          </Button>
        </span>
      </Tooltip>
      {canAdminLibraries && (
        <Tooltip title={deleteDisabledReason}>
          <span>
            <DeleteSelectedButton<DocumentRow>
              selectedRows={selectedRows}
              endpoint="/knowledge/bulk"
              // Asked on click: a document managed from a record's page is kept, with why.
              checkDelete={(ids) => recordsInUseCheck('/knowledge', ids)}
              itemLabels={{
                toDelete: (count) => t('delete.toDelete', { count }),
                kept: (count) => t('delete.kept', { count }),
                deleted: (count) => t('delete.deleted', { count }),
              }}
              getItemId={(row) => row.id}
              getItemName={(row) => `${row.item_ref}${row.title ? ` - ${row.title}` : ''}`}
              gridApi={gridApiRef.current}
              onDeleteSuccess={() => {
                clearSelection();
                setRefreshKey((prev) => prev + 1);
              }}
              disabled={!!deleteDisabledReason}
            />
          </span>
        </Tooltip>
      )}
    </>
  );

  const libraryActions = (target: DocumentLibrary) => [
    ...(!target.is_system && target.can_manage
      ? [{ label: t('libraries.manage'), icon: <SettingsOutlinedIcon />, onClick: () => openLibraryEdit(target) }]
      : []),
    ...(target.slug === TEMPLATE_LIBRARY_SLUG && canAdminLibraries
      ? [{ label: t('actions.manageTypes'), icon: <CategoryOutlinedIcon />, onClick: () => setTypesManagerOpen(true) }]
      : []),
  ];

  const emptyDocumentsKey = !library
    ? 'empty.all'
    : place.folder === UNFILED ? 'empty.unfiled' : place.folder ? 'empty.folder' : 'empty.library';
  const placeName = !library
    ? t('scope.allLibraries')
    : [library.name, place.folder === UNFILED ? t('shared.unfiled') : placeFolder && knowledgeFolderName(t, placeFolder)]
      .filter(Boolean)
      .join(' / ');

  usePageTitle(t('nav:workspaces.knowledge'));

  // The place comes with the libraries: nothing is listed before it is known.
  if (librariesPending) return null;

  return (
    <>
      <Stack direction={{ xs: 'column', md: 'row' }} spacing={2} sx={{ alignItems: { xs: 'stretch', md: 'flex-start' } }}>
        <FolderTreePanel
          libraries={sortedLibraries}
          place={place}
          onChoose={choosePlace}
          addressLibraryId={addressLibrary?.id ?? null}
          canManage={canManageDocuments}
          onNewLibrary={canCreateLibraries ? () => setCreateLibraryOpen(true) : undefined}
          libraryActions={libraryActions}
          onFoldersChanged={() => setRefreshKey((prev) => prev + 1)}
          onFolderDrag={(folder) => setDragged(folder && { folder })}
          canDrop={(target, folder) => dropEffect(target, folder) !== null}
          onDrop={handleDrop}
        />

        <Box sx={{ flex: 1, minWidth: 0 }}>
          <ChipToggleContextLine
            testId="knowledge-context"
            title={documentTotal != null ? `${placeName} · ${t('libraries.documentCount', { count: documentTotal })}` : placeName}
            actions={documentActions}
            sx={{ mb: 2 }}
          />
          {moveError && !askedMove && (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setMoveError(null)}>{moveError}</Alert>
          )}
          <ServerDataGrid<DocumentRow>
            key={reopened.current.times}
            columns={columns}
            endpoint="/knowledge"
            queryKey="knowledge"
            getRowId={(r) => r.id}
            enableSearch
            defaultSort={{ field: 'updated_at', direction: 'DESC' }}
            columnPreferencesKey="knowledge"
            columnLayoutStamp={LAYOUT_STAMP}
            extraParams={extraParams}
            refreshKey={refreshKey}
            enableRowSelection={canManageDocuments}
            onSelectionChanged={(rows) => setSelectedRows(rows)}
            onGridApiReady={(api) => { gridApiRef.current = api; }}
            toolbarExtras={scopeToolbar}
            onTotalChange={setDocumentTotal}
            onQueryStateChange={(state) => {
              lastQueryRef.current = { sort: state.sort, q: state.q || '', filters: state.filterModel || {} };
            }}
            extraNarrows={docScope !== 'all'}
            emptyState={(
              <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="center" data-testid="knowledge-empty">
                <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t(emptyDocumentsKey)}</Typography>
                {canCreateDocument && (
                  <Button variant="contained" size="small" onClick={() => openNewDocument()}>
                    {t('actions.newDocument')}
                  </Button>
                )}
              </Stack>
            )}
          />
        </Box>
      </Stack>

      <Menu
        anchorEl={newDocAnchorEl}
        open={Boolean(newDocAnchorEl)}
        onClose={() => setNewDocAnchorEl(null)}
      >
        <MenuItem onClick={() => { setNewDocAnchorEl(null); openNewDocument(); }}>
          {t('menus.blankDocument')}
        </MenuItem>
        <MenuItem onClick={() => { setNewDocAnchorEl(null); openTemplatePicker(); }} disabled={!templatesLibrary}>
          {t('menus.fromTemplate')}
        </MenuItem>
      </Menu>

      <KanapDialog
        open={createLibraryOpen}
        title={t('dialogs.createLibrary.title')}
        onClose={() => setCreateLibraryOpen(false)}
        onSave={() => createLibraryMutation.mutate()}
        saveLabel={t('common:buttons.create')}
        saveDisabled={!newLibraryName.trim() || createLibraryMutation.isPending}
        saveLoading={createLibraryMutation.isPending}
      >
        <Stack spacing={1.5}>
          <PropertyRow label={t('dialogs.createLibrary.fields.libraryName')} required>
            <TextField
              variant="standard"
              fullWidth
              value={newLibraryName}
              onChange={(e) => setNewLibraryName(e.target.value)}
              placeholder={t('dialogs.createLibrary.fields.libraryName')}
            />
          </PropertyRow>
          {createLibraryMutation.isError && (
            <Alert severity="error" sx={{ mt: 2 }}>{t('dialogs.createLibrary.messages.failed')}</Alert>
          )}
        </Stack>
      </KanapDialog>

      <KanapDialog
        open={!!editingLibrary}
        title={t('dialogs.editLibrary.title')}
        onClose={() => setEditingLibrary(null)}
        onSave={() => saveLibraryMutation.mutate()}
        saveLabel={t('common:buttons.save')}
        saveDisabled={!librarySettingsName.trim() || !librarySettingsOwnerId || saveLibraryMutation.isPending || editingLibraryLoading}
        saveLoading={saveLibraryMutation.isPending}
        footerLeft={(
          <Stack direction="row" alignItems="center" spacing={1}>
            <DeleteIconButton
              onClick={() => {
                // The default library cannot be deleted: say so, with nothing to confirm.
                if (editingLibraryDetail?.is_default) {
                  void dialogs.alert({
                    title: deleteLibraryTitle,
                    message: t('errors:knowledge_default_library'),
                  });
                  return;
                }
                setDeleteLibraryConfirmOpen(true);
              }}
              disabled={!editingLibrary || deleteLibraryMutation.isPending || editingLibraryLoading}
            />
            <SettingsHistoryButton pageId="knowledge.library" />
          </Stack>
        )}
        sx={{ maxWidth: 720 }}
      >
        {editingLibraryLoading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress size={28} />
          </Box>
        ) : (
          <Stack spacing={2.5}>
            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 500 }}>
                {t('dialogs.editLibrary.sections.general')}
              </Typography>
              <Stack spacing={1.25}>
                <PropertyRow label={t('dialogs.editLibrary.fields.libraryName')} required>
                  <TextField
                    variant="standard"
                    fullWidth
                    value={librarySettingsName}
                    onChange={(e) => setLibrarySettingsName(e.target.value)}
                    placeholder={t('dialogs.editLibrary.fields.libraryName')}
                  />
                </PropertyRow>
                <Typography variant="body2" color="text.secondary">
                  {t('dialogs.editLibrary.slugWarning')}
                </Typography>
                <PropertyRow label={t('dialogs.editLibrary.fields.owner')} required>
                  <Autocomplete
                    options={librarySelectableUsers}
                    value={selectedLibraryOwner}
                    onChange={(_event, value) => handleLibraryOwnerChange(value)}
                    getOptionLabel={(option) => option.label || option.email || option.id}
                    isOptionEqualToValue={(option, value) => option.id === value.id}
                    renderOption={renderLibrarySelectableUserOption}
                    noOptionsText={t('common:selects.noUsersFound')}
                    ListboxProps={{ sx: drawerAutocompleteListboxSx }}
                    renderInput={(params) => (
                      <TextField
                        {...params}
                        variant="standard"
                        placeholder={t('dialogs.editLibrary.fields.owner')}
                      />
                    )}
                  />
                </PropertyRow>
              </Stack>
            </Box>

            <Box>
              <Typography variant="subtitle2" sx={{ mb: 1, fontWeight: 500 }}>
                {t('dialogs.editLibrary.sections.access')}
              </Typography>
              <Stack spacing={1.25}>
                <PropertyRow label={t('dialogs.editLibrary.fields.accessMode')}>
                  <TextField
                    select
                    variant="standard"
                    value={librarySettingsAccessMode}
                    onChange={(event) => handleLibraryAccessModeChange(event.target.value as 'default' | 'restricted')}
                    sx={drawerSelectSx}
                  >
                    <MenuItem value="default" sx={drawerMenuItemSx}>{t('dialogs.editLibrary.values.accessModeDefault')}</MenuItem>
                    <MenuItem value="restricted" sx={drawerMenuItemSx}>{t('dialogs.editLibrary.values.accessModeRestricted')}</MenuItem>
                  </TextField>
                </PropertyRow>

                {librarySettingsAccessMode === 'restricted' && (
                  <>
                    <PropertyRow label={t('dialogs.editLibrary.fields.readers')}>
                      <MultiChoiceField<KnowledgeContributorOption>
                        options={librarySelectableUsers}
                        value={selectedLibraryReaders}
                        onChange={handleLibraryReadersChange}
                        getOptionImplied={(option) => libraryReaderNote(option) != null}
                        getOptionNote={libraryReaderNote}
                        getOptionLabel={(option) => option.label || option.email || option.id}
                        isOptionEqualToValue={(option, value) => option.id === value.id}
                        renderOption={renderLibraryUserRow}
                        separatorAfter={isLibraryUserSeparator}
                        noOptionsText={t('common:selects.noUsersFound')}
                        placeholder={t('dialogs.editLibrary.fields.readers')}
                        ariaLabel={t('dialogs.editLibrary.fields.readers')}
                      />
                    </PropertyRow>
                    <PropertyRow label={t('dialogs.editLibrary.fields.writers')}>
                      <MultiChoiceField<KnowledgeContributorOption>
                        options={librarySelectableUsers}
                        value={selectedLibraryWriters}
                        onChange={handleLibraryWritersChange}
                        getOptionImplied={(option) => option.id === librarySettingsOwnerId}
                        getOptionNote={(option) => (option.id === librarySettingsOwnerId ? t('dialogs.editLibrary.fields.owner') : undefined)}
                        getOptionLabel={(option) => option.label || option.email || option.id}
                        isOptionEqualToValue={(option, value) => option.id === value.id}
                        renderOption={renderLibraryUserRow}
                        separatorAfter={isLibraryUserSeparator}
                        noOptionsText={t('common:selects.noUsersFound')}
                        placeholder={t('dialogs.editLibrary.fields.writers')}
                        ariaLabel={t('dialogs.editLibrary.fields.writers')}
                      />
                    </PropertyRow>
                    {!libraryHasRestrictedMembers && (
                      <Alert severity="info">
                        {t('dialogs.editLibrary.messages.restrictedEmpty')}
                      </Alert>
                    )}
                  </>
                )}
              </Stack>
            </Box>

            {(saveLibraryMutation.isError || deleteLibraryMutation.isError || editingLibraryError) && (
              <Alert severity="error">
                {getApiErrorMessage(
                  saveLibraryMutation.error || deleteLibraryMutation.error || editingLibraryError,
                  t,
                  t('dialogs.editLibrary.messages.failed'),
                )}
              </Alert>
            )}
          </Stack>
        )}
      </KanapDialog>

      <KnowledgeTypesManager open={typesManagerOpen} onClose={() => setTypesManagerOpen(false)} />

      <KanapDialog
        open={templatePickerOpen}
        title={t('dialogs.selectTemplate.title')}
        onClose={() => setTemplatePickerOpen(false)}
        onSave={createFromTemplate}
        saveLabel={t('dialogs.selectTemplate.actions.useTemplate')}
        saveDisabled={!selectedTemplateId || !canCreateDocument}
      >
        <Stack spacing={1.5}>
          <PropertyRow label={t('dialogs.selectTemplate.fields.template')}>
            <TextField
              select
              variant="standard"
              fullWidth
              value={selectedTemplateId}
              onChange={(e) => setSelectedTemplateId(e.target.value)}
              sx={drawerSelectSx}
            >
              {groupedTemplates.map((group) => ([
                <ListSubheader key={`${group.typeName}-header`} disableSticky>
                  {group.typeName}
                </ListSubheader>,
                ...group.items.map((row) => (
                  <MenuItem key={row.id} value={row.id} sx={drawerMenuItemSx}>
                    {`DOC-${row.item_number} - ${row.title}`}
                  </MenuItem>
                )),
              ]))}
            </TextField>
          </PropertyRow>
          {!templatesData?.items?.length && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {t('dialogs.selectTemplate.empty')}
            </Typography>
          )}
        </Stack>
      </KanapDialog>

      <KanapDialog
        open={accessResetConfirmOpen}
        title={t('dialogs.resetLibraryAccess.title')}
        onClose={() => setAccessResetConfirmOpen(false)}
        onSave={confirmResetLibraryAccess}
        saveLabel={t('dialogs.resetLibraryAccess.actions.confirm')}
      >
        <Typography variant="body2" color="text.secondary">
          {t('confirmations.resetLibraryAccess')}
        </Typography>
      </KanapDialog>

      <KanapDialog
        open={deleteLibraryConfirmOpen}
        title={deleteLibraryTitle}
        onClose={() => setDeleteLibraryConfirmOpen(false)}
        onSave={() => {
          setDeleteLibraryConfirmOpen(false);
          deleteLibraryMutation.mutate();
        }}
        saveLabel={t('dialogs.deleteLibrary.actions.confirm')}
        saveDisabled={!editingLibrary || deleteLibraryMutation.isPending}
        saveLoading={deleteLibraryMutation.isPending}
      >
        <Typography variant="body2" color="text.secondary">
          {t('confirmations.deleteLibrary')}
        </Typography>
      </KanapDialog>

      <KnowledgeMoveDialog
        open={!!askedMove && !askedMove.folder}
        selectedRows={moveDialogRows}
        libraries={sortedLibraries}
        activeLibraryId={library?.id ?? null}
        canChangeLibrary={canMoveAcrossLibraries}
        initialTargetLibraryId={askedMove?.libraryId}
        initialTargetFolderId={askedMove?.folderId}
        templateLibraryId={templateLibraryId}
        pending={moveDocumentsMutation.isPending}
        error={moveError}
        onClose={closeMoveDialog}
        onConfirm={(value) => moveDocumentsMutation.mutate({ ids: moveDialogRows.map((row) => row.id), ...value })}
      />

      <KnowledgeFolderMoveDialog
        open={!!folderMoveTarget}
        folder={folderMoveTarget}
        libraries={sortedLibraries}
        activeLibraryId={library?.id ?? null}
        canChangeLibrary={canMoveAcrossLibraries}
        initialTargetLibraryId={askedMove?.libraryId}
        initialTargetFolderId={askedMove?.folderId}
        templateLibraryId={templateLibraryId}
        pending={moveFolderMutation.isPending}
        error={moveError}
        onClose={closeMoveDialog}
        onConfirm={(value) => {
          if (folderMoveTarget) moveFolderMutation.mutate({ id: folderMoveTarget.id, ...value });
        }}
      />
    </>
  );
}
