import React from 'react';
import { Alert, Autocomplete, Box, Button, Stack, TextField, Tooltip, Typography } from '@mui/material';
import type { Theme } from '@mui/material/styles';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { TFunction } from 'i18next';
import useCurrencySettings from '../../hooks/useCurrencySettings';
import {
  updateCurrencySettings,
  refreshCurrencyRates,
  fetchReportingChangeImpact,
  type CurrencyRateRow,
  type CurrencySettings,
  type CurrencySettingsUpdate,
  type MissingRatePair,
  type RefreshCurrencyRatesResponse,
  type ReportingChangeImpact,
} from '../../services/currency';
import useCurrencyRates, {
  invalidateCurrencyRateQueries,
  useMissingRates,
  useRateSyncFollowUp,
  useRemoveManualRate,
  useSetManualRate,
} from '../../hooks/useCurrencyRates';
import { useAuth } from '../../auth/AuthContext';
import KanapDialog from '../../components/design/KanapDialog';
import MultiChoiceField from '../../components/fields/MultiChoiceField';
import { PropertyRow } from '../../components/design/PropertyRow';
import { SettingsPage } from '../../components/settings/SettingsPage';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { SettingsSection } from '../../components/settings/SettingsSection';
import { SettingField, type SettingFieldControl } from '../../components/settings/SettingField';
import { OperationPanel } from '../../components/settings/OperationPanel';
import { useSettingsAutosave } from '../../components/settings/useSettingsAutosave';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import type { CurrencyOption } from '../../constants/isoOptions';
import { currencyLabel, filterCurrencyOptions, useCurrencyOptions } from '../../i18n/currencies';
import { formatDecimal } from '../../i18n/formatters';
import { useLocale } from '../../i18n/useLocale';
import { drawerAutocompleteListboxSx } from '../../theme/formSx';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

/** Up to 6 decimals, trailing zeros trimmed, in the separators of the language. */
function formatRate(value: number, locale: string): string {
  return formatDecimal(value, locale, 6);
}

/**
 * A typed rate. A comma or a point is the decimal mark; spaces and the other mark, when both
 * appear, are grouping. `null` is empty, `NaN` is not a number.
 */
export function parseRateDraft(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const compact = trimmed.replace(/[\s\u00a0\u202f\u2009]/g, '');
  const lastComma = compact.lastIndexOf(',');
  const lastPoint = compact.lastIndexOf('.');
  let normalized = compact;
  if (lastComma >= 0 && lastPoint >= 0) {
    const decimalIsComma = lastComma > lastPoint;
    normalized = decimalIsComma ? compact.replace(/\./g, '').replace(',', '.') : compact.replace(/,/g, '');
  } else if (lastComma >= 0) {
    normalized = compact.replace(',', '.');
  }
  if (!/^-?\d+(\.\d+)?$/.test(normalized)) return Number.NaN;
  return Number(normalized);
}

const MANUAL_RATE_MAX = 1_000_000_000;
const DEEP_LINK_HIGHLIGHT_MS = 4_000;

const highlightSx = {
  bgcolor: 'kanap.bg.hover',
  boxShadow: (theme: Theme) => `inset 0 0 0 2px ${theme.palette.primary.main}`,
  borderRadius: '4px',
} as const;

export type ManualRateProblem = 'empty' | 'nan' | 'nonPositive' | 'tooLarge' | 'tooSmall';

/** Why a typed rate cannot be stored. `null` when it can. */
export function manualRateProblem(raw: string): ManualRateProblem | null {
  if (raw.trim() === '') return 'empty';
  const rate = parseRateDraft(raw);
  if (rate == null || Number.isNaN(rate) || !Number.isFinite(rate)) return 'nan';
  if (rate <= 0) return 'nonPositive';
  if (rate > MANUAL_RATE_MAX) return 'tooLarge';
  if (Number(rate.toFixed(6)) === 0) return 'tooSmall';
  return null;
}

/** The nearest published automatic rate of the same currency, one year before or after. */
function neighbouringAutomaticRate(
  rows: CurrencyRateRow[] | undefined,
  currency: string,
  year: number,
): { year: number; rate: number } | null {
  let best: { year: number; rate: number } | null = null;
  for (const row of rows ?? []) {
    if (Math.abs(row.fiscalYear - year) !== 1) continue;
    const source = row.rateSources?.[currency];
    const value = row.rates?.[currency];
    if (!source || source === 'manual' || source === 'identity') continue;
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) continue;
    // Both neighbours: the earlier year is the one already on the books.
    if (!best || row.fiscalYear < best.year) best = { year: row.fiscalYear, rate: value };
  }
  return best;
}

const MANUAL_RATE_ERROR_KEYS = {
  currency_invalid: 'operations.currency.errors.currency_invalid',
  currency_reporting: 'operations.currency.errors.currency_reporting',
  year_out_of_range: 'operations.currency.errors.year_out_of_range',
  rate_out_of_range: 'operations.currency.errors.rate_out_of_range',
  rate_too_small: 'operations.currency.errors.rate_too_small',
  manual_rate_not_found: 'operations.currency.errors.manual_rate_not_found',
} as const;

function apiErrorCode(error: unknown): string {
  const code = (error as { response?: { data?: { code?: unknown } } } | null)?.response?.data?.code;
  return typeof code === 'string' ? code : '';
}

type SettingKey = 'reportingCurrency' | 'defaultSpendCurrency' | 'allowedCurrencies';

/** The settings as stored, from a save's answer (without the years it queued). */
function storedSettings(next: CurrencySettingsUpdate): CurrencySettings {
  return {
    reportingCurrency: next.reportingCurrency,
    defaultSpendCurrency: next.defaultSpendCurrency,
    allowedCurrencies: next.allowedCurrencies ?? null,
  };
}

