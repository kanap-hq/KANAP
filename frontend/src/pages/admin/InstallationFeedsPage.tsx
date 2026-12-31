import React from 'react';
import { Box, FormControlLabel, Stack, Switch, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  ConnectionCard,
  ConnectionNotice,
  ConnectionSecretField,
  SettingsPage,
  SettingsSection,
  useSettingsAutosave,
  type ConnectionTest,
} from '../../components/settings';
import { useKanapDialogs } from '../../components/design';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import InfoHint from '../../components/workspace/InfoHint';
import { useFeatures } from '../../config/FeaturesContext';
import { PRODUCT_NAME } from '../../config/product';
import { isTransientSaveFailure } from '../../hooks/useAutosave';
import { useLocale } from '../../i18n/useLocale';
import { formatShortInstantDate } from '../../lib/dateFormat';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import {
  installationFeedsApi,
  type FeedReadState,
  type FeedReadStates,
  type FeedSwitchKey,
  type InstallationFeedsState,
  type KadratisReadState,
  type WaitingEmails,
} from './installationFeedsApi';

/** The queries of the page; only the operator of the installation reads them. */
export const INSTALLATION_FEEDS_QUERY_KEY = ['admin-installation-feeds'] as const;
export const INSTALLATION_FEEDS_STATUS_QUERY_KEY = ['admin-installation-feeds-status'] as const;

/** How often the state of the readings is read again while the page is open. */
const STATUS_REFRESH_MS = 30_000;
/** The same once the Kadratis feed is turned on, until its file is read: a matter of seconds. */
const KADRATIS_REFRESH_MS = 2_000;

type FeedSwitchKeyReading = Exclude<keyof FeedReadStates, 'distributions' | 'emails'>;

/** The switches in screen order, with the reading each one shows (the Linux packages have one per distribution) and whether it starts a first reading that takes minutes. */
const SWITCHES: ReadonlyArray<{ key: FeedSwitchKey; label: string; reading?: FeedSwitchKeyReading; firstReading: boolean }> = [
  { key: 'vulnerability_feed_enabled', label: 'feedsSettings.vulnerabilities', reading: 'vulnerabilities', firstReading: true },
  { key: 'cve_list_feed_enabled', label: 'feedsSettings.cveList', reading: 'cve_list', firstReading: false },
  { key: 'kadratis_feed_enabled', label: 'feedsSettings.kadratis', reading: 'kadratis', firstReading: false },
  { key: 'linux_packages_feed_enabled', label: 'feedsSettings.linuxPackages', firstReading: false },
  { key: 'technology_catalog_sync_enabled', label: 'feedsSettings.technologyCatalog', reading: 'technology_catalog', firstReading: true },
];

/** The sources read with the vulnerabilities, unavailable while those are off: why, on the information icon. */
const NEEDS_VULNERABILITIES: Partial<Record<FeedSwitchKey, string>> = {
  cve_list_feed_enabled: 'feedsSettings.cveListNeedsVulnerabilities',
  kadratis_feed_enabled: 'feedsSettings.sourceNeedsVulnerabilities',
  linux_packages_feed_enabled: 'feedsSettings.sourceNeedsVulnerabilities',
};

/** What a source adds, on the information icon. */
const ADDS: Partial<Record<FeedSwitchKey, string>> = {
  kadratis_feed_enabled: 'feedsSettings.kadratisHint',
  linux_packages_feed_enabled: 'feedsSettings.linuxPackagesHint',
};

const LINE_SX = { fontSize: 12, color: 'kanap.text.tertiary' } as const;

/** An instant as the page writes it: its day and its time. */
function useWhen() {
  const locale = useLocale();
  return (iso: string) => {
    const at = new Date(iso);
    return {
      date: formatShortInstantDate(at, locale),
      time: new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at),
    };
  };
}

