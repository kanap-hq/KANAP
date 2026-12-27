import React from 'react';
import { Box, Button, Link, Table, TableBody, TableCell, TableRow, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useLocale } from '../../i18n/useLocale';
import { useTenant } from '../../tenant/TenantContext';
import { getApiErrorCode, getApiErrorMessage } from '../../utils/apiErrorMessage';
import { getDocPageUrl } from '../../utils/docUrls';
import { useKanapDialogs } from '../design';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  ConnectionSwitchField,
  SettingField,
  type ConnectionStatus,
} from '../settings';

export type OidcSettings = {
  display_name: string;
  issuer: string;
  client_id: string;
  scopes: string;
  email_claim: string;
  require_verified_email: boolean;
};

/** `GET admin/auth/oidc`: the workspace's OpenID Connect sign-in, never its secret. */
export type OidcState = {
  settings: OidcSettings | null;
  encryption_available: boolean;
  /** An existing account is linked from a link e-mailed to it: without e-mail, it cannot be. */
  email_available: boolean;
  /** The saved settings are those of the last test that passed. */
  tested: boolean;
  last_test: { ok: boolean; code: string | null; detail: string | null; at: string } | null;
  /** The workspace signs in with OpenID Connect. */
  active: boolean;
  /** People can sign in now: a change of the settings closes the sign-in until a test passes. */
  sign_in_open: boolean;
  administrator_has_password: boolean;
  redirect_uri: string;
};

/** What a test found; `claims`, the fields received, only on the return from the server. */
export type OidcTestOutcome = { ok: boolean; code?: string; detail?: string | null; claims?: Array<[string, string]> };

export const OIDC_QUERY_KEY = ['admin-auth-oidc'] as const;
/** What the whole Authentication page reads: the provider in use, and what a disconnect does. */
export const AUTH_SETTINGS_QUERY_KEY = ['admin-auth-settings'];
const DOC_PAGE = 'on-premise/sso-openid-connect';
const DEFAULT_SCOPES = 'openid profile email';
const DEFAULT_EMAIL_CLAIM = 'email';

/** Marks this tab while a test it started is on its way. */
const TEST_STARTED_KEY = 'kanap.oidcTestStarted';

/**
 * The result a test left in the address (`#oidcTest=…`), null without one or in a tab that
 * started no test: a link made by someone else shows nothing.
 */
export function returnedOidcTest(hash: string): OidcTestOutcome | null {
  try {
    return window.sessionStorage.getItem(TEST_STARTED_KEY) ? oidcTestOf(hash) : null;
  } catch {
    return null;
  }
}
function markTest(started: boolean): void {
  try {
    if (started) window.sessionStorage.setItem(TEST_STARTED_KEY, '1');
    else window.sessionStorage.removeItem(TEST_STARTED_KEY);
  } catch {
    // Storage refused by the browser: the card still shows the last test, without its fields.
  }
}

