# Shared components

Read this catalogue before writing JSX. Each row is a shared component of the app: use it before
writing a local variant, and extend it when it lacks something. Paths are under
`frontend/src/components/` unless they start with `pages/`. "Used by" names one page to copy from.
The list covers the components of everyday work, not every file: look in the same folder for
the rest.

## Dialogs, confirmations and notices

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `KanapDialog` | `design/KanapDialog.tsx` | Every dialog: title, body, `notice` (a refusal), footer pills (Cancel, main action, extra buttons). Enter submits from a one-line text field only. | `pages/admin/PlanSelectionPage.tsx` |
| `useKanapDialogs` | `design/KanapDialogProvider.tsx` | A question asked from code: `confirm`, `alert`, `prompt` (three outcomes, `stay` keeps the caller in place). Never `window.confirm`. | `pages/UsersPage.tsx` |
| `unsavedConfirm` | `design/unsavedConfirm.ts` | The labels of an "unsaved changes" question (save and leave, leave without saving, ...), for `confirm`. | `pages/admin/AdminStandardAccountWorkspacePage.tsx` |
| `useNotify` | `notify/NotifyProvider.tsx` | The one confirmation notice, with optional Undo. No local `Snackbar`. | `pages/admin/AdminBrandingPage.tsx` |

## Fields and pickers

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `PropertyRow`, `PropertyGroup` | `design/PropertyRow.tsx` | A label-above-value row (hint tooltip, required, missing mark) and its group in a properties panel or dialog. | `pages/companies/CompanyWorkspacePage.tsx` |
| `FieldLabel`, `RequiredMark`, `MissingIcon` | `design/FieldLabel.tsx` | A field label outside `PropertyRow`, with the orange asterisk or the "Missing" mark. | `pages/it/settings/ItSettingsLists.tsx` |
| `StatusDot` | `design/StatusDot.tsx` | The status dot before a status label; colour from `utils/statusColors.ts`. | `pages/admin/AdminTenantsPage.tsx` |
| `SaveStatus` | `design/SaveStatus.tsx` | "Saving…", "Saved", "Not saved" of a page, a section or a panel; keeps the width of its longest word, so nothing beside it moves. A record page gives it to its shell (`saveStatus`). | `components/settings/SettingsPage.tsx` |
| `WorkingLabel` | `design/WorkingLabel.tsx` | The label of a button that works for a moment (export, import, run, sync): a spinner over the label, which keeps its place, so the button keeps its width; the button says `aria-busy`. | `components/ExportButton.tsx` |
| `MultiChoiceField` | `fields/MultiChoiceField.tsx` | Any field that takes several values: text and "+N" closed, check boxes with a search open. | `pages/admin/AdminTrialsPage.tsx` |
| `UserSelect` | `fields/UserSelect.tsx` | One person in a properties panel or a form (names only). | `pages/budget/workspace/BudgetPropertiesDrawer.tsx` |
| `UserMultiSelect` | `fields/UserMultiSelect.tsx` | Several people, on `MultiChoiceField`. | `pages/it/applicationBulkFields.tsx` |
| `MetadataUserPicker` | `workspace/MetadataUserPicker.tsx` | One person in a workspace metadata bar (owner, assignee, lead): one click opens the search. | `pages/budget/workspace/BudgetMetadataBar.tsx` |
| `CompanySelect`, `SupplierSelect`, `ContactSelect` | `fields/` | A company, a supplier (create from the list included), a contact ("Name (supplier)", create from the list). | `pages/budget/budgetLineBulkFields.tsx`, `pages/it/ApplicationWorkspacePage.tsx` |
| `CostCenterSelect` | `fields/CostCenterSelect.tsx` | A node of the cost centre tree; `selectable` says which nodes may be picked. | `pages/budget/workspace/BudgetPropertiesDrawer.tsx` |
| `AccountSelect` | `fields/AccountSelect.tsx` | An account of the chosen company's chart, for the kind of line. | `pages/budget/workspace/BudgetPropertiesDrawer.tsx` |
| `DateEUField` | `fields/DateEUField.tsx` | A date typed in the language's format, with its calendar popover. | `pages/admin/AdminTenantsPage.tsx` |
| `StatusLifecycleField` | `fields/StatusLifecycleField.tsx` | The enabled / disabled status with its end of validity; the server's clock decides "now". | `pages/accounts/AccountWorkspacePage.tsx` |
| `InfoHint` | `workspace/InfoHint.tsx` | An information icon beside a title: one sentence in a tooltip in place of a help line. | `pages/admin/AdminAiPage.tsx` |

