import React from 'react';
import { TextField, Typography } from '@mui/material';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  installationAiApi,
  type InstallationAiState,
  type InstallationNumberSetting,
} from '../../ai/aiApi';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  SettingField,
  SettingsSection,
  type ConnectionTest,
  type SettingsAutosave,
} from '../../components/settings';
import { AGENT_NAME, PRODUCT_NAME } from '../../config/product';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useFieldDraft } from '../../hooks/useFieldDraft';
import { useLocale } from '../../i18n/useLocale';
import { useRequestedValue } from './useRequestedValue';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';

/** The query of the installation's AI settings; only the operator of the installation reads them. */
export const INSTALLATION_AI_QUERY_KEY = ['admin-installation-ai'] as const;

export function useInstallationAi(enabled: boolean) {
  return useQuery<InstallationAiState>({
    queryKey: INSTALLATION_AI_QUERY_KEY,
    queryFn: () => installationAiApi.get(),
    enabled,
  });
}

const MIB = 1024 * 1024;

type LimitKey = 'chat_max_tokens' | 'ticket_max_images' | 'ticket_max_image_bytes';

/** The three limits, in the order of the section; the image size is shown in MB, stored in bytes. */
const LIMITS: { key: LimitKey; label: string; scale: number }[] = [
  { key: 'chat_max_tokens', label: 'aiAdmin.limits.chatMaxTokens', scale: 1 },
  { key: 'ticket_max_images', label: 'aiAdmin.limits.ticketMaxImages', scale: 1 },
  { key: 'ticket_max_image_bytes', label: 'aiAdmin.limits.ticketMaxImageMb', scale: MIB },
];

/** As the former Kad page drew its number fields (retention, key lifetime). */
const NUMBER_FIELD_WIDTH = 240;

/** A value in the unit shown: whole, or with one decimal (a file value of the image size in bytes). */
function shownValue(value: number | null | undefined, scale: number, locale: string): string {
  if (value == null) return '';
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1, useGrouping: false }).format(value / scale);
}

type Parsed = { ok: true; value: number | null } | { ok: false };

/** Empty goes back to the file or the default (null); otherwise a whole number within the bounds. */
function parseLimit(text: string, setting: InstallationNumberSetting, scale: number): Parsed {
  const trimmed = text.trim();
  if (!trimmed) return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const value = Number(trimmed) * scale;
  if (setting.min != null && value < setting.min) return { ok: false };
  if (setting.max != null && value > setting.max) return { ok: false };
  return { ok: true, value };
}

function LimitField({
  name,
  label,
  scale,
  setting,
  autosave,
  onSaved,
}: {
  name: LimitKey;
  label: string;
  scale: number;
  setting: InstallationNumberSetting;
  autosave: SettingsAutosave;
  onSaved: (state: InstallationAiState) => void;
}) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const field = `installation.${name}`;
  // The file's value, locked; the value set here; empty while the default applies.
  const stored = setting.source === 'default' ? '' : shownValue(setting.value, scale, locale);
  const draft = useFieldDraft(stored);
  const [invalid, setInvalid] = React.useState(false);
  const storedHere = setting.source === 'database' ? setting.value : null;
  const requested = useRequestedValue(storedHere);

  const onChange = (text: string) => {
    draft.setDraft(text);
    const parsed = parseLimit(text, setting, scale);
    setInvalid(!parsed.ok);
    const value = parsed.ok ? parsed.value : null;
    // A value out of its bounds is never sent: the stored value stays, the bounds show under the field.
    autosave.type(field, !parsed.ok || value === requested.held() ? null : async () => {
      try {
        await requested.send(value, async () => onSaved(await installationAiApi.update({ [name]: value })));
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) draft.revert();
        throw failure;
      }
    });
  };

  const refusal = autosave.errorOf(field);
  const error = invalid
    ? t('aiAdmin.limits.outOfBounds', {
      min: shownValue(setting.min, scale, locale),
      max: shownValue(setting.max, scale, locale),
    })
    : refusal ? getApiErrorMessage(refusal, t, t('aiAdmin.messages.saveFailed')) : null;

  return (
    <SettingField label={label} error={error} locked={setting.locked}>
      {({ readOnly, aria }) => (
        <>
          <TextField
            variant="standard"
            value={draft.draft}
            placeholder={shownValue(setting.default, scale, locale)}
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
          {setting.file_unreadable && (
            <Typography sx={{ fontSize: 12, color: 'kanap.text.secondary', mt: 0.5 }}>
              {t('aiAdmin.limits.fileUnreadable')}
            </Typography>
          )}
        </>
      )}
    </SettingField>
  );
}

/**
 * The limits of the installation (the longest answer of Kad, the screenshots of a ticket and their
 * size), each saved on its own through the page's autosave. An empty field shows the default.
 */
