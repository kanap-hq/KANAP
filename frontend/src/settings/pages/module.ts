import { allOf, anyOf, custom, fullDataAccess, level } from '../accessRule';
import type { SettingsPageEntry } from './types';

// Budget administration (`pages/operations/operationAccess.ts`): every page is reserved to people
// with access to all data.
const budgetSettingsAdmin = allOf(fullDataAccess, level('budget_ops', 'admin'));
// A settings page of the budget opens read-only to the readers of budget administration.
const budgetSettingsReader = allOf(fullDataAccess, level('budget_ops', 'reader'));
const budgetLinesAdmin = allOf(fullDataAccess, level('budget', 'admin'));
const budgetReader = anyOf(level('budget', 'reader'), level('budget_ops', 'reader'));
const masterDataAdmin = allOf(
  fullDataAccess,
  budgetReader,
  anyOf(level('budget_ops', 'admin'), level('companies', 'admin'), level('departments', 'admin')),
);
const anyBudgetOperation = (settingsLevel: 'reader' | 'admin') => allOf(
  fullDataAccess,
  anyOf(
    level('budget_ops', settingsLevel),
    level('budget', 'admin'),
    allOf(budgetReader, anyOf(level('companies', 'admin'), level('departments', 'admin'))),
  ),
);

const BUDGET_MENU = ['nav:workspaces.budgetManagement', 'nav:sidebar.ops.administration'];
const budgetOperation = (
  id: string,
  segment: string,
  component: string,
  labelKey: string,
  settingKeys: string[],
  rule: SettingsPageEntry['open'],
  doc: SettingsPageEntry['doc'],
  change: SettingsPageEntry['change'] = rule,
): SettingsPageEntry => ({
  id,
  scope: 'module',
  module: 'budget',
  path: `/ops/operations/${segment}`,
  component,
  labelKey,
  menuKeys: BUDGET_MENU,
  settingKeys,
  open: rule,
  change,
  availability: {},
  doc,
});

const agentsAvailable = custom('aiAgentsInstance');

// The portfolio settings page: one line per tab, the tab in the address (`/portfolio/settings/<slug>`).
const portfolioSettingsTab = (
  slug: string,
  file: string,
  labelKey: string,
  settingKeys: string[],
  section?: string,
): SettingsPageEntry => ({
  id: `portfolio.settings-${slug}`,
  scope: 'module',
  module: 'portfolio',
  path: '/portfolio/settings',
  tab: { value: slug, in: 'path' },
  component: 'PortfolioSettingsPage',
  source: `pages/portfolio/settings/${file}.tsx`,
  labelKey,
  menuKeys: ['nav:workspaces.portfolio', 'nav:sidebar.portfolio.settings'],
  settingKeys,
  open: level('portfolio_settings', 'reader'),
  change: level('portfolio_settings', 'admin'),
  availability: {},
  doc: section ? { page: 'portfolio-settings', section } : { page: 'portfolio-settings' },
});

const PORTFOLIO_SETTINGS_TABS: SettingsPageEntry[] = [
  portfolioSettingsTab('criteria', 'ScoringTab', 'portfolio:settings.tabs.scoringCriteria', [
    'portfolio:settings.scoring.mandatoryBypassTitle',
    'portfolio:settings.scoring.title',
    'portfolio:settings.actions.addCriterion',
    'portfolio:settings.scoring.chips.weight',
    'portfolio:settings.scoring.chips.inverted',
  ], 'Scoring Criteria'),
  portfolioSettingsTab('skills', 'SkillsTab', 'portfolio:settings.tabs.skills', [
    'portfolio:settings.actions.addSkill',
    'portfolio:settings.actions.seedDefaults',
    'portfolio:settings.skills.empty',
  ], 'Skills'),
  portfolioSettingsTab('phase-templates', 'PhaseTemplatesTab', 'portfolio:settings.tabs.phaseTemplates', [
    'portfolio:settings.actions.addTemplate',
    'portfolio:settings.phaseTemplates.chips.phaseCount',
    'portfolio:settings.phaseTemplates.empty',
  ], 'Phase Templates'),
  // The four lists' titles are in the files of their sections: the tab file names them in its messages.
  portfolioSettingsTab('classification', 'ClassificationTab', 'portfolio:settings.tabs.classification', [
    'portfolio:settings.classification.messages.updateSourceFailed',
    'portfolio:settings.classification.messages.updateCategoryFailed',
    'portfolio:settings.classification.messages.updateStreamFailed',
    'portfolio:settings.classification.messages.updateTaskTypeFailed',
  ], 'Classification'),
  // The manual has no section on the teams yet.
  portfolioSettingsTab('teams', 'TeamsTab', 'portfolio:settings.tabs.teams', [
    'portfolio:settings.actions.addTeam',
    'portfolio:settings.actions.seedDefaults',
    'portfolio:settings.teams.memberCount',
    'portfolio:settings.labels.system',
  ]),
  portfolioSettingsTab('contract-types', 'EmploymentTypesTab', 'portfolio:settings.tabs.employmentTypes', [
    'portfolio:settings.actions.addEmploymentType',
    'portfolio:settings.actions.seedDefaults',
    'portfolio:settings.employmentTypes.usageCount',
    'portfolio:settings.labels.system',
  ], 'Contract Types'),
];