## Record pages

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `PortfolioDetailWorkspaceShell` | `pages/portfolio/workspace/PortfolioDetailWorkspaceShell.tsx` | The frame of a record page: title row, metadata, actions, tabs, properties panel, History button, read-only mention; the save state (`saveStatus`) and a change made elsewhere (`statusNotice`) at the right of its top bar. | `pages/companies/CompanyWorkspacePage.tsx` |
| `EditableTitle`, `EditableTitleDisplay` | `workspace/EditableTitle.tsx` | The click-to-edit record title and the title still to give (light blue while empty). | `pages/agents/AgentWorkspacePage.tsx` |
| `WorkspaceTabBoundary`, `retryableLazy` | `workspace/WorkspaceTabBoundary.tsx` | Tabs loaded on demand; a tab that fails shows a retry in its place. | `pages/companies/CompanyWorkspacePage.tsx` |
| `RecordDeleteButton` | `workspace/RecordDeleteButton.tsx` | The Delete of a record page: the usage check, the confirmation, the delete. | `pages/companies/CompanyWorkspacePage.tsx` |
| `DeleteIconButton` | `workspace/DeleteIconButton.tsx` | The trash pill alone, when the page keeps the check and the confirmation. | `pages/admin/AdminCoaTemplatesPage.tsx` |
| `RelationsTable`, `RelationRef` | `workspace/RelationsTable.tsx` | A table of linked records in a Relations section (row links, unlink on hover, totals). | `pages/business-processes/BusinessProcessApplicationsSection.tsx` |
| `RelationAddPicker` | `workspace/RelationAddPicker.tsx` | The "Add" picker of a Relations section, searched on the server. | `pages/business-processes/BusinessProcessApplicationsSection.tsx` |
| `LinksAndFilesSection` | `workspace/LinksAndFilesSection.tsx` | A record's web links and attached files in one section. | `pages/budget/workspace/BudgetLineRelationsTab.tsx` |
| `EntityKnowledgePanel` | `EntityKnowledgePanel.tsx` | The documents linked to a record (link existing, create). | `pages/it/ApplicationWorkspacePage.tsx` |
| `EntityTasksPanel` | `EntityTasksPanel.tsx` | The tasks of a record, with status and phase filters. | `pages/budget/BudgetLinePage.tsx` |
| `EditConflictBanner` | `workspace/EditConflictBanner.tsx` | Someone else changed a field being saved: keep theirs or apply yours. | `pages/budget/BudgetLinePage.tsx` |
| `OthersChangesNotice` | `workspace/OthersChangesNotice.tsx` | "Changed by … at …", "Changed elsewhere" with Reload, "This item was deleted"; given to the shell's `statusNotice`. | `pages/budget/BudgetLinePage.tsx` |

## Record history

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `RecordHistoryTab` | `history/RecordHistoryTab.tsx` | The History tab body of a page with a tab row (declared last, `RECORD_HISTORY_TAB_KEY`), loaded with `retryableLazy`. | `pages/companies/CompanyWorkspacePage.tsx` |
| `RecordHistoryButton` | `history/RecordHistoryButton.tsx` | The History button of a record page without a tab row (the shell draws it from its `history` prop). | `pages/admin/RolesPage.tsx` |
| `SettingsHistoryButton` | `history/SettingsHistoryButton.tsx` | The History button of a settings page, last in its header. | `pages/admin/AdminAiModelsPage.tsx` |

## Creating a record

The frame is `workspace/creation/` (`index.ts` exports it). Read the "Record creation" rule of
`SKILL.md` first.

| Component | Use it for | Used by |
|---|---|---|
| `CreationActions` | Create, then Done, and Cancel in the header of a record being created; announces the missing fields. | `pages/accounts/AccountWorkspacePage.tsx` |
| `CreationPreview` | The dimmed page under a title still to give. | `pages/budget/BudgetLinePage.tsx` |
| `useTitleCreation` | The seven families created at their title (applications, business processes, incidents, documents, tasks, projects, requests). | `pages/business-processes/BusinessProcessWorkspacePage.tsx` |
| `useDraftCreation` | Every other family: a draft written once its title and required fields are given. | `pages/accounts/AccountWorkspacePage.tsx` |
| `useMissingMarks` | The "Missing" marks of the fields Create or Done found empty, or the server refused, until each gets a value. | `workspace/creation/useDraftCreation.ts` |

