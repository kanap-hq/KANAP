import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, Typography } from '@mui/material';
import { useQueryClient } from '@tanstack/react-query';
import AddIcon from '@mui/icons-material/Add';
import PlaylistAddIcon from '@mui/icons-material/PlaylistAdd';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { useAuth } from '../../../auth/AuthContext';
import DailyCostField, { COST_RATES_QUERY_KEY, useCostRates } from '../components/DailyCostField';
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

/**
 * The contract types tab: the contract types of the contributors, and their daily cost for whoever
 * reads the rates (`portfolio_costs:contributor`), written by `portfolio_costs:admin`.
 */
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
  const { hasLevel } = useAuth();
  const queryClient = useQueryClient();
  const rates = useCostRates(hasLevel('portfolio_costs', 'contributor'));
  const canEditRates = hasLevel('portfolio_costs', 'admin');
  // A daily cost saves on leaving its field, through the page's one autosave.
  const saveRate = (typeId: string, next: number | null) => {
    switches.autosave.choose(`rate:${typeId}`, async () => {
      if (next == null) await api.delete(`/portfolio/cost-rates/employment-types/${typeId}`);
      else await api.put(`/portfolio/cost-rates/employment-types/${typeId}`, { daily_rate: next });
      await queryClient.invalidateQueries({ queryKey: COST_RATES_QUERY_KEY });
    });
  };
  const rateField = rates.data ? (type: EmploymentType) => {
    const label = employmentTypeLabel(type, locale, employmentTypes);
    const refusal = switches.autosave.errorOf(`rate:${type.id}`);
    return (
      <Box sx={{ width: 140, flexShrink: 0 }}>
        <DailyCostField
          value={rates.data.employment_types.find((rate) => rate.employment_type_id === type.id)?.daily_rate ?? null}
          currency={rates.data.currency}
          readOnly={!canEditRates}
          ariaLabel={t('settings.employmentTypes.dailyCostOf', { name: label })}
          error={refusal ? getApiErrorMessage(refusal, t, t('settings.employmentTypes.messages.updateFailed')) : null}
          onCommit={(next) => saveRate(type.id, next)}
        />
      </Box>
    );
  } : undefined;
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
      {(canEdit || canEditRates) && (
        <TabActions>
          <Stack direction="row" spacing={1} alignItems="center">
            <SettingsSaveStatus status={switches.autosave.status} />
            {canEdit && employmentTypes.length === 0 && (
              <Button variant="action" startIcon={<PlaylistAddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleSeedEmploymentTypes}>
                {t('settings.actions.seedDefaults')}
              </Button>
            )}
            {canEdit && (
              <Button variant="action-primary" startIcon={<AddIcon sx={{ fontSize: '14px !important' }} />} onClick={handleCreateEmploymentType}>
                {t('settings.actions.addEmploymentType')}
              </Button>
            )}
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
        rateField={rateField}
        currency={rates.data?.currency}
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
  rateField,
  currency,
}: {
  employmentTypes: EmploymentType[];
  canEdit: boolean;
  onEdit: (type: EmploymentType) => void;
  onDelete: (id: string) => void;
  onToggle: (type: EmploymentType) => void;
  /** The daily cost of a type, for whoever reads the rates. */
  rateField?: (type: EmploymentType) => ReactNode;
  currency?: string;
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
            {rateField && (
              <Typography sx={{ alignSelf: 'flex-end', width: 140, mr: 1, fontSize: 12, color: 'kanap.text.tertiary' }}>
                {t('settings.employmentTypes.dailyCostColumn', { currency })}
              </Typography>
            )}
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
                trailing={rateField?.(type)}
              />
            ))}
          </Stack>
        </CardContent>
      </Card>
    </Stack>
  );
}
