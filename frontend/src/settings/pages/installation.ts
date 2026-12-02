import { administrator, allOf, byMode, fullDataAccess, platformAdmin } from '../accessRule';
import type { SettingsPageEntry } from './types';

/**
 * Settings of the installation, in the Installation section of the Administration menu. On site,
 * the Administrator role with access to all data sets them on the organisation host; in the cloud,
 * the platform administrator on the platform host (`isInstallationOperator`, `pages/admin/adminMenu.ts`).
 */
export const INSTALLATION_OPERATOR = byMode({ onprem: allOf(administrator, fullDataAccess), cloud: platformAdmin });

export const INSTALLATION_SETTINGS_PAGES: SettingsPageEntry[] = [
  {
    id: 'ops.email',
    scope: 'installation',
    path: '/admin/installation/email',
    component: 'InstallationEmailPage',
    labelKey: 'nav:sidebar.admin.email',
    menuKeys: ['nav:workspaces.admin', 'nav:sidebar.admin.sections.installation'],
    settingKeys: [
      'admin:emailSettings.choice.smtp',
      'admin:emailSettings.choice.resend',
      'admin:emailSettings.smtp.host',
      'admin:emailSettings.smtp.port',
      'admin:emailSettings.smtp.secure',
      'admin:emailSettings.smtp.user',
      'admin:emailSettings.smtp.from',
      'admin:emailSettings.resend.key',
    ],
    open: INSTALLATION_OPERATOR,
    change: INSTALLATION_OPERATOR,
    availability: { cloud: ['platform'], onprem: ['organization'] },
    doc: { page: 'email' },
  },
  {
    id: 'ops.security',
    scope: 'installation',
    path: '/admin/installation/security',
    component: 'InstallationSecurityPage',
    labelKey: 'nav:sidebar.admin.security',
    menuKeys: ['nav:workspaces.admin', 'nav:sidebar.admin.sections.installation'],
    settingKeys: [
      'admin:securitySettings.sessionsSection',
      'admin:securitySettings.sessionIdle',
      'admin:securitySettings.passwordResetLink',
      'admin:securitySettings.invitationLink',
      'admin:securitySettings.retentionSection',
      'admin:securitySettings.signInEvents',
    ],
    open: INSTALLATION_OPERATOR,
    change: INSTALLATION_OPERATOR,
    availability: { cloud: ['platform'], onprem: ['organization'] },
    doc: { page: 'security' },
  },
  {
    id: 'ops.feeds',
    scope: 'installation',
    path: '/admin/installation/feeds',
    component: 'InstallationFeedsPage',
    labelKey: 'nav:sidebar.admin.externalFeeds',
    menuKeys: ['nav:workspaces.admin', 'nav:sidebar.admin.sections.installation'],
    settingKeys: [
      'admin:feedsSettings.vulnerabilities',
      'admin:feedsSettings.cveList',
      'admin:feedsSettings.technologyCatalog',
      'admin:feedsSettings.nvdKey.field',
    ],
    open: INSTALLATION_OPERATOR,
    change: INSTALLATION_OPERATOR,
    availability: { cloud: ['platform'], onprem: ['organization'] },
    doc: { page: 'external-feeds' },
  },
  {
    id: 'ops.scheduled-tasks',
    scope: 'installation',
    path: '/admin/installation/scheduled-tasks',
    component: 'ScheduledTasksPage',
    labelKey: 'nav:sidebar.platform.scheduledTasks',
    menuKeys: ['nav:workspaces.admin', 'nav:sidebar.admin.sections.installation'],
    settingKeys: [
      'admin:scheduledTasks.columns.schedule',
      'admin:scheduledTasks.columns.enabled',
      'admin:scheduledTasks.columns.lastRun',
      'admin:scheduledTasks.actions.runNow',
    ],
    open: INSTALLATION_OPERATOR,
    change: INSTALLATION_OPERATOR,
    availability: { cloud: ['platform'], onprem: ['organization'] },
    doc: { page: 'scheduled-tasks' },
  },
  {
    // Read only: what the application read from its configuration file at start, secrets masked.
    id: 'ops.configuration-file',
    scope: 'installation',
    path: '/admin/installation/configuration-file',
    component: 'InstallationConfigurationFilePage',
    labelKey: 'nav:sidebar.admin.configurationFile',
    menuKeys: ['nav:workspaces.admin', 'nav:sidebar.admin.sections.installation'],
    settingKeys: [
      'admin:configurationFile.source.file',
      'admin:configurationFile.source.database',
      'admin:configurationFile.source.default',
      'admin:configurationFile.filter',
    ],
    open: INSTALLATION_OPERATOR,
    change: INSTALLATION_OPERATOR,
    availability: { cloud: ['platform'], onprem: ['organization'] },
    doc: { page: 'on-premise/configuration-file' },
  },
];