## Lists

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `PageHeader` | `PageHeader.tsx` | The title row of a list, report or administration page (no breadcrumb). | `pages/CompaniesPage.tsx` |
| `ChipToggleBar`, `ChipToggleContextLine` | `ChipToggleBar.tsx` | A list split by collections: the band of toggles and the context line under it. | `pages/AnalyticsCategoriesPage.tsx` |
| `ServerDataGrid` | `ServerDataGrid.tsx` | A list read page by page on the server (filters, Show scope, column chooser, empty state). | `pages/CompaniesPage.tsx` |
| `DeleteSelectedButton` | `DeleteSelectedButton.tsx` | Delete of the ticked rows: check, confirmation, kept rows with their reason. | `pages/CompaniesPage.tsx` |
| `BulkEditButton`, `BulkEditDialog`, `useBulkSelection` | `bulk-edit/` | Change a field on the ticked rows, or on every row of the filter. | `pages/budget/BudgetListPage.tsx` |
| `statusColumnProps` | `grid/statusColumn.ts` | The filter and cell text of an enabled / disabled column. | `pages/CompaniesPage.tsx` |
| `YearTabs` | `navigation/YearTabs.tsx` | The year tabs of a page that shows one year. | `pages/companies/CompanyMetricsTab.tsx` |

## Import and export

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `CsvImportDialog` | `csv/CsvImportDialog.tsx` | Import a list's CSV file: check, then load, with the row errors. | `pages/AnalyticsCategoriesPage.tsx` |
| `CsvImportDialogV2` | `csv/CsvImportDialogV2.tsx` | The same import with "What the import does" (merge, update only, insert only) and the lookalike rows. | `pages/it/ApplicationsPage.tsx` |
| `CsvExportDialog`, `CsvExportDialogV2` | `csv/` | The export dialog of a list: the file follows the list's filters, CSV or Excel. | `pages/CompaniesPage.tsx`, `pages/TasksPage.tsx` |
| `ExportFormatButton` | `csv/ExportFormatButton.tsx` | The export of a page whose file the server builds, CSV or Excel menu. | `pages/ContractsPage.tsx` |
| `ReportExportButton` | `reports/ReportExportButton.tsx` | The table export of a report, built by the server. | `pages/admin/master-data/MasterDataCopyPage.tsx` |

## Reports

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `ReportLayout`, `ReportFilter` | `reports/ReportLayout.tsx` | A report page and its filter bar (label above each filter). | `pages/admin/master-data/MasterDataFreezePage.tsx` |
| `ReportGrid` | `reports/ReportGrid.tsx` | The grid of a report, printable. | `pages/portfolio/CapacityHeatmapReport.tsx` |

## Settings pages

Read `references/settings-pages.md` first.

| Component | Path | Use it for | Used by |
|---|---|---|---|
| `SettingsPage` | `settings/SettingsPage.tsx` | The frame: 880 px, title, save state, pills, History, module tabs. | `pages/admin/AdminAiPage.tsx` |
| `SettingsSection` | `settings/SettingsSection.tsx` | A section (`variant="flat"`) or a folding list section. | `pages/admin/AdminAiPage.tsx` |
| `SettingField` | `settings/SettingField.tsx` | One field: label, "where to find" hint, refusal under it, read-only for a reader. | `pages/admin/AdminBrandingPage.tsx` |
| `useSettingsAutosave` | `settings/useSettingsAutosave.ts` | Fields that save themselves (a choice at once, a text after 700 ms). | `pages/admin/AdminAiPage.tsx` |
| `OperationPanel` | `settings/OperationPanel.tsx` | An operation: options, preview, consequence, confirmed action. | `pages/admin/master-data/MasterDataCopyPage.tsx` |
| `ConnectionCard` | `settings/ConnectionCard.tsx` | A connection to an external system, with Save and Test. | `components/admin/GlpiIntegrationCard.tsx` |
| `EnumEditor` | `settings/EnumEditor.tsx` | A list of values edited in place. | `pages/it/settings/ItSettingsLists.tsx` |
