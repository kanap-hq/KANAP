# Fromage & Co Demo Tenant — Setup Guide

Fromage & Co is the Kadratis demo tenant: a European cheese group with four legal
entities, ~50 applications, spend/CAPEX budgets, a project portfolio, an IT
landscape with interfaces and connections, a Service Desk knowledge library,
and, where the mock ticketing connection exists, a demo AI agent working mock helpdesk tickets.

On a Kadratis cloud workspace you do not need the runner: an Administrator loads the same
set from **Admin** → **Sample data** and erases it from the same page.

Everything is created through the public API by a single idempotent runner:

```bash
node backend/fixtures/fromage-co/setup-tenant.mjs \
  --base-url https://fromage.dev.kanap.net \
  --email <your email> \
  --password '<admin password>' \
  --demo-password '<private value>'
```

`--email` and `--password` are the tenant administrator's (the trial sign-up's)
e-mail and password.

`--demo-password` is required. It is the password every imported demo user
gets. On any tenant reachable from outside your machine, use a private value
that is not written in this repository. Pass `--demo-password ''` to create the
users without a password.

The runner is safe to re-run: every step looks up existing records before
creating anything.

The demo users are on reserved `.example` domains (`fromage-co.example`,
`kaasmeester.example`, `formaggio-supremo.example`): the API never sends an
e-mail to such an address. Tenants loaded before this change hold the same
users on the old `.com`, `.nl` and `.it` domains, and are left as they are.
Re-running the runner on such a tenant would create every demo user a second
time under its new address: load the current dataset on a new tenant instead.
The same goes for a tenant that holds the project under its former name,
"E-invoicing 2026": the runner would create "E-invoicing" beside it.

The dataset is written in English and loads in French, German or Spanish too
(see "Languages" below); each company keeps a few local names (French, Dutch
and Italian budget lines, the French projects and requests, the local charts
of accounts) in every language. Tenants loaded before this
change hold French names for the cost centres, the dimensions and the budget
lines. Re-running the runner on such a tenant would add the English
departments, dimension values and budget lines next to the French ones: load
the current dataset on a new tenant instead.

The budget lines use the recommended analytics dimensions every new tenant
starts with, in the tenant's seed language, and the data set's own two
dimensions (business domain, budget reference) in that same language
(see "Analytics dimensions" below).
Tenants loaded before this change have a `Domain` dimension, a
`Cost type` dimension and the CAPEX dimensions PP&E type and investment type.
The runner leaves them as they are and puts the cost pool on a dimension of
its own: load the current dataset on a new tenant instead.

## What the runner does

1. **Tenant bootstrap** (if login fails): `POST /public/start-trial` →
   `POST /public/activate-trial` → sets the admin password. See
   "Tenant creation and CAPTCHA" below.
2. **Settings**: currencies (EUR reporting, USD allowed) and a USD rate for
   years N-1 through N+2 (fetched, or the documented manual rate of 0.9 EUR
   per USD when the sources cannot be reached; N+2 covers the renewing USD
   contract), IT Ops server kinds, operating systems, DNS domains, connection
   entities.
3. **Portfolio classification** (sources, categories, streams) and the
   **analytics dimensions**: the recommended ones the tenant lacks, then the
   data set's own two (see "Analytics dimensions" below).
