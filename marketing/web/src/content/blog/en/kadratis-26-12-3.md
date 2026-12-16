---
title: "Kadratis 26.12.3: simulate and validate a roadmap update"
description: "The project portfolio planner shows which projects are likely to finish late, and why. Reprioritize, change a deadline, add a request, and validate the new dates in one click. Project costs now also compare the funded, planned and logged days of each contractor."
date: 2026-12-15
topic: release
features: [portfolio, ai, it-landscape]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: kadratis-26-12-3
---

A roadmap is often built in a spreadsheet: dates set project by project, workload estimated separately. When a project slips, it is hard to say why, and when priorities change, it is even harder to recalculate everything. Kadratis makes your life easier:

- The roadmap shows which projects are likely to finish late and who the key resources are.
- The simulation tries other priorities, adds a new request or a deadline, and changes nothing until you validate.

Project costs now also compare, for each contractor, the funded, planned and logged days.

## Which projects will finish late, and why

![The portfolio roadmap: the four indicators at the top, and the “Why this date” panel open on a project seven weeks late.](/screenshots/blog/roadmap-why-this-date-2026-12-15.png)

A roadmap is often decided on static data, on assumptions that are hard to keep fully and permanently inventoried. And even if you build it once, very rigorously, two months later everything has to be redone: new priorities, more or fewer resources, the inevitable surprises... The planner built into Kadratis makes it easier to build and update a realistic roadmap, based on the availability of your contributors and the work left on each project.

**The planner opens directly on the roadmap.** Kadratis calculates the dates of each project from its rank, its workload, its dependencies and the availability of each person. Four indicators sum up the result: **Late projects**, **Critical resources** (the people whose workload sets the end of the late projects), **Roadmap end** and **To complete**.

**Every date is explained.** Click a project: the **Why this date** panel gives its critical resource and the days it has left, the weeks when the project was delayed or paused and by which projects, the projects it depends on and its deadline, met or missed. Click a person: their projects, their days on each and the week when they become available again are displayed.

**New constraints on projects.** A project can have a **Deadline** and an earliest start date (**Not before**). Its **Teamwork** field says how it is run: **Together**, when contributors need to move forward at the same time, or **Each on their own**, when each person can work on their share as soon as they are available. A project at risk of missing its deadline gets time first, without changing rank.

**Missing data is listed.** **To complete** lists projects with no workload or no named person, and availabilities left at their default value. Each line leads to the record to fix.

See the [Portfolio Planning](https://doc.kadratis.com/portfolio-planning/) page of the manual.

## Simulate before you validate

![A simulation: without PRJ-15, the roadmap ends a month earlier and PRJ-14 is only four weeks late.](/screenshots/blog/roadmap-simulation-2026-12-15.png)

**Work on your roadmap without changing anything.** Choose **Simulation**: drag a project to change its rank, remove one, change the number of simultaneous projects per person or test a deadline. Dates are recalculated with every change. The summary shows how many projects finish earlier, later or in the same week, and how many deadlines the plan meets. **Compare** measures the effect of a setting on the roadmap end, the average project duration and the deadlines met.

**Simulate a request before accepting it.** A business unit asks for a new project: **Simulate a request** places it in the roadmap according to its score, with its workload and its team, even an incomplete one. You see which projects move back before you answer. The simulation creates no project.

**Validating saves a version.** **Copy link** keeps the simulation so you can pick it up later. **Validate** updates the planned dates of the projects and saves a version of the roadmap. **Versions** finds each validated plan, **Later finishes** shows the projects whose end has moved back since, and a new simulation can start from an earlier version.

**Follow-up over time.** The **Period review** report groups date changes by roadmap validation. For completed projects, **Flow and age** compares the closing day with the end planned at launch. A project's timeline flags phases and milestones that fall outside its planned dates.

**Kad and the MCP server know the roadmap.** Ask Kad why a project ends in March, or which projects would finish later with only one project at a time per person. It explains the dates, simulates an alternative and proposes the validation for your approval: **Open simulation** shows the exact ranking, settings and dates before you approve.

**Who sees, who validates.**

- Opening the roadmap and simulating require read access to **Portfolio planning** and to **Projects**.
- Read access to **Portfolio reports** shows each person's workload. Without this right, workload is shown by team.
- Validating requires **Portfolio planning** at administrator level and **Projects** at member level. On an on-premise installation, review your custom roles accordingly.

## Project costs: funded, planned and logged days

![A contractor paid from line BL-111 on the Workday project: budgeted, planned and logged days per fiscal year, and the amounts in detail.](/screenshots/blog/project-funded-days-2026-12-15.png)

Release 26.12.2 delivered the **Costs** tab of projects, as a first version. Release 26.12.3 adds a question every project manager working with contractors asks: will the days we bought be enough?

**Funded days against the workload.** In the **Costs** tab, open the budget line that pays a contractor. For each fiscal year, two gaps compare the planned days and the logged days with the days budgeted for this project. The **Amounts** section shows what the line adds to the project cost once the person's time is counted.

**Correct one side or the other.** **Adjust effort** aligns the person's workload with the funded days, and the roadmap takes it into account at the next calculation. **Adjust budget** changes the project's share of the line for one fiscal year. Each adjustment is shown before you confirm. The contract, the other projects and the logged time stay unchanged.

**Gaps show up before the budget is frozen.** A missing daily cost or assignment is flagged before the project budget is frozen. Kad states which daily rate applied each year and where it came from.

See [Compare funded days with planned effort](https://doc.kadratis.com/portfolio-projects/#compare-funded-days-with-planned-effort) in the Projects page of the manual.

## Other improvements

- **Interfaces.** The list filters by middleware, pattern and format across all legs of an interface, and **No middleware** finds direct interfaces. The map refits with each filter, filters by company and labels links by interface code, reference or name. The applications export offers a copy of their companies and deployments, for reading in a spreadsheet.
- **Sample data.** It now illustrates planning constraints, contractor funding and project budgets: a [trial workspace](/trial/start) shows the roadmap from day one.

## Following new releases

- **On GitHub**: watch the repository and choose “Releases” to be notified of each version.
- **On the blog**: subscribe to the [RSS feed](/blog/rss.xml).
- **On the site**: the [changelog](/changelog) lists every release article.

[Technical details and full list of changes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.3)
