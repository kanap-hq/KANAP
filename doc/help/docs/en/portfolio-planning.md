# Portfolio Planning

Portfolio Planning shows when your projects can really be done with the people you have. It opens on the **Roadmap**, computed from the remaining effort of each project, the people named on it and their availability. The **Timeline** lets you move project dates by hand, and the **Previous generator** keeps the former scheduling tool until the roadmap replaces it.

## Getting started

Navigate to **Portfolio Management > Planning**.

**Permissions**:
- You need `portfolio_planning:reader` and `portfolio_projects:reader` to open the page, the roadmap and the timeline. With the planning alone, the page says which right is missing and shows nothing else.
- With `portfolio_reports:reader`, the roadmap names the people: the load of each person, the critical resource of each project, the person panel. Without it, the load is shown by team, even for a team of one.
- If you only read the projects you take part in, the roadmap shows the other projects as **Project you cannot read**: their dates and their load still count, but their name, reference and priority stay hidden. `portfolio_reports:reader` lifts that mask, since the reports already name every project.
- You need `portfolio_reports:reader` for the previous generator.
- You need `portfolio_projects:contributor` to drag project dates in the timeline and apply generated dates.
- You need `portfolio_projects:member` to change a project's teamwork.
- Anyone who can open the roadmap can run a simulation. To validate it, you need both `portfolio_planning:admin` and `portfolio_projects:member`.

If you do not see Planning in the menu, ask your administrator to grant the required access.

---

## Planning views

Use the toggle at the top of the page:
- **Roadmap** (the default): the computed roadmap, its facts and its panels
- **Timeline**: manual date planning in the Gantt chart
- **Previous generator**: the former schedule simulation, with selective apply

The view is part of the page address, so the browser's back button returns to the previous view.

---

## Roadmap

### The four facts

A line of four blocks sums up the roadmap:
- **Late projects**: how many projects have a computed end after their planned end, out of the projects that have an end, and the latest of them.
- **Critical resources**: the people whose load sets the end of the late projects, the most projects first. Click a name to open that person's panel. Without the portfolio reports, the teams.
- **Roadmap end**: the latest computed end, and the projects whose deadline is missed.
- **To complete**: what the calculation lacks, such as projects without effort, projects with only their lead named, projects with nobody named, people without a contributor card, and availabilities left at the default. Click it to open the list in a side panel.

### Settings and version

When you open the roadmap, you can review **Simultaneous projects per person** (1, 2 or 3), **Allow a project to be paused** (to let better-ranked projects through), and **Count business effort**. The roadmap shows how many days of business effort the calculation leaves out. The version line identifies the current version or tells you that no plan has been validated yet. Choose **Simulation** to change the settings.

### Running a simulation

By default, the roadmap respects the planned start of each project that has yet to begin. **Simulation** lets them start earlier. Dependencies, deadlines and each project's earliest start constraint still apply. You can try different plans without changing any project. The summary now shows how many projects finish earlier, later or in the same week and how many deadlines the plan meets.

- Drag a project to change its rank, or focus its row and press **Alt + ↑** or **Alt + ↓**. The board recalculates the dates. The line under each bar shows the planned dates for comparison.
- To try the plan without a project, drag its row to **Remove from simulation**. This area appears above the board as you drag. You can also use the same action in the project panel. Choose **Restore** above the board to bring the project back.
- Change the settings or choose **Compare** to see how each setting affects the roadmap end, average project duration, deadlines met, projects paused and unused capacity while work is waiting. Each comparison varies one setting and keeps the others fixed.

To test a deadline, select a project and enter a **Trial deadline** in its panel. Check which projects finish late. You can try one deadline at a time. **Remove trial deadline** restores the deadline from the project and lets you validate the plan again.

Choose **Copy my simulation link** to reopen your assumptions with the same account. Restore any removed projects first. The link opens only if your access still allows it and the same week, version and calculation still apply.

Choose **Back to planned dates** to discard the simulation. To keep it, restore all removed projects, then choose **Validate** and confirm. This updates planned dates across the portfolio. The simulation becomes the current version of the roadmap. The next time you open it, the calculation uses the project order and the three settings from the simulation. Projects already underway keep their planned start unless it falls after the proposed end. A project with no calculated start keeps its dates. If it has a start but no calculated end, validation clears its planned end.

If the week, version or calculated dates have changed, run the simulation again and review the result before validating it.

### Simulating a request

