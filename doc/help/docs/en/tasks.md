# Tasks

Tasks help you track action items, deliverables, and work packages across your Kadratis entities. They are used for renewal reminders, follow-ups, compliance checks, project deliverables, and any other work that needs tracking.

## Getting started

Navigate to **Portfolio > Tasks** to see all tasks across your organization. Click **New** to create a task.

### Creating a new task

When you click **New**, the task page opens with an empty title in its header, shown in light blue. The rest of the page is dimmed until the task exists. To create a task:

1. **Type the title** (required) in the header.

2. **Press Enter** or Tab, or click **Create**. Kadratis creates the task at once, with these defaults:
   - **Status**: **Open**
   - **Priority**: **Normal**
   - **Assignee** and **Requestor**: you
   - **Task type**: the default type, when one is set
   - **Related to**: the record you started from, and its phase when you started from a phase. A task started from the Tasks page is standalone
   - **Classification** (standalone and project tasks): for project tasks, **Source**, **Category**, **Stream**, and **Company** come from the parent project. For standalone tasks, your organization's default classification values are used when available

3. **Fill in the details**. Every tab and field is now available, with the Properties panel on the right:
   - **Related to**: Keep **Standalone**, or select **Project**, **Budget** (an OPEX or CAPEX line), **Contract**, or **Incident**, then pick the specific item
   - **Task type**: A category for the work (e.g., Task, Bug, Problem, Incident)
   - **Labels**: Free tags, for example urgent or follow-up. Open the field, type one and press Enter
   - **Description**: Add detailed information using the markdown editor (supports formatting, lists, links, images)
   - **Phase**: For project tasks, select a phase or leave as "Project-level"
   - **Dates**: Set start and due dates
   - **Assignee**, **Status**, **Priority**: Change them if needed

4. Click **Done** when you have finished. You return to where you started: a task started from a project's **Tasks** tab returns to that tab. Click **Cancel** to delete the task instead. Once another person has changed it or commented on it, or a document is linked to it, **Cancel** is refused. Kadratis asks first when you entered more than the title.

Pressing **Escape** in the title of a new task, clicking **Cancel** or leaving the page creates nothing, even with a title typed. Once the task exists, leaving it any other way than **Cancel** keeps it.

**Tip**: You can paste images directly into the description. They upload automatically.

**Note**: Tasks can also be created from within other workspaces (OPEX lines, Contracts, CAPEX lines, Portfolio Projects) where the relation is pre-selected.

**Required fields**:
  - **Title**: A short description of what needs to be done

**Strongly recommended**:
  - **Description**: Detailed description of the task
  - **Assignee**: Who is responsible
  - **Due Date**: When it needs to be completed. It cannot come before the start date

---

## Where to find it

- Path: **Portfolio > Tasks**
- Permissions:
  - You need at least `tasks:reader` to view tasks
  - You need `tasks:member` to create tasks and edit tasks in standalone/OPEX/Contract/CAPEX contexts
  - You need `portfolio_projects:contributor` to save a task when the target context is a project. Without it, the page of a project task is read-only
  - The page of a project, budget line, contract or incident shows its tasks only with `tasks:reader`
  - You need to read a budget line, contract or incident to link a task to it, and `contracts:member` to create or change a task from the page of a contract
  - You need `tasks:admin` for bulk deletion, import, and export

If you don't see Tasks in the menu, ask your administrator to grant you the appropriate permissions.

---

## Working with the list

The Tasks grid shows all tasks across your organization.

**Top scope filter**:
  - **My tasks**: tasks assigned to you or created by you
  - **My team's tasks**: tasks assigned to any member of your Portfolio team (including yours)
  - **All tasks** (default): the full tasks grid
  - If you are not assigned to a Portfolio team, **My team's tasks** is disabled
  - The page opens on **All tasks**. Your selection is remembered across sessions; returning to the page restores your last choice

**Default columns** (visible by default):

| Column | What it shows |
|--------|---------------|
| **#** | Item reference (e.g., T-42). Click to open the workspace |
| **Task Title** | The task name. Click to open the workspace |
| **Task Type** | The type of work (e.g., Task, Bug, Problem, Incident) |
| **Context** | The entity type (Project, Budget, Contract, Incident, or "Standalone"). Budget covers OPEX and CAPEX lines |
| **Status** | Current state with a colored dot |
| **Score** | Calculated priority score |
| **Due Date** | When the task is due |
| **Assignee** | Assigned person |
| **Classification** | Portfolio category |
| **Stream** | Portfolio stream |

