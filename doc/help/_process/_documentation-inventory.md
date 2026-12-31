# User Manual Documentation Inventory

_Generated: 2026-10-28_

This document tracks documentation coverage for the Kadratis user manual.

## Summary

| Category | Total Pages | Documented | Gap |
|----------|-------------|------------|-----|
| Home | 1 | 1 | 0 |
| Budget Management | 7 | 7 | 0 |
| IT Landscape | 16 | 16 | 0 |
| Knowledge | 1 | 1 | 0 |
| Master Data | 8 | 8 | 0 |
| Admin & Settings | 22 | 22 | 0 |
| Kad | 1 | 1 | 0 |
| AI Agents | 5 | 5 | 0 |
| Reports | 9 | 9 | 0 |
| Portfolio | 10 | 10 | 0 |
| **TOTAL** | **76** | **76** | **0** |

_Note: Supplemental Fast Track guides are excluded from these route-based counts. All tenant-facing routes have a manual. The classic product (through the 2026-05-10 sweep) is available in en/fr/de/es; the AI Agents section (added 2026-07-05) is also available in en/fr/de/es. The two AI model registry pages (added 2026-08-10) are available in en/fr/de/es._

---

## Recent Updates

| Date | Doc File | Changes |
|------|----------|---------|
| 2026-12-30 | `index.md`, `fast-track/getting-started.md`, `inventory-import.md`, `administration-view.md`, `end-of-support.md`, `vulnerabilities.md`, `mkdocs.yml` (en, fr, de, es) | IT landscape menu by layer: **Applications**, **Infrastructure** (Locations first, Technologies joins it), **Security and risks** (Vulnerabilities, End of support, Administration zones, Incidents), then Inventory import and Settings at the bottom. The groups **Locations and technologies** and **Operations** are gone. |
| 2026-12-28 | `utilities.md` (new), `applications.md`, `technologies.md`, `vulnerabilities.md`, `inventory-import.md`, `it-ops-settings.md`, `assets.md`, `end-of-support.md` and the pages that name them (en, fr, de, es) | New page **Utilities**: the three types and how to choose, the list, the record, alerts, changing the type, no longer recording them. Tracked software of an application, **Software** and **Type** columns of the vulnerabilities, type proposed by the import, two new settings. |
| 2026-12-28 | `inventory-import.md`, `netbox.md` (en/fr/de/es) | Inventory import on one screen, the same for a file, GLPI and Netbox: a file is read as soon as it is given, **Your input** holds the questions (differences included), **What will change** the rest, and **Update Kadratis** writes. Anchor `#decide` renamed `#your-input`, `#new-application` removed. |
| 2026-12-26 | `inventory-import.md` (new), `netbox.md`, `it-ops-settings.md`, `ai-settings.md` (en, fr, de, es) | Explain the inventory import: load a file, decide, apply, next imports. The Netbox review moves to that page, the settings keep the matches. |
| 2026-12-25 | `on-premise/sso-openid-connect.md` (new), `authentication.md`, `users.md`, `audit-log.md`, `on-premise/configuration.md` and the pages that name single sign-on (en, fr, de, es) | New guide **OpenID Connect single sign-on**: Keycloak client, settings, test, activation, accounts, messages. The Authentication page exists in every workspace and holds one provider at a time. |
| 2026-12-13 | `portfolio-planning.md`, `portfolio-requests.md` (en, fr, de, es) | Explain how to simulate a request, adjust its effort and check the delivery week before conversion. |
| 2026-12-13 | `portfolio-planning.md` (en, fr, de, es) | Explain how to explore a plan, compare settings, restore removed projects and validate a roadmap, including who can update dates and which dates change. |
| 2026-12-13 | `portfolio-planning.md`, `portfolio-projects.md`, getting started and indexes (en, fr, de, es) | Document weekly workload exports from the roadmap and retire the former generator. |
| 2026-12-12 | `portfolio-planning.md`, `portfolio-team-members.md`, `portfolio-projects.md` (en) | Planning opens on the **Roadmap**: the three views (Roadmap, Timeline, Previous generator) in the page address, the rights (planning and projects in read to open; portfolio reports to name the people and to lift the mask on projects), the four facts, the settings and version read only, the board, the three side panels (why this date, person, to complete) and the record pages' roadmap icon. The former generator is the **Previous generator**. Contributors: the availability in days per week beside the days per month, and the roadmap icon. Projects: the roadmap icon in the header. `doc-update-map.tsv` maps `roadmap-board/**`. |
| 2026-12-06 | `on-premise/installation.md`, `installation-example.md`, `configuration.md`, `operations.md` (en/fr/de/es) | One API instance by design, on Compose as on Kubernetes. The Compose-only upgrade, rollback and migration passages say so and point to the Kubernetes page; the stop delay reads 30 s with Compose, 35 s with the chart. No promise of a later version (CORS warnings). The nginx examples set `Strict-Transport-Security` (one year) and hide the API's copy. Local backup: `/var/backups/kanap` belongs to root, `postgres` writes its dumps in `db/` only, with the change for a server prepared before. Restore: the `kanap_data_limited` check before step 1 and what a restore without the role prints and leaves (measured). Older images removed with `scripts/onprem/prune-images.sh`. |
| 2026-12-06 | `on-premise/installation-kubernetes.md` (new, en/fr/de/es), `on-premise/index.md`, `index.md` | New page **Installation on Kubernetes**: the Helm chart of `infra/helm/kadratis` (one API instance, load set with `API_WORKERS`; the web container relays `/api`; one ingress), prerequisites, minimal values with `existingSecret`, installation, the `migrate` container of the API pod, upgrade, rollback as the acceptance run plays it (`helm rollback`, API scaled to zero, database restored, API back), backup and restore, probes and the 35 s stop, troubleshooting. No sizing section. Wired mkdocs nav (fr/de/es labels), `on-premise/index.md`, `index.md`, `doc-update-map.tsv` (`infra/helm/**`, `scripts/onprem/kube-recette.sh`); no `docUrls.ts` entry (no screen of its own). |
| 2026-12-05 | _Short module names (en/fr/de/es)_ | A module has one short name wherever it is named: **Budget** (fr Budget, de Budget, es Presupuesto, formerly Budget management), **Knowledge** (fr Connaissances, de Wissen, es Conocimiento), **IT landscape** (fr Cartographie, formerly Cartographie SI), **Master data** (fr Référentiel). The IT landscape group holding Locations and Technologies is **Locations and technologies** (formerly Reference data). Menu paths, page titles, nav labels and their translations, shipped role names and tab names follow. The common noun stays in sentences (the knowledge base, reference data). The home page section anchor is `#budget-section` (formerly `#budget-management-section`). |
| 2026-12-04 | `on-premise/configuration-reference.md` (new, generated, en/fr/de/es), `settings-map.md` (new, generated, en/fr/de/es), `index.md`, `on-premise/index.md`, `all-settings.md`, `on-premise/configuration.md`, `on-premise/configuration-file.md` (en/fr/de/es) | Two pages written by `npm run env:generate` in `backend/`: **Configuration reference** (every variable of the example `.env`, one table per section, with its description, default, when a change applies and the page that also sets it; secrets marked, no value; former names last) and **Where each setting lives** (the settings pages of the registry mirror by scope: My account, Modules, Administration, Installation, with the menu path, the settings, the right needed to change them and the manual page; platform pages left out). The spec `env-registry.spec.ts` fails when either differs from its source. Wired mkdocs nav (fr/de/es labels), `index.md`, `on-premise/index.md`, `doc-update-map.tsv`; no `docUrls.ts` entry (no screen of their own). `all-settings.md` links to the settings map; `configuration.md` and `configuration-file.md` link to the reference. |
| 2026-12-01 | `on-premise/configuration-file.md` (new, en/fr/de/es), `on-premise/configuration.md` (en/fr/de/es) | New page **Configuration file** (`/admin/installation/configuration-file`, Installation section of the Administration menu, read only): the variables of the installation by subject, where each value comes from (the file, the screen, the default), the value when it is not secret, the link to the page that sets it; secrets and addresses with credentials say only **Set** or **Not set**; what the page leaves out. `configuration.md` points to it, outside the generated block. Wired mkdocs nav (fr/de/es labels from the menu), `docUrls.ts`, the settings page registry, `doc-update-map.tsv`. |
| 2026-12-01 | `external-feeds.md` (new), `vulnerabilities.md`, `technologies.md`, `scheduled-tasks.md`, `on-premise/configuration.md` (en/fr/de/es) | New page **External feeds** (`/admin/installation/feeds`, Installation section of the Administration menu): the vulnerabilities, CVE.org list and technology catalog switches, saved at once with no restart, their defaults, the first reading started on switch-on, the confirmation in the cloud, the state of each reading, the NVD key with **Test**, the values of the configuration file locked, the outbound addresses. `vulnerabilities.md`, `technologies.md` and `configuration.md` point to the page; `scheduled-tasks.md`: the two vulnerability tasks are always listed and skip their run while the feed is off. Wired mkdocs nav (fr/de/es labels from the menu), `docUrls.ts`, the settings page registry, `doc-update-map.tsv`. |
| 2026-11-30 | `security.md` (new), `users.md`, `audit-log.md`, `on-premise/configuration.md` (en; fr/de/es by the translation pass) | New page **Security** (`/admin/installation/security`, Installation section of the Administration menu): inactivity before sign-out, password reset link and invitation link, with their defaults and bounds; what a change does to open sessions and sent links; the retention of sign-in events and its confirmation; a value of the configuration file locks its field; what stays in the file. `users.md` and `audit-log.md`: the durations are defaults, set on the page. `configuration.md`: the three variables can be set on the page, the `auth-event-retention` task follows the retention, no presigned link is built. Wired mkdocs nav (fr/de/es labels from the menu), `docUrls.ts`, the settings page registry, `doc-update-map.tsv`. |
| 2026-11-30 | `ai-assistant.md`, `ai-settings.md` (en; fr/de/es by the translation pass) | Kad and the MCP server find where a setting is set (`find_setting`): the page and its menu path, whether the person can open and change it, the right they need, no link without the right, the installation's settings named as the platform operator's in the cloud. `ai-assistant.md`: the **Tool calls** section; `ai-settings.md`: the MCP tools table (fifteen tools, sixteen with web search) and what the server tells a client. |
| 2026-11-30 | `my-account.md` (new), `admin.md`, `connected-apps.md`, `ai-settings.md`, `audit-log.md`, `vulnerabilities.md`, `on-premise/installation.md`, `installation-ai.md`, `installation-example.md`, `configuration.md`, `operations.md` (en; fr/de/es by the translation pass) | New page **My account** (`/settings`): the **My account** chapter of `admin.md` moves there (`admin.md` keeps a pointer), with the profile saved field by field and the Microsoft directory fields read-only, the new **Security** tab (change one's own password, the other devices signed out within 15 minutes, connected applications and API keys kept, five refused current passwords block the change for 15 minutes), **Appearance**, and **About Kadratis** as the menu window only (the **About** tab is gone). `connected-apps.md`: **Create key**. `audit-log.md`: **Password changed** / **Password change refused**. The on-premise pages change the administrator's password in **My account** → **Security**. Wired mkdocs nav (fr **Mon compte**, de **Mein Konto**, es **Mi cuenta**), `docUrls.ts` (`/settings` → `my-account`), the settings page registry, `doc-update-map.tsv`. |
| 2026-11-29 | `email.md` (new), `on-premise/configuration.md` (en; fr/de/es by the translation pass) | New page **Email** (`/admin/installation/email`, Installation section of the Administration menu): the choice between SMTP server and Resend on site, the two cards, **Test** to one's own address and its failure causes, a group set in the configuration file shown locked, the encryption key for the password and the key. `configuration.md`: the Resend and SMTP sections point to the page, **Test the email** describes the button. Wired mkdocs nav (fr/de/es labels from the menu), `docUrls.ts`, the settings page registry, `doc-update-map.tsv`. |
| 2026-11-29 | `ai-settings.md` (en; fr/de/es by the translation pass) | Every field saves by itself (new **Saving** section, the **Save settings** button is gone); a refusal shows under its field; **Provider** renamed **Model**, the status chips replaced by the **Provider ready / Provider incomplete** line and its causes; **Enable chat** opens the confirmation as it is switched on; while the provider is incomplete only switching chat on and choosing an unusable model are refused; **Web search** saves without a test; **Create key** only while MCP is on; the MCP journal folded at the bottom. New section **Web search key and limits** (on-premise operator: the Brave Search key card, the three limits with their ranges, what a search sends to Brave). `doc-update-map.tsv` maps `frontend/src/pages/admin/AiInstallationBlocks.tsx`. |
| 2026-11-29 | `admin.md`, `users.md`, `roles.md`, `audit-log.md`, `billing.md`, `authentication.md` (en; fr/de/es moved, their new passages by the translation pass) | The administration chapter is split into pages. `admin.md` keeps its address as the overview of the **Administration** menu: where it is, who opens each page, cloud and on-premise differences, one short section per menu entry (the sections of the moved pages keep the former anchors), Branding, Sample data, **My account** (formerly Settings) and Tips; the removed administration hub is gone. Each new page opens on **Where to find it**; Users opens with `users:admin`, Billing with `billing:reader` (changes by a billing admin). Links into the moved chapters point to the new pages. Wired mkdocs nav (fr/de/es labels from the menu), `index.md`, `docUrls.ts`, the settings page registry, `doc-update-map.tsv`. |
| 2026-11-28 | `currencies.md`, `budget-operations.md` (en; fr/de/es by the translation pass) | `currencies`: retitled **Currencies**; the page opens read-only to readers of Budget settings and operations (`budget_ops:reader`, the built-in Budget Member, not the Budget Reader), without the **Operations** section or **Enter a rate**; currencies chosen in the ISO list and the allowed currencies as chips (empty reads **All currencies**, grey chips for the reporting and default currencies, the clear button allows every currency again); each field saved when chosen, no Save or Reset; Cancel or Escape in the reporting currency dialog puts the former currency back; **Force FX rates sync** becomes **Refresh rates** (Operations section, no confirmation, result beside the button), with every mention; a new currency fetches the current year, a removal fetches nothing; the import example now describes the budget file's refusal. `budget-operations`: Currencies moves to the read-only row of the card table. |
| 2026-11-28 | _Settings vocabulary (en)_ | Three words: **Administration** (the organisation, top tab), **Settings** (a module: **Budget management > Settings**, formerly Administration; section renamed **Budget settings** in the navigation), **My account** (the user menu and its page, formerly My profile). "Workspace: **X**" lines read "Module: **X**"; **Admin** paths read **Administration**; **Reset budget column** reads **Clear a budget column**. 39 English pages; fr, de and es follow in the translation pass. |
| 2026-11-28 | `budget-operations.md` (en; fr/de/es by the translation pass) | The built-in Budget Reader no longer reads Budget settings and operations (`budget_ops`): it reads the budget lines, not their settings. The **Settings** entry of the Budget management menu does not show for it, and it cannot open **Budget columns** or **Default allocation method**. Budget Member keeps both pages read-only. `doc/page-and-feature-overview.md` and `doc/features/master-data/currency-management.md` say who opens the budget settings landing and the currency page (`budget_ops:admin`). |
| 2026-11-28 | `ai-models.md`, `ai-settings.md` (en; fr/de/es by the translation pass) | `ai-models`: hovering an active model's name says who uses it (Kad, agents by name, agents without a model of their own through the default model, or *Unused*); the included model reads **Not used** when nothing runs on it; **Timeout (seconds)** shows in grey the limit an empty field falls back to (Kad's, the agents', or both, with the agents' range when the steps differ). `ai-settings`: the line under **Model used by Kad** when Kad does not use the included model; **Create key** shown to people with MCP access only; the dialog's **Done** and Escape drop the secret. `doc-update-map.tsv` maps `frontend/src/ai/components/McpKeyDialog.tsx`. |
| 2026-11-28 | `scheduled-tasks.md`, `on-premise/configuration.md` (en) | Scheduled tasks move to the **Installation** section of the Administration menu (`/admin/installation/scheduled-tasks`; the former address redirects). Access: the Administrator role with access to all data on site, the platform administrator on the platform host. |
| 2026-11-28 | `budget-operations.md` (en) | Settings pages of the budget on the shared settings components. **Budget columns** and **Default allocation method** save each change on its own (no Save or Reset), one audit entry per change; a refused value stays with its reason and is not saved; hide the default column only after choosing another default; Budget Reader and Budget Member open both pages read-only. **Default allocation method**: **Restore the default allocation** beside the title. **Reset budget column** retitled **Clear a budget column** (anchor `#reset-budget-column` kept): three numbers, the five largest lines, **Show all N lines** opens the full grid, export beside the options, result beside the button. |
| 2026-11-28 | `all-settings.md` (en/fr/de/es) | New page for **All settings** (`/admin/all-settings`, every signed-in person): the groups (My account, one per module, Administration, Installation, Platform), the search on page and setting names, what the list hides according to rights, mode and host, and the two menu entries (account menu for everyone, last entry of the Administration menu except on the platform host). Wired mkdocs nav (Administration section; fr **Tous les paramètres**, de **Alle Einstellungen**, es **Toda la configuración**), `docUrls.ts`, `doc-update-map.tsv` (`AllSettingsPage.tsx`, `frontend/src/settings/**`). |
| 2026-11-28 | `on-premise/configuration.md` (en; fr/de/es by the translation pass) | The full example `.env` is a block generated from the variable registry (`backend/src/config/env-registry.ts`, `npm run env:generate`), between two HTML markers: every on-premise variable, with `APP_ENV=production` commented as in `infra/.env.onprem.example`. Storage: the default region (`nbg1`). Entra: the start-up warning that names the missing variables. `doc-update-map.tsv` maps `backend/src/config/env-registry*`. |
| 2026-11-07 | `my-dashboard.md` (en/fr/de/es) | Recently viewed also lists business processes. `doc/api-reference.md` names `company` and `business_process` among the types of the existence check. |
| 2026-11-02 | `first-steps/*.md` (en/fr/de/es) | Six first-steps guides, one per trial path and mode: budget, IT landscape and portfolio, with the example or with your own data. Each follows the five steps of the **Your first five steps** tile (`onboarding-paths.ts`), with the screen each step opens, what to do and what to read. Wired mkdocs nav (**First steps**, fr/de/es labels), `doc-update-map.tsv`; `docUrls.ts` opens the guide of a step from the screen it opened (`?step=`). |
| 2026-11-01 | `my-dashboard.md` (en/fr/de/es) | Trial onboarding. The Budget management overview (`/ops`) and the Master data home page are gone: the budget tiles, their buttons and **Customize** form the new **Budget management section** of the home page (My tasks left out); `operations-dashboard.md` removed in every language, with its nav entry, its `index.md` links and its `doc-update-map.tsv` rows; `docUrls.ts` maps `/ops` to `my-dashboard`. New subsection on the trial path ordering the home page tiles. |
| 2026-10-31 | `record-history.md` (en/fr/de/es) | A change of a contact's email, phone, mobile or notes reads as the field changed (**Email changed**, **Phone changed**, **Mobile changed**, **Notes changed**). The value stays out of the history. |
| 2026-10-28 | `record-history.md` (en/fr/de/es) | The history now covers accounts, cost centers, companies, departments, working-day calendars, business processes, analytics dimensions and values, suppliers, contacts, locations, connections, interfaces, assets, technologies and knowledge documents. New "Where to find it" section (last **History** tab, **History** button opening a side panel, **History** tab in the knowledge document panel), deleted linked records ("a deleted contract"), values never shown (contact email, phones, notes; document body and calendar days only as changed). One line pointing to it on `chart-of-accounts.md`, `cost-centers.md`, `companies.md`, `departments.md`, `working-day-calendars.md`, `business-processes.md`, `analytics.md`, `suppliers.md`, `contacts.md`, `locations.md`, `connections.md`, `interfaces.md`, `assets.md`, `technologies.md`, `knowledge.md`, with the tab counts updated. `doc-update-map.tsv`: `backend/src/audit/record-history/**`. |
| 2026-10-28 | `record-history.md` (en/fr/de/es) | New page for the **History** tab of a record, on budget lines today: who can read it (anyone who can open the record, limited to their data access), one entry per change with date, author (person, **System**, **Import**, **Kad for**) and fields before and after, changes to the parts of the line, records from modules the reader cannot read named by their kind, link to the audit log. `budget-lines.md`: five tabs and a **History** section. mkdocs nav with fr/de/es labels, `index.md`, `doc-update-map.tsv`. The Help button opens the page from `/ops/budget/:ref/history` (`docUrls.ts`). |
| 2026-10-27 | _Excel export and import (35 pages, en/fr/de/es)_ | Every list, report and operations export offers CSV or Excel and is recorded in the audit log; imports read `.xlsx` workbooks (first sheet). `csv-files.md` becomes **CSV and Excel files** (same URL). Reports: export menu, Parameters sheet, values and default order; chargeback flows buttons replaced by the table choice. List pages: **Export** / **Import** labels, list order, `id` and `reference` columns. On-premise: `IMPORT_XLSX`. |
| 2026-10-26 | `sample-data.md` (en/fr/de/es) | Loading takes about two minutes. The step example is now "Step 4 of 21: charts of accounts". |
| 2026-10-26 | `data-access.md` (en/fr/de/es) | New page for data-scoped access: the two modes and the nodes (company, cost center group, cost center, **Everything**), Read and Edit, creating and moving, lines without a company, roles and nodes, participations, Administrators, the **Data access** tab of the user window and its preview, **Admin > Data access**, the **Access** tab of companies and cost centers, CSV import and export, the audit table, what a limited person sees, the operations reserved to people with all data, the unavailable state. `on-premise/installation.md`: optional step with `infra/scripts/data-access-role.sql`, restart, removal. `on-premise/operations.md`: restore without the role. Short notes in `admin.md`, `companies.md`, `cost-centers.md`, `budget-lines.md`, `budget-file.md` (new section **Limited data access**), `contracts.md` (**Cost center or group**, **Without cost center**, coverage), `reports.md`, `analytics.md` (new section **Open values**, the line field now creates values on open dimensions). mkdocs nav with fr/de/es labels, `index.md`, `doc-update-map.tsv`. The Help button mapping is in `docUrls.ts`. |
| 2026-10-19 | `administration-view.md` (en/fr/de/es) | Page renamed **Administration zones**, linked to the ANSSI mapping guide: zone band, control point buttons, asset table with filters and bulk zone assignment, directory services and domains grouped by forest, asset and domain exports. `it-ops-settings.md`: **Number of accounts**, **Number of computers** and header hints. Page name updated in `index.md`, `assets.md`, `technologies.md`, `it-ops-settings.md` and the mkdocs nav. |
| 2026-10-17 | _Technologies, second release (en/fr/de/es)_ | New `vulnerabilities.md` (availability by installation, how vulnerabilities are matched, filters and columns, review states and notes, CSV export, email notifications to IT owners) and `administration-view.md` (zones with their technologies and servers, domains with forest, trusts, counts and deduced domain controllers, exports). `technologies.md`: **Vulnerabilities to review** column, **Administration zone**, the **Servers**, **Applications**, **Operations**, **Compliance** and **Relations** tabs, linking a technology to a server. `assets.md`: **Technologies** section of the Technical tab. `it-ops-settings.md`: **Administration zones**, domain forest, counts and trusts. `applications.md`: support contacts and notes follow a conversion. `contacts.md`: technology support. `admin.md`: **Technology notifications**. mkdocs nav with fr/de/es labels, `docUrls.ts`, `doc-update-map.tsv`, `index.md`. |
| 2026-10-17 | _Technologies, first release (en/fr/de/es)_ | New `technologies.md` (what a technology is next to applications and assets, with examples; the list, its columns and filters; creation from the catalog or by hand; the workspace header, properties drawer and **Overview** with versions, support states and CPE product identifiers) and `end-of-support.md` (**Deadlines** with **Type** and **Horizon**, states, unfolding rows, **Missing data**, CSV export). `applications.md`: **Technologies** and **Business processes** sections of the Relations tab, new section **Converting an application to a technology**. `assets.md`: **If this server goes down**. `business-processes.md`: **Applications** section. `contracts.md`, `budget-lines.md`, `incidents.md`: the **Technologies** field. `ai-assistant.md`: `@TEC`. mkdocs nav with fr/de/es labels, `docUrls.ts`, `doc-update-map.tsv`, `index.md`. The incident register (`/it/incidents`, `incidents.md`) gets its Help button mapping, map rows and inventory row. |
| 2026-10-14 | _MCP connections for Claude (en/fr/de/es)_ | New `connected-apps.md` (`/settings/connected-apps`: the user's connected applications with **Disconnect**, then their own API keys, read only). `ai-settings`: section renamed **MCP keys and connections** (the **Type** column, **API key** or **Connection** with the application and its return host, revoking a connection, who can connect), **Connecting an MCP client** now leads with Claude and Claude Desktop (custom connector, Kadratis sign-in, the consent screen), then Claude Team and Enterprise, Claude Code without a key, **Remember this application**, then API keys for Cursor and scripts; the `mcp-remote` bridge example is gone. `on-premise/configuration`: what connecting Claude needs (HTTPS, inbound from Anthropic's addresses, outbound to the application's description). mkdocs nav **Connected apps** with fr/de/es labels, `docUrls.ts`, `doc-update-map.tsv`. |
| 2026-10-13 | `contracts.md` (en/fr/de/es) | Contracts revamp. Page rewritten for the current screens: how terms, cancellation deadlines and the end of validity are computed (tacit renewal, month ends); the list (default and optional columns, **Next due date**, **State** with its five values, quick filters **To decide within n days**, **No budget line**, **Under-budgeted**, budget year and column selector, **Committed** / **Budget** / **Gap**, totals row in the reporting currency with currencies without a rate named, **Compliance** column, **Export the register**, **Settings**); the contract page (header, **Properties** panel and autosave, **Send link**, tabs **Overview**, **Budget** with commitment and the six coverage states, **Compliance** with requirements, reasons and states, **Relations**); renewal decisions (decision window, daily task and its two titles, **Renew**, **Renegotiate**, **Terminate** with the proposed end and the warning, **Let it end**, **Undo the decision**, turning the tacit renewal off and back on); CSV import refusal for a renewed contract. Also `operations-dashboard.md` (Next renewals), `admin.md` (expiration warnings), `on-premise/configuration.md` (`contract-renewal-tasks`, job count removed), `tasks.md` (From Contracts), `applications.md` (one line on compliance). `doc-update-map.tsv` now maps `frontend/src/pages/contracts/**/*.ts`. |
| 2026-10-13 | _Budget tab redesign and budget finishing (en/fr/de/es)_ | `budget-lines.md`: Budget tab rewritten (column cards, **Amount** / **Quantity and price** / **By month**, **When** with **At a date**, **Start from**, **Use for other columns too…**, **Monthly result** with **Difference with** and the folded table, **Back to the opening values**), **Recommended dimensions** replaces CAPEX dimensions, chargeback for both types. `budget-operations.md`: one **Copy budget columns** operation (amounts and allocations, one **Overwrite existing data**, **All** / **OPEX** / **CAPEX**, **Preview**, statuses per part, links to the lines), **Reset budget column** on **All**, the **Follows the spread and the lines** setting now ticks the columns of **Use for other columns too…**. `analytics.md`: recommended dimensions and their dialog, wrapping band, "Used by N lines" links, forced delete of a dimension or a value. `reports.md`: chargeback on **All** / **OPEX** / **CAPEX**. `budget-data-model.md`, `budget-file.md`, `sample-data.md`, `admin.md` (audit action **Restore**). `doc-update-map.tsv` maps `CopyBudgetPage.tsx`. |
| 2026-10-12 | `budget-lines.md` (en/fr/de/es) | Unified budget. New `budget-lines.md` replaces the former OPEX and CAPEX pages: one list at **Budget management > Budget lines** (`/ops/budget`) with the **Type** column and its filter, `BL-n` references (former `OPX-n` and `CPX-n` still found), **Total (N lines)** with **Total OPEX** and **Total CAPEX** rows and lock icons, the **Type** row of the Properties panel, description and notes on every line, **Change type...** in place or from a later year. Updated `budget-operations.md` (freeze page: year tabs, one cell per column and type, **Freeze both** / **Unfreeze both**, lock icons in the list), `reports.md` (**All** tab by default, **Budget comparison** replaces Budget trend (OPEX), Budget trend (CAPEX) removed, its address opens the comparison on CAPEX), `operations-dashboard.md` (Budget tile, header actions, My budget, By cost center, Recent updates, **Customize**), `ai-assistant.md` (`@BL` mentions), `budget-data-model.md`, `budget-file.md`, and the links of `analytics.md`, `cost-centers.md`, `working-day-calendars.md`, `index.md`, `fast-track/task-types.md`. mkdocs nav **Budget lines** with fr/de/es labels, `docUrls.ts` maps `/ops/budget*` to `budget-lines`, `doc-update-map.tsv` maps `pages/budget/**` and `components/finance/**`. |
| 2026-10-08 | _Included model confirmation (6 pages, en/fr/de/es)_ | Documented the confirmation of the Kadratis included model by a workspace administrator (hosted service only). `ai-settings`: new section **Confirming the Kadratis included model** (status line in the Provider card, **Confirm**, the **Confirm and turn on** window opened by **Enable chat**, **Withdraw**, when a new confirmation is asked, MCP not affected, nothing to confirm with own models or on-premise), the **Provider ready** chip hidden while only the confirmation is missing, the **Enable chat** and **Enable MCP** notes. `ai-assistant`: the notice shown while Kad waits. `ai-models`: the third step of the resolution chain and the included-model row now mention the confirmation. `agents-overview`: the banner shown when agents wait for it. `agents-workspace`: the **AI model** setting and the pause of agents on the included model. Corrected two gaps from the A2 review: `admin` (the Contributor level is offered on most resources; portfolio projects, incidents and AI agents use it) and the autonomy text in `agents-overview` and `agents-workspace` (a bad hour holds the next automatic action; acceptance below half turns the type back to ask first). fr/de/es synced. No new route, so no mkdocs nav or `docUrls.ts` change. |
| 2026-10-08 | `sample-data.md` (en/fr/de/es) | New page for **Admin** → **Sample data** (`/admin/sample-data`, cloud workspaces, Administrator role): what the Fromage & Co set contains, when a workspace counts as empty, loading and failure recovery, the home banner (**Load**, **Hide**), and **Erase everything and start over** (what is erased, kept and reset to defaults, the typed workspace name, the e-mail to Administrators, writes refused while it runs, allowed on frozen workspaces). Aligned with the review fixes (banner only before the first load and never after an erase, one-line load refusal, failed erase shown on the page, real nav labels). `admin.md` and `my-dashboard.md` (four languages) get a short **Sample data** section and permission line (`admin.md`) and a note on the home line (`my-dashboard.md`). Wired mkdocs nav (+fr/de/es labels), `index.md`, `doc-update-map.tsv`; `docUrls.ts` already maps the route. |
| 2026-10-07 | `chart-of-accounts.md` (en/fr/de/es) | Consolidation chart. Chart roles in words (**Country default**, **Default for other countries**, **Consolidation chart**) replace the star and circle-plus badges. Rewrote the **Manage charts** dialog (table, row menu, confirmations) and the create dialog. New consolidation health line with its grid filter and marker. The account workspace now has the shared workspace layout with autosave and a **Consolidation account** picker. New sections: chart roles, change the consolidation chart, CSV behaviour for consolidation names. Account numbers are whole numbers. Small updates in `companies.md`, `budget-file.md`, `budget-data-model.md` and `reports.md` (default chart wording, link to the consolidation chart). |
| 2026-10-06 | _Budget data model (en/fr/de/es)_ | New `budget-data-model.md`: the budget domain as a functional contract for migrations and BI on-premise. Objects and their relations (OPEX and CAPEX lines, budget years, the five budget columns, monthly amounts, quantity and price lines, allocations, links), key fields with their budget file columns, reference data identifiers, the exchange formats (every export and import with its matching key, and what has no file), and a "Reading the data directly" section (row-level security, internal tables, views blocking upgrades, a read-only BI role example). Not tied to a route, so no Help button mapping; listed under Supplemental Guides. mkdocs nav: under Budget Management after the budget file page, with fr/de/es labels. Linked from `index.md` in the four languages. `doc-update-map.tsv` maps it to the budget and master data entities, `budget-file/columns.ts` and `budget-columns.util.ts`. |
| 2026-10-06 | _CSV files (en/fr/de/es)_ | New `csv-files.md`: the shared reference for the master data **Export CSV** and **Import CSV** buttons, moved out of `master-data-operations.md` (which is now only the freeze and the yearly metrics copy). Links from `companies.md`, `departments.md`, `cost-centers.md`, `suppliers.md`, `chart-of-accounts.md`, `analytics.md`, `working-day-calendars.md` and `admin.md` point to it. Not tied to a route, so no Help button mapping; listed under Supplemental Guides. The mkdocs nav has it as the last item of Master Data. |
| 2026-10-06 | _Budget administration (en/fr/de/es)_ | Currencies and the master data freeze and yearly metrics copy moved under **Budget management > Administration**. `budget-operations.md`: landing now has a **Settings** and an **Operations** section (nine cards, shown by access); `currencies.md`: new location and a read-only versus budget administrator note; `master-data-operations.md`: retitled "Freeze master data and copy yearly metrics" with the new path; `admin.md`: `budget_ops` row mentions currency settings, `settings` row covers the IT landscape only; `companies.md` and `departments.md`: frozen-metrics notice and paths; `analytics.md`: now in the **Finance** group of the Master data sidebar; `index.md`, `fast-track/getting-started.md` and the mkdocs nav follow. The `/master-data/currency` and `/master-data/operations*` routes redirect to the new `/ops/operations/*` routes. |
| 2026-09-04 | _Microsoft Entra (3 pages, en/fr/de/es)_ | Documented the Microsoft Entra features shipped in the user management revamp (PRs #163, #164, #168). `on-premise/sso-entra.md`: Step 3 rewritten into delegated permissions (the five sign-in scopes added as **configured** permissions, with the warning that tenant-wide admin consent rewrites the grant to the configured list and would drop `openid`/`profile`/`email`/`offline_access`), the application permission **User.Read.All** for the nightly sync, who owns the app registration in hosted vs on-prem, and the corrected `ENTRA_ENRICH_PROFILE` scope (it only skips the login-time Graph `/me` call, the nightly sync still runs). New Step 7 for granting consent from Kadratis, a "The daily directory sync" section (03:00 server time, refreshed attributes, name-matched company/department, empty values never clear data, disable on removal or `accountEnabled=false`), and an extended Troubleshooting (all four `ssoError` codes, "Not authorized yet", consent-dropped scopes, expired secret `AADSTS7000222`). `admin.md`: Authentication gained a **Daily directory sync** states/actions table and corrected button labels (**Connect** / **Reconnect** / **Test sign-in**); Users gained the Status / Last sign-in / Roles / Account type columns, the five status values incl. **Pending access**, the **Invited** filter scope, the row-action table, the bulk **Disable**, the Contact fallback when roles are cleared, a rewritten "Users managed by Microsoft Entra" (login + nightly sync, locked fields, no invitations or password resets, deprovisioning disables), and a "Just-in-time sign-in with Microsoft" section. `on-premise/configuration.md`: `graph.microsoft.com` outbound row rescoped, the Entra SSO pointer expanded, and the directory sync added to Background Jobs. No new pages, so no mkdocs nav change. fr/de/es synced. |
| 2026-08-13 | _AI Agents (5 pages, en/fr/de/es)_ | Refreshed the whole AI Agents section for the Desk agents UX revamp shipped in PRs #147–#151. `agents-workspace`: new **action bar** section (merged run-mode/status control with the three run modes Off / Manual only / Watching, Check now, Test, and the red **Pause agent** brake, on every tab); Monitor rewritten around the read-only **Status** section (the old Status/Queue/Limits cards are gone); **Performance** renamed **Performance & autonomy** and now carries the two 14-day trend charts plus the autonomy ladder moved out of Settings, with the new **risk tiers** (requester replies / assignment / participants are automatable but always demand an acknowledgement + written reason); Settings reordered Targeting → Objective and capabilities → Knowledge and web sources → Operating settings, documenting **Check every (minutes)** (5–1440), the **Safety limits** group with live "Today:" usage, **Keep activity history (days)** (7–90, default 30) and its nightly purge, plus the 28-day autonomy-window caveat, the collapsed effective-prompt expander, capabilities-first ordering and shared-context progressive disclosure. `agents-overview`: **New agent** is a top-right header button (the grid card is gone), the **Cost — today / 7 days** fleet tile replaces **Cost per ticket** and covers every agent, statuses gained colours, the built-in helpdesk agent is hidden until first used, the wizard's SRE path documented, run modes added to the concepts block. `agents-approvals`: **Acknowledge** and **Re-run analysis** on **Needs attention** rows, traces now open in place instead of navigating to Activity, **Approve all** as the primary button, **In progress** hidden when empty. `agents-activity`: seven multi-select type chips (all on except the new **Checks**), informative check titles with the Seen/Queued/Already seen/Handled breakdown, **Load more** with the shown/total counter, retention note, trace timestamps and per-step durations, safety-cap entries corrected from Error to Configuration. `agents-shared-context`: enabling it now reveals the profile controls progressively, under **Objective and capabilities**. Also mapped the new `AgentControlBar` / `AgentStatusStrip` / `agentRunState` / `RunTraceDialog` components in `doc-update-map.tsv`. No new routes, so no mkdocs nav or `docUrls.ts` change. fr/de/es synced. |
| 2026-08-10 | _AI model registry (2 new + 4 refreshed)_ | Documented the per-tenant AI model registry shipped in PRs #140 + #142. New: `ai-models.md` (`/admin/ai-models` — the model list with the pinned Kadratis included model row, capabilities, €/M-token prices, "Used by", the default-model star, the editor dialog, and the archive/restore rules) and `ai-usage.md` (`/admin/ai-usage` — the token/conversation metrics moved off the Kad page, plus real monthly and 30-day costs broken down by agent and by model, with the Kad-estimate caveat). Rewrote `ai-settings` around the single **Model used by Kad** selector (the provider radio, the flat provider/model/endpoint/key fields, the Multimodal LLM toggle and the Usage Overview are all gone). Refreshed `agents-workspace` (per-agent **AI model** selector defaulting to **Organization default**; cost caps priced by the assigned model and inert on a free one; monitoring agents get the same selector), `agents-overview` (Limits list + the "shared provider" framing), `ai-assistant` (built-in usage now phrased as the Kadratis included model), and `index`. Wired mkdocs nav (+fr/de/es labels), `docUrls.ts` (the `/^\/admin\/ai/` prefix was capturing both new routes and sending their Help button to Kad Settings) and `doc-update-map.tsv`. |
| 2026-07-06 | _AI Agents (4 pages, en/fr/de/es)_ | Documented the new **Dismiss** operator decision on `agents-approvals` (a third action beside Approve/Reject: sets a proposal aside without sending anything and without counting against the agent's evaluation; adds the **Dismiss all** bulk action and its confirmation dialog, a short Dismiss-vs-Reject guidance subsection, and the Dismissed-vs-Expired distinction; intro reworked from the two-decision framing). Added the **Dismissed** metric to the `agents-overview` fleet header and the `agents-workspace` Performance tab (with the "high dismiss rate = targeting problem" reading guidance), and "Proposal dismissed" to `agents-activity` decision entries. Authored natively in en/fr/de/es. |
| 2026-07-05 | _AI Agents (5 new) + 3 refreshed_ | New **AI Agents** section documented: `agents-overview`, `agents-workspace`, `agents-approvals`, `agents-activity`, `agents-shared-context`. Refreshed `ai-settings` (Multimodal LLM toggle, Agent-messages usage, provider now powers agents too), `integrations` (the GLPI connection now also feeds agents), `ai-assistant` (Kad-vs-Agents note). Wired mkdocs nav (+fr/de/es labels), `docUrls.ts`, `doc-update-map.tsv`, a new `ai_agents` glossary category, and the on-prem feature-gate inventory. EN authored; fr/de/es translation pending (`/translate-docs`). |
| 2026-05-10 | _15 pages_ | Stale-doc sweep + 4 new pages. Refreshed: tasks, portfolio-projects, portfolio-requests (properties drawer + new tab layouts, task ↔ application/asset linking), applications/assets (new tab layouts, linked-tasks under Relations), interfaces (mapping-group/mapping-rule model, 5-tab workspace), connection-map / interface-map (current filters and side panels), knowledge (restricted libraries, docx import, AI document generation), branding (two-card form), my-dashboard (current tiles + quick actions). New: ai-assistant.md (Kad), ai-settings.md (Kad Settings), integrations.md (GLPI), scheduled-tasks.md. fr/de/es synced for all updates. |
| 2026-03-29 | `assets.md` | Refreshed: added sub-location column (list), sub-location field (Overview tab), sub-location filter |
| 2026-03-29 | `locations.md` | Refreshed: added sub-locations panel, fixed permissions (member not admin), added Additional Info for both hosting types, added Permissions table, sub-location column in Relations |
| 2026-03-27 | IT Landscape batch | Renamed "IT Operations" → "IT Landscape" across applications, assets, connections, connection-map, interfaces, interface-map, locations, it-ops-settings docs |
| 2026-03-15 | _27 pages refreshed_ | Full staleness sweep: all stale route manuals regenerated from current code. Key changes: docx import (tasks, knowledge, requests, projects), LinkCellRenderer migration across all list pages, Relations tab expansions (opex, capex, contracts, applications), new tabs documented (assets: 8 tabs, applications: Knowledge tab), permission corrections, terminology fixes (Servers not Assets in maps/connections) |
| 2026-03-12 | `fast-track/index.md` | Updated for the current request/project workspace model: Summary + Analysis + Scoring flow, sidebar-based team/relations, current statuses, and conversion behavior |
| 2026-03-10 | `knowledge.md` | New manual for the Knowledge workspace, document lifecycle, review flow, relations, and export behavior |
| 2026-03-10 | `portfolio-requests.md` | Rewritten for the current Summary / Activity / Analysis / Scoring / Knowledge workspace model |
| 2026-03-10 | `portfolio-projects.md` | Rewritten for the current Summary / Activity / Timeline / Progress / Tasks / Scoring / Knowledge workspace model |
| 2026-03-10 | `_documentation-inventory.md` | Added Knowledge coverage, counted Planning as documented, and refreshed coverage totals |
| 2026-02-28 | `portfolio-reporting.md` | Added Weekly Report section (filters, three tables, exports) |
| 2026-02-28 | `portfolio-projects.md` | Added item number (#) column in list and workspace header |
| 2026-02-28 | `portfolio-requests.md` | Added item number (#) column in list and workspace header |
| 2026-02-28 | `portfolio-team-members.md` | Added Time Logged tab documentation (view, edit, delete time entries) |
| 2026-02-28 | `tasks.md` | Added "Converting a task to a request" section |
| 2026-02-28 | `_documentation-inventory.md` | Added branding, settings, weekly report routes; updated counts and triggers |
| 2026-02-27 | `branding.md` | New documentation for Branding page (logo, colors, favicon) |
| 2026-02-22 | `chart-of-accounts.md` | Added Available Templates catalog (20 templates, 10 standards × 2 versions), IFRS consolidation reference table, v1.0 vs v2.0 guidance, updated scenarios and FAQ |
| 2026-02-16 | Multiple files | Dissolved My Workspace: Dashboard promoted to home page (`/`), Tasks moved to Portfolio section, My Workspace tab removed, legacy routes redirect |
| 2026-02-15 | Multiple files | Navigation restructure: renamed "Apps & Services" → "Applications", "Budget Operations" → "Budget Administration", "Master Data Operations" → "Master Data Administration", "Analytics Categories" → "Analytics Dimensions", "Dashboard" → "Overview"; added sidebar grouping to IT Ops and Master Data doc nav |
| 2026-02-14 | `my-dashboard.md` | New documentation for My Dashboard (tiles, quick actions, settings, customisation) |
| 2026-02-14 | `admin.md` | Added Audit Log documentation (access, filtering, pagination, source interpretation) |
| 2026-02-12 | `portfolio-reporting.md` | Added Status Change Report documentation (filters, inclusion rules, columns, exports) |
| 2026-02-10 | `tasks.md` | Added "Sending a link" section (Send link feature) |
| 2026-02-10 | `portfolio-projects.md` | Added "Sending a link" section (Send link feature) |
| 2026-02-10 | `portfolio-requests.md` | Added "Sending a link" section (Send link feature) |
| 2026-02-10 | OPEX page (now in `budget-lines.md`) | Rewrote Tasks tab for new EntityTasksPanel (list view with links to task workspace) |
| 2026-02-10 | CAPEX page (now in `budget-lines.md`) | Rewrote Tasks tab for new EntityTasksPanel |
| 2026-02-10 | `contracts.md` | Rewrote Tasks tab for new EntityTasksPanel |
| 2026-02-10 | `operations-dashboard.md` | Updated for dashboard redesign: 3-column layout, View buttons, structured tile sections |
| 2026-02-10 | `tasks.md` | Fixed OPEX terminology, added default task type auto-selection |
| 2026-02-10 | `portfolio-projects.md` | Added Gantt view documentation to Timeline tab |
| 2026-02-10 | `portfolio-requests.md` | Added Integration & Compatibility as 7th feasibility dimension |
| 2026-02-10 | `contacts.md` | Added create-contact-from-supplier workflow |
| 2026-02-10 | `applications.md` | Updated for latest changes |
| 2026-02-08 | `admin.md` | Updated for latest changes |
| 2026-01-31 | `tasks.md` | Updated for task workspace sidebar, CSV import/export, standalone classification |
| 2026-01-31 | `portfolio-settings.md` | Updated for latest changes |
| 2026-01-31 | `interfaces.md` | Updated for latest changes |
| 2026-01-31 | `suppliers.md` | Updated for latest changes |
| 2026-01-29 | `portfolio-reporting.md` | New documentation for Portfolio Reporting + Capacity Heatmap |
| 2026-01-27 | `assets.md` | Updated for latest changes |
| 2026-01-26 | `it-ops-settings.md` | Updated IT Landscape Settings |
| 2026-01-18 | `portfolio-team-members.md` | New documentation for Portfolio Team Members |
| 2026-01-15 | `connections.md` | Updated for latest changes |
| 2026-01-15 | `connection-map.md` | Added Applications filter, App Env filter, connection layers, export SVG/PNG, linked interfaces |
| 2026-01-15 | `interface-map.md` | Added Applications filter, export SVG/PNG, snap to grid, infra connections panel |
| 2026-01-15 | `locations.md` | Updated for latest changes |
| 2026-01-11 | `portfolio-requests.md` | New documentation for Portfolio Requests (initial) |
| 2026-01-11 | `portfolio-projects.md` | New documentation for Portfolio Projects (initial) |
| 2026-01-11 | `portfolio-settings.md` | New documentation for Portfolio Settings (initial) |
| 2026-01-11 | `admin.md` | Updated for RBAC changes: multi-role assignment, permission groups, built-in roles, role duplication |

---

## Supplemental Guides

These published pages are maintained alongside the user manual but are not tied to a single route and are therefore excluded from the coverage totals above.

| Guide | Path | Purpose |
|-------|------|---------|
| Getting Started | `fast-track/getting-started.md` | First-day onboarding across the product |
| Portfolio Fast Track | `fast-track/index.md` | Request-to-project delivery workflow |
| IT Ops Fast Track | `fast-track/apps-and-assets.md` | Application-to-server documentation flow |
| Task Types Fast Track | `fast-track/task-types.md` | Run vs Build vs Task terminology |
| First steps: IT budget | `first-steps/budget-example.md`, `first-steps/budget-own-data.md` | The five steps of the IT budget trial path, with the example or with your own data |
| First steps: IT landscape | `first-steps/landscape-example.md`, `first-steps/landscape-own-data.md` | The five steps of the IT landscape trial path, with the example or with your own data |
| First steps: portfolio | `first-steps/portfolio-example.md`, `first-steps/portfolio-own-data.md` | The five steps of the projects and requests trial path, with the example or with your own data |
| CSV and Excel files | `csv-files.md` | Rules shared by the **Export** and **Import** buttons of the master data lists: CSV or Excel format, preflight check, columns, workbooks, encoding, separator, amounts, dates, size |
| Budget data model | `budget-data-model.md` | The budget objects, how they relate, the fields that identify them in files, every export and import with its matching key, and how to read the on-premise database safely |

---

## Detailed Inventory

### Home

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/` | WorkspaceDashboardPage | **DOCUMENTED** | `my-dashboard.md` |

_Note: the Budget management tiles are a section of `/` (`BudgetSection`). `/ops` opens Budget lines, or the first list of its menu the person may read; `/master-data` opens Companies the same way (`ModuleLanding`). `/my/dashboard` redirects to `/`. `/my/tasks` and `/ops/tasks` redirect to `/portfolio/tasks`._

### Budget Management

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/ops/budget` | BudgetListPage + BudgetLinePage (`/ops/budget/:ref`) | **DOCUMENTED** | `budget-lines.md` |
| `/ops/contracts` | ContractsPage + ContractWorkspacePage | **DOCUMENTED** | `contracts.md` |
| `/ops/operations` | BudgetOperationsLandingPage (Administration) | **DOCUMENTED** | `budget-operations.md` |
| `/ops/operations/freeze` | BudgetFreezePage | **DOCUMENTED** | (in budget-operations) |
| `/ops/operations/copy-budget` | CopyBudgetPage (amounts and allocations) | **DOCUMENTED** | (in budget-operations) |
| `/ops/operations/column-reset` | BudgetColumnResetPage | **DOCUMENTED** | (in budget-operations) |
| `/ops/operations/columns` | BudgetColumnsSettingsPage | **DOCUMENTED** | (in budget-operations) |

_Note: `/ops/operations/copy-budget-columns` and `/ops/operations/column-init` redirect to `/ops/operations/copy-budget`; `/ops/operations/copy-allocations` redirects to it with the amounts unticked._

_Note: `/ops/opex`, `/ops/capex` and their line addresses (`/ops/opex/:id`, `/ops/capex/:id`) redirect to `/ops/budget`, with the **Type** filter set or the line resolved by its former number._
| `/ops/operations/allocation-default` | AllocationDefaultPage | **DOCUMENTED** | (in budget-operations) |
| `/ops/operations/currency` | CurrencySettingsPage | **DOCUMENTED** | `currencies.md` |
| `/ops/operations/master-data-freeze` | MasterDataFreezePage | **DOCUMENTED** | `master-data-operations.md` |
| `/ops/operations/metrics-copy` | MasterDataCopyPage | **DOCUMENTED** | (in master-data-operations) |

### IT Landscape

**Infrastructure**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/it/locations` | LocationsPage + LocationWorkspacePage | **DOCUMENTED** | `locations.md` |
| `/it/assets` | AssetsPage + AssetWorkspacePage | **DOCUMENTED** | `assets.md` |
| `/it/technologies` | TechnologiesPage + TechnologyWorkspacePage | **DOCUMENTED** | `technologies.md` |
| `/it/connections` | ConnectionsPage + ConnectionWorkspacePage | **DOCUMENTED** | `connections.md` |
| `/it/connection-map` | ConnectionMapPage | **DOCUMENTED** | `connection-map.md` |
| `/it/administration-view` | AdministrationViewPage | **DOCUMENTED** | `administration-view.md` |
| `/it/inventory` | InventoryPage | **DOCUMENTED** | `inventory-import.md` |
| `/it/settings/netbox` | NetboxSyncPage | **DOCUMENTED** | `netbox.md` |
| `/it/settings/glpi` | GlpiMatchesPanel | **DOCUMENTED** | `inventory-import.md` |

**Applications**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/it/applications` | ApplicationsPage + ApplicationWorkspacePage | **DOCUMENTED** | `applications.md` |
| `/it/utilities` | UtilitiesPage + UtilityWorkspacePage | **DOCUMENTED** | `utilities.md` |
| `/it/interfaces` | InterfacesPage + InterfaceWorkspacePage | **DOCUMENTED** | `interfaces.md` |
| `/it/interface-map` | InterfaceMapPage | **DOCUMENTED** | `interface-map.md` |

**Operations**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/it/incidents` | IncidentsPage + IncidentWorkspacePage | **DOCUMENTED** | `incidents.md` |
| `/it/technologies/end-of-support` | EndOfSupportReportPage | **DOCUMENTED** | `end-of-support.md` |
| `/it/vulnerabilities` | VulnerabilitiesPage | **DOCUMENTED** | `vulnerabilities.md` |

**Settings**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/it/settings` | ItOperationsSettingsPage | **DOCUMENTED** | `it-ops-settings.md` |

### Knowledge

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/knowledge` | KnowledgePage + KnowledgeWorkspacePage | **DOCUMENTED** | `knowledge.md` |

_Note: `/knowledge/new`, `/knowledge/:id`, and `/knowledge/:id/:tab` are covered by the same manual._

### Master Data

**Organization**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/master-data/companies` | CompaniesPage + CompanyWorkspacePage | **DOCUMENTED** | `companies.md` |
| `/master-data/departments` | DepartmentsPage + DepartmentWorkspacePage | **DOCUMENTED** | `departments.md` |

**External Parties**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/master-data/suppliers` | SuppliersPage + SupplierWorkspacePage | **DOCUMENTED** | `suppliers.md` |
| `/master-data/contacts` | ContactsPage + ContactWorkspacePage | **DOCUMENTED** | `contacts.md` |

**Finance**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/master-data/coa` | CoaPage + AccountWorkspacePage | **DOCUMENTED** | `chart-of-accounts.md` |
| `/master-data/accounts` | Legacy redirect to `/master-data/coa` + AccountWorkspacePage | **DOCUMENTED** | `chart-of-accounts.md` |
| `/master-data/analytics` | AnalyticsCategoriesPage + AnalyticsWorkspacePage | **DOCUMENTED** | `analytics.md` |

**Classification**

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/master-data/business-processes` | BusinessProcessesPage + BusinessProcessWorkspacePage | **DOCUMENTED** | `business-processes.md` |

### Admin & Settings

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/admin/users` | UsersPage | **DOCUMENTED** | `users.md` |
| `/admin/roles` | RolesPage | **DOCUMENTED** | `roles.md` |
| `/admin/audit-logs` | AuditLogsPage | **DOCUMENTED** | `audit-log.md` |
| `/admin/data-access` | DataAccessPage | **DOCUMENTED** | `data-access.md` |
| `/admin/billing` | BillingCenter | **DOCUMENTED** | `billing.md` |
| `/admin/auth` | AdminAuthPage | **DOCUMENTED** | `authentication.md`, `on-premise/sso-openid-connect.md` |
| `/admin/branding` | AdminBrandingPage | **DOCUMENTED** | `branding.md` |
| `/admin/sample-data` | SampleDataPage | **DOCUMENTED** | `sample-data.md` |
| `/admin/ai-models` | AdminAiModelsPage | **DOCUMENTED** | `ai-models.md` |
| `/admin/ai` | AdminAiPage | **DOCUMENTED** | `ai-settings.md` |
| `/admin/ai-usage` | AdminAiUsagePage | **DOCUMENTED** | `ai-usage.md` |
| `/admin/integrations` | AdminIntegrationsPage | **DOCUMENTED** | `integrations.md` |
| `/admin/all-settings` | AllSettingsPage | **DOCUMENTED** | `all-settings.md` |
| `/admin/installation/email` | InstallationEmailPage | **DOCUMENTED** | `email.md` |
| `/admin/installation/security` | InstallationSecurityPage | **DOCUMENTED** | `security.md` |
| `/admin/installation/feeds` | InstallationFeedsPage | **DOCUMENTED** | `external-feeds.md` |
| `/admin/installation/scheduled-tasks` | ScheduledTasksPage | **DOCUMENTED** | `scheduled-tasks.md` (former address `/admin/scheduled-tasks` redirects) |
| `/admin/installation/configuration-file` | InstallationConfigurationFilePage | **DOCUMENTED** | `on-premise/configuration-file.md` |
| `/settings` | SettingsPage | **DOCUMENTED** | mapped to `fast-track/getting-started.md` in `docUrls.ts` (personal settings are covered in the Getting Started guide) |
| `/settings/connected-apps` | ConnectedAppsTab | **DOCUMENTED** | `connected-apps.md` (mapped before the `/settings` rule in `docUrls.ts`) |

### Kad

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/ai` | AiWorkspacePage | **DOCUMENTED** | `ai-assistant.md` |

### AI Agents

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/agents` | AgentsOverviewPage | **DOCUMENTED** | `agents-overview.md` |
| `/agents/:agentKey` | AgentWorkspacePage | **DOCUMENTED** | `agents-workspace.md` |
| `/agents/approvals` | AgentsApprovalsPage | **DOCUMENTED** | `agents-approvals.md` |
| `/agents/activity` | AgentsActivityPage | **DOCUMENTED** | `agents-activity.md` |
| `/agents/shared-context` | SharedContextProfilesPage | **DOCUMENTED** | `agents-shared-context.md` |

_Note: `/admin/agent-control` and `/admin/agent-control/*` redirect to `/agents`. The whole section requires AI to be enabled on the instance and the `ai_agents` role. All five manuals are published in en/fr/de/es._

### Reports

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/ops/reports` | ReportsLandingPage | **DOCUMENTED** | `reports.md` |
| `/ops/reports/top-opex` | TopOpexReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/opex-delta` | OpexDeltaReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/comparison` | ComparisonReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/budget-columns-compare` | BudgetColumnsCompareReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/consolidation` | ConsolidationReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/analytics` | AnalyticsCategoryReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/chargeback/global` | GlobalChargebackReport | **DOCUMENTED** | `reports.md` |
| `/ops/reports/chargeback/company` | CompanyChargebackReport | **DOCUMENTED** | `reports.md` |

_Note: `/ops/reports/capex/trend` (the former Budget trend (CAPEX) report) redirects to `/ops/reports/comparison?scope=capex`._

### Portfolio

| Route | Component | Status | Doc File |
|-------|-----------|--------|----------|
| `/portfolio/requests` | RequestsPage + RequestWorkspacePage | **DOCUMENTED** | `portfolio-requests.md` |
| `/portfolio/projects` | ProjectsPage + ProjectWorkspacePage | **DOCUMENTED** | `portfolio-projects.md` |
| `/portfolio/tasks` | TasksPage + TaskWorkspacePage | **DOCUMENTED** | `tasks.md` |
| `/portfolio/contributors` | ContributorsPage + ContributorWorkspacePage | **DOCUMENTED** | `portfolio-team-members.md` |
| `/portfolio/settings` | SettingsPage | **DOCUMENTED** | `portfolio-settings.md` |
| `/portfolio/reports` | ReportsPage | **DOCUMENTED** | `portfolio-reporting.md` |
| `/portfolio/reports/capacity-heatmap` | CapacityHeatmapReport | **DOCUMENTED** | `portfolio-reporting.md` |
| `/portfolio/reports/weekly` | WeeklyReport | **DOCUMENTED** | `portfolio-reporting.md` |
| `/portfolio/planning` | PlanningPage | **DOCUMENTED** | `portfolio-planning.md` |

### Excluded (Work in Progress or Platform Admin)

| Route | Reason |
|-------|--------|
| `/admin/tenants` | Platform admin only (not tenant-facing) |
| `/admin/coa-templates` | Platform admin only |
| `/admin/standard-accounts` | Platform admin only |
| `/admin/platform-ai` | Platform admin only (multi-tenant deployments) |
| `/admin/ops-dashboard` | Platform admin only (multi-tenant deployments) |
| `/ops/projects` | Placeholder (removed from routes) |
| `/ops/tasks` | Legacy route, redirects to `/portfolio/tasks` |

On-premise docs (`on-premise/*.md`) are deployment guides, not route manuals — maintained separately and excluded from route-based coverage tracking.

---

## Remaining Gaps

No route-manual gaps remain. The classic product was swept 2026-05-10; the AI Agents section was documented 2026-07-05 and the AI model registry pages 2026-08-10, both available in en/fr/de/es.

Known minor staleness:
- `agents-workspace.md` — written for the helpdesk agent. The monitoring/SRE agent (shipped in #120/#136/#137) has its own Monitor, targeting and Operating settings and is only referenced in passing; it has no section of its own (MEDIUM)

---

## Documentation Update Triggers

See `doc/help/_process/doc-update-map.tsv` for the machine-readable mapping
from frontend component files to documentation files. This mapping enables
automated staleness detection.
