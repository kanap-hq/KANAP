import React from 'react';
import { FormControlLabel, Radio, RadioGroup, TextField } from '@mui/material';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  ConnectionSwitchField,
  SettingField,
  SettingsPage,
  connectionValueMissing,
  type ConnectionStatus,
  type ConnectionTest,
} from '../../components/settings';
import { useKanapDialogs } from '../../components/design';
import { useFeatures } from '../../config/FeaturesContext';
import { PRODUCT_NAME } from '../../config/product';
import { getApiErrorCode } from '../../utils/apiErrorMessage';
import {
  installationEmailApi,
  type EmailSecretSetting,
  type EmailSettingKey,
  type EmailSettingsPayload,
  type EmailValueSetting,
  type InstallationEmailState,
} from './installationEmailApi';

/** The query of the installation's e-mail settings; only the operator of the installation reads them. */
export const INSTALLATION_EMAIL_QUERY_KEY = ['admin-installation-email'] as const;

type Provider = 'smtp' | 'resend';

type FieldErrors = Partial<Record<EmailSettingKey, string>>;

type Translate = (key: string, options?: Record<string, unknown>) => string;

/** What the screen sets for a value: the value stored here, else empty (the file or the default applies). */
function storedText(setting: EmailValueSetting<string | number> | undefined): string {
  return setting?.source === 'database' && setting.value != null ? String(setting.value) : '';
}

/** What a locked card shows: the value that applies (the file's, else the default). */
function appliedText(setting: EmailValueSetting<string | number> | undefined): string {
  return setting?.value != null ? String(setting.value) : '';
}