export function oidcTestOf(hash: string): OidcTestOutcome | null {
  const raw = new URLSearchParams(hash.replace(/^#/, '')).get('oidcTest');
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (typeof value?.ok !== 'boolean') return null;
    const claims = Array.isArray(value.claims)
      ? value.claims.filter((entry: unknown): entry is [string, string] =>
        Array.isArray(entry) && typeof entry[0] === 'string' && typeof entry[1] === 'string')
      : undefined;
    return {
      ok: value.ok,
      ...(typeof value.code === 'string' && /^oidc_[a-z_]+$/.test(value.code) ? { code: value.code } : {}),
      ...(typeof value.detail === 'string' ? { detail: value.detail } : {}),
      ...(claims ? { claims } : {}),
    };
  } catch {
    return null;
  }
}

type Form = {
  displayName: string;
  issuer: string;
  clientId: string;
  secret: string;
  scopes: string;
  emailClaim: string;
  requireVerifiedEmail: boolean;
};
type Field = Exclude<keyof Form, 'requireVerifiedEmail'>;

/** An empty scope or e-mail field is the default, shown in grey. */
function formOf(settings: OidcSettings | null): Form {
  return {
    displayName: settings?.display_name ?? '',
    issuer: settings?.issuer ?? '',
    clientId: settings?.client_id ?? '',
    secret: '',
    scopes: !settings || settings.scopes === DEFAULT_SCOPES ? '' : settings.scopes,
    emailClaim: !settings || settings.email_claim === DEFAULT_EMAIL_CLAIM ? '' : settings.email_claim,
    requireVerifiedEmail: settings?.require_verified_email ?? true,
  };
}

const MAX_LENGTH: Record<Field, number> = { displayName: 60, issuer: 500, clientId: 255, secret: 2048, scopes: 500, emailClaim: 100 };

/** The field a refused save is about. */
const FIELD_OF_CODE: Record<string, Field> = {
  oidc_https_required: 'issuer',
  oidc_address_invalid: 'issuer',
  OIDC_ISSUER_LOCKED: 'issuer',
  OIDC_SCOPES_INVALID: 'scopes',
  OIDC_SECRET_REQUIRED: 'secret',
  OIDC_SECRET_UNREADABLE: 'secret',
  OIDC_ENCRYPTION_KEY_MISSING: 'secret',
};

/** A test that failed: its cause and what to correct, then the server's own words. */
function causeOf(test: { code?: string | null; detail?: string | null }, t: (key: string, options?: Record<string, unknown>) => string): string {
  const cause = t(`errors:${test.code ?? 'oidc_failed'}`, { defaultValue: t('errors:oidc_failed') });
  return test.detail ? `${cause} (${test.detail})` : cause;
}

export interface OidcSignInCardProps {
  /** The person may change how the workspace signs in (`canWritePersons` of the page). */
  canWrite: boolean;
  /** The workspace is connected to Microsoft: it is disconnected before this sign-in is turned on. */
  microsoftConnected: boolean;
  /** The result of the test the person comes back from. */
  returnedTest: OidcTestOutcome | null;
  onDisconnect: () => void;
}

/**
 * Sign-in with the workspace's own OpenID Connect server (Keycloak or another one), on the
 * Authentication page. Its life: the settings are saved, a real sign-in of the administrator tests
 * them, then the sign-in is turned on. Nothing opens before a test of the saved settings passed.
 */
export default function OidcSignInCard({ canWrite, microsoftConnected, returnedTest, onDisconnect }: OidcSignInCardProps) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const locale = useLocale();
  const dialogs = useKanapDialogs();
  const queryClient = useQueryClient();
  const { refreshMe } = useAuth();
  const { refreshTenantInfo } = useTenant();
  const query = useQuery<OidcState>({ queryKey: OIDC_QUERY_KEY, queryFn: async () => (await api.get('/admin/auth/oidc')).data });
  const state = query.data;
  const saved = state?.settings ?? null;

  const [draft, setDraft] = React.useState<Form | null>(null);
  const [secretKey, setSecretKey] = React.useState(0);
  const [replacing, setReplacing] = React.useState(false);
  const [busy, setBusy] = React.useState<'save' | 'test' | 'activate' | 'remove' | null>(null);
  const [outcome, setOutcome] = React.useState<OidcTestOutcome | null>(returnedTest);
  const [refusal, setRefusal] = React.useState<{ field: Field | null; message: string } | null>(null);
  const [copied, setCopied] = React.useState(false);
  /** Nothing saved: the card is its state and "Set up", until the person opens the form. */
  const [settingUp, setSettingUp] = React.useState(false);

  // Back from a test, the card is under the Microsoft one: it comes in view with its result.
  const cardRef = React.useRef<HTMLDivElement | null>(null);
  const loaded = !!state;
  React.useEffect(() => {
    if (!returnedTest || !loaded) return;
    markTest(false);
    cardRef.current?.scrollIntoView?.({ block: 'start' });
  }, [returnedTest, loaded]);

  const stored = React.useMemo(() => formOf(saved), [saved]);
  const form = draft ?? stored;
  const dirty = (Object.keys(stored) as Array<keyof Form>).some((key) => (
    typeof form[key] === 'string' ? (form[key] as string).trim() !== stored[key] : form[key] !== stored[key]
  ));
  const issuerChanged = !!saved && form.issuer.trim().replace(/\/+$/, '') !== saved.issuer.replace(/\/+$/, '');
  const secretMissing = !form.secret.trim() && (!saved || issuerChanged);
  const incomplete = !form.displayName.trim() || !form.issuer.trim() || !form.clientId.trim() || secretMissing;

  const edit = <K extends keyof Form>(field: K, value: Form[K]) => {
    setDraft({ ...form, [field]: value });
    setOutcome(null);
    setRefusal(null);
  };
  const cancel = () => {
    setSettingUp(false);
    setDraft(null);
    setReplacing(false);
    setRefusal(null);
    setSecretKey((key) => key + 1);
  };
  const apply = (next: OidcState) => queryClient.setQueryData(OIDC_QUERY_KEY, next);
  const refused = (error: unknown, fallback: string) => {
    const code = getApiErrorCode({ response: (error as NonNullable<Parameters<typeof getApiErrorCode>[0]> | null)?.response });
    setRefusal({ field: FIELD_OF_CODE[code] ?? null, message: getApiErrorMessage(error, t, fallback) });
  };
  /** The rest of the page (Microsoft card, Disconnect), the sign-in page and the invitations follow the change without a reload. */
  const followed = () => Promise.all([queryClient.invalidateQueries({ queryKey: AUTH_SETTINGS_QUERY_KEY }), refreshMe(), refreshTenantInfo()]);

  const save = async (): Promise<boolean> => {
    setRefusal(null);
    try {
      const secret = form.secret.trim();
      const { data } = await api.put('/admin/auth/oidc', {
        display_name: form.displayName.trim(),
        issuer: form.issuer.trim(),
        client_id: form.clientId.trim(),
        ...(secret ? { client_secret: secret } : {}),
        scopes: form.scopes.trim(),
        email_claim: form.emailClaim.trim(),
        require_verified_email: form.requireVerifiedEmail,
      });
      apply(data);
      setSettingUp(false);
      setDraft(null);
      setReplacing(false);
      setSecretKey((key) => key + 1);
      if (data.active) await followed();
      return true;
    } catch (error) {
      refused(error, t('auth.oidc.saveFailed'));
      return false;
    }
  };

  const run = async (action: NonNullable<typeof busy>, work: () => Promise<void>) => {
    setBusy(action);
    try {
      await work();
    } finally {
      setBusy(null);
    }
  };

  /** Tries the saved settings: saved first when they changed. The person then signs in on the server. */
  const test = () => run('test', async () => {
    if (dirty && !(await save())) return;
    setOutcome(null);
    try {
      const { data } = await api.post('/admin/auth/oidc/test', {});
      if (data?.url) {
        markTest(true);
        window.location.assign(data.url);
        return;
      }
      setOutcome({ ok: false, code: data?.code, detail: data?.detail });
      await query.refetch();
    } catch (error) {
      refused(error, t('auth.oidc.testFailed'));
    }
  });

  const activate = () => run('activate', async () => {
    if (state && !state.administrator_has_password) {
      const go = await dialogs.confirm({
        title: t('auth.oidc.noPasswordTitle'),
        message: t('auth.oidc.noPasswordMessage', { name: saved?.display_name ?? '' }),
        confirmLabel: t('auth.oidc.turnOn'),
      });
      if (!go) return;
    }
    setRefusal(null);
    try {
      apply((await api.post('/admin/auth/oidc/activate', {})).data);
      setOutcome(null);
      await followed();
    } catch (error) {
      refused(error, t('auth.oidc.turnOnFailed'));
    }
  });

  const remove = () => run('remove', async () => {
    const go = await dialogs.confirm({
      title: t('auth.oidc.removeTitle', { name: saved?.display_name ?? '' }),
      message: t('auth.oidc.removeMessage'),
      confirmLabel: t('common:buttons.remove'),
      intent: 'danger',
    });
    if (!go) return;
    try {
      apply((await api.delete('/admin/auth/oidc')).data);
      cancel();
      setOutcome(null);
    } catch (error) {
      refused(error, t('auth.oidc.saveFailed'));
    }
  });

  const copyReturnAddress = async () => {
    try {
      await navigator.clipboard.writeText(state?.redirect_uri ?? '');
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  if (!state) {
    return (
      <ConnectionCard
        title={t('auth.oidc.title')}
        configured={false}
        dirty={false}
        loading={query.isLoading}
        error={query.isError ? getApiErrorMessage(query.error, t, t('auth.oidc.loadFailed')) : undefined}
      >
        {null}
      </ConnectionCard>
    );
  }

  const failed = outcome ? (outcome.ok ? null : outcome) : state.last_test && !state.last_test.ok ? state.last_test : null;
  const name = saved?.display_name ?? '';
  const status: ConnectionStatus | undefined = busy === 'test' || dirty ? undefined
    : !saved ? { tone: 'neutral', text: t(microsoftConnected ? 'auth.oidc.status.notSetUpOther' : 'auth.oidc.status.notSetUp') }
      : state.sign_in_open ? (failed
        ? { tone: 'danger', text: t('auth.oidc.status.onFailed') }
        : { tone: 'success', text: t('auth.oidc.status.on', { name }) })
        : state.active ? { tone: 'danger', text: t('auth.oidc.status.closed') }
          : state.tested ? { tone: 'neutral', text: t(microsoftConnected ? 'auth.oidc.status.testedOther' : 'auth.oidc.status.tested') }
            : failed ? { tone: 'danger', text: t('auth.oidc.status.failed') }
              : undefined;

  if (!saved && !settingUp) {
    return (
      <Box ref={cardRef} sx={{ scrollMarginTop: 16 }}>
        <ConnectionCard
          title={t('auth.oidc.title')}
          hint={t('auth.oidc.hint')}
          configured={false}
          dirty={false}
          status={status}
          actions={canWrite ? (
            <Button variant={microsoftConnected ? 'action' : 'action-primary'} onClick={() => setSettingUp(true)}>{t('auth.oidc.setUp')}</Button>
          ) : undefined}
        >
          {null}
        </ConnectionCard>
      </Box>
    );
  }

  const text = (field: Exclude<Field, 'secret'>, options: { placeholder: string; readOnly?: boolean; hint?: string }) => {
    const label = t(`auth.oidc.${field}`);
    return (
      <SettingField label={label} hint={options.hint ?? t(`auth.oidc.${field}Hint`)} error={refusal?.field === field ? refusal.message : null}>
        {({ readOnly, error, aria }) => (
          <TextField
            variant="standard"
            value={form[field]}
            placeholder={options.placeholder}
            onChange={(event) => edit(field, event.target.value)}
            error={error}
            fullWidth
            // The person has just opened the form: "Set up" is gone from under the cursor.
            autoFocus={settingUp && field === 'displayName'}
            InputProps={{ readOnly: readOnly || options.readOnly || !!busy }}
            inputProps={{ 'aria-label': label, maxLength: MAX_LENGTH[field], spellCheck: false, autoComplete: 'off', ...aria }}
            sx={{ maxWidth: 480 }}
          />
        )}
      </SettingField>
    );
  };

  const guide = (
    <Link href={getDocPageUrl(DOC_PAGE, locale)} target="_blank" rel="noopener">{t('auth.oidc.guide')}</Link>
  );
  const notice = (
    <>
      {!state.encryption_available && (
        <ConnectionNotice tone="error">{t('errors:OIDC_ENCRYPTION_KEY_MISSING')} {guide}</ConnectionNotice>
      )}
      {!state.email_available && (
        <ConnectionNotice tone="info">{t('auth.oidc.noEmail')} {guide}</ConnectionNotice>
      )}
      {refusal && !refusal.field && <ConnectionNotice tone="error">{refusal.message}</ConnectionNotice>}
      {!dirty && failed && <ConnectionNotice tone="error">{causeOf(failed, t)} {guide}</ConnectionNotice>}
      {!dirty && outcome?.ok && (
        <ConnectionNotice tone="success">{t(state.sign_in_open || microsoftConnected ? 'auth.oidc.testPassedOn' : 'auth.oidc.testPassed')}</ConnectionNotice>
      )}
      {!dirty && !!outcome?.claims?.length && (
        <Box sx={{ mt: 1 }}>
          <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary' }}>{t('auth.oidc.fieldsReceived')}</Typography>
          <Table size="small" aria-label={t('auth.oidc.fieldsReceived')} sx={{ tableLayout: 'fixed', '& td': { fontSize: 12, py: 0.5, px: 0, borderColor: 'kanap.border.soft', overflowWrap: 'anywhere' } }}>
            <TableBody>
              {outcome.claims.map(([claim, value]) => (
                <TableRow key={claim}>
                  <TableCell sx={{ width: '35%', color: 'kanap.text.secondary' }}>{claim}</TableCell>
                  <TableCell sx={{ color: 'kanap.text.primary' }}>{value}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Box>
      )}
    </>
  );

  // The next step is the primary pill: test what changed or was never tested, then turn on.
  const readyToTurnOn = !dirty && state.tested && !state.active;
  const testFirst = dirty || (!!saved && !state.tested);
  const actions = canWrite ? (
    <>
      {readyToTurnOn && (
        <Button variant="action-primary" onClick={() => void activate()} disabled={!!busy || microsoftConnected}>{t('auth.oidc.turnOn')}</Button>
      )}
      <Button variant={testFirst ? 'action-primary' : 'action'} onClick={() => void test()} disabled={!!busy || (dirty || !saved ? incomplete || !state.encryption_available && !!form.secret.trim() : false)}>
        {t(dirty ? 'auth.oidc.saveAndTest' : 'common:connectionCard.test')}
      </Button>
      {dirty && (
        <Button variant="action" onClick={() => void run('save', async () => { await save(); })} disabled={!!busy || incomplete}>{t('common:buttons.save')}</Button>
      )}
      {(dirty || !saved) && (
        <Button variant="action" onClick={cancel} disabled={!!busy}>{t('common:buttons.cancel')}</Button>
      )}
      {!dirty && state.active && (
        <Button variant="action-danger" onClick={onDisconnect} disabled={!!busy}>{t('auth.actions.disconnect')}</Button>
      )}
      {!dirty && saved && !state.active && (
        <Button variant="action-danger" onClick={() => void remove()} disabled={!!busy}>{t('common:buttons.remove')}</Button>
      )}
    </>
  ) : undefined;

  const returnLabel = t('auth.oidc.returnAddress');
  return (
    <Box ref={cardRef} sx={{ scrollMarginTop: 16 }}>
      <ConnectionCard
        title={t('auth.oidc.title')}
        hint={t('auth.oidc.hint')}
        configured={!!saved}
        dirty={dirty}
        testing={busy === 'test'}
        status={status}
        actions={actions}
        notice={notice}
      >
        <Box sx={{ gridColumn: '1 / -1' }}>
          <SettingField label={returnLabel} hint={t('auth.oidc.returnAddressHint')}>
            {() => (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <TextField
                  variant="standard"
                  value={state.redirect_uri}
                  fullWidth
                  InputProps={{ readOnly: true }}
                  inputProps={{ 'aria-label': returnLabel }}
                />
                <Button variant="action" onClick={() => void copyReturnAddress()}>
                  {t(copied ? 'auth.oidc.copied' : 'auth.oidc.copy')}
                </Button>
              </Box>
            )}
          </SettingField>
        </Box>
        {text('displayName', { placeholder: t('auth.oidc.displayNamePlaceholder') })}
        {text('issuer', {
          placeholder: t('auth.oidc.issuerPlaceholder'),
          // The accounts are linked to identities of this server.
          readOnly: state.active,
          hint: state.active ? t('auth.oidc.issuerLocked') : undefined,
        })}
        {text('clientId', { placeholder: t('auth.oidc.clientIdPlaceholder') })}
        <ConnectionSecretField
          key={secretKey}
          label={t('auth.oidc.clientSecret')}
          hint={t('auth.oidc.clientSecretHint')}
          stored={!!saved && !form.secret}
          value={form.secret}
          onChange={(value) => edit('secret', value)}
          addressChanged={issuerChanged}
          locked={!canWrite}
          error={refusal?.field === 'secret' ? refusal.message : null}
          onReplace={() => setReplacing(true)}
          onCancel={replacing ? () => { edit('secret', ''); setReplacing(false); setSecretKey((key) => key + 1); } : undefined}
        />
        {text('scopes', { placeholder: DEFAULT_SCOPES })}
        {text('emailClaim', { placeholder: DEFAULT_EMAIL_CLAIM })}
        <ConnectionSwitchField
          label={t('auth.oidc.requireVerifiedEmail')}
          hint={t('auth.oidc.requireVerifiedEmailHint')}
          checked={form.requireVerifiedEmail}
          onChange={(checked) => edit('requireVerifiedEmail', checked)}
          locked={!canWrite || !!busy}
        />
      </ConnectionCard>
    </Box>
  );
}
