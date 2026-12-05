import { useCallback, useEffect, useState } from 'react';
import { Alert, Stack } from '@mui/material';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { useDataAccessLimited } from '../../../auth/dataAccess';
import { SettingsSaveStatus } from '../../../components/settings';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { keepsShippedName } from '../../../utils/taskTypeLocalization';
import { CategoriesSection } from './CategoriesSection';
import { NameDescriptionDialog } from './NameDescriptionDialog';
import { useInvalidateSharedLists } from './sharedLists';
import { SourcesSection } from './SourcesSection';
import TabActions from './TabActions';
import { TaskTypesSection } from './TaskTypesSection';
import type {
  PortfolioCategory, PortfolioSource, PortfolioStream, PortfolioTaskType, SettingsTabProps,
} from './types';
import { useSettingsDelete } from './useSettingsDelete';
import { useSettingSwitches } from './useSettingSwitches';

/** The lists of the tab whose values have a switch, as named in their route. */
type SwitchKind = 'sources' | 'categories' | 'streams' | 'task-types';

/** What a refused switch says when the server gives no reason, by list. */
const UPDATE_FAILED: Record<SwitchKind, string> = {
  sources: 'settings.classification.messages.updateSourceFailed',
  categories: 'settings.classification.messages.updateCategoryFailed',
  streams: 'settings.classification.messages.updateStreamFailed',
  'task-types': 'settings.classification.messages.updateTaskTypeFailed',
};

