---
title: "Kadratis 26.12.1: preparing the budget without surprises"
description: "Releases 26.11.10 and 26.12.1 keep refining budget management: every line is previewed before a bulk operation, quantity and price entry is checked per account, and the built-in reports get richer filters. And plenty more! A tour of what is new."
date: 2026-12-06
topic: release
features: [budget, ai]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: kadratis-26-12-1
---

December is the month when you get ready for the budget changeover: bring in the actuals, copy columns, check that every line is entered the right way. The two releases published since 26.11.9 make this work safer and easier:

- Budget operations show every line before writing.
- An account can require quantity and price entry, and the lines that depart from it are flagged.
- Budget reports and lists filter on several values at once.
- A bulk change asked of Kad can be previewed record by record before approval.
- Every settings page keeps the history of its changes.
- A new page gathers all the settings, and Kad can also guide you to them.

## See before you act on the budget

![Copy budget columns: the preview filtered on “To replace”, the sentence that sums up the effect and the totals per currency.](/screenshots/blog/budget-copy-preview-2026-12-06.png)

Copying the year's actuals into next year's budget touches hundreds of lines at once. Until now, the preview options were not very convenient.

**Now,** **Copy budget columns**, **Clear a budget column** and **Copy yearly metrics** show the preview as soon as the options are chosen. One sentence sums it up: how many amounts and allocations will be written into which column and year, how many will replace an existing amount, how many lines will not be copied.

**Filters that make checking easier**: **To copy**, **To replace**, **Not copied**, **In error** for the copy; **To clear** and **No amount** for the reset. The totals per currency, at the foot of the grid, follow the filter. The preview can be exported, to read it again with a clear head or to have it approved.

**A confirmation you can act on.** Before acting, the confirmation names the columns and the years, the number of lines concerned and the number of amounts replaced, and reminds you that the action cannot be undone.