Choose **Simulate a request** and search by name or reference. You can also use the roadmap icon on the request. You need read access to that request. Converted and rejected requests are excluded.

The request joins the plan at its priority score, with its leads, team and project dependencies. Each time estimate uses the midpoint of the range, or 1.5 times the threshold for an open range. For example, 10 to 20 days gives 15 days. The target delivery date lets you check the delivery week without changing priority.

In **Request effort**, check the IT and business days. If you can read portfolio reports, you can add or remove contributors and edit their percentages. The remaining share is distributed among the other contributors. **Split equally** clears the manual split. **Reset** restores the request values.

Choose **Add to simulation** even if a team is missing. When a team has days but nobody assigned, the other team's work can still be scheduled. The end date stays unknown. If nobody is assigned, the request appears under **To complete**. Business days only affect dates when the roadmap counts them.

Use **Adjust effort** to revise the simulation. The request stays unchanged. Choose **Remove request** before validating a plan. The simulation creates no project.

### The board

Projects are listed in rank order with their priority and the gap between the computed end and the planned end. Each bar shows the weeks of work, the weeks a project is delayed or paused (thin), the planned dates (a line under the bar) and the deadline (a diamond, filled when it is missed). Hatched bars mark a late project. Under the projects, the load band shows each team's load on its capacity per week, and each person's when you read the portfolio reports. Switch between **Weeks** and **Months** with the scale toggle.

### Reviewing saved versions

After the first validation, open **Versions** on the roadmap. Choose a version to see the saved order, settings and dates for projects you can still read. **Before first validation** shows the original planned dates. A blank date means that the version recorded no date for that project.

**Later finishes** compares saved finishes with the planned dates on project records today. Only projects with both dates are included. This filter changes the table only.

**Simulate from this version** reuses the full order and settings with current projects and availability. Review the new dates before validating. Kad can also list versions and identify projects whose planned finish has moved later since validation.

### Side panels

Click a project, a person or the **To complete** fact to open the properties panel on the right of the page, as on a record page. The board takes the remaining width and stays in use: click another row to explain it. Drag the panel's edge to widen it; the width is kept. Close the panel with its tab, its cross or **Escape**.

- **Why this date** (a project): rank, priority (**—** when the project has none), status, teamwork mode, start, first week of work and end; its critical resource, with the days left to do and their days per week; the weeks it was delayed or paused, and by which projects; the wait between the start and the first week of work; whether it was served first; its deadline, held or missed (a project without a calculated end misses it), and what it lacks; its planned end, held or late by a number of weeks; the projects it waits for; and the load of each person on it. The project name links to the project. Without the portfolio reports, the critical resource is a team.
- **Person** (with the portfolio reports): availability in days per week, the projects the person works on with their days and the date their work on each ends, the week from which more than half of their availability is free again, and every project they are the critical resource of, the late ones marked **(late)**. The projects the person does not work on are dimmed on the board while they are selected. Without the portfolio reports, a team row only folds and unfolds.
- **To complete**: one line per kind of gap, with the projects or people concerned. A project without effort links to its **Effort** tab, a project without people named to its team, and an availability left at the default to the contributor (when you can open contributors). Beside a person without a contributor card, **Create** opens the contributors page with its add dialog on that person, for whoever may add contributors. Projects you cannot read appear as a count.

### Opening the roadmap from a project or a contributor

The roadmap icon in the header of a project or a contributor opens this page with that record selected and its panel open. When the project is not on the roadmap, the page says so, and why when it is on hold or not computed (without effort, for example).

---

## Timeline mode

Use Timeline mode for direct planning edits.

### What you can do
- View projects, dependencies, and optional milestones
- Filter by one or more categories and statuses
- Choose time window: 1 month, 3 months, 6 months, or 1 year
- Move backward/forward in time or reset to **Today**
- Drag project bars to update planned start and end dates. This needs `portfolio_projects:contributor`. With `portfolio_projects:reader`, the bars stay in place and a double-click still opens the project.

### Display behavior
- The chart centers around today with about **25% past / 75% future** when reset to current period.
- Milestones are displayed but not draggable.

---

## Previous generator

The previous generator computes proposed project dates from the selected scope and planning parameters.

### Scenario controls
- **Start Date**
- **Statuses** (default: Waiting List, Planned, In Progress, In Testing)
- **Capacity mode**: Theoretical or Historical
- **Parallel limit**: maximum concurrent projects per contributor
- **Optimization mode**: Priority Focused or Completion Focused
- **Recalculate already scheduled projects** (enabled by default)
- **Context-switch penalty** and **context-switch grace**