/** A host name as the server compares it: without case or surrounding spaces. */
function sameHost(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** A refusal of the server tied to a setting of the card (400 with `setting`), else null. */
function refusedSetting(error: unknown): EmailSettingKey | null {
  const response = (error as { response?: { status?: number; data?: { setting?: unknown } } })?.response;
  return response?.status === 400 && typeof response.data?.setting === 'string' ? (response.data.setting as EmailSettingKey) : null;
}

/** A text typed over its longest value (a secret, or a text pasted past its bound): refused on the screen, never sent. */
function tooLong(typed: string, setting: EmailSecretSetting | EmailValueSetting<string> | undefined): boolean {
  return setting?.max_length != null && typed.trim().length > setting.max_length;
}

/**
 * The sentence of a failed request in the words of the screen: past a rate limit, to wait; a code
 * the screen knows, its sentence; anything else (no answer, a 5xx, an unknown code), the screen's
 * `fallback`. The server's own text never shows.
 */
function screenMessage(error: unknown, t: Translate, fallback: string): string {
  if ((error as { response?: { status?: number } })?.response?.status === 429) return t('errors:rate_limited');
  // The answer's own code: axios gives every failed request one of its own (`ERR_BAD_REQUEST`).
  const code = getApiErrorCode({ response: (error as NonNullable<Parameters<typeof getApiErrorCode>[0]> | null)?.response });
  return /^[A-Za-z][A-Za-z0-9_]*$/.test(code) ? t(`errors:${code}`, { defaultValue: fallback }) : fallback;
}

/** The sentence of a test that failed with a code, the general one for a code the screen does not know. */
function testCause(code: string | undefined, t: Translate): string {
  const fallback = t('errors:email_test_failed');
  return code ? t(`errors:${code}`, { defaultValue: fallback }) : fallback;
}

/** A test as the card keeps it: `redirected` when EMAIL_OVERRIDE sent the message elsewhere. */
type CardTest = ConnectionTest & { redirected?: boolean };

/** The card's own state of a test: green once a test message left, as the card says it. */
function testStatus(test: CardTest | null, testing: boolean, t: Translate): ConnectionStatus | undefined {
  if (testing || !test?.ok) return undefined;
  return { tone: 'success', text: t(test.redirected ? 'emailSettings.testSentOverride' : 'emailSettings.testSent') };
}

/** The answer of a test as the card keeps it. */
function cardTestOf(result: { ok: boolean; code?: string; redirected?: boolean; tested_at: string }, t: Translate): CardTest {
  return result.ok
    ? { ok: true, tested_at: result.tested_at, redirected: !!result.redirected }
    : { ok: false, tested_at: result.tested_at, cause: testCause(result.code, t) };
}

/**
 * The removal confirmation of a card, one at a time: a second click on Save while it is open asks
 * nothing more. Resolves to whether the removal was confirmed.
 */
function useRemovalConfirm() {
  const dialogs = useKanapDialogs();
  const { t } = useTranslation(['admin', 'common']);
  const open = React.useRef(false);
  return async (name: string, message: string): Promise<boolean> => {
    if (open.current) return false;
    open.current = true;
    try {
      return await dialogs.confirm({
        title: t('integrations.removeConnection.title', { name }),
        message,
        confirmLabel: t('common:buttons.remove'),
        intent: 'danger',
      });
    } finally {
      open.current = false;
    }
  };
}

/** Runs a save or a test, and sorts its refusal: under the field it names, else for the card. */
function useCardErrors() {
  const [errors, setErrors] = React.useState<FieldErrors>({});
  const [notice, setNotice] = React.useState<string | null>(null);
  const clear = (key?: EmailSettingKey) => {
    setNotice(null);
    if (key) setErrors((current) => ({ ...current, [key]: undefined }));
    else setErrors({});
  };
  return { errors, notice, setErrors, setNotice, clear };
}

type CardProps = {
  state: InstallationEmailState;
  /** On site the provider is chosen and saved with the card; in the cloud Resend is the only one. */
  site: boolean;
  /** The choice above the card differs from the provider saved. */
  providerChanged: boolean;
  onSaved: (state: InstallationEmailState) => Promise<void>;
};

type SmtpForm = { host: string; port: string; secure: boolean | null; user: string; from: string; password: string };

function smtpFormOf(state: InstallationEmailState): SmtpForm {
  const s = state.settings;
  return {
    host: storedText(s.smtp_host),
    port: storedText(s.smtp_port),
    // A saved mode equal to the saved port's own mode reads as following the port.
    secure: s.smtp_secure?.source === 'database' && !!s.smtp_secure.value !== ((s.smtp_port?.value ?? 587) === 465)
      ? !!s.smtp_secure.value
      : null,
    user: storedText(s.smtp_user),
    from: storedText(s.smtp_from),
    password: '',
  };
}

/**
 * The SMTP server (on site): address, port, implicit TLS, user, password, sender. The password
 * goes only to the server, port and TLS mode it was saved for: changing one of them asks for it
 * again, and a new password is always sent with them.
 */
function SmtpCard({ state, site, providerChanged, onSaved }: CardProps) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const s = state.settings;
  const host = s.smtp_host!;
  const port = s.smtp_port!;
  const secure = s.smtp_secure!;
  const user = s.smtp_user!;
  const password = s.smtp_password!;
  const from = s.smtp_from!;
  const locked = host.locked;
  const stored = React.useMemo(() => smtpFormOf(state), [state]);
  const [form, setForm] = React.useState<SmtpForm>(stored);
  const [secretKey, setSecretKey] = React.useState(0);
  const [replacing, setReplacing] = React.useState(false);
  const [sessionTest, setSessionTest] = React.useState<CardTest | null>(null);
  const card = useCardErrors();
  const confirmRemoval = useRemovalConfirm();

  const edit = <K extends keyof SmtpForm>(field: K, value: SmtpForm[K], key: EmailSettingKey) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSessionTest(null);
    card.clear(key);
    // The user and the password hold each other: a refusal of one goes when the other changes.
    if (key === 'smtp_user') card.clear('smtp_password');
    if (key === 'smtp_password') card.clear('smtp_user');
    // A server needs a sender: that refusal goes when the address changes too.
    if (key === 'smtp_host') card.clear('smtp_from');
  };

  const portText = form.port.trim();
  const portValue = portText === '' ? null : /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
  const portMin = port.min ?? 1;
  const portMax = port.max ?? 65_535;
  const portInvalid = portValue !== null && (!Number.isInteger(portValue) || portValue < portMin || portValue > portMax);
  const portApplied = portValue ?? port.default ?? 587;
  // Implicit TLS by default on port 465, as the server reads it.
  const secureByPort = portApplied === 465;
  const secureApplied = form.secure ?? secureByPort;
  // Only a TLS mode contrary to the port is kept; the port's own mode is sent as null (it follows the port).
  const secureSent = form.secure === null || form.secure === secureByPort ? null : form.secure;
  const typed = form.password.trim();
  const userSet = !!form.user.trim();
  const passwordStored = password.has_value;
  // The saved server address emptied: Save removes the whole card, once confirmed.
  const removing = !locked && !!stored.host && !form.host.trim();
  // The password was saved for another server, port or TLS mode than the one on screen.
  const addressChanged = !locked && !removing && passwordStored && (
    !sameHost(form.host, host.value ?? '') || portApplied !== port.value || secureApplied !== secure.value
  );
  // Emptying the user always removes the saved password with it, readable or not: the server keeps
  // them together. The field stays open (no dots) while the user is empty, typed into or not.
  const userEmptied = !locked && !!stored.user && !userSet;
  const passwordSaved = passwordStored || password.stored_unreadable;
  const passwordRemoved = (userEmptied || removing) && passwordSaved;
  const clearsPassword = userEmptied && !typed;
  const passwordTooLong = tooLong(typed, password);
  // A user name needs a password: none typed, none saved that still applies.
  const passwordMissing = !locked && !removing && userSet && !typed && !passwordStored;
  // A password needs a user name.
  const userMissing = !locked && !removing && !userSet && !!typed;
  // A server needs a sender.
  const fromMissing = !locked && !!form.host.trim() && !form.from.trim();
  const textTooLong = !locked && (tooLong(form.host, host) || tooLong(form.user, user) || tooLong(form.from, from));

  const changed: Partial<Record<EmailSettingKey, boolean>> = {
    smtp_host: form.host.trim() !== stored.host,
    smtp_port: portText !== stored.port,
    // Also when a mode saved explicitly no longer matches what the screen applies (a new port).
    smtp_secure: secureSent !== stored.secure || (secure.source === 'database' && secureApplied !== secure.value),
    smtp_user: form.user.trim() !== stored.user,
    smtp_from: form.from.trim() !== stored.from,
  };
  const cardDirty = Object.values(changed).some(Boolean) || !!typed;
  const dirty = cardDirty || providerChanged;

  /** The destination of the password as on screen; null: the default. */
  const destination = (): EmailSettingsPayload => ({ smtp_host: form.host.trim() || null, smtp_port: portValue, smtp_secure: secureSent });

  const savePayload = (): EmailSettingsPayload => {
    // The removal: the whole card empty, the provider as it is.
    if (removing) {
      return { smtp_host: null, smtp_port: null, smtp_secure: null, smtp_user: null, smtp_password: null, smtp_from: null };
    }
    const payload: EmailSettingsPayload = site ? { provider: 'smtp' } : {};
    if (changed.smtp_host) payload.smtp_host = form.host.trim() || null;
    if (changed.smtp_port) payload.smtp_port = portValue;
    if (changed.smtp_secure) payload.smtp_secure = secureSent;
    if (changed.smtp_user) payload.smtp_user = form.user.trim() || null;
    if (changed.smtp_from) payload.smtp_from = form.from.trim() || null;
    // A new password comes with its destination; an absent one keeps the saved password.
    if (typed) Object.assign(payload, destination(), { smtp_password: typed });
    else if (clearsPassword) payload.smtp_password = null;
    return payload;
  };

  // The values on screen, saved or not; a card set in the file is tested on the file's values.
  const testPayload = (): EmailSettingsPayload => {
    if (locked) return {};
    return {
      ...(site ? { provider: 'smtp' } : {}),
      ...destination(),
      smtp_user: form.user.trim() || null,
      smtp_from: form.from.trim() || null,
      ...(typed ? { smtp_password: typed } : clearsPassword ? { smtp_password: null } : {}),
    };
  };

  const refused = (error: unknown, fallback: string): string | null => {
    const setting = refusedSetting(error);
    const message = screenMessage(error, t, fallback);
    if (setting && setting in s && setting !== 'provider') {
      card.setErrors((current) => ({ ...current, [setting]: message }));
      return null;
    }
    return message;
  };

  const saveMutation = useMutation({
    mutationFn: () => installationEmailApi.update(savePayload()),
    onMutate: () => card.clear(),
    onSuccess: async (next) => {
      await onSaved(next);
    },
    onError: (error: unknown) => {
      const message = refused(error, t('emailSettings.saveFailed'));
      if (message) card.setNotice(message);
    },
  });

  const testMutation = useMutation({
    mutationFn: () => installationEmailApi.test(testPayload()),
    onMutate: () => {
      card.clear();
      setSessionTest(null);
    },
    onSuccess: (result) => setSessionTest(cardTestOf(result, t)),
    onError: (error: unknown) => {
      const message = refused(error, t('emailSettings.testFailed'));
      if (message) setSessionTest({ ok: false, tested_at: new Date().toISOString(), cause: message });
    },
  });

  // A user name without a password, a password without a user name, or a server without a sender
  // is refused here, under the field to fill: nothing is sent. An emptied address asks first.
  const save = async () => {
    if (removing) {
      if (await confirmRemoval(t('emailSettings.smtp.title'), t('emailSettings.smtp.removeMessage'))) saveMutation.mutate();
      return;
    }
    if (passwordMissing) {
      card.setErrors((current) => ({ ...current, smtp_password: t('errors:email_smtp_password_required') }));
      return;
    }
    if (userMissing) {
      card.setErrors((current) => ({ ...current, smtp_user: t('errors:email_smtp_user_required') }));
      return;
    }
    if (fromMissing) {
      card.setErrors((current) => ({ ...current, smtp_from: t('errors:email_smtp_from_required') }));
      return;
    }
    saveMutation.mutate();
  };

  const cancel = () => {
    setForm(stored);
    setReplacing(false);
    setSessionTest(null);
    card.clear();
    setSecretKey((key) => key + 1);
  };

  const passwordError = card.errors.smtp_password
    ?? (passwordTooLong ? t('emailSettings.tooLong', { max: password.max_length }) : null)
    ?? (typed && !state.encryption_available ? t('errors:settings_encryption_unavailable') : null)
    ?? (password.stored_unreadable && !typed && !locked && !passwordRemoved ? t('emailSettings.smtp.passwordUnreadable') : null);

  const missing = locked
    ? (host.value == null ? t('emailSettings.smtp.fileMissingHost') : from.value == null ? t('emailSettings.smtp.fileMissingFrom') : null)
    : null;

  const text = (key: 'smtp_host' | 'smtp_user' | 'smtp_from', field: 'host' | 'user' | 'from', setting: EmailValueSetting<string>, label: string, hint: string, placeholder?: string) => (
    <SettingField
      label={label}
      hint={hint}
      error={!locked && tooLong(form[field], setting) ? t('emailSettings.tooLong', { max: setting.max_length }) : card.errors[key] ?? null}
    >
      {({ readOnly, aria }) => (
        <TextField
          variant="standard"
          value={locked ? appliedText(setting) : form[field]}
          placeholder={placeholder}
          onChange={(event) => edit(field, event.target.value, key)}
          error={!!card.errors[key]}
          fullWidth
          InputProps={{ readOnly: readOnly || locked }}
          inputProps={{ 'aria-label': label, maxLength: setting.max_length, ...aria }}
          sx={{ maxWidth: 480 }}
        />
      )}
    </SettingField>
  );

  return (
    <ConnectionCard
      title={t('emailSettings.smtp.title')}
      configured={!!host.value && host.source === 'database'}
      dirty={dirty}
      sessionTest={sessionTest}
      status={testStatus(sessionTest, testMutation.isPending, t)}
      testing={testMutation.isPending}
      saving={saveMutation.isPending}
      onTest={() => testMutation.mutate()}
      testDisabled={!locked && (portInvalid || passwordTooLong || textTooLong || connectionValueMissing(form.host, userSet
        ? { stored: passwordStored, typed: form.password, addressChanged }
        : undefined))}
      onSave={() => void save()}
      // A removal sends the card empty: a password typed meanwhile would not go, so Save waits.
      saveDisabled={portInvalid || passwordTooLong || textTooLong || (!!typed && !state.encryption_available) || (addressChanged && userSet && !typed) || (removing && !!typed)}
      onCancel={cardDirty || replacing ? cancel : undefined}
      source={locked ? 'file' : 'screen'}
      fileHint={t('emailSettings.smtp.fileHint', { product: PRODUCT_NAME })}
      notice={missing || card.notice ? <ConnectionNotice tone="error">{missing ?? card.notice}</ConnectionNotice> : undefined}
    >
      {text('smtp_host', 'host', host, t('emailSettings.smtp.host'), t('emailSettings.smtp.hostHint'), t('emailSettings.smtp.hostPlaceholder'))}
      <SettingField
        label={t('emailSettings.smtp.port')}
        hint={t('emailSettings.smtp.portHint')}
        error={portInvalid ? t('emailSettings.smtp.portInvalid', { min: portMin, max: portMax }) : card.errors.smtp_port ?? null}
      >
        {({ readOnly, aria }) => (
          <TextField
            variant="standard"
            value={locked ? appliedText(port) : form.port}
            placeholder={port.default != null ? String(port.default) : undefined}
            onChange={(event) => edit('port', event.target.value, 'smtp_port')}
            error={portInvalid || !!card.errors.smtp_port}
            InputProps={{ readOnly: readOnly || locked }}
            inputProps={{ 'aria-label': t('emailSettings.smtp.port'), inputMode: 'numeric', ...aria }}
            sx={{ width: 240 }}
          />
        )}
      </SettingField>
      <ConnectionSwitchField
        label={t('emailSettings.smtp.secure')}
        hint={t('emailSettings.smtp.secureHint')}
        checked={locked ? !!secure.value : secureApplied}
        // Back to what the port gives: it follows the port again (a later change of port included).
        onChange={(checked) => edit('secure', checked === secureByPort ? null : checked, 'smtp_secure')}
        locked={locked}
      />
      {text('smtp_user', 'user', user, t('emailSettings.smtp.user'), t('emailSettings.smtp.userHint'), t('emailSettings.smtp.userPlaceholder'))}
      <ConnectionSecretField
        key={secretKey}
        label={t('emailSettings.smtp.password')}
        hint={state.encryption_available
          ? t('emailSettings.smtp.passwordHint')
          : `${t('emailSettings.smtp.passwordHint')} ${t('emailSettings.encryptionHint', { product: PRODUCT_NAME })}`}
        // The field shows what Save sends: a typed password keeps it open, whatever comes after.
        stored={passwordStored && !typed}
        value={form.password}
        onChange={(value) => edit('password', value, 'smtp_password')}
        addressChanged={addressChanged || passwordRemoved}
        // A removal takes the password with the server: nothing to enter again.
        optional={!userSet || removing}
        emptiedNote={passwordRemoved ? t(removing ? 'emailSettings.smtp.passwordRemovedWithServer' : 'emailSettings.smtp.passwordRemoved') : undefined}
        locked={locked}
        error={passwordError}
        onReplace={() => setReplacing(true)}
        onCancel={() => {
          setForm((current) => ({ ...current, password: '' }));
          setReplacing(false);
          setSecretKey((key) => key + 1);
        }}
      />
      {text('smtp_from', 'from', from, t('emailSettings.smtp.from'), t('emailSettings.smtp.fromHint'), t('emailSettings.smtp.fromPlaceholder', { product: PRODUCT_NAME }))}
    </ConnectionCard>
  );
}

