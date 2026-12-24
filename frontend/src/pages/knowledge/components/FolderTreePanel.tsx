import React from 'react';
import {
  Alert,
  Box,
  IconButton,
  MenuItem,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import CheckIcon from '@mui/icons-material/Check';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import CreateNewFolderOutlinedIcon from '@mui/icons-material/CreateNewFolderOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import FolderIcon from '@mui/icons-material/Folder';
import FolderOpenIcon from '@mui/icons-material/FolderOpen';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { useAuth } from '../../../auth/AuthContext';
import { useTenant } from '../../../tenant/TenantContext';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { localizeKnowledgeFolderTree } from '../../../utils/knowledgeNames';
import { recordRefusal } from '../../../utils/deleteCheck';
import { deleteFailureReason } from '../../../utils/deleteRefusal';
import { KanapDialog, PropertyRow, useKanapDialogs } from '../../../components/design';
import TextTooltip from '../../../components/workspace/TextTooltip';
import { drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { STEP_LINE_HEIGHT } from '../../../components/onboarding/stepLineHeight';
import { flattenFolders, folderPath, type FolderNode } from './folderTree';
import { useKnowledgeFolderTree } from './knowledgeChoices';
import { EVERY_LIBRARY, samePlace, UNFILED, type KnowledgePlace } from './knowledgePlace';

type TreeLibrary = { id: string; name: string; slug: string; is_restricted?: boolean; can_write?: boolean };
export type TreeAction = { label: string; icon: React.ReactElement; onClick: () => void };

export type DraggedFolder = {
  id: string;
  name: string;
  parentId: string | null;
  libraryId: string;
  /** The folder and those under it, where it cannot go. */
  subtreeIds: string[];
};

interface FolderTreePanelProps<L extends TreeLibrary> {
  libraries: L[];
  place: KnowledgePlace;
  onChoose: (place: KnowledgePlace) => void;
  /** The library the address names, open when the page opens and whenever it changes. */
  addressLibraryId: string | null;
  /** The person files documents: folders of the libraries they write are theirs to change. */
  canManage: boolean;
  onNewLibrary?: () => void;
  libraryActions: (library: L) => TreeAction[];
  /** A folder was renamed or deleted: the documents listed name it. */
  onFoldersChanged: () => void;
  onFolderDrag: (folder: DraggedFolder | null) => void;
  /** Whether what is dragged goes on this row: `folder` as in `KnowledgePlace`. */
  canDrop: (library: L, folder: string | null) => boolean;
  onDrop: (library: L, folder: string | null) => void;
}

type TreeRow<L> = {
  id: string;
  place: KnowledgePlace;
  name: string;
  depth: number;
  library?: L;
  folder?: FolderNode;
  parentId?: string;
  /** Undefined for a row with nothing to open. */
  open?: boolean;
};

const EVERYWHERE_ROW = 'every-library';
const FOLDER_DRAG_TYPE = 'application/x-kanap-folder';

function readOpenFolders(storageKey: string): Set<string> {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || '[]');
    return new Set(Array.isArray(stored) ? stored.filter((id) => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

function RowActions({ actions, tabIndex }: { actions: TreeAction[]; tabIndex: number }) {
  return (
    <>
      {actions.map(({ label, icon, onClick }) => (
        <Tooltip key={label} title={label}>
          <IconButton
            size="small"
            aria-label={label}
            tabIndex={tabIndex}
            sx={{ p: 0.375, '& svg': { fontSize: 16 } }}
            onClick={(event) => {
              event.stopPropagation();
              onClick();
            }}
          >
            {icon}
          </IconButton>
        </Tooltip>
      ))}
    </>
  );
}

function RenameField({ name, onRename, onClose }: { name: string; onRename: (name: string) => void; onClose: () => void }) {
  const { t } = useTranslation(['knowledge', 'common']);
  const [value, setValue] = React.useState(name);
  const save = () => {
    if (!value.trim()) return;
    onRename(value.trim());
    onClose();
  };
  return (
    <Stack direction="row" spacing={0.5} alignItems="center" sx={{ flex: 1, minWidth: 0 }} onClick={(event) => event.stopPropagation()}>
      <TextField
        size="small"
        fullWidth
        autoFocus
        value={value}
        inputProps={{ 'aria-label': t('folderTree.fields.folderName') }}
        onFocus={(event) => event.target.select()}
        onChange={(event) => setValue(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save();
          if (event.key === 'Escape') onClose();
        }}
        sx={{ '& .MuiInputBase-input': { py: 0.25, px: 0.5, fontSize: '0.8rem' } }}
      />
      <RowActions
        tabIndex={0}
        actions={[
          { label: t('common:buttons.save'), icon: <CheckIcon />, onClick: save },
          { label: t('common:buttons.cancel'), icon: <CloseIcon />, onClick: onClose },
        ]}
      />
    </Stack>
  );
}

/**
 * The tree on the left of the knowledge list. It says where the list stands: every library, a library,
 * its unfiled documents or a folder, one row chosen. One library is open at a time.
 */
export default function FolderTreePanel<L extends TreeLibrary>({
  libraries,
  place,
  onChoose,
  addressLibraryId,
  canManage,
  onNewLibrary,
  libraryActions,
  onFoldersChanged,
  onFolderDrag,
  canDrop,
  onDrop,
}: FolderTreePanelProps<L>) {
  const { t, i18n } = useTranslation(['knowledge', 'common']);
  const dialogs = useKanapDialogs();
  const { profile } = useAuth();
  const { tenantSlug } = useTenant();
  const qc = useQueryClient();
  const storageKey = `kanap-knowledge-folder-tree:${tenantSlug ?? 'unknown'}:${profile?.id ?? 'anon'}`;
  const [openFolders, setOpenFolders] = React.useState(() => readOpenFolders(storageKey));
  const [openLibraryId, setOpenLibraryId] = React.useState(addressLibraryId);
  const [shownOnPhone, setShownOnPhone] = React.useState(false);
  const [focusedId, setFocusedId] = React.useState<string | null>(null);
  const [hoveredId, setHoveredId] = React.useState<string | null>(null);
  const [renamedId, setRenamedId] = React.useState<string | null>(null);
  const [newFolder, setNewFolder] = React.useState<{ name: string; parentId: string } | null>(null);
  const [deletedFolder, setDeletedFolder] = React.useState<{ id: string; name: string } | null>(null);
  const [treeError, setTreeError] = React.useState<string | null>(null);
  const treeRef = React.useRef<HTMLDivElement | null>(null);

  const { data: folderTree } = useKnowledgeFolderTree(openLibraryId);
  // The Managed Docs folders in the reader's language.
  const folders = React.useMemo(() => localizeKnowledgeFolderTree(t, folderTree?.items), [folderTree?.items, t]);
  const flatFolders = React.useMemo(() => flattenFolders(folders), [folders]);

  const openFolder = React.useCallback((ids: string[], open: boolean) => {
    setOpenFolders((prev) => {
      if (ids.every((id) => prev.has(id) === open)) return prev;
      const next = new Set(prev);
      ids.forEach((id) => (open ? next.add(id) : next.delete(id)));
      try {
        window.localStorage.setItem(storageKey, JSON.stringify([...next]));
      } catch {
        // Not kept for the next visit.
      }
      return next;
    });
  }, [storageKey]);

  React.useEffect(() => setOpenLibraryId(addressLibraryId), [addressLibraryId]);
  // The chosen folder is in sight: the ones above it are open.
  React.useEffect(() => {
    openFolder(folderPath(folders, place.folder).slice(0, -1).map((folder) => folder.id), true);
  }, [folders, openFolder, place.folder]);

  const rows: TreeRow<L>[] = [{ id: EVERYWHERE_ROW, place: EVERY_LIBRARY, name: t('scope.allLibraries'), depth: 0 }];
  libraries.forEach((library) => {
    const open = library.id === openLibraryId;
    const at = (folder: string | null): KnowledgePlace => ({ library: library.slug, folder });
    rows.push({ id: library.id, place: at(null), name: library.name, depth: 0, library, open });
    if (!open) return;
    rows.push({ id: UNFILED, place: at(UNFILED), name: t('shared.unfiled'), depth: 1, library, parentId: library.id });
    const addFolders = (nodes: FolderNode[], depth: number, parentId: string) => nodes.forEach((folder) => {
      const below = folder.children ?? [];
      const folderOpen = below.length > 0 ? openFolders.has(folder.id) : undefined;
      rows.push({ id: folder.id, place: at(folder.id), name: folder.name, depth, library, folder, parentId, open: folderOpen });
      if (folderOpen) addFolders(below, depth + 1, folder.id);
    });
    addFolders(folders, 1, library.id);
  });
  const chosen = rows.find((row) => samePlace(row.place, place));
  // One row takes the Tab key: the last one the arrows reached, else the chosen one.
  const tabRowId = (rows.find((row) => row.id === focusedId) ?? chosen ?? rows[0]).id;

  const rowElement = (id: string) => treeRef.current?.querySelector<HTMLElement>(`[data-row="${id}"]`);
  React.useEffect(() => {
    if (chosen) rowElement(chosen.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [chosen?.id]);

  const choose = (row: TreeRow<L>) => {
    if (row.library) setOpenLibraryId(row.library.id);
    onChoose(row.place);
  };
  const toggle = (row: TreeRow<L>) => {
    if (row.folder) openFolder([row.id], !row.open);
    else setOpenLibraryId(row.open ? null : row.id);
  };
  const handleKeyDown = (event: React.KeyboardEvent, row: TreeRow<L>) => {
    // A key pressed in the row's buttons or its name field is theirs.
    if (event.target !== event.currentTarget) return;
    const index = rows.indexOf(row);
    const steps: Record<string, () => TreeRow<L> | undefined | void> = {
      ArrowDown: () => rows[index + 1],
      ArrowUp: () => rows[index - 1],
      Home: () => rows[0],
      End: () => rows[rows.length - 1],
      ArrowRight: () => (row.open === false ? toggle(row) : row.open ? rows[index + 1] : undefined),
      ArrowLeft: () => (row.open ? toggle(row) : rows.find((candidate) => candidate.id === row.parentId)),
      Enter: () => choose(row),
      ' ': () => choose(row),
    };
    if (!steps[event.key]) return;
    event.preventDefault();
    const next = steps[event.key]();
    if (next) rowElement(next.id)?.focus();
  };

  const refreshTree = () => qc.invalidateQueries({ queryKey: ['knowledge-folders-tree', openLibraryId] });

  const createFolderMutation = useMutation({
    mutationFn: async ({ name, parentId }: { name: string; parentId: string }) => {
      await api.post('/knowledge-folders', { name: name.trim(), parent_id: parentId || null, library_id: openLibraryId });
    },
    onSuccess: async (_data, { parentId }) => {
      if (parentId) openFolder([parentId], true);
      setNewFolder(null);
      await refreshTree();
    },
  });

  const renameFolderMutation = useMutation({
    mutationFn: async ({ id, name }: { id: string; name: string }) => {
      await api.patch(`/knowledge-folders/${id}`, { name });
    },
    onSuccess: async () => {
      onFoldersChanged();
      await refreshTree();
    },
  });

  const deleteFolderMutation = useMutation({
    mutationFn: async (id: string) => {
      await api.delete(`/knowledge-folders/${id}`);
    },
    onSuccess: async () => {
      setTreeError(null);
      onFoldersChanged();
      await refreshTree();
    },
    // A refused delete (a folder with subfolders) says why, in the interface language.
    onError: (error: any) => setTreeError(getApiErrorMessage(error, t, t('folderTree.messages.deleteFailed'))),
  });

  // Asked first: a folder the delete would refuse (one with subfolders) gets the refusal and why, with Close only.
  const askDelete = async ({ id, name }: FolderNode) => {
    const refusal = await recordRefusal('/knowledge-folders', id);
    if (!refusal) {
      setDeletedFolder({ id, name });
      return;
    }
    await dialogs.alert({
      title: t('common:delete.recordTitle', { name }),
      message: deleteFailureReason(refusal, t, i18n?.resolvedLanguage || i18n?.language || 'en'),
    });
  };

  const rowActions = (row: TreeRow<L>): TreeAction[] => {
    const { library, folder } = row;
    if (!library || row.place.folder === UNFILED) return [];
    const canEdit = canManage && !!library.can_write;
    if (!folder) {
      return [
        ...(canEdit ? [{
          label: t('folderTree.actions.newTopLevelFolder'),
          icon: <CreateNewFolderOutlinedIcon />,
          onClick: () => {
            setOpenLibraryId(library.id);
            setNewFolder({ name: '', parentId: '' });
          },
        }] : []),
        ...libraryActions(library),
      ];
    }
    return !canEdit ? [] : [
      { label: t('folderTree.actions.newSubfolder'), icon: <CreateNewFolderOutlinedIcon />, onClick: () => setNewFolder({ name: '', parentId: folder.id }) },
      { label: t('folderTree.actions.rename'), icon: <EditOutlinedIcon />, onClick: () => setRenamedId(folder.id) },
      { label: t('common:buttons.delete'), icon: <DeleteOutlineIcon />, onClick: () => void askDelete(folder) },
    ];
  };

  const renderRow = (row: TreeRow<L>) => {
    const { library, folder } = row;
    const isChosen = row === chosen;
    const isHovered = hoveredId === row.id;
    const renaming = renamedId === row.id;
    const actions = rowActions(row);
    const draggable = !!folder && canManage && !!library?.can_write && !renaming;
    const Glyph = folder ? (row.open ? FolderOpenIcon : FolderIcon) : InsertDriveFileOutlinedIcon;
    return (
      <Box
        key={row.id}
        role="treeitem"
        aria-label={library?.is_restricted && !row.parentId ? `${row.name}, ${t('libraries.restrictedAccess')}` : row.name}
        aria-level={row.depth + 1}
        aria-selected={isChosen}
        aria-expanded={row.open}
        data-row={row.id}
        tabIndex={row.id === tabRowId ? 0 : -1}
        draggable={draggable}
        onFocus={() => setFocusedId(row.id)}
        onClick={() => choose(row)}
        onKeyDown={(event) => handleKeyDown(event, row)}
        onDragStart={(event) => {
          if (!folder || !library) return;
          event.dataTransfer.effectAllowed = 'move';
          event.dataTransfer.setData(FOLDER_DRAG_TYPE, folder.id);
          event.dataTransfer.setData('text/plain', folder.name);
          onFolderDrag({
            id: folder.id,
            name: folder.name,
            parentId: row.parentId === library.id ? null : (row.parentId ?? null),
            libraryId: library.id,
            subtreeIds: flattenFolders([folder]).map((below) => below.id),
          });
        }}
        onDragEnd={() => onFolderDrag(null)}
        onDragOver={(event) => {
          if (!library || !canDrop(library, row.place.folder)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setHoveredId(row.id);
        }}
        onDragLeave={() => setHoveredId(null)}
        onDrop={(event) => {
          setHoveredId(null);
          if (!library || !canDrop(library, row.place.folder)) return;
          event.preventDefault();
          if (folder && event.dataTransfer.types.includes(FOLDER_DRAG_TYPE)) openFolder([folder.id], true);
          onDrop(library, row.place.folder);
        }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          minHeight: 28,
          pl: row.depth * 2,
          pr: 0.5,
          borderRadius: 1,
          cursor: 'pointer',
          border: '1px solid',
          borderColor: isHovered ? 'primary.main' : 'transparent',
          bgcolor: isHovered ? 'action.focus' : (isChosen ? 'action.selected' : 'transparent'),
          '&:hover': { bgcolor: isChosen ? 'action.selected' : 'action.hover' },
          '&:focus-visible': { outline: '2px solid', outlineColor: 'primary.main', outlineOffset: '-2px' },
          // Out of the way until the row is chosen, pointed at or reached by keyboard. Still in the
          // layout: a tooltip on its way out stays where its button is. Cut only while hidden, or the
          // icons would widen the tree; shown, their focus ring is whole.
          '& .tree-row-actions': { display: 'inline-flex', ...(isChosen ? {} : { width: 0, visibility: 'hidden', overflow: 'hidden' }) },
          '&:hover .tree-row-actions, &:focus-within .tree-row-actions': { width: 'auto', visibility: 'visible', overflow: 'visible' },
        }}
      >
        <Box
          component="span"
          aria-hidden
          data-toggle={row.open === undefined ? undefined : row.id}
          sx={{ width: 22, flexShrink: 0, display: 'inline-flex', justifyContent: 'center', color: 'text.secondary', '& svg': { fontSize: 16 } }}
          onClick={row.open === undefined ? undefined : (event) => {
            event.stopPropagation();
            toggle(row);
          }}
        >
          {row.open !== undefined && (row.open ? <ExpandMoreIcon /> : <ChevronRightIcon />)}
        </Box>
        {row.parentId && <Glyph sx={{ fontSize: 16, mr: 0.75, color: 'text.secondary' }} />}
        {renaming && folder ? (
          <RenameField
            name={folder.name}
            onRename={(name) => renameFolderMutation.mutate({ id: folder.id, name })}
            onClose={() => {
              setRenamedId(null);
              rowElement(row.id)?.focus();
            }}
          />
        ) : (
          <>
            <TextTooltip
              title={row.name}
              cutOnly
              sx={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontSize: 13,
                // The library of the place stays marked while it is closed over the chosen folder.
                fontWeight: isChosen || (!row.parentId && !!library && library.slug === place.library) ? 500 : 400,
              }}
            >
              {row.name}
            </TextTooltip>
            {library?.is_restricted && !row.parentId && (
              <Tooltip title={t('libraries.restrictedAccess')}>
                <LockOutlinedIcon sx={{ mx: 0.5, fontSize: 14, color: 'text.secondary' }} />
              </Tooltip>
            )}
            {actions.length > 0 && (
              <Box component="span" className="tree-row-actions" sx={{ flexShrink: 0 }}>
                <RowActions actions={actions} tabIndex={row.id === tabRowId ? 0 : -1} />
              </Box>
            )}
          </>
        )}
      </Box>
    );
  };

  return (
    <Box
      sx={{
        width: { xs: '100%', md: 280 },
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        maxHeight: { xs: '50vh', md: `calc(100vh - 120px - ${STEP_LINE_HEIGHT})` },
        border: 1,
        borderColor: 'kanap.border.default',
        borderRadius: '8px',
        bgcolor: 'kanap.bg.primary',
      }}
    >
      <Stack direction="row" alignItems="center" sx={{ minHeight: 36, pl: 1.25, pr: 0.75 }}>
        <Typography variant="subtitle2" sx={{ flex: 1 }}>{t('libraries.label')}</Typography>
        {onNewLibrary && (
          <RowActions tabIndex={0} actions={[{ label: t('libraries.newLibrary'), icon: <AddIcon />, onClick: onNewLibrary }]} />
        )}
        <IconButton
          size="small"
          aria-label={t('libraries.label')}
          aria-expanded={shownOnPhone}
          onClick={() => setShownOnPhone((shown) => !shown)}
          sx={{ display: { xs: 'inline-flex', md: 'none' }, p: 0.375, '& svg': { fontSize: 18 } }}
        >
          {shownOnPhone ? <ExpandMoreIcon /> : <ChevronRightIcon />}
        </IconButton>
      </Stack>
      <Box sx={{ display: { xs: shownOnPhone ? 'block' : 'none', md: 'block' }, overflowX: 'hidden', overflowY: 'auto', px: 0.75, pb: 0.75 }}>
        {treeError && (
          <Alert severity="error" sx={{ mb: 1 }} onClose={() => setTreeError(null)}>{treeError}</Alert>
        )}
        <Box ref={treeRef} role="tree" aria-label={t('libraries.label')}>{rows.map(renderRow)}</Box>
      </Box>

      <KanapDialog
        open={!!newFolder}
        onClose={() => setNewFolder(null)}
        title={newFolder?.parentId ? t('folderTree.dialogs.createSubfolderTitle') : t('folderTree.dialogs.createFolderTitle')}
        onSave={() => { if (newFolder) createFolderMutation.mutate(newFolder); }}
        saveLabel={t('common:buttons.create')}
        saveDisabled={!newFolder?.name.trim() || createFolderMutation.isPending}
        saveLoading={createFolderMutation.isPending}
      >
        <Stack spacing={1.5}>
          <PropertyRow label={t('folderTree.fields.folderName')} required>
            <TextField
              variant="standard"
              value={newFolder?.name ?? ''}
              onChange={(event) => setNewFolder((prev) => prev && { ...prev, name: event.target.value })}
              placeholder={t('folderTree.fields.folderName')}
              fullWidth
            />
          </PropertyRow>
          <PropertyRow label={t('folderTree.fields.parentFolder')}>
            <TextField
              select
              variant="standard"
              value={newFolder?.parentId ?? ''}
              onChange={(event) => setNewFolder((prev) => prev && { ...prev, parentId: event.target.value })}
              fullWidth
              sx={drawerSelectSx}
            >
              <MenuItem value="" sx={drawerMenuItemSx}>{t('folderTree.values.root')}</MenuItem>
              {flatFolders.map((folder) => (
                <MenuItem key={folder.id} value={folder.id} sx={drawerMenuItemSx}>
                  {`${'  '.repeat(folder.depth)}${folder.name}`}
                </MenuItem>
              ))}
            </TextField>
          </PropertyRow>
        </Stack>
      </KanapDialog>

      <KanapDialog
        open={!!deletedFolder}
        onClose={() => setDeletedFolder(null)}
        title={t('common:delete.recordTitle', { name: deletedFolder?.name ?? '' })}
        onSave={() => {
          if (!deletedFolder) return;
          deleteFolderMutation.mutate(deletedFolder.id);
          setDeletedFolder(null);
        }}
        saveLabel={t('common:buttons.delete')}
        saveVariant="action-danger"
        saveDisabled={!deletedFolder || deleteFolderMutation.isPending}
        saveLoading={deleteFolderMutation.isPending}
      >
        <Stack spacing={1}>
          <Typography variant="body2" color="text.secondary">
            {t('folderTree.confirmations.deleteFolder', { name: deletedFolder?.name ?? '' })}
          </Typography>
        </Stack>
      </KanapDialog>
    </Box>
  );
}
