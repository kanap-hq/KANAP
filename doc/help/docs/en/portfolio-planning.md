# Portfolio Planning

The roadmap shows when projects can finish given the remaining effort and available people. Use **Simulation** to test a different order or settings. Use **Timeline** to move dates manually.

## Getting started

Navigate to **Portfolio Management > Planning**.

**Permissions**:
- You need `portfolio_planning:reader` and `portfolio_projects:reader` to open the page, the roadmap and the timeline. With the planning alone, the page says which right is missing and shows nothing else.
- With `portfolio_reports:reader`, the roadmap names the people: the load of each person, the critical resource of each project, the person panel. Without it, the load is shown by team, even for a team of one.
- If you only read the projects you take part in, the roadmap shows the other projects as **Project you cannot read**: their dates and their load still count, but their name, reference and priority stay hidden. `portfolio_reports:reader` lifts that mask, since the reports already name every project.
- Move dates on the timeline with `portfolio_projects:contributor`.
- You need `portfolio_projects:member` to change a project's teamwork.
- Anyone who can open the roadmap can run a simulation. To validate it, you need both `portfolio_planning:admin` and `portfolio_projects:member`.

If you do not see Planning in the menu, ask your administrator to grant the required access.

---

## Planning views

Use the toggle at the top of the page:
- **Roadmap** (the default): the computed roadmap, its facts and its panels
- **Timeline**: manual date planning in the Gantt chart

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

Select a project and enter a date under **Test a deadline**. Check which projects finish late. You can try one deadline at a time. **Clear date** restores the project's deadline and keeps the other simulation settings.

Choose **Copy link** to reopen your assumptions with the same account. Restore any removed projects first. The link opens only if your access still allows it and the same week, version and calculation still apply.

Choose **Back to planned dates** to discard the simulation. To keep it, restore all removed projects, then choose **Validate** and confirm. This updates planned dates across the portfolio. The simulation becomes the current version of the roadmap. The next time you open it, the calculation uses the project order and the three settings from the simulation. Projects already underway keep their planned start unless it falls after the proposed end. A project with no calculated start keeps its dates. If it has a start but no calculated end, validation clears its planned end.

If the week, version or calculated dates have changed, run the simulation again and review the result before validating it.

You can ask Kad to simulate one change and prepare it for approval in the same message. You can also paste a personal link or reply directly to a simulation from Kad. In the conversation or the approval panel, choose **Open simulation** to check the order, settings and proposed dates in a new tab. If you reject the proposal, Kad saves no version and leaves project dates unchanged. A simulated request, a trial deadline or a removed project prevents validation. A change to a project deadline requires a separate approval.

### Simulating a request

Choose **Simulate a request** and search by name or reference. You can also use the roadmap icon on the request. You need read access to that request. Converted and rejected requests are excluded.

The request joins the plan at its priority score, with its leads, team and project dependencies. Each time estimate uses the midpoint of the range, or 1.5 times the threshold for an open range. For example, 10 to 20 days gives 15 days. The target delivery date lets you check the delivery week without changing priority.

In **Request effort**, check the IT and business days. If you can read portfolio reports, you can add or remove contributors and edit their percentages. The remaining share is distributed among the other contributors. **Split equally** clears the manual split. **Reset** restores the request values.

Choose **Add to simulation** even if a team is missing. When a team has days but nobody assigned, the other team's work can still be scheduled. The end date stays unknown. If nobody is assigned, the request appears under **To complete**. Business days only affect dates when the roadmap counts them.

Use **Adjust effort** to revise the simulation. The request stays unchanged. Choose **Remove request** before validating a plan. The simulation creates no project.

### The board

Projects are listed in rank order with their priority and the gap between the computed end and the planned end. Each bar shows the weeks of work, the weeks a project is delayed or paused (thin), the planned dates (a line under the bar) and the deadline (a diamond, filled when it is missed). Hatched bars mark a late project. Under the projects, the load band shows each team's load on its capacity per week, and each person's when you read the portfolio reports. Switch between **Weeks** and **Months** with the scale toggle.