4. **CSV imports** (01, 03→19 and 26→30): companies, charts of accounts, suppliers,
   departments, contacts, users, cost centres, analytics dimension values,
   working-day calendars, business processes, applications, contracts,
   spend, CAPEX, portfolio projects and requests, locations, assets, tasks.
   **Department headcounts**: the departments import has no headcount column.
   The runner writes those of `08b-department-headcounts.csv` for three years,
   whose sum is the headcount of the company.
   **Projects to come**: `16b-portfolio-projects-next.csv` holds six more
   projects. The runner imports it after the conversion of Cave Climate Digital
   Twin, so that project stays `PRJ-16` and these are `PRJ-17` to `PRJ-22`.
   Add a new project at the end of this file.
   The companies import is pinned to `--year` (default 2026, moved like the
   other dates) because year columns are relative to the import year.
   **Charts of accounts**: one local chart per company (France PCG,
   Netherlands RGS, Italy PDC, US GAAP). The runner sets the three chart
   roles: each local chart is the default chart of its country (proposed for
   new companies there); the IFRS chart the tenant is provisioned with is the
   default for other countries and the consolidation chart. Every local
   account maps to one of the 14 IFRS consolidation accounts, as in the
   built-in templates, and takes its consolidation name and description from
   it: the runner sets IFRS as the consolidation chart on every run, which
   resyncs those names. The runner warns when the tenant has no IFRS chart,
   or when a local account is outside the consolidation chart or has no
   consolidation account.
   On a tenant built by an earlier version of the fixture, the runner removes
   the old `IFRS Group Chart` and its accounts 6100 to 6400 from the local
   charts.
   **Budget data**: right after the spend and CAPEX imports, the runner writes
   the quantity × price lines of the external staffing items (`30-costed-lines.csv`,
   keyed by item name, resolved to versions) and imports the monthly amounts
   (`29-budget-rows.csv`: 2026 actuals for every item, all year, a
   forecast on some). 2027 is left empty on purpose: the
   budget demo initialises it by copying the 2026 landing. Re-running the
   runner restores the budget data, except on frozen columns: unfreeze them
   first (Budget administration → Freeze).
   **Contact suppliers**: the contacts import has no supplier column. Once the
   contracts and the budget lines exist, the runner gives each contact its
   supplier and contact type (`09b-contact-suppliers.csv`, keyed by first and
   last name) through `PATCH /contacts/:id` (with the contact's unchanged
   e-mail, which the update requires). The API links the contact to the
   supplier and adds it to that supplier's contracts and budget lines. A
   contact that already has a supplier is left as it is, so a supplier or type
   chosen by hand stays; the runner names those whose choice differs from the
   file. A supplier or contact the file names and the tenant lacks stops the
   runner.
   **Demand scores**: after the requests import, the runner fills the default
   criteria of the four demands, in the workspace language. On the demand list, Cave Climate
   Digital Twin scores 51, AI Cheese Grading scores 44, Automated Warehouse
   Inventory scores 38 and Smart Packaging Automation scores 26. A
   re-run writes the same choices and leaves the scores as they are. When
   the tenant's criteria differ from that default set, the runner
   leaves the scores as they are and continues.
   **Project scores**: every open project gets its choices on the same
   criteria (`PROJECT_SCORES` in `portfolio-story.mjs`), so the roadmap's
   starting order is always the same: started projects first, then
   the others, each by score. A project that holds them already is left as
   it is. The project converted from Cave Climate Digital Twin keeps its
   demand's score. The three done projects stay unscored: the API refuses to
   score a done or cancelled project.
5. **Demo user passwords**: all 19 imported users get the required
   `--demo-password` so you can log in as e.g.
   `thomas.berger@fromage-co.example` during a demo. Pass `--demo-password ''`
   to create them without a password.