/** The classification tab: the sources, the categories with their streams, and the task types. */
export default function ClassificationTab({ canEdit }: SettingsTabProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  const invalidate = useInvalidateSharedLists();
  // The delete counts the tasks, which a limited data access filters: reserved to people with access to all data.
  const canDelete = canEdit && !useDataAccessLimited();
  const [sources, setSources] = useState<PortfolioSource[]>([]);
  const [categories, setCategories] = useState<PortfolioCategory[]>([]);
  const [taskTypes, setTaskTypes] = useState<PortfolioTaskType[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [sourceDialogOpen, setSourceDialogOpen] = useState(false);
  const [editingSource, setEditingSource] = useState<PortfolioSource | null>(null);
  const [categoryDialogOpen, setCategoryDialogOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<PortfolioCategory | null>(null);
  const [streamDialogOpen, setStreamDialogOpen] = useState(false);
  const [editingStream, setEditingStream] = useState<PortfolioStream | null>(null);
  const [streamCategoryId, setStreamCategoryId] = useState<string | null>(null);
  const [taskTypeDialogOpen, setTaskTypeDialogOpen] = useState(false);
  const [editingTaskType, setEditingTaskType] = useState<PortfolioTaskType | null>(null);

  const loadData = useCallback(async () => {
    try {
      const classificationRes = await api.get('/portfolio/classification/all');
      setSources(classificationRes.data?.sources || []);
      setCategories(classificationRes.data?.categories || []);
      setTaskTypes(classificationRes.data?.taskTypes || []);
      setLoadError(null);
      setLoaded(true);
    } catch (e: any) {
      setLoadError(getApiErrorMessage(e, t, t('settings.messages.loadFailed')));
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const classificationChanged = useCallback(async () => {
    invalidate('classification');
    await loadData();
  }, [invalidate, loadData]);

  const deleteItem = useSettingsDelete({ canEdit, onDeleted: classificationChanged, onError: setError });

  const handleEditSource = useCallback((source: PortfolioSource) => {
    setEditingSource(source);
    setSourceDialogOpen(true);
  }, []);

  const handleCreateSource = useCallback(() => {
    setEditingSource(null);
    setSourceDialogOpen(true);
  }, []);

  const handleDeleteSource = useCallback((id: string) => deleteItem({
    id,
    name: sources.find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/classification/sources',
    check: true,
    failed: t('settings.classification.messages.deleteSourceFailed'),
  }), [deleteItem, sources, t]);

  const switches = useSettingSwitches();
  /** Turns a value of a list on or off: `kind` is its list, in its route and in its switch's field. */
  const toggle = (kind: SwitchKind, item: { id: string; is_active: boolean }) => {
    if (!canEdit) return;
    switches.toggle(`${kind}:${item.id}`, item.is_active, async (is_active) => {
      await api.patch(`/portfolio/classification/${kind}/${item.id}`, { is_active });
      await classificationChanged();
    });
  };
  const shown = <T extends { id: string; is_active: boolean }>(kind: SwitchKind, item: T): T => (
    { ...item, is_active: switches.shown(`${kind}:${item.id}`, item.is_active) }
  );

  const handleEditCategory = useCallback((category: PortfolioCategory) => {
    setEditingCategory(category);
    setCategoryDialogOpen(true);
  }, []);

  const handleCreateCategory = useCallback(() => {
    setEditingCategory(null);
    setCategoryDialogOpen(true);
  }, []);

  const handleDeleteCategory = useCallback((id: string) => deleteItem({
    id,
    name: categories.find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/classification/categories',
    check: true,
    message: t('settings.classification.confirmations.deleteCategory'),
    failed: t('settings.classification.messages.deleteCategoryFailed'),
  }), [categories, deleteItem, t]);

  const handleEditStream = useCallback((stream: PortfolioStream) => {
    setEditingStream(stream);
    setStreamCategoryId(stream.category_id);
    setStreamDialogOpen(true);
  }, []);

  const handleCreateStream = useCallback((categoryId: string) => {
    setEditingStream(null);
    setStreamCategoryId(categoryId);
    setStreamDialogOpen(true);
  }, []);

  const handleDeleteStream = useCallback((id: string) => deleteItem({
    id,
    name: categories.flatMap((category) => category.streams ?? []).find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/classification/streams',
    check: true,
    failed: t('settings.classification.messages.deleteStreamFailed'),
  }), [categories, deleteItem, t]);

  const handleEditTaskType = useCallback((taskType: PortfolioTaskType) => {
    setEditingTaskType(taskType);
    setTaskTypeDialogOpen(true);
  }, []);

  const handleCreateTaskType = useCallback(() => {
    setEditingTaskType(null);
    setTaskTypeDialogOpen(true);
  }, []);

  const handleDeleteTaskType = useCallback((id: string) => deleteItem({
    id,
    name: taskTypes.find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/classification/task-types',
    check: true,
    failed: t('settings.classification.messages.deleteTaskTypeFailed'),
  }), [deleteItem, taskTypes, t]);

  const saved = (close: () => void) => () => {
    close();
    classificationChanged();
  };

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!loaded) return null;

  return (
    <>
      {canEdit && (
        <TabActions>
          <SettingsSaveStatus status={switches.autosave.status} />
        </TabActions>
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {switches.refusals.map(({ field, failure }) => (
        <Alert key={field} severity="error" sx={{ mb: 2 }}>
          {getApiErrorMessage(failure, t, t(UPDATE_FAILED[field.split(':')[0] as SwitchKind]))}
        </Alert>
      ))}

      <Stack spacing={1.5}>
        <SourcesSection
          sources={sources.map((source) => shown('sources', source))}
          canEdit={canEdit}
          onEditSource={handleEditSource}
          onCreateSource={handleCreateSource}
          onDeleteSource={canDelete ? handleDeleteSource : undefined}
          onToggleSource={(source) => toggle('sources', source)}
        />
        <CategoriesSection
          categories={categories.map((category) => shown('categories', {
            ...category,
            streams: (category.streams ?? []).map((stream) => shown('streams', stream)),
          }))}
          canEdit={canEdit}
          onEditCategory={handleEditCategory}
          onCreateCategory={handleCreateCategory}
          onDeleteCategory={canDelete ? handleDeleteCategory : undefined}
          onToggleCategory={(category) => toggle('categories', category)}
          onEditStream={handleEditStream}
          onCreateStream={handleCreateStream}
          onDeleteStream={canDelete ? handleDeleteStream : undefined}
          onToggleStream={(stream) => toggle('streams', stream)}
        />
        <TaskTypesSection
          taskTypes={taskTypes.map((taskType) => shown('task-types', taskType))}
          canEdit={canEdit}
          onEditTaskType={handleEditTaskType}
          onCreateTaskType={handleCreateTaskType}
          onDeleteTaskType={canDelete ? handleDeleteTaskType : undefined}
          onToggleTaskType={(taskType) => toggle('task-types', taskType)}
        />
      </Stack>

      <NameDescriptionDialog
        open={sourceDialogOpen}
        title={editingSource ? t('settings.classification.sourceDialog.editTitle') : t('settings.classification.sourceDialog.createTitle')}
        initialName={editingSource?.name}
        initialDescription={editingSource?.description}
        duplicateMessage={t('settings.classification.messages.duplicateSource')}
        save={(name, description) => (editingSource
          ? api.patch(`/portfolio/classification/sources/${editingSource.id}`, { name, description })
          : api.post('/portfolio/classification/sources', { name, description }))}
        onClose={() => setSourceDialogOpen(false)}
        onSaved={saved(() => setSourceDialogOpen(false))}
      />

      <NameDescriptionDialog
        open={categoryDialogOpen}
        title={editingCategory ? t('settings.classification.categoryDialog.editTitle') : t('settings.classification.categoryDialog.createTitle')}
        initialName={editingCategory?.name}
        initialDescription={editingCategory?.description}
        duplicateMessage={t('settings.classification.messages.duplicateCategory')}
        save={(name, description) => (editingCategory
          ? api.patch(`/portfolio/classification/categories/${editingCategory.id}`, { name, description })
          : api.post('/portfolio/classification/categories', { name, description }))}
        onClose={() => setCategoryDialogOpen(false)}
        onSaved={saved(() => setCategoryDialogOpen(false))}
      />

      <NameDescriptionDialog
        open={streamDialogOpen}
        title={editingStream ? t('settings.classification.streamDialog.editTitle') : t('settings.classification.streamDialog.createTitle')}
        initialName={editingStream?.name}
        initialDescription={editingStream?.description}
        duplicateMessage={t('settings.classification.messages.duplicateStream')}
        save={(name, description) => (editingStream
          ? api.patch(`/portfolio/classification/streams/${editingStream.id}`, { name, description })
          : api.post('/portfolio/classification/streams', { category_id: streamCategoryId, name, description }))}
        onClose={() => setStreamDialogOpen(false)}
        onSaved={saved(() => setStreamDialogOpen(false))}
      />

      <NameDescriptionDialog
        open={taskTypeDialogOpen}
        title={editingTaskType ? t('settings.classification.taskTypeDialog.editTitle') : t('settings.classification.taskTypeDialog.createTitle')}
        initialName={editingTaskType?.name}
        initialDescription={editingTaskType?.description}
        nameHint={(name) => (editingTaskType && keepsShippedName(name, editingTaskType.code)
          ? t('settings.classification.taskTypeDialog.shippedNameHint')
          : undefined)}
        duplicateMessage={t('settings.classification.messages.duplicateTaskType')}
        save={(name, description) => (editingTaskType
          ? api.patch(`/portfolio/classification/task-types/${editingTaskType.id}`, { name, description })
          : api.post('/portfolio/classification/task-types', { name, description }))}
        onClose={() => setTaskTypeDialogOpen(false)}
        onSaved={saved(() => setTaskTypeDialogOpen(false))}
      />
    </>
  );
}