**Important**: when **Recalculate already scheduled projects** is enabled, projects that already have planned dates can move in the generated scenario.

### Schedule tab

After generation, the Schedule tab shows proposed project dates.

- Project titles are clickable and open the project **Effort** tab.
- Checkboxes define the scenario scope.
- The **Category**, **Stream** and **Source** filters narrow the roadmap Gantt display without changing the generated schedule itself. Each takes one or more values.
- Unselecting a project immediately regenerates the scenario:
  - the unselected project is excluded entirely,
  - it no longer consumes any capacity in bottlenecks/occupation/schedule.
- **Select Visible** / **Clear Visible Selection** only act on projects currently visible in the filtered Gantt preview.
- Unschedulable projects are listed with a reason.

### Bottlenecks tab

Shows contributors ranked by impact on roadmap end date (`impactDays`) using sensitivity reruns.
- Each contributor row has an expand/collapse arrow to open a project breakdown table.
- The breakdown includes only projects in the current generated scenario where the contributor has allocation.
- The breakdown is sorted by project start date and shows:
  - Project name
  - Project start date
  - Project end date
  - Total Contribution (days)
  - Time already spent (days)
- `Total Contribution` and `Time already spent` are derived from generated contributor load plus project execution progress.

### Occupation tab

Shows weekly occupation heatmaps:
- Contributor view: one row per contributor, grouped by team, with ISO week columns
- Team view: one row per team, with ISO week columns
- Team labels are displayed as merged multi-row cells in contributor view to avoid repetition
- Each cell shows rounded weekly occupation (%) with accent color intensity based on load
- **Export table** offers **CSV** and **Excel (.xlsx)** for the scenario on screen. The CSV holds the view on screen, contributors or teams. The Excel file holds both, one sheet each, with the occupation as percentages, plus a **Parameters** sheet. **Export occupation as PNG** saves the heatmap as an image

### Gantt preview behavior

The roadmap Gantt is read-only and:
- keeps the same today-centered 25/75 display logic as Timeline mode,
- automatically extends far enough in the future to reach the latest scheduled completion,
- shows each project bar with its current execution progress,
- auto-sizes vertically based on visible rows so larger scenarios can show many projects without internal vertical scrolling.

---

## Applying generated dates

Click **Apply Dates** to write generated planned dates back to selected projects.

### Apply rules
- Only selected projects that are currently visible in the roadmap Gantt preview are applied.
- Apply is **transactional** (all-or-nothing):
  - if one project fails validation, no project date is updated.

---

## Started projects behavior

For projects already started in the past:
- the historical start date is preserved (`Actual Start`, or eligible `Planned Start` fallback),
- scheduling uses the remaining work from today forward to compute the projected end date.

This keeps historical timeline context while still recalculating realistic completion.

---

## Common unschedulable reasons

- **No Remaining Effort**
- **No Contributors**
- **Missing Contributor Capacity**
- **Missing Blocker Date**
- **Cyclic Dependency**
- **Insufficient Capacity**

If projects are unschedulable, check contributor assignments, contributor availability, dependency data, and status scope.

---

## How the previous generator works

The previous generator simulates project execution week by week. Each week it decides which projects receive work and how much effort each contributor burns. The simulation runs from the **Start Date** forward until all projects are completed or the horizon limit is reached.

### Capacity

Each contributor has a monthly capacity (configured in **Contributors**). The scheduler converts this to a weekly value: `monthly * 12 / 52`.

- **Theoretical mode** uses the configured capacity directly.
- **Historical mode** uses actual time-tracking data from recent months as the capacity baseline.

### Reservations

Projects that are **not recalculated** (when **Recalculate already scheduled projects** is off, or projects with external blockers) keep their existing planned dates. Their contributor loads are pre-committed in the capacity ledger before candidate scheduling begins. This means reserved projects consume contributor time in the weeks they span, reducing availability for other projects.

### Dependencies

A project cannot start until all its dependency predecessors have finished. If a predecessor is a candidate in the current run, the dependent project waits until the predecessor's computed end date passes. If a predecessor is outside the candidate set (e.g. excluded or in a different status), its known planned/actual end date is used.

### Project ranking

Each week, ready projects (not blocked, not done) are sorted to determine scheduling priority. The ranking depends on the **Optimization mode**.

**Priority Focused** mode ranks by **effective priority** (highest first):

