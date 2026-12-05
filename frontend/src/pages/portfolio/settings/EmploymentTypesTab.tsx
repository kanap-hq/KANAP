import { useCallback, useEffect, useState } from 'react';
import { Alert, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { SettingsSaveStatus } from '../../../components/settings';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { employmentTypeLabel, keepsShippedEmploymentTypeName } from '../../../utils/employmentTypeLocalization';
import { useCatalogLocale } from '../../../hooks/useLocalizedTaskTypes';
import { NameDescriptionDialog } from './NameDescriptionDialog';
import { useInvalidateSharedLists } from './sharedLists';
import TabActions from './TabActions';
import type { EmploymentType, SettingsTabProps } from './types';
import { useSettingsDelete } from './useSettingsDelete';
import { useSettingSwitches } from './useSettingSwitches';
import { ValueRow } from './ValueRow';

/** The contract types tab: the contract types of the contributors. */
export default function EmploymentTypesTab({ canEdit }: SettingsTabProps) {
  const { t } = useTranslation(['portfolio', 'common']);
  const invalidate = useInvalidateSharedLists();
  const [employmentTypes, setEmploymentTypes] = useState<EmploymentType[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [employmentTypeDialogOpen, setEmploymentTypeDialogOpen] = useState(false);
  const [editingEmploymentType, setEditingEmploymentType] = useState<EmploymentType | null>(null);

  const loadData = useCallback(async () => {
    try {
      const res = await api.get('/portfolio/employment-types');
      setEmploymentTypes(res.data || []);
      setLoadError(null);
      setLoaded(true);
    } catch (e: any) {
      setLoadError(getApiErrorMessage(e, t, t('settings.messages.loadFailed')));
    }
  }, [t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const employmentTypesChanged = useCallback(async () => {
    invalidate('employmentTypes');
    await loadData();
  }, [invalidate, loadData]);

  const deleteItem = useSettingsDelete({ canEdit, onDeleted: employmentTypesChanged, onError: setError });
  const locale = useCatalogLocale();

  const handleEditEmploymentType = useCallback((type: EmploymentType) => {
    setEditingEmploymentType(type);
    setEmploymentTypeDialogOpen(true);
  }, []);

  const handleCreateEmploymentType = useCallback(() => {
    setEditingEmploymentType(null);
    setEmploymentTypeDialogOpen(true);
  }, []);

  const handleDeleteEmploymentType = useCallback((id: string) => deleteItem({
    id,
    name: (() => {
      const type = employmentTypes.find((entry) => entry.id === id);
      return type ? employmentTypeLabel(type, locale, employmentTypes) : '';
    })(),
    base: '/portfolio/employment-types',
    check: true,
    failed: t('settings.employmentTypes.messages.deleteFailed'),
  }), [deleteItem, employmentTypes, locale, t]);

  const switches = useSettingSwitches();
  const handleToggleEmploymentType = (type: EmploymentType) => {
    if (!canEdit) return;
    switches.toggle(type.id, type.is_active, async (is_active) => {
      await api.patch(`/portfolio/employment-types/${type.id}`, { is_active });
      await employmentTypesChanged();
    });
  };

  const handleSeedEmploymentTypes = useCallback(async () => {
    if (!canEdit) return;
    try {
      const res = await api.post('/portfolio/employment-types/seed-defaults');
      if (res.data?.created > 0) {
        employmentTypesChanged();
      }
    } catch (e: any) {
      setError(getApiErrorMessage(e, t, t('settings.employmentTypes.messages.seedDefaultsFailed')));
    }
  }, [canEdit, employmentTypesChanged, t]);

  if (loadError) return <Alert severity="error">{loadError}</Alert>;
  if (!loaded) return null;

  return (
    <>
      {canEdit && (
        <TabActions>
          <Stack direction="row" spacing={1} alignItems="center">
            <SettingsSaveStatus status={switches.autosave.status} />
            {employmentTypes.length === 0 && (
              <Button variant="action" startIcon={<PlaylistAddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleSeedEmploymentTypes}>
                {t('settings.actions.seedDefaults')}
              </Button>
            )}
            <Button variant="action-primary" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleCreateEmploymentType}>
              {t('settings.actions.addEmploymentType')}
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
          {getApiErrorMessage(failure, t, t('settings.employmentTypes.messages.updateFailed'))}
        </Alert>
      ))}

      <EmploymentTypesSection
        employmentTypes={employmentTypes.map((type) => ({ ...type, is_active: switches.shown(type.id, type.is_active) }))}
        canEdit={canEdit}
        onEdit={handleEditEmploymentType}
        onDelete={handleDeleteEmploymentType}
        onToggle={handleToggleEmploymentType}
      />

      <NameDescriptionDialog
        open={employmentTypeDialogOpen}
        title={editingEmploymentType ? t('settings.employmentTypes.dialog.editTitle') : t('settings.employmentTypes.dialog.createTitle')}
        initialName={editingEmploymentType?.name}
        withDescription={false}
        nameHint={(name) => (editingEmploymentType && keepsShippedEmploymentTypeName({ name, is_system: editingEmploymentType.is_system })
          ? t('settings.employmentTypes.dialog.shippedNameHint')
          : undefined)}
        duplicateMessage={t('settings.employmentTypes.messages.duplicateName')}
        save={(name) => (editingEmploymentType
          ? api.patch(`/portfolio/employment-types/${editingEmploymentType.id}`, { name })
          : api.post('/portfolio/employment-types', { name }))}
        onClose={() => setEmploymentTypeDialogOpen(false)}
        onSaved={() => {
          setEmploymentTypeDialogOpen(false);
          employmentTypesChanged();
        }}
      />
    </>
  );
}

// Employment Types Section Component
function EmploymentTypesSection({
  employmentTypes,
  canEdit,
  onEdit,
  onDelete,
  onToggle,
}: {
  employmentTypes: EmploymentType[];
  canEdit: boolean;
  onEdit: (type: EmploymentType) => void;
  onDelete: (id: string) => void;
  onToggle: (type: EmploymentType) => void;
}) {
  const { t } = useTranslation(['portfolio', 'common']);
  const locale = useCatalogLocale();
  if (employmentTypes.length === 0) {
    return (
      <Typography className="kanap-empty-state" sx={{ fontSize: 13, color: 'kanap.text.tertiary', m: 0 }}>
        {t('settings.employmentTypes.empty')}
      </Typography>
    );
  }

  return (
    <Stack spacing={2}>

      <Card>
        <CardContent sx={{ p: 2 }}>
          <Stack spacing={1}>
            {employmentTypes.map((type) => (
              <ValueRow
                key={type.id}
                label={employmentTypeLabel(type, locale, employmentTypes)}
                meta={t('settings.employmentTypes.usageCount', { count: type.usage_count })}
                builtIn={type.is_system}
                active={type.is_active}
                canEdit={canEdit}
                onToggle={() => onToggle(type)}
                onEdit={() => onEdit(type)}
                // The server refuses the delete of a built-in type: no Delete.
                onDelete={type.is_system ? undefined : () => onDelete(type.id)}
              />
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
