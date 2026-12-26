import React from 'react';
import { InputAdornment, TextField } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../../api';
import { formatDecimal } from '../../../i18n/formatters';
import { useLocale } from '../../../i18n/useLocale';
import { parseAmount } from '../../contracts/contractForm';

/** `GET /portfolio/cost-rates`, read from `portfolio_costs:contributor`: the rates of the contract types and the persons' own. */
export type CostRates = {
  currency: string;
  employment_types: Array<{ employment_type_id: string; daily_rate: number }>;
  contributors: Array<{ contributor_id: string; user_id: string; daily_rate: number }>;
};

export const COST_RATES_QUERY_KEY = ['portfolio-cost-rates'] as const;

/** The daily rates, fetched only for a person who may read them. */
export function useCostRates(enabled: boolean) {
  return useQuery<CostRates>({
    queryKey: COST_RATES_QUERY_KEY,
    queryFn: async () => (await api.get('/portfolio/cost-rates')).data,
    enabled,
  });
}

/**
 * A daily cost typed in the reporting currency: saved on leaving the field (or Enter), an empty
 * field clears it, a value that is not an amount of 0 or more with two decimals stays with its
 * error and is never sent. `error` adds the refusal of the server.
 */
export default function DailyCostField({
  value,
  currency,
  readOnly,
  ariaLabel,
  placeholder,
  error,
  onCommit,
}: {
  value: number | null;
  currency: string;
  readOnly: boolean;
  ariaLabel: string;
  placeholder?: string;
  error?: string | null;
  onCommit: (next: number | null) => void;
}) {
  const { t } = useTranslation('portfolio');
  const locale = useLocale();
  const shown = React.useCallback((rate: number | null) => (rate == null ? '' : formatDecimal(rate, locale, 2)), [locale]);
  const [draft, setDraft] = React.useState(shown(value));
  const [invalid, setInvalid] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement | null>(null);
  React.useEffect(() => {
    if (document.activeElement !== inputRef.current) {
      setDraft(shown(value));
      setInvalid(false);
    }
  }, [shown, value]);

  const commit = () => {
    if (readOnly) return;
    const text = draft.trim();
    const next = text ? parseAmount(text, locale) : null;
    if (text && next == null) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (next === value) {
      setDraft(shown(value));
      return;
    }
    onCommit(next);
  };

  const message = invalid ? t('workspace.costs.rate.invalid') : error;
  return (
    <TextField
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') (event.target as HTMLInputElement).blur();
      }}
      inputRef={inputRef}
      variant="standard"
      placeholder={placeholder}
      error={!!message}
      helperText={message || undefined}
      InputProps={{
        readOnly,
        endAdornment: <InputAdornment position="end" sx={{ '& p': { fontSize: 12 } }}>{currency}</InputAdornment>,
      }}
      inputProps={{ 'aria-label': ariaLabel, inputMode: 'decimal' }}
    />
  );
}