**Additional columns** (hidden by default; enable via the column menu):

| Column | What it shows |
|--------|---------------|
| **Related Entry** | The linked entity name (empty for standalone tasks). A contract shows its reference and its name, such as `CTR-3 · Acme support` |
| **Phase** | Project phase (for project tasks) |
| **Priority** | Priority level |
| **Created** | When the task was created |
| **Last changed** | When the task was last updated |
| **Description** | Task description text |
| **Source** | Portfolio source classification |
| **Company** | Company classification |

**Status colors**:
  - **Open**: Gray
  - **In Progress**: Blue
  - **Pending**: Orange
  - **In Testing**: Purple
  - **Done**: Green
  - **Cancelled**: Red

**Priority colors**:
  - **Blocker**: Red
  - **High**: Orange
  - **Normal**: Gray
  - **Low**: Blue
  - **Optional**: Green

**Column filters**: **Priority**, **Phase**, **Assignee** and **Requestor** filter by their values, with a checkbox per value. A link or a remembered list that holds a text filter on one of these columns opens without it, except an **Equals** filter that matches a value of the list exactly: it opens as that value, ticked.

**Default filter**: Active tasks are shown by default (`Open`, `In Progress`, `Pending`, `In Testing`). Include `Done` and `Cancelled` in the Status filter to see closed tasks.

**Actions**:
  - **New**: Create a standalone task (requires `tasks:member`)
  - **Import**: Upload a CSV file or an Excel workbook to create or update tasks (requires `tasks:admin`)
  - **Export**: Download tasks to a CSV file or an Excel workbook (requires `tasks:admin`)
  - **Delete Selected**: Remove selected tasks (requires `tasks:admin`). A task a request was created from cannot be deleted: close it instead. Before anything is deleted, the confirmation lists the tasks kept, with the reason

---

## The Task workspace

Click any row to open the task workspace. The workspace puts the task content (description, attachments, activity) in the centre and exposes a **Properties** panel on the right edge that you can show or hide.

### Header toolbar

The header contains:
  - **Back** breadcrumb to **Tasks** (or to the originating project workspace, when you came from one)
  - **Position indicator**: Your position in the filtered list (e.g., "3 of 12") with **Previous** / **Next** arrows
  - **Share**: Email a link to the task
  - **Convert to Request**: Promote the task to a portfolio request
  - **Delete** (trash icon): Remove the task, with its comments and history (requires `tasks:admin`). You confirm first, and the delete cannot be undone
  - **Close**: Return to the task list

