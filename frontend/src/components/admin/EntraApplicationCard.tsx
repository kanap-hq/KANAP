import React from 'react';
import { Button, TextField } from '@mui/material';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useKanapDialogs } from '../design';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  SettingField,
  type ConnectionTest,
} from '../settings';
import { useFeatures } from '../../config/FeaturesContext';
import { PRODUCT_NAME } from '../../config/product';
import { getApiErrorCode } from '../../utils/apiErrorMessage';

type Source = 'file' | 'database' | 'default';

type ValueSetting = { value: string | null; default: string | null; source: Source; locked: boolean; file_unreadable: boolean; max_length?: number };
type SecretSetting = { has_value: boolean; stored_unreadable: boolean; source: Source; locked: boolean; file_unreadable: boolean; max_length?: number };

/** The Microsoft application of the installation, as `GET admin/installation/entra` returns it: never the secret. */
export type EntraApplicationState = {
  encryption_available: boolean;
  settings: { client_id: ValueSetting; client_secret: SecretSetting; authority: ValueSetting; redirect_uri: ValueSetting };
};

type SettingKey = keyof EntraApplicationState['settings'];
type Payload = Partial<Record<SettingKey, string | null>>;

/** The answer of a test: what was checked, and on a failure its code and Microsoft's own words. */
type TestResult = { ok: boolean; checked: 'token' | 'metadata' | null; code?: string; microsoft_error?: string; tested_at: string };

export const ENTRA_APPLICATION_QUERY_KEY = ['admin-installation-entra'] as const;

const entraApplicationApi = {
  get: async (): Promise<EntraApplicationState> => (await api.get('/admin/installation/entra')).data,
  update: async (payload: Payload): Promise<EntraApplicationState> => (await api.patch('/admin/installation/entra', payload)).data,
  test: async (payload: Payload): Promise<TestResult> => (await api.post('/admin/installation/entra/test', payload)).data,
};

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** The variable of the file each setting reads. */
const VARIABLES: Record<SettingKey, string> = {
  client_id: 'ENTRA_CLIENT_ID',
  client_secret: 'ENTRA_CLIENT_SECRET',
  authority: 'ENTRA_AUTHORITY',
  redirect_uri: 'ENTRA_REDIRECT_URI',
};

type Form = { clientId: string; authority: string; redirectUri: string; secret: string };

/** What the screen sets: the value stored here, else empty (the default applies). */
function storedText(setting: ValueSetting): string {
  return setting.source === 'database' && setting.value != null ? setting.value : '';
}

function formOf(state: EntraApplicationState): Form {
  const s = state.settings;
  return { clientId: storedText(s.client_id), authority: storedText(s.authority), redirectUri: storedText(s.redirect_uri), secret: '' };
}

/** A text over its longest value: refused on the screen, never sent. */
function tooLong(text: string, setting: { max_length?: number }): boolean {
  return setting.max_length != null && text.trim().length > setting.max_length;
}

/** The sentence of a refused request: a code the screen knows, else `fallback`. Past a rate limit, to wait. */
function screenMessage(error: unknown, t: Translate, fallback: string): string {
  if ((error as { response?: { status?: number } })?.response?.status === 429) return t('errors:rate_limited');
  const code = getApiErrorCode({ response: (error as NonNullable<Parameters<typeof getApiErrorCode>[0]> | null)?.response });
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(code) ? t(`errors:${code}`, { defaultValue: fallback }) : fallback;
}

/** A refusal tied to a setting of the card (400 with `setting`), else null. */
function refusedSetting(error: unknown): SettingKey | null {
  const response = (error as { response?: { status?: number; data?: { setting?: unknown } } })?.response;
  const setting = response?.status === 400 ? response.data?.setting : null;
  return typeof setting === 'string' && setting in VARIABLES ? (setting as SettingKey) : null;
}