6. **Relations**: Microsoft 365 suite members, application↔department links,
   app instances, interfaces + bindings, connections + equipment hops,
   interface↔connection links, contract↔spend links, spend↔application links,
   contract↔application links, portfolio teams and capacity, the skills of the
   contributors (`people-story.mjs`: twelve skills, three to five each), project
   phases and milestones (`project-timeline.mjs`) and team members, the people
   named on two requests, four dependencies between projects, project costs,
   the applications each project changes (`PROJECT_APPLICATIONS`),
   logged time (`logged-time.mjs`), two saved versions of the roadmap
   (`roadmap-versions.mjs`) and company allocations on selected
   spend/CAPEX versions. In the interface **Shop prices** (`IF-FROMAGE-014`),
   the Retail and Trade instances share one SAP extract into Talend. Each
   instance delivers prices to its own production deployment of La Boutique
   du Fromage, and a QA instance to the test shop. The runner imports this
   example through the interface file after loading the bindings of file 22.
   `interface-story.mjs` adds the five interfaces with partners
   (`IF-FROMAGE-015` to `019`), so each of the eight interface types has one:
   outgoing payments (two sources, SAP and SAP Concur), customer invoices,
   shipping notices (two destinations, the carrier and CheeseTrack),
   distributor orders and pay elements. Each has its environments, its jobs,
   its network connections and a message with a few rules; `IF-FROMAGE-001`,
   `004` and `014` have a message too. The connection links of file 25 follow
   a path the data can take: a flow between two cloud services has none.
   `network-plan.mjs` holds the network: one block of private addresses per
   site, eleven subnets, and the addresses of 46 assets, the same as those of
   the Netbox test inventory (`netbox/README.md`).
   The IT landscape also includes the
   `PAR-VSPHERE-CL01` and `PAR-SQL-CL01` clusters and their members. The
   Paris vSphere landscape has the `PAR-SAN-01` storage array, its three ESXi
   hosts `PAR-ESX-01`, `PAR-ESX-02` and `PAR-ESX-05`, and the cluster. The
   hosts depend on the array, and the cluster contains the VMs that move
   between them. `PAR-ESX-03` and `PAR-ESX-04` stay isolated with
   `PAR-ETL-01` and `PAR-ERP-QA-01` until the DC refresh. A Veeam connection
   backs up the cluster from `PAR-BKP-01`. The runner also sets the
   applications on their servers (on a cluster, the row is on the cluster and
   its members inherit it), technologies, business processes and incidents.
   The incidents come from `31-incidents.csv`, with their reviews. After them,
   the runner links the three corrective tasks of `19b-incident-tasks.csv`.
   A task names its incident as `INC-N`. The runner attaches it to the
   incident whose title is row N of `31-incidents.csv`, so the link follows
   the title, whatever number the tenant assigned. A title the register does
   not hold is reported, and the other tasks are still imported. The CSV file
   keeps `INC-N`: a load that resets the counters can still import the file
   as it is. `32-incident-journal.csv` writes the human timeline of the B2B
   portal, the SAP close and the LIMS, signed by the incident people and
   dated at the facts. Both files are idempotent: a re-run updates the tasks
   and skips the journal rows already there.
   On a tenant built by an earlier version of the fixture, the runner adds
   `PAR-ESX-05`, replaces the old notes of the cluster and the array, brings
   the VM links back to the cluster, removes double containers, replaces the
   rows of CheeseTrack, Sage X3 and VMware vSphere on the cluster members by
   one row on the cluster, turns `PAR-FW-01` and `PAR-FW-02` into plain
   firewalls, and removes the VMware vSphere installations older versions put
   on the cluster hosts: the vCenter carries that technology, the hosts keep
   ESXi.
   Last, `lifecycle-story.mjs` imports the software of three servers through
   the inventory file (`PAR-DB-01`, `PAR-WEB-01`, `PAR-BKP-01`: 20
   installations of 15 programs), answers four of the programs the rules leave
   open (PuTTY becomes a utility), leaves four to decide so the review page
   has some, and writes the rest on the records. The versions of Veeam,
   PostgreSQL, NGINX and .NET have known vulnerabilities: they show once the
   installation reads the vulnerability feed. It then ties a project to five
   ends of support: PostgreSQL 13, SQL Server 2017, `PAR-ESX-03`, `PAR-ESX-04`
   and Legacy HR System.
7. **Service Desk Docs**: a knowledge library with five published guides
   (VPN, SAP access, CaveGuard alerts, guest Wi-Fi, label printers). The
   documents are in `docs/*.md`.