- **Started projects** (already received work in a prior week): effective priority = `min(100, priorityScore + 5 * weeksSinceStart)`. A started project gains 5 priority points per week of active work, up to a maximum of 100. This ensures in-flight projects steadily climb in priority so they get finished.
- **Waiting projects** (ready but not yet started): effective priority = `min(90, priorityScore + weeksWaiting)`. Each week a ready project waits without receiving work, it gains 1 priority point, up to 90. This prevents indefinite starvation but a waiting project can never outrank a moderately-prioritized started project.
- **Other projects** (not yet ready): use their raw `priorityScore` as-is.

**Completion Focused** mode ranks by **bottleneck weeks** (lowest first), then raw `priorityScore` (highest first). Bottleneck weeks estimate how many weeks a project would take if it were the only project scheduled, based on its most constrained contributor. This mode prioritizes quick-to-finish projects.

**Tiebreakers** (both modes): dependency depth descending (projects that block the most downstream work go first), then project ID lexicographic for determinism.

### Continuity rule

Before considering new project starts each week, the scheduler pre-assigns contributors to their **ongoing projects**. A contributor is "continuing" a project if:

- The project has already started (received work in a prior week).
- The project is ready (not blocked by a dependency).
- The contributor has remaining effort on it.
- The contributor has already worked on it previously.

Ongoing projects are processed in rank order (highest priority first). Each pre-assigned continuation consumes a parallelization slot for that contributor.

**Effect**: with **Parallel limit = 1**, a contributor working on a project must finish it (or wait for it to become unblocked) before starting anything new. With higher limits, ongoing work fills slots first and remaining slots become available for new projects.

The continuity rule applies to both teamwork settings, but the feasibility check differs:

- **Together**: all continuing contributors on a project must have free slots for the project to be pre-selected as a whole.
- **Each on their own**: each continuing contributor is individually pre-selected if they have a free slot.

### Teamwork { #teamwork }

Each project's **Teamwork** setting, on its **Effort** tab, controls how the scheduler selects the project and distributes its work each week.

#### Together (default)

All contributors assigned to a project must have a free parallelization slot **and** available capacity for the project to be selected. If even one contributor is fully occupied, the entire project waits.

Work is burned **proportionally**: all contributors make progress at the pace of the most constrained contributor. If Contributor A has 4 days available and Contributor B has 1 day, the project progresses at a rate constrained by Contributor B's availability. This keeps all contributors synchronized but means available capacity from faster contributors goes unused on that project.

Use **Together** when projects genuinely require all team members to work in lockstep (e.g. tightly coupled development phases, workshops, or joint deliverables).

#### Each on their own

A project is selected if **any** contributor has a free parallelization slot and available capacity. Contributors work **independently**: each burns effort at their own pace, up to their available weekly capacity. A project can make progress even if some of its contributors are busy with other work.

This mode includes a **minimum-start guard** for new projects: a project only starts if the expected total burn across all feasible contributors is at least 0.5 days that week. This prevents optimistically early start dates from tiny trickle burns. The guard does not apply to continuations (already-started projects keep going via the continuity rule regardless of weekly capacity).

Use **Each on their own** when contributors can work on their portions independently, which is typical for most IT projects where different team members handle separate tasks.

### Parallelization limit

The **Parallel limit** controls how many candidate projects a single contributor can work on simultaneously in a given week. Reservations (pre-committed projects) also consume slots.

With a limit of 1, each contributor works on at most one candidate project per week. With a limit of 2 or 3, contributors can split their time across multiple projects.

### Context-switch penalty

When a contributor works on more than one candidate project in the same week (concurrency > grace threshold), their effective capacity is reduced by the **Context-switch penalty** percentage for each additional project beyond the grace count.

- **Context-switch penalty**: the percentage of capacity lost per additional concurrent project (default 10%).
- **Context-switch grace**: the number of concurrent projects before the penalty kicks in (default 1).

For example, with 10% penalty and grace of 1: working on 2 projects costs 10% capacity, 3 projects costs 20%.

### Sensitivity analysis (bottlenecks)

After the main scheduling run, the scheduler re-runs the simulation multiple times, each time giving one contributor +20% extra monthly capacity. The difference between the original roadmap end date and each variant's end date measures that contributor's **impact on the timeline**. Contributors are ranked by this impact in the **Bottlenecks** tab.

This helps identify which contributors are the biggest scheduling constraints. Adding capacity to high-impact contributors (through hiring, reallocation, or workload reduction) would most improve the overall portfolio timeline.