/** The lines of the Kadratis feed. Its file can age while the reads succeed: its date is shown, and stands out past a day. */
function KadratisReading({ reading }: { reading: KadratisReadState }) {
  const { t } = useTranslation(['admin']);
  const when = useWhen();
  return (
    <Box data-testid="kadratis-reading">
      {/* Its file says its age. */}
      <ReadingLines reading={reading.generated_at ? { ...reading, stale: false } : reading} scheduledTask={false} />
      {reading.generated_at ? (
        <Typography sx={{ ...LINE_SX, pl: 4.5, ...(reading.stale ? { color: 'kanap.orangeText' } : {}) }}>
          {t(reading.stale ? 'feedsSettings.reading.fileStale' : 'feedsSettings.reading.fileWritten', when(reading.generated_at))}
        </Typography>
      ) : null}
    </Box>
  );
}

/** The advisories of the Linux distributions the servers run, under their switch: one line each, with their licence. */
function DistributionReadings({ readings }: { readings: NonNullable<FeedReadStates['distributions']> }) {
  const { t } = useTranslation(['admin']);
  return (
    <Box data-testid="distribution-readings">
      {readings.map((reading) => (
        <Box key={reading.source} sx={{ mb: 0.5 }}>
          <Typography sx={{ ...LINE_SX, pl: 4.5 }}>{t(`feedsSettings.distributions.${reading.source}`)}</Typography>
          <ReadingLines reading={{ ...reading, running: false, task_enabled: true }} scheduledTask={false} />
          {reading.undated ? <Typography sx={{ ...LINE_SX, pl: 4.5 }}>{t('feedsSettings.reading.fileUndated')}</Typography> : null}
        </Box>
      ))}
    </Box>
  );
}

/** One line under a switch: when it was last read, a failure since with its cause, a reading going on. */
function ReadingLines({ reading, scheduledTask }: { reading: FeedReadState | undefined; scheduledTask: boolean }) {
  const { t } = useTranslation(['admin']);
  const when = useWhen();
  if (!reading) return null;
  return (
    <Box sx={{ pl: 4.5 }}>
      <Typography sx={{ ...LINE_SX, ...(reading.stale && !reading.running ? { color: 'kanap.orangeText' } : {}) }}>
        {reading.running
          ? t('feedsSettings.reading.running')
          : reading.last_success_at ? t(`feedsSettings.reading.${reading.stale ? 'lastSuccessStale' : 'lastSuccess'}`, when(reading.last_success_at)) : t('feedsSettings.reading.never')}
      </Typography>
      {reading.last_failure_at && reading.last_error ? (
        <Typography sx={{ fontSize: 12, color: 'kanap.danger' }}>
          {t('feedsSettings.reading.lastFailure', { ...when(reading.last_failure_at), cause: reading.last_error })}
        </Typography>
      ) : null}
      {scheduledTask && !reading.task_enabled ? <Typography sx={LINE_SX}>{t('feedsSettings.reading.taskDisabled')}</Typography> : null}
    </Box>
  );
}

/** The vulnerability emails that wait for the next reading, and the cause of the last failure until an email leaves: after a week they are given up. */
function WaitingEmailsLines({ emails }: { emails: WaitingEmails | undefined }) {
  const { t } = useTranslation(['admin', 'errors']);
  const when = useWhen();
  if (!emails?.waiting && !emails?.last_error) return null;
  return (
    <Box data-testid="waiting-emails" sx={{ pl: 4.5 }}>
      <Typography sx={LINE_SX}>{emails.waiting ? t('feedsSettings.waitingEmails', { count: emails.waiting }) : t('feedsSettings.emailsGivenUp')}</Typography>
      {emails.last_failure_at && emails.last_error ? (
        <Typography sx={{ fontSize: 12, color: 'kanap.danger' }}>
          {t('feedsSettings.reading.lastFailure', { ...when(emails.last_failure_at), cause: t([`errors:${emails.last_error}`, 'errors:email_test_failed']) })}
        </Typography>
      ) : null}
    </Box>
  );
}

