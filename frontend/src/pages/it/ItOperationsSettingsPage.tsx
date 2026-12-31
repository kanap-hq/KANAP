import React from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation, useNavigate } from 'react-router-dom';
import { SettingsPage, useSettingsAutosave } from '../../components/settings';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { useAuth } from '../../auth/AuthContext';
import { useFeatures } from '../../config/FeaturesContext';
import ForbiddenPage from '../ForbiddenPage';
import WorkspaceTabs from '../portfolio/workspace/WorkspaceTabs';
import { GlpiMatchesPanel } from './GlpiMatchesPanel';
import { NetboxSyncPanel } from './NetboxSyncPage';
import ItSettingsLists from './settings/ItSettingsLists';
import ItVulnerabilitySettings from './settings/ItVulnerabilitySettings';

const LISTS_TAB = 'lists';
const VULNERABILITIES_TAB = 'vulnerabilities';
const NETBOX_TAB = 'netbox';
const GLPI_TAB = 'glpi';
const SETTINGS_PATH = '/it/settings';

/** The tab named by the address: `/it/settings/<tab>`, or the former `?tab=` of the page. */
function requestedTab(pathname: string, search: string): string | null {
  const segment = /^\/it\/settings\/([^/]+)/.exec(pathname)?.[1];
  return segment ?? new URLSearchParams(search).get('tab');
}

/**
 * IT settings: the reusable lists, the vulnerabilities (absent while their feed is off), and the
 * matches with Netbox and with GLPI. Each tab is shown only to someone who may open it; the tab is in the path
 * (`/it/settings/lists`, `/it/settings/vulnerabilities`, `/it/settings/netbox`,
 * `/it/settings/glpi`).
 * An address without a tab, with a tab the person cannot open or with the former `?tab=` is
 * replaced by the tab on screen, its other parameters kept (a former Netbox link names a record state).
 */
export default function ItOperationsSettingsPage() {
  const { t } = useTranslation(['it', 'common']);
  const { hasLevel } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const canLists = hasLevel('settings', 'reader');
  const canConnectors = hasLevel('infrastructure', 'admin');
  // The matches save themselves; the page header shows their state on their tab.
  const netboxAutosave = useSettingsAutosave();
  const glpiAutosave = useSettingsAutosave();
  const vulnerabilitiesAutosave = useSettingsAutosave();
  const { config } = useFeatures();
  const tabs = [
    ...(canLists ? [{ key: LISTS_TAB, label: t('pages.settings.tabs.lists') }] : []),
    ...(canLists && config.features.vulnerabilityFeed ? [{ key: VULNERABILITIES_TAB, label: t('pages.vulnerabilities.title') }] : []),
    ...(canConnectors ? [
      { key: NETBOX_TAB, label: t('pages.settings.tabs.netbox') },
      { key: GLPI_TAB, label: t('pages.settings.tabs.glpi') },
    ] : []),
  ];
  const requested = requestedTab(location.pathname, location.search);
  const active = tabs.some((tab) => tab.key === requested) ? requested! : (tabs[0]?.key ?? '');

  // The help button reads the address: it always names the tab on screen.
  React.useEffect(() => {
    if (!active) return;
    const params = new URLSearchParams(location.search);
    const legacy = params.has('tab');
    params.delete('tab');
    if (location.pathname === `${SETTINGS_PATH}/${active}` && !legacy) return;
    const search = params.toString();
    navigate({ pathname: `${SETTINGS_PATH}/${active}`, search: search ? `?${search}` : '' }, { replace: true });
  }, [active, location.pathname, location.search, navigate]);

  const changeTab = (next: string) => {
    navigate({ pathname: `${SETTINGS_PATH}/${next}`, search: location.search }, { replace: true });
  };

  if (!active) return <ForbiddenPage />;

  const tabRow = <WorkspaceTabs tabs={tabs} activeTab={active} onTabChange={changeTab} ariaLabel={t('pages.settings.title')} />;
  const other = active === NETBOX_TAB
    ? { content: <NetboxSyncPanel autosave={netboxAutosave} />, status: netboxAutosave.status, pageId: 'it.settings-netbox' }
    : active === GLPI_TAB
      ? { content: <GlpiMatchesPanel autosave={glpiAutosave} />, status: glpiAutosave.status, pageId: 'it.settings-glpi' }
      : active === VULNERABILITIES_TAB
        ? { content: <ItVulnerabilitySettings autosave={vulnerabilitiesAutosave} />, status: vulnerabilitiesAutosave.status, pageId: 'it.settings-vulnerabilities' }
        : null;
  if (!canLists && other) {
    return (
      <SettingsPage title={t('pages.settings.title')} tabs={tabRow} status={other.status} history={<SettingsHistoryButton key={other.pageId} pageId={other.pageId} />}>
        {other.content}
      </SettingsPage>
    );
  }
  return <ItSettingsLists title={t('pages.settings.title')} tabs={tabRow} other={other} />;
}
