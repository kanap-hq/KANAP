# Kadratis™ User Manual

Welcome to the Kadratis user manual. This documentation covers all features available to users of the Kadratis platform.

## Getting Started

Kadratis helps IT and finance teams manage their technology landscape, budgets, and operations. Use the navigation menu to explore the different modules.

Your browser remembers the last tab you clicked for each type of record: after **Relations** on an application, the next application you open from a list or a link in the app opens on **Relations**, and projects keep their own tab. A shared link, or a link in an email or an answer from Kad, opens on the tab it names, or on the main tab (**Overview** on most records), so everyone sees the same page.

If you want the shortest path to productivity, start with the Fast Track guides before diving into the full reference pages.

## First steps

Ten minutes per path, with the Fromage & Co example or with your own data:

- IT budget: [explore with the example](first-steps/budget-example.md), [start with my own data](first-steps/budget-own-data.md)
- IT landscape map: [explore with the example](first-steps/landscape-example.md), [start with my own data](first-steps/landscape-own-data.md)
- Portfolio: [explore with the example](first-steps/portfolio-example.md), [start with my own data](first-steps/portfolio-own-data.md)

## Fast Track Guides

- [Getting Started: Your First 10 Minutes in Kadratis](fast-track/getting-started.md): First-day onboarding, profile setup, dashboard, and core concepts
- [Portfolio Fast Track: From Request to Delivery](fast-track/index.md): Submit, analyze, score, convert, and deliver initiatives
- [IT Ops Fast Track: From Application to Server](fast-track/apps-and-assets.md): Document an app, its environments, and hosting assets
- [Task Types Fast Track: Run, Build & Tasks](fast-track/task-types.md): Understand the difference between incidents, problems, requests, projects, bugs, and tasks

## Modules

### Dashboard

- [Dashboard](my-dashboard.md): Personal overview with configurable tiles and the Budget section (click the Kadratis logo)

### Portfolio Management

- [Tasks](tasks.md): Track action items and follow-ups
- [Requests](portfolio-requests.md): Capture and evaluate incoming initiatives
- [Projects](portfolio-projects.md): Manage approved projects end-to-end
- [Planning](portfolio-planning.md): Compare project dates and workload
- [Contributors](portfolio-team-members.md): Track skills, teams, and capacity
- [Reporting](portfolio-reporting.md): Capacity and workload reporting
- [Settings](portfolio-settings.md): Configure criteria, teams, and scoring

### IT Landscape

**Applications**

- [Applications](applications.md): Document your application landscape
- [Utilities](utilities.md): List the common tools installed on your servers and watch their vulnerabilities
- [Interfaces](interfaces.md): Map data flows between applications
- [Interface Map](interface-map.md): Visualize interface relationships

**Infrastructure**

- [Assets](assets.md): Manage infrastructure inventory (servers, VMs, containers, cloud instances)
- [Inventory import](inventory-import.md): Bring in the software of your servers with its exact version, answer a few questions, then update Kadratis
- [Connections](connections.md): Track network and system connections
- [Connection Map](connection-map.md): Visualize connection topology
- [Administration zones](administration-view.md): See who administers what: zones, control points, domains and domain controllers

**Locations and technologies**

- [Locations](locations.md): Track datacenters and cloud regions
- [Technologies](technologies.md): Track the products your applications run on, their versions and their end of support

**Operations**

- [Incidents](incidents.md): Record incidents and what they affect
- [End of support](end-of-support.md): See what reaches its end of support and what it touches
- [Vulnerabilities](vulnerabilities.md): Review the published vulnerabilities of the software in use

**Settings**

- [IT Landscape Settings](it-ops-settings.md): Configure dropdown values and catalogs
- [Netbox synchronisation](netbox.md): Keep your assets in step with your Netbox inventory, reviewed on **Inventory import**

### Knowledge

- [Knowledge](knowledge.md): Create, govern, relate, review, and export working documentation

### Budget

- [Budget lines](budget-lines.md): Plan and track OPEX and CAPEX lines, their budgets and allocations
- [Contracts](contracts.md): Manage vendor contracts and renewals
- [Budget settings](budget-operations.md): Budget settings, freeze, copy, and reset operations
- [Currencies](currencies.md): Reporting and default currencies, FX rates
- [Freeze master data and copy yearly metrics](master-data-operations.md): Lock and roll forward company and department metrics
- [Reports](reports.md): Generate budget and chargeback reports
- [Budget data model](budget-data-model.md): Objects, identifiers and files of the budget, for a migration or a BI tool

### Master Data

**Organization**

- [Companies](companies.md): Manage company entities
- [Departments](departments.md): Organize by department structure
- [Cost centers](cost-centers.md): Say who owns each budget line

**External Parties**

- [Suppliers](suppliers.md): Manage vendor relationships
- [Contacts](contacts.md): Track people and stakeholders

**Finance**

- [Chart of Accounts](chart-of-accounts.md): Configure financial accounts
- [Working-day calendars](working-day-calendars.md): Working days of each month, from a country's public holidays or entered by hand, for lines priced per day
- [Analytics dimensions](analytics.md): Set up reporting dimensions

**Classification**

- [Business Processes](business-processes.md): Document business process hierarchy

### Kad

- [Kad](ai-assistant.md): Ask questions in plain language across your Kadratis data

### AI Agents

- [Overview](agents-overview.md): Supervise the agents that watch your service desk
- [Agent workspace](agents-workspace.md): Monitor, tune, and configure a single agent
- [Approvals](agents-approvals.md): Review and approve proposed ticket replies and updates
- [Activity](agents-activity.md): The audit timeline of everything agents did
- [Shared context](agents-shared-context.md): Reusable background guidance for your agents

### My account

- [My account](my-account.md): Your profile, your password, your notifications, the look of the app and your connected applications

### Administration

- [Administration](admin.md): Overview of the Administration menu, its pages and who opens them
- [Users](users.md): Create, invite, disable and import the people who use Kadratis, and give them roles
- [Roles](roles.md): Define what each role can do, and duplicate built-in roles
- [Data access](data-access.md): Limit a person to the budget and contracts of some companies or cost centers
- [Audit log](audit-log.md): Review data changes, sign-ins and exports with filters, detail view and CSV or Excel export
- [Billing](billing.md): Subscription, plan, invoicing information and invoices
- [Authentication](authentication.md): Single sign-on with Microsoft Entra ID or your own OpenID Connect server, and the daily directory sync
- [Branding](branding.md): Customize your tenant logo and light/dark primary colors
- [Sample data](sample-data.md): Explore Kadratis with a fictional company, then erase it and start clean
- [Record history](record-history.md): Who changed a record, what and when, from its History tab
- [AI models](ai-models.md): Register the AI models your organization uses, with their prices, and set the default
- [Kad Settings](ai-settings.md): Choose the model Kad uses, plus chat features, retention, and MCP keys
- [Usage & costs](ai-usage.md): AI usage and real costs across chat and agents, by agent and by model
- [Integrations](integrations.md): Connect GLPI for ticket import, for agents and for the software inventory
- [Scheduled Tasks](scheduled-tasks.md): Review and manage recurring background jobs
- [All settings](all-settings.md): Every settings page you can open, on one screen
- [Where each setting lives](settings-map.md): Every settings page by level, with its settings and the right needed to change them

### Deployment & Operations

- [On-Premise Deployment](on-premise/index.md): Installation with Docker Compose or Kubernetes, configuration, operations, SMTP/Resend email setup, and single sign-on with Microsoft Entra ID or OpenID Connect

---

**Need help?** Contact your system administrator or visit [kadratis.com](https://kadratis.com) for more information.