/** Resend: its API key and the sender (the default in grey). On site, chosen above the card. */
function ResendCard({ state, site, providerChanged, onSaved }: CardProps) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const key = state.settings.resend_api_key;
  const from = state.settings.resend_from_email;
  const locked = key.locked;
  const storedFrom = storedText(from);
  const [form, setForm] = React.useState({ from: storedFrom, key: '' });
  const [secretKey, setSecretKey] = React.useState(0);
  const [replacing, setReplacing] = React.useState(false);
  const [sessionTest, setSessionTest] = React.useState<CardTest | null>(null);
  const card = useCardErrors();

  const typed = form.key.trim();
  const keyTooLong = tooLong(typed, key) || (!locked && tooLong(form.from, from));
  const fromChanged = form.from.trim() !== storedFrom;
  // Replace, then an empty field: Save removes the saved key, once confirmed. A saved key that
  // cannot be read is removed the same way, its field left empty (a new key replaces it).
  const unreadableKey = !locked && key.stored_unreadable && !typed;
  const removing = !locked && !typed && ((replacing && key.has_value && key.source === 'database') || key.stored_unreadable);
  const cardDirty = fromChanged || !!typed || (removing && !unreadableKey);
  const confirmRemoval = useRemovalConfirm();

  const edit = (field: 'from' | 'key', value: string, setting: EmailSettingKey) => {
    setForm((current) => ({ ...current, [field]: value }));
    setSessionTest(null);
    card.clear(setting);
  };

  const refused = (error: unknown, fallback: string): string | null => {
    const setting = refusedSetting(error);
    // The sentence of the code names a password; this card stores a key.
    const message = getApiErrorCode(error as Parameters<typeof getApiErrorCode>[0]) === 'settings_encryption_unavailable'
      ? t('emailSettings.resend.encryptionMissing')
      : screenMessage(error, t, fallback);
    if (setting === 'resend_api_key' || setting === 'resend_from_email') {
      card.setErrors((current) => ({ ...current, [setting]: message }));
      return null;
    }
    return message;
  };

  const saveMutation = useMutation({
    mutationFn: () => installationEmailApi.update(removing
      // The removal: the key only (and the sender if it changed too), the provider as it is.
      ? { ...(fromChanged ? { resend_from_email: form.from.trim() || null } : {}), resend_api_key: null }
      : {
        ...(site ? { provider: 'resend' } : {}),
        ...(fromChanged ? { resend_from_email: form.from.trim() || null } : {}),
        ...(typed ? { resend_api_key: typed } : {}),
      }),
    onMutate: () => card.clear(),
    onSuccess: async (next) => {
      await onSaved(next);
    },
    onError: (error: unknown) => {
      const message = refused(error, t('emailSettings.saveFailed'));
      if (message) card.setNotice(message);
    },
  });

  const testMutation = useMutation({
    mutationFn: () => installationEmailApi.test(locked ? {} : {
      ...(site ? { provider: 'resend' } : {}),
      resend_from_email: form.from.trim() || null,
      ...(typed ? { resend_api_key: typed } : {}),
    }),
    onMutate: () => {
      card.clear();
      setSessionTest(null);
    },
    onSuccess: (result) => setSessionTest(cardTestOf(result, t)),
    onError: (error: unknown) => {
      const message = refused(error, t('emailSettings.testFailed'));
      if (message) setSessionTest({ ok: false, tested_at: new Date().toISOString(), cause: message });
    },
  });

  const save = async () => {
    if (removing) {
      if (!(await confirmRemoval(t('emailSettings.resend.title'), t('emailSettings.resend.removeMessage')))) return;
    }
    saveMutation.mutate();
  };

  const cancel = () => {
    setForm({ from: storedFrom, key: '' });
    setReplacing(false);
    setSessionTest(null);
    card.clear();
    setSecretKey((count) => count + 1);
  };

  const keyError = card.errors.resend_api_key
    ?? (tooLong(typed, key) ? t('emailSettings.tooLong', { max: key.max_length }) : null)
    ?? (typed && !state.encryption_available ? t('emailSettings.resend.encryptionMissing') : null)
    ?? (key.stored_unreadable && !typed && !locked ? t('emailSettings.resend.keyUnreadable') : null);
  const missing = locked && !key.has_value ? t('emailSettings.resend.fileMissingKey') : null;
  const fromLabel = t('emailSettings.resend.from');

  return (
    <ConnectionCard
      title={t('emailSettings.resend.title')}
      // An unreadable key is still in the row: saved, as long as it is not removed.
      configured={(key.has_value && key.source === 'database') || (!locked && key.stored_unreadable)}
      dirty={cardDirty || providerChanged}
      sessionTest={sessionTest}
      status={testStatus(sessionTest, testMutation.isPending, t)}
      testing={testMutation.isPending}
      saving={saveMutation.isPending}
      onTest={() => testMutation.mutate()}
      testDisabled={!locked && (keyTooLong || removing || (!typed && !key.has_value))}
      onSave={() => void save()}
      saveDisabled={keyTooLong || (!!typed && !state.encryption_available)}
      removable={unreadableKey}
      onCancel={cardDirty || replacing ? cancel : undefined}
      source={locked ? 'file' : 'screen'}
      fileHint={t('emailSettings.resend.fileHint', { product: PRODUCT_NAME })}
      notice={missing || card.notice ? <ConnectionNotice tone="error">{missing ?? card.notice}</ConnectionNotice> : undefined}
    >
      <ConnectionSecretField
        key={secretKey}
        label={t('emailSettings.resend.key')}
        hint={state.encryption_available
          ? t('emailSettings.resend.keyHint')
          : `${t('emailSettings.resend.keyHint')} ${t('emailSettings.encryptionHint', { product: PRODUCT_NAME })}`}
        stored={key.has_value}
        value={form.key}
        onChange={(value) => edit('key', value, 'resend_api_key')}
        locked={locked}
        error={keyError}
        onReplace={() => setReplacing(true)}
        onCancel={() => {
          setForm((current) => ({ ...current, key: '' }));
          setReplacing(false);
          setSecretKey((count) => count + 1);
        }}
      />
      <SettingField
        label={fromLabel}
        hint={t('emailSettings.resend.fromHint')}
        error={!locked && tooLong(form.from, from) ? t('emailSettings.tooLong', { max: from.max_length }) : card.errors.resend_from_email ?? null}
      >
        {({ readOnly, aria }) => (
          <TextField
            variant="standard"
            value={locked ? appliedText(from) : form.from}
            placeholder={from.default ?? undefined}
            onChange={(event) => edit('from', event.target.value, 'resend_from_email')}
            error={!!card.errors.resend_from_email}
            fullWidth
            InputProps={{ readOnly: readOnly || locked }}
            inputProps={{ 'aria-label': fromLabel, maxLength: from.max_length, ...aria }}
            sx={{ maxWidth: 480 }}
          />
        )}
      </SettingField>
    </ConnectionCard>
  );
}

