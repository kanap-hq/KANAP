---
name: kanap-design-system
description: >-
  Apply the KANAP "Refined Density" design system to React/Vite front-end work.
  Use whenever creating, modifying, refactoring, or auditing KANAP UI: pages,
  workspace/detail views, forms, drawers, dialogs, tables, AG Grid columns,
  cards, navigation, theme tokens, MUI overrides, styling, dark mode, or
  replacing legacy MUI-heavy layouts. Do not use for backend, API, database, or
  non-UI-only tasks.
---

# KANAP Design System

Before writing any JSX, read [references/components.md](references/components.md): the shared components to use before writing a new one.

Use this skill as a mandatory front-end guardrail for KANAP. The source charter is preserved in [references/kanap-design-charter.md](references/kanap-design-charter.md); read it before non-trivial UI work and whenever exact spacing, token, typography, drawer, table, form, or workspace details matter.

## Operating Workflow

1. Identify the UI surface: list page, workspace/detail page, form, drawer, dialog, table, card, navigation, or shared component.
2. Inspect nearby existing implementations before editing. Prefer shared primitives and patterns over new local variants.
3. Load the relevant sections of the full charter for exact values, especially for workspace pages, forms, AG Grid, theme tokens, and dark mode.
4. Implement with `kanap.*` theme tokens and existing shared CSS/components where available.
5. Verify light and dark mode implications, keyboard/focus behavior, sentence case, and typography weights.
6. For audits or reviews, report violations by severity and include concrete file references.

## Non-Negotiable Refactor Lessons

These rules come from previous KANAP refactors and must be enforced during implementation and review:

- Never call `window.confirm`. Use `KanapDialog` for confirmations. For destructive confirmations with dependants, set `saveLabel="Delete anyway"` and make the body explicit: include the exact dependant count and explain the effect.
- Deleting a record always asks first: the Delete action of its page and a list's Delete selected. With no dependants the dialog says what happens in the record's own words ("This cannot be undone.", or "This contract is linked to nothing") and its action reads "Delete"; with dependants it gives their counts and reads "Delete anyway". A record the server would refuse (for example a contract with recorded compliance requirements) gets the refusal and its reason instead of a confirmation. Removing a row inside a record (a link, a contact, an assignment) that affects nothing else needs no dialog. Include the counts in the list or detail response (`usage_count`) when the page can, so the dialog opens without a second round-trip.
- Use MUI `Popover`, not `Menu`, for form content anchored to a metadata chip. `Menu` can jump to the top-left after rerenders when its anchor changes. Set explicit `anchorOrigin` and `transformOrigin`.
- For finite option pickers, prefetch options with `useQuery` and render each option directly as a flat `MenuItem`. Never nest an `Autocomplete` inside a `Popover` or create a picker that needs two clicks before choosing.
- Do not add drag and drop unless manual ordering is semantically necessary, such as timelines or priorities. Alphabetical sorting is enough for most KANAP lists.
- Do not place `LinearProgress` over tab content. During tab changes, prefer an empty state while fetching and render content when ready; avoid noisy loading flashes.
- Use sentence case everywhere. Never introduce title case or uppercase UI text.
- Never use teal for table cell text. Row hover is enough to show clickability.
- Use `MetadataUserPicker` for single-user pickers in a metadata bar (the header row of a workspace: assignee, owner, lead, requestor). In a properties panel or a form, a single-user field is an outlined `UserSelect` like its sibling fields, so it does not read as plain text. Do not use MUI `Autocomplete` or local picker code for either case.
- A field that takes several values uses `MultiChoiceField` (or a shared picker built on it): text and "+N" when closed, check boxes with a search when open, never chips.
- `ShareDialog` user/workspace lists show names only. Do not add an email subtitle line.
- Before editing a file, read it in the current session so edits apply against the latest file state. When using session-aware `Read` and `Edit` tools, run `Read` before `Edit`.
- Group independent tool operations as parallel tool calls by default, especially independent reads, searches, and inspections.

## Core Visual Direction

KANAP uses a dense, sober, Linear-grade visual grammar for IT governance users. Content dominates; chrome recedes. Use monochrome neutrals by default. Color must signify state or interaction, not decorate.

Follow these non-negotiables:

- Use teal only for interactive elements: primary buttons, focus rings, active nav indicators, prose/action links.
- Never use teal in table cells, status chips, permanent content text, metadata values, or header/sidebar icons.
- Use orange for attention/urgency and critical scores, never as broad decorative fill.
- Support dark mode for every UI change.
- Use `kanap.*` palette tokens instead of hardcoded colors unless the charter explicitly specifies a fixed value.
- Keep typography to weights `400` and `500`; never introduce `600`, `700`, bold, uppercase, or title case.
- Use sentence case for all labels, headers, menu items, buttons, and section names.

