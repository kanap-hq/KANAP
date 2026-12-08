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
import DailyCostField, { COST_RATES_QUERY_KEY, useCostRates } from './DailyCostField';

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
}: {
  contributorId: string;
  employmentTypeId: string | null;
  employmentTypes: ReadonlyArray<EmploymentTypeLike & { id: string }>;
  canEdit: boolean;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const catalogLocale = useCatalogLocale();
  const queryClient = useQueryClient();
  const rates = useCostRates(true);
  const [error, setError] = React.useState<string | null>(null);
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
    try {
      if (next == null) await api.delete(`/portfolio/cost-rates/contributors/${contributorId}`);
      else await api.put(`/portfolio/cost-rates/contributors/${contributorId}`, { daily_rate: next });
      setError(null);
      await queryClient.invalidateQueries({ queryKey: COST_RATES_QUERY_KEY });
    } catch (failure) {
      setError(getApiErrorMessage(failure, t, t('workspace.costs.rate.saveFailed')));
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
