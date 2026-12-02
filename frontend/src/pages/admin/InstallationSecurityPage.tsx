import React from 'react';
import { Typography } from '@mui/material';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  DurationField,
  SettingsPage,
  SettingsSection,
  useSettingsAutosave,
  type DurationUnit,
} from '../../components/settings';
import { useKanapDialogs } from '../../components/design';
import { useFeatures } from '../../config/FeaturesContext';
import { useLocale } from '../../i18n/useLocale';
import { getApiErrorMessage } from '../../utils/apiErrorMessage';
import {
  installationSecurityApi,
  type InstallationSecurityState,
  type SecuritySetting,
  type SecuritySettingKey,
} from './installationSecurityApi';

/** The query of the installation's security settings; only the operator of the installation reads them. */
export const INSTALLATION_SECURITY_QUERY_KEY = ['admin-installation-security'] as const;

const DAY = 86_400;
const DURATION_UNITS: readonly DurationUnit[] = ['minutes', 'hours', 'days'];
const DAY_UNIT: readonly DurationUnit[] = ['days'];

/** The durations of the section "Sessions and links", in seconds, in screen order. */
const DURATIONS: ReadonlyArray<{ key: SecuritySettingKey; label: string; hint?: string }> = [
  { key: 'session_idle_seconds', label: 'securitySettings.sessionIdle' },
  { key: 'password_reset_link_seconds', label: 'securitySettings.passwordResetLink', hint: 'securitySettings.passwordResetLinkHint' },
  { key: 'invitation_link_seconds', label: 'securitySettings.invitationLink' },
];

/** What the field shows: the value set here or in the file; empty while the default applies. */
function shownValue(setting: SecuritySetting): number | null {
  return setting.source === 'default' ? null : setting.value;
}

/**
 * Administration > Installation > Security: how long a session lasts without activity, how long a
 * reset or invitation link stays valid, and how long sign-in events are kept. Saved field by field;
 * a value set in the configuration file is shown locked. A retention shorter than the one that
 * applies is confirmed first: the night's task then deletes the older events.
 */
export default function InstallationSecurityPage() {
  const { t } = useTranslation(['admin', 'common', 'errors']);
  const { isSingleTenant } = useFeatures();
  const locale = useLocale();
  const dialogs = useKanapDialogs();
  const queryClient = useQueryClient();
  const autosave = useSettingsAutosave();
  // The address of the page: once the browser shows another one (its way back or forward, which
  // changes the address before the field loses the focus), nothing is confirmed from here.
  const addressRef = React.useRef(window.location.pathname);
  const query = useQuery<InstallationSecurityState>({
    queryKey: INSTALLATION_SECURITY_QUERY_KEY,
    queryFn: () => installationSecurityApi.get(),
  });
  const state = query.data;

  const save = (key: SecuritySettingKey) => async (value: number | null) => {
    const next = await installationSecurityApi.update({ [key]: value });
    queryClient.setQueryData(INSTALLATION_SECURITY_QUERY_KEY, next);
  };
  const refusal = (key: SecuritySettingKey) => {
    const failure = autosave.errorOf(key);
    return failure ? getApiErrorMessage(failure, t, t('securitySettings.saveFailed')) : null;
  };

  const retention = state?.settings.sign_in_event_retention_days;
  /**
   * A shorter retention than the one that applies deletes events tonight: asked first. Escape cancels.
   * A deletion is never confirmed from another page: once the address is no longer the page's (the
   * browser's way back or forward), the shorter retention is dropped, unasked and unsent. The app's
   * links ask before the address changes.
   */
  const confirmRetention = async (seconds: number | null) => {
    if (!retention) return false;
    const days = seconds === null ? retention.default : seconds / DAY;
    if (days >= retention.value) return true;
    if (window.location.pathname !== addressRef.current) return false;
    return dialogs.confirm({
      title: t('securitySettings.retentionConfirm.title'),
      message: t(isSingleTenant ? 'securitySettings.retentionConfirm.messageSite' : 'securitySettings.retentionConfirm.messageCloud', {
        days: new Intl.NumberFormat(locale).format(days),
      }),
      confirmLabel: t('securitySettings.retentionConfirm.confirm'),
      intent: 'danger',
    });
  };

  return (
    <SettingsPage
      title={t('securitySettings.title')}
      status={autosave.status}
      history={<SettingsHistoryButton pageId="ops.security" />}
      loading={query.isLoading}
      error={query.isError ? getApiErrorMessage(query.error, t, t('securitySettings.loadFailed')) : undefined}
    >
      {state && retention ? (
        <>
          {!isSingleTenant && (
            <Typography sx={{ fontSize: 13, color: 'kanap.text.secondary' }}>{t('securitySettings.cloudScope')}</Typography>
          )}
          <SettingsSection variant="flat" title={t('securitySettings.sessionsSection')}>
            {DURATIONS.map(({ key, label, hint }) => {
              const setting = state.settings[key];
              return (
                <DurationField
                  key={key}
                  autosave={autosave}
                  field={key}
                  label={t(label)}
                  hint={hint ? t(hint) : undefined}
                  value={shownValue(setting)}
                  defaultValue={setting.default}
                  min={setting.min}
                  max={setting.max}
                  units={DURATION_UNITS}
                  locked={setting.locked}
                  fileUnreadable={setting.file_unreadable}
                  error={refusal(key)}
                  save={save(key)}
                />
              );
            })}
            <Typography sx={{ fontSize: 12, color: 'kanap.text.tertiary', mt: 1 }}>{t('securitySettings.sessionsNote')}</Typography>
          </SettingsSection>
          <SettingsSection variant="flat" title={t('securitySettings.retentionSection')}>
            <DurationField
              autosave={autosave}
              field="sign_in_event_retention_days"
              label={t('securitySettings.signInEvents')}
              value={shownValue(retention) === null ? null : retention.value * DAY}
              defaultValue={retention.default * DAY}
              min={retention.min * DAY}
              max={retention.max * DAY}
              units={DAY_UNIT}
              locked={retention.locked}
              fileUnreadable={retention.file_unreadable}
              error={refusal('sign_in_event_retention_days')}
              save={(seconds) => save('sign_in_event_retention_days')(seconds === null ? null : seconds / DAY)}
              confirm={confirmRetention}
            />
          </SettingsSection>
        </>
      ) : null}
    </SettingsPage>
  );
}