/** The outcome of a rate refresh, written beside the "Refresh rates" pill. */
function refreshResult(
  t: TFunction,
  outcome: RefreshCurrencyRatesResponse | undefined,
  failure: unknown,
): { ok: boolean; message: string } | null {
  const C = 'operations.currency';
  if (failure) return { ok: false, message: getApiErrorMessage(failure, t, t(`${C}.failedToRefreshFx`)) };
  if (!outcome) return null;
  if (!outcome.completed) return { ok: true, message: t(`${C}.syncContinues`) };
  const stillMissing = outcome.stillMissing ?? [];
  const pairs = stillMissing.map((pair) => `${pair.currency} ${pair.year}`).join(', ');
  const missingLine = stillMissing.length > 0 ? t(`${C}.syncStillMissing`, { pairs }) : '';
  if (outcome.failed) {
    return { ok: false, message: [t(`${C}.syncSourceUnreachable`), missingLine].filter(Boolean).join(' ') };
  }
  const first = outcome.fetched > 0
    ? t(`${C}.syncFetched`, { count: outcome.fetched })
    : stillMissing.length > 0 ? t(`${C}.syncNoneFetched`) : t(`${C}.syncUpToDate`);
  const second = outcome.fetched > 0 || stillMissing.length > 0 ? (missingLine || t(`${C}.missingNone`)) : '';
  return { ok: true, message: [first, second].filter(Boolean).join(' ') };
}

const pairSx = {
  display: 'grid',
  gridTemplateColumns: 'repeat(2, minmax(0, 1fr))',
  columnGap: 2,
  '@media (max-width: 760px)': { gridTemplateColumns: 'minmax(0, 1fr)' },
} as const;

type ControlProps = Pick<SettingFieldControl, 'readOnly' | 'error' | 'aria'> & { label: string };

function renderCurrencyOption(props: React.HTMLAttributes<HTMLLIElement>, option: CurrencyOption) {
  const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
  return <li key={key} {...rest}>{currencyLabel(option)}</li>;
}

/** One currency, chosen in the ISO list: saved once chosen. */
function CurrencyChoice({ value, onChoose, disabled, readOnly, error, aria, label }: ControlProps & {
  value: string;
  onChoose: (code: string) => void;
  disabled?: boolean;
}) {
  const options = useCurrencyOptions();
  const selected = options.find((option) => option.code === value) ?? { code: value, name: value };
  return (
    <Autocomplete<CurrencyOption, false, true, false>
      options={options}
      value={selected}
      disableClearable
      onChange={(_event, option) => { if (option?.code && option.code !== value) onChoose(option.code); }}
      getOptionLabel={currencyLabel}
      filterOptions={(listed, state) => filterCurrencyOptions(listed, state.inputValue)}
      renderOption={renderCurrencyOption}
      isOptionEqualToValue={(option, current) => option.code === current.code}
      readOnly={readOnly}
      disabled={disabled}
      ListboxProps={{ sx: drawerAutocompleteListboxSx }}
      renderInput={(params) => (
        <TextField {...params} variant="standard" error={error} inputProps={{ ...params.inputProps, 'aria-label': label, ...aria }} />
      )}
    />
  );
}

/** The row that allows every currency: an empty list. */
const EVERY_CURRENCY: CurrencyOption = { code: '', name: '' };

/**
 * The allowed currencies: their codes on one line, ticked in a list. Empty: every currency, said by
 * the "All currencies" row, ticked; that row is always the first of the list. A restricted list always holds the reporting and default
 * currency (`locked`): their rows stay ticked and inactive, with the reason. Each tick saves the
 * list; ticking "All currencies" empties it, which allows every currency again.
 */
function AllowedCurrencies({ value, locked, onChange, onOpen, onClose, readOnly, error, aria, label }: ControlProps & {
  value: string[];
  locked: string[];
  onChange: (codes: string[]) => void;
  onOpen: () => void;
  onClose: () => void;
}) {
  const { t } = useTranslation(['ops']);
  const options = useCurrencyOptions();
  const rows = React.useMemo(() => [EVERY_CURRENCY, ...options], [options]);
  const every = value.length === 0;
  const selected = every
    ? [EVERY_CURRENCY]
    : value.map((code) => options.find((option) => option.code === code) ?? { code, name: code });
  const everyLabel = t('operations.currency.allowedAll');
  return (
    <MultiChoiceField<CurrencyOption>
      options={rows}
      value={selected}
      onChange={(next) => {
        if (!every && next.some((option) => option.code === '')) {
          onChange([]);
          return;
        }
        const codes = next.map((option) => option.code).filter(Boolean);
        if (codes.length === 0) return;
        onChange([...codes, ...locked.filter((code) => !codes.includes(code))]);
      }}
      getOptionLabel={(option) => (option.code ? currencyLabel(option) : everyLabel)}
      getValueLabel={(option) => option.code || everyLabel}
      getOptionKey={(option) => option.code || '*'}
      isOptionEqualToValue={(option, current) => option.code === current.code}
      getOptionDisabled={(option) => (option.code ? locked.includes(option.code) : every)}
      getOptionNote={(option) => (option.code && locked.includes(option.code) ? t('operations.currency.allowedLocked') : undefined)}
      getOptionFirst={(option) => option.code === ''}
      filterOptions={(listed, state) => filterCurrencyOptions(listed, state.inputValue)}
      onOpen={onOpen}
      onClose={onClose}
      readOnly={readOnly}
      error={error}
      ariaLabel={label}
      describedBy={aria['aria-describedby']}
    />
  );
}

/**
 * The currencies of the budget: the reporting currency, the default currency of new budget lines and
 * contracts, and the allowed list, each saved once chosen; the exchange rates of the years in use; and "Refresh rates". A new
 * reporting currency is confirmed first, with what it changes, then the rates of the years in use
 * are fetched. A budget administration reader sees the same page, read-only, without the operations.
 */
