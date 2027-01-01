# Portfolio Projects

Portfolio Projects are the execution workspaces for approved initiatives. They are where delivery is planned, progress is tracked, workload is measured, tasks are coordinated, and project-specific knowledge is connected back to the rest of Kadratis.

Projects usually come from approved requests, but they can also be created directly as **Fast-track** or **Legacy** projects when the request stage is not part of the process.

For portfolio-wide sequencing and roadmap work, use [Portfolio Planning](portfolio-planning.md). The Projects area is for running the work once a project exists.

## Where to find it

- Module: **Portfolio**
- Path: **Portfolio > Projects**

## Permissions

- `portfolio_projects:reader`: open the list and view project workspaces
- `portfolio_projects:contributor`: update the managed **Purpose** document, change the planned dates, log time on the project (project-overhead entries and project task entries), and maintain linked records, links and files on the **Relations** tab (dependencies need `portfolio_projects:member`)
- `portfolio_projects:member`: create projects and manage project data, status, team, relations, timeline, effort, tasks, scoring, comments, and decisions
- `portfolio_projects:admin`: includes member capabilities and can also import and export, save priority overrides and maintain other users' project-overhead time entries
- `portfolio_costs:reader`: see the [Costs](#costs) tab of the projects you can open
- `portfolio_costs:member`: set the share of the budget lines, the members they cover and the entered costs on the **Costs** tab, and freeze the budget of a project under way. Linking and unlinking a budget line there also needs `budget:reader`
- `portfolio_costs:admin`: also freeze the budget of a project again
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
| **Progress** | Execution progress as a bar |
| **Source** | Portfolio source classification |
| **Category** | Portfolio category |
| **Stream** | Portfolio stream |
| **Company** | Company classification |
| **Start** | Planned start date |
| **End** | Planned end date. It cannot come before the start, for the project as for each of its phases |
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
- The roadmap icon opens **Planning** with this project selected on the roadmap and its "why this date" panel open. It shows when you can read the planning and the projects, for a project that is not done or cancelled
- **Share** emails the current project URL with an optional message
- **Create** (then **Done**) and **Cancel**, while the project is being created. See [Creating or cancelling](#cancelling-a-creation)

Sending a link does not grant access. It only shares the location. Permissions remain exactly as they were before the email was sent.

Changing the status from the metadata strip opens a status-change dialog so the transition can be recorded properly. That is where you can log the change as a formal decision, capture context, and store the rationale with the transition instead of letting it disappear into hallway memory.

The workflow is intentionally controlled:

- **Waiting List** can move to **Planned**, **On Hold**, or **Cancelled**
- **Planned** can move to **In progress**, **On hold**, or **Cancelled**
- **In progress** can move to **In testing**, **Done**, **On hold**, or **Cancelled**
- **In testing** can move back to **In progress**, or forward to **Done**, **On hold**, or **Cancelled**
- **On hold** can return to **Waiting list**, **Planned**, or **In progress**, or be **Cancelled**
- **Done** and **Cancelled** are terminal states

## Properties panel

Treat the Properties panel as the project's persistent identity card. It is grouped into three sections.

### Core properties

- Status
- Origin: **Fast-track** or **Legacy** for a project created directly. A project converted from a request keeps the **Request** origin
- Source, Category, Stream
- Company, Department

These fields drive reporting, filtering, and default portfolio context. Classification choices are especially important because they affect where the project appears in cross-portfolio analysis.

The project's dates are on the [Timeline](#timeline) tab, and its **Teamwork** on the [Effort](#effort) tab.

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

## Timeline { #timeline }

The **Timeline** tab is where the delivery structure becomes explicit.

### Schedule

The top of the tab draws the project's dates on one line, over the months they cover. A legend under it names each mark.

- The bar shows the project as it stands. Before it starts, it runs from the planned start to the planned end. Once started, its lived part is dark: from the actual start to today, or to the actual end once the project is done. The part still to come keeps the planned colour, up to the planned end.
- Past the **Deadline**, the bar is hatched and the deadline's diamond is filled. Hover over the diamond to see which date the timeline compares with the deadline. The roadmap uses its own calculated end, which can differ from the planned end.
- A thin line under the bar shows the dates planned at launch (see below).
- A bracket marks the **Not before** date, and a vertical line marks today.

A date that is not set draws nothing. Point at a mark to read its dates.

Under the line, edit **Planned start**, **Planned end**, **Not before** and **Deadline**. **Not before** is the first day the project may start. **Deadline** is the date by which it must be finished. A not-before date after the deadline is refused. These fields need `portfolio_projects:member`; other people read them.

### Actual and launch dates

The bottom of the tab shows these lines:

- **Actual**: dates captured by execution events (when the project moved to In progress and when it reached Done). Read-only in the workspace.
- **Planned at launch**: the planned dates as they were when the project moved to **In progress**, with the day of that move. The **End variance** column compares the planned end with this one, as `Nd late` or `Nd early`.
- **Roadmap**: the start and end the roadmap computes for the project today, and in **End variance** its end against the planned end. It shows when you can read the planning and the projects and the roadmap computes the project. The label opens the roadmap with the project selected.

Validating the roadmap leaves phases and milestones in place. A warning beside a name marks a date before the project’s planned start or after its planned end. A milestone without a target date uses the end of its linked phase.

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

## Effort { #effort }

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

**Teamwork**, above the allocation, says how the contributors share the work: with **Together**, the default for a new project, they work on it at the same time; with **Each on their own**, each one works on their share when available. The roadmap follows this setting (see [Portfolio Planning](portfolio-planning.md#teamwork)). It needs `portfolio_projects:member`.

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

When the project moves to **In progress**, Kadratis captures baseline effort values. Later changes are shown as variance against that baseline, which is useful for distinguishing normal delivery updates from quiet scope creep.

## Costs { #costs }

The **Costs** tab shows what the project costs, in the reporting currency. It shows for people with the **Portfolio costs** right (see [Roles](roles.md)). The cost has three sources: the time of the team, the budget lines linked to the project, and costs entered by hand. Three figures, per fiscal year:

- **Estimate**: the estimated effort at each person's daily cost, plus the share of the budget lines and the entered costs
- **Actual**: the time logged on the project and its tasks, times the daily cost of whoever logged it. Eight hours count as one day. Purchases are not followed: the budget lines and the entered costs add nothing here
- **Forecast final cost**: the cost of the time once the work is done, plus the share of the budget lines and the entered costs. The time logged uses up the estimate first: the forecast final cost of a person's time goes above their estimate only when their time logged does

The [budget and variance](#cost-budget) at the top cover the whole project. Choose a year below to filter the table. Select **Whole project** to see all years together.

The figures are computed each time the tab opens. Change a daily cost or revise a budget line and the figures follow, past years included.

### The budget and the variance { #cost-budget }

The budget is frozen the first time the project moves to **In progress**, at the same time as the baseline effort. It keeps the estimate of that day: the time, the budget lines with their share, and the entered costs. A new daily cost or a revised line then moves the forecast final cost, and the budget stays. The info icon beside the budget gives the date, who froze it and how:

- **Frozen at the first move to In progress**: by the status change
- **Frozen by hand**: a project already under way had no budget
- **Frozen again**: an administrator of the costs replaced it

A project without a budget freezes it at its next move to **In progress**, whatever its status before. A project with a budget keeps it through every later status change. If you can read costs, the confirmation explains when the current estimate will become the budget and flags estimated days that will count as zero.

In the detailed view, expand **Days not valued** to see why and open the relevant profile or effort allocation if you have access. If there are no active budget lines in your scope, you can create one in a new tab with the appropriate permission. It is linked to the project.

Until the budget is frozen, the band shows today's estimate followed by **(not frozen)**, and no variance. The info icon beside it says why: the project has not moved to **In progress** yet, it was under way before the budget could be frozen (for example a project imported in progress), or it ended without one. With the **Member** level on Portfolio costs, **Freeze the budget** freezes today's estimate. Nothing is lost, so it asks nothing. The button shows on a project in progress, in testing or on hold.

With the **Admin** level, the arrow beside the budget freezes it again, after a short confirmation, on the same statuses. The new budget replaces the old one, which stays in the **History**. The baseline dates and the baseline effort do not change.

A warning icon beside the budget means it could not count everything on the day it was frozen: a budget line without an exchange rate, or estimated days without a daily cost, counted 0. Its tooltip says which. Freeze the budget again once the rate or the daily cost is set.

**Budget variance** compares the forecast final cost with the frozen budget. Select the amount to see what changed. Each row compares one cost with its original budget.

- a budget line, by its reference and name
- an entered cost, by its label
- the time of a contract type, or of each person from the **Detailed reader** level. The **Reader** level never sees a person
- the lines outside your access, on one cause with their count
- a person deleted since reads **Deleted person**

A cause marked **new** was not in the budget; one marked **removed** is no longer in the cost. The causes add up to the variance. The list gives each one with its budget, its forecast final cost and its signed amount, the largest first.

**Other variances** groups changes smaller than 0.1% of each item’s frozen budget, whether costs rose or fell. New items and items with a zero budget stay separate. Expand the group to see the individual amounts in place of their sum.

The budget keeps the reporting currency of its day. If your organisation changes its reporting currency later, the budget shows in its own currency and a warning takes the place of the variance: two currencies are never compared. Freeze the budget again to compare in the new currency.

A request has no budget: its **Costs** tab shows the estimate only.

### The summary

**Team** groups time by contract type for readers. Detailed readers see one row per person. Expand a name to see logged and estimated days, the daily rate and the balance of each individual contract after deducting time.

**Other expenses** includes manual entries and budget lines that have no individual row. A contract shared by several people contributes its balance once. Lines outside your access appear as a single amount.

A person's daily cost is the one on their contributor profile, or else the one of their contract type (see [Portfolio Settings](portfolio-settings.md#daily-cost)). For the logged time of a covered member, the line's price chosen in their **Rate** list comes first (see [Members covered by a line](#members-covered-by-a-line)). The estimate is spread evenly over the planned dates, from the planned start to the planned end. What is left of the estimate once the time logged is counted is spread from today (or the planned start, if later) to the planned end.

### Budget lines

Select a reference in **Source** to see the amount allocated to the project, the time deducted and the resulting cost by year. The deduction can cover time in another year. With budget access, you can also see the supplier and open the budget line.

The column read is chosen in [Budget columns](budget-operations.md#budget-columns). By default it is the default column of the budget, and it follows that column when it changes. The amounts are in the reporting currency. A warning icon marks a year without an exchange rate for the line's currency: that amount is not counted.

A line counts whole until a share is entered, and the years before the first share stay whole. The share is entered per year, in percent or in amount, and the two show together: typing one works out the other. The value you typed last is the one kept:

- **A percentage** follows the line: revise the line, and the project's cost changes with it. It also counts for the later years that have no share of their own
- **An amount** stays fixed, whatever happens to the line. It changes its year only: the later years keep the percentage they had

A year without a share takes the last percentage entered for an earlier year. For example, with 5% for 2026 and nothing for 2027, the project counts 5% of the line in 2027 too. The share window shows this percentage in grey, and the info icon beside the year tells which year it comes from. If you then enter an amount for 2026 or for 2027, the other years keep their 5%.

Empty the field to take that earlier percentage again. To count the whole line from a year on, enter 100%. A year in which the line has no amount counts zero, even with a share in amount.

A line that names the project in the budget file counts whole. An info icon says so, and its share cannot be changed here: change the budget file instead.

With the **Member** level on Portfolio costs and a read of the budget, **Link a budget line** adds a line you can read in the budget, and the cross on a row removes it. It is the same link as on the **Relations** tab, which shows the change at once.

### Members covered by a line

An external contractor is often paid through a budget line, while logging time on the project. To avoid counting that person twice, tick the people a line covers in the share window. The window lists every person of the project team (the leads and the team members), with their contract type.

For a covered person:

- when they have a daily cost for the year, their time is valued on their own row like anyone's (estimate, actual and forecast final cost), and the line counts only the rest of its share: its share less their estimate, never below zero, and what a year of the line cannot take off comes off its other years, the nearest first. The **Budget lines** table still shows the full share
- without a daily cost for the year, their estimate and remaining work add nothing: the line counts instead, and their logged time stays in the actual
- when several lines cover the same person, their time comes off one line only: the line of their chosen rate, or else the line linked first

In the share window, each covered member also gets a **Rate** list. Keep the cost of their contributor profile, or pick a quantity and price line of the budget line priced per day (see [Quantity and price](budget-lines.md#quantity-and-price)). Their logged time is then valued at that line's price, for each fiscal year. If that line cannot be found in a year, their time takes their own daily cost, then their contract type's, and the warning next to their name shows the rate used even if they only have planned work that year. A member has one chosen rate per project: another linked line cannot give them a second one. If the line is found but its currency has no exchange rate for the year, their time is not valued.

When someone leaves the team, their own daily rate applies again.

### Compare funded days with planned effort

Open a contributor’s budget line in **Source** to see days by year. The two gaps compare planned and logged days with the project’s budgeted days. A positive gap means the days exceed the budget. Expand **Amounts** to see how much the line adds after counting the person’s time once.

- **Adjust effort** uses the funded days for the whole project. If coverage is partial, enter the person’s total, including any work outside the funded period. Check their new effort and the team total before confirming. The team switches to manual allocation. Everyone else keeps their days. The roadmap uses the new effort on its next calculation.
- **Adjust budget** changes the project’s share for one year. Select the year and either planned or logged days. Review the amount before confirming. The daily rate must be known and the available balance must cover the amount. The contract, other projects and time entries stay unchanged.

The comparison requires access to the project, detailed costs and budget. Each action requires permission to edit the corresponding effort or cost.

### Entered costs

Use **Add** to link a budget line or enter a cost. An entered cost is for what is neither time nor a budget line, for example a training paid by another department. It has a label, a value of the **Cost pool** dimension (when your organisation has it) and an amount per fiscal year. The window offers the years of the project; a button named with the next year, such as **Add 2028**, adds one more year. An empty amount leaves its year out.

### Who sees and changes what

- **Reader**: the summary, the budget lines with their share, the entered costs and the totals. No person and no daily cost
- **Detailed reader**: also the people, their daily costs and the members each line covers
- **Member**: also changes the shares, the members covered and the entered costs, and freezes the budget of a project under way. Linking and unlinking a line also needs a read of the budget, and only lines you can read are offered
- **Admin**: also freezes the budget again and sets the daily costs (see [Portfolio Settings](portfolio-settings.md#daily-cost))

You do not need a right on the budget to read the lines with their share: the **Costs** tab names them for every reader of the costs. With limited data access, the lines outside your access stay on their own row, and the total stays complete. The budget holds every line, even when a person with limited data access moves the project to **In progress**, and each reader sees it masked the same way.

The changes of shares, covered members and entered costs show on the **History** tab, for the people who hold the matching level. Each freeze of the budget shows there too, with how it was frozen and its total. When a request becomes a project, its links with their shares and its entered costs follow into the project. Only the links that the person who converts can read are carried over.

Kad, the assistant, reads these costs as the tab shows them to you, and with the **Member** level it sets a share or adds an entered cost after your approval (see [Kad](ai-assistant.md#tool-calls)).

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

**Columns**: the file starts with `id` and `reference` (`PRJ-12`), then the columns follow the workspace, tab by tab. The import ignores `reference`. When several projects share the name of a row, the `id` column chooses one.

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
- the `deadline`, `not_before` and `scheduling_mode` columns hold the deadline, the not-before date and the teamwork (`collaborative` for Together, `independent` for Each on their own, or the name in any of the four languages). A new row with no teamwork works Together. A row whose not-before date comes after its deadline is refused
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
