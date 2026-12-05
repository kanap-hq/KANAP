import { Fragment, useCallback, useEffect, useState } from 'react';
import {
  Alert, Box, Button, Card, CardContent, FormControlLabel, IconButton, Stack, Switch, Tooltip, Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import DragIndicatorIcon from '@mui/icons-material/DragIndicator';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type DragEndEvent,
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import InfoHint from '../../../components/workspace/InfoHint';
import api from '../../../api';
import { SettingsSaveStatus } from '../../../components/settings';
import { formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { CriterionEditDialog } from './CriterionEditDialog';
import { useInvalidateSharedLists } from './sharedLists';
import { ListSeparator } from './ListSeparator';
import TabActions from './TabActions';
import { criteriaFromApi, type Criterion, type Settings, type SettingsTabProps } from './types';
import { useSettingsDelete } from './useSettingsDelete';
import { useSettingSwitches } from './useSettingSwitches';

/** The field of the page's autosave for the mandatory bypass switch (a criterion's is its id). */
const BYPASS_FIELD = 'settings.mandatory_bypass_enabled';

/**
 * One evaluation criterion card. The left grip is shown only to whoever can
 * edit; it drives the @dnd-kit sortable reordering of the criteria list.
 */
function SortableCriterionCard({
  criterion,
  canEdit,
  onToggle,
  onEdit,
  onDelete,
  t,
}: {
  criterion: Criterion;
  canEdit: boolean;
  onToggle: (criterion: Criterion) => void;
  onEdit: (criterion: Criterion) => void;
  onDelete: (id: string) => void;
  t: TFunction;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: criterion.id, disabled: !canEdit });
  const locale = useLocale();

  return (
    <Card
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
        opacity: isDragging ? 0.6 : 1,
      }}
    >
      <CardContent>
        <Stack direction="row" alignItems="center" spacing={2}>
          {canEdit && (
            <Box
              component="span"
              aria-label={t('settings.scoring.dragToReorder')}
              sx={{
                display: 'inline-flex',
                cursor: 'grab',
                touchAction: 'none',
                color: 'kanap.text.tertiary',
              }}
              {...attributes}
              {...listeners}
            >
              <DragIndicatorIcon fontSize="small" />
            </Box>
          )}

          <Switch
            checked={criterion.enabled}
            onChange={() => onToggle(criterion)}
            size="small"
            disabled={!canEdit}
          />

          <Box sx={{ flex: 1 }}>
            <Stack direction="row" alignItems="center" spacing={1}>
              <Typography variant="subtitle1">{criterion.name}</Typography>
              {criterion.inverted && (
                <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem' }}>
                  {t('settings.scoring.chips.inverted')}
                </Typography>
              )}
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: '0.8125rem' }}>
                {t('settings.scoring.chips.weight', { value: formatDecimal(criterion.weight, locale, 2) })}
              </Typography>
              {!criterion.enabled && (
                <Typography variant="body2" color="warning.main" sx={{ fontSize: '0.8125rem' }}>
                  {t('common:statuses.disabled')}
                </Typography>
              )}
            </Stack>

            <Stack direction="row" spacing={0.5} mt={1} flexWrap="wrap" useFlexGap>
              {criterion.values.map((v, idx) => (
                <Fragment key={v.id || idx}>
                  {idx > 0 && <ListSeparator />}
                  <Typography
                    variant="body2"
                    sx={{
                      fontSize: '0.8125rem',
                      color: v.triggers_mandatory_bypass ? 'error.main' : 'text.secondary',
                      fontWeight: v.triggers_mandatory_bypass ? 500 : 400,
                    }}
                  >
                    {v.label}
                  </Typography>
                </Fragment>
              ))}
            </Stack>
          </Box>

          {canEdit && (
            <>
              <Tooltip title={t('common:buttons.edit')}>
                <IconButton aria-label={`${t('common:buttons.edit')} ${criterion.name}`} onClick={() => onEdit(criterion)}>
                  <EditIcon />
                </IconButton>
              </Tooltip>
              <Tooltip title={t('common:buttons.delete')}>
                <IconButton aria-label={`${t('common:buttons.delete')} ${criterion.name}`} color="error" onClick={() => onDelete(criterion.id)}>
                  <DeleteIcon />
                </IconButton>
              </Tooltip>
            </>
          )}
        </Stack>
      </CardContent>
    </Card>
  );
}