8. **Demo AI agent**: `Fromage Service Desk Agent`, bound to the built-in
   mock ticketing provider, with a persona, a shared-context profile, and a
   scope targeting the `fromage-helpdesk` entity. The mock provider ships five
   fromage tickets whose answers live in the Service Desk Docs — the agent's
   knowledge search finds them during triage. The runner turns the assistant
   on and triggers one ingestion poll and one mock triage so the Activity and
   Approvals pages have content immediately (on the Kadratis included model, once
   it is confirmed: see "AI prerequisites").

Flags: `--skip-relations`, `--skip-agents`, `--org`, `--country`, `--year`,
`--shift-years`, `--today` (see "Dates and years"), `--language` (see "Languages"), `--activation-token` (see below), `--netbox-test-cases`,
`--accept-included-model` (see "AI prerequisites"),
`--contact-suppliers-only` (see "Linking the contacts to their suppliers").

The demo agent of step 8 is created only on a connection that is set up, and a
new workspace has no mock connection: the runner then says so, creates no agent,
turns the assistant on and goes on. A workspace that already has the agent keeps
it.

## Linking the contacts to their suppliers

Tenants loaded before `09b-contact-suppliers.csv` have their 16 demo contacts
without a supplier. To repair one without reloading anything else:

```bash
node backend/fixtures/fromage-co/setup-tenant.mjs \
  --base-url http://fromage.lvh.me \
  --email <admin email> \
  --password '<admin password>' \
  --contact-suppliers-only
```

It logs in (it never creates a tenant), links each contact that has no
supplier yet to its supplier with its contact type, then stops.
`--demo-password` is not needed. A second run changes nothing.

## Analytics dimensions

Every OPEX and CAPEX line is classified like a tenant on the recommended
model:

| Dimension | Code | Lines | Values |
|---|---|---|---|
| Cost pool | `default` | All | The 8 TBM cost pools: what the money pays for |
| IT tower | `it_tower` | All | The 11 TBM towers: the part of IT it serves |
| Business domain | `business_domain` | All | ERP, CRM, E-commerce, Retail, Supply chain, Traceability, HR, Data and analytics, Shared IT |
| Purpose | `purpose` | CAPEX, and OPEX project lines (`build`) | Replacement, Business growth, Security… |
| Priority | `priority` | CAPEX | Mandatory, High |
| Recurrence | `recurrence` | All | Recurring, One-off |
| Budget reference | `reference` | The lines of one program or order | REF-SAP-S4, REF-ECOM-CDC, REF-DATA, REF-SECU-ZT |

Cost pool, IT tower, purpose and priority are the tenant's own: the seed
creates them with the tenant, in its seed language. Recurrence is the optional
pack of the recommended dimensions: the runner adds it, and any recommended
dimension the tenant lacks, through `POST /analytics-axes/recommended` in the
tenant's seed language.

The budget files name the values of these dimensions in English, as an
English tenant's seed does. Before the import, the runner reads
`GET /analytics-axes/recommended`, which gives the tenant's value for each
English name, and writes that one: a French tenant gets "Matériel" for
"Hardware", and the import creates no English value next to it. A value that
is not in the seed stops the runner. When a recommended list lacks a value used
by the examples, the runner adds its English name through the dimension value
import before loading the budget. The budget file itself respects closed lists.

A tenant created before the recommended dimensions has three required CAPEX
dimensions (PP&E type, investment type, priority). The runner adds the cost pool
it lacks, and its investment type stands for the purpose, on CAPEX lines only.
The files carry no PP&E type: on such a tenant the runner fills it from the
cost pool, Hardware for hardware and Software for the rest.

Business domain and budget reference are the data set's own dimensions.
The runner creates them in the tenant's seed language, the same four
languages as the recommended dimensions (`fixture-dimensions.mjs`).
`27-analytics-values.csv` holds their values in English. On another
language the runner writes the translated names and descriptions, and
replaces the English names in the budget files before the import, as it
does for the recommended dimensions. The budget reference values keep
their codes (REF-SAP-S4 and the others) in every language, and their
descriptions are translated. The business domain says which part of the
business a line serves, the IT tower which part of IT: an SAP developer
is Application and ERP, the group WAN is Network and Shared IT.

