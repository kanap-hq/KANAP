---
title: "Kadratis 26.12.4: focus on interfaces"
description: "The interface record is completely redesigned: several sources and several destinations, one instance per environment or per site, jobs and field mapping. Applications are used by the whole group by default, and Kad simulates a roadmap then prepares its validation in the same request."
date: 2026-12-24
topic: release
features: [it-landscape, ai]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: kadratis-26-12-4
---

Release 26.12.4 is all about interfaces: their record is completely rebuilt, and a [dedicated article](/blog/documenting-your-interfaces-from-business-flow-to-field-mapping) covers it in detail. Three other changes to note:

- An application is used by the whole group or by the companies you choose. It is never left without a company.
- Kad simulates a roadmap and prepares its validation in the same request.
- Dates and the period review are easier to read.

## Interfaces: one record for the whole exchange

![The Flow tab of an interface: one source, three destinations, two through middleware and one direct.](/screenshots/blog/interface-flow-2026-12-24.png)

Until now, an interface linked one source application to one target application. An ERP sending the same data to three applications needed three records, each maintained separately.

**Several sources, several destinations.** An interface now describes the whole exchange, direct or through middleware. You can change the route of one destination and leave the others in place.

**Three tabs structure the record.** **Flow** draws who sends what, and to whom. **Instances** documents how it runs in each environment or on each site: deployments, jobs and network connections. **Data mapping** details the messages and their fields.

**One level or two, depending on your organization.** For a simple structure, flows are enough: who sends what, to whom, through which middleware. In a group where each company has its own deployments, instances add a second level, close to the servers and the jobs.

**The interface map follows these two levels.** The **Flow** view shows every exchange you have described, even without an instance. The **Instances** view shows the deployments actually used, environment by environment.

**A job is described only once.** It has its name, the place where it runs and its settings: trigger, format, addresses. Several interfaces can use it, and a change made in the job's window applies to all of them.

**An interface type.** This new optional field classifies your interfaces with your own list: eight types are offered to start with, including internal, customer, supplier and bank. The interface list and the interface map filter by type. The data category becomes optional.

**To go further**: do you need one interface or several, how do you share a job, how do you measure the impact of a change? Read [Documenting your interfaces, from business flow to field mapping](/blog/documenting-your-interfaces-from-business-flow-to-field-mapping).

## Applications: the whole group by default

An application could have no company at all. Its calculated number of users then stayed at 0, and its interfaces disappeared from the map as soon as you chose a company.

**A new application is used by the whole group**, including companies created later. To restrict it, untick the companies that do not use it: the others stay ticked. **All** and **None**, under the list, save you from ticking companies one by one.

**The last company can no longer be removed.** Choose another one, or **Whole group**. The same rule applies in the record, on import and with Kad.

See the [Applications](https://doc.kadratis.com/applications/) page of the manual.

## Kad: simulate and prepare the validation in one request

**The roadmap.** Ask Kad to limit everyone to one project at a time and to prepare the validation: it simulates the alternative and submits it to you in the same answer. **Open simulation** shows the ranking, settings and dates before you approve. If you decline, the project dates do not change.

**Contracts.** Give Kad a contract reference and a date: it prepares the renewal task, linked to the contract, and you approve it.

**Analytics dimensions.** When you ask which value to choose on a budget line, Kad also suggests the ones no line uses yet.

## Other improvements

- **Period review.** The portfolio report describes each change with the words used on screen and the names of the records, in its exports too.
- **Dates.** They are written the same way on every screen, for example “13 Oct 26”.
- **Project deadlines.** Hover over a deadline to see which end date it is compared with: the planned end on the project timeline, the calculated end on the roadmap.
- **Imports.** When a file contains the same column twice, the rejection message names it, in your language. When Kad prepares an import, it shows each changed value, before and after.
- **Connection map.** It opens on production, with a filter by environment. Click a connection: its whole path stands out, across the equipment it goes through.
- **End of support.** A version on extended support appears at the end of its standard support, with the end date of extended support.
- **Accessibility.** Screen readers announce field names in records, filters and dialogs.

## Upgrading

**Your interfaces are carried over.** Each environment already configured becomes an instance, with its network connections. The technical settings of each flow move into a job. Mapping rules are kept.

**Check applications without a company.** They move to **Whole group**, and their calculated number of users goes from 0 to that of the group. To review them before upgrading, choose **None** in the **Companies** filter of the application list.

**If you host Kadratis**, take a backup before upgrading: migrations run automatically at startup, and going back to the previous version requires a restore. Read the on-premise section of the [release notes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4), then follow the procedure in the [operations guide](https://doc.kadratis.com/on-premise/operations/#upgrade-procedure).

## Following new releases

- **On GitHub**: watch the repository and choose “Releases” to be notified of each version.
- **On the blog**: subscribe to the [RSS feed](/blog/rss.xml).
- **On the site**: the [changelog](/changelog) lists every release article.

[Technical details and full list of changes](https://github.com/kanap-hq/KANAP/releases/tag/v26.12.4)