/** A switch left of its label, its lock line, refusal and notice under it. */
function FeedSwitch({
  label,
  checked,
  disabled,
  locked,
  hint,
  error,
  notice,
  onChange,
  children,
}: {
  label: string;
  checked: boolean;
  disabled: boolean;
  locked: boolean;
  hint?: string | null;
  error?: string | null;
  notice?: string | null;
  onChange: (checked: boolean) => void;
  children?: React.ReactNode;
}) {
  const { t } = useTranslation(['common']);
  const errorId = React.useId();
  const lockedId = React.useId();
  const describedBy = [locked ? lockedId : null, error ? errorId : null].filter(Boolean).join(' ');
  return (
    <Box sx={{ mb: 1.5 }}>
      <Stack direction="row" alignItems="center" spacing={0.5}>
        <FormControlLabel
          sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: 13 } }}
          control={(
            <Switch
              size="small"
              checked={checked}
              disabled={disabled || locked}
              onChange={(event) => onChange(event.target.checked)}
              inputProps={describedBy ? { 'aria-describedby': describedBy, ...(error ? { 'aria-invalid': true } : {}) } : undefined}
            />
          )}
          label={label}
        />
        {hint ? <InfoHint text={hint} /> : null}
      </Stack>
      {locked ? (
        <Stack direction="row" alignItems="center" spacing={0.5} sx={{ pl: 4.5 }}>
          <LockOutlinedIcon aria-hidden sx={{ fontSize: 14, color: 'kanap.text.tertiary' }} />
          <Typography id={lockedId} sx={LINE_SX}>{t('common:connectionCard.setInFile')}</Typography>
        </Stack>
      ) : null}
      {children}
      {notice ? <Typography role="status" sx={{ fontSize: 12, color: 'kanap.text.secondary', pl: 4.5 }}>{notice}</Typography> : null}
      {error ? <Typography id={errorId} sx={{ fontSize: 12, color: 'kanap.danger', pl: 4.5 }}>{error}</Typography> : null}
    </Box>
  );
}

/** The server refuses a secret while no encryption key is set. */
function encryptionRefused(error: unknown): boolean {
  return (error as { response?: { data?: { code?: string } } })?.response?.data?.code === 'settings_encryption_unavailable';
}

/**
 * The NVD key: tested on the value typed (else the key that applies), saved with Save. "Replace"
 * then an empty field removes the saved key. A key set in the configuration file is shown locked;
 * Test stays.
 */
