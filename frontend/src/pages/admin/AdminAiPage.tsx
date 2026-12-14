import TextTooltip from '../../components/workspace/TextTooltip';
import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Box,
  Button,
  FormControlLabel,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Switch,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import KeyOffOutlinedIcon from '@mui/icons-material/KeyOffOutlined';
import LinkOffOutlinedIcon from '@mui/icons-material/LinkOffOutlined';
import { useTranslation } from 'react-i18next';
import { useTheme } from '@mui/material/styles';
import { useFeatures } from '../../config/FeaturesContext';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessLimited } from '../../auth/dataAccess';
import { useTenant } from '../../tenant/TenantContext';
import { useLocale } from '../../i18n/useLocale';
import {
  aiAdminApi,
  aiKeysApi,
  aiModelConfigsApi,
  type AiSettingsPayload,
  type InstallationAiState,
} from '../../ai/aiApi';
import { PropertyRow, StatusDot } from '../../components/design';
import InfoHint from '../../components/workspace/InfoHint';
import { SettingField, SettingsPage, SettingsSection, useSettingsAutosave } from '../../components/settings';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { autosaveErrorMessage, isTransientSaveFailure } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { drawerMenuItemSx, drawerSelectSx } from '../../theme/formSx';
import { AiApiKeyRecord } from '../../ai/aiTypes';
import { clientDisplayName } from '../oauth/clientName';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { getDotColor } from '../../utils/statusColors';
import { AGENT_NAME, PRODUCT_NAME } from '../../config/product';
import {
  BUILTIN_PROVIDER_CHANGED,
  BUILTIN_PROVIDER_CONFIRMATION_REQUIRED,
  identityOf,
  includedModelError,
  type IncludedModelIdentity,
} from '../../ai/includedModel';
import { IncludedModelDialog, IncludedModelStatus, WithdrawIncludedModelDialog } from './IncludedModelConfirmation';
import { useKanapDialogs } from '../../components/design/KanapDialogProvider';
import McpJournalSection from './McpJournalSection';
import { CopyValue, McpKeyDialog, mcpEndpointUrl } from '../../ai/components/McpKeyDialog';
import { isInstallationOperator } from './adminMenu';
import { AiLimitsSection, INSTALLATION_AI_QUERY_KEY, WebSearchKeyCard, useInstallationAi } from './AiInstallationBlocks';
import { useRequestedValue } from './useRequestedValue';

type Settings = AiSettingsPayload['settings'];

/** The fields chosen at once (a switch, the model): what is on screen until the server answers. */
type ChoiceField = 'chat_enabled' | 'mcp_enabled' | 'web_search_enabled' | 'chat_model_config_id';
type Choices = Partial<Record<ChoiceField, boolean | string | null>>;

const SETTINGS_QUERY_KEY = ['admin-ai-settings'] as const;

/** As the switches of an agent's Settings tab (AgentWorkspacePage, `featureSwitchRowSx`). */
const SWITCH_ROW_SX = { m: 0, gap: 0.75, '& .MuiFormControlLabel-label': { fontSize: 13 } } as const;
/** As the former page drew its number fields. */
const NUMBER_FIELD_WIDTH = 240;
/** As the former page drew the server address and the label column of the keys. */
const ENDPOINT_MAX_WIDTH = 560;
/** A long key label stops at the column width; the full label shows on hover. */
const KEY_LABEL_CELL_SX = { maxWidth: 240, overflow: 'hidden', textOverflow: 'ellipsis' } as const;
const ERROR_LINE_SX = { fontSize: 12, color: 'kanap.danger', mt: 0.5 } as const;

function getBuiltinUsageRatio(usage?: { count: number; limit: number } | null): number {
  if (!usage || usage.limit <= 0) return 0;
  return Math.min(1, usage.count / usage.limit);
}

/** A number of days: empty for none, else a whole number within the bounds the server checks. */
function parseDays(text: string, bounds: { min: number; max: number }): { ok: true; value: number | null } | { ok: false } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };
  const value = Number(trimmed);
  if (!/^\d+$/.test(trimmed) || value < bounds.min || value > bounds.max) return { ok: false };
  return { ok: true, value };
}