/**
 * Administration > Installation > Email (design: settings-pages.md §6, §8). On site: "Send
 * through" (SMTP server or Resend) above one card, the provider saved with the card. In the cloud,
 * on the platform host: Resend only. A provider set in the configuration file shows its card alone,
 * locked, with Test.
 */
export default function InstallationEmailPage() {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const { isSingleTenant, refresh } = useFeatures();
  const queryClient = useQueryClient();
  const query = useQuery<InstallationEmailState>({
    queryKey: INSTALLATION_EMAIL_QUERY_KEY,
    queryFn: () => installationEmailApi.get(),
  });
  const state = query.data;
  const providerSetting = state?.settings.provider;
  const site = isSingleTenant && !!providerSetting;
  const savedProvider = (providerSetting?.value ?? null) as Provider | null;
  const [chosen, setChosen] = React.useState<Provider | null>(null);
  // The cards start again from the saved values after each save.
  const [saves, setSaves] = React.useState(0);

  const provider: Provider = !site ? 'resend' : providerSetting?.locked ? (savedProvider ?? 'smtp') : (chosen ?? savedProvider ?? 'smtp');
  const providerChanged = site && !providerSetting?.locked && savedProvider !== null && provider !== savedProvider;

  const onSaved = async (next: InstallationEmailState) => {
    queryClient.setQueryData(INSTALLATION_EMAIL_QUERY_KEY, next);
    setChosen(null);
    setSaves((count) => count + 1);
    // The sign-in page offers "Forgot password" once e-mail can be sent: without a reload.
    await refresh();
  };

  const choiceLabel = t('emailSettings.choice.label');
  return (
    <SettingsPage
      title={t('emailSettings.title')}
      history={<SettingsHistoryButton pageId="ops.email" />}
      loading={query.isLoading}
      error={query.isError ? screenMessage(query.error, t, t('emailSettings.loadFailed')) : undefined}
    >
      {state ? (
        <>
          {site && !providerSetting?.locked ? (
            <SettingField label={choiceLabel}>
              {({ aria }) => (
                <RadioGroup
                  row
                  aria-label={choiceLabel}
                  value={provider}
                  onChange={(event) => setChosen(event.target.value as Provider)}
                  {...aria}
                >
                  <FormControlLabel value="smtp" control={<Radio size="small" />} label={t('emailSettings.choice.smtp')} />
                  <FormControlLabel value="resend" control={<Radio size="small" />} label={t('emailSettings.choice.resend')} />
                </RadioGroup>
              )}
            </SettingField>
          ) : null}
          {provider === 'smtp' && site ? (
            <SmtpCard key={`smtp-${saves}`} state={state} site={site} providerChanged={providerChanged} onSaved={onSaved} />
          ) : (
            <ResendCard key={`resend-${saves}`} state={state} site={site} providerChanged={providerChanged} onSaved={onSaved} />
          )}
        </>
      ) : null}
    </SettingsPage>
  );
}