/** The scoring tab: the mandatory bypass setting and the evaluation criteria, in their order. */
export default function ScoringTab({ canEdit }: SettingsTabProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  const invalidate = useInvalidateSharedLists();
  const [criteria, setCriteria] = useState<Criterion[]>([]);
  const [settings, setSettings] = useState<Settings>({ mandatory_bypass_enabled: false });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [editingCriterion, setEditingCriterion] = useState<Criterion | null>(null);

  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      const [criteriaRes, settingsRes] = await Promise.all([
        api.get('/portfolio/criteria'),
        api.get('/portfolio/settings'),
      ]);
      setCriteria(criteriaFromApi(criteriaRes.data));
      setSettings(settingsRes.data || { mandatory_bypass_enabled: false });
      setLoadError(null);
      setLoaded(true);
    } catch (e: any) {
      setLoadError(getApiErrorMessage(e, t, t('settings.messages.loadFailed')));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const criteriaChanged = useCallback(() => {
    loadData();
    invalidate('criteria');
  }, [invalidate, loadData]);

  const deleteItem = useSettingsDelete({ canEdit, onDeleted: criteriaChanged, onError: setError });

  const switches = useSettingSwitches();
  const handleToggleEnabled = (criterion: Criterion) => {
    if (!canEdit) return;
    switches.toggle(criterion.id, criterion.enabled, async (enabled) => {
      await api.patch(`/portfolio/criteria/${criterion.id}`, { enabled });
      await loadData();
      invalidate('criteria');
    });
  };

  const handleToggleBypassSetting = () => {
    if (!canEdit) return;
    switches.toggle(BYPASS_FIELD, settings.mandatory_bypass_enabled, async (mandatory_bypass_enabled) => {
      await api.patch('/portfolio/settings', { mandatory_bypass_enabled });
      await loadData();
      invalidate('settings');
    });
  };

  const handleEditClick = useCallback((criterion: Criterion) => {
    setEditingCriterion(criterion);
    setEditDialogOpen(true);
  }, []);

  const handleCreateClick = useCallback(() => {
    setEditingCriterion(null);
    setEditDialogOpen(true);
  }, []);

  const handleDeleteCriterion = useCallback((id: string) => deleteItem({
    id,
    name: criteria.find((entry) => entry.id === id)?.name ?? '',
    base: '/portfolio/criteria',
    message: t('settings.scoring.confirmDelete'),
    failed: t('settings.scoring.messages.deleteFailed'),
  }), [criteria, deleteItem, t]);

  const criteriaSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 8 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const handleCriteriaDragEnd = useCallback(async (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;

    const oldIndex = criteria.findIndex((c) => c.id === active.id);
    const newIndex = criteria.findIndex((c) => c.id === over.id);
    if (oldIndex < 0 || newIndex < 0) return;

    const reordered = arrayMove(criteria, oldIndex, newIndex);
    setCriteria(reordered);

    try {
      await api.post('/portfolio/criteria/reorder', {
        criterion_ids: reordered.map((c) => c.id),
      });
      invalidate('criteria');
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('settings.scoring.messages.reorderFailed')));
      loadData();
    }
  }, [criteria, invalidate, loadData, t]);

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!loaded) return null;

  return (
    <>
      {canEdit && (
        <TabActions>
          <Stack direction="row" spacing={1} alignItems="center">
            <SettingsSaveStatus status={switches.autosave.status} />
            <Button variant="action-primary" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleCreateClick}>
              {t('settings.actions.addCriterion')}
            </Button>
          </Stack>
        </TabActions>
      )}

      {error && (
        <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}
      {switches.refusals.map(({ field, failure }) => (
        <Alert key={field} severity="error" sx={{ mb: 2 }}>
          {getApiErrorMessage(failure, t, t(field === BYPASS_FIELD
            ? 'settings.scoring.messages.updateSettingsFailed'
            : 'settings.scoring.messages.updateFailed'))}
        </Alert>
      ))}

      {/* Mandatory Bypass Setting */}
      <Card sx={{ mb: 3 }}>
        <CardContent>
          <Stack direction="row" spacing={0.5} alignItems="center">
            <FormControlLabel
              control={
                <Switch
                  checked={switches.shown(BYPASS_FIELD, settings.mandatory_bypass_enabled)}
                  onChange={handleToggleBypassSetting}
                  disabled={!canEdit}
                />
              }
              label={
                <Typography variant="subtitle1">
                  {t('settings.scoring.mandatoryBypassTitle')}
                </Typography>
              }
              sx={{ mr: 0 }}
            />
            <InfoHint text={t('settings.scoring.mandatoryBypassDescription')} />
          </Stack>
        </CardContent>
      </Card>

      {/* Evaluation Criteria */}
      <Stack direction="row" spacing={0.5} alignItems="center" sx={{ mb: 2 }}>
        <Typography variant="h6">
          {t('settings.scoring.title')}
        </Typography>
        <InfoHint text={t(canEdit ? 'settings.scoring.reorderHint' : 'settings.scoring.orderHint')} />
      </Stack>

      {criteria.length === 0 && !loading && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t('settings.scoring.empty')}
        </Alert>
      )}

      <DndContext
        sensors={criteriaSensors}
        collisionDetection={closestCenter}
        onDragEnd={handleCriteriaDragEnd}
      >
        <SortableContext
          items={criteria.map((c) => c.id)}
          strategy={verticalListSortingStrategy}
        >
          <Stack spacing={2}>
            {criteria.map((criterion) => (
              <SortableCriterionCard
                key={criterion.id}
                criterion={{ ...criterion, enabled: switches.shown(criterion.id, criterion.enabled) }}
                canEdit={canEdit}
                onToggle={handleToggleEnabled}
                onEdit={handleEditClick}
                onDelete={handleDeleteCriterion}
                t={t}
              />
            ))}
          </Stack>
        </SortableContext>
      </DndContext>

      {/* Edit/Create Criterion Dialog */}
      <CriterionEditDialog
        open={editDialogOpen}
        criterion={editingCriterion}
        onClose={() => setEditDialogOpen(false)}
        onSave={() => {
          setEditDialogOpen(false);
          criteriaChanged();
        }}
      />
    </>
  );
}