/** A switch left of its label, its refusal under it. */
function FeatureSwitch({
  label,
  checked,
  disabled,
  unavailableHint,
  error,
  onChange,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  unavailableHint?: string | null;
  error?: string | null;
  onChange: (checked: boolean) => void;
}) {
  const errorId = React.useId();
  return (
    <Box sx={{ mb: 1 }}>
      <Stack direction="row" alignItems="center" spacing={0.5}>
        <FormControlLabel
          sx={SWITCH_ROW_SX}
          control={(
            <Switch
              size="small"
              checked={checked}
              disabled={disabled}
              onChange={(event) => onChange(event.target.checked)}
              inputProps={error ? { 'aria-describedby': errorId, 'aria-invalid': true } : undefined}
            />
          )}
          label={label}
        />
        {unavailableHint ? <InfoHint text={unavailableHint} /> : null}
      </Stack>
      {error ? <Typography id={errorId} sx={ERROR_LINE_SX}>{error}</Typography> : null}
    </Box>
  );
}

/** A number of days typed, sent after a pause or when the field is left. */
function DaysField({
  field,
  label,
  accessibleName,
  stored,
  placeholder,
  bounds,
  autosave,
  save,
}: {
  field: 'conversation_retention_days' | 'mcp_key_max_lifetime_days';
  label: string;
  /** The control's name when the label alone leans on the section title. */
  accessibleName?: string;
  stored: number | null;
  /** What an empty field means. */
  placeholder: string;
  bounds: { min: number; max: number };
  autosave: ReturnType<typeof useSettingsAutosave>;
  save: (field: string, value: number | null) => Promise<void>;
}) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const draft = useFieldDraft(stored == null ? '' : String(stored));
  const requested = useRequestedValue(stored);
  const [invalid, setInvalid] = useState(false);
  const onChange = (text: string) => {
    draft.setDraft(text);
    const parsed = parseDays(text, bounds);
    setInvalid(!parsed.ok);
    const value = parsed.ok ? parsed.value : null;
    autosave.type(field, !parsed.ok || value === requested.held() ? null : async () => {
      try {
        await requested.send(value, () => save(field, value));
      } catch (failure) {
        // Refused: the stored value shows again, unless something was typed since.
        if (!isTransientSaveFailure(failure)) draft.revert();
        throw failure;
      }
    });
  };
  const refusal = autosave.errorOf(field);
  const error = invalid
    ? t('aiAdmin.limits.outOfBounds', bounds)
    : refusal ? getApiErrorMessage(refusal, t, t('aiAdmin.messages.saveFailed')) : null;
  return (
    <SettingField label={label} error={error}>
      {({ readOnly, aria }) => (
        <TextField
          variant="standard"
          value={draft.draft}
          placeholder={placeholder}
          onChange={(event) => onChange(event.target.value)}
          onFocus={draft.onFocus}
          onBlur={() => {
            draft.onBlur();
            autosave.commit();
          }}
          error={!!error}
          InputProps={{ readOnly }}
          inputProps={{ 'aria-label': accessibleName ?? label, inputMode: 'numeric', ...aria }}
          sx={{ width: NUMBER_FIELD_WIDTH }}
        />
      )}
    </SettingField>
  );
}

