# Portfolio Projects

Portfolio Projects are the execution workspaces for approved initiatives. They are where delivery is planned, progress is tracked, workload is measured, tasks are coordinated, and project-specific knowledge is connected back to the rest of Kadratis.

Projects usually come from approved requests, but they can also be created directly as **Fast-track** or **Legacy** projects when the request stage is not part of the process.

For portfolio-wide sequencing and roadmap work, use [Portfolio Planning](portfolio-planning.md). The Projects area is for running the work once a project exists.

## Where to find it

- Module: **Portfolio**
- Path: **Portfolio > Projects**

## Permissions

- `portfolio_projects:reader`: open the list and view project workspaces
- `portfolio_projects:contributor`: update the managed **Purpose** document, log time on the project (project-overhead entries and project task entries), and maintain linked records, links and files on the **Relations** tab (dependencies need `portfolio_projects:member`)
- `portfolio_projects:member`: create projects and manage project data, status, team, relations, timeline, effort, tasks, scoring, comments, and decisions
- `portfolio_projects:admin`: includes member capabilities and can also import and export, save priority overrides and maintain other users' project-overhead time entries
- `portfolio_costs:reader`: see the [Costs](#costs) tab of the projects you can open
- Knowledge viewing also requires Knowledge access
- Creating or linking standalone knowledge also requires a Knowledge creation role

If Projects does not appear in the navigation, ask an administrator for access.

## Working with the list

The project list is designed to answer two questions quickly: "what should I care about?" and "what is moving?"

**Scope selector**

- **My projects** shows projects where you are explicitly involved as sponsor, lead, or contributor
- **My team's projects** expands that view to projects involving members of your portfolio team
- **All projects** removes the involvement filter
- If you are not assigned to a portfolio team, the team scope is unavailable
- The list opens on **All projects**. Your scope preference is remembered, so the list comes back the way you left it

**Default columns**

| Column | What it shows |
|--------|---------------|
| **#** | Reference number (e.g., PRJ-42). Click to open the workspace |
| **Project Name** | The project name |
| **Priority** | Calculated priority score |
| **Status** | Current execution state with a colored dot |
| **Origin** | Request, Fast-track, or Legacy |
| **Effort** | Execution progress as a bar |
| **Source** | Portfolio source classification |
| **Category** | Portfolio category |
| **Stream** | Portfolio stream |
| **Company** | Company classification |
| **Start** | Planned start date |
| **End** | Planned end date |
| **Created** | Creation date |

**Additional columns** (hidden by default):

- **Last changed**: When the project was last updated

**Default behavior**

- Projects are sorted by priority score unless you change the sort
- Projects in **Done** status are hidden by default
- Search works across text content
- Status, origin, source, category, stream, and company filters are available directly in the grid

**Bulk administration**

- **New project** is available with `portfolio_projects:member`
- **Import** and **Export** are available to administrators

Opening a project from the list preserves the current list context. The project workspace uses the same context for **Previous** and **Next** navigation, so you can review a filtered set without losing your place.

## Creating a project { #creating-a-project }

Direct project creation is for work that should enter execution without a separate request record.

1. Click **New project**. The project page opens on **Summary** with an empty title in the header. The rest of the page is dimmed.
2. Type the name of the project.
3. Press Enter or Tab, or click **Create**. Kadratis creates the project at once, with the origin **Fast-track**. Its reference (`PRJ-12`) shows and all tabs open.

Then fill in the Properties panel and the **Purpose**. The name is edited in the header only. Pressing Escape in the title, clicking **Cancel** or leaving the page creates nothing, even with a name typed.

A project created this way can switch between **Fast-track** and **Legacy** in the Properties panel. A project converted from a request keeps the **Request** origin and its source linkage.

Use **Fast-track** for work that is genuinely being introduced directly into delivery. Use **Legacy** for work that already exists outside the normal intake history. That distinction affects reporting and makes later portfolio analysis much less confusing.

### Creating or cancelling { #cancelling-a-creation }

While the project is being created, its header shows **Create** and **Cancel**. They stay until you leave the project. **Ctrl+S** works like the button shown.

- **Create** does the same as Enter: it creates the project and leaves it open with its reference. With an empty title, the title asks for one
- Once the project is created, **Create** becomes **Done**. **Done** saves what you are still typing and takes you back to where you started: the list or the previous screen
- **Cancel** closes without keeping anything. On a project already created, it deletes it. If you entered more than the name, a confirmation lists what will be deleted. You can cancel your own creation without any delete right
- Once another person has changed it or commented on it, or another record is linked to it, **Cancel** is refused: set its status to **Cancelled** instead

**Cancel** is the only way to delete a project. Once you leave the project, it stays: set its status to **Cancelled** if it does not go ahead. A project linked to a request cannot be deleted. The reference of a cancelled project is not used again.

## Workspace mental model

The project workspace has two layers:

- The **main content area** for the operational tabs: **Summary**, **Tasks**, **Timeline**, **Effort**, **Costs** (with the Portfolio costs right), **Scoring**, **Relations**, **Knowledge**, and **History** (the changes made to the project, see [Record history](record-history.md))
- A persistent **Properties** panel on the right edge for core properties, team assignment, and source requests

Open or close the Properties panel using the vertical tab on the right edge.

For existing projects, changes in the Properties panel are saved immediately. The main tab content follows the usual **Save** / **Reset** workflow when that tab contains draft changes. If you switch tabs or move to the previous or next project with unsaved workspace changes, Kadratis asks whether to save first.

## Header and metadata

The workspace header is a control strip, not decoration.

- A copyable **PRJ-...** reference chip
- The project title (click to edit when you have manage rights)
- A compact metadata row: **Status**, **Score**, **Progress**, **IT Lead**, **Planned End**, and **Origin** (or the source request reference for request-origin projects)
- **Previous** and **Next** move through the current list result set, not through every project in the system
- **Share** emails the current project URL with an optional message
- **Create** (then **Done**) and **Cancel**, while the project is being created. See [Creating or cancelling](#cancelling-a-creation)

Sending a link does not grant access. It only shares the location. Permissions remain exactly as they were before the email was sent.

Changing the status from the metadata strip opens a status-change dialog so the transition can be recorded properly. That is where you can log the change as a formal decision, capture context, and store the rationale with the transition instead of letting it disappear into hallway memory.

The workflow is intentionally controlled:

- **Waiting List** can move to **Planned**, **On Hold**, or **Cancelled**
- **Planned** can move to **In Progress**, **On Hold**, or **Cancelled**
- **In Progress** can move to **In Testing**, **Done**, **On Hold**, or **Cancelled**
- **In Testing** can move back to **In Progress**, or forward to **Done**, **On Hold**, or **Cancelled**
- **On Hold** can return to **Waiting List**, **Planned**, or **In Progress**, or be **Cancelled**
- **Done** and **Cancelled** are terminal states

## Properties panel

Treat the Properties panel as the project's persistent identity card. It is grouped into three sections.

### Core properties

- Status
- Origin: **Fast-track** or **Legacy** for a project created directly. A project converted from a request keeps the **Request** origin
- Source, Category, Stream
- Company, Department
- Planned start, Planned end

These fields drive reporting, planning, filtering, and default portfolio context. Classification choices are especially important because they affect where the project appears in cross-portfolio analysis.

A stream belongs to its category and a department to its company, on this page, in imports and with Kad: a stream given alone brings its category, and a stream of another category is refused, as is a department of another company. Changing the category alone empties a stream of another category, and changing the company alone empties a department of another company.

### Team

Team assignment lives in the panel so it stays available while you work on schedule, effort, or tasks.

- **Business Sponsor** / **IT Sponsor** capture executive accountability
- **Business Lead** / **IT Lead** identify day-to-day leadership
- **Business Contributors** / **IT Contributors** define the wider working team

These assignments do more than fill boxes:

- they determine what appears in **My projects** and **My team's projects**
- they feed project context in summary and reporting
- they define who is available for effort allocation in the **Effort** tab

If leads and contributors are wrong, your effort planning will also be wrong.

### Source Requests

A read-only list of the request records that produced the project. Click an entry to navigate to the source request workspace.

The same requests also appear on the **Relations** tab, with dependencies, linked budget lines, applications, assets, technologies and business processes, and the project's links and files.

## Summary

The **Summary** tab is the project cockpit. It is meant to answer the current state of the project in a single pass, not to duplicate every field in the Properties panel.

### Purpose

The **Purpose** section is a managed project document, not a disposable note field.

- use it for the narrative brief of the project: intent, expected outcome, scope boundaries, and any framing that should travel with the project
- purpose changes follow the workspace **Save** / **Reset** flow
- contributors can update the Purpose even when they cannot manage the rest of the project

This split is deliberate. It allows narrative ownership to be broader than structural project administration.

The Purpose editor includes document import and export:

- **Import** accepts a `.docx` file and converts it to the internal markdown format. If the Purpose already has content, Kadratis asks for confirmation before replacing it.
- **Export** lets you download the current Purpose as PDF, DOCX, or ODT.

These tools are useful when a project brief originates in Word or when stakeholders need a formatted copy outside Kadratis.

The managed Purpose document is different from the **Knowledge** tab:

- **Purpose** is the embedded, project-owned brief
- **Knowledge** is for standalone documents that may need their own lifecycle, reuse, or relationships

### Activity

Below Purpose, the Summary tab includes the project activity stream: comments for discussion, contextual notes, and formal decisions.

The changes made to the project are in the **History** tab: status moves, field edits, team and relation changes, edits to the Purpose document, and the creation entry (who created the project and when).

Users with `portfolio_projects:member` can add and edit project comments. Comments can also be recorded as formal decisions, with an outcome and an optional status change. Use that when the discussion itself changes the project's course.

Images can be included in activity comments when visual evidence is useful: architecture sketches, screenshots, or review evidence.

Use the **History** tab when you need to know what changed. Use the comments when you need to know why.

## Tasks

The **Tasks** tab is the project's execution queue. The tab badge shows the number of project tasks.

- tasks created here are linked to the project automatically
- **Add task** is offered to people who create tasks (`tasks:member`) and contribute to the project (`portfolio_projects:contributor`). A Business Contributor contributes only to the projects they take part in.
- tasks can also be created from a timeline phase, which links them to both the project and the selected phase
- the **Status** and **Phase** filters each take one or more values; **Active (not done)**, at the top of the status list, ticks the four unfinished statuses at once
- the tab opens on every status and phase

This tab is for managing project-linked tasks in context, not for replacing the full task workspace. Opening a task takes you to its own workspace, where task-specific detail and time logging continue.

From a project perspective, the important consequence is this: task status and task time are not isolated. They feed back into Summary and Effort, so neglected tasks make the whole project picture less trustworthy.

## Timeline

The **Timeline** tab is where the delivery structure becomes explicit.

### Project dates

The bottom of the tab shows three lines:

- **Actual**: dates captured by execution events (when the project moved to In Progress and when it reached Done). Read-only in the workspace.
- **Planned**: the intended delivery window. Edit these in the Properties panel.
- **Baseline**: a snapshot of planned dates captured when the project moved to **In Progress**. Variance against the baseline is displayed as `Nd late` or `Nd early`.

### Phases

Projects can start with a phase template or a fully custom phase plan.

- if no phases exist yet, pick a template and click **Apply Template** to create the initial structure
- once phases exist, they can be reordered (drag the handle), renamed, dated, and status-managed
- each phase row includes a milestone checkbox; ticking it creates a phase-completion milestone for that phase
- each phase has a shortcut to create a task already linked to that phase and project
- **Add Phase** appends a new empty phase
- **Replace with Template** rebuilds the phase structure from a template. Use it only when you really mean "start the phase model over"

The phase model affects more than the timeline:

- the active phase appears back in Summary and the metadata bar
- phase-linked tasks inherit delivery context immediately
- phase milestones provide completion markers without creating a separate tracking scheme

### Milestones

Standalone milestones live in their own section below phases. Use **+ Add milestone** to create them. Each milestone has a name, target date, status, and (when triggered from a phase) a link to the phase it represents.

Phase-completion milestones follow the phase they are attached to. Standalone milestones are for checkpoints that should exist outside the phase structure.

### Table and Gantt views

Above the phase list, switch between **Table** and **Gantt** views:

- use the **Table** view when you are shaping the structure
- use the **Gantt** view when you need to see overlap, sequencing, and date spread

Only phases with usable start and end dates appear meaningfully on the Gantt. If the dates are vague, the chart will be equally vague. In Gantt view, you can drag phase bars to adjust start/end dates (with manage permission).

## Effort

The **Effort** tab combines execution progress, workload planning, and actual time consumption. That combination matters because a project that reports 80% progress with 20% of the effort consumed is not necessarily efficient; it may simply be badly estimated.

### Progress and workload

- **Progress** is the overall completion signal for the project
- **Workload consumption** compares actual effort with planned effort

Keep these two numbers aligned with reality. If progress advances without corresponding effort, or effort accumulates without delivery movement, the mismatch is usually telling you something important about scope, estimation, or reporting discipline.

### Estimated effort and allocations

The **Effort** tab separates estimated effort into:

- **IT effort**
- **Business effort**

Each side can be allocated across the relevant lead and contributors. Allocations depend on the team configured in the Properties panel, so team changes have planning consequences here as well.

### Actual effort and time log

Actual effort is calculated from two sources:

- **Project Overhead**: time logged directly on the project
- **Task Time**: time logged from the project's tasks

The time log merges both into one view and identifies the source for each entry. This is intentional: project effort should be understood as the whole delivery footprint, not as a fight between "project work" and "task work."

Important consequences:

- task time contributes to project actual effort automatically
- task time is visible here but must be corrected in the task workspace
- project-overhead entries are maintained from the Effort tab
- contributors can maintain their own project-overhead entries
- administrators can maintain project-overhead entries across users

### Baseline effort

When the project moves to **In Progress**, Kadratis captures baseline effort values. Later changes are shown as variance against that baseline, which is useful for distinguishing normal delivery updates from quiet scope creep.

## Costs { #costs }

The **Costs** tab shows what the project's time costs, in the reporting currency. It shows for people with the **Portfolio costs** right (see [Roles](roles.md)). Three figures, per fiscal year:

- **Estimate**: the estimated effort, shared among people as the **Effort** tab shares it, times each person's daily cost
- **Actual**: the time logged on the project and its tasks, times the daily cost of whoever logged it. Eight hours count as one day
- **At completion**: the actual cost, plus the remaining work (the share of the estimate that progress does not yet cover) at the same daily costs

A person's daily cost is the one on their contributor profile, or else the one of their contract type (see [Portfolio Settings](portfolio-settings.md#daily-cost)). The estimate is spread evenly over the planned dates, from the planned start to the planned end. The remaining work is spread from today (or the planned start, if later) to the planned end.

The table groups the amounts by contract type. The **Reader** level sees these groups only. From **Detailed reader** up, each group lists its people, with their days and their daily cost. A person's name opens their contributor profile, and a warning icon marks a missing daily cost: its tooltip says what to set and where.

**Days not valued** counts the days that add nothing to the amounts: those of a person with a daily cost of zero or without one, and time logged or estimated for no person.

The costs are computed each time the tab opens. Change a daily cost and the figures follow, past years included.

## Scoring

The **Scoring** tab keeps delivery tied to prioritization.

- for request-origin projects, the source request remains visible as the scoring reference
- for fast-track and legacy projects, scoring is maintained directly on the project
- users with `portfolio_projects:member` can review or update scoring; saving a priority override needs `portfolio_projects:admin`

The resulting priority score matters outside this tab:

- it appears in the project header
- it is visible in the list
- it affects how projects rank when the list is sorted by priority

If scoring drifts away from delivery reality, portfolio discussions become harder than they need to be.

## Relations

The **Relations** tab brings together the links that explain how the project fits into the rest of the portfolio: dependencies first, then one table per type of linked record, then links and files. The tab badge counts the dependencies, the linked records you can see, the web links and the files.

### Dependencies

Track delivery dependencies on other requests or projects. Use the search field to find and add a related item; remove links you no longer want with the chip's delete icon.

Dependencies are operational, not cosmetic. They shape how delays and sequencing should be interpreted.

### Linked records

Below dependencies, each type of record has its own table. Click a row to open the record.

| Section | Columns |
|---|---|
| **Budget lines** | Reference (`BL-4`), name, type (OPEX or CAPEX), supplier, amount for the year in the default budget column. A total row appears from two lines |
| **Applications** | Reference (`APP-3`), name, lifecycle, business criticality |
| **Assets** | Reference (`AST-12`), name, type, environment, status |
| **Technologies** | Reference (`TEC-5`), name, family, vendor |
| **Business processes** | Name, process owner. Hover the name of a sub-process to see its path from the top of the tree |
| **Source requests** | Reference (`REQ-2`), name, status. Read-only: converting a request into the project writes this link |

A section is absent when you cannot read its module: budget lines need the budget, applications the applications, assets and technologies the infrastructure, business processes the business processes, source requests the requests. A Business Contributor only sees the applications and the requests they take part in. A disabled budget line or process, or a disabled or retired application or asset, stays listed with its name greyed out.

**Adding and removing links** (`portfolio_projects:contributor`): **Add** at the right of a section opens a search below the button. Type a name or a reference and pick a result: the link is saved at once. To remove a link, hover the row and click the cross at its end. There is no confirmation, and removing a link deletes nothing else. Linking a technology also needs a read of the infrastructure. Linking a business process also needs `business_processes:member`. Readers see the tables read-only.

Converting a request into a project copies the request's business processes onto the project. The two lists are separate from then on: removing a process from the project leaves it on the request.

Links to budget lines, applications, assets and business processes are recorded in the project's **History** tab.

### Links and files

**Links and files** closes the tab: the web links of the project and its files, one row each with its name, the domain of the link or the size of the file, and the date it was added. Click a link to open it in a new tab, or a file to download it. With `portfolio_projects:contributor`:

- **Add link** opens a dialog for a URL and an optional name; the link is saved at once. To change a link, hover its row and click the pencil.
- **Attach file** opens the file chooser. You can also drop files on the section.
- To remove a link or a file, hover the row and click the cross. Removing a link shows a message and offers **Undo**, which creates the link again. Deleting a file asks for confirmation first.

## Knowledge

The **Knowledge** tab connects the project to standalone Knowledge documents. The tab badge shows the count of related knowledge documents.

It distinguishes between:

- **linked documents**: documents directly attached to the project
- **related documents**: documents discovered through other linked entities such as source requests, dependencies, or connected items

This distinction matters:

- direct links represent documentation that the project explicitly owns or uses
- related links provide context without pretending that everything belongs directly to the project

Depending on your Knowledge permissions, you can:

- create a new blank document already linked to the project
- create a linked document from a template
- link an existing document
- unlink directly linked documents
- open any linked or related document in Knowledge

If you can open the project but do not have Knowledge viewing rights, Kadratis will tell you that knowledge exists without exposing the document content. That is expected behavior, not a broken tab.

## CSV import and export

**Export** and **Import** are available from the list page to administrators.

### Export

The file holds the projects the list shows, with its filters, its search and its sort. **Format**: **CSV** or **Excel (.xlsx)**, chosen in the dialog and remembered in your browser. The workbook holds the same columns as the CSV on one sheet, with numbers and dates as values Excel can sort and filter. The import reads either; in a workbook, it reads the first sheet. See [CSV and Excel files](csv-files.md).

**Columns**: the file starts with `id` and `reference` (`PRJ-12`), then the columns follow the workspace, tab by tab. The import ignores `reference`.

Exports support:

- **Full Export**
- **Data Enrichment**
- **Custom Selection**

Use **Data Enrichment** when you want to export, adjust selected fields externally, and import the result back into Kadratis with minimal drama.

### Import

Imports are designed for controlled bulk changes:

- download a template first when you need the correct structure, or an example to see sample projects and the values each column takes ([Example files](csv-files.md#example-files))
- validate before importing
- choose whether the file creates projects, updates them, or both
- on a project the file updates, an empty cell keeps the stored value, and `-` clears it, the `purpose` included. `-` cannot clear the origin: the row is refused. See [Empty cells and `-`](csv-files.md#empty-cells-and-clearing)
- a new row with no origin is stored as Legacy. A new row whose origin is `standard` is refused: the origin Request comes from converting a request. A project that already has that origin keeps it when the file updates the row

Bulk import is useful for large portfolio maintenance, but it is not a shortcut around project governance. Phase planning, tasks, knowledge, and ongoing delivery control still belong in the workspace.

## Sending a link

Use **Share** from the workspace header to email a direct project link to internal or external recipients.

- you can send it to platform users or to any email address
- you can include an optional message
- the copied or emailed link points directly to the project workspace

Again, sending a link does not grant access. It only saves people from hunting for the project themselves.

## Practical guidance

- Use the Properties panel for structural data that should stay visible while you work.
- Use **Summary** for the project narrative, latest activity, and high-level operating picture.
- Use **Timeline** to define delivery structure before task volume grows.
- Use **Effort** regularly, otherwise effort variance arrives as a surprise even though the data was already warning you.
- Use **Knowledge** for reusable or governed documentation, not as a second copy of the Purpose brief.
- Use **Import** on the Purpose editor when a project brief already exists as a Word document, rather than reformatting it by hand.