export default function CurrencySettingsPage() {
  const { t } = useTranslation(['ops', 'common']);
  const queryClient = useQueryClient();
  const { hasLevel } = useAuth();
  const canEdit = hasLevel('budget_ops', 'admin');
  const autosave = useSettingsAutosave();
  const C = 'operations.currency';
  const { data, isLoading, isError } = useCurrencySettings();
  const { data: rateMatrix, isLoading: ratesLoading, isError: ratesError } = useCurrencyRates();
  const rateRows = rateMatrix?.rates;
  const { data: missingPairs, isLoading: missingLoading, isError: missingError } = useMissingRates();
  const [manualTarget, setManualTarget] = React.useState<{ currency: string; year: number } | null>(null);
  // The values chosen and not stored yet, by field. The stored settings are the query's data.
  const [draft, setDraft] = React.useState<Partial<Pick<CurrencySettings, SettingKey>>>({});
  const [manualNotice, setManualNotice] = React.useState('');
  const [frozenNotice, setFrozenNotice] = React.useState('');
  const [impactPending, setImpactPending] = React.useState(false);
  const [impactError, setImpactError] = React.useState('');
  const [reportingChange, setReportingChange] = React.useState<{
    to: string;
    previous: string;
    impact: ReportingChangeImpact;
  } | null>(null);
  // The reporting currency whose save is being sent, or waits for a retry of the busy server.
  const [reportingSave, setReportingSave] = React.useState<string | null>(null);
  const [highlightKey, setHighlightKey] = React.useState<string | null>(null);
  const followRateSync = useRateSyncFollowUp();
  const [searchParams, setSearchParams] = useSearchParams();
  const handledDeepLink = React.useRef(false);

  // `?currency=ZAR&year=2028` opens the manual dialog when that pair has no rate and the user
  // can edit. Otherwise the missing row, or the matrix cell, stays highlighted for a few seconds.
  React.useEffect(() => {
    if (handledDeepLink.current) return;
    if (isLoading || ratesLoading || missingLoading) return;
    const currency = (searchParams.get('currency') ?? '').trim().toUpperCase();
    const yearRaw = searchParams.get('year');
    const year = Number(yearRaw);
    if (!/^[A-Z]{3}$/.test(currency) || yearRaw == null || !Number.isInteger(year)) return;
    handledDeepLink.current = true;

    const next = new URLSearchParams(searchParams);
    next.delete('currency');
    next.delete('year');
    setSearchParams(next, { replace: true });

    const listed = (missingPairs ?? []).some((pair) => pair.currency === currency && pair.year === year);
    const set = rateRows?.find((row) => row.fiscalYear === year);
    const value = set?.rates?.[currency];
    const hasRate = typeof value === 'number' && Number.isFinite(value) && value > 0;
    if ((listed || !hasRate) && canEdit) {
      setManualTarget({ currency, year });
      return;
    }
    const currencies = (rateMatrix?.currencies ?? []).map((code) => code.trim().toUpperCase());
    if (listed) setHighlightKey(`missing:${currency}:${year}`);
    else if (currencies.includes(currency) && set) setHighlightKey(`cell:${currency}:${year}`);
    else setHighlightKey('missing-section');
    const targetId = listed
      ? `currency-missing-${currency}-${year}`
      : currencies.includes(currency) && set
        ? `currency-cell-${currency}-${year}`
        : 'currency-missing';
    window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.scrollIntoView?.({ block: 'center' });
    });
  }, [canEdit, isLoading, missingLoading, missingPairs, rateMatrix?.currencies, rateRows, ratesLoading, searchParams, setSearchParams]);

  React.useEffect(() => {
    if (!highlightKey) return;
    const timer = window.setTimeout(() => setHighlightKey(null), DEEP_LINK_HIGHLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [highlightKey]);

  const syncMutation = useMutation({
    mutationFn: (years?: number[]) => refreshCurrencyRates(years?.length ? { years } : {}),
    onSuccess: (result) => followRateSync(result.completed),
  });

  // The years the saved allowed lists named, fetched in one refresh once the list has closed and
  // nothing waits to be saved: currencies ticked one after the other make one call to the rate
  // sources, not one each.
  const dueYearsRef = React.useRef(new Set<number>());
  const allowedListOpenRef = React.useRef(false);
  const mountedRef = React.useRef(true);
  const refreshDueYears = React.useCallback(() => {
    if (dueYearsRef.current.size === 0) return;
    const years = [...dueYearsRef.current].sort((a, b) => a - b);
    dueYearsRef.current.clear();
    syncMutation.reset();
    syncMutation.mutate(years);
  }, [syncMutation]);
  React.useEffect(() => {
    if (!allowedListOpenRef.current && !autosave.isBusy()) refreshDueYears();
  }, [autosave.status, autosave, refreshDueYears]);
  const openAllowedList = () => { allowedListOpenRef.current = true; };
  // Closed while a save is on its way: the refresh goes once it ends (the effect above).
  const closeAllowedList = () => {
    allowedListOpenRef.current = false;
    if (!autosave.isBusy()) refreshDueYears();
  };
  const refreshDueYearsRef = React.useRef(refreshDueYears);
  refreshDueYearsRef.current = refreshDueYears;
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Years already named when the page goes are fetched all the same.
      refreshDueYearsRef.current();
    };
  }, []);

  /** Drops the value chosen for a field once it is stored, or refused, unless a newer one waits. */
  const dropDraft = React.useCallback(<K extends SettingKey>(field: K, value: CurrencySettings[K]) => {
    setDraft((current) => {
      if (!(field in current) || current[field] !== value) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }, []);

  /**
   * Saves one field, alone. The server's answer is the stored settings (a default it added to the
   * allowed list included); the rates of the years it names are then fetched (for the allowed list,
   * once its list has closed), the result beside the "Refresh rates" pill. A refused save shows the stored value again, the refusal under the field.
   * `settled` follows each attempt; `putOff` says the busy server put it off and it goes again.
   */
  const saveField = <K extends SettingKey>(
    field: K,
    value: CurrencySettings[K],
    settled?: (putOff: boolean) => void,
  ) => {
    setDraft((current) => ({ ...current, [field]: value }));
    autosave.choose(field, async () => {
      let putOff = false;
      try {
        const next = await updateCurrencySettings({ [field]: value } as Partial<CurrencySettings>);
        queryClient.setQueryData(['currency-settings'], storedSettings(next));
        dropDraft(field, value);
        const years = Array.isArray(next.refreshYears) ? next.refreshYears.filter((year) => Number.isInteger(year)) : [];
        if (years.length > 0 && field === 'allowedCurrencies') {
          years.forEach((year) => dueYearsRef.current.add(year));
          // A save that ends once the page has gone still fetches its years, as it always did.
          if (!mountedRef.current) refreshDueYears();
        } else if (years.length > 0) {
          syncMutation.reset();
          syncMutation.mutate(years);
        } else {
          invalidateCurrencyRateQueries(queryClient);
        }
      } catch (failure) {
        putOff = isTransientSaveFailure(failure);
        if (!putOff) dropDraft(field, value);
        throw failure;
      } finally {
        settled?.(putOff);
      }
    });
  };

  const shown = <K extends SettingKey>(field: K): CurrencySettings[K] | undefined => (
    field in draft ? draft[field] as CurrencySettings[K] : data?.[field]
  );
  const reportingShown = shown('reportingCurrency') ?? '';
  const defaultShown = shown('defaultSpendCurrency') ?? '';
  const allowedShown = shown('allowedCurrencies') ?? [];
  // A restricted list always holds the reporting and default currency.
  const locked = allowedShown.length > 0
    ? Array.from(new Set([reportingShown, defaultShown].filter(Boolean)))
    : [];

  // A reporting currency whose save is sent or retried closes the field to another choice; a save
  // still kept once the retries are spent opens it again, the page error saying it was not saved.
  const reportingSaveWaits = reportingSave != null && !autosave.error;
  // The dialog's currency is the one being sent.
  const reportingSaving = reportingChange != null && reportingSave === reportingChange.to;

  /** A choice dropped: the field shows the currency whose save is kept, else the stored one. */
  const putReportingBack = (dropped: string) => {
    setDraft((current) => {
      if (current.reportingCurrency !== dropped) return current;
      const next = { ...current };
      if (reportingSave) next.reportingCurrency = reportingSave;
      else delete next.reportingCurrency;
      return next;
    });
  };

  /** A new reporting currency: its impact is read and confirmed first; nothing is sent before. */
  const chooseReporting = async (code: string) => {
    const previous = data?.reportingCurrency ?? '';
    if (!data) return;
    if (code === previous) {
      // The stored currency again: the save kept for another one is dropped.
      if (reportingSave) {
        autosave.choose('reportingCurrency', null);
        dropDraft('reportingCurrency', reportingSave);
        setReportingSave(null);
      }
      return;
    }
    setImpactError('');
    setDraft((current) => ({ ...current, reportingCurrency: code }));
    setImpactPending(true);
    try {
      const impact = await fetchReportingChangeImpact(code);
      setReportingChange({ to: code, previous, impact });
    } catch (error) {
      putReportingBack(code);
      setImpactError(getApiErrorMessage(error, t, t(`${C}.failedToUpdate`)));
    } finally {
      setImpactPending(false);
    }
  };

  const cancelReporting = () => {
    if (reportingSaving || !reportingChange) return;
    putReportingBack(reportingChange.to);
    setReportingChange(null);
  };

  const confirmReporting = () => {
    if (!reportingChange || reportingSaving) return;
    const code = reportingChange.to;
    setReportingSave(code);
    saveField('reportingCurrency', code, (putOff) => {
      // Only the dialog of this currency closes; a save put off still waits for its retry.
      setReportingChange((current) => (current?.to === code ? null : current));
      if (!putOff) setReportingSave((current) => (current === code ? null : current));
    });
  };

  const chooseAllowed = (codes: string[]) => {
    const unchanged = codes.length === allowedShown.length && codes.every((code) => allowedShown.includes(code));
    if (!unchanged) saveField('allowedCurrencies', codes);
  };

  const refusal = (field: SettingKey) => {
    const failure = autosave.errorOf(field);
    return failure ? getApiErrorMessage(failure, t, t(`${C}.failedToUpdate`)) : null;
  };
  // A save the busy server put off, kept once its retries are spent: it goes with the next change.
  const keptError = autosave.error ? autosaveErrorMessage(autosave.error, t, t(`${C}.failedToUpdate`)) : null;
  const reporting = (data?.reportingCurrency || rateRows?.[0]?.baseCurrency || '').trim().toUpperCase();
  const syncResult = refreshResult(t, syncMutation.data, syncMutation.error);

  return (
    <SettingsPage
      title={t(`${C}.title`)}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="budget.currency" />}
      readOnly={!canEdit}
      loading={isLoading}
      error={isError && !data ? t(`${C}.loadError`) : undefined}
    >
      {(keptError || manualNotice || frozenNotice) && (
        <Stack spacing={1.5} sx={{ mb: 1 }}>
          {keptError && <Alert severity="error">{keptError}</Alert>}
          {manualNotice && <Alert severity="info">{manualNotice}</Alert>}
          {frozenNotice && <Alert severity="info">{frozenNotice}</Alert>}
        </Stack>
      )}
      <Box sx={pairSx}>
        <SettingField label={t(`${C}.reportingCurrency`)} hint={t(`${C}.reportingCurrencyHelp`)} error={impactError || refusal('reportingCurrency')}>
          {(control) => (
            <CurrencyChoice
              {...control}
              label={t(`${C}.reportingCurrency`)}
              value={reportingShown}
              disabled={impactPending || reportingChange != null || reportingSaveWaits}
              onChoose={(code) => void chooseReporting(code)}
            />
          )}
        </SettingField>
        <SettingField label={t(`${C}.defaultCurrency`)} hint={t(`${C}.defaultCurrencyHelp`)} error={refusal('defaultSpendCurrency')}>
          {(control) => (
            <CurrencyChoice
              {...control}
              label={t(`${C}.defaultCurrency`)}
              value={defaultShown}
              onChoose={(code) => saveField('defaultSpendCurrency', code)}
            />
          )}
        </SettingField>
      </Box>
      <SettingField label={t(`${C}.allowedCurrencies`)} error={refusal('allowedCurrencies')}>
        {(control) => (
          <AllowedCurrencies
            {...control}
            label={t(`${C}.allowedCurrencies`)}
            value={allowedShown}
            locked={locked}
            onChange={chooseAllowed}
            onOpen={openAllowedList}
            onClose={closeAllowedList}
          />
        )}
      </SettingField>
      <SettingsSection variant="flat" title={t(`${C}.fxRatesTitle`)}>
        <CurrencyRatesTable
          currencies={rateMatrix?.currencies}
          rows={rateRows}
          missing={missingPairs}
          loading={ratesLoading}
          missingLoading={missingLoading}
          error={ratesError}
          missingError={missingError}
          canEdit={canEdit}
          reportingCurrency={reporting}
          highlightKey={highlightKey}
          onEdit={setManualTarget}
        />
      </SettingsSection>
      {canEdit && (
        <SettingsSection variant="flat" title={t(`${C}.operationsTitle`)}>
          <OperationPanel
            options={null}
            action={{
              label: t(`${C}.refreshRates`),
              intent: 'primary',
              busy: syncMutation.isPending,
              onRun: () => {
                syncMutation.reset();
                syncMutation.mutate(undefined);
              },
            }}
            result={syncResult}
          />
        </SettingsSection>
      )}
      {reportingChange && (
        <ReportingChangeDialog
          previous={reportingChange.previous}
          to={reportingChange.to}
          impact={reportingChange.impact}
          saving={reportingSaving}
          onClose={cancelReporting}
          onConfirm={confirmReporting}
        />
      )}
      {manualTarget && (
        <ManualRateDialog
          key={pairKey(manualTarget.currency, manualTarget.year)}
          currency={manualTarget.currency}
          year={manualTarget.year}
          reportingCurrency={reporting}
          rows={rateRows}
          onClose={() => setManualTarget(null)}
          onApplied={(result) => {
            if (result.removed) {
              setManualNotice(t(`${C}.manualRateRemoved`));
              // The automatic rate comes back from the fetch the removal queued: wait for it (the
              // refresh answers within 20 s), then read the rates again, so the cell never stays empty.
              if (result.refreshQueued) {
                void refreshCurrencyRates({ years: [result.year] })
                  .catch(() => undefined)
                  .finally(() => invalidateCurrencyRateQueries(queryClient));
              }
            }
            const frozenVersions = Number(result.frozenVersions);
            setFrozenNotice(
              Number.isInteger(frozenVersions) && frozenVersions > 0
                ? t(`${C}.frozenVersionsKept`, { count: frozenVersions, year: result.year })
                : '',
            );
          }}
        />
      )}
    </SettingsPage>
  );
}

