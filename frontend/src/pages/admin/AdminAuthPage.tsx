import React from 'react';
import { Alert, Button, Stack, Switch, TextField, Typography } from '@mui/material';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useSettingsAutosave } from '../../components/settings/useSettingsAutosave';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { useLocale } from '../../i18n/useLocale';
import { formatShortDateTime, formatShortInstantDate } from '../../lib/dateFormat';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import {
  ConnectionCard,
  ConnectionNotice,
  SettingField,
  SettingsPage,
  SettingsSection,
  type ConnectionStatus,
} from '../../components/settings';
import api from '../../api';
import { useAuth } from '../../auth/AuthContext';
import { useDataAccessAdmin, useDataAccessLimited } from '../../auth/dataAccess';
import { useTenant } from '../../tenant/TenantContext';
import ForbiddenPage from '../ForbiddenPage';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import { useFeatures } from '../../config/FeaturesContext';
import { KanapDialog, WorkingLabel } from '../../components/design';
import EntraApplicationCard from '../../components/admin/EntraApplicationCard';
import OidcSignInCard, { OIDC_QUERY_KEY, returnedOidcTest } from '../../components/admin/OidcSignInCard';
import { isInstallationOperator } from './adminMenu';

type DirectorySyncInfo = {
  /** The daily sync of the workspace; off, nothing syncs it and "Sync now" is refused. */
  enabled: boolean;
  status: 'never' | 'ok' | 'consent_required' | 'error' | string;
  message: string | null;
  last_attempt_at: string | null;
  last_success_at: string | null;
  synced: number | null;
  disabled: number | null;
  removed: number | null;
  /** The last enabled Administrator the sync kept although the directory removed them. */
  kept_administrator: string | null;
  consent_url: string | null;
};

/**
 * What a disconnect does to the linked accounts, from the server: how many keep a password, how
 * many have none, and whether the administrator must set their own.
 */
type DisconnectSummary = {
  keep_password: number;
  need_password: number;
  password_required: boolean;
};

type AuthSettings = {
  sso_provider: 'none' | 'entra' | 'oidc' | string;
  entra_tenant_id: string | null;
  sso_enabled: boolean;
  /**
   * Kept on the return from Microsoft: `directory_name` (the directory's name), `primary_domain`,
   * `connected_at`; each may be absent (an older connection, Microsoft not answering in time).
   */
  entra_metadata: Record<string, any> | null;
  directory_sync: DirectorySyncInfo | null;
  disconnect?: DisconnectSummary | null;
};

/** The shortest password, as for a password reset. */
const PASSWORD_MIN_LENGTH = 8;

type SyncRunResult = { status: string; message?: string | null; synced: number; disabled: number; removed: number };

type Translate = (key: string, options?: Record<string, unknown>) => string;

function isConnected(settings: AuthSettings | undefined | null): boolean {
  return settings?.sso_provider === 'entra' && !!settings.entra_tenant_id;
}

function metadataText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

/** Connected to Microsoft or to an OpenID Connect server: something to disconnect. */
function hasProvider(settings: AuthSettings | undefined | null): boolean {
  return isConnected(settings) || settings?.sso_provider === 'oidc';
}

/**
 * The card's status line. The installation without its Microsoft application wins, an error only
 * for a workspace that signs in with it; a connection
 * names the directory ("Contoso (contoso.com)", its name or its domain alone) and the day it was
 * made, each only when the server kept it.
 */
function entraStatus(settings: AuthSettings, appConfigured: boolean, t: Translate, locale: string): ConnectionStatus {
  if (!appConfigured) return { tone: isConnected(settings) ? 'danger' : 'neutral', text: t('auth.entra.appMissing') };
  if (!isConnected(settings)) return { tone: 'neutral', text: t('auth.entra.notConnected') };
  const metadata = settings.entra_metadata ?? {};
  const name = metadataText(metadata.directory_name);
  const domain = metadataText(metadata.primary_domain);
  const directory = name && domain ? `${name} (${domain})` : name || domain;
  const date = typeof metadata.connected_at === 'string'
    ? formatShortInstantDate(metadata.connected_at, locale)
    : '';
  const key = directory && date ? 'connectedToSince' : directory ? 'connectedTo' : date ? 'connectedSince' : 'connected';
  return { tone: 'success', text: t(`auth.entra.${key}`, { ...(directory ? { directory } : {}), ...(date ? { date } : {}) }) };
}