Below the toolbar, the title block shows:
  - **Item reference chip** (e.g., T-42): Click to copy the reference to your clipboard
  - **Title**: Click to edit inline (requires `tasks:member`)
  - **Status / Priority / Score / Assignee / Due Date** as compact, clickable metadata chips
  - **Project chip** for project tasks (links to the project workspace)
  - **Tabs**: **Overview** holds the description, attachments and activity; **History** lists the changes made to the task (see [Viewing history](#viewing-history))

### Main content area

The **Overview** tab holds the task content.

**Description**: A markdown editor that supports formatting, lists, links, code blocks, and images. You can paste images directly; they upload automatically. The description autosaves a couple of seconds after you stop typing; the header shows **Saved** briefly each time it persists.

**Attachments**: Drag and drop files onto the description, or use the upload area when it appears. Uploaded files appear as chips below the description. Click a chip to download; click the **x** button to delete (requires edit permission). Maximum 20 MB per file.

**Activity Section**: Toggle between two views:
  - **Comments**: A unified activity form (comment + optional status change + optional time log in one submit) plus the comment thread. A comment written with a status change shows that change
  - **Time Log**: Time entries (available for standalone and project tasks only)

### Properties panel

The panel is collapsible (click the vertical **Properties** tab on the right edge to open or close it; press **P** as a shortcut). Drag its left edge to widen it; a double-click on that edge brings back its usual width. Its width and open state are remembered locally. The panel contains four groups, separated by dividers:

**Context**:
  - **Related to**: Standalone, Project, Budget (an OPEX or CAPEX line), Contract, or Incident. You can change the type and pick a new item; on save, Kadratis applies any related side effects (see [Changing task context](#changing-task-context))
  - **Phase** (project tasks only): Defaults to **Project-level** unless you pick a project phase
  - **Task Type**: Task, Bug, Problem, Incident, or any custom type configured by your administrator
  - **Labels**: Free tags, for example urgent or follow-up. Open the field, type one and press Enter. The field lists them as text; a reader sees the same text

**Classification** (standalone and project tasks only):
  - **Source**: Where the work originated
  - **Category**: The portfolio category for the work
  - **Stream**: The specific stream within the category (filtered by selected category; disabled until a category is selected)
  - **Company**: The company this work relates to
  - For OPEX/Contract/CAPEX tasks, this section is hidden unless classification values were previously set

**People**:
  - **Requestor**: Who requested the work (defaults to creator)
  - **Viewers**: Additional people who should see the task

**Tracking**:
  - **Start date**
  - **Time spent**: Total time logged, with a **+ Log time** shortcut
  - **Applications**: Apps & Services this task relates to
  - **Assets**: Hardware/cloud assets this task relates to
  - **Knowledge**: Linked knowledge documents and a shortcut to create new ones (requires `knowledge:member` for creation)

**Note**: Editing fields in the panel saves immediately. There is no Save button on the panel.

### Changing task context

When you change a task's context and save, Kadratis applies the change in one operation (context plus any other edited fields together).

- **Project to Standalone**: Phase is cleared, classification is kept
- **Project to OPEX/Contract/CAPEX**: Phase and classification are cleared
- **Any to Project**:
  - Project permission is required (`portfolio_projects:contributor`)
  - Phase resets to project-level unless you choose a valid phase for that project
  - Existing classification is kept; missing values are auto-filled from project defaults

---

## Task statuses

| Status | Meaning | When to use |
|--------|---------|-------------|
| **Open** | Not yet started | Default for new tasks |
| **In Progress** | Work has begun | When someone starts working on it |
| **Pending** | Waiting on someone else | When the assignee is blocked and needs input/decision |
| **In Testing** | Ready for validation | When implementation is complete and awaiting review/testing |
| **Done** | Completed successfully | When the work is finished (requires time logged for project tasks) |
| **Cancelled** | No longer needed | When the task becomes irrelevant |

**Important**: For project tasks, you cannot mark a task as **Done** until you have logged at least some time. This ensures accurate effort tracking.

---

## Priority levels

| Priority | Use case |
|----------|----------|
| **Blocker** | Blocking other work; immediate attention required |
| **High** | Important and time-sensitive |
| **Normal** | Standard priority (default) |
| **Low** | Can be deferred if needed |
| **Optional** | Nice-to-have, address when capacity allows |

---

## Time tracking

Standalone tasks and project tasks support detailed time tracking through the Time Log. Time tracking is not available for OPEX, Contract, or CAPEX tasks.

### Logging time

1. Click **+ Log time** in the Properties panel (Tracking group), or open the **Time Log** tab in the activity section
2. Select the **Category**: IT or Business (determines how time contributes to project effort)
3. Enter the date the work was performed
4. Enter time as days and/or hours
5. Add optional notes describing the work
6. Click **Log Time**

**Category**: For project tasks, the category determines whether the time counts toward the project's IT effort or Business effort. This matches the project's own time-logging system.

### Viewing time entries

The **Time Log** tab in the activity section shows all time entries for the task:
  - Date the work was performed
  - Category (IT or Business)
  - Person who logged the time
  - Hours logged
  - Notes

### Editing or deleting entries

You can edit or delete your own time entries from the Time Log table.

---

## Attachments

Tasks support file attachments for documents, screenshots, and other supporting files.

### Adding attachments

- Drag and drop files onto the description area, or
- Click **Browse files** in the upload area when it is visible
- Files appear as chips below the description once uploaded

**File size limit**: Maximum 20 MB per file.

### Managing attachments

- **Download**: Click on an attachment chip to download the file
- **Delete**: Click the **x** button on the chip to remove the attachment (requires edit permission)

Attachments are visible to anyone who can view the task.

---

## Description import and export

The description field supports importing and exporting documents so you can work with content outside Kadratis.

### Importing a document

1. Open an existing task workspace (import is not available during task creation)
2. Click the **Import** button next to the **Description** heading
3. Select a `.docx` file from your computer
4. If the description already has content, confirm that you want to replace it
5. The document is converted to markdown and loaded into the editor
6. Review the result. The imported description is saved right away, and any edits you make afterwards save automatically

Images embedded in the document are uploaded to storage automatically. If any content cannot be converted cleanly, a warning appears at the bottom of the screen.

### Exporting the description

1. Click the **Export** button next to the **Description** heading
2. Choose a format: **PDF**, **DOCX**, or **ODT**
3. The file downloads automatically

The export button is only enabled when the description has content.

---

## Comments and history

### Adding comments

1. Select the **Comments** tab in the activity section
2. Type your comment in the text editor
3. Optionally pick a new status from the status dropdown
4. Optionally log time with the slider (`0` means no time entry)
5. Click **Submit** (the button label updates to reflect your selected actions)

### Unified activity form behavior

- You can submit any combination of:
  - Comment only
  - Status change only
  - Time log only
  - Comment + status + time together
- For project tasks, setting status to **Done** requires logged time (existing + newly added)
- The status dropdown in the Properties panel still works independently if you prefer that flow

### Viewing history

The **History** tab, the last tab of the task, lists the changes made to the task (see [Record history](record-history.md)). The **Properties** panel stays available on it. The history shows:
  - Status changes
  - Field modifications
  - Links and attachments
  - Who made each change and when
  - The creation entry, with the date, time and creator, shown as the last entry

The **Requestor** field is working information that can be reassigned at any time; the creation line always shows who actually created the task.

### Email notifications and quick actions

When task notifications are enabled, status and comment updates can trigger email notifications.

- If a status change and a comment are submitted together, recipients may receive a merged email (depending on their notification preferences)
- Status emails can include quick action buttons:
  - **Pending**: `Respond & Set In Progress`, `Mark Done`
  - **In Testing**: `Approve` (sets `Done`), `Set In Progress`
  - **Done**: `Reopen` (sets `Open`)
- Clicking an action button opens the task page with the status preselected in the unified activity form

---

## Linking applications and assets

Tasks can be linked to one or more **Applications** (Apps & Services) and **Assets** (hardware or cloud resources). The links live in the **Tracking** group of the Properties panel.

- Use **Applications** to flag work that touches specific apps in your IT landscape (e.g., a deployment, a configuration change, an incident scoped to that app)
- Use **Assets** for work scoped to specific servers, devices, or cloud assets

Links are bidirectional: from the linked Application or Asset workspace, the task appears in the **Tasks** relation in that workspace's Properties panel. This makes it easy to pivot from "what's going on with this app/asset?" to the actual work in flight.

**Tip**: Reserve these links for tasks that are operationally about the app or asset, not every task that mentions one in passing. Otherwise the relation becomes noise instead of signal.

You see each linked record only when you can read its module: applications need the applications, assets the infrastructure. The same holds for the record a task belongs to: a project needs the projects, a budget line the budget, a contract the contracts, an incident the incidents. Otherwise the field is absent from the Properties panel, the list and Kad, and the task keeps its link. A Business Contributor also sees the project, its phase, the request made from the task and the applications only when they take part in them: one application outside their participation hides the **Applications** field.

---

## Creating tasks from other workspaces

Tasks are commonly created from within other workspaces. The relation is pre-selected so you don't have to set it up by hand.

### From Portfolio Projects
In the Project workspace, use the **Tasks** tab to manage project deliverables:
- Create tasks for specific work packages
- Assign tasks to project phases
- Track time against each task

**Tip**: In the Timeline tab, click the **[+]** button next to a phase to create a task pre-linked to that phase.

### From OPEX lines
In the OPEX workspace, use the **Tasks** panel on the **Overview** tab to create tasks like:
- "Review vendor pricing for 2026"
- "Negotiate volume discount"

### From Contracts
In a contract's **Overview**, use the **Tasks** section for:
- "Request updated terms from vendor"
- "Collect the signed amendment"

You do not need to create renewal tasks yourself: Kadratis gives the contract's owner a task when a renewal decision is due. See [Contracts](contracts.md#renewal-decisions).

### From CAPEX lines
In the CAPEX workspace, tasks track project milestones:
- "Complete requirements gathering"
- "Obtain budget approval"

These tasks automatically link to the parent entity and appear in both the task list and the parent workspace.

---

## Standalone tasks

Standalone tasks are independent work items not linked to any specific project, contract, or budget line. They are useful for:
- General IT operations work
- Ad-hoc requests
- Cross-cutting initiatives
- Personal task tracking

### Creating standalone tasks

1. Click **New** in the Tasks page
2. Type the title and press Enter: the task is created as standalone
3. The Properties panel shows "Standalone task" in the Context group
4. Fill in the description and other details
5. Click **Create**

### Classification fields

Standalone tasks and project tasks have editable classification fields that help organize work by portfolio dimensions:

- **Source**: Where the work originated (e.g., Business Request, IT Initiative)
- **Category**: The portfolio category for the work
- **Stream**: The specific stream within the category (filtered by selected category)
- **Company**: The company this work relates to

These fields appear in the **Classification** group of the Properties panel and can be edited at any time. When creating a new standalone task, your organization's default classification values are pre-filled automatically if configured.

For **project tasks**, classification defaults from the parent project when the task is created but can be changed independently. This allows, for example, an infrastructure task to exist within a business project, or a compliance task within an IT project. If a task's classification is not explicitly set, it inherits and displays the project's classification.

### Priority scoring

Standalone tasks (and all non-project tasks) use a fixed priority score based on their priority level:

| Priority Level | Score |
|---------------|-------|
| Blocker | 110 |
| High | 90 |
| Normal | 70 |
| Low | 50 |
| Optional | 30 |

Blocker tasks score 110 to ensure they always rank above even the highest-priority project tasks (max 100).

---

## Project tasks

Project tasks have additional features compared to regular tasks:

**Independent classification**: Project tasks have their own Source, Category, Stream, and Company fields. When a task is created within a project, these default from the project's classification for convenience. However, each task's classification can be edited independently. If a task's classification field is not explicitly set, it inherits and displays the project's value.

A task's stream belongs to the task's category, its own or else its project's: in an import or with Kad, a stream name that several categories share is read in that category, and a stream of another category is refused.

**Priority score**: Project tasks display a calculated priority score that combines:
- The parent project's priority score
- An adjustment based on the task's priority level (+10 for Blocker, +5 for High, 0 for Normal, -5 for Low, -10 for Optional)

The score appears in the metadata bar at the top of the workspace and as the **Score** column in the task list.

**Phase assignment**: Tasks can be assigned to specific project phases or marked as "Project-level" for cross-cutting work.

**Time contribution**: Time logged to project tasks contributes to the project's actual effort calculations:
- IT-category time adds to **Actual Effort (IT)**
- Business-category time adds to **Actual Effort (Business)**
- The project Effort tab shows a breakdown of Project Overhead vs Task Time
- The unified Time Log displays all time entries from both project overhead and task work

**Status validation**: Project tasks cannot be marked as **Done** without logging time first. This ensures accurate project effort tracking.

**Filtering**: The project Tasks tab includes filters for:
- Status: **All statuses**, or one or more statuses. **Active (not done)** ticks the four unfinished statuses at once
- Phase: **All phases**, or one or more of **Project-level** and the project's phases

---

## CSV import/export

Manage tasks at scale using import and export. This feature supports bulk operations for initial data loading, task migrations, and data extraction for reporting.

### Accessing CSV features

From the Tasks list:
  - **Export**: Download tasks to a CSV file or an Excel workbook
  - **Import**: Upload a CSV file or an Excel workbook to create or update tasks
  - **Download Template**: Get a blank CSV with correct headers (from the Import dialog)

**Permissions required**: `tasks:admin` for import/export operations.

### Export options

**What the file holds**: the tasks the list shows, with its filters, its search and its sort. The dialog says how many tasks the file will hold.

**Format**: **CSV** or **Excel (.xlsx)**, chosen in the dialog and remembered in your browser. The workbook holds the same columns as the CSV on one sheet, with numbers and dates as values Excel can sort and filter. The import reads either; in a workbook, it reads the first sheet. See [CSV and Excel files](csv-files.md).

**Columns**: the file starts with `id` and `reference` (`T-12`), then the columns follow the workspace, tab by tab. The import ignores `reference`.

**Classification of project tasks**: a project task without its own source, category, stream or company shows its project's in the file, as in the list. On import, a value equal to the project's leaves the task following its project. Any other value becomes the task's own.

Three export modes are available:

| Option | Description |
|--------|-------------|
| **Full Export** | All exportable fields. Use for reporting and complete data extraction |
| **Data Enrichment** | All importable fields. Matches the import template format, ideal for round-trip editing (export, modify, re-import) |
| **Custom Selection** | Choose specific fields to include in your export |

**Template download** (from Import dialog): Downloads a blank CSV with all importable field headers. Use this to prepare import files with the correct structure.

### Import workflow

1. **Prepare your file**: a CSV file or an Excel workbook (`.xlsx`). Save a CSV file as UTF-8. Commas or semicolons both work, and so does a file Excel saved as plain CSV (Windows-1252). Download a template to ensure correct headers. The separator, amounts, dates and yes or no of each language are in [CSV and Excel files](csv-files.md).

2. **Choose import settings**:
   - **Operation**:
     - `Upsert` (default): Create new tasks or update existing ones
     - `Update only`: Only modify existing tasks, skip new ones
     - `Insert only`: Only create new tasks, skip existing ones

   An empty cell keeps the stored value, and `-` clears it. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing) and [Matching and updates](#matching-and-updates).

3. **Validate first**: Click **Preflight** to validate your file without making changes. Review errors and warnings.

4. **Apply changes**: If validation passes, click **Import** to commit changes.

### Field reference

**Basic fields**:

| CSV Column | Description | Required | Notes |
|------------|-------------|----------|-------|
| `id` | Task UUID | No | For updates; leave blank for new tasks |
| `title` | Task title | Yes | Part of unique identifier |
| `description` | Task details | No | Supports plain text |

**Context fields**:

| CSV Column | Description | Required | Notes |
|------------|-------------|----------|-------|
| `related_object_type` | Entity type | Conditional | Required when `related_object_id` or `related_object_name` is given; empty for standalone tasks; accepts code or label |
| `related_object_id` | Entity UUID | Conditional | Required if linked task and `related_object_name` not provided |
| `related_object_name` | Entity name | Conditional | Required if linked task and `related_object_id` not provided |
| `phase_name` | Project phase | No | A phase of the task's project (project tasks only) |
| `priority_level` | Task priority | No | Accepts the code or the name, in any of the four languages |
| `source_name` | Source | No | Portfolio source (standalone and project tasks) |
| `category_name` | Category | No | Portfolio category (standalone and project tasks) |
| `stream_name` | Stream | No | Portfolio stream (standalone and project tasks) |
| `company_name` | Company | No | Company (standalone and project tasks) |

**Standalone tasks**: Leave `related_object_type`, `related_object_id`, and `related_object_name` empty. You can set classification fields (`source_name`, `category_name`, `stream_name`, `company_name`) for standalone and project tasks. For project tasks, omitted classification fields default from the parent project.

**Tip**: For new linked-task imports, use `related_object_name` instead of `related_object_id`. It is much easier to work with. The system resolves the name to the correct ID based on `related_object_type`. For round-trip imports (export, edit, re-import), both fields are included so matching works correctly.

**Status and dates**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `status` | Task status | Accepts the code or the name, in any of the four languages |
| `start_date` | Start date | Date format: YYYY-MM-DD |
| `due_date` | Due date | Date format: YYYY-MM-DD. A row whose due date comes before its start date is refused |

**People fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `assignee_email` | Responsible person | Must match existing user email |
| `creator_email` | Requestor email | Export only (shown as **Requestor Email** in field metadata) |
| `viewer_email_1`, `viewer_email_2`, ... | Viewers | Existing user emails. An unknown email is left out, with a warning |
| `owner_email_1`, `owner_email_2`, ... | Owners | Existing user emails. An unknown email is left out, with a warning |

Viewers and owners each follow their own cells. When all of them are empty, the task keeps the stored list. Emails in the cells are the whole list and replace the stored one. `-` alone empties the list, and a `-` next to emails adds nothing. A row that updates a task keeps its viewers when one viewer cell names an unknown email, and its owners in the same way.

**Other fields**:

| CSV Column | Description | Notes |
|------------|-------------|-------|
| `labels` | Task labels | Comma-separated list |

### Label and code acceptance

For **status**, **priority_level**, and **related_object_type**, you can use either the internal code or a common label:

**Status values**:

| Code | Accepted labels |
|------|-----------------|
| `open` | `Open` |
| `in_progress` | `In Progress`, `Active`, `Working` |
| `pending` | `Pending` |
| `in_testing` | `In Testing`, `Testing` |
| `done` | `Done`, `Completed`, `Complete`, `Finished`, `Closed` |
| `cancelled` | `Cancelled`, `Canceled` |

**Priority level values**:

| Code | Accepted labels |
|------|-----------------|
| `blocker` | `Blocker`, `Critical`, `Urgent` |
| `high` | `High` |
| `normal` | `Normal`, `Medium`, `Default` |
| `low` | `Low` |
| `optional` | `Optional`, `Nice to have` |

**Related object type values**:

| Code | Accepted labels |
|------|-----------------|
| `project` | `Project` |
| `spend_item` | `Budget`, `Spend Item`, `Spend` |
| `contract` | `Contract` |
| `incident` | `Incident` |

`spend_item` names a budget line of either nature, OPEX or CAPEX.

The system normalizes values automatically during import. A status or a priority is also read by the name the screen shows, in any of the four languages. An unknown value is refused, and the message lists the accepted names.

### Matching and updates

Tasks are matched by **title + related object**, ignoring upper and lower case and extra spaces. When a match is found, an empty cell keeps the stored value, and `-` clears it. Columns left out of the file keep their values.

- A row finds the task of that title linked to the record it names: two projects may each have a "Kickoff", in the workspace as in the file. A title found only on tasks of other records creates a new task.
- A row whose related object cells are empty finds the standalone task of that title. When there is none, the title alone finds the task, which keeps its related object, unless another row of the file names that task. When no task is found, the row creates a standalone one.
- When the file has no related object column, the title alone finds the task.
- When the title alone counts and several tasks have it, the row is refused and names them: fill in the related object, or the `id`.
- To move a task to another record, give its `id`.
- `-` clears the phase, the source, the category, the stream, the company, the assignee and the labels.
- `-` in the related object columns detaches the task, as choosing **Standalone** in **Related to** does on screen. Without an `id`, the title must belong to one task only.
- The title, the `id`, the status and the priority cannot be cleared: `-` there refuses the row, and the message names the column.

A new task gets the default values.

If you include the `id` column with a valid UUID, matching uses ID first, then falls back to title + related object. When `related_object_id` designates no record of your workspace, `related_object_name` finds the object. Without that name, the row is refused.

**Note**: If you provide `related_object_name` instead of `related_object_id`, the system resolves the name to the ID before matching. This means you can use human-readable names throughout your import file. For a contract, `related_object_name` also takes its reference, such as `CTR-12`. The name and the phase are found whatever the case, and the accents too for a project, a contract or a budget line you can read. See [Names of records](csv-files.md#names-of-records). **Preflight** refuses a row whose related object is not found or names several records. It also refuses a row that links a task to a type of record your role does not read; a row that keeps the related object of its task passes. It also refuses a phase that several phases of the project answer, or that only another project has. When a row gives both, the id wins. A task moved to another project without a phase in the file keeps its phase when that project has one of the same name; otherwise **Preflight** clears it and says so. A task moved out of a project loses its phase the same way, and its source, category, stream and company too when it moves to a budget line, a contract or an incident; a phase or a classification the file gives a task that cannot have it is not imported, and **Preflight** says so on its cell. An incident you cannot see is not found, whether the row gives its reference (`INC-4`) or its id.

### Export-only fields

Some fields appear in exports but cannot be imported. These are system-managed fields that maintain data integrity:

| Field | Why it's export-only |
|-------|---------------------|
| `creator_email` (Requestor) | Automatically set to the user who creates the task. Allowing import would compromise audit trail integrity. For new tasks the system sets this to the importing user; for existing tasks the original requestor is preserved. |

These fields are included in **Full Export** for reporting purposes but excluded from **Template** and **Data Enrichment** exports since they cannot be modified during import.

### Limitations

  - **Viewers and owners**: the export writes as many `viewer_email_N` and `owner_email_N` columns as the longest list, four at least. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing)
  - **Classification for standalone and project tasks only**: Source, Category, Stream, and Company can be set on standalone and project tasks (not on OPEX, Contract, or CAPEX tasks)
  - **Phase requires project**: Phase assignment only works for project tasks
  - **Application/Asset links not in CSV**: Use the workspace Properties panel to link tasks to applications and assets
  - **Comments not included**: Task comments and history must be managed in the workspace
  - **Time log not included**: Time entries must be logged in the workspace
  - **Attachments not included**: File attachments require workspace management

### Troubleshooting

**"File isn't properly formatted" error**: This usually indicates an encoding issue. Ensure your CSV is saved as **UTF-8**:

  - **In LibreOffice**: When opening a CSV, select `UTF-8` in the Character set dropdown (not "Japanese (Macintosh)" or other encodings). When saving, check "Edit filter settings" and choose UTF-8.
  - **In Excel**: Save As > CSV UTF-8 (Comma delimited).
  - **General tip**: If you see garbled characters at the start of your file, the encoding is incorrect.

### Example CSV

Using human-readable names (recommended for new imports):

```csv
title;related_object_type;related_object_name;status;priority_level;due_date;assignee_email;source_name;category_name
Review contract terms;Contract;Acme Software License;Open;High;2026-02-28;john.doe@example.com;;
Update documentation;project;Website Redesign;In Progress;Normal;2026-03-15;jane.smith@example.com;;
Schedule kickoff;spend_item;Cloud Hosting 2026;open;low;2026-04-01;bob.wilson@example.com;;
Audit IT security;;;open;high;2026-03-01;security@example.com;IT Initiative;Security
```

The last row is a **standalone task** (no related object) with classification fields set.

Using UUIDs (typically from round-trip exports):

```csv
title;related_object_type;related_object_id;status;priority_level;due_date;assignee_email
Review contract terms;Contract;550e8400-e29b-41d4-a716-446655440000;Open;High;2026-02-28;john.doe@example.com
Update documentation;project;660e8400-e29b-41d4-a716-446655440001;In Progress;Normal;2026-03-15;jane.smith@example.com
Schedule kickoff;spend_item;770e8400-e29b-41d4-a716-446655440002;open;low;2026-04-01;bob.wilson@example.com
```

---

## Converting a task to a request

You can promote a task into a portfolio request when the work deserves formal evaluation, prioritization, or eventually its own project. The conversion is available from the task workspace header.

### How to convert

1. Open the task workspace
2. Click **Convert to Request** in the header toolbar (next to **Share**)
3. In the dialog:
   - **Request Name**: Defaults to the task title. Edit if needed
   - **Purpose Preview**: Shows the task description, which becomes the request's purpose
   - **Close the original task after conversion**: Check this option if you want the task status set to **Done** automatically
4. Click **Convert to Request**

After conversion, Kadratis navigates you to the newly created request workspace.

### What gets carried over

The new request inherits the following from the original task:

| Task field | Request field |
|------------|--------------|
| Title | Name |
| Description | Purpose |
| Due Date | Target Delivery Date |
| Source, Category, Stream, Company | Source, Category, Stream, Company |
| Attachments | Attachments (copied) |
| Applications, Assets | Applications, Assets (linked to both from then on) |

The request is created with a status of **Pending Review** and is linked back to the originating task. A history entry is recorded on both the task ("Converted To Request") and the request ("Created from Task" with a link to the original task).

### Conditions

- **Permissions**: You need both `tasks:member` and `portfolio_requests:member`
- **One-time conversion**: Each task can only be converted once. After conversion, the **Convert to Request** button is disabled and its tooltip shows the linked request reference (e.g., "Already converted (REQ-42)")
- **Task remains**: The original task is not deleted. Unless you check the close option, it stays in its current status and can still be updated independently

**Tip**: Use this when a task reveals a larger initiative that needs its own request lifecycle: criteria scoring, approval workflow, and eventual conversion to a project.

---

## Sending a link

You can email a link to any task to colleagues or external contacts.

1. Open the task workspace
2. Click **Share** in the header toolbar
3. In the dialog:
   - **Select recipients**: Search for existing platform users by name or email, and/or type any email address and press Enter
   - **Add a message** (optional): Include a personal note
   - **Copy link**: Click the copy icon to grab the direct URL
4. Click **Send**

Recipients receive an email with your name, the task title, a direct link, and your message (if provided). This does not change any permissions. It simply notifies the recipients.

**Tip**: You can mix platform users and external email addresses in the same send.

---

## Keyboard shortcuts

When the focus is not on an input field, you can use:

- **J** or **←**: Previous task in the current list
- **K** or **→**: Next task in the current list
- **P**: Toggle the Properties panel
- **Escape**: Close and return to the list
- **Ctrl+S** / **Cmd+S**: Save

---

## Tips

  - **Use due dates**: Set realistic due dates to track deadlines effectively.
  - **Assign owners**: Every task should have an assignee for accountability.
  - **Log time regularly**: Time tracking helps with future project estimation.
  - **Filter by status**: The default filter shows active statuses only (`Open`, `In Progress`, `Pending`, `In Testing`). Include `Done` and `Cancelled` when reviewing historical tasks.
  - **Create from context**: Creating tasks from within workspaces (project, OPEX, contract, CAPEX) automatically links them.
  - **Link apps and assets**: Use the **Applications** and **Assets** fields in the Properties panel when a task is operationally about a specific app or asset. The link shows up in the related entity's workspace too.
  - **Use priority wisely**: Reserve **Blocker** for genuinely blocking issues.
  - **Use single-submit updates**: In the Comments tab, combine comment + status + time in one action to keep history and notifications aligned.
  - **Import documents**: Use the **Import** button to pull in `.docx` files as description content instead of copy-pasting.
  - **Keyboard shortcut**: Press **Ctrl+S** (or **Cmd+S** on Mac) to save pending changes at once, for instance a description you have just typed.
  - **Link knowledge articles**: Use the Knowledge group in the Properties panel to connect relevant documentation to your tasks.