function NvdKeyCard({ state, onSaved }: { state: InstallationFeedsState; onSaved: (state: InstallationFeedsState) => void }) {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const setting = state.settings.nvd_api_key;
  const [typed, setTyped] = React.useState('');
  const [replacing, setReplacing] = React.useState(false);
  const [saveCount, setSaveCount] = React.useState(0);
  const [sessionTest, setSessionTest] = React.useState<ConnectionTest | null>(null);
  const [notice, setNotice] = React.useState<{ tone: 'success' | 'error'; text: string } | null>(null);

  const key = typed.trim();
  const clearing = replacing && !key && setting.source === 'database';
  const dirty = !!key || clearing;
  const encryptionMissing = !state.encryption_available;

  const edit = (value: string) => {
    setTyped(value);
    setNotice(null);
    setSessionTest(null);
  };
  const cancel = () => {
    setTyped('');
    setReplacing(false);
    setNotice(null);
    setSessionTest(null);
    setSaveCount((count) => count + 1);
  };
  const canCancel = !!typed || replacing;

  const saveMutation = useMutation({
    mutationFn: (sent: string | null) => installationFeedsApi.update({ nvd_api_key: sent }),
    onMutate: () => setNotice(null),
    onSuccess: (next, sent) => {
      setTyped('');
      setReplacing(false);
      setSaveCount((count) => count + 1);
      // A test was of another key than the one saved now (or of none): the card starts again
      // without one, as the e-mail cards do after a save.
      setSessionTest(null);
      setNotice({ tone: 'success', text: t(sent === null ? 'feedsSettings.nvdKey.removed' : 'feedsSettings.nvdKey.saved') });
      onSaved(next);
    },
    onError: (error: unknown) => {
      setNotice({
        tone: 'error',
        text: encryptionRefused(error) ? t('aiModels.secretNotWritable') : getApiErrorMessage(error, t, t('feedsSettings.saveFailed')),
      });
    },
  });

  const testMutation = useMutation({
    mutationFn: () => installationFeedsApi.testNvdKey(key || null),
    onMutate: () => {
      setNotice(null);
      setSessionTest(null);
    },
    onSuccess: (result) => {
      setSessionTest({
        ok: result.ok,
        tested_at: result.tested_at,
        ...(result.ok ? { detail: t('feedsSettings.nvdKey.accepted') } : { cause: t(`feedsSettings.nvdKey.${result.outcome}`) }),
      });
    },
    onError: (error: unknown) => {
      setSessionTest({ ok: false, tested_at: new Date().toISOString(), cause: getApiErrorMessage(error, t, t('feedsSettings.nvdKey.unreachable')) });
    },
  });

  return (
    <ConnectionCard
      title={t('feedsSettings.nvdKey.title')}
      hint={t('feedsSettings.nvdKey.cardHint')}
      configured={setting.has_value}
      dirty={dirty}
      sessionTest={sessionTest}
      testing={testMutation.isPending}
      saving={saveMutation.isPending}
      onTest={() => testMutation.mutate()}
      testDisabled={!key && !setting.has_value}
      onSave={() => saveMutation.mutate(key || null)}
      saveDisabled={!!key && encryptionMissing}
      onCancel={canCancel ? cancel : undefined}
      source={setting.locked ? 'file' : 'screen'}
      fileHint={t('feedsSettings.nvdKey.fileHint', { product: PRODUCT_NAME })}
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
          label={t('feedsSettings.nvdKey.field')}
          hint={t('feedsSettings.nvdKey.hint')}
          stored={setting.has_value}
          value={typed}
          onChange={edit}
          onReplace={() => setReplacing(true)}
          onCancel={canCancel ? cancel : undefined}
          locked={locked}
          error={setting.stored_unreadable && !key ? t('feedsSettings.nvdKey.storedUnreadable') : null}
        />
      )}
    </ConnectionCard>
  );
}

/**
 * Administration > Installation > External feeds: the vulnerabilities, the CVE.org list, the fixes
 * announced by vendors, the packages of the Linux distributions and the living catalog of technologies, each switched on or off at once
 * (saved by itself, without a restart), with the state of its reading; the NVD key in a connection card. A value of the
 * configuration file is locked. In the cloud, turning the vulnerabilities off is confirmed first:
 * their pages and columns go for every workspace. Switching a feed on starts its first reading.
 */