/** Settings of a module, in its own section. Organisation host only, both modes. */
export const MODULE_SETTINGS_PAGES: SettingsPageEntry[] = [
  {
    id: 'budget.settings-home',
    scope: 'module',
    module: 'budget',
    path: '/ops/operations',
    component: 'BudgetOperationsLandingPage',
    labelKey: 'nav:sidebar.ops.administration',
    menuKeys: ['nav:workspaces.budgetManagement'],
    settingKeys: [
      'ops:operations.cards.currencyTitle',
      'ops:operations.cards.budgetColumnsTitle',
      'ops:operations.cards.freezeTitle',
      'ops:operations.cards.copyBudgetTitle',
    ],
    open: anyBudgetOperation('reader'),
    change: anyBudgetOperation('admin'),
    availability: {},
    doc: { page: 'budget-operations' },
  },
  budgetOperation(
    'budget.currency',
    'currency',
    'CurrencySettingsPage',
    'ops:operations.cards.currencyTitle',
    [
      'ops:operations.currency.reportingCurrency',
      'ops:operations.currency.defaultCurrency',
      'ops:operations.currency.allowedCurrencies',
      'ops:operations.currency.fxRatesTitle',
    ],
    budgetSettingsReader,
    { page: 'currencies' },
    budgetSettingsAdmin,
  ),
  budgetOperation(
    'budget.columns',
    'columns',
    'BudgetColumnsSettingsPage',
    'ops:operations.cards.budgetColumnsTitle',
    [
      'ops:operations.budgetColumnsSettings.name',
      'ops:operations.budgetColumnsSettings.shown',
      'ops:operations.budgetColumnsSettings.follows',
      'ops:operations.budgetColumnsSettings.default',
    ],
    budgetSettingsReader,
    { page: 'budget-operations', section: 'Budget columns' },
    budgetSettingsAdmin,
  ),
  budgetOperation(
    'budget.allocation-default',
    'allocation-default',
    'AllocationDefaultPage',
    'ops:operations.cards.allocationDefaultTitle',
    [
      'ops:operations.allocationDefault.method',
      'ops:operations.allocationDefault.mode',
      'ops:operations.allocationDefault.companies',
      'ops:operations.allocationDefault.year',
    ],
    budgetSettingsReader,
    { page: 'budget-operations', section: 'Default Allocation Method' },
    budgetSettingsAdmin,
  ),
  budgetOperation(
    'budget.freeze',
    'freeze',
    'BudgetFreezePage',
    'ops:operations.cards.freezeTitle',
    [
      'ops:operations.freeze.column',
      'ops:operations.freeze.cell',
      'ops:operations.freeze.freezeBoth',
      'ops:operations.freeze.frozen',
    ],
    budgetSettingsReader,
    { page: 'budget-operations', section: 'Freeze / Unfreeze Data' },
    budgetSettingsAdmin,
  ),
  budgetOperation(
    'budget.copy-budget',
    'copy-budget',
    'CopyBudgetPage',
    'ops:operations.cards.copyBudgetTitle',
    [
      'ops:operations.copyBudget.amounts',
      'ops:operations.copyBudget.allocations',
      'ops:operations.copyBudget.destinationColumn',
      'ops:operations.copyBudget.destinationYear',
    ],
    budgetLinesAdmin,
    { page: 'budget-operations', section: 'Copy Budget Columns' },
  ),
  budgetOperation(
    'budget.column-reset',
    'column-reset',
    'BudgetColumnResetPage',
    'ops:operations.cards.resetColumnTitle',
    [
      'ops:operations.columnReset.budgetColumn',
      'ops:operations.columnReset.year',
      'ops:operations.columnReset.clearColumn',
    ],
    budgetLinesAdmin,
    { page: 'budget-operations', section: 'Clear a budget column' },
  ),
  budgetOperation(
    'budget.master-data-freeze',
    'master-data-freeze',
    'MasterDataFreezePage',
    'ops:operations.cards.masterDataFreezeTitle',
    [
      'master-data:admin.freeze.companiesMetrics',
      'master-data:admin.freeze.departmentsMetrics',
      'master-data:admin.freeze.scopeCompanies',
      'master-data:admin.freeze.scopeDepartments',
    ],
    masterDataAdmin,
    { page: 'master-data-operations', section: 'Freeze master data' },
  ),
  budgetOperation(
    'budget.metrics-copy',
    'metrics-copy',
    'MasterDataCopyPage',
    'ops:operations.cards.metricsCopyTitle',
    [
      'master-data:admin.copy.sourceYear',
      'master-data:admin.copy.destinationYear',
      'master-data:admin.copy.companyMetrics',
      'master-data:admin.copy.dataSources',
    ],
    masterDataAdmin,
    { page: 'master-data-operations', section: 'Copy yearly metrics' },
  ),
  {
    // No route of its own: the Settings button of the contracts list opens a dialog.
    id: 'contracts.decision-window',
    scope: 'module',
    module: 'budget',
    path: '/ops/contracts',
    component: 'ContractsPage',
    source: 'pages/contracts/ContractSettingsDialog.tsx',
    labelKey: 'ops:contracts.renewal.settings.title',
    menuKeys: ['nav:workspaces.budgetManagement', 'nav:sidebar.ops.contracts'],
    settingKeys: [
      'ops:contracts.renewal.settings.windowLabel',
      'ops:contracts.renewal.settings.windowHint',
      'ops:contracts.renewal.settings.title',
    ],
    open: allOf(fullDataAccess, level('contracts', 'admin')),
    change: allOf(fullDataAccess, level('contracts', 'admin')),
    availability: {},
    doc: { page: 'contracts', section: 'Decision window' },
  },
  {
    id: 'it.settings-lists',
    scope: 'module',
    module: 'it',
    path: '/it/settings',
    tab: { value: 'lists', in: 'path' },
    component: 'ItOperationsSettingsPage',
    source: 'pages/it/settings/ItSettingsLists.tsx',
    labelKey: 'it:pages.settings.title',
    menuKeys: ['nav:workspaces.itOperations', 'nav:sidebar.it.settings'],
    settingKeys: [
      'it:pages.settings.lists.applicationCategories.title',
      'it:pages.settings.lists.lifecycleStates.title',
      'it:pages.settings.lists.hostingTypes.title',
      'it:pages.settings.lists.serverRoles.title',
      'it:pages.settings.lists.networkSegments.title',
      'it:pages.settings.lists.connectionTypes.title',
      'it:pages.settings.lists.technologyFamilies.title',
      'it:pages.settings.lists.incidentCategories.title',
    ],
    open: level('settings', 'reader'),
    change: level('settings', 'admin'),
    availability: {},
    doc: { page: 'it-ops-settings' },
  },
  {
    id: 'it.settings-netbox',
    scope: 'module',
    module: 'it',
    path: '/it/settings',
    tab: { value: 'netbox', in: 'path' },
    component: 'ItOperationsSettingsPage',
    source: 'pages/it/NetboxSyncPage.tsx',
    labelKey: 'it:pages.settings.tabs.netbox',
    menuKeys: ['nav:workspaces.itOperations', 'nav:sidebar.it.settings'],
    settingKeys: [
      'it:pages.netbox.mappings.clusters',
      'it:pages.netbox.mappings.columns.netboxSite',
      'it:pages.netbox.mappings.columns.netboxRole',
      'it:pages.netbox.mappings.columns.netboxPlatform',
      'it:pages.netbox.actions.syncNow',
    ],
    open: level('infrastructure', 'admin'),
    change: level('infrastructure', 'admin'),
    availability: {},
    doc: { page: 'netbox' },
  },
  ...PORTFOLIO_SETTINGS_TABS,
  {
    id: 'agents.shared-context',
    scope: 'module',
    module: 'agents',
    path: '/agents/shared-context',
    component: 'SharedContextProfilesPage',
    labelKey: 'nav:sidebar.agents.sharedContext',
    menuKeys: ['nav:workspaces.agents'],
    settingKeys: [
      'agents:sharedContext.profiles',
      'agents:sharedContext.description',
      'agents:settings.sharedContextDialog.name',
      'agents:settings.sharedContextDialog.lines',
    ],
    // An agents reader opens the profiles read only; an agents or AI settings administrator changes them.
    open: allOf(agentsAvailable, level('ai_agents', 'reader')),
    change: allOf(agentsAvailable, level('ai_agents', 'reader'), anyOf(level('ai_agents', 'admin'), level('ai_settings', 'admin'))),
    availability: { features: ['aiSettings'] },
    doc: { page: 'agents-shared-context' },
  },
  {
    // An agent's Settings tab (`/agents/:agentKey?tab=settings`): the link opens the agents
    // overview, where the person picks the agent.
    id: 'agents.agent-settings',
    scope: 'module',
    module: 'agents',
    path: '/agents',
    component: 'AgentsOverviewPage',
    source: 'pages/agents/AgentWorkspacePage.tsx',
    labelKey: 'agents:workspace.tabs.settings',
    menuKeys: ['nav:workspaces.agents', 'nav:sidebar.agents.overview'],
    settingKeys: [
      'agents:settings.objective',
      'agents:settings.targeting',
      'agents:settings.capabilities',
      'agents:settings.knowledgeSources',
      'agents:settings.operatingSettings',
      'agents:settings.model',
    ],
    open: allOf(agentsAvailable, level('ai_agents', 'reader'), anyOf(level('ai_agents', 'admin'), level('ai_settings', 'admin'))),
    change: allOf(agentsAvailable, level('ai_agents', 'reader'), anyOf(level('ai_agents', 'admin'), level('ai_settings', 'admin'))),
    availability: { features: ['aiSettings'] },
    // The Help button of the overview, where the link lands.
    doc: { page: 'agents-overview' },
  },
  {
    // No route of its own: Manage types, on the templates library of the knowledge page.
    id: 'knowledge.types',
    scope: 'module',
    module: 'knowledge',
    path: '/knowledge',
    component: 'KnowledgePage',
    source: 'pages/knowledge/components/KnowledgeTypesManager.tsx',
    labelKey: 'knowledge:actions.manageTypes',
    menuKeys: ['nav:workspaces.knowledge'],
    settingKeys: [
      'knowledge:typesManager.columns.name',
      'knowledge:typesManager.columns.description',
      'knowledge:typesManager.columns.order',
      'knowledge:typesManager.columns.stopOffering',
      'knowledge:typesManager.flags.default',
    ],
    open: level('knowledge', 'admin'),
    change: level('knowledge', 'admin'),
    availability: {},
    doc: { page: 'knowledge', section: 'Templates and document types' },
  },
  {
    // No route of its own: Manage library, on a library of the knowledge page. Shown to every
    // knowledge reader; changing it is a right on the library.
    id: 'knowledge.library',
    scope: 'module',
    module: 'knowledge',
    path: '/knowledge',
    component: 'KnowledgePage',
    labelKey: 'knowledge:libraries.manage',
    menuKeys: ['nav:workspaces.knowledge'],
    settingKeys: [
      'knowledge:dialogs.editLibrary.fields.libraryName',
      'knowledge:dialogs.editLibrary.fields.owner',
      'knowledge:libraries.restrictedAccess',
    ],
    open: level('knowledge', 'reader'),
    change: allOf(level('knowledge', 'reader'), custom('libraryManage')),
    availability: {},
    doc: { page: 'knowledge', section: 'Libraries' },
  },
];
