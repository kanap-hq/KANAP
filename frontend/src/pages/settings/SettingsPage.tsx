import { useState } from 'react';
import { Tab, Tabs } from '@mui/material';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SettingsPage as SettingsFrame } from '../../components/settings';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../config/FeaturesContext';
import type { AutosaveStatus } from '../../hooks/useAutosave';
import ProfileTab from './ProfileTab';
import SecurityTab from './SecurityTab';
import NotificationsTab from './NotificationsTab';
import AppearanceTab from './AppearanceTab';
import ConnectedAppsTab from './ConnectedAppsTab';

type TabSlug = 'profile' | 'security' | 'notifications' | 'appearance' | 'connected-apps';

const tabLabelKeys: Record<TabSlug, string> = {
  profile: 'tabs.profile',
  security: 'tabs.security',
  notifications: 'tabs.notifications',
  appearance: 'tabs.appearance',
  'connected-apps': 'tabs.connectedApps',
};

export default function SettingsPage() {
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const { t } = useTranslation('settings');
  const { config } = useFeatures();
  const { hasLevel, profile } = useAuth();
  // The password of one's own account: shown when the person has one, an account linked to Microsoft included.
  const showSecurity = profile?.has_password === true;
  // Connected applications use the MCP server: shown when the instance offers it and the user may use it.
  const showConnectedApps = config.features.aiMcp && hasLevel('ai_mcp', 'reader');
  const tabSlugs: TabSlug[] = [
    'profile',
    ...(showSecurity ? (['security'] as const) : []),
    'notifications',
    'appearance',
    ...(showConnectedApps ? (['connected-apps'] as const) : []),
  ];
  // An address of a tab the person does not have (or no longer exists) shows the profile.
  const activeSlug: TabSlug = tabSlugs.includes(tab as TabSlug) ? (tab as TabSlug) : 'profile';
  // The save state of the notifications, shown in the header while their tab is open.
  const [notificationsStatus, setNotificationsStatus] = useState<AutosaveStatus | undefined>(undefined);

  const handleTabChange = (_: unknown, index: number) => {
    navigate(`/settings/${tabSlugs[index]}`, { replace: true });
  };

  return (
    // The frame of every settings page: the title aligned with the tabs and the content.
    <SettingsFrame
      title={t('pageTitle')}
      status={activeSlug === 'notifications' ? notificationsStatus : undefined}
      tabs={(
        <Tabs value={tabSlugs.indexOf(activeSlug)} onChange={handleTabChange} aria-label={t('pageTitle')}>
          {tabSlugs.map((slug) => (
            <Tab key={slug} label={t(tabLabelKeys[slug])} />
          ))}
        </Tabs>
      )}
    >
      {activeSlug === 'profile' && <ProfileTab />}
      {activeSlug === 'security' && <SecurityTab />}
      {activeSlug === 'notifications' && <NotificationsTab onStatus={setNotificationsStatus} />}
      {activeSlug === 'appearance' && <AppearanceTab />}
      {activeSlug === 'connected-apps' && <ConnectedAppsTab />}
    </SettingsFrame>
  );
}