type ReportingChangeDialogProps = {
  previous: string;
  to: string;
  impact: ReportingChangeImpact;
  saving: boolean;
  onClose: () => void;
  onConfirm: () => void;
};

/** Confirms a new reporting currency: what is converted, which manual rates pause, which frozen versions stay. */
function ReportingChangeDialog({ previous, to, impact, saving, onClose, onConfirm }: ReportingChangeDialogProps) {
  const { t } = useTranslation(['ops', 'common']);
  const locale = useLocale();
  const C = 'operations.currency';
  return (
    <KanapDialog
      open
      title={t(`${C}.changeReportingTitle`, { currency: to })}
      onClose={onClose}
      onSave={onConfirm}
      saveLabel={t(`${C}.changeReportingConfirm`)}
      saveDisabled={saving}
      saveLoading={saving}
    >
      <Stack spacing={1.5}>
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
          {t(`${C}.changeReportingEffect`, { currency: to })}
        </Typography>
        {impact.manualRates.length > 0 && (
          <Box>
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {t(`${C}.changeReportingManual`, { previous })}
            </Typography>
            <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
              {impact.manualRates.map((item) => (
                <Box
                  component="li"
                  key={`${item.currency}-${item.year}`}
                  sx={{ fontSize: 13, fontFamily: 'monospace', color: 'kanap.text.primary' }}
                >
                  {t(`${C}.changeReportingManualItem`, {
                    currency: item.currency,
                    year: item.year,
                    rate: formatRate(item.rate, locale),
                  })}
                </Box>
              ))}
            </Box>
          </Box>
        )}
        {impact.frozenVersions.map((item) => (
          <Typography key={item.year} sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {t(`${C}.changeReportingFrozen`, { count: item.count, year: item.year, currency: to })}
          </Typography>
        ))}
        {impact.allowedAdded && (
          <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
            {t(`${C}.changeReportingAllowed`, { currency: to })}
          </Typography>
        )}
      </Stack>
    </KanapDialog>
  );
}

