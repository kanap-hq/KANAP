---
title: "Kadratis 26.12.2: packed with features"
description: "Release 26.12.2 delivers the first version of project costs, deeply integrating your portfolio with the IT budget. It also brings linked values for analytics dimensions to speed up entry, applications and interfaces deployed per company, and a Helm chart to make Kubernetes installations easier."
date: 2026-12-14
topic: release
features: [portfolio, budget, it-landscape, ai]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: kadratis-26-12-2
---

Kadratis tracked project workload in days and the budget in amounts, without linking the two. Release 26.12.2 brings them together in the cost of each project, along with other new features:

- A Costs tab on projects and requests: valued time, the share of linked budget lines, costs entered by hand, with a budget frozen at launch and a tracked variance.
- Analytics dimensions offer linked values: choosing a value fills the fields that depend on it.
- Applications, interfaces and deployments say which companies of the group they serve.
- On-premise installations gain a Helm chart for Kubernetes.

## Project costs linked directly to the IT budget

![The Costs tab of a project: the frozen budget, the actuals, the forecast landing and the variance, then the summary by contract type and by cost pool.](/screenshots/blog/project-costs-2026-12-13.png)

The cost of a project is usually built in Excel: the time spent, taken from the project management tool, multiplied by rates kept elsewhere, and supplier and purchase invoices tracked down in the ERP.

**Now, every project and every request has a Costs tab.** It gives the estimate, the actuals and the forecast landing, fiscal year by fiscal year, from three sources: the team's time valued at the daily cost of each person or of their contract type, the share of the budget lines linked to the project, and costs entered directly by hand. The project budget freezes when the project moves to **In progress**, and the variance with the forecast landing is broken down: a revised line, an added cost, the time of a team or a resource drifting.

**The IT budget and projects, in one shared repository.** This calculation is possible thanks to the integration of the Kadratis modules: the budget and the project portfolio share the same lines, the same people and the same contract types. A budget line linked to a project contributes its share, and revising it in the budget revises the project cost. A contractor paid from a line is counted only once, and their time can be valued at the day rate entered on their budget line. This is what sets Kadratis apart from tools where the project portfolio and the budget live separately.

**Who sees what.** A dedicated right, **Portfolio costs**, decides who sees the amounts and who sees each person's daily cost. Kad, the AI agent, and the MCP server read these costs with the rights of the signed-in user.

**A first version, with more to come.** This first implementation provides the essentials: the estimate, the actuals, the forecast landing, the frozen budget and the variance. It will be enriched in the coming releases.