export default function InstallationFeedsPage() {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const { isSingleTenant, refresh } = useFeatures();
  const dialogs = useKanapDialogs();
  const queryClient = useQueryClient();
  const autosave = useSettingsAutosave();
  const query = useQuery<InstallationFeedsState>({
    queryKey: INSTALLATION_FEEDS_QUERY_KEY,
    queryFn: () => installationFeedsApi.get(),
  });
  const [kadratisStarted, setKadratisStarted] = React.useState(false);
  const status = useQuery<FeedReadStates>({
    queryKey: INSTALLATION_FEEDS_STATUS_QUERY_KEY,
    queryFn: () => installationFeedsApi.status(),
    refetchInterval: ({ state: { data } }) => (
      kadratisStarted && !data?.kadratis?.last_success_at && !data?.kadratis?.last_failure_at ? KADRATIS_REFRESH_MS : STATUS_REFRESH_MS),
  });
  const state = query.data;
  // What is on screen until the server answers, and the first readings started on this page.
  const [chosen, setChosen] = React.useState<Partial<Record<FeedSwitchKey, boolean>>>({});
  const [started, setStarted] = React.useState<Partial<Record<FeedSwitchKey, boolean>>>({});

  const applyState = (next: InstallationFeedsState) => {
    queryClient.setQueryData(INSTALLATION_FEEDS_QUERY_KEY, next);
    void queryClient.invalidateQueries({ queryKey: INSTALLATION_FEEDS_STATUS_QUERY_KEY });
  };

  const valueOf = (key: FeedSwitchKey) => chosen[key] ?? state?.settings[key].value ?? false;

  const choose = async (key: FeedSwitchKey, value: boolean, firstReading: boolean) => {
    if (key === 'vulnerability_feed_enabled' && !value && !isSingleTenant) {
      const confirmed = await dialogs.confirm({
        title: t('feedsSettings.turnOffConfirm.title'),
        message: t('feedsSettings.turnOffConfirm.message'),
        confirmLabel: t('feedsSettings.turnOffConfirm.confirm'),
        intent: 'danger',
      });
      if (!confirmed) return;
    }
    setChosen((current) => ({ ...current, [key]: value }));
    setStarted((current) => ({ ...current, [key]: false }));
    autosave.choose(key, async () => {
      let settled = true;
      try {
        const next = await installationFeedsApi.update({ [key]: value });
        applyState(next);
        if (firstReading && value) setStarted((current) => ({ ...current, [key]: true }));
        if (key === 'kadratis_feed_enabled') setKadratisStarted(value);
        // The menus, pages and columns of this browser follow at once.
        await refresh();
      } catch (failure) {
        if (isTransientSaveFailure(failure)) settled = false;
        throw failure;
      } finally {
        if (settled) {
          setChosen((current) => {
            if (current[key] !== value) return current;
            const next = { ...current };
            delete next[key];
            return next;
          });
        }
      }
    });
  };

  const refusal = (key: FeedSwitchKey) => {
    const failure = autosave.errorOf(key);
    return failure ? getApiErrorMessage(failure, t, t('feedsSettings.saveFailed')) : null;
  };

  const vulnerabilitiesOn = valueOf('vulnerability_feed_enabled');
  return (
    <SettingsPage
      title={t('feedsSettings.title')}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="ops.feeds" />}
      loading={query.isLoading}
      error={query.isError ? getApiErrorMessage(query.error, t, t('feedsSettings.loadFailed')) : undefined}
    >
      {state ? (
        <>
          {!isSingleTenant && <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('feedsSettings.cloudScope')}</Typography>}
          <SettingsSection variant="flat" title={t('feedsSettings.sourcesSection')}>
            {SWITCHES.map(({ key, label, reading, firstReading }) => {
              const setting = state.settings[key];
              const needs = vulnerabilitiesOn ? undefined : NEEDS_VULNERABILITIES[key];
              const adds = ADDS[key];
              const readNow = !needs && valueOf(key);
              return (
                <FeedSwitch
                  key={key}
                  label={t(label)}
                  checked={valueOf(key)}
                  disabled={!!needs}
                  locked={setting.locked}
                  hint={needs ? t(needs) : adds ? t(adds) : null}
                  error={refusal(key)}
                  notice={started[key] ? t('feedsSettings.firstReadingStarted') : null}
                  onChange={(value) => void choose(key, value, firstReading)}
                >
                  {reading && reading !== 'kadratis' ? <ReadingLines reading={status.data?.[reading]} scheduledTask={key !== 'cve_list_feed_enabled'} /> : null}
                  {reading === 'kadratis' && readNow && status.data?.kadratis ? <KadratisReading reading={status.data.kadratis} /> : null}
                  {key === 'linux_packages_feed_enabled' && readNow && status.data?.distributions?.length ? <DistributionReadings readings={status.data.distributions} /> : null}
                  {key === 'vulnerability_feed_enabled' ? <WaitingEmailsLines emails={status.data?.emails} /> : null}
                </FeedSwitch>
              );
            })}
          </SettingsSection>
          <SettingsSection variant="flat" title={t('feedsSettings.keysSection')}>
            <NvdKeyCard state={state} onSaved={applyState} />
          </SettingsSection>
        </>
      ) : null}
    </SettingsPage>
  );
}