The cost pool and the IT tower of each line come from the generator
(`tools/generate-budget.mjs`): a cost pool per kind of expense (licences and
SaaS are Software, staff augmentation and competence centres External labor,
managed services and cloud hosting Outside services, telecom Telecom,
hardware Hardware, consulting External labor, training and travel Other), an
IT tower and a business domain per domain, and the exceptions a line's name,
supplier or account calls for (`CLASSIFY_LINE`).

## Dates and years

The dataset is written for 2026 and loads in the year of the load: the runner
moves every date by the years between the two (one year in 2027).
`--shift-years N` sets another number of years; `--shift-years 0` loads the
dates as written. To run the loader again on a tenant loaded in an earlier
year, pass the number of years of that load: the default would move its
contracts and its budget to the current year.

What moves: each `YYYY-MM-DD` in a cell, each `year` value (files 28 to 30),
the metric columns of `01-companies.csv` and the companies import year, and the
year the relative `y_*` budget columns are read against. A 29 February moved to
a common year becomes the 28th. Years written inside a text (a note saying
"2026 actuals") do not move. The files on disk never change.

The actuals of the budget stop at the last month that is over on the day of the
load, and the year before is complete: each of its lines spent its landing. A
load in January shows no actuals for the current year, a load in September shows
January to August.

The portfolio is dated from the day of the load instead: the projects
(`16-portfolio-projects.csv`, `16b-portfolio-projects-next.csv`), the requests
(`17-portfolio-requests.csv`), every task of `19-tasks.csv`, the project phases
and milestones, and the project converted from Cave Climate Digital Twin move
by whole weeks, from the week of Monday 7 December 2026 to the week of the
load. The days of the week stay as written, so the roadmap tells the same story
whatever the day (dates of the anchor week):

- the contributors are busy at 80 to 90 % over the first three months, at 65 to
  80 % up to the ninth, then less from one quarter to the next until the
  sixteenth. Sophie Laurent and Marc Petit are the busiest; Catherine Blanc has
  no IT work before Digital Cheese Passport starts, in the fourth month;
- the planned dates are those of the version in force, so the board, that version
  and a simulation nobody changed say the same. Two ends were promised earlier and
  do not hold: E-invoicing (PRJ-15, three weeks, held by Sophie Laurent) and
  Endpoint Compliance Automation (PRJ-14, five weeks, held by Lucas Bernard);
- E-invoicing is due on 31 December and Workday Global Rollout on
  12 February. They miss it by two and five weeks, even served first;
- simulating AI Cheese Grading pushes PostgreSQL 13 Retirement nineteen weeks,
  Digital Cheese Passport fifteen weeks and three other projects two weeks past
  their planned ends;
- four projects start the week after the one they depend on. Branch Network
  Segmentation starts no earlier than 22 February (the `deadline` and `not_before` columns);
- Territory Planning Cockpit has its lead only, and Enora Le Floch the default
  availability: the roadmap signals both;
- two open tasks are late, the others are due over the coming year.

The loader sets no scheduling mode: every project takes the default, together
(`portfolio-story.mjs` holds the teams, contributor cards, scores and
dependencies; `src/portfolio/__tests__/sample-roadmap-scenario.spec.ts`
checks the story in January, June and December). `--today YYYY-MM-DD` (command
line only) loads the set as on that day, in its year; without it, the day of the run,
on the server's clock (UTC in the API container): near midnight on a Sunday or
Monday, a person in another time zone sees the roadmap a week before or after
the load. The story is drawn for the days right after the load: progress does
not move by itself, and the dates of the version in force leave no margin: a week
later every gap has grown by a week, and seventeen of the nineteen open projects
end a week or more after their planned end.

Past events stay in the past whatever the day of the load. The incidents
(`31-incidents.csv`, `32-incident-journal.csv`, `19b-incident-tasks.csv`) keep to
the last year whose 19 October, their last day, is past. The
logged time stops on the day before the load, or before the run when
`--today` is in the future.