/** A test as the card shows it: what was checked, or the cause in words with Microsoft's own sentence. */
function cardTestOf(result: TestResult, t: Translate): ConnectionTest {
  if (result.ok) {
    return { ok: true, tested_at: result.tested_at, detail: t(result.checked === 'token' ? 'auth.application.testToken' : 'auth.application.testMetadata') };
  }
  const cause = t(`errors:${result.code ?? 'entra_test_refused'}`, { defaultValue: t('errors:entra_test_refused') });
  return { ok: false, tested_at: result.tested_at, cause: result.microsoft_error ? `${cause} (${result.microsoft_error})` : cause };
}

/**
 * The Microsoft Entra application of the installation, on the Authentication page, for the operator
 * of the installation on site (design: settings-pages.md §6). Four fields saved with Save; Test
 * tries the values on screen. When the configuration file sets one of the four variables, the
 * card is locked on the file's values and says which ones the file misses; Test stays. The secret
 * is never read back and goes only to the authority it was saved for: another authority asks for
 * it again. While nothing is set, here or in the file, the card is its state and "Set up"
 * (`otherSignIn`: people sign in with another provider, the button steps back).
 */
export default function EntraApplicationCard({ otherSignIn = false }: { otherSignIn?: boolean }) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const { refresh } = useFeatures();
  const queryClient = useQueryClient();
  const dialogs = useKanapDialogs();
  const query = useQuery<EntraApplicationState>({ queryKey: ENTRA_APPLICATION_QUERY_KEY, queryFn: entraApplicationApi.get });
  const state = query.data;
  const stored = React.useMemo(() => (state ? formOf(state) : null), [state]);
  const [form, setForm] = React.useState<Form | null>(null);
  const [secretKey, setSecretKey] = React.useState(0);
  const [replacing, setReplacing] = React.useState(false);
  const [sessionTest, setSessionTest] = React.useState<ConnectionTest | null>(null);
  const [errors, setErrors] = React.useState<Partial<Record<SettingKey, string>>>({});
  const [notice, setNotice] = React.useState<string | null>(null);
  const [settingUp, setSettingUp] = React.useState(false);

  const current = form ?? stored;

  const saveMutation = useMutation({
    mutationFn: (payload: Payload) => entraApplicationApi.update(payload),
    onMutate: () => {
      setErrors({});
      setNotice(null);
    },
    onSuccess: async (next) => {
      queryClient.setQueryData(ENTRA_APPLICATION_QUERY_KEY, next);
      setForm(null);
      setReplacing(false);
      setSettingUp(false);
      setSecretKey((key) => key + 1);
      // The sign-in page, the menu and the workspace's connection card follow without a reload.
      await refresh();
    },
    onError: (error: unknown) => refused(error, t('auth.application.saveFailed')),
  });

  const testMutation = useMutation({
    mutationFn: (payload: Payload) => entraApplicationApi.test(payload),
    onMutate: () => {
      setErrors({});
      setNotice(null);
      setSessionTest(null);
    },
    onSuccess: (result) => setSessionTest(cardTestOf(result, t)),
    onError: (error: unknown) => {
      const message = screenMessage(error, t, t('auth.application.testFailed'));
      const setting = refusedSetting(error);
      if (setting) setErrors({ [setting]: message });
      else setSessionTest({ ok: false, tested_at: new Date().toISOString(), cause: message });
    },
  });

  function refused(error: unknown, fallback: string) {
    const message = screenMessage(error, t, fallback);
    const setting = refusedSetting(error);
    if (setting) setErrors({ [setting]: message });
    else setNotice(message);
  }

  if (!state || !current || !stored) {
    return (
      <ConnectionCard
        title={t('auth.application.title')}
        tag={t('aiAdmin.installationTag')}
        configured={false}
        dirty={false}
        loading={query.isLoading}
        error={query.isError ? screenMessage(query.error, t, t('auth.application.loadFailed')) : undefined}
      >
        {null}
      </ConnectionCard>
    );
  }

  const s = state.settings;
  const locked = s.client_id.locked;
  const secret = s.client_secret;
  const typed = current.secret.trim();
  const edit = (field: keyof Form, value: string, key: SettingKey) => {
    setForm({ ...current, [field]: value });
    setSessionTest(null);
    setNotice(null);
    setErrors((existing) => ({ ...existing, [key]: undefined }));
  };

  const changed = {
    client_id: current.clientId.trim() !== stored.clientId,
    authority: current.authority.trim() !== stored.authority,
    redirect_uri: current.redirectUri.trim() !== stored.redirectUri,
  };
  const anySaved = [s.client_id, s.authority, s.redirect_uri].some((setting) => setting.source === 'database')
    || (secret.source === 'database' && secret.has_value) || secret.stored_unreadable;
  const anySet = locked || anySaved || secret.locked || s.authority.locked || s.redirect_uri.locked;

  if (!anySet && !settingUp) {
    return (
      <ConnectionCard
        title={t('auth.application.title')}
        tag={t('aiAdmin.installationTag')}
        configured={false}
        dirty={false}
        status={{ tone: 'neutral', text: t('auth.oidc.status.notSetUp') }}
        actions={<Button variant={otherSignIn ? 'action' : 'action-primary'} onClick={() => setSettingUp(true)}>{t('auth.oidc.setUp')}</Button>}
      >
        {null}
      </ConnectionCard>
    );
  }

  // Every field emptied: Save removes the application, once confirmed.
  const removing = !locked && anySaved && !current.clientId.trim() && !current.authority.trim() && !current.redirectUri.trim() && !typed;
  // The secret was saved for another authority than the one on screen: the server drops it.
  const addressChanged = !locked && !removing && secret.has_value
    && current.authority.trim().toLowerCase() !== (s.authority.value ?? '').trim().toLowerCase();
  const textTooLong = !locked && (tooLong(current.clientId, s.client_id) || tooLong(current.authority, s.authority) || tooLong(current.redirectUri, s.redirect_uri));
  const secretTooLong = tooLong(typed, secret);
  const dirty = Object.values(changed).some(Boolean) || !!typed;

  const savePayload = (): Payload => {
    if (removing) return { client_id: null, client_secret: null, authority: null, redirect_uri: null };
    const payload: Payload = {};
    if (changed.client_id) payload.client_id = current.clientId.trim() || null;
    if (changed.authority) payload.authority = current.authority.trim() || null;
    if (changed.redirect_uri) payload.redirect_uri = current.redirectUri.trim() || null;
    // A new secret comes with the authority it is entered for.
    if (typed) Object.assign(payload, { authority: current.authority.trim() || null, client_secret: typed });
    return payload;
  };

  // The values on screen, saved or not; a card set in the file is tested on the file's values.
  const testPayload = (): Payload => (locked ? {} : {
    client_id: current.clientId.trim() || null,
    authority: current.authority.trim() || null,
    redirect_uri: current.redirectUri.trim() || null,
    ...(typed ? { client_secret: typed } : {}),
  });

  const save = async () => {
    if (removing) {
      const confirmed = await dialogs.confirm({
        title: t('auth.application.removeTitle'),
        message: t('auth.application.removeMessage'),
        confirmLabel: t('common:buttons.remove'),
        intent: 'danger',
      });
      if (!confirmed) return;
    }
    saveMutation.mutate(savePayload());
  };

  const cancel = () => {
    setForm(null);
    setSettingUp(false);
    setReplacing(false);
    setSessionTest(null);
    setErrors({});
    setNotice(null);
    setSecretKey((key) => key + 1);
  };

  // The file sets part of the application: what it misses, by variable.
  const missing = locked
    ? (Object.keys(VARIABLES) as SettingKey[]).filter((key) => (key === 'client_secret' ? !secret.has_value : s[key].value == null)).map((key) => VARIABLES[key])
    : [];

  const secretError = errors.client_secret
    ?? (secretTooLong ? t('emailSettings.tooLong', { max: secret.max_length }) : null)
    ?? (typed && !state.encryption_available ? t('errors:settings_encryption_unavailable') : null)
    ?? (secret.stored_unreadable && !typed && !locked && !removing ? t('auth.application.secretUnreadable') : null);

  const text = (key: Exclude<SettingKey, 'client_secret'>, field: 'clientId' | 'authority' | 'redirectUri', placeholder?: string) => {
    const setting = s[key];
    const label = t(`auth.application.${field}`);
    return (
      <SettingField
        label={label}
        hint={t(`auth.application.${field}Hint`)}
        error={!locked && tooLong(current[field], setting) ? t('emailSettings.tooLong', { max: setting.max_length }) : errors[key] ?? null}
      >
        {({ readOnly, aria }) => (
          <TextField
            variant="standard"
            value={locked ? setting.value ?? '' : current[field]}
            placeholder={placeholder}
            onChange={(event) => edit(field, event.target.value, key)}
            error={!!errors[key]}
            fullWidth
            // The person has just opened the form: "Set up" is gone from under the cursor.
            autoFocus={settingUp && key === 'client_id'}
            InputProps={{ readOnly: readOnly || locked }}
            inputProps={{ 'aria-label': label, maxLength: setting.max_length, ...aria }}
            sx={{ maxWidth: 480 }}
          />
        )}
      </SettingField>
    );
  };

  const noticeText = missing.length > 0 ? t('auth.application.fileMissing', { names: missing.join(', ') }) : notice;

  return (
    <ConnectionCard
      title={t('auth.application.title')}
      tag={t('aiAdmin.installationTag')}
      configured={s.client_id.source === 'database' && !!s.client_id.value}
      dirty={dirty}
      sessionTest={sessionTest}
      testing={testMutation.isPending}
      saving={saveMutation.isPending}
      onTest={() => testMutation.mutate(testPayload())}
      testDisabled={!locked && (textTooLong || secretTooLong || !current.clientId.trim() || !current.authority.trim()
        || (!typed && (!secret.has_value || addressChanged)))}
      onSave={() => void save()}
      saveDisabled={textTooLong || secretTooLong || (!!typed && !state.encryption_available) || (addressChanged && !typed)}
      removable={!locked && secret.stored_unreadable && !typed}
      onCancel={dirty || replacing || settingUp ? cancel : undefined}
      source={locked ? 'file' : 'screen'}
      fileHint={t('auth.application.fileHint', { product: PRODUCT_NAME })}
      notice={noticeText ? <ConnectionNotice tone="error">{noticeText}</ConnectionNotice> : undefined}
    >
      {text('client_id', 'clientId', '00000000-0000-0000-0000-000000000000')}
      <ConnectionSecretField
        key={secretKey}
        label={t('auth.application.clientSecret')}
        hint={state.encryption_available
          ? t('auth.application.clientSecretHint')
          : `${t('auth.application.clientSecretHint')} ${t('emailSettings.encryptionHint', { product: PRODUCT_NAME })}`}
        // The field shows what Save sends: a typed secret keeps it open.
        stored={secret.has_value && !typed}
        value={current.secret}
        onChange={(value) => edit('secret', value, 'client_secret')}
        addressChanged={addressChanged}
        locked={locked}
        error={secretError}
        onReplace={() => setReplacing(true)}
        onCancel={() => {
          setForm({ ...current, secret: '' });
          setReplacing(false);
          setSecretKey((key) => key + 1);
        }}
      />
      {text('authority', 'authority', 'https://login.microsoftonline.com/<tenant-id>')}
      {/* Empty: the default, in grey (the address of the installation followed by the callback path). */}
      {text('redirect_uri', 'redirectUri', s.redirect_uri.default ?? undefined)}
    </ConnectionCard>
  );
}