export default function AdminAuthPage() {
  const { t } = useTranslation(['admin', 'common', 'validation']);
  const { hasLevel, claims, refreshMe } = useAuth();
  const { isPlatformHost, oidcSignIn, refreshTenantInfo } = useTenant();
  const canRead = !isPlatformHost && hasLevel('organization', 'reader');
  // The actions lead to writing the persons of the whole workspace: Disconnect and Sync now write
  // them, Connect, Reconnect and the consent lead to a sync (which disables the linked accounts the
  // directory does not know). They need organization:admin, users:admin and access to all data, as
  // the server asks; Test sign-in sits with them. Anyone else sees them inactive, and Disconnect and
  // Sync now only when they administer users with access to all data.
  const unscopedUsersAdmin = useDataAccessAdmin();
  const canWritePersons = hasLevel('organization', 'admin') && unscopedUsersAdmin;
  const { config, isSingleTenant } = useFeatures();
  const appConfigured = !!config.features.sso;
  // On site the operator of the installation sets its Microsoft application here.
  const dataAccessLimited = useDataAccessLimited();
  const installationOperator = isSingleTenant && isInstallationOperator({ singleTenant: true, platformHost: isPlatformHost, claims, dataAccessLimited });

  const [cardError, setCardError] = React.useState<string | null>(null);
  const [syncError, setSyncError] = React.useState<string | null>(null);
  const [connecting, setConnecting] = React.useState(false);
  const [disconnecting, setDisconnecting] = React.useState(false);
  const [disconnectOpen, setDisconnectOpen] = React.useState(false);
  const [ownPassword, setOwnPassword] = React.useState('');
  const [disconnectError, setDisconnectError] = React.useState<string | null>(null);
  const [syncing, setSyncing] = React.useState(false);
  const [syncResult, setSyncResult] = React.useState<SyncRunResult | null>(null);
  // The daily sync switch as last chosen here, until the page reads it again.
  const [dailyChoice, setDailyChoice] = React.useState<boolean | null>(null);
  const autosave = useSettingsAutosave();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = React.useMemo(() => new URLSearchParams(location.search), [location.search]);
  const locale = useLocale();
  // Landing back from the Microsoft admin-consent screen (?consent=success|error)
  const [consentOutcome] = React.useState<string | null>(() => searchParams.get('consent'));
  // Landing back from the Microsoft connect handshake (?setup=success|error&reason=…)
  const [setupOutcome] = React.useState<string | null>(() => searchParams.get('setup'));
  const [setupReason] = React.useState<string | null>(() => searchParams.get('reason'));
  // Landing back from a test of the OpenID Connect server (#oidcTest=…)
  const [oidcTest] = React.useState(() => returnedOidcTest(location.hash));
  React.useEffect(() => {
    const returned = ['consent', 'setup', 'reason'].filter((name) => searchParams.has(name));
    const test = location.hash.startsWith('#oidcTest=');
    if (returned.length === 0 && !test) return;
    const next = new URLSearchParams(searchParams);
    for (const name of returned) next.delete(name);
    navigate({ pathname: location.pathname, search: next.toString(), hash: test ? '' : location.hash }, { replace: true });
  }, [location.hash, location.pathname, navigate, searchParams]);

  // Every hook runs before the refusal below: the rights or the host may change between two renders.
  const { data, isLoading, isError, error, refetch } = useQuery<AuthSettings, any>({
    queryKey: ['admin-auth-settings'],
    queryFn: async () => {
      const res = await api.get('/admin/auth/settings');
      return res.data;
    },
    enabled: canRead,
  });

  if (!canRead) {
    return <ForbiddenPage />;
  }

  const handleConnect = async () => {
    setCardError(null);
    setConnecting(true);
    try {
      const res = await api.post('/auth/entra/setup/start');
      const url = res.data?.url;
      if (url) {
        window.location.href = url;
      } else {
        setCardError(t('auth.messages.connectStartFailed'));
      }
    } catch (e: any) {
      setCardError(getApiErrorMessage(e, t, t('auth.messages.connectStartFailed')));
    } finally {
      setConnecting(false);
    }
  };

  const handleTestSignIn = () => {
    const apiBase = (import.meta.env.VITE_API_URL as string | undefined) || '/api';
    const base = apiBase.replace(/\/$/, '');
    const url = `${base}/auth/entra/login?redirectTo=${encodeURIComponent('/admin/auth')}`;
    window.location.href = url;
  };

  const connected = isConnected(data);
  const oidcActive = data?.sso_provider === 'oidc';
  const oidcName = oidcSignIn ?? t('auth.oidc.title');
  /** The sign-in page and the invitations follow a disconnect without a reload. */
  const followed = () => Promise.all([refetch(), queryClient.invalidateQueries({ queryKey: OIDC_QUERY_KEY }), refreshMe(), refreshTenantInfo()]);
  const sync = data?.directory_sync ?? null;
  const dailyOn = dailyChoice ?? sync?.enabled !== false;

  const onDailySync = (checked: boolean) => {
    setDailyChoice(checked);
    autosave.choose('directory_sync_enabled', async () => {
      try {
        await api.post('/admin/auth/directory-sync/settings', { enabled: checked });
        queryClient.setQueryData<AuthSettings>(['admin-auth-settings'], (prev) =>
          prev?.directory_sync ? { ...prev, directory_sync: { ...prev.directory_sync, enabled: checked } } : prev);
      } catch (failure) {
        if (!isTransientSaveFailure(failure)) setDailyChoice(null);
        throw failure;
      }
    });
  };
  const dailyFailure = autosave.errorOf('directory_sync_enabled');
  const dailyError = dailyFailure ? getApiErrorMessage(dailyFailure, t, t('auth.messages.saveFailed')) : null;

  const handleSyncNow = async () => {
    setSyncError(null);
    setSyncResult(null);
    setSyncing(true);
    try {
      const res = await api.post('/admin/auth/directory-sync', {});
      setSyncResult(res.data as SyncRunResult);
      await refetch();
    } catch (e: any) {
      if (e?.response?.status === 409 && e?.response?.data?.code === 'DIRECTORY_SYNC_RUNNING') {
        setSyncResult({ status: 'already_running', synced: 0, disabled: 0, removed: 0 });
      } else {
        setSyncError(getApiErrorMessage(e, t, t('auth.sync.error', { message: '' })));
      }
    } finally {
      setSyncing(false);
    }
  };

  const summary = data?.disconnect ?? null;
  const passwordRequired = !!summary?.password_required;
  const passwordTooShort = passwordRequired && ownPassword.length < PASSWORD_MIN_LENGTH;

  const openDisconnect = () => {
    setCardError(null);
    setDisconnectError(null);
    setOwnPassword('');
    setDisconnectOpen(true);
  };

  const handleDisconnect = async () => {
    if (!hasProvider(data) || passwordTooShort) return;
    setDisconnectError(null);
    setDisconnecting(true);
    try {
      await api.post('/admin/auth/disconnect', passwordRequired ? { password: ownPassword } : {});
      setDisconnectOpen(false);
      await followed();
    } catch (e: any) {
      const message = getApiErrorMessage(e, t, t('auth.messages.disconnectFailed'));
      setDisconnectError(message);
      // The refusal may come from a state the page did not show (disconnected meanwhile, a password
      // removed): read it again, and close the confirmation when there is nothing left to disconnect.
      const fresh = await refetch();
      if (fresh.data && !hasProvider(fresh.data)) {
        setDisconnectOpen(false);
        setCardError(message);
      }
    } finally {
      setDisconnecting(false);
    }
  };

  const busy = connecting || disconnecting;
  const cardNotice = cardError
    ? <ConnectionNotice tone="error">{cardError}</ConnectionNotice>
    : setupOutcome === 'error'
      ? <ConnectionNotice tone="error">{t('auth.messages.setupFailed', { reason: setupReason ?? '' })}</ConnectionNotice>
      : setupOutcome === 'success'
        ? <ConnectionNotice tone="success">{t('auth.messages.setupSuccess')}</ConnectionNotice>
        : undefined;

  const cardActions = (appConfigured || (connected && unscopedUsersAdmin)) ? (
    <>
      {appConfigured && (
        <Button variant="action-primary" onClick={handleConnect} disabled={!canWritePersons || busy || oidcActive}>
          {connecting
            ? t('auth.actions.connecting')
            : connected
            ? t('auth.actions.reconnect')
            : t('auth.actions.connect')}
        </Button>
      )}
      {appConfigured && connected && (
        <Button variant="action" onClick={handleTestSignIn} disabled={!canWritePersons || disconnecting}>
          {t('auth.actions.testSignIn')}
        </Button>
      )}
      {connected && unscopedUsersAdmin && (
        <Button variant="action-danger" onClick={openDisconnect} disabled={!canWritePersons || busy}>
          {t('auth.actions.disconnect')}
        </Button>
      )}
    </>
  ) : undefined;

  // The two counts of a sync, each with its own plural.
  const syncCounts = (refreshed: number, disabled: number) => ({
    refreshed: t('auth.sync.accountsRefreshed', { count: refreshed }),
    disabled: t('auth.sync.accountsDisabled', { count: disabled }),
  });

  // The state of the last sync, in one line: when it ran and what it did, or what it waits for.
  const syncState = !sync ? null : !dailyOn ? (
    <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('auth.sync.off')}</Typography>
  ) : sync.status === 'ok' ? (
    sync.last_success_at || sync.kept_administrator ? (
      <Typography sx={{ fontSize: 13, color: 'kanap.text.primary' }}>
        {[
          sync.last_success_at
            ? t('auth.sync.lastSynced', {
                date: formatShortDateTime(sync.last_success_at, locale),
                ...syncCounts(sync.synced ?? 0, (sync.disabled ?? 0) + (sync.removed ?? 0)),
              })
            : null,
          sync.kept_administrator ? t('auth.sync.keptAdministrator', { name: sync.kept_administrator }) : null,
        ].filter(Boolean).join(' ')}
      </Typography>
    ) : null
  ) : sync.status === 'error' ? (
    <Typography sx={{ fontSize: 13, color: 'kanap.danger' }}>{t('auth.sync.error', { message: sync.message ?? '' })}</Typography>
  ) : (
    <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('auth.sync.consentNeeded')}</Typography>
  );

  const syncNotice = syncError
    ? <ConnectionNotice tone="error">{syncError}</ConnectionNotice>
    : syncResult
      ? (
        <ConnectionNotice tone={syncResult.status === 'ok' || syncResult.status === 'already_running' ? 'success' : 'error'}>
          {syncResult.status === 'ok'
            ? t('auth.sync.resultOk', syncCounts(syncResult.synced, syncResult.disabled + syncResult.removed))
            : syncResult.status === 'already_running'
            ? t('auth.sync.alreadyRunning')
            : syncResult.status === 'consent_required'
            ? t('auth.sync.consentNeeded')
            : t('auth.sync.error', { message: syncResult.message ?? '' })}
        </ConnectionNotice>
      )
      : consentOutcome === 'success'
        ? <ConnectionNotice tone="success">{t('auth.sync.consentSuccess')}</ConnectionNotice>
        : consentOutcome === 'error'
          ? <ConnectionNotice tone="error">{t('auth.sync.consentError')}</ConnectionNotice>
          : null;

  return (
    <>
      <SettingsPage
        title={t('auth.title')}
        history={<SettingsHistoryButton pageId="org.auth" />}
        readOnly={!canWritePersons}
        status={autosave.status}
        loading={isLoading}
        error={isError ? getApiErrorMessage(error, t, t('auth.messages.loadFailed')) : undefined}
      >
        {data && (
          <Stack spacing={2}>
            <ConnectionCard
              title={t('auth.entra.title')}
              configured={connected}
              dirty={false}
              status={oidcActive && appConfigured
                ? { tone: 'neutral', text: t('auth.entra.otherProvider', { provider: oidcName }) }
                : entraStatus(data, appConfigured, t, locale)}
              actions={cardActions}
              notice={cardNotice}
            >
              {connected && (
                <SettingField label={t('auth.entra.tenantId')}>
                  {() => (
                    <TextField
                      variant="standard"
                      value={data.entra_tenant_id ?? ''}
                      fullWidth
                      InputProps={{ readOnly: true }}
                      inputProps={{ 'aria-label': t('auth.entra.tenantId') }}
                    />
                  )}
                </SettingField>
              )}
            </ConnectionCard>
            {installationOperator && <EntraApplicationCard />}
            {connected && appConfigured && sync && (
              <SettingsSection variant="flat" title={t('auth.sync.title')} hint={t('auth.sync.description')}>
                <Stack spacing={1}>
                  {/* The switch alone under the title: its name is read by assistive technology only. */}
                  <div>
                    <Switch
                      size="small"
                      checked={dailyOn}
                      disabled={!canWritePersons}
                      onChange={(event) => onDailySync(event.target.checked)}
                      inputProps={{
                        'aria-label': t('auth.sync.daily'),
                        ...(dailyError ? { 'aria-describedby': 'auth-daily-sync-error', 'aria-invalid': true } : {}),
                      }}
                    />
                    {dailyError && (
                      <Typography id="auth-daily-sync-error" sx={{ fontSize: 12, color: 'kanap.danger' }}>{dailyError}</Typography>
                    )}
                  </div>
                  {syncState}
                  {syncNotice}
                  <Stack direction="row" spacing={1}>
                    {sync.status !== 'ok' && (
                      <Button
                        variant="action-primary"
                        href={canWritePersons && sync.consent_url ? sync.consent_url : undefined}
                        disabled={!canWritePersons || !sync.consent_url || syncing}
                      >
                        {t('auth.sync.grantAccess')}
                      </Button>
                    )}
                    {unscopedUsersAdmin && (
                      <Button variant="action" onClick={handleSyncNow} disabled={!canWritePersons || !dailyOn || syncing || disconnecting} aria-busy={syncing || undefined}>
                        <WorkingLabel working={syncing}>{t('auth.sync.syncNow')}</WorkingLabel>
                      </Button>
                    )}
                  </Stack>
                </Stack>
              </SettingsSection>
            )}
            <OidcSignInCard canWrite={canWritePersons} microsoftConnected={connected} returnedTest={oidcTest} onDisconnect={openDisconnect} />
          </Stack>
        )}
      </SettingsPage>
      {summary && (
        <KanapDialog
          open={disconnectOpen}
          title={oidcActive ? t('auth.disconnect.titleOther', { provider: oidcName }) : t('auth.disconnect.title')}
          onClose={() => { if (!disconnecting) setDisconnectOpen(false); }}
          onSave={handleDisconnect}
          saveLabel={t('auth.actions.disconnect')}
          saveVariant="action-danger"
          saveDisabled={passwordTooShort}
          saveLoading={disconnecting}
        >
          <Stack spacing={1.5}>
            <Typography variant="body2">{t('auth.disconnect.keepPassword', { count: summary.keep_password })}</Typography>
            <Typography variant="body2">
              {t(config.features.email ? 'auth.disconnect.needPassword' : 'auth.disconnect.needPasswordNoEmail', { count: summary.need_password })}
            </Typography>
            {passwordRequired && (
              <TextField
                type="password"
                size="small"
                fullWidth
                autoFocus
                autoComplete="new-password"
                label={t('auth.disconnect.ownPassword')}
                value={ownPassword}
                onChange={(event) => setOwnPassword(event.target.value)}
                error={ownPassword.length > 0 && passwordTooShort}
                helperText={ownPassword.length > 0 && passwordTooShort ? t('validation:minLengthPassword') : undefined}
              />
            )}
            {disconnectError && <Alert severity="error">{disconnectError}</Alert>}
          </Stack>
        </KanapDialog>
      )}
    </>
  );
}