## MUI And Forms

KANAP uses MUI, but only through constrained patterns:

- Do not use `FormControl` with `InputLabel`.
- Do not use `TextField label="..."`.
- Do not use `Select label="..."`.
- Do not use `MuiDrawer` for contained side panels.
- Use label-above-value form rows with `PropertyRow`.
- Page-level action bars (list and admin page headers, chip bands and their context line, workspace title rows, report and operation filter-bar actions) use only the compact pills: `variant="action-primary"` for the one key action (at most one per bar), `variant="action"` for every other action (import/export CSV, invite, disable, move, manage, edit), `variant="action-danger"` for a destructive action. Set the variant at each call site. Dialog footers use the same pills, all one size: `action-primary` for the main action, `action` for Cancel and the others, `action-danger` for a destructive main action (`KanapDialog` does this by default). `contained` / `outlined` stay for create forms, composers and empty states. Bulk delete goes through `DeleteSelectedButton`, always `action-danger` (disabled at 0 selected): the trash icon with the selected count on a small badge, tooltip and accessible name "Delete (n)". A record's Delete and any other standalone Delete button use `DeleteIconButton`. A menu item and the confirm button of a delete dialog keep the word Delete. A disabled `action-danger` stays red, paler and without its fill; the other disabled pills are neutral.
- Every form field is a discreet bordered box drawn by the theme (`MuiInput` override): 1px `kanap.border.field`, 6px radius, ~32px, `kanap.border.fieldHover` on hover, teal border on focus, `kanap.bg.drawer` when read-only. Write `TextField variant="standard"` / `Select` with no field sx; never draw or remove the border by hand.
- The interface shows only the actions the person can take: a creation address opened without the right to create leads to the access denied page, and an existing record the person may only read opens with read-only fields. A new creation address goes into `CREATE_ROUTE_REQUIREMENTS` (`frontend/src/components/createRouteRequirements.ts`).
- A `Select` or a picker on the line of a list uses `rowFieldSx`: 13px, as the text beside it. The theme draws a form's field in 14px, and a plain `fontSize` does not change it.
- Only inline controls (filter selects, composer-footer selects, click-to-edit titles) use `inlineControlSx`; inputs inside a custom surface use `fieldResetSx`; editable table cells use `tableCellFieldSx` / `tableCellTextFieldSx`.
- Empty editable fields need concrete data-shape placeholders (`e.g., server1`), never instruction copy.
- Use tertiary `Not set` only for display/read-only empty values, not as a generic editable-field placeholder.
- Use shared `sx` constants for repeated drawer/select/date/menu styling; do not paste large repeated inline `sx` objects.
- Required asterisks are orange, not red.

## Help Text And Empty States

Read [references/help-text.md](references/help-text.md) before adding or reviewing any interface text. In short:

- Use `components/workspace/TextTooltip` for text on hover. Use `asChild` for an existing link, action or layout element and `cutOnly` for text that needs help only when it is truncated. Keep the control's accessible name. Avoid native HTML `title` for hover text.
- The screen says what the person needs to act exactly once. Take the first option that works: nothing, a precise label or a data-shape placeholder, an `InfoHint` tooltip, collapsible help, and a visible sentence only when it must be read before acting (an irreversible consequence or a hidden blocking condition).
- No help line under a field that repeats its label, no page subtitle, no dialog paragraph that explains the fields, no permanent tip alert.
- An empty list, tab or section says in one line what goes there and offers the add action to people who may take it.
- The record title is typed in the workspace header, in creation as in editing; no body "Name" field repeats it.

## List Pages

- Plain list: `PageHeader` (title, action bar) → grid toolbar (quick filter, "Show" scope, filters) → column chooser → grid. Reference: `frontend/src/pages/CompaniesPage.tsx`.
- List split by collections (charts of accounts, analytics dimensions): `PageHeader` without actions → `ChipToggleBar` band with the collection toggles and the collection actions (new, manage) → `ChipToggleContextLine` "<collection> · <n> items" with the item actions on its title row → grid toolbar → grid. Item actions never sit above the band. Reference: `frontend/src/pages/coa/CoaPage.tsx`.
- The knowledge list has no `PageHeader` (the top nav tab names it) and no band: the tree on its left holds the libraries and their folders, one row chosen says where the list stands, and the context line names it.
- List, report and administration pages have no breadcrumb: the left navigation leads back to the section. `PageHeader` and `ReportLayout` show the title only.
- Full rules: "List pages" in the charter.

