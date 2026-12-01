import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import {
  Box,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessLimited } from '../../auth/dataAccess';
import { useFeatures } from '../../config/FeaturesContext';
import { useTenant } from '../../tenant/TenantContext';
import ForbiddenPage from '../ForbiddenPage';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { platformAiApi, PlatformAiConfigPayload } from '../../ai/platformAiApi';
import type { InstallationAiState } from '../../ai/aiApi';
import { useLocale } from '../../i18n/useLocale';
import { KanapDialog } from '../../components/design';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  SettingField,
  SettingsPage,
  SettingsSection,
  useSettingsAutosave,
  type ConnectionTest,
  type SettingsAutosave,
} from '../../components/settings';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { drawerMenuItemSx, selectPlaceholderSx } from '../../theme/formSx';
import { INCLUDED_MODEL_LOCATIONS } from '../../ai/includedModel';
import { useRegionName } from '../../ai/useRegionName';
import { isInstallationOperator } from './adminMenu';
import { AiLimitsSection, INSTALLATION_AI_QUERY_KEY, WebSearchKeyCard, useInstallationAi } from './AiInstallationBlocks';
import { useRequestedValue } from './useRequestedValue';

type Config = PlatformAiConfigPayload['config'];

/** The included model as the card edits it; the rates are saved apart, in the limits. */
type ConfigForm = {
  provider: string;
  model: string;
  api_key: string;
  endpoint_url: string;
  disclosure_name: string;
  disclosure_location: string;
};

const EMPTY_CONFIG_FORM: ConfigForm = {
  provider: '',
  model: '',
  api_key: '',
  endpoint_url: '',
  disclosure_name: '',
  disclosure_location: '',
};

const CONFIG_QUERY_KEY = ['platform-ai-config'] as const;
/** As the former Kad page drew its number fields. */
const NUMBER_FIELD_WIDTH = 240;

function buildConfigForm(data: Config): ConfigForm {
  if (!data) return EMPTY_CONFIG_FORM;
  return {
    provider: data.provider,
    model: data.model,
    api_key: '',
    endpoint_url: data.endpoint_url || '',
    disclosure_name: data.disclosure_name ?? '',
    disclosure_location: data.disclosure_location ?? '',
  };
}

function endpointHost(endpointUrl: string | null | undefined): string {
  const raw = endpointUrl?.trim() ?? '';
  if (!raw) return '';
  try {
    return new URL(raw).hostname.toLowerCase();
  } catch {
    return raw.toLowerCase();
  }
}

/**
 * True when the save switches the technical provider or the endpoint host (the server
 * keeps the stored endpoint when the field is left empty). Workspaces confirm the
 * provider again, so the name and location shown to them go with the same save.
 */
function technicalProviderChanges(form: ConfigForm, existing: Config): boolean {
  if (!existing) return false;
  const provider = form.provider || existing.provider;
  const endpoint = form.endpoint_url.trim() || existing.endpoint_url;
  return provider !== existing.provider || endpointHost(endpoint) !== endpointHost(existing.endpoint_url);
}

/**
 * True when saving changes what workspaces confirmed (provider, endpoint host, name or
 * location shown) while they had something to confirm. A new model keeps it.
 */
function disclosureChangeAsksAgain(form: ConfigForm, existing: Config): boolean {
  const previousName = existing?.disclosure_name?.trim() ?? '';
  const previousLocation = existing?.disclosure_location ?? '';
  if (!previousName || !previousLocation) return false;
  return technicalProviderChanges(form, existing)
    || form.disclosure_name.trim() !== previousName
    || form.disclosure_location !== previousLocation;
}

function buildConfigPayload(form: ConfigForm, existing: Config): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (form.provider !== (existing?.provider || '')) payload.provider = form.provider || null;
  if (form.model !== (existing?.model || '')) payload.model = form.model || null;
  if (form.api_key.trim()) payload.api_key = form.api_key.trim();
  if (form.endpoint_url !== (existing?.endpoint_url || '')) payload.endpoint_url = form.endpoint_url.trim() || null;

  // A new provider or endpoint host sends the shown name and location again: the
  // operator confirms them with the change.
  const technicalChange = technicalProviderChanges(form, existing);
  if (technicalChange || form.disclosure_name.trim() !== (existing?.disclosure_name ?? '')) {
    payload.disclosure_name = form.disclosure_name.trim();
  }
  if (technicalChange || form.disclosure_location !== (existing?.disclosure_location ?? '')) {
    payload.disclosure_location = form.disclosure_location;
  }
  return payload;
}