## Logged time

`logged-time.mjs` gives the days each person spent on each project. They make
the progress of the project of its effort, and nobody goes over their part of
it: the days of a person never exceed the share the roadmap gives them. The
runner spreads them over the six months the capacity report reads (the month of
the load and the five before it): one entry of eight hours per day worked, none
on a weekend, a public holiday or a day of leave (two weeks a year in turns
outside the summer, three in summer, one between Christmas and New Year). A
month comes close to the availability of the person, so the **Historical**
capacity stays close to the **Theoretical** one. A re-run counts the entries a
person already has on a project and adds only what is missing.
The two projects that ended in 2025 (Legacy CRM Decommission and Connected cheese
maturation monitoring) have one entry a week inside their own dates (`pastWork`).
`__tests__/logged-time.test.mjs` checks these rules.

## Roadmap versions

The runner validates two versions of the roadmap when the workspace has none:
the first with three projects at a time for a person, the second, in force, with
two. The planned dates of the files are those the second version gives: after a
change of an effort, a team, a score or a dependency, take the new ones from
`src/portfolio/__tests__/sample-roadmap-scenario.spec.ts`, which compares them.
Validating a version writes its dates on the projects, so the runner then writes
the dates of the files again: that puts back the two promised ends, and nothing
else.

## Portfolio costs

The runner fills missing daily rates in EUR for the four standard
contract types. On Workday Global Rollout (PRJ-5), Jan Bakker and Luca
Ferrari have their own daily rates of 880 and 1,050. Workday takes their part
of the project from each contract: 48 days, 16 in the previous budget year and
32 in the current year (`WORKDAY_CONTRACTORS` in `portfolio-story.mjs`). The
shares total 42,240 on BL-111 and 50,400 on BL-112. Other
project years have a 0% share. The cost of each person's time reduces the
amount counted on their line, so each day counts once. Workday also includes
its HCM licence and a share of IT Staff Augmentation. Fromage-as-a-Service
(PRJ-3) uses another share, and AI Cheese Grading (REQ-1) includes 5% of
that line in its estimate.

Workday arrives in progress. The runner freezes its budget once, then adds
12,000 for payroll training. The logged time comes after the freeze.

Cave Climate Digital Twin (REQ-3) carries the CaveGuard line into PRJ-16
on conversion. Starting the project freezes the line and estimated time
together. The actuals include both project and task time.

## Languages

`--language fr` (or `de`, `es`; default `en`, any other value gives `en`)
loads the French, German or Spanish set. The API passes the tenant's seed
language (`KANAP_DEMO_LANGUAGE`), so a trial loads in the language of the
browser that activated it, and a load after a reset in the same language.

The English files are the source. `translations/fields.mjs` lists the columns
each file translates (titles, descriptions, notes, task labels, incidents, the names of
budget lines, projects, departments and contracts) and the documents of
`docs/`; everything else stays as written: codes, amounts, dates, e-mail
addresses, the names of companies, people, suppliers, applications and assets.
`translations/<language>.json` is the translation memory: each English text
(a cell, a Markdown block, a text of the runner) and its translation.
`tools/translate-dataset.mjs` builds `fr/`, `de/` and `es/` from both; the
runner reads a file there when its language has one. The runner's own texts
(classification, locations, phases, teams, the asset types the set adds, the
agent, the Service Desk Docs titles) and every English name it looks up go
through `t('…')`, the same memory, so a name it looks up is the name the set
holds.

After a change to an English file (`tools/generate-budget.mjs` included), to
a `t('…')` text or to `fields.mjs`:

```bash
node backend/fixtures/fromage-co/tools/translate-dataset.mjs --missing /tmp/fromage-missing
```

It writes each complete language and lists the texts a memory lacks, in
`/tmp/fromage-missing/<language>.json` (English text, empty translation).
Translate them with the glossary (`frontend/src/locales/glossary.json`), add
them to the memory, and run the command again. Commit the memories and the
sets. `fixture-translations.spec.ts` (backend suite) fails while a set is not
what the command would write.

