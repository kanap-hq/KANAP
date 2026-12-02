import { useState, type ComponentType } from 'react';
import { Navigate, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SettingsPage as SettingsFrame } from '../../components/settings';
import { SettingsHistoryButton } from '../../components/history/SettingsHistoryButton';
import { useAuth } from '../../auth/AuthContext';
import ClassificationTab from './settings/ClassificationTab';
import EmploymentTypesTab from './settings/EmploymentTypesTab';
import PhaseTemplatesTab from './settings/PhaseTemplatesTab';
import ScoringTab from './settings/ScoringTab';
import SkillsTab from './settings/SkillsTab';
import { TabActionsProvider, TabActionsSlot } from './settings/TabActions';
import TeamsTab from './settings/TeamsTab';
import WorkspaceTabs from './workspace/WorkspaceTabs';
import {
  DEFAULT_SETTINGS_TAB, SETTINGS_TABS, isSettingsTabSlug, settingsTabPath, type SettingsTabSlug,
} from './settings/tabs';
import type { SettingsTabProps } from './settings/types';

const TAB_CONTENT: Record<SettingsTabSlug, ComponentType<SettingsTabProps>> = {
  criteria: ScoringTab,
  skills: SkillsTab,
  'phase-templates': PhaseTemplatesTab,
  classification: ClassificationTab,
  teams: TeamsTab,
  'contract-types': EmploymentTypesTab,
};

/**
 * The portfolio settings page, on the settings frame: one tab per list under the title, the open
 * tab in the address (`/portfolio/settings/<slug>`). Only the open tab is mounted: it loads its own
 * lists and puts its buttons in the title row, which a reader does not get.
 */
export default function SettingsPage() {
  const { hasLevel } = useAuth();
  const { t } = useTranslation(['portfolio', 'common']);
  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const canEdit = hasLevel('portfolio_settings', 'admin');
  const [actionsSlot, setActionsSlot] = useState<HTMLElement | null>(null);

  if (!isSettingsTabSlug(tab)) return <Navigate to={settingsTabPath(DEFAULT_SETTINGS_TAB)} replace />;

  const ActiveTab = TAB_CONTENT[tab];

  return (
    <SettingsFrame
      title={t('settings.title')}
      readOnly={!canEdit}
      actions={<TabActionsSlot ref={setActionsSlot} />}
      history={<SettingsHistoryButton key={tab} pageId={`portfolio.settings-${tab}`} />}
      tabs={(
        <WorkspaceTabs
          tabs={SETTINGS_TABS.map((entry) => ({ key: entry.slug, label: t(entry.labelKey) }))}
          activeTab={tab}
          onTabChange={(next) => navigate(settingsTabPath(next as SettingsTabSlug), { replace: true })}
          ariaLabel={t('settings.title')}
        />
      )}
    >
      <TabActionsProvider value={actionsSlot}>
        <ActiveTab key={tab} canEdit={canEdit} />
      </TabActionsProvider>
    </SettingsFrame>
  );
}