/**
 * The shown name or location this save would send empty. The server keeps neither
 * empty, and a new provider or endpoint host sends both again (buildConfigPayload).
 */
function missingDisclosure(form: ConfigForm, existing: Config): { name: boolean; location: boolean } {
  const payload = buildConfigPayload(form, existing);
  return { name: payload.disclosure_name === '', location: payload.disclosure_location === '' };
}

/** A whole number within its bounds, sent after a pause or when the field is left. */
function WholeNumberField({
  field,
  label,
  stored,
  bounds,
  disabled = false,
  hint,
  autosave,
  save,
}: {
  field: string;
  label: string;
  stored: number;
  bounds: { min: number; max: number };
  disabled?: boolean;
  hint?: string;
  autosave: SettingsAutosave;
  save: (value: number) => Promise<void>;
}) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const draft = useFieldDraft(String(stored));
  const requested = useRequestedValue(stored);
  const [invalid, setInvalid] = React.useState(false);
  const onChange = (text: string) => {
    draft.setDraft(text);
    const trimmed = text.trim();
    const valid = /^\d+$/.test(trimmed) && Number(trimmed) >= bounds.min && Number(trimmed) <= bounds.max;
    setInvalid(!valid);
    const value = Number(trimmed);
    autosave.type(field, !valid || value === requested.held() ? null : async () => {
      try {
        await requested.send(value, () => save(value));
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) draft.revert();
        throw failure;
      }
    });
  };
  const refusal = autosave.errorOf(field);
  const error = invalid
    ? t('aiAdmin.limits.outOfBounds', bounds)
    : refusal ? getApiErrorMessage(refusal, t, t('platformAi.messages.saveFailed')) : null;
  return (
    <SettingField label={label} hint={hint} error={error}>
      {({ readOnly, aria }) => (
        <TextField
          variant="standard"
          value={draft.draft}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          onFocus={draft.onFocus}
          onBlur={() => {
            draft.onBlur();
            autosave.commit();
          }}
          error={!!error}
          InputProps={{ readOnly }}
          inputProps={{ 'aria-label': label, inputMode: 'numeric', ...aria }}
          sx={{ width: NUMBER_FIELD_WIDTH }}
        />
      )}
    </SettingField>
  );
}

/** The row lines of the simple tables (AdminAiModelsPage), the same tokens in light and dark mode. */
const TABLE_SX = {
  '& td': { fontSize: 13, borderColor: 'kanap.border.soft' },
  '& th': { fontSize: 12, fontWeight: 500, color: 'kanap.text.tertiary', borderColor: 'kanap.border.default' },
} as const;