export function AiLimitsSection({
  state,
  autosave,
  onSaved,
  tag,
}: {
  state: InstallationAiState;
  autosave: SettingsAutosave;
  onSaved: (state: InstallationAiState) => void;
  tag?: string;
}) {
  const { t } = useTranslation(['admin']);
  return (
    <SettingsSection variant="flat" title={t('aiAdmin.sections.limits')} tag={tag}>
      {LIMITS.map((limit) => (
        <LimitField
          key={limit.key}
          name={limit.key}
          label={t(limit.label, { agent: AGENT_NAME })}
          scale={limit.scale}
          setting={state.settings[limit.key]}
          autosave={autosave}
          onSaved={onSaved}
        />
      ))}
    </SettingsSection>
  );
}

/** The server refuses a secret while no encryption key is set. */
function encryptionRefused(error: unknown): boolean {
  return (error as { response?: { data?: { code?: string } } })?.response?.data?.code === 'settings_encryption_unavailable';
}

/**
 * The Brave Search key of the installation: tested on the value typed (else the key that applies),
 * saved with Save. "Replace" then an empty field removes the saved key. A key set in the
 * configuration file is shown locked; Test stays.
 */
export function WebSearchKeyCard({
  state,
  onSaved,
  tag,
}: {
  state: InstallationAiState;
  onSaved: (state: InstallationAiState) => void | Promise<void>;
  tag?: string;
}) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const setting = state.settings.web_search_api_key;
  const [typed, setTyped] = React.useState('');
  const [replacing, setReplacing] = React.useState(false);
  const [saveCount, setSaveCount] = React.useState(0);
  const [sessionTest, setSessionTest] = React.useState<ConnectionTest | null>(null);
  const [notice, setNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const key = typed.trim();
  // Replace, then an empty field: Save removes the key saved here.
  const clearing = replacing && !key && setting.source === 'database';
  const dirty = !!key || clearing;
  const encryptionMissing = !state.encryption_available;

  const edit = (value: string) => {
    setTyped(value);
    setNotice(null);
    setSessionTest(null);
  };

  // Back to the saved key: masked, with Replace (the field remounts on the new key).
  const cancel = () => {
    setTyped('');
    setReplacing(false);
    setNotice(null);
    setSessionTest(null);
    setSaveCount((count) => count + 1);
  };
  const canCancel = !!typed || replacing;

  const saveMutation = useMutation({
    mutationFn: () => installationAiApi.update({ web_search_api_key: key || null }),
    onMutate: () => setNotice(null),
    onSuccess: async (next) => {
      setTyped('');
      setReplacing(false);
      setSaveCount((count) => count + 1);
      setNotice({ tone: 'success', text: t('aiAdmin.messages.settingsSaved') });
      await onSaved(next);
    },
    onError: (error: unknown) => {
      setNotice({
        tone: 'error',
        text: encryptionRefused(error) ? t('aiModels.secretNotWritable') : getApiErrorMessage(error, t, t('aiAdmin.messages.saveFailed')),
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: () => installationAiApi.testWebSearchKey(key || null),
    onMutate: () => {
      setNotice(null);
      setSessionTest(null);
    },
    onSuccess: (result) => {
      setSessionTest({
        ok: result.ok,
        tested_at: new Date().toISOString(),
        ...(result.ok
          ? (result.latency_ms != null ? { detail: t('integrations.latency', { ms: result.latency_ms }) } : {})
          : { cause: t('aiAdmin.webSearchKey.testFailed') }),
      });
    },
    onError: (error: unknown) => {
      setSessionTest({
        ok: false,
        tested_at: new Date().toISOString(),
        cause: getApiErrorMessage(error, t, t('aiAdmin.webSearchKey.testFailed')),
      });
    },
  });

  const fieldLabel = t('aiAdmin.webSearchKey.field');
  return (
    <ConnectionCard
      title={t('aiAdmin.webSearchKey.title')}
      tag={tag}
      configured={setting.has_value}
      dirty={dirty}
      sessionTest={sessionTest}
      testing={testMutation.isPending}
      saving={saveMutation.isPending}
      onTest={() => testMutation.mutate()}
      testDisabled={!key && !setting.has_value}
      onSave={() => saveMutation.mutate()}
      saveDisabled={!!key && encryptionMissing}
      onCancel={canCancel ? cancel : undefined}
      source={setting.locked ? 'file' : 'screen'}
      fileHint={t('aiAdmin.webSearchKey.fileHint', { product: PRODUCT_NAME })}
      notice={notice || (encryptionMissing && !setting.locked) ? (
        <>
          {notice ? <ConnectionNotice tone={notice.tone}>{notice.text}</ConnectionNotice> : null}
          {encryptionMissing && !setting.locked && notice?.text !== t('aiModels.secretNotWritable') ? (
            <ConnectionNotice tone="error">{t('aiModels.secretNotWritable')}</ConnectionNotice>
          ) : null}
        </>
      ) : undefined}
    >
      {({ locked }) => (
        <ConnectionSecretField
          key={saveCount}
          label={fieldLabel}
          hint={t('aiAdmin.webSearchKey.hint')}
          stored={setting.has_value}
          value={typed}
          onChange={edit}
          onReplace={() => setReplacing(true)}
          onCancel={canCancel ? cancel : undefined}
          locked={locked}
          error={setting.stored_unreadable && !key ? t('aiAdmin.webSearchKey.storedUnreadable') : null}
        />
      )}
    </ConnectionCard>
  );
}
