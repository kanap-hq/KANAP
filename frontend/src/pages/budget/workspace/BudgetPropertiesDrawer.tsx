import React from 'react';
import { Autocomplete, Box, Button, Chip, MenuItem, Select, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { PropertyGroup, PropertyRow } from '../../../components/design/PropertyRow';
import SupplierSelect from '../../../components/fields/SupplierSelect';
import CompanySelect from '../../../components/fields/CompanySelect';
import AccountSelect from '../../../components/fields/AccountSelect';
import AnalyticsCategorySelect from '../../../components/fields/AnalyticsCategorySelect';
import CostCenterSelect from '../../../components/fields/CostCenterSelect';
import DateEUField from '../../../components/fields/DateEUField';
import StatusLifecycleField from '../../../components/fields/StatusLifecycleField';
import UserSelect from '../../../components/fields/UserSelect';
import type { CurrencyOption } from '../../../constants/isoOptions';
import { currencyLabel, filterCurrencyOptions, useCurrencyOptions } from '../../../i18n/currencies';
import useCurrencySettings from '../../../hooks/useCurrencySettings';
import { STATUS_ENABLED, StatusValue } from '../../../constants/status';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { isoToLocalDateInput, localDateInputToEndOfDayIso } from '../../../lib/datetime';
import { useLocale } from '../../../i18n/useLocale';
import { useCostCenterNode } from '../../../hooks/useCostCenterTree';
import type { CostCenterNode } from '../../../services/costCenters';
import { axisRequiredFor, useAnalyticsAxes } from '../../../hooks/useAnalyticsAxes';
import { useLinePlacementFilter } from '../../../hooks/usePlacementOptions';
import { drawerMenuItemSx, drawerSelectSx } from '../../../theme/formSx';
import { matching, type ItemReferences } from '../../../components/finance/itemReferences';
import CreationPreview from '../../../components/workspace/creation/CreationPreview';

import type { LineType } from '../../../constants/lineTypeUsage';
import { BUDGET_NATURE_CONFIG } from '../natureConfig';
import { budgetTypeChipSx } from '../budgetTypeChipSx';
import { EntryCheckDot } from '../../../components/finance/budgetTab/entryCheck';

export type RunBuild = 'run' | 'build';

type Props = {
  nature: LineType;
  /**
   * The type is a menu (a new line's draft): the type the person picks. Without it, the type is a
   * badge, with `onChangeType` ("Change type…") when the line may change it.
   */
  onNatureChange?: (next: LineType) => void;
  /** The draft is being written: its type menu waits (once written, the type changes by "Change type…"). */
  natureHeld?: boolean;
  onChangeType?: () => void;
  mode?: 'create' | 'edit';
  /** The line shown (edit): a value added to an open dimension's picker goes on it. */
  lineId?: string | null;
  supplierId: string;
  payingCompanyId: string;
  /** The paying company was brought by the cost center and still follows it: the cost center list is not narrowed to it. */
  companyFollowsCostCenter?: boolean;
  accountId: string;
  currency: string;
  /** The line's value per dimension id; a dimension without a value is absent or null. */
  analyticsValues: Record<string, string | null>;
  costCenterId: string;
  runBuild: RunBuild | '';
  effectiveStart: string;
  status?: StatusValue;
  disabledAt?: string | null;
  createdAt?: string | null;
  updatedAt?: string | null;
  ownerItId?: string;
  ownerBusinessId?: string;
  disabled?: boolean;
  onSupplierChange: (next: string) => void;
  onPayingCompanyChange: (next: string) => void;
  onAccountChange: (next: string) => void;
  onCurrencyChange: (next: string) => void;
  onAnalyticsValueChange: (axisId: string, next: string | null) => void;
  /** `node`: the picked node (from the tree the picker loaded), null when cleared. */
  onCostCenterChange: (next: string, node: CostCenterNode | null) => void;
  onRunBuildChange: (next: RunBuild | '') => void;
  onEffectiveStartChange: (next: string) => void;
  onDisabledAtChange?: (next: string | null) => void;
  /** Switched off: disable now, on the server's clock (the status alone). */
  onDisableNow?: () => void;
  onOwnerItChange?: (next: string) => void;
  onOwnerBusinessChange?: (next: string) => void;
  /** Labels of the chosen supplier, company and account from the detail: the pickers show them without a request. */
  references?: Partial<ItemReferences>;
  /** The chosen value's label per dimension id, from the detail. */
  analyticsOptions?: Record<string, { id: string; name: string }>;
  /**
   * A new line's draft (the page of the line to come, `mode="edit"`): the rows the line is written
   * with are live (type, cost center, paying company, account, currency, each dimension required for
   * the type, effective start); the others are dimmed and out of reach, in their place.
   */
  draft?: boolean;
  /** Fields the line still needs, marked on their row (`paying_company`, `account`, `cost_center`, `dimension:<id>`, `effective_start`). */
  missingFields?: ReadonlySet<string>;
  /** A refusal of the server about a field, said under it (same keys as `missingFields`). */
  fieldErrors?: Readonly<Record<string, string>>;
  /**
   * A check of the field (`run_build`, `dimension:<id>`: its linked value differs), the sentence of
   * an orange dot beside its label.
   */
  fieldMarks?: Readonly<Record<string, string>>;
};

/** Marks a field's row of the panel (paying company, account, cost center), for the focus on a missing field. */
export const LINE_FIELD_ATTR = 'data-line-field';

// Hides the internal MUI label of complex field components so they render
// label-above-value inside PropertyRow per the design charter.
const hideInnerLabelSx = {
  '& .MuiInputLabel-root': { display: 'none' },
  '& .MuiFormControl-root': { m: 0 },
} as const;

export default function BudgetPropertiesDrawer({
  nature,
  onNatureChange,
  natureHeld = false,
  onChangeType,
  mode = 'edit',
  lineId = null,
  supplierId,
  payingCompanyId,
  companyFollowsCostCenter = false,
  accountId,
  currency,
  analyticsValues,
  costCenterId,
  runBuild,
  effectiveStart,
  status = STATUS_ENABLED,
  disabledAt = null,
  createdAt = null,
  updatedAt = null,
  ownerItId = '',
  ownerBusinessId = '',
  disabled = false,
  references,
  analyticsOptions,
  draft = false,
  missingFields,
  fieldErrors,
  fieldMarks,
  onSupplierChange,
  onPayingCompanyChange,
  onAccountChange,
  onCurrencyChange,
  onAnalyticsValueChange,
  onCostCenterChange,
  onRunBuildChange,
  onEffectiveStartChange,
  onDisabledAtChange,
  onDisableNow,
  onOwnerItChange,
  onOwnerBusinessChange,
}: Props) {
  const { t } = useTranslation(['ops', 'common']);
  const locale = useLocale();
  const config = BUDGET_NATURE_CONFIG[nature];
  const { data: currencySettings } = useCurrencySettings();
  const allCurrencyOptions = useCurrencyOptions();

  const currencyOptions = React.useMemo<CurrencyOption[]>(() => {
    const allowed = currencySettings?.allowedCurrencies;
    if (allowed && allowed.length > 0) {
      const set = new Set(allowed.map((c: string) => c.toUpperCase()));
      const filtered = allCurrencyOptions.filter((opt) => set.has(opt.code));
      return filtered.length ? filtered : allCurrencyOptions;
    }
    return allCurrencyOptions;
  }, [allCurrencyOptions, currencySettings]);

  const currencyValue = React.useMemo<CurrencyOption | null>(() => {
    const code = (currency || '').toUpperCase();
    return currencyOptions.find((opt) => opt.code === code)
      ?? (code ? ({ code, name: code } as CurrencyOption) : null);
  }, [currency, currencyOptions]);

  // A paying company other than the cost center's is kept; the hint only says so.
  const costCenter = useCostCenterNode(costCenterId || null, references?.cost_center);
  const costCenterHint = costCenter?.company_id && payingCompanyId && costCenter.company_id !== payingCompanyId
    ? t('opex.fields.costCenterCompanyHint', { company: costCenter.company_name ?? '' })
    : undefined;

  // One select per enabled dimension that applies to this nature, in dimension order. A disabled
  // dimension, or one for the other nature only, shows no select; its value stays on the line. When the
  // dimensions cannot be loaded, one line says so.
  const analyticsAxes = useAnalyticsAxes({ scope: nature });
  // A limited data access offers only the companies and cost centers the line may be placed on. A
  // paying company that follows the cost center is not a choice yet: every placeable cost center.
  const placement = useLinePlacementFilter(companyFollowsCostCenter ? null : payingCompanyId || null);
  // A person who only reads the line has nothing to fill: no required mark.
  const costCenterRequired = !disabled && placement?.costCenterRequired === true;
  // An open dimension's picker adds a typed value for this line, or for the place of the line to come.
  const newValueFor = mode === 'create' || draft
    ? { payingCompanyId: payingCompanyId || null, costCenterId: costCenterId || null }
    : lineId ? { lineId } : null;
  const error = (field: string) => fieldErrors?.[field];
  const missing = (field: string) => !!missingFields?.has(field) || !!error(field);
  // The sentence of a field's dot opens while the field has the keyboard focus (the dot is no tab stop). A text field answers
  // `:focus-visible` to a click too, and a menu gives the focus back by program after one: the last press of the mouse in the
  // panel says which it is, until Tab or the focus leaving the panel. A press, Escape or the focus leaving closes the sentence.
  const [focusedField, setFocusedField] = React.useState<string | null>(null);
  const pressed = React.useRef(false);
  const markFocus = (field: string) => ({
    onFocus: (e: React.FocusEvent<HTMLElement>) => { if (!pressed.current && e.target.matches(':focus-visible')) setFocusedField(field); },
    onBlur: () => setFocusedField((current) => (current === field ? null : current)),
  });
  const onPanelFocusOut = (e: React.FocusEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) pressed.current = false;
  };
  // The label of a field a check marks, followed by its orange dot (the sentence in its tooltip).
  const marked = (label: string, field: string): React.ReactNode => {
    const text = fieldMarks?.[field];
    if (!text) return label;
    return <>{label}<Box component="span" sx={{ ml: '6px' }}><EntryCheckDot text={text} testId={`field-mark-${field}`} focused={focusedField === field} /></Box></>;
  };
  // A held value is replaced, never removed, once the line exists.
  const keepsValue = mode === 'edit' && !draft;
  // On a draft, a row the line is not written with is dimmed and out of reach.
  const dimUnlessLive = (live: boolean, node: React.ReactNode) => (draft && !live ? <CreationPreview>{node}</CreationPreview> : node);
  const outOfReach = disabled || draft;

  const placementRows = (
    <>
      <PropertyRow label={t('opex.fields.costCenter')} helperText={error('cost_center') ?? costCenterHint} required={costCenterRequired} missing={missing('cost_center')}>
        <Box sx={hideInnerLabelSx} {...{ [LINE_FIELD_ATTR]: 'cost_center' }}>
          <CostCenterSelect
            hideLabel
            label={t('opex.fields.costCenter')}
            selectable="cost_centers"
            companyId={companyFollowsCostCenter ? null : payingCompanyId || null}
            value={costCenterId || null}
            selectedOption={matching(references?.cost_center, costCenterId)}
            onChange={(v, node) => onCostCenterChange(v ?? '', node)}
            isAllowed={placement?.isCostCenterAllowed}
            required={costCenterRequired}
            disableClearable={costCenterRequired}
            disabled={disabled}
          />
        </Box>
      </PropertyRow>
      <PropertyRow label={t('opex.fields.payingCompany')} helperText={error('paying_company')} required missing={missing('paying_company')}>
        <Box sx={hideInnerLabelSx} {...{ [LINE_FIELD_ATTR]: 'paying_company' }}>
          <CompanySelect hideLabel label={t('opex.fields.payingCompany')} value={payingCompanyId || null} onChange={(v) => onPayingCompanyChange(v ?? '')} allowedCompanyIds={placement?.companyIds} disabled={disabled} required disableClearable={keepsValue} selectedOption={matching(references?.paying_company, payingCompanyId)} />
        </Box>
      </PropertyRow>
    </>
  );

  const typeRow = (
    <PropertyRow label={t('budget.type')}>
      {onNatureChange ? (
        <Select
          variant="standard"
          value={nature}
          onChange={(event) => onNatureChange(event.target.value as LineType)}
          SelectDisplayProps={{ 'aria-label': t('budget.type') }}
          sx={drawerSelectSx}
          disabled={disabled || natureHeld}
        >
          {Object.entries(BUDGET_NATURE_CONFIG).map(([value, option]) => (
            <MenuItem key={value} value={value} sx={drawerMenuItemSx}>{t(option.typeLabel)}</MenuItem>
          ))}
        </Select>
      ) : (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Chip size="small" label={t(config.typeLabel)} sx={budgetTypeChipSx} />
          {onChangeType && (
            <Button onClick={onChangeType} disabled={disabled} sx={{ p: 0, minWidth: 0, fontSize: 12 }}>
              {t('budget.changeType')}
            </Button>
          )}
        </Box>
      )}
    </PropertyRow>
  );

  return (
    <Box
      sx={{ display: 'contents' }}
      onPointerDownCapture={() => { pressed.current = true; setFocusedField(null); }}
      onKeyDownCapture={(e) => { if (e.key === 'Tab') pressed.current = false; }}
      onKeyDown={(e) => { if (e.key === 'Escape') setFocusedField(null); }}
      onBlur={onPanelFocusOut}
    >
      <PropertyGroup>
        {typeRow}
        {dimUnlessLive(false, (
          <PropertyRow label={t('opex.fields.supplier')}>
            <Box sx={hideInnerLabelSx}>
              <SupplierSelect hideLabel label={t('opex.fields.supplier')} value={supplierId} onChange={(v) => onSupplierChange(v ?? '')} disabled={outOfReach} selectedOption={matching(references?.supplier, supplierId)} />
            </Box>
          </PropertyRow>
        ))}
        {placementRows}
        <PropertyRow label={t('opex.fields.account')} helperText={error('account')} required missing={missing('account')}>
          <Box sx={hideInnerLabelSx} {...{ [LINE_FIELD_ATTR]: 'account' }}>
            <AccountSelect hideLabel label={t('opex.fields.account')} nature={nature} value={accountId} onChange={(v) => onAccountChange(v ?? '')} companyId={payingCompanyId || undefined} disabled={disabled || !payingCompanyId} required disableClearable={keepsValue} selectedOption={matching(references?.account, accountId)} />
          </Box>
        </PropertyRow>
        <PropertyRow label={t('opex.fields.currency')} required>
          <Autocomplete<CurrencyOption, false, true, false>
            options={currencyOptions}
            disableClearable
            value={currencyValue ?? undefined}
            onChange={(_e, option) => onCurrencyChange(option?.code ?? currency)}
            getOptionLabel={currencyLabel}
            filterOptions={(listed, state) => filterCurrencyOptions(listed, state.inputValue)}
            isOptionEqualToValue={(option, value) => option.code === value.code}
            disabled={disabled}
            renderInput={(params) => (
              <TextField {...params} variant="standard" />
            )}
          />
        </PropertyRow>
        {analyticsAxes.isError && analyticsAxes.axes.length === 0 ? (
          <Typography sx={{ fontSize: 12, lineHeight: 1.35, color: 'kanap.text.tertiary', py: '5px' }}>
            {t('shared.dimensionsLoadFailed')}
          </Typography>
        ) : analyticsAxes.enabled.map((axis) => {
          const required = axisRequiredFor(axis, nature);
          const key = `dimension:${axis.id}`;
          return (
            <React.Fragment key={axis.id}>
              {dimUnlessLive(required, (
                <PropertyRow label={marked(analyticsAxes.label(axis), key)} helperText={error(key)} required={required} missing={missing(key)}>
                  {/* Found by the question asked before leaving a line lacking a required value. */}
                  <Box sx={hideInnerLabelSx} data-analytics-axis={axis.id} {...markFocus(key)}>
                    <AnalyticsCategorySelect
                      axisId={axis.id}
                      label={analyticsAxes.label(axis)}
                      hideLabel
                      lineType={nature}
                      value={analyticsValues[axis.id] ?? null}
                      onChange={(v) => onAnalyticsValueChange(axis.id, v)}
                      disabled={disabled || (draft && !required)}
                      // A held value on a required dimension can be replaced, not removed. A line without one stays editable.
                      disableClearable={keepsValue && required && !!analyticsValues[axis.id]}
                      selectedOption={matching(analyticsOptions?.[axis.id], analyticsValues[axis.id])}
                      newValueFor={newValueFor}
                    />
                  </Box>
                </PropertyRow>
              ))}
            </React.Fragment>
          );
        })}
        {dimUnlessLive(false, (
          <PropertyRow label={marked(t('opex.fields.runBuild'), 'run_build')}>
            <Box {...markFocus('run_build')}>
              <TextField
                select
                variant="standard"
                value={runBuild}
                onChange={(e) => onRunBuildChange(e.target.value as RunBuild | '')}
                SelectProps={{ displayEmpty: true, inputProps: { 'aria-label': t('opex.fields.runBuild') } }}
                sx={drawerSelectSx}
                disabled={outOfReach}
              >
                <MenuItem value="" sx={drawerMenuItemSx}>{t('common:selects.notSet')}</MenuItem>
                <MenuItem value="run" sx={drawerMenuItemSx}>{t('opex.runBuild.run')}</MenuItem>
                <MenuItem value="build" sx={drawerMenuItemSx}>{t('opex.runBuild.build')}</MenuItem>
              </TextField>
            </Box>
          </PropertyRow>
        ))}
      </PropertyGroup>

      <PropertyGroup>
        <PropertyRow label={t('opex.fields.effectiveStart')} required missing={missing('effective_start')}>
          <Box sx={hideInnerLabelSx} {...{ [LINE_FIELD_ATTR]: 'effective_start' }}>
            <DateEUField label="" valueYmd={effectiveStart || ''} onChangeYmd={onEffectiveStartChange} disabled={disabled} required />
          </Box>
        </PropertyRow>
        {mode === 'create' && onDisabledAtChange && (
          <PropertyRow label={t('opex.fields.endOfValidity')}>
            <Box sx={hideInnerLabelSx}>
              <DateEUField
                label=""
                valueYmd={isoToLocalDateInput(disabledAt)}
                onChangeYmd={(ymd) => onDisabledAtChange(localDateInputToEndOfDayIso(ymd))}
                disabled={disabled}
              />
            </Box>
          </PropertyRow>
        )}
      </PropertyGroup>

      {mode === 'create' && (onOwnerItChange || onOwnerBusinessChange) && (
        <PropertyGroup>
          <PropertyRow label={t('opex.metadata.itOwner')}>
            <Box sx={hideInnerLabelSx}>
              <UserSelect
                hideLabel
                label={t('opex.metadata.itOwner')}
                value={ownerItId || null}
                onChange={(v) => onOwnerItChange?.(v ?? '')}
                disabled={disabled}
                placeholder={t('opex.metadata.itOwnerMissing')}
                suggestedFirst={{ costCenterId: costCenterId || null }}
              />
            </Box>
          </PropertyRow>
          <PropertyRow label={t('opex.metadata.businessOwner')}>
            <Box sx={hideInnerLabelSx}>
              <UserSelect
                hideLabel
                label={t('opex.metadata.businessOwner')}
                value={ownerBusinessId || null}
                onChange={(v) => onOwnerBusinessChange?.(v ?? '')}
                disabled={disabled}
                placeholder={t('opex.metadata.businessOwnerMissing')}
                suggestedFirst={{ costCenterId: costCenterId || null }}
              />
            </Box>
          </PropertyRow>
        </PropertyGroup>
      )}

      {mode === 'edit' && onDisabledAtChange && onDisableNow && (
        <PropertyGroup>
          {dimUnlessLive(false, (
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, py: '5px' }}>
            <Typography sx={{ fontSize: 12, lineHeight: 1.3, color: 'kanap.text.tertiary' }}>{t('opex.fields.lifecycle')}</Typography>
            <StatusLifecycleField
              status={status}
              // The date handler derives and saves the status; a second write here would race it.
              onStatusChange={() => undefined}
              disabledAt={disabledAt}
              onDisabledAtChange={onDisabledAtChange}
              onDisableNow={onDisableNow}
              disabled={outOfReach}
              statusLabel={t('opex.status.enabled')}
              statusOffLabel={t('opex.status.disabled')}
              disabledAtLabel={t('opex.fields.endOfValidity')}
            />
          </Box>
          ))}
        </PropertyGroup>
      )}

      {mode === 'edit' && (
        <PropertyGroup>
          {dimUnlessLive(false, (
            <>
              <PropertyRow label={t('opex.fields.created')}>
                <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{formatShortInstantDate(createdAt, locale, { year: 'always', empty: '-' })}</Typography>
              </PropertyRow>
              <PropertyRow label={t('opex.fields.updated')}>
                <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>{formatShortInstantDate(updatedAt, locale, { year: 'always', empty: '-' })}</Typography>
              </PropertyRow>
            </>
          ))}
        </PropertyGroup>
      )}
    </Box>
  );
}