export default function AdminAiPage() {
  const { config, isSingleTenant, refresh } = useFeatures();
  const { hasLevel, claims } = useAuth();
  const { isPlatformHost } = useTenant();
  const dataAccessLimited = useDataAccessLimited();
  const queryClient = useQueryClient();
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const { mode } = useTheme().palette;
  const dialogs = useKanapDialogs();
  const autosave = useSettingsAutosave();

  const canEdit = hasLevel('ai_settings', 'admin');
  // The installation's web search key and limits: on site, for its operator only. In the cloud
  // they are set on the platform host.
  const operator = isSingleTenant && isInstallationOperator({
    singleTenant: isSingleTenant,
    platformHost: isPlatformHost,
    claims,
    dataAccessLimited,
  });

  const [chosen, setChosen] = useState<Choices>({});
  const [createKeyDialog, setCreateKeyDialog] = useState(false);
  const [keyActionError, setKeyActionError] = useState<string | null>(null);
  // Confirmation of the included model: alone, or with turning the assistant on.
  const [includedDialog, setIncludedDialog] = useState<{
    identity: IncludedModelIdentity;
    payload: Record<string, unknown>;
    activating: boolean;
  } | null>(null);
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [includedError, setIncludedError] = useState<string | null>(null);
  // The server asked for the included model's confirmation on turning the assistant on: that save
  // wrote nothing, so the header does not say "Saved". The next change of the page clears it.
  const [nothingSaved, setNothingSaved] = useState(false);
  React.useEffect(() => {
    if (autosave.status !== 'saving' && autosave.status !== 'saved') setNothingSaved(false);
  }, [autosave.status]);
  const pageStatus = nothingSaved && autosave.status === 'saved' ? 'idle' : autosave.status;

  const settingsQuery = useQuery<AiSettingsPayload>({
    queryKey: SETTINGS_QUERY_KEY,
    queryFn: () => aiAdminApi.getSettings(),
    enabled: config.features.aiSettings,
  });
  const modelConfigsQuery = useQuery({
    queryKey: ['ai-model-configs'],
    queryFn: () => aiModelConfigsApi.list(),
    enabled: config.features.aiSettings,
  });
  const builtinUsageQuery = useQuery({
    queryKey: ['admin-ai-builtin-usage'],
    queryFn: () => aiAdminApi.getBuiltinUsage(),
    enabled: config.features.aiSettings && config.features.builtinAiProvider,
  });
  const keysQuery = useQuery<AiApiKeyRecord[]>({
    queryKey: ['admin-ai-keys'],
    queryFn: () => aiKeysApi.adminList(),
    enabled: config.features.aiSettings,
  });
  const installationQuery = useInstallationAi(config.features.aiSettings && operator);

  const settings = settingsQuery.data?.settings;

  /** The settings the server answered with, in place of the loaded ones. */
  const applySettings = (next: Settings | undefined) => {
    if (!next) return;
    queryClient.setQueryData<AiSettingsPayload>(SETTINGS_QUERY_KEY, (old) => (old ? { ...old, settings: next } : old));
  };

  /** One field per request: the server checks the model only when the body turns the assistant on or changes its model. */
  const saveField = async (field: string, value: unknown) => {
    const res = await aiAdminApi.updateSettings({ [field]: value });
    applySettings(res.settings);
    if (field === 'chat_model_config_id') {
      await queryClient.invalidateQueries({ queryKey: ['ai-model-configs'] });
      await queryClient.invalidateQueries({ queryKey: ['admin-ai-builtin-usage'] });
    }
  };

  // A choice shows at once; the server's answer settles it. Refused, the stored value shows again
  // and the refusal stays under the field. A save the busy server put off keeps the choice.
  const choose = (field: ChoiceField, value: boolean | string | null) => {
    setChosen((current) => ({ ...current, [field]: value }));
    autosave.choose(field, async () => {
      let settled = true;
      try {
        await saveField(field, value);
      } catch (failure) {
        const included = includedModelError(failure);
        if (field === 'chat_enabled' && included?.code === BUILTIN_PROVIDER_CONFIRMATION_REQUIRED && included.identity) {
          // Nothing was saved: the assistant goes on with the confirmation.
          setNothingSaved(true);
          setIncludedError(null);
          setIncludedDialog({ identity: included.identity, payload: { chat_enabled: true }, activating: true });
          return;
        }
        if (isTransientSaveFailure(failure)) settled = false;
        throw failure;
      } finally {
        if (settled) {
          setChosen((current) => {
            if (!(field in current) || current[field] !== value) return current;
            const next = { ...current };
            delete next[field];
            return next;
          });
        }
      }
    });
  };

  const shown = <F extends ChoiceField>(field: F): Settings[F] | undefined => (
    field in chosen ? (chosen[field] as Settings[F]) : settings?.[field]
  );

  const refusalOf = (field: string) => {
    const failure = autosave.errorOf(field);
    return failure ? getApiErrorMessage(failure, t, t('aiAdmin.messages.saveFailed')) : null;
  };

  const includedMutation = useMutation({
    mutationFn: async (payload: Record<string, unknown>) => aiAdminApi.updateSettings(payload),
    onMutate: () => setIncludedError(null),
    onSuccess: async (result) => {
      setIncludedDialog(null);
      setWithdrawOpen(false);
      applySettings(result?.settings);
      await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
      await queryClient.invalidateQueries({ queryKey: ['admin-ai-builtin-usage'] });
      await queryClient.invalidateQueries({ queryKey: ['ai-capabilities'] });
    },
    onError: async (error: unknown) => {
      const included = includedModelError(error);
      if (included?.code === BUILTIN_PROVIDER_CHANGED && includedDialog) {
        // The platform changed the provider or its location meanwhile: show the new one.
        const refreshed = await settingsQuery.refetch();
        const identity = included.identity ?? identityOf(refreshed.data?.settings.builtin_provider);
        if (identity) {
          setIncludedDialog({ ...includedDialog, identity });
          setIncludedError(t('aiAdmin.includedModel.changed'));
          return;
        }
      }
      setIncludedError(getApiErrorMessage(error, t, t('aiAdmin.messages.saveFailed')));
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: (id: string) => aiKeysApi.adminRevoke(id),
    onMutate: () => setKeyActionError(null),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['admin-ai-keys'] });
    },
    onError: (error: unknown) => {
      setKeyActionError(getApiErrorMessage(error, t, t('aiAdmin.messages.revokeMcpKeyFailed')));
    },
  });

  const keyName = (key: AiApiKeyRecord) => (key.credential_kind === 'oauth' ? clientDisplayName(key.oauth_client_name) ?? key.label : key.label);

  // Revoking cuts the access at once and cannot be undone: the dialog names the key or connection.
  const confirmRevoke = async (key: AiApiKeyRecord) => {
    const name = keyName(key);
    const ok = await dialogs.confirm({
      title: t('aiAdmin.keys.revokeConfirm.title', { name }),
      message: key.credential_kind === 'oauth'
        ? t('aiAdmin.keys.revokeConfirm.connectionBody', { name })
        : t('aiAdmin.keys.revokeConfirm.keyBody', { name }),
      confirmLabel: t('aiAdmin.keys.revoke'),
      intent: 'danger',
    });
    if (ok) revokeKeyMutation.mutate(key.id);
  };

  /** A key saved or removed: the public configuration and the page say at once whether web search can run. */
  const afterInstallationSave = async (state: InstallationAiState) => {
    queryClient.setQueryData(INSTALLATION_AI_QUERY_KEY, state);
    await refresh();
    await queryClient.invalidateQueries({ queryKey: SETTINGS_QUERY_KEY });
  };
  const afterLimitSave = (state: InstallationAiState) => {
    queryClient.setQueryData(INSTALLATION_AI_QUERY_KEY, state);
  };

  const mcpEndpoint = mcpEndpointUrl(window.location.origin);
  const builtinUsageRatio = getBuiltinUsageRatio(builtinUsageQuery.data);
  const builtinUsageColor = builtinUsageRatio >= 0.9 ? 'error' : builtinUsageRatio >= 0.75 ? 'warning' : 'success';
  const activeModelConfigs = (modelConfigsQuery.data?.model_configs ?? []).filter((entry) => entry.status === 'active');
  const defaultModelName = activeModelConfigs.find((entry) => entry.is_default)?.name ?? null;
  const shownModel = (shown('chat_model_config_id') as string | null | undefined) ?? '';
  // With no explicit assignment, chat falls back to the tenant default model, then to the
  // included model: the quota only matters on that path.
  const chatUsesBuiltin = config.features.builtinAiProvider && shownModel === '' && !defaultModelName;
  const mcpOn = !!settings?.mcp_enabled;
  // A key is created with the MCP right (POST /ai/keys), not with the AI settings one, while MCP is on.
  const canCreateKey = config.features.aiMcp && hasLevel('ai_mcp', 'reader') && mcpOn;
  const includedModel = settings?.builtin_provider?.in_use ? settings.builtin_provider : null;
  // The assistant waits for the included model's confirmation: its status line says so, with no
  // validation list and no "provider incomplete" line on top.
  const awaitingIncludedConfirmation = !!includedModel?.used_by_assistant && !includedModel.accepted;
  const installation = operator ? installationQuery.data : undefined;
  // The server's own answer: it follows a key saved here only once its answer to that save is sent.
  const webSearchAvailable = !!settingsQuery.data?.instance_features.ai_web_search;

  const turnChat = (checked: boolean) => {
    const identity = identityOf(includedModel);
    if (checked && awaitingIncludedConfirmation && identity) {
      // Asked before anything is sent; Cancel or Escape leaves the switch off.
      setIncludedError(null);
      setIncludedDialog({ identity, payload: { chat_enabled: true }, activating: true });
      return;
    }
    choose('chat_enabled', checked);
  };

  const loadError = settingsQuery.isError
    ? getApiErrorMessage(settingsQuery.error, t, t('aiAdmin.messages.loadSettingsFailed'))
    : !config.features.aiSettings ? t('aiAdmin.messages.disabled') : undefined;

  return (
    <>
      <SettingsPage
        title={t('aiAdmin.title', { agent: AGENT_NAME })}
        status={pageStatus}
        history={<SettingsHistoryButton pageId="org.ai" />}
        readOnly={!canEdit}
        loading={config.features.aiSettings && settingsQuery.isLoading}
        error={loadError}
      >
        {settings ? (
          <>
            {autosave.error ? (
              <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>
                {autosaveErrorMessage(autosave.error, t, t('aiAdmin.messages.saveFailed'))}
              </Typography>
            ) : null}

            <SettingsSection variant="flat" title={t('aiAdmin.sections.model')}>
              <PropertyRow
                label={t('aiAdmin.provider.modelSelector.label', { agent: AGENT_NAME })}
                hint={t('aiAdmin.provider.modelSelector.hint')}
                // A model chosen for the assistant, or the default model, hides the included one.
                helperText={config.features.builtinAiProvider && !chatUsesBuiltin
                  ? t('aiAdmin.provider.modelSelector.notBuiltin')
                  : undefined}
              >
                <Box>
                  <Select
                    variant="standard"
                    value={shownModel}
                    displayEmpty
                    disabled={!canEdit}
                    sx={[drawerSelectSx, { maxWidth: 420 }]}
                    SelectDisplayProps={refusalOf('chat_model_config_id')
                      ? { 'aria-invalid': true } as React.HTMLAttributes<HTMLDivElement>
                      : undefined}
                    onChange={(event) => choose('chat_model_config_id', String(event.target.value) || null)}
                  >
                    <MenuItem value="" sx={drawerMenuItemSx}>
                      {defaultModelName
                        ? t('aiAdmin.provider.modelSelector.tenantDefault', { name: defaultModelName })
                        : config.features.builtinAiProvider
                          ? t('aiAdmin.provider.modelSelector.builtin')
                          : t('aiAdmin.provider.modelSelector.noDefault')}
                    </MenuItem>
                    {activeModelConfigs.map((modelConfig) => (
                      <MenuItem key={modelConfig.id} value={modelConfig.id} sx={drawerMenuItemSx}>
                        {modelConfig.name}
                      </MenuItem>
                    ))}
                  </Select>
                  {refusalOf('chat_model_config_id') ? (
                    <Typography role="alert" sx={ERROR_LINE_SX}>{refusalOf('chat_model_config_id')}</Typography>
                  ) : null}
                </Box>
              </PropertyRow>

              {awaitingIncludedConfirmation ? null : (
                <Box sx={{ mb: 1 }}>
                  <Stack direction="row" alignItems="center" spacing={0.75}>
                    <StatusDot color={getDotColor(settings.chat_ready ? 'success' : 'default', mode)} />
                    <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>
                      {settings.chat_ready ? t('aiAdmin.provider.chips.providerReady') : t('aiAdmin.provider.chips.providerIncomplete')}
                    </Typography>
                  </Stack>
                  {settings.provider_validation_errors.length > 0 ? (
                    <Box component="ul" aria-label={t('aiAdmin.provider.validationErrorsTitle')} sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                      {settings.provider_validation_errors.map((error, index) => {
                        // Named by its code in the person's language; the server's sentence for a reason of no code.
                        const code = settings.provider_validation_codes?.[index];
                        return (
                          <Typography key={error} component="li" sx={{ fontSize: 12, color: 'kanap.text.secondary' }}>
                            {code ? t(`aiAdmin.provider.validationCodes.${code}`, { defaultValue: error, product: PRODUCT_NAME, agent: AGENT_NAME }) : error}
                          </Typography>
                        );
                      })}
                    </Box>
                  ) : null}
                </Box>
              )}

              {includedModel ? (
                <IncludedModelStatus
                  provider={includedModel}
                  disabled={!canEdit || includedMutation.isPending}
                  onConfirm={() => {
                    const identity = identityOf(includedModel);
                    if (!identity) return;
                    setIncludedError(null);
                    setIncludedDialog({ identity, payload: {}, activating: false });
                  }}
                  onWithdraw={() => {
                    setIncludedError(null);
                    setWithdrawOpen(true);
                  }}
                />
              ) : null}

              {chatUsesBuiltin ? (
                <Box sx={{ mt: 1.5, maxWidth: 480 }}>
                  <Stack direction="row" spacing={0.5} alignItems="center">
                    <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('aiAdmin.provider.builtinUsage.title')}</Typography>
                    <InfoHint text={`${t('aiAdmin.provider.builtinUsage.description')} ${t('aiAdmin.provider.builtinUsage.cta')}`} />
                  </Stack>
                  {builtinUsageQuery.isError ? (
                    <Typography sx={{ fontSize: 13, color: 'kanap.danger' }}>
                      {getApiErrorMessage(builtinUsageQuery.error, t, t('aiAdmin.provider.builtinUsage.loadFailed'))}
                    </Typography>
                  ) : builtinUsageQuery.data ? (
                    <Stack spacing={0.75} sx={{ mt: 0.5 }}>
                      <Typography sx={{ fontSize: 13 }}>
                        {t('aiAdmin.provider.builtinUsage.summary', {
                          count: builtinUsageQuery.data.count,
                          limit: builtinUsageQuery.data.limit,
                        })}
                      </Typography>
                      <LinearProgress variant="determinate" value={Math.round(builtinUsageRatio * 100)} color={builtinUsageColor} />
                      <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>
                        {t('aiAdmin.provider.builtinUsage.reset', {
                          date: new Date(builtinUsageQuery.data.reset_date).toLocaleDateString(locale),
                        })}
                      </Typography>
                    </Stack>
                  ) : null}
                </Box>
              ) : null}
            </SettingsSection>

            <SettingsSection variant="flat" title={t('aiAdmin.sections.features')}>
              <FeatureSwitch
                label={t('aiAdmin.features.enableChat')}
                checked={!!shown('chat_enabled')}
                disabled={!canEdit}
                error={refusalOf('chat_enabled')}
                onChange={turnChat}
              />
              <FeatureSwitch
                label={t('aiAdmin.features.enableMcp')}
                checked={!!shown('mcp_enabled')}
                disabled={!canEdit}
                error={refusalOf('mcp_enabled')}
                onChange={(checked) => choose('mcp_enabled', checked)}
              />
              <FeatureSwitch
                label={t('aiAdmin.features.webSearch')}
                checked={!!shown('web_search_enabled') && webSearchAvailable}
                disabled={!canEdit || !webSearchAvailable}
                unavailableHint={webSearchAvailable ? null : t('aiAdmin.features.braveSearchNotConfigured')}
                error={refusalOf('web_search_enabled')}
                onChange={(checked) => choose('web_search_enabled', checked)}
              />
              {installation ? (
                <Box sx={{ mt: 1 }}>
                  <WebSearchKeyCard state={installation} tag={t('aiAdmin.installationTag')} onSaved={afterInstallationSave} />
                </Box>
              ) : null}
            </SettingsSection>

            <SettingsSection variant="flat" title={t('aiAdmin.sections.retention')}>
              <DaysField
                field="conversation_retention_days"
                label={t('aiAdmin.fields.retentionDuration')}
                accessibleName={t('aiAdmin.fields.conversationRetentionDays')}
                stored={settings.conversation_retention_days}
                placeholder={t('it:pages.settings.placeholders.noLimit')}
                bounds={settingsQuery.data!.day_bounds}
                autosave={autosave}
                save={saveField}
              />
            </SettingsSection>

            {installation ? (
              <AiLimitsSection state={installation} autosave={autosave} onSaved={afterLimitSave} tag={t('aiAdmin.installationTag')} />
            ) : null}

            <SettingsSection variant="flat" title={t('aiAdmin.keys.title')}>
              {canCreateKey ? (
                <Box sx={{ mb: 1.5 }}>
                  <Button
                    variant="action"
                    onClick={() => {
                      setCreateKeyDialog(true);
                      setKeyActionError(null);
                    }}
                  >
                    {t('aiAdmin.actions.createKey')}
                  </Button>
                </Box>
              ) : null}
              {!mcpOn ? (
                <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary', mb: 1.5 }}>{t('aiAdmin.keys.mcpOff')}</Typography>
              ) : null}

              <PropertyRow
                label={t('aiAdmin.keys.endpoint.label')}
                hint={`${t('aiAdmin.keys.endpoint.helper')} ${t('aiAdmin.keys.endpoint.connectorHint')}`}
              >
                <Box sx={{ maxWidth: ENDPOINT_MAX_WIDTH }}>
                  <CopyValue
                    value={mcpEndpoint}
                    copyLabel={t('aiAdmin.keys.endpoint.copy')}
                    copiedLabel={t('aiAdmin.keys.copied')}
                  />
                </Box>
              </PropertyRow>

              <DaysField
                field="mcp_key_max_lifetime_days"
                label={t('aiAdmin.fields.keyMaxLifetimeDays')}
                stored={settings.mcp_key_max_lifetime_days}
                placeholder={t('aiAdmin.shared.never')}
                bounds={settingsQuery.data!.day_bounds}
                autosave={autosave}
                save={saveField}
              />

              {keyActionError ? <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger', mb: 1 }}>{keyActionError}</Typography> : null}

              {keysQuery.isError ? (
                <Typography role="alert" sx={{ fontSize: 13, color: 'kanap.danger' }}>
                  {getApiErrorMessage(keysQuery.error, t, t('aiAdmin.messages.loadKeysFailed'))}
                </Typography>
              ) : keysQuery.data && keysQuery.data.length > 0 ? (
                <Box sx={{ overflowX: 'auto' }}>
                  <Table size="small" sx={{ '& th, & td': { px: 1, whiteSpace: 'nowrap', fontSize: 13 }, '& td': { borderColor: 'kanap.border.soft' }, '& th': { fontWeight: 500, color: 'kanap.text.tertiary', fontSize: 12, borderColor: 'kanap.border.default' } }}>
                    <TableHead>
                      <TableRow>
                        <TableCell>{t('aiAdmin.keys.columns.label')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.kind')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.person')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.created')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.expires')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.lastUsed')}</TableCell>
                        <TableCell>{t('aiAdmin.keys.columns.status')}</TableCell>
                        {canEdit ? <TableCell /> : null}
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {keysQuery.data.map((key) => (
                        <TableRow key={key.id}>
                          {key.credential_kind === 'oauth' ? (
                            <>
                              <TextTooltip asChild title={keyName(key)}>
                                <TableCell sx={KEY_LABEL_CELL_SX}>
                                  {keyName(key)}
                                  {key.oauth_redirect_host ? (
                                    <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>{` · ${key.oauth_redirect_host}`}</Box>
                                  ) : null}
                                </TableCell>
                              </TextTooltip>
                              <TableCell>{t('aiAdmin.keys.kinds.oauth')}</TableCell>
                            </>
                          ) : (
                            <>
                              <TextTooltip asChild title={`${key.label} · ${key.key_prefix}`}>
                                <TableCell sx={KEY_LABEL_CELL_SX}>
                                  {key.label}
                                  <Box component="span" sx={{ color: 'kanap.text.tertiary' }}>
                                    {' · '}
                                    <Box component="code" sx={{ fontSize: '0.75rem' }}>{key.key_prefix}</Box>
                                  </Box>
                                </TableCell>
                              </TextTooltip>
                              <TableCell>{t('aiAdmin.keys.kinds.apiKey')}</TableCell>
                            </>
                          )}
                          <TableCell>{key.user_name ?? ''}</TableCell>
                          <TableCell>{new Date(key.created_at).toLocaleDateString(locale)}</TableCell>
                          <TableCell>{key.expires_at ? new Date(key.expires_at).toLocaleDateString(locale) : t('aiAdmin.shared.never')}</TableCell>
                          <TableCell>
                            {key.last_used_at
                              ? new Date(key.last_used_at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })
                              : t('aiAdmin.shared.never')}
                          </TableCell>
                          <TableCell>
                            <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                              <StatusDot color={getDotColor(key.revoked_at ? 'error' : 'success', mode)} />
                              <Typography component="span" sx={{ color: getDotColor(key.revoked_at ? 'error' : 'success', mode), fontWeight: 500, fontSize: 13 }}>
                                {key.revoked_at ? t('aiAdmin.keys.statuses.revoked') : t('aiAdmin.keys.statuses.active')}
                              </Typography>
                            </Box>
                          </TableCell>
                          {canEdit ? (
                            <TableCell>
                              {!key.revoked_at ? (
                                <Tooltip title={t('aiAdmin.keys.revokeNamed', { name: keyName(key) })}>
                                  <span>
                                    <IconButton
                                      size="small"
                                      sx={{ p: 0.25 }}
                                      aria-label={t('aiAdmin.keys.revokeNamed', { name: keyName(key) })}
                                      onClick={() => void confirmRevoke(key)}
                                      disabled={revokeKeyMutation.isPending}
                                    >
                                      {key.credential_kind === 'oauth'
                                        ? <LinkOffOutlinedIcon fontSize="small" />
                                        : <KeyOffOutlinedIcon fontSize="small" />}
                                    </IconButton>
                                  </span>
                                </Tooltip>
                              ) : null}
                            </TableCell>
                          ) : null}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Box>
              ) : keysQuery.data ? (
                <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('aiAdmin.keys.empty')}</Typography>
              ) : null}
            </SettingsSection>

            <Box sx={{ mt: 3 }}>
              <SettingsSection title={t('aiAdmin.journal.title')}>
                <McpJournalSection />
              </SettingsSection>
            </Box>
          </>
        ) : null}
      </SettingsPage>

      <IncludedModelDialog
        open={!!includedDialog}
        identity={includedDialog?.identity ?? null}
        activating={includedDialog?.activating ?? false}
        loading={includedMutation.isPending}
        error={includedError}
        onCancel={() => setIncludedDialog(null)}
        onConfirm={() => {
          if (!includedDialog) return;
          includedMutation.mutate({ ...includedDialog.payload, accept_builtin_provider_key: includedDialog.identity.key });
        }}
      />

      <WithdrawIncludedModelDialog
        open={withdrawOpen}
        loading={includedMutation.isPending}
        error={includedError}
        onCancel={() => setWithdrawOpen(false)}
        onConfirm={() => includedMutation.mutate({ accept_builtin_provider_key: null })}
      />

      <McpKeyDialog
        open={createKeyDialog}
        onClose={() => setCreateKeyDialog(false)}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: ['admin-ai-keys'] })}
      />
    </>
  );
}
