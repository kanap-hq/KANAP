import useApplicationClassificationCatalog from '../../../hooks/useApplicationClassificationCatalog';
import React from 'react';
import {
  Alert,
  Box,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { classificationText } from '../../../utils/applicationClassification';
import { useLookupHydration } from '../../../hooks/useLookupPicker';
import { formatUserOption, USERS_LOOKUP_ENDPOINT, type UserOption } from '../../../components/fields/userLookup';
import BusinessProcessSelect from '../../../components/fields/BusinessProcessSelect';
import EnumAutocomplete from '../../../components/fields/EnumAutocomplete';
import TeamMemberMultiSelect from '../../../components/fields/TeamMemberMultiSelect';
import { PropertyGroup, PropertyRow } from '../../../components/design';
import { useAuth } from '../../../auth/AuthContext';
import MultiChoiceField from '../../../components/fields/MultiChoiceField';
import InterfaceCompaniesField from './InterfaceCompaniesField';
import { companyLabels, servedApart } from '../components/servedCompanies';
import type { CountryOption } from '../../../constants/isoOptions';
import { filterCountryOptions, useCountryOptions } from '../../../i18n/countries';
import { useFieldDraft } from '../../../hooks/useFieldDraft';
import useItOpsEnumOptions from '../../../hooks/useItOpsEnumOptions';
import { drawerFieldValueSx } from '../../../theme/formSx';
import { getApiErrorMessage, isDuplicateError } from '../../../utils/apiErrorMessage';
import { catalogOptionLabel, offeredCatalogOptions } from '../../../utils/catalogOffered';
import { formatShortInstantDate } from '../../../lib/dateFormat';
import { useLocale } from '../../../i18n/useLocale';
import type {
  InterfaceDataResidency,
  InterfaceDetail,
  InterfaceOwner,
} from '../components/interface-workspace/types';


type TeamMemberValue = {
  user_id: string;
  user_display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
};

/** The refusals of the texts of the panel, by field. */
export type InterfaceTextRefusals = Partial<Record<'interface_id' | 'pii_description', string>>;

type Props = {
  canManage: boolean;
  data: InterfaceDetail | null;
  isCreate: boolean;
  /** What the interface refused of its draft, by field: said under the texts it holds. */
  refusals?: InterfaceTextRefusals;
  onPatch: (patch: Partial<InterfaceDetail>) => Promise<void>;
  onReplaceCompanies: (companyIds: string[]) => Promise<void>;
  onReplaceDataResidency: (codes: string[]) => Promise<void>;
  onReplaceOwners: (ownerType: 'business' | 'it', userIds: string[]) => Promise<void>;
};

function ReadOnlyValue({ children }: { children: React.ReactNode }) {
  return (
    <Typography sx={{ fontSize: 13, color: 'kanap.text.primary', minHeight: 26, display: 'flex', alignItems: 'center' }}>
      {children}
    </Typography>
  );
}

export default function InterfacePropertyPanel({
  canManage,
  data,
  isCreate,
  refusals,
  onPatch,
  onReplaceCompanies,
  onReplaceDataResidency,
  onReplaceOwners,
}: Props) {
  const { data: classificationCatalog } = useApplicationClassificationCatalog();
  const { t } = useTranslation(['it', 'common']);
  const locale = useLocale();
  const { byField } = useItOpsEnumOptions();
  const [panelError, setPanelError] = React.useState<string | null>(null);
  const code = useFieldDraft(data?.interface_id || '', undefined, !!refusals?.interface_id);
  const piiDescription = useFieldDraft(data?.pii_description || '', undefined, !!refusals?.pii_description);
  const owners = (data?.owners || []) as InterfaceOwner[];
  const residency = (data?.data_residency || []) as InterfaceDataResidency[];
  const disabled = !canManage;
  const { hasLevel } = useAuth();
  const served = servedApart(data?.served_companies, data?.effective_companies);

  // The owners' names, read by id (no people list): the names already read are kept, so adding or
  // removing an owner reads only the new one and the others never flash.
  const ownerIds = React.useMemo(() => owners.map((owner) => owner.user_id).filter(Boolean), [owners]);
  const knownOwnersRef = React.useRef(new Map<string, UserOption>());
  const ownerHydration = useLookupHydration<UserOption>({
    endpoint: USERS_LOOKUP_ENDPOINT,
    ids: ownerIds,
    known: knownOwnersRef.current,
    enabled: !isCreate,
  });
  for (const user of ownerHydration.items) knownOwnersRef.current.set(user.id, user);
  const unavailableOwners = ownerHydration.unavailable;

  const runPersist = React.useCallback(async (action: () => Promise<void>) => {
    setPanelError(null);
    try {
      await action();
    } catch (panelSaveError: any) {
      setPanelError(isDuplicateError(panelSaveError)
        ? t('it:messages.interfaceCodeTaken')
        : getApiErrorMessage(panelSaveError, t, t('messages.saveInterfaceFailed')));
    }
  }, [t]);

  const userById = knownOwnersRef.current;

  const enrichOwners = (ownerType: 'business' | 'it'): TeamMemberValue[] => {
    return owners
      .filter((owner) => owner.owner_type === ownerType)
      .map((owner) => {
        const user = userById.get(owner.user_id);
        const firstName = user?.first_name || '';
        const lastName = user?.last_name || '';
        // The name, or the email the lookup returns when the name is shared or missing.
        const displayName = formatUserOption(user);
        return {
          user_id: owner.user_id,
          // '…' while the name loads, never the raw id; a person no longer readable says so.
          user_display_name: displayName || (unavailableOwners.has(owner.user_id) ? t('common:selects.valueUnavailable') : '…'),
          first_name: firstName || undefined,
          last_name: lastName || undefined,
          email: user?.email ?? undefined,
        };
      });
  };

  // Rule P7: each list offers the values still offered, plus the one the interface holds.
  const dataClassOptions = React.useMemo(
    () => offeredCatalogOptions(classificationCatalog?.dataClasses, data?.data_class).map((item) => ({ label: catalogOptionLabel(item, t), value: item.code })),
    [classificationCatalog?.dataClasses, data?.data_class, t],
  );

  const interfaceTypeOptions = [{ value: '', label: classificationText('Not set') }, ...offeredCatalogOptions(byField.interfaceType, data?.interface_type).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) }))];

  const dataCategoryOptions = [{ value: '', label: classificationText('Not set') }, ...offeredCatalogOptions(byField.interfaceDataCategory, data?.data_category).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) }))];

  const lifecycleOptions = React.useMemo(
    () => offeredCatalogOptions(byField.lifecycleStatus, data?.lifecycle).map((item) => ({
      label: catalogOptionLabel(item, t),
      value: item.code,
    })),
    [byField.lifecycleStatus, data?.lifecycle, t],
  );

  const criticalityOptions = [{ value: '', label: classificationText('Not set') }, ...offeredCatalogOptions(classificationCatalog?.businessCriticalityLevels, data?.criticality).map((item) => ({ value: item.code, label: catalogOptionLabel(item, t) }))];

  const residencyCodes = React.useMemo(
    () => residency.map((item) => String(item.country_iso || '').toUpperCase()).filter((item) => item.length === 2),
    [residency],
  );

  const countryOptions = useCountryOptions();
  const residencyOptions = React.useMemo<CountryOption[]>(() => {
    const extras = residencyCodes
      .filter((code) => !countryOptions.some((option) => option.code === code))
      .map((code) => ({ code, name: t('it:workspace.location.fields.unknownCountry', { code }) }));
    return [...countryOptions, ...extras];
  }, [countryOptions, residencyCodes]);

  return (
    <>
      {!!panelError && (
        <PropertyGroup>
          <Alert severity="error">{panelError}</Alert>
        </PropertyGroup>
      )}

      <PropertyGroup>
        {!isCreate && (
          <PropertyRow label={t('it:workspace.interface.fields.reference')}>
            <ReadOnlyValue>{data?.interface_reference || t('it:workspace.interface.fields.assignedOnCreate')}</ReadOnlyValue>
          </PropertyRow>
        )}
        <PropertyRow label={t('it:workspace.interface.fields.interfaceCode')}>
          <TextField
            fullWidth
            value={code.draft}
            onChange={(event) => {
              const nextValue = event.target.value;
              code.setDraft(nextValue);
              if (isCreate) {
                void onPatch({ interface_id: nextValue });
              }
            }}
            onFocus={code.onFocus}
            onBlur={() => {
              code.onBlur();
              if (!disabled && !isCreate && code.draft !== (data?.interface_id || '')) {
                void runPersist(() => onPatch({ interface_id: code.draft }));
              }
            }}
            variant="standard"
            sx={drawerFieldValueSx}
            placeholder={t('it:workspace.interface.fields.interfaceCodePlaceholder')}
            disabled={disabled}
            error={!!refusals?.interface_id}
            helperText={refusals?.interface_id}
          />
        </PropertyRow>
        {!isCreate && (
          <PropertyRow label={t('it:workspace.interface.fields.companies')}
            hint={served.length ? t('it:workspace.interface.fields.companiesServed', { names: companyLabels(t, served, data?.group_company_ids).join(', ') }) : undefined}>
            <InterfaceCompaniesField
              data={data}
              canManage={canManage}
              onReplace={(companyIds) => { void runPersist(() => onReplaceCompanies(companyIds)); }}
            />
          </PropertyRow>
        )}
        <PropertyRow label={t('it:workspace.interface.fields.businessProcess')}>
          {hasLevel('business_processes', 'reader') ? (
            <BusinessProcessSelect
              value={data?.business_process_id || null}
              onChange={(value) => {
                void runPersist(() => onPatch({ business_process_id: value || null }));
              }}
              disabled={disabled}
              hideLabel
              label={t('it:workspace.interface.fields.businessProcess')}
              textFieldSx={drawerFieldValueSx}
              placeholder={t('it:workspace.interface.fields.selectProcess')}
            />
          ) : (
            <ReadOnlyValue>{t(data?.business_process_hidden ? 'common:selects.valueUnavailable' : 'common:selects.notSet')}</ReadOnlyValue>
          )}
        </PropertyRow>
        <PropertyRow label={t('it:common.lifecycle')}>
          <EnumAutocomplete
            label={t('it:common.lifecycle')}
            value={data?.lifecycle || 'active'}
            onChange={(value) => {
              void runPersist(() => onPatch({ lifecycle: value }));
            }}
            options={lifecycleOptions}
            size="small"
            hideLabel
            textFieldSx={drawerFieldValueSx}
            disabled={disabled}
          />
        </PropertyRow>
        {!isCreate && (
          <>
            <PropertyRow label={t('it:workspace.interface.fields.created')}>
              <ReadOnlyValue>{formatShortInstantDate(data?.created_at, locale, { empty: classificationText('Not set') })}</ReadOnlyValue>
            </PropertyRow>
            <PropertyRow label={t('it:workspace.interface.fields.updated')}>
              <ReadOnlyValue>{formatShortInstantDate(data?.updated_at, locale, { empty: classificationText('Not set') })}</ReadOnlyValue>
            </PropertyRow>
          </>
        )}
      </PropertyGroup>

      {!isCreate && (
        <PropertyGroup>
          <PropertyRow label={t('it:workspace.interface.fields.businessOwners')}>
            <TeamMemberMultiSelect
              label={t('it:workspace.interface.fields.businessOwners')}
              value={enrichOwners('business')}
              onChange={async (userIds) => runPersist(() => onReplaceOwners('business', userIds))}
              disabled={!canManage}
              hideLabel
              textFieldSx={drawerFieldValueSx}
            />
          </PropertyRow>
          <PropertyRow label={t('it:workspace.interface.fields.itOwners')}>
            <TeamMemberMultiSelect
              label={t('it:workspace.interface.fields.itOwners')}
              value={enrichOwners('it')}
              onChange={async (userIds) => runPersist(() => onReplaceOwners('it', userIds))}
              disabled={!canManage}
              hideLabel
              textFieldSx={drawerFieldValueSx}
            />
          </PropertyRow>
        </PropertyGroup>
      )}

      <PropertyGroup>
        <PropertyRow label={t('it:workspace.interface.fields.interfaceType')}>
          <EnumAutocomplete
            label={t('it:workspace.interface.fields.interfaceType')}
            value={data?.interface_type || ''}
            onChange={(value) => {
              void runPersist(() => onPatch({ interface_type: value || null }));
            }}
            options={interfaceTypeOptions}
            size="small"
            hideLabel
            textFieldSx={drawerFieldValueSx}
            disabled={disabled}
          />
        </PropertyRow>
        <PropertyRow label={t('it:workspace.interface.fields.dataCategory')}>
          <EnumAutocomplete
            label={t('it:workspace.interface.fields.dataCategory')}
            value={data?.data_category || ''}
            onChange={(value) => {
              void runPersist(() => onPatch({ data_category: value || null }));
            }}
            options={dataCategoryOptions}
            size="small"
            hideLabel
            textFieldSx={drawerFieldValueSx}
            disabled={disabled}
          />
        </PropertyRow>
        <PropertyRow label={t('it:workspace.connection.compliance.criticality')}>
          <EnumAutocomplete
            label={t('it:workspace.connection.compliance.criticality')}
            value={data?.criticality || ''}
            onChange={(value) => {
              void runPersist(() => onPatch({ criticality: value as InterfaceDetail['criticality'] }));
            }}
            options={criticalityOptions}
            size="small"
            hideLabel
            textFieldSx={drawerFieldValueSx}
            disabled={disabled}
          />
        </PropertyRow>
        <PropertyRow label={t('it:workspace.connection.compliance.dataClass')}>
          <EnumAutocomplete
            label={t('it:workspace.connection.compliance.dataClass')}
            value={data?.data_class || ''}
            onChange={(value) => {
              void runPersist(() => onPatch({ data_class: value }));
            }}
            options={dataClassOptions}
            size="small"
            hideLabel
            textFieldSx={drawerFieldValueSx}
            disabled={disabled}
          />
        </PropertyRow>
        <PropertyRow label={t('it:workspace.connection.compliance.containsPii')}>
          <Box sx={{ minHeight: 26, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Switch
              size="small"
              checked={!!data?.contains_pii}
              onChange={(event) => {
                void runPersist(() => onPatch({ contains_pii: event.target.checked }));
              }}
              disabled={disabled}
            />
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
              {data?.contains_pii ? t('it:enums.yesNo.yes') : t('it:enums.yesNo.no')}
            </Typography>
          </Box>
        </PropertyRow>
        {data?.contains_pii && (
          <PropertyRow label={t('it:workspace.interface.fields.piiDescription')}>
            <TextField
              fullWidth
              value={piiDescription.draft}
              onChange={(event) => {
                const next = event.target.value;
                piiDescription.setDraft(next);
                if (isCreate) {
                  void onPatch({ pii_description: next });
                }
              }}
              onFocus={piiDescription.onFocus}
              onBlur={() => {
                piiDescription.onBlur();
                if (!disabled && !isCreate && piiDescription.draft !== (data?.pii_description || '')) {
                  void runPersist(() => onPatch({ pii_description: piiDescription.draft || null }));
                }
              }}
              variant="standard"
              sx={drawerFieldValueSx}
              placeholder={t('it:workspace.interface.fields.piiPlaceholder')}
              disabled={disabled}
              error={!!refusals?.pii_description}
              helperText={refusals?.pii_description}
              multiline
              minRows={2}
            />
          </PropertyRow>
        )}
        <PropertyRow label={t('it:workspace.interface.fields.dataResidency')}>
          <MultiChoiceField<CountryOption>
            size="small"
            options={residencyOptions}
            value={residencyOptions.filter((option) => residencyCodes.includes(option.code))}
            onChange={(value) => {
              void runPersist(() => onReplaceDataResidency(value.map((item) => item.code)));
            }}
            getOptionLabel={(option) => `${option.name} (${option.code})`}
            getOptionKey={(option) => option.code}
            filterOptions={filterCountryOptions}
            isOptionEqualToValue={(option, value) => option.code === value.code}
            sx={drawerFieldValueSx}
            placeholder={t('it:workspace.interface.fields.addCountries')}
            disabled={disabled}
          />
        </PropertyRow>
      </PropertyGroup>
    </>
  );
}