## Server mode

The API runs the runner itself to load the demo data on a tenant that was just
activated: `node backend/fixtures/fromage-co/setup-tenant.mjs --server-mode`,
with no other argument. Its inputs come from the environment only:

| Variable | Value |
|---|---|
| `KANAP_DEMO_API_URL` | The API root, e.g. `http://127.0.0.1:8080` (no `/api` prefix) |
| `KANAP_DEMO_HOST` | The tenant's host name, sent as `Host` (the API resolves the tenant from it) |
| `KANAP_DEMO_TOKEN` | An access token of the tenant administrator |
| `KANAP_DEMO_STARTING_COMPANY` | The company the activation created, removed once the dataset's companies exist |
| `KANAP_DEMO_YEAR` | The year the dataset is moved to (the shift is this year minus 2026) |
| `KANAP_DEMO_LANGUAGE` | The language of the dataset: `en`, `fr`, `de` or `es` (anything else loads `en`) |

In this mode the runner does not create the tenant, log in, set passwords
(the demo users have none and get no invitation), create the demo AI agent or
the Netbox test cases, or set the asset hardware info. Each step starts with
one `KANAP_DEMO_STEP <name>` line on stdout; everything else goes to stderr.
The runner exits with a non-zero code when a step fails or warns: a partial
load is a failure. The token is never printed.

## Environments

| Environment | Base URL | Notes |
|---|---|---|
| Local | `http://fromage.lvh.me` | Local stack. The default of `--base-url` |
| Dev | `https://fromage.dev.kanap.net` | Local stack behind the Cloudflare tunnel |
| QA | `https://fromage.qa.kanap.net` | |
| Prod | `https://demo.kanap.net` | Prospect demos: slug `demo`, private `--demo-password`, marked internal |

The runner auto-detects whether the API is served under `/api` (nginx-proxied
environments) or at the root.

## Tenant creation

Trial signup is the only tenant-creation path, and CAPTCHA is enforced on all
environments, so create the tenant **exactly like a customer would** — no
tokens, no scripting:

1. On the marketing site, start a trial with the environment's slug
   (`fromage` on dev and QA, `demo` on prod), the organisation name
   `Fromage & Co` and your own email. The runner removes the company the
   trial creates under that name; with another name, pass it with `--org`.
   On dev and QA all outbound mail is redirected to the `EMAIL_OVERRIDE`
   address; prod sends mail for real.
2. Click the activation link in the email and set your password on the
   activation page — the tenant now exists and you are its Administrator.
3. Run the runner with that email and password. It logs in and does
   everything else.

The runner only needs its bootstrap mode (`--activation-token`) for headless
setups: pass it the activation **link** (or bare token) from the email
instead of clicking it, and it will activate the tenant and set the password
itself.

If the tenant already exists (re-running after a previous setup), the runner
just logs in and updates everything in place.

## Recreating from scratch

To wipe and rebuild (e.g. on QA):

1. Log in to platform-admin (`https://platform-admin.<env>.kanap.net`) as a
   platform administrator.
2. Delete the tenant (requires typing the slug to confirm). This purges all
   tenant data, frees the slug and clears the trial signup.
3. Follow "Tenant creation" above, then run the runner.
4. On prod, mark the tenant internal in the platform console (Tenants →
   the tenant → **Mark as internal tenant**). A trial tenant expires after 14 days:
   it freezes and every AI feature stops.

## AI prerequisites

Cloud installs (dev/QA/prod) use the platform's built-in LLM, the Kadratis
included model. A tenant administrator confirms its provider and processing
location before the tenant's data reaches it. Pass `--accept-included-model`
to confirm it as the account of `--email`: the runner reads the provider the
API shows (`GET /ai/settings`) and confirms it in the request that turns the
assistant on. Without the flag, the runner says so, leaves the assistant off
and skips the demo ingestion poll and mock triage; confirm the included model
in Admin > Plaid, then trigger them from the agent cockpit. The platform
console must show a provider name and a processing location first (Platform AI
page), or the included model is unavailable.

