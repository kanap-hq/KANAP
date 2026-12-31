import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  IconButton,
  LinearProgress,
  MenuItem,
  Select,
  Stack,
  Switch,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import EditIcon from '@mui/icons-material/Edit';
import ArchiveIcon from '@mui/icons-material/Archive';
import UnarchiveIcon from '@mui/icons-material/Unarchive';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import StarIcon from '@mui/icons-material/Star';
import StarBorderIcon from '@mui/icons-material/StarBorder';
import PageHeader from '../../components/PageHeader';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { EmptyState, Section } from '../../components/agents/agentControlPrimitives';
import { PropertyRow } from '../../components/design';
import KanapDialog from '../../components/design/KanapDialog';
import { useFeatures } from '../../config/FeaturesContext';
import { useLocale } from '../../i18n/useLocale';
import { formatCount } from '../../i18n/formatters';
import useDebouncedValue from '../../hooks/useDebouncedValue';
import { secretAddressKey } from '../../utils/secretAddress';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import {
  AiAppliedTimeouts,
  AiModelConfig,
  AiModelConfigInput,
  AiModelTestDraft,
  AiProviderTestResult,
  AiReasoningEffort,
  AI_REASONING_EFFORTS,
  aiAdminApi,
  aiModelConfigsApi,
} from '../../ai/aiApi';
import { drawerMenuItemSx, drawerSelectSx, drawerFieldValueSx } from '../../theme/formSx';

export const AI_MODEL_CONFIGS_QUERY_KEY = ['ai-model-configs'];
// The AI settings under the key every other screen reads and reloads after a save.
const AI_SETTINGS_QUERY_KEY = ['admin-ai-settings'];

type DraftState = {
  name: string;
  provider: string;
  model: string;
  endpoint_url: string;
  api_key: string;
  supports_vision: boolean;
  price_input: string;
  price_output: string;
  price_cache_read: string;
  // '' = the provider's default (nothing sent).
  reasoning_effort: AiReasoningEffort | '';
  timeout_seconds: string;
};

const EMPTY_DRAFT: DraftState = {
  name: '',
  provider: 'anthropic',
  model: '',
  endpoint_url: '',
  api_key: '',
  supports_vision: true,
  price_input: '',
  price_output: '',
  price_cache_read: '',
  reasoning_effort: '',
  timeout_seconds: '',
};

function parsePriceInput(value: string): number | null | undefined {
  const trimmed = value.trim().replace(',', '.');
  if (trimmed === '') return null;
  const parsed = Number.parseFloat(trimmed);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
}

// A stored price shown in the user's language (0,15 in French), without grouping so parsePriceInput reads it back.
function priceDraft(value: number | string | null, locale: string): string {
  if (value == null) return '';
  return Number(value).toLocaleString(locale, { useGrouping: false, maximumFractionDigits: 4 });
}

function draftFromConfig(config: AiModelConfig, locale: string): DraftState {
  return {
    name: config.name,
    provider: config.provider,
    model: config.model,
    endpoint_url: config.endpoint_url ?? '',
    api_key: '',
    supports_vision: config.supports_vision,
    price_input: priceDraft(config.price_input_eur_per_mtok, locale),
    price_output: priceDraft(config.price_output_eur_per_mtok, locale),
    price_cache_read: priceDraft(config.price_cache_read_eur_per_mtok, locale),
    reasoning_effort: config.reasoning_effort ?? '',
    timeout_seconds: config.llm_timeout_ms != null ? String(Math.round(config.llm_timeout_ms / 1000)) : '',
  };
}

const headerCellSx = {
  fontSize: 12,
  fontWeight: 500,
  color: 'kanap.text.tertiary',
  textAlign: 'left' as const,
  padding: '8px 12px',
  borderBottom: '1px solid',
  borderColor: 'kanap.border.default',
  whiteSpace: 'nowrap' as const,
};

const cellSx = {
  fontSize: 13,
  color: 'kanap.text.primary',
  padding: '9px 12px',
  borderBottom: '1px solid',
  borderColor: 'kanap.border.soft',
  verticalAlign: 'middle' as const,
};

const API_KEY_MASK = '••••••••';

/** Where a model key goes: the provider and its custom address (some providers ignore the address). */
function keyDestination(provider: string, endpointUrl: string | null | undefined): string {
  return `${provider}|${secretAddressKey(endpointUrl) ?? ''}`;
}

function LabelWithInfo({ label, info }: { label: string; info: string }) {
  return (
    <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      {label}
      <Tooltip title={info} placement="top">
        <Box
          component="span"
          sx={{ display: 'inline-flex', color: 'kanap.text.tertiary', lineHeight: 0 }}
          aria-label={info}
        >
          <InfoOutlinedIcon sx={{ fontSize: 13 }} />
        </Box>
      </Tooltip>
    </Box>
  );
}