**Deadline priority**. If a project would miss its deadline at its usual rank, the planner gives it priority for the time it needs. Its rank stays the same. If there is too little time available, the board shows the remaining delay.

### Reviewing saved versions

After the first validation, open **Versions** on the roadmap. Choose a version to see the saved order, settings and dates for projects you can still read. **Before first validation** shows the original planned dates. A blank date means that the version recorded no date for that project.

**Later finishes** compares saved finishes with the planned dates on project records today. Only projects with both dates are included. This filter changes the table only.

**Simulate from this version** reuses the full order and settings with current projects and availability. Review the new dates before validating. Kad can also list versions and identify projects whose planned finish has moved later since validation.

Ask Kad to try a deadline, move a project up the order, add a request or change a planning setting. For example, ask which projects would finish later with one project per person at a time. Kad compares two simulations for the same week. Open the personal link to review the result. The simulation saves no dates.

### Side panels

Click a project, a person or the **To complete** fact to open the properties panel on the right of the page, as on a record page. The board takes the remaining width and stays in use: click another row to explain it. Drag the panel's edge to widen it; the width is kept. Close the panel with its tab, its cross or **Escape**.

- **Why this date** (a project): rank, priority (**—** when the project has none), status, teamwork mode, start, first week of work and end; its critical resource, with the days left to do and their days per week; the weeks it was delayed or paused, and by which projects; the wait between the start and the first week of work; whether its deadline gives it priority; its deadline, held or missed (a project without a calculated end misses it), and what it lacks; its planned end, held or late by a number of weeks; the projects it waits for; and the load of each person on it. The project name links to the project. Without the portfolio reports, the critical resource is a team.
- **Person** (with the portfolio reports): availability in days per week, the projects the person works on with their days and the date their work on each ends, the week from which more than half of their availability is free again, and every project they are the critical resource of, the late ones marked **(late)**. The projects the person does not work on are dimmed on the board while they are selected. Without the portfolio reports, a team row only folds and unfolds.
- **To complete**: one line per kind of gap, with the projects or people concerned. A project without effort links to its **Effort** tab, a project without people named to its team, and an availability left at the default to the contributor (when you can open contributors). Beside a person without a contributor card, **Create** opens the contributors page with its add dialog on that person, for whoever may add contributors. Projects you cannot read appear as a count.

### Opening the roadmap from a project or a contributor

The roadmap icon in the header of a project or a contributor opens this page with that record selected and its panel open. When the project is not on the roadmap, the page says so, and why when it is on hold or not computed (without effort, for example).

### Teamwork { #teamwork }

With **Together**, contributors work on the project at the same time. With **Each on their own**, each contributor can start their share as soon as they have time.

### Export workload

With read access to Portfolio reports, choose **Export workload** beside the time scale. CSV gives you either contributors or teams. Excel includes both sheets and the settings. Each Monday heads a week. The percentage is planned days divided by available days. A blank percentage means there is no capacity. In a simulation, the export uses your current choices without saving them.

---

## Timeline mode

Use Timeline mode for direct planning edits.

### What you can do
- View projects, dependencies, and optional milestones
- Filter by one or more categories and statuses
- Choose time window: 1 month, 3 months, 6 months, or 1 year
- Move backward/forward in time or reset to **Today**
- Choose **Export as image** for a dated PNG of the entire selected period. It includes all filtered projects, their dependencies and any milestones you chose to show.
- Drag project bars to update planned start and end dates. This needs `portfolio_projects:contributor`. With `portfolio_projects:reader`, the bars stay in place and a double-click still opens the project.

### Display behavior
- The chart centers around today with about **25% past / 75% future** when reset to current period.
- Milestones are displayed but not draggable.