type ManualRateDialogProps = {
  currency: string;
  year: number;
  reportingCurrency: string;
  rows: CurrencyRateRow[] | undefined;
  onClose: () => void;
  onApplied: (result: { frozenVersions: number; refreshQueued: boolean; removed: boolean; year: number }) => void;
};

/** Enters, changes or removes the manual rate of one currency and year. */
function ManualRateDialog({ currency, year, reportingCurrency, rows, onClose, onApplied }: ManualRateDialogProps) {
  const { t } = useTranslation(['ops', 'common']);
  const C = 'operations.currency';
  const locale = useLocale();
  const inputRef = React.useRef<HTMLInputElement>(null);
  const set = rows?.find((row) => row.fiscalYear === year);
  const current = set?.rates?.[currency];
  const isManual = set?.rateSources?.[currency] === 'manual';
  const neighbour = neighbouringAutomaticRate(rows, currency, year);
  // The same 6-decimal locale format as the matrix. A typed comma or point is read either way.
  const [draft, setDraft] = React.useState(current != null ? formatRate(current, locale) : '');
  const [fieldError, setFieldError] = React.useState<string | null>(null);
  const save = useSetManualRate();
  const remove = useRemoveManualRate();
  const busy = save.isPending || remove.isPending;

  // The dialog's focus trap runs after mount. Focus the field once it has settled.
  React.useEffect(() => {
    const focus = () => inputRef.current?.focus();
    focus();
    const timer = window.setTimeout(focus, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const serverError = save.error ?? remove.error;
  const serverMessage = serverError
    ? manualRateServerMessage(serverError, t, t(save.error ? `${C}.failedToSaveManualRate` : `${C}.failedToRemoveManualRate`))
    : null;
  const shownError = fieldError ?? serverMessage;

  const handleSave = async () => {
    const problem = manualRateProblem(draft);
    if (problem) {
      setFieldError(manualRateProblemMessage(problem, t, locale));
      return;
    }
    const rate = parseRateDraft(draft);
    if (rate == null) return;
    remove.reset();
    setFieldError(null);
    try {
      const result = await save.mutateAsync({ currency, year, rate: Number(rate.toFixed(6)) });
      onApplied({ frozenVersions: Number(result.frozenVersions ?? 0), refreshQueued: false, removed: false, year });
      onClose();
    } catch {
      // The code's message is shown under the field.
    }
  };

  const handleRemove = async () => {
    save.reset();
    setFieldError(null);
    try {
      const result = await remove.mutateAsync({ year, currency });
      onApplied({
        frozenVersions: Number(result.frozenVersions ?? 0),
        refreshQueued: result.refreshQueued,
        removed: true,
        year,
      });
      onClose();
    } catch {
      // The code's message is shown under the field.
    }
  };

  return (
    <KanapDialog
      open
      title={t(`${C}.manualDialogTitle`)}
      subtitle={`${currency} · ${year}`}
      onClose={onClose}
      onSave={handleSave}
      saveDisabled={remove.isPending}
      saveLoading={save.isPending}
      footerLeft={isManual ? (
        <Button variant="action" onClick={handleRemove} disabled={busy}>
          {t(`${C}.removeManualRate`)}
        </Button>
      ) : undefined}
    >
      <Stack spacing={1.5}>
        <PropertyRow
          label={t(`${C}.manualRateLabel`, { reporting: reportingCurrency, currency })}
          helperText={neighbour
            ? t(`${C}.automaticRateHint`, { year: neighbour.year, rate: formatRate(neighbour.rate, locale) })
            : t(`${C}.manualRateHint`)}
          required
          valueSx={{ maxWidth: 240 }}
        >
          <TextField
            variant="standard"
            value={draft}
            error={Boolean(shownError)}
            autoFocus
            inputRef={inputRef}
            inputProps={{ 'aria-label': t(`${C}.manualRateLabel`, { reporting: reportingCurrency, currency }), inputMode: 'decimal' }}
            onChange={(event) => {
              setDraft(event.target.value);
              setFieldError(null);
              save.reset();
              remove.reset();
            }}
            fullWidth
          />
        </PropertyRow>
        {shownError && (
          <Typography role="alert" sx={{ fontSize: 12, color: 'error.main' }}>
            {shownError}
          </Typography>
        )}
        <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
          {t(`${C}.manualRateReplaces`)}
        </Typography>
      </Stack>
    </KanapDialog>
  );
}

function manualRateProblemMessage(
  problem: ManualRateProblem,
  t: (key: string, options?: Record<string, unknown>) => string,
  locale: string,
): string {
  switch (problem) {
    case 'empty': return t('operations.currency.manualRateEmpty');
    case 'nan': return t('operations.currency.manualRateNotANumber');
    case 'nonPositive': return t('operations.currency.manualRateInvalid');
    case 'tooLarge': return t('operations.currency.manualRateTooLarge', { max: formatDecimal(MANUAL_RATE_MAX, locale, 0) });
    case 'tooSmall': return t('operations.currency.manualRateTooSmall');
  }
}

/** A known `code` from the manual-rate endpoints. Anything else stays the generic error, never the English `message`. */
function manualRateServerMessage(
  error: unknown,
  t: (key: string, options?: Record<string, unknown>) => string,
  fallback: string,
): string {
  const key = MANUAL_RATE_ERROR_KEYS[apiErrorCode(error) as keyof typeof MANUAL_RATE_ERROR_KEYS];
  return key ? t(key) : fallback;
}

type RatesTableProps = {
  /** Row order from the API: reporting currency first. Not the union of rate keys. */
  currencies: string[] | undefined;
  rows: CurrencyRateRow[] | undefined;
  missing: MissingRatePair[] | undefined;
  loading: boolean;
  missingLoading: boolean;
  error: boolean;
  missingError: boolean;
  /** Editors get the sync hint, the "Enter a rate" actions and editable cells. */
  canEdit: boolean;
  reportingCurrency: string;
  /** `missing:CODE:YEAR`, `cell:CODE:YEAR` or `missing-section`, from a deep link. */
  highlightKey: string | null;
  onEdit: (pair: MissingRatePair) => void;
};

const SOURCE_LABEL_KEYS: Record<string, string> = {
  'exchangerateapi-spot': 'liveSpot',
  'world-bank-quarterly': 'quarterlyAvg',
  'world-bank-forward': 'forwardEstimate',
};

const headSx = { fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', px: 1, py: 0.75, whiteSpace: 'nowrap', verticalAlign: 'bottom' } as const;
const cellSx = { px: 1, py: 0.75, fontSize: 13, color: 'kanap.text.primary', fontVariantNumeric: 'tabular-nums' } as const;
// Breaks between words, or at the soft hyphens the long German words carry: never inside a word
// without a hyphen, and never relying on the browser's hyphenation dictionary.
const sourceLabelSx = { fontSize: 11, fontWeight: 400, whiteSpace: 'normal', hyphens: 'manual', overflowWrap: 'normal' } as const;
const markSx = { ml: 0.75, fontSize: 11, color: 'kanap.text.tertiary', fontVariantNumeric: 'normal' } as const;
const manualStarSx = {
  ml: 0.25,
  fontSize: 11,
  color: 'kanap.text.tertiary',
  lineHeight: 0,
  cursor: 'default',
  outline: 'none',
  borderRadius: '2px',
  '&:focus-visible': { boxShadow: (theme: Theme) => `0 0 0 2px ${theme.palette.primary.main}` },
} as const;
const editableCellSx = {
  display: 'inline-block',
  mx: -0.5,
  px: 0.5,
  borderRadius: '4px',
  cursor: 'pointer',
  outline: 'none',
  '&:hover': { bgcolor: 'kanap.bg.hover' },
  '&:focus-visible': { boxShadow: (theme: Theme) => `0 0 0 2px ${theme.palette.primary.main}` },
} as const;

const pairKey = (currency: string, year: number) => `${currency}:${year}`;

/**
 * One cell of the matrix: the rate, an asterisk for a manual one (explained under the table),
 * a small mark for an estimated one, an orange dash when it is missing.
 */
function RateValue({ value, missing }: { value: number | null; missing: boolean }) {
  const locale = useLocale();
  if (value == null) {
    return (
      <Box component="span" sx={missing ? { color: 'kanap.orangeText' } : undefined}>
        —
      </Box>
    );
  }
  return <Box component="span">{formatRate(value, locale)}</Box>;
}

/**
 * The manual asterisk. It opens its explanation on hover and on any focus, including the keyboard.
 * MUI's own focus listener waits for :focus-visible, which a click earlier in the page suppresses.
 */
function ManualStar() {
  const { t } = useTranslation(['ops']);
  const label = t('operations.currency.manualFootnote');
  const [open, setOpen] = React.useState(false);
  return (
    <Tooltip
      title={label}
      open={open}
      onClose={() => setOpen(false)}
      disableFocusListener
      disableHoverListener
      disableTouchListener
    >
      <Box
        component="span"
        tabIndex={0}
        aria-label={label}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        sx={manualStarSx}
      >
        *
      </Box>
    </Tooltip>
  );
}

/** The manual asterisk (keyboard focusable, with its explanation) and the estimate mark. */
function RateMarks({ source }: { source: string | undefined }) {
  const { t } = useTranslation(['ops']);
  const C = 'operations.currency';
  if (source !== 'manual' && source !== 'estimate') return null;
  return (
    <>
      {source === 'manual' && <ManualStar />}
      {source === 'estimate' && (
        <Tooltip title={t(`${C}.estimateTooltip`)}>
          <Box component="span" sx={markSx}>{t(`${C}.estimateMark`)}</Box>
        </Tooltip>
      )}
    </>
  );
}

function CurrencyRatesTable({
  currencies,
  rows,
  missing,
  loading,
  missingLoading,
  error,
  missingError,
  canEdit,
  reportingCurrency,
  highlightKey,
  onEdit,
}: RatesTableProps) {
  const { t } = useTranslation(['ops']);
  const C = 'operations.currency';
  if (loading) {
    return <Alert severity="info">{t(`${C}.loadingRates`)}</Alert>;
  }
  if (error) {
    return <Alert severity="error">{t(`${C}.loadRatesError`)}</Alert>;
  }
  const rateRows = rows ?? [];
  const missingPairs = missing ?? [];
  const noRates = rateRows.length === 0 ? (
    <Alert severity="warning">
      {canEdit ? `${t(`${C}.noRatesYet`)} ${t(`${C}.noRatesHint`)}` : t(`${C}.noRatesYet`)}
    </Alert>
  ) : null;
  if (rateRows.length === 0 && missingPairs.length === 0) return noRates;

  const years = Array.from(
    new Set([...rateRows.map((r) => r.fiscalYear), ...missingPairs.map((pair) => pair.year)]),
  ).sort((a, b) => a - b);
  const currencyRows = (currencies ?? []).map((code) => code.trim().toUpperCase()).filter((code) => code.length > 0);
  const missingKeys = new Set(missingPairs.map((pair) => pairKey(pair.currency, pair.year)));
  const setByYear = new Map(rateRows.map((row) => [row.fiscalYear, row]));
  const hasManual = rateRows.some((row) => Object.values(row.rateSources ?? {}).includes('manual'));

  return (
    <>
      {noRates}
      <Box sx={{ maxWidth: '100%' }}>
        <MissingRates
          missing={missingPairs}
          loading={missingLoading}
          error={missingError}
          canEdit={canEdit}
          highlightKey={highlightKey}
          onEdit={onEdit}
        />
        <Box sx={{ overflowX: 'auto' }}>
          <Box
            component="table"
            sx={{
              borderCollapse: 'collapse',
              '& th': { borderBottom: '1px solid', borderColor: 'kanap.border.default' },
              '& tbody td': { borderBottom: '1px solid', borderColor: 'kanap.border.soft' },
            }}
          >
            <Box component="thead">
              <Box component="tr">
                <Box component="th" sx={{ ...headSx, textAlign: 'left' }}>{t(`${C}.currencyCol`)}</Box>
                {years.map((year) => {
                  const set = setByYear.get(year);
                  const sourceLabel = set ? t(`${C}.${SOURCE_LABEL_KEYS[set.source ?? ''] ?? 'annualAvg'}`) : '';
                  return (
                    <Box component="th" key={year} sx={{ ...headSx, textAlign: 'right' }}>
                      <Box sx={{ color: 'kanap.text.secondary', fontVariantNumeric: 'tabular-nums' }}>{year}</Box>
                      {/* The source wraps under its year (`sourceLabelSx`): the rates set the width of the columns, so the years fit the page. */}
                      <Box sx={sourceLabelSx}>{sourceLabel}</Box>
                    </Box>
                  );
                })}
              </Box>
            </Box>
            <Box component="tbody">
              {currencyRows.map((code) => (
                <Box component="tr" key={code}>
                  <Box component="td" sx={{ ...cellSx, fontFamily: 'monospace', color: 'kanap.text.secondary' }}>{code}</Box>
                  {years.map((year) => {
                    const set = setByYear.get(year);
                    const value = set?.rates?.[code];
                    const source = set?.rateSources?.[code];
                    // The reporting currency is 1 by definition: no manual rate for it.
                    const editable = canEdit && code !== reportingCurrency && source !== 'identity';
                    const number = (
                      <RateValue value={value ?? null} missing={missingKeys.has(pairKey(code, year))} />
                    );
                    // The asterisk sits beside the button so it can take keyboard focus on its own.
                    const marks = value != null ? <RateMarks source={source} /> : null;
                    return (
                      <Box
                        component="td"
                        key={year}
                        id={`currency-cell-${code}-${year}`}
                        data-highlight={highlightKey === `cell:${code}:${year}` ? 'true' : undefined}
                        sx={{
                          ...cellSx,
                          textAlign: 'right',
                          whiteSpace: 'nowrap',
                          ...(highlightKey === `cell:${code}:${year}` ? highlightSx : null),
                        }}
                      >
                        {editable ? (
                          <Box
                            role="button"
                            tabIndex={0}
                            aria-label={t(`${C}.editRate`, { currency: code, year })}
                            onClick={() => onEdit({ currency: code, year })}
                            onKeyDown={(event: React.KeyboardEvent<HTMLElement>) => {
                              if (event.key === 'Enter' || event.key === ' ') {
                                event.preventDefault();
                                onEdit({ currency: code, year });
                              }
                            }}
                            sx={editableCellSx}
                          >
                            {number}
                          </Box>
                        ) : number}
                        {marks}
                      </Box>
                    );
                  })}
                </Box>
              ))}
            </Box>
          </Box>
        </Box>
        {hasManual && (
          <Typography sx={{ mt: 1, fontSize: 12, color: 'kanap.text.tertiary' }}>
            * {t(`${C}.manualFootnote`)}
          </Typography>
        )}
      </Box>
    </>
  );
}

type MissingRatesProps = {
  missing: MissingRatePair[];
  loading: boolean;
  error: boolean;
  canEdit: boolean;
  highlightKey: string | null;
  onEdit: (pair: MissingRatePair) => void;
};

/** The pairs in use with no rate, one dense line each, above the matrix. */
function MissingRates({ missing, loading, error, canEdit, highlightKey, onEdit }: MissingRatesProps) {
  const { t } = useTranslation(['ops']);
  const C = 'operations.currency';
  const sectionHighlight = highlightKey === 'missing-section';
  if (loading) return null;
  if (error) {
    return <Alert severity="error" sx={{ mb: 1.5 }}>{t(`${C}.loadMissingError`)}</Alert>;
  }
  if (missing.length === 0) {
    return (
      <Typography
        id="currency-missing"
        data-highlight={sectionHighlight ? 'true' : undefined}
        sx={{ fontSize: 13, color: 'kanap.text.secondary', mb: 1.5, ...(sectionHighlight ? highlightSx : null) }}
      >
        {t(`${C}.missingNone`)}
      </Typography>
    );
  }
  return (
    <Box id="currency-missing" data-highlight={sectionHighlight ? 'true' : undefined} sx={{ mb: 2, ...(sectionHighlight ? highlightSx : null) }}>
      <Typography component="h3" sx={{ fontSize: 13, fontWeight: 500, color: 'kanap.text.primary', mb: 0.5 }}>
        {t(`${C}.missingTitle`, { count: missing.length })}
      </Typography>
      <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
        {missing.map((pair) => {
          const rowKey = `missing:${pair.currency}:${pair.year}`;
          const rowHighlight = highlightKey === rowKey;
          return (
          <Box
            component="li"
            key={`${pair.currency}-${pair.year}`}
            id={`currency-missing-${pair.currency}-${pair.year}`}
            data-highlight={rowHighlight ? 'true' : undefined}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              minHeight: 32,
              fontSize: 13,
              ...(rowHighlight ? highlightSx : null),
            }}
          >
            <Box
              component="span"
              sx={{ fontFamily: 'monospace', color: 'kanap.orangeText', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}
            >
              {`${pair.currency} · ${pair.year}`}
            </Box>
            <Box component="span" sx={{ flex: 1, minWidth: 0, color: 'kanap.text.secondary' }}>
              {t(`${C}.missingReason`)}
            </Box>
            {canEdit && (
              <Button
                variant="action"
                aria-label={t(`${C}.enterRateFor`, { currency: pair.currency, year: pair.year })}
                onClick={() => onEdit(pair)}
              >
                {t(`${C}.enterRate`)}
              </Button>
            )}
          </Box>
          );
        })}
      </Box>
    </Box>
  );
}
