---
title: "Documenting your interfaces, from business flow to field mapping"
description: "Who sends what, to whom, through which job and on which servers: how to describe an interface in Kadratis, choose between one record and several, and easily work out the impact of a failure or a change."
date: 2026-12-24
topic: mapping
features: [it-landscape]
author: Friedrich
authorRole: Founder, CIO
draft: false
translationKey: documenting-interfaces
---

The job that distributes prices failed last night. Which applications are affected? The scheduler shows the job in error, but says nothing about the impact. The architecture diagram shows the applications, but not the jobs. That leaves the spreadsheet of flows, but is it up to date?

The same search starts again when an export format changes, when middleware is replaced or when a subsidiary leaves the group.

Kadratis brings this information together in the interface record. Let's follow an example: prices go from SAP to the online store and the CRM through middleware, and to the data warehouse directly.

## One level or two, depending on your organization

An interface is described on two levels, and the second is optional.

**Flows alone** are enough for a simple structure: who sends what, to whom, through which middleware. At this level, the map already draws all your exchanges, and you can document field mapping.

**Flows and instances** suit a group where each company or each site has its own deployments. The flow stays shared, and each instance matches what is really in place: its deployments, its jobs, the servers that run them and the network connections.

You choose interface by interface. An interface described by its flows alone can receive instances later, with nothing to redo.

## The flow: who sends what, to whom

![The Flow tab of the “Prices” interface: SAP as input, three outputs, two through middleware and one direct.](/screenshots/blog/interface-flow-2026-12-24.png)

**One drawing for the whole exchange.** The **Flow** tab shows SAP as input and three outputs. Click **+** beside **Inputs** or **Outputs** to add one. Hover over an output to spot the inputs that feed it, which helps when several sources cross in the middleware.

**Direct and middleware in the same interface.** The data warehouse may go through the middleware one day: open this destination, change its route, and the other two stay in place.

**The consequences are shown before you confirm.** When a change of route deletes configurations and their jobs, or affects mapping rules, a preview lists them, along with the network connections that will no longer have an interface.

## Instances: where the interface runs

![The Instances tab: two production instances, one per store, with their deployments.](/screenshots/blog/interface-instances-2026-12-24.png)

The flow says what is exchanged, at the functional level. An instance says how it works, technically speaking: in which environment, with which deployment, which jobs, which addresses. Each instance has its own drawing.

**An environment can have several instances.** This is typically the case when the same interface is technically deployed for several companies of the group. For example, when a company has two independent online stores. If a single job feeds them both, one instance with two destinations is enough. If each store has its own jobs, launched separately, create one interface instance per store.

**What is missing is visible.** **To complete** flags a part of the exchange that is not yet described in the instance. If QA does not feed the data warehouse, **Exclude from this instance** says so clearly. An orange warning flags a deployment outside the expected environment, for example a QA instance that reads production.

## Jobs and the network

![The window of the SAP_PRICES job: the two interfaces that use it, the place where it runs and its settings.](/screenshots/blog/interface-job-2026-12-24.png)

**Jobs have their place.** Enter the **Job name** and, in **Runs on**, the application or the server that runs it: the middleware, your scheduler, a server with a scheduled task. Several jobs can follow one another, in the order shown.

**Each job has its window**, opened by the arrow at the end of its name. It brings together its technical settings: role, trigger, format, authentication, addresses, monitoring URL. You also link the messages it handles there.

Back to the job in error: type its name in the search of the interface list. The “Prices” interface appears. In **Instances**, the drawing shows where this job comes in and which applications it feeds.

**From flow to network.** Attach each exchange to its network connection: Kadratis first suggests those of the servers involved. An orange broken link flags an active exchange without a connection. In the other direction, the record of a connection lists the interfaces that use it: check it before closing a port. This ties functional flows to technical flows, and makes the link in impact analyses.

## Field mapping, message by message

![The Data mapping tab: the “Price list” message, its Header and Line groups, and their rules.](/screenshots/blog/interface-mapping-2026-12-24.png)

A message represents one type of exchange: an order, a price, a production order... It has its own rules, and it can serve several destinations.

**A rule reads from left to right**, from the source field to the target field through the operation. It can read several fields, carry a condition, be limited to certain environments and keep sample values. The search finds a field in every group: `currency` shows the one in the header and the one on each line.

Together, the rules let you document precisely the data structures that pass through your interfaces and the mapping rules that apply to them.

**From flow to mapping in one click.** In **Flow**, an icon marks the exchanges that carry messages. Click it to open their mapping.

## One interface or several?

The question comes up with the second recipient. Owners, criticality and lifecycle are set for the whole interface: that is the first criterion.

| Your situation | In Kadratis |
| --- | --- |
| The same data, on several sites or for several companies | One interface, one instance per site |
| The same two applications, with different data depending on the company | One interface per company, restricted to that company |
| Several recipients, with the same owners and the same criticality | One interface, several destinations |
| Several recipients, each with its own owners, criticality or schedule | One interface per recipient |

**The same job can serve several interfaces.** If a single SAP extraction feeds ten interfaces, describe its job once. In the other interfaces, type its name in **Job name** and choose it from the list: it comes with its settings. A change made in the job's window applies to every interface named under its title. If you change its name from a flow, only the open interface gets its own job.

## Before a change: what is the impact?

![The interface map in Flow view: the whole path of the “Prices” interface stands out, with its messages and jobs in the panel.](/screenshots/blog/interface-map-flows-2026-12-24.png)

**The map follows both levels.** The **Flow** view shows every exchange you have described, even without an instance. The **Instances** view shows the deployments actually used. Click a link: the whole path of the interface stands out, with its messages and its jobs.

- **The format of an extraction changes.** Search for the name of its job in the interface list: all the interfaces that use it appear.
- **Middleware has to be replaced.** In the interface list, filter the **Middleware** column on that application: what remains is everything that goes through it. **Export** turns it into a working file.
- **Do any tests use production?** Choose **QA** in **Environment** and **At least one in Prod** in **Deployments**, on the list or in the **Instances** view of the map.
- **A subsidiary leaves the group.** Filter the interface map on that company: what remains is the exchanges that serve it, and the applications they connect.

**Or ask Kad.** “Which interface runs the Night orders job?”, “Which rules of INT-12 have a condition?” Kad, the AI agent, reads instances, jobs and mapping rules with your permissions. It can also prepare an instance, a change of route or a change to a job, which you approve before it is saved. Technical addresses and the monitoring URL are not sent to Kad.

## Where to start

1. Export two or three interfaces from the list: the resulting file, in CSV or Excel, serves as a template. Complete it with your spreadsheet of flows, then import it. Kadratis shows a report before loading. A file can contain up to 100 interfaces.
2. Start with the flows: the map shows them right away. If you need the second level, then describe the production instances of your most critical interfaces: deployments, jobs, network connections. QA and mapping can follow.
3. Search for the name of a job you know, and check that the answer is right.

Each screen is described in detail in the [Interfaces](https://doc.kadratis.com/interfaces/) and [Interface Map](https://doc.kadratis.com/interface-map/) pages of the manual. The other changes in this version are in the [26.12.4 article](/blog/kadratis-26-12-4). Kadratis is open source and free to try, [online](/trial/start) or on your own servers.