See the [Projects](https://doc.kadratis.com/portfolio-projects/#costs) page of the manual.

## Analytics dimensions: linked values

![The page of a value of the IT service dimension, with its linked fields: the IT tower and run or build.](/screenshots/blog/linked-values-2026-12-13.png)

On a budget line, several fields often follow from one another: the “Email” IT service always belongs to the End user IT tower and to run. Yet every field had to be filled in on every line, and nothing checked that they were consistent.

**A dimension can configure linked fields.** In the Properties panel of a dimension, **Linked fields** says what its values fill in: **Run or build**, or another dimension. Each entry then updates the others: the Email service sets the IT tower “End user” and the type “Run”.

**Faster entry, fewer errors.** Choose the service on a budget line: the IT tower and run or build fill themselves in. Two fewer fields to fill in per line, and a single mapping kept in one place for the whole budget, instead of repeated entry that ends up diverging. Nothing is imposed: the fields remain editable, and on an existing line, changing a value offers **Update** or **Leave as is** when a field already filled in does not match. Bulk edits, the budget file and Kad follow the same rule.

**Gaps are visible and fixed in one go.** A line that departs from its linked values appears in the **To check** column, counts in the **Data hygiene** tile and carries a mark next to the field. **Align linked values** brings the selected lines back in line, with a line-by-line preview. Kad prepares the same alignment for your approval.

**All dimensions are equal.** The former default dimension becomes a dimension like the others: it can be renamed, deleted or disabled. As a consequence, a budget file exported before this release is refused: export a new one.

See [Linked fields](https://doc.kadratis.com/analytics/#linked-fields) in the Analytics dimensions page and [Linked values](https://doc.kadratis.com/budget-lines/#linked-values) in the Budget lines page of the manual.

## Multi-company groups: who uses what?

![The Deployments tab of an application with two production deployments, each with its companies and its servers.](/screenshots/blog/deployments-per-company-2026-12-13.png)

In a group, an application does not always serve every subsidiary, and it sometimes runs as several instances: one MES installation per company or per region, for example.

**The companies of an application.** In the properties of an application, choose the companies that use it, possibly their departments, or **Whole group**. The number of users can be derived from the headcount of these companies and departments. Companies are shown and filtered in the list of applications, and go through bulk edits, import and export.

**The companies of an interface** follow those of its source and target applications (“**Automatic**” mode), or are restricted to some of them. The list of interfaces has a **Companies** column and filter, and the interface map a **Company** filter.

**Several deployments in one environment.** Each application deployment has an optional name, for example “Europe” or “Lyon plant”, and lets you specify the companies it covers. A deployment without a company serves all those of the application. An interface binding connects deployments that serve a company of the interface, and an interface can be duplicated for a company. Servers show their **Companies served**.

**Removing a company without surprises.** Before removing a company from an application, Kadratis lists the interfaces, deployments and bindings linked to it. This is the first step towards a report that will show the complete map of one company in a group; the essential inventory when a subsidiary leaves the group, in one click.

Kad reads, filters and changes these companies and deployments, with your approval.

See the [Applications](https://doc.kadratis.com/applications/#deployments) and [Interfaces](https://doc.kadratis.com/interfaces/#companies-of-an-interface) pages of the manual.

## Other improvements

- **Business processes.** A project lists the processes it serves in its **Relations** tab, and a converted request passes its own on to it. The Relations tab of a process shows the applications of its sub-processes, and the requests and projects that concern it.
- **Numbers in your language.** Amounts, quantities and percentages follow the language of your profile on every screen and report: “650 000” in French, “650,000” in English. Budget chart axes group thousands, and their tooltips give the amount and the share.
- **Search by reference.** Typing the start of a reference (`CTR-1`, `COMP-`) finds records in the lists and pickers of companies, departments, suppliers, contacts, contracts, projects, requests, tasks and documents. The quick filter of a chart of accounts finds an account by the start of its number.
- **Contributors.** A contributor's page has a **History** tab.
- **Audit log.** Every link sent from a record with **Send link** leaves an entry: who, which record, how many recipients. Addresses and the message are not kept.
- **Dialogs.** In a dialog taller than the screen, the title and buttons stay visible, and only the content scrolls.
- **Refusals in your language.** A name or an address already taken, a faulty amount column in the budget file: refusals are translated.
- **Trial.** The trial workspace is created on clicking **Activate my workspace**: email security filters, which open links in advance, no longer use up the token.

## For on-premise installations

**Kadratis installs on Kubernetes.** A Helm chart, in `infra/helm/kadratis/`, installs the API and the web front end behind a single entry point. PostgreSQL, object storage and email stay yours. The manual gains an [Install on Kubernetes](https://doc.kadratis.com/on-premise/installation-kubernetes/) page, with the rollback order and measured sizing: two API processes for about fifty people working at the same time. Before each release, an acceptance run installs the chart, upgrades from the previous release and rolls back, on a test cluster.

- **Client address.** The web container passes the client's address on to the API: behind a single entry point, each client is counted and logged under its own address.
- **Startup.** An empty database no longer needs its extensions created in advance when the application role owns it, and a failed migration shows the PostgreSQL detail.
- **Time zone.** On a server outside UTC, monthly time totals, roadmap reservations and contract task due dates no longer slip back a day.
- **Cleanup.** `scripts/onprem/prune-images.sh` removes the images of previous releases.

## Upgrading

If you prepare your budget in a file exported before the upgrade, its `analytics:default` column is no longer recognized: rename it with the dimension's code, shown in its **Code** field (for example `analytics:cost_pool`), or export a new file to get it.

On the hosted service, you are already on 26.12.2. For your teams to see the Costs tab, give them the **Portfolio costs** right: only the Administrator role has it by default.

If you host Kadratis, make a backup before the upgrade: the migration deletes the old CAPEX tables, unused since the unified budget, and rolling back will mean restoring. Migrations run automatically at startup. Read the on-premise section of the [release notes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2), then follow the procedure in the [operations guide](https://doc.kadratis.com/on-premise/operations/#upgrade-procedure).

## Following new releases

- **On GitHub**: watch the repository and choose “Releases” to be notified of each version.
- **On the blog**: subscribe to the [RSS feed](/blog/rss.xml).
- **On the site**: the [changelog](/changelog) lists every release article.

[Technical details and full list of changes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.2)