## Settings Pages

Every settings screen (Administration, a module's Settings, My account) follows [references/settings-pages.md](references/settings-pages.md); read it before building or changing one. In short:

- Build on `frontend/src/components/settings/`: `SettingsPage` (880 px, title alone, save state then pills then History on its right), `SettingsSection variant="flat"`, `SettingField`, `OperationPanel`, `useSettingsAutosave`. Never write a section title, a width or a save timer by hand, and never a second component for the same use.
- Fields save themselves (a choice at once, a text on leaving the field or after 700 ms); no Save or Cancel button on the page. A value the checks refuse is never sent: it stays with its error under it. A connection to an external system has Save and Test; an operation has its confirmation.
- A reader sees the same fields read-only and no pill. Words: "Restore … default", "Clear", "Stop offering", "Replace", "Test", "History".

## Workspace Pages

Workspace/detail pages follow the reference implementation `frontend/src/pages/companies/CompanyWorkspacePage.tsx`, built on the shared frame `PortfolioDetailWorkspaceShell` (see [references/components.md](references/components.md)).

Expected structure:

- Full-width title row with mono reference, click-to-edit title, metadata bar, action pills, sequential navigation chip and close button.
- What comes and goes in the header says it at the right of the top bar, through the shell: the save state (`saveStatus`, drawn by `SaveStatus`) and a change made elsewhere (`statusNotice`, `OthersChangesNotice`). Never beside the title, in the metadata or among the actions: there it takes their width while it shows, the metadata goes to a second line and the whole page moves down, then up. A button of an action bar (page header, filter bar, section title row) keeps its width while it works: `WorkingLabel` puts a spinner over its label, never a busy word in its place. `recordHeaderStatus.test.ts` checks the record pages.
- Main work area with content column, permanent drawer-tab gutter, zero-width tab anchor, and right-side contained properties drawer.
- Every record page has a History tab, or a History button in its header when it has no tab row, served by the common record history route; a new record type declares its table, its family and its child tables in the history inventory (`backend/src/audit/record-history.inventory.ts`).
- Drawer state persisted in `localStorage` with `kanap.{pageName}.{setting}` keys.
- A rich text description editor hides its toolbar until focus (`frontend/src/pages/tasks/TaskWorkspacePage.tsx`).
- Autosave is the default for every in-place edit on existing workspace entities, including child tab panels, drawer fields, metadata controls, relations, links, and supporting detail sections. Use save-on-change for selects/dates/autocompletes/toggles and short relation changes, blur-to-save or short debounced autosave for one-line text, and debounced autosave for long-form text.
- Title IDs show proper business references (`T-4`, `PRJ-3`, `AST-5`), not raw or truncated technical UUIDs. Show the reference of a table that has an `item_number`; do not invent one for the others.
- Record creation: two ways, and leaving a new record's page never writes it. Applications, business processes, incidents, documents, tasks, projects and requests are created at their title; every other record is written from a draft, once complete. The new record opens with its title open for typing in the header (light blue while empty) and nothing else to fill: below it, the page the record will have (its first tab and properties panel, built from an empty draft) is drawn dimmed and out of reach (`CreationPreview`), with no sentence. The new page shows Cancel (`action`) and Create (`action-primary`) in place of the close button (`CreationActions`). Enter, Tab and Create give the name and do the same: the record is written and opens, every tab active, nothing closed; Create reads the name typed itself, and on an empty title shows the error under it and gives it the focus. Nothing else writes the record: leaving the title (a click elsewhere on the page or on the dimmed page, Cancel, a link, the menu, another window or tab) keeps the name in the field, unwritten. Every other record opens as a draft instead: its required fields are open beside the title, and the draft is written as soon as its title and its required fields are given, then opens as above. A field is given by a choice in a list, by Enter or Tab, by a move to another field of the page, or by Create; a focus that leaves the page (a button, a link, the menu, the way back, Cancel, another window, the page's background) gives nothing, and the value stays in the draft. A write that ends after the person left brings nobody back: the record is kept. Create on an incomplete draft marks what is missing as below (the empty title keeping its own message), and on a complete one writes it and opens it. Once created, while the person stays on it, the primary button says Done: Done saves what is still typed, checks the required fields, then returns to where the creation started; a missing one is signalled as below and the person stays. Ctrl+S (Cmd+S) is the button shown. A double-click on Create never reaches Done. Cancel leaves the new page, or deletes the created record, after a confirmation only when more than the title was given. Escape on the new page is Cancel in one press, a title typed or not; on the created record it keeps its usual role. Any other way out keeps the record, without a question beyond the page's own (a budget line whose required dimension was emptied asks first, as any line does). A minimal dialog is kept only for records with several required fields that have no default. No message says the record was created: the record open with its reference is the confirmation. Once the record is written and the person is on it, the cursor goes to its description (the long text of the family: description, notes, purpose, specification, a document's text) when the person may change it on the tab shown, else to the first field they may change in reading order; the tab shown stays. Enter or Tab in the title, Create, Enter in a field and the choice of the last required field in a list lead there; a record opened any other way gets none (rule 17). Tab from a field goes to the next field on screen, required or not (from the last one, to the description), and the cursor stays there with what is typed when that Tab writes the record. Tab pressed just after such a choice, before anything is typed, goes to the field after the one chosen. From that gesture until the record is written and its description opens, even while the page still loads what the write needs, the cursor waits in a field of its own, out of view and named as the description (`noteCreationWrite`): what the person types, corrects, pastes or composes there goes to the description once it opens, whole and in order, and nothing reaches the title or the field just given; otherwise Tab and Shift+Tab move nothing there, and Enter is a new line. A field the person clicks into meanwhile keeps the cursor and gets nothing; a click that reaches no field, or a field the page focuses by itself, changes nothing. A refused write drops what was typed, the cursor goes back to the title (the field it left for a draft) and the refusal stays under it until the name is given again. Each page declares its description to the frame (`data-creation-description`, only when the person may change it). Shared frame: `components/workspace/creation/` (applications are the reference).
- Missing field: a field a check finds missing is signalled by more than a colour (`PropertyRow` / `FieldLabel` / `MissingFieldBox` `missing`; never a banner, no sentence): its label in `kanap.danger` (4.5:1 on the panel and the content area, light and dark; `error.main` fails on the dark panel), followed by a small alert icon of the same colour with the accessible name and tooltip "Missing"; its control says `aria-invalid` and is described (`aria-describedby`, kept next to its own) by that word; one polite `role="status"` region per record page (`CreationActions`) announces "Missing: account, paying company" in screen order each time Create or Done marks fields; the cursor goes in the first one, its panel or tab opened. The mark goes once the field holds a value; a message under the field stays only when it says more than "missing" (a name already taken, an account outside the company's chart). A refusal under the record's title has `role="alert"`, is tied to the title field (`aria-describedby`, `aria-invalid`), and the title still to give is named by its prompt with `aria-required` (a rename keeps "Edit title").
- Metadata bars expose the primary scanning fields as inline editable controls where practical: lifecycle/status, environment, type/classification, assignee/owner, location, and important dates. Keep their menus compact and anchored to the clicked item.
- Clicking a metadata date opens the date picker immediately near the click target/cursor, not an intermediate full-width date field.
- Long-form text areas such as Description, Notes, Purpose, Risks, and Support notes use a defined editor/composer surface (`kanap.bg.composer`, `kanap.border.default`, 8px radius) so text is visually separated from the page background in light and dark mode.
- Keep technical, high-density work blocks in the content column when drawer placement would make comparison or scanning worse; the drawer is for scalar properties, not every field by default.

For dense workspace sections:

- Prefer full-width inline metric bars over stacked cards when metrics are summary context.
- Do not repeat the same metric in multiple sections; show it once where it best supports the workflow.
- Comparable progress/consumption bars must use matching widths and visual weight.
- Keep inline metric sliders/bars long enough to be usable and balanced; prefer about 200px on desktop over tiny 100px controls.
- Use small tertiary source labels for calculated/manual values when provenance matters.
- Keep related tables as separate tables in a grid, with enough gap or a subtle divider so they do not read as one merged table.
- When allocation values are derived from editable base totals, expose the base totals inline near the allocation result; dialogs should edit distribution, not hide the calculation basis.

## Shared Workspace Pickers

Use these shared components instead of local picker variants on workspace pages:

- `frontend/src/components/workspace/MetadataUserPicker.tsx` is the standard single-user picker for metadata bars: assignee, requestor, owner, lead, and similar one-person fields. One click on the current value must open the anchored search popover directly. Lists show names only, never email addresses. Search matches names only. The active user appears first with the "me" suffix, followed by a subtle separator before other users. Empty values use field-specific placeholders such as "Assignee missing", not raw translation keys or generic `Not set`.
- Do not use `UserSelect`, MUI `Autocomplete`, or local menu/popover code for single-user controls in a metadata bar. If extra behavior is needed, extend `MetadataUserPicker` first. Properties panels and forms use `UserSelect` (`CostCenterPropertiesDrawer`, `ContractPropertiesDrawer`, `BudgetPropertiesDrawer`).
- `frontend/src/components/knowledge/KnowledgeLinkPickerDialog.tsx` is the standard "Link existing" document picker for workspace knowledge relations. Prefer using it through `EntityKnowledgePanel`; compact task drawers may use the dialog directly.
- The link picker must query `/knowledge/link-options` with server-side `q`, `page`, and `limit`. Never implement this by fetching only the first `/knowledge` page and filtering locally. Search must work for title/name and business refs such as `DOC-...`.
- Searching in the link picker must keep the modal shell stable: redraw only the document list area, keep the search field focused, and show a thin in-list loading indicator when replacing results. Keep pagination through a compact "Load more" action.

## Tables And Status

For AG Grid and dense lists:

- Row height is compact; headers are sentence case, 11px, weight `500`.
- Use horizontal borders only; no zebra striping.
- Link columns stay neutral at rest and on hover; row hover and cursor communicate clickability.
- Technical IDs use mono font, tabular nums, and secondary/tertiary text color.
- Status in tables/lists is dot plus text, not pill.
- Status color logic must come from `frontend/src/utils/statusColors.ts`, not page-local maps.

For plain HTML tables in workspace sections, use the same dense typography and horizontal dividers. If a table cell contains a true secondary navigation link, keep it neutral at rest and use only a restrained underline/teal hover treatment; never make table links permanently teal.

## Dialog Interactions

- A window keeps its top edge in place and grows downwards (`KanapDialog`). Nothing moves as a field is left or a button is pressed: a control that waits for a value stays in its place, disabled, and a refusal goes in `notice`, above the footer.
- When editing percentage allocations, manual edits may pin rows for redistribution, but the user must still be able to edit pinned values.
- If automatic redistribution happens immediately, do not add a redundant "redistribute remainder" action.
- Provide simple reset actions such as "Split equally" or "Clear manual pins" only when they remove real manual work.

## Knowledge Lists

- Directly linked documents take precedence over related documents.
- If the same document appears as both direct and related, display it only in direct documents.
- If the same related document is found through multiple paths, display it once and merge or summarize provenance instead of duplicating rows.

## Confirmation messages

One notice for the whole app, from `useNotify` (`frontend/src/components/notify/NotifyProvider.tsx`). The provider is mounted once in `Layout`. A screen does not render its own `Snackbar`.

```tsx
const notify = useNotify();
notify({ message, undo });
```

Show a notice only when the person would otherwise miss the effect: a dialog that has closed, an action on another record, or a background job. Also show one when the action can be undone (`undo` puts it back). A save the person sees in place stays quiet. An error stays on the page, in the notices slot of the record shell or in the dialog's own error. It is not a notice.

The notice sits at the bottom centre, on the surface colour with the default border (`kanap.bg.primary`, `kanap.border.default`), a small icon (teal for a completed action, neutral for information) and the message. Undo is a text button. It stays 4 seconds, or 8 when Undo is offered. One notice at a time: a new one replaces the previous. Dialogs cover it.

## Anti-Patterns To Block

Block or refactor these during UI work:

- Colored header bars or decorative teal surfaces.
- Heavy shadows, MUI elevations above subtle card hover treatment, or excessive borders.
- Subtle separator lines between normal content groups unless a documented pattern calls for them; use spacing first. Separators belong in drawer property groups, tables, composer/editor borders, and intentional list/table disambiguation.
- Dropdown-only pages or metadata dropdowns that stretch across the full page; menus should support visible content and stay compact/anchored.
- Pill/chip styling for non-status metadata.
- Permanent rich-text toolbars for description-like editors.
- Explicit save buttons or global "Save changes" actions for in-place editing of existing entities. Keep explicit submit/save only for create forms, dialogs, composers, imports/uploads, and other bounded transactional flows.
- ISO dates in user-facing UI.
- `cursor: help` on tooltip targets.
- Auto-focus at page load.
- Border radius above 12px except true pill chips.
- Animations above 200ms.
- A local MUI `Snackbar` for a confirmation. Use `useNotify`.

## Reference Loading

Read [references/kanap-design-charter.md](references/kanap-design-charter.md) for:

- Exact color palette and token mappings.
- Typography scale and monospace conventions.
- Component dimensions and spacing.
- Workspace page rollout checklist.
- Drawer tab and property group rules.
- AG Grid CSS enforcement details.
- Full implementation checklist.

Read [references/help-text.md](references/help-text.md) for the help text rule, the three levers (collapsible help, the label carries the example, the empty state says the gesture) and the review checklist.
