import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import UndoIcon from '@mui/icons-material/Undo';
import { useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { PropertyRow } from '../../../components/design';
import { formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { useCatalogLocale } from '../../../hooks/useLocalizedTaskTypes';
import { getApiErrorMessage } from '../../../utils/apiErrorMessage';
import { employmentTypeLabel, type EmploymentTypeLike } from '../../../utils/employmentTypeLocalization';
import type { AutosaveStatus } from '../../../hooks/useAutosave';
import DailyCostField, { COST_RATES_QUERY_KEY, useCostRates } from './DailyCostField';

/** How long the "Saved" state stays in the shared indicator before it goes quiet, as the page's autosave does. */
const SAVED_LINGER_MS = 1500;

/**
 * The daily cost of a contributor, for whoever reads the rates (`portfolio_costs:contributor`),
 * written by `portfolio_costs:admin`. Empty, the person takes their contract type's cost, named
 * with it; zero, their days are not valued; "Use the contract type's cost" clears their own.
 */
export default function ContributorDailyCostRow({
  contributorId,
  employmentTypeId,
  employmentTypes,
  canEdit,
  onStatusChange,
}: {
  contributorId: string;
  employmentTypeId: string | null;
  employmentTypes: ReadonlyArray<EmploymentTypeLike & { id: string }>;
  canEdit: boolean;
  /**
   * The save state of this field, for the page's shared indicator: `saving` while the request is on
   * its way, then `saved`, or `error` while its refusal shows under the field. Only the last
   * request's answer is reported: a rate typed while one is on its way replaces it.
   */
  onStatusChange?: (status: AutosaveStatus) => void;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const catalogLocale = useCatalogLocale();
  const queryClient = useQueryClient();
  const rates = useCostRates(true);
  const [error, setError] = React.useState<string | null>(null);
  // The last request's answer is the only one that speaks: an older one lands after a newer edit
  // and must not show a success the newer edit has not earned.
  const requestIdRef = React.useRef(0);
  const savedTimerRef = React.useRef<number | null>(null);
  React.useEffect(() => () => {
    // A reply for the previous record must not update the next record's indicator.
    requestIdRef.current++;
    if (savedTimerRef.current != null) window.clearTimeout(savedTimerRef.current);
    onStatusChange?.('idle');
  }, [contributorId, onStatusChange]);
  if (!rates.data) return null;

  const { currency } = rates.data;
  const own = rates.data.contributors.find((rate) => rate.contributor_id === contributorId)?.daily_rate ?? null;
  const type = employmentTypes.find((candidate) => candidate.id === employmentTypeId);
  const typeRate = rates.data.employment_types.find((rate) => rate.employment_type_id === employmentTypeId)?.daily_rate ?? null;
  const typeName = type ? employmentTypeLabel(type, catalogLocale, employmentTypes) : null;
  // What an empty field means: the contract type's cost, named with it; without a type, a cost to
  // set, in the Costs tab's words.
  const inherited = !typeName ? t('workspace.costs.rate.toSet')
    : typeRate != null ? t('workspace.costs.rate.inherited', { rate: `${formatDecimal(typeRate, locale, 2)} ${currency}`, type: typeName })
      : t('workspace.costs.rate.inheritedNone', { type: typeName });

  const save = async (next: number | null) => {
    const requestId = ++requestIdRef.current;
    if (savedTimerRef.current != null) {
      window.clearTimeout(savedTimerRef.current);
      savedTimerRef.current = null;
    }
    onStatusChange?.('saving');
    try {
      if (next == null) await api.delete(`/portfolio/cost-rates/contributors/${contributorId}`);
      else await api.put(`/portfolio/cost-rates/contributors/${contributorId}`, { daily_rate: next });
      await queryClient.invalidateQueries({ queryKey: COST_RATES_QUERY_KEY });
      if (requestId !== requestIdRef.current) return;
      setError(null);
      onStatusChange?.('saved');
      savedTimerRef.current = window.setTimeout(() => {
        savedTimerRef.current = null;
        onStatusChange?.('idle');
      }, SAVED_LINGER_MS);
    } catch (failure) {
      if (requestId !== requestIdRef.current) return;
      setError(getApiErrorMessage(failure, t, t('workspace.costs.rate.saveFailed')));
      onStatusChange?.('error');
    }
  };

  return (
    <PropertyRow label={t('workspace.contributor.fields.dailyCost')}>
      <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: '4px' }}>
        <Box sx={{ flex: 1 }}>
          <DailyCostField
            value={own}
            currency={currency}
            readOnly={!canEdit}
            ariaLabel={t('workspace.contributor.fields.dailyCost')}
            placeholder={inherited}
            error={error}
            onCommit={(next) => { void save(next); }}
          />
          {own === 0 && (
            <Typography sx={{ fontSize: 11, color: 'kanap.text.tertiary', mt: '2px' }}>{t('workspace.costs.rate.zero')}</Typography>
          )}
        </Box>
        {canEdit && own != null && (
          <Tooltip title={t('workspace.costs.rate.useType')}>
            <IconButton size="small" aria-label={t('workspace.costs.rate.useType')} onClick={() => { void save(null); }}>
              <UndoIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </PropertyRow>
  );
}