On-premise installs must configure an LLM endpoint in the AI settings before
the demo agent can triage tickets; everything else in the fixture works
without AI.

## Known traps

- **The tenant AI surface is off by default.** Agent triage fails with "AI chat is disabled for this tenant" until `PATCH /ai/settings` receives `{ "chat_enabled": true }`. The runner does this when it sets up the demo agent, once the Kadratis included model is confirmed (`--accept-included-model`, see "AI prerequisites"). If you skip the agent step (`--skip-agents`) or build the agent by hand, enable it yourself.
- **Users get a password only at creation.** `POST /users` is the one endpoint that accepts an initial password. `PATCH /users/:id` refuses a password (`PASSWORD_UPDATE_NOT_ALLOWED`), so a re-run cannot reset the password of a user that already exists. Use the password reset flow, or delete the user and run the runner again.
- **The seeded admin password is never updated.** With `SEED_ADMIN=true`, the backend creates the admin user from `ADMIN_EMAIL` and `ADMIN_PASSWORD` only when that user does not exist. Changing `ADMIN_PASSWORD` later has no effect on the existing account. If a platform-admin login stops working after an environment change, the stored password is the one from the first boot.

## Demo logins

| Who | Email | Role |
|---|---|---|
| Tenant owner | the `--email` you passed | Administrator |
| Thomas Berger (CIO) | `thomas.berger@fromage-co.example` | Administrator |
| Sophie Laurent | `sophie.laurent@fromage-co.example` | IT Landscape Administrator |
| Maria Casanova (controller) | `maria.casanova@fromage-co.example` | Budget Administrator |
| Nadia Lemaire (shops and e-commerce operations) | `nadia.lemaire@fromage-co.example` | Budget Member |

All demo users share the `--demo-password` value. It is required and has no
default: on any tenant reachable from outside your machine, pass a private
value. The runner sets it only when it creates a user, so choose it before the
first run.

## Files

- `setup-tenant.mjs`: the runner (Node ≥ 20, no dependencies). It reads the
  files through `backend/scripts/lib/fixture-csv.mjs` (year shift), calls the
  API through `backend/scripts/lib/http-client.mjs`, and walks long lists
  through `backend/scripts/lib/list-all-pages.mjs`.
- `01-…25-*.csv` — the dataset (semicolon-separated, UTF-8), with
  `09b-contact-suppliers.csv` for the supplier and type of each contact.
- `26-…30-*.csv` — the budget dataset: cost centres, dimension values,
  calendars, costed lines and monthly rows. `14-spend-items.csv` and
  `15-capex-items.csv` are generated too. Regenerate all of them with
  `node backend/fixtures/fromage-co/tools/generate-budget.mjs` (deterministic; edit the
  script, not the files). The IT division has three divisions and twelve cost
  centres over the four legal entities; about 40 % of the OPEX is external
  staffing priced per working day.
- `portfolio-story.mjs`, `people-story.mjs`, `project-timeline.mjs`,
  `logged-time.mjs`, `roadmap-versions.mjs`, `sample-story.mjs`,
  `demand-scores.mjs`: what the files cannot hold of the portfolio, written by
  the runner through the API.
- `docs/*.md` — the Service Desk Docs contents.
- `translations/` — what each language translates (`fields.mjs`), the
  translation memories (`fr.json`, `de.json`, `es.json`) and the translation
  functions; `fr/`, `de/`, `es/` — the generated sets. Regenerate them with
  `node backend/fixtures/fromage-co/tools/translate-dataset.mjs` (see "Languages").
- The fromage mock helpdesk tickets live in the backend's mock ticketing
  provider (`backend/src/ai/control-plane/providers/mocks/mock-ticketing.provider.ts`,
  entity `fromage-helpdesk`) so they are available in every environment
  without seeding.