See the [Budget settings](https://doc.kadratis.com/budget-operations/) page of the manual.

## Accounts entered as quantity and price

![The list of budget lines with the “To check” column shown, lines flagged “Quantity and price”.](/screenshots/blog/budget-lines-to-check-2026-12-06.png)

Some spending only makes sense as a quantity and a price: contractor days at a daily rate, licences at a unit price. A line entered as a yearly amount on such an account does not explain much; you can now check that it is entered correctly.

**The setting is on the account.** In the chart of accounts, **Quantity and price entry** says that the lines of this account are expected as a quantity and a price, with their units: people, days or pieces. Set on a consolidation account, it applies to the accounts under it, except those that have their own setting, and each account shows where its setting comes from.

**Gaps are flagged, nothing is refused.** A line with a column entered as a plain amount becomes "to check": an orange dot on the year and the column concerned, a **To check** column in the list of lines, a count in the **Data hygiene** tile of the dashboard. The same column also flags a line whose account is not in the chart of accounts of the paying company.

**On every path that writes.** Loading a budget file, bulk edits, copying columns and Kad's previews flag the lines that do not follow the rule, without blocking.

See the [Charts of accounts](https://doc.kadratis.com/chart-of-accounts/) and [Budget lines](https://doc.kadratis.com/budget-lines/) pages of the manual.

## Filter on several values

![A budget report filtered on two cost centers and one dimension value, the check box list open.](/screenshots/blog/report-multi-filter-2026-12-06.png)

A budget report showed one cost center, one kind of spend (run or build), one value per dimension. Comparing two departments took two reports.

**In budget reports.** The cost center, run or build and each analytics dimension now take several values. A ticked cost center includes its sub-centers. A line is kept when it matches one of the ticked values of each filter. The export spells out every ticked value in its parameters sheet.

**In lists and the portfolio.** Applications filter on their suppliers, their owners and data residency; tasks on their priority, phase, assignee and requestor. The roadmap, planning, contributors and the end of support report follow. The values offered stay those the person is allowed to see.

**One field everywhere.** Closed, it fits on one line with "+N"; open, it lists check boxes under a search. Links saved before this release still open.

See the [Reporting](https://doc.kadratis.com/reports/) page of the manual.

## Kad: a bulk change reviewed record by record

![In Kad, the card of an owner change on four applications, one box unticked and the count “3 kept of 4”.](/screenshots/blog/kad-bulk-card-2026-12-06.png)

Since 26.11.9, Kad changes a field on a whole selection of applications or budget lines. Its card gave a count and a sentence: you approved without seeing the records it touched.

**Now, the card lists every record.** "Make Nadia Lemaire the IT owner of the applications in the Analytics category": the card shows one row per record, with its reference, its name and the value before and after. Records that already have this value and those you may not change are counted apart.

**Leave out what you do not want to touch.** Unticking a record takes it out of the card, and the count follows: "3 kept of 4". Approval writes only the records kept. Afterwards, each row of the card says **Changed**, **Not changed** or **Left out**.

**Nothing unseen is written.** If the selection changed between the card and the approval, for instance because someone else edited a record, the approval is refused and nothing is written: you ask Kad for a new card.

Kad now reads and quotes list values by their names, as the screens do, and reads the portfolio contributors, as the MCP server does.

See [Changing records in bulk](https://doc.kadratis.com/ai-assistant/#changing-records-in-bulk) in the Kad page of the manual.

## The history of changes

![The Currencies page with the History panel open: the allowed currencies changed, by whom, when, before and after.](/screenshots/blog/settings-history-2026-12-06.png)

An exchange rate changed, a freeze lifted, a role widened: to find out who did it, you searched the whole audit log, open to administrators only.

**A History button on settings pages.** Most settings pages, for the organization, the modules and the installation, have a **History** button: who changed what, when, with the value before and after. On a page that holds a list, each entry names the row changed.

**A readable log.** Field names in your language, readable values, linked records by their reference and name. The detail of an export gives its search, sort and filters.

**People and roles have their history.** Identity, roles and data access of a person; name and rights of a role. It reads on screen, and through Kad and the MCP server for those who administer users with access to all data.

**Links show on both sides.** A link set or removed between two records appears in the history of each. The history of a budget line says what changed in its quantity and price lines, and a change made by Kad writes a single entry there, as the screen does.

See the [Audit log](https://doc.kadratis.com/audit-log/) and [Record history](https://doc.kadratis.com/record-history/) pages of the manual.

## Find a setting, and change it without a Save button

![The All settings page, a search for “API key” and the pages found, under My account and Administration, each with its menu path.](/screenshots/blog/all-settings-search-2026-12-06.png)

Settings live at several levels: the user's account, the menu of each module, the administration, the installation. Nothing said where to look.

**An All settings page.** Opened from your account menu, it lists every settings page you can open, grouped by My account, by module, Administration and Installation, each with its menu path. Its search finds a page by its name or by the name of its main settings.

**Kad knows where each setting lives.** "Where do we change the default currency?": Kad answers with the menu path and a link to the page, and says whether you can change it. Otherwise, it names the missing right and who can give it. MCP clients get the same lookup.

**Three words for three scopes.** Administration for the organization, Settings for a module, My account for the person: in menus, pages, Kad and the manual. Module names are shorter in the top menu.

**Settings save themselves.** Autosave now runs on every settings page. No more Save button. The page header says **Saved** or **Not saved** as you go.

**"My account" has a Security tab.** You change your password there without going through an e-mail, and your other devices are signed out within fifteen minutes. People with access to the MCP server create their own API keys under **Connected apps**.

See the [All settings](https://doc.kadratis.com/all-settings/) and [Where each setting lives](https://doc.kadratis.com/settings-map/) pages of the manual.

## Other improvements

- **An Organization right.** Branding, authentication and the audit log come under a right of their own, given to every Administrator role and to those that administered users. The shipped Budget Reader role still reads every line and every report, but no longer opens the budget settings.
- **Branding.** A workspace without a logo of its own shows the Kadratis logo, light or dark with the mode. **Use the workspace name** shows the name in place of any logo.
- **Integrations.** GLPI, PRTG and Netbox share the same connection card: a status, **Test** and **Save**, the last test with its date and answer.
- **Pickers.** Companies, departments and support contracts show their reference beside the name, and typing a reference in the picker finds the record.
- **First steps.** The step hint becomes a line under the top bar and no longer covers the page.
- **Entry.** A name written with two spaces, a tab or a non-breaking space between its words is recognized by imports, bulk changes and Kad. A task you assign to yourself no longer sends you an e-mail.

## For on-premise installations

Some installation settings move to the screen, under **Administration > Installation**, and apply without a restart. A value set in the configuration file still wins and shows locked.

- **Email**: an SMTP server or a Resend account, with a test message.
- **Security**: the session timeout, the lifetime of password and invitation links, the retention of sign-in events.
- **External feeds**: the vulnerability feeds and the technology catalog, on or off, and a test of the NVD key.
- **Configuration file**: read-only, the value each variable takes and where it comes from; secrets show only as set or not set.
- **Microsoft Entra ID**: the Microsoft application is set and tested on the Authentication page, and Microsoft sign-in turns on without a restart. A switch turns off the daily directory sync for a workspace.
- **Images**: the API image can run the migrations as a separate step, and `GET /health/ready` tells an orchestrator whether an instance may receive traffic. The web image runs without root rights. A compose installation changes nothing.

Recommended: rename `AI_SETTINGS_ENCRYPTION_SECRET` to `SETTINGS_ENCRYPTION_SECRET` (the former name still works) and compare your configuration file with `infra/.env.onprem.example`, which now lists every variable with its default. The manual gains a [configuration reference](https://doc.kadratis.com/on-premise/configuration-reference/).

## Upgrading

On the hosted service, there is nothing to do: you are already on 26.12.1.

If you host Kadratis and follow the stable branch, go straight to 26.12.1. No action is required, and migrations run at startup. First read the on-premise section of the release notes for [26.11.10](https://github.com/kanap-hq/KANAP/releases/tag/v26.11.10) and [26.12.1](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1). The procedure is in the [operations guide](https://doc.kadratis.com/on-premise/operations/#upgrade-procedure).

## Following new releases

- **On GitHub**: watch the repository and choose “Releases” to be notified of each version.
- **On the blog**: subscribe to the [RSS feed](/blog/rss.xml).
- **On the site**: the [changelog](/changelog) lists every release article.

[Technical details and full list of changes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.1)