export default function AdminPlatformAiPage() {
  const { claims } = useAuth();
  const { isSingleTenant, refresh } = useFeatures();
  const { isPlatformHost } = useTenant();
  const dataAccessLimited = useDataAccessLimited();
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const queryClient = useQueryClient();
  const autosave = useSettingsAutosave();
  const regionName = useRegionName();

  const [configForm, setConfigForm] = React.useState<ConfigForm>(EMPTY_CONFIG_FORM);
  const [notice, setNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const [sessionTest, setSessionTest] = React.useState<ConnectionTest | null>(null);
  const [saveCount, setSaveCount] = React.useState(0);
  const [confirmDisclosureChange, setConfirmDisclosureChange] = React.useState(false);
  // Set when a save was stopped because the shown name or location is empty.
  const [disclosureChecked, setDisclosureChecked] = React.useState(false);

  const isPlatformAdmin = !!claims?.isPlatformAdmin;
  const operator = isInstallationOperator({ singleTenant: isSingleTenant, platformHost: isPlatformHost, claims, dataAccessLimited });

  const configQuery = useQuery({
    queryKey: CONFIG_QUERY_KEY,
    queryFn: () => platformAiApi.getConfig(),
    enabled: isPlatformAdmin,
  });
  const installationQuery = useInstallationAi(isPlatformAdmin && operator);
  const config = configQuery.data?.config ?? null;

  const dirty = !!configQuery.data && Object.keys(buildConfigPayload(configForm, config)).length > 0;
  // Something was changed on the card since it was filled.
  const editedRef = React.useRef(false);

  // The saved model fills the card, unless something is being changed on it: a rate saved
  // meanwhile keeps what is typed.
  React.useEffect(() => {
    if (!configQuery.data || editedRef.current) return;
    setConfigForm(buildConfigForm(configQuery.data.config));
  }, [configQuery.data?.config?.updated_at, !!configQuery.data]);

  const editForm = (patch: Partial<ConfigForm>) => {
    editedRef.current = true;
    setNotice(null);
    setSessionTest(null);
    setConfigForm((prev) => ({ ...prev, ...patch }));
  };

  // Replace was chosen on the key: the card can go back to the masked key.
  const [keyReplacing, setKeyReplacing] = React.useState(false);
  // Back to the saved model: the saved values, the masked key with Replace.
  const cancelConfig = () => {
    editedRef.current = false;
    setKeyReplacing(false);
    setNotice(null);
    setSessionTest(null);
    setDisclosureChecked(false);
    setConfigForm(buildConfigForm(config));
    setSaveCount((count) => count + 1);
  };
  const canCancelConfig = dirty || keyReplacing;

  const setConfig = (next: Config) => {
    queryClient.setQueryData<PlatformAiConfigPayload>(CONFIG_QUERY_KEY, (old) => (old ? { ...old, config: next } : old));
  };

  const saveConfigMutation = useMutation({
    mutationFn: async () => platformAiApi.updateConfig(buildConfigPayload(configForm, config)),
    onMutate: () => setNotice(null),
    onSuccess: async (result) => {
      setConfirmDisclosureChange(false);
      setDisclosureChecked(false);
      editedRef.current = false;
      setKeyReplacing(false);
      setConfig(result.config);
      setConfigForm(buildConfigForm(result.config));
      setSaveCount((count) => count + 1);
      setNotice({ tone: 'success', text: t('platformAi.messages.saved') });
      await queryClient.invalidateQueries({ queryKey: CONFIG_QUERY_KEY });
    },
    onError: (error: unknown) => {
      setConfirmDisclosureChange(false);
      setNotice({ tone: 'error', text: getApiErrorMessage(error, t, t('platformAi.messages.saveFailed')) });
    },
  });

  const disclosureGaps = configQuery.data ? missingDisclosure(configForm, config) : { name: false, location: false };

  const saveConfig = () => {
    if (disclosureGaps.name || disclosureGaps.location) {
      setDisclosureChecked(true);
      setNotice({ tone: 'error', text: t('platformAi.disclosure.missing') });
      return;
    }
    if (configQuery.data && disclosureChangeAsksAgain(configForm, config)) {
      setConfirmDisclosureChange(true);
      return;
    }
    saveConfigMutation.mutate();
  };

  const testConfigMutation = useMutation({
    mutationFn: async () => platformAiApi.testConfig({
      provider: configForm.provider || null,
      model: configForm.model || null,
      endpoint_url: configForm.endpoint_url.trim() || null,
      ...(configForm.api_key.trim() ? { api_key: configForm.api_key.trim() } : {}),
    }),
    onMutate: () => {
      setNotice(null);
      setSessionTest(null);
    },
    onSuccess: (result) => {
      const cause = [result.message, ...(result.validation_errors ?? [])].filter(Boolean).join(' ');
      setSessionTest({
        ok: result.ok,
        tested_at: new Date().toISOString(),
        ...(result.ok
          ? (result.latency_ms != null ? { detail: t('integrations.latency', { ms: result.latency_ms }) } : {})
          : { cause: cause || t('platformAi.messages.testFailed') }),
      });
    },
    onError: (error: unknown) => {
      setSessionTest({
        ok: false,
        tested_at: new Date().toISOString(),
        cause: getApiErrorMessage(error, t, t('platformAi.messages.testFailed')),
      });
    },
  });

  const saveRate = (field: 'rate_limit_tenant_per_minute' | 'rate_limit_user_per_hour') => async (value: number) => {
    const result = await platformAiApi.updateConfig({ [field]: value });
    setConfig(result.config);
  };
  const saveMonthlyLimit = async (value: number) => {
    const result = await platformAiApi.updateFreeMessageLimit(value);
    queryClient.setQueryData<PlatformAiConfigPayload>(CONFIG_QUERY_KEY, (old) => (
      old ? { ...old, free_monthly_message_limit: result.free_monthly_message_limit } : old
    ));
  };

  const afterInstallationSave = async (state: InstallationAiState) => {
    queryClient.setQueryData(INSTALLATION_AI_QUERY_KEY, state);
    await refresh();
  };
  const afterLimitSave = (state: InstallationAiState) => {
    queryClient.setQueryData(INSTALLATION_AI_QUERY_KEY, state);
  };

  if (!isPlatformAdmin) {
    return <ForbiddenPage />;
  }

  const nameLabel = t('platformAi.fields.disclosureName');
  const locationLabel = t('platformAi.fields.disclosureLocation');
  // The rates belong to the saved model: the route refuses them before it exists.
  const ratesHint = config ? undefined : t('platformAi.limits.needsModel');
  const installation = installationQuery.data;

  return (
    <>
      <SettingsPage
        title={t('platformAi.title')}
        status={autosave.status}
        history={<SettingsHistoryButton pageId="platform.platform-ai" />}
        loading={configQuery.isLoading}
        error={configQuery.isError ? getApiErrorMessage(configQuery.error, t, t('platformAi.messages.loadFailed')) : undefined}
      >
        {configQuery.data ? (
          <>
            {autosave.error ? (
              <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>
                {autosaveErrorMessage(autosave.error, t, t('platformAi.messages.saveFailed'))}
              </Typography>
            ) : null}

            <Box sx={{ mt: 3 }}>
              <ConnectionCard
                title={t('platformAi.cards.provider')}
                configured={!!config}
                dirty={dirty}
                sessionTest={sessionTest}
                testing={testConfigMutation.isPending}
                saving={saveConfigMutation.isPending}
                onTest={() => testConfigMutation.mutate()}
                onSave={saveConfig}
                onCancel={canCancelConfig ? cancelConfig : undefined}
                notice={notice ? <ConnectionNotice tone={notice.tone}>{notice.text}</ConnectionNotice> : undefined}
              >
                <SettingField label={t('platformAi.fields.provider')}>
                  {({ aria }) => (
                    <Select
                      variant="standard"
                      fullWidth
                      value={configForm.provider}
                      SelectDisplayProps={{ 'aria-label': t('platformAi.fields.provider'), ...aria } as React.HTMLAttributes<HTMLDivElement>}
                      onChange={(event) => editForm({ provider: String(event.target.value) })}
                      sx={{ maxWidth: 480 }}
                    >
                      {configQuery.data.available_providers.map((provider) => (
                        <MenuItem key={provider.id} value={provider.id} sx={drawerMenuItemSx}>{provider.label}</MenuItem>
                      ))}
                    </Select>
                  )}
                </SettingField>
                <SettingField label={t('platformAi.fields.model')}>
                  {({ aria }) => (
                    <TextField
                      variant="standard"
                      fullWidth
                      value={configForm.model}
                      onChange={(event) => editForm({ model: event.target.value })}
                      inputProps={{ 'aria-label': t('platformAi.fields.model'), ...aria }}
                      sx={{ maxWidth: 480 }}
                    />
                  )}
                </SettingField>
                <ConnectionSecretField
                  key={saveCount}
                  label={t('platformAi.fields.apiKey')}
                  stored={!!config?.has_api_key}
                  value={configForm.api_key}
                  onChange={(value) => editForm({ api_key: value })}
                  onReplace={() => setKeyReplacing(true)}
                  onCancel={canCancelConfig ? cancelConfig : undefined}
                  placeholder={t('platformAi.placeholders.enterKey')}
                />
                <SettingField label={t('platformAi.fields.endpointUrl')}>
                  {({ aria }) => (
                    <TextField
                      variant="standard"
                      fullWidth
                      value={configForm.endpoint_url}
                      onChange={(event) => editForm({ endpoint_url: event.target.value })}
                      inputProps={{ 'aria-label': t('platformAi.fields.endpointUrl'), ...aria }}
                      sx={{ maxWidth: 480 }}
                    />
                  )}
                </SettingField>
                <SettingField label={nameLabel} hint={t('platformAi.disclosure.hint')}>
                  {() => (
                    <TextField
                      variant="standard"
                      fullWidth
                      value={configForm.disclosure_name}
                      error={disclosureChecked && disclosureGaps.name}
                      inputProps={{ maxLength: 80, 'aria-label': nameLabel }}
                      placeholder={t('platformAi.disclosure.namePlaceholder')}
                      onChange={(event) => editForm({ disclosure_name: event.target.value })}
                      sx={{ maxWidth: 480 }}
                    />
                  )}
                </SettingField>
                <SettingField label={locationLabel}>
                  {() => (
                    <Select
                      variant="standard"
                      fullWidth
                      displayEmpty
                      value={configForm.disclosure_location}
                      error={disclosureChecked && disclosureGaps.location}
                      renderValue={(value) => (value
                        ? regionName(String(value))
                        : <Box component="span" sx={selectPlaceholderSx}>{t('platformAi.disclosure.locationPlaceholder')}</Box>)}
                      SelectDisplayProps={{ 'aria-label': locationLabel } as React.HTMLAttributes<HTMLDivElement>}
                      onChange={(event) => editForm({ disclosure_location: String(event.target.value) })}
                      sx={{ maxWidth: 480 }}
                    >
                      {INCLUDED_MODEL_LOCATIONS.map((code) => (
                        <MenuItem key={code} value={code} sx={drawerMenuItemSx}>{regionName(code)}</MenuItem>
                      ))}
                      {configForm.disclosure_location && !(INCLUDED_MODEL_LOCATIONS as readonly string[]).includes(configForm.disclosure_location) ? (
                        <MenuItem value={configForm.disclosure_location} sx={drawerMenuItemSx}>{regionName(configForm.disclosure_location)}</MenuItem>
                      ) : null}
                    </Select>
                  )}
                </SettingField>
              </ConnectionCard>
            </Box>

            <SettingsSection variant="flat" title={t('platformAi.cards.includedLimits')}>
              <WholeNumberField
                key={`tenant-${config?.id ?? 'none'}`}
                field="rate_limit_tenant_per_minute"
                label={t('platformAi.fields.tenantRateLimit')}
                stored={config?.rate_limit_tenant_per_minute ?? 30}
                bounds={configQuery.data.limit_bounds.rate_limit_tenant_per_minute}
                disabled={!config}
                hint={ratesHint}
                autosave={autosave}
                save={saveRate('rate_limit_tenant_per_minute')}
              />
              <WholeNumberField
                key={`user-${config?.id ?? 'none'}`}
                field="rate_limit_user_per_hour"
                label={t('platformAi.fields.userRateLimit')}
                stored={config?.rate_limit_user_per_hour ?? 60}
                bounds={configQuery.data.limit_bounds.rate_limit_user_per_hour}
                disabled={!config}
                hint={ratesHint}
                autosave={autosave}
                save={saveRate('rate_limit_user_per_hour')}
              />
              <WholeNumberField
                field="free_monthly_message_limit"
                label={t('platformAi.planLimits.monthlyLimit')}
                hint={t('platformAi.planLimits.hint')}
                stored={configQuery.data.free_monthly_message_limit}
                bounds={configQuery.data.limit_bounds.monthly_message_limit}
                autosave={autosave}
                save={saveMonthlyLimit}
              />
            </SettingsSection>

            {installation ? (
              <>
                <Box sx={{ mt: 3 }}>
                  <WebSearchKeyCard state={installation} onSaved={afterInstallationSave} />
                </Box>
                <AiLimitsSection state={installation} autosave={autosave} onSaved={afterLimitSave} />
              </>
            ) : null}

            <SettingsSection variant="flat" title={t('platformAi.cards.usage')}>
              {configQuery.data.usage.length === 0 ? (
                <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('platformAi.usage.empty')}</Typography>
              ) : (
                <Table size="small" sx={TABLE_SX}>
                  <TableHead>
                    <TableRow>
                      <TableCell>{t('platformAi.usage.tenant')}</TableCell>
                      <TableCell align="right">{t('platformAi.usage.used')}</TableCell>
                      <TableCell align="right">{t('platformAi.usage.limit')}</TableCell>
                      <TableCell align="right">{t('platformAi.usage.percent')}</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {configQuery.data.usage.map((item) => {
                      const percent = item.limit && item.limit > 0
                        ? Math.min(100, Math.round((item.used / item.limit) * 100))
                        : 0;
                      return (
                        <TableRow key={item.tenant_id}>
                          <TableCell>{item.tenant_name}</TableCell>
                          <TableCell align="right">{item.used.toLocaleString(locale)}</TableCell>
                          <TableCell align="right">{(item.limit ?? 0).toLocaleString(locale)}</TableCell>
                          <TableCell align="right" sx={{ minWidth: 180 }}>
                            <Stack spacing={0.5} alignItems="stretch">
                              <Typography sx={{ fontSize: 13 }}>{percent}%</Typography>
                              <LinearProgress
                                variant="determinate"
                                value={percent}
                                color={percent >= 90 ? 'error' : percent >= 75 ? 'warning' : 'success'}
                              />
                            </Stack>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </SettingsSection>
          </>
        ) : null}
      </SettingsPage>

      <KanapDialog
        open={confirmDisclosureChange}
        title={t('platformAi.disclosure.confirmTitle')}
        onClose={() => setConfirmDisclosureChange(false)}
        onSave={() => saveConfigMutation.mutate()}
        saveLabel={t('platformAi.disclosure.confirmSave')}
        saveLoading={saveConfigMutation.isPending}
      >
        <Stack spacing={1.5}>
          <Typography variant="body2">{t('platformAi.disclosure.confirmBody')}</Typography>
          <Typography variant="body2">
            {t('platformAi.disclosure.confirmShown', {
              name: configForm.disclosure_name.trim(),
              place: regionName(configForm.disclosure_location),
            })}
          </Typography>
        </Stack>
      </KanapDialog>
    </>
  );
}