/** Names joined as a list of the screen language ("A, B and C"). */
function formatList(items: string[], locale: string): string {
  // Intl.ListFormat is in every supported browser; this TypeScript lib predates it.
  type ListFormat = new (locale: string, options: { style: string; type: string }) => { format: (list: readonly string[]) => string };
  const ListFormat = (Intl as unknown as { ListFormat?: ListFormat }).ListFormat;
  if (!ListFormat) return items.join(', ');
  try {
    return new ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

/** Who runs on a model: the assistant, the agents assigned to it, and the agents without a model of their own. */
type ModelUse = { chat: boolean; agentNames: string[]; fallbackAgents: boolean };

/** What an empty timeout falls back to for this use, in seconds: the assistant's limit, the agents', or both. */
function appliedTimeoutPlaceholder(
  use: ModelUse,
  applied: AiAppliedTimeouts | undefined,
  t: (key: string, options?: Record<string, unknown>) => string,
): string | undefined {
  if (!applied) return undefined;
  const seconds = (ms: number) => String(Math.round(ms / 1000));
  const agents = applied.agent_ms_min === applied.agent_ms_max
    ? seconds(applied.agent_ms_min)
    : t('aiModels.dialog.timeoutRange', { min: seconds(applied.agent_ms_min), max: seconds(applied.agent_ms_max) });
  const byAgents = use.agentNames.length > 0 || use.fallbackAgents;
  if (use.chat && !byAgents) return seconds(applied.chat_ms);
  if (byAgents && !use.chat) return agents;
  // Both, or nobody yet: either limit may apply.
  return t('aiModels.dialog.timeoutDefaultBoth', { chat: seconds(applied.chat_ms), agents });
}

function UsedByTooltip({ title, names, children }: { title: string; names: string[]; children: React.ReactElement }) {
  return (
    <Tooltip
      placement="top-start"
      title={(
        <>
          <Box>{title}</Box>
          {names.length > 0 ? <Box sx={{ mt: 0.25 }}>{names.join(', ')}</Box> : null}
        </>
      )}
    >
      {children}
    </Tooltip>
  );
}

function DefaultStar({
  isDefault,
  label,
  onToggle,
}: {
  isDefault: boolean;
  label: string;
  onToggle?: () => void;
}) {
  const icon = isDefault ? (
    <StarIcon fontSize="small" sx={{ color: 'kanap.text.primary' }} />
  ) : (
    <StarBorderIcon fontSize="small" sx={{ color: 'kanap.text.secondary' }} />
  );

  if (!onToggle) {
    return (
      <Tooltip title={label}>
        <Box component="span" sx={{ display: 'inline-flex', p: 0.5 }} aria-label={label}>
          {icon}
        </Box>
      </Tooltip>
    );
  }

  return (
    <Tooltip title={label}>
      <IconButton size="small" aria-label={label} onClick={onToggle}>
        {icon}
      </IconButton>
    </Tooltip>
  );
}

export default function AdminAiModelsPage() {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const { config } = useFeatures();
  const queryClient = useQueryClient();

  const modelsQuery = useQuery({
    queryKey: AI_MODEL_CONFIGS_QUERY_KEY,
    queryFn: () => aiModelConfigsApi.list(),
  });
  const settingsQuery = useQuery({
    queryKey: AI_SETTINGS_QUERY_KEY,
    queryFn: () => aiAdminApi.getSettings(),
    staleTime: 60_000,
  });
  const builtinUsageQuery = useQuery({
    queryKey: ['ai-builtin-usage'],
    queryFn: () => aiAdminApi.getBuiltinUsage(),
    enabled: config.features.builtinAiProvider,
    staleTime: 60_000,
  });

  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [draft, setDraft] = React.useState<DraftState>(EMPTY_DRAFT);
  const [savedKey, setSavedKey] = React.useState<{ present: boolean; destination: string | null }>({
    present: false,
    destination: null,
  });
  const [error, setError] = React.useState<string | null>(null);
  const [dialogError, setDialogError] = React.useState<string | null>(null);
  const [testResult, setTestResult] = React.useState<AiProviderTestResult | null>(null);

  // The default model decides what runs on the included model: its use comes with the settings.
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: AI_MODEL_CONFIGS_QUERY_KEY });
    queryClient.invalidateQueries({ queryKey: AI_SETTINGS_QUERY_KEY });
  };
  const readError = (err: unknown, fallback: string): string => {
    const data = (err as { response?: { data?: { message?: string; used_by?: string[] } } })?.response?.data;
    if (data?.used_by?.length) {
      return t('aiModels.errors.stillAssigned', { consumers: data.used_by.join(', ') });
    }
    // A coded refusal (a refused address) in the screen language; otherwise the server's sentence.
    return getApiErrorMessage(err, t, fallback);
  };

  const saveMutation = useMutation({
    mutationFn: (input: { id: string | null; payload: AiModelConfigInput }) =>
      input.id ? aiModelConfigsApi.update(input.id, input.payload) : aiModelConfigsApi.create(input.payload),
    onSuccess: () => { invalidate(); setDialogOpen(false); setError(null); setDialogError(null); },
    onError: (err) => setDialogError(readError(err, t('aiModels.errors.saveFailed'))),
  });
  const archiveMutation = useMutation({
    mutationFn: (id: string) => aiModelConfigsApi.archive(id),
    onSuccess: () => { invalidate(); setError(null); },
    onError: (err) => setError(readError(err, t('aiModels.errors.archiveFailed'))),
  });
  const restoreMutation = useMutation({
    mutationFn: (id: string) => aiModelConfigsApi.restore(id),
    onSuccess: () => { invalidate(); setError(null); },
    onError: (err) => setError(readError(err, t('aiModels.errors.saveFailed'))),
  });
  const defaultMutation = useMutation({
    mutationFn: (input: { id: string; makeDefault: boolean }) =>
      input.makeDefault ? aiModelConfigsApi.setDefault(input.id) : aiModelConfigsApi.clearDefault(input.id),
    onSuccess: () => { invalidate(); setError(null); },
    onError: (err) => setError(readError(err, t('aiModels.errors.saveFailed'))),
  });
  const testMutation = useMutation({
    mutationFn: (input: { id: string | null; draft: AiModelTestDraft }) => aiModelConfigsApi.test(input.id, input.draft),
    onSuccess: (result) => { setDialogError(null); setTestResult(result); },
    onError: (err) => setDialogError(readError(err, t('aiModels.errors.testFailed'))),
  });

  // The levels the chosen provider and model accept (backend reasoning-effort.capability.ts).
  const debouncedModel = useDebouncedValue(draft.model.trim(), 300);
  const effortQuery = useQuery({
    queryKey: ['ai-model-reasoning-efforts', draft.provider, debouncedModel],
    queryFn: () => aiModelConfigsApi.reasoningEfforts(draft.provider, debouncedModel),
    enabled: dialogOpen && debouncedModel !== '',
    staleTime: Infinity,
  });
  const effortSupport = debouncedModel === draft.model.trim() ? effortQuery.data : undefined;
  const effortLevels: readonly AiReasoningEffort[] = effortSupport?.levels ?? AI_REASONING_EFFORTS;
  const effortUnavailable = effortSupport !== undefined && effortSupport.levels.length === 0;
  const effortTooltip = effortUnavailable
    ? t('aiModels.dialog.reasoningEffortUnavailable')
    : effortSupport?.server_may_ignore ? t('aiModels.dialog.reasoningEffortMayBeIgnored') : '';
  const effortValue = draft.reasoning_effort !== '' && effortLevels.includes(draft.reasoning_effort)
    ? draft.reasoning_effort
    : '';
  // A level the new provider or model does not accept goes back to the provider default.
  React.useEffect(() => {
    if (!effortSupport || draft.reasoning_effort === '') return;
    if (!effortSupport.levels.includes(draft.reasoning_effort)) {
      setDraft((prev) => ({ ...prev, reasoning_effort: '' }));
      // The test described the effort that was on screen. That level is no longer offered.
      setTestResult(null);
    }
  }, [effortSupport, draft.reasoning_effort]);

  const testResultLine = (result: AiProviderTestResult): string => {
    if (!result.ok) {
      const message = result.code ? t(`errors:${result.code}`, { defaultValue: result.message }) : result.message;
      return [message, ...(result.validation_errors ?? []).filter((item) => item !== result.message)].join(' ');
    }
    const parts = [t('aiModels.dialog.testOk', { latency: result.latency_ms ?? 0 })];
    parts.push(result.reasoning_effort_sent
      ? t('aiModels.dialog.testEffortSent', {
        effort: t(`aiModels.dialog.reasoningEffortValues.${result.reasoning_effort_sent}`),
      })
      : t('aiModels.dialog.testEffortNotSent'));
    if (result.reasoning_tokens != null) {
      parts.push(t('aiModels.dialog.testReasoningTokens', { count: result.reasoning_tokens }));
    }
    return parts.join(' ');
  };

  const providers = settingsQuery.data?.available_providers ?? [];
  const selectedProvider = providers.find((provider) => provider.id === draft.provider) ?? null;
  const models = modelsQuery.data?.model_configs ?? [];
  const secretWritable = modelsQuery.data?.secret_writable !== false;
  const builtinAvailable = config.features.builtinAiProvider;
  const builtinUsage = builtinUsageQuery.data;
  const tenantDefault = models.find((entry) => entry.is_default && entry.status === 'active') ?? null;
  const builtinIsDefault = builtinAvailable && !tenantDefault;
  const appliedTimeouts = modelsQuery.data?.applied_timeouts;
  const timeoutMaxSeconds = (modelsQuery.data?.timeout_max_ms ?? 600_000) / 1000;
  const aiSettings = settingsQuery.data?.settings;
  // The included model as the workspace runs it: shown only once the settings are read.
  const builtinProvider = builtinAvailable ? aiSettings?.builtin_provider : undefined;

  // With no model assigned to it, the assistant runs on the default model; agents without a
  // model of their own always do.
  const modelUse = (modelConfig: AiModelConfig): ModelUse => {
    const isActiveDefault = modelConfig.is_default && modelConfig.status === 'active';
    return {
      chat: modelConfig.used_by.chat || (isActiveDefault && !!aiSettings && aiSettings.chat_model_config_id == null),
      agentNames: modelConfig.used_by.agents.map((agent) => agent.name),
      fallbackAgents: isActiveDefault,
    };
  };
  const usedByTitle = (use: ModelUse): string => {
    const parts = [
      ...(use.chat ? [t('aiModels.usedByChat')] : []),
      ...(use.agentNames.length > 0 ? [t('aiModels.usedBy.agents', { count: use.agentNames.length })] : []),
      ...(use.fallbackAgents ? [t('aiModels.usedBy.fallbackAgents')] : []),
    ];
    return parts.length > 0 ? t('aiModels.usedBy.title', { list: formatList(parts, locale) }) : t('aiModels.usedBy.none');
  };
  const editingModel = editingId ? models.find((entry) => entry.id === editingId) ?? null : null;
  const timeoutPlaceholder = appliedTimeoutPlaceholder(
    editingModel ? modelUse(editingModel) : { chat: false, agentNames: [], fallbackAgents: false },
    appliedTimeouts,
    t,
  );

  const formatPrice = (value: number | null): string => {
    if (value == null) return '—';
    return `${value.toLocaleString(locale, { minimumFractionDigits: 2, maximumFractionDigits: 4 })} €`;
  };

  const openCreate = () => {
    setEditingId(null);
    setDraft(EMPTY_DRAFT);
    setSavedKey({ present: false, destination: null });
    setError(null);
    setDialogError(null);
    setTestResult(null);
    setDialogOpen(true);
  };
  const openEdit = (modelConfig: AiModelConfig) => {
    setEditingId(modelConfig.id);
    setDraft(draftFromConfig(modelConfig, locale));
    setSavedKey({
      present: modelConfig.has_api_key,
      destination: keyDestination(modelConfig.provider, modelConfig.endpoint_url),
    });
    setError(null);
    setDialogError(null);
    setTestResult(null);
    setDialogOpen(true);
  };

  const handleProviderChange = (provider: string) => {
    if (provider !== draft.provider) setTestResult(null);
    setDraft((prev) => ({
      ...prev,
      provider,
      // A local model costs nothing — pre-fill so the cost engine treats it as free.
      ...(provider === 'ollama' && prev.price_input === '' && prev.price_output === ''
        ? { price_input: '0', price_output: '0', price_cache_read: prev.price_cache_read === '' ? '0' : prev.price_cache_read }
        : {}),
    }));
  };

  const priceInput = parsePriceInput(draft.price_input);
  const priceOutput = parsePriceInput(draft.price_output);
  const priceCacheRead = parsePriceInput(draft.price_cache_read);
  const timeoutSeconds = draft.timeout_seconds.trim() === '' ? null : Number.parseInt(draft.timeout_seconds, 10);
  const timeoutInvalid = timeoutSeconds != null && (!Number.isInteger(timeoutSeconds) || timeoutSeconds <= 0 || timeoutSeconds > timeoutMaxSeconds);
  // The saved key only goes to its saved destination: a new address or provider service
  // empties it on save.
  const keyEmptiedByDestination = Boolean(editingId && savedKey.present)
    && keyDestination(draft.provider, draft.endpoint_url) !== savedKey.destination;
  const hasStoredKey = savedKey.present && !keyEmptiedByDestination;
  const keyRequired = keyEmptiedByDestination && (selectedProvider?.capabilities.requiresApiKey ?? true);
  const showingStoredKey = Boolean(editingId && hasStoredKey && draft.api_key === '');
  const saveDisabled = draft.name.trim() === ''
    || (keyRequired && draft.api_key.trim() === '')
    || draft.model.trim() === ''
    || priceInput === undefined
    || priceOutput === undefined
    || priceCacheRead === undefined
    || timeoutInvalid;

  // « Test » tries what is on screen, saved or not. Like saving, it needs the key again
  // when the address or provider changed: the saved key never goes to a new destination.
  const testDisabled = testMutation.isPending
    || draft.model.trim() === ''
    || (keyRequired && draft.api_key.trim() === '');
  const handleTest = () => {
    if (testDisabled) return;
    setTestResult(null);
    setDialogError(null);
    testMutation.mutate({
      id: editingId,
      draft: {
        provider: draft.provider,
        model: draft.model.trim(),
        endpoint_url: draft.endpoint_url.trim() || null,
        reasoning_effort: effortValue || null,
        ...(draft.api_key.trim() !== '' ? { api_key: draft.api_key.trim() } : {}),
      },
    });
  };

  const handleSave = () => {
    if (saveDisabled) return;
    setDialogError(null);
    const payload: AiModelConfigInput = {
      name: draft.name.trim(),
      provider: draft.provider,
      model: draft.model.trim(),
      endpoint_url: draft.endpoint_url.trim() || null,
      supports_vision: draft.supports_vision,
      price_input_eur_per_mtok: priceInput ?? null,
      price_output_eur_per_mtok: priceOutput ?? null,
      price_cache_read_eur_per_mtok: priceCacheRead ?? null,
      reasoning_effort: effortValue || null,
      llm_timeout_ms: timeoutSeconds != null ? timeoutSeconds * 1000 : null,
    };
    if (draft.api_key.trim() !== '') {
      payload.api_key = draft.api_key.trim();
    }
    saveMutation.mutate({ id: editingId, payload });
  };

  const usedByLabels = (modelConfig: AiModelConfig): string[] => [
    ...(modelConfig.used_by.chat ? [t('aiModels.usedByChat')] : []),
    ...modelConfig.used_by.agents.map((agent) => agent.name),
  ];

  return (
    <Box>
      <PageHeader
        title={t('aiModels.title')}
        actions={(
          <Stack direction="row" spacing={1} alignItems="center">
            <Button variant="action-primary" onClick={openCreate}>{t('aiModels.new')}</Button>
            <SettingsHistoryButton pageId="org.ai-models" />
          </Stack>
        )}
      />
      <Stack spacing={2}>
        {error && <Alert severity="error" onClose={() => setError(null)}>{error}</Alert>}
        {!secretWritable && <Alert severity="warning">{t('aiModels.secretNotWritable')}</Alert>}
        <Section title={t('aiModels.sectionTitle')}>
          {modelsQuery.isLoading ? (
            <Box display="flex" justifyContent="center" py={4}><CircularProgress size={24} /></Box>
          ) : modelsQuery.isError ? (
            <Alert severity="error">{t('aiModels.errors.loadFailed')}</Alert>
          ) : (
            <Box sx={{ overflowX: 'auto' }}>
              <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse' }}>
                <Box component="thead">
                  <Box component="tr">
                    <Box component="th" sx={{ ...headerCellSx, width: 72, textAlign: 'center', px: 0.5 }}>
                      {t('aiModels.columns.default')}
                    </Box>
                    <Box component="th" sx={headerCellSx}>{t('aiModels.columns.name')}</Box>
                    <Box component="th" sx={headerCellSx}>{t('aiModels.columns.model')}</Box>
                    <Box component="th" sx={headerCellSx}>{t('aiModels.columns.capabilities')}</Box>
                    <Box component="th" sx={{ ...headerCellSx, textAlign: 'right' }}>{t('aiModels.columns.priceInput')}</Box>
                    <Box component="th" sx={{ ...headerCellSx, textAlign: 'right' }}>{t('aiModels.columns.priceOutput')}</Box>
                    <Box component="th" sx={headerCellSx}>{t('aiModels.columns.usage')}</Box>
                    <Box component="th" sx={{ ...headerCellSx, width: 96 }} aria-label={t('aiModels.columns.actions')} />
                  </Box>
                </Box>
                <Box component="tbody">
                  {builtinAvailable && (
                    <Box component="tr">
                      <Box component="td" sx={{ ...cellSx, textAlign: 'center', px: 0.5 }}>
                        <DefaultStar
                          isDefault={builtinIsDefault}
                          label={builtinIsDefault ? t('aiModels.defaultChip') : t('aiModels.makeDefault')}
                          onToggle={
                            builtinIsDefault || !tenantDefault
                              ? undefined
                              : () => defaultMutation.mutate({ id: tenantDefault.id, makeDefault: false })
                          }
                        />
                      </Box>
                      <Box component="td" sx={cellSx}>
                        <Stack direction="row" spacing={1} alignItems="center">
                          {builtinProvider?.in_use ? (
                            <UsedByTooltip
                              title={usedByTitle({
                                chat: builtinProvider.used_by_assistant,
                                agentNames: [],
                                fallbackAgents: true,
                              })}
                              names={[]}
                            >
                              <Typography variant="body2" sx={{ fontWeight: 500 }}>{t('aiModels.builtin.name')}</Typography>
                            </UsedByTooltip>
                          ) : (
                            <Typography variant="body2" sx={{ fontWeight: 500 }}>{t('aiModels.builtin.name')}</Typography>
                          )}
                          {builtinProvider && !builtinProvider.in_use && (
                            <Typography variant="caption" color="text.secondary">{t('aiModels.builtin.notUsed')}</Typography>
                          )}
                        </Stack>
                        <Typography variant="caption" color="text.secondary">{t('aiModels.builtin.caption')}</Typography>
                      </Box>
                      <Box component="td" sx={cellSx}>
                        <Typography variant="caption" color="text.secondary">{t('aiModels.builtin.model')}</Typography>
                      </Box>
                      <Box component="td" sx={cellSx}>{t('aiModels.visionYes')}</Box>
                      <Box component="td" sx={{ ...cellSx, textAlign: 'right' }}>{formatPrice(0)}</Box>
                      <Box component="td" sx={{ ...cellSx, textAlign: 'right' }}>{formatPrice(0)}</Box>
                      <Box component="td" sx={cellSx}>
                        {builtinUsage ? (
                          <Box sx={{ maxWidth: 190 }}>
                            <Typography variant="caption" color="text.secondary">
                              {t('aiModels.builtin.quota', { used: formatCount(builtinUsage.count, locale), limit: formatCount(builtinUsage.limit, locale) })}
                            </Typography>
                            <LinearProgress
                              variant="determinate"
                              value={builtinUsage.limit > 0 ? Math.min(100, (builtinUsage.count / builtinUsage.limit) * 100) : 0}
                              sx={{ height: 4, borderRadius: 2, mt: 0.5 }}
                            />
                          </Box>
                        ) : (
                          <Typography variant="caption" color="text.secondary">{t('aiModels.builtin.fallback')}</Typography>
                        )}
                      </Box>
                      <Box component="td" sx={cellSx} />
                    </Box>
                  )}
                  {models.map((modelConfig) => {
                    const archived = modelConfig.status === 'archived';
                    const usedBy = usedByLabels(modelConfig);
                    const use = modelUse(modelConfig);
                    return (
                      <Box component="tr" key={modelConfig.id} sx={{ opacity: archived ? 0.55 : 1, '&:hover': { backgroundColor: 'kanap.bg.hover' } }}>
                        <Box component="td" sx={{ ...cellSx, textAlign: 'center', px: 0.5 }}>
                          {!archived && (
                            <DefaultStar
                              isDefault={modelConfig.is_default}
                              label={modelConfig.is_default ? t('aiModels.clearDefault') : t('aiModels.makeDefault')}
                              onToggle={() => defaultMutation.mutate({ id: modelConfig.id, makeDefault: !modelConfig.is_default })}
                            />
                          )}
                        </Box>
                        <Box component="td" sx={cellSx}>
                          <Stack direction="row" spacing={1} alignItems="center">
                            {archived ? (
                              <Typography variant="body2" sx={{ fontWeight: 500 }}>{modelConfig.name}</Typography>
                            ) : (
                              <UsedByTooltip title={usedByTitle(use)} names={use.agentNames}>
                                <Typography variant="body2" sx={{ fontWeight: 500 }}>{modelConfig.name}</Typography>
                              </UsedByTooltip>
                            )}
                            {archived && (
                              <Typography variant="caption" color="text.secondary">{t('aiModels.archivedChip')}</Typography>
                            )}
                          </Stack>
                          {modelConfig.validation_errors.length > 0 && !archived && (
                            <Typography variant="caption" color="kanap.orangeText">{t('aiModels.incomplete')}</Typography>
                          )}
                        </Box>
                        <Box component="td" sx={cellSx}>
                          <Typography variant="body2">
                            {providers.find((provider) => provider.id === modelConfig.provider)?.label ?? modelConfig.provider}
                          </Typography>
                          <Typography variant="caption" sx={{ fontFamily: 'monospace', color: 'kanap.text.secondary', fontSize: 12 }}>
                            {modelConfig.model}
                          </Typography>
                        </Box>
                        <Box component="td" sx={cellSx}>
                          {modelConfig.supports_vision ? t('aiModels.visionYes') : t('aiModels.visionNo')}
                        </Box>
                        <Box component="td" sx={{ ...cellSx, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {formatPrice(modelConfig.price_input_eur_per_mtok)}
                        </Box>
                        <Box component="td" sx={{ ...cellSx, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                          {formatPrice(modelConfig.price_output_eur_per_mtok)}
                        </Box>
                        <Box component="td" sx={cellSx}>
                          <Typography variant="caption" color="text.secondary">
                            {t('aiModels.messagesThisMonth', { count: modelConfig.messages_this_month ?? 0 })}
                          </Typography>
                        </Box>
                        <Box component="td" sx={{ ...cellSx, whiteSpace: 'nowrap', textAlign: 'right' }}>
                          {!archived && (
                            <>
                              <Tooltip title={t('aiModels.edit')}>
                                <IconButton size="small" aria-label={t('aiModels.edit')} onClick={() => openEdit(modelConfig)}>
                                  <EditIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                              <Tooltip title={usedBy.length > 0 ? t('aiModels.archiveBlocked') : t('aiModels.archive')}>
                                <span>
                                  <IconButton
                                    size="small"
                                    aria-label={t('aiModels.archive')}
                                    disabled={usedBy.length > 0}
                                    onClick={() => archiveMutation.mutate(modelConfig.id)}
                                  >
                                    <ArchiveIcon fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                            </>
                          )}
                          {archived && (
                            <Tooltip title={t('aiModels.restore')}>
                              <IconButton size="small" aria-label={t('aiModels.restore')} onClick={() => restoreMutation.mutate(modelConfig.id)}>
                                <UnarchiveIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>
                          )}
                        </Box>
                      </Box>
                    );
                  })}
                  {!builtinAvailable && models.length === 0 && (
                    <Box component="tr">
                      <Box component="td" colSpan={8} sx={{ ...cellSx, borderBottom: 'none' }}>
                        <EmptyState>{t('aiModels.empty')}</EmptyState>
                      </Box>
                    </Box>
                  )}
                </Box>
              </Box>
            </Box>
          )}
        </Section>
      </Stack>

      {dialogOpen && (
        <KanapDialog
          open={dialogOpen}
          title={editingId ? t('aiModels.dialog.editTitle') : t('aiModels.dialog.createTitle')}
          onClose={() => setDialogOpen(false)}
          onSave={handleSave}
          saveLabel={editingId ? t('aiModels.dialog.save') : t('aiModels.dialog.create')}
          saveDisabled={saveDisabled}
          saveLoading={saveMutation.isPending}
        >
          <Stack spacing={1.5}>
            {dialogError && (
              <Alert severity="error" onClose={() => setDialogError(null)}>{dialogError}</Alert>
            )}
            {testResult && (
              <Alert severity={testResult.ok ? 'success' : 'error'} onClose={() => setTestResult(null)}>
                {testResultLine(testResult)}
              </Alert>
            )}
            <PropertyRow label={t('aiModels.dialog.name')}>
              <TextField
                size="small"
                variant="standard"
                value={draft.name}
                placeholder={t('aiModels.dialog.namePlaceholder')}
                sx={drawerFieldValueSx}
                onChange={(event) => setDraft((prev) => ({ ...prev, name: event.target.value }))}
              />
            </PropertyRow>
            <PropertyRow label={t('aiModels.dialog.provider')}>
              <Select
                variant="standard"
                value={draft.provider}
                sx={drawerSelectSx}
                onChange={(event) => handleProviderChange(event.target.value)}
              >
                {providers.map((provider) => (
                  <MenuItem key={provider.id} value={provider.id} sx={drawerMenuItemSx}>{provider.label}</MenuItem>
                ))}
              </Select>
            </PropertyRow>
            <PropertyRow label={t('aiModels.dialog.model')}>
              <TextField
                size="small"
                variant="standard"
                value={draft.model}
                placeholder={t('aiModels.dialog.modelPlaceholder')}
                sx={drawerFieldValueSx}
                onChange={(event) => {
                  const model = event.target.value;
                  if (model !== draft.model) setTestResult(null);
                  setDraft((prev) => ({ ...prev, model }));
                }}
              />
            </PropertyRow>
            {(selectedProvider?.capabilities.allowsCustomEndpoint ?? true) && (
              <PropertyRow label={t('aiModels.dialog.endpoint')}>
                <TextField
                  size="small"
                  variant="standard"
                  value={draft.endpoint_url}
                  placeholder={t('aiModels.dialog.endpointPlaceholder')}
                  sx={drawerFieldValueSx}
                  onChange={(event) => {
                    const endpointUrl = event.target.value;
                    if (endpointUrl !== draft.endpoint_url) setTestResult(null);
                    setDraft((prev) => ({ ...prev, endpoint_url: endpointUrl }));
                  }}
                />
              </PropertyRow>
            )}
            {(selectedProvider?.capabilities.requiresApiKey ?? true) && (
              <TextField
                size="small"
                fullWidth
                label={t('aiModels.dialog.apiKey')}
                type={showingStoredKey ? 'text' : 'password'}
                autoComplete="new-password"
                value={showingStoredKey ? API_KEY_MASK : draft.api_key}
                placeholder={showingStoredKey ? undefined : t('aiModels.dialog.apiKeyPlaceholder')}
                required={keyRequired}
                helperText={keyEmptiedByDestination
                  ? t('integrations.secretAddressChanged')
                  : editingId && hasStoredKey ? t('aiModels.dialog.apiKeyKeepHint') : undefined}
                onFocus={(event) => {
                  if (showingStoredKey) event.target.select();
                }}
                onChange={(event) => {
                  const next = event.target.value;
                  const apiKey = next === API_KEY_MASK ? '' : next;
                  if (apiKey !== draft.api_key) setTestResult(null);
                  setDraft((prev) => ({ ...prev, api_key: apiKey }));
                }}
              />
            )}
            <PropertyRow
              label={(
                <LabelWithInfo
                  label={t('aiModels.dialog.capabilities')}
                  info={t('aiModels.dialog.visionHint')}
                />
              )}
            >
              <Stack direction="row" spacing={1} alignItems="center">
                <Switch
                  size="small"
                  checked={draft.supports_vision}
                  onChange={(event) => setDraft((prev) => ({ ...prev, supports_vision: event.target.checked }))}
                />
                <Typography variant="body2" sx={{ fontSize: 13 }}>{t('aiModels.dialog.visionLabel')}</Typography>
              </Stack>
            </PropertyRow>
            <Stack direction="row" spacing={2} alignItems="flex-start">
              <PropertyRow
                label={(
                  <LabelWithInfo
                    label={t('aiModels.dialog.priceInput')}
                    info={t('aiModels.dialog.pricingHint')}
                  />
                )}
                sx={{ flex: 1 }}
              >
                <TextField
                  size="small"
                  variant="standard"
                  value={draft.price_input}
                  placeholder={t('aiModels.dialog.priceInputPlaceholder')}
                  error={priceInput === undefined}
                  sx={drawerFieldValueSx}
                  onChange={(event) => setDraft((prev) => ({ ...prev, price_input: event.target.value }))}
                />
              </PropertyRow>
              <PropertyRow
                label={(
                  <LabelWithInfo
                    label={t('aiModels.dialog.priceOutput')}
                    info={t('aiModels.dialog.pricingHint')}
                  />
                )}
                sx={{ flex: 1 }}
              >
                <TextField
                  size="small"
                  variant="standard"
                  value={draft.price_output}
                  placeholder={t('aiModels.dialog.priceOutputPlaceholder')}
                  error={priceOutput === undefined}
                  sx={drawerFieldValueSx}
                  onChange={(event) => setDraft((prev) => ({ ...prev, price_output: event.target.value }))}
                />
              </PropertyRow>
            </Stack>
            <Stack direction="row" spacing={2} alignItems="flex-start">
              <PropertyRow
                label={(
                  <LabelWithInfo
                    label={t('aiModels.dialog.priceCacheRead')}
                    info={t('aiModels.dialog.cacheReadHint')}
                  />
                )}
                sx={{ flex: 1 }}
              >
                <TextField
                  size="small"
                  variant="standard"
                  value={draft.price_cache_read}
                  placeholder={t('aiModels.dialog.priceCacheReadPlaceholder')}
                  error={priceCacheRead === undefined}
                  sx={drawerFieldValueSx}
                  onChange={(event) => setDraft((prev) => ({ ...prev, price_cache_read: event.target.value }))}
                />
              </PropertyRow>
              <PropertyRow
                label={(
                  <LabelWithInfo
                    label={t('aiModels.dialog.timeout')}
                    info={t('aiModels.dialog.timeoutHint', { max: timeoutMaxSeconds })}
                  />
                )}
                sx={{ flex: 1 }}
              >
                <TextField
                  size="small"
                  variant="standard"
                  value={draft.timeout_seconds}
                  placeholder={timeoutPlaceholder}
                  error={timeoutInvalid}
                  sx={drawerFieldValueSx}
                  onChange={(event) => setDraft((prev) => ({ ...prev, timeout_seconds: event.target.value }))}
                />
              </PropertyRow>
            </Stack>
            <Stack direction="row" spacing={2} alignItems="flex-start">
              <PropertyRow
                label={(
                  <LabelWithInfo
                    label={t('aiModels.dialog.reasoningEffort')}
                    info={t('aiModels.dialog.reasoningEffortHint')}
                  />
                )}
                sx={{ flex: 1 }}
              >
                <Tooltip title={effortTooltip} placement="top">
                  <Box component="span" sx={{ display: 'block' }}>
                    <Select
                      variant="standard"
                      displayEmpty
                      value={effortValue}
                      disabled={effortUnavailable}
                      sx={drawerSelectSx}
                      SelectDisplayProps={{ 'aria-label': t('aiModels.dialog.reasoningEffort') } as React.HTMLAttributes<HTMLDivElement>}
                      onChange={(event) => {
                        const reasoningEffort = event.target.value as AiReasoningEffort | '';
                        if (reasoningEffort !== draft.reasoning_effort) setTestResult(null);
                        setDraft((prev) => ({ ...prev, reasoning_effort: reasoningEffort }));
                      }}
                    >
                      <MenuItem value="" sx={drawerMenuItemSx}>{t('aiModels.dialog.reasoningEffortDefault')}</MenuItem>
                      {effortLevels.map((effort) => (
                        <MenuItem key={effort} value={effort} sx={drawerMenuItemSx}>
                          {t(`aiModels.dialog.reasoningEffortValues.${effort}`)}
                        </MenuItem>
                      ))}
                    </Select>
                  </Box>
                </Tooltip>
              </PropertyRow>
              <Box sx={{ flex: 1 }} />
            </Stack>
            <Box>
              <Button
                size="small"
                variant="action"
                disabled={testDisabled}
                onClick={handleTest}
              >
                {testMutation.isPending ? t('aiModels.dialog.testing') : t('aiModels.dialog.test')}
              </Button>
            </Box>
          </Stack>
        </KanapDialog>
      )}
    </Box>
  );
}
