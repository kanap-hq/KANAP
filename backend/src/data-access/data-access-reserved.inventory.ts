/**
 * Data-scoped access: the routes of the controllers that hold an operation reserved to unscoped
 * persons (planning/data-scoped-access/spec.md §2.7, §6.7). Every route of these controllers is
 * either reserved (`@ReservedToUnscopedDataAccess()` on the handler, or on the controller with
 * `reservedClass`) or allowed with a reason. `data-access/__tests__/data-access-reserved-inventory.spec.ts`
 * reads the route metadata of each controller: a new route, a decorator added or removed, or a
 * controller that uses the decorator without being listed here, fails until it is classified.
 *
 * Reserved families (spec §2.7): tenant settings (freeze, budget columns, currencies, default
 * allocation rule, master-data year copy, company and department metrics, contract settings,
 * branding, scheduled tasks); operations on a set of lines (column copy and reset, allocation
 * copy, bulk delete); delete of a line or a contract;
 * persons (users, roles, audit log); organisation data (companies, departments, cost centres,
 * accounts and charts of accounts, business processes, dimensions and the values of closed-list
 * dimensions); deletes of suppliers and shared contacts; deletes of the portfolio sources,
 * categories, streams and task types (their count reads the tasks); the supplier, contact,
 * contract and generic task CSV imports (they update existing records by a non-unique key); agent
 * screens; the AI
 * administration sites classified `reserved` in `data-access-paths.inventory.ts`. A delete check
 * or an impact preview asked before a reserved operation is reserved with it.
 *
 * The budget file routes (`budget-file/export`, `preflight`, `import`) are not reserved (spec §2.7,
 * amended): the run that scopes them follows the line rules.
 */

export type DataAccessReservedEntry = {
  /** Relative to `backend/src`. */
  file: string;
  /** The controller class. */
  controller: string;
  /** The controller carries the decorator: every route is reserved, for this reason. */
  reservedClass?: string;
  /** The route methods that are reserved (all of them with `reservedClass`). */
  reserved: string[];
  /** The route methods left to every person, with the reason. */
  allowed: Record<string, string>;
};

const READ = 'a read: the reservation covers the writes; budget data is filtered by the data-access policies';
const LOOKUP = 'a picker or reference lookup (read)';
const EXPORT = 'a list export: the same data as the list (spec §5.6)';
const LINE_WRITE = 'a write on one line or its children: the line policies apply, and the pre-checks of lot 3';
const CONTRACT_WRITE = 'a write on one contract or its links: follows the person\'s access (lots 3 and 5)';
const BUDGET_FILE = 'budget file: not reserved (spec §2.7, amended); line by line, scoped by the line rules';
const SHARE = 'sends a link to a visible record (notifications, lot 4)';
const TASK_WRITE = 'a write on one task or its elements: the task policies apply, and the pre-checks of lot 3 (tasks/task-data-access.ts)';
const TASK_DELETE = 'task delete: allowed to who may modify the task\'s line or contract (assertTaskDeletable)';
const CREATE_SHARED = 'creating a supplier or a contact stays allowed (spec §2.7)';
const EDIT_SHARED = 'suppliers and contacts are data common to every scope: editing them follows the role (2026-11-03, amends spec §2.7)';
const CREATION_CANCEL = 'cancel of a record being created, by its creator with its creation token (that record only), while nobody else wrote on it: it removes only what that person just created';
const CREATION_CHANGES = 'the preflight of the cancel of a record being created (read), with its creation token';
const OWN_PROFILE = 'the person\'s own profile';
const OWN_MCP_KEY = 'the person\'s own MCP key';
const MODEL_CONFIGS_LIST = 'the model configurations (no budget data); their writes are reserved';
const AI_SETTINGS = 'AI settings screen: reserved to unscoped persons (data-access-paths.inventory.ts)';
const ROLES_READ = 'a read: open to users administrators whatever their access; an organization reader is refused in the handler when limited (assertRolesReadable)';
const CLASSIFICATION_WRITE = 'creating, renaming or switching a portfolio classification value, or adding the defaults: deletes nothing; the refusal of a stream move counts every task (record-membership-moves.ts, withFullDataAccess)';
const AGENT_SCREENS = 'agent screens (control, observations, work items): reserved to unscoped persons (spec §2.7)';

export const DATA_ACCESS_RESERVED_ROUTES: DataAccessReservedEntry[] = [
  {
    // Lot 6: the administration of data access itself (spec §2.7, §7, §8).
    file: 'data-access/data-access-admin.controller.ts',
    controller: 'DataAccessAdminController',
    reservedClass: 'data-scoped access administration (users:admin, unscoped): the person\'s access, preview and the who-sees tabs (spec §2.7, §8)',
    reserved: ['companyAccess', 'costCenterAccess', 'personAccess', 'preview', 'updatePerson'],
    allowed: {},
  },
  {
    // Lot 6: the overview, export and import of data access (spec §7.3, §7.5, §8).
    file: 'data-access/data-access.controller.ts',
    controller: 'DataAccessController',
    reserved: ['export', 'import', 'overview'],
    allowed: {
      // The person's own placement options (spec §8): the read does not go beyond their access.
      placementOptions: 'the person\'s own placement options (lot 3, spec §8)',
    },
  },
  {
    file: 'spend/tasks.controller.ts',
    controller: 'TasksController',
    reserved: ['importCsv'],
    allowed: {
      bulkDelete: TASK_DELETE, // DELETE bulk
      cancelCreation: `cancel of a task being created, by its creator with its creation token (that task only): ${TASK_DELETE}; no window outside the limited role`, // DELETE :id/creation
      createActivity: TASK_WRITE, // POST :id/activities
      createStandalone: TASK_WRITE, // POST standalone
      createTimeEntry: TASK_WRITE, // POST :id/time-entries
      creationChanges: 'the preflight of the cancel of a task being created (read), with its creation token', // GET :id/creation
      deleteAttachmentStatic: TASK_WRITE, // PATCH attachments/:attachmentId/delete
      deleteCheck: TASK_DELETE, // POST delete-check
      deleteTimeEntry: TASK_WRITE, // DELETE :id/time-entries/:entryId
      downloadAttachment: READ, // GET attachments/:attachmentId
      exportCsv: EXPORT, // GET export
      getCsvFields: 'the column list of the tasks CSV (no data)', // GET csv-fields
      getKnowledgeContext: READ, // GET :id/knowledge-context
      getOne: READ, // GET :id
      getTimeSum: READ, // GET :id/time-entries/sum
      importDocument: TASK_WRITE, // POST :id/import
      importInlineAttachment: TASK_WRITE, // POST :id/attachments/inline/import
      list: READ, // GET (root)
      listActivities: READ, // GET :id/activities
      listAttachments: READ, // GET :id/attachments
      listDocuments: READ, // GET :id/knowledge
      listFilterValues: READ, // GET filter-values
      listIds: READ, // GET ids
      listTimeEntries: READ, // GET :id/time-entries
      move: TASK_WRITE, // PATCH :id/move
      share: SHARE, // POST :id/share
      updateActivity: TASK_WRITE, // PATCH :id/activities/:activityId
      updateTask: TASK_WRITE, // PATCH :id
      updateTimeEntry: TASK_WRITE, // PATCH :id/time-entries/:entryId
      uploadAttachment: TASK_WRITE, // POST :id/attachments
      viewAttachmentInline: READ, // GET attachments/:tenantSlug/:attachmentId/inline
    },
  },
  {
    file: 'freeze/freeze.controller.ts',
    controller: 'FreezeController',
    reserved: ['freezeAction', 'unfreezeAction'],
    allowed: {
      list: READ, // GET (root)
    },
  },
  {
    file: 'budget-columns/budget-columns.controller.ts',
    controller: 'BudgetColumnsController',
    reserved: ['update'],
    allowed: {
      get: READ, // GET (root)
    },
  },
  {
    file: 'currency/currency.controller.ts',
    controller: 'CurrencyController',
    reserved: ['refreshRates', 'removeManualRate', 'reportingChangeImpact', 'setManualRate', 'updateSettings'],
    allowed: {
      getSettings: READ, // GET settings
      listMissingRates: READ, // GET rates/missing
      listRates: READ, // GET rates
    },
  },
  {
    file: 'spend/allocation-rules.controller.ts',
    controller: 'AllocationRulesController',
    reserved: ['clearActive', 'setActive'],
    allowed: {
      getActive: READ, // GET active
    },
  },
  {
    file: 'master-data/master-data-operations.controller.ts',
    controller: 'MasterDataOperationsController',
    // The preview of the copy as a file is reserved with the copy.
    reserved: ['copy', 'exportCopy'],
    allowed: {},
  },
  {
    file: 'companies/companies.controller.ts',
    controller: 'CompaniesController',
    reserved: ['bulkDelete', 'cancelCreation', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'update'],
    allowed: {
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
      lookupById: LOOKUP, // GET lookup/:id
      totals: READ, // GET totals
    },
  },
  {
    file: 'companies/company-metrics.controller.ts',
    controller: 'CompanyMetricsController',
    reserved: ['upsert'],
    allowed: {
      get: READ, // GET :companyId
      list: READ, // GET (root)
    },
  },
  {
    file: 'departments/departments.controller.ts',
    controller: 'DepartmentsController',
    reserved: ['bulkDelete', 'cancelCreation', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'update'],
    allowed: {
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
      lookupById: LOOKUP, // GET lookup/:id
    },
  },
  {
    file: 'departments/department-metrics.controller.ts',
    controller: 'DepartmentMetricsController',
    reserved: ['upsert'],
    allowed: {
      get: READ, // GET :departmentId
    },
  },
  {
    file: 'cost-centers/cost-centers.controller.ts',
    controller: 'CostCentersController',
    reserved: ['bulkDelete', 'cancelCreation', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'update'],
    allowed: {
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      tree: READ, // GET tree
      treeCount: READ, // GET tree/count
    },
  },
  {
    file: 'accounts/accounts.controller.ts',
    controller: 'AccountsController',
    reserved: ['bulkDelete', 'cancelCreation', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'update'],
    allowed: {
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
    },
  },
  {
    file: 'accounts/chart-of-accounts.controller.ts',
    controller: 'ChartOfAccountsController',
    reserved: [
        'bulkDelete', 'clearConsolidation', 'clearGlobalDefault', 'consolidationImpact', 'create', 'delete',
        'deleteCheck', 'importAccounts', 'loadTemplate', 'preflightImportFromTemplate', 'setConsolidation',
        'setGlobalDefault', 'update',
    ],
    allowed: {
      exportAccounts: EXPORT, // GET :id/accounts/export
      get: READ, // GET :id
      list: READ, // GET (root)
      listTemplates: READ, // GET templates
    },
  },
  {
    file: 'business-processes/business-processes.controller.ts',
    controller: 'BusinessProcessesController',
    reserved: ['bulkDelete', 'cancelCreation', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'update'],
    allowed: {
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
      tree: READ, // GET tree
    },
  },
  {
    file: 'business-processes/business-process-applications.controller.ts',
    controller: 'BusinessProcessApplicationsController',
    reserved: ['add', 'remove'],
    allowed: {
      list: READ, // GET :id/applications
    },
  },
  {
    file: 'analytics/analytics-axes.controller.ts',
    controller: 'AnalyticsAxesController',
    reserved: [
      'addLinkedField', 'addRecommended', 'cancelCreation', 'create', 'creationChanges', 'delete', 'linkedFieldDeleteCheck',
      'removeLinkedField', 'reorder', 'update',
    ],
    allowed: {
      get: READ, // GET :id
      linkedFields: READ, // GET linked-fields
      list: READ, // GET (root)
      recommended: READ, // GET recommended
    },
  },
  {
    file: 'analytics/analytics-categories.controller.ts',
    controller: 'AnalyticsCategoriesController',
    reserved: [
      'bulkDelete', 'cancelCreation', 'clearLinkedValue', 'create', 'creationChanges', 'delete', 'deleteCheck', 'import', 'reorder',
      'setLinkedValue', 'update',
    ],
    allowed: {
      linkedValues: READ, // GET :id/linked-values
      // POST from-line
      createFromLine: 'the line picker: values of an open dimension only, for a person who may modify the line (spec §3.5); a closed list answers 403',
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
    },
  },
  {
    // Portfolio classification: a delete counts the tasks that name the value, and the tasks of
    // lines and contracts are filtered by the person's access; a limited person's count would miss them.
    file: 'portfolio/portfolio-classification.controller.ts',
    controller: 'PortfolioClassificationController',
    reserved: [
      'deleteCategory', 'deleteCheckCategories', 'deleteCheckSources', 'deleteCheckStreams', 'deleteCheckTaskTypes',
      'deleteSource', 'deleteStream', 'deleteTaskType',
    ],
    allowed: {
      createCategory: CLASSIFICATION_WRITE, // POST categories
      createSource: CLASSIFICATION_WRITE, // POST sources
      createStream: CLASSIFICATION_WRITE, // POST streams
      createTaskType: CLASSIFICATION_WRITE, // POST task-types
      getAll: READ, // GET all
      getCategoriesWithStreams: READ, // GET categories/with-streams
      getCategory: READ, // GET categories/:id
      getSource: READ, // GET sources/:id
      getStream: READ, // GET streams/:id
      getTaskType: READ, // GET task-types/:id
      listCategories: READ, // GET categories
      listSources: READ, // GET sources
      listStreams: READ, // GET streams
      listTaskTypes: READ, // GET task-types
      seedDefaults: CLASSIFICATION_WRITE, // POST seed-defaults
      updateCategory: CLASSIFICATION_WRITE, // PATCH categories/:id
      updateSource: CLASSIFICATION_WRITE, // PATCH sources/:id
      updateStream: CLASSIFICATION_WRITE, // PATCH streams/:id
      updateTaskType: CLASSIFICATION_WRITE, // PATCH task-types/:id
    },
  },
  {
    file: 'suppliers/suppliers.controller.ts',
    controller: 'SuppliersController',
    reserved: ['bulkDelete', 'delete', 'deleteCheck', 'import'],
    allowed: {
      attachContact: EDIT_SHARED, // POST :id/contacts
      cancelCreation: CREATION_CANCEL, // DELETE :id/creation
      create: CREATE_SHARED, // POST (root)
      creationChanges: CREATION_CHANGES, // GET :id/creation
      detachContact: EDIT_SHARED, // DELETE :id/contacts/:linkId
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      listContacts: READ, // GET :id/contacts
      listIds: READ, // GET ids
      lookup: LOOKUP, // GET lookup
      update: EDIT_SHARED, // PATCH :id
      usages: READ, // GET :id/usages
    },
  },
  {
    file: 'contacts/contacts.controller.ts',
    controller: 'ContactsController',
    reserved: ['bulkDelete', 'import', 'remove'],
    allowed: {
      cancelCreation: CREATION_CANCEL, // DELETE :id/creation
      create: CREATE_SHARED, // POST (root)
      creationChanges: CREATION_CHANGES, // GET :id/creation
      export: EXPORT, // GET export
      get: READ, // GET :id
      list: READ, // GET (root)
      update: EDIT_SHARED, // PATCH :id
      usages: READ, // GET :id/usages
    },
  },
  {
    file: 'users/users.controller.ts',
    controller: 'UsersController',
    reserved: [
        'bulkDelete', 'create', 'delete', 'deleteCheck', 'disable', 'enable', 'import', 'invite', 'setUserRoles',
        'unlinkMicrosoft', 'update',
    ],
    allowed: {
      export: EXPORT, // GET export
      getById: READ, // GET :id
      getUserRoles: READ, // GET :id/roles
      list: READ, // GET (root)
      lookup: LOOKUP, // GET lookup
      updateMe: OWN_PROFILE, // PATCH me
    },
  },
  {
    // Microsoft sign-in of the workspace: the disconnect makes every linked account local and the
    // directory sync disables people, writes on persons of the whole workspace (spec §2.7).
    file: 'auth/admin-auth.controller.ts',
    controller: 'AdminAuthController',
    reserved: ['disconnect', 'runDirectorySync', 'setDirectorySync'],
    allowed: {
      getSettings: 'the workspace\'s sign-in settings and the account counts of the disconnect confirmation (no budget data); its writes are reserved', // GET settings
    },
  },
  {
    // The Microsoft connection: Connect and Reconnect lead to the directory sync, which writes the
    // persons of the whole workspace (as `AdminAuthController.runDirectorySync`).
    file: 'auth/entra.controller.ts',
    controller: 'EntraController',
    reserved: ['startSetup', 'startSetupGet'],
    allowed: {
      callback: 'the return from Microsoft (sign-in, connection or consent), checked by its signed state; no person is signed in yet', // GET callback
      completeLoginSession: 'the end of a Microsoft sign-in, by its one-time code: the person\'s own session', // POST session
      confirmLink: 'the confirmation of the person\'s own Microsoft link, by the token mailed to them', // POST link
      startLogin: 'the start of a Microsoft sign-in (public)', // GET login
    },
  },
  {
    file: 'roles/roles.controller.ts',
    controller: 'RolesController',
    reserved: ['createRole', 'deleteRole', 'duplicateRole', 'setRolePermissions', 'updateRole'],
    allowed: {
      getRolePermissions: ROLES_READ, // GET :id/permissions
      getRoles: ROLES_READ, // GET (root)
    },
  },
  {
    file: 'audit/audit-logs.controller.ts',
    controller: 'AuditLogsController',
    reservedClass: 'audit log: reserved to unscoped persons, reads included (it shows the before and after of every table)',
    reserved: [
        'export', 'getById', 'list', 'listFilterValues',
    ],
    allowed: {},
  },
  {
    file: 'audit/record-history.controller.ts',
    controller: 'RecordHistoryController',
    reserved: [],
    allowed: {
      list: 'a read of a record the person already opens: the record is read first under their access, and its audit rows follow; a person\'s and a role\'s history, whose pages are reserved, are refused by the service',
    },
  },
  {
    file: 'spend/spend-items.controller.ts',
    controller: 'SpendItemsController',
    reserved: ['bulkDelete', 'clearBudgetColumn', 'copyAllocations', 'copyBudgetColumn', 'delete'],
    allowed: {
      attachContact: LINE_WRITE, // POST :id/contacts
      bulkReplaceApplications: LINE_WRITE, // POST :id/applications/bulk-replace
      bulkReplaceProjects: LINE_WRITE, // POST :id/projects/bulk-replace
      bulkReplaceTechnologies: LINE_WRITE, // POST :id/technologies/bulk-replace
      changeType: LINE_WRITE, // POST :id/change-type
      changeTypeCheck: READ, // GET :id/change-type/check
      create: LINE_WRITE, // POST (root)
      createLink: LINE_WRITE, // POST :id/links
      deleteAttachment: LINE_WRITE, // PATCH attachments/:attachmentId/delete
      deleteLink: LINE_WRITE, // DELETE :id/links/:linkId
      detachContact: LINE_WRITE, // DELETE :id/contacts/:linkId
      downloadAttachment: READ, // GET attachments/:attachmentId
      exportBudgetFile: BUDGET_FILE, // GET budget-file/export
      get: READ, // GET :id
      importBudgetFile: BUDGET_FILE, // POST budget-file/import
      list: READ, // GET (root)
      listAttachments: READ, // GET :id/attachments
      listContacts: READ, // GET :id/contacts
      listLinks: READ, // GET :id/links
      listTechnologies: READ, // GET :id/technologies
      meta: READ, // GET :id/meta
      preflightBudgetFile: BUDGET_FILE, // POST budget-file/preflight
      relationCounts: READ, // GET :id/relation-counts
      share: SHARE, // POST :id/share
      summary: READ, // GET summary
      summaryAggregate: READ, // POST summary/aggregate
      summaryFilterValues: READ, // GET summary/filter-values
      summaryIds: READ, // GET summary/ids
      summaryNeighbors: READ, // GET summary/neighbors
      summaryTotals: READ, // GET summary/totals
      syncContactsFromSupplier: LINE_WRITE, // POST :id/contacts/sync-from-supplier
      update: LINE_WRITE, // PATCH :id
      updateLink: LINE_WRITE, // PATCH :id/links/:linkId
      uploadAttachment: LINE_WRITE, // POST :id/attachments
      yearlyTotals: READ, // GET :id/yearly-totals
    },
  },
  {
    file: 'spend/capex-items.controller.ts',
    controller: 'CapexItemsController',
    reserved: ['bulkDelete', 'clearBudgetColumn', 'copyAllocations', 'copyBudgetColumn', 'delete'],
    allowed: {
      attachContact: LINE_WRITE, // POST :id/contacts
      bulkReplaceApplications: LINE_WRITE, // POST :id/applications/bulk-replace
      bulkReplaceProjects: LINE_WRITE, // POST :id/projects/bulk-replace
      bulkReplaceTechnologies: LINE_WRITE, // POST :id/technologies/bulk-replace
      changeType: LINE_WRITE, // POST :id/change-type
      changeTypeCheck: READ, // GET :id/change-type/check
      create: LINE_WRITE, // POST (root)
      createLink: LINE_WRITE, // POST :id/links
      deleteAttachment: LINE_WRITE, // PATCH attachments/:attachmentId/delete
      deleteLink: LINE_WRITE, // DELETE :id/links/:linkId
      detachContact: LINE_WRITE, // DELETE :id/contacts/:linkId
      downloadAttachment: READ, // GET attachments/:attachmentId
      exportBudgetFile: BUDGET_FILE, // GET budget-file/export
      get: READ, // GET :id
      importBudgetFile: BUDGET_FILE, // POST budget-file/import
      list: READ, // GET (root)
      listAttachments: READ, // GET :id/attachments
      listContacts: READ, // GET :id/contacts
      listLinks: READ, // GET :id/links
      listTechnologies: READ, // GET :id/technologies
      meta: READ, // GET :id/meta
      preflightBudgetFile: BUDGET_FILE, // POST budget-file/preflight
      relationCounts: READ, // GET :id/relation-counts
      share: SHARE, // POST :id/share
      summary: READ, // GET summary
      summaryAggregate: READ, // POST summary/aggregate
      summaryFilterValues: READ, // GET summary/filter-values
      summaryIds: READ, // GET summary/ids
      summaryNeighbors: READ, // GET summary/neighbors
      summaryTotals: READ, // GET summary/totals
      syncContactsFromSupplier: LINE_WRITE, // POST :id/contacts/sync-from-supplier
      update: LINE_WRITE, // PATCH :id
      updateLink: LINE_WRITE, // PATCH :id/links/:linkId
      uploadAttachment: LINE_WRITE, // POST :id/attachments
      yearlyTotals: READ, // GET :id/yearly-totals
    },
  },
  {
    file: 'spend/budget-lines.controller.ts',
    controller: 'BudgetLinesController',
    reserved: ['bulkDelete', 'clearBudgetColumn', 'copyBudget', 'deleteCheck'],
    allowed: {
      bulkUpdate: `${LINE_WRITE}; each line through the update of one line, the lines of the filters read under the person's access, a line outside it counted not_found; Kad's bulk_update_budget_lines runs the same service in the transaction of its tool call and of its approval, under the same access`, // POST bulk-update
      cancelCreation: 'cancel of a line being created, by its creator with its creation token (that line only): the service checks the token itself, locks the line under the policies, refuses a line another person wrote on or a line continues, then a limited person\'s delete runs in withCreatorCancelAccess, for the person whose access applies only', // DELETE :id/creation
      contractConsistency: READ, // GET :id/contract-consistency
      create: LINE_WRITE, // POST (root)
      creationChanges: 'the preflight of the cancel of a line being created (read), with its creation token', // GET :id/creation
      entryCheck: READ, // GET :id/entry-check
      exportBudgetFile: BUDGET_FILE, // GET budget-file/export
      get: READ, // GET :ref
      hiddenByValue: READ, // GET summary/hidden-by-value
      linkRelation: LINE_WRITE, // POST :id/relations/:kind
      linkedValues: 'what the linked fields of a line described in the body expect (read): the linked values of the values it names, no line read', // POST linked-values
      ownerSuggestions: LOOKUP, // GET owner-suggestions (a limited person creates lines too)
      relations: READ, // GET :id/relations
      resolve: LOOKUP, // GET resolve/:ref
      summary: READ, // GET summary
      summaryAggregate: READ, // POST summary/aggregate
      summaryFilterValues: READ, // GET summary/filter-values
      summaryIds: READ, // GET summary/ids
      summaryNeighbors: READ, // GET summary/neighbors
      summaryTotals: READ, // GET summary/totals
      unlinkRelation: LINE_WRITE, // DELETE :id/relations/:kind/:targetId
      update: LINE_WRITE, // PATCH :id
    },
  },
  {
    // The previews of the column reset and the budget copy, as files: reserved with the operations.
    file: 'spend/budget-operations-export/budget-operations-export.controller.ts',
    controller: 'BudgetOperationsExportController',
    reserved: ['clearColumn', 'copy'],
    allowed: {},
  },
  {
    file: 'contracts/contracts.controller.ts',
    controller: 'ContractsController',
    reserved: ['bulkDelete', 'delete', 'deleteImpact', 'import'],
    allowed: {
      attachContact: CONTRACT_WRITE, // POST :id/contacts
      budgetCoverage: READ, // GET :id/budget
      budgetLineConsistency: READ, // GET :id/budget-line-consistency
      bulkReplace: CONTRACT_WRITE, // POST :id/spend-items/bulk-replace
      bulkReplaceApplications: CONTRACT_WRITE, // POST :id/applications/bulk-replace
      bulkReplaceAssets: CONTRACT_WRITE, // POST :id/assets/bulk-replace
      bulkReplaceBudgetLines: CONTRACT_WRITE, // POST :id/budget-lines/bulk-replace
      bulkReplaceCapex: CONTRACT_WRITE, // POST :id/capex-items/bulk-replace
      bulkReplaceTechnologies: CONTRACT_WRITE, // POST :id/technologies/bulk-replace
      cancelCreation: 'cancel of a contract being created, by its creator with its creation token (that contract only): the service checks the token itself, locks the contract under the policies, refuses a contract another person wrote on, then a limited person\'s delete runs in withCreatorCancelAccess, for the person whose access applies only', // DELETE :id/creation
      compliance: READ, // GET :id/compliance
      create: CONTRACT_WRITE, // POST (root)
      createTask: CONTRACT_WRITE, // POST :id/tasks
      createUrl: CONTRACT_WRITE, // POST :id/links
      creationChanges: CREATION_CHANGES, // GET :id/creation
      deleteAttachment: CONTRACT_WRITE, // PATCH attachments/:attachmentId/delete
      deleteUrl: CONTRACT_WRITE, // DELETE :id/links/:linkId
      detachContact: CONTRACT_WRITE, // DELETE :id/contacts/:linkId
      downloadAttachment: READ, // GET attachments/:attachmentId
      export: EXPORT, // GET export
      exportComplianceRegister: EXPORT, // GET compliance-register/export
      get: READ, // GET :id
      linkRelation: CONTRACT_WRITE, // POST :id/relations/:kind
      list: READ, // GET (root)
      listApplications: READ, // GET :id/applications
      listAssets: READ, // GET :id/assets
      listAttachments: READ, // GET :id/attachments
      listBudgetLines: READ, // GET :id/budget-lines
      listContacts: READ, // GET :id/contacts
      listIds: READ, // GET ids
      listLinked: READ, // GET :id/spend-items
      listLinkedCapex: READ, // GET :id/capex-items
      listTasks: READ, // GET :id/tasks
      listTechnologies: READ, // GET :id/technologies
      listUrls: READ, // GET :id/links
      lookup: LOOKUP, // GET lookup
      relationCounts: READ, // GET :id/relation-counts
      relations: READ, // GET :id/relations
      share: SHARE, // POST :id/share
      syncContactsFromSupplier: CONTRACT_WRITE, // POST :id/contacts/sync-from-supplier
      totals: READ, // GET totals
      unlinkRelation: CONTRACT_WRITE, // DELETE :id/relations/:kind/:targetId
      update: CONTRACT_WRITE, // PATCH :id
      updateCompliance: CONTRACT_WRITE, // PATCH :id/compliance/:requirement
      updateTask: CONTRACT_WRITE, // PATCH :id/tasks
      updateUrl: CONTRACT_WRITE, // PATCH :id/links/:linkId
      uploadAttachment: CONTRACT_WRITE, // POST :id/attachments
    },
  },
  {
    file: 'contracts/contract-renewal.controller.ts',
    controller: 'ContractRenewalController',
    reserved: [],
    allowed: {
      end: CONTRACT_WRITE,
      get: READ, // GET :id/renewal
      renegotiate: CONTRACT_WRITE,
      renew: CONTRACT_WRITE,
      resume: CONTRACT_WRITE,
      stop: CONTRACT_WRITE,
      terminate: CONTRACT_WRITE,
      undo: CONTRACT_WRITE,
    },
  },
  {
    file: 'ai/ai-settings.controller.ts',
    controller: 'AiSettingsController',
    reservedClass: AI_SETTINGS,
    reserved: [
        'getBuiltinUsage', 'getSettings', 'testGlpi', 'updateSettings',
    ],
    allowed: {},
  },
  {
    file: 'ai/ai-integrations.controller.ts',
    controller: 'AiIntegrationsController',
    reservedClass: AI_SETTINGS,
    reserved: [
        'listMonitoring', 'savePrtg', 'testPrtg',
    ],
    allowed: {},
  },
  {
    file: 'ai/ai-admin-overview.controller.ts',
    controller: 'AiAdminOverviewController',
    reservedClass: AI_SETTINGS,
    reserved: [
        'getOverview',
    ],
    allowed: {},
  },
  {
    file: 'ai/search-index/ai-admin-search-index.controller.ts',
    controller: 'AiAdminSearchIndexController',
    reservedClass: `${AI_SETTINGS}; rebuilds the search index of the whole tenant`,
    reserved: [
        'reindex',
    ],
    allowed: {},
  },
  {
    file: 'ai/control-plane/agent-control/ai-agent-control.controller.ts',
    controller: 'AiAgentControlController',
    reservedClass: AGENT_SCREENS,
    reserved: [
        'acknowledgeAllAttention', 'acknowledgeAttention', 'approveAction', 'approveActionsBulk',
        'archiveSharedContextProfile', 'createAgent', 'createEmergencyPause', 'createHelpdeskEmergencyPause',
        'createSharedContextProfile', 'deleteAgentDefinition', 'dismissAction', 'getAgent', 'getAgentAutonomy',
        'getAgentEffectivePrompt', 'getAgentTargetingOptions', 'getAttentionSummary', 'getBadges',
        'getHelpdeskEvaluationDaily', 'getHelpdeskWorkItemContext', 'getQueueOverview', 'getRun', 'listActions',
        'listActivity', 'listAgentMonitoringAlertDiagnoses', 'listAgents', 'listGlpiReadTargets', 'listRuns',
        'listSharedContextProfiles', 'listTicketingReadTargets', 'pollHelpdeskGlpiIngestion',
        'pollHelpdeskTicketingIngestion', 'pollSreMonitoringIngestion', 'previewAgentTargeting', 'rejectAction',
        'restoreSharedContextProfile', 'revokeEmergencyPause', 'revokeHelpdeskEmergencyPause', 'runGlpiRead', 'runMockTriage',
        'runTicketingRead', 'runTicketingTriage', 'setAgentAutonomy', 'testAgentMonitoringDiagnosis',
        'updateAgent', 'updateAgentStatus', 'updateSharedContextProfile',
    ],
    allowed: {},
  },
  {
    file: 'ai/ai-model-configs.controller.ts',
    controller: 'AiModelConfigsController',
    reserved: ['archive', 'clearDefault', 'create', 'restore', 'setDefault', 'test', 'update'],
    allowed: {
      list: MODEL_CONFIGS_LIST, // GET (root)
      reasoningEfforts: 'the reasoning efforts a provider and model accept: fixed rules, no tenant data', // GET reasoning-efforts
    },
  },
  {
    file: 'ai/ai-api-keys.controller.ts',
    controller: 'AiApiKeysController',
    reserved: ['adminList', 'adminMcpAudit', 'adminRevoke'],
    allowed: {
      create: OWN_MCP_KEY, // POST keys
      list: READ, // GET keys
      revoke: OWN_MCP_KEY, // DELETE keys/:id
    },
  },
  {
    file: 'demo-data/demo-data.controller.ts',
    controller: 'DemoDataController',
    reservedClass: 'sample data and workspace reset (Administrator only): writes the whole tenant',
    reserved: [
        'dismiss', 'load', 'overview', 'reset',
    ],
    allowed: {},
  },
  // Tenant settings added by the maintainer to spec §2.7 (lot 3, run 3B).
  {
    file: 'contracts/contract-settings.controller.ts',
    controller: 'ContractSettingsController',
    reserved: ['update'],
    allowed: {
      get: 'the contract settings, read by every contract reader (no contract data)', // GET (root)
    },
  },
  {
    // Tenant branding (organization:admin): a tenant setting (spec §2.7). Its writes are reserved;
    // its read is left to an organisation reader in limited access.
    file: 'admin/branding/admin-branding.controller.ts',
    controller: 'AdminBrandingController',
    reserved: ['deleteLogo', 'reset', 'updateSettings', 'uploadLogo'],
    allowed: {
      getSettings: 'the workspace name, logos and colours (no budget data); its writes are reserved', // GET settings
    },
  },
  {
    file: 'installation/installation-settings.controller.ts',
    controller: 'InstallationSettingsController',
    reservedClass: 'installation settings (the operator of the installation): an installation setting (spec §2.7)',
    reserved: [
        'getAi', 'getConfigurationFile', 'getEmail', 'getFeeds', 'getFeedsStatus', 'getSecurity', 'testEmail', 'testNvdKey', 'testWebSearch',
        'updateAi', 'updateEmail', 'updateFeeds', 'updateSecurity',
    ],
    allowed: {},
  },
  {
    file: 'installation/installation-entra.controller.ts',
    controller: 'InstallationEntraController',
    reservedClass: 'installation settings (the operator of the installation): an installation setting (spec §2.7)',
    reserved: ['get', 'test', 'update'],
    allowed: {},
  },
  {
    file: 'audit/settings-history/settings-history.controller.ts',
    controller: 'SettingsHistoryController',
    reserved: [],
    allowed: {
      // The page's `open` rule decides: the budget pages ask for access to all data, the IT landscape lists do not.
      list: 'the history of a settings page, read by whoever opens the page (its open rule, access to all data included where the page asks for it)',
    },
  },
  {
    file: 'audit/settings-history/settings-history.controller.ts',
    controller: 'InstallationSettingsHistoryController',
    reservedClass: 'installation settings (the operator of the installation): the history of an installation or platform settings page',
    reserved: [
        'list',
    ],
    allowed: {},
  },
  {
    file: 'admin/scheduled-tasks/scheduled-tasks.controller.ts',
    controller: 'ScheduledTasksController',
    reservedClass: 'scheduled tasks of the tenant: a tenant setting (spec §2.7)',
    reserved: [
        'list', 'runs', 'trigger', 'update',
    ],
    allowed: {},
  },
];
